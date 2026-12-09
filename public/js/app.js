// Pantry: a small single-page app. Vanilla JS, no build step.
import { lang, setLang, locale, uLabel } from './i18n.js';
import { parseRecipes, parseRecipeCsv } from './recipeparse.js';
import { parseLine, repairIngredient, formatLine } from './amount.js';
import { createQueue, queueable, opId, applyQueue, tempId } from './queue.js';

const $app = document.getElementById('app');
const state = { settings: { portions: 3, meals: 5, household: '', ai: false }, stockFilter: 'all', stockSearch: '', ideas: [], wish: '', anchors: [] };

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const daysUntil = (date) => Math.round((new Date(`${date}T12:00:00`) - new Date(`${today()}T12:00:00`)) / 86400000);
const num = (n) => String(Math.round(n * 100) / 100);
const amount = (qty, unit) => (qty == null ? '' : `${num(qty)}${unit ? ' ' + uLabel(unit, qty) : ''}`.trim());
const LOC = { fridge: 'Fridge', freezer: 'Freezer', pantry: 'Pantry', spice: 'Spices' };
const UNITS = ['', 'g', 'kg', 'ml', 'dl', 'l'];

const raw = (path, { method = 'GET', body, op } = {}) => fetch(`api${path}`, {
  method,
  credentials: 'same-origin',
  headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pantry', ...(op ? { 'X-Op-Id': op } : {}) },
  body: body ? JSON.stringify(body) : undefined,
  signal: op && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,   // a change on a bad connection waits in the queue instead of hanging
});

async function api(path, { method = 'GET', body, op } = {}) {
  let res;
  try {
    res = await raw(path, { method, body, op });
  } catch {
    showOffline(true);
    const e = new Error('You are offline. Changes can’t be saved until you’re back online.');
    e.offline = true;
    throw e;
  }
  // The service worker answers from its saved copy when there is no connection.
  if (method === 'GET') showOffline(res.headers.get('X-From-Cache') === '1');
  const rev = res.headers.get('X-Pantry-Rev');
  if (rev && path !== '/rev') { if (method !== 'GET') state.rev = rev; else state.rev ??= rev; }
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

// ---------- changes made without a connection ----------
// Only the shopping list. Each change has an id; if the phone can't reach the server the change waits in localStorage and is
// sent, in order, when it can. The server remembers ids, so a change whose answer got lost is never applied twice.
const queue = createQueue((() => { try { return localStorage; } catch { return { getItem: () => null, setItem: () => {} }; } })());

async function change(method, path, body) {
  if (!queueable(method, path)) return api(path, { method, body });
  const id = opId();
  try {
    return await api(path, { method, body, op: id });
  } catch (e) {
    if (!e.offline) throw e;
    if (!queue.add({ id, method, path, body: body ?? null })) throw new Error('Too many changes are waiting to be sent. Get back online first.');
    syncBar();
    return { queued: true, id };
  }
}

let flushing = false;
/** Sends the waiting changes, oldest first. Stops at the first one that can't get through; returns how many were sent. */
async function flushQueue() {
  if (flushing || !queue.size()) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const op of queue.list()) {
      let res;
      try { res = await raw(op.path, { method: op.method, body: op.body, op: op.id }); } catch { showOffline(true); break; }
      if (res.status >= 500) break;                                   // the server is struggling: keep it and try again later
      if (!res.ok && res.status !== 404) {                            // refused for good (404 means the line is already gone, which is what was wanted)
        let msg = ''; try { msg = (await res.json()).error || ''; } catch { /* no body */ }
        toast(msg || 'One change could not be saved.');
      }
      queue.remove(op.id);
      sent++;
    }
  } finally { flushing = false; syncBar(); }
  if (sent) {
    showOffline(false);
    toast(sent === 1 ? '1 change sent' : `${sent} changes sent`);
    const editing = document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if (!editing) route();
  }
  return sent;
}

/** A thin bar while the app shows its saved copy or has changes it hasn't been able to send yet. */
function showOffline(on) { state.offline = on; syncBar(); }
function syncBar() {
  let bar = document.getElementById('offline');
  const n = queue.size();
  if (!state.offline && !n) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'offline'; bar.className = 'offline'; bar.setAttribute('role', 'status');
    document.body.append(bar);
  }
  bar.replaceChildren();
  if (state.offline) bar.append(Object.assign(document.createElement('span'), { textContent: 'Offline: showing the last saved copy. Shopping list changes wait here and are sent later; other changes can’t be saved.' }));
  if (n) bar.append(Object.assign(document.createElement('span'), { textContent: n === 1 ? '1 change waiting to be sent.' : `${n} changes waiting to be sent.` }));
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 3600);
}

/** Run an action; show errors as a toast. */
async function attempt(fn) {
  try { return await fn(); } catch (e) { toast(e.message); return undefined; }
}

/** One dialog at a time. Returns the element; `html` goes inside the padded body. */
function sheet(html, mount) {
  document.querySelectorAll('dialog[data-sheet]').forEach((d) => d.close());
  const d = document.createElement('dialog');
  d.dataset.sheet = '1';
  d.innerHTML = `<div class="body">${html}</div>`;
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
  mount?.(d);
  return d;
}

/** In a recipe, "@Pulled pork" points to another saved recipe (no amount): the server turns the title into the recipe. */
function parseIng(line) {
  const m = line.match(/^\s*@\s*(.+?)\s*$/);
  return m ? { name: m[1], qty: null, unit: '', ref: m[1] } : parseLine(line);
}
/** CSV (name,location,qty,unit,expires; header optional) -> items for the review screen. */
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const t = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',' || c === ';') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell); rows.push(row);
  const clean = rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
  if (!clean.length) return [];
  const cols = { name: 0, location: 1, qty: 2, unit: 3, expires: 4 };
  const head = clean[0].map((x) => x.toLowerCase());
  if (head.includes('name') || head.includes('item')) {
    clean.shift();
    head.forEach((h, n) => { const k = h === 'item' ? 'name' : h === 'amount' || h === 'quantity' ? 'qty' : h === 'where' ? 'location' : h === 'use by' || h === 'expiry' ? 'expires' : h; if (k in cols) cols[k] = n; });
  }
  const locs = { fridge: 'fridge', freezer: 'freezer', pantry: 'pantry', spice: 'spice', spices: 'spice', 'spice rack': 'spice' };
  return clean.map((r) => {
    const g = (k) => r[cols[k]] ?? '';
    const qty = parseFloat(g('qty').replace(',', '.'));
    let unit = g('unit').toLowerCase();
    if (!UNITS.includes(unit)) unit = '';
    const loc = locs[g('location').toLowerCase()] || 'pantry';
    const exp = /^\d{4}-\d{2}-\d{2}$/.test(g('expires')) ? g('expires') : null;
    return { name: g('name'), qty: Number.isFinite(qty) && loc !== 'spice' ? qty : null, unit, location: loc, expires: exp };
  }).filter((i) => i.name);
}
const splitLines = (s) => s.split(/\n|,(?!\d)/).map((x) => x.trim()).filter(Boolean);

