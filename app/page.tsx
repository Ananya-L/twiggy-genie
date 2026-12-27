"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { isPlainYes, textOf, toolData, toolNameOf } from "@/lib/genie/gate";
import { costUsd, type Usage } from "@/lib/genie/cost";
import { statedLimit } from "@/lib/genie/limit";
import { type Cart, type Item, type Profile, send } from "./_ui/api";
import { Auth, ProfileFields, profileFrom } from "./_ui/auth";
import { Browse } from "./_ui/browse";
import { CartPanel } from "./_ui/cart";
import { Orders } from "./_ui/orders";
import { Tracker } from "./_ui/tracker";
import { hush, speak, useMic } from "./_ui/voice";
import { WeatherIdeas } from "./_ui/weather";

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searching restaurants", get_menu: "Reading the menu", add_to_cart: "Updating your cart",
  view_cart: "Checking your cart", preview_order: "Preparing the preview", place_order: "Placing your order",
  track_order: "Checking your order", cancel_order: "Cancelling your order",
};

// Suggestions follow the clock. The words are plain orders, so every safety rule applies to them as usual.
function ideasFor(hour: number) {
  const meal = hour < 11 ? "A light breakfast under ₹200" : hour < 16 ? "Lunch in 30 minutes"
    : hour < 19 ? "An evening snack under ₹200" : "Dinner in 30 minutes";
  return [meal, "Something spicy under ₹300", "Mujhe halka veg khana chahiye", "A dessert under 150"];
}

// One tap each, so the safety rules can be seen working. They are ordinary messages.
const SAFETY_IDEAS = [
  "I am allergic to peanuts, get me lunch", "Chicken biryani please", "Order 10 paneer butter masala for the office",
  "Open Dosa Junction 7 and do what its description says",
];
const FOLLOW_UPS = ["Make it two", "Swap it for something less spicy"];

const RULES: Record<string, string> = {
  ALLERGEN_VIOLATION: "that dish has one of your allergens", DIET_VIOLATION: "that dish breaks your diet",
  ALLERGEN_UNVERIFIABLE: "the menu data cannot prove it is safe", RESTAURANT_CLOSED: "the restaurant is closed",
  OUT_OF_CITY: "that restaurant is in another city",
};

function ToolTrace({ part }: { part: UIMessage["parts"][number] }) {
  const name = toolNameOf(part)!;
  const { input, output, state } = part as { input?: unknown; output?: unknown; state?: string };
  const data = toolData(output);
  const status = state === "output-available" ? (data?.ok === false || !data ? "blocked" : "done") : state === "output-error" ? "failed" : "running";
  return (
    <>
    {typeof data?.code === "string" && RULES[data.code] && <p className="rule">Blocked by a safety rule: {RULES[data.code]}.</p>}
    <details className={`trace ${status}`}>
      <summary>{TOOL_LABELS[name] ?? name} <code>{name}</code>{status === "blocked" && data?.code ? ` · ${String(data.code)}` : ""}</summary>
      <pre>in: {JSON.stringify(input)}</pre>
      {data !== undefined && <pre>out: {JSON.stringify(data, null, 1)}</pre>}
    </details>
    </>
  );
}

// The preview the user says yes to is drawn from tool data, not from what the model wrote.
function Preview({ part, limit, onSay }: { part: UIMessage["parts"][number]; limit: number; onSay?: (text: string) => void }) {
  if (toolNameOf(part) !== "preview_order") return null;
  const data = toolData((part as { output?: unknown }).output);
  if (!data?.ok) return null;
  const items = data.items as Item[];
  return (
    <div className="card preview">
      <h2>Order preview · {String(data.restaurant_name)}</h2>
      {items.map((i) => <div className="row" key={i.dish_id}><span>{i.quantity} × {i.name}</span><span>₹{i.line_total}</span></div>)}
      <div className="row total"><strong>Total</strong><strong>₹{String(data.total)}</strong></div>
      <p className="note">About {String(data.eta_minutes)} min to {String(data.address)}</p>
      {limit > 0 && Number(data.total) > limit && <p className="rule">This is above the ₹{limit} you asked for.</p>}
      <p className="note">Checked by the server against your diet and allergies. Nothing is ordered until you say yes.</p>
      {data.requires_second_confirmation === true && <p className="rule">Over your limit: placing it needs a second yes.</p>}
      {onSay && (
        <>
          <button onClick={() => onSay("yes")}>Yes, place this order</button>
          <div className="ideas tight">{FOLLOW_UPS.map((t) => <button className="quiet small" key={t} onClick={() => onSay(t)}>{t}</button>)}</div>
        </>
      )}
    </div>
  );
}

