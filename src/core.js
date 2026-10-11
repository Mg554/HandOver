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

// Empty patient template. `mk()` clones this so every record has the full shape.
export const blank = {
  bed: '', nurse: '', name: '', age: '', mrn: '', dx: '', day: '', code: '', iso: 'لا يوجد', allergy: '',
  falls: 0, press: 0, hist: '', meds: '', lines: '', hr: '', bp: '', rr: '', spo2: '', temp: '',
  vts: 0, pain: 0, resp: 0, fluid: 0, wound: 0, neuro: 0, nutr: 0, labs: '', tasks: '', call: '',
  pend: 0, wait: 0, edu: 0, note: '', sig: {}, add: [], vhist: []
};

// Escape untrusted text before injecting it into innerHTML.
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Timestamp string used across the UI and the audit log (en-GB, 24h).
export const ts = (d = new Date()) => d.toLocaleString('en-GB', { hour12: false }).slice(0, 17);

// Deep-clone the blank template, then apply overrides.
export function mk(o){ return Object.assign(JSON.parse(JSON.stringify(blank)), o); }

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

// Percentage of required fields that are filled.
export const pct = p => Math.round(REQ.filter(k => String(p[k]).trim() !== '').length / REQ.length * 100);

// A record is locked once both the hander-over and the receiver have signed.
export const locked = p => Boolean(p.sig && p.sig.out && p.sig.in);

// Mark a field when it differs from the previous shift's value.
export const dc = (p, k) => (p.prev && String(p.prev[k] ?? '') !== String(p[k] ?? '') ? ' d' : '');

// Pre-signature validation. Returns translation keys: blocking (`c`) and warnings (`y`).
// The UI maps these through `t()`.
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
