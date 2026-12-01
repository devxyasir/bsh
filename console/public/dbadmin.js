/* ============================================================
   DB Admin - direct MySQL operations through the per-domain bridge.
   Tokens stay server-side; this module only calls /api/dbadmin/call.
   ============================================================ */

const DBA = {
  domains: {},
  domain: 'bigstar',
  tables: [],
  table: '',
  columns: [],
  rows: [],
  offset: 0,
  limit: 50,
  filters: [],
  bundle: null,
  editing: null,
  creating: false,
  lookups: { roles: [], badges: [], admins: [], gifts: [], vip_items: [] },
};

function dbaH(s) { return esc(s == null ? '' : String(s)); }
function dbaVal(id) {
  const el = document.getElementById(id);
  return el ? String(el.value == null ? '' : el.value).trim() : '';
}
function dbaNum(id, fallback) {
  const n = Number(dbaVal(id));
  return Number.isFinite(n) ? n : fallback;
}
function dbaStatus(kind, html) {
  return '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}

function dbaLookupOptions(kind, selected) {
  const list = (DBA.lookups && DBA.lookups[kind]) || [];
  const sel = selected == null ? '' : String(selected);
  const none = '<option value="">Select ' + dbaH(kind) + '…</option>';
  if (!list.length) return none;
  return none + list.map(x => {
    let label = '';
    if (kind === 'admins') label = (x.username || '') + ' (#' + x.id + ', ' + (x.role || '') + ')';
    else if (kind === 'gifts') label = (x.gift_name || '') + ' (#' + x.id + ', ' + (x.gift_price || '') + ')';
    else if (kind === 'vip_items') label = (x.item_name || '') + ' (#' + x.id + ', ' + (x.price || '') + ')';
    else label = (x.name || '') + ' (#' + x.id + ')';
    return '<option value="' + dbaH(x.id) + '"' + (String(x.id) === sel ? ' selected' : '') + '>' + dbaH(label) + '</option>';
  }).join('');
}

function dbaFillLookups() {
  const map = { dba_admin_id: 'admins', dbu_role_id: 'roles', dbu_badge_id: 'badges' };
  for (const [id, kind] of Object.entries(map)) {
    const el = document.getElementById(id);
    if (!el) continue;
    const current = el.value || (id === 'dba_admin_id' ? '4' : '');
    el.innerHTML = dbaLookupOptions(kind, current);
    if (current) el.value = current;
  }
}

async function dbaLoadLookups() {
  try {
    const d = await dbaCall('lookups');
    DBA.lookups = d.data || DBA.lookups;
    dbaFillLookups();
  } catch (e) {
    // The user panel still works with the current values if lookups fail.
  }
}

async function dbaCall(action, payload = {}) {
  const r = await fetch('/api/dbadmin/call', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain: DBA.domain, action, payload }),
  });
  const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON' }));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

