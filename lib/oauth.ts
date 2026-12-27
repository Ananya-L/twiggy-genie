// The authorization code flow with PKCE, for MCP clients that cannot paste a token.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/index";
import { oauthClients, oauthCodes } from "../db/schema";
import { createToken } from "./auth";

export const TOKEN_DAYS = 30;
const sha256 = (value: string) => createHash("sha256").update(value).digest();
const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/** https anywhere, plain http only back to the same machine, or an app's own scheme such as cursor:. */
export function safeRedirect(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (value.length > 300 || url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return true;
  if (url.protocol === "http:") return LOOPBACK.includes(url.hostname);
  return !["javascript:", "data:", "file:", "vbscript:", "blob:", "about:", "ws:", "wss:", "ftp:"].includes(url.protocol);
}

export async function registerClient(db: Db, name: string, redirectUris: string[]) {
  const id = `client_${randomBytes(16).toString("base64url")}`;
  await db.insert(oauthClients).values({ id, name, redirectUris });
  return id;
}

/** The client, only when the address it asks to be sent back to is exactly one it registered. */
export async function findClient(db: Db, clientId: string, redirectUri: string) {
  const [client] = await db.select().from(oauthClients).where(eq(oauthClients.id, clientId.slice(0, 80)));
  return client?.redirectUris.includes(redirectUri) ? client : undefined;
}

export async function issueCode(db: Db, values: { clientId: string; userId: string; redirectUri: string; challenge: string }) {
  const code = randomBytes(32).toString("base64url");
  await db.insert(oauthCodes).values({ ...values, hash: sha256(code).toString("hex"), expiresAt: sql`now() + interval '2 minutes'` });
  return code;
}

/** Spends the code. A code works once, for the same client and address, with the matching PKCE verifier. */
export async function exchangeCode(db: Db, input: { code: string; clientId: string; redirectUri: string; verifier: string }) {
  const [row] = await db.update(oauthCodes).set({ usedAt: sql`now()` })
    .where(and(eq(oauthCodes.hash, sha256(input.code).toString("hex")), isNull(oauthCodes.usedAt), gt(oauthCodes.expiresAt, sql`now()`)))
    .returning();
  if (!row || row.clientId !== input.clientId || row.redirectUri !== input.redirectUri) return undefined;
  const expected = Buffer.from(row.challenge);
  const got = Buffer.from(sha256(input.verifier).toString("base64url"));
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return undefined;
  return createToken(db, row.userId, "mcp", new Date(Date.now() + TOKEN_DAYS * 86_400_000));
}

export const OPEN = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, mcp-protocol-version",
};
