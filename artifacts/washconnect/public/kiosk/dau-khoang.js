/* Màn hình đầu khoang rửa: mời vào, dừng, còn mấy phút, mời ra. Chỉ đọc từ Washconnect nên luôn khớp với kiosk, máy rửa và điện thoại của khách. */
(function () {
  'use strict';
  const KEY = 'wc-kiosk-key', BAY = 'wc-bay', $ = (s) => document.querySelector(s), OUT_MS = 15000, OLD_MS = 15000;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let key = localStorage.getItem(KEY) || '', bay = new URLSearchParams(location.search).get('bay') || localStorage.getItem(BAY) || '', data = null, at = 0, choose = null, note = '', last = '';
  const plate = (e) => e && e.plateNumber ? `<b class="plate">${esc(Core.plateText(Core.key(e.plateNumber)))}</b>` : '', so = (e) => e && e.ticket ? `<b class="so">${esc(e.ticket)}</b>` : '';
  const UP = '<svg class="mark2" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true"><path d="M50 4L92 48H66V96H34V48H8z"/></svg>', X = '<svg class="mark2" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="17" aria-hidden="true"><path d="M14 14L86 86M86 14L14 86"/></svg>';

  async function load() {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 10000);
    try {
      const r = await fetch('/api/device/bay' + (bay ? '?bay=' + encodeURIComponent(bay) : ''), { headers: { authorization: 'Bearer ' + key }, cache: 'no-store', credentials: 'omit', signal: stop.signal }), b = await r.json().catch(() => null);
      if (r.status === 401) { key = ''; data = null; note = 'Khóa thiết bị không đúng hoặc đã bị thu hồi.'; return; }
      if (r.status === 404 && b && b.bays) { data = null; choose = b.bays; return; }
      if (!r.ok) { note = (b && b.error) || 'Washconnect chưa phản hồi.'; return; }
      data = b; at = Date.now(); choose = null; note = '';
    } catch (e) { note = 'Chưa nối được với Washconnect.'; } finally { clearTimeout(t); }
  }
  const now = () => Date.parse(data.serverTime) + Date.now() - at;
  function sign(cls, mark, title, text, foot) {
    return `<section class="sign ${cls}"><header><b>${esc(data.bay.name)}</b><span>${new Date(now()).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span></header><div class="say" role="status">${mark}<div>${title}${text ? `<p>${text}</p>` : ''}</div></div>${foot}</section>`;
  }
  function screen() {
    if (!key) return `<div class="setup"><h1>Nối màn hình đầu khoang với Washconnect</h1><section>${note ? `<p class="err" role="alert">${esc(note)}</p>` : ''}<p>Tạo khóa cho thiết bị của màn hình này ở Washconnect, mục Thiết bị, rồi dán vào đây.</p><label>Khóa thiết bị<input id="key" type="password" autocomplete="off" placeholder="wcd_..."></label><div class="acts"><button type="button" class="main" data-a="key">Kết nối</button></div></section></div>`;
    if (choose) return `<div class="setup"><h1>Màn hình này đặt ở khoang nào?</h1><section>${choose.length ? `<div class="acts">${choose.map((b) => `<button type="button" data-a="bay" data-v="${esc(b.code)}">${esc(b.name)}</button>`).join('')}</div>` : '<p>Trạm chưa có khoang rửa nào.</p>'}</section></div>`;
    if (!data) return `<div class="setup"><h1>${esc(note || 'Đang nối với Washconnect')}</h1></div>`;
    const c = data.current, e = data.last, h = (t) => `<h1>${t}</h1>`, id = (x) => `<footer>${plate(x)}${so(x)}</footer>`, two = c && c.vehicleType === 'motorcycle';
    // Không chắc tình hình lúc này thì không bao giờ mời xe vào.
    if (Date.now() - at > OLD_MS) return sign('stop', X, h('Dừng'), 'Màn hình đang mất kết nối. Mời quý khách chờ nhân viên.', '<footer></footer>');
    if (c && c.state === 'washing') {
      const left = c.remainingSeconds == null ? null : Math.max(0, c.remainingSeconds - (Date.now() - at) / 1000), m = left == null ? '' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
      return sign('stop', left > 5 ? '' : X, left > 5 ? `<p>Dừng, đang rửa. Còn khoảng</p><div class="time">${m}</div>` : h('Đang rửa'), left > 5 ? '' : 'Mời quý khách chờ máy dừng hẳn.', id(c)) .replace('</section>', left > 5 && c.plannedSeconds ? `<div class="bar"><i style="width:${Math.min(100, Math.max(0, 100 - left / c.plannedSeconds * 100)).toFixed(1)}%"></i></div></section>` : '</section>');
    }
    if (e && now() - Date.parse(e.endedAt) < OUT_MS * (c ? 1 : 3)) return e.outcome === 'faulted' ? sign('stop', X, h('Dừng'), 'Máy vừa ngưng. Mời quý khách giữ xe đứng yên, nhân viên đang tới.', id(e)) : sign('go', UP, h('Mời xe ra'), 'Xe đã rửa xong. Cảm ơn quý khách.', id(e));
    if (data.bay.status === 'stopped') return sign('stop', X, h('Tạm ngưng'), 'Mời quý khách sang khoang khác hoặc gọi nhân viên.', '<footer></footer>');
    if (c && c.startRequestedAt) return sign('hold', '', h('Đứng yên'), two ? 'Máy sắp chạy. Mời quý khách bước ra ngoài khoang.' : 'Máy sắp chạy. Mời quý khách đóng kín cửa kính.', id(c));
    if (c) return sign('go', UP, h('Mời vào'), two ? 'Dắt xe vào khoang, dựng chân chống giữa.' : 'Lái chậm, dừng đúng vị trí.', id(c));
    return sign('', '', h('Khoang trống'), 'Mời quý khách chọn gói và trả tiền ở kiosk trước khi vào.', '<footer></footer>');
  }
  function render() { const h = screen(); if (h !== last) { last = h; $('#bay').innerHTML = h; } }
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'bay') { bay = b.dataset.v; localStorage.setItem(BAY, bay); } else { key = $('#key').value.trim(); await load(); if (key && !note) localStorage.setItem(KEY, key); else key = ''; return render(); }
    await load(); render();
  });
  async function run() { if (key) await load(); if (!document.activeElement || document.activeElement.tagName !== 'INPUT') render(); setTimeout(run, 2000); }
  run(); setInterval(() => { if (key && data) render(); }, 500);
  Core.newer(); setInterval(async () => { if (await Core.newer()) location.reload(); }, 300000);
})();
