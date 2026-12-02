// assessment.test.js — B3: BP, oxygen, fluids, neuro and nutrition.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { build } from '../build.mjs';
import {
  O2_DEVICES, FLUID_TYPES, SPECIAL_FLUIDS, GCS_E, GCS_V, GCS_M, GCS_SUFFIXES,
  RASS_LEVELS, DIET_TYPES, VITALS, REQ, migratePatient, gcsTotal, assessText, bpText, mk
} from '../src/core.js';
import { dict, setLang } from '../src/i18n.js';
import { normalize } from '../src/store.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UI_SRC = readFileSync(join(ROOT, 'src', 'ui.js'), 'utf8');
const bundleMatch = readFileSync(join(ROOT, 'HandOver.html'), 'utf8').match(/<script>([\s\S]*)<\/script>/);
assert.ok(bundleMatch, 'bundle must contain an inline <script>');
const SCRIPT = bundleMatch[1];

function bundle(){
  const els = new Map();
  const el = () => ({
    innerHTML: '', textContent: '', value: '', style: {}, files: [], open: false, checked: false,
    click(){}, remove(){}, appendChild(){}, setAttribute(){}, focus(){},
    showModal(){ this.open = true; }, close(){ this.open = false; }
  });
  const get = s => els.has(s) ? els.get(s) : (els.set(s, el()), els.get(s));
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
  vm.runInNewContext(SCRIPT, sandbox, { filename: 'HandOver.bundle.js' });
  return { sandbox, get, run: code => vm.runInContext(code, sandbox) };
}

function seed(ctx, overrides = {}){
  const source = JSON.stringify({ bed: 'B3-TEST', name: 'Fake Patient', ...overrides });
  ctx.run(`S.pts = [migratePatient(${source})]; sel = 0; st = 0; pm = 'a4'; pf = 'all'; R();`);
}

test('B3 exports the approved catalogs without changing vitals or required fields', () => {
  assert.deepEqual(O2_DEVICES, ['', 'room_air', 'nasal_cannula', 'simple_mask', 'nrb', 'venturi', 'hfnc', 'niv', 'vent']);
  assert.deepEqual(FLUID_TYPES, ['', 'ns', 'rl', 'd5w', 'd5ns', 'd5_half_ns', 'iso_bicarb', 'hts', 'other']);
  assert.deepEqual(SPECIAL_FLUIDS, ['iso_bicarb', 'hts']);
  assert.deepEqual(GCS_E, ['', '4', '3', '2', '1']);
  assert.deepEqual(GCS_V, ['', '5', '4', '3', '2', '1']);
  assert.deepEqual(GCS_M, ['', '6', '5', '4', '3', '2', '1']);
  assert.deepEqual(GCS_SUFFIXES, ['', 'T', 'C']);
  assert.deepEqual(RASS_LEVELS, ['', '+4', '+3', '+2', '+1', '0', '-1', '-2', '-3', '-4', '-5']);
  assert.deepEqual(DIET_TYPES, ['', 'npo', 'clear_liq', 'full_liq', 'soft', 'regular', 'diabetic', 'low_na', 'renal', 'enteral', 'tpn']);
  assert.deepEqual(VITALS, ['hr', 'bp', 'rr', 'spo2', 'temp']);
  assert.deepEqual(REQ, ['name', 'age', 'mrn', 'dx', 'code', 'allergy', 'hr', 'bp', 'rr', 'spo2', 'temp', 'tasks', 'call']);
});

