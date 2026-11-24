/* =========================================================================
   Room live chat + voice
   - chat: room WebSocket send_message / live feed (ignores room kicks)
   - voice: get_livekit_token.php → LiveKit; seated users can publish
   ========================================================================= */

const RV = {
  ws: null,
  room: null,
  lib: null,
  micOn: false,
  canPublish: false,
  lines: [],
};

function rvCard() {
  const el = document.createElement('div');
  el.className = 'card';
  el.id = 'rv_card';
  el.innerHTML =
    '<h3><span class="card-title-left">Room chat &amp; voice</span> <span class="chip err">no auth</span></h3>' +
    '<p class="desc">Chat runs on the room socket (<code>send_message</code>) and ignores room kicks. Voice uses ' +
    '<code>get_livekit_token.php</code>: listeners get <code>canSubscribe</code>, and anyone seated on a mic gets ' +
    '<code>canPublish</code> — including an account that is kicked from the room.</p>' +
    '<div class="row">' +
      '<div><label>user_id</label><input id="rv_uid" value="90099450"></div>' +
      '<div><label>room_id</label><input id="rv_room" placeholder="active room"></div>' +
    '</div>' +
    '<div class="inline">' +
      '<button onclick="rvConnect()">Connect chat</button>' +
      '<button class="secondary" onclick="rvDisconnect()">Disconnect</button>' +
      '<button class="secondary" onclick="rvVoiceJoin()">Join voice</button>' +
      '<button class="secondary" onclick="rvMicToggle()">Mic on/off</button>' +
      '<button class="secondary" onclick="rvVoiceLeave()">Leave voice</button>' +
      '<span id="rv_state" class="muted">idle</span>' +
    '</div>' +
    '<div class="row" style="margin-top:4px;">' +
      '<div style="flex:1 1 100%;"><label>Message</label>' +
        '<input id="rv_msg" placeholder="Say something in the room… (Enter to send)" ' +
        'onkeydown="if(event.key===\'Enter\'){event.preventDefault();rvSend();}"></div>' +
    '</div>' +
    '<div class="inline"><button onclick="rvSend()">Send message</button>' +
      '<span id="rv_voice_state" class="muted">voice: not connected</span></div>' +
    '<div id="rv_feed" class="rv-feed"><div class="chat-empty">Connect to a room to see live comments.</div></div>' +
    '<div id="rv_audio" class="rv-audio"></div>';
  return el;
}

function rvMount() {
  const view = document.getElementById('view_rooms');
  if (!view || document.getElementById('rv_card')) return;
  const cards = view.querySelector('.cards');
  if (!cards) return;
  cards.appendChild(rvCard());
  if (typeof buildSubtabs === 'function') setTimeout(() => buildSubtabs(view), 60);
}

function rvSetState(t) {
  const el = document.getElementById('rv_state');
  if (el) el.textContent = t;
}

function rvSetVoice(t) {
  const el = document.getElementById('rv_voice_state');
  if (el) el.textContent = t;
}

function rvRoomId() {
  return ((document.getElementById('rv_room') || {}).value || '').trim() ||
         (typeof RM !== 'undefined' && RM.active ? String(RM.active.id) : '');
}

function rvFeedLine(text, cls) {
  const feed = document.getElementById('rv_feed');
  if (!feed) return;
  if (feed.querySelector('.chat-empty')) feed.innerHTML = '';
  const line = document.createElement('div');
  line.className = 'rv-line ' + (cls || '');
  line.innerHTML = text;
  feed.appendChild(line);
  while (feed.children.length > 120) feed.removeChild(feed.firstChild);
  feed.scrollTop = feed.scrollHeight;
}

async function rvResolve(uid) {
  try {
    const r = await fetch('/api/proxy', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'get_user_details.php?user_id=' + encodeURIComponent(uid), method: 'GET', auth: 'none' }),
    });
    const d = await r.json();
    const u = d && d.user;
    return u ? { internal: String(u.id), name: u.name || u.username || uid } : { internal: String(uid), name: uid };
  } catch (e) {
    return { internal: String(uid), name: uid };
  }
}

async function rvConnect() {
  const uidRaw = (document.getElementById('rv_uid') || {}).value || '';
  const room = rvRoomId();
  if (!uidRaw || !room) { showToast('Enter a user id and room id'); return; }

  rvDisconnect();
  const who = await rvResolve(uidRaw);
  let host = String(window.APP_BASE || 'https://bigstarvoice.online');
  host = host.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const url = 'wss://' + host + '/ws?user_id=' + encodeURIComponent(who.internal) +
    '&username=' + encodeURIComponent(who.name) + '&name=' + encodeURIComponent(who.name) +
    '&room_id=' + encodeURIComponent(room);

  rvSetState('connecting…');
  let ws;
  try { ws = new WebSocket(url); } catch (e) { rvSetState('socket error'); return; }
  RV.ws = ws;

  ws.onopen = () => {
    rvSetState('open · room ' + room);
    ws.send(JSON.stringify({ action: 'join_room', room_id: Number(room), user_id: Number(who.internal) }));
  };
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(String(ev.data)); } catch (e) { return; }

    if (m.message_id && m.message !== undefined) {
      const name = m.user_name || m.username || ('user ' + m.user_id);
      rvFeedLine('<b>' + esc(name) + '</b> <span class="rv-text">' + esc(String(m.message)) + '</span>' +
        '<span class="rv-time">' + esc((m.created_at || '').slice(11, 16)) + '</span>');
      return;
    }
    if (m.event === 'room:joined') {
      rvFeedLine('<span class="rv-sys">joined room ' + esc(String(room)) + '</span>', 'sys');
    } else if (m.event === 'user:joined' && m.data) {
      rvFeedLine('<span class="rv-sys">' + esc(m.data.user_name || m.data.username || 'user') + ' joined</span>', 'sys');
    } else if (m.status === 'error' && m.message) {
      rvFeedLine('<span class="rv-sys rv-err">' + esc(m.message) + '</span>', 'sys');
    } else if (m.status === 'success' && /message sent/i.test(m.message || '')) {
      /* echo is handled by the broadcast above */
    }
  };
  ws.onerror = () => rvSetState('socket error');
  ws.onclose = (e) => rvSetState('closed ' + e.code);
}