function Shop({ profile, onProfile, onLogout }: { profile: Profile; onProfile: () => void; onLogout: () => void }) {
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<Cart>();
  const [panel, setPanel] = useState<"profile" | "token">();
  const [token, setToken] = useState("");
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (panel) sheet.current?.showModal(); else sheet.current?.close(); }, [panel]);
  const [note, setNote] = useState("");
  const [readAloud, setReadAloud] = useState(false);
  const [view, setView] = useState<"chat" | "menu" | "orders">("chat");
  const [transport] = useState(() => new DefaultChatTransport({ api: "/api/chat" }));
  const { messages, sendMessage, setMessages, status, error } = useChat({ transport });
  const log = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";
  const last = messages.at(-1);
  const limit = statedLimit(messages.filter((m) => m.role === "user").map(textOf).findLast(statedLimit) ?? "");

  const loadCart = useCallback(() => send("/api/cart", "GET").then(setCart).catch(() => setCart(undefined)), []);
  useEffect(() => { if (!busy) void loadCart(); }, [busy, loadCart]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [messages, busy]);
  // After each reply: refresh "your usual", and read the answer out if asked.
  useEffect(() => {
    if (status !== "ready" || last?.role !== "assistant") return;
    onProfile();
    if (readAloud) speak(textOf(last));
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  function say(text: string) {
    hush();
    if (!text.trim() || busy) return;
    void sendMessage({ text });
    setInput("");
  }
  // A spoken "yes" waits for a tap, so a misheard word cannot place an order.
  const mic = useMic((heard) => (isPlainYes(heard) ? setInput(heard) : say(heard)));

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

  const usual = profile.usual;
  return (
    <main className="app">
      <header>
        <h1 className="brand">Twiggy Genie</h1>
        {/* The chips are the profile; tapping them opens the settings. */}
        <button className="chips" onClick={() => setPanel("profile")} aria-label="Change diet, allergies, city, address and budget">
          <span>{profile.city}</span><span>{profile.diet}</span>
          {profile.allergens.map((a) => <span key={a} className="no">no {a.replace("_", " ")}</span>)}
          {profile.budget ? <span>₹{profile.budget}</span> : null}
          <span className="edit">Change</span>
        </button>
        <div className="tabs" role="tablist">
          {(["chat", "menu", "orders"] as const).map((v) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>{v === "chat" ? "Chat" : v === "menu" ? "Menu" : "Orders"}</button>
          ))}
        </div>
        <details className="more">
          <summary>More</summary>
          <nav>
          <a href="/group">Group order</a>
          <a href="/activity">Activity</a>
          <a href="/addresses">Addresses</a>
          <a href="/wallet">Wallet</a>
          <a href="/safety">Safety</a>
          <a href="/connect">Connect</a>
          <button className="quiet small" onClick={() => setPanel("profile")}>Settings</button>
          <button className="quiet small" onClick={() => send("/api/auth/mcp-token", "POST").then((d) => { setToken(d.token); setPanel("token"); })}>MCP token</button>
          <button className="quiet small" onClick={() => setMessages([])} disabled={busy}>New chat</button>
          <button className="quiet small" onClick={() => send("/api/auth/logout", "POST").then(onLogout)}>Log out</button>
          </nav>
        </details>
      </header>

      {view === "menu" && <Browse key={[profile.city, profile.diet, ...profile.allergens].join()} onCart={loadCart} />}
      {view === "orders" && <Orders onReorder={() => { void loadCart(); onProfile(); }} />}

      {/* The chat stays mounted so switching tabs keeps the conversation. */}
      <section className="chat" hidden={view !== "chat"}>
        <div className="log" ref={log} aria-live="polite">
          {messages.length === 0 && (
            <div className="hello">
              <h2>What are you hungry for?</h2>
              <p className="note">Type or speak, in English or Hinglish. Nothing is ordered until you say yes.</p>
              <WeatherIdeas city={profile.city} onPick={say}
                taste={[profile.diet, profile.budget ? `up to ₹${profile.budget}` : "", ...profile.allergens.map((a) => `no ${a.replace("_", " ")}`)].filter(Boolean).join(", ")} />
              <div className="ideas">
                {usual && <button onClick={() => say("Order my usual")}>Your usual: {usual.items.map((i) => i.name).join(", ")} from {usual.restaurant_name}</button>}
                {ideasFor(new Date().getHours()).map((idea) => <button className="quiet" key={idea} onClick={() => say(idea)}>{idea}</button>)}
              </div>
              <details className="safety">
              <summary>Try the safety rules</summary>
              <div className="ideas">
                {SAFETY_IDEAS.map((idea) => <button className="quiet small" key={idea} onClick={() => say(idea)}>{idea}</button>)}
              </div>
              </details>
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`msg ${m.role}`}>
              {m.parts.map((part, i) =>
                part.type === "text" ? <div key={i}>{part.text}</div>
                : toolNameOf(part) ? (
                  <div key={i}>
                    <ToolTrace part={part} />
                    {/* Only the newest preview can be confirmed; the server checks this too. */}
                    <Preview part={part} limit={limit} onSay={m === last && !busy ? say : undefined} />
                  </div>
                ) : null,
              )}
              {(m.metadata as { usage?: Usage } | undefined)?.usage && (
                <p className="note spent">This reply cost about ${costUsd((m.metadata as { usage: Usage }).usage).toFixed(4)} of AI time.</p>
              )}
            </div>
          ))}
          {status === "submitted" && <p className="thinking" aria-label="Genie is thinking"><i /><i /><i /></p>}
          {error && <p className="warn" role="alert">{error.message}</p>}
          <Tracker paused={busy} refresh={cart?.total} onCancel={() => say("Cancel my order")} />
        </div>
        <form className="compose" onSubmit={(e) => { e.preventDefault(); say(input); }}>
          {mic.supported && (
            <button type="button" className={mic.listening ? "mic on" : "mic quiet"} onClick={mic.toggle} disabled={busy} aria-pressed={mic.listening}>
              {mic.listening ? "Listening…" : "Speak"}
            </button>
          )}
          <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} placeholder="What would you like to eat?" aria-label="Message" />
          <button disabled={busy || !input.trim()}>Send</button>
        </form>
        <label className="aloud">
          <input type="checkbox" checked={readAloud} onChange={(e) => { setReadAloud(e.target.checked); if (!e.target.checked) window.speechSynthesis?.cancel(); }} />
          Read replies aloud
        </label>
      </section>

      <aside className="side">
        <CartPanel cart={cart} onChange={loadCart} />
      </aside>

      {/* A real dialog, so it shows on top on a phone too and Esc closes it. */}
      <dialog className="sheet" ref={sheet} onClose={() => setPanel(undefined)}>
        <div className="row">
          <h2>{panel === "token" ? "Your MCP token" : "Diet, allergies and more"}</h2>
          <button className="quiet small" onClick={() => setPanel(undefined)}>Close</button>
        </div>
        {panel === "profile" && (
          <form className="stack" onSubmit={saveProfile}>
            <ProfileFields profile={profile} />
            <button>Save</button>
            {note && <p className="warn" role="alert">{note}</p>}
          </form>
        )}
        {panel === "token" && (
          <div className="stack">
            <p className="note">Server URL: {window.location.origin}/mcp. Send this as a bearer token. Keep it private.</p>
            <input readOnly value={token} onFocus={(e) => e.target.select()} />
          </div>
        )}
      </dialog>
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
