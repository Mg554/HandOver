// dom.js — minimal DOM helpers, guarded so the modules can be imported in Node.

export const $ = s => (typeof document === 'undefined' ? null : document.querySelector(s));

export function toast(t){
  const e = $('#toast');
  if (!e) return;
  e.textContent = t;
  e.style.display = 'block';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { e.style.display = 'none'; }, 2600);
}
