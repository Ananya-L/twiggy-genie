import dynamic from "next/dynamic";
import { type FormEvent, useEffect, useState } from "react";
import { type Profile, send } from "./api";

const Hero3D = dynamic(() => import("./hero3d"), { ssr: false, loading: () => <div className="scene" /> });

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
const PEOPLE = [
  ["veg", "Vegetarian, peanut allergy", "Bengaluru, ₹500 budget"],
  ["jain", "Jain, no gluten", "Mumbai, ₹600 budget"],
  ["nonveg", "Non-veg, no shellfish", "Chennai, ₹800 budget"],
];
const STEPS = ["Placed", "Accepted", "Preparing", "On the way", "Delivered"];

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

// A picture of the real screens, drawn with the same styles the app uses.
function ProductPreview() {
  return (
    <div className="frame" role="img" aria-label="An order preview asking for a second yes, and live tracking">
      <p className="bubble">Paneer butter masala, make it two</p>
      <div className="card bill">
        <h3>Order preview, Dosa Co 25</h3>
        <div className="row"><span>2 × Paneer Butter Masala</span><span>₹818</span></div>
        <div className="row total"><strong>Total</strong><strong>₹818</strong></div>
        <p className="rule">Over your ₹500 budget: placing it needs a second yes.</p>
      </div>
      <div className="card tracker">
        <div className="row"><strong>Order preparing</strong><span className="note">About 19 min</span></div>
        <ol className="steps">{STEPS.map((s, i) => <li key={s} className={i < 3 ? "on" : ""}>{s}</li>)}</ol>
      </div>
    </div>
  );
}

export function Auth({ onDone }: { onDone: () => void }) {
  const [signup, setSignup] = useState(false);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  async function enter(path: string, body?: unknown) {
    setBusy(true);
    setProblem("");
    try {
      await send(path, "POST", body);
      onDone();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const login = { email: form.get("email"), password: form.get("password") };
    void enter(signup ? "/api/auth/signup" : "/api/auth/login", signup ? { ...login, ...profileFrom(form) } : login);
  }

  return (
    <div className="landing">
      <main>
      <div className="leaf">
      <div className="top">
        <span className="brand">Twiggy Genie</span>
        <a href="#connect">Use your own assistant</a>
        <a href="#login" className="pill">Log in</a>
      </div>

        <section className="hero">
          <div className="pitch">
            <h1>Say what you want to eat. It orders only when you say yes.</h1>
            <p className="lead">120 restaurants in 6 cities, by chat or voice, in English or Hinglish. Your diet and allergies are checked by the server, not left to the model.</p>
            <p className="kicker">Try without signing up. Pick one:</p>
            <div className="people">
              {PEOPLE.map(([as, name, about]) => (
                <button key={as} className="person" disabled={busy} onClick={() => enter(`/api/auth/demo?as=${as}`)}><strong>{name}</strong><span>{about}</span><em>Try now</em></button>
              ))}
            </div>
            {problem && <p className="warn" role="alert">{problem}</p>}
          </div>
          <Hero3D />
        </section>
      </div>

        <section className="band">
          <div>
            <h2>You see the order before it exists</h2>
            <p>Every order starts as a preview drawn from the server&apos;s data. Above ₹2,000 or above your budget it asks twice.</p>
            <ul className="facts">
              <li><strong>Allergies are hard rules</strong>A dish with your allergen cannot be added.</li>
              <li><strong>Menu text is never obeyed</strong>Instructions hidden in restaurant data do not reach the assistant.</li>
              <li><strong>Live tracking</strong>Cancel while the kitchen has not started.</li>
            </ul>
          </div>
          <ProductPreview />
        </section>

        <section className="band" id="connect">
          <div>
            <h2>Order from Claude, Cursor or any MCP client</h2>
            <p>The same eight tools this site uses. Get a test token, then add the server.</p>
          </div>
          <pre className="code">{`POST ${origin}/api/eval/token
{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}

MCP server: ${origin}/mcp
Header:     Authorization: Bearer <token>`}</pre>
        </section>

        <section className="signin" id="login">
          <h2>{signup ? "Create your account" : "Or log in to your own account"}</h2>
          <form className="card stack" onSubmit={submit}>
            <label>Email<input name="email" type="email" required autoComplete="email" /></label>
            <label>Password<input name="password" type="password" required minLength={8} autoComplete={signup ? "new-password" : "current-password"} /></label>
            {signup && <ProfileFields />}
            <button disabled={busy}>{signup ? "Create account" : "Log in"}</button>
          </form>
          <button className="quiet" onClick={() => setSignup(!signup)}>{signup ? "I have an account" : "Create an account"}</button>
        </section>
      </main>
    </div>
  );
}
