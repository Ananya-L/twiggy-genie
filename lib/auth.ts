import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt, sql } from "drizzle-orm";
import type { Db } from "../db/index";
import { carts, rateLimits, tokens, users, type TOKEN_KINDS } from "../db/schema";

type Kind = (typeof TOKEN_KINDS)[number];
const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export const SESSION_DAYS = 7;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt, 32)).toString("hex")}`;
}

export async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await derive(password, Buffer.from(salt, "hex"), 32), Buffer.from(hash, "hex"));
}

/** Only the hash is stored, so a database leak does not leak usable tokens. */
export async function createToken(db: Db, userId: string, kind: Kind, expiresAt: Date) {
  const token = `tg_${randomBytes(32).toString("base64url")}`;
  await db.insert(tokens).values({ hash: sha256(token), userId, kind, expiresAt });
  return token;
}

export async function findToken(db: Db, token: string | undefined) {
  if (!token || token.length > 200) return undefined;
  const [row] = await db.select({ userId: tokens.userId, kind: tokens.kind }).from(tokens)
    .where(and(eq(tokens.hash, sha256(token)), gt(tokens.expiresAt, sql`now()`)));
  return row;
}

export async function revokeToken(db: Db, token: string) {
  await db.delete(tokens).where(eq(tokens.hash, sha256(token)));
}

/** True when an insert hit a unique index. Drizzle keeps the Postgres error as the cause. */
export const isDuplicate = (e: unknown) => (e as { cause?: { code?: string } }).cause?.code === "23505";

export const bearer = (request: Request) => /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];

/** A user and their cart row are always created together. */
export function createUser(db: Db, values: typeof users.$inferInsert) {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values(values).returning();
    await tx.insert(carts).values({ userId: user.id });
    return user;
  });
}

export async function withinLimit(db: Db, key: string, limit: number, windowSeconds: number) {
  const windowStart = new Date(Math.floor(Date.now() / (windowSeconds * 1000)) * windowSeconds * 1000);
  const [row] = await db.insert(rateLimits).values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({ target: [rateLimits.key, rateLimits.windowStart], set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count });
  return row.count <= limit;
}

/** Vercel sets x-forwarded-for itself, so a caller cannot choose it there. */
export const clientIp = (request: Request) => request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
