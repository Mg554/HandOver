// store.js — application state, localStorage persistence and the audit log.
import { NU, mk, ts, trimLog } from './core.js';
import { t } from './i18n.js';
import { $ } from './dom.js';

export const STORE_KEY = 'hv1';
export const USER_KEY = 'hv.user';

// localStorage is unavailable in Node (tests) and in private/blocked browsers.
function readLS(k){
  try { return typeof localStorage === 'undefined' ? null : localStorage.getItem(k); }
  catch (e){ return null; }
}
function writeLS(k, v){
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(k, v); }
  catch (e){ /* storage full or blocked — ignore */ }
}

// Fill in any fields missing from an older/partial record, without clobbering data.
export function normalize(p){
  const out = Object.assign(mk({}), p || {});
  out.sig = (out.sig && typeof out.sig === 'object') ? out.sig : {};
  out.add = Array.isArray(out.add) ? out.add : [];
  out.vhist = Array.isArray(out.vhist) ? out.vhist : [];
  return out;
}

function load(){
  let data = null;
  try { const raw = readLS(STORE_KEY); if (raw) data = JSON.parse(raw); } catch (e){ data = null; }
  // Zero-data start: an empty patient list is valid, we never seed demo patients.
  if (!data || typeof data !== 'object') data = { pts: [], log: [] };
  if (!Array.isArray(data.pts)) data.pts = [];
  data.log = Array.isArray(data.log) ? data.log : [];
  data.pts = data.pts.map(normalize);
  return data;
}

export let S = load();
export let U = readLS(USER_KEY) || NU[0];

export function save(){
  writeLS(STORE_KEY, JSON.stringify(S));
  const e = $('#sv');
  if (e) e.textContent = t('status.saved') + ' ' + new Date().toLocaleTimeString('en-GB');
}

// Log keys (not sentences) so the audit trail follows the current language.
export function log(k, p){
  S.log.unshift({ t: ts(), u: U, k, bed: p ? p.bed : '' });
  S.log = trimLog(S.log);
  save();
}

// Switch the active user and remember the choice across reloads.
export function setUser(u){
  U = u;
  writeLS(USER_KEY, u);
  log('log.switchUser');
}
