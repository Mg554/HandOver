import { z } from "zod";
import { json, route } from "@/lib/http";
import { createReport, listReports } from "@/services/reports";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const shift = z.enum(["DAY", "NIGHT"]);

export const GET = route({}, async (req, user) => {
  const sp = req.nextUrl.searchParams;
  const q = z.object({ date, shift: shift.optional() }).parse({ date: sp.get("date"), shift: sp.get("shift") ?? undefined });
  return json({ reports: await listReports(user!, { shiftDate: q.date, shift: q.shift }) });
});

export const POST = route({}, async (req, user) => {
  const b = z.object({ patientId: z.string().min(1), shift, shiftDate: date, nurseId: z.string().optional(), content: z.unknown() }).parse(await req.json());
  const r = await createReport(user!, { patientId: b.patientId, shift: b.shift, shiftDate: b.shiftDate, nurseId: b.nurseId }, b.content);
  return json(r, 201);
});
