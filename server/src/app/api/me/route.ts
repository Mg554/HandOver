import { json, route } from "@/lib/http";

export const GET = route({}, async (_req, user) => json({ user }));
