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

async function dbaLoadStatus() {
  const box = document.getElementById('dba_domains');
  const status = document.getElementById('dba_domain_status');
  if (!box) return;
  try {
    const r = await fetch('/api/dbadmin/status');
    const d = await r.json();
    DBA.domains = d.domains || {};
    const keys = Object.keys(DBA.domains);
    if (keys.length && !DBA.domains[DBA.domain]) DBA.domain = keys[0];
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
  } catch (e) {
    box.innerHTML = '<span class="status err">Status failed: ' + dbaH(e.message) + '</span>';
  }
}

function dbaSelectDomain(key) {
  DBA.domain = key;
  DBA.bundle = null;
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
  box.innerHTML = `
    <div class="status ok"><span class="dot"></span>#${dbaH(u.id)} · ${dbaH(u.unique_user_id)} · ${dbaH(u.name)} · ${dbaH(u.country || '')}</div>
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
    <div class="row">
      ${dbaInput('dbu_s_exp', 'Sending EXP', l.sending_exp ?? 0, 'number')}
      ${dbaInput('dbu_s_level', 'Sending level', l.sending_level ?? 1, 'number')}
      ${dbaInput('dbu_r_exp', 'Receiving EXP', l.receiving_exp ?? 0, 'number')}
      ${dbaInput('dbu_r_level', 'Receiving level', l.receiving_level ?? 1, 'number')}
    </div>
    <h3><span class="card-title-left">VIP / SVIP</span></h3>
    <div class="row">
      ${dbaInput('dbu_vip', 'VIP level', u.vip_level ?? v.vip_level ?? 0, 'number')}
      ${dbaSelect01('dbu_vip_active', 'VIP active', v.is_active ?? 1)}
      ${dbaInput('dbu_vip_exp', 'VIP expires (Y-m-d H:i:s)', v.expires_at || '')}
      ${dbaInput('dbu_svip', 'SVIP level', u.svip_level ?? s.svip_level ?? 0, 'number')}
      ${dbaSelect01('dbu_svip_active', 'SVIP active', s.is_active ?? 1)}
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
      ${dbaInput('dbu_role_id', 'Role id', '', 'number')}
      <div style="display:flex;align-items:flex-end;gap:6px;"><button class="secondary" onclick="dbaUserRole('add')">Assign role</button><button class="secondary" onclick="dbaUserRole('remove')">Remove role</button></div>
      ${dbaInput('dbu_badge_id', 'Badge id', '', 'number')}
      <div style="display:flex;align-items:flex-end;gap:6px;"><button class="secondary" onclick="dbaUserBadge('add')">Assign badge</button><button class="secondary" onclick="dbaUserBadge('remove')">Remove badge</button></div>
    </div>
    <div class="inline" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
      <button onclick="dbaApplyUser()">Apply changes</button>
      <button class="secondary" onclick="dbaLoadUser()">Reload</button>
      <button class="danger" onclick="dbaDeleteUser()">Delete user</button>
    </div>
    <div id="dba_user_msg" class="out" style="margin-top:8px;"><span class="log">No changes applied.</span></div>`;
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
  put('vip_level', dbaNum('dbu_vip', 0), Number(u.vip_level ?? v.vip_level ?? 0));
  put('vip_active', Number(dbaVal('dbu_vip_active')), Number(v.is_active ?? 1));
  const vipExp = dbaDateOrNull('dbu_vip_exp');
  if (vipExp) put('vip_expires_at', vipExp, v.expires_at || '');
  put('svip_level', dbaNum('dbu_svip', 0), Number(u.svip_level ?? s.svip_level ?? 0));
  put('svip_active', Number(dbaVal('dbu_svip_active')), Number(s.is_active ?? 1));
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

/* ---------- tables ---------- */

function dbaFocusUser() {
  const box = document.getElementById('dba_uid');
  if (box) {
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    box.focus();
  }
}

async function dbaOpenTable(table) {
  try {
    if (!DBA.tables.length) await dbaLoadTables();
    const sel = document.getElementById('dba_table');
    if (!sel) return;
    if (!DBA.tables.some(t => t.name === table)) { showToast('Table not present on this domain: ' + table); return; }
    DBA.table = table;
    DBA.offset = 0;
    DBA.filters = [];
    sel.value = table;
    dbaTableChanged();
    await dbaLoadTable();
    const out = document.getElementById('dba_table_out');
    if (out) out.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (e) {
    showToast('Open table failed: ' + e.message);
  }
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
