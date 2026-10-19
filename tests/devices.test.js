import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  DEVICE_KINDS, DEVICE_GROUP, DEVICE_SITES, DEVICE_SIDE, DEVICE_UNIT, DEVICE_PRESSURE, DEVICE_MATERIAL, DEVICE_DEPTH,
  MAX_DEVICES, sanitizeDevice, migratePatient, devDay, linesText, mk, sizeLabelKey
} from '../src/core.js';
import { setLang, t } from '../src/i18n.js';
import { normalize } from '../src/store.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
setLang('ar');

/* ------------------------------------------------------------------ catalog */
test('the device catalog covers every kind with its group and extras', () => {
  assert.deepEqual(DEVICE_KINDS.filter(k => DEVICE_GROUP[k] === 'vascular'), ['cvc', 'temp', 'picc', 'midline', 'art', 'piv']);
  assert.deepEqual(DEVICE_KINDS.filter(k => DEVICE_GROUP[k] === 'drain'), ['hemovac', 'jp', 'pigtail', 'chest', 'nephro', 'evd', 'drain_other']);
  assert.equal(DEVICE_GROUP.foley, 'urinary');
  assert.equal(DEVICE_GROUP.other, 'other');
  assert.ok(DEVICE_KINDS.includes('pigtail'), 'Pigtail is in the catalog');
  assert.ok(DEVICE_KINDS.includes('foley'), 'Foley is in the catalog');
  assert.deepEqual(DEVICE_SITES.cvc, ['jugular', 'subclavian', 'femoral', 'other']);
  assert.deepEqual(DEVICE_SITES.pigtail, ['abdomen', 'chest', 'head', 'flank', 'pelvis', 'other'], 'all drains share the drain sites');
  assert.equal(DEVICE_SITES.foley, undefined, 'airway / GI / urinary tubes have no site');
  assert.deepEqual(DEVICE_SIDE.filter(k => !['cvc', 'temp', 'picc', 'midline', 'art', 'piv'].includes(k)), ['chest', 'nephro']);
  assert.deepEqual(DEVICE_PRESSURE, ['hemovac'], 'pressure belongs to Hemovac');
  assert.deepEqual(DEVICE_MATERIAL, ['foley'], 'material belongs to Foley');
  assert.deepEqual(DEVICE_DEPTH, ['ett'], 'depth belongs to ETT');
  assert.equal(DEVICE_UNIT.ett, 'mm');
  assert.equal(DEVICE_UNIT.trach, 'mm');
  assert.equal(DEVICE_UNIT.foley, 'Fr');
  assert.equal(DEVICE_UNIT.piv, 'G');
  assert.equal(DEVICE_UNIT.cvc, undefined, 'CVC size is free text with no unit hint');
});

/* --------------------------------------------------------------- migration */
test('migration: legacy CVC / TEMP / midline become devices', () => {
  const dev = lines => migratePatient({ lines }).lines.devices;
  assert.deepEqual(dev({ cvc: { type: 'none' } }), [], 'type none adds nothing');
  const c = dev({ cvc: { type: 'cvc', vein: 'femoral', side: 'lt' } })[0];
  assert.equal(c.kind, 'cvc');
  assert.equal(c.site, 'femoral');
  assert.equal(c.side, 'lt');
  assert.equal(dev({ cvc: { type: 'temp', vein: 'jugular' } })[0].kind, 'temp');
  assert.equal(dev({ cvc: 'midline' })[0].kind, 'midline', 'CVC_KEYS midline keeps its own kind');
  const picc = dev({ cvc: { type: 'cvc', vein: 'picc' } })[0];
  assert.equal(picc.site, 'other', "'picc' is not a site of a CVC");
  assert.equal(picc.siteOther, 'PICC');
});

