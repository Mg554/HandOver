// core.js — pure helpers and clinical domain logic.
// No DOM, no storage: everything here is safe to unit-test in Node.
import { t } from './i18n.js';

export const NU = ['سارة', 'أحمد', 'ليلى'];

export const H = 3600e3; // one hour in milliseconds

// Threshold at which NEWS2 is considered high and must be escalated.
export const NEWS_ALERT = 5;

// Vitals that feed NEWS2 and trigger the "stale vitals" safety warning.
export const VITALS = ['hr', 'bp', 'rr', 'spo2', 'temp'];

// Required (blocking) fields: signing is refused until these are filled.
export const REQ = ['name', 'age', 'mrn', 'dx', 'code', 'allergy', 'hr', 'bp', 'rr', 'spo2', 'temp', 'tasks', 'call'];

// --- Structured-section vocabularies -----------------------------------------
// --- medication model (B2) -------------------------------------------------------
// Each med group keeps { cat, label, items }, but every item is an object:
//   item = { name, dose, doseUnit, ml, rate, rateUnit, hi, note }
// dose / ml / rate are numeric STRINGS (kept as strings so "8." survives typing).
export const DOSE_UNITS = ['', 'mcg', 'mg', 'g', 'units', 'mEq', 'mL'];
export const RATE_UNITS = ['', 'mL/hr', 'mcg/min', 'mcg/kg/min', 'mg/hr', 'units/hr'];
export const MAX_MED_GROUPS = 12;
export const MAX_MED_ITEMS = 30;

// High-alert medications (owner-approved; edit in ONE place).
export const HIGH_ALERT = [
  'Insulin', 'Heparin', 'Enoxaparin', 'Fentanyl', 'Morphine', 'Hydromorphone',
  'Midazolam', 'Propofol', 'Dexmedetomidine', 'Ketamine', 'Norepinephrine',
  'Epinephrine', 'Vasopressin', 'Dopamine', 'Dobutamine', 'Milrinone',
  'Amiodarone', 'Potassium chloride', 'Magnesium sulfate', 'Rocuronium',
  'Cisatracurium', 'Succinylcholine', 'Alteplase', 'Sodium chloride 3%',
  'Dextrose 50%'
];
export const MED_SUGGEST = HIGH_ALERT.slice();

// Keep digits and ONE dot, drop every other character; max 10 chars.
// "5mg" -> "5", "1.2.3" -> "1.23", ".5" -> ".5", "abc"/"" -> "".
export function cleanNum(s){
  const t = String(s ?? '').replace(/[^0-9.]/g, '').slice(0, 10);
  const i = t.indexOf('.');
  return i === -1 ? t : t.slice(0, i + 1) + t.slice(i + 1).replace(/\./g, '');
}

// Case-insensitive match on word boundaries: "Insulin regular" matches,
// "Insulinoma" does not. Empty -> false.
export function isHighAlert(name){
  const n = String(name ?? '').trim();
  if (!n) return false;
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return HIGH_ALERT.some(h => new RegExp(`(^|[^A-Za-z0-9])${escRe(h)}([^A-Za-z0-9]|$)`, 'i').test(n));
}

export const emptyMed = () => ({ name: '', dose: '', doseUnit: '', ml: '', rate: '', rateUnit: '', hi: 0, note: '' });

// Sanitize one med item. Strings become { name, ...empty, hi from list }.
// On sanitize/load a trailing dot is dropped ("8." -> "8"); while typing the
// raw input keeps the dot (the UI writes back the typed cleanNum value).
export function sanitizeMed(x){
  if (typeof x === 'string' || typeof x === 'number'){
    const name = String(x).trim().slice(0, 60);
    return { ...emptyMed(), name, hi: isHighAlert(name) ? 1 : 0 };
  }
  const s = (x && typeof x === 'object') ? x : {};
  const dropDot = v => (v.length > 1 && v.endsWith('.')) ? v.slice(0, -1) : v;
  const name = String(s.name ?? '').trim().slice(0, 60);
  const m = {
    name,
    dose: dropDot(cleanNum(s.dose).slice(0, 10)),
    doseUnit: DOSE_UNITS.includes(s.doseUnit) ? s.doseUnit : '',
    ml: dropDot(cleanNum(s.ml).slice(0, 10)),
    rate: dropDot(cleanNum(s.rate).slice(0, 10)),
    rateUnit: RATE_UNITS.includes(s.rateUnit) ? s.rateUnit : '',
    hi: s.hi ? 1 : 0,
    note: String(s.note ?? '').trim().slice(0, 100)
  };
  // No auto high-alert here: a manual untick must survive load/normalize.
  // Auto-ON happens only in the UI name path (medSet 'name').
  return m;
}

// Sanitize one med group: unknown cats kept, items capped at MAX_MED_ITEMS.
export function sanitizeMedGroup(g){
  const s = (g && typeof g === 'object') ? g : {};
  return {
    cat: String(s.cat ?? ''),
    label: String(s.label ?? ''),
    items: (Array.isArray(s.items) ? s.items : []).slice(0, MAX_MED_ITEMS).map(sanitizeMed)
  };
}

