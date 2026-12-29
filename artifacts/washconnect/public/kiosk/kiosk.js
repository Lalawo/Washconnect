/* Màn hình khách: 12 màn hình của đặc tả, dùng chung cho hai mô hình. Không có nút quản trị nào ở đây. */
(function () {
  'use strict';
  const C = window.Core, G = C.GROUPS;
  const A = () => window.App;
  const STEPS = ['Nhận diện xe', 'Dịch vụ', 'Thanh toán', 'Rửa xe', 'Xe ra'];
  const plate = (p, two) => { const t = C.plateText(p), m = t.match(/^(\S+) (\S+)$/); return p ? `<div class="plate${m ? ' p2' : ''}">${m ? `<span>${A().esc(m[1])}</span><span>${A().esc(m[2])}</span>` : A().esc(t)}</div>` : '<div class="plate none">Chưa rõ biển số</div>'; };

  // ---------- Hình vẽ ----------
  const CAR = '<g><path d="M40 150c0-22 14-30 42-34l38-40c8-8 18-12 30-12h96c14 0 24 4 32 13l34 38 34 6c18 4 26 14 26 30v22a8 8 0 0 1-8 8H48a8 8 0 0 1-8-8z" fill="#f4f7fb"/><path d="M40 158h332v15a8 8 0 0 1-8 8H48a8 8 0 0 1-8-8z" fill="#c9d3df"/><path d="M132 86c5-5 11-8 19-8h36v36H105zM199 78h45c9 0 15 3 21 9l24 27h-90z" fill="#24405f"/><path d="M352 134h18c2 5 2 10 2 14h-14c-6 0-8-8-6-14z" fill="#ffd100"/><path d="M42 134h14v13H40c0-5 0-9 2-13z" fill="#c81e1e"/><circle cx="110" cy="180" r="27" fill="#15202b"/><circle cx="110" cy="180" r="13" fill="#9fb0c3"/><circle cx="304" cy="180" r="27" fill="#15202b"/><circle cx="304" cy="180" r="13" fill="#9fb0c3"/></g>';
  const BIKE = '<g transform="translate(40 6)"><circle cx="70" cy="168" r="32" fill="none" stroke="#15202b" stroke-width="13"/><circle cx="258" cy="168" r="32" fill="none" stroke="#15202b" stroke-width="13"/><path d="M58 122c6-20 24-30 46-30h62c12 0 18 6 20 16l5 24h26l-12-66 24-6 8 40c22 6 34 22 38 46l-28 6c-6-14-16-22-30-22l-4 30H122c-4-24-34-36-64-38z" fill="#f4f7fb"/><path d="M122 160h91l3-22h-78c-8 4-14 12-16 22z" fill="#c9d3df"/><path d="M62 92c26-12 74-14 112-6l4 12H66z" fill="#24405f"/><path d="M196 62l34-12 4 12-34 12z" fill="#15202b"/><circle cx="240" cy="84" r="11" fill="#ffd100"/></g>';
  const TRUCK = '<g><rect x="20" y="42" width="236" height="122" rx="5" fill="#f4f7fb"/><rect x="20" y="138" width="236" height="26" fill="#c9d3df"/><path d="M264 74h62c8 0 13 3 17 10l28 44v46H264z" fill="#dfe9f5"/><path d="M282 88h40l24 38h-64z" fill="#24405f"/><path d="M356 146h15v14h-15z" fill="#ffd100"/><circle cx="72" cy="180" r="26" fill="#15202b"/><circle cx="72" cy="180" r="12" fill="#9fb0c3"/><circle cx="134" cy="180" r="26" fill="#15202b"/><circle cx="134" cy="180" r="12" fill="#9fb0c3"/><circle cx="312" cy="180" r="26" fill="#15202b"/><circle cx="312" cy="180" r="12" fill="#9fb0c3"/></g>';
  const vehicle = (g) => g === '2W' ? BIKE : g === '10W' ? TRUCK : CAR;
  const icon = (g) => `<svg class="veh" viewBox="0 0 412 212" aria-hidden="true">${vehicle(g)}</svg>`;
  /** Ảnh của gói: lấy theo cấu hình Washconnect, gói chưa chọn ảnh thì lấy theo loại xe và cách rửa. */
  const PICS = { 'w2w-01': 'Xe máy, tự rửa', 'w2w-02': 'Xe máy, máy rửa', 'w4w-01': 'Ô tô, tự rửa', 'w4w-02': 'Ô tô, giàn chổi', 'w4w-03': 'Ô tô, phủ bọt', 'w4w-04': 'Ô tô, chăm sóc kỹ' };
  const pic = (x) => { const c = String(x.img || x.code || '').toLowerCase(); return PICS[c] ? c : x.group === '2W' ? (x.mode === 'self' ? 'w2w-01' : 'w2w-02') : x.mode === 'self' ? 'w4w-01' : 'w4w-02'; };
  const photo = (id, cls) => `<img class="${cls || ''}" src="anh-${id}.jpg" alt="${PICS[id]}">`;
  /** Hình từ camera ANPR: đầu xe (hoặc đuôi xe máy) với đúng biển số vừa đọc và khung nhận diện. */
  function anpr(k, s) {
    const { esc, S } = A(), g = s.group || s.guess, t = C.plateText(s.plate), two = t.split(' '), done = k.step === 'found', r = S.reads.find((x) => x.cam === k.cam), at = new Date(r ? r.at : s.at);
    const txt = (x, y, v, z) => `<text x="${x}" y="${y}" text-anchor="middle" font-family="'Bien so',sans-serif" font-weight="700" font-size="${z}" fill="#10181f">${esc(v)}</text>`;
    const bike = g === '2W', box = bike ? [214, 128, 112, 84] : [186, 172, 168, 50];
    const lab = !s.plate ? '' : bike ? txt(270, 163, two[0], 34) + txt(270, 202, two[1] || '', 34) : txt(270, 211, t, 38);
    const body = bike ? '<path d="M206 60h128l-14 36H220z" fill="#26343f"/><circle cx="180" cy="66" r="16" fill="#0d151b"/><circle cx="360" cy="66" r="16" fill="#0d151b"/><path d="M226 94h88l18 34H208z" fill="#b3202a"/><rect x="236" y="102" width="68" height="16" rx="8" fill="#ff5a4d"/><rect x="244" y="206" width="52" height="58" rx="16" fill="#0a1015"/>'
      : `<path d="M${g === '10W' ? '150 20h240l14 80H136z' : '188 44h164c12 0 20 5 26 16l28 48H134l28-48c6-11 14-16 26-16z'}" fill="#d9e2ea"/><path d="M${g === '10W' ? '164 32h212l8 58H156z' : '194 56h152c8 0 13 3 17 10l20 38H157l20-38c4-7 9-10 17-10z'}" fill="#22313c"/><path d="M118 108h304c14 0 22 10 22 26v82c0 10-6 16-16 16H112c-10 0-16-6-16-16v-82c0-16 8-26 22-26z" fill="#e8eef3"/><path d="M186 124h168v36H186z" fill="#17222b"/><path d="M186 136h168M186 148h168" stroke="#40525f" stroke-width="3"/><path d="M110 128h58l-8 26h-50zM430 128h-58l8 26h50z" fill="#fff3b0"/><path d="M96 200h348v22H96z" fill="#c4d0da"/><rect x="112" y="230" width="48" height="26" rx="6" fill="#0a1015"/><rect x="380" y="230" width="48" height="26" rx="6" fill="#0a1015"/>`;
    const [x, y, w, h] = box, c = done ? '#3ddc84' : '#ffc91f', m = 12;
    return `<aside class="hero cam"><svg viewBox="0 0 540 270" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Hình camera chụp biển số ${esc(t)}"><path fill="#3b4a55" d="M0 0h540v270H0z"/><path fill="#55656f" d="M0 176h540v94H0z"/><path d="M60 270l90-94M480 270l-90-94" stroke="#ffc91f" stroke-width="7"/>${body}<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#fff" stroke="#10181f" stroke-width="3"/>${lab}
      <path d="M${x - m} ${y + 10}v-${10 + m}h26M${x + w + m} ${y + 10}v-${10 + m}h-26M${x - m} ${y + h - 10}v${10 + m}h26M${x + w + m} ${y + h - 10}v${10 + m}h-26" fill="none" stroke="${c}" stroke-width="5"${done ? '' : ' class="blink"'}/></svg>
      <b class="flag${done ? ' ok' : ''}">${done ? 'Đã đọc biển số' : 'Camera đang đọc biển số'}</b><span class="camid">${k.cam}, ${at.toLocaleTimeString('vi-VN')}${done && s.source === 'ANPR' ? `, rõ ${s.conf}%` : ''}</span></aside>`;
  }
  function hero(k, s, o) {
    if (['detecting', 'found'].includes(k.step)) return anpr(k, s);
    const g = s && (s.group || s.guess), id = o ? pic(o.service) : g === '2W' ? 'w2w-01' : 'w4w-01';
    const t = !o ? '' : { QUEUED: 'Đang chờ tới lượt', ASSIGNED: 'Tới lượt quý khách', IN_PROGRESS: 'Đang rửa', COMPLETED: 'Đã rửa xong', CLOSED: 'Hẹn gặp lại' }[o.status];
    return `<aside class="hero">${photo(id)}${t ? `<b class="flag">${t}</b>` : ''}${s && s.plate ? plate(s.plate) : ''}</aside>`;
  }
  /** Mã khách nhìn thấy: khi nối thật là mã lượt của Washconnect, cũng là nội dung chuyển khoản. */
  const no = (o) => o.code || o.id;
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
    return `<p class="perks"><span class="tag ${c.app ? 'yes' : ''}">${c.app ? `Thành viên ${esc(c.tier) || 'mới'}` : 'Đã có hồ sơ'}</span>${own.map((x) => `<span class="tag">${x}</span>`).join('')}</p>`;
  }
  /** Xe quen: mời rửa lại gói lần trước ngay trên màn hình chọn dịch vụ. */
  function again(k, s) {
    const { st, S, btn, money, esc } = A(), car = st.vehicle(s.plate), last = s.customerId && car && car.last && s.group === car.group && st.offers(k).find((x) => x.s.code === car.last.code && x.open);
    return last ? `<div class="pick last">${photo(pic(last.s))}<div><small>Lần trước, ngày ${new Date(car.last.at).toLocaleDateString('vi-VN')}</small><b>${esc(last.s.name)}</b>${btn(`Rửa như lần trước, ${money(last.price)}`, 'again|' + k.code)}</div></div>` : '';
  }
  const TONES = [['SAC', 'Sắc'], ['HUYEN', 'Huyền'], ['HOI', 'Hỏi'], ['NGA', 'Ngã'], ['NANG', 'Nặng']];
  function letters(k) {
    const b = (v, t, cls) => `<button type="button" class="${cls || ''}" data-a="key|${k.code}|${v}">${t || v}</button>`, row = (x) => [...x].map((c) => b(c)).join('');
    return `<div class="abc-vn">${row('QWERTYUIOP')}${row('ASDFGHJKLĐ')}${row('ZXCVBNM')}${b('DEL', 'Xóa', 'x3')}${row('ĂÂÊÔƠƯ')}${b('SPACE', 'Dấu cách', 'x4')}${TONES.map(([v, t]) => b(v, t, 'x2 tone')).join('')}</div>`;
  }
  function info(k, s, paid) {
    const { st, btn, esc } = A(), f = st.form(k), ready = f.name.trim().length > 1 && /^0\d{9}$/.test(f.phone), next = f.at === 'name' && f.phone.length < 10;
    const field = (id, label, v, hint) => `<button type="button" class="field${f.at === id ? ' on' : ''}" data-a="field|${k.code}|${id}" aria-pressed="${f.at === id}"><small>${label}</small><b class="${v ? '' : 'hint'}">${esc(v || hint)}</b></button>`;
    return `<div class="who">${plate(s.plate)}<h1>Thông tin của quý khách</h1></div><div class="fields">${field('name', 'Họ và tên', f.name, 'Nguyễn Văn An')}${field('phone', 'Số điện thoại', f.phone.replace(/^(\d{4})(\d{1,3})(\d*)$/, '$1 $2 $3').trim(), '09xx xxx xxx')}</div>
      ${f.at === 'name' ? letters(k) : pad(k)}<p class="soft">Trạm lưu tên, số điện thoại, biển số và loại xe để nhận ra quý khách lần sau và tích điểm.</p>
      <div class="acts">${next ? btn('Tiếp, nhập số điện thoại', `field|${k.code}|phone`, { cls: 'main', off: f.name.trim().length < 2 }) : btn('Đồng ý và ghi nhận', 'register|' + k.code, { cls: 'main', off: !ready })}${paid ? btn('Quay lại', 'back|' + k.code, { cls: 'ghost' }) : ''}</div>
      ${paid || !A().appLink() ? '' : `<div class="getapp">${qr('app' + s.plate)}<div><h2>Hoặc tải App để điền</h2><p>Quét mã, điền thông tin trên điện thoại. Kiosk tự đi tiếp khi quý khách đăng ký xong.</p>${btn('Thử: đã đăng ký trong App', 'joinApp|' + k.code, { cls: 'sim' })}</div></div>`}
      ${paid ? '' : `<div class="acts">${A().S.ownerInfo === 'required' ? '' : btn('Để sau, rửa ngay', 'skip|' + k.code, { cls: 'ghost' })}${btn('Sửa biển số hoặc loại xe', 'back|' + k.code, { cls: 'ghost' })}</div>`}`;
  }
  const V = {
    welcome(k) {
      const { st, S, btn, esc } = A(), busy = S.machines.filter((m) => ['washing', 'called'].includes(m.status)).length;
      if (k.paused) return `<h1>Kiosk đang tạm ngưng</h1><p class="big">${S.model === 2 ? 'Mời quý khách sang làn bên cạnh.' : 'Mời quý khách quay lại sau hoặc gọi nhân viên.'}</p>${k.why ? `<p class="soft">${esc(k.why)}</p>` : ''}`;
      const w = S.station.name.match(/^(\S+) (.+) (\S+ \S+)$/);
      return `<div class="hello"><p class="brand">${(w ? w.slice(1) : [S.station.name]).map((x) => `<span>${esc(x)}</span>`).join('')}</p>
        <div class="start"><h1>${esc(st.cfg(k).welcome)}</h1><p>Dừng xe trước vạch, camera tự đọc biển số.</p>${btn('Chạm để bắt đầu', 'come|' + k.code, { cls: 'go' })}<div class="acts trycar">${btn('Thử: xe đã có thông tin', `come|${k.code}|cu`, { cls: 'sim' })}${btn('Thử: xe chưa có thông tin', `come|${k.code}|moi`, { cls: 'sim' })}</div>
        <p class="state"><i class="pulse"></i>${S.model === 1 ? (busy ? 'Khoang rửa đang có xe, quý khách vẫn mua được' : 'Khoang rửa đang trống') : A().live ? 'Trạm đang nhận xe' : S.queue.length ? `${S.queue.length} xe đang chờ rửa` : 'Không có xe chờ'}</p></div></div>`;
    },
    detecting: (k, s) => `<h1>Đang nhận diện biển số</h1><p class="big">Mời quý khách giữ xe đứng yên.</p><div class="scan"><i></i></div>`,
    /** Camera đọc xong: xe đã có thông tin thì tự sang chọn dịch vụ, xe chưa có thì khách xác nhận biển số rồi điền thông tin. */
    found(k, s) {
      const { st, S, btn, L, W, esc } = A(), c = st.customer(s.customerId), g = s.group || s.guess;
      const top = `<div class="found">${plate(s.plate)}<p class="kind">${g === 'OTHER' ? '' : icon(g)}${G[g]}</p></div>`;
      if (!c) return `${top}<div class="verdict new"><b>Xe chưa có thông tin</b><h1>Biển số này đúng chưa?</h1><p>Camera đã đọc biển số nên quý khách không cần nhập lại. Bấm Đúng để điền tên và số điện thoại.</p></div>
        <div class="acts">${btn('Đúng, điền thông tin', 'okPlate|' + k.code, { cls: 'main' })}${btn('Biển số chưa đúng', 'typePlate|' + k.code, { cls: 'ghost' })}</div>`;
      return `${top}<div class="verdict yes"><b>Xe đã có thông tin</b><h1>${hello(c)}</h1>${perks(c)}</div>
        <div class="bar">${W('found', 100 - k.wait / C.FOUND_MS * 100)}</div><p class="big">Tự chuyển sang chọn dịch vụ sau ${L('found', Math.max(1, Math.ceil(k.wait / 1000)))} giây</p>
        <div class="acts">${btn('Biển số chưa đúng', 'typePlate|' + k.code, { cls: 'ghost' })}</div>`;
    },
    /** Chỉ dừng ở đây khi camera đọc mờ, chưa rõ loại xe, hoặc khách muốn sửa. */
    plate(k, s) {
      const { st, btn } = A(), c = st.customer(s.customerId), pick = s.group || (s.sure ? s.guess : null);
      return `<h1>${c ? hello(c) : s.source !== 'ANPR' ? 'Xe của quý khách là loại nào?' : 'Đây có phải xe của quý khách?'}</h1><div class="who">${plate(s.plate)}${btn('Sửa biển số', 'typePlate|' + k.code, { cls: 'ghost' })}</div>
        ${s.source === 'ANPR' && (s.conf < 80 || s.doubt) ? '<p class="warn">Camera đọc chưa rõ. Mời quý khách so lại với biển số trên xe.</p>' : ''}${c ? perks(c) : ''}
        <h2>${pick ? 'Loại xe' : 'Mời quý khách chọn loại xe'}</h2><div class="kinds">${Object.keys(G).map((g) => `<button type="button" data-a="kind|${k.code}|${g}" class="${g === pick ? 'on' : ''}" aria-pressed="${g === pick}">${g === 'OTHER' ? '<span class="veh q">?</span>' : icon(g)}<b>${G[g]}</b></button>`).join('')}</div>
        <div class="acts">${btn(c ? 'Chọn dịch vụ' : 'Đúng xe của tôi', 'okPlate|' + k.code, { cls: 'main', off: !pick })}</div>`;
    },
    typePlate: (k, s) => `<h1>${s.readPlate ? 'Sửa biển số' : 'Nhập biển số xe'}</h1>${s.readPlate ? '' : '<p>Camera chưa đọc được biển số. Mời nhập bằng tay hoặc gọi nhân viên.</p>'}${box(k.buf && C.plateText(k.buf), 'Ví dụ 51K-123.45')}${pad(k, true)}<div class="acts">${A().btn('Xong', 'savePlate|' + k.code, { cls: 'main', off: k.buf.length < 7 })}</div>`,
    /** Xe chưa có thông tin: biển số có sẵn từ camera, khách điền họ tên và số điện thoại, hoặc tải App. */
    join: (k, s) => info(k, s, false),
    register: (k, s) => info(k, s, true),
    otp: (k) => `<h1>Số này đã có hồ sơ</h1><p>Mời nhập mã 6 số vừa gửi tới ${A().esc(k.phone.slice(0, 3) + '****' + k.phone.slice(-3))} để thêm xe này vào hồ sơ của quý khách.</p><p class="try">Bản thử: mã là 123456</p>${box(k.buf.replace(/./g, '$& ').trim(), '6 số')}${pad(k)}<div class="acts">${A().btn('Xác minh', 'otp|' + k.code, { cls: 'main', off: k.buf.length < 6 })}${A().btn('Quay lại', 'back|' + k.code, { cls: 'ghost' })}</div>`,
    service(k, s) {
      const { st, btn, money, esc } = A(), c = st.customer(s.customerId), of = st.offers(k), sel = of.find((x) => x.s.code === k.sel);
      if (!of.length) return `<h1>Trạm chưa có gói cho ${G[s.group].toLowerCase()}</h1><p class="big">Mời quý khách gọi nhân viên để được hướng dẫn, hoặc chọn lại loại xe nếu chưa đúng.</p><div class="acts">${btn('Gọi nhân viên', 'help|' + k.code, { cls: 'main' })}${btn('Chọn lại loại xe', 'back|' + k.code, { cls: 'ghost' })}</div>`;
      return `${c ? `<p class="hi"><b>${hello(c)}</b><span>${A().esc(C.plateText(s.plate))}</span></p>` : ''}<h1>Chọn dịch vụ cho ${G[s.group].toLowerCase()}</h1>${again(k, s)}<div class="svcs">${of.map((x) => `<button type="button" data-a="pick|${k.code}|${esc(x.s.code)}" class="${k.sel === x.s.code ? 'on' : ''}"${x.open ? '' : ' disabled'} aria-pressed="${k.sel === x.s.code}">${photo(pic(x.s))}<b>${esc(x.s.name)}</b><small>${x.s.mode === 'self' ? 'Khách tự thao tác' : 'Máy rửa tự động'}, khoảng ${x.s.min} phút</small><span class="code">${esc(x.s.code)}</span><span class="pr">${money(x.price)}${x.price < x.s.price ? `<s>${money(x.s.price)}</s>` : ''}</span><em class="${!x.open ? 'no' : x.eta ? 'wait' : 'yes'}">${!x.open ? 'Tạm hết máy' : x.eta ? `Chờ khoảng ${x.eta} phút` : 'Vào rửa ngay'}</em></button>`).join('')}</div>
        ${sel ? `<div class="detail"><p><b>${esc(sel.s.desc)}</b></p><p>${sel.s.steps.map(esc).join(', ')}. ${esc(sel.s.cond)}</p><p>Rửa tại: ${st.machinesFor(sel.s.code).map((m) => esc(m.name)).join(', ')}.</p></div>` : '<p class="soft">Chạm vào một gói để xem chi tiết.</p>'}
        <div class="acts">${btn(sel ? `Tiếp tục, ${money(sel.price)}` : 'Tiếp tục', 'toOrder|' + k.code, { cls: 'main', off: !sel })}${btn('Chọn lại loại xe', 'back|' + k.code, { cls: 'ghost' })}</div>`;
    },
    order(k, s, o) {
      const { st, btn, money, esc } = A(), c = st.customer(o.customerId), v = c && c.vouchers.find((x) => !x.used), pk = c && c.pack && c.pack.left > 0 && c.pack.service === o.service.code, any = c && (v || c.wallet > 0 || pk);
      return `<h1>Xác nhận và thanh toán</h1><div class="pick">${photo(pic(o.service))}<div><b>${esc(o.service.name)}</b><p>${esc(o.service.desc)}</p></div></div>${rows([['Mã đơn', no(o)], ['Biển số', C.plateText(o.plate)], ['Loại xe', G[o.group]], ['Giá niêm yết', money(o.list)], o.list > o.price && !o.pack ? ['Khuyến mại', '-' + money(o.list - o.price)] : null, o.pack ? ['Gói đã mua', 'Trừ 1 lượt'] : null, o.voucherOff ? ['Voucher ' + esc(o.voucher), '-' + money(o.voucherOff)] : null, o.wallet ? ['Trừ từ ví', '-' + money(o.wallet)] : null, ['Tổng thanh toán', money(o.total), 'total']])}
        ${any ? o.verified ? `<div class="ben">${pk ? btn(`${o.pack ? 'Đang dùng' : 'Dùng'} gói đã mua`, `ben|${k.code}|pack`, { cls: o.pack ? 'on' : 'ghost' }) : ''}${v ? btn(`${o.voucher ? 'Đang dùng' : 'Dùng'} voucher ${money(v.value)}`, `ben|${k.code}|voucher`, { cls: o.voucher ? 'on' : 'ghost', off: o.pack }) : ''}${c.wallet > 0 ? btn(`${o.useWallet ? 'Đang trừ' : 'Trừ'} ví ${money(c.wallet)}`, `ben|${k.code}|wallet`, { cls: o.useWallet ? 'on' : 'ghost', off: o.pack }) : ''}</div>` : `<div class="ben">${btn('Dùng ví, voucher hoặc gói đã mua', 'ask|' + k.code, { cls: 'ghost' })}</div>` : ''}
        ${o.total ? `<h2>Chọn cách trả tiền</h2>${methods(k, st)}` : ''}<div class="acts">${o.total ? '' : btn('Xác nhận, không phải trả thêm', 'toPay|' + k.code, { cls: 'main' })}${btn('Chọn gói khác', 'back|' + k.code, { cls: 'ghost' })}</div>`;
    },
    verify: (k) => `<h1>Xác minh để dùng quyền lợi</h1><p>Biển số chưa đủ để xác nhận chủ tài khoản. Mời nhập mã 6 số vừa gửi tới điện thoại, hoặc bấm xác nhận trong App.</p><p class="try">Bản thử: mã là 123456</p>${box(k.buf.replace(/./g, '$& ').trim(), '6 số')}${pad(k)}<div class="acts">${A().btn('Xác minh', 'verify|' + k.code, { cls: 'main', off: k.buf.length < 6 })}${A().btn('Thử: đã xác nhận trong App', 'verifyApp|' + k.code, { cls: 'sim' })}${A().btn('Quay lại', 'back|' + k.code, { cls: 'ghost' })}</div>`,
    pay(k, s, o) {
      const { st, btn, money, L, mmss, esc } = A(), p = st.current(o);
      if (k.busy) return `<h1>Đang tạo đơn</h1><p class="big">Mời quý khách chờ trong giây lát.</p><div class="scan"><i></i></div>`;
      if (!p) return `<h1>Chọn cách thanh toán</h1><p class="big">Số tiền: <b>${money(o.total)}</b></p>${methods(k, st)}`;
      const how = { QR: 'Mở app ngân hàng và quét mã', CARD: 'Chạm hoặc cắm thẻ vào máy đọc thẻ', EWALLET: 'Mở ví điện tử và quét mã', APP: 'Mở App và bấm Xác nhận trả tiền', CASH: 'Mời quý khách trả tiền cho nhân viên', MOMO: 'Mở app MoMo và quét mã', ZALOPAY: 'Mở app ZaloPay và quét mã', VNPAY: 'Mở app VNPay hoặc ngân hàng và quét mã' }[p.method];
      return `<h1>${how}</h1><div class="paying">${['QR', 'EWALLET', 'MOMO', 'ZALOPAY', 'VNPAY'].includes(p.method) ? qr(p.id + o.id) : `<div class="ticket">${o.code || o.id.slice(-4)}<small>Mã đơn của quý khách</small></div>`}<div><p class="sum">${money(p.amount)}</p><p>${C.METHODS[p.method]}, đơn ${no(o)}</p><p class="state"><i class="pulse"></i>${p.held ? 'Đang chờ mạng để xác nhận tiền' : 'Đang chờ xác nhận tiền'}</p><p class="soft">Còn ${L('pay', mmss((k.payMs || C.PAY_MS) - k.idle))}. ${p.manual ? 'Trả tiền xong, mời quý khách báo nhân viên xác nhận.' : 'Hệ thống tự chuyển khi nhận được tiền.'}</p>${p.bank ? `<p class="soft">${esc(p.bank)}. Nội dung chuyển khoản: <b>${esc(no(o))}</b></p>` : ''}</div></div>
        <div class="acts">${p.method === 'CASH' ? (A().live ? '' : '<p class="try">Thu ngân bấm "Đã thu" ở Quản lý trạm, mục Thanh toán</p>') : btn('Thử: tiền đã về', `money|${p.id}`, { cls: 'sim', off: p.held }) + btn('Thử: trả tiền lỗi', `moneyFail|${o.id}`, { cls: 'sim' })}${btn('Đổi cách trả', 'back|' + k.code, { cls: 'ghost' })}</div>`;
    },
    paid: (k, s, o) => `<div class="done"><span class="tick"></span><h1>Đã nhận thanh toán</h1><p class="big">${o.total ? A().money(o.total) : 'Không phải trả thêm'}. Đang cấp lượt rửa.</p></div>`,
    elsewhere: (k) => `<h1>Xe này đang được phục vụ</h1><p class="big">Biển số vừa đọc đang mở ở ${A().esc((A().st.kiosk(k.other) || { name: 'kiosk khác' }).name)}. Hệ thống không tạo đơn thứ hai.</p><p>Nếu không phải xe của quý khách, mời gọi nhân viên.</p>`,
    follow(k, s, o) {
      const { st, btn, L, W, mmss, S, esc, hms, money } = A(), m = st.machine(o.machine), w = st.wash(o.id), two = S.model === 2;
      const quit = A().live && two ? btn('Xong, nhường kiosk cho xe sau', 'release|' + k.code, { cls: 'main' }) : A().live ? '' : two || k.waiting.length || ['QUEUED', 'IN_PROGRESS'].includes(o.status) ? btn('Nhường màn hình cho xe sau', 'release|' + k.code, { cls: 'ghost' }) : '';
      const count = k.wait > 0 ? `<p class="soft">Màn hình về đầu sau ${L('back', Math.ceil(k.wait / 1000))} giây</p>` : '';
      const join = A().live || o.customerId || !['QUEUED', 'ASSIGNED', 'IN_PROGRESS'].includes(o.status) ? '' : btn('Ghi nhận thông tin để tích điểm', 'register|' + k.code, { cls: 'ghost' });
      if (st.stuck(o)) return `<h1>Máy đang gặp sự cố</h1><p class="big">Xin lỗi quý khách. Đơn ${no(o)} đã trả tiền và được giữ nguyên. Nhân viên đang tới để mở lại máy hoặc hoàn tiền.</p>`;
      if (o.status === 'MANUAL_REVIEW') return `<h1>Mời quý khách gặp nhân viên</h1><p class="big">Trạm đã mời hai lần mà xe chưa vào máy. Đơn ${no(o)} vẫn còn hiệu lực, nhân viên sẽ xếp lại lượt.</p>`;
      if (o.status === 'QUEUED') return `<h1>Mời quý khách chờ tới lượt</h1><div class="paying"><div class="ticket">${L('ticket', o.ticket || '...')}<small>Số thứ tự</small></div>${rows([['Vị trí chờ', L('pos', st.position(o))], ['Dự kiến', L('eta', `${st.eta(o.service.code, o.id) || 1} phút`)], ['Dịch vụ', esc(o.service.name)], ['Biển số', C.plateText(o.plate)], ['Mã đơn', no(o)]])}</div><p>Màn hình và loa trạm sẽ gọi số của quý khách.</p><div class="acts">${join}${quit}</div>${count}`;
      if (o.status === 'ASSIGNED') return `<h1>Mời xe vào ${esc(m.name)}</h1><div class="paying"><div class="ticket call">${o.ticket}<small>Số thứ tự</small></div>${rows([['Khu vực rửa', `${esc(m.name)} (${m.code})`], ['Dịch vụ', esc(o.service.name)], ['Biển số', C.plateText(o.plate)], ['Mã đơn', no(o)]])}</div><p class="big">Chạy xe chậm theo vạch vàng, dừng khi đèn đỏ.</p><div class="acts">${S.auto || two && A().live ? '' : btn(o.service.mode === 'self' ? 'Bắt đầu rửa' : A().live ? 'Xe đã vào vị trí, bắt đầu rửa' : 'Thử: xe đã vào vị trí', 'start|' + m.code, { cls: A().live || o.service.mode === 'self' ? 'main' : 'sim' })}${join}${two ? quit : ''}</div>${count}`;
      if (o.status === 'IN_PROGRESS') { const n = st.washStep(w); return `<h1>${esc(o.service.name)}</h1><p class="big">${plateText(o)} tại ${esc(m.name)}. Còn <b>${L('left', mmss(w.left))}</b></p><div class="bar">${W('wash', 100 - w.left / w.total * 100)}</div><ol class="stages">${o.service.steps.map((x, i) => `<li class="${i < n ? 'ok' : i === n ? 'on' : ''}">${esc(x)}</li>`).join('')}</ol><p>${o.service.mode === 'self' ? 'Nước và bọt tự tắt khi hết giờ.' : 'Mời quý khách ngồi trong xe, đóng kín cửa kính.'}${A().live ? '' : ' Máy đang chạy bình thường.'}</p><div class="acts">${o.service.mode === 'self' ? btn('Tôi rửa xong', 'finish|' + m.code, { ask: 'Bấm lần nữa để kết thúc' }) : ''}${quit}</div>${count}`; }
      if (o.status === 'COMPLETED') return `<div class="done"><span class="tick"></span><h1>Rửa xong, mời xe ra</h1></div>${rows([['Mã đơn', no(o)], ['Biển số', C.plateText(o.plate)], ['Dịch vụ', esc(o.service.name)], ['Hoàn thành lúc', hms(o.doneAt)], ['Đã trả', money(o.total)], o.points ? ['Điểm vừa cộng', o.points] : null])}<p class="big">Chạy thẳng theo mũi tên, camera lối ra tự ghi nhận.</p><div class="acts">${S.auto ? '' : btn('Thử: xe qua camera lối ra', 'exit|' + o.plate, { cls: 'sim' })}</div>`;
      if (o.status === 'CLOSED') return `<div class="done"><span class="tick"></span><h1>Cảm ơn quý khách, hẹn gặp lại</h1><p class="big">Xe ${plateText(o)} đã ra lúc ${hms(o.exitedAt)}. Phiên rửa đã đóng.</p></div>${count}`;
      if (o.status === 'REFUNDED') return `<h1>Đã hoàn tiền cho quý khách</h1><p class="big">Đơn ${no(o)}. Mong quý khách thông cảm.</p>${count}`;
      return `<h1>Máy vừa dừng, nhân viên đang tới</h1><p class="big">Xin lỗi quý khách. Đơn ${no(o)} đã trả tiền${A().live ? '. Washconnect đã ghi lại số tiền này để bù cho quý khách.' : ' nên quý khách sẽ được chuyển sang máy khác hoặc hoàn tiền.'}</p><p>Mời quý khách giữ xe đứng yên.</p>`;
    },
  };
  const plateText = (o) => A().esc(C.plateText(o.plate));
  const at = (k, o) => ({ welcome: 0, detecting: 1, found: 1, join: 1, register: o ? 4 : 1, otp: o ? 4 : 1, plate: 1, typePlate: 1, elsewhere: 1, service: 2, order: 3, verify: 3, pay: 3, paid: 3 }[k.step] ?? (o && ['COMPLETED', 'CLOSED'].includes(o.status) ? 5 : 4));

  /** Thân máy đứng bao quanh màn hình dọc. Chỉ để xem trên máy tính, toàn màn hình thì ẩn. */
  const device = (screen) => `<div class="unit"><p class="cap" aria-hidden="true">RỬA XE</p>${screen}<div class="desk-top" aria-hidden="true"><i></i><i></i><i></i></div></div>`;
  window.Kiosk = {
    icon, plate, pic, photo, PICS,
    screen(k) {
      const { st, S, esc, btn, L } = A(), s = st.session(k.sid), o = st.orderOf(k.sid), n = at(k, o);
      const head = `<header><span class="logo">W</span><b class="name">${esc(S.station.name)}</b><span class="where">${k.code}${k.lane ? `, làn ${esc(k.lane)}` : ''}</span>${k.net ? '' : '<span class="off">Mất kết nối</span>'}<span class="clk">${L('clk', new Date(S.clock).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }))}</span></header>`;
      if (!k.up) return device(`<section class="kiosk offed"><p>${esc(k.name)} đang tắt</p><small>Bật lại ở Quản lý trạm, mục Thiết bị.</small></section>`);
      const mid = !['welcome', 'follow', 'paid', 'elsewhere', 'detecting', 'found'].includes(k.step), dark = k.step === 'welcome', big = ['detecting', 'found', 'paid', 'follow', 'elsewhere'].includes(k.step);
      return device(`<section class="kiosk s-${k.step}${dark ? ' dark' : ''}" aria-label="${esc(k.name)}">${dark ? `<div class="back">${photo(S.model === 1 ? 'w4w-01' : 'w4w-04')}</div>` : ''}${head}${dark ? '' : `<ol class="steps">${STEPS.map((t, i) => `<li class="${i + 1 < n ? 'ok' : i + 1 === n ? 'on' : ''}">${t}</li>`).join('')}</ol>`}
        ${big ? hero(k, s, o) : ''}<div class="kbody">${k.err ? `<p class="err" role="alert">${esc(k.err)}</p>` : ''}${k.ok ? `<p class="okay" role="status">${esc(k.ok)}</p>` : ''}${V[k.step](k, s, o)}</div>
        <footer>${k.waiting.length ? `<b class="next">${k.waiting.length} xe chờ sau</b>` : ''}${mid ? '' : `<span class="hot">${A().live ? S.station.hotline ? 'Hotline ' + esc(S.station.hotline) : '' : 'Hotline 1900 0000 (số mẫu)'}</span>`}<span class="fb">${mid ? btn('Hủy', 'cancel|' + k.code, { ask: 'Bấm lần nữa để hủy' }) : ''}${btn(k.help ? (A().live ? 'Đã báo nhân viên' : 'Nhân viên đang tới') : 'Gọi nhân viên', 'help|' + k.code, { off: k.help })}${A().live && A().full ? '' : btn(A().full ? 'Thu nhỏ' : 'Toàn màn hình', 'full')}</span></footer></section>`);
    },
  };
  document.addEventListener('DOMContentLoaded', () => {
    const a = App.act, st = App.st;
    Object.assign(a, { come: (k, kind) => App.come(k, kind), manual: (k) => st.startManual(k), okPlate: (k) => st.confirmPlate(k), typePlate: (k) => st.typePlate(k), key: (k, c) => st.key(k, c), field: (k, f) => st.field(k, f), savePlate: (k) => st.savePlate(k), register: (k) => st.register(k), skip: (k) => st.skipJoin(k), joinApp: (k) => { const s = st.session(st.kiosk(k).sid); st.joinApp(k); App.who = s.customerId; }, otp: (k) => st.otp(k), again: (k) => st.again(k), kind: (k, g) => { st.setKind(k, g); const s = st.session(st.kiosk(k).sid); if (s.source !== 'ANPR') st.confirmPlate(k); }, pick: (k, c) => st.pick(k, c), toOrder: (k) => st.toOrder(k), back: (k) => st.back(k), ben: (k, w) => st.benefit(k, w), ask: (k) => st.askVerify(k), verify: (k) => st.verify(k), verifyApp: (k) => st.verify(k, true), toPay: (k) => st.toPay(k), choose: (k, m) => st.choose(k, m), money: (p) => st.confirmPayment(p), moneyFail: (o) => st.failPayment(st.order(o), 'Ngân hàng từ chối'), release: (k) => st.release(k), start: (m) => st.start(m), finish: (m) => st.finish(m, 'Khách'), cancel: (k) => st.cancel(k), help: (k) => st.help(k), exit: (p) => st.exit(p) });
  });
})();
