// ui.js — rendering and interactions. Functions used by inline HTML handlers must
// stay top-level so they remain global in the bundled classic script.
import { NU, esc, ts, news, nb, bd, pct, check, dc, locked, mk, VITALS, NEWS_ALERT, isoLabel, MED_CATS, ASSESS_KEYS, RECO_KEYS, DEVICE_KINDS, DEVICE_GROUPS, DEVICE_GROUP, DEVICE_SITES, DEVICE_SIDE, DEVICE_PRESSURE, DEVICE_MATERIAL, DEVICE_DEPTH, DEVICE_UNIT, DEVICE_FIELDS, MAX_DEVICES, emptyDevice, sanitizeDevice, migrateLines, atDate, devDay, devHue, devText, kindLabel, groupLabel, siteLabel, sizeLabelKey, legacyLineItems, medsText, linesText, medCatLabel, DOSE_UNITS, RATE_UNITS, HIGH_ALERT, MED_SUGGEST, MAX_MED_GROUPS, MAX_MED_ITEMS, emptyMed, sanitizeMed, sanitizeMeds, cleanNum, isHighAlert, medItemText, O2_DEVICES, FLUID_TYPES, SPECIAL_FLUIDS, GCS_E, GCS_V, GCS_M, GCS_SUFFIXES, RASS_LEVELS, DIET_TYPES, gcsTotal, sanitizeAssessItem, assessStruct, assessText, bpText } from './core.js';
import { S, U, save, log, normalize, STORE_KEY } from './store.js';
import { $, toast } from './dom.js';
import { t, getLang, setLang, isRTL, LANG_KEY } from './i18n.js';

// UI state — also mutated by inline handlers, so kept as top-level bindings.
export let tab = 'dash', sel = 0, st = 0, pf = 'all', pm = 'a4', q = '';
const edited = {};

const TABS = [['dash', 'nav.dash'], ['pts', 'nav.pts'], ['rep', 'nav.rep'], ['bed', 'nav.bed'], ['prn', 'nav.prn'], ['aud', 'nav.aud']];
const codeOpts = () => [['', '—'], ['Full Code', 'Full Code'], ['DNR', 'DNR'], ['DNI', 'DNI']];
const isoOpts = () => [['لا يوجد', t('iso.none')], ['عزل تماسي', t('iso.contact')], ['عزل رذاذي', t('iso.droplet')], ['عزل هوائي', t('iso.airborne')]];

/* ------------------------------------------------------------------ navigation */
export function go(tabKey, i){
  tab = tabKey;
  if (i !== undefined){ sel = i; st = 0; }
  R();
}

// Bedside round is a 4-step SBAR walk; clamped so the buttons can pass st±1.
export function bedStep(n){
  st = Math.max(0, Math.min(3, n));
  R();
}

// Apply language + direction to the static shell.
export function applyLang(){
  const d = document.documentElement;
  d.lang = getLang();
  d.dir = isRTL() ? 'rtl' : 'ltr';
  const set = (id, text) => { const e = $('#' + id); if (e) e.textContent = text; };
  set('appTitle', t('app.title'));
  set('usrlab', t('app.user'));
  set('skiplink', t('app.skip'));
  const usr = $('#usr'); if (usr && usr.setAttribute) usr.setAttribute('aria-label', t('app.userAria'));
  const nav = $('#nav'); if (nav && nav.setAttribute) nav.setAttribute('aria-label', t('app.navAria'));
  const la = $('#lang-ar'), le = $('#lang-en');
  if (la) la.className = getLang() === 'ar' ? 'on' : '';
  if (le) le.className = getLang() === 'en' ? 'on' : '';
}

export function switchLang(l){
  if (l === getLang()) return;
  setLang(l);
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(LANG_KEY, l); } catch (e){ /* ignore */ }
  const sv = $('#sv'); if (sv) sv.textContent = t('status.ready');
  log('log.switchLang');
  R();
}

