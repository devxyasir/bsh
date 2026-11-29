/* ============================================================
   Economy & ranking history
   - TransactionHistoryApi.php per user (all/sent/received).
   - Directory from get_all_users.php.
   - Ranking snapshots from the official board.
   ============================================================ */

const HIST = {
  users: [],
  user: null,
  data: null,
  rows: [],
  categories: [],
  page: 1,
  limit: 20,
  type: 'all',
  all: false,
  busy: false,
  dirBusy: false,
  rank: null,
  points: [],
};

function histVal(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '').trim() : '';
}

function histNum(v) {
  return Number(v) || 0;
}

function histFmt(v) {
  return histNum(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function histShort(v) {
  const n = histNum(v);
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(Math.round(n));
}

async function histApi(path) {
  const r = await fetch(path, { cache: 'no-store' });
  let d = {};
  try { d = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error((d && (d.message || d.error)) || ('HTTP ' + r.status));
  return d;
}

/* ---------- directory ---------- */

async function histLoadDirectory() {
  if (HIST.dirBusy) return;
  HIST.dirBusy = true;
  const out = document.getElementById('hist_directory');
  if (!out) { HIST.dirBusy = false; return; }
  out.innerHTML = '<div class="status info"><span class="dot"></span>Loading user directory…</div>';
  try {
    const d = await histApi('/api/users?limit=2000');
    HIST.users = Array.isArray(d.users) ? d.users : [];
    histRenderDirectory();
  } catch (e) {
    out.innerHTML = '<span class="status err"><span class="dot"></span>' + esc(e.message) + '</span>';
  } finally {
    HIST.dirBusy = false;
  }
}

function histRenderDirectory() {
  const out = document.getElementById('hist_directory');
  if (!out) return;
  const q = histVal('hist_search').toLowerCase();
  const rows = HIST.users.filter(u => {
    if (!q) return true;
    return [u.id, u.unique_user_id, u.name, u.email, u.country]
      .join(' ').toLowerCase().includes(q);
  }).slice(0, 300);
  out.innerHTML =
    '<div class="desc small" style="margin-bottom:6px">' + HIST.users.length.toLocaleString() + ' users loaded; showing ' + rows.length + '.</div>' +
    '<div class="table-container" style="max-height:360px"><table class="table"><thead><tr>' +
      '<th>Internal</th><th>Public</th><th>Name</th><th>Email</th><th>Country</th><th></th></tr></thead><tbody>' +
      rows.map(u =>
        '<tr><td>' + esc(String(u.id || '')) + '</td><td>' + esc(String(u.unique_user_id || '')) + '</td>' +
        '<td><b>' + esc(u.name || '') + '</b></td><td class="desc small">' + esc(u.email || '') + '</td>' +
        '<td>' + esc(u.country || '') + '</td>' +
        '<td><button class="secondary" onclick="histSelectUser(\'' + esc(String(u.id || '')) + '\')">History</button></td></tr>'
      ).join('') +
    '</tbody></table></div>';
}

async function histSelectUser(id) {
  const key = String(id || '').trim();
  if (!key) { showToast('Enter a user_id'); return; }
  let u = HIST.users.find(x => String(x.id) === key || String(x.unique_user_id) === key || String(x.email) === key);
  if (!u) {
    try {
      const r = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: 'get_user_details.php?user_id=' + encodeURIComponent(key), method: 'GET', auth: 'static' }),
      });
      const d = await r.json();
      u = d.user || null;
    } catch (e) {}
  }
  if (!u) { showToast('User not found: ' + key); return; }
  HIST.user = u;
  HIST.page = 1;
  HIST.all = false;
  HIST.data = null;
  HIST.rows = [];
  HIST.categories = [];
  document.getElementById('hist_uid').value = String(u.id || key);
  histRenderUser();
  await histLoadHistory();
  await histLoadPoints();
}

