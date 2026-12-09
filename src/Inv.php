<?php
declare(strict_types=1);

/** Stock maths: naming, units, "do I have enough", and planning against what's on the shelves. */
final class Inv
{
    /** unit => [dimension, factor to the dimension's base]. g, ml and pieces are the bases. */
    public const UNITS = [
        'g' => ['m', 1], 'kg' => ['m', 1000],
        'ml' => ['v', 1], 'dl' => ['v', 100], 'l' => ['v', 1000], 'tbsp' => ['v', 15], 'tsp' => ['v', 5],
        'pcs' => ['c', 1],
    ];
    public const LOCATIONS = ['fridge', 'freezer', 'pantry', 'spice'];
    /** Never needs to be in stock. */
    private const ALWAYS = ['water'];
    private const DROP_WORDS = ['fresh', 'large', 'small', 'medium', 'big', 'chopped', 'diced', 'sliced', 'finely', 'roughly', 'organic', 'bio', 'a', 'of', 'the',
        // Swedish
        'färsk', 'färska', 'färskt', 'stor', 'stora', 'liten', 'lilla', 'små', 'hackad', 'hackade', 'skivad', 'skivade', 'finhackad', 'finhackade', 'ekologisk', 'ekologiska', 'en', 'ett', 'av'];
    private const ALIASES = [
        'spring onion' => 'scallion', 'green onion' => 'scallion', 'coriander' => 'cilantro', 'aubergine' => 'eggplant',
        'courgette' => 'zucchini', 'rocket' => 'arugula', 'capsicum' => 'bell pepper', 'prawn' => 'shrimp',
        'chickpea' => 'chickpea', 'garbanzo bean' => 'chickpea', 'mince' => 'minced beef', 'ground beef' => 'minced beef',
        'beef mince' => 'minced beef', 'double cream' => 'cream', 'heavy cream' => 'cream', 'whipping cream' => 'cream',
        'plain flour' => 'flour', 'all purpose flour' => 'flour', 'caster sugar' => 'sugar', 'white sugar' => 'sugar',
        'tin tomato' => 'canned tomato', 'tinned tomato' => 'canned tomato', 'chopped tomato' => 'canned tomato',
        'extra virgin olive oil' => 'olive oil', 'natural yogurt' => 'yogurt', 'yoghurt' => 'yogurt', 'greek yogurt' => 'yogurt',
        'whole milk' => 'milk', 'skimmed milk' => 'milk', 'semi skimmed milk' => 'milk', 'low fat milk' => 'milk', 'full fat milk' => 'milk',
        'sea salt' => 'salt', 'black pepper' => 'pepper', 'egg' => 'egg',
    ];