export function R(){
  applyLang();
  const usr = $('#usr');
  if (usr) usr.innerHTML = NU.map(n => `<option ${n === U ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const nav = $('#nav');
  if (nav) nav.innerHTML = TABS.map(([k, key]) =>
    `<button type="button" role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" onclick="go('${k}')">${esc(t(key))}</button>`).join('');
  const m = $('#m');
  if (m) m.innerHTML = V[tab]();
  const dlg = $('#adddlg');
  if (dlg) dlg.innerHTML = addDialogHTML();
  window.scrollTo(0, 0);
}

/* ----------------------------------------------------------------- field widgets */
export function F(i, k, l, o = {}){
  const p = S.pts[i], dis = locked(p) ? 'disabled' : '', id = `f_${k}_${i}`;
  const req = o.req ? 'req' : '';
  const reqAttr = o.req ? ' required aria-required="true"' : '';
  let inp;
  if (o.sel){
    const opts = o.sel.map(x => Array.isArray(x) ? x : [x, x]);
    inp = `<select id="${id}" ${dis}${reqAttr} class="${dc(p, k).trim()}" onchange="E(${i},'${k}',this.value)">${opts.map(([v, lb]) => `<option value="${esc(v)}" ${String(p[k]) === String(v) ? 'selected' : ''}>${esc(lb)}</option>`).join('')}</select>`;
  } else if (o.ta){
    inp = `<textarea id="${id}" ${dis}${reqAttr} class="${dc(p, k).trim()}" oninput="E(${i},'${k}',this.value)">${esc(p[k])}</textarea>`;
  } else {
    inp = `<input id="${id}" ${dis}${reqAttr} type="${o.t || 'text'}"${o.t === 'number' ? ' inputmode="decimal"' : ''} value="${esc(p[k])}" oninput="E(${i},'${k}',this.value)"${VITALS.includes(k) ? ` onchange="EC(${i},'${k}')"` : ''}>`;
  }
  return `<div class="${req}"><label for="${id}">${esc(l)}</label>${inp}</div>`;
}

export function C(i, k, l){
  const p = S.pts[i], id = `c_${k}_${i}`;
  return `<label class="ck" for="${id}"><input id="${id}" type="checkbox" ${p[k] ? 'checked' : ''} ${locked(p) ? 'disabled' : ''} onchange="E(${i},'${k}',this.checked ? 1 : 0)">${esc(l)}</label>`;
}

// Systolic / Diastolic BP inputs (B3): text + decimal, cleaned on input,
// commit snapshot + vts on change. `bp` stays required (blocking).
function bpInput(i, k, label){
  const p = S.pts[i], id = `f_${k}_${i}`, dis = locked(p) ? 'disabled' : '';
  const req = k === 'bp' ? 'req' : '';
  const reqAttr = k === 'bp' ? ' required aria-required="true"' : '';
  return `<div class="${req}"><label for="${id}">${esc(label)}</label>`
    + `<input id="${id}" ${dis}${reqAttr} type="text" inputmode="decimal" class="${dc(p, k).trim()}" value="${esc(p[k])}" oninput="vitalNum(${i},'${k}',this)" onchange="EC(${i},'${k}')"></div>`;
}

/* --------------------------------------------------------------------- editing */
export function E(i, k, v){
  const p = S.pts[i];
  if (locked(p)) return;
  p[k] = v;
  if (VITALS.includes(k)){
    const e = $('#nw');
    if (e) e.innerHTML = nb(p);
  }
  if (!edited[p.bed]){ edited[p.bed] = 1; log('log.edit', p); }
  else save();
}

// Commit a vitals snapshot when the field is committed (onchange), not per keystroke.
export function EC(i, k){
  const p = S.pts[i];
  if (locked(p)) return;
  p.vts = Date.now();
  pushSnap(p);
  save();
}

// Numeric vitals input (bp / dbp): keep digits and one dot, write the cleaned
// value back into the element (preserve focus), refresh the NEWS badge for SBP.
export function vitalNum(i, k, el){
  const p = S.pts[i];
  if (locked(p)) return;
  const v = cleanNum(el && 'value' in el ? el.value : el);
  p[k] = v;
  if (el && 'value' in el && el.value !== v) el.value = v;
  if (VITALS.includes(k)){ const e = $('#nw'); if (e) e.innerHTML = nb(p); }
  if (!edited[p.bed]){ edited[p.bed] = 1; log('log.edit', p); } else save();
}

/* ------------------------------------------- structured (categorized) inputs */
function setPath(o, path, v){ const ks = path.split('.'); let c = o; for (let j = 0; j < ks.length - 1; j++){ if (c[ks[j]] == null || typeof c[ks[j]] !== 'object') c[ks[j]] = {}; c = c[ks[j]]; } c[ks[ks.length - 1]] = v; }
const medCatKey = c => MED_CATS.includes(c) ? t('med.cat.' + c) : null;
const selOpts = (pairs, cur) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(l)}</option>`).join('');

// Critical medications: dynamic, per-category groups with add/remove rows.
// First row of each item (name input + ✕ button) is unchanged; the second row
// holds dose / unit / volume / rate / high-alert / note (same markup as device cards).
function medsHTML(i){
  const p = S.pts[i], L = locked(p), gs = p.meds || [];
  const mini = (lbl, ctrl) => `<label class="mini"><span>${esc(lbl)}</span>${ctrl}</label>`;
  const unitOpts = (pairs, cur) => pairs.map(u => `<option value="${esc(u)}" ${u === cur ? 'selected' : ''}>${esc(u === '' ? '—' : u)}</option>`).join('');
  const itemRow = (m, gi, ri) => {
    const dis = L ? 'disabled' : '';
    return `<div class="row" style="margin:3px 0">
      <input value="${esc(m.name)}" placeholder="${esc(t('med.placeholder'))}" list="medlist_${i}" ${dis} oninput="medSet(${i},${gi},${ri},'name',this)">
      <button type="button" class="b g" ${dis} aria-label="${esc(t('med.removeRow'))}" onclick="medRowDel(${i},${gi},${ri})">✕</button></div>
    <div class="lineg-b" style="margin:0 0 3px">
      ${mini(t('med.dose'), `<input ${dis} type="text" inputmode="decimal" value="${esc(m.dose)}" oninput="medSet(${i},${gi},${ri},'dose',this)">`)}
      ${mini(t('med.doseUnit'), `<select ${dis} onchange="medSet(${i},${gi},${ri},'doseUnit',this)">${unitOpts(DOSE_UNITS, m.doseUnit)}</select>`)}
      ${mini(t('med.ml'), `<input ${dis} type="text" inputmode="decimal" value="${esc(m.ml)}" oninput="medSet(${i},${gi},${ri},'ml',this)">`)}
      ${mini(t('med.rate'), `<input ${dis} type="text" inputmode="decimal" value="${esc(m.rate)}" oninput="medSet(${i},${gi},${ri},'rate',this)">`)}
      ${mini(t('med.rateUnit'), `<select ${dis} onchange="medSet(${i},${gi},${ri},'rateUnit',this)">${unitOpts(RATE_UNITS, m.rateUnit)}</select>`)}
      <label class="mini"><span>${esc(t('med.ha'))}</span><input ${dis} type="checkbox" ${m.hi ? 'checked' : ''} onchange="medSet(${i},${gi},${ri},'hi',this)"></label>
      ${mini(t('med.note'), `<input ${dis} maxlength="100" value="${esc(m.note)}" oninput="medSet(${i},${gi},${ri},'note',this)">`)}
    </div>`;
  };
  const groups = gs.map((g, gi) => {
    const preset = medCatKey(g.cat);
    const label = preset
      ? `<b>${esc(preset)}</b>`
      : `<input style="max-width:190px" value="${esc(g.label || '')}" placeholder="${esc(t('med.cat.custom'))}" ${L ? 'disabled' : ''} oninput="medCatName(${i},${gi},this.value)">`;
    const rows = (g.items || []).map((m, ri) => itemRow(m, gi, ri)).join('');
    return `<div class="subgrp"><div class="row"><span>${label}</span><button type="button" class="b g" ${L ? 'disabled' : ''} onclick="medCatDel(${i},${gi})" aria-label="${esc(t('med.removeCat'))}">✕</button></div>${rows}
      <button type="button" class="b" ${L ? 'disabled' : ''} onclick="medRowAdd(${i},${gi})">+ ${esc(t('med.addRow'))}</button></div>`;
  }).join('') || `<p style="color:var(--m)">${esc(t('med.none'))}</p>`;
  const avail = MED_CATS.filter(c => !gs.some(g => g.cat === c));
  const addCtrl = L ? '' : `<div class="row" style="margin-top:6px">
    <select id="mednewcat_${i}" style="max-width:190px">${avail.map(c => `<option value="${c}">${esc(t('med.cat.' + c))}</option>`).join('')}<option value="__custom">${esc(t('med.cat.custom'))}</option></select>
    <button type="button" class="b" onclick="medCatAdd(${i}, document.getElementById('mednewcat_${i}').value)">+ ${esc(t('med.addGroup'))}</button></div>`;
  const suggest = L ? '' : `<datalist id="medlist_${i}">${MED_SUGGEST.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
  return groups + addCtrl + suggest;
}

/* ---------------------------------------------- devices (lines.v 2) ---------- */
const DEV_FIELDS = new Set(['kind', 'site', 'siteOther', 'side', 'size', 'at', 'pressure', 'material', 'depth', 'note']);
// Fields whose editor widgets do not depend on anything else: no re-render on keystroke.
const DEV_TEXT_FIELDS = new Set(['siteOther', 'size', 'depth', 'note']);

function refreshLines(i){ const b = $('#linesbox'); if (b) b.innerHTML = linesHTML(i); }

// Add a device of the given kind (`kind` comes from a per-group "add" select
// element, or from a single-kind group's constant button, e.g. devAdd('foley')).
export function devAdd(kind){
  const p = S.pts[sel];
  if (!p || locked(p)) return;
  const l = migrateLines(p.lines);
  p.lines = l;
  if (l.devices.length >= MAX_DEVICES){ toast(t('lines.limit')); return; }
  l.devices.push(emptyDevice(kind));
  save();
  refreshLines(sel);
}

export function devDel(di){
  const p = S.pts[sel];
  if (!p || locked(p)) return;
  const l = migrateLines(p.lines);
  p.lines = l;
  if (!l.devices[di]) return;
  l.devices.splice(di, 1);
  save();
  refreshLines(sel);
}

// Set one whitelisted field of a device, then re-validate it (a changed kind/site
// drops the extras that no longer apply).
export function devSet(di, field, v){
  const p = S.pts[sel];
  if (!p || locked(p) || !DEV_FIELDS.has(field)) return;
  const l = migrateLines(p.lines);
  p.lines = l;
  const d = l.devices[di];
  if (!d) return;
  d[field] = v;
  const clean = sanitizeDevice(d);
  DEVICE_FIELDS.forEach(k => { delete d[k]; });
  Object.assign(d, clean);
  save();
  if (!DEV_TEXT_FIELDS.has(field)) refreshLines(sel);
}

// Stamp the insertion date/time — the only thing that ever fills `at` (LOCAL time).
export function devNow(di){
  const p = S.pts[sel];
  if (!p || locked(p)) return;
  const l = migrateLines(p.lines);
  p.lines = l;
  const d = l.devices[di];
  if (!d) return;
  const n = new Date(), pad = x => String(x).padStart(2, '0');
  d.at = `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}T${pad(n.getHours())}:${pad(n.getMinutes())}`;
  save();
  refreshLines(sel);
}

