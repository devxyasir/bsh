/* ============================================================
   Gift senders — server-loaded users ranked by gold balance
   Inserted into the Gifts & Live view. The server reads every
   user's details once, caches the balances, and the browser
   sends gifts sequentially over /ws/gifts as each selected user.
   Dry run is on by default.
   ============================================================ */

const GSS = {
  users: [],
  byId: new Map(),
  selected: new Set(),
  visible: [],
  gifts: [],
  loading: false,
  stop: false,
  log: [],
  poll: null,
};

function gssVal(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '').trim() : '';
}

function gssChecked(id) {
  const el = document.getElementById(id);
  return !!(el && el.checked);
}

function gssView() {
  return `
  <style>
    #gss_module .gss-check { display:inline-flex; align-items:center; gap:6px; margin:0 12px 0 0; font-size:12px; }
    #gss_module .gss-check input { width:auto; margin:0; }
    #gss_module .table-container { max-height:440px; overflow:auto; }
    #gss_module .table th { position:sticky; top:0; background:var(--surface); z-index:1; }
    #gss_module .table input[type=checkbox] { width:auto; margin:0; }
    #gss_module .gss-row-sel { background:var(--accent-soft) !important; }
    #gss_module .gss-muted { color:var(--muted); font-size:11.5px; }
    #gss_module .gss-actions { display:flex; gap:8px; flex-wrap:wrap; margin:8px 0; align-items:center; }
    #gss_module .gss-bar { height:6px; background:var(--border); border-radius:999px; overflow:hidden; margin-top:6px; }
    #gss_module .gss-bar > div { height:100%; background:var(--accent); transition:width .2s ease; }
    #gss_module .gss-send-row { align-items:end; }
  </style>

  <section class="card" id="gss_module" style="margin-bottom:16px">
    <h3><span class="card-title-left">Gift senders — user gold and seller stock</span> <span class="chip warn">server-side</span></h3>
    <p class="desc">Loads every user plus the coin-seller wallets (global, merchant, super, normal) on the active domain.
    Ranked by <b>by-ID user gold</b> by default; switch <b>Rank by</b> to Max or Seller stock. Seller-only accounts
    (the CEO and other large sellers) are included even when they are not in the normal user list.</p>

    <div class="row">
      <div><label for="gss_min">Min balance</label><input id="gss_min" type="number" min="0" value="0" placeholder="e.g. 1000000" oninput="gssRender()"></div>
      <div><label for="gss_search">Search</label><input id="gss_search" placeholder="name, id, email" oninput="gssRender()"></div>
      <div><label for="gss_show">Show</label><select id="gss_show" onchange="gssRender()">
        <option value="200">Top 200</option><option value="500">Top 500</option><option value="0">All filtered</option>
      </select></div>
      <div><label for="gss_rank">Rank by</label><select id="gss_rank" onchange="gssRender()">
        <option value="gold" selected>User gold (by-ID)</option>
        <option value="max">Max (gold vs seller stock)</option>
        <option value="stock">Seller stock</option>
      </select></div>
      <div><label>Filters</label>
        <label class="gss-check"><input type="checkbox" id="gss_seller" checked onchange="gssRender()"> sellers / merchants</label>
        <label class="gss-check"><input type="checkbox" id="gss_hide_banned" checked onchange="gssRender()"> hide banned</label>
      </div>
    </div>

    <div class="gss-actions">
      <button class="secondary" onclick="gssQuickMin(1000000)">≥ 1M</button>
      <button class="secondary" onclick="gssQuickMin(5000000)">≥ 5M</button>
      <button class="secondary" onclick="gssQuickMin(10000000)">≥ 10M</button>
      <button class="secondary" onclick="gssQuickMin(100000000)">≥ 100M</button>
      <button class="secondary" onclick="gssSelectVisible(true)">Select visible</button>
      <button class="secondary" onclick="gssSelectFiltered()">Select all filtered</button>
      <button class="secondary" onclick="gssSelectVisible(false)">Clear selection</button>
      <button class="secondary" onclick="gssCheckIds()">Check selected by ID</button>
      <button class="secondary" onclick="gssLoad(true)">↻ Reload all users</button>
      <button class="secondary" onclick="gssRefreshSellers()">↻ Refresh seller wallets</button>
    </div>

    <div id="gss_status" class="desc">Not loaded.</div>
    <div id="gss_sel" class="desc small" style="margin-top:4px">0 selected</div>
    <p class="desc small" id="gss_rank_note" style="margin-top:4px">Default ranking is <b>by-ID user gold</b>. Max = higher of user gold and <b>seller stock</b>; seller stock is a separate seller wallet, not the user's spendable gold.</p>

    <div class="table-container" style="margin-top:8px">
      <table class="table">
        <thead><tr>
          <th style="width:34px"><input type="checkbox" id="gss_all" onchange="gssSelectVisible(this.checked)" title="Select visible"></th>
          <th style="width:42px">#</th>
          <th>User</th>
          <th id="gss_balance_head">Max balance</th>
          <th>By-ID gold</th>
          <th>Seller stock</th>
          <th>Seller</th>
          <th>Country</th>
        </tr></thead>
        <tbody id="gss_rows"><tr><td colspan="8" class="empty">Loading users…</td></tr></tbody>
      </table>
    </div>

    <hr>
    <h3>Send gift into a room</h3>
    <p class="desc">The gift is announced to the room and credited to <code>receiver_id</code>. The receiver should be in
    the room; use <b>Check room</b> first. One socket per sender, sent sequentially. <b>Dry run is on by default</b> —
    uncheck it only when you intend to spend the selected balances.</p>
    <div class="row gss-send-row">
      <div><label for="gss_room">Room ID</label><input id="gss_room" inputmode="numeric" placeholder="room id"></div>
      <div><label for="gss_receiver">Receiver ID</label><input id="gss_receiver" inputmode="numeric" placeholder="internal or public user id"></div>
      <div><label for="gss_gift">Gift</label><select id="gss_gift"><option value="">Loading gifts…</option></select></div>
      <div><label for="gss_qty">Quantity</label><input id="gss_qty" type="number" min="1" value="1"></div>
      <div><label for="gss_seat">Seat</label><input id="gss_seat" type="number" min="1" value="1"></div>
    </div>
    <div class="gss-actions">
      <button class="secondary" onclick="gssCheckRoom()">Check room</button>
      <label class="gss-check"><input type="checkbox" id="gss_dry" checked> dry run (preview, no sockets)</label>
      <button class="danger" id="gss_send_btn" onclick="gssSend()">Send gift</button>
      <button class="secondary" onclick="gssStop()">Stop</button>
    </div>
    <div id="gss_room_out" class="out" style="margin-top:8px">No room checked yet.</div>
    <div id="gss_log" class="out" style="margin-top:8px"><span class="log">No sends yet.</span></div>
  </section>`;
}

