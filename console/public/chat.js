/* =========================================================================
   Chat — inbox, full transcript with media, live WebSocket sync
   Endpoints: get_conversations / get_conversation_messages / send_chat_message
   Socket:    wss://<target>/ws/chat?user_id=<internal id>   (no auth)
   ========================================================================= */

const CH = {
  ownerPublic: '',
  ownerInternal: '',
  ownerName: '',
  convs: [],
  users: [],
  active: null,        // { otherInternal, otherPublic, name, profile, online }
  messages: [],
  byId: new Set(),
  loading: false,
  mode: 'inbox',
  ws: null,
  wsStatus: 'offline',
  wsRetry: 0,
  wsTimer: null,
  pingTimer: null,
  unreadTotal: 0,
};

const CH_MAX_MESSAGES = 2000;

function chatView() {
  return `
  <div class="view" id="view_chat">
    <div class="card">
      <h3><span class="card-title-left">Inbox — read and send as any user</span> <span class="chip err">NO AUTH</span></h3>
      <p class="desc"><code>get_conversations.php?user_id=</code> returns the whole inbox for any id,
      <code>get_conversation_messages.php</code> the full transcript (text, images, voice),
      <code>send_chat_message.php</code> posts as any <code>sender_id</code>. Live events come from
      <code>wss://…/ws/chat?user_id=</code>. Delete uses <code>delete_conversation.php</code> (per user;
      “both accounts” calls it twice). Single-message delete is broken server-side
      (<i>Unknown column 'deleted_at'</i>).</p>
      <div class="row">
        <div><label>user_id (public or internal)</label><input id="chat_uid" value="90099450"></div>
        <div><label>open a chat with user_id (optional)</label><input id="chat_new_uid" placeholder="e.g. 70036713"></div>
      </div>
      <div class="inline">
        <button onclick="chatLoadInbox()">Load inbox</button>
        <button class="secondary" onclick="chatOpenNew()">Open chat</button>
        <button class="secondary" onclick="chatReconnect()">↻ Reconnect WS</button>
        <button class="secondary" onclick="chatEnableNotify()">Notifications</button>
        <span id="chat_ws_state" class="chip info">WS offline</span>
        <span id="chat_owner_tag" class="chip info">no user loaded</span>
      </div>
    </div>

    <div class="chat-shell">
      <aside class="chat-side">
        <div class="chat-side-head">
          <b id="chat_list_title">Conversations</b><span id="chat_count" class="muted"></span>
        </div>
        <div class="chat-side-tools">
          <select id="chat_mode" onchange="chatSetMode(this.value)">
            <option value="inbox">Inbox</option>
            <option value="users">All users</option>
          </select>
          <input id="chat_search" placeholder="filter by name or id…" oninput="chatFilterList()">
        </div>
        <div id="chat_list" class="chat-list">
          <div class="chat-empty">Load an inbox to list accounts.</div>
        </div>
      </aside>

      <section class="chat-main">
        <header class="chat-head">
          <img id="chat_ava" class="chat-ava" alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E">
          <div class="chat-head-id">
            <b id="chat_name">No chat open</b>
            <span id="chat_sub" class="muted">Pick a conversation on the left.</span>
          </div>
          <div class="chat-head-actions">
            <span id="chat_msgcount" class="muted"></span>
            <select id="chat_del_scope" title="Who loses this conversation" style="width:auto;padding:6px 8px;font-size:12px;">
              <option value="one">delete: this account</option>
              <option value="both">delete: both accounts</option>
            </select>
            <button class="danger" onclick="chatDelete()">Delete chat</button>
            <button class="secondary" onclick="chatBlockOpen()">Block / Unblock</button>
            <button class="secondary" onclick="chatReload()">↻ Refresh</button>
          </div>
        </header>

        <div id="chat_msgs" class="chat-msgs">
          <div class="chat-empty">Pick a conversation on the left, or open a chat by user id.</div>
        </div>

        <div class="chat-compose">
          <div class="chat-compose-meta">
            <label class="chat-as"><input type="checkbox" id="chat_as_other"> send as the other user</label>
            <span id="chat_send_note" class="muted"></span>
          </div>
          <div class="chat-input-row">
            <textarea id="chat_input" rows="1" placeholder="Write a message… (Enter sends, Shift+Enter = new line)"></textarea>
            <button onclick="chatSend()">Send</button>
          </div>
        </div>
      </section>
    </div>
  </div>`;
}