test('migration: legacy PIV, arterial line and drain become devices', () => {
  const dev = lines => migratePatient({ lines }).lines.devices;
  assert.deepEqual(dev({ piv: { vein: 'none', note: '' } }), [], 'a default PIV adds nothing');
  const pv = dev({ piv: { vein: 'basilic', side: 'lt', note: 'ساعد' } })[0];
  assert.equal(pv.kind, 'piv');
  assert.equal(pv.site, 'basilic');
  assert.equal(pv.side, 'lt');
  assert.equal(pv.note, 'ساعد');
  assert.equal(dev({ piv: 'حبر في الساعد' })[0].note, 'حبر في الساعد', 'old free-text PIV becomes a note');
  assert.deepEqual(dev({ art: { site: 'none' } }), []);
  const art = dev({ art: { site: 'dp', side: 'lt' } })[0];
  assert.equal(art.kind, 'art');
  assert.equal(art.site, 'dorsalis_pedis', "old 'dp' site becomes dorsalis_pedis");
  const dr = dev({ drain: { site: 'abd', note: 'أنبوب صرف' } })[0];
  assert.equal(dr.kind, 'drain_other', 'the old drain type was never recorded');
  assert.equal(dr.site, 'abdomen', "old 'abd' site becomes abdomen");
  assert.equal(dr.note, 'أنبوب صرف');
});

test('migration: legacy tubes become devices, including the old ngt tag', () => {
  const tubes = { ett: { on: 1, size: '7.5', date: '2026-01-02' }, trach: { on: 0, size: '8' }, peg: { on: 1 }, ngt: { on: 1 } };
  const d = migratePatient({ lines: { tubes } }).lines.devices;
  const ett = d.find(x => x.kind === 'ett');
  assert.equal(ett.size, '7.5');
  assert.equal(ett.at, '2026-01-02', 'the legacy date-only value is kept as it was');
  assert.equal(d.some(x => x.kind === 'trach'), false, 'a switched-off tube adds nothing');
  assert.equal(d.filter(x => x.kind === 'peg').length, 1);
  assert.equal(d.find(x => x.kind === 'ngt').note, 'NGT/OGT');
});

test('migration: null, string and garbage line shapes never crash', () => {
  const nul = migratePatient({ lines: null }).lines;
  assert.equal(nul.v, 2);
  assert.deepEqual(nul.devices, []);
  assert.equal(nul.note, '');
  assert.deepEqual(migratePatient({}).lines, { v: 2, devices: [], note: '' });
  const s = migratePatient({ lines: 'CVC + شرياني' }).lines;
  assert.equal(s.v, 2);
  assert.equal(s.note, 'CVC + شرياني');
  assert.deepEqual(s.devices, []);
  [42, true, [], {}, { cvc: 5, tubes: 'oops' }].forEach(junk => {
    const l = migratePatient({ lines: junk }).lines;
    assert.equal(l.v, 2, 'garbage still normalizes to v2');
    assert.ok(Array.isArray(l.devices));
  });
});

test('migration is idempotent: migrating twice equals migrating once', () => {
  const legacy = migratePatient({ lines: { cvc: { type: 'cvc', vein: 'jugular' }, tubes: { ett: { on: 1, size: '7.5', date: '2026-01-02' } }, note: 'x' } });
  assert.deepEqual(migratePatient(legacy), legacy);
  const v2 = migratePatient({ lines: { v: 2, note: 'n', devices: [
    { id: 'a1', kind: 'cvc', site: 'other', siteOther: 'custom' }, { kind: 'weird' }, 'garbage', 42
  ] } });
  assert.deepEqual(migratePatient(v2), v2);
});

/* --------------------------------------------------------------- sanitize */
test('several devices of a kind are kept, and CVC + TEMP sit together', () => {
  const p = migratePatient({ lines: { v: 2, devices: [
    { id: 'a1', kind: 'cvc', site: 'jugular' }, { id: 'a2', kind: 'cvc', site: 'femoral' }, { id: 'a3', kind: 'temp', site: 'subclavian' }
  ] } });
  assert.deepEqual(p.lines.devices.map(d => d.kind), ['cvc', 'cvc', 'temp']);
});