function dbaView() {
  return `
  <div class="view" id="view_dbadmin">
    <h2>DB Admin</h2>
    <p class="sub">Direct MySQL admin for Big Star, Fairy Star and King Star. Reads happen first; writes are diffed,
    confirmed and audited. Delete is only available from an explicit button and requires typing <code>DELETE</code>.
    The bridge tokens stay server-side.</p>

    <div class="cards">
      <div class="card">
        <h3><span class="card-title-left">Quick tools</span> <span class="chip info">table groups</span></h3>
        <p class="desc">One-click entry points into the real tables. Each opens the table browser with that table; User ops jumps to the full user editor.</p>
        <div class="inline" style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="secondary" onclick="dbaFocusUser()">User ops</button>
          <button class="secondary" onclick="dbaOpenTable('coin_transactions')">Coin ledger</button>
          <button class="secondary" onclick="dbaOpenTable('gift_transactions')">Gift ledger</button>
          <button class="secondary" onclick="dbaOpenTable('user_vips')">VIP assignments</button>
          <button class="secondary" onclick="dbaOpenTable('user_svips')">SVIP assignments</button>
          <button class="secondary" onclick="dbaOpenTable('user_mastermind')">Mastermind</button>
          <button class="secondary" onclick="dbaOpenTable('user_roles')">Roles</button>
          <button class="secondary" onclick="dbaOpenTable('user_admin_badges')">Badges</button>
          <button class="secondary" onclick="dbaOpenTable('agencies')">Agencies</button>
          <button class="secondary" onclick="dbaOpenTable('gifts')">Gifts</button>
          <button class="secondary" onclick="dbaOpenTable('rooms')">Rooms</button>
          <button class="secondary" onclick="dbaOpenTable('user_bans')">Moderation</button>
          <button class="secondary" onclick="dbaOpenTable('withdrawal_requests')">Withdrawals</button>
          <button class="secondary" onclick="dbaOpenTable('vip_levels_config')">VIP config</button>
          <button class="secondary" onclick="dbaOpenTable('svip_levels_config')">SVIP config</button>
          <button class="secondary" onclick="dbaOpenTable('level_config')">Level config</button>
          <button class="secondary" onclick="dbaOpenTable('app_settings')">App settings</button>
        </div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">Domains</span> <span class="chip info">server-side bridge</span></h3>
        <div id="dba_domains" class="inline" style="display:flex;gap:8px;flex-wrap:wrap;">Loading status…</div>
        <div id="dba_domain_status" class="out" style="margin-top:8px"><span class="log">Checking bridges…</span></div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">Admin accounts</span> <span class="chip warn">panel staff · real writes</span></h3>
        <p class="desc">Manages the <code>admins</code> table of the selected domain. The password is hashed inside that
        domain's own PHP (<code>password_hash</code>) and never stored in plain text. Each change writes an
        <code>admin_logs</code> row with the acting admin id.</p>
        <div class="row">
          <div><label>Domain</label><select id="dba_adm_domain" onchange="dbaAdminsLoad()">${dbaDomainOptions()}</select></div>
          <div style="display:flex;align-items:flex-end;gap:8px;"><button class="secondary" onclick="dbaAdminsLoad()">Reload admins</button></div>
        </div>
        <div id="dba_admins" class="out"><span class="log">Load a domain to list its panel accounts.</span></div>
        <div class="row">
          <div><label>New username</label><input id="dba_adm_user" placeholder="staff_name" autocomplete="off"></div>
          <div><label>Password (min 8)</label><input id="dba_adm_pass" type="password" autocomplete="new-password"></div>
          <div><label>Role</label><select id="dba_adm_role">
            <option value="admin">admin (full)</option>
            <option value="super_admin">super_admin (country)</option>
            <option value="assistant_manager">assistant_manager</option>
            <option value="sub_admin">sub_admin</option>
            <option value="bd">bd</option>
            <option value="cs_team">cs_team</option>
            <option value="customer_service">customer_service</option>
          </select></div>
          <div><label>Country</label><input id="dba_adm_country" value="Global"></div>
        </div>
        <div class="inline" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
          <div><label>Acting admin id (audit)</label><input id="dba_adm_actor" value="1" inputmode="numeric" style="width:90px"></div>
          <div style="display:flex;align-items:flex-end;"><button onclick="dbaAdminCreate()">Create admin</button></div>
        </div>
        <div id="dba_adm_out" class="out" style="margin-top:8px;"></div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">User admin</span> <span class="chip accent">fetch → edit → confirm</span></h3>
        <div class="row">
          <div><label>User id or unique_user_id</label><input id="dba_uid" placeholder="60080090 or 55751533"></div>
          <div style="display:flex;align-items:flex-end;gap:8px;">
            <button onclick="dbaLoadUser()">Load user</button>
            <button class="secondary" onclick="dbaClearUser()">Clear</button>
          </div>
        </div>
        <div id="dba_user" class="out"><span class="log">Load a user to see coins, levels, VIP/SVIP, mastermind, roles and badges.</span></div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">Admin actions</span> <span class="chip warn">direct DB · confirm first</span></h3>
        <p class="desc">Business actions write the real tables, not the old API. Coins are written to <code>users</code> + <code>user_coins</code> with an <code>admin_coin_transactions</code> ledger row. Bans write <code>user_bans</code> + <code>user_ban_history</code>.</p>
        <div class="row">
          <div><label>Admin id (actor)</label><select id="dba_admin_id">${dbaLookupOptions('admins', 4)}</select></div>
          <div><label>Admin note</label><div class="desc small">Created admin <b>test</b> (id 4, role admin, Global) is the default actor.</div></div>
        </div>

        <div class="inline" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;">
          <button class="secondary" onclick="dbaTool('coin')">Coins</button>
          <button class="secondary" onclick="dbaTool('ban')">Ban</button>
          <button class="secondary" onclick="dbaTool('plan','vip')">VIP</button>
          <button class="secondary" onclick="dbaTool('plan','svip')">SVIP</button>
          <button class="secondary" onclick="dbaTool('plan','mastermind')">Mastermind</button>
          <button class="secondary" onclick="dbaTool('withdraw')">Withdrawals</button>
          <button class="secondary" onclick="dbaTool('ranking')">Ranking</button>
          <button class="secondary" onclick="dbaTool('setting')">Settings</button>
          <button class="secondary" onclick="dbaTool('feedback')">Feedback</button>
          <button class="secondary" onclick="dbaTool('logs')">User logs</button>
        </div>
        <div id="dba_actions_out" class="out" style="margin-bottom:8px;"><span class="log">Pick a tool above.</span></div>

        <div class="dba-tool" data-tool="coin" style="display:block;">
          <h3><span class="card-title-left">Coins</span></h3>
          <div class="row">
            <div><label>User id</label><input id="dba_g_uid" placeholder="60080090"></div>
            <div><label>Gold delta</label><input id="dba_g_gold" type="number" step="0.01" value="0"></div>
            <div><label>Diamond delta</label><input id="dba_g_diamond" type="number" step="0.01" value="0"></div>
            <div><label>Reason</label><input id="dba_g_reason" placeholder="admin adjustment"></div>
          </div>
          <button onclick="dbaGrant()">Apply coin change</button>
        </div>

        <div class="dba-tool" data-tool="ban" style="display:none;">
          <h3><span class="card-title-left">Ban / unban</span></h3>
          <div class="row">
            <div><label>User id</label><input id="dba_b_uid" placeholder="60080090"></div>
            <div><label>Action</label><select id="dba_b_op"><option value="ban">ban</option><option value="unban">unban</option></select></div>
            <div><label>Days (0 = permanent)</label><input id="dba_b_days" type="number" min="0" value="0"></div>
            <div><label>Reason</label><input id="dba_b_reason" placeholder="reason"></div>
          </div>
          <button onclick="dbaBan()">Apply ban change</button>
        </div>

        <div class="dba-tool" data-tool="plan" style="display:none;">
          <h3><span class="card-title-left">VIP / SVIP / Mastermind</span></h3>
          <div class="row">
            <div><label>User id</label><input id="dba_p_uid" placeholder="60080090"></div>
            <div><label>Type</label><select id="dba_p_type"><option value="vip">VIP</option><option value="svip">SVIP</option><option value="mastermind">Mastermind</option></select></div>
            <div><label>Action</label><select id="dba_p_op"><option value="grant">grant / extend</option><option value="remove">remove</option></select></div>
            <div><label>Level</label><input id="dba_p_level" type="number" min="1" value="1"></div>
            <div><label>Days</label><input id="dba_p_days" type="number" min="0" value="30"></div>
            <div><label>Note</label><input id="dba_p_note" placeholder="grant note"></div>
          </div>
          <button onclick="dbaPlan()">Apply plan</button>
        </div>

        <div class="dba-tool" data-tool="withdraw" style="display:none;">
          <h3><span class="card-title-left">Withdrawal review</span></h3>
          <div class="row">
            <div><label>Withdrawal id</label><input id="dba_w_id" placeholder="id"></div>
            <div><label>Action</label><select id="dba_w_op"><option value="approve">approve</option><option value="reject">reject</option><option value="paid">paid</option></select></div>
            <div><label>Note</label><input id="dba_w_note" placeholder="note"></div>
          </div>
          <button class="secondary" onclick="dbaWithdraw()">Review withdrawal</button>
        </div>

        <div class="dba-tool" data-tool="ranking" style="display:none;">
          <h3><span class="card-title-left">Ranking claim review</span></h3>
          <div class="row">
            <div><label>Claim id</label><input id="dba_r_id" placeholder="id"></div>
            <div><label>Action</label><select id="dba_r_op"><option value="approve">approve</option><option value="reject">reject</option><option value="fulfill">fulfill</option></select></div>
            <div><label>Note</label><input id="dba_r_note" placeholder="note"></div>
          </div>
          <button class="secondary" onclick="dbaRanking()">Review claim</button>
        </div>

        <div class="dba-tool" data-tool="setting" style="display:none;">
          <h3><span class="card-title-left">App setting</span></h3>
          <div class="row">
            <div><label>Setting key</label><input id="dba_s_key" placeholder="setting_key"></div>
            <div><label>Value</label><input id="dba_s_value" placeholder="value"></div>
          </div>
          <button class="secondary" onclick="dbaSetting()">Save setting</button>
        </div>

        <div class="dba-tool" data-tool="feedback" style="display:none;">
          <h3><span class="card-title-left">Feedback reply</span></h3>
          <div class="row">
            <div><label>Feedback id</label><input id="dba_f_id" placeholder="id"></div>
            <div><label>Reply</label><input id="dba_f_reply" placeholder="reply"></div>
          </div>
          <button class="secondary" onclick="dbaFeedback()">Reply</button>
        </div>

        <div class="dba-tool" data-tool="logs" style="display:none;">
          <h3><span class="card-title-left">User logs & linked tables</span></h3>
          <div class="row">
            <div><label>User id</label><input id="dba_log_uid" placeholder="60080090"></div>
          </div>
          <div class="inline" style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="secondary" onclick="dbaOpenLog('admin_coin_transactions','user_id')">Coin adjustments</button>
            <button class="secondary" onclick="dbaOpenLog('coin_transactions','sender_id')">Sent ledger</button>
            <button class="secondary" onclick="dbaOpenLog('coin_transactions','receiver_id')">Received ledger</button>
            <button class="secondary" onclick="dbaOpenLog('user_ban_history','user_id')">Ban history</button>
            <button class="secondary" onclick="dbaOpenLog('user_vips','user_id')">VIP history</button>
            <button class="secondary" onclick="dbaOpenLog('user_svips','user_id')">SVIP history</button>
            <button class="secondary" onclick="dbaOpenLog('user_mastermind','user_id')">Mastermind history</button>
            <button class="secondary" onclick="dbaOpenLog('user_roles','user_id')">Roles</button>
            <button class="secondary" onclick="dbaOpenLog('user_admin_badges','user_id')">Badges</button>
            <button class="secondary" onclick="dbaOpenLog('agencies','user_id')">Agencies created</button>
          </div>
        </div>
      </div>

      <div class="card">
        <h3><span class="card-title-left">All tables</span> <span class="chip warn">generic CRUD</span></h3>
        <div class="row">
          <div><label>Table</label><select id="dba_table" onchange="dbaTableChanged()"><option value="">Load tables…</option></select></div>
          <div style="display:flex;align-items:flex-end;gap:8px;">
            <button class="secondary" onclick="dbaLoadTables()">Reload tables</button>
            <button class="secondary" onclick="dbaLoadTable()">Load rows</button>
            <button onclick="dbaNewRow()">New row</button>
          </div>
        </div>
        <div id="dba_table_meta" class="desc small" style="margin:6px 0;">No table loaded.</div>
        <div class="row" style="align-items:flex-end;">
          <div><label>Filter column</label><select id="dba_fcol"><option value="">—</option></select></div>
          <div><label>Operator</label><select id="dba_fop"><option>=</option><option>LIKE</option><option>!=</option><option>&gt;</option><option>&lt;</option><option>&gt;=</option><option>&lt;=</option></select></div>
          <div><label>Value</label><input id="dba_fval" placeholder="value"></div>
          <div><button class="secondary" onclick="dbaAddFilter()">Add filter</button><button class="secondary" onclick="dbaClearFilters()">Clear</button></div>
        </div>
        <div id="dba_filters" class="inline" style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0;"></div>
        <div id="dba_table_out" class="out"><span class="log">Pick a table and load rows.</span></div>
        <div id="dba_row_editor" class="out"></div>
      </div>
    </div>
  </div>`;
}

/* ---------- domains ---------- */

// Shared domain picker options. Keys match .db-admin.json entries.
const CONSOLE_DOMAINS = [
  ['bigstar', 'Big Star'],
  ['fairy', 'Fairy Star'],
  ['king', 'King Star'],
  ['sukoon', 'Sukoon Star'],
];

function dbaDomainOptions(selected) {
  const want = selected || window.APP_DOMAIN_KEY || '';
  return CONSOLE_DOMAINS.map(([k, label]) =>
    '<option value="' + k + '"' + (k === want ? ' selected' : '') + '>' + label + '</option>').join('');
}

