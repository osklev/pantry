<?php
declare(strict_types=1);

/**
 * Public demo mode (config 'demo' => true). Every visitor gets a private copy of a sample household, found by a cookie,
 * so nobody sees anyone else's edits. Copies are small SQLite files that are deleted after a day without use.
 * No Anthropic key is ever configured in demo mode, so nothing here can cost money.
 */
final class Demo
{
    private const TTL = 86400;            // a copy is deleted after a day without use
    private const MAX_COPIES = 400;       // all visitors together
    private const MAX_NEW_PER_HOUR = 15;  // new copies per visitor address
    private const MAX_BYTES = 1500000;    // one copy stops accepting changes beyond this (Reset starts over)
    private const COOKIE = 'pantry_demo';

    private static ?string $file = null;

    public static function enabled(): bool
    {
        return !empty($GLOBALS['config']['demo']);
    }

    public static function file(): string
    {
        return self::$file ?? DATA_DIR . '/pantry.db';
    }

    /** Pick (or create) this visitor's copy. Call once per API request, before any database use. */
    public static function attach(string $method): void
    {
        $dir = DATA_DIR . '/copies';
        if (!is_dir($dir)) @mkdir($dir, 0700, true);
        self::guardWeb();

        $id = $_COOKIE[self::COOKIE] ?? '';
        if (!preg_match('/^[a-f0-9]{32}$/', $id) || !is_file("$dir/$id.db")) {
            self::purge($dir);
            self::limit($dir);
            $id = bin2hex(random_bytes(16));
            self::$file = "$dir/$id.db";
            self::seed();
            $path = rtrim(dirname(dirname($_SERVER['SCRIPT_NAME'] ?? '/api/index.php')), '/\\') . '/';
            setcookie(self::COOKIE, $id, [
                'expires' => time() + 30 * 86400, 'path' => $path, 'secure' => !empty($_SERVER['HTTPS']),
                'httponly' => true, 'samesite' => 'Lax',
            ]);
            return;
        }
        self::$file = "$dir/$id.db";
        @touch(self::$file);
        if ($method !== 'GET' && (int) @filesize(self::$file) > self::MAX_BYTES) {
            throw new HttpError(413, 'This demo copy is full. Press “Reset demo” to start over.');
        }
    }

    /** Throw away this visitor's changes and start from the sample household again. */
    public static function reset(): array
    {
        Db::close();
        @unlink(self::file());
        self::seed();
        return ['reset' => true];
    }

    private static function guardWeb(): void
    {
        foreach ([DATA_DIR => "Require all denied\n"] as $d => $rules) {
            if (is_dir($d) && !is_file("$d/.htaccess")) @file_put_contents("$d/.htaccess", $rules);
        }
    }

    private static function purge(string $dir): void
    {
        foreach (glob("$dir/*.db") ?: [] as $f) {
            if (@filemtime($f) < time() - self::TTL) @unlink($f);
        }
        $rate = DATA_DIR . '/rate';
        foreach (glob("$rate/*") ?: [] as $f) {
            if (@filemtime($f) < time() - 7200) @unlink($f);
        }
    }

    private static function limit(string $dir): void
    {
        if (count(glob("$dir/*.db") ?: []) >= self::MAX_COPIES) {
            throw new HttpError(503, 'The demo is very busy right now. Please try again in a little while.');
        }
        $rate = DATA_DIR . '/rate';
        if (!is_dir($rate)) @mkdir($rate, 0700, true);
        $f = $rate . '/' . sha1(($_SERVER['REMOTE_ADDR'] ?? '') . date('YmdH')) . '.n';
        $n = (int) @file_get_contents($f) + 1;
        @file_put_contents($f, (string) $n, LOCK_EX);
        if ($n > self::MAX_NEW_PER_HOUR) {
            throw new HttpError(429, 'Too many new demo copies from this address. Please try again later.');
        }
    }

