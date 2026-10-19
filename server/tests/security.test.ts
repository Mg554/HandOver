// Security tests: HTTP status + behaviour of the route handlers against the
// DEDICATED test database (TEST_DATABASE_URL). Only `public` in that database
// is ever dropped/recreated — never any other database or schema.
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://handover:handover@localhost:5433/handover_test";
process.env.BCRYPT_COST = "4";

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { closePool, getPool, withTx } from "@/services/db";
import { createUser, login as loginSvc } from "@/services/auth";
import { sha256 } from "@/lib/canonical";
import { COOKIE } from "@/lib/http";
import { emptyLines } from "@/lib/schemas";

import { POST as loginRoute } from "@/app/api/auth/login/route";
import { GET as listReportsRoute, POST as createReportRoute } from "@/app/api/reports/route";
import { GET as getReportRoute, PUT as updateReportRoute } from "@/app/api/reports/[id]/route";
import { POST as signOutRoute } from "@/app/api/reports/[id]/sign-out/route";
import { POST as signInRoute } from "@/app/api/reports/[id]/sign-in/route";
import { POST as returnRoute } from "@/app/api/reports/[id]/return-for-correction/route";
import { GET as auditVerifyRoute } from "@/app/api/audit/verify/route";

const HOST = "localhost";
const PW = "correct horse battery";

type Params = Record<string, string>;
const invoke = (handler: any, req: NextRequest, params: Record<string, string> = {}) =>
  handler(req, { params: Promise.resolve(params) });

function mkReq(method: string, path: string, o: { cookie?: string; origin?: string | null; body?: unknown } = {}) {
  const headers = new Headers();
  headers.set("host", "localhost");
  if (o.origin !== null) headers.set("origin", o.origin ?? "http://localhost");
  if (o.cookie) headers.set("cookie", `${COOKIE}=${o.cookie}`);
  if (o.body !== undefined) headers.set("content-type", "application/json");
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers,
    body: o.body === undefined ? undefined : JSON.stringify(o.body),
  });
}

const base = (): any => ({
  dx: "pneumonia", day: 2, code: "Full Code", iso: "لا يوجد", allergy: "NONE",
  falls: false, press: false, hist: "", meds: [{ cat: "other", label: "", items: ["paracetamol"] }],
  lines: emptyLines(), hr: 80, bp: 120, rr: 16, spo2: 97, temp: 37, vts: Date.now(),
  assess: { pain: { on: 0, note: "" }, resp: { on: 0, note: "" }, fluid: { on: 0, note: "" }, wound: { on: 0, note: "" }, neuro: { on: 0, note: "" }, nutr: { on: 0, note: "" } },
  labs: "", tasks: "turn q2h", call: "call the doctor if worse",
  reco: { pend: { on: 0, note: "" }, wait: { on: 0, note: "" }, edu: { on: 0, note: "" } },
  note: "",
});

const PW2 = "correct horse battery"; // (same demo password for every fixture user)
let patientId: string;
let saraC: string, ahmadC: string, bossC: string, adminC: string;
let seq = 0;

const invokeLogin = (username: string) =>
  invoke(loginRoute, mkReq("POST", "/api/auth/login", { body: { username, password: PW2 } }));

async function cookieFor(username: string): Promise<string> {
  const res = await invokeLogin(username);
  expect(res.status, `login ${username}`).toBe(200);
  const raw = res.headers.get("set-cookie") ?? "";
  const m = raw.match(new RegExp(`${COOKIE}=([^;]+)`));
  if (!m) throw new Error(`no session cookie for ${username}: ${raw}`);
  return m[1];
}

async function createAs(cookie: string, content: any = base(), o: { shiftDate?: string } = {}) {
  seq++;
  const shiftDate = o.shiftDate ?? `2026-09-${String((seq % 27) + 1).padStart(2, "0")}`;
  const res = await invoke(createReportRoute, mkReq("POST", "/api/reports", {
    cookie, body: { patientId, shift: "DAY", shiftDate, content },
  }));
  expect(res.status, await res.clone().text()).toBe(201);
  return (await res.json()) as { id: string; version: number };
}

