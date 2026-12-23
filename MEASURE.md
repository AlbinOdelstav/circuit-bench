# Compare the bench with reality

The bench has never been compared with real circuits. These five need only a multimeter and take about half an hour. Every value you fill in makes the check easier to trust, or shows what must be fixed.

## Before you start

- Wire with everything unpowered. Check plus and minus before you switch on.
- Measure **voltage** with the red lead in V and the probes across the part.
- Measure **current** with the meter in series, the red lead in the 10 A socket. Move the lead back to V afterwards: a meter set to current is a short circuit if you put it across a battery.
- USB is rarely exactly 5 V. Measure 5V to GND first and note it. If it is far from 5 V, that explains part of the difference.

## The circuits

Use `digitalWrite(9, HIGH)` for D9 and `pinMode(2, INPUT_PULLUP)` for D2.

### 1. LED on a pin

Uno D9 → 220 Ω → red LED → GND.

| Measure | Calculated | Measured |
|---|---|---|
| Across the resistor | 2.84 V | |
| Across the LED | 1.82 V | |

### 2. Loaded pin

Uno D9 → 330 Ω → GND.

| Measure | Calculated | Measured |
|---|---|---|
| From D9 to GND | 4.63 V | |

### 3. Built-in pull-up

Uno D2 → 10 kΩ → GND. The chip's own resistor may be 20–50 kΩ, so expect a large difference between boards.

| Measure | Calculated | Measured |
|---|---|---|
| Across the 10 kΩ resistor | 1.11 V | |

### 4. Battery under load

New 4×AA → 220 Ω. Keep it short: the resistor gets warm.

| Measure | Calculated | Measured |
|---|---|---|
| Across the battery | 6.28 V | |

### 5. Motor with a MOSFET

The example "Motor with a MOSFET" in the app, with D9 fully on and nothing on the motor shaft. Do not hold the shaft.

| Measure | Calculated | Measured |
|---|---|---|
| Across the running motor | 4.94 V | |
| Current through the running motor | 241 mA | |

## Fill in the result

Write the values as `measured` in `measurements.js` (volts or amps) and run `node test.js measured`. It fails if a value is further from the calculation than `tol` allows. Then the model or the typical value needs to be corrected, not the tolerance.
