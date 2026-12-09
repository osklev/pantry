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
    await call('/recipes', 'POST', { title: '§Pasta', portions: 2, minutes: 20, note: '§anteckning', ingredients: [{ name: '§spagetti', qty: 200, unit: 'g' }, { name: '§mjölk', qty: 1, unit: 'dl' }], steps: ['§koka'] });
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

  await test('the app opens without a connection and says so; changes are refused with a message', async () => {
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
    await page.locator('#manual input[name=text]').fill('x'); await page.locator('#manual button[type=submit]').click(); await page.waitForTimeout(500);
    assert.match(await page.locator('#toast').innerText(), /offline/i, 'a change gives a clear message');
    await page.goto(`${BASE}/#/stock`); await page.waitForTimeout(800);
    assert.ok((await page.locator('main').innerText()).includes('§mjölk'), 'stock is still readable');
    await ctx.setOffline(false);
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