beforeAll(async () => {
  const pool = getPool();
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  const dir = path.resolve(__dirname, "../db/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await pool.query(readFileSync(path.join(dir, f), "utf8"));
  await withTx(async (c) => {
    for (const [u, role] of [["sara", "NURSE"], ["ahmad", "NURSE"], ["boss", "SUPERVISOR"], ["root", "ADMIN"]] as const) {
      await createUser(c, { username: u, name: u, role, password: PW2 }, null);
    }
    const p = await c.query("INSERT INTO patient (mrn, name, age, bed) VALUES ('M-9','Secret Name',67,'ICU-01') RETURNING id");
    patientId = p.rows[0].id;
  });
  saraC = await cookieFor("sara");
  ahmadC = await cookieFor("ahmad");
  bossC = await cookieFor("boss");
  adminC = await cookieFor("root");
});
afterAll(closePool);

describe("authentication", () => {
  it("no session cookie -> 401", async () => {
    expect((await invoke(listReportsRoute, mkReq("GET", "/api/reports?date=2026-09-01"))).status).toBe(401);
  });
  it("tampered / unknown token -> 401", async () => {
    expect((await invoke(listReportsRoute, mkReq("GET", "/api/reports?date=2026-09-01", { cookie: "not-a-real-token" }))).status).toBe(401);
  });
  it("expired session -> 401", async () => {
    const r = await loginSvc("ahmad", PW2);
    if (!r.ok) throw new Error("login failed");
    await getPool().query("UPDATE session SET expires_at = now() - interval '1 hour' WHERE token_hash = $1", [sha256(r.token)]);
    expect((await invoke(listReportsRoute, mkReq("GET", "/api/reports?date=2026-09-01", { cookie: r.token }))).status).toBe(401);
  });
  it("ADMIN cannot read clinical data -> 403", async () => {
    expect((await invoke(listReportsRoute, mkReq("GET", "/api/reports?date=2026-09-01", { cookie: adminC }))).status).toBe(403);
  });
});

describe("CSRF (Origin check on state-changing requests)", () => {
  it("missing Origin -> 403", async () => {
    const res = await invoke(createReportRoute, mkReq("POST", "/api/reports", { cookie: saraC, origin: null, body: { patientId, shift: "DAY", shiftDate: "2026-09-02", content: base() } }));
    expect(res.status).toBe(403);
  });
  it("foreign Origin -> 403", async () => {
    const res = await invoke(createReportRoute, mkReq("POST", "/api/reports", { cookie: saraC, origin: "https://evil.example", body: { patientId, shift: "DAY", shiftDate: "2026-09-03", content: base() } }));
    expect(res.status).toBe(403);
  });
});

describe("IDOR (nurse A vs nurse B's patient)", () => {
  it("cannot read or edit another nurse's draft -> 403", async () => {
    const { id, version } = await createAs(saraC);
    expect((await invoke(getReportRoute, mkReq("GET", `/api/reports/${id}`, { cookie: saraC }), { id })).status).toBe(200);
    expect((await invoke(getReportRoute, mkReq("GET", `/api/reports/${id}`, { cookie: ahmadC }), { id })).status).toBe(403);
    expect((await invoke(updateReportRoute, mkReq("PUT", `/api/reports/${id}`, { cookie: ahmadC, body: { version, content: base() } }), { id })).status).toBe(403);
  });
});

describe("mass assignment", () => {
  it("rejects unknown top-level keys -> 422", async () => {
    const res = await invoke(createReportRoute, mkReq("POST", "/api/reports", {
      cookie: saraC, body: { patientId, shift: "DAY", shiftDate: "2026-09-04", content: { ...base(), status: "LOCKED", hacked: 1 } },
    }));
    expect(res.status).toBe(422);
  });
  it("rejects unknown nested keys -> 422", async () => {
    const c = base();
    (c.meds[0] as any).hacked = true;
    const res = await invoke(createReportRoute, mkReq("POST", "/api/reports", {
      cookie: saraC, body: { patientId, shift: "DAY", shiftDate: "2026-09-05", content: c },
    }));
    expect(res.status).toBe(422);
  });
});

describe("state transitions", () => {
  it("a report cannot be edited after SIGNED_OUT or LOCKED -> 409", async () => {
    const { id, version } = await createAs(saraC);
    const out = await invoke(signOutRoute, mkReq("POST", `/api/reports/${id}/sign-out`, { cookie: saraC, body: { version } }), { id });
    expect(out.status).toBe(200);
    expect((await invoke(updateReportRoute, mkReq("PUT", `/api/reports/${id}`, { cookie: saraC, body: { version: version + 1, content: base() } }), { id })).status).toBe(409);
    const inRes = await invoke(signInRoute, mkReq("POST", `/api/reports/${id}/sign-in`, { cookie: ahmadC }), { id });
    expect(inRes.status).toBe(200);
    expect((await invoke(updateReportRoute, mkReq("PUT", `/api/reports/${id}`, { cookie: saraC, body: { version: version + 2, content: base() } }), { id })).status).toBe(409);
  });
  it("the same user cannot sign both sides -> 409", async () => {
    const { id, version } = await createAs(saraC);
    await invoke(signOutRoute, mkReq("POST", `/api/reports/${id}/sign-out`, { cookie: saraC, body: { version } }), { id });
    expect((await invoke(signInRoute, mkReq("POST", `/api/reports/${id}/sign-in`, { cookie: saraC }), { id })).status).toBe(409);
  });
});

describe("return for correction", () => {
  it("receiver only, reason required, SIGNED_OUT -> DRAFT -> 200/403/422", async () => {
    const { id, version } = await createAs(saraC);
    const url = `/api/reports/${id}/return-for-correction`;
    expect((await invoke(returnRoute, mkReq("POST", url, { cookie: saraC, body: { reason: "x" } }), { id })).status).toBe(409); // still DRAFT
    await invoke(signOutRoute, mkReq("POST", `/api/reports/${id}/sign-out`, { cookie: saraC, body: { version } }), { id });
    expect((await invoke(returnRoute, mkReq("POST", url, { cookie: saraC, body: { reason: "x" } }), { id })).status).toBe(403); // the signer
    expect((await invoke(returnRoute, mkReq("POST", url, { cookie: adminC, body: { reason: "x" } }), { id })).status).toBe(403); // admin
    expect((await invoke(returnRoute, mkReq("POST", url, { cookie: ahmadC, body: { reason: "   " } }), { id })).status).toBe(422); // blank reason
    const ok = await invoke(returnRoute, mkReq("POST", url, { cookie: ahmadC, body: { reason: "wrong vasopressor dose" } }), { id });
    expect(ok.status).toBe(200);
    expect((await ok.json()).status).toBe("DRAFT");
  });
});

describe("partial drafts (owner decision 4A)", () => {
  it("saves a partial draft (201), updates it (200), then refuses sign-out until complete (422)", async () => {
    const created = await createAs(saraC, { day: 1, labs: "WBC pending" });
    const upd = await invoke(updateReportRoute, mkReq("PUT", `/api/reports/${created.id}`, {
      cookie: saraC, body: { version: created.version, content: { day: 2, labs: "WBC 18" } },
    }), { id: created.id });
    expect(upd.status, await upd.clone().text()).toBe(200);
    const v = (await upd.json()).version as number;

    const out = await invoke(signOutRoute, mkReq("POST", `/api/reports/${created.id}/sign-out`, { cookie: saraC, body: { version: v } }), { id: created.id });
    expect(out.status).toBe(422);
    expect((await out.json()).error).toBe("INCOMPLETE");

    const done = await invoke(updateReportRoute, mkReq("PUT", `/api/reports/${created.id}`, {
      cookie: saraC, body: { version: v, content: base() },
    }), { id: created.id });
    expect(done.status).toBe(200);
    const v2 = (await done.json()).version as number;
    expect((await invoke(signOutRoute, mkReq("POST", `/api/reports/${created.id}/sign-out`, { cookie: saraC, body: { version: v2 } }), { id: created.id })).status).toBe(200);
  });
  it("blank critical fields are accepted while the report is a DRAFT -> 201", async () => {
    const res = await invoke(createReportRoute, mkReq("POST", "/api/reports", {
      cookie: saraC, body: { patientId, shift: "DAY", shiftDate: "2026-09-30", content: { dx: "", allergy: "", code: "", hr: "", tasks: "", call: "" } },
    }));
    expect(res.status, await res.clone().text()).toBe(201);
  });
});

describe("list visibility (owner decision 5A)", () => {
  const list = async (cookie: string, shiftDate: string) =>
    (await (await invoke(listReportsRoute, mkReq("GET", `/api/reports?date=${shiftDate}&shift=DAY`, { cookie }))).json()).reports as any[];

  it("nurse B lists and reads A's SIGNED_OUT, but neither lists nor reads A's DRAFT", async () => {
    const shiftDate = "2026-10-05";
    const a = await createAs(saraC, base(), { shiftDate });

    expect((await list(ahmadC, shiftDate)).find((r) => r.id === a.id)).toBeUndefined(); // DRAFT hidden
    expect((await invoke(getReportRoute, mkReq("GET", `/api/reports/${a.id}`, { cookie: ahmadC }), { id: a.id })).status).toBe(403);

    expect((await invoke(signOutRoute, mkReq("POST", `/api/reports/${a.id}/sign-out`, { cookie: saraC, body: { version: a.version } }), { id: a.id })).status).toBe(200);

    expect((await list(ahmadC, shiftDate)).find((r) => r.id === a.id)?.status).toBe("SIGNED_OUT");
    expect((await invoke(getReportRoute, mkReq("GET", `/api/reports/${a.id}`, { cookie: ahmadC }), { id: a.id })).status).toBe(200);
  });
});

describe("injection", () => {
  const inj = "x'); DROP TABLE report; --";

  it("SQL in every string field is stored and returned as inert data", async () => {
    const c = base();
    c.dx = inj; c.allergy = inj; c.tasks = inj; c.call = inj; c.hist = inj; c.labs = inj; c.note = inj;
    c.meds = [{ cat: "other", label: inj, items: [inj] }];
    c.lines = { ...emptyLines(), piv: { vein: "none", veinOther: "", side: "rt", note: inj }, drain: { site: "none", note: inj }, note: inj };
    c.assess = { ...c.assess, pain: { on: 1, note: inj } };
    c.reco = { ...c.reco, pend: { on: 1, note: inj } };
    const { id } = await createAs(saraC, c);
    const res = await invoke(getReportRoute, mkReq("GET", `/api/reports/${id}`, { cookie: saraC }), { id });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.content.dx).toBe(inj);
    expect(body.content.tasks).toBe(inj);
    expect(body.content.meds[0].label).toBe(inj);
    expect(body.content.meds[0].items[0]).toBe(inj);
    expect(body.content.lines.note).toBe(inj);
    expect(body.content.lines.piv.note).toBe(inj);
    expect(body.content.assess.pain.note).toBe(inj);
    expect(body.content.reco.pend.note).toBe(inj);
    const t = await getPool().query("SELECT count(*)::int AS n FROM report");
    expect(t.rows[0].n).toBeGreaterThan(0); // the table still exists
  });

  it("SQL in query parameters is rejected -> 422", async () => {
    const bad = encodeURIComponent("2026-01-01' OR '1'='1");
    expect((await invoke(listReportsRoute, mkReq("GET", `/api/reports?date=${bad}`, { cookie: bossC }))).status).toBe(422);
    const badShift = encodeURIComponent("DAY'--");
    expect((await invoke(listReportsRoute, mkReq("GET", `/api/reports?date=2026-01-01&shift=${badShift}`, { cookie: bossC }))).status).toBe(422);
    // a well-formed query still works for an authorised supervisor
    expect((await invoke(listReportsRoute, mkReq("GET", "/api/reports?date=2026-09-01", { cookie: bossC }))).status).toBe(200);
  });

  it("stored XSS round-trips as inert text", async () => {
    const xss = "<script>alert('x')</script>";
    const c = base();
    c.tasks = xss;
    const { id } = await createAs(saraC, c);
    const res = await invoke(getReportRoute, mkReq("GET", `/api/reports/${id}`, { cookie: saraC }), { id });
    expect(res.status).toBe(200);
    expect((await res.json()).content.tasks).toBe(xss);
  });
});

describe("audit trail", () => {
  it("detects tampering via GET /api/audit/verify -> 200 { ok: false }", async () => {
    const pool = getPool();
    await pool.query("ALTER TABLE audit_event DISABLE TRIGGER audit_event_append_only"); // simulate a DBA bypass
    await pool.query("UPDATE audit_event SET action = action || '.tampered' WHERE id = (SELECT min(id) FROM audit_event)");
    const res = await invoke(auditVerifyRoute, mkReq("GET", "/api/audit/verify", { cookie: bossC }));
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(false);
    await pool.query("ALTER TABLE audit_event ENABLE TRIGGER audit_event_append_only");
  });
});
