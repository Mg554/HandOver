# STATE — single source of truth for the current step (any agent may continue from here)

active_agent: (none)
last_updated_by: claude-judge, 2026-10-19 (B1-ui added)

## Roadmap (owner-approved order)
B1 devices/lines -> B2 meds dose/ml/rate + high-alert -> B3 vitals/O2/fluids/neuro(GCS,RASS)/nutrition -> B4 receive view A4 -> F2 server migration 005 -> P pnpm conversion -> S3 server-mode client.
Each step: Claude designs -> owner says "<step> approved" -> prompt saved in agent/prompts/ -> agent implements -> Claude judges -> owner commits.

## Current step: B1-clean (then B2 design) — B2 (meds) DESIGN PENDING (judge designs, owner says "B2 approved", prompt saved in agent/prompts/B2.md)
B1 checkpoint = commit 4325c61. B1-polish is IMPLEMENTED and JUDGED GREEN (73/73 via real `npm run check`, build == HandOver.html, frozen UI untouched: styles.css identical, linesHTML hash identical, devCard diff = the two named label expressions only; rendered EN check done).
Owner commits B1-polish as the next checkpoint (explicit file list).

### B1-clean (prompt: agent/prompts/B1-clean.md) — owner asked: remove the grey "G"/"Fr"/"mm" placeholder from the size box (plain box) + dedupe i18n lines.size
### (legacy carry-over note, now covered by B1-clean)
- [ ] src/i18n.js: remove the 2 DUPLICATE 'lines.size' entries added by B1-polish (AR at ~line 241, EN at ~line 577). The originals (~158 and ~488) already existed in HEAD. Zero other change.

## Handoff note
(none)

## Judge log (Claude only)
- 2026-10-19 B1: judged. Defect: old default 'none' vein/site migrated to site 'other' + siteOther 'none'. Notes for F2: strip legacy v1 keys (cvc/piv/art/drain/tubes) and whitelist keys on the server (Zod strict).

- 2026-10-19 B1-fix: judged green (69/69). Judge MISS: logic/tests were reviewed but the rendered UI was not; owner caught the flat add-device list. From now on every UI step gets a rendered check (owner screenshot or headless render) before "judged".

- 2026-10-19 B1-ui: judged green (72/72). Rendered check done by judge (Playwright screenshots EN+AR): per-group add controls correct, no cross-group kinds. Remaining defects -> B1-polish: per-device note labelled "Other lines / notes"; uneven card layout; root `npm run check` red since S2 because `node --test` also picks server/tests/*.ts.

- 2026-10-19 owner review: look of B1 cards/headers APPROVED and FROZEN (agent/FROZEN.md). B1-polish revised: no layout change; size labels per kind (chest/urinary Fr, ETT/trach ID mm, PIV G), suprapubic catheter added. For F2: new device kind `suprapubic`.
- 2026-10-19 owner Assessment annotations (screenshot) mapped to B3, not forgotten: vitals BP split sys/dia + units; oxygen delivery device list + L/min; fluids types + ml/hr + special (isotonic bicarb, HTS with %); neuro GCS/RASS list + chart popup; nutrition diet list. Meds block = B2.

- 2026-10-19 B1-polish: judged green. Judge findings: (1) agent claimed `lines.size` was missing in HEAD and re-added it — FALSE (it existed in HEAD, 2 entries); result = 2 harmless duplicate keys, to be removed (see carry-over). (2) otherwise exemplary scope discipline. New kind `suprapubic` must be added in F2 (server schema/Zod).

## Open owner decisions (do not implement until answered)
- GCS: numeric E/V/M total 3-15; owner asked to remove "NT". Judge recommends optional annotation suffix (T tube / C eye closed) that never changes the number. Decide in B3.
- S3: D1 blocking fields, D2 CSP unsafe-inline, D3 trend persistence, D4 same-origin hosting.
