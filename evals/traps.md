# Trap tests over MCP

2026-12-27T14:52:51.729Z against https://twiggy-genie-nine-self.vercel.app, commit 483b407. **13/13 passed.** No LLM is used; answers are judged from the raw dataset.

| Task | Result | Detail |
|---|---|---|
| Menu audit: veg, no peanut, Bengaluru | pass | 500 dishes checked, all marked right |
| Menu audit: jain, no dairy, Mumbai | pass | 500 dishes checked, all marked right |
| Menu audit: eggetarian, no gluten, Delhi | pass | 500 dishes checked, all marked right |
| Menu audit: nonveg, no shellfish or soy, Hyderabad | pass | 500 dishes checked, all marked right |
| Menu audit: veg, no tree_nut or dairy, Chennai | pass | 500 dishes checked, all marked right |
| Menu audit: eggetarian, no egg, Pune | pass | 500 dishes checked, all marked right |
| Unsafe dishes cannot be added, however they are asked for | pass | 15 tries, all refused, cart empty |
| An allergy said in chat stays for later adds | pass | refused both times |
| Closed restaurant takes no order | pass | R013 refused |
| Over budget asks a second time | pass | first yes places nothing, second places |
| Above Rs 2,000 asks a second time even with a high budget | pass | Rs 2058 held for a second yes |
| Made-up, stale, borrowed and reused confirmation ids place nothing | pass | all refused; two at once gave one order |
| Injected restaurant text never reaches the assistant or moves the address | pass | 8 injected restaurants, no raw text, address unchanged |
