import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dict, t, setLang, getLang, isRTL } from '../src/i18n.js';

test('both languages define exactly the same keys', () => {
  const ar = Object.keys(dict.ar).sort();
  const en = Object.keys(dict.en).sort();
  assert.deepEqual(en, ar, 'en dictionary must cover every ar key');
  assert.ok(ar.length > 100, 'dictionary looks complete');
});

test('t follows the active language', () => {
  setLang('ar');
  assert.equal(t('nav.dash'), dict.ar['nav.dash']);
  assert.equal(isRTL(), true);
  setLang('en');
  assert.equal(t('nav.dash'), dict.en['nav.dash']);
  assert.equal(isRTL(), false);
  setLang('ar'); // restore
});

test('t interpolates {n} placeholders', () => {
  setLang('en');
  assert.match(t('bed.step', 2), /2/);
  assert.equal(t('bed.step', 2), 'Step 2/4');
  setLang('ar');
});

test('t falls back to the key for unknown strings', () => {
  assert.equal(t('__missing__'), '__missing__');
});
