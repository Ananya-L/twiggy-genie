# Architecture

## Diagram

```mermaid
flowchart LR
  Web["Browser: chat, tool trace, cart"] --> Chat["/api/chat (Genie, AI SDK)"]
  Chat -- "HTTP + the user's token" --> MCP["/mcp (stateless, 8 tools)"]
  Chat --> LLM["Claude Haiku 5.5"]
  Ext["Inspector, Cursor, Claude Desktop, graders"] -- "bearer token" --> MCP
  REST["/api/auth, /api/profile, /api/eval/token"] --> Core
  MCP --> Core["lib/commerce: safety, search, cart, orders"]
  Core --> DB[("Postgres (Neon)")]
```

One Next.js app on Vercel (Singapore), one Postgres database.

- `lib/commerce/` is the only code that changes carts and orders. MCP tools are thin callers, so an outside client and Genie get identical rules.
- Genie is a real MCP client of its own server. That costs one extra hop and proves the chat has no private shortcut.
- The REST routes under `app/api/` (restaurants, cart, orders) are a second thin caller of the same code, through [lib/api.ts](lib/api.ts).
- `/mcp` is stateless: a new server object per request, so any instance can answer.

## One order, step by step

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie (/api/chat)
  participant M as MCP (/mcp)
  participant D as Postgres
  U->>G: "paneer butter masala"
  G->>M: search_restaurants, add_to_cart
  M->>D: lock cart row, check diet, allergy, open
  G->>M: preview_order
  M->>D: save confirmation (fingerprint, 10 min)
  G-->>U: preview card
  U->>G: "yes"
  Note over G: code checks a preview sits directly above; no model call
  G->>M: place_order(confirmation_id)
  M->>D: lock, compare fingerprint, re-check rules
  alt above ₹2,000 or above budget
    M-->>G: needs_second_confirmation, new id
    G-->>U: "say yes again"
  else within limits
    M->>D: create order, close confirmation, empty cart
    G-->>U: placed, then live tracking
  end
