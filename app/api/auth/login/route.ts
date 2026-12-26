import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { checkPassword, clientIp, withinLimit } from "@/lib/auth";
import { error, readBody } from "@/lib/http";
import { signIn } from "@/lib/session";

const schema = z.object({ email: z.string().max(200), password: z.string().max(100) });

export async function POST(request: Request) {
  const db = getDb();
  if (!(await withinLimit(db, `login:${clientIp(request)}`, 30, 900))) return error(429, "Too many attempts. Try later.");
  const body = await readBody(request, schema);
  if ("response" in body) return body.response;
  const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${body.data.email.toLowerCase()}`);
  // The same answer for a wrong email and a wrong password.
  if (!user?.passwordHash || !(await checkPassword(body.data.password, user.passwordHash))) {
    return error(401, "Wrong email or password.");
  }
  return signIn(user.id);
}