    /** Swedish names for the canonical (English) ingredient keys. Only used while the household language is Swedish. */
    private const SV = [
        'milk' => 'mjölk|standardmjölk|mellanmjölk|lättmjölk|minimjölk', 'cream' => 'grädde|matlagningsgrädde|vispgrädde', 'butter' => 'smör',
        'cheese' => 'ost|riven ost|hushållsost', 'parmesan' => 'parmesan|parmesanost', 'yogurt' => 'yoghurt|naturell yoghurt|grekisk yoghurt',
        'quark' => 'kvarg', 'egg' => 'ägg', 'minced beef' => 'nötfärs|köttfärs|färs|blandfärs', 'beef chuck' => 'högrev|grytbitar',
        'chicken thigh' => 'kycklinglår|kycklingben', 'chicken breast' => 'kycklingfilé|kycklingbröst', 'chicken' => 'kyckling',
        'bacon' => 'bacon|stekt bacon', 'ham' => 'skinka', 'sausage' => 'korv|korvar', 'pork' => 'fläskkött|fläsk|fläskfilé',
        'salmon' => 'lax|laxfilé', 'fish' => 'fisk', 'shrimp' => 'räkor|räka', 'turkey' => 'kalkon', 'lamb' => 'lamm|lammkött',
        'onion' => 'lök|gul lök|lökar', 'red onion' => 'rödlök', 'scallion' => 'salladslök|vårlök',
        'garlic' => 'vitlök|vitlöksklyfta|vitlöksklyftor', 'carrot' => 'morot|morötter', 'potato' => 'potatis|potatisar',
        'sweet potato' => 'sötpotatis', 'tomato' => 'tomat|tomater', 'cherry tomato' => 'körsbärstomat|körsbärstomater|cocktailtomater',
        'canned tomato' => 'krossade tomater|krossad tomat|hackade tomater|burktomater|passerade tomater|tomater på burk|tomatkross',
        'tomato paste' => 'tomatpuré', 'bell pepper' => 'paprika|paprikor|röd paprika|gul paprika|grön paprika',
        'cucumber' => 'gurka|gurkor', 'zucchini' => 'zucchini|squash', 'broccoli' => 'broccoli', 'cabbage' => 'kål|vitkål',
        'celery' => 'selleri|bladselleri|stjälkselleri', 'leek' => 'purjolök', 'spinach' => 'spenat|bladspenat',
        'lettuce' => 'sallad|isbergssallad|romansallad', 'mushroom' => 'champinjon|champinjoner|svamp', 'eggplant' => 'aubergine',
        'avocado' => 'avokado', 'lemon' => 'citron|citroner', 'lime' => 'lime', 'ginger' => 'ingefära', 'apple' => 'äpple|äpplen',
        'banana' => 'banan|bananer', 'frozen pea' => 'frysta ärtor|frysta ärter|ärtor|ärter', 'parsley' => 'persilja',
        'cilantro' => 'koriander', 'dill' => 'dill', 'basil' => 'basilika', 'thyme' => 'timjan', 'oregano' => 'oregano',
        'rosemary' => 'rosmarin', 'chili' => 'chili|chilli', 'chili flake' => 'chiliflingor|chilliflingor',
        'paprika' => 'paprikapulver|rökt paprikapulver', 'cumin' => 'spiskummin', 'curry powder' => 'currypulver|curry',
        'turmeric' => 'gurkmeja', 'cinnamon' => 'kanel', 'nutmeg' => 'muskot', 'cardamom' => 'kardemumma', 'bay leaf' => 'lagerblad',
        'saffron' => 'saffran', 'salt' => 'salt|havssalt|flingsalt', 'pepper' => 'peppar|svartpeppar|svart peppar',
        'sugar' => 'socker|strösocker', 'flour' => 'mjöl|vetemjöl', 'rice' => 'ris|jasminris|basmatiris', 'pasta' => 'pasta',
        'spaghetti' => 'spagetti|spaghetti', 'noodle' => 'nudlar', 'bread' => 'bröd|limpa', 'oat' => 'havregryn',
        'red lentil' => 'röda linser|röd lins', 'lentil' => 'linser', 'chickpea' => 'kikärtor|kikärter|kikärta',
        'kidney bean' => 'kidneybönor|kidneyböna', 'black bean' => 'svarta bönor', 'coconut milk' => 'kokosmjölk|kokosgrädde',
        'peanut' => 'jordnötter|jordnöt', 'olive oil' => 'olivolja', 'sesame oil' => 'sesamolja', 'oil' => 'olja|matolja|rapsolja',
        'vinegar' => 'vinäger|ättika', 'soy sauce' => 'sojasås|soja', 'fish sauce' => 'fisksås', 'honey' => 'honung',
        'mustard' => 'senap', 'mayonnaise' => 'majonnäs', 'red wine' => 'rött vin|rödvin', 'white wine' => 'vitt vin|vitvin',
        'tofu' => 'tofu', 'hummus' => 'hummus', 'water' => 'vatten',
    ];
    private const UNIT_WORDS = [
        'gram' => 'g', 'gramm' => 'g', 'grams' => 'g', 'gr' => 'g', 'kilo' => 'kg', 'kilogram' => 'kg',
        'milliliter' => 'ml', 'millilitre' => 'ml', 'deciliter' => 'dl', 'decilitre' => 'dl', 'liter' => 'l', 'litre' => 'l',
        'tablespoon' => 'tbsp', 'tbs' => 'tbsp', 'el' => 'tbsp', 'teaspoon' => 'tsp', 'tl' => 'tsp',
        'msk' => 'tbsp', 'tsk' => 'tsp', 'krm' => 'ml', 'styck' => 'pcs', 'stycken' => 'pcs',
        'piece' => 'pcs', 'pieces' => 'pcs', 'pc' => 'pcs', 'x' => 'pcs', 'stk' => 'pcs', 'st' => 'pcs',
    ];

