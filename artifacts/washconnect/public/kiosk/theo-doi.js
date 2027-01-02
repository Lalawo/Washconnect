/* Khách quét mã ở kiosk để theo dõi lượt rửa của mình. Trang chỉ đọc, không có tên hay số điện thoại của khách. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s), id = () => location.hash.slice(1);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => Math.round(n).toLocaleString('vi-VN') + '\u00a0đ';
  const hm = (t) => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const day = (t) => hm(t) + ', ' + new Date(t).toLocaleDateString('vi-VN');
  const METHODS = { vietqr: 'Chuyển khoản', momo: 'Ví MoMo', zalopay: 'Ví ZaloPay', vnpay: 'VNPay', cash: 'Tiền mặt' };
  const WHY = { faulted: 'Máy dừng giữa chừng', abandoned: 'Lượt rửa không thực hiện được', late_payment: 'Tiền về sau khi lượt đã đóng', overpayment: 'Quý khách trả dư', underpayment: 'Tiền chuyển chưa đủ', duplicate_payment: 'Quý khách trả hai lần' };
  let data = null, gone = false, lost = false, skew = 0, last = '', called = '', sound = null, timer = 0;
  const now = () => Date.now() + skew;

  /** Phần trên cùng trả lời một câu: bây giờ tôi cần làm gì. */
  function top(d) {
    const two = d.vehicleType === 'motorcycle', so = d.ticket ? `<span class="so">${esc(d.ticket)}</span>` : '', bay = esc(d.bayName || 'khoang rửa'), held = d.credits.some((c) => c.status === 'open');
    if (d.phase === 'waiting') return ['', `<h1>Mời quý khách chờ tới lượt</h1><div class="num1">${so}<div><b>${d.position === 1 ? 'Kế tiếp' : `Còn ${(d.position || 1) - 1} xe`}</b><small>${d.position === 1 ? 'Không còn xe nào phía trước' : 'phía trước'}</small></div>${d.etaMinutes ? `<div><b>${d.etaMinutes} phút</b><small>dự kiến</small></div>` : ''}</div><p>Quý khách giữ trang này mở. Trang tự báo khi tới lượt.</p>`];
    if (d.phase === 'called') {
      const left = d.callEndsAt ? Math.max(0, Math.ceil((Date.parse(d.callEndsAt) - now()) / 1000)) : 0;
      return ['called', `<h1>Mời xe vào ${bay}</h1>${so ? `<div class="num1">${so}${left ? `<div><b>${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</b><small>trạm giữ khoang</small></div>` : ''}</div>` : ''}<p>${d.callEndsAt ? d.lastCall ? 'Đây là lần mời cuối. Nếu chưa vào kịp, mời quý khách gặp nhân viên, tiền đã trả vẫn được giữ.' : 'Nếu chưa vào kịp, xe được mời lại thêm một lần.' : 'Khoang đã sẵn sàng cho quý khách.'}</p>`];
    }
    if (d.phase === 'held') return ['bad', `<h1>Mời quý khách gặp nhân viên</h1>${so ? `<div class="num1">${so}</div>` : ''}<p>Trạm đã mời hai lần mà xe chưa vào khoang. Lượt rửa đã trả tiền vẫn còn, nhân viên sẽ xếp lại lượt.</p>`];
    if (d.phase === 'washing') {
      const sec = d.remainingSeconds != null ? d.remainingSeconds - (now() - Date.parse(d.serverTime)) / 1000 : (Date.parse(d.startedAt) - now()) / 1000 + (d.plannedSeconds || 0), step = d.steps.length > 1 && d.steps.find((x) => x.no === d.currentStep);
      return ['', `<h1>Xe đang được rửa ở ${bay}</h1><p>${step ? `Bước ${d.steps.indexOf(step) + 1} trên ${d.steps.length}: <b>${esc(step.name)}</b>. ` : ''}${d.plannedSeconds ? '' : `Bắt đầu lúc ${hm(d.startedAt)}.`}</p>${d.plannedSeconds ? `<div class="num1"><div><small>${sec > 30 ? 'Còn khoảng' : 'Máy đang'}</small><span class="so">${sec > 30 ? `${Math.ceil(sec / 60)} phút` : 'Sắp xong'}</span></div></div>` : ''}`];
    }
    if (d.phase === 'done') return ['done', `<h1>Xe đã rửa xong</h1><p>${two ? 'Mời quý khách kiểm tra lại chìa khóa, mũ và đồ treo trên xe.' : 'Mời quý khách mở gương, bật lại gạt mưa trước khi đi.'} Cảm ơn quý khách.</p>`];
    if (d.phase === 'problem') return ['bad', `<h1>Lượt rửa chưa hoàn thành</h1><p>Xin lỗi quý khách. ${held ? 'Trạm đã ghi lại số tiền của quý khách để rửa lại hoặc trả lại.' : 'Mời quý khách gặp nhân viên nếu cần hỗ trợ thêm.'}</p>`];
    if (d.phase === 'cancelled') return ['', '<h1>Lượt rửa đã hủy</h1><p>Lượt này đã đóng. Nếu quý khách đã trả tiền, mời giữ biên lai và gọi trạm.</p>'];
    return ['', `<h1>Đang chờ thanh toán</h1><p>Mời quý khách trả ${money(d.amount)} ở kiosk. Nếu đã trả rồi, quý khách đừng trả lần hai, tiền thường về sau ít giây.</p>`];
  }
  function credit(c) {
    const done = c.status !== 'open';
    return `<div class="money${done ? ' ok' : ''}"><b>${done ? c.status === 'refunded' ? `Trạm đã trả lại ${money(c.amount)}` : `Trạm đã rửa bù cho ${money(c.amount)}` : `Trạm đang giữ ${money(c.amount)} của quý khách`}</b><p>${WHY[c.reason] || ''}.${done ? '' : ' Mời quý khách đưa trang này cho nhân viên để rửa lại hoặc nhận lại tiền.'}</p></div>`;
  }
  function todo(d) {
    if (!['waiting', 'called'].includes(d.phase)) return '';
    const two = d.vehicleType === 'motorcycle', self = d.washMode === 'self';
    const list = two ? ['Dắt xe vào khoang, dựng chân chống giữa.', 'Rút chìa khóa, lấy mũ và đồ treo trên xe.', self ? 'Bấm bắt đầu ở máy khi quý khách đã sẵn sàng.' : 'Bước hẳn ra ngoài khoang trước khi máy chạy.']
      : ['Lái chậm vào khoang, dừng đúng vị trí, về số P và kéo phanh tay.', self ? 'Xuống xe, đóng kín cửa và cửa kính.' : 'Đóng kín cửa kính, gập gương, tắt gạt mưa tự động.', self ? 'Bấm bắt đầu ở máy khi quý khách đã sẵn sàng.' : 'Ngồi yên trong xe cho tới khi máy dừng hẳn.'];
    return `<div class="todo-box"><h2>Khi vào khoang</h2><ol class="todo">${list.map((x) => `<li>${x}</li>`).join('')}</ol></div>`;
  }
  function screen() {
    if (gone) return '<div class="now-is"><h1>Không tìm thấy lượt rửa này</h1><p>Mời quý khách quét lại mã ở kiosk. Trang theo dõi được giữ trong 90 ngày.</p></div>';
    if (!data) return `<div class="now-is"><h1>${lost ? 'Chưa nối được với trạm' : 'Đang mở lượt rửa'}</h1><p>${lost ? 'Mời quý khách kiểm tra mạng trên điện thoại. Trang tự thử lại.' : 'Mời quý khách chờ trong giây lát.'}</p></div>`;
    const d = data, [cls, head] = top(d), row = (t, v) => v ? `<div><dt>${t}</dt><dd>${v}</dd></div>` : '', tel = (d.station.hotline || '').replace(/[^\d+]/g, '');
    return `<div class="th"><img src="logo.svg" alt=""><b>${esc(d.station.name)}</b>${d.plateNumber ? `<span class="plate">${esc(Core.plateText(Core.key(d.plateNumber)))}</span>` : ''}</div>
      ${lost ? '<p class="lost" role="status">Mất kết nối, đang thử lại. Thông tin dưới đây có thể đã cũ.</p>' : ''}
      <section class="now-is ${cls}" aria-live="polite">${head}</section>
      <div class="body">${d.credits.map(credit).join('')}${d.phase === 'waiting' && !sound ? '<button type="button" data-a="sound">Bật chuông báo khi tới lượt</button>' : ''}${todo(d)}
      <section><h2>${d.paidAt ? 'Biên nhận' : 'Đơn của quý khách'}</h2><dl>${row('Mã đơn', esc(d.code))}${row('Dịch vụ', esc(d.packageName))}${row('Số tiền', money(d.amount))}${row('Cách trả', d.paidAt && esc(METHODS[d.paidMethod] || ''))}${row('Trả lúc', d.paidAt && day(d.paidAt))}${row('Rửa xong lúc', d.phase === 'done' && d.endedAt && day(d.endedAt))}</dl></section>
      ${tel ? `<a class="call" href="tel:${esc(tel)}">Gọi trạm ${esc(d.station.hotline)}</a>` : ''}</div>
      <p class="foot">Quý khách lưu trang này để xem lại khi cần. Biên nhận này không thay cho hóa đơn điện tử.</p>`;
  }
  function render() { const h = screen(); if (h !== last) { last = h; $('#track').innerHTML = h; } }
  /** Tới lượt: rung, kêu và đổi tên trang. Trình duyệt chỉ cho kêu sau khi khách đã chạm vào trang. */
  function ring(d) {
    const key = d.phase === 'called' ? d.bayName + d.callEndsAt : d.phase === 'held' ? 'held' : '';
    document.title = d.phase === 'called' ? `Tới lượt, mời vào ${d.bayName || 'khoang'}` : d.ticket ? `Số ${d.ticket}, theo dõi lượt rửa` : 'Theo dõi lượt rửa xe';
    if (key && key !== called) {
      if (navigator.vibrate) try { navigator.vibrate([400, 200, 400, 200, 400]); } catch (e) { /* máy không rung được */ }
      if (sound) [0, .5, 1].forEach((t) => { const o = sound.createOscillator(), g = sound.createGain(); o.frequency.value = 880; g.gain.value = .25; o.connect(g).connect(sound.destination); o.start(sound.currentTime + t); o.stop(sound.currentTime + t + .3); });
    }
    called = key;
  }
  let load_ = 0;
  async function load() {
    clearTimeout(timer); const turn = ++load_, stop = new AbortController(), t = setTimeout(() => stop.abort(), 10000);
    try {
      const r = await fetch('/api/public/washes/' + encodeURIComponent(id()), { cache: 'no-store', credentials: 'omit', signal: stop.signal });
      if (turn !== load_) return;
      if (r.status === 404) gone = true; else if (!r.ok) lost = true; else { data = await r.json(); skew = Date.parse(data.serverTime) - Date.now(); lost = gone = false; ring(data); }
    } catch (e) { if (turn === load_) lost = true; } finally { clearTimeout(t); }
    if (turn !== load_) return; render();
    const over = data && ['done', 'cancelled', 'problem'].includes(data.phase); if (!gone) timer = setTimeout(load, over ? 30000 : 5000);
  }
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-a=sound]')) return;
    const A = window.AudioContext || window.webkitAudioContext; if (A) { sound = new A(); if (sound.resume) sound.resume(); } else sound = null;
    if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});                       // Giữ màn hình sáng trong lúc chờ
    render();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !gone) load(); });
  addEventListener('hashchange', () => { data = null; gone = lost = false; called = ''; load(); });
  render(); load(); setInterval(() => { if (data && ['called', 'washing'].includes(data.phase)) render(); }, 1000);
})();