test('B3 migration splits BP and upgrades legacy assessment flags idempotently', () => {
  const once = migratePatient({
    bp: '120.', dbp: '80 mmHg', wound: 1,
    assess: {
      pain: { on: 1, note: '  local  ' }, resp: 1, fluid: 0,
      neuro: { on: 1, note: '  observed  ' }, nutr: 1
    }
  });
  assert.equal(once.bp, '120');
  assert.equal(once.dbp, '80');
  assert.equal(once.assess.pain.note, 'local');
  assert.equal(once.assess.wound.on, 1, 'legacy top-level flag survives');
  assert.deepEqual(once.assess.resp, { on: 1, device: '', flow: '', note: '' });
  assert.deepEqual(once.assess.fluid, { on: 0, type: '', rate: '', special: 0, htsPct: '', note: '' });
  assert.equal(once.assess.neuro.note, 'observed');
  assert.deepEqual(once.assess.nutr, { on: 1, diet: '', note: '' });
  assert.deepEqual(migratePatient(once), once);
  assert.deepEqual(normalize(once), once);
});

test('B3 BP migration accepts object and top-level aliases and strips trailing dots', () => {
  const object = migratePatient({ bp: { sys: '1.2.3', dia: '80.' } });
  assert.equal(object.bp, '1.23');
  assert.equal(object.dbp, '80');
  const objectAliases = migratePatient({ bp: { sbp: '110.', dbp: '70.' } });
  assert.equal(objectAliases.bp, '110');
  assert.equal(objectAliases.dbp, '70');
  const top = migratePatient({ sbp: '130.', dbp: '90.' });
  assert.equal(top.bp, '130');
  assert.equal(top.dbp, '90');
  assert.equal('sbp' in top, false);
  const topDia = migratePatient({ sbp: '125', dia: '75.' });
  assert.equal(topDia.dbp, '75');
  assert.equal(migratePatient({ bp: '120', dbp: '.' }).dbp, '');
  assert.equal(bpText(mk({})), '');
  assert.equal(bpText(mk({ bp: '120' })), '120');
  assert.equal(bpText(mk({ bp: '120', dbp: '80' })), '120/80');
});

test('B3 sanitizes assessment enums, numeric fields and notes', () => {
  const p = migratePatient({ assess: {
    resp: { on: 1, device: 'nasal_cannula', flow: '2.5 L/min', note: '  oxygen  ' },
    fluid: { on: 1, type: 'hts', rate: '50mL/hr', special: 0, htsPct: '3%' },
    neuro: { on: 1, gcsE: '4', gcsV: '5', gcsM: '6', gcsSuffix: 'T', rass: '-2' },
    nutr: { on: 1, diet: 'renal' }
  } }).assess;
  assert.equal(p.resp.device, 'nasal_cannula');
  assert.equal(p.resp.flow, '2.5');
  assert.equal(p.resp.note, 'oxygen');
  assert.equal(p.fluid.rate, '50');
  assert.equal(p.fluid.htsPct, '3');
  assert.equal(p.fluid.special, 0, 'manual untick survives load');
  assert.equal(p.neuro.gcsSuffix, 'T');
  assert.equal(p.neuro.rass, '-2');
  assert.equal(p.nutr.diet, 'renal');

  const bad = migratePatient({ assess: {
    resp: { device: 'unknown', flow: '1234567890123' },
    fluid: { type: 'ns', rate: 'bad', htsPct: '3', special: 0 },
    neuro: { gcsE: 4, gcsV: '0', gcsM: '7', gcsSuffix: 'NT', rass: '+5' },
    nutr: { diet: 'unknown', note: ' ' + 'n'.repeat(205) + ' ' }
  } }).assess;
  assert.equal(bad.resp.device, '');
  assert.equal(bad.resp.flow, '1234567890');
  assert.equal(bad.fluid.rate, '');
  assert.equal(bad.fluid.htsPct, '', 'HTS percentage is cleared for other fluid types');
  assert.deepEqual([bad.neuro.gcsE, bad.neuro.gcsV, bad.neuro.gcsM, bad.neuro.gcsSuffix, bad.neuro.rass], ['', '', '', '', '']);
  assert.equal(bad.nutr.diet, '');
  assert.equal(bad.nutr.note.length, 200);
});

