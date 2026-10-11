import { test } from 'node:test';
import assert from 'node:assert/strict';
import { S, normalize } from '../src/store.js';

test('normalize fills defaults without clobbering existing data', () => {
  const p = normalize({ bed: 'ICU-7', add: [{ x: 'a' }], sig: { out: { n: 'سارة' } } });
  assert.equal(p.bed, 'ICU-7');
  assert.equal(p.iso, 'لا يوجد');       // default restored
  assert.deepEqual(p.vhist, []);        // missing collection added
  assert.equal(p.add.length, 1);        // existing data preserved
  assert.ok(p.sig.out);
});

test('normalize repairs malformed collections', () => {
  const p = normalize({ add: 'oops', sig: null, vhist: 5 });
  assert.deepEqual(p.add, []);
  assert.deepEqual(p.sig, {});
  assert.deepEqual(p.vhist, []);
});

test('store falls back to demo patients when storage is unavailable', () => {
  assert.ok(Array.isArray(S.pts));
  assert.equal(S.pts.length, 4);
  assert.ok(Array.isArray(S.log));
  // Every seeded record is normalized to the full shape.
  for (const p of S.pts) assert.ok(Array.isArray(p.vhist));
});
