/* ============================================================
   Admin ops - agency owner move + pending requests + user
   notifications. All writes go through the DB bridge.
   ============================================================ */

const AOM = { busy: false };
const RQN = { busy: false };

function aomH(s) { return esc(s == null ? '' : String(s)); }
function aomVal(id) { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
function aomDomain() { const el = document.getElementById('aom_domain'); return (el && el.value) || 'bigstar'; }
function rqnDomain() { const el = document.getElementById('rqn_domain'); return (el && el.value) || 'bigstar'; }
async function aomCall(domain, action, payload) {
  const r = await fetch('/api/dbadmin/call', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain, action, payload: payload || {} }),
  });
  const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON' }));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}
function aomOut(id, kind, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}

/* ---------- agency move ---------- */
function aomCard() {
  const el = document.createElement('div');
  el.className = 'card';
  el.id = 'agency_move_card';
  el.innerHTML =
    '<h3><span class="card-title-left">Agency owner move</span> <span class="chip warn">DB direct</span></h3>' +
    '<p class="desc">Moves an agency to a new owner and optionally under a new BD/manager. Writes ' +
    '<code>agencies.user_id</code>, <code>created_by_admin_id</code>, <code>created_by_role</code> and moves the owner row in ' +
    '<code>agency_members</code>. Type <code>MOVE</code> to confirm.</p>' +
    '<div class="row">' +
      '<div><label>Domain</label><select id="aom_domain" onchange="aomClear()"><option value="bigstar">Big Star</option><option value="fairy">Fairy Star</option></select></div>' +
      '<div><label>Agency id</label><input id="aom_id" placeholder="12"></div>' +
      '<div><label>New owner user_id</label><input id="aom_owner" placeholder="60080090"></div>' +
      '<div style="display:flex;align-items:flex-end;"><button class="secondary" onclick="aomLoad()">Load agency</button></div>' +
    '</div>' +
    '<div class="row">' +
      '<div><label>New BD/manager admin_id (optional)</label><input id="aom_bd" placeholder="leave blank to keep"></div>' +
      '<div><label>BD role label (optional)</label><input id="aom_role" placeholder="manager / assistant_manager"></div>' +
      '<div><label>Confirm</label><input id="aom_confirm" placeholder="type MOVE"></div>' +
      '<div style="display:flex;align-items:flex-end;gap:8px;"><button onclick="aomMove()">Move agency</button></div>' +
    '</div>' +
    '<div id="aom_user" class="out"><span class="log">Load an agency to see its current owner and manager.</span></div>' +
    '<div id="aom_out" class="out"></div>';
  return el;
}
function aomClear() {
  const box = document.getElementById('aom_user');
  if (box) box.innerHTML = '<span class="log">Domain changed. Load an agency.</span>';
}
async function aomLoad() {
  const aid = aomVal('aom_id');
  if (!aid) { aomOut('aom_user', 'warn', 'Enter an agency id.'); return; }
  aomOut('aom_user', 'info', 'Loading…');
  try {
    const d = await aomCall(aomDomain(), 'select', {
      table: 'agencies', filters: [{ col: 'id', op: '=', value: Number(aid) }], limit: 1,
    });
    const a = (d.data || [])[0];
    if (!a) throw new Error('agency not found');
    aomOut('aom_user', 'ok',
      '<b>#' + aomH(a.id) + ' · ' + aomH(a.agency_name) + '</b> · code ' + aomH(a.agency_code) +
      '<br>Owner user_id <b>' + aomH(a.user_id) + '</b> · created by <b>' + aomH(a.created_by_admin_id || '-') + '</b> (' + aomH(a.created_by_role || '-') + ')' +
      '<br>Country ' + aomH(a.country || '-') + ' · updated ' + aomH(a.updated_at || '-'));
  } catch (e) {
    aomOut('aom_user', 'bad', aomH(e.message));
  }
}
async function aomMove() {
  if (AOM.busy) return;
  const aid = Number(aomVal('aom_id'));
  const owner = Number(aomVal('aom_owner'));
  const bd = Number(aomVal('aom_bd') || 0);
  const role = aomVal('aom_role');
  if (aomVal('aom_confirm').toUpperCase() !== 'MOVE') { aomOut('aom_out', 'warn', 'Type <b>MOVE</b> to confirm.'); return; }
  if (!aid || !owner) { aomOut('aom_out', 'warn', 'Agency id and new owner id are required.'); return; }
  AOM.busy = true;
  aomOut('aom_out', 'info', 'Moving…');
  try {
    const d = await aomCall(aomDomain(), 'agency_move', { agency_id: aid, user_id: owner, bd_admin_id: bd || 0, bd_role: role });
    const b = d.before || {};
    const a = d.after || {};
    aomOut('aom_out', 'ok',
      '<b>Moved agency #' + aomH(aid) + '</b><br>' +
      'Owner ' + aomH(b.user_id) + ' → <b>' + aomH(a.user_id) + '</b> · ' +
      'BD ' + aomH(b.created_by_admin_id || '-') + ' → ' + aomH(a.created_by_admin_id || '-') +
      ' (' + aomH(a.created_by_role || '-') + ')');
    document.getElementById('aom_confirm').value = '';
    aomLoad();
  } catch (e) {
    aomOut('aom_out', 'bad', aomH(e.message));
  } finally {
    AOM.busy = false;
  }
}

