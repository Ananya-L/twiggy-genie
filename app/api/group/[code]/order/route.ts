// Host only: preview, then place with the confirmation id, the same two steps as a normal order.
import { z } from "zod";
import { getDb } from "@/db";
import { placeGroup, previewGroup } from "@/lib/commerce/group";
import { error, readBody } from "@/lib/http";
import { sessionUser } from "@/lib/session";

export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const body = await readBody(request, z.strictObject({ confirmation_id: z.string().max(40).optional() }));
  if ("response" in body) return body.response;
  const { code } = await params;
  const id = body.data.confirmation_id;
  const result = id ? await placeGroup(getDb(), code, userId, id) : await previewGroup(getDb(), code, userId);
  return result.ok ? Response.json(result) : error(409, result.message);
}
