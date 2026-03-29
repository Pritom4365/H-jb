<?php
/**
 * ============================================================
 *  TELEGRAM INCOME BOT — Single File PHP
 *  Compatible with PHP 7+ / Shared Hosting (HopWeb, InfinityFree)
 *  Data Storage: JSON file | Images: GD lib
 * ============================================================
 */

// ─────────────────────────────────────────────
//  CONFIGURATION  ← Edit before deploying
// ─────────────────────────────────────────────
define('BOT_TOKEN',      '8683201641:AAFDJ8utdCxIcCaZiPfKPe1m9uPS5Ui0R_A'); // @BotFather token
define('ADMIN_IDS',      [7209306799]);                    // Telegram user IDs
define('DATA_FILE',      __DIR__ . '/bot_data.json');      // JSON storage path
define('BOT_USERNAME',   'vsdeasybux_bot');                // without @
define('CURRENCY',       '$');                             // Currency symbol
define('MIN_WITHDRAW',   10);                              // Minimum withdrawal
define('WEBHOOK_SECRET', 'your_secret_string_here');       // Optional webhook secret

// ─────────────────────────────────────────────
//  BOOTSTRAP
// ─────────────────────────────────────────────
@set_time_limit(60);
@ini_set('display_errors', 0);
error_reporting(0);

// Default data structure
$DEFAULT_DATA = [
    'users' => [],
    'tasks' => [
        'task_001' => ['name' => 'Follow our Twitter',   'reward' => 2.00, 'image' => '', 'active' => true],
        'task_002' => ['name' => 'Join Telegram Group',  'reward' => 1.50, 'image' => '', 'active' => true],
        'task_003' => ['name' => 'Watch YouTube Video',  'reward' => 3.00, 'image' => '', 'active' => true],
        'task_004' => ['name' => 'Rate Our App',         'reward' => 2.50, 'image' => '', 'active' => true],
        'task_005' => ['name' => 'Share on Facebook',    'reward' => 1.00, 'image' => '', 'active' => true],
    ],
    'total_paid' => 0,
    'total_income' => 0,
];

// ─────────────────────────────────────────────
//  JSON DATA LAYER
// ─────────────────────────────────────────────
function loadData(): array {
    global $DEFAULT_DATA;
    if (!file_exists(DATA_FILE)) {
        file_put_contents(DATA_FILE, json_encode($DEFAULT_DATA, JSON_PRETTY_PRINT));
        return $DEFAULT_DATA;
    }
    $data = json_decode(file_get_contents(DATA_FILE), true);
    return is_array($data) ? $data : $DEFAULT_DATA;
}

function saveData(array $data): void {
    file_put_contents(DATA_FILE, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
}

function getUser(array &$data, $uid, string $name = '', string $username = ''): array {
    $uid = (string)$uid;
    if (!isset($data['users'][$uid])) {
        $data['users'][$uid] = [
            'id'               => $uid,
            'name'             => $name,
            'username'         => $username,
            'balance'          => 0.00,
            'tasks_completed'  => [],
            'referrals'        => [],
            'referred_by'      => null,
            'withdraw_requests'=> [],
            'joined'           => date('Y-m-d H:i:s'),
            'last_seen'        => date('Y-m-d H:i:s'),
        ];
        saveData($data);
    } else {
        $data['users'][$uid]['last_seen'] = date('Y-m-d H:i:s');
        if ($name)     $data['users'][$uid]['name']     = $name;
        if ($username) $data['users'][$uid]['username'] = $username;
    }
    return $data['users'][$uid];
}

function isAdmin($uid): bool {
    return in_array((int)$uid, ADMIN_IDS, true);
}

// ─────────────────────────────────────────────
//  TELEGRAM API HELPERS
// ─────────────────────────────────────────────
function tgRequest(string $method, array $params = []): array {
    $url = 'https://api.telegram.org/bot' . BOT_TOKEN . '/' . $method;
    $ch  = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => json_encode($params),
        CURLOPT_HTTPHEADER     => ['Content-Type: application/json'],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 15,
        CURLOPT_SSL_VERIFYPEER => false,
    ]);
    $res = curl_exec($ch);
    curl_close($ch);
    return json_decode($res, true) ?? [];
}

function sendMessage($chatId, string $text, array $extra = []): array {
    return tgRequest('sendMessage', array_merge([
        'chat_id'                  => $chatId,
        'text'                     => $text,
        'parse_mode'               => 'HTML',
        'disable_web_page_preview' => true,
    ], $extra));
}

function sendPhoto($chatId, $photo, string $caption = '', array $extra = []): array {
    return tgRequest('sendPhoto', array_merge([
        'chat_id'    => $chatId,
        'photo'      => $photo,
        'caption'    => $caption,
        'parse_mode' => 'HTML',
    ], $extra));
}

function sendDocument($chatId, $doc, string $caption = ''): array {
    return tgRequest('sendDocument', [
        'chat_id'    => $chatId,
        'document'   => $doc,
        'caption'    => $caption,
        'parse_mode' => 'HTML',
    ]);
}

function answerCallbackQuery(string $id, string $text = ''): void {
    tgRequest('answerCallbackQuery', ['callback_query_id' => $id, 'text' => $text]);
}

function inlineKeyboard(array $rows): array {
    return ['inline_keyboard' => $rows];
}

// ─────────────────────────────────────────────
//  GD IMAGE GENERATOR
// ─────────────────────────────────────────────