test('gcsTotal requires valid E/V/M strings and treats T/C as annotations only', () => {
  assert.equal(gcsTotal({}), null);
  assert.equal(gcsTotal({ gcsE: '4', gcsV: '5' }), null);
  assert.equal(gcsTotal({ gcsE: 4, gcsV: '5', gcsM: '6' }), null);
  assert.equal(gcsTotal({ gcsE: '0', gcsV: '5', gcsM: '6' }), null);
  assert.deepEqual(gcsTotal({ gcsE: '1', gcsV: '1', gcsM: '1' }), { score: 3, suffix: '', text: '3' });
  assert.deepEqual(gcsTotal({ gcsE: '4', gcsV: '5', gcsM: '6' }), { score: 15, suffix: '', text: '15' });
  assert.deepEqual(gcsTotal({ gcsE: '4', gcsV: '5', gcsM: '6', gcsSuffix: 'T' }), { score: 15, suffix: 'T', text: '15T' });
  assert.deepEqual(gcsTotal({ gcsE: '2', gcsV: '3', gcsM: '4', gcsSuffix: 'C' }), { score: 9, suffix: 'C', text: '9C' });
  assert.deepEqual(gcsTotal({ gcsE: '2', gcsV: '3', gcsM: '4', gcsSuffix: 'NT' }), { score: 9, suffix: '', text: '9' });
});

test('assessment handlers auto-enable, clean numerics and apply special-fluid rules', () => {
  const ctx = bundle();
  const { sandbox } = ctx;
  seed(ctx);
  sandbox.assessSet(0, 'resp', 'device', 'hfnc');
  assert.equal(ctx.run('S.pts[0].assess.resp.on'), 1);
  assert.equal(ctx.run('S.pts[0].assess.resp.device'), 'hfnc');
  const flow = { value: '1.2.3 L/min' };
  sandbox.assessNum(0, 'resp', 'flow', flow);
  assert.equal(flow.value, '1.23');
  assert.equal(ctx.run('S.pts[0].assess.resp.flow'), '1.23');
  sandbox.ENT(0, 'assess.resp.on', 0);
  sandbox.assessNum(0, 'resp', 'flow', { value: '2' });
  assert.equal(ctx.run('S.pts[0].assess.resp.on'), 1, 'numeric entry re-enables the flag');

  sandbox.assessSet(0, 'fluid', 'type', 'iso_bicarb');
  assert.equal(ctx.run('S.pts[0].assess.fluid.on'), 1);
  assert.equal(ctx.run('S.pts[0].assess.fluid.special'), 1);
  sandbox.assessSet(0, 'fluid', 'special', 0);
  sandbox.assessNum(0, 'fluid', 'rate', { value: '75 mL/hr' });
  assert.equal(ctx.run('S.pts[0].assess.fluid.rate'), '75');
  assert.equal(ctx.run('S.pts[0].assess.fluid.special'), 0);
  ctx.run('S.pts[0] = normalize(S.pts[0])');
  assert.equal(ctx.run('S.pts[0].assess.fluid.special'), 0, 'manual untick survives normalization');
  sandbox.assessSet(0, 'fluid', 'type', 'hts');
  assert.equal(ctx.run('S.pts[0].assess.fluid.special'), 1);
  sandbox.assessNum(0, 'fluid', 'htsPct', { value: '3%' });
  assert.equal(ctx.run('S.pts[0].assess.fluid.htsPct'), '3');
  sandbox.assessSet(0, 'fluid', 'type', 'ns');
  assert.equal(ctx.run('S.pts[0].assess.fluid.htsPct'), '');
  assert.equal(ctx.run('S.pts[0].assess.fluid.special'), 1, 'auto-special never turns itself off');
});

