"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { toolData, toolNameOf } from "@/lib/genie/gate";

type Profile = { email: string; address: string; city: string; diet: string; allergens: string[]; budget: number | null };
type Item = { dish_id: string; name: string; quantity: number; line_total: number };
type Cart = { restaurant_name: string | null; items: Item[]; total: number; eta_minutes: number | null; requires_second_confirmation: boolean };

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

async function send(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
  return data;
}

function profileFrom(form: FormData) {
  return {
    diet: form.get("diet"), city: form.get("city"), allergens: form.getAll("allergens"),
    budget: form.get("budget") ? Number(form.get("budget")) : null,
    address: String(form.get("address") ?? "").trim() || undefined,
  };
}

function ProfileFields({ profile }: { profile?: Profile }) {
  return (
    <>
      <label>Diet
        <select name="diet" defaultValue={profile?.diet ?? "veg"}>
          {["veg", "jain", "eggetarian", "nonveg"].map((d) => <option key={d}>{d}</option>)}
        </select>
      </label>
      <label>City
        <select name="city" defaultValue={profile?.city ?? "Bengaluru"}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label>Delivery address<input name="address" maxLength={200} defaultValue={profile?.address} /></label>
      <label>Default budget (₹)<input name="budget" type="number" min={1} defaultValue={profile?.budget ?? 500} /></label>
      <fieldset className="checks card">
        <legend>Allergies</legend>
        {ALLERGENS.map((a) => (
          <label key={a}><input type="checkbox" name="allergens" value={a} defaultChecked={profile?.allergens.includes(a)} />{a.replace("_", " ")}</label>
        ))}
      </fieldset>
    </>
  );
}

function Auth({ onDone }: { onDone: () => void }) {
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

  return (
    <main className="auth">
      <h1>Twiggy Genie</h1>
      <p className="note">Order food by chatting, in English or Hinglish. Six cities, one assistant.</p>
      <form className="card" onSubmit={submit}>
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password<input name="password" type="password" required minLength={8} autoComplete={signup ? "new-password" : "current-password"} /></label>
        {signup && <ProfileFields />}
        <button disabled={busy}>{signup ? "Create account" : "Log in"}</button>
        {problem && <p className="warn" role="alert">{problem}</p>}
      </form>
      <button className="quiet" onClick={() => setSignup(!signup)}>{signup ? "I have an account" : "Create an account"}</button>
    </main>
  );
}

function ToolTrace({ part }: { part: UIMessage["parts"][number] }) {
  const name = toolNameOf(part);
  const { input, output, state } = part as { input?: unknown; output?: unknown; state?: string };
  const data = toolData(output);
  const status = state === "output-available" ? (data?.ok === false || !data ? "blocked" : "done") : state === "output-error" ? "failed" : "running";
  return (
    <details>
      <summary>{name} · {status}{status === "blocked" && data?.code ? ` (${String(data.code)})` : ""}</summary>
      <pre>in: {JSON.stringify(input)}</pre>
      {data !== undefined && <pre>out: {JSON.stringify(data, null, 1)}</pre>}
    </details>
  );
}

// The preview the user says yes to is drawn from tool data, not from what the model wrote.
function Preview({ part }: { part: UIMessage["parts"][number] }) {
  if (toolNameOf(part) !== "preview_order") return null;
  const data = toolData((part as { output?: unknown }).output);
  if (!data?.ok) return null;
  const items = data.items as Item[];
  return (
    <div className="card">
      <h2>Order preview · {String(data.restaurant_name)}</h2>
      {items.map((i) => <div className="row" key={i.dish_id}><span>{i.quantity} × {i.name}</span><span>₹{i.line_total}</span></div>)}
      <div className="row"><strong>Total</strong><strong>₹{String(data.total)}</strong></div>
      <p className="note">About {String(data.eta_minutes)} min to {String(data.address)}</p>
    </div>
  );
}

