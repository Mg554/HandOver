// meds.test.js — B2: dose / volume / rate / high-alert med items.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  DOSE_UNITS, RATE_UNITS, HIGH_ALERT, MED_SUGGEST, MAX_MED_GROUPS, MAX_MED_ITEMS,
  emptyMed, sanitizeMed, sanitizeMeds, cleanNum, isHighAlert, medItemText,
  migratePatient, medsText, mk
} from '../src/core.js';
import { setLang, t, dict } from '../src/i18n.js';
import { normalize } from '../src/store.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
setLang('ar');

/* --------------------------------- bundle harness (same as devices.test.js) */
function bundle(){
  const html = readFileSync(join(ROOT, 'HandOver.html'), 'utf8');
  const m = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(m, 'bundle must contain an inline <script>');

  const els = new Map();
  const el = () => ({
    innerHTML: '', textContent: '', value: '', style: {}, files: [], open: false,
    checked: false,
    click(){}, remove(){}, appendChild(){}, setAttribute(){}, focus(){},
    showModal(){ this.open = true; }, close(){ this.open = false; }
  });
  const get = s => els.has(s) ? els.get(s) : (els.set(s, el()), els.get(s));
  const document = {
    documentElement: el(),
    querySelector: get,
    getElementById: get,
    createElement: () => el(),
    head: el(),
    body: el()
  };
  const store = new Map();
  const sandbox = {
    document,
    window: { scrollTo(){}, print(){} },
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    setTimeout: () => 0,
    clearTimeout: () => {},
    console
  };

  vm.runInNewContext(m[1], sandbox, { filename: 'HandOver.bundle.js' });
  const run = code => vm.runInContext(code, sandbox);
  const seed = run('(() => { openAdd(); return 1; })');
  return { sandbox, els, get, run };
}

function seed(ctx, bed){
  const { sandbox, get } = ctx;
  get('#a_bed').value = bed;
  get('#a_name').value = 'اختبار';
  sandbox.submitAdd();
  sandbox.go('rep');
}

/* ------------------------------------------------------- migration/sanitize */
test('meds migration: string, object, garbage and null items; idempotent', () => {
  const g = items => migratePatient({ meds: [{ cat: 'vaso', label: '', items }] }).meds[0].items;
  assert.deepEqual(g(['X']), [{ ...emptyMed(), name: 'X' }]);
  const obj = { name: 'N', dose: '5', doseUnit: 'mg', ml: '50', rate: '5', rateUnit: 'mL/hr', hi: 1, note: 'n' };
  assert.deepEqual(g([obj]), [obj]);
  assert.deepEqual(g([null, 5, undefined]), [emptyMed(), { ...emptyMed(), name: '5' }, emptyMed()]);
  assert.deepEqual(migratePatient({ meds: 'garbage' }).meds, [{ cat: 'other', label: '', items: [{ ...emptyMed(), name: 'garbage' }] }]);
  assert.deepEqual(migratePatient({ meds: null }).meds, []);
  assert.deepEqual(migratePatient({ meds: 5 }).meds, []);
  // Idempotent: running twice == once.
  const once = migratePatient({ meds: [{ cat: 'vaso', label: '', items: ['Insulin', obj] }] });
  assert.deepEqual(migratePatient(once), once);
  assert.deepEqual(normalize(once), once);
});

test('meds migration: legacy string inherits hi from the high-alert list', () => {
  const items = migratePatient({ meds: [{ cat: 'other', label: '', items: ['Insulin regular', 'Aspirin'] }] }).meds[0].items;
  assert.equal(items[0].hi, 1);
  assert.equal(items[1].hi, 0);
});

/* ---------------------------------------------------------------- cleanNum */
test('cleanNum keeps digits and one dot only', () => {
  assert.equal(cleanNum('5mg'), '5');
  assert.equal(cleanNum('1.2.3'), '1.23');
  assert.equal(cleanNum('abc'), '');
  assert.equal(cleanNum(''), '');
  assert.equal(cleanNum('.5'), '.5');
  // A trailing dot survives typing (cleanNum) but is dropped on sanitize/load.
  assert.equal(cleanNum('8.'), '8.');
  assert.equal(sanitizeMed({ name: 'X', dose: '8.' }).dose, '8');
  assert.equal(cleanNum('12.5mL/hr'), '12.5');
  assert.equal(cleanNum('1234567890123'), '1234567890', 'max 10 chars');
});

/* -------------------------------------------------------------- unit enums */
test('med unit enums reject unknown values', () => {
  const m = sanitizeMed({ name: 'X', doseUnit: 'L', rateUnit: 'drops/min' });
  assert.equal(m.doseUnit, '');
  assert.equal(m.rateUnit, '');
  assert.equal(sanitizeMed({ name: 'X', doseUnit: 'mg', rateUnit: 'mL/hr' }).doseUnit, 'mg');
  assert.deepEqual(DOSE_UNITS, ['', 'mcg', 'mg', 'g', 'units', 'mEq', 'mL']);
  assert.deepEqual(RATE_UNITS, ['', 'mL/hr', 'mcg/min', 'mcg/kg/min', 'mg/hr', 'units/hr']);
});