test('at most 20 devices are kept', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ id: 'd' + i, kind: 'piv' }));
  assert.equal(MAX_DEVICES, 20);
  assert.equal(migratePatient({ lines: { v: 2, devices: many } }).lines.devices.length, 20);
});

test('sanitizing: an unknown kind falls back to "other" and keeps its data', () => {
  const d = sanitizeDevice({ kind: 'weird', site: 'jugular', size: '8', note: 'ملاحظة' });
  assert.equal(d.kind, 'other');
  assert.equal(d.site, 'other', "'jugular' is not a site of 'other'");
  assert.equal(d.siteOther, 'jugular', '...so the raw site is kept in siteOther');
  assert.equal(d.size, '8');
  assert.equal(d.note, 'ملاحظة');
  assert.match(d.id, /^[a-z0-9]+$/, 'a generated id is short and [a-z0-9]');
});

test('sanitizing: Foley keeps its size and material, a bad material is dropped', () => {
  const d = sanitizeDevice({ kind: 'foley', size: '16', material: 'latex' });
  assert.equal(d.size, '16');
  assert.equal(d.material, 'latex');
  assert.equal(sanitizeDevice({ kind: 'foley', material: 'rubber' }).material, '');
  assert.equal(sanitizeDevice({ kind: 'foley', size: 'x'.repeat(40) }).size.length, 12, 'size is capped at 12');
});

test('sanitizing: material / pressure / depth are dropped on the wrong kinds', () => {
  const d = sanitizeDevice({ kind: 'cvc', material: 'silicone', pressure: 'neg', depth: '22' });
  assert.equal(d.material, '');
  assert.equal(d.pressure, '');
  assert.equal(d.depth, '');
  assert.equal(sanitizeDevice({ kind: 'hemovac', pressure: 'pos' }).pressure, 'pos');
  assert.equal(sanitizeDevice({ kind: 'hemovac', pressure: 'maybe' }).pressure, '');
  assert.equal(sanitizeDevice({ kind: 'ett', depth: '22' }).depth, '22');
  assert.equal(sanitizeDevice({ kind: 'ett', depth: 'x'.repeat(30) }).depth.length, 8, 'depth is capped at 8');
  assert.equal(sanitizeDevice({ kind: 'cvc', side: 'bogus' }).side, 'rt', 'an unknown side falls back to rt');
  assert.equal(sanitizeDevice({ kind: 'foley', side: 'lt' }).side, '', 'a Foley has no side');
  assert.equal(sanitizeDevice({ kind: 'cvc', note: 'x'.repeat(300) }).note.length, 200, 'note is capped at 200');
});

test('sanitizing: an invalid insertion date is dropped, a legacy date-only value is kept', () => {
  assert.equal(sanitizeDevice({ kind: 'cvc', at: 'yesterday' }).at, '');
  assert.equal(sanitizeDevice({ kind: 'cvc', at: '2026-13-01T10:00' }).at, '');
  assert.equal(sanitizeDevice({ kind: 'cvc', at: '2026-02-30' }).at, '');
  assert.equal(sanitizeDevice({ kind: 'cvc', at: '2026-01-02 14:30' }).at, '');
  assert.equal(sanitizeDevice({ kind: 'cvc', at: '2026-01-02T14:30' }).at, '2026-01-02T14:30');
  assert.equal(sanitizeDevice({ kind: 'cvc', at: '2026-01-02' }).at, '2026-01-02');
});

