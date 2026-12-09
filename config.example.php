<?php
// Copy to config.php for local development. On the server the deploy workflow writes config.php
// from the ANTHROPIC_API_KEY secret.
return [
    'anthropic_key' => '',
    'model' => 'claude-sonnet-5-5',
    'ai_calls_per_day' => 60,
];
