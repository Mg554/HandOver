import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { news2, newsLevel } from "@/lib/news2";
import { canonicalize, hashContent } from "@/lib/canonical";
import { computeAuditHash, GENESIS_HASH, verifyAuditChain, type AuditRecord } from "@/lib/auditchain";
import { draftSchema, emptyLines, linesSchema, medsSchema, signSchema } from "@/lib/schemas";
import { canAddendum, canEditDraft, canReturnForCorrection, canSignIn, canSignOut, signWarnings } from "@/lib/rules";

const vectors = JSON.parse(
  readFileSync(fileURLToPath(new URL("./news2-vectors.json", import.meta.url)), "utf8"),
) as Array<{ name: string; vitals: Record<string, unknown>; expected: number }>;

describe("NEWS2 aggregate (shared vectors, ported from the client)", () => {
  it("ships >= 25 vectors including boundaries", () => expect(vectors.length).toBeGreaterThanOrEqual(25));
  for (const v of vectors) it(`vector ${v.name}`, () => expect(news2(v.vitals), v.name).toBe(v.expected));
  it("badge bands match the client", () => {
    expect([0, 4, 5, 6, 7, 12].map(newsLevel)).toEqual(["", "", "m", "m", "h", "h"]);
  });
});

describe("canonical hashing", () => {
  it("is key-order independent", () => {
    expect(hashContent({ a: 1, b: { c: 2, d: [1, 2] } })).toBe(hashContent({ b: { d: [1, 2], c: 2 }, a: 1 }));
  });
  it("detects any change", () => {
    expect(hashContent({ a: 1 })).not.toBe(hashContent({ a: 2 }));
    expect(canonicalize({ a: undefined, b: 1 })).toBe('{"b":1}');
  });
});

describe("audit hash chain", () => {
  const mk = (n: number): AuditRecord[] => {
    const out: AuditRecord[] = [];
    let prev = GENESIS_HASH;
    for (let i = 1; i <= n; i++) {
      const base = { id: String(i), at: `2026-10-17T10:00:0${i}.000000Z`, userId: "u1", action: "x", entity: "report", entityId: "r1", detail: { i }, prevHash: prev };
      const hash = computeAuditHash(base);
      out.push({ ...base, hash });
      prev = hash;
    }
    return out;
  };
  it("accepts an intact chain", () => expect(verifyAuditChain(mk(5))).toEqual({ ok: true, count: 5 }));
  it("detects an edited event", () => {
    const c = mk(5);
    c[2] = { ...c[2], detail: { i: 999 } };
    expect(verifyAuditChain(c)).toMatchObject({ ok: false, brokenAtId: "3" });
  });
  it("detects a removed event", () => {
    const c = mk(5);
    c.splice(2, 1);
    expect(verifyAuditChain(c)).toMatchObject({ ok: false, brokenAtId: "4" });
  });
  it("detects a removed first event", () => {
    const c = mk(3);
    c.shift();
    expect(verifyAuditChain(c)).toMatchObject({ ok: false, brokenAtId: "2" });
  });
});

// The client's shapes exactly (src/core.js).
const goodReport = {
  dx: "pneumonia", day: 3, code: "Full Code", iso: "عزل تماسي", allergy: "NONE",
  falls: false, press: true,
  hist: "DM2",
  meds: [{ cat: "sedation", label: "", items: ["fentanyl 50 mcg/h"] }],
  lines: emptyLines(),
  hr: 80, bp: 120, rr: 16, spo2: 97, temp: 37, vts: Date.UTC(2026, 9, 17, 10, 0, 0),
  assess: { pain: { on: 1, note: "GCS 15" }, resp: { on: 0, note: "" }, fluid: { on: 0, note: "" }, wound: { on: 0, note: "" }, neuro: { on: 0, note: "" }, nutr: { on: 0, note: "" } },
  labs: "Hb 9.1",
  tasks: "08:00 abx",
  call: "SpO2<90",
  reco: { pend: { on: 1, note: "CXR" }, wait: { on: 0, note: "" }, edu: { on: 0, note: "" } },
  note: "",
};