async function dbaLoadStatus() {
  const box = document.getElementById('dba_domains');
  const status = document.getElementById('dba_domain_status');
  if (!box) return;
  try {
    const r = await fetch('/api/dbadmin/status');
    const d = await r.json();
    DBA.domains = d.domains || {};
    const keys = Object.keys(DBA.domains);
    // Prefer the domain the header is switched to, then keep the current pick.
    if (window.APP_DOMAIN_KEY && DBA.domains[window.APP_DOMAIN_KEY]) DBA.domain = window.APP_DOMAIN_KEY;
    else if (keys.length && !DBA.domains[DBA.domain]) DBA.domain = keys[0];
    box.innerHTML = keys.map(k => {
      const x = DBA.domains[k];
      return '<button class="' + (k === DBA.domain ? '' : 'secondary') + '" onclick="dbaSelectDomain(\'' + dbaH(k) + '\')">' +
        dbaH(x.label || k) + ' <span class="chip ' + (x.available ? 'ok' : 'err') + '">' + (x.available ? 'online' : 'offline') + '</span></button>';
    }).join('');
    const x = DBA.domains[DBA.domain] || {};
    status.innerHTML = x.available
      ? dbaStatus('ok', dbaH(x.info && x.info.db_name || '') + ' · ' + dbaH(x.info && x.info.db_user || '') + ' · ' + dbaH(x.info && x.info.tables || '') + ' tables')
      : dbaStatus('err', dbaH(x.error || 'not available'));
    if (x.available) dbaLoadTables();
    if (x.available) dbaLoadLookups();
    const admSel = document.getElementById('dba_adm_domain');
    if (admSel && DBA.domains[DBA.domain]) admSel.value = DBA.domain;
    dbaAdminsLoad();
  } catch (e) {
    box.innerHTML = '<span class="status err">Status failed: ' + dbaH(e.message) + '</span>';
  }
}

function dbaSelectDomain(key) {
  DBA.domain = key;
  DBA.bundle = null;
  DBA.lookups = { roles: [], badges: [], admins: [], gifts: [], vip_items: [] };
  DBA.tables = [];
  DBA.table = '';
  DBA.columns = [];
  DBA.rows = [];
  DBA.filters = [];
  const u = document.getElementById('dba_user');
  if (u) u.innerHTML = '<span class="log">Load a user.</span>';
  const t = document.getElementById('dba_table_out');
  if (t) t.innerHTML = '<span class="log">Pick a table.</span>';
  const re = document.getElementById('dba_row_editor');
  if (re) re.innerHTML = '';
  dbaLoadStatus();
}

/* ---------- user ---------- */

function dbaInput(id, label, value, type = 'text', extra = '') {
  return '<div><label>' + dbaH(label) + '</label><input id="' + id + '" type="' + type + '" value="' + dbaH(value) + '" ' + extra + '></div>';
}
function dbaSelect01(id, label, value) {
  const v = String(value == null ? 0 : value);
  return '<div><label>' + dbaH(label) + '</label><select id="' + id + '">' +
    '<option value="0"' + (v === '0' ? ' selected' : '') + '>no</option>' +
    '<option value="1"' + (v === '1' ? ' selected' : '') + '>yes</option></select></div>';
}

async function dbaLoadUser() {
  const q = dbaVal('dba_uid');
  if (!q) { showToast('Enter a user id or unique_user_id'); return; }
  const box = document.getElementById('dba_user');
  if (box) box.innerHTML = dbaStatus('info', 'Fetching user…');
  try {
    if (!DBA.lookups.roles.length) await dbaLoadLookups();
    const payload = /^\d+$/.test(q) ? { user_id: Number(q) } : { unique_user_id: q };
    const d = await dbaCall('user_bundle', payload);
    DBA.bundle = d.data || {};
    dbaRenderUser();
    showToast('User loaded');
  } catch (e) {
    if (box) box.innerHTML = dbaStatus('err', dbaH(e.message));
  }
}

function dbaClearUser() {
  DBA.bundle = null;
  const box = document.getElementById('dba_user');
  if (box) box.innerHTML = '<span class="log">Load a user.</span>';
}

