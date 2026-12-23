/* Circuit Bench: reads an Arduino sketch and compares it with the wiring. No DOM, tested in Node (see test.js).

   This is not a compiler. read() finds which pins the code uses and how, compare() holds that against the circuit,
   and starter() writes a first sketch for a circuit. A pin that cannot be worked out is always reported as unread,
   never guessed. */
(function (root) {
'use strict';
const node = typeof module !== 'undefined', E = root.Engine || require('./engine.js'), I18n = root.I18n || require('./i18n.js'), _t = I18n.t, { T } = E;

/* ---------- Pin numbers ---------- */
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
const ESP_A = { A0: 36, A3: 39, A4: 32, A5: 33, A6: 34, A7: 35, A10: 4, A11: 0, A12: 2, A13: 15, A14: 13, A15: 12, A16: 14, A17: 27, A18: 25, A19: 26 };
const analogBase = type => (type === 'mega' ? 54 : 14);
function names(type) { // names the Arduino core defines for the board
  const B = T[type].board, o = { HIGH: 1, LOW: 0, true: 1, false: 0 };
  if (type === 'esp32') { Object.assign(o, ESP_A, { LED_BUILTIN: 2, SDA: 21, SCL: 22, MOSI: 23, MISO: 19, SCK: 18, SS: 5, TX: 1, RX: 3 }); for (const n of range(0, 39)) o['GPIO_NUM_' + n] = n; }
  else { B.ana.forEach((a, i) => { o[a] = analogBase(type) + i; }); Object.assign(o, type === 'mega' ? { LED_BUILTIN: 13, SDA: 20, SCL: 21, MOSI: 51, MISO: 50, SCK: 52, SS: 53 } : { LED_BUILTIN: 13, SDA: 18, SCL: 19, MOSI: 11, MISO: 12, SCK: 13, SS: 10 }); }
  return o;
}
function pinOf(type, n, analog) { // number in the code -> pin on the board, or null if the board has no such pin
  const B = T[type].board; if (type === 'esp32') return B.io.includes('G' + n) ? 'G' + n : null;
  const b = analogBase(type), k = analog && n < B.ana.length ? 'A' + n : n >= b ? 'A' + (n - b) : 'D' + n; return B.io.includes(k) ? k : null;
}
const inCode = k => (k[0] === 'A' ? k : k.slice(1)); // D9 -> 9, A0 -> A0, G18 -> 18

/* ---------- Tokens ---------- */
function tokens(src) {
  const t = [], defs = {}, inc = [], bad = [], flags = {}; let i = 0, line = 1; const n = src.length;
  const re = /(?:0[xX][0-9a-fA-F']+|0[bB][01']+|\d[\d']*\.?\d*(?:[eE][+-]?\d+)?|\.\d+)[uUlLfF]*|[A-Za-z_]\w*|<<=|>>=|\+\+|--|&&|\|\||[=!<>+\-*/%&|^]=|<<|>>|->|::|[^\s]/y;
  const lex = (s, l0, out) => { let p = 0, l = l0; while (p < s.length) { const c = s[p]; if (c === '\n') { l++; p++; continue; } if (/\s/.test(c) || c === '\\') { p++; continue; }
    if (c === '"' || c === "'") { let q = p + 1; while (q < s.length && s[q] !== c && s[q] !== '\n') q += s[q] === '\\' ? 2 : 1; if (s[q] !== c) bad.push({ k: 'quote', line: l }); out.push({ s: s.slice(p, q + 1), k: 'str', line: l }); p = q + 1; continue; }
    re.lastIndex = p; const m = re.exec(s)[0]; out.push({ s: m, k: /^[A-Za-z_]/.test(m) ? 'id' : /^\.?\d/.test(m) ? 'num' : 'op', line: l }); p += m.length; } return out; };
  // Comments become blanks first, so that line numbers stay right
  let out = ''; while (i < n) { const c = src[i], d = src[i + 1];
    if (c === '\n') line++;
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2), at = line; const body = src.slice(i, e < 0 ? n : e + 2); if (e < 0) bad.push({ k: 'comment', line: at }); for (const x of body) if (x === '\n') { out += '\n'; line++; } out += ' '; i += body.length; continue; }
    if (c === '"' || c === "'") { let q = i + 1; while (q < n && src[q] !== c && src[q] !== '\n') q += src[q] === '\\' ? 2 : 1; out += src.slice(i, q + 1); if (src[q] === '\n') line++; i = q + 1; continue; }
    out += c; i++; }
  const lines = out.split('\n'); for (let l = 0; l < lines.length; l++) { if (!/^\s*#/.test(lines[l])) continue;
    let s = lines[l], at = l + 1; while (/\\\s*$/.test(s) && l + 1 < lines.length) { s = s.replace(/\\\s*$/, ' ') + lines[l + 1]; lines[l++] = ''; } lines[l] = '';
    let m; if ((m = /^\s*#\s*define\s+(\w+)(\()?(.*)$/.exec(s))) { if (m[2]) flags.macro = flags.macro || { name: m[1], line: at }; else (defs[m[1]] ||= []).push(lex(m[3], at, [])); }
    else if ((m = /^\s*#\s*include\s*([<"])([^>"]+)[>"]/.exec(s))) inc.push({ name: m[2], own: m[1] === '"', line: at });
    else if (/^\s*#\s*(if|ifdef|ifndef|elif)\b/.test(s) && !/_H_?\b/.test(s)) flags.cond = flags.cond || at; }
  lex(lines.join('\n'), 1, t);
  const pair = [], st = []; const close = { ')': '(', ']': '[', '}': '{' };
  t.forEach((x, j) => { if (x.k !== 'op') return; if ('([{'.includes(x.s)) st.push(j); else if (close[x.s]) { const o = st[st.length - 1]; if (o !== undefined && t[o].s === close[x.s]) { pair[o] = j; pair[j] = o; st.pop(); } else if (!bad.some(b => b.k === 'bracket')) bad.push({ k: 'bracket', line: x.line, s: x.s }); } });
  if (st.length && !bad.some(b => b.k === 'bracket')) { const o = st[st.length - 1]; bad.push({ k: 'bracket', line: t[o].line, s: t[o].s }); }
  return { t, defs, inc, bad, flags, pair };
}

/* ---------- The reader ---------- */
const NOTYPE = new Set(['return', 'else', 'new', 'delete', 'goto', 'case', 'do', 'throw', 'typedef', 'using', 'namespace', 'public', 'private', 'protected', 'operator', 'struct', 'class', 'enum', 'if', 'while', 'for', 'switch', 'sizeof', 'default', 'break', 'continue']);
const KNOWN = /^(Arduino|Servo|ESP32Servo|Wire|LiquidCrystal|SPI|EEPROM|SoftwareSerial|Stepper|NewPing|Adafruit_NeoPixel|FastLED|DHT|WiFi|Adafruit_GFX|Adafruit_SSD1306|U8g2lib|U8x8lib|math|stdlib|string|stdio|stdint|avr\/.*|util\/.*)(\.h)?$/;
const LCD6 = ['RS', 'E', 'D4', 'D5', 'D6', 'D7'], CLASSES = {
  LiquidCrystal: a => (a.length === 6 ? LCD6 : a.length === 7 ? ['RS', 'RW', ...LCD6.slice(1)] : a.length === 10 ? ['RS', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'] : a.length === 11 ? ['RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'] : []).map((r, i) => [i, 'out', 'lcd', r]),
  Adafruit_NeoPixel: () => [[1, 'out', 'neo', 'DIN']], NewPing: () => [[0, 'out', 'hcsr04', 'Trig'], [1, 'in', 'hcsr04', 'Echo']], DHT: () => [[0, 'in']],
  SoftwareSerial: () => [[0, 'in'], [1, 'out']], Stepper: a => range(1, a.length - 1).map(i => [i, 'out']) };

function read(src, type) {
  const { t, defs, inc, bad, flags, pair } = tokens(String(src)), core = names(type), decls = [], funs = [], unread = [], uses = {}, missing = [], S = i => (t[i] ? t[i].s : ''), isId = i => !!t[i] && t[i].k === 'id';
  const block_ = []; { const st = []; t.forEach((x, j) => { if (x.s === '}' && pair[j] !== undefined) while (st.length && st.pop() !== pair[j]); block_[j] = st.length ? st[st.length - 1] : -1; if (x.s === '{' && pair[j] !== undefined) st.push(j); }); }
  const encl = i => block_[i] ?? -1; // the block around a token
  const stmtEnd = i => { for (let j = i; j < t.length; j++) { if (S(j) === '(' || S(j) === '[') { j = pair[j] ?? j; continue; } if (S(j) === '{') return pair[j] ?? t.length; if (S(j) === ';') return j; } return t.length; };
  const args = o => { const e = pair[o], r = []; if (e === undefined) return r; let a = o + 1; for (let j = a; j <= e; j++) { if (j < e && pair[j] > j) { j = pair[j]; continue; } if (j === e || S(j) === ',') { if (j > a) r.push([a, j]); a = j + 1; } } return r; };
  const text = ([a, b]) => t.slice(a, b).map(x => x.s).join(' ').replace(/ ?([()[\].]) ?/g, '$1').slice(0, 40);

  // Functions: name(params) {
  for (let i = 1; i < t.length; i++) if (S(i) === '{' && S(i - 1) === ')') { const o = pair[i - 1], f = o - 1; if (o === undefined || !isId(f) || ['if', 'for', 'while', 'switch', 'catch'].includes(S(f))) continue; if (!isId(f - 1) && !['*', '&', '>', '::'].includes(S(f - 1))) continue;
    const fn = { name: S(f), at: f, from: o, to: pair[i] ?? t.length, body: i }; funs.push(fn); args(o).forEach(([a, b], n) => { let e = a; while (e < b && S(e) !== '=' && S(e) !== '[') e++; if (isId(e - 1) && e - 1 > a) decls.push({ name: S(e - 1), at: e - 1, from: o, to: fn.to, param: n, fn }); }); }
  const inParams = i => funs.some(f => i > f.from && i < f.body);
  // Variables, arrays, objects and enums
  const add = (i, ty, forO) => { const block = encl(i), d = { name: S(i), at: i, type: ty, from: forO !== undefined ? forO : block < 0 ? 0 : i, to: forO !== undefined ? stmtEnd((pair[forO] ?? i) + 1) : block < 0 ? t.length : pair[block] ?? t.length, forO }; let j = i + 1;
    if (S(j) === '[') { d.array = true; while (S(j) === '[') j = (pair[j] ?? j) + 1; } if (S(j) === '=') j++; if (S(j) === '{') { d.list = j; j = (pair[j] ?? j) + 1; } else if (S(j - 1) === '=') { const a = j; while (j < t.length && ![',', ';', ':'].includes(S(j)) && !(S(j) === ')' )) j = (pair[j] > j ? pair[j] : j) + 1; d.init = [a, j]; }
    if (forO !== undefined && S(j) === ':') { d.each = [j + 1, pair[forO]]; } decls.push(d); return j; };
  for (let i = 1; i < t.length; i++) {
    if (S(i) === '{' && (S(i - 1) === 'enum' || S(i - 2) === 'enum')) { let v = -1; for (const [a, b] of args(i)) { if (S(a + 1) === '=') { const x = value([a + 2, b]); v = x && x.length === 1 ? x[0] : NaN; } else v++; const k = encl(i); decls.push({ name: S(a), at: a, from: k < 0 ? 0 : k, to: k < 0 ? t.length : pair[k] ?? t.length, fixed: isNaN(v) ? null : [v] }); } i = pair[i] ?? i; continue; }
    const p = S(i - 1); if (!isId(i) || inParams(i) || !(isId(i - 1) ? !NOTYPE.has(p) : p === '>' && isId(i - 2)) || !['=', ';', '[', ',', ':', '{'].includes(S(i + 1)) || (S(i + 1) === ':' && S(i + 2) === ':')) continue;
    const o = (() => { for (let j = i - 1; j >= 0 && j > i - 8; j--) { if (S(j) === '(') return S(j - 1) === 'for' ? j : -1; if (S(j) === ';' || S(j) === '{' || S(j) === '}') return -1; } return -1; })();
    let j = add(i, p, o >= 0 ? o : undefined); while (S(j) === ',' && isId(j + 1) && ['=', ';', ',', '['].includes(S(j + 2))) j = add(j + 1, p, o >= 0 ? o : undefined);
  }
  const find = (name, i) => { let b = null; for (const d of decls) if (d.name === name && i >= d.from && i <= d.to && (!b || d.from >= b.from)) b = d; if (b) return b; const all = decls.filter(d => d.name === name && d.param === undefined); return all.length === 1 ? all[0] : null; };
  // Assignments
  for (let i = 0; i < t.length; i++) { if (!isId(i) || S(i - 1) === '.' || S(i - 1) === '->') continue; const d = find(S(i), i); if (!d || d.at === i) continue; let j = i + 1; const idx = S(j) === '['; while (S(j) === '[') j = (pair[j] ?? j) + 1;
    const op = S(j), hdr = d.forO !== undefined && i < pair[d.forO]; if (hdr) continue;
    if (op === '=') { if (idx) { d.unk = true; continue; } let e = j + 1; while (e < t.length && ![',', ';', ')'].includes(S(e))) e = (pair[e] > e ? pair[e] : e) + 1; (d.sets ||= []).push([j + 1, e]); }
    else if (/^(\+\+|--|[+\-*/%&|^]=|<<=|>>=)$/.test(op) || ['++', '--'].includes(S(i - 1))) d.unk = true; }

  /* Every value an expression can have, or null if that cannot be told */
  const uniq = a => [...new Set(a)], busy = new Set();
  function valuesOf(d) {
    if (d.vals !== undefined) return d.vals; if (d.fixed !== undefined) return d.fixed; if (busy.has(d)) return null; busy.add(d); let r = null;
    if (d.unk) r = null;
    else if (d.param !== undefined) { r = []; for (let i = 0; i < t.length && r; i++) if (isId(i) && S(i) === d.fn.name && S(i + 1) === '(' && i !== d.fn.at && S(pair[i + 1] + 1) !== '{') { if (isId(i - 1) && !NOTYPE.has(S(i - 1))) continue; /* prototype */ const a = args(i + 1)[d.param], v = a && value(a); r = v ? uniq(r.concat(v)) : null; } if (d.sets) r = null; if (r && !r.length) r = null; }
    else if (d.each) { r = value(d.each); }
    else if (d.forO !== undefined) r = d.sets ? null : loop(d);
    else if (d.array) { if (d.list !== undefined && pair[d.list] !== undefined) { r = []; const walk = o => { for (const a of args(o)) { if (S(a[0]) === '{') { d.nested = true; walk(a[0]); continue; } const v = value(a); if (!v || !r) r = null; else r.push(v.length === 1 ? v[0] : NaN); } }; walk(d.list); if (r && r.some(isNaN)) r = null; } }
    else { const all = [d.init || (d.list !== undefined && args(d.list)[0]), ...(d.sets || [])].filter(Boolean); if (all.length) { r = []; for (const a of all) { const v = value(a); r = v && r ? uniq(r.concat(v)) : null; } } }
    busy.delete(d); return (d.vals = r);
  }
  function loop(d) { // for (int i = a; i < b; i++)
    const o = d.forO, e = pair[o], p = []; for (let j = o + 1, a = j; j <= e; j++) { if (pair[j] > j) { j = pair[j]; continue; } if (S(j) === ';' || j === e) { p.push([a, j]); a = j + 1; } }
    if (p.length !== 3 || !d.init) return null; const a = value(d.init), [c0, c1] = p[1], op = S(c0 + 1), b = S(c0) === d.name ? value([c0 + 2, c1]) : null; if (!a || !b || a.length !== 1 || b.length !== 1) return null;
    const s = t.slice(p[2][0], p[2][1]).map(x => x.s); let k = s.includes('++') ? 1 : s.includes('--') ? -1 : 0; if (!k && ['+=', '-='].includes(s[1])) { const v = value([p[2][0] + 2, p[2][1]]); k = v && v.length === 1 ? v[0] * (s[1] === '-=' ? -1 : 1) : 0; } if (!k) return null;
    const ok = { '<': x => x < b[0], '<=': x => x <= b[0], '>': x => x > b[0], '>=': x => x >= b[0], '!=': x => x !== b[0] }[op], r = []; if (!ok) return null; for (let x = a[0]; ok(x); x += k) { r.push(x); if (r.length > 256) return null; } return r;
  }
  function value([a, b], list = t, at) {
    let i = a; const s = () => (i < b ? list[i].s : ''), cross = (x, y, f) => { if (!x || !y || x.length * y.length > 4096) return null; const r = []; for (const p of x) for (const q of y) { const v = f(p, q); if (!Number.isFinite(v)) return null; r.push(v); } return uniq(r); };
    const skip = o => { let d = 0; for (; i < b; i++) { if ('([{'.includes(list[i].s)) d++; if (')]}'.includes(list[i].s) && !--d) { i++; return; } } };
    const prim = () => {
      const x = list[i]; if (i >= b) return null;
      if (x.k === 'num') { i++; const q = x.s.replace(/'/g, '').replace(/[uUlL]+$/, ''), v = /^0[xXbB]/.test(q) ? Number(q) : /^0\d+$/.test(q) ? parseInt(q, 8) : parseFloat(q); return Number.isFinite(v) ? [v] : null; }
      if (x.s === '-' || x.s === '+') { i++; const v = prim(); return v && v.map(n => (x.s === '-' ? -n : n)); }
      if (x.s === '!') { i++; const v = prim(); return v && uniq(v.map(n => +!n)); }
      if (x.s === '(') { // cast or parentheses
        if (list[i + 1]?.k === 'id' && /^(u?int(8|16|32)?(_t)?|byte|char|long|short|unsigned|const|gpio_num_t)$/.test(list[i + 1].s)) { let j = i + 1; while (j < b && list[j].k === 'id') j++; if (list[j]?.s === ')') { i = j + 1; return prim(); } }
        i++; const v = tern(); if (s() !== ')') return null; i++; return v; }
      if (x.k !== 'id') return null; i++;
      if (x.s === 'sizeof') { const o = i; skip(); const n = list[o + 1]?.s, d = n && find(n, at ?? a); if (s() === '/' && list[i + 1]?.s === 'sizeof' && d) { i += 2; skip(); valuesOf(d); return d.vals && !d.nested ? [d.vals.length] : null; } return null; }
      if (s() === '(') { if (x.s === 'digitalPinToInterrupt' || /^u?int(8|16|32)?(_t)?$|^byte$/.test(x.s)) { i++; const v = tern(); i++; return v; } skip(); return null; }
      if (s() === '.' || s() === '->' || s() === '::') return null;
      const d = find(x.s, at ?? (list === t ? i : a)); let v;
      if (d) { v = valuesOf(d); let n = 0, ix = null; while (s() === '[') { const o = i; i++; ix = tern(); i = o; skip(); n++; } if (d.array && !n && !(d.each || list !== t || isEach(a))) return null; if (n && v) v = n === 1 && ix && !d.nested ? uniq(ix.map(q => v[q]).filter(q => q !== undefined)) : uniq(v); return v && v.length ? v : null; }
      if (defs[x.s]) { if (busy.has(x.s)) return null; busy.add(x.s); v = []; for (const q of defs[x.s]) { const w = q.length ? value([0, q.length], q, at ?? a) : null; v = w && v ? uniq(v.concat(w)) : null; } busy.delete(x.s); return v; }
      if (Object.hasOwn(core, x.s)) return [core[x.s]];
      missing.push(x.s); return null;
    };
    const isEach = q => decls.some(d => d.each && d.each[0] === q);
    const bin = (next, ops) => () => { let l = next(); while (ops[s()]) { const f = ops[s()]; i++; const r = next(); l = cross(l, r, f); } return l; };
    const mul = bin(prim, { '*': (x, y) => x * y, '/': (x, y) => Math.trunc(x / y), '%': (x, y) => x % y }), sum = bin(mul, { '+': (x, y) => x + y, '-': (x, y) => x - y }), sh = bin(sum, { '<<': (x, y) => x << y, '>>': (x, y) => x >> y });
    const cmp = bin(sh, Object.fromEntries(['==', '!=', '<', '>', '<=', '>=', '&&', '||', '&', '|', '^'].map(o => [o, () => NaN])));
    function tern() { const c = cmp(); if (s() !== '?') return c; i++; const x = tern(); if (s() !== ':') return null; i++; const y = tern(); return x && y ? uniq(x.concat(y)) : null; }
    const v = tern(); return i === b ? v : null;
  }

  // Which pins are used, and how
  const inFun = []; for (const f of funs) for (let j = f.body + 1; j < f.to; j++) inFun[j] = f; const spots = new Map(); t.forEach((x, j) => { if (x.k === 'id') (spots.get(x.s) || spots.set(x.s, []).get(x.s)).push(j); });
  const dead = i => { const f = inFun[i]; return !!f && (f.dead ??= !['setup', 'loop'].includes(f.name) && !(spots.get(f.name) || []).some(j => j !== f.at && !(isId(j - 1) && !NOTYPE.has(S(j - 1)) && S(j + 1) === '(') && !(j > f.body && j < f.to)) && !Object.values(defs).flat(2).some(x => x.s === f.name)); };
  const pinUse = (a, line, kind, x = {}) => { if (!a) return; const n0 = missing.length, v = value(a); if (!v) { unread.push({ line, text: text(a), kind, name: missing[n0] }); return; }
    for (const n of v) { if (n < 0 && (kind === 'pinMode' || x.role)) continue; const k = pinOf(type, n, kind === 'analogRead'), key = k || '#' + n; const u = uses[key] ||= { pin: k, n, line, modes: [], lib: [] };
      if (kind === 'pinMode') (x.modes || ['?']).forEach(m => u.modes.includes(m) || u.modes.push(m)); else if (kind === 'lib') u.lib.push(x); else { u[kind] ||= line; if (x.vals) u.vals = uniq((u.vals || []).concat(x.vals)); if (x.duty !== undefined) u.duty = u.duty === undefined ? x.duty : u.duty === null || x.duty === null ? null : Math.max(u.duty, x.duty); } if (x.many || v.length > 1) u.many = true; } };
  let i2c = null, serial = null, setup = 0, loopF = 0;
  for (const f of funs) { if (f.name === 'setup') setup++; if (f.name === 'loop') loopF++; }
  for (let i = 0; i < t.length; i++) {
    if (!isId(i)) continue; const s = S(i), line = t[i].line, dot = S(i - 1) === '.' || S(i - 1) === '->';
    if (/^(PORT|DDR|PIN)[A-L]$/.test(s) || /^GPIO$/.test(s)) { flags.reg = flags.reg || line; continue; }
    if (s === 'if' && S(i + 1) === '(' ) { for (const [a, b] of args(i + 1)) for (let j = a; j < b; j++) { if (S(j) === '=' && S(b) === ')' && isId(a) && !isId(a + 1)) { flags.assign = flags.assign || line; } } }
    if (/^D\d+$/.test(s) && type !== 'esp32' && !dot && !find(s, i) && !defs[s]) flags.dname = flags.dname || { line, name: s };
    if (dead(i)) continue;
    if (s === 'addLeds' && S(i + 1) === '<') { let j = i + 2; while (j < t.length && S(j) !== ',') j++; let e = j + 1; while (e < t.length && ![',', '>'].includes(S(e))) e++; pinUse([j + 1, e], line, 'lib', { name: 'FastLED', dir: 'out', role: ['neo', 'DIN'] }); continue; }
    if (CLASSES[s] && !dot) { const o = S(i + 1) === '(' ? i + 1 : isId(i + 1) && S(i + 2) === '(' ? i + 2 : -1; if (o < 0) continue; const a = args(o); for (const [n, dir, ty, term] of CLASSES[s](a)) pinUse(a[n], line, 'lib', { name: s, dir, role: ty && [ty, term] }); continue; }
    if (/^(Adafruit_SSD1306|U8G2_\w+|U8X8_\w+|LiquidCrystal_I2C)$/.test(s)) { i2c = i2c || { line, display: true }; continue; }
    if (S(i + 1) !== '(') continue; const a = args(i + 1);
    if (dot) { const r = S(i - 2) === ']' ? S(pair[i - 2] - 1) : S(i - 2), d = find(r, i);
      if (s === 'attach' && (d ? d.type === 'Servo' : inc.some(x => /Servo/.test(x.name)))) pinUse(a[0], line, 'servo'); else if (s === 'attach') pinUse(a[0], line, 'lib', { name: d?.type || r, dir: 'in' });
      if (r === 'Wire' && s === 'begin') { i2c = { line, display: i2c?.display }; if (type === 'esp32' && a.length >= 2) { i2c.own = true; pinUse(a[0], line, 'lib', { name: 'Wire', dir: 'i2c', role: ['oled', 'SDA'] }); pinUse(a[1], line, 'lib', { name: 'Wire', dir: 'i2c', role: ['oled', 'SCL'] }); } }
      if (r === 'Wire' && s === 'beginTransmission') (i2c ||= { line }).talk = true;
      if (r === 'Serial' && s === 'begin') serial = line;
      if (r === 'SPI' && s === 'begin' && !a.length) for (const [n, dir] of [['MOSI', 'out'], ['SCK', 'out'], ['MISO', 'in']]) { const k = pinOf(type, core[n]); if (k) (uses[k] ||= { pin: k, n: core[n], line, modes: [], lib: [] }).lib.push({ name: 'SPI', dir }); }
      continue; }
    const bits = x => { const v = x && value(x); return v ? uniq(v.map(n => +!!n)) : [0, 1]; };
    if (s === 'pinMode') pinUse(a[0], line, 'pinMode', { modes: a[1] ? (t.slice(...a[1]).map(x => x.s).filter(x => /^(OUTPUT|INPUT|INPUT_PULLUP|INPUT_PULLDOWN)$/.test(x)).concat([]).length ? t.slice(...a[1]).map(x => x.s).filter(x => /^(OUTPUT|INPUT|INPUT_PULLUP|INPUT_PULLDOWN)$/.test(x)) : ['?']) : ['?'] });
    else if (s === 'digitalWrite') pinUse(a[0], line, 'digitalWrite', { vals: bits(a[1]) });
    else if (s === 'analogWrite') { const v = a[1] && value(a[1]); pinUse(a[0], line, 'analogWrite', { duty: v && v.length === 1 ? v[0] : null }); }
    else if (['digitalRead', 'analogRead', 'tone', 'dacWrite', 'touchRead'].includes(s)) pinUse(a[0], line, s); else if (s === 'analogReadMilliVolts') pinUse(a[0], line, 'analogRead');
    else if (s === 'pulseIn' || s === 'pulseInLong') pinUse(a[0], line, 'pulseIn');
    else if (s === 'attachInterrupt') { if (a[0] && S(a[0][0]) === 'digitalPinToInterrupt') pinUse(a[0], line, 'digitalRead'); else if (a[0]) unread.push({ line, text: text(a[0]), kind: s }); }
    else if (s === 'ledcAttachPin' || s === 'ledcAttach' || s === 'ledcAttachChannel') pinUse(a[0], line, 'analogWrite', { duty: null });
    else if (s === 'shiftOut') { pinUse(a[0], line, 'lib', { name: s, dir: 'out' }); pinUse(a[1], line, 'lib', { name: s, dir: 'out' }); }
    else if (s === 'shiftIn') { pinUse(a[0], line, 'lib', { name: s, dir: 'in' }); pinUse(a[1], line, 'lib', { name: s, dir: 'out' }); }
  }
  const libs = inc.filter(x => !x.own && !KNOWN.test(x.name)), own = inc.filter(x => x.own && !KNOWN.test(x.name));
  return { uses, unread, bad, flags, libs, own, i2c, serial, setup, loop: loopF, wifi: inc.find(x => /^(WiFi|esp_now|BluetoothSerial)/.test(x.name)), servo: Object.values(uses).some(u => u.servo), tone: Object.values(uses).some(u => u.tone), empty: !t.length, sure: !unread.length && !libs.length && !flags.reg && !flags.macro };
}

/* ---------- What is connected to each pin ---------- */
const BTN = ['button', 'switch', 'tilt', 'microswitch'], ANALOG = ['pot', 'tmp36', 'ldr', 'phototransistor'];
const OUT = { led: 1, rgb: 1, fet: ['G'], npn: ['B'], l298n: ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'], l293d: ['EN12', '1A', '2A', 'EN34', '3A', '4A'], relay: ['IN'], piezo: 1, hcsr04: ['Trig'], neo: ['DIN'], lcd: ['RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'], servo: ['Signal'], opto: ['A', 'K'], motor: 1, custom: 1 };
const IN = { hcsr04: ['Echo'], button: 1, switch: 1, tilt: 1, microswitch: 1, pot: ['mid'], tmp36: ['OUT'], ldr: 1, phototransistor: 1, opto: ['C', 'E'] };
const hit = (m, [q, x]) => !!m[q.type] && (m[q.type] === 1 || m[q.type].includes(x));
function wiring(C, b) {
  const id = b.id + '.', src = C.parts.filter(p => T[p.type].src);
  const level = x => (C.same(x, id + 'GND1') || src.some(p => C.same(x, p.id + '.-')) ? 'gnd' : ['5V', '3V3', 'VIN'].some(k => C.same(x, id + k)) || src.some(p => C.same(x, p.id + '.+')) || C.parts.some(p => (p.type === 'buck' && C.same(x, p.id + '.OUT+')) || (p.type === 'v7805' && C.same(x, p.id + '.OUT'))) ? 'vcc' : null), o = {};
  for (const k of T[b.type].board.io) { if (!C.used(id + k)) continue; const net = C.members(id + k), pull = []; let near = net.filter(([q]) => q !== b);
    for (const [q, x] of net) if (q.type === 'resistor') { const y = q.id + '.' + (x === '1' ? '2' : '1'), l = level(y); if (l) pull.push(l); else if (C.used(y)) near = near.concat(C.members(y).filter(([r]) => r !== b && r !== q)); }
    near = near.filter(([q]) => q.type !== 'resistor' && q.type !== 'rail'); if (level(id + k)) near = [];
    const outs = near.filter(m => hit(OUT, m)), ins = near.filter(m => hit(IN, m)), main = outs.concat(ins);
    const across = near.filter(([q]) => BTN.includes(q.type)).flatMap(([q, x]) => T[q.type].terms.filter(y => y !== x && !(q.type === 'microswitch' && x !== 'COM' && y !== 'COM') && C.used(q.id + '.' + y)).map(y => level(q.id + '.' + y)));
    o[k] = { near, outs, ins, main, pull, across, dir: outs.length && !ins.length ? 'out' : ins.length && !outs.length ? 'in' : null, what: [...new Set(main.map(([q, x]) => E.label(q) + (T[q.type].terms.length > 2 && !['pot', 'tmp36', 'microswitch', 'servo'].includes(q.type) ? ' ' + x : '')))].join(', ') }; }
  return o;
}

/* ---------- Comparison ---------- */
const writes = u => !!(u.digitalWrite || u.analogWrite || u.servo || u.tone || u.dacWrite || u.lib.some(l => l.dir === 'out')), reads = u => !!(u.digitalRead || u.analogRead || u.pulseIn || u.touchRead || u.lib.some(l => l.dir === 'in'));
const oldPull = (u, type) => type !== 'esp32' && u.digitalWrite && u.modes.includes('INPUT') && !u.modes.includes('OUTPUT'); // INPUT + digitalWrite HIGH turns on the pull-up
const drives = (u, type) => (writes(u) && !oldPull(u, type)) || u.modes.includes('OUTPUT');
const pulled = (u, type) => u.modes.includes('INPUT_PULLUP') || (oldPull(u, type) && u.vals.includes(1));
function compare(d, boardId, src) {
  const C = new E.Circuit(d), b = C.byId[boardId], type = b.type, B = T[type].board, r = read(src, type), W = wiring(C, b), P = E.pinName, nm = E.label(b), out = [], done = new Set(), id = b.id + '.';
  const add = (sev, k, line, title, what, why, fix, ids) => out.push({ sev, k: 'code|' + k, line, title, what, why, fix, ids: [b.id, ...(ids || [])] });
  if (r.empty) return { read: r, issues: [], rows: [], pins: null, empty: true };
  for (const x of r.bad) x.k === 'bracket' ? add('fail', 'bracket', x.line, _t`The brackets do not match`, _t`The problem shows at ${x.s}.`, _t('Every bracket that opens must also close. The rest of the reading may be wrong until this is fixed.'), _t('Press Ctrl+T in the Arduino IDE. The indentation shows where a bracket is missing.')) : add('fail', x.k, x.line, x.k === 'quote' ? _t('A text is never closed') : _t('A comment is never closed'), '', _t('The rest of the reading may be wrong until this is fixed.'), x.k === 'quote' ? _t('Add the missing quotation mark.') : _t('Add */ where the comment ends.'));
  if (!r.setup || !r.loop) add('fail', 'main', 0, _t`${!r.setup && !r.loop ? 'setup() ' + _t('and') + ' loop()' : !r.setup ? 'setup()' : 'loop()'} missing`, '', _t('Every sketch needs both, even if one is empty.'), _t('Add it, or paste the whole sketch.'));
  if (r.flags.dname) add('fail', 'dname', r.flags.dname.line, _t`${r.flags.dname.name} is not a name the board knows`, '', _t`On ${nm} the digital pins are written as plain numbers.`, _t`Write ${r.flags.dname.name.slice(1)} instead of ${r.flags.dname.name}.`);
  if (r.flags.assign) add('fail', 'assign', r.flags.assign, _t('= is used in an if'), '', _t('One = stores a value. The condition then depends on what was stored, not on a comparison.'), _t('Write == to compare.'));

  const U = Object.values(r.uses), used = k => r.uses[k], line = u => u.line, ids = k => (W[k] ? [...new Set(W[k].main.map(([q]) => q.id))] : []);
  const i2cPins = r.i2c && !r.i2c.own ? [B.sda, B.scl] : []; const ser = type === 'esp32' ? ['G1', 'G3'] : ['D0', 'D1'], maybe = !r.sure;
  // Parts that a library was given pins for: is each terminal where the code says?
  for (const u of U) for (const l of u.lib) { if (!l.role || !u.pin) continue; const [ty, term] = l.role, list = C.parts.filter(p => p.type === ty && C.used(p.id + '.' + term)); if (!list.length || (W[u.pin] && W[u.pin].near.some(([q, x]) => q.type === ty && x === term))) continue;
    const at = Object.keys(W).filter(k => W[k].near.some(([q, x]) => q.type === ty && x === term)); if (!at.length || at.some(k => used(k)?.lib.some(m => m.role && m.role[0] === ty && m.role[1] === term))) continue;
    done.add(u.pin); at.forEach(k => used(k) || done.add(k)); add('fail', 'role' + ty + term, u.line, _t`${term} on ${E.label(list[0])} is on another pin`, _t`The code says ${P(u.pin)}. The wire goes to ${at.map(P).join(', ')}.`, _t('The code and the part then talk past each other.'), _t`Write ${inCode(at[0])} in the code, or move the wire to ${P(u.pin)}.`, [list[0].id]); }
  for (const u of U) if (!u.pin) add('fail', 'none' + u.n, u.line, _t`Pin ${u.n} is not on ${nm}`, _t`The code uses pin ${u.n}.`, type === 'esp32' && u.n >= 6 && u.n <= 11 ? _t('GPIO6 to GPIO11 belong to the memory chip. Using them crashes the board.') : _t('The drawing of the board has no such pin.'), _t('Choose another pin, or check that the right board is on the bench.'));

  // Used in the code but not connected, and the other way around
  const io = u => u.pin && !done.has(u.pin) && !(u.pin === (type === 'esp32' ? 'G2' : 'D13') && drives(u, type) && !reads(u)) && !u.lib.some(l => l.name === 'SPI');
  const nc = U.filter(u => io(u) && !W[u.pin] && (writes(u) || reads(u) || u.modes.length)), lone = Object.keys(W).filter(k => W[k].main.length && !used(k) && !done.has(k) && !i2cPins.includes(k) && !W[k].near.some(([q]) => q.type === 'oled')), dirOf = u => (drives(u, type) ? 'out' : 'in');
  const swap = new Map(); for (const dir of ['out', 'in']) { const a = nc.filter(u => dirOf(u) === dir), z = lone.filter(k => W[k].dir === dir); if (a.length === 1 && z.length === 1) swap.set(a[0].pin, z[0]); }
  for (const u of nc) { const z = swap.get(u.pin); done.add(u.pin); if (z) { done.add(z); add('fail', 'swap' + u.pin, line(u), _t`The code uses ${P(u.pin)}, but ${W[z].what} is on ${P(z)}`, _t`Nothing is connected to ${P(u.pin)}, and the code never uses ${P(z)}.`, '', _t`Write ${inCode(z)} in the code, or move the wire to ${P(u.pin)}.`, ids(z)); } else add('fail', 'nc' + u.pin, line(u), _t`Nothing is connected to ${P(u.pin)}`, _t`The code uses ${P(u.pin)} as ${dirOf(u) === 'out' ? _t('an output') : _t('an input')}.`, dirOf(u) === 'in' && !pulled(u, type) ? _t('An input with nothing connected gives random values.') : '', _t('Connect the part, or remove the pin from the code.')); }
  for (const k of lone) if (![...swap.values()].includes(k)) { done.add(k); add(maybe ? 'tip' : 'fail', 'lone' + k, 0, maybe ? _t`The code may not use ${P(k)}` : _t`The code never uses ${P(k)}`, _t`${W[k].what} is connected there.`, maybe ? _t('Parts of the code could not be read, so it may be used there.') : W[k].dir === 'out' ? _t('The part gets no signal.') : '', maybe ? _t('Check it yourself.') : _t('Add it to the code, or remove the wire.'), ids(k)); }

  for (const u of U) { const k = u.pin; if (!k) continue; const w = W[k], n = P(k), out_ = drives(u, type), sees = u.digitalRead || u.pulseIn;
    if ((B.noOut || []).includes(k) && out_) { add('fail', 'noout' + k, line(u), _t`${n} can only be an input`, _t('The code uses it as an output.'), _t`On ${nm} that pin has no output stage.`, _t('Move to another pin.'), ids(k)); continue; }
    if ((B.noOut || []).includes(k) && u.modes.includes('INPUT_PULLUP')) add('fail', 'nopull' + k, line(u), _t`${n} has no built-in pull-up`, _t('The code asks for INPUT_PULLUP.'), _t('The input floats and gives random values.'), _t('Move to another pin, or add a 10 kΩ resistor to plus.'), ids(k));
    if (type === 'nano' && ['A6', 'A7'].includes(k) && sees) add('fail', 'digi' + k, sees, _t`${n} cannot be read with digitalRead`, '', _t('On the Nano, A6 and A7 only work with analogRead.'), _t('Use analogRead, or move to another pin.'), ids(k));
    if (u.digitalWrite && !u.modes.some(m => m !== 'INPUT' || oldPull(u, type)) && !u.modes.includes('?') && !u.analogWrite && !(u.lib.length && !u.modes.length)) { const q = r.unread.some(x => x.kind === 'pinMode'); add(q ? 'tip' : 'fail', 'mode' + k, u.digitalWrite, q ? _t`pinMode may be missing for ${n}` : _t`pinMode is missing for ${n}`, _t('The code writes to the pin without making it an output.'), _t('Every pin starts as an input. An LED then glows faintly at best, and a driver gets no proper signal.'), _t`Add pinMode(${inCode(k)}, OUTPUT); in setup().`, ids(k)); }
    if (type === 'esp32' && u.digitalRead && !u.modes.length && !u.many) add('fail', 'mode' + k, u.digitalRead, _t`pinMode is missing for ${n}`, _t('The code reads the pin without making it an input.'), _t('On the ESP32 the input is off until pinMode turns it on.'), _t`Add pinMode(${inCode(k)}, INPUT); in setup().`, ids(k));
    if (u.analogWrite && !B.pwm.includes(k) && !(B.noOut || []).includes(k)) add('fail', 'pwm' + k, u.analogWrite, _t`${n} cannot do PWM`, _t`analogWrite on ${n} only gives on or off.`, _t`PWM is available on ${B.pwm.slice(0, 8).map(P).join(', ')}${B.pwm.length > 8 ? _t(' and others') : ''}.`, _t('Move the wire to a PWM pin.'), ids(k));
    if (u.analogWrite && ['uno', 'nano'].includes(type)) { if (r.servo && ['D9', 'D10'].includes(k)) add('fail', 'timer' + k, u.analogWrite, _t`analogWrite does not work on ${n} together with Servo`, '', _t('The Servo library uses the same timer as PWM on D9 and D10.'), _t('Move the wire to D3, D5, D6 or D11.'), ids(k)); if (r.tone && ['D3', 'D11'].includes(k)) add('fail', 'tone' + k, u.analogWrite, _t`tone() disturbs PWM on ${n}`, '', _t('tone() uses the same timer as PWM on D3 and D11.'), _t('Move the wire to D5, D6, D9 or D10.'), ids(k)); }
    if (u.analogRead && !B.ana.includes(k)) add('fail', 'ana' + k, u.analogRead, _t`${n} cannot read analog values`, _t('The code uses analogRead on it.'), '', _t`Move to ${B.ana.slice(0, 3).map(P).join(', ')} or similar.`, ids(k));
    if (u.analogRead && r.wifi && (B.adc2 || []).includes(k)) add('fail', 'adc2' + k, u.analogRead, _t`${n} cannot be read while the radio is on`, _t`The code uses ${r.wifi.name}.`, _t('WiFi uses the same analog converter as this pin.'), _t('Move to GPIO32 to GPIO39.'), ids(k));
    if (!w || done.has(k)) continue; const btn = w.near.filter(([q]) => BTN.includes(q.type)), sensor = w.ins.find(([q]) => ['pot', 'tmp36'].includes(q.type)), echo = w.ins.find(([q]) => q.type === 'hcsr04'), servo = w.outs.find(([q]) => q.type === 'servo');
    if (r.serial && ser.includes(k) && w.main.length) add('fail', 'ser' + k, r.serial, _t`${n} is also used by USB`, _t`Serial is turned on, and ${w.what} is on the same pin.`, _t('The text that is sent disturbs the part, and uploading may fail.'), _t('Move the part to another pin.'), ids(k));
    if (w.dir === 'out' && reads(u) && !out_) add('fail', 'dir' + k, line(u), _t`The code only reads ${n}`, _t`${w.what} is there and needs a signal from the board.`, '', _t('Check that the right pin is used, and make it an output.'), ids(k));
    if (echo && out_) add('burn', 'echo' + k, line(u), _t`The code makes ${n} an output, but Echo is there`, _t('Echo is also an output.'), _t('Two outputs that want different things become a short circuit.'), _t`Set ${n} to INPUT. Check that Trig and Echo are not swapped.`, ids(k));
    else if (sensor && out_) add('risk', 'dir' + k, line(u), _t`The code makes ${n} an output, but ${w.what} is there`, '', _t('The pin and the sensor then work against each other, and too much current can flow.'), _t`Use analogRead on ${n}, without OUTPUT.`, ids(k));
    else if (btn.length && out_ && w.dir === 'in' && w.across.some(Boolean)) { const hot = (u.vals || [0, 1]).includes(w.across.includes('gnd') ? 1 : 0); if (hot || !u.digitalWrite) add('burn', 'btn' + k, line(u), _t`The code makes ${n} an output, but ${w.what} is there`, '', _t('When the button is pressed, the pin is shorted straight to GND or plus.'), _t`Use pinMode(${inCode(k)}, INPUT_PULLUP);`, ids(k)); }
    else if (btn.length && w.dir === 'in' && u.digitalRead && !out_ && !u.modes.includes('?')) { const up = pulled(u, type), down = u.modes.includes('INPUT_PULLDOWN'), g = w.across.includes('gnd'), v = w.across.includes('vcc');
      if (up && v && !g && !w.pull.includes('gnd')) add('fail', 'level' + k, u.digitalRead, _t`${w.what} is never seen on ${n}`, _t('The button goes to plus, and INPUT_PULLUP also pulls the pin to plus.'), _t('The pin is HIGH whether the button is pressed or not.'), _t('Move the other side of the button to GND.'), ids(k));
      else if (!up && !down && !w.pull.length && (g || v)) add('fail', 'float' + k, u.digitalRead, _t`${n} floats when ${w.what} is released`, _t('The code uses INPUT without a pull-up.'), _t('The pin then gives random values.'), g ? _t`Use pinMode(${inCode(k)}, INPUT_PULLUP); and remember that pressed is LOW.` : _t('Move the other side of the button to GND and use INPUT_PULLUP.'), ids(k)); }
    if (sensor && u.digitalRead && !u.analogRead && !out_) add('fail', 'sens' + k, u.digitalRead, _t`${w.what} is read with digitalRead`, _t`It is on ${n}.`, _t('The pin only sees HIGH or LOW.'), _t`Use analogRead(${inCode(k)}).`, ids(k));
    if (servo && out_ && !u.servo) add('fail', 'servo' + k, line(u), _t`${w.what} gets no servo signal`, _t`The code controls ${n} without the Servo library.`, _t('A servo needs short pulses from the Servo library.'), _t`Use Servo and attach(${inCode(k)}).`, ids(k)); }
  for (const p of C.parts) if (p.type === 'oled' && C.used(p.id + '.SDA') && C.members(p.id + '.SDA').some(([q]) => q === b) && !r.i2c) add(maybe ? 'tip' : 'fail', 'oled' + p.id, 0, _t`The code never talks to ${E.label(p)}`, '', _t('The display stays black.'), _t('Use a library for SSD1306 displays, such as Adafruit SSD1306.'), [p.id]);

  const rank = i => -E.RANK[i.sev] * 1e6 + (i.line || 1e5); out.sort((x, y) => rank(x) - rank(y));
  // One row per pin, so that the reading can be checked by eye
  const key = k => T[type].board.io.indexOf(k), rows = [...new Set([...U.map(u => u.pin).filter(Boolean), ...Object.keys(W).filter(k => W[k].main.length)])].sort((x, y) => key(x) - key(y)).map(k => { const u = used(k), how = u ? [...u.modes.filter(m => m !== '?'), ...['digitalWrite', 'analogWrite', 'digitalRead', 'analogRead', 'pulseIn', 'tone', 'dacWrite', 'touchRead'].filter(x => u[x]), ...(u.servo ? ['Servo'] : []), ...new Set(u.lib.map(l => l.name))].join(', ') : i2cPins.includes(k) ? 'I2C' : ''; return { pin: k, name: P(k), how, what: W[k] ? W[k].what || _t('connected') : '' }; });
  return { read: r, issues: out, rows, pins: pinModes(b, r, C, type) };
}

/* The pin settings on the bench that match the code, so that the electrical check tests what the code does */
function pinModes(b, r, C, type) {
  const B = T[type].board, now = b.pins || {}, o = {}, diff = [];
  for (const k of B.io) { if (!C.used(b.id + '.' + k)) continue; const u = r.uses[k], was = E.mode(b, k), m = was.m; let q;
    if (!u) continue; // left as it is: a wrong pin in the code must not make a dangerous circuit look safe
    if (u.modes.includes('?') && !writes(u) && !reads(u)) continue;
    else if (u.servo) q = m === 'servo' ? was : { m: 'servo', v: 90 };
    else if (u.analogWrite) q = m === 'pwm' ? was : { m: 'pwm', v: u.duty == null ? 50 : Math.max(0, Math.min(100, Math.round(u.duty / 2.55))) };
    else if (u.tone) q = 'tone';
    else if (drives(u, type)) { const v = u.vals || [], act = ['high', 'low', 'blink', ...(v.includes(1) ? [] : ['sink'])]; q = act.includes(m) ? was : v.includes(1) || u.lib.length ? 'high' : 'low'; if (v.length === 1 && !u.lib.length && m !== 'sink') q = v[0] ? 'high' : m === 'low' ? was : 'low'; }
    else q = pulled(u, type) ? 'pullup' : 'in';
    const nm = typeof q === 'string' ? q : q.m; if (nm !== m) diff.push(k); o[k] = nm === m ? now[k] ?? q : q; }
  return { set: o, diff };
}

/* ---------- Starter code ---------- */
function starter(d, boardId) {
  const C = new E.Circuit(d), b = C.byId[boardId], type = b.type, B = T[type].board, W = wiring(C, b), esp = type === 'esp32', id = b.id + '.', full = esp ? 4095 : 1023, taken = new Set();
  const up = s => { let q = String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, ''); if (!q || /^\d/.test(q)) q = 'PART' + (q ? '_' + q : ''); return q.slice(0, 32); }, uniq = q => { let n = q, i = 2; while (taken.has(n)) n = q + '_' + i++; taken.add(n); return n; };
  const pins = B.io.filter(k => C.used(id + k)), name = {}, consts = [], inc = [], glob = [], setup = [], loop = [], print = [], fn = [], done = new Set(), M = k => E.mode(b, k), I2C = k => W[k] && W[k].near.some(([q]) => q.type === 'oled');
  const say = s => s.replace(/[\r\n]+|\*\//g, ' ').replace(/\\+$/g, '');
  for (const k of pins) { if (I2C(k) || (!W[k].main.length && !b.pins?.[k])) continue; const m = W[k].main[0], q = m && m[0], multi = q && T[q.type].terms.length > 2 && !['pot', 'tmp36', 'servo', 'microswitch', 'fet', 'npn', 'relay', 'neo'].includes(q.type); name[k] = uniq((q ? up(E.label(q)) + (multi ? '_' + up(m[1]) : '') : up(E.pinName(k))) + '_PIN'); consts.push(`const int ${name[k]} = ${inCode(k)};${m ? '  // ' + say(E.label(q) + (multi ? ' ' + m[1] : '')) : ''}`); }
  const has = k => name[k] !== undefined && !done.has(k), text = k => name[k].replace(/_PIN$/, '');
  const find = (p, term) => pins.find(k => name[k] && W[k].near.some(([q, x]) => q === p && x === term));
  for (const p of C.parts) {
    if (p.type === 'lcd') { const a = LCD6.map(x => find(p, x)); if (a.some(x => !x)) continue; const o = uniq('lcd'); if (!inc.includes('#include <LiquidCrystal.h>')) inc.push('#include <LiquidCrystal.h>'); glob.push(`LiquidCrystal ${o}(${a.map(k => name[k]).join(', ')});`); setup.push(`${o}.begin(16, 2);`, `${o}.print("Hello");`); a.forEach(k => done.add(k)); }
    if (p.type === 'hcsr04') { const a = find(p, 'Trig'), e = find(p, 'Echo'); if (!a || !e) continue; if (!fn.length) fn.push(`// ${_t('Distance in cm, or 0 if nothing answers')}`, 'float readDistance(int trigPin, int echoPin) {', '  digitalWrite(trigPin, LOW);', '  delayMicroseconds(2);', '  digitalWrite(trigPin, HIGH);', '  delayMicroseconds(10);', '  digitalWrite(trigPin, LOW);', '  return pulseIn(echoPin, HIGH, 30000) / 58.0;', '}', ''); setup.push(`pinMode(${name[a]}, OUTPUT);`, `pinMode(${name[e]}, INPUT);`); print.push([text(e) + ' cm', `readDistance(${name[a]}, ${name[e]})`]); done.add(a); done.add(e); }
    if (p.type === 'oled' && C.members(p.id + '.SDA').some(([q]) => q === b)) { if (!inc.includes('#include <Wire.h>')) { inc.push('#include <Wire.h>'); setup.push('Wire.begin();', `// ${_t('To draw on the display, install the library Adafruit SSD1306')}`, 'Wire.beginTransmission(0x3C);', 'Serial.println(Wire.endTransmission() == 0 ? "Display found" : "No display at 0x3C");'); } }
  }
  const rules = (b.rules || []).filter(r => has(r.if) && has(r.then)), servoOf = {}, isAna = k => B.ana.includes(k) && W[k].ins.some(([q]) => ANALOG.includes(q.type));
  const pct = v => Math.max(0, Math.min(100, Number.isFinite(+v) ? +v : 50)), setTo = (k, act, v) => { const m = typeof act === 'string' ? { m: act } : act; return servoOf[k] ? `${servoOf[k]}.write(${Math.round(Math.max(0, Math.min(180, +(m.v ?? 90) || 0)))});` : m.m === 'pwm' ? `analogWrite(${name[k]}, ${Math.round(pct(m.v) * 2.55)});` : m.m === 'tone' ? `tone(${name[k]}, 440);` : m.m === 'blink' ? `digitalWrite(${name[k]}, millis() / 500 % 2);` : `digitalWrite(${name[k]}, ${m.m === 'high' ? 'HIGH' : 'LOW'});`; };
  for (const k of pins) { if (!has(k)) continue; const m = M(k), n = name[k], neo = W[k].near.some(([q]) => q.type === 'neo'), from = m.from && has(m.from) && B.ana.includes(m.from) ? m.from : null, mine = rules.some(r => r.then === k);
    if (!E.isOut(m.m)) { const a = isAna(k), t = W[k].near.find(([q]) => q.type === 'tmp36'); if (!a) setup.push(`pinMode(${n}, ${m.m === 'pullup' ? 'INPUT_PULLUP' : 'INPUT'});`); if (mine) continue; print.push(t && a ? [text(k) + ' C', esp ? `(analogReadMilliVolts(${n}) - 500) / 10.0` : `(analogRead(${n}) * 5.0 / 1023 - 0.5) * 100`] : [text(k), `${a ? 'analogRead' : 'digitalRead'}(${n})`]); continue; }
    if (m.m === 'servo') { const h = esp ? '#include <ESP32Servo.h>' : '#include <Servo.h>'; if (!inc.includes(h)) inc.push(h + (esp ? `  // ${_t('install the library ESP32Servo')}` : '')); servoOf[k] = uniq(text(k).toLowerCase().replace(/_signal$/, '')); glob.push(`Servo ${servoOf[k]};`); setup.push(`${servoOf[k]}.attach(${n});`); }
    else setup.push(`pinMode(${n}, OUTPUT);`);
    if (neo) { setup.push(`// ${_t('To light the strip, install the library Adafruit NeoPixel')}`); continue; }
    if (from) loop.push(m.m === 'servo' ? `${servoOf[k]}.write(map(analogRead(${name[from]}), 0, ${full}, 0, 180));` : `analogWrite(${n}, map(analogRead(${name[from]}), 0, ${full}, 0, 255));`);
    else if (m.m === 'blink' && !mine) loop.push(setTo(k, m)); else setup.push(setTo(k, m)); }
  const cond = r => (r.op === 'low' || r.op === 'high' ? `digitalRead(${name[r.if]}) == ${r.op === 'low' ? 'LOW' : 'HIGH'}` : !B.ana.includes(r.if) ? `digitalRead(${name[r.if]}) == ${r.op === '<' ? 'LOW' : 'HIGH'}` : `analogRead(${name[r.if]}) ${r.op === '<' ? '<' : '>'} ${Math.round(pct(r.val) / 100 * full)}`);
  for (const k of [...new Set(rules.map(r => r.then))]) { const l = rules.filter(r => r.then === k), rest = M(k); if (!E.isOut(rest.m)) setup.push(`pinMode(${name[k]}, OUTPUT);`); l.forEach((r, i) => loop.push(`${i ? '} else ' : ''}if (${cond(r)}) {`, '  ' + setTo(k, r.act))); loop.push('} else {', '  ' + setTo(k, E.isOut(rest.m) ? rest : 'low'), '}'); }
  if (print.length) { loop.push(...(loop.length ? [''] : []), `// ${_t('Shows the inputs in the Serial Monitor twice a second')}`, 'static unsigned long last = 0;', 'if (millis() - last >= 500) {', '  last = millis();', ...print.flatMap(([a, x]) => [`  Serial.print("${a}: ");`, `  Serial.println(${x});`]), '}'); }
  if (setup.some(s => s.includes('Serial.')) || print.length) setup.unshift('Serial.begin(9600);');
  const ind = l => l.map(s => (s ? '  ' + s : '')).join('\n');
  return [`// ${say(_t`Starter code for ${E.label(b)}, written by Circuit Bench`)}`, `// ${_t('The pins start the same way as on the bench. Press Verify in the Arduino IDE before you upload.')}`, '', ...inc, ...(inc.length ? [''] : []), ...consts, ...(consts.length ? [''] : []), ...glob, ...(glob.length ? [''] : []), ...fn, 'void setup() {', ...(setup.length ? [ind(setup)] : []), '}', '', 'void loop() {', ...(loop.length ? [ind(loop)] : []), '}', ''].join('\n');
}

root.Code = { read, compare, starter };
if (node) module.exports = root.Code;
})(typeof globalThis !== 'undefined' ? globalThis : this);
