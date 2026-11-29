/* ============================================================
   Game winning banner - sends a real game win through the bridge:
   gross win -> platform cut -> net credited to the player, with
   game_match_wins + game_win_announcements + level ledger + log.
   ============================================================ */

const GWB = { games: { leadercc: [], hiveplay: [] }, user: null, logs: [], busy: false };

function gwbH(s) { return esc(s == null ? '' : String(s)); }
function gwbDom(id) { const el = document.getElementById(id); return el ? el.value : ''; }
function gwbVal(id) { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
function gwbNum(id, fb) { const n = Number(gwbVal(id)); return Number.isFinite(n) ? n : fb; }
function gwbFmt(n) { return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function gwbDomain() {
  const el = document.getElementById('gw_domain');
  if (el && el.value) return el.value;
  if (window.DBA && DBA.domain) return DBA.domain;
  return 'bigstar';
}
async function gwbCall(action, payload) {
  const r = await fetch('/api/dbadmin/call', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain: gwbDomain(), action, payload: payload || {} }),
  });
  const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON' }));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}
function gwbOut(kind, html) {
  const el = document.getElementById('gw_out');
  if (el) el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}

function gwbCard() {
  const el = document.createElement('div');
  el.className = 'card';
  el.id = 'game_win_card';
  el.innerHTML =
    '<h3><span class="card-title-left">Game winning banner · send win</span> <span class="chip warn">credits real coins</span></h3>' +
    '<p class="desc">Records a real game win: gross win, official platform cut, net credited to the player. ' +
    'Writes <code>game_match_wins</code>, <code>game_win_announcements</code>, the game level ledger and ' +
    '<code>game_win_admin_logs</code>. Type <code>SEND</code> to confirm.</p>' +

    '<div class="row">' +
      '<div><label>Domain</label><select id="gw_domain" onchange="gwbSetDomain()">' +
        '<option value="bigstar">Big Star</option><option value="fairy">Fairy Star</option>' +
      '</select></div>' +
      '<div><label>Player user_id</label><input id="gw_uid" placeholder="60080090" onkeydown="if(event.key===\'Enter\')gwbLoadUser()"></div>' +
      '<div style="display:flex;align-items:flex-end;gap:8px;"><button class="secondary" onclick="gwbLoadUser()">Load player</button></div>' +
      '<div><label>Admin id (actor)</label><input id="gw_admin" value="4"></div>' +
    '</div>' +
    '<div id="gw_user" class="out"><span class="log">Load a player to see their country, gold and game level.</span></div>' +

    '<div class="row">' +
      '<div><label>Provider</label><select id="gw_provider" onchange="gwbFillGames()">' +
        '<option value="leadercc">leadercc</option><option value="hiveplay">hiveplay</option>' +
      '</select></div>' +
      '<div><label>Game (name · id)</label><select id="gw_game" onchange="gwbPreview()"><option value="">Loading games…</option></select></div>' +
    '</div>' +
    '<div class="row">' +
      '<div><label>Win coins (gross)</label><input id="gw_coins" placeholder="1000000" oninput="gwbPreview()"></div>' +
      '<div><label>Platform cut %</label><input id="gw_fee" value="10" oninput="gwbPreview()"></div>' +
      '<div><label>Confirm</label><input id="gw_confirm" placeholder="type SEND"></div>' +
      '<div style="display:flex;align-items:flex-end;gap:8px;"><button onclick="gwbSend()">Send win</button>' +
      '<button class="secondary" onclick="gwbLoadGames()">Reload games</button></div>' +
    '</div>' +
    '<div id="gw_preview" class="out"><span class="log">Gross, platform cut and net will show here.</span></div>' +
    '<div id="gw_out" class="out"></div>' +

    '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px;">' +
      '<b>Recent sent wins</b><button class="secondary" onclick="gwbLoadLogs()">Refresh</button>' +
    '</div>' +
    '<div id="gw_logs" class="table-container" style="max-height:320px;"><div class="empty" style="border:0;">No wins sent yet.</div></div>';
  return el;
}

