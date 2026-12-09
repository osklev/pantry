// Pantry: a small single-page app. Vanilla JS, no build step.

const $app = document.getElementById('app');
const state = { settings: { portions: 3, household: '', ai: false }, stockFilter: 'all', stockSearch: '', ideas: [], wish: '' };

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const addDays = (n, from = new Date()) => { const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + n); return d; };
const daysUntil = (date) => Math.round((new Date(`${date}T12:00:00`) - new Date(`${today()}T12:00:00`)) / 86400000);
const dayLabel = (date) => {
  const n = daysUntil(date);
  const d = new Date(`${date}T12:00:00`);
  return { top: n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short' }), sub: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) };
};
const num = (n) => String(Math.round(n * 100) / 100);
const amount = (qty, unit) => (qty == null ? '' : `${num(qty)}${unit ? ' ' + unit : ''}`.trim());
const LOC = { fridge: 'Fridge', freezer: 'Freezer', pantry: 'Pantry', spice: 'Spices' };
const UNITS = ['', 'g', 'kg', 'ml', 'dl', 'l'];

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'pantry' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && path !== '/login') { renderLogin(); throw new Error('login'); }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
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
  try { return await fn(); } catch (e) { if (e.message !== 'login') toast(e.message); return undefined; }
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

/** "2 eggs", "500 g flour", "1,5 l milk", "3 cloves garlic", "salt". */
const LINE = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|dl|l|pcs|pc|x|tbsp|tsp|cloves?|bunch(?:es)?|cans?|packs?|pinch|slices?)?\b\.?\s*(?:of\s+)?(.+)$/i;
function parseLine(line) {
  const t = line.trim();
  if (!t) return null;
  const m = t.match(LINE);
  if (!m) return { name: t, qty: null, unit: '' };
  let unit = (m[2] || '').toLowerCase();
  if (['pcs', 'pc', 'x'].includes(unit)) unit = '';
  if (/^cloves?$/.test(unit)) unit = 'clove';
  if (/^bunch/.test(unit)) unit = 'bunch';
  if (/^cans?$/.test(unit)) unit = 'can';
  if (/^packs?$/.test(unit)) unit = 'pack';
  if (/^slices?$/.test(unit)) unit = 'slice';
  return { name: m[3].trim(), qty: parseFloat(m[1].replace(',', '.')), unit };
}
const splitLines = (s) => s.split(/\n|,(?!\d)/).map((x) => x.trim()).filter(Boolean);

function expiryTag(date) {
  if (!date) return '';
  const n = daysUntil(date);
  if (n < 0) return `<span class="tag bad">expired</span>`;
  if (n === 0) return `<span class="tag bad">today</span>`;
  if (n <= 3) return `<span class="tag warn">${n} d</span>`;
  return `<span class="tag">${new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>`;
}

// ---------- boot ----------
async function boot() {
  const me = await api('/me');
  if (!me.loggedIn) return renderLogin();
  state.settings = await api('/settings');
  route();
}

function renderLogin() {
  $app.innerHTML = `<div class="login"><form id="login" class="card raised">
    <h1>Pantry</h1>
    <label class="field">Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
    <p class="err" id="login-err" hidden></p>
    <button class="btn primary" type="submit">Log in</button>
  </form></div>`;
  document.getElementById('login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('login-err');
    try {
      await api('/login', { method: 'POST', body: { password: e.target.password.value } });
      boot();
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
    }
  });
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

