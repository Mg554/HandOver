import type { PoolClient } from "pg";
import { canonicalize, hashContent } from "@/lib/canonical";
import {
  canAddendum, canEditDraft, canReturnForCorrection, canSignIn, canSignOut, signWarnings,
  type Decision, type Role, type Warning,
} from "@/lib/rules";
import { news2, newsLevel } from "@/lib/news2";
import { draftSchema, signSchema, type ReportInput } from "@/lib/schemas";
import { appendAudit } from "./audit";
import { withTx } from "./db";

export interface Actor { id: string; role: Role }

export class DomainError extends Error {
  constructor(public code: string, message: string, public status = 409) {
    super(message);
  }
}
const FORBIDDEN = new Set(["ROLE", "NOT_ASSIGNED", "NOT_RECEIVER"]);
const need = (d: Decision) => {
  if (!d.ok) throw new DomainError(d.code, d.message, FORBIDDEN.has(d.code) ? 403 : 409);
};

// client field -> report column (src/core.js shapes)
const COLS: Record<keyof ReportInput, string> = {
  dx: "dx", day: "day", code: "code", iso: "iso", allergy: "allergy", falls: "falls", press: "press",
  hist: "hist", meds: "meds", lines: "lines", hr: "hr", bp: "bp", rr: "rr", spo2: "spo2", temp: "temp",
  vts: "vts", assess: "assess", labs: "labs", tasks: "tasks", call: "call", reco: "reco", note: "note",
};
const JSON_FIELDS = new Set<keyof ReportInput>(["meds", "lines", "assess", "reco"]);
const FIELDS = Object.keys(COLS) as (keyof ReportInput)[];

/** `vts` is epoch milliseconds in the client; the column is timestamptz. */
const toDate = (v: unknown): Date | null => {
  if (v == null) return null;
  if (typeof v === "number") return new Date(v);
  const t = Date.parse(String(v));
  return Number.isNaN(t) ? null : new Date(t);
};

/** Row -> the exact clinical content that gets hashed at signing (client shapes). */
export function contentOf(row: Record<string, any>): ReportInput {
  const out: Record<string, unknown> = {};
  for (const f of FIELDS) out[f] = row[COLS[f]];
  out.vts = row.vts == null ? null : new Date(row.vts).getTime();
  return out as ReportInput;
}

export function parseInput(raw: unknown): ReportInput {
  const r = draftSchema.safeParse(raw);
  if (!r.success) {
    throw new DomainError("VALIDATION", r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), 422);
  }
  const data = r.data;
  // Normalise vts to epoch ms so change-detection and hashing are stable.
  if (data.vts != null && typeof data.vts !== "number") data.vts = Date.parse(data.vts);
  return data;
}

/**
 * A report may only be signed when it is complete (owner decision 4A). The
 * blocking fields match the client's REQ list minus patient identity.
 */
export function parseForSign(content: ReportInput): ReportInput {
  const r = signSchema.safeParse(content);
  if (!r.success) {
    const missing = [...new Set(r.error.issues.map((i) => String(i.path[0] ?? "")))].filter(Boolean);
    throw new DomainError("INCOMPLETE", `cannot sign out, complete these fields first: ${missing.join(", ")}`, 422);
  }
  const data = r.data;
  if (data.vts != null && typeof data.vts !== "number") data.vts = Date.parse(data.vts);
  return data;
}

const toParams = (i: ReportInput) =>
  FIELDS.map((f) => (f === "vts" ? toDate(i.vts) : JSON_FIELDS.has(f) ? JSON.stringify(i[f]) : i[f]));

async function lockReport(c: PoolClient, id: string) {
  const r = await c.query("SELECT * FROM report WHERE id = $1 FOR UPDATE", [id]);
  if (!r.rows[0]) throw new DomainError("NOT_FOUND", "report not found", 404);
  return r.rows[0];
}

export async function createReport(
  actor: Actor,
  p: { patientId: string; shift: "DAY" | "NIGHT"; shiftDate: string; nurseId?: string },
  raw: unknown,
) {
  const input = parseInput(raw);
  if (actor.role === "ADMIN") throw new DomainError("ROLE", "admin accounts cannot create clinical reports", 403);
  const nurseId = actor.role === "SUPERVISOR" && p.nurseId ? p.nurseId : actor.id;
  return withTx(async (c) => {
    const cols = FIELDS.map((f) => COLS[f]);
    try {
      const r = await c.query(
        `INSERT INTO report (patient_id, nurse_id, shift, shift_date, ${cols.join(",")})
         VALUES ($1,$2,$3,$4, ${cols.map((_, i) => `$${i + 5}`).join(",")}) RETURNING id, version`,
        [p.patientId, nurseId, p.shift, p.shiftDate, ...toParams(input)],
      );
      await appendAudit(c, { userId: actor.id, action: "report.create", entity: "report", entityId: r.rows[0].id, detail: { patientId: p.patientId } });
      return { id: r.rows[0].id as string, version: r.rows[0].version as number };
    } catch (e: any) {
      if (e.code === "23505") throw new DomainError("DUPLICATE", "a report already exists for this patient and shift");
      throw e;
    }
  });
}