async function gwbLoadGames() {
  const sel = document.getElementById('gw_game');
  if (!sel) return;
  sel.innerHTML = '<option value="">Loading games…</option>';
  try {
    const d = await gwbCall('games_list');
    GWB.games = d.data || { leadercc: [], hiveplay: [] };
    gwbFillGames();
  } catch (e) {
    sel.innerHTML = '<option value="">Games failed: ' + gwbH(e.message) + '</option>';
  }
}

function gwbFillGames() {
  const provider = gwbDom('gw_provider') || 'leadercc';
  const list = (GWB.games && GWB.games[provider]) || [];
  const sel = document.getElementById('gw_game');
  if (!sel) return;
  if (!list.length) {
    sel.innerHTML = '<option value="">No games for ' + gwbH(provider) + '</option>';
    return;
  }
  sel.innerHTML = list.map((g, i) =>
    '<option value="' + i + '">' + gwbH(g.name) + ' · #' + gwbH(g.game_id) + '</option>'
  ).join('');
  gwbPreview();
}

function gwbPick() {
  const provider = gwbDom('gw_provider') || 'leadercc';
  const list = (GWB.games && GWB.games[provider]) || [];
  const idx = Number(gwbVal('gw_game'));
  return Number.isInteger(idx) && list[idx] ? list[idx] : null;
}

function gwbPreview() {
  const el = document.getElementById('gw_preview');
  if (!el) return;
  const gross = gwbNum('gw_coins', 0);
  const pct = Math.max(0, Math.min(100, gwbNum('gw_fee', 0)));
  const g = gwbPick();
  if (!gross || !g) {
    el.innerHTML = '<span class="log">Pick a game and enter the gross win to preview the platform cut.</span>';
    return;
  }
  const feeAmt = Math.round(gross * pct / 100 * 100) / 100;
  const net = Math.round((gross - feeAmt) * 100) / 100;
  el.innerHTML = '<div class="status info"><span class="dot"></span>' +
    '<b>' + gwbH(g.name) + '</b> · #' + gwbH(g.game_id) + ' (' + gwbH(g.provider) + ')<br>' +
    'Gross win <b>' + gwbFmt(gross) + '</b> · platform cut <b>' + pct + '% = ' + gwbFmt(feeAmt) + '</b> · ' +
    'net to player <b>' + gwbFmt(net) + '</b>' +
    (gross >= 50000 ? ' · banner announcement: yes' : ' · banner announcement: no (min 50,000)') + '</div>';
}

async function gwbLoadUser() {
  const uid = gwbVal('gw_uid');
  const box = document.getElementById('gw_user');
  if (!uid) { if (box) box.innerHTML = '<span class="log">Enter a user id.</span>'; return; }
  box.innerHTML = '<span class="log">Loading…</span>';
  try {
    const d = await gwbCall('user_bundle', { user_id: uid });
    const b = d.data || {};
    GWB.user = b.user || null;
    if (!GWB.user) throw new Error('user not found');
    const u = GWB.user;
    const lv = b.levels || {};
    box.innerHTML = '<div class="status ok"><span class="dot"></span>' +
      '<b>#' + gwbH(u.id) + ' · ' + gwbH(u.name || u.username) + '</b> · ' + gwbH(u.country || 'no country') +
      '<br>Gold <b>' + gwbFmt(u.gold_coins) + '</b> · game level <b>' + gwbH(u.game_winning_level || 0) + '</b>' +
      ' · lifetime ' + gwbFmt(u.game_winning_lifetime_coins || 0) +
      '<br>Wealth L' + gwbH(lv.sending_level || 0) + ' · Charm L' + gwbH(lv.receiving_level || 0) + '</div>';
    gwbPreview();
  } catch (e) {
    GWB.user = null;
    box.innerHTML = '<div class="status bad"><span class="dot"></span>' + gwbH(e.message) + '</div>';
  }
}