// Sanitize the whole meds list, capped at MAX_MED_GROUPS.
export function sanitizeMeds(list){
  return (Array.isArray(list) ? list : []).slice(0, MAX_MED_GROUPS).map(sanitizeMedGroup);
}

// One item as plain text, omitting empty parts:
//   Name 5 mg / 50 mL @ 5 mL/hr [HA] (note)
export function medItemText(m){
  const x = (m && typeof m === 'object') ? m : { name: String(m ?? '') };
  const name = String(x.name ?? '').trim();
  const dose = cleanNum(x.dose);
  const doseUnit = DOSE_UNITS.includes(x.doseUnit) ? x.doseUnit : '';
  const ml = cleanNum(x.ml);
  const rate = cleanNum(x.rate);
  const rateUnit = RATE_UNITS.includes(x.rateUnit) ? x.rateUnit : '';
  const note = String(x.note ?? '').trim();
  let s = name;
  if (dose) s += ` ${dose}${doseUnit ? ' ' + doseUnit : ''}`;
  if (ml) s += dose ? ` / ${ml} mL` : `${s ? ' ' : ''}${ml} mL`;
  if (rate) s += ` @ ${rate}${rateUnit ? ' ' + rateUnit : ''}`;
  if (x.hi) s += ' [HA]';
  if (note) s += ` (${note})`;
  return s;
}

export const MED_CATS = ['vaso', 'sedation', 'alert', 'other'];       // medication groups
export const ASSESS_KEYS = ['pain', 'resp', 'fluid', 'wound', 'neuro', 'nutr'];
export const RECO_KEYS = ['pend', 'wait', 'edu'];

// --- assessment vocabularies (B3) --------------------------------------------
// Oxygen delivery devices, IV fluid types, GCS / RASS scales, diets.
export const O2_DEVICES = ['', 'room_air', 'nasal_cannula', 'simple_mask', 'nrb', 'venturi', 'hfnc', 'niv', 'vent'];
export const FLUID_TYPES = ['', 'ns', 'rl', 'd5w', 'd5ns', 'd5_half_ns', 'iso_bicarb', 'hts', 'other'];
export const SPECIAL_FLUIDS = ['iso_bicarb', 'hts'];
export const GCS_E = ['', '4', '3', '2', '1'];
export const GCS_V = ['', '5', '4', '3', '2', '1'];
export const GCS_M = ['', '6', '5', '4', '3', '2', '1'];
export const GCS_SUFFIXES = ['', 'T', 'C'];
export const RASS_LEVELS = ['', '+4', '+3', '+2', '+1', '0', '-1', '-2', '-3', '-4', '-5'];
export const DIET_TYPES = ['', 'npo', 'clear_liq', 'full_liq', 'soft', 'regular', 'diabetic', 'low_na', 'renal', 'enteral', 'tpn'];

// GCS total: null unless E, V and M are all present and valid. The T/C suffix
// (tube / eye closed) is annotation only and NEVER changes the numeric score.
export function gcsTotal(neuro){
  const n = (neuro && typeof neuro === 'object') ? neuro : {};
  const e = GCS_E.includes(n.gcsE) ? n.gcsE : '';
  const v = GCS_V.includes(n.gcsV) ? n.gcsV : '';
  const m = GCS_M.includes(n.gcsM) ? n.gcsM : '';
  if (!e || !v || !m) return null;
  const score = Number(e) + Number(v) + Number(m);
  const suffix = (n.gcsSuffix === 'T' || n.gcsSuffix === 'C') ? n.gcsSuffix : '';
  return { score, suffix, text: `${score}${suffix}` };
}

// Legacy (lines.v 1) vocabularies — kept only so old saved records can be migrated.
export const TUBE_KEYS = ['ett', 'trach', 'peg', 'ngt'];
export const CVC_KEYS = ['cvc', 'temp', 'midline'];
export const CVC_VEINS = ['jugular', 'subclavian', 'femoral', 'picc', 'other'];
export const PIV_VEINS = ['antecubital', 'basilic', 'cephalic', 'forearm', 'hand', 'other'];
export const ART_SITES = ['radial', 'femoral', 'dp'];
export const DRAIN_SITES = ['abd', 'head', 'other'];

// --- device model (lines.v === 2) ---------------------------------------------
// Catalog: [kind, group]. 'other' is the fallback group for unknown kinds.
export const DEVICES = [
  ['cvc', 'vascular'], ['temp', 'vascular'], ['picc', 'vascular'], ['midline', 'vascular'], ['art', 'vascular'], ['piv', 'vascular'],
  ['hemovac', 'drain'], ['jp', 'drain'], ['pigtail', 'drain'], ['chest', 'drain'], ['nephro', 'drain'], ['evd', 'drain'], ['drain_other', 'drain'],
  ['ett', 'resp'], ['trach', 'resp'],
  ['ngt', 'gi'], ['ogt', 'gi'], ['peg', 'gi'],
  ['foley', 'urinary'], ['suprapubic', 'urinary'],
  ['other', 'other']
];
export const DEVICE_KINDS = DEVICES.map(([k]) => k);
export const DEVICE_GROUP = Object.fromEntries(DEVICES);
export const DEVICE_GROUPS = ['vascular', 'drain', 'resp', 'gi', 'urinary', 'other'];