function shell(active, content) {
  $app.innerHTML = `<div class="shell"><nav class="nav" aria-label="Main">${TABS.map(([id, label]) =>
    `<a href="#/${id}" ${id === active ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg>${label}</a>`).join('')}</nav>
    <main>${content}</main></div>`;
}

function route() {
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
      ${ai ? '<p class="muted">You review everything before it is saved. Quantities that can’t be read stay blank.</p>' : '<p class="err">Photo reading needs the AI key on the server (see README).</p>'}
    </div>
    <button class="btn" data-close>Close</button>`, (d) => {
    d.querySelector('#quick').onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const lines = splitLines(f.text.value).map(parseLine).filter(Boolean);
      if (!lines.length) return;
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
    if (e.message !== 'login') toast(e.message);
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

async function viewCook() {
  shell('cook', '<div class="boot">Loading…</div>');
  const s = await attempt(() => api(`/suggest?portions=${state.settings.portions}&include=${state.ideas.join(',')}`));
  if (!s) return;
  const ready = s.results.filter((r) => !r.missing.length);
  const near = s.results.filter((r) => r.missing.length && r.missing.length <= 2);
  const rest = s.results.filter((r) => r.missing.length > 2);

  const ideas = state.ideas.map((id) => s.results.find((r) => r.recipe.id === id) || null).filter(Boolean);
  const section = (title, arr, hint) => arr.length ? `<div class="stack"><p class="label">${title}</p>${hint ? `<p class="muted">${hint}</p>` : ''}${arr.map((r) => recipeCard(r)).join('')}</div>` : '';

  shell('cook', `
    <div class="head"><div><h1>Cook</h1><p class="lede">Matched against what you have, for ${s.portions} portions</p></div>
      <div class="stepper" role="group" aria-label="Portions"><button id="pm" aria-label="Fewer portions">−</button><output>${state.settings.portions}</output><button id="pp" aria-label="More portions">+</button></div></div>
    <form id="ask" class="card raised stack">
      <label class="field">Ask Claude for new ideas
        <input type="text" name="wish" maxlength="300" placeholder="quick, no meat, something the baby can share…" value="${esc(state.wish)}"></label>
      <button class="btn primary" type="submit" ${state.settings.ai ? '' : 'disabled'}>Suggest 3 dinners</button>
      ${state.settings.ai ? '' : '<p class="err">Needs the AI key on the server (see README).</p>'}
    </form>
    ${ideas.length ? `<div class="stack"><p class="label">New ideas from Claude</p>${ideas.map((r) => recipeCard(r, '<span class="tag accent">new</span>')).join('')}</div>` : ''}
    ${section('Ready to cook', ready.filter((r) => !state.ideas.includes(r.recipe.id)))}
    ${section('Nearly there', near.filter((r) => !state.ideas.includes(r.recipe.id)), 'One or two things to pick up.')}
    ${section('Needs a shop', rest.filter((r) => !state.ideas.includes(r.recipe.id)).slice(0, 6))}
    ${!s.results.length ? '<div class="empty">No recipes yet. Add some under More.</div>' : ''}`);
  applyFit($app);

  const setPortions = (n) => attempt(async () => { state.settings = await api('/settings', { method: 'PUT', body: { portions: n } }); viewCook(); });
  document.getElementById('pm').onclick = () => setPortions(Math.max(1, state.settings.portions - 1));
  document.getElementById('pp').onclick = () => setPortions(Math.min(12, state.settings.portions + 1));
  document.getElementById('ask').onsubmit = async (e) => {
    e.preventDefault();
    state.wish = e.target.wish.value;
    const btn = e.target.querySelector('button');
    busy(btn, true);
    const r = await attempt(() => api('/ai/recipes', { method: 'POST', body: { count: 3, wish: state.wish } }));
    busy(btn, false);
    if (r) { state.ideas = r.results.map((x) => x.recipe.id); viewCook(); }
  };
  $app.querySelectorAll('.recipe').forEach((b) => (b.onclick = () => recipeSheet(+b.dataset.r)));
}

async function recipeSheet(id, { onChange } = {}) {
  const c = await attempt(() => api(`/recipes/${id}/check?portions=${state.settings.portions}`));
  if (!c) return;
  const r = c.recipe;
  const mark = (i) => (i.status === 'ok' ? '<span class="good">✓</span>' : i.status === 'short' ? '<span class="warn">±</span>' : '<span class="bad">✗</span>');
  const sc = c.portions / Math.max(1, r.portions);
  sheet(`
    <div><h2>${esc(r.title)}</h2>
    <p class="muted">${r.minutes ? r.minutes + ' min · ' : ''}${c.portions} portions · ${r.source === 'ai' ? 'from Claude' : r.source === 'starter' ? 'starter recipe' : 'yours'}</p></div>
    ${r.note ? `<div class="note">${esc(r.note)}</div>` : ''}
    <div>${c.ingredients.map((i) => `<div class="ing"><span class="mark">${mark(i)}</span><span>${esc(i.name)}${i.status === 'short' ? ` <span class="warn">(short ${esc(num(i.short))} ${esc(i.unit)})</span>` : ''}${i.expires ? ' <span class="tag accent">use soon</span>' : ''}</span><span class="q">${esc(i.qty == null ? '' : amount(Math.round(i.qty * sc * 10) / 10, i.unit))}</span></div>`).join('')}</div>
    ${r.steps.length ? `<ol class="steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    <div class="sticky-actions">
      <button class="btn primary" id="plan">Add to plan</button>
      <button class="btn" id="cooked">Cooked it now</button>
      ${r.saved ? '<button class="btn" id="edit">Edit</button>' : '<button class="btn" id="keep">Save recipe</button>'}
      <button class="btn" data-close>Close</button>
    </div>`, (d) => {
    d.querySelector('#plan').onclick = () => pickDay(d, r, onChange);
    d.querySelector('#cooked').onclick = () => attempt(async () => {
      const res = await api(`/recipes/${r.id}/cooked`, { method: 'POST', body: { portions: state.settings.portions } });
      toastCooked(res);
      d.close(); (onChange || route)();
    });
    d.querySelector('#keep')?.addEventListener('click', () => attempt(async () => { await api(`/recipes/${r.id}/keep`, { method: 'POST' }); toast('Saved to your recipes'); d.close(); (onChange || route)(); }));
    d.querySelector('#edit')?.addEventListener('click', () => recipeEditor(r, onChange));
  });
}

function pickDay(d, r, onChange) {
  const days = Array.from({ length: 7 }, (_, n) => iso(addDays(n)));
  d.querySelector('.body').innerHTML = `<h2>Which day?</h2><p class="muted">${esc(r.title)}</p>
    <div class="stack">${days.map((x) => { const l = dayLabel(x); return `<button class="btn block" data-d="${x}">${l.top} · ${l.sub}</button>`; }).join('')}</div>
    <button class="btn" data-close>Cancel</button>`;
  d.querySelector('[data-close]').onclick = () => d.close();
  d.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => attempt(async () => {
    await api('/plan', { method: 'POST', body: { date: b.dataset.d, recipe_id: r.id, portions: state.settings.portions } });
    d.close(); toast('Added to plan'); (onChange || route)();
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
  const days = Array.from({ length: 7 }, (_, n) => iso(addDays(n)));
  const by = Object.fromEntries(p.days.map((d) => [d.date, d]));
  const empty = days.filter((d) => !by[d]).length;
  const todo = p.days.filter((d) => !d.cooked && d.date >= today() && d.missing.length).length;

  shell('plan', `
    <div class="head"><div><h1>Plan</h1><p class="lede">Dinners for the next 7 days, using up what expires first</p></div></div>
    ${empty ? `<div class="row wrap"><button class="btn primary grow" id="gen">Plan from my recipes</button>
      <button class="btn grow" id="genai" ${state.settings.ai ? '' : 'disabled'}>Plan with Claude</button></div>` : ''}
    ${todo ? `<a class="banner card raised" href="#/shop"><span><b>${todo} dinner${todo > 1 ? 's' : ''} need shopping</b><br><span class="muted">See the shopping list</span></span><span>›</span></a>` : ''}
    <div class="list">${days.map((date) => {
      const l = dayLabel(date);
      const e = by[date];
      if (!e) return `<div class="day"><div class="d"><b>${l.top}</b>${l.sub}</div><span class="muted">Nothing planned</span><button class="btn small" data-choose="${date}">Choose</button></div>`;
      return `<div class="day ${e.cooked ? 'cooked' : ''}"><div class="d"><b>${l.top}</b>${l.sub}</div>
        <button class="cell" data-r="${e.recipe.id}"><span class="t">${esc(e.recipe.title)}</span>
          <div class="tags">${e.cooked ? '<span class="tag good">cooked</span>' : e.missing.length ? `<span class="tag warn">needs ${e.missing.length} thing${e.missing.length > 1 ? 's' : ''}</span>` : '<span class="tag good">all in stock</span>'}</div></button>
        <div class="row">${e.cooked ? '' : `<button class="icon-btn" data-cook="${e.id}" aria-label="Mark as cooked" title="Cooked it">✓</button>`}<button class="icon-btn" data-del="${e.id}" aria-label="Remove from plan" title="Remove">×</button></div></div>`;
    }).join('')}</div>
    ${p.days.some((d) => !d.cooked) ? '<button class="btn" id="clear">Clear the week</button>' : ''}`);

  const generate = (mode) => async (e) => {
    busy(e.currentTarget, true);
    const r = await attempt(() => api('/plan/generate', { method: 'POST', body: { mode } }));
    if (r?.message) toast(r.message);
    viewPlan();
  };
  document.getElementById('gen')?.addEventListener('click', generate('own'));
  document.getElementById('genai')?.addEventListener('click', generate('ai'));
  document.getElementById('clear')?.addEventListener('click', () => attempt(async () => { await api('/plan/clear', { method: 'POST' }); viewPlan(); }));
  $app.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => recipeSheet(+b.dataset.r, { onChange: viewPlan })));
  $app.querySelectorAll('[data-cook]').forEach((b) => (b.onclick = () => attempt(async () => { await markCooked(+b.dataset.cook); viewPlan(); })));
  $app.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => attempt(async () => { await api(`/plan/${b.dataset.del}`, { method: 'DELETE' }); viewPlan(); })));
  $app.querySelectorAll('[data-choose]').forEach((b) => (b.onclick = () => choosePicker(b.dataset.choose)));
}