/* ---------------------------------------------------------------- devDay */
test('devDay counts local calendar days from insertion, Day 1 = the day it went in', () => {
  const now = new Date(2026, 9, 14, 23, 59);                       // 14 Oct 2026, 23:59 local
  assert.equal(devDay({ at: '2026-10-14T14:30' }, now), 1, 'same day');
  assert.equal(devDay({ at: '2026-10-13T23:59' }, now), 2, 'the day before');
  assert.equal(devDay({ at: '2026-10-12' }, now), 3);
  assert.equal(devDay({ at: '2026-10-15T00:01' }, now), null, 'a future date has no day yet');
  assert.equal(devDay({ at: '' }, now), null);
  assert.equal(devDay({ at: 'nonsense' }, now), null);
  assert.equal(devDay({}, now), null);
  // local midnight boundary: 23:59 → 00:01 is a new calendar day, even 2 minutes later
  assert.equal(devDay({ at: '2026-10-13T23:59' }, new Date(2026, 9, 14, 0, 1)), 2);
  assert.equal(devDay({ at: '2026-10-13T23:59' }, +new Date(2026, 9, 14, 0, 1)), 2, '`now` may also be a timestamp');
  assert.equal(devDay({ at: '2026-10-13T23:59' }, new Date(2026, 9, 13, 23, 59)), 1);
});

/* ------------------------------------------------------------------ text */
test('linesText renders one device per line, in every group', () => {
  const now = new Date(2026, 11, 12, 14, 30);
  const p = mk({ lines: { v: 2, devices: [
    { id: 'c1', kind: 'cvc', site: 'jugular', side: 'rt', size: '7Fr', at: '2026-12-12T14:30' },
    { id: 'c2', kind: 'hemovac', site: 'abdomen', pressure: 'pos', at: '2026-12-10T08:00' },
    { id: 'c3', kind: 'ett', size: '7.5', depth: '22', at: '2026-12-11' },
    { id: 'c4', kind: 'foley', size: '16', material: 'silicone' },
    { id: 'c5', kind: 'evd', site: 'head' }
  ] } });
  const s = linesText(p, now);
  assert.match(s, /CVC وداجي \(Jugular\) يمين \(Rt\) 7Fr — 12\/12 14:30, اليوم 1/);
  assert.match(s, /Hemovac بطني \(Abd\) \+ve — 10\/12 08:00, اليوم 3/);
  assert.match(s, /ETT 7\.5 mm 22 cm — 11\/12\/2026, اليوم 2/, 'a legacy date-only value prints its date');
  assert.match(s, /قسطرة بولية \(Foley\) 16 Fr سيليكون/);
  assert.match(s, /مصرف بطيني خارجي \(EVD\) رأس \(Head\)/);
  assert.equal(linesText(mk({})), '');
});

/* ------------------------------------------------------- import (backup) */
test('an old backup JSON imports through the normalization path', () => {
  const backup = JSON.parse(JSON.stringify({
    pts: [{ bed: 'ICU-7', pain: 1, lines: { cvc: { type: 'temp', vein: 'femoral', side: 'lt' }, tubes: { ngt: { on: 1, size: '12' } } } }],
    log: [{ k: 'log.import' }]
  }));
  const [p] = backup.pts.map(normalize);     // exactly what the JSON-import handler does
  assert.equal(p.lines.v, 2);
  assert.deepEqual(p.lines.devices.map(d => d.kind), ['temp', 'ngt']);
  assert.equal(p.lines.devices[0].site, 'femoral');
  assert.equal(p.lines.devices[0].side, 'lt');
  assert.equal(p.lines.devices[1].note, 'NGT/OGT');
  assert.equal(p.assess.pain.on, 1, 'legacy flags survive the import too');
});

/* ------------------------------------------------------ interactive flows */
const script = readFileSync(join(ROOT, 'HandOver.html'), 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];

