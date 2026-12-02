# B2-fix — name input eats spaces (judge: RED)

Read AGENTS.md and agent/STATE.md first. Scope: ONE bug. Touch nothing else.

## Bug (reproduced in a real browser)
Typing "Potassium chloride" in the med name box yields "Potassiumchloride".
Cause: in `medSet` (src/ui.js) the name is trimmed on every keystroke and then
written back with `el.value = m.name`, so the trailing space is deleted the moment
it is typed. Consequence: multi-word names can never be typed, and auto high-alert
never fires for "Potassium chloride", "Magnesium sulfate", "Sodium chloride 3%", "Dextrose 50%".

## Fix
1. In `medSet`, for field 'name': NEVER write back to `el.value`. (State may be trimmed; the input must stay exactly as typed.) Remove the `else if (field === 'name' && el ... el.value = m.name)` branch.
2. Same rule for 'note': never write back to the input (verify it does not).
3. Keep the numeric write-back for dose/ml/rate (that one is intended).
4. Auto-HA must work while typing: after typing "Potassium chloride" state.hi must be 1 (isHighAlert trims internally; make sure the match runs on the name with inner spaces intact).

## Tests (tests/meds.test.js, new tests only; do NOT modify existing ones)
- medSet simulation with a fake element `{value:'Potassium '}` then `{value:'Potassium chloride'}`: assert el.value is unchanged after each call, state name === 'Potassium chloride', hi === 1.
- fake element with trailing space `{value:'Heparin '}`: el.value stays 'Heparin '.
- Mutation proof: re-add the write-back, confirm the new test fails, then remove it again. Report this.

## Rules
styles.css ZERO diff. linesHTML/devCard untouched. No commit. Run the real `npm run check`, rebuild HandOver.html, report counts, then write "B2-fix implemented, awaiting judge" in STATE.md.
