-- 방과후 오락실 게임 이용 통계 (Supabase)
-- Supabase 대시보드 → SQL Editor에 통째로 붙여 넣고 Run 하세요. 여러 번 실행해도 괜찮아요.
-- 마지막 줄의 '여기에-비밀-열쇠' 를 나만 아는 긴 문구로 바꿔서 실행하세요(통계 화면 열쇠).
--
-- 모으는 것: 게임 이름, 사건(open 접속 / install 설치 / play 플레이 분), 들어온 길(arcade 오락실 / app 설치 앱 / direct 직접),
--            무작위 기기 번호, 플레이 분, 날짜. 이름·계정·IP 같은 개인정보는 저장하지 않아요.
-- 누구나(anon) 기록을 "쓰기"만 할 수 있고 "읽기"는 못 해요. 통계는 비밀 열쇠를 아는 함수로만 읽어요.

create table if not exists public.game_events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  day         date not null default ((now() at time zone 'Asia/Seoul')::date),
  game        text not null check (game ~ '^[a-z0-9-]{1,30}$'),
  event       text not null check (event in ('open', 'install', 'play')),
  source      text check (source in ('arcade', 'app', 'direct')),
  device      text check (device ~ '^[a-z0-9]{8,40}$'),
  minutes     smallint check (minutes between 1 and 30)
);
create index if not exists game_events_day_game on public.game_events (day, game);

alter table public.game_events enable row level security;
drop policy if exists "anyone can add events" on public.game_events;
create policy "anyone can add events" on public.game_events
  for insert to anon, authenticated
  with check (day = ((now() at time zone 'Asia/Seoul')::date) and created_at > now() - interval '5 minutes');
-- 읽기 정책은 만들지 않아요 → anon은 표를 읽을 수 없어요.
revoke select, update, delete on public.game_events from anon, authenticated;
grant insert on public.game_events to anon, authenticated;

-- 통계 화면 열쇠(읽기 전용 함수가 이 표와 맞춰 봐요). 정책이 없어서 아무도 직접 못 읽어요.
create table if not exists public.stats_admin (key text primary key);
alter table public.stats_admin enable row level security;
revoke all on public.stats_admin from anon, authenticated;

-- 게임별 합계(최근 p_days일)
create or replace function public.game_stats(p_key text, p_days int default 30)
returns table (
  game text, opens bigint, devices bigint, installs bigint, play_minutes bigint,
  arcade_opens bigint, app_opens bigint, direct_opens bigint, last_day date
)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_key is null or not exists (select 1 from public.stats_admin a where a.key = p_key) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.game,
         count(*) filter (where e.event = 'open'),
         count(distinct e.device) filter (where e.event in ('open', 'play')),
         count(*) filter (where e.event = 'install'),
         coalesce(sum(e.minutes) filter (where e.event = 'play'), 0)::bigint,
         count(*) filter (where e.event = 'open' and e.source = 'arcade'),
         count(*) filter (where e.event = 'open' and e.source = 'app'),
         count(*) filter (where e.event = 'open' and e.source = 'direct'),
         max(e.day)
  from public.game_events e
  where e.day > ((now() at time zone 'Asia/Seoul')::date) - greatest(1, least(p_days, 400))
  group by e.game;
end $$;

-- 게임별·날짜별(추이 그래프용)
create or replace function public.game_daily(p_key text, p_days int default 30)
returns table (game text, day date, devices bigint, play_minutes bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_key is null or not exists (select 1 from public.stats_admin a where a.key = p_key) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.game, e.day,
         count(distinct e.device) filter (where e.event in ('open', 'play')),
         coalesce(sum(e.minutes) filter (where e.event = 'play'), 0)::bigint
  from public.game_events e
  where e.day > ((now() at time zone 'Asia/Seoul')::date) - greatest(1, least(p_days, 400))
  group by e.game, e.day;
end $$;

revoke all on function public.game_stats(text, int) from public;
revoke all on function public.game_daily(text, int) from public;
grant execute on function public.game_stats(text, int) to anon, authenticated;
grant execute on function public.game_daily(text, int) to anon, authenticated;

-- 무료 한도(DB 500MB) 지키기: 너무 많은 기록은 받지 않고, 오래된 기록은 저절로 지워요.
--  · 한 기기는 하루 300건까지(2시간을 다 놀아도 보통 50건 안팎)
--  · 전체는 하루 20만 건까지(장난으로 마구 보내도 표가 터지지 않게)
--  · 400일이 지난 기록은 가끔(새 기록 1천 건에 한 번꼴) 저절로 지워요
--  막힌 기록은 그냥 버려지고, 게임은 아무 영향 없이 계속 돌아가요.
create index if not exists game_events_day_device on public.game_events (day, device);

create or replace function public.game_events_guard()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.device is not null and
     (select count(*) from public.game_events e where e.day = new.day and e.device = new.device) >= 300 then
    raise exception 'too many events for this device today' using errcode = '54000';
  end if;
  if (select count(*) from public.game_events e where e.day = new.day) >= 200000 then
    raise exception 'daily limit reached' using errcode = '54000';
  end if;
  if random() < 0.001 then
    delete from public.game_events where day < new.day - 400;
  end if;
  return new;
end $$;
revoke all on function public.game_events_guard() from public;

drop trigger if exists game_events_guard on public.game_events;
create trigger game_events_guard before insert on public.game_events
  for each row execute function public.game_events_guard();

-- 400일보다 일찍 지우고 싶을 때(원할 때 직접 실행)
-- delete from public.game_events where day < ((now() at time zone 'Asia/Seoul')::date) - 365;

-- 통계 화면 열쇠 등록: 아래 문구를 바꿔서 실행하세요(열쇠를 바꾸려면 delete from public.stats_admin; 후 다시)
insert into public.stats_admin (key) values ('여기에-비밀-열쇠') on conflict do nothing;
