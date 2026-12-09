<?php
declare(strict_types=1);

/** Calls to Claude, always through the server so the API key never reaches the browser. */
final class Ai
{
    private const API = 'https://api.anthropic.com/v1/messages';

    public static function configured(): bool
    {
        return !empty($GLOBALS['config']['anthropic_key']);
    }

    private static function budget(): void
    {
        $limit = (int) ($GLOBALS['config']['ai_calls_per_day'] ?? 60);
        $k = 'ai:' . date('Y-m-d');
        $n = (int) Db::meta($k, '0');
        if ($n >= $limit) throw new HttpError(429, "Daily limit of $limit AI requests reached. It resets at midnight.");
        Db::setMeta($k, (string) ($n + 1));
    }

    /** @param array $content Claude message content blocks */
    public static function ask(string $system, array $content, int $maxTokens = 4000): string
    {
        if (!self::configured()) {
            throw new HttpError(503, 'AI is not set up on the server yet: the ANTHROPIC_API_KEY secret is missing.');
        }
        self::budget();
        @set_time_limit(150);
        $payload = json_encode([
            'model' => $GLOBALS['config']['model'] ?? 'claude-sonnet-5-5',
            'max_tokens' => $maxTokens,
            'system' => $system,
            'messages' => [['role' => 'user', 'content' => $content]],
        ], JSON_UNESCAPED_UNICODE);
        $ch = curl_init($GLOBALS['config']['anthropic_url'] ?? self::API);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $payload,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 140,
            CURLOPT_HTTPHEADER => [
                'content-type: application/json',
                'x-api-key: ' . $GLOBALS['config']['anthropic_key'],
                'anthropic-version: 2023-06-01',
            ],
        ]);
        $res = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($res === false) throw new HttpError(502, 'Could not reach the AI service: ' . $err);
        $data = json_decode((string) $res, true);
        if ($code >= 400) {
            error_log('pantry ai: HTTP ' . $code . ' ' . substr((string) $res, 0, 300));
            $msg = $code === 401 ? 'The API key was rejected. Check the ANTHROPIC_API_KEY secret.' : ($code === 429 ? 'The AI service is busy or out of credit. Try again shortly.' : 'The AI service returned an error (' . $code . ').');
            throw new HttpError(502, $msg);
        }
        $text = '';
        foreach (($data['content'] ?? []) as $b) {
            if (($b['type'] ?? '') === 'text') $text .= $b['text'];
        }
        return $text;
    }

    public static function json(string $text): array
    {
        $a = strpos($text, '{');
        $b = strrpos($text, '}');
        if ($a === false || $b === false) throw new HttpError(502, 'The AI answer was not readable. Try again.');
        $d = json_decode(substr($text, $a, $b - $a + 1), true);
        if (!is_array($d)) throw new HttpError(502, 'The AI answer was not readable. Try again.');
        return $d;
    }

    // ---------- clean what comes back ----------

    private static function num($v): ?float
    {
        return is_numeric($v) && (float) $v > 0 ? round((float) $v, 2) : null;
    }

    public static function cleanIngredients($list): array
    {
        $out = [];
        foreach (is_array($list) ? $list : [] as $i) {
            $name = trim((string) ($i['name'] ?? ''));
            if ($name === '') continue;
            $unit = mb_strtolower(trim((string) ($i['unit'] ?? '')));
            $c = Inv::unit($unit);
            $row = ['name' => mb_substr(mb_strtolower($name), 0, 80), 'qty' => self::num($i['qty'] ?? null), 'unit' => $c === 'pcs' ? '' : ($c === 'x' ? mb_substr($unit, 0, 12) : $c)];
            if (!empty($i['opt'])) $row['opt'] = true; // optional: never counted as missing
            if (isset($i['ref']) && is_int($i['ref']) && $i['ref'] > 0) $row = ['name' => $row['name'], 'qty' => null, 'unit' => '', 'ref' => $i['ref']]; // another recipe: no amount
            $out[] = $row;
        }
        return array_slice($out, 0, 40);
    }

    public static function cleanRecipe(array $r): ?array
    {
        $title = trim((string) ($r['title'] ?? ''));
        $ing = self::cleanIngredients($r['ingredients'] ?? []);
        if ($title === '' || !$ing) return null;
        $steps = array_values(array_filter(array_map(fn($s) => trim((string) $s), is_array($r['steps'] ?? null) ? $r['steps'] : [])));
        return [
            'title' => mb_substr($title, 0, 120),
            'minutes' => is_numeric($r['minutes'] ?? null) ? max(1, min(600, (int) $r['minutes'])) : null,
            'portions' => is_numeric($r['portions'] ?? null) ? max(1, min(20, (int) $r['portions'])) : 2,
            'ingredients' => $ing,
            'steps' => array_slice(array_map(fn($s) => mb_substr($s, 0, 600), $steps), 0, 20),
            'note' => mb_substr(trim((string) ($r['note'] ?? '')), 0, 300),
        ];
    }

    // ---------- the two jobs ----------

    /** Receipt text, receipt photos or a photo of a shelf, into stock lines to review. */
    public static function intake(array $images, string $text, string $mode): array
    {
        $content = [];
        foreach ($images as $img) {
            $type = (string) ($img['media_type'] ?? '');
            $data = (string) ($img['data'] ?? '');
            if (!in_array($type, ['image/jpeg', 'image/png', 'image/webp'], true) || $data === '' || strlen($data) > 6_000_000) {
                throw new HttpError(400, 'One of the photos could not be used. Try a JPEG or PNG under a few MB.');
            }
            $content[] = ['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => $type, 'data' => $data]];
        }
        $what = $mode === 'shelf' ? 'photos of a fridge, freezer, pantry or spice rack' : 'a grocery receipt (photo or pasted text)';
        $content[] = ['type' => 'text', 'text' => ($text !== '' ? "Pasted text:\n" . mb_substr($text, 0, 8000) . "\n\n" : '') . "Read the food items from this $what."];
        $system = <<<'S'
You turn grocery receipts and photos of shelves into a stock list for a home kitchen app. Reply with JSON only:
{"items":[{"name":"...","qty":number|null,"unit":"g|kg|ml|dl|l|pcs|","location":"fridge|freezer|pantry|spice","shelf_life_days":number|null}]}
Rules:
- Only edible groceries. Skip bags, deposits, discounts, totals, cleaning products, pet food.
- Names in plain English (unless a language override below says otherwise), generic and singular-friendly ("whole milk", "cherry tomatoes", "chicken breast"); translate German, French, Italian and Swedish receipt abbreviations. No brand names unless the brand is the product.
- qty and unit: use the weight or volume printed for the pack (500 g, 1 l); for countable items use the number of pieces with unit "pcs" (or "" ). If it cannot be told from the source, qty is null. Never invent quantities, especially for photos of shelves.
- location: where it is normally stored. Frozen items are freezer. Dried spices and herbs are spice.
- shelf_life_days: typical days until it should be eaten once bought for fresh and chilled items, else null.
- Merge duplicate lines of the same product.
- Metric units only (g, kg, ml, dl, l).
S;
        if (Inv::lang() === 'sv') $system .= "\nLanguage override: write every item name in Swedish (for example \"mjölk\", \"körsbärstomater\", \"kycklingfilé\") instead of English. The JSON keys and unit codes stay as specified.";
        $d = self::json(self::ask($system, $content, 3000));
        $items = [];
        foreach (is_array($d['items'] ?? null) ? $d['items'] : [] as $i) {
            $name = trim((string) ($i['name'] ?? ''));
            if ($name === '') continue;
            $loc = in_array($i['location'] ?? '', Inv::LOCATIONS, true) ? $i['location'] : Inv::guessLocation($name);
            $days = is_numeric($i['shelf_life_days'] ?? null) ? (int) $i['shelf_life_days'] : null;
            $items[] = [
                'name' => mb_substr($name, 0, 80),
                'qty' => $loc === 'spice' ? null : self::num($i['qty'] ?? null),
                'unit' => Inv::stockUnit((string) ($i['unit'] ?? '')),
                'location' => $loc,
                'expires' => $days !== null && $days > 0 && $days < 400 && $loc !== 'spice' ? date('Y-m-d', strtotime("+$days days")) : null,
            ];
        }
        return $items;
    }

    /** New recipes built around the stock. */
    public static function recipes(string $wish, int $count, string $household, int $portions, array $anchors, array $already): array
    {
        $lines = [];
        $today = date('Y-m-d');
        foreach (Db::all('SELECT * FROM items ORDER BY location, name') as $r) {
            $amt = $r['qty'] === null ? 'have' : rtrim(rtrim(number_format((float) $r['qty'], 2, '.', ''), '0'), '.') . ($r['unit'] !== '' ? ' ' . $r['unit'] : ' pcs');
            $exp = $r['expires'] ? ', expires in ' . max(0, (int) round((strtotime($r['expires']) - strtotime($today)) / 86400)) . ' days' : '';
            $lines[] = "- {$r['name']} ({$r['location']}): $amt$exp";
        }
        if (!$lines && !$anchors) throw new HttpError(400, 'Add some food to the stock first, or name the ingredients you want to cook with.');
        $system = <<<'S'
You are a practical home-cooking assistant. Suggest dinner recipes built around what is on hand. Reply with JSON only:
{"recipes":[{"title":"...","minutes":number,"portions":number,"ingredients":[{"name":"...","qty":number|null,"unit":"g|kg|ml|dl|l|tbsp|tsp|pcs|"}],"steps":["..."],"note":"..."}]}
Rules:
- Use the EXACT stock names given when an ingredient is something on hand. Anything not on hand must still be listed, so it can go on a shopping list; keep those to a minimum.
- Use up items that expire soon first. Do not use more of an item than is on hand.
- Quantities are for the stated number of portions, in metric units only (g, kg, ml, dl, l, tbsp, tsp, pcs). Whole items use unit "pcs". Salt, pepper and water need no quantity.
- Steps are short and concrete, 4 to 8 of them.
- note: one short line only when it matters for the household (for example when to set a baby portion aside before salting). Otherwise "".
- Different recipes must differ in main ingredient or cuisine.
- If "Cook with" ingredients are given, EVERY recipe must use ALL of them as a main part of the dish. Then the rest of the stock is only an option: use a stock item when it fits naturally, never force it, and freely add ingredients that are not on hand (they go on a shopping list). Do not build the recipe around other stock items instead.
- Never use cups, ounces, pounds or Fahrenheit: grams, millilitres, decilitres, litres and degrees Celsius only.
S;
        if (Inv::lang() === 'sv') $system .= "\nLanguage override: the household speaks Swedish. Write titles, ingredient names, steps and notes in Swedish, using the exact stock names when an ingredient is on hand. The JSON keys and the unit codes (g, kg, ml, dl, l, tbsp, tsp, pcs) stay as specified; tbsp is msk and tsp is tsk.";
        $user = "Household: $household\nPortions per dinner: $portions\nRecipes wanted: $count\n"
            . ($anchors ? "Cook with (required in every recipe): " . implode(', ', $anchors) . "\n" : '')
            . ($wish !== '' ? "Wish: " . mb_substr($wish, 0, 300) . "\n" : '')
            . ($already ? "Do not repeat these: " . implode(', ', $already) . "\n" : '')
            . "\nOn hand" . ($anchors ? ' (optional extras)' : '') . ":\n" . ($lines ? implode("\n", $lines) : '(nothing listed)');
        $d = self::json(self::ask($system, [['type' => 'text', 'text' => $user]], 1500 + 900 * $count));
        $out = [];
        foreach (is_array($d['recipes'] ?? null) ? $d['recipes'] : [] as $r) {
            if (!is_array($r) || !($c = self::cleanRecipe($r))) continue;
            if ($anchors && !Inv::usesAnchors($c['ingredients'], $anchors)) continue; // check, don't trust
            $out[] = $c;
        }
        if (!$out) throw new HttpError(502, $anchors ? 'Claude did not come back with recipes that use ' . implode(' and ', $anchors) . '. Try again or rephrase.' : 'The AI did not return any usable recipes. Try again.');
        return $out;
    }
}
