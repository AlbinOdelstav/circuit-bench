/* Size and appearance of each part. Pin positions: [x, y, direction] in the part's own coordinates. */
(function (root) {
'use strict';
const _t = root._t;
const E = root.Engine, G = {}, D = {}, P = 20;
const row = (names, x, y, d, step = P) => Object.fromEntries(names.map((n, i) => [n, [x + i * step, y, d]]));
const col = (names, x, y, d, step = P) => Object.fromEntries(names.map((n, i) => [n, [x, y + i * step, d]]));
const R = (x, y, w, h, r, f, e = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${e}/>`;
const C = (x, y, r, f, e = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${e}/>`;
const L = (d, s, w, e = '') => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${e}/>`;
const X = (x, y, s, f = '#fff', z = 11, e = '') => `<text x="${x}" y="${y}" fill="${f}" font-size="${z}" ${e}>${s}</text>`;
const M = 'text-anchor="middle"', leg = '#b9bec4', clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');

/* ---- boards ---- */
const pl = k => k.replace(/^GND\d$/, 'GND').replace(/^D(?=\d)/, '').replace(/^G(?=\d)/, '');
function header(g, names, vertical) { // black pin header + text
  const ps = names.map(n => g.pins[n]), x0 = Math.min(...ps.map(p => p[0])), y0 = Math.min(...ps.map(p => p[1])), x1 = Math.max(...ps.map(p => p[0])), y1 = Math.max(...ps.map(p => p[1]));
  let s = R(x0 - 9, y0 - 8, x1 - x0 + 18, y1 - y0 + 16, 2, '#1d2024');
  names.forEach((n, i) => { const [x, y, d] = ps[i], t = pl(n); s += vertical ? X(d === 'l' ? x + 14 : x - 14, y + 4, t, '#eafcff', 11, d === 'l' ? '' : 'text-anchor="end"') : d === 'u' ? `<text transform="translate(${x + 4} ${y + 14}) rotate(90)" fill="#eafcff" font-size="11">${t}</text>` : `<text transform="translate(${x + 4} ${y - 14}) rotate(-90)" fill="#eafcff" font-size="11">${t}</text>`; }); return s;
}
const lamp = (x, y, on, c, t) => R(x, y, 9, 5, 1, on ? c : '#dfe5e3', on ? `style="filter:drop-shadow(0 0 5px ${c})"` : '') + X(x + 13, y + 6, t, '#d5f3f3', 9);
const usb = (x, y, w, h, on) => (on ? R(x - 34, y + 6, 36, h - 12, 3, '#33383e') + L(`M${x - 34} ${y + h / 2}h-40`, '#33383e', 9) : '') + R(x, y, w, h, 2, '#c9ced3') + R(x + 3, y + 3, w - 6, h - 6, 1, '#aeb4ba');
const chip = (x, y, w, h, t) => R(x, y, w, h, 2, '#24272b') + C(x + 6, y + h - 6, 2, '#555b62') + X(x + w / 2, y + h / 2 + 4, t, '#9aa1a8', 9, M);
const seq = (p, a, b) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => p + (a < b ? a + i : a - i));
{
  const top = ['GND3', ...seq('D', 13, 8)], top2 = seq('D', 7, 0), bot = ['3V3', '5V', 'GND1', 'GND2', 'VIN'], bot2 = seq('A', 0, 5);
  G.uno = { w: 400, h: 250, pins: { ...row(top, 88, 12, 'u'), ...row(top2, 240, 12, 'u'), ...row(bot, 140, 238, 'd'), ...row(bot2, 272, 238, 'd'), 'J+': [-8, 196, 'l'], 'J-': [-8, 220, 'l'] } };
  D.uno = (p, l) => R(0, 0, 400, 250, 12, '#0b7f86') + R(0, 0, 400, 250, 12, 'none', 'stroke="#075d63" stroke-width="2"') + usb(-14, 44, 74, 62, p.usb) + R(-8, 184, 72, 48, 3, '#1d2024') + X(8, 212, _t('DC jack'), '#cfd5da', 10) + header(G.uno, top) + header(G.uno, top2) + header(G.uno, bot) + header(G.uno, bot2) + chip(216, 142, 150, 34, 'ATMEGA328P') + X(104, 118, 'Arduino Uno', '#fff', 20, 'font-weight="700"') + lamp(330, 78, l.on, '#5dff7a', _t('ON')) + lamp(104, 78, l.pin && l.pin('D13') > 2.5, '#ffb52e', 'L');
}
{
  const top = ['GND3', ...seq('D', 13, 0)], top2 = seq('D', 14, 21), bot = ['3V3', '5V', 'GND1', 'GND2', 'VIN'], bot2 = seq('A', 0, 15), e1 = seq('D', 22, 52).filter((_, i) => i % 2 === 0), e2 = seq('D', 23, 53).filter((_, i) => i % 2 === 0);
  G.mega = { w: 660, h: 370, pins: { ...row(top, 88, 12, 'u'), ...row(top2, 400, 12, 'u'), ...row(bot, 120, 358, 'd'), ...row(bot2, 236, 358, 'd'), ...col(e1, 606, 28, 'l'), ...col(e2, 640, 28, 'r'), GND4: [606, 348, 'd'], GND5: [640, 348, 'd'], 'J+': [-8, 306, 'l'], 'J-': [-8, 330, 'l'] } };
  D.mega = (p, l) => R(0, 0, 660, 370, 12, '#0b7f86') + R(0, 0, 660, 370, 12, 'none', 'stroke="#075d63" stroke-width="2"') + usb(-14, 74, 74, 62, p.usb) + R(-8, 294, 72, 48, 3, '#1d2024') + X(8, 322, _t('DC jack'), '#cfd5da', 10) + header(G.mega, top) + header(G.mega, top2) + header(G.mega, bot) + header(G.mega, bot2) + header(G.mega, [...e1, 'GND4', ...e2, 'GND5'], 1) + chip(330, 140, 90, 90, 'ATMEGA2560') + X(100, 200, 'Arduino Mega 2560', '#fff', 22, 'font-weight="700"') + lamp(100, 84, l.on, '#5dff7a', _t('ON')) + lamp(150, 84, l.pin && l.pin('D13') > 2.5, '#ffb52e', 'L');
}
{
  const top = [...seq('D', 12, 2), 'GND2', 'D0', 'D1'], bot = ['D13', '3V3', ...seq('A', 0, 7), '5V', 'GND1', 'VIN'];
  G.nano = { w: 320, h: 120, pins: { ...row(top, 32, 12, 'u'), ...row(bot, 42, 108, 'd') } };
  D.nano = (p, l) => R(0, 0, 320, 120, 6, '#13508f') + usb(-12, 44, 44, 32, p.usb) + header(G.nano, top) + header(G.nano, bot) + chip(120, 46, 46, 30, '328P') + X(178, 66, 'Arduino Nano', '#fff', 14, 'font-weight="700"') + lamp(56, 58, l.on, '#5dff7a', _t('ON'));
}
{
  const top = ['3V3', 'GND2', ...['15', '2', '4', '16', '17', '5', '18', '19', '21', '3', '1', '22', '23'].map(x => 'G' + x)], bot = ['5V', 'GND1', ...['13', '12', '14', '27', '26', '25', '33', '32', '35', '34', '39', '36'].map(x => 'G' + x)];
  G.esp32 = { w: 350, h: 150, pins: { ...row(top, 34, 12, 'u'), ...row(bot, 34, 138, 'd') } };
  D.esp32 = (p, l) => R(0, 0, 350, 150, 6, '#23272c') + usb(-12, 58, 34, 34, p.usb) + header(G.esp32, top) + header(G.esp32, bot) + R(236, 48, 108, 54, 2, '#c3c9ce') + X(290, 80, 'ESP32', '#4a5158', 14, M + ' font-weight="700"') + X(66, 72, 'ESP32 DevKit V1', '#fff', 14, 'font-weight="700"') + lamp(66, 84, l.on, '#ff5d4d', _t('ON')) + X(120, 91, _t('3.3 V logic'), '#aeb6bd', 11);
}
/* ---- power ---- */
G.battery = { w: 170, h: 90, pins: { '+': [184, 26, 'r'], '-': [184, 64, 'r'] } };
D.battery = p => { const li = p.kind.startsWith('Li') || p.kind.startsWith('2S'), nine = p.kind.startsWith('9V'), n = parseInt(p.kind) || 1; const legs = L('M168 26h16', '#e0322b', 4) + L('M168 64h16', '#22262b', 4);
  if (nine) return legs + R(0, 0, 160, 90, 7, '#2a2e33') + R(0, 0, 52, 90, 7, '#c8892f') + R(160, 14, 9, 24, 2, leg) + R(160, 52, 9, 24, 2, leg) + X(62, 54, '9 V', '#fff', 26, 'font-weight="700"') + X(142, 31, '+', '#fff', 16) + X(143, 69, '−', '#fff', 16);
  const k = li ? (n === 2 ? 2 : 1) : clamp(n, 1, 6), h = 78 / k; let s = legs + R(0, 0, 170, 90, 6, '#24282d'); for (let i = 0; i < k; i++) s += R(8, 6 + i * h, 138, h - 3, 3, li ? '#2c7fb8' : i % 2 ? '#c8892f' : '#8d959c') + R(146, 6 + i * h + h * .3, 5, h * .35, 1, leg); return s + X(78, 51, esc(_t(p.kind).replace(/ \(.*/, '')), '#fff', 15, M + ' font-weight="700" stroke="#24282d" stroke-width="3" paint-order="stroke"') + X(158, 31, '+', '#fff', 14, M) + X(158, 69, '−', '#fff', 14, M); };
G.adapter = { w: 160, h: 100, pins: { '+': [174, 34, 'r'], '-': [174, 66, 'r'] } };
D.adapter = (p, l) => L('M158 34h16', '#e0322b', 4) + L('M158 66h16', '#22262b', 4) + R(-16, 30, 18, 8, 3, leg) + R(-16, 62, 18, 8, 3, leg) + R(0, 0, 160, 100, 10, '#2a2e33') + R(12, 12, 118, 76, 5, '#34393f') + X(24, 48, E.fV(+p.V), '#fff', 24, 'font-weight="700"') + X(24, 70, 'max ' + E.fA(+p.A), '#c4cad0', 14) + C(118, 24, 4, l.on ? '#5dff7a' : '#555c63') + X(147, 39, '+', '#fff', 15, M) + X(147, 71, '−', '#fff', 15, M);
G.supply = { w: 200, h: 120, pins: { '+': [70, 134, 'd'], '-': [130, 134, 'd'] } };
D.supply = (p, l) => L('M70 112v22', '#e0322b', 4) + L('M130 112v22', '#22262b', 4) + R(0, 0, 200, 118, 8, '#e7e3d8') + R(12, 12, 176, 52, 4, '#16241c') + X(22, 48, E.fV(l.src ? l.v('+', '-') : +p.V), '#7dffa0', 22) + X(180, 48, E.fA(l.src ? -l.src.a : 0), '#ffd35c', 16, 'text-anchor="end"') + C(70, 92, 11, '#e0322b') + C(130, 92, 11, '#22262b') + X(22, 82, _t('limit'), '#51565b', 11) + X(22, 96, E.fA(+p.A), '#51565b', 11);
G.buck = { w: 170, h: 90, pins: { 'IN+': [-12, 24, 'l'], 'IN-': [-12, 66, 'l'], 'OUT+': [182, 24, 'r'], 'OUT-': [182, 66, 'r'] } };
D.buck = p => ['IN+', 'IN-'].map((_, i) => L(`M-12 ${24 + i * 42}h16`, leg, 4)).join('') + [0, 1].map(i => L(`M166 ${24 + i * 42}h16`, leg, 4)).join('') + R(0, 0, 170, 90, 5, '#15569b') + C(112, 50, 22, '#3b3f44') + C(112, 50, 11, '#15569b') + R(40, 30, 38, 40, 2, '#24272b') + X(85, 18, 'Step-down → ' + E.fV(+p.V), '#fff', 12, M + ' font-weight="700"') + X(6, 40, 'IN+', '#fff', 10) + X(6, 82, 'IN−', '#fff', 10) + X(164, 40, _t('OUT+'), '#fff', 10, 'text-anchor="end"') + X(164, 82, _t('OUT−'), '#fff', 10, 'text-anchor="end"');
G.v7805 = { w: 70, h: 90, pins: { IN: [11, 124, 'd'], GND: [35, 124, 'd'], OUT: [59, 124, 'd'] } };
const to220 = (t, n) => [11, 35, 59].map(x => L(`M${x} 88v36`, leg, 4)).join('') + R(0, 0, 70, 34, 3, '#b4bac0') + C(35, 15, 8, '#7d848b') + R(0, 30, 70, 60, 3, '#24272b') + X(35, 58, t, '#fff', 12, M + ' font-weight="700"') + n.map((s, i) => X(11 + i * 24, 82, s, '#c9ced3', 11, M)).join('');
D.v7805 = () => to220('7805', ['in', 'G', _t('out')]);
G.fuse = { w: 90, h: 34, pins: { 1: [-14, 17, 'l'], 2: [104, 17, 'r'] } };
D.fuse = (p, l) => L('M-14 17h118', leg, 4) + R(0, 2, 90, 30, 6, '#dff1f7', 'fill-opacity=".85" stroke="#9fb4bd"') + R(0, 2, 20, 30, 5, leg) + R(70, 2, 20, 30, 5, leg) + (l.st && l.st.blown ? L('M22 17h12M56 17h12', '#5b3a20', 2) + C(45, 17, 9, '#4a3525', 'opacity=".7"') : L('M20 17q12 -7 25 0t25 0', '#7d6a4a', 2)) + X(45, 48, E.fA(+p.A), 'var(--mt)', 13, M);
/* ---- basics ---- */
G.resistor = { w: 80, h: 28, pins: { 1: [-20, 14, 'l'], 2: [100, 14, 'r'] } };
const BAND = ['#1b1b1b', '#7a4420', '#d8322a', '#ee7f22', '#f4cf23', '#3f9b46', '#2b62c4', '#8b4db0', '#8b8f94', '#f5f5f5'];
D.resistor = p => { const r = Math.max(0.1, +p.R); let e = Math.floor(Math.log10(r)) - 1, m = Math.round(r / 10 ** e); if (m > 99) { m = 10; e++; } const b = [BAND[Math.floor(m / 10)], BAND[m % 10], e < 0 ? '#c9a227' : BAND[e], '#c9a227']; return L('M-20 14h120', leg, 4) + R(0, 1, 80, 26, 12, '#dcc496') + R(0, 1, 80, 12, 10, '#ead9b4', 'opacity=".6"') + b.map((c, i) => R([16, 30, 44, 62][i], 1, 7, 26, 0, c)).join('') + X(40, 45, E.fR(r), 'var(--mt)', 14, M); };
G.pot = { w: 90, h: 90, pins: { 1: [21, 112, 'd'], mid: [45, 112, 'd'], 2: [69, 112, 'd'] } };
D.pot = p => [21, 45, 69].map(x => L(`M${x} 88v24`, leg, 4)).join('') + R(0, 0, 90, 90, 8, '#1f5fb0') + C(45, 43, 34, '#e9ecef') + `<g transform="rotate(${-135 + p.pos * 2.7} 45 43)">${C(45, 43, 27, '#c4cad0')}${L('M45 40V20', '#2a2e33', 5)}</g>`;
G.capacitor = { w: 50, h: 70, pins: { '+': [13, 92, 'd'], '-': [37, 92, 'd'] } };
D.capacitor = p => { const s = E.CAPS[p.kind], legs = L('M13 66v26M37 66v26', leg, 4), a = _t(p.kind).split(' '); return legs + (s.pol ? R(0, 0, 50, 70, 7, '#20416f') + R(31, 0, 19, 70, 6, '#cdd6e2') + X(40, 40, '−', '#20416f', 18, M + ' font-weight="700"') + X(11, 64, '+', '#fff', 14, M) : C(25, 40, 25, '#d98b3a')) + X(25, -8, a[0] + ' ' + a[1], 'var(--mt)', 13, M) + (s.pol ? X(25, 110, E.fV(s.V), 'var(--mt)', 12, M) : ''); };
G.diode = { w: 60, h: 26, pins: { A: [-18, 13, 'l'], K: [78, 13, 'r'] } };
D.diode = p => L('M-18 13h96', leg, 4) + R(0, 0, 60, 26, 3, '#24272b') + R(44, 0, 8, 26, 0, '#e5e8ea') + X(22, 17, '▶', '#8b9299', 11, M) + X(30, 42, p.kind, 'var(--mt)', 12, M) + X(-10, 6, 'A', 'var(--mt)', 11, M) + X(70, 6, 'K', 'var(--mt)', 11, M);
G.rail = { w: 230, h: 64, pins: { ...row(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'], 28, 18, 'u', 25), ...row(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'], 28, 46, 'd', 25) } };
D.rail = p => R(0, 0, 230, 64, 5, p.kind[0] === 'B' ? '#f3f1ea' : '#2f7d4f') + L('M14 5h202', '#e0322b', 2.5) + L('M14 59h202', '#2b62c4', 2.5) + X(9, 22, '+', '#e0322b', 14, M + ' font-weight="700"') + X(9, 50, '−', '#2b62c4', 14, M + ' font-weight="700"');
/* ---- light and sound ---- */
const LC = { 'red': '#ff3b2f', 'yellow': '#ffd21f', 'green': '#34e06a', 'blue': '#3d8bff', 'white': '#fffbe8' };
const glow = i => clamp(Math.sqrt(Math.max(0, i || 0) / 0.015), 0, 1.3);
G.led = { w: 44, h: 60, pins: { A: [12, 88, 'd'], K: [32, 88, 'd'] } };
D.led = (p, l) => { const c = LC[p.color], b = glow(l.i); return (b > .05 ? C(22, 24, 24 + 34 * b, c, `opacity="${(.2 * b).toFixed(2)}"`) + C(22, 24, 24 + 14 * b, c, `opacity="${(.35 * Math.min(1, b)).toFixed(2)}"`) : '') + L('M12 52v36M32 52v36', leg, 4) + `<path d="M4 54V22a18 18 0 0 1 36 0V54z" fill="${c}" fill-opacity="${(.55 + .45 * Math.min(1, b)).toFixed(2)}"/>` + R(1, 48, 42, 8, 2, c) + L('M13 20a9 9 0 0 1 7-9', '#fff', 3, 'opacity=".8"') + X(5, 76, 'A', 'var(--mt)', 11, M) + X(41, 76, 'K', 'var(--mt)', 11, M); };
G.rgb = { w: 80, h: 60, pins: { R: [10, 88, 'd'], K: [30, 88, 'd'], G: [50, 88, 'd'], B: [70, 88, 'd'] } };
D.rgb = (p, l) => { const q = ['R', 'G', 'B'].map(k => clamp(glow(l.o ? l.o[k].a : 0), 0, 1)), m = Math.max(...q), c = `rgb(${q.map(x => Math.round(255 * (m ? x / m : 1))).join()})`; return (m > .05 ? C(40, 24, 30 + 30 * m, c, `opacity="${(.3 * m).toFixed(2)}"`) : '') + [10, 30, 50, 70].map(x => L(`M${40 + (x - 40) * .5} 52L${x} 68V88`, leg, 3.5)).join('') + `<path d="M20 54V22a20 20 0 0 1 40 0V54z" fill="${m > .05 ? c : '#eef1f4'}" fill-opacity=".9" stroke="#c3c9cf"/>` + ['R', '−', 'G', 'B'].map((t, i) => X(10 + i * 20, 104, t, 'var(--mt)', 11, M)).join(''); };
G.neo = { w: 240, h: 40, pins: { '5V': [-12, 8, 'l'], DIN: [-12, 20, 'l'], GND: [-12, 32, 'l'] } };
G.neo.pins = { '5V': [-14, 2, 'l'], DIN: [-14, 20, 'l'], GND: [-14, 38, 'l'] };
D.neo = (p, l) => { const n = Math.min(8, p.n), on = l.on; let s = ['2', '20', '38'].map(y => L(`M-14 ${y}h20`, leg, 3)).join('') + R(0, -6, 240, 52, 4, '#f4f4f2'); for (let i = 0; i < n; i++) s += R(28 + i * 26, 9, 21, 21, 3, '#dfe2e4') + C(38.5 + i * 26, 19.5, 8, on ? `hsl(${i * 45} 95% ${45 + p.light / 5}%)` : '#b8bdc2', on ? 'style="filter:drop-shadow(0 0 6px currentColor)"' : ''); return s + X(5, 6, '5V', '#555', 9) + X(5, 42, 'GND', '#555', 9) + X(120, 62, p.n + _t(' LEDs'), 'var(--mt)', 12, M); };
G.piezo = { w: 60, h: 60, pins: { 1: [18, 82, 'd'], 2: [42, 82, 'd'] } };
D.piezo = (p, l) => L('M18 56v26M42 56v26', leg, 4) + C(30, 30, 30, '#24272b') + C(30, 30, 7, '#0b0c0d') + (Math.abs(l.pk || 0) > 5e-5 ? L('M66 16q10 14 0 28M74 8q16 22 0 44', 'var(--mt)', 3) : '');
G.oled = { w: 130, h: 110, pins: row(['GND', 'VCC', 'SCL', 'SDA'], 35, -8, 'u') };
D.oled = (p, l) => [35, 55, 75, 95].map(x => L(`M${x} -8v14`, leg, 4)).join('') + R(0, 0, 130, 110, 5, '#1c3f8f') + ['GND', 'VCC', 'SCL', 'SDA'].map((t, i) => X(35 + i * 20, 17, t, '#fff', 8, M)).join('') + R(6, 24, 118, 74, 2, '#07090c') + (l.on ? X(65, 56, _t('Hi!'), '#8fe3ff', 20, M) + X(65, 80, _t('OLED has power'), '#8fe3ff', 11, M) : '');
G.lcd = { w: 360, h: 140, pins: row(['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'], 30, -8, 'u') };
D.lcd = (p, l) => { const b = glow(l.o ? l.o.bl.a : 0), v0 = l.on ? l.v('V0', 'VSS') : 9; return Object.keys(G.lcd.pins).map((t, i) => L(`M${30 + i * 20} -8v14`, leg, 4) + X(30 + i * 20, 18, t, '#fff', 8, M)).join('') + R(0, 0, 360, 140, 5, '#1d6b3f', 'style="mix-blend-mode:normal"').replace('/>', '/>') + Object.keys(G.lcd.pins).map((t, i) => X(30 + i * 20, 17, t, '#fff', 8, M)).join('') + R(18, 28, 324, 96, 4, '#24272b') + R(30, 40, 300, 72, 2, b > .1 ? '#b8e62e' : '#6f8a2a') + (l.on && v0 < 1.6 ? X(40, 70, _t('Hi! It works'), '#1d2b08', 22, 'style="font-family:ui-monospace,Consolas,monospace"') + X(40, 98, _t('16x2 characters'), '#1d2b08', 22, 'style="font-family:ui-monospace,Consolas,monospace"') : ''); };
/* ---- buttons ---- */
G.button = { w: 60, h: 60, pins: { 1: [-14, 30, 'l'], 2: [74, 30, 'r'] } };
D.button = p => L('M-14 30h88', leg, 4) + R(0, 0, 60, 60, 5, '#d4d8dc') + R(4, 4, 52, 52, 4, '#2a2e33') + `<g data-press="1">${C(30, 30, 19, p.on ? '#a81f18' : '#8b1a14')}${C(30, p.on ? 30 : 27, 18, p.on ? '#d63a30' : '#ef4a3e')}${p.on ? '' : L('M20 20a14 14 0 0 1 12-5', '#fff', 3, 'opacity=".5"')}</g>`;
G.switch = { w: 84, h: 48, pins: { 1: [-14, 24, 'l'], 2: [98, 24, 'r'] } };
D.switch = p => L('M-14 24h112', leg, 4) + R(0, 0, 84, 48, 5, '#24272b') + `<g data-press="1">${R(9, 7, 66, 34, 4, '#111315')}${R(p.on ? 42 : 9, 7, 33, 34, 4, p.on ? '#35b65a' : '#5b626a')}${X(26, 29, p.on ? '' : '0', '#fff', 14, M)}${X(58, 29, p.on ? '1' : '', '#fff', 14, M)}</g>`;
G.tilt = { w: 40, h: 50, pins: { 1: [10, 72, 'd'], 2: [30, 72, 'd'] } };
D.tilt = p => `<g data-press="1">${L('M10 46v26M30 46v26', leg, 4)}<g transform="rotate(${p.on ? 0 : -32} 20 46)">${R(6, 0, 28, 48, 12, '#d9b24a')}${C(20, p.on ? 38 : 12, 7, '#8b6a1c')}</g></g>`;
G.microswitch = { w: 76, h: 44, pins: { COM: [14, 64, 'd'], NO: [38, 64, 'd'], NC: [62, 64, 'd'] } };
D.microswitch = p => [14, 38, 62].map(x => L(`M${x} 42v22`, leg, 4)).join('') + `<g data-press="1">${L(p.on ? 'M8 -3L74 -5' : 'M8 -3L74 -18', '#aeb5bc', 5)}${R(0, 0, 76, 44, 4, '#24272b')}${R(46, p.on ? -4 : -7, 9, 7, 2, '#e0322b')}${C(12, 22, 4, '#565c63')}${C(64, 22, 4, '#565c63')}</g>` + ['C', 'NO', 'NC'].map((t, i) => X(14 + i * 24, 39, t, '#c9ced3', 9, M)).join('');
/* ---- sensors ---- */
G.tmp36 = { w: 60, h: 50, pins: { '+': [10, 76, 'd'], OUT: [30, 76, 'd'], '-': [50, 76, 'd'] } };
D.tmp36 = p => [10, 30, 50].map(x => L(`M${x} 48v28`, leg, 4)).join('') + '<path d="M2 50V26a28 26 0 0 1 56 0V50z" fill="#24272b"/>' + X(30, 32, 'TMP36', '#c9ced3', 10, M) + ['+', _t('out'), '−'].map((t, i) => X(10 + i * 20, 45, t, '#fff', 11, M)).join('') + X(30, -8, p.temp + ' °C', 'var(--mt)', 13, M);
G.ldr = { w: 50, h: 50, pins: { 1: [14, 74, 'd'], 2: [36, 74, 'd'] } };
D.ldr = p => L('M14 46v28M36 46v28', leg, 4) + C(25, 25, 25, '#e8d9b8') + C(25, 25, 20, '#c96f3b') + L('M12 17h24q5 4 0 8H14q-5 4 0 8h24', '#f0e2c4', 3) + X(25, -8, p.light + _t('% light'), 'var(--mt)', 12, M);
G.phototransistor = { w: 44, h: 56, pins: { C: [12, 80, 'd'], E: [32, 80, 'd'] } };
D.phototransistor = p => L('M12 50v30M32 50v30', leg, 4) + '<path d="M5 52V22a17 17 0 0 1 34 0V52z" fill="#e8f3fa" stroke="#a9bac6"/>' + R(2, 46, 40, 8, 2, '#d5e4ee') + R(15, 24, 14, 10, 1, '#4a5158') + X(22, -8, p.light + _t('% light'), 'var(--mt)', 12, M) + X(5, 70, 'C', 'var(--mt)', 11, M) + X(41, 70, 'E', 'var(--mt)', 11, M);
G.hcsr04 = { w: 210, h: 90, pins: row(['VCC', 'Trig', 'Echo', 'GND'], 75, 104, 'd') };
D.hcsr04 = (p, l) => [75, 95, 115, 135].map(x => L(`M${x} 86v18`, leg, 4)).join('') + R(0, 0, 210, 90, 5, '#1b66ad') + [48, 162].map(x => C(x, 40, 35, '#c9ced3') + C(x, 40, 28, '#3a3f45') + C(x, 40, 28, 'url(#mesh)')).join('') + X(105, 18, 'HC-SR04', '#fff', 11, M) + ['VCC', 'Trig', 'Echo', 'GND'].map((t, i) => X(75 + i * 20, 83, t, '#fff', 8, M)).join('') + (l.on ? X(105, 44, p.cm + ' cm', '#fff', 11, M) : '');
/* ---- motion ---- */
G.servo = { w: 150, h: 100, pins: { GND: [-14, 34, 'l'], '5V': [-14, 54, 'l'], Signal: [-14, 74, 'l'] } };
D.servo = (p, l) => L('M-14 34h26', '#6b3f22', 5) + L('M-14 54h26', '#e0322b', 5) + L('M-14 74h26', '#ee8a22', 5) + R(-4 + 8, 40, 142, 28, 3, '#2169c4') + R(18, 12, 112, 80, 5, '#2b7de0') + C(98, 46, 24, '#2169c4') + X(26, 86, 'SG90', '#dcebff', 12) + `<g class="arm" style="transform:rotate(${(l.ang ?? 90) - 90}deg);transform-origin:98px 46px"><rect x="91" y="-6" width="14" height="66" rx="7" fill="#f4f6f8" stroke="#b9c2cb"/><circle cx="98" cy="46" r="5" fill="#8b949d"/></g>`;
G.motor = { w: 170, h: 84, pins: { '+': [-14, 26, 'l'], '-': [-14, 58, 'l'] } };
D.motor = (p, l) => { const tt = p.kind[0] === 'T', s = l.spd || 0, t = Math.abs(s) > .02 ? clamp(.45 / Math.abs(s), .18, 4).toFixed(1) : 0; return L('M-14 26h22', '#e0322b', 5) + L('M-14 58h22', '#22262b', 5) + (tt ? R(0, 12, 62, 60, 6, '#c9ced3') + R(54, 4, 112, 76, 8, '#f2b705') + R(54, 58, 112, 22, 8, '#d79f00', 'opacity=".55"') : R(0, 8, 150, 68, 14, '#b4bbc2') + R(0, 8, 24, 68, 8, '#22262b') + R(40, 8, 8, 68, 0, '#9aa2aa')) + `<g ${t ? `class="spin" style="animation-duration:${t}s;animation-direction:${s < 0 ? 'reverse' : 'normal'};transform-origin:${tt ? 128 : 112}px 42px"` : ''}>${C(tt ? 128 : 112, 42, 25, '#f7f7f5', 'stroke="#c4c9ce" stroke-width="2"')}${R((tt ? 128 : 112) - 3.5, 20, 7, 44, 3, '#3a3f45')}</g>` + X(4, 7, '+', 'var(--mt)', 13) + (l.stuck ? X(85, 100, _t('Stalled!'), '#fff', 14, M + ' font-weight="700"') : ''); };
G.custom = { w: 150, h: 80, pins: { '+': [-14, 24, 'l'], '-': [-14, 56, 'l'] } };
D.custom = (p, l) => L('M-14 24h22', '#e0322b', 5) + L('M-14 56h22', '#22262b', 5) + R(0, 0, 150, 80, 8, l.on ? '#7d4fc0' : '#5b3f86') + X(75, 34, esc(_t(p.title)), '#fff', 15, M + ' font-weight="700"') + X(75, 56, E.fV(+p.V) + ', ' + E.fA(+p.A), '#e3d6f7', 13, M);
/* ---- drivers ---- */
G.fet = { w: 70, h: 90, pins: { G: [11, 124, 'd'], D: [35, 124, 'd'], S: [59, 124, 'd'] } };
D.fet = p => to220(p.kind, ['G', 'D', 'S']);
G.npn = { w: 60, h: 50, pins: { E: [10, 76, 'd'], B: [30, 76, 'd'], C: [50, 76, 'd'] } };
D.npn = () => [10, 30, 50].map(x => L(`M${x} 48v28`, leg, 4)).join('') + '<path d="M2 50V26a28 26 0 0 1 56 0V50z" fill="#24272b"/>' + X(30, 30, '2N2222', '#c9ced3', 10, M) + ['E', 'B', 'C'].map((t, i) => X(10 + i * 20, 45, t, '#fff', 11, M)).join('');
G.l298n = { w: 190, h: 170, pins: { OUT1: [-12, 50, 'l'], OUT2: [-12, 74, 'l'], OUT4: [202, 50, 'r'], OUT3: [202, 74, 'r'], ...row(['12V', 'GND', '5V'], 22, 182, 'd', 22), ...row(['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'], 88, 182, 'd', 18) } };
D.l298n = (p, l) => { const t = (x, y, w, h) => R(x, y, w, h, 2, '#1f74c9'); return R(0, 0, 190, 170, 6, '#c62d26') + R(52, 8, 86, 64, 2, '#17191c') + Array.from({ length: 9 }, (_, i) => R(55 + i * 9.4, 8, 4, 64, 0, '#3b4046')).join('') + t(-10, 38, 26, 48) + t(174, 38, 26, 48) + t(10, 150, 68, 30) + X(20, 54, _t('OUT1'), '#fff', 10) + X(20, 78, _t('OUT2'), '#fff', 10) + X(170, 54, _t('OUT4'), '#fff', 10, 'text-anchor="end"') + X(170, 78, _t('OUT3'), '#fff', 10, 'text-anchor="end"') + R(80, 172, 106, 12, 1, '#17191c') + [['12V', 22], ['GND', 44], ['5V', 66]].map(a => X(a[1], 144, a[0], '#fff', 9, M)).join('') + ['EA', '1', '2', '3', '4', 'EB'].map((s, i) => X(88 + i * 18, 166, s, '#fff', 10, M)).join('') + X(95, 98, 'L298N', '#fff', 16, M + ' font-weight="700"') + lamp(84, 110, l.on, '#ff8a80', _t('on')); };
G.l293d = { w: 180, h: 70, pins: { ...row(['EN12', '1A', '1Y', 'GND1', 'GND2', '2Y', '2A', 'VCC2'], 20, 84, 'd'), ...row(['VCC1', '4A', '4Y', 'GND4', 'GND3', '3Y', '3A', 'EN34'], 20, -14, 'u') } };
D.l293d = () => Object.entries(G.l293d.pins).map(([n, [x, y, d]]) => L(d === 'd' ? `M${x} 66V84` : `M${x} 4V-14`, leg, 5)).join('') + R(0, 0, 180, 70, 3, '#24272b') + C(4, 35, 7, '#111') + X(90, 39, 'L293D', '#fff', 14, M + ' font-weight="700"') + Object.entries(G.l293d.pins).map(([n, [x, y, d]]) => X(x, d === 'd' ? 62 : 14, n.replace(/GND\d/, 'G').replace('VCC', 'V').replace('EN12', 'EN').replace('EN34', 'EN'), '#c9ced3', 9, M)).join('');
G.relay = { w: 170, h: 90, pins: { VCC: [-12, 22, 'l'], GND: [-12, 44, 'l'], IN: [-12, 66, 'l'], NO: [182, 22, 'r'], COM: [182, 44, 'r'], NC: [182, 66, 'r'] } };
D.relay = (p, l) => R(0, 0, 170, 90, 5, '#14487f') + [22, 44, 66].map(y => L(`M-12 ${y}h18`, leg, 4)).join('') + R(38, 10, 88, 70, 3, '#2b7de0') + X(82, 42, _t('RELAY'), '#fff', 14, M + ' font-weight="700"') + X(82, 60, _t('5 V module'), '#d5e6ff', 11, M) + R(142, 8, 30, 74, 2, '#1fa06a') + ['VCC', 'GND', 'IN'].map((t, i) => X(9, 26 + i * 22, t, '#fff', 9)).join('') + ['NO', 'C', 'NC'].map((t, i) => X(157, 26 + i * 22, t, '#fff', 9, M)).join('') + C(28, 80, 3.5, l.st && l.st.on ? '#ff5d4d' : '#3b5f86');
G.opto = { w: 80, h: 60, pins: { A: [-12, 16, 'l'], K: [-12, 44, 'l'], C: [92, 16, 'r'], E: [92, 44, 'r'] } };
D.opto = () => [16, 44].map(y => L(`M-12 ${y}h104`, leg, 4)).join('') + R(0, 0, 80, 60, 3, '#24272b') + X(40, 35, '4N35', '#fff', 13, M + ' font-weight="700"') + X(7, 20, 'A', '#c9ced3', 10) + X(7, 48, 'K', '#c9ced3', 10) + X(73, 20, 'C', '#c9ced3', 10, 'text-anchor="end"') + X(73, 48, 'E', '#c9ced3', 10, 'text-anchor="end"');

const DIR = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
function termPos(p, t) { const g = G[p.type], q = g.pins[t]; if (!q) return null; const a = (p.rot || 0) * Math.PI / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), cx = g.w / 2, cy = g.h / 2, dx = q[0] - cx, dy = q[1] - cy, d = DIR[q[2]]; return { x: p.x + cx + dx * c - dy * s, y: p.y + cy + dx * s + dy * c, dx: d[0] * c - d[1] * s, dy: d[0] * s + d[1] * c }; }
for (const k in E.T) { for (const t of E.T[k].terms) if (!G[k] || !G[k].pins[t]) throw Error('Missing position for ' + k + '.' + t); if (!D[k]) throw Error('Missing drawing for ' + k); }
root.Draw = { G, D, termPos, esc };
if (typeof module !== 'undefined') module.exports = root.Draw;
})(typeof globalThis !== 'undefined' ? globalThis : this);