// Where each kind may sit. Kinds missing from this map (resp / gi / urinary) have no site.
export const DEVICE_SITES = {
  cvc: ['jugular', 'subclavian', 'femoral', 'other'],
  temp: ['jugular', 'subclavian', 'femoral', 'other'],
  picc: ['basilic', 'cephalic', 'brachial', 'other'],
  midline: ['basilic', 'cephalic', 'brachial', 'other'],
  art: ['radial', 'femoral', 'brachial', 'dorsalis_pedis', 'other'],
  piv: ['antecubital', 'basilic', 'cephalic', 'forearm', 'hand', 'other'],
  hemovac: ['abdomen', 'chest', 'head', 'flank', 'pelvis', 'other'],
  jp: ['abdomen', 'chest', 'head', 'flank', 'pelvis', 'other'],
  pigtail: ['abdomen', 'chest', 'head', 'flank', 'pelvis', 'other'],
  chest: ['abdomen', 'chest', 'head', 'flank', 'pelvis', 'other'],
  nephro: ['abdomen', 'chest', 'head', 'flank', 'pelvis', 'other'],
  evd: ['abdomen', 'chest', 'head', 'flank', 'pelvis', 'other'],
  drain_other: ['abdomen', 'chest', 'head', 'flank', 'pelvis', 'other']
};
// Left/right only makes sense for these kinds.
export const DEVICE_SIDE = ['cvc', 'temp', 'picc', 'midline', 'art', 'piv', 'chest', 'nephro'];
// Optional extras, per kind.
export const DEVICE_PRESSURE = ['hemovac'];
export const DEVICE_MATERIAL = ['foley'];
export const DEVICE_DEPTH = ['ett'];
// Size unit hint per kind: shown as the editor placeholder and appended to a bare size in text.
export const DEVICE_UNIT = { ett: 'mm', trach: 'mm', ngt: 'Fr', ogt: 'Fr', peg: 'Fr', foley: 'Fr', suprapubic: 'Fr', pigtail: 'Fr', chest: 'Fr', nephro: 'Fr', piv: 'G' };
export const DEVICE_FIELDS = ['id', 'kind', 'site', 'siteOther', 'side', 'size', 'at', 'pressure', 'material', 'depth', 'note'];
export const MAX_DEVICES = 20;

const clip = (v, n) => String(v ?? '').trim().slice(0, n);
let devSeq = 0;

// Short unique [a-z0-9] id, generated when missing (or already taken).
export function newDeviceId(taken){
  let id;
  do {
    devSeq++;
    id = (devSeq.toString(36) + Math.random().toString(36).slice(2, 8)).replace(/[^a-z0-9]/g, '');
  } while (taken && taken.has(id));
  return id || 'd1';
}

// Empty device of a kind. Never pre-fills site / side / date: only the "Now" button stamps `at`.
export function emptyDevice(kind){
  const k = DEVICE_KINDS.includes(kind) ? kind : 'other';
  return {
    id: '', kind: k, site: '', siteOther: '',
    side: DEVICE_SIDE.includes(k) ? 'rt' : '',
    size: '', at: '', pressure: '', material: '', depth: '', note: ''
  };
}

// Validate one device: unknown kind -> 'other' (data kept), enums that do not belong
// to the kind are dropped, free text is trimmed and capped.
export function sanitizeDevice(src, taken){
  const s = (src && typeof src === 'object') ? src : {};
  const d = emptyDevice(s.kind);
  const rawSite = s.site == null ? '' : String(s.site).trim();
  const sites = DEVICE_SITES[d.kind] || [];
  d.site = rawSite ? (sites.includes(rawSite) ? rawSite : 'other') : '';
  d.siteOther = d.site === 'other'
    ? (clip(s.siteOther, 40) || (rawSite && !sites.includes(rawSite) ? clip(rawSite, 40) : ''))
    : '';
  d.side = DEVICE_SIDE.includes(d.kind) ? (s.side === 'lt' ? 'lt' : 'rt') : '';
  d.size = clip(s.size, 12);
  d.at = validAt(s.at) ? String(s.at) : '';
  d.pressure = DEVICE_PRESSURE.includes(d.kind) && (s.pressure === 'pos' || s.pressure === 'neg') ? s.pressure : '';
  d.material = DEVICE_MATERIAL.includes(d.kind) && (s.material === 'silicone' || s.material === 'latex') ? s.material : '';
  d.depth = DEVICE_DEPTH.includes(d.kind) ? clip(s.depth, 8) : '';
  d.note = clip(s.note, 200);
  const id = String(s.id || '');
  d.id = (/^[a-z0-9]{1,12}$/.test(id) && !(taken && taken.has(id))) ? id : newDeviceId(taken);
  if (taken) taken.add(d.id);
  return d;
}

// Device list for a record, sanitized and capped at MAX_DEVICES.
export function migrateDevices(list){
  const taken = new Set();
  return (Array.isArray(list) ? list : []).slice(0, MAX_DEVICES).map(d => sanitizeDevice(d, taken));
}

