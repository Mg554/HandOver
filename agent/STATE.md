# STATE — single source of truth for the current step (any agent may continue from here)

active_agent: (none — B1-clean done, awaiting judge)
last_updated_by: claude-judge, 2026-10-19 (B1-ui added)

## Roadmap (owner-approved order)
B1 devices/lines -> B2 meds dose/ml/rate + high-alert -> B3 vitals/O2/fluids/neuro(GCS,RASS)/nutrition -> B4 receive view A4 -> F2 server migration 005 -> P pnpm conversion -> S3 server-mode client.
Each step: Claude designs -> owner says "<step> approved" -> prompt saved in agent/prompts/ -> agent implements -> Claude judges -> owner commits.

## Current step: B2 (meds) — DESIGN SENT, awaiting owner's literal "B2 approved" + answers (then judge saves agent/prompts/B2.md)
B1-clean is IMPLEMENTED and JUDGED GREEN (74/74, build == HandOver.html, frozen untouched, both mutants caught: placeholder re-added -> 1 test fails; duplicate lines.size -> 1 test fails). Owner commits B1-clean next. Commits so far: 4325c61 B1, 8b1ba6e B1-polish.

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

## Open owner decisions (do not implement until answered)
- GCS: numeric E/V/M total 3-15; owner asked to remove "NT". Judge recommends optional annotation suffix (T tube / C eye closed) that never changes the number. Decide in B3.
- S3: D1 blocking fields, D2 CSP unsafe-inline, D3 trend persistence, D4 same-origin hosting.
