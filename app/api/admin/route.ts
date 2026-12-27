import { getDb } from "@/db";
import { isAdmin, stats } from "@/lib/admin";
import { clientIp, withinLimit } from "@/lib/auth";
import { error } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const db = getDb();
  if (!(await withinLimit(db, `admin:${clientIp(request)}`, 20, 900))) return error(429, "Too many attempts. Try later.");
  if (!isAdmin(request.headers.get("x-admin-key") ?? "")) return error(401, "Wrong key, or the admin screen is not switched on.");
  return Response.json(await stats(db));
}