function bundle(){
  const els = new Map();
  const el = () => ({
    innerHTML: '', textContent: '', value: '', style: {}, files: [], open: false,
    click(){}, remove(){}, appendChild(){}, setAttribute(){}, focus(){},
    showModal(){ this.open = true; }, close(){ this.open = false; }
  });
  const get = s => (els.has(s) ? els.get(s) : (els.set(s, el()), els.get(s)));
  const document = { documentElement: el(), querySelector: get, getElementById: get, createElement: () => el(), head: el(), body: el() };
  const store = new Map();
  const sandbox = {
    document,
    window: { scrollTo(){}, print(){} },
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    setTimeout: () => 0,
    clearTimeout: () => {},
    console
  };
  sandbox.FileReader = function (){ this.readAsText = () => { this.result = sandbox.__file; this.onload(); }; };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { filename: 'HandOver.bundle.js' });
  return { sandbox, get, run: code => vm.runInContext(code, sandbox) };
}

const seed = ({ get, sandbox }, bed) => {
  sandbox.openAdd();
  get('#a_bed').value = bed;
  get('#a_name').value = 'اختبار';
  sandbox.submitAdd();
};

test('a device can be added and edited through the built bundle', () => {
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'DEV-01');
  sandbox.devAdd('cvc');
  assert.equal(run('S.pts[0].lines.devices.length'), 1);
  run("devSet(0, 'site', 'jugular')");
  run("devSet(0, 'side', 'lt')");
  run("devSet(0, 'size', '7')");
  run("devSet(0, 'note', 'ثاني السرير')");
  const box = get('#linesbox').innerHTML;
  assert.ok(box.includes('الدخول الوريدي المركزي'), 'the vascular group is always shown');
  assert.ok(box.includes('وداجي (Jugular)'), 'the chosen site renders');
  sandbox.devDel(0);
  assert.equal(run('S.pts[0].lines.devices.length'), 0, 'delete removes the device');
});

test('the Now button stamps local time, and nothing else ever fills the date', () => {
  const ctx = bundle();
  const { sandbox, run } = ctx;
  seed(ctx, 'DEV-02');
  sandbox.devAdd('cvc');
  assert.equal(run('S.pts[0].lines.devices[0].at'), '', 'adding a device never invents a date');
  const before = new Date();
  sandbox.devNow(0);
  const after = new Date();
  const pad = x => String(x).padStart(2, '0');
  const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  assert.ok([fmt(before), fmt(after)].includes(run('S.pts[0].lines.devices[0].at')), 'the Now button uses LOCAL time');
});

test('the device editor leaves a legacy date-only value out of the time input', () => {
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'DEV-03');
  sandbox.devAdd('ett');
  run("devSet(0, 'at', '2026-01-02')");
  const box = get('#linesbox').innerHTML;
  assert.ok(box.includes('تاريخ فقط: 2026-01-02'), 'the date-only value is shown as a hint');
  const inp = box.match(/<input [^>]*type="datetime-local"[^>]*>/);
  assert.ok(inp && /value=""/.test(inp[0]), 'the time input stays empty — no invented time');
  assert.ok(box.includes('اليوم ' + devDay({ at: '2026-01-02' })), 'Day N is still computed from the date');
  run("devSet(0, 'at', '2026-01-02T09:15')");
  const full = get('#linesbox').innerHTML.match(/<input [^>]*type="datetime-local"[^>]*>/)[0];
  assert.ok(full.includes('value="2026-01-02T09:15"'), 'a full value lands in the time input');
});

test('the editor refuses to add more than 20 devices and says so', () => {
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'DEV-04');
  for (let i = 0; i < MAX_DEVICES; i++) sandbox.devAdd('piv');
  assert.equal(run('S.pts[0].lines.devices.length'), 20);
  sandbox.devAdd('cvc');
  assert.equal(run('S.pts[0].lines.devices.length'), 20, 'the 21st device is refused');
  assert.equal(get('#toast').textContent, 'الحد الأقصى 20 جهازاً.');
});

