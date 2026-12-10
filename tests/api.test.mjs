// End-to-end checks: starts the real PHP app on a throwaway database, with a fake AI service.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { parseRecipes, parseRecipeCsv } from '../public/js/recipeparse.js';
import { repairIngredient } from '../public/js/amount.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'pantry-test-'));
const APP = 18081, AI = 18082, DEMO = 18083;
writeFileSync(join(dir, 'config.php'), `<?php return ['anthropic_key' => 'test-key', 'anthropic_url' => 'http://127.0.0.1:${AI}/v1/messages', 'ai_calls_per_day' => 8];`);

writeFileSync(join(dir, 'demo-config.php'), `<?php return ['demo' => true];`);
const procs = [
  spawn('php', ['-S', `127.0.0.1:${DEMO}`, '-t', join(root, 'public'), join(root, 'tests/router.php')], { env: { ...process.env, PANTRY_DATA_DIR: join(dir, 'demo-data'), PANTRY_CONFIG: join(dir, 'demo-config.php') }, stdio: 'ignore' }),
  spawn('php', ['-S', `127.0.0.1:${APP}`, '-t', join(root, 'public'), join(root, 'tests/router.php')], { env: { ...process.env, PANTRY_DATA_DIR: join(dir, 'data'), PANTRY_CONFIG: join(dir, 'config.php') }, stdio: 'ignore' }),
  spawn('php', ['-S', `127.0.0.1:${AI}`, join(root, 'tests/fake-ai.php')], { stdio: 'ignore' }),
];
const stop = () => { procs.forEach((p) => p.kill()); rmSync(dir, { recursive: true, force: true }); };
process.on('exit', stop);
await new Promise((r) => setTimeout(r, 1000));

async function api(path, method = 'GET', body) {
  const res = await fetch(`http://127.0.0.1:${APP}/api${path}`, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pantry' },
  });
  return { status: res.status, data: await res.json() };
}
const ok = async (path, method, body) => { const r = await api(path, method, body); assert.equal(r.status, 200, `${method || 'GET'} ${path}: ${JSON.stringify(r.data)}`); return r.data; };
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };

