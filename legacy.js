/* Circuits saved before the code was translated used Swedish names for parts, properties and pins. upgrade() converts them. */
(function (root) {
'use strict';
const TYPE = { batteri: 'battery', sakring: 'fuse', motstand: 'resistor', kond: 'capacitor', diod: 'diode', skena: 'rail', knapp: 'button', brytare: 'switch', mikro: 'microswitch', foto: 'phototransistor', rela: 'relay', egen: 'custom', labb: 'supply' };
const PROP = { farg: 'color', namn: 'title', ljus: 'light', spole: 'coil', Atopp: 'Apeak', typ: 'kind' };
const VALUE = { 'röd': 'red', 'gul': 'yellow', 'grön': 'green', 'blå': 'blue', 'vit': 'white', '9V-block': '9V block', '3×AA (4,5 V)': '3×AA (4.5 V)', 'Li-jon 18650 (3,7 V)': 'Li-ion 18650 (3.7 V)', '2S LiPo (7,4 V)': '2S LiPo (7.4 V)', '100 nF keramisk': '100 nF ceramic', '1000 µF 6,3 V': '1000 µF 6.3 V', 'TT-växelmotor (3–6 V)': 'TT gear motor (3–6 V)', 'DC-motor 6/9 V': 'DC motor 6/9 V', 'N20-växelmotor 6 V': 'N20 gear motor 6 V', '12 V-motor (775-typ)': '12 V motor (775 type)', 'Kopplingsdäck': 'Breadboard', 'Lödd / skruvplint': 'Soldered / screw terminal', '0,5 mm²': '0.5 mm²', '1,5 mm²': '1.5 mm²' };
const own = (o, k) => (typeof k === 'string' && Object.hasOwn(o, k) ? o[k] : undefined);
function upgrade(d) {
  if (!d || !Array.isArray(d.parts) || !Array.isArray(d.wires)) return d;
  const type = {}, pin = t => { const [id, x] = String(t).split(/\.(.*)/s); return type[id] === 'pot' && x === 'mitt' ? id + '.mid' : type[id] === 'tmp36' && x === 'UT' ? id + '.OUT' : t; };
  const parts = d.parts.map(p => {
    if (!p || typeof p !== 'object') return p; const q = {};
    for (const k in p) { const n = own(PROP, k) || k; q[n] = n === 'kind' || n === 'color' ? own(VALUE, p[k]) ?? p[k] : p[k]; }
    q.type = own(TYPE, p.type) || p.type; type[q.id] = q.type;
    if (q.pins && typeof q.pins === 'object') q.pins = Object.fromEntries(Object.entries(q.pins).map(([k, m]) => { if (!m || !m.fran) return [k, m]; const { fran, ...rest } = m; return [k, { ...rest, from: fran }]; }));
    return q;
  });
  const wires = d.wires.map(w => { if (!w || typeof w !== 'object') return w; const { typ, ...r } = w; if (typ !== undefined) r.kind = own(VALUE, typ) ?? typ; r.a = pin(r.a); r.b = pin(r.b); return r; });
  return { ...d, parts, wires };
}
root.Legacy = { upgrade };
if (typeof module !== 'undefined') module.exports = root.Legacy;
})(typeof globalThis !== 'undefined' ? globalThis : this);
