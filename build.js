/* The build list: what the circuit needs, what you already own, and every wire in a sensible order. No DOM. */
(function (root) {
'use strict';
const I18n = root.I18n || require('./i18n.js'), { t: _t } = I18n, E = root.Engine || require('./engine.js'), { T } = E;
const spec = p => { const t = p.type; return t === 'resistor' ? E.fR(+p.R) + ', ' + E.fW(+p.W) : t === 'pot' ? E.fR(+p.R) : t === 'fuse' ? E.fA(+p.A) : t === 'adapter' || t === 'supply' ? E.fV(+p.V) + ', ' + E.fA(+p.A) : t === 'buck' ? _t`set to ${E.fV(+p.V)}` : t === 'led' ? _t(p.color) : t === 'neo' ? _t`${p.n} LEDs` : t === 'relay' ? _t`triggers on ${p.trig}` : t === 'custom' ? E.fV(+p.V) + ', ' + E.fA(+p.A) : p.kind ? _t(p.kind) : ''; };
// have: { type: count, values: [ohms], irlz44n }. sure is false when "My parts" cannot tell which value or type you own
function parts(d, have = {}) {
  const m = new Map(), left = {}; for (const p of E.norm(d).parts) { const name = p.type === 'custom' ? _t(p.title) : _t(T[p.type].name), k = p.type + '|' + name + '|' + spec(p), r = m.get(k) || { type: p.type, name, spec: spec(p), need: 0, R: +p.R, kind: p.kind }; r.need++; m.set(k, r); }
  return [...m.values()].map(r => {
    const n = left[r.type] ??= +have[r.type] || 0; let own = Math.min(n, r.need), sure = !r.spec || !own;
    if (r.type === 'resistor') { const known = (have.values || []).some(x => Math.abs(x - r.R) < 0.01 * r.R); if ((have.values || []).length) { if (!known) own = 0; sure = true; } else sure = !own; if (known && !own && !n) { own = r.need; sure = false; } }
    if (r.type === 'fet' && r.kind === 'IRLZ44N' && have.irlz44n) { own = Math.max(own, 1); sure = true; }
    left[r.type] = Math.max(0, n - own); return { ...r, own, missing: r.need - own, sure };
  });
}
// Ground first and plus last, so nothing is live before the rest is in place
function wires(d) {
  const by = Object.fromEntries(E.norm(d).parts.map(p => [p.id, p])), end = s => { const i = s.indexOf('.'), p = by[s.slice(0, i)], k = s.slice(i + 1); return E.label(p) + ' ' + (T[p.type].board ? E.pinName(k).replace(/^GND\d$/, 'GND') : p.type === 'rail' ? (k[0] === 'p' ? '+' : '−') : k); };
  const C = new E.Circuit(d), pts = f => C.parts.flatMap(p => f(p).map(k => p.id + '.' + k)).filter(t => C.used(t)), minus = pts(p => (T[p.type].board ? [...T[p.type].board.gnds, 'J-'] : T[p.type].src ? ['-'] : [])), plus = pts(p => (T[p.type].board ? ['5V', '3V3', 'VIN', 'J+'] : T[p.type].src ? ['+'] : [])), rank = w => (minus.some(t => C.same(t, w.a)) ? 0 : plus.some(t => C.same(t, w.a)) ? 2 : 1);
  return d.wires.map(w => ({ id: w.id, from: end(w.a), to: end(w.b), color: w.color, kind: w.kind || 'Dupont (AWG28)', rank: rank(w) })).sort((a, b) => a.rank - b.rank);
}
function cable(d) { const n = {}; for (const w of d.wires) n[w.kind || 'Dupont (AWG28)'] = (n[w.kind || 'Dupont (AWG28)'] || 0) + 1; return Object.entries(n); }
const status = r => (r.missing ? (r.own ? _t`You have ${r.own}, ${r.missing} missing` : _t('Missing')) : r.sure ? _t('You have it') : _t('You have one, check the type'));
function text(d, have, name) {
  const inv = Object.keys(have || {}).length > 0; return [name || _t('Build list'), '', _t('Parts'), ...parts(d, have).map(r => `- ${r.need} × ${r.name}${r.spec ? ' (' + r.spec + ')' : ''}${inv ? ': ' + status(r) : ''}`), ...cable(d).map(([k, n]) => `- ${n} × ${_t('Wire')} (${_t(k)})`), '', _t('Wires, ground first and plus last'), ...wires(d).map((w, i) => `${i + 1}. ${w.from} → ${w.to} (${_t(w.kind)})`)].join('\n');
}
root.Build = { parts, wires, cable, status, text };
if (typeof module !== 'undefined') module.exports = root.Build;
})(typeof globalThis !== 'undefined' ? globalThis : this);
