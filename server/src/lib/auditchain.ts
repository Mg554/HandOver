import { canonicalize, sha256 } from "./canonical";

export const GENESIS_HASH = "0".repeat(64);

export interface AuditRecord {
  id: string; // bigint as string
  at: string; // ISO timestamp, microsecond-safe (as stored)
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  detail: unknown;
  prevHash: string;
  hash: string;
}

/** Hash covers every field of the event plus the previous hash, so any edit or removal breaks the chain. */
export function computeAuditHash(e: Omit<AuditRecord, "hash">): string {
  return sha256(
    canonicalize({
      id: e.id, at: e.at, userId: e.userId, action: e.action,
      entity: e.entity, entityId: e.entityId, detail: e.detail, prevHash: e.prevHash,
    }),
  );
}

export type ChainVerdict = { ok: true; count: number } | { ok: false; brokenAtId: string; reason: string };

export function verifyAuditChain(events: AuditRecord[]): ChainVerdict {
  let prev = GENESIS_HASH;
  for (const e of events) {
    if (e.prevHash !== prev) return { ok: false, brokenAtId: e.id, reason: "prev_hash mismatch (event removed or reordered)" };
    const { hash, ...rest } = e;
    if (computeAuditHash(rest) !== hash) return { ok: false, brokenAtId: e.id, reason: "hash mismatch (event altered)" };
    prev = hash;
  }
  return { ok: true, count: events.length };
}
