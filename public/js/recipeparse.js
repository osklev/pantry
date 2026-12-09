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
