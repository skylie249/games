/*
 * 방과후 오락실 놀이 시간 제한 (playtime.js)
 *
 * - nexalab.app의 모든 게임이 함께 쓰는 "오늘 놀이 시간"을 잰다. 하루 합계 LIMIT_MIN분.
 * - 기록은 .nexalab.app 쿠키(nx_play = "YYYY-MM-DD:밀리초")에 남겨 모든 서브도메인이 같이 본다.
 * - 화면이 보이는 동안만 센다(다른 탭·앱으로 가면 멈춤). 자정이 지나면 새로 시작한다.
 * - 다 쓰면 게임 화면을 가리고 "오늘은 여기까지" 안내를 띄운다. 10분 남으면 미리 알려 준다.
 *
 * - 오락실의 "게임 시작"으로 들어오면(?from=arcade) 이 게임을 홈 화면·앱으로 설치하라고 권한다.
 * - STATS_URL/STATS_KEY를 채우면 접속·설치·플레이 시간을 Supabase(game_events 표)로 보낸다(이용 통계).
 * - CREDITS에 적힌 게임은 열릴 때 왼쪽 위에 "만든 사람 · 이름"을 잠깐(4초) 보여 주고 <meta name="author">를 붙인다.
 *
 * 게임에 넣는 법 (</body> 바로 앞에 한 줄):
 *   <script src="https://games.nexalab.app/playtime.js" charset="utf-8" defer></script>
 * 방치형 게임처럼 시간 제한만 빼려면 data-count="off"를 붙인다(설치 권유는 그대로 나온다):
 *   <script src="https://games.nexalab.app/playtime.js" data-count="off" charset="utf-8" defer></script>
 * 오락실(허브)은 data-count="off" data-install="off"로 불러서 남은 시간만 읽는다.
 */
