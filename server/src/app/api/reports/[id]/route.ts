import { z } from "zod";
import { json, route } from "@/lib/http";
import { getReport, updateReport } from "@/services/reports";

type P = { id: string };

export const GET = route<P>({}, async (_req, user, { id }) => json(await getReport(user!, id)));

export const PUT = route<P>({}, async (req, user, { id }) => {
  const b = z.object({ version: z.number().int().positive(), content: z.unknown() }).parse(await req.json());
  return json(await updateReport(user!, id, b.version, b.content));
});
