<?php
declare(strict_types=1);

final class Db
{
    private static ?PDO $pdo = null;

    public static function pdo(): PDO
    {
        if (self::$pdo) {
            return self::$pdo;
        }
        $pdo = new PDO('sqlite:' . Demo::file(), null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $pdo->exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
        self::$pdo = $pdo;
        self::migrate($pdo);
        return $pdo;
    }

    /** Demo only: let go of the connection so the file can be deleted and recreated. */
    public static function close(): void
    {
        self::$pdo = null;
    }

    public static function all(string $sql, array $args = []): array
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($args);
        return $st->fetchAll();
    }

    public static function one(string $sql, array $args = []): ?array
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($args);
        $row = $st->fetch();
        return $row === false ? null : $row;
    }

    public static function run(string $sql, array $args = []): int
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($args);
        return $st->rowCount();
    }

    public static function insert(string $sql, array $args = []): int
    {
        self::run($sql, $args);
        return (int) self::pdo()->lastInsertId();
    }

    public static function meta(string $key, ?string $default = null): ?string
    {
        $r = self::one('SELECT value FROM meta WHERE key = ?', [$key]);
        return $r ? $r['value'] : $default;
    }

    public static function setMeta(string $key, string $value): void
    {
        self::run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [$key, $value]);
    }

    private static function migrate(PDO $pdo): void
    {
        $version = (int) $pdo->query('PRAGMA user_version')->fetchColumn();
        if ($version < 1) {
            $pdo->exec("
                CREATE TABLE items (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    key TEXT NOT NULL,
                    location TEXT NOT NULL CHECK (location IN ('fridge','freezer','pantry','spice')),
                    qty REAL,                       -- NULL = have it, amount not tracked (spices, staples)
                    unit TEXT NOT NULL DEFAULT '',
                    expires TEXT,
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
                CREATE INDEX items_key ON items(key);
                CREATE TABLE recipes (
                    id INTEGER PRIMARY KEY,
                    title TEXT NOT NULL,
                    source TEXT NOT NULL DEFAULT 'own',   -- starter | own | ai
                    portions INTEGER NOT NULL DEFAULT 2,
                    minutes INTEGER,
                    ingredients TEXT NOT NULL,            -- JSON [{name, qty, unit}]
                    steps TEXT NOT NULL DEFAULT '[]',     -- JSON [string]
                    note TEXT NOT NULL DEFAULT '',
                    saved INTEGER NOT NULL DEFAULT 1,     -- 0 = a suggestion not kept yet
                    created_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
                CREATE TABLE plan (          -- this week's dinners, in the order they were added; no fixed days
                    id INTEGER PRIMARY KEY,
                    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
                    portions INTEGER NOT NULL,
                    cooked_at TEXT
                );
                CREATE TABLE shopping (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    qty REAL,
                    unit TEXT NOT NULL DEFAULT ''
                );
                CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                PRAGMA user_version = 1;
            ");
            Seed::recipes(Inv::lang());
        }
        if ($version < 2) {
            // Swedish arrived: existing households start in Swedish, with untouched starter recipes converted and stock keys recomputed.
            if (Db::meta('lang') === null) {
                Inv::setLang('sv');
                Seed::localise('sv');
            }
            Inv::rekey();
            $pdo->exec('PRAGMA user_version = 2');
        }
        if ($version < 3) {
            // Recipes saved by one import share a batch id, so a whole import can be undone. The Köket import of 9 Dec 2026 gets one afterwards.
            $pdo->exec("ALTER TABLE recipes ADD COLUMN batch TEXT");
            $pdo->exec("UPDATE recipes SET batch = 'legacy-koket' WHERE source = 'own' AND note LIKE 'Source: https://www.koket.se/%'");
            $pdo->exec('PRAGMA user_version = 3');
        }
        if ($version < 4) {
            // Changes a phone made without a connection are sent later with an id; a repeated id is ignored, so nothing is applied twice.
            $pdo->exec("CREATE TABLE IF NOT EXISTS ops (id TEXT PRIMARY KEY, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)");
            $pdo->exec('PRAGMA user_version = 4');
        }
    }
}
