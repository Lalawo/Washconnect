/*
 * WASH STATION KIOSK: phần lõi dùng chung cho cả hai mô hình.
 * Không đụng tới giao diện, chạy được bằng Node để kiểm thử (test/core.test.js).
 * Bốn đối tượng tách riêng: phiên xe (sessions), đơn rửa (orders), giao dịch tiền (payments), phiên rửa (washes).
 */
(function (root) {
  'use strict';
  const GROUPS = { '2W': 'Xe máy', '4W': 'Ô tô con', '10W': 'Xe tải', OTHER: 'Xe khác' };
  const METHODS = { QR: 'QR ngân hàng', CARD: 'Thẻ ngân hàng', EWALLET: 'Ví điện tử', APP: 'Trả qua App', CASH: 'Tiền mặt tại quầy' };
  const STATUS = {
    DRAFT: 'Đang chọn', PENDING_PAYMENT: 'Chờ trả tiền', PAID: 'Đã trả tiền', QUEUED: 'Đang chờ rửa', ASSIGNED: 'Mời vào khoang',
    IN_PROGRESS: 'Đang rửa', COMPLETED: 'Rửa xong', CLOSED: 'Đã đóng', PAYMENT_FAILED: 'Trả tiền lỗi', CANCELLED: 'Đã hủy',
    REFUND_PENDING: 'Chờ hoàn tiền', REFUNDED: 'Đã hoàn tiền', MANUAL_REVIEW: 'Cần nhân viên xem', DEVICE_ERROR: 'Máy lỗi',
  };
  const NEXT = {
    DRAFT: ['PENDING_PAYMENT', 'CANCELLED'], PENDING_PAYMENT: ['PAID', 'PAYMENT_FAILED', 'CANCELLED'],
    PAYMENT_FAILED: ['PENDING_PAYMENT', 'CANCELLED', 'REFUND_PENDING'], CANCELLED: ['REFUND_PENDING'],
    PAID: ['QUEUED'], QUEUED: ['ASSIGNED', 'REFUND_PENDING', 'MANUAL_REVIEW'],
    ASSIGNED: ['IN_PROGRESS', 'QUEUED', 'REFUND_PENDING', 'MANUAL_REVIEW'], IN_PROGRESS: ['COMPLETED', 'DEVICE_ERROR'],
    DEVICE_ERROR: ['QUEUED', 'REFUND_PENDING'], MANUAL_REVIEW: ['QUEUED', 'REFUND_PENDING'],
    COMPLETED: ['CLOSED'], REFUND_PENDING: ['REFUNDED'], REFUNDED: [], CLOSED: [],
  };
  const PAID_ACTIVE = ['PAID', 'QUEUED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'DEVICE_ERROR', 'MANUAL_REVIEW'];
  const ROLES = {
    manager: { name: 'Quản lý trạm', can: ['kiosk', 'machine', 'cash', 'refund', 'queue', 'config', 'alert'] },
    supervisor: { name: 'Giám sát', can: ['kiosk', 'queue', 'alert'] },
    operator: { name: 'Hỗ trợ kiosk', can: ['kiosk', 'alert'] },
    cashier: { name: 'Thu ngân', can: ['cash', 'alert'] },
    technician: { name: 'Kỹ thuật viên', can: ['machine', 'alert'] },
  };
  const IDLE_MS = 90000, PAY_MS = 240000, SYNC_MS = 1500, CALL_MS = 180000, FOUND_MS = 4000, SURE_CONF = 80;

  const SERVICES = [
    { code: 'W2W-01', group: '2W', name: 'Tự rửa', mode: 'self', price: 15000, promo: 0, min: 10, desc: 'Khách tự xịt nước, phun bọt và chà rửa theo đồng hồ.', cond: 'Áp dụng cho mọi xe máy.', steps: ['Xịt nước', 'Phun bọt', 'Chà rửa', 'Xả sạch'] },
    { code: 'W2W-02', group: '2W', name: 'Rửa tự động', mode: 'auto', price: 25000, promo: 0, min: 5, desc: 'Máy tự xịt, phun bọt, xả và thổi khô.', cond: 'Gỡ đồ treo trên xe trước khi vào.', steps: ['Xịt áp lực', 'Phun bọt', 'Xả sạch', 'Thổi khô'] },
    { code: 'W4W-01', group: '4W', name: 'Tự rửa', mode: 'self', price: 40000, promo: 0, min: 15, desc: 'Khách tự xịt nước, phun bọt và chà rửa theo đồng hồ.', cond: 'Áp dụng cho ô tô dưới 9 chỗ.', steps: ['Xịt nước', 'Phun bọt', 'Chà rửa', 'Xả sạch'] },
    { code: 'W4W-02', group: '4W', name: 'Rửa tự động cấp 1', mode: 'auto', price: 70000, promo: 60000, min: 6, desc: 'Gói cơ bản: xịt áp lực, phun bọt, xả sạch và sấy.', cond: 'Gập gương, đóng kín cửa kính.', steps: ['Xịt áp lực', 'Phun bọt', 'Xả sạch', 'Sấy khô'] },
    { code: 'W4W-03', group: '4W', name: 'Rửa tự động cấp 2', mode: 'auto', price: 100000, promo: 0, min: 9, desc: 'Gói nâng cao: thêm rửa gầm và chổi lăn.', cond: 'Gập gương, đóng kín cửa kính.', steps: ['Rửa gầm', 'Xịt áp lực', 'Phun bọt', 'Chổi lăn', 'Xả sạch', 'Sấy khô'] },
    { code: 'W4W-04', group: '4W', name: 'Rửa cao cấp', mode: 'auto', price: 180000, promo: 0, min: 15, desc: 'Gói cao cấp: thêm phủ bóng và hút bụi nội thất.', cond: 'Nhân viên cùng thực hiện phần hút bụi.', steps: ['Rửa gầm', 'Xịt áp lực', 'Phun bọt', 'Chổi lăn', 'Xả sạch', 'Phủ bóng', 'Sấy khô', 'Hút bụi'] },
  ];
  const CUSTOMERS = [
    { id: 'KH-001', name: 'Nguyễn Văn An', phone: '0900000145', app: true, tier: 'Vàng', points: 320, wallet: 150000, vouchers: [{ code: 'GIAM20K', value: 20000, used: false }], pack: { name: 'Gói 5 lượt cấp 1', service: 'W4W-02', left: 3 } },
    { id: 'KH-002', name: 'Trần Thị Bình', phone: '0900000178', app: true, tier: 'Bạc', points: 85, wallet: 20000, vouchers: [], pack: null },
    { id: 'KH-003', name: 'Lê Quốc Cường', phone: '0900000199', app: false, tier: '', points: 0, wallet: 0, vouchers: [], pack: null },
  ];
  const VEHICLES = [
    { plate: '51K12345', group: '4W', owner: 'KH-001' }, { plate: '59X167890', group: '2W', owner: 'KH-002' }, { plate: '30A99999', group: '4W', owner: 'KH-003' },
  ];
  /** Xe mẫu để cho chạy vào làn. group là loại xe camera đoán được, sure là đoán chắc hay không. */
  const SAMPLES = [
    { id: 'app4', label: 'Ô tô, khách có App', plate: '51K12345', conf: 97, group: '4W', sure: true },
    { id: 'app2', label: 'Xe máy, khách có App', plate: '59X167890', conf: 95, group: '2W', sure: true },
    { id: 'ho-so', label: 'Ô tô, có hồ sơ, chưa có App', plate: '30A99999', conf: 96, group: '4W', sure: true },
    { id: 'moi4', label: 'Ô tô, khách mới', plate: '61H22233', conf: 94, group: '4W', sure: true },
    { id: 'moi2', label: 'Xe máy, khách mới', plate: '59C234567', conf: 93, group: '2W', sure: true },
    { id: 'mo', label: 'Biển mờ, chưa rõ loại xe', plate: '43A55128', conf: 61, group: '4W', sure: false },
    { id: 'khong-doc', label: 'Camera không đọc được biển', plate: '', conf: 0, group: '4W', sure: false },
    { id: 'tai', label: 'Xe tải, trạm chưa bán gói', plate: '50H11122', conf: 96, group: '10W', sure: true },
  ];

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const key = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pad = (n, l) => String(n).padStart(l, '0');
  /** 51K12345 thành 51K-123.45, 59X167890 thành 59-X1 678.90 */
  function plateText(p) {
    p = key(p);
    let m = p.match(/^(\d{2})([A-Z]\d)(\d{3})(\d{2})$/); if (m) return `${m[1]}-${m[2]} ${m[3]}.${m[4]}`;
    m = p.match(/^(\d{2}[A-Z]{1,2})(\d{3})(\d{2})$/); if (m) return `${m[1]}-${m[2]}.${m[3]}`;
    m = p.match(/^(\d{2}[A-Z]{1,2}\d?)(\d{4})$/); return m ? `${m[1]}-${m[2]}` : p;
  }
  const plateOk = (p) => /^\d{2}[A-Z]{1,2}\d{4,6}$/.test(key(p));
  /** Biển số không chứng minh ai đang lái xe, nên màn hình khách chỉ hiện tên đã che. */
  function maskName(n) {
    const w = String(n || '').trim().split(/\s+/);
    return w.length < 2 ? w[0] || '' : w[0] + ' ' + w.slice(1).map((x) => x[0] + '.').join(' ');
  }

  const TONE = { SAC: '\u0301', HUYEN: '\u0300', HOI: '\u0309', NGA: '\u0303', NANG: '\u0323' };
  /** Bỏ dấu vào chữ cuối đang gõ, đặt đúng nguyên âm: MAI + sắc = MÁI, NGUYÊN + ngã = NGUYỄN. Bấm lại dấu cũ thì bỏ dấu. */
  function tone(text, name) {
    const cut = text.lastIndexOf(' ') + 1, w = [...text.slice(cut)], bare = (c) => c.normalize('NFD').replace(/[\u0300\u0301\u0303\u0309\u0323]/g, '').normalize('NFC');
    const old = w.map((c) => (c.normalize('NFD').match(/[\u0300\u0301\u0303\u0309\u0323]/) || [''])[0]).join(''), p = w.map(bare), low = p.join('').toLowerCase();
    let from = /^(gi|qu)[aăâeêiyoôơuư]/.test(low) ? 2 : 0; const v = []; for (let i = from; i < p.length; i++) if (/[aăâeêioôơuưy]/i.test(p[i])) v.push(i);
    if (!v.length) return text;
    const hat = v.filter((i) => /[ăâêôơư]/i.test(p[i])).pop(), tail = v[v.length - 1] < p.length - 1;
    const at = hat != null ? hat : v.length === 1 ? v[0] : tail ? v[v.length - 1] : v[v.length - 2];
    if (old !== TONE[name]) p[at] = (p[at] + TONE[name]).normalize('NFC');
    return text.slice(0, cut) + p.join('');
  }
  const title = (t) => t.toLowerCase().replace(/(^|\s)\p{L}/gu, (x) => x.toUpperCase());

  function fresh(model) {
    const all = SERVICES.map((s) => s.code), two = all.slice(0, 2), autos = ['W4W-02', 'W4W-03'];
    const one = model === 1;
    const kiosks = Array.from({ length: one ? 1 : 4 }, (_, i) => ({
      code: 'K' + pad(i + 1, 2), name: 'Kiosk ' + pad(i + 1, 2), lane: 'L' + pad(i + 1, 2), cam: 'CAM-V' + pad(i + 1, 2),
      up: true, net: true, paused: false, version: 1, lastSync: 0, syncIn: 0, pending: 0, syncErr: '', sold: 0,
      step: 'welcome', sid: null, waiting: [], idle: 0, wait: 0, buf: '', err: '', sel: null, method: null, pilot: false, help: false,
    }));
    const mk = (n, name, services) => ({ code: 'M' + pad(n, 2), name, services, status: 'idle', orderId: null, left: 0, done: 0, error: '' });
    const machines = one ? [mk(1, 'Máy rửa 01', all)] : [
      mk(1, 'Khoang xe máy', two), mk(2, 'Khoang tự rửa', ['W4W-01', 'W2W-01']), mk(3, 'Máy tự động A', autos), mk(4, 'Máy tự động B', autos.concat('W4W-04')),
    ];
    const config = { version: 1, at: 0, services: clone(SERVICES), methods: { QR: true, CARD: true, EWALLET: true, APP: true, CASH: true }, welcome: 'Mời quý khách chạy xe vào' };
    return {
      v: 1, model, clock: Date.now(), speed: 1, auto: true, role: 'manager', seq: {},
      station: { code: one ? 'TRAM-01' : 'TRAM-02', name: one ? 'Trạm rửa xe Số 1' : 'Trạm rửa xe Số 2' },
      kiosks, machines, sold: Object.fromEntries(all.map((c) => [c, true])),
      config, configs: { 1: clone(config) }, draft: clone(config), releases: [{ version: 1, at: 0, note: 'Bản đầu tiên' }],
      customers: clone(CUSTOMERS), vehicles: clone(VEHICLES).map((v, i) => Object.assign(v, { last: { code: ['W4W-02', 'W2W-02', 'W4W-01'][i], at: Date.now() - (i * 3 + 5) * 864e5 } })),
      sessions: [], orders: [], payments: [], refunds: [], washes: [], queue: [], reads: [], alerts: [], audit: [], sync: [],
      wc: { box: [], seen: {}, got: {}, money: 0 },
      staff: [{ name: 'Phạm Minh Đức', role: 'manager' }, { name: 'Vũ Thu Hà', role: 'cashier' }, { name: 'Đỗ Văn Khánh', role: 'technician' }, { name: 'Hoàng Lan', role: 'supervisor' }].slice(0, one ? 2 : 4),
    };
  }

  class Station {
    constructor(state) { this.S = state; }
    // ---------- Tra cứu ----------
    kiosk(c) { return this.S.kiosks.find((k) => k.code === c); }
    machine(c) { return this.S.machines.find((m) => m.code === c); }
    session(id) { return this.S.sessions.find((x) => x.id === id) || null; }
    order(id) { return this.S.orders.find((x) => x.id === id) || null; }
    orderOf(sid) { const s = this.session(sid); return s && s.orderId ? this.order(s.orderId) : null; }
    payment(id) { return this.S.payments.find((p) => p.id === id) || null; }
    wash(orderId) { return this.S.washes.filter((w) => w.orderId === orderId).pop() || null; }
    customer(id) { return this.S.customers.find((c) => c.id === id) || null; }
    owner(plate) { const v = this.S.vehicles.find((x) => x.plate === key(plate)); return v ? this.customer(v.owner) : null; }
    openSession(plate) { return this.S.sessions.find((s) => s.status === 'OPEN' && s.plate && s.plate === key(plate)) || null; }
    cfg(k) { return this.S.configs[k.version]; }
    service(k, code) { return this.cfg(k).services.find((s) => s.code === code) || null; }
    price(s) { return s.promo > 0 && s.promo < s.price ? s.promo : s.price; }
    machinesFor(code) { return this.S.machines.filter((m) => m.services.includes(code)); }
    can(what) { return ROLES[this.S.role].can.includes(what); }
    id(prefix, len) { this.S.seq[prefix] = (this.S.seq[prefix] || 0) + 1; return prefix + pad(this.S.seq[prefix], len || 4); }
    day() { const d = new Date(this.S.clock); return d.getFullYear() + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2); }

    // ---------- Ghi nhận ----------
    log(who, what, ref) {
      this.S.audit.unshift({ at: this.S.clock, who, what, ref: ref || '' }); this.S.audit.length = Math.min(this.S.audit.length, 300);
    }
    // ---------- Đồng bộ với Washconnect: kiosk ghi vào hộp gửi trước, có mạng thì gửi, mất mạng thì giữ lại gửi bù ----------
    /** ref là mã chống trùng: gửi lại bao nhiêu lần Washconnect cũng chỉ nhận một lần. */
    send(from, kind, ref, text, amount) {
      const k = this.kiosk(from), wait = !!k && (!k.net || !k.up), e = { at: this.S.clock, from, kind, ref: kind + '/' + ref, text, amount: amount || 0, wait, sentAt: 0 };
      this.S.wc.box.unshift(e); if (wait) k.pending++; else this.deliver(e);
      if (this.S.wc.box.length > 300) this.S.wc.box = this.S.wc.box.filter((x, i) => x.wait || i < 200);
    }
    deliver(e) {
      const w = this.S.wc; e.wait = false; e.sentAt = this.S.clock; if (w.seen[e.ref]) return false;
      w.seen[e.ref] = 1; w.got[e.kind] = (w.got[e.kind] || 0) + 1; w.money += e.amount; return true;
    }
    flush(k) {
      const late = this.S.wc.box.filter((e) => e.wait && e.from === k.code).reverse(); late.forEach((e) => this.deliver(e)); k.pending = 0;
      if (late.length) this.receive(k.code, 'config', `Có mạng lại, đã gửi bù ${late.length} mục`);
    }
    receive(to, kind, text) { this.S.wc.box.unshift({ at: this.S.clock, from: to, kind, ref: '', text, amount: 0, wait: false, sentAt: this.S.clock, down: true }); }
    staff() { return ROLES[this.S.role].name; }
    alert(level, text, ref, act) {
      if (this.S.alerts.some((a) => a.open && a.text === text && a.ref === ref)) return;
      this.S.alerts.unshift({ id: this.id('AL-'), at: this.S.clock, level, text, ref: ref || '', act: act || '', open: true });
    }
    closeAlerts(ref) { this.S.alerts.forEach((a) => { if (a.ref === ref) a.open = false; }); }
    move(o, to, why) {
      if (!NEXT[o.status].includes(to)) throw new Error(`Không chuyển được ${o.id} từ ${o.status} sang ${to}`);
      o.status = to; o.history.push({ at: this.S.clock, status: to, why: why || '' });
      this.send(o.kiosk, 'order', o.id + '/' + o.history.length, `${o.id}: ${STATUS[to]}`);
    }

    // ---------- 01, 02. Xe vào và nhận diện ----------
    arrive(code, car, pilot) {
      const k = this.kiosk(code);
      if (!k.up) return 'Kiosk đang tắt.';
      if (k.paused) return 'Kiosk đang tạm ngưng.';
      car = Object.assign({ pilot: !!pilot }, car, { plate: key(car.plate) });
      if (car.plate && k.waiting.some((c) => c.plate === car.plate)) return 'Xe này đang chờ ở làn.';
      if (k.step !== 'welcome') { k.waiting.push(car); this.log(k.code, 'Xe chờ ở làn', plateText(car.plate) || 'chưa rõ biển'); return ''; }
      this.greet(k, car); return '';
    }
    greet(k, car) {
      const read = { id: this.id('AN-'), at: this.S.clock, kiosk: k.code, lane: k.lane, cam: k.cam, dir: 'Vào', plate: car.plate, conf: car.conf, group: car.group, result: car.plate ? 'Đã đọc' : 'Không đọc được' };
      this.S.reads.unshift(read);
      k.pilot = car.pilot; k.err = ''; k.buf = ''; k.form = null; k.sel = null; k.method = null; k.idle = 0; k.help = false;
      const open = car.plate && this.openSession(car.plate);
      if (open) {                       // Xe đã có phiên đang mở: không tạo phiên hay đơn thứ hai
        const o = this.orderOf(open.id); read.result = 'Trùng phiên đang mở';
        this.log(k.code, 'Phát hiện trùng phiên xe', open.id);
        if (o && PAID_ACTIVE.includes(o.status)) { k.sid = open.id; this.go(k, 'follow', 15000); k.err = 'Xe này đang có một lượt rửa. Hệ thống không tạo đơn mới.'; }
        else { k.sid = null; k.other = open.kiosk; this.go(k, 'elsewhere', 6000); }
        return;
      }
      const s = { id: this.id('VS-'), kiosk: k.code, lane: k.lane, plate: car.plate, readPlate: car.plate, conf: car.conf, source: 'ANPR', group: null, guess: car.group, sure: car.sure !== false, customerId: null, status: 'OPEN', at: this.S.clock, exitAt: 0, orderId: null, note: '' };
      this.S.sessions.unshift(s); k.sid = s.id; this.send(k.code, 'visit', s.id + '/vao', `Xe ${plateText(s.plate) || 'chưa rõ biển'} vào làn ${k.lane}`);
      this.log(k.code, 'Mở phiên xe', s.id);
      this.go(k, 'detecting', 1400);
    }
    go(k, step, wait) { k.step = step; k.wait = wait || 0; k.idle = 0; k.err = ''; k.ok = ''; }
    startManual(code) {                 // Khách tự bấm khi camera không đọc
      const k = this.kiosk(code); if (k.step !== 'welcome' || k.paused || !k.up) return;   // Chỉ dùng khi trước vạch không có biển nào đọc được
      this.greet(k, { plate: '', conf: 0, group: '4W', sure: false });   // Camera quét trước, không thấy biển mới mời nhập tay
    }
    typePlate(code) { const k = this.kiosk(code), s = this.session(k.sid); this.go(k, 'typePlate'); k.buf = s.plate; }
    key(code, ch) {
      const k = this.kiosk(code), max = k.step === 'typePlate' ? 10 : ['verify', 'otp'].includes(k.step) ? 6 : 10;
      k.idle = 0; k.err = '';
      if (['join', 'register'].includes(k.step)) {
        const f = this.form(k), v = f[f.at];
        if (ch === 'DEL') f[f.at] = [...v].slice(0, -1).join('');
        else if (f.at === 'phone') { if (/^\d$/.test(ch) && v.length < 10) f.phone += ch; }
        else if (TONE[ch]) f.name = title(tone(v, ch));
        else if (ch === 'SPACE') { if (v && !v.endsWith(' ')) f.name += ' '; }
        else if (/^\p{L}$/u.test(ch) && v.length < 40) f.name = title(v + ch);
        return;
      }
      if (ch === 'DEL') k.buf = k.buf.slice(0, -1); else if (k.buf.length < max) k.buf += ch;
    }
    savePlate(code) {
      const k = this.kiosk(code), s = this.session(k.sid);
      if (!plateOk(k.buf)) return this.fail(k, 'Biển số chưa đúng. Ví dụ: 51K12345 hoặc 59X167890.');
      const open = this.openSession(k.buf);
      if (open && open.id !== s.id) { this.endSession(s, 'Trùng phiên ' + open.id); const o = this.orderOf(open.id); if (o && PAID_ACTIVE.includes(o.status)) { k.sid = open.id; this.go(k, 'follow', 15000); k.err = 'Xe này đang có một lượt rửa. Hệ thống không tạo đơn mới.'; } else { k.sid = null; k.other = open.kiosk; this.go(k, 'elsewhere', 6000); } return; }
      s.source = s.readPlate ? 'Khách sửa' : 'Nhập tay'; s.plate = key(k.buf); k.buf = '';
      this.log(k.code, s.source + ' biển số', s.plate); this.identify(k, s);
    }
    /** Một màn hình xác nhận chung biển số, khách và loại xe. Camera chưa chắc loại xe thì khách phải chọn. */
    confirmPlate(code) {
      const k = this.kiosk(code), s = this.session(k.sid), g = s.group || (s.sure ? s.guess : null);
      if (!g) return this.fail(k, 'Mời quý khách chọn loại xe.');
      s.group = g; this.remember(s.plate).group = g;
      this.log(k.code, 'Xác nhận xe ' + g, s.id); k.sel = null; this.go(k, s.customerId || s.skipped ? 'service' : 'join');
    }

    // ---------- 03, 04. Khách hàng và loại xe ----------
    identify(k, s) {
      const c = this.owner(s.plate), v = this.S.vehicles.find((x) => x.plate === s.plate);
      s.customerId = c ? c.id : null; if (v && v.group) { s.guess = v.group; s.group = null; s.sure = true; }
      // Đọc rõ và đã có thông tin thì tự đi tiếp. Chưa có thông tin thì chờ khách xác nhận biển số. Đọc mờ hoặc chưa rõ loại xe thì mới dừng lại hỏi khách.
      if (!s.doubt && (s.sure || s.group) && (s.source !== 'ANPR' || s.conf >= SURE_CONF)) { this.go(k, 'found', c ? FOUND_MS : 0); if (!c && s.source !== 'ANPR') this.confirmPlate(k.code); }   // Khách vừa tự gõ biển số thì khỏi hỏi lại
      else this.go(k, 'plate');
    }
    /** Hồ sơ xe theo biển số: loại xe, chủ xe, gói lần trước. Lần sau camera đọc lại biển là nhớ ngay. */
    vehicle(plate) { return this.S.vehicles.find((x) => x.plate === key(plate)) || null; }
    remember(plate) { let v = this.vehicle(plate); if (!v) { v = { plate: key(plate), group: null, owner: null, last: null }; this.S.vehicles.push(v); } return v; }
    /** Khách bấm Đúng, rửa ngay: biển số đã đúng, không điền thông tin lần này. */
    quick(code) { const k = this.kiosk(code), s = this.session(k.sid); if (k.step !== 'found' || !s) return; s.skipped = true; this.log(k.code, 'Khách chưa để lại thông tin', k.sid); this.confirmPlate(code); }
    /** Khách còn đứng ở kiosk: tính lại thời gian chờ. */
    stay(code) { this.kiosk(code).idle = 0; }
    skipJoin(code) { const k = this.kiosk(code); this.session(k.sid).skipped = true; this.log(k.code, 'Khách chưa để lại thông tin', k.sid); this.go(k, 'service'); }
    /** Xe quen: mua lại đúng gói lần trước, giá theo cấu hình hiện tại. */
    again(code) {
      const k = this.kiosk(code), s = this.session(k.sid), v = this.vehicle(s.plate);
      this.confirmPlate(code); if (k.step !== 'service' || !v || !v.last) return;
      this.pick(code, v.last.code); if (k.sel) this.toOrder(code); else this.fail(k, 'Gói lần trước đang tạm hết. Mời chọn gói khác.');
    }
    setKind(code, g) { const k = this.kiosk(code); this.session(k.sid).group = g; k.idle = 0; k.err = ''; }
    /** Phiếu thông tin khách: biển số camera đã đọc, khách chỉ điền họ tên và số điện thoại. */
    form(k) { return k.form || (k.form = { name: '', phone: '', at: 'name' }); }
    field(code, at) { const k = this.kiosk(code); this.form(k).at = at; k.idle = 0; k.err = ''; }
    register(code) {
      const k = this.kiosk(code), s = this.session(k.sid), f = this.form(k);
      if (!['join', 'register'].includes(k.step)) { k.form = null; return this.go(k, 'register'); }   // Mở từ màn hình theo dõi, sau khi đã trả tiền
      const name = f.name.trim();
      if (name.length < 2) { f.at = 'name'; return this.fail(k, 'Mời quý khách nhập họ tên.'); }
      if (!/^0\d{9}$/.test(f.phone)) { f.at = 'phone'; return this.fail(k, 'Số điện thoại gồm 10 số, bắt đầu bằng 0.'); }
      if (this.S.customers.some((x) => x.phone === f.phone)) { k.phone = f.phone; k.buf = ''; return this.go(k, 'otp'); }   // Số đã có chủ: phải xác minh rồi mới gắn thêm xe vào hồ sơ đó
      this.join(k, s, this.newCustomer(f.phone, false, name));
    }
    otp(code) { const k = this.kiosk(code); if (k.buf !== '123456') { k.buf = ''; return this.fail(k, 'Mã OTP chưa đúng.'); } k.buf = ''; const c = this.S.customers.find((x) => x.phone === k.phone); if (/^Khách \d+$/.test(c.name)) c.name = this.form(k).name.trim() || c.name; this.join(k, this.session(k.sid), c); }
    /** App báo khách vừa đăng ký xong cho đúng biển số đang đứng ở làn. */
    joinApp(code) { const k = this.kiosk(code); if (k.step === 'join') this.join(k, this.session(k.sid), this.newCustomer('09' + pad(10000000 + this.S.customers.length * 137, 8), true)); }
    // ---------- Đồng bộ với App khách hàng: một hồ sơ chung, App và kiosk cùng đọc và ghi ----------
    tell(from, text) { this.S.sync.unshift({ at: this.S.clock, kiosk: from, text, ok: true, app: true }); }
    /** Kiosk đang chờ khách ghi nhận đúng biển số này thì tự đi tiếp. */
    wake(plate, c) { this.S.kiosks.forEach((k) => { const s = this.session(k.sid); if (s && s.plate === key(plate) && k.net) { if (k.step === 'join') this.join(k, s, c); else if (!s.customerId) { s.customerId = c.id; const o = this.orderOf(s.id); if (o) o.customerId = c.id; if (k.step === 'found') k.wait = FOUND_MS; } } }); }
    appRegister(f) {
      const phone = String(f.phone).replace(/\D/g, ''), plate = key(f.plate);
      if (!/^0\d{9}$/.test(phone)) return { error: 'Số điện thoại gồm 10 số, bắt đầu bằng 0.' };
      if (!String(f.name).trim()) return { error: 'Mời nhập họ tên.' };
      if (plate && !plateOk(plate)) return { error: 'Biển số chưa đúng. Ví dụ: 51K12345.' };
      let c = this.S.customers.find((x) => x.phone === phone);
      if (c && c.app) return { error: 'Số điện thoại này đã có tài khoản.' };
      const held = plate && this.owner(plate); if (held && held !== c) return { error: 'Biển số này đã thuộc hồ sơ khác. Mời liên hệ trạm.' };
      if (!c) c = this.newCustomer(phone, true); c.app = true; c.name = String(f.name).trim();   // Đã để lại số ở kiosk thì dùng lại hồ sơ đó, không tạo hồ sơ thứ hai
      this.tell('App', `${c.name} tạo tài khoản`); if (plate) this.appCar(c.id, plate, f.group); return { id: c.id };
    }
    appLogin(id) { const c = this.customer(id); c.app = true; this.tell('App', `${c.name} đăng nhập, nhận lại xe và điểm đã ghi nhận ở kiosk`); }
    appCar(id, plate, group) {
      if (!plateOk(plate)) return 'Biển số chưa đúng. Ví dụ: 51K12345 hoặc 59X167890.';
      const o = this.owner(plate); if (o) return o.id === id ? 'Xe này đã có trong App.' : 'Biển số này đã thuộc hồ sơ khác. Mời liên hệ trạm.';
      const v = this.remember(plate); v.owner = id; v.group = group; this.tell('App', `Thêm xe ${plateText(plate)}, gửi xuống trạm`); this.send('App', 'customer', id + '/' + key(plate), `Khách thêm xe ${plateText(plate)} trong App`); this.S.kiosks.filter((k) => k.net && k.up).forEach((k) => this.receive(k.code, 'customer', `Nhận xe ${plateText(plate)} từ App`)); this.wake(plate, this.customer(id)); return '';
    }
    newCustomer(phone, app, name) { const c = { id: this.id('KH-1', 2), name: name || 'Khách ' + phone.slice(-4), phone, app, tier: '', points: 0, wallet: 0, vouchers: [], pack: null }; this.S.customers.push(c); return c; }
    join(k, s, c) {
      const o = this.orderOf(s.id), v = this.remember(s.plate); v.owner = c.id; v.group = v.group || s.group || s.guess; s.customerId = c.id; if (o) o.customerId = c.id;
      this.log(k.code, 'Ghi nhận thông tin khách và xe', c.id); this.send(k.code, 'customer', c.id + '/' + s.plate, `Ghi nhận xe ${plateText(s.plate)}, khách ${maskName(c.name)}`); this.tell(k.code, `Ghi nhận xe ${plateText(s.plate)} vào hồ sơ ${c.name}`);
      this.go(k, o ? 'follow' : 'service', o && this.S.model === 2 ? 14000 : 0); k.ok = 'Đã ghi nhận. Lần sau xe vào trạm, hệ thống tự nhận ra quý khách.';
    }

    // ---------- 05. Dịch vụ ----------
    /** Gói bán được cho xe này tại kiosk này, kèm lý do nếu đang tạm hết máy. */
    offers(k) {
      const s = this.session(k.sid); if (!s) return [];
      return this.cfg(k).services.filter((x) => x.active !== false && x.group === s.group && this.S.sold[x.code] !== false).map((x) => {
        const ms = this.machinesFor(x.code).filter((m) => m.status !== 'error' && m.status !== 'paused');
        return { s: x, price: this.price(x), open: ms.length > 0, free: ms.some((m) => m.status === 'idle') && !this.S.queue.some((id) => ms.some((m) => m.services.includes(this.order(id).service.code))), eta: ms.length ? this.eta(x.code) : 0 };
      });
    }
    /** Số phút chờ dự kiến: việc còn lại trên các máy hợp gói, chia cho số máy. */
    position(o) { return this.S.queue.indexOf(o.id) + 1; }
    eta(code, before) {
      const ms = this.machinesFor(code).filter((m) => m.status !== 'error' && m.status !== 'paused'); if (!ms.length) return 0;
      let work = ms.reduce((n, m) => { const w = m.orderId && this.wash(m.orderId), o = m.orderId && this.order(m.orderId); return n + (w && w.status !== 'DONE' ? w.left / 60000 : o && o.status === 'ASSIGNED' ? o.service.min : 0); }, 0);
      if (ms.some((m) => m.status === 'idle') && !this.S.queue.length) return 0;
      for (const id of this.S.queue) { if (id === before) break; const o = this.order(id); if (this.machinesFor(o.service.code).some((m) => ms.includes(m))) work += o.service.min; }
      return Math.max(1, Math.ceil(work / ms.length));
    }
    pick(code, svc) { const k = this.kiosk(code); const o = this.offers(k).find((x) => x.s.code === svc); if (o && o.open) { k.sel = svc; k.idle = 0; k.err = ''; } }
    back(code) {
      const k = this.kiosk(code), o = this.orderOf(k.sid);
      if (k.step === 'join') return this.go(k, 'plate');
      if (k.step === 'otp') { k.buf = ''; return this.go(k, o ? 'register' : 'join'); }
      if (k.step === 'register') return this.go(k, 'follow', this.S.model === 2 ? 14000 : 0);
      if (k.step === 'verify') { k.buf = ''; return this.go(k, 'order'); }
      if (k.step === 'service') { this.go(k, 'plate'); return; }
      if (k.step === 'order') { this.dropOrder(k, 'Khách chọn lại gói'); this.go(k, 'service'); return; }
      if (k.step === 'pay' && o) { this.failPayment(o, 'Khách đổi ý'); k.method = null; this.go(k, 'pay'); }
    }

    // ---------- 06. Đơn hàng: chụp lại gói, giá và phiên bản cấu hình ----------
    toOrder(code) {
      const k = this.kiosk(code), s = this.session(k.sid), of = this.offers(k).find((x) => x.s.code === k.sel);
      if (!of || !of.open) return this.fail(k, 'Gói này vừa hết máy phục vụ. Mời chọn gói khác.');
      if (s.orderId && !['CANCELLED'].includes(this.order(s.orderId).status)) return this.go(k, 'order');
      const o = {
        id: 'WS-' + this.day() + '-' + this.id('', 4), sid: s.id, kiosk: k.code, lane: k.lane, plate: s.plate, group: s.group, customerId: s.customerId,
        service: clone(of.s), config: k.version, list: of.s.price, price: of.price, voucher: null, voucherOff: 0, wallet: 0, pack: false, total: of.price,
        verified: false, status: 'DRAFT', history: [{ at: this.S.clock, status: 'DRAFT', why: '' }], ticket: '', machine: null, at: this.S.clock, paidAt: 0, doneAt: 0,
      };
      this.S.orders.unshift(o); s.orderId = o.id; this.log(k.code, 'Tạo đơn', o.id); this.go(k, 'order');
    }
    dropOrder(k, why) {
      const s = this.session(k.sid), o = this.orderOf(k.sid);
      if (o && ['DRAFT', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(o.status)) { this.S.payments.filter((p) => p.orderId === o.id && p.status === 'PROCESSING').forEach((p) => { p.status = 'FAILED'; p.note = why; }); this.move(o, 'CANCELLED', why); this.log(k.code, 'Hủy đơn: ' + why, o.id); s.orderId = null; }
    }
    /** Quyền lợi chỉ dùng được sau khi xác minh, vì biển số không phải bằng chứng danh tính. */
    askVerify(code) { const k = this.kiosk(code); this.go(k, 'verify'); k.buf = ''; }
    verify(code, viaApp) {
      const k = this.kiosk(code), o = this.orderOf(k.sid);
      if (!viaApp && k.buf !== '123456') { k.buf = ''; return this.fail(k, 'Mã OTP chưa đúng.'); }
      o.verified = true; k.buf = ''; this.log(k.code, 'Xác minh khách bằng ' + (viaApp ? 'App' : 'OTP'), o.id); this.go(k, 'order');
    }
    benefit(code, what) {
      const k = this.kiosk(code), o = this.orderOf(k.sid), c = this.customer(o.customerId); k.idle = 0;
      if (!o.verified || !c || o.status !== 'DRAFT') return;
      if (what === 'pack') { o.pack = !o.pack && !!c.pack && c.pack.left > 0 && c.pack.service === o.service.code; if (o.pack) { o.voucher = null; o.useWallet = false; } }
      if (what === 'voucher' && !o.pack) { const v = c.vouchers.find((x) => !x.used); o.voucher = o.voucher ? null : v ? v.code : null; }
      if (what === 'wallet' && !o.pack) o.useWallet = !o.useWallet && c.wallet > 0;
      this.sum(o);
    }
    sum(o) {
      const c = this.customer(o.customerId), v = c && c.vouchers.find((x) => x.code === o.voucher);
      o.voucherOff = o.pack ? 0 : v ? Math.min(v.value, o.price) : 0;
      o.wallet = !o.pack && o.useWallet ? Math.min(c.wallet, o.price - o.voucherOff) : 0;
      o.total = o.pack ? 0 : o.price - o.voucherOff - o.wallet;
    }

    // ---------- 07. Thanh toán ----------
    methods(k) { return Object.keys(METHODS).filter((m) => this.cfg(k).methods[m] && (k.net || m === 'CASH')); }
    toPay(code) {
      const k = this.kiosk(code), o = this.orderOf(k.sid);
      if (o.status === 'DRAFT' || o.status === 'PAYMENT_FAILED') this.move(o, 'PENDING_PAYMENT');
      k.method = null; this.go(k, 'pay');
      if (o.total === 0) { const p = this.newPayment(o, o.pack ? 'PACKAGE' : o.wallet ? 'WALLET' : 'VOUCHER'); this.confirmPayment(p.id, 'Hệ thống'); }
    }
    newPayment(o, method) {
      const p = { id: this.id('PT-'), key: o.id + '/' + (this.S.payments.filter((x) => x.orderId === o.id).length + 1), orderId: o.id, kiosk: o.kiosk, method, amount: o.total, status: 'PROCESSING', at: this.S.clock, paidAt: 0, by: '', note: '', held: false };
      this.S.payments.unshift(p); return p;
    }
    current(o) { return this.S.payments.find((p) => p.orderId === o.id && p.status === 'PROCESSING') || null; }
    choose(code, method) {
      const k = this.kiosk(code), o = this.orderOf(k.sid);
      if (!this.methods(k).includes(method)) return this.fail(k, 'Kiosk đang mất mạng nên chỉ nhận tiền mặt có nhân viên xác nhận.');
      if (o.status === 'DRAFT') this.move(o, 'PENDING_PAYMENT'); else if (o.status === 'PAYMENT_FAILED') this.move(o, 'PENDING_PAYMENT', 'Thử lại');
      if (o.status !== 'PENDING_PAYMENT') return;
      const old = this.current(o); if (old) { old.status = 'FAILED'; old.note = 'Đổi cách trả'; }
      this.newPayment(o, method); k.method = method; this.go(k, 'pay'); this.log(k.code, 'Yêu cầu trả bằng ' + METHODS[method], o.id);
    }
    /**
     * Tiền về. Gọi lại nhiều lần cho cùng một giao dịch vẫn chỉ tính một lần.
     * Kiosk mất mạng thì giữ lại, chưa cho rửa, có mạng mới áp dụng.
     */
    confirmPayment(pid, by) {
      const p = this.payment(pid), o = this.order(p.orderId), k = this.kiosk(o.kiosk);
      if (p.status === 'PAID') { this.log('Máy chủ', 'Bỏ qua báo tiền trùng', p.id); return 'dup'; }
      if (!k.net && p.method !== 'CASH') { p.held = true; p.note = 'Tiền đã về, chờ kiosk có mạng'; return 'held'; }
      p.held = false; p.status = 'PAID'; p.paidAt = this.S.clock; p.by = by || 'Cổng thanh toán'; p.note = ''; this.send(o.kiosk, 'money', p.id, `Đã thu ${p.amount.toLocaleString('vi-VN')} đ, ${METHODS[p.method] || 'quyền lợi của khách'}`, p.amount);
      if (o.status !== 'PENDING_PAYMENT') {       // Tiền về trễ sau khi đơn đã hủy hoặc đã trả
        if (['CANCELLED', 'PAYMENT_FAILED'].includes(o.status)) this.move(o, 'REFUND_PENDING', 'Tiền về trễ');
        this.alert('high', `Tiền về trễ cho đơn ${o.id}, cần hoàn cho khách`, o.id, 'refund'); return 'late';
      }
      this.remember(o.plate).last = { code: o.service.code, at: this.S.clock };
      const c = this.customer(o.customerId);
      if (c) { if (o.wallet) c.wallet -= o.wallet; if (o.voucher) c.vouchers.find((v) => v.code === o.voucher).used = true; if (o.pack) c.pack.left--; }
      this.move(o, 'PAID', p.by); o.paidAt = this.S.clock; k.sold++;
      this.log(p.by, 'Xác nhận đã nhận tiền', p.id); if (c) this.tell(p.method === 'APP' ? 'App' : k.code, `Đã trả tiền đơn ${o.id}`);
      this.move(o, 'QUEUED'); o.ticket = this.id(o.group === '2W' ? 'X' : 'A', 3); this.S.queue.push(o.id);
      const s = this.session(o.sid); if (k.sid === s.id) this.go(k, 'paid', 2200);
      this.dispatch(); return 'paid';
    }
    failPayment(o, why) {
      const p = this.current(o); if (p) { p.status = 'FAILED'; p.note = why; }
      if (o.status === 'PENDING_PAYMENT') { this.move(o, 'PAYMENT_FAILED', why); const k = this.kiosk(o.kiosk); if (k.sid === o.sid) { k.method = null; this.go(k, 'pay'); k.err = 'Thanh toán chưa thành công. Mời thử lại hoặc chọn cách khác. Đơn vẫn giữ nguyên.'; } }
    }

    // ---------- 08. Hàng chờ và điều phối ----------
    /** Theo thứ tự trả tiền, đưa từng đơn vào máy hợp gói đang trống. Một máy chỉ giữ một đơn. */
    dispatch() {
      for (const id of this.S.queue.slice()) {
        const o = this.order(id), m = this.machinesFor(o.service.code).filter((x) => x.status === 'idle').sort((a, b) => a.services.length - b.services.length || a.done - b.done)[0];
        if (!m) continue;
        this.S.queue.splice(this.S.queue.indexOf(id), 1);
        m.status = 'called'; m.orderId = o.id; m.left = 4500; o.machine = m.code; o.calledAt = this.S.clock; this.move(o, 'ASSIGNED', m.name);
        this.log('Điều phối', `Mời ${plateText(o.plate)} vào ${m.name}`, o.id);
      }
    }
    /** Gọi 3 phút mà xe chưa vào: nhường xe kế tiếp một lần, lần sau thì giao nhân viên. Máy không bị giữ chỗ. */
    missed(m) {
      const o = this.order(m.orderId), q = this.S.queue, next = q.findIndex((id) => this.machinesFor(this.order(id).service.code).includes(m));
      o.missed = (o.missed || 0) + 1; this.log('Điều phối', 'Xe chưa vào sau khi được mời', o.id);
      if (o.missed === 1 && next < 0) { o.calledAt = this.S.clock; this.alert('mid', `${plateText(o.plate)} được mời 3 phút chưa vào ${m.name}`, o.id, 'seen'); return; }
      m.status = 'idle'; m.orderId = null; o.machine = null; this.closeAlerts(o.id);
      if (o.missed === 1) { this.move(o, 'QUEUED', 'Chưa vào, nhường xe kế tiếp'); q.splice(next + 1, 0, o.id); }
      else { this.move(o, 'MANUAL_REVIEW', 'Hai lần mời chưa vào'); this.alert('high', `${plateText(o.plate)} đã trả tiền nhưng hai lần mời chưa vào máy`, o.id, 'fault'); }
      this.dispatch();
    }
    /** Đơn đã trả tiền mà mọi máy hợp gói đều hỏng hoặc tạm ngưng thì báo ngay, không để khách chờ vô hạn. */
    stuck(o) { return o.status === 'QUEUED' && !this.machinesFor(o.service.code).some((m) => m.status !== 'error' && m.status !== 'paused'); }
    watch() {
      this.S.alerts.forEach((a) => { const o = a.open && a.act === 'stuck' && this.order(a.ref); if (o && !this.stuck(o)) a.open = false; });
      this.S.queue.forEach((id) => { const o = this.order(id); if (this.stuck(o)) this.alert('high', `${plateText(o.plate)} đã trả tiền nhưng không còn máy nào chạy được gói này`, id, 'stuck'); });
    }
    toFront(id) { const q = this.S.queue, i = q.indexOf(id); if (i > 0) { q.splice(i, 1); q.unshift(id); this.log(this.staff(), 'Ưu tiên lên đầu hàng chờ', id); } }
    requeue(o, why) { const m = this.machine(o.machine); if (m && m.orderId === o.id) { m.orderId = null; if (m.status === 'called') m.status = 'idle'; } o.machine = null; this.move(o, 'QUEUED', why); this.S.queue.unshift(o.id); this.closeAlerts(o.id); this.dispatch(); }

    // ---------- 09. Rửa xe ----------
    start(mcode) {
      const m = this.machine(mcode), o = m.orderId && this.order(m.orderId);
      if (m.status !== 'called' || !o || o.status !== 'ASSIGNED') return false;   // Chưa trả tiền thì không có đơn nào ở trạng thái này
      const ms = o.service.min * 60000;
      this.S.washes.push({ id: this.id('WE-'), orderId: o.id, machine: m.code, status: 'RUNNING', total: ms, left: ms, at: this.S.clock, endAt: 0 });
      m.status = 'washing'; this.move(o, 'IN_PROGRESS'); this.log(m.code, 'Bắt đầu rửa', o.id); return true;
    }
    finish(mcode, by) {
      const m = this.machine(mcode), o = this.order(m.orderId), w = this.wash(o.id);
      if (m.status !== 'washing') return;
      w.status = 'DONE'; w.left = 0; w.endAt = this.S.clock; m.status = 'clearing'; m.left = 3000; m.done++;
      this.move(o, 'COMPLETED', by || m.name); o.doneAt = this.S.clock; o.exitIn = 9000;
      const c = this.customer(o.customerId); if (c) { o.points = Math.floor((o.total + o.wallet) / 10000); c.points += o.points; this.tell(o.kiosk, `Rửa xong ${plateText(o.plate)}, cộng ${o.points} điểm vào App`); }
      this.log(by || m.code, 'Rửa xong', o.id);
    }
    washStep(w) {
      const o = this.order(w.orderId), n = o.service.steps.length || 1, t = o.service.stepSec, past = 1 - w.left / w.total;
      if (!t || t.length !== n) return Math.min(n - 1, Math.floor(past * n));                       // Quy trình không ghi thời gian từng bước thì chia đều
      let at = past * t.reduce((a, b) => a + b, 0), i = 0; while (i < n - 1 && at >= t[i]) at -= t[i++]; return i;
    }
    breakMachine(mcode) {
      const m = this.machine(mcode), o = m.orderId && this.order(m.orderId);
      if (m.status === 'error') return;
      m.status = 'error'; m.error = 'Máy dừng đột ngột';
      this.log(m.code, 'Máy báo lỗi', o ? o.id : ''); this.send('Trạm', 'device', this.id('TB-'), `${m.name} báo lỗi`); this.alert('high', `${m.name} báo lỗi, đã ngừng nhận xe`, m.code, 'machine');
      if (!o) return;
      m.orderId = null;
      if (o.status === 'ASSIGNED') return this.requeue(o, 'Máy lỗi trước khi rửa');
      if (o.status === 'IN_PROGRESS') { const w = this.wash(o.id); w.status = 'FAULT'; w.endAt = this.S.clock; this.move(o, 'DEVICE_ERROR', m.name); this.alert('high', `Đơn ${o.id} đã trả tiền nhưng máy dừng giữa chừng`, o.id, 'fault'); }
    }
    fixMachine(mcode) { const m = this.machine(mcode); if (m.status !== 'error') return; m.status = 'idle'; m.error = ''; m.orderId = null; this.closeAlerts(m.code); this.log(this.staff(), 'Đã kiểm tra tại chỗ, mở lại máy', m.code); this.send('Trạm', 'device', this.id('TB-'), `${m.name} chạy lại`); this.dispatch(); }
    pauseMachine(mcode) { const m = this.machine(mcode); if (m.status === 'idle') m.status = 'paused'; else if (m.status === 'paused') { m.status = 'idle'; this.dispatch(); } else return; this.log(this.staff(), m.status === 'paused' ? 'Tạm ngưng máy' : 'Mở lại máy', m.code); }

    // ---------- 10. Xe ra ----------
    exit(plate) {
      const s = this.openSession(plate), o = s && this.orderOf(s.id);
      const read = { id: this.id('AN-'), at: this.S.clock, kiosk: '', lane: 'RA', cam: 'CAM-R01', dir: 'Ra', plate: key(plate), conf: 95, group: s ? s.group || s.guess : '', result: 'Khớp phiên' };
      this.S.reads.unshift(read);
      if (!s) { read.result = 'Không có phiên'; this.alert('mid', `Xe ${plateText(plate)} ra nhưng không tìm thấy phiên rửa`, read.id, 'seen'); return 'none'; }
      if (o && o.status !== 'COMPLETED' && o.status !== 'REFUNDED') { read.result = 'Chưa rửa xong'; this.alert('high', `Xe ${plateText(plate)} đang ra khi đơn chưa hoàn thành (${STATUS[o.status]})`, o.id, 'seen'); return 'early'; }
      if (o && o.status === 'COMPLETED') { o.exitedAt = this.S.clock; this.move(o, 'CLOSED', 'Xe đã ra'); }
      this.endSession(s, ''); return 'ok';
    }
    endSession(s, note) { s.status = 'CLOSED'; s.exitAt = this.S.clock; s.note = note; this.send(s.kiosk, 'visit', s.id + '/ra', `Xe ${plateText(s.plate) || 'chưa rõ biển'}: ${note ? 'đóng lượt, ' + note.toLowerCase() : 'đã ra'}`); this.log('Hệ thống', note ? 'Đóng phiên xe: ' + note : 'Xe ra, đóng phiên', s.id); }

    // ---------- Xử lý của nhân viên ----------
    refund(oid) {
      const o = this.order(oid); if (!PAID_ACTIVE.concat('REFUND_PENDING').includes(o.status) || ['IN_PROGRESS', 'COMPLETED', 'PAID'].includes(o.status)) return;
      const q = this.S.queue.indexOf(oid); if (q >= 0) this.S.queue.splice(q, 1);
      const m = this.machine(o.machine); if (m && m.orderId === o.id && m.status === 'called') { m.status = 'idle'; m.orderId = null; }
      if (o.status !== 'REFUND_PENDING') this.move(o, 'REFUND_PENDING', 'Nhân viên yêu cầu');
      const paid = this.S.payments.filter((p) => p.orderId === oid && p.status === 'PAID').reduce((n, p) => n + p.amount, 0) - this.S.refunds.filter((r) => r.orderId === oid).reduce((n, r) => n + r.amount, 0);
      this.S.refunds.unshift({ id: this.id('RF-'), orderId: oid, amount: paid, at: this.S.clock, by: this.staff(), note: 'Hoàn cả đơn' }); this.send(o.kiosk, 'money', this.S.refunds[0].id, `Hoàn ${paid.toLocaleString('vi-VN')} đ, đơn ${oid}`, -paid);
      const c = this.customer(o.customerId);
      if (c && o.paidAt) { if (o.wallet) c.wallet += o.wallet; if (o.voucher) c.vouchers.find((v) => v.code === o.voucher).used = false; if (o.pack) c.pack.left++; }
      this.move(o, 'REFUNDED', this.staff()); this.closeAlerts(oid); this.log(this.staff(), 'Hoàn tiền', oid);
      const s = this.session(o.sid); if (s.status === 'OPEN' && s.orderId === oid) this.endSession(s, 'Đã hoàn tiền');
      this.dispatch();
    }
    /** Đổi gói sau khi đã trả, trước khi rửa. Chênh lệch ghi thành khoản thu hoặc hoàn riêng, không sửa giao dịch cũ. */
    changeService(oid, code) {
      const o = this.order(oid), k = this.kiosk(o.kiosk), s = this.service(k, code);
      if (!s || !['QUEUED', 'ASSIGNED'].includes(o.status) || o.pack || s.group !== o.group || s.code === o.service.code) return 'Đơn này không đổi gói được.';
      const diff = this.price(s) - o.price;
      if (diff > 0) this.S.payments.unshift({ id: this.id('PT-'), key: o.id + '/them', orderId: o.id, kiosk: o.kiosk, method: 'CASH', amount: diff, status: 'PAID', at: this.S.clock, paidAt: this.S.clock, by: this.staff(), note: 'Thu thêm khi đổi gói', held: false }), this.send(o.kiosk, 'money', this.S.payments[0].id, `Thu thêm ${diff.toLocaleString('vi-VN')} đ, đơn ${oid}`, diff);
      if (diff < 0) this.S.refunds.unshift({ id: this.id('RF-'), orderId: oid, amount: Math.min(-diff, o.total), at: this.S.clock, by: this.staff(), note: 'Hoàn chênh lệch đổi gói' }), this.send(o.kiosk, 'money', this.S.refunds[0].id, `Hoàn chênh lệch ${this.S.refunds[0].amount.toLocaleString('vi-VN')} đ, đơn ${oid}`, -this.S.refunds[0].amount);
      o.service = clone(s); o.list = s.price; o.price += diff; o.total = Math.max(0, o.total + diff); this.log(this.staff(), 'Đổi sang gói ' + s.name, oid);
      if (o.status === 'ASSIGNED' && !this.machine(o.machine).services.includes(code)) this.requeue(o, 'Đổi gói'); else this.dispatch();
      return '';
    }
    done(aid) { const a = this.S.alerts.find((x) => x.id === aid); a.open = false; this.log(this.staff(), 'Đã xem cảnh báo', a.ref); }

    // ---------- Kiosk ----------
    fail(k, text) { k.err = text; k.idle = 0; }
    cancel(code) { const k = this.kiosk(code), s = this.session(k.sid); if (s && k.step !== 'follow' && k.step !== 'paid') { this.dropOrder(k, 'Khách hủy'); if (s.status === 'OPEN') this.endSession(s, 'Không mua'); } this.home(k); }
    release(code) { this.home(this.kiosk(code)); }
    home(k) { k.sid = null; k.sel = null; k.method = null; k.buf = ''; k.form = null; k.phone = ''; k.pilot = false; k.help = false; this.go(k, 'welcome'); if (k.waiting.length && k.up && !k.paused) this.greet(k, k.waiting.shift()); }
    help(code) { const k = this.kiosk(code); k.help = true; this.alert('mid', `Khách ở ${k.name} cần hỗ trợ`, k.code, 'help'); }
    pauseKiosk(code) { const k = this.kiosk(code); k.paused = !k.paused; this.log(this.staff(), k.paused ? 'Tạm ngưng bán' : 'Mở bán lại', code); if (!k.paused && k.step === 'welcome') this.home(k); }
    setNet(code, on) {
      const k = this.kiosk(code); if (k.net === on) return; k.net = on;
      if (!on) { this.alert('mid', `${k.name} mất kết nối Washconnect`, k.code, 'net'); this.S.audit.unshift({ at: this.S.clock, who: k.code, what: 'Mất kết nối Washconnect', ref: '' }); return; }
      this.closeAlerts(k.code); this.S.sync.unshift({ at: this.S.clock, kiosk: k.code, text: `Có mạng lại, gửi bù ${k.pending} mục`, ok: true }); this.flush(k);
      this.S.payments.filter((p) => p.held && p.kiosk === code).forEach((p) => { p.status = 'PROCESSING'; this.confirmPayment(p.id, 'Cổng thanh toán'); });
      if (k.version !== this.S.config.version) k.syncIn = SYNC_MS;
    }
    setPower(code, on) {
      const k = this.kiosk(code); k.up = on;
      if (!on) { const s = this.session(k.sid), o = this.orderOf(k.sid); if (s && s.status === 'OPEN' && (!o || !PAID_ACTIVE.includes(o.status))) { this.dropOrder(k, 'Kiosk tắt'); this.endSession(s, 'Kiosk tắt'); } k.waiting = []; this.home(k); this.alert('high', `${k.name} đã tắt, các kiosk khác vẫn chạy`, k.code, 'power'); }
      else { this.closeAlerts(k.code); this.log(this.staff(), 'Bật lại kiosk', code); if (k.net) this.flush(k); if (k.version !== this.S.config.version) k.syncIn = SYNC_MS; }
    }

    // ---------- Cấu hình từ Washconnect ----------
    publish(note) {
      const S = this.S, bad = S.draft.services.find((s) => !s.name.trim() || !(s.price > 0) || !(s.min > 0) || !(s.promo >= 0));
      if (bad) return `Gói ${bad.code} thiếu tên, giá hoặc thời gian.`;
      const v = S.config.version + 1; S.config = Object.assign(clone(S.draft), { version: v, at: S.clock }); S.configs[v] = clone(S.config); S.draft = clone(S.config);
      S.releases.unshift({ version: v, at: S.clock, note: note || 'Cập nhật' }); this.log('Super Admin', 'Phát hành cấu hình bản ' + v, '');
      S.kiosks.forEach((k) => { k.syncIn = SYNC_MS; }); return '';
    }
    addService(x) {
      const code = String(x.code || '').trim().toUpperCase();
      if (!/^[A-Z0-9-]{3,12}$/.test(code)) return 'Mã gói gồm 3 đến 12 chữ, số hoặc gạch ngang.';
      if (this.S.draft.services.some((s) => s.code === code)) return 'Mã gói này đã có.';
      if (!x.name || !(x.price > 0) || !(x.min > 0)) return 'Cần nhập tên, giá và số phút.';
      this.S.draft.services.push({ code, group: x.group, name: x.name, mode: x.mode, price: +x.price, promo: 0, min: +x.min, desc: 'Gói mới từ Washconnect.', cond: 'Theo quy định của trạm.', steps: ['Xịt nước', 'Phun bọt', 'Xả sạch', 'Hoàn tất'] });
      return '';
    }
    toggleCompat(mcode, svc) { const m = this.machine(mcode), i = m.services.indexOf(svc); if (i >= 0) m.services.splice(i, 1); else m.services.push(svc); this.log(this.staff(), `Đổi gói của ${m.name}`, svc); this.dispatch(); }

    // ---------- Đồng hồ ----------
    tick(dt) {
      const S = this.S; S.clock += dt;
      for (const k of S.kiosks) {
        if (k.syncIn > 0 && k.net && k.up) {
          k.syncIn -= dt;
          if (k.syncIn <= 0) { if (k.step !== 'welcome') k.syncIn = 500; else { k.syncIn = 0; k.version = S.config.version; k.lastSync = S.clock; S.sync.unshift({ at: S.clock, kiosk: k.code, text: 'Đã nhận cấu hình bản ' + k.version, ok: true }); this.receive(k.code, 'config', 'Nhận gói và giá, bản ' + k.version); } }
        }
        if (!k.up) continue;
        if (k.pilot) this.fly(k, dt);
        this.tickKiosk(k, dt);
      }
      for (const m of S.machines) {
        if (m.status === 'called' && S.auto) { m.left -= dt; if (m.left <= 0) this.start(m.code); }
        else if (m.status === 'called' && S.clock - this.order(m.orderId).calledAt > CALL_MS) this.missed(m);
        else if (m.status === 'washing') { const w = this.wash(m.orderId); w.left = Math.max(0, w.left - dt * S.speed); if (w.left === 0) this.finish(m.code); }
        else if (m.status === 'clearing') { m.left -= dt; if (m.left <= 0) { m.status = 'idle'; m.orderId = null; } }
      }
      if (S.auto) S.orders.forEach((o) => { if (o.status === 'COMPLETED') { o.exitIn -= dt; if (o.exitIn <= 0) this.exit(o.plate); } });
      this.dispatch(); this.watch();
      if (S.audit.length > 300) S.audit.length = 300; if (S.reads.length > 200) S.reads.length = 200; if (S.sync.length > 100) S.sync.length = 100;
    }
    tickKiosk(k, dt) {
      if (k.step === 'welcome') return;
      const o = this.orderOf(k.sid), s = this.session(k.sid);
      if (k.wait > 0) {
        k.wait -= dt;
        if (k.wait <= 0) {
          k.wait = 0;
          if (k.step === 'detecting') { if (s.plate) this.identify(k, s); else this.go(k, 'typePlate'); }
          else if (k.step === 'found') this.confirmPlate(k.code);
          else if (k.step === 'paid') this.go(k, 'follow', this.S.model === 2 ? 14000 : 0);
          else if (k.step === 'follow' || k.step === 'elsewhere') return this.home(k);
        }
        return;
      }
      if (k.step === 'follow') {          // Mô hình 1 theo lượt tới khi xe ra; có xe chờ thì nhường màn hình
        if (!o || ['CLOSED', 'REFUNDED'].includes(o.status)) k.wait = 4000;
        else if (k.waiting.length) k.wait = 12000;
        return;
      }
      k.idle += dt;
      if (k.step === 'pay' && o && this.current(o)) { if (k.idle > (k.payMs || PAY_MS)) { this.failPayment(o, 'Hết thời gian trả tiền'); this.cancel(k.code); } }
      else if (k.idle > IDLE_MS) this.cancel(k.code);
    }
    /** Chạy tự động: bấm đúng các nút khách sẽ bấm, mỗi nút cách nhau gần 2 giây. */
    fly(k, dt) {
      k.fly = (k.fly || 0) + dt; if (k.fly < 1800) return; k.fly = 0;
      const c = k.code, o = this.orderOf(k.sid);
      if (k.step === 'found') this.confirmPlate(c);
      else if (k.step === 'plate') { const s = this.session(k.sid); if (!s.group && !s.sure) this.setKind(c, s.guess); this.confirmPlate(c); }
      else if (k.step === 'typePlate') { if (k.buf) this.savePlate(c); else k.buf = '60A' + pad((this.S.clock / 1000 | 0) % 100000, 5); }
      else if (k.step === 'join') this.skipJoin(c);
      else if (k.step === 'service') { const of = this.offers(k).filter((x) => x.open); if (!of.length) return this.cancel(c); if (!k.sel) this.pick(c, of[(this.S.seq['VS-'] * 7) % of.length].s.code); else this.toOrder(c); }
      else if (k.step === 'order' || k.step === 'pay') { const p = this.current(o); if (p) this.confirmPayment(p.id, p.method === 'CASH' ? 'Thu ngân' : ''); else { const ms = this.methods(k); this.choose(c, ms[(this.S.seq['VS-'] * 3) % ms.length]); } }
    }

    // ---------- Số liệu ----------
    stats() {
      const S = this.S, sum = (a, f) => a.reduce((n, x) => n + f(x), 0), sold = S.orders.filter((o) => o.paidAt), by = (f) => { const r = {}; sold.forEach((o) => { const n = f(o); r[n] = r[n] || { n: 0, money: 0 }; r[n].n++; r[n].money += this.net(o); }); return r; };
      return {
        visits: S.sessions.length, groups: S.sessions.reduce((r, s) => { const g = s.group || s.guess; r[g] = (r[g] || 0) + 1; return r; }, {}), orders: sold.length,
        money: sum(S.payments.filter((p) => p.status === 'PAID'), (p) => p.amount) - sum(S.refunds, (r) => r.amount), refunds: sum(S.refunds, (r) => r.amount),
        queued: S.queue.length, called: S.orders.filter((o) => o.status === 'ASSIGNED').length, washing: S.orders.filter((o) => o.status === 'IN_PROGRESS').length, done: S.orders.filter((o) => ['COMPLETED', 'CLOSED'].includes(o.status)).length,
        service: by((o) => o.service.code), kiosk: by((o) => o.kiosk), hour: by((o) => new Date(o.paidAt).getHours()),
        method: S.payments.filter((p) => p.status === 'PAID').reduce((r, p) => { r[p.method] = (r[p.method] || 0) + p.amount; return r; }, {}),
      };
    }
    net(o) { return this.S.payments.filter((p) => p.orderId === o.id && p.status === 'PAID').reduce((n, p) => n + p.amount, 0) - this.S.refunds.filter((r) => r.orderId === o.id).reduce((n, r) => n + r.amount, 0); }
  }

  /** Trạm đang hoạt động: chạy trước khoảng 80 phút bằng đúng phần lõi này để có số liệu mẫu. */
  function seeded(model, now) {
    const st = new Station(fresh(model)), S = st.S, mins = 80; S.clock = now - mins * 60000; S.kiosks.forEach((k) => { k.lastSync = S.clock; }); S.config.at = S.releases[0].at = S.clock;
    let n = 0; const gap = model === 1 ? 15 : 4;
    const cars = (i) => { const two = i % 3 === 1, num = pad((i * 7919 + 1234) % 100000, 5); return { plate: two ? '59' + 'BDFGH'[i % 5] + (i % 9 + 1) + num : ['51F', '60A', '61K', '51H', '72A'][i % 5] + num, conf: 90 + i % 9, group: two ? '2W' : '4W', sure: true }; };
    const end = mins * 60 - 210;
    for (let t = 0; t < mins * 60; t++) {
      if (t % (gap * 60) === 20 && t < end) { st.arrive(S.kiosks[n % S.kiosks.length].code, cars(n), true); n++; }
      if (model === 2 && t >= end && t < mins * 60 - 30 && t % 20 === 0) { st.arrive(S.kiosks[n % 4].code, cars(n), true); n++; }
      st.tick(1000);
    }
    S.clock = now; S.speed = 30; S.kiosks.forEach((k) => { if (k.step !== 'welcome') { const s = st.session(k.sid), o = st.orderOf(k.sid); if (s && s.status === 'OPEN' && (!o || !PAID_ACTIVE.includes(o.status))) st.cancel(k.code); else { k.waiting = []; st.home(k); } } });
    return S;
  }

  let build = '';
  /** Màn hình ở trạm mở suốt ngày: hỏi xem Washconnect đã có bản mới của các tệp đang dùng chưa. Không hỏi được thì coi như chưa có. */
  async function newer() {
    const files = [location.pathname, ...[...document.querySelectorAll('script[src],link[rel=stylesheet]')].map((x) => x.src || x.href)];
    const tags = await Promise.all(files.map(async (u) => { const r = await fetch(u, { method: 'HEAD', cache: 'no-store' }); if (!r.ok) throw new Error(u); return r.headers.get('etag') || r.headers.get('last-modified') || ''; })).catch(() => null);
    if (!tags) return false;
    const now = tags.join('|'), changed = !!build && build !== now; build = now; return changed;
  }

  const api = { Station, fresh, seeded, GROUPS, METHODS, STATUS, ROLES, SAMPLES, PAID_ACTIVE, PAY_MS, FOUND_MS, IDLE_MS, tone, title, plateOk, plateText, maskName, key, clone, newer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : null);
