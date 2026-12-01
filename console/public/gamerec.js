/* ============================================================
   Record Game - one round at a time, or a full day of rounds.
   Same write path as the app's game settle/sync logic:
   game_transactions, game_match_wins, game_win_admin_logs,
   game_win_announcements, game_winning_level_ledger, game_reports,
   game_scores and the gold wallet.
   ============================================================ */

const GREC = {
  domain: 'bigstar',
  user: null,
  games: [],
  loadedFor: '',
  busy: false,
};

function grEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function grVal(id) {
  const el = document.getElementById(id);
  return el ? String(el.value == null ? '' : el.value).trim() : '';
}
function grNum(id, fallback) {
  const v = grVal(id);
  const n = Number(v);
  return v !== '' && Number.isFinite(n) ? n : fallback;
}
function grFmt(n) {
  return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}
function grNowLocal() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function grDomainOptions() {
  if (typeof dbaDomainOptions === 'function') return dbaDomainOptions(GREC.domain);
  return ['bigstar', 'fairy', 'king', 'sukoon']
    .map((k) => '<option value="' + k + '"' + (k === GREC.domain ? ' selected' : '') + '>' + k + '</option>').join('');
}

function grView() {
  return `
  <div class="view" id="view_gamerec">
    <h2>Record Game</h2>
    <p class="sub">Write one real game round (with its own round id) or a full day of rounds. Every write updates the
    game transaction, match wins, admin log, win ledger, room report, game score and the gold wallet together.</p>

    <div class="card">
      <h3><span class="card-title-left">Target account</span> <span class="chip info">rounds use this</span></h3>
      <p class="desc">Pick the domain and user, load the account, then choose the exact game and round below.</p>
      <div class="row">
        <div><label>Domain</label><select id="grec_domain" onchange="grecSetDomain()">${grDomainOptions()}</select></div>
        <div><label>User id</label><input id="grec_uid" inputmode="numeric" placeholder="90073882"
          onkeydown="if(event.key==='Enter')grecLoadTarget()"></div>
        <div style="display:flex;align-items:flex-end;gap:8px;">
          <button onclick="grecLoadTarget()">Load account</button>
          <button class="secondary" onclick="grecReloadGames()">Reload games</button>
        </div>
      </div>
      <div id="grec_target_out" class="out"><span class="log">No account loaded yet.</span></div>
    </div>

    <div class="cards">
      <div class="card">
        <h3><span class="card-title-left">Single round</span> <span class="chip warn">one game + one round id</span></h3>
        <p class="desc">Pick the game, then paste or choose the round id from that game's real rounds. The round id is
        required and is checked so the same round cannot be booked twice for this user.</p>
        <div class="row">
          <div><label>Game</label><select id="grec_game" onchange="grecGameChanged()"></select></div>
          <div><label>Round ID</label><input id="grec_round" placeholder="e.g. 796" style="font-family:var(--font-mono)"></div>
          <div><label>Real rounds for this game</label>
            <select id="grec_round_pick" onchange="grecPickRound()"><option value="">— load round ids —</option></select></div>
          <div style="display:flex;align-items:flex-end;">
            <button class="secondary" type="button" onclick="grecLoadRounds()">Load round IDs</button>
          </div>
        </div>
        <div class="row">
          <div><label>Result</label><select id="grec_result">
            <option value="win">Win</option><option value="loss">Loss</option></select></div>
          <div><label>Bet (gold)</label><input id="grec_bet" type="number" placeholder="100000"></div>
          <div><label>Win payout (gold)</label><input id="grec_win" type="number" placeholder="250000"></div>
          <div><label>Room id (optional)</label><input id="grec_room" type="number" placeholder="0"></div>
        </div>
        <div class="row">
          <div><label>Played at</label><input id="grec_at" type="datetime-local"></div>
          <div><label>Order id (blank = auto)</label><input id="grec_order" placeholder="auto"></div>
          <div><label>Banner from (gold)</label><input id="grec_big" type="number" value="50000"></div>
          <div><label>Base balance (blank = ledger)</label><input id="grec_base" type="number" placeholder="auto"></div>
        </div>
        <div class="inline" style="display:flex;gap:8px;margin-top:8px;">
          <button class="secondary" onclick="grecRun('round', true)">Preview</button>
          <button onclick="grecRun('round', false)">Record round</button>
        </div>
        <div id="grec_round_out" class="out" style="margin-top:8px;"></div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">Daily set</span> <span class="chip info">a day of rounds</span></h3>
        <p class="desc">Books a batch for one day on the selected game. Round ids are copied from that game's real
        rounds in the database and spread across the day, so the day reads like normal play.</p>
        <div class="row">
          <div><label>Game</label><select id="grec_day_game"></select></div>
          <div><label>Day</label><input id="grec_day_date" type="date"></div>
          <div><label>Rounds</label><input id="grec_day_rounds" type="number" value="12"></div>
          <div><label>Win ratio</label><input id="grec_day_win" type="number" step="0.05" value="0.55"></div>
        </div>
        <div class="row">
          <div><label>Min bet</label><input id="grec_day_betmin" type="number" value="50000"></div>
          <div><label>Max bet</label><input id="grec_day_betmax" type="number" value="500000"></div>
          <div><label>Room-play ratio</label><input id="grec_day_room" type="number" step="0.05" value="0.4"></div>
          <div><label>Banner from (gold)</label><input id="grec_day_big" type="number" value="50000"></div>
        </div>
        <div class="inline" style="display:flex;gap:8px;margin-top:8px;">
          <button class="secondary" onclick="grecRun('day', true)">Preview</button>
          <button onclick="grecRun('day', false)">Add day</button>
        </div>
        <div id="grec_day_out" class="out" style="margin-top:8px;"></div>
      </div>
    </div>
  </div>`;
}