    // ---------- names and units ----------

    private static ?string $lang = null;
    private static array $aliasCache = [];

    /** Household language: 'sv' (default) or 'en'. */
    public static function lang(): string
    {
        return self::$lang ??= (Db::meta('lang', 'sv') === 'en' ? 'en' : 'sv');
    }

    public static function setLang(string $lang): void
    {
        self::$lang = $lang === 'en' ? 'en' : 'sv';
        Db::setMeta('lang', self::$lang);
    }

    /** The name without alias lookup: lowercase, noise words dropped, singular. */
    private static function norm(string $name): string
    {
        $n = mb_strtolower($name);
        $n = preg_replace('/\([^)]*\)/u', ' ', $n);
        $n = preg_replace('/[^\p{L}\p{N}]+/u', ' ', $n);
        $out = [];
        foreach (preg_split('/\s+/u', trim($n)) as $t) {
            if ($t === '' || in_array($t, self::DROP_WORDS, true)) continue;
            $out[] = self::singular($t);
        }
        return implode(' ', $out);
    }

    /** Normalised alias => canonical key, for the current language. */
    private static function aliases(): array
    {
        $lang = self::lang();
        if (isset(self::$aliasCache[$lang])) return self::$aliasCache[$lang];
        $map = [];
        foreach (self::ALIASES as $a => $v) $map[self::norm($a)] = $v;
        if ($lang === 'sv') {
            foreach (self::SV as $en => $list) {
                $canon = self::norm($en);
                $canon = $map[$canon] ?? $canon;
                foreach (explode('|', $list) as $w) $map[self::norm($w)] = $canon;
            }
        }
        return self::$aliasCache[$lang] = $map;
    }

    public static function key(string $name): string
    {
        $k = self::norm($name);
        return self::aliases()[$k] ?? $k;
    }

    /** Recompute every stock key, after the language (and so the alias table) changed. */
    public static function rekey(): void
    {
        foreach (Db::all('SELECT id, name FROM items') as $r) Db::run('UPDATE items SET key = ? WHERE id = ?', [self::key($r['name']), $r['id']]);
    }

    private static function singular(string $t): string
    {
        $len = mb_strlen($t);
        if ($len > 4 && str_ends_with($t, 'ies')) return mb_substr($t, 0, -3) . 'y';
        if ($len > 4 && str_ends_with($t, 'oes')) return mb_substr($t, 0, -2);
        if ($len > 3 && str_ends_with($t, 's') && !preg_match('/(ss|us|is)$/u', $t)) return mb_substr($t, 0, -1);
        return $t;
    }

    /** Canonical unit: one of UNITS, '' for none, or 'x' for things like cloves or bunches that aren't tracked by amount. */
    public static function unit(string $u): string
    {
        $u = mb_strtolower(trim($u), 'UTF-8');
        $u = rtrim($u, '.');
        if ($u === '') return 'pcs';
        $u = self::UNIT_WORDS[$u] ?? $u;
        return isset(self::UNITS[$u]) ? $u : 'x';
    }

    /** What to store for a unit the person typed: a known unit, or '' for pieces. Odd units are kept out of stock. */
    public static function stockUnit(string $u): string
    {
        $c = self::unit($u);
        return $c === 'pcs' || $c === 'x' ? '' : $c;
    }

