/* =========================================================================
   Friends — list / unfriend any user's friends (friend_api.php, no auth)
   ========================================================================= */

function frView() {
  return `
  <div class="view" id="view_friends">
    <div class="cards">

      <div class="card">
        <h3><span class="card-title-left">Friends of a user</span> <span class="chip err">NO AUTH</span></h3>
        <p class="desc"><code>friend_api.php?action=list_friends&amp;user_id=</code> returns any user's friend list
        without a token. Works with the public/unique id.</p>
        <div class="row">
          <div><label>user_id</label><input id="fr_uid" value="90099450"></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button onclick="frLoad()">Load friends</button>
          <button class="secondary" onclick="frLoadRequests()">Load requests</button>
        </div>
        ${outH('fr_list')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">Send friend request</span> <span class="chip err">NO AUTH</span></h3>
        <p class="desc"><code>friend_api.php?action=send_request</code> takes <code>user_id</code> (sender) and
        <code>target_user_id</code>. No token or session is required, so a request can be sent from any account to any
        other. The target accepts it in the Requests card below.</p>
        <div class="row">
          <div><label>From user_id</label><input id="fr_req_from" value="90099450"></div>
          <div><label>To user_id</label><input id="fr_req_to" placeholder="e.g. 70036713"></div>
        </div>
        <div class="inline">
          <button onclick="frSendRequest()">Send request</button>
          <button class="secondary" onclick="frSendAndAccept()">Send + accept (own accounts)</button>
        </div>
        ${outH('fr_send')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">Unfriend</span> <span class="chip err">NO AUTH</span></h3>
        <p class="desc"><code>action=unfriend</code> takes <code>user_id</code> + <code>target_user_id</code> and
        removes the friendship for <b>both</b> sides. Neither id is checked against a session, so this can
        remove any friendship between any two users.</p>
        <div class="row">
          <div><label>user_id (the friend list owner)</label><input id="fr_del_uid" value="90099450"></div>
          <div><label>target_user_id (comma separated)</label><input id="fr_del_targets" value=""></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="danger" onclick="frUnfriendListed()">Unfriend these targets</button>
          <button class="danger" onclick="frUnfriendAll()">Unfriend ALL friends of this user</button>
        </div>
        ${outH('fr_del')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">Requests (incoming / outgoing)</span> <span class="chip info">restore</span></h3>
        <p class="desc">Accept or reject pending requests. Use this to recreate a friendship after removing it.</p>
        <div class="row">
          <div><label>user_id</label><input id="fr_req_uid" value="90099450"></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button onclick="frLoadRequests()">Load requests</button>
        </div>
        ${outH('fr_req')}
      </div>

    </div>
  </div>`;
}

function frMount() {
  if (document.getElementById('view_friends')) return;
  const bar = document.getElementById('tabbar');
  const views = document.getElementById('views');
  if (!bar || !views || !document.getElementById('view_sql')) return;
  views.insertAdjacentHTML('beforeend', frView());
  const b = document.createElement('button');
  b.className = 'tab';
  b.dataset.tab = 'friends';
  b.textContent = '🤝 Friends';
  b.onclick = () => switchTab('friends');
  bar.appendChild(b);
}

async function frApi(body) {
  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'friend_api.php', method: 'POST', auth: 'none', body }),
  });
  const raw = await r.text();
  let parsed = raw;
  try { parsed = JSON.parse(raw); } catch (e) {}
  return { status: r.status, ok: r.ok, raw, body: parsed };
}

function frOut(id, html) {
  const el = document.getElementById(id.startsWith('out_') ? id : 'out_' + id);
  if (el) el.innerHTML = html;
}

function frStatus(code, text, cls) {
  return '<div class="status ' + (cls || (code >= 200 && code < 300 ? 'ok' : 'err')) +
    '"><span class="dot"></span>HTTP ' + code + (text ? ' — ' + esc(text) : '') + '</div>';
}

function frFriendsOf(res) {
  const d = (res.body && res.body.data) || {};
  return d.friends || [];
}

