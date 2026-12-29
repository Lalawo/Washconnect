/* Cảnh khoang rửa: một hình vẽ duy nhất đi theo khách từ lúc xe vào đến khi xe ra, luôn đúng loại xe và đúng biển số. */
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const X = 310, mirror = (s) => `${s}<g transform="matrix(-1 0 0 1 ${X * 2} 0)">${s}</g>`;
  const wheel = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="#0b1719"/><path d="M${x + 7} ${y + h - 24}v18M${x + w / 2} ${y + h - 24}v18M${x + w - 7} ${y + h - 24}v18" stroke="#24383b" stroke-width="3"/>`;

  // ---------- Xe nhìn từ phía trước (xe máy nhìn từ phía sau, nơi gắn biển số) ----------
  const CAR = `<ellipse cx="${X}" cy="392" rx="176" ry="12" fill="#04191b" opacity=".45"/>${mirror(wheel(180, 340, 46, 52))}
    <path d="M206 240l32-74q6-14 22-15 50-4 100 0 16 1 22 15l32 74z" fill="#eef4f4"/><path d="M222 236l27-62q4-9 14-10 47-4 94 0 10 1 14 10l27 62z" fill="#123236"/><path d="M262 166l-30 70h46l30-72q-24 0-46 2z" fill="#2a5a5f"/>
    ${mirror('<path d="M204 224q-2-16-20-16-14 0-14 10t12 11z" fill="#d5e0e1"/>')}
    <path d="M164 284q2-46 46-50 100-10 200 0 44 4 46 50l6 62q0 20-18 20H176q-18 0-18-20z" fill="#eef4f4"/><path d="M210 234q100-10 200 0l-18 32q-82-8-164 0z" fill="#fff"/>
    <path d="M158 330l4-34q148 14 296 0l4 34v16q0 20-18 20H176q-18 0-18-20z" fill="#cfdcdd"/><path d="M226 268q84-8 168 0l-6 20q-78 6-156 0z" fill="#17363a"/>
    ${mirror('<path d="M168 270l50-2 6 14-10 10-46-6z" fill="#17363a"/><path d="M172 273l44-1 4 7-47-1z" fill="#fff6cf"/><path d="M172 330h38v14h-32q-6 0-6-7z" fill="#17363a"/>')}
    <path d="M222 336h176l-10 20H232z" fill="#17363a"/>`;
  const BIKE = `<ellipse cx="${X}" cy="392" rx="84" ry="10" fill="#04191b" opacity=".45"/><rect x="288" y="296" width="44" height="96" rx="16" fill="#0b1719"/><path d="M300 366v20M310 366v20M320 366v20" stroke="#24383b" stroke-width="3"/>
    ${mirror('<path d="M286 170l-52-18" stroke="#17363a" stroke-width="9" stroke-linecap="round"/><path d="M246 154l-10-36" stroke="#17363a" stroke-width="5"/><ellipse cx="232" cy="112" rx="24" ry="14" fill="#17363a"/><ellipse cx="232" cy="112" rx="18" ry="9" fill="#7fa9ad"/>')}
    <path d="M272 176q4-42 38-42t38 42z" fill="#e8534a"/><path d="M262 196q0-22 18-24h60q18 2 18 24l4 24H258z" fill="#17363a"/><path d="M252 214h116l8 34-22 58H266l-22-58z" fill="#e8534a"/><path d="M252 214h116l3 13H249z" fill="#ff7a6e"/><path d="M270 232h80l-6 16h-68z" fill="#b3201f"/><path d="M276 235h68l-3 8h-62z" fill="#ffd2cc"/>
    <path d="M352 296h22q10 0 10 12v42q0 10-10 10h-12q-10 0-10-10z" fill="#9fb3b5"/><path d="M356 336h24v14q0 10-10 10h-6q-8 0-8-10z" fill="#17363a"/>`;
  const TRUCK = `<ellipse cx="${X}" cy="392" rx="172" ry="12" fill="#04191b" opacity=".45"/>${mirror(wheel(176, 336, 50, 56))}<rect x="168" y="86" width="284" height="222" rx="8" fill="#dfe9e9"/><path d="M168 94q0-8 8-8h268q8 0 8 8v10H168z" fill="#fff"/>
    <path d="M190 158q3-24 26-26 94-6 188 0 23 2 26 26l10 92v96q0 20-18 20H198q-18 0-18-20v-96z" fill="#f2c230"/><path d="M206 164q2-14 16-15 88-5 176 0 14 1 16 15l8 70q-112 10-224 0z" fill="#123236"/><path d="M248 148l-24 88h50l24-90q-26 0-50 2z" fill="#2a5a5f"/>
    ${mirror('<path d="M186 170h-16q-8 0-8 8v44q0 8 8 8h10z" fill="#17363a"/><rect x="190" y="266" width="50" height="24" rx="8" fill="#17363a"/><rect x="195" y="271" width="40" height="13" rx="6" fill="#fff6cf"/>')}
    <path d="M250 258h120l-6 34H256z" fill="#17363a"/><path d="M180 314h260v32q0 20-18 20H198q-18 0-18-20z" fill="#d9a71a"/>`;
  const BODY = { '2W': BIKE, '4W': CAR, '10W': TRUCK };
  const kind = (g) => BODY[g] ? g : '4W';

  /** Biển số gắn trên xe. two = biển hai hàng của xe máy. */
  function tag(g, plate, two) {
    if (!plate) return '';
    const p = String(plate), at = p.match(/^(\S+)[ ](\S+)$/) || p.match(/^([^-]+-\w\d?)[ -](.+)$/), rows = two && at ? [at[1], at[2]] : [p];
    const [x, y, w, h] = g === '2W' ? [264, 252, 92, 66] : g === '10W' ? [240, 318, 140, 38] : [240, 298, 140, 36];
    const t = (yy, s, v) => `<text x="${X}" y="${yy}" text-anchor="middle" font-family="'Bien so',BVP,sans-serif" font-weight="700" font-size="${s}" fill="#10181f" textLength="${Math.min(w - 14, v.length * s * .47)}" lengthAdjust="spacingAndGlyphs">${esc(v)}</text>`;
    return `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#fff" stroke="#10181f" stroke-width="2.5"/>${rows.length === 2 ? t(y + 29, 29, rows[0]) + t(y + 58, 29, rows[1]) : t(y + h / 2 + (g === '2W' ? 7 : 11), g === '2W' ? 21 : 31, p)}</g>`;
  }
  const brackets = (g) => { const [x, y, w, h] = g === '2W' ? [250, 240, 120, 90] : g === '10W' ? [224, 304, 172, 66] : [224, 284, 172, 64]; return `M${x} ${y + 20}v-20h22M${x + w} ${y + 20}v-20h-22M${x} ${y + h - 20}v20h22M${x + w} ${y + h - 20}v20h-22`; };

  // ---------- Khoang rửa ----------
  function room(open) {
    return `<rect width="620" height="430" fill="#0f4a4f"/><path d="M0 0h620v60H0z" fill="#0b3b40"/><path d="M0 0l150 86v250L0 430z" fill="#0c4146"/><path d="M620 0L470 86v250l150 94z" fill="#0c4146"/><path d="M150 86h320v250H150z" fill="${open ? '#bfeadd' : '#176066'}"/>
      ${open ? '<path d="M150 236q60-30 120-8t110-14 90 10v112H150z" fill="#8fd3c0"/><circle cx="408" cy="136" r="26" fill="#fff4c2"/>' : '<path d="M190 86h20v250h-20zM300 86h20v250h-20zM410 86h20v250h-20z" fill="#1b6b71"/>'}
      <path d="M0 430l150-94h320l150 94z" fill="#1d6066"/><path d="M150 336h320l30 19H120z" fill="#287880"/>
      <path d="M214 430l34-94h12l-26 94zM406 430l-34-94h-12l26 94z" fill="#ffc91f"/>`;
  }
  const portal = (lamp, name) => `${mirror('<path d="M66 52h58v344H66z" fill="#e7f1f0"/><path d="M110 52h14v344h-14z" fill="#b9cecd"/><path d="M66 372h58v24H66z" fill="#17363a"/><path d="M78 120h10v220H78z" fill="#176c70"/>')}
    <path d="M54 26q0-10 10-10h492q10 0 10 10v50q0 10-10 10H64q-10 0-10-10z" fill="#f6fbfa"/><path d="M54 66h512v10q0 10-10 10H64q-10 0-10-10z" fill="#c9dbda"/>
    <text x="${X}" y="53" text-anchor="middle" font-family="BVP,sans-serif" font-weight="800" font-size="${Math.min(25, 540 / String(name || '').length)}" fill="#0c3f43">${esc(name || '')}</text>
    ${[['go', '#2fc06a', 128], ['stop', '#ef4a4a', 492]].map(([k, c, x]) => `<circle cx="${x}" cy="44" r="16" fill="#17363a"/><circle cx="${x}" cy="44" r="11" fill="${lamp === k ? c : '#2c4a4d'}"/>`).join('')}`;
  /** Chổi đứng hai bên thân xe, thu về sát cột khi không chạy. */
  const brush = (on) => mirror(`<g class="${on ? 'cb' : ''}"><path d="M${on ? 128 : 124} 104h${on ? 44 : 22}v278h-${on ? 44 : 22}z" fill="#1aa6b7"/>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<path d="M${on ? 128 : 124} ${112 + i * 34}l${on ? 44 : 22} 16v10l-${on ? 44 : 22}-16z" fill="#7fe0e6"/>`).join('')}</g>`);
  const wand = (on) => `<path d="M470 92q34 60 20 130t-34 74" fill="none" stroke="#0b1719" stroke-width="7"/><path d="M456 296l-34-14" stroke="#ffc91f" stroke-width="11" stroke-linecap="round"/>${on ? '<g class="cw"><path d="M418 280L330 196l-26 60z" fill="#d9fbff" opacity=".5"/><path d="M418 280L322 214M418 280l-110-40" stroke="#fff" stroke-width="3" stroke-dasharray="14 10"/></g>' : ''}`;
  const rain = () => `<path d="M136 86h348v10H136z" fill="#17363a"/><g class="cw" stroke="#dffcff" stroke-width="3" stroke-dasharray="18 14" opacity=".8">${Array.from({ length: 13 }, (_, i) => `<path d="M${150 + i * 27} 96l${(i - 6) * 1.5} ${150 + (i % 3) * 46}"/>`).join('')}</g>`;
  const foam = (g, n) => { const p = { '2W': [[262, 200, 20], [288, 186, 24], [318, 182, 26], [346, 194, 22], [366, 224, 16], [252, 232, 17]], '10W': [[196, 104, 26], [236, 92, 28], [282, 100, 32], [330, 92, 30], [376, 100, 30], [424, 102, 26], [204, 262, 22], [416, 262, 22], [310, 250, 24]] }[g] || [[214, 230, 26], [250, 222, 30], [292, 232, 32], [338, 226, 32], [378, 224, 28], [410, 236, 24], [178, 282, 20], [444, 282, 20], [268, 156, 20], [308, 150, 24], [350, 156, 20]]; return `<g fill="#fff">${p.slice(0, Math.max(1, Math.ceil(p.length * n))).map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/><circle cx="${x + r * .8}" cy="${y + r * .55}" r="${r * .55}" fill="#e3f6f6"/>`).join('')}</g>`; };
  const shine = '<g fill="#fff" class="cs"><path d="M196 178l6 20 20 6-20 6-6 20-6-20-20-6 20-6zM430 150l5 17 17 5-17 5-5 17-5-17-17-5 17-5zM400 250l4 12 12 4-12 4-4 12-4-12-12-4 12-4z"/></g>';

  /**
   * o: group loại xe (bỏ trống là khoang chưa có xe), plate chữ trên biển, mode auto|self, name chữ trên cổng,
   * state: empty mời vào, wait có xe đang rửa, scan đang đọc, ok đã đọc, ready đứng trong khoang, wash đang rửa, done xong; foam 0..1; water có phun nước.
   */
  function draw(o) {
    const g = o.group && kind(o.group), st = o.state, self = o.mode === 'self', run = st === 'wash' && !o.still, lamp = ['wash', 'wait', 'scan'].includes(st) ? 'stop' : 'go';
    const car = g ? `<g class="${st === 'scan' ? 'ci' : ''}">${BODY[g]}${tag(g, o.plate, g === '2W')}</g>` : '';
    return `${room(st === 'done')}${self || o.bare ? '' : brush(false)}${st === 'empty' ? '<g class="ca" fill="#fff"><path d="M310 256l58 52h-34v46h-48v-46h-34z"/></g>' : ''}${car}
      ${run && o.foam > 0 ? foam(g, o.foam) : ''}${run && !self ? (o.water === false ? '' : rain()) + brush(true) : ''}${self ? wand(run) : ''}${portal(lamp, o.name)}
      ${st === 'scan' ? `<path d="M150 200h320l40 26H110z" fill="#ffc91f" opacity=".35" class="cn"/>` : ''}${g && ['scan', 'ok'].includes(st) ? `<path d="${brackets(g)}" fill="none" stroke="${st === 'ok' ? '#35d07f' : '#ffc91f'}" stroke-width="6" stroke-linecap="round"${st === 'ok' ? '' : ' class="blink"'}/>` : ''}${st === 'done' && g ? shine : ''}`;
  }
  const label = (o) => `Khoang rửa${o.group ? ', ' + { '2W': 'xe máy', '10W': 'xe tải' }[o.group] || 'ô tô' : ''}${o.plate ? ', biển số ' + o.plate : ''}`;
  window.Scene = {
    svg: (o) => `<svg class="canh" viewBox="${o.state === 'ready' ? '0 88 620 330' : '0 0 620 430'}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(label(o))}">${draw(o)}</svg>`,
    icon: (g) => `<svg class="veh" viewBox="${g === '2W' ? '200 92 220 312' : '140 76 340 328'}" aria-hidden="true">${BODY[kind(g)]}</svg>`,
    /** Hình tĩnh cho bảng quản lý và App, không cần tệp ảnh. */
    img: (o) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 620 430">${draw(o)}</svg>`),
  };
})();
