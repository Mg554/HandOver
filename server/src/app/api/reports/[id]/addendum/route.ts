import { json, route } from "@/lib/http";
import { addendumSchema } from "@/lib/schemas";
import { addAddendum } from "@/services/reports";

export const POST = route<{ id: string }>({}, async (req, user, { id }) => {
  const b = addendumSchema.parse(await req.json());
  return json(await addAddendum(user!, id, b.text), 201);
});