/**
 * Creates a GD image, outputs it to a temp file, and returns the path.
 * Falls back to null if GD is unavailable.
 */
function gdImage(int $w, int $h, callable $draw): ?string {
    if (!function_exists('imagecreatetruecolor')) return null;
    $im   = imagecreatetruecolor($w, $h);
    $draw($im, $w, $h);
    $path = tempnam(sys_get_temp_dir(), 'tgbot_') . '.png';
    imagepng($im, $path);
    imagedestroy($im);
    return $path;
}

function colorAlloc($im, int $r, int $g, int $b): int {
    return imagecolorallocate($im, $r, $g, $b);
}

// Centred text helper (uses built-in font 5)
function centeredText($im, int $font, string $text, int $y, int $color): void {
    $tw = imagefontwidth($font) * strlen($text);
    $x  = (imagesx($im) - $tw) / 2;
    imagestring($im, $font, (int)$x, $y, $text, $color);
}

// Rounded rectangle
function roundedRect($im, int $x1, int $y1, int $x2, int $y2, int $r, int $color): void {
    imagefilledrectangle($im, $x1 + $r, $y1, $x2 - $r, $y2, $color);
    imagefilledrectangle($im, $x1, $y1 + $r, $x2, $y2 - $r, $color);
    imagefilledellipse($im, $x1 + $r, $y1 + $r, $r * 2, $r * 2, $color);
    imagefilledellipse($im, $x2 - $r, $y1 + $r, $r * 2, $r * 2, $color);
    imagefilledellipse($im, $x1 + $r, $y2 - $r, $r * 2, $r * 2, $color);
    imagefilledellipse($im, $x2 - $r, $y2 - $r, $r * 2, $r * 2, $color);
}

/* ---- Specific image generators ---- */

function makeLogoImage(): ?string {
    return gdImage(512, 512, function($im, $w, $h) {
        $bg    = colorAlloc($im, 18,  18,  36);
        $green = colorAlloc($im, 0,  200, 120);
        $gold  = colorAlloc($im, 255, 200,  50);
        $white = colorAlloc($im, 255, 255, 255);
        $dark  = colorAlloc($im, 30,  30,  60);

        imagefilledrectangle($im, 0, 0, $w, $h, $bg);
        // Outer circle
        imagefilledellipse($im, 256, 256, 420, 420, $dark);
        imagefilledellipse($im, 256, 256, 400, 400, $green);
        // Inner coin
        imagefilledellipse($im, 256, 240, 180, 180, $gold);
        // Dollar sign
        imagestring($im, 5, 242, 225, '$', $dark);
        // Title
        centeredText($im, 5, 'INCOME BOT', 360, $white);
        centeredText($im, 3, 'Earn. Withdraw. Grow.', 390, $gold);
    });
}

function makeWalletImage(): ?string {
    return gdImage(256, 256, function($im, $w, $h) {
        $bg    = colorAlloc($im, 25,  25,  50);
        $blue  = colorAlloc($im, 80, 140, 255);
        $white = colorAlloc($im, 255, 255, 255);
        $gold  = colorAlloc($im, 255, 210,  60);

        imagefilledrectangle($im, 0, 0, $w, $h, $bg);
        roundedRect($im, 40, 70, 215, 185, 15, $blue);
        imagefilledrectangle($im, 140, 55, 215, 100, $blue);
        imagefilledellipse($im, 190, 128, 35, 35, $gold);
        centeredText($im, 4, 'MY WALLET', 200, $white);
    });
}

function makeCongratsImage(string $taskName, float $reward): ?string {
    return gdImage(512, 256, function($im, $w, $h) use ($taskName, $reward) {
        $bg    = colorAlloc($im, 20,  80,  40);
        $green = colorAlloc($im, 50, 200, 100);
        $gold  = colorAlloc($im, 255, 215,  0);
        $white = colorAlloc($im, 255, 255, 255);
        $dark  = colorAlloc($im, 10,  40,  20);

        imagefilledrectangle($im, 0, 0, $w, $h, $bg);
        roundedRect($im, 10, 10, $w - 10, $h - 10, 18, $dark);
        // Stars decoration
        foreach ([60, 120, 256, 390, 450] as $sx) {
            imagefilledellipse($im, $sx, 30, 8, 8, $gold);
        }
        centeredText($im, 5, '*** TASK COMPLETE! ***', 55, $gold);
        centeredText($im, 4, substr($taskName, 0, 38), 100, $white);
        centeredText($im, 5, '+ ' . CURRENCY . number_format($reward, 2) . ' Added!', 145, $green);
        centeredText($im, 3, 'Keep earning - use /tasks', 195, $white);
    });
}

function makeReferralImage(string $name): ?string {
    return gdImage(512, 256, function($im, $w, $h) use ($name) {
        $bg    = colorAlloc($im, 20,  30,  80);
        $blue  = colorAlloc($im, 80, 130, 255);
        $gold  = colorAlloc($im, 255, 210,  50);
        $white = colorAlloc($im, 255, 255, 255);

        imagefilledrectangle($im, 0, 0, $w, $h, $bg);
        roundedRect($im, 10, 10, $w - 10, $h - 10, 18, $blue);
        centeredText($im, 5, 'REFERRAL BADGE', 50, $gold);
        centeredText($im, 4, 'Share & Earn!', 95, $white);
        centeredText($im, 3, 'Your link earns bonus rewards', 135, $white);
        centeredText($im, 4, substr($name, 0, 30), 180, $gold);
    });
}