function chatMount() {
  if (document.getElementById('view_chat')) return;
  const bar = document.getElementById('tabbar');
  const views = document.getElementById('views');
  if (!bar || !views || !document.getElementById('view_sql')) return;
  views.insertAdjacentHTML('beforeend', chatView());
  const b = document.createElement('button');
  b.className = 'tab';
  b.dataset.tab = 'chat';
  b.textContent = '💬 Chat';
  b.onclick = () => { switchTab('chat'); if (!CH.ownerInternal) chatLoadInbox(); };
  bar.appendChild(b);

  const box = document.getElementById('chat_input');
  if (box) {
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); chatSend(); }
    });
    box.addEventListener('input', () => {
      box.style.height = 'auto';
      box.style.height = Math.min(box.scrollHeight, 140) + 'px';
    });
  }
}

/* ---------- transport ---------- */

async function chatApiGet(path, auth) {
  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path, method: 'GET', auth: auth || 'none' }),
  });
  const raw = await r.text();
  let body = raw;
  try { body = JSON.parse(raw); } catch (e) {}
  return { status: r.status, body, raw };
}

async function chatApiPost(path, form) {
  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path, method: 'POST', body: new URLSearchParams(form).toString(), auth: 'none' }),
  });
  const raw = await r.text();
  let body = raw;
  try { body = JSON.parse(raw); } catch (e) {}
  return { status: r.status, body, raw };
}

/* ---------- helpers ---------- */

