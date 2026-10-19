import { json, route } from "@/lib/http";
import { getPool } from "@/services/db";
import { verifyAudit } from "@/services/audit";

export const GET = route({ roles: ["SUPERVISOR", "ADMIN"] }, async () => {
  const c = await getPool().connect();
  try {
    return json(await verifyAudit(c));
  } finally {
    c.release();
  }
});
