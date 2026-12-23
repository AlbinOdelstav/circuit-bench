/* Run: node test.js   Compares the engine with hand-calculated answers and known good/bad wiring. */
const I = require('./i18n.js'), E = require('./engine.js'), { EX, mk } = require('./examples.js');
const part = process.argv[2], want = p => !part || part === p; // node test.js [physics|examples|faults|random|language]
let ok = 0, bad = 0; const t = (n, c, x) => { c ? ok++ : (bad++, console.log('FAIL  ' + n + '  ' + (x ?? ''))); };
const near = (n, a, b, tol = 0.02) => t(n, Math.abs(a - b) <= Math.abs(b) * tol + 1e-9, `got ${a}, expected ${b}`);
const sol = (d, x = {}) => { const C = new E.Circuit(d); const r = C.solve({ pins: {}, c: {}, usb: {}, ...x }); if (!r) t('solves', false, JSON.stringify(d.parts.map(p => p.type))); return C; };
const has = (d, key, sev, inv) => { const r = E.checkAll(d), i = r.issues.find(i => i.k.includes(key) && (!sev || i.sev === sev)); return [inv ? !i : !!i, r.verdict + ': ' + r.issues.map(i => i.sev + ' ' + i.k).join('; ')]; };
const U = (pins, o) => ['uno', 'U', 0, 0, 0, { usb: true, pins, ...o }];