function expiryTag(date) {
  if (!date) return '';
  const n = daysUntil(date);
  if (n < 0) return `<span class="tag bad">expired</span>`;
  if (n === 0) return `<span class="tag bad">today</span>`;
  if (n <= 3) return `<span class="tag warn">${n} d</span>`;
  return `<span class="tag">${new Date(`${date}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}</span>`;
}

// ---------- boot ----------
async function boot() {
  state.settings = await api('/settings');
  setLang(state.settings.lang);
  route();
  if (!state.settings.demo) { registerWorker(); watchOtherPhone(); }
  window.addEventListener('online', flushQueue);
  flushQueue();
  syncBar();
}

/** Keeps the app and the lists openable without a connection (a shop basement): the worker saves the last answer of every read. */
function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  // Make sure the lists that matter in a shop are saved even if this phone hasn't opened them yet (once the worker handles this page's requests).
  const warm = () => ['/items', '/plan', '/shopping', '/settings'].forEach((p) => fetch(`api${p}`, { headers: { 'X-Requested-With': 'pantry' } }).catch(() => {}));
  navigator.serviceWorker.register('sw.js').then(() => {
    if (navigator.serviceWorker.controller) warm();
    else navigator.serviceWorker.addEventListener('controllerchange', warm, { once: true });
  }).catch(() => { /* no worker: the app works as before, just not offline */ });
}

/** When the other phone changes something, show it here: ask for the change counter while the app is open and re-draw if it moved. */
function watchOtherPhone() {
  let busy = false;
  const check = async () => {
    if (busy || document.hidden || state.rev == null) return;
    busy = true;
    try {
      const { rev } = await api('/rev');
      if (queue.size() && await flushQueue()) return;       // sent some changes: the list was drawn again
      const editing = document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if (rev !== state.rev && !editing) { const keep = rev; route(); state.rev = keep; }
    } catch { /* offline: try again later */ } finally { busy = false; }
  };
  let every = 15000;
  try { every = Number(localStorage.getItem('pantry-poll-ms')) || every; } catch { /* default */ }
  setInterval(check, every);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
}

// ---------- shell + routing ----------
const ICONS = {
  stock: '<path d="M4 7h16l-1.5 12a2 2 0 0 1-2 1.7H7.5a2 2 0 0 1-2-1.7z"/><path d="M8 7c0-2.5 1.5-4 4-4s4 1.5 4 4"/>',
  cook: '<path d="M4 11h16v3a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z"/><path d="M9 4c0 2 2 2 2 4M14 4c0 2 2 2 2 4"/>',
  plan: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  shop: '<path d="M5 6h15l-1.6 9H7.2z"/><path d="M5 6 4 3H2"/><circle cx="9" cy="19.5" r="1.2"/><circle cx="17" cy="19.5" r="1.2"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
};
const TABS = [['stock', 'Stock'], ['cook', 'Cook'], ['plan', 'Plan'], ['shop', 'Shop'], ['more', 'More']];

/** Public demo only: says what this is and lets a visitor start over. The note can be dismissed (remembered per browser);
 * Reset then lives on the More page. */
const NOTE_KEY = 'pantry-demo-note-hidden';
let noteHidden = (() => { try { return localStorage.getItem(NOTE_KEY) === '1'; } catch { return false; } })();
const demoNote = () => (state.settings.demo && !noteHidden
  ? `<div class="demo-note"><span>This is a demo with sample data. Your changes stay private to you and are cleared after a day.</span><div class="row"><button class="btn small" id="demoreset">Reset demo</button><button class="icon-btn" id="demohide" aria-label="Dismiss" title="Dismiss">×</button></div></div>`
  : '');

const resetDemo = () => attempt(async () => {
  await api('/demo/reset', { method: 'POST' });
  state.settings = await api('/settings');
  setLang(state.settings.lang);
  state.ideas = []; state.anchors = []; state.wish = '';
  route();
  toast('Demo reset');
});

function shell(active, content) {
  $app.innerHTML = `<div class="shell"><nav class="nav" aria-label="Main">${TABS.map(([id, label]) =>
    `<a href="#/${id}" ${id === active ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg>${label}</a>`).join('')}</nav>
    <main>${demoNote()}${content}</main></div>`;
  document.getElementById('demoreset')?.addEventListener('click', resetDemo);
  document.getElementById('demohide')?.addEventListener('click', () => {
    noteHidden = true;
    try { localStorage.setItem(NOTE_KEY, '1'); } catch { /* private mode: hidden until reload */ }
    document.querySelector('.demo-note')?.remove();
  });
}

function route() {
  state.rev = null;
  const id = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'stock';
  ({ stock: viewStock, cook: viewCook, plan: viewPlan, shop: viewShop, more: viewMore }[id] || viewStock)();
}
window.addEventListener('hashchange', route);

const busy = (el, on) => { if (el) { el.disabled = on; el.dataset.label ??= el.textContent; el.innerHTML = on ? '<span class="spin"></span>' : el.dataset.label; } };

// ---------- stock ----------
async function viewStock() {
  shell('stock', '<div class="boot">Loading…</div>');
  const items = await attempt(() => api('/items'));
  if (!items) return;
  const q = state.stockSearch.trim().toLowerCase();
  const counts = { all: items.length };
  for (const k of Object.keys(LOC)) counts[k] = items.filter((i) => i.location === k).length;
  const shown = items.filter((i) => (state.stockFilter === 'all' || i.location === state.stockFilter) && (!q || i.name.toLowerCase().includes(q)));
  const soon = items.filter((i) => i.expires && daysUntil(i.expires) <= 3);

  const row = (i) => `<button class="item" data-id="${i.id}">
      <div class="main"><div class="name">${esc(i.name)}</div>${state.stockFilter === 'all' ? `<div class="sub">${LOC[i.location]}</div>` : ''}</div>
      ${expiryTag(i.expires)}<span class="qty">${esc(amount(i.qty, i.unit) || (i.location === 'spice' ? '' : 'have'))}</span></button>`;
  let list = '';
  if (!items.length) {
    list = `<div class="empty"><p>Nothing in stock yet.</p><p>The quickest start: photograph a grocery receipt or a shelf.</p></div>`;
  } else if (!shown.length) {
    list = `<div class="empty">Nothing matches.</div>`;
  } else if (state.stockFilter === 'all' && !q) {
    list = Object.keys(LOC).map((k) => {
      const g = shown.filter((i) => i.location === k);
      return g.length ? `<p class="label group-title">${LOC[k]} · ${g.length}</p>${g.map(row).join('')}` : '';
    }).join('');
  } else {
    list = shown.map(row).join('');
  }

  shell('stock', `
    <div class="head"><div><h1>Stock</h1><p class="lede">${items.length} items in fridge, freezer, pantry and spice rack</p></div>
      <button class="btn primary" id="add">+ Add</button></div>
    ${soon.length ? `<a class="banner card raised" href="#/cook"><span><b>${soon.length} to use soon</b><br><span class="muted">${esc(soon.slice(0, 4).map((i) => i.name).join(', '))}${soon.length > 4 ? '…' : ''}</span></span><span>›</span></a>` : ''}
    <input type="search" id="search" placeholder="Search stock" value="${esc(state.stockSearch)}" aria-label="Search stock">
    <div class="chips" role="group" aria-label="Where">${[['all', 'All'], ...Object.entries(LOC)].map(([k, l]) =>
      `<button class="chip" data-f="${k}" aria-pressed="${state.stockFilter === k}">${l} ${counts[k]}</button>`).join('')}</div>
    <div class="list">${list}</div>`);

  document.getElementById('add').onclick = () => addSheet();
  document.getElementById('search').oninput = (e) => {
    state.stockSearch = e.target.value;
    clearTimeout(viewStock.t);
    viewStock.t = setTimeout(() => { viewStock(); document.getElementById('search')?.focus(); }, 250);
  };
  document.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { state.stockFilter = b.dataset.f; viewStock(); }));
  document.querySelectorAll('.item').forEach((b) => (b.onclick = () => editItem(items.find((i) => i.id === +b.dataset.id))));
}

function editItem(it) {
  sheet(`
    <h2>Edit item</h2>
    <form id="f" class="stack">
      <label class="field">Name<input type="text" name="name" value="${esc(it.name)}" required></label>
      <div class="row"><label class="field grow">Amount<input type="number" name="qty" step="any" min="0" inputmode="decimal" value="${it.qty ?? ''}" placeholder="not tracked"></label>
        <label class="field grow">Unit<select name="unit">${UNITS.map((u) => `<option value="${u}" ${u === it.unit ? 'selected' : ''}>${u || 'pieces'}</option>`).join('')}</select></label></div>
      <div class="row"><label class="field grow">Where<select name="location">${Object.entries(LOC).map(([k, l]) => `<option value="${k}" ${k === it.location ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field grow">Use by<input type="date" name="expires" value="${it.expires ?? ''}"></label></div>
      <div class="sticky-actions"><button class="btn primary" type="submit">Save</button>
        <button class="btn danger" type="button" id="del">Used up</button><button class="btn" type="button" data-close>Cancel</button></div>
    </form>`, (d) => {
    d.querySelector('#f').onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      attempt(async () => {
        await api(`/items/${it.id}`, { method: 'PUT', body: { name: f.name.value, qty: f.qty.value === '' ? null : +f.qty.value, unit: f.unit.value, location: f.location.value, expires: f.expires.value || null } });
        d.close(); viewStock();
      });
    };
    d.querySelector('#del').onclick = () => attempt(async () => { await api(`/items/${it.id}`, { method: 'DELETE' }); d.close(); viewStock(); toast(`${it.name} removed`); });
  });
}

