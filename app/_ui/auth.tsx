import { type FormEvent, useState } from "react";
import { type Profile, send } from "./api";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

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

  async function tryDemo() {
    setBusy(true);
    setProblem("");
    try {
      await send("/api/auth/demo", "POST");
      onDone();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <h1 className="brand">Twiggy Genie</h1>
      <p className="lead">Say what you feel like eating. Genie finds it, checks your diet and allergies, and orders only when you say yes.</p>
      <button disabled={busy} onClick={tryDemo}>Try the demo, no sign-up</button>
      <p className="note center">A fresh test user: vegetarian, peanut allergy, Bengaluru, ₹500 budget.</p>
      <form className="card stack" onSubmit={submit}>
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={8} autoComplete={signup ? "new-password" : "current-password"} /></label>
        {signup && <ProfileFields />}
        <button className="quiet" disabled={busy}>{signup ? "Create account" : "Log in"}</button>
        {problem && <p className="warn" role="alert">{problem}</p>}
      </form>
      <button className="quiet" onClick={() => setSignup(!signup)}>{signup ? "I have an account" : "Create an account"}</button>
      <p className="note center">6 cities · English or Hinglish · type or speak · works from any MCP assistant</p>
    </main>
  );
}
