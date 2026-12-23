/* Measured values from real circuits, compared with what the bench calculates. Instructions: MEASURE.md.
   Fill in measured, in volts or amps. null means not measured yet. */
(function (root) {
'use strict';
const { mk } = root.Examples || require('./examples.js');
const uno = pins => ['uno', 'U', 0, 0, 0, { usb: true, pins }];
const M = [
  { name: 'LED on a pin', pins: { U: { D9: 1 } }, doc: mk([uno({ D9: 'high' }), ['resistor', 'R', 0, 0, 0, { R: 220 }], ['led', 'L', 0, 0, 0, { color: 'red' }]], ['U.D9>R.1', 'R.2>L.A', 'L.K>U.GND1']),
    points: [{ what: 'Across the resistor', unit: 'V', get: C => C.v('R.1', 'R.2'), tol: 0.15, measured: null }, { what: 'Across the LED', unit: 'V', get: C => C.v('L.A', 'L.K'), tol: 0.1, measured: null }] },
  { name: 'Loaded pin', pins: { U: { D9: 1 } }, doc: mk([uno({ D9: 'high' }), ['resistor', 'R', 0, 0, 0, { R: 330 }]], ['U.D9>R.1', 'R.2>U.GND1']),
    points: [{ what: 'From D9 to GND', unit: 'V', get: C => C.v('U.D9', 'U.GND1'), tol: 0.1, measured: null }] },
  { name: 'Built-in pull-up', pins: { U: { D2: 'pu' } }, doc: mk([uno({ D2: 'pullup' }), ['resistor', 'R', 0, 0, 0, { R: 10000 }]], ['U.D2>R.1', 'R.2>U.GND1']),
    points: [{ what: 'Across the 10 kΩ resistor', unit: 'V', get: C => C.v('R.1', 'R.2'), tol: 0.45, measured: null }] },
  { name: 'Battery under load', doc: mk([['battery', 'B', 0, 0, 0, { kind: '4×AA (6 V)' }], ['resistor', 'R', 0, 0, 0, { R: 220, W: 0.25 }]], ['B.+>R.1', 'R.2>B.-']),
    points: [{ what: 'Across the battery', unit: 'V', get: C => C.v('B.+', 'B.-'), tol: 0.08, measured: null }] },
  { name: 'Motor with a MOSFET', pins: { U: { D9: 1 } }, doc: mk([uno({ D9: 'high' }), ['fet', 'Q', 0, 0, 0, { kind: 'IRLZ44N' }], ['resistor', 'R', 0, 0, 0, { R: 10000 }], ['motor', 'M', 0, 0, 0, {}], ['diode', 'D', 0, 0, 0, { kind: '1N5819' }], ['adapter', 'B', 0, 0, 0, { V: 5, A: 3 }]], ['U.D9>Q.G', 'Q.G>R.1', 'R.2>Q.S', 'Q.D>M.-', 'M.+>B.+', 'Q.S>B.-', 'B.->U.GND1', 'D.K>M.+', 'D.A>M.-']),
    points: [{ what: 'Across the running motor', unit: 'V', get: C => C.v('M.+', 'M.-'), tol: 0.1, measured: null }, { what: 'Current through the running motor', unit: 'A', get: C => C.o.M.e.I[0], tol: 0.5, measured: null }] }
];
function solve(m, E) { const C = new E.Circuit(m.doc); C.solve({ pins: m.pins || {}, c: {}, usb: {} }); return C; }
root.Measurements = { M, solve };
if (typeof module !== 'undefined') module.exports = root.Measurements;
})(typeof globalThis !== 'undefined' ? globalThis : this);
