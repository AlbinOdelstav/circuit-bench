/* Kör: node test.js   Jämför motorn med handräknade facit och kända rätta/felaktiga kopplingar. */
const E = require('./engine.js'), { EX, mk } = require('./examples.js');
const part = process.argv[2], want = p => !part || part === p; // node test.js [fysik|exempel|fel|slump]
let ok = 0, bad = 0; const t = (n, c, x) => { c ? ok++ : (bad++, console.log('FEL  ' + n + '  ' + (x ?? ''))); };
const near = (n, a, b, tol = 0.02) => t(n, Math.abs(a - b) <= Math.abs(b) * tol + 1e-9, `fick ${a}, väntat ${b}`);
const sol = (d, x = {}) => { const C = new E.Circuit(d); const r = C.solve({ pins: {}, c: {}, usb: {}, ...x }); if (!r) t('löser', false, JSON.stringify(d.parts.map(p => p.type))); return C; };
const has = (d, key, sev, inv) => { const r = E.checkAll(d), i = r.issues.find(i => i.k.includes(key) && (!sev || i.sev === sev)); return [inv ? !i : !!i, r.verdict + ': ' + r.issues.map(i => i.sev + ' ' + i.k).join('; ')]; };
const U = (pins, o) => ['uno', 'U', 0, 0, 0, { usb: true, pins, ...o }];