// --- device dates -------------------------------------------------------------
const AT_FULL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const AT_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// 'YYYY-MM-DDTHH:mm' or legacy 'YYYY-MM-DD' -> a LOCAL Date; anything else -> null.
export function atDate(v){
  const s = String(v == null ? '' : v);
  let m = AT_FULL.exec(s), y, mo, da, h = 0, mi = 0;
  if (m){ [, y, mo, da, h, mi] = m.map(Number); }
  else {
    m = AT_DATE.exec(s);
    if (!m) return null;
    [, y, mo, da] = m.map(Number);
  }
  const d = new Date(y, mo - 1, da, h, mi);       // local time, never UTC
  const ok = d.getFullYear() === y && d.getMonth() === mo - 1 && d.getDate() === da
    && d.getHours() === h && d.getMinutes() === mi;
  return ok ? d : null;
}
export const validAt = v => atDate(v) !== null;
const DAY_MS = 864e5;
const dayOf = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();

// Days since insertion, counting the insertion calendar day as Day 1 (LOCAL days).
// `now` is a parameter so the helper stays testable.
export function devDay(d, now = Date.now()){
  const at = atDate(d && d.at);
  if (!at) return null;
  const n = now instanceof Date ? now : new Date(now);
  if (at.getTime() > n.getTime()) return null;    // dated in the future -> no day yet
  return Math.round((dayOf(n) - dayOf(at)) / DAY_MS) + 1;
}

// Fresh structured-section defaults (lines.v 2: a flat device list).
export const emptyLines = () => ({ v: 2, devices: [], note: '' });
// Pre-v2 fields, kept at inert defaults after migration so older exports still read cleanly.
export const legacyLines = () => ({
  cvc: { type: 'none', vein: 'none', veinOther: '', side: 'rt' },
  piv: { vein: 'none', veinOther: '', side: 'rt', note: '' },
  art: { site: 'none', side: 'rt' },
  drain: { site: 'none', note: '' },
  tubes: Object.fromEntries(TUBE_KEYS.map(k => [k, { on: 0, size: '', date: '' }]))
});
export const emptyAssess = () => Object.fromEntries(ASSESS_KEYS.map(k => [k, emptyAssessItem(k)]));
export const emptyReco = () => Object.fromEntries(RECO_KEYS.map(k => [k, { on: 0, note: '' }]));

// Fresh assessment item for a key. pain / wound stay { on, note }; the four
// structured categories carry their own subfields (B3).
export function emptyAssessItem(k){
  if (k === 'resp') return { on: 0, device: '', flow: '', note: '' };
  if (k === 'fluid') return { on: 0, type: '', rate: '', special: 0, htsPct: '', note: '' };
  if (k === 'neuro') return { on: 0, gcsE: '', gcsV: '', gcsM: '', gcsSuffix: '', rass: '', note: '' };
  if (k === 'nutr') return { on: 0, diet: '', note: '' };
  return { on: 0, note: '' };
}

// Sanitize one assessment item, preserving on / note and validating the
// structured subfields. `legacy` is the old top-level boolean flag (0|1).
// Auto-`special` is NOT applied here (that happens only in the UI type path),
// so a manual untick survives load / normalize.
export function sanitizeAssessItem(k, src, legacy){
  const primitive = typeof src === 'boolean' || typeof src === 'number';
  const s = (!primitive && src && typeof src === 'object') ? src : {};
  const on = (s.on || (primitive ? src : legacy)) ? 1 : 0;
  const note = s.note != null ? String(s.note).trim().slice(0, 200) : '';
  if (k === 'resp')
    return { on, device: O2_DEVICES.includes(s.device) ? s.device : '', flow: cleanNum(s.flow), note };
  if (k === 'fluid'){
    const type = FLUID_TYPES.includes(s.type) ? s.type : '';
    return { on, type, rate: cleanNum(s.rate), special: s.special ? 1 : 0, htsPct: type === 'hts' ? cleanNum(s.htsPct) : '', note };
  }
  if (k === 'neuro')
    return {
      on,
      gcsE: GCS_E.includes(s.gcsE) ? s.gcsE : '',
      gcsV: GCS_V.includes(s.gcsV) ? s.gcsV : '',
      gcsM: GCS_M.includes(s.gcsM) ? s.gcsM : '',
      gcsSuffix: GCS_SUFFIXES.includes(s.gcsSuffix) ? s.gcsSuffix : '',
      rass: RASS_LEVELS.includes(s.rass) ? s.rass : '',
      note
    };
  if (k === 'nutr') return { on, diet: DIET_TYPES.includes(s.diet) ? s.diet : '', note };
  return { on, note };
}

// Structured detail (without the note) for one assessment item, used by the
// bedside chips and the print / text summary.
export function assessStruct(k, x){
  const parts = [];
  if (k === 'resp'){
    if (x.device) parts.push(t('a.o2.d.' + x.device));
    if (x.flow) parts.push(`${x.flow} L/min`);
  } else if (k === 'fluid'){
    if (x.type) parts.push(t('a.fl.t.' + x.type));
    if (x.rate) parts.push(`${x.rate} mL/hr`);
    if (x.type === 'hts' && x.htsPct) parts.push(`(${x.htsPct}%)`);
    if (x.special) parts.push('[Special]');
  } else if (k === 'neuro'){
    const g = gcsTotal(x);
    if (g) parts.push(`GCS ${g.text}`);
    if (x.rass) parts.push(`RASS ${x.rass}`);
  } else if (k === 'nutr'){
    if (x.diet) parts.push(t('a.nutr.d.' + x.diet));
  }
  return parts.join(' ');
}

