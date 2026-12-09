// Interface language. The app is written in English; Swedish is applied to everything it puts on the page.
// Text nodes, placeholders, aria-labels and titles are translated as they appear (exact strings first, then patterns
// for strings with numbers or names in them). User content is never in the table, so it passes through untouched.

let current = (() => { try { return localStorage.getItem('pantry-lang') || 'sv'; } catch { return 'sv'; } })();

export const lang = () => current;
export function setLang(l) {
  current = l === 'en' ? 'en' : 'sv';
  try { localStorage.setItem('pantry-lang', current); } catch { /* private mode */ }
  document.documentElement.lang = current;
}
export const locale = () => (current === 'sv' ? 'sv-SE' : 'en-GB');

const UNIT_SV = { tbsp: 'msk', tsp: 'tsk', pinch: 'nypa', pack: 'förp', clove: ['klyfta', 'klyftor'], bunch: ['knippe', 'knippen'], can: ['burk', 'burkar'], slice: ['skiva', 'skivor'], sprig: ['kvist', 'kvistar'], handful: ['näve', 'nävar'] };
/** How a unit is written on screen. Stored units stay as they are (tbsp, clove ...). */
export function uLabel(unit, qty) {
  if (current !== 'sv' || !unit) return unit || '';
  const u = UNIT_SV[unit];
  if (!u) return unit === 'pcs' ? 'st' : unit;
  return Array.isArray(u) ? (qty != null && Number(qty) !== 1 ? u[1] : u[0]) : u;
}