test('an old backup imports through the import handler', () => {
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  sandbox.__file = JSON.stringify({
    pts: [{ bed: 'DEV-05', lines: { cvc: { type: 'temp', vein: 'femoral' }, tubes: { ett: { on: 1, size: '8' } } } }],
    log: []
  });
  sandbox.impf({ files: [{}] });
  assert.equal(run('S.pts[0].lines.v'), 2);
  assert.equal(run('S.pts[0].lines.devices.map(d => d.kind)').join(','), 'temp,ett', 'the built bundle migrates old shapes too');
  assert.equal(run('S.pts[0].lines.devices[0].site'), 'femoral');
  assert.ok(get('#toast').textContent.length > 0, 'the import reports success');
});

test('XSS payloads in device fields are escaped in the bedside chips and on the print sheet', () => {
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'DEV-06');
  const PAY = '<img src=x onerror=alert(1)>';
  sandbox.devAdd('cvc');
  run("devSet(0, 'site', 'other')");
  run(`devSet(0, 'siteOther', ${JSON.stringify(PAY)})`);
  run(`devSet(0, 'note', ${JSON.stringify(PAY)})`);
  run(`devSet(0, 'size', '"><svg/onload')`);
  sandbox.go('bed');
  sandbox.bedStep(1);
  const chips = get('#m').innerHTML;
  assert.ok(chips.includes('&lt;img src=x onerror=alert(1)&gt;'), 'device text is HTML-escaped in the chips');
  assert.equal(chips.includes('<img'), false, 'no raw <img> may reach the bedside chips');
  run('pm = "a5"');
  sandbox.go('prn');
  const paper = get('#m').innerHTML;
  assert.ok(paper.includes('&lt;img src=x onerror=alert(1)&gt;'), 'device text is HTML-escaped on paper');
  assert.equal(paper.includes('<img'), false, 'no raw <img> may reach the print sheet');
});

/* --------------------------------------- B1-fix: default 'none' means no site */

const defaultShapedLines = () => ({
  cvc: { type: 'cvc', vein: 'none', veinOther: '', side: 'rt' },
  piv: { vein: 'none', veinOther: '', side: 'rt', note: '' },
  art: { site: 'none', side: 'rt' },
  drain: { site: 'none', note: 'x' },
  tubes: { ett: { on: 1, size: '7.5', date: '2026-10-10' }, trach: { on: 0 }, peg: { on: 0 }, ngt: { on: 0 } }
});

test("migration: an old default-shaped record keeps empty sites, never 'none'", () => {
  const d = migratePatient({ lines: defaultShapedLines() }).lines.devices;
  const cvc = d.find(x => x.kind === 'cvc');
  assert.equal(cvc.site, '', "default vein 'none' means no site");
  assert.equal(cvc.siteOther, '');
  const drain = d.find(x => x.kind === 'drain_other');
  assert.equal(drain.site, '', "default drain site 'none' means no site");
  assert.equal(drain.siteOther, '');
  assert.equal(drain.note, 'x');
  assert.ok(d.every(x => x.siteOther !== 'none'), "no device keeps siteOther 'none'");
});

test("migration: cvc vein 'picc' still maps to site 'other' + 'PICC'", () => {
  const c = migratePatient({ lines: { cvc: { type: 'cvc', vein: 'picc' } } }).lines.devices[0];
  assert.equal(c.site, 'other');
  assert.equal(c.siteOther, 'PICC');
});

test('migration: the default-shaped record migrates the same way twice', () => {
  const once = migratePatient({ lines: defaultShapedLines() });
  assert.deepEqual(migratePatient(once), once);
});