function gssMount() {
  const host = document.getElementById('gift_senders_module');
  if (!host || document.getElementById('gss_module')) return;
  host.innerHTML = gssView();
  gssLoadGifts();
  gssLoad(false, true);
}

/* ---------- user + balance loader ---------- */

async function gssLoad(refresh, sellersOnly) {
  const status = document.getElementById('gss_status');
  if (!status) return;
  if (GSS.poll) { clearTimeout(GSS.poll); GSS.poll = null; }

  const startMsg = refresh ? 'Starting a full reload…' : sellersOnly ? 'Refreshing seller wallets…' : 'Loading users and balances…';
  status.innerHTML = '<span class="status info"><span class="dot"></span>' + startMsg + '</span>';

  try {
    const q = refresh ? '?refresh=1' : (sellersOnly ? '?sellers=1' : '');
    const r = await fetch('/api/gift/senders' + q);
    const d = await r.json();
    if (!r.ok || d.ok === false) throw new Error(d.error || d.message || ('HTTP ' + r.status));

    if (d.loading) {
      GSS.loading = true;
      const total = Number(d.total) || 0;
      const done = Number(d.done) || 0;
      const pct = total ? Math.min(100, Math.round(done / total * 100)) : 0;
      status.innerHTML =
        '<span class="status info"><span class="dot"></span>Loading all users and balances: ' +
        done.toLocaleString() + ' / ' + total.toLocaleString() + ' (' + pct + '%) · ' +
        Number(d.errors || 0).toLocaleString() + ' skipped</span>' +
        '<div class="gss-bar"><div style="width:' + pct + '%"></div></div>';
      GSS.poll = setTimeout(() => gssLoad(false), 2500);
      return;
    }

    GSS.loading = false;
    GSS.users = Array.isArray(d.users) ? d.users : [];
    GSS.byId = new Map(GSS.users.map(u => [String(u.id), u]));
    const sellers = GSS.users.filter(u => u.seller).length;
    const stale = d.stale ? ' · cache is older than 30 min; use Reload all' : '';
    status.innerHTML = '<span class="status ' + (GSS.users.length ? 'ok' : 'warn') + '"><span class="dot"></span>' +
      GSS.users.length.toLocaleString() + ' loaded · ' + sellers.toLocaleString() + ' sellers · sorted by selected balance' +
      (d.errors ? ' · ' + Number(d.errors).toLocaleString() + ' skipped' : '') + stale + '</span>' +
      (d.lastError ? '<div class="desc small" style="color:var(--err)">' + esc(d.lastError) + '</div>' : '');
    gssRender();
  } catch (e) {
    GSS.loading = false;
    status.innerHTML = '<span class="status err"><span class="dot"></span>' + esc(e.message) + '</span>';
  }
}