const D = {
  // shell and tabs
  'Loading…': 'Laddar…', Stock: 'Lager', Cook: 'Recept', Plan: 'Plan', Shop: 'Handla', More: 'Mer', Main: 'Huvudmeny',
  // places and units
  Fridge: 'Kyl', Freezer: 'Frys', pieces: 'st', Pantry: 'Skafferi', Spices: 'Kryddor', All: 'Alla', Where: 'Var', 'Decide for me': 'Bestäm åt mig', pcs: 'st',
  // stock
  '+ Add': '+ Lägg till', 'Search stock': 'Sök i lager', 'Nothing in stock yet.': 'Inget i lagret än.',
  'The quickest start: photograph a grocery receipt or a shelf.': 'Snabbaste starten: fota ett kvitto eller en hylla.',
  'Nothing matches.': 'Inget matchar.', expired: 'utgången', today: 'idag', have: 'finns',
  'Add to stock': 'Lägg till i lagret', 'Add': 'Lägg till', 'Close': 'Stäng', 'Cancel': 'Avbryt', 'Save': 'Spara', 'Clear': 'Rensa', 'Edit': 'Redigera',
  'Type it (one per line, or separated by commas)': 'Skriv in det (en per rad, eller separerat med kommatecken)',
  '2 eggs\n500 g flour\ncumin, paprika, oregano': '2 ägg\n500 g mjöl\nspiskummin, paprikapulver, oregano',
  'Use by (optional)': 'Bäst före (valfritt)', 'Use by': 'Bäst före', 'Or read it from a photo': 'Eller läs från ett foto',
  '📷 Scan a receipt': '📷 Skanna ett kvitto', '🗄️ Photo of a shelf': '🗄️ Foto av en hylla',
  'Paste receipt text instead': 'Klistra in kvittotext istället',
  'Paste the lines from an online order or e-receipt': 'Klistra in raderna från en nätbeställning eller ett e-kvitto',
  'Read it': 'Läs', 'Import a CSV (name, location, amount, unit)': 'Importera en CSV (namn, plats, mängd, enhet)',
  'Choose a CSV file': 'Välj en CSV-fil', 'Or paste CSV here': 'Eller klistra in CSV här', 'Review CSV': 'Granska CSV',
  'You review everything before it is saved. Quantities that can’t be read stay blank.': 'Du granskar allt innan det sparas. Mängder som inte går att läsa lämnas tomma.',
  'Photo reading needs the AI key on the server (see README).': 'Fotoläsning kräver AI-nyckeln på servern (se README).',
  'Reading photo…': 'Läser foto…', 'Reading photos…': 'Läser foton…', 'Reading…': 'Läser…',
  'Found no food items. Try a clearer photo.': 'Hittade inga matvaror. Prova ett tydligare foto.',
  'Found no items in that CSV.': 'Hittade inga varor i den CSV-filen.',
  'Check before saving': 'Kontrollera innan du sparar',
  'Fix names, amounts and places. Untick what you don’t want. Dates are estimates for fresh food.': 'Rätta namn, mängder och platser. Avmarkera det du inte vill ha. Datum är uppskattningar för färskvaror.',
  Name: 'Namn', Amount: 'Mängd', amt: 'mängd', Unit: 'Enhet', 'Add this': 'Lägg till detta',
  'Edit item': 'Redigera vara', 'not tracked': 'ej spårad', 'Used up': 'Slut',
  // cook
  'Portions': 'Portioner', 'Fewer portions': 'Färre portioner', 'More portions': 'Fler portioner',
  'Cook with only these (optional)': 'Laga bara med dessa (valfritt)', 'ground beef, spinach': 'nötfärs, spenat',
  'Name the few things you want to use. Everything else comes from the shop, whatever else you have at home.': 'Skriv de få sakerna du vill använda. Allt annat köper du i butiken, oavsett vad du har hemma.',
  'Anything else? (optional)': 'Något mer? (valfritt)', 'quick, no oven, something the baby can share': 'snabbt, ingen ugn, något bebisen kan äta med',
  'Ask Claude': 'Fråga Claude', 'Search my recipes': 'Sök i mina recept',
  'Claude needs the API key on the server (see README).': 'Claude behöver API-nyckeln på servern (se README).',
  'New ideas from Claude': 'Nya idéer från Claude', new: 'ny', 'From your recipes': 'Från dina recept',
  'Anything else you need goes on the shopping list.': 'Allt annat du behöver hamnar på inköpslistan.',
  'Ready to cook': 'Redo att laga', 'Nearly there': 'Nästan klart', 'One or two things to pick up.': 'En eller två saker att hämta.',
  'Needs a shop': 'Kräver inköp', 'No recipes yet. Add one with the buttons above.': 'Inga recept än. Lägg till ett med knapparna ovan.', 'Your recipes': 'Dina recept',
  'all in stock': 'allt finns', 'use soon': 'använd snart',
  'Replace this dinner': 'Byt ut den här middagen', 'Add to this week': 'Lägg till i veckan', 'Cooked it': 'Lagat',
  'Save recipe': 'Spara recept', 'Not this one': 'Inte den här', 'Saved to your recipes': 'Sparat bland dina recept',
  'Looking for another…': 'Letar efter en till…', 'Added to this week': 'Tillagd i veckan', Replaced: 'Utbytt',
  'The week is full': 'Veckan är full', 'Marked as cooked': 'Markerad som lagad',
  // plan
  'Plan from my recipes': 'Planera från mina recept', 'Plan with Claude': 'Planera med Claude', 'See the shopping list': 'Se inköpslistan',
  'Nothing yet': 'Inget än', Choose: 'Välj', cooked: 'lagad', 'Mark as cooked': 'Markera som lagad', Replace: 'Byt',
  'Remove from the week': 'Ta bort från veckan', Remove: 'Ta bort', 'Start a new week': 'Starta en ny vecka', 'Start a new week?': 'Starta en ny vecka?',
  'Replace a dinner': 'Byt ut en middag', 'Choose a dinner': 'Välj en middag', 'Cook with (optional)': 'Laga med (valfritt)',
  'ground beef': 'nötfärs', 'something lighter': 'något lättare', 'Ask Claude for another': 'Be Claude om en till',
  'New from Claude': 'Nytt från Claude', 'Nothing else saved.': 'Inget annat sparat.',
  'The week is already full.': 'Veckan är redan full.',
  'Not enough different recipes to fill the week. Add recipes or plan with Claude.': 'Det finns inte tillräckligt många olika recept för veckan. Lägg till recept eller planera med Claude.',
  // shop
  'Only what the planned dinners need and you don’t have': 'Bara det de planerade middagarna behöver och du inte har',
  Copy: 'Kopiera', 'For this week’s dinners': 'För veckans middagar', 'Got it': 'Köpt',
  'Nothing needed. Plan some dinners and the gaps show up here.': 'Inget behövs. Planera några middagar så dyker det som saknas upp här.',
  'Other things': 'Andra saker', 'Add something, e.g. 2 l milk': 'Lägg till något, t.ex. 2 l mjölk', 'Add to list': 'Lägg till i listan',
  'List copied': 'Listan kopierad', 'Could not copy': 'Kunde inte kopiera',
  // more
  Language: 'Språk', 'Who you cook for (Claude uses this)': 'Vem du lagar mat åt (Claude använder detta)', 'Dinners per week': 'Middagar per vecka',
  'Portions per dinner (a baby counts as about half)': 'Portioner per middag (en bebis räknas som ungefär en halv)',
  '+ New': '+ Nytt', starter: 'start', 'from Claude': 'från Claude', yours: 'eget', 'Download a backup': 'Ladda ner en säkerhetskopia',
  'AI is set up.': 'AI är inställt.', 'AI is not set up yet: photos and idea suggestions are off.': 'AI är inte inställt än: foton och idéförslag är avstängda.',
  Saved: 'Sparat',
  'This is a demo with sample data. Your changes stay private to you and are cleared after a day.': 'Det här är en demo med exempeldata. Dina ändringar är privata och rensas efter ett dygn.',
  'Reset demo': 'Återställ demon', 'Dismiss': 'Stäng', 'Demo reset': 'Demon återställd',
  'Photo reading is switched off in this demo. Typing and CSV import work.': 'Fotoläsning är avstängd i demon. Att skriva in och CSV-import fungerar.',
  'Claude suggestions are switched off in this demo. The saved recipes, the plan and the shopping list all work.': 'Claude-förslag är avstängda i demon. De sparade recepten, planen och inköpslistan fungerar.',
  'AI features (photo reading, Claude ideas) are switched off in this demo.': 'AI-funktioner (fotoläsning, Claude-idéer) är avstängda i demon.',
  Import: 'Importera', 'Import recipes': 'Importera recept', Recipes: 'Recept', 'Read recipes': 'Läs recepten', 'Save recipes': 'Spara recepten',
  'Paste one or more recipes. Each starts with Title, then Portions, Minutes, Ingredients (one per line), Steps (one per line) and an optional Note. Several recipes can follow each other.': 'Klistra in ett eller flera recept. Varje recept börjar med Titel, sedan Portioner, Minuter, Ingredienser (en per rad), Steg (ett per rad) och en valfri Notering. Flera recept kan följa efter varandra.',
  'Or choose a CSV file': 'Eller välj en CSV-fil',
  'CSV: a header row with Title, URL, Portions, Minutes and Ingredients (separated by |). The URL is saved in the note.': 'CSV: en rubrikrad med Titel, URL, Portioner, Minuter och Ingredienser (åtskilda med |). Länken sparas i noteringen.',
  'Found no recipes in that file. It needs a header row with Title and Ingredients.': 'Hittade inga recept i filen. Den behöver en rubrikrad med Titel och Ingredienser.',
  'Filter by title': 'Filtrera på titel', 'Select shown': 'Markera visade', 'Select none': 'Avmarkera alla',
  'You are offline. Changes can’t be saved until you’re back online.': 'Du är offline. Ändringar kan inte sparas förrän du är online igen.',
  'Offline: showing the last saved copy. Shopping list changes wait here and are sent later; other changes can’t be saved.': 'Offline: visar senast sparade kopia. Ändringar i inköpslistan väntar här och skickas senare; andra ändringar kan inte sparas.',
  '1 change waiting to be sent.': '1 ändring väntar på att skickas.', '1 change sent': '1 ändring skickad',
  'Too many changes are waiting to be sent. Get back online first.': 'För många ändringar väntar på att skickas. Gå online först.',
  'One change could not be saved.': 'En ändring kunde inte sparas.',
  'Search recipes': 'Sök recept', 'Imported recipes': 'Importerade recept', Undo: 'Ångra',
  'Undo removes the recipes of one import. Recipes you have edited since, and any in this week’s plan, stay.': 'Ångra tar bort recepten från en import. Recept du har ändrat sedan dess, och de som ligger i veckans plan, blir kvar.',
  'Undo this import?': 'Ångra den här importen?',
  'Check amounts in saved recipes': 'Kontrollera mängder i sparade recept', 'Check amounts': 'Kontrollera mängder',
  'Reading every saved recipe again…': 'Läser om alla sparade recept…',
  'All amounts are already read as well as the app can.': 'Alla mängder är redan lästa så bra appen kan.',
  'A range like 1-2 msk counts as the larger amount. A copy of everything is saved first, and the recipes stay in their import.': 'Ett intervall som 1-2 msk räknas som den större mängden. En kopia av allt sparas först, och recepten ligger kvar i sin import.',
  'Fix them': 'Rätta dem',
  'Found no recipes. Each one needs a Title and Ingredients or Steps.': 'Hittade inga recept. Varje recept behöver en titel samt ingredienser eller steg.',
  'Untick what you don’t want. You can edit a recipe afterwards.': 'Avmarkera det du inte vill ha. Du kan redigera ett recept efteråt.',
  'Edit recipe': 'Redigera recept', 'New recipe': 'Nytt recept', Title: 'Titel', Minutes: 'Minuter',
  'Ingredients, one per line (amount, unit, name)': 'Ingredienser, en per rad (mängd, enhet, namn)',
  'optional': 'valfritt',
  'Start a line with “ev” for an optional ingredient: it never counts as missing and stays off the shopping list.': 'Börja en rad med ”ev” för en valfri ingrediens: den räknas aldrig som saknad och kommer inte med på inköpslistan.',
  '200 g spaghetti\n3 cloves garlic\nsalt': '200 g spagetti\n3 klyftor vitlök\nsalt',
  'Steps, one per line': 'Steg, ett per rad', 'Note (optional, e.g. baby tip)': 'Notering (valfritt, t.ex. tips för bebisen)',
  Delete: 'Ta bort', 'Recipe saved': 'Receptet sparat', 'Recipe deleted': 'Receptet borttaget',
  // messages from the server
  'Not found.': 'Hittades inte.', 'Item not found.': 'Varan hittades inte.', 'Give the item a name.': 'Ge varan ett namn.',
  'Recipe not found.': 'Receptet hittades inte.', 'Several items: write the amount in each line, like 2 eggs.': 'Flera varor: skriv mängden på varje rad, till exempel 2 ägg.', 'Recipe suggestions': 'Receptförslag', 'A recipe can’t use itself, directly or through another recipe.': 'Ett recept kan inte använda sig självt, direkt eller via ett annat recept.', 'Start a line with @ to use another of your recipes, for example @Pulled pork. It shows as a link, and its ingredients go on the shopping list without amounts.': 'Börja en rad med @ för att använda ett annat av dina recept, till exempel @Pulled pork. Det visas som en länk och dess ingredienser hamnar på inköpslistan utan mängd.', 'A recipe needs a title and at least one ingredient.': 'Ett recept behöver en titel och minst en ingrediens.',
  'Pick a recipe.': 'Välj ett recept.', 'That planned dinner is gone.': 'Den planerade middagen finns inte längre.',
  'Plan entry not found.': 'Middagen hittades inte i planen.', 'Missing request header.': 'Saknar förfrågningshuvud.',
  'AI is not set up on the server yet: the ANTHROPIC_API_KEY secret is missing.': 'AI är inte inställt på servern än: hemligheten ANTHROPIC_API_KEY saknas.',
  'The AI answer was not readable. Try again.': 'AI-svaret gick inte att läsa. Försök igen.',
  'One of the photos could not be used. Try a JPEG or PNG under a few MB.': 'Ett av fotona gick inte att använda. Prova en JPEG eller PNG under några MB.',
  'Add some food to the stock first, or name the ingredients you want to cook with.': 'Lägg först till mat i lagret, eller ange vilka ingredienser du vill laga med.',
  'The AI did not return any usable recipes. Try again.': 'AI:n gav inga användbara recept. Försök igen.',
};

