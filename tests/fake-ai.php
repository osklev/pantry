<?php
// Stands in for api.anthropic.com in tests: answers from the system prompt, and checks the request shape.
$req = json_decode(file_get_contents('php://input'), true);
header('Content-Type: application/json');
if (($_SERVER['HTTP_X_API_KEY'] ?? '') !== 'test-key' || empty($_SERVER['HTTP_ANTHROPIC_VERSION'])) {
    http_response_code(401);
    echo json_encode(['error' => 'bad key']);
    return;
}
$system = $req['system'] ?? '';
$content = $req['messages'][0]['content'] ?? [];
$text = '';
$images = 0;
foreach ($content as $b) {
    if ($b['type'] === 'text') $text .= $b['text'];
    if ($b['type'] === 'image') $images++;
}
if (str_contains($system, 'stock list')) {
    $out = ['items' => [
        ['name' => 'whole milk', 'qty' => 1, 'unit' => 'l', 'location' => 'fridge', 'shelf_life_days' => 7],
        ['name' => 'spaghetti', 'qty' => 500, 'unit' => 'g', 'location' => 'pantry', 'shelf_life_days' => null],
        ['name' => 'smoked paprika', 'qty' => null, 'unit' => '', 'location' => 'spice', 'shelf_life_days' => null],
        ['name' => 'eggs', 'qty' => 10, 'unit' => 'pcs', 'location' => 'fridge', 'shelf_life_days' => 21],
    ], 'seen_images' => $images];
} else {
    $n = 1;
    if (preg_match('/Recipes wanted: (\d+)/', $text, $m)) $n = (int) $m[1];
    $anchor = preg_match('/Cook with \(required in every recipe\): (.+)/', $text, $m) ? trim(explode(',', $m[1])[0]) : null;
    $recipes = [];
    for ($i = 1; $i <= $n; $i++) {
        $ing = [['name' => 'spaghetti', 'qty' => 200, 'unit' => 'g'], ['name' => "special thing $i", 'qty' => 1, 'unit' => 'pcs'], ['name' => 'salt', 'qty' => null, 'unit' => '']];
        // "unicorn" simulates a model that ignores the requested ingredient; everything else honours it.
        if ($anchor !== null && $anchor !== 'unicorn') array_unshift($ing, ['name' => $anchor, 'qty' => 400, 'unit' => 'g']);
        $recipes[] = ['title' => "AI dinner $i" . ($anchor ? " with $anchor" : ''), 'minutes' => 25, 'portions' => 2,
            'ingredients' => $ing,
            'steps' => ['Boil.', 'Eat.'], 'note' => 'Baby portion before salting.'];
    }
    $out = ['recipes' => $recipes];
}
echo json_encode(['content' => [['type' => 'text', 'text' => "Here you go:\n```json\n" . json_encode($out) . "\n```"]]]);