describe("sign schema (strict, blocking fields)", () => {
  it("accepts a complete report", () => expect(signSchema.safeParse(goodReport).success).toBe(true));
  it("rejects a blank or missing critical field (must say NONE explicitly)", () => {
    expect(signSchema.safeParse({ ...goodReport, allergy: "   " }).success).toBe(false);
    const { code, ...noCode } = goodReport;
    expect(signSchema.safeParse(noCode).success).toBe(false);
    const { hr, ...noHr } = goodReport;
    expect(signSchema.safeParse(noHr).success).toBe(false);
    expect(signSchema.safeParse({ ...goodReport, call: "" }).success).toBe(false);
  });
  it("rejects unknown top-level fields (mass assignment)", () => {
    expect(signSchema.safeParse({ ...goodReport, hacked: 1 }).success).toBe(false);
  });
  it("rejects impossible vitals", () => {
    expect(signSchema.safeParse({ ...goodReport, spo2: 140 }).success).toBe(false);
    expect(signSchema.safeParse({ ...goodReport, temp: 3.7 }).success).toBe(false);
    expect(signSchema.safeParse({ ...goodReport, hr: "" }).success).toBe(false);
  });
  it("accepts numeric strings, as the client sends them", () => {
    const r = signSchema.safeParse({ ...goodReport, hr: "80", bp: "120", rr: "16", spo2: "97", temp: "37.2" });
    expect(r.success).toBe(true);
  });
  it("only allows the client's code / isolation vocabularies", () => {
    expect(signSchema.safeParse({ ...goodReport, code: "DNR" }).success).toBe(true);
    expect(signSchema.safeParse({ ...goodReport, code: "FULL_CODE" }).success).toBe(false);
    expect(signSchema.safeParse({ ...goodReport, iso: "عزل هوائي" }).success).toBe(true);
    expect(signSchema.safeParse({ ...goodReport, iso: "AIRBORNE" }).success).toBe(false);
  });
  it("vts accepts epoch ms, ISO, and 0/null as 'no vitals time'", () => {
    const ms = Date.UTC(2026, 9, 17, 10, 0, 0);
    expect(signSchema.safeParse({ ...goodReport, vts: ms }).success).toBe(true);
    expect(signSchema.safeParse({ ...goodReport, vts: "2026-10-17T10:00:00Z" }).success).toBe(true);
    const zero = signSchema.safeParse({ ...goodReport, vts: 0 });
    expect(zero.success && zero.data.vts).toBeNull();
  });
});

describe("draft schema (partial content, owner decision 4A)", () => {
  it("accepts a completely empty draft and turns critical fields into null", () => {
    const r = draftSchema.safeParse({});
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.dx).toBeNull();
    expect(r.data.allergy).toBeNull();
    expect(r.data.code).toBeNull();
    expect(r.data.hr).toBeNull();
    expect(r.data.bp).toBeNull();
    expect(r.data.rr).toBeNull();
    expect(r.data.spo2).toBeNull();
    expect(r.data.temp).toBeNull();
    expect(r.data.tasks).toBeNull();
    expect(r.data.call).toBeNull();
  });
  it("treats blank strings and whitespace as 'not filled'", () => {
    const r = draftSchema.safeParse({ dx: "  ", allergy: "", code: "", hr: "", bp: "", rr: "", spo2: "", temp: "", tasks: " ", call: "" });
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.dx).toBeNull();
    expect(r.data.code).toBeNull();
    expect(r.data.hr).toBeNull();
    expect(r.data.temp).toBeNull();
    expect(r.data.tasks).toBeNull();
  });
  it("still rejects a value that is present but out of range / wrong type", () => {
    expect(draftSchema.safeParse({ spo2: 140 }).success).toBe(false);
    expect(draftSchema.safeParse({ hr: "abc" }).success).toBe(false);
    expect(draftSchema.safeParse({ code: "FULL_CODE" }).success).toBe(false);
    expect(draftSchema.safeParse({ temp: 3.7 }).success).toBe(false);
  });
  it("rejects unknown top-level fields", () => {
    expect(draftSchema.safeParse({ hacked: 1 }).success).toBe(false);
  });
  it("fills the client's default structured blocks", () => {
    const r = draftSchema.safeParse({ dx: "x", code: "Full Code", allergy: "NONE", hr: 80, bp: 120, rr: 16, spo2: 97, temp: 37, tasks: "t", call: "c" });
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.iso).toBe("لا يوجد");
    expect(r.data.meds).toEqual([]);
    expect(r.data.lines).toEqual(emptyLines());
    expect(r.data.assess.pain).toEqual({ on: 0, note: "" });
    expect(r.data.reco.edu).toEqual({ on: 0, note: "" });
    expect(r.data.falls).toBe(false);
    expect(r.data.vts).toBeNull();
  });
  it("accepts numeric strings, as the client sends them", () => {
    const r = draftSchema.safeParse({ hr: "80", bp: "120", rr: "16", spo2: "97", temp: "37.2" });
    expect(r.success).toBe(true);
  });
  it("vts accepts epoch ms, ISO, and 0/null as 'no vitals time'", () => {
    const ms = Date.UTC(2026, 9, 17, 10, 0, 0);
    expect(draftSchema.safeParse({ vts: ms }).success).toBe(true);
    expect(draftSchema.safeParse({ vts: "2026-10-17T10:00:00Z" }).success).toBe(true);
    const zero = draftSchema.safeParse({ vts: 0 });
    expect(zero.success && zero.data.vts).toBeNull();
  });
});

