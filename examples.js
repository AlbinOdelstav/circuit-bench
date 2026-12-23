/* Ready-made circuits. P = [type, id, x, y, rotation, properties], W = "part.pin>part.pin" (+ "|wire kind") */
(function (root) {
'use strict';
const COL = ['#f2b705', '#2f9e6e', '#e8702a', '#8a5bd6', '#1f8fd6', '#d6539b', '#7a7f87', '#f7f7f2'];
function mk(P, W) {
  let k = 0; const parts = P.map(([type, id, x, y, rot, props]) => ({ type, id, x, y, rot: rot || 0, ...props }));
  const wires = W.map((s, i) => { const [r, kind] = s.split('|'), [a, b] = r.split('>'); const g = /\.(GND\d?|-|m\d|VSS|IN-|OUT-|J-)$/, p = /\.(\+|5V|VCC|VIN|p\d|VDD|12V|IN\+|OUT\+|J\+|3V3)$/; return { id: 'w' + i, a, b, color: g.test(a) || g.test(b) ? '#22262b' : p.test(a) || p.test(b) ? '#e0322b' : COL[k++ % COL.length], ...(kind ? { kind } : {}) }; });
  return { parts, wires };
}
const EX = [
  { id: 'button', name: 'Button lights an LED', note: 'Correctly wired. Switch on and press the button.', make: () => mk([
    ['uno', 'U1', 60, 220, 0, { usb: true, pins: { D9: 'low', D2: 'pullup' }, rules: [{ if: 'D2', op: 'low', then: 'D9', act: 'high' }] }], ['resistor', 'R1', 200, 110, 0, { R: 220 }], ['led', 'L1', 380, 70, 0, { color: 'red' }], ['button', 'K1', 480, 260, 0, {}]],
    ['U1.D9>R1.1', 'R1.2>L1.A', 'L1.K>U1.GND3', 'U1.D2>K1.1', 'K1.2>U1.GND2']) },
  { id: 'motormosfet', name: 'Motor with a MOSFET', note: 'This is how to drive a motor safely.', make: () => mk([
    ['uno', 'U1', 40, 260, 0, { usb: true, pins: { D9: { m: 'pwm', v: 70 } } }], ['resistor', 'R1', 150, 130, 0, { R: 220 }], ['resistor', 'R2', 310, 200, 0, { R: 10000 }], ['fet', 'Q1', 340, 60, 0, { kind: 'IRLZ44N' }], ['motor', 'M1', 520, 40, 0, {}], ['diode', 'D1', 540, 180, 0, { kind: '1N5819' }], ['adapter', 'B1', -100, 20, 0, { V: 5, A: 3 }]],
    ['U1.D9>R1.1', 'R1.2>Q1.G', 'Q1.G>R2.1', 'R2.2>Q1.S', 'Q1.D>M1.-|0.5 mm²', 'M1.+>B1.+|0.5 mm²', 'D1.K>M1.+', 'D1.A>M1.-', 'Q1.S>B1.-|0.5 mm²', 'B1.->U1.GND3']) },
  { id: 'l298n', name: 'Robot car with L298N', note: 'Two TT motors and 6×AA.', make: () => mk([
    ['uno', 'U1', 40, 300, 0, { usb: false, pins: { D9: { m: 'pwm', v: 70 }, D8: 'low', D6: { m: 'pwm', v: 70 }, D7: 'low' } }], ['l298n', 'H1', 300, 70, 0, {}], ['motor', 'M1', 40, 70, 180, {}], ['motor', 'M2', 580, 70, 0, {}], ['battery', 'B1', -190, 190, 0, { kind: '6×AA (9 V)' }], ['switch', 'S1', 90, 190, 0, { on: true }]],
    ['B1.+>S1.1|0.5 mm²', 'S1.2>H1.12V|0.5 mm²', 'B1.->H1.GND|0.5 mm²', 'S1.2>U1.VIN', 'H1.GND>U1.GND2', 'U1.D9>H1.IN1', 'U1.D8>H1.IN2', 'U1.D6>H1.IN3', 'U1.D7>H1.IN4', 'H1.OUT1>M1.-|0.5 mm²', 'H1.OUT2>M1.+|0.5 mm²', 'H1.OUT4>M2.+|0.5 mm²', 'H1.OUT3>M2.-|0.5 mm²']) },
  { id: 'servo', name: 'Servo with its own power', note: 'Turn the potentiometer and the servo follows.', make: () => mk([
    ['uno', 'U1', 40, 220, 0, { usb: true, pins: { D9: { m: 'servo', v: 90, from: 'A0' }, A0: 'in' } }], ['servo', 'V1', 260, 40, 0, {}], ['adapter', 'B1', -40, 60, 0, { V: 5, A: 3 }], ['pot', 'P1', 500, 340, 0, {}]],
    ['U1.D9>V1.Signal', 'B1.+>V1.5V', 'B1.->V1.GND', 'B1.->U1.GND3', 'P1.1>U1.GND2', 'P1.mid>U1.A0', 'P1.2>U1.5V']) },
  { id: 'vending', name: 'Treat vending machine', note: '12 motors, 12 buttons and a Mega, from a real build. The motors use the measured 2.9 Ω.', make: vending },
  { id: 'f-led', bad: 1, name: 'LED without a resistor', note: 'The most common mistake.', make: () => mk([
    ['uno', 'U1', 60, 220, 0, { usb: true, pins: { D9: 'high' } }], ['led', 'L1', 260, 70, 0, { color: 'red' }]], ['U1.D9>L1.A', 'L1.K>U1.GND3']) },
  { id: 'f-motor', bad: 1, name: 'Motor directly on a pin', note: 'The pin is too weak.', make: () => mk([
    ['uno', 'U1', 60, 240, 0, { usb: true, pins: { D9: 'high' } }], ['motor', 'M1', 250, 60, 0, {}]], ['U1.D9>M1.+', 'M1.->U1.GND3']) },
  { id: 'f-short', bad: 1, name: 'Button that shorts the battery', note: 'Everything looks fine until someone presses it.', make: () => mk([
    ['battery', 'B1', 80, 120, 0, { kind: '6×AA (9 V)' }], ['resistor', 'R1', 330, 80, 0, { R: 560 }], ['led', 'L1', 520, 60, 0, { color: 'green' }], ['button', 'K1', 360, 220, 0, {}]], ['B1.+>R1.1', 'R1.2>L1.A', 'L1.K>B1.-', 'B1.+>K1.1', 'K1.2>B1.-']) },
  { id: 'f-ground', bad: 1, name: 'Servo without common ground', note: 'Everything has power but the servo does not move.', make: () => mk([
    ['uno', 'U1', 40, 220, 0, { usb: true, pins: { D9: { m: 'servo', v: 90 } } }], ['servo', 'V1', 260, 40, 0, {}], ['adapter', 'B1', -40, 60, 0, { V: 5, A: 3 }]], ['U1.D9>V1.Signal', 'B1.+>V1.5V', 'B1.->V1.GND']) },
  { id: 'f-esp', bad: 1, name: '5 V sensor on an ESP32', note: 'Echo sends 5 V into a 3.3 V pin.', make: () => mk([
    ['esp32', 'U1', 80, 240, 0, { usb: true, pins: { G18: 'high', G19: 'in' } }], ['hcsr04', 'S1', 180, 50, 0, {}]], ['U1.5V>S1.VCC', 'U1.G18>S1.Trig', 'U1.G19>S1.Echo', 'S1.GND>U1.GND1']) },
  { id: 'f-irf', bad: 1, name: 'Wrong MOSFET', note: 'The IRF520 does not open fully at 5 V.', make: () => mk([
    ['uno', 'U1', 40, 260, 0, { usb: true, pins: { D9: 'high' } }], ['resistor', 'R1', 150, 130, 0, { R: 220 }], ['resistor', 'R2', 310, 200, 0, { R: 10000 }], ['fet', 'Q1', 340, 60, 0, { kind: 'IRF520' }], ['motor', 'M1', 520, 40, 0, {}], ['diode', 'D1', 540, 180, 0, { kind: '1N5819' }], ['adapter', 'B1', -100, 20, 0, { V: 5, A: 3 }]],
    ['U1.D9>R1.1', 'R1.2>Q1.G', 'Q1.G>R2.1', 'R2.2>Q1.S', 'Q1.D>M1.-|0.5 mm²', 'M1.+>B1.+|0.5 mm²', 'D1.K>M1.+', 'D1.A>M1.-', 'Q1.S>B1.-|0.5 mm²', 'B1.->U1.GND3']) }
];
/* Based on the wiring and code of a real build */
function vending() {
  const P = [['mega', 'U1', 60, 760, 0, { usb: false, excl: true, pins: { D2: 'sink', D3: 'sink', D4: 'sink', D5: 'pullup', D6: 'pullup', D7: 'pullup', D8: 'pullup' }, rules: [] }], ['adapter', 'B1', 1180, 1130, 0, { V: 5, A: 3 }], ['capacitor', 'C1', 1040, 1120, 0, { kind: '1000 µF 16 V' }], ['diode', 'D13', 760, 1180, 0, { kind: '1N5819' }]], W = [];
  const th = '|0.5 mm²';
  for (let k = 0; k < 3; k++) P.push(['rail', 'S' + (k + 1), 1480, 60 + k * 240, 0, { kind: 'Soldered / screw terminal', name: 'Perfboard rail ' + (k + 1) }]), W.push((k ? `S${k}.p8>S${k + 1}.p1` : 'B1.+>S1.p1') + '|1.5 mm²', (k ? `S${k}.m8>S${k + 1}.m1` : 'B1.->S1.m1') + '|1.5 mm²');
  for (let i = 0; i < 12; i++) {
    const n = i + 1, c = i % 4, r = i >> 2, x = 60 + c * 350, y = 40 + r * 240, pin = 'D' + (22 + i), s = 'S' + (r + 1), q = c + 3, d = P[0][5];
    d.pins[pin] = i ? 'low' : 'high';
    P.push(['fet', 'Q' + n, x + 110, y + 60, 0, { kind: 'IRLZ44N', name: 'MOSFET ' + n }], ['resistor', 'Rg' + n, x, y + 20, 0, { R: 220 }], ['resistor', 'Rp' + n, x + 80, y + 190, 0, { R: 10000 }], ['motor', 'M' + n, x + 190, y, 0, { R: 2.9, name: 'Motor ' + n }], ['diode', 'Df' + n, x + 210, y + 120, 0, { kind: '1N5819' }]);
    W.push(`U1.${pin}>Rg${n}.1`, `Rg${n}.2>Q${n}.G`, `Q${n}.G>Rp${n}.1`, `Rp${n}.2>Q${n}.S`, `Q${n}.S>${s}.m${q}${th}`, `Q${n}.D>M${n}.-`, `M${n}.+>${s}.p${q}`, `Df${n}.K>M${n}.+`, `Df${n}.A>M${n}.-`);
    P.push(['microswitch', 'K' + n, 760 + c * 100, 810 + r * 110, 0, { name: 'Plate ' + n }]); W.push(c ? `K${n - 1}.COM>K${n}.COM` : `U1.D${2 + r}>K${n}.COM`, r ? `K${n - 4}.NO>K${n}.NO` : `U1.D${5 + c}>K${n}.NO`);
  }
  W.push('B1.+>C1.+|1.5 mm²', 'B1.->C1.-|1.5 mm²', 'B1.+>D13.A', 'D13.K>U1.5V', 'B1.->U1.GND2');
  return mk(P, W);
}
root.Examples = { EX, mk, COL };
if (typeof module !== 'undefined') module.exports = root.Examples;
})(typeof globalThis !== 'undefined' ? globalThis : this);
