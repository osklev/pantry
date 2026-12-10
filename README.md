# Pantry

A small web app for two adults and a baby: what is in the fridge, freezer, pantry and spice rack, what to cook
from it, a plan for the week's dinners, and a shopping list of only the gaps.

Live at `pantry.oskarlevinson.co`. **There is no login**: anyone who has the address can use it. It is kept out of search
engines (`noindex`) and Claude requests are capped per day, but treat the address as private.

## How it works

- **Stock** lives in four places (fridge, freezer, pantry, spices). Fresh and bulk items have an amount and an
  optional use-by date. Spices and staples are just "have it".
- **Adding stock:** type it ("2 eggs", "500 g flour", "cumin, paprika"), photograph a grocery receipt or a shelf, or
  paste e-receipt text. Claude reads the photo on the server; you review and edit every line before it is saved.
- **Cook:** every recipe is scored against the stock (how much of it you have, plus a bonus for using things that
  expire within four days). "Ask Claude" invents new dinners from the stock; they stay suggestions until you save
  or plan them. "Not this one" throws a suggestion away and asks for another.
- **Cook with only a few ingredients:** type e.g. "ground beef" under "Cook with only these". Your saved recipes are
  filtered to those that use it, and Claude is asked for recipes built around it. The rest of your stock is only
  optional, and whatever else is needed goes on the shopping list. Recipes from Claude that ignore the ingredient are dropped.
- **Plan:** 5 dinners a week (change under More), no fixed days: cook them in any order. "Plan from my recipes" fills
  the empty slots, simulating the stock after each dinner so the week uses things up. "Plan with Claude" asks for
  new dinners first. Don't like one? The replace button swaps it for another of your recipes or a fresh idea.
  "Start a new week" clears the plan.
- **Shop:** adds up what the planned (not yet cooked) dinners need, subtracts the stock, and lists the rest.
  "Got it" puts the item into stock. Add your own lines too.
- **Cooked it:** takes the used amounts out of the stock, earliest use-by first.
- Amounts are estimates. When the shelf and the app disagree, fix the item (tap it in Stock).
- Starter recipes (including massaman curry and boeuf bourguignon) have rough amounts: edit them to how you cook.

## Public demo

