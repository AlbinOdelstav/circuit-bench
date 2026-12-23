# Circuit Bench

A circuit bench for Arduino and ESP32 in the browser. Drag in parts, connect wires, turn on the power and see whether the circuit holds up. If something is wrong, it shows what breaks, why, and how to fix it. Available in English and Swedish.

**[Try it in your browser](https://albinodelstav.github.io/circuit-bench/)**

- 38 parts: boards, motors, servos, transistors, batteries, LEDs and more.
- Calculates the current in every part and every wire.
- Also tries the states that are easy to forget: stalled motors, USB in and out, the board while it starts.
- Ready-made examples under **Circuits**, both correctly wired and "Find the fault".

> **Note:** "No faults found" is not a guarantee. The bench has not been compared with measurements on real circuits, some limits are typical values, and it cannot see loose contacts, bad solder joints or heat in a closed box. Never use it for mains voltage.

## Getting started

Download or clone the project and open `index.html` in a browser. Nothing needs to be installed.

Choose the language at the top of the page. Your choice is remembered.

Click **Code** to paste an Arduino sketch and see whether it uses the same pins as the circuit, or to get starter code written from the circuit. This is a comparison, not a compiler: it does not show whether the code compiles or does what you want. Pins it cannot work out are listed as unread.

Click **My parts** to enter which parts you own. "Only what I have" then hides the rest, and the tips tell you when you already have the right part.

Circuits and parts you save are stored in the browser, not in the project. Move a circuit by copying it as text under **Circuits**, and your parts under **My parts**.

## Missing a part?

Click **Request a part** at the end of the parts list, or [fill in the form](https://github.com/AlbinOdelstav/circuit-bench/issues/new?template=part.yml). It requires a GitHub account and is public.

## Files

- `engine.js`: the calculation (circuit solver, limits, checks in many states). No DOM.
- `examples.js`: ready-made circuits.
- `draw.js`: appearance and pin positions.
- `code.js`: reads Arduino code, compares it with the wiring, and writes starter code.
- `app.js`: the interface.
- `i18n.js`, `sv.js`: language support and the Swedish texts.
- `fonts/`: the Barlow typeface (SIL Open Font License).
- `legacy.js`: opens circuits saved when the code used Swedish names.
- `test.js`, `test.sh`: tests. Requires Node. Run `sh test.sh`, or one section at a time with `node test.js physics|examples|faults|random|language`.

## Adding a part

`def(...)` and a case in `diagnose` in `engine.js`, `G` and `D` in `draw.js`, `FIELD` and `INFO` in `app.js`, and a test in `test.js`.

## Adding or changing text

Write the English text in the code as `_t('text')`, or `` _t`text ${value}` `` when it contains values, and add the Swedish version to `sv.js`. The language test fails if a plain `_t('text')` is missing there.

## License

[MIT](LICENSE). The Barlow typeface in `fonts/` has its own license, the [SIL Open Font License](fonts/LICENSE.txt).