// BP as a display string: "sys/dia", "sys", or "" (mmHg added at the render site).
export const bpText = p => {
  const s = String(p.bp ?? '').trim(), d = String(p.dbp ?? '').trim();
  if (!s && !d) return '';
  return d ? `${s}/${d}` : s;
};

// Empty patient template. `mk()` clones this so every record has the full shape.
export const blank = {
  bed: '', nurse: '', name: '', age: '', mrn: '', dx: '', day: '', code: '', iso: 'لا يوجد', allergy: '',
  falls: 0, press: 0,
  hist: '',
  meds: [],                 // [{ cat, label, items: [name, ...] }]
  lines: emptyLines(),      // structured lines / drains / tubes
  hr: '', bp: '', dbp: '', rr: '', spo2: '', temp: '',
  vts: 0,
  assess: emptyAssess(),    // { pain: { on, note }, ... }
  labs: '',
  tasks: '', call: '',
  reco: emptyReco(),        // { pend: { on, note }, ... }
  note: '',
  sig: {}, add: [], vhist: []
};

// Escape untrusted text before injecting it into innerHTML.
// esc is for HTML text / attribute contexts only; never interpolate user data into inline-handler JS.
export const esc = s => String(s ?? '').replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));

// Timestamp string used across the UI and the audit log (en-GB, 24h).
export const ts = (d = new Date()) => d.toLocaleString('en-GB', { hour12: false }).slice(0, 17);

// Deep-clone the blank template, then apply overrides.
export function mk(o){ return Object.assign(JSON.parse(JSON.stringify(blank)), o); }

// ---- structured-section migration (keeps older saved records working) --------
// Map the pre-v2 fields into devices. A device is created only when some field is
// non-default; the legacy keys are kept back at their inert defaults.
function legacyDevices(src){
  const raw = (src && typeof src === 'object') ? src : {};
  const devices = [];
  const taken = new Set();
  const take = d => devices.push(sanitizeDevice(d, taken));
  const asObj = x => (x && typeof x === 'object') ? x : {};

  // Central venous access — old `cvc.type` is none | cvc | temp | midline (CVC_KEYS).
  let c = typeof raw.cvc === 'string' ? { type: raw.cvc } : raw.cvc;
  c = asObj(c);
  const cvcType = CVC_KEYS.includes(c.type) ? c.type : 'none';
  if (cvcType !== 'none'){
    // The old default shape stored vein 'none' for "no site" — normalize it (and
    // empty) to '' so it never sanitizes to site 'other' + siteOther 'none'.
    // Old 'picc' vein is not a site -> sanitized to 'other' with a PICC tag.
    const cvcVein = (!c.vein || c.vein === 'none') ? '' : String(c.vein);
    take({
      kind: cvcType === 'temp' ? 'temp' : cvcType === 'midline' ? 'midline' : 'cvc',
      site: cvcVein,
      siteOther: c.veinOther || (cvcVein === 'picc' ? 'PICC' : ''),
      side: c.side
    });
  }

  // Peripheral venous access — old free-text `piv` string becomes a note.
  let pv = typeof raw.piv === 'string' ? { note: raw.piv } : raw.piv;
  pv = asObj(pv);
  const pvSite = PIV_VEINS.includes(pv.vein) ? pv.vein : '';
  if (pvSite || (pv.note && String(pv.note).trim()) || pv.side === 'lt'){
    take({ kind: 'piv', site: pvSite, siteOther: pv.veinOther, side: pv.side, note: pv.note });
  }

  // Arterial line — old 'dp' site becomes dorsalis_pedis.
  const art = asObj(raw.art);
  if (art.site && art.site !== 'none'){
    take({ kind: 'art', site: String(art.site) === 'dp' ? 'dorsalis_pedis' : art.site, side: art.side });
  }

  // Drain — the old type was never recorded, so it becomes a generic drain.
  // The old default shape stored site 'none' for "no site" — normalize it (and
  // empty) to '' so it never sanitizes to site 'other' + siteOther 'none'.
  const dr = asObj(raw.drain);
  const drainSite = (!dr.site || dr.site === 'none') ? '' : String(dr.site);
  if (drainSite || (dr.note && String(dr.note).trim())){
    const SITE_ALIAS = { abd: 'abdomen', head: 'head', other: 'other' };
    take({ kind: 'drain_other', site: SITE_ALIAS[drainSite] || drainSite, note: dr.note });
  }

  // Tubes — only the switched-on ones become devices; old `ngt` is tagged NGT/OGT.
  TUBE_KEYS.forEach(k => {
    const x = asObj(asObj(raw.tubes)[k]);
    if (!x.on) return;
    take({ kind: k, size: x.size, at: x.date, note: k === 'ngt' ? 'NGT/OGT' : '' });
  });

  return Object.assign(legacyLines(), { devices: devices.slice(0, MAX_DEVICES) });
}

