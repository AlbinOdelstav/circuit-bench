# Kopplingsbänken

En kretsbänk för Arduino och ESP32 i webbläsaren. Dra in delar, koppla sladdar, slå på strömmen och se om kretsen håller. Blir något fel visar den vad som går sönder, varför, och hur du fixar det.

- 38 delar: kort, motorer, servon, transistorer, batterier, lysdioder med mera.
- Räknar ut strömmen i varje del och varje sladd.
- Provar också lägen som är lätta att glömma: motorer som fastnar, USB i och ur, kortet medan det startar.
- Färdiga exempel under **Kretsar**, både rätt kopplade och "Hitta felet".

> **Obs:** "Inga fel hittade" är ingen garanti. Bänken är inte jämförd med mätningar på riktiga kretsar, vissa gränser är typvärden, och den ser inte glappkontakt, dåliga lödningar eller värme i en stängd låda. Koppla aldrig 230 V med hjälp av den.

## Kom igång

Ladda ner eller klona projektet och öppna `index.html` i en webbläsare. Inget behöver installeras.

Kretsar du sparar ligger i webbläsaren, inte i projektet. Flytta en krets genom att kopiera den som text under **Kretsar**.

## Filer

- `engine.js`: beräkningen (kretslösare, gränsvärden, kontroll i många lägen). Ingen DOM.
- `examples.js`: färdiga kretsar.
- `draw.js`: utseende och benlägen.
- `app.js`: gränssnittet. `HAVE` är en kopia av vilka delar jag har hemma.
- `test.js`, `test.sh`: tester. Kräver Node. Kör `sh test.sh`, eller en del i taget med `node test.js fysik|exempel|fel|slump`.

## Lägga till en komponent

`def(...)` och ett fall i `diagnose` i `engine.js`, `G` och `D` i `draw.js`, `FIELD` och `INFO` i `app.js`, och ett test i `test.js`.