test('BP handlers preserve typing, write cleaned values and commit vts on change', () => {
  const ctx = bundle();
  const { sandbox } = ctx;
  seed(ctx);
  const bp = { value: '120.' };
  sandbox.vitalNum(0, 'bp', bp);
  assert.equal(bp.value, '120.');
  assert.equal(ctx.run('S.pts[0].bp'), '120.');
  assert.equal(ctx.run('S.pts[0].vts'), 0, 'typing does not commit vitals');
  sandbox.EC(0, 'bp');
  assert.ok(ctx.run('S.pts[0].vts') > 0);
  const dbp = { value: '8.0. mmHg' };
  sandbox.vitalNum(0, 'dbp', dbp);
  assert.equal(dbp.value, '8.0');
  assert.equal(ctx.run('S.pts[0].dbp'), '8.0');
  ctx.run('S.pts[0].vts = 0');
  sandbox.EC(0, 'dbp');
  assert.ok(ctx.run('S.pts[0].vts') > 0, 'DBP commit updates vts');
  ctx.run('S.pts[0] = normalize(S.pts[0])');
  assert.equal(ctx.run('S.pts[0].bp'), '120', 'load/sanitize strips the trailing dot');
});

test('B3 renders second rows, conditional HTS, RASS chart and locked controls', () => {
  const ctx = bundle();
  const { sandbox, get } = ctx;
  seed(ctx, {
    bp: '120', dbp: '80',
    assess: {
      resp: { on: 1, device: 'nasal_cannula', flow: '2' },
      fluid: { on: 1, type: 'ns', rate: '75' },
      neuro: { on: 1, gcsE: '4', gcsV: '5', gcsM: '6', gcsSuffix: 'C', rass: '-1' },
      nutr: { on: 1, diet: 'regular' }
    }
  });
  const arBox = ctx.run('assessHTML(0)');
  assert.ok(arBox.includes('<span>جهاز الأكسجين</span><select'));
  const arDialog = ctx.run('rassDialogHTML()');
  assert.equal((arDialog.match(/<tr><td><b>/g) || []).length, 10);
  assert.ok(arDialog.includes(dict.ar['a.neuro.rd.-1']));
  sandbox.switchLang('en');
  const report = ctx.run('V.rep()');
  for (const k of ['bp', 'dbp']){
    const input = report.match(new RegExp(`<input id="f_${k}_0"[^>]*>`));
    assert.ok(input, `${k} input exists`);
    assert.ok(input[0].includes('type="text"'));
    assert.ok(input[0].includes('inputmode="decimal"'));
    assert.equal(input[0].includes('placeholder='), false);
  }
  const box = ctx.run('assessHTML(0)');
  const rows = box.split('<div class="lineg-b"').slice(1).map(s => s.split('</div>')[0]);
  assert.equal(rows.length, 4);
  rows.forEach(row => assert.equal(row.includes('placeholder='), false, 'new second-row controls have no placeholders'));
  assert.ok(box.includes('<span>Oxygen device</span><select'));
  assert.ok(box.includes('<span>Flow (L/min)</span><input'));
  assert.ok(box.includes('<span>Fluid type</span><select'));
  assert.ok(box.includes('<span>Diet</span><select'));
  assert.ok(box.includes('<span class="vit-v">15C</span>'));
  assert.equal(box.includes('HTS %'), false, 'HTS percentage is hidden for NS');
  sandbox.assessSet(0, 'fluid', 'type', 'hts');
  assert.ok(get('#assessbox').innerHTML.includes('HTS %'));
  sandbox.assessSet(0, 'fluid', 'type', 'ns');
  assert.equal(get('#assessbox').innerHTML.includes('HTS %'), false);

  const dialog = ctx.run('rassDialogHTML()');
  assert.ok(dialog.includes('<dialog id="rass_dlg"'));
  assert.ok(dialog.includes(dict.en['a.neuro.rd.-1']));
  assert.equal((dialog.match(/<tr><td><b>/g) || []).length, 10);
  RASS_LEVELS.filter(Boolean).forEach(r => assert.ok(dialog.includes(`<tr><td><b>${r}</b></td>`), `RASS row ${r}`));
  assert.ok(dialog.includes('<button type="button" class="b" onclick="rassClose()">'));

  ctx.run("S.pts[0].sig = { out: { n: 'Fake A', t: 'x' }, in: { n: 'Fake B', t: 'y' } }");
  const lockedBox = ctx.run('assessHTML(0)');
  const controls = [...lockedBox.matchAll(/<(input|select)[^>]*>/g)].map(m => m[0]);
  assert.ok(controls.length > 0);
  controls.forEach(ctrl => assert.ok(ctrl.includes('disabled'), `locked control: ${ctrl}`));
  const chart = lockedBox.match(/<button[^>]*onclick="rassChart\(\)"[^>]*>/);
  assert.ok(chart && !chart[0].includes('disabled'), 'read-only RASS reference stays enabled');
  const lockedReport = ctx.run('V.rep()');
  for (const k of ['bp', 'dbp']) assert.ok(lockedReport.match(new RegExp(`<input id="f_${k}_0"[^>]*>`))[0].includes('disabled'));
  const before = ctx.run('S.pts[0].assess.resp.device');
  sandbox.assessSet(0, 'resp', 'device', 'vent');
  assert.equal(ctx.run('S.pts[0].assess.resp.device'), before);
  sandbox.rassChart();
  assert.equal(get('#rass_dlg').open, true);
  sandbox.rassClose();
  assert.equal(get('#rass_dlg').open, false);
});