// Any `lines` value (v1 shape, string, null, garbage or already v2) -> lines.v 2.
// Idempotent: a v2 record is only re-sanitized, its shape is never changed again.
export function migrateLines(src){
  if (src && typeof src === 'object' && src.v === 2){
    return Object.assign({}, src, { v: 2, devices: migrateDevices(src.devices), note: src.note != null ? String(src.note) : '' });
  }
  const out = legacyDevices(src);
  out.v = 2;
  out.note = typeof src === 'string' ? src : (src && src.note != null ? String(src.note) : '');
  return out;
}

function mergeFlags(def, src, legacy){
  Object.keys(def).forEach(k => {
    const s = (src && src[k]) || {};
    def[k] = { on: s.on ? 1 : (legacy && legacy[k] ? 1 : 0), note: s.note != null ? String(s.note) : '' };
  });
  return def;
}

// Assessment merge: structured categories are validated through sanitizeAssessItem
// (preserving on / note and the legacy top-level boolean flag).
function mergeAssess(def, src, legacy){
  ASSESS_KEYS.forEach(k => {
    const s = src && src[k] != null ? src[k] : {};
    def[k] = sanitizeAssessItem(k, s, legacy && legacy[k]);
  });
  return def;
}

// BP split migration: `bp` stays the Systolic value; `dbp` is the Diastolic.
// Accepts a legacy object { sys, dia } / { sbp, dbp } or top-level sbp/dbp.
function migrateBP(out){
  const bo = (out.bp && typeof out.bp === 'object') ? out.bp : null;
  const rawSys = bo ? (bo.sys ?? bo.sbp ?? out.sbp) : (out.sbp ?? out.bp);
  const rawDia = bo ? (bo.dia ?? bo.dbp ?? out.dia ?? out.dbp) : (out.dia ?? out.dbp);
  const dropDot = v => v.endsWith('.') ? v.slice(0, -1) : v;
  out.bp = dropDot(cleanNum(rawSys));
  out.dbp = dropDot(cleanNum(rawDia));
  delete out.sbp;
  delete out.dia;
}

// Normalize any record (old or new shape) into the current structured model.
export function migratePatient(p){
  const out = Object.assign(mk({}), p || {});
  // Medications: legacy free text becomes an "Others" group.
  if (typeof out.meds === 'string'){ const s = out.meds.trim(); out.meds = s ? [{ cat: 'other', label: '', items: [s] }] : []; }
  if (!Array.isArray(out.meds)) out.meds = [];
  else out.meds = sanitizeMeds(out.meds);
  // Lines / drains / tubes (any old shape is upgraded to the v2 device list).
  out.lines = migrateLines(out.lines);
  // Assessment / recommendation: keep legacy boolean flags.
  const legacyAssess = {}, legacyReco = {};
  ASSESS_KEYS.forEach(k => { if (out[k] !== undefined){ legacyAssess[k] = out[k]; delete out[k]; } });
  RECO_KEYS.forEach(k => { if (out[k] !== undefined){ legacyReco[k] = out[k]; delete out[k]; } });
  out.assess = mergeAssess(emptyAssess(), out.assess, legacyAssess);
  out.reco = mergeFlags(emptyReco(), out.reco, legacyReco);
  // Vitals: split BP into systolic (`bp`) + diastolic (`dbp`).
  migrateBP(out);
  // Signature / addenda / trend.
  out.sig = (out.sig && typeof out.sig === 'object') ? out.sig : {};
  out.add = Array.isArray(out.add) ? out.add : [];
  out.vhist = Array.isArray(out.vhist) ? out.vhist : [];
  return out;
}

// Treat these values as "none" for allergy / isolation.
const NONE = ['لا يوجد', 'none', 'no', 'n/a', 'nil', '-'];
export const isNone = v => !String(v ?? '').trim() || NONE.includes(String(v).trim().toLowerCase()) || NONE.includes(String(v).trim());

// Coerce a vitals value to a number, or null when it is not usable.
const num = v => (v === '' || v == null || Number.isNaN(+v)) ? null : +v;

// Map a value through ordered threshold bands, returning the first match's score.
const band = (x, ranges) => { for (const [f, s] of ranges) if (f(x)) return s; return 0; };

// NEWS2 aggregate score from the five tracked vitals (0 when nothing is recorded).
export function news(p){
  let s = 0;
  const rr = num(p.rr);
  if (rr !== null) s += band(rr, [[x => x <= 8, 3], [x => x <= 11, 1], [x => x <= 20, 0], [x => x <= 24, 2], [() => true, 3]]);
  const spo2 = num(p.spo2);
  if (spo2 !== null) s += band(spo2, [[x => x <= 91, 3], [x => x <= 93, 2], [x => x <= 95, 1]]);
  const bp = num(p.bp);
  if (bp !== null) s += band(bp, [[x => x <= 90, 3], [x => x <= 100, 2], [x => x <= 110, 1], [x => x <= 219, 0], [() => true, 3]]);
  const hr = num(p.hr);
  if (hr !== null) s += band(hr, [[x => x <= 40, 3], [x => x <= 50, 1], [x => x <= 90, 0], [x => x <= 110, 1], [x => x <= 130, 2], [() => true, 3]]);
  const temp = num(p.temp);
  if (temp !== null) s += band(temp, [[x => x <= 35, 3], [x => x <= 36, 1], [x => x <= 38, 0], [x => x <= 39, 1], [() => true, 2]]);
  return s;
}