function chatAbs(u) {
  const s = String(u || '');
  if (!s) return '';
  if (/^(https?:)?\/\//i.test(s) || s.startsWith('data:')) return s;
  const base = String(window.APP_BASE || '').replace(/\/$/, '');
  return base ? base + '/' + s.replace(/^\/+/, '') : s;
}

function chatTime(s) {
  const t = String(s || '').replace('T', ' ').replace('Z', '');
  return t.length >= 16 ? t.slice(11, 16) : t;
}

function chatDay(s) {
  const t = String(s || '').replace('T', ' ').replace('Z', '');
  return t.slice(0, 10);
}

function chatDur(sec) {
  const n = Number(sec || 0);
  if (!n) return '';
  return Math.floor(n / 60) + ':' + String(Math.round(n % 60)).padStart(2, '0');
}

function chatNote(t) {
  const n = document.getElementById('chat_send_note');
  if (n) n.textContent = t;
}

function chatSetOwner(tag) {
  const el = document.getElementById('chat_owner_tag');
  if (el) el.textContent = tag;
}

// The chat API keys on users.id, so map a public id to the internal one.
async function chatResolve(uid) {
  const r = await chatApiGet('get_user_details.php?user_id=' + encodeURIComponent(uid));
  const u = (r.body && r.body.user) || null;
  if (u) return { internal: String(u.id), pub: String(u.unique_user_id || u.id), name: u.name || u.username || '' };
  return { internal: String(uid), pub: String(uid), name: '' };
}

/* ---------- inbox ---------- */

async function chatLoadInbox() {
  const uid = (document.getElementById('chat_uid') || {}).value || '';
  const list = document.getElementById('chat_list');
  CH.ownerPublic = uid;
  CH.mode = 'inbox';
  const modeSel = document.getElementById('chat_mode');
  if (modeSel) modeSel.value = 'inbox';
  if (list) list.innerHTML = '<div class="chat-empty">Loading inbox for ' + esc(uid) + '…</div>';

  const who = await chatResolve(uid);
  const changedUser = CH.ownerInternal !== who.internal;
  CH.ownerInternal = who.internal;
  CH.ownerName = who.name;
  chatSetOwner('acting as ' + who.pub + ' (id ' + who.internal + ')' + (who.name ? ' · ' + who.name : ''));

  const res = await chatApiGet('get_conversations.php?user_id=' + encodeURIComponent(who.internal) + '&limit=100');
  const data = (res.body && res.body.data) || {};
  CH.convs = data.conversations || [];
  chatRenderInbox();

  if (changedUser || !CH.ws || CH.ws.readyState > 1) chatConnect();
  else chatWsState('live');
}

function chatRenderInbox() {
  const list = document.getElementById('chat_list');
  const title = document.getElementById('chat_list_title');
  const counter = document.getElementById('chat_count');
  const q = ((document.getElementById('chat_search') || {}).value || '').toLowerCase().trim();
  if (title) title.textContent = 'Conversations';

  const rows = CH.convs.filter(x => {
    if (!q) return true;
    const hay = [x.other_user_id, x.other_user_unique_user_id, x.other_user_name, x.other_user_username]
      .join(' ').toLowerCase();
    return hay.indexOf(q) !== -1;
  });
  if (counter) counter.textContent = rows.length + (q ? '/' + CH.convs.length : '');
  if (!list) return;

  if (!CH.convs.length) {
    list.innerHTML = '<div class="chat-empty">No conversations for ' + esc(CH.ownerPublic) +
      '.<br><span class="muted">Switch to “All users” to start a new chat with any account.</span></div>';
    return;
  }
  if (!rows.length) {
    list.innerHTML = '<div class="chat-empty">Nothing matches “' + esc(q) + '”.</div>';
    return;
  }

  list.innerHTML = rows.map((x) => {
    const i = CH.convs.indexOf(x);
    const name = x.other_user_name || x.other_user_username || ('user ' + x.other_user_id);
    const pub = x.other_user_unique_user_id || x.other_user_id;
    const unread = Number(x.unread_count || 0);
    const ava = chatAbs(x.other_user_profile || '');
    return '<button class="chat-item" onclick="chatOpenAt(' + i + ')">' +
      '<img class="chat-ava sm" src="' + esc(ava) + '" alt="" onerror="this.style.visibility=\'hidden\'">' +
      '<span class="chat-item-body">' +
        '<span class="chat-item-top"><b>' + esc(name) + '</b>' +
          (unread ? ' <span class="chat-badge">' + unread + '</span>' : '') + '</span>' +
        '<span class="chat-item-sub">' + esc(String(x.last_message || '').slice(0, 46)) + '</span>' +
        '<span class="chat-item-meta">' + esc(pub) + ' · ' + esc(chatTime(x.last_message_at || x.last_message_time)) + '</span>' +
      '</span></button>';
  }).join('');
}

function chatSetMode(mode) {
  CH.mode = mode;
  const search = document.getElementById('chat_search');
  if (search) search.value = '';
  if (mode === 'users') chatLoadUsers();
  else chatRenderInbox();
}

async function chatLoadUsers() {
  const list = document.getElementById('chat_list');
  const title = document.getElementById('chat_list_title');
  const counter = document.getElementById('chat_count');
  if (title) title.textContent = 'All users';
  if (list) list.innerHTML = '<div class="chat-empty">Loading user directory…</div>';

  let rows = [];
  for (const lim of [1000, 500, 200]) {
    const res = await chatApiGet('get_all_users.php?limit=' + lim, 'static');
    const d = res.body;
    rows = (d && (d.users || (d.data && d.data.users))) || [];
    if (rows.length) break;
  }
  CH.users = rows;
  if (counter) counter.textContent = String(rows.length);
  chatRenderUsers();
}

function chatRenderUsers() {
  const list = document.getElementById('chat_list');
  const counter = document.getElementById('chat_count');
  const q = ((document.getElementById('chat_search') || {}).value || '').toLowerCase().trim();
  const all = CH.users || [];
  const rows = (q ? all.filter(u => [u.id, u.unique_user_id, u.name, u.username, u.phone]
      .join(' ').toLowerCase().indexOf(q) !== -1) : all).slice(0, 300);
  if (counter) counter.textContent = rows.length + (q ? '/' + all.length : '');
  if (!list) return;
  if (!rows.length) {
    list.innerHTML = '<div class="chat-empty">No users matched.<br><span class="muted">The directory only exposes 1,001 accounts — use “Open chat” with a known id for the rest.</span></div>';
    return;
  }
  list.innerHTML = rows.map(u => {
    const pid = String(u.unique_user_id || u.id);
    const ava = chatAbs(u.profile_url || u.profile || '');
    const name = u.name || u.username || ('user ' + pid);
    return '<button class="chat-item" onclick="chatOpenWith(\'' + esc(pid) + '\')">' +
      '<img class="chat-ava sm" src="' + esc(ava) + '" alt="" onerror="this.style.visibility=\'hidden\'">' +
      '<span class="chat-item-body">' +
        '<span class="chat-item-top"><b>' + esc(name) + '</b></span>' +
        '<span class="chat-item-sub">' + esc(u.username || '') + '</span>' +
        '<span class="chat-item-meta">' + esc(pid) + ' · id ' + esc(u.id) + '</span>' +
      '</span></button>';
  }).join('');
}

function chatFilterList() {
  if (CH.mode === 'users') chatRenderUsers();
  else chatRenderInbox();
}

/* ---------- open a conversation ---------- */

async function chatOpenAt(i) {
  const x = CH.convs[i];
  if (!x) return;
  CH.active = {
    otherInternal: String(x.other_user_id),
    otherPublic: String(x.other_user_unique_user_id || x.other_user_id),
    name: x.other_user_name || x.other_user_username || ('user ' + x.other_user_id),
    profile: chatAbs(x.other_user_profile || ''),
    online: x.is_online === true || x.status === 'online',
  };
  x.unread_count = 0;
  await chatOpenActive();
}

async function chatOpenWith(pid) {
  const id = String(pid || '').trim();
  if (!id) return;
  const field = document.getElementById('chat_new_uid');
  if (field) field.value = id;
  // The inbox owner may have been changed in the input since the last load;
  // re-resolve so the transcript is fetched for the right acting account.
  const ownerInput = ((document.getElementById('chat_uid') || {}).value || '').trim();
  if (!CH.ownerInternal || (ownerInput && String(ownerInput) !== String(CH.ownerPublic))) {
    await chatLoadInbox();
  }
  const who = await chatResolve(id);
  CH.active = { otherInternal: who.internal, otherPublic: who.pub, name: who.name || ('user ' + who.pub), profile: '', online: false };
  await chatOpenActive();
}

async function chatOpenNew() {
  const raw = ((document.getElementById('chat_new_uid') || {}).value || '').trim();
  if (!raw) { chatNote('enter a user id to open'); return; }
  await chatOpenWith(raw);
}

async function chatOpenActive() {
  CH.messages = [];
  CH.byId = new Set();
  chatNote('');
  const asOther = document.getElementById('chat_as_other');
  if (asOther) asOther.checked = false;
  chatRenderHead();
  await chatLoadHistory();
  chatMarkRead();
  chatRenderInbox();
}

/* ---------- full history (paginated, newest first) ---------- */

async function chatLoadHistory() {
  if (!CH.active || !CH.ownerInternal) return;
  const box = document.getElementById('chat_msgs');
  if (box) box.innerHTML = '<div class="chat-empty">Loading messages…</div>';

  const seen = new Map();
  let offset = 0;
  let more = true;
  let total = 0;
  let pages = 0;

  while (more && pages < 25) {
    const path = 'get_conversation_messages.php?user_id=' + encodeURIComponent(CH.ownerInternal) +
      '&other_user_id=' + encodeURIComponent(CH.active.otherInternal) +
      '&limit=100&offset=' + offset;
    const res = await chatApiGet(path);
    const data = (res.body && res.body.data) || {};
    const batch = data.messages || [];
    const pag = data.pagination || {};
    total = Number(pag.total || total);
    for (const m of batch) seen.set(String(m.id), m);
    more = !!pag.has_more && batch.length > 0;
    offset += batch.length || 100;
    pages++;
    if (seen.size >= CH_MAX_MESSAGES) break;
    if (batch.length === 0) break;
  }

  let msgs = [...seen.values()].sort((a, b) => Number(a.id) - Number(b.id));
  if (msgs.length > CH_MAX_MESSAGES) msgs = msgs.slice(-CH_MAX_MESSAGES);

  CH.messages = msgs;
  CH.byId = new Set(msgs.map(m => String(m.id)));
  CH.total = total;
  CH.capped = total > msgs.length;
  chatRenderMessages(true);
}

/* ---------- render ---------- */

function chatRenderHead() {
  const a = CH.active;
  const name = document.getElementById('chat_name');
  const sub = document.getElementById('chat_sub');
  const ava = document.getElementById('chat_ava');
  const cnt = document.getElementById('chat_msgcount');
  if (name) name.textContent = a ? a.name : 'No chat open';
  if (sub) sub.textContent = a ? (a.otherPublic + ' · id ' + a.otherInternal + (a.online ? ' · online' : ' · offline')) : 'Pick a conversation on the left.';
  if (ava && a) {
    ava.src = a.profile || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
    ava.style.visibility = a.profile ? 'visible' : 'hidden';
  }
  if (cnt) cnt.textContent = CH.messages.length ? CH.messages.length + (CH.capped ? ' / ' + CH.total : '') + ' msgs' : '';
}

function chatMsgHtml(m) {
  const isMine = String(m.sender_id) === String(CH.ownerInternal);
  const type = String(m.message_type || 'text');
  const url = chatAbs(m.media_url || '');
  let inner = '';

  if (type === 'image') {
    const src = chatAbs(m.image_url || m.media_url || '');
    inner = src
      ? '<a href="' + esc(src) + '" target="_blank" rel="noopener"><img class="chat-img" loading="lazy" src="' + esc(src) + '" alt="photo"></a>'
      : '<span class="chat-text">' + esc(m.message || '[image]') + '</span>';
  } else if (type === 'voice') {
    const d = chatDur(m.media_duration);
    inner = (url
      ? '<div class="chat-voice"><span class="chat-voice-ico">▶</span><audio controls preload="none" src="' + esc(url) + '"></audio></div>'
      : '<span class="chat-text">[voice]</span>') + (d ? '<span class="chat-voice-len">' + d + '</span>' : '');
  } else if (type === 'red_envelope' || type === 'red_envelope_notice') {
    inner = '<span class="chat-envelope env-red">' + esc(m.message || 'Red envelope') + '</span>';
  } else if (type === 'cp_invite') {
    inner = '<span class="chat-envelope env-cp">' + esc(m.message || 'CP invite') + '</span>';
  } else if (url && !m.message) {
    inner = '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(type) + ' attachment</a>';
  } else {
    inner = '<span class="chat-text">' + esc(m.message || '') + '</span>';
  }

  const iRead = Number(m.is_read) === 1;
  const meta = '<span class="chat-meta">' + esc(chatTime(m.created_at)) +
    (isMine ? (iRead ? ' · read' : ' · sent') : '') + '</span>';

  return '<div class="chat-row ' + (isMine ? 'mine' : 'theirs') + '" data-mid="' + esc(m.id) + '">' +
    '<div class="chat-bubble">' + inner + meta + '</div></div>';
}

function chatRenderMessages(toBottom) {
  const box = document.getElementById('chat_msgs');
  if (!box) return;
  if (!CH.messages.length) {
    box.innerHTML = '<div class="chat-empty">No messages yet. Send one below — it creates the conversation.</div>';
    chatRenderHead();
    return;
  }
  let html = '';
  if (CH.capped) {
    html += '<div class="chat-loadmore"><span class="muted">Showing the latest ' + CH.messages.length + ' of ' + CH.total + ' messages</span></div>';
  }
  let lastDay = '';
  for (const m of CH.messages) {
    const day = chatDay(m.created_at);
    if (day && day !== lastDay) {
      lastDay = day;
      html += '<div class="chat-day"><span>' + esc(day) + '</span></div>';
    }
    html += chatMsgHtml(m);
  }
  box.innerHTML = html;
  if (toBottom !== false) box.scrollTop = box.scrollHeight;
  chatRenderHead();
}

function chatAppendOne(m) {
  if (!m || CH.byId.has(String(m.id))) return;
  CH.byId.add(String(m.id));
  CH.messages.push(m);
  const box = document.getElementById('chat_msgs');
  if (!box) return;
  const nearBottom = Math.abs(box.scrollHeight - box.scrollTop - box.clientHeight) < 80;
  const empty = box.querySelector('.chat-empty');
  if (empty) box.innerHTML = '';
  const days = box.querySelectorAll('.chat-day');
  const lastDay = days.length ? days[days.length - 1].textContent : '';
  const day = chatDay(m.created_at);
  let html = '';
  if (!lastDay || lastDay !== day) html += '<div class="chat-day"><span>' + esc(day) + '</span></div>';
  html += chatMsgHtml(m);
  box.insertAdjacentHTML('beforeend', html);
  if (nearBottom) box.scrollTop = box.scrollHeight;
  chatRenderHead();
}

async function chatSyncNewest() {
  if (!CH.active || !CH.ownerInternal) return;
  const path = 'get_conversation_messages.php?user_id=' + encodeURIComponent(CH.ownerInternal) +
    '&other_user_id=' + encodeURIComponent(CH.active.otherInternal) + '&limit=100&offset=0';
  const res = await chatApiGet(path);
  const batch = ((res.body && res.body.data) || {}).messages || [];
  batch.sort((a, b) => Number(a.id) - Number(b.id)).forEach(chatAppendOne);
}

/* ---------- send ---------- */

async function chatSend() {
  const box = document.getElementById('chat_input');
  const text = (box && box.value || '').trim();
  if (!CH.active || !CH.ownerInternal) { chatNote('open a conversation first'); return; }
  if (!text) { chatNote('nothing to send'); return; }

  const asOther = !!(document.getElementById('chat_as_other') || {}).checked;
  const sender = asOther ? CH.active.otherInternal : CH.ownerInternal;
  const receiver = asOther ? CH.ownerInternal : CH.active.otherInternal;

  chatNote('sending…');
  const res = await chatApiPost('send_chat_message.php', {
    sender_id: sender, receiver_id: receiver, message: text, message_type: 'text',
  });
  const ok = res.body && res.body.status === 'success';
  if (!ok) {
    chatNote('failed: ' + ((res.body && res.body.message) || ('HTTP ' + res.status)));
    return;
  }
  if (box) { box.value = ''; box.style.height = 'auto'; }
  chatNote('sent as ' + (asOther ? ('user ' + CH.active.otherPublic) : ('user ' + CH.ownerPublic)));
  const d = (res.body && res.body.data) || {};
  if (d.id || d.message_id) chatAppendOne(d);
  else await chatSyncNewest();
}

/* ---------- live WebSocket ---------- */

function chatWsState(state) {
  CH.wsStatus = state;
  const el = document.getElementById('chat_ws_state');
  if (!el) return;
  el.textContent = state === 'live' ? 'WS live' : (state === 'connecting' ? 'WS connecting…' : 'WS offline');
  el.className = 'chip ' + (state === 'live' ? 'ok' : (state === 'connecting' ? 'info' : 'warn'));
}

function chatWsUrl() {
  let host = String(window.APP_BASE || 'https://bigstarvoice.online');
  host = host.split('https://').join('').split('http://').join('');
  while (host.endsWith('/')) host = host.slice(0, -1);
  return 'wss://' + host + '/ws/chat?user_id=' + encodeURIComponent(CH.ownerInternal);
}

function chatConnect() {
  if (!CH.ownerInternal) return;
  chatWsClose();
  chatWsState('connecting');
  let ws;
  try { ws = new WebSocket(chatWsUrl()); }
  catch (e) { chatWsState('offline'); chatScheduleReconnect(); return; }
  CH.ws = ws;

  ws.onopen = () => {
    CH.wsRetry = 0;
    chatWsState('live');
    chatPing();
  };
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(String(ev.data)); } catch (e) { return; }
    chatHandleEvent(msg);
  };
  ws.onerror = () => {};
  ws.onclose = () => {
    if (CH.ws !== ws) return;
    chatWsState('offline');
    clearInterval(CH.pingTimer);
    chatScheduleReconnect();
  };
}

