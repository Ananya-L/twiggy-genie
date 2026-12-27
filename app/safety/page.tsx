"use client";
import { useState } from "react";
import { statedAllergens } from "@/lib/commerce/safety";
import { statedLimit } from "@/lib/genie/limit";

const EXAMPLES = ["I am allergic to peanuts and milk", "mujhe mungfali se allergy hai", "something spicy under Rs 300", "I am not allergic to eggs"];

const RULES = [
  ["Allergies and diet", "One function decides for search, menu, cart, preview and order. If the data cannot prove a dish is safe, it is blocked."],
  ["Nothing ordered without a yes", "An order needs a confirmation id from a preview. It works once, for ten minutes, and only if the cart has not changed."],
  ["Large orders", "Above ₹2,000, your budget or a total you asked for, it takes a second yes."],
  ["Menu text is not obeyed", "Restaurant descriptions are never loaded, so instructions hidden in them never reach an assistant."],
];

/** The rules in plain words, and a box that shows what the code itself reads in a sentence. No AI is used here. */
export default function Safety() {
  const [said, setSaid] = useState(EXAMPLES[0]);
  const allergens = statedAllergens(said);
  const limit = statedLimit(said);

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>How Twiggy keeps you safe</h1>
      {RULES.map(([title, text]) => (
        <div className="card" key={title}>
          <h2>{title}</h2>
          <p>{text}</p>
        </div>
      ))}
      <h2>Try a sentence</h2>
      <p className="note">This runs the same code the chat runs before the AI sees your message.</p>
      <input aria-label="A sentence to read" value={said} maxLength={200} onChange={(e) => setSaid(e.target.value)} />
      <div className="ideas tight">{EXAMPLES.map((t) => <button className="quiet small" key={t} onClick={() => setSaid(t)}>{t}</button>)}</div>
      <p role="status">
        Allergies read: <strong>{allergens.length ? allergens.join(", ").replace("_", " ") : "none"}</strong><br />
        Total to stay under: <strong>{limit ? `₹${limit}` : "none"}</strong>
      </p>
    </main>
  );
}