    public static function guessLocation(string $name): string
    {
        $k = self::key($name);
        $has = fn(array $words) => (bool) array_filter($words, fn($w) => str_contains(" $k ", " $w "));
        if ($has(['salt', 'pepper', 'paprika', 'cumin', 'oregano', 'thyme', 'rosemary', 'basil', 'cinnamon', 'chili', 'curry', 'turmeric', 'nutmeg', 'cardamom', 'coriander', 'ginger powder', 'bay leaf', 'saffron', 'garam masala', 'vanilla'])) return 'spice';
        if ($has(['frozen', 'ice cream', 'ice'])) return 'freezer';
        if ($has(['milk', 'cream', 'butter', 'cheese', 'yogurt', 'quark', 'egg', 'chicken', 'beef', 'pork', 'fish', 'salmon', 'bacon', 'ham', 'sausage', 'spinach', 'lettuce', 'salad', 'mushroom', 'tofu', 'cucumber', 'zucchini', 'broccoli', 'cabbage', 'celery', 'leek', 'herb', 'parsley', 'cilantro', 'dill', 'mozzarella', 'feta', 'hummus', 'shrimp', 'turkey', 'lamb', 'minced beef'])) return 'fridge';
        return 'pantry';
    }

    /** Loose match for "I want to cook with X": same name, or X's main word inside a longer name (beef, beef chuck). */
    public static function matchesAnchor(string $ingredient, string $anchor): bool
    {
        $a = self::key($anchor);
        $i = self::key($ingredient);
        if ($a === '' || $i === '') return false;
        if ($a === $i) return true;
        $at = explode(' ', $a);
        $it = explode(' ', $i);
        $head = end($at);
        if (!in_array($head, $it, true)) return false;
        return !array_diff($at, $it) || !array_diff($it, $at);
    }

    /** Does the ingredient list contain every wanted ingredient? */
    public static function usesAnchors(array $ingredients, array $anchors): bool
    {
        foreach ($anchors as $a) {
            $hit = false;
            foreach ($ingredients as $ing) {
                if (self::matchesAnchor((string) $ing['name'], $a)) { $hit = true; break; }
            }
            if (!$hit) return false;
        }
        return true;
    }

    // ---------- stock as a map ----------

    /** key => [name, dims => [m|v|c => base amount], unknown => bool, expires => ?date, ids => []] */
    public static function stockMap(): array
    {
        $map = [];
        foreach (Db::all('SELECT * FROM items') as $r) {
            $s = &$map[$r['key']];
            $s ??= ['name' => $r['name'], 'dims' => [], 'unknown' => false, 'expires' => null, 'ids' => []];
            $s['ids'][] = (int) $r['id'];
            if ($r['qty'] === null) {
                $s['unknown'] = true;
            } else {
                $c = self::unit((string) $r['unit']);
                [$dim, $mult] = self::UNITS[$c] ?? ['c', 1];
                $s['dims'][$dim] = ($s['dims'][$dim] ?? 0) + (float) $r['qty'] * $mult;
            }
            if ($r['expires'] && ($s['expires'] === null || $r['expires'] < $s['expires'])) {
                $s['expires'] = $r['expires'];
            }
            unset($s);
        }
        return $map;
    }

    /** Is this ingredient covered? [status ok|short|missing, short qty in the ingredient's own unit]. */
    public static function need(array $stock, array $ing, float $scale): array
    {
        $k = self::key((string) $ing['name']);
        if ($k === '' || in_array($k, self::ALWAYS, true)) return ['ok', 0.0];
        $q = $ing['qty'] ?? null;
        if (!isset($stock[$k])) return ['missing', $q === null ? 0.0 : (float) $q * $scale];
        $u = self::unit((string) ($ing['unit'] ?? ''));
        if ($q === null || !isset(self::UNITS[$u])) return ['ok', 0.0];
        [$dim, $mult] = self::UNITS[$u];
        if (!isset($stock[$k]['dims'][$dim])) return ['ok', 0.0]; // only other units, or amount not tracked
        $need = (float) $q * $scale * $mult;
        $have = $stock[$k]['dims'][$dim];
        if ($have + 1e-6 >= $need) return ['ok', 0.0];
        return ['short', ($need - $have) / $mult];
    }

