# B1-clean — micro step (YELLOW, client only). Do NOT commit. Do NOT touch server/. FROZEN.md applies: nothing else changes.

EXHAUSTIVE LIST (2 items, nothing else):

1. Owner request: the size input in a device card must be a PLAIN box. In src/ui.js devCard(), remove ONLY the `placeholder="${esc(DEVICE_UNIT[d.kind] || '')}"` attribute from the size <input> (the grey "G" / "Fr" / "mm" hint). The label above the box already carries the unit ("Gauge (G)", "Size (Fr)", "Size — ID (mm)"). Do not change the label, maxlength, value, oninput, or anything else in devCard. This is the ONLY placeholder in the device cards: the depth and note boxes already have none, so after this no device-card box shows a placeholder. Do NOT touch placeholders elsewhere (e.g. the assessment "Note..." boxes). DEVICE_UNIT stays (still used for chips/print text).

2. Cleanup: in src/i18n.js remove the 2 DUPLICATE 'lines.size' entries (AR ~line 241, EN ~line 577) that B1-polish added. The originals (~158 AR, ~488 EN) already exist and keep the same text. Zero other change. (Note: the earlier report claimed the key was missing in HEAD; it was not.)

TESTS: all existing pass unchanged. Add ONE test: render a patient with a piv, chest, ett and foley device; assert no size input in any device card has a placeholder attribute, and that the label still shows the unit. Also assert 'lines.size' appears exactly once per language in src/i18n.js (guard against re-introducing duplicates).

DONE: real `npm run check` green with count (expect 74), HandOver.html == fresh build, report per AGENTS.md incl. "frozen untouched: yes/no" (styles.css, linesHTML, devCard except the one attribute). Say "ready for the judge".