// --- Fysik mot handräkning ---
if (want('fysik')) {
{ const C = sol(mk([['labb', 'B', 0, 0, 0, { V: 9, A: 5 }], ['motstand', 'R1', 0, 0, 0, { R: 1000 }], ['motstand', 'R2', 0, 0, 0, { R: 2000 }]], ['B.+>R1.1', 'R1.2>R2.1', 'R2.2>B.-'])); near('spänningsdelare 6 V', C.v('R2.1', 'R2.2'), 6, 0.001); near('3 mA', C.o.R1.e.I[0], 0.003, 0.001); }
{ const C = sol(mk([['batteri', 'B', 0, 0, 0, { typ: '9V-block' }], ['motstand', 'R', 0, 0, 0, { R: 100 }]], ['B.+>R.1', 'R.2>B.-'])); near('batteri med inre motstånd', -C.o.B.src.I[0], 9.4 / (1.7 + 100 + 0.12), 0.001); }
{ // lysdiod: jämför med oberoende intervallhalvering
  const C = sol(mk([['labb', 'B', 0, 0, 0, { V: 5, A: 1 }], ['motstand', 'R', 0, 0, 0, { R: 220 }], ['led', 'L', 0, 0, 0, { farg: 'röd' }]], ['B.+>R.1', 'R.2>L.A', 'L.K>B.-'])); let a = 0, b = 0.05; const Is = 0.02 / Math.exp((1.9 - 0.16) / 0.05); for (let i = 0; i < 80; i++) { const m = (a + b) / 2; (0.05 * Math.log(m / Is + 1) + m * (220 + 8 + 0.02 + 0.18) > 5) ? b = m : a = m; } near('lysdiod 220 Ω', C.o.L.e.I[0], a, 0.001); t('rimlig ström 10–16 mA', C.o.L.e.I[0] > 0.01 && C.o.L.e.I[0] < 0.016); }
{ // MOSFET i triodområdet
  const C = sol(mk([['labb', 'B', 0, 0, 0, { V: 5, A: 9 }], ['motstand', 'R', 0, 0, 0, { R: 5, W: 9 }], ['fet', 'Q', 0, 0, 0, {}]], ['B.+>R.1', 'R.2>Q.D', 'Q.S>B.-', 'B.+>Q.G'])); near('IRLZ44N ≈ 25 mΩ', C.v('Q.D', 'Q.S') / C.o.Q.e.I[0], 0.025, 0.08); }
{ // NPN som mättad brytare: Ic = 50 mA, Ib = (5-0,7)/1k
  const C = sol(mk([['labb', 'B', 0, 0, 0, { V: 5, A: 9 }], ['motstand', 'R', 0, 0, 0, { R: 100, W: 1 }], ['motstand', 'Rb', 0, 0, 0, { R: 1000 }], ['npn', 'Q', 0, 0, 0, {}]], ['B.+>R.1', 'R.2>Q.C', 'Q.E>B.-', 'B.+>Rb.1', 'Rb.2>Q.B'])); near('Ib', C.o.Q.e.I[1], 0.0043, 0.03); t('mättad', C.v('Q.C', 'Q.E') < 0.3, C.v('Q.C', 'Q.E')); near('Ic', C.o.Q.e.I[0], 0.049, 0.05); }
{ // pinne enligt ATmega328P: ca 0,5 V fall vid 20 mA
  const C = sol(mk([U({}), ['motstand', 'R', 0, 0, 0, { R: 225 }]], ['U.D9>R.1', 'R.2>U.GND1']), { pins: { U: { D9: 1 } } }); near('pinne HIGH 20 mA', C.o.R.e.I[0], 0.02, 0.03); }
{ const C = sol(mk([U({}, { usb: false }), ['labb', 'B', 0, 0, 0, { V: 9, A: 5 }], ['motstand', 'R', 0, 0, 0, { R: 50, W: 5 }]], ['B.+>U.VIN', 'B.->U.GND1', 'U.5V>R.1', 'R.2>U.GND2'])); near('regulator 5 V', C.v('U.5V', 'U.GND1'), 5, 0.01); near('regulatorns ström', C.o.U.reg.I[0], 0.15, 0.03); }
{ const C = sol(mk([['labb', 'B', 0, 0, 0, { V: 12, A: 5 }], ['buck', 'X', 0, 0, 0, { V: 5 }], ['motstand', 'R', 0, 0, 0, { R: 5, W: 9 }]], ['B.+>X.IN+', 'B.->X.IN-', 'X.OUT+>R.1', 'R.2>X.OUT-'])); near('step-down: effektbalans', -C.o.B.src.I[0] * 12, 4.8 / 0.8, 0.06); }
{ const C = sol(mk([['labb', 'B', 0, 0, 0, { V: 5, A: 1 }], ['motstand', 'R', 0, 0, 0, { R: 1000 }], ['kond', 'C', 0, 0, 0, { typ: '1000 µF 16 V' }]], ['B.+>R.1', 'R.2>C.+', 'C.->B.-'])); C.net.v.fill(0); for (let i = 0; i < 200; i++) { C.solve({ dt: 0.005 }); C.stepCaps(); } near('RC efter 1 tidskonstant', C.v('C.+', 'C.-'), 5 * (1 - Math.exp(-1)), 0.02); }
}
// --- Färdiga exempel ---
if (want('exempel')) for (const e of EX) { const s = Date.now(), r = E.checkAll(e.make()), v = r.verdict; t('exempel ' + e.name, e.bad ? ['danger', 'risk', 'fail'].includes(v) : ['ok', 'risk'].includes(v), v); console.log(`\n${e.bad ? 'SKA FELA' : 'SKA FUNKA'}  ${e.name}: ${v} (${r.tested} lägen, ${Date.now() - s} ms)`); for (const i of r.issues) console.log(`   ${i.sev.padEnd(5)} ${i.title} | ${i.what} ${i.when ? '[när ' + i.when + ']' : ''}`); }

