# AGENTS.md — rules for ANY coding agent (opencode, cline, others) on this repo

Project: Bedside Shift Handover (SBAR) — client = single-file HandOver.html built from src/ by build.mjs; server/ = Next.js 15 + pg + Zod.
Roles: YOU write code. Claude is the independent judge and reads this folder directly. The owner commits on Windows.

## First thing, every session (this is the resume protocol)
1. Read this file and `agent/STATE.md`.
2. Run `git status --short` and `npm run check`; compare with STATE.md. If they disagree, say so in your first message.
3. Continue the "current step" in STATE.md using its prompt file in `agent/prompts/`. The prompt file is the spec — never rely on a summary.

## Hard rules
- NEVER `git commit`, `git push`, `git add .` / `-A`. Never touch the untracked "handover review*.png" files.
- Do not edit HandOver.html by hand: edit src/, then `node build.mjs`. HandOver.html must equal a fresh build.
- Fake data only. No real patient data anywhere.
- server/ and news()/NEWS2, sign-out and check() logic are OFF LIMITS unless the step's prompt says otherwise.
- Existing tests must pass UNCHANGED, except tests the prompt names explicitly. Never weaken or delete a test to get green.
- Client is classic-script global scope with inline handlers: inline handlers may contain only a numeric index and a constant field name, never user text or esc(). All user text rendered via esc().
- Clinical values, thresholds, drug/device catalogs are the owner's decisions: implement what the prompt says, invent nothing clinical.
- Do not add dependencies to the client (zero-dependency build).

## Scope discipline (strict)
- Change ONLY what the prompt lists. No drive-by refactors, no restyling, no "while I was there" fixes. Extra ideas go in your final report as suggestions, never in the code.
- `agent/FROZEN.md` lists owner-approved UI that must not be touched. Respect it; the judge diffs against a baseline and rejects unrequested changes.
- If the prompt is ambiguous or conflicts with a frozen item: stop and ask in your report. Do not guess.

## Checkpointing (so a rate limit never loses work)
- After each finished item in the prompt, tick it in `agent/STATE.md` (one line) BEFORE starting the next. Set `active_agent` to your name when you start.
- Run `npm run check` before ticking a code item. Never tick something that is not green.
- If you are about to stop or hit a limit: write one line under "Handoff note" in STATE.md saying exactly what is half-done.

## Finishing a step
Final message must contain: `npm run check` result with test count (before -> after), `git status --short`, `git diff --stat`, and any deviation from the prompt. Do not commit. Then set the step to "implemented, awaiting judge" in STATE.md.
