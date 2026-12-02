import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mk, migratePatient, medsText, linesText, assessText, recoText,
  emptyLines, emptyAssess, emptyReco, MED_CATS, ASSESS_KEYS, RECO_KEYS
} from '../src/core.js';
import { setLang } from '../src/i18n.js';

test('blank record exposes the structured sections', () => {
  const p = mk({});
  assert.ok(Array.isArray(p.meds));
  assert.deepEqual(p.lines, { v: 2, devices: [], note: '' });
  const expected = {
    pain: { on: 0, note: '' },
    resp: { on: 0, device: '', flow: '', note: '' },
    fluid: { on: 0, type: '', rate: '', special: 0, htsPct: '', note: '' },
    wound: { on: 0, note: '' },
    neuro: { on: 0, gcsE: '', gcsV: '', gcsM: '', gcsSuffix: '', rass: '', note: '' },
    nutr: { on: 0, diet: '', note: '' }
  };
  ASSESS_KEYS.forEach(k => assert.deepEqual(p.assess[k], expected[k]));
  RECO_KEYS.forEach(k => assert.deepEqual(p.reco[k], { on: 0, note: '' }));
});

test('the section factories return independent fresh objects', () => {
  const a = emptyLines(), b = emptyLines();
  a.devices.push({ kind: 'ett', size: '7.5' });
  a.note = 'x';
  assert.deepEqual(b, { v: 2, devices: [], note: '' });
  assert.notEqual(emptyAssess(), emptyAssess());
  assert.notEqual(emptyReco(), emptyReco());
});

test('migratePatient upgrades legacy free-text meds into an "Others" group', () => {
  const p = migratePatient({ meds: 'نورأدرينالين، فنتانيل' });
  assert.deepEqual(p.meds, [{ cat: 'other', label: '', items: [{ name: 'نورأدرينالين، فنتانيل', dose: '', doseUnit: '', ml: '', rate: '', rateUnit: '', hi: 0, note: '' }] }]);
  assert.deepEqual(migratePatient({ meds: '   ' }).meds, []);
});

test('migratePatient upgrades legacy free-text lines into a note', () => {
  const p = migratePatient({ lines: 'CVC + شرياني شعاعي' });
  assert.equal(p.lines.note, 'CVC + شرياني شعاعي');
  assert.equal(p.lines.cvc.type, 'none');
});

test('migratePatient upgrades the string CVC / PIV shape', () => {
  const p = migratePatient({ lines: { cvc: 'cvc', piv: 'يسار ساعد' } });
  assert.equal(p.lines.v, 2);
  const cvc = p.lines.devices.find(d => d.kind === 'cvc');
  assert.ok(cvc, 'a CVC device is created');
  assert.equal(cvc.site, '');
  assert.equal(cvc.side, 'rt');
  const piv = p.lines.devices.find(d => d.kind === 'piv');
  assert.equal(piv.note, 'يسار ساعد');
  assert.equal(piv.site, '');
});

test('migratePatient keeps a fully structured line object', () => {
  const p = migratePatient({ lines: { cvc: { type: 'cvc', vein: 'jugular', side: 'lt' }, piv: { vein: 'basilic', side: 'rt' } } });
  const cvc = p.lines.devices.find(d => d.kind === 'cvc');
  assert.equal(cvc.site, 'jugular');
  assert.equal(cvc.side, 'lt');
  const piv = p.lines.devices.find(d => d.kind === 'piv');
  assert.equal(piv.site, 'basilic');
  assert.equal(piv.side, 'rt');
});

test('migratePatient keeps legacy assessment / recommendation boolean flags', () => {
  const p = migratePatient({ pain: 1, resp: 0, wound: 1, pend: 1, wait: 0 });
  assert.equal(p.assess.pain.on, 1);
  assert.equal(p.assess.resp.on, 0);
  assert.equal(p.assess.wound.on, 1);
  assert.equal(p.reco.pend.on, 1);
  assert.equal(p.reco.wait.on, 0);
  // legacy top-level flags are removed from the normalized record
  assert.equal('pain' in p, false);
  assert.equal('pend' in p, false);
});