function dbaRenderUser() {
  const b = DBA.bundle || {};
  const u = b.user || {};
  const c = b.coins || {};
  const l = b.levels || {};
  const v = b.vip || {};
  const s = b.svip || {};
  const m = b.mastermind || {};
  const box = document.getElementById('dba_user');
  if (!box) return;
  const roles = (b.roles || []).map(r => r.name + ' (#' + r.id + ')').join(', ') || 'none';
  const badges = (b.badges || []).map(x => x.name + ' (#' + x.id + ')').join(', ') || 'none';
  const agencies = (b.agencies || []).map(a => '#' + a.id + ' ' + (a.agency_name || '') + ' / owner ' + a.user_id).join('<br>') || 'none';
  const vipLevel = Math.max(Number(u.vip_level || 0), (Number(v.is_active || 0) ? Number(v.vip_level || 0) : 0));
  const svipLevel = Math.max(Number(u.svip_level || 0), (Number(s.is_active || 0) ? Number(s.svip_level || 0) : 0));
  const gold = u.gold_coins ?? c.gold_coins ?? 0;
  const diamond = u.diamond_coins ?? c.diamond_coins ?? 0;
  const missing = [];
  if (c._missing_row) missing.push('user_coins row missing — using users fallback');
  if (l._missing_row) missing.push('user_levels row missing — using level 1 defaults');
  const summary = `
    <div class="table-container" style="max-height:320px;margin:8px 0;">
      <table class="table">
        <thead><tr><th>Field</th><th>Value</th></tr></thead>
        <tbody>
          <tr><td>User</td><td><b>#${dbaH(u.id)}</b> · ${dbaH(u.unique_user_id)} · ${dbaH(u.name)}</td></tr>
          <tr><td>Country</td><td>${dbaH(u.country || '')}</td></tr>
          <tr><td>Gold</td><td><b>${dbaH(gold)}</b></td></tr>
          <tr><td>Diamonds</td><td><b>${dbaH(diamond)}</b></td></tr>
          <tr><td>Wealth level</td><td><b>${dbaH(u.wealth_level || 0)}</b> · sending L${dbaH(l.sending_level ?? 1)} / ${dbaH(l.sending_exp ?? 0)} exp</td></tr>
          <tr><td>Charm level</td><td><b>${dbaH(l.receiving_level ?? 1)}</b> · receiving / charm EXP ${dbaH(l.receiving_exp ?? 0)}</td></tr>
          ${Object.prototype.hasOwnProperty.call(u, 'game_winning_level') ? '<tr><td>Game winning level</td><td><b>' + dbaH(u.game_winning_level || 0) + '</b> · current ' + dbaH(u.game_winning_current_coins || 0) + ' · lifetime ' + dbaH(u.game_winning_lifetime_coins || 0) + '</td></tr>' : ''}
          <tr><td>VIP</td><td>L${dbaH(vipLevel)} · ${Number(v.is_active || 0) ? 'active' : 'inactive'}${v.expires_at ? ' · ' + dbaH(v.expires_at) : ''}</td></tr>
          <tr><td>SVIP</td><td>L${dbaH(svipLevel)} · ${Number(s.is_active || 0) ? 'active' : 'inactive'}${s.expires_at ? ' · ' + dbaH(s.expires_at) : ''} · score ${dbaH(u.svip_score || 0)}</td></tr>
          <tr><td>Mastermind</td><td>${Number(u.mastermind_active ?? m.is_active ?? 0) ? 'active' : 'inactive'}${m.expires_at ? ' · ' + dbaH(m.expires_at) : ''}</td></tr>
          <tr><td>Roles</td><td>${dbaH(roles)}</td></tr>
          <tr><td>Badges</td><td>${dbaH(badges)}</td></tr>
        </tbody>
      </table>
    </div>
    ${missing.length ? '<div class="status warn"><span class="dot"></span>' + dbaH(missing.join(' · ')) + '</div>' : ''}
    <div class="inline" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
      <button class="secondary" onclick="dbaOpenTableFiltered('admin_coin_transactions','user_id',${Number(u.id)})">Coin adjustments</button>
      <button class="secondary" onclick="dbaOpenTableFiltered('coin_transactions','sender_id',${Number(u.id)})">Sent ledger</button>
      <button class="secondary" onclick="dbaOpenTableFiltered('coin_transactions','receiver_id',${Number(u.id)})">Received ledger</button>
      <button class="secondary" onclick="dbaOpenTableFiltered('user_ban_history','user_id',${Number(u.id)})">Ban log</button>
      <button class="secondary" onclick="dbaOpenTableFiltered('user_vips','user_id',${Number(u.id)})">VIP log</button>
      <button class="secondary" onclick="dbaOpenTableFiltered('user_svips','user_id',${Number(u.id)})">SVIP log</button>
      <button class="secondary" onclick="dbaOpenTableFiltered('user_mastermind','user_id',${Number(u.id)})">Mastermind log</button>
      <button class="secondary" onclick="dbaOpenTableFiltered('user_roles','user_id',${Number(u.id)})">Roles</button>
      <button class="secondary" onclick="dbaOpenTableFiltered('user_admin_badges','user_id',${Number(u.id)})">Badges</button>
      <button class="secondary" onclick="dbaOpenTableFiltered('agencies','user_id',${Number(u.id)})">Agencies</button>
    </div>`;
  box.innerHTML = `
    <div class="status ok"><span class="dot"></span>#${dbaH(u.id)} · ${dbaH(u.unique_user_id)} · ${dbaH(u.name)} · ${dbaH(u.country || '')}</div>
    ${summary}
    <div class="row">
      ${dbaInput('dbu_name', 'Name', u.name || '')}
      ${dbaInput('dbu_username', 'Username', u.username || '')}
      ${dbaInput('dbu_email', 'Email', u.email || '')}
      ${dbaInput('dbu_phone', 'Phone', u.phone || '')}
    </div>
    <div class="row">
      ${dbaInput('dbu_country', 'Country', u.country || '')}
      ${dbaInput('dbu_wealth', 'Wealth level', u.wealth_level || 0, 'number')}
      ${dbaSelect01('dbu_verified', 'Verified', u.is_verified)}
      ${dbaSelect01('dbu_host', 'Host', u.host)}
      ${dbaSelect01('dbu_merchant', 'Merchant', u.merchant)}
    </div>
    <div class="row">
      ${dbaSelect01('dbu_banned', 'Banned', u.is_banned)}
      ${dbaInput('dbu_ban_reason', 'Ban reason', u.ban_reason || '')}
    </div>
    <hr>
    <h3><span class="card-title-left">Coins</span></h3>
    <div class="row">
      ${dbaInput('dbu_gold', 'Gold coins', u.gold_coins ?? c.gold_coins ?? 0, 'number', 'step="0.01"')}
      ${dbaInput('dbu_diamond', 'Diamond coins', u.diamond_coins ?? c.diamond_coins ?? 0, 'number', 'step="0.01"')}
    </div>
    <h3><span class="card-title-left">Levels</span></h3>
    <p class="desc small">Wealth level is the sending-side level. Charm level is the receiving-side level (<code>user_levels.receiving_level</code>); the DB has no separate <code>charm_level</code> column.</p>
    <div class="row">
      ${dbaInput('dbu_s_exp', 'Sending EXP', l.sending_exp ?? 0, 'number')}
      ${dbaInput('dbu_s_level', 'Sending level', l.sending_level ?? 1, 'number')}
      ${dbaInput('dbu_r_exp', 'Charm EXP (receiving)', l.receiving_exp ?? 0, 'number')}
      ${dbaInput('dbu_r_level', 'Charm level (receiving)', l.receiving_level ?? 1, 'number')}
    </div>
    ${Object.prototype.hasOwnProperty.call(u, 'game_winning_level')
      ? `<div class="row">
      ${dbaInput('dbu_game_level', 'Game winning level', u.game_winning_level || 0, 'number')}
      ${dbaInput('dbu_game_current', 'Game current coins', u.game_winning_current_coins || 0, 'number')}
      ${dbaInput('dbu_game_lifetime', 'Game lifetime coins', u.game_winning_lifetime_coins || 0, 'number')}
    </div>`
      : '<p class="desc small">Game winning level columns are not present on this domain (Big Star lacks them; Fairy Star has them).</p>'}
    <h3><span class="card-title-left">VIP / SVIP</span></h3>
    <div class="row">
      ${dbaInput('dbu_vip', 'VIP level', vipLevel, 'number')}
      ${dbaSelect01('dbu_vip_active', 'VIP active', v.is_active ?? 0)}
      ${dbaInput('dbu_vip_exp', 'VIP expires (Y-m-d H:i:s)', v.expires_at || '')}
      ${dbaInput('dbu_svip', 'SVIP level', svipLevel, 'number')}
      ${dbaSelect01('dbu_svip_active', 'SVIP active', s.is_active ?? 0)}
      ${dbaInput('dbu_svip_score', 'SVIP score', u.svip_score || 0, 'number')}
      ${dbaInput('dbu_svip_exp', 'SVIP expires (Y-m-d H:i:s)', s.expires_at || '')}
    </div>
    <h3><span class="card-title-left">Mastermind</span></h3>
    <div class="row">
      ${dbaSelect01('dbu_mm_active', 'Mastermind active', u.mastermind_active ?? m.is_active ?? 0)}
      ${dbaInput('dbu_mm_exp', 'Mastermind expires (Y-m-d H:i:s)', m.expires_at || '')}
    </div>
    <div class="row">
      <div><label>Roles</label><div class="desc small">${dbaH(roles)}</div></div>
      <div><label>Badges</label><div class="desc small">${dbaH(badges)}</div></div>
      <div><label>Agencies</label><div class="desc small">${agencies}</div></div>
    </div>
    <div class="row">
      <div><label>Role</label><select id="dbu_role_id">${dbaLookupOptions('roles', '')}</select></div>
      <div style="display:flex;align-items:flex-end;gap:6px;"><button class="secondary" onclick="dbaUserRole('add')">Assign role</button><button class="secondary" onclick="dbaUserRole('remove')">Remove role</button></div>
      <div><label>Badge</label><select id="dbu_badge_id">${dbaLookupOptions('badges', '')}</select></div>
      <div style="display:flex;align-items:flex-end;gap:6px;"><button class="secondary" onclick="dbaUserBadge('add')">Assign badge</button><button class="secondary" onclick="dbaUserBadge('remove')">Remove badge</button></div>
    </div>
    <div class="inline" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
      <button onclick="dbaApplyUser()">Apply changes</button>
      <button class="secondary" onclick="dbaSyncPlans()">Sync VIP/SVIP summary</button>
      <button class="secondary" onclick="dbaLoadUser()">Reload</button>
      <button class="danger" onclick="dbaDeleteUser()">Delete user</button>
    </div>
    <div id="dba_user_msg" class="out" style="margin-top:8px;"><span class="log">No changes applied.</span></div>`;
}

async function dbaSyncPlans() {
  const b = DBA.bundle;
  if (!b || !b.user) { showToast('Load a user first'); return; }
  const uid = Number(b.user.id);
  if (!confirm('Sync VIP/SVIP/mastermind summary for user #' + uid + ' from their active assignment rows?')) return;
  try {
    const d = await dbaCall('sync_plans', { user_id: uid });
    showToast('Synced: VIP ' + d.vip_level + ' · SVIP ' + d.svip_level + ' · mastermind ' + d.mastermind_active);
    await dbaLoadUser();
  } catch (e) { showToast('Sync failed: ' + e.message); }
}

function dbaDateOrNull(id) {
  const v = dbaVal(id);
  return v ? v.replace('T', ' ') : '';
}