// Legacy date-only values have no time to show: leave the input empty and hint the date.
function atHint(d){
  const bits = [];
  if (d.at && !String(d.at).includes('T')) bits.push(t('lines.dateOnly', String(d.at)));
  const day = devDay(d);
  if (day) bits.push(t('lines.dayN', day));
  return bits.length ? `<small style="color:var(--m)">${esc(bits.join(' · '))}</small>` : '';
}

// One device as an editable card.
function devCard(d, di, L){
  const dis = L ? 'disabled' : '';
  const sites = DEVICE_SITES[d.kind] || [];
  const mini = (lbl, ctrl) => `<label class="mini"><span>${esc(lbl)}</span>${ctrl}</label>`;
  let cells = `<span class="mini"><span>${esc(kindLabel(d.kind))}</span></span>`;
  if (sites.length){
    cells += mini(t('lines.site'), `<select ${dis} onchange="devSet(${di},'site',this.value)">${selOpts([['', '—']].concat(sites.map(s => [s, siteLabel(s)])), d.site)}</select>`);
    if (d.site === 'other') cells += mini(t('lines.siteOther'), `<input ${dis} maxlength="40" value="${esc(d.siteOther)}" oninput="devSet(${di},'siteOther',this.value)">`);
  }
  if (DEVICE_SIDE.includes(d.kind)) cells += mini(t('lines.side'), `<select ${dis} onchange="devSet(${di},'side',this.value)">${selOpts([['rt', t('lines.rt')], ['lt', t('lines.lt')]], d.side)}</select>`);
  cells += mini(t(sizeLabelKey(d.kind)), `<input ${dis} maxlength="12" value="${esc(d.size)}" oninput="devSet(${di},'size',this.value)">`);
  if (DEVICE_PRESSURE.includes(d.kind)) cells += mini(t('lines.pressure'), `<select ${dis} onchange="devSet(${di},'pressure',this.value)">${selOpts([['', '—'], ['pos', t('lines.pressure.pos')], ['neg', t('lines.pressure.neg')]], d.pressure)}</select>`);
  if (DEVICE_MATERIAL.includes(d.kind)) cells += mini(t('lines.material'), `<select ${dis} onchange="devSet(${di},'material',this.value)">${selOpts([['', '—'], ['silicone', t('lines.material.silicone')], ['latex', t('lines.material.latex')]], d.material)}</select>`);
  if (DEVICE_DEPTH.includes(d.kind)) cells += mini(t('lines.depth'), `<input ${dis} maxlength="8" value="${esc(d.depth)}" oninput="devSet(${di},'depth',this.value)">`);
  cells += mini(t('lines.devnote'), `<input ${dis} maxlength="200" value="${esc(d.note)}" oninput="devSet(${di},'note',this.value)">`);
  const when = `<span class="mini" style="flex:1"><span>${esc(t('lines.date'))}</span>
    <input ${dis} type="datetime-local" style="flex:1" aria-label="${esc(t('lines.date'))}" value="${esc(atDate(d.at) && String(d.at).includes('T') ? d.at : '')}" onchange="devSet(${di},'at',this.value)">${atHint(d)}</span>`;
  return `<div class="subgrp" style="margin:6px 0"><div class="lineg-b">${cells}</div>
    <div class="row" style="margin-top:6px">${when}
      <button type="button" class="b" ${L ? 'disabled' : ''} onclick="devNow(${di})">${esc(t('lines.now'))}</button>
      <button type="button" class="b g" ${L ? 'disabled' : ''} aria-label="${esc(t('lines.del'))}" onclick="devDel(${di})">✕</button></div></div>`;
}

// Lines / drains / tubes: each group section carries its OWN add control in its
// header row — a compact <select> of that group's kinds + a "+ Add" button for
// multi-kind groups, or a single "+ <kind label>" button for single-kind groups
// (urinary -> Foley, other). Empty group = header + its add control only.
function linesHTML(i){
  const p = S.pts[i], l = migrateLines(p.lines), L = locked(p);
  p.lines = l;
  const group = (title, ctrl, body) => `<div class="lineg"><div class="lineg-h"><span>${esc(title)}</span>${ctrl}</div><div class="lineg-b">${body}</div></div>`;
  const addCtrl = g => {
    if (L) return '';
    const kinds = DEVICE_KINDS.filter(k => (DEVICE_GROUP[k] || 'other') === g);
    if (kinds.length > 1) return `<span class="lineg-add"><select id="devnew_${i}_${g}" aria-label="${esc(t('lines.add'))} — ${esc(groupLabel(g))}">${kinds.map(k => `<option value="${k}">${esc(kindLabel(k))}</option>`).join('')}</select>`
      + `<button type="button" class="b" onclick="devAdd(document.getElementById('devnew_${i}_${g}').value)">+ ${esc(t('lines.add'))}</button></span>`;
    return `<span class="lineg-add"><button type="button" class="b" onclick="devAdd('${kinds[0]}')">+ ${esc(kindLabel(kinds[0]))}</button></span>`;
  };
  // 'other' is always shown at the end so a fallback-kind device can always be added.
  const body = DEVICE_GROUPS.map(g => {
    const cards = l.devices.map((d, di) => ({ d, di })).filter(x => (DEVICE_GROUP[x.d.kind] || 'other') === g)
      .map(x => devCard(x.d, x.di, L)).join('');
    return group(groupLabel(g), addCtrl(g), cards);
  }).join('');
  return body + group(t('lines.note'), '', `<textarea ${L ? 'disabled' : ''} maxlength="200" oninput="EN(${i},'lines.note',this.value)">${esc(l.note)}</textarea>`);
}

// Assessment / recommendation: split items, each with its own editable note box.
function flagHTML(i, group, key, label){
  const L = locked(S.pts[i]);
  const x = (S.pts[i][group] && S.pts[i][group][key]) || { on: 0, note: '' };
  const box = x.on
    ? `<input class="noteinput" placeholder="${esc(t('note.add'))}" value="${esc(x.note)}" ${L ? 'disabled' : ''} oninput="EN(${i},'${group}.${key}.note',this.value)">`
    : '';
  return `<div class="flagrow"><label class="ck"><input type="checkbox" ${x.on ? 'checked' : ''} ${L ? 'disabled' : ''} onchange="ENT(${i},'${group}.${key}.on',this.checked ? 1 : 0)">${esc(label)}</label>${box}</div>`;
}
const assessHTML = i => ASSESS_KEYS.map(k => flagHTML(i, 'assess', k, t('c.' + k)) + assessExtraHTML(i, k)).join('');
const recoHTML = i => RECO_KEYS.map(k => flagHTML(i, 'reco', k, t('c.' + k))).join('');

