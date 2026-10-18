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
export const MED_CATS = ['vaso', 'sedation', 'alert', 'other'];       // medication groups
export const ASSESS_KEYS = ['pain', 'resp', 'fluid', 'wound', 'neuro', 'nutr'];
export const RECO_KEYS = ['pend', 'wait', 'edu'];
export const TUBE_KEYS = ['ett', 'trach', 'peg', 'ngt'];
export const CVC_KEYS = ['cvc', 'temp', 'midline'];
export const CVC_VEINS = ['jugular', 'subclavian', 'femoral', 'picc', 'other'];
export const PIV_VEINS = ['antecubital', 'basilic', 'cephalic', 'forearm', 'hand', 'other'];
export const ART_SITES = ['radial', 'femoral', 'dp'];
export const DRAIN_SITES = ['abd', 'head', 'other'];

// Fresh structured-section defaults.
export const emptyLines = () => ({
  cvc: { type: 'none', vein: 'none', veinOther: '', side: 'rt' },
  piv: { vein: 'none', veinOther: '', side: 'rt', note: '' },
  art: { site: 'none', side: 'rt' },
  drain: { site: 'none', note: '' },
  tubes: Object.fromEntries(TUBE_KEYS.map(k => [k, { on: 0, size: '', date: '' }])),
  note: ''
});
export const emptyAssess = () => Object.fromEntries(ASSESS_KEYS.map(k => [k, { on: 0, note: '' }]));
export const emptyReco = () => Object.fromEntries(RECO_KEYS.map(k => [k, { on: 0, note: '' }]));

// Empty patient template. `mk()` clones this so every record has the full shape.
export const blank = {
  bed: '', nurse: '', name: '', age: '', mrn: '', dx: '', day: '', code: '', iso: 'لا يوجد', allergy: '',
  falls: 0, press: 0,
  hist: '',
  meds: [],                 // [{ cat, label, items: [name, ...] }]
  lines: emptyLines(),      // structured lines / drains / tubes
  hr: '', bp: '', rr: '', spo2: '', temp: '',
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
function mergeLines(src){
  const out = emptyLines();
  if (typeof src === 'string'){ out.note = src; return out; }
  if (!src || typeof src !== 'object') return out;
  // Central venous access — accepts the older string form ('cvc' / 'none' / ...).
  const c = src.cvc;
  if (typeof c === 'string'){
    out.cvc = { type: CVC_KEYS.includes(c) ? c : 'none', vein: 'none', veinOther: '', side: 'rt' };
  } else if (c && typeof c === 'object'){
    out.cvc = {
      type: CVC_KEYS.includes(c.type) ? c.type : 'none',
      vein: CVC_VEINS.includes(c.vein) ? c.vein : 'none',
      veinOther: c.veinOther != null ? String(c.veinOther) : '',
      side: c.side === 'lt' ? 'lt' : 'rt'
    };
  }
  // Peripheral venous access — the older free-text site becomes a note.
  const pv = src.piv;
  if (typeof pv === 'string'){
    out.piv = { vein: 'none', veinOther: '', side: 'rt', note: pv };
  } else if (pv && typeof pv === 'object'){
    out.piv = {
      vein: PIV_VEINS.includes(pv.vein) ? pv.vein : 'none',
      veinOther: pv.veinOther != null ? String(pv.veinOther) : '',
      side: pv.side === 'lt' ? 'lt' : 'rt',
      note: pv.note != null ? String(pv.note) : ''
    };
  }
  const art = src.art || {};
  out.art = { site: art.site || 'none', side: art.side === 'lt' ? 'lt' : 'rt' };
  const dr = src.drain || {};
  out.drain = { site: dr.site || 'none', note: dr.note != null ? String(dr.note) : '' };
  TUBE_KEYS.forEach(k => {
    const x = (src.tubes && src.tubes[k]) || {};
    out.tubes[k] = { on: x.on ? 1 : 0, size: x.size != null ? String(x.size) : '', date: x.date != null ? String(x.date) : '' };
  });
  out.note = src.note != null ? String(src.note) : '';
  return out;
}

function mergeFlags(def, src, legacy){
  Object.keys(def).forEach(k => {
    const s = (src && src[k]) || {};
    def[k] = { on: s.on ? 1 : (legacy && legacy[k] ? 1 : 0), note: s.note != null ? String(s.note) : '' };
  });
  return def;
}

// Normalize any record (old or new shape) into the current structured model.
export function migratePatient(p){
  const out = Object.assign(mk({}), p || {});
  // Medications: legacy free text becomes an "Others" group.
  if (typeof out.meds === 'string'){ const s = out.meds.trim(); out.meds = s ? [{ cat: 'other', label: '', items: [s] }] : []; }
  if (!Array.isArray(out.meds)) out.meds = [];
  out.meds = out.meds.map(g => ({ cat: (g && g.cat) || '', label: (g && g.label) || '', items: (Array.isArray(g && g.items) ? g.items : []).map(String) }));
  // Lines / drains / tubes.
  out.lines = mergeLines(out.lines);
  // Assessment / recommendation: keep legacy boolean flags.
  const legacyAssess = {}, legacyReco = {};
  ASSESS_KEYS.forEach(k => { if (out[k] !== undefined){ legacyAssess[k] = out[k]; delete out[k]; } });
  RECO_KEYS.forEach(k => { if (out[k] !== undefined){ legacyReco[k] = out[k]; delete out[k]; } });
  out.assess = mergeFlags(emptyAssess(), out.assess, legacyAssess);
  out.reco = mergeFlags(emptyReco(), out.reco, legacyReco);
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
    const items = (g.items || []).map(x => String(x).trim()).filter(Boolean);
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

export function linesText(p){
  const l = (p.lines && typeof p.lines === 'object') ? p.lines : {};
  const out = [];
  const c = l.cvc || {};
  if (CVC_KEYS.includes(c.type)) out.push(`${t('lines.cvc')}: ${cvcLabel(c.type)}${c.vein !== 'none' ? ' · ' + veinText(c) : ''} ${sideLabel(c.side)}`);
  const pv = l.piv || {};
  if (PIV_VEINS.includes(pv.vein)) out.push(`${t('lines.piv')}: ${veinText(pv)} ${sideLabel(pv.side)}${pv.note ? ' (' + pv.note + ')' : ''}`);
  else if (pv.note && String(pv.note).trim()) out.push(`${t('lines.piv')}: ${pv.note}`);
  if (l.art && l.art.site && l.art.site !== 'none') out.push(`${t('lines.art')}: ${artLabel(l.art.site)} ${sideLabel(l.art.side)}`);
  if (l.drain && l.drain.site && l.drain.site !== 'none') out.push(`${t('lines.drain')}: ${drainLabel(l.drain.site)}${l.drain.note ? ' (' + l.drain.note + ')' : ''}`);
  TUBE_KEYS.forEach(k => {
    const x = l.tubes && l.tubes[k];
    if (x && x.on) out.push(`${tubeLabel(k)}${x.size ? ' ' + x.size : ''}${x.date ? ' @' + x.date : ''}`);
  });
  if (l.note && String(l.note).trim()) out.push(String(l.note));
  return out.join(' | ');
}

export function assessText(p){
  const a = p.assess || {};
  return ASSESS_KEYS.map(k => (a[k] && a[k].on) ? `${t('c.' + k)}${a[k].note ? ' (' + a[k].note + ')' : ''}` : '').filter(Boolean).join(' | ');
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