test('per-group add: a per-group select only lists that group; urinary now lists foley+suprapubic', () => {
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'DEV-07');
  run('refreshLines(0)');
  const box = get('#linesbox').innerHTML;
  const selects = [...box.matchAll(/<select id="devnew_0_([a-z]+)"[^>]*>([\s\S]*?)<\/select>/g)];
  const vals = s => [...s.matchAll(/<option value="([a-z_]+)">/g)].map(x => x[1]);
  const groups = {};
  selects.forEach(m => { groups[m[1]] = vals(m[2]); });
  // (a) no select mixes kinds from more than one group.
  selects.forEach(m => {
    const gs = new Set(vals(m[2]).map(k => DEVICE_GROUP[k]));
    assert.equal(gs.size, 1, `select ${m[1]} must list a single group`);
    assert.equal([...gs][0], m[1]);
  });
  // (c) the vascular select lists exactly its 6 kinds.
  assert.deepEqual(groups.vascular, ['cvc', 'temp', 'picc', 'midline', 'art', 'piv']);
  assert.ok(!groups.vascular.includes('hemovac') && !groups.vascular.includes('ett') && !groups.vascular.includes('foley'));
  // (b) urinary lists exactly foley+suprapubic with an add button; other stays a single button.
  assert.deepEqual(groups.urinary, ['foley', 'suprapubic']);
  assert.ok(box.includes("devAdd(document.getElementById('devnew_0_urinary').value)"), 'urinary offers an add button');
  assert.ok(box.includes("devAdd('other')"), 'other offers + Other');
  assert.ok(!('other' in groups), 'other must not render a select');
  // No stale single global select; ids are unique per patient+group.
  assert.equal(box.includes('id="devnew_0"'), false, 'the flat global select is gone');
  assert.equal(new Set(selects.map(m => m[0].match(/id="([^"]+)"/)[1])).size, selects.length, 'add-select ids are unique');
  // The urinary select offers foley first; adding via the constant literal works.
  sandbox.devAdd('suprapubic');
  sandbox.devAdd('other');
  assert.equal(run('S.pts[0].lines.devices.map(d => d.kind)').join(','), 'suprapubic,other');
});

test('per-group add: locked patient renders no add controls', () => {
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'DEV-08');
  run("S.pts[0].sig.out = { n: 'سارة', t: 'x' }; S.pts[0].sig.in = { n: 'أحمد', t: 'y' }; refreshLines(0)");
  const box = get('#linesbox').innerHTML;
  // (d) no selects, no add buttons, no cap row when read-only.
  assert.equal(box.includes('devnew_'), false, 'locked patient shows no add selects');
  assert.equal(box.includes('devAdd('), false, 'locked patient shows no add buttons');
});

