import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Db } from "../../db/index";
import { addToCart, viewCart } from "../commerce/cart";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "../commerce/orders";
import { getMenu, searchRestaurants } from "../commerce/search";
import { inputs, outputs } from "./schemas";

async function reply(run: () => Promise<{ ok: boolean }>) {
  try {
    const result = await run();
    const content = [{ type: "text" as const, text: JSON.stringify(result) }];
    // Clients check structured data against the success schema, so blocks travel as text only.
    return result.ok ? { content, structuredContent: result as Record<string, unknown> } : { content, isError: true };
  } catch (error) {
    console.error(error);
    const internal = { ok: false, code: "INTERNAL", message: "Something went wrong. Try again." };
    return { content: [{ type: "text" as const, text: JSON.stringify(internal) }], isError: true };
  }
}

const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

/** A new server for each request, bound to one user. No tool takes a user id or an address. */
export function createMcpServer(db: Db, userId: string) {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });
  const tool = <N extends keyof typeof inputs>(name: N) => ({ inputSchema: inputs[name], outputSchema: outputs[name] });

  server.registerTool("search_restaurants", {
    ...tool("search_restaurants"), annotations: READ,
    description: "Find restaurants and dishes that are safe for this user. Results already respect their diet and allergies.",
  }, (a) => reply(() => searchRestaurants(db, userId, {
    query: a.query, cuisine: a.cuisine, diet: a.veg && a.diet !== "jain" ? "veg" : a.diet, maxPrice: a.max_price,
    minRating: a.min_rating, maxEtaMinutes: a.max_eta_minutes, minSpice: a.min_spice, maxSpice: a.max_spice,
    excludeAllergens: a.exclude_allergens, city: a.city, openNow: a.open_now,
  })));

  server.registerTool("get_menu", {
    ...tool("get_menu"), annotations: READ,
    description: "Full menu of one restaurant. Each dish says whether this user may order it.",
  }, (a) => reply(() => getMenu(db, userId, a.restaurant_id)));

  server.registerTool("add_to_cart", {
    ...tool("add_to_cart"), annotations: WRITE,
    description: "Add a dish, change its quantity (mode set) or remove it (set 0). Blocks dishes that break diet or allergies.",
  }, (a) => reply(() => addToCart(db, userId, {
    dishId: a.dish_id, quantity: a.quantity, mode: a.mode, replaceCart: a.replace_cart, avoidAllergens: a.avoid_allergens,
  })));

  server.registerTool("view_cart", { ...tool("view_cart"), annotations: READ, description: "The current cart and total." },
    () => reply(() => viewCart(db, userId)));

  server.registerTool("preview_order", {
    ...tool("preview_order"), annotations: WRITE,
    description: "Price the cart and get a confirmation_id (valid 10 minutes). Show the preview to the user and wait for a yes.",
  }, () => reply(() => previewOrder(db, userId)));

  server.registerTool("place_order", {
    ...tool("place_order"), annotations: DESTRUCTIVE,
    description: "Place the previewed order. Call only after the user said yes to that preview. Orders above Rs 2000 or above budget need a second yes.",
  }, (a) => reply(() => placeOrder(db, userId, a.confirmation_id)));

  server.registerTool("track_order", { ...tool("track_order"), annotations: READ, description: "Status of an order." },
    (a) => reply(() => trackOrder(db, userId, a.order_id)));

  server.registerTool("cancel_order", {
    ...tool("cancel_order"), annotations: DESTRUCTIVE,
    description: "Cancel an order. Possible for 2 minutes after placing, until preparation starts.",
  }, (a) => reply(() => cancelOrder(db, userId, a.order_id)));

  return server;
}