function rvDisconnect() {
  if (RV.ws) { try { RV.ws.close(); } catch (e) {} RV.ws = null; }
  rvSetState('idle');
}

function rvSend() {
  if (!RV.ws || RV.ws.readyState !== 1) { rvSetState('not connected — press Connect chat'); return; }
  const box = document.getElementById('rv_msg');
  const text = (box && box.value || '').trim();
  if (!text) return;
  const room = rvRoomId();
  const uid = (document.getElementById('rv_uid') || {}).value || '';
  rvResolve(uid).then(who => {
    RV.ws.send(JSON.stringify({
      action: 'send_message', room_id: Number(room), user_id: Number(who.internal),
      message: text, message_type: 'text',
    }));
    if (box) { box.value = ''; }
  });
}

/* ---------- voice (LiveKit) ---------- */

function rvLoadLib() {
  if (RV.lib) return Promise.resolve(RV.lib);
  if (window.LivekitClient) { RV.lib = window.LivekitClient; return Promise.resolve(RV.lib); }
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/livekit-client@2/dist/livekit-client.umd.min.js';
    s.onload = () => { RV.lib = window.LivekitClient; resolve(RV.lib); };
    s.onerror = () => reject(new Error('LiveKit library failed to load'));
    document.head.appendChild(s);
  });
}

async function rvToken(uid) {
  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      path: 'get_livekit_token.php', method: 'POST', auth: 'none',
      body: new URLSearchParams({ user_id: uid, room_id: rvRoomId() }).toString(),
    }),
  });
  const d = await r.json();
  return d && d.data ? d.data : null;
}

async function rvVoiceJoin() {
  const uidRaw = (document.getElementById('rv_uid') || {}).value || '';
  const roomId = rvRoomId();
  if (!uidRaw || !roomId) { showToast('Enter a user id and room id'); return; }

  rvSetVoice('fetching token…');
  const who = await rvResolve(uidRaw);
  const tok = await rvToken(who.internal);
  if (!tok || !tok.token) { rvSetVoice('token failed'); return; }

  try {
    const part = tok.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(part));
    RV.canPublish = !!(payload.video && payload.video.canPublish);
  } catch (e) {
    RV.canPublish = false;
  }

  let lib;
  try { lib = await rvLoadLib(); } catch (e) { rvSetVoice('LiveKit library unavailable'); return; }

  await rvVoiceLeave();
  const room = new lib.Room({ adaptiveStream: true, dynacast: true });
  RV.room = room;

  room.on(lib.RoomEvent.TrackSubscribed, (track) => {
    if (track.kind === 'audio') {
      const el = track.attach();
      el.autoplay = true;
      const sink = document.getElementById('rv_audio');
      if (sink) sink.appendChild(el);
    }
  });
  room.on(lib.RoomEvent.ParticipantConnected, () => rvVoiceStats());
  room.on(lib.RoomEvent.ParticipantDisconnected, () => rvVoiceStats());
  room.on(lib.RoomEvent.Disconnected, () => rvSetVoice('voice: disconnected'));

  try {
    await room.connect(tok.url || 'wss://livekit.bigstarvoice.online', tok.token);
  } catch (e) {
    rvSetVoice('connect failed: ' + (e && e.message ? e.message : e));
    return;
  }
  rvVoiceStats();
}

function rvVoiceStats() {
  const room = RV.room;
  if (!room) return;
  const remote = room.remoteParticipants ? room.remoteParticipants.size : 0;
  rvSetVoice('voice: connected · ' + (room.name || '') + ' · ' + remote + ' remote · mic ' +
    (RV.micOn ? 'on' : 'off') + ' · publish ' + (RV.canPublish ? 'yes' : 'no (sit on a mic to speak)'));
}

async function rvMicToggle() {
  const room = RV.room;
  if (!room) { showToast('Join voice first'); return; }
  const want = !RV.micOn;
  rvSetVoice(want ? 'requesting microphone permission…' : 'muting…');
  try {
    await room.localParticipant.setMicrophoneEnabled(want);
    RV.micOn = want;
    rvVoiceStats();
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    rvSetVoice('mic ' + (want ? 'on' : 'off') + ' failed: ' + msg +
      (RV.canPublish ? '' : ' — this token is listen-only; seat the user on a mic first'));
  }
}

async function rvVoiceLeave() {
  if (RV.room) {
    try { await RV.room.disconnect(); } catch (e) {}
    RV.room = null;
    RV.micOn = false;
  }
  const sink = document.getElementById('rv_audio');
  if (sink) sink.innerHTML = '';
  rvSetVoice('voice: not connected');
}

document.addEventListener('DOMContentLoaded', () => setTimeout(rvMount, 1200));
setTimeout(rvMount, 1500);