    /** Simulate cooking: subtract what the shelves hold. */
    public static function take(array &$stock, array $ing, float $scale): void
    {
        if (!empty($ing['opt'])) return;   // whether an optional ingredient was used is not known
        $k = self::key((string) $ing['name']);
        $q = $ing['qty'] ?? null;
        $u = self::unit((string) ($ing['unit'] ?? ''));
        if (!isset($stock[$k]) || $q === null || !isset(self::UNITS[$u])) return;
        [$dim, $mult] = self::UNITS[$u];
        if (isset($stock[$k]['dims'][$dim])) {
            $stock[$k]['dims'][$dim] = max(0.0, $stock[$k]['dims'][$dim] - (float) $q * $scale * $mult);
        }
    }

    /** How well a recipe fits the stock right now. */
    /** A recipe another recipe points to, with every amount dropped (a used recipe only says what it needs, not how much). */
    private static function used(array $ing, array $stock, array $seen): ?array
    {
        if (empty($ing['ref']) || count($seen) >= 4 || in_array((int) $ing['ref'], $seen, true)) return null;
        if (isset($stock[self::key((string) $ing['name'])])) return null; // already in stock (leftovers): counts as a plain ingredient
        $r = Db::one('SELECT id, title, portions, ingredients FROM recipes WHERE id = ? AND saved = 1', [(int) $ing['ref']]);
        if (!$r) return null;
        $list = json_decode($r['ingredients'], true) ?: [];
        return ['id' => (int) $r['id'], 'title' => $r['title'], 'portions' => max(1, (int) $r['portions']),
            'ingredients' => array_map(fn($i) => array_merge($i, ['qty' => null, 'unit' => '']), $list)];
    }

    /** Ingredient lines with used recipes swapped for their own ingredients (no amounts). */
    public static function flatten(array $ingredients, array $stock, array $seen = []): array
    {
        $out = [];
        foreach ($ingredients as $ing) {
            if ($sub = self::used($ing, $stock, $seen)) {
                foreach (self::flatten($sub['ingredients'], $stock, [...$seen, $sub['id']]) as $x) $out[] = $x;
            } else {
                $out[] = $ing;
            }
        }
        return $out;
    }

    public static function evaluate(array $recipe, float $portions, array $stock, ?string $today = null, array $seen = []): array
    {
        if (!$seen && isset($recipe['id'])) $seen = [(int) $recipe['id']];
        $today ??= date('Y-m-d');
        $soon = date('Y-m-d', strtotime($today . ' +4 days'));
        $scale = $portions / max(1, (int) $recipe['portions']);
        $rows = [];
        $total = $ok = 0;
        $missing = [];
        $expiring = [];
        foreach ($recipe['ingredients'] as $ing) {
            $k = self::key((string) $ing['name']);
            if ($k === '' || in_array($k, self::ALWAYS, true)) continue;
            if ($sub = self::used($ing, $stock, $seen)) {
                $e = self::evaluate($sub, (float) $sub['portions'], $stock, $today, [...$seen, $sub['id']]);
                $total += $e['total'];
                $ok += $e['have'];
                array_push($missing, ...$e['missing']);
                array_push($expiring, ...$e['expiring']);
                $rows[] = $ing + ['status' => $e['missing'] ? 'missing' : 'ok', 'short' => 0.0, 'sub_missing' => array_column($e['missing'], 'name')];
                continue;
            }
            if (!empty($ing['opt'])) {   // optional: shown, never counted, never on the shopping list
                $rows[] = $ing + ['status' => isset($stock[$k]) ? 'ok' : 'optional', 'short' => 0.0];
                continue;
            }
            [$status, $short] = self::need($stock, $ing, $scale);
            $total++;
            $row = $ing + ['status' => $status, 'short' => round($short, 1)];
            if ($status === 'ok') {
                $ok++;
                $exp = $stock[$k]['expires'] ?? null;
                if ($exp !== null && $exp <= $soon) {
                    $expiring[] = ['name' => $ing['name'], 'expires' => $exp];
                    $row['expires'] = $exp;
                }
            } else {
                $missing[] = ['name' => $ing['name'], 'status' => $status, 'short' => round($short, 1), 'unit' => $ing['unit'] ?? ''];
            }
            $rows[] = $row;
        }
        $coverage = $total ? $ok / $total : 1.0;
        return [
            'ingredients' => $rows,
            'total' => $total,
            'have' => $ok,
            'missing' => $missing,
            'expiring' => $expiring,
            'score' => round($coverage * 100 + 15 * count($expiring) - 2 * count($missing), 1),
        ];
    }

