import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://handover:handover@localhost:5433/handover_test";
process.env.BCRYPT_COST = "4";

import { closePool, getPool, withTx } from "@/services/db";
import { createUser, login, validateSession, IDLE_TIMEOUT_MS, MAX_FAILED_LOGINS } from "@/services/auth";
import { addAddendum, createReport, DomainError, getReport, listReports, returnForCorrection, signIn, signOut, updateReport } from "@/services/reports";
import { emptyLines } from "@/lib/schemas";
import { verifyAudit } from "@/services/audit";

const goodReport = {
  dx: "pneumonia", day: 3, code: "Full Code", iso: "لا يوجد", allergy: "penicillin: rash",
  falls: false, press: true, hist: "DM2",
  meds: [{ cat: "sedation", label: "", items: ["fentanyl 50 mcg/h"] }],
  lines: { ...emptyLines(), cvc: { type: "cvc", vein: "jugular", veinOther: "", side: "rt" } },
  hr: 80, bp: 120, rr: 16, spo2: 97, temp: 37, vts: Date.now(),
  assess: { pain: { on: 1, note: "GCS 15" }, resp: { on: 0, note: "" }, fluid: { on: 0, note: "" }, wound: { on: 0, note: "" }, neuro: { on: 0, note: "" }, nutr: { on: 0, note: "" } },
  labs: "Hb 9.1",
  tasks: "08:00 abx",
  call: "SpO2<90",
  reco: { pend: { on: 1, note: "CXR" }, wait: { on: 0, note: "" }, edu: { on: 0, note: "" } },
  note: "",
};

let sara: any, ahmad: any, boss: any, admin: any, patientId: string;
const PW = "correct horse battery";
const rejects = async (p: Promise<unknown>, code: string) => {
  const e = await p.then(() => null, (x) => x);
  expect(e, `expected failure ${code}`).toBeInstanceOf(DomainError);
  expect((e as DomainError).code).toBe(code);
};
let shiftSeq = 0;
const newReport = async (actor = sara, input: any = goodReport) => {
  shiftSeq++;
  const day = `2026-11-${String((shiftSeq % 28) + 1).padStart(2, "0")}`;
  return createReport(actor, { patientId, shift: shiftSeq > 28 ? "NIGHT" : "DAY", shiftDate: day }, input);
};

beforeAll(async () => {
  const pool = getPool();
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  const dir = path.resolve(__dirname, "../db/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await pool.query(readFileSync(path.join(dir, f), "utf8"));
  await withTx(async (c) => {
    const mk = async (u: string, role: any) => ({ id: await createUser(c, { username: u, name: u, role, password: PW }, null), role });
    sara = await mk("sara", "NURSE"); ahmad = await mk("ahmad", "NURSE"); boss = await mk("boss", "SUPERVISOR"); admin = await mk("root", "ADMIN");
    const p = await c.query("INSERT INTO patient (mrn, name, age, bed) VALUES ('M-1','Secret Name',67,'ICU-01') RETURNING id");
    patientId = p.rows[0].id;
  });
});
afterAll(closePool);

describe("authentication", () => {
  it("logs in, rejects wrong password, and never says whether the user exists", async () => {
    expect((await login("sara", PW)).ok).toBe(true);
    expect(await login("sara", "wrong")).toEqual({ ok: false, reason: "INVALID" });
    expect(await login("nobody", "wrong")).toEqual({ ok: false, reason: "INVALID" });
  });
  it("locks the account after repeated failures, even for the right password", async () => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await login("ahmad", "bad");
    expect(await login("ahmad", PW)).toEqual({ ok: false, reason: "LOCKED" });
    expect((await login("ahmad", PW, new Date(Date.now() + 16 * 60_000))).ok).toBe(true);
  });
  it("expires idle sessions and slides the window on activity", async () => {
    const t0 = new Date();
    const r = await login("boss", PW, t0);
    if (!r.ok) throw new Error("login failed");
    expect(await validateSession(r.token, new Date(t0.getTime() + IDLE_TIMEOUT_MS - 1000))).toMatchObject({ username: "boss" });
    expect(await validateSession(r.token, new Date(t0.getTime() + 2 * IDLE_TIMEOUT_MS - 2000))).toMatchObject({ username: "boss" });
    expect(await validateSession(r.token, new Date(t0.getTime() + 4 * IDLE_TIMEOUT_MS))).toBeNull();
    expect(await validateSession(r.token, new Date(t0.getTime() + 4 * IDLE_TIMEOUT_MS + 1))).toBeNull(); // session deleted
  });
  it("stores only a hash of the session token and a bcrypt password hash", async () => {
    const r = await login("sara", PW);
    if (!r.ok) throw new Error("login failed");
    const s = await getPool().query("SELECT token_hash FROM session");
    expect(s.rows.some((x) => x.token_hash === r.token)).toBe(false);
    const u = await getPool().query("SELECT password_hash FROM app_user WHERE username='sara'");
    expect(u.rows[0].password_hash).toMatch(/^\$2[aby]\$/);
  });
  it("enforces a minimum password length", async () => {
    await expect(withTx((c) => createUser(c, { username: "x", name: "x", role: "NURSE", password: "short" }, null))).rejects.toThrow(/at least 12/);
  });
});

