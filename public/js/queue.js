// Shopping-list changes made without a connection. They wait in this phone's storage and are sent in order when it is back online.
// Only the shopping list is queued: it is the one place you really work without signal (in the shop). Pure functions, no DOM,
// so the app and the node tests share them.

const MAX = 200;

/** Which writes can wait: add a line, tick one off, remove one. */
export const queueable = (method, path) =>
  (method === 'POST' && (path === '/shopping' || path === '/shopping/bought')) || (method === 'DELETE' && /^\/shopping\/\d+$/.test(path));

/** A fresh id for one change. The server remembers it, so a retry after a lost answer is not applied twice. */
export const opId = () => 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/** The queue, kept in `storage` (localStorage in the app). */
export function createQueue(storage, key = 'pantry-queue') {
  const read = () => { try { const q = JSON.parse(storage.getItem(key) || '[]'); return Array.isArray(q) ? q : []; } catch { return []; } };
  const write = (q) => { try { storage.setItem(key, JSON.stringify(q)); return true; } catch { return false; } };
  return {
    list: read,
    size: () => read().length,
    /** False when it is full or the storage refuses. */
    add(op) { const q = read(); if (q.length >= MAX) return false; q.push(op); return write(q); },
    remove(id) { write(read().filter((o) => o.id !== id)); },
    /** Removes a change that has not been sent yet (e.g. a line added and removed again while offline). True if it was waiting. */
    cancel(id) { const q = read(); const left = q.filter((o) => o.id !== id); if (left.length === q.length) return false; write(left); return true; },
  };
}

/** The id a line added offline has on screen until the server gives it one. */
export const tempId = (op) => `q${op.id}`;

/** The shopping answer with the waiting changes laid over it, so the list shows what the person did. */
export function applyQueue(s, ops) {
  let plan = [...s.plan], manual = [...s.manual];
  for (const o of ops) {
    const b = o.body || {};
    if (o.method === 'POST' && o.path === '/shopping') {
      manual.push({ id: tempId(o), name: b.name, qty: b.qty ?? null, unit: b.unit || '', pending: true });
    } else if (o.method === 'DELETE') {
      const id = o.path.split('/').pop();
      manual = manual.filter((m) => String(m.id) !== id);
    } else if (o.path === '/shopping/bought') {
      if (b.shopping_id != null) manual = manual.filter((m) => String(m.id) !== String(b.shopping_id));
      else {
        const at = plan.findIndex((p) => p.name === b.name);
        if (at >= 0) plan.splice(at, 1);
      }
    }
  }
  return { ...s, plan, manual };
}
