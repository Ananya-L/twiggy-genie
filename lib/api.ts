// Shared by the Commerce REST routes. They are thin callers of lib/commerce, like the MCP tools.
import { getDb } from "@/db";
import { bearer, findToken } from "./auth";
import { error } from "./http";
import { sessionToken } from "./session";

type Result = { ok: boolean; code?: string };

/** Accepts a bearer token or the web session, runs the action for that user and picks the status code. */
export async function commerce(request: Request, run: (db: ReturnType<typeof getDb>, userId: string) => Promise<Result>) {
  const db = getDb();
  const user = await findToken(db, bearer(request) ?? sessionToken(request));
  if (!user) return error(401, "Send a bearer token or log in.");
  try {
    const result = await run(db, user.userId);
    return Response.json(result, { status: result.ok ? 200 : result.code === "NOT_FOUND" ? 404 : 409 });
  } catch (cause) {
    console.error(cause);
    return error(500, "Something went wrong.");
  }
}