async function dbaApplyUser() {
  const b = DBA.bundle;
  if (!b) return;
  const u = b.user || {};
  const c = b.coins || {};
  const l = b.levels || {};
  const v = b.vip || {};
  const s = b.svip || {};
  const m = b.mastermind || {};
  const same = (a, z) => String(a == null ? '' : a) === String(z == null ? '' : z);
  const patch = {};
  const put = (key, val, before) => { if (!same(val, before)) patch[key] = val; };
  put('name', dbaVal('dbu_name'), u.name || '');
  put('username', dbaVal('dbu_username'), u.username || '');
  put('email', dbaVal('dbu_email'), u.email || '');
  put('phone', dbaVal('dbu_phone'), u.phone || '');
  put('country', dbaVal('dbu_country'), u.country || '');
  put('is_verified', Number(dbaVal('dbu_verified')), Number(u.is_verified || 0));
  put('host', Number(dbaVal('dbu_host')), Number(u.host || 0));
  put('merchant', Number(dbaVal('dbu_merchant')), Number(u.merchant || 0));
  put('is_banned', Number(dbaVal('dbu_banned')), Number(u.is_banned || 0));
  put('ban_reason', dbaVal('dbu_ban_reason'), u.ban_reason || '');
  put('wealth_level', dbaNum('dbu_wealth', 0), Number(u.wealth_level || 0));
  put('gold_coins', dbaNum('dbu_gold', 0), Number(u.gold_coins ?? c.gold_coins ?? 0));
  put('diamond_coins', dbaNum('dbu_diamond', 0), Number(u.diamond_coins ?? c.diamond_coins ?? 0));
  put('sending_exp', dbaNum('dbu_s_exp', 0), Number(l.sending_exp || 0));
  put('sending_level', dbaNum('dbu_s_level', 1), Number(l.sending_level || 1));
  put('receiving_exp', dbaNum('dbu_r_exp', 0), Number(l.receiving_exp || 0));
  put('receiving_level', dbaNum('dbu_r_level', 1), Number(l.receiving_level || 1));
  if (document.getElementById('dbu_game_level')) {
    put('game_winning_level', dbaNum('dbu_game_level', 1), Number(u.game_winning_level || 1));
    put('game_winning_current_coins', dbaNum('dbu_game_current', 0), Number(u.game_winning_current_coins || 0));
    put('game_winning_lifetime_coins', dbaNum('dbu_game_lifetime', 0), Number(u.game_winning_lifetime_coins || 0));
  }
  put('vip_level', dbaNum('dbu_vip', 0), Number(u.vip_level ?? v.vip_level ?? 0));
  put('vip_active', Number(dbaVal('dbu_vip_active')), Number(v.is_active || 0));
  const vipExp = dbaDateOrNull('dbu_vip_exp');
  if (vipExp) put('vip_expires_at', vipExp, v.expires_at || '');
  put('svip_level', dbaNum('dbu_svip', 0), Number(u.svip_level ?? s.svip_level ?? 0));
  put('svip_active', Number(dbaVal('dbu_svip_active')), Number(s.is_active || 0));
  put('svip_score', dbaNum('dbu_svip_score', 0), Number(u.svip_score || 0));
  const svipExp = dbaDateOrNull('dbu_svip_exp');
  if (svipExp) put('svip_expires_at', svipExp, s.expires_at || '');
  put('mastermind_active', Number(dbaVal('dbu_mm_active')), Number(u.mastermind_active ?? m.is_active ?? 0));
  const mmExp = dbaDateOrNull('dbu_mm_exp');
  if (mmExp) put('mastermind_expires_at', mmExp, m.expires_at || '');
  const msg = document.getElementById('dba_user_msg');
  if (!Object.keys(patch).length) { if (msg) msg.innerHTML = dbaStatus('info', 'No changes to apply.'); return; }
  if (!confirm('Apply ' + Object.keys(patch).length + ' change(s) to user #' + u.id + '?\n\n' + JSON.stringify(patch, null, 2).slice(0, 1200))) return;
  if (msg) msg.innerHTML = dbaStatus('info', 'Saving…');
  try {
    await dbaCall('user_save', { user_id: Number(u.id), patch });
    if (msg) msg.innerHTML = dbaStatus('ok', 'User #' + dbaH(u.id) + ' updated. Reloading…');
    await dbaLoadUser();
    showToast('User updated');
  } catch (e) {
    if (msg) msg.innerHTML = dbaStatus('err', dbaH(e.message));
  }
}

async function dbaUserRole(op) {
  const b = DBA.bundle; if (!b) return;
  const roleId = dbaNum('dbu_role_id', 0);
  if (!roleId) { showToast('Enter a role id'); return; }
  try { await dbaCall('user_role', { user_id: Number(b.user.id), role_id: roleId, op }); showToast('Role updated'); await dbaLoadUser(); }
  catch (e) { showToast(e.message); }
}
async function dbaUserBadge(op) {
  const b = DBA.bundle; if (!b) return;
  const badgeId = dbaNum('dbu_badge_id', 0);
  if (!badgeId) { showToast('Enter a badge id'); return; }
  try { await dbaCall('user_badge', { user_id: Number(b.user.id), badge_id: badgeId, op }); showToast('Badge updated'); await dbaLoadUser(); }
  catch (e) { showToast(e.message); }
}

async function dbaDeleteUser() {
  const b = DBA.bundle; if (!b) return;
  const u = b.user;
  const typed = prompt('This deletes user #' + u.id + ' (' + u.unique_user_id + '). Type DELETE to confirm:');
  if (typed !== 'DELETE') { showToast('Delete cancelled'); return; }
  try {
    await dbaCall('delete', { table: 'users', filters: [{ col: 'id', op: '=', value: Number(u.id) }], confirm: 'DELETE' });
    showToast('User deleted');
    DBA.bundle = null;
    dbaClearUser();
  } catch (e) { showToast('Delete failed: ' + e.message); }
}

/* ---------- admin actions ---------- */

function dbaTool(name, planType) {
  document.querySelectorAll('.dba-tool').forEach(el => {
    el.style.display = el.dataset.tool === name ? 'block' : 'none';
  });
  if (planType) {
    const t = document.getElementById('dba_p_type');
    if (t) t.value = planType;
  }
  const out = document.getElementById('dba_actions_out');
  if (out) out.innerHTML = '<span class="log">Ready: ' + dbaH(name) + ' tool.</span>';
}

function dbaOpenLog(table, col) {
  const raw = dbaVal('dba_log_uid');
  if (!raw) { showToast('Enter a user id'); return; }
  dbaOpenTableFiltered(table, col, /^\d+$/.test(raw) ? Number(raw) : raw);
}

function dbaActionOut(kind, html) {
  const el = document.getElementById('dba_actions_out');
  if (el) el.innerHTML = dbaStatus(kind, html);
}

function dbaReloadIfUser(uid) {
  const b = DBA.bundle;
  if (b && b.user && String(b.user.id) === String(uid)) {
    const input = document.getElementById('dba_uid');
    if (input) input.value = String(uid);
    dbaLoadUser();
  }
}

async function dbaGrant() {
  const uid = dbaNum('dba_g_uid', 0);
  const gold = Number(dbaVal('dba_g_gold') || 0);
  const diamond = Number(dbaVal('dba_g_diamond') || 0);
  const reason = dbaVal('dba_g_reason');
  if (!uid) { showToast('Enter user id'); return; }
  if (!Number.isFinite(gold) || !Number.isFinite(diamond) || (!gold && !diamond)) { showToast('Enter a gold or diamond delta'); return; }
  if (!confirm('Apply coins to user #' + uid + '?\n\nGold: ' + gold + '\nDiamonds: ' + diamond + '\nReason: ' + reason)) return;
  dbaActionOut('info', 'Applying coin change…');
  try {
    const d = await dbaCall('admin_grant', { user_id: uid, gold_delta: gold, diamond_delta: diamond, reason, admin_id: dbaNum('dba_admin_id', 1) });
    dbaActionOut('ok', 'User #' + dbaH(uid) + ' · gold ' + dbaH(d.before && d.before.gold) + ' → ' + dbaH(d.after && d.after.gold) +
      ' · diamonds ' + dbaH(d.before && d.before.diamond) + ' → ' + dbaH(d.after && d.after.diamond));
    dbaReloadIfUser(uid);
    showToast('Coins updated');
  } catch (e) { dbaActionOut('err', dbaH(e.message)); }
}

async function dbaBan() {
  const uid = dbaNum('dba_b_uid', 0);
  const op = dbaVal('dba_b_op') || 'ban';
  const days = dbaNum('dba_b_days', 0);
  const reason = dbaVal('dba_b_reason');
  if (!uid) { showToast('Enter user id'); return; }
  if (!confirm(op.toUpperCase() + ' user #' + uid + '?' + (op === 'ban' ? '\nDays: ' + days + '\nReason: ' + reason : ''))) return;
  dbaActionOut('info', 'Applying ban change…');
  try {
    const d = await dbaCall('user_ban', { user_id: uid, op, days, reason, admin_id: dbaNum('dba_admin_id', 1) });
    dbaActionOut('ok', 'User #' + dbaH(uid) + ' · ' + dbaH(op) + (d.expires_at ? ' · expires ' + dbaH(d.expires_at) : ''));
    dbaReloadIfUser(uid);
    showToast('Ban updated');
  } catch (e) { dbaActionOut('err', dbaH(e.message)); }
}

async function dbaPlan() {
  const uid = dbaNum('dba_p_uid', 0);
  const type = dbaVal('dba_p_type') || 'vip';
  const op = dbaVal('dba_p_op') || 'grant';
  const level = dbaNum('dba_p_level', 1);
  const days = dbaNum('dba_p_days', 30);
  const note = dbaVal('dba_p_note');
  if (!uid) { showToast('Enter user id'); return; }
  if (!confirm((op === 'remove' ? 'Remove ' : 'Grant ') + type + ' for user #' + uid + '?' + (op === 'grant' ? '\nLevel: ' + level + '\nDays: ' + days : ''))) return;
  dbaActionOut('info', 'Applying plan…');
  try {
    const d = await dbaCall('grant_plan', { user_id: uid, type, op, level, days, note, admin_id: dbaNum('dba_admin_id', 1) });
    dbaActionOut('ok', 'User #' + dbaH(uid) + ' · ' + dbaH(type) + ' ' + dbaH(op) + ' · level ' + dbaH(d.level) + (d.expires_at ? ' · expires ' + dbaH(d.expires_at) : ''));
    dbaReloadIfUser(uid);
    showToast('Plan updated');
  } catch (e) { dbaActionOut('err', dbaH(e.message)); }
}

