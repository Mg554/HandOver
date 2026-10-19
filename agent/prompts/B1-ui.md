# B1-ui — fix the "Add device" UX (YELLOW, client only). Do NOT commit, do NOT touch server/ or core.js data model.

PROBLEM (owner screenshot): linesHTML() renders ONE flat "Add device" select (all 20 kinds) below the last group ("URINARY CATHETER"), so it looks like the whole list is urinary catheters. Empty groups show as bare headings.

FIX (src/ui.js linesHTML + src/styles.css only if needed):
1. Remove the single global select.
2. Each group section gets its OWN add control in its header row (right side, same line as the group title), listing ONLY that group's kinds (use DEVICE_GROUP):
   - group with several kinds (vascular, drain, resp, gi): a compact <select> of that group's kinds + a "+ Add" button.
   - group with exactly one kind (urinary -> Foley): NO select, just one button "+ <kind label>" (e.g. "+ Foley catheter").
   - group 'other': always shown at the end, single button "+ <Other kind label>".
3. Empty group = header + its add control only (no extra blank space). Groups with devices show the cards under the header as now.
4. Handlers stay safe: select value read from the element; for single-kind groups the inline handler may carry the CONSTANT kind literal, e.g. devAdd('foley'). Element ids must be unique per patient AND group (e.g. devnew_${i}_${g}). No user text in inline handlers.
5. Locked (read-only) patients: no add controls, as today. Respect RTL/LTR. Keep the 20-device cap message.
6. i18n: reuse existing keys; add only what is missing (AR+EN parity).

TESTS: add to tests/devices.test.js (or smoke test) — render linesHTML for a blank patient and assert: (a) no single select contains kinds from more than one group; (b) the urinary section contains a Foley add button and NO select; (c) the vascular add select contains cvc,temp,picc,midline,art,piv and none of hemovac/ett/foley; (d) locked patient renders no add controls; (e) a hostile note/siteOther still renders escaped. If linesHTML is not testable from node, test the pure helper you extract (e.g. a function returning kinds per group) and say so.

DONE: npm run check green, HandOver.html == fresh build; report per AGENTS.md (test count before -> after, git status --short, git diff --stat for this fix only). Then tell the owner to open HandOver.html and look at section B.