test('assessment summaries, bedside and A5 include B3 details and escape notes', () => {
  const payload = '<img src=x onerror=alert(1)>';
  const source = {
    bp: '120', dbp: '80',
    assess: {
      resp: { on: 1, device: 'nasal_cannula', flow: '2', note: payload },
      fluid: { on: 1, type: 'hts', rate: '50', special: 1, htsPct: '3' },
      neuro: { on: 1, gcsE: '4', gcsV: '5', gcsM: '6', gcsSuffix: 'T', rass: '-2' },
      nutr: { on: 1, diet: 'enteral', note: 'Fake diet note' }
    }
  };
  setLang('en');
  const text = assessText(migratePatient(source));
  for (const expected of ['Nasal cannula 2 L/min', 'Hypertonic saline (HTS) 50 mL/hr (3%) [Special]', 'GCS 15T RASS -2', 'Enteral (Fake diet note)', payload])
    assert.ok(text.includes(expected), expected);

  const ctx = bundle();
  const { sandbox, get } = ctx;
  seed(ctx, source);
  sandbox.switchLang('en');
  sandbox.go('bed', 0);
  sandbox.bedStep(2);
  const bedside = get('#m').innerHTML;
  assert.ok(bedside.includes('120/80'));
  assert.ok(bedside.includes('mmHg'));
  ctx.run("pm = 'a5'");
  sandbox.go('prn');
  const a5 = get('#m').innerHTML;
  assert.ok(a5.includes('BP 120/80 mmHg'));
  for (const output of [bedside, a5]){
    for (const expected of ['Nasal cannula', '2 L/min', 'Hypertonic saline (HTS)', '50 mL/hr', '(3%)', '[Special]', 'GCS 15T', 'RASS -2', 'Enteral'])
      assert.ok(output.includes(expected), expected);
    assert.ok(output.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.equal(output.includes('<img'), false);
  }
  setLang('ar');
});

test('B3 i18n covers every catalog and RASS row in Arabic and English', () => {
  const keys = ['f.sbp', 'f.dbp', 'a.o2.device', 'a.o2.flow', 'a.fl.type', 'a.fl.rate', 'a.fl.special', 'a.fl.htsPct',
    'a.neuro.gcsE', 'a.neuro.gcsV', 'a.neuro.gcsM', 'a.neuro.gcsSuffix', 'a.neuro.gcsTotal', 'a.neuro.rass',
    'a.neuro.rassChart', 'a.neuro.rassTitle', 'a.neuro.rassScore', 'a.neuro.rassTerm', 'a.neuro.rassDesc', 'a.neuro.rassClose', 'a.nutr.diet'];
  O2_DEVICES.filter(Boolean).forEach(x => keys.push('a.o2.d.' + x));
  FLUID_TYPES.filter(Boolean).forEach(x => keys.push('a.fl.t.' + x));
  GCS_E.filter(Boolean).forEach(x => keys.push('a.neuro.e.' + x));
  GCS_V.filter(Boolean).forEach(x => keys.push('a.neuro.v.' + x));
  GCS_M.filter(Boolean).forEach(x => keys.push('a.neuro.m.' + x));
  GCS_SUFFIXES.filter(Boolean).forEach(x => keys.push('a.neuro.suf.' + x));
  RASS_LEVELS.filter(Boolean).forEach(x => keys.push('a.neuro.r.' + x, 'a.neuro.rd.' + x));
  DIET_TYPES.filter(Boolean).forEach(x => keys.push('a.nutr.d.' + x));
  for (const lang of ['ar', 'en']) for (const key of keys) assert.ok(dict[lang][key], `${lang}:${key}`);
  assert.equal(dict.en['f.sbp'], 'Systolic BP (mmHg)');
  assert.equal(dict.en['f.dbp'], 'Diastolic BP (mmHg)');
  assert.equal(dict.ar['f.sbp'], 'الضغط الانقباضي (mmHg)');
  assert.equal(dict.ar['f.dbp'], 'الضغط الانبساطي (mmHg)');
});

test('B3 inline handlers contain only numeric indices, constant fields and element references', () => {
  const sourceHits = [...UI_SRC.matchAll(/\bon[a-z]+\s*=\s*"[^"]*"/gi)].map(m => m[0])
    .filter(h => /\b(?:vitalNum|assessSet|assessNum|rassChart|rassClose)\(/.test(h));
  assert.ok(sourceHits.length > 0);
  sourceHits.forEach(h => assert.equal(h.includes('${esc('), false, h));

  const ctx = bundle();
  seed(ctx, { assess: { resp: { on: 1, note: '<img src=x>' }, fluid: { on: 1, type: 'hts' } } });
  const rendered = ctx.run("bpInput(0, 'bp', t('f.sbp')) + bpInput(0, 'dbp', t('f.dbp')) + assessHTML(0) + rassDialogHTML()");
  const handlers = [...rendered.matchAll(/\son[a-z]+="([^"]*)"/g)].map(m => m[1])
    .filter(h => /^(?:vitalNum|assessSet|assessNum|rassChart|rassClose)\(/.test(h));
  const patterns = [
    /^vitalNum\(0,'(?:bp|dbp)',this\)$/,
    /^assessSet\(0,'(?:resp|fluid|neuro|nutr)','[a-zA-Z]+',this(?:\.value|\.checked \? 1 : 0)\)$/,
    /^assessNum\(0,'(?:resp|fluid)','(?:flow|rate|htsPct)',this\)$/,
    /^rass(?:Chart|Close)\(\)$/
  ];
  assert.ok(handlers.length > 0);
  handlers.forEach(h => {
    assert.ok(patterns.some(re => re.test(h)), h);
    assert.equal(h.includes('esc('), false);
    assert.equal(h.includes('<img'), false);
  });
});

test('B3 keeps frozen CSS and HandOver.html equals a fresh build', () => {
  const css = readFileSync(join(ROOT, 'src', 'styles.css'), 'utf8');
  assert.equal(createHash('sha256').update(css).digest('hex').slice(0, 16), '37cfb016cd90a210');
  const html = build();
  assert.equal(readFileSync(join(ROOT, 'HandOver.html'), 'utf8'), html);
});
