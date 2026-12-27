// A machine-readable description of the REST API. Request bodies come from the same schemas the routes check.
import { z } from "zod";
import { inputs } from "@/lib/mcp/schemas";
import { profileSchema } from "@/lib/profile";

export const dynamic = "force-dynamic";

const body = (schema: z.ZodType) => ({ required: true, content: { "application/json": { schema: z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) } } });
const op = (summary: string, extra: object = {}) => ({ summary, responses: { 200: { description: "OK" }, 401: { description: "Sign in first" }, 409: { description: "Refused by a rule" } }, ...extra });
const id = [{ name: "id", in: "path", required: true, schema: { type: "string" } }];

export function GET(request: Request) {
  return Response.json({
    openapi: "3.1.0",
    info: { title: "Twiggy Commerce API", version: "1.0.0" },
    servers: [{ url: new URL(request.url).origin }],
    components: { securitySchemes: { token: { type: "http", scheme: "bearer" } } },
    security: [{ token: [] }],
    paths: {
      "/api/eval/token": { post: op("Make a fresh test user and get a bearer token", { security: [], requestBody: body(profileSchema) }) },
      "/api/restaurants": { get: op("Search restaurants and dishes safe for you") },
      "/api/restaurants/{id}": { get: op("One restaurant's menu", { parameters: id }) },
      "/api/cart": { get: op("View the cart") },
      "/api/cart/items": { post: op("Add, change or remove a dish", { requestBody: body(inputs.add_to_cart) }) },
      "/api/orders/preview": { post: op("Price the cart and get a confirmation id") },
      "/api/orders": { get: op("Your orders"), post: op("Place the previewed order", { requestBody: body(inputs.place_order) }) },
      "/api/orders/{id}": { get: op("Where an order is", { parameters: id }) },
      "/api/orders/{id}/cancel": { post: op("Cancel an order", { parameters: id }) },
    },
  });
}