async function gwbSend() {
  if (GWB.busy) return;
  const uid = gwbVal('gw_uid');
  const g = gwbPick();
  const gross = gwbNum('gw_coins', 0);
  const pct = Math.max(0, Math.min(100, gwbNum('gw_fee', 0)));
  if (gwbVal('gw_confirm').toUpperCase() !== 'SEND') {
    gwbOut('warn', 'Type <b>SEND</b> in the confirm box first.');
    return;
  }
  if (!uid || !g || gross <= 0) {
    gwbOut('warn', 'Player, game and win coins are required.');
    return;
  }
  GWB.busy = true;
  gwbOut('info', 'Sending win…');
  try {
    const d = await gwbCall('game_win_send', {
      user_id: Number(uid),
      provider: g.provider,
      game_id: g.game_id,
      game_name: g.name,
      game_image: g.image,
      win_coins: gross,
      fee_percent: pct,
      admin_id: Number(gwbVal('gw_admin') || 0),
    });
    const r = d.data || {};
    gwbOut('ok', '<b>Sent.</b> ' + gwbH(r.user_name) + ' won <b>' + gwbFmt(r.win_coins) + '</b> in ' +
      gwbH(r.game_name) + ' · platform cut <b>' + gwbFmt(r.fee_coins) + '</b> · net credited <b>' + gwbFmt(r.net_coins) + '</b>' +
      '<br>order <code>' + gwbH(r.order_id) + '</code> · round ' + gwbH(r.round_id) +
      ' · level ' + gwbH(r.level_before) + ' → ' + gwbH(r.level_after) +
      ' · gold now ' + gwbFmt(r.gold_after) +
      (r.announcement_id ? ' · banner #' + gwbH(r.announcement_id) : ' · no banner (below 50k or no country)'));
    document.getElementById('gw_confirm').value = '';
    gwbLoadUser();
    gwbLoadLogs();
  } catch (e) {
    gwbOut('bad', gwbH(e.message));
  } finally {
    GWB.busy = false;
  }
}

async function gwbLoadLogs() {
  const box = document.getElementById('gw_logs');
  if (!box) return;
  try {
    const d = await gwbCall('game_win_logs', { limit: 25 });
    GWB.logs = d.data || [];
    if (!GWB.logs.length) {
      box.innerHTML = '<div class="empty" style="border:0;">No wins sent yet.</div>';
      return;
    }
    box.innerHTML = '<table><thead><tr><th>ID</th><th>Player</th><th>Game</th><th>Gross</th><th>Cut</th><th>Net</th><th>Level</th><th>Order</th><th>At</th></tr></thead><tbody>' +
      GWB.logs.map(r => '<tr>' +
        '<td>' + gwbH(r.id) + '</td>' +
        '<td>#' + gwbH(r.user_id) + '</td>' +
        '<td>' + gwbH(r.game_name) + ' <span class="log">#' + gwbH(r.game_id) + '</span></td>' +
        '<td>' + gwbFmt(r.win_coins) + '</td>' +
        '<td>' + gwbH(r.fee_percent) + '%<br><span class="log">' + gwbFmt(r.fee_coins) + '</span></td>' +
        '<td>' + gwbFmt(r.net_coins) + '</td>' +
        '<td>' + gwbH(r.level_before) + ' → ' + gwbH(r.level_after) + '</td>' +
        '<td class="log">' + gwbH(r.order_id) + '</td>' +
        '<td class="log">' + gwbH(r.created_at) + '</td>' +
      '</tr>').join('') + '</tbody></table>';
  } catch (e) {
    box.innerHTML = '<div class="status bad"><span class="dot"></span>' + gwbH(e.message) + '</div>';
  }
}

function gwbSetDomain() {
  GWB.games = { leadercc: [], hiveplay: [] };
  GWB.user = null;
  const box = document.getElementById('gw_user');
  if (box) box.innerHTML = '<span class="log">Domain changed. Load a player.</span>';
  gwbLoadGames();
  gwbLoadLogs();
}

function gwbMount() {
  const view = document.getElementById('view_dbadmin');
  if (!view || document.getElementById('game_win_card')) return;
  const cards = view.querySelector('.cards');
  if (!cards) return;
  cards.appendChild(gwbCard());
  const dom = document.getElementById('gw_domain');
  if (dom && window.DBA && DBA.domain && dom.querySelector('option[value="' + DBA.domain + '"]')) dom.value = DBA.domain;
  gwbLoadGames();
  gwbLoadLogs();
  if (typeof buildSubtabs === 'function') setTimeout(() => buildSubtabs(view), 80);
}

const gwbTick = setInterval(() => {
  if (document.getElementById('game_win_card')) { clearInterval(gwbTick); return; }
  gwbMount();
}, 500);