function makeWithdrawImage(): ?string {
    return gdImage(400, 200, function($im, $w, $h) {
        $bg    = colorAlloc($im, 15,  30,  60);
        $teal  = colorAlloc($im, 0,  180, 160);
        $white = colorAlloc($im, 255, 255, 255);
        $gold  = colorAlloc($im, 255, 200,  50);

        imagefilledrectangle($im, 0, 0, $w, $h, $bg);
        roundedRect($im, 10, 10, $w - 10, $h - 10, 15, $teal);
        centeredText($im, 5, 'WITHDRAW REQUEST', 40, $gold);
        centeredText($im, 4, 'Processing your payment...', 90, $white);
        centeredText($im, 3, 'You will be notified shortly', 130, $white);
        centeredText($im, 3, CURRENCY . ' Powered by IncomeBot', 163, $white);
    });
}

function makeApproveImage(float $amount): ?string {
    return gdImage(400, 200, function($im, $w, $h) use ($amount) {
        $bg    = colorAlloc($im, 10,  60,  30);
        $green = colorAlloc($im, 30, 200, 100);
        $white = colorAlloc($im, 255, 255, 255);
        $gold  = colorAlloc($im, 255, 215,   0);

        imagefilledrectangle($im, 0, 0, $w, $h, $bg);
        roundedRect($im, 10, 10, $w - 10, $h - 10, 15, $green);
        centeredText($im, 5, '✓ PAYMENT APPROVED', 40, $gold);
        centeredText($im, 5, CURRENCY . number_format($amount, 2) . ' Sent!', 95, $white);
        centeredText($im, 3, 'Thank you for using IncomeBot', 150, $white);
    });
}

function makeRejectImage(): ?string {
    return gdImage(400, 200, function($im, $w, $h) {
        $bg    = colorAlloc($im, 60,  10,  10);
        $red   = colorAlloc($im, 200,  50,  50);
        $white = colorAlloc($im, 255, 255, 255);
        $gold  = colorAlloc($im, 255, 215,   0);

        imagefilledrectangle($im, 0, 0, $w, $h, $bg);
        roundedRect($im, 10, 10, $w - 10, $h - 10, 15, $red);
        centeredText($im, 5, '✗ REQUEST REJECTED', 40, $gold);
        centeredText($im, 4, 'Contact support for help', 95, $white);
        centeredText($im, 3, 'You may submit a new request', 140, $white);
    });
}

function makeStatsImage(int $users, float $paid, int $tasks): ?string {
    return gdImage(512, 300, function($im, $w, $h) use ($users, $paid, $tasks) {
        $bg    = colorAlloc($im, 15,  20,  50);
        $panel = colorAlloc($im, 30,  40,  80);
        $blue  = colorAlloc($im, 80, 140, 255);
        $green = colorAlloc($im, 50, 200, 100);
        $gold  = colorAlloc($im, 255, 210,  50);
        $white = colorAlloc($im, 255, 255, 255);

        imagefilledrectangle($im, 0, 0, $w, $h, $bg);
        centeredText($im, 5, '📊 BOT STATISTICS', 20, $gold);

        // Three stat boxes
        $boxes = [
            [20,  60, 160, 160, $blue,  'USERS',     (string)$users],
            [176, 60, 336, 160, $green, 'PAID OUT',  CURRENCY . number_format($paid, 2)],
            [352, 60, 492, 160, $blue,  'TASKS',     (string)$tasks],
        ];
        foreach ($boxes as [$x1,$y1,$x2,$y2,$col,$label,$val]) {
            roundedRect($im, $x1, $y1, $x2, $y2, 10, $col);
            $lw = imagefontwidth(3) * strlen($label);
            imagestring($im, 3, (int)(($x1+$x2)/2 - $lw/2), $y1 + 15, $label, $bg);
            $vw = imagefontwidth(4) * strlen($val);
            imagestring($im, 4, (int)(($x1+$x2)/2 - $vw/2), $y1 + 50, $val, $white);
        }
        centeredText($im, 3, 'Generated: ' . date('Y-m-d H:i'), 230, $white);
    });
}

function makeHelpImage(): ?string {
    return gdImage(512, 200, function($im, $w, $h) {
        $bg    = colorAlloc($im, 20,  20,  50);
        $blue  = colorAlloc($im, 60, 100, 220);
        $white = colorAlloc($im, 255, 255, 255);
        $gold  = colorAlloc($im, 255, 210,  50);

        imagefilledrectangle($im, 0, 0, $w, $h, $bg);
        roundedRect($im, 10, 10, $w - 10, $h - 10, 15, $blue);
        centeredText($im, 5, 'INCOME BOT HELP', 35, $gold);
        centeredText($im, 3, 'Use commands below to interact', 80, $white);
        centeredText($im, 3, 'with the bot and earn rewards!', 105, $white);
        centeredText($im, 3, 'Support: @' . BOT_USERNAME, 150, $gold);
    });
}

/** Send a GD-generated image; falls back to text if GD unavailable */
function sendGeneratedImage($chatId, callable $makeImg, string $caption): void {
    $path = $makeImg();
    if ($path && file_exists($path)) {
        $ch = curl_init('https://api.telegram.org/bot' . BOT_TOKEN . '/sendPhoto');
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => [
                'chat_id'    => $chatId,
                'photo'      => new CURLFile($path, 'image/png', 'image.png'),
                'caption'    => $caption,
                'parse_mode' => 'HTML',
            ],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_SSL_VERIFYPEER => false,
        ]);
        curl_exec($ch);
        curl_close($ch);
        @unlink($path);
    } else {
        sendMessage($chatId, $caption);
    }
}

