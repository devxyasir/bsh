<?php
/* one-shot game finance writer with a small web UI — deletes itself after running */
$KEY = '__TOOL_KEY__';
@set_time_limit(0);
error_reporting(0);

$JSON_MODE = ((($_POST['format'] ?? $_GET['format'] ?? '') === 'json'));
if ($JSON_MODE) header('Content-Type: application/json');

function h($s) { return htmlspecialchars((string)$s, ENT_QUOTES); }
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
    $r = $db->query("SELECT id, name, icon FROM hiveplay_games WHERE enabled=1 ORDER BY sort_order, name LIMIT 300");
    if ($r) while ($x = $r->fetch_assoc()) $games[] = $x;
    ?><!doctype html><html><head><meta charset="utf-8"><title>Game coins</title>
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <style>
    :root{--bg:#0f1419;--panel:#161c24;--line:#27313d;--text:#e6edf3;--muted:#8b98a5;--accent:#58a6ff}
    *{box-sizing:border-box}
    html{-webkit-text-size-adjust:100%}
    body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,Segoe UI,Roboto,sans-serif;padding:16px;padding-left:max(16px,env(safe-area-inset-left));padding-right:max(16px,env(safe-area-inset-right));padding-bottom:max(16px,env(safe-area-inset-bottom));overflow-x:hidden}
    .wrap{max-width:980px;margin:0 auto}
    h1{font-size:clamp(1.15rem,4vw,1.35rem);line-height:1.25;margin:0 0 6px}
    p.muted{color:var(--muted);margin:0 0 16px;max-width:75ch}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:12px}
    label{display:block;font-size:12px;color:var(--muted);margin-bottom:4px}
    input,button,select{font:inherit;font-size:16px;background:#0d1117;color:var(--text);border:1px solid var(--line);border-radius:8px;padding:11px 12px;min-height:44px;width:100%}
    button{background:var(--accent);color:#06121f;border:0;font-weight:700;cursor:pointer}
    button.secondary{background:#22303d;color:var(--text)}
    #games{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,200px),1fr));gap:6px;max-height:min(48vh,320px);overflow:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--line);border-radius:10px;padding:10px;margin-top:6px}
    .g{display:flex;align-items:center;gap:8px;font-size:13px;padding:8px;border-radius:6px;min-width:0;min-height:44px;line-height:1.3}
    .g:hover{background:#1b2530}
    .g input{width:20px;height:20px;flex:0 0 auto;accent-color:var(--accent)}
    .g img{width:22px;height:22px;flex:0 0 auto;border-radius:4px;object-fit:cover;background:#222}
    .g span{min-width:0;overflow-wrap:anywhere}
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
    <p class="muted">Builds a live-consistent win/loss history (bets, results, room presence, ~30s pacing), credits the coins and pushes the real winner banner over the WebSocket, then deletes this file.</p>
    <form method="post">
    <div class="grid">
      <div><label>User id</label><input name="uid" inputmode="numeric" placeholder="90073882" required></div>
      <div><label id="amountLabel">Coins to earn (net)</label><input name="amount" id="amount" inputmode="numeric" placeholder="1000000" required></div>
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
      <img src="<?=h($g['icon'])?>" loading="lazy" alt=""><span><?=h($g['name'])?> · <?=h($g['id'])?></span></label>
    <?php endforeach; ?>
    </div>
    <div id="singleWrap" style="display:none;margin-top:14px;border-top:1px solid #27313d;padding-top:12px">
      <div class="grid">
        <div><label>Game for the single bet</label>
          <select name="game_id">
          <?php foreach ($games as $g): ?><option value="<?=h($g['id'])?>"><?=h($g['name'])?> · <?=h($g['id'])?></option><?php endforeach; ?>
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
    <p class="hint">The account must already have game coins; the history starts from its current balance. One banner is always pushed (falls back to the biggest win if no win passes the app's 50,000 rule).</p>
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
$cfgTxt = @file_get_contents(dirname(__DIR__) . '/config.php');
$g = function ($names) use ($cfgTxt) {
    foreach ((array)$names as $n) {
        if (preg_match('/\$' . $n . '\s*=\s*[\'"]([^\'"]*)[\'"]/i', (string)$cfgTxt, $m)) return $m[1];
    }
    return null;
};
$host = $g(['host']); $user = $g(['user']); $pass = $g(['pass']); $dbn = $g(['db']);
$db = @new mysqli($host, $user, (string)$pass, $dbn);
if ($db->connect_error) out(['ok' => false, 'error' => 'db connect failed']);
$db->set_charset('utf8mb4');

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') render_form($db, $KEY);

if (!hash_equals($KEY, (string)($_POST['key'] ?? ''))) out(['ok' => false, 'error' => 'bad key']);
$uid    = (int)($_POST['uid'] ?? 0);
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

if (isset($_POST['games']) && is_array($_POST['games'])) {
    $games = [];
    $ids = array_values(array_filter(array_map('strval', $_POST['games'])));
    if ($ids) {
        $in = implode(',', array_map(function ($x) use ($db) { return "'" . $db->real_escape_string($x) . "'"; }, $ids));
        $gr = $db->query("SELECT id, name, icon FROM hiveplay_games WHERE id IN ($in)");
        if ($gr) while ($x = $gr->fetch_assoc()) $games[] = ['id' => (string)$x['id'], 'name' => $x['name'], 'image' => $x['icon']];
    }
} else {
    $games = json_decode((string)($_POST['games'] ?? '[]'), true);
}
if ($uid <= 0 || $amount <= 0 || ($mode !== 'single' && (!is_array($games) || !count($games)))) out(['ok' => false, 'error' => $mode === 'single' ? 'user id, amount and a game are required' : 'user id, amount and at least one game are required']);

$u = null;
$r = $db->query('SELECT id,name,username,country,profile_url,gold_coins,game_winning_current_coins,game_winning_lifetime_coins,game_winning_level FROM users WHERE id=' . $uid . ' LIMIT 1');
if ($r) $u = $r->fetch_assoc();
if (!$u) out(['ok' => false, 'error' => 'user not found']);

$start = (int)$u['game_winning_current_coins'];

/* ---- column limits (works on both int and bigint schemas) ---- */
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
    $gidReq = (string)($_POST['game_id'] ?? '');
    $gr = $db->query("SELECT id, name, icon FROM hiveplay_games WHERE (id = '" . $db->real_escape_string($gidReq) . "' OR engame_id = '" . $db->real_escape_string($gidReq) . "') LIMIT 1");
    if (!$gr || !$gr->num_rows) out(['ok' => false, 'error' => 'game not found']);
    $grow = $gr->fetch_assoc();
    $games = [['id' => (string)$grow['id'], 'name' => $grow['name'], 'image' => $grow['icon']]];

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
/* ---- plan ---- */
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
/* keep every win at least MIN_WIN gross: fewer wins for small runs */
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

/* one high win for a banner */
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

/* exact gross total */
$sum = array_sum($wins);
if ($sum !== $grossTotal) {
    $wins[0] += $grossTotal - $sum;
    if ($wins[0] < $MIN_WIN && $winCount > 1) {
        $need = $MIN_WIN - $wins[0]; $wins[0] = $MIN_WIN;
        $wins[1] = max($MIN_WIN, $wins[1] - $need);
    }
}

/* exact net target */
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

/* interleave */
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

/* absorb the rounding residual without creating a negative win */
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

/* ---- room context (played inside a room) ---- */
$room = null;
if ($roomId > 0) {
    $r = $db->query('SELECT id,name,creator_id FROM rooms WHERE id=' . $roomId . ' LIMIT 1');
    $room = $r ? $r->fetch_assoc() : null;
    if (!$room) out(['ok' => false, 'error' => 'room ' . $roomId . ' not found']);
}

if ($dry) {
    out([
        'ok' => true, 'dry' => true, 'mode' => $mode, 'user_id' => $uid, 'amount' => $mode === 'single' ? ($bal - $start) : $amount,
        'game_balance_start' => $start, 'game_balance_end' => $start + $amount,
        'rounds' => count($rows),
        'wins' => array_sum(array_map(fn($r) => $r['type'] === 'win' ? 1 : 0, $rows)),
        'losses' => array_sum(array_map(fn($r) => $r['type'] === 'consume' ? 1 : 0, $rows)),
        'room_id' => $roomId, 'room_name' => $room['name'] ?? null,
        'banners_planned' => array_sum(array_map(fn($r) => ($r['type'] === 'win' && $r['net'] >= 50000) ? 1 : 0, $rows)),
        'plan' => $rows,
    ]);
}

/* ---- write ---- */
$hiveTx = false;
$ht = $db->query("SHOW TABLES LIKE 'hiveplay_transactions'");
if ($ht && $ht->num_rows) $hiveTx = true;
$db->begin_transaction();
try {
    $t = time();
    $banners = 0;
    $winsNet = 0;
    $winList = [];
    $cursor = $t - count($rows) * 45;
    foreach ($rows as $i => $p) {
        $gm = $games[$i % count($games)];
        $gid = (string)$gm['id'];
        $gname = (string)$gm['name'];
        $gimg = (string)($gm['image'] ?? '');
        $cursor += mt_rand(25, 45);
        $created = date('Y-m-d H:i:s', $cursor);
        $round = '75' . random_int(10000000000000000, 99999999999999999);
        $order = '75' . random_int(10000000000000000, 99999999999999999);
        $betOrder = '75' . random_int(10000000000000000, 99999999999999999);
        $type = $p['type'] === 'win' ? 'win' : 'consume';

        /* ---- stake for this round ---- */
        $stake = 0;
        if ($p['before'] > 0) {
            if ($p['type'] === 'win') {
                $stake = max(1000, (int)(round($p['net'] * mt_rand(30, 120) / 1000 / 1000) * 1000));
                $stake = min($stake, (int)max(0, $p['before'] - 1000));
            } else {
                $stake = min((int)$p['gross'], (int)$p['before']);
            }
        }
        $payout = $p['type'] === 'win' ? $p['net'] + $stake : 0;
        /* provider records store the GROSS payout here (not net); game_transactions keeps the net */
        $winCoins = $p['type'] === 'win' ? (int)$payout : 0;
        $afterBet = $p['before'] - $stake;

        /* ---- provider rows: the actual bet + settle ---- */
        if ($hiveTx && $stake > 0) {
            $roomStr = (string)$roomId;
            $bmsg = 'bet';
            $neg = -$stake;
            $st = $db->prepare('INSERT INTO hiveplay_transactions (order_id,user_id,game_id,currency_diff,diff_msg,room_id,game_round_id,balance_after,payload,created_at,client_balance_after) VALUES (?,?,?,?,?,?,?,?,NULL,?,?)');
            $st->bind_param('sisisssisi', $betOrder, $uid, $gid, $neg, $bmsg, $roomStr, $round, $afterBet, $created, $afterBet);
            $st->execute();

            if ($p['type'] === 'win') {
                $rmsg = 'bandergame_result';
                $gap = mt_rand(5, 25);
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
            $cc = 'PK';
            $st = $db->prepare('INSERT INTO game_match_wins (event_key,provider,user_id,country_code,game_id,round_id,order_id,win_coins,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
            $prov = 'hiveplay';
            $st->bind_param('ssissssis', $ek, $prov, $uid, $cc, $gid, $round, $order, $winCoins, $created);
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
                'gid' => $gid, 'gname' => $gname, 'gimg' => $gimg, 'payout' => $winCoins,
                'order' => $order, 'round' => $round, 'at' => isset($resAt) ? $resAt : $created,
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
        $sess = bin2hex(random_bytes(16));
        $gid0 = (string)$gm0['id']; $gn0 = (string)$gm0['name']; $gi0 = (string)($gm0['image'] ?? '');
        $startAt = date('Y-m-d H:i:s', $t - count($rows) * 45 - 120);
        $uname = (string)($u['name'] ?: $u['username']);

        $ex = $db->query('SELECT id FROM room_active_games WHERE room_id=' . $roomId . ' LIMIT 1');
        if ($ex && $ex->num_rows) {
            $rid = (int)$ex->fetch_assoc()['id'];
            $st = $db->prepare('UPDATE room_active_games SET provider=?, game_id=?, game_name=?, game_icon_url=?, session_id=?, player_count=1, started_at=?, updated_at=? WHERE id=?');
            $p0 = 'hiveplay';
            $st->bind_param('sssssssi', $p0, $gid0, $gn0, $gi0, $sess, $startAt, $startAt, $rid);
            $st->execute();
        } else {
            $st = $db->prepare('INSERT INTO room_active_games (room_id,provider,game_id,game_name,game_icon_url,session_id,player_count,started_at,updated_at) VALUES (?,?,?,?,?,?,1,?,?)');
            $p0 = 'hiveplay';
            $st->bind_param('isssssss', $roomId, $p0, $gid0, $gn0, $gi0, $sess, $startAt, $startAt);
            $st->execute();
        }

        /* participant row */
        $ex = $db->query('SELECT id FROM room_participants WHERE room_id=' . $roomId . ' AND user_id=' . $uid . ' LIMIT 1');
        if (!($ex && $ex->num_rows)) {
            $st = $db->prepare('INSERT INTO room_participants (room_id,user_id,is_host,is_admin,joined_at) VALUES (?,?,0,0,?)');
            $st->bind_param('iis', $roomId, $uid, $startAt);
            $st->execute();
        }

        /* seat */
        $seat = 0;
        $ex = $db->query('SELECT id, seat_number FROM room_seats WHERE room_id=' . $roomId . ' AND is_occupied=0 ORDER BY seat_number LIMIT 1');
        if ($ex && ($srow = $ex->fetch_assoc())) {
            $seat = (int)$srow['seat_number'];
            $st = $db->prepare('UPDATE room_seats SET user_id=?, is_occupied=1, occupied_at=?, updated_at=? WHERE id=?');
            $sid = (int)$srow['id'];
            $st->bind_param('issi', $uid, $startAt, $startAt, $sid);
            $st->execute();
        }

        /* presence */
        $st = $db->prepare('INSERT INTO user_room_presence (user_id,current_room_id,is_in_room,is_seated,seat_number,updated_at) VALUES (?,?,1,1,?,?) ON DUPLICATE KEY UPDATE current_room_id=VALUES(current_room_id), is_in_room=1, is_seated=1, seat_number=VALUES(seat_number), updated_at=VALUES(updated_at)');
        $st->bind_param('iiis', $uid, $roomId, $seat, $startAt);
        $st->execute();

        /* room chat lines */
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

    $db->commit();

    /* live winner banner through the app's own helper (DB + websocket push) */
    $helperPath = dirname(__DIR__) . '/game_win_helper.php';
    $helperOk = false;
    if (is_file($helperPath)) {
        require_once $helperPath;
        $helperOk = function_exists('game_win_push_event');
    }

    if ($bannerMode !== 'off' && $bannerMax > 0 && $winList) {
        $bySize = $winList;
        usort($bySize, function ($a, $b) { return $b['payout'] <=> $a['payout']; });

        $selected = [];
        if ($bannerMode === 'auto') {
            foreach ($winList as $w) if ($w['payout'] >= 50000) $selected[] = $w;
            if (!$selected) $selected[] = $bySize[0];             /* fallback: biggest win */
        } elseif ($bannerPick === 'all') {
            $selected = $winList;
        } elseif ($bannerPick === 'first') {
            $selected[] = $winList[0];
        } else {
            $selected = $bySize;                                    /* biggest first */
        }
        $selected = array_slice($selected, 0, $bannerMax);

        foreach ($selected as $a) {
            if ($a['payout'] >= 50000 && function_exists('game_win_process_qualified_win')) {
                $res = game_win_process_qualified_win(
                    $db, $uid, $a['gid'], (int)$a['payout'], $a['order'], $a['round'],
                    $a['gname'], $roomId > 0 ? $roomId : null, $a['gimg']
                );
                if (!empty($res['qualified'])) {
                    $banners++;
                    if (!empty($res['announcement_id']) && !empty($a['at'])) {
                        $st = $db->prepare('UPDATE game_win_announcements SET created_at = ? WHERE id = ?');
                        $annIdd = (int)$res['announcement_id'];
                        $st->bind_param('si', $a['at'], $annIdd);
                        $st->execute();
                    }
                }
                continue;
            }

            /* below the app's 50k rule: keep the record and push the banner manually */
            if (!$helperOk || !function_exists('game_win_build_announcement_payload')) continue;
            $rawCountry = (string)($u['country'] ?? '');
            $ccCode = function_exists('game_win_normalize_country') ? game_win_normalize_country($rawCountry) : 'PK';
            if ($ccCode === '') $ccCode = 'PK';
            $label = function_exists('game_win_country_label') ? game_win_country_label($ccCode) : 'Pakistan';
            $uName = (string)($u['name'] ?: $u['username']);
            $uProf = (string)($u['profile_url'] ?? '');
            $st = $db->prepare('INSERT INTO game_win_announcements (user_id,user_name,profile_url,country,country_code,game_id,game_name,game_image,win_coins,round_id,order_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
            $st->bind_param('isssssssisss', $uid, $uName, $uProf, $label, $ccCode, $a['gid'], $a['gname'], $a['gimg'], $a['payout'], $a['round'], $a['order'], $a['at']);
            $st->execute();
            $payload = game_win_build_announcement_payload([
                'user_id' => (string)$uid,
                'user_name' => $uName,
                'profile_url' => $uProf,
                'country' => $label,
                'country_code' => $ccCode,
                'game_id' => $a['gid'],
                'game_name' => $a['gname'],
                'game_image' => $a['gimg'],
                'win_coins' => (int)$a['payout'],
                'order_id' => $a['order'],
                'round_id' => $a['round'],
                'created_at' => $a['at'],
            ]);
            if (game_win_push_event('game_win:announcement', $payload, $ccCode)) $banners++;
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
    @unlink(__FILE__);
    $result['deleted'] = !file_exists(__FILE__);
    out($result);
} catch (Throwable $e) {
    $db->rollback();
    @unlink(__FILE__);
    out(['ok' => false, 'error' => 'write failed: ' . $e->getMessage(), 'deleted' => !file_exists(__FILE__)]);
}
