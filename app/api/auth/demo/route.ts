import { getDb } from "@/db";
import { clientIp, createUser, withinLimit } from "@/lib/auth";
import { error } from "@/lib/http";
import { profileColumns, profileSchema } from "@/lib/profile";
import { signIn } from "@/lib/session";

const PEOPLE: Record<string, object> = {
  veg: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
  jain: { diet: "jain", allergens: ["gluten"], city: "Mumbai", budget: 600 },
  nonveg: { diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 800 },
};

// "Try the demo": a new throwaway user each time, so visitors never share a cart and no password is published.
export async function POST(request: Request) {
  const db = getDb();
  if (!(await withinLimit(db, `demo:${clientIp(request)}`, 30, 3600))) return error(429, "Too many demo sessions. Try later.");
  const user = await createUser(db, profileColumns(profileSchema.parse(PEOPLE[new URL(request.url).searchParams.get("as") ?? ""] ?? PEOPLE.veg)));
  return signIn(user.id);
}
