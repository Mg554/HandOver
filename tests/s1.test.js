import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { S, STORE_KEY } from '../src/store.js';
import { mk } from '../src/core.js';
import { E, EC, resetAll, impf } from '../src/ui.js';

// T1 — vitals snapshots are committed on change, never per keystroke.
test('vitals snapshot is committed on change, not on keystroke', () => {
  const p = mk({ bed: 'ICU-S1' });
  S.pts.push(p);
  const idx = S.pts.length - 1;

  const vts0 = p.vts;
  const len0 = p.vhist.length;

  E(idx, 'spo2', '9');
  E(idx, 'spo2', '96');
  assert.equal(p.vhist.length, len0, 'typing must not add a snapshot');
  assert.equal(p.vts, vts0, 'typing must not stamp p.vts');

  EC(idx, 'spo2');
  assert.equal(p.vhist.length, len0 + 1, 'commit must add exactly one snapshot');
  assert.equal(p.vhist[p.vhist.length - 1].spo2, '96');
  assert.ok(typeof p.vts === 'number' && p.vts > 0, 'commit must set p.vts');
});

// T3 — resetAll: cancel is a no-op; confirm clears STORE_KEY and reloads.
test('resetAll cancels without touching storage and clears + reloads on confirm', () => {
  const removed = [];
  let reloaded = 0;
  globalThis.confirm = () => false;
  globalThis.localStorage = { removeItem: k => removed.push(k) };
  globalThis.location = { reload: () => { reloaded++; } };
  try {
    resetAll();
    assert.equal(removed.length, 0, 'cancel must not remove storage');
    assert.equal(reloaded, 0, 'cancel must not reload');

    globalThis.confirm = () => true;
    resetAll();
    assert.deepEqual(removed, [STORE_KEY]);
    assert.equal(reloaded, 1, 'confirm must reload exactly once');
  } finally {
    delete globalThis.confirm;
    delete globalThis.localStorage;
    delete globalThis.location;
  }
});

// T5 — impf: no file returns without touching FileReader; a file is read without error.
test('impf returns safely without a file and reads a provided file', () => {
  const OriginalFileReader = globalThis.FileReader;
  try {
    // No file present: FileReader must NOT be constructed.
    globalThis.FileReader = function(){ throw new Error('FileReader must not be constructed without a file'); };
    assert.doesNotThrow(() => impf({ files: [] }));

    // A file present: readAsText is invoked and no ReferenceError is thrown.
    const reads = [];
    globalThis.FileReader = function(){ this.readAsText = f => reads.push(f); };
    assert.doesNotThrow(() => impf({ files: [{}] }));
    assert.equal(reads.length, 1, 'readAsText should be called once');
  } finally {
    if (OriginalFileReader === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = OriginalFileReader;
  }
});

// T4 — regression lock: inline handlers must never interpolate esc() output.
test('inline handlers never interpolate esc() (source scan)', () => {
  const src = readFileSync(fileURLToPath(new URL('../src/ui.js', import.meta.url)), 'utf8');
  const re = /\bon[a-z]+\s*=\s*"[^"]*"/gi;
  const hits = [];
  let m;
  while ((m = re.exec(src))) if (m[0].includes('${esc(')) hits.push(m[0].slice(0, 160));
  assert.deepEqual(hits, [], 'inline handlers must not interpolate esc():\n' + hits.join('\n'));
});
