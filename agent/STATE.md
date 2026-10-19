# STATE — single source of truth for the current step (any agent may continue from here)

active_agent: cline (B1-ui in progress)
last_updated_by: claude-judge, 2026-10-19 (B1-ui added)

## Roadmap (owner-approved order)
B1 devices/lines -> B2 meds dose/ml/rate + high-alert -> B3 vitals/O2/fluids/neuro(GCS,RASS)/nutrition -> B4 receive view A4 -> F2 server migration 005 -> P pnpm conversion -> S3 server-mode client.
Each step: Claude designs -> owner says "<step> approved" -> prompt saved in agent/prompts/ -> agent implements -> Claude judges -> owner commits.

## Current step: B1-polish  (prompt: agent/prompts/B1-polish.md) — not started
B1, B1-fix, B1-ui are IMPLEMENTED and JUDGED GREEN (72/72 client tests, build == HandOver.html, per-group add controls verified in a rendered check EN+AR). The owner commits them NOW (explicit file list, no `git add .`) as the B1 checkpoint. B1-polish is a separate follow-up commit.

### B1-polish checklist
- [ ] sizeLabelKey(kind) + per-kind size labels (EN+AR), devCard size label only
- [ ] new kind `suprapubic` (urinary, after foley) + i18n; linesHTML untouched
- [ ] lines.devnote label for the per-device note input
- [ ] package.json root "test" runs client tests only; real `npm run check` green
- [ ] tests incl. the one updated B1-ui test; parity passes; frozen untouched (FROZEN.md)
- [ ] final report posted, STATE.md set to "implemented, awaiting judge"

## Handoff note
(none)

## Judge log (Claude only)
- 2026-10-19 B1: judged. Defect: old default 'none' vein/site migrated to site 'other' + siteOther 'none'. Notes for F2: strip legacy v1 keys (cvc/piv/art/drain/tubes) and whitelist keys on the server (Zod strict).

- 2026-10-19 B1-fix: judged green (69/69). Judge MISS: logic/tests were reviewed but the rendered UI was not; owner caught the flat add-device list. From now on every UI step gets a rendered check (owner screenshot or headless render) before "judged".

- 2026-10-19 B1-ui: judged green (72/72). Rendered check done by judge (Playwright screenshots EN+AR): per-group add controls correct, no cross-group kinds. Remaining defects -> B1-polish: per-device note labelled "Other lines / notes"; uneven card layout; root `npm run check` red since S2 because `node --test` also picks server/tests/*.ts.

- 2026-10-19 owner review: look of B1 cards/headers APPROVED and FROZEN (agent/FROZEN.md). B1-polish revised: no layout change; size labels per kind (chest/urinary Fr, ETT/trach ID mm, PIV G), suprapubic catheter added. For F2: new device kind `suprapubic`.
- 2026-10-19 owner Assessment annotations (screenshot) mapped to B3, not forgotten: vitals BP split sys/dia + units; oxygen delivery device list + L/min; fluids types + ml/hr + special (isotonic bicarb, HTS with %); neuro GCS/RASS list + chart popup; nutrition diet list. Meds block = B2.

## Open owner decisions (do not implement until answered)
- GCS: numeric E/V/M total 3-15; owner asked to remove "NT". Judge recommends optional annotation suffix (T tube / C eye closed) that never changes the number. Decide in B3.
- S3: D1 blocking fields, D2 CSP unsafe-inline, D3 trend persistence, D4 same-origin hosting.
