/* Khung trang của kiosk nối Washconnect thật: khóa thiết bị, vẽ màn hình, nhịp gọi máy chủ, lưu lượt đang dở. */
(function () {
  'use strict';
  const KEY = 'wc-kiosk-key', STORE = 'wc-kiosk-state-v1', $ = (s, r) => (r || document).querySelector(s);
  const read = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* trình duyệt không cho lưu */ } };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Math.round(n).toLocaleString('vi-VN') + '\u00a0đ';
  const time = (o) => (t) => t ? new Date(t).toLocaleTimeString('vi-VN', o) : '';
  const hm = time({ hour: '2-digit', minute: '2-digit' }), hms = time({ hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  let live = {}, armed = '', armT = 0, down = false, last = '', key = read(KEY) || '', note = '';
  const L = (k, v) => { live[k] = v; return `<span data-l="${k}"></span>`; }, W = (k, pct) => { live['w:' + k] = pct; return `<i data-w="${k}"></i>`; };
  /** Nút chỉ dành cho bản thử (cls sim) không bao giờ hiện ở kiosk thật. */
  const btn = (label, act, o) => { o = o || {}; if (o.cls === 'sim') return ''; const on = armed === act; return `<button type="button" class="${o.cls || ''}${on ? ' armed' : ''}" data-a="${esc(act)}"${o.ask ? ' data-ask="1"' : ''}${o.off ? ' disabled' : ''}>${on ? esc(o.ask) : label}</button>`; };

  async function request(method, path, body, headers) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 15000);
    try {
      const r = await fetch(path, { method, cache: 'no-store', credentials: 'omit', signal: stop.signal, headers: Object.assign({ authorization: 'Bearer ' + key }, body ? { 'content-type': 'application/json' } : {}, headers), body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) };
    } finally { clearTimeout(t); }
  }
  /** Lượt đang dở và hộp gửi được giữ lại khi trang bị tắt. Tab mở lại sau 12 giờ thì chỉ giữ hộp gửi. */
  function load() {
    try {
      const x = JSON.parse(read(STORE)); if (!x || x.S.v !== 1) return {};
      const gone = Math.max(0, Date.now() - x.at); if (gone > 12 * 3600e3) { const S = LiveStation.blank(); S.outbox = x.S.outbox; S.handled = x.S.handled; return { S, gone: 0 }; }
      x.S.clock = Date.now(); return { S: x.S, gone };
    } catch (e) { return {}; }
  }
  const saved = load(), st = new LiveStation(saved.S, request); if (saved.S) st.resume(saved.gone);
  const save = () => write(STORE, JSON.stringify({ at: Date.now(), S: st.S })); st.onSave = save; st.onRestart = () => { save(); location.reload(); };

  let shown = '';
  /** Ảnh cần khóa thiết bị nên tải bằng fetch rồi mới đưa vào trang. Ảnh trước được bỏ khỏi bộ nhớ. */
  st.onPhoto = async (path) => {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 10000);
    try {
      const r = await fetch(path, { cache: 'no-store', credentials: 'omit', signal: stop.signal, headers: { authorization: 'Bearer ' + key } }); if (!r.ok) return '';
      if (shown) URL.revokeObjectURL(shown); return shown = URL.createObjectURL(await r.blob());
    } finally { clearTimeout(t); }
  };
  const app = window.App = {
    st, live: true, full: false, get S() { return st.S; }, esc, money, hm, hms, mmss, L, W, btn, act: {},
    appLink: () => st.S.ownerInfo === 'off' ? '' : location.origin + '/sign-up',
    /** Trang theo dõi lượt rửa trên điện thoại của khách. Mã nằm sau dấu # nên không vào nhật ký máy chủ web. */
    trackLink: (o) => o && o.track ? new URL('theo-doi.html#' + o.track, location.href).href : '',
    /** Mã QR thật: đường tới App, trang theo dõi, hoặc mã trả tiền Washconnect vừa cấp. */
    qr(seed) {
      const o = st.orderOf(st.k.sid), p = o && st.current(o), text = seed.startsWith('app') ? app.appLink() : seed.startsWith('track') ? app.trackLink(o) : p && p.qr;
      if (!text) return `<div class="ticket">${esc((o && o.code) || '')}<small>Mã đơn của quý khách</small></div>`;
      const q = qrcode(0, 'M'); q.addData(text, 'Byte'); q.make(); const n = q.getModuleCount(); let d = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
      return `<svg class="qr" viewBox="-3 -3 ${n + 6} ${n + 6}" role="img" aria-label="Mã QR"><path fill="#fff" d="M-3-3h${n + 6}v${n + 6}H-3z"/><path d="${d}"/></svg>`;
    },
    come: () => st.come(), redraw: () => render(),
  };

  // ---------- Khóa thiết bị và bảng kỹ thuật (địa chỉ có #ky-thuat, không có lối vào từ màn hình khách) ----------
  const tech = () => location.hash === '#ky-thuat', row = (t, d) => `<div><dt>${t}</dt><dd>${d}</dd></div>`;
  const S0 = (ms) => esc(ms.filter((m) => m.code).map((m) => m.name).join(', ') || 'Chưa có');
  function setup() {
    return `<div class="setup"><h1>Nối kiosk với Washconnect</h1><section>${note || st.keyBad && key ? `<p class="err" role="alert">${esc(note || 'Khóa thiết bị không đúng hoặc đã bị thu hồi.')}</p>` : ''}
      <ol><li>Vào Washconnect, mục Thiết bị, chọn thiết bị của trạm này.</li><li>Ở khung Kiosk trên trình duyệt, tạo khóa và sao chép khóa bắt đầu bằng wcd_.</li><li>Dán khóa vào đây. Chỉ cần làm một lần trên máy này.</li></ol>
      <label>Khóa thiết bị<input id="key" type="password" autocomplete="off" spellcheck="false" placeholder="wcd_..."></label><div class="acts">${btn('Kết nối', 'saveKey', { cls: 'main' })}</div></section></div>`;
  }
  function panel() {
    const c = st.cfgNow, k = st.k, m = st.m, state = { idle: 'Trống', called: 'Chờ xe vào', washing: 'Đang rửa', clearing: 'Xe đang ra', error: 'Đang báo lỗi', paused: 'Tạm ngưng' }[m.status];
    return `<div class="setup"><h1>Bảng kỹ thuật</h1>${note ? `<p role="status"><b>${esc(note)}</b></p>` : ''}<section><dl>${[
      row('Kết nối', st.keyBad ? 'Khóa không đúng' : k.net && c ? 'Đang nối' : 'Mất kết nối'), row('Báo về lần cuối', L('beat', hms(st.beatAt) || 'Chưa báo')), row('Trạm', esc(st.S.station.name)), row('Kiểu kiosk', st.shared ? 'Hàng chờ chung của trạm' : 'Một kiosk, một khoang'), row('Khoang', st.shared ? S0(st.S.machines) : c && c.bay ? esc(`${c.bay.name} (${c.bay.code})`) : 'Chưa gắn'),
      st.shared ? '' : row('Máy rửa', st.linked ? 'Tự báo chạy và báo xong' : 'Chưa nối, kiosk tính giờ'), row('Bán hàng', k.paused ? `Đang ngưng. ${esc(k.why)}` : 'Đang mở'), row('Gói rửa', st.S.config.services.length), row('Cách trả tiền', Object.values(Core.METHODS).join(', ') || 'Chưa có'), row('Tiền tự xác nhận', c && c.payment.autoConfirm ? 'Có' : 'Chưa, nhân viên xác nhận'),
      row('Chờ gửi', L('out', st.S.outbox.length)), st.shared ? '' : row('Khoang rửa', state), row('Phiên bản', LiveStation.VERSION)].join('')}</dl></section>
      ${st.shared ? '' : `<section><h2>Khoang rửa</h2><div class="acts">${m.status === 'error' ? btn('Đã xử lý xong, mở lại khoang', 'fix', { cls: 'main' }) : btn('Báo máy gặp sự cố', 'break', { ask: 'Bấm lần nữa để báo lỗi' })}</div></section>`}
      <section><h2>Thử camera</h2><p>Gửi một biển số lên Washconnect như camera vừa đọc. Dùng khi chưa lắp camera.</p><label>Biển số<input id="plate" autocomplete="off" placeholder="51K12345"></label><div class="acts">${btn('Gửi biển số thử', 'testPlate')}</div></section>
      <section><div class="acts">${btn('Về màn hình khách', 'leave', { cls: 'main' })}${btn(app.full ? 'Thu nhỏ' : 'Toàn màn hình', 'full')}${btn('Đổi khóa thiết bị', 'dropKey', { ask: 'Bấm lần nữa để xóa khóa' })}</div></section></div>`;
  }
  Object.assign(app.act, {
    full: () => { const d = document.documentElement; if (document.fullscreenElement) document.exitFullscreen(); else if (d.requestFullscreen) d.requestFullscreen().catch(() => {}); },
    async saveKey() {
      const v = $('#key').value.trim(); if (!/^wcd_[0-9a-f]{32}_\S{20,}$/.test(v)) { note = 'Khóa thiết bị bắt đầu bằng wcd_ và dài hơn 50 ký tự.'; return; }
      const old = key; key = v; note = 'Đang kiểm tra khóa.';
      try { await st.loadConfig(); write(KEY, v); note = ''; st.event('kiosk.started', null, { softwareVersion: LiveStation.VERSION }); } catch (e) { key = old; note = e.message; }
    },
    dropKey: () => { key = ''; write(KEY, null); st.cfgNow = null; history.replaceState(null, '', location.pathname); },
    leave: () => { note = ''; history.replaceState(null, '', location.pathname); },
    break: () => st.breakMachine('M01'), fix: () => st.fixMachine('M01'),
    async testPlate() {
      const p = Core.key($('#plate').value); if (!Core.plateOk(p)) { note = 'Biển số chưa đúng. Ví dụ: 51K12345.'; return; }
      try { await st.api('POST', '/anpr/events', { externalEventId: 'ky-thuat-' + Date.now(), rawPlate: p, confidence: 97, capturedAt: new Date().toISOString(), direction: 'entry' }); note = `Đã gửi ${Core.plateText(p)}. Về màn hình khách để xem kiosk nhận xe.`; } catch (e) { note = e.message; }
    },
  });

  // ---------- Vẽ và bấm ----------
  function render() {
    live = {}; const at = !key || !st.cfgNow && st.keyBad ? 'setup' : tech() ? 'tech' : 'kiosk', v = $('#view');
    document.documentElement.className = st.shared ? 'm2' : 'm1'; document.body.className = at === 'kiosk' ? 'at-kiosk full' : 'at-desk';
    const html = at === 'setup' ? setup() : at === 'tech' ? panel() : Kiosk.screen(st.k);
    if (html !== last && !(at === app.at && document.activeElement && document.activeElement.tagName === 'INPUT' && !app.force)) {
      const old = $('#plate') && $('#plate').value; v.innerHTML = html; last = html; app.at = at; if (old && $('#plate')) $('#plate').value = old;
    }
    app.force = false;
    document.querySelectorAll('[data-l]').forEach((e) => { const t = String(live[e.dataset.l]); if (e.textContent !== t) e.textContent = t; });
    document.querySelectorAll('[data-w]').forEach((e) => { e.style.width = live['w:' + e.dataset.w] + '%'; });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; const a = b.dataset.a;
    if (b.dataset.ask && armed !== a) { armed = a; armT = Date.now(); app.force = true; return render(); }
    armed = ''; app.force = true; const [n, ...args] = a.split('|');
    Promise.resolve().then(() => app.act[n](...args)).catch((err) => console.error(err)).then(() => { app.force = true; render(); save(); });
  });
  document.addEventListener('keydown', (e) => {                                                     // Bàn phím hoặc máy quét cắm ngoài
    if (/INPUT/.test(e.target.tagName)) { if (e.key === 'Enter' && e.target.id === 'key') app.act.saveKey().then(() => { app.force = true; render(); }); return; }
    const k = st.k, info = k.step === 'join', c = e.key.toUpperCase(); if (e.ctrlKey || e.metaKey || e.altKey || app.at !== 'kiosk' || !(info || k.step === 'typePlate')) return;
    const name = info && st.form(k).at === 'name', ok = info ? name ? /^\p{L}$/u : /^\d$/ : /^[A-Z0-9]$/;
    if (c === 'BACKSPACE') st.key(k.code, 'DEL'); else if (name && c === ' ') st.key(k.code, 'SPACE'); else if (ok.test(c)) st.key(k.code, c); else return;
    e.preventDefault(); render();
  });
  const up = () => setTimeout(() => { down = false; }, 0);
  addEventListener('pointerdown', () => { down = true; }, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  addEventListener('hashchange', () => { note = ''; app.force = true; render(); });
  document.addEventListener('fullscreenchange', () => { app.full = !!document.fullscreenElement; render(); });
  addEventListener('pagehide', save);

  // ---------- Nhịp ----------
  /** Gọi lặp lại, lần sau chỉ hẹn khi lần trước đã xong. Máy chủ không phản hồi thì thưa dần. */
  function every(ms, fn) {
    let bad = 0;
    const run = async () => { if (key) { try { await fn(); bad = 0; } catch (e) { bad = Math.min(bad + 1, 5); if (!(e.status >= 0)) console.error(e); } } setTimeout(run, ms * (1 + bad)); };
    run();
  }
  const ready = (fn) => () => st.cfgNow ? fn() : null;
  every(10000, async () => { if (!st.cfgNow) await st.loadConfig(); await st.heartbeat(); });
  every(3000, async () => { if (!st.cfgNow && !st.keyBad) await st.loadConfig(); });
  every(1500, ready(() => st.watchCamera(false)));
  every(3000, ready(() => st.watchPayment(false)));
  every(4000, ready(() => st.watchJoin()));
  every(3000, ready(() => st.shared ? null : st.watchVisit()));
  every(2500, ready(() => st.watchQueue()));
  every(4000, ready(() => st.watchBoard()));
  every(5000, () => st.flushOut());
  every(300000, ready(async () => { if (await Core.newer() && st.k.step === 'welcome' && !st.S.outbox.length) st.onRestart(); }));
  if (key) st.event('kiosk.started', null, { softwareVersion: LiveStation.VERSION });
  document.addEventListener('DOMContentLoaded', render);
  let was = performance.now(), savedAt = 0;
  setInterval(() => {
    const now = performance.now(), dt = Math.min(60000, now - was); was = now;
    if (st.cfgNow) st.tick(dt); st.S.clock = Date.now();
    if (armed && Date.now() - armT > 4000) armed = '';
    if (!down && app.act.come) render();
    if (now - savedAt > 3000) { savedAt = now; save(); }
  }, 250);
})();
