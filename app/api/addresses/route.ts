import { z } from "zod";
import { getDb } from "@/db";
import { listAddresses, removeAddress, saveAddress, useAddress } from "@/lib/commerce/account";
import { error, readBody } from "@/lib/http";
import { sessionUser } from "@/lib/session";

const text = (max: number) => z.string().transform((s) => s.replace(/\p{C}/gu, "").trim()).pipe(z.string().min(1).max(max));
const change = z.union([
  z.strictObject({ label: text(20), address: text(120), city: z.string().max(30) }),
  z.strictObject({ use: z.string().max(40) }),
  z.strictObject({ remove: z.string().max(40) }),
]);

export async function GET(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  return Response.json({ addresses: await listAddresses(getDb(), userId) });
}

export async function POST(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const body = await readBody(request, change);
  if ("response" in body) return body.response;
  const data = body.data;
  const result = "use" in data ? await useAddress(getDb(), userId, data.use)
    : "remove" in data ? await removeAddress(getDb(), userId, data.remove)
    : await saveAddress(getDb(), userId, data);
  return result.ok ? Response.json(result) : error(409, result.message);
}
