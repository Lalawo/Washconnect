/* Sơ đồ khoang rửa nhìn từ trên xuống, vẽ như biển chỉ dẫn: xe đang đứng ở đâu, đi tiếp hướng nào, máy có chạy không. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const D = '#0f3336', both = (s) => `${s}<g transform="scale(1 -1)">${s}</g>`;

  // ---------- Xe nhìn từ trên, đầu xe quay sang phải, tâm ở gốc tọa độ ----------
  const CAR = `<path d="M-84-24Q-84-38-68-39H44Q78-38 85-20 88 0 85 20 78 38 44 39H-68Q-84 38-84 24z"/>${both('<path d="M16-46h12l-4 8H12z"/>')}
    <g fill="${D}"><path d="M20-31L43-26Q50 0 43 26L20 31Q27 0 20-31z"/><path d="M-50-29L-66-25Q-70 0-66 25L-50 29Q-54 0-50-29z"/>${both('<path d="M-44-34H12L6-30H-40z"/>')}</g>`;
  const TRUCK = `<rect x="-98" y="-44" width="134" height="88" rx="3"/><path d="M42-40H72Q90-38 92-22V22Q90 38 72 40H42z"/>${both('<path d="M62-50h10l-2 9H58z"/>')}<g fill="${D}"><path d="M66-32L78-28Q83 0 78 28L66 32Q71 0 66-32z"/><path d="M-76-36h3V36h-3zM-50-36h3V36h-3zM-24-36h3V36h-3zM2-36h3V36H2z"/></g>`;

  // ---------- Hình xe nhìn ngang, một màu, dùng ở bảng giá và chỗ chọn loại xe ----------
  const SIDE = {
    '4W': '<path fill-rule="evenodd" d="M3 27V20q0-3 3-3.700l10-2 9.500-7.500Q28 5 31 5H44q3.500 0 6 2.200L58 14.500l7.500 1.500Q69 17 69 20.500V27H63.300a7.300 7.300 0 0 0-14.600 0H24.300a7.300 7.300 0 0 0-14.600 0zM22 14.500H35.500V8.500H31.500q-1.500 0-2.700 1zM39 14.500H53.500L48.200 9.700Q46.800 8.500 45 8.500H39z"/><circle cx="17" cy="27.500" r="5"/><circle cx="56" cy="27.500" r="5"/>',
    '2W': '<path fill-rule="evenodd" d="M13 20.500a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 4.200a2.800 2.800 0 1 1 0 5.600 2.800 2.800 0 0 1 0-5.600zM59 20.500a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 4.200a2.800 2.800 0 1 1 0 5.600 2.800 2.800 0 0 1 0-5.600z"/><path d="M4 17.500Q9 13 17 13.500L20 10H37.500l1.500 4-3.500 8.500H43L49.500 7.500H45V4h9.500l1 3.500-1 2.500 5.500 8.500Q51 19 49.500 27.500 49 30.500 46 30.500H23Q22.500 18.500 13 18.500 8 18.500 5 21z"/>',
    '10W': '<path fill-rule="evenodd" d="M2 4H44V27H29.300a6.500 6.500 0 0 0-12.600 0H2zM47 10H59q2 0 3 1.800l5.500 8.700q.5 1 .5 2V27H64.300a6.500 6.500 0 0 0-12.600 0H47zM51 13.500V19H62L58.500 13.500z"/><circle cx="23" cy="28.500" r="4.500"/><circle cx="58" cy="28.500" r="4.500"/>',
  };

  /** Xe máy nhìn từ trên rất khó nhận ra nên vẽ nhìn ngang, như vạch sơn trên làn đường. */
  const TOP = { '2W': `<g transform="scale(2.05) translate(-36 -19)">${SIDE['2W']}</g>`, '4W': CAR, '10W': TRUCK }, kind = (g) => SIDE[g] ? g : '4W';
  const arrow = (x, y, k) => `<path class="${k || ''}" d="M${x} ${y - 8}h34v-16l30 24-30 24v-16h-34z"/>`;
  const W = '#fff', DIM = '#7f9a9b', YEL = '#ffc400';
  /**
   * o: group loại xe (bỏ trống là chưa có xe), mode auto|self, name tên khoang hoặc tên trạm,
   * state: empty mời vào, wait có xe đang rửa, scan đang đọc, ok đã đọc, ready đứng trong khoang, wash đang rửa, done xong, stop khoang dừng; water có phun nước.
   */
  function draw(o) {
    const st = o.state, g = o.group && kind(o.group), run = st === 'wash' && !o.still, self = o.mode === 'self', at = ['scan', 'ok', 'wait'].includes(st) ? 104 : st === 'done' ? 516 : 310;
    const car = (x, fill, cls) => `<g class="${cls || ''}"><g transform="translate(${x} 130)" fill="${fill}">${TOP[g || '4W']}</g></g>`;
    const gate = (x, on) => `<path d="M${x - 7} 44h14v172h-14z" fill="${on ? YEL : DIM}"/>`;
    return `<rect width="620" height="260" fill="${D}"/>
      <path d="M0 52H196M424 52H620M0 208H196M424 208H620" stroke="${DIM}" stroke-width="3" stroke-dasharray="22 14" fill="none"/>
      <path d="M200 44h220M200 216h220" stroke="${W}" stroke-width="7" fill="none"/><path d="M198 60v140" stroke="${['scan', 'wait', 'wash', 'stop'].includes(st) ? '#ff5a4d' : W}" stroke-width="7"/>
      <text x="310" y="31" text-anchor="middle" font-family="'Bien so',BVP,sans-serif" font-weight="700" font-size="${Math.min(26, 560 / String(o.name || '-').length)}" fill="${W}">${esc(o.name || '')}</text>
      ${st === 'empty' ? `<g fill="${YEL}">${arrow(62, 130, 'ca')}${arrow(278, 130, 'ca')}</g>` : ''}${st === 'done' ? `<g fill="${YEL}">${arrow(278, 130, 'ca')}</g>` : ''}
      ${st === 'wait' ? car(310, DIM) : ''}${g ? car(at, W, st === 'scan' ? 'ci' : '') : ''}
      ${['scan', 'ok'].includes(st) ? `<path d="M192 130L${190} 96v68z" fill="${st === 'ok' ? '#4bd07f' : YEL}" class="${st === 'scan' ? 'blink' : ''}"/>` : ''}
      ${self || st === 'scan' || st === 'ok' ? '' : run || st === 'wait' ? `<g class="cg">${gate(310, true)}${o.water === false ? '' : `<path d="M288 66v18M288 100v18M288 142v18M288 176v18M332 66v18M332 100v18M332 142v18M332 176v18" stroke="#9fe3ee" stroke-width="5"/>`}</g>` : gate(214, false)}
      ${self && run ? '<path d="M330 214V196l-10-14" stroke="#ffc400" stroke-width="7" fill="none"/><path class="blink" d="M314 172l-10-12M326 170v-14M302 182l-15-4" stroke="#9fe3ee" stroke-width="5"/>' : ''}`;
  }
  const label = (o) => `Sơ đồ khoang rửa${o.group ? ', ' + ({ '2W': 'xe máy', '10W': 'xe tải' }[o.group] || 'ô tô') : ''}`;
  window.Scene = {
    svg: (o) => `<svg class="canh" viewBox="0 0 620 260" role="img" aria-label="${esc(label(o))}">${draw(o)}</svg>`,
    icon: (g) => `<svg class="veh" viewBox="0 0 72 36" fill="currentColor" aria-hidden="true">${SIDE[kind(g)]}</svg>`,
  };
})();