/* ------------------------------------------------------------------ limits */
test('med limits: 12 groups and 30 items per group', () => {
  assert.equal(MAX_MED_GROUPS, 12);
  assert.equal(MAX_MED_ITEMS, 30);
  const many = Array.from({ length: 15 }, (_, i) => ({ cat: 'c' + i, label: '', items: [] }));
  assert.equal(sanitizeMeds(many).length, 12);
  const big = { cat: 'vaso', label: '', items: Array.from({ length: 40 }, (_, i) => 'M' + i) };
  assert.equal(sanitizeMeds([big])[0].items.length, 30);
});

/* -------------------------------------------------------------- isHighAlert */
test('isHighAlert matches on word boundaries, case-insensitive', () => {
  assert.equal(isHighAlert('Insulin regular'), true);
  assert.equal(isHighAlert('insulin'), true);
  assert.equal(isHighAlert('NOREPINEPHRINE'), true);
  assert.equal(isHighAlert('Sodium chloride 3%'), true);
  assert.equal(isHighAlert('Insulinoma'), false);
  assert.equal(isHighAlert('Sodium chloride 0.9%'), false);
  assert.equal(isHighAlert('Aspirin'), false);
  assert.equal(isHighAlert(''), false);
  assert.equal(isHighAlert(null), false);
  assert.equal(HIGH_ALERT.length, 25);
  assert.deepEqual(MED_SUGGEST, HIGH_ALERT);
});

/* ------------------------------------------------------- auto + manual hi */
test('auto high-alert turns ON only; manual untick survives non-name edits', () => {
  const ctx = bundle();
  const { sandbox, run } = ctx;
  seed(ctx, 'MED-01');
  sandbox.medCatAdd(0, 'vaso');
  // Type a high-alert name -> hi auto-ON.
  sandbox.medSet(0, 0, 0, 'name', { value: 'Insulin regular' });
  assert.equal(run('S.pts[0].meds[0].items[0].hi'), 1);
  // Manual untick.
  sandbox.medSet(0, 0, 0, 'hi', { checked: false });
  assert.equal(run('S.pts[0].meds[0].items[0].hi'), 0);
  // Non-name edits never re-enable it.
  sandbox.medSet(0, 0, 0, 'dose', { value: '5' });
  assert.equal(run('S.pts[0].meds[0].items[0].hi'), 0);
  // Editing the name again re-applies the auto rule.
  sandbox.medSet(0, 0, 0, 'name', { value: 'Insulin glargine' });
  assert.equal(run('S.pts[0].meds[0].items[0].hi'), 1);
});

/* --------------------------------- B2-fix: name input never eats spaces --- */
test('B2-fix: typing a multi-word name keeps spaces; auto-HA fires', () => {
  const ctx = bundle();
  const { sandbox, run } = ctx;
  seed(ctx, 'MED-FIX');
  sandbox.medCatAdd(0, 'vaso');
  const el = { value: 'Potassium ' };
  sandbox.medSet(0, 0, 0, 'name', el);
  assert.equal(el.value, 'Potassium ', 'trailing space is not eaten while typing');
  el.value = 'Potassium chloride';
  sandbox.medSet(0, 0, 0, 'name', el);
  assert.equal(el.value, 'Potassium chloride', 'input stays exactly as typed');
  assert.equal(run('S.pts[0].meds[0].items[0].name'), 'Potassium chloride');
  assert.equal(run('S.pts[0].meds[0].items[0].hi'), 1, 'auto high-alert fires for Potassium chloride');
  const el2 = { value: 'Heparin ' };
  sandbox.medSet(0, 0, 0, 'name', el2);
  assert.equal(el2.value, 'Heparin ', 'trailing space survives');
});

/* ------------------------------------------------------------- medItemText */
test('medItemText formats every part, omitting empties', () => {
  const full = { name: 'Norepinephrine', dose: '5', doseUnit: 'mg', ml: '50', rate: '5', rateUnit: 'mL/hr', hi: 1, note: 'titrate' };
  assert.equal(medItemText(full), 'Norepinephrine 5 mg / 50 mL @ 5 mL/hr [HA] (titrate)');
  assert.equal(medItemText({ ...emptyMed(), name: 'Aspirin' }), 'Aspirin', 'name only renders as today');
  assert.equal(medItemText({ ...emptyMed(), name: 'X', dose: '5' }), 'X 5', 'dose without unit');
  assert.equal(medItemText({ ...emptyMed(), name: 'X', ml: '50' }), 'X 50 mL', 'ml without dose');
  assert.equal(medItemText({ ...emptyMed(), name: 'X', rate: '5' }), 'X @ 5', 'rate without unit');
  assert.equal(medItemText({ ...emptyMed(), name: 'X', ml: '50', rate: '10', rateUnit: 'mL/hr' }), 'X 50 mL @ 10 mL/hr');
  assert.equal(medItemText('plain string'), 'plain string', 'legacy strings render as today');
  assert.equal(medItemText(emptyMed()), '');
});

