// Amount reading: node tests/amount.test.mjs
import { parseLine, repairIngredient } from '../public/js/amount.js';

let fails = 0, n = 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function line(text, name, qty, unit = '') {
  n++;
  const got = parseLine(text);
  if (!same(got, { name, qty, unit })) { fails++; console.log(`✗ parseLine(${JSON.stringify(text)})\n   want ${JSON.stringify({ name, qty, unit })}\n   got  ${JSON.stringify(got)}`); }
}
function fix(ing, want) {
  n++;
  const got = repairIngredient(ing);
  if (!same(got, want)) { fails++; console.log(`✗ repairIngredient(${JSON.stringify(ing)})\n   want ${JSON.stringify(want)}\n   got  ${JSON.stringify(got)}`); }
}

// what worked before must keep working
line('2 eggs', 'eggs', 2);
line('500 g flour', 'flour', 500, 'g');
line('1,5 l milk', 'milk', 1.5, 'l');
line('3 cloves garlic', 'garlic', 3, 'clove');
line('3 klyftor vitlök', 'vitlök', 3, 'clove');
line('2 msk smör', 'smör', 2, 'tbsp');
line('1 tsk salt', 'salt', 1, 'tsp');
line('1 krm kanel', 'kanel', 1, 'ml');
line('250g mjöl', 'mjöl', 250, 'g');
line('2dl grädde', 'grädde', 2, 'dl');
line('4 st ägg', 'ägg', 4);
line('2 gurkor', 'gurkor', 2);              // "g" is not a unit when letters follow
line('1 stor lök', 'stor lök', 1);          // nor "st"
line('1 pack pasta', 'pasta', 1, 'pack');
line('1 burk (400 g) krossade tomater', '(400 g) krossade tomater', 1, 'can');
line('salt', 'salt', null);
line('cumin', 'cumin', null);
if (parseLine('   ') !== null) { fails++; console.log('✗ blank line should give null'); }
n++;

// approximate
line('ca 2 dl grädde', 'grädde', 2, 'dl');
line('ca. 500 g nötfärs', 'nötfärs', 500, 'g');
line('cirka 3 msk olja', 'olja', 3, 'tbsp');
line('c:a 1 l vatten', 'vatten', 1, 'l');
line('~2 dl mjölk', 'mjölk', 2, 'dl');
line('ca 300 g färska räkor, skalade,', 'färska räkor, skalade', 300, 'g');
line('ca 500 g kycklinglårfilé (ekologisk med skinnet kvar)', 'kycklinglårfilé (ekologisk med skinnet kvar)', 500, 'g');
line('capunti', 'capunti', null);            // not "ca"
line('caponata', 'caponata', null);

// ranges count as the upper end
line('1-2 msk smör', 'smör', 2, 'tbsp');
line('1–2 msk smör', 'smör', 2, 'tbsp');
line('0,5-1 tsk salt', 'salt', 1, 'tsp');
line('ca 500-600 g vit fisk (sej, kolja, torsk)', 'vit fisk (sej, kolja, torsk)', 600, 'g');
line('2 till 3 dl vatten', 'vatten', 3, 'dl');
line('6 - 8 bao buns', 'bao buns', 8);
line('1,5-2 dl rapsolja', 'rapsolja', 2, 'dl');

// fractions
line('½ tsk salt', 'salt', 0.5, 'tsp');
line('1/2 dl grädde', 'grädde', 0.5, 'dl');
line('1 1/2 dl mjölk', 'mjölk', 1.5, 'dl');
line('1½ dl mjölk', 'mjölk', 1.5, 'dl');
line('1 ½ dl mjölk', 'mjölk', 1.5, 'dl');
line('¾ l buljong', 'buljong', 0.75, 'l');
line('⅓ gurka', 'gurka', 0.333);
line('1/0 dl mjölk', '1/0 dl mjölk', null);  // nonsense stays text