// CSS modifier for the NEWS2 badge: h = high, m = medium, '' = low.
export const newsLevel = s => s >= 7 ? 'h' : s >= 5 ? 'm' : '';

// Rendered NEWS2 pill.
export const nb = p => { const s = news(p); return `<span class="news ${newsLevel(s)}">NEWS2 ≈ ${s}</span>`; };

// Map a stored isolation value to its display label in the current language.
export function isoLabel(v){
  const map = { 'لا يوجد': 'iso.none', 'عزل تماسي': 'iso.contact', 'عزل رذاذي': 'iso.droplet', 'عزل هوائي': 'iso.airborne' };
  return t(map[v] || 'iso.none');
}

// Safety badges (DNR / allergy / falls / pressure / isolation).
export function bd(p){
  const badge = (cls, key, textKey) => `<b class="bg ${cls}" role="img" aria-label="${esc(t(key))}">${esc(t(textKey))}</b>`;
  let b = '';
  if (p.code === 'DNR') b += badge('k', 'badge.dnr', 'badge.dnr.short');
  if (!isNone(p.allergy)) b += badge('a', 'badge.allergy', 'badge.allergy.short');
  if (p.falls) b += badge('f', 'badge.falls', 'badge.falls.short');
  if (p.press) b += badge('f', 'badge.press', 'badge.press.short');
  if (!isNone(p.iso)) b += badge('i', 'badge.iso', 'badge.iso.short');
  return b;
}

// ---- plain-text summaries for bedside / print -------------------------------
const MED_LABEL_KEY = { vaso: 'med.cat.vaso', sedation: 'med.cat.sedation', alert: 'med.cat.alert', other: 'med.cat.other' };
export const medCatLabel = g => MED_LABEL_KEY[g.cat] ? t(MED_LABEL_KEY[g.cat]) : (g.label || t('med.cat.custom'));

export function medsText(p){
  const gs = Array.isArray(p.meds) ? p.meds : [];
  return gs.map(g => {
    const items = (g.items || []).map(medItemText).map(x => x.trim()).filter(Boolean);
    return items.length ? `${medCatLabel(g)}: ${items.join(', ')}` : '';
  }).filter(Boolean).join(' | ');
}

export const cvcLabel = v => t('lines.cvc.' + (CVC_KEYS.includes(v) ? v : 'none'));
export const artLabel = v => t('lines.art.' + (v && v !== 'none' ? v : 'none'));
export const sideLabel = v => t(v === 'lt' ? 'lines.lt' : 'lines.rt');
export const drainLabel = v => t('lines.drain.' + (v && v !== 'none' ? v : 'none'));
export const tubeLabel = k => t('lines.tube.' + k);
export const veinLabel = v => t('vein.' + (v && v !== 'none' ? v : 'none'));
export const veinText = o => (o && o.vein === 'other') ? (String(o.veinOther || '').trim() || t('vein.other')) : veinLabel(o && o.vein);

// --- device labels (lines.v 2) -------------------------------------------------
export const kindLabel = k => t('lines.k.' + (DEVICE_KINDS.includes(k) ? k : 'other'));

// Size-field label per device kind (label text only; the placeholder/unit hint is unchanged).
export const sizeLabelKey = k => (k === 'ett' || k === 'trach') ? 'lines.size.id'
  : k === 'piv' ? 'lines.size.g'
  : ['chest', 'pigtail', 'nephro', 'foley', 'suprapubic', 'ngt', 'ogt', 'peg'].includes(k) ? 'lines.size.fr'
  : 'lines.size';
export const groupLabel = g => t('lines.grp.' + (DEVICE_GROUPS.includes(g) ? g : 'other'));
// Site labels reuse the existing vein.* keys where they exist; the newer sites live under lines.site.*.
export const VEIN_SITES = ['jugular', 'subclavian', 'femoral', 'antecubital', 'basilic', 'cephalic', 'forearm', 'hand', 'other'];
export const siteLabel = v => (VEIN_SITES.includes(v) ? t('vein.' + v) : t('lines.site.' + v));
export const devHue = d => {
  const g = DEVICE_GROUP[d.kind] || 'other';
  return g === 'vascular' ? (d.kind === 'piv' ? 'piv' : d.kind === 'art' ? 'art' : 'cvc')
    : g === 'drain' ? 'drain' : 'tube';
};

// '16' + unit Fr -> '16 Fr'; a size that already carries a unit is left alone.
const fitUnit = (s, u) => (u && !new RegExp(u, 'i').test(s)) ? s + ' ' + u : s;

// " — 12/10 14:30, Day 3" (or " — 12/10/2026" for a legacy date-only value).
function atSuffix(d, now){
  const dt = atDate(d.at);
  if (!dt) return '';
  const pad = n => String(n).padStart(2, '0');
  const date = `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}`;
  const when = String(d.at).includes('T') ? `${date} ${pad(dt.getHours())}:${pad(dt.getMinutes())}` : `${date}/${dt.getFullYear()}`;
  const day = devDay(d, now);
  return ` — ${when}${day ? `, ${t('lines.dayN', day)}` : ''}`;
}

