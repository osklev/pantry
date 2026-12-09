<?php
declare(strict_types=1);

// Everything outside public/ is not reachable over the web.
define('APP_ROOT', dirname(__DIR__));

$configFile = getenv('PANTRY_CONFIG') ?: APP_ROOT . '/config.php';
$GLOBALS['config'] = is_file($configFile) ? require $configFile : [];
date_default_timezone_set('Europe/Zurich');

$dataDir = getenv('PANTRY_DATA_DIR') ?: APP_ROOT . '/data';
if (!is_dir($dataDir)) {
    @mkdir($dataDir, 0700, true);
}
// The public demo may sit in a folder PHP cannot write to; its copies are disposable, so fall back to the temp folder.
if (!empty($GLOBALS['config']['demo']) && !is_writable($dataDir)) {
    $dataDir = sys_get_temp_dir() . '/pantry-demo-data';
    @mkdir($dataDir, 0700, true);
}
define('DATA_DIR', $dataDir);

/** Server problems that need a fix in the hosting settings, worded so they can be acted on. */
function setup_problem(): ?string
{
    if (PHP_VERSION_ID < 80100) return 'PHP ' . PHP_VERSION . ' is too old: choose PHP 8.1 or newer for this subdomain.';
    if (!extension_loaded('pdo_sqlite')) return 'The PHP extension pdo_sqlite is not enabled for this subdomain.';
    if (!is_dir(DATA_DIR) || !is_writable(DATA_DIR)) return 'The data folder next to public/ is missing or not writable by PHP.';
    return null;
}

require __DIR__ . '/Db.php';
require __DIR__ . '/Demo.php';
require __DIR__ . '/Backup.php';
require __DIR__ . '/Inv.php';
require __DIR__ . '/Seed.php';
require __DIR__ . '/Ai.php';
require __DIR__ . '/Api.php';
