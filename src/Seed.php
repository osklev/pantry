<?php
declare(strict_types=1);

/** A few starter recipes so the suggestions work on day one. Edit or delete them freely in the app. */
final class Seed
{
    private static function r(string $title, int $minutes, int $portions, array $ing, array $steps, string $note = ''): array
    {
        $i = [];
        foreach ($ing as [$qty, $unit, $name]) $i[] = ['name' => $name, 'qty' => $qty, 'unit' => $unit];
        return compact('title', 'minutes', 'portions') + ['ingredients' => $i, 'steps' => $steps, 'note' => $note];
    }

    public static function all(): array
    {
        return [
            self::r('Massaman curry', 50, 4, [
                [600, 'g', 'chicken thigh'], [3, 'tbsp', 'massaman paste'], [400, 'ml', 'coconut milk'], [400, 'g', 'potato'],
                [1, 'pcs', 'onion'], [50, 'g', 'peanuts'], [1, 'tbsp', 'fish sauce'], [1, 'tbsp', 'sugar'], [300, 'g', 'rice'],
            ], [
                'Fry the paste in a little of the thick coconut cream for a minute.', 'Add chicken, onion and potato, stir to coat.',
                'Pour in the rest of the coconut milk and simmer 25-30 minutes until the potato is soft.',
                'Season with fish sauce and sugar, add peanuts. Serve with rice.',
            ], 'Starter recipe: change the amounts to how you cook it.'),
            self::r('Boeuf bourguignon', 180, 4, [
                [800, 'g', 'beef chuck'], [150, 'g', 'bacon'], [500, 'ml', 'red wine'], [3, 'pcs', 'carrot'], [2, 'pcs', 'onion'],
                [250, 'g', 'mushroom'], [3, 'clove', 'garlic'], [1, 'tbsp', 'tomato paste'], [1, 'tsp', 'thyme'], [2, 'tbsp', 'butter'], [2, 'tbsp', 'flour'],
            ], [
                'Brown the bacon, then the floured beef in batches.', 'Soften onion, carrot and garlic; stir in tomato paste.',
                'Return the meat, add wine and thyme, cover and simmer in the oven at 160 C for about 2.5 hours.',
                'Fry the mushrooms in butter and stir them in near the end.',
            ], 'Starter recipe: change the amounts to how you cook it.'),
            self::r('Spaghetti aglio e olio', 20, 2, [
                [200, 'g', 'spaghetti'], [4, 'clove', 'garlic'], [4, 'tbsp', 'olive oil'], [1, 'tsp', 'chili flakes'], [1, 'bunch', 'parsley'], [1, 'tsp', 'salt'],
            ], ['Boil the spaghetti in well-salted water.', 'Warm sliced garlic and chili in the oil until just golden.', 'Toss pasta with the oil and a splash of pasta water, finish with parsley.']),
            self::r('Tomato pasta', 25, 2, [
                [200, 'g', 'pasta'], [400, 'g', 'canned tomato'], [1, 'pcs', 'onion'], [2, 'clove', 'garlic'], [2, 'tbsp', 'olive oil'], [1, 'tsp', 'oregano'], [50, 'g', 'parmesan'],
            ], ['Soften onion and garlic in oil.', 'Add tomatoes and oregano, simmer 15 minutes.', 'Toss with the cooked pasta and top with parmesan.'], 'Set a baby portion aside before adding salt.'),
            self::r('Veggie omelette', 15, 2, [
                [6, 'pcs', 'egg'], [1, 'pcs', 'bell pepper'], [100, 'g', 'spinach'], [50, 'g', 'cheese'], [1, 'tbsp', 'butter'],
            ], ['Soften the pepper in butter, wilt the spinach.', 'Pour in beaten eggs, add cheese, fold when just set.'], 'Cook the eggs fully for the baby.'),
            self::r('Egg fried rice', 20, 2, [
                [250, 'g', 'rice'], [3, 'pcs', 'egg'], [150, 'g', 'frozen peas'], [2, 'pcs', 'scallion'], [2, 'tbsp', 'soy sauce'], [1, 'tbsp', 'sesame oil'],
            ], ['Use cooked, cooled rice.', 'Scramble the eggs, push aside, fry rice and peas hot.', 'Season with soy sauce and sesame oil, top with scallion.']),
            self::r('Red lentil dal', 35, 4, [
                [250, 'g', 'red lentil'], [1, 'pcs', 'onion'], [3, 'clove', 'garlic'], [400, 'ml', 'coconut milk'], [2, 'tsp', 'curry powder'], [1, 'tsp', 'turmeric'], [200, 'g', 'rice'],
            ], ['Soften onion and garlic with the spices.', 'Add lentils, coconut milk and 400 ml water; simmer 20 minutes.', 'Serve over rice.'], 'Mild and soft; good for the baby before seasoning.'),
            self::r('Chicken and vegetable tray bake', 45, 3, [
                [600, 'g', 'chicken thigh'], [500, 'g', 'potato'], [2, 'pcs', 'carrot'], [1, 'pcs', 'zucchini'], [3, 'tbsp', 'olive oil'], [1, 'tsp', 'paprika'], [1, 'tsp', 'salt'],
            ], ['Heat the oven to 210 C.', 'Toss everything with oil and spices on a tray.', 'Roast 35-40 minutes until the chicken is cooked through.']),
            self::r('Shakshuka', 30, 2, [
                [4, 'pcs', 'egg'], [400, 'g', 'canned tomato'], [1, 'pcs', 'onion'], [1, 'pcs', 'bell pepper'], [2, 'clove', 'garlic'], [1, 'tsp', 'cumin'], [1, 'tsp', 'paprika'], [2, 'tbsp', 'olive oil'],
            ], ['Soften onion, pepper and garlic with the spices.', 'Add tomatoes, simmer 10 minutes.', 'Make wells, crack in the eggs, cover until set.'], 'Cook the eggs fully for the baby.'),
            self::r('Spaghetti bolognese', 45, 4, [
                [500, 'g', 'minced beef'], [300, 'g', 'spaghetti'], [400, 'g', 'canned tomato'], [1, 'pcs', 'onion'], [1, 'pcs', 'carrot'],
                [2, 'clove', 'garlic'], [2, 'tbsp', 'tomato paste'], [2, 'tbsp', 'olive oil'], [1, 'tsp', 'oregano'], [50, 'g', 'parmesan'],
            ], ['Soften onion, carrot and garlic in oil.', 'Brown the mince, stir in tomato paste.', 'Add tomatoes and oregano, simmer 25 minutes. Serve over spaghetti.'], 'Set a baby portion aside before adding salt.'),
            self::r('Chili con carne', 50, 4, [
                [500, 'g', 'minced beef'], [400, 'g', 'canned tomato'], [400, 'g', 'kidney beans'], [1, 'pcs', 'onion'], [1, 'pcs', 'bell pepper'],
                [2, 'clove', 'garlic'], [2, 'tsp', 'cumin'], [1, 'tsp', 'paprika'], [200, 'g', 'rice'],
            ], ['Brown the mince with onion, pepper and garlic.', 'Add spices, tomatoes and beans, simmer 30 minutes.', 'Serve with rice.'], 'Keep it mild for the baby: add chili only to the adults\' portions.'),
            self::r('Creamy mushroom pasta', 25, 2, [
                [200, 'g', 'pasta'], [300, 'g', 'mushroom'], [200, 'ml', 'cream'], [2, 'clove', 'garlic'], [1, 'tbsp', 'butter'], [50, 'g', 'parmesan'],
            ], ['Brown the mushrooms in butter with the garlic.', 'Add cream, reduce slightly.', 'Toss with pasta and parmesan.']),
        ];
    }

    public static function recipes(): void
    {
        foreach (self::all() as $r) {
            Db::run(
                "INSERT INTO recipes (title, source, portions, minutes, ingredients, steps, note) VALUES (?, 'starter', ?, ?, ?, ?, ?)",
                [$r['title'], $r['portions'], $r['minutes'], json_encode($r['ingredients'], JSON_UNESCAPED_UNICODE), json_encode($r['steps'], JSON_UNESCAPED_UNICODE), $r['note']]
            );
        }
    }
}
