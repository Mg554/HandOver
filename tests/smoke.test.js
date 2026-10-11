import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Execute the generated bundle in a sandbox with a minimal DOM so we can catch
// load-time syntax/runtime errors without a real browser.
function runBundle(){
  const html = readFileSync(join(ROOT, 'HandOver.html'), 'utf8');
  const m = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(m, 'bundle must contain an inline <script>');

  const els = new Map();
  const el = () => ({ innerHTML: '', textContent: '', style: {}, files: [], click(){}, remove(){}, appendChild(){} });
  const document = {
    querySelector: s => els.has(s) ? els.get(s) : (els.set(s, el()), els.get(s)),
    createElement: () => el(),
    getElementById: s => els.has(s) ? els.get(s) : (els.set(s, el()), els.get(s)),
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
  return { sandbox, els };
}

test('built bundle loads and renders the dashboard without throwing', () => {
  const { sandbox, els } = runBundle();
  // Function declarations stay global (inline handlers depend on this).
  for (const fn of ['R', 'go', 'E', 'chk', 'cp', 'sign', 'addm', 'pr', 'setUser', 'flt', 'exp', 'impf', 'mk', 'news', 'save', 'log']){
    assert.equal(typeof sandbox[fn], 'function', `${fn} should be a global function`);
  }
  const main = els.get('#m');
  assert.ok(main && main.innerHTML.includes('اكتمال التقارير'), 'dashboard should render');
  assert.ok(els.get('#usr').innerHTML.includes('سارة'), 'user list should render');
  assert.ok(els.get('#sv').textContent.includes('حُفظت') || els.get('#sv').textContent.includes('جاهز'), 'status line should render');
});

test('bundle can switch tabs and open a report without throwing', () => {
  const { sandbox, els } = runBundle();
  sandbox.go('rep', 0);
  assert.ok(els.get('#m').innerHTML.includes('الوضع'), 'SBAR report should render');
  sandbox.go('prn');
  assert.ok(els.get('#m').innerHTML.includes('الجناح'), 'print view should render');
  sandbox.go('aud');
  assert.ok(els.get('#m').innerHTML.length > 0, 'audit view should render');
});
