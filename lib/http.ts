import { z } from "zod";

export const error = (status: number, message: string) => Response.json({ error: message }, { status });

/** Reads a small JSON body and checks it. Returns a ready error response when it is wrong. */
export async function readBody<T extends z.ZodType>(request: Request, schema: T): Promise<{ data: z.output<T> } | { response: Response }> {
  if (!request.headers.get("content-type")?.includes("application/json")) return { response: error(415, "Send JSON.") };
  const text = await request.text();
  if (text.length > 10_000) return { response: error(413, "Body too large.") };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { response: error(400, "Invalid JSON.") };
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { data: parsed.data };
  return { response: error(400, parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ")) };
}
