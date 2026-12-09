// Reads one ingredient line into { name, qty, unit }. Pure functions with no DOM, so the app and the node tests share them.
//
//   "2 eggs"                      -> 2, '', eggs
//   "ca 2 dl grädde"              -> 2 dl         ("ca", "cirka", "~" … only say the amount is approximate)
//   "1-2 msk smör", "1 till 2"    -> 2 tbsp       (a range counts as its upper end, so a shopping list never comes up short)
//   "½ tsk salt", "1 1/2 dl", "1½" -> 0.5 tsp, 1.5 dl
//   "2 x 400 g krossade tomater"  -> 800 g
//   "5 cl rom", "2 hg skinka"     -> 50 ml, 200 g (the app only keeps g, kg, ml, dl, l, tbsp, tsp)
//   "en nypa salt", "två burkar"  -> 1 pinch, 2 can
//   "ev 1 tsk chiliflakes"        -> 1 tsp chiliflakes, opt: true (also "x (valfritt)"): an optional ingredient is never missing
//   "salt", "00-mjöl", "10 % grädde" stay as a name without an amount: a near miss is better than a wrong amount.

const FRAC = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6 };
const FR = Object.keys(FRAC).join('');
const NUM = `(?:\\d+(?:[.,]\\d+)?\\s?[${FR}]|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?|[${FR}])`;
const SEP = '(?:\\s*[-–—]\\s*|\\s+(?:till|eller|to|or)\\s+)';
const HEAD = new RegExp(`^(${NUM})(?:${SEP}(${NUM}))?`, 'iu');
const TIMES = new RegExp(`^\\s*[x×]\\s*(${NUM})(?![\\d.,/])`, 'iu');

const round = (v) => Math.round(v * 1000) / 1000;
function num(s) {
  s = s.trim();
  let m;
  if ((m = s.match(new RegExp(`^(\\d+)\\s?([${FR}])$`, 'u')))) return +m[1] + FRAC[m[2]];
  if (s.length === 1 && FRAC[s]) return FRAC[s];
  if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return +m[3] ? +m[1] + +m[2] / +m[3] : NaN;
  if ((m = s.match(/^(\d+)\/(\d+)$/))) return +m[2] ? +m[1] / +m[2] : NaN;
  return parseFloat(s.replace(',', '.'));
}

// word => [stored unit, factor]. Stored units are what the app keeps; the server maps the rest to "present is enough".
const U = {};
const add = (to, factor, ...words) => words.forEach((w) => { U[w] = [to, factor]; });
add('g', 1, 'g', 'gr', 'gram', 'gramm');
add('g', 100, 'hg', 'hekto');
add('kg', 1, 'kg', 'kilo', 'kilogram');
add('ml', 1, 'ml', 'milliliter', 'krm', 'kryddmått');
add('ml', 10, 'cl', 'centiliter');
add('dl', 1, 'dl', 'deciliter');
add('l', 1, 'l', 'liter', 'litre');
add('tbsp', 1, 'msk', 'matsked', 'matskedar', 'tbsp', 'tbs', 'el');
add('tsp', 1, 'tsk', 'tesked', 'teskedar', 'tsp', 'tl');
add('', 1, 'st', 'stk', 'styck', 'stycken', 'pcs', 'pc', 'x');
add('clove', 1, 'klyfta', 'klyftor', 'clove', 'cloves');
add('bunch', 1, 'knippe', 'knippen', 'knippor', 'bunch', 'bunches');
add('can', 1, 'burk', 'burkar', 'can', 'cans');
add('pack', 1, 'förp', 'förpackning', 'förpackningar', 'paket', 'pack', 'packs', 'påse', 'påsar');
add('pinch', 1, 'nypa', 'nypor', 'pinch');
add('slice', 1, 'skiva', 'skivor', 'slice', 'slices');
add('sprig', 1, 'kvist', 'kvistar', 'sprig', 'sprigs');
add('handful', 1, 'näve', 'nävar', 'handful');
add('cm', 1, 'cm');

const WORDS = { en: 1, ett: 1, två: 2, tre: 3, fyra: 4, fem: 5, sex: 6, sju: 7, åtta: 8, nio: 9, tio: 10 };
const APPROX = /^(?:ca|c:a|cirka|ungefär|ungef|runt|omkring|approx|about|~|≈)(?:\.|(?![\p{L}]))\s*/iu;
const OPTIONAL = /^(?:ev|evt|eventuellt|valfritt|valfri|valfria)(?:\.|(?![\p{L}]))\s*/iu;
const TRAIL = /\s*(?:\(\s*(?:valfritt|valfri|ev|evt|eventuellt|optional)\.?\s*\)|,\s*(?:valfritt|valfri|ev|eventuellt|optional))\s*$/i;

function unitAt(rest) {
  const m = rest.match(/^\s*([\p{L}]+)(\.?)(?![\p{L}\p{N}])/u);
  if (!m) return null;
  const u = U[m[1].toLowerCase()];
  return u ? { unit: u[0], factor: u[1], length: m[0].length } : null;
}

