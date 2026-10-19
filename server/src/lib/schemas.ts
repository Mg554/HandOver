import { z } from "zod";

// ---------------------------------------------------------------------------
// This file mirrors the bedside client's data model 1:1 (src/core.js).
// The client is the source of truth for field names, vocabularies and JSON
// shapes. Critical SBAR fields stay NOT NULL columns in the DB (db/migrations),
// while the structured blocks (meds / lines / assess / reco) stay JSONB and are
// validated here.
// ---------------------------------------------------------------------------

const text = (max: number) => z.string().trim().max(max);
const required = (max: number) => z.string().trim().min(1, "required").max(max);

// A number coming from the client (it keeps inputs as strings): accept "80" or 80,
// but reject blank / non-numeric text. `z.coerce.number()` would turn "" into 0.
const asNumber = z.preprocess(
  (v) => (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : v),
  z.number(),
);
const int = (lo: number, hi: number) => asNumber.pipe(z.number().int().min(lo).max(hi));
const dec = (lo: number, hi: number) => asNumber.pipe(z.number().min(lo).max(hi));
// Optional integer that treats "" / null as "not recorded" (client blank is "").
const intOrBlank = (lo: number, hi: number) =>
  z.preprocess((v) => (v === "" || v === null ? undefined : v), z.number().int().min(lo).max(hi).optional());

// Client checkbox flags are 0/1 integers (src/ui.js: `this.checked ? 1 : 0`).
const flag = z.union([z.literal(0), z.literal(1)]).default(0);
const boolFlag = z.union([z.boolean(), z.literal(0), z.literal(1)]).transform((v) => v === true || v === 1);

// --- client vocabularies (src/core.js) -------------------------------------
export const MED_CATS = ["vaso", "sedation", "alert", "other"] as const; // med groups
export const ASSESS_KEYS = ["pain", "resp", "fluid", "wound", "neuro", "nutr"] as const;
export const RECO_KEYS = ["pend", "wait", "edu"] as const;
export const TUBE_KEYS = ["ett", "trach", "peg", "ngt"] as const;
export const CVC_KEYS = ["none", "cvc", "temp", "midline"] as const;
export const CVC_VEINS = ["none", "jugular", "subclavian", "femoral", "picc", "other"] as const;
export const PIV_VEINS = ["none", "antecubital", "basilic", "cephalic", "forearm", "hand", "other"] as const;
export const ART_SITES = ["none", "radial", "femoral", "dp"] as const;
export const DRAIN_SITES = ["none", "abd", "head", "other"] as const;
export const SIDES = ["rt", "lt"] as const;
export const CODE_VALUES = ["Full Code", "DNR", "DNI"] as const;
// The client stores isolation as its Arabic labels, verbatim.
export const ISO_VALUES = ["لا يوجد", "عزل تماسي", "عزل رذاذي", "عزل هوائي"] as const;

// --- meds: [{ cat, label, items: [name, ...] }] -----------------------------
export const medsSchema = z
  .array(
    z
      .object({
        cat: z.enum(["vaso", "sedation", "alert", "other", ""]), // '' = a custom (user-named) group
        label: text(120).default(""),
        items: z.array(text(120)).max(60).default([]),
      })
      .strict(),
  )
  .max(60);

// --- lines / drains / tubes: one structured object --------------------------
const tubeSchema = z.object({ on: flag, size: text(40).default(""), date: text(20).default("") }).strict();
const tubeDefault = () => ({ on: 0, size: "", date: "" }) as const;

export const emptyLines = () =>
  ({
    cvc: { type: "none", vein: "none", veinOther: "", side: "rt" },
    piv: { vein: "none", veinOther: "", side: "rt", note: "" },
    art: { site: "none", side: "rt" },
    drain: { site: "none", note: "" },
    tubes: { ett: tubeDefault(), trach: tubeDefault(), peg: tubeDefault(), ngt: tubeDefault() },
    note: "",
  }) as const;

export const linesSchema = z
  .object({
    cvc: z
      .object({
        type: z.enum(CVC_KEYS),
        vein: z.enum(CVC_VEINS),
        veinOther: text(80).default(""),
        side: z.enum(SIDES),
      })
      .strict()
      .default({ type: "none", vein: "none", veinOther: "", side: "rt" }),
    piv: z
      .object({ vein: z.enum(PIV_VEINS), veinOther: text(80).default(""), side: z.enum(SIDES), note: text(300).default("") })
      .strict()
      .default({ vein: "none", veinOther: "", side: "rt", note: "" }),
    art: z
      .object({ site: z.enum(ART_SITES), side: z.enum(SIDES) })
      .strict()
      .default({ site: "none", side: "rt" }),
    drain: z.object({ site: z.enum(DRAIN_SITES), note: text(300).default("") }).strict().default({ site: "none", note: "" }),
    tubes: z
      .object({ ett: tubeSchema, trach: tubeSchema, peg: tubeSchema, ngt: tubeSchema })
      .strict()
      .default({ ett: tubeDefault(), trach: tubeDefault(), peg: tubeDefault(), ngt: tubeDefault() }),
    note: text(2000).default(""),
  })
  .strict();