// other units and words
line('5 cl rom', 'rom', 50, 'ml');
line('2 hg skinka', 'skinka', 200, 'g');
line('4 cm färsk ingefära', 'färsk ingefära', 4, 'cm');
line('2 kvistar timjan', 'timjan', 2, 'sprig');
line('1 näve spenat', 'spenat', 1, 'handful');
line('2 EL Olivenöl', 'Olivenöl', 2, 'tbsp');
line('1 liter mjölk', 'mjölk', 1, 'l');
line('2 x 400 g krossade tomater', 'krossade tomater', 800, 'g');
line('3 x 125 g mozzarella', 'mozzarella', 375, 'g');
line('2 x ägg', 'ägg', 2);
line('en nypa salt', 'salt', 1, 'pinch');
line('en lök', 'lök', 1);
line('två burkar kikärtor', 'kikärtor', 2, 'can');
line('en halv citron', 'citron', 0.5);
line('ett halvt paket jäst', 'jäst', 0.5, 'pack');
line('enbär', 'enbär', null);
line('a pinch of salt', 'salt', 1, 'pinch');
line('- 2 dl mjölk', 'mjölk', 2, 'dl');

// optional
line('ev 1 tsk chiliflakes', 'chiliflakes (valfritt)', 1, 'tsp');
line('ev 0,5-1 chilifrukt, hackad', 'chilifrukt, hackad (valfritt)', 1);
line('ev salt', 'salt (valfritt)', null);
line('valfritt 2 dl grädde', 'grädde (valfritt)', 2, 'dl');
line('ev korianderblad (valfritt)', 'korianderblad (valfritt)', null);

// numbers that belong to the name
line('00-mjöl', '00-mjöl', null);
line('3-minutersägg', '3-minutersägg', null);
line('10 % grädde', '10 % grädde', null);

// saved before: what the first parser made of these lines, and what reading again gives
fix({ name: '-2 msk crispy chili oil', qty: 1, unit: '' }, { name: 'crispy chili oil', qty: 2, unit: 'tbsp' });
fix({ name: '-3 potatisar', qty: 2, unit: '' }, { name: 'potatisar', qty: 3, unit: '' });
fix({ name: '-180 g bacon', qty: 140, unit: '' }, { name: 'bacon', qty: 180, unit: 'g' });
fix({ name: '-1 citron, zest och pressad saft', qty: 0.5, unit: '' }, { name: 'citron, zest och pressad saft', qty: 1, unit: '' });
fix({ name: 'cm färsk ingefära', qty: 4, unit: '' }, { name: 'färsk ingefära', qty: 4, unit: 'cm' });
fix({ name: 'ca 50 g ansjovis', qty: null, unit: '' }, { name: 'ansjovis', qty: 50, unit: 'g' });
fix({ name: 'ca 500-600 g vit fisk (sej, kolja, torsk)', qty: null, unit: '' }, { name: 'vit fisk (sej, kolja, torsk)', qty: 600, unit: 'g' });
fix({ name: 'ca 2 klyftor vitlök', qty: null, unit: '' }, { name: 'vitlök', qty: 2, unit: 'clove' });
fix({ name: 'ev 1 tsk chiliflakes', qty: null, unit: '' }, { name: 'chiliflakes (valfritt)', qty: 1, unit: 'tsp' });
fix({ name: '½ dl mjölk', qty: 1, unit: '' }, { name: 'mjölk', qty: 1.5, unit: 'dl' });
// left alone
fix({ name: 'salt', qty: null, unit: '' }, null);
fix({ name: 'ev salt', qty: null, unit: '' }, null);
fix({ name: 'plättar (ca 16 st)', qty: null, unit: '' }, null);
fix({ name: 'capunti', qty: null, unit: '' }, null);
fix({ name: 'lök', qty: 2, unit: 'pcs' }, null);
fix({ name: 'smör', qty: 50, unit: 'g' }, null);
fix({ name: 'pulled pork', qty: null, unit: '', ref: 7 }, null);
fix({ name: 'cm', qty: 4, unit: 'cm' }, null);

console.log(fails ? `${fails} of ${n} amount checks failed` : `all ${n} amount checks pass`);
process.exit(fails ? 1 : 0);