(function () {
  'use strict';
  var LIMIT_MIN = 120;              // 하루 놀이 시간(분)
  var WARN_MIN = 10;                // 남은 시간 알림(분)
  var KEY = 'nx_play';
  var DOMAIN = 'nexalab.app';
  var HUB = 'https://games.nexalab.app/';
  var TICK_MS = 5000;

  // ---- 이용 통계(Supabase) ----
  // 둘 다 채우면 켜진다. 비워 두면 아무것도 보내지 않는다. anon 키는 공개해도 되는 키다(쓰기만 허용된 표).
  var STATS_URL = 'https://gqghggwmanllfdsqzdap.supabase.co';
  var STATS_KEY = 'sb_publishable_0W6QeUakAtNSzbRALY522Q_gNKqGE90';   // Publishable key(공개용, 쓰기만 허용된 표)

  // ---- 크레딧: 주소 첫 마디 → 만든 사람. 여기 없는 게임은 표시하지 않는다 ----
  var CREDITS = {
    run: 'skylie', night: 'skylie', exorcist: 'skylie', match: 'skylie', spot: 'skylie', rhythm: 'skylie',
    block: 'skylie', factory: 'skylie', car: 'skylie', soccer: 'skylie', tower: 'skylie',
    dungeon: 'skylie',
    eqcrew: 'JOY',
    station: 'honeyb79',
    mine: 'skylie'
  };
  var CREDIT = (function () {
    var h = location.hostname;
    if (h.slice(-DOMAIN.length - 1) !== '.' + DOMAIN) return '';
    return CREDITS[h.split('.')[0]] || '';
  })();

  var me = document.currentScript;
  var counting = !(me && me.getAttribute('data-count') === 'off');
  var installing = !(me && me.getAttribute('data-install') === 'off');
  var reporting = !(me && me.getAttribute('data-stats') === 'off');   // 관리자 화면 등은 기록하지 않음

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function read() {
    try {
      var m = document.cookie.match(/(?:^|;\s*)nx_play=([^;]*)/);
      if (!m) return 0;
      var v = decodeURIComponent(m[1]).split(':');
      return v[0] === today() ? Math.max(0, Number(v[1]) || 0) : 0;
    } catch (e) { return 0; }
  }
  function write(ms) {
    try {
      var host = location.hostname;
      var dom = (host === DOMAIN || host.slice(-DOMAIN.length - 1) === '.' + DOMAIN) ? '; Domain=' + DOMAIN : '';
      document.cookie = KEY + '=' + encodeURIComponent(today() + ':' + Math.round(ms)) +
        '; Path=/; Max-Age=172800; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '') + dom;
    } catch (e) {}
  }
  var LIMIT_MS = LIMIT_MIN * 60000;
  function remaining() { return Math.max(0, LIMIT_MS - read()); }
  function fmt(ms) {
    var m = Math.ceil(ms / 60000), h = Math.floor(m / 60), r = m % 60;
    return h ? (h + '시간' + (r ? ' ' + r + '분' : '')) : (r + '분');
  }

  window.NexaPlaytime = {
    limitMs: LIMIT_MS,
    usedMs: read,
    remainingMs: remaining,
    isOver: function () { return remaining() <= 0; },
    format: fmt,
    credit: CREDIT,
    stats: { url: STATS_URL, key: STATS_KEY }   // 관리자 통계 화면이 같은 설정을 쓴다
  };
  if (reporting) setupStats();        // 설치 권유가 주소의 ?from=arcade를 지우기 전에 먼저 읽는다
  if (installing) setupInstall();
  if (CREDIT) setupCredit();
  if (!counting) return;

  // ---------- 게임 쪽: 시간 세기 + 안내 ----------
  var overlay = null, toast = null, warned = false;
  var css = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:20px;' +
    'background:rgba(33,23,53,.92);font-family:Jua,"Gowun Dodum",system-ui,sans-serif;color:#fff4d6;text-align:center';

  function showOverlay() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '오늘 놀이 시간 끝');
    overlay.style.cssText = css;
    overlay.innerHTML =
      '<div style="max-width:420px;background:#241a3a;border:4px solid #fff4d6;border-radius:28px;padding:28px 24px;box-shadow:0 10px 0 #0f0a1c">' +
      '<svg viewBox="0 0 120 120" width="96" height="96" aria-hidden="true" style="display:block;margin:0 auto 8px">' +
      '<circle cx="60" cy="64" r="44" fill="#ffd23f" stroke="#0f0a1c" stroke-width="5"/>' +
      '<path d="M60 36v28l18 12" stroke="#241a3a" stroke-width="7" fill="none" stroke-linecap="round"/>' +
      '<path d="M26 26l14 10M94 26l-14 10" stroke="#ff4f8b" stroke-width="8" stroke-linecap="round"/></svg>' +
      '<p style="margin:0 0 6px;font-size:30px;color:#ffd23f">오늘은 여기까지!</p>' +
      '<p style="margin:0 0 20px;font-size:17px;font-family:\'Gowun Dodum\',system-ui,sans-serif;line-height:1.6">' +
      '오늘 놀이 시간 ' + fmt(LIMIT_MS) + '을 다 썼어요.<br>내일 또 만나요!</p>' +
      '<a href="' + HUB + '" style="display:block;padding:14px;border-radius:16px;background:#3fb5ff;color:#241a3a;' +
      'border:3px solid #fff4d6;text-decoration:none;font-size:20px">방과후 오락실로 가기</a>' +
      (CREDIT ? '<p style="margin:14px 0 0;font-size:13px;opacity:.7">만든 사람 · ' + CREDIT + '</p>' : '') + '</div>';
    (document.body || document.documentElement).appendChild(overlay);
    try { document.querySelectorAll('audio,video').forEach(function (m) { m.pause(); }); } catch (e) {}
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {}
  }
  function hideOverlay() { if (overlay) { overlay.remove(); overlay = null; } }

  function showToast(text) {
    if (toast) toast.remove();
    toast = document.createElement('div');
    toast.setAttribute('role', 'status');
    toast.textContent = text;
    toast.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483646;' +
      'padding:10px 18px;border-radius:999px;background:#241a3a;color:#ffd23f;border:3px solid #fff4d6;' +
      'font:17px Jua,"Gowun Dodum",system-ui,sans-serif;box-shadow:0 5px 0 #0f0a1c;max-width:calc(100vw - 32px)';
    (document.body || document.documentElement).appendChild(toast);
    setTimeout(function () { if (toast) { toast.remove(); toast = null; } }, 6000);
  }

  // 시간이 끝났으면 키 입력이 게임으로 가지 않게 막는다
  ['keydown', 'keyup', 'keypress'].forEach(function (t) {
    window.addEventListener(t, function (e) { if (overlay) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  });

  function check() {
    var left = remaining();
    if (left <= 0) { showOverlay(); return; }
    hideOverlay();                                   // 날짜가 바뀌면 다시 열린다
    if (!warned && left <= WARN_MIN * 60000) { warned = true; showToast('놀이 시간이 ' + fmt(left) + ' 남았어요'); }
  }

  var last = Date.now();
  function tick() {
    var now = Date.now();
    if (document.visibilityState === 'visible' && !overlay) {
      var d = Math.min(Math.max(0, now - last), TICK_MS * 3);   // 잠자기·멈춤 뒤 큰 간격은 버린다
      write(read() + d);
    }
    last = now;
    check();
  }
  document.addEventListener('visibilitychange', function () { last = Date.now(); check(); });
  setInterval(tick, TICK_MS);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check); else check();

  // ---------- 이용 통계 ----------
  // 보내는 것: game(주소 첫 마디: run, match, games=오락실 …), event(open|install|play), source(arcade|app|direct),
  //            device(무작위 기기 번호, .nexalab.app 쿠키로 모든 게임이 같이 씀), minutes(play일 때 분)
  // 개인정보(이름·계정)는 없다. nexalab.app 주소에서만 보낸다(미리보기·로컬 시험 기록이 섞이지 않게).
  // ---------- 크레딧 ----------
  function setupCredit() {
    try {
      if (!document.querySelector('meta[name="author"]')) {
        var m = document.createElement('meta'); m.name = 'author'; m.content = CREDIT;
        (document.head || document.documentElement).appendChild(m);
      }
    } catch (e) {}
    function show() {
      if (!document.body || document.querySelector('[aria-label="오늘 놀이 시간 끝"]')) return;
      var reduce = false;
      try { reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
      var c = document.createElement('div');
      c.setAttribute('role', 'note');
      c.textContent = '만든 사람 · ' + CREDIT;
      c.style.cssText = 'position:fixed;left:calc(10px + env(safe-area-inset-left,0px));top:calc(10px + env(safe-area-inset-top,0px));' +
        'z-index:2147483644;padding:5px 12px;border-radius:999px;background:rgba(36,26,58,.82);color:#fff4d6;' +
        'font:14px/1.4 Jua,"Gowun Dodum",system-ui,sans-serif;pointer-events:none;opacity:0;' +
        (reduce ? '' : 'transition:opacity .4s');
      document.body.appendChild(c);
      requestAnimationFrame(function () { c.style.opacity = '1'; });
      setTimeout(function () { c.style.opacity = '0'; setTimeout(function () { c.remove(); }, 500); }, 4000);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
  }

  function setupStats() {
    if (!STATS_URL || !STATS_KEY) return;
    var host = location.hostname;
    if (host.slice(-DOMAIN.length - 1) !== '.' + DOMAIN) return;
    var game = host.split('.')[0].toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
    if (!game) return;

    function deviceId() {
      try {
        var m = document.cookie.match(/(?:^|;\s*)nx_dev=([a-z0-9]{8,40})/);
        if (m) return m[1];
        var id = '';
        var a = new Uint8Array(12); (window.crypto || window.msCrypto).getRandomValues(a);
        for (var i = 0; i < a.length; i++) id += ('0' + a[i].toString(16)).slice(-2);
        document.cookie = 'nx_dev=' + id + '; Path=/; Max-Age=34560000; SameSite=Lax; Secure; Domain=' + DOMAIN;
        return id;
      } catch (e) { return null; }
    }
    var device = deviceId();
    var standalone = window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches);
    var source = standalone ? 'app' : (/[?&]from=arcade(&|$)/.test(location.search) ? 'arcade' : 'direct');

    // 새 키(sb_publishable_…)는 JWT가 아니라서 apikey 헤더에만 넣는다. 예전 anon 키(eyJ…)는 Authorization에도 넣는다
    function statsHeaders(h) {
      h.apikey = STATS_KEY;
      if (!/^sb_/.test(STATS_KEY)) h.Authorization = 'Bearer ' + STATS_KEY;
      return h;
    }
    function send(event, minutes, keep) {
      var body = { game: game, event: event, source: source };
      if (device) body.device = device;
      if (minutes) body.minutes = minutes;
      try {
        fetch(STATS_URL.replace(/\/$/, '') + '/rest/v1/game_events', {
          method: 'POST', keepalive: !!keep, mode: 'cors',
          headers: statsHeaders({ 'Content-Type': 'application/json', 'Prefer': 'return=minimal' }),
          body: JSON.stringify(body)
        }).catch(function () {});
      } catch (e) {}
    }

    send('open');
    window.addEventListener('appinstalled', function () { send('install'); });

    // 플레이 시간: 화면이 보이는 동안 모아서 5분마다 한 번, 화면을 떠날 때 남은 분을 보낸다
    var acc = 0, last = Date.now(), CHUNK = 5;
    function flush(keep, all) {
      var mins = Math.floor(acc / 60000);
      if (!all) mins = mins >= CHUNK ? CHUNK : 0;
      if (mins <= 0) return;
      mins = Math.min(mins, 30);
      acc -= mins * 60000;
      send('play', mins, keep);
    }
    setInterval(function () {
      var now = Date.now();
      if (document.visibilityState === 'visible') acc += Math.min(Math.max(0, now - last), 60000);
      last = now;
      flush(false, false);
    }, 15000);
    document.addEventListener('visibilitychange', function () {
      var now = Date.now();
      if (document.visibilityState === 'hidden') {
        acc += Math.min(Math.max(0, now - last), 60000);
        flush(true, true);
      }
      last = now;
    });
  }

  // ---------- 게임 설치 권유 ----------
  // 오락실 "게임 시작"으로 들어왔을 때(?from=arcade)만, 아직 앱으로 열지 않았고 최근에 "그냥 할래요"를 누르지 않았으면 띄운다.
  function setupInstall() {
    var SKIP_KEY = 'nx_install_skip', SKIP_DAYS = 3;
    var deferred = null;
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; });
    window.addEventListener('appinstalled', function () { closeSheet(); });

    var params; try { params = new URLSearchParams(location.search); } catch (e) { return; }
    if (params.get('from') !== 'arcade') return;
    // 주소를 깔끔하게(설치한 앱의 시작 주소에 꼬리표가 남지 않게)
    try { params.delete('from'); var q = params.toString(); history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch (e) {}

    var standalone = (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches ||
      matchMedia('(display-mode: window-controls-overlay)').matches)) || navigator.standalone === true;
    if (standalone) return;
    try { var sk = Number(localStorage.getItem(SKIP_KEY)) || 0; if (Date.now() - sk < SKIP_DAYS * 86400000) return; } catch (e) {}

    var ua = navigator.userAgent;
    var isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var isAndroid = /android/i.test(ua);
    var inApp = /KAKAOTALK|NAVER\(|Instagram|FBAN|FBAV|Line\//i.test(ua);
    var title = (document.title || '이 게임').split(/[,|·\-–—]/)[0].trim();
    var iconEl = document.querySelector('link[rel="apple-touch-icon"]') || document.querySelector('link[rel~="icon"]');
    var iconHref = iconEl ? iconEl.href : '';

    function guide() {
      if (inApp) return ['지금은 카톡 같은 앱 안에서 열려 있어요.', '오른쪽 위(또는 아래) 메뉴에서 <b>다른 브라우저로 열기</b>를 누른 뒤 다시 설치해 주세요.'];
      if (isIOS) return ['사파리 아래쪽(아이패드는 위쪽)의 <b>공유</b> 버튼을 눌러요.', '<b>홈 화면에 추가</b> → <b>추가</b>를 누르면 끝!',
        '공유 버튼이 안 보이면(오락실 앱에서 열린 창) 오른쪽 아래 <b>나침반(사파리로 열기)</b>을 먼저 눌러요.'];
      if (/SamsungBrowser/i.test(ua)) return ['주소창 오른쪽의 <b>설치 아이콘(아래 화살표)</b>을 눌러요.',
        '안 보이면 아래쪽 <b>≡ 메뉴 → 페이지 추가(또는 현재 페이지 추가) → 홈 화면</b>을 골라요.'];
      if (isAndroid) return ['오른쪽 위 <b>⋮ 메뉴</b>에서 <b>앱 설치</b>(또는 <b>홈 화면에 추가 → 설치</b>)를 골라요.',
        '메뉴에 설치가 없으면 지금 창이 간이 창이에요. 아래 <b>브라우저에서 열기</b>를 눌러 다시 시도해요.'];
      if (/Edg\//.test(ua)) return ['주소창 오른쪽의 <b>앱 설치 아이콘</b>을 눌러요.', '안 보이면 <b>… 메뉴 → 앱 → 이 사이트를 앱으로 설치</b>를 골라요.'];
      if (/Whale\//.test(ua)) return ['오른쪽 위 <b>⋮ 메뉴</b>에서 <b>앱으로 설치</b>를 골라요.'];
      if (/Firefox\//.test(ua)) return ['파이어폭스는 앱 설치를 지원하지 않아요.', '<b>크롬</b>이나 <b>엣지</b>에서 열면 설치할 수 있어요.'];
      if (/Chrome\//.test(ua)) return ['주소창 오른쪽 끝의 <b>설치 아이콘</b>을 눌러요.', '안 보이면 <b>⋮ 메뉴 → 전송, 저장, 공유 → 페이지를 앱으로 설치</b>를 골라요.'];
      if (/Safari\//.test(ua) && /Macintosh/.test(ua)) return ['위쪽 메뉴에서 <b>파일 → Dock에 추가</b>를 골라요.'];
      return ['브라우저 메뉴에서 <b>앱 설치</b>나 <b>홈 화면에 추가</b>를 찾아 눌러요.'];
    }

    var sheet = null, prevFocus = null;
    // 게임 쪽 CSS가 button 모양을 바꿔도 흔들리지 않게 !important로 고정
    var BTN = 'display:block!important;width:100%!important;min-height:50px!important;margin:10px 0 0!important;padding:0 12px!important;border-radius:16px!important;' +
      'font:19px Jua,system-ui,sans-serif!important;cursor:pointer;text-transform:none!important;letter-spacing:0!important;';   // style="..." 안이라 큰따옴표를 쓰지 않는다
    function closeSheet() { if (sheet) { sheet.remove(); sheet = null; if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) {} } }
    function skip() { try { localStorage.setItem(SKIP_KEY, String(Date.now())); } catch (e) {} closeSheet(); }

    function showGuide() {
      var box = sheet && sheet.querySelector('[data-body]');
      if (!box) return;
      box.innerHTML = '<ol style="margin:4px 0 0;padding-left:22px;text-align:left;font:16px/1.6 \'Gowun Dodum\',system-ui,sans-serif">' +
        guide().map(function (t) { return '<li style="margin:4px 0">' + t + '</li>'; }).join('') + '</ol>';
      var ok = sheet.querySelector('[data-install]');
      if (ok) { ok.textContent = '알겠어요'; ok.onclick = closeSheet; }
      // 안드로이드: 간이 창(오락실 앱·카톡 등에서 열린 창)에는 설치 메뉴가 없으니 본 브라우저로 다시 연다
      if (isAndroid && !sheet.querySelector('[data-reopen]')) {
        var u = location.href.split('#')[0];
        var sep = u.indexOf('?') < 0 ? '?' : '&';
        var target = u + sep + 'from=arcade';
        var a = document.createElement('a');
        a.setAttribute('data-reopen', '');
        a.href = 'intent://' + target.replace(/^https?:\/\//, '') + '#Intent;scheme=https;S.browser_fallback_url=' + encodeURIComponent(target) + ';end';
        a.textContent = '브라우저에서 열기';
        a.style.cssText = BTN + 'background:#ffd23f!important;color:#241a3a!important;border:3px solid #241a3a!important;box-shadow:0 4px 0 #241a3a!important;' +
          'text-decoration:none!important;line-height:44px!important;text-align:center!important;box-sizing:border-box!important';
        ok.parentNode.insertBefore(a, ok);
      }
    }

    function open() {
      if (sheet || (overlayShown())) return;
      prevFocus = document.activeElement;
      sheet = document.createElement('div');
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-label', title + ' 설치하기');
      sheet.style.cssText = 'position:fixed;inset:0;z-index:2147483645;display:flex;align-items:flex-end;justify-content:center;padding:16px;' +
        'background:rgba(33,23,53,.55);font-family:Jua,"Gowun Dodum",system-ui,sans-serif';
      sheet.innerHTML =
        '<div style="width:100%;max-width:420px;background:#fffaf0;color:#241a3a;border:4px solid #241a3a;border-radius:26px;padding:22px 20px 18px;box-shadow:0 8px 0 #241a3a;text-align:center">' +
        (iconHref ? '<img src="' + iconHref.replace(/"/g, '&quot;') + '" alt="" width="72" height="72" style="display:block;margin:0 auto 8px;border-radius:18px;border:3px solid #241a3a">' : '') +
        '<p style="margin:0 0 4px;font-size:24px" data-title></p>' +
        '<div data-body style="font:16px/1.6 \'Gowun Dodum\',system-ui,sans-serif">아이콘을 만들어 두면<br>다음부터 한 번에 바로 열 수 있어요.</div>' +
        '<button type="button" data-install style="' + BTN + 'background:#3fb5ff!important;color:#241a3a!important;border:3px solid #241a3a!important;box-shadow:0 4px 0 #241a3a!important">설치하기</button>' +
        '<button type="button" data-skip style="' + BTN + 'background:transparent!important;color:#4a3d63!important;border:0!important;box-shadow:none!important;min-height:44px!important">그냥 할래요</button></div>';
      sheet.querySelector('[data-title]').textContent = title + ' 설치할까요?';
      sheet.querySelector('[data-install]').onclick = function () {
        if (deferred) {
          var ev = deferred; deferred = null;
          try {
            ev.prompt();
            ev.userChoice.then(function (c) { if (c && c.outcome === 'accepted') closeSheet(); else skip(); }, closeSheet);
          } catch (e) { showGuide(); }
        } else showGuide();
      };
      sheet.querySelector('[data-skip]').onclick = skip;
      sheet.addEventListener('keydown', function (e) { if (e.key === 'Escape') skip(); });
      (document.body || document.documentElement).appendChild(sheet);
      try { sheet.querySelector('[data-install]').focus(); } catch (e) {}
    }
    function overlayShown() { return !!document.querySelector('[aria-label="오늘 놀이 시간 끝"]'); }

    // 크롬이 설치 신호를 보낼 시간을 조금 기다렸다가 띄운다(신호가 없으면 설치 방법 안내로)
    var waited = 0;
    (function wait() {
      if (deferred || waited >= 2500 || isIOS || inApp) { open(); return; }
      waited += 250; setTimeout(wait, 250);
    })();
  }
})();
