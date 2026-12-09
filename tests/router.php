<?php
// Router for PHP's built-in server, mirroring public/.htaccess: /api/* goes to api/index.php.
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (str_starts_with($path, '/api/')) {
    require __DIR__ . '/../public/api/index.php';
    return true;
}
return false;
