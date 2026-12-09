<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

// Say what is wrong instead of failing with an empty page: too old a PHP, or code that will not load.
if (PHP_VERSION_ID < 80100) {
    http_response_code(500);
    echo json_encode(['error' => 'Server setup: PHP ' . PHP_VERSION . ' is too old, PHP 8.1 or newer is needed.']);
    exit;
}
try {
    // In the repo, src/ sits next to public/. In the demo bundle, src/ sits next to api/.
    require (is_file(__DIR__ . '/../src/bootstrap.php') ? dirname(__DIR__) : dirname(__DIR__, 2)) . '/src/bootstrap.php';
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['error' => 'Server setup: ' . basename($e->getFile()) . ':' . $e->getLine() . ' ' . $e->getMessage()]);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];
$path = $_GET['r'] ?? (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/');
$path = preg_replace('#^.*?/api#', '', $path);

try {
    if ($problem = setup_problem()) {
        throw new HttpError(500, 'Server setup: ' . $problem);
    }
    // A custom header keeps simple cross-site form posts out.
    if ($method !== 'GET' && ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'pantry') {
        throw new HttpError(403, 'Missing request header.');
    }
    if (Demo::enabled()) Demo::attach($method);
    Backup::daily();
    $raw = file_get_contents('php://input') ?: '';
    $body = $raw !== '' ? json_decode($raw, true, 64, JSON_THROW_ON_ERROR) : [];
    $out = json_encode(Api::handle($method, $path, $_GET, is_array($body) ? $body : []), JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
    // A change counter, so a phone can tell when the other phone has changed something.
    if ($method !== 'GET' && $path !== '/demo/reset') Db::setMeta('rev', base_convert((string) (int) (microtime(true) * 1000), 10, 36) . bin2hex(random_bytes(2)));
    header('X-Pantry-Rev: ' . Db::meta('rev', '0'));
    echo $out;
} catch (HttpError $e) {
    http_response_code($e->status);
    echo json_encode(['error' => $e->getMessage()]);
} catch (JsonException $e) {
    http_response_code(400);
    echo json_encode(['error' => 'Bad request.']);
} catch (Throwable $e) {
    error_log('pantry: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['error' => 'Something went wrong on the server.']);
}
