import { COOKIE, json, route } from "@/lib/http";
import { logout } from "@/services/auth";

export const POST = route({}, async (req, user) => {
  await logout(req.cookies.get(COOKIE)!.value, user!.id);
  const res = json({ ok: true });
  res.cookies.delete(COOKIE);
  return res;
});
