# Circuit Bench

A circuit bench for Arduino and ESP32 in the browser. Drag in parts, connect wires, turn on the power and see whether the circuit holds up. If something is wrong, it shows what breaks, why, and how to fix it. Available in English and Swedish.

- 38 parts: boards, motors, servos, transistors, batteries, LEDs and more.
- Calculates the current in every part and every wire.
- Also tries the states that are easy to forget: stalled motors, USB in and out, the board while it starts.
- Ready-made examples under **Circuits**, both correctly wired and "Find the fault".

> **Note:** "No faults found" is not a guarantee. The bench has not been compared with measurements on real circuits, some limits are typical values, and it cannot see loose contacts, bad solder joints or heat in a closed box. Never use it for mains voltage.

## Getting started

Download or clone the project and open `index.html` in a browser. Nothing needs to be installed.

Choose the language at the top of the page. Your choice is remembered.

Circuits you save are stored in the browser, not in the project. Move a circuit by copying it as text under **Circuits**.

## Files

- `engine.js`: the calculation (circuit solver, limits, checks in many states). No DOM.
- `examples.js`: ready-made circuits.
- `draw.js`: appearance and pin positions.
- `app.js`: the interface. `HAVE` is a copy of which parts I have at home.
- `i18n.js`, `sv.js`: language support and the Swedish texts.
- `legacy.js`: opens circuits saved when the code used Swedish names.
- `test.js`, `test.sh`: tests. Requires Node. Run `sh test.sh`, or one section at a time with `node test.js physics|examples|faults|random|language`.

## Adding a part

`def(...)` and a case in `diagnose` in `engine.js`, `G` and `D` in `draw.js`, `FIELD` and `INFO` in `app.js`, and a test in `test.js`.

## Adding or changing text

Write the English text in the code as `_t('text')`, or `` _t`text ${value}` `` when it contains values, and add the Swedish version to `sv.js`. The language test fails if a plain `_t('text')` is missing there.
