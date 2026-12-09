<?php
declare(strict_types=1);

/**
 * Safety copies of the database, without cron (the host has no long-running process).
 *  - daily: the first request of each day saves a snapshot and keeps the last 14.
 *  - before: just before a bulk change (import, undo import, clear plan, switch language) the same, at most one per kind of
 *    change every 10 minutes and the last 10 kept, so a chunked import makes one.
 * Snapshots use SQLite's VACUUM INTO on a separate connection, so they are consistent and never touch the migration.
 * A failed backup is logged and never stops the request. Not used by the public demo (its copies are disposable).
 * Restore: replace data/pantry.db with a snapshot from data/backups/ (README).
 */
final class Backup
{
    private const DAILY_KEEP = 14;
    private const BEFORE_KEEP = 10;
    private const BEFORE_GAP = 600;

    private static function dir(): string
    {
        return DATA_DIR . '/backups';
    }

    private static function on(): bool
    {
        return !Demo::enabled() && is_file(Demo::file());
    }

    public static function daily(): void
    {
        if (!self::on()) return;
        try {
            $file = self::dir() . '/daily-' . date('Y-m-d') . '.db';
            if (is_file($file)) return;
            self::snapshot($file);
            self::prune('daily-*.db', self::DAILY_KEEP);
        } catch (Throwable $e) {
            error_log('pantry backup: ' . $e->getMessage());
        }
    }

    public static function before(string $why): void
    {
        if (!self::on()) return;
        try {
            $why = preg_replace('/[^a-z0-9-]/', '', $why);
            foreach (glob(self::dir() . "/before-????????-??????-$why.db") ?: [] as $f) {
                if (time() - (int) @filemtime($f) < self::BEFORE_GAP) return;
            }
            self::snapshot(self::dir() . '/before-' . date('Ymd-His') . "-$why.db");
            self::prune('before-*.db', self::BEFORE_KEEP);
        } catch (Throwable $e) {
            error_log('pantry backup: ' . $e->getMessage());
        }
    }

    /** When the newest snapshot was made, as "2026-12-09 18:30", or null if there is none. */
    public static function latest(): ?string
    {
        if (Demo::enabled()) return null;
        $newest = 0;
        foreach (glob(self::dir() . '/*.db') ?: [] as $f) $newest = max($newest, (int) @filemtime($f));
        return $newest ? date('Y-m-d H:i', $newest) : null;
    }

    private static function snapshot(string $dest): void
    {
        $dir = dirname($dest);
        if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) throw new RuntimeException('cannot create ' . $dir);
        $pdo = new PDO('sqlite:' . Demo::file(), null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $pdo->exec('PRAGMA busy_timeout = 5000');
        $pdo->exec('VACUUM INTO ' . $pdo->quote($dest));
        @chmod($dest, 0600);
    }

    private static function prune(string $pattern, int $keep): void
    {
        $files = glob(self::dir() . '/' . $pattern) ?: [];
        rsort($files);
        foreach (array_slice($files, $keep) as $f) @unlink($f);
    }
}
