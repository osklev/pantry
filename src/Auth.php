<?php
declare(strict_types=1);

final class Auth
{
    private const MAX_FAILS = 5;
    private const LOCK_SECONDS = 900;

    public static function start(): void
    {
        $days = (int) ($GLOBALS['config']['session_days'] ?? 60);
        $dir = DATA_DIR . '/sessions';
        if (!is_dir($dir)) mkdir($dir, 0700, true);
        session_save_path($dir);
        ini_set('session.gc_maxlifetime', (string) ($days * 86400));
        ini_set('session.use_strict_mode', '1');
        session_name('pan');
        session_set_cookie_params([
            'lifetime' => $days * 86400,
            'path' => '/',
            'secure' => ($_SERVER['HTTPS'] ?? '') !== '' && ($_SERVER['HTTPS'] ?? '') !== 'off',
            'httponly' => true,
            'samesite' => 'Strict',
        ]);
        session_start();
    }

    public static function check(): bool
    {
        return !empty($_SESSION['user']);
    }

    public static function login(string $password): array
    {
        $hash = $GLOBALS['config']['password_hash'] ?? '';
        if ($hash === '') {
            return [false, 'No password is set up on the server yet.'];
        }
        $state = self::attempts();
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'cli';
        $mine = $state[$ip] ?? ['fails' => 0, 'until' => 0];
        if ($mine['until'] > time()) {
            return [false, 'Too many attempts. Try again in ' . ceil(($mine['until'] - time()) / 60) . ' minutes.'];
        }
        if (!password_verify($password, $hash)) {
            $mine['fails']++;
            if ($mine['fails'] >= self::MAX_FAILS) {
                $mine = ['fails' => 0, 'until' => time() + self::LOCK_SECONDS];
            }
            $state[$ip] = $mine;
            self::saveAttempts($state);
            usleep(400000);
            return [false, 'Wrong password.'];
        }
        unset($state[$ip]);
        self::saveAttempts($state);
        session_regenerate_id(true);
        $_SESSION['user'] = 'household';
        return [true, null];
    }

    public static function logout(): void
    {
        $_SESSION = [];
        session_destroy();
        setcookie('pan', '', ['expires' => 1, 'path' => '/', 'samesite' => 'Strict', 'httponly' => true]);
    }

    private static function attempts(): array
    {
        $f = DATA_DIR . '/login_attempts.json';
        return is_file($f) ? (json_decode((string) file_get_contents($f), true) ?: []) : [];
    }

    private static function saveAttempts(array $s): void
    {
        file_put_contents(DATA_DIR . '/login_attempts.json', json_encode($s), LOCK_EX);
    }
}
