<?php
// Copy to config.php for local development. On the server the deploy workflow writes config.php
// from the PANTRY_PASSWORD and ANTHROPIC_API_KEY secrets (only the password's hash is stored).
// Make a hash with: php -r 'echo password_hash("your password", PASSWORD_DEFAULT), "\n";'
return [
    'password_hash' => '',
    'session_days' => 60,
    'anthropic_key' => '',
    'model' => 'claude-sonnet-5-5',
    'ai_calls_per_day' => 60,
];