function gssRefreshSellers() {
  gssLoad(false, true);
}

async function gssCheckIds() {
  const selected = [...GSS.selected].map(id => GSS.byId.get(id)).filter(Boolean);
  const targets = selected.length ? selected : (GSS.visible || []).slice(0, 5);
  if (!targets.length) { gssLog('Select a user or show rows first.'); return; }

  gssLog('--- by-ID balance check (' + targets.length + ') ---');
  for (const u of targets) {
    try {
      const r = await fetch('/api/gift/balance?user_id=' + encodeURIComponent(u.publicId || u.id));
      const d = await r.json();
      if (!d.ok || !d.data) {
        gssLog(u.name + ' (' + (u.publicId || u.id) + '): by-ID error ' + (d.message || d.error || 'no data'));
        continue;
      }
      const gold = Number(d.data.gold_coins) || 0;
      const diamonds = Number(d.data.diamond_coins) || 0;
      const stock = Number(u.sellerBalance) || 0;
      gssLog(u.name + ' (' + (u.publicId || u.id) + ') · cached by-ID ' +
        (Number(u.goldCoins) || 0).toLocaleString('en-US') + ' → live ' +
        gold.toLocaleString('en-US') + ' · seller stock ' + stock.toLocaleString('en-US') +
        ' · max ' + Math.max(gold, stock).toLocaleString('en-US'));
      u.goldCoins = gold;
      u.diamondCoins = diamonds;
      u.effectiveBalance = Math.max(gold, stock);
    } catch (e) {
      gssLog(u.name + ': by-ID error ' + e.message);
    }
  }
  gssRender();
}

function gssQuickMin(n) {
  const el = document.getElementById('gss_min');
  if (el) el.value = String(n);
  gssRender();
}

function gssMetric(u) {
  const rank = gssVal('gss_rank') || 'max';
  const gold = Number(u.goldCoins) || 0;
  const stock = Number(u.sellerBalance) || 0;
  if (rank === 'gold') return gold;
  if (rank === 'stock') return stock;
  return Math.max(gold, stock);
}