// --- Physics against hand calculation ---
if (want('physics')) {
{ const C = sol(mk([['supply', 'B', 0, 0, 0, { V: 9, A: 5 }], ['resistor', 'R1', 0, 0, 0, { R: 1000 }], ['resistor', 'R2', 0, 0, 0, { R: 2000 }]], ['B.+>R1.1', 'R1.2>R2.1', 'R2.2>B.-'])); near('voltage divider 6 V', C.v('R2.1', 'R2.2'), 6, 0.001); near('3 mA', C.o.R1.e.I[0], 0.003, 0.001); }
{ const C = sol(mk([['battery', 'B', 0, 0, 0, { kind: '9V block' }], ['resistor', 'R', 0, 0, 0, { R: 100 }]], ['B.+>R.1', 'R.2>B.-'])); near('battery with internal resistance', -C.o.B.src.I[0], 9.4 / (1.7 + 100 + 0.12), 0.001); }
{ // LED: compare with independent bisection
  const C = sol(mk([['supply', 'B', 0, 0, 0, { V: 5, A: 1 }], ['resistor', 'R', 0, 0, 0, { R: 220 }], ['led', 'L', 0, 0, 0, { color: 'red' }]], ['B.+>R.1', 'R.2>L.A', 'L.K>B.-'])); let a = 0, b = 0.05; const Is = 0.02 / Math.exp((1.9 - 0.16) / 0.05); for (let i = 0; i < 80; i++) { const m = (a + b) / 2; (0.05 * Math.log(m / Is + 1) + m * (220 + 8 + 0.02 + 0.18) > 5) ? b = m : a = m; } near('LED 220 Ω', C.o.L.e.I[0], a, 0.001); t('reasonable current 10–16 mA', C.o.L.e.I[0] > 0.01 && C.o.L.e.I[0] < 0.016); }
{ // MOSFET in the triode region
  const C = sol(mk([['supply', 'B', 0, 0, 0, { V: 5, A: 9 }], ['resistor', 'R', 0, 0, 0, { R: 5, W: 9 }], ['fet', 'Q', 0, 0, 0, {}]], ['B.+>R.1', 'R.2>Q.D', 'Q.S>B.-', 'B.+>Q.G'])); near('IRLZ44N ≈ 25 mΩ', C.v('Q.D', 'Q.S') / C.o.Q.e.I[0], 0.025, 0.08); }
{ // NPN as a saturated switch: Ic = 50 mA, Ib = (5-0.7)/1k
  const C = sol(mk([['supply', 'B', 0, 0, 0, { V: 5, A: 9 }], ['resistor', 'R', 0, 0, 0, { R: 100, W: 1 }], ['resistor', 'Rb', 0, 0, 0, { R: 1000 }], ['npn', 'Q', 0, 0, 0, {}]], ['B.+>R.1', 'R.2>Q.C', 'Q.E>B.-', 'B.+>Rb.1', 'Rb.2>Q.B'])); near('Ib', C.o.Q.e.I[1], 0.0043, 0.03); t('saturated', C.v('Q.C', 'Q.E') < 0.3, C.v('Q.C', 'Q.E')); near('Ic', C.o.Q.e.I[0], 0.049, 0.05); }
{ // pin per ATmega328P: about 0.5 V drop at 20 mA
  const C = sol(mk([U({}), ['resistor', 'R', 0, 0, 0, { R: 225 }]], ['U.D9>R.1', 'R.2>U.GND1']), { pins: { U: { D9: 1 } } }); near('pin HIGH 20 mA', C.o.R.e.I[0], 0.02, 0.03); }
{ const C = sol(mk([U({}, { usb: false }), ['supply', 'B', 0, 0, 0, { V: 9, A: 5 }], ['resistor', 'R', 0, 0, 0, { R: 50, W: 5 }]], ['B.+>U.VIN', 'B.->U.GND1', 'U.5V>R.1', 'R.2>U.GND2'])); near('regulator 5 V', C.v('U.5V', 'U.GND1'), 5, 0.01); near('regulator current', C.o.U.reg.I[0], 0.15, 0.03); }
{ const C = sol(mk([['supply', 'B', 0, 0, 0, { V: 12, A: 5 }], ['buck', 'X', 0, 0, 0, { V: 5 }], ['resistor', 'R', 0, 0, 0, { R: 5, W: 9 }]], ['B.+>X.IN+', 'B.->X.IN-', 'X.OUT+>R.1', 'R.2>X.OUT-'])); near('step-down: power balance', -C.o.B.src.I[0] * 12, 4.8 / 0.8, 0.06); }
{ const C = sol(mk([['supply', 'B', 0, 0, 0, { V: 5, A: 1 }], ['resistor', 'R', 0, 0, 0, { R: 1000 }], ['capacitor', 'C', 0, 0, 0, { kind: '1000 µF 16 V' }]], ['B.+>R.1', 'R.2>C.+', 'C.->B.-'])); C.net.v.fill(0); for (let i = 0; i < 200; i++) { C.solve({ dt: 0.005 }); C.stepCaps(); } near('RC after 1 time constant', C.v('C.+', 'C.-'), 5 * (1 - Math.exp(-1)), 0.02); }
}
// --- Ready-made examples ---
if (want('examples')) for (const e of EX) { const s = Date.now(), r = E.checkAll(e.make()), v = r.verdict; t('example ' + e.name, e.bad ? ['danger', 'risk', 'fail'].includes(v) : ['ok', 'risk'].includes(v), v); console.log(`\n${e.bad ? 'SHOULD FAIL' : 'SHOULD WORK'}  ${e.name}: ${v} (${r.tested} states, ${Date.now() - s} ms)`); for (const i of r.issues) console.log(`   ${i.sev.padEnd(5)} ${i.title} | ${i.what} ${i.when ? '[when ' + i.when + ']' : ''}`); }

