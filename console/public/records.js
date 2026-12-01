/* ============================================================
   Update Record - guided ledger writes against one account.
   Tabs: Diamonds in, Coins in, Gift send, Account start, Full history.
   All writes go through /api/records/* and the per-domain bridge.
   ============================================================ */

const REC = {
  domain: 'bigstar',
  user: null,
  gifts: [],
  games: [],
  loadedFor: '',
  busy: false,
};

function recH(s) {
  if (typeof esc === 'function') return esc(s == null ? '' : String(s));
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function recVal(id) {
  const el = document.getElementById(id);
  return el ? String(el.value == null ? '' : el.value).trim() : '';
}
function recNum(id, fallback) {
  const v = recVal(id);
  const n = Number(v);
  return v !== '' && Number.isFinite(n) ? n : fallback;
}
function recIds(id) {
  return recVal(id).split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
}
function recFmt(n) {
  return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}
function recSelected(id) {
  const el = document.getElementById(id);
  if (!el) return [];
  return [...el.selectedOptions].map((o) => o.value).filter(Boolean);
}

function recDomainOptions() {
  if (typeof dbaDomainOptions === 'function') return dbaDomainOptions(REC.domain);
  return ['bigstar', 'fairy', 'king', 'sukoon']
    .map((k) => `<option value="${k}"${k === REC.domain ? ' selected' : ''}>${k}</option>`).join('');
}

function recView() {
  return `
  <div class="view" id="view_record">
    <h2>Update Record</h2>
    <p class="sub">Guided writers for one account. Each tab previews the exact rows and totals first, then writes
    through the domain's DB bridge. Levels are derived from the ledger, so every write updates them on read.</p>

    <div class="card">
      <h3><span class="card-title-left">Target account</span> <span class="chip info">all tabs use this</span></h3>
      <p class="desc">Pick the domain and user, then load. The chips show the live wallet and the levels the app
      derives right now.</p>
      <div class="row">
        <div><label>Domain</label><select id="rec_domain" onchange="recSetDomain()">${recDomainOptions()}</select></div>
        <div><label>User id</label><input id="rec_uid" inputmode="numeric" placeholder="80086938"
          onkeydown="if(event.key==='Enter')recLoadTarget()"></div>
        <div style="display:flex;align-items:flex-end;gap:8px;">
          <button onclick="recLoadTarget()">Load account</button>
          <button class="secondary" onclick="recReloadLookups()">Reload gifts &amp; games</button>
        </div>
      </div>
      <div id="rec_target_out" class="out"><span class="log">No account loaded yet.</span></div>
    </div>

    <div class="cards">

      <div class="card">
        <h3><span class="card-title-left">Diamonds in</span> <span class="chip warn">gift receipts</span></h3>
        <p class="desc">Builds gift receipts from the chosen senders until the diamond balance reaches the amount.
        Senders are record-only: their wallets are never touched. Rooms come from the account's own join history.</p>
        <div class="row">
          <div><label>Mode</label><select id="rec_dia_mode">
            <option value="target">Reach total (target)</option><option value="delta">Add amount</option></select></div>
          <div><label>Diamonds</label><input id="rec_dia_amount" type="number" placeholder="25000000"></div>
          <div><label>Record only</label><select id="rec_dia_record">
            <option value="0">No — credit the wallet</option>
            <option value="1">Yes — history only (already spent/withdrawn)</option></select></div>
          <div><label>Sender ids (blank = random)</label><input id="rec_dia_senders" placeholder="60080090,60071984"></div>
          <div><label>Random senders</label><input id="rec_dia_count" type="number" value="40"></div>
          <div><label>Max gift price (0 = any)</label><input id="rec_dia_maxprice" type="number" value="0" placeholder="15000000"></div>
        </div>
        <div class="row">
          <div style="grid-column:1/-1;">
            <label>Gifts (no ticks = whole catalogue)</label>
            <div id="rec_dia_giftlist" class="rec-games rec-giftlist"></div>
            <div class="inline" style="display:flex;gap:6px;align-items:center;margin-top:6px;">
              <button class="secondary" type="button" onclick="recGiftsAll('rec_dia_giftlist', true)">Tick all</button>
              <button class="secondary" type="button" onclick="recGiftsAll('rec_dia_giftlist', false)">Clear</button>
              <span id="rec_dia_giftsum" class="log"></span>
            </div>
          </div>
          <div><label>From</label><input id="rec_dia_from" placeholder="2026-09-12"></div>
          <div><label>To</label><input id="rec_dia_to" placeholder="2026-12-01"></div>
          <div><label>Rows per day</label><input id="rec_dia_perday" type="number" value="0"></div>
        </div>
        <div class="inline" style="display:flex;gap:8px;margin-top:8px;">
          <button class="secondary" onclick="recRun('diamonds', true)">Preview</button>
          <button onclick="recRun('diamonds', false)">Add diamonds</button>
        </div>
        <div id="rec_diamonds_out" class="out" style="margin-top:8px;"></div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">Coins in</span> <span class="chip warn">games</span></h3>
        <p class="desc">Continues the existing game ledger: opening balance is the last recorded balance, then small
        and big rounds land the requested net. Every win writes game_match_wins, big wins also write the in-app
        banner log, and the gold balance follows.</p>
        <div class="row">
          <div><label>Net coins to add</label><input id="rec_coin_amount" type="number" placeholder="60000000"></div>
          <div><label>Rounds</label><input id="rec_coin_rounds" type="number" value="120"></div>
          <div><label>Rounds per day</label><input id="rec_coin_perday" type="number" value="0"></div>
          <div><label>Win ratio</label><input id="rec_coin_win" type="number" step="0.05" value="0.55"></div>
        </div>
        <div class="row">
          <div><label>Min bet</label><input id="rec_coin_betmin" type="number" value="25000"></div>
          <div><label>Max bet</label><input id="rec_coin_betmax" type="number" value="500000"></div>
          <div><label>Big-win banner from</label><input id="rec_coin_big" type="number" value="50000"></div>
          <div><label>Room-play ratio</label><input id="rec_coin_room" type="number" step="0.05" value="0.45"></div>
        </div>
        <div class="row">
          <div style="grid-column:1/-1;">
            <label>Games &amp; rounds per game (tick the ones to add)</label>
            <div id="rec_game_list" class="rec-games"></div>
            <div class="inline" style="display:flex;gap:6px;align-items:center;margin-top:6px;">
              <button class="secondary" type="button" onclick="recGamesAll(true)">Tick all</button>
              <button class="secondary" type="button" onclick="recGamesAll(false)">Clear</button>
              <button class="secondary" type="button" onclick="recGamesSpread()">Spread rounds</button>
              <span id="rec_game_sum" class="log" style="margin-left:6px;">No games loaded.</span>
            </div>
            <p class="desc" style="margin:6px 0 0;">Each ticked game gets its own round count. Leave a count at 0 to
            split the total rounds across the ticked games. Round ids are copied from that game's real rounds in the
            database, so the new rows line up with existing sessions.</p>
          </div>
        </div>
        <div class="row">
          <div><label>From</label><input id="rec_coin_from" placeholder="2026-09-12"></div>
          <div><label>To</label><input id="rec_coin_to" placeholder="2026-12-01"></div>
        </div>
        <div class="inline" style="display:flex;gap:8px;margin-top:8px;">
          <button class="secondary" onclick="recRun('coins', true)">Preview</button>
          <button onclick="recRun('coins', false)">Add coins</button>
        </div>
        <div id="rec_coins_out" class="out" style="margin-top:8px;"></div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">Gift send</span> <span class="chip warn">debits gold</span></h3>
        <p class="desc">Sends gifts from this account to the chosen receivers. Each receiver is credited diamonds
        equal to their rows, the sender's gold drops by the total, and the sent total feeds the gifting level.</p>
        <div class="row">
          <div><label>Total gold to send</label><input id="rec_send_amount" type="number" placeholder="10000000"></div>
          <div><label>Receiver ids (blank = random)</label><input id="rec_send_recv" placeholder="70096129,50040833"></div>
          <div><label>Random receivers</label><input id="rec_send_count" type="number" value="5"></div>
          <div><label>Rows per receiver</label><input id="rec_send_rows" type="number" value="0"></div>
          <div><label>Max gift price (0 = any)</label><input id="rec_send_maxprice" type="number" value="0" placeholder="15000000"></div>
        </div>
        <div class="row">
          <div style="grid-column:1/-1;">
            <label>Gifts (no ticks = whole catalogue)</label>
            <div id="rec_send_giftlist" class="rec-games rec-giftlist"></div>
            <div class="inline" style="display:flex;gap:6px;align-items:center;margin-top:6px;">
              <button class="secondary" type="button" onclick="recGiftsAll('rec_send_giftlist', true)">Tick all</button>
              <button class="secondary" type="button" onclick="recGiftsAll('rec_send_giftlist', false)">Clear</button>
              <span id="rec_send_giftsum" class="log"></span>
            </div>
          </div>
          <div><label>From</label><input id="rec_send_from" placeholder="2026-11-05"></div>
          <div><label>To</label><input id="rec_send_to" placeholder="2026-11-27"></div>
          <div><label>Rows per day</label><input id="rec_send_perday" type="number" value="0"></div>
        </div>
        <div class="inline" style="display:flex;gap:8px;margin-top:8px;">
          <button class="secondary" onclick="recRun('send', true)">Preview</button>
          <button onclick="recRun('send', false)">Send gifts</button>
        </div>
        <div id="rec_send_out" class="out" style="margin-top:8px;"></div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">Account start</span> <span class="chip info">creation</span></h3>
        <p class="desc">Sets when the account was created and builds the opening chapter: signup bonus, daily
        sign-in rewards from day one, and optionally the first owned rooms joined on the right days.</p>
        <div class="row">
          <div><label>Created date</label><input id="rec_start_created" placeholder="2026-09-10"></div>
          <div><label>…or age (days)</label><input id="rec_start_age" type="number" placeholder="75"></div>
          <div><label>Signup bonus (gold)</label><input id="rec_start_bonus" type="number" value="5000"></div>
          <div><label>Daily reward days</label><input id="rec_start_daily" type="number" value="7"></div>
        </div>
        <div class="row">
          <div><label>Owned rooms to seed</label><input id="rec_start_rooms" type="number" value="0"></div>
          <div style="grid-column:span 3;"><label>Room names (optional, comma separated)</label>
            <input id="rec_start_names" placeholder="Night Chai Session, Golden Hour"></div>
        </div>
        <div class="inline" style="display:flex;gap:8px;margin-top:8px;">
          <button class="secondary" onclick="recRun('start', true)">Preview</button>
          <button onclick="recRun('start', false)">Write start</button>
        </div>
        <div id="rec_start_out" class="out" style="margin-top:8px;"></div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">Full history</span> <span class="chip warn">one run</span></h3>
        <p class="desc">Everything in one pass: age, signup bonus, daily rewards, gifts received (diamonds), gifts
        sent (gold, receivers credited), game rounds with wins and losses, and room coverage for every gift room.</p>
        <div class="row">
          <div><label>Account age (days)</label><input id="hb_age" type="number" value="75"></div>
          <div><label>Signup bonus (gold)</label><input id="hb_bonus" type="number" value="5000"></div>
          <div><label>Gifts received — diamonds</label><input id="hb_recv_total" type="number" placeholder="25000000"></div>
          <div><label>Random senders</label><input id="hb_recv_count" type="number" value="40"></div>
        </div>
        <div class="row">
          <div><label>Sender ids (blank = random)</label><input id="hb_recv_senders" placeholder="60080090,60071984"></div>
          <div><label>Gifts sent — gold</label><input id="hb_send_total" type="number" placeholder="10000000"></div>
          <div><label>Receiver ids (blank = random)</label><input id="hb_send_recv" placeholder="70096129,50040833"></div>
          <div><label>Random receivers</label><input id="hb_send_count" type="number" value="5"></div>
        </div>
        <div class="row">
          <div><label>Game net coins</label><input id="hb_game_net" type="number" placeholder="60000000"></div>
          <div><label>Rounds</label><input id="hb_game_rounds" type="number" value="120"></div>
          <div><label>Win ratio</label><input id="hb_game_win" type="number" step="0.05" value="0.55"></div>
          <div><label>Room-played ratio</label><input id="hb_game_room" type="number" step="0.05" value="0.45"></div>
        </div>
        <div class="row">
          <div><label>From</label><input id="hb_from" placeholder="2026-09-12"></div>
          <div><label>To</label><input id="hb_to" placeholder="2026-12-01"></div>
          <div><label>Badge ids (optional)</label><input id="hb_badges" placeholder="1,4,8"></div>
          <div><label>Room coverage</label><select id="hb_coverage"><option value="1">on</option><option value="0">off</option></select></div>
        </div>
        <div class="inline" style="display:flex;gap:8px;margin-top:8px;">
          <button class="secondary" onclick="hbRun(true)">Preview</button>
          <button onclick="hbRun(false)">Build history</button>
        </div>
        <div id="hb_out" class="out" style="margin-top:8px;"><span class="log">Preview first — it returns the exact totals before anything is written.</span></div>
      </div>

    </div>
  </div>`;
}

function recSetDomain() {
  const el = document.getElementById('rec_domain');
  if (el && el.value) REC.domain = el.value;
  REC.loadedFor = '';
  recReloadLookups();
}

function recNote(kind, html, target) {
  const el = document.getElementById(target || 'rec_target_out');
  if (el) el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}

async function recPost(path, body) {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON from server' }));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

/* Game picker: one row per game with a tick and its own round count. */
function recRenderGameList() {
  const el = document.getElementById('rec_game_list');
  if (!el) return;
  if (!REC.games.length) {
    el.innerHTML = '<div class="log">No games returned for this domain.</div>';
    recGameSum();
    return;
  }
  el.innerHTML = REC.games.map((g, i) => `
    <label class="rec-game" data-i="${i}">
      <input type="checkbox" checked>
      <span class="rec-game-name">${recH(g.name || g.id)}</span>
      <span class="log">${recH(g.provider || '')}</span>
      <input class="rec-gr" type="number" min="0" step="1" value="0" title="rounds for this game (0 = spread)">
    </label>`).join('');
  el.oninput = recGameSum;
  el.onchange = recGameSum;
  recGameSum();
}

function recGameRows() {
  return [...document.querySelectorAll('#rec_game_list .rec-game')];
}

function recGamesAll(on) {
  for (const row of recGameRows()) {
    const box = row.querySelector('input[type=checkbox]');
    if (box) box.checked = !!on;
  }
  recGameSum();
}

function recGamesSpread() {
  const rows = recGameRows().filter((r) => r.querySelector('input[type=checkbox]').checked);
  const total = Math.max(0, recNum('rec_coin_rounds', 0));
  if (!rows.length || !total) return recGameSum();
  const each = Math.floor(total / rows.length);
  let extra = total - each * rows.length;
  rows.forEach((r, i) => {
    const inp = r.querySelector('.rec-gr');
    if (inp) inp.value = String(each + (i < extra ? 1 : 0));
  });
  recGameSum();
}

function recGameSum() {
  const out = document.getElementById('rec_game_sum');
  if (!out) return;
  const rows = recGameRows();
  const picked = rows.filter((r) => r.querySelector('input[type=checkbox]').checked);
  let rounds = 0;
  for (const r of picked) rounds += Math.max(0, Number(r.querySelector('.rec-gr').value) || 0);
  const total = Math.max(0, recNum('rec_coin_rounds', 0));
  const spread = rounds || (picked.length ? total : 0);
  out.textContent = picked.length
    ? picked.length + ' of ' + rows.length + ' games · ' + recFmt(spread) + ' rounds'
      + (rounds ? '' : ' (spread from total)') + ' · balance +' + recFmt(recNum('rec_coin_amount', 0))
    : 'No games ticked.';
}

/* Gift picker: checklist so it works the same on desktop and phone. */
function recRenderGiftList(containerId, sumId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!REC.gifts.length) {
    el.innerHTML = '<div class="log">No gifts returned for this domain.</div>';
    return;
  }
  el.innerHTML = REC.gifts.map((g) => `
    <label class="rec-gift">
      <input type="checkbox" value="${recH(g.id)}">
      <span class="rec-gift-name">${recH(g.name)}</span>
      <span class="log">${recFmt(g.price)}</span>
    </label>`).join('');
  el.onchange = () => recGiftSum(containerId, sumId);
  recGiftSum(containerId, sumId);
}

function recGiftPicks(containerId) {
  const el = document.getElementById(containerId);
  if (!el) return [];
  return [...el.querySelectorAll('input[type=checkbox]')].filter((b) => b.checked).map((b) => b.value);
}

function recGiftsAll(containerId, on) {
  const el = document.getElementById(containerId);
  if (!el) return;
  for (const b of el.querySelectorAll('input[type=checkbox]')) b.checked = !!on;
  recGiftSum(containerId, containerId.replace('giftlist', 'giftsum'));
}

function recGiftSum(containerId, sumId) {
  const out = document.getElementById(sumId);
  if (!out) return;
  const all = document.querySelectorAll('#' + containerId + ' input[type=checkbox]').length;
  const picked = recGiftPicks(containerId).length;
  out.textContent = picked ? picked + ' of ' + all + ' gifts' : 'whole catalogue (' + all + ')';
}

async function recReloadLookups() {
  const domain = (document.getElementById('rec_domain') || {}).value || REC.domain;
  REC.domain = domain;
  if (REC.loadedFor === domain) return;
  try {
    const d = await recPost('/api/records/lookups', { domain });
    REC.gifts = d.gifts || [];
    REC.games = d.games || [];
    REC.loadedFor = domain;
    recRenderGiftList('rec_dia_giftlist', 'rec_dia_giftsum');
    recRenderGiftList('rec_send_giftlist', 'rec_send_giftsum');
    recRenderGameList();
  } catch (e) {
    recNote('err', 'Could not load catalogues: ' + recH(e.message));
  }
}

async function recLoadTarget() {
  const uidEl = document.getElementById('rec_uid');
  const uid = Number(uidEl && uidEl.value);
  if (!uid) return recNote('err', 'Enter a user id first.');
  const domain = (document.getElementById('rec_domain') || {}).value || REC.domain;
  REC.domain = domain;
  recNote('warn', 'Loading account…');
  try {
    const [coins, user] = await Promise.all([
      recPost('/api/dbadmin/call', {
        domain, action: 'select',
        payload: { table: 'user_coins', filters: [{ col: 'user_id', op: '=', value: uid }], limit: 1 },
      }),
      recPost('/api/dbadmin/call', {
        domain, action: 'select',
        payload: { table: 'users', filters: [{ col: 'id', op: '=', value: uid }], limit: 1 },
      }),
    ]);
    const c = (coins.data || [])[0];
    const u = (user.data || [])[0];
    if (!u) return recNote('err', 'User ' + recH(uid) + ' not found on ' + recH(domain) + '.');
    REC.user = { id: uid, name: u.name, domain };
    const giftRows = await recPost('/api/dbadmin/call', {
      domain, action: 'select',
      payload: {
        table: 'gift_transactions', limit: 500,
        filters: [{ col: 'receiver_id', op: '=', value: uid }],
      },
    }).catch(() => ({ data: [] }));
    const received = (giftRows.data || []).reduce((a, r) => a + Number(r.gift_price || 0) * Math.max(1, Number(r.quantity || 1)), 0);
    recNote('ok',
      '<b>' + recH(u.name || '') + '</b> · id ' + recH(uid) + ' · ' + recH(domain) +
      ' · gold <b>' + recFmt(c ? c.gold_coins : u.gold_coins) + '</b>' +
      ' · diamonds <b>' + recFmt(c ? c.diamond_coins : u.diamond_coins) + '</b>' +
      ' · gifts received <b>' + recFmt(received) + '</b>' +
      ' · created ' + recH(u.created_at || '—'));
    recReloadLookups();
  } catch (e) {
    recNote('err', 'Load failed: ' + recH(e.message));
  }
}

function recSpec(tab) {
  const uid = recNum('rec_uid', 0);
  const domain = (document.getElementById('rec_domain') || {}).value || REC.domain;
  const base = { domain, userId: uid };

  if (tab === 'diamonds') {
    return {
      ...base,
      mode: recVal('rec_dia_mode') || 'target',
      amount: recNum('rec_dia_amount', 0),
      credit: recVal('rec_dia_record') !== '1',
      maxGiftPrice: recNum('rec_dia_maxprice', 0),
      senders: recIds('rec_dia_senders'),
      senderCount: recNum('rec_dia_count', 40),
      giftIds: recGiftPicks('rec_dia_giftlist'),
      from: recVal('rec_dia_from'),
      to: recVal('rec_dia_to'),
      perDay: recNum('rec_dia_perday', 0),
    };
  }
  if (tab === 'coins') {
    const picks = recGameRows()
      .filter((row) => row.querySelector('input[type=checkbox]').checked)
      .map((row) => {
        const i = Number(row.dataset.i);
        const g = REC.games[i] || {};
        return {
          provider: g.provider,
          id: g.id,
          name: g.name,
          image: g.image,
          rounds: Math.max(0, Number(row.querySelector('.rec-gr').value) || 0),
        };
      })
      .filter((g) => g.id);
    return {
      ...base,
      amount: recNum('rec_coin_amount', 0),
      rounds: recNum('rec_coin_rounds', 120),
      perDay: recNum('rec_coin_perday', 0),
      winRatio: recNum('rec_coin_win', 0.55),
      betMin: recNum('rec_coin_betmin', 25000),
      betMax: recNum('rec_coin_betmax', 500000),
      bigThreshold: recNum('rec_coin_big', 50000),
      roomRatio: recNum('rec_coin_room', 0.45),
      picks,
      from: recVal('rec_coin_from'),
      to: recVal('rec_coin_to'),
    };
  }
  if (tab === 'send') {
    return {
      ...base,
      amount: recNum('rec_send_amount', 0),
      receivers: recIds('rec_send_recv'),
      receiverCount: recNum('rec_send_count', 5),
      giftIds: recGiftPicks('rec_send_giftlist'),
      maxGiftPrice: recNum('rec_send_maxprice', 0),
      rowsPerReceiver: recNum('rec_send_rows', 200),
      from: recVal('rec_send_from'),
      to: recVal('rec_send_to'),
      perDay: recNum('rec_send_perday', 0),
    };
  }
  if (tab === 'start') {
    return {
      ...base,
      createdAt: recVal('rec_start_created'),
      ageDays: recNum('rec_start_age', 0),
      bonus: recNum('rec_start_bonus', 0),
      dailyDays: recNum('rec_start_daily', 7),
      seedRooms: recNum('rec_start_rooms', 0),
      roomNames: recVal('rec_start_names').split(',').map((s) => s.trim()).filter(Boolean),
    };
  }
  throw new Error('unknown tab');
}

function recLevelChips(before, after) {
  if (!before && !after) return '';
  const lv = (x) => (x == null ? '—' : String(x));
  return 'sending ' + lv(before && before.sending) + ' → <b>' + lv(after && after.sending) + '</b>' +
    ' · receiving ' + lv(before && before.receiving) + ' → <b>' + lv(after && after.receiving) + '</b>' +
    ' · wealth ' + lv(before && before.wealth) + ' → <b>' + lv(after && after.wealth) + '</b>';
}

function recRender(tab, d) {
  const out = document.getElementById('rec_' + tab + '_out');
  if (!out) return;
  const plan = d.plan || {};
  const written = d.written || {};
  const rows = [];
  const line = (k, v) => rows.push('<tr><th>' + recH(k) + '</th><td>' + v + '</td></tr>');

  if (tab === 'diamonds') {
    line('Diamonds', recFmt(plan.diamonds) + ' · rows ' + recFmt(plan.rows) + ' · senders ' + recFmt(plan.senders) +
      (plan.credit === false ? ' · <b>record only</b>' : ''));
    line('Balance', recFmt(plan.current) + ' → <b>' + recFmt(plan.credit === false ? plan.current : plan.current + plan.diamonds) + '</b>');
    line('Rooms', recFmt(plan.rooms) + ' · ' + recH(plan.from) + ' → ' + recH(plan.to));
    if (written.gift_rows != null) line('Written', 'gift rows ' + written.gift_rows + ' · coverage ' + (written.room_coverage || 0) + ' · exchanges re-anchored ' + (written.exchanges || 0));
  }
  if (tab === 'coins') {
    line('Rounds', recFmt(plan.rounds) + ' · ' + recFmt(plan.wins) + 'W / ' + recFmt(plan.losses) + 'L · games ' + recFmt(plan.games) +
      (plan.reusedRounds ? ' · DB round ids ' + recFmt(plan.reusedRounds) : ''));
    line('Stake / gross', recFmt(plan.stake) + ' / ' + recFmt(plan.gross));
    line('Net', '<b>' + recFmt(plan.net) + '</b> · balance ' + recFmt(plan.base) + ' → ' + recFmt(plan.finalBalance));
    line('Big wins', recFmt(plan.bigWins) + ' at ≥ ' + recFmt(plan.bigThreshold) + ' (banner logs)');
    line('Rooms', recFmt(plan.rooms) + ' · ' + recH(plan.from) + ' → ' + recH(plan.to));
    if (Array.isArray(plan.perGame) && plan.perGame.length) {
      line('Per game', plan.perGame.map((g) =>
        recH(g.name) + ' ' + recFmt(g.rounds) + 'r/' + recFmt(g.wins) + 'W/' + recFmt(g.net)).join(' · '));
    }
    if (written.game_rows != null) line('Written', 'rounds ' + written.game_rows + ' · wins ' + (written.match_wins || 0) + ' · banners ' + (written.banner_logs || 0) + ' · reports ' + (written.room_reports || 0) + ' · scores ' + (written.game_scores || 0) + ' · admin logs ' + (written.win_admin_logs || 0));
  }
  if (tab === 'send') {
    line('Gold sent', recFmt(plan.gold) + ' of ' + recFmt(plan.requested) + ' · rows ' + recFmt(plan.rows));
    line('Receivers', recFmt(plan.receivers) + ' · rooms ' + recFmt(plan.rooms) + ' · ' + recH(plan.from) + ' → ' + recH(plan.to));
    if (Array.isArray(plan.perReceiver) && plan.perReceiver.length) {
      line('Split', plan.perReceiver.map((r) => recH(r.id) + ' ← ' + recFmt(r.value)).join(' · '));
    }
    if (written.gift_rows != null) line('Written', 'gift rows ' + written.gift_rows + ' · receiver credits ' + (written.receiver_credits || 0) + ' · coverage ' + (written.room_coverage || 0));
  }
  if (tab === 'start') {
    line('Created', recH(plan.created) + ' · ' + recH(plan.name));
    line('Opening gold', recFmt(plan.bonus) + ' bonus + ' + recFmt(plan.dailyGold) + ' daily = <b>' + recFmt(plan.totalGold) + '</b>');
    line('Daily rows', recFmt(plan.dailyRows) + ' · owned rooms ' + recFmt(plan.seedRooms));
    if (written.dates != null) line('Written', 'dates ' + written.dates + ' · bonus ' + (written.bonus || 0) + ' · daily ' + (written.daily || 0) + ' · rooms ' + (written.rooms || 0));
  }

  if (d.wallet) line('Wallet now', 'gold <b>' + recFmt(d.wallet.gold) + '</b> · diamonds <b>' + recFmt(d.wallet.diamond) + '</b>');
  if (d.api) {
    line('App levels', 'sending <b>' + recH(d.api.sending) + '</b> · receiving <b>' + recH(d.api.receiving) +
      '</b> · wealth <b>' + recH(d.api.wealth) + '</b> · sent ' + recFmt(d.api.totalSent) + ' · received ' + recFmt(d.api.totalReceived));
  }

  let html = '<div class="status ' + (d.dryRun ? 'warn' : 'ok') + '"><span class="dot"></span>' +
    (d.dryRun ? 'Preview only — nothing written' : 'Written') + '</div>';
  html += '<table><tbody>' + rows.join('') + '</tbody></table>';
  const levels = recLevelChips(d.levelsBefore, d.levelsAfter);
  if (levels) html += '<div class="log" style="margin-top:6px;">' + levels + '</div>';
  if (d.warnings && d.warnings.length) {
    html += '<div class="status err" style="margin-top:6px"><span class="dot"></span>' + d.warnings.map(recH).join(' · ') + '</div>';
  }
  out.innerHTML = html;
}

async function recRun(tab, dry) {
  if (REC.busy) return;
  const out = document.getElementById('rec_' + tab + '_out');
  let spec;
  try {
    spec = recSpec(tab);
  } catch (e) {
    if (out) out.innerHTML = '<span class="status err"><span class="dot"></span>' + recH(e.message) + '</span>';
    return;
  }
  if (!spec.userId) {
    if (out) out.innerHTML = '<span class="status err"><span class="dot"></span>Load a target account first.</span>';
    return;
  }
  REC.busy = true;
  if (out) out.innerHTML = '<span class="log">' + (dry ? 'Planning…' : 'Writing… this can take a minute.') + '</span>';
  try {
    const d = await recPost(dry ? '/api/records/preview' : '/api/records/apply', { domain: spec.domain, tab, spec });
    recRender(tab, d);
    if (!dry) recLoadTarget();
  } catch (e) {
    if (out) out.innerHTML = '<span class="status err"><span class="dot"></span>' + recH(e.message) + '</span>';
  } finally {
    REC.busy = false;
  }
}

/* ---------- mount ---------- */

function recMount() {
  if (document.getElementById('view_record')) return;
  if (!document.getElementById('view_dbadmin')) return;
  const views = document.getElementById('views');
  const bar = document.getElementById('tabbar');
  if (!views || !bar) return;
  views.insertAdjacentHTML('beforeend', recView());
  const b = document.createElement('button');
  b.className = 'tab'; b.dataset.tab = 'record'; b.textContent = 'Update Record';
  b.onclick = () => switchTab('record');
  bar.appendChild(b);
  if (typeof navBuild === 'function') navBuild();
  if (typeof buildAllSubtabs === 'function') buildAllSubtabs();
  recReloadLookups();
}

(function () {
  let n = 0;
  const t = setInterval(() => {
    if (document.getElementById('view_dbadmin')) { clearInterval(t); recMount(); }
    if (++n > 300) clearInterval(t);
  }, 200);
})();
