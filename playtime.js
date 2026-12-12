/*
 * 방과후 오락실 놀이 시간 제한 (playtime.js)
 *
 * - nexalab.app의 모든 게임이 함께 쓰는 "오늘 놀이 시간"을 잰다. 하루 합계 LIMIT_MIN분.
 * - 기록은 .nexalab.app 쿠키(nx_play = "YYYY-MM-DD:밀리초")에 남겨 모든 서브도메인이 같이 본다.
 * - 화면이 보이는 동안만 센다(다른 탭·앱으로 가면 멈춤). 자정이 지나면 새로 시작한다.
 * - 다 쓰면 게임 화면을 가리고 "오늘은 여기까지" 안내를 띄운다. 10분 남으면 미리 알려 준다.
 *
 * 게임에 넣는 법 (</body> 바로 앞에 한 줄):
 *   <script src="https://games.nexalab.app/playtime.js" charset="utf-8" defer></script>
 * 방치형 게임처럼 제한하지 않을 게임에는 넣지 않는다.
 * 오락실(허브)은 data-count="off"로 불러서 시간을 세지 않고 남은 시간만 읽는다.
 */
(function () {
  'use strict';
  var LIMIT_MIN = 120;              // 하루 놀이 시간(분)
  var WARN_MIN = 10;                // 남은 시간 알림(분)
  var KEY = 'nx_play';
  var DOMAIN = 'nexalab.app';
  var HUB = 'https://games.nexalab.app/';
  var TICK_MS = 5000;

  var me = document.currentScript;
  var counting = !(me && me.getAttribute('data-count') === 'off');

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
    format: fmt
  };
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
      'border:3px solid #fff4d6;text-decoration:none;font-size:20px">방과후 오락실로 가기</a></div>';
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
})();
