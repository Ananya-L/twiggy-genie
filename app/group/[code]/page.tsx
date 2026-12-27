"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { split } from "@/lib/commerce/split";
import { send } from "../../_ui/api";

type Line = { id: string; member: string; name: string; quantity: number; line_total: number };
type Dish = { dish_id: string; name: string; price: number; veg_type: string; jain_friendly: boolean; allergens: string[] };
type Group = { restaurant_name: string; is_host: boolean; ended: boolean; order_id: string | null; items: Line[]; total: number; menu: Dish[] };
type Preview = { confirmation_id: string; total: number; eta_minutes?: number; address?: string; requires_second_confirmation?: boolean };

const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

// Only to grey out buttons; the server makes the real check.
const fits = (d: Dish, diet: string, allergens: string[]) =>
  (diet === "nonveg" || d.veg_type === "veg" || (diet === "eggetarian" && d.veg_type === "egg")) &&
  (diet !== "jain" || d.jain_friendly) && !d.allergens.some((a) => allergens.includes(a));

export default function GroupOrder() {
  const { code } = useParams<{ code: string }>();
  const [group, setGroup] = useState<Group>();
  const [member, setMember] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => send(`/api/group/${code}`, "GET").then(setGroup).catch((e) => setNote((e as Error).message)), [code]);

  // Friends add from their own phones, so look again every few seconds.
  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setNote("");
    try {
      await work();
    } catch (e) {
      setNote((e as Error).message);
    }
    await load();
    setBusy(false);
  }

  const add = (dish_id: string) => run(async () => {
    if (!member.trim()) throw new Error("Type your name first.");
    await send(`/api/group/${code}`, "POST", { member, diet, allergens, dish_id, quantity: 1 });
    setPreview(undefined);
  });

  const order = (confirmation_id?: string) => run(async () => {
    const data = await send(`/api/group/${code}/order`, "POST", confirmation_id ? { confirmation_id } : {});
    if (data.order_placed) {
      setPreview(undefined);
      setNote(`Order placed. Total ₹${data.total}. Track it under Orders on the home page.`);
    } else if (confirmation_id) {
      setPreview({ ...preview!, confirmation_id: data.confirmation_id, total: data.total });
      setNote("Over the limit, so nothing was ordered yet. Press place once more to confirm.");
    } else setPreview(data);
  });

  if (!group) return <main className="pane"><p className="note" role="status">{note || "Loading…"}</p></main>;

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>Group order · {group.restaurant_name}</h1>
      {group.is_host && !group.ended && (
        <p><button className="small" onClick={() => navigator.clipboard.writeText(location.href).then(() => setNote("Link copied. Send it to your friends."))}>Copy the link to share</button></p>
      )}
      {note && <p className="notice" role="status">{note}</p>}

      <div className="card">
        <h2>So far</h2>
        {!group.items.length && <p className="note">Nothing added yet.</p>}
        {group.items.map((i) => (
          <div className="row" key={i.id}>
            <span><strong>{i.member}</strong>: {i.quantity} × {i.name}</span>
            <span>
              ₹{i.line_total}{" "}
              {group.is_host && !group.ended && (
                <button className="quiet small" disabled={busy} onClick={() => run(async () => { await send(`/api/group/${code}?line=${i.id}`, "DELETE"); setPreview(undefined); })}>Remove</button>
              )}
            </span>
          </div>
        ))}
        <div className="row total"><strong>Total</strong><strong>₹{group.total}</strong></div>
        {split(group.items).length > 1 && (
          <p className="note">Each person&apos;s share: {split(group.items).map((p) => `${p.member} ₹${p.amount}`).join(", ")}</p>
        )}
        {group.is_host && !group.ended && group.items.length > 0 && (
          preview && preview.total === group.total ? (
            <>
              <p className="note">About {preview.eta_minutes} min to {preview.address}.</p>
              {preview.requires_second_confirmation && <p className="rule">Over your limit: placing it needs a second yes.</p>}
              <button className="wide" disabled={busy} onClick={() => order(preview.confirmation_id)}>Place order · ₹{preview.total}</button>
            </>
          ) : <button className="wide" disabled={busy} onClick={() => order()}>Preview the order</button>
        )}
      </div>

      {group.ended ? <p className="note">This group order has ended.</p> : (
        <>
          <h2>Add your dish</h2>
          <div className="filters">
            <input aria-label="Your name" placeholder="Your name" maxLength={30} value={member} onChange={(e) => setMember(e.target.value)} />
            <select aria-label="Your diet" value={diet} onChange={(e) => setDiet(e.target.value)}>
              <option value="veg">Vegetarian</option><option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option>
            </select>
          </div>
          <fieldset className="checks">
            <legend>Your allergies</legend>
            {ALLERGENS.map((a) => (
              <label key={a}>
                <input type="checkbox" checked={allergens.includes(a)} onChange={(e) => setAllergens(e.target.checked ? [...allergens, a] : allergens.filter((x) => x !== a))} />
                {a.replace("_", " ")}
              </label>
            ))}
          </fieldset>
          <ul className="dishes">
            {group.menu.map((d) => {
              const ok = fits(d, diet, allergens);
              return (
                <li key={d.dish_id} className={ok ? "" : "blocked"}>
                  <span className={`mark ${d.veg_type}`} title={d.veg_type} />
                  <div><strong>{d.name}</strong><span className="note">{d.allergens.length ? `has ${d.allergens.join(", ").replace("_", " ")}` : "no listed allergens"}</span></div>
                  <span className="price">₹{d.price}</span>
                  <button className="small" disabled={!ok || busy} onClick={() => add(d.dish_id)}>Add</button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