// Second row (lineg-b + mini) of structured assessment categories (B3).
// Labels above controls, NO placeholder attributes, disabled when locked.
function assessExtraHTML(i, k){
  if (ASSESS_KEYS.indexOf(k) === -1 || ['pain', 'wound'].includes(k)) return '';
  const p = S.pts[i], L = locked(p), dis = L ? 'disabled' : '';
  const x = (p.assess && p.assess[k]) || {};
  const mini = (lbl, ctrl) => `<label class="mini"><span>${esc(lbl)}</span>${ctrl}</label>`;
  const opt = (u, cur, label) => `<option value="${esc(u)}" ${u === (cur || '') ? 'selected' : ''}>${esc(label)}</option>`;
  const sel = (field, enums, lbl, labelOf) =>
    mini(lbl, `<select ${dis} onchange="assessSet(${i},'${k}','${field}',this.value)">${enums.map(u => opt(u, x[field], u === '' ? '—' : labelOf(u))).join('')}</select>`);
  const num = (field, lbl) =>
    mini(lbl, `<input ${dis} type="text" inputmode="decimal" value="${esc(x[field] || '')}" oninput="assessNum(${i},'${k}','${field}',this)">`);
  let body = '';
  if (k === 'resp'){
    body = sel('device', O2_DEVICES, t('a.o2.device'), u => t('a.o2.d.' + u)) + num('flow', t('a.o2.flow'));
  } else if (k === 'fluid'){
    body = sel('type', FLUID_TYPES, t('a.fl.type'), u => t('a.fl.t.' + u)) + num('rate', t('a.fl.rate'))
      + mini(t('a.fl.special'), `<input ${dis} type="checkbox" ${x.special ? 'checked' : ''} onchange="assessSet(${i},'fluid','special',this.checked ? 1 : 0)">`);
    if (x.type === 'hts') body += num('htsPct', t('a.fl.htsPct'));
  } else if (k === 'neuro'){
    const g = gcsTotal(x);
    body = sel('gcsE', GCS_E, t('a.neuro.gcsE'), u => t('a.neuro.e.' + u))
      + sel('gcsV', GCS_V, t('a.neuro.gcsV'), u => t('a.neuro.v.' + u))
      + sel('gcsM', GCS_M, t('a.neuro.gcsM'), u => t('a.neuro.m.' + u))
      + sel('gcsSuffix', GCS_SUFFIXES, t('a.neuro.gcsSuffix'), u => t('a.neuro.suf.' + u))
      + mini(t('a.neuro.gcsTotal'), `<span class="vit-v">${esc(g ? g.text : '—')}</span>`)
      + sel('rass', RASS_LEVELS, t('a.neuro.rass'), u => t('a.neuro.r.' + u))
      + mini(t('a.neuro.rassChart'), `<button type="button" class="b" onclick="rassChart()">${esc(t('a.neuro.rassChart'))}</button>`);
  } else if (k === 'nutr'){
    body = sel('diet', DIET_TYPES, t('a.nutr.diet'), u => t('a.nutr.d.' + u));
  }
  return `<div class="lineg-b" style="margin:3px 0">${body}</div>`;
}

function sectionId(path){
  if (path.startsWith('assess')) return 'assessbox';
  if (path.startsWith('reco')) return 'recobox';
  if (path.startsWith('lines')) return 'linesbox';
  return null;
}
function refreshBox(id, html){ const e = $('#' + id); if (e) e.innerHTML = html; }

// Set a nested value (meds/lines/assess/reco) without re-rendering (keeps focus).
export function EN(i, path, v){
  const p = S.pts[i]; if (locked(p)) return;
  setPath(p, path, v);
  if (!edited[p.bed]){ edited[p.bed] = 1; log('log.edit', p); } else save();
}

// Set a toggle value and refresh just the affected section (show/hide note boxes).
export function ENT(i, path, v){
  const p = S.pts[i];
  if (locked(p)) return;
  setPath(p, path, v);
  save();
  const id = sectionId(path), e = id && $('#' + id);
  if (e) e.innerHTML = id === 'assessbox' ? assessHTML(i) : id === 'recobox' ? recoHTML(i) : linesHTML(i);
}

// Structured assessment subfields (B3).
const ASSESS_SUBFIELDS = {
  resp: ['device', 'flow'],
  fluid: ['type', 'rate', 'special', 'htsPct'],
  neuro: ['gcsE', 'gcsV', 'gcsM', 'gcsSuffix', 'rass'],
  nutr: ['diet']
};
function refreshAssess(i){ const e = $('#assessbox'); if (e) e.innerHTML = assessHTML(i); }
function assessTouch(p){ if (!edited[p.bed]){ edited[p.bed] = 1; log('log.edit', p); } else save(); }

// Select / checkbox handler: sets a whitelisted subfield, auto-enables the flag,
// applies the auto-`special` rule on fluid type, then re-renders the section.
export function assessSet(i, k, field, v){
  const p = S.pts[i];
  if (locked(p) || !(ASSESS_SUBFIELDS[k] || []).includes(field)) return;
  const x = p.assess[k];
  if (!x) return;
  x[field] = v;
  if (v !== '' && v != null && v !== 0) x.on = 1;                 // auto-enable flag
  if (k === 'fluid' && field === 'type' && SPECIAL_FLUIDS.includes(v)) x.special = 1;  // auto-special ON
  const clean = sanitizeAssessItem(k, x, 0);
  Object.keys(clean).forEach(f => { x[f] = clean[f]; });
  assessTouch(p);
  refreshAssess(i);
}

// Numeric handler: clean, write the cleaned value back (keep focus), auto-enable.
export function assessNum(i, k, field, el){
  const p = S.pts[i];
  if (locked(p) || !(ASSESS_SUBFIELDS[k] || []).includes(field)) return;
  const x = p.assess[k];
  if (!x) return;
  const v = cleanNum(el && 'value' in el ? el.value : el);
  x[field] = v;
  if (el && 'value' in el && el.value !== v) el.value = v;
  if (v !== '') x.on = 1;
  const clean = sanitizeAssessItem(k, x, 0);
  Object.keys(clean).forEach(f => { x[f] = clean[f]; });
  assessTouch(p);
  // No full re-render: keeps focus. (htsPct visibility follows the type select.)
}

// RASS reference chart (read-only clinical popup; usable even when locked).
export function rassChart(){ const d = $('#rass_dlg'); if (d && d.showModal) d.showModal(); }
export function rassClose(){ const d = $('#rass_dlg'); if (d && d.close) d.close(); }

// The RASS reference <dialog> (10 rows, score / term / description).
function rassDialogHTML(){
  const rows = ['+4', '+3', '+2', '+1', '0', '-1', '-2', '-3', '-4', '-5'].map(r =>
    `<tr><td><b>${esc(r)}</b></td><td>${esc(t('a.neuro.r.' + r))}</td><td>${esc(t('a.neuro.rd.' + r))}</td></tr>`).join('');
  return `<dialog id="rass_dlg" style="max-width:560px"><h3>${esc(t('a.neuro.rassTitle'))}</h3>`
    + `<table><thead><tr><th>${esc(t('a.neuro.rassScore'))}</th><th>${esc(t('a.neuro.rassTerm'))}</th><th>${esc(t('a.neuro.rassDesc'))}</th></tr></thead><tbody>${rows}</tbody></table>`
    + `<div style="margin-top:8px"><button type="button" class="b" onclick="rassClose()">${esc(t('a.neuro.rassClose'))}</button></div></dialog>`;
}