describe("structured blocks (shared shapes)", () => {
  it("lines are the client's structured object, strictly", () => {
    const L = emptyLines();
    expect(linesSchema.safeParse(L).success).toBe(true);
    expect(linesSchema.safeParse({ ...L, cvc: { ...L.cvc, type: "central" } }).success).toBe(false);
    expect(linesSchema.safeParse({ ...L, extra: 1 }).success).toBe(false);
    expect(linesSchema.safeParse({ ...L, tubes: { ...L.tubes, ett: { on: 2, size: "", date: "" } } }).success).toBe(false);
  });
  it("meds are the client's {cat,label,items[]} groups, strictly", () => {
    expect(medsSchema.safeParse([{ cat: "vaso", label: "", items: ["norepinephrine"] }]).success).toBe(true);
    expect(medsSchema.safeParse([{ cat: "", label: "custom", items: ["x"] }]).success).toBe(true);
    expect(medsSchema.safeParse([{ cat: "vitamins", label: "", items: ["c"] }]).success).toBe(false);
    expect(medsSchema.safeParse([{ cat: "other", label: "", items: ["c"], extra: 1 }]).success).toBe(false);
  });
});

describe("sign rules", () => {
  const nurse = { id: "n1", role: "NURSE" as const };
  const other = { id: "n2", role: "NURSE" as const };
  const sup = { id: "s1", role: "SUPERVISOR" as const };
  const admin = { id: "a1", role: "ADMIN" as const };

  it("only the assigned nurse or a supervisor signs out", () => {
    const ctx = { status: "DRAFT" as const, assignedNurseId: "n1" };
    expect(canSignOut(nurse, ctx).ok).toBe(true);
    expect(canSignOut(sup, ctx).ok).toBe(true);
    expect(canSignOut(other, ctx)).toMatchObject({ ok: false, code: "NOT_ASSIGNED" });
    expect(canSignOut(admin, ctx)).toMatchObject({ ok: false, code: "ROLE" });
  });
  it("receiver must differ from the handing-over nurse", () => {
    const ctx = { status: "SIGNED_OUT" as const, assignedNurseId: "n1", outSignerId: "n1" };
    expect(canSignIn(nurse, ctx)).toMatchObject({ ok: false, code: "SAME_USER" });
    expect(canSignIn(other, ctx).ok).toBe(true);
  });
  it("only the receiver may return a SIGNED_OUT report for correction", () => {
    const ctx = { status: "SIGNED_OUT" as const, assignedNurseId: "n1", outSignerId: "n1" };
    expect(canReturnForCorrection(nurse, ctx)).toMatchObject({ ok: false, code: "NOT_RECEIVER" }); // the signer
    expect(canReturnForCorrection(other, ctx).ok).toBe(true);
    expect(canReturnForCorrection(admin, ctx)).toMatchObject({ ok: false, code: "ROLE" });
    expect(canReturnForCorrection(other, { ...ctx, status: "DRAFT" })).toMatchObject({ ok: false, code: "STATE" });
  });
  it("addenda are only for locked reports", () => {
    expect(canAddendum(nurse, "LOCKED").ok).toBe(true);
    expect(canAddendum(other, "SIGNED_OUT")).toMatchObject({ ok: false, code: "STATE" });
    expect(canEditDraft(nurse, { status: "LOCKED", assignedNurseId: "n1" })).toMatchObject({ ok: false, code: "STATE" });
  });
  it("warns when vitals are stale and NEWS2 is high", () => {
    const warnings = signWarnings(
      { rr: 26, spo2: 90, bp: 88, hr: 135, temp: 39.5, vts: new Date("2026-10-17T10:00:00Z") },
      new Date("2026-10-17T15:00:00Z"),
    ).map((x) => x.code);
    expect(warnings).toContain("STALE_VITALS");
    expect(warnings).toContain("NEWS_HIGH");
  });
  it("warns when vitals were never timestamped", () => {
    const warnings = signWarnings({ rr: 16, spo2: 97, bp: 120, hr: 80, temp: 37, vts: null }).map((x) => x.code);
    expect(warnings).toEqual(["NO_VITALS_TIME"]);
  });
});
