# FROZEN UI — owner-approved look (2026-10-19). DO NOT TOUCH unless the step's prompt names it explicitly.

The owner said: "keep the previous modifications, the look is excellent, never play with it".
Frozen = no edits, no "improvements", no refactors, no reformatting:
- src/styles.css (whole file)                         sha256[:16] = 37cfb016cd90a210
- src/ui.js linesHTML()  (per-group add controls)      sha256[:16] = ad262fee69ec88a6
- src/ui.js devCard() structure: cells order, classes, grid, date row, Now button, delete button, Day N hint. A prompt may name ONE specific label expression to change; nothing else in the function.
- Existing i18n keys (never rename/remove).

If you think a frozen thing should change: STOP, do not do it, and say so in your final report.
Judge verifies by diffing against a baseline copy; an unrequested diff in frozen code = the step is rejected.