`scripts/build-demo.sh <folder>` builds a demo that visitors can try without a login, for example into
`portfolio/site/pantry-app/` (published at `oskarlevinson.co/pantry-app/` by the portfolio's own deploy). It is the same
app with `'demo' => true` in its `config.php`: every visitor gets a private, English sample household (a cookie picks
the copy; copies are deleted after a day without use; at most 400 copies, 15 new ones per address per hour, 1.5 MB each).
There is never an Anthropic key in the demo, so photo reading and Claude ideas are off. "Reset demo" starts over.
The sample data is in `src/Demo.php`. After changing the app, rebuild the demo and push the portfolio again.

## Develop

```sh
cp config.example.php config.php   # optionally put an API key in it
npm run dev                        # http://127.0.0.1:8081
npm test                           # amount reader, offline queue, then the app on a throwaway database with a fake AI service
npm i --no-save playwright && npx playwright install chromium && npm run test:ui   # browser checks, also run in CI
```

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`: tests, then upload to netcup over SSH. Code is replaced;
`data/` (the database) is never touched.

One-time setup:

1. **netcup:** add the subdomain `pantry.oskarlevinson.co` with document root `<app folder>/public` (for example
   `pantry/public`). PHP 8.1 or newer with `pdo_sqlite` and `curl`, and Let's Encrypt for the subdomain.
2. **DNS (iwantmyname):** point `pantry` at the same server as the main site.
3. **GitHub, this repo, Settings, Secrets and variables, Actions:**
   - Secrets: `NETCUP_HOST`, `NETCUP_USER`, `NETCUP_SSH_KEY`, `NETCUP_KNOWN_HOSTS` (same values as the finance repo),
     and `ANTHROPIC_API_KEY` (for photos and AI recipes).
   - Variables: `PANTRY_APP_DIR` (for example `pantry`), `PANTRY_URL` (`https://pantry.oskarlevinson.co`),
     and `NETCUP_PORT` if it isn't 22.
4. Run the workflow (Actions, Test and deploy to netcup, Run workflow).

**Cost and limits:** each photo or idea request is one API call, capped at 60 a day (`ai_calls_per_day`).
**Backups:** automatic, no cron needed. The first request of each day saves a snapshot of the database in `data/backups/`
(`daily-YYYY-MM-DD.db`, the last 14 are kept), and a bulk change (import, undo import, clear the plan, switch language) saves one
first (`before-…db`, the last 10, at most one per kind every 10 minutes). More shows when the latest one was made. You can still
download a JSON copy from More.
*Restore:* in the netcup file manager (or SFTP), open the app folder, then `data/backups/`, download the snapshot you want, and put
it in `data/` as `pantry.db` (keep the old `pantry.db` aside first). Snapshots are normal SQLite files.

**Undo an import:** every import is saved as one batch. More lists the latest imports with Undo, which removes that batch
(recipes you have edited since, and any in this week's plan, stay).

**Offline and two phones:** `public/sw.js` saves the app and the last answer of every list, so the app opens in a shop basement and
says it is showing the saved copy. On the Shop tab you can still add a line, tick one off ("Got it") and remove one: those
changes wait in the phone's storage (`public/js/queue.js`, shown with a count in the bar) and are sent in order when it is back
online. Each carries an id (`X-Op-Id`) that the server records in the same transaction (table `ops`), so a change whose answer got
lost is not applied twice; ticking a line the other phone already ticked adds no stock. Every other change is refused offline with
a message. While the app is open it asks for a change counter (`GET /api/rev`, header `X-Pantry-Rev`) every 15 seconds and redraws
when the other phone changed something, unless a sheet is open or a field is being typed in.

**Amounts:** `public/js/amount.js` reads an ingredient line ("ca 2 dl", "1-2 msk", "½ tsk", "1 1/2 dl", "5 cl", "2 x 400 g",
"en nypa", "ev 1 tsk x"). A range counts as its larger end, cl and hg become ml and g. More > Check amounts reads the saved
recipes again with it and fixes lines the first reader got wrong (after a backup; recipes stay in their import).

**Optional ingredients:** a line that starts with "ev" (or ends with "(valfritt)") is saved with `opt: true`. It shows as "optional"
in the recipe, never counts as missing (so it doesn't change "all in stock" or the ranking), stays off the shopping list, and is
not taken from stock when you cook. The recipe editor writes it back as "ev …".

**Size envelope:** built for one household (two people) and up to about 2 000 recipes and 1 000 stock items. Cook gets only the
60 best matches, the recipe list is sent without ingredients and steps, and the tests fail if 1 000 recipes make those payloads grow.

**Demo:** `scripts/build-demo.sh` is run automatically after each deploy by the `demo` job in the workflow, which puts the result in
the portfolio repo (that deploys it). It needs one secret in this repo: `PORTFOLIO_TOKEN`, a fine-grained personal access token with
access to `osklev/portfolio` only and the permission *Contents: Read and write* (GitHub, your profile, Settings, Developer settings,
Personal access tokens, Fine-grained tokens). Without it the job only warns, and the demo can still be rebuilt by hand.

## Icons

`public/favicon.svg` (tab size, drawn by hand and kept simple) and the home-screen icons `public/icon-*.png` show a cupboard with its
door ajar and jars on the shelves. The PNGs are made from `icons/app-icon.svg` and `icons/app-icon-maskable.svg` by
`scripts/make-icons.sh` (needs `rsvg-convert`; the PNGs are committed). They are full-bleed squares on purpose: the phone rounds
the corners itself. A phone keeps the icon it had when "Add to Home Screen" was used, so after a change remove the shortcut and add it again.
