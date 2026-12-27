import { getDb } from "@/db";
import { revokeToken } from "@/lib/auth";
import { sessionToken, signedOut } from "@/lib/session";

export async function POST(request: Request) {
  const token = sessionToken(request);
  if (token) await revokeToken(getDb(), token);
  return signedOut();
}