/** "2 eggs" -> { name: 'eggs', qty: 2, unit: '' }. Returns null for an empty line. */
export function parseLine(line) {
  let t = String(line ?? '').trim().replace(/^[-•*·]\s+/, '');
  if (!t) return null;

  let optional = false;
  for (let go = true; go;) {
    go = false;
    let m;
    if ((m = t.match(APPROX))) { t = t.slice(m[0].length); go = true; }
    else if ((m = t.match(OPTIONAL))) { t = t.slice(m[0].length); optional = true; go = true; }
  }
  // the one way out: the name loses a trailing "(valfritt)" and the line is marked optional
  const done = (name, qty, unit) => {
    const m = name.match(TRAIL);
    const opt = optional || (m !== null && m.index > 0);
    const n = m && m.index > 0 ? name.slice(0, m.index).replace(/[\s,;:]+$/, '') : name;
    return opt ? { name: n, qty, unit, opt: true } : { name: n, qty, unit };
  };

  let qty = null, rest = t, unit = '', factor = 1;
  const m = t.match(HEAD);
  if (m) {
    const lo = num(m[1]), hi = m[2] ? num(m[2]) : lo;
    qty = Math.max(lo, hi);
    rest = t.slice(m[0].length);
    if (!(qty > 0) || Number.isNaN(qty)) return done(t, null, '');
    const x = rest.match(TIMES);
    const after = x && unitAt(rest.slice(x[0].length));
    if (x && after && after.unit !== '') {           // "2 x 400 g"
      qty *= num(x[1]);
      ({ unit, factor } = after);
      rest = rest.slice(x[0].length + after.length);
    } else {
      const u = unitAt(rest);
      if (u) { ({ unit, factor } = u); rest = rest.slice(u.length); }
    }
    qty = round(qty * factor);
  } else {
    const w = t.match(/^(en halv|ett halvt|halva|halvt|halv|en|ett|två|tre|fyra|fem|sex|sju|åtta|nio|tio)\s+(?=\S)/iu);
    const a = !w && t.match(/^(?:a|an)\s+(?=\S)/i);
    if (w) {
      const key = w[1].toLowerCase();
      qty = WORDS[key] ?? 0.5;
      rest = t.slice(w[0].length);
      const u = unitAt(rest);
      if (u) { unit = u.unit; qty = round(qty * u.factor); rest = rest.slice(u.length); }
    } else if (a && unitAt(t.slice(a[0].length))) {
      const u = unitAt(t.slice(a[0].length));
      qty = 1; unit = u.unit; rest = t.slice(a[0].length + u.length);
    }
  }
  if (qty == null) return done(t, null, '');

  // "00-mjöl", "10 % grädde", "3-minutersägg": the number belongs to the name
  if (/^\s*(?:[-–—]\S|%|°)/.test(rest) && !unit) return done(t, null, '');

  const name = rest.replace(/^[\s,;:.]+/, '').replace(/^[-–—]\s+/, '').replace(/^(?:of|av)\s+/i, '').replace(/[\s,;:]+$/, '').trim();
  if (!name) return done(t, null, '');
  return done(name, qty, unit);
}

const OLD_FRAGMENT = /^[-–—]\s*\d/;
const OLD_UNITLESS = /^(?:cm|cl|hg|kvist(?:ar)?|näve|nävar)(?![\p{L}])/iu;
const LEAD = /^(?:ca|c:a|cirka|ungefär|ev|evt|eventuellt|~)(?:\.|(?![\p{L}]))/iu;

/** The line as it is typed in the recipe editor, so that parseLine(formatLine(x)) gives x back. `label` writes a unit the way the screen does. */
export function formatLine(i, label = (u) => u) {
  if (i.ref) return `@${i.name}`;
  const amount = i.qty != null ? `${Math.round(i.qty * 100) / 100}${i.unit ? ' ' + label(i.unit, i.qty) : ''} ` : '';
  return `${i.opt ? 'ev ' : ''}${amount}${i.name}`;
}

/**
 * A saved ingredient whose amount the first parser misread or gave up on: "1-2 msk x" saved as 1 + "-2 msk x",
 * "4 cm ingefära" saved as 4 + "cm ingefära", "ca 2 dl x" saved with no amount at all, "ev x" and "x (valfritt)" that were
 * never marked optional. Returns { name, qty, unit, opt? } when reading it again gives a better answer, otherwise null.
 */
export function repairIngredient(ing) {
  if (!ing || ing.ref) return null;
  const name = String(ing.name ?? ''), q = ing.qty ?? null, unit = ing.unit ?? '', opt = !!ing.opt;
  const marked = !opt && (TRAIL.exec(name)?.index ?? 0) > 0;
  let text;
  if (q === null) {
    if (!LEAD.test(name) && !/^[\d½¼¾⅓⅔⅛]/u.test(name) && !marked) return null;
    text = name;
  } else if (OLD_FRAGMENT.test(name)) text = `${q}${name}`;
  else if (/^(?:[½¼¾⅓⅔⅛]|\d+\/\d+)/u.test(name)) text = `${q} ${name}`;
  else if (unit === '' && OLD_UNITLESS.test(name)) text = `${q} ${name}`;
  else if (marked) text = `${q}${unit ? ' ' + unit : ''} ${name}`;   // the amount was fine, only "(valfritt)" moves out of the name
  else return null;
  const p = parseLine(text);
  if (!p || (p.qty === null && !p.opt)) return null;
  if (opt) p.opt = true;
  const same = p.name.toLowerCase() === name.toLowerCase() && p.qty === q && p.unit === unit && !!p.opt === opt;
  return same ? null : p;
}