function gssFiltered() {
  const min = Number(gssVal('gss_min')) || 0;
  const q = gssVal('gss_search').toLowerCase();
  const seller = gssChecked('gss_seller');
  const hideBanned = gssChecked('gss_hide_banned');
  return GSS.users.filter(u => {
    if (gssMetric(u) < min) return false;
    if (seller && !(u.seller || u.merchant === 1 || (u.sellerType && u.sellerType !== 'normal'))) return false;
    if (hideBanned && u.isBanned) return false;
    if (q) {
      const hay = [u.name, u.username, u.email, u.publicId, u.id, u.sellerType, u.sellerStatus].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function gssRender() {
  const rows = document.getElementById('gss_rows');
  if (!rows) return;
  const rank = gssVal('gss_rank') || 'max';
  const head = document.getElementById('gss_balance_head');
  if (head) head.textContent = rank === 'gold' ? 'User gold' : rank === 'stock' ? 'Seller stock' : 'Max balance';
  const filtered = gssFiltered().sort((a, b) => gssMetric(b) - gssMetric(a));
  const show = Number(gssVal('gss_show')) || 0;
  const visible = show > 0 ? filtered.slice(0, show) : filtered;
  GSS.visible = visible;

  rows.innerHTML = visible.map((u, i) => {
    const checked = GSS.selected.has(String(u.id)) ? ' checked' : '';
    const balance = gssMetric(u);
    const gold = Number(u.goldCoins) || 0;
    const stock = Number(u.sellerBalance) || 0;
    const sellerText = u.seller
      ? (u.sellerType || 'seller')
      : (u.merchant === 1 ? 'merchant' : '—');
    return '<tr class="' + (checked ? 'gss-row-sel' : '') + '">' +
      '<td><input type="checkbox" data-id="' + esc(String(u.id)) + '"' + checked + ' onchange="gssToggle(this.dataset.id,this.checked)"></td>' +
      '<td>' + (i + 1) + '</td>' +
      '<td><b>' + esc(u.name || u.username || '?') + '</b> <span class="desc small">· ' + esc(u.publicId || u.id) + '</span>' +
        (u.email ? '<div class="gss-muted">' + esc(u.email) + '</div>' : '') +
        '<div class="gss-muted">internal ' + esc(String(u.id)) + '</div></td>' +
      '<td><b>' + balance.toLocaleString('en-US') + '</b></td>' +
      '<td>' + gold.toLocaleString('en-US') + '</td>' +
      '<td>' + stock.toLocaleString('en-US') + '</td>' +
      '<td>' + esc(sellerText) +
        (u.sellerStatus === 'suspended' ? ' <span class="chip warn">suspended</span>' : '') +
        (u.isBanned ? ' <span class="chip err">banned</span>' : '') + '</td>' +
      '<td>' + esc(u.country || '—') + '</td>' +
      '</tr>';
  }).join('') || '<tr><td colspan="8" class="empty">No users match the filters.</td></tr>';

  gssUpdateSel();
}

function gssUpdateSel() {
  const selected = [...GSS.selected].map(id => GSS.byId.get(id)).filter(Boolean);
  const gold = selected.reduce((s, u) => s + (Number(u.goldCoins) || 0), 0);
  const stock = selected.reduce((s, u) => s + (Number(u.sellerBalance) || 0), 0);
  const el = document.getElementById('gss_sel');
  if (el) {
    el.textContent = selected.length.toLocaleString() + ' selected · user gold ' +
      gold.toLocaleString('en-US') + ' · seller stock ' + stock.toLocaleString('en-US') + ' · ' +
      gssFiltered().length.toLocaleString() + ' filtered (' + GSS.users.length.toLocaleString() + ' loaded)';
  }
  const all = document.getElementById('gss_all');
  if (all) all.checked = GSS.visible.length > 0 && GSS.visible.every(u => GSS.selected.has(String(u.id)));
}

function gssToggle(id, checked) {
  id = String(id);
  if (checked) GSS.selected.add(id); else GSS.selected.delete(id);
  const box = document.querySelector('#gss_rows input[data-id="' + id + '"]');
  const tr = box ? box.closest('tr') : null;
  if (tr) tr.classList.toggle('gss-row-sel', checked);
  gssUpdateSel();
}

function gssSelectVisible(checked) {
  (GSS.visible || []).forEach(u => {
    if (checked) GSS.selected.add(String(u.id));
    else GSS.selected.delete(String(u.id));
  });
  gssRender();
}

function gssSelectFiltered() {
  gssFiltered().forEach(u => GSS.selected.add(String(u.id)));
  gssRender();
}

/* ---------- gift catalog ---------- */

async function gssLoadGifts() {
  const sel = document.getElementById('gss_gift');
  if (!sel) return;
  try {
    const r = await fetch('/api/gifts');
    const d = await r.json();
    const gifts = (d.data && d.data.gifts) || d.gifts || [];
    GSS.gifts = gifts;
    if (!gifts.length) {
      sel.innerHTML = '<option value="">No gifts</option>';
      return;
    }
    sel.innerHTML = gifts.map(g =>
      '<option value="' + esc(g.id) + '">' + esc(g.gift_name) + ' · ' +
      Number(g.gift_price || 0).toLocaleString('en-US') + ' ' + esc(g.coin_type || 'gold') + '</option>'
    ).join('');
  } catch (e) {
    sel.innerHTML = '<option value="">Could not load gifts</option>';
    gssLog('Gift catalog failed: ' + e.message);
  }
}

function gssSelectedGift() {
  const id = gssVal('gss_gift');
  return GSS.gifts.find(g => String(g.id) === id) || null;
}

/* ---------- room check ---------- */

async function gssCheckRoom() {
  const room = gssVal('gss_room');
  const out = document.getElementById('gss_room_out');
  if (!out) return;
  if (!/^\d+$/.test(room)) { out.innerHTML = '<span class="status warn"><span class="dot"></span>Enter a numeric room id.</span>'; return; }
  out.innerHTML = '<span class="status info"><span class="dot"></span>Checking room ' + esc(room) + '…</span>';
  try {
    const r = await fetch('/api/gift/room?room_id=' + encodeURIComponent(room));
    const d = await r.json();
    if (!r.ok || d.ok === false) throw new Error(d.error || d.message || ('HTTP ' + r.status));
    const roomInfo = d.room || {};
    const seated = Array.isArray(d.seated) ? d.seated.length : 0;
    out.innerHTML =
      '<div class="stat-grid">' +
        '<div class="stat-box"><div class="stat-label">Room</div><div class="stat-value">' + esc(roomInfo.name || roomInfo.room_name || ('Room ' + room)) + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Users</div><div class="stat-value">' + esc(String(d.totalUsers ?? 0)) + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Seated</div><div class="stat-value">' + esc(String(seated)) + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Owner</div><div class="stat-value">' + esc(String(roomInfo.creator_id || '—')) + '</div></div>' +
      '</div>' +
      '<p class="desc small">' + (roomInfo.is_private ? 'Private room' : 'Public room') +
        (roomInfo.topic || roomInfo.description ? ' · ' + esc(roomInfo.topic || roomInfo.description) : '') + '</p>' +
      (d.totalUsers ? '' : '<p class="desc small" style="color:var(--warn)">The room returned no users; it may be offline, empty, or the id is not a live room.</p>');
  } catch (e) {
    out.innerHTML = '<span class="status err"><span class="dot"></span>' + esc(e.message) + '</span>';
  }
}

/* ---------- send ---------- */

function gssLog(line) {
  GSS.log.push(String(line));
  if (GSS.log.length > 150) GSS.log.shift();
  const el = document.getElementById('gss_log');
  if (el) el.innerHTML = '<pre>' + esc(GSS.log.join('\n')) + '</pre>';
}

function gssStop() {
  GSS.stop = true;
  gssLog('Stop requested; finishing the current sender.');
}

function gssSendOne(user, frame) {
  return new Promise(resolve => {
    let done = false;
    let failed = false;
    let ws;
    const host = String(window.APP_BASE || 'https://bigstarvoice.online')
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '');
    const url = 'wss://' + host + '/ws/gifts?user_id=' + encodeURIComponent(user.id) +
      '&username=' + encodeURIComponent(user.username || user.name || user.id) +
      '&name=' + encodeURIComponent(user.name || user.username || user.id) +
      '&room_id=' + encodeURIComponent(frame.room_id);

    const finish = (state) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { ws.close(); } catch (e) {}
      resolve(failed && state === 'sent' ? 'error' : state);
    };

    try {
      ws = new WebSocket(url);
    } catch (e) {
      gssLog('WS create failed for ' + user.name + ': ' + e.message);
      resolve('error');
      return;
    }

    const timer = setTimeout(() => finish('timeout'), 9000);

    ws.onopen = () => {
      try {
        ws.send(JSON.stringify({ action: 'join_room', room_id: frame.room_id, user_id: Number(user.id) }));
        setTimeout(() => {
          if (done) return;
          try {
            ws.send(JSON.stringify(frame));
            gssLog('>> ' + user.name + ' ' + JSON.stringify(frame));
          } catch (e) {
            finish('error');
            return;
          }
          setTimeout(() => finish('sent'), 1200);
        }, 350);
      } catch (e) {
        finish('error');
      }
    };

    ws.onmessage = (ev) => {
      const text = String(ev.data).slice(0, 300);
      gssLog('<< ' + user.name + ': ' + text);
      try {
        const m = JSON.parse(ev.data);
        if (m && (m.success === false || m.error || m.status === 'error')) failed = true;
      } catch (e) {}
    };

    ws.onerror = () => finish('error');
    ws.onclose = (e) => {
      if (!done) {
        if (e.code !== 1000 && e.code !== 1005) gssLog('close ' + e.code + ' for ' + user.name);
        finish(e.code === 1000 || e.code === 1005 ? 'sent' : 'closed');
      }
    };
  });
}

async function gssSend() {
  const gift = gssSelectedGift();
  const room = Number(gssVal('gss_room'));
  const receiver = Number(gssVal('gss_receiver'));
  const qty = Math.max(1, Math.trunc(Number(gssVal('gss_qty')) || 1));
  const seat = Math.max(1, Math.trunc(Number(gssVal('gss_seat')) || 1));
  const users = [...GSS.selected].map(id => GSS.byId.get(id)).filter(Boolean);
  const dry = gssChecked('gss_dry');

  if (!users.length) { gssLog('Select at least one sender first.'); return; }
  if (!room) { gssLog('Enter a room id.'); return; }
  if (!receiver) { gssLog('Enter a receiver id.'); return; }
  if (!gift) { gssLog('Select a gift.'); return; }

  const price = Number(gift.gift_price) || 0;
  const total = price * qty * users.length;
  const requiresGold = (gift.coin_type || 'gold') === 'gold';
  const lowGold = requiresGold ? users.filter(u => (Number(u.goldCoins) || 0) < price * qty).length : 0;
  const summary = 'Send "' + gift.gift_name + '" x' + qty + ' from ' + users.length + ' sender(s) to receiver ' +
    receiver + ' in room ' + room + '.\n\nEstimated cost: ' + total.toLocaleString('en-US') + ' ' +
    (gift.coin_type || 'gold') + ' (' + price.toLocaleString('en-US') + ' each).\n\n' +
    (dry ? 'DRY RUN — no sockets will be opened.' : 'LIVE SEND — each selected sender will be debited.') +
    (lowGold ? '\n\n' + lowGold + ' sender(s) have less user gold than the gift cost; those sends may fail.' : '');
  if (!confirm(summary)) return;

  GSS.stop = false;
  const btn = document.getElementById('gss_send_btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
  gssLog('=== ' + (dry ? 'DRY RUN' : 'LIVE SEND') + ' · ' + users.length + ' sender(s) · room ' + room +
    ' · receiver ' + receiver + ' · ' + gift.gift_name + ' x' + qty + ' ===');

  let ok = 0;
  let fail = 0;
  try {
    for (const u of users) {
      if (GSS.stop) { gssLog('Stopped by user.'); break; }
      const frame = {
        action: 'send_gift',
        sender_id: Number(u.id),
        receiver_id: receiver,
        gift_id: Number(gift.id),
        room_id: room,
        quantity: qty,
        seat_number: seat,
      };
      if (dry) {
        gssLog('DRY ' + u.name + ' (' + u.id + ') >> ' + JSON.stringify(frame));
        ok++;
        continue;
      }
      gssLog('SEND ' + u.name + ' (' + u.id + ')…');
      const state = await gssSendOne(u, frame);
      if (state === 'sent') ok++; else fail++;
      gssLog('  ' + u.name + ': ' + state);
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Send gift'; }
    gssLog('=== done: ' + ok + (dry ? ' previewed' : ' sent') + ', ' + fail + ' failed/unknown ===');
    gssLog('Reload all users to see the debited balances.');
  }
}

/* ---------- mount ---------- */

(function () {
  let ticks = 0;
  const t = setInterval(() => {
    try {
      if (document.getElementById('gift_senders_module')) {
        clearInterval(t);
        gssMount();
      }
    } catch (e) {}
    if (++ticks > 120) clearInterval(t);
  }, 150);
})();