const n1 = (n, one, many) => (Number(n) === 1 ? one : many);
const P = [
  [/^(\d+) portions(?: · (\d+) min)? · (\d+) ingredients · (\d+) steps( · already saved)?$/, (p, m, i, st, dup) => `${p} portioner${m ? ' · ' + m + ' min' : ''} · ${i} ingredienser · ${st} steg${dup ? ' · redan sparat' : ''}`],
  [/^(.+) · (\d+) (recipes?)$/, (d, n) => `${d} · ${n} recept`, 'name'],
  [/^This removes (\d+) recipes?\. Recipes you have edited since, and any in this week’s plan, stay\. A copy of everything is saved first\.$/, (n) => `Det här tar bort ${n} recept. Recept du har ändrat sedan dess, och de som ligger i veckans plan, blir kvar. En kopia av allt sparas först.`],
  [/^(\d+) (lines?) in (\d+) (recipes?) can be read better\.$/, (l, _a, r) => `${l} ${+l === 1 ? 'rad' : 'rader'} i ${r} recept kan läsas bättre.`],
  [/^(\d+) lines fixed in (\d+) recipes$/, (l, r) => `${l} rader rättade i ${r} recept`],
  [/^was: (.+)$/, (a) => `var: ${a}`],
  [/^(\d+) changes waiting to be sent\.$/, (n) => `${n} ändringar väntar på att skickas.`],
  [/^(\d+) changes sent$/, (n) => `${n} ändringar skickade`],
  [/^Remove (\d+)$/, (n) => `Ta bort ${n}`],
  [/^(\d+) removed(?:, (\d+) kept)?$/, (a, b) => `${a} borttagna${b ? ', ' + b + ' kvar' : ''}`],
  [/^Showing the (\d+) best matches of (\d+) recipes\. Name an ingredient above to narrow it down\.$/, (a, b) => `Visar de ${a} bästa träffarna av ${b} recept. Ange en ingrediens ovan för att begränsa.`],
  [/^Backed up automatically every day\. Latest: (.+)$/, (d) => `Säkerhetskopieras automatiskt varje dag. Senaste: ${d}`],
  [/^(\d+) recipes saved$/, (n) => `${n} recept sparade`],
  [/^Saving (\d+) of (\d+)…$/, (a, b) => `Sparar ${a} av ${b}…`],
  [/^(\d+) saved, (\d+) already saved$/, (a, b) => `${a} sparade, ${b} fanns redan`],
  [/^(\d+) saved, (\d+) failed\. ?(.*)$/, (a, b, why) => `${a} sparade, ${b} misslyckades. ${why}`],
  // [regex, replacement(…groups), required parent class]
  [/^(\d+) items in fridge, freezer, pantry and spice rack$/, (n) => `${n} ${n1(n, 'vara', 'varor')} i kyl, frys, skafferi och kryddhylla`],
  [/^(\d+) to use soon$/, (n) => `${n} att använda snart`],
  [/^(All|Fridge|Freezer|Pantry|Spices) (\d+)$/, (l, n) => `${D[l]} ${n}`],
  [/^(Fridge|Freezer|Pantry|Spices) · (\d+)$/, (l, n) => `${D[l]} · ${n}`],
  [/^(\d+) added to stock$/, (n) => `${n} tillagda i lagret`],
  [/^(\d+) added$/, (n) => `${n} tillagda`],
  [/^(.+) added to stock$/, (x) => `${x} tillagd i lagret`],
  [/^(.+) removed$/, (x) => `${x} borttagen`],
  [/^(\d+) d$/, (n) => `${n} d`],
  [/^Matched against what you have, for (\d+) portions$/, (n) => `Matchat mot det du har, för ${n} portioner`],
  [/^Cooking with: (.+)$/, (x) => `Lagar med: ${x}`],
  [/^None of your saved recipes use (.+)\.( Ask Claude for ideas\.)?$/, (x, ask) => `Inget av dina sparade recept använder ${x}.${ask ? ' Fråga Claude om idéer.' : ''}`],
  [/^(\d+) of (\d+) in stock$/, (a, b) => `${a} av ${b} i lager`, 'tag'],
  [/^No saved recipe is called “(.+)”\. Save that recipe first\.$/, (x) => `Inget sparat recept heter “${x}”. Spara det receptet först.`],
  [/^\(need (.+)\)$/, (x) => `(saknar ${x})`], [/^need (.+)$/, (x) => `saknar ${x}`, 'tag'], [/^more (.+)$/, (x) => `mer ${x}`, 'tag'], [/^uses (.+)$/, (x) => `använder ${x}`, 'tag'],
  [/^(?:(\d+) min · )?(\d+) portions · (from Claude|starter recipe|yours)$/, (m, p, s) => `${m ? m + ' min · ' : ''}${p} portioner · ${{ 'from Claude': 'från Claude', 'starter recipe': 'startrecept', yours: 'eget' }[s]}`],
  [/^\(short (.+)\)$/, (x) => `(saknar ${x})`],
  [/^Which dinner should “(.+)” replace\?$/, (x) => `Vilken middag ska “${x}” ersätta?`],
  [/^(.+) \(cooked\)$/, (x) => `${x} (lagad)`, 'btn'],
  [/^Stock updated: (.+)$/, (x) => `Lager uppdaterat: ${x}`],
  [/^(\d+) dinners this week, cook them in any order$/, (n) => `${n} middagar den här veckan, laga dem i valfri ordning`],
  [/^(\d+) dinners? needs? shopping$/, (n) => `${n} ${n1(n, 'middag behöver', 'middagar behöver')} handlas`],
  [/^Dinner (\d+)$/, (n) => `Middag ${n}`],
  [/^needs (\d+) things?$/, (n) => `behöver ${n} ${n1(n, 'sak', 'saker')}`],
  [/^This clears all (\d+) dinners(, including ones you haven’t cooked)?\. Your recipes and stock stay\.$/, (n, c) => `Det här tömmer alla ${n} middagar${c ? ', även de du inte lagat' : ''}. Dina recept och ditt lager finns kvar.`],
  [/^Instead of “(.+)”$/, (x) => `Istället för “${x}”`],
  [/^Recipes · (\d+)$/, (n) => `Recept · ${n}`],
  [/^(starter|from Claude|yours)(?: · (\d+) min)?$/, (s, m) => `${D[s]}${m ? ' · ' + m + ' min' : ''}`, 'sub'],
  [/^The week is full \((\d+) dinners\)\. Replace one instead\.$/, (n) => `Veckan är full (${n} middagar). Byt ut en istället.`],
  [/^Daily limit of (\d+) AI requests reached\. It resets at midnight\.$/, (n) => `Dagsgränsen på ${n} AI-förfrågningar är nådd. Den nollställs vid midnatt.`],
  [/^Could not reach the AI service: (.*)$/, (x) => `Kunde inte nå AI-tjänsten: ${x}`],
  [/^Claude did not come back with recipes that use (.+)\. Try again or rephrase\.$/, (x) => `Claude kom inte tillbaka med recept som använder ${x}. Försök igen eller formulera om.`],
  [/^Request failed \((\d+)\)$/, (n) => `Begäran misslyckades (${n})`],
];