export async function updateReport(actor: Actor, id: string, expectedVersion: number, raw: unknown) {
  const input = parseInput(raw);
  return withTx(async (c) => {
    const row = await lockReport(c, id);
    need(canEditDraft(actor, { status: row.status, assignedNurseId: row.nurse_id }));
    if (row.version !== expectedVersion) throw new DomainError("VERSION_CONFLICT", `report changed (current version ${row.version})`);
    const before = contentOf(row);
    const changed = FIELDS.filter((f) => canonicalize(before[f]) !== canonicalize(input[f]));
    const sets = FIELDS.map((f, i) => `${COLS[f]} = $${i + 3}`).join(", ");
    await c.query(`UPDATE report SET ${sets}, version = version + 1, updated_at = now() WHERE id = $1 AND version = $2`, [id, expectedVersion, ...toParams(input)]);
    // Field names only: values are PHI and must not enter the audit trail.
    await appendAudit(c, { userId: actor.id, action: "report.update", entity: "report", entityId: id, detail: { changedFields: changed } });
    return { id, version: expectedVersion + 1, changedFields: changed };
  });
}

export async function signOut(actor: Actor, id: string, expectedVersion: number, now = new Date()): Promise<{ warnings: Warning[]; contentHash: string }> {
  return withTx(async (c) => {
    const row = await lockReport(c, id);
    need(canSignOut(actor, { status: row.status, assignedNurseId: row.nurse_id }));
    if (row.version !== expectedVersion) throw new DomainError("VERSION_CONFLICT", `report changed (current version ${row.version})`);
    const content = contentOf(row);
    parseForSign(content); // 422 (INCOMPLETE) if any blocking field is still blank
    const contentHash = hashContent(content);
    await c.query("INSERT INTO signature (report_id, role, user_id, content_hash) VALUES ($1,'OUT',$2,$3)", [id, actor.id, contentHash]);
    await c.query("UPDATE report SET status = 'SIGNED_OUT', version = version + 1, updated_at = now() WHERE id = $1", [id]);
    await appendAudit(c, { userId: actor.id, action: "report.sign_out", entity: "report", entityId: id, detail: { contentHash } });
    const warnings = signWarnings({ ...content, vts: toDate(content.vts) }, now);
    return { warnings, contentHash };
  });
}

export async function signIn(actor: Actor, id: string) {
  const res = await withTx(async (c) => {
    const row = await lockReport(c, id);
    const sig = await c.query("SELECT user_id, content_hash FROM signature WHERE report_id = $1 AND role = 'OUT' AND voided_at IS NULL", [id]);
    need(canSignIn(actor, { status: row.status, assignedNurseId: row.nurse_id, outSignerId: sig.rows[0]?.user_id }));
    const nowHash = hashContent(contentOf(row));
    if (nowHash !== sig.rows[0]?.content_hash) {
      // Record the event and COMMIT; the error is thrown after the transaction so the audit row is not rolled back.
      await appendAudit(c, { userId: actor.id, action: "report.tamper_detected", entity: "report", entityId: id, detail: {} });
      return { tampered: true as const };
    }
    await c.query("INSERT INTO signature (report_id, role, user_id, content_hash) VALUES ($1,'IN',$2,$3)", [id, actor.id, nowHash]);
    await c.query("UPDATE report SET status = 'LOCKED', version = version + 1, updated_at = now() WHERE id = $1", [id]);
    await appendAudit(c, { userId: actor.id, action: "report.sign_in", entity: "report", entityId: id, detail: { contentHash: nowHash } });
    return { tampered: false as const };
  });
  if (res.tampered) throw new DomainError("TAMPERED", "report content no longer matches what the handing-over nurse signed", 409);
  return { id, status: "LOCKED" as const };
}

/**
 * Receiver only: send a SIGNED_OUT report back to DRAFT for correction.
 * The active OUT signature is voided (kept as history, never deleted), a fresh
 * OUT signature may be written later, and the reason is stored in `correction`.
 */