// --- Kända fel ska hittas, med rätt allvar ---
const led = (R, V = 5) => mk([['labb', 'B', 0, 0, 0, { V, A: 2 }], ['motstand', 'R', 0, 0, 0, { R }], ['led', 'L', 0, 0, 0, { farg: 'röd' }]], ['B.+>R.1', 'R.2>L.A', 'L.K>B.-']);
const C = [
  ['330 Ω ok', led(330), 'L|', null, 1], ['47 Ω för litet', led(47), 'L|ledA', 'burn'], ['12 V på 220 Ω', led(220, 12), 'L|ledA', 'burn'],
  ['felvänd lysdiod', mk([['labb', 'B', 0, 0, 0, { V: 5, A: 1 }], ['motstand', 'R', 0, 0, 0, { R: 330 }], ['led', 'L', 0, 0, 0, { farg: 'röd' }]], ['B.+>R.1', 'R.2>L.K', 'L.A>B.-']), 'L|aldrig', 'fail'],
  ['9 V rakt i 5V-stiftet', mk([U({}, { usb: false }), ['batteri', 'B', 0, 0, 0, {}]], ['B.+>U.5V', 'B.->U.GND1']), 'U|5v', 'burn'],
  ['9 V på en ingång', mk([U({ D2: 'in' }), ['batteri', 'B', 0, 0, 0, {}]], ['B.+>U.D2', 'B.->U.GND1']), 'U|ovD2', 'burn'],
  ['9 V rätt på VIN', mk([U({}, { usb: false }), ['batteri', 'B', 0, 0, 0, {}]], ['B.+>U.VIN', 'B.->U.GND1']), 'U|', null, 1],
  ['omvänd på VIN', mk([U({}, { usb: false }), ['batteri', 'B', 0, 0, 0, {}]], ['B.->U.VIN', 'B.+>U.GND1']), 'U|vinpol', 'burn'],
  ['batterikortslutning', mk([['batteri', 'B', 0, 0, 0, {}]], ['B.+>B.-']), 'B|kort', 'fire'], ['litium kortsluten', mk([['batteri', 'B', 0, 0, 0, { typ: 'Li-jon 18650 (3,7 V)' }]], ['B.+>B.-']), 'B|kort', 'fire'], ['… och sladden', mk([['batteri', 'B', 0, 0, 0, { typ: 'Li-jon 18650 (3,7 V)' }]], ['B.+>B.-']), 'w:w0|w', 'fire'],
  ['adapterkortslutning', mk([['adapter', 'B', 0, 0, 0, {}]], ['B.+>B.-']), 'B|kort', 'fire'], ['5V till GND på kortet', mk([U({})], ['U.5V>U.GND1']), 'U|usb', 'burn'],
  ['två pinnar mot varandra', mk([U({ D8: 'high', D9: 'low' })], ['U.D8>U.D9']), 'U|pinD8', 'burn'], ['två pinnar, båda HIGH nu', mk([U({ D8: 'high', D9: 'high' })], ['U.D8>U.D9']), 'U|pinD', 'burn'],
  ['felvänd elektrolyt', mk([['labb', 'B', 0, 0, 0, { V: 12, A: 1 }], ['kond', 'C', 0, 0, 0, {}]], ['B.+>C.-', 'B.->C.+']), 'C|pol', 'burn'], ['24 V på 16 V-kondensator', mk([['labb', 'B', 0, 0, 0, { V: 24, A: 1 }], ['kond', 'C', 0, 0, 0, {}]], ['B.+>C.+', 'B.->C.-']), 'C|V', 'burn'],
  ['varmt motstånd', mk([['labb', 'B', 0, 0, 0, { V: 12, A: 2 }], ['motstand', 'R', 0, 0, 0, { R: 100 }]], ['B.+>R.1', 'R.2>B.-']), 'R|P', 'burn'], ['pot vriden till noll', mk([['labb', 'B', 0, 0, 0, { V: 5, A: 2 }], ['pot', 'P', 0, 0, 0, {}]], ['B.+>P.1', 'P.mitt>B.-']), 'P|I', 'burn'],
  ['motor utan diod', mk([U({ D9: 'high' }), ['fet', 'Q', 0, 0, 0, {}], ['motstand', 'R', 0, 0, 0, { R: 10000 }], ['motor', 'M', 0, 0, 0, {}], ['adapter', 'B', 0, 0, 0, {}]], ['U.D9>Q.G', 'Q.G>R.1', 'R.2>Q.S', 'Q.D>M.-', 'M.+>B.+', 'Q.S>B.-', 'B.->U.GND1']), 'M|fly', 'risk'],
  ['gate utan pulldown', mk([U({ D9: 'high' }), ['fet', 'Q', 0, 0, 0, {}], ['motor', 'M', 0, 0, 0, {}], ['diod', 'D', 0, 0, 0, {}], ['adapter', 'B', 0, 0, 0, {}]], ['U.D9>Q.G', 'Q.D>M.-', 'M.+>B.+', 'Q.S>B.-', 'B.->U.GND1', 'D.K>M.+', 'D.A>M.-']), 'Q|flyt', 'risk'],
  ['felvänd skyddsdiod', mk([U({ D9: 'high' }), ['fet', 'Q', 0, 0, 0, {}], ['motor', 'M', 0, 0, 0, {}], ['diod', 'D', 0, 0, 0, {}], ['adapter', 'B', 0, 0, 0, {}]], ['U.D9>Q.G', 'Q.D>M.-', 'M.+>B.+', 'Q.S>B.-', 'B.->U.GND1', 'D.A>M.+', 'D.K>M.-']), 'D|I'],
  ['knapp utan pullup', mk([U({ D2: 'in' }), ['knapp', 'K', 0, 0, 0, {}]], ['U.D2>K.1', 'K.2>U.GND1']), 'U|flytD2', 'risk'], ['knapp med pullup', mk([U({ D2: 'pullup' }), ['knapp', 'K', 0, 0, 0, {}]], ['U.D2>K.1', 'K.2>U.GND1']), 'U|', null, 1],
  ['1 MΩ pull-down räknas inte som flytande', mk([U({ D2: 'in' }), ['motstand', 'R', 0, 0, 0, { R: 1e6 }]], ['U.D2>R.1', 'R.2>U.GND1']), 'flyt', null, 1],
  ['servo på USB', mk([U({ D9: 'servo' }), ['servo', 'V', 0, 0, 0, {}]], ['U.D9>V.Signal', 'U.5V>V.5V', 'U.GND1>V.GND']), 'U|usb', 'risk'], ['servo felvänt', mk([['adapter', 'B', 0, 0, 0, {}], ['servo', 'V', 0, 0, 0, {}]], ['B.+>V.GND', 'B.->V.5V']), 'V|pol', 'burn'],
  ['PWM på D7', mk([U({ D7: { m: 'pwm', v: 50 } }), ['motstand', 'R', 0, 0, 0, { R: 330 }], ['led', 'L', 0, 0, 0, {}]].map(p => (p[1] === 'L' ? [...p.slice(0, 5), { farg: 'röd' }] : p)), ['U.D7>R.1', 'R.2>L.A', 'L.K>U.GND1']), 'U|pwmD7', 'fail'],
  ['tolv lysdioder: totalgränsen', mk([U(Object.fromEntries([...Array(12)].map((_, i) => ['D' + (i + 2), 'high']))), ...[...Array(12)].flatMap((_, i) => [['motstand', 'R' + i, 0, 0, 0, { R: 120 }], ['led', 'L' + i, 0, 0, 0, { farg: 'röd' }]])], [...Array(12)].flatMap((_, i) => [`U.D${i + 2}>R${i}.1`, `R${i}.2>L${i}.A`, `L${i}.K>U.GND1`])), 'U|tot', 'burn'],
  ['12 V-motor på VIN via regulator', mk([U({}, { usb: false }), ['adapter', 'B', 0, 0, 0, { V: 12, A: 2 }], ['motstand', 'R', 0, 0, 0, { R: 12, W: 5 }]], ['B.+>U.VIN', 'B.->U.GND1', 'U.5V>R.1', 'R.2>U.GND2']), 'U|regT', 'burn'],
  ['5 V-källa + USB', mk([U({}), ['adapter', 'B', 0, 0, 0, { V: 5.2 }]], ['B.+>U.5V', 'B.->U.GND1']), 'U|back', 'risk'], ['parallella batterier', mk([['batteri', 'B', 0, 0, 0, {}], ['batteri', 'B2', 0, 0, 0, { typ: '4×AA (6 V)' }]], ['B.+>B2.+', 'B.->B2.-']), 'B2|ladd', 'fire'],
  ['säkring löser', mk([['batteri', 'B', 0, 0, 0, { typ: 'Li-jon 18650 (3,7 V)' }], ['sakring', 'F', 0, 0, 0, { A: 1 }]], ['B.+>F.1', 'F.2>B.-']), 'F|blown', 'risk'], ['… och då brinner inget', mk([['batteri', 'B', 0, 0, 0, { typ: 'Li-jon 18650 (3,7 V)' }], ['sakring', 'F', 0, 0, 0, { A: 1 }]], ['B.+>F.1', 'F.2>B.-']), '', 'fire', 1],
  ['motorström genom kopplingsdäck', mk([['adapter', 'B', 0, 0, 0, {}], ['skena', 'S', 0, 0, 0, {}], ['motor', 'M', 0, 0, 0, { R: 2.9 }]], ['B.+>S.p1|1,5 mm²', 'S.p2>M.+|1,5 mm²', 'M.->B.-|1,5 mm²']), 'S|I', 'risk'], ['kondensator på pinne', mk([U({ D9: 'high' }), ['kond', 'C', 0, 0, 0, {}]], ['U.D9>C.+', 'C.->U.GND1']), 'C|stot', 'risk'],
  ['bas utan motstånd', mk([U({ D9: 'high' }), ['npn', 'Q', 0, 0, 0, {}]], ['U.D9>Q.B', 'Q.E>U.GND1']), 'U|pinD9', 'burn'], ['relä på ESP32', mk([['esp32', 'U', 0, 0, 0, { usb: true, pins: { G18: 'high' } }], ['rela', 'Y', 0, 0, 0, {}]], ['U.5V>Y.VCC', 'U.GND1>Y.GND', 'U.G18>Y.IN']), 'Y|esp', 'fail'],
  ['motor på L293D', mk([U({ D2: 'high', D3: 'high', D4: 'low' }), ['adapter', 'B', 0, 0, 0, { V: 9 }], ['l293d', 'H', 0, 0, 0, {}], ['motor', 'M', 0, 0, 0, {}]], ['B.+>H.VCC2', 'B.->H.GND1', 'U.5V>H.VCC1', 'U.GND1>H.GND1', 'U.D2>H.EN12', 'U.D3>H.1A', 'U.D4>H.2A', 'H.1Y>M.+', 'H.2Y>M.-']), 'H|I', 'burn'],
];
if (want('fel')) for (const [n, d, k, s, inv] of C) { const [o, x] = has(d, k, s, inv); t(n, o, x); }