/* ---------- requests + notifications ---------- */
function rqnCard() {
  const el = document.createElement('div');
  el.className = 'card';
  el.id = 'requests_card';
  el.innerHTML =
    '<h3><span class="card-title-left">Requests & notifications</span> <span class="chip accent">approve / reject / notify</span></h3>' +
    '<p class="desc">Pending staff-role, agency creation, agency join and room-theme requests with approve/reject buttons, ' +
    'plus any user’s notifications and a direct notify form.</p>' +
    '<div class="row">' +
      '<div><label>Domain</label><select id="rqn_domain" onchange="rqnLoad()"><option value="bigstar">Big Star</option><option value="fairy">Fairy Star</option></select></div>' +
      '<div style="display:flex;align-items:flex-end;gap:8px;"><button onclick="rqnLoad()">Load pending requests</button></div>' +
    '</div>' +
    '<div id="rqn_out" class="out"></div>' +
    '<div id="rqn_list" class="table-container" style="max-height:420px;"><div class="empty" style="border:0;">Load pending requests.</div></div>' +

    '<div style="margin-top:16px;border-top:1px solid var(--line,#3334);padding-top:12px;">' +
      '<b>User notifications</b>' +
      '<div class="row" style="margin-top:8px;">' +
        '<div><label>User id</label><input id="rqn_uid" placeholder="60080090"></div>' +
        '<div style="display:flex;align-items:flex-end;gap:8px;"><button class="secondary" onclick="rqnNotifications()">Load notifications</button></div>' +
      '</div>' +
      '<div id="rqn_notes" class="table-container" style="max-height:260px;"><div class="empty" style="border:0;">Load a user to see notifications.</div></div>' +
      '<div class="row" style="margin-top:10px;">' +
        '<div><label>Title</label><input id="rqn_title" placeholder="Notification"></div>' +
        '<div><label>Message</label><input id="rqn_msg" placeholder="Type the notification text"></div>' +
        '<div style="display:flex;align-items:flex-end;"><button onclick="rqnSend()">Send notification</button></div>' +
      '</div>' +
      '<div id="rqn_send_out" class="out"></div>' +
    '</div>';
  return el;
}
function rqnRows(title, rows, type, cols) {
  if (!rows.length) return '<div class="log" style="margin:8px 0;">' + aomH(title) + ': none</div>';
  return '<div style="margin:10px 0 4px;"><b>' + aomH(title) + '</b> <span class="log">(' + rows.length + ')</span></div>' +
    '<table><thead><tr>' + cols.map(c => '<th>' + aomH(c) + '</th>').join('') + '<th>Action</th></tr></thead><tbody>' +
    rows.map(r => '<tr>' +
      cols.map(c => '<td>' + aomH(typeof c === 'string' ? (r[c] != null ? r[c] : r[c.toLowerCase()]) : '') + '</td>').join('') +
      '<td><button class="secondary" style="padding:2px 8px;font-size:11px;" onclick="rqnAct(\'' + type + '\',' + Number(r.id) + ',\'approve\')">Approve</button> ' +
      '<button class="danger" style="padding:2px 8px;font-size:11px;" onclick="rqnAct(\'' + type + '\',' + Number(r.id) + ',\'reject\')">Reject</button></td>' +
    '</tr>').join('') + '</tbody></table>';
}
async function rqnLoad() {
  aomOut('rqn_out', 'info', 'Loading…');
  try {
    const d = await aomCall(rqnDomain(), 'requests_list', {});
    const x = d.data || {};
    document.getElementById('rqn_list').innerHTML =
      rqnRows('Staff role requests', x.staff_roles || [], 'staff_role', ['id', 'role', 'actor_name', 'target_name', 'created_at']) +
      rqnRows('Agency creation requests', x.agency_creations || [], 'agency_creation', ['id', 'agency_name', 'agency_code', 'owner_name', 'country', 'created_at']) +
      rqnRows('Agency join requests', x.agency_joins || [], 'agency_join', ['id', 'agency_name', 'user_name', 'type', 'created_at']) +
      rqnRows('Room theme requests', x.room_themes || [], 'room_theme', ['id', 'user_name', 'room_id', 'status', 'created_at']);
    aomOut('rqn_out', 'ok', 'Loaded pending requests.');
  } catch (e) {
    aomOut('rqn_out', 'bad', aomH(e.message));
  }
}
async function rqnAct(type, id, decision) {
  if (RQN.busy) return;
  RQN.busy = true;
  aomOut('rqn_out', 'info', decision + ' #' + id + '…');
  try {
    const d = await aomCall(rqnDomain(), 'request_action', { type, id, decision });
    aomOut('rqn_out', 'ok', '#' + id + ' → <b>' + aomH(d.status) + '</b>' + (d.role_assigned ? ' · role assigned' : '') + (d.agency_id ? ' · agency #' + d.agency_id : ''));
    rqnLoad();
  } catch (e) {
    aomOut('rqn_out', 'bad', aomH(e.message));
  } finally {
    RQN.busy = false;
  }
}
async function rqnNotifications() {
  const uid = aomVal('rqn_uid');
  if (!uid) { aomOut('rqn_send_out', 'warn', 'Enter a user id.'); return; }
  try {
    const d = await aomCall(rqnDomain(), 'notifications_list', { user_id: Number(uid) });
    const msgs = (d.data && d.data.messages) || [];
    const um = (d.data && d.data.user_messages) || [];
    const box = document.getElementById('rqn_notes');
    if (!msgs.length) { box.innerHTML = '<div class="empty" style="border:0;">No notifications for this user.</div>'; return; }
    box.innerHTML = '<table><thead><tr><th>ID</th><th>Title</th><th>Message</th><th>Global</th><th>At</th></tr></thead><tbody>' +
      msgs.map(m => '<tr><td>' + aomH(m.id) + '</td><td>' + aomH(m.title || m.message_type) + '</td><td>' + aomH((m.message || m.content || '').slice(0, 140)) + '</td><td>' + aomH(m.is_global ? 'yes' : 'no') + '</td><td class="log">' + aomH(m.created_at) + '</td></tr>').join('') +
      '</tbody></table>';
  } catch (e) {
    aomOut('rqn_send_out', 'bad', aomH(e.message));
  }
}
async function rqnSend() {
  const uid = Number(aomVal('rqn_uid'));
  const title = aomVal('rqn_title') || 'Notification';
  const msg = aomVal('rqn_msg');
  if (!uid || !msg) { aomOut('rqn_send_out', 'warn', 'User id and message are required.'); return; }
  try {
    const d = await aomCall(rqnDomain(), 'notify_user', { user_id: uid, title, message: msg, admin_id: 4 });
    aomOut('rqn_send_out', 'ok', 'Notification sent · message #' + aomH(d.message_id));
    document.getElementById('rqn_msg').value = '';
    rqnNotifications();
  } catch (e) {
    aomOut('rqn_send_out', 'bad', aomH(e.message));
  }
}

function aomMount() {
  const view = document.getElementById('view_dbadmin');
  if (!view || document.getElementById('agency_move_card')) return;
  const cards = view.querySelector('.cards');
  if (!cards) return;
  cards.appendChild(aomCard());
  cards.appendChild(rqnCard());
  if (typeof buildSubtabs === 'function') setTimeout(() => buildSubtabs(view), 80);
}

const aomTick = setInterval(() => {
  if (document.getElementById('requests_card')) { clearInterval(aomTick); return; }
  aomMount();
}, 500);