// --- Known faults must be found, with the right severity ---
const led = (R, V = 5) => mk([['supply', 'B', 0, 0, 0, { V, A: 2 }], ['resistor', 'R', 0, 0, 0, { R }], ['led', 'L', 0, 0, 0, { color: 'red' }]], ['B.+>R.1', 'R.2>L.A', 'L.K>B.-']);
const C = [
  ['330 Ω ok', led(330), 'L|', null, 1], ['47 Ω too small', led(47), 'L|ledA', 'burn'], ['12 V on 220 Ω', led(220, 12), 'L|ledA', 'burn'],
  ['reversed LED', mk([['supply', 'B', 0, 0, 0, { V: 5, A: 1 }], ['resistor', 'R', 0, 0, 0, { R: 330 }], ['led', 'L', 0, 0, 0, { color: 'red' }]], ['B.+>R.1', 'R.2>L.K', 'L.A>B.-']), 'L|never', 'fail'],
  ['9 V straight into the 5V pin', mk([U({}, { usb: false }), ['battery', 'B', 0, 0, 0, {}]], ['B.+>U.5V', 'B.->U.GND1']), 'U|5v', 'burn'],
  ['9 V on an input', mk([U({ D2: 'in' }), ['battery', 'B', 0, 0, 0, {}]], ['B.+>U.D2', 'B.->U.GND1']), 'U|ovD2', 'burn'],
  ['9 V correctly on VIN', mk([U({}, { usb: false }), ['battery', 'B', 0, 0, 0, {}]], ['B.+>U.VIN', 'B.->U.GND1']), 'U|', null, 1],
  ['reversed on VIN', mk([U({}, { usb: false }), ['battery', 'B', 0, 0, 0, {}]], ['B.->U.VIN', 'B.+>U.GND1']), 'U|vinpol', 'burn'],
  ['battery short circuit', mk([['battery', 'B', 0, 0, 0, {}]], ['B.+>B.-']), 'B|short', 'fire'], ['shorted lithium', mk([['battery', 'B', 0, 0, 0, { kind: 'Li-ion 18650 (3.7 V)' }]], ['B.+>B.-']), 'B|short', 'fire'], ['… and the wire', mk([['battery', 'B', 0, 0, 0, { kind: 'Li-ion 18650 (3.7 V)' }]], ['B.+>B.-']), 'w:w0|w', 'fire'],
  ['adapter short circuit', mk([['adapter', 'B', 0, 0, 0, {}]], ['B.+>B.-']), 'B|short', 'fire'], ['5V to GND on the board', mk([U({})], ['U.5V>U.GND1']), 'U|usb', 'burn'],
  ['two pins against each other', mk([U({ D8: 'high', D9: 'low' })], ['U.D8>U.D9']), 'U|pinD8', 'burn'], ['two pins, both HIGH now', mk([U({ D8: 'high', D9: 'high' })], ['U.D8>U.D9']), 'U|pinD', 'burn'],
  ['reversed electrolytic', mk([['supply', 'B', 0, 0, 0, { V: 12, A: 1 }], ['capacitor', 'C', 0, 0, 0, {}]], ['B.+>C.-', 'B.->C.+']), 'C|pol', 'burn'], ['24 V on a 16 V capacitor', mk([['supply', 'B', 0, 0, 0, { V: 24, A: 1 }], ['capacitor', 'C', 0, 0, 0, {}]], ['B.+>C.+', 'B.->C.-']), 'C|V', 'burn'],
  ['hot resistor', mk([['supply', 'B', 0, 0, 0, { V: 12, A: 2 }], ['resistor', 'R', 0, 0, 0, { R: 100 }]], ['B.+>R.1', 'R.2>B.-']), 'R|P', 'burn'], ['pot turned to zero', mk([['supply', 'B', 0, 0, 0, { V: 5, A: 2 }], ['pot', 'P', 0, 0, 0, {}]], ['B.+>P.1', 'P.mid>B.-']), 'P|I', 'burn'],
  ['motor without diode', mk([U({ D9: 'high' }), ['fet', 'Q', 0, 0, 0, {}], ['resistor', 'R', 0, 0, 0, { R: 10000 }], ['motor', 'M', 0, 0, 0, {}], ['adapter', 'B', 0, 0, 0, {}]], ['U.D9>Q.G', 'Q.G>R.1', 'R.2>Q.S', 'Q.D>M.-', 'M.+>B.+', 'Q.S>B.-', 'B.->U.GND1']), 'M|fly', 'risk'],
  ['gate without pulldown', mk([U({ D9: 'high' }), ['fet', 'Q', 0, 0, 0, {}], ['motor', 'M', 0, 0, 0, {}], ['diode', 'D', 0, 0, 0, {}], ['adapter', 'B', 0, 0, 0, {}]], ['U.D9>Q.G', 'Q.D>M.-', 'M.+>B.+', 'Q.S>B.-', 'B.->U.GND1', 'D.K>M.+', 'D.A>M.-']), 'Q|float', 'risk'],
  ['reversed protection diode', mk([U({ D9: 'high' }), ['fet', 'Q', 0, 0, 0, {}], ['motor', 'M', 0, 0, 0, {}], ['diode', 'D', 0, 0, 0, {}], ['adapter', 'B', 0, 0, 0, {}]], ['U.D9>Q.G', 'Q.D>M.-', 'M.+>B.+', 'Q.S>B.-', 'B.->U.GND1', 'D.A>M.+', 'D.K>M.-']), 'D|I'],
  ['button without pullup', mk([U({ D2: 'in' }), ['button', 'K', 0, 0, 0, {}]], ['U.D2>K.1', 'K.2>U.GND1']), 'U|floatD2', 'risk'], ['button with pullup', mk([U({ D2: 'pullup' }), ['button', 'K', 0, 0, 0, {}]], ['U.D2>K.1', 'K.2>U.GND1']), 'U|', null, 1],
  ['1 MΩ pull-down does not count as floating', mk([U({ D2: 'in' }), ['resistor', 'R', 0, 0, 0, { R: 1e6 }]], ['U.D2>R.1', 'R.2>U.GND1']), 'float', null, 1],
  ['servo on USB', mk([U({ D9: 'servo' }), ['servo', 'V', 0, 0, 0, {}]], ['U.D9>V.Signal', 'U.5V>V.5V', 'U.GND1>V.GND']), 'U|usb', 'risk'], ['servo reversed', mk([['adapter', 'B', 0, 0, 0, {}], ['servo', 'V', 0, 0, 0, {}]], ['B.+>V.GND', 'B.->V.5V']), 'V|pol', 'burn'],
  ['PWM on D7', mk([U({ D7: { m: 'pwm', v: 50 } }), ['resistor', 'R', 0, 0, 0, { R: 330 }], ['led', 'L', 0, 0, 0, {}]].map(p => (p[1] === 'L' ? [...p.slice(0, 5), { color: 'red' }] : p)), ['U.D7>R.1', 'R.2>L.A', 'L.K>U.GND1']), 'U|pwmD7', 'fail'],
  ['twelve LEDs: the total limit', mk([U(Object.fromEntries([...Array(12)].map((_, i) => ['D' + (i + 2), 'high']))), ...[...Array(12)].flatMap((_, i) => [['resistor', 'R' + i, 0, 0, 0, { R: 120 }], ['led', 'L' + i, 0, 0, 0, { color: 'red' }]])], [...Array(12)].flatMap((_, i) => [`U.D${i + 2}>R${i}.1`, `R${i}.2>L${i}.A`, `L${i}.K>U.GND1`])), 'U|tot', 'burn'],
  ['heavy load on the board regulator at 12 V', mk([U({}, { usb: false }), ['adapter', 'B', 0, 0, 0, { V: 12, A: 2 }], ['resistor', 'R', 0, 0, 0, { R: 12, W: 5 }]], ['B.+>U.VIN', 'B.->U.GND1', 'U.5V>R.1', 'R.2>U.GND2']), 'U|regT', 'burn'],
  ['5 V source + USB', mk([U({}), ['adapter', 'B', 0, 0, 0, { V: 5.2 }]], ['B.+>U.5V', 'B.->U.GND1']), 'U|back', 'risk'], ['parallel batteries', mk([['battery', 'B', 0, 0, 0, {}], ['battery', 'B2', 0, 0, 0, { kind: '4×AA (6 V)' }]], ['B.+>B2.+', 'B.->B2.-']), 'B2|charge', 'fire'],
  ['fuse blows', mk([['battery', 'B', 0, 0, 0, { kind: 'Li-ion 18650 (3.7 V)' }], ['fuse', 'F', 0, 0, 0, { A: 1 }]], ['B.+>F.1', 'F.2>B.-']), 'F|blown', 'risk'], ['… and then nothing burns', mk([['battery', 'B', 0, 0, 0, { kind: 'Li-ion 18650 (3.7 V)' }], ['fuse', 'F', 0, 0, 0, { A: 1 }]], ['B.+>F.1', 'F.2>B.-']), '', 'fire', 1],
  ['motor current through a breadboard', mk([['adapter', 'B', 0, 0, 0, {}], ['rail', 'S', 0, 0, 0, {}], ['motor', 'M', 0, 0, 0, { R: 2.9 }]], ['B.+>S.p1|1.5 mm²', 'S.p2>M.+|1.5 mm²', 'M.->B.-|1.5 mm²']), 'S|I', 'risk'], ['capacitor on a pin', mk([U({ D9: 'high' }), ['capacitor', 'C', 0, 0, 0, {}]], ['U.D9>C.+', 'C.->U.GND1']), 'C|surge', 'risk'],
  ['base without resistor', mk([U({ D9: 'high' }), ['npn', 'Q', 0, 0, 0, {}]], ['U.D9>Q.B', 'Q.E>U.GND1']), 'U|pinD9', 'burn'], ['relay on an ESP32', mk([['esp32', 'U', 0, 0, 0, { usb: true, pins: { G18: 'high' } }], ['relay', 'Y', 0, 0, 0, {}]], ['U.5V>Y.VCC', 'U.GND1>Y.GND', 'U.G18>Y.IN']), 'Y|esp', 'fail'],
  ['motor on L293D', mk([U({ D2: 'high', D3: 'high', D4: 'low' }), ['adapter', 'B', 0, 0, 0, { V: 9 }], ['l293d', 'H', 0, 0, 0, {}], ['motor', 'M', 0, 0, 0, {}]], ['B.+>H.VCC2', 'B.->H.GND1', 'U.5V>H.VCC1', 'U.GND1>H.GND1', 'U.D2>H.EN12', 'U.D3>H.1A', 'U.D4>H.2A', 'H.1Y>M.+', 'H.2Y>M.-']), 'H|I', 'burn'],
];
if (want('faults')) for (const [n, d, k, s, inv] of C) { const [o, x] = has(d, k, s, inv); t(n, o, x); }