async function dbaWithdraw() {
  const id = dbaNum('dba_w_id', 0);
  const op = dbaVal('dba_w_op') || 'approve';
  const note = dbaVal('dba_w_note');
  if (!id) { showToast('Enter withdrawal id'); return; }
  if (!confirm('Set withdrawal #' + id + ' to ' + op + '?')) return;
  dbaActionOut('info', 'Reviewing withdrawal…');
  try {
    const d = await dbaCall('withdraw_review', { id, op, note, admin_id: dbaNum('dba_admin_id', 1) });
    dbaActionOut('ok', 'Withdrawal #' + dbaH(id) + ' · ' + dbaH(d.status));
  } catch (e) { dbaActionOut('err', dbaH(e.message)); }
}

async function dbaRanking() {
  const id = dbaNum('dba_r_id', 0);
  const op = dbaVal('dba_r_op') || 'approve';
  const note = dbaVal('dba_r_note');
  if (!id) { showToast('Enter claim id'); return; }
  if (!confirm('Set ranking claim #' + id + ' to ' + op + '?')) return;
  dbaActionOut('info', 'Reviewing claim…');
  try {
    const d = await dbaCall('ranking_review', { id, op, note, admin_id: dbaNum('dba_admin_id', 1) });
    dbaActionOut('ok', 'Claim #' + dbaH(id) + ' · ' + dbaH(d.status));
  } catch (e) { dbaActionOut('err', dbaH(e.message)); }
}

async function dbaSetting() {
  const key = dbaVal('dba_s_key');
  const value = dbaVal('dba_s_value');
  if (!key) { showToast('Enter setting key'); return; }
  if (!confirm('Save app setting ' + key + '?')) return;
  dbaActionOut('info', 'Saving setting…');
  try {
    const d = await dbaCall('app_setting', { key, value });
    dbaActionOut('ok', 'Setting ' + dbaH(d.key) + ' saved.');
  } catch (e) { dbaActionOut('err', dbaH(e.message)); }
}

async function dbaFeedback() {
  const id = dbaNum('dba_f_id', 0);
  const reply = dbaVal('dba_f_reply');
  if (!id || !reply) { showToast('Enter feedback id and reply'); return; }
  if (!confirm('Reply to feedback #' + id + '?')) return;
  dbaActionOut('info', 'Saving reply…');
  try {
    const d = await dbaCall('feedback_reply', { id, reply });
    dbaActionOut('ok', 'Feedback #' + dbaH(d.id) + ' replied.');
  } catch (e) { dbaActionOut('err', dbaH(e.message)); }
}

/* ---------- tables ---------- */

function dbaFocusUser() {
  const sub = [...document.querySelectorAll('#view_dbadmin .subtab')].find(x => /User admin/i.test(x.textContent));
  if (sub) sub.click();
  setTimeout(() => {
    const box = document.getElementById('dba_uid');
    if (box) {
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      box.focus();
    }
  }, 60);
}

function dbaShowTableCard() {
  const sub = [...document.querySelectorAll('#view_dbadmin .subtab')].find(x => /All tables/i.test(x.textContent));
  if (sub) sub.click();
}

