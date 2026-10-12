import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Execute the generated bundle in a sandbox with a minimal DOM so we can catch
// load-time errors and exercise the interactive flows without a real browser.
function runBundle(){
  const html = readFileSync(join(ROOT, 'HandOver.html'), 'utf8');
  const m = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(m, 'bundle must contain an inline <script>');

  const els = new Map();
  const el = () => ({
    innerHTML: '', textContent: '', value: '', style: {}, files: [], open: false,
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
  return { sandbox, els, get };
}

test('built bundle loads with zero data and shows the empty state', () => {
  const { sandbox, get } = runBundle();
  for (const fn of ['R', 'go', 'E', 'chk', 'cp', 'sign', 'addm', 'pr', 'setUser', 'flt', 'exp', 'impf', 'mk', 'news', 'openAdd', 'closeAdd', 'submitAdd', 'delPt', 'switchLang',
    'medSet', 'medRowAdd', 'medRowDel', 'medCatAdd', 'medCatDel', 'medCatName', 'EN', 'ENT', 'bedStep']){
    assert.equal(typeof sandbox[fn], 'function', `${fn} should be a global function`);
  }
  assert.ok(get('#m').innerHTML.includes('لا يوجد مرضى'), 'dashboard should show the empty state');
  assert.ok(get('#usr').innerHTML.includes('سارة'));
});

test('adding a patient interactively renders its report and updates the dashboard', () => {
  const { sandbox, get } = runBundle();
  sandbox.openAdd();
  assert.equal(get('#adddlg').open, true, 'dialog should open');
  get('#a_bed').value = 'ICU-01';
  get('#a_name').value = 'محمد';
  sandbox.submitAdd();
  assert.equal(get('#adddlg').open, false, 'dialog closes after submit');
  assert.ok(get('#m').innerHTML.includes('S — الوضع'), 'SBAR report should render');
  sandbox.go('dash');
  assert.ok(get('#m').innerHTML.includes('اكتمال التقارير'), 'dashboard should show stats with a patient');
});

test('language toggle switches strings and direction', () => {
  const { sandbox, get } = runBundle();
  assert.equal(get('#nav').innerHTML.includes('اللوحة'), true);
  sandbox.switchLang('en');
  assert.equal(get('#nav').innerHTML.includes('Dashboard'), true);
  assert.equal(get('#m').innerHTML.length > 0, true);
  assert.equal(sandbox.document.documentElement.dir, 'ltr');
  sandbox.switchLang('ar');
  assert.equal(sandbox.document.documentElement.dir, 'rtl');
});

test('structured inputs: categorized meds, lines and per-item notes', () => {
  const { sandbox, get } = runBundle();
  sandbox.openAdd();
  get('#a_bed').value = 'ICU-03';
  get('#a_name').value = 'ليلى';
  sandbox.submitAdd();

  assert.ok(get('#m').innerHTML.includes('إضافة تصنيف'), 'report should offer adding a medication category');
  assert.ok(get('#m').innerHTML.includes('الدخول الوريدي المركزي'), 'report should show structured lines');
  assert.ok(get('#m').innerHTML.includes('assessbox'), 'assessment section container should exist');

  // add a preset category, then verify it renders
  sandbox.medCatAdd(0, 'vaso');
  assert.ok(get('#medbox').innerHTML.includes('قابضات الأوعية'), 'vasopressor category should render');

  // flip an assessment item on → an editable note box appears
  sandbox.ENT(0, 'assess.pain.on', 1);
  assert.ok(get('#assessbox').innerHTML.includes('الملاحظات'), 'assessment note box should appear when checked');
});

test('bedside mode renders structured cards and colour-coded badges', () => {
  const { sandbox, get } = runBundle();
  sandbox.openAdd();
  get('#a_bed').value = 'ICU-05';
  get('#a_name').value = 'عمر';
  sandbox.submitAdd();

  // Populate structured data through the exposed setters.
  sandbox.ENT(0, 'lines.cvc.type', 'cvc');
  sandbox.ENT(0, 'lines.cvc.vein', 'jugular');
  sandbox.ENT(0, 'assess.pain.on', 1);
  sandbox.EN(0, 'assess.pain.note', 'موضعي 4/10');

  sandbox.go('bed');
  // Step 1 (Situation) — identity card with a section letter badge.
  const s1 = get('#m').innerHTML;
  assert.ok(s1.includes('bedcard'), 'bedside should use a structured card');
  assert.ok(s1.includes('class="sbar"'), 'section letter badge should render');
  assert.ok(s1.includes('ICU-05'), 'identity should show the bed');

  // Step 2 (Background) — colour-coded line badge carrying the chosen vein.
  sandbox.bedStep(1);
  const bg = get('#m').innerHTML;
  assert.ok(bg.includes('class="chip cvc"'), 'central line badge should render with its hue');
  assert.ok(bg.includes('وداجي'), 'the chosen vein should appear in the badge');

  // Step 3 (Assessment) — vitals render as tiles; Step 4 shows the tasks.
  sandbox.bedStep(2);
  assert.ok(get('#m').innerHTML.includes('class="vitals"'), 'vitals should render as tiles');
  sandbox.bedStep(3);
  assert.ok(get('#m').innerHTML.includes('المهام القادمة'), 'recommendation step should show next tasks');
});