// ─────────────────────────────────────────────
//  KEYBOARD BUILDERS
// ─────────────────────────────────────────────
function mainMenuKeyboard(): array {
    return inlineKeyboard([
        [['text' => '💰 Balance',  'callback_data' => 'cmd_balance'],
         ['text' => '📋 Tasks',    'callback_data' => 'cmd_tasks']],
        [['text' => '💸 Withdraw', 'callback_data' => 'cmd_withdraw'],
         ['text' => '📜 History',  'callback_data' => 'cmd_history']],
        [['text' => '🔗 Referral', 'callback_data' => 'cmd_referral'],
         ['text' => '❓ Help',     'callback_data' => 'cmd_help']],
    ]);
}

// ─────────────────────────────────────────────
//  COMMAND HANDLERS
// ─────────────────────────────────────────────

function handleStart($chatId, $uid, string $fname, string $username, array $args, array &$data): void {
    // Referral handling
    $refBy = null;
    if (!empty($args[0]) && strpos($args[0], 'ref_') === 0) {
        $refBy = substr($args[0], 4);
        if ($refBy !== (string)$uid && isset($data['users'][$refBy])
            && !isset($data['users'][(string)$uid])) {
            $data['users'][$refBy]['referrals'][] = (string)$uid;
            $data['users'][$refBy]['balance']     = round(($data['users'][$refBy]['balance'] ?? 0) + 1.00, 2);
            saveData($data);
            sendMessage($refBy, "🎉 <b>New Referral!</b>\n<b>{$fname}</b> joined via your link.\n+{CURRENCY}1.00 bonus added to your balance!");
        }
    }

    $user = getUser($data, $uid, $fname, $username);
    if ($refBy && $user['referred_by'] === null) {
        $data['users'][(string)$uid]['referred_by'] = $refBy;
        saveData($data);
    }

    $msg = "🚀 <b>Welcome to Income Bot, {$fname}!</b>\n\n"
         . "💡 Earn real money by completing simple micro-tasks.\n\n"
         . "🎯 <b>Quick Start:</b>\n"
         . "• /tasks — Browse available tasks\n"
         . "• /earn [task_id] — Complete a task\n"
         . "• /balance — Check your earnings\n"
         . "• /withdraw — Cash out your balance\n"
         . "• /referral — Invite friends & earn\n\n"
         . "✅ Your account is ready. Start earning now!";

    sendGeneratedImage($chatId, 'makeLogoImage', $msg);
    sendMessage($chatId, '📌 <b>Quick Menu:</b>', ['reply_markup' => mainMenuKeyboard()]);
}

function handleBalance($chatId, $uid, array &$data): void {
    $user    = $data['users'][(string)$uid] ?? getUser($data, $uid);
    $balance = number_format($user['balance'], 2);
    $done    = count($user['tasks_completed']);
    $refs    = count($user['referrals']);

    $msg = "💰 <b>Your Balance</b>\n\n"
         . "┌─────────────────────┐\n"
         . "│  Balance: <b>" . CURRENCY . "{$balance}</b>\n"
         . "│  Tasks Done: <b>{$done}</b>\n"
         . "│  Referrals: <b>{$refs}</b>\n"
         . "└─────────────────────┘\n\n"
         . "Minimum withdrawal: <b>" . CURRENCY . MIN_WITHDRAW . "</b>\n"
         . "Use /withdraw to cash out!";

    sendGeneratedImage($chatId, 'makeWalletImage', $msg);
}

function handleTasks($chatId, $uid, array &$data): void {
    $tasks    = $data['tasks'] ?? [];
    $completed = $data['users'][(string)$uid]['tasks_completed'] ?? [];

    if (empty($tasks)) {
        sendMessage($chatId, '📋 No tasks available right now. Check back soon!');
        return;
    }

    $msg = "📋 <b>Available Tasks</b>\n\n";
    $buttons = [];
    foreach ($tasks as $tid => $task) {
        if (empty($task['active'])) continue;
        $done = in_array($tid, $completed);
        $status = $done ? '✅' : '🔵';
        $msg .= "{$status} <b>{$task['name']}</b>\n"
              . "   💵 Reward: <b>" . CURRENCY . number_format($task['reward'], 2) . "</b>"
              . " | ID: <code>{$tid}</code>"
              . ($done ? ' <i>(Completed)</i>' : '') . "\n\n";
        if (!$done) {
            $buttons[] = [['text' => "✅ {$task['name']}", 'callback_data' => "earn_{$tid}"]];
        }
    }
    $msg .= "Use <code>/earn [task_id]</code> to complete a task!";

    $keyboard = !empty($buttons) ? inlineKeyboard($buttons) : null;
    $extra    = $keyboard ? ['reply_markup' => $keyboard] : [];
    sendMessage($chatId, $msg, $extra);
}

