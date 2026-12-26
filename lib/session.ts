import { getDb } from "@/db";
import { createToken, findToken, SESSION_DAYS } from "./auth";

const NAME = "tg_session";

export const sessionToken = (request: Request) =>
  new RegExp(`(?:^|;\\s*)${NAME}=([^;]+)`).exec(request.headers.get("cookie") ?? "")?.[1];

/** The signed-in web user, or undefined. Only session tokens count, so MCP tokens cannot edit a profile. */
export async function sessionUser(request: Request) {
  const row = await findToken(getDb(), sessionToken(request));
  return row?.kind === "session" ? row.userId : undefined;
}

const cookie = (value: string, maxAge: number) =>
  `${NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

export async function signIn(userId: string) {
  const seconds = SESSION_DAYS * 86_400;
  const token = await createToken(getDb(), userId, "session", new Date(Date.now() + seconds * 1000));
  return Response.json({ ok: true }, { headers: { "set-cookie": cookie(token, seconds) } });
}

export const signedOut = () => Response.json({ ok: true }, { headers: { "set-cookie": cookie("", 0) } });
