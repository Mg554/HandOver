import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc, mk, news, pct, locked, bd, dc, check, trimLog, NEWS_ALERT } from '../src/core.js';
import { setLang } from '../src/i18n.js';

setLang('ar'); // badge/iso assertions below expect the Arabic labels

// A record with every required field filled.
const full = () => mk({ name: 'محمد', age: 67, mrn: '100231', dx: 'التهاب رئوي', code: 'Full Code', allergy: 'لا يوجد', hr: 80, bp: 120, rr: 16, spo2: 98, temp: 37, tasks: 'مهمة', call: 'SpO2<90' });

test('esc escapes HTML-significant characters', () => {
  assert.equal(esc('<b>&"'), '&lt;b&gt;&amp;&quot;');
  assert.equal(esc(null), '');
  assert.equal(esc("it's fine"), 'it&#39;s fine');
});

test('esc also escapes apostrophes and backticks', () => {
  assert.equal(esc("it's `x`"), 'it&#39;s &#96;x&#96;');
});

test('mk deep-clones the blank template and applies overrides', () => {
  const a = mk({ bed: 'ICU-9' });
  const b = mk({});
  assert.equal(a.bed, 'ICU-9');
  assert.deepEqual(a.add, []);
  assert.deepEqual(a.vhist, []);
  a.add.push('x'); a.vhist.push({ n: 1 });
  assert.deepEqual(b.add, []);       // clones must not share arrays
  assert.deepEqual(b.vhist, []);
  assert.notEqual(a.sig, b.sig);
});

test('news scores each parameter against the NEWS2 table', () => {
  assert.equal(news(mk({})), 0);
  assert.equal(news(mk({ rr: 8 })), 3);
  assert.equal(news(mk({ rr: 10 })), 1);
  assert.equal(news(mk({ rr: 18 })), 0);
  assert.equal(news(mk({ rr: 22 })), 2);
  assert.equal(news(mk({ rr: 25 })), 3);
  assert.equal(news(mk({ spo2: 90 })), 3);
  assert.equal(news(mk({ spo2: 92 })), 2);
  assert.equal(news(mk({ spo2: 94 })), 1);
  assert.equal(news(mk({ spo2: 97 })), 0);
  assert.equal(news(mk({ bp: 90 })), 3);
  assert.equal(news(mk({ bp: 95 })), 2);
  assert.equal(news(mk({ bp: 105 })), 1);
  assert.equal(news(mk({ bp: 120 })), 0);
  assert.equal(news(mk({ bp: 220 })), 3);
  assert.equal(news(mk({ hr: 40 })), 3);
  assert.equal(news(mk({ hr: 45 })), 1);
  assert.equal(news(mk({ hr: 100 })), 1);
  assert.equal(news(mk({ hr: 120 })), 2);
  assert.equal(news(mk({ hr: 140 })), 3);
  assert.equal(news(mk({ temp: 34 })), 3);
  assert.equal(news(mk({ temp: 35.5 })), 1);
  assert.equal(news(mk({ temp: 38.5 })), 1);
  assert.equal(news(mk({ temp: 39.5 })), 2);
});

test('news ignores missing or non-numeric vitals', () => {
  assert.equal(news(mk({ hr: '', rr: null, spo2: undefined })), 0);
  assert.equal(news({}), 0);
});

test('pct reports the share of required fields filled', () => {
  assert.equal(pct(mk({})), 0);
  assert.equal(pct(full()), 100);
  assert.equal(pct(mk({ name: 'أ', age: 1 })), Math.round(2 / 13 * 100));
});

test('locked requires both signatures', () => {
  const p = mk({});
  assert.equal(locked(p), false);
  p.sig.out = { n: 'سارة', t: 'now' };
  assert.equal(locked(p), false);
  p.sig.in = { n: 'أحمد', t: 'now' };
  assert.equal(locked(p), true);
});

test('bd renders the expected safety badges', () => {
  const p = mk({ code: 'DNR', allergy: 'بنسلين', falls: 1, press: 1, iso: 'عزل رذاذي' });
  const html = bd(p);
  assert.match(html, /DNR/);
  assert.match(html, /حساسية/);
  assert.match(html, /سقوط/);
  assert.match(html, /ضغط/);
  assert.match(html, /عزل/);
  assert.match(html, /aria-label/);
  assert.equal(bd(mk({})), '');
  assert.equal(bd(mk({ allergy: 'لا يوجد', iso: 'لا يوجد' })), '');
});

test('dc flags fields that changed from the previous shift', () => {
  const p = mk({ hr: 100, prev: mk({ hr: 80, bp: 120 }) });
  assert.equal(dc(p, 'hr'), ' d');
  assert.equal(dc(p, 'bp'), ' d'); // blank current vs prev 120
  const same = mk({ hr: 80, prev: mk({ hr: 80 }) });
  assert.equal(dc(same, 'hr'), '');
});

test('check blocks signing on missing critical fields', () => {
  const { c } = check(mk({ hr: 80, bp: 120, rr: 16, spo2: 98, temp: 37 }));
  assert.ok(c.includes('msg.allergy'));
  assert.ok(c.includes('msg.code'));
});

test('check is clear for a complete record', () => {
  const { c } = check(full());
  assert.equal(c.length, 0);
});

test('check warns on stale vitals', () => {
  const p = full();
  p.vts = Date.now() - 5 * 3600e3;
  const { y } = check(p, Date.now());
  assert.ok(y.includes('msg.staleVitals'));
});

test('check warns when vitals have no recorded time', () => {
  const { y } = check(full());
  assert.ok(y.includes('msg.noVitalsTime'));
});

test('check escalates a high NEWS2', () => {
  const p = full();
  p.rr = 25; p.spo2 = 90;
  assert.ok(news(p) >= NEWS_ALERT);
  assert.ok(check(p).y.includes('msg.highNews'));
});

test('trimLog caps the audit log', () => {
  const log = Array.from({ length: 100 }, (_, i) => ({ i }));
  assert.equal(trimLog(log).length, 80);
  assert.equal(trimLog(log, 10).length, 10);
  assert.equal(trimLog(log, 10)[0], log[0]);
});