async function choosePicker(date) {
  const s = await attempt(() => api(`/suggest?portions=${state.settings.portions}`));
  if (!s) return;
  const l = dayLabel(date);
  sheet(`<h2>${l.top} · ${l.sub}</h2><p class="muted">Best fits for your stock first</p>
    <div class="stack">${s.results.slice(0, 12).map((r) => recipeCard(r)).join('')}</div><button class="btn" data-close>Cancel</button>`, (d) => {
    applyFit(d);
    d.querySelectorAll('.recipe').forEach((b) => (b.onclick = () => attempt(async () => {
      await api('/plan', { method: 'POST', body: { date, recipe_id: +b.dataset.r, portions: state.settings.portions } });
      d.close(); viewPlan();
    })));
  });
}

// ---------- shop ----------
async function viewShop() {
  shell('shop', '<div class="boot">Loading…</div>');
  const s = await attempt(() => api('/shopping'));
  if (!s) return;
  const line = (i) => `${i.name}${i.qty != null ? ' ' + amount(i.qty, i.unit) : ''}`;
  shell('shop', `
    <div class="head"><div><h1>Shop</h1><p class="lede">Only what the planned dinners need and you don’t have</p></div>
      ${s.plan.length || s.manual.length ? '<button class="btn small" id="copy">Copy</button>' : ''}</div>
    <div><p class="label">For this week’s dinners</p>
      <div class="list">${s.plan.length ? s.plan.map((i, n) => `<div class="item"><div class="main"><div class="name">${esc(i.name)}</div><div class="sub">${esc(i.for.slice(0, 2).join(', '))}${i.for.length > 2 ? '…' : ''}</div></div>
        <span class="qty">${esc(amount(i.qty, i.unit))}</span><button class="btn small" data-got="${n}">Got it</button></div>`).join('')
        : '<div class="empty">Nothing needed. Plan some dinners and the gaps show up here.</div>'}</div></div>
    <div><p class="label">Other things</p>
      <div class="list">${s.manual.map((i) => `<div class="item"><div class="main"><div class="name">${esc(i.name)}</div></div><span class="qty">${esc(amount(i.qty, i.unit))}</span>
        <button class="btn small" data-mgot="${i.id}">Got it</button><button class="icon-btn" data-mdel="${i.id}" aria-label="Remove">×</button></div>`).join('')}</div>
      <form id="manual" class="row"><input type="text" name="text" placeholder="Add something, e.g. 2 l milk" aria-label="Add to list"><button class="btn" type="submit">Add</button></form></div>`);

  document.getElementById('copy')?.addEventListener('click', async () => {
    const text = [...s.plan.map(line), ...s.manual.map(line)].join('\n');
    try { await navigator.clipboard.writeText(text); toast('List copied'); } catch { toast('Could not copy'); }
  });
  document.getElementById('manual').onsubmit = (e) => {
    e.preventDefault();
    const p = parseLine(e.target.text.value);
    if (p) attempt(async () => { await api('/shopping', { method: 'POST', body: p }); viewShop(); });
  };
  $app.querySelectorAll('[data-got]').forEach((b) => (b.onclick = () => {
    const i = s.plan[+b.dataset.got];
    attempt(async () => { await api('/shopping/bought', { method: 'POST', body: { name: i.name, qty: i.qty, unit: i.unit, location: i.location } }); toast(`${i.name} added to stock`); viewShop(); });
  }));
  $app.querySelectorAll('[data-mgot]').forEach((b) => (b.onclick = () => {
    const i = s.manual.find((x) => x.id === +b.dataset.mgot);
    attempt(async () => { await api('/shopping/bought', { method: 'POST', body: { name: i.name, qty: i.qty, unit: i.unit, shopping_id: i.id } }); toast(`${i.name} added to stock`); viewShop(); });
  }));
  $app.querySelectorAll('[data-mdel]').forEach((b) => (b.onclick = () => attempt(async () => { await api(`/shopping/${b.dataset.mdel}`, { method: 'DELETE' }); viewShop(); })));
}