async function frSendRequest() {
  const from = (document.getElementById('fr_req_from') || {}).value || '';
  const to = (document.getElementById('fr_req_to') || {}).value || '';
  if (!from || !to) { renderApiResponse('fr_send', { status: 400, ok: false, body: { status: 'error', message: 'enter both user ids' } }); return; }

  const res = await frApi({ action: 'send_request', user_id: from, target_user_id: to });
  const ok = res.body && res.body.status === 'success';
  renderApiResponse('fr_send', res, { note: ok ? ('request ' + from + ' → ' + to) : 'failed' });
  if (ok) await frLoadRequests();
  return res;
}

async function frSendAndAccept() {
  const res = await frSendRequest();
  const rid = res && res.body && res.body.data && res.body.data.request_id;
  if (!rid) return;
  const to = (document.getElementById('fr_req_to') || {}).value || '';
  const acc = await frApi({ action: 'accept_request', user_id: to, request_id: rid });
  renderApiResponse('fr_send', acc, { note: 'sent + accepted as ' + to + ' · request ' + rid });
  await frLoadRequests();
}

async function frLoad() {
  const uid = (document.getElementById('fr_uid') || {}).value || '';
  const delUid = document.getElementById('fr_del_uid');
  if (delUid) delUid.value = uid;
  frOut('fr_list', '<div class="status info"><span class="dot"></span>Loading friends of ' + esc(uid) + '…</div>');

  const res = await frApi({ action: 'list_friends', user_id: uid });
  const friends = frFriendsOf(res);
  if (!friends.length) {
    renderApiResponse('fr_list', res, { note: 'no friends returned' });
    return;
  }

  const rows = friends.map(f => {
    const id = f.user_id;
    return '<tr>' +
      '<td><b>' + esc(id) + '</b></td>' +
      '<td>' + esc(f.name || '') + '</td>' +
      '<td>' + esc(f.username || '') + '</td>' +
      '<td>' + (f.profile_url
        ? '<a href="' + esc(f.profile_url) + '" target="_blank">profile</a>'
        : '<span class="muted">—</span>') + '</td>' +
      '<td><button class="danger" onclick="frUnfriendOne(\'' + uid + '\',\'' + id + '\')">Unfriend</button></td>' +
      '</tr>';
  }).join('');

  frOut('fr_list', frStatus(res.status, friends.length + ' friend(s)') +
    '<table class="table"><thead><tr><th>user_id</th><th>name</th><th>username</th><th>profile</th><th></th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table>');
}

async function frUnfriendOne(uid, target) {
  if (!confirm('Remove friendship: user ' + uid + '  ←→  ' + target + ' ?')) return;
  const res = await frApi({ action: 'unfriend', user_id: uid, target_user_id: target });
  const d = (res.body && res.body.data) || {};
  frOut('fr_del', frStatus(res.status, (res.body && res.body.message) || '', res.body && res.body.status === 'success' ? 'ok' : 'err') +
    '<pre>' + esc('user_id=' + uid + '  target_user_id=' + target + '  status=' + (d.status || '?')) + '</pre>');
  await frLoad();
}

async function frUnfriendListed() {
  const uid = (document.getElementById('fr_del_uid') || {}).value || '';
  const raw = (document.getElementById('fr_del_targets') || {}).value || '';
  const targets = raw.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
  if (!targets.length) { frOut('fr_del', frStatus(400, 'enter at least one target_user_id', 'warn')); return; }
  if (!confirm('Unfriend ' + targets.length + ' target(s) from user ' + uid + '?')) return;

  const lines = [];
  for (const t of targets) {
    const res = await frApi({ action: 'unfriend', user_id: uid, target_user_id: t });
    const ok = res.body && res.body.status === 'success';
    lines.push((ok ? 'OK   ' : 'FAIL ') + t + '  ' + ((res.body && res.body.message) || res.status));
  }
  frOut('fr_del', frStatus(200, lines.length + ' target(s) processed') + '<pre>' + esc(lines.join('\n')) + '</pre>');
  await frLoad();
}