function handleEarn($chatId, $uid, string $taskId, array &$data): void {
    $uid  = (string)$uid;
    $task = $data['tasks'][$taskId] ?? null;

    if (!$task) {
        sendMessage($chatId, "❌ <b>Invalid Task ID:</b> <code>{$taskId}</code>\nUse /tasks to see available tasks.");
        return;
    }
    if (empty($task['active'])) {
        sendMessage($chatId, "⚠️ This task is currently inactive.");
        return;
    }
    if (in_array($taskId, $data['users'][$uid]['tasks_completed'] ?? [])) {
        sendMessage($chatId, "⚠️ You already completed this task!\n\nUse /tasks to find more tasks.");
        return;
    }

    $reward = (float)$task['reward'];
    $data['users'][$uid]['tasks_completed'][] = $taskId;
    $data['users'][$uid]['balance']           = round(($data['users'][$uid]['balance'] ?? 0) + $reward, 2);
    $data['total_income'] = round(($data['total_income'] ?? 0) + $reward, 2);
    saveData($data);

    $newBal  = number_format($data['users'][$uid]['balance'], 2);
    $caption = "🎉 <b>Task Completed!</b>\n\n"
             . "✅ Task: <b>{$task['name']}</b>\n"
             . "💵 Reward: <b>+" . CURRENCY . number_format($reward, 2) . "</b>\n"
             . "💰 New Balance: <b>" . CURRENCY . "{$newBal}</b>\n\n"
             . "Keep going! Use /tasks for more.";

    $taskName = $task['name'];
    sendGeneratedImage($chatId, fn() => makeCongratsImage($taskName, $reward), $caption);
}

function handleWithdraw($chatId, $uid, string $amount = '', string $method = '', string $address = '', array &$data = []): void {
    $uid  = (string)$uid;
    $user = $data['users'][$uid] ?? [];
    $bal  = (float)($user['balance'] ?? 0);

    // Show form if no amount given
    if ($amount === '') {
        $msg = "💸 <b>Withdraw Funds</b>\n\n"
             . "Your Balance: <b>" . CURRENCY . number_format($bal, 2) . "</b>\n"
             . "Minimum: <b>" . CURRENCY . MIN_WITHDRAW . "</b>\n\n"
             . "<b>How to withdraw:</b>\n"
             . "Send: <code>/withdraw [amount] [method] [address]</code>\n\n"
             . "Example:\n"
             . "<code>/withdraw 15 PayPal you@email.com</code>\n"
             . "<code>/withdraw 20 BankTransfer ACC123</code>\n"
             . "<code>/withdraw 10 USDT TRX_address_here</code>";
        sendGeneratedImage($chatId, 'makeWithdrawImage', $msg);
        return;
    }

    $amt = (float)$amount;
    if ($amt < MIN_WITHDRAW) {
        sendMessage($chatId, "❌ Minimum withdrawal is <b>" . CURRENCY . MIN_WITHDRAW . "</b>.\nYour request: " . CURRENCY . number_format($amt, 2));
        return;
    }
    if ($amt > $bal) {
        sendMessage($chatId, "❌ Insufficient balance.\nBalance: <b>" . CURRENCY . number_format($bal, 2) . "</b>\nRequested: <b>" . CURRENCY . number_format($amt, 2) . "</b>");
        return;
    }
    if (empty($method) || empty($address)) {
        sendMessage($chatId, "❌ Please provide payment method and address.\nExample: <code>/withdraw 15 PayPal you@email.com</code>");
        return;
    }

    // Check pending request
    foreach ($user['withdraw_requests'] ?? [] as $req) {
        if (($req['status'] ?? '') === 'pending') {
            sendMessage($chatId, "⚠️ You already have a <b>pending</b> withdrawal request.\nWait for it to be processed before submitting a new one.");
            return;
        }
    }

    $reqId = 'WD_' . strtoupper(substr(md5(uniqid()), 0, 8));
    $data['users'][$uid]['balance']              = round($bal - $amt, 2);
    $data['users'][$uid]['withdraw_requests'][]  = [
        'id'        => $reqId,
        'amount'    => $amt,
        'method'    => $method,
        'address'   => $address,
        'status'    => 'pending',
        'requested' => date('Y-m-d H:i:s'),
        'processed' => null,
    ];
    saveData($data);

    $msg = "✅ <b>Withdrawal Request Submitted!</b>\n\n"
         . "🆔 Request ID: <code>{$reqId}</code>\n"
         . "💵 Amount: <b>" . CURRENCY . number_format($amt, 2) . "</b>\n"
         . "🏦 Method: <b>{$method}</b>\n"
         . "📬 Address: <code>{$address}</code>\n"
         . "⏳ Status: <b>Pending</b>\n\n"
         . "An admin will process your request soon. You'll be notified!";
    sendGeneratedImage($chatId, 'makeWithdrawImage', $msg);

    // Notify admins
    foreach (ADMIN_IDS as $adminId) {
        sendMessage($adminId,
            "📩 <b>New Withdrawal Request</b>\n\n"
            . "User: <b>{$user['name']}</b> (<code>{$uid}</code>)\n"
            . "Amount: <b>" . CURRENCY . number_format($amt, 2) . "</b>\n"
            . "Method: <b>{$method}</b>\n"
            . "Address: <code>{$address}</code>\n"
            . "Request ID: <code>{$reqId}</code>\n\n"
            . "Use /withdrawals to manage.",
            ['reply_markup' => inlineKeyboard([[
                ['text' => '✅ Approve', 'callback_data' => "approve_{$uid}_{$reqId}"],
                ['text' => '❌ Reject',  'callback_data' => "reject_{$uid}_{$reqId}"],
            ]])]
        );
    }
}

