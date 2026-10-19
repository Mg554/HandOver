import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { DomainError } from "@/services/reports";
import { validateSession, type SessionUser } from "@/services/auth";
import type { Role } from "@/lib/rules";

export const COOKIE = "hv_session";
const NO_STORE = { "Cache-Control": "no-store" };

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

/** CSRF: SameSite=Strict cookie plus an Origin check on every state-changing request. */
function sameOrigin(req: NextRequest): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

type Ctx<P> = { params: Promise<P> };
interface Opts { roles?: Role[]; public?: boolean }

export function route<P = Record<string, never>>(
  opts: Opts,
  fn: (req: NextRequest, user: SessionUser | null, params: P) => Promise<NextResponse>,
) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      if (!sameOrigin(req)) return json({ error: "CSRF", message: "bad origin" }, 403);
      let user: SessionUser | null = null;
      if (!opts.public) {
        const token = req.cookies.get(COOKIE)?.value;
        user = token ? await validateSession(token) : null;
        if (!user) return json({ error: "UNAUTHENTICATED" }, 401);
        if (opts.roles && !opts.roles.includes(user.role)) return json({ error: "FORBIDDEN" }, 403);
      }
      return await fn(req, user, await ctx.params);
    } catch (e) {
      if (e instanceof DomainError) return json({ error: e.code, message: e.message }, e.status);
      if (e instanceof ZodError) return json({ error: "VALIDATION", message: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, 422);
      if (e instanceof SyntaxError) return json({ error: "BAD_JSON" }, 400);
      console.error("unhandled", e instanceof Error ? e.message : "unknown"); // never log request bodies (PHI)
      return json({ error: "INTERNAL" }, 500);
    }
  };
}
