# STATE — single source of truth for the current step (any agent may continue from here)

active_agent: (none — M1 implemented, awaiting judge)
last_updated_by: CCode, 2026-12-01 (M1 implemented; 104/104; cap sync green)

## Roadmap (owner-approved order)
B1 devices/lines -> B2 meds dose/ml/rate + high-alert -> B3 vitals/O2/fluids/neuro(GCS,RASS)/nutrition -> M1 Android wrapper -> B4 receive view A4 -> F2 server migration 005 -> P pnpm conversion -> S3 server-mode client.
Each step: Claude designs -> owner says "<step> approved" -> prompt saved in agent/prompts/ -> agent implements -> Claude judges -> owner commits.

## Current step: M1 (prompt: agent/prompts/M1.md) — implemented, awaiting judge
B3 is implemented (98/98), awaiting judge. Owner approved M1: Capacitor Android wrapper, offline storage, native JSON share/export, and native A4/A5 print. Last commit: 4527b77 (B1-clean).

### M1 checklist
- [x] build.mjs writes identical HandOver.html + www/index.html atomically; Android artifacts ignored; npm run check 98/98
- [x] Capacitor 9 packages/config + android/ scaffold; generated manifest has supportsRtl and cache FileProvider; npm run check 98/98
- [x] MainActivity: keep-awake + Back closes dialogs/uses WebView history + AndroidPrint/PrintManager on UI thread; Java compile pending SDK; npm run check 98/98
- [x] ui.js: AndroidPrint with window.print fallback + native Filesystem(CACHE)/Share with unchanged browser blob path; one AR/EN error key; npm run check 98/98
- [x] Android walkthrough + README + roadmap + 6 bridge tests; npm run check 104/104; npx cap sync android exit 0; frozen hashes green
- [x] assembleDebug decision: SKIPPED because no Android SDK was detected; JDK 21 exists via JAVA_HOME; no APK generated

### B3 checklist
- [x] core.js: BP split + structured assessment constants/sanitization/GCS + idempotent migration; npm run check 86/86
- [x] ui.js: BP inputs + assessment second rows + handlers/locking + 10-row RASS dialog; covered by npm run check 86/86
- [x] assessStruct/assessText/chips + Bedside vitals + A5 BP/assessment + AR/EN keys; npm run check 86/86
- [x] tests/assessment.test.js (12) + one expanded-shape existing test; AR/EN rendered bundle checks; frozen untouched; HandOver.html == fresh build; npm run check 98/98

### B2 checklist
- [x] core.js: med item object + sanitizeMed/cleanNum/isHighAlert/medItemText + constants + migration (idempotent)
- [x] ui.js medsHTML second row (lineg-b/mini, labels above, no placeholders, datalist) + handlers (constant field literal, `this` for numerics)
- [x] medsChips + medsText use medItemText; i18n AR+EN parity
- [x] tests/meds.test.js + named modified tests (max 4)
- [x] styles.css ZERO diff; real `npm run check` green; HandOver.html == fresh build
- [x] final report posted, STATE.md set to "implemented, awaiting judge"

## Handoff note
(none)

## Judge log (Claude only)
- 2026-10-19 B1: judged. Defect: old default 'none' vein/site migrated to site 'other' + siteOther 'none'. Notes for F2: strip legacy v1 keys (cvc/piv/art/drain/tubes) and whitelist keys on the server (Zod strict).

- 2026-10-19 B1-fix: judged green (69/69). Judge MISS: logic/tests were reviewed but the rendered UI was not; owner caught the flat add-device list. From now on every UI step gets a rendered check (owner screenshot or headless render) before "judged".

- 2026-10-19 B1-ui: judged green (72/72). Rendered check done by judge (Playwright screenshots EN+AR): per-group add controls correct, no cross-group kinds. Remaining defects -> B1-polish: per-device note labelled "Other lines / notes"; uneven card layout; root `npm run check` red since S2 because `node --test` also picks server/tests/*.ts.

- 2026-10-19 owner review: look of B1 cards/headers APPROVED and FROZEN (agent/FROZEN.md). B1-polish revised: no layout change; size labels per kind (chest/urinary Fr, ETT/trach ID mm, PIV G), suprapubic catheter added. For F2: new device kind `suprapubic`.
- 2026-10-19 owner Assessment annotations (screenshot) mapped to B3, not forgotten: vitals BP split sys/dia + units; oxygen delivery device list + L/min; fluids types + ml/hr + special (isotonic bicarb, HTS with %); neuro GCS/RASS list + chart popup; nutrition diet list. Meds block = B2.

- 2026-10-19 B1-polish: judged green. Judge findings: (1) agent claimed `lines.size` was missing in HEAD and re-added it — FALSE (it existed in HEAD, 2 entries); result = 2 harmless duplicate keys, to be removed (see carry-over). (2) otherwise exemplary scope discipline. New kind `suprapubic` must be added in F2 (server schema/Zod).

- 2026-10-20 B1-clean: judged green. Cosmetic leftover (not acted on, by design): DEVICE_UNIT imported but unused in ui.js. For F2: server meds items are currently z.string — B2 changes them to objects.

- 2026-10-20 B2 contract saved. For F2 (server): meds items z.string -> strict object {name,dose,doseUnit,ml,rate,rateUnit,hi,note}; add unit enums; limits 12 groups / 30 items; HIGH_ALERT stays client-side.

- 2026-10-20 B2-fix: judged GREEN (86/86) by cline (acting judge; owner asked agent to judge directly). Rendered check done via bundle harness (no Playwright installed): second row uses lineg-b + label.mini, labels above, NO placeholders in new boxes; name input keeps placeholder + list="medlist_0"; datalist rendered once with all 25 HIGH_ALERT names; locked patient disables every new control and drops the datalist. medSet name/note never write back to el.value (spaces preserved); numeric write-back intact; auto-HA fires on "Potassium chloride" (hi=1). medItemText/medsText/chips exact: `Potassium chloride 5 mg / 50 mL @ 5 mL/hr [HA] (central line)`. Mutation proof: re-adding the name write-back fails the B2-fix test (11/12), removed again -> 12/12. Frozen: styles.css sha 37cfb016cd90a210 unchanged; git diff shows NO hunks in linesHTML/devCard. Modified existing test: tests/structured.test.js legacy-meds migration (1, within the 4 allowed). No deviations.

## Open owner decisions (do not implement until answered)
- S3: D1 blocking fields, D2 CSP unsafe-inline, D3 trend persistence, D4 same-origin hosting.
