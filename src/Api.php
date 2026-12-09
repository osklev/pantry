<?php
declare(strict_types=1);

final class HttpError extends Exception
{
    public function __construct(public int $status, string $message)
    {
        parent::__construct($message);
    }
}

final class Api
{
    /** Cook/Plan only ever show the best of the matches; the rest stays on the server. */
    private const SUGGEST_MAX = 60;

    public static function handle(string $method, string $path, array $query, array $body): array
    {
        $path = '/' . trim($path, '/');

        $routes = [
            ['POST', '#^/demo/reset$#', fn() => Demo::enabled() ? Demo::reset() : throw new HttpError(404, 'Not found.')],
            ['GET', '#^/settings$#', fn() => self::settings()],
            ['PUT', '#^/settings$#', fn() => self::saveSettings($body)],

            ['GET', '#^/items$#', fn() => self::items()],
            ['POST', '#^/items$#', fn() => self::addItem($body)],
            ['POST', '#^/items/bulk$#', fn() => self::bulkItems($body)],
            ['PUT', '#^/items/(\d+)$#', fn($m) => self::updateItem((int) $m[1], $body)],
            ['DELETE', '#^/items/(\d+)$#', fn($m) => ['deleted' => Db::run('DELETE FROM items WHERE id = ?', [$m[1]])]],

            ['GET', '#^/recipes$#', fn() => !empty($query['brief']) ? self::recipesBrief() : self::recipes()],
            ['POST', '#^/recipes$#', fn() => self::saveRecipe(null, $body)],
            ['POST', '#^/recipes/bulk$#', fn() => self::bulkRecipes($body)],
            ['POST', '#^/recipes/amounts$#', fn() => self::fixAmounts($body)],
            ['GET', '#^/imports$#', fn() => self::imports()],
            ['DELETE', '#^/imports/([A-Za-z0-9_-]{1,40})$#', fn($m) => self::undoImport($m[1])],
            ['GET', '#^/rev$#', fn() => ['rev' => Db::meta('rev', '0')]],
            ['PUT', '#^/recipes/(\d+)$#', fn($m) => self::saveRecipe((int) $m[1], $body)],
            ['DELETE', '#^/recipes/(\d+)$#', fn($m) => ['deleted' => Db::run('DELETE FROM recipes WHERE id = ?', [$m[1]])]],
            ['POST', '#^/recipes/(\d+)/keep$#', fn($m) => self::keep((int) $m[1])],
            ['GET', '#^/recipes/(\d+)/check$#', fn($m) => self::check((int) $m[1], $query)],
            ['POST', '#^/recipes/(\d+)/cooked$#', fn($m) => self::cookRecipe(self::recipe((int) $m[1]), self::portions($body), Db::one('SELECT id FROM plan WHERE recipe_id = ? AND cooked_at IS NULL ORDER BY id', [$m[1]])['id'] ?? null)],
            ['GET', '#^/suggest$#', fn() => self::suggest($query)],

            ['GET', '#^/plan$#', fn() => self::plan()],
            ['POST', '#^/plan$#', fn() => self::setPlan($body)],
            ['POST', '#^/plan/generate$#', fn() => self::generatePlan($body)],
            ['POST', '#^/plan/clear$#', function () { Backup::before('plan-clear'); return ['cleared' => Db::run('DELETE FROM plan')]; }],
            ['DELETE', '#^/plan/(\d+)$#', fn($m) => ['deleted' => Db::run('DELETE FROM plan WHERE id = ?', [$m[1]])]],
            ['POST', '#^/plan/(\d+)/cooked$#', fn($m) => self::cooked((int) $m[1])],

            ['GET', '#^/shopping$#', fn() => self::shopping()],
            ['POST', '#^/shopping$#', fn() => self::addShopping($body)],
            ['DELETE', '#^/shopping/(\d+)$#', fn($m) => ['deleted' => Db::run('DELETE FROM shopping WHERE id = ?', [$m[1]])]],
            ['POST', '#^/shopping/bought$#', fn() => self::bought($body)],

            ['POST', '#^/ai/intake$#', fn() => ['items' => Ai::intake(is_array($body['images'] ?? null) ? array_slice($body['images'], 0, 4) : [], (string) ($body['text'] ?? ''), (string) ($body['mode'] ?? 'receipt'))]],
            ['POST', '#^/ai/recipes$#', fn() => self::aiRecipes($body)],
            ['GET', '#^/export$#', fn() => ['items' => self::items(), 'recipes' => self::recipes(), 'plan' => Db::all('SELECT * FROM plan ORDER BY id')]],
        ];
        foreach ($routes as [$m, $re, $fn]) {
            if ($m === $method && preg_match($re, $path, $hit)) return $fn($hit);
        }
        throw new HttpError(404, 'Not found.');
    }

