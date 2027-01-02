/* Màn hình khách: 12 màn hình của đặc tả, dùng chung cho hai mô hình. Không có nút quản trị nào ở đây. */
(function () {
  'use strict';
  const C = window.Core, G = C.GROUPS;
  const A = () => window.App;
  const STEPS = ['Nhận diện', 'Dịch vụ', 'Thanh toán', 'Rửa xe', 'Xong'];
  const plate = (p, two) => { const t = C.plateText(p), m = t.match(/^(\S+) (\S+)$/); return p ? `<div class="plate${m ? ' p2' : ''}">${m ? `<span>${A().esc(m[1])}</span><span>${A().esc(m[2])}</span>` : A().esc(t)}</div>` : '<div class="plate none">Chưa rõ biển số</div>'; };

  // ---------- Hình vẽ ----------
  const icon = (g) => window.Scene.icon(g);
  /** Kiểu rửa duy nhất của nhóm xe này, để vẽ đúng khoang. Trạm bán cả hai kiểu thì theo gói đang chọn. */
  const modeOf = (k, s) => { const of = A().st.offers(k), x = of.find((y) => y.s.code === k.sel) || of[0]; return x ? x.s.mode : 'auto'; };
  // ---------- Ảnh chụp thật ----------
  /** Thứ tự chọn ảnh: ảnh trạm tự đặt trên Washconnect, rồi ảnh có sẵn đi kèm (anh/anh.js), rồi sơ đồ khoang. Ảnh hỏng thì tự lùi một bậc. */
  const BAD = new Set(), good = (u) => u && !BAD.has(u) ? u : '', stock = () => window.ANH || {};
  const photo = (g, self, run) => good((A().S.photos || {})[g]) || self && good(stock()[g + '-self']) || run && !self && good(stock()[g + '-run']) || good(stock()[g]);
  document.addEventListener('error', (e) => { const i = e.target; if (!i || i.tagName !== 'IMG' || !i.dataset.anh) return; BAD.add(i.dataset.anh); if (A()) { A().force = true; if (A().redraw) A().redraw(); } }, true);
  setInterval(() => BAD.clear(), 600000);                                                          // Mạng chập chờn: mười phút sau thử lại
  const img = (u, alt, cls) => `<img class="${cls || ''}" src="${A().esc(u)}" data-anh="${A().esc(u)}" alt="${A().esc(alt || '')}" decoding="async">`;
  /** Ảnh cho khung lớn ở bước này. Lúc cần chỉ hướng đi (mời vào, máy dừng, mời ra) thì luôn dùng sơ đồ, không dùng ảnh. */
  function shot(k, s, o) {
    const { st, S } = A(), g = o ? o.group : s && (s.group || s.guess);
    if (k.step === 'welcome') {
      const all = good((S.photos || {}).welcome); if (all) return [all];
      const kinds = Object.keys(G).filter((x) => st.cfg(k).services.some((y) => y.group === x && y.active !== false)).slice(0, 2);
      return kinds.map((x) => photo(x, st.cfg(k).services.some((y) => y.group === x && y.mode === 'self'))).filter(Boolean);
    }
    if (['found', 'plate'].includes(k.step)) return [st.photoOf && good(st.photoOf(s))].filter(Boolean);
    if (['service', 'order'].includes(k.step)) { const x = o ? o.service : st.cfg(k).services.find((y) => y.code === k.sel && y.group === g); return [x && good(x.img) || photo(g, x ? x.mode === 'self' : modeOf(k, s) === 'self')].filter(Boolean); }
    if (o && k.step === 'follow' && o.status === 'IN_PROGRESS' && !st.stuck(o)) return [photo(g, o.service.mode === 'self', true) || good(o.service.img)].filter(Boolean);
    return [];
  }
  /** Khung hình phía trên: ảnh chụp thật khi có, còn lại là sơ đồ khoang với xe của khách. */
  function stage(k, s, o) {
    const { st, S } = A(), g = s && (s.group || s.guess), base = { group: g === 'OTHER' ? '4W' : g }, bay = S.model === 1 ? S.machines[0].name : '';
    let v = null, flag = '', cls = '';
    if (k.step === 'welcome') { const m = S.machines[0], busy = S.model === 1 && ['washing', 'called'].includes(m.status), one = A().st.cfg(k).services[0]; v = { state: busy ? 'wait' : 'empty', name: bay || 'Khoang rửa', mode: one ? one.mode : 'auto' }; }
    else if (k.step === 'detecting') { v = { state: 'scan', group: base.group, name: 'Camera nhận diện biển số' }; }
    else if (k.step === 'found') { v = { ...base, state: 'ok', name: 'Camera nhận diện biển số' }; flag = 'Đã đọc biển số'; cls = 'ok'; }
    else if (['service', 'order'].includes(k.step)) { const mode = o ? o.service.mode : modeOf(k, s); v = { ...base, state: 'ready', name: bay || S.station.name, mode }; }
    else if (k.step === 'elsewhere') v = { ...base, state: 'wait', name: S.station.name };
    else if (o && k.step === 'paid') v = { ...base, state: 'ready', mode: o.service.mode, name: bay || S.station.name };
    else if (o && k.step === 'follow') {
      const m = st.machine(o.machine), name = (m && m.name) || bay || S.station.name, w = st.wash(o.id), n = w ? st.washStep(w) : 0, mode = o.service.mode;
      if (o.status === 'IN_PROGRESS') { const t = (o.service.steps[n] || '').toLowerCase(); v = { ...base, state: 'wash', mode, name, still: /vị trí|hoàn tất/.test(t), water: !/sấy|khô/.test(t) }; }
      else if (o.status === 'ASSIGNED') { v = { state: 'empty', mode, name }; flag = 'Tới lượt quý khách'; }
      else if (['COMPLETED', 'CLOSED'].includes(o.status)) { v = { ...base, state: 'done', mode, name }; }
      else if (o.status === 'DEVICE_ERROR' || st.stuck(o)) { v = { ...base, state: 'stop', mode, name }; flag = 'Khoang tạm dừng'; cls = 'bad'; }
    }
    const pics = shot(k, s, o), cam = ['found', 'plate'].includes(k.step);
    if (pics.length) return `<div class="stage photo${cam ? ' cam' : ''}">${pics.map((u) => img(u, cam ? 'Ảnh xe camera vừa chụp' : '')).join('')}${flag ? `<b class="flag ${cls}">${flag}</b>` : bay && v && ['welcome', 'follow'].includes(k.step) ? `<b class="flag at">${A().esc(v.name)}</b>` : ''}</div>`;
    return v ? `<div class="stage">${window.Scene.svg(v)}${flag ? `<b class="flag ${cls}">${flag}</b>` : ''}</div>` : '';
  }
  /** Lời dặn khi rửa, theo đúng loại xe và cách rửa của gói. */
  const care = (o) => o.service.mode === 'self' ? 'Nước và bọt tự tắt khi hết giờ.' : o.group === '2W' ? 'Mời quý khách đứng ngoài khoang trong lúc máy chạy.' : 'Mời quý khách ngồi trong xe, đóng kín cửa kính.';
  /** Việc người lái cần làm trước khi máy chạy, theo loại xe và cách rửa. */
  const enter = (o) => { const two = o.group === '2W', self = o.service.mode === 'self'; return [
    two ? 'Dắt xe vào khoang, dựng chân chống giữa.' : 'Lái chậm vào khoang, dừng đúng vị trí, về số P và kéo phanh tay.',
    two ? 'Rút chìa khóa, lấy mũ và đồ treo trên xe.' : self ? 'Xuống xe, đóng kín cửa và cửa kính.' : 'Đóng kín cửa kính, gập gương, tắt gạt mưa tự động.',
    self ? 'Bấm Bắt đầu rửa khi quý khách đã sẵn sàng.' : two ? 'Bước hẳn ra ngoài khoang trước khi máy chạy.' : 'Ngồi yên trong xe cho tới khi máy dừng hẳn.']; };
  const todo = (o) => `<ol class="todo">${enter(o).map((x) => `<li>${x}</li>`).join('')}</ol>`;
  /** Mã để khách mang lượt rửa theo trên điện thoại: số thứ tự, khoang được mời, biên nhận, tiền trạm còn giữ. */
  const track = (o, title, text) => A().trackLink && A().trackLink(o) ? `<div class="getapp track">${qr('track')}<div><h2>${title}</h2><p>${text}</p></div></div>` : '';
  const about = (x) => x.timed === false ? '' : `khoảng ${x.min} phút`;
  /** Mã khách nhìn thấy: khi nối thật là mã lượt của Washconnect, cũng là nội dung chuyển khoản. Chưa được cấp thì chưa hiện mã nào. */
  const no = (o) => o.code || (A().live ? '' : o.id);
  /** Trang nối Washconnect thật tự cấp mã QR thật (App.qr). Bản thử dùng hình mẫu. */
  function qr(seed) { if (A().qr) return A().qr(seed); let r = 0; for (const c of seed) r = (r * 31 + c.charCodeAt(0)) >>> 0; let d = ''; for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) { const f = (a, b) => x >= a && x < a + 7 && y >= b && y < b + 7; r = (r * 1103515245 + 12345) >>> 0; if (!f(0, 0) && !f(14, 0) && !f(0, 14) && !(x > 5 && x < 15 && y > 7 && y < 13) && r >>> 16 & 1) d += `M${x} ${y}h1v1h-1z`; }
    const e = (x, y) => `<path fill-rule="evenodd" d="M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}h5v5h-5zM${x + 2} ${y + 2}h3v3h-3z"/>`;
    return `<svg class="qr" viewBox="-1 -1 23 23" role="img" aria-label="Mã QR mẫu, không quét được"><path fill="#fff" d="M-1-1h23v23H-1z"/><path d="${d}"/>${e(0, 0)}${e(14, 0)}${e(0, 14)}<text x="10.5" y="11.6" text-anchor="middle" font-size="3.6" font-weight="800">THỬ</text></svg>`; }

  // ---------- Các màn hình ----------
  const pad = (k, letters) => `<div class="pad${letters ? ' abc' : ''}">${(letters ? '1234567890ABCDEFGHKLMNPRSTUVXYZ' : '1234567890').split('').map((c) => `<button type="button" data-a="key|${k.code}|${c}">${c}</button>`).join('')}<button type="button" class="del" data-a="key|${k.code}|DEL">Xóa</button></div>`;
  const box = (v, hint) => `<output class="typed${v ? '' : ' empty'}">${A().esc(v || hint)}</output>`;
  const rows = (a) => `<dl>${a.filter((r) => r).map(([t, d, c]) => `<div class="${c || ''}"><dt>${t}</dt><dd>${d}</dd></div>`).join('')}</dl>`;
  const methods = (k, st) => `<div class="pays">${st.methods(k).map((m) => `<button type="button" data-a="choose|${k.code}|${m}"><b>${C.METHODS[m]}</b><small>${{ QR: 'Mọi app ngân hàng', CARD: 'Chạm hoặc cắm thẻ', EWALLET: 'MoMo, ZaloPay, VNPay', APP: 'Xác nhận trên điện thoại', CASH: 'Nhân viên xác nhận đã thu', MOMO: 'Quét bằng app MoMo', ZALOPAY: 'Quét bằng app ZaloPay', VNPAY: 'Quét bằng app VNPay hoặc ngân hàng' }[m] || ''}</small></button>`).join('')}</div>${k.net ? '' : `<p class="warn">${A().live ? 'Kiosk đang mất mạng nên chưa bán được. Mời quý khách gọi nhân viên.' : 'Kiosk đang mất mạng nên chỉ nhận tiền mặt có nhân viên xác nhận.'}</p>`}`;
  const hello = (c) => /^Khách \d+$/.test(c.name) ? 'Chào quý khách trở lại' : `Xin chào ${A().esc(C.maskName(c.name))}`;
  function perks(c) {
    const { money, esc } = A(), v = c.vouchers.filter((x) => !x.used).length, own = c.app && !c.remote ? [`${c.points} điểm`, c.wallet ? `Ví ${money(c.wallet)}` : '', v ? `${v} voucher` : '', c.pack && c.pack.left ? `Gói còn ${c.pack.left} lượt` : ''].filter(Boolean) : [];
    return c.app || own.length ? `<p class="perks">${c.app ? `<span class="tag yes">Thành viên ${esc(c.tier) || 'mới'}</span>` : ''}${own.map((x) => `<span class="tag">${x}</span>`).join('')}</p>` : '';
  }
  /** Xe quen: mời rửa lại gói lần trước ngay trên màn hình chọn dịch vụ. */
  function again(k, s) {
    const { st, btn, money, esc } = A(), car = st.vehicle(s.plate), last = s.customerId && car && car.last && s.group === car.group && st.offers(k).find((x) => x.s.code === car.last.code && x.open);
    return last ? `<div class="last"><p><small>Lần trước, ngày ${new Date(car.last.at).toLocaleDateString('vi-VN')}</small><b>${esc(last.s.name)}</b></p>${btn(`Rửa như lần trước, ${money(last.price)}`, 'again|' + k.code)}</div>` : '';
  }
  const TONES = [['SAC', 'Sắc'], ['HUYEN', 'Huyền'], ['HOI', 'Hỏi'], ['NGA', 'Ngã'], ['NANG', 'Nặng']];
  function letters(k) {
    const b = (v, t, cls) => `<button type="button" class="${cls || ''}" data-a="key|${k.code}|${v}">${t || v}</button>`, row = (x) => [...x].map((c) => b(c)).join('');
    return `<div class="abc-vn">${row('QWERTYUIOP')}${row('ASDFGHJKLĐ')}${row('ZXCVBNM')}${b('DEL', 'Xóa', 'x3')}${row('ĂÂÊÔƠƯ')}${b('SPACE', 'Dấu cách', 'x4')}${TONES.map(([v, t]) => b(v, t, 'x2 tone')).join('')}</div>`;
  }
  function info(k, s, paid) {
    const { st, btn, esc } = A(), f = st.form(k), ready = f.name.trim().length > 1 && /^0\d{9}$/.test(f.phone), next = f.at === 'name' && f.phone.length < 10;
    const field = (id, label, v, hint) => `<button type="button" class="field${f.at === id ? ' on' : ''}" data-a="field|${k.code}|${id}" aria-pressed="${f.at === id}"><small>${label}</small><b class="${v ? '' : 'hint'}">${esc(v || hint)}</b></button>`;
    return `<div class="who">${plate(s.plate)}<h1>Thông tin của quý khách</h1>${paid ? '' : btn('Sửa lại', 'back|' + k.code, { cls: 'ghost' })}</div><div class="fields">${field('name', 'Họ và tên', f.name, 'Nguyễn Văn An')}${field('phone', 'Số điện thoại', f.phone.replace(/^(\d{4})(\d{1,3})(\d*)$/, '$1 $2 $3').trim(), '09xx xxx xxx')}</div>
      ${f.at === 'name' ? letters(k) : pad(k)}<p class="soft">Trạm lưu tên, số điện thoại, biển số và loại xe để nhận ra quý khách lần sau và tích điểm.</p>
      <div class="acts">${next ? btn('Tiếp, nhập số điện thoại', `field|${k.code}|phone`, { cls: 'main', off: f.name.trim().length < 2 }) : btn('Đồng ý và ghi nhận', 'register|' + k.code, { cls: 'main', off: !ready })}${paid || A().S.ownerInfo === 'required' ? '' : btn('Để sau, rửa ngay', 'skip|' + k.code, { cls: 'ghost' })}${paid ? btn('Quay lại', 'back|' + k.code, { cls: 'ghost' }) : ''}</div>
      ${paid || !A().appLink() ? '' : `<div class="getapp">${qr('app' + s.plate)}<div><h2>Hoặc tải App để điền</h2><p>Quét mã, điền thông tin trên điện thoại. Kiosk tự đi tiếp khi quý khách đăng ký xong.</p>${btn('Thử: đã đăng ký trong App', 'joinApp|' + k.code, { cls: 'sim' })}</div></div>`}`;
  }
  const V = {
    welcome(k) {
      const { st, S, btn, esc, money } = A(), all = S.machines.filter((m) => m.status !== 'error' && m.status !== 'paused'), busy = all.filter((m) => m.taken || ['washing', 'called'].includes(m.status)).length, free = all.length - busy;
      if (!all.length && !k.paused) return `<h1>Khoang rửa đang tạm ngưng</h1><p class="big">Trạm chưa nhận xe lúc này. Mời quý khách gọi nhân viên hoặc quay lại sau.</p>`;
      if (k.paused) return `<h1>Kiosk đang tạm ngưng</h1><p class="big">${S.model === 2 ? 'Mời quý khách sang làn bên cạnh.' : 'Mời quý khách quay lại sau hoặc gọi nhân viên.'}</p>${k.why ? `<p class="soft">${esc(k.why)}</p>` : ''}`;
      const sell = st.cfg(k).services.filter((x) => x.active !== false && S.sold[x.code] !== false), kinds = Object.keys(G).map((g) => [g, sell.filter((x) => x.group === g).map((x) => st.price(x))]).filter((x) => x[1].length);
      const state = S.model === 1 ? (busy ? 'Khoang rửa đang có xe, quý khách vẫn mua được' : 'Khoang rửa đang trống') : S.waiting || S.queue.length ? `${S.waiting || S.queue.length} xe đang chờ, ${free} trên ${all.length} khoang trống` : `${free} trên ${all.length} khoang đang trống`;
      return `<div class="hello"><p class="state"><i class="pulse${busy && !free ? ' busy' : ''}"></i>${state}</p><h1>${esc(st.cfg(k).welcome)}</h1><p class="big">Dừng xe trước vạch, camera tự đọc biển số.</p></div>
        ${btn('Chạm để bắt đầu', 'come|' + k.code, { cls: 'go' })}
        <ul class="from">${kinds.map(([g, p]) => `<li>${icon(g)}<span>${G[g]}</span><b>${p.length > 1 && Math.min(...p) < Math.max(...p) ? '<small>từ</small> ' : ''}${money(Math.min(...p))}</b></li>`).join('')}</ul>
        ${A().live ? '' : `<div class="acts trycar">${btn('Thử: xe đã có thông tin', `come|${k.code}|cu`, { cls: 'sim' })}${btn('Thử: xe chưa có thông tin', `come|${k.code}|moi`, { cls: 'sim' })}</div>`}`;
    },
    detecting: (k, s) => `<h1>Đang nhận diện biển số</h1><p class="big">Mời quý khách dừng xe trước vạch và giữ yên trong giây lát.</p><div class="scan"><i></i></div>`,
    /** Camera đọc xong: xe đã có thông tin thì tự sang chọn dịch vụ, xe chưa có thì khách xác nhận biển số rồi điền thông tin. */
    found(k, s) {
      const { st, btn, L, W } = A(), c = st.customer(s.customerId), g = s.group || s.guess;
      const top = `<div class="found">${plate(s.plate)}<p class="kind">${G[g]}</p></div>`;
      if (!c) return `${top}<div class="ask"><p class="hint">Xe chưa có thông tin</p><h1>Biển số này đúng chưa?</h1><p class="big">Điền tên và số điện thoại để lần sau trạm tự nhận ra xe.${A().S.ownerInfo === 'required' ? '' : ' Quý khách cũng có thể rửa ngay, không cần điền.'}</p></div>
        <div class="acts">${btn('Đúng, điền thông tin', 'okPlate|' + k.code, { cls: 'main' })}${A().S.ownerInfo === 'required' ? '' : btn('Đúng, rửa ngay', 'quick|' + k.code, { cls: 'second' })}${btn('Biển số chưa đúng', 'typePlate|' + k.code, { cls: 'ghost' })}</div>`;
      return `${top}<div class="ask"><p class="hint yes">Xe đã có thông tin</p><h1>${hello(c)}</h1>${perks(c)}</div>
        <div class="auto"><div class="bar">${W('found', 100 - k.wait / C.FOUND_MS * 100)}</div><p>Tự chuyển sang chọn dịch vụ sau ${L('found', Math.max(1, Math.ceil(k.wait / 1000)))} giây</p></div>
        <div class="acts">${btn('Biển số chưa đúng', 'typePlate|' + k.code, { cls: 'ghost' })}</div>`;
    },
    /** Chỉ dừng ở đây khi camera đọc mờ, chưa rõ loại xe, hoặc khách muốn sửa. */
    plate(k, s) {
      const { st, btn } = A(), c = st.customer(s.customerId), pick = s.group || (s.sure ? s.guess : null);
      return `<h1>${c ? hello(c) : s.source !== 'ANPR' ? 'Xe của quý khách là loại nào?' : 'Đây có phải xe của quý khách?'}</h1><div class="who">${plate(s.plate)}${btn('Sửa biển số', 'typePlate|' + k.code, { cls: 'ghost' })}</div>
        ${s.source === 'ANPR' && (s.conf < 80 || s.doubt) ? '<p class="warn">Camera đọc chưa rõ. Mời quý khách so lại với biển số trên xe.</p>' : ''}${c ? perks(c) : ''}
        <h2>${pick ? 'Loại xe' : 'Mời quý khách chọn loại xe'}</h2><div class="kinds">${Object.keys(G).map((g) => { const has = st.cfg(k).services.some((x) => x.group === g && x.active !== false); return g === 'OTHER' && !has ? '' : `<button type="button" data-a="kind|${k.code}|${g}" class="${g === pick ? 'on' : ''}" aria-pressed="${g === pick}">${g === 'OTHER' ? '<span class="veh q">?</span>' : icon(g)}<b>${G[g]}</b>${has ? '' : '<small>Trạm chưa phục vụ</small>'}</button>`; }).join('')}</div>
        <div class="acts">${btn(c ? 'Chọn dịch vụ' : 'Đúng xe của tôi', 'okPlate|' + k.code, { cls: 'main', off: !pick })}</div>`;
    },
    typePlate: (k, s) => `<h1>${s.readPlate ? 'Sửa biển số' : 'Nhập biển số xe'}</h1>${s.readPlate ? '' : '<p>Camera chưa đọc được biển số. Mời quý khách nhập bằng tay, hoặc nhích xe lại gần vạch để camera đọc lại.</p>'}${box(k.buf && C.plateText(k.buf), 'Ví dụ 51K-123.45')}${pad(k, true)}<div class="acts">${A().btn('Xong', 'savePlate|' + k.code, { cls: 'main', off: k.buf.length < 7 })}</div>`,
    /** Xe chưa có thông tin: biển số có sẵn từ camera, khách điền họ tên và số điện thoại, hoặc tải App. */
    join: (k, s) => info(k, s, false),
    register: (k, s) => info(k, s, true),
    otp: (k) => `<h1>Số này đã có hồ sơ</h1><p>Mời nhập mã 6 số vừa gửi tới ${A().esc(k.phone.slice(0, 3) + '****' + k.phone.slice(-3))} để thêm xe này vào hồ sơ của quý khách.</p><p class="try">Bản thử: mã là 123456</p>${box(k.buf.replace(/./g, '$& ').trim(), '6 số')}${pad(k)}<div class="acts">${A().btn('Xác minh', 'otp|' + k.code, { cls: 'main', off: k.buf.length < 6 })}${A().btn('Quay lại', 'back|' + k.code, { cls: 'ghost' })}</div>`,
    service(k, s) {
      const { st, btn, money, esc } = A(), c = st.customer(s.customerId), of = st.offers(k), sel = of.find((x) => x.s.code === k.sel);
      if (!of.length) return `<h1>Trạm chưa có gói cho ${G[s.group].toLowerCase()}</h1><p class="big">Mời quý khách gọi nhân viên để được hướng dẫn, hoặc chọn lại loại xe nếu chưa đúng.</p><div class="acts">${btn('Gọi nhân viên', 'help|' + k.code, { cls: 'main' })}${btn('Chọn lại loại xe', 'back|' + k.code, { cls: 'ghost' })}</div>`;
      const same = of.every((x) => x.s.mode === of[0].s.mode);
      return `<div class="car">${plate(s.plate)}<p>${c ? `<b>${hello(c)}</b>` : ''}<span>${G[s.group]}${same ? of[0].s.mode === 'self' ? ', khách tự rửa' : ', máy rửa tự động' : ''}</span></p>${btn('Đổi loại xe', 'back|' + k.code, { cls: 'ghost' })}</div>
        <h1>Chọn dịch vụ cho ${G[s.group].toLowerCase()}</h1>${again(k, s)}<div class="svcs${of.length > 4 ? ' many' : ''}${of.some((y) => good(y.s.img)) ? ' pics' : ''}">${of.map((x) => { const on = k.sel === x.s.code; return `<button type="button" data-a="pick|${k.code}|${esc(x.s.code)}" class="${on ? 'on' : ''}"${x.open ? '' : ' disabled'} aria-pressed="${on}">${of.some((y) => good(y.s.img)) ? `<span class="pic">${good(x.s.img) ? img(x.s.img) : ''}</span>` : ''}<span class="what"><b>${esc(x.s.name)}</b>${x.s.desc ? `<span>${esc(x.s.desc)}</span>` : ''}<small>${[same ? '' : x.s.mode === 'self' ? 'Khách tự rửa' : 'Máy rửa tự động', about(x.s)].filter(Boolean).join(', ')}</small></span><span class="pr">${money(x.price)}${x.price < x.s.price ? `<s>${money(x.s.price)}</s>` : ''}<em class="${!x.open ? 'no' : x.eta ? 'wait' : 'yes'}">${!x.open ? 'Tạm hết khoang' : st.unsure ? '' : x.eta ? `Chờ khoảng ${x.eta} phút` : 'Vào rửa ngay'}</em></span></button>`; }).join('')}</div>
        ${of.some((x) => x.open) ? '' : `<p class="warn">Khoang cho ${G[s.group].toLowerCase()} đang tạm ngưng. Quý khách chưa phải trả tiền. Mời gọi nhân viên để được hướng dẫn.</p>`}
        ${sel && (sel.s.steps.length > 1 || sel.s.cond) ? `<div class="detail"><h2>Các bước của gói</h2><ol>${sel.s.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>${sel.s.cond ? `<p>${esc(sel.s.cond)}</p>` : ''}</div>` : ''}
        <div class="acts">${btn(sel ? `Tiếp tục, ${money(sel.price)}` : 'Mời chọn một gói', 'toOrder|' + k.code, { cls: 'main', off: !sel })}</div>`;
    },
    order(k, s, o) {
      const { st, btn, money, esc } = A(), c = st.customer(o.customerId), v = c && c.vouchers.find((x) => !x.used), pk = c && c.pack && c.pack.left > 0 && c.pack.service === o.service.code, any = c && (v || c.wallet > 0 || pk);
      return `<h1>Xác nhận và thanh toán</h1><div class="car">${plate(o.plate)}<p><b>${esc(o.service.name)}</b><span>${[G[o.group], about(o.service)].filter(Boolean).join(', ')}</span></p>${btn('Chọn gói khác', 'back|' + k.code, { cls: 'ghost' })}</div>${rows([no(o) ? ['Mã đơn', no(o)] : null, o.service.desc ? ['Gói gồm', esc(o.service.desc)] : null, o.list === o.total ? null : ['Giá niêm yết', money(o.list)], o.list > o.price && !o.pack ? ['Khuyến mại', '-' + money(o.list - o.price)] : null, o.pack ? ['Gói đã mua', 'Trừ 1 lượt'] : null, o.voucherOff ? ['Voucher ' + esc(o.voucher), '-' + money(o.voucherOff)] : null, o.wallet ? ['Trừ từ ví', '-' + money(o.wallet)] : null, ['Tổng thanh toán', money(o.total), 'total']])}
        ${any ? o.verified ? `<div class="ben">${pk ? btn(`${o.pack ? 'Đang dùng' : 'Dùng'} gói đã mua`, `ben|${k.code}|pack`, { cls: o.pack ? 'on' : 'ghost' }) : ''}${v ? btn(`${o.voucher ? 'Đang dùng' : 'Dùng'} voucher ${money(v.value)}`, `ben|${k.code}|voucher`, { cls: o.voucher ? 'on' : 'ghost', off: o.pack }) : ''}${c.wallet > 0 ? btn(`${o.useWallet ? 'Đang trừ' : 'Trừ'} ví ${money(c.wallet)}`, `ben|${k.code}|wallet`, { cls: o.useWallet ? 'on' : 'ghost', off: o.pack }) : ''}</div>` : `<div class="ben">${btn('Dùng ví, voucher hoặc gói đã mua', 'ask|' + k.code, { cls: 'ghost' })}</div>` : ''}
        ${o.total ? `<h2>Chọn cách trả tiền</h2>${methods(k, st)}` : `<div class="acts">${btn('Xác nhận, không phải trả thêm', 'toPay|' + k.code, { cls: 'main' })}</div>`}${A().live ? '<p class="sure">Nếu máy lỗi hoặc xe chưa được rửa, trạm rửa lại hoặc trả lại tiền cho quý khách.</p>' : ''}`;
    },
    verify: (k) => `<h1>Xác minh để dùng quyền lợi</h1><p>Biển số chưa đủ để xác nhận chủ tài khoản. Mời nhập mã 6 số vừa gửi tới điện thoại, hoặc bấm xác nhận trong App.</p><p class="try">Bản thử: mã là 123456</p>${box(k.buf.replace(/./g, '$& ').trim(), '6 số')}${pad(k)}<div class="acts">${A().btn('Xác minh', 'verify|' + k.code, { cls: 'main', off: k.buf.length < 6 })}${A().btn('Thử: đã xác nhận trong App', 'verifyApp|' + k.code, { cls: 'sim' })}${A().btn('Quay lại', 'back|' + k.code, { cls: 'ghost' })}</div>`,
    pay(k, s, o) {
      const { st, btn, money, L, mmss, esc } = A(), p = st.current(o);
      if (k.busy) return `<h1>Đang tạo đơn</h1><p class="big">Mời quý khách chờ trong giây lát.</p><div class="scan"><i></i></div>`;
      if (!p) return `<h1>Chọn cách thanh toán</h1><p class="big">Số tiền: <b>${money(o.total)}</b></p>${methods(k, st)}`;
      const how = { QR: 'Mở app ngân hàng và quét mã', CARD: 'Chạm hoặc cắm thẻ vào máy đọc thẻ', EWALLET: 'Mở ví điện tử và quét mã', APP: 'Mở App và bấm Xác nhận trả tiền', CASH: 'Mời quý khách trả tiền cho nhân viên', MOMO: 'Mở app MoMo và quét mã', ZALOPAY: 'Mở app ZaloPay và quét mã', VNPAY: 'Mở app VNPay hoặc ngân hàng và quét mã' }[p.method];
      return `<h1>${how}</h1><div class="paying">${['QR', 'EWALLET', 'MOMO', 'ZALOPAY', 'VNPAY'].includes(p.method) ? qr(p.id + o.id) : `<div class="ticket">${o.code || o.id.slice(-4)}<small>Mã đơn của quý khách</small></div>`}<div><p class="sum">${money(p.amount)}</p><p>${esc(o.service.name)}, đơn ${no(o)}</p><p class="state"><i class="pulse"></i>${p.held ? 'Đang chờ mạng để xác nhận tiền' : 'Đang chờ xác nhận tiền'}</p><p class="soft">Còn ${L('pay', mmss((k.payMs || C.PAY_MS) - k.idle))}. ${p.manual ? 'Trả tiền xong, mời quý khách báo nhân viên xác nhận.' : 'Hệ thống tự chuyển khi nhận được tiền.'}</p>${p.bank ? `<p class="soft">${esc(p.bank)}. Nội dung chuyển khoản: <b>${esc(no(o))}</b></p>` : ''}</div></div>${A().live && p.method !== 'CASH' ? '<p class="sure"><b>Đã trả tiền mà màn hình chưa đổi?</b> Quý khách đừng trả lần hai. Giữ lại biên lai trên điện thoại và bấm Gọi nhân viên.</p>' : ''}
        <div class="acts">${p.method === 'CASH' ? (A().live ? '' : '<p class="try">Thu ngân bấm "Đã thu" ở Quản lý trạm, mục Thanh toán</p>') : btn('Thử: tiền đã về', `money|${p.id}`, { cls: 'sim', off: p.held }) + btn('Thử: trả tiền lỗi', `moneyFail|${o.id}`, { cls: 'sim' })}${btn('Đổi cách trả', 'back|' + k.code, { cls: 'ghost' })}</div>`;
    },
    paid: (k, s, o) => `<div class="done"><span class="tick"></span><h1>Đã nhận thanh toán</h1><p class="sum">${o.total ? A().money(o.total) : 'Không phải trả thêm'}</p><p class="big">Đang xếp khoang rửa cho quý khách.</p></div>`,
    elsewhere: (k) => `<h1>Xe này đang được phục vụ</h1><p class="big">Biển số vừa đọc đang mở ở ${A().esc((A().st.kiosk(k.other) || { name: 'kiosk khác' }).name)}. Hệ thống không tạo đơn thứ hai.</p><p>Nếu không phải xe của quý khách, mời gọi nhân viên.</p>`,
    follow(k, s, o) {
      const { st, btn, L, W, mmss, S, esc, hms, money } = A(), m = st.machine(o.machine), w = st.wash(o.id), two = S.model === 2;
      const quit = A().live && two ? btn('Xong, nhường kiosk cho xe sau', 'release|' + k.code, { cls: 'main' }) : A().live ? '' : two || k.waiting.length || ['QUEUED', 'IN_PROGRESS'].includes(o.status) ? btn('Nhường màn hình cho xe sau', 'release|' + k.code, { cls: 'ghost' }) : '';
      const count = k.wait > 0 ? `<p class="soft">Màn hình về đầu sau ${L('back', Math.ceil(k.wait / 1000))} giây</p>` : '';
      const join = A().live || o.customerId || !['QUEUED', 'ASSIGNED', 'IN_PROGRESS'].includes(o.status) ? '' : btn('Ghi nhận thông tin để tích điểm', 'register|' + k.code, { cls: 'ghost' });
      if (st.stuck(o)) return `<h1>Máy đang gặp sự cố</h1><p class="big">Xin lỗi quý khách. Đơn ${no(o)} đã trả tiền và được giữ nguyên. Nhân viên đang tới để mở lại máy hoặc hoàn tiền.</p>`;
      if (o.status === 'MANUAL_REVIEW') return `<h1>Mời quý khách gặp nhân viên</h1><p class="big">Trạm đã mời hai lần mà xe chưa vào máy. Đơn ${no(o)} vẫn còn hiệu lực, nhân viên sẽ xếp lại lượt.</p>`;
      const code = no(o) ? ['Mã đơn', no(o)] : null;
      if (o.status === 'QUEUED') return `<h1>Mời quý khách chờ tới lượt</h1><div class="turn"><p class="ticket">${L('ticket', o.ticket || '...')}<small>Số thứ tự</small></p><p><b>${L('pos', st.position(o) > 1 ? st.position(o) - 1 + ' xe' : 'Kế tiếp')}</b><small>${st.position(o) > 1 ? 'Còn phía trước' : 'Không còn xe phía trước'}</small></p><p><b>${L('eta', `${st.eta(o.service.code, o.id) || 1} phút`)}</b><small>Dự kiến</small></p></div>${rows([['Dịch vụ', esc(o.service.name)], ['Biển số', C.plateText(o.plate)], code])}<p class="big">Mời quý khách đỗ xe ở khu chờ. Bảng gọi số sẽ mời xe khi tới lượt.</p>${track(o, 'Theo dõi trên điện thoại', 'Quét mã để xem còn mấy xe, khoang được mời và biên nhận. Điện thoại báo khi tới lượt.')}<div class="acts">${quit}${join}</div>${count}`;
      const wait = st.asked && st.asked(o);
      if (o.status === 'ASSIGNED' && wait === 'wait') return `<h1>Đang chờ máy chạy</h1><p class="big">Washconnect đã gửi lệnh tới ${esc(m.name)}. ${care(o)}</p><div class="scan"><i></i></div>${track(o, 'Mang theo trên điện thoại', 'Quét mã để xem biên nhận và tình trạng lượt rửa.')}`;
      if (o.status === 'ASSIGNED') return `${wait === 'late' ? '<p class="err" role="alert">Máy chưa nhận lệnh chạy. Mời quý khách bấm lại hoặc gọi nhân viên. Tiền đã trả vẫn được giữ.</p>' : ''}<h1>Mời xe vào ${esc(m.name)}</h1>${two ? `<div class="turn"><p class="ticket call">${o.ticket}<small>Số thứ tự</small></p><div class="wide">${todo(o)}</div></div>` : todo(o)}${two && A().live ? '<p class="soft">Trạm giữ khoang trong 3 phút. Nếu quý khách vào chưa kịp, xe được mời lại thêm một lần.</p>' : ''}${track(o, 'Mang theo trên điện thoại', 'Quét mã để xem biên nhận và tình trạng lượt rửa.') || rows([['Dịch vụ', esc(o.service.name)], ['Biển số', C.plateText(o.plate)], code])}${!two && A().live && o.service.mode !== 'self' ? `<p class="warn">${o.group === '2W' ? 'Chỉ bấm bắt đầu khi không còn ai trong khoang.' : 'Quý khách đang ngồi trong xe thì nhân viên bấm bắt đầu giúp. Chỉ bấm khi không còn ai đứng trong khoang.'}</p>` : ''}<div class="acts">${S.auto || two && A().live ? '' : btn(o.service.mode === 'self' ? 'Bắt đầu rửa' : A().live ? 'Xe đã vào vị trí, bắt đầu rửa' : 'Thử: xe đã vào vị trí', 'start|' + m.code, { cls: A().live || o.service.mode === 'self' ? 'main' : 'sim', ask: A().live && o.service.mode !== 'self' ? 'Khoang đã trống người? Bấm lần nữa' : '' })}${two ? quit : ''}${join}</div>${count}`;
      if (o.status === 'IN_PROGRESS') { const n = st.washStep(w), steps = o.service.steps; return `<div class="now"><div>${steps.length > 1 ? `<p>Đang thực hiện, bước ${n + 1} trên ${steps.length}</p>` : ''}<h1>${esc(steps[n])}</h1></div><p class="left">${st.linked && w.left <= 1000 ? '<small>Máy đang</small>Sắp xong' : `<small>${o.service.timed === false ? 'Tối đa' : 'Còn khoảng'}</small>${L('left', mmss(w.left))}`}</p></div><div class="bar">${W('wash', 100 - w.left / w.total * 100)}</div>${steps.length > 1 ? `<ol class="stages">${steps.map((x, i) => `<li class="${i < n ? 'ok' : i === n ? 'on' : ''}">${esc(x)}</li>`).join('')}</ol>` : ''}<p class="big">${care(o)}</p><p class="soft">${esc(o.service.name)}, xe ${plateText(o)}${no(o) ? `, đơn ${no(o)}` : ''}</p><div class="acts">${o.service.mode === 'self' ? btn('Tôi rửa xong', 'finish|' + m.code, { ask: 'Bấm lần nữa để kết thúc' }) : ''}${quit}${join}</div>${count}`; }
      if (o.status === 'COMPLETED') return `<div class="over"><span class="tick"></span><div><h1>Rửa xong, mời xe ra</h1><p class="big">Cảm ơn quý khách. ${o.group === '2W' ? 'Mời dắt xe ra khỏi khoang và kiểm tra lại chìa khóa, mũ, đồ treo trên xe.' : 'Mời mở gương, bật lại gạt mưa rồi lái xe ra khỏi khoang.'}</p></div></div>${rows([['Biển số', C.plateText(o.plate)], ['Dịch vụ', esc(o.service.name)], ['Hoàn thành lúc', hms(o.doneAt)], code, o.points ? ['Điểm vừa cộng', o.points] : null, ['Đã trả', money(o.total), 'total']])}${track(o, 'Giữ biên nhận', 'Quét mã để lưu biên nhận trên điện thoại.')}<div class="acts">${S.auto ? '' : btn('Thử: xe qua camera lối ra', 'exit|' + o.plate, { cls: 'sim' })}</div>`;
      if (o.status === 'CLOSED') return `<div class="over"><span class="tick"></span><div><h1>Cảm ơn quý khách, hẹn gặp lại</h1><p class="big">Xe ${plateText(o)} đã ra lúc ${hms(o.exitedAt)}.</p></div></div>${count}`;
      if (o.status === 'REFUNDED') return `<h1>Đã hoàn tiền cho quý khách</h1><p class="big">Đơn ${no(o)}. Mong quý khách thông cảm.</p>${count}`;
      return `<h1>Máy vừa dừng, nhân viên đang tới</h1><p class="big">Xin lỗi quý khách. Đơn ${no(o)} đã trả tiền${A().live ? '. Washconnect đã ghi lại số tiền này để bù cho quý khách.' : ' nên quý khách sẽ được chuyển sang máy khác hoặc hoàn tiền.'}</p><p>Mời quý khách giữ xe đứng yên.</p>${track(o, 'Xem khoản tiền trạm đang giữ', 'Quét mã để theo dõi tới khi trạm rửa lại hoặc trả lại tiền.')}`;
    },
  };
  const plateText = (o) => A().esc(C.plateText(o.plate));
  const at = (k, o) => ({ welcome: 0, detecting: 1, found: 1, join: 1, register: o ? 4 : 1, otp: o ? 4 : 1, plate: 1, typePlate: 1, elsewhere: 1, service: 2, order: 3, verify: 3, pay: 3, paid: 3 }[k.step] ?? (o && ['COMPLETED', 'CLOSED'].includes(o.status) ? 5 : 4));

  /** Thân máy đứng bao quanh màn hình dọc. Chỉ để xem trên máy tính, toàn màn hình thì ẩn. */
  const device = (screen) => `<div class="unit"><p class="cap" aria-hidden="true">RỬA XE</p>${screen}<div class="desk-top" aria-hidden="true"><i></i><i></i><i></i></div></div>`;
  window.Kiosk = {
    icon, plate,
    screen(k) {
      const { st, S, esc, btn, L } = A(), s = st.session(k.sid), o = st.orderOf(k.sid), n = at(k, o);
      const head = `<header><img class="mark" src="logo.svg" alt=""><b class="name">${esc(S.station.name)}</b>${S.model === 2 && k.lane ? `<span class="where">Làn ${esc(k.lane)}</span>` : ''}${k.net ? '' : '<span class="off">Mất kết nối</span>'}<span class="clk">${L('clk', new Date(S.clock).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }))}</span></header>`;
      if (!k.up) return device(`<section class="kiosk offed"><p>${esc(k.name)} đang tắt</p><small>Bật lại ở Quản lý trạm, mục Thiết bị.</small></section>`);
      const left = A().live && !k.wait && !k.busy && ['found', 'plate', 'typePlate', 'join', 'service', 'order'].includes(k.step) ? C.IDLE_MS - k.idle : 0;
      const mid = !['welcome', 'follow', 'paid', 'elsewhere', 'detecting', 'found'].includes(k.step), view = k.paused && k.step === 'welcome' ? '' : stage(k, s, o);
      /* Nhiều gói hoặc nhiều cách trả tiền: màn hình dọc bỏ hình để mọi lựa chọn nằm trọn một màn hình. */
      const dense = k.step === 'service' && st.offers(k).length > 2 || k.step === 'order' && st.methods(k).length > 3;
      return device(`<section class="kiosk s-${k.step}${o && k.step === 'follow' ? ' o-' + o.status.toLowerCase() : ''}${view ? '' : ' plain'}${dense ? ' dense' : ''}${k.step === 'service' && st.offers(k).length === 3 && !st.offers(k).some((x) => good(x.s.img)) ? ' few' : ''}" aria-label="${esc(k.name)}">${head}${k.step === 'welcome' ? '' : `<ol class="steps">${STEPS.map((t, i) => `<li class="${i + 1 < n ? 'ok' : i + 1 === n ? 'on' : ''}"${i + 1 === n ? ' aria-current="step"' : ''}><i>${i + 1}</i><span>${t}</span></li>`).join('')}</ol>`}
        <div class="kmain">${view}<div class="kbody">${k.err ? `<p class="err" role="alert">${esc(k.err)}</p>` : ''}${k.ok ? `<p class="okay" role="status">${esc(k.ok)}</p>` : ''}${V[k.step](k, s, o)}</div></div>
        ${left > 0 && left <= 20000 ? `<div class="still" role="alert"><p><b>Quý khách còn ở đây không?</b> Màn hình về đầu sau ${L('still', Math.ceil(left / 1000))} giây. Quý khách chưa bị trừ tiền.</p>${btn('Còn, tiếp tục', 'stay|' + k.code, { cls: 'main' })}</div>` : ''}
        <footer>${k.waiting.length ? `<b class="next">${k.waiting.length} xe chờ sau</b>` : ''}${mid ? btn('Hủy lượt này', 'cancel|' + k.code, { ask: 'Bấm lần nữa để hủy' }) : `<span class="hot">${A().live ? S.station.hotline ? 'Hotline ' + esc(S.station.hotline) : '' : 'Hotline 1900 0000 (số mẫu)'}</span>`}<span class="fb">${btn(k.help ? (A().live ? 'Đã báo nhân viên' : 'Nhân viên đang tới') : 'Gọi nhân viên', 'help|' + k.code, { off: k.help })}${A().live ? '' : btn(A().full ? 'Thu nhỏ' : 'Toàn màn hình', 'full')}</span></footer></section>`);
    },
  };
  document.addEventListener('DOMContentLoaded', () => {
    const a = App.act, st = App.st;
    Object.assign(a, { come: (k, kind) => App.come(k, kind), manual: (k) => st.startManual(k), okPlate: (k) => st.confirmPlate(k), typePlate: (k) => st.typePlate(k), key: (k, c) => st.key(k, c), field: (k, f) => st.field(k, f), savePlate: (k) => st.savePlate(k), register: (k) => st.register(k), skip: (k) => st.skipJoin(k), quick: (k) => st.quick(k), stay: (k) => st.stay(k), joinApp: (k) => { const s = st.session(st.kiosk(k).sid); st.joinApp(k); App.who = s.customerId; }, otp: (k) => st.otp(k), again: (k) => st.again(k), kind: (k, g) => { st.setKind(k, g); const s = st.session(st.kiosk(k).sid); if (s.source !== 'ANPR') st.confirmPlate(k); }, pick: (k, c) => st.pick(k, c), toOrder: (k) => st.toOrder(k), back: (k) => st.back(k), ben: (k, w) => st.benefit(k, w), ask: (k) => st.askVerify(k), verify: (k) => st.verify(k), verifyApp: (k) => st.verify(k, true), toPay: (k) => st.toPay(k), choose: (k, m) => st.choose(k, m), money: (p) => st.confirmPayment(p), moneyFail: (o) => st.failPayment(st.order(o), 'Ngân hàng từ chối'), release: (k) => st.release(k), start: (m) => st.start(m), finish: (m) => st.finish(m, 'Khách'), cancel: (k) => st.cancel(k), help: (k) => st.help(k), exit: (p) => st.exit(p) });
  });
})();
