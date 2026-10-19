# B1-polish (REVISED after owner review) — labels + suprapubic + root test script. YELLOW, client only.
Do NOT commit. Do NOT touch server/. READ agent/FROZEN.md FIRST: the card layout, linesHTML(), and src/styles.css are owner-approved and FROZEN. Zero diff there. The earlier plan to restructure the card header is CANCELLED. If you disagree with anything, stop and say so in your report — do not act on it.

EXHAUSTIVE LIST OF CHANGES (nothing else):

1. SIZE LABEL PER DEVICE KIND (text only). The size field label in devCard becomes kind-specific (the placeholder/unit hint stays as is). Add ONE pure helper in src/core.js: sizeLabelKey(kind) returning:
   - 'lines.size.id'  for ett, trach            EN "Size — ID (mm)"    AR "الحجم — القطر الداخلي (مم)"
   - 'lines.size.g'   for piv                   EN "Gauge (G)"         AR "المقياس (G)"
   - 'lines.size.fr'  for chest, pigtail, nephro, foley, suprapubic, ngt, ogt, peg   EN "Size (Fr)"   AR "الحجم (Fr)"
   - 'lines.size'     (existing key, unchanged text) for every other kind.
   In devCard change ONLY the label argument of the size mini() to t(sizeLabelKey(d.kind)). Do not touch any other line of devCard.

2. NEW KIND `suprapubic` in the urinary group, listed after foley: EN "Suprapubic catheter", AR "قسطرة فوق العانة". In src/core.js: add to DEVICES (['suprapubic','urinary']), DEVICE_UNIT (Fr), i18n key lines.k.suprapubic (AR+EN). No site, no side. Material stays foley-only. Do NOT edit linesHTML: with two kinds the urinary group automatically gets the select + "+ Add device" button — verify this by test and in the report.

3. PER-DEVICE NOTE LABEL (text only): add i18n key lines.devnote (EN "Note", AR "ملاحظة") and use it ONLY as the label of the per-device note input in devCard (currently it wrongly reuses lines.note, the label of the bottom textarea). Keep lines.note for the bottom textarea.

4. ROOT TEST SCRIPT: package.json "test" -> "node --test \"tests/*.test.js\"" so the real `npm run check` is green (it is red because Node 22 also runs server/tests/*.ts). Do not touch server/ files.

TESTS:
- All existing tests pass UNCHANGED, EXCEPT the single test you added in B1-ui asserting "urinary section has a Foley button and NO select": update it to assert the urinary section has a select listing exactly foley,suprapubic plus an add button ("other" stays a single button). Name that test in your report.
- New: sizeLabelKey for every kind in the catalog (explicit table); suprapubic sanitize (kind kept, size kept, side/site/material/pressure/depth dropped); i18n AR/EN parity with the new keys; device note label uses lines.devnote.

DONE CRITERIA: real `npm run check` green with test count; HandOver.html == fresh build; `git diff` shows NO change to src/styles.css and NO change to linesHTML (compare with the hashes in agent/FROZEN.md); report per AGENTS.md incl. a "frozen untouched: yes/no" line. Then write "ready for the judge's rendered check".