function handleHistory($chatId, $uid, array &$data): void {
    $user = $data['users'][(string)$uid] ?? [];
    $reqs = $user['withdraw_requests'] ?? [];
    $done = $user['tasks_completed']   ?? [];

    $msg = "📜 <b>Transaction History</b>\n\n";

    // Task earnings
    $msg .= "🔵 <b>Task Earnings:</b>\n";
    if (empty($done)) {
        $msg .= "  No tasks completed yet.\n";
    } else {
        foreach ($done as $tid) {
            $t    = $data['tasks'][$tid] ?? ['name' => $tid, 'reward' => 0];
            $msg .= "  ✅ {$t['name']} — <b>+" . CURRENCY . number_format($t['reward'], 2) . "</b>\n";
        }
    }

    $msg .= "\n💸 <b>Withdrawals:</b>\n";
    if (empty($reqs)) {
        $msg .= "  No withdrawal requests yet.\n";
    } else {
        foreach (array_reverse($reqs) as $req) {
            $icon = match ($req['status']) {
                'approved' => '✅', 'rejected' => '❌', default => '⏳'
            };
            $msg .= "  {$icon} " . CURRENCY . number_format($req['amount'], 2)
                  . " via {$req['method']} — <b>{$req['status']}</b> [{$req['requested']}]\n";
        }
    }

    $msg .= "\n💰 <b>Current Balance: " . CURRENCY . number_format($user['balance'] ?? 0, 2) . "</b>";
    sendMessage($chatId, $msg);
}

function handleReferral($chatId, $uid, string $fname, array &$data): void {
    $user = $data['users'][(string)$uid] ?? getUser($data, $uid, $fname);
    $link = "https://t.me/" . BOT_USERNAME . "?start=ref_{$uid}";
    $refs = count($user['referrals']);

    $msg = "🔗 <b>Your Referral Program</b>\n\n"
         . "Invite friends and earn <b>" . CURRENCY . "1.00</b> per referral!\n\n"
         . "📎 <b>Your Link:</b>\n<code>{$link}</code>\n\n"
         . "👥 Total Referrals: <b>{$refs}</b>\n"
         . "💰 Referral Earnings: <b>" . CURRENCY . number_format($refs * 1.00, 2) . "</b>\n\n"
         . "Share your link on social media to maximize earnings!";

    sendGeneratedImage($chatId, fn() => makeReferralImage($fname), $msg);
}

function handleHelp($chatId, array &$data): void {
    $msg = "❓ <b>Income Bot — Help Guide</b>\n\n"
         . "<b>👤 User Commands:</b>\n"
         . "/start — Welcome screen\n"
         . "/balance — View your balance\n"
         . "/tasks — Browse available tasks\n"
         . "/earn [task_id] — Complete a task\n"
         . "/withdraw — Request payment\n"
         . "/history — Transaction history\n"
         . "/referral — Get your invite link\n"
         . "/help — Show this guide\n\n"
         . "<b>💡 Tips:</b>\n"
         . "• Complete all tasks to maximize earnings\n"
         . "• Share your referral link for bonus income\n"
         . "• Minimum withdrawal: <b>" . CURRENCY . MIN_WITHDRAW . "</b>\n\n"
         . "📬 Support: @" . BOT_USERNAME;

    sendGeneratedImage($chatId, 'makeHelpImage', $msg);
}

// ─────────────────────────────────────────────
//  ADMIN HANDLERS
// ─────────────────────────────────────────────

function handleUsers($chatId, array &$data): void {
    $users = $data['users'] ?? [];
    if (empty($users)) {
        sendMessage($chatId, '👥 No registered users yet.');
        return;
    }

    $msg   = "👥 <b>Registered Users (" . count($users) . ")</b>\n\n";
    $count = 0;
    foreach ($users as $uid => $u) {
        if (++$count > 20) { $msg .= "... and more. Total: " . count($users); break; }
        $un  = $u['username'] ? "@{$u['username']}" : 'N/A';
        $bal = number_format($u['balance'], 2);
        $tsk = count($u['tasks_completed']);
        $msg .= "👤 <b>{$u['name']}</b> ({$un})\n"
              . "   ID: <code>{$uid}</code> | Bal: " . CURRENCY . "{$bal} | Tasks: {$tsk}\n\n";
    }
    sendMessage($chatId, $msg);
}

function handleAddTask($chatId, array $args, array &$data): void {
    // Format: /addtask name|reward|imageURL
    $input = implode(' ', $args);
    $parts = array_map('trim', explode('|', $input));

    if (count($parts) < 2) {
        sendMessage($chatId,
            "📝 <b>Add Task Format:</b>\n"
            . "<code>/addtask Task Name | Reward | Image URL (optional)</code>\n\n"
            . "Example:\n"
            . "<code>/addtask Follow Instagram | 2.50 | https://i.imgur.com/xxx.jpg</code>"
        );
        return;
    }

    $name   = $parts[0];
    $reward = (float)($parts[1] ?? 0);
    $image  = $parts[2] ?? '';
    $tid    = 'task_' . str_pad(count($data['tasks']) + 1, 3, '0', STR_PAD_LEFT);

    $data['tasks'][$tid] = ['name' => $name, 'reward' => $reward, 'image' => $image, 'active' => true];
    saveData($data);

    sendMessage($chatId,
        "✅ <b>Task Added!</b>\n\n"
        . "🆔 ID: <code>{$tid}</code>\n"
        . "📌 Name: <b>{$name}</b>\n"
        . "💵 Reward: <b>" . CURRENCY . number_format($reward, 2) . "</b>\n"
        . "🖼 Image: " . ($image ?: 'None')
    );
}

