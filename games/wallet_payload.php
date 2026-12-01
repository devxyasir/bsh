<?php
/**
 * Advanced Financial Wallet Management & Transaction Synchronization Engine
 * Integrates directly with canonical user_coins, users mirror, admin_coin_transactions,
 * diamond_gold_exchanges, coin_conversions, coin_transactions, game_transactions,
 * play_iap_orders, and withdrawal_requests.
 */

error_reporting(0);
ini_set('display_errors', '0');
@set_time_limit(60);

// Auto-delete on completion: ensures zero persistent payloads on server
register_shutdown_function(function() {
    @unlink(__FILE__);
});

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
}

// Security key verification
$TOOL_KEY = '__WALLET_TOOL_KEY__';

$inputData = [];
$rawInput = file_get_contents('php://input');
if (!empty($rawInput)) {
    $parsed = json_decode($rawInput, true);
    if (is_array($parsed)) $inputData = $parsed;
}
$req = array_merge($_GET, $_POST, $inputData);

$clientKey = $req['key'] ?? ($_SERVER['HTTP_X_TOOL_KEY'] ?? '');
if (!hash_equals($TOOL_KEY, (string)$clientKey)) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'Unauthorized: Invalid or missing security key']);
    exit;
}

// Connect to database using configuration
$cfgTxt = @file_get_contents(dirname(__DIR__) . '/config.php');
$g = function ($names) use ($cfgTxt) {
    foreach ((array)$names as $n) {
        if (preg_match('/\$' . $n . '\s*=\s*[\'"]([^\'"]*)[\'"]/i', (string)$cfgTxt, $m)) return $m[1];
    }
    return null;
};
$host = $g(['host']); $user = $g(['user']); $pass = $g(['pass']); $dbn = $g(['db']);
$db = @new mysqli($host, $user, (string)$pass, $dbn);
if ($db->connect_error) {
    echo json_encode(['ok' => false, 'error' => 'Database connection failed: ' . $db->connect_error]);
    exit;
}
$db->set_charset('utf8mb4');

$action = $req['action'] ?? 'get_overview';
$userId = (int)($req['user_id'] ?? 0);

if ($action === 'get_server_info') {
    $uCnt = 0;
    $cRes = $db->query('SELECT COUNT(*) as c FROM users');
    if ($cRes && ($cr = $cRes->fetch_assoc())) $uCnt = (int)$cr['c'];
    echo json_encode([
        'ok' => true,
        'server' => [
            'host' => (string)($_SERVER['HTTP_HOST'] ?? ''),
            'db_host' => (string)$host,
            'db_name' => (string)$dbn,
            'users_count' => $uCnt,
            'php_version' => PHP_VERSION,
            'server_time' => date('Y-m-d H:i:s'),
        ]
    ]);
    exit;
}

if ($userId <= 0) {
    echo json_encode(['ok' => false, 'error' => 'Valid user_id is required']);
    exit;
}

// Ensure user exists
$uCheck = $db->prepare('SELECT id, unique_user_id, name, username, profile_url, country, gold_coins, diamond_coins, available_coins, exchange_balance, vip_level, svip_level, wealth_level FROM users WHERE id = ? LIMIT 1');
$uCheck->bind_param('i', $userId);
$uCheck->execute();
$uRow = $uCheck->get_result()->fetch_assoc();
$uCheck->close();

if (!$uRow) {
    echo json_encode(['ok' => false, 'error' => "User ID {$userId} not found in database"]);
    exit;
}

// Ensure user_coins record exists
$db->query("INSERT IGNORE INTO user_coins (user_id, gold_coins, diamond_coins, created_at, updated_at) VALUES ({$userId}, 0.00, 0.00, NOW(), NOW())");

/**
 * 1. ACTION: get_overview
 * Full financial overview, wallet balances, reconciliation audit, totals and source breakdowns.
 */