async function dbaOpenTable(table, filters = []) {
  try {
    if (!DBA.tables.length) await dbaLoadTables();
    const sel = document.getElementById('dba_table');
    if (!sel) return;
    if (!DBA.tables.some(t => t.name === table)) { showToast('Table not present on this domain: ' + table); return; }
    DBA.table = table;
    DBA.offset = 0;
    DBA.filters = Array.isArray(filters) ? filters : [];
    sel.value = table;
    dbaTableChanged();
    DBA.filters = Array.isArray(filters) ? filters : [];
    dbaRenderFilters();
    await dbaLoadTable();
    dbaShowTableCard();
    const out = document.getElementById('dba_table_out');
    if (out) setTimeout(() => out.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  } catch (e) {
    showToast('Open table failed: ' + e.message);
  }
}

function dbaOpenTableFiltered(table, col, value) {
  return dbaOpenTable(table, [{ col, op: '=', value }]);
}

async function dbaLoadTables() {
  try {
    const d = await dbaCall('tables');
    DBA.tables = d.data || [];
    const sel = document.getElementById('dba_table');
    if (!sel) return;
    const current = DBA.table;
    sel.innerHTML = '<option value="">— select table —</option>' + DBA.tables.map(t =>
      '<option value="' + dbaH(t.name) + '">' + dbaH(t.name) + ' (' + dbaH(t.rows) + ')</option>').join('');
    if (current && DBA.tables.some(t => t.name === current)) sel.value = current;
  } catch (e) { showToast('Tables failed: ' + e.message); }
}

function dbaTableChanged() {
  DBA.table = dbaVal('dba_table');
  DBA.columns = [];
  DBA.rows = [];
  DBA.filters = [];
  DBA.offset = 0;
  const out = document.getElementById('dba_table_out');
  if (out) out.innerHTML = '<span class="log">Click Load rows.</span>';
  const re = document.getElementById('dba_row_editor');
  if (re) re.innerHTML = '';
}

async function dbaLoadTable() {
  const table = dbaVal('dba_table') || DBA.table;
  if (!table) { showToast('Pick a table'); return; }
  DBA.table = table;
  const out = document.getElementById('dba_table_out');
  if (out) out.innerHTML = dbaStatus('info', 'Loading ' + dbaH(table) + '…');
  try {
    const desc = await dbaCall('describe', { table });
    DBA.columns = desc.data || [];
    const fcol = document.getElementById('dba_fcol');
    if (fcol) fcol.innerHTML = '<option value="">—</option>' + DBA.columns.map(c => '<option value="' + dbaH(c.name) + '">' + dbaH(c.name) + '</option>').join('');
    const sel = await dbaCall('select', { table, limit: DBA.limit, offset: DBA.offset, filters: DBA.filters });
    DBA.rows = sel.data || [];
    dbaRenderTable();
    const meta = document.getElementById('dba_table_meta');
    if (meta) meta.textContent = table + ' · ' + DBA.columns.length + ' columns · ' + DBA.rows.length + ' rows shown';
  } catch (e) {
    if (out) out.innerHTML = dbaStatus('err', dbaH(e.message));
  }
}

function dbaPk() {
  const c = DBA.columns.find(x => x.key === 'PRI') || DBA.columns[0];
  return c ? c.name : '';
}

function dbaRenderTable() {
  const out = document.getElementById('dba_table_out');
  if (!out) return;
  if (!DBA.rows.length) { out.innerHTML = '<span class="desc">No rows.</span>'; return; }
  const cols = DBA.columns.map(c => c.name);
  out.innerHTML = '<div class="table-container" style="max-height:420px">' +
    '<table class="table"><thead><tr>' + cols.map(c => '<th>' + dbaH(c) + '</th>').join('') + '<th></th></tr></thead><tbody>' +
    DBA.rows.map((row, i) => '<tr>' + cols.map(c => '<td class="small">' + dbaH(row[c] == null ? '' : String(row[c]).slice(0, 180)) + '</td>').join('') +
      '<td style="white-space:nowrap"><button class="secondary" onclick="dbaEditRow(' + i + ')">Edit</button> ' +
      '<button class="secondary" onclick="dbaDeleteRow(' + i + ')">Delete</button></td></tr>').join('') +
    '</tbody></table></div>' +
    '<div class="inline" style="display:flex;gap:8px;align-items:center;margin-top:8px;">' +
    '<button class="secondary" onclick="dbaPage(-1)">Prev</button><span class="desc small">offset ' + DBA.offset + '</span>' +
    '<button class="secondary" onclick="dbaPage(1)">Next</button></div>';
}

function dbaPage(dir) {
  DBA.offset = Math.max(0, DBA.offset + dir * DBA.limit);
  dbaLoadTable();
}

function dbaAddFilter() {
  const col = dbaVal('dba_fcol'); const op = dbaVal('dba_fop'); const value = dbaVal('dba_fval');
  if (!col) { showToast('Pick a filter column'); return; }
  DBA.filters.push({ col, op, value });
  DBA.offset = 0;
  dbaRenderFilters();
  dbaLoadTable();
}
function dbaClearFilters() { DBA.filters = []; DBA.offset = 0; dbaRenderFilters(); dbaLoadTable(); }
function dbaRenderFilters() {
  const box = document.getElementById('dba_filters'); if (!box) return;
  box.innerHTML = DBA.filters.map((f, i) => '<span class="chip info">' + dbaH(f.col + ' ' + f.op + ' ' + f.value) +
    ' <a href="#" onclick="DBA.filters.splice(' + i + ',1);dbaRenderFilters();dbaLoadTable();return false;">×</a></span>').join('');
}

function dbaEditRow(index) {
  const row = DBA.rows[index]; if (!row) return;
  DBA.editing = row; DBA.creating = false;
  dbaRenderRowEditor(row, false);
}
function dbaNewRow() {
  if (!DBA.table) { showToast('Pick a table first'); return; }
  DBA.editing = {}; DBA.creating = true;
  dbaRenderRowEditor({}, true);
}
function dbaRenderRowEditor(row, creating) {
  const box = document.getElementById('dba_row_editor'); if (!box) return;
  const editable = DBA.columns.filter(c => c.extra !== 'auto_increment');
  box.innerHTML = '<hr><h3><span class="card-title-left">' + (creating ? 'New row' : 'Edit row') + ' · ' + dbaH(DBA.table) + '</span></h3>' +
    '<div class="row">' + editable.map(c => {
      const v = row[c.name] == null ? '' : String(row[c.name]);
      return c.name === 'password' || c.name === 'api_token' || c.name === 'exchange_pin_hash'
        ? '<div><label>' + dbaH(c.name) + ' (hidden)</label><input value="***" disabled></div>'
        : '<div><label>' + dbaH(c.name) + '</label><input id="dbar_' + dbaH(c.name) + '" value="' + dbaH(v) + '"></div>';
    }).join('') + '</div>' +
    '<div class="inline" style="display:flex;gap:8px;margin-top:8px;"><button onclick="dbaSaveRow(' + (creating ? 'true' : 'false') + ')">' +
    (creating ? 'Insert row' : 'Save row') + '</button><button class="secondary" onclick="document.getElementById(\'dba_row_editor\').innerHTML=\'\'">Cancel</button></div>' +
    '<div id="dba_row_msg" class="out"></div>';
}
function dbaRowMsg(kind, text) { const el = document.getElementById('dba_row_msg'); if (el) el.innerHTML = dbaStatus(kind, text); }

async function dbaSaveRow(creating) {
  const fields = {};
  const before = DBA.editing || {};
  for (const c of DBA.columns) {
    if (c.extra === 'auto_increment') continue;
    if (['password','api_token','exchange_pin_hash'].includes(c.name)) continue;
    const el = document.getElementById('dbar_' + c.name); if (!el) continue;
    const v = el.value;
    if (creating || String(before[c.name] == null ? '' : before[c.name]) !== String(v)) fields[c.name] = v;
  }
  if (!Object.keys(fields).length) { dbaRowMsg('info', 'No changes.'); return; }
  if (!confirm((creating ? 'Insert' : 'Update') + ' row in ' + DBA.table + '?\n\n' + JSON.stringify(fields, null, 2).slice(0, 1200))) return;
  try {
    if (creating) {
      await dbaCall('insert', { table: DBA.table, fields });
      dbaRowMsg('ok', 'Row inserted.');
    } else {
      const pk = dbaPk();
      const key = before[pk];
      if (key == null) throw new Error('No primary key value');
      await dbaCall('update', { table: DBA.table, filters: [{ col: pk, op: '=', value: key }], fields });
      dbaRowMsg('ok', 'Row updated.');
    }
    await dbaLoadTable();
  } catch (e) { dbaRowMsg('err', dbaH(e.message)); }
}

async function dbaDeleteRow(index) {
  const row = DBA.rows[index]; if (!row) return;
  const pk = dbaPk(); if (!pk) { showToast('No primary key'); return; }
  const key = row[pk];
  const typed = prompt('Delete row ' + pk + '=' + key + ' from ' + DBA.table + '? Type DELETE:');
  if (typed !== 'DELETE') return;
  try {
    await dbaCall('delete', { table: DBA.table, filters: [{ col: pk, op: '=', value: key }], confirm: 'DELETE' });
    showToast('Row deleted');
    await dbaLoadTable();
  } catch (e) { showToast('Delete failed: ' + e.message); }
}

/* ---------- mount ---------- */

function dbaMount() {
  if (document.getElementById('view_dbadmin')) return;
  if (!document.getElementById('view_sql')) return;
  const views = document.getElementById('views'); const bar = document.getElementById('tabbar');
  if (!views || !bar) return;
  views.insertAdjacentHTML('beforeend', dbaView());
  const b = document.createElement('button');
  b.className = 'tab'; b.dataset.tab = 'dbadmin'; b.textContent = '🗄️ DB Admin';
  b.onclick = () => switchTab('dbadmin');
  bar.appendChild(b);
  if (typeof navBuild === 'function') navBuild();
  dbaLoadStatus();
}

(function () {
  let n = 0;
  const t = setInterval(() => {
    if (document.getElementById('view_sql')) { clearInterval(t); dbaMount(); }
    if (++n > 200) clearInterval(t);
  }, 200);
})();

/* ---------- admin accounts (admins table per domain) ---------- */

function dbaAdmDomain() {
  const el = document.getElementById('dba_adm_domain');
  return (el && el.value) || DBA.domain || 'bigstar';
}

function dbaAdmNote(kind, html) {
  const el = document.getElementById('dba_adm_out');
  if (!el) return;
  el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}

function dbaAdmBase(domain) {
  const d = (DBA.domains && DBA.domains[domain]) || {};
  return d.base || '';
}

async function dbaAdminsLoad() {
  const box = document.getElementById('dba_admins');
  if (!box) return;
  const domain = dbaAdmDomain();
  box.innerHTML = '<span class="log">Loading ' + dbaH(domain) + ' admins…</span>';
  try {
    const r = await fetch('/api/admins?domain=' + encodeURIComponent(domain));
    const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON' }));
    if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
    const rows = d.data || [];
    const schema = d.schema || {};
    const head = '<div class="desc small">' + rows.length + ' account(s) on <b>' + dbaH(domain) + '</b>' +
      (schema.has_password_alt ? ' · dual-password supported' : ' · no password_alt column') + '</div>';
    const body = rows.map(a => {
      const active = Number(a.is_active) !== 0;
      return '<tr>' +
        '<td>' + dbaH(a.id) + '</td>' +
        '<td><b>' + dbaH(a.username) + '</b>' + (Number(a.has_password_alt) ? ' <span class="chip info">alt</span>' : '') + '</td>' +
        '<td>' + dbaH(a.role) + '</td>' +
        '<td>' + dbaH(a.country || '') + '</td>' +
        '<td><span class="chip ' + (active ? 'ok' : 'err') + '">' + (active ? 'active' : 'off') + '</span></td>' +
        '<td>' + dbaH(String(a.created_at || '').slice(0, 16)) + '</td>' +
        '<td class="inline" style="gap:4px">' +
          '<button class="secondary" onclick="dbaAdminPassword(' + Number(a.id) + ', \'' + dbaH(a.username).replace(/'/g, "\\'") + '\')">Password</button>' +
          '<button class="secondary" onclick="dbaAdminToggle(' + Number(a.id) + ', ' + (active ? 0 : 1) + ')">' + (active ? 'Disable' : 'Enable') + '</button>' +
          '<button class="secondary" onclick="dbaAdminDelete(' + Number(a.id) + ', \'' + dbaH(a.username).replace(/'/g, "\\'") + '\')">Delete</button>' +
        '</td>' +
      '</tr>';
    }).join('');
    box.innerHTML = head + (rows.length
      ? '<div class="table-container" style="max-height:320px"><table class="table"><thead><tr><th>ID</th><th>Username</th><th>Role</th><th>Country</th><th>State</th><th>Created</th><th>Actions</th></tr></thead><tbody>' + body + '</tbody></table></div>'
      : '<span class="log">No admin rows returned.</span>');
  } catch (e) {
    box.innerHTML = '<span class="status err"><span class="dot"></span>' + dbaH(e.message) + '</span>';
  }
}

async function dbaAdminPost(domain, op, payload) {
  const actorEl = document.getElementById('dba_adm_actor');
  const r = await fetch('/api/admins', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain, op, payload, admin_id: actorEl ? Number(actorEl.value) || 1 : 1 }),
  });
  const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON' }));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

async function dbaAdminCreate() {
  const domain = dbaAdmDomain();
  const username = (document.getElementById('dba_adm_user') || {}).value || '';
  const password = (document.getElementById('dba_adm_pass') || {}).value || '';
  const role = (document.getElementById('dba_adm_role') || {}).value || 'sub_admin';
  const country = (document.getElementById('dba_adm_country') || {}).value || 'Global';
  if (!username.trim() || password.length < 8) {
    return dbaAdmNote('err', 'Username is required and the password must be at least 8 characters.');
  }
  dbaAdmNote('warn', 'Creating <b>' + dbaH(username.trim()) + '</b> as <b>' + dbaH(role) + '</b> on <b>' + dbaH(domain) + '</b>…');
  try {
    const d = await dbaAdminPost(domain, 'create', {
      username: username.trim(), password, role, country: country.trim() || 'Global', is_active: 1,
    });
    const base = dbaAdmBase(domain);
    dbaAdmNote('ok', 'Created <b>' + dbaH(d.username) + '</b> (id ' + dbaH(d.id) + ', role ' + dbaH(d.role) + ', ' + dbaH(d.country) + ').' +
      (base ? ' Login: <code>' + dbaH(base) + '/admin/login/</code>' : ''));
    const pw = document.getElementById('dba_adm_pass'); if (pw) pw.value = '';
    dbaAdminsLoad();
  } catch (e) {
    dbaAdmNote('err', 'Create failed: ' + dbaH(e.message));
  }
}

async function dbaAdminPassword(id, username) {
  const domain = dbaAdmDomain();
  const pw = prompt('New password for ' + username + ' (min 8 characters):');
  if (!pw) return;
  if (pw.length < 8) return dbaAdmNote('err', 'Password must be at least 8 characters.');
  const alt = prompt('Optional second password (leave empty to clear):', '') || '';
  try {
    const d = await dbaAdminPost(domain, 'password', { id, password: pw, password_alt: alt });
    dbaAdmNote('ok', 'Password updated for <b>' + dbaH(username) + '</b> on ' + dbaH(domain) + '.' +
      (d.has_password_alt ? ' Second password is set.' : '') + ' Remember-tokens were cleared.');
  } catch (e) {
    dbaAdmNote('err', 'Password update failed: ' + dbaH(e.message));
  }
}

async function dbaAdminToggle(id, nextActive) {
  const domain = dbaAdmDomain();
  try {
    const d = await dbaAdminPost(domain, 'role', { id, is_active: nextActive ? 1 : 0 });
    dbaAdmNote('ok', 'Admin ' + dbaH(id) + ' is now <b>' + (nextActive ? 'active' : 'disabled') + '</b>.');
    dbaAdminsLoad();
  } catch (e) {
    dbaAdmNote('err', 'State change failed: ' + dbaH(e.message));
  }
}

async function dbaAdminDelete(id, username) {
  const domain = dbaAdmDomain();
  const typed = prompt('Type DELETE to remove admin "' + username + '" (id ' + id + ') from ' + domain + ':');
  if (typed !== 'DELETE') return dbaAdmNote('warn', 'Delete cancelled.');
  try {
    await dbaAdminPost(domain, 'delete', { id, confirm: 'DELETE' });
    dbaAdmNote('ok', 'Deleted <b>' + dbaH(username) + '</b> (id ' + dbaH(id) + ') from ' + dbaH(domain) + '.');
    dbaAdminsLoad();
  } catch (e) {
    dbaAdmNote('err', 'Delete failed: ' + dbaH(e.message));
  }
}

/* ---------- history builder ---------- */

function hbVal(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '').trim() : '';
}
function hbNum(id, fallback) {
  const n = Number(hbVal(id));
  return Number.isFinite(n) && hbVal(id) !== '' ? n : fallback;
}
function hbIds(id) {
  return hbVal(id).split(/[,\s]+/).map(v => Number(v)).filter(n => Number.isFinite(n) && n > 0);
}
function hbSpec() {
  const spec = {
    userId: hbNum('hb_uid', 0) || (typeof recNum === 'function' ? recNum('rec_uid', 0) : 0),
    ageDays: hbNum('hb_age', 0),
    bonus: hbNum('hb_bonus', 0),
    dailyRewards: true,
    from: hbVal('hb_from'),
    to: hbVal('hb_to'),
    roomCoverage: hbVal('hb_coverage') !== '0',
    badges: hbIds('hb_badges'),
    receive: {
      total: hbNum('hb_recv_total', 0),
      senders: hbIds('hb_recv_senders'),
      senderCount: hbNum('hb_recv_count', 40),
      days: hbNum('hb_recv_days', 15)
    },
    send: {
      total: hbNum('hb_send_total', 0),
      receivers: hbIds('hb_send_recv'),
      receiverCount: hbNum('hb_send_count', 5),
      days: hbNum('hb_send_days', 15)
    },
    games: {
      net: hbNum('hb_game_net', 0),
      rounds: hbNum('hb_game_rounds', 120),
      winRatio: hbNum('hb_game_win', 0.55),
      roomRatio: hbNum('hb_game_room', 0.45)
    }
  };
  return spec;
}
function hbLine(label, value) {
  return '<tr><th>' + dbaH(label) + '</th><td>' + value + '</td></tr>';
}
function hbFmt(n) {
  return Number(n || 0).toLocaleString('en-US');
}
function hbRender(d) {
  const out = document.getElementById('hb_out');
  const s = d.sections || {};
  let html = '<div class="status ' + (d.dryRun ? 'warn' : 'ok') + '"><span class="dot"></span>' +
    (d.dryRun ? 'Preview only — nothing was written' : 'History written') + '</div>';
  html += '<table><tbody>';
  html += hbLine('Account', dbaH((d.user && d.user.name) || '') + ' · id ' + dbaH((d.user && d.user.id) || ''));
  html += hbLine('Domain', dbaH(d.domain));
  html += hbLine('Gold', hbFmt(d.wallet && d.wallet.goldBefore) + ' → <b>' + hbFmt(d.wallet && d.wallet.goldAfter) + '</b>');
  html += hbLine('Diamond', hbFmt(d.wallet && d.wallet.diamondBefore) + ' → <b>' + hbFmt(d.wallet && d.wallet.diamondAfter) + '</b>');
  if (s.age) html += hbLine('Account age', dbaH(s.age.created_at) + (s.age.applied ? ' (applied)' : ''));
  if (s.bonus) html += hbLine('Signup bonus', hbFmt(s.bonus.gold) + ' gold' + (s.bonus.inserted != null ? ' · rows ' + s.bonus.inserted : ''));
  if (s.daily) html += hbLine('Daily rewards', hbFmt(s.daily.gold) + ' gold · rows ' + (s.daily.inserted != null ? s.daily.inserted : s.daily.rows));
  if (s.receive) html += hbLine('Gifts received', hbFmt(s.receive.diamonds) + ' diamonds · rows ' + (s.receive.inserted != null ? s.receive.inserted : s.receive.rows) + ' · senders ' + s.receive.senders);
  if (s.send) html += hbLine('Gifts sent', hbFmt(s.send.gold) + ' gold · rows ' + (s.send.inserted != null ? s.send.inserted : s.send.rows) + ' · receivers ' + s.send.receivers);
  if (s.games) html += hbLine('Games', hbFmt(s.games.rounds) + ' rounds · ' + s.games.wins + 'W/' + s.games.losses + 'L · net ' + hbFmt(s.games.net) + (s.games.inserted != null ? ' · rows ' + s.games.inserted : ''));
  if (s.roomCoverage) html += hbLine('Room coverage', s.roomCoverage.rows + ' rooms' + (s.roomCoverage.inserted != null ? ' · added ' + s.roomCoverage.inserted : ''));
  if (s.badges) html += hbLine('Badges', s.badges.rows + (s.badges.inserted != null ? ' · added ' + s.badges.inserted : ''));
  html += '</tbody></table>';
  if (d.warnings && d.warnings.length) {
    html += '<div class="status err" style="margin-top:6px"><span class="dot"></span>' + d.warnings.map(dbaH).join(' · ') + '</div>';
  }
  out.innerHTML = html;
}
async function hbRun(dry) {
  const out = document.getElementById('hb_out');
  const spec = hbSpec();
  const domainEl = document.getElementById('hb_domain') || document.getElementById('rec_domain');
  const domain = (domainEl && domainEl.value) || DBA.domain;
  if (!spec.userId) {
    out.innerHTML = '<span class="status err"><span class="dot"></span>User id is required.</span>';
    return;
  }
  out.innerHTML = '<span class="log">' + (dry ? 'Building preview…' : 'Writing history… this can take up to a minute.') + '</span>';
  try {
    const r = await fetch(dry ? '/api/history/preview' : '/api/history/build', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ domain, spec })
    });
    const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON' }));
    if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
    hbRender(d);
  } catch (e) {
    out.innerHTML = '<span class="status err"><span class="dot"></span>' + dbaH(e.message) + '</span>';
  }
}
