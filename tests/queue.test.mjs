// Offline queue: node tests/queue.test.mjs
import assert from 'node:assert/strict';
import { createQueue, queueable, applyQueue, tempId, opId } from '../public/js/queue.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

t('only shopping-list writes can wait', () => {
  assert.ok(queueable('POST', '/shopping') && queueable('POST', '/shopping/bought') && queueable('DELETE', '/shopping/12'));
  assert.ok(!queueable('GET', '/shopping') && !queueable('POST', '/items') && !queueable('DELETE', '/items/3') && !queueable('POST', '/recipes/bulk') && !queueable('DELETE', '/shopping/x'));
});
t('the queue keeps order, survives a new instance, and can cancel one change', () => {
  const store = mem();
  const q = createQueue(store);
  q.add({ id: 'a', method: 'POST', path: '/shopping', body: { name: 'mjölk' } });
  q.add({ id: 'b', method: 'DELETE', path: '/shopping/4', body: null });
  assert.deepEqual(createQueue(store).list().map((o) => o.id), ['a', 'b']);
  assert.equal(q.cancel('a'), true);
  assert.equal(q.cancel('a'), false);
  q.remove('b');
  assert.equal(q.size(), 0);
});
t('a full queue says no, and broken storage reads as empty', () => {
  const q = createQueue(mem());
  for (let i = 0; i < 200; i++) assert.ok(q.add({ id: 'x' + i, method: 'POST', path: '/shopping', body: { name: 'a' } }));
  assert.equal(q.add({ id: 'over', method: 'POST', path: '/shopping', body: { name: 'a' } }), false);
  const bad = createQueue({ getItem: () => '{not json', setItem: () => { throw new Error('full'); } });
  assert.deepEqual(bad.list(), []);
  assert.equal(bad.add({ id: 'z' }), false);
});
t('ids are unique and fit what the server accepts', () => {
  const ids = new Set(Array.from({ length: 500 }, opId));
  assert.equal(ids.size, 500);
  for (const id of ids) assert.match(id, /^[A-Za-z0-9_-]{8,40}$/);
});
t('waiting changes are laid over the saved list', () => {
  const base = {
    plan: [{ name: 'ris', qty: 2, unit: 'dl', for: ['Gryta'], location: 'pantry' }, { name: 'lök', qty: 2, unit: '', for: ['Gryta'], location: 'pantry' }],
    manual: [{ id: 7, name: 'smör', qty: null, unit: '' }, { id: 8, name: 'ost', qty: 200, unit: 'g' }],
  };
  const ops = [
    { id: 'p1', method: 'POST', path: '/shopping', body: { name: 'mjölk', qty: 2, unit: 'l' } },
    { id: 'p2', method: 'POST', path: '/shopping/bought', body: { name: 'ris', qty: 2, unit: 'dl', location: 'pantry' } },
    { id: 'p3', method: 'POST', path: '/shopping/bought', body: { name: 'smör', qty: null, unit: '', shopping_id: 7 } },
    { id: 'p4', method: 'DELETE', path: '/shopping/8', body: null },
  ];
  const out = applyQueue(base, ops);
  assert.deepEqual(out.plan.map((p) => p.name), ['lök']);
  assert.deepEqual(out.manual.map((m) => [m.id, m.name, !!m.pending]), [[tempId(ops[0]), 'mjölk', true]]);
  assert.equal(base.plan.length, 2, 'the saved answer is not changed');
});
console.log(`${n} queue checks passed`);