if (want('faults')) { // one of every part loose on the bench must not disturb a working circuit
  const d = EX.find(e => e.id === 'servo').make(), r = E.checkAll({ parts: [...d.parts, ...Object.keys(E.T).map((k, i) => ({ type: k, id: 'z' + i, x: 0, y: 0, rot: 0 }))], wires: d.wires }); t('loose parts on the bench', !r.bad && !r.issues.some(i => ['fire', 'burn', 'risk'].includes(i.sev)), r.bad + ' ' + r.issues.map(i => i.sev + ' ' + i.title).join('; '));
  const e = new E.Circuit({ parts: [], wires: [] }); t('empty bench', e.run({ pins: {}, c: {}, usb: {} }) && E.checkAll({ parts: [], wires: [] }).verdict === 'idle'); }

// --- Tips about what you own follow your own list ---
if (want('faults')) { const texts = d => E.checkAll(d).issues.map(i => i.fix).join(' '), irf = EX.find(e => e.id === 'f-irf').make(); E.have = {}; t('no claims about owned parts by default', !/at home/.test(texts(led(47)) + texts(irf))); const r = /Put a ([\d.]+) (k?)Ω/.exec(texts(led(47))); E.have = { values: [r[1] * (r[2] ? 1000 : 1)], irlz44n: true }; t('says so when you own the resistor', /at home/.test(texts(led(47)))); t('says so when you own the MOSFET', /at home/.test(texts(irf))); E.have = {}; }

