import { json, route } from "@/lib/http";
import { correctionSchema } from "@/lib/schemas";
import { returnForCorrection } from "@/services/reports";

export const POST = route<{ id: string }>({}, async (req, user, { id }) => {
  const b = correctionSchema.parse(await req.json());
  return json(await returnForCorrection(user!, id, b.reason));
});