/* ----------------------------------------------- medsText / medsChips (esc) */
test('medsText and medsChips render item text with escaping', () => {
  setLang('ar');
  const p = mk({ meds: [{ cat: 'vaso', label: '', items: [
    { ...emptyMed(), name: 'Norepinephrine', dose: '5', doseUnit: 'mg', hi: 1 },
    emptyMed()
  ] }] });
  assert.match(medsText(p), /Norepinephrine 5 mg \[HA\]/);
  const PAY = '<img src=x onerror=alert(1)>';
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'MED-02');
  sandbox.medCatAdd(0, 'vaso');
  sandbox.medSet(0, 0, 0, 'name', { value: PAY });
  sandbox.medSet(0, 0, 0, 'note', { value: PAY });
  sandbox.go('bed');
  sandbox.bedStep(1);
  const chips = get('#m').innerHTML;
  assert.ok(chips.includes('&lt;img src=x onerror=alert(1)&gt;'), 'chips escape name/note');
  assert.equal(chips.includes('<img'), false);
  run('pm = "a5"');
  sandbox.go('prn');
  const paper = get('#m').innerHTML;
  assert.ok(paper.includes('&lt;img src=x onerror=alert(1)&gt;'), 'print escapes name/note');
  assert.equal(paper.includes('<img'), false);
});

/* ------------------------------------------------------------- render test */
test('med second row: labels above plain boxes, datalist, locked disabled', () => {
  setLang('ar');
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'MED-03');
  sandbox.medCatAdd(0, 'vaso');
  run('refreshMeds(0)');
  const box = get('#medbox').innerHTML;
  // Second row exists per item with labels above the boxes.
  assert.ok(box.includes('<div class="lineg-b"'), 'second row uses lineg-b');
  for (const lbl of ['الجرعة', 'الوحدة', 'الحجم (مل)', 'المعدل', 'وحدة المعدل', 'عالي الخطورة (HA)', 'ملاحظة'])
    assert.ok(box.includes(`<span>${lbl}</span>`), `label ${lbl} above its box`);
  // No placeholders in the new boxes (only the name + custom-cat boxes keep theirs).
  const rows = box.split('<div class="lineg-b"');
  assert.ok(rows.length > 1);
  rows.slice(1).forEach(r => assert.equal(r.split('</div>')[0].includes('placeholder='), false, 'no placeholder in the second row'));
  // Name input carries list= and the datalist exists once.
  assert.ok(box.includes('list="medlist_0"'), 'name input points at the datalist');
  assert.ok(box.includes('<datalist id="medlist_0"'), 'datalist rendered inside medsHTML');
  assert.ok(box.includes('Insulin'), 'suggestions list high-alert names');
  // Locked patient: every new control disabled.
  run("S.pts[0].sig.out = { n: 'سارة', t: 'x' }; S.pts[0].sig.in = { n: 'أحمد', t: 'y' }; refreshMeds(0)");
  const lockedBox = get('#medbox').innerHTML;
  assert.equal(lockedBox.includes('<datalist'), false, 'no datalist when locked');
  const inputs = [...lockedBox.matchAll(/<(input|select)[^>]*>/g)].map(m => m[0]);
  assert.ok(inputs.length > 0);
  inputs.forEach(el => assert.ok(el.includes('disabled'), `locked control disabled: ${el.slice(0, 60)}`));
});

/* ------------------------------------------------ handler-safety + frozen */
test('med inline handlers carry only indices and constant field literals', () => {
  const src = readFileSync(join(ROOT, 'src', 'ui.js'), 'utf8');
  const re = /\bon[a-z]+\s*=\s*"[^"]*"/gi;
  const hits = [];
  let m;
  while ((m = re.exec(src))){
    const h = m[0];
    if (!/med(Set|RowAdd|RowDel|CatAdd|CatDel|CatName)\(/.test(h)) continue;
    if (h.includes('${esc(')) hits.push(h.slice(0, 160));
    // Field literal must be a quoted constant: medSet(i,gi,ri,'name',this).
    const call = h.match(/medSet\(([^)]*)\)/);
    if (call && !/^\$\{i\},\$\{gi\},\$\{ri\},'[a-zA-Z]+',this(\)|\.value|\.checked)?$/.test(call[1]))
      hits.push(h.slice(0, 160));
  }
  assert.deepEqual(hits, [], 'med handlers must not interpolate esc() or user text:\n' + hits.join('\n'));
});
