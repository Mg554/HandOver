import type { PoolClient } from "pg";
import { computeAuditHash, GENESIS_HASH, verifyAuditChain, type AuditRecord, type ChainVerdict } from "@/lib/auditchain";

const AT_FMT = `to_char(%s AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const LOCK_KEY = 727001;

export interface AuditInput {
  userId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  /** Never put PHI here (names, MRN, clinical values): field names and ids only. */
  detail?: Record<string, unknown>;
}

/** Must be called inside the same transaction as the change it records. */
export async function appendAudit(c: PoolClient, e: AuditInput): Promise<void> {
  await c.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]); // serialize chain writers
  const last = await c.query("SELECT hash FROM audit_event ORDER BY id DESC LIMIT 1");
  const prevHash: string = last.rows[0]?.hash ?? GENESIS_HASH;
  const meta = await c.query(
    `SELECT nextval(pg_get_serial_sequence('audit_event','id'))::text AS id, ${AT_FMT.replace("%s", "clock_timestamp()")} AS at`,
  );
  const base = {
    id: meta.rows[0].id as string,
    at: meta.rows[0].at as string,
    userId: e.userId,
    action: e.action,
    entity: e.entity,
    entityId: e.entityId ?? null,
    detail: e.detail ?? {},
    prevHash,
  };
  const hash = computeAuditHash(base);
  await c.query(
    `INSERT INTO audit_event (id, at, user_id, action, entity, entity_id, detail, prev_hash, hash)
     VALUES ($1, $2::timestamptz, $3, $4, $5, $6, $7::jsonb, $8, $9)`,
    [base.id, base.at, base.userId, base.action, base.entity, base.entityId, JSON.stringify(base.detail), prevHash, hash],
  );
}

export async function verifyAudit(c: PoolClient): Promise<ChainVerdict> {
  const r = await c.query(
    `SELECT id::text AS id, ${AT_FMT.replace("%s", "at")} AS at, user_id, action, entity, entity_id, detail, prev_hash, hash
       FROM audit_event ORDER BY audit_event.id`, // numeric order: bare `id` would bind to the text alias
  );
  const events: AuditRecord[] = r.rows.map((x) => ({
    id: x.id, at: x.at, userId: x.user_id, action: x.action, entity: x.entity,
    entityId: x.entity_id, detail: x.detail, prevHash: x.prev_hash, hash: x.hash,
  }));
  return verifyAuditChain(events);
}
