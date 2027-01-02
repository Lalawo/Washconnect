/* Bảng gọi số của trạm nhiều khoang. Chỉ đọc hàng chờ chung từ Washconnect, không có nút quản trị nào. */
(function () {
  'use strict';
  const KEY = 'wc-kiosk-key', $ = (s) => document.querySelector(s), FRESH_MS = 6000;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let key = localStorage.getItem(KEY) || '', data = null, off = false, note = '', sound = false, first = true, last = '';
  const heard = new Map(), plate = (p) => p ? Core.plateText(Core.key(p)) : '';

  async function load(k) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 10000);
    try {
      const r = await fetch('/api/device/queue', { headers: { authorization: 'Bearer ' + k }, cache: 'no-store', credentials: 'omit', signal: stop.signal });
      const body = await r.json().catch(() => null); if (!r.ok) throw Object.assign(new Error((body && body.error) || 'Washconnect chưa phản hồi.'), { status: r.status });
      return body;
    } finally { clearTimeout(t); }
  }
  /** Đọc từng ký tự biển số để nghe rõ. Trình duyệt chỉ phát tiếng sau khi có người chạm vào màn hình. */
  function say(e) {
    if (!sound || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(`Mời số ${[...e.ticket].join(' ')}, biển số ${[...Core.key(e.plateNumber || '')].join(' ')}, vào ${e.bayName}`); u.lang = 'vi-VN'; u.rate = 0.9;
    const v = speechSynthesis.getVoices().find((x) => /^vi/i.test(x.lang)); if (v) u.voice = v; speechSynthesis.speak(u);
  }
  function calls() {
    data.entries.filter((e) => e.state === 'called').forEach((e) => { const id = e.visitId + e.calledAt; if (heard.has(id)) return; heard.set(id, first ? 0 : Date.now()); if (!first) say(e); });
    first = false; if (heard.size > 200) heard.delete(heard.keys().next().value);
  }
  function screen() {
    if (!key) return `<div class="setup"><h1>Nối bảng gọi số với Washconnect</h1><section>${note ? `<p class="err" role="alert">${esc(note)}</p>` : ''}<p>Tạo khóa cho thiết bị của màn hình này ở Washconnect, mục Thiết bị, rồi dán vào đây.</p><label>Khóa thiết bị<input id="key" type="password" autocomplete="off" placeholder="wcd_..."></label><div class="acts"><button type="button" class="main" data-a="key">Kết nối</button></div></section></div>`;
    if (!data) return '<p class="top">Đang nối với Washconnect</p>';
    const at = (b) => data.entries.find((e) => e.bayCode === b.code && ['called', 'washing'].includes(e.state));
    const wait = data.entries.filter((e) => e.state === 'waiting'), held = data.entries.filter((e) => e.state === 'held');
    return `<div class="top"><b>${esc(data.stationName)}</b>${off ? '<span class="off" role="status">Mất kết nối, đang thử lại</span>' : ''}${sound || !window.speechSynthesis ? '' : '<button type="button" data-a="sound">Bật loa gọi số</button>'}<span>${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</span></div>
      <div class="cols"><div class="bays${data.bays.length > 3 ? ' two' : ''}">${data.bays.map((b) => {
        const e = at(b), s = e ? e.state : b.status, fresh = e && Date.now() - heard.get(e.visitId + e.calledAt) < FRESH_MS;
        return `<section class="bay ${s}${fresh ? ' fresh' : ''}"><h2>${esc(b.name)}</h2>${e ? `<p class="so">${esc(e.ticket)}</p>${e.plateNumber ? `<p class="plate">${esc(plate(e.plateNumber))}</p>` : ''}` : ''}<p class="st">${{ called: 'Mời xe vào', washing: 'Đang rửa', free: 'Đang trống', stopped: 'Tạm ngưng' }[s]}</p></section>`;
      }).join('') || '<p class="top">Trạm chưa có khoang nào nhận xe từ hàng chờ chung.</p>'}</div>
      <section class="wait"><h2>Xe đang chờ</h2>${wait.length ? `<ol>${wait.slice(0, 9).map((e) => `<li><b>${esc(e.ticket)}</b><span class="pl">${esc(plate(e.plateNumber))}</span><span>${e.etaMinutes ? `khoảng ${e.etaMinutes} phút` : ''}</span></li>`).join('')}</ol>${wait.length > 9 ? `<p>Và ${wait.length - 9} xe nữa</p>` : ''}` : '<p class="none">Chưa có xe nào chờ.</p>'}${held.length ? `<h2 style="margin-top:2vh">Mời gặp nhân viên</h2><p>${held.map((e) => esc(e.ticket)).join(', ')}</p>` : ''}<p class="how">Tới số của mình, mời quý khách cho xe vào khoang trong 3 phút. Lỡ lượt, xe được mời lại thêm một lần.</p></section></div>`;
  }
  function render() { const h = screen(); if (h !== last) { last = h; $('#board').innerHTML = h; } }
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'sound') { sound = true; speechSynthesis.speak(new SpeechSynthesisUtterance('')); return render(); }
    const v = $('#key').value.trim(); try { data = await load(v); key = v; localStorage.setItem(KEY, v); note = ''; calls(); } catch (e) { note = e.message; } render();
  });
  async function run() {
    if (key) try { data = await load(key); off = false; calls(); } catch (e) { off = true; if (e.status === 401) { key = ''; data = null; note = 'Khóa thiết bị không đúng hoặc đã bị thu hồi.'; } }
    render(); setTimeout(run, off ? 6000 : 2500);
  }
  render(); run(); setInterval(() => { if (key) render(); }, 1000);
  Core.newer(); setInterval(async () => { if (await Core.newer()) location.reload(); }, 300000);
})();
