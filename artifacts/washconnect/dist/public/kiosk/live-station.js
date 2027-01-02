/*
 * Kiosk nối Washconnect thật. Kế thừa phần lõi (core.js), thay dữ liệu mẫu bằng API /api/device/*.
 * Washconnect giữ gói, giá, khách, xe, đơn và tiền. Kiosk chỉ giữ lượt đang phục vụ và hộp gửi chờ mạng.
 */
(function (root) {
  'use strict';
  const Core = root.Core || require('./core.js');
  const GROUP_OF = { motorcycle: '2W', motorbike: '2W', bike: '2W', car: '4W', suv: '4W', sedan: '4W', pickup: '4W', commercial: '10W', truck: '10W', bus: '10W' };
  const TYPE_OF = { '2W': 'motorcycle', '4W': 'car', '10W': 'commercial' };
  const METHOD_OF = { vietqr: 'QR', momo: 'MOMO', zalopay: 'ZALOPAY', vnpay: 'VNPAY', cash: 'CASH' };
  const WIRE_OF = Object.fromEntries(Object.entries(METHOD_OF).map(([wire, own]) => [own, wire]));
  const LABELS = { QR: 'QR ngân hàng', MOMO: 'Ví MoMo', ZALOPAY: 'Ví ZaloPay', VNPAY: 'VNPay', CASH: 'Tiền mặt tại quầy' };
  const REASONS = {
    NO_LOCATION: 'Thiết bị chưa gắn với trạm nào.', NO_BAY: 'Thiết bị chưa gắn với khoang rửa.', NO_SHARED_BAY: 'Trạm chưa có khoang nào nhận xe từ hàng chờ chung.', BAY_NOT_ACTIVE: 'Khoang rửa chưa hoạt động.',
    SALES_PAUSED: 'Đang tạm ngưng bán.', PAYMENT_NOT_CONFIGURED: 'Trạm chưa cài cách nhận tiền.', NO_PACKAGES: 'Trạm chưa có gói rửa để bán.', SITE_NOT_OPERATING: 'Trạm đang ngoài giờ hoặc chưa mở.',
  };
  const ERRORS = {
    BAY_BUSY: 'Khoang rửa đang có một lượt chưa xong. Mời quý khách chờ hoặc gọi nhân viên.', PLATE_OPEN: 'Biển số này đang có một lượt rửa chưa xong. Mời quý khách gọi nhân viên.',
    SALES_DISABLED: 'Trạm vừa tạm ngưng bán. Mời quý khách gọi nhân viên.', VEHICLE_TYPE_INVALID: 'Loại xe vừa chọn không còn dùng được. Mời quý khách chọn lại.', PRICE_MISMATCH: 'Giá vừa được cập nhật. Mời quý khách chọn lại gói.', PACKAGE_UNAVAILABLE: 'Gói này vừa ngừng bán. Mời quý khách chọn gói khác.',
    OWNER_REQUIRED: 'Mời quý khách điền họ tên và số điện thoại trước khi thanh toán.', OWNER_INVALID: 'Họ tên hoặc số điện thoại chưa đúng. Mời quý khách xem lại.',
    METHOD_NOT_AVAILABLE: 'Cách trả tiền này đang tạm ngưng. Mời quý khách chọn cách khác.', PROVIDER_ERROR: 'Ví điện tử chưa phản hồi. Mời quý khách chọn cách khác.', CASH_IN_PROGRESS: 'Máy đã nhận một phần tiền mặt. Mời quý khách gọi nhân viên.',
  };
  /** Lý do khuyến mãi hoặc mã giảm giá không dùng được nữa: báo giá lại rồi để khách quyết định. */
  const DEAL_ERRORS = ['VOUCHER_NOT_FOUND', 'VOUCHER_EXPIRED', 'VOUCHER_USED_UP', 'PROMOTION_CLOSED', 'PROMOTION_USED_UP', 'VEHICLE_LIMIT', 'NOT_APPLICABLE', 'BELOW_MINIMUM'];
  const OFFLINE = 'Kiosk đang mất mạng. Mời quý khách thử lại sau giây lát hoặc gọi nhân viên.';
  const JOIN_MS = 240000, DONE_MS = 20000, READ_MS = 6000, TICKET_MS = 30000;
  const uuid = () => root.crypto && root.crypto.randomUUID ? root.crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));

  class ApiError extends Error { constructor(status, code, message) { super(message || code); this.status = status; this.code = code; } }

  /** Trạng thái ban đầu: một kiosk, một khoang, không có khách hay đơn mẫu nào. */
  function blank() {
    const S = Core.fresh(1);
    Object.assign(S, { v: 1, auto: false, speed: 1, customers: [], vehicles: [], staff: [], ownerInfo: 'required', groups: [], outbox: [], handled: [], sold: {} });
    S.station = { code: '', name: 'Trạm rửa xe', hotline: '' };
    S.config = { version: 1, at: 0, services: [], methods: {}, welcome: 'Mời quý khách chạy xe vào' }; S.configs = { 1: S.config }; S.draft = S.config;
    S.machines = [{ code: 'M01', name: 'Khoang rửa', services: [], status: 'idle', orderId: null, left: 0, done: 0, error: '' }];
    S.kiosks[0].paused = true; S.kiosks[0].why = 'Đang nối với Washconnect.';
    return S;
  }

  class LiveStation extends Core.Station {
    /** request(method, path, body, headers) trả về {status, body}, ném lỗi khi không tới được máy chủ. */
    constructor(state, request) { super(state || blank()); this.request = request; this.cfgNow = null; this.keyBad = false; this.flushing = null; }
    get k() { return this.S.kiosks[0]; }
    get m() { return this.S.machines[0]; }
    /** Mô hình 2: kiosk bán cho cả trạm, Washconnect giữ hàng chờ chung và gọi xe vào khoang. */
    get shared() { return this.S.model === 2; }

    // ---------- Gọi máy chủ ----------
    async api(method, path, body, key) {
      let r;
      try { r = await this.request(method, '/api/device' + path, body, key ? { 'idempotency-key': key } : {}); } catch (e) { this.offline(); throw new ApiError(0, 'OFFLINE', OFFLINE); }
      const code = r.body && r.body.code;
      if (r.status === 401) { this.keyBad = true; throw new ApiError(401, code || 'DEVICE_TOKEN_INVALID', 'Khóa thiết bị không đúng hoặc đã bị thu hồi.'); }
      if (r.status === 429 || (r.status >= 500 && !code)) { this.offline(); throw new ApiError(0, 'OFFLINE', OFFLINE); }
      this.keyBad = false; this.online();
      if (r.status >= 400) throw new ApiError(r.status, code || 'ERROR', ERRORS[code] || (r.body && r.body.error) || 'Washconnect chưa nhận được yêu cầu.');
      return r.body;
    }
    offline() { if (this.k.net) { this.k.net = false; this.S.offAt = this.S.clock; } }
    online() { if (this.k.net) return; this.k.net = true; const mins = Math.round((this.S.clock - (this.S.offAt || this.S.clock)) / 60000); this.event('kiosk.offline_resumed', null, { offlineMinutes: mins }); }
    /** Hộp gửi: việc đã xảy ra ở kiosk được ghi xuống trước rồi mới gửi. Mất mạng thì gửi bù, mỗi việc có mã riêng nên không bị tính hai lần. */
    event(type, visitId, data, extra) { this.post('/events', { events: [Object.assign({ eventId: uuid(), type, occurredAt: new Date(this.S.clock).toISOString(), visitId: visitId || null, data: data || {} }, extra)] }); }
    post(path, body, orderId) { this.S.outbox.push({ path, body, orderId: orderId || null }); this.k.pending = this.S.outbox.length; this.save(); this.flushOut(); }
    flushOut() {
      if (this.flushing) return this.flushing;
      if (!this.S.outbox.length) return Promise.resolve();
      const run = async () => {
        while (this.S.outbox.length) {
          const e = this.S.outbox[0];
          try { await this.api('POST', e.path, e.body); } catch (err) {
            if (!err.status || err.status === 401) return;             // Chưa tới được máy chủ: giữ lại, lần sau gửi tiếp
            if (err.code === 'ALREADY_PAID' && e.orderId) this.revive(e);
          }
          this.S.outbox.shift(); this.k.pending = this.S.outbox.length; this.save();
        }
      };
      this.flushing = run().finally(() => { this.flushing = null; });
      return this.flushing;
    }
    save() { if (this.onSave) this.onSave(); }
    // Sổ đồng bộ mô phỏng của bản thử không dùng ở đây
    send() {} deliver() {} flush() {} receive() {} tell() {} missed() {} watch() {}
    alert() {}

    // ---------- Cấu hình ----------
    async loadConfig() {
      const c = await this.api('GET', '/config'), old = this.cfgNow;
      try { this.applyConfig(c); this.cfgError = ''; } catch (e) {                                      // Cấu hình mới không dùng được: quay lại bản cũ và báo về
        this.cfgError = ('Kiosk không dùng được cấu hình mới: ' + (e && e.message || e)).slice(0, 300);
        if (!old) throw e;
        this.cfgNow = null; this.applyConfig(old); return old;
      }
      if (this.shared) await this.watchBoard().catch(() => {}); return c; }
    applyConfig(c) {
      const S = this.S, first = !this.cfgNow, changed = !first && this.cfgNow.configVersion !== c.configVersion; this.cfgNow = c;
      const shared = !!c.station && c.station.mode === 'shared'; S.model = shared ? 2 : 1;
      S.station = { code: c.bay ? c.bay.code : '', name: c.location.name || 'Trạm rửa xe', hotline: c.location.hotline || '' };
      const flow = (p) => c.workflows.find((w) => w.code === p.workflowCode) || c.workflows.find((w) => w.isDefault) || null, self = c.washModel === 'SELF_WASH';
      S.config = {
        version: 1, at: S.clock, welcome: (c.screen && c.screen.welcome) || 'Mời quý khách chạy xe vào', methods: {},
        services: c.packages.filter((p) => GROUP_OF[p.vehicleType] && p.price > 0).map((p) => {
          const w = flow(p), known = p.durationSeconds || (w && w.totalSeconds) || 0, sec = known || 600, steps = p.steps.length ? p.steps : w ? w.stages.map((s) => s.stageName) : [];
          return { code: p.id, group: GROUP_OF[p.vehicleType], name: p.name, prices: Object.fromEntries((p.vehiclePrices || []).map((x) => [x.vehicleTypeCode, x.price])), mode: self ? 'self' : 'auto', price: p.price, promo: 0, min: Math.max(1, Math.round(sec / 60)), sec, timed: known > 0, desc: p.description || '', cond: '', steps: steps.length ? steps : ['Đang rửa'], stepSec: !p.steps.length && w && w.stages.every((x) => x.targetSeconds > 0) ? w.stages.map((x) => x.targetSeconds) : null };
        }).sort((a, b) => a.price - b.price),
      };
      Object.keys(Core.METHODS).forEach((m) => { delete Core.METHODS[m]; });
      c.payment.methods.forEach((w) => { const m = METHOD_OF[w]; if (m) { Core.METHODS[m] = LABELS[m]; S.config.methods[m] = true; } });
      S.configs = { 1: S.config }; S.types = c.vehicleTypes || []; S.notice = (c.screen && c.screen.notice) || ''; S.idleMs = ((c.screen && c.screen.idleSeconds) || 90) * 1000; S.ownerInfo = c.ownerInfo; S.groups = [...new Set(S.config.services.map((s) => s.group))];
      this.k.lane = shared ? c.station.laneCode || '' : c.bay ? c.bay.code : ''; this.k.cam = ('Camera ' + this.k.lane).trim(); this.k.name = shared ? 'Kiosk ' + (this.k.lane || c.device.id) : c.bay ? c.bay.name : 'Kiosk';
      if (shared) {                                                                                 // Danh sách khoang chỉ để hiện cho khách; khoang nào nhận xe nào do Washconnect quyết định
        S.machines = c.station.bays.map((b) => ({ code: b.code, name: b.name, services: S.config.services.filter((s) => b.vehicleTypes.includes(TYPE_OF[s.group])).map((s) => s.code), status: 'idle', orderId: null, left: 0, done: 0, error: '' }));
        if (!S.machines.length) S.machines = [{ code: '', name: 'Khoang rửa', services: [], status: 'idle', orderId: null, left: 0, done: 0, error: '' }];
      } else {
        if (S.machines.length !== 1 || S.machines[0].code !== 'M01') S.machines = [{ code: 'M01', name: '', services: [], status: 'idle', orderId: null, left: 0, done: 0, error: '' }];
        this.m.name = c.bay ? c.bay.name : 'Khoang rửa'; this.m.services = S.config.services.map((s) => s.code);
      }
      this.k.paused = !c.saleEnabled; this.k.why = c.saleEnabled ? '' : REASONS[c.saleDisabledReason] || 'Trạm chưa mở bán.';
      if (changed) this.event('kiosk.config_applied', null, { configVersion: c.configVersion });
    }
    methods(k) { return k.net ? Object.keys(Core.METHODS) : []; }

    // ---------- Camera và hồ sơ xe ----------
    /** Lần đọc mới nhất chưa phục vụ. tap = khách chạm bắt đầu nên nhận cả lần đọc cũ hơn hoặc đã hiện trước đó. */
    async watchCamera(tap) {
      const k = this.k; if (k.step !== 'welcome' && !this.unread() || k.paused || this.closed) return false;
      const { detection: d } = await this.api('GET', '/anpr/latest?maxAgeSeconds=' + (tap ? 300 : 180));
      const empty = this.unread(); if (!d || k.step !== 'welcome' && !empty || (!tap && this.S.handled.includes(d.eventId))) return false;
      if (empty) { this.endSession(empty, 'Camera vừa đọc được biển số'); k.sid = null; k.step = 'welcome'; }
      this.S.handled = this.S.handled.filter((x) => x !== d.eventId).concat(d.eventId).slice(-50);
      const cl = d.classification, kindOf = cl && GROUP_OF[cl.vehicleClass];                         // Máy phân loại chưa chắc thì chỉ gợi ý, khách là người chọn
      const cat = cl ? cl.needsConfirmation ? null : kindOf : GROUP_OF[String(d.vehicleCategory || '').toLowerCase()], one = this.S.groups.length === 1 ? this.S.groups[0] : null, g = cat || one;
      this.arrive(k.code, { plate: d.plateNumber, conf: Math.round(d.confidence), group: g || kindOf || '4W', sure: !!g });
      const s = this.session(k.sid); if (s) { if (cl && !cl.needsConfirmation) s.type = cl.vehicleTypeCode; s.eventId = d.eventId; s.doubt = d.needsConfirmation; if (this.S.ownerInfo === 'off') s.skipped = true; this.learn(s, d); }
      return true;
    }
    /** Khách đã chạm bắt đầu mà camera chưa đọc kịp và khách cũng chưa gõ gì: vẫn nhận lần đọc tới sau. */
    unread() { const k = this.k, s = this.session(k.sid); return s && !s.plate && (k.step === 'detecting' || k.step === 'typePlate' && !k.buf) ? s : null; }
    /** Không còn khoang nào chạy được thì không mời khách vào. */
    get closed() { return this.S.machines.every((m) => m.status === 'error' || m.status === 'paused'); }
    startManual(code) { super.startManual(code); if (this.k.step === 'detecting') this.k.wait = READ_MS; }
    async come() {
      const k = this.k; if (k.step !== 'welcome' || k.paused || this.closed || this.coming) return;
      this.coming = true; try { if (!await this.watchCamera(true)) this.startManual(k.code); } catch (e) { this.startManual(k.code); } finally { this.coming = false; }
      const s = this.session(k.sid); if (s && this.S.ownerInfo === 'off') s.skipped = true;
    }
    /** Ghi điều Washconnect biết về biển số vào lượt đang mở. Tên và số điện thoại nhận về đã được che sẵn. */
    learn(s, r) {
      const v = this.remember(s.plate), g = r.vehicle && GROUP_OF[String(r.vehicle.vehicleType || '').toLowerCase()];
      v.known = !!r.vehicle; v.group = g || null; if (!s.type && r.vehicle && r.vehicle.vehicleTypeCode) s.type = r.vehicle.vehicleTypeCode; v.last = r.lastWash ? { code: r.lastWash.packageId, at: Date.parse(r.lastWash.at) } : null; v.owner = null;
      if (r.customer) {
        const c = { id: 'WC' + r.customer.id, name: r.customer.displayName, phone: r.customer.phoneMasked || '', app: !!r.customer.hasApp, tier: r.customer.tier || '', points: 0, wallet: 0, vouchers: [], pack: null, remote: true };
        this.S.customers = this.S.customers.filter((x) => x.id !== c.id).concat(c); v.owner = c.id;
      }
      s.looked = s.plate;
    }
    lookup(plate) { return this.api('GET', '/vehicles/lookup?plate=' + encodeURIComponent(plate)); }
    // ---------- Loại xe chi tiết: cùng là ô tô nhưng giá từng loại có thể khác nhau ----------
    typesOf(g) { return (this.S.types || []).filter((t) => GROUP_OF[t.vehicleClass] === g); }
    /** Loại đã biết và đúng nhóm xe. Trạm chỉ bán cho một loại trong nhóm thì không phải hỏi. */
    typeOf(s, g) { const all = this.typesOf(g || s.group), t = all.find((x) => x.code === s.type); return t || (all.length === 1 ? all[0] : null); }
    /** Chỉ hỏi khi câu trả lời làm đổi gói hoặc giá. */
    mustAsk(s, g) {
      if (!g || this.typeOf(s, g)) return false; const all = this.typesOf(g);
      return all.length > 1 && this.S.config.services.some((x) => { const p = Object.values(x.prices || {}); return x.group === g && p.length && (p.length < all.length || p.some((v) => v !== p[0])); });
    }
    setKind(code, g) { const s = this.session(this.kiosk(code).sid); if (s && s.group !== g && !this.typesOf(g).some((t) => t.code === s.type)) s.type = null; super.setKind(code, g); }
    setType(code, type) { const k = this.kiosk(code), s = this.session(k.sid), t = this.S.types.find((x) => x.code === type); if (!t || !s) return; s.type = t.code; s.group = GROUP_OF[t.vehicleClass]; k.idle = 0; k.err = ''; }
    confirmPlate(code) {
      const k = this.kiosk(code), s = this.session(k.sid), g = s.group || (s.sure ? s.guess : null);
      if (this.mustAsk(s, g)) { s.group = g; if (k.step !== 'plate') this.go(k, 'plate'); else this.fail(k, 'Mời quý khách chọn đúng loại xe.'); return; }
      const t = this.typeOf(s, g); s.type = t ? t.code : null; super.confirmPlate(code);
    }
    offers(k) {
      const s = this.session(k.sid);
      return super.offers(k).flatMap((x) => { const p = x.s.prices || {}; if (!s || !s.type || !Object.keys(p).length) return [x]; return p[s.type] === undefined ? [] : [Object.assign({}, x, { price: p[s.type], s: Object.assign({}, x.s, { price: p[s.type] }) })]; });
    }
    identify(k, s) {
      if (s.looked === s.plate) { const v = this.vehicle(s.plate), g = v && v.group || s.group || (s.sure ? s.guess : null); super.identify(k, s); if (k.step === 'found' && this.mustAsk(s, g)) { s.group = g; this.go(k, 'plate'); } return; }
      if (s.looking === s.plate) return; s.looking = s.plate;                                       // Biển số gõ tay: hỏi Washconnect trước rồi mới đi tiếp
      this.go(k, 'detecting', 0);
      this.lookup(s.plate).then((r) => { if (s.looking === s.plate) this.learn(s, r); }, () => { s.looked = s.plate; }).then(() => {
        s.looking = null; const one = this.S.groups.length === 1 && this.S.groups[0]; if (one && !s.sure) { s.guess = one; s.sure = true; }
        if (k.sid === s.id && k.step === 'detecting') super.identify(k, s); this.save();
      });
    }
    /** Khách đang đăng ký trong App: hỏi lại theo biển số, có hồ sơ là đi tiếp. */
    async watchJoin() {
      const k = this.k, s = this.session(k.sid); if (k.step !== 'join' || !s) return;
      const r = await this.lookup(s.plate); if (k.step !== 'join' || k.sid !== s.id || !r.customer) return;
      this.learn(s, r); this.join(k, s, this.owner(s.plate));
    }
    /** Khách điền phiếu: giữ lại tên và số điện thoại, Washconnect tạo hồ sơ cùng lúc với đơn. */
    register(code) {
      const k = this.kiosk(code), s = this.session(k.sid), f = this.form(k), name = f.name.trim().replace(/\s+/g, ' ');
      if (k.step !== 'join') return;
      if (name.length < 2) { f.at = 'name'; return this.fail(k, 'Mời quý khách nhập họ tên.'); }
      if (!/^0\d{9}$/.test(f.phone)) { f.at = 'phone'; return this.fail(k, 'Số điện thoại gồm 10 số, bắt đầu bằng 0.'); }
      s.owner = { name, phone: f.phone, consent: true };
      const c = this.newCustomer(f.phone, false, name); c.remote = true; this.join(k, s, c); k.ok = 'Đã nhận thông tin. Lần sau xe vào trạm, hệ thống tự nhận ra quý khách.';
    }

    // ---------- Đơn và tiền ----------
    choose(code, method) {
      const k = this.kiosk(code), o = this.orderOf(k.sid); if (k.busy || !o || !['DRAFT', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(o.status)) return;
      if (!this.methods(k).includes(method)) return this.fail(k, OFFLINE);
      return this.buy(k, this.session(k.sid), o, method);
    }
    /** Mã giảm giá trả hết tiền: Washconnect chốt đơn ngay, không có bước trả tiền. */
    toPay(code) { const k = this.kiosk(code), o = this.orderOf(k.sid); if (k.busy || !o || o.total !== 0 || !o.deal || o.status !== 'DRAFT') return; return this.settle(k, this.session(k.sid), o); }
    async settle(k, s, o) {
      k.busy = true; this.save();
      try {
        await this.flushOut(); const v = await this.open(s, o); o.visit = v.id; o.code = v.code; o.track = v.trackId || '';
        if (k.sid !== s.id || o.status === 'CANCELLED') return this.cancelVisit(o, 'customer_cancelled');
        this.move(o, 'PENDING_PAYMENT'); k.busy = false; await this.watchPayment(true);
      } catch (e) { if (k.sid === s.id) this.afterRefusal(k, o, e); } finally { if (k.sid === s.id || !k.sid) k.busy = false; this.save(); }
    }

    // ---------- Khuyến mãi và mã giảm giá: Washconnect tính, kiosk chỉ hiện ----------
    toOrder(code) { super.toOrder(code); const k = this.kiosk(code), o = this.orderOf(k.sid); if (k.step === 'order' && o && o.status === 'DRAFT' && !o.quoted) return this.quote(k, o).catch(() => {}); }
    async quote(k, o, voucherCode) {
      const s = this.session(o.sid), r = await this.api('POST', '/quotes', { packageId: o.service.code, vehicleType: TYPE_OF[o.group], ...(s.type ? { vehicleTypeCode: s.type } : {}), plateNumber: s.plate || null, voucherCode: voucherCode || null });
      if (o.status !== 'DRAFT' || o.visit) return; o.quoted = true; o.list = r.subtotal; o.price = o.total = r.total; o.deal = r.promotion; this.save();
    }
    askVoucher(code) { const k = this.kiosk(code), o = this.orderOf(k.sid); if (k.busy || !o || o.visit) return this.fail(k, 'Đơn đã chờ trả tiền. Mời quý khách bấm Chọn gói khác nếu muốn dùng mã.'); this.go(k, 'voucher'); k.buf = ''; }
    async useVoucher(code) {
      const k = this.kiosk(code), o = this.orderOf(k.sid), typed = k.buf; if (k.checking || typed.length < 4 || !o) return; k.checking = true;
      try { await this.quote(k, o, typed); if (k.step === 'voucher') { k.buf = ''; this.go(k, 'order'); k.ok = 'Đã áp dụng mã giảm giá.'; } } catch (e) { if (k.step === 'voucher') this.fail(k, e.message); } finally { k.checking = false; }
    }
    async noVoucher(code) { const k = this.kiosk(code), o = this.orderOf(k.sid); if (k.busy || !o || o.visit) return; try { await this.quote(k, o); } catch (e) { this.fail(k, e.message); } }
    /** Máy chủ không nhận đơn: đưa khách về đúng màn hình để sửa. */
    afterRefusal(k, o, e) {
      if (!DEAL_ERRORS.includes(e.code)) { this.back2(k, 'order', e.message); return; }
      o.deal = null; o.price = o.total = o.list; o.status = 'DRAFT'; this.back2(k, 'order', e.message); return this.quote(k, o).catch(() => {});
    }
    async buy(k, s, o, method) {
      const here = () => k.sid === s.id && o.status !== 'CANCELLED';
      k.busy = true; this.go(k, 'pay'); this.save();
      try {
        await this.flushOut();                                                                      // Lệnh hủy lượt trước phải tới máy chủ trước, nếu không khoang vẫn bị coi là bận
        if (!o.visit) { const v = await this.open(s, o); o.visit = v.id; o.code = v.code; o.track = v.trackId || ''; this.save(); }
        if (!here()) return this.cancelVisit(o, 'customer_cancelled');
        const p = await this.api('POST', `/visits/${o.visit}/payment-intents`, { method: WIRE_OF[method] }, uuid());
        if (!here()) return;
        k.busy = false; super.choose(k.code, method);
        const cur = this.current(o), auto = method !== 'QR' || this.cfgNow.payment.autoConfirm;
        cur.qr = p.qrString || p.deeplink || ''; cur.manual = !auto; cur.bank = p.accountNumber ? [p.bankName, p.accountNumber, p.accountName].filter(Boolean).join(', ') : '';
        const left = Date.parse(p.expiresAt) - Date.now(), max = this.cfgNow.payment.qrExpiresSeconds * 1000; k.payMs = Math.max(30000, left > 0 && left < max * 3 ? left : max);
      } catch (e) {
        if (!here()) return; k.busy = false;
        if (e.code === 'NOT_AWAITING_PAYMENT') { await this.watchPayment(true).catch(() => {}); if (o.status !== 'PAID' && k.step === 'pay' && !this.current(o)) this.back2(k, 'order', 'Lượt này đã hết hạn thanh toán. Mời quý khách bấm Chọn gói khác để làm lại.'); return; }
        if (['PRICE_MISMATCH', 'PACKAGE_UNAVAILABLE', 'SALES_DISABLED', 'VEHICLE_TYPE_INVALID'].includes(e.code)) { await this.loadConfig().catch(() => {}); if (!here()) return; this.dropOrder(k, 'Gói hoặc giá vừa đổi'); k.sel = null; return this.back2(k, 'service', e.message); }
        if (['OWNER_REQUIRED', 'OWNER_INVALID'].includes(e.code)) { this.dropOrder(k, 'Thiếu thông tin khách'); return this.back2(k, 'join', e.message); }
        await this.afterRefusal(k, o, e);
      } finally { if (k.sid === s.id || !k.sid) k.busy = false; this.save(); }
    }
    back2(k, step, err) { this.go(k, step); k.err = err; }
    /** Tạo lượt rửa và đơn trên Washconnect. Cùng một mã gửi lại nhiều lần vẫn chỉ ra một đơn. */
    async open(s, o) {
      const body = () => ({
        packageId: o.service.code, expectedAmount: o.total, ...(!o.deal ? {} : o.deal.voucherCode ? { voucherCode: o.deal.voucherCode } : { promotionCode: o.deal.code }), vehicleType: TYPE_OF[o.group], ...(s.type ? { vehicleTypeCode: s.type } : {}), plateNumber: Core.plateText(s.plate).replace(/^(\d{2})-([A-Z]\d) /, '$1$2-'),
        plateSource: !s.eventId ? 'manual' : s.plate === s.readPlate ? 'anpr' : 'anpr_corrected', localSessionId: o.id,
        ...(s.eventId ? { anprEventId: s.eventId } : {}), ...(s.owner ? { owner: s.owner } : {}),
      });
      o.key = o.key || uuid(); this.save();
      try { return await this.api('POST', '/visits', body(), o.key); } catch (e) {
        if (e.status) o.key = null;
        if (!['ANPR_NOT_FOUND', 'ANPR_ALREADY_USED'].includes(e.code)) throw e;
        s.eventId = null; o.key = uuid(); return this.api('POST', '/visits', body(), o.key);       // Lần đọc này đã dùng cho lượt trước: ghi theo biển số
      }
    }
    dropOrder(k, why) { const o = this.orderOf(k.sid), was = o && o.status; super.dropOrder(k, why); if (o && o.status === 'CANCELLED' && was !== 'CANCELLED') this.cancelVisit(o, o.late ? 'payment_timeout' : 'customer_cancelled'); }
    failPayment(o, why) { o.late = why === 'Hết thời gian trả tiền'; super.failPayment(o, why); }
    cancelVisit(o, reason) { if (o.visit) { this.post(`/visits/${o.visit}/cancel`, { reason }, o.id); } }
    /** Khách vừa hủy thì tiền về: kiosk đang rảnh thì mở lại đúng lượt đó, có khách khác rồi thì ghi lại tiền cho khách trước. */
    revive(e) {
      const k = this.k, o = this.order(e.orderId), s = o && this.session(o.sid), id = +e.path.match(/\d+/)[0];
      if (this.shared) return;                                                                      // Lượt đã vào hàng chờ chung, bảng gọi số vẫn mời xe
      if (!s || k.step !== 'welcome') { this.event('wash.abandoned', id, { reason: 'paid_after_cancel' }); return; }
      s.status = 'OPEN'; s.orderId = o.id; o.status = 'PENDING_PAYMENT'; k.sid = s.id; const p = this.newPayment(o, 'QR'); this.confirmPayment(p.id, 'Washconnect');
    }
    async watchPayment(force) {
      const k = this.k, o = this.orderOf(k.sid); if (!o || !o.visit || !(force || k.step === 'pay' && this.current(o))) return;
      const r = await this.api('GET', `/visits/${o.visit}/payment`);
      if (r.paymentStatus !== 'paid' || !['PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(o.status)) return;
      if (o.status === 'PAYMENT_FAILED') this.move(o, 'PENDING_PAYMENT', 'Tiền đã về');
      const p = this.current(o) || this.newPayment(o, r.confirmedBy === 'promotion' ? 'VOUCHER' : METHOD_OF[r.paidMethod] || 'QR'); if (METHOD_OF[r.paidMethod]) p.method = METHOD_OF[r.paidMethod];
      this.confirmPayment(p.id, 'Washconnect'); this.save(); if (this.shared) { o.ticket = ''; await this.watchQueue(true); }
    }

    // ---------- Hàng chờ chung (Mô hình 2) ----------
    dispatch() { if (!this.shared) super.dispatch(); }
    stuck(o) { return this.shared ? false : super.stuck(o); }
    position(o) { return this.shared ? o.position || 1 : super.position(o); }
    eta(code, before) { const o = this.shared && before && this.order(before); return o ? o.eta || 0 : this.shared ? this.sharedWait(code) : super.eta(code, before); }
    /** Thời gian chờ trước khi mua, tính trên hàng chờ thật của trạm: khoang hợp gói còn trống và không ai chờ thì vào ngay. */
    sharedWait(code) {
      const b = this.board, own = this.machinesFor(code).filter((m) => m.status !== 'paused'); if (!b || !own.length) return 0;
      const sec = (e) => { const s = this.S.config.services.find((x) => x.code === e.packageId); return s ? s.sec : 600; }, codes = own.map((m) => m.code);
      const wait = b.entries.filter((e) => e.state === 'waiting' && this.S.config.services.some((s) => TYPE_OF[s.group] === e.vehicleType && own.some((m) => m.services.includes(s.code))));
      if (!wait.length && own.some((m) => !m.taken)) return 0;
      const left = b.entries.filter((e) => codes.includes(e.bayCode)).reduce((n, e) => n + Math.max(60, sec(e) - (e.startedAt ? (this.S.clock - Date.parse(e.startedAt)) / 1000 : 0)), 0);
      return Math.max(1, Math.ceil((left + wait.reduce((n, e) => n + sec(e), 0)) / own.length / 60));
    }
    /** Chưa biết hàng chờ lúc này (vừa mở trang, vừa mất mạng) thì không hứa với khách là vào rửa ngay. */
    get unsure() { return this.shared && Date.now() - (this.boardAt || 0) > 15000; }
    /** Khoang trống, đang rửa, tạm ngưng và số xe chờ của cả trạm, để màn hình chào và màn hình chọn gói nói đúng tình hình. */
    async watchBoard() {
      if (!this.shared || !['welcome', 'found', 'plate', 'join', 'service'].includes(this.k.step)) return;
      const b = await this.api('GET', '/queue'); this.board = b; this.boardAt = Date.now(); this.S.waiting = b.entries.filter((e) => e.state === 'waiting').length;
      b.bays.forEach((x) => { const m = this.machine(x.code); if (m) { m.status = x.status === 'stopped' ? 'paused' : 'idle'; m.taken = x.status !== 'free'; } });   // Lượt rửa ở khoang do máy của khoang giữ, kiosk chỉ cần biết khoang có xe hay không
    }
    /** Số thứ tự, vị trí chờ và khoang được mời đều lấy từ Washconnect nên mọi kiosk và bảng gọi số luôn khớp nhau. */
    async watchQueue(now) {
      const k = this.k, o = this.orderOf(k.sid); if (!this.shared || !o || !o.visit || !(now || k.step === 'follow') || !['QUEUED', 'ASSIGNED', 'MANUAL_REVIEW'].includes(o.status)) return;
      const v = await this.api('GET', '/visits/' + o.visit), q = v.queue; if (k.sid !== o.sid) return;
      if (q) {
        o.ticket = q.ticket; o.position = q.position; o.eta = q.etaMinutes;
        if (q.state === 'called' && this.machine(q.bayCode)) { o.machine = q.bayCode; o.status = 'ASSIGNED'; } else if (q.state === 'waiting') o.status = 'QUEUED'; else if (q.state === 'held') o.status = 'MANUAL_REVIEW';
      }
      if (v.status !== 'waiting') { this.endSession(this.session(o.sid), 'Washconnect đang theo dõi lượt rửa'); this.home(k); }
      this.save();
    }

    // ---------- Rửa xe ----------
    start(code) { const o = this.order(this.m.orderId), ok = super.start(code); if (ok && !this.quiet) { const w = this.wash(o.id); w.total = w.left = (o.service.sec || o.service.min * 60) * 1000; this.event('wash.started', o.visit, { source: 'kiosk_web', plannedSeconds: w.total / 1000 }); } return ok; }
    finish(code, by) {
      const m = this.m, o = m.status === 'washing' && this.order(m.orderId); super.finish(code, by); if (!o) return;
      o.points = 0; o.exitIn = DONE_MS; if (!this.quiet) this.event('wash.completed', o.visit, { source: 'kiosk_web', endedBy: by === 'Khách' ? 'customer' : 'timer' });
    }
    breakMachine(code) { const o = this.order(this.m.orderId), was = o && o.status; super.breakMachine(code); if (was === 'IN_PROGRESS') this.event('wash.faulted', o.visit, { source: 'kiosk_web' }, { errorCode: 'KIOSK_REPORTED' }); else this.event('machine.error', null, { source: 'kiosk_web' }); }
    fixMachine(code) { super.fixMachine(code); this.event('machine.recovered', null, { source: 'kiosk_web' }); const o = this.orderOf(this.k.sid); if (o && o.status === 'DEVICE_ERROR') { this.endSession(this.session(o.sid), 'Máy lỗi, đã ghi lại tiền'); this.home(this.k); } }
    /** Washconnect là nơi quyết định: nhân viên đóng lượt ở đó thì kiosk theo. */
    async watchVisit() {
      if (this.shared) return this.watchQueue();
      const k = this.k, o = this.orderOf(k.sid); if (k.step !== 'follow' || !o || !o.visit || this.S.outbox.length || !['QUEUED', 'ASSIGNED', 'IN_PROGRESS'].includes(o.status)) return;
      const v = await this.api('GET', '/visits/' + o.visit); if (k.sid !== o.sid || this.S.outbox.length) return;
      this.quiet = true;
      try {
        if (v.status === 'washing' && o.status === 'ASSIGNED') this.start(this.m.code);
        else if (['exited', 'cancelled'].includes(v.status)) {
          if (v.outcome === 'completed' && o.status === 'IN_PROGRESS') this.finish(this.m.code, 'Washconnect');
          else { this.S.queue = []; if (this.m.status !== 'error') this.m.status = 'idle'; this.m.orderId = null; this.endSession(this.session(o.sid), 'Washconnect đã đóng lượt'); this.home(k); }
        }
      } finally { this.quiet = false; }
      this.save();
    }

    // ---------- Kiosk ----------
    help(code) { const k = this.kiosk(code), o = this.orderOf(k.sid); if (k.help) return; k.help = true; k.helpAt = this.S.clock; this.event('kiosk.help_requested', o && o.visit, { step: k.step }, { severity: 'warning' }); }
    /** Trạm nhiều khoang: đủ lâu để khách chụp số thứ tự hoặc quét mã theo dõi rồi mới về màn hình đầu. */
    go(k, step, wait) { super.go(k, step, step === 'follow' && wait ? TICKET_MS : wait); if (step === 'service' && this.shared && this.cfgNow) this.watchBoard().catch(() => {}); }
    home(k) { super.home(k); k.payMs = 0; k.busy = false; k.joinMs = 0; this.forget(); this.save(); }
    /** Khách đi rồi thì xóa tên, số điện thoại và lượt cũ khỏi máy. Washconnect đã giữ bản chính. */
    forget() {
      const S = this.S, keep = new Set(S.outbox.map((e) => e.orderId).filter(Boolean)); if (this.m.orderId) keep.add(this.m.orderId);
      S.orders = S.orders.filter((o) => keep.has(o.id)); const sids = new Set(S.orders.map((o) => o.sid));
      S.sessions = S.sessions.filter((s) => sids.has(s.id)); S.sessions.forEach((s) => { delete s.owner; s.customerId = null; }); S.orders.forEach((o) => { o.customerId = null; });
      S.payments = S.payments.filter((p) => keep.has(p.orderId)); S.washes = S.washes.filter((w) => keep.has(w.orderId));
      S.customers = []; S.vehicles = []; S.reads = []; S.audit = []; S.alerts = []; S.sync = []; S.queue = S.queue.filter((id) => keep.has(id));
    }
    tick(dt) {
      super.tick(dt); const k = this.k;
      this.S.orders.forEach((o) => { if (o.status === 'COMPLETED') { o.exitIn -= dt; if (o.exitIn <= 0) this.exit(o.plate); } });
      if (k.help && this.S.clock - (k.helpAt || 0) > 120000) k.help = false;
    }
    tickKiosk(k, dt) {
      if (k.step === 'join') { k.joinMs = (k.joinMs || 0) + dt; if (k.joinMs < JOIN_MS) k.idle = 0; }    // Đủ thời gian để khách đăng ký trên điện thoại
      if (k.busy) k.idle = 0;
      super.tickKiosk(k, dt);
    }

    // ---------- Báo về Washconnect ----------
    async heartbeat() {
      const m = this.m, o = this.orderOf(this.k.sid), state = this.shared ? 'ready' : m.status === 'error' ? 'error' : m.status === 'washing' ? 'washing' : m.status === 'called' ? 'positioning' : 'ready';
      const r = await this.api('POST', '/heartbeat', { status: state === 'error' ? 'error' : state === 'ready' ? 'online' : 'busy', machineState: state, currentVisitId: (o && o.visit) || null, softwareVersion: LiveStation.VERSION, outboxPending: this.S.outbox.length, appliedConfigVersion: this.cfgNow ? this.cfgNow.configVersion : undefined, configError: this.cfgError || null });
      this.beatAt = this.S.clock; if (r.pendingCommands) await this.commands();
      if (!this.cfgNow || (r.configVersion !== this.cfgNow.configVersion && this.k.step === 'welcome')) await this.loadConfig();   // Khách đang giao dịch hoặc xe đang rửa thì giữ cấu hình cũ tới khi xong
      return r;
    }
    async commands() {
      const { commands } = await this.api('GET', '/commands'), ack = (c, status, message) => this.api('POST', `/commands/${c.id}/ack`, { status, message });
      for (const c of commands) {
        if (['pause_sales', 'resume_sales', 'reload_config'].includes(c.type)) { await this.loadConfig(); await ack(c, 'verified', 'Kiosk đã áp dụng.'); }
        else if (c.type === 'restart_app') { if (this.k.step !== 'welcome') await ack(c, 'failed', 'Kiosk đang phục vụ khách, chưa khởi động lại.'); else { await ack(c, 'verified', 'Kiosk đang tải lại.'); if (this.onRestart) this.onRestart(); } }
        else await ack(c, 'rejected', 'Kiosk trên trình duyệt không điều khiển máy rửa.');
      }
    }
    /** Mở lại trang giữa chừng: tiếp tục đúng lượt đang dở, trừ đi thời gian trang bị tắt. */
    resume(gone) {
      const k = this.k, w = this.S.washes.find((x) => x.status === 'RUNNING'); if (w) w.left = Math.max(1000, w.left - gone);
      this.S.sessions.forEach((s) => { s.looking = null; if (s.looked !== s.plate) s.looked = null; });
      if (k.busy) { k.busy = false; if (k.step === 'pay') this.go(k, 'order'); }
      if (k.step === 'detecting' && !k.wait) k.wait = 500;
      k.err = '';
    }
  }
  LiveStation.VERSION = 'kiosk-web 1.6.0';
  LiveStation.blank = blank;
  if (typeof module !== 'undefined' && module.exports) module.exports = LiveStation; else root.LiveStation = LiveStation;
})(typeof window !== 'undefined' ? window : globalThis);
