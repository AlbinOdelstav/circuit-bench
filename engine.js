/* Kopplingsbänken: beräkningsmotor. Ren JavaScript utan DOM, så den kan testas i Node (se test.js).

   Så fungerar den:
   1. compile() gör om kretsen till elektriska element mellan noder. Även sladdar är motstånd, så strömmen i varje sladd räknas ut.
   2. solve() löser Kirchhoffs strömlag i alla noder med Newton-iteration (olinjära dioder, transistorer, strömbegränsade källor).
      Resultatet kontrolleras alltid: summan av strömmarna i varje nod ska vara noll. Annars blir svaret "kan inte räkna".
   3. diagnose() jämför varje dels ström, spänning och effekt med dess gränsvärden.
   4. check() upprepar 2-3 för knappar i andra lägen, pinnar HIGH/LOW, motorer som fastnat, USB i/ur och kortets uppstart. */
(function (root) {
'use strict';

const RANK = { fire: 5, burn: 4, risk: 3, fail: 2, tip: 1 };
const num = (x, d) => { const a = Math.abs(x); const s = x.toFixed(d ?? (a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 2)); return (s.includes('.') ? s.replace(/\.?0+$/, '') : s).replace('.', ',').replace('-', '−'); };
const fA = i => Math.abs(i) >= 0.9995 ? num(i) + ' A' : Math.abs(i) >= 0.000995 ? num(i * 1000, Math.abs(i) < 0.01 ? 1 : 0) + ' mA' : Math.abs(i) < 5e-7 ? '0 mA' : num(i * 1e6, 0) + ' µA';
const fV = v => num(Math.abs(v) < 0.005 ? 0 : v) + ' V';
const fW = p => Math.abs(p) >= 0.9995 ? num(p) + ' W' : num(p * 1000, 0) + ' mW';
const fR = r => r >= 1e6 ? num(r / 1e6) + ' MΩ' : r >= 1e3 ? num(r / 1e3) + ' kΩ' : num(r) + ' Ω';
const fT = t => t > 300 ? 'över 300 °C' : 'cirka ' + Math.round(t) + ' °C';
const TA = 30; // antagen lufttemperatur runt delarna, °C

/* ---------- Element: ev(e, v) fyller e.I (ström in i elementet per ben) och e.J (derivator) ---------- */
const EV = {
  R(e, v) { const i = e.g * (v[0] - v[1]); two(e, i, e.g); },
  // Spänningskälla med inre resistans, strömgräns och ev. backspärr. Ben: [plus, minus]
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
  // Linjär regulator. Ben: [in, ut, jord]
  REG(e, v) {
    const drop = v[0] - e.drop - v[1], set = e.V - (v[1] - v[2]), g0 = 1 / e.R; let i, d;
    const inDrop = drop < set, x = (inDrop ? drop : set) * g0;
    const m = region(e, x < 0 ? -1 : x > e.lim ? 1 : 0);
    if (m < 0) { d = 1e-9; i = x * d / g0; }
    else if (m > 0) { d = 1e-3; i = e.lim + (x - e.lim) * d / g0; }
    else { i = x; d = g0; }
    e.I = [i, -i, 0]; e.J = inDrop ? [d, -d, 0, -d, d, 0, 0, 0, 0] : [0, -d, d, 0, d, -d, 0, 0, 0];
  },
  // Bryggsteg i drivkrets: leder från ben 0 till 1 när spänningen överstiger e.v
  DROP(e, v) { const x = v[0] - v[1] - e.v; if (e.off || x < 0) two(e, 1e-9 * (v[0] - v[1]), 1e-9); else two(e, x / e.R + 1e-9 * (v[0] - v[1]), 1 / e.R); },
  // Motor. Snurrar: drar i0 (belastning). Fastnar: rent motstånd
  MOT(e, v) {
    const x = v[0] - v[1], a = Math.abs(x), v0 = e.i0 * e.R;
    const m = e.stall ? 0 : region(e, a <= v0 ? 0 : Math.sign(x));
    if (!m) two(e, x / e.R, 1 / e.R); else two(e, m * (e.i0 + (m * x - v0) * e.gs), e.gs);
  },
  // N-kanals MOSFET. Ben: [D, G, S]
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
  // NPN. Ben: [C, B, E]
  BJT(e, v) {
    const f = e.be.lin(v[1] - v[2]), r = e.bc.lin(v[1] - v[0]), ic = f[0] - r[0] * (1 + 1 / e.br), ib = f[0] / e.bf + r[0] / e.br;
    e.I = [ic, ib, -ic - ib]; const gf = f[1], gr = r[1], a = 1 + 1 / e.br;
    // d ic: b: gf - a gr, e: -gf, c: a gr ; d ib: b: gf/bf + gr/br, e: -gf/bf, c: -gr/br
    const c = [a * gr, gf - a * gr, -gf], b = [-gr / e.br, gf / e.bf + gr / e.br, -gf / e.bf];
    e.J = [...c, ...b, -c[0] - b[0], -c[1] - b[1], -c[2] - b[2]];
  },
  // Ljusstyrd strömkälla (fototransistor, optokopplare). Ben: [C, E]
  PH(e, v) { const x = v[0] - v[1], t = Math.tanh(x / 0.15); if (x < 0) two(e, 1e-9 * x, 1e-9); else two(e, e.i * t + 1e-9 * x, e.i * (1 - t * t) / 0.15 + 1e-9); },
  CUR(e, v) { const x = v[0] - v[1], t = Math.tanh(x / 0.5); two(e, e.i * t, e.i * (1 - t * t) / 0.5 + 1e-9); },
  CAP(e, v) { const x = v[0] - v[1], g = e.dt ? e.C / e.dt : 1e-8; two(e, e.dt ? g * (x - e.v0) : g * x, g); }
};
// Källor har tre lägen: spärrar, reglerar, strömbegränsar. Hoppa aldrig direkt mellan ytterlägena, då kan iterationen fastna i en slinga
function region(e, n) { if (e.free) return n; const r = e.m === null || Math.abs(n - e.m) === 2 ? 0 : n; e.skip = r !== n; e.m = r; return r; }
function two(e, i, g) { e.I = [i, -i]; e.J = [g, -g, -g, g]; }

/* Diodövergång med SPICE-metoden för att begränsa steget (pnjlim) */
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

/* ---------- Nätet och lösaren ---------- */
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
    // Delar utan ledande förbindelse med resten får en egen svag referens (10 MΩ). En enda punkt per ö, så ingen ström kan gå där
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
  // Reservmetod för svåra kretsar: börja med extra läckage i alla noder och trappa ner det till noll
  homotopy() { this.v.fill(0); for (const j of this.junc) j.v = 0; for (const g of [1, 0.1, 0.01, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7]) this.newton(g, true); return this.newton(0, true); }
  newton(shunt = 0, warm = false) {
    const n = this.n, A = this.A, b = new Float64Array(n); let v = this.v; const loc = [0, 0, 0];
    for (const j of this.junc) j.free = false; for (const e of this.els) if (e.m !== undefined) { if (!warm) e.m = null; e.free = false; e.skip = false; }
    for (let it = 0; it < 120; it++) {
      A.fill(0); b.fill(0); for (let i = 0; i < n; i++) A[i * n + i] = 1e-9 + shunt; A[this.gnd * n + this.gnd] += 1; for (const i of this.ref) A[i * n + i] += 1e-7;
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
    // Oberoende kontroll: Kirchhoffs strömlag i varje nod med de verkliga (ej linjäriserade) kurvorna
    const s = new Float64Array(n); let big = 0; for (const j of this.junc) j.free = true; for (const e of this.els) e.free = true;
    for (const e of this.els) { const m = e.n.length; for (let r = 0; r < m; r++) loc[r] = v[e.n[r]]; EV[e.t](e, loc); for (let r = 0; r < m; r++) { s[e.n[r]] += e.I[r]; big = Math.max(big, Math.abs(e.I[r])); } }
    for (let i = 0; i < n; i++) if (i !== this.gnd && Math.abs(s[i] + (this.ref.includes(i) ? 1.01e-7 : 1e-9) * v[i]) > 2e-6 + 1e-5 * big) return false;
    return true;
  }
  // Hur mycket spänningen mellan två noder ändras per ampere (differentiell resistans)
  z(a, c) { const b = new Float64Array(this.n); b[a] += 1; if (c !== undefined) b[c] -= 1; this.back(b); return Math.abs(b[a] - (c !== undefined ? b[c] : 0)); }
}

/* ---------- Kort ---------- */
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

/* ---------- Komponenter ---------- */
const LEDS = { 'röd': 1.9, 'gul': 2.0, 'grön': 2.1, 'blå': 3.1, 'vit': 3.1 };
const led = (c, p, a, k, vf, tag) => c.net.diode(p.id + '.' + a, p.id + '.' + k, vf, 0.02, 0.05, 8, p.id, tag);
const OPEN = 1e-11;
const BATT = {
  '9V-block': { E: 9.4, R: 1.7, ok: 0.3, max: 1, mAh: 500, cell: 'alkaliskt' }, '6×AA (9 V)': { E: 9.5, R: 0.9, ok: 1, max: 2.5, mAh: 2200, cell: 'alkaliskt' }, '4×AA (6 V)': { E: 6.3, R: 0.6, ok: 1, max: 2.5, mAh: 2200, cell: 'alkaliskt' },
  '3×AA (4,5 V)': { E: 4.75, R: 0.45, ok: 1, max: 2.5, mAh: 2200, cell: 'alkaliskt' }, 'Li-jon 18650 (3,7 V)': { E: 4.15, R: 0.06, ok: 4, max: 8, mAh: 2500, cell: 'litium', li: 1 }, '2S LiPo (7,4 V)': { E: 8.35, R: 0.05, ok: 10, max: 20, mAh: 1500, cell: 'litium', li: 1 }
};
const CAPS = { '100 nF keramisk': { C: 1e-7, V: 50 }, '10 µF 25 V': { C: 1e-5, V: 25, pol: 1 }, '100 µF 16 V': { C: 1e-4, V: 16, pol: 1 }, '470 µF 16 V': { C: 4.7e-4, V: 16, pol: 1 }, '1000 µF 16 V': { C: 1e-3, V: 16, pol: 1 }, '1000 µF 6,3 V': { C: 1e-3, V: 6.3, pol: 1 } };
const DIOD = { '1N4007': { vf: 0.78, at: 0.1, rs: 0.1, max: 1, vr: 1000 }, '1N5819': { vf: 0.33, at: 0.1, rs: 0.12, max: 1, vr: 40 } };
const FETS = { 'IRLZ44N': { Vth: 2, K: 13.3, vgs: 16, vds: 55, id: 41, tj: 175, logic: 1 }, 'IRF520': { Vth: 3.5, K: 0.6, vgs: 20, vds: 100, id: 9.2, tj: 175 } };
const MOTORS = { 'TT-växelmotor (3–6 V)': { V: 6, R: 4, i0: 0.2, min: 2, max: 6.6, dead: 9 }, 'DC-motor 6/9 V': { V: 9, R: 9, i0: 0.12, min: 3, max: 9.9, dead: 14 }, 'N20-växelmotor 6 V': { V: 6, R: 8, i0: 0.08, min: 2, max: 6.6, dead: 9 }, '12 V-motor (775-typ)': { V: 12, R: 0.8, i0: 1.2, min: 5, max: 13.5, dead: 20 } };
const CABLE = { 'Dupont (AWG28)': { r: 0.06, ok: 1, max: 3 }, '0,5 mm²': { r: 0.015, ok: 3, max: 8 }, '1,5 mm²': { r: 0.005, ok: 10, max: 16 } };
const modR = (c, p, a, b, i, v, tag) => { const id = p.id + '.'; c.net.diode(id + b, id + a, 0.9, 0.5, 0.05, 0.3, p.id, 'rev'); return c.net.add('R', [id + a, id + b], { g: i / v, on: i / v }, p.id, tag || 'last'); };
const sw = (c, p, a, b, tag) => c.net.add('R', [p.id + '.' + a, p.id + '.' + b], { g: OPEN }, p.id, tag || 'kontakt');

const T = {};
const def = (id, o) => { T[id] = o; };
for (const k in BOARDS) def(k, { name: BOARDS[k].name, cat: 'Styrkort', board: BOARDS[k], pre: 'Kort', terms: [...BOARDS[k].io, ...BOARDS[k].gnds, '5V', '3V3', ...(k === 'esp32' ? [] : ['VIN']), ...(BOARDS[k].jack ? ['J+', 'J-'] : [])], props: { usb: true, pins: {}, rules: [], excl: false }, build: buildBoard(BOARDS[k]) });

def('batteri', { name: 'Batteri', cat: 'Ström', src: 1, terms: ['+', '-'], props: { typ: '9V-block' }, opts: { typ: Object.keys(BATT) },
  build(c, p) { const b = BATT[p.typ]; const e = c.net.add('SRC', [p.id + '.+', p.id + '.-'], { E: b.E, R: b.R, lim: 1e4 }, p.id, 'src'); return { src: e, spec: b, V: b.E }; } });
def('adapter', { name: 'Nätadapter', cat: 'Ström', src: 1, terms: ['+', '-'], props: { V: 5, A: 3 },
  build(c, p) { const e = c.net.add('SRC', [p.id + '.+', p.id + '.-'], { E: +p.V, R: 0.03, lim: p.A * 1.3, uni: 1 }, p.id, 'src'); return { src: e, V: +p.V }; } });
def('labb', { name: 'Labbaggregat', cat: 'Ström', src: 1, terms: ['+', '-'], props: { V: 5, A: 0.5 },
  build(c, p) { const e = c.net.add('SRC', [p.id + '.+', p.id + '.-'], { E: +p.V, R: 0.02, lim: +p.A, uni: 1 }, p.id, 'src'); return { src: e, V: +p.V }; } });
def('buck', { name: 'Step-down LM2596', cat: 'Ström', terms: ['IN+', 'IN-', 'OUT+', 'OUT-'], props: { V: 5 }, need: ['IN+', 'IN-', 'OUT+'],
  build(c, p) {
    const i = p.id + '.', N = c.net; N.add('R', [i + 'IN-', i + 'OUT-'], { g: 100 }, p.id, 'gnd'); const o = N.add('SRC', [i + 'OUT+', i + 'OUT-'], { E: +p.V, R: 0.05, lim: 3, uni: 1 }, p.id, 'ut'), q = N.add('CUR', [i + 'IN+', i + 'IN-'], { i: 0.005 }, p.id, 'in'); N.diode(i + 'IN-', i + 'IN+', 0.9, 1, 0.05, 0.1, p.id, 'rev');
    return { out: o, inn: q, set(x) { const s = x.s; s.i ??= 0.005; s.E ??= +p.V; o.E = Math.max(0, s.E); q.i = s.i; }, post(v, s) { const vi = v[q.n[0]] - v[q.n[1]], E = Math.max(0, Math.min(+p.V, vi - 1.2)), I = -o.I[0], vo = v[o.n[0]] - v[o.n[1]], ni = vi > 3 ? 0.005 + Math.max(0, I * vo) / 0.8 / vi : 0; const ch = Math.abs(ni - s.i) > 0.002 + 0.01 * s.i || Math.abs(E - s.E) > 0.02; s.i += (ni - s.i) * 0.7; s.E += (E - s.E) * 0.8; return ch; } };
  } });
def('v7805', { name: 'Regulator 7805', cat: 'Ström', terms: ['IN', 'GND', 'OUT'], props: {}, need: ['IN', 'GND', 'OUT'],
  build(c, p) { const i = p.id + '.'; const r = c.net.add('REG', [i + 'IN', i + 'OUT', i + 'GND'], { V: 5, R: 0.03, lim: 1.8, drop: 2 }, p.id, 'reg'); c.net.add('R', [i + 'IN', i + 'GND'], { g: 0.0005 }, p.id, 'egen'); c.net.diode(i + 'GND', i + 'IN', 0.9, 1, 0.05, 0.1, p.id, 'rev'); return { reg: r }; } });
def('sakring', { name: 'Säkring', cat: 'Ström', terms: ['1', '2'], props: { A: 1 },
  build(c, p) { const e = sw(c, p, '1', '2', 'säkring'); return { e, set(x) { e.g = x.s.blown ? OPEN : 1 / Math.max(0.02, 0.1 / p.A); }, post(v, s) { if (!s.blown && Math.abs(e.I[0]) > p.A * 1.5) { s.blown = Math.abs(e.I[0]); return true; } } }; } });

def('motstand', { name: 'Motstånd', cat: 'Grunddelar', terms: ['1', '2'], props: { R: 220, W: 0.25 },
  build(c, p) { return { e: c.net.add('R', [p.id + '.1', p.id + '.2'], { g: 1 / Math.max(0.1, +p.R) }, p.id, 'R') }; } });
def('pot', { name: 'Potentiometer', cat: 'Grunddelar', terms: ['1', 'mitt', '2'], props: { R: 10000, pos: 50 }, ctl: 'pos', vals: [0, 100],
  build(c, p) { const i = p.id + '.', a = c.net.add('R', [i + '1', i + 'mitt'], { g: 1 }, p.id, 'a'), b = c.net.add('R', [i + 'mitt', i + '2'], { g: 1 }, p.id, 'b'); return { a, b, set(x) { const k = x.c(p) / 100; a.g = 1 / (2 + p.R * k); b.g = 1 / (2 + p.R * (1 - k)); } }; } });
def('kond', { name: 'Kondensator', cat: 'Grunddelar', terms: ['+', '-'], props: { typ: '100 µF 16 V' }, opts: { typ: Object.keys(CAPS) },
  build(c, p) { const s = CAPS[p.typ]; return { spec: s, e: c.net.add('CAP', [p.id + '.+', p.id + '.-'], { C: s.C, v0: 0 }, p.id, 'C') }; } });
def('diod', { name: 'Diod', cat: 'Grunddelar', terms: ['A', 'K'], props: { typ: '1N4007' }, opts: { typ: Object.keys(DIOD) },
  build(c, p) { const s = DIOD[p.typ]; return { spec: s, e: c.net.diode(p.id + '.A', p.id + '.K', s.vf, s.at, 0.045, s.rs, p.id, 'D') }; } });
def('skena', { name: 'Skena', cat: 'Grunddelar', terms: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'], props: { typ: 'Kopplingsdäck' }, opts: { typ: ['Kopplingsdäck', 'Lödd / skruvplint'] },
  build(c, p) { for (const r of 'pm') for (let k = 1; k <= 8; k++) if (c.used(p.id + '.' + r + k)) c.net.add('R', [p.id + '.' + r + k, p.id + '.#' + r], { g: 200 }, p.id, 'skena:' + r); return { hal: c.net.els.filter(e => e.ow === p.id) }; } });

def('led', { name: 'Lysdiod', cat: 'Ljus och ljud', terms: ['A', 'K'], props: { farg: 'röd' }, opts: { farg: Object.keys(LEDS) }, build(c, p) { return { e: led(c, p, 'A', 'K', LEDS[p.farg], 'led') }; } });
def('rgb', { name: 'RGB-lysdiod', cat: 'Ljus och ljud', terms: ['R', 'K', 'G', 'B'], props: {}, build(c, p) { return { R: led(c, p, 'R', 'K', 1.95, 'röd'), G: led(c, p, 'G', 'K', 3, 'grön'), B: led(c, p, 'B', 'K', 3.1, 'blå') }; } });
def('neo', { name: 'WS2812-slinga', cat: 'Ljus och ljud', terms: ['5V', 'DIN', 'GND'], need: ['5V', 'DIN', 'GND'], props: { n: 8, ljus: 100 }, sig: { DIN: 'GND' },
  build(c, p) { return { e: modR(c, p, '5V', 'GND', p.n * (0.001 + 0.059 * p.ljus / 100), 5) }; } });
def('piezo', { name: 'Piezo', cat: 'Ljus och ljud', terms: ['1', '2'], props: {}, build(c, p) { return { e: c.net.add('R', [p.id + '.1', p.id + '.2'], { g: 1 / 20000 }, p.id, 'piezo') }; } });
def('oled', { name: 'OLED 0,96" I2C', cat: 'Ljus och ljud', terms: ['GND', 'VCC', 'SCL', 'SDA'], need: ['GND', 'VCC', 'SCL', 'SDA'], props: {},
  build(c, p) { const i = p.id + '.'; for (const x of ['SCL', 'SDA']) c.net.add('R', [i + 'VCC', i + x], { g: 1 / 4700 }, p.id, 'pullup'); return { e: modR(c, p, 'VCC', 'GND', 0.025, 5) }; } });
def('lcd', { name: 'LCD 16×2', cat: 'Ljus och ljud', terms: ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'], need: ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D4', 'D5', 'D6', 'D7'], props: {}, sig: { RS: 'VSS', E: 'VSS', D4: 'VSS', D5: 'VSS', D6: 'VSS', D7: 'VSS' },
  build(c, p) { c.net.add('R', [p.id + '.VDD', p.id + '.V0'], { g: 1 / 20000 }, p.id, 'v0'); return { e: modR(c, p, 'VDD', 'VSS', 0.002, 5), bl: led(c, p, 'A', 'K', 3.1, 'led') }; } });

const knapp = (name, extra) => ({ name, cat: 'Knappar', terms: ['1', '2'], props: { on: false }, ctl: 'on', vals: [false, true], ...extra, build(c, p) { const e = sw(c, p, '1', '2'); return { e, set(x) { e.g = x.c(p) ? 20 : OPEN; } }; } });
def('knapp', knapp('Tryckknapp', { mom: 1, imax: 0.05 })); def('brytare', knapp('Strömbrytare', { imax: 3 })); def('tilt', knapp('Lutningssensor', { imax: 0.05 }));
def('mikro', { name: 'Mikrobrytare D2F-L', cat: 'Knappar', terms: ['COM', 'NO', 'NC'], props: { on: false }, ctl: 'on', vals: [false, true], mom: 1, imax: 3, build(c, p) { const a = sw(c, p, 'COM', 'NO'), b = sw(c, p, 'COM', 'NC'); return { e: a, b, set(x) { const k = x.c(p); a.g = k ? 20 : OPEN; b.g = k ? OPEN : 20; } }; } });

def('tmp36', { name: 'TMP36 temperatur', cat: 'Sensorer', terms: ['+', 'UT', '-'], need: ['+', 'UT', '-'], props: { temp: 22 },
  build(c, p) { const i = p.id + '.', e = modR(c, p, '+', '-', 0.00005, 5), s = c.net.add('SRC', [i + 'UT', i + '-'], { E: 0.5, R: 200, lim: 0.001, uni: 1 }, p.id, 'ut'); return { e, s, set(x) { s.E = x.s.on === false ? 0 : 0.5 + p.temp / 100; }, post(v, st) { const on = v[e.n[0]] - v[e.n[1]] > 2.5, ch = on !== (st.on ?? true); st.on = on; return ch; } }; } });
def('ldr', { name: 'Fotomotstånd (LDR)', cat: 'Sensorer', terms: ['1', '2'], props: { ljus: 50 }, ctl: 'ljus', vals: [0, 100], build(c, p) { const e = c.net.add('R', [p.id + '.1', p.id + '.2'], { g: 1 }, p.id, 'R'); return { e, set(x) { e.g = 1 / (300 * Math.pow(10, (100 - x.c(p)) / 100 * 3)); } }; } });
def('foto', { name: 'Fototransistor', cat: 'Sensorer', terms: ['C', 'E'], props: { ljus: 50 }, ctl: 'ljus', vals: [0, 100], build(c, p) { const e = c.net.add('PH', [p.id + '.C', p.id + '.E'], { i: 0 }, p.id, 'foto'); return { e, set(x) { e.i = 0.003 * Math.pow(x.c(p) / 100, 2) + 1e-8; } }; } });
def('hcsr04', { name: 'HC-SR04 avstånd', cat: 'Sensorer', terms: ['VCC', 'Trig', 'Echo', 'GND'], need: ['VCC', 'Trig', 'Echo', 'GND'], props: { cm: 30 }, sig: { Trig: 'GND' },
  build(c, p) { const i = p.id + '.'; const e = modR(c, p, 'VCC', 'GND', 0.015, 5); const q = c.net.add('R', [i + 'VCC', i + 'Echo'], { g: 1 / 200 }, p.id, 'echo'); return { e, q }; } });

def('servo', { name: 'Servo SG90', cat: 'Rörelse', terms: ['GND', '5V', 'Signal'], need: ['GND', '5V', 'Signal'], props: { stall: false }, sig: { Signal: 'GND' }, stalls: 1,
  build(c, p) { const e = modR(c, p, '5V', 'GND', 0.2, 5); return { e, set(x) { e.g = (x.stall || p.stall ? 0.7 : 0.2) / 5; } }; } });
def('motor', { name: 'Likströmsmotor', cat: 'Rörelse', terms: ['+', '-'], props: { typ: 'TT-växelmotor (3–6 V)', R: '', stall: false }, opts: { typ: Object.keys(MOTORS) }, stalls: 1, ind: ['+', '-'],
  build(c, p) { const m = { ...MOTORS[p.typ] }; if (+p.R > 0) m.R = +p.R; const e = c.net.add('MOT', [p.id + '.+', p.id + '.-'], { R: m.R, i0: m.i0, gs: m.i0 * 0.3 / m.V }, p.id, 'motor'); return { e, spec: m, set(x) { e.stall = x.stall || p.stall; } }; } });
def('fet', { name: 'MOSFET', cat: 'Drivning', terms: ['G', 'D', 'S'], props: { typ: 'IRLZ44N' }, opts: { typ: Object.keys(FETS) }, sig: { G: 'S' },
  build(c, p) { const s = FETS[p.typ], i = p.id + '.'; const e = c.net.add('MOS', [i + 'D', i + 'G', i + 'S'], { Vth: s.Vth, K: s.K }, p.id, 'fet'), b = c.net.diode(i + 'S', i + 'D', 0.8, 1, 0.04, 0.02, p.id, 'kroppsdiod'); return { e, b, spec: s }; } });
def('npn', { name: 'Transistor 2N2222', cat: 'Drivning', terms: ['E', 'B', 'C'], props: {}, sig: { B: 'E' },
  build(c, p) { const i = p.id + '.', be = new Junction(0.7, 0.05, 0.0265), bc = new Junction(0.65, 0.05, 0.0265); c.net.junc.push(be, bc); const e = c.net.add('BJT', [i + 'C', i + 'B', i + 'E'], { be, bc, bf: 75, br: 2 }, p.id, 'npn'); return { e }; } });
// H-bryggor: hög/låg sida som spänningsfall + resistans
function bridge(c, p, vs, gnd, outs) {
  const i = p.id + '.', N = c.net, o = {};
  for (const x of outs) if (c.used(i + x.out)) o[x.out] = { x, hi: N.add('DROP', [i + vs, i + x.out], { v: x.vh, R: x.r }, p.id, 'ut:' + x.out), lo: N.add('DROP', [i + x.out, i + gnd], { v: x.vl, R: x.r }, p.id, 'ut:' + x.out), up: N.diode(i + x.out, i + vs, 0.9, 1, 0.05, 0.1, p.id, 'skydd'), dn: N.diode(i + gnd, i + x.out, 0.9, 1, 0.05, 0.1, p.id, 'skydd') };
  return o;
}
function bridgeLogic(c, p, o, logicV, gnd, enOf) {
  const i = p.id + '.', nd = x => c.net.names.get(i + x);
  return {
    set(x) { const s = x.s; for (const k in o) { const st = s[k]; o[k].hi.off = st !== 1; o[k].lo.off = st !== 0; } },
    post(v, s) { let ch = false; const g = v[nd(gnd)], H = t => nd(t) !== undefined && v[nd(t)] - g > 2.3, on = nd(logicV) !== undefined && v[nd(logicV)] - g > 4.3; for (const k in o) { const en = on && enOf(o[k].x, H), st = !en ? 'z' : c.used(i + o[k].x.inn) && H(o[k].x.inn) ? 1 : 0; if (st !== s[k]) { ch = true; s[k] = st; } } s.on = on; return ch; }
  };
}
def('l298n', { name: 'L298N-modul', cat: 'Drivning', terms: ['12V', 'GND', '5V', 'ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB', 'OUT1', 'OUT2', 'OUT3', 'OUT4'], need: ['12V', 'GND'], props: { reg: true, enb: true }, sig: { IN1: 'GND', IN2: 'GND', IN3: 'GND', IN4: 'GND', ENA: 'GND', ENB: 'GND' },
  build(c, p) {
    const i = p.id + '.', N = c.net, q = (n, a, b) => ({ out: 'OUT' + n, inn: 'IN' + n, en: n < 3 ? 'ENA' : 'ENB', vh: 0.95, vl: 0.55, r: 0.35 }), o = bridge(c, p, '12V', 'GND', [q(1), q(2), q(3), q(4)]);
    N.diode(i + 'GND', i + '12V', 0.9, 1, 0.05, 0.1, p.id, 'rev'); N.diode(i + 'GND', i + '5V', 0.9, 1, 0.05, 0.1, p.id, 'rev'); N.add('R', [i + '5V', i + 'GND'], { g: 0.036 / 5 }, p.id, 'logik');
    const reg = p.reg ? N.add('REG', [i + '12V', i + '5V', i + 'GND'], { V: 5, R: 0.1, lim: 0.5, drop: 2 }, p.id, 'reg') : null;
    return { o, reg, spec: { max: 2, th: 9, tj: 130 }, ...bridgeLogic(c, p, o, '5V', 'GND', (x, H) => c.used(i + x.en) ? H(x.en) : p.enb) };
  } });
def('l293d', { name: 'L293D (IC)', cat: 'Drivning', terms: ['EN12', '1A', '1Y', 'GND1', 'GND2', '2Y', '2A', 'VCC2', 'EN34', '3A', '3Y', 'GND3', 'GND4', '4Y', '4A', 'VCC1'], need: ['VCC1', 'VCC2', 'GND1'], props: {}, sig: { '1A': 'GND1', '2A': 'GND1', '3A': 'GND1', '4A': 'GND1', EN12: 'GND1', EN34: 'GND1' },
  build(c, p) {
    const i = p.id + '.', N = c.net; for (const g of ['GND2', 'GND3', 'GND4']) if (c.used(i + g)) N.add('R', [i + g, i + 'GND1'], { g: 50 }, p.id, 'gnd');
    const q = n => ({ out: n + 'Y', inn: n + 'A', en: n < 3 ? 'EN12' : 'EN34', vh: 1.0, vl: 0.8, r: 0.65 }), o = bridge(c, p, 'VCC2', 'GND1', [q(1), q(2), q(3), q(4)]);
    N.diode(i + 'GND1', i + 'VCC2', 0.9, 1, 0.05, 0.1, p.id, 'rev'); N.diode(i + 'GND1', i + 'VCC1', 0.9, 1, 0.05, 0.1, p.id, 'rev'); N.add('R', [i + 'VCC1', i + 'GND1'], { g: 0.03 / 5 }, p.id, 'logik');
    return { o, spec: { max: 0.6, th: 50, tj: 130 }, ...bridgeLogic(c, p, o, 'VCC1', 'GND1', (x, H) => c.used(i + x.en) && H(x.en)) };
  } });
def('rela', { name: 'Relämodul 5 V', cat: 'Drivning', terms: ['VCC', 'GND', 'IN', 'NO', 'COM', 'NC'], need: ['VCC', 'GND', 'IN'], props: { trig: 'LOW' }, opts: { trig: ['LOW', 'HIGH'] }, sig: { IN: 'GND' },
  build(c, p) {
    const i = p.id + '.', N = c.net, e = modR(c, p, 'VCC', 'GND', 0.005, 5), low = p.trig === 'LOW', m = N.node(i + '#m'), d = low ? N.diode(i + 'VCC', m, 1.2, 0.002, 0.05, 1, p.id, 'in') : N.diode(m, i + 'GND', 1.2, 0.002, 0.05, 1, p.id, 'in'); N.add('R', low ? [m, i + 'IN'] : [i + 'IN', m], { g: 1 / 1000 }, p.id, 'in');
    const a = sw(c, p, 'COM', 'NO'), b = sw(c, p, 'COM', 'NC', 'nc');
    return { e, d, a, b, set(x) { const k = !!x.s.on; e.g = (k ? 0.077 : 0.005) / 5; a.g = k ? 20 : OPEN; b.g = k ? OPEN : 20; }, post(v, s) { const k = d.I[0] > (s.on ? 0.0004 : 0.001) && v[e.n[0]] - v[e.n[1]] > (s.on ? 2.5 : 3.75); const ch = k !== !!s.on; s.on = k; return ch; } };
  } });
def('opto', { name: 'Optokopplare 4N35', cat: 'Drivning', terms: ['A', 'K', 'E', 'C'], props: {},
  build(c, p) { const i = p.id + '.', d = c.net.diode(i + 'A', i + 'K', 1.2, 0.01, 0.05, 3, p.id, 'led'), e = c.net.add('PH', [i + 'C', i + 'E'], { i: 0 }, p.id, 'opto'); return { d, e, set(x) { e.i = x.s.i || 0; }, post(v, s) { const n = Math.max(0, d.I[0]) * 1, ch = Math.abs(n - (s.i || 0)) > 1e-5 + 0.02 * n; s.i = n; return ch; } }; } });
def('egen', { name: 'Egen del', cat: 'Rörelse', terms: ['+', '-'], need: ['+', '-'], props: { namn: '12 V-pump', V: 12, Vmin: 9, Vmax: 14, A: 0.4, Atopp: 1.2, spole: true }, stalls: 1, ind: ['+', '-'],
  build(c, p) { const e = c.net.add('R', [p.id + '.+', p.id + '.-'], { g: 1 }, p.id, 'last'); return { e, set(x) { e.g = Math.max(1e-6, x.stall ? Math.max(+p.A, +p.Atopp) : +p.A) / Math.max(0.1, +p.V); } }; } });

/* ---------- Kretsen ---------- */
function norm(d) {
  const n = {}, tot = {}; for (const p of d.parts) tot[p.type] = (tot[p.type] || 0) + 1;
  return { wires: d.wires, parts: d.parts.map(p => { const q = { ...JSON.parse(JSON.stringify(T[p.type].props)), ...p }; n[p.type] = (n[p.type] || 0) + 1; if (!q.name && tot[p.type] > 1) q.name = T[p.type].name + ' ' + n[p.type]; return q; }) };
}
class Circuit {
  constructor(d0) {
    const d = norm(d0); this.d = d; this.parts = d.parts; this.byId = Object.fromEntries(d.parts.map(p => [p.id, p])); this.net = new Net();
    const deg = this.deg = {}; for (const w of d.wires) for (const t of [w.a, w.b]) deg[t] = (deg[t] || 0) + 1;
    // Nät: vilka ben sitter ihop via sladdar och skenor (för strukturkontroller)
    const par = this.par = {}, find = this.find = x => { while (par[x] !== undefined && par[x] !== x) x = par[x]; return x; }, join = (a, b) => { par[find(a)] = find(b); };
    for (const w of d.wires) join(w.a, w.b); for (const p of d.parts) { if (p.type === 'skena') for (const r of 'pm') for (let k = 1; k <= 8; k++) join(p.id + '.' + r + k, p.id + '.' + r + '1'); const B = T[p.type].board; if (B) for (const g of B.gnds) join(p.id + '.' + g, p.id + '.GND1'); }
    this.o = {}; for (const p of d.parts) this.o[p.id] = T[p.type].build(this, p);
    this.w = d.wires.map(w => this.net.add('R', [w.a, w.b], { g: 1 / CABLE[w.typ || 'Dupont (AWG28)'].r }, 'w:' + w.id, 'sladd'));
    const b = d.parts.find(p => T[p.type].board && T[p.type].board.gnds.some(g => deg[p.id + '.' + g])) || d.parts.find(p => T[p.type].src);
    if (b) this.net.gnd = T[b.type].board ? this.o[b.id].g : this.net.node(b.id + '.-');
    this.net.order();
  }
  used(t) { return !!this.deg[t]; }
  same(a, b) { return this.find(a) === this.find(b); }
  members(t) { const r = this.find(t), out = []; for (const p of this.parts) for (const x of T[p.type].terms) if (this.deg[p.id + '.' + x] && this.find(p.id + '.' + x) === r) out.push([p, x]); return out; }
  v(a, b) { const n = this.net.names, i = n.get(a), j = b === undefined ? undefined : n.get(b); return i === undefined ? 0 : this.net.v[i] - (j === undefined ? 0 : this.net.v[j]); }
  /* x: {pins:{kort:{pin:0|1|'pu'|null}}, c:{delId:värde}, stall, usb:{kort:bool}, dt, state} */
  solve(x) {
    const S = x.state || (this.state = {}); this.x = x; if (!this.net.n) return true;
    for (const e of this.net.els) if (e.t === 'CAP') e.dt = x.dt || 0;
    if (!x.dt && !x.warm) { this.net.v.fill(0); for (const j of this.net.junc) j.v = 0; }
    const ctx = p => ({ s: S[p.id] || (S[p.id] = {}), c: q => x.c && x.c[q.id] !== undefined ? x.c[q.id] : q[T[q.type].ctl], stall: x.stall, usb: q => x.usb && x.usb[q.id] !== undefined ? x.usb[q.id] : q.usb, pin: (q, k) => { const m = x.pins && x.pins[q.id]; return m && m[k] !== undefined ? m[k] : null; } });
    this.osc = null; const flips = {};
    for (let k = 0; k < 60; k++) {
      for (const p of this.parts) { const o = this.o[p.id]; if (o.set) o.set(ctx(p)); }
      if (!this.net.newton()) { if (!this.net.homotopy()) return this.ok = false; }
      let ch = false; for (const p of this.parts) { const o = this.o[p.id]; if (o.post && o.post(this.net.v, S[p.id] || (S[p.id] = {}))) { ch = true; flips[p.id] = (flips[p.id] || 0) + 1; } }
      if (!ch) return this.ok = true;
      if (k === 59) { const m = Math.max(...Object.values(flips)); this.osc = Object.keys(flips).filter(i => flips[i] > m / 2); }
    }
    return this.ok = true;
  }
  /* PWM: pinnar med värdet {d:0..1} växlar. Varje delintervall löses för sig och medelvärden sparas i av (noder) och e.a (element) */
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
  name(id) { const p = this.byId[id]; return p ? label(p) : 'sladd'; }
  // Följer den största strömmen från källans plus till minus, för att visa var en kortslutning går
  trace(e) {
    const I0 = Math.abs(e.I[0]), out = {}; for (const q of this.net.els) if (q !== e) for (let r = 0; r < q.n.length; r++) for (let s = 0; s < q.n.length; s++) if (r !== s && q.I[r] > 0.02 * I0 && q.I[s] < -0.02 * I0) (out[q.n[r]] ||= []).push([q.n[s], q, Math.min(q.I[r], -q.I[s])]);
    const from = e.I[0] < 0 ? e.n[0] : e.n[1], to = e.I[0] < 0 ? e.n[1] : e.n[0], seen = new Set([from]), path = [];
    const go = n => { if (n === to) return true; for (const [m, q] of (out[n] || []).sort((a, b) => b[2] - a[2])) if (!seen.has(m)) { seen.add(m); path.push(q); if (go(m)) return true; path.pop(); } return false; };
    if (!go(from)) return { ids: [], text: '' };
    const ids = [...new Set(path.map(q => q.ow))], names = ids.filter(i => !i.startsWith('w:') && i !== e.ow).map(i => this.name(i)); return { ids, text: names.length ? 'Strömmen går från plus via ' + names.join(' → ') + ' tillbaka till minus.' : 'Strömmen går rakt från plus till minus genom sladdarna, utan något emellan.' };
  }
}
const label = p => p.name || (p.type === 'egen' && p.namn) || T[p.type].name;
const pinName = k => k[0] === 'G' && k[1] !== 'N' ? 'GPIO' + k.slice(1) : k;

/* ---------- Diagnos av en löst krets ---------- */
function diagnose(C, add, works, boot) {
  const v = C.net.v, V = (a, b) => C.v(a, b), Z = C.net;
  const srcV = Math.max(0, ...C.parts.map(p => C.o[p.id].V || 0));
  const resFor = (vs, vf, i) => { const r = (vs - vf) / i; return [100, 150, 220, 330, 470, 560, 1000, 1500, 2200, 4700].find(x => x >= r * 0.97) || 10000; };
  const supplyAt = (t1, t2) => { for (const t of [t1, t2]) for (const [q, k] of C.members(t)) if (T[q.type].board && T[q.type].board.io.includes(k)) return T[q.type].board.L; return srcV || 5; };
  const power = (p, a, b, lo, hi, dead, n) => {
    if (!C.used(p.id + '.' + a) || !C.used(p.id + '.' + b)) return false; const u = V(p.id + '.' + a, p.id + '.' + b);
    if (u < -0.4) add('burn', p, 'pol', n + ' är felvänd', `Plus och minus är ombytta: ${fV(u)} mellan ${a} och ${b}.`, 'Kretsen inuti har ett backdiodskydd som börjar leda åt fel håll. Den blir het på någon sekund och går sönder.', `Byt plats på sladdarna till ${a} och ${b}.`);
    else if (u > dead) add('burn', p, 'over', n + ' får för hög spänning', `Den får ${fV(u)} men tål högst ${fV(dead)}.`, 'Överspänning slår igenom kretsen inuti. Det går på ett ögonblick och går inte att laga.', `Mata den med ${fV(lo)}–${fV(hi)}, till exempel via en step-down.`, u, dead, 'V');
    else if (u > hi + 0.05) add('risk', p, 'over', n + ' får lite för hög spänning', `Den får ${fV(u)}. Rekommenderat är högst ${fV(hi)}.`, 'Den fungerar troligen men blir varmare och håller kortare tid.', `Sänk matningen till högst ${fV(hi)}.`, u, hi, 'V');
    else if (u > 0.5 && u < lo) add('fail', p, 'under', n + ' får för låg spänning', `Den får ${fV(u)} men behöver minst ${fV(lo)}.`, 'Den startar inte, eller beter sig konstigt.', 'Kontrollera matningen. Är något annat i kretsen som drar ner spänningen?', u, lo, 'V');
    return u >= lo && u <= dead;
  };
  const ledCheck = (p, e, a, k, vf, n, what) => {
    const i = e.I[0], u = V(p.id + '.' + a, p.id + '.' + k);
    if (i > 0.002) works(p, what);
    if (i > 0.03) { const vs = supplyAt(p.id + '.' + a, p.id + '.' + k), r = resFor(vs, vf, 0.013); add('burn', p, 'led' + a, n + ' brinner upp', `Den får ${fA(i)}. En vanlig lysdiod mår bra av 5–20 mA och tål högst 30 mA.`, `En lysdiod bromsar inte strömmen själv. När spänningen når ungefär ${fV(vf)} släpper den igenom allt den får${i > 0.1 ? ', så den blinkar till och dör direkt' : ', så den blir varm och slocknar efter en stund'}.`, `Sätt ett motstånd på ${fR(r)} i serie med lysdioden${[220, 560, 1000, 4700].includes(r) ? ' (det har du hemma)' : ''}.`, i, 0.03, 'A'); }
    else if (i > 0.0215) add('risk', p, 'led' + a, n + ' får lite för mycket ström', `Den får ${fA(i)}. Rekommenderat är högst 20 mA.`, 'Den lyser men åldras snabbare.', `Välj ett större motstånd, till exempel ${fR(resFor(supplyAt(p.id + '.' + a, p.id + '.' + k), vf, 0.013))}.`, i, 0.02, 'A');
    if (u < -5) add('risk', p, 'rev' + a, n + ' får spänning baklänges', `${fV(-u)} åt fel håll. Gränsen är 5 V.`, 'En lysdiod tål nästan ingen spänning baklänges och kan skadas.', 'Vänd lysdioden: långa benet mot plus.', -u, 5, 'V');
    if (u < -1.5) works(p, 'rev');
  };

  if (C.osc) for (const id of C.osc) { const p = C.byId[id]; if (T[p.type].board) add('risk', p, 'osc', label(p) + ' startar om hela tiden', 'När kortet slår på sina utgångar sjunker spänningen så mycket att kortet stängs av. Då släpper lasten, kortet startar igen, och det börjar om.', 'Strömkällan orkar inte med lasten.', 'Ge motorer och servon en egen strömkälla, med gemensam GND till kortet.'); else add('risk', p, 'osc', label(p) + ' slår av och på hela tiden', 'Kretsen hittar inget stabilt läge.', 'Oftast sjunker spänningen när delen slås på, så att den slås av igen.', 'Kontrollera att strömkällan räcker till allt som är inkopplat.'); }

  for (let k = 0; k < C.w.length; k++) {
    const w = C.d.wires[k], s = CABLE[w.typ || 'Dupont (AWG28)'], i = Math.abs(C.w[k].I[0]), q = { id: 'w:' + w.id };
    if (i > s.max) add('fire', q, 'w', 'En sladd blir farligt varm', `Det går ${fA(i)} genom sladden. ${w.typ || 'Dupont (AWG28)'} klarar cirka ${fA(s.ok)} i längden.`, 'Tunn koppar värms av strömmen. Vid så här hög ström smälter plasten, och den kan antända saker i närheten.', 'Hitta orsaken till den höga strömmen först. Är strömmen meningen behöver sladden vara grövre, och en säkring ska sitta nära strömkällan.', i, s.ok, 'A');
    else if (i > s.ok * 1.02) add('risk', q, 'w', 'En sladd är för tunn för strömmen', `Det går ${fA(i)} genom sladden. ${w.typ || 'Dupont (AWG28)'} klarar cirka ${fA(s.ok)} i längden.`, 'Sladden och framför allt kontakterna blir varma. Korta toppar går bra, men inte minut efter minut.', 'Byt till grövre sladd just här.', i, s.ok, 'A');
  }

  for (const p of C.parts) {
    const t = T[p.type], o = C.o[p.id], id = p.id + '.', nm = label(p), st = (C.x.state || C.state)[p.id] || {};
    // Signalingångar: gemensam jord, flytande, logiknivå
    for (const s in t.sig || {}) if (C.used(id + s) && C.used(id + t.sig[s])) {
      const n = Z.node(id + s), g = Z.node(id + t.sig[s]), src = C.members(id + s).filter(([q, k]) => T[q.type].board && T[q.type].board.io.includes(k));
      for (const [q] of src) if (Z.z(C.o[q.id].g, g) > 3000) add('fail', p, 'gnd', `${nm} saknar gemensam jord med ${label(q)}`, `Signalen kommer från ${label(q)}, men det finns ingen väg mellan deras GND.`, 'En spänning mäts alltid mellan två punkter. Utan gemensam GND vet delen inte vad som är 0 V, så signalen betyder ingenting och strömmen kan ta oväntade vägar.', `Dra en sladd mellan GND på ${label(q)} och minus på strömkällan som matar ${nm}.`);
      if ((p.type === 'fet' || p.type === 'npn') && Z.z(n, g) > 2e6 && C.used(id + (p.type === 'fet' ? 'D' : 'C'))) {
        if (p.type === 'fet') add('risk', p, 'flyt', `Gaten på ${nm} hänger i luften${boot ? ' medan kortet startar' : ''}`, boot ? 'Innan din kod har startat är pinnen en ingång och styr ingenting.' : 'Inget bestämmer spänningen på gaten just nu.', 'Gaten är som en liten kondensator. Den plockar upp störningar, så MOSFET:en kan slå på av sig själv, eller stå halvöppen och bli het.', 'Sätt ett motstånd på 10 kΩ mellan gate (G) och source (S).');
      }
    }
    for (const x of t.need || []) if (!C.used(id + x)) add('fail', p, 'need', `${nm} är inte färdigkopplad`, `Inget är inkopplat på ${(t.need.filter(y => !C.used(id + y))).join(', ')}.`, 'Delen behöver de benen för att fungera.', 'Dra en sladd till varje ben som saknas.');

    if (t.board) boardCheck(C, p, o, st, add, works, boot);
    else if (t.src) {
      const i = -o.src.I[0], u = V(id + '+', id + '-'), lim = p.type === 'batteri' ? o.spec.max : +p.A; if (i > 0.001) works(p, 'on');
      if (p.type === 'batteri') {
        const b = o.spec;
        if (i > b.max) { const tr = C.trace(o.src); add('fire', p, 'kort', i > 0.6 * b.E / (b.R + 0.05) ? `Kortslutning på ${nm}` : `${nm} överbelastas kraftigt`, `Batteriet pressas till ${fA(i)}. Det är byggt för högst cirka ${fA(b.max)}. ${tr.text}`, b.li ? 'Ett litiumbatteri kan ge enorm ström. Sladdarna glöder och cellen kan börja brinna, och en litiumbrand går knappt att släcka.' : 'All energi blir värme i batteriet och sladdarna. Batteriet blir glödhett och kan läcka eller spricka, och sladdarna kan smälta.', 'Slå inte på. Bryt den markerade vägen, eller sätt in den last som saknas. Lägg alltid en säkring närmast batteriets plus.', i, b.max, 'A', tr.ids); }
        else if (i > b.ok * 1.05) add('risk', p, 'last', `${nm} orkar knappt`, `Det tas ut ${fA(i)}. Batteriet är bekvämt upp till cirka ${fA(b.ok)}, och spänningen sjunker till ${fV(u)}.`, 'Inre motstånd äter upp spänningen. Batteriet blir varmt och tar slut snabbt.' + (p.typ === '9V-block' ? ' 9V-block är gjorda för brandvarnare, inte för motorer.' : ''), p.typ === '9V-block' ? 'Använd 4×AA eller 6×AA i stället.' : 'Använd en starkare strömkälla.', i, b.ok, 'A');
        if (i < -0.01) add('fire', p, 'ladd', `${nm} laddas baklänges`, `Det trycks in ${fA(-i)} i batteriet från en annan strömkälla.`, b.li ? 'Litium får bara laddas med en riktig laddkrets. Annars kan cellen börja brinna.' : 'Vanliga batterier får inte laddas. De bildar gas inuti och kan läcka eller spricka.', 'Koppla aldrig ihop plus från två strömkällor. Välj en av dem.', -i, 0.01, 'A');
      } else {
        const lab = p.type === 'labb';
        if (i > lim * 1.02) { const tr = C.trace(o.src), short = u < 0.5 * p.V; if (lab) add('risk', p, 'kort', `${nm} slår i strömgränsen`, `Kretsen vill ha mer än ${fA(lim)}, så spänningen sjunker till ${fV(u)}. ${short ? tr.text : ''}`, 'Labbaggregatet skyddar kretsen genom att hålla nere strömmen. Det är bra, men något drar mer än du räknat med.', short ? 'Leta efter en kortslutning på den markerade vägen.' : 'Höj gränsen bara om du vet att kretsen ska dra så mycket.', i, lim, 'A', tr.ids);
          else add(short ? 'fire' : 'risk', p, 'kort', short ? `Kortslutning på ${nm}` : `${nm} är för svag`, `Kretsen drar mer än de ${fA(lim)} som adaptern klarar${short ? '' : ' (över ' + fA(i) + ')'}. ${short ? tr.text : ''}`, short ? 'En bra adapter stänger av sig, men en billig kan överhettas. Sladdar och delar på vägen kan hinna smälta innan dess.' : 'Adaptern blir för varm, spänningen sjunker och kortet kan starta om. En billig adapter utan skydd kan överhettas.', short ? 'Slå inte på. Bryt den markerade vägen.' : `Välj en adapter på minst ${fA(Math.ceil(i * 1.4 * 2) / 2)}, eller kör färre saker samtidigt.`, i, lim, 'A', tr.ids); }
        else if (i > lim * 0.8 && !lab) add('tip', p, 'marg', `${nm} har liten marginal`, `Den används till ${Math.round(i / lim * 100)} % (${fA(i)} av ${fA(lim)}).`, 'Billiga adaptrar klarar sällan sin märkström länge.', 'Sikta på högst 80 %.', i, lim, 'A');
        if (u > +p.V + 0.3 && !lab) add('risk', p, 'back', `${nm} matas bakvägen`, `En annan strömkälla håller ${fV(u)} på adapterns utgång.`, 'Adaptrar är inte gjorda för att ta emot ström och kan skadas.', 'Använd bara en strömkälla per plusledning.');
      }
    }
    else if (p.type === 'motstand') {
      const i = o.e.I[0], P = i * i * p.R, W = +p.W; if (Math.abs(i) > 1e-7) works(p, 'on');
      if (P > W * 1.02) add(P > 2 && P > 3 * W ? 'fire' : 'burn', p, 'P', `${nm} (${fR(+p.R)}) blir för varmt`, `Det blir ${fW(P)} värme i ett motstånd som klarar ${fW(W)}.`, 'Hela effekten blir värme i en liten kropp. Det ryker, missfärgas och kan bränna hål i kopplingsdäcket.', `Välj ett motstånd på minst ${fR(Math.ceil(P / W * 1.6) * p.R)} om kretsen tillåter det, eller en större effekttyp.`, P, W, 'W');
      else if (P > W * 0.6) add('risk', p, 'P', `${nm} (${fR(+p.R)}) blir hett`, `${fW(P)} av tillåtna ${fW(W)}.`, 'Ytan kan bli över 100 °C. Låt det inte ligga mot PLA, som mjuknar vid 60 °C.', 'Välj högre motståndsvärde eller större effekt.', P, W, 'W');
    }
    else if (p.type === 'pot') {
      const lim = Math.sqrt(0.2 / p.R), i = Math.max(Math.abs(o.a.I[0]), Math.abs(o.b.I[0])); if (i > 1e-7) works(p, 'on');
      if (i > lim * 1.5) add('burn', p, 'I', `${nm} bränns sönder`, `Det går ${fA(i)} genom en del av banan. Den klarar ${fA(lim)}.`, 'När ratten vrids mot änden blir det nästan inget motstånd kvar, och då går all ström genom en liten bit av banan.', 'Använd potentiometern bara som spänningsdelare: ena änden till 5V, andra till GND och mitten till en analog pinne. Är den i serie med något behövs också ett fast motstånd.', i, lim, 'A');
      else if (i > lim) add('risk', p, 'I', `${nm} belastas hårt`, `${fA(i)} genom banan. Den klarar ${fA(lim)}.`, 'Banan blir varm och slits.', 'Lägg ett fast motstånd i serie.', i, lim, 'A');
    }
    else if (p.type === 'kond') {
      const u = V(id + '+', id + '-'), s = o.spec; if (Math.abs(u) > 0.1) works(p, 'on');
      if (s.pol && u < -0.5) add('burn', p, 'pol', `${nm} sitter bakvänd och kan explodera`, `${fV(u)} mellan plus och minus.`, 'En elektrolytkondensator tål bara spänning åt ett håll. Åt fel håll bildas gas inuti tills toppen spricker med en smäll, och het vätska sprutar ut.', 'Vänd den. Den randiga sidan är minus och ska mot GND. Ha glasögon på dig första gången du slår på.');
      else if (Math.abs(u) > s.V * 1.02) add('burn', p, 'V', `${nm} får för hög spänning`, `${fV(u)} på en kondensator märkt ${fV(s.V)}.`, 'Isoleringen inuti slår igenom, och kondensatorn kan spricka eller smälla.', `Välj en som är märkt minst ${fV(Math.ceil(Math.abs(u) * 1.5))}.`, Math.abs(u), s.V, 'V');
      else if (Math.abs(u) > s.V * 0.85) add('tip', p, 'V', `${nm} har liten spänningsmarginal`, `${fV(u)} av ${fV(s.V)}.`, 'Den håller längre med marginal.', 'Sikta på en märkspänning som är 1,5 gånger högre.', Math.abs(u), s.V, 'V');
    }
    else if (p.type === 'diod') {
      const i = o.e.I[0], u = V(id + 'K', id + 'A'), s = o.spec, P = Math.max(0, i * -u); if (Math.abs(u) > 0.1) works(p, 'on');
      if (i > s.max * 1.02) add(P > 3 ? 'fire' : 'burn', p, 'I', `${nm} (${p.typ}) blir för varm`, `Det går ${fA(i)} genom dioden. Den klarar ${fA(s.max)} i längden.`, 'Sitter dioden över en motor är den troligen felvänd. Då blir den en genväg från plus till minus i stället för ett skydd.', 'Kontrollera ringen på dioden (katoden, K). Som skydd över en motor ska ringen sitta mot plus.', i, s.max, 'A');
      if (u > s.vr) add('burn', p, 'Vr', `${nm} slår igenom baklänges`, `${fV(u)} åt fel håll. ${p.typ} tål ${fV(s.vr)}.`, 'Då leder den åt båda hållen och går sönder.', 'Använd en 1N4007, som tål 1000 V.', u, s.vr, 'V');
    }
    else if (p.type === 'skena') {
      const i = Math.max(0, ...o.hal.map(e => Math.abs(e.I[0]))); if (p.typ === 'Kopplingsdäck' && i > 1.02) add(i > 3 ? 'fire' : 'risk', p, 'I', i > 3 ? `${nm} smälter` : `${nm} klarar inte strömmen i längden`, `Det går ${fA(i)} genom ett hål i kopplingsdäcket. Räkna med högst cirka 1 A.`, 'Fjädrarna i hålen har dålig kontakt och blir varma. Plasten runt dem smälter innan sladden gör det.', 'Dra motorströmmen utanför kopplingsdäcket, med skruvplint eller lödning.', i, 1, 'A');
    }
    else if (p.type === 'led') ledCheck(p, o.e, 'A', 'K', LEDS[p.farg], nm, 'on');
    else if (p.type === 'rgb') { for (const x of 'RGB') if (C.used(id + x)) ledCheck(p, o[x], x, 'K', x === 'R' ? 1.95 : 3, `${nm} (${{ R: 'röd', G: 'grön', B: 'blå' }[x]})`, 'on'); }
    else if (p.type === 'neo') {
      if (power(p, '5V', 'GND', 4, 5.3, 6.5, nm)) { works(p, 'on'); const h = V(id + 'DIN', id + 'GND'), vdd = V(id + '5V', id + 'GND'); if (C.used(id + 'DIN') && h > 2 && h < 0.7 * vdd) add('risk', p, 'niva', `${nm} kan missa signalen`, `Datasignalen är ${fV(h)}, men slingan vill ha minst ${fV(0.7 * vdd)}.`, 'ESP32 skickar 3,3 V medan slingan räknar med 5 V-logik. Ibland fungerar det, ibland flimrar den.', 'Sätt en nivåomvandlare (74AHCT125) mellan pinnen och DIN.', h, 0.7 * vdd, 'V'); }
      if (C.used(id + '5V') && !C.parts.some(q => q.type === 'kond' && C.same(q.id + '.+', id + '5V'))) add('tip', p, 'kond', `Skydda ${nm} mot strömstötar`, 'Det sitter ingen kondensator över slingans matning.', 'Spänningstoppar när strömmen slås på är en vanlig orsak till att första lysdioden dör.', 'Sätt 1000 µF mellan 5V och GND intill slingan, och ett motstånd på 220–470 Ω i dataledningen.');
    }
    else if (p.type === 'piezo') { if (Math.abs(V(id + '1', id + '2')) > 1) works(p, 'on'); if (Math.abs(V(id + '1', id + '2')) > 30) add('risk', p, 'V', `${nm} får för hög spänning`, fV(V(id + '1', id + '2')), 'Keramiken kan spricka.', 'Håll dig under 30 V.'); }
    else if (p.type === 'oled') { if (power(p, 'VCC', 'GND', 3, 5.2, 6, nm)) works(p, 'on'); }
    else if (p.type === 'lcd') {
      if (power(p, 'VDD', 'VSS', 4.5, 5.5, 7, nm)) works(p, 'on'); if (C.used(id + 'A')) ledCheck(p, o.bl, 'A', 'K', 3.1, `Bakgrundsljuset i ${nm}`, 'bl');
      if (C.used(id + 'V0') && C.used(id + 'VSS') && V(id + 'V0', id + 'VSS') > 1.6 && C.used(id + 'VDD')) add('fail', p, 'v0', `Texten på ${nm} syns inte`, `Kontrastbenet V0 har ${fV(V(id + 'V0', id + 'VSS'))}. Det brukar behöva 0,3–1 V.`, 'V0 styr hur mörka tecknen är. För hög spänning ger en tom skärm.', 'Koppla V0 till mitten på en 10 kΩ-potentiometer mellan 5V och GND, och vrid tills texten syns.');
    }
    else if (['knapp', 'brytare', 'tilt', 'mikro'].includes(p.type)) {
      const i = Math.max(Math.abs(o.e.I[0]), o.b ? Math.abs(o.b.I[0]) : 0); if (i > 1e-7) works(p, 'on');
      if (i > t.imax * 1.02) add(i > 10 * t.imax ? 'burn' : 'risk', p, 'I', `${nm} klarar inte strömmen`, `Det går ${fA(i)} genom kontakten. Den är gjord för ${fA(t.imax)}.`, 'De små kontakterna bränns, fastnar i slutet läge eller blir varma.', p.type === 'knapp' || p.type === 'tilt' ? 'Låt knappen bara ge signal till Arduinon, och styr lasten med en MOSFET eller ett relä.' : 'Använd en brytare med högre märkström.', i, t.imax, 'A');
    }
    else if (p.type === 'tmp36') { if (power(p, '+', '-', 2.7, 5.5, 7, nm)) works(p, 'on'); }
    else if (p.type === 'ldr' || p.type === 'foto') {
      const i = Math.abs(o.e.I[0]), u = Math.abs(C.net.v[o.e.n[0]] - C.net.v[o.e.n[1]]), P = i * u; if (u > 0.05) works(p, 'on');
      if (p.type === 'foto' && V(id + 'E', id + 'C') > 5) add('risk', p, 'rev', `${nm} är felvänd`, `${fV(V(id + 'E', id + 'C'))} baklänges.`, 'Den tål cirka 5 V baklänges.', 'Vänd den.');
      if (P > 0.1) add('burn', p, 'P', `${nm} blir för varm`, `${fW(P)} i en del som klarar 100 mW.`, 'I starkt ljus leder den bra, och då släpper den igenom för mycket ström.', 'Sätt 10 kΩ i serie och läs av mellan dem.', P, 0.1, 'W');
    }
    else if (p.type === 'hcsr04') { if (power(p, 'VCC', 'GND', 4.5, 5.5, 6, nm)) works(p, 'on'); }
    else if (p.type === 'servo') { if (power(p, '5V', 'GND', 4.5, 6, 7.2, nm)) works(p, 'on'); if (C.used(id + 'Signal') && C.used(id + 'GND') && V(id + 'Signal', id + 'GND') > 7) add('burn', p, 'sig', `Signalbenet på ${nm} får för hög spänning`, fV(V(id + 'Signal', id + 'GND')), 'Signalen ska vara 3–5 V.', 'Koppla Signal till en pinne på kortet.'); }
    else if (p.type === 'motor') {
      const s = o.spec, u = Math.abs(V(id + '+', id + '-')), i = Math.abs(o.e.I[0]);
      if (u >= s.min && i > 0.8 * s.i0) works(p, 'on'); else if (u > 0.3) works(p, 'svag');
      if (u > s.dead) add('burn', p, 'V', `${nm} bränns upp`, `Den får ${fV(u)} och är gjord för högst ${fV(s.V)}.`, 'Strömmen blir så hög att lacken på koppartråden smälter. Fastnar motorn går det på några sekunder.', `Sänk spänningen till högst ${fV(s.V)}.`, u, s.max, 'V');
      else if (u > s.max) add('risk', p, 'V', `${nm} får för hög spänning`, `Den får ${fV(u)} och är gjord för högst ${fV(s.V)}.`, 'Den går fort men blir varm, och borstarna slits snabbt.', `Sänk spänningen, eller begränsa PWM till högst ${Math.round(s.V / u * 100)} %.`, u, s.V, 'V');
    }
    else if (p.type === 'egen') { if (power(p, '+', '-', +p.Vmin, +p.Vmax, p.Vmax * 1.25, nm)) works(p, 'on'); }
    else if (p.type === 'fet') {
      const s = o.spec, i = o.e.I[0], ds = V(id + 'D', id + 'S'), gs = V(id + 'G', id + 'S'), P = Math.abs(i * ds) + Math.abs(o.b.I[0] * ds), Tj = TA + 62 * P; if (i > 0.0005) works(p, 'on');
      if (Math.abs(gs) > s.vgs) add('burn', p, 'gs', `Gaten på ${nm} slår igenom`, `${fV(gs)} mellan gate och source. ${p.typ} tål ${fV(s.vgs)}.`, 'Isoleringen i gaten är tunnare än ett hårstrå och går sönder direkt.', 'Styr gaten med 5 V från kortet.', Math.abs(gs), s.vgs, 'V');
      if (Tj > s.tj) add(P > 8 ? 'fire' : 'burn', p, 'T', `${nm} (${p.typ}) överhettas`, `Det blir ${fW(P)} värme i den, alltså ${fT(Tj)} utan kylfläns. Den tål ${s.tj} °C.`, !s.logic && gs < 8 && gs > 2 ? `${p.typ} behöver cirka 10 V på gaten för att öppna helt. Med ${fV(gs)} står den halvöppen och blir ett värmeelement.` : 'Ström gånger spänningsfall blir värme.', !s.logic ? 'Byt till IRLZ44N, som öppnar helt redan vid 5 V. Du har den hemma.' : 'Minska strömmen, kontrollera att gaten får 5 V och sätt en kylfläns.', Tj, s.tj, '°C');
      else if (Tj > 80) add('risk', p, 'T', `${nm} (${p.typ}) blir het`, `${fW(P)} värme ger ${fT(Tj)} utan kylfläns.`, !s.logic && gs < 8 ? `${p.typ} öppnar inte helt vid ${fV(gs)}.` : 'Den går att bränna sig på, och PLA i närheten mjuknar vid 60 °C.', !s.logic ? 'Byt till IRLZ44N.' : 'Sätt en kylfläns.', Tj, 80, '°C');
      else if (!s.logic && gs > 2.5 && gs < 8 && ds > 0.7) add('fail', p, 'halv', `${nm} (${p.typ}) öppnar inte helt`, `Med ${fV(gs)} på gaten tappas ${fV(ds)} över den.`, `${p.typ} är inte logiknivå: den behöver cirka 10 V på gaten. Räknat med ett svagt exemplar.`, 'Byt till IRLZ44N, som du har hemma.');
      if (ds > s.vds) add('burn', p, 'ds', `${nm} får för hög spänning`, fV(ds), `Den tål ${fV(s.vds)}.`, 'Välj en annan typ.', ds, s.vds, 'V');
      if (o.b.I[0] > 0.02) add('risk', p, 'rev', `${nm} sitter bakvänd`, `Det går ${fA(o.b.I[0])} genom den inbyggda dioden.`, 'En MOSFET leder alltid från source till drain, även när den är avstängd. Då går lasten inte att stänga av.', 'Byt plats på D och S: S ska till GND, D till lastens minus.');
    }
    else if (p.type === 'npn') {
      const [ic, ib] = o.e.I, ce = V(id + 'C', id + 'E'), P = Math.abs(ic * ce) + Math.abs(ib * V(id + 'B', id + 'E')), Tj = TA + 200 * P; if (ic > 0.0005) works(p, 'on');
      if (ib > 0.05) add('burn', p, 'ib', `Basen på ${nm} får för mycket ström`, `${fA(ib)} in i basen.`, 'Bas till emitter är en diod. Utan motstånd finns inget som bromsar strömmen, så både transistorn och pinnen kan gå sönder.', 'Sätt 1 kΩ mellan pinnen och basen.', ib, 0.05, 'A');
      if (ic > 0.6) add('burn', p, 'ic', `${nm} klarar inte strömmen`, `${fA(ic)} genom den. Gränsen är 600 mA.`, 'Kretsen inuti bränner av.', 'Använd IRLZ44N till större laster.', ic, 0.6, 'A');
      else if (Tj > 150) add('burn', p, 'T', `${nm} överhettas`, `${fW(P)} ger ${fT(Tj)}. Den tål 150 °C.`, ce > 0.5 ? 'Den är inte helt öppen: basströmmen räcker inte till lasten.' : 'För hög ström.', 'Använd IRLZ44N, eller minska basmotståndet till 470 Ω–1 kΩ.', Tj, 150, '°C');
      else if (Tj > 90) add('risk', p, 'T', `${nm} blir het`, `${fW(P)} ger ${fT(Tj)}.`, 'Den är nära sin gräns.', 'Använd IRLZ44N.', Tj, 90, '°C');
      if (V(id + 'E', id + 'B') > 6) add('burn', p, 'rev', `${nm} är felvänd`, `${fV(V(id + 'E', id + 'B'))} baklänges mellan bas och emitter.`, 'Den tål 6 V.', 'Kontrollera benen E, B och C.');
    }
    else if (p.type === 'l298n' || p.type === 'l293d') {
      const L298 = p.type === 'l298n', vs = L298 ? '12V' : 'VCC2', g = L298 ? 'GND' : 'GND1', s = o.spec; let P = 0;
      const okS = power(p, vs, g, L298 ? 5 : 4.5, L298 ? 35 : 36, L298 ? 46 : 36.5, nm);
      if (!L298) power(p, 'VCC1', g, 4.5, 5.5, 7.5, 'Logiken i ' + nm); else if (C.used(id + '5V') && !p.reg) power(p, '5V', g, 4.5, 5.5, 7, 'Logiken i ' + nm);
      if (okS && !st.on) add('fail', p, 'log', `Logiken i ${nm} har ingen ström`, `${L298 ? '5V' : 'VCC1'} har ${fV(V(id + (L298 ? '5V' : 'VCC1'), id + g))} och behöver 5 V.`, L298 ? 'Utan 5 V-bygeln måste 5V-plinten matas utifrån. Med bygeln behövs minst 7 V på 12V-plinten.' : 'VCC1 driver styrdelen, VCC2 driver motorerna. Båda behövs.', L298 ? 'Mata minst 7 V på 12V-plinten med bygeln i, eller ta ur bygeln och mata 5V-plinten från Arduinons 5V.' : 'Koppla VCC1 till 5V.');
      for (const k in o.o) { const q = o.o[k], i = Math.max(Math.abs(q.hi.I[0]), Math.abs(q.lo.I[0])); for (const e of [q.hi, q.lo]) P += Math.abs(e.I[0] * (v[e.n[0]] - v[e.n[1]])); if (i > 0.005) works(p, 'on'); if (i > s.max * 1.02) add('burn', p, 'I' + k, `${nm} klarar inte motorströmmen`, `${fA(i)} på ${k}. Den klarar ${fA(s.max)} per kanal.`, 'En motor drar som mest när den startar eller fastnar.', L298 ? 'Använd en starkare drivkrets, till exempel BTS7960.' : 'Använd L298N eller en MOSFET per motor.', i, s.max, 'A'); }
      if (o.reg) P += Math.abs(o.reg.I[0]) * (V(id + vs, id + '5V')); const Tj = TA + s.th * P;
      if (Tj > s.tj) add('burn', p, 'T', `${nm} överhettas`, `${fW(P)} värme ger ${fT(Tj)} inuti.`, 'Den här gamla drivkretsen tappar cirka 2 V, och allt blir värme.', 'Kör lägre ström eller använd en modern drivkrets (TB6612FNG, DRV8833).', Tj, s.tj, '°C'); else if (Tj > 85) add('risk', p, 'T', `${nm} blir het`, `${fW(P)} värme ger ${fT(Tj)} inuti.`, 'Den tappar cirka 2 V, och allt blir värme.', 'Ge den luft, och håll den borta från PLA.', Tj, 85, '°C');
      if (L298 && p.reg) { const x = V(id + '12V', id + 'GND'); if (x > 12.6) add('risk', p, 'reg', `Ta ur 5 V-bygeln på ${nm}`, `Matningen är ${fV(x)}. Med bygeln i är gränsen 12 V.`, 'Den lilla regulatorn på modulen blir för varm.', 'Ta ur bygeln och mata 5V-plinten från Arduinon.', x, 12, 'V'); if (C.members(id + '5V').some(([q, k]) => k === '5V' && T[q.type].board)) add('risk', p, 'dubbel', `Två 5 V-källor kopplas ihop`, `${nm} har bygeln i och skickar ut 5 V på sin 5V-plint, som sitter ihop med kortets 5V.`, 'Två regulatorer mot varandra kan tvinga ström bakvägen in i varandra, särskilt med USB i.', 'Ta ur bygeln om kortet ska mata modulen, eller ta bort sladden.'); }
    }
    else if (p.type === 'rela') {
      if (power(p, 'VCC', 'GND', 4.5, 5.5, 6.5, nm)) works(p, 'on'); const i = Math.max(Math.abs(o.a.I[0]), Math.abs(o.b.I[0]));
      if (i > 10) add('fire', p, 'I', `Kontakten i ${nm} svetsas ihop`, fA(i), 'Reläet är märkt 10 A.', 'Sänk strömmen.', i, 10, 'A');
      if (C.used(id + 'IN') && C.used(id + 'VCC') && p.trig === 'LOW' && V(id + 'IN', id + 'GND') > 2.6 && o.d.I[0] > 0.0001) add('fail', p, 'esp', `${nm} stänger kanske inte av`, `Pinnen är HIGH men ger bara ${fV(V(id + 'IN', id + 'GND'))}. Modulen matas med ${fV(V(id + 'VCC', id + 'GND'))}.`, 'Det går fortfarande lite ström genom ingången, så reläet kan ligga kvar.', 'Använd en modul för 3,3 V-logik, eller styr IN via en transistor.');
    }
    else if (p.type === 'opto') { ledCheck(p, o.d, 'A', 'K', 1.2, `Lysdioden i ${nm}`, 'on'); const i = o.e.I[0]; if (i > 0.05) add('burn', p, 'I', `Utgången i ${nm} klarar inte strömmen`, fA(i), 'Den klarar 50 mA.', 'Låt den styra en MOSFET.', i, 0.05, 'A'); }
    else if (p.type === 'buck') {
      const i = -o.out.I[0], ui = V(id + 'IN+', id + 'IN-'), uo = V(id + 'OUT+', id + 'OUT-'); if (power(p, 'IN+', 'IN-', 4, 35, 40, nm)) { if (uo > 0.9 * p.V) works(p, 'on'); else if (i < 2.9) add('fail', p, 'lag', `${nm} får för låg inspänning`, `In: ${fV(ui)}, ut: ${fV(uo)}.`, 'En step-down kan bara sänka, och behöver cirka 1,5 V mer in än ut.', `Mata den med minst ${fV(+p.V + 1.5)}.`); }
      if (i > 3) add('burn', p, 'I', `${nm} överbelastas`, `Lasten vill ha mer än 3 A.`, 'Modulen klarar 3 A i toppar och cirka 2 A i längden.', 'Minska lasten eller välj en större modul.', i, 3, 'A'); else if (i > 2) add('risk', p, 'I', `${nm} blir het`, `${fA(i)} ut.`, 'Utan kylfläns klarar modulen cirka 2 A i längden.', 'Sätt en kylfläns eller minska lasten.', i, 2, 'A');
      if (C.used(id + 'OUT+') && uo > +p.V + 0.4) add('risk', p, 'back', `${nm} matas bakvägen`, `Utgången har ${fV(uo)} från en annan källa.`, 'Modulen kan skadas.', 'Använd en källa per plusledning.');
    }
    else if (p.type === 'v7805') { const P = Math.max(0, o.reg.I[0] * V(id + 'IN', id + 'OUT')), Tj = TA + 62 * P; if (power(p, 'IN', 'GND', 7, 25, 35, nm)) works(p, 'on'); if (Tj > 125) add('burn', p, 'T', `${nm} överhettas`, `${fW(P)} värme ger ${fT(Tj)} utan kylfläns.`, 'Regulatorn sänker spänningen genom att elda upp skillnaden.', 'Använd en step-down (LM2596), som nästan inte blir varm.', Tj, 125, '°C'); else if (Tj > 75) add('risk', p, 'T', `${nm} blir het`, `${fW(P)} värme ger ${fT(Tj)}.`, 'Den eldar upp skillnaden mellan in och ut.', 'Sätt en kylfläns eller använd en step-down.', Tj, 75, '°C'); }
    else if (p.type === 'sakring') { if (Math.abs(o.e.I[0]) > 1e-6) works(p, 'on'); if (st.blown) { works(p, 'on'); add('risk', p, 'blown', `${nm} (${fA(+p.A)}) löser ut`, `Strömmen försökte nå ${fA(st.blown)}, så säkringen bröt kretsen.`, 'Säkringen gjorde sitt jobb: utan den hade något annat bränts. Men felet är kvar.', 'Hitta varför strömmen blev så hög innan du byter säkring. Sätt aldrig in en större för att "lösa" det.', st.blown, +p.A, 'A'); } }

    // Spolar: vad händer när strömmen bryts?
    if (t.ind && (p.type !== 'egen' || p.spole) && Math.abs(o.e.I[0]) > 0.01) {
      const A = id + '+', K = id + '-', on = [...C.members(A), ...C.members(K)], hb = on.some(([q]) => ['l298n', 'l293d'].includes(q.type)), dio = C.parts.some(q => q.type === 'diod' && ((C.same(q.id + '.A', A) && C.same(q.id + '.K', K)) || (C.same(q.id + '.A', K) && C.same(q.id + '.K', A))));
      const sw = on.find(([q, k]) => (q.type === 'fet' && k !== 'G') || (q.type === 'npn' && k !== 'B') || (T[q.type].board && T[q.type].board.io.includes(k)));
      if (!hb && !dio && sw) add('risk', p, 'fly', `${nm} saknar skyddsdiod`, `När ${label(sw[0])} bryter strömmen vill spolen i ${nm} fortsätta driva den.`, 'Då uppstår en spänningstopp på tiotals till hundratals volt. Den kan slå sönder transistorn eller pinnen och får ofta Arduinon att starta om.', `Sätt en diod (1N5819 eller 1N4007) tvärs över ${nm}, med ringen mot plus.`);
    }
  }
}

function boardCheck(C, p, o, st, add, works, boot) {
  const B = o.B, v = C.net.v, nm = label(p), g = v[o.g], L = v[o.L] - g, v5 = v[o.v5] - g, v3 = v[o.v3] - g, esp = B.L < 4, id = p.id + '.', usbOn = !o.usb.off; let src = 0, snk = 0;
  const anyGnd = B.gnds.some(x => C.used(id + x)) || C.used(id + 'J-');
  if (st.alive && L > (esp ? 3 : 4.5)) works(p, 'on');
  if (v5 < -0.4 || v3 < -0.4) add('burn', p, 'pol', `${nm} får omvänd spänning`, `${fV(Math.min(v5, v3))} på kortets matning.`, 'Plus och minus är ombytta. 5V- och 3V3-stiften har inget skydd, så processorn dör direkt.', 'Byt plats på plus och minus.');
  if (!esp && v5 > 5.6) add(v5 > 6 ? 'burn' : 'risk', p, '5v', `För hög spänning på 5V på ${nm}`, `${fV(v5)}. Processorn tål högst 6 V och vill ha högst 5,5 V.`, 'Stiftet 5V går rakt in i processorn, förbi regulatorn. Allt som sitter på 5V dör samtidigt.', 'Koppla 7–12 V till VIN eller DC-uttaget i stället, eller sänk till 5 V med en step-down.', v5, 5.5, 'V');
  if (v3 > 3.65) add('burn', p, '3v', `För hög spänning på 3V3 på ${nm}`, `${fV(v3)}. Gränsen är 3,6 V.`, 'Stiftet går rakt in i 3,3 V-kretsarna.', 'Mata aldrig 5 V till 3V3-stiftet.', v3, 3.6, 'V');
  if (esp && v5 > 6) add(v5 > 12 ? 'burn' : 'risk', p, 'vin5', `För hög spänning på VIN på ${nm}`, fV(v5), 'Stiftet är tänkt för 5 V. Regulatorn eldar upp resten och blir mycket het.', 'Mata med 5 V.', v5, 5.5, 'V');
  if (st.alive && !esp && L < 4.5) add('risk', p, 'lag', `${nm} får för låg spänning`, `${fV(L)} på 5V. Kortet är gjort för minst 4,5 V.`, 'Processorn kan räkna fel eller starta om, och servon och sensorer blir opålitliga.', 'Kontrollera vad som drar ner spänningen, eller byt strömkälla.', L, 4.5, 'V');
  if (!esp) {
    const vin = v[o.vin] - g; if (C.used(id + 'VIN') && vin < -0.4) add('burn', p, 'vinpol', `Omvänd spänning på VIN på ${nm}`, fV(vin), 'VIN-stiftet har inget skydd mot omvänd polaritet, till skillnad från DC-uttaget.', 'Byt plats på plus och minus.');
    if (vin > 20) add('burn', p, 'vin', `För hög spänning på VIN på ${nm}`, `${fV(vin)}. Absolut högst 20 V.`, 'Regulatorn slår igenom och släpper hela spänningen till processorn.', 'Använd 7–12 V.', vin, 20, 'V'); else if (vin > 12.6) add('risk', p, 'vin', `Hög spänning på VIN på ${nm}`, `${fV(vin)}. Rekommenderat är 7–12 V.`, 'Regulatorn eldar upp allt över 5 V och blir het.', 'Använd 7–9 V.', vin, 12, 'V');
    else if (vin > 1 && vin < 6.3 && !usbOn && L < 4.6) add('fail', p, 'vinlag', `VIN på ${nm} är för låg`, `${fV(vin)} in ger bara ${fV(v5)} på 5V.`, 'Regulatorn behöver minst cirka 7 V in för att ge 5 V.', 'Har du 5 V ska den in på 5V-stiftet. Annars mata VIN med 7–12 V.', vin, 7, 'V');
  }
  const Ir = o.reg.I[0], Pr = Math.max(0, Ir * (v[o.reg.n[0]] - v[o.reg.n[1]])), Tj = TA + B.th * Pr;
  if (Tj > 125) add(Tj > 150 ? 'burn' : 'risk', p, 'regT', `Regulatorn på ${nm} överhettas`, `Den eldar upp ${fW(Pr)} (${fV(v[o.reg.n[0]] - v[o.reg.n[1]])} × ${fA(Ir)}), alltså ${fT(Tj)}. Den stänger av vid cirka 150 °C.`, `Den lilla regulatorn sänker spänningen till ${esp ? '3,3' : '5'} V genom att göra resten till värme. Den är gjord för småsaker, inte för motorer.`, 'Mata strömslukarna direkt från en egen 5 V-källa. Dela bara GND med kortet.', Tj, 125, '°C');
  else if (Tj > 85) add('risk', p, 'regT', `Regulatorn på ${nm} blir het`, `${fW(Pr)} värme ger ${fT(Tj)}.`, 'Den sänker spänningen genom att göra resten till värme.', 'Minska lasten på 5V, eller mata med närmare 7 V.', Tj, 85, '°C');
  if (usbOn) {
    const i = -o.usb.I[0]; if (i > 0.5) { const tr = i > 1.4 ? C.trace(o.usb) : { ids: [], text: '' }; add(i > 1.4 ? 'burn' : 'risk', p, 'usb', i > 1.4 ? `Kortslutning på 5V på ${nm}` : `USB räcker inte till ${nm}`, i > 1.4 ? `USB pressas till över ${fA(1.4)}. ${tr.text}` : `Kretsen drar ${fA(i)} från USB. Porten och kortets säkring är gjorda för 500 mA.`, i > 1.4 ? 'Säkringen på ett äkta kort löser ut efter någon sekund. Billiga kopior kan sakna den, och då kan kortet eller datorns port skadas.' : 'Spänningen sjunker och kortet startar om, eller så löser säkringen ut. Det är den vanligaste orsaken till att "servon beter sig konstigt".', i > 1.4 ? 'Bryt den markerade vägen innan du sätter i USB.' : 'Ge motorer, servon och slingor en egen 5 V-källa. Dela bara GND med kortet.', i, 0.5, 'A', tr.ids); }
    if (i < -0.02) add('risk', p, 'back', `Ström trycks bakvägen in i datorns USB`, `${fA(-i)} går från din 5 V-källa genom ${nm} till USB-porten.`, 'Kortets 5V-stift sitter ihop med USB när inget är inkopplat på VIN. Skiljer spänningarna sig lite åt slåss de.', 'Sätt en 1N5819 mellan din 5 V-källa och 5V-stiftet, med ringen mot kortet. Eller dra ur 5V-sladden när USB sitter i.', -i, 0.02, 'A');
  }
  if (o.p3) { const i = o.p3.I[0]; if (i > B.v3) add(i > (esp ? 0.7 : 0.15) ? 'burn' : 'risk', p, '3v3', `För mycket ström från 3V3 på ${nm}`, `${fA(i)}. Stiftet klarar cirka ${fA(B.v3)}.`, 'Den lilla 3,3 V-regulatorn blir för varm och spänningen sjunker.', 'Använd en egen 3,3 V-regulator till den lasten.', i, B.v3, 'A'); }
  if (!st.alive && !boot && (anyGnd || C.used(id + '5V') || C.used(id + 'VIN'))) add('fail', p, 'dod', `${nm} får ingen ström`, usbOn ? `Matningen dras ner till ${fV(L)}.` : 'USB sitter inte i och ingen annan källa ger kortet ström.', 'Kortet är avstängt, så inga pinnar gör något.', usbOn ? 'Leta efter det som kortsluter 5V.' : 'Sätt i USB, eller mata VIN (7–12 V) eller 5V (exakt 5 V).');
  for (const k in o.pins) {
    const q = o.pins[k], i = q.hi.I[0] - q.lo.I[0], d = q.d, u = v[q.n] - g, ic = q.up.I[0], id2 = q.dn.I[0], n = pinName(k), t = p.id + '.' + k;
    if (d === 1) src += Math.max(0, i); if (d === 0) snk += Math.max(0, -i);
    if (d === 1 || d === 0) {
      const a = Math.abs(i), high = d === 1; if (a > 0.0001) works({ id: t }, 'on');
      if (a > B.pin) { const near = C.members(t).map(([x]) => x).filter(x => x !== p), mot = near.find(x => ['motor', 'egen', 'servo'].includes(x.type)), other = C.members(t).find(([x, y]) => y !== k && T[x.type].board && T[x.type].board.io.includes(y));
        add('burn', p, 'pin' + k, `${n} på ${nm} bränns sönder`, `Pinnen är ${high ? 'HIGH' : 'LOW'} och ${high ? 'lämnar' : 'tar emot'} ${fA(a)}. Den tål högst ${fA(B.pin)}, och 20 mA är lagom.`, mot ? `${label(mot)} drar mycket mer än en pinne orkar. En pinne är till för signaler, inte för att driva saker.` : other ? `${n} och ${pinName(other[1])} är ihopkopplade men vill olika saker: den ena är HIGH och den andra LOW.` : 'Det finns för lite motstånd på vägen, så strömmen blir för hög. Transistorn inuti processorn smälter, och ibland dör hela kortet.', mot ? 'Styr den med en MOSFET (IRLZ44N) och en egen strömkälla.' : other ? `Ta bort kopplingen, eller sätt den ena till INPUT.` : `Sätt ett motstånd i serie, minst ${fR(B.L < 4 ? 220 : 220)}.`, a, B.pin, 'A'); }
      else if (a > B.rec * 1.05) add('risk', p, 'pin' + k, `${n} på ${nm} belastas hårt`, `${fA(a)}. Rekommenderat är högst 20 mA, och 40 mA är gränsen där den går sönder.`, 'Det fungerar men sliter på pinnen.', 'Öka motståndet, eller använd en transistor.', a, B.rec, 'A');
      if (!high && u > 0.3 * B.L || high && u < 0.6 * B.L) if (a <= B.pin) add('fail', p, 'niv' + k, `${n} når inte rätt nivå`, `Den är ${high ? 'HIGH' : 'LOW'} men ligger på ${fV(u)}.`, 'Något annat drar i pinnen.', 'Kontrollera vad mer som sitter på den.');
    }
    if (ic > 2e-5 || (u > (esp ? 3.65 : L + 0.5) && ic > 1e-6)) { const five = esp && u < 6 && L > 3, sen = C.members(t).find(([x]) => ['hcsr04', 'oled'].includes(x.type)); add(ic > 0.001 ? 'burn' : 'risk', p, 'ov' + k, `För hög spänning in på ${n} på ${nm}`, `${fA(ic)} trycks bakvägen in i processorn. ${st.alive ? `Pinnen får inte gå över ${fV(L + 0.3)}.` : 'Kortet är avstängt, så ingen spänning får komma in på pinnarna.'}`, five ? `${sen ? label(sen[0]) : 'Det som är inkopplat'} skickar 5 V, men ESP32 tål bara 3,3 V på sina pinnar.` : 'Överskottet läcker genom små skyddsdioder i pinnen. De tål bara cirka 1 mA och brinner sedan av.', five ? 'Gör en spänningsdelare: 1 kΩ från signalen till pinnen och 2 kΩ från pinnen till GND.' : 'Sänk spänningen med två motstånd som spänningsdelare, så att pinnen aldrig får mer än kortets egen spänning.', ic, 0.001, 'A'); }
    if (id2 > 2e-5) add(id2 > 0.001 ? 'burn' : 'risk', p, 'neg' + k, `Negativ spänning på ${n} på ${nm}`, `${fV(u)} jämfört med GND.`, 'Pinnen får aldrig vara lägre än GND. Ofta är en strömkälla felvänd.', 'Kontrollera polariteten.', id2, 0.001, 'A');
    const m = (p.pins || {})[k] || 'in';
    if (!boot && st.alive && (m === 'in' || (m.m || m) === 'in') && d === null) { const z = C.net.z(q.n, o.g); if (z > 2e6) add('risk', p, 'flyt' + k, `${n} på ${nm} hänger i luften`, 'Pinnen är INPUT men inget bestämmer spänningen just nu.', 'En ingång som inte är kopplad till något läser slumpvis HIGH och LOW, så knappen verkar tryckas av sig själv.', B.noOut && B.noOut.includes(k) ? 'Sätt 10 kΩ mellan pinnen och GND.' : 'Välj INPUT_PULLUP på pinnen om knappen går till GND, eller sätt 10 kΩ mellan pinnen och GND.'); }
  }
  for (const [a, w] of [[src, 'lämnar'], [snk, 'tar emot']]) if (a > B.tot) add('burn', p, 'tot', `Processorn på ${nm} överhettas`, `Pinnarna ${w} ${fA(a)} tillsammans. Gränsen är ${fA(B.tot)}.`, 'Varje pinne kan vara okej för sig, men all ström går genom samma tunna trådar i chippet.', 'Använd transistorer för lasterna, eller större motstånd.', a, B.tot, 'A'); else if (a > 0.75 * B.tot) add('risk', p, 'tot', `Pinnarna på ${nm} belastas hårt tillsammans`, `${fA(a)} av ${fA(B.tot)}.`, 'All ström går genom samma trådar i chippet.', 'Lägg några laster på transistorer.', a, B.tot, 'A');
}

/* ---------- Kontroller som inte beror på strömmen ---------- */
function structure(C, add) {
  for (const p of C.parts) {
    const t = T[p.type], B = t.board, nm = label(p), id = p.id + '.';
    if (B) {
      for (const k of B.io) {
        if (!C.used(id + k)) continue; const m = mode(p, k), n = pinName(k), o = C.members(id + k);
        if (isOut(m.m) && (B.noOut || []).includes(k)) add('fail', p, 'noout' + k, `${n} kan bara vara ingång`, 'Pinnen är inställd som utgång.', `På ${nm} saknar den pinnen utgångssteg.`, 'Flytta till en annan pinne.');
        if (m.m === 'pullup' && (B.noOut || []).includes(k)) add('fail', p, 'nopu' + k, `${n} har ingen inbyggd pull-up`, 'INPUT_PULLUP gör ingenting här.', '', 'Sätt ett eget motstånd på 10 kΩ, eller byt pinne.');
        if (m.m === 'pwm' && !B.pwm.includes(k)) add('fail', p, 'pwm' + k, `${n} kan inte PWM`, `analogWrite på ${n} ger bara av eller på.`, `PWM finns på ${B.pwm.slice(0, 8).map(pinName).join(', ')}${B.pwm.length > 8 ? ' med flera' : ''}.`, 'Flytta sladden till en PWM-pinne.');
        if (!B.ana.includes(k) && o.some(([q, x]) => (q.type === 'pot' && x === 'mitt') || (q.type === 'tmp36' && x === 'UT'))) add('fail', p, 'ana' + k, `${n} kan inte läsa analoga värden`, 'En analog sensor sitter på en digital pinne.', 'Pinnen ser bara HIGH eller LOW.', `Flytta till ${B.ana.slice(0, 3).map(pinName).join(', ')} eller liknande.`);
        if (['D0', 'D1', 'G1', 'G3'].includes(k)) add('tip', p, 'ser' + k, `${n} används av USB`, 'Pinnen delas med Serial och uppladdning.', 'Uppladdning av kod kan misslyckas när något sitter här.', 'Byt pinne om du kan.');
        if ((B.strap || []).includes(k)) add('tip', p, 'strap' + k, `${n} läses vid uppstart`, 'ESP32 använder pinnen för att välja startläge.', 'Något som drar den hög eller låg kan hindra kortet från att starta.', 'Byt till exempelvis GPIO18, 19, 23, 32 eller 33.');
        for (const [q, x] of o) { if (q.type === 'servo' && x === 'Signal' && m.m !== 'servo') add('fail', q, 'mode', `${label(q)} får ingen servosignal`, `${n} är inställd på ${MODES[m.m]}.`, 'Ett servo behöver korta pulser från Servo-biblioteket.', `Välj Servo för ${n} på kortet.`); if (q.type === 'hcsr04' && x === 'Echo' && isOut(m.m)) add('burn', q, 'echo', `Echo är kopplad till en utgång`, `${n} är inställd på ${MODES[m.m]}, men Echo är också en utgång.`, 'Två utgångar som vill olika saker blir en kortslutning.', `Ställ ${n} på INPUT.`); }
      }
      for (const q of C.parts) if (q.type === 'oled') for (const [x, y] of [['SDA', B.sda], ['SCL', B.scl]]) { const m = C.members(q.id + '.' + x).find(([r, k]) => r === p && B.io.includes(k)); if (m && !C.same(q.id + '.' + x, id + y)) add('fail', q, 'i2c', `${label(q)} sitter på fel pinnar`, `${x} sitter på ${pinName(m[1])}.`, `På ${nm} är SDA ${pinName(B.sda)} och SCL ${pinName(B.scl)}.`, 'Flytta sladdarna.'); }
      for (const r of p.rules || []) if (r.if && r.then && !C.used(id + r.if)) add('tip', p, 'rule' + r.if, `Regeln läser ${pinName(r.if)}, som inte är inkopplad`, '', 'Regeln får bara slumpvärden.', 'Koppla in något, eller ändra regeln.');
    }
    if (p.type === 'kond' && CAPS[p.typ].C >= 1e-5) for (const x of '+-') { const m = C.members(id + x).find(([q, k]) => T[q.type].board && T[q.type].board.io.includes(k) && isOut(mode(q, k).m)); if (m) add('risk', p, 'stot', `${nm} sitter direkt på ${pinName(m[1])}`, 'En tom kondensator är som en kortslutning tills den har laddats.', 'Varje gång pinnen byter läge får den en strömstöt långt över 40 mA. Med tiden går den sönder.', 'Sätt minst 220 Ω mellan pinnen och kondensatorn, eller flytta kondensatorn till 5V och GND.'); }
    if (p.type === 'fet' || p.type === 'npn') { const a = C.members(id + (p.type === 'fet' ? 'G' : 'B')); if (!a.length) add('fail', p, 'styr', `${nm} styrs inte av något`, `${p.type === 'fet' ? 'Gate (G)' : 'Basen (B)'} är inte inkopplad.`, 'Då är den av, eller slår på slumpmässigt.', 'Koppla den till en pinne på kortet, via ett motstånd.'); }
    if (t.src && t.terms.every(x => !C.used(id + x))) add('tip', p, 'lös', `${nm} är inte inkopplad`, '', '', 'Dra sladdar från plus och minus, eller ta bort den.');
    if (p.type === 'batteri' && BATT[p.typ].li && C.used(id + '+') && !C.parts.some(q => q.type === 'sakring')) add('risk', p, 'lisak', `${nm} saknar säkring`, `${p.typ} kan ge tiotals ampere om något går fel.`, 'Litium är den vanligaste brandorsaken i hobbybyggen. Säkringen är skillnaden mellan en död sladd och en brand.', 'Sätt en säkring närmast plus, och använd en cell med skyddskrets eller en BMS.');
  }
}

const MODES = { in: 'INPUT', pullup: 'INPUT_PULLUP', high: 'HIGH', low: 'LOW', sink: 'bara LOW', pwm: 'PWM', blink: 'blinkar', servo: 'Servo', tone: 'ton' };
const mode = (p, k) => { const m = (p.pins || {})[k]; return m ? (typeof m === 'string' ? { m } : m) : { m: 'in' }; };
const drive = m => ({ high: 1, low: 0, sink: 0, pwm: 1, blink: 1, servo: 1, tone: 1, pullup: 'pu' }[m] ?? null);

/* ---------- Hela kontrollen: många lägen ---------- */
function* check(d0) {
  const C = new Circuit(d0), d = C.d, best = new Map(), did = {}, live = {}; let cur = null, bad = 0, N = 0;
  const add = (sev, p, key, title, what, why, fix, val, lim, unit, ids) => { if (key === 'dod' && cur && !cur.now) return; const k = p.id + '|' + key, o = best.get(k); if (o && RANK[o.sev] >= RANK[sev]) return; best.set(k, { k, sev, id: p.id, title, what, why, fix, val, lim, unit, ids: ids || [], when: cur ? cur.text : '', now: !cur || cur.now }); };
  const works = (p, w) => { (did[p.id] ||= {})[w] = 1; if (!cur || cur.now) (live[p.id] ||= {})[w] = 1; };
  const boards = d.parts.filter(p => T[p.type].board && T[p.type].terms.some(x => C.used(p.id + '.' + x))), ext = d.parts.some(p => T[p.type].src && T[p.type].terms.some(x => C.used(p.id + '.' + x)));
  const active = ext || boards.some(p => p.usb); structure(C, add);
  // Styrbara lägen
  const ctl = [], base = { pins: {}, c: {}, usb: {} };
  for (const p of d.parts) {
    const t = T[p.type], nm = label(p);
    if (t.board && boards.includes(p)) {
      const outs = []; base.pins[p.id] = {}; for (const k of t.board.io) if (C.used(p.id + '.' + k)) { let m = mode(p, k).m; if ((p.rules || []).some(r => r.then === k) && !isOut(m)) m = 'low'; if ((t.board.noOut || []).includes(k) && m !== 'in') continue; base.pins[p.id][k] = drive(m); if (isOut(m) && m !== 'sink') outs.push(k); }
      if (p.excl) { const on = outs.filter(k => base.pins[p.id][k] === 1); for (const k of on.slice(1)) base.pins[p.id][k] = 0; for (const k of outs) if (k !== on[0]) ctl.push({ g: p.id, f: x => { for (const j of outs) x.pins[p.id][j] = j === k ? 1 : 0; }, t: `${pinName(k)} är HIGH` }); }
      else for (const k of outs) { const n = base.pins[p.id][k] ? 0 : 1; ctl.push({ f: x => { x.pins[p.id][k] = n; }, t: `${pinName(k)} är ${n ? 'HIGH' : 'LOW'}`, up: n }); }
      if (ext) ctl.push({ f: x => { x.usb[p.id] = !p.usb; }, t: p.usb ? `USB dras ur ${nm}` : `USB sitter i ${nm}` });
    }
    if (t.ctl && t.terms.some(x => C.used(p.id + '.' + x))) for (const val of t.vals) if (val !== p[t.ctl]) ctl.push({ g: 'c' + p.id, f: x => { x.c[p.id] = val; }, up: val === true ? 1 : 0, t: val === true ? (p.type === 'brytare' || p.type === 'tilt' ? `${nm} är på` : `${nm} trycks in`) : val === false ? (p.type === 'brytare' || p.type === 'tilt' ? `${nm} är av` : `${nm} släpps`) : p.type === 'pot' ? `${nm} vrids till ${val ? 'max' : 'noll'}` : `det är ${val ? 'starkt ljus' : 'mörkt'} vid ${nm}` });
  }
  const stall = d.parts.some(p => T[p.type].stalls && T[p.type].terms.some(x => C.used(p.id + '.' + x))) || boards.some(p => T[p.type].board.peak), mots = d.parts.some(p => T[p.type].stalls);
  const run = (ix, st, boot) => {
    const x = { pins: {}, c: {}, usb: {}, stall: st, warm: N > 0 }; for (const b in base.pins) x.pins[b] = { ...base.pins[b] }; for (const i of ix) ctl[i].f(x); if (boot) for (const b in x.pins) for (const k in x.pins[b]) x.pins[b][k] = null;
    const tx = ix.map(i => ctl[i].t); if (st) tx.push(mots ? 'motorer och servon startar eller fastnar' : 'ESP32 sänder med wifi'); if (boot) tx.unshift('kortet startar och koden inte har börjat'); cur = { now: !tx.length, text: tx.length > 4 ? 'flera saker är på samtidigt' : tx.length > 1 ? tx.slice(0, -1).join(', ') + ' och ' + tx[tx.length - 1] : tx[0] || '' };
    N++; if (!C.solve(x)) { bad++; return; } diagnose(C, add, works, boot);
  };
  let full = false;
  if (active && d.wires.length) {
    const sts = stall ? [false, true] : [false], n = ctl.length, jobs = []; const clash = ix => { const s = new Set(); for (const i of ix) if (ctl[i].g) { if (s.has(ctl[i].g)) return true; s.add(ctl[i].g); } return false; };
    if (n <= 8) { full = true; for (let m = 0; m < 1 << n; m++) { const ix = []; for (let i = 0; i < n; i++) if (m >> i & 1) ix.push(i); if (!clash(ix)) jobs.push(ix); } jobs.sort((a, b) => a.length - b.length); }
    else { jobs.push([]); for (let i = 0; i < n; i++) jobs.push([i]); const all = ctl.map((c, i) => c.up === 1 ? i : -1).filter(i => i >= 0), off = ctl.map((c, i) => c.up === 0 && !c.g ? i : -1).filter(i => i >= 0); if (all.length > 2 && !clash(all)) jobs.push(all); if (off.length > 2) jobs.push(off); if (n <= 60) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (!clash([i, j])) jobs.push([i, j]); }
    const total = jobs.length * sts.length + (boards.length ? 1 : 0);
    for (const st of sts) for (const j of jobs) { run(j, st); if (N % 4 === 0) yield { done: N, total }; }
    if (boards.length) run([], false, true);
    // PWM sänker medelspänningen till motorer: godkänn om medelvärdet är inom gränsen
    const px = { pins: {}, c: {}, usb: {} }; let anyP = false; for (const p of boards) { px.pins[p.id] = { ...base.pins[p.id] }; for (const k in px.pins[p.id]) { const m = mode(p, k); if (m.m === 'pwm') { px.pins[p.id][k] = { d: (m.v ?? 50) / 100 }; anyP = true; } } }
    if (anyP) for (const p of d.parts) if (p.type === 'motor' && best.get(p.id + '|V')?.sev === 'risk' && C.run(px) && Math.abs(C.avg(p.id + '.+', p.id + '.-')) <= C.o[p.id].spec.max) best.delete(p.id + '|V');
    cur = null;
    if (!bad) for (const p of d.parts) {
      const w = did[p.id] || {}, nm = label(p), t = T[p.type], id = p.id + '.', on = t.terms.some(x => C.used(id + x)); if (!on || w.on || [...best.values()].some(b => b.id === p.id && b.sev !== 'tip')) continue;
      if (p.type === 'led' || p.type === 'rgb') add('fail', p, 'aldrig', w.rev ? `${nm} är felvänd` : `${nm} lyser aldrig`, w.rev ? 'Den får spänning, men åt fel håll.' : `Det går ingen ström genom ${nm} i något av lägena.`, w.rev ? 'En lysdiod leder bara från anod (långa benet) till katod.' : 'Antingen är kretsen inte sluten, eller så är pinnen inte inställd som utgång.', w.rev ? 'Vänd den: anoden (A) mot plus, katoden (K) mot GND.' : 'Följ vägen från plus till GND. Klicka på kortet och kontrollera att pinnen är en utgång.');
      else if (p.type === 'motor') add('fail', p, 'aldrig', w.svag ? `${nm} orkar inte snurra` : `${nm} snurrar aldrig`, w.svag ? `Den får för lite spänning. Den behöver minst ${fV(C.o[p.id].spec.min)}.` : 'Det går ingen ström genom den i något av lägena.', w.svag ? 'Spänningen tappas någon annanstans i kretsen.' : 'Kretsen är inte sluten, eller så öppnar inte det som ska styra den.', 'Följ vägen från plus till minus. Kontrollera att pinnen som styr är en utgång.');
      else if (['oled', 'lcd', 'hcsr04', 'servo', 'tmp36', 'rela', 'neo', 'egen', 'buck', 'v7805'].includes(p.type)) add('fail', p, 'aldrig', `${nm} får ingen ström`, 'Matningsbenen är 0 V i alla lägen.', '', 'Kontrollera att plus och GND går hela vägen till strömkällan.');
      else if (['fet', 'npn', 'l298n', 'l293d', 'opto', 'motstand'].includes(p.type)) add('fail', p, 'aldrig', `${nm} används aldrig`, 'Det går ingen ström genom den i något läge.', 'Kretsen är inte sluten där, eller så är styrpinnen inte en utgång.', 'Följ strömmens väg från plus till minus.');
    }
  }
  // Slå ihop lika sladdvarningar till en rad
  for (const sev of ['fire', 'risk']) { const w = [...best.values()].filter(i => i.sev === sev && i.k.endsWith('|w')); if (w.length > 1) { const m = w.reduce((a, b) => (b.val / b.lim > a.val / a.lim ? b : a)); for (const i of w) if (i !== m) best.delete(i.k); m.ids = w.map(i => i.id); m.title = w.length + (sev === 'fire' ? ' sladdar blir farligt varma' : ' sladdar är för tunna för strömmen'); m.what = m.what.replace('genom sladden', 'genom den värsta'); } }
  const cause = i => /\|(kort|usb|pol|ladd|5v)$/.test(i.k) ? 1 : 0; // orsaker före följder
  const issues = [...best.values()].sort((a, b) => RANK[b.sev] - RANK[a.sev] || (b.now - a.now) || cause(b) - cause(a));
  return { issues, tested: N, full, bad, active, empty: !d.wires.length, live, verdict: bad ? 'unknown' : !d.wires.length || !active ? 'idle' : issues.some(i => RANK[i.sev] >= 4) ? 'danger' : issues.some(i => i.sev === 'risk') ? 'risk' : issues.some(i => i.sev === 'fail') ? 'fail' : 'ok' };
}
function checkAll(d) { const g = check(d); let r; do r = g.next(); while (!r.done); return r.value; }

root.Engine = { norm, Circuit, check, checkAll, diagnose, T, BOARDS, BATT, CAPS, CABLE, LEDS, FETS, MOTORS, DIOD, MODES, mode, drive, isOut, label, pinName, fA, fV, fW, fR, RANK };
if (typeof module !== 'undefined') module.exports = root.Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
