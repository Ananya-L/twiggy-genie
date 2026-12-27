import { type FormEvent, useState } from "react";
import { type Profile, send } from "./api";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

const PEOPLE = [
  ["veg", "Vegetarian, peanut allergy", "Bengaluru · ₹500"],
  ["jain", "Jain, no gluten", "Mumbai · ₹600"],
  ["nonveg", "Non-veg, no shellfish", "Chennai · ₹800"],
];

export function profileFrom(form: FormData) {
  return {
    diet: form.get("diet"), city: form.get("city"), allergens: form.getAll("allergens"),
    budget: form.get("budget") ? Number(form.get("budget")) : null,
    address: String(form.get("address") ?? "").trim() || undefined,
  };
}

export function ProfileFields({ profile }: { profile?: Profile }) {
  return (
    <>
      <div className="two">
        <label>Diet
          <select name="diet" defaultValue={profile?.diet ?? "veg"}>
            {["veg", "jain", "eggetarian", "nonveg"].map((d) => <option key={d}>{d}</option>)}
          </select>
        </label>
        <label>City
          <select name="city" defaultValue={profile?.city ?? "Bengaluru"}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
      </div>
      <label>Delivery address<input name="address" maxLength={200} defaultValue={profile?.address} placeholder="City centre if left empty" /></label>
      <label>Default budget (₹)<input name="budget" type="number" min={1} defaultValue={profile?.budget ?? 500} /></label>
      <fieldset className="checks">
        <legend>Allergies</legend>
        {ALLERGENS.map((a) => (
          <label key={a}><input type="checkbox" name="allergens" value={a} defaultChecked={profile?.allergens.includes(a)} />{a.replace("_", " ")}</label>
        ))}
      </fieldset>
    </>
  );
}

export function Auth({ onDone }: { onDone: () => void }) {
  const [signup, setSignup] = useState(false);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const login = { email: form.get("email"), password: form.get("password") };
    setBusy(true);
    setProblem("");
    try {
      await send(signup ? "/api/auth/signup" : "/api/auth/login", "POST", signup ? { ...login, ...profileFrom(form) } : login);
      onDone();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function tryDemo(as: string) {
    setBusy(true);
    setProblem("");
    try {
      await send(`/api/auth/demo?as=${as}`, "POST");
      onDone();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="landing">
      <section className="pitch">
        <h1 className="brand">Twiggy Genie</h1>
        <p className="headline">Say what you want to eat. It orders only when you say yes.</p>
        <p className="lead">Search 120 restaurants in 6 cities by chat or voice, in English or Hinglish. Your diet and allergies are checked by the server, not left to the model.</p>
        <ul className="facts">
          <li><strong>Safe by code</strong>No dish with your allergen or against your diet can be added.</li>
          <li><strong>Two yeses above ₹2,000</strong>Every order needs a preview first.</li>
          <li><strong>Live tracking</strong>Status updates arrive in the chat.</li>
        </ul>
        <div className="card mcp">
          <h2>Use it from your own assistant</h2>
          <p className="note">Add this MCP server in Claude, Cursor or Inspector with a bearer token.</p>
          <code>{typeof window === "undefined" ? "" : window.location.origin}/mcp</code>
          <p className="note">Token: POST /api/eval/token, or “MCP token” after you sign in.</p>
        </div>
      </section>
      <section className="door">
        <div className="card stack">
          <h2>Try it now, no sign-up</h2>
          {PEOPLE.map(([as, name, about]) => (
            <button key={as} className="person" disabled={busy} onClick={() => tryDemo(as)}><strong>{name}</strong><span>{about}</span></button>
          ))}
        </div>
        <form className="card stack" onSubmit={submit}>
          <h2>{signup ? "Create your account" : "Or log in"}</h2>
          <label>Email<input name="email" type="email" required autoComplete="email" /></label>
          <label>Password<input name="password" type="password" required minLength={8} autoComplete={signup ? "new-password" : "current-password"} /></label>
          {signup && <ProfileFields />}
          <button className="quiet" disabled={busy}>{signup ? "Create account" : "Log in"}</button>
          {problem && <p className="warn" role="alert">{problem}</p>}
        </form>
        <button className="quiet" onClick={() => setSignup(!signup)}>{signup ? "I have an account" : "Create an account"}</button>
      </section>
    </main>
  );
}
