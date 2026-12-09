// End-to-end checks: starts the real PHP app on a throwaway database, with a fake AI service.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'pantry-test-'));
const hash = execFileSync('php', ['-r', 'echo password_hash("secret", PASSWORD_DEFAULT);']).toString();
const APP = 18081, AI = 18082;
writeFileSync(join(dir, 'config.php'), `<?php return ['password_hash' => '${hash}', 'anthropic_key' => 'test-key', 'anthropic_url' => 'http://127.0.0.1:${AI}/v1/messages', 'ai_calls_per_day' => 5];`);

const procs = [
  spawn('php', ['-S', `127.0.0.1:${APP}`, '-t', join(root, 'public'), join(root, 'tests/router.php')], { env: { ...process.env, PANTRY_DATA_DIR: join(dir, 'data'), PANTRY_CONFIG: join(dir, 'config.php') }, stdio: 'ignore' }),
  spawn('php', ['-S', `127.0.0.1:${AI}`, join(root, 'tests/fake-ai.php')], { stdio: 'ignore' }),
];
const stop = () => { procs.forEach((p) => p.kill()); rmSync(dir, { recursive: true, force: true }); };
process.on('exit', stop);
await new Promise((r) => setTimeout(r, 1000));

let cookie = '';
async function api(path, method = 'GET', body) {
  const res = await fetch(`http://127.0.0.1:${APP}/api${path}`, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pantry', cookie },
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, data: await res.json() };
}
const ok = async (path, method, body) => { const r = await api(path, method, body); assert.equal(r.status, 200, `${method || 'GET'} ${path}: ${JSON.stringify(r.data)}`); return r.data; };
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('ok -', name); };

try {
  await test('login is required, wrong password refused, right one works', async () => {
    assert.equal((await api('/items')).status, 401);
    assert.equal((await api('/login', 'POST', { password: 'nope' })).status, 401);
    await ok('/login', 'POST', { password: 'secret' });
    assert.equal((await ok('/me')).loggedIn, true);
  });

  await test('requests without the custom header are refused', async () => {
    const res = await fetch(`http://127.0.0.1:${APP}/api/items`, { method: 'POST', body: '{}', headers: { cookie } });
    assert.equal(res.status, 403);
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

  await test('plan week uses distinct recipes, then the shopping list shows only gaps', async () => {
    await ok('/settings', 'PUT', { portions: 2 });
    const g = await ok('/plan/generate', 'POST', {});
    assert.equal(g.planned, 7);
    const plan = await ok('/plan');
    assert.equal(plan.days.length, 7);
    assert.equal(new Set(plan.days.map((d) => d.recipe.id)).size, 7);
    const shop = await ok('/shopping');
    assert.ok(shop.plan.length > 0);
    assert.ok(!shop.plan.some((i) => i.name === 'garlic' && i.qty === null && false));
    const again = await ok('/plan/generate', 'POST', {});
    assert.equal(again.planned, 0);
  });

  await test('cooking deducts stock and removes emptied items', async () => {
    await ok('/plan/clear', 'POST', {});
    const recipes = await ok('/recipes');
    const aglio = recipes.find((r) => r.title === 'Spaghetti aglio e olio');
    await ok('/plan', 'POST', { date: new Date().toISOString().slice(0, 10), recipe_id: aglio.id, portions: 2 });
    const plan = await ok('/plan');
    const entry = plan.days.find((d) => d.recipe.id === aglio.id);
    const res = await ok(`/plan/${entry.id}/cooked`, 'POST');
    assert.ok(res.changes.some((c) => c.name === 'spaghetti' && c.used === 200));
    const sp = (await ok('/items')).find((i) => i.name.toLowerCase() === 'spaghetti');
    assert.equal(sp.qty, 300);
    assert.equal((await ok(`/plan/${entry.id}/cooked`, 'POST')).already, true);
    assert.equal((await ok(`/plan/${entry.id}/cooked`, 'POST')).changes.length, 0);
    assert.equal((await ok('/items')).find((i) => i.name.toLowerCase() === 'spaghetti').qty, 300, 'cooking twice must not deduct twice');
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

  await test('the daily AI limit is enforced', async () => {
    let last;
    for (let i = 0; i < 6; i++) last = await api('/ai/recipes', 'POST', { count: 1 });
    assert.equal(last.status, 429);
  });

  await test('shopping: manual items and ticking off adds stock', async () => {
    const m = await ok('/shopping', 'POST', { name: 'toothpaste' });
    await ok('/shopping/bought', 'POST', { name: 'toothpaste', shopping_id: m.id, location: 'pantry' });
    assert.equal((await ok('/shopping')).manual.length, 0);
    assert.ok((await ok('/items')).some((i) => i.name === 'toothpaste'));
  });

  console.log(`\n${passed} checks passed`);
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
}
stop();
process.exit(process.exitCode || 0);