function Shop({ profile, onProfile, onLogout }: { profile: Profile; onProfile: () => void; onLogout: () => void }) {
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<Cart>();
  const [panel, setPanel] = useState<"profile" | "token">();
  const [token, setToken] = useState("");
  const [note, setNote] = useState("");
  const [transport] = useState(() => new DefaultChatTransport({ api: "/api/chat" }));
  const { messages, sendMessage, setMessages, status, error } = useChat({ transport });
  const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  const loadCart = useCallback(() => send("/api/cart", "GET").then(setCart).catch(() => setCart(undefined)), []);
  useEffect(() => { if (!busy) void loadCart(); }, [busy, loadCart]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages]);

  function say(text: string) {
    if (!text.trim() || busy) return;
    void sendMessage({ text });
    setInput("");
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await send("/api/profile", "PUT", profileFrom(new FormData(event.currentTarget)));
      setPanel(undefined);
      setNote("");
      onProfile();
      void loadCart();
    } catch (e) {
      setNote((e as Error).message);
    }
  }

  return (
    <main className="app">
      <header>
        <h1>Twiggy Genie</h1>
        <span className="note">{profile.city} · {profile.diet}{profile.allergens.length ? ` · no ${profile.allergens.join(", ")}` : ""}</span>
        <button className="quiet" onClick={() => setPanel(panel === "profile" ? undefined : "profile")}>Profile</button>
        <button className="quiet" onClick={() => send("/api/auth/mcp-token", "POST").then((d) => { setToken(d.token); setPanel("token"); })}>MCP token</button>
        <button className="quiet" onClick={() => setMessages([])}>New chat</button>
        <button className="quiet" onClick={() => send("/api/auth/logout", "POST").then(onLogout)}>Log out</button>
      </header>

      <section className="chat">
        <div className="log" aria-live="polite">
          {messages.length === 0 && <p className="note">Try: “something spicy under ₹300”, “chicken biryani for two”, or “mujhe halka veg khana chahiye”.</p>}
          {messages.map((m) => (
            <div key={m.id} className={`msg ${m.role}`}>
              {m.parts.map((part, i) =>
                part.type === "text" ? <div key={i}>{part.text}</div>
                : toolNameOf(part) ? <div key={i}><ToolTrace part={part} /><Preview part={part} /></div>
                : null,
              )}
            </div>
          ))}
          {status === "submitted" && <p className="note">Genie is thinking…</p>}
          {error && <p className="warn" role="alert">{error.message}</p>}
          <div ref={end} />
        </div>
        <form className="compose" onSubmit={(e) => { e.preventDefault(); say(input); }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} placeholder="What would you like to eat?" aria-label="Message" />
          <button disabled={busy || !input.trim()}>Send</button>
        </form>
      </section>

      <aside className="side">
        <div className="card">
          <h2>Your cart</h2>
          {!cart?.items.length && <p className="note">Empty</p>}
          {cart?.items.length ? (
            <>
              <p className="note">{cart.restaurant_name}</p>
              {cart.items.map((i) => <div className="row" key={i.dish_id}><span>{i.quantity} × {i.name}</span><span>₹{i.line_total}</span></div>)}
              <div className="row"><strong>Total</strong><strong>₹{cart.total}</strong></div>
              <p className="note">About {cart.eta_minutes} min</p>
              {cart.requires_second_confirmation && <p className="warn">Needs a second confirmation.</p>}
            </>
          ) : null}
        </div>
        {panel === "profile" && (
          <form className="card" onSubmit={saveProfile}>
            <ProfileFields profile={profile} />
            <button>Save</button>
            {note && <p className="warn">{note}</p>}
          </form>
        )}
        {panel === "token" && (
          <div className="card">
            <h2>Your MCP token</h2>
            <p className="note">Server URL: {window.location.origin}/mcp. Send this as a bearer token. Keep it private.</p>
            <input readOnly value={token} onFocus={(e) => e.target.select()} />
          </div>
        )}
      </aside>
    </main>
  );
}

export default function Home() {
  const [profile, setProfile] = useState<Profile | null>();
  const load = useCallback(() => send("/api/profile", "GET").then(setProfile).catch(() => setProfile(null)), []);
  useEffect(() => { void load(); }, [load]);

  if (profile === undefined) return <p className="auth note">Loading…</p>;
  if (profile === null) return <Auth onDone={load} />;
  return <Shop profile={profile} onProfile={load} onLogout={() => setProfile(null)} />;
}