async function frUnfriendAll() {
  const uid = (document.getElementById('fr_del_uid') || {}).value || '';
  const res = await frApi({ action: 'list_friends', user_id: uid });
  const friends = frFriendsOf(res);
  if (!friends.length) { frOut('fr_del', frStatus(res.status, 'this user has no friends', 'warn')); return; }
  if (!confirm('This removes ALL ' + friends.length + ' friends of user ' + uid + '. Continue?')) return;
  if (!confirm('Really remove all ' + friends.length + ' friendships? There is no undo.')) return;

  const lines = [];
  for (const f of friends) {
    const r = await frApi({ action: 'unfriend', user_id: uid, target_user_id: f.user_id });
    const ok = r.body && r.body.status === 'success';
    lines.push((ok ? 'OK   ' : 'FAIL ') + f.user_id + '  ' + ((r.body && r.body.message) || r.status));
    await new Promise(r2 => setTimeout(r2, 300));
  }
  frOut('fr_del', frStatus(200, 'processed ' + friends.length + ' friend(s)') + '<pre>' + esc(lines.join('\n')) + '</pre>');
  await frLoad();
}

async function frLoadRequests() {
  const uid = (document.getElementById('fr_req_uid') || {}).value ||
              (document.getElementById('fr_uid') || {}).value || '';
  frOut('fr_req', '<div class="status info"><span class="dot"></span>Loading requests for ' + esc(uid) + '…</div>');

  const inc = await frApi({ action: 'list_incoming', user_id: uid });
  const out = await frApi({ action: 'list_outgoing', user_id: uid });
  const pick = (res) => {
    const d = (res.body && res.body.data) || {};
    return d.requests || d.friend_requests || [];
  };
  const a = pick(inc), b = pick(out);

  const reqRow = (r, dir) => {
    const rid = r.id || r.request_id;
    const other = r.from_user_id || r.user_id || r.to_user_id || r.target_user_id || '';
    const who = r.name || r.username || '';
    const actions = dir === 'in'
      ? '<button onclick="frRespond(\'' + uid + '\',\'' + rid + '\',\'accept\')">Accept</button> ' +
        '<button class="danger" onclick="frRespond(\'' + uid + '\',\'' + rid + '\',\'reject\')">Reject</button>'
      : '<button class="secondary" onclick="frCancel(\'' + uid + '\',\'' + rid + '\')">Cancel</button>';
    return '<tr><td>' + esc(rid) + '</td><td>' + esc(other) + '</td><td>' + esc(who) + '</td><td>' +
      esc(r.status || '') + '</td><td>' + actions + '</td></tr>';
  };

  const block = (title, list, dir, res) => {
    if (!list.length) return frStatus(res.status, title + ': none', 'info');
    return frStatus(res.status, title + ': ' + list.length) +
      '<table class="table"><thead><tr><th>request_id</th><th>other user</th><th>name</th><th>status</th><th></th></tr></thead><tbody>' +
      list.map(r => reqRow(r, dir)).join('') + '</tbody></table>';
  };

  frOut('fr_req', block('Incoming', a, 'in', inc) + block('Outgoing', b, 'out', out));
}

let frBusy = false;

async function frRespond(uid, rid, decision) {
  if (frBusy) return;
  frBusy = true;
  try {
    const res = await frApi({ action: 'respond_request', user_id: uid, request_id: rid, response: decision });
    const ok = res.body && res.body.status === 'success';
    renderApiResponse('fr_del', res);
    await frLoadRequests();
  } finally { frBusy = false; }
}

async function frCancel(uid, rid) {
  if (frBusy) return;
  frBusy = true;
  try {
    const res = await frApi({ action: 'cancel_request', user_id: uid, request_id: rid });
    const ok = res.body && res.body.status === 'success';
    renderApiResponse('fr_del', res);
    await frLoadRequests();
  } finally { frBusy = false; }
}

// Mount once the main shell has rendered (app.js runs first and calls renderViews()).
document.addEventListener('DOMContentLoaded', () => setTimeout(frMount, 0));
setTimeout(frMount, 300);
