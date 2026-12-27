import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { clientIp, createUser, hashPassword, isDuplicate, withinLimit } from "@/lib/auth";
import { error, readBody } from "@/lib/http";
import { profileColumns, profileSchema } from "@/lib/profile";
import { signIn } from "@/lib/session";

const taken = () => error(409, "That email is already registered.");

const schema = profileSchema.extend({
  email: z.email().max(200).transform((v) => v.toLowerCase()),
  password: z.string().min(8).max(100),
});

export async function POST(request: Request) {
  const db = getDb();
  if (!(await withinLimit(db, `signup:${clientIp(request)}`, 20, 3600))) return error(429, "Too many sign-ups. Try later.");
  const body = await readBody(request, schema);
  if ("response" in body) return body.response;
  const [existing] = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${body.data.email}`);
  if (existing) return taken();
  const passwordHash = await hashPassword(body.data.password);
  try {
    const user = await createUser(db, { ...profileColumns(body.data), email: body.data.email, passwordHash });
    return signIn(user.id);
  } catch (e) {
    // Another sign-up with this email landed after the check above.
    if (isDuplicate(e)) return taken();
    throw e;
  }
}
