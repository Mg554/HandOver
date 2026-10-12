import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mk, migratePatient, medsText, linesText, assessText, recoText,
  emptyLines, emptyAssess, emptyReco, MED_CATS, ASSESS_KEYS, RECO_KEYS, TUBE_KEYS
} from '../src/core.js';
import { setLang } from '../src/i18n.js';

test('blank record exposes the structured sections', () => {
  const p = mk({});
  assert.ok(Array.isArray(p.meds));
  assert.deepEqual(p.lines.cvc, { type: 'none', vein: 'none', veinOther: '', side: 'rt' });
  assert.deepEqual(p.lines.piv, { vein: 'none', veinOther: '', side: 'rt', note: '' });
  assert.equal(p.lines.art.side, 'rt');
  TUBE_KEYS.forEach(k => assert.deepEqual(p.lines.tubes[k], { on: 0, size: '', date: '' }));
  ASSESS_KEYS.forEach(k => assert.deepEqual(p.assess[k], { on: 0, note: '' }));
  RECO_KEYS.forEach(k => assert.deepEqual(p.reco[k], { on: 0, note: '' }));
});

test('the section factories return independent fresh objects', () => {
  const a = emptyLines(), b = emptyLines();
  a.tubes.ett.size = '7.5';
  assert.equal(b.tubes.ett.size, '');
  assert.notEqual(emptyAssess(), emptyAssess());
  assert.notEqual(emptyReco(), emptyReco());
});

test('migratePatient upgrades legacy free-text meds into an "Others" group', () => {
  const p = migratePatient({ meds: 'نورأدرينالين، فنتانيل' });
  assert.deepEqual(p.meds, [{ cat: 'other', label: '', items: ['نورأدرينالين، فنتانيل'] }]);
  assert.deepEqual(migratePatient({ meds: '   ' }).meds, []);
});

test('migratePatient upgrades legacy free-text lines into a note', () => {
  const p = migratePatient({ lines: 'CVC + شرياني شعاعي' });
  assert.equal(p.lines.note, 'CVC + شرياني شعاعي');
  assert.equal(p.lines.cvc.type, 'none');
});

test('migratePatient upgrades the string CVC / PIV shape', () => {
  const p = migratePatient({ lines: { cvc: 'cvc', piv: 'يسار ساعد' } });
  assert.equal(p.lines.cvc.type, 'cvc');
  assert.equal(p.lines.cvc.vein, 'none');
  assert.equal(p.lines.cvc.side, 'rt');
  assert.equal(p.lines.piv.note, 'يسار ساعد');
  assert.equal(p.lines.piv.vein, 'none');
});

test('migratePatient keeps a fully structured line object', () => {
  const p = migratePatient({ lines: { cvc: { type: 'cvc', vein: 'jugular', side: 'lt' }, piv: { vein: 'basilic', side: 'rt' } } });
  assert.deepEqual(p.lines.cvc, { type: 'cvc', vein: 'jugular', veinOther: '', side: 'lt' });
  assert.equal(p.lines.piv.vein, 'basilic');
  assert.equal(p.lines.piv.side, 'rt');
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
  assert.equal(p.lines.cvc.type, 'cvc');
  assert.equal(p.lines.art.side, 'rt');          // default side
  assert.deepEqual(p.lines.tubes.ett, { on: 1, size: '8', date: '' });
  assert.equal(p.lines.tubes.ngt.on, 0);          // missing tube defaulted
  assert.equal(p.lines.drain.site, 'none');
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
    cvc: { type: 'cvc', vein: 'jugular', veinOther: '', side: 'rt' },
    piv: { vein: 'basilic', veinOther: '', side: 'lt', note: 'ساعد' },
    art: { site: 'radial', side: 'lt' },
    drain: { site: 'abd', note: 'أنبوب صرف' },
    tubes: { ett: { on: 1, size: '7.5', date: '2026-01-02' }, trach: { on: 0, size: 'x', date: '' } },
    note: 'خط آخر'
  } });
  const s = linesText(p);
  assert.match(s, /CVC/);
  assert.match(s, /وداجي/);                 // CVC vein
  assert.match(s, /بازيلي/);                // PIV vein
  assert.match(s, /شعاعي Radial/);
  assert.match(s, /7\.5/);
  assert.match(s, /خط آخر/);
  assert.doesNotMatch(s, /Tracheostomy/); // tube off → omitted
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
