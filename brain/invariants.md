# Twiggy Genie invariants

Break one of these and the grader can place an unsafe or unwanted order. Source plan: `plans/twiggy-genie.md`.

## The five hardest invariants

1. **No order without its own yes-able preview.** Every order points to one confirmation of the same user that was open and unexpired when used. One confirmation gives at most one order.
2. **What was previewed is what is ordered.** At placing time, the fingerprint of cart, prices, address, diet, allergens and budget equals the one stored at preview.
3. **Over the limit needs two steps.** An order above Rs 2,000 or above budget points to a stage-2 confirmation. In Genie, each stage has its own yes to that exact id.
4. **No unsafe dish is ever ordered.** Every ordered dish passes `violations` against profile and cart allergies, checked under the lock. Anything the data cannot prove safe is blocked.
5. **One user, one restaurant, one open confirmation.** Every read and write is filtered by the token's user; the last two are database constraints.

Rules 1, 2, 3 and "one open confirmation" were checked on a small model of the confirmation flow: 15,005 states, every step order up to 9 steps, no violation. Removing any one of five protections made it fail. This checks the design, not the code; the tests cover the code.

## If you change this, recheck that

| Change | Can silently break |
|---|---|
| Cart fields | Fingerprint (2). A new field that affects safety or price must be in it |
| When the cart is cleared | Chat-stated allergies (4) and double ordering (1) |
| Profile fields or who can edit them | Fingerprint (2), safety (4). Only web sessions edit profiles |
| Budget or the Rs 2,000 constant | Stage-2 rule in both preview and place (3) |
| Confirmation output shape | Genie's yes-gate reads the id from it (1, 3) |
| Order timings | Cancel window, tracking stream, contract test |
| Alias table | Search, menu, cart and the eval scorer's separate copy (4) |

### Rules in code

1. **One safety function** `violations(profile, dish)`: used by search, menu, add, preview and place. Search loads one city's dishes and filters in TypeScript, so the rule is never written a second time in SQL.
   - veg = veg only. eggetarian = veg or egg. jain = veg and `jain_friendly`. nonveg = all.
   - Allergen words normalise at the edge: lower case, singular, one alias table (wheat, maida, rava to gluten; milk, lactose, paneer, ghee to dairy; groundnut to peanut; cashew, almond, kaju to tree_nut; prawn, shrimp, crab to shellfish; soya, tofu to soy; nuts to peanut + tree_nut; seafood to shellfish + fish). "none" and blanks are dropped.
   - `fish` has no tag in the data, so it matches the dish name. **Any other unknown word blocks** with `ALLERGEN_UNVERIFIABLE`: the data cannot prove a dish safe. The web form offers only known allergens.
   - An allergy stated only in chat goes in `avoid_allergens` on `add_to_cart` and is saved on the cart. Search, menu, add, preview and place all apply it from then on. It can add limits, never remove them. It is saved before the dish check and kept even when that dish is blocked. It clears only when an order is placed, not when the cart is empty, because a swap empties the cart for a moment.
2. **What blocks where:**

   | | add_to_cart | preview_order | place_order |
   |---|---|---|---|
   | Diet or allergen | block | block | block |
   | Closed restaurant | block | block | block |
   | Outside the user's city | warn | block | block |
   | Over budget or over Rs 2,000 | **never blocks**, reports the total | allows, flags it | stage 2 |

   Lowering a quantity or removing a dish is always allowed.
3. **`place_order` takes only `confirmation_id`.** One transaction: lock the user's cart row; check owner, expiry, still open, and fingerprint; re-check the table above; close the confirmation; create the order; clear the cart. The fingerprint covers items, quantities, prices, address, diet, allergens (profile and cart) and budget, so any change after the preview needs a new preview. Expiry (10 min) uses the database clock.
4. **All cart writes, profile edits, preview and place take the same cart-row lock,** and read the cart only after they hold it. A new preview closes the previous one.
5. **Second confirmation** when total is above Rs 2,000 (exactly 2,000 passes) **or** above the budget. The first `place_order` creates no order, closes stage 1 and returns `status: needs_second_confirmation, order_placed: false, order_id: null`, the reasons, a stage-2 `confirmation_id`, and "No order was placed. Ask the user and wait for a new yes." Preview already shows `requires_second_confirmation` and the reasons. A used id always fails; the error includes the existing order id, so a client that lost the reply can recover.
6. **Genie's yes-gate, also in code.**
   - The confirmation id is taken from the **assistant message directly before** the user's reply. If that message showed no preview, "yes" places nothing. This stops a late "yes" to another question from placing an old order.
   - On a plain yes, code runs `place_order` with exactly that id as the first step, then removes the tool for the rest of the turn. In every other turn the model does not have the tool.
   - A stage-2 id therefore needs its own yes. A double-click sends the stage-1 id twice, so it cannot approve stage 2.
7. **Order status is a function of time**, not a job. Seconds since placing: PLACED 0 to 20, ACCEPTED 20 to 120, PREPARING 120 to 210, OUT_FOR_DELIVERY 210 to 300, then DELIVERED. No cron. Cancel works for the first 120 seconds, checked in the same SQL update; cancelling twice returns the same cancelled order.
8. **ETA** = longest dish prep in the cart + haversine distance at 25 km/h. Address coordinates are the city centre (`shortcut:` no geocoding).
9. **Total = sum of items.** No delivery fee or tax, so "under Rs 300" means what the user pays.

### Untrusted text and secrets

- Restaurant descriptions are rebuilt from cuisine and city. Seeding fails if any restaurant or dish name has characters or length outside a strict pattern.
- Allergen words and addresses from users are length-limited and stripped of control characters. They reach the model only as JSON data in tool results, never inside the system prompt.
- One wrapper around all eight handlers logs unexpected errors on the server and returns `INTERNAL` with fixed text. The SDK otherwise sends the raw message, which could hold SQL. Our own errors never echo input.
- Model output renders as plain text: no HTML, links or images.
- `/mcp` reads only the `Authorization` header, never cookies. It answers 401 before parsing the body. `mcp` and `eval` tokens cannot edit the profile, so a leaked one cannot remove an allergy.
- Genie calls `/mcp` at a fixed `APP_URL`, never the request's Host header, which could send the user's token to another site.
- Another user's order or confirmation returns the same "not found" as a missing one.
- Chat history comes from the browser and can be forged, but only against the sender's own account. It is validated and size-limited. The id read from it must still pass every check in rule 3.
