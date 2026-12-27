import { OPEN } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const { origin } = new URL(request.url);
  return Response.json({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ["header"] }, { headers: OPEN });
}

export const OPTIONS = () => new Response(null, { status: 204, headers: OPEN });
