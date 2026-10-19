import { z } from "zod";
import { json, route } from "@/lib/http";
import { signOut } from "@/services/reports";

export const POST = route<{ id: string }>({}, async (req, user, { id }) => {
  const b = z.object({ version: z.number().int().positive() }).parse(await req.json());
  return json(await signOut(user!, id, b.version));
});