function grNote(kind, html, target) {
  const el = document.getElementById(target || 'grec_target_out');
  if (el) el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}

async function grPost(path, body) {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON from server' }));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

function grGameOptions(selected) {
  return GREC.games.map((g) => {
    const id = String(g.id);
    const label = (g.provider ? g.provider + ' · ' : '') + (g.name || id);
    return '<option value="' + grEsc(id) + '"' + (id === String(selected) ? ' selected' : '') + '>' + grEsc(label) + '</option>';
  }).join('');
}

function grFillGames() {
  for (const id of ['grec_game', 'grec_day_game']) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = grGameOptions(el.value);
  }
}

async function grReloadGames() {
  const domain = (document.getElementById('grec_domain') || {}).value || GREC.domain;
  GREC.domain = domain;
  if (GREC.loadedFor === domain) return;
  grNote('warn', 'Loading games…');
  try {
    const d = await grPost('/api/records/lookups', { domain });
    GREC.games = d.games || [];
    GREC.loadedFor = domain;
    grFillGames();
    grNote('ok', d.games.length + ' games loaded for ' + grEsc(domain) + '.');
  } catch (e) {
    grNote('err', 'Could not load games: ' + grEsc(e.message));
  }
}

function grSetDomain() {
  const el = document.getElementById('grec_domain');
  if (el && el.value) GREC.domain = el.value;
  GREC.loadedFor = '';
  grReloadGames();
}

async function grLoadTarget() {
  const uid = Number(grVal('grec_uid'));
  if (!uid) return grNote('err', 'Enter a user id first.');
  const domain = (document.getElementById('grec_domain') || {}).value || GREC.domain;
  GREC.domain = domain;
  grNote('warn', 'Loading account…');
  try {
    const [coins, user] = await Promise.all([
      grPost('/api/dbadmin/call', {
        domain, action: 'select',
        payload: { table: 'user_coins', filters: [{ col: 'user_id', op: '=', value: uid }], limit: 1 },
      }),
      grPost('/api/dbadmin/call', {
        domain, action: 'select',
        payload: { table: 'users', filters: [{ col: 'id', op: '=', value: uid }], limit: 1 },
      }),
    ]);
    const c = (coins.data || [])[0];
    const u = (user.data || [])[0];
    if (!u) return grNote('err', 'User ' + grEsc(uid) + ' not found on ' + grEsc(domain) + '.');
    GREC.user = { id: uid, name: u.name, domain };
    const lvl = u.game_winning_level != null ? (' · game level <b>' + grEsc(u.game_winning_level) + '</b>') : '';
    grNote('ok',
      '<b>' + grEsc(u.name || '') + '</b> · id ' + grEsc(uid) + ' · ' + grEsc(domain) +
      ' · gold <b>' + grFmt(c ? c.gold_coins : u.gold_coins) + '</b>' +
      ' · diamonds <b>' + grFmt(c ? c.diamond_coins : u.diamond_coins) + '</b>' + lvl +
      ' · created ' + grEsc(u.created_at || '—'));
    await grReloadGames();
  } catch (e) {
    grNote('err', 'Load failed: ' + grEsc(e.message));
  }
}

function grGameChanged() {
  const el = document.getElementById('grec_round_pick');
  if (el) el.innerHTML = '<option value="">— load round ids —</option>';
}