test('migratePatient normalizes partially-shaped nested objects', () => {
  const p = migratePatient({ lines: { cvc: 'cvc', art: { site: 'femoral' }, tubes: { ett: { on: 1, size: '8' } } } });
  const kinds = p.lines.devices.map(d => d.kind);
  assert.deepEqual(kinds, ['cvc', 'art', 'ett']);
  const art = p.lines.devices.find(d => d.kind === 'art');
  assert.equal(art.site, 'femoral');
  assert.equal(art.side, 'rt');                   // default side
  const ett = p.lines.devices.find(d => d.kind === 'ett');
  assert.equal(ett.size, '8');
  assert.equal(ett.at, '');                       // no date on the old tube
  assert.equal(p.lines.devices.some(d => d.kind === 'ngt'), false);  // switched off -> not migrated
  assert.equal(p.assess.pain.on, 0);
});

test('medsText summarizes categories with their medications', () => {
  setLang('ar');
  const p = mk({ meds: [
    { cat: 'vaso', label: '', items: ['نورأدرينالين', ''] },
    { cat: 'alert', label: '', items: ['KCL drip'] },
    { cat: '', label: 'مضادات حيوية', items: ['ميرونيم'] },
    { cat: 'other', label: '', items: [] }
  ] });
  const s = medsText(p);
  assert.match(s, /نورأدرينالين/);
  assert.match(s, /KCL drip/);
  assert.match(s, /مضادات حيوية: ميرونيم/);
  assert.equal(medsText(mk({})), '');
});

test('linesText renders only the populated structured fields', () => {
  setLang('ar');
  const empty = mk({});
  assert.equal(linesText(empty), '');

  const p = mk({ lines: {
    v: 2,
    devices: [
      { id: 'a1', kind: 'cvc', site: 'jugular', side: 'rt', size: '7Fr' },
      { id: 'a2', kind: 'piv', site: 'basilic', side: 'lt', note: 'ساعد' },
      { id: 'a3', kind: 'art', site: 'radial', side: 'lt' },
      { id: 'a4', kind: 'drain_other', site: 'abdomen', note: 'أنبوب صرف' },
      { id: 'a5', kind: 'ett', size: '7.5', depth: '22', at: '2026-01-02' }
    ],
    note: 'خط آخر'
  } });
  const s = linesText(p, new Date(2026, 0, 2, 18, 0));
  assert.match(s, /CVC/);
  assert.match(s, /وداجي/);                 // CVC site
  assert.match(s, /بازيلي/);                // PIV site
  assert.match(s, /شعاعي Radial/);
  assert.match(s, /أنبوب صرف/);             // drain note
  assert.match(s, /7\.5 mm/);               // ETT size + unit
  assert.match(s, /22 cm/);                 // ETT depth
  assert.match(s, /خط آخر/);
  assert.doesNotMatch(s, /Tracheostomy/);   // off/absent → omitted
});

test('assessText / recoText list only enabled items with their notes', () => {
  setLang('ar');
  const p = mk({});
  p.assess.pain = { on: 1, note: 'موضعي 4/10' };
  p.assess.neuro = { on: 1, note: '' };
  p.reco.edu = { on: 1, note: 'شرح خطة الأدوية' };
  const a = assessText(p);
  assert.match(a, /ألم \(موضعي 4\/10\)/);
  assert.match(a, /عصبية/);
  assert.doesNotMatch(a, /تغذية/);
  const r = recoText(p);
  assert.match(r, /تثقيف المريض\/الأهل \(شرح خطة الأدوية\)/);
  assert.equal(assessText(mk({})), '');
  assert.equal(recoText(mk({})), '');
});