    // ---------- settings ----------

    private static function settings(): array
    {
        return [
            'household' => Db::meta('household', Inv::lang() === 'sv' ? '2 vuxna och en bebis' : '2 adults and a baby'),
            'lang' => Inv::lang(),
            'portions' => (int) Db::meta('portions', '3'),
            'meals' => (int) Db::meta('meals', '5'),
            'ai' => Ai::configured(),
            'demo' => Demo::enabled(),
            'backup' => Backup::latest(),
        ];
    }

    private static function saveSettings(array $b): array
    {
        if (isset($b['household'])) Db::setMeta('household', mb_substr(trim((string) $b['household']), 0, 300));
        if (isset($b['portions'])) Db::setMeta('portions', (string) max(1, min(12, (int) $b['portions'])));
        if (isset($b['meals'])) Db::setMeta('meals', (string) max(1, min(7, (int) $b['meals'])));
        if (isset($b['lang']) && in_array($b['lang'], ['sv', 'en'], true) && $b['lang'] !== Inv::lang()) {
            Backup::before('language');
            Inv::setLang($b['lang']);
            Seed::localise($b['lang']);
            Inv::rekey();
        }
        return self::settings();
    }

    // ---------- stock ----------

    private static function items(): array
    {
        $rows = Db::all("SELECT id, name, location, qty, unit, expires FROM items ORDER BY expires IS NULL, expires, name");
        foreach ($rows as &$r) {
            $r['id'] = (int) $r['id'];
            $r['qty'] = $r['qty'] === null ? null : (float) $r['qty'];
        }
        return $rows;
    }

