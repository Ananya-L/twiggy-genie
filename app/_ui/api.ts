export type Item = { dish_id: string; name: string; quantity: number; line_total: number };
export type Cart = { restaurant_name: string | null; items: Item[]; total: number; eta_minutes: number | null; requires_second_confirmation: boolean };
export type Profile = {
  email: string; address: string; city: string; diet: string; allergens: string[]; budget: number | null;
  usual?: { restaurant_name: string; items: { dish_id: string; name: string; quantity: number }[] };
};

export async function send(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
  return data;
}