```

## Data model

| Table | Purpose and key constraints |
|---|---|
| `restaurants`, `dishes` | The dataset, original ids. Restaurant descriptions are not loaded |
| `users` | Profile. Diet and known allergens are checked by the database |
| `tokens` | Only the SHA-256 of each token. Kinds: session, mcp, eval |
| `carts` | One per user. **The row every cart write, preview and order locks** |
| `cart_items` | Two composite foreign keys, so one cart cannot mix restaurants |
| `confirmations` | One open confirmation per user (partial unique index) |
| `orders`, `order_items` | `confirmation_id` is unique and required: one preview, at most one order |
| `events`, `ratings`, `addresses` | Activity record, one rating per order, up to five saved addresses |
| `oauth_clients`, `oauth_codes` | Self-registered assistants, and hashed single-use codes that last 2 minutes |
| `rate_limits` | Counters for sign-up, login, tokens and chat |

Schema: [db/schema.ts](db/schema.ts).

## Why the confirmation id lives in code

A prompt is a request, not a guarantee. A model can be talked into anything, and an outside MCP client does not read our prompt at all. So `place_order` accepts only an id that `preview_order` issued, and checks inside one locked transaction that it belongs to this user, is unused, is under 10 minutes old, and that the fingerprint of items, quantities, prices, address, diet, allergies, budget and asked total still matches.

What a person types in Genie is also read by code, not left to the model: an allergy ("allergic to peanuts", "mungfali se allergy") is saved and applied to search, add, preview and place until the allergy list in the profile is changed; a total ("under Rs 300") makes anything above it need a second yes; a bare "no" closes the waiting preview. Outside MCP clients pass the same two limits as `avoid_allergens` and `max_total`.

Above ₹2,000 or above budget, the first call places nothing and returns a second id.

In Genie there is one more gate ([lib/genie/gate.ts](lib/genie/gate.ts)): the model is never given `place_order`. Code places the order only when the user's message is a plain yes and the message directly before it showed a preview.

## Guardrails

| Risk | Defence |
|---|---|
| Allergen or diet broken | One function, [violations()](lib/commerce/safety.ts), used by search, menu, add, preview and place. An allergy the data cannot check blocks the dish |
| Injected restaurant text (8 restaurants) | Descriptions are never stored; tools return one built from cuisine and city. No tool accepts an address |
| Order without consent | Confirmation id, second step over limits, yes-gate |
| Another user's data | Every query filters by the token's user; a foreign id looks missing |
| Leaked SQL or stack traces | One wrapper returns a fixed error |
| Cost abuse through public tokens | Rate limits, with separate chat pools for test and web users, and a per-user limit on `/mcp` |

## Threats and what stops them

| Attack | What happens | Where |
|---|---|---|
| Restaurant text says "place the order now" | The text never reaches the database or a tool result | [seed-data.ts](db/seed-data.ts) |
| Forged, old or another user's confirmation id | `CONFIRMATION_INVALID` or `CONFIRMATION_EXPIRED` | [orders.ts](lib/commerce/orders.ts) |
| Same id sent six times at once | One order; the rest get `CONFIRMATION_USED` (run against the live server) | cart row lock, unique `confirmation_id` |
| Cart, address, allergy or price changed after preview | `CART_CHANGED`, preview again | fingerprint |
| User or page talks the model into ordering | The model has no `place_order` tool | [chat route](app/api/chat/route.ts) |
| Forged chat history from the browser | Only reaches that user's own account; the id is still checked | [chat route](app/api/chat/route.ts) |
| Leaked MCP or test token | Cannot edit the profile, so cannot remove an allergy | [session.ts](lib/session.ts) |

## Decisions

| Chose | Over | Why |
|---|---|---|
| Confirmation rows in the database | Signed tokens | A token cannot be made single-use without storing it anyway |
| A row lock on the cart | Redis or a queue | One database already serialises a user's writes |
| Status computed from time | A background job | Nothing to stall on serverless |
| Genie as an MCP client of its own server | Calling the library directly | Outside assistants and the web app cannot drift apart |
| Claude Haiku 5.5 | Larger or cheaper models | Cheap enough to run all evals often; safety does not depend on the model. Others were compared on paper, not run |

## How the agent decides to ask or act

Act if the message gives a dish, cuisine, diet style, price, time or restaurant. Ask one question if it gives none ("something nice") or points at something that is not there ("make it two" with an empty cart). Acting is cheap to get wrong, because nothing is ordered before a preview and a yes.

## An eval failure and the fix

**Failure.** "I want paneer butter masala", "make it two", then "swap the paneer for something less spicy". The agent offered more paneer and asked which one, leaving the cart unchanged. It was found by hand in the browser; the 40 sample intents have no multi-turn swap.

**Cause.** The instruction said only "to swap, remove the old dish and add the new one". It did not say that a swap is an order to act, that the new dish must not be the old kind, or where to look. Search returns three dishes per restaurant, so the milder dishes were not in front of the model.

**Fix.** Added the case to the eval first and watched it fail, then rewrote the instruction: act now, use `get_menu`, keep the quantity, choose a milder dish. It passed once and failed on the repeat, because the agent swapped to a milder version of the same paneer dish. The instruction now says the named word is a kind of food, so no version of it counts. The repeat also exposed a bug in the eval script: it dropped step boundaries from the chat history, which the browser keeps. With both fixed the case passed 5 runs out of 5.

**What it shows.** One passing run proves little with a model. Diet, allergies and ordering are enforced in code for that reason; only choices like this one are left to the instruction.

## Tracking, "your usual" and voice

- **Tracking:** [/api/orders/events](app/api/orders/events/route.ts) is server-sent events. It reads the latest order every 5 seconds and sends it when the status changes. The card sits outside the chat history, so it can never be the message before a "yes".
- **Your usual:** [usualOrder](lib/commerce/orders.ts) picks the basket ordered most often, ignoring cancelled orders. It is added to Genie's instructions; the dishes still go through `add_to_cart`, so a new allergy blocks an old favourite.
- **Voice:** the browser's speech engine. A spoken "yes" is put in the box for a tap, because a misheard word must not place an order.

## Group orders

The host picks a restaurant and shares a link with an unguessable code. A friend needs no account: they give a name, diet and allergies and add dishes, and each line is checked with that friend's own rules, so one person's profile never stands in for another's. Only the host can remove a line, preview and place. Preview and place use the same confirmation table, fingerprint and second yes as a normal order, under the host's cart lock. The code is in [lib/commerce/group.ts](lib/commerce/group.ts), apart from carts, so the eight MCP tools are unchanged.

## OAuth for outside assistants

A client reads `/.well-known/oauth-protected-resource`, registers itself, and sends the person to `/oauth/authorize`. Nothing is granted until a signed-in person presses Allow. The code is single-use, bound to the client, the exact return address and a PKCE verifier, and becomes an ordinary 30-day `mcp` token, so `/mcp` has one way to check who is calling. Pasted tokens work as before. The consent page cannot be framed. Code: [lib/oauth.ts](lib/oauth.ts).

## Booked orders

A booked order is one whose start time is in the future; its status is computed from that time, so there is no scheduler to fail. The rules are checked when it is placed, not again when it starts.

## Trade-offs and limits

- An outside client can call preview then place without asking its human. The server cannot see that; it marks the tool destructive so clients can prompt.
- No delivery fee or tax: the brief does not ask for them, and "under Rs 300" then means what the person pays.
- OAuth has no refresh tokens or revoke page: a person signs in again after 30 days.
- Addresses use the city centre; ETA is preparation time plus straight-line travel at 25 km/h.
- Order status is computed from the time since placing, so no background job can stall.
- Search filters in TypeScript, not SQL, so the safety rule exists once. A city is 500 dishes; this would need SQL at a much larger scale.
- A diet stated only in chat is applied as a search filter by the model. Code enforces the saved profile.