if (want('fel')) { // en av varje del löst på bänken får inte störa en fungerande krets
  const d = EX.find(e => e.id === 'servo').make(), r = E.checkAll({ parts: [...d.parts, ...Object.keys(E.T).map((k, i) => ({ type: k, id: 'z' + i, x: 0, y: 0, rot: 0 }))], wires: d.wires }); t('lösa delar på bänken', !r.bad && !r.issues.some(i => ['fire', 'burn', 'risk'].includes(i.sev)), r.bad + ' ' + r.issues.map(i => i.sev + ' ' + i.title).join('; '));
  const e = new E.Circuit({ parts: [], wires: [] }); t('tom bänk', e.run({ pins: {}, c: {}, usb: {} }) && E.checkAll({ parts: [], wires: [] }).verdict === 'idle'); }

// --- Slumpade kretsar: motorn får aldrig krascha eller tyst ge fel svar ---
if (want('slump')) { let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)]; let fail = 0, n = 600, tot = 0;
  const types = Object.keys(E.T); for (let k = 0; k < n; k++) { const P = []; for (let i = 0; i < 6; i++) { const ty = i ? pick(types) : 'uno', pr = JSON.parse(JSON.stringify(E.T[ty].props)); if (E.T[ty].opts) for (const o in E.T[ty].opts) pr[o] = pick(E.T[ty].opts[o]); P.push([ty, 'x' + i, 0, 0, 0, pr]); } const T = P.flatMap(p => (E.T[p[0]].board ? ['D2', 'D3', 'A0', '5V', 'GND1', 'VIN'].filter(x => E.T[p[0]].terms.includes(x)) : E.T[p[0]].terms).map(x => p[1] + '.' + x)), W = []; for (let i = 0; i < 12; i++) { const a = pick(T), b = pick(T); if (a !== b) W.push(a + '>' + b); } P[0][5].pins = { D2: 'high', D3: 'low' };
    const C = new E.Circuit(mk(P, W)); for (const st of [false, true]) { tot++; let r; try { r = C.solve({ pins: { x0: { D2: 1, D3: 0 } }, c: {}, usb: {}, stall: st }); E.diagnose(C, () => {}, () => {}); } catch (e) { r = false; console.log(e.stack.split('\n').slice(0, 3).join('\n')); } if (!r) fail++; } }
  console.log(`slumpkretsar: ${tot - fail}/${tot} lösta och kontrollerade mot Kirchhoff, ${fail} gav "kan inte räkna"`); t('minst 98 % av slumpkretsarna löses', fail / tot < 0.02, fail); }
console.log(`\n${ok} rätt, ${bad} fel`); process.exit(bad ? 1 : 0);