// --- Languages: every text has a Swedish version, and circuits saved with the old Swedish names still open ---
if (want('language')) {
  const fs = require('fs'), sv = I.dict.sv, nums = s => (s.match(/\{\d+\}/g) || []).sort().join(), un = s => s.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c)), gone = [];
  for (const f of ['engine', 'draw', 'app']) for (const m of fs.readFileSync(__dirname + '/' + f + '.js', 'utf8').matchAll(/_t\('((?:[^'\\]|\\.)*)'\)/g)) if (!Object.hasOwn(sv, un(m[1]))) gone.push(f + ': ' + m[1]);
  t('every text is translated', !gone.length, gone.join(' | ')); const off = Object.keys(sv).filter(k => nums(k) !== nums(sv[k])); t('same values in both languages', !off.length, off.join(' | '));
  for (const e of EX) { I.lang = 'en'; const a = E.checkAll(e.make()); I.lang = 'sv'; const b = E.checkAll(e.make()); I.lang = 'en'; t('same verdict in both languages: ' + e.name, a.verdict === b.verdict && a.issues.map(i => i.k).join() === b.issues.map(i => i.k).join()); t('no Swedish in the English text: ' + e.name, !/[åäöÅÄÖ]/.test(JSON.stringify(a))); }
  const old = { parts: [{ type: 'batteri', id: 'B', x: 0, y: 0, typ: '9V-block' }, { type: 'motstand', id: 'R', x: 0, y: 0, R: 220 }, { type: 'pot', id: 'P', x: 0, y: 0 }, { type: 'led', id: 'L', x: 0, y: 0, farg: 'röd' }], wires: [{ id: 'w0', a: 'B.+', b: 'R.1', typ: '0,5 mm²' }, { id: 'w1', a: 'R.2', b: 'P.mitt' }] }, n = require('./legacy.js').upgrade(old);
  t('old circuits are converted', n.parts[0].type === 'battery' && n.parts[0].kind === '9V block' && n.parts[3].color === 'red' && n.wires[0].kind === '0.5 mm²' && n.wires[1].b === 'P.mid', JSON.stringify(n)); t('new circuits are left alone', JSON.stringify(require('./legacy.js').upgrade(n)) === JSON.stringify(n));
}

