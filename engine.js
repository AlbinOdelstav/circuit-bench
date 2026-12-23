/* Circuit Bench: calculation engine. Plain JavaScript without a DOM, so it can be tested in Node (see test.js).

   How it works:
   1. compile() turns the circuit into electrical elements between nodes. Wires are resistors too, so the current in every wire is known.
   2. solve() solves Kirchhoff's current law in every node with Newton iteration (nonlinear diodes, transistors, current-limited sources).
      The result is always verified: the currents in each node must sum to zero. Otherwise the answer is "cannot calculate".
   3. diagnose() compares each part's current, voltage and power with its limits.
   4. check() repeats 2-3 for other button positions, pins HIGH/LOW, stalled motors, USB in/out and the board starting up. */
(function (root) {
'use strict';
const I18n = root.I18n || require('./i18n.js'), { t: _t } = I18n; if (typeof module !== 'undefined') require('./sv.js');

const RANK = { fire: 5, burn: 4, risk: 3, fail: 2, tip: 1 };
const num = (x, d) => { const a = Math.abs(x); const s = x.toFixed(d ?? (a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 2)); return (s.includes('.') ? s.replace(/\.?0+$/, '') : s).replace('.', I18n.lang === 'sv' ? ',' : '.').replace('-', '−'); };
const fA = i => Math.abs(i) >= 0.9995 ? num(i) + ' A' : Math.abs(i) >= 0.000995 ? num(i * 1000, Math.abs(i) < 0.01 ? 1 : 0) + ' mA' : Math.abs(i) < 5e-7 ? '0 mA' : num(i * 1e6, 0) + ' µA';
const fV = v => num(Math.abs(v) < 0.005 ? 0 : v) + ' V';
const fW = p => Math.abs(p) >= 0.9995 ? num(p) + ' W' : num(p * 1000, 0) + ' mW';
const fR = r => r >= 1e6 ? num(r / 1e6) + ' MΩ' : r >= 1e3 ? num(r / 1e3) + ' kΩ' : num(r) + ' Ω';
const fT = t => t > 300 ? _t('over 300 °C') : _t('about ') + Math.round(t) + ' °C';
const TA = 30; // assumed air temperature around the parts, °C

/* ---------- Elements: ev(e, v) fills e.I (current into the element per pin) and e.J (derivatives) ---------- */
const EV = {
  R(e, v) { const i = e.g * (v[0] - v[1]); two(e, i, e.g); },
  // Voltage source with internal resistance, current limit and optional reverse blocking. Pins: [plus, minus]
  SRC(e, v) {
    const g0 = 1 / e.R, x = (e.E - (v[0] - v[1])) * g0; let i, g;
    if (e.off) { i = 0; g = 1e-9; i = -(v[0] - v[1]) * g; }
    else {
      const m = region(e, e.uni && x < 0 ? -1 : x > e.lim ? 1 : 0);
      if (m < 0) { g = 1e-7; i = x * g / g0; } else if (m > 0) { g = 1e-3; i = e.lim + (x - e.lim) * g / g0; } else { i = x; g = g0; }
    }
    two(e, -i, g);
  },
  D(e, v) {
    const vd = v[0] - v[1], x = e.lin(vd); two(e, x[0], x[1]);
  },
  // Linear regulator. Pins: [in, out, ground]
  REG(e, v) {
    const drop = v[0] - e.drop - v[1], set = e.V - (v[1] - v[2]), g0 = 1 / e.R; let i, d;
    const inDrop = drop < set, x = (inDrop ? drop : set) * g0;
    const m = region(e, x < 0 ? -1 : x > e.lim ? 1 : 0);
    if (m < 0) { d = 1e-9; i = x * d / g0; }
    else if (m > 0) { d = 1e-3; i = e.lim + (x - e.lim) * d / g0; }
    else { i = x; d = g0; }
    e.I = [i, -i, 0]; e.J = inDrop ? [d, -d, 0, -d, d, 0, 0, 0, 0] : [0, -d, d, 0, d, -d, 0, 0, 0];
  },
  // Bridge stage in a driver: conducts from pin 0 to 1 when the voltage exceeds e.v
  DROP(e, v) { const x = v[0] - v[1] - e.v; if (e.off || x < 0) two(e, 1e-9 * (v[0] - v[1]), 1e-9); else two(e, x / e.R + 1e-9 * (v[0] - v[1]), 1 / e.R); },
  // Motor. Turning: draws i0 (load). Stalled: plain resistance
  MOT(e, v) {
    const x = v[0] - v[1], a = Math.abs(x), v0 = e.i0 * e.R;
    const m = e.stall ? 0 : region(e, a <= v0 ? 0 : Math.sign(x));
    if (!m) two(e, x / e.R, 1 / e.R); else two(e, m * (e.i0 + (m * x - v0) * e.gs), e.gs);
  },
  // N-channel MOSFET. Pins: [D, G, S]
  MOS(e, v) {
    const rev = v[0] < v[2], D = rev ? 2 : 0, S = rev ? 0 : 2, vds = v[D] - v[S], ov = v[1] - v[S] - e.Vth;
    let i = 1e-9 * vds, gm = 0, gd = 1e-9;
    if (ov > 0) {
      const l = 1 + 0.01 * vds;
      if (vds < ov) { const b = e.K * (ov * vds - vds * vds / 2); i += b * l; gm = e.K * vds * l; gd += e.K * (ov - vds) * l + b * 0.01; }
      else { const b = e.K / 2 * ov * ov; i += b * l; gm = e.K * ov * l; gd += b * 0.01; }
    }
    e.I = [0, 0, 0]; e.I[D] = i; e.I[S] = -i; const J = e.J = new Array(9).fill(0);
    J[D * 3 + D] = gd; J[D * 3 + 1] = gm; J[D * 3 + S] = -gd - gm; J[S * 3 + D] = -gd; J[S * 3 + 1] = -gm; J[S * 3 + S] = gd + gm;
  },
  // NPN. Pins: [C, B, E]
  BJT(e, v) {
    const f = e.be.lin(v[1] - v[2]), r = e.bc.lin(v[1] - v[0]), ic = f[0] - r[0] * (1 + 1 / e.br), ib = f[0] / e.bf + r[0] / e.br;
    e.I = [ic, ib, -ic - ib]; const gf = f[1], gr = r[1], a = 1 + 1 / e.br;
    // d ic: b: gf - a gr, e: -gf, c: a gr ; d ib: b: gf/bf + gr/br, e: -gf/bf, c: -gr/br
    const c = [a * gr, gf - a * gr, -gf], b = [-gr / e.br, gf / e.bf + gr / e.br, -gf / e.bf];
    e.J = [...c, ...b, -c[0] - b[0], -c[1] - b[1], -c[2] - b[2]];
  },
  // Light-controlled current source (phototransistor, optocoupler). Pins: [C, E]
  PH(e, v) { const x = v[0] - v[1], t = Math.tanh(x / 0.15); if (x < 0) two(e, 1e-9 * x, 1e-9); else two(e, e.i * t + 1e-9 * x, e.i * (1 - t * t) / 0.15 + 1e-9); },
  CUR(e, v) { const x = v[0] - v[1], t = Math.tanh(x / 0.5); two(e, e.i * t, e.i * (1 - t * t) / 0.5 + 1e-9); },
  CAP(e, v) { const x = v[0] - v[1], g = e.dt ? e.C / e.dt : 1e-8; two(e, e.dt ? g * (x - e.v0) : g * x, g); }
};
// Sources have three regions: blocking, regulating, limiting. Never jump directly between the extremes, or the iteration can get stuck in a loop
function region(e, n) { if (e.free) return n; const r = e.m === null || Math.abs(n - e.m) === 2 ? 0 : n; e.skip = r !== n; e.m = r; return r; }
function two(e, i, g) { e.I = [i, -i]; e.J = [g, -g, -g, g]; }

/* Diode junction using the SPICE method for limiting the step (pnjlim) */
class Junction {
  constructor(vf, at, nvt) { this.n = nvt; this.Is = at / Math.exp(vf / nvt); this.vc = nvt * Math.log(nvt / (1.4142 * this.Is)); this.v = 0; this.lim = false; this.free = false; }
  lin(vn) {
    let vd = vn; const n = this.n; this.lim = false;
    if (!this.free && vd > this.vc && Math.abs(vd - this.v) > 2 * n) {
      if (this.v > 0) { const a = 1 + (vd - this.v) / n; vd = a > 0 ? this.v + n * Math.log(a) : this.vc; } else vd = n * Math.log(Math.max(vd / n, 1.0001));
      this.lim = Math.abs(vd - vn) > 1e-6;
    }
    this.v = vd; const x = Math.min(vd / n, 200), ex = Math.exp(x), g = Math.max(this.Is * ex / n, 1e-12), i = this.Is * (ex - 1);
    return [i + g * (vn - vd), g + 0];
  }
}

/* ---------- The net and the solver ---------- */
class Net {
  constructor() { this.names = new Map(); this.n = 0; this.els = []; this.junc = []; }
  node(name) { let i = this.names.get(name); if (i === undefined) { i = this.n++; this.names.set(name, i); } return i; }
  add(t, nodes, props, owner, tag) {
    const e = Object.assign({ t, n: nodes.map(x => typeof x === 'number' ? x : this.node(x)), I: [], J: [], ow: owner, tag }, t === 'SRC' || t === 'REG' || t === 'MOT' ? { m: null } : {}, props); this.els.push(e); return e;
  }
  diode(a, k, vf, at, nvt, rs, owner, tag) {
    const m = this.n++; const j = new Junction(vf - at * rs, at, nvt); this.junc.push(j);
    const e = this.add('D', [a, m], { lin: x => j.lin(x) }, owner, tag); this.add('R', [m, k], { g: 1 / rs }, owner, tag + '-rs'); e.full = [e.n[0], typeof k === 'number' ? k : this.node(k)]; return e;
  }
  order() {
    const n = this.n, adj = Array.from({ length: n }, () => new Set());
    for (const e of this.els) for (const a of e.n) for (const b of e.n) if (a !== b) adj[a].add(b);
    // Parts with no conducting connection to the rest get their own weak reference (10 MΩ). A single point per island, so no current can flow there
    this.ref = []; const seen = new Uint8Array(n); for (let i = 0; i < n; i++) if (!seen[i]) { this.ref.push(i); const st = [i]; seen[i] = 1; while (st.length) for (const j of adj[st.pop()]) if (!seen[j]) { seen[j] = 1; st.push(j); } }
    const left = new Set(adj.keys()), seq = [], nb = [];
    while (left.size) {
      let k = -1, best = 1e9; for (const i of left) if (adj[i].size < best) { best = adj[i].size; k = i; if (best <= 1) break; }
      const N = [...adj[k]]; for (const a of N) { adj[a].delete(k); for (const b of N) if (a !== b) adj[a].add(b); }
      left.delete(k); seq.push(k); nb.push(N);
    }
    this.seq = seq; this.nb = nb; this.A = new Float64Array(n * n); this.v = new Float64Array(n); this.gnd = this.gnd ?? 0;
  }
  factor() {
    const { A, n, seq, nb } = this;
    for (let q = 0; q < n; q++) { const k = seq[q], N = nb[q], p = A[k * n + k]; for (const i of N) { const f = A[i * n + k] /= p; if (f) for (const j of N) A[i * n + j] -= f * A[k * n + j]; } }
  }
  back(b) {
    const { A, n, seq, nb } = this;
    for (let q = 0; q < n; q++) { const k = seq[q], x = b[k]; if (x) for (const i of nb[q]) b[i] -= A[i * n + k] * x; }
    for (let q = n - 1; q >= 0; q--) { const k = seq[q]; let x = b[k]; for (const j of nb[q]) x -= A[k * n + j] * b[j]; b[k] = x / A[k * n + k]; }
    return b;
  }
  // Fallback for hard circuits: start with extra leakage in every node and step it down to zero
  homotopy() { this.v.fill(0); for (const j of this.junc) j.v = 0; for (const g of [1, 0.1, 0.01, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7]) this.newton(g, true); return this.newton(0, true); }
  // Second fallback, for sources that take turns (for example USB and a regulator with nearly the same voltage): let the voltages
  // creep towards the answer, as if every node had a capacitor. Each step stays close to the previous one, so nothing jumps back and forth
  creep() {
    this.v.fill(0); for (const j of this.junc) j.v = 0; for (const e of this.els) if (e.m !== undefined) e.m = null; let g = 10, k = 0;
    while (g > 1e-7 && k++ < 90) { const v0 = this.v.slice(), m0 = this.els.map(e => e.m), j0 = this.junc.map(j => j.v); if (this.newton(g, true, v0)) g /= 3; else { this.v.set(v0); this.els.forEach((e, i) => { if (e.m !== undefined) e.m = m0[i]; }); this.junc.forEach((j, i) => { j.v = j0[i]; }); g *= 2; } }
    return this.newton(0, true);
  }
  newton(shunt = 0, warm = false, pull = null) {
    const n = this.n, A = this.A, b = new Float64Array(n); let v = this.v; const loc = [0, 0, 0];
    for (const j of this.junc) j.free = false; for (const e of this.els) if (e.m !== undefined) { if (!warm) e.m = null; e.free = false; e.skip = false; }
    for (let it = 0; it < 120; it++) {
      A.fill(0); b.fill(0); for (let i = 0; i < n; i++) A[i * n + i] = 1e-9 + shunt; if (pull) for (let i = 0; i < n; i++) b[i] = shunt * pull[i]; A[this.gnd * n + this.gnd] += 1; for (const i of this.ref) A[i * n + i] += 1e-7;
      for (const e of this.els) {
        const m = e.n.length; for (let r = 0; r < m; r++) loc[r] = v[e.n[r]]; EV[e.t](e, loc);
        for (let r = 0; r < m; r++) { const R = e.n[r]; let s = -e.I[r]; for (let c = 0; c < m; c++) { const J = e.J[r * m + c]; A[R * n + e.n[c]] += J; s += J * loc[c]; } b[R] += s; }
      }
      const lim = this.junc.some(j => j.lim) || this.els.some(e => e.skip && e.m !== undefined); this.factor(); this.back(b);
      let d = 0; for (let i = 0; i < n; i++) d = Math.max(d, Math.abs(b[i] - v[i])); if (!isFinite(d)) return false;
      const k = it > 60 ? 0.35 : it > 25 ? 0.7 : 1; for (let i = 0; i < n; i++) v[i] += k * (b[i] - v[i]);
      if ((d < 1e-7 || (it > 40 && d < 1e-4)) && !lim) break; if (it === 119) return false;
    }
    if (shunt) return true;
    // Independent check: Kirchhoff's current law in every node using the real (not linearized) curves
    const s = new Float64Array(n); let big = 0; for (const j of this.junc) j.free = true; for (const e of this.els) e.free = true;
    for (const e of this.els) { const m = e.n.length; for (let r = 0; r < m; r++) loc[r] = v[e.n[r]]; EV[e.t](e, loc); for (let r = 0; r < m; r++) { s[e.n[r]] += e.I[r]; big = Math.max(big, Math.abs(e.I[r])); } }
    for (let i = 0; i < n; i++) if (i !== this.gnd && Math.abs(s[i] + (this.ref.includes(i) ? 1.01e-7 : 1e-9) * v[i]) > 2e-6 + 1e-5 * big) return false;
    return true;
  }
  // How much the voltage between two nodes changes per ampere (differential resistance)
  z(a, c) { const b = new Float64Array(this.n); b[a] += 1; if (c !== undefined) b[c] -= 1; this.back(b); return Math.abs(b[a] - (c !== undefined ? b[c] : 0)); }
}

/* ---------- Boards ---------- */
const seqPins = (p, a, b) => Array.from({ length: b - a + 1 }, (_, i) => p + (a + i));
const UNO_D = seqPins('D', 0, 13), UNO_A = seqPins('A', 0, 5);
const ESP = ['36', '39', '34', '35', '32', '33', '25', '26', '27', '14', '12', '13', '23', '22', '1', '3', '21', '19', '18', '5', '17', '16', '4', '2', '15'].map(x => 'G' + x);
const BOARDS = {
  uno: { name: 'Arduino Uno R3', io: [...UNO_D, ...UNO_A], pwm: ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'], ana: UNO_A, sda: 'A4', scl: 'A5', gnds: ['GND1', 'GND2', 'GND3'], jack: 1, L: 5, self: 0.05, usbBi: 1, regLim: 1, th: 55, v3: 0.05, ro: 25, pin: 0.04, rec: 0.02, tot: 0.2, pu: 35e3 },
  nano: { name: 'Arduino Nano', io: [...UNO_D, ...UNO_A, 'A6', 'A7'], pwm: ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'], ana: [...UNO_A, 'A6', 'A7'], noOut: ['A6', 'A7'], sda: 'A4', scl: 'A5', gnds: ['GND1', 'GND2'], L: 5, self: 0.03, regLim: 0.8, th: 90, v3: 0.05, ro: 25, pin: 0.04, rec: 0.02, tot: 0.2, pu: 35e3 },
  mega: { name: 'Arduino Mega 2560', io: [...seqPins('D', 0, 53), ...seqPins('A', 0, 15)], pwm: [...seqPins('D', 2, 13), 'D44', 'D45', 'D46'], ana: seqPins('A', 0, 15), sda: 'D20', scl: 'D21', gnds: ['GND1', 'GND2', 'GND3', 'GND4', 'GND5'], jack: 1, L: 5, self: 0.075, usbBi: 1, regLim: 1, th: 55, v3: 0.05, ro: 25, pin: 0.04, rec: 0.02, tot: 0.2, pu: 35e3 },
  esp32: { name: 'ESP32 DevKit V1', io: ESP, pwm: ESP.filter(p => !['G34', 'G35', 'G36', 'G39'].includes(p)), ana: ['G36', 'G39', 'G34', 'G35', 'G32', 'G33', 'G25', 'G26', 'G27', 'G14', 'G12', 'G13', 'G4', 'G2', 'G15'], noOut: ['G34', 'G35', 'G36', 'G39'], sda: 'G21', scl: 'G22', gnds: ['GND1', 'GND2'], L: 3.3, self: 0.1, peak: 0.35, regLim: 0.8, th: 80, v3: 0.35, ro: 30, pin: 0.04, rec: 0.02, tot: 1.2, pu: 45e3, strap: ['G2', 'G5', 'G12', 'G15'], adc2: ['G25', 'G26', 'G27', 'G14', 'G12', 'G13', 'G4', 'G2', 'G15'] }
};
const isOut = m => m && !['in', 'pullup'].includes(m);

function buildBoard(B) {
  return (c, p) => {
    const N = c.net, id = p.id, t = x => id + '.' + x, g = N.node(t('#g')), L = N.node(t('#L')), o = {};
    for (const x of B.gnds) if (c.used(t(x))) N.add('R', [t(x), g], { g: 100 }, id, 'gnd:' + x);
    const esp = B.L < 4, v5 = esp ? N.node(t('#5')) : L, v3 = esp ? L : N.node(t('#3'));
    if (c.used(t('5V'))) o.p5 = N.add('R', [v5, t('5V')], { g: 100 }, id, '5V');
    if (c.used(t('3V3'))) o.p3 = N.add('R', [v3, t('3V3')], { g: 100 }, id, '3V3');
    if (!esp) {
      const vin = N.node(t('#vin')); o.vin = vin; if (c.used(t('VIN'))) N.add('R', [t('VIN'), vin], { g: 100 }, id, 'VIN');
      if (B.jack) { if (c.used(t('J+'))) N.diode(t('J+'), vin, 0.85, 0.5, 0.05, 0.1, id, 'jack'); if (c.used(t('J-'))) N.add('R', [t('J-'), g], { g: 100 }, id, 'gnd:J-'); }
      o.reg = N.add('REG', [vin, v5, g], { V: 5, R: 0.05, lim: B.regLim * 1.3, drop: 1.1 }, id, 'reg');
      N.add('REG', [v5, v3, g], { V: 3.3, R: 0.2, lim: 0.25, drop: 0.2 }, id, 'reg3');
      N.diode(g, vin, 0.9, 1, 0.05, 0.1, id, 'rev');
    } else o.reg = N.add('REG', [v5, v3, g], { V: 3.3, R: 0.1, lim: 1, drop: 1.1 }, id, 'reg');
    o.usb = N.add('SRC', [v5, g], { E: 5, R: 0.3, lim: 1.5, uni: !B.usbBi }, id, 'usb');
    N.diode(g, v5, 0.9, 1, 0.05, 0.1, id, 'rev'); if (esp) N.diode(g, v3, 0.9, 1, 0.05, 0.1, id, 'rev');
    o.self = N.add('R', [L, g], { g: B.self / B.L }, id, 'self');
    o.pins = {};
    for (const x of B.io) if (c.used(t(x))) {
      const n = N.node(t(x));
      o.pins[x] = { n, hi: N.add('R', [L, n], { g: 1e-10 }, id, 'pin:' + x), lo: N.add('R', [n, g], { g: 1e-10 }, id, 'pin:' + x), up: N.diode(n, L, 0.6, 0.001, 0.04, 5, id, 'clamp:' + x), dn: N.diode(g, n, 0.6, 0.001, 0.04, 5, id, 'clamp:' + x) };
    }
    o.g = g; o.L = L; o.v5 = v5; o.v3 = v3; o.B = B;
    o.set = x => {
      const s = x.s; if (s.alive === undefined) s.alive = true;
      o.usb.off = !x.usb(p); const viaVin = B.usbBi && s.vin; o.usb.uni = !B.usbBi || viaVin; o.usb.E = viaVin ? 4.4 : B.usbBi ? 5 : 4.7;
      o.self.g = (x.stall && B.peak ? B.peak : B.self) / B.L;
      for (const k in o.pins) { const d = s.alive ? x.pin(p, k) : null, q = o.pins[k], G = 1 / B.ro; q.d = d; q.hi.g = d === 1 ? G : d === 'pu' ? 1 / B.pu : 1e-10; q.lo.g = d === 0 ? G : 1e-10; }
    };
    o.post = (v, s) => {
      const vl = v[L] - v[g], a = vl > (B.L < 4 ? 2.7 : 2.7) + (s.alive ? 0 : 0.2), vi = !esp && v[o.vin] - v[g] > 6.6; const ch = a !== s.alive || (!!s.vin !== vi); if (a !== s.alive) s.flip = 'alive'; s.alive = a; s.vin = vi; return ch;
    };
    return o;
  };
}

/* ---------- Parts ---------- */
const LEDS = { 'red': 1.9, 'yellow': 2.0, 'green': 2.1, 'blue': 3.1, 'white': 3.1 };
const led = (c, p, a, k, vf, tag) => c.net.diode(p.id + '.' + a, p.id + '.' + k, vf, 0.02, 0.05, 8, p.id, tag);
const OPEN = 1e-11;
const BATT = {
  '9V block': { E: 9.4, R: 1.7, ok: 0.3, max: 1, mAh: 500, cell: 'alkaline' }, '6×AA (9 V)': { E: 9.5, R: 0.9, ok: 1, max: 2.5, mAh: 2200, cell: 'alkaline' }, '4×AA (6 V)': { E: 6.3, R: 0.6, ok: 1, max: 2.5, mAh: 2200, cell: 'alkaline' },
  '3×AA (4.5 V)': { E: 4.75, R: 0.45, ok: 1, max: 2.5, mAh: 2200, cell: 'alkaline' }, 'Li-ion 18650 (3.7 V)': { E: 4.15, R: 0.06, ok: 4, max: 8, mAh: 2500, cell: 'lithium', li: 1 }, '2S LiPo (7.4 V)': { E: 8.35, R: 0.05, ok: 10, max: 20, mAh: 1500, cell: 'lithium', li: 1 }
};
const CAPS = { '100 nF ceramic': { C: 1e-7, V: 50 }, '10 µF 25 V': { C: 1e-5, V: 25, pol: 1 }, '100 µF 16 V': { C: 1e-4, V: 16, pol: 1 }, '470 µF 16 V': { C: 4.7e-4, V: 16, pol: 1 }, '1000 µF 16 V': { C: 1e-3, V: 16, pol: 1 }, '1000 µF 6.3 V': { C: 1e-3, V: 6.3, pol: 1 } };
const DIOD = { '1N4007': { vf: 0.78, at: 0.1, rs: 0.1, max: 1, vr: 1000 }, '1N5819': { vf: 0.33, at: 0.1, rs: 0.12, max: 1, vr: 40 } };
const FETS = { 'IRLZ44N': { Vth: 2, K: 13.3, vgs: 16, vds: 55, id: 41, tj: 175, von: 4, logic: 1 }, 'IRF520': { Vth: 3.5, K: 0.6, vgs: 20, vds: 100, id: 9.2, tj: 175, von: 10 } };
const MOTORS = { 'TT gear motor (3–6 V)': { V: 6, R: 4, i0: 0.2, min: 2, max: 6.6, dead: 9 }, 'DC motor 6/9 V': { V: 9, R: 9, i0: 0.12, min: 3, max: 9.9, dead: 14 }, 'N20 gear motor 6 V': { V: 6, R: 8, i0: 0.08, min: 2, max: 6.6, dead: 9 }, '12 V motor (775 type)': { V: 12, R: 0.8, i0: 1.2, min: 5, max: 13.5, dead: 20 } };
const CABLE = { 'Dupont (AWG28)': { r: 0.06, ok: 1, max: 3 }, '0.5 mm²': { r: 0.015, ok: 3, max: 8 }, '1.5 mm²': { r: 0.005, ok: 10, max: 16 } };
const modR = (c, p, a, b, i, v, tag) => { const id = p.id + '.'; c.net.diode(id + b, id + a, 0.9, 0.5, 0.05, 0.3, p.id, 'rev'); return c.net.add('R', [id + a, id + b], { g: i / v, on: i / v }, p.id, tag || 'load'); };
const sw = (c, p, a, b, tag) => c.net.add('R', [p.id + '.' + a, p.id + '.' + b], { g: OPEN }, p.id, tag || 'contact');

const T = {};
const def = (id, o) => { T[id] = o; };
for (const k in BOARDS) def(k, { name: BOARDS[k].name, cat: 'Boards', board: BOARDS[k], pre: 'Board', terms: [...BOARDS[k].io, ...BOARDS[k].gnds, '5V', '3V3', ...(k === 'esp32' ? [] : ['VIN']), ...(BOARDS[k].jack ? ['J+', 'J-'] : [])], props: { usb: true, pins: {}, rules: [], excl: false }, build: buildBoard(BOARDS[k]) });

def('battery', { name: 'Battery', cat: 'Power', src: 1, terms: ['+', '-'], props: { kind: '9V block' }, opts: { kind: Object.keys(BATT) },
  build(c, p) { const b = BATT[p.kind]; const e = c.net.add('SRC', [p.id + '.+', p.id + '.-'], { E: b.E, R: b.R, lim: 1e4 }, p.id, 'src'); return { src: e, spec: b, V: b.E, set(x) { e.E = b.E * x.low; e.R = b.R * (1 + 4 * (1 - x.low)); } }; } }); // a drained battery has lower voltage and higher internal resistance
def('adapter', { name: 'Power adapter', cat: 'Power', src: 1, terms: ['+', '-'], props: { V: 5, A: 3 },
  build(c, p) { const e = c.net.add('SRC', [p.id + '.+', p.id + '.-'], { E: +p.V, R: 0.03, lim: p.A * 1.3, uni: 1 }, p.id, 'src'); return { src: e, V: +p.V }; } });
def('supply', { name: 'Bench supply', cat: 'Power', src: 1, terms: ['+', '-'], props: { V: 5, A: 0.5 },
  build(c, p) { const e = c.net.add('SRC', [p.id + '.+', p.id + '.-'], { E: +p.V, R: 0.02, lim: +p.A, uni: 1 }, p.id, 'src'); return { src: e, V: +p.V }; } });
def('buck', { name: 'LM2596 step-down', cat: 'Power', terms: ['IN+', 'IN-', 'OUT+', 'OUT-'], props: { V: 5 }, need: ['IN+', 'IN-', 'OUT+'],
  build(c, p) {
    const i = p.id + '.', N = c.net; N.add('R', [i + 'IN-', i + 'OUT-'], { g: 100 }, p.id, 'gnd'); const o = N.add('SRC', [i + 'OUT+', i + 'OUT-'], { E: +p.V, R: 0.05, lim: 3, uni: 1 }, p.id, 'ut'), q = N.add('CUR', [i + 'IN+', i + 'IN-'], { i: 0.005 }, p.id, 'in'); N.diode(i + 'IN-', i + 'IN+', 0.9, 1, 0.05, 0.1, p.id, 'rev');
    return { out: o, inn: q, set(x) { const s = x.s; s.i ??= 0.005; s.E ??= +p.V; o.E = Math.max(0, s.E); q.i = s.i; }, post(v, s) { const vi = v[q.n[0]] - v[q.n[1]], E = Math.max(0, Math.min(+p.V, vi - 1.2)), I = -o.I[0], vo = v[o.n[0]] - v[o.n[1]], ni = vi > 3 ? 0.005 + Math.max(0, I * vo) / 0.8 / vi : 0; const ch = Math.abs(ni - s.i) > 0.002 + 0.01 * s.i || Math.abs(E - s.E) > 0.02; s.i += (ni - s.i) * 0.7; s.E += (E - s.E) * 0.8; return ch; } };
  } });
def('v7805', { name: '7805 regulator', cat: 'Power', terms: ['IN', 'GND', 'OUT'], props: {}, need: ['IN', 'GND', 'OUT'],
  build(c, p) { const i = p.id + '.'; const r = c.net.add('REG', [i + 'IN', i + 'OUT', i + 'GND'], { V: 5, R: 0.03, lim: 1.8, drop: 2 }, p.id, 'reg'); c.net.add('R', [i + 'IN', i + 'GND'], { g: 0.0005 }, p.id, 'custom'); c.net.diode(i + 'GND', i + 'IN', 0.9, 1, 0.05, 0.1, p.id, 'rev'); return { reg: r }; } });
// Fast 5×20 mm fuse: holds for an hour at 1.5 times its rating and up to 30 min at 2.1 times. Only from 2.75 times is it sure to blow within seconds
def('fuse', { name: 'Fuse', cat: 'Power', terms: ['1', '2'], props: { A: 1 },
  build(c, p) { const e = sw(c, p, '1', '2', 'fuse'); return { e, set(x) { e.g = x.s.blown ? OPEN : 1 / Math.max(0.02, 0.1 / p.A); }, post(v, s) { if (!s.blown && Math.abs(e.I[0]) > p.A * 2.75) { s.blown = Math.abs(e.I[0]); return true; } } }; } });

def('resistor', { name: 'Resistor', cat: 'Basics', terms: ['1', '2'], props: { R: 220, W: 0.25 },
  build(c, p) { return { e: c.net.add('R', [p.id + '.1', p.id + '.2'], { g: 1 / Math.max(0.1, +p.R) }, p.id, 'R') }; } });
def('pot', { name: 'Potentiometer', cat: 'Basics', terms: ['1', 'mid', '2'], props: { R: 10000, pos: 50 }, ctl: 'pos', vals: [0, 100],
  build(c, p) { const i = p.id + '.', a = c.net.add('R', [i + '1', i + 'mid'], { g: 1 }, p.id, 'a'), b = c.net.add('R', [i + 'mid', i + '2'], { g: 1 }, p.id, 'b'); return { a, b, set(x) { const k = x.c(p) / 100; a.g = 1 / (2 + p.R * k); b.g = 1 / (2 + p.R * (1 - k)); } }; } });
def('capacitor', { name: 'Capacitor', cat: 'Basics', terms: ['+', '-'], props: { kind: '100 µF 16 V' }, opts: { kind: Object.keys(CAPS) },
  build(c, p) { const s = CAPS[p.kind]; return { spec: s, e: c.net.add('CAP', [p.id + '.+', p.id + '.-'], { C: s.C, v0: 0 }, p.id, 'C') }; } });
def('diode', { name: 'Diode', cat: 'Basics', terms: ['A', 'K'], props: { kind: '1N4007' }, opts: { kind: Object.keys(DIOD) },
  build(c, p) { const s = DIOD[p.kind]; return { spec: s, e: c.net.diode(p.id + '.A', p.id + '.K', s.vf, s.at, 0.045, s.rs, p.id, 'D') }; } });
def('rail', { name: 'Rail', cat: 'Basics', terms: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'], props: { kind: 'Breadboard' }, opts: { kind: ['Breadboard', 'Soldered / screw terminal'] },
  build(c, p) { for (const r of 'pm') for (let k = 1; k <= 8; k++) if (c.used(p.id + '.' + r + k)) c.net.add('R', [p.id + '.' + r + k, p.id + '.#' + r], { g: 200 }, p.id, 'rail:' + r); return { holes: c.net.els.filter(e => e.ow === p.id) }; } });

def('led', { name: 'LED', cat: 'Light and sound', terms: ['A', 'K'], props: { color: 'red' }, opts: { color: Object.keys(LEDS) }, build(c, p) { return { e: led(c, p, 'A', 'K', LEDS[p.color], 'led') }; } });
def('rgb', { name: 'RGB LED', cat: 'Light and sound', terms: ['R', 'K', 'G', 'B'], props: {}, build(c, p) { return { R: led(c, p, 'R', 'K', 1.95, 'red'), G: led(c, p, 'G', 'K', 3, 'green'), B: led(c, p, 'B', 'K', 3.1, 'blue') }; } });
def('neo', { name: 'WS2812 strip', cat: 'Light and sound', terms: ['5V', 'DIN', 'GND'], need: ['5V', 'DIN', 'GND'], props: { n: 8, light: 100 }, sig: { DIN: 'GND' },
  build(c, p) { return { e: modR(c, p, '5V', 'GND', p.n * (0.001 + 0.059 * p.light / 100), 5) }; } });
def('piezo', { name: 'Piezo', cat: 'Light and sound', terms: ['1', '2'], props: {}, build(c, p) { return { e: c.net.add('R', [p.id + '.1', p.id + '.2'], { g: 1 / 20000 }, p.id, 'piezo') }; } });
def('oled', { name: 'OLED 0.96" I2C', cat: 'Light and sound', terms: ['GND', 'VCC', 'SCL', 'SDA'], need: ['GND', 'VCC', 'SCL', 'SDA'], props: {},
  build(c, p) { const i = p.id + '.'; for (const x of ['SCL', 'SDA']) c.net.add('R', [i + 'VCC', i + x], { g: 1 / 4700 }, p.id, 'pullup'); return { e: modR(c, p, 'VCC', 'GND', 0.025, 5) }; } });
def('lcd', { name: 'LCD 16×2', cat: 'Light and sound', terms: ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'], need: ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D4', 'D5', 'D6', 'D7'], props: {}, sig: { RS: 'VSS', E: 'VSS', D4: 'VSS', D5: 'VSS', D6: 'VSS', D7: 'VSS' },
  build(c, p) { c.net.add('R', [p.id + '.VDD', p.id + '.V0'], { g: 1 / 20000 }, p.id, 'v0'); return { e: modR(c, p, 'VDD', 'VSS', 0.002, 5), bl: led(c, p, 'A', 'K', 3.1, 'led') }; } });

const button = (name, extra) => ({ name, cat: 'Buttons', terms: ['1', '2'], props: { on: false }, ctl: 'on', vals: [false, true], ...extra, build(c, p) { const e = sw(c, p, '1', '2'); return { e, set(x) { e.g = x.c(p) ? 20 : OPEN; } }; } });
def('button', button('Push button', { mom: 1, imax: 0.05 })); def('switch', button('Power switch', { imax: 3 })); def('tilt', button('Tilt sensor', { imax: 0.05 }));
def('microswitch', { name: 'D2F-L microswitch', cat: 'Buttons', terms: ['COM', 'NO', 'NC'], props: { on: false }, ctl: 'on', vals: [false, true], mom: 1, imax: 3, build(c, p) { const a = sw(c, p, 'COM', 'NO'), b = sw(c, p, 'COM', 'NC'); return { e: a, b, set(x) { const k = x.c(p); a.g = k ? 20 : OPEN; b.g = k ? OPEN : 20; } }; } });

def('tmp36', { name: 'TMP36 temperature', cat: 'Sensors', terms: ['+', 'OUT', '-'], need: ['+', 'OUT', '-'], props: { temp: 22 },
  build(c, p) { const i = p.id + '.', e = modR(c, p, '+', '-', 0.00005, 5), s = c.net.add('SRC', [i + 'OUT', i + '-'], { E: 0.5, R: 200, lim: 0.001, uni: 1 }, p.id, 'ut'); return { e, s, set(x) { s.E = x.s.on === false ? 0 : 0.5 + p.temp / 100; }, post(v, st) { const on = v[e.n[0]] - v[e.n[1]] > 2.5, ch = on !== (st.on ?? true); st.on = on; return ch; } }; } });
def('ldr', { name: 'Photoresistor (LDR)', cat: 'Sensors', terms: ['1', '2'], props: { light: 50 }, ctl: 'light', vals: [0, 100], build(c, p) { const e = c.net.add('R', [p.id + '.1', p.id + '.2'], { g: 1 }, p.id, 'R'); return { e, set(x) { e.g = 1 / (300 * Math.pow(10, (100 - x.c(p)) / 100 * 3)); } }; } });
def('phototransistor', { name: 'Phototransistor', cat: 'Sensors', terms: ['C', 'E'], props: { light: 50 }, ctl: 'light', vals: [0, 100], build(c, p) { const e = c.net.add('PH', [p.id + '.C', p.id + '.E'], { i: 0 }, p.id, 'phototransistor'); return { e, set(x) { e.i = 0.003 * Math.pow(x.c(p) / 100, 2) + 1e-8; } }; } });
def('hcsr04', { name: 'HC-SR04 distance', cat: 'Sensors', terms: ['VCC', 'Trig', 'Echo', 'GND'], need: ['VCC', 'Trig', 'Echo', 'GND'], props: { cm: 30 }, sig: { Trig: 'GND' },
  build(c, p) { const i = p.id + '.'; const e = modR(c, p, 'VCC', 'GND', 0.015, 5); const q = c.net.add('R', [i + 'VCC', i + 'Echo'], { g: 1 / 200 }, p.id, 'echo'); return { e, q }; } });

def('servo', { name: 'SG90 servo', cat: 'Motion', terms: ['GND', '5V', 'Signal'], need: ['GND', '5V', 'Signal'], props: { stall: false }, sig: { Signal: 'GND' }, stalls: 1,
  build(c, p) { const e = modR(c, p, '5V', 'GND', 0.2, 5); return { e, set(x) { e.g = (x.stall || p.stall ? 0.7 : 0.2) / 5; } }; } });
def('motor', { name: 'DC motor', cat: 'Motion', terms: ['+', '-'], props: { kind: 'TT gear motor (3–6 V)', R: '', stall: false }, opts: { kind: Object.keys(MOTORS) }, stalls: 1, ind: ['+', '-'],
  build(c, p) { const m = { ...MOTORS[p.kind] }; if (+p.R > 0) m.R = +p.R; const e = c.net.add('MOT', [p.id + '.+', p.id + '.-'], { R: m.R, i0: m.i0, gs: m.i0 * 0.3 / m.V }, p.id, 'motor'); return { e, spec: m, set(x) { e.stall = x.stall || p.stall; } }; } });
def('fet', { name: 'MOSFET', cat: 'Drivers', terms: ['G', 'D', 'S'], props: { kind: 'IRLZ44N' }, opts: { kind: Object.keys(FETS) }, sig: { G: 'S' },
  build(c, p) { const s = FETS[p.kind], i = p.id + '.'; const e = c.net.add('MOS', [i + 'D', i + 'G', i + 'S'], { Vth: s.Vth, K: s.K }, p.id, 'fet'), b = c.net.diode(i + 'S', i + 'D', 0.8, 1, 0.04, 0.02, p.id, 'body'); return { e, b, spec: s }; } });
def('npn', { name: '2N2222 transistor', cat: 'Drivers', terms: ['E', 'B', 'C'], props: {}, sig: { B: 'E' },
  build(c, p) { const i = p.id + '.', be = new Junction(0.7, 0.05, 0.0265), bc = new Junction(0.65, 0.05, 0.0265); c.net.junc.push(be, bc); const e = c.net.add('BJT', [i + 'C', i + 'B', i + 'E'], { be, bc, bf: 75, br: 2 }, p.id, 'npn'); return { e }; } });
// H-bridges: high/low side as voltage drop + resistance
function bridge(c, p, vs, gnd, outs) {
  const i = p.id + '.', N = c.net, o = {};
  for (const x of outs) if (c.used(i + x.out)) o[x.out] = { x, hi: N.add('DROP', [i + vs, i + x.out], { v: x.vh, R: x.r }, p.id, 'out:' + x.out), lo: N.add('DROP', [i + x.out, i + gnd], { v: x.vl, R: x.r }, p.id, 'out:' + x.out), up: N.diode(i + x.out, i + vs, 0.9, 1, 0.05, 0.1, p.id, 'clamp'), dn: N.diode(i + gnd, i + x.out, 0.9, 1, 0.05, 0.1, p.id, 'clamp') };
  return o;
}
function bridgeLogic(c, p, o, logicV, gnd, enOf) {
  const i = p.id + '.', nd = x => c.net.names.get(i + x);
  return {
    set(x) { const s = x.s; for (const k in o) { const st = s[k]; o[k].hi.off = st !== 1; o[k].lo.off = st !== 0; } },
    post(v, s) { let ch = false; const g = v[nd(gnd)], H = t => nd(t) !== undefined && v[nd(t)] - g > 2.3, on = nd(logicV) !== undefined && v[nd(logicV)] - g > 4.3; for (const k in o) { const en = on && enOf(o[k].x, H), st = !en ? 'z' : c.used(i + o[k].x.inn) && H(o[k].x.inn) ? 1 : 0; if (st !== s[k]) { ch = true; s[k] = st; } } s.on = on; return ch; }
  };
}
def('l298n', { name: 'L298N module', cat: 'Drivers', terms: ['12V', 'GND', '5V', 'ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB', 'OUT1', 'OUT2', 'OUT3', 'OUT4'], need: ['12V', 'GND'], props: { reg: true, enb: true }, sig: { IN1: 'GND', IN2: 'GND', IN3: 'GND', IN4: 'GND', ENA: 'GND', ENB: 'GND' },
  build(c, p) {
    const i = p.id + '.', N = c.net, q = (n, a, b) => ({ out: 'OUT' + n, inn: 'IN' + n, en: n < 3 ? 'ENA' : 'ENB', vh: 0.95, vl: 0.55, r: 0.35 }), o = bridge(c, p, '12V', 'GND', [q(1), q(2), q(3), q(4)]);
    N.diode(i + 'GND', i + '12V', 0.9, 1, 0.05, 0.1, p.id, 'rev'); N.diode(i + 'GND', i + '5V', 0.9, 1, 0.05, 0.1, p.id, 'rev'); N.add('R', [i + '5V', i + 'GND'], { g: 0.036 / 5 }, p.id, 'logic');
    const reg = p.reg ? N.add('REG', [i + '12V', i + '5V', i + 'GND'], { V: 5, R: 0.1, lim: 0.5, drop: 2 }, p.id, 'reg') : null;
    return { o, reg, spec: { max: 2, th: 9, tj: 130 }, ...bridgeLogic(c, p, o, '5V', 'GND', (x, H) => c.used(i + x.en) ? H(x.en) : p.enb) };
  } });
def('l293d', { name: 'L293D (IC)', cat: 'Drivers', terms: ['EN12', '1A', '1Y', 'GND1', 'GND2', '2Y', '2A', 'VCC2', 'EN34', '3A', '3Y', 'GND3', 'GND4', '4Y', '4A', 'VCC1'], need: ['VCC1', 'VCC2', 'GND1'], props: {}, sig: { '1A': 'GND1', '2A': 'GND1', '3A': 'GND1', '4A': 'GND1', EN12: 'GND1', EN34: 'GND1' },
  build(c, p) {
    const i = p.id + '.', N = c.net; for (const g of ['GND2', 'GND3', 'GND4']) if (c.used(i + g)) N.add('R', [i + g, i + 'GND1'], { g: 50 }, p.id, 'gnd');
    const q = n => ({ out: n + 'Y', inn: n + 'A', en: n < 3 ? 'EN12' : 'EN34', vh: 1.0, vl: 0.8, r: 0.65 }), o = bridge(c, p, 'VCC2', 'GND1', [q(1), q(2), q(3), q(4)]);
    N.diode(i + 'GND1', i + 'VCC2', 0.9, 1, 0.05, 0.1, p.id, 'rev'); N.diode(i + 'GND1', i + 'VCC1', 0.9, 1, 0.05, 0.1, p.id, 'rev'); N.add('R', [i + 'VCC1', i + 'GND1'], { g: 0.03 / 5 }, p.id, 'logic');
    return { o, spec: { max: 0.6, th: 50, tj: 130 }, ...bridgeLogic(c, p, o, 'VCC1', 'GND1', (x, H) => c.used(i + x.en) && H(x.en)) };
  } });
def('relay', { name: '5 V relay module', cat: 'Drivers', terms: ['VCC', 'GND', 'IN', 'NO', 'COM', 'NC'], need: ['VCC', 'GND', 'IN'], props: { trig: 'LOW' }, opts: { trig: ['LOW', 'HIGH'] }, sig: { IN: 'GND' },
  build(c, p) {
    const i = p.id + '.', N = c.net, e = modR(c, p, 'VCC', 'GND', 0.005, 5), low = p.trig === 'LOW', m = N.node(i + '#m'), d = low ? N.diode(i + 'VCC', m, 1.2, 0.002, 0.05, 1, p.id, 'in') : N.diode(m, i + 'GND', 1.2, 0.002, 0.05, 1, p.id, 'in'); N.add('R', low ? [m, i + 'IN'] : [i + 'IN', m], { g: 1 / 1000 }, p.id, 'in');
    const a = sw(c, p, 'COM', 'NO'), b = sw(c, p, 'COM', 'NC', 'nc');
    return { e, d, a, b, set(x) { const k = !!x.s.on; e.g = (k ? 0.077 : 0.005) / 5; a.g = k ? 20 : OPEN; b.g = k ? OPEN : 20; }, post(v, s) { const k = d.I[0] > (s.on ? 0.0004 : 0.001) && v[e.n[0]] - v[e.n[1]] > (s.on ? 2.5 : 3.75); const ch = k !== !!s.on; s.on = k; return ch; } };
  } });
def('opto', { name: '4N35 optocoupler', cat: 'Drivers', terms: ['A', 'K', 'E', 'C'], props: {},
  build(c, p) { const i = p.id + '.', d = c.net.diode(i + 'A', i + 'K', 1.2, 0.01, 0.05, 3, p.id, 'led'), e = c.net.add('PH', [i + 'C', i + 'E'], { i: 0 }, p.id, 'opto'); return { d, e, set(x) { e.i = x.s.i || 0; }, post(v, s) { const n = Math.max(0, d.I[0]) * 1, ch = Math.abs(n - (s.i || 0)) > 1e-5 + 0.02 * n; s.i = n; return ch; } }; } });
def('custom', { name: 'Custom part', cat: 'Motion', terms: ['+', '-'], need: ['+', '-'], props: { title: '12 V pump', V: 12, Vmin: 9, Vmax: 14, A: 0.4, Apeak: 1.2, coil: true }, stalls: 1, ind: ['+', '-'],
  build(c, p) { const e = c.net.add('R', [p.id + '.+', p.id + '.-'], { g: 1 }, p.id, 'load'); return { e, set(x) { e.g = Math.max(1e-6, x.stall ? Math.max(+p.A, +p.Apeak) : +p.A) / Math.max(0.1, +p.V); } }; } });

/* ---------- The circuit ---------- */
function norm(d) {
  const n = {}, tot = {}; for (const p of d.parts) tot[p.type] = (tot[p.type] || 0) + 1;
  return { ...(typeof d.code === 'string' && d.code ? { code: d.code } : {}), wires: d.wires, parts: d.parts.map(p => { const q = { ...JSON.parse(JSON.stringify(T[p.type].props)), ...p }; n[p.type] = (n[p.type] || 0) + 1; if (!q.name && tot[p.type] > 1) q.name = _t(T[p.type].name) + ' ' + n[p.type]; return q; }) };
}
class Circuit {
  constructor(d0) {
    const d = norm(d0); this.d = d; this.parts = d.parts; this.byId = Object.fromEntries(d.parts.map(p => [p.id, p])); this.net = new Net();
    const deg = this.deg = {}; for (const w of d.wires) for (const t of [w.a, w.b]) deg[t] = (deg[t] || 0) + 1;
    // Nets: which pins are joined by wires and rails (for structural checks)
    const par = this.par = {}, find = this.find = x => { while (par[x] !== undefined && par[x] !== x) x = par[x]; return x; }, join = (a, b) => { par[find(a)] = find(b); };
    for (const w of d.wires) join(w.a, w.b); for (const p of d.parts) { if (p.type === 'rail') for (const r of 'pm') for (let k = 1; k <= 8; k++) join(p.id + '.' + r + k, p.id + '.' + r + '1'); const B = T[p.type].board; if (B) for (const g of B.gnds) join(p.id + '.' + g, p.id + '.GND1'); }
    this.o = {}; for (const p of d.parts) this.o[p.id] = T[p.type].build(this, p);
    this.w = d.wires.map(w => this.net.add('R', [w.a, w.b], { g: 1 / CABLE[w.kind || 'Dupont (AWG28)'].r }, 'w:' + w.id, 'wire'));
    const b = d.parts.find(p => T[p.type].board && T[p.type].board.gnds.some(g => deg[p.id + '.' + g])) || d.parts.find(p => T[p.type].src);
    if (b) this.net.gnd = T[b.type].board ? this.o[b.id].g : this.net.node(b.id + '.-');
    this.net.order();
  }
  used(t) { return !!this.deg[t]; }
  same(a, b) { return this.find(a) === this.find(b); }
  members(t) { const r = this.find(t), out = []; for (const p of this.parts) for (const x of T[p.type].terms) if (this.deg[p.id + '.' + x] && this.find(p.id + '.' + x) === r) out.push([p, x]); return out; }
  v(a, b) { const n = this.net.names, i = n.get(a), j = b === undefined ? undefined : n.get(b); return i === undefined ? 0 : this.net.v[i] - (j === undefined ? 0 : this.net.v[j]); }
  /* x: {pins:{board:{pin:0|1|'pu'|null}}, c:{partId:value}, stall, usb:{board:bool}, dt, state} */
  solve(x) {
    const S = x.state || (this.state = {}); this.x = x; if (!this.net.n) return true;
    for (const e of this.net.els) if (e.t === 'CAP') e.dt = x.dt || 0;
    if (!x.dt && !x.warm) { this.net.v.fill(0); for (const j of this.net.junc) j.v = 0; }
    const ctx = p => ({ s: S[p.id] || (S[p.id] = {}), low: x.low && x.low[p.id] || 1, c: q => x.c && x.c[q.id] !== undefined ? x.c[q.id] : q[T[q.type].ctl], stall: x.stall, usb: q => x.usb && x.usb[q.id] !== undefined ? x.usb[q.id] : q.usb, pin: (q, k) => { const m = x.pins && x.pins[q.id]; return m && m[k] !== undefined ? m[k] : null; } });
    this.osc = null; const flips = {};
    for (let k = 0; k < 60; k++) {
      for (const p of this.parts) { const o = this.o[p.id]; if (o.set) o.set(ctx(p)); }
      if (!this.net.newton()) { if (!this.net.homotopy() && !this.net.creep()) return this.ok = false; }
      let ch = false; for (const p of this.parts) { const o = this.o[p.id]; if (o.post && o.post(this.net.v, S[p.id] || (S[p.id] = {}))) { ch = true; flips[p.id] = (flips[p.id] || 0) + 1; } }
      if (!ch) return this.ok = true;
      if (k === 59) { const m = Math.max(...Object.values(flips)); this.osc = Object.keys(flips).filter(i => flips[i] > m / 2); }
    }
    return this.ok = true;
  }
  /* PWM: pins with the value {d:0..1} switch. Each interval is solved separately and averages are stored in av (nodes) and e.a (elements) */
  run(x) {
    const ds = new Set([1]); for (const b in x.pins) for (const k in x.pins[b]) { const m = x.pins[b][k]; if (m && m.d !== undefined && m.d > 0 && m.d < 1) ds.add(m.d); }
    this.av = new Float64Array(this.net.n); for (const e of this.net.els) { e.a = 0; e.pk = 0; } let t0 = 0, ok = true;
    for (const t1 of [...ds].sort((a, b) => a - b)) {
      const w = t1 - t0, y = { ...x, pins: {}, dt: x.dt ? x.dt * w : 0 }; for (const b in x.pins) { y.pins[b] = {}; for (const k in x.pins[b]) { const m = x.pins[b][k]; y.pins[b][k] = m && m.d !== undefined ? (m.d >= t1 ? 1 : 0) : m; } }
      ok = this.solve(y) && ok; if (x.watch && !t0) x.watch(); if (x.dt) this.stepCaps(); for (let i = 0; i < this.net.n; i++) this.av[i] += w * this.net.v[i]; for (const e of this.net.els) { e.a += w * e.I[0]; e.pk = Math.max(e.pk, Math.abs(e.I[0])); } t0 = t1;
    }
    return ok;
  }
  avg(a, b) { const n = this.net.names, i = n.get(a), j = b === undefined ? undefined : n.get(b); return i === undefined || !this.av ? 0 : this.av[i] - (j === undefined ? 0 : this.av[j]); }
  stepCaps() { for (const e of this.net.els) if (e.t === 'CAP') e.v0 = this.net.v[e.n[0]] - this.net.v[e.n[1]]; }
  name(id) { const p = this.byId[id]; return p ? label(p) : 'wire'; }
  // Follows the largest current from the source's plus to minus, to show where a short circuit runs
  trace(e) {
    const I0 = Math.abs(e.I[0]), out = {}; for (const q of this.net.els) if (q !== e) for (let r = 0; r < q.n.length; r++) for (let s = 0; s < q.n.length; s++) if (r !== s && q.I[r] > 0.02 * I0 && q.I[s] < -0.02 * I0) (out[q.n[r]] ||= []).push([q.n[s], q, Math.min(q.I[r], -q.I[s])]);
    const from = e.I[0] < 0 ? e.n[0] : e.n[1], to = e.I[0] < 0 ? e.n[1] : e.n[0], seen = new Set([from]), path = [];
    const go = n => { if (n === to) return true; for (const [m, q] of (out[n] || []).sort((a, b) => b[2] - a[2])) if (!seen.has(m)) { seen.add(m); path.push(q); if (go(m)) return true; path.pop(); } return false; };
    if (!go(from)) return { ids: [], text: '' };
    const ids = [...new Set(path.map(q => q.ow))], names = ids.filter(i => !i.startsWith('w:') && i !== e.ow).map(i => this.name(i)); return { ids, text: names.length ? _t('The current runs from plus through ') + names.join(' → ') + _t(' back to minus.') : _t('The current runs straight from plus to minus through the wires, with nothing in between.') };
  }
}
const label = p => p.name || (p.type === 'custom' && _t(p.title)) || _t(T[p.type].name);
// Automatic names follow the language. Names the user typed are left alone
const AUTO = [...Object.values(T).map(t => t.name), '12 V pump', 'Perfboard rail', 'Plate'];
function localName(s, extra = []) { if (typeof s !== 'string') return s; const [, base, nr = ''] = /^(.*?)( \d+)?$/s.exec(s), k = [...AUTO, ...extra].find(e => e === base || Object.values(I18n.dict).some(d => d[e] === base)); return k ? _t(k) + nr : s; }
function localize(d) { for (const p of d.parts) { if (p.name) p.name = localName(p.name); if (p.title) p.title = localName(p.title); } return d; }
const pinName = k => k[0] === 'G' && k[1] !== 'N' ? 'GPIO' + k.slice(1) : k;

const haveFet = () => (root.Engine.have.irlz44n ? _t(' You have one at home.') : '');

/* ---------- Diagnosis of a solved circuit ---------- */
// use(part, what, value, limit, unit) reports how close a part is to its limit, also when nothing is wrong
function diagnose(C, add, works, boot, use = () => {}) {
  const v = C.net.v, V = (a, b) => C.v(a, b), Z = C.net;
  const srcV = Math.max(0, ...C.parts.map(p => C.o[p.id].V || 0));
  const resFor = (vs, vf, i) => { const r = (vs - vf) / i; return [100, 150, 220, 330, 470, 560, 1000, 1500, 2200, 4700].find(x => x >= r * 0.97) || 10000; };
  const supplyAt = (t1, t2) => { for (const t of [t1, t2]) for (const [q, k] of C.members(t)) if (T[q.type].board && T[q.type].board.io.includes(k)) return T[q.type].board.L; return srcV || 5; };
  const power = (p, a, b, lo, hi, dead, n) => {
    if (!C.used(p.id + '.' + a) || !C.used(p.id + '.' + b)) return false; const u = V(p.id + '.' + a, p.id + '.' + b);
    if (u < -0.4) add('burn', p, 'pol', n + _t(' is reversed'), _t`Plus and minus are swapped: ${fV(u)} between ${a} and ${b}.`, _t('A protection diode inside the circuit starts conducting the wrong way. It gets hot within a second or so and fails.'), _t`Swap the wires to ${a} and ${b}.`);
    else if (u > dead) add('burn', p, 'over', n + _t(' gets too much voltage'), _t`It gets ${fV(u)} but can only take ${fV(dead)}.`, _t('Overvoltage breaks through the circuit inside. It happens in an instant and cannot be repaired.'), _t`Feed it ${fV(lo)}–${fV(hi)}, for example through a step-down.`, u, dead, 'V');
    else if (u > hi + 0.05) add('risk', p, 'over', n + _t(' gets slightly too much voltage'), _t`It gets ${fV(u)}. The recommended maximum is ${fV(hi)}.`, _t('It will probably work, but it runs warmer and wears out sooner.'), _t`Lower the supply to ${fV(hi)} or less.`, u, hi, 'V');
    else if (u > 0.5 && u < lo) add('fail', p, 'under', n + _t(' gets too little voltage'), _t`It gets ${fV(u)} but needs at least ${fV(lo)}.`, _t('It will not start, or it behaves strangely.'), _t('Check the supply. Is something else in the circuit pulling the voltage down?'), u, lo, 'V');
    return u >= lo && u <= dead;
  };
  const ledCheck = (p, e, a, k, vf, n, what) => {
    const i = e.I[0], u = V(p.id + '.' + a, p.id + '.' + k); use(p, _t('current'), i, 0.02, 'A');
    if (i > 0.002) works(p, what);
    if (i > 0.03) { const vs = supplyAt(p.id + '.' + a, p.id + '.' + k), r = resFor(vs, vf, 0.013); add('burn', p, 'led' + a, n + _t(' burns out'), _t`It gets ${fA(i)}. A regular LED is happy at 5–20 mA and can take 30 mA at most.`, _t`An LED does not limit the current by itself. Once the voltage reaches about ${fV(vf)} it lets through everything it can get${i > 0.1 ? _t(', so it flashes once and dies') : _t(', so it heats up and goes dark after a while')}.`, _t`Put a ${fR(r)} resistor in series with the LED${(root.Engine.have.values || []).includes(r) ? _t(' (you have one at home)') : ''}.`, i, 0.03, 'A'); }
    else if (i > 0.0215) add('risk', p, 'led' + a, n + _t(' gets slightly too much current'), _t`It gets ${fA(i)}. The recommended maximum is 20 mA.`, _t('It lights up but ages faster.'), _t`Pick a larger resistor, for example ${fR(resFor(supplyAt(p.id + '.' + a, p.id + '.' + k), vf, 0.013))}.`, i, 0.02, 'A');
    if (u < -5) add('risk', p, 'rev' + a, n + _t(' gets reverse voltage'), _t`${fV(-u)} the wrong way. The limit is 5 V.`, _t('An LED can take almost no reverse voltage and may be damaged.'), _t('Turn the LED around: long leg towards plus.'), -u, 5, 'V');
    if (u < -1.5) works(p, 'rev');
  };

  if (C.osc) for (const id of C.osc) { const p = C.byId[id]; if (T[p.type].board) add('risk', p, 'osc', label(p) + _t(' keeps restarting'), _t('When the board turns on its outputs, the voltage drops so far that the board shuts down. Then the load lets go, the board starts again, and it all repeats.'), _t('The power source cannot handle the load.'), _t('Give motors and servos their own power source, with GND shared with the board.')); else add('risk', p, 'osc', label(p) + _t(' keeps switching on and off'), _t('The circuit never settles.'), _t('Usually the voltage drops when the part turns on, which turns it off again.'), _t('Check that the power source is strong enough for everything connected.')); }

  for (let k = 0; k < C.w.length; k++) {
    const w = C.d.wires[k], s = CABLE[w.kind || 'Dupont (AWG28)'], i = Math.abs(C.w[k].I[0]), q = { id: 'w:' + w.id }; use(q, _t('current'), i, s.ok, 'A');
    if (i > s.max) add('fire', q, 'w', _t('A wire gets dangerously hot'), _t`${fA(i)} flows through the wire. ${_t(w.kind || 'Dupont (AWG28)')} can handle about ${fA(s.ok)} continuously.`, _t('Thin copper is heated by the current. At a current this high the plastic melts, and it can set fire to things nearby.'), _t('Find the cause of the high current first. If the current is intended, the wire must be thicker, with a fuse close to the power source.'), i, s.ok, 'A');
    else if (i > s.ok * 1.02) add('risk', q, 'w', _t('A wire is too thin for the current'), _t`${fA(i)} flows through the wire. ${_t(w.kind || 'Dupont (AWG28)')} can handle about ${fA(s.ok)} continuously.`, _t('The wire, and above all its connectors, get warm. Short peaks are fine, but not minute after minute.'), _t('Use a thicker wire right here.'), i, s.ok, 'A');
  }

  for (const p of C.parts) {
    const t = T[p.type], o = C.o[p.id], id = p.id + '.', nm = label(p), st = (C.x.state || C.state)[p.id] || {};
    // Signal inputs: common ground, floating, logic level
    for (const s in t.sig || {}) if (C.used(id + s) && C.used(id + t.sig[s])) {
      const n = Z.node(id + s), g = Z.node(id + t.sig[s]), src = C.members(id + s).filter(([q, k]) => T[q.type].board && T[q.type].board.io.includes(k));
      for (const [q] of src) if (Z.z(C.o[q.id].g, g) > 3000) add('fail', p, 'gnd', _t`${nm} has no common ground with ${label(q)}`, _t`The signal comes from ${label(q)}, but there is no path between their GNDs.`, _t('A voltage is always measured between two points. Without a common GND the part does not know what 0 V is, so the signal means nothing and current can take unexpected paths.'), _t`Run a wire between GND on ${label(q)} and minus on the power source feeding ${nm}.`);
      if ((p.type === 'fet' || p.type === 'npn') && Z.z(n, g) > 2e6 && C.used(id + (p.type === 'fet' ? 'D' : 'C'))) {
        if (p.type === 'fet') add('risk', p, 'float', _t`The gate of ${nm} is floating${boot ? _t(' while the board starts') : ''}`, boot ? _t('Until your code has started, the pin is an input and controls nothing.') : _t('Nothing sets the voltage on the gate right now.'), _t('The gate acts like a small capacitor. It picks up noise, so the MOSFET can turn on by itself, or sit half open and get hot.'), _t('Put a 10 kΩ resistor between gate (G) and source (S).'));
      }
    }
    for (const x of t.need || []) if (!C.used(id + x)) add('fail', p, 'need', _t`${nm} is not fully connected`, _t`Nothing is connected to ${(t.need.filter(y => !C.used(id + y))).join(', ')}.`, _t('The part needs those pins to work.'), _t('Run a wire to every missing pin.'));

    if (t.board) boardCheck(C, p, o, st, add, works, boot, use);
    else if (t.src) {
      const i = -o.src.I[0], u = V(id + '+', id + '-'), lim = p.type === 'battery' ? o.spec.max : +p.A; if (i > 0.001) works(p, 'on');
      if (p.type === 'battery') {
        const b = o.spec; use(p, _t('current'), i, b.ok, 'A');
        if (i > b.max) { const tr = C.trace(o.src); add('fire', p, 'short', i > 0.6 * b.E / (b.R + 0.05) ? _t`Short circuit on ${nm}` : _t`${nm} is badly overloaded`, _t`The battery is forced to deliver ${fA(i)}. It is built for about ${fA(b.max)} at most. ${tr.text}`, b.li ? _t('A lithium battery can deliver an enormous current. The wires glow and the cell can catch fire, and a lithium fire is nearly impossible to put out.') : _t('All the energy turns into heat in the battery and wires. The battery gets scorching hot and can leak or burst, and the wires can melt.'), _t('Do not switch on. Break the highlighted path, or add the missing load. Always put a fuse right next to battery plus.'), i, b.max, 'A', tr.ids); }
        else if (i > b.ok * 1.05) add('risk', p, 'load', _t`${nm} is struggling`, _t`${fA(i)} is being drawn. The battery is comfortable up to about ${fA(b.ok)}, and the voltage drops to ${fV(u)}.`, _t('Internal resistance eats up the voltage. The battery gets warm and drains quickly.') + (p.kind === '9V block' ? _t(' 9V blocks are made for smoke alarms, not motors.') : ''), p.kind === '9V block' ? _t('Use 4×AA or 6×AA instead.') : _t('Use a stronger power source.'), i, b.ok, 'A');
        if (i < -0.01) add('fire', p, 'charge', _t`${nm} is being charged backwards`, _t`Another power source is pushing ${fA(-i)} into the battery.`, b.li ? _t('Lithium may only be charged with a proper charging circuit. Otherwise the cell can catch fire.') : _t('Regular batteries must not be charged. Gas builds up inside and they can leak or burst.'), _t('Never connect the plus of two power sources together. Pick one of them.'), -i, 0.01, 'A');
      } else {
        const lab = p.type === 'supply'; use(p, _t('current'), i, lim, 'A');
        if (i > lim * 1.02) { const tr = C.trace(o.src), short = u < 0.5 * p.V; if (lab) add('risk', p, 'short', _t`${nm} hits its current limit`, _t`The circuit wants more than ${fA(lim)}, so the voltage drops to ${fV(u)}. ${short ? tr.text : ''}`, _t('The bench supply protects the circuit by holding back the current. That is good, but something draws more than you planned for.'), short ? _t('Look for a short circuit along the highlighted path.') : _t('Raise the limit only if you know the circuit should draw that much.'), i, lim, 'A', tr.ids);
          else add(short ? 'fire' : 'risk', p, 'short', short ? _t`Short circuit on ${nm}` : _t`${nm} is too weak`, _t`The circuit draws more than the ${fA(lim)} the adapter can deliver${short ? '' : _t(' (over ') + fA(i) + ')'}. ${short ? tr.text : ''}`, short ? _t('A good adapter shuts itself off, but a cheap one can overheat. Wires and parts along the way may melt before that.') : _t('The adapter gets too hot, the voltage drops and the board may restart. A cheap adapter without protection can overheat.'), short ? _t('Do not switch on. Break the highlighted path.') : _t`Pick an adapter rated for at least ${fA(Math.ceil(i * 1.4 * 2) / 2)}, or run fewer things at once.`, i, lim, 'A', tr.ids); }
        else if (i > lim * 0.8 && !lab) add('tip', p, 'margin', _t`${nm} has little headroom`, _t`It is running at ${Math.round(i / lim * 100)}% (${fA(i)} of ${fA(lim)}).`, _t('Cheap adapters rarely sustain their rated current for long.'), _t('Aim for 80% at most.'), i, lim, 'A');
        if (u > +p.V + 0.3 && !lab) add('risk', p, 'back', _t`${nm} is being back-fed`, _t`Another power source holds ${fV(u)} on the adapter's output.`, _t('Adapters are not made to receive current and can be damaged.'), _t('Use only one power source per plus line.'));
      }
    }
    else if (p.type === 'resistor') {
      const i = o.e.I[0], P = i * i * p.R, W = +p.W; if (Math.abs(i) > 1e-7) works(p, 'on'); use(p, _t('heat'), P, W, 'W');
      if (P > W * 1.02) add(P > 2 && P > 3 * W ? 'fire' : 'burn', p, 'P', _t`${nm} (${fR(+p.R)}) gets too hot`, _t`${fW(P)} of heat in a resistor rated for ${fW(W)}.`, _t('All the power turns into heat in a tiny body. It smokes, discolors and can burn a hole in the breadboard.'), _t`Pick a resistor of at least ${fR(Math.ceil(P / W * 1.6) * p.R)} if the circuit allows it, or one with a higher power rating.`, P, W, 'W');
      else if (P > W * 0.6) add('risk', p, 'P', _t`${nm} (${fR(+p.R)}) gets very hot`, _t`${fW(P)} of the allowed ${fW(W)}.`, _t('The surface can exceed 100 °C. Keep it away from PLA, which softens at 60 °C.'), _t('Pick a higher resistance or a higher power rating.'), P, W, 'W');
    }
    else if (p.type === 'pot') {
      const lim = Math.sqrt(0.2 / p.R), i = Math.max(Math.abs(o.a.I[0]), Math.abs(o.b.I[0])); if (i > 1e-7) works(p, 'on'); use(p, _t('current'), i, lim, 'A');
      if (i > lim * 1.5) add('burn', p, 'I', _t`${nm} burns out`, _t`${fA(i)} flows through part of the track. It can take ${fA(lim)}.`, _t('When the knob is turned towards the end there is almost no resistance left, and all the current goes through a tiny piece of the track.'), _t('Use the potentiometer only as a voltage divider: one end to 5V, the other to GND and the middle to an analog pin. If it is in series with something, a fixed resistor is needed too.'), i, lim, 'A');
      else if (i > lim) add('risk', p, 'I', _t`${nm} is under heavy load`, _t`${fA(i)} through the track. It can take ${fA(lim)}.`, _t('The track gets warm and wears out.'), _t('Add a fixed resistor in series.'), i, lim, 'A');
    }
    else if (p.type === 'capacitor') {
      const u = V(id + '+', id + '-'), s = o.spec; if (Math.abs(u) > 0.1) works(p, 'on'); use(p, _t('voltage'), Math.abs(u), s.V, 'V');
      if (s.pol && u < -0.5) add('burn', p, 'pol', _t`${nm} is backwards and can explode`, _t`${fV(u)} between plus and minus.`, _t('An electrolytic capacitor only tolerates voltage one way. The wrong way, gas builds up inside until the top bursts with a bang and hot liquid sprays out.'), _t('Turn it around. The striped side is minus and goes to GND. Wear glasses the first time you switch on.'));
      else if (Math.abs(u) > s.V * 1.02) add('burn', p, 'V', _t`${nm} gets too much voltage`, _t`${fV(u)} on a capacitor rated ${fV(s.V)}.`, _t('The insulation inside breaks down, and the capacitor can crack or pop.'), _t`Pick one rated for at least ${fV(Math.ceil(Math.abs(u) * 1.5))}.`, Math.abs(u), s.V, 'V');
      else if (Math.abs(u) > s.V * 0.85) add('tip', p, 'V', _t`${nm} has little voltage headroom`, _t`${fV(u)} of ${fV(s.V)}.`, _t('It lasts longer with some headroom.'), _t('Aim for a voltage rating 1.5 times higher.'), Math.abs(u), s.V, 'V');
    }
    else if (p.type === 'diode') {
      const i = o.e.I[0], u = V(id + 'K', id + 'A'), s = o.spec, P = Math.max(0, i * -u); if (Math.abs(u) > 0.1) works(p, 'on'); use(p, _t('current'), i, s.max, 'A'); use(p, _t('reverse voltage'), u, s.vr, 'V');
      if (i > s.max * 1.02) add(P > 3 ? 'fire' : 'burn', p, 'I', _t`${nm} (${p.kind}) overheats from the current`, _t`${fA(i)} flows through the diode. It can take ${fA(s.max)} continuously.`, _t('If the diode sits across a motor, it is probably reversed. It then becomes a shortcut from plus to minus instead of protection.'), _t('Check the ring on the diode (the cathode, K). As protection across a motor, the ring goes towards plus.'), i, s.max, 'A');
      if (u > s.vr) add('burn', p, 'Vr', _t`${nm} breaks down in reverse`, _t`${fV(u)} the wrong way. ${p.kind} can take ${fV(s.vr)}.`, _t('It then conducts both ways and fails.'), _t('Use a 1N4007, which can take 1000 V.'), u, s.vr, 'V');
    }
    else if (p.type === 'rail') {
      const i = Math.max(0, ...o.holes.map(e => Math.abs(e.I[0]))); if (p.kind === 'Breadboard') use(p, _t('current in one hole'), i, 1, 'A'); if (p.kind === 'Breadboard' && i > 1.02) add(i > 3 ? 'fire' : 'risk', p, 'I', i > 3 ? _t`${nm} melts` : _t`${nm} cannot handle the current for long`, _t`${fA(i)} flows through one hole in the breadboard. Count on about 1 A at most.`, _t('The springs in the holes make poor contact and heat up. The plastic around them melts before the wire does.'), _t('Route the motor current outside the breadboard, with a screw terminal or solder.'), i, 1, 'A');
    }
    else if (p.type === 'led') ledCheck(p, o.e, 'A', 'K', LEDS[p.color], nm, 'on');
    else if (p.type === 'rgb') { for (const x of 'RGB') if (C.used(id + x)) ledCheck(p, o[x], x, 'K', x === 'R' ? 1.95 : 3, `${nm} (${{ R: _t('red'), G: _t('green'), B: _t('blue') }[x]})`, 'on'); }
    else if (p.type === 'neo') {
      if (power(p, '5V', 'GND', 4, 5.3, 6.5, nm)) { works(p, 'on'); const h = V(id + 'DIN', id + 'GND'), vdd = V(id + '5V', id + 'GND'); if (C.used(id + 'DIN') && h > 2 && h < 0.7 * vdd) add('risk', p, 'level', _t`${nm} may miss the signal`, _t`The data signal is ${fV(h)}, but the strip wants at least ${fV(0.7 * vdd)}.`, _t('The ESP32 sends 3.3 V while the strip expects 5 V logic. Sometimes it works, sometimes it flickers.'), _t('Put a level shifter (74AHCT125) between the pin and DIN.'), h, 0.7 * vdd, 'V'); }
      if (C.used(id + '5V') && !C.parts.some(q => q.type === 'capacitor' && C.same(q.id + '.+', id + '5V'))) add('tip', p, 'capacitor', _t`Protect ${nm} from power surges`, _t('There is no capacitor across the strip\'s supply.'), _t('Voltage spikes at power-on are a common reason the first LED dies.'), _t('Put 1000 µF between 5V and GND next to the strip, and a 220–470 Ω resistor in the data line.'));
    }
    else if (p.type === 'piezo') { if (Math.abs(V(id + '1', id + '2')) > 1) works(p, 'on'); if (Math.abs(V(id + '1', id + '2')) > 30) add('risk', p, 'V', _t`${nm} gets too much voltage`, fV(V(id + '1', id + '2')), _t('The ceramic can crack.'), _t('Stay below 30 V.')); }
    else if (p.type === 'oled') { if (power(p, 'VCC', 'GND', 3, 5.2, 6, nm)) works(p, 'on'); }
    else if (p.type === 'lcd') {
      if (power(p, 'VDD', 'VSS', 4.5, 5.5, 7, nm)) works(p, 'on'); if (C.used(id + 'A')) ledCheck(p, o.bl, 'A', 'K', 3.1, _t`The backlight of ${nm}`, 'bl');
      if (C.used(id + 'V0') && C.used(id + 'VSS') && V(id + 'V0', id + 'VSS') > 1.6 && C.used(id + 'VDD')) add('fail', p, 'v0', _t`The text on ${nm} is not visible`, _t`The contrast pin V0 has ${fV(V(id + 'V0', id + 'VSS'))}. It usually needs 0.3–1 V.`, _t('V0 sets how dark the characters are. Too much voltage gives a blank screen.'), _t('Connect V0 to the middle of a 10 kΩ potentiometer between 5V and GND, and turn it until the text shows.'));
    }
    else if (['button', 'switch', 'tilt', 'microswitch'].includes(p.type)) {
      const i = Math.max(Math.abs(o.e.I[0]), o.b ? Math.abs(o.b.I[0]) : 0); if (i > 1e-7) works(p, 'on'); use(p, _t('current'), i, t.imax, 'A');
      if (i > t.imax * 1.02) add(i > 10 * t.imax ? 'burn' : 'risk', p, 'I', _t`${nm} cannot handle the current`, _t`${fA(i)} flows through the contact. It is made for ${fA(t.imax)}.`, _t('The small contacts burn, get stuck closed or heat up.'), p.type === 'button' || p.type === 'tilt' ? _t('Let the button only signal the Arduino, and switch the load with a MOSFET or a relay.') : _t('Use a switch with a higher current rating.'), i, t.imax, 'A');
    }
    else if (p.type === 'tmp36') { if (power(p, '+', '-', 2.7, 5.5, 7, nm)) works(p, 'on'); }
    else if (p.type === 'ldr' || p.type === 'phototransistor') {
      const i = Math.abs(o.e.I[0]), u = Math.abs(C.net.v[o.e.n[0]] - C.net.v[o.e.n[1]]), P = i * u; if (u > 0.05) works(p, 'on');
      if (p.type === 'phototransistor' && V(id + 'E', id + 'C') > 5) add('risk', p, 'rev', _t`${nm} is reversed`, _t`${fV(V(id + 'E', id + 'C'))} in reverse.`, _t('It can take about 5 V in reverse.'), _t('Turn it around.'));
      if (P > 0.1) add('burn', p, 'P', _t`${nm} gets too hot`, _t`${fW(P)} in a part rated for 100 mW.`, _t('In bright light it conducts well, and then it lets too much current through.'), _t('Put 10 kΩ in series and read between them.'), P, 0.1, 'W');
    }
    else if (p.type === 'hcsr04') { if (power(p, 'VCC', 'GND', 4.5, 5.5, 6, nm)) works(p, 'on'); }
    else if (p.type === 'servo') { if (power(p, '5V', 'GND', 4.5, 6, 7.2, nm)) works(p, 'on'); if (C.used(id + 'Signal') && C.used(id + 'GND') && V(id + 'Signal', id + 'GND') > 7) add('burn', p, 'sig', _t`The signal pin of ${nm} gets too much voltage`, fV(V(id + 'Signal', id + 'GND')), _t('The signal should be 3–5 V.'), _t('Connect Signal to a pin on the board.')); }
    else if (p.type === 'motor') {
      const s = o.spec, u = Math.abs(V(id + '+', id + '-')), i = Math.abs(o.e.I[0]);
      if (u >= s.min && i > 0.8 * s.i0) works(p, 'on'); else if (u > 0.3) works(p, 'weak'); use(p, _t('voltage'), u, s.max, 'V');
      if (u > s.dead) add('burn', p, 'V', _t`${nm} burns up`, _t`It gets ${fV(u)} and is made for ${fV(s.V)} at most.`, _t('The current gets so high that the enamel on the copper wire melts. If the motor stalls, it takes seconds.'), _t`Lower the voltage to ${fV(s.V)} or less.`, u, s.max, 'V');
      else if (u > s.max) add('risk', p, 'V', _t`${nm} gets too much voltage`, _t`It gets ${fV(u)} and is made for ${fV(s.V)} at most.`, _t('It runs fast but gets hot, and the brushes wear quickly.'), _t`Lower the voltage, or limit PWM to ${Math.round(s.V / u * 100)}% at most.`, u, s.V, 'V');
    }
    else if (p.type === 'custom') { if (power(p, '+', '-', +p.Vmin, +p.Vmax, p.Vmax * 1.25, nm)) works(p, 'on'); }
    else if (p.type === 'fet') {
      const s = o.spec, i = o.e.I[0], ds = V(id + 'D', id + 'S'), gs = V(id + 'G', id + 'S'), P = Math.abs(i * ds) + Math.abs(o.b.I[0] * ds), Tj = TA + 62 * P; if (i > 0.0005) works(p, 'on'); use(p, _t('heat'), Tj, s.tj, '°C');
      if (Math.abs(gs) > s.vgs) add('burn', p, 'gs', _t`The gate of ${nm} breaks down`, _t`${fV(gs)} between gate and source. ${p.kind} can take ${fV(s.vgs)}.`, _t('The insulation in the gate is thinner than a hair and fails instantly.'), _t('Drive the gate with 5 V from the board.'), Math.abs(gs), s.vgs, 'V');
      if (Tj > s.tj) add(P > 8 ? 'fire' : 'burn', p, 'T', _t`${nm} (${p.kind}) overheats`, _t`${fW(P)} of heat in it, which means ${fT(Tj)} without a heatsink. It can take ${s.tj} °C.`, !s.logic && gs < 8 && gs > 2 ? _t`${p.kind} needs about 10 V on the gate to open fully. At ${fV(gs)} it sits half open and becomes a heating element.` : _t('Current times voltage drop becomes heat.'), !s.logic ? _t('Switch to an IRLZ44N, which opens fully at 5 V.') + haveFet() : _t('Reduce the current, check that the gate gets 5 V and add a heatsink.'), Tj, s.tj, '°C');
      else if (Tj > 80) add('risk', p, 'T', _t`${nm} (${p.kind}) gets hot`, _t`${fW(P)} of heat gives ${fT(Tj)} without a heatsink.`, !s.logic && gs < 8 ? _t`${p.kind} does not open fully at ${fV(gs)}.` : _t('It is hot enough to burn you, and PLA nearby softens at 60 °C.'), !s.logic ? _t('Switch to an IRLZ44N.') + haveFet() : _t('Add a heatsink.'), Tj, 80, '°C');
      else if (!s.logic && gs > 2.5 && gs < 8 && ds > 0.7) add('fail', p, 'half', _t`${nm} (${p.kind}) does not open fully`, _t`With ${fV(gs)} on the gate, ${fV(ds)} is lost across it.`, _t`${p.kind} is not logic level: it needs about 10 V on the gate. Calculated for a weak specimen.`, _t('Switch to an IRLZ44N.') + haveFet());
      else if (i > 0.005 && gs > 1 && gs < s.von * 0.97) add(i > 2 ? 'risk' : 'tip', p, 'drive', _t`${nm} (${p.kind}) gets a low gate voltage`, _t`${fV(gs)} on the gate. The datasheet only promises that it opens properly from ${fV(s.von)}.`, _t('It often works with small loads, but a weak specimen can get hot.'), s.logic ? _t('Drive the gate with 5 V, or use a MOSFET made for 2.5 V on the gate, for example an AO3400A (tiny, surface-mounted).') : _t('Switch to an IRLZ44N, which opens fully at 5 V.') + haveFet());
      if (i > s.id) add('burn', p, 'id', _t`${nm} (${p.kind}) cannot handle the current`, _t`${fA(i)} flows through it. The limit is ${fA(s.id)}, even with a perfect heatsink.`, _t('The circuit inside burns through.'), _t('Reduce the current or pick a larger MOSFET.'), i, s.id, 'A');
      if (ds > s.vds) add('burn', p, 'ds', _t`${nm} gets too much voltage`, fV(ds), _t`It can take ${fV(s.vds)}.`, _t('Pick another type.'), ds, s.vds, 'V');
      if (o.b.I[0] > 0.02) add('risk', p, 'rev', _t`${nm} is mounted backwards`, _t`${fA(o.b.I[0])} flows through the built-in diode.`, _t('A MOSFET always conducts from source to drain, even when it is off. The load can then not be switched off.'), _t('Swap D and S: S goes to GND, D to the load\'s minus.'));
    }
    else if (p.type === 'npn') {
      const [ic, ib] = o.e.I, ce = V(id + 'C', id + 'E'), P = Math.abs(ic * ce) + Math.abs(ib * V(id + 'B', id + 'E')), Tj = TA + 200 * P; if (ic > 0.0005) works(p, 'on'); use(p, _t('current'), ic, 0.6, 'A'); use(p, _t('heat'), Tj, 150, '°C');
      if (ib > 0.05) add('burn', p, 'ib', _t`The base of ${nm} gets too much current`, _t`${fA(ib)} into the base.`, _t('Base to emitter is a diode. Without a resistor nothing limits the current, so both the transistor and the pin can fail.'), _t('Put 1 kΩ between the pin and the base.'), ib, 0.05, 'A');
      if (ic > 0.6) add('burn', p, 'ic', _t`${nm} cannot handle the current`, _t`${fA(ic)} through it. The limit is 600 mA.`, _t('The circuit inside burns through.'), _t('Use an IRLZ44N for larger loads.'), ic, 0.6, 'A');
      else if (Tj > 150) add('burn', p, 'T', _t`${nm} overheats`, _t`${fW(P)} gives ${fT(Tj)}. It can take 150 °C.`, ce > 0.5 ? _t('It is not fully on: the base current is too small for the load.') : _t('Too much current.'), _t('Use an IRLZ44N, or lower the base resistor to 470 Ω–1 kΩ.'), Tj, 150, '°C');
      else if (Tj > 90) add('risk', p, 'T', _t`${nm} gets hot`, _t`${fW(P)} gives ${fT(Tj)}.`, _t('It is close to its limit.'), _t('Use an IRLZ44N.'), Tj, 90, '°C');
      if (V(id + 'E', id + 'B') > 6) add('burn', p, 'rev', _t`${nm} is reversed`, _t`${fV(V(id + 'E', id + 'B'))} in reverse between base and emitter.`, _t('It can take 6 V.'), _t('Check the pins E, B and C.'));
    }
    else if (p.type === 'l298n' || p.type === 'l293d') {
      const L298 = p.type === 'l298n', vs = L298 ? '12V' : 'VCC2', g = L298 ? 'GND' : 'GND1', s = o.spec; let P = 0;
      const okS = power(p, vs, g, L298 ? 5 : 4.5, L298 ? 35 : 36, L298 ? 46 : 36.5, nm);
      if (!L298) power(p, 'VCC1', g, 4.5, 5.5, 7.5, _t('The logic in ') + nm); else if (C.used(id + '5V') && !p.reg) power(p, '5V', g, 4.5, 5.5, 7, _t('The logic in ') + nm);
      if (okS && !st.on) add('fail', p, 'log', _t`The logic in ${nm} has no power`, _t`${L298 ? '5V' : 'VCC1'} has ${fV(V(id + (L298 ? '5V' : 'VCC1'), id + g))} and needs 5 V.`, L298 ? _t('Without the 5 V jumper the 5V terminal must be powered externally. With the jumper, the 12V terminal needs at least 7 V.') : _t('VCC1 powers the logic, VCC2 powers the motors. Both are needed.'), L298 ? _t('Feed at least 7 V to the 12V terminal with the jumper on, or remove the jumper and feed the 5V terminal from the Arduino\'s 5V.') : _t('Connect VCC1 to 5V.'));
      for (const k in o.o) { const q = o.o[k], i = Math.max(Math.abs(q.hi.I[0]), Math.abs(q.lo.I[0])); for (const e of [q.hi, q.lo]) P += Math.abs(e.I[0] * (v[e.n[0]] - v[e.n[1]])); if (i > 0.005) works(p, 'on'); use(p, _t`current on ${k}`, i, s.max, 'A'); if (i > s.max * 1.02) add('burn', p, 'I' + k, _t`${nm} cannot handle the motor current`, _t`${fA(i)} on ${k}. It can take ${fA(s.max)} per channel.`, _t('A motor draws the most when it starts or stalls.'), L298 ? _t('Use a stronger driver, for example a BTS7960.') : _t('Use an L298N or one MOSFET per motor.'), i, s.max, 'A'); }
      if (o.reg) P += Math.abs(o.reg.I[0]) * (V(id + vs, id + '5V')); const Tj = TA + s.th * P; use(p, _t('heat'), Tj, s.tj, '°C');
      if (Tj > s.tj) add('burn', p, 'T', _t`${nm} overheats`, _t`${fW(P)} of heat gives ${fT(Tj)} inside.`, _t('This old driver loses about 2 V, and all of it becomes heat.'), _t('Run less current or use a modern driver (TB6612FNG, DRV8833).'), Tj, s.tj, '°C'); else if (Tj > 85) add('risk', p, 'T', _t`${nm} gets hot`, _t`${fW(P)} of heat gives ${fT(Tj)} inside.`, _t('It loses about 2 V, and all of it becomes heat.'), _t('Give it air, and keep it away from PLA.'), Tj, 85, '°C');
      if (L298 && p.reg) { const x = V(id + '12V', id + 'GND'); if (x > 12.6) add('risk', p, 'reg', _t`Remove the 5 V jumper on ${nm}`, _t`The supply is ${fV(x)}. With the jumper on, the limit is 12 V.`, _t('The small regulator on the module gets too hot.'), _t('Remove the jumper and feed the 5V terminal from the Arduino.'), x, 12, 'V'); if (C.members(id + '5V').some(([q, k]) => k === '5V' && T[q.type].board)) add('risk', p, 'double', _t`Two 5 V sources are tied together`, _t`${nm} has its jumper on and outputs 5 V on its 5V terminal, which is connected to the board's 5V.`, _t('Two regulators fighting can push current backwards into each other, especially with USB plugged in.'), _t('Remove the jumper if the board should power the module, or remove the wire.')); }
    }
    else if (p.type === 'relay') {
      if (power(p, 'VCC', 'GND', 4.5, 5.5, 6.5, nm)) works(p, 'on'); const i = Math.max(Math.abs(o.a.I[0]), Math.abs(o.b.I[0])); use(p, _t('contact current'), i, 10, 'A');
      if (i > 10) add('fire', p, 'I', _t`The contact in ${nm} welds shut`, fA(i), _t('The relay is rated 10 A.'), _t('Reduce the current.'), i, 10, 'A');
      if (C.used(id + 'IN') && C.used(id + 'VCC') && p.trig === 'LOW' && V(id + 'IN', id + 'GND') > 2.6 && o.d.I[0] > 0.0001) add('fail', p, 'esp', _t`${nm} may not switch off`, _t`The pin is HIGH but only gives ${fV(V(id + 'IN', id + 'GND'))}. The module is powered with ${fV(V(id + 'VCC', id + 'GND'))}.`, _t('A little current still flows through the input, so the relay may stay on.'), _t('Use a module for 3.3 V logic, or drive IN through a transistor.'));
    }
    else if (p.type === 'opto') { ledCheck(p, o.d, 'A', 'K', 1.2, _t`The LED in ${nm}`, 'on'); const i = o.e.I[0]; use(p, _t('output current'), i, 0.05, 'A'); if (i > 0.05) add('burn', p, 'I', _t`The output of ${nm} cannot handle the current`, fA(i), _t('It can take 50 mA.'), _t('Let it drive a MOSFET.'), i, 0.05, 'A'); }
    else if (p.type === 'buck') {
      const i = -o.out.I[0], ui = V(id + 'IN+', id + 'IN-'), uo = V(id + 'OUT+', id + 'OUT-'); use(p, _t('current'), i, 2, 'A'); if (power(p, 'IN+', 'IN-', 4, 35, 40, nm)) { if (uo > 0.9 * p.V) works(p, 'on'); else if (i < 2.9) add('fail', p, 'low', _t`${nm} gets too little input voltage`, _t`In: ${fV(ui)}, out: ${fV(uo)}.`, _t('A step-down can only lower the voltage, and needs about 1.5 V more in than out.'), _t`Feed it at least ${fV(+p.V + 1.5)}.`); }
      if (i > 3) add('burn', p, 'I', _t`${nm} is overloaded`, _t`The load wants more than 3 A.`, _t('The module can take 3 A peaks and about 2 A continuously.'), _t('Reduce the load or pick a larger module.'), i, 3, 'A'); else if (i > 2) add('risk', p, 'I', _t`${nm} gets hot`, _t`It delivers ${fA(i)}.`, _t('Without a heatsink the module can take about 2 A continuously.'), _t('Add a heatsink or reduce the load.'), i, 2, 'A');
      if (C.used(id + 'OUT+') && uo > +p.V + 0.4) add('risk', p, 'back', _t`${nm} is being back-fed`, _t`The output has ${fV(uo)} from another source.`, _t('The module can be damaged.'), _t('Use one source per plus line.'));
    }
    else if (p.type === 'v7805') { const P = Math.max(0, o.reg.I[0] * V(id + 'IN', id + 'OUT')), Tj = TA + 65 * P; if (power(p, 'IN', 'GND', 7, 25, 35, nm)) works(p, 'on'); use(p, _t('heat'), Tj, 125, '°C'); if (Tj > 125) add('burn', p, 'T', _t`${nm} overheats`, _t`${fW(P)} of heat gives ${fT(Tj)} without a heatsink.`, _t('The regulator lowers the voltage by burning off the difference.'), _t('Use a step-down (LM2596), which barely gets warm.'), Tj, 125, '°C'); else if (Tj > 75) add('risk', p, 'T', _t`${nm} gets hot`, _t`${fW(P)} of heat gives ${fT(Tj)}.`, _t('It burns off the difference between input and output.'), _t('Add a heatsink or use a step-down.'), Tj, 75, '°C'); }
    else if (p.type === 'fuse') { const i = Math.abs(o.e.I[0]); if (i > 1e-6) works(p, 'on'); if (!st.blown) use(p, _t('current'), i, +p.A, 'A');
      if (!st.blown && i > p.A * (C.x.stall ? 1.5 : 1.02)) add('risk', p, 'over', _t`${nm} (${fA(+p.A)}) is overloaded but does not blow right away`, i > p.A * 2.1 ? _t`${fA(i)} flows through it. It can take up to 30 minutes before it blows.` : _t`${fA(i)} flows through it. It can hold for an hour or more.`, _t('A fuse is slow near its rating. Until it blows, everything behind it gets the full current.'), _t('Find out why the current is so high. If it is meant to be, the fuse, the wires and the power source must all be rated for it.'), i, +p.A, 'A'); if (st.blown) { works(p, 'on'); add('risk', p, 'blown', _t`${nm} (${fA(+p.A)}) blows`, _t`The current tried to reach ${fA(st.blown)}, so the fuse broke the circuit.`, _t('The fuse did its job: without it something else would have burned. But the fault is still there.'), _t('Find out why the current got so high before replacing the fuse. Never fit a larger one to "fix" it.'), st.blown, +p.A, 'A'); } }

    // Coils: what happens when the current is cut?
    if (t.ind && (p.type !== 'custom' || p.coil) && Math.abs(o.e.I[0]) > 0.01) {
      const A = id + '+', K = id + '-', on = [...C.members(A), ...C.members(K)], hb = on.some(([q]) => ['l298n', 'l293d'].includes(q.type)), dio = C.parts.some(q => q.type === 'diode' && ((C.same(q.id + '.A', A) && C.same(q.id + '.K', K)) || (C.same(q.id + '.A', K) && C.same(q.id + '.K', A))));
      const sw = on.find(([q, k]) => (q.type === 'fet' && k !== 'G') || (q.type === 'npn' && k !== 'B') || (T[q.type].board && T[q.type].board.io.includes(k)));
      if (!hb && !dio && sw) add('risk', p, 'fly', _t`${nm} has no protection diode`, _t`When ${label(sw[0])} cuts the current, the coil in ${nm} wants to keep driving it.`, _t('That creates a voltage spike of tens to hundreds of volts. It can destroy the transistor or the pin, and often makes the Arduino restart.'), _t`Put a diode (1N5819 or 1N4007) across ${nm}, with the ring towards plus.`);
    }
  }
}

function boardCheck(C, p, o, st, add, works, boot, use) {
  const B = o.B, v = C.net.v, nm = label(p), g = v[o.g], L = v[o.L] - g, v5 = v[o.v5] - g, v3 = v[o.v3] - g, esp = B.L < 4, id = p.id + '.', usbOn = !o.usb.off; let src = 0, snk = 0;
  const anyGnd = B.gnds.some(x => C.used(id + x)) || C.used(id + 'J-');
  if (st.alive && L > (esp ? 3 : 4.5)) works(p, 'on');
  if (v5 < -0.4 || v3 < -0.4) add('burn', p, 'pol', _t`${nm} gets reversed voltage`, _t`${fV(Math.min(v5, v3))} on the board's supply.`, _t('Plus and minus are swapped. The 5V and 3V3 pins have no protection, so the processor dies instantly.'), _t('Swap plus and minus.'));
  if (!esp && v5 > 5.6) add(v5 > 6 ? 'burn' : 'risk', p, '5v', _t`Too much voltage on 5V on ${nm}`, _t`${fV(v5)}. The processor can take 6 V at most and wants 5.5 V or less.`, _t('The 5V pin goes straight into the processor, past the regulator. Everything on 5V dies at the same time.'), _t('Connect 7–12 V to VIN or the DC jack instead, or step down to 5 V.'), v5, 5.5, 'V');
  if (v3 > 3.65) add('burn', p, '3v', _t`Too much voltage on 3V3 on ${nm}`, _t`${fV(v3)}. The limit is 3.6 V.`, _t('The pin goes straight into the 3.3 V circuits.'), _t('Never feed 5 V to the 3V3 pin.'), v3, 3.6, 'V');
  if (esp && v5 > 6) add(v5 > 12 ? 'burn' : 'risk', p, 'vin5', _t`Too much voltage on VIN on ${nm}`, fV(v5), _t('The pin is meant for 5 V. The regulator burns off the rest and gets very hot.'), _t('Feed it 5 V.'), v5, 5.5, 'V');
  if (st.alive && !esp && L < 4.5) add('risk', p, 'low', _t`${nm} gets too little voltage`, _t`${fV(L)} on 5V. The board is made for at least 4.5 V.`, _t('The processor can miscalculate or restart, and servos and sensors become unreliable.'), _t('Check what is pulling the voltage down, or change power source.'), L, 4.5, 'V');
  if (!esp) {
    const vin = v[o.vin] - g; if (C.used(id + 'VIN') && vin < -0.4) add('burn', p, 'vinpol', _t`Reversed voltage on VIN on ${nm}`, fV(vin), _t('Unlike the DC jack, the VIN pin has no reverse polarity protection.'), _t('Swap plus and minus.'));
    if (vin > 20) add('burn', p, 'vin', _t`Too much voltage on VIN on ${nm}`, _t`${fV(vin)}. The absolute maximum is 20 V.`, _t('The regulator breaks down and passes the full voltage to the processor.'), _t('Use 7–12 V.'), vin, 20, 'V'); else if (vin > 12.6) add('risk', p, 'vin', _t`High voltage on VIN on ${nm}`, _t`${fV(vin)}. The recommended range is 7–12 V.`, _t('The regulator burns off everything above 5 V and gets hot.'), _t('Use 7–9 V.'), vin, 12, 'V');
    else if (vin > 1 && vin < 6.3 && !usbOn && L < 4.6) add('fail', p, 'vinlow', _t`VIN on ${nm} is too low`, _t`${fV(vin)} in only gives ${fV(v5)} on 5V.`, _t('The regulator needs at least about 7 V in to give 5 V.'), _t('If you have 5 V, connect it to the 5V pin. Otherwise feed VIN with 7–12 V.'), vin, 7, 'V');
  }
  const Ir = o.reg.I[0], Pr = Math.max(0, Ir * (v[o.reg.n[0]] - v[o.reg.n[1]])), Tj = TA + B.th * Pr; use(p, _t('heat in the regulator'), Tj, 125, '°C');
  if (Tj > 125) add(Tj > 150 ? 'burn' : 'risk', p, 'regT', _t`The regulator on ${nm} overheats`, _t`It burns off ${fW(Pr)} (${fV(v[o.reg.n[0]] - v[o.reg.n[1]])} × ${fA(Ir)}), which means ${fT(Tj)}. It shuts down at about 150 °C.`, _t`The small regulator lowers the voltage to ${esp ? _t('3.3') : '5'} V by turning the rest into heat. It is made for small stuff, not motors.`, _t('Power the hungry parts directly from their own 5 V source. Share only GND with the board.'), Tj, 125, '°C');
  else if (Tj > 85) add('risk', p, 'regT', _t`The regulator on ${nm} gets hot`, _t`${fW(Pr)} of heat gives ${fT(Tj)}.`, _t('It lowers the voltage by turning the rest into heat.'), _t('Reduce the load on 5V, or feed it closer to 7 V.'), Tj, 85, '°C');
  if (usbOn) {
    const i = -o.usb.I[0]; use(p, _t('current from USB'), i, 0.5, 'A'); if (i > 0.5) { const tr = i > 1.4 ? C.trace(o.usb) : { ids: [], text: '' }; add(i > 1.4 ? 'burn' : 'risk', p, 'usb', i > 1.4 ? _t`Short circuit on 5V on ${nm}` : _t`USB is not enough for ${nm}`, i > 1.4 ? _t`USB is forced above ${fA(1.4)}. ${tr.text}` : _t`The circuit draws ${fA(i)} from USB. The port and the board's fuse are made for 500 mA.`, i > 1.4 ? _t('The fuse on a genuine board trips after a second or so. Cheap copies may lack it, and then the board or the computer\'s port can be damaged.') : _t('The voltage drops and the board restarts, or the fuse trips. This is the most common reason that "the servo acts weird".'), i > 1.4 ? _t('Break the highlighted path before you plug in USB.') : _t('Give motors, servos and LED strips their own 5 V source. Share only GND with the board.'), i, 0.5, 'A', tr.ids); }
    if (i < -0.02) add('risk', p, 'back', _t`Current is pushed back into the computer's USB`, _t`${fA(-i)} flows from your 5 V source through ${nm} to the USB port.`, _t('The board\'s 5V pin is connected to USB when nothing is on VIN. If the voltages differ slightly, they fight.'), _t('Put a 1N5819 between your 5 V source and the 5V pin, with the ring towards the board. Or unplug the 5V wire when USB is connected.'), -i, 0.02, 'A');
  }
  if (o.p3) { const i = o.p3.I[0]; use(p, _t('current from 3V3'), i, B.v3, 'A'); if (i > B.v3) add(i > (esp ? 0.7 : 0.15) ? 'burn' : 'risk', p, '3v3', _t`Too much current from 3V3 on ${nm}`, _t`${fA(i)}. The pin can deliver about ${fA(B.v3)}.`, _t('The small 3.3 V regulator gets too hot and the voltage drops.'), _t('Use a separate 3.3 V regulator for that load.'), i, B.v3, 'A'); }
  if (!st.alive && !boot && (anyGnd || C.used(id + '5V') || C.used(id + 'VIN'))) add('fail', p, 'dead', _t`${nm} gets no power`, usbOn ? _t`The supply is pulled down to ${fV(L)}.` : _t('USB is not plugged in and no other source powers the board.'), _t('The board is off, so no pins do anything.'), usbOn ? _t('Look for what is shorting 5V.') : _t('Plug in USB, or feed VIN (7–12 V) or 5V (exactly 5 V).'));
  for (const k in o.pins) {
    const q = o.pins[k], i = q.hi.I[0] - q.lo.I[0], d = q.d, u = v[q.n] - g, ic = q.up.I[0], id2 = q.dn.I[0], n = pinName(k), t = p.id + '.' + k;
    if (d === 1) src += Math.max(0, i); if (d === 0) snk += Math.max(0, -i);
    if (d === 1 || d === 0) {
      const a = Math.abs(i), high = d === 1; use(p, _t`current on ${n}`, a, B.rec, 'A'); if (a > 0.0001) works({ id: t }, 'on');
      if (a > B.pin) { const near = C.members(t).map(([x]) => x).filter(x => x !== p), mot = near.find(x => ['motor', 'custom', 'servo'].includes(x.type)), other = C.members(t).find(([x, y]) => y !== k && T[x.type].board && T[x.type].board.io.includes(y));
        add('burn', p, 'pin' + k, _t`${n} on ${nm} burns out`, _t`The pin is ${high ? 'HIGH' : 'LOW'} and ${high ? _t('sources') : _t('sinks')} ${fA(a)}. It can take ${fA(B.pin)} at most, and 20 mA is comfortable.`, mot ? _t`${label(mot)} draws far more than a pin can deliver. A pin is for signals, not for driving things.` : other ? _t`${n} and ${pinName(other[1])} are connected but want different things: one is HIGH and the other LOW.` : _t('There is too little resistance in the path, so the current gets too high. The transistor inside the processor melts, and sometimes the whole board dies.'), mot ? _t('Drive it with a MOSFET (IRLZ44N) and its own power source.') : other ? _t`Remove the connection, or set one of them to INPUT.` : _t`Put a resistor in series, at least ${fR(B.L < 4 ? 220 : 220)}.`, a, B.pin, 'A'); }
      else if (a > B.rec * 1.05) add('risk', p, 'pin' + k, _t`${n} on ${nm} is under heavy load`, _t`${fA(a)}. The recommended maximum is 20 mA, and 40 mA is where it breaks.`, _t('It works but wears on the pin.'), _t('Increase the resistance, or use a transistor.'), a, B.rec, 'A');
      if (!high && u > 0.3 * B.L || high && u < 0.6 * B.L) if (a <= B.pin) add('fail', p, 'lvl' + k, _t`${n} does not reach the right level`, _t`It is ${high ? 'HIGH' : 'LOW'} but sits at ${fV(u)}.`, _t('Something else is pulling on the pin.'), _t('Check what else is connected to it.'));
    }
    if (ic > 2e-5 || (u > (esp ? 3.65 : L + 0.5) && ic > 1e-6)) { const five = esp && u < 6 && L > 3, sen = C.members(t).find(([x]) => ['hcsr04', 'oled'].includes(x.type)); add(ic > 0.001 ? 'burn' : 'risk', p, 'ov' + k, _t`Too much voltage into ${n} on ${nm}`, _t`${fA(ic)} is pushed back into the processor. ${st.alive ? _t`The pin must not go above ${fV(L + 0.3)}.` : _t('The board is off, so no voltage may reach the pins.')}`, five ? _t`${sen ? label(sen[0]) : _t('Whatever is connected')} sends 5 V, but the ESP32 only tolerates 3.3 V on its pins.` : _t('The excess leaks through small protection diodes in the pin. They only take about 1 mA before burning out.'), five ? _t('Make a voltage divider: 1 kΩ from the signal to the pin and 2 kΩ from the pin to GND.') : _t('Lower the voltage with two resistors as a voltage divider, so the pin never gets more than the board\'s own voltage.'), ic, 0.001, 'A'); }
    if (id2 > 2e-5) add(id2 > 0.001 ? 'burn' : 'risk', p, 'neg' + k, _t`Negative voltage on ${n} on ${nm}`, _t`${fV(u)} relative to GND.`, _t('The pin must never go below GND. Often a power source is reversed.'), _t('Check the polarity.'), id2, 0.001, 'A');
    const m = (p.pins || {})[k] || 'in';
    if (!boot && st.alive && (m === 'in' || (m.m || m) === 'in') && d === null) { const z = C.net.z(q.n, o.g); if (z > 2e6) add('risk', p, 'float' + k, _t`${n} on ${nm} is floating`, _t('The pin is INPUT but nothing sets its voltage right now.'), _t('An input connected to nothing reads HIGH and LOW at random, so the button seems to press itself.'), B.noOut && B.noOut.includes(k) ? _t('Put 10 kΩ between the pin and GND.') : _t('Choose INPUT_PULLUP on the pin if the button goes to GND, or put 10 kΩ between the pin and GND.')); }
  }
  for (const [a, w] of [[src, _t('sources')], [snk, _t('sinks')]]) if (use(p, _t('all pins together'), a, B.tot, 'A'), true) if (a > B.tot) add('burn', p, 'tot', _t`The processor on ${nm} overheats`, _t`Together the pins ${w} ${fA(a)}. The limit is ${fA(B.tot)}.`, _t('Each pin may be fine on its own, but all the current goes through the same thin wires in the chip.'), _t('Use transistors for the loads, or larger resistors.'), a, B.tot, 'A'); else if (a > 0.75 * B.tot) add('risk', p, 'tot', _t`The pins on ${nm} are under heavy combined load`, _t`${fA(a)} of ${fA(B.tot)}.`, _t('All the current goes through the same wires in the chip.'), _t('Move some loads to transistors.'), a, B.tot, 'A');
}

/* ---------- Checks that do not depend on current ---------- */
function structure(C, add) {
  for (const p of C.parts) {
    const t = T[p.type], B = t.board, nm = label(p), id = p.id + '.';
    if (B) {
      for (const k of B.io) {
        if (!C.used(id + k)) continue; const m = mode(p, k), n = pinName(k), o = C.members(id + k);
        if (isOut(m.m) && (B.noOut || []).includes(k)) add('fail', p, 'noout' + k, _t`${n} can only be an input`, _t('The pin is set as an output.'), _t`On ${nm} that pin has no output stage.`, _t('Move to another pin.'));
        if (m.m === 'pullup' && (B.noOut || []).includes(k)) add('fail', p, 'nopu' + k, _t`${n} has no built-in pull-up`, _t('INPUT_PULLUP does nothing here.'), '', _t('Add your own 10 kΩ resistor, or change pin.'));
        if (m.m === 'pwm' && !B.pwm.includes(k)) add('fail', p, 'pwm' + k, _t`${n} cannot do PWM`, _t`analogWrite on ${n} only gives on or off.`, _t`PWM is available on ${B.pwm.slice(0, 8).map(pinName).join(', ')}${B.pwm.length > 8 ? _t(' and others') : ''}.`, _t('Move the wire to a PWM pin.'));
        if (!B.ana.includes(k) && o.some(([q, x]) => (q.type === 'pot' && x === 'mid') || (q.type === 'tmp36' && x === 'OUT'))) add('fail', p, 'ana' + k, _t`${n} cannot read analog values`, _t('An analog sensor is on a digital pin.'), _t('The pin only sees HIGH or LOW.'), _t`Move to ${B.ana.slice(0, 3).map(pinName).join(', ')} or similar.`);
        if (['D0', 'D1', 'G1', 'G3'].includes(k)) add('tip', p, 'ser' + k, _t`${n} is used by USB`, _t('The pin is shared with Serial and uploading.'), _t('Uploading code may fail when something is connected here.'), _t('Change pin if you can.'));
        if ((B.strap || []).includes(k)) add('tip', p, 'strap' + k, _t`${n} is read at startup`, _t('The ESP32 uses the pin to choose its boot mode.'), _t('Something pulling it high or low can keep the board from starting.'), _t('Switch to GPIO18, 19, 23, 32 or 33, for example.'));
        for (const [q, x] of o) { if (q.type === 'servo' && x === 'Signal' && m.m !== 'servo') add('fail', q, 'mode', _t`${label(q)} gets no servo signal`, _t`${n} is set to ${_t(MODES[m.m])}.`, _t('A servo needs short pulses from the Servo library.'), _t`Choose Servo for ${n} on the board.`); if (q.type === 'hcsr04' && x === 'Echo' && isOut(m.m)) add('burn', q, 'echo', _t`Echo is connected to an output`, _t`${n} is set to ${_t(MODES[m.m])}, but Echo is also an output.`, _t('Two outputs that want different things become a short circuit.'), _t`Set ${n} to INPUT.`); }
      }
      for (const q of C.parts) if (q.type === 'oled') for (const [x, y] of [['SDA', B.sda], ['SCL', B.scl]]) { const m = C.members(q.id + '.' + x).find(([r, k]) => r === p && B.io.includes(k)); if (m && !C.same(q.id + '.' + x, id + y)) add('fail', q, 'i2c', _t`${label(q)} is on the wrong pins`, _t`${x} is on ${pinName(m[1])}.`, _t`On ${nm}, SDA is ${pinName(B.sda)} and SCL is ${pinName(B.scl)}.`, _t('Move the wires.')); }
      for (const r of p.rules || []) if (r.if && r.then && !C.used(id + r.if)) add('tip', p, 'rule' + r.if, _t`The rule reads ${pinName(r.if)}, which is not connected`, '', _t('The rule only gets random values.'), _t('Connect something, or change the rule.'));
    }
    if (p.type === 'capacitor' && CAPS[p.kind].C >= 1e-5) for (const x of '+-') { const m = C.members(id + x).find(([q, k]) => T[q.type].board && T[q.type].board.io.includes(k) && isOut(mode(q, k).m)); if (m) add('risk', p, 'surge', _t`${nm} is directly on ${pinName(m[1])}`, _t('An empty capacitor is like a short circuit until it has charged.'), _t('Every time the pin changes it takes a surge far above 40 mA. Over time it fails.'), _t('Put at least 220 Ω between the pin and the capacitor, or move the capacitor to 5V and GND.')); }
    if (p.type === 'fet' || p.type === 'npn') { const a = C.members(id + (p.type === 'fet' ? 'G' : 'B')); if (!a.length) add('fail', p, 'control', _t`Nothing controls ${nm}`, _t`${p.type === 'fet' ? 'Gate (G)' : _t('The base (B)')} is not connected.`, _t('It is then off, or turns on at random.'), _t('Connect it to a pin on the board, through a resistor.')); }
    if (t.src && t.terms.every(x => !C.used(id + x))) add('tip', p, 'loose', _t`${nm} is not connected`, '', '', _t('Run wires from plus and minus, or remove it.'));
    if (p.type === 'battery' && BATT[p.kind].li && C.used(id + '+') && !C.parts.some(q => q.type === 'fuse')) add('risk', p, 'lifuse', _t`${nm} has no fuse`, _t`${_t(p.kind)} can deliver tens of amps if something goes wrong.`, _t('Lithium is the most common cause of fire in hobby builds. The fuse is the difference between a dead wire and a fire.'), _t('Put a fuse right next to plus, and use a cell with a protection circuit or a BMS.'));
  }
}

const MODES = { in: 'INPUT', pullup: 'INPUT_PULLUP', high: 'HIGH', low: 'LOW', sink: 'LOW only', pwm: 'PWM', blink: 'blinks', servo: 'Servo', tone: 'tone' };
const mode = (p, k) => { const m = (p.pins || {})[k]; return m ? (typeof m === 'string' ? { m } : m) : { m: 'in' }; };
const drive = m => ({ high: 1, low: 0, sink: 0, pwm: 1, blink: 1, servo: 1, tone: 1, pullup: 'pu' }[m] ?? null);

/* ---------- The full check: many states ---------- */
function* check(d0) {
  const C = new Circuit(d0), d = C.d, best = new Map(), near = new Map(), did = {}, live = {}; let cur = null, bad = 0, N = 0;
  const use = (p, what, val, lim, unit) => { const f = unit === '°C' ? (val - TA) / (lim - TA) : val / lim, o = near.get(p.id); if (f > 0.005 && !(o && o.f >= f)) near.set(p.id, { id: p.id, what, val, lim, unit, f, when: cur.text }); };
  const add = (sev, p, key, title, what, why, fix, val, lim, unit, ids) => { if (key === 'dead' && cur && !cur.now) return; const k = p.id + '|' + key, o = best.get(k); if (o && RANK[o.sev] >= RANK[sev]) return; best.set(k, { k, sev, id: p.id, title, what, why, fix, val, lim, unit, ids: ids || [], when: cur ? cur.text : '', now: !cur || cur.now }); };
  const works = (p, w) => { (did[p.id] ||= {})[w] = 1; if (!cur || cur.now) (live[p.id] ||= {})[w] = 1; };
  const boards = d.parts.filter(p => T[p.type].board && T[p.type].terms.some(x => C.used(p.id + '.' + x))), ext = d.parts.some(p => T[p.type].src && T[p.type].terms.some(x => C.used(p.id + '.' + x)));
  const active = ext || boards.some(p => p.usb); structure(C, add);
  // States that can change
  const ctl = [], base = { pins: {}, c: {}, usb: {} };
  for (const p of d.parts) {
    const t = T[p.type], nm = label(p);
    if (t.board && boards.includes(p)) {
      const outs = []; base.pins[p.id] = {}; for (const k of t.board.io) if (C.used(p.id + '.' + k)) { let m = mode(p, k).m; if ((p.rules || []).some(r => r.then === k) && !isOut(m)) m = 'low'; if ((t.board.noOut || []).includes(k) && m !== 'in') continue; base.pins[p.id][k] = drive(m); if (isOut(m) && m !== 'sink') outs.push(k); }
      if (p.excl) { const on = outs.filter(k => base.pins[p.id][k] === 1); for (const k of on.slice(1)) base.pins[p.id][k] = 0; for (const k of outs) if (k !== on[0]) ctl.push({ g: p.id, f: x => { for (const j of outs) x.pins[p.id][j] = j === k ? 1 : 0; }, t: _t`${pinName(k)} is HIGH` }); }
      else for (const k of outs) { const n = base.pins[p.id][k] ? 0 : 1; ctl.push({ f: x => { x.pins[p.id][k] = n; }, t: _t`${pinName(k)} is ${n ? 'HIGH' : 'LOW'}`, up: n }); }
      if (ext) ctl.push({ f: x => { x.usb[p.id] = !p.usb; }, t: p.usb ? _t`USB is unplugged from ${nm}` : _t`USB is plugged into ${nm}` });
    }
    if (t.ctl && t.terms.some(x => C.used(p.id + '.' + x))) for (const val of t.vals) if (val !== p[t.ctl]) ctl.push({ g: 'c' + p.id, f: x => { x.c[p.id] = val; }, up: val === true ? 1 : 0, t: val === true ? (p.type === 'switch' || p.type === 'tilt' ? _t`${nm} is on` : _t`${nm} is pressed`) : val === false ? (p.type === 'switch' || p.type === 'tilt' ? _t`${nm} is off` : _t`${nm} is released`) : p.type === 'pot' ? _t`${nm} is turned to ${val ? 'max' : _t('zero')}` : _t`there is ${val ? _t('bright light') : _t('darkness')} at ${nm}` });
  }
  const stall = d.parts.some(p => T[p.type].stalls && T[p.type].terms.some(x => C.used(p.id + '.' + x))) || boards.some(p => T[p.type].board.peak), mots = d.parts.some(p => T[p.type].stalls);
  const enter = (ix, st, boot) => { // sets up one state and describes it in cur
    const x = { pins: {}, c: {}, usb: {}, stall: st, warm: N > 0 }; for (const b in base.pins) x.pins[b] = { ...base.pins[b] }; for (const i of ix) ctl[i].f(x); if (boot) for (const b in x.pins) for (const k in x.pins[b]) x.pins[b][k] = null;
    const tx = ix.map(i => ctl[i].t); if (st) tx.push(mots ? _t('motors and servos start or stall') : _t('the ESP32 transmits over Wi-Fi')); if (boot) tx.unshift(_t('the board is starting and the code has not begun')); cur = { now: !tx.length, text: tx.length > 4 ? _t('several things are on at once') : tx.length > 1 ? tx.slice(0, -1).join(', ') + _t(' and ') + tx[tx.length - 1] : tx[0] || '' };
    for (const p of d.parts) if (p.type === 'fuse' && C.state) delete (C.state[p.id] || {}).blown; // every state starts with whole fuses
    N++; return x;
  };
  const run = (ix, st, boot) => { const x = enter(ix, st, boot); if (!C.solve(x)) { bad++; return; } diagnose(C, add, works, boot, use); };
  let full = false;
  if (active && d.wires.length) {
    const sts = stall ? [false, true] : [false], n = ctl.length, jobs = []; const clash = ix => { const s = new Set(); for (const i of ix) if (ctl[i].g) { if (s.has(ctl[i].g)) return true; s.add(ctl[i].g); } return false; };
    if (n <= 8) { full = true; for (let m = 0; m < 1 << n; m++) { const ix = []; for (let i = 0; i < n; i++) if (m >> i & 1) ix.push(i); if (!clash(ix)) jobs.push(ix); } jobs.sort((a, b) => a.length - b.length); }
    else { jobs.push([]); for (let i = 0; i < n; i++) jobs.push([i]); const all = ctl.map((c, i) => c.up === 1 ? i : -1).filter(i => i >= 0), off = ctl.map((c, i) => c.up === 0 && !c.g ? i : -1).filter(i => i >= 0); if (all.length > 2 && !clash(all)) jobs.push(all); if (off.length > 2) jobs.push(off); if (n <= 60) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (!clash([i, j])) jobs.push([i, j]); }
    const total = jobs.length * sts.length + (boards.length ? 1 : 0);
    for (const st of sts) for (const j of jobs) { run(j, st); if (N % 4 === 0) yield { done: N, total }; }
    if (boards.length) run([], false, true);
    // PWM lowers the average voltage to motors: accept it if the average is within the limit
    const px = { pins: {}, c: {}, usb: {} }; let anyP = false; for (const p of boards) { px.pins[p.id] = { ...base.pins[p.id] }; for (const k in px.pins[p.id]) { const m = mode(p, k); if (m.m === 'pwm') { px.pins[p.id][k] = { d: (m.v ?? 50) / 100 }; anyP = true; } } }
    if (anyP) for (const p of d.parts) if (p.type === 'motor' && best.get(p.id + '|V')?.sev === 'risk' && C.run(px) && Math.abs(C.avg(p.id + '.+', p.id + '.-')) <= C.o[p.id].spec.max) { best.delete(p.id + '|V'); const u = Math.abs(C.avg(p.id + '.+', p.id + '.-')), m = C.o[p.id].spec.max; near.set(p.id, { id: p.id, what: _t('average voltage'), val: u, lim: m, unit: 'V', f: u / m, when: '' }); }
    // Batteries run down: find the voltage where something first stops working
    if (!bad && ![...best.values()].some(i => RANK[i.sev] >= 4)) for (const b of d.parts) if (b.type === 'battery' && C.used(b.id + '.+') && C.used(b.id + '.-')) {
      const s = BATT[b.kind], on = ctl.map((c, i) => c.up === 1 ? i : -1).filter(i => i >= 0), js = [[], ...ctl.map((c, i) => [i])]; if (on.length > 1 && !clash(on)) js.push(on); let known = null, was = 1;
      for (const f of s.li ? [1, 0.93, 0.87, 0.8] : [1, 0.9, 0.82, 0.74, 0.66]) {
        const hit = new Map(), note = (p, k, title, st) => { k = p.id + '|' + k; if (!hit.has(k)) hit.set(k, { title, text: cur.text }); };
        for (const st of sts) for (const j of js) { const x = enter(j, st); x.low = { [b.id]: f }; if (!C.solve(x)) { note(b, 'solve', _t('the circuit can no longer be calculated')); continue; }
          diagnose(C, (sev, p, key, title) => { if (RANK[sev] < 4 && /^(under|low|dead|vinlow|osc|log|half|drive|lvl.*)$/.test(key)) note(p, key, title); }, (p, w) => { if (w === 'weak' && !st) note(p, 'weak', _t`${label(p)} is too weak to turn`); }); }
        if (!known) { known = hit; continue; }
        const fresh = [...hit].filter(([k]) => !known.has(k) && !best.has(k)).map(e => e[1]); if (!fresh.length) { was = f; continue; }
        const list = [...new Set(fresh.map(h => h.title))].slice(0, 3).join('. ') + '.', nm = label(b); cur = { now: false, text: fresh[0].text ? _t`${nm} has dropped to ${fV(s.E * f)} and ${fresh[0].text}` : _t`${nm} has dropped to ${fV(s.E * f)}` };
        if (was === 1) add('risk', b, 'drained', _t`${nm} gives out early`, list, _t`A new one has about ${fV(s.E)}. The voltage falls as it drains, and it sags more under load.`, _t('Use a power source with more voltage to spare, or a step-down from a higher voltage.'));
        else add('tip', b, 'drained', _t`${nm} works down to about ${fV(s.E * was)}`, list, _t`A new one has about ${fV(s.E)}. The voltage falls as it drains, and it sags more under load.`, _t('Change or charge it in time. Measure the voltage when things start to act up.'));
        break;
      }
      yield { done: N, total: Math.max(N, total) };
    }
    cur = null;
    if (!bad) for (const p of d.parts) {
      const w = did[p.id] || {}, nm = label(p), t = T[p.type], id = p.id + '.', on = t.terms.some(x => C.used(id + x)); if (!on || w.on || [...best.values()].some(b => b.id === p.id && b.sev !== 'tip')) continue;
      if (p.type === 'led' || p.type === 'rgb') add('fail', p, 'never', w.rev ? _t`${nm} is reversed` : _t`${nm} never lights up`, w.rev ? _t('It gets voltage, but the wrong way.') : _t`No current flows through ${nm} in any state.`, w.rev ? _t('An LED only conducts from anode (the long leg) to cathode.') : _t('Either the circuit is not closed, or the pin is not set as an output.'), w.rev ? _t('Turn it around: anode (A) towards plus, cathode (K) towards GND.') : _t('Follow the path from plus to GND. Click the board and check that the pin is an output.'));
      else if (p.type === 'motor') add('fail', p, 'never', w.weak ? _t`${nm} is too weak to turn` : _t`${nm} never turns`, w.weak ? _t`It gets too little voltage. It needs at least ${fV(C.o[p.id].spec.min)}.` : _t('No current flows through it in any of the states.'), w.weak ? _t('The voltage is lost somewhere else in the circuit.') : _t('The circuit is not closed, or whatever should control it does not turn on.'), _t('Follow the path from plus to minus. Check that the controlling pin is an output.'));
      else if (['oled', 'lcd', 'hcsr04', 'servo', 'tmp36', 'relay', 'neo', 'custom', 'buck', 'v7805'].includes(p.type)) add('fail', p, 'never', _t`${nm} gets no power`, _t('The supply pins are at 0 V in every state.'), '', _t('Check that plus and GND go all the way to the power source.'));
      else if (['fet', 'npn', 'l298n', 'l293d', 'opto', 'resistor'].includes(p.type)) add('fail', p, 'never', _t`${nm} is never used`, _t('No current flows through it in any state.'), _t('The circuit is not closed there, or the control pin is not an output.'), _t('Follow the current\'s path from plus to minus.'));
    }
  }
  // Merge identical wire warnings into one row
  for (const sev of ['fire', 'risk']) { const w = [...best.values()].filter(i => i.sev === sev && i.k.endsWith('|w')); if (w.length > 1) { const m = w.reduce((a, b) => (b.val / b.lim > a.val / a.lim ? b : a)); for (const i of w) if (i !== m) best.delete(i.k); m.ids = w.map(i => i.id); m.title = w.length + (sev === 'fire' ? _t(' wires get dangerously hot') : _t(' wires are too thin for the current')); m.what = m.what.replace(_t('through the wire'), _t('through the worst one')); } }
  const cause = i => /\|(short|usb|pol|charge|5v)$/.test(i.k) ? 1 : 0; // causes before consequences
  const issues = [...best.values()].sort((a, b) => RANK[b.sev] - RANK[a.sev] || (b.now - a.now) || cause(b) - cause(a));
  return { issues, near: [...near.values()].sort((a, b) => b.f - a.f), tested: N, full, bad, active, empty: !d.wires.length, live, verdict: bad ? 'unknown' : !d.wires.length || !active ? 'idle' : issues.some(i => RANK[i.sev] >= 4) ? 'danger' : issues.some(i => i.sev === 'risk') ? 'risk' : issues.some(i => i.sev === 'fail') ? 'fail' : 'ok' };
}
function checkAll(d) { const g = check(d); let r; do r = g.next(); while (!r.done); return r.value; }

// have: what the user owns, set by the interface. { values: [resistor values in ohms], irlz44n: true }
root.Engine = { have: {}, norm, localName, localize, Circuit, check, checkAll, diagnose, T, BOARDS, BATT, CAPS, CABLE, LEDS, FETS, MOTORS, DIOD, MODES, mode, drive, isOut, label, pinName, fA, fV, fW, fR, RANK };
if (typeof module !== 'undefined') module.exports = root.Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