function histRenderUser() {
  const el = document.getElementById('hist_user_out');
  if (!el) return;
  const u = HIST.user;
  if (!u) { el.innerHTML = '<div class="desc">No user selected.</div>'; return; }
  el.innerHTML =
    '<div class="stat-grid">' +
      '<div class="stat-box"><div class="stat-label">User</div><div class="stat-value">' + esc(u.name || u.username || '?') + '</div></div>' +
      '<div class="stat-box"><div class="stat-label">Internal / public</div><div class="stat-value">' + esc(String(u.id || '')) + ' / ' + esc(String(u.unique_user_id || '')) + '</div></div>' +
      '<div class="stat-box"><div class="stat-label">Email</div><div class="stat-value">' + esc(u.email || '—') + '</div></div>' +
      '<div class="stat-box"><div class="stat-label">Country</div><div class="stat-value">' + esc(u.country || '—') + '</div></div>' +
    '</div>';
}

/* ---------- transactions ---------- */

async function histLoadHistory() {
  if (!HIST.user) { showToast('Select a user first'); return; }
  if (HIST.busy) return;
  HIST.busy = true;
  const status = document.getElementById('hist_status');
  if (status) status.innerHTML = '<span class="status info"><span class="dot"></span>Loading transactions…</span>';

  const type = histVal('hist_type') || 'all';
  const page = Math.max(1, Math.trunc(Number(histVal('hist_page')) || 1));
  const limit = Math.max(1, Math.min(100, Math.trunc(Number(histVal('hist_limit')) || 20)));

  try {
    const d = await histApi('/api/transaction-history?user_id=' + encodeURIComponent(HIST.user.id) +
      '&type=' + encodeURIComponent(type) + '&page=' + page + '&limit=' + limit);
    if (d.status !== 'success' || !d.data) throw new Error(d.message || 'History error');
    HIST.data = d.data;
    HIST.rows = d.data.transactions || [];
    HIST.page = Number(d.data.current_page) || page;
    HIST.limit = limit;
    HIST.type = type;
    HIST.all = false;
    HIST.categories = [...new Set(HIST.rows.map(r => r.transaction_type).filter(Boolean))].sort();
    histRender();
    if (status) status.innerHTML = '<span class="status ok"><span class="dot"></span>Page ' + HIST.page +
      ' / ' + (d.data.total_pages || '—') + ' · ' + HIST.rows.length + ' rows</span>';
  } catch (e) {
    if (status) status.innerHTML = '<span class="status err"><span class="dot"></span>' + esc(e.message) + '</span>';
  } finally {
    HIST.busy = false;
  }
}

async function histLoadAll() {
  if (!HIST.user) { showToast('Select a user first'); return; }
  if (!confirm('Load the full transaction history? This can be thousands of rows and may take a while.')) return;
  if (HIST.busy) return;
  HIST.busy = true;
  const status = document.getElementById('hist_status');
  if (status) status.innerHTML = '<span class="status info"><span class="dot"></span>Loading all pages (cap 200 × 100 rows)…</span>';
  const type = histVal('hist_type') || 'all';
  try {
    const d = await histApi('/api/transaction-history/all?user_id=' + encodeURIComponent(HIST.user.id) +
      '&type=' + encodeURIComponent(type) + '&limit=100&maxPages=200');
    if (d.status !== 'success' || !d.data) throw new Error(d.message || 'History error');
    HIST.data = d.data;
    HIST.rows = d.data.transactions || [];
    HIST.page = 1;
    HIST.limit = HIST.rows.length;
    HIST.type = type;
    HIST.all = true;
    HIST.categories = [...new Set(HIST.rows.map(r => r.transaction_type).filter(Boolean))].sort();
    histRender();
    if (status) status.innerHTML = '<span class="status ok"><span class="dot"></span>Loaded ' +
      HIST.rows.length.toLocaleString() + ' rows in ' + d.data.pages + ' page(s)</span>';
  } catch (e) {
    if (status) status.innerHTML = '<span class="status err"><span class="dot"></span>' + esc(e.message) + '</span>';
  } finally {
    HIST.busy = false;
  }
}

