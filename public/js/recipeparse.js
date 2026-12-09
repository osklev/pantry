// Pasted recipe text -> recipe drafts. Pure functions, no DOM, so node can test them.
// Understands labelled blocks in Swedish or English:
//   RECEPT 1 / Titel: / Portioner: / Minuter: / Ingredienser: / Steg: / Notering:
// A block starts at a "Recept"/"Recipe" line, or at a "Titel:"/"Title:" line when there are no such lines.
// Ingredient and step lines stay as text; the app turns ingredient lines into amounts with its own parseLine.

const LABELS = [
  ['title', /^(titel|title|namn|name|recept)$/i],
  ['portions', /^(portioner|portion|port|portions|serves|servings)$/i],
  ['minutes', /^(minuter|minuter totalt|tid|minutes|time)$/i],
  ['ingredients', /^(ingredienser|ingredients)$/i],
  ['steps', /^(steg|gör så här|gor sa har|instruktioner|tillagning|steps|method|instructions|directions)$/i],
  ['note', /^(notering|anteckning|tips|note|notes)$/i],
];
const HEADER = /^\s*(?:recept|recipe)\s*\d*\s*[:.\-–]?\s*$/i;

const labelOf = (line) => {
  const m = line.match(/^\s*([^:]{2,24}?)\s*:\s*(.*)$/);
  if (!m) return null;
  const hit = LABELS.find(([, re]) => re.test(m[1]));
  return hit ? { key: hit[0], rest: m[2].trim() } : null;
};
const bullet = /^\s*(?:[-*•–]|\d{1,2}[.)])\s+/;

function blank() { return { title: '', portions: null, minutes: null, ingredients: [], steps: [], note: '' }; }

/** @returns {{title:string,portions:number|null,minutes:number|null,ingredients:string[],steps:string[],note:string}[]} */
export function parseRecipes(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const hasHeaders = lines.some((l) => HEADER.test(l));
  const out = [];
  let cur = null, section = null;
  const start = () => { cur = blank(); out.push(cur); section = null; };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    if (HEADER.test(line)) { start(); continue; }
    const lab = labelOf(line);
    if (lab) {
      if (lab.key === 'title' && !hasHeaders && cur && cur.title) start();
      if (!cur) start();
      section = lab.key;
      if (lab.rest) put(cur, lab.key, lab.rest);
      if (['title', 'portions', 'minutes'].includes(lab.key)) section = null;
      continue;
    }
    if (!cur) continue;
    if (section === 'ingredients' || section === 'steps' || section === 'note') put(cur, section, line);
  }
  return out.filter((r) => r.title && (r.ingredients.length || r.steps.length));
}

function put(r, key, value) {
  const v = value.replace(bullet, '').trim();
  if (!v) return;
  if (key === 'title') r.title = v.slice(0, 120);
  else if (key === 'portions' || key === 'minutes') { const n = parseInt(v, 10); if (n > 0) r[key] = n; }
  else if (key === 'ingredients') r.ingredients.push(v);
  else if (key === 'steps') r.steps.push(v);
  else if (key === 'note') r.note = (r.note ? r.note + ' ' : '') + v;
}

const CSV_COLS = [
  ['title', /^(titel|title|namn|name|recept|recipe)$/i],
  ['url', /^(url|länk|lank|link|källa|source)$/i],
  ['portions', /^(portioner|portion|portions|servings|serves)$/i],
  ['minutes', /^(minuter|minutes|tid|time)$/i],
  ['ingredients', /^(ingredienser|ingredients)$/i],
  ['steps', /^(steg|steps|method|instructions)$/i],
  ['note', /^(notering|anteckning|note|notes)$/i],
];

function csvRows(text) {
  const t = String(text).replace(/^﻿/, '');
  const first = t.split(/\r\n|\r|\n/, 1)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell); rows.push(row);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

/** A CSV with a header row (Titel, URL, Portioner, Minuter, Ingredienser, ...) -> the same drafts as parseRecipes.
 *  Ingredients (and steps) in one cell are separated by | or line breaks. A URL becomes the note "Source: ...". */
export function parseRecipeCsv(text) {
  const rows = csvRows(text);
  if (rows.length < 2) return [];
  const at = {};
  rows[0].forEach((h, n) => { const hit = CSV_COLS.find(([k, re]) => !(k in at) && re.test(h)); if (hit) at[hit[0]] = n; });
  if (!('title' in at) || !('ingredients' in at)) return [];
  const list = (s) => String(s || '').split(/\s\|\s|\||\r\n|\r|\n/).map((x) => x.replace(bullet, '').trim()).filter(Boolean);
  const out = [];
  for (const r of rows.slice(1)) {
    const g = (k) => (k in at ? (r[at[k]] ?? '') : '');
    const r0 = blank();
    r0.title = g('title').slice(0, 120);
    const p = parseInt(g('portions'), 10), m = parseInt(g('minutes'), 10);
    r0.portions = p > 0 ? p : null; r0.minutes = m > 0 ? m : null;
    r0.ingredients = list(g('ingredients'));
    r0.steps = list(g('steps'));
    const url = /^https?:\/\//i.test(g('url')) ? g('url') : '';
    r0.note = [g('note'), url && `Source: ${url}`].filter(Boolean).join(' ');
    if (r0.title && (r0.ingredients.length || r0.steps.length)) out.push(r0);
  }
  return out;
}
