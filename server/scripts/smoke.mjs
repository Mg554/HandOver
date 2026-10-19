// End-to-end HTTP smoke test. Usage: BASE=http://localhost:3111 PASSWORD=... PATIENT_ID=... node scripts/smoke.mjs
const BASE = process.env.BASE ?? "http://localhost:3000";
const PW = process.env.PASSWORD;
if (!PW) throw new Error("set PASSWORD (the demo password used by the seed)");
const host = new URL(BASE).host;
let failed = 0;
const ok = (cond, msg) => { console.log(cond ? "PASS" : "FAIL", msg); if (!cond) failed++; };

async function call(method, path, { cookie, body, origin = BASE } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, setCookie: res.headers.get("set-cookie") };
}
const login = async (u) => {
  const r = await call("POST", "/api/auth/login", { body: { username: u, password: PW } });
  return { ...r, cookie: r.setCookie?.split(";")[0] };
};

// The client's data model, exactly (src/core.js): meds are {cat,label,items[]},
// lines is one structured object, assess/reco are {key:{on,note}} maps, and the
// flags are 0/1 (accepted here as booleans too).
const emptyLines = () => ({
  cvc: { type: "none", vein: "none", veinOther: "", side: "rt" },
  piv: { vein: "none", veinOther: "", side: "rt", note: "" },
  art: { site: "none", side: "rt" },
  drain: { site: "none", note: "" },
  tubes: { ett: { on: 0, size: "", date: "" }, trach: { on: 0, size: "", date: "" }, peg: { on: 0, size: "", date: "" }, ngt: { on: 0, size: "", date: "" } },
  note: "",
});
const report = {
  dx: "pneumonia", day: 3, code: "Full Code", iso: "لا يوجد", allergy: "NONE",
  falls: false, press: false, hist: "DM2",
  meds: [{ cat: "sedation", label: "", items: ["fentanyl 50 mcg/h"] }],
  lines: { ...emptyLines(), cvc: { type: "cvc", vein: "jugular", veinOther: "", side: "rt" } },
  hr: 112, bp: 96, rr: 24, spo2: 92, temp: 38.6, vts: Date.now(),
  assess: { pain: { on: 1, note: "4/10" }, resp: { on: 0, note: "" }, fluid: { on: 0, note: "" }, wound: { on: 0, note: "" }, neuro: { on: 0, note: "" }, nutr: { on: 0, note: "" } },
  labs: "WBC 18", tasks: "08:00 abx", call: "SpO2<90",
  reco: { pend: { on: 1, note: "CXR" }, wait: { on: 0, note: "" }, edu: { on: 0, note: "" } },
  note: "",
};

ok((await call("GET", "/api/me")).status === 401, "unauthenticated request is refused (401)");
const bad = await call("POST", "/api/auth/login", { body: { username: "sara", password: "wrong-password" } });
ok(bad.status === 401 && !bad.setCookie, "wrong password: 401, no cookie");
ok((await call("POST", "/api/auth/login", { body: { username: "sara", password: PW }, origin: "http://evil.example" })).status === 403, "cross-origin login is refused (CSRF)");
ok((await call("POST", "/api/auth/login", { body: { username: "sara", password: PW }, origin: null })).status === 403, "request without Origin is refused");

const sara = await login("sara");
ok(sara.status === 200 && /HttpOnly/i.test(sara.setCookie) && /SameSite=strict/i.test(sara.setCookie), "login sets an HttpOnly SameSite=Strict cookie");
const ahmad = await login("ahmad");
const admin = await login("admin");
const layla = await login("layla");

const list = await call("GET", "/api/reports?date=2026-12-01", { cookie: sara.cookie });
ok(list.status === 200, "nurse can list own reports");
ok((await call("GET", "/api/reports?date=2026-12-01", { cookie: admin.cookie })).status === 403, "admin cannot read clinical reports");
ok((await call("GET", "/api/reports?date=bad", { cookie: sara.cookie })).status === 422, "invalid query is rejected (422)");