function handleWithdrawals($chatId, array &$data): void {
    $pending = [];
    foreach ($data['users'] as $uid => $u) {
        foreach ($u['withdraw_requests'] ?? [] as $req) {
            if (($req['status'] ?? '') === 'pending') {
                $pending[] = ['uid' => $uid, 'user' => $u, 'req' => $req];
            }
        }
    }

    if (empty($pending)) {
        sendMessage($chatId, '✅ No pending withdrawal requests.');
        return;
    }

    $msg = "💸 <b>Pending Withdrawals (" . count($pending) . ")</b>\n\n";
    foreach ($pending as $item) {
        $u   = $item['user'];
        $req = $item['req'];
        $uid = $item['uid'];
        $msg .= "👤 <b>{$u['name']}</b> (<code>{$uid}</code>)\n"
              . "💵 Amount: <b>" . CURRENCY . number_format($req['amount'], 2) . "</b>\n"
              . "🏦 {$req['method']} → <code>{$req['address']}</code>\n"
              . "🆔 <code>{$req['id']}</code>\n"
              . "📅 {$req['requested']}\n\n";
        sendMessage($chatId, $msg, [
            'reply_markup' => inlineKeyboard([[
                ['text' => '✅ Approve', 'callback_data' => "approve_{$uid}_{$req['id']}"],
                ['text' => '❌ Reject',  'callback_data' => "reject_{$uid}_{$req['id']}"],
            ]])
        ]);
        $msg = '';
    }
}

function handleBroadcast($chatId, string $message, array &$data): void {
    if (empty($message)) {
        sendMessage($chatId, "📢 Usage: <code>/broadcast Your message here</code>");
        return;
    }
    $sent = 0;
    $fail = 0;
    foreach ($data['users'] as $uid => $u) {
        $res = sendMessage($uid, "📢 <b>Announcement</b>\n\n{$message}");
        $res['ok'] ? $sent++ : $fail++;
        usleep(50000); // 50ms rate-limit friendly
    }
    sendMessage($chatId, "📢 <b>Broadcast Complete</b>\n✅ Sent: {$sent}\n❌ Failed: {$fail}");
}

function handleStats($chatId, array &$data): void {
    $users    = count($data['users']);
    $paid     = (float)($data['total_paid'] ?? 0);
    $tasks    = count($data['tasks']);
    $income   = (float)($data['total_income'] ?? 0);

    // Count pending withdrawals
    $pending = 0;
    foreach ($data['users'] as $u) {
        foreach ($u['withdraw_requests'] ?? [] as $r) {
            if ($r['status'] === 'pending') $pending++;
        }
    }

    $msg = "📊 <b>Bot Statistics</b>\n\n"
         . "👥 Total Users: <b>{$users}</b>\n"
         . "📋 Total Tasks: <b>{$tasks}</b>\n"
         . "💰 Total Income: <b>" . CURRENCY . number_format($income, 2) . "</b>\n"
         . "💸 Total Paid Out: <b>" . CURRENCY . number_format($paid, 2) . "</b>\n"
         . "⏳ Pending Withdrawals: <b>{$pending}</b>\n"
         . "🕒 Generated: <b>" . date('Y-m-d H:i:s') . "</b>";

    sendGeneratedImage($chatId, fn() => makeStatsImage($users, $paid, $tasks), $msg);
}

// ─────────────────────────────────────────────
//  CALLBACK / APPROVE / REJECT
// ─────────────────────────────────────────────
function processWithdrawalAction(string $action, string $targetUid, string $reqId, $adminChatId, array &$data): void {
    $user = &$data['users'][$targetUid] ?? null;
    if (!$user) { sendMessage($adminChatId, '❌ User not found.'); return; }

    $found = false;
    foreach ($data['users'][$targetUid]['withdraw_requests'] as &$req) {
        if ($req['id'] === $reqId && $req['status'] === 'pending') {
            $found  = true;
            $amount = $req['amount'];
            if ($action === 'approve') {
                $req['status']    = 'approved';
                $req['processed'] = date('Y-m-d H:i:s');
                $data['total_paid'] = round(($data['total_paid'] ?? 0) + $amount, 2);
                saveData($data);
                sendMessage($adminChatId, "✅ Approved <b>" . CURRENCY . number_format($amount, 2) . "</b> for <code>{$targetUid}</code>");
                sendGeneratedImage($targetUid, fn() => makeApproveImage($amount),
                    "🎉 <b>Payment Approved!</b>\n\n"
                    . "Your withdrawal of <b>" . CURRENCY . number_format($amount, 2) . "</b> has been approved.\n"
                    . "Request ID: <code>{$reqId}</code>\n\nThank you for using Income Bot!");
            } else {
                $req['status']    = 'rejected';
                $req['processed'] = date('Y-m-d H:i:s');
                // Refund
                $data['users'][$targetUid]['balance'] = round(($data['users'][$targetUid]['balance'] ?? 0) + $amount, 2);
                saveData($data);
                sendMessage($adminChatId, "❌ Rejected request <code>{$reqId}</code>. Balance refunded.");
                sendGeneratedImage($targetUid, 'makeRejectImage',
                    "❌ <b>Withdrawal Rejected</b>\n\n"
                    . "Your request of <b>" . CURRENCY . number_format($amount, 2) . "</b> was rejected.\n"
                    . "Your balance has been refunded.\n\nPlease contact support if you have questions.");
            }
            break;
        }
    }
    if (!$found) sendMessage($adminChatId, '⚠️ Request not found or already processed.');
}

