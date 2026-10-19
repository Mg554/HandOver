import { COOKIE, json, route } from "@/lib/http";
import { loginSchema } from "@/lib/schemas";
import { login } from "@/services/auth";

export const POST = route({ public: true }, async (req) => {
  const { username, password } = loginSchema.parse(await req.json());
  const r = await login(username, password);
  if (!r.ok) return json({ error: r.reason === "LOCKED" ? "LOCKED" : "INVALID_CREDENTIALS" }, r.reason === "LOCKED" ? 423 : 401);
  const res = json({ user: r.user });
  res.cookies.set(COOKIE, r.token, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", expires: r.expiresAt,
  });
  return res;
});