test('B1-polish: sizeLabelKey covers every kind; suprapubic sanitizes; note label uses lines.devnote', () => {
  // Explicit per-kind table.
  assert.deepEqual(['ett', 'trach'].map(sizeLabelKey), ['lines.size.id', 'lines.size.id']);
  assert.equal(sizeLabelKey('piv'), 'lines.size.g');
  assert.deepEqual(['chest', 'pigtail', 'nephro', 'foley', 'suprapubic', 'ngt', 'ogt', 'peg'].map(sizeLabelKey),
    Array(8).fill('lines.size.fr'));
  assert.deepEqual(['cvc', 'temp', 'picc', 'midline', 'art', 'hemovac', 'jp', 'evd', 'drain_other', 'other'].map(sizeLabelKey),
    Array(10).fill('lines.size'));
  // Every catalog kind resolves to one of the four keys.
  DEVICE_KINDS.forEach(k => assert.ok(['lines.size', 'lines.size.id', 'lines.size.g', 'lines.size.fr'].includes(sizeLabelKey(k)), k));
  // Suprapubic: listed after foley in urinary, unit Fr, no site/side, material foley-only.
  assert.deepEqual(DEVICE_KINDS.filter(k => DEVICE_GROUP[k] === 'urinary'), ['foley', 'suprapubic']);
  assert.equal(DEVICE_UNIT.suprapubic, 'Fr');
  const sp = sanitizeDevice({ kind: 'suprapubic', site: 'x', side: 'rt', size: '14', material: 'silicone', pressure: 'pos', depth: '1', note: 'n' });
  assert.equal(sp.kind, 'suprapubic');
  assert.equal(sp.size, '14');
  assert.equal(sp.note, 'n');
  assert.equal(sp.site, 'other', 'a stray site on a siteless kind sanitizes to other');
  assert.equal(sp.siteOther, 'x', 'the stray value is kept as siteOther (data-preserving)');
  assert.equal(sp.side, '');
  assert.equal(sp.material, '');
  assert.equal(sp.pressure, '');
  assert.equal(sp.depth, '');
  // i18n: new keys resolve in both languages.
  for (const l of ['ar', 'en']){
    setLang(l);
    assert.notEqual(t('lines.size.id'), 'lines.size.id');
    assert.notEqual(t('lines.size.g'), 'lines.size.g');
    assert.notEqual(t('lines.size.fr'), 'lines.size.fr');
    assert.notEqual(t('lines.k.suprapubic'), 'lines.k.suprapubic');
    assert.notEqual(t('lines.devnote'), 'lines.devnote');
  }
  setLang('ar');
  // Device note label uses lines.devnote (not the bottom-textarea lines.note).
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'DEV-10');
  sandbox.devAdd('cvc');
  run('refreshLines(0)');
  const box = get('#linesbox').innerHTML;
  assert.ok(box.includes('<span>ملاحظة</span>'), 'per-device note input is labelled Note');
  const card = get('#linesbox').innerHTML.split('<div class="subgrp"')[1].split('<div class="lineg">')[0];
  assert.ok(card && !card.includes('خطوط أخرى / ملاحظات'), 'the card does not reuse the bottom-textarea label');
  assert.ok(box.includes('خطوط أخرى / ملاحظات'), 'the bottom textarea keeps its lines.note label');
});

test('per-group add: a hostile note/siteOther still renders escaped', () => {
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'DEV-09');
  const PAY = '<img src=x onerror=alert(1)>';
  sandbox.devAdd('cvc');
  run("devSet(0, 'site', 'other')");
  run(`devSet(0, 'siteOther', ${JSON.stringify(PAY)})`);
  run(`devSet(0, 'note', ${JSON.stringify(PAY)})`);
  run('refreshLines(0)');
  // (e) editor cards escape user text too.
  const box = get('#linesbox').innerHTML;
  assert.ok(box.includes('&lt;img src=x onerror=alert(1)&gt;'), 'editor HTML-escapes device text');
  assert.equal(box.includes('<img'), false, 'no raw <img> may reach the editor');
});

test('B1-clean: size boxes are plain (no placeholder) with unit labels; lines.size is defined once per language', () => {
  setLang('ar');
  const ctx = bundle();
  const { sandbox, get, run } = ctx;
  seed(ctx, 'DEV-11');
  for (const k of ['piv', 'chest', 'ett', 'foley']) sandbox.devAdd(k);
  run('refreshLines(0)');
  const box = get('#linesbox').innerHTML;
  // No size input in any device card carries a placeholder attribute.
  assert.equal(box.includes('placeholder'), false, 'device cards show no placeholder');
  // The labels above the plain boxes still carry the units.
  assert.ok(box.includes('المقياس (G)'), 'PIV label keeps Gauge (G)');
  assert.ok(box.includes('الحجم (Fr)'), 'chest/foley labels keep Size (Fr)');
  assert.ok(box.includes('الحجم — القطر الداخلي (مم)'), 'ETT label keeps Size — ID (mm)');
  // 'lines.size' is defined exactly once per language (no duplicates).
  const src = readFileSync(join(ROOT, 'src', 'i18n.js'), 'utf8');
  for (const lang of ['ar', 'en']){
    const block = src.split(lang + ': {')[1].split('},')[0];
    const hits = block.match(/'lines\.size':/g) || [];
    assert.equal(hits.length, 1, `${lang} defines lines.size exactly once`);
  }
});