    private static function date($v): ?string
    {
        $v = is_string($v) ? trim($v) : '';
        return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) && strtotime($v) !== false ? $v : null;
    }

    private static function qty($v): ?float
    {
        return is_numeric($v) && (float) $v > 0 ? (float) $v : null;
    }

    private static function addItem(array $b): array
    {
        $id = Inv::addItem((string) ($b['name'] ?? ''), self::qty($b['qty'] ?? null), (string) ($b['unit'] ?? ''), (string) ($b['location'] ?? ''), self::date($b['expires'] ?? null));
        return ['id' => $id];
    }

    private static function bulkItems(array $b): array
    {
        $n = 0;
        Backup::before('stock-import');
        foreach (array_slice(is_array($b['items'] ?? null) ? $b['items'] : [], 0, 200) as $i) {
            if (trim((string) ($i['name'] ?? '')) === '') continue;
            Inv::addItem((string) $i['name'], self::qty($i['qty'] ?? null), (string) ($i['unit'] ?? ''), (string) ($i['location'] ?? ''), self::date($i['expires'] ?? null));
            $n++;
        }
        return ['added' => $n];
    }

    private static function updateItem(int $id, array $b): array
    {
        $cur = Db::one('SELECT * FROM items WHERE id = ?', [$id]);
        if (!$cur) throw new HttpError(404, 'Item not found.');
        $name = trim(mb_substr((string) ($b['name'] ?? $cur['name']), 0, 80));
        if (Inv::key($name) === '') throw new HttpError(400, 'Give the item a name.');
        $loc = in_array($b['location'] ?? '', Inv::LOCATIONS, true) ? $b['location'] : $cur['location'];
        $qty = array_key_exists('qty', $b) ? self::qty($b['qty']) : ($cur['qty'] === null ? null : (float) $cur['qty']);
        if ($loc === 'spice') $qty = null;
        $unit = array_key_exists('unit', $b) ? Inv::stockUnit((string) $b['unit']) : $cur['unit'];
        $exp = array_key_exists('expires', $b) ? self::date($b['expires']) : $cur['expires'];
        Db::run("UPDATE items SET name = ?, key = ?, location = ?, qty = ?, unit = ?, expires = ?, updated_at = datetime('now') WHERE id = ?", [$name, Inv::key($name), $loc, $qty, $unit, $exp, $id]);
        return ['ok' => true];
    }

    // ---------- recipes ----------

    private static function recipeRow(array $r): array
    {
        return [
            'id' => (int) $r['id'], 'title' => $r['title'], 'source' => $r['source'], 'portions' => (int) $r['portions'],
            'minutes' => $r['minutes'] === null ? null : (int) $r['minutes'],
            'ingredients' => self::liveRefs(json_decode($r['ingredients'], true) ?: []), 'steps' => json_decode($r['steps'], true) ?: [],
            'note' => $r['note'], 'saved' => (bool) $r['saved'],
        ];
    }

    /** A recipe used by another shows under its current name; if it was deleted the line is just an ingredient again. */
    private static function liveRefs(array $ings): array
    {
        foreach ($ings as &$i) {
            if (empty($i['ref'])) { unset($i['ref']); continue; }
            $t = Db::one('SELECT title FROM recipes WHERE id = ? AND saved = 1', [(int) $i['ref']]);
            if ($t) $i['name'] = $t['title']; else unset($i['ref']);
        }
        return $ings;
    }

    private static function recipe(int $id): array
    {
        $r = Db::one('SELECT * FROM recipes WHERE id = ?', [$id]);
        if (!$r) throw new HttpError(404, 'Recipe not found.');
        return self::recipeRow($r);
    }

    private static function recipes(): array
    {
        return array_map([self::class, 'recipeRow'], Db::all('SELECT * FROM recipes WHERE saved = 1 ORDER BY title'));
    }

    /** Just what a list needs: no ingredients or steps, which for hundreds of recipes is most of the bytes. */
    private static function recipesBrief(): array
    {
        $rows = Db::all('SELECT id, title, source, minutes FROM recipes WHERE saved = 1 ORDER BY title');
        foreach ($rows as &$r) {
            $r['id'] = (int) $r['id'];
            $r['minutes'] = $r['minutes'] === null ? null : (int) $r['minutes'];
        }
        return $rows;
    }

    /** "@Pulled pork" lines arrive with ref = a title: turn them into recipe ids, or say what is wrong. */
    private static function resolveRefs($list, ?int $self): array
    {
        $titles = [];
        foreach (Db::all('SELECT id, title FROM recipes WHERE saved = 1') as $r) $titles[mb_strtolower(trim($r['title']))] = (int) $r['id'];
        $out = [];
        foreach (is_array($list) ? $list : [] as $i) {
            if (is_array($i) && isset($i['ref'])) {
                $t = trim((string) $i['ref']);
                $rid = is_int($i['ref']) ? $i['ref'] : ($titles[mb_strtolower($t)] ?? 0);
                if (!$rid || !Db::one('SELECT id FROM recipes WHERE id = ? AND saved = 1', [$rid])) {
                    throw new HttpError(400, 'No saved recipe is called “' . mb_substr($t, 0, 60) . '”. Save that recipe first.');
                }
                if (self::reaches($rid, $self)) throw new HttpError(400, 'A recipe can’t use itself, directly or through another recipe.');
                $i['ref'] = $rid;
            }
            $out[] = $i;
        }
        return $out;
    }

    /** Does recipe $from (or anything it uses) use recipe $target? */
    private static function reaches(int $from, ?int $target, int $depth = 0): bool
    {
        if ($target === null || $depth > 6) return false;
        if ($from === $target) return true;
        $r = Db::one('SELECT ingredients FROM recipes WHERE id = ?', [$from]);
        foreach (json_decode($r['ingredients'] ?? '[]', true) ?: [] as $i) {
            if (!empty($i['ref']) && self::reaches((int) $i['ref'], $target, $depth + 1)) return true;
        }
        return false;
    }

    private static function saveRecipe(?int $id, array $b, ?string $batch = null): array
    {
        $b['ingredients'] = self::resolveRefs($b['ingredients'] ?? [], $id);
        $c = Ai::cleanRecipe($b);
        if (!$c) throw new HttpError(400, 'A recipe needs a title and at least one ingredient.');
        $args = [$c['title'], $c['portions'], $c['minutes'], json_encode($c['ingredients'], JSON_UNESCAPED_UNICODE), json_encode($c['steps'], JSON_UNESCAPED_UNICODE), $c['note']];
        if ($id === null) {
            return ['id' => Db::insert("INSERT INTO recipes (title, source, portions, minutes, ingredients, steps, note, batch) VALUES (?, 'own', ?, ?, ?, ?, ?, ?)", [...$args, $batch])];
        }
        if (!Db::run('UPDATE recipes SET title = ?, portions = ?, minutes = ?, ingredients = ?, steps = ?, note = ?, batch = NULL WHERE id = ?', [...$args, $id])) {
            if (!Db::one('SELECT id FROM recipes WHERE id = ?', [$id])) throw new HttpError(404, 'Recipe not found.');
        }
        return ['id' => $id];
    }

    /** Import many at once: one transaction, titles you already have are skipped, and a bad one doesn't stop the rest. */
    private static function bulkRecipes(array $b): array
    {
        $have = [];
        foreach (Db::all('SELECT title FROM recipes WHERE saved = 1') as $r) $have[mb_strtolower(trim($r['title']))] = true;
        $saved = $skipped = $failed = 0;
        $why = null;
        $batch = preg_match('/^[A-Za-z0-9_-]{1,40}$/', (string) ($b['batch'] ?? '')) ? (string) $b['batch'] : null;
        Backup::before('import');
        $pdo = Db::pdo();
        $pdo->beginTransaction();
        try {
            foreach (array_slice(is_array($b['recipes'] ?? null) ? $b['recipes'] : [], 0, 100) as $r) {
                if (!is_array($r)) { $failed++; continue; }
                $key = mb_strtolower(trim((string) ($r['title'] ?? '')));
                if ($key !== '' && isset($have[$key])) { $skipped++; continue; }
                try {
                    self::saveRecipe(null, $r, $batch);
                    $have[$key] = true;
                    $saved++;
                } catch (HttpError $e) {
                    $failed++;
                    $why ??= $e->getMessage();
                }
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        return ['saved' => $saved, 'skipped' => $skipped, 'failed' => $failed, 'why' => $why];
    }

    /**
     * Re-read amounts in saved recipes (the page finds the lines; this applies them). Each change names the line it replaces,
     * by position and old name, so a recipe edited in the meantime is left alone. Recipes stay in their import.
     */
    private static function fixAmounts(array $b): array
    {
        $recipes = $lines = 0;
        Backup::before('amounts');
        $pdo = Db::pdo();
        $pdo->beginTransaction();
        try {
            foreach (array_slice(is_array($b['fixes'] ?? null) ? $b['fixes'] : [], 0, 300) as $f) {
                $row = Db::one('SELECT ingredients FROM recipes WHERE id = ? AND saved = 1', [(int) ($f['id'] ?? 0)]);
                if (!$row) continue;
                $list = json_decode($row['ingredients'], true) ?: [];
                $n = 0;
                foreach (array_slice(is_array($f['changes'] ?? null) ? $f['changes'] : [], 0, 40) as $c) {
                    $i = (int) ($c['i'] ?? -1);
                    if (!isset($list[$i]) || !empty($list[$i]['ref']) || mb_strtolower((string) ($list[$i]['name'] ?? '')) !== mb_strtolower((string) ($c['was'] ?? ''))) continue;
                    $list[$i] = ['name' => (string) ($c['name'] ?? ''), 'qty' => $c['qty'] ?? null, 'unit' => (string) ($c['unit'] ?? ''), 'opt' => !empty($c['opt'])];
                    $n++;
                }
                if (!$n) continue;
                Db::run('UPDATE recipes SET ingredients = ? WHERE id = ?', [json_encode(Ai::cleanIngredients($list), JSON_UNESCAPED_UNICODE), (int) $f['id']]);
                $recipes++;
                $lines += $n;
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
        return ['recipes' => $recipes, 'lines' => $lines];
    }

    /** Recent imports, newest first, so one can be undone. Editing a recipe takes it out of its import. */
    private static function imports(): array
    {
        $rows = Db::all("SELECT batch, COUNT(*) AS n, MIN(created_at) AS at, MIN(id) AS first FROM recipes WHERE batch IS NOT NULL AND saved = 1 GROUP BY batch ORDER BY first DESC LIMIT 8");
        foreach ($rows as &$r) {
            $r['n'] = (int) $r['n'];
            $r['title'] = (string) (Db::one('SELECT title FROM recipes WHERE id = ?', [$r['first']])['title'] ?? '');
            unset($r['first']);
        }
        return $rows;
    }

    /** Removes the recipes of one import, except any that are in this week's plan. */
    private static function undoImport(string $batch): array
    {
        Backup::before('undo-import');
        $kept = (int) Db::one('SELECT COUNT(*) c FROM recipes WHERE batch = ? AND id IN (SELECT recipe_id FROM plan)', [$batch])['c'];
        $deleted = Db::run('DELETE FROM recipes WHERE batch = ? AND id NOT IN (SELECT recipe_id FROM plan)', [$batch]);
        if ($kept) Db::run('UPDATE recipes SET batch = NULL WHERE batch = ?', [$batch]);
        return ['deleted' => $deleted, 'kept' => $kept];
    }

    private static function keep(int $id): array
    {
        Db::run('UPDATE recipes SET saved = 1 WHERE id = ?', [$id]);
        return ['ok' => true];
    }

    private static function portions(array $q): float
    {
        return is_numeric($q['portions'] ?? null) ? max(1, (float) $q['portions']) : (float) Db::meta('portions', '3');
    }

    private static function check(int $id, array $q): array
    {
        $r = self::recipe($id);
        $p = self::portions($q);
        return ['recipe' => $r, 'portions' => $p] + Inv::evaluate($r, $p, Inv::stockMap());
    }

    private static function suggest(array $q): array
    {
        $p = self::portions($q);
        $stock = Inv::stockMap();
        $out = [];
        $all = self::recipes();
        // Unsaved suggestions from Claude that the page is still showing.
        foreach (array_filter(array_map('intval', explode(',', (string) ($q['include'] ?? '')))) as $id) {
            if (!in_array($id, array_column($all, 'id'), true) && Db::one('SELECT id FROM recipes WHERE id = ?', [$id])) $all[] = self::recipe($id);
        }
        $anchors = self::anchors($q['anchors'] ?? '');
        foreach ($all as $r) {
            if ($anchors && !Inv::usesAnchors($r['ingredients'], $anchors)) continue;
            $e = Inv::evaluate($r, $p, $stock);
            unset($e['ingredients']);
            // The cards only need the title and time, so the ingredients and steps of every recipe stay on the server.
            $out[] = ['recipe' => array_intersect_key($r, array_flip(['id', 'title', 'source', 'portions', 'minutes']))] + $e;
        }
        usort($out, fn($a, $b) => $b['score'] <=> $a['score'] ?: strcmp($a['recipe']['title'], $b['recipe']['title']));
        // Only the best matches are sent (the page shows the ready ones, a few nearly-ready and a handful that need a shop),
        // plus any Claude ideas the page is still showing.
        $total = count($out);
        $ideas = array_filter(array_map('intval', explode(',', (string) ($q['include'] ?? ''))));
        $top = array_slice($out, 0, self::SUGGEST_MAX);
        $have = array_column(array_column($top, 'recipe'), 'id');
        foreach (array_slice($out, self::SUGGEST_MAX) as $o) if (in_array($o['recipe']['id'], $ideas, true) && !in_array($o['recipe']['id'], $have, true)) $top[] = $o;
        return ['portions' => $p, 'results' => $top, 'total' => $total];
    }

    /** "ground beef, spinach" (or a list) into clean names. */
    private static function anchors($v): array
    {
        $list = is_array($v) ? $v : preg_split('/,|\n/', (string) $v);
        $out = [];
        foreach ($list as $x) {
            $x = trim(mb_substr((string) $x, 0, 60));
            if ($x !== '' && Inv::key($x) !== '') $out[] = $x;
        }
        return array_slice(array_values(array_unique($out)), 0, 5);
    }

    private static function aiRecipes(array $b): array
    {
        $count = max(1, min(7, (int) ($b['count'] ?? 3)));
        $p = self::portions($b);
        Db::run("DELETE FROM recipes WHERE saved = 0 AND created_at < datetime('now', '-2 days') AND id NOT IN (SELECT recipe_id FROM plan)");
        $titles = array_column(Db::all('SELECT title FROM recipes WHERE saved = 1 ORDER BY id DESC LIMIT 40'), 'title');
        $skip = array_slice(array_map(fn($t) => mb_substr((string) $t, 0, 80), is_array($b['exclude'] ?? null) ? $b['exclude'] : []), 0, 20);
        $found = Ai::recipes(mb_substr(trim((string) ($b['wish'] ?? '')), 0, 300), $count, (string) Db::meta('household', '2 adults and a baby'), (int) round($p), self::anchors($b['anchors'] ?? []), array_merge(!empty($b['plan']) ? [] : $titles, $skip));
        $stock = Inv::stockMap();
        $out = [];
        foreach ($found as $c) {
            $id = Db::insert("INSERT INTO recipes (title, source, portions, minutes, ingredients, steps, note, saved) VALUES (?, 'ai', ?, ?, ?, ?, ?, 0)", [$c['title'], $c['portions'], $c['minutes'], json_encode($c['ingredients'], JSON_UNESCAPED_UNICODE), json_encode($c['steps'], JSON_UNESCAPED_UNICODE), $c['note']]);
            $r = self::recipe($id);
            $e = Inv::evaluate($r, $p, $stock);
            unset($e['ingredients']);
            $out[] = ['recipe' => $r] + $e;
        }
        return ['portions' => $p, 'results' => $out];
    }

    // ---------- plan ----------

    private static function slots(): int
    {
        return (int) Db::meta('meals', '5');
    }

    /** Planned dinners that haven't been cooked yet take their share of the stock, in order. */
    private static function plan(): array
    {
        $stock = Inv::stockMap();
        $out = [];
        foreach (Db::all('SELECT * FROM plan ORDER BY id') as $r) {
            $rec = self::recipe((int) $r['recipe_id']);
            $e = Inv::evaluate($rec, (float) $r['portions'], $stock);
            $out[] = [
                'id' => (int) $r['id'], 'portions' => (int) $r['portions'], 'cooked' => $r['cooked_at'] !== null,
                'recipe' => ['id' => $rec['id'], 'title' => $rec['title'], 'minutes' => $rec['minutes']],
                'missing' => $r['cooked_at'] ? [] : $e['missing'],
            ];
            if (!$r['cooked_at']) foreach ($rec['ingredients'] as $ing) Inv::take($stock, $ing, (float) $r['portions'] / max(1, $rec['portions']));
        }
        return ['slots' => self::slots(), 'meals' => $out];
    }

    /** Add a dinner, or with replace_id swap one that's already planned. */
    private static function setPlan(array $b): array
    {
        $rid = (int) ($b['recipe_id'] ?? 0);
        if (!Db::one('SELECT id FROM recipes WHERE id = ?', [$rid])) throw new HttpError(400, 'Pick a recipe.');
        $p = is_numeric($b['portions'] ?? null) ? max(1, (int) $b['portions']) : (int) Db::meta('portions', '3');
        Db::run('UPDATE recipes SET saved = 1 WHERE id = ?', [$rid]);
        if (!empty($b['replace_id'])) {
            if (!Db::run('UPDATE plan SET recipe_id = ?, portions = ?, cooked_at = NULL WHERE id = ?', [$rid, $p, (int) $b['replace_id']])) throw new HttpError(404, 'That planned dinner is gone.');
            return ['ok' => true];
        }
        $n = (int) Db::one('SELECT COUNT(*) c FROM plan')['c'];
        if ($n >= self::slots()) throw new HttpError(409, 'The week is full (' . self::slots() . ' dinners). Replace one instead.');
        Db::run('INSERT INTO plan (recipe_id, portions) VALUES (?, ?)', [$rid, $p]);
        return ['ok' => true];
    }

    /** Fill the empty slots of the week, using up stock first. mode "ai" asks Claude for new dinners first. */
    private static function generatePlan(array $b): array
    {
        $p = (int) Db::meta('portions', '3');
        $free = self::slots() - (int) Db::one('SELECT COUNT(*) c FROM plan')['c'];
        if ($free <= 0) return ['planned' => 0, 'message' => 'The week is already full.'];

        $fresh = [];
        if (($b['mode'] ?? '') === 'ai') {
            $r = self::aiRecipes(['count' => $free, 'plan' => true, 'anchors' => $b['anchors'] ?? [], 'wish' => (string) ($b['wish'] ?? 'A varied week of dinners that uses up what expires first.')]);
            $fresh = array_column(array_column($r['results'], 'recipe'), 'id');
        }

        $stock = Inv::stockMap();
        $used = array_column(Db::all('SELECT recipe_id FROM plan'), 'recipe_id');
        foreach (Db::all('SELECT * FROM plan WHERE cooked_at IS NULL ORDER BY id') as $pl) {
            $rec = self::recipe((int) $pl['recipe_id']);
            foreach ($rec['ingredients'] as $ing) Inv::take($stock, $ing, (float) $pl['portions'] / max(1, $rec['portions']));
        }
        $pool = $fresh ? array_map([self::class, 'recipe'], $fresh) : self::recipes();
        $planned = 0;
        for ($i = 0; $i < $free; $i++) {
            $best = null;
            foreach ($pool as $r) {
                if (in_array($r['id'], $used, true)) continue;
                $e = Inv::evaluate($r, $p, $stock);
                if ($best === null || $e['score'] > $best[1]['score']) $best = [$r, $e];
            }
            if (!$best) break;
            [$r] = $best;
            Db::run('UPDATE recipes SET saved = 1 WHERE id = ?', [$r['id']]);
            Db::run('INSERT INTO plan (recipe_id, portions) VALUES (?, ?)', [$r['id'], $p]);
            foreach ($r['ingredients'] as $ing) Inv::take($stock, $ing, $p / max(1, $r['portions']));
            $used[] = $r['id'];
            $planned++;
        }
        return ['planned' => $planned, 'message' => $planned < $free ? 'Not enough different recipes to fill the week. Add recipes or plan with Claude.' : ''];
    }

    private static function cooked(int $id): array
    {
        $pl = Db::one('SELECT * FROM plan WHERE id = ?', [$id]);
        if (!$pl) throw new HttpError(404, 'Plan entry not found.');
        if ($pl['cooked_at']) return ['changes' => [], 'already' => true];
        return self::cookRecipe(self::recipe((int) $pl['recipe_id']), (float) $pl['portions'], $id);
    }

    /** Take what a dinner used out of the stock (once), and mark its plan entry cooked. */
    private static function cookRecipe(array $rec, float $portions, ?int $planId = null): array
    {
        $scale = $portions / max(1, $rec['portions']);
        $changes = [];
        Db::pdo()->beginTransaction();
        try {
            foreach (Inv::flatten($rec['ingredients'], Inv::stockMap()) as $ing) {
                if ($c = Inv::consume($ing, $scale)) $changes[] = $c;
            }
            if ($planId !== null) Db::run("UPDATE plan SET cooked_at = datetime('now') WHERE id = ?", [$planId]);
            Db::pdo()->commit();
        } catch (Throwable $e) {
            Db::pdo()->rollBack();
            throw $e;
        }
        return ['changes' => $changes, 'title' => $rec['title']];
    }

    // ---------- shopping ----------

    private static function shopping(): array
    {
        $stock = Inv::stockMap();
        $demand = [];
        $rows = Db::all('SELECT * FROM plan WHERE cooked_at IS NULL ORDER BY id');
        foreach ($rows as $pl) {
            $rec = self::recipe((int) $pl['recipe_id']);
            $scale = (float) $pl['portions'] / max(1, $rec['portions']);
            foreach (Inv::flatten($rec['ingredients'], $stock) as $ing) {
                $k = Inv::key((string) $ing['name']);
                if ($k === '' || $k === 'water' || !empty($ing['opt'])) continue;   // optional: never shopped for
                $d = &$demand[$k];
                $d ??= ['name' => $ing['name'], 'dims' => [], 'units' => [], 'for' => []];
                $d['for'][$rec['title']] = true;
                $u = Inv::unit((string) ($ing['unit'] ?? ''));
                if ($ing['qty'] !== null && isset(Inv::UNITS[$u])) {
                    [$dim, $mult] = Inv::UNITS[$u];
                    $d['dims'][$dim] = ($d['dims'][$dim] ?? 0) + (float) $ing['qty'] * $scale * $mult;
                    $d['units'][$dim] ??= $u;
                }
                unset($d);
            }
        }
        $list = [];
        foreach ($demand as $k => $d) {
            $have = $stock[$k] ?? null;
            $need = [];
            if (!$have) {
                foreach ($d['dims'] as $dim => $base) $need[] = Inv::show($base, $dim, $d['units'][$dim]);
                if (!$d['dims']) $need[] = [null, ''];
            } else {
                foreach ($d['dims'] as $dim => $base) {
                    if (!isset($have['dims'][$dim])) continue;
                    if ($have['dims'][$dim] + 1e-6 < $base) $need[] = Inv::show($base - $have['dims'][$dim], $dim, $d['units'][$dim]);
                }
            }
            foreach ($need as [$q, $u]) {
                if (in_array($u, ['tbsp', 'tsp'], true)) [$q, $u] = [null, '']; // spoonfuls: just 'buy it', not '1.5 tsp'
                $list[] = ['name' => $d['name'], 'qty' => $q, 'unit' => $u, 'for' => array_keys($d['for']), 'location' => Inv::guessLocation($d['name'])];
            }
        }
        usort($list, fn($a, $b) => strcmp($a['name'], $b['name']));
        $manual = array_map(fn($r) => ['id' => (int) $r['id'], 'name' => $r['name'], 'qty' => $r['qty'] === null ? null : (float) $r['qty'], 'unit' => $r['unit']], Db::all('SELECT * FROM shopping ORDER BY id'));
        return ['plan' => $list, 'manual' => $manual];
    }

    private static function addShopping(array $b): array
    {
        $name = trim(mb_substr((string) ($b['name'] ?? ''), 0, 80));
        if ($name === '') throw new HttpError(400, 'Give the item a name.');
        return ['id' => Db::insert('INSERT INTO shopping (name, qty, unit) VALUES (?, ?, ?)', [$name, self::qty($b['qty'] ?? null), Inv::stockUnit((string) ($b['unit'] ?? ''))])];
    }

    /** Ticked off in the shop: it becomes stock (and a manual line disappears). */
    private static function bought(array $b): array
    {
        // A line that is already gone was ticked off (or removed) on the other phone: stock is not added a second time.
        if (!empty($b['shopping_id']) && !Db::one('SELECT id FROM shopping WHERE id = ?', [(int) $b['shopping_id']])) return ['ok' => true, 'skipped' => true];
        Inv::addItem((string) ($b['name'] ?? ''), self::qty($b['qty'] ?? null), (string) ($b['unit'] ?? ''), (string) ($b['location'] ?? ''), self::date($b['expires'] ?? null));
        if (!empty($b['shopping_id'])) Db::run('DELETE FROM shopping WHERE id = ?', [(int) $b['shopping_id']]);
        return ['ok' => true];
    }
}
