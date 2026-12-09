# Pantry

A small web app for two adults and a baby: what is in the fridge, freezer, pantry and spice rack, what to cook
from it, a plan for the week's dinners, and a shopping list of only the gaps.

Live at `pantry.oskarlevinson.co` (password protected, one shared password).

## How it works

- **Stock** lives in four places (fridge, freezer, pantry, spices). Fresh and bulk items have an amount and an
  optional use-by date. Spices and staples are just "have it".
- **Adding stock:** type it ("2 eggs", "500 g flour", "cumin, paprika"), photograph a grocery receipt or a shelf, or
  paste e-receipt text. Claude reads the photo on the server; you review and edit every line before it is saved.
- **Cook:** every recipe is scored against the stock (how much of it you have, plus a bonus for using things that
  expire within four days). "Ask Claude" invents new dinners from the stock; they stay suggestions until you save
  or plan them.
- **Plan:** fills the empty days of the next week, one recipe per day, simulating the stock after each dinner so
  the week uses things up instead of needing the same item twice. "Plan with Claude" asks for new dinners first.
- **Shop:** adds up what the planned (not yet cooked) dinners need, subtracts the stock, and lists the rest.
  "Got it" puts the item into stock. Add your own lines too.
- **Cooked it:** takes the used amounts out of the stock, earliest use-by first.
- Amounts are estimates. When the shelf and the app disagree, fix the item (tap it in Stock).
- Starter recipes (including massaman curry and boeuf bourguignon) have rough amounts: edit them to how you cook.

## Develop

```sh
cp config.example.php config.php   # put a password hash and, optionally, an API key in it
npm run dev                        # http://127.0.0.1:8081
npm test                           # starts the app on a throwaway database with a fake AI service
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
     `PANTRY_PASSWORD` (the shared login), and `ANTHROPIC_API_KEY` (for photos and AI recipes).
   - Variables: `PANTRY_APP_DIR` (for example `pantry`), `PANTRY_URL` (`https://pantry.oskarlevinson.co`),
     and `NETCUP_PORT` if it isn't 22.
4. Run the workflow (Actions, Test and deploy to netcup, Run workflow).

**Cost and limits:** each photo or idea request is one API call, capped at 60 a day (`ai_calls_per_day`).
**Backups:** More, Download a backup (JSON), or copy `data/pantry.db` from the server.