    /** A believable kitchen: some things about to expire, some gaps, three dinners planned. */
    private static function seed(): void
    {
        Db::pdo();                                              // creates the file and starter recipes
        Api::handle('PUT', '/settings', [], ['lang' => 'en', 'household' => '2 adults and a baby']);
        $d = fn(int $n) => date('Y-m-d', strtotime("+$n days"));
        $stock = [
            // fridge
            ['milk', 1, 'l', 'fridge', $d(4)], ['butter', 250, 'g', 'fridge', $d(30)], ['egg', 10, '', 'fridge', $d(14)],
            ['cheese', 200, 'g', 'fridge', $d(20)], ['parmesan', 100, 'g', 'fridge', $d(40)], ['natural yoghurt', 500, 'g', 'fridge', $d(5)],
            ['cream', 200, 'ml', 'fridge', $d(3)], ['spinach', 150, 'g', 'fridge', $d(2)], ['carrot', 600, 'g', 'fridge', $d(10)],
            ['bell pepper', 2, '', 'fridge', $d(7)], ['mushroom', 250, 'g', 'fridge', $d(3)], ['scallion', 1, 'bunch', 'fridge', $d(5)],
            ['lemon', 2, '', 'fridge', $d(14)], ['chicken thigh', 600, 'g', 'fridge', $d(2)], ['bacon', 150, 'g', 'fridge', $d(6)],
            // freezer
            ['minced beef', 500, 'g', 'freezer', null], ['frozen peas', 400, 'g', 'freezer', null], ['salmon fillet', 3, '', 'freezer', null],
            ['frozen berries', 300, 'g', 'freezer', null],
            // pantry
            ['spaghetti', 500, 'g', 'pantry', null], ['pasta', 500, 'g', 'pantry', null], ['rice', 1000, 'g', 'pantry', null],
            ['red lentil', 500, 'g', 'pantry', null], ['canned tomato', 1200, 'g', 'pantry', null], ['coconut milk', 800, 'ml', 'pantry', null],
            ['kidney beans', 400, 'g', 'pantry', null], ['potato', 1500, 'g', 'pantry', null], ['onion', 5, '', 'pantry', null],
            ['garlic', null, '', 'pantry', null], ['flour', 1000, 'g', 'pantry', null], ['sugar', 500, 'g', 'pantry', null],
            ['olive oil', 500, 'ml', 'pantry', null], ['soy sauce', 200, 'ml', 'pantry', null], ['sesame oil', 100, 'ml', 'pantry', null],
            ['fish sauce', 150, 'ml', 'pantry', null], ['massaman paste', null, '', 'pantry', null], ['peanut', 100, 'g', 'pantry', null],
            ['tomato paste', null, '', 'pantry', null], ['oats', 500, 'g', 'pantry', null],
            // spices
            ['salt', null, '', 'spice', null], ['black pepper', null, '', 'spice', null], ['cumin', null, '', 'spice', null],
            ['paprika', null, '', 'spice', null], ['chili flakes', null, '', 'spice', null], ['oregano', null, '', 'spice', null],
            ['thyme', null, '', 'spice', null], ['turmeric', null, '', 'spice', null], ['curry powder', null, '', 'spice', null],
            ['cinnamon', null, '', 'spice', null], ['bay leaf', null, '', 'spice', null],
        ];
        Api::handle('POST', '/items/bulk', [], ['items' => array_map(
            fn($s) => ['name' => $s[0], 'qty' => $s[1], 'unit' => $s[2], 'location' => $s[3], 'expires' => $s[4]], $stock)]);

        foreach (['Shakshuka', 'Chicken and vegetable tray bake', 'Spaghetti bolognese'] as $title) {
            $r = Db::one("SELECT id FROM recipes WHERE title = ? AND source = 'starter'", [$title]);
            if ($r) Api::handle('POST', '/plan', [], ['recipe_id' => (int) $r['id'], 'portions' => 3]);
        }
        Api::handle('POST', '/shopping', [], ['name' => 'bread']);
        Api::handle('POST', '/shopping', [], ['name' => 'bananas', 'qty' => 6]);
    }
}