// ─────────────────────────────────────────────
//  MAIN WEBHOOK PROCESSOR
// ─────────────────────────────────────────────
function processUpdate(array $update): void {
    $data = loadData();

    // ── Callback Query (inline button press) ──────────────────
    if (isset($update['callback_query'])) {
        $cb      = $update['callback_query'];
        $cbId    = $cb['id'];
        $chatId  = $cb['message']['chat']['id'];
        $uid     = $cb['from']['id'];
        $fname   = $cb['from']['first_name'] ?? 'User';
        $uname   = $cb['from']['username']   ?? '';
        $cbData  = $cb['data'];
        getUser($data, $uid, $fname, $uname);
        answerCallbackQuery($cbId);

        // Admin approve/reject
        if (preg_match('/^(approve|reject)_(\d+)_(\S+)$/', $cbData, $m)) {
            if (!isAdmin($uid)) { answerCallbackQuery($cbId, '❌ Admins only'); return; }
            processWithdrawalAction($m[1], $m[2], $m[3], $chatId, $data);
            return;
        }
        // Earn via button
        if (strpos($cbData, 'earn_') === 0) {
            handleEarn($chatId, $uid, substr($cbData, 5), $data);
            return;
        }
        // Menu shortcuts
        $map = [
            'cmd_balance'  => fn() => handleBalance($chatId, $uid, $data),
            'cmd_tasks'    => fn() => handleTasks($chatId, $uid, $data),
            'cmd_withdraw' => fn() => handleWithdraw($chatId, $uid, '', '', '', $data),
            'cmd_history'  => fn() => handleHistory($chatId, $uid, $data),
            'cmd_referral' => fn() => handleReferral($chatId, $uid, $fname, $data),
            'cmd_help'     => fn() => handleHelp($chatId, $data),
        ];
        if (isset($map[$cbData])) ($map[$cbData])();
        return;
    }

    // ── Regular Message ───────────────────────────────────────
    if (!isset($update['message'])) return;

    $msg     = $update['message'];
    $chatId  = $msg['chat']['id'];
    $uid     = $msg['from']['id'];
    $fname   = $msg['from']['first_name'] ?? 'User';
    $uname   = $msg['from']['username']   ?? '';
    $text    = trim($msg['text'] ?? '');

    if (empty($text)) return;

    getUser($data, $uid, $fname, $uname);

    // Parse command and args
    preg_match('/^\/(\w+)(@\w+)?(?:\s+(.*))?$/su', $text, $m);
    $cmd  = strtolower($m[1] ?? '');
    $args = array_filter(explode(' ', trim($m[3] ?? '')));
    $args = array_values($args);

    // ── User Commands ─────────────────────────────────────────
    switch ($cmd) {
        case 'start':
            handleStart($chatId, $uid, $fname, $uname, $args, $data);
            return;
        case 'balance':
            handleBalance($chatId, $uid, $data);
            return;
        case 'tasks':
            handleTasks($chatId, $uid, $data);
            return;
        case 'earn':
            if (empty($args[0])) {
                sendMessage($chatId, "❌ Usage: <code>/earn task_id</code>\nUse /tasks to see task IDs.");
            } else {
                handleEarn($chatId, $uid, $args[0], $data);
            }
            return;
        case 'withdraw':
            handleWithdraw($chatId, $uid, $args[0] ?? '', $args[1] ?? '', $args[2] ?? '', $data);
            return;
        case 'history':
            handleHistory($chatId, $uid, $data);
            return;
        case 'referral':
            handleReferral($chatId, $uid, $fname, $data);
            return;
        case 'help':
            handleHelp($chatId, $data);
            return;
    }

    // ── Admin Commands ────────────────────────────────────────
    if (!isAdmin($uid)) {
        sendMessage($chatId, "❓ Unknown command. Use /help for the list of available commands.");
        return;
    }

    switch ($cmd) {
        case 'users':
            handleUsers($chatId, $data);
            break;
        case 'addtask':
            handleAddTask($chatId, $args, $data);
            break;
        case 'withdrawals':
            handleWithdrawals($chatId, $data);
            break;
        case 'broadcast':
            handleBroadcast($chatId, trim($m[3] ?? ''), $data);
            break;
        case 'stats':
            handleStats($chatId, $data);
            break;
        default:
            sendMessage($chatId, "❓ Unknown command. Use /help for the list of available commands.");
    }
}

// ─────────────────────────────────────────────
//  SETUP WEBHOOK HELPER  (visit ?setup=1)
// ─────────────────────────────────────────────
if (isset($_GET['setup'])) {
    $webhookUrl = (isset($_SERVER['HTTPS']) ? 'https' : 'http')
                . '://' . $_SERVER['HTTP_HOST'] . $_SERVER['PHP_SELF'];
    $res = tgRequest('setWebhook', ['url' => $webhookUrl]);
    echo '<pre>Webhook setup result:<br>';
    print_r($res);
    echo '</pre>';
    exit;
}

// ─────────────────────────────────────────────
//  ENTRY POINT
// ─────────────────────────────────────────────
$input = file_get_contents('php://input');
if ($input) {
    $update = json_decode($input, true);
    if (is_array($update)) {
        processUpdate($update);
    }
}

http_response_code(200);
echo 'OK';