async function grLoadRounds() {
  const domain = (document.getElementById('grec_domain') || {}).value || GREC.domain;
  const gameId = grVal('grec_game');
  const uid = grNum('grec_uid', 0);
  if (!gameId) return grNote('err', 'Pick a game first.', 'grec_round_out');
  const pick = document.getElementById('grec_round_pick');
  try {
    const d = await grPost('/api/records/rounds', { domain, gameId, userId: uid, limit: 60 });
    const list = d.rounds || [];
    if (!list.length) {
      if (pick) pick.innerHTML = '<option value="">No stored rounds for this game</option>';
      return grNote('warn', 'No stored round ids for this game yet. Type the round id from the game screen instead.', 'grec_round_out');
    }
    if (pick) {
      pick.innerHTML = list.map((r) =>
        '<option value="' + grEsc(r.round_id) + '">' + grEsc(r.round_id) +
        (r.used_by_target ? ' · already used' : '') + ' · ' + grEsc(String(r.created_at || '').slice(0, 10)) + '</option>').join('');
    }
    grNote('ok', list.length + ' round ids loaded for this game.', 'grec_round_out');
  } catch (e) {
    grNote('err', 'Round lookup failed: ' + grEsc(e.message), 'grec_round_out');
  }
}

function grPickRound() {
  const v = grVal('grec_round_pick');
  if (!v) return;
  const el = document.getElementById('grec_round');
  if (el) { el.value = v; el.focus(); }
}

function grRoundSpec() {
  return {
    domain: (document.getElementById('grec_domain') || {}).value || GREC.domain,
    userId: grNum('grec_uid', 0),
    gameId: grVal('grec_game'),
    roundId: grVal('grec_round'),
    result: grVal('grec_result') || 'win',
    bet: grNum('grec_bet', 0),
    win: grNum('grec_win', 0),
    roomId: grNum('grec_room', 0),
    at: grVal('grec_at').replace('T', ' '),
    orderId: grVal('grec_order'),
    bigThreshold: grNum('grec_big', 50000),
    baseBalance: grVal('grec_base') === '' ? null : grNum('grec_base', 0),
  };
}

function grDaySpec() {
  const date = grVal('grec_day_date') || new Date().toISOString().slice(0, 10);
  const game = GREC.games.find((g) => String(g.id) === grVal('grec_day_game')) || {};
  const next = new Date(date + 'T00:00:00');
  next.setDate(next.getDate() + 1);
  const p = (x) => String(x).padStart(2, '0');
  const to = next.getFullYear() + '-' + p(next.getMonth() + 1) + '-' + p(next.getDate());
  return {
    domain: (document.getElementById('grec_domain') || {}).value || GREC.domain,
    userId: grNum('grec_uid', 0),
    amount: 0,
    rounds: grNum('grec_day_rounds', 12),
    winRatio: grNum('grec_day_win', 0.55),
    betMin: grNum('grec_day_betmin', 50000),
    betMax: grNum('grec_day_betmax', 500000),
    bigThreshold: grNum('grec_day_big', 50000),
    roomRatio: grNum('grec_day_room', 0.4),
    from: date,
    to,
    picks: [{ provider: game.provider, id: game.id, name: game.name, image: game.image, rounds: grNum('grec_day_rounds', 12) }],
  };
}

