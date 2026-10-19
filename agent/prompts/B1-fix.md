# B1-fix — migration bug found by the judge (YELLOW, client only). Do NOT commit, do NOT touch server/.

BUG: in src/core.js legacyDevices(), an OLD record saved with the default shape (cvc.vein = 'none', drain.site = 'none') migrates to site:'other', siteOther:'none'. 'none' must mean "no site" -> site:'' and siteOther:''.

FIX: in legacyDevices(), normalize before calling take(): treat vein/site equal to 'none' (and empty) as '' for cvc.vein and drain.site (art.site 'none' is already skipped). Keep the existing mappings: cvc vein 'picc' -> site 'other' + siteOther 'PICC'; drain 'abd' -> 'abdomen'; art 'dp' -> 'dorsalis_pedis'.

TESTS (add to tests/devices.test.js only; do not edit other tests):
1. Old default-shaped record {cvc:{type:'cvc',vein:'none',veinOther:'',side:'rt'}, piv:{vein:'none',veinOther:'',side:'rt',note:''}, art:{site:'none',side:'rt'}, drain:{site:'none',note:'x'}, tubes:{ett:{on:1,size:'7.5',date:'2026-10-10'}, trach/peg/ngt on:0}} -> the cvc device has site '' and siteOther ''; the drain_other device has site '' siteOther '' note 'x'; NO device has siteOther 'none'.
2. cvc {type:'cvc',vein:'picc'} still -> site 'other', siteOther 'PICC'.
3. Migrating the record of (1) twice == once.

DONE: npm run check green (expect 69 tests), HandOver.html == fresh build; final report per AGENTS.md "Finishing a step" (git status --short, git diff --stat of this fix only).
