import { getDb } from "@/db";
import { createToken } from "@/lib/auth";
import { error } from "@/lib/http";
import { sessionUser } from "@/lib/session";

// A token for an outside MCP client such as Claude Desktop or Cursor.
export async function POST(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  return Response.json({ token: await createToken(getDb(), userId, "mcp", new Date("2027-03-01T00:00:00Z")) });
}