try {
  await test('requests without the custom header are refused', async () => {
    const res = await fetch(`http://127.0.0.1:${APP}/api/items`, { method: 'POST', body: '{}' });
    assert.equal(res.status, 403);
  });

  await test('a new household starts in Swedish with Swedish starter recipes', async () => {
    assert.equal((await ok('/settings')).lang, 'sv');
    assert.ok((await ok('/recipes')).some((r) => r.title === 'Massamancurry'));
    const en = await ok('/settings', 'PUT', { lang: 'en' });
    assert.equal(en.lang, 'en');
    assert.ok((await ok('/recipes')).some((r) => r.title === 'Massaman curry'));
  });

  await test('starter recipes exist, nothing in stock means nothing cookable', async () => {
    const s = await ok('/suggest');
    assert.ok(s.results.length >= 10);
    assert.ok(s.results.every((r) => r.have === 0 || r.missing.length > 0));
  });

  await test('adding stock merges same items and normalises names', async () => {
    await ok('/items', 'POST', { name: 'Spaghetti', qty: 300, unit: 'g', location: 'pantry' });
    await ok('/items', 'POST', { name: 'spaghetti', qty: 200, unit: 'g', location: 'pantry' });
    const items = await ok('/items');
    const sp = items.filter((i) => i.name.toLowerCase() === 'spaghetti');
    assert.equal(sp.length, 1);
    assert.equal(sp[0].qty, 500);
  });

  await test('spices keep no quantity', async () => {
    await ok('/items', 'POST', { name: 'chili flakes', qty: 5, unit: 'g', location: 'spice' });
    const it = (await ok('/items')).find((i) => i.name === 'chili flakes');
    assert.equal(it.qty, null);
  });

  await test('aglio e olio needs garlic, oil and parsley; stocking them makes it cookable', async () => {
    let s = await ok('/suggest?portions=2');
    const r = s.results.find((x) => x.recipe.title === 'Spaghetti aglio e olio');
    assert.ok(r.missing.map((m) => m.name).includes('garlic'));
    for (const n of ['garlic', 'olive oil', 'parsley', 'salt']) await ok('/items', 'POST', { name: n, location: n === 'salt' ? 'spice' : 'pantry' });
    s = await ok('/suggest?portions=2');
    const r2 = s.results.find((x) => x.recipe.title === 'Spaghetti aglio e olio');
    assert.equal(r2.missing.length, 0, JSON.stringify(r2.missing));
    assert.equal(s.results[0].recipe.title, 'Spaghetti aglio e olio');
  });

  await test('not enough pasta is reported as short, with the amount', async () => {
    const s = await ok('/suggest?portions=8'); // 200 g per 2 portions -> 800 g, have 500
    const r = s.results.find((x) => x.recipe.title === 'Spaghetti aglio e olio');
    const m = r.missing.find((x) => x.name === 'spaghetti');
    assert.equal(m.status, 'short');
    assert.equal(m.short, 300);
  });

  await test('expiring items boost a recipe', async () => {
    const soon = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await ok('/items', 'POST', { name: 'parsley', location: 'fridge', expires: soon });
    const s = await ok('/suggest?portions=2');
    const r = s.results.find((x) => x.recipe.title === 'Spaghetti aglio e olio');
    assert.ok(r.expiring.some((e) => e.name === 'parsley'));
  });

  await test('the week is 5 dinners, all different, and the shopping list shows only gaps', async () => {
    await ok('/settings', 'PUT', { portions: 2 });
    assert.equal((await ok('/settings')).meals, 5);
    const g = await ok('/plan/generate', 'POST', {});
    assert.equal(g.planned, 5);
    const plan = await ok('/plan');
    assert.equal(plan.slots, 5);
    assert.equal(plan.meals.length, 5);
    assert.equal(new Set(plan.meals.map((d) => d.recipe.id)).size, 5);
    const shop = await ok('/shopping');
    assert.ok(shop.plan.length > 0);
    assert.ok(!shop.plan.some((i) => i.unit === 'tsp' || i.unit === 'tbsp'), 'spoonfuls are not listed as amounts');
    assert.equal((await ok('/plan/generate', 'POST', {})).planned, 0);
  });

  await test('a full week refuses a sixth dinner but a dinner can be replaced', async () => {
    const recipes = await ok('/recipes');
    const plan = await ok('/plan');
    const inPlan = new Set(plan.meals.map((m) => m.recipe.id));
    const other = recipes.find((r) => !inPlan.has(r.id));
    assert.equal((await api('/plan', 'POST', { recipe_id: other.id })).status, 409);
    const victim = plan.meals[2];
    await ok('/plan', 'POST', { replace_id: victim.id, recipe_id: other.id });
    const after = await ok('/plan');
    assert.equal(after.meals.length, 5);
    assert.equal(after.meals.find((m) => m.id === victim.id).recipe.id, other.id);
    assert.ok(!after.meals.some((m) => m.recipe.id === victim.recipe.id));
  });

  await test('cooking deducts stock once and removes emptied items', async () => {
    await ok('/plan/clear', 'POST', {});
    assert.equal((await ok('/plan')).meals.length, 0);
    const aglio = (await ok('/recipes')).find((r) => r.title === 'Spaghetti aglio e olio');
    await ok('/plan', 'POST', { recipe_id: aglio.id, portions: 2 });
    const entry = (await ok('/plan')).meals[0];
    const res = await ok(`/plan/${entry.id}/cooked`, 'POST');
    assert.ok(res.changes.some((c) => c.name === 'spaghetti' && c.used === 200));
    const sp = () => ok('/items').then((l) => l.find((i) => i.name.toLowerCase() === 'spaghetti'));
    assert.equal((await sp()).qty, 300);
    assert.equal((await ok(`/plan/${entry.id}/cooked`, 'POST')).already, true);
    assert.equal((await sp()).qty, 300, 'cooking twice must not deduct twice');
    assert.equal((await ok('/plan')).meals[0].cooked, true);
  });

  await test('cooking a planned recipe from the recipe page also ticks it off the plan', async () => {
    const recipes = await ok('/recipes');
    const r = recipes.find((x) => x.title === 'Veggie omelette');
    await ok('/plan', 'POST', { recipe_id: r.id, portions: 2 });
    await ok(`/recipes/${r.id}/cooked`, 'POST', { portions: 2 });
    assert.equal((await ok('/plan')).meals.find((m) => m.recipe.id === r.id).cooked, true);
  });

  await test('cooking with a few chosen ingredients: only recipes that use them', async () => {
    const beef = await ok('/suggest?anchors=ground%20beef');
    assert.deepEqual(beef.results.map((x) => x.recipe.title).sort(), ['Chili con carne', 'Spaghetti bolognese']);
    assert.ok(beef.results[0].missing.length > 0, 'the rest is for the shopping list, not required in stock');
    const broad = await ok('/suggest?anchors=beef');
    assert.ok(broad.results.some((x) => x.recipe.title === 'Boeuf bourguignon'));
    assert.equal((await ok('/suggest?anchors=unicorn')).results.length, 0);
    assert.equal((await ok('/suggest?anchors=beef,mushroom')).results.map((x) => x.recipe.title).join(), 'Boeuf bourguignon');
  });

  await test('own recipe can be added and is matched', async () => {
    const r = await ok('/recipes', 'POST', { title: 'Milk rice', portions: 2, ingredients: [{ name: 'milk', qty: 500, unit: 'ml' }, { name: 'rice', qty: 100, unit: 'g' }], steps: ['Simmer.'] });
    await ok('/items', 'POST', { name: 'Whole milk', qty: 1, unit: 'l', location: 'fridge' });
    const chk = await ok(`/recipes/${r.id}/check?portions=2`);
    assert.equal(chk.missing.map((m) => m.name).join(), 'rice'); // whole milk counts as milk
  });

  await test('AI intake returns reviewable items, nothing is saved until confirmed', async () => {
    const before = (await ok('/items')).length;
    const r = await ok('/ai/intake', 'POST', { mode: 'receipt', text: 'MILCH 1L', images: [{ media_type: 'image/jpeg', data: 'AAAA' }] });
    assert.equal(r.items.length, 4);
    assert.equal(r.items.find((i) => i.name === 'smoked paprika').qty, null);
    assert.ok(r.items.find((i) => i.name === 'whole milk').expires);
    assert.equal((await ok('/items')).length, before);
    const bulk = await ok('/items/bulk', 'POST', { items: r.items });
    assert.equal(bulk.added, 4);
  });

  await test('bad image types are refused', async () => {
    const r = await api('/ai/intake', 'POST', { images: [{ media_type: 'application/pdf', data: 'AAAA' }] });
    assert.equal(r.status, 400);
  });

  await test('AI recipes are kept as suggestions until saved or planned', async () => {
    const r = await ok('/ai/recipes', 'POST', { count: 2, wish: 'quick' });
    assert.equal(r.results.length, 2);
    assert.ok(r.results[0].missing.some((m) => m.name.startsWith('special thing')));
    const id = r.results[0].recipe.id;
    assert.ok(!(await ok('/recipes')).some((x) => x.id === id));
    const inc = await ok(`/suggest?include=${id}`);
    assert.ok(inc.results.some((x) => x.recipe.id === id), 'unsaved idea shows when asked for');
    assert.ok(!(await ok('/suggest')).results.some((x) => x.recipe.id === id));
    await ok(`/recipes/${id}/keep`, 'POST');
    assert.ok((await ok('/recipes')).some((x) => x.id === id));
  });

  await test('AI recipes built around chosen ingredients must really use them', async () => {
    const r = await ok('/ai/recipes', 'POST', { count: 2, anchors: ['ground beef'], exclude: ['Chili con carne'] });
    assert.equal(r.results.length, 2);
    assert.ok(r.results.every((x) => x.recipe.ingredients.some((i) => i.name === 'ground beef')));
    assert.ok(r.results.every((x) => x.missing.some((m) => m.name === 'ground beef') || x.have > 0));
    const bad = await api('/ai/recipes', 'POST', { count: 2, anchors: ['unicorn'] });
    assert.equal(bad.status, 502, 'recipes that ignore the requested ingredient are dropped');
  });

  await test('the daily AI limit is enforced', async () => {
    let last;
    for (let i = 0; i < 9; i++) last = await api('/ai/recipes', 'POST', { count: 1 });
    assert.equal(last.status, 429);
  });

  await test('shopping: manual items and ticking off adds stock', async () => {
    const m = await ok('/shopping', 'POST', { name: 'toothpaste' });
    await ok('/shopping/bought', 'POST', { name: 'toothpaste', shopping_id: m.id, location: 'pantry' });
    assert.equal((await ok('/shopping')).manual.length, 0);
    assert.ok((await ok('/items')).some((i) => i.name === 'toothpaste'));
  });

  await test('Swedish: names, units and cooking-with match across languages', async () => {
    await ok('/settings', 'PUT', { lang: 'sv' });
    const titles = (await ok('/recipes')).map((r) => r.title);
    assert.ok(titles.includes('Spagetti bolognese') && !titles.includes('Spaghetti bolognese'));
    await ok('/items', 'POST', { name: 'Nötfärs', qty: 500, unit: 'g', location: 'fridge' });
    await ok('/items', 'POST', { name: 'Krossade tomater', qty: 400, unit: 'g', location: 'pantry' });
    await ok('/items', 'POST', { name: 'rapsolja', qty: 2, unit: 'msk', location: 'pantry' });
    assert.equal((await ok('/items')).find((i) => i.name === 'rapsolja').unit, 'tbsp');
    const s = await ok('/suggest?portions=4');
    const bol = s.results.find((r) => r.recipe.title === 'Spagetti bolognese');
    const missing = bol.missing.map((m) => m.name);
    assert.ok(!missing.includes('nötfärs'), 'nötfärs is in stock');
    assert.ok(!missing.includes('krossade tomater'), 'tomatoes are in stock');
    assert.ok(!missing.includes('spagetti'), 'English "spaghetti" stock covers Swedish "spagetti"');
    assert.ok(missing.includes('lök'), 'onion is missing');
    const w = await ok('/suggest?portions=4&anchors=n%C3%B6tf%C3%A4rs');
    assert.deepEqual(w.results.map((r) => r.recipe.title).sort().slice(0, 2), ['Chili con carne', 'Spagetti bolognese']);
  });

  await test('switching back to English restores the English starters', async () => {
    await ok('/settings', 'PUT', { lang: 'en' });
    assert.ok((await ok('/recipes')).some((r) => r.title === 'Spaghetti bolognese'));
  });

  await test('bulk recipe import: one request, titles already saved are skipped, a bad one does not stop the rest', async () => {
    const mk = (n) => ({ title: `Bulk ${n}`, portions: 4, minutes: 20, note: 'Source: https://example.com', ingredients: [{ name: 'ris', qty: 3, unit: 'dl' }, { name: 'lök', qty: 1, unit: '' }], steps: [] });
    const list = Array.from({ length: 60 }, (_, n) => mk(n));
    list.push({ title: 'No ingredients', ingredients: [] }, { title: 'Bad ref', ingredients: [{ name: 'x', ref: 'Does not exist' }] });
    const a = await ok('/recipes/bulk', 'POST', { recipes: list });
    assert.deepEqual([a.saved, a.skipped, a.failed], [60, 0, 2]);
    const b = await ok('/recipes/bulk', 'POST', { recipes: [mk(1), mk(2), mk(999)] });
    assert.deepEqual([b.saved, b.skipped, b.failed], [1, 2, 0]);
    const all = await ok('/recipes');
    assert.equal(all.filter((r) => r.title.startsWith('Bulk ')).length, 61);
    const s = await ok('/suggest');
    const hit = s.results.find((r) => r.recipe.title === 'Bulk 5');
    assert.ok(hit && !('ingredients' in hit.recipe) && hit.recipe.minutes === 20, 'suggest cards carry only title and time');
  });
  await test('backups: a daily snapshot exists, one is taken before an import, and both are real SQLite files', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const bdir = join(dir, 'data', 'backups');
    const names = readdirSync(bdir);
    assert.ok(names.some((n) => /^daily-\d{4}-\d{2}-\d{2}\.db$/.test(n)), 'daily snapshot: ' + names);
    assert.ok(names.some((n) => /^before-\d{8}-\d{6}-import\.db$/.test(n)), 'snapshot before the import: ' + names);
    for (const n of names) assert.equal(readFileSync(join(bdir, n)).subarray(0, 15).toString(), 'SQLite format 3', n);
    assert.equal(names.filter((n) => /^before-\d{8}-\d{6}-import\.db$/.test(n)).length, 1, 'chunked imports make only one snapshot');
    const st = await ok('/settings');
    assert.match(st.backup, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
  await test('an import can be undone as a whole; edited recipes and planned ones stay', async () => {
    const mk = (n) => ({ title: `Undo ${n}`, portions: 2, ingredients: [{ name: 'ris', qty: 2, unit: 'dl' }], steps: [] });
    const a = await ok('/recipes/bulk', 'POST', { recipes: [mk(1), mk(2), mk(3), mk(4)], batch: 'testbatch1' });
    assert.equal(a.saved, 4);
    const list = await ok('/imports');
    const mine = list.find((i) => i.batch === 'testbatch1');
    assert.deepEqual([mine.n, mine.title], [4, 'Undo 1']);
    const rs = await ok('/recipes?brief=1');
    const id = (t) => rs.find((r) => r.title === t).id;
    await ok(`/recipes/${id('Undo 2')}`, 'PUT', { title: 'Undo 2 edited', portions: 2, ingredients: [{ name: 'ris', qty: 2, unit: 'dl' }] });
    await ok('/plan', 'POST', { recipe_id: id('Undo 3'), portions: 2 });
    const r = await ok('/imports/testbatch1', 'DELETE');
    assert.deepEqual([r.deleted, r.kept], [2, 1]);
    const after = (await ok('/recipes?brief=1')).map((x) => x.title);
    assert.ok(after.includes('Undo 2 edited') && after.includes('Undo 3') && !after.includes('Undo 1') && !after.includes('Undo 4'));
    assert.ok(!(await ok('/imports')).some((i) => i.batch === 'testbatch1'), 'nothing left to undo');
    assert.equal((await api('/imports/bad%20id', 'DELETE')).status, 404);
  });
  await test('amounts read wrongly before can be fixed in place: only the lines that changed, still in their import, and a stale change is skipped', async () => {
    const old = [{ name: '-2 msk crispy chili oil', qty: 1, unit: '' }, { name: 'ca 50 g ansjovis', qty: null, unit: '' }, { name: 'smör', qty: 50, unit: 'g' }, { name: 'ev salt', qty: null, unit: '' }, { name: 'korianderblad (valfritt)', qty: 1, unit: 'bunch' }];
    await ok('/recipes/bulk', 'POST', { recipes: [{ title: 'Amounts 1', portions: 2, ingredients: old, steps: [] }], batch: 'amt1' });
    const mine = async () => (await ok('/recipes')).find((r) => r.title === 'Amounts 1');
    const r = await mine();
    const changes = [];
    r.ingredients.forEach((ing, i) => { const p = repairIngredient(ing); if (p) changes.push({ i, was: ing.name, ...p }); });
    assert.equal(changes.length, 4, 'four lines can be read better: two amounts, and two that are optional');
    const res = await ok('/recipes/amounts', 'POST', { fixes: [{ id: r.id, changes }] });
    assert.deepEqual(res, { recipes: 1, lines: 4 });
    const after = await mine();
    assert.deepEqual(after.ingredients.map((i) => [i.name, i.qty, i.unit, !!i.opt]), [['crispy chili oil', 2, 'tbsp', false], ['ansjovis', 50, 'g', false], ['smör', 50, 'g', false], ['salt', null, '', true], ['korianderblad', 1, 'bunch', true]]);
    assert.ok((await ok('/imports')).some((i) => i.batch === 'amt1'), 'the recipe stays in its import');
    assert.deepEqual(await ok('/recipes/amounts', 'POST', { fixes: [{ id: r.id, changes }] }), { recipes: 0, lines: 0 }, 'a change whose line was already rewritten is skipped');
    await ok('/imports/amt1', 'DELETE');
  });
  await test('changes sent twice with the same id are applied once; a ticked line that is already gone adds no stock', async () => {
    const send = async (path, method, body, op) => {
      const res = await fetch(`http://127.0.0.1:${APP}/api${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pantry', 'X-Op-Id': op } });
      return { status: res.status, rev: res.headers.get('X-Pantry-Rev'), data: await res.json() };
    };
    const a = await send('/shopping', 'POST', { name: 'op test', qty: 3, unit: 'dl' }, 'optest-add-0001');
    assert.equal(a.status, 200);
    const again = await send('/shopping', 'POST', { name: 'op test', qty: 3, unit: 'dl' }, 'optest-add-0001');
    assert.deepEqual(again.data, { duplicate: true });
    assert.equal(again.rev, a.rev, 'a repeated change does not move the counter');
    const list = (await ok('/shopping')).manual.filter((m) => m.name === 'op test');
    assert.equal(list.length, 1);
    const stockOf = async () => (await ok('/items')).filter((i) => i.name === 'op test').reduce((sum, i) => sum + (i.qty || 0), 0);
    const buy = { name: 'op test', qty: 3, unit: 'dl', location: 'pantry', shopping_id: a.data.id };
    assert.equal((await send('/shopping/bought', 'POST', buy, 'optest-buy-0001')).status, 200);
    assert.equal(await stockOf(), 3);
    assert.deepEqual((await send('/shopping/bought', 'POST', buy, 'optest-buy-0001')).data, { duplicate: true });
    assert.equal(await stockOf(), 3, 'a retry adds nothing');
    const other = await send('/shopping/bought', 'POST', buy, 'optest-buy-0002');          // the other phone ticked the same line: the line is gone
    assert.deepEqual(other.data, { ok: true, skipped: true });
    assert.equal(await stockOf(), 3, 'a second phone ticking the same line adds nothing');
    assert.equal((await send('/shopping/9999', 'DELETE', null, 'optest-del-0001')).status, 200, 'removing a line that is gone is fine');
    assert.equal((await fetch(`http://127.0.0.1:${APP}/api/shopping`, { method: 'POST', body: '{"name":"x"}', headers: { 'X-Requested-With': 'pantry', 'X-Op-Id': 'bad id!' } })).status, 200, 'an unusable id is ignored, not an error');
  });
  await test('optional ingredients are shown but never missing, never shopped for, and not taken from stock when cooked', async () => {
    await ok('/plan/clear', 'POST');
    await ok('/items', 'POST', { name: 'opt ris', qty: 500, unit: 'g', location: 'pantry' });
    await ok('/items', 'POST', { name: 'opt chili', qty: 2, unit: 'tbsp', location: 'pantry' });
    const id = (await ok('/recipes', 'POST', { title: 'Opt 1', portions: 2, steps: [], ingredients: [
      { name: 'opt ris', qty: 200, unit: 'g' }, { name: 'opt koriander', qty: 1, unit: 'bunch', opt: true }, { name: 'opt chili', qty: 1, unit: 'tbsp', opt: true }] })).id;
    const c = await ok(`/recipes/${id}/check?portions=2`);
    assert.deepEqual([c.total, c.have, c.missing.length], [1, 1, 0], 'only the required ingredient counts');
    assert.deepEqual(c.ingredients.map((i) => [i.status, !!i.opt]), [['ok', false], ['optional', true], ['ok', true]]);
    await ok('/plan', 'POST', { recipe_id: id, portions: 2 });
    const shop = await ok('/shopping');
    assert.ok(!shop.plan.some((p) => p.name.startsWith('opt ')), 'nothing to buy');
    await ok(`/recipes/${id}/cooked`, 'POST', { portions: 2 });
    const left = Object.fromEntries((await ok('/items')).filter((i) => i.name.startsWith('opt ')).map((i) => [i.name, i.qty]));
    assert.deepEqual(left, { 'opt ris': 300, 'opt chili': 2 }, 'the required one is used, the optional one is left alone');
    await ok('/plan/clear', 'POST');
  });
  await test('the icons the page and the manifest point to all exist', async () => {
    const get = (path) => fetch(`http://127.0.0.1:${APP}/${path}`);
    const manifest = await (await get('manifest.webmanifest')).json();
    const files = new Set([...manifest.icons.map((i) => i.src), 'favicon.svg', 'icon-180.png']);
    for (const f of files) {
      const res = await get(f);
      assert.equal(res.status, 200, `${f} is served`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (f.endsWith('.png')) {
        assert.equal(bytes.readUInt32BE(16), bytes.readUInt32BE(20), `${f} is square`);
        assert.equal(bytes[25], 2, `${f} has no transparency (colour type RGB), as the home screen needs`);
      }
    }
  });
  await test('every change moves a counter the other phone can ask for', async () => {
    const get = async () => (await fetch(`http://127.0.0.1:${APP}/api/rev`, { headers: { 'X-Requested-With': 'pantry' } })).headers.get('X-Pantry-Rev');
    const before = await get();
    assert.equal(await get(), before, 'reading does not move it');
    await ok('/shopping', 'POST', { name: 'rev test' });
    const after = await get();
    assert.notEqual(after, before);
    assert.equal((await ok('/rev')).rev, after);
  });
  await test('budget: 1000 recipes still give a small Cook payload, a small list and a quick import', async () => {
    const mk = (n) => ({ title: `Budget ${n}`, portions: 4, minutes: 30, note: 'Source: https://example.com/' + n,
      ingredients: ['ris', 'lök', 'vitlök', 'grädde', 'smör', 'kyckling', 'citron', 'persilja', 'salt', 'peppar', 'tomat', 'ost'].map((name, i) => ({ name: `${name} ${(n + i) % 40}`, qty: 1 + i, unit: 'dl' })), steps: [] });
    const t0 = Date.now();
    for (let i = 0; i < 1000; i += 100) await ok('/recipes/bulk', 'POST', { recipes: Array.from({ length: 100 }, (_, k) => mk(i + k)), batch: 'budget' });
    assert.ok(Date.now() - t0 < 20000, `importing 1000 took ${Date.now() - t0} ms`);
    const kb = async (path) => (await (await fetch(`http://127.0.0.1:${APP}/api${path}`, { headers: { 'X-Requested-With': 'pantry' } })).text()).length / 1024;
    const s = await ok('/suggest');
    assert.ok(s.results.length <= 60 && s.total >= 1000, `cap: ${s.results.length} of ${s.total}`);
    assert.ok(await kb('/suggest') < 120, 'Cook payload ' + await kb('/suggest') + ' KB');
    assert.ok(await kb('/recipes?brief=1') < 150, 'recipe list ' + await kb('/recipes?brief=1') + ' KB');
    await ok('/imports/budget', 'DELETE');
  });
  await test('pasted recipe text is split into recipes (Swedish and English labels)', async () => {
    const sv = parseRecipes('RECEPT 1\nTitel: Pasta\nPortioner: 3\nMinuter: 20\nIngredienser:\n300 g spagetti\n2 klyftor vitlök\nSteg:\nKoka.\nBlanda.\nNotering: Hacka fint.\n\nRECEPT 2\nTitel: Soppa\nIngredienser:\n1 st lök\nSteg:\n1. Fräs.');
    assert.equal(sv.length, 2);
    assert.deepEqual([sv[0].title, sv[0].portions, sv[0].minutes, sv[0].ingredients.length, sv[0].steps.length, sv[0].note], ['Pasta', 3, 20, 2, 2, 'Hacka fint.']);
    assert.deepEqual(sv[1].steps, ['Fräs.']);
    const en = parseRecipes('Title: Eggs\nServings: 2\nIngredients:\n- 4 eggs\nMethod:\nBoil\n\nTitle: Toast\nIngredients:\n2 slices bread');
    assert.deepEqual(en.map((r) => r.title), ['Eggs', 'Toast']);
    assert.deepEqual(parseRecipes('just some text'), []);
    const csv = '﻿"Titel","URL","Portioner","Minuter","Antal ingredienser","Ingredienser"\r\n"Pasta, enkel ""kväll""","https://www.koket.se/pasta","4","25","2","3 dl ris (typ sushi) | 1 st lök"\r\n"Tom","","","","0",""\r\n';
    const rc = parseRecipeCsv(csv);
    assert.equal(rc.length, 1);
    assert.equal(rc[0].title, 'Pasta, enkel "kväll"');
    assert.deepEqual([rc[0].portions, rc[0].minutes], [4, 25]);
    assert.deepEqual(rc[0].ingredients, ['3 dl ris (typ sushi)', '1 st lök']);
    assert.equal(rc[0].note, 'Source: https://www.koket.se/pasta');
    assert.equal(parseRecipeCsv('a;b\n1;2').length, 0);
    assert.equal(parseRecipeCsv('Title;Ingredients\nSoppa;1 lök | salt').length, 1);
  });

  await test('a recipe can use another recipe: a link, its ingredients checked and shopped without amounts', async () => {
    const pulled = await ok('/recipes', 'POST', { title: 'Zorbo pulled pork', portions: 4, ingredients: [{ name: 'zorbo roast', qty: 1, unit: 'kg' }, { name: 'quuxspice', qty: null, unit: '' }], steps: ['Cook it.'] });
    const bao = await ok('/recipes', 'POST', { title: 'Bao buns', portions: 4, ingredients: [{ name: 'bao flour', qty: 300, unit: 'g' }, { name: 'x', qty: 5, unit: 'g', ref: 'zorbo PULLED pork' }], steps: ['Fill.'] });
    assert.equal((await api('/recipes', 'POST', { title: 'Broken', ingredients: [{ name: 'x', ref: 'No such recipe' }] })).status, 400);
    assert.equal((await api(`/recipes/${bao.id}`, 'PUT', { title: 'Bao buns', ingredients: [{ name: 'x', ref: 'Bao buns' }] })).status, 400, 'itself');
    assert.equal((await api(`/recipes/${pulled.id}`, 'PUT', { title: 'Zorbo pulled pork', ingredients: [{ name: 'x', ref: 'Bao buns' }] })).status, 400, 'a loop');
    const c = await ok(`/recipes/${bao.id}/check`);
    const row = c.ingredients.find((i) => i.ref === pulled.id);
    assert.equal(row.name, 'Zorbo pulled pork');
    assert.equal(row.qty, null);
    assert.equal(row.status, 'missing');
    assert.deepEqual(row.sub_missing.sort(), ['quuxspice', 'zorbo roast']);
    assert.ok(c.missing.some((m) => m.name === 'zorbo roast'));
    await ok('/plan', 'POST', { recipe_id: bao.id });
    const shop = (await ok('/shopping')).plan.map((x) => x.name);
    assert.ok(shop.includes('zorbo roast') && shop.includes('quuxspice') && shop.includes('bao flour'));
    assert.ok(!shop.includes('Zorbo pulled pork') && !shop.includes('zorbo pulled pork'));
    await ok('/items', 'POST', { name: 'Zorbo pulled pork', location: 'freezer' }); // leftovers in the freezer
    const again = await ok(`/recipes/${bao.id}/check`);
    assert.equal(again.ingredients.find((i) => i.ref === pulled.id).status, 'ok');
    assert.ok(!(await ok('/shopping')).plan.some((x) => x.name === 'zorbo roast'));
    await ok(`/recipes/${pulled.id}`, 'DELETE');
    assert.equal((await ok('/recipes')).find((r) => r.id === bao.id).ingredients[1].ref, undefined, 'a deleted recipe turns back into a plain line');
  });

  await test('demo mode: each visitor gets a private English sample household, with reset', async () => {
    const call = async (cookie, path, method = 'GET', body) => {
      const res = await fetch(`http://127.0.0.1:${DEMO}/api${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pantry', ...(cookie ? { Cookie: cookie } : {}) } });
      const set = res.headers.get('set-cookie');
      return { status: res.status, data: await res.json(), cookie: set ? set.split(';')[0] : null };
    };
    const a = await call(null, '/settings');
    assert.ok(a.cookie?.startsWith('pantry_demo='));
    assert.equal(a.data.demo, true);
    assert.equal(a.data.lang, 'en');
    assert.equal(a.data.ai, false);
    const b = await call(null, '/settings');
    assert.notEqual(a.cookie, b.cookie);
    const stock = (await call(a.cookie, '/items')).data;
    assert.ok(stock.length > 40);
    assert.equal((await call(a.cookie, '/plan')).data.meals.length, 3);
    const shop = (await call(a.cookie, '/shopping')).data;
    assert.equal(shop.manual.length, 2);
    assert.equal(shop.plan[0].name, 'zucchini');
    await call(a.cookie, '/items', 'POST', { name: 'dragon fruit', location: 'fridge', qty: 2 });
    assert.equal((await call(a.cookie, '/items')).data.length, stock.length + 1);
    assert.equal((await call(b.cookie, '/items')).data.length, stock.length);
    assert.equal((await call(a.cookie, '/demo/reset', 'POST')).status, 200);
    assert.equal((await call(a.cookie, '/items')).data.length, stock.length);
    assert.notEqual((await call(a.cookie, '/ai/recipes', 'POST', { count: 1 })).status, 200);
    assert.equal((await api('/demo/reset', 'POST')).status, 404);
  });

  console.log(`\n${passed} checks passed`);
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
}
stop();
process.exit(process.exitCode || 0);