// One device as a plain-text line: "CVC jugular rt 7Fr — 12/10 14:30, Day 3".
export function devText(d, now = Date.now()){
  const parts = [kindLabel(d.kind)];
  if (d.site) parts.push(d.site === 'other' ? (String(d.siteOther || '').trim() || siteLabel('other')) : siteLabel(d.site));
  if (d.side) parts.push(sideLabel(d.side));
  if (d.size) parts.push(fitUnit(String(d.size), DEVICE_UNIT[d.kind]));
  if (d.depth && String(d.depth).trim()) parts.push(/cm/i.test(String(d.depth)) ? String(d.depth).trim() : String(d.depth).trim() + ' cm');
  if (d.pressure) parts.push(t(d.pressure === 'pos' ? 'lines.pressure.pos' : 'lines.pressure.neg'));
  if (d.material) parts.push(t('lines.material.' + d.material));
  if (d.note && String(d.note).trim()) parts.push('(' + String(d.note).trim() + ')');
  return parts.join(' ') + atSuffix(d, now);
}

// Pre-v2 fields still sitting on a record (they are inert after migration, but an old
// export may carry real data) — kept readable in the bedside chips and on paper.
export function legacyLineItems(l){
  const out = [];
  const c = l.cvc || {};
  if (CVC_KEYS.includes(c.type)) out.push({ hue: 'cvc', label: t('lines.cvc'), text: `${cvcLabel(c.type)}${c.vein && c.vein !== 'none' ? ' · ' + veinText(c) : ''} · ${sideLabel(c.side)}` });
  const pv = l.piv || {};
  const pivNote = String(pv.note || '').trim();
  if (PIV_VEINS.includes(pv.vein) || pivNote){
    const vein = PIV_VEINS.includes(pv.vein) ? veinText(pv) + ' · ' + sideLabel(pv.side) : '';
    out.push({ hue: 'piv', label: t('lines.piv'), text: [vein, pivNote].filter(Boolean).join(' · ') || t('bed.none') });
  }
  if (l.art && l.art.site && l.art.site !== 'none') out.push({ hue: 'art', label: t('lines.art'), text: artLabel(l.art.site) + ' · ' + sideLabel(l.art.side) });
  if (l.drain && l.drain.site && l.drain.site !== 'none') out.push({ hue: 'drain', label: t('lines.drain'), text: drainLabel(l.drain.site) + (String(l.drain.note || '').trim() ? ' · ' + l.drain.note : '') });
  TUBE_KEYS.forEach(k => { const x = l.tubes && l.tubes[k]; if (x && x.on) out.push({ hue: 'tube', label: tubeLabel(k), text: [x.size, x.date].filter(Boolean).join(' · ') || t('bed.none') }); });
  return out;
}

export function linesText(p, now = Date.now()){
  const l = (p.lines && typeof p.lines === 'object') ? p.lines : {};
  const out = (Array.isArray(l.devices) ? l.devices : []).map(d => devText(d, now));
  legacyLineItems(l).forEach(x => out.push(`${x.label}: ${x.text}`));
  if (l.note && String(l.note).trim()) out.push(String(l.note));
  return out.join(' | ');
}

export function assessText(p){
  const a = p.assess || {};
  return ASSESS_KEYS.map(k => {
    const x = a[k];
    if (!x || !x.on) return '';
    const sp = assessStruct(k, x);
    const note = String(x.note || '').trim();
    const parts = [];
    if (sp) parts.push(sp);
    if (note) parts.push(`(${note})`);
    const d = parts.join(' ');
    return d ? `${t('c.' + k)} ${d}` : t('c.' + k);
  }).filter(Boolean).join(' | ');
}

export function recoText(p){
  const r = p.reco || {};
  return RECO_KEYS.map(k => (r[k] && r[k].on) ? `${t('c.' + k)}${r[k].note ? ' (' + r[k].note + ')' : ''}` : '').filter(Boolean).join(' | ');
}

// Percentage of required fields that are filled.
export const pct = p => Math.round(REQ.filter(k => String(p[k]).trim() !== '').length / REQ.length * 100);

// A record is locked once both the hander-over and the receiver have signed.
export const locked = p => Boolean(p.sig && p.sig.out && p.sig.in);

// Mark a field when it differs from the previous shift's value.
export const dc = (p, k) => (p.prev && String(p.prev[k] ?? '') !== String(p[k] ?? '') ? ' d' : '');

// Pre-signature validation. Returns translation keys: blocking (`c`) and warnings (`y`).
// The UI maps these via t().
export function check(p, now = Date.now()){
  const c = [], y = [];
  if (!String(p.allergy || '').trim()) c.push('msg.allergy');
  if (!p.code) c.push('msg.code');
  if (VITALS.some(k => p[k] === '' || p[k] == null)) c.push('msg.vitals');
  if (!String(p.tasks || '').trim()) y.push('msg.tasks');
  if (!String(p.call || '').trim()) y.push('msg.call');
  if (p.vts && now - p.vts > 4 * H) y.push('msg.staleVitals');
  if (!p.vts && p.hr !== '') y.push('msg.noVitalsTime');
  if (news(p) >= NEWS_ALERT) y.push('msg.highNews');
  return { c, y };
}

// Keep the audit log bounded.
export const trimLog = (log, max = 80) => log.slice(0, max);
