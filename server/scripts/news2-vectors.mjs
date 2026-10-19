// Shared NEWS2 vectors — reuse them against the CLIENT implementation.
//
//   node server/scripts/news2-vectors.mjs
//
// This is the documented command for the "one source of truth" vectors in
// server/tests/news2-vectors.json. The server's port (src/lib/news2.ts) is
// checked against the same file by tests/pure.test.ts; this script checks the
// client's src/core.js `news()` against it (read-only import, no server needed).
// It exits non-zero on any mismatch, so it can be wired into CI later.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const vectors = JSON.parse(readFileSync(path.join(here, "..", "tests", "news2-vectors.json"), "utf8"));

const client = await import(pathToFileURL(path.join(here, "..", "..", "src", "core.js")).href);
if (typeof client.news !== "function") throw new Error("client src/core.js does not export news()");

let bad = 0;
for (const v of vectors) {
  const got = client.news(v.vitals);
  if (got !== v.expected) {
    console.log(`FAIL ${v.name}: client news() = ${got}, expected ${v.expected}`);
    bad++;
  }
}
console.log(bad === 0 ? `PASS  client news() matches all ${vectors.length} shared vectors` : `${bad} of ${vectors.length} vectors FAILED`);
process.exit(bad === 0 ? 0 : 1);
