# B3 — Design brief for Claude (NOT the prompt; Claude turns this into the design + `agent/prompts/B3.md`)

Owner asked the coding agent to draft this brief. Claude: review it, resolve the open
decisions with the owner, then produce the actual B3 design and (after "B3 approved")
save the spec to `agent/prompts/B3.md`. Do NOT implement. Do NOT commit.

Read `AGENTS.md`, `agent/STATE.md`, `agent/FROZEN.md`, and `agent/prompts/B2.md` first
(B2 is the pattern to imitate: core model + migration + UI second-row + i18n + tests).

## Goal
B3 = the "A" (Assessment) structured inputs the owner mapped from the Assessment
annotations (STATE.md, 2026-10-19):
- **Vitals**: BP split into systolic/diastolic + units.
- **Oxygen**: delivery device list + L/min.
- **Fluids**: fluid types + mL/hr + "special" flags (isotonic bicarb, HTS with %).
- **Neuro**: GCS + RASS list + a chart popup.
- **Nutrition**: diet list.

Client only. Zero new client dependencies. Fake data only.

## Current state (real names — do not guess)
- Vitals live as FLAT fields on the patient record (`src/core.js` `blank`):
  `hr: '', bp: '', rr: '', spo2: '', temp: ''`. `bp` is a single value (systolic).
- `VITALS = ['hr','bp','rr','spo2','temp']` drives NEWS2 and the "stale vitals" warning.
- `REQ` (blocking fields) includes `hr, bp, rr, spo2, temp`.
- `news()` in `src/core.js` scores NEWS2 from these vitals; `server/src/lib/news2.ts`
  is a 1:1 port and `server/tests/news2-vectors.json` pins the vectors.
- Assessment already exists as boolean flags + note:
  `ASSESS_KEYS = ['pain','resp','fluid','wound','neuro','nutr']`, each `{ on, note }`,
  rendered by `assessHTML`/`flagHTML` and summarized by `assessText`.
- i18n keys `f.hr/f.bp/f.rr/f.spo2/f.temp` and `c.*` exist (AR+EN). Never rename/remove.

## Scope (B3 proper) — Claude to confirm exact field shapes with owner
1. **BP split**: replace single `bp` with systolic + diastolic (+ unit mmHg). Decide the
   data shape (e.g. `bp: { sys, dia }` vs new `sbp`/`dbp` fields) AND how `news()` reads
   systolic without breaking `server/tests/news2-vectors.json` and the frozen server.
   `news()`/`NEWS2`/server are OFF LIMITS unless the B3 prompt explicitly names the change.
2. **Oxygen**: device list (owner to supply the exact catalog) + flow L/min.
3. **Fluids**: type list + rate mL/hr + special flags (isotonic bicarb; HTS with % field).
4. **Neuro**: GCS (E/V/M, total 3–15) + RASS list + chart popup. See open decision #1.
5. **Nutrition**: diet list (owner to supply the exact catalog).

For every catalog/threshold/unit: the OWNER decides. Claude must get the exact lists from
the owner and put them in the prompt verbatim — invent nothing clinical.

## Hard constraints (carry into the prompt)
- Edit `src/` only, then `node build.mjs`; `HandOver.html` must equal a fresh build.
- `src/styles.css` ZERO diff (sha256[:16] = 37cfb016cd90a210). Reuse existing classes
  (`lineg-b`, `mini`, `vit`, chips) — no new CSS.
- Frozen (do not touch): `linesHTML`, `devCard`, existing i18n keys.
- Inline handlers: only a numeric index + a CONSTANT field literal (never user text, never
  `esc()`). All user text via `esc()` at the render site.
- Existing tests pass UNCHANGED except ones the prompt names explicitly (max 4); never
  weaken/delete a test to get green.
- `server/`, `news()`/`NEWS2`, sign-out, `check()` OFF LIMITS unless the prompt says so.
- Migrations must be idempotent (running twice == once) and keep old saved records working.

## Open decisions the owner must answer BEFORE the prompt is finalized
1. **GCS**: numeric E/V/M total 3–15; owner asked to remove "NT". Judge proposed an
   optional annotation suffix (T = tube / C = eye closed) that NEVER changes the number.
   Owner to confirm: suffix yes/no, and exact E/V/M option labels.
2. **BP shape + NEWS2**: does the split change `news()` input (systolic source) and the
   server schema/vectors? If yes, the B3 prompt must name the `news()`/server edit
   explicitly, or it stays out of scope and `news()` keeps reading the systolic field.
3. **Units**: confirm mmHg for BP, L/min for O2, mL/hr for fluids, % for HTS.
4. **Catalogs**: exact device list (O2), fluid type list + which are "special", HTS %
   handling, RASS levels, diet list. Owner-supplied, verbatim.

## What Claude must deliver
1. Resolve the 4 open decisions with the owner (do not guess).
2. A precise B3 design: data model (field names/shapes), idempotent migration, UI markup
   pattern (mirror B2's `lineg-b` + `label.mini` second row, labels above, no placeholders),
   display/text helpers, i18n keys (AR+EN parity, new keys only), and the exact test list.
3. After the owner says "B3 approved", save it as `agent/prompts/B3.md` (the spec), then
   hand off to the coding agent. Claude judges the implementation afterward.

## Test expectations (for the eventual prompt)
- Migration: legacy flat `bp`/vitals + old assessment flags -> new shapes; idempotent.
- cleanNum/enum-style validation reused where numeric (BP, L/min, mL/hr, %).
- GCS total computed 3–15; annotation suffix never alters the number (if approved).
- Render test: second-row controls present, no placeholders in new boxes, locked disabled.
- Handler-safety scan: no `esc(`/user text in inline handlers.
- i18n parity test still green; styles.css hash unchanged; HandOver.html == fresh build.