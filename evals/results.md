# Eval results

2026-12-27 18:18 IST against https://twiggy-genie-nine-self.vercel.app (live)

Run on commit 42e74a5. Two later small changes (how allergy phrases are read, `lib/commerce/safety.ts`, and "no spicy" / "non veg" in `lib/commerce/search.ts`) have their own unit tests; the full run was not repeated because the daily chat limit for test tokens was reached.

| Set | Task success | Constraint violations | Avg tool calls | Latency p50 / p95 per intent | LLM cost |
|---|---|---|---|---|---|
| 40 sample intents | 40/40 | 0 | 2.8 | 5.4s / 8.8s | $0.0464 |
| Extra Hinglish and trap cases | 6/6 | 0 | 4.3 | 6.3s / 19.2s | $0.0141 |

## Failures

None.
