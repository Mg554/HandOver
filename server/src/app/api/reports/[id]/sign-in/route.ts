import { json, route } from "@/lib/http";
import { signIn } from "@/services/reports";

export const POST = route<{ id: string }>({}, async (_req, user, { id }) => json(await signIn(user!, id)));
