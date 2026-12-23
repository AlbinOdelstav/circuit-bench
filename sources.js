/* Where the limits in engine.js come from. Shown when a part is selected. No calculations here, so the page works without this file.
   A row is [what, value, source]. Without a source it is shown as a typical value: a reasonable assumption, not a promise from a manufacturer. */
(function (root) {
'use strict';
const I18n = root.I18n || require('./i18n.js'), { t: _t } = I18n, E = root.Engine || require('./engine.js');
const SRC = {
  avr: ['Microchip, ATmega328P', 'https://onlinedocs.microchip.com/oxy/GUID-B5BBC9FB-C221-4C2E-9B11-E276C775EC39-en-US-4/GUID-6B681D33-3A80-4873-A22A-EBAF853952B1.html'],
  uno: ['Arduino, Uno R3', 'https://docs.arduino.cc/resources/datasheets/A000066-datasheet.pdf'],
  esp: ['Espressif, ESP32', 'https://documentation.espressif.com/esp32_datasheet_en.pdf'],
  irl: ['International Rectifier, IRLZ44N', 'https://www.thierry-lequeu.fr/data/IRLZ44N.pdf'],
  irf: ['Vishay, IRF520', 'https://www.vishay.com/docs/91017/irf520.pdf'],
  npn: ['onsemi, P2N2222A', 'https://www.onsemi.com/pdf/datasheet/p2n2222a-d.pdf'],
  l298: ['ST, L298', 'https://www.st.com/en/product/L298'], l293: ['TI, L293D', 'https://www.ti.com/lit/gpn/l293d'], lm: ['TI, LM2596', 'https://www.ti.com/product/LM2596'],
  v78: ['Fairchild, LM7805', 'https://people.ece.cornell.edu/land/courses/ece4760/FinalProjects/f2013/js2587_mg792/js2587_mg792/js2587_mg792/LM7805.pdf'],
  d19: ['ST, 1N5819', 'https://st.com/en/diodes-and-rectifiers/1n5819.html'], d07: ['1N4007', 'https://www.uv.es/~maicasj/lcsp/ds/1n4007.pdf'],
  tmp: ['Analog Devices, TMP36', 'https://www.analog.com/media/en/technical-documentation/data-sheets/TMP35_36_37.pdf'], ws: ['Worldsemi, WS2812B', 'https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus/8880/WS2812B.pdf'],
  opto: ['Vishay, 4N35', 'https://www.vishay.com/docs/81181/4n35.pdf'], fuse: ['Fast 5×20 mm fuse', 'https://static.rapidonline.com/pdf/597239_v1.pdf']
};
const A = E.fA, V = E.fV, C = t => t + ' °C', cw = t => _t`${t} °C per watt`;
const avr = mega => [[_t('Max per pin'), A(0.04), 'avr'], [_t('All pins together'), A(0.2), mega ? '' : 'avr'], [_t('Comfortable per pin'), A(0.02)], [_t('Heat in the regulator'), cw(E.BOARDS[mega ? 'mega' : 'uno'].th)]];
const ROWS = {
  uno: () => [...avr(), ['VIN', '6–20 V', 'uno'], [_t('Current from 3V3'), A(0.05)]], mega: () => avr(1), nano: () => [...avr().slice(0, 3), [_t('Heat in the regulator'), cw(E.BOARDS.nano.th)]],
  esp32: () => [[_t('Max on the 3.3 V supply'), V(3.6), 'esp'], [_t('All pins together'), A(1.2), 'esp'], [_t('Max per pin'), A(0.04)], [_t('Comfortable per pin'), A(0.02)], [_t('Current with Wi-Fi'), A(0.35)]],
  battery: p => { const b = E.BATT[p.kind]; return [[_t('Voltage when new'), V(b.E)], [_t('Internal resistance'), E.fR(b.R)], [_t('Comfortable current'), A(b.ok)]]; },
  buck: () => [[_t('Max current'), A(3), 'lm'], [_t('Continuous without a heatsink'), A(2)], [_t('Efficiency'), '80%']],
  v7805: () => [[_t('Max input voltage'), V(35), 'v78'], [_t('Heat without a heatsink'), cw(65), 'v78'], [_t('Max temperature'), C(125), 'v78']],
  fuse: p => [[_t('Holds at least an hour at'), A(p.A * 1.5), 'fuse'], [_t('Blows within 30 minutes at'), A(p.A * 2.1), 'fuse'], [_t('Blows within seconds at'), A(p.A * 2.75), 'fuse']],
  pot: () => [[_t('Max heat in the track'), E.fW(0.2)]], diode: p => { const d = E.DIOD[p.kind], s = p.kind === '1N5819' ? 'd19' : 'd07'; return [[_t('Max current'), A(d.max), s], [_t('Max reverse voltage'), V(d.vr), s]]; }, rail: () => [[_t('Max per hole in a breadboard'), A(1)]],
  led: p => [[_t('Comfortable current'), A(0.02)], [_t('Max current'), A(0.03)], [_t('Voltage when lit'), V(E.LEDS[p.color])]], rgb: () => [[_t('Comfortable current'), A(0.02)], [_t('Max current'), A(0.03)]],
  neo: () => [[_t('Lowest data signal'), _t('70% of the supply'), 'ws'], [_t('Current per LED at full white'), A(0.06)]], oled: () => [[_t('Current'), A(0.025)]], lcd: () => [[_t('Supply'), '4.5–5.5 V']],
  button: () => [[_t('Max current'), A(0.05)]], tilt: () => [[_t('Max current'), A(0.05)]], switch: () => [[_t('Max current'), A(3)]], microswitch: () => [[_t('Max current'), A(3)]],
  tmp36: () => [[_t('Supply'), '2.7–5.5 V', 'tmp']], phototransistor: () => [[_t('Current in bright light'), A(0.003)]], ldr: () => [[_t('Resistance'), '300 Ω – 300 kΩ']], hcsr04: () => [[_t('Current'), A(0.015)]],
  servo: () => [[_t('Current when moving'), A(0.2)], [_t('Current when stalled'), A(0.7)]], motor: p => { const m = E.MOTORS[p.kind], R = +p.R > 0 ? +p.R : m.R; return [[_t('Resistance'), E.fR(R), +p.R > 0 ? 'own' : ''], [_t('Current when stalled'), A(m.V / R), +p.R > 0 ? 'own' : ''], [_t('Current without load'), A(m.i0)]]; },
  fet: p => { const f = E.FETS[p.kind], s = p.kind === 'IRF520' ? 'irf' : 'irl'; return [[_t('Gate voltage where it is sure to open'), V(f.von), s], [_t('Resistance when open'), p.kind === 'IRF520' ? E.fR(0.27) : _t('25 mΩ at 5 V'), s], [_t('Max gate voltage'), V(f.vgs), s], [_t('Max temperature'), C(f.tj), s], [_t('Heat without a heatsink'), cw(62), p.kind === 'IRF520' ? '' : s]]; },
  npn: () => [[_t('Max current'), A(0.6), 'npn'], [_t('Heat without a heatsink'), cw(200), 'npn'], [_t('Gain'), '75']],
  l298n: () => [[_t('Max per channel'), A(2), 'l298'], [_t('Max supply'), V(46), 'l298'], [_t('Heat with the module\'s heatsink'), cw(9)]], l293d: () => [[_t('Max per channel'), A(0.6), 'l293'], [_t('Max supply'), V(36), 'l293'], [_t('Heat without a heatsink'), cw(50)]],
  relay: () => [[_t('Max through the contacts'), A(10)], [_t('Current in the coil'), A(0.077)]], opto: () => [[_t('Max output current'), A(0.05), 'opto'], [_t('Max current in the LED'), A(0.03)]]
};
// rows(part) gives [{ what, value, name, url, kind }], where kind is 'sheet', 'own' (entered by the user) or 'typical'
function rows(p) { return (ROWS[p.type] ? ROWS[p.type](p) : []).map(([what, value, s]) => ({ what, value: I18n.lang === 'sv' ? value.replace(/(\d)\.(\d)/g, '$1,$2') : value, kind: s === 'own' ? 'own' : s ? 'sheet' : 'typical', ...(SRC[s] ? { name: _t(SRC[s][0]), url: SRC[s][1] } : {}) })); }
root.Sources = { rows, SRC };
if (typeof module !== 'undefined') module.exports = root.Sources;
})(typeof globalThis !== 'undefined' ? globalThis : this);