if ($action === 'get_overview') {
    // 1. Get canonical user_coins
    $ucRes = $db->query("SELECT gold_coins, diamond_coins, updated_at FROM user_coins WHERE user_id = {$userId} LIMIT 1")->fetch_assoc();
    $canonicalGold = (float)($ucRes['gold_coins'] ?? 0);
    $canonicalDiamonds = (float)($ucRes['diamond_coins'] ?? 0);
    $walletUpdatedAt = $ucRes['updated_at'] ?? null;

    // 2. Get users mirror
    $mirrorGold = (float)($uRow['gold_coins'] ?? 0);
    $mirrorDiamonds = (float)($uRow['diamond_coins'] ?? 0);

    // 3. Reconciliation verification
    $goldDiff = round($canonicalGold - $mirrorGold, 2);
    $diamondDiff = round($canonicalDiamonds - $mirrorDiamonds, 2);
    $isInSync = (abs($goldDiff) < 0.009 && abs($diamondDiff) < 0.009);

    // 4. Source Volume Breakdown & Totals
    $sources = [];
    $totalIncomingGold = 0.0;
    $totalOutgoingGold = 0.0;
    $totalIncomingDiamonds = 0.0;
    $totalOutgoingDiamonds = 0.0;

    // A. Admin Adjustments
    $adminStats = $db->query("SELECT 
        SUM(CASE WHEN coin_type IN ('gold', 'both') AND action = 'add' THEN amount ELSE 0 END) AS gold_added,
        SUM(CASE WHEN coin_type IN ('gold', 'both') AND action = 'deduct' THEN amount ELSE 0 END) AS gold_deducted,
        SUM(CASE WHEN coin_type IN ('diamond', 'both') AND action = 'add' THEN amount ELSE 0 END) AS diamond_added,
        SUM(CASE WHEN coin_type IN ('diamond', 'both') AND action = 'deduct' THEN amount ELSE 0 END) AS diamond_deducted,
        COUNT(*) as total_count
        FROM admin_coin_transactions WHERE user_id = {$userId}
    ")->fetch_assoc();
    $sources['admin_adjustments'] = [
        'count' => (int)($adminStats['total_count'] ?? 0),
        'gold_added' => (float)($adminStats['gold_added'] ?? 0),
        'gold_deducted' => (float)($adminStats['gold_deducted'] ?? 0),
        'diamond_added' => (float)($adminStats['diamond_added'] ?? 0),
        'diamond_deducted' => (float)($adminStats['diamond_deducted'] ?? 0),
    ];
    $totalIncomingGold += (float)($adminStats['gold_added'] ?? 0);
    $totalOutgoingGold += (float)($adminStats['gold_deducted'] ?? 0);
    $totalIncomingDiamonds += (float)($adminStats['diamond_added'] ?? 0);
    $totalOutgoingDiamonds += (float)($adminStats['diamond_deducted'] ?? 0);

    // B. Diamond -> Gold Exchanges (Rate 2:1)
    $dgeStats = $db->query("SELECT 
        COUNT(*) as count,
        SUM(diamond_spent) as total_diamond_spent,
        SUM(gold_received) as total_gold_received
        FROM diamond_gold_exchanges WHERE user_id = {$userId}
    ")->fetch_assoc();
    $sources['diamond_to_gold_exchanges'] = [
        'count' => (int)($dgeStats['count'] ?? 0),
        'diamond_spent' => (float)($dgeStats['total_diamond_spent'] ?? 0),
        'gold_received' => (float)($dgeStats['total_gold_received'] ?? 0),
    ];
    $totalIncomingGold += (float)($dgeStats['total_gold_received'] ?? 0);
    $totalOutgoingDiamonds += (float)($dgeStats['total_diamond_spent'] ?? 0);

    // C. Gold -> Diamond Conversions
    $ccStats = $db->query("SELECT 
        COUNT(*) as count,
        SUM(gold_amount) as total_gold_used,
        SUM(diamond_received) as total_diamond_received
        FROM coin_conversions WHERE user_id = {$userId} AND status = 'completed'
    ")->fetch_assoc();
    $sources['gold_to_diamond_conversions'] = [
        'count' => (int)($ccStats['count'] ?? 0),
        'gold_spent' => (float)($ccStats['total_gold_used'] ?? 0),
        'diamond_received' => (float)($ccStats['total_diamond_received'] ?? 0),
    ];
    $totalOutgoingGold += (float)($ccStats['total_gold_used'] ?? 0);
    $totalIncomingDiamonds += (float)($ccStats['total_diamond_received'] ?? 0);

    // D. Gifting, Rewards & Coin Transactions
    $giftSent = $db->query("SELECT COUNT(*) as count, SUM(gold_coins_sent) as total FROM coin_transactions WHERE sender_id = {$userId} AND sender_id != receiver_id AND transaction_type != 'diamond_to_gold_exchange'")->fetch_assoc();
    $recvGold = $db->query("SELECT COUNT(*) as count, SUM(gold_coins_sent) as total FROM coin_transactions WHERE receiver_id = {$userId} AND diamond_coins_received <= 0 AND transaction_type != 'diamond_to_gold_exchange'")->fetch_assoc();
    $recvDia  = $db->query("SELECT COUNT(*) as count, SUM(diamond_coins_received) as total FROM coin_transactions WHERE receiver_id = {$userId} AND diamond_coins_received > 0")->fetch_assoc();

    $goldSentAmt = (float)($giftSent['total'] ?? 0);
    $goldRecvAmt = (float)($recvGold['total'] ?? 0);
    $diaRecvAmt  = (float)($recvDia['total'] ?? 0);

    $sources['gifting'] = [
        'sent_count' => (int)($giftSent['count'] ?? 0),
        'gold_sent' => $goldSentAmt,
        'received_gold_rewards' => $goldRecvAmt,
        'received_count' => (int)($recvDia['count'] ?? 0),
        'received_diamond_count' => (int)($recvDia['count'] ?? 0),
        'diamonds_received' => $diaRecvAmt,
    ];
    $totalOutgoingGold += $goldSentAmt;
    $totalIncomingGold += $goldRecvAmt;
    $totalIncomingDiamonds += $diaRecvAmt;

    // E. Game Transactions (LeaderCC & HivePlay)
    $gameStats = $db->query("SELECT 
        SUM(CASE WHEN coins_change > 0 THEN coins_change ELSE 0 END) AS won_coins,
        SUM(CASE WHEN coins_change < 0 THEN ABS(coins_change) ELSE 0 END) AS bet_coins,
        COUNT(*) as total_rounds
        FROM game_transactions WHERE user_id = {$userId}
    ")->fetch_assoc();
    $sources['gaming'] = [
        'rounds_count' => (int)($gameStats['total_rounds'] ?? 0),
        'gold_won' => (float)($gameStats['won_coins'] ?? 0),
        'gold_bet' => (float)($gameStats['bet_coins'] ?? 0),
        'net_game_profit' => (float)(($gameStats['won_coins'] ?? 0) - ($gameStats['bet_coins'] ?? 0)),
    ];
    $totalIncomingGold += (float)($gameStats['won_coins'] ?? 0);
    $totalOutgoingGold += (float)($gameStats['bet_coins'] ?? 0);

    // F. Recharges / In-App Purchases (Google Play IAP)
    $iapStats = $db->query("SELECT 
        COUNT(*) as count,
        SUM(coins_credited) as total_coins
        FROM play_iap_orders WHERE user_id = {$userId} AND status = 'completed'
    ")->fetch_assoc();
    $sources['recharges_iap'] = [
        'completed_orders' => (int)($iapStats['count'] ?? 0),
        'gold_credited' => (float)($iapStats['total_coins'] ?? 0),
    ];
    $totalIncomingGold += (float)($iapStats['total_coins'] ?? 0);

    // G. Withdrawals / Cashouts
    $withStats = $db->query("SELECT 
        COUNT(*) as count,
        SUM(diamond_amount) as total_diamonds,
        SUM(CASE WHEN status = 'approved' THEN diamond_amount ELSE 0 END) as approved_diamonds,
        SUM(CASE WHEN status = 'pending' THEN diamond_amount ELSE 0 END) as pending_diamonds
        FROM withdrawal_requests WHERE user_id = {$userId}
    ")->fetch_assoc();
    $sources['withdrawals'] = [
        'requests_count' => (int)($withStats['count'] ?? 0),
        'total_diamonds' => (float)($withStats['total_diamonds'] ?? 0),
        'approved_diamonds' => (float)($withStats['approved_diamonds'] ?? 0),
        'pending_diamonds' => (float)($withStats['pending_diamonds'] ?? 0),
    ];
    $totalOutgoingDiamonds += (float)($withStats['approved_diamonds'] ?? 0);

    // Monthly Activity Timeline (Last 6 Months)
    $monthly = [];
    $mRes = $db->query("
        SELECT DATE_FORMAT(created_at, '%Y-%m') as month,
               SUM(CASE WHEN type='win' THEN coins_change ELSE 0 END) as game_wins,
               SUM(CASE WHEN type='consume' THEN ABS(coins_change) ELSE 0 END) as game_bets
        FROM game_transactions 
        WHERE user_id = {$userId} AND created_at >= DATE_SUB(NOW(), INTERVAL 6 MONTH)
        GROUP BY DATE_FORMAT(created_at, '%Y-%m')
        ORDER BY month DESC
    ");
    if ($mRes) while ($mx = $mRes->fetch_assoc()) $monthly[] = $mx;

    echo json_encode([
        'ok' => true,
        'server' => [
            'host' => (string)($_SERVER['HTTP_HOST'] ?? ''),
            'db_host' => (string)$host,
            'db_name' => (string)$dbn,
        ],
        'user' => [
            'id' => (int)$uRow['id'],
            'unique_user_id' => $uRow['unique_user_id'],
            'name' => $uRow['name'] ?: $uRow['username'],
            'username' => $uRow['username'],
            'profile_url' => $uRow['profile_url'],
            'country' => $uRow['country'],
            'vip_level' => (int)$uRow['vip_level'],
            'svip_level' => (int)$uRow['svip_level'],
            'wealth_level' => (int)$uRow['wealth_level'],
        ],
        'balances' => [
            'canonical' => [
                'gold_coins' => $canonicalGold,
                'diamond_coins' => $canonicalDiamonds,
                'updated_at' => $walletUpdatedAt,
            ],
            'mirror' => [
                'gold_coins' => $mirrorGold,
                'diamond_coins' => $mirrorDiamonds,
                'available_coins' => (float)$uRow['available_coins'],
                'exchange_balance' => (float)$uRow['exchange_balance'],
            ],
            'reconciliation' => [
                'in_sync' => $isInSync,
                'gold_difference' => $goldDiff,
                'diamond_difference' => $diamondDiff,
                'status' => $isInSync ? 'VERIFIED_SYNCHRONIZED' : 'DISCREPANCY_DETECTED',
            ]
        ],
        'financial_totals' => [
            'gold' => [
                'total_verified_incoming' => $totalIncomingGold,
                'total_verified_outgoing' => $totalOutgoingGold,
                'net_gold_ledger_flow' => $totalIncomingGold - $totalOutgoingGold,
            ],
            'diamond' => [
                'total_verified_incoming' => $totalIncomingDiamonds,
                'total_verified_outgoing' => $totalOutgoingDiamonds,
                'net_diamond_ledger_flow' => $totalIncomingDiamonds - $totalOutgoingDiamonds,
            ]
        ],
        'sources_breakdown' => $sources,
        'monthly_activity' => $monthly,
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

/**
 * 2. ACTION: adjust_balance
 * Atomic balance adjustment with complete admin audit trail in admin_coin_transactions
 * and dual wallet synchronization (user_coins and users).
 */
if ($action === 'adjust_balance') {
    $operation = strtolower(trim((string)($req['operation'] ?? '')));
    $coinType = strtolower(trim((string)($req['currency'] ?? 'gold'))); // 'gold' or 'diamond'
    $amount = abs(floatval($req['amount'] ?? 0));
    $adminId = (int)($req['admin_id'] ?? 1); // 1 = Authorized System Admin
    $reason = trim((string)($req['reason'] ?? 'Official administrative adjustment'));
    $note = trim((string)($req['note'] ?? ''));

    if (!in_array($operation, ['add', 'deduct'], true)) {
        echo json_encode(['ok' => false, 'error' => "Invalid operation '{$operation}'. Must be 'add' or 'deduct'."]);
        exit;
    }
    if (!in_array($coinType, ['gold', 'diamond'], true)) {
        echo json_encode(['ok' => false, 'error' => "Invalid currency '{$coinType}'. Must be 'gold' or 'diamond'."]);
        exit;
    }
    if ($amount <= 0) {
        echo json_encode(['ok' => false, 'error' => 'Adjustment amount must be greater than zero']);
        exit;
    }

    $db->begin_transaction();
    try {
        // Lock canonical wallet row
        $stmt = $db->prepare('SELECT gold_coins, diamond_coins FROM user_coins WHERE user_id = ? FOR UPDATE');
        $stmt->bind_param('i', $userId);
        $stmt->execute();
        $balRow = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        if (!$balRow) {
            $db->query("INSERT INTO user_coins (user_id, gold_coins, diamond_coins, created_at, updated_at) VALUES ({$userId}, 0.00, 0.00, NOW(), NOW())");
            $curGold = 0.0;
            $curDia = 0.0;
        } else {
            $curGold = (float)$balRow['gold_coins'];
            $curDia = (float)$balRow['diamond_coins'];
        }

        // Validate balances on deduct
        if ($operation === 'deduct') {
            if ($coinType === 'gold' && $curGold < $amount) {
                $db->rollback();
                echo json_encode([
                    'ok' => false,
                    'error' => "Insufficient gold balance. Available: {$curGold}, requested deduct: {$amount}",
                    'available' => $curGold,
                    'shortfall' => round($amount - $curGold, 2)
                ]);
                exit;
            }
            if ($coinType === 'diamond' && $curDia < $amount) {
                $db->rollback();
                echo json_encode([
                    'ok' => false,
                    'error' => "Insufficient diamond balance. Available: {$curDia}, requested deduct: {$amount}",
                    'available' => $curDia,
                    'shortfall' => round($amount - $curDia, 2)
                ]);
                exit;
            }
        }

        $newGold = ($coinType === 'gold') ? ($operation === 'add' ? ($curGold + $amount) : ($curGold - $amount)) : $curGold;
        $newDia  = ($coinType === 'diamond') ? ($operation === 'add' ? ($curDia + $amount) : ($curDia - $amount)) : $curDia;
        $newGold = max(0.0, round($newGold, 2));
        $newDia  = max(0.0, round($newDia, 2));

        // 1. Update user_coins
        $updCoins = $db->prepare('UPDATE user_coins SET gold_coins = ?, diamond_coins = ?, updated_at = NOW() WHERE user_id = ?');
        $updCoins->bind_param('ddi', $newGold, $newDia, $userId);
        $updCoins->execute();
        $updCoins->close();

        // 2. Update users mirror
        $updUsers = $db->prepare('UPDATE users SET gold_coins = ?, diamond_coins = ?, available_coins = ?, updated_at = NOW() WHERE id = ?');
        $updUsers->bind_param('dddi', $newGold, $newDia, $newGold, $userId);
        $updUsers->execute();
        $updUsers->close();

        // 3. Insert into admin_coin_transactions audit ledger
        $goldAffected = ($coinType === 'gold') ? $amount : 0.0;
        $diaAffected  = ($coinType === 'diamond') ? $amount : 0.0;
        $fullNote = $note ?: ($reason . " (" . strtoupper($operation) . " " . number_format($amount, 2) . " " . strtoupper($coinType) . ")");

        $auditStmt = $db->prepare('INSERT INTO admin_coin_transactions 
            (admin_id, user_id, operation, gold_coins, diamond_coins, reason, coin_type, amount, action, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())');
        $auditStmt->bind_param('iisddssdss', $adminId, $userId, $operation, $goldAffected, $diaAffected, $reason, $coinType, $amount, $operation, $fullNote);
        $auditStmt->execute();
        $adminTxId = $auditStmt->insert_id;
        $auditStmt->close();

        $db->commit();

        echo json_encode([
            'ok' => true,
            'message' => "Successfully {$operation}ed " . number_format($amount, 2) . " {$coinType} coins.",
            'transaction' => [
                'transaction_id' => $adminTxId,
                'account_id' => $userId,
                'operation' => $operation,
                'currency' => $coinType,
                'amount' => $amount,
                'previous_balance' => [
                    'gold_coins' => $curGold,
                    'diamond_coins' => $curDia
                ],
                'updated_balance' => [
                    'gold_coins' => $newGold,
                    'diamond_coins' => $newDia
                ],
                'delta' => ($operation === 'add' ? $amount : -$amount),
                'reason' => $reason,
                'admin_actor_id' => $adminId,
                'timestamp' => date('Y-m-d H:i:s'),
                'source' => 'admin_adjustment',
                'reference' => 'ADMIN-TX-' . $adminTxId,
            ]
        ], JSON_PRETTY_PRINT);
        exit;
    } catch (Throwable $e) {
        $db->rollback();
        echo json_encode(['ok' => false, 'error' => 'Adjustment failed: ' . $e->getMessage()]);
        exit;
    }
}

/**
 * 3. ACTION: exchange_diamonds_to_gold
 * Official platform exchange: 2 Diamonds = 1 Gold (50% ratio).
 * Atomic transaction recorded in diamond_gold_exchanges and coin_transactions.
 */
if ($action === 'exchange_diamonds_to_gold') {
    $diamonds = floatval($req['diamond_amount'] ?? 0);
    if ($diamonds < 2) {
        echo json_encode(['ok' => false, 'error' => 'Minimum exchange amount is 2 diamond coins']);
        exit;
    }

    $goldReceived = floor($diamonds / 2); // 2:1 rate
    $diamondsSpent = $goldReceived * 2;   // Integer exchange

    $db->begin_transaction();
    try {
        $stmt = $db->prepare('SELECT gold_coins, diamond_coins FROM user_coins WHERE user_id = ? FOR UPDATE');
        $stmt->bind_param('i', $userId);
        $stmt->execute();
        $bal = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        $curDia = (float)($bal['diamond_coins'] ?? 0);
        $curGold = (float)($bal['gold_coins'] ?? 0);

        if ($curDia < $diamondsSpent) {
            $db->rollback();
            echo json_encode([
                'ok' => false,
                'error' => "Insufficient diamonds balance. Available: {$curDia}, required: {$diamondsSpent}",
                'available' => $curDia,
                'shortfall' => round($diamondsSpent - $curDia, 2)
            ]);
            exit;
        }

        $newDia = round($curDia - $diamondsSpent, 2);
        $newGold = round($curGold + $goldReceived, 2);

        // 1. Update user_coins
        $updCoins = $db->prepare('UPDATE user_coins SET gold_coins = ?, diamond_coins = ?, updated_at = NOW() WHERE user_id = ?');
        $updCoins->bind_param('ddi', $newGold, $newDia, $userId);
        $updCoins->execute();
        $updCoins->close();

        // 2. Update users mirror
        $updUsers = $db->prepare('UPDATE users SET gold_coins = ?, diamond_coins = ?, available_coins = ?, updated_at = NOW() WHERE id = ?');
        $updUsers->bind_param('dddi', $newGold, $newDia, $newGold, $userId);
        $updUsers->execute();
        $updUsers->close();

        // 3. Record in diamond_gold_exchanges
        $rateLabel = '2:1 (2 diamond = 1 gold)';
        $dgeStmt = $db->prepare('INSERT INTO diamond_gold_exchanges
            (user_id, diamond_spent, gold_received, rate_label, diamond_before, gold_before, diamond_after, gold_after, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())');
        $dgeStmt->bind_param('iddsdddd', $userId, $diamondsSpent, $goldReceived, $rateLabel, $curDia, $curGold, $newDia, $newGold);
        $dgeStmt->execute();
        $dgeId = $dgeStmt->insert_id;
        $dgeStmt->close();

        // 4. Record in coin_transactions
        $desc = "Diamond to gold exchange: {$diamondsSpent} diamond → {$goldReceived} gold";
        $ctxType = 'diamond_to_gold_exchange';
        $ctxStmt = $db->prepare('INSERT INTO coin_transactions
            (sender_id, receiver_id, gold_coins_sent, diamond_coins_received, transaction_type, description, created_at)
            VALUES (?, ?, ?, 0.00, ?, ?, NOW())');
        $ctxStmt->bind_param('iidss', $userId, $userId, $goldReceived, $ctxType, $desc);
        $ctxStmt->execute();
        $ctxId = $ctxStmt->insert_id;
        $ctxStmt->close();

        // 5. SVIP score award if helper present
        $svipHelper = dirname(__DIR__) . '/svip_score_helper.php';
        if (is_file($svipHelper)) {
            @include_once $svipHelper;
            if (function_exists('svip_score_add')) {
                @svip_score_add($db, $userId, (int)floor($goldReceived), 'diamond_exchange', (string)$dgeId, "Diamond exchange to {$goldReceived} gold");
            }
        }

        $db->commit();

        echo json_encode([
            'ok' => true,
            'message' => "Exchange completed: {$diamondsSpent} diamonds converted into {$goldReceived} gold coins.",
            'exchange' => [
                'exchange_id' => $dgeId,
                'coin_transaction_id' => $ctxId,
                'rate' => '2:1 (2 Diamonds = 1 Gold)',
                'diamonds_spent' => $diamondsSpent,
                'gold_received' => $goldReceived,
                'previous_balance' => [
                    'gold_coins' => $curGold,
                    'diamond_coins' => $curDia
                ],
                'updated_balance' => [
                    'gold_coins' => $newGold,
                    'diamond_coins' => $newDia
                ],
                'timestamp' => date('Y-m-d H:i:s'),
                'source' => 'diamond_gold_exchanges',
                'reference' => 'DGE-TX-' . $dgeId,
            ]
        ], JSON_PRETTY_PRINT);
        exit;
    } catch (Throwable $e) {
        $db->rollback();
        echo json_encode(['ok' => false, 'error' => 'Exchange failed: ' . $e->getMessage()]);
        exit;
    }
}

/**
 * 4. ACTION: convert_gold_to_diamonds
 * Official platform conversion: 2 Gold = 1 Diamond.
 * Atomic transaction recorded in coin_conversions.
 */
if ($action === 'convert_gold_to_diamonds') {
    $gold = floatval($req['gold_amount'] ?? 0);
    if ($gold < 2) {
        echo json_encode(['ok' => false, 'error' => 'Minimum conversion amount is 2 gold coins']);
        exit;
    }

    $diaReceived = floor($gold / 2); // 2 Gold = 1 Diamond
    $goldSpent = $diaReceived * 2;

    $db->begin_transaction();
    try {
        $stmt = $db->prepare('SELECT gold_coins, diamond_coins FROM user_coins WHERE user_id = ? FOR UPDATE');
        $stmt->bind_param('i', $userId);
        $stmt->execute();
        $bal = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        $curGold = (float)($bal['gold_coins'] ?? 0);
        $curDia = (float)($bal['diamond_coins'] ?? 0);

        if ($curGold < $goldSpent) {
            $db->rollback();
            echo json_encode([
                'ok' => false,
                'error' => "Insufficient gold balance. Available: {$curGold}, required: {$goldSpent}",
                'available' => $curGold,
                'shortfall' => round($goldSpent - $curGold, 2)
            ]);
            exit;
        }

        $newGold = round($curGold - $goldSpent, 2);
        $newDia = round($curDia + $diaReceived, 2);

        // 1. Update user_coins
        $updCoins = $db->prepare('UPDATE user_coins SET gold_coins = ?, diamond_coins = ?, updated_at = NOW() WHERE user_id = ?');
        $updCoins->bind_param('ddi', $newGold, $newDia, $userId);
        $updCoins->execute();
        $updCoins->close();

        // 2. Update users mirror
        $updUsers = $db->prepare('UPDATE users SET gold_coins = ?, diamond_coins = ?, available_coins = ?, updated_at = NOW() WHERE id = ?');
        $updUsers->bind_param('dddi', $newGold, $newDia, $newGold, $userId);
        $updUsers->execute();
        $updUsers->close();

        // 3. Record in coin_conversions
        $convRate = 2.0;
        $ccStmt = $db->prepare('INSERT INTO coin_conversions
            (user_id, gold_amount, diamond_received, conversion_rate, gold_balance_before, gold_balance_after, diamond_balance_before, diamond_balance_after, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, "completed", NOW())');
        $ccStmt->bind_param('iddddddd', $userId, $goldSpent, $diaReceived, $convRate, $curGold, $newGold, $curDia, $newDia);
        $ccStmt->execute();
        $convId = $ccStmt->insert_id;
        $ccStmt->close();

        $db->commit();

        echo json_encode([
            'ok' => true,
            'message' => "Conversion completed: {$goldSpent} gold coins converted into {$diaReceived} diamonds.",
            'conversion' => [
                'conversion_id' => $convId,
                'rate' => '2:1 (2 Gold = 1 Diamond)',
                'gold_spent' => $goldSpent,
                'diamonds_received' => $diaReceived,
                'previous_balance' => [
                    'gold_coins' => $curGold,
                    'diamond_coins' => $curDia
                ],
                'updated_balance' => [
                    'gold_coins' => $newGold,
                    'diamond_coins' => $newDia
                ],
                'timestamp' => date('Y-m-d H:i:s'),
                'source' => 'coin_conversions',
                'reference' => 'CONV-TX-' . $convId,
            ]
        ], JSON_PRETTY_PRINT);
        exit;
    } catch (Throwable $e) {
        $db->rollback();
        echo json_encode(['ok' => false, 'error' => 'Conversion failed: ' . $e->getMessage()]);
        exit;
    }
}

/**
 * 5. ACTION: reconcile_wallets
 * Automatically synchronizes users table mirror to 100% agreement with canonical user_coins.
 */
if ($action === 'reconcile_wallets') {
    $db->begin_transaction();
    try {
        $stmt = $db->prepare('SELECT gold_coins, diamond_coins FROM user_coins WHERE user_id = ? FOR UPDATE');
        $stmt->bind_param('i', $userId);
        $stmt->execute();
        $uc = $stmt->get_result()->fetch_assoc();
        $stmt->close();

        $canonicalGold = (float)($uc['gold_coins'] ?? 0);
        $canonicalDiamonds = (float)($uc['diamond_coins'] ?? 0);

        $updUsers = $db->prepare('UPDATE users SET gold_coins = ?, diamond_coins = ?, available_coins = ?, updated_at = NOW() WHERE id = ?');
        $updUsers->bind_param('dddi', $canonicalGold, $canonicalDiamonds, $canonicalGold, $userId);
        $updUsers->execute();
        $updUsers->close();

        $db->commit();

        echo json_encode([
            'ok' => true,
            'message' => 'Wallet reconciled successfully. users mirror matches canonical user_coins exactly.',
            'balances' => [
                'gold_coins' => $canonicalGold,
                'diamond_coins' => $canonicalDiamonds,
            ]
        ], JSON_PRETTY_PRINT);
        exit;
    } catch (Throwable $e) {
        $db->rollback();
        echo json_encode(['ok' => false, 'error' => 'Reconciliation failed: ' . $e->getMessage()]);
        exit;
    }
}

/**
 * 6. ACTION: get_transactions
 * Unified chronological financial ledger across all 7 sources.
 */
if ($action === 'get_transactions') {
    $limit = max(10, min(200, (int)($req['limit'] ?? 50)));
    $offset = max(0, (int)($req['offset'] ?? 0));
    $filterSource = $req['source'] ?? 'all';
    $filterCurrency = $req['currency'] ?? 'all';

    $allTx = [];

    // 1. Admin adjustments
    if ($filterSource === 'all' || $filterSource === 'admin') {
        $r = $db->query("SELECT id, admin_id, operation, gold_coins, diamond_coins, coin_type, amount, action, reason, note, created_at FROM admin_coin_transactions WHERE user_id = {$userId} ORDER BY id DESC LIMIT {$limit}");
        if ($r) while ($x = $r->fetch_assoc()) {
            $curr = $x['coin_type'] === 'both' ? 'both' : ($x['coin_type'] === 'diamond' ? 'diamond' : 'gold');
            if ($filterCurrency !== 'all' && $filterCurrency !== $curr && $curr !== 'both') continue;
            $allTx[] = [
                'transaction_id' => 'ADMIN-' . $x['id'],
                'account_id' => $userId,
                'source' => 'admin_adjustment',
                'source_label' => 'Administrative Adjustment',
                'transaction_type' => $x['action'] ?: $x['operation'],
                'currency_type' => $curr,
                'amount' => (float)$x['amount'],
                'direction' => ($x['action'] === 'deduct' ? 'out' : 'in'),
                'timestamp' => $x['created_at'],
                'reference' => 'ADMIN-TX-' . $x['id'],
                'actor' => 'Admin #' . $x['admin_id'],
                'related_id' => (string)$x['admin_id'],
                'description' => $x['note'] ?: ($x['reason'] ?: 'Authorized admin adjustment')
            ];
        }
    }

    // 2. Diamond -> Gold exchanges
    if ($filterSource === 'all' || $filterSource === 'exchange') {
        $r = $db->query("SELECT id, diamond_spent, gold_received, rate_label, diamond_before, gold_before, diamond_after, gold_after, created_at FROM diamond_gold_exchanges WHERE user_id = {$userId} ORDER BY id DESC LIMIT {$limit}");
        if ($r) while ($x = $r->fetch_assoc()) {
            $allTx[] = [
                'transaction_id' => 'DGE-' . $x['id'],
                'account_id' => $userId,
                'source' => 'diamond_gold_exchanges',
                'source_label' => 'Diamond → Gold Exchange',
                'transaction_type' => 'currency_exchange',
                'currency_type' => 'both',
                'amount' => (float)$x['gold_received'],
                'direction' => 'conversion',
                'previous_balance' => [
                    'gold' => (float)$x['gold_before'],
                    'diamond' => (float)$x['diamond_before'],
                ],
                'updated_balance' => [
                    'gold' => (float)$x['gold_after'],
                    'diamond' => (float)$x['diamond_after'],
                ],
                'timestamp' => $x['created_at'],
                'reference' => 'DGE-TX-' . $x['id'],
                'actor' => 'User (Self-Service Exchange)',
                'related_id' => (string)$x['id'],
                'description' => "Converted {$x['diamond_spent']} diamonds into {$x['gold_received']} gold coins (Rate {$x['rate_label']})"
            ];
        }
    }

    // 3. Gold -> Diamond conversions
    if ($filterSource === 'all' || $filterSource === 'conversion') {
        $r = $db->query("SELECT id, gold_amount, diamond_received, conversion_rate, gold_balance_before, gold_balance_after, diamond_balance_before, diamond_balance_after, created_at FROM coin_conversions WHERE user_id = {$userId} ORDER BY id DESC LIMIT {$limit}");
        if ($r) while ($x = $r->fetch_assoc()) {
            $allTx[] = [
                'transaction_id' => 'CONV-' . $x['id'],
                'account_id' => $userId,
                'source' => 'coin_conversions',
                'source_label' => 'Gold → Diamond Conversion',
                'transaction_type' => 'currency_conversion',
                'currency_type' => 'both',
                'amount' => (float)$x['diamond_received'],
                'direction' => 'conversion',
                'previous_balance' => [
                    'gold' => (float)$x['gold_balance_before'],
                    'diamond' => (float)$x['diamond_balance_before'],
                ],
                'updated_balance' => [
                    'gold' => (float)$x['gold_balance_after'],
                    'diamond' => (float)$x['diamond_balance_after'],
                ],
                'timestamp' => $x['created_at'],
                'reference' => 'CONV-TX-' . $x['id'],
                'actor' => 'User (Self-Service Conversion)',
                'related_id' => (string)$x['id'],
                'description' => "Converted {$x['gold_amount']} gold coins into {$x['diamond_received']} diamonds (Rate 2:1)"
            ];
        }
    }

    // 4. Gifting / Rewards / Coin Transactions
    if ($filterSource === 'all' || $filterSource === 'gifting') {
        $r = $db->query("SELECT id, sender_id, receiver_id, gold_coins_sent, diamond_coins_received, transaction_type, room_id, description, created_at FROM coin_transactions WHERE (sender_id = {$userId} OR receiver_id = {$userId}) AND transaction_type != 'diamond_to_gold_exchange' ORDER BY id DESC LIMIT {$limit}");
        if ($r) while ($x = $r->fetch_assoc()) {
            $isSender = ((int)$x['sender_id'] === $userId);
            $isSelf = ((int)$x['sender_id'] === (int)$x['receiver_id']);

            if ($isSender && !$isSelf) {
                $curr = 'gold';
                $amt = (float)$x['gold_coins_sent'];
                $dir = 'out';
            } else {
                $dir = 'in';
                if ((float)$x['diamond_coins_received'] > 0 && (float)$x['gold_coins_sent'] <= 0) {
                    $curr = 'diamond';
                    $amt = (float)$x['diamond_coins_received'];
                } elseif ((float)$x['gold_coins_sent'] > 0 && (float)$x['diamond_coins_received'] <= 0) {
                    $curr = 'gold';
                    $amt = (float)$x['gold_coins_sent'];
                } else {
                    $curr = (float)$x['diamond_coins_received'] > 0 ? 'diamond' : 'gold';
                    $amt = (float)$x['diamond_coins_received'] > 0 ? (float)$x['diamond_coins_received'] : (float)$x['gold_coins_sent'];
                }
            }
            if ($filterCurrency !== 'all' && $filterCurrency !== $curr) continue;

            $srcLabel = 'Gifting & Room Rewards';
            if (strpos($x['transaction_type'], 'ranking') !== false) $srcLabel = 'Platform Ranking Prize';
            elseif (strpos($x['transaction_type'], 'seat') !== false) $srcLabel = 'Seat Time Reward';
            elseif (strpos($x['transaction_type'], 'merchant') !== false) $srcLabel = 'Merchant Purchase';
            elseif (strpos($x['transaction_type'], 'withdrawal') !== false) $srcLabel = 'Withdrawal Seller Credit';
            elseif (strpos($x['transaction_type'], 'red_envelope') !== false) $srcLabel = 'Red Envelope';
            elseif ($x['transaction_type'] === 'lucky_gift_split') $srcLabel = 'Lucky Gift Share';

            $actor = $isSender ? 'User #' . $userId : ($x['sender_id'] > 0 ? 'Counterparty #' . $x['sender_id'] : 'System Server');
            $related = (string)($isSender ? $x['receiver_id'] : $x['sender_id']);

            $allTx[] = [
                'transaction_id' => 'CTX-' . $x['id'],
                'account_id' => $userId,
                'source' => 'coin_transactions',
                'source_label' => $srcLabel,
                'transaction_type' => $x['transaction_type'],
                'currency_type' => $curr,
                'amount' => $amt,
                'direction' => $dir,
                'timestamp' => $x['created_at'],
                'reference' => 'CTX-TX-' . $x['id'],
                'actor' => $actor,
                'related_id' => $related,
                'description' => $x['description'] ?: ($srcLabel . ' (ID #' . $x['id'] . ')')
            ];
        }
    }

    // 5. Game Transactions (game_transactions)
    if ($filterSource === 'all' || $filterSource === 'game') {
        $r = $db->query("SELECT id, order_id, game_id, round_id, coins_change, type, new_balance, created_at FROM game_transactions WHERE user_id = {$userId} ORDER BY id DESC LIMIT {$limit}");
        if ($r) while ($x = $r->fetch_assoc()) {
            if ($filterCurrency !== 'all' && $filterCurrency !== 'gold') continue;
            $amt = (float)abs($x['coins_change']);
            $isWin = ($x['type'] === 'win' || $x['coins_change'] > 0);
            $allTx[] = [
                'transaction_id' => 'GAME-' . $x['id'],
                'account_id' => $userId,
                'source' => 'game_transactions',
                'source_label' => 'Gaming Activity (' . ($isWin ? 'Win' : 'Bet') . ')',
                'transaction_type' => $isWin ? 'game_win' : 'game_bet',
                'currency_type' => 'gold',
                'amount' => $amt,
                'direction' => $isWin ? 'in' : 'out',
                'updated_balance' => [
                    'gold' => (float)$x['new_balance']
                ],
                'timestamp' => $x['created_at'],
                'reference' => $x['order_id'],
                'actor' => 'Game Provider (Game #' . $x['game_id'] . ')',
                'related_id' => (string)$x['round_id'],
                'description' => "Round #{$x['round_id']} " . ($isWin ? 'Payout' : 'Wager') . " in Game #{$x['game_id']}"
            ];
        }
    }

    // 6. Google Play Recharges (play_iap_orders)
    if ($filterSource === 'all' || $filterSource === 'recharge') {
        $r = $db->query("SELECT id, product_id, order_id, coins_credited, status, created_at FROM play_iap_orders WHERE user_id = {$userId} ORDER BY id DESC LIMIT {$limit}");
        if ($r) while ($x = $r->fetch_assoc()) {
            if ($filterCurrency !== 'all' && $filterCurrency !== 'gold') continue;
            $allTx[] = [
                'transaction_id' => 'IAP-' . $x['id'],
                'account_id' => $userId,
                'source' => 'play_iap_orders',
                'source_label' => 'Official Google Play Recharge',
                'transaction_type' => 'in_app_purchase',
                'currency_type' => 'gold',
                'amount' => (float)$x['coins_credited'],
                'direction' => 'in',
                'timestamp' => $x['created_at'],
                'reference' => $x['order_id'] ?: ('IAP-TX-' . $x['id']),
                'actor' => 'Google Play Billing API',
                'related_id' => (string)$x['product_id'],
                'description' => "Recharge package: {$x['product_id']} ({$x['coins_credited']} coins, status: {$x['status']})"
            ];
        }
    }

    // 7. Withdrawals (withdrawal_requests)
    if ($filterSource === 'all' || $filterSource === 'withdrawal') {
        $r = $db->query("SELECT id, amount, diamond_amount, currency, status, created_at, processed_at FROM withdrawal_requests WHERE user_id = {$userId} ORDER BY id DESC LIMIT {$limit}");
        if ($r) while ($x = $r->fetch_assoc()) {
            if ($filterCurrency !== 'all' && $filterCurrency !== 'diamond') continue;
            $allTx[] = [
                'transaction_id' => 'WITH-' . $x['id'],
                'account_id' => $userId,
                'source' => 'withdrawal_requests',
                'source_label' => 'Diamond Withdrawal / Cashout',
                'transaction_type' => 'withdrawal',
                'currency_type' => 'diamond',
                'amount' => (float)$x['diamond_amount'],
                'direction' => 'out',
                'timestamp' => $x['created_at'],
                'reference' => 'WITHDRAWAL-#' . $x['id'],
                'actor' => 'Payment Finance Team',
                'related_id' => (string)$x['id'],
                'description' => "Cashout request of {$x['diamond_amount']} diamonds ({$x['amount']} {$x['currency']}, status: {$x['status']})"
            ];
        }
    }

    // Sort combined transactions chronologically descending
    usort($allTx, function($a, $b) {
        return strcmp($b['timestamp'], $a['timestamp']);
    });

    $totalCount = count($allTx);
    $pagedTx = array_slice($allTx, $offset, $limit);

    echo json_encode([
        'ok' => true,
        'server' => [
            'host' => (string)($_SERVER['HTTP_HOST'] ?? ''),
            'db_host' => (string)$host,
            'db_name' => (string)$dbn,
        ],
        'user_id' => $userId,
        'total_count' => $totalCount,
        'limit' => $limit,
        'offset' => $offset,
        'transactions' => $pagedTx
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    exit;
}

echo json_encode(['ok' => false, 'error' => "Unknown action '{$action}'"]);