// ---------- more ----------
async function viewMore() {
  shell('more', '<div class="boot">Loading…</div>');
  const recipes = await attempt(() => api('/recipes'));
  if (!recipes) return;
  const st = state.settings;
  shell('more', `
    <h1>More</h1>
    <form id="set" class="card stack">
      <label class="field">Who you cook for (Claude uses this)<input type="text" name="household" maxlength="300" value="${esc(st.household)}"></label>
      <label class="field">Dinner portions (a baby counts as about half)<input type="number" name="portions" min="1" max="12" value="${st.portions}"></label>
      <button class="btn" type="submit">Save</button>
    </form>
    <div class="stack"><div class="head"><p class="label">Recipes · ${recipes.length}</p><button class="btn small" id="newr">+ New</button></div>
      <div class="list">${recipes.map((r) => `<button class="item" data-r="${r.id}"><div class="main"><div class="name">${esc(r.title)}</div><div class="sub">${r.source === 'starter' ? 'starter' : r.source === 'ai' ? 'from Claude' : 'yours'}${r.minutes ? ' · ' + r.minutes + ' min' : ''}</div></div><span>›</span></button>`).join('')}</div></div>
    <div class="stack">
      <button class="btn" id="backup">Download a backup</button>
      <button class="btn" id="logout">Log out</button>
      <p class="muted">${st.ai ? 'AI is set up.' : 'AI is not set up yet: photos and idea suggestions are off.'}</p>
    </div>`);
  document.getElementById('set').onsubmit = (e) => {
    e.preventDefault();
    attempt(async () => { state.settings = await api('/settings', { method: 'PUT', body: { household: e.target.household.value, portions: +e.target.portions.value } }); toast('Saved'); });
  };
  document.getElementById('newr').onclick = () => recipeEditor(null, viewMore);
  $app.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => recipeSheet(+b.dataset.r, { onChange: viewMore })));
  document.getElementById('backup').onclick = () => attempt(async () => {
    const data = await api('/export');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `pantry-backup-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  document.getElementById('logout').onclick = async () => { await api('/logout', { method: 'POST' }).catch(() => {}); renderLogin(); };
}

function recipeEditor(r, onChange) {
  const ingText = (r?.ingredients || []).map((i) => `${i.qty != null ? num(i.qty) + (i.unit ? ' ' + i.unit : '') + ' ' : ''}${i.name}`).join('\n');
  sheet(`
    <h2>${r ? 'Edit recipe' : 'New recipe'}</h2>
    <form id="f" class="stack">
      <label class="field">Title<input type="text" name="title" value="${esc(r?.title ?? '')}" required></label>
      <div class="row"><label class="field grow">Portions<input type="number" name="portions" min="1" value="${r?.portions ?? 2}"></label>
        <label class="field grow">Minutes<input type="number" name="minutes" min="1" value="${r?.minutes ?? ''}"></label></div>
      <label class="field">Ingredients, one per line (amount, unit, name)<textarea name="ing" placeholder="200 g spaghetti&#10;3 cloves garlic&#10;salt" required>${esc(ingText)}</textarea></label>
      <label class="field">Steps, one per line<textarea name="steps">${esc((r?.steps || []).join('\n'))}</textarea></label>
      <label class="field">Note (optional, e.g. baby tip)<input type="text" name="note" maxlength="300" value="${esc(r?.note ?? '')}"></label>
      <div class="sticky-actions"><button class="btn primary" type="submit">Save</button>
        ${r ? '<button class="btn danger" type="button" id="del">Delete</button>' : ''}<button class="btn" type="button" data-close>Cancel</button></div>
    </form>`, (d) => {
    d.querySelector('#f').onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      const body = {
        title: f.title.value, portions: +f.portions.value || 2, minutes: f.minutes.value ? +f.minutes.value : null, note: f.note.value,
        ingredients: f.ing.value.split('\n').map(parseLine).filter(Boolean),
        steps: f.steps.value.split('\n').map((s) => s.trim()).filter(Boolean),
      };
      attempt(async () => { await api(r ? `/recipes/${r.id}` : '/recipes', { method: r ? 'PUT' : 'POST', body }); d.close(); (onChange || route)(); toast('Recipe saved'); });
    };
    d.querySelector('#del')?.addEventListener('click', () => attempt(async () => { await api(`/recipes/${r.id}`, { method: 'DELETE' }); d.close(); (onChange || route)(); toast('Recipe deleted'); }));
  });
}

boot().catch((e) => { if (e.message !== 'login') $app.innerHTML = `<p class="err">${esc(e.message)}</p>`; });
