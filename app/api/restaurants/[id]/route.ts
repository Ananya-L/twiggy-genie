import { commerce } from "@/lib/api";
import { getMenu } from "@/lib/commerce/search";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return commerce(request, (db, userId) => getMenu(db, userId, id));
}