function refreshMeds(i){ const e = $('#medbox'); if (e) e.innerHTML = medsHTML(i); }
const MED_FIELDS = new Set(['name', 'dose', 'doseUnit', 'ml', 'rate', 'rateUnit', 'hi', 'note']);
const MED_TEXT_FIELDS = new Set(['name', 'dose', 'ml', 'rate', 'note']);
// Set one whitelisted field of a med item. Text/number fields do NOT re-render
// (keep focus); selects/checkbox may re-render. Auto high-alert runs only on
// 'name' and only ever turns hi ON — a manual untick survives other edits.
export function medSet(i, gi, ri, field, el){
  const p = S.pts[i];
  if (!p || locked(p) || !MED_FIELDS.has(field)) return;
  const g = (p.meds || [])[gi];
  if (!g || !Array.isArray(g.items)) return;
  const items = g.items;
  let m = items[ri];
  // Legacy string items (and any garbage) are upgraded in place on first edit.
  if (typeof m !== 'object' || !m){ items[ri] = m = sanitizeMed(typeof m === 'object' && m ? m : String(m ?? '')); }
  const raw = el && 'checked' in el && field === 'hi' ? (el.checked ? 1 : 0)
    : el && 'value' in el ? el.value : el;
  if (field === 'name') m.name = String(raw ?? '').trim().slice(0, 60);
  else if (field === 'dose' || field === 'ml' || field === 'rate'){
    const v = cleanNum(raw);
    m[field] = v;
    if (el && 'value' in el && el.value !== v) el.value = v;   // write the cleaned value back
  }
  else if (field === 'doseUnit') m.doseUnit = DOSE_UNITS.includes(raw) ? raw : '';
  else if (field === 'rateUnit') m.rateUnit = RATE_UNITS.includes(raw) ? raw : '';
  else if (field === 'hi') m.hi = raw ? 1 : 0;
  else if (field === 'note') m.note = String(raw ?? '').trim().slice(0, 100);
  if (field === 'name' && isHighAlert(m.name)) m.hi = 1;
  const clean = sanitizeMed(m);
  Object.keys(clean).forEach(k => { m[k] = clean[k]; });
  save();
  if (!MED_TEXT_FIELDS.has(field)) refreshMeds(i);
}
export function medRowAdd(i, gi){
  const p = S.pts[i];
  if (!p || locked(p)) return;
  const g = (p.meds || [])[gi];
  if (!g) return;
  if ((g.items || []).length >= MAX_MED_ITEMS){ toast(t('med.limit')); return; }
  g.items.push(emptyMed()); save(); refreshMeds(i);
}
export function medRowDel(i, gi, ri){ S.pts[i].meds[gi].items.splice(ri, 1); save(); refreshMeds(i); }
export function medCatAdd(i, cat){
  const p = S.pts[i];
  if (!p || locked(p)) return;
  const gs = p.meds || (p.meds = []);
  if (gs.length >= MAX_MED_GROUPS){ toast(t('med.limit')); return; }
  gs.push(cat === '__custom' ? { cat: '', label: '', items: [emptyMed()] } : { cat, label: '', items: [emptyMed()] });
  save(); refreshMeds(i);
}
export function medCatDel(i, gi){ S.pts[i].meds.splice(gi, 1); save(); refreshMeds(i); }
export function medCatName(i, gi, v){ S.pts[i].meds[gi].label = v; save(); }

// Record a vitals snapshot (used for the NEWS2 trend strip).
export function pushSnap(p){
  p.vhist = Array.isArray(p.vhist) ? p.vhist : [];
  const last = p.vhist[p.vhist.length - 1];
  const s = { t: ts(), hr: p.hr, bp: p.bp, rr: p.rr, spo2: p.spo2, temp: p.temp, n: news(p) };
  if (!last || VITALS.some(k => String(last[k]) !== String(s[k]))){
    p.vhist.push(s);
    if (p.vhist.length > 20) p.vhist.shift();
  }
}

function trend(p){
  if (!p.vhist || p.vhist.length < 2) return '';
  const chips = p.vhist.slice(-6).map(s => {
    const detail = `HR ${s.hr}/BP ${s.bp}/RR ${s.rr}/SpO₂ ${s.spo2}/T ${s.temp}`;
    return `<span class="tchip ${s.n >= NEWS_ALERT ? 'hi' : ''}" title="${esc(s.t)} — ${esc(detail)}">${s.n}</span>`;
  }).join('<span aria-hidden="true">›</span>');
  return `<div class="trend" role="img" aria-label="${esc(t('trend.aria'))}">${chips}<small>${esc(t('trend.caption'))}</small></div>`;
}

/* --------------------------------------------------------- add-patient dialog */
function addDialogHTML(){
  return `<form class="dlgbody" onsubmit="event.preventDefault();submitAdd()">
    <h3 id="addTitle">${esc(t('add.title'))}</h3>
    <div class="grid">
      <div><label for="a_bed">${esc(t('add.bed'))} *</label><input id="a_bed" autocomplete="off"></div>
      <div><label for="a_name">${esc(t('add.name'))} *</label><input id="a_name" autocomplete="off"></div>
      <div><label for="a_age">${esc(t('add.age'))}</label><input id="a_age" type="number" inputmode="decimal"></div>
      <div><label for="a_mrn">${esc(t('add.mrn'))}</label><input id="a_mrn" autocomplete="off"></div>
    </div>
    <div class="grid" style="margin-top:8px">
      <div><label for="a_code">${esc(t('add.code'))}</label><select id="a_code">${codeOpts().map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></div>
      <div><label for="a_iso">${esc(t('add.iso'))}</label><select id="a_iso">${isoOpts().map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></div>
      <div><label for="a_nurse">${esc(t('add.nurse'))}</label><select id="a_nurse"></select></div>
    </div>
    <div style="margin-top:8px"><label for="a_allergy">${esc(t('add.allergy'))}</label><input id="a_allergy" autocomplete="off"></div>
    <div style="margin-top:8px"><label for="a_dx">${esc(t('add.dx'))}</label><input id="a_dx" autocomplete="off"></div>
    <div class="row" style="margin-top:12px">
      <button type="button" class="b g" onclick="closeAdd()">${esc(t('add.cancel'))}</button>
      <button type="submit" class="b ok">${esc(t('add.submit'))}</button>
    </div></form>`;
}

export function openAdd(){
  const dlg = $('#adddlg');
  const nur = $('#a_nurse');
  if (nur) nur.innerHTML = NU.map(n => `<option>${esc(n)}</option>`).join('');
  const iv = (id, v) => { const e = $('#' + id); if (e) e.value = v; };
  iv('a_bed', 'ICU-' + String(S.pts.length + 1).padStart(2, '0'));
  iv('a_name', ''); iv('a_age', ''); iv('a_mrn', ''); iv('a_allergy', ''); iv('a_dx', '');
  iv('a_code', ''); iv('a_iso', 'لا يوجد'); iv('a_nurse', U);
  if (dlg && typeof dlg.showModal === 'function'){ dlg.showModal(); const nm = $('#a_name'); if (nm && nm.focus) nm.focus(); }
}

export function closeAdd(){
  const dlg = $('#adddlg');
  if (dlg && typeof dlg.close === 'function') dlg.close();
}

export function submitAdd(){
  const val = id => { const e = $('#' + id); return e && e.value != null ? String(e.value).trim() : ''; };
  const bed = val('a_bed'), name = val('a_name');
  if (!bed){ toast(t('add.needBed')); return; }
  if (!name){ toast(t('add.needName')); return; }
  const p = mk({
    bed, name,
    age: val('a_age'), mrn: val('a_mrn'),
    code: val('a_code'), iso: val('a_iso') || 'لا يوجد',
    allergy: val('a_allergy'), dx: val('a_dx'),
    nurse: val('a_nurse') || U
  });
  S.pts.push(p);
  const idx = S.pts.length - 1;
  log('log.addPatient', p);
  closeAdd();
  go('rep', idx);
}

export function delPt(i){
  const p = S.pts[i];
  if (!p) return;
  if (!confirm(t('pts.confirmDelete'))) return;
  S.pts.splice(i, 1);
  if (sel >= S.pts.length) sel = Math.max(0, S.pts.length - 1);
  log('log.delete', p);
  R();
}

/* ------------------------------------------------------------- verify / signing */
export function chk(i){
  const { c, y } = check(S.pts[i]);
  const box = $('#chk');
  if (!box) return c.length;
  box.innerHTML =
    (c.length ? `<div class="warn" role="alert"><b>${esc(t('chk.blocked'))}</b><br>${c.map(x => '• ' + esc(t(x))).join('<br>')}</div>` : '') +
    (y.length ? `<div class="warn y" role="alert"><b>${esc(t('chk.warn'))}</b><br>${y.map(x => '• ' + esc(t(x))).join('<br>')}</div>` : '') +
    (!c.length && !y.length ? `<div class="warn y" style="border-color:var(--ok)" role="status">${esc(t('chk.ready'))}</div>` : '');
  return c.length;
}