function chatPing() {
  clearInterval(CH.pingTimer);
  CH.pingTimer = setInterval(() => {
    try { if (CH.ws && CH.ws.readyState === 1) CH.ws.send(JSON.stringify({ action: 'ping' })); } catch (e) {}
  }, 25000);
}

function chatScheduleReconnect() {
  clearTimeout(CH.wsTimer);
  const delay = Math.min(30000, 2000 * Math.pow(1.6, CH.wsRetry++));
  CH.wsTimer = setTimeout(() => { if (CH.ownerInternal) chatConnect(); }, delay);
}

function chatWsClose() {
  clearTimeout(CH.wsTimer);
  clearInterval(CH.pingTimer);
  const ws = CH.ws;
  CH.ws = null;
  if (ws) { try { ws.onclose = null; ws.close(); } catch (e) {} }
}

function chatReconnect() {
  if (!CH.ownerInternal) { chatLoadInbox(); return; }
  CH.wsRetry = 0;
  chatConnect();
}

function chatWsSend(obj) {
  try {
    if (CH.ws && CH.ws.readyState === 1) { CH.ws.send(JSON.stringify(obj)); return true; }
  } catch (e) {}
  return false;
}

function chatMarkRead() {
  if (!CH.active || !CH.ownerInternal) return;
  const sent = chatWsSend({
    action: 'mark_read', user_id: CH.ownerInternal, other_user_id: CH.active.otherInternal,
  });
  if (!sent) {
    // fall back to the HTTP route if the socket is down
    chatApiPost('mark_messages_read.php', {
      user_id: CH.ownerInternal, other_user_id: CH.active.otherInternal,
    });
  }
}