describe("report lifecycle", () => {
  it("full happy path: draft -> sign out -> sign in -> addendum", async () => {
    const { id, version } = await newReport();
    const out = await signOut(sara, id, version);
    expect(out.contentHash).toHaveLength(64);
    await signIn(ahmad, id);
    const view = await getReport(ahmad, id);
    expect(view.status).toBe("LOCKED");
    expect(view.signatures.map((s: any) => s.role).sort()).toEqual(["IN", "OUT"]);
    await addAddendum(ahmad, id, "family informed at 14:00");
    expect((await getReport(ahmad, id)).addenda).toHaveLength(1);
  });
  it("another nurse cannot edit or sign out someone else's patient; admin cannot touch clinical data", async () => {
    const { id, version } = await newReport();
    await rejects(updateReport(ahmad, id, version, goodReport), "NOT_ASSIGNED");
    await rejects(signOut(ahmad, id, version), "NOT_ASSIGNED");
    await rejects(updateReport(admin, id, version, goodReport), "ROLE");
    await rejects(createReport(admin, { patientId, shift: "DAY", shiftDate: "2027-01-01" }, goodReport), "ROLE");
    await expect(signOut(boss, id, version)).resolves.toBeTruthy(); // supervisor may
  });
  it("optimistic concurrency: stale version is rejected", async () => {
    const { id, version } = await newReport();
    await updateReport(sara, id, version, { ...goodReport, labs: "WBC 18" });
    await rejects(updateReport(sara, id, version, { ...goodReport, labs: "stale" }), "VERSION_CONFLICT");
    await rejects(signOut(sara, id, version), "VERSION_CONFLICT");
  });
  it("update audit lists changed field names only, never values", async () => {
    const { id, version } = await newReport();
    const r = await updateReport(sara, id, version, { ...goodReport, allergy: "latex: anaphylaxis" });
    expect(r.changedFields, JSON.stringify(r.changedFields)).toEqual(["allergy"]);
  });
  it("same person cannot sign both sides", async () => {
    const { id, version } = await newReport();
    await signOut(sara, id, version);
    await rejects(signIn(sara, id), "SAME_USER");
    await rejects(updateReport(sara, id, version + 1, goodReport), "STATE");
  });
  it("sign in is impossible before sign out, addendum impossible before lock", async () => {
    const { id, version } = await newReport();
    await rejects(signIn(ahmad, id), "STATE");
    await rejects(addAddendum(sara, id, "x"), "STATE");
    await signOut(sara, id, version);
    await rejects(addAddendum(sara, id, "x"), "STATE");
  });
  it("accepts a partial draft but rejects malformed structured blocks and unknown fields", async () => {
    await expect(newReport(sara, { day: 1, labs: "WBC pending" })).resolves.toBeTruthy(); // partial draft is fine
    await expect(newReport(sara, { ...goodReport, allergy: "" })).resolves.toBeTruthy(); // blank critical is fine while DRAFT
    await rejects(newReport(sara, { ...goodReport, lines: { cvc: { type: "central" } } }), "VALIDATION");
    await rejects(newReport(sara, { ...goodReport, meds: [{ category: "SEDATIVE", name: "fentanyl" }] }), "VALIDATION");
    await rejects(newReport(sara, { ...goodReport, hacked: 1 }), "VALIDATION");
  });
  it("a partial draft cannot be signed out until the blocking fields are complete", async () => {
    const partial = await newReport(sara, { day: 1, labs: "WBC pending" });
    await rejects(signOut(sara, partial.id, partial.version), "INCOMPLETE");
    const done = await updateReport(sara, partial.id, partial.version, goodReport);
    await expect(signOut(sara, partial.id, done.version)).resolves.toBeTruthy();
  });
  it("duplicate report for the same patient and shift is refused", async () => {
    const p = { patientId, shift: "DAY" as const, shiftDate: "2027-02-02" };
    await createReport(sara, p, goodReport);
    await rejects(createReport(sara, p, goodReport), "DUPLICATE");
  });
  it("concurrent sign-outs: exactly one wins", async () => {
    const { id, version } = await newReport();
    const res = await Promise.allSettled([signOut(sara, id, version), signOut(boss, id, version)]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});

describe("return for correction (receiver only)", () => {
  it("the receiver sends SIGNED_OUT back to DRAFT, voiding the OUT signature and keeping history", async () => {
    const { id, version } = await newReport();
    await signOut(sara, id, version);

    const view1 = await getReport(ahmad, id);
    expect(view1.status).toBe("SIGNED_OUT");
    expect(view1.signatures.map((s: any) => s.role)).toEqual(["OUT"]);

    await returnForCorrection(ahmad, id, "wrong vasopressor dose");

    const view2 = await getReport(sara, id);
    expect(view2.status).toBe("DRAFT");
    expect(view2.signatures).toHaveLength(0); // the voided OUT signature is not "active"

    // history: the signature row is still there (with voided_at), and the reason is stored
    const sigs = await getPool().query("SELECT role, voided_at, voided_by FROM signature WHERE report_id = $1", [id]);
    expect(sigs.rows).toHaveLength(1);
    expect(sigs.rows[0].voided_at).not.toBeNull();
    expect(sigs.rows[0].voided_by).toBe(ahmad.id);
    const corr = await getPool().query("SELECT reason, user_id FROM correction WHERE report_id = $1", [id]);
    expect(corr.rows).toHaveLength(1);
    expect(corr.rows[0]).toMatchObject({ reason: "wrong vasopressor dose", user_id: ahmad.id });

    // the draft is editable again and can be signed out a second time
    const cur = (await getReport(sara, id)).version;
    await updateReport(sara, id, cur, { ...goodReport, labs: "corrected" });
    const again = (await getReport(sara, id)).version;
    await expect(signOut(sara, id, again)).resolves.toBeTruthy();
  });
  it("only the receiver may return it, and only while SIGNED_OUT", async () => {
    const { id, version } = await newReport();
    await rejects(returnForCorrection(ahmad, id, "x"), "STATE"); // still a draft
    await signOut(sara, id, version);
    await rejects(returnForCorrection(sara, id, "x"), "NOT_RECEIVER"); // the signer cannot
    await rejects(returnForCorrection(admin, id, "x"), "ROLE");
    await expect(returnForCorrection(boss, id, "supervisor sending it back")).resolves.toBeTruthy(); // supervisor is clinical
  });
});

describe("previous report for diffing", () => {
  it("is the latest LOCKED report of the same patient (server computed)", async () => {
    const a = await newReport(sara, { ...goodReport, labs: "first" });
    await signOut(sara, a.id, a.version);
    await signIn(ahmad, a.id);
    const b = await newReport(sara, { ...goodReport, labs: "second" });
    const view = await getReport(sara, b.id);
    expect(view.prev).not.toBeNull();
    expect(view.prev?.labs).toBe("first");
    expect(view.content.labs).toBe("second");
  });
});

describe("list visibility (owner decision 5A)", () => {
  const find = (xs: any[], id: string) => xs.find((x) => x.id === id);
  it("a nurse lists own reports plus the ward's SIGNED_OUT, never another nurse's DRAFT", async () => {
    const shiftDate = "2026-12-15";
    const slot = { patientId, shift: "DAY" as const, shiftDate };
    const a = await createReport(sara, slot, goodReport); // A's DRAFT

    let seen = await listReports(ahmad, { shiftDate, shift: "DAY" });
    expect(find(seen, a.id)).toBeUndefined();
    await rejects(getReport(ahmad, a.id), "NOT_ASSIGNED"); // hidden: 403 at the HTTP layer

    await signOut(sara, a.id, a.version);
    const list = await listReports(ahmad, { shiftDate, shift: "DAY" });
    expect(find(list, a.id)?.status).toBe("SIGNED_OUT");
    await expect(getReport(ahmad, a.id)).resolves.toMatchObject({ status: "SIGNED_OUT" });
  });
  it("a nurse still sees every one of their own reports, in any status", async () => {
    const shiftDate = "2026-12-16";
    const mine = await createReport(sara, { patientId, shift: "DAY", shiftDate }, goodReport);
    const list = await listReports(sara, { shiftDate, shift: "DAY" });
    expect(list.find((r: any) => r.id === mine.id)?.status).toBe("DRAFT");
  });
});

describe("database transition guard (signature-backed states)", () => {
  const illegal = async (sql: string, params: unknown[]) => {
    let threw = false;
    try {
      await getPool().query(sql, params);
    } catch (e: any) {
      threw = true;
      expect(e.code, e.message).toBe("23000"); // integrity_constraint_violation
    }
    expect(threw, `expected the DB to refuse: ${sql}`).toBe(true);
  };
  it("refuses DRAFT -> LOCKED even when no signatures exist", async () => {
    const { id } = await newReport();
    await illegal("UPDATE report SET status = 'LOCKED' WHERE id = $1", [id]);
  });
  it("refuses DRAFT -> SIGNED_OUT without an active OUT signature", async () => {
    const { id } = await newReport();
    await illegal("UPDATE report SET status = 'SIGNED_OUT' WHERE id = $1", [id]);
  });
  it("refuses SIGNED_OUT -> LOCKED without an active IN signature", async () => {
    const { id, version } = await newReport();
    await signOut(sara, id, version); // OUT signature only
    await illegal("UPDATE report SET status = 'LOCKED' WHERE id = $1", [id]);
  });
  it("refuses a transition that also rewrites content", async () => {
    const { id, version } = await newReport();
    await signOut(sara, id, version);
    await illegal("UPDATE report SET status = 'LOCKED', labs = 'sneaky' WHERE id = $1", [id]);
  });
});

describe("database-level protection (defense in depth)", () => {
  it("the DB itself refuses blank allergy and edits to a signed report", async () => {
    const pool = getPool();
    await expect(pool.query("UPDATE report SET allergy = '' WHERE true")).rejects.toThrow();
    const { id, version } = await newReport();
    await signOut(sara, id, version);
    await expect(pool.query("UPDATE report SET allergy = 'edited' WHERE id = $1", [id])).rejects.toThrow(/frozen/);
    await expect(pool.query("DELETE FROM report WHERE id = $1", [id])).rejects.toThrow(/cannot be deleted/);
  });
  it("signatures and addenda cannot be changed or deleted", async () => {
    const pool = getPool();
    await expect(pool.query("UPDATE signature SET user_id = user_id")).rejects.toThrow(/append-only/);
    await expect(pool.query("DELETE FROM signature")).rejects.toThrow(/append-only/);
    await expect(pool.query("DELETE FROM addendum")).rejects.toThrow(/append-only/);
  });
  it("a voided signature cannot be un-voided", async () => {
    const { id, version } = await newReport();
    await signOut(sara, id, version);
    await returnForCorrection(ahmad, id, "fix it");
    await expect(getPool().query("UPDATE signature SET voided_at = NULL WHERE report_id = $1", [id])).rejects.toThrow(/append-only/);
  });
  it("tampering with a signed report behind the application's back is caught at sign-in", async () => {
    const pool = getPool();
    const { id, version } = await newReport();
    await signOut(sara, id, version);
    await pool.query("ALTER TABLE report DISABLE TRIGGER report_freeze_trg"); // simulates a DBA bypass
    await pool.query("UPDATE report SET allergy = 'NONE' WHERE id = $1", [id]);
    await pool.query("ALTER TABLE report ENABLE TRIGGER report_freeze_trg");
    await rejects(signIn(ahmad, id), "TAMPERED");
  });
});

describe("audit trail", () => {
  it("is append-only at the DB level", async () => {
    const pool = getPool();
    await expect(pool.query("UPDATE audit_event SET action = 'x'")).rejects.toThrow(/append-only/);
    await expect(pool.query("DELETE FROM audit_event")).rejects.toThrow(/append-only/);
  });
  it("contains no patient identifiers or clinical values", async () => {
    const all = JSON.stringify((await getPool().query("SELECT action, detail FROM audit_event")).rows);
    for (const secret of ["Secret Name", "M-1", "penicillin", "latex", "fentanyl", "pneumonia"]) expect(all).not.toContain(secret);
  });
  it("records reads, writes, signatures, returns and failed logins", async () => {
    const r = await getPool().query("SELECT DISTINCT action FROM audit_event");
    const a = r.rows.map((x) => x.action);
    for (const x of ["login.ok", "login.fail", "login.lockout", "report.create", "report.update", "report.sign_out", "report.sign_in", "report.addendum", "report.read", "report.tamper_detected", "report.return_for_correction"]) {
      expect(a).toContain(x);
    }
  });
  it("hash chain verifies, then detects tampering by a privileged user", async () => {
    const pool = getPool();
    const c = await pool.connect();
    try {
      const ok = await verifyAudit(c);
      expect(ok).toMatchObject({ ok: true });
      await c.query("ALTER TABLE audit_event DISABLE TRIGGER audit_event_append_only"); // simulates a DBA bypass
      await c.query("UPDATE audit_event SET action = 'report.read' WHERE id = (SELECT id FROM audit_event WHERE action = 'report.sign_in' LIMIT 1)");
      const bad = await verifyAudit(c);
      expect(bad).toMatchObject({ ok: false, reason: expect.stringContaining("altered") });
      await c.query("DELETE FROM audit_event WHERE id = (SELECT min(id) FROM audit_event WHERE action = 'report.create')");
      expect((await verifyAudit(c)).ok).toBe(false);
      await c.query("ALTER TABLE audit_event ENABLE TRIGGER audit_event_append_only");
    } finally {
      c.release();
    }
  });
});
