import { useCallback, useEffect, useState } from "react";
import { send } from "./api";

type Restaurant = { restaurant_id: string; name: string; cuisine: string; rating: number; eta_minutes: number; is_open: boolean; price_band: number };
type Dish = { dish_id: string; name: string; price: number; spice_level: number; veg_type: string; rating: number; allowed: boolean; blocked_reasons: string[] };

const CUISINES = ["Biryani", "Chinese", "Desserts", "Healthy", "North Indian", "Seafood", "South Indian", "Street Food"];

const why = (reason: string) =>
  reason.startsWith("allergen:") ? `has ${reason.slice(9).replace("_", " ")}`
  : reason.startsWith("diet:") ? `not ${reason.slice(5)}`
  : reason === "restaurant_closed" ? "closed now" : reason === "out_of_city" ? "other city" : "cannot verify your allergy";

/** Restaurants and menus through the Commerce REST API, the same rules as the chat. */
export function Browse({ onCart }: { onCart: () => void }) {
  const [filters, setFilters] = useState({ query: "", cuisine: "", max_price: "", min_rating: "" });
  const [list, setList] = useState<Restaurant[]>();
  const [menu, setMenu] = useState<{ restaurant_id: string; name: string; dishes: Dish[] }>();
  const [note, setNote] = useState("");
  const [replace, setReplace] = useState<string>();
  // Favourites are kept in this browser only.
  const [stars, setStars] = useState<string[]>([]);
  useEffect(() => {
    try { setStars(JSON.parse(localStorage.getItem("twiggy-favourites") ?? "[]")); } catch { /* storage is off or damaged */ }
  }, []);
  function star(id: string) {
    const next = stars.includes(id) ? stars.filter((s) => s !== id) : [...stars, id];
    setStars(next);
    try { localStorage.setItem("twiggy-favourites", JSON.stringify(next)); } catch { /* storage is off */ }
  }

  useEffect(() => {
    const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    const wait = setTimeout(() => {
      send(`/api/restaurants?${query}`, "GET").then((d) => setList(d.restaurants)).catch((e) => setNote((e as Error).message));
    }, 250);
    return () => clearTimeout(wait);
  }, [filters]);

  const open = useCallback((id: string) => {
    setNote("");
    send(`/api/restaurants/${id}`, "GET").then(setMenu).catch((e) => setNote((e as Error).message));
  }, []);

  async function add(dishId: string, replaceCart = false) {
    // Not send(): a refused add comes back with a message that should be shown.
    const res = await fetch("/api/cart/items", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ dish_id: dishId, replace_cart: replaceCart }),
    });
    const data = await res.json().catch(() => ({}));
    setReplace(data.code === "CART_HAS_OTHER_RESTAURANT" ? dishId : undefined);
    setNote(data.ok ? "Added to your cart." : (data.message ?? data.error ?? "Could not add that."));
    if (data.ok) onCart();
  }

  const set = (key: keyof typeof filters) => (e: { target: { value: string } }) => { setMenu(undefined); setFilters({ ...filters, [key]: e.target.value }); };

  return (
    <section className="pane">
      <div className="filters">
        <input aria-label="Search dishes or restaurants" placeholder="Search dishes or restaurants" value={filters.query} onChange={set("query")} maxLength={100} />
        <select aria-label="Cuisine" value={filters.cuisine} onChange={set("cuisine")}>
          <option value="">All cuisines</option>{CUISINES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select aria-label="Highest dish price" value={filters.max_price} onChange={set("max_price")}>
          <option value="">Any price</option>{[150, 250, 400].map((p) => <option key={p} value={p}>Under ₹{p}</option>)}
        </select>
        <select aria-label="Lowest rating" value={filters.min_rating} onChange={set("min_rating")}>
          <option value="">Any rating</option>{[4, 4.5].map((r) => <option key={r} value={r}>{r}+ stars</option>)}
        </select>
      </div>

      {note && (
        <p className="notice" role="status">
          {note} {replace && <button className="small" onClick={() => add(replace, true)}>Empty the cart and add this</button>}
        </p>
      )}

      {menu ? (
        <>
          <button className="quiet small back" onClick={() => setMenu(undefined)}>Back to restaurants</button>
          <h2 className="title">{menu.name}</h2>
          <ul className="dishes">
            {menu.dishes.map((d) => (
              <li key={d.dish_id} className={d.allowed ? "" : "blocked"}>
                <span className={`mark ${d.veg_type}`} title={d.veg_type} />
                <div><strong>{d.name}</strong><span className="note">{d.rating} stars, spice {d.spice_level}/5{d.allowed ? "" : `, ${d.blocked_reasons.map(why).join(", ")}`}</span></div>
                <span className="price">₹{d.price}</span>
                <button className="small" disabled={!d.allowed} onClick={() => add(d.dish_id)}>Add</button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          {!list && <p className="note">Loading restaurants…</p>}
          {list?.length === 0 && <p className="note">Nothing safe for you matches these filters. Try removing one.</p>}
          <div className="places">
            {list && [...list].sort((a, b) => Number(stars.includes(b.restaurant_id)) - Number(stars.includes(a.restaurant_id))).map((r) => (
              <div key={r.restaurant_id} className="starred">
                <button className="place" onClick={() => open(r.restaurant_id)}>
                  <strong>{r.name}</strong>
                  <span>{r.cuisine}</span>
                  <span className="note">{r.rating} stars, {r.eta_minutes} min, {"₹".repeat(r.price_band)}{r.is_open ? "" : ", closed"}</span>
                </button>
                <button className="star" aria-pressed={stars.includes(r.restaurant_id)} aria-label={`Favourite ${r.name}`} onClick={() => star(r.restaurant_id)}>
                  {stars.includes(r.restaurant_id) ? "★" : "☆"}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