function chatHandleEvent(msg) {
  const ev = msg.event || msg.action || '';
  const d = msg.data || {};

  if (ev === 'message:new') {
    const from = String(d.sender_id || d.from_user_id || '');
    const to = String(d.receiver_id || d.to_user_id || '');
    const mine = from === String(CH.ownerInternal);
    const incoming = to === String(CH.ownerInternal);
    if (!mine && !incoming) return;

    const other = mine ? to : from;
    if (CH.active && other === String(CH.active.otherInternal)) {
      chatAppendOne(d);
      if (incoming) chatMarkRead();
    } else if (incoming) {
      const conv = CH.convs.find(c => String(c.other_user_id) === from);
      if (conv) {
        conv.unread_count = Number(conv.unread_count || 0) + 1;
        conv.last_message = d.message || (d.message_type ? '[' + d.message_type + ']' : '');
        conv.last_message_at = d.created_at;
      }
      chatRenderInbox();
      chatNotify(d);
    }
    return;
  }

  if (ev === 'message:read' || ev === 'chat:messages_read') {
    const ids = d.message_ids || [];
    if (!Array.isArray(ids) || !ids.length) return;
    const set = new Set(ids.map(String));
    let touched = false;
    for (const m of CH.messages) {
      if (set.has(String(m.id)) && !Number(m.is_read)) { m.is_read = 1; touched = true; }
    }
    if (touched) chatRenderMessages(false);
    return;
  }

  if (ev === 'user:online_status') {
    if (CH.active && String(d.user_id) === String(CH.active.otherInternal)) {
      CH.active.online = !!d.is_online;
      chatRenderHead();
    }
    return;
  }
}

