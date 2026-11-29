/* ============================================================
   Visitors admin - edit profile_visitors under the Fans area.
   Profile visitor rows are written through the DB bridge.
   ============================================================ */

const VIS = { rows: [], domain: 'bigstar', loading: false };

function visH(s) { return esc(s == null ? '' : String(s)); }
function visDomain() {
  const el = document.getElementById('vis_domain');
  if (el && el.value) return el.value;
  if (window.DBA && DBA.domain) return DBA.domain;
  const b = String(window.APP_BASE || '').toLowerCase();
  if (b.includes('fairystar')) return 'fairy';
  if (b.includes('kingstar')) return 'king';
  return 'bigstar';
}
async function visCall(action, payload) {
  const r = await fetch('/api/dbadmin/call', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain: visDomain(), action, payload: payload || {} }),
  });
  const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON' }));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}
function visVal(id) { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
function visNum(id, fallback) { const n = Number(visVal(id)); return Number.isFinite(n) ? n : fallback; }
function visNow() { return new Date().toISOString().slice(0, 19).replace('T', ' '); }
function visOut(kind, html) {
  const el = document.getElementById('out_vis');
  if (el) el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}

function visCard() {
  const el = document.createElement('div');
  el.className = 'card';
  el.id = 'visitor_admin_card';
  el.innerHTML =
    '<h3><span class="card-title-left">Visitors admin — profile_visitors</span> <span class="chip warn">DB update</span></h3>' +
    '<p class="desc">Load a profile’s visitors, edit the visit time or visitor, insert a missing visit, or delete a row. ' +
    'This edits the real <code>profile_visitors</code> table; no self/deleted rows are created automatically.</p>' +
    '<div class="row">' +
      '<div><label>Domain</label><select id="vis_domain" onchange="visLoad()"><option value="bigstar">Big Star</option><option value="fairy">Fairy Star</option><option value="king">King Star (bridge unavailable)</option></select></div>' +
      '<div><label>Profile user_id</label><input id="vis_profile_uid" value="60080090" oninput="visLoad()"></div>' +
      '<div><label>Row id (update/delete)</label><input id="vis_id" placeholder="id"></div>' +
      '<div><label>Visitor user_id</label><input id="vis_visitor_uid" placeholder="visitor id"></div>' +
    '</div>' +
    '<div class="row">' +
      '<div><label>Visited at (Y-m-d H:i:s)</label><input id="vis_visited" placeholder="leave blank = now"></div>' +
      '<div><label>First visited at</label><input id="vis_first" placeholder="leave blank = now"></div>' +
    '</div>' +
    '<div class="inline">' +
      '<button onclick="visLoad()">Load visitors</button>' +
      '<button class="secondary" onclick="visInsert()">Insert visit</button>' +
      '<button class="secondary" onclick="visUpdate()">Update row</button>' +
      '<button class="danger" onclick="visDelete()">Delete row</button>' +
    '</div>' +
    '<div id="vis_list" class="table-container" style="max-height:360px;"><div class="empty" style="border:0;">Load a profile to see visitors.</div></div>' +
    '<div id="out_vis" class="out"><span class="log">Load visitors to edit.</span></div>';
  return el;
}

async function visLoad() {
  const pid = visNum('vis_profile_uid', 0);
  if (!pid) { visOut('warn', 'Enter a profile user_id.'); return; }
  if (VIS.loading) return;
  VIS.loading = true;
  const list = document.getElementById('vis_list');
  if (list) list.innerHTML = '<span class="log">Loading visitors…</span>';
  try {
    const d = await visCall('select', {
      table: 'profile_visitors',
      columns: ['id', 'profile_user_id', 'visitor_user_id', 'visited_at', 'first_visited_at', 'updated_at'],
      filters: [{ col: 'profile_user_id', op: '=', value: pid }],
      order_by: 'visited_at', order_dir: 'DESC', limit: 300,
    });
    VIS.rows = d.data || [];
    visRender();
  } catch (e) {
    visOut('err', visH(e.message));
    if (list) list.innerHTML = '<div class="status err"><span class="dot"></span>' + visH(e.message) + '</div>';
  } finally {
    VIS.loading = false;
  }
}

function visRender() {
  const list = document.getElementById('vis_list');
  if (!list) return;
  if (!VIS.rows.length) {
    list.innerHTML = '<div class="empty" style="border:0;">No visitors for this profile.</div>';
    return;
  }
  list.innerHTML = '<table class="table"><thead><tr><th>ID</th><th>Profile</th><th>Visitor</th><th>Visited</th><th>First visit</th><th></th></tr></thead><tbody>' +
    VIS.rows.map(r => '<tr>' +
      '<td><b>' + visH(r.id) + '</b></td>' +
      '<td>' + visH(r.profile_user_id) + '</td>' +
      '<td>' + visH(r.visitor_user_id) + '</td>' +
      '<td class="small">' + visH(r.visited_at || '') + '</td>' +
      '<td class="small">' + visH(r.first_visited_at || '') + '</td>' +
      '<td><button class="secondary" onclick="visEdit(' + Number(r.id) + ')">Edit</button></td>' +
      '</tr>').join('') + '</tbody></table>';
}

function visEdit(id) {
  const r = VIS.rows.find(x => Number(x.id) === Number(id));
  if (!r) return;
  const set = (k, v) => { const el = document.getElementById(k); if (el) el.value = v == null ? '' : v; };
  set('vis_id', r.id);
  set('vis_profile_uid', r.profile_user_id);
  set('vis_visitor_uid', r.visitor_user_id);
  set('vis_visited', r.visited_at || '');
  set('vis_first', r.first_visited_at || '');
  visOut('info', 'Row #' + visH(r.id) + ' loaded.');
}

async function visInsert() {
  const pid = visNum('vis_profile_uid', 0);
  const visitor = visNum('vis_visitor_uid', 0);
  if (!pid || !visitor) { visOut('warn', 'Profile user_id and visitor user_id are required.'); return; }
  const now = visNow();
  const fields = {
    profile_user_id: pid,
    visitor_user_id: visitor,
    visited_at: visVal('vis_visited') || now,
    first_visited_at: visVal('vis_first') || now,
  };
  try {
    const d = await visCall('insert', { table: 'profile_visitors', fields });
    visOut('ok', 'Visitor row inserted · #' + visH(d.insert_id || ''));
    await visLoad();
  } catch (e) { visOut('err', 'Insert failed: ' + visH(e.message)); }
}

async function visUpdate() {
  const id = visNum('vis_id', 0);
  const pid = visNum('vis_profile_uid', 0);
  const visitor = visNum('vis_visitor_uid', 0);
  if (!id) { visOut('warn', 'Load/edit a row first (row id required).'); return; }
  if (!pid || !visitor) { visOut('warn', 'Profile user_id and visitor user_id are required.'); return; }
  const fields = { profile_user_id: pid, visitor_user_id: visitor };
  if (visVal('vis_visited')) fields.visited_at = visVal('vis_visited');
  if (visVal('vis_first')) fields.first_visited_at = visVal('vis_first');
  try {
    await visCall('update', { table: 'profile_visitors', filters: [{ col: 'id', op: '=', value: id }], fields });
    visOut('ok', 'Visitor row #' + visH(id) + ' updated.');
    await visLoad();
  } catch (e) { visOut('err', 'Update failed: ' + visH(e.message)); }
}

async function visDelete() {
  const id = visNum('vis_id', 0);
  if (!id) { visOut('warn', 'Load/edit a row first (row id required).'); return; }
  if (prompt('Delete visitor row #' + id + '? Type DELETE:') !== 'DELETE') return;
  try {
    await visCall('delete', { table: 'profile_visitors', filters: [{ col: 'id', op: '=', value: id }], confirm: 'DELETE' });
    visOut('ok', 'Visitor row #' + visH(id) + ' deleted.');
    await visLoad();
  } catch (e) { visOut('err', 'Delete failed: ' + visH(e.message)); }
}

function visMount() {
  const view = document.getElementById('view_users');
  if (!view || document.getElementById('visitor_admin_card')) return;
  let cards = view.querySelector('.cards');
  if (!cards) {
    cards = document.createElement('div');
    cards.className = 'cards';
    cards.style.marginTop = '18px';
    view.appendChild(cards);
  }
  cards.appendChild(visCard());
  const dom = document.getElementById('vis_domain');
  if (dom) {
    dom.value = (window.DBA && DBA.domain) ? DBA.domain : visDomain();
    if (!dom.value) dom.value = 'bigstar';
  }
  if (typeof buildSubtabs === 'function') setTimeout(() => buildSubtabs(view), 60);
}

(function () {
  let n = 0;
  const t = setInterval(() => {
    if (document.getElementById('view_users')) { clearInterval(t); visMount(); }
    if (++n > 100) clearInterval(t);
  }, 200);
})();