// patients are created by the seed; read the id from env
const patientId = process.env.PATIENT_ID;
if (!patientId) throw new Error("set PATIENT_ID");
const created = await call("POST", "/api/reports", { cookie: sara.cookie, body: { patientId, shift: "DAY", shiftDate: "2026-12-01", content: report } });
ok(created.status === 201, `create report (${created.status})`);
const id = created.data.id;
const partial = await call("POST", "/api/reports", { cookie: sara.cookie, body: { patientId, shift: "DAY", shiftDate: "2026-12-04", content: { day: 1, labs: "WBC pending" } } });
ok(partial.status === 201, `partial draft saves (${partial.status})`);
ok((await call("POST", `/api/reports/${partial.data.id}/sign-out`, { cookie: sara.cookie, body: { version: 1 } })).status === 422, "incomplete draft cannot be signed out (422)");
ok((await call("POST", "/api/reports", { cookie: sara.cookie, body: { patientId, shift: "DAY", shiftDate: "2026-12-01", content: { ...report, hacked: 1 } } })).status === 422, "unknown field is rejected (mass assignment, 422)");
ok((await call("PUT", `/api/reports/${id}`, { cookie: ahmad.cookie, body: { version: 1, content: report } })).status === 403, "other nurse cannot edit (403)");
const upd = await call("PUT", `/api/reports/${id}`, { cookie: sara.cookie, body: { version: 1, content: { ...report, labs: "WBC 18" } } });
ok(upd.status === 200 && upd.data.version === 2, "owner updates draft (version 2)");
ok((await call("PUT", `/api/reports/${id}`, { cookie: sara.cookie, body: { version: 1, content: report } })).status === 409, "stale version is a conflict (409)");
const so = await call("POST", `/api/reports/${id}/sign-out`, { cookie: sara.cookie, body: { version: 2 } });
ok(so.status === 200 && so.data.warnings.some((w) => w.code === "NEWS_HIGH"), `sign out returns NEWS2 warning (${JSON.stringify(so.data.warnings?.map((w) => w.code))})`);
ok((await call("PUT", `/api/reports/${id}`, { cookie: sara.cookie, body: { version: 3, content: report } })).status === 409, "signed report is frozen");
ok((await call("POST", `/api/reports/${id}/sign-in`, { cookie: sara.cookie })).status === 409, "same nurse cannot sign in (409)");
ok((await call("POST", `/api/reports/${id}/sign-in`, { cookie: ahmad.cookie })).status === 200, "receiving nurse signs in, report locked");
ok((await call("POST", `/api/reports/${id}/addendum`, { cookie: ahmad.cookie, body: { text: "family informed" } })).status === 201, "addendum accepted after lock");
const view = await call("GET", `/api/reports/${id}`, { cookie: layla.cookie });
ok(view.status === 200 && view.data.status === "LOCKED" && view.data.addenda.length === 1 && view.data.news2.total >= 5, "supervisor reads locked report with NEWS2 and addendum");

// A second report for the same patient must see the first as `prev` for diffing.
const second = await call("POST", "/api/reports", { cookie: sara.cookie, body: { patientId, shift: "DAY", shiftDate: "2026-12-02", content: { ...report, labs: "WBC 12" } } });
ok(second.status === 201, `create second report (${second.status})`);
const id2 = second.data.id;
const view2 = await call("GET", `/api/reports/${id2}`, { cookie: sara.cookie });
ok(view2.status === 200 && view2.data.prev && view2.data.prev.labs === "WBC 18", "server returns the previous LOCKED report for a diff");

// Return-for-correction: receiver only, reason required, clears the out-signature.
ok((await call("POST", `/api/reports/${id2}/sign-out`, { cookie: sara.cookie, body: { version: 1 } })).status === 200, "hand over the second report");
ok((await call("POST", `/api/reports/${id2}/return-for-correction`, { cookie: sara.cookie, body: { reason: "wrong dose" } })).status === 403, "the handing-over nurse cannot return it (403)");
ok((await call("POST", `/api/reports/${id2}/return-for-correction`, { cookie: admin.cookie, body: { reason: "wrong dose" } })).status === 403, "admin cannot return it (403)");
ok((await call("POST", `/api/reports/${id2}/return-for-correction`, { cookie: ahmad.cookie, body: { reason: "   " } })).status === 422, "blank reason is rejected (422)");
const ret = await call("POST", `/api/reports/${id2}/return-for-correction`, { cookie: ahmad.cookie, body: { reason: "wrong vasopressor dose" } });
ok(ret.status === 200 && ret.data.status === "DRAFT", "receiver returns it to DRAFT (200)");
ok((await call("POST", `/api/reports/${id2}/sign-out`, { cookie: sara.cookie, body: { version: 3 } })).status === 200, "corrected draft can be signed out again");

// Injection round-trips as inert data.
const inj = "x'); DROP TABLE report; --";
const injRes = await call("POST", "/api/reports", { cookie: sara.cookie, body: { patientId, shift: "NIGHT", shiftDate: "2026-12-03", content: { ...report, dx: inj, tasks: inj, note: inj } } });
ok(injRes.status === 201, `SQL-injection payload is stored as text (${injRes.status})`);
const injView = await call("GET", `/api/reports/${injRes.data.id}`, { cookie: sara.cookie });
ok(injView.data?.content?.dx === inj && injView.data?.content?.tasks === inj, "payload round-trips unchanged, the table still exists");

const v = await call("GET", "/api/audit/verify", { cookie: layla.cookie });
ok(v.status === 200 && v.data.ok === true, `audit chain verifies (${JSON.stringify(v.data)})`);
ok((await call("GET", "/api/audit/verify", { cookie: sara.cookie })).status === 403, "nurse cannot call audit verify");
ok((await call("POST", "/api/auth/logout", { cookie: sara.cookie })).status === 200, "logout");
ok((await call("GET", "/api/me", { cookie: sara.cookie })).status === 401, "session is dead after logout");

console.log(failed ? `\n${failed} FAILED` : "\nall smoke checks passed");
process.exit(failed ? 1 : 0);