    // ---------- the real shelves ----------

    /** Take cooked amounts out of the real stock, earliest expiry first. Returns what changed. */
    public static function consume(array $ing, float $scale): ?array
    {
        if (!empty($ing['opt'])) return null;
        $q = $ing['qty'] ?? null;
        $u = self::unit((string) ($ing['unit'] ?? ''));
        $k = self::key((string) $ing['name']);
        if ($k === '' || in_array($k, self::ALWAYS, true)) return null;
        $rows = Db::all('SELECT * FROM items WHERE key = ? ORDER BY expires IS NULL, expires, id', [$k]);
        if (!$rows) return ['name' => $ing['name'], 'note' => 'not in stock'];
        if ($q === null || !isset(self::UNITS[$u])) return null;
        [$dim, $mult] = self::UNITS[$u];
        $left = (float) $q * $scale * $mult;
        $used = 0.0;
        $removed = false;
        foreach ($rows as $r) {
            if ($left <= 1e-6) break;
            if ($r['qty'] === null) continue;
            [$rdim, $rmult] = self::UNITS[self::unit((string) $r['unit'])] ?? ['c', 1];
            if ($rdim !== $dim) continue;
            $have = (float) $r['qty'] * $rmult;
            $take = min($have, $left);
            $left -= $take;
            $used += $take;
            $remain = ($have - $take) / $rmult;
            if ($remain <= 1e-6) {
                Db::run('DELETE FROM items WHERE id = ?', [$r['id']]);
                $removed = true;
            } else {
                Db::run("UPDATE items SET qty = ?, updated_at = datetime('now') WHERE id = ?", [round($remain, 2), $r['id']]);
            }
        }
        if ($used <= 0) return null;
        return ['name' => $ing['name'], 'used' => round($used / $mult, 1), 'unit' => $ing['unit'] ?? '', 'removed' => $removed];
    }

    /** Add stock, merging into an existing line with the same name, place and unit. */
    public static function addItem(string $name, ?float $qty, string $unit, string $location, ?string $expires): int
    {
        $name = trim(mb_substr($name, 0, 80));
        $unit = self::stockUnit($unit);
        $key = self::key($name);
        if ($key === '') throw new HttpError(400, 'Give the item a name.');
        if (!in_array($location, self::LOCATIONS, true)) $location = self::guessLocation($name);
        if ($location === 'spice') $qty = null;
        if ($qty !== null && $qty <= 0) $qty = null;
        $same = Db::one(
            'SELECT * FROM items WHERE key = ? AND location = ? AND unit = ? AND ((qty IS NULL) = (? IS NULL)) AND COALESCE(expires, \'\') = COALESCE(?, \'\')',
            [$key, $location, $unit, $qty, $expires]
        );
        if ($same && $qty !== null) {
            Db::run("UPDATE items SET qty = qty + ?, updated_at = datetime('now') WHERE id = ?", [$qty, $same['id']]);
            return (int) $same['id'];
        }
        if ($same) return (int) $same['id'];
        return Db::insert('INSERT INTO items (name, key, location, qty, unit, expires) VALUES (?, ?, ?, ?, ?, ?)', [$name, $key, $location, $qty, $unit, $expires]);
    }

    /** Nicest unit for a base amount, for the shopping list. */
    public static function show(float $base, string $dim, string $unit): array
    {
        if ($dim === 'm') return $base >= 1000 ? [round($base / 1000, 2), 'kg'] : [round($base / 10) * 10 ?: round($base, 1), 'g'];
        if ($dim === 'v') {
            [, $mult] = self::UNITS[$unit] ?? ['v', 1];
            if (in_array($unit, ['tbsp', 'tsp', 'dl'], true)) return [round($base / $mult, 1), $unit];
            return $base >= 1000 ? [round($base / 1000, 2), 'l'] : [round($base / 10) * 10 ?: round($base, 1), 'ml'];
        }
        return [ceil($base - 1e-6), ''];
    }
}
