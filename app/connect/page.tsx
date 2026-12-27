"use client";
import { useEffect, useState } from "react";
import { send } from "../_ui/api";

const TOOLS = [
  ["search_restaurants", "Find restaurants and dishes that are safe for you"],
  ["get_menu", "One restaurant's menu, with what you may not order"],
  ["add_to_cart", "Add, change or remove a dish"],
  ["view_cart", "See the cart and total"],
  ["preview_order", "Price the cart and get a confirmation id"],
  ["place_order", "Place the previewed order"],
  ["track_order", "Where the order is now"],
  ["cancel_order", "Cancel within two minutes"],
];

/** How to use Twiggy from Claude Desktop, Cursor or any other MCP client. */
export default function Connect() {
  const [origin, setOrigin] = useState("");
  const [token, setToken] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => setOrigin(location.origin), []);

  const make = () => send("/api/auth/mcp-token", "POST").then((d) => setToken(d.token))
    .catch(() => setNote("Sign in on the home page first, then come back."));

  const config = JSON.stringify({
    mcpServers: { twiggy: { command: "npx", args: ["-y", "mcp-remote", `${origin}/mcp`, "--header", `Authorization: Bearer ${token || "YOUR_TOKEN"}`] } },
  }, null, 2);

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>Order from your own assistant</h1>
      <p>Twiggy speaks MCP at <code>{origin}/mcp</code>. Your diet, allergies and budget come with your token, so every assistant follows the same rules.</p>
      <button className="small" onClick={make}>Make my token</button>
      {note && <p className="notice" role="status">{note}</p>}
      <h2>Claude Desktop or Cursor</h2>
      <p className="note">Add this to the client&apos;s MCP settings, then restart it.</p>
      <pre className="code">{config}</pre>
      <button className="quiet small" onClick={() => navigator.clipboard.writeText(config).then(() => setNote("Copied."))}>Copy</button>
      <h2>MCP Inspector</h2>
      <pre className="code">npx @modelcontextprotocol/inspector</pre>
      <p className="note">Choose Streamable HTTP, enter the address above, and set the Authorization header to Bearer followed by your token.</p>
      <h2>The eight tools</h2>
      {TOOLS.map(([name, what]) => <div className="row" key={name}><code>{name}</code><span>{what}</span></div>)}
    </main>
  );
}
