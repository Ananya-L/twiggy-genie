import { signedOut } from "@/lib/session";

export async function POST() {
  return signedOut();
}
