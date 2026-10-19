import { news2 } from "./news2";

export const STALE_VITALS_MS = 4 * 3600 * 1000;
export const NEWS_ALERT = 5;

export type Role = "NURSE" | "SUPERVISOR" | "ADMIN";
export type ReportStatus = "DRAFT" | "SIGNED_OUT" | "LOCKED";

export interface SignContext {
  status: ReportStatus;
  assignedNurseId: string;
  outSignerId?: string | null;
}

export type Decision = { ok: true } | { ok: false; code: string; message: string };
const no = (code: string, message: string): Decision => ({ ok: false, code, message });

/** Only the nurse the patient is assigned to (or a supervisor) may sign out. Clinical staff only. */
export function canSignOut(user: { id: string; role: Role }, ctx: SignContext): Decision {
  if (user.role === "ADMIN") return no("ROLE", "admin accounts cannot sign clinical reports");
  if (ctx.status !== "DRAFT") return no("STATE", `report is ${ctx.status}`);
  if (user.role === "NURSE" && user.id !== ctx.assignedNurseId) {
    return no("NOT_ASSIGNED", "only the assigned nurse or a supervisor can hand over this patient");
  }
  return { ok: true };
}

/** The receiving nurse must be a different person from the one who signed out. */
export function canSignIn(user: { id: string; role: Role }, ctx: SignContext): Decision {
  if (user.role === "ADMIN") return no("ROLE", "admin accounts cannot sign clinical reports");
  if (ctx.status !== "SIGNED_OUT") return no("STATE", `report is ${ctx.status}, expected SIGNED_OUT`);
  if (ctx.outSignerId && ctx.outSignerId === user.id) {
    return no("SAME_USER", "receiving nurse must be a different user than the handing-over nurse");
  }
  return { ok: true };
}

/**
 * The receiver may send a SIGNED_OUT report back for correction instead of signing it in.
 * Receiver only: clinical staff, and never the nurse who signed it out.
 */
export function canReturnForCorrection(user: { id: string; role: Role }, ctx: SignContext): Decision {
  if (user.role === "ADMIN") return no("ROLE", "admin accounts cannot sign clinical reports");
  if (ctx.status !== "SIGNED_OUT") return no("STATE", `report is ${ctx.status}, expected SIGNED_OUT`);
  if (!ctx.outSignerId || ctx.outSignerId === user.id) {
    return no("NOT_RECEIVER", "only the receiving nurse can return a report for correction");
  }
  return { ok: true };
}

export function canEditDraft(user: { id: string; role: Role }, ctx: SignContext): Decision {
  if (user.role === "ADMIN") return no("ROLE", "admin accounts cannot edit clinical reports");
  if (ctx.status !== "DRAFT") return no("STATE", `report is ${ctx.status} and frozen`);
  if (user.role === "NURSE" && user.id !== ctx.assignedNurseId) return no("NOT_ASSIGNED", "not your patient");
  return { ok: true };
}

export function canAddendum(user: { role: Role }, status: ReportStatus): Decision {
  if (user.role === "ADMIN") return no("ROLE", "admin accounts cannot add clinical addenda");
  if (status !== "LOCKED") return no("STATE", "addenda are only for fully signed (locked) reports");
  return { ok: true };
}

export interface Warning { code: string; message: string }

/** Non-blocking warnings shown before signing (ported client rules where applicable). */
export function signWarnings(
  v: { hr?: unknown; bp?: unknown; rr?: unknown; spo2?: unknown; temp?: unknown; vts?: Date | null },
  now: Date = new Date(),
): Warning[] {
  const w: Warning[] = [];
  if (!v.vts) {
    w.push({ code: "NO_VITALS_TIME", message: "vitals have no timestamp" });
  } else {
    const age = now.getTime() - v.vts.getTime();
    if (age > STALE_VITALS_MS) w.push({ code: "STALE_VITALS", message: "vitals are older than 4 hours" });
    if (age < -60_000) w.push({ code: "FUTURE_VITALS", message: "vitals timestamp is in the future" });
  }
  const total = news2(v);
  if (total >= NEWS_ALERT) w.push({ code: "NEWS_HIGH", message: `NEWS2 ${total}: confirm the doctor has been informed` });
  return w;
}
