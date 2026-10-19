// Usage:
//   ADMIN_PASSWORD='...' npm run db:seed            -> creates the first admin (no clinical data)
//   ADMIN_PASSWORD='...' npm run db:seed -- --demo  -> also creates FAKE nurses and patients for a pilot demo
import { closePool, withTx } from "../src/services/db";
import { createUser } from "../src/services/auth";

async function main() {
  const adminPw = process.env.ADMIN_PASSWORD;
  if (!adminPw) throw new Error("set ADMIN_PASSWORD (min 12 chars)");
  const demo = process.argv.includes("--demo");
  await withTx(async (c) => {
    const exists = await c.query("SELECT 1 FROM app_user WHERE username = 'admin'");
    if (!exists.rowCount) await createUser(c, { username: "admin", name: "Administrator", role: "ADMIN", password: adminPw }, null);
    if (demo) {
      const pw = process.env.DEMO_PASSWORD ?? adminPw;
      for (const [u, n, r] of [["sara", "Sara", "NURSE"], ["ahmad", "Ahmad", "NURSE"], ["layla", "Layla", "SUPERVISOR"]] as const) {
        const e = await c.query("SELECT 1 FROM app_user WHERE username = $1", [u]);
        if (!e.rowCount) await createUser(c, { username: u, name: n, role: r, password: pw }, null);
      }
      for (const [mrn, name, age, bed] of [["D-1001", "Demo Patient A", 67, "ICU-01"], ["D-1002", "Demo Patient B", 54, "ICU-02"]] as const) {
        await c.query("INSERT INTO patient (mrn, name, age, bed) VALUES ($1,$2,$3,$4) ON CONFLICT (mrn) DO NOTHING", [mrn, name, age, bed]);
      }
    }
  });
  await closePool();
  console.log("seed done", demo ? "(with demo data)" : "");
}
main().catch((e) => { console.error(e.message); process.exit(1); });