function addSheet() {
  const ai = state.settings.ai;
  sheet(`
    <h2>Add to stock</h2>
    <form id="quick" class="stack">
      <label class="field">Type it (one per line, or separated by commas)
        <textarea name="text" placeholder="2 eggs&#10;500 g flour&#10;cumin, paprika, oregano" autofocus></textarea></label>
      <div class="row"><label class="field grow">Amount<input type="number" name="qty" step="any" min="0" inputmode="decimal" placeholder="not tracked"></label>
        <label class="field grow">Unit<select name="unit">${UNITS.map((u) => `<option value="${u}">${u || 'pieces'}</option>`).join('')}</select></label></div>
      <p class="muted" id="qhint" hidden>Several items: write the amount in each line, like 2 eggs.</p>
      <div class="row"><label class="field grow">Where<select name="location"><option value="">Decide for me</option>${Object.entries(LOC).map(([k, l]) => `<option value="${k}" ${k === state.stockFilter ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field grow">Use by (optional)<input type="date" name="expires"></label></div>
      <button class="btn primary" type="submit">Add</button>
    </form>
    <p class="label">Or read it from a photo</p>
    <div class="stack">
      <label class="btn block ${ai ? '' : 'muted'}">📷 Scan a receipt<input type="file" accept="image/*" multiple hidden id="rcpt" ${ai ? '' : 'disabled'}></label>
      <label class="btn block ${ai ? '' : 'muted'}">🗄️ Photo of a shelf<input type="file" accept="image/*" multiple hidden id="shelf" ${ai ? '' : 'disabled'}></label>
      <details><summary class="muted">Paste receipt text instead</summary>
        <div class="stack"><textarea id="paste" placeholder="Paste the lines from an online order or e-receipt"></textarea>
        <button class="btn" id="pastego" ${ai ? '' : 'disabled'}>Read it</button></div></details>
      <details><summary class="muted">Import a CSV (name, location, amount, unit)</summary>
        <div class="stack"><label class="btn block">Choose a CSV file<input type="file" accept=".csv,text/csv,text/plain" hidden id="csvfile"></label>
        <textarea id="csvtext" placeholder="Or paste CSV here"></textarea>
        <button class="btn" id="csvgo">Review CSV</button></div></details>
      ${ai ? '<p class="muted">You review everything before it is saved. Quantities that can’t be read stay blank.</p>' : state.settings.demo ? '<p class="muted">Photo reading is switched off in this demo. Typing and CSV import work.</p>' : '<p class="err">Photo reading needs the AI key on the server (see README).</p>'}
    </div>
    <button class="btn" data-close>Close</button>`, (d) => {
    const quick = d.querySelector('#quick');
    const several = () => {
      const many = splitLines(quick.text.value).map(parseLine).filter(Boolean).length > 1;
      quick.qty.disabled = quick.unit.disabled = many;
      d.querySelector('#qhint').hidden = !many;
    };
    quick.text.addEventListener('input', several);
    d.querySelector('#quick').onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const lines = splitLines(f.text.value).map(parseLine).filter(Boolean);
      if (!lines.length) return;
      // one item typed without an amount of its own: the Amount and Unit fields fill it in
      if (lines.length === 1 && lines[0].qty == null && f.qty.value !== '' && +f.qty.value > 0) { lines[0].qty = +f.qty.value; lines[0].unit = f.unit.value; }
      attempt(async () => {
        await api('/items/bulk', { method: 'POST', body: { items: lines.map((l) => ({ ...l, location: f.location.value, expires: f.expires.value || null })) } });
        d.close(); viewStock(); toast(`${lines.length} added`);
      });
    };
    const scan = (mode) => async (e) => {
      const files = [...e.target.files].slice(0, 4);
      if (!files.length) return;
      d.querySelector('.body').innerHTML = `<p><span class="spin"></span> Reading ${files.length > 1 ? 'photos' : 'photo'}…</p>`;
      const images = await Promise.all(files.map(shrink));
      readIntake(d, { mode, images });
    };
    d.querySelector('#rcpt').onchange = scan('receipt');
    d.querySelector('#shelf').onchange = scan('shelf');
    const fromCsv = (text) => {
      const items = parseCsv(text).slice(0, 200);
      if (!items.length) { toast('Found no items in that CSV.'); return; }
      reviewIntake(d, items);
    };
    d.querySelector('#csvgo').onclick = () => fromCsv(d.querySelector('#csvtext').value);
    d.querySelector('#csvfile').onchange = async (e) => { const f = e.target.files[0]; if (f) fromCsv(await f.text()); };
    d.querySelector('#pastego').onclick = () => {
      const text = d.querySelector('#paste').value.trim();
      if (!text) return;
      d.querySelector('.body').innerHTML = `<p><span class="spin"></span> Reading…</p>`;
      readIntake(d, { mode: 'receipt', text });
    };
  });
}

/** Downscale a photo in the browser so uploads stay small. */
async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  const data = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
  return { media_type: 'image/jpeg', data };
}

async function readIntake(d, payload) {
  try {
    const { items } = await api('/ai/intake', { method: 'POST', body: payload });
    if (!items.length) { d.close(); toast('Found no food items. Try a clearer photo.'); return; }
    reviewIntake(d, items);
  } catch (e) {
    d.close();
    toast(e.message);
  }
}

function reviewIntake(d, items) {
  d.querySelector('.body').innerHTML = `
    <h2>Check before saving</h2>
    <p class="muted">Fix names, amounts and places. Untick what you don’t want. Dates are estimates for fresh food.</p>
    <form id="rev">${items.map((i, n) => `
      <div class="rev" data-n="${n}">
        <input type="text" name="name" value="${esc(i.name)}" aria-label="Name">
        <input type="number" name="qty" step="any" min="0" inputmode="decimal" value="${i.qty ?? ''}" placeholder="amt" aria-label="Amount">
        <select name="unit" aria-label="Unit">${UNITS.map((u) => `<option value="${u}" ${u === i.unit ? 'selected' : ''}>${u || 'pcs'}</option>`).join('')}</select>
        <div class="full">
          <select name="location" aria-label="Where">${Object.entries(LOC).map(([k, l]) => `<option value="${k}" ${k === i.location ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <input type="date" name="expires" value="${i.expires ?? ''}" aria-label="Use by">
        </div>
        <label class="row muted"><input type="checkbox" name="keep" checked> Add this</label>
      </div>`).join('')}
      <div class="sticky-actions"><button class="btn primary" type="submit">Add to stock</button><button class="btn" type="button" data-close>Cancel</button></div>
    </form>`;
  d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
  d.querySelectorAll('.rev').forEach((r) => r.querySelector('[name=keep]').addEventListener('change', (e) => r.classList.toggle('off', !e.target.checked)));
  d.querySelector('#rev').onsubmit = (e) => {
    e.preventDefault();
    const rows = [...d.querySelectorAll('.rev')].filter((r) => r.querySelector('[name=keep]').checked).map((r) => {
      const g = (n) => r.querySelector(`[name=${n}]`).value;
      return { name: g('name'), qty: g('qty') === '' ? null : +g('qty'), unit: g('unit'), location: g('location'), expires: g('expires') || null };
    });
    attempt(async () => {
      const res = await api('/items/bulk', { method: 'POST', body: { items: rows } });
      d.close(); viewStock(); toast(`${res.added} added to stock`);
    });
  };
}

// ---------- cook ----------
const fitClass = (r) => { const f = r.total ? r.have / r.total : 1; return f >= 0.99 ? '' : f >= 0.6 ? 'mid' : 'low'; };

function recipeCard(r, extra = '') {
  const f = r.total ? Math.round((r.have / r.total) * 100) : 100;
  return `<button class="recipe" data-r="${r.recipe.id}">
    <div class="row between"><span class="t">${esc(r.recipe.title)}</span>${extra}</div>
    <div class="fit ${fitClass(r)}"><i class="w${f}"></i></div>
    <div class="tags">
      ${r.recipe.minutes ? `<span class="tag">${r.recipe.minutes} min</span>` : ''}
      <span class="tag ${r.missing.length ? '' : 'good'}">${r.missing.length ? `${r.have} of ${r.total} in stock` : 'all in stock'}</span>
      ${r.missing.slice(0, 3).map((m) => `<span class="tag ${m.status === 'short' ? 'warn' : 'bad'}">${m.status === 'short' ? 'more ' : 'need '}${esc(m.name)}</span>`).join('')}
      ${r.missing.length > 3 ? `<span class="tag">+${r.missing.length - 3}</span>` : ''}
      ${r.expiring.slice(0, 2).map((e) => `<span class="tag accent">uses ${esc(e.name)}</span>`).join('')}
    </div></button>`;
}

/** The fit bar's width comes from a class, because inline styles are blocked by the page's security policy. */
function applyFit(root) {
  root.querySelectorAll('.fit > i').forEach((i) => { const m = i.className.match(/^w(\d+)$/); if (m) { i.style.width = `${m[1]}%`; i.className = ''; } });
}

const suggestUrl = (extra = {}) => {
  const q = new URLSearchParams({ portions: state.settings.portions, include: state.ideas.join(','), anchors: state.anchors.join(','), ...extra });
  return `/suggest?${q}`;
};

async function viewCook() {
  shell('cook', '<div class="boot">Loading…</div>');
  const s = await attempt(() => api(suggestUrl()));
  if (!s) return;
  const withA = state.anchors.length > 0;
  const isIdea = (r) => state.ideas.includes(r.recipe.id);
  const ideas = s.results.filter(isIdea);
  const mine = s.results.filter((r) => !isIdea(r));
  const section = (title, arr, hint) => arr.length ? `<div class="stack"><p class="label">${title}</p>${hint ? `<p class="muted">${hint}</p>` : ''}${arr.map((r) => recipeCard(r)).join('')}</div>` : '';

  let body;
  if (withA) {
    body = `${section('From your recipes', mine, 'Anything else you need goes on the shopping list.')}
      ${mine.length ? '' : `<div class="empty">None of your saved recipes use ${esc(state.anchors.join(' and '))}.${state.settings.ai ? ' Ask Claude for ideas.' : ''}</div>`}`;
  } else {
    body = `${section('Ready to cook', mine.filter((r) => !r.missing.length))}
      ${section('Nearly there', mine.filter((r) => r.missing.length && r.missing.length <= 2), 'One or two things to pick up.')}
      ${section('Needs a shop', mine.filter((r) => r.missing.length > 2).slice(0, 6))}
      ${!mine.length ? '<div class="empty">No recipes yet. Add one with the buttons above.</div>' : ''}
      ${s.total > s.results.length ? `<p class="muted">Showing the ${s.results.length} best matches of ${s.total} recipes. Name an ingredient above to narrow it down.</p>` : ''}`;
  }

  shell('cook', `
    <div class="head"><div><h1>Cook</h1><p class="lede">Matched against what you have, for ${s.portions} portions</p></div>
      <div class="stepper" role="group" aria-label="Portions"><button id="pm" aria-label="Fewer portions">−</button><output>${state.settings.portions}</output><button id="pp" aria-label="More portions">+</button></div></div>
    <form id="ask" class="card raised stack">
      <label class="field">Cook with only these (optional)
        <input type="text" name="anchors" maxlength="200" placeholder="ground beef, spinach" value="${esc(state.anchors.join(', '))}"></label>
      <p class="muted">Name the few things you want to use. Everything else comes from the shop, whatever else you have at home.</p>
      <label class="field">Anything else? (optional)
        <input type="text" name="wish" maxlength="300" placeholder="quick, no oven, something the baby can share" value="${esc(state.wish)}"></label>
      <div class="row wrap"><button class="btn primary grow" type="submit" ${state.settings.ai ? '' : 'disabled'}>Ask Claude</button>
        <button class="btn grow" type="button" id="search">Search my recipes</button></div>
      ${state.settings.ai ? '' : state.settings.demo ? '<p class="muted">Claude suggestions are switched off in this demo. The saved recipes, the plan and the shopping list all work.</p>' : '<p class="err">Claude needs the API key on the server (see README).</p>'}
      ${withA ? `<div class="row between"><span class="tag accent">Cooking with: ${esc(state.anchors.join(', '))}</span><button class="btn small" type="button" id="clear">Clear</button></div>` : ''}
    </form>
    ${ideas.length ? `<div class="stack"><p class="label">New ideas from Claude</p>${ideas.map((r) => recipeCard(r, '<span class="tag accent">new</span>')).join('')}</div>` : ''}
    <div class="head"><p class="label">Your recipes</p><div class="row"><button class="btn small" id="impr">Import</button><button class="btn small" id="newr">+ New</button></div></div>
    ${body}`);
  applyFit($app);
  document.getElementById('newr').onclick = () => recipeEditor(null, viewCook);
  document.getElementById('impr').onclick = async () => {
    const all = await attempt(() => api('/recipes?brief=1'));
    if (all) recipeImport(all.map((r) => r.title), viewCook);
  };

  const setPortions = (n) => attempt(async () => { state.settings = await api('/settings', { method: 'PUT', body: { portions: n } }); viewCook(); });
  document.getElementById('pm').onclick = () => setPortions(Math.max(1, state.settings.portions - 1));
  document.getElementById('pp').onclick = () => setPortions(Math.min(12, state.settings.portions + 1));
  const readForm = () => {
    const f = document.getElementById('ask');
    state.anchors = splitLines(f.anchors.value);
    state.wish = f.wish.value;
  };
  document.getElementById('search').onclick = () => { readForm(); viewCook(); };
  document.getElementById('clear')?.addEventListener('click', () => { state.anchors = []; state.ideas = []; viewCook(); });
  document.getElementById('ask').onsubmit = async (e) => {
    e.preventDefault();
    readForm();
    const btn = e.target.querySelector('button[type=submit]');
    busy(btn, true);
    const r = await attempt(() => api('/ai/recipes', { method: 'POST', body: { count: 3, wish: state.wish, anchors: state.anchors, exclude: ideas.map((x) => x.recipe.title) } }));
    busy(btn, false);
    if (r) { state.ideas = r.results.map((x) => x.recipe.id); viewCook(); }
  };
  $app.querySelectorAll('.recipe').forEach((b) => (b.onclick = () => recipeSheet(+b.dataset.r)));
}

/** opts: onChange (re-render after a change), planId (opened from the plan: then it can be replaced or ticked off). */
async function recipeSheet(id, opts = {}) {
  const { onChange, planId } = opts;
  const c = await attempt(() => api(`/recipes/${id}/check?portions=${state.settings.portions}`));
  if (!c) return;
  const r = c.recipe;
  const done = onChange || route;
  const mark = (i) => (i.status === 'ok' ? '<span class="good">✓</span>' : i.status === 'optional' ? '<span class="muted">○</span>' : i.status === 'short' ? '<span class="warn">±</span>' : '<span class="bad">✗</span>');
  const sc = c.portions / Math.max(1, r.portions);
  sheet(`
    <div><h2>${esc(r.title)}</h2>
    <p class="muted">${r.minutes ? r.minutes + ' min · ' : ''}${c.portions} portions · ${r.source === 'ai' ? 'from Claude' : r.source === 'starter' ? 'starter recipe' : 'yours'}</p></div>
    ${r.note ? `<div class="note">${esc(r.note)}</div>` : ''}
    <div>${c.ingredients.map((i) => `<div class="ing"><span class="mark">${mark(i)}</span><span>${i.ref ? `<button class="linkbtn" data-ref="${i.ref}">${esc(i.name)}</button>${i.sub_missing?.length ? ` <span class="warn">(need ${esc(i.sub_missing.join(', '))})</span>` : ''}` : esc(i.name)}${i.status === 'short' ? ` <span class="warn">(short ${esc(num(i.short))} ${esc(uLabel(i.unit, i.short))})</span>` : ''}${i.opt ? ' <span class="muted">optional</span>' : ''}${i.expires ? ' <span class="tag accent">use soon</span>' : ''}</span><span class="q">${esc(i.qty == null ? '' : amount(Math.round(i.qty * sc * 10) / 10, i.unit))}</span></div>`).join('')}</div>
    ${r.steps.length ? `<ol class="steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    <div class="sticky-actions">
      ${planId ? '<button class="btn primary" id="replace">Replace this dinner</button>' : '<button class="btn primary" id="plan">Add to this week</button>'}
      <button class="btn" id="cooked">Cooked it</button>
      ${r.saved ? '<button class="btn" id="edit">Edit</button>' : '<button class="btn" id="keep">Save recipe</button><button class="btn" id="nope">Not this one</button>'}
      <button class="btn" data-close>Close</button>
    </div>`, (d) => {
    d.querySelectorAll('[data-ref]').forEach((b) => b.addEventListener('click', () => recipeSheet(+b.dataset.ref, { onChange })));
    d.querySelector('#plan')?.addEventListener('click', () => addToWeek(d, r, done));
    d.querySelector('#replace')?.addEventListener('click', () => { d.close(); swapSheet({ planId, title: r.title }, done); });
    d.querySelector('#cooked').onclick = () => attempt(async () => {
      if (planId) await markCooked(planId);
      else toastCooked(await api(`/recipes/${r.id}/cooked`, { method: 'POST', body: { portions: state.settings.portions } }));
      d.close(); done();
    });
    d.querySelector('#keep')?.addEventListener('click', () => attempt(async () => { await api(`/recipes/${r.id}/keep`, { method: 'POST' }); toast('Saved to your recipes'); d.close(); done(); }));
    d.querySelector('#nope')?.addEventListener('click', () => { d.close(); dismissIdea(r); });
    d.querySelector('#edit')?.addEventListener('click', () => recipeEditor(r, done));
  });
}

/** Throw away a suggestion from Claude and ask for one more like it. */
async function dismissIdea(r) {
  await attempt(() => api(`/recipes/${r.id}`, { method: 'DELETE' }));
  const others = state.ideas.filter((x) => x !== r.id);
  state.ideas = others;
  if (state.settings.ai) {
    toast('Looking for another…');
    const res = await attempt(() => api('/ai/recipes', { method: 'POST', body: { count: 1, wish: state.wish, anchors: state.anchors, exclude: [r.title] } }));
    if (res) state.ideas = [...others, ...res.results.map((x) => x.recipe.id)];
  }
  viewCook();
}

/** Put a recipe into this week's dinners; if the week is full, choose which dinner it replaces. */
async function addToWeek(d, r, done) {
  const p = await attempt(() => api('/plan'));
  if (!p) return;
  if (p.meals.length < p.slots) {
    await attempt(async () => { await api('/plan', { method: 'POST', body: { recipe_id: r.id, portions: state.settings.portions } }); d.close(); toast('Added to this week'); done(); });
    return;
  }
  d.querySelector('.body').innerHTML = `<h2>The week is full</h2><p class="muted">Which dinner should “${esc(r.title)}” replace?</p>
    <div class="stack">${p.meals.map((m) => `<button class="btn block" data-p="${m.id}">${esc(m.recipe.title)}${m.cooked ? ' (cooked)' : ''}</button>`).join('')}</div>
    <button class="btn" data-close>Cancel</button>`;
  d.querySelector('[data-close]').onclick = () => d.close();
  d.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => attempt(async () => {
    await api('/plan', { method: 'POST', body: { replace_id: +b.dataset.p, recipe_id: r.id, portions: state.settings.portions } });
    d.close(); toast('Replaced'); done();
  })));
}

async function markCooked(planId) {
  toastCooked(await api(`/plan/${planId}/cooked`, { method: 'POST' }));
}

function toastCooked(res) {
  const used = (res.changes || []).filter((c) => c.used != null);
  toast(used.length ? `Stock updated: ${used.slice(0, 3).map((c) => `${c.name} −${amount(c.used, c.unit)}`).join(', ')}${used.length > 3 ? '…' : ''}` : 'Marked as cooked');
}

// ---------- plan ----------
async function viewPlan() {
  shell('plan', '<div class="boot">Loading…</div>');
  const p = await attempt(() => api('/plan'));
  if (!p) return;
  const empty = Math.max(0, p.slots - p.meals.length);
  const todo = p.meals.filter((m) => !m.cooked && m.missing.length).length;
  const slots = [...p.meals, ...Array.from({ length: empty }, () => null)];

  shell('plan', `
    <div class="head"><div><h1>Plan</h1><p class="lede">${p.slots} dinners this week, cook them in any order</p></div></div>
    ${empty ? `<div class="row wrap"><button class="btn primary grow" id="gen">Plan from my recipes</button>
      <button class="btn grow" id="genai" ${state.settings.ai ? '' : 'disabled'}>Plan with Claude</button></div>` : ''}
    ${todo ? `<a class="banner card raised" href="#/shop"><span><b>${todo} dinner${todo > 1 ? 's need' : ' needs'} shopping</b><br><span class="muted">See the shopping list</span></span><span>›</span></a>` : ''}
    <div class="list">${slots.map((m, n) => {
      if (!m) return `<div class="day"><div class="d"><b>Dinner ${n + 1}</b></div><span class="muted">Nothing yet</span><button class="btn small" data-choose>Choose</button></div>`;
      return `<div class="day ${m.cooked ? 'cooked' : ''}"><div class="d"><b>Dinner ${n + 1}</b></div>
        <button class="cell" data-r="${m.recipe.id}" data-p="${m.id}"><span class="t">${esc(m.recipe.title)}</span>
          <div class="tags">${m.cooked ? '<span class="tag good">cooked</span>' : m.missing.length ? `<span class="tag warn">needs ${m.missing.length} thing${m.missing.length > 1 ? 's' : ''}</span>` : '<span class="tag good">all in stock</span>'}</div></button>
        <div class="row">${m.cooked ? '' : `<button class="icon-btn" data-cook="${m.id}" aria-label="Mark as cooked" title="Cooked it">✓</button><button class="icon-btn" data-swap="${m.id}" aria-label="Replace this dinner" title="Replace">⇄</button>`}<button class="icon-btn" data-del="${m.id}" aria-label="Remove from the week" title="Remove">×</button></div></div>`;
    }).join('')}</div>
    ${p.meals.length ? '<button class="btn" id="clear">Start a new week</button>' : ''}`);

  const generate = (mode) => async (e) => {
    busy(e.currentTarget, true);
    const r = await attempt(() => api('/plan/generate', { method: 'POST', body: { mode, anchors: state.anchors, wish: state.wish } }));
    if (r?.message) toast(r.message);
    viewPlan();
  };
  document.getElementById('gen')?.addEventListener('click', generate('own'));
  document.getElementById('genai')?.addEventListener('click', generate('ai'));
  document.getElementById('clear')?.addEventListener('click', () => {
    sheet(`<h2>Start a new week?</h2><p class="muted">This clears all ${p.meals.length} dinners${p.meals.some((m) => !m.cooked) ? ', including ones you haven’t cooked' : ''}. Your recipes and stock stay.</p>
      <div class="sticky-actions"><button class="btn primary" id="yes">Start a new week</button><button class="btn" data-close>Cancel</button></div>`, (d) => {
      d.querySelector('#yes').onclick = () => attempt(async () => { await api('/plan/clear', { method: 'POST' }); d.close(); viewPlan(); });
    });
  });
  $app.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => recipeSheet(+b.dataset.r, { onChange: viewPlan, planId: +b.dataset.p })));
  $app.querySelectorAll('[data-cook]').forEach((b) => (b.onclick = () => attempt(async () => { await markCooked(+b.dataset.cook); viewPlan(); })));
  $app.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => attempt(async () => { await api(`/plan/${b.dataset.del}`, { method: 'DELETE' }); viewPlan(); })));
  $app.querySelectorAll('[data-swap]').forEach((b) => (b.onclick = () => {
    const m = p.meals.find((x) => x.id === +b.dataset.swap);
    swapSheet({ planId: m.id, title: m.recipe.title }, viewPlan, p);
  }));
  $app.querySelectorAll('[data-choose]').forEach((b) => (b.onclick = () => swapSheet({ planId: null, title: '' }, viewPlan, p)));
}

/** Pick a dinner for an empty slot, or replace one you don't like: from your recipes, or a fresh idea from Claude. */
async function swapSheet(target, done, plan) {
  plan ??= await attempt(() => api('/plan'));
  if (!plan) return;
  const inPlan = new Set(plan.meals.map((m) => m.recipe.id));
  const titles = plan.meals.map((m) => m.recipe.title);
  let fresh = []; // suggestions from Claude made in this sheet
  const s = await attempt(() => api(suggestUrl({ include: '' })));
  if (!s) return;
  const mine = s.results.filter((r) => !inPlan.has(r.recipe.id)).slice(0, 12);

  const render = (d) => {
    d.querySelector('.body').innerHTML = `
      <h2>${target.planId ? 'Replace a dinner' : 'Choose a dinner'}</h2>
      ${target.title ? `<p class="muted">Instead of “${esc(target.title)}”</p>` : ''}
      <form id="more" class="stack">
        <label class="field">Cook with (optional)<input type="text" name="anchors" maxlength="200" placeholder="ground beef" value="${esc(state.anchors.join(', '))}"></label>
        <label class="field">Anything else? (optional)<input type="text" name="wish" maxlength="300" placeholder="something lighter" value="${esc(state.wish)}"></label>
        <button class="btn primary" type="submit" ${state.settings.ai ? '' : 'disabled'}>Ask Claude for another</button>
      </form>
      ${fresh.length ? `<div class="stack"><p class="label">New from Claude</p>${fresh.map((r) => recipeCard(r, '<span class="tag accent">new</span>')).join('')}</div>` : ''}
      <div class="stack"><p class="label">From your recipes</p>${mine.map((r) => recipeCard(r)).join('') || '<p class="muted">Nothing else saved.</p>'}</div>
      <button class="btn" data-close>Cancel</button>`;
    applyFit(d);
    d.querySelector('[data-close]').onclick = () => d.close();
    d.querySelectorAll('.recipe').forEach((b) => (b.onclick = () => attempt(async () => {
      await api('/plan', { method: 'POST', body: { recipe_id: +b.dataset.r, portions: state.settings.portions, replace_id: target.planId || undefined } });
      d.close(); toast(target.planId ? 'Replaced' : 'Added to this week'); done();
    })));
    d.querySelector('#more').onsubmit = async (e) => {
      e.preventDefault();
      state.anchors = splitLines(e.target.anchors.value);
      state.wish = e.target.wish.value;
      const btn = e.target.querySelector('button');
      busy(btn, true);
      const r = await attempt(() => api('/ai/recipes', { method: 'POST', body: { count: 1, wish: state.wish, anchors: state.anchors, exclude: [...titles, target.title, ...fresh.map((x) => x.recipe.title)].filter(Boolean) } }));
      if (r) fresh = [...r.results, ...fresh];
      render(d);
    };
  };
  sheet('', render);
}

// ---------- shop ----------
async function viewShop() {
  shell('shop', '<div class="boot">Loading…</div>');
  const fresh = await attempt(() => api('/shopping'));
  if (!fresh) return;
  const s = applyQueue(fresh, queue.list());           // what you did without a connection shows even though the server hasn't heard yet
  const line = (i) => `${i.name}${i.qty != null ? ' ' + amount(i.qty, i.unit) : ''}`;
  shell('shop', `
    <div class="head"><div><h1>Shop</h1><p class="lede">Only what the planned dinners need and you don’t have</p></div>
      ${s.plan.length || s.manual.length ? '<button class="btn small" id="copy">Copy</button>' : ''}</div>
    <div><p class="label">For this week’s dinners</p>
      <div class="list">${s.plan.length ? s.plan.map((i, n) => `<div class="item"><div class="main"><div class="name">${esc(i.name)}</div><div class="sub">${esc(i.for.slice(0, 2).join(', '))}${i.for.length > 2 ? '…' : ''}</div></div>
        <span class="qty">${esc(amount(i.qty, i.unit))}</span><button class="btn small" data-got="${n}">Got it</button></div>`).join('')
        : '<div class="empty">Nothing needed. Plan some dinners and the gaps show up here.</div>'}</div></div>
    <div><p class="label">Other things</p>
      <div class="list">${s.manual.map((i) => `<div class="item${i.pending ? ' pending' : ''}"><div class="main"><div class="name">${esc(i.name)}</div></div><span class="qty">${esc(amount(i.qty, i.unit))}</span>
        <button class="btn small" data-mgot="${esc(i.id)}">Got it</button><button class="icon-btn" data-mdel="${esc(i.id)}" aria-label="Remove">×</button></div>`).join('')}</div>
      <form id="manual" class="row"><input type="text" name="text" placeholder="Add something, e.g. 2 l milk" aria-label="Add to list"><button class="btn" type="submit">Add</button></form></div>`);

  const again = () => viewShop();
  const waiting = (id) => queue.list().find((o) => tempId(o) === id);   // a line added offline that the server doesn't know yet
  document.getElementById('copy')?.addEventListener('click', async () => {
    const text = [...s.plan.map(line), ...s.manual.map(line)].join('\n');
    try { await navigator.clipboard.writeText(text); toast('List copied'); } catch { toast('Could not copy'); }
  });
  document.getElementById('manual').onsubmit = (e) => {
    e.preventDefault();
    const p = parseLine(e.target.text.value);
    if (p) attempt(async () => { await change('POST', '/shopping', p); again(); });
  };
  $app.querySelectorAll('[data-got]').forEach((b) => (b.onclick = () => {
    const i = s.plan[+b.dataset.got];
    attempt(async () => { await change('POST', '/shopping/bought', { name: i.name, qty: i.qty, unit: i.unit, location: i.location }); toast(`${i.name} added to stock`); again(); });
  }));
  $app.querySelectorAll('[data-mgot]').forEach((b) => (b.onclick = () => {
    const i = s.manual.find((x) => String(x.id) === b.dataset.mgot);
    attempt(async () => {
      const add = waiting(i.id);
      if (add) { queue.cancel(add.id); await change('POST', '/shopping/bought', { name: i.name, qty: i.qty, unit: i.unit }); }   // never reached the server: just stock it
      else await change('POST', '/shopping/bought', { name: i.name, qty: i.qty, unit: i.unit, shopping_id: i.id });
      toast(`${i.name} added to stock`); again();
    });
  }));
  $app.querySelectorAll('[data-mdel]').forEach((b) => (b.onclick = () => attempt(async () => {
    const add = waiting(b.dataset.mdel);
    if (add) { queue.cancel(add.id); syncBar(); } else await change('DELETE', `/shopping/${b.dataset.mdel}`);
    again();
  })));
}

// ---------- more ----------
async function viewMore() {
  shell('more', '<div class="boot">Loading…</div>');
  const [recipes, imports] = await Promise.all([attempt(() => api('/recipes?brief=1')), attempt(() => api('/imports'))]);
  if (!recipes) return;
  const st = state.settings;
  shell('more', `
    <h1>More</h1>
    <form id="set" class="card stack">
      <label class="field">Language<select id="lang"><option value="sv" ${lang() === 'sv' ? 'selected' : ''}>Svenska</option><option value="en" ${lang() === 'en' ? 'selected' : ''}>English</option></select></label>
      <label class="field">Who you cook for (Claude uses this)<input type="text" name="household" maxlength="300" value="${esc(st.household)}"></label>
      <label class="field">Dinners per week<input type="number" name="meals" min="1" max="7" value="${st.meals}"></label>
      <label class="field">Portions per dinner (a baby counts as about half)<input type="number" name="portions" min="1" max="12" value="${st.portions}"></label>
      <button class="btn" type="submit">Save</button>
    </form>
    <div class="stack"><div class="head"><p class="label">Recipes · ${recipes.length}</p><div class="row"><button class="btn small" id="impr">Import</button><button class="btn small" id="newr">+ New</button></div></div>
      ${recipes.length > 12 ? '<input type="search" id="rsearch" placeholder="Search recipes">' : ''}
      <div class="list" id="rlist">${recipes.map((r) => `<button class="item" data-r="${r.id}" data-t="${esc(r.title.toLowerCase())}"><div class="main"><div class="name">${esc(r.title)}</div><div class="sub">${r.source === 'starter' ? 'starter' : r.source === 'ai' ? 'from Claude' : 'yours'}${r.minutes ? ' · ' + r.minutes + ' min' : ''}</div></div><span>›</span></button>`).join('')}</div></div>
    ${(imports || []).length ? `<div class="stack"><p class="label">Imported recipes</p><div class="list">${imports.map((i) => `
      <div class="item"><div class="main"><div class="name">${esc(`${new Date(i.at.replace(' ', 'T') + 'Z').toLocaleDateString(locale(), { day: 'numeric', month: 'short' })} · ${i.n} ${i.n === 1 ? 'recipe' : 'recipes'}`)}</div><div class="sub">${esc(i.title)}</div></div>
        <button class="btn small" data-undo="${esc(i.batch)}" data-n="${i.n}">Undo</button></div>`).join('')}</div>
      <p class="muted">Undo removes the recipes of one import. Recipes you have edited since, and any in this week’s plan, stay.</p></div>` : ''}
    <div class="stack">
      ${recipes.length ? '<button class="btn" id="amounts">Check amounts in saved recipes</button>' : ''}
      <button class="btn" id="backup">Download a backup</button>
      ${st.backup ? `<p class="muted">Backed up automatically every day. Latest: ${esc(st.backup)}</p>` : ''}
      ${st.demo ? '<button class="btn" id="demoreset2">Reset demo</button>' : ''}
      <p class="muted">${st.ai ? 'AI is set up.' : st.demo ? 'AI features (photo reading, Claude ideas) are switched off in this demo.' : 'AI is not set up yet: photos and idea suggestions are off.'}</p>
    </div>`);
  document.getElementById('set').onsubmit = (e) => {
    e.preventDefault();
    attempt(async () => { state.settings = await api('/settings', { method: 'PUT', body: { household: e.target.household.value, portions: +e.target.portions.value, meals: +e.target.meals.value } }); toast('Saved'); });
  };
  document.getElementById('lang').onchange = (e) => attempt(async () => {
    state.settings = await api('/settings', { method: 'PUT', body: { lang: e.target.value } });
    setLang(state.settings.lang);
    state.ideas = []; state.anchors = [];
    viewMore();
  });
  document.getElementById('newr').onclick = () => recipeEditor(null, viewMore);
  document.getElementById('impr').onclick = () => recipeImport(recipes.map((r) => r.title), viewMore);
  $app.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => recipeSheet(+b.dataset.r, { onChange: viewMore })));
  document.getElementById('demoreset2')?.addEventListener('click', resetDemo);
  document.getElementById('rsearch')?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    $app.querySelectorAll('#rlist [data-t]').forEach((b) => { b.hidden = !!q && !b.dataset.t.includes(q); });
  });
  $app.querySelectorAll('[data-undo]').forEach((b) => (b.onclick = () => undoSheet(b.dataset.undo, +b.dataset.n)));
  document.getElementById('amounts')?.addEventListener('click', amountsSheet);
  document.getElementById('backup').onclick = () => attempt(async () => {
    const data = await api('/export');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `pantry-backup-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

/** Reads every saved ingredient line again with the current amount reader and offers to fix the ones it now reads better (ranges, "ca", cm, fractions). */
function amountsSheet() {
  sheet('<h2>Check amounts</h2><p class="muted" id="am-text">Reading every saved recipe again…</p><div class="sticky-actions"><button class="btn" type="button" data-close>Close</button></div>', async (d) => {
    const all = await attempt(() => api('/recipes'));
    if (!all || !d.isConnected) { d.close(); return; }
    const fixes = [], sample = [], plain = [];
    let lines = 0;
    for (const r of all) {
      const changes = [];
      (r.ingredients || []).forEach((ing, i) => {
        const p = repairIngredient(ing);
        if (!p) return;
        changes.push({ i, was: ing.name, name: p.name, qty: p.qty, unit: p.unit, opt: !!p.opt });
        const was = `${ing.qty != null ? amount(ing.qty, ing.unit) + ' ' : ''}${ing.name}`, now = `${p.qty != null ? amount(p.qty, p.unit) + ' ' : ''}${p.name}`;
        // examples that read differently first; a unit that was stuck to the name ("4" + "cm ingefära") looks the same on screen
        (was === now && !p.opt ? plain : sample).push([was === now && !p.opt ? `${ing.qty} + "${ing.name}"` : was, now, !!p.opt]);
      });
      if (changes.length) { fixes.push({ id: r.id, changes }); lines += changes.length; }
    }
    const text = d.querySelector('#am-text');
    if (!fixes.length) { text.textContent = 'All amounts are already read as well as the app can.'; return; }
    text.outerHTML = `<p>${lines} ${lines === 1 ? 'line' : 'lines'} in ${fixes.length} ${fixes.length === 1 ? 'recipe' : 'recipes'} can be read better.</p>
      <div class="list">${[...sample, ...plain].slice(0, 6).map(([a, b, opt]) => `<div class="item"><div class="main"><div class="name">${esc(b)}${opt ? ' <span class="muted">optional</span>' : ''}</div><div class="sub">was: ${esc(a)}</div></div></div>`).join('')}</div>
      <p class="muted">A range like 1-2 msk counts as the larger amount. A copy of everything is saved first, and the recipes stay in their import.</p>`;
    const go = document.createElement('button');
    go.className = 'btn'; go.type = 'button'; go.textContent = 'Fix them';
    d.querySelector('.sticky-actions').prepend(go);
    go.onclick = () => attempt(async () => {
      go.disabled = true;
      let recipes = 0, done = 0;
      for (let i = 0; i < fixes.length; i += 150) {
        const r = await api('/recipes/amounts', { method: 'POST', body: { fixes: fixes.slice(i, i + 150) } });
        recipes += r.recipes; done += r.lines;
      }
      d.close(); viewMore();
      toast(`${done} lines fixed in ${recipes} recipes`);
    }).finally(() => { go.disabled = false; });
  });
}

function undoSheet(batch, n) {
  sheet(`
    <h2>Undo this import?</h2>
    <p class="muted">This removes ${n} ${n === 1 ? 'recipe' : 'recipes'}. Recipes you have edited since, and any in this week’s plan, stay. A copy of everything is saved first.</p>
    <div class="sticky-actions"><button class="btn danger" type="button" id="undo-go">Remove ${n}</button><button class="btn" type="button" data-close>Cancel</button></div>`, (d) => {
    d.querySelector('#undo-go').onclick = () => attempt(async () => {
      const r = await api(`/imports/${encodeURIComponent(batch)}`, { method: 'DELETE' });
      d.close(); viewMore();
      toast(r.kept ? `${r.deleted} removed, ${r.kept} kept` : `${r.deleted} removed`);
    });
  });
}

/** Suggestions while typing a line that starts with @ in a recipe: saved recipe titles, plus any extra titles (e.g. the other recipes in an import). */
function refComplete(ta, extraTitles = () => [], skipTitle = () => '') {
  let saved = null;
  const box = document.createElement('div');
  box.className = 'suggest'; box.hidden = true; box.setAttribute('role', 'listbox'); box.setAttribute('aria-label', 'Recipe suggestions');
  ta.closest('label').after(box);
  let hits = [], at = -1, start = 0, end = 0;
  const hide = () => { box.hidden = true; hits = []; at = -1; };
  const mark = () => box.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-selected', String(i === at)));
  const pick = (title) => {
    ta.setRangeText(`@${title}`, start, end, 'end');
    ta.focus();
    hide();
  };
  async function update() {
    const v = ta.value, pos = ta.selectionStart;
    start = v.lastIndexOf('\n', pos - 1) + 1;
    const eol = v.indexOf('\n', pos);
    end = eol === -1 ? v.length : eol;
    const m = v.slice(start, end).match(/^(\s*)@\s*(.*)$/);
    if (!m || pos < start + m[1].length + 1) return hide();
    start += m[1].length;
    const q = m[2].trim().toLowerCase();
    saved ??= await api('/recipes').then((r) => r.map((x) => x.title), () => []);
    const skip = skipTitle().trim().toLowerCase();
    const seen = new Set();
    const all = [...extraTitles(), ...saved].map((x) => x.trim()).filter((x) => x && x.toLowerCase() !== skip && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
    hits = [...all.filter((x) => x.toLowerCase().startsWith(q)), ...all.filter((x) => !x.toLowerCase().startsWith(q) && x.toLowerCase().includes(q))].slice(0, 6);
    if (!hits.length || (hits.length === 1 && hits[0].toLowerCase() === q)) return hide();
    at = -1;
    box.innerHTML = hits.map((x, i) => `<button type="button" role="option" data-i="${i}">${esc(x)}</button>`).join('');
    box.hidden = false;
    mark();
  }
  ta.addEventListener('input', update);
  ta.addEventListener('click', update);
  ta.addEventListener('blur', () => setTimeout(hide, 150));
  ta.addEventListener('keydown', (e) => {
    if (box.hidden || !hits.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; mark(); }
    else if ((e.key === 'Enter' || e.key === 'Tab') && at >= 0) { e.preventDefault(); pick(hits[at]); }
    else if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); hide(); }
  });
  box.addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (b) { e.preventDefault(); pick(hits[+b.dataset.i]); } });
}

/** Paste one or more recipes as text, check what was understood, save them all. */
function recipeImport(existing, onChange) {
  const have = new Set(existing.map((t) => t.trim().toLowerCase()));
  sheet(`
    <h2>Import recipes</h2>
    <p class="muted">Paste one or more recipes. Each starts with Title, then Portions, Minutes, Ingredients (one per line), Steps (one per line) and an optional Note. Several recipes can follow each other.</p>
    <form id="f" class="stack">
      <label class="field">Recipes<textarea name="text" rows="12" required></textarea></label>
      <label class="btn block">Or choose a CSV file<input type="file" accept=".csv,text/csv,text/plain" hidden id="rcsv"></label>
      <p class="muted">CSV: a header row with Title, URL, Portions, Minutes and Ingredients (separated by |). The URL is saved in the note.</p>
      <div class="sticky-actions"><button class="btn primary" type="submit">Read recipes</button><button class="btn" type="button" data-close>Cancel</button></div>
    </form>`, (d) => {
    refComplete(d.querySelector('textarea[name=text]'), () => parseRecipes(d.querySelector('textarea[name=text]').value).map((r) => r.title));
    const review = (found, picky) => {
      const drafts = found.map((r) => ({
        title: r.title, portions: r.portions || 2, minutes: r.minutes, note: r.note.slice(0, 300),
        ingredients: r.ingredients.map(parseIng).filter(Boolean), steps: r.steps,
        dup: have.has(r.title.trim().toLowerCase()),
      }));
      const on = (r) => !r.dup && !picky;
      d.querySelector('.body').innerHTML = `
        <h2>Check before saving</h2>
        <p class="muted">Untick what you don’t want. You can edit a recipe afterwards.</p>
        <form id="rev" class="stack">${drafts.length > 8 ? `
          <input type="search" id="rfilter" placeholder="Filter by title">
          <div class="row"><button class="btn grow" type="button" id="rall">Select shown</button><button class="btn grow" type="button" id="rnone">Select none</button></div>` : ''}${drafts.map((r, n) => `
          <label class="imp ${on(r) ? '' : 'off'}" data-t="${esc(r.title.toLowerCase())}"><input type="checkbox" name="keep" data-n="${n}" ${on(r) ? 'checked' : ''}>
            <span class="main"><span class="name">${esc(r.title)}</span>
              <span class="sub">${r.portions} portions${r.minutes ? ' · ' + r.minutes + ' min' : ''} · ${r.ingredients.length} ingredients · ${r.steps.length} steps${r.dup ? ' · already saved' : ''}</span></span></label>`).join('')}
          <div class="sticky-actions"><button class="btn primary" type="submit">Save recipes</button><button class="btn" type="button" data-close>Cancel</button></div>
        </form>`;
      d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
      d.querySelectorAll('.imp input').forEach((c) => c.addEventListener('change', () => c.closest('.imp').classList.toggle('off', !c.checked)));
      const shown = () => [...d.querySelectorAll('.imp')].filter((l) => !l.hidden && !drafts[+l.querySelector('input').dataset.n].dup);
      const mark = (list, v) => list.forEach((l) => { const c = l.querySelector('input'); c.checked = v; l.classList.toggle('off', !v); });
      d.querySelector('#rfilter')?.addEventListener('input', (ev) => { const q = ev.target.value.trim().toLowerCase(); d.querySelectorAll('.imp').forEach((l) => { l.hidden = !!q && !l.dataset.t.includes(q); }); });
      d.querySelector('#rall')?.addEventListener('click', () => mark(shown(), true));
      d.querySelector('#rnone')?.addEventListener('click', () => mark([...d.querySelectorAll('.imp')], false));
      d.querySelector('#rev').onsubmit = (ev) => {
        ev.preventDefault();
        const keep = [...d.querySelectorAll('.imp input:checked')].map((c) => drafts[+c.dataset.n]);
        if (!keep.length) { d.close(); return; }
        const btn = d.querySelector('#rev button[type=submit]');
        btn.disabled = true;
        attempt(async () => {
          let saved = 0, skipped = 0, failed = 0, why = '';
          const batch = `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
          for (let i = 0; i < keep.length; i += 40) {
            btn.textContent = `Saving ${Math.min(i + 40, keep.length)} of ${keep.length}…`;
            const part = keep.slice(i, i + 40).map((r) => ({ title: r.title, portions: r.portions, minutes: r.minutes, note: r.note, ingredients: r.ingredients, steps: r.steps }));
            const res = await api('/recipes/bulk', { method: 'POST', body: { recipes: part, batch } });
            saved += res.saved; skipped += res.skipped; failed += res.failed; why ||= res.why || '';
          }
          d.close(); (onChange || route)();
          toast(failed ? `${saved} saved, ${failed} failed. ${why}` : skipped ? `${saved} saved, ${skipped} already saved` : saved === 1 ? 'Recipe saved' : `${saved} recipes saved`);
        }).finally(() => { btn.disabled = false; });
      };
    };
    d.querySelector('#f').onsubmit = (e) => {
      e.preventDefault();
      const found = parseRecipes(e.target.text.value);
      if (!found.length) { toast('Found no recipes. Each one needs a Title and Ingredients or Steps.'); return; }
      review(found);
    };
    d.querySelector('#rcsv').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const found = parseRecipeCsv(await file.text());
      if (!found.length) { toast('Found no recipes in that file. It needs a header row with Title and Ingredients.'); return; }
      review(found, true);
    };
  });
}

function recipeEditor(r, onChange) {
  const ingText = (r?.ingredients || []).map((i) => formatLine(i, uLabel)).join('\n');
  sheet(`
    <h2>${r ? 'Edit recipe' : 'New recipe'}</h2>
    <form id="f" class="stack">
      <label class="field">Title<input type="text" name="title" value="${esc(r?.title ?? '')}" required></label>
      <div class="row"><label class="field grow">Portions<input type="number" name="portions" min="1" value="${r?.portions ?? 2}"></label>
        <label class="field grow">Minutes<input type="number" name="minutes" min="1" value="${r?.minutes ?? ''}"></label></div>
      <label class="field">Ingredients, one per line (amount, unit, name)<textarea name="ing" placeholder="200 g spaghetti&#10;3 cloves garlic&#10;salt" required>${esc(ingText)}</textarea></label>
      <p class="muted">Start a line with “ev” for an optional ingredient: it never counts as missing and stays off the shopping list.</p>
      <p class="muted">Start a line with @ to use another of your recipes, for example @Pulled pork. It shows as a link, and its ingredients go on the shopping list without amounts.</p>
      <label class="field">Steps, one per line<textarea name="steps">${esc((r?.steps || []).join('\n'))}</textarea></label>
      <label class="field">Note (optional, e.g. baby tip)<input type="text" name="note" maxlength="300" value="${esc(r?.note ?? '')}"></label>
      <div class="sticky-actions"><button class="btn primary" type="submit">Save</button>
        ${r ? '<button class="btn danger" type="button" id="del">Delete</button>' : ''}<button class="btn" type="button" data-close>Cancel</button></div>
    </form>`, (d) => {
    refComplete(d.querySelector('textarea[name=ing]'), () => [], () => d.querySelector('input[name=title]').value);
    d.querySelector('#f').onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const body = {
        title: f.title.value, portions: +f.portions.value || 2, minutes: f.minutes.value ? +f.minutes.value : null, note: f.note.value,
        ingredients: f.ing.value.split('\n').map(parseIng).filter(Boolean),
        steps: f.steps.value.split('\n').map((s) => s.trim()).filter(Boolean),
      };
      attempt(async () => { await api(r ? `/recipes/${r.id}` : '/recipes', { method: r ? 'PUT' : 'POST', body }); d.close(); (onChange || route)(); toast('Recipe saved'); });
    };
    d.querySelector('#del')?.addEventListener('click', () => attempt(async () => { await api(`/recipes/${r.id}`, { method: 'DELETE' }); d.close(); (onChange || route)(); toast('Recipe deleted'); }));
  });
}

boot().catch((e) => { $app.innerHTML = `<p class="err">${esc(e.message)}</p>`; });