export function cp(i){
  const p = S.pts[i];
  if (!p.prev || locked(p)) return;
  Object.keys(p.prev).forEach(k => {
    if (!['bed', 'nurse', 'sig', 'add', 'prev', 'vhist'].includes(k)) p[k] = p.prev[k];
  });
  log('log.copy', p);
  toast(t('toast.copied'));
  R();
}

export function sign(i, w){
  const p = S.pts[i];
  if (w === 'out'){
    if (chk(i)){ toast(t('toast.required')); return; }
    p.sig.out = { n: U, t: ts() };
    log('log.signOut', p);
  } else {
    if (!p.sig.out) return toast(t('toast.needOut'));
    if (p.sig.out.n === U) return toast(t('toast.needOther'));
    p.sig.in = { n: U, t: ts() };
    log('log.signIn', p);
  }
  save();
  R();
}

export function addm(i){
  const el = $('#ad');
  const txt = el ? el.value.trim() : '';
  if (!txt) return;
  S.pts[i].add.push({ n: U, t: ts(), x: txt });
  log('log.addendum', S.pts[i]);
  R();
}

/* ------------------------------------------------------- patients list / backup */
function ptsList(){
  const ql = q.trim().toLowerCase();
  const rows = S.pts.map((p, i) => ({ p, i }))
    .filter(({ p }) => !ql || [p.bed, p.name, p.mrn].some(v => String(v || '').toLowerCase().includes(ql)));
  if (!rows.length) return `<p style="color:var(--m)">${esc(t('pts.noResults'))}</p>`;
  return rows.map(({ p, i }) => `<div class="row" style="margin:8px 0">
    <span class="pl" role="button" tabindex="0" onclick="go('rep',${i})" onkeydown="if(event.key==='Enter'){go('rep',${i})}"><b>${esc(p.bed)}</b> ${esc(p.name) || t('dash.new')} ${bd(p)}</span>
    <span style="display:flex;gap:6px;align-items:center">
      <select style="width:120px" aria-label="${esc(t('pts.nurseAria', p.bed))}" onchange="S.pts[${i}].nurse=this.value;log('log.reassign',S.pts[${i}]);save()">${NU.map(n => `<option ${n === p.nurse ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <button type="button" class="b rd" title="${esc(t('pts.delete'))}" aria-label="${esc(t('pts.delete'))}" onclick="delPt(${i})">🗑</button>
    </span></div>`).join('');
}

export function flt(v){ q = v; const el = $('#plist'); if (el) el.innerHTML = ptsList(); }

export async function exp(){
  const native = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  try {
    const data = JSON.stringify(S, null, 2);
    const fileName = 'handover-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    if (native){
      const file = await window.Capacitor.Plugins.Filesystem.writeFile({
        path: fileName, data, directory: 'CACHE', encoding: 'utf8'
      });
      await window.Capacitor.Plugins.Share.share({
        title: t('pts.export'), files: [file.uri], dialogTitle: t('pts.export')
      });
    } else {
      const blob = new Blob([data], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(a.href);
    }
    log('log.export');
    toast(t('pts.exportDone'));
  } catch (e){ toast(t(native ? 'pts.exportNativeBad' : 'pts.exportBad')); }
}

// Wipe the local store after an explicit confirmation (kept top-level for the inline handler).
export function resetAll(){
  if (!confirm(t('pts.confirmReset'))) return;
  try { localStorage.removeItem(STORE_KEY); } catch (e) { /* storage blocked — ignore */ }
  location.reload();
}

export function impf(input){
  const f = input.files && input.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      if (!data || !Array.isArray(data.pts)) throw new Error('bad backup');
      S.pts = data.pts.map(normalize);
      S.log = Array.isArray(data.log) ? data.log : [];
      save();
      log('log.import');
      toast(t('pts.importDone'));
      R();
    } catch (e){ toast(t('pts.importBad')); }
  };
  r.readAsText(f);
}

/* ------------------------------------------------------------------------ tabs */
function emptyNote(msg, action){
  return `<div class="card" style="text-align:center;padding:26px"><p style="color:var(--m)">${esc(msg)}</p>${action || ''}</div>`;
}
const addFirstBtn = () => `<button type="button" class="b ok" onclick="openAdd()">${esc(t('empty.addFirst'))}</button>`;
const noteCard = () => `<div class="card" style="font-size:13px;color:var(--m)">${esc(t('note.local'))}</div>`;

/* -------------------------------------------- bedside presentation (chips) */
const SECTION_HUE = { S: 352, B: 32, A: 192, R: 145 };
const LIST_SEP = () => (getLang() === 'ar' ? '، ' : ', ');
function chip(hue, label, value){
  const v = value == null || value === '' ? '' : `<span class="v">${esc(value)}</span>`;
  return `<span class="chip ${hue}"><span class="k">${esc(label)}</span>${v}</span>`;
}
const bedBlock = (title, body) => `<section class="bedsec"><h4 class="bedsec-h">${esc(title)}</h4><div class="chips">${body}</div></section>`;
const bedNote = (title, text) => `<div class="bednote">${title ? `<span class="bednote-h">${esc(title)}</span>` : ''}${esc(text).replace(/\n/g, '<br>')}</div>`;

function medsChips(p){
  const hue = { vaso: 'vaso', sedation: 'sed', alert: 'alert', other: 'other' };
  const gs = (p.meds || [])
    .map(g => ({ g, items: (g.items || []).map(medItemText).map(x => x.trim()).filter(Boolean) }))
    .filter(x => x.items.length);
  if (!gs.length) return `<span class="muted">${esc(t('bed.meds.none'))}</span>`;
  return gs.map(({ g, items }) => chip(hue[g.cat] || 'other', medCatLabel(g), items.join(LIST_SEP()))).join('');
}

function linesChips(p){
  const l = (p.lines && typeof p.lines === 'object') ? p.lines : {};
  const out = (Array.isArray(l.devices) ? l.devices : []).map(d => {
    const lbl = kindLabel(d.kind), full = devText(d);
    return chip(devHue(d), lbl, full.startsWith(lbl) ? full.slice(lbl.length).trim() : full);
  });
  // Pre-v2 fields (inert after migration, but an old export may still carry data).
  legacyLineItems(l).forEach(x => out.push(chip(x.hue, x.label, x.text)));
  if (!out.length) return `<span class="muted">${esc(t('bed.lines.none'))}</span>`;
  return out.join('');
}

function flagChips(p, group, keys, hue){
  const on = keys.filter(k => p[group] && p[group][k] && p[group][k].on);
  return on.map(k => {
    const x = p[group][k];
    let val = String(x.note || '').trim();
    if (group === 'assess'){
      const d = assessStruct(k, x);
      if (d) val = val ? `${d} (${val})` : d;
    }
    return chip(hue, t('c.' + k), val || t('bed.none'));
  }).join('');
}

function vitalsTiles(p){
  const cells = [['HR', p.hr, 'bpm'], ['BP', bpText(p), 'mmHg'], ['RR', p.rr, '/min'], ['SpO₂', p.spo2, '%'], ['T', p.temp, '°C']];
  return `<div class="vitals">${cells.map(([k, v, u]) => `<div class="vit"><span class="vit-k">${esc(k)}</span><span class="vit-v">${v === '' || v == null ? '—' : esc(v)}</span><span class="vit-u">${esc(u)}</span></div>`).join('')}</div>`;
}

export const V = {
  dash(){
    const P = S.pts;
    if (!P.length) return emptyNote(t('empty.dash'), addFirstBtn()) + noteCard();
    const sg = P.filter(locked).length;
    const av = Math.round(P.reduce((a, p) => a + pct(p), 0) / P.length);
    const hi = P.filter(p => news(p) >= NEWS_ALERT).length;
    const crit = P.filter(p => check(p).c.length).length;
    return `<div class="grid">
      <div class="card stat"><b>${av}%</b>${esc(t('dash.completion'))}</div>
      <div class="card stat"><b>${sg}/${P.length}</b>${esc(t('dash.signed'))}</div>
      <div class="card stat"><b>${hi}</b>${esc(t('dash.high'))}</div>
      <div class="card stat"><b>${crit}</b>${esc(t('dash.critical'))}</div></div>
    <div class="card"><h3>${esc(t('dash.statusTitle'))}</h3>${P.map((p, i) => {
      const state = locked(p) ? t('dash.stateSigned') : p.sig.out ? t('dash.stateAwait') : t('dash.stateDraft');
      return `<div class="pl" role="button" tabindex="0" onclick="go('rep',${i})" onkeydown="if(event.key==='Enter'){go('rep',${i})}" style="margin:9px 0">
        <div class="row"><span><b>${esc(p.bed)}</b> ${esc(p.name) || t('dash.new')} <small>(${esc(p.nurse)})</small></span><span>${bd(p)} ${state}</span></div>
        <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(p)}" aria-label="${esc(t('dash.progressAria', p.bed))}"><i style="width:${pct(p)}%"></i></div></div>`;
    }).join('')}</div>` + noteCard();
  },

  pts(){
    const tools = `<div class="row" style="margin-bottom:6px">
      <input id="filter" type="search" aria-label="${esc(t('pts.search'))}" placeholder="${esc(t('pts.search'))}" value="${esc(q)}" oninput="flt(this.value)" style="max-width:260px">
      <span><button type="button" class="b g" onclick="exp()">${esc(t('pts.export'))}</button>
      <button type="button" class="b g" onclick="$('#impf').click()">${esc(t('pts.import'))}</button>
      <input id="impf" type="file" accept="application/json" hidden onchange="impf(this)"></span></div>`;
    const body = S.pts.length ? `<div id="plist">${ptsList()}</div>` : `<p style="color:var(--m)">${esc(t('empty.pts'))}</p>`;
    return `<div class="card"><h3>${esc(t('pts.title'))}</h3>${tools}${body}
      <button type="button" class="b" onclick="openAdd()">${esc(t('pts.add'))}</button>
      <button type="button" class="b rd" onclick="resetAll()">${esc(t('pts.reset'))}</button></div>`;
  },

  rep(){
    const i = sel, p = S.pts[i];
    if (!p) return emptyNote(t('empty.rep'), addFirstBtn());
    const L = locked(p);
    return `<div class="row">
      <select style="width:auto" aria-label="${esc(t('rep.selectAria'))}" onchange="sel=+this.value;R()">${S.pts.map((row, j) => `<option value="${j}" ${j === i ? 'selected' : ''}>${esc(row.bed)} — ${esc(row.name) || esc(t('rep.new'))}</option>`).join('')}</select>
      <span>${bd(p)}</span><span id="nw">${nb(p)}</span></div>
    <div style="margin:8px 0">${p.prev && !L ? `<button type="button" class="b g" onclick="cp(${i})">${esc(t('rep.copy'))}</button>` : ''}${p.prev ? `<small>${esc(t('rep.changedNote'))}</small>` : ''}</div>
    <div class="card S"><h3>${esc(t('sbar.s'))}</h3><div class="grid">${F(i, 'name', t('f.name'), { req: 1 })}${F(i, 'age', t('f.age'), { t: 'number', req: 1 })}${F(i, 'mrn', t('f.mrn'), { req: 1 })}${F(i, 'bed', t('f.bed'))}${F(i, 'day', t('f.day'), { t: 'number' })}${F(i, 'code', t('f.code'), { req: 1, sel: codeOpts() })}${F(i, 'iso', t('f.iso'), { sel: isoOpts() })}${F(i, 'allergy', t('f.allergy'), { req: 1 })}</div><div style="margin-top:6px">${F(i, 'dx', t('f.dx'), { req: 1 })}</div>${C(i, 'falls', t('c.falls'))}${C(i, 'press', t('c.press'))}</div>
    <div class="card B"><h3>${esc(t('sbar.b'))}</h3>${F(i, 'hist', t('f.hist'), { ta: 1 })}<h4 class="subh">${esc(t('f.meds'))}</h4><div id="medbox">${medsHTML(i)}</div><h4 class="subh">${esc(t('f.lines'))}</h4><div id="linesbox">${linesHTML(i)}</div></div>
    <div class="card A"><h3>${esc(t('sbar.a'))}</h3><div class="grid">${F(i, 'hr', t('f.hr'), { t: 'number', req: 1 })}${bpInput(i, 'bp', t('f.sbp'))}${bpInput(i, 'dbp', t('f.dbp'))}${F(i, 'rr', t('f.rr'), { t: 'number', req: 1 })}${F(i, 'spo2', t('f.spo2'), { t: 'number', req: 1 })}${F(i, 'temp', t('f.temp'), { t: 'number', req: 1 })}</div><small>${p.vts ? new Date(p.vts).toLocaleTimeString('en-GB').slice(0, 5) : '—'}</small>${trend(p)}<div style="margin:6px 0" id="assessbox">${assessHTML(i)}</div>${F(i, 'labs', t('f.labs'), { ta: 1 })}</div>
    <div class="card R"><h3>${esc(t('sbar.r'))}</h3>${F(i, 'tasks', t('f.tasks'), { ta: 1, req: 1 })}${F(i, 'call', t('f.call'), { ta: 1, req: 1 })}<div id="recobox">${recoHTML(i)}</div>${F(i, 'note', t('f.note'))}</div>
    <div class="card"><h3>${esc(t('ver.title'))}</h3><div id="chk" aria-live="polite"></div>${L ? '' : `<button type="button" class="b g" onclick="chk(${i})">${esc(t('ver.check'))}</button>`}
    <p>${esc(t('ver.giver'))}: ${p.sig.out ? `✅ <b>${esc(p.sig.out.n)}</b> — ${esc(p.sig.out.t)}` : `<button type="button" class="b" onclick="sign(${i},'out')">${esc(t('ver.signOut'))} (${esc(U)})</button>`}</p>
    <p>${esc(t('ver.receiver'))}: ${p.sig.in ? `✅ <b>${esc(p.sig.in.n)}</b> — ${esc(p.sig.in.t)}` : `<button type="button" class="b ok" onclick="sign(${i},'in')">${esc(t('ver.signIn'))} (${esc(U)})</button>`}</p>
    ${L ? `<div class="warn y">${esc(t('ver.locked'))}</div>` : ''}${(p.add || []).map(a => `<div class="warn y">📎 <b>${esc(a.n)}</b> ${esc(a.t)}: ${esc(a.x)}</div>`).join('')}
    ${L ? `<label for="ad">${esc(t('ver.addLabel'))}</label><textarea id="ad" placeholder="${esc(t('ver.addPlaceholder'))}"></textarea><button type="button" class="b" onclick="addm(${i})">${esc(t('ver.addBtn'))}</button>` : ''}</div>${rassDialogHTML()}`;
  },

  bed(){
    const p = S.pts[sel], i = sel;
    if (!p) return emptyNote(t('empty.bed'), addFirstBtn());
    const infoChips = [
      p.code ? chip('code', t('f.code'), p.code) : '',
      !isNone(p.iso) ? chip('iso', t('f.iso'), isoLabel(p.iso)) : '',
      !isNone(p.allergy) ? chip('alert', t('f.allergy'), p.allergy) : '',
      p.falls ? chip('warn', t('c.falls'), '') : '',
      p.press ? chip('warn', t('c.press'), '') : ''
    ].join('');
    const id = `<div class="bedid">
      <div class="bedid-top"><span class="bedid-name">${esc(p.name) || esc(t('dash.new'))}</span><span class="bedid-bed">${esc(p.bed)}</span></div>
      <div class="bedid-meta">${[p.age && t('f.age') + ' ' + p.age, p.mrn && 'MRN ' + p.mrn, p.day && t('f.day') + ' ' + p.day].filter(Boolean).map(esc).join(' · ')}</div>
      ${String(p.dx || '').trim() ? `<div class="bedid-dx">${esc(p.dx)}</div>` : ''}
      ${infoChips ? `<div class="chips">${infoChips}</div>` : ''}
    </div>`;
    const assess = flagChips(p, 'assess', ASSESS_KEYS, 'assess');
    const reco = flagChips(p, 'reco', RECO_KEYS, 'reco');
    const T = [
      ['S', id],
      ['B', (String(p.hist || '').trim() ? bedNote(t('bed.hist'), p.hist) : '') +
        bedBlock(t('f.meds'), medsChips(p)) +
        bedBlock(t('lines.head'), linesChips(p))],
      ['A', vitalsTiles(p) +
        (String(p.labs || '').trim() ? bedNote(t('f.labs'), p.labs) : '') +
        (assess ? bedBlock(t('bed.assess'), assess) : bedNote(t('bed.assess'), t('bed.assess.none')))],
      ['R', bedNote(t('bed.tasks'), String(p.tasks || '').trim() || t('bed.none')) +
        bedNote(t('bed.call'), String(p.call || '').trim() || t('bed.none')) +
        (reco ? bedBlock(t('sbar.r'), reco) : '')]
    ];
    const [k, h] = T[st];
    return `<div class="row noprint"><select style="width:auto" aria-label="${esc(t('rep.selectAria'))}" onchange="go('bed',+this.value)">${S.pts.map((row, j) => `<option value="${j}" ${j === i ? 'selected' : ''}>${esc(row.bed)}</option>`).join('')}</select><b>${esc(t('bed.step', st + 1))}</b></div><div class="big"><div class="bedcard" style="--h:${SECTION_HUE[k]}" role="region" aria-label="${esc(t('bed.statusAria'))}"><h3 class="bedh"><span class="sbar">${k}</span>${esc(t('sec.' + k.toLowerCase()))}</h3>${h}</div></div><div class="row"><button type="button" class="b g" ${st ? '' : 'disabled'} onclick="bedStep(${st - 1})">${esc(t('bed.prev'))}</button><button type="button" class="b" ${st < 3 ? '' : 'disabled'} onclick="bedStep(${st + 1})">${esc(t('bed.next'))}</button></div><small>${esc(t('bed.tip'))}</small>`;
  },

  prn(){
    const P = S.pts.filter(p => pf === 'all' || p.nurse === pf);
    if (!S.pts.length) return emptyNote(t('empty.prn'), addFirstBtn());
    const printBadges = html => html.replace(/class="bg/g, 'style="border:1px solid #000;color:#000;background:#fff" class="bg');
    const a4 = `<h3 style="text-align:center">${esc(t('prn.wardTitle'))}</h3><p style="font-size:12px">${esc(t('prn.wardLine', ts(), pf === 'all' ? t('prn.all') : pf))}</p><table><thead><tr><th>${esc(t('tbl.bed'))}</th><th>${esc(t('tbl.nameAge'))}</th><th>${esc(t('tbl.dx'))}</th><th>${esc(t('tbl.badges'))}</th><th>${esc(t('tbl.task'))}</th><th>${esc(t('tbl.news'))}</th></tr></thead><tbody>${P.map(p => `<tr><td><b>${esc(p.bed)}</b></td><td>${esc(p.name)} / ${esc(p.age)}</td><td>${esc(p.dx)}</td><td>${printBadges(bd(p))}</td><td>${esc(p.tasks.split('\n')[0])}</td><td>${news(p)}</td></tr>`).join('')}</tbody></table><p style="font-size:11px">${esc(t('prn.sig'))}</p>`;
    const a5 = P.map(p => `<div class="a5"><h4><span>${esc(p.bed)} — ${esc(p.name)} (${esc(p.age)})</span><span class="qr" aria-hidden="true"></span></h4><div>${printBadges(bd(p))} | MRN ${esc(p.mrn)}</div><div><b>S:</b> ${esc(p.dx)} — ${esc(p.day)} — ${esc(p.code)} — ${esc(isoLabel(p.iso))} — ${esc(t('f.allergy'))}: <b>${esc(p.allergy)}</b></div><div><b>B:</b> ${esc(medsText(p))} | ${esc(linesText(p))}</div><div><b>A:</b> HR ${esc(p.hr)} BP ${esc(bpText(p) || '—')} mmHg RR ${esc(p.rr)} SpO₂ ${esc(p.spo2)} T ${esc(p.temp)} (NEWS2 ${news(p)})${assessText(p) ? ` | ${esc(assessText(p))}` : ''}</div><div><b>R:</b> ${esc(p.tasks).replace(/\n/g, ' ⟵ ')} | <b>${esc(t('f.call'))}:</b> ${esc(p.call)}</div><div class="bx">${esc(t('prn.manualNotes'))}</div><small>${esc(t('prn.printed', ts()))}</small></div>`).join('');
    return `<div class="card noprint"><div class="row"><span>${esc(t('prn.nurse'))} <select style="width:auto" aria-label="${esc(t('prn.nurse'))}" onchange="pf=this.value;R()"><option value="all">${esc(t('prn.all'))}</option>${NU.map(n => `<option ${n === pf ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></span><span><button type="button" class="b ${pm === 'a4' ? '' : 'g'}" onclick="pm='a4';R()">${esc(t('prn.a4'))}</button><button type="button" class="b ${pm === 'a5' ? '' : 'g'}" onclick="pm='a5';R()">${esc(t('prn.a5'))}</button><button type="button" class="b ok" onclick="pr()">${esc(t('prn.print'))}</button></span></div></div><div class="paper">${pm === 'a4' ? a4 : a5}</div>`;
  },

  aud(){
    const action = l => l.k ? t(l.k) + (l.bed ? ' — ' + l.bed : '') : (l.a || '');
    return `<div class="card"><h3>${esc(t('aud.title'))}</h3><table><thead><tr><th>${esc(t('aud.time'))}</th><th>${esc(t('aud.user'))}</th><th>${esc(t('aud.action'))}</th></tr></thead><tbody>${S.log.map(l => `<tr><td>${esc(l.t)}</td><td>${esc(l.u)}</td><td>${esc(action(l))}</td></tr>`).join('') || `<tr><td colspan="3">${esc(t('aud.none'))}</td></tr>`}</tbody></table></div>`;
  }
};

export function pr(){
  log('log.print');
  let s = document.getElementById('pg');
  if (!s){ s = document.createElement('style'); s.id = 'pg'; document.head.appendChild(s); }
  s.textContent = '@page{size:' + (pm === 'a4' ? 'A4' : 'A5') + ';margin:10mm}';
  if (window.AndroidPrint && typeof window.AndroidPrint.printPage === 'function'){
    window.AndroidPrint.printPage('Bedside-Handover-' + pm.toUpperCase());
  } else window.print();
}