function histRender() {
  const data = HIST.data || {};
  const summary = document.getElementById('hist_summary');
  if (summary) {
    summary.innerHTML =
      '<div class="stat-box"><div class="stat-label">Total transactions</div><div class="stat-value">' + histFmt(data.total_transactions) + '</div></div>' +
      '<div class="stat-box"><div class="stat-label">Page gold sent</div><div class="stat-value">' + histShort(data.total_sent) + '</div></div>' +
      '<div class="stat-box"><div class="stat-label">Page diamonds received</div><div class="stat-value">' + histShort(data.total_received) + '</div></div>' +
      '<div class="stat-box"><div class="stat-label">Page / total pages</div><div class="stat-value">' + esc(String(data.current_page || HIST.page)) + ' / ' + esc(String(data.total_pages || '—')) + '</div></div>' +
      '<div class="stat-box"><div class="stat-label">Rows shown</div><div class="stat-value">' + histFmt(HIST.rows.length) + '</div></div>';
  }

  const cat = document.getElementById('hist_category');
  if (cat) {
    const prev = cat.value;
    cat.innerHTML = '<option value="">all categories</option>' +
      HIST.categories.map(c => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('');
    if (prev && [...cat.options].some(o => o.value === prev)) cat.value = prev;
  }

  const out = document.getElementById('hist_rows');
  if (!out) return;
  const filter = histVal('hist_category');
  const rows = HIST.rows.filter(r => !filter || r.transaction_type === filter);
  out.innerHTML = rows.map(r => {
    const amount = histNum(r.amount);
    const gold = histNum(r.gold_coins_sent);
    const diamond = histNum(r.diamond_coins_received);
    const party = r.other_party ? (r.other_party + (r.other_party_id ? ' · ' + r.other_party_id : '')) : '—';
    const room = r.room_name ? (r.room_name + (r.seat_number ? ' · seat ' + r.seat_number : '')) : '—';
    return '<tr>' +
      '<td class="desc small" style="white-space:nowrap">' + esc(r.timestamp || '') + '</td>' +
      '<td>' + esc(r.type || '') + '</td>' +
      '<td><b>' + esc(r.transaction_type || '') + '</b></td>' +
      '<td class="rank-num" title="' + esc(histFmt(amount)) + '">' + esc(histShort(amount)) + '</td>' +
      '<td>' + esc(party) + '</td>' +
      '<td>' + esc(room) + '</td>' +
      '<td class="rank-num">' + esc(histShort(gold)) + '</td>' +
      '<td class="rank-num">' + esc(histShort(diamond)) + '</td>' +
      '<td class="desc small">' + esc(r.description || '') + '</td>' +
      '</tr>';
  }).join('') || '<tr><td colspan="9" class="empty">No transactions for this filter/page.</td></tr>';

  const page = document.getElementById('hist_page');
  if (page && !HIST.all) page.value = String(HIST.page);
}

function histPrev() {
  const page = document.getElementById('hist_page');
  if (!page) return;
  page.value = String(Math.max(1, (Number(page.value) || 1) - 1));
  histLoadHistory();
}

function histNext() {
  const page = document.getElementById('hist_page');
  if (!page) return;
  page.value = String((Number(page.value) || 1) + 1);
  histLoadHistory();
}

/* ---------- ranking ---------- */

async function histLoadRank() {
  if (!HIST.user) { showToast('Select a user first'); return; }
  const out = document.getElementById('hist_rank_out');
  if (!out) return;
  out.innerHTML = '<span class="status info"><span class="dot"></span>Loading official rank — the board API takes 10–30s…</span>';
  try {
    const d = await histApi('/api/ranking/board?page=1&limit=50&user_id=' + encodeURIComponent(HIST.user.id));
    const data = d.data || {};
    const viewer = data.viewer || {};
    const row = (data.rankings || []).find(r => String(r.official_user_id) === String(HIST.user.id)) || null;
    const rankValue = viewer.official_rank != null ? viewer.official_rank : (row && row.rank != null ? row.rank : '—');
    const coinsValue = viewer.official_coins != null ? viewer.official_coins : (row ? row.eligible_coins : 0);
    const qualifiedValue = viewer.official_qualified || (row && row.qualified);
    const rewardValue = viewer.official_reward_eligible || (row && row.reward_eligible);
    HIST.rank = { viewer, row };
    out.innerHTML =
      '<div class="stat-grid">' +
        '<div class="stat-box"><div class="stat-label">Official</div><div class="stat-value">' + (viewer.is_official ? 'yes' : 'no') + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Rank</div><div class="stat-value">' + esc(String(rankValue)) + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Eligible coins</div><div class="stat-value">' + histShort(coinsValue) + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Qualified</div><div class="stat-value">' + (qualifiedValue ? 'yes' : 'no') + '</div></div>' +
        '<div class="stat-box"><div class="stat-label">Reward eligible</div><div class="stat-value">' + (rewardValue ? 'yes' : 'no') + '</div></div>' +
      '</div>' +
      (row ? '<p class="desc small">tx ' + histFmt(row.tx_count) + ' · agencies ' + histFmt(row.agency_count) + ' · role ' + esc(row.primary_role || '—') + '</p>' : '<p class="desc small">Not in the loaded top 50; viewer data only.</p>');
  } catch (e) {
    out.innerHTML = '<span class="status err"><span class="dot"></span>' + esc(e.message) + '</span>';
  }
}

async function histLoadPoints() {
  if (!HIST.user) return;
  const out = document.getElementById('hist_points');
  if (!out) return;
  try {
    const d = await histApi('/api/ranking/history?user_id=' + encodeURIComponent(HIST.user.id) + '&limit=100');
    HIST.points = d.points || [];
    out.innerHTML = HIST.points.length
      ? '<div class="table-container" style="max-height:260px"><table class="table"><thead><tr><th>Time</th><th>Rank</th><th>Eligible</th><th>Tx</th><th>Agencies</th><th>Qualified</th><th>Reward</th></tr></thead><tbody>' +
        HIST.points.map(p =>
          '<tr><td class="desc small">' + esc(new Date(p.at).toLocaleString()) + '</td>' +
          '<td>#' + esc(String(p.rank)) + '</td><td class="rank-num">' + histShort(p.eligible) + '</td>' +
          '<td class="rank-num">' + histFmt(p.tx) + '</td><td class="rank-num">' + histFmt(p.agencies) + '</td>' +
          '<td>' + (p.qualified ? 'yes' : 'no') + '</td><td>' + (p.reward ? 'yes' : 'no') + '</td></tr>'
        ).join('') + '</tbody></table></div>'
      : '<div class="desc">No snapshots yet. Load/watch the Ranking tab to record board snapshots.</div>';
  } catch (e) {
    out.innerHTML = '<span class="status err"><span class="dot"></span>' + esc(e.message) + '</span>';
  }
}

/* ---------- view ---------- */

function histView() {
  return `
  <style>
    #view_history .hist-actions { display:flex; gap:8px; flex-wrap:wrap; margin:8px 0; align-items:center; }
    #view_history .hist-check { display:inline-flex; align-items:center; gap:6px; margin:0; font-size:12px; }
    #view_history .hist-check input { width:auto; margin:0; }
    #view_history .rank-num { font-variant-numeric:tabular-nums; white-space:nowrap; }
  </style>

  <div class="view" id="view_history">
    <h2>Economy & ranking history</h2>
    <p class="sub">Per-user ledger from <code>TransactionHistoryApi.php</code>: coin-seller activity, red envelopes,
    room gifts, invite/recharge income and the rest. Ranking snapshots show the official rank/eligible trend over time.</p>

    <section class="card" style="margin-bottom:12px">
      <h3>User lookup</h3>
      <div class="row">
        <div><label>user_id (internal or public)</label><input id="hist_uid" placeholder="60080090"></div>
        <div><label>Directory search</label><input id="hist_search" placeholder="name, email, id" oninput="histRenderDirectory()"></div>
      </div>
      <div class="hist-actions">
        <button onclick="histSelectUser(histVal('hist_uid'))">Load user history</button>
        <button class="secondary" onclick="histLoadDirectory()">Load user directory</button>
      </div>
      <div id="hist_user_out" class="out" style="margin-top:8px">No user selected.</div>
      <div id="hist_directory" class="out" style="margin-top:8px">Load the directory to browse all users.</div>
    </section>

    <section class="card" style="margin-bottom:12px">
      <h3>Transactions</h3>
      <div class="row">
        <div><label>Type</label><select id="hist_type">
          <option value="all">all</option><option value="sent">sent</option><option value="received">received</option>
        </select></div>
        <div><label>Category</label><select id="hist_category" onchange="histRender()"><option value="">all categories</option></select></div>
        <div><label>Page</label><input id="hist_page" type="number" min="1" value="1"></div>
        <div><label>Limit</label><select id="hist_limit"><option>20</option><option>50</option><option>100</option></select></div>
      </div>
      <div class="hist-actions">
        <button onclick="histLoadHistory()">Load history</button>
        <button class="secondary" onclick="histPrev()">Prev</button>
        <button class="secondary" onclick="histNext()">Next</button>
        <button class="secondary" onclick="histLoadAll()">Load all pages</button>
      </div>
      <div id="hist_status" class="desc">Select a user first.</div>
      <div id="hist_summary" class="stat-grid" style="margin:8px 0"></div>
      <div class="table-container" style="max-height:520px">
        <table class="table">
          <thead><tr>
            <th>Time</th><th>Dir</th><th>Category</th><th>Amount</th><th>Other party</th>
            <th>Room / seat</th><th>Gold sent</th><th>Diamonds received</th><th>Description</th>
          </tr></thead>
          <tbody id="hist_rows"><tr><td colspan="9" class="empty">No history loaded.</td></tr></tbody>
        </table>
      </div>
      <p class="desc small">The API reports totals per page; use “Load all pages” for the full ledger (cap 200 × 100 rows).</p>
    </section>

    <div class="hist-split" style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:start">
      <section class="card">
        <h3>Official rank</h3>
        <p class="desc">Current official rank/eligible coins for the selected user. The board call also records a ranking snapshot.</p>
        <div class="hist-actions"><button onclick="histLoadRank()">Load official rank</button></div>
        <div id="hist_rank_out" class="out" style="margin-top:8px">Select a user.</div>
      </section>
      <section class="card">
        <h3>Ranking snapshots</h3>
        <p class="desc">Recorded whenever the Ranking board loads (page 1, limit 50). Watch/refresh the board to build the trend.</p>
        <div class="hist-actions"><button class="secondary" onclick="histLoadPoints()">Refresh snapshots</button></div>
        <div id="hist_points" class="out" style="margin-top:8px">No snapshots loaded.</div>
      </section>
    </div>
  </div>`;
}

function histMount() {
  if (document.getElementById('view_history')) return;
  const bar = document.getElementById('tabbar');
  const views = document.getElementById('views');
  if (!bar || !views || !document.getElementById('view_sql')) return;
  views.insertAdjacentHTML('beforeend', histView());
  const b = document.createElement('button');
  b.className = 'tab';
  b.dataset.tab = 'history';
  b.textContent = 'Economy History';
  b.onclick = () => {
    switchTab('history');
    if (!HIST.users.length) histLoadDirectory();
  };
  bar.appendChild(b);

  if (location.pathname.replace(/\/+$/, '') === '/history') {
    setTimeout(() => { switchTab('history'); histLoadDirectory(); }, 1600);
  }
}

document.addEventListener('DOMContentLoaded', () => setTimeout(histMount, 160));
setTimeout(histMount, 720);

/* Load the directory when the History tab is opened from either navigation path. */
(function () {
  if (window.__historyWrapped) return;
  const inner = window.switchTab;
  if (typeof inner !== 'function') return;
  window.switchTab = function (name) {
    inner(name);
    if (name === 'history' && !HIST.users.length) histLoadDirectory();
  };
  window.__historyWrapped = true;
})();
