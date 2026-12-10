# Pantry

Oskar's household stock, recipe and weekly dinner app, at pantry.oskarlevinson.co. Used by Oskar and his partner.
He chose no login. Keep the API capped (`ai_calls_per_day`) and the site noindex. Read README.md for how it works and deploys.

- Same stack as the finance app: PHP 8.1+ with SQLite on netcup shared hosting (no long-running server),
  vanilla JS, no build step, no dependencies.
- Look (changed 9 Dec 2026, Oskar did not want it to resemble his portfolio): light, cool-neutral and editorial, inspired by
  thekitchn.com, kitchenlab.se, bobo.store and saltbook.co. Neutral #FAFAFA body with #F2F1EF secondary surfaces, blue-black ink, slate-blue accent,
  Newsreader headlines (free stand-in for Saltbook's Martina Plantijn, which is paid), Figtree body. No photos: type and colour only. Light only.
- The page's Content-Security-Policy blocks inline styles and scripts: no `style=""` attributes or `<style>` in markup
  (set widths from JS via the CSSOM), no inline handlers.
- The Anthropic API key lives only in server-side config.php. The browser never sees it. Everything from Claude is
  cleaned in `Ai::clean*` and shown for review before it changes stock; nothing the AI says is trusted as stock.
- Ingredient matching is deliberately conservative (`Inv::key`, `Inv::ALIASES`): same name after lowercasing,
  singularising and a short alias list. A near miss shows up as "need X" instead of being guessed.
- Language (9 Dec 2026): Swedish by default, English via More > Language; one household setting (`meta.lang`), not per phone.
  The interface is written in English and translated at render time by `public/js/i18n.js` (exact strings + patterns); a new
  UI string needs an entry there. While the language is Swedish, `Inv::SV` aliases Swedish names onto the canonical English
  keys (nötfärs = minced beef), so Swedish and English stock/recipes match each other; in English mode that table is off
  and the stock keys are recomputed. Starter recipes exist in both languages (`Seed::localise` swaps untouched ones in place).
  Claude is told to answer in the household language. Metric only (g, kg, ml, dl, l, msk/tsk = tbsp/tsp, °C).
- Spices and anything without a tracked amount are have / don't-have. Units: g, kg, ml, dl, l, tbsp, tsp, pieces;
  anything else (cloves, bunch) counts as "present is enough".
- Public demo (9 Dec 2026): `scripts/build-demo.sh` + `src/Demo.php`, published inside the portfolio repo at site/pantry-app/ (the portfolio deploy empties its web root, so the demo ships with it). Private copy per visitor, no AI key, noindex. Rebuild it after app changes. The build adds the portfolio's Umami counting (page view + first visit per tab, `scripts/demo-analytics.js`; same opt-out as the site). Live check (9 Dec 2026): oskarlevinson.co is served through nginx and ignores `Header` lines from .htaccess, so the demo's CSP, noindex and referrer headers are not sent there (the meta robots tag still is); Rewrite and Require rules do work.
- Recipe import (Cook > Import) takes pasted text or a CSV file (header row Title, URL, Portions, Minutes, Ingredients separated by |; URL goes into the note as "Source: ..."); CSV imports start with nothing ticked and have a title filter (Dec 2026). Saving goes through POST /recipes/bulk (40 per request, one transaction, titles already saved are skipped); the Cook tab's /suggest sends cards only (id, title, time), not full recipes, because 1000 recipes made it 1.8 MB.
- Safety and scale (9 Dec 2026, after a 500-recipe import broke the Cook tab): `src/Backup.php` snapshots the database without cron (daily on first request, and before bulk changes; data/backups/, last 14 + 10; More shows the latest). Imports carry a `recipes.batch` id and can be undone from More (editing a recipe takes it out of its batch). Design envelope: one household, about 2 000 recipes, 1 000 stock items; `/suggest` sends at most 60 cards, `/recipes?brief=1` has no ingredients or steps, and a test seeds 1 000 recipes against payload budgets. Test a bulk feature with the volume it will really meet, and open the screens afterwards, not only the import itself.
- Offline and sync: `public/sw.js` (network first, saved copy when offline, reads only) and a change counter (`GET /api/rev`, header `X-Pantry-Rev`) that the open app polls so one phone sees the other's changes. Neither runs in the demo. Shopping-list writes made offline (add, got it, remove; `public/js/queue.js`) wait in localStorage with an id (`X-Op-Id`, table `ops`, same transaction as the change) and are sent when back online; every other write is refused offline (Dec 2026).
- Amounts (Dec 2026): `public/js/amount.js` is the one reader of ingredient lines (ca, ranges = larger end, fractions, cl/hg converted, cm, kvist; "ev ..." or "... (valfritt)" -> `opt: true`). More > Check amounts re-reads saved recipes (`repairIngredient`, `POST /recipes/amounts`, backup first, keeps the import batch). Optional ingredients (`opt`): shown as "optional", never missing, never on the shopping list, not consumed when cooking (`Inv::evaluate/take/consume`, `Api::shopping`). `formatLine` writes a line for the editor and must read back as the same ingredient (round-trip test). Change the reader and its test (`tests/amount.test.mjs`) together.
- Tests: `npm test` (amount reader, queue, API) and `npm run test:ui` (Playwright; translations of every screen in Swedish, offline, sync, import undo; CI installs Playwright). A new UI string without a Swedish entry fails `test:ui`.
- Demo automation: the `demo` job in the deploy workflow rebuilds the demo into osklev/portfolio after each deploy. It needs the secret `PORTFOLIO_TOKEN` (fine-grained token, portfolio repo, Contents read and write) and only warns until Oskar adds it; before that, rebuild by hand as above.
- Icons (10 Dec 2026): a cupboard with the door ajar, white on slate blue #3d5f94 (Oskar's pick; the old basket was not a pantry). Edit `icons/*.svg` and run `scripts/make-icons.sh`; `public/favicon.svg` is a simpler hand-drawn variant for tab size. A phone keeps the icon from when the shortcut was added, so it has to be re-added to see a change.
- Never commit config.php or data/.
- `npm test` starts the real app on a throwaway database with a fake AI service (tests/fake-ai.php).