let swedish = null;
/** Text that is already a translation (it can pass through twice). Only used by the test hook above. */
const isSwedish = (t) => (swedish ??= new Set(Object.values(D).flat().filter((v) => typeof v === 'string'))).has(t);

function tr(text, parent) {
  const t = text.trim();
  if (!t || /^[\d\s.,·+−-]+$/.test(t)) return text;
  let out = Object.hasOwn(D, t) ? D[t] : null;
  if (out === null) {
    for (const [re, fn, cls] of P) {
      if (cls && !(parent && parent.classList && parent.classList.contains(cls))) continue;
      const m = t.match(re);
      if (m) { out = fn(...m.slice(1)); break; }
    }
  }
  if (out === null && globalThis.__i18nMisses && /\p{L}{2}/u.test(t) && !isSwedish(t)) globalThis.__i18nMisses.add(t); // test hook: lists UI text that has no Swedish
  return out === null ? text : text.replace(t, out);
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA']);
const ATTRS = ['placeholder', 'aria-label', 'title'];

function translateTree(root) {
  if (current !== 'sv') return;
  if (root.nodeType === 3) {
    if (!SKIP.has(root.parentNode?.nodeName)) { const v = tr(root.nodeValue, root.parentNode); if (v !== root.nodeValue) root.nodeValue = v; }
    return;
  }
  if (root.nodeType !== 1) return;
  const attrs = (el) => ATTRS.forEach((a) => { const v = el.getAttribute(a); if (v) { const w = tr(v, el); if (w !== v) el.setAttribute(a, w); } });
  attrs(root);
  root.querySelectorAll('[placeholder],[aria-label],[title]').forEach(attrs);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (SKIP.has(n.parentNode?.nodeName)) continue;
    const v = tr(n.nodeValue, n.parentNode);
    if (v !== n.nodeValue) n.nodeValue = v;
  }
}

document.documentElement.lang = current;
new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(translateTree))).observe(document.body, { childList: true, subtree: true });
translateTree(document.body);
