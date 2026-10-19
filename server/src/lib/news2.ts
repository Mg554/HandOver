// Simplified NEWS2, ported 1:1 from the client's `news()` in `src/core.js`
// (Royal College of Physicians aggregate scoring, SpO2 Scale 1).
//
// Deliberately NOT scored: consciousness (ACVPU) and supplemental oxygen.
// The bedside client does not capture those two fields, so they are omitted
// until clinical sign-off. This is a PROTOTYPE: the table must be validated
// clinically before any real use.
//
// Reuse the shared vectors from the client later (same JSON, one source of truth):
//   node server/scripts/news2-vectors.mjs

export interface Vitals {
  hr?: unknown;
  bp?: unknown;
  rr?: unknown;
  spo2?: number | null;
  temp?: unknown;
}

// Coerce a vitals value to a number, or null when it is not usable (client's num()).
const num = (v: unknown): number | null =>
  v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v);

// Map a value through ordered threshold bands, returning the first match's score.
const band = (x: number, ranges: Array<[ (x: number) => boolean, number ]>): number => {
  for (const [test, score] of ranges) if (test(x)) return score;
  return 0;
};

/**
 * NEWS2 aggregate from the five tracked vitals, ported 1:1 from the client's
 * `src/core.js` `news()`. Returns 0 when nothing is recorded. Deliberately does
 * not score consciousness or supplemental oxygen (clinical sign-off pending).
 */
export function news2(p: Partial<Record<"hr" | "bp" | "rr" | "spo2" | "temp", unknown>>): number {
  let s = 0;
  const rr = num(p.rr);
  if (rr !== null) s += band(rr, [[x => x <= 8, 3], [x => x <= 11, 1], [x => x <= 20, 0], [x => x <= 24, 2], [() => true, 3]]);
  const spo2 = num(p.spo2);
  if (spo2 !== null) s += band(spo2, [[x => x <= 91, 3], [x => x <= 93, 2], [x => x <= 95, 1]]);
  const bp = num(p.bp);
  if (bp !== null) s += band(bp, [[x => x <= 90, 3], [x => x <= 100, 2], [x => x <= 110, 1], [x => x <= 219, 0], [() => true, 3]]);
  const hr = num(p.hr);
  if (hr !== null) s += band(hr, [[x => x <= 40, 3], [x => x <= 50, 1], [x => x <= 90, 0], [x => x <= 110, 1], [x => x <= 130, 2], [() => true, 3]]);
  const temp = num(p.temp);
  if (temp !== null) s += band(temp, [[x => x <= 35, 3], [x => x <= 36, 1], [x => x <= 38, 0], [x => x <= 39, 1], [() => true, 2]]);
  return s;
}

/** Badge modifier: h = high, m = medium, '' = low. Ported from the client. */
export const newsLevel = (s: number): "h" | "m" | "" => (s >= 7 ? "h" : s >= 5 ? "m" : "");
