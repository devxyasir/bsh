/* ============================================================
   Official Ranking — read-only recon + what-if simulator
   - Loads official_ranking_api.php through the console server.
   - Flags duplicate aggregates, 0-tx high scores and reward
     mismatches.
   - Reads agency.php / agency_manager.php for the selected
     official's own agency, creator, members and commission preview.
   - The simulator is client-side only; no writes.
   ============================================================ */

const RANK = {
  data: null,
  event: null,
  rows: [],
  pagination: null,
  reward: null,
  viewer: null,
  selected: null,
  agency: null,
  members: null,
  commission: null,
  busy: false,
  watch: false,
  watchTimer: null,
  countdownTimer: null,
  seconds: 0,
  log: [],
};

function rankVal(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '').trim() : '';
}

function rankNum(v) {
  return Number(v) || 0;
}

function rankFull(v) {
  return rankNum(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function rankShort(v) {
  const n = rankNum(v);
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(Math.round(n));
}

async function rankApi(path) {
  const r = await fetch(path, { cache: 'no-store' });
  let d = {};
  try { d = await r.json(); } catch (e) {}
  if (!r.ok || d.ok === false) {
    throw new Error(d.error || d.message || ('HTTP ' + r.status));
  }
  return d;
}

function rankBox(label, value) {
  return '<div class="stat-box"><div class="stat-label">' + esc(label) + '</div>' +
    '<div class="stat-value">' + value + '</div></div>';
}

function rankLog(line) {
  const stamp = new Date().toLocaleTimeString();
  RANK.log.push(stamp + '  ' + line);
  if (RANK.log.length > 120) RANK.log.shift();
  const el = document.getElementById('rank_watch_log');
  if (el) el.innerHTML = '<pre>' + esc(RANK.log.join('\n')) + '</pre>';
}

function rankGroups() {
  const map = new Map();
  for (const r of RANK.rows) {
    const key = String(r.eligible_coins) + '|' + String(r.agency_count);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  }
  return map;
}

function rankDuplicateKeys() {
  const map = rankGroups();
  const out = new Set();
  for (const [key, rows] of map.entries()) if (rows.length > 1) out.add(key);
  return out;
}

/* ---------- load + render ---------- */

async function rankLoadBoard(refresh) {
  if (RANK.busy) return;
  RANK.busy = true;
  const status = document.getElementById('rank_status');
  if (status) status.innerHTML = '<span class="status info"><span class="dot"></span>Loading official board — the API takes 10–30s…</span>';

  const before = RANK.rows.map(r => ({
    id: String(r.official_user_id),
    rank: Number(r.rank || 0),
    coins: Number(r.eligible_coins || 0),
  }));

  try {
    const page = Math.max(1, Math.trunc(Number(rankVal('rank_page')) || 1));
    const limit = Math.max(1, Math.min(50, Math.trunc(Number(rankVal('rank_limit')) || 50)));
    const eventKey = rankVal('rank_event_key');
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (eventKey) qs.set('event_key', eventKey);
    if (refresh) qs.set('refresh', '1');

    const d = await rankApi('/api/ranking/board?' + qs.toString());
    const data = d.data;
    if (!data || data.success !== true) throw new Error((data && data.message) || 'Board error');

    RANK.data = data;
    RANK.event = data.event || null;
    RANK.rows = Array.isArray(data.rankings) ? data.rankings : [];
    RANK.pagination = data.pagination || null;
    RANK.reward = data.reward || null;
    RANK.viewer = data.viewer || null;
    RANK.seconds = Number(RANK.event && RANK.event.seconds_remaining) || 0;

    rankRender();
    rankCompare(before);

    const total = RANK.pagination ? RANK.pagination.total_all : RANK.rows.length;
    if (status) status.innerHTML = '<span class="status ok"><span class="dot"></span>Loaded ' +
      RANK.rows.length + ' rows · total_all ' + (total == null ? '—' : rankFull(total)) + '</span>';
  } catch (e) {
    if (status) status.innerHTML = '<span class="status err"><span class="dot"></span>' + esc(e.message) + '</span>';
    rankLog('Load failed: ' + e.message);
  } finally {
    RANK.busy = false;
    rankWatchSchedule();
  }
}

function rankCompare(before) {
  if (!before.length || !RANK.rows.length) return;
  const after = RANK.rows.map(r => ({
    id: String(r.official_user_id),
    rank: Number(r.rank || 0),
    coins: Number(r.eligible_coins || 0),
  }));
  const old = new Map(before.map(r => [r.id, r]));
  const changes = [];
  for (const r of after) {
    const b = old.get(r.id);
    if (!b) continue;
    if (r.rank !== b.rank) changes.push('rank ' + b.rank + '→' + r.rank);
    if (r.coins !== b.coins) changes.push('coins ' + rankShort(b.coins) + '→' + rankShort(r.coins));
  }
  if (changes.length) {
    const top = after.slice(0, 5).map(r => '#' + r.rank + ' ' + r.id + ' ' + rankShort(r.coins)).join(' | ');
    rankLog('Board changed: ' + changes.slice(0, 6).join('; '));
    rankLog('Top 5: ' + top);
  }
}

function rankRender() {
  rankRenderEvent();
  rankRenderSummary();
  rankRenderRows();
  rankRenderSimOptions();
  rankStartCountdown();
}

function rankRenderEvent() {
  const el = document.getElementById('rank_event');
  if (!el) return;
  const e = RANK.event || {};
  const rw = RANK.reward || {};
  const countdown = '<span id="rank_countdown">—</span>';
  el.innerHTML =
    rankBox('Event', esc(e.title || '—')) +
    rankBox('Metric', esc(e.ranking_metric || '—')) +
    rankBox('Target', rankShort(e.target_coins) + ' / $' + rankFull(e.target_usd)) +
    rankBox('Reward', esc((rw.item_name || e.reward_item_name || '—')) +
      (rw.coins ? ' · ' + rankShort(rw.coins) + ' coins' : '')) +
    rankBox('Status', esc(e.status || '—') + (e.is_finalized ? ' · finalized' : '')) +
    rankBox('Countdown', countdown);

  const meta = document.getElementById('rank_event_meta');
  if (meta) {
    meta.innerHTML = 'Event key <code>' + esc(e.event_key || '—') + '</code> · start ' + esc(e.start_at_utc || '—') +
      ' · end ' + esc(e.end_at_utc || '—') + ' · viewer ' + esc((RANK.viewer && (RANK.viewer.name || RANK.viewer.unique_user_id)) || 'Guest') +
      ' · server ' + esc((RANK.data && RANK.data.server_time_utc) || '—');
  }
}

function rankRenderSummary() {
  const el = document.getElementById('rank_summary');
  if (!el) return;
  const rows = RANK.rows;
  if (!rows.length) {
    el.innerHTML = rankBox('Top score', '—') + rankBox('Qualified', '—') + rankBox('0-tx high', '—') +
      rankBox('Duplicate groups', '—') + rankBox('Total ranked', '—') + rankBox('Reward eligible', '—');
    return;
  }
  const top = Math.max(...rows.map(r => rankNum(r.eligible_coins)));
  const qualified = rows.filter(r => r.qualified).length;
  const noTx = rows.filter(r => rankNum(r.tx_count) === 0 && rankNum(r.eligible_coins) > 0).length;
  const dupes = [...rankGroups().values()].filter(g => g.length > 1).length;
  const totalAll = RANK.pagination ? RANK.pagination.total_all : rows.length;
  const reward = rows.filter(r => r.reward_eligible).length;

  el.innerHTML =
    rankBox('Top score', rankShort(top)) +
    rankBox('Qualified', String(qualified)) +
    rankBox('0-tx high', String(noTx)) +
    rankBox('Duplicate groups', String(dupes)) +
    rankBox('Total ranked', rankFull(totalAll)) +
    rankBox('Reward eligible', String(reward));
}

function rankRenderRows() {
  const tbody = document.getElementById('rank_rows');
  if (!tbody) return;
  const dupes = rankDuplicateKeys();

  tbody.innerHTML = RANK.rows.map(r => {
    const key = String(r.eligible_coins) + '|' + String(r.agency_count);
    const isDupe = dupes.has(key);
    const noTx = rankNum(r.tx_count) === 0 && rankNum(r.eligible_coins) > 0;
    const mismatch = r.qualified && !r.reward_eligible;
    const cls = [isDupe ? 'rank-tie' : '', noTx ? 'rank-notx' : '', mismatch ? 'rank-mismatch' : ''].filter(Boolean).join(' ');
    const chips = [
      isDupe ? '<span class="chip warn">duplicate aggregate</span>' : '',
      noTx ? '<span class="chip warn">0 tx</span>' : '',
      mismatch ? '<span class="chip err">qualified / not reward</span>' : '',
      r.reward_eligible ? '<span class="chip info">reward</span>' : '',
    ].filter(Boolean).join(' ');

    return '<tr class="' + cls + '">' +
      '<td>' + esc(String(r.rank || '')) + '</td>' +
      '<td><b>' + esc(r.official_name || '') + '</b> <span class="desc small">· ' + esc(r.official_unique_id || '') + '</span>' +
        '<div class="rank-muted">internal ' + esc(String(r.official_user_id || '')) + '</div>' +
        (chips ? '<div style="margin-top:3px">' + chips + '</div>' : '') + '</td>' +
      '<td class="rank-num" title="' + esc(rankFull(r.eligible_coins)) + '">' + esc(rankShort(r.eligible_coins)) + '</td>' +
      '<td class="rank-num" title="' + esc(String(r.last_valid_tx_at || 'no valid tx')) + '">' + esc(rankFull(r.tx_count)) + '</td>' +
      '<td class="rank-num">' + esc(rankFull(r.agency_count)) + '</td>' +
      '<td>' + (r.qualified ? '<span class="chip info">yes</span>' : '<span class="desc">no</span>') + '</td>' +
      '<td>' + (r.reward_eligible ? '<span class="chip info">yes</span>' : '<span class="desc">no</span>') + '</td>' +
      '<td>' + esc(r.primary_role || '—') + '</td>' +
      '<td>' + esc(r.country_label || r.country_raw || '—') + '</td>' +
      '<td><button class="secondary" onclick="rankAgency(\'' + esc(String(r.official_user_id || '')) + '\')">Agency</button></td>' +
      '</tr>';
  }).join('') || '<tr><td colspan="10" class="empty">No rows returned.</td></tr>';

  const p = document.getElementById('rank_pagination');
  if (p && RANK.pagination) {
    p.textContent = 'page ' + RANK.pagination.page + ' · limit ' + RANK.pagination.limit +
      ' · total ' + RANK.pagination.total + ' · total_all ' + RANK.pagination.total_all +
      ' · has_more ' + RANK.pagination.has_more;
  }
}

function rankStartCountdown() {
  if (RANK.countdownTimer) clearInterval(RANK.countdownTimer);
  if (!RANK.event) return;
  let seconds = Number(RANK.event.seconds_remaining) || 0;
  const render = () => {
    const el = document.getElementById('rank_countdown');
    if (!el) return;
    if (seconds <= 0) { el.textContent = 'Ended'; return; }
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    el.textContent = d + 'd ' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  };
  render();
  RANK.countdownTimer = setInterval(() => { seconds--; render(); }, 1000);
}

/* ---------- agency / creator recon ---------- */

async function rankAgency(userId) {
  userId = String(userId || '').trim();
  const out = document.getElementById('rank_agency_out');
  if (!out) return;
  if (!userId) { out.innerHTML = '<span class="status warn"><span class="dot"></span>Enter a user_id.</span>'; return; }
  out.innerHTML = '<span class="status info"><span class="dot"></span>Reading agency for ' + esc(userId) + '…</span>';

  try {
    const d = await rankApi('/api/ranking/agency?user_id=' + encodeURIComponent(userId));
    const data = d.data || {};
    const agency = data.agency || null;

    RANK.selected = RANK.rows.find(r => String(r.official_user_id) === userId) || null;
    RANK.agency = agency;
    RANK.members = null;
    RANK.commission = null;

    if (agency) {
      try { RANK.members = (await rankApi('/api/ranking/members?agency_id=' + encodeURIComponent(agency.id))).data; } catch (e) {}
      try { RANK.commission = (await rankApi('/api/ranking/commission?agency_id=' + encodeURIComponent(agency.id) + '&user_id=' + encodeURIComponent(agency.user_id || userId))).data; } catch (e) {}
    }

    rankAgencyCard();
  } catch (e) {
    out.innerHTML = '<span class="status err"><span class="dot"></span>' + esc(e.message) + '</span>';
  }
}

async function rankQuickRecon() {
  const owner = rankVal('rank_quick_owner');
  const official = rankVal('rank_quick_official');
  await rankAgency(owner);
  const found = RANK.rows.find(r => String(r.official_user_id) === String(official) || String(r.official_unique_id) === String(official));
  if (found) {
    RANK.selected = found;
    rankAgencyCard();
    rankLog('Quick recon: agency owner ' + owner + ' + official ' + official + ' (rank ' + found.rank + ').');
  } else {
    rankLog('Official ' + official + ' not in the loaded rows; load the correct page.');
  }
}

function rankAgencyCard() {
  const out = document.getElementById('rank_agency_out');
  if (!out) return;
  const a = RANK.agency;
  const sel = RANK.selected;
  const m = RANK.members || {};
  const c = RANK.commission || {};
  const cd = (c && c.data) || {};

  if (!a && !sel) {
    out.innerHTML = '<div class="desc">No agency loaded. Use the quick recon above, or click Agency on a board row.</div>';
    return;
  }

  let html = '';
  if (sel) {
    html += '<div class="stat-grid" style="margin-bottom:8px">' +
      rankBox('Board rank', '#' + esc(String(sel.rank || '—'))) +
      rankBox('Eligible', rankShort(sel.eligible_coins)) +
      rankBox('Transactions', rankFull(sel.tx_count)) +
      rankBox('Agencies', rankFull(sel.agency_count)) +
      '</div>' +
      '<p class="desc small">Qualified: <b>' + (sel.qualified ? 'yes' : 'no') +
      '</b> · reward eligible: <b>' + (sel.reward_eligible ? 'yes' : 'no') +
      '</b> · role: ' + esc(sel.primary_role || '—') + '</p>';
  }

  if (a) {
    const selectedId = sel ? String(sel.official_user_id) : '';
    const creatorId = String(a.created_by_admin_id || '');
    let creatorNote;
    if (sel && selectedId === creatorId) {
      creatorNote = 'This agency’s creator is the selected official; its host diamonds may be part of that official’s score.';
    } else if (sel) {
      creatorNote = 'The agency creator (' + esc(creatorId || '—') + ') differs from the selected official (' +
        esc(selectedId) + '). The official’s score may aggregate agencies it created itself; this agency is not evidence of that attribution.';
    } else {
      creatorNote = 'Agency creator: ' + esc(creatorId || '—') + '.';
    }

    html += '<div class="stat-grid" style="margin-bottom:8px">' +
      rankBox('Agency', '#' + esc(String(a.id || '')) + ' ' + esc(a.agency_name || '')) +
      rankBox('Owner', esc(String(a.user_id || ''))) +
      rankBox('Creator', esc(String(a.created_by_admin_id || '—')) + ' (' + esc(a.created_by_role || '—') + ')') +
      rankBox('Country', esc(a.country || '—')) +
      '</div>' +
      '<p class="desc small">Created ' + esc(a.created_at || '—') + '. ' + creatorNote + '</p>';

    if (m && m.status === 'success') {
      html += '<div class="stat-grid" style="margin:8px 0">' +
        rankBox('Members', rankFull(m.total_members)) +
        rankBox('Active hosts', rankFull(m.active_hosts)) +
        rankBox('Tenure diamonds', rankShort(m.total_agency_tenure_diamonds)) +
        rankBox('Today diamonds', rankShort(m.total_today_agency_diamonds)) +
        '</div>';
    }
    if (cd && Object.keys(cd).length) {
      html += '<p class="desc small" style="margin-top:8px"><b>Commission preview</b> (read-only): host diamonds ' +
        rankShort(cd.host_diamonds) + ' · USD ' + esc(String(cd.commission_usd ?? '—')) +
        ' · diamonds credited ' + rankShort(cd.diamonds_credited) + '</p>';
    }
    html += '<div class="rank-actions"><button class="secondary" onclick="switchTab(\'agency\')">Open Agency tools for update/collect</button></div>';
  } else {
    html += '<p class="desc" style="color:var(--warn)">No agency record for this user.</p>';
  }

  out.innerHTML = html;
}

/* ---------- what-if simulator ---------- */

function rankRenderSimOptions() {
  const sel = document.getElementById('rank_sim_user');
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = RANK.rows.map(r =>
    '<option value="' + esc(String(r.official_user_id)) + '">#' + esc(String(r.rank)) + ' ' +
    esc(r.official_name || '') + ' · ' + rankShort(r.eligible_coins) + '</option>'
  ).join('') || '<option value="">Load the board first</option>';

  if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
  else if (RANK.rows.some(r => String(r.official_user_id) === '50081137')) sel.value = '50081137';
  else if (sel.options.length) sel.selectedIndex = 0;

  const target = document.getElementById('rank_sim_target');
  if (target && RANK.event && !target.dataset.init) {
    target.value = String(RANK.event.target_coins || target.value);
    target.dataset.init = '1';
  }
  rankSimBase();
}

function rankSimBase() {
  const sel = document.getElementById('rank_sim_user');
  const base = document.getElementById('rank_sim_base');
  if (!sel || !base) return;
  const row = RANK.rows.find(r => String(r.official_user_id) === sel.value);
  base.value = row ? String(row.eligible_coins || 0) : '';
}

function rankSimulate() {
  const out = document.getElementById('rank_sim_out');
  const sel = document.getElementById('rank_sim_user');
  if (!out || !sel) return;
  const row = RANK.rows.find(r => String(r.official_user_id) === sel.value);
  if (!row) { out.innerHTML = '<span class="status warn"><span class="dot"></span>Load the board and select an official first.</span>'; return; }

  const base = rankNum(row.eligible_coins);
  const host = Math.max(0, rankNum(rankVal('rank_sim_host')));
  const count = Math.max(0, Math.trunc(rankNum(rankVal('rank_sim_count'))));
  const add = host * count;
  const projected = base + add;
  const target = Math.max(0, rankNum(rankVal('rank_sim_target')) || (RANK.event && rankNum(RANK.event.target_coins)) || 0);
  const goal = Math.max(1, Math.trunc(rankNum(rankVal('rank_sim_goal')) || 1));
  const currentTop = Math.max(...RANK.rows.map(r => rankNum(r.eligible_coins)), 0);
  const better = RANK.rows.filter(r =>
    String(r.official_user_id) !== String(row.official_user_id) && rankNum(r.eligible_coins) > projected
  ).length;
  const rank = 1 + better;
  const qualified = projected >= target;
  const reward = qualified && rank === 1;

  const topDelta = projected - currentTop;
  const targetDelta = projected - target;
  const deltaText = topDelta >= 0
    ? 'ahead of current #1 by ' + rankShort(topDelta)
    : 'needs ' + rankShort(Math.abs(topDelta)) + ' to pass current #1';

  out.innerHTML =
    '<div class="stat-grid">' +
      rankBox('Base', rankShort(base)) +
      rankBox('Added', rankShort(add)) +
      rankBox('Projected', rankShort(projected)) +
      rankBox('Rank', '#' + rank + ' (goal #' + goal + ')') +
      rankBox('Qualified', qualified ? 'yes' : 'no') +
      rankBox('Reward eligible', reward ? 'yes' : 'no') +
    '</div>' +
    '<p class="desc small" style="margin-top:8px">' + esc(deltaText) + ' · target ' + rankShort(target) +
      ' · target delta ' + (targetDelta >= 0 ? '+' : '') + rankShort(targetDelta) + '.</p>' +
    '<p class="desc small"><b>Simulation only.</b> Assumes agencies created under this official add host diamonds to its aggregate; ' +
    'the 5B default is the test agency 1141 amount. No write is made.</p>';
}

/* ---------- watch ---------- */

function rankWatchToggle() {
  RANK.watch = !!(document.getElementById('rank_watch') || {}).checked;
  if (RANK.watch) {
    rankLog('Watch enabled: board reload every 90s.');
    if (!RANK.data) rankLoadBoard(false);
    else rankWatchSchedule();
  } else {
    if (RANK.watchTimer) clearTimeout(RANK.watchTimer);
    RANK.watchTimer = null;
    rankLog('Watch disabled.');
  }
}

function rankWatchSchedule() {
  if (RANK.watchTimer) clearTimeout(RANK.watchTimer);
  if (!RANK.watch) return;
  RANK.watchTimer = setTimeout(() => {
    RANK.watchTimer = null;
    if (RANK.watch && !RANK.busy) rankLoadBoard(true);
  }, 90000);
}

function rankNextPage() {
  const page = document.getElementById('rank_page');
  if (!page) return;
  page.value = String(Math.max(1, (Number(page.value) || 1) + 1));
  rankLoadBoard(false);
}

function rankOpenAgency() {
  if (typeof switchTab === 'function') switchTab('agency');
}

/* ---------- mount ---------- */

function rankView() {
  return `
  <style>
    #view_ranking .rank-split { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:12px; align-items:start; }
    @media (max-width:1000px){ #view_ranking .rank-split { grid-template-columns:1fr; } }
    #view_ranking .rank-actions { display:flex; gap:8px; flex-wrap:wrap; margin:8px 0; align-items:center; }
    #view_ranking .rank-check { display:inline-flex; align-items:center; gap:6px; margin:0; font-size:12px; }
    #view_ranking .rank-check input { width:auto; margin:0; }
    #view_ranking .rank-tie { background:var(--accent-soft) !important; }
    #view_ranking .rank-notx { box-shadow:inset 3px 0 0 var(--warn); }
    #view_ranking .rank-mismatch { box-shadow:inset 3px 0 0 var(--err); }
    #view_ranking .rank-muted { color:var(--muted); font-size:11px; }
    #view_ranking .rank-num { font-variant-numeric:tabular-nums; white-space:nowrap; }
  </style>

  <div class="view" id="view_ranking">
    <h2>Official Ranking — recon</h2>
    <p class="sub">Read-only view of <code>official_ranking_api.php</code>, the agency/creator attribution and the reward logic.
    No writes here; the update/collect actions remain in the <b>Agency</b> tab.</p>

    <section class="card" style="margin-bottom:12px">
      <div id="rank_event" class="stat-grid">
        <div class="stat-box"><div class="stat-label">Event</div><div class="stat-value">Load the board</div></div>
        <div class="stat-box"><div class="stat-label">Metric</div><div class="stat-value">—</div></div>
        <div class="stat-box"><div class="stat-label">Target</div><div class="stat-value">—</div></div>
        <div class="stat-box"><div class="stat-label">Reward</div><div class="stat-value">—</div></div>
        <div class="stat-box"><div class="stat-label">Status</div><div class="stat-value">—</div></div>
        <div class="stat-box"><div class="stat-label">Countdown</div><div class="stat-value">—</div></div>
      </div>
      <p class="desc small" id="rank_event_meta" style="margin-top:8px">Load the board to see the event.</p>
    </section>

    <div id="rank_summary" class="stat-grid" style="margin-bottom:12px"></div>

    <section class="card" style="margin-bottom:12px">
      <h3>Board <span class="chip info">read-only</span></h3>
      <div class="row">
        <div><label>Event key (optional)</label><input id="rank_event_key" placeholder="official_ranking_2026_12"></div>
        <div><label>Page</label><input id="rank_page" type="number" min="1" value="1"></div>
        <div><label>Limit</label><select id="rank_limit"><option>50</option><option>20</option><option>10</option></select></div>
        <div><label>Watch</label><label class="rank-check"><input type="checkbox" id="rank_watch" onchange="rankWatchToggle()"> reload every 90s</label></div>
      </div>
      <div class="rank-actions">
        <button onclick="rankLoadBoard(false)">Load board</button>
        <button class="secondary" onclick="rankLoadBoard(true)">↻ Force refresh</button>
        <button class="secondary" onclick="rankNextPage()">Next page</button>
        <button class="secondary" onclick="rankOpenAgency()">Agency tools</button>
      </div>
      <div id="rank_status" class="desc">Not loaded.</div>
      <div class="table-container" style="max-height:560px;margin-top:8px">
        <table class="table">
          <thead><tr>
            <th>#</th><th>Official</th><th>Eligible</th><th>Tx</th><th>Agencies</th>
            <th>Qualified</th><th>Reward</th><th>Role</th><th>Country</th><th></th>
          </tr></thead>
          <tbody id="rank_rows"><tr><td colspan="10" class="empty">Load the board to start.</td></tr></tbody>
        </table>
      </div>
      <p class="desc small" style="margin-top:6px">API note: limit 50 caps the board at 50 rows; page 2 with limit 50 is empty.
        Use limit 10 for later pages. <span id="rank_pagination"></span></p>
    </section>

    <div class="rank-split">
      <section class="card">
        <h3>Agency / creator recon</h3>
        <p class="desc">Read an official’s own agency, its creator, members and commission preview. The official score may
        aggregate agencies created by this creator; compare the board’s eligible coins with the agency’s today/tenure diamonds.</p>
        <div class="row">
          <div><label>Agency owner user_id</label><input id="rank_quick_owner" value="60080090"></div>
          <div><label>Target official user_id</label><input id="rank_quick_official" value="50081137"></div>
        </div>
        <div class="rank-actions">
          <button onclick="rankQuickRecon()">Read agency + find official</button>
          <button class="secondary" onclick="rankAgency(rankVal('rank_quick_owner'))">Read owner agency</button>
        </div>
        <div id="rank_agency_out" class="out" style="margin-top:8px">No agency loaded.</div>
      </section>

      <section class="card">
        <h3>What-if simulator</h3>
        <p class="desc">Simulation only. It assumes the creator/aggregate model observed on the test agency: host diamonds added
        through agencies created under the selected official increase that official’s eligible coins.</p>
        <div class="row">
          <div><label>Official</label><select id="rank_sim_user" onchange="rankSimBase()"></select></div>
          <div><label>Base eligible</label><input id="rank_sim_base" readonly></div>
          <div><label>Host diamonds / agency</label><input id="rank_sim_host" type="number" min="0" value="5000000000"></div>
          <div><label>Agencies</label><input id="rank_sim_count" type="number" min="0" value="12"></div>
        </div>
        <div class="row">
          <div><label>Target coins</label><input id="rank_sim_target" type="number" min="0" value="35000000000"></div>
          <div><label>Rank goal</label><input id="rank_sim_goal" type="number" min="1" value="1"></div>
        </div>
        <div class="rank-actions"><button onclick="rankSimulate()">Simulate</button></div>
        <div id="rank_sim_out" class="out" style="margin-top:8px">Select an official and simulate.</div>
      </section>
    </div>

    <section class="card" style="margin-top:12px">
      <h3>Watch log</h3>
      <p class="desc">When Watch is enabled, the board reloads every 90 seconds and records top-score/rank changes. This is read-only.</p>
      <div id="rank_watch_log" class="out"><span class="log">No watch events yet.</span></div>
    </section>
  </div>`;
}

function rankMount() {
  if (document.getElementById('view_ranking')) return;
  const bar = document.getElementById('tabbar');
  const views = document.getElementById('views');
  if (!bar || !views || !document.getElementById('view_sql')) return;
  views.insertAdjacentHTML('beforeend', rankView());
  const b = document.createElement('button');
  b.className = 'tab';
  b.dataset.tab = 'ranking';
  b.textContent = 'Official Ranking';
  b.onclick = () => {
    switchTab('ranking');
    if (!RANK.data && !RANK.busy) rankLoadBoard(false);
  };
  bar.appendChild(b);

  if (location.pathname.replace(/\/+$/, '') === '/ranking') {
    setTimeout(() => { switchTab('ranking'); rankLoadBoard(false); }, 1600);
  }
}

document.addEventListener('DOMContentLoaded', () => setTimeout(rankMount, 150));
setTimeout(rankMount, 700);

/* Load the board when the Ranking tab is opened from either the sidebar or the tabbar. */
(function () {
  if (window.__rankingWrapped) return;
  const inner = window.switchTab;
  if (typeof inner !== 'function') return;
  window.switchTab = function (name) {
    inner(name);
    if (name === 'ranking' && !RANK.data && !RANK.busy) rankLoadBoard(false);
  };
  window.__rankingWrapped = true;
})();
