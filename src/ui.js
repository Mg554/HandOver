// ui.js — rendering and interactions. Global functions here are referenced by
// inline HTML handlers (onclick/oninput/onchange), so they must stay top-level.
import { NU, esc, ts, news, nb, bd, pct, check, dc, locked, mk, VITALS, NEWS_ALERT } from './core.js';
import { S, U, save, log } from './store.js';
import { $, toast } from './dom.js';

// UI state — also mutated by inline handlers, so kept as top-level bindings.
export let tab = 'dash', sel = 0, st = 0, pf = 'all', pm = 'a4', q = '';
const edited = {};

const TABS = [['dash', '📊 اللوحة'], ['pts', '👥 المرضى'], ['rep', '📝 التقرير'], ['bed', '🛏️ عند السرير'], ['prn', '🖨️ الطباعة'], ['aud', '🔍 التدقيق']];

/* ------------------------------------------------------------------ navigation */
export function go(t, i){
  tab = t;
  if (i !== undefined){ sel = i; st = 0; }
  R();
}

export function R(){
  const usr = $('#usr');
  if (usr) usr.innerHTML = NU.map(n => `<option ${n === U ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const nav = $('#nav');
  if (nav) nav.innerHTML = TABS.map(([k, l]) =>
    `<button type="button" role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" onclick="go('${k}')">${l}</button>`).join('');
  const m = $('#m');
  if (m) m.innerHTML = V[tab]();
  window.scrollTo(0, 0);
}

/* ----------------------------------------------------------------- field widgets */
export function F(i, k, l, o = {}){
  const p = S.pts[i], dis = locked(p) ? 'disabled' : '', id = `f_${k}_${i}`;
  const req = o.req ? 'req' : '';
  const reqAttr = o.req ? ' required aria-required="true"' : '';
  let inp;
  if (o.sel){
    inp = `<select id="${id}" ${dis}${reqAttr} class="${dc(p, k).trim()}" onchange="E(${i},'${k}',this.value)">${o.sel.map(x => `<option ${x === p[k] ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
  } else if (o.ta){
    inp = `<textarea id="${id}" ${dis}${reqAttr} class="${dc(p, k).trim()}" oninput="E(${i},'${k}',this.value)">${esc(p[k])}</textarea>`;
  } else {
    inp = `<input id="${id}" ${dis}${reqAttr} type="${o.t || 'text'}"${o.t === 'number' ? ' inputmode="decimal"' : ''} value="${esc(p[k])}" oninput="E(${i},'${k}',this.value)">`;
  }
  return `<div class="${req}"><label for="${id}">${esc(l)}</label>${inp}</div>`;
}

export function C(i, k, l){
  const p = S.pts[i], id = `c_${k}_${i}`;
  return `<label class="ck" for="${id}"><input id="${id}" type="checkbox" ${p[k] ? 'checked' : ''} ${locked(p) ? 'disabled' : ''} onchange="E(${i},'${k}',this.checked ? 1 : 0)">${esc(l)}</label>`;
}

/* --------------------------------------------------------------------- editing */
export function E(i, k, v){
  const p = S.pts[i];
  if (locked(p)) return;
  p[k] = v;
  if (VITALS.includes(k)){
    p.vts = Date.now();
    pushSnap(p);
    const e = $('#nw');
    if (e) e.innerHTML = nb(p);
  }
  if (!edited[p.bed]){ edited[p.bed] = 1; log('تعديل تقرير', p); }
  else save();
}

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
  return `<div class="trend" role="img" aria-label="اتجاه NEWS2 لآخر القراءات">${chips}<small>NEWS2 آخر القراءات</small></div>`;
}

/* ------------------------------------------------------------- verify / signing */
export function chk(i){
  const { c, y } = check(S.pts[i]);
  const box = $('#chk');
  if (!box) return c.length;
  box.innerHTML =
    (c.length ? `<div class="warn" role="alert"><b>🛑 يمنع التوقيع:</b><br>${c.map(x => '• ' + esc(x)).join('<br>')}</div>` : '') +
    (y.length ? `<div class="warn y" role="alert"><b>⚠️ تنبيهات:</b><br>${y.map(x => '• ' + esc(x)).join('<br>')}</div>` : '') +
    (!c.length && !y.length ? `<div class="warn y" style="border-color:var(--ok)" role="status">✅ التقرير جاهز للتوقيع</div>` : '');
  return c.length;
}

export function cp(i){
  const p = S.pts[i];
  if (!p.prev || locked(p)) return;
  Object.keys(p.prev).forEach(k => {
    if (!['bed', 'nurse', 'sig', 'add', 'prev', 'vhist'].includes(k)) p[k] = p.prev[k];
  });
  log('نسخ من الوردية السابقة', p);
  toast('تم النسخ — عدّل ما تغيّر فقط');
  R();
}

export function sign(i, w){
  const p = S.pts[i];
  if (w === 'out'){
    if (chk(i)){ toast('أكمل الحقول الإلزامية أولاً'); return; }
    p.sig.out = { n: U, t: ts() };
    log('توقيع المُسلِّم', p);
  } else {
    if (!p.sig.out) return toast('يجب توقيع المُسلِّم أولاً');
    if (p.sig.out.n === U) return toast('المُستلم يجب أن يكون ممرضاً آخر — بدّل المستخدم من الأعلى');
    p.sig.in = { n: U, t: ts() };
    log('توقيع المُستلم', p);
  }
  save();
  R();
}

export function addm(i){
  const t = $('#ad').value.trim();
  if (!t) return;
  S.pts[i].add.push({ n: U, t: ts(), x: t });
  log('ملحق (Addendum)', S.pts[i]);
  R();
}

/* ------------------------------------------------------- patients list / backup */
function ptsList(){
  const ql = q.trim().toLowerCase();
  const rows = S.pts.map((p, i) => ({ p, i }))
    .filter(({ p }) => !ql || [p.bed, p.name, p.mrn].some(v => String(v || '').toLowerCase().includes(ql)));
  if (!rows.length) return '<p style="color:var(--m)">لا نتائج مطابقة.</p>';
  return rows.map(({ p, i }) => `<div class="row" style="margin:8px 0">
    <span class="pl" role="button" tabindex="0" onclick="go('rep',${i})" onkeydown="if(event.key==='Enter'){go('rep',${i})}"><b>${esc(p.bed)}</b> ${esc(p.name) || '—'} ${bd(p)}</span>
    <select style="width:130px" aria-label="ممرض ${esc(p.bed)}" onchange="S.pts[${i}].nurse=this.value;log('إعادة توزيع',S.pts[${i}]);save()">${NU.map(n => `<option ${n === p.nurse ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>`).join('');
}

export function flt(v){ q = v; const el = $('#plist'); if (el) el.innerHTML = ptsList(); }

export function exp(){
  try {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'handover-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
    log('تصدير نسخة احتياطية');
    toast('تم تصدير النسخة');
  } catch (e){ toast('تعذر التصدير'); }
}

export function impf(input){
  const f = input.files && input.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      if (!data || !Array.isArray(data.pts)) throw new Error('bad backup');
      S.pts = data.pts;
      S.log = Array.isArray(data.log) ? data.log : [];
      save();
      log('استيراد نسخة احتياطية');
      toast('تم الاستيراد');
      R();
    } catch (e){ toast('ملف غير صالح'); }
  };
  r.readAsText(f);
}

/* ------------------------------------------------------------------------ tabs */
export const V = {
  dash(){
    const P = S.pts;
    const sg = P.filter(locked).length;
    const av = P.length ? Math.round(P.reduce((a, p) => a + pct(p), 0) / P.length) : 0;
    const hi = P.filter(p => news(p) >= NEWS_ALERT).length;
    const crit = P.filter(p => check(p).c.length).length;
    return `<div class="grid">
      <div class="card stat"><b>${av}%</b>اكتمال التقارير</div>
      <div class="card stat"><b>${sg}/${P.length}</b>تسليم موقّع</div>
      <div class="card stat"><b>${hi}</b>NEWS2 مرتفع</div>
      <div class="card stat"><b>${crit}</b>حقول حرجة ناقصة</div></div>
    <div class="card"><h3>حالة كل مريض</h3>${P.map((p, i) => {
      const state = locked(p) ? '✅ موقّع' : p.sig.out ? '⏳ بانتظار المُستلم' : '✏️ مسودة';
      return `<div class="pl" role="button" tabindex="0" onclick="go('rep',${i})" onkeydown="if(event.key==='Enter'){go('rep',${i})}" style="margin:9px 0">
        <div class="row"><span><b>${esc(p.bed)}</b> ${esc(p.name) || '— جديد —'} <small>(${esc(p.nurse)})</small></span><span>${bd(p)} ${state}</span></div>
        <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(p)}" aria-label="اكتمال ${esc(p.bed)}"><i style="width:${pct(p)}%"></i></div></div>`;
    }).join('')}</div>
    <div class="card" style="font-size:13px;color:var(--m)">نموذج تجريبي ببيانات وهمية — يعمل داخل المتصفح فقط (حفظ محلي). لا تُدخل بيانات مرضى حقيقية.</div>`;
  },

  pts(){
    return `<div class="card"><h3>توزيع المرضى على الممرضين</h3>
      <div class="row" style="margin-bottom:6px">
        <input id="filter" type="search" aria-label="بحث عن مريض" placeholder="ابحث بالسرير/الاسم/MRN..." value="${esc(q)}" oninput="flt(this.value)" style="max-width:260px">
        <span><button type="button" class="b g" onclick="exp()">⬇️ تصدير نسخة</button>
        <button type="button" class="b g" onclick="$('#impf').click()">⬆️ استيراد</button>
        <input id="impf" type="file" accept="application/json" hidden onchange="impf(this)"></span>
      </div>
      <div id="plist">${ptsList()}</div>
      <button type="button" class="b" onclick="S.pts.push(mk({bed:'ICU-0'+(S.pts.length+1),nurse:U}));save();R()">+ مريض جديد</button>
      <button type="button" class="b rd" onclick="if(confirm('إعادة البيانات التجريبية؟')){localStorage.removeItem('hv1');location.reload()}">إعادة ضبط</button></div>`;
  },

  rep(){
    const i = sel, p = S.pts[i];
    if (!p) return '';
    const L = locked(p);
    return `<div class="row">
      <select style="width:auto" aria-label="اختيار المريض" onchange="sel=+this.value;R()">${S.pts.map((row, j) => `<option value="${j}" ${j === i ? 'selected' : ''}>${esc(row.bed)} — ${esc(row.name) || 'جديد'}</option>`).join('')}</select>
      <span>${bd(p)}</span><span id="nw">${nb(p)}</span></div>
    <div style="margin:8px 0">${p.prev && !L ? `<button type="button" class="b g" onclick="cp(${i})">📋 نسخ من الوردية السابقة</button>` : ''}${p.prev ? '<small>🟧 الحقول الملوّنة = تغيّرت عن الوردية السابقة</small>' : ''}</div>
    <div class="card S"><h3>S — الوضع</h3><div class="grid">${F(i, 'name', 'الاسم', { req: 1 })}${F(i, 'age', 'العمر', { t: 'number', req: 1 })}${F(i, 'mrn', 'رقم الملف MRN', { req: 1 })}${F(i, 'bed', 'السرير')}${F(i, 'day', 'يوم الإقامة', { t: 'number' })}${F(i, 'code', 'حالة الإنعاش', { req: 1, sel: ['', 'Full Code', 'DNR', 'DNI'] })}${F(i, 'iso', 'العزل', { sel: ['لا يوجد', 'عزل تماسي', 'عزل رذاذي', 'عزل هوائي'] })}${F(i, 'allergy', 'حساسية دوائية', { req: 1 })}</div><div style="margin-top:6px">${F(i, 'dx', 'التشخيص الرئيسي', { req: 1 })}</div>${C(i, 'falls', 'خطر السقوط')}${C(i, 'press', 'خطر قرحات الضغط')}</div>
    <div class="card B"><h3>B — الخلفية</h3>${F(i, 'hist', 'التاريخ المرضي/الإجراءات', { ta: 1 })}${F(i, 'meds', 'أدوية حرجة', { ta: 1 })}${F(i, 'lines', 'خطوط/قساطر/أنابيب (النوع، المكان، التاريخ)', { ta: 1 })}</div>
    <div class="card A"><h3>A — التقييم</h3><div class="grid">${F(i, 'hr', 'النبض', { t: 'number', req: 1 })}${F(i, 'bp', 'الضغط الانقباضي', { t: 'number', req: 1 })}${F(i, 'rr', 'التنفس', { t: 'number', req: 1 })}${F(i, 'spo2', 'SpO₂ %', { t: 'number', req: 1 })}${F(i, 'temp', 'الحرارة', { t: 'number', req: 1 })}</div><small>آخر تحديث للعلامات: ${p.vts ? new Date(p.vts).toLocaleTimeString('en-GB').slice(0, 5) : 'غير مسجل'}</small>${trend(p)}<div style="margin:6px 0">${C(i, 'pain', 'ألم')}${C(i, 'resp', 'أوكسجين/تنفس')}${C(i, 'fluid', 'سوائل')}${C(i, 'wound', 'جرح/ضمادة')}${C(i, 'neuro', 'عصبية')}${C(i, 'nutr', 'تغذية')}</div>${F(i, 'labs', 'مخبرية/أشعة غير طبيعية', { ta: 1 })}</div>
    <div class="card R"><h3>R — التوصية</h3>${F(i, 'tasks', 'مهام الوردية القادمة (سطر لكل مهمة مع الوقت)', { ta: 1, req: 1 })}${F(i, 'call', 'متى أتصل بالطبيب', { ta: 1, req: 1 })}${C(i, 'pend', 'مهام معلقة')}${C(i, 'wait', 'بانتظار قرار الطبيب')}${C(i, 'edu', 'تثقيف المريض/الأهل')}${F(i, 'note', 'ملاحظة حرة قصيرة')}</div>
    <div class="card"><h3>✍️ التحقق والتوقيع المزدوج</h3><div id="chk" aria-live="polite"></div>${L ? '' : `<button type="button" class="b g" onclick="chk(${i})">🔎 تحقق قبل التوقيع</button>`}
    <p>المُسلِّم: ${p.sig.out ? `✅ <b>${esc(p.sig.out.n)}</b> — ${esc(p.sig.out.t)}` : `<button type="button" class="b" onclick="sign(${i},'out')">توقيع المُسلِّم (${esc(U)})</button>`}</p>
    <p>المُستلم: ${p.sig.in ? `✅ <b>${esc(p.sig.in.n)}</b> — ${esc(p.sig.in.t)}` : `<button type="button" class="b ok" onclick="sign(${i},'in')">توقيع المُستلم (${esc(U)})</button>`}</p>
    ${L ? '<div class="warn y">🔒 التقرير مقفل. التعديل بإضافة ملحق فقط.</div>' : ''}${(p.add || []).map(a => `<div class="warn y">📎 <b>${esc(a.n)}</b> ${esc(a.t)}: ${esc(a.x)}</div>`).join('')}
    ${L ? `<label for="ad">ملحق جديد</label><textarea id="ad" placeholder="نص الملحق (Addendum)"></textarea><button type="button" class="b" onclick="addm(${i})">إضافة ملحق</button>` : ''}</div>`;
  },

  bed(){
    const p = S.pts[sel], i = sel;
    if (!p) return '';
    const T = [
      ['S', 'الوضع', `<b>${esc(p.name)}</b>، ${esc(p.age)} سنة — ${esc(p.bed)}<br>${esc(p.dx)}<br>إنعاش: <b>${esc(p.code) || '—'}</b> | عزل: ${esc(p.iso)}<br>حساسية: <b style="color:var(--r)">${esc(p.allergy) || '—'}</b><br>${bd(p)}`],
      ['B', 'الخلفية', `${esc(p.hist)}<br>أدوية: ${esc(p.meds)}<br>خطوط: ${esc(p.lines)}`],
      ['A', 'التقييم', `${nb(p)}<br>نبض ${esc(p.hr)} | ضغط ${esc(p.bp)} | تنفس ${esc(p.rr)} | SpO₂ ${esc(p.spo2)} | حرارة ${esc(p.temp)}<br>${esc(p.labs)}`],
      ['R', 'التوصية', `${esc(p.tasks).replace(/\n/g, '<br>')}<br><b>اتصل بالطبيب:</b> ${esc(p.call)}`]
    ];
    const [k, t, h] = T[st];
    return `<div class="row noprint"><select style="width:auto" aria-label="اختيار المريض" onchange="sel=+this.value;st=0;R()">${S.pts.map((row, j) => `<option value="${j}" ${j === i ? 'selected' : ''}>${esc(row.bed)}</option>`).join('')}</select><b>الخطوة ${st + 1}/4</b></div><div class="big"><div class="card ${k}"><h3 style="font-size:24px">${k} — ${t}</h3>${h}</div></div><div class="row"><button type="button" class="b g" ${st ? '' : 'disabled'} onclick="st--;R()">▶ السابق</button><button type="button" class="b" ${st < 3 ? '' : 'disabled'} onclick="st++;R()">التالي ◀</button></div><small>اسأل المريض في كل خطوة: "هل هذا صحيح؟ هل تريد إضافة شيء؟"</small>`;
  },

  prn(){
    const P = S.pts.filter(p => pf === 'all' || p.nurse === pf);
    const printBadges = html => html.replace(/class="bg/g, 'style="border:1px solid #000;color:#000;background:#fff" class="bg');
    const a4 = `<h3 style="text-align:center">ملخص الجناح — Ward Summary</h3><p style="font-size:12px">الجناح: ICU | التاريخ: ${ts()} | الممرض: ${pf === 'all' ? 'الكل' : esc(pf)}</p><table><thead><tr><th>السرير</th><th>الاسم/العمر</th><th>التشخيص</th><th>الشارات</th><th>أهم مهمة قادمة</th><th>NEWS2</th></tr></thead><tbody>${P.map(p => `<tr><td><b>${esc(p.bed)}</b></td><td>${esc(p.name)} / ${esc(p.age)}</td><td>${esc(p.dx)}</td><td>${printBadges(bd(p))}</td><td>${esc(p.tasks.split('\n')[0])}</td><td>${news(p)}</td></tr>`).join('')}</tbody></table><p style="font-size:11px">المُسلِّم: ........... المُستلم: ...........</p>`;
    const a5 = P.map(p => `<div class="a5"><h4><span>${esc(p.bed)} — ${esc(p.name)} (${esc(p.age)})</span><span class="qr" aria-hidden="true"></span></h4><div>${printBadges(bd(p))} | MRN ${esc(p.mrn)}</div><div><b>S:</b> ${esc(p.dx)} — يوم ${esc(p.day)} — ${esc(p.code)} — عزل: ${esc(p.iso)} — حساسية: <b>${esc(p.allergy)}</b></div><div><b>B:</b> ${esc(p.meds)} | ${esc(p.lines)}</div><div><b>A:</b> HR ${esc(p.hr)} BP ${esc(p.bp)} RR ${esc(p.rr)} SpO₂ ${esc(p.spo2)} T ${esc(p.temp)} (NEWS2 ${news(p)})</div><div><b>R:</b> ${esc(p.tasks).replace(/\n/g, ' ⟵ ')} | <b>اتصل:</b> ${esc(p.call)}</div><div class="bx">ملاحظات يدوية:</div><small>طُبعت: ${ts()} — صالحة حتى نهاية الوردية</small></div>`).join('');
    return `<div class="card noprint"><div class="row"><span>الممرض: <select style="width:auto" aria-label="تصفية حسب الممرض" onchange="pf=this.value;R()"><option value="all">الكل</option>${NU.map(n => `<option ${n === pf ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></span><span><button type="button" class="b ${pm === 'a4' ? '' : 'g'}" onclick="pm='a4';R()">A4 ملخص</button><button type="button" class="b ${pm === 'a5' ? '' : 'g'}" onclick="pm='a5';R()">A5 بطاقات</button><button type="button" class="b ok" onclick="pr()">🖨️ طباعة</button></span></div></div><div class="paper">${pm === 'a4' ? a4 : a5}</div>`;
  },

  aud(){
    return `<div class="card"><h3>سجل التدقيق (من فتح/عدّل/وقّع/طبع)</h3><table><thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th></tr></thead><tbody>${S.log.map(l => `<tr><td>${esc(l.t)}</td><td>${esc(l.u)}</td><td>${esc(l.a)}</td></tr>`).join('') || '<tr><td colspan="3">لا سجلات بعد</td></tr>'}</tbody></table></div>`;
  }
};

export function pr(){
  log('طباعة ' + (pm === 'a4' ? 'A4' : 'A5'));
  let s = document.getElementById('pg');
  if (!s){ s = document.createElement('style'); s.id = 'pg'; document.head.appendChild(s); }
  s.textContent = '@page{size:' + (pm === 'a4' ? 'A4' : 'A5') + ';margin:10mm}';
  window.print();
}