function grRender(tab, mode, d) {
  const out = document.getElementById(tab === 'round' ? 'grec_round_out' : 'grec_day_out');
  if (!out) return;
  const plan = d.plan || {};
  const written = d.written || {};
  const rows = [];
  const line = (k, v) => rows.push('<tr><th>' + grEsc(k) + '</th><td>' + v + '</td></tr>');

  if (tab === 'round') {
    line('Game', grEsc(plan.gameName) + ' <span class="log">' + grEsc(plan.provider) + '</span>');
    line('Round / order', '<b>' + grEsc(plan.roundId) + '</b> · <span class="log">' + grEsc(plan.orderId) + '</span>');
    line('Result', grEsc(plan.result).toUpperCase() + ' · bet ' + grFmt(plan.bet) + ' · payout ' + grFmt(plan.win));
    line('Net', '<b>' + (plan.net >= 0 ? '+' : '') + grFmt(plan.net) + '</b> · balance ' + grFmt(plan.base) + ' → ' + grFmt(plan.finalBalance));
    line('Game level', grEsc(plan.levelBefore) + ' → <b>' + grEsc(plan.levelAfter) + '</b>');
    line('Banner', plan.bigWin ? 'yes (≥ ' + grFmt(plan.bigThreshold) + ')' : 'no');
    if (written.game_rows != null) {
      line('Written', 'transactions ' + written.game_rows + ' · match wins ' + (written.match_wins || 0) +
        ' · admin logs ' + (written.win_admin_logs || 0) + ' · ledger ' + (written.game_level_ledger || 0) +
        ' · banners ' + (written.banner_logs || 0) + ' · reports ' + (written.room_reports || 0) +
        ' · score ' + (written.game_scores || 0));
    }
  } else {
    line('Rounds', grFmt(plan.rounds) + ' · ' + grFmt(plan.wins) + 'W / ' + grFmt(plan.losses) + 'L · ' + grEsc(plan.from) + ' → ' + grEsc(plan.to));
    line('Net', '<b>' + grFmt(plan.net) + '</b> · balance ' + grFmt(plan.base) + ' → ' + grFmt(plan.finalBalance));
    line('Big wins', grFmt(plan.bigWins) + ' · games ' + grFmt(plan.games) + ' · rooms ' + grFmt(plan.rooms));
    if (written.game_rows != null) {
      line('Written', 'transactions ' + written.game_rows + ' · match wins ' + (written.match_wins || 0) +
        ' · admin logs ' + (written.win_admin_logs || 0) + ' · banners ' + (written.banner_logs || 0) +
        ' · reports ' + (written.room_reports || 0) + ' · score ' + (written.game_scores || 0));
    }
  }
  if (d.wallet) line('Wallet now', 'gold <b>' + grFmt(d.wallet.gold) + '</b> · diamonds <b>' + grFmt(d.wallet.diamond) + '</b>');
  if (d.api) {
    line('App levels', 'sending <b>' + grEsc(d.api.sending) + '</b> · receiving <b>' + grEsc(d.api.receiving) +
      '</b> · wealth <b>' + grEsc(d.api.wealth) + '</b>');
  }

  let html = '<div class="status ' + (mode ? 'warn' : 'ok') + '"><span class="dot"></span>' +
    (mode ? 'Preview only — nothing written' : 'Written') + '</div>';
  html += '<table><tbody>' + rows.join('') + '</tbody></table>';
  const lv = d.levelsBefore && d.levelsAfter
    ? 'sending ' + grEsc(d.levelsBefore.sending) + ' → <b>' + grEsc(d.levelsAfter.sending) + '</b>' +
      ' · receiving ' + grEsc(d.levelsBefore.receiving) + ' → <b>' + grEsc(d.levelsAfter.receiving) + '</b>'
    : '';
  if (lv) html += '<div class="log" style="margin-top:6px;">' + lv + '</div>';
  if (d.warnings && d.warnings.length) {
    html += '<div class="status err" style="margin-top:6px"><span class="dot"></span>' + d.warnings.map(grEsc).join(' · ') + '</div>';
  }
  out.innerHTML = html;
}

async function grRun(tab, dry) {
  if (GREC.busy) return;
  const out = document.getElementById(tab === 'round' ? 'grec_round_out' : 'grec_day_out');
  let spec;
  try {
    spec = tab === 'round' ? grRoundSpec() : grDaySpec();
  } catch (e) {
    if (out) out.innerHTML = '<span class="status err"><span class="dot"></span>' + grEsc(e.message) + '</span>';
    return;
  }
  if (!spec.userId) {
    if (out) out.innerHTML = '<span class="status err"><span class="dot"></span>Load a target account first.</span>';
    return;
  }
  if (tab === 'round' && !spec.roundId) {
    if (out) out.innerHTML = '<span class="status err"><span class="dot"></span>Round id is required — type it or load a real one.</span>';
    return;
  }
  GREC.busy = true;
  if (out) out.innerHTML = '<span class="log">' + (dry ? 'Planning…' : 'Writing…') + '</span>';
  try {
    const apiTab = tab === 'round' ? 'round' : 'coins';
    const d = await grPost(dry ? '/api/records/preview' : '/api/records/apply', { domain: spec.domain, tab: apiTab, spec });
    grRender(tab, dry, d);
    if (!dry) {
      grLoadTarget();
      grLoadRounds();
    }
  } catch (e) {
    if (out) out.innerHTML = '<span class="status err"><span class="dot"></span>' + grEsc(e.message) + '</span>';
  } finally {
    GREC.busy = false;
  }
}

/* ---------- mount ---------- */

function grMount() {
  if (document.getElementById('view_gamerec')) return;
  if (!document.getElementById('view_dbadmin')) return;
  const views = document.getElementById('views');
  const bar = document.getElementById('tabbar');
  if (!views || !bar) return;
  views.insertAdjacentHTML('beforeend', grView());
  const b = document.createElement('button');
  b.className = 'tab'; b.dataset.tab = 'gamerec'; b.textContent = 'Record Game';
  b.onclick = () => switchTab('gamerec');
  bar.appendChild(b);
  const at = document.getElementById('grec_at');
  const day = document.getElementById('grec_day_date');
  if (at) at.value = grNowLocal();
  if (day) day.value = new Date().toISOString().slice(0, 10);
  if (typeof navBuild === 'function') navBuild();
  grReloadGames();
}

(function () {
  let n = 0;
  const t = setInterval(() => {
    if (document.getElementById('view_dbadmin')) { clearInterval(t); grMount(); }
    if (++n > 300) clearInterval(t);
  }, 200);
})();