// --- assessment / recommendations: { key: { on, note } } --------------------
const flagItem = z.object({ on: flag, note: text(300).default("") }).strict();

export const emptyAssess = () => ({
  pain: { on: 0, note: "" },
  resp: { on: 0, note: "" },
  fluid: { on: 0, note: "" },
  wound: { on: 0, note: "" },
  neuro: { on: 0, note: "" },
  nutr: { on: 0, note: "" },
}) as const;
export const emptyReco = () => ({ pend: { on: 0, note: "" }, wait: { on: 0, note: "" }, edu: { on: 0, note: "" } }) as const;

export const assessmentSchema = z
  .object({
    pain: flagItem.default({ on: 0, note: "" }),
    resp: flagItem.default({ on: 0, note: "" }),
    fluid: flagItem.default({ on: 0, note: "" }),
    wound: flagItem.default({ on: 0, note: "" }),
    neuro: flagItem.default({ on: 0, note: "" }),
    nutr: flagItem.default({ on: 0, note: "" }),
  })
  .strict();

export const recoSchema = z
  .object({
    pend: flagItem.default({ on: 0, note: "" }),
    wait: flagItem.default({ on: 0, note: "" }),
    edu: flagItem.default({ on: 0, note: "" }),
  })
  .strict();

// --- vitals timestamp -------------------------------------------------------
// The client keeps `vts` as epoch milliseconds (Date.now()) and 0 means "none".
const vtsIn = z
  .preprocess(
    (v) => (v === 0 || v === "" || v == null ? null : v),
    z.union([z.number().int().positive(), z.string().datetime({ offset: true })]).nullable(),
  )
  .default(null);

// --- partial drafts (owner decision 4A) -------------------------------------
// A draft may be saved half-finished. Every *critical* field is optional: when
// it is absent, null, or whitespace it becomes `null` (the DB column is
// nullable since migration 004). When a value is present it must satisfy the
// exact same type/range as at signing, so garbage can never be stored.
const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const optText = (max: number) => z.preprocess(blankToNull, required(max).nullable()).default(null);
const optInt = (lo: number, hi: number) => z.preprocess(blankToNull, int(lo, hi).nullable()).default(null);
const optDec = (lo: number, hi: number) => z.preprocess(blankToNull, dec(lo, hi).nullable()).default(null);
const optCode = z.preprocess(blankToNull, z.enum(CODE_VALUES).nullable()).default(null);

// --- the report content (client shapes) -------------------------------------
// `signSchema` is the strict contract enforced when the handing-over nurse
// signs. Its required fields are the client's REQ list (src/core.js) minus the
// patient identity (kept on the patient table): dx, code, allergy, the five
// vitals, tasks, call. The DB CHECKs in 004 mirror this as "IS NULL OR valid".
export const signSchema = z
  .object({
    // S
    dx: required(300),
    day: intOrBlank(0, 1000),
    code: z.enum(CODE_VALUES),
    iso: z.enum(ISO_VALUES),
    allergy: required(300), // "NONE" or allergen + reaction
    falls: boolFlag,
    press: boolFlag,
    // B
    hist: text(2000),
    meds: medsSchema,
    lines: linesSchema,
    // A
    hr: int(0, 300),
    bp: int(0, 350),
    rr: int(0, 100),
    spo2: int(0, 100),
    temp: dec(25, 45),
    vts: vtsIn,
    assess: assessmentSchema,
    labs: text(2000),
    // R
    tasks: required(2000),
    call: required(1000),
    reco: recoSchema,
    note: text(500),
  })
  .strict();

// What the client sends while a report is still a DRAFT: same field names and
// same ranges when present, but a blank / absent critical field becomes null.
export const draftSchema = z
  .object({
    dx: optText(300),
    day: intOrBlank(0, 1000),
    code: optCode,
    iso: z.enum(ISO_VALUES).default("لا يوجد"),
    allergy: optText(300),
    falls: boolFlag.default(false),
    press: boolFlag.default(false),
    hist: text(2000).default(""),
    meds: medsSchema.default([]),
    lines: linesSchema.default(emptyLines()),
    hr: optInt(0, 300),
    bp: optInt(0, 350),
    rr: optInt(0, 100),
    spo2: optInt(0, 100),
    temp: optDec(25, 45),
    vts: vtsIn,
    assess: assessmentSchema.default(emptyAssess()),
    labs: text(2000).default(""),
    tasks: optText(2000),
    call: optText(1000),
    reco: recoSchema.default(emptyReco()),
    note: text(500).default(""),
  })
  .strict();

/** The client content as stored (critical fields may be null while a draft). */
export type ReportInput = z.infer<typeof draftSchema>;

export const correctionSchema = z.object({ reason: required(1000) }).strict();
export const addendumSchema = z.object({ text: required(2000) }).strict();
export const loginSchema = z.object({ username: required(64), password: z.string().min(1).max(256) }).strict();
