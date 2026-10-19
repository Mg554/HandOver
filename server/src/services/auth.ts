import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { sha256 } from "@/lib/canonical";
import type { Role } from "@/lib/rules";
import { appendAudit } from "./audit";
import { withTx } from "./db";

export const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const ABSOLUTE_TIMEOUT_MS = 12 * 3600 * 1000;
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 12;

const bcryptCost = () => Number(process.env.BCRYPT_COST ?? 12);
// Fixed hash so a missing username costs the same time as a wrong password.
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 10);

export interface SessionUser { id: string; username: string; name: string; role: Role }

export async function createUser(
  c: PoolClient,
  u: { username: string; name: string; role: Role; password: string },
  actorId: string | null,
): Promise<string> {
  if (u.password.length < MIN_PASSWORD_LENGTH) throw new Error(`password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  const hash = await bcrypt.hash(u.password, bcryptCost());
  const r = await c.query(
    "INSERT INTO app_user (username, name, role, password_hash) VALUES ($1,$2,$3,$4) RETURNING id",
    [u.username.toLowerCase(), u.name, u.role, hash],
  );
  await appendAudit(c, { userId: actorId, action: "user.create", entity: "user", entityId: r.rows[0].id, detail: { role: u.role } });
  return r.rows[0].id;
}

export type LoginResult =
  | { ok: true; token: string; user: SessionUser; expiresAt: Date }
  | { ok: false; reason: "INVALID" | "LOCKED" };

export async function login(username: string, password: string, now = new Date()): Promise<LoginResult> {
  // Failure bookkeeping must commit even though the login fails, so it is its own transaction.
  return withTx(async (c) => {
    const r = await c.query("SELECT * FROM app_user WHERE username = $1 FOR UPDATE", [username.toLowerCase()]);
    const u = r.rows[0];
    const valid = await bcrypt.compare(password, u?.password_hash ?? DUMMY_HASH);

    if (!u || !u.active) {
      await appendAudit(c, { userId: null, action: "login.fail", entity: "user", detail: { reason: "unknown_or_inactive" } });
      return { ok: false as const, reason: "INVALID" as const };
    }
    if (u.locked_until && new Date(u.locked_until) > now) {
      await appendAudit(c, { userId: u.id, action: "login.blocked", entity: "user", entityId: u.id, detail: {} });
      return { ok: false as const, reason: "LOCKED" as const };
    }
    if (!valid) {
      const fails = u.failed_logins + 1;
      const lock = fails >= MAX_FAILED_LOGINS ? new Date(now.getTime() + LOCKOUT_MS) : null;
      await c.query("UPDATE app_user SET failed_logins = $2, locked_until = $3 WHERE id = $1", [u.id, lock ? 0 : fails, lock]);
      await appendAudit(c, { userId: u.id, action: lock ? "login.lockout" : "login.fail", entity: "user", entityId: u.id, detail: {} });
      return { ok: false as const, reason: "INVALID" as const };
    }

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + ABSOLUTE_TIMEOUT_MS);
    await c.query("UPDATE app_user SET failed_logins = 0, locked_until = NULL WHERE id = $1", [u.id]);
    await c.query(
      "INSERT INTO session (token_hash, user_id, last_seen_at, expires_at) VALUES ($1,$2,$3,$4)",
      [sha256(token), u.id, now, expiresAt],
    );
    await appendAudit(c, { userId: u.id, action: "login.ok", entity: "user", entityId: u.id, detail: {} });
    return { ok: true as const, token, expiresAt, user: { id: u.id, username: u.username, name: u.name, role: u.role } };
  });
}

/** Returns the user for a valid token and slides the idle window; null if unknown, expired or idle. */
export async function validateSession(token: string, now = new Date()): Promise<SessionUser | null> {
  return withTx(async (c) => {
    const r = await c.query(
      `SELECT s.id AS sid, s.last_seen_at, s.expires_at, u.id, u.username, u.name, u.role, u.active
         FROM session s JOIN app_user u ON u.id = s.user_id
        WHERE s.token_hash = $1 FOR UPDATE OF s`,
      [sha256(token)],
    );
    const s = r.rows[0];
    if (!s) return null;
    const idle = now.getTime() - new Date(s.last_seen_at).getTime() > IDLE_TIMEOUT_MS;
    if (!s.active || idle || new Date(s.expires_at) <= now) {
      await c.query("DELETE FROM session WHERE id = $1", [s.sid]);
      return null;
    }
    await c.query("UPDATE session SET last_seen_at = $2 WHERE id = $1", [s.sid, now]);
    return { id: s.id, username: s.username, name: s.name, role: s.role };
  });
}

export async function logout(token: string, userId: string): Promise<void> {
  await withTx(async (c) => {
    await c.query("DELETE FROM session WHERE token_hash = $1", [sha256(token)]);
    await appendAudit(c, { userId, action: "logout", entity: "user", entityId: userId, detail: {} });
  });
}