export async function returnForCorrection(actor: Actor, id: string, reason: string) {
  return withTx(async (c) => {
    const row = await lockReport(c, id);
    const sig = await c.query("SELECT user_id FROM signature WHERE report_id = $1 AND role = 'OUT' AND voided_at IS NULL", [id]);
    need(canReturnForCorrection(actor, { status: row.status, assignedNurseId: row.nurse_id, outSignerId: sig.rows[0]?.user_id }));
    const corr = await c.query(
      "INSERT INTO correction (report_id, user_id, reason) VALUES ($1,$2,$3) RETURNING id",
      [id, actor.id, reason],
    );
    await c.query("UPDATE signature SET voided_at = now(), voided_by = $2 WHERE report_id = $1 AND role = 'OUT' AND voided_at IS NULL", [id, actor.id]);
    await c.query("UPDATE report SET status = 'DRAFT', version = version + 1, updated_at = now() WHERE id = $1", [id]);
    await appendAudit(c, {
      userId: actor.id, action: "report.return_for_correction", entity: "report", entityId: id,
      detail: { correctionId: corr.rows[0].id },
    });
    return { id, status: "DRAFT" as const };
  });
}

export async function addAddendum(actor: Actor, id: string, text: string) {
  return withTx(async (c) => {
    const row = await lockReport(c, id);
    need(canAddendum(actor, row.status));
    const r = await c.query("INSERT INTO addendum (report_id, user_id, text) VALUES ($1,$2,$3) RETURNING id", [id, actor.id, text]);
    await appendAudit(c, { userId: actor.id, action: "report.addendum", entity: "report", entityId: id, detail: {} });
    return { id: r.rows[0].id as string };
  });
}

/** The previous report to diff against: the latest LOCKED report of the same patient. */
async function previousContent(c: PoolClient, patientId: string, id: string) {
  const r = await c.query(
    `SELECT * FROM report
      WHERE patient_id = $1 AND id <> $2 AND status = 'LOCKED'
      ORDER BY shift_date DESC, updated_at DESC LIMIT 1`,
    [patientId, id],
  );
  return r.rows[0] ? contentOf(r.rows[0]) : null;
}

export async function getReport(actor: Actor, id: string) {
  return withTx(async (c) => {
    const r = await c.query(
      `SELECT r.*, p.name AS patient_name, p.mrn, p.age, p.bed
         FROM report r JOIN patient p ON p.id = r.patient_id WHERE r.id = $1`,
      [id],
    );
    const row = r.rows[0];
    if (!row) throw new DomainError("NOT_FOUND", "report not found", 404);
    if (actor.role === "NURSE" && row.nurse_id !== actor.id && row.status === "DRAFT") {
      throw new DomainError("NOT_ASSIGNED", "draft belongs to another nurse", 403);
    }
    // Sequential: a single pg client must not have overlapping queries.
    const sigs = await c.query("SELECT s.role, s.signed_at, s.content_hash, u.name AS signer FROM signature s JOIN app_user u ON u.id = s.user_id WHERE s.report_id = $1 AND s.voided_at IS NULL ORDER BY s.signed_at", [id]);
    const adds = await c.query("SELECT a.id, a.text, a.created_at, u.name AS author FROM addendum a JOIN app_user u ON u.id = a.user_id WHERE a.report_id = $1 ORDER BY a.created_at", [id]);
    const prev = await previousContent(c, row.patient_id, id);
    await appendAudit(c, { userId: actor.id, action: "report.read", entity: "report", entityId: id, detail: {} });
    const content = contentOf(row);
    const total = news2(content);
    return {
      id: row.id, status: row.status, version: row.version, shift: row.shift, shiftDate: row.shift_date,
      patient: { name: row.patient_name, mrn: row.mrn, age: row.age, bed: row.bed },
      content, prev, news2: { total, band: newsLevel(total) },
      signatures: sigs.rows, addenda: adds.rows,
    };
  });
}

/**
 * Nurses see their own reports (any status) plus the shift's SIGNED_OUT reports
 * (so a receiver can open what was handed over), but never another nurse's
 * DRAFT. Supervisors see the whole ward. Listing is audited.
 */
export async function listReports(actor: Actor, q: { shiftDate: string; shift?: "DAY" | "NIGHT" }) {
  if (actor.role === "ADMIN") throw new DomainError("ROLE", "admin accounts cannot read clinical reports", 403);
  return withTx(async (c) => {
    const params: unknown[] = [q.shiftDate];
    let where = "r.shift_date = $1";
    if (q.shift) { params.push(q.shift); where += ` AND r.shift = $${params.length}`; }
    if (actor.role === "NURSE") {
      params.push(actor.id);
      where += ` AND (r.nurse_id = $${params.length} OR r.status = 'SIGNED_OUT')`;
    }
    const r = await c.query(
      `SELECT r.id, r.status, r.version, r.shift, r.nurse_id, p.bed, p.name, p.age,
              r.code, r.allergy, r.iso, r.falls, r.press, r.tasks
         FROM report r JOIN patient p ON p.id = r.patient_id WHERE ${where} ORDER BY p.bed`,
      params,
    );
    await appendAudit(c, { userId: actor.id, action: "report.list", entity: "report", detail: { shiftDate: q.shiftDate, count: r.rows.length } });
    return r.rows;
  });
}