// --- Random circuits: the engine must never crash or silently give wrong answers ---
if (want('random')) { let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)]; let fail = 0, n = 600, tot = 0;
  const types = Object.keys(E.T); for (let k = 0; k < n; k++) { const P = []; for (let i = 0; i < 6; i++) { const ty = i ? pick(types) : 'uno', pr = JSON.parse(JSON.stringify(E.T[ty].props)); if (E.T[ty].opts) for (const o in E.T[ty].opts) pr[o] = pick(E.T[ty].opts[o]); P.push([ty, 'x' + i, 0, 0, 0, pr]); } const T = P.flatMap(p => (E.T[p[0]].board ? ['D2', 'D3', 'A0', '5V', 'GND1', 'VIN'].filter(x => E.T[p[0]].terms.includes(x)) : E.T[p[0]].terms).map(x => p[1] + '.' + x)), W = []; for (let i = 0; i < 12; i++) { const a = pick(T), b = pick(T); if (a !== b) W.push(a + '>' + b); } P[0][5].pins = { D2: 'high', D3: 'low' };
    const C = new E.Circuit(mk(P, W)); for (const st of [false, true]) { tot++; let r; try { r = C.solve({ pins: { x0: { D2: 1, D3: 0 } }, c: {}, usb: {}, stall: st }); E.diagnose(C, () => {}, () => {}); } catch (e) { r = false; console.log(e.stack.split('\n').slice(0, 3).join('\n')); } if (!r) fail++; } }
  console.log(`random circuits: ${tot - fail}/${tot} solved and verified against Kirchhoff, ${fail} gave "cannot calculate"`); t('at least 98% of random circuits solve', fail / tot < 0.02, fail); }
console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
