import { getDb } from "@/db";
import { activity } from "@/lib/commerce/account";
import { error } from "@/lib/http";
import { sessionUser } from "@/lib/session";

export async function GET(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  return Response.json({ events: await activity(getDb(), userId) });
}