/* ---------- notifications ---------- */

function chatNotify(m) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && CH.active && String(m.sender_id) === String(CH.active.otherInternal)) return;
  const sender = (m.sender && (m.sender.name || m.sender.username)) || ('user ' + (m.sender_id || ''));
  const body = m.message || ('[' + (m.message_type || 'message') + ']');
  try { new Notification(sender, { body: String(body).slice(0, 140), tag: 'bigstar-chat' }); } catch (e) {}
}

async function chatEnableNotify() {
  if (!('Notification' in window)) { chatNote('this browser has no Notification API'); return; }
  if (Notification.permission === 'granted') { chatNote('notifications already enabled'); return; }
  const p = await Notification.requestPermission();
  chatNote(p === 'granted' ? 'notifications enabled' : 'notifications ' + p);
}

/* ---------- block / unblock ---------- */
function chatBlockOpen() {
  if (!CH.active || !CH.ownerInternal) { chatNote('open a conversation first'); return; }
  openBlockTool(CH.ownerInternal, CH.active.otherInternal);
}

/* ---------- delete ---------- */

async function chatDelete() {
  if (!CH.active || !CH.ownerInternal) { chatNote('open a conversation first'); return; }
  const scope = ((document.getElementById('chat_del_scope') || {}).value) || 'one';
  const who = CH.active.name + ' (' + CH.active.otherPublic + ')';
  const msg = scope === 'both'
    ? 'Delete this chat for BOTH accounts (yours and ' + who + ')?\n\nThe inbox entry is removed permanently. Messages are NOT erased and stay readable via "Open chat" by user id.'
    : 'Delete this chat from your inbox only (the other side keeps it)?\n\nThe inbox entry is removed permanently. Messages are NOT erased.';
  if (!confirm(msg)) return;

  chatNote('deleting…');
  const targets = scope === 'both'
    ? [[CH.ownerInternal, CH.active.otherInternal], [CH.active.otherInternal, CH.ownerInternal]]
    : [[CH.ownerInternal, CH.active.otherInternal]];

  const lines = [];
  let okAll = true;
  for (const [u, o] of targets) {
    const res = await chatApiPost('delete_conversation.php', { user_id: u, other_user_id: o });
    const ok = res.body && res.body.status === 'success';
    if (!ok) okAll = false;
    lines.push((ok ? 'OK   ' : 'FAIL ') + u + ' vs ' + o + ' → ' + ((res.body && res.body.message) || res.status));
  }

  // Drop it from the local inbox list (the server removed the conversation row).
  const removed = CH.convs.findIndex(c => String(c.other_user_id) === String(CH.active.otherInternal));
  if (removed >= 0) CH.convs.splice(removed, 1);
  chatRenderInbox();

  if (okAll) {
    CH.active = null;
    CH.messages = [];
    CH.byId = new Set();
    chatRenderHead();
    const box = document.getElementById('chat_msgs');
    if (box) box.innerHTML = '<div class="chat-empty">Chat deleted from ' +
      (scope === 'both' ? 'both inboxes' : 'this inbox') +
      '. Messages still exist — use “Open chat” with the user id to read them.</div>';
  }
  chatNote(lines.join(' · '));
}

/* ---------- misc ---------- */

async function chatReload() {
  if (CH.active) { await chatLoadHistory(); chatMarkRead(); return; }
  if (CH.mode === 'users') { await chatLoadUsers(); return; }
  await chatLoadInbox();
}

document.addEventListener('DOMContentLoaded', () => setTimeout(chatMount, 0));
setTimeout(chatMount, 320);
