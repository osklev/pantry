// Browser checks (Playwright): every screen in Swedish has a translation, the app opens offline, one phone sees the other's
// changes, and an import can be undone. Needs Playwright: `npm i --no-save playwright && npx playwright install chromium`.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs')); }

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'pantry-ui-'));
const PORT = 18091;
const BASE = `http://127.0.0.1:${PORT}`;
writeFileSync(join(dir, 'config.php'), `<?php return ['anthropic_key' => '', 'ai_calls_per_day' => 8];`);
const server = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', join(root, 'public'), join(root, 'tests/router.php')], { env: { ...process.env, PANTRY_DATA_DIR: join(dir, 'data'), PANTRY_CONFIG: join(dir, 'config.php') }, stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { await fetch(`${BASE}/api/settings`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }

const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'pantry' };
const call = async (path, method = 'GET', body) => { const r = await fetch(`${BASE}/api${path}`, { method, headers: H, body: body ? JSON.stringify(body) : undefined }); if (!r.ok) throw new Error(`${method} ${path}: ${await r.text()}`); return r.json(); };
const browser = await chromium.launch();
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };

try {
  // Data whose text starts with § is the household's own and is never translated; anything else on screen must be.
  for (const r of await call('/recipes?brief=1')) await call(`/recipes/${r.id}`, 'DELETE');
  const soon = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);

  await test('every screen and sheet has a Swedish translation (empty and filled)', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const seen = new Set();                                  // collected outside the page, so a reload doesn't lose them
    await ctx.exposeFunction('reportMiss', (t) => seen.add(t));
    await ctx.addInitScript(() => { globalThis.__i18nMisses = { add: (t) => globalThis.reportMiss(t) }; localStorage.setItem('pantry-lang', 'sv'); localStorage.setItem('pantry-poll-ms', '1000000'); });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const settle = () => page.waitForTimeout(350);
    const tab = async (h) => { await page.goto(`${BASE}/#/${h}`); await page.reload(); await settle(); };
    const closeSheet = async () => { await page.keyboard.press('Escape'); await settle(); };

    await call('/settings', 'PUT', { lang: 'sv' });
    for (const h of ['stock', 'cook', 'plan', 'shop', 'more']) await tab(h);       // empty states
    await tab('stock'); await page.getByRole('button', { name: /Lägg till/ }).first().click(); await settle();
    for (const b of await page.locator('dialog[open] button:not([type=submit]):not([data-close])').all()) { try { await b.click({ timeout: 500 }); await settle(); } catch { /* not clickable */ } }
    await closeSheet();

    await call('/items', 'POST', { name: '§mjölk', qty: 1, unit: 'l', location: 'fridge', expires: soon });
    await call('/items', 'POST', { name: '§salt', location: 'spice' });
    await call('/recipes', 'POST', { title: '§Pasta', portions: 2, minutes: 20, note: '§anteckning', ingredients: [{ name: '§spagetti', qty: 200, unit: 'g' }, { name: '§mjölk', qty: 1, unit: 'dl' }, { name: '§persilja', qty: null, unit: '', opt: true }], steps: ['§koka'] });
    await call('/recipes', 'POST', { title: '§Soppa', portions: 2, ingredients: [{ name: '§lök', qty: 2, unit: '' }], steps: [] });
    await call('/shopping', 'POST', { name: '§bröd' });
    await call('/recipes/bulk', 'POST', { batch: 'uitest', recipes: Array.from({ length: 14 }, (_, i) => ({ title: `§Importerad ${i}`, ingredients: [{ name: '§ris', qty: null, unit: '' }] })) });

    await tab('stock'); await page.locator('.item').first().click(); await settle(); await closeSheet();
    await tab('cook'); await page.locator('.recipe').first().click(); await settle();
    await page.getByRole('button', { name: /Redigera/ }).first().click().catch(() => {}); await settle(); await closeSheet();
    await page.locator('#newr').click(); await settle(); await closeSheet();
    await page.locator('#impr').click(); await settle();
    await page.locator('dialog[open] textarea[name=text]').fill('Titel: §X\nIngredienser:\n1 st §y');
    await page.locator('dialog[open] #f button[type=submit]').click(); await settle(); await closeSheet();
    await page.locator('input[name=anchors]').fill('§mjölk'); await page.locator('#search').click(); await settle();
    await tab('plan'); const gen = page.locator('#gen'); if (await gen.count()) { await gen.click(); await settle(); }
    await page.locator('.cell').first().click().catch(() => {}); await settle(); await closeSheet();
    await tab('shop'); await settle();
    await tab('more'); await page.locator('[data-undo]').first().click(); await settle(); await closeSheet();
    await page.locator('#rsearch').fill('§'); await settle();

    const misses = [...seen];
    const real = misses.filter((m) => !m.includes('§') && !['Svenska', 'English', 'kg', 'ml', 'dl', 'g', 'l'].includes(m) && !/^[\d.,]+ ?(min|g|kg|ml|dl|l|st)$/.test(m) && !/^\d+ (dec|jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov)\.? · \d+ recept$/i.test(m) && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(m));
    assert.deepEqual(errors, [], 'page errors');
    assert.deepEqual(real, [], `no Swedish for:\n  ${real.join('\n  ')}`);
    await ctx.close();
  });

  await test('the app opens without a connection and says so; changes outside the shopping list are refused with a message', async () => {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => { localStorage.setItem('pantry-lang', 'sv'); localStorage.setItem('pantry-poll-ms', '1000000'); });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/#/shop`);
    await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 10000 }).catch(async () => { await page.reload(); });
    await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 10000 });
    await page.waitForTimeout(1500);                       // the worker saves the lists
    await page.goto(`${BASE}/#/stock`); await page.waitForTimeout(500);
    await page.goto(`${BASE}/#/shop`); await page.waitForTimeout(500);
    await ctx.setOffline(true);
    await page.reload(); await page.waitForTimeout(1200);
    assert.ok(await page.locator('#offline').isVisible(), 'offline bar');
    assert.match(await page.locator('#offline').innerText(), /Offline/);
    assert.ok((await page.locator('main').innerText()).includes('§bröd'), 'the shopping list is still readable');
    await page.goto(`${BASE}/#/stock`); await page.waitForTimeout(800);
    assert.ok((await page.locator('main').innerText()).includes('§mjölk'), 'stock is still readable');
    await page.locator('#add').click(); await page.waitForTimeout(300);
    await page.locator('#quick [name=text]').fill('x'); await page.locator('#quick button[type=submit]').click(); await page.waitForTimeout(600);
    assert.match(await page.locator('#toast').innerText(), /offline/i, 'a stock change gives a clear message');
    await ctx.setOffline(false);
    await ctx.close();
  });

  await test('the shopping list works without a connection: add, tick off and remove wait in a queue and are sent once, when back online', async () => {
    await call('/shopping', 'POST', { name: '§offline ta bort' });
    const buy = (await call('/shopping', 'POST', { name: '§offline köpt', qty: 1, unit: 'l' })).id;
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { localStorage.setItem('pantry-lang', 'sv'); localStorage.setItem('pantry-poll-ms', '1000000'); });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/#/shop`);
    await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 10000 }).catch(async () => { await page.reload(); });
    await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 10000 });
    await page.waitForTimeout(1500);
    await page.goto(`${BASE}/#/stock`); await page.waitForTimeout(500);
    await page.goto(`${BASE}/#/shop`); await page.waitForTimeout(600);
    assert.ok((await page.locator('main').innerText()).includes('§offline köpt'));

    await ctx.setOffline(true);
    await page.reload(); await page.waitForTimeout(1200);
    const row = (t) => page.locator('.item', { hasText: t });
    const add = async (text) => { await page.locator('#manual input[name=text]').fill(text); await page.locator('#manual button[type=submit]').click(); await page.waitForTimeout(500); };
    await add('§nytt offline');
    assert.ok(await row('§nytt offline').count(), 'the new line shows at once');
    assert.ok(await page.locator('.item.pending', { hasText: '§nytt offline' }).count(), 'and is marked as waiting');
    await add('§försvinner');
    await row('§försvinner').locator('[data-mdel]').click(); await page.waitForTimeout(500);
    assert.equal(await row('§försvinner').count(), 0, 'a line added and removed offline never reaches the server');
    await row('§offline köpt').locator('[data-mgot]').click(); await page.waitForTimeout(500);
    assert.equal(await row('§offline köpt').count(), 0, 'ticked off');
    await row('§offline ta bort').locator('[data-mdel]').click(); await page.waitForTimeout(500);
    assert.equal(await row('§offline ta bort').count(), 0, 'removed');
    const waiting = await page.evaluate(() => JSON.parse(localStorage.getItem('pantry-queue') || '[]').length);
    assert.equal(waiting, 3, 'add, tick and remove are waiting');
    const bar = await page.locator('#offline').innerText();
    assert.match(bar, /Offline/);
    assert.match(bar, /3 ändringar väntar på att skickas\./, 'the bar counts them, in Swedish');
    const now = await call('/shopping');
    assert.ok(now.manual.some((m) => m.name === '§offline köpt') && now.manual.some((m) => m.name === '§offline ta bort') && !now.manual.some((m) => m.name === '§nytt offline'), 'the server has heard nothing yet');

    // the phone survives a reload while offline: the waiting changes are still there
    await page.reload(); await page.waitForTimeout(1200);
    assert.ok(await row('§nytt offline').count() && !(await row('§offline köpt').count()), 'still shown after a reload');

    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => !JSON.parse(localStorage.getItem('pantry-queue') || '[]').length, null, { timeout: 10000 });
    await page.waitForTimeout(800);
    const after = await call('/shopping');
    assert.ok(after.manual.some((m) => m.name === '§nytt offline'), 'the new line arrived');
    assert.ok(!after.manual.some((m) => m.name === '§offline köpt' || m.name === '§offline ta bort' || m.name === '§försvinner'), 'ticked, removed and cancelled lines are gone');
    const stock = (await call('/items')).filter((i) => i.name === '§offline köpt');
    assert.equal(stock.length, 1, 'bought once, so stocked once');
    assert.ok(!(await page.locator('#offline').count()), 'the bar is gone');
    assert.ok((await page.locator('main').innerText()).includes('§nytt offline'));
    assert.deepEqual(errors, []);
    await call(`/shopping/${after.manual.find((m) => m.name === '§nytt offline').id}`, 'DELETE');
    await ctx.close();
  });

  await test('Check amounts: saved recipes are read again, examples are shown in Swedish, and the fix is applied on request', async () => {
    const id = (await call('/recipes', 'POST', { title: '§Intervall', portions: 2, ingredients: [{ name: '-2 msk §olja', qty: 1, unit: '' }, { name: 'ca 2 dl §grädde', qty: null, unit: '' }, { name: '§salt', qty: null, unit: '' }, { name: 'ev §basilika', qty: null, unit: '' }], steps: [] })).id;
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { localStorage.setItem('pantry-lang', 'sv'); localStorage.setItem('pantry-poll-ms', '1000000'); });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/#/more`);
    await page.locator('#amounts').click();
    await page.waitForFunction(() => document.querySelector('dialog')?.innerText.includes('kan läsas bättre'), null, { timeout: 8000 });
    const text = await page.locator('dialog').innerText();
    assert.match(text, /3 rader i 1 recept kan läsas bättre\./);
    assert.match(text, /§basilika valfritt/, 'the optional one is marked, in Swedish');
    assert.match(text, /var: .*§olja/);
    assert.ok(!/can be read|lines? in/.test(text), 'no English left');
    await page.locator('dialog button', { hasText: 'Rätta dem' }).click();
    await page.waitForFunction(() => document.getElementById('toast')?.innerText.includes('3 rader rättade i 1 recept'), null, { timeout: 8000 });
    const r = (await call('/recipes')).find((x) => x.id === id);
    assert.deepEqual(r.ingredients.map((i) => [i.name, i.qty, i.unit, !!i.opt]), [['§olja', 2, 'tbsp', false], ['§grädde', 2, 'dl', false], ['§salt', null, '', false], ['§basilika', null, '', true]]);
    // the editor writes the optional line back the way it is typed
    await page.goto(`${BASE}/#/more`); await page.waitForTimeout(600);
    await page.locator('[data-r]', { hasText: '§Intervall' }).click(); await page.waitForTimeout(500);
    assert.match(await page.locator('dialog .ing', { hasText: '§basilika' }).innerText(), /valfritt/);
    await page.locator('#edit').click(); await page.waitForTimeout(400);
    assert.match(await page.locator('textarea[name=ing]').inputValue(), /^ev §basilika$/m);
    await page.locator('dialog [data-close]').last().click();
    await page.locator('#amounts').click();
    await page.waitForFunction(() => document.querySelector('dialog')?.innerText.includes('Alla mängder är redan lästa'), null, { timeout: 8000 });
    await call(`/recipes/${id}`, 'DELETE');
    await ctx.close();
  });

  await test('one phone sees what the other changed, without reloading', async () => {
    const ctx = await browser.newContext();
    await ctx.addInitScript(() => { localStorage.setItem('pantry-lang', 'sv'); localStorage.setItem('pantry-poll-ms', '400'); });
    const a = await ctx.newPage();
    await a.goto(`${BASE}/#/shop`); await a.waitForTimeout(800);
    assert.ok(!(await a.locator('main').innerText()).includes('§från andra telefonen'));
    await call('/shopping', 'POST', { name: '§från andra telefonen' });
    await a.waitForFunction(() => document.querySelector('main')?.innerText.includes('§från andra telefonen'), null, { timeout: 8000 });
    // ...but the page isn't re-drawn under someone who is typing, and catches up afterwards
    await a.locator('#manual input[name=text]').focus();
    await call('/shopping', 'POST', { name: '§medan du skriver' });
    await a.waitForTimeout(1600);
    assert.ok(!(await a.locator('main').innerText()).includes('§medan du skriver'), 'not redrawn while typing');
    await a.locator('#manual input[name=text]').blur();
    await a.waitForFunction(() => document.querySelector('main')?.innerText.includes('§medan du skriver'), null, { timeout: 8000 });
    await ctx.close();
  });

  await test('a CSV import is saved in chunks and can be undone from More', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { localStorage.setItem('pantry-lang', 'en'); localStorage.setItem('pantry-poll-ms', '1000000'); });
    await call('/settings', 'PUT', { lang: 'en' });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/#/more`); await page.waitForTimeout(500);
    const csv = 'Title,URL,Portions,Minutes,Ingredients\n' + Array.from({ length: 95 }, (_, i) => `CSV ${i},https://example.com/${i},4,30,2 dl rice | 1 onion`).join('\n');
    writeFileSync(join(dir, 'r.csv'), csv);
    await page.locator('#impr').click();
    await page.setInputFiles('#rcsv', join(dir, 'r.csv')); await page.waitForTimeout(400);
    await page.locator('#rfilter').fill('csv'); await page.locator('#rall').click();
    await page.locator('#rev button[type=submit]').click();
    await page.waitForSelector('dialog[open]', { state: 'detached' });
    await page.waitForTimeout(500);
    assert.equal((await call('/recipes?brief=1')).filter((r) => r.title.startsWith('CSV ')).length, 95);
    await page.locator('[data-undo]').first().click(); await page.locator('#undo-go').click();
    await page.waitForSelector('dialog[open]', { state: 'detached' }); await page.waitForTimeout(400);
    assert.equal((await call('/recipes?brief=1')).filter((r) => r.title.startsWith('CSV ')).length, 0);
    await ctx.close();
  });

  console.log(`\n${passed} UI checks passed`);
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
  rmSync(dir, { recursive: true, force: true });
}
