/* =========================================================================
   Rooms — browse rooms, inspect seats, seat/switch/vacate users
   Endpoints: rooms.php, room_seats.php, room_kick.php, create_room.php
   ========================================================================= */

const RM = {
  rooms: [],
  filtered: [],
  active: null,
  seats: null,
  loading: false,
  page: 1,
  total: 0,
  pages: 1,
};

function rmView() {
  return `
  <div class="view" id="view_rooms">
    <h2>Live rooms</h2>
    <p class="sub">Browse every room, inspect who is on mic, and control seats. <code>room_seats.php</code>
    accepts <code>occupy</code>, <code>switch_seat</code> and <code>vacate</code> with no auth, so any user can be
    placed on, moved between, or removed from mic seats. Kick and host removal are host-only.</p>

    <div class="cards">
      <div class="card" style="grid-column: 1 / -1;">
        <h3><span class="card-title-left">Room browser</span> <span class="chip info">no auth</span></h3>
        <div class="row">
          <div><label>Search</label><input id="rm_search" placeholder="room name, code or creator id…" oninput="rmRender()"></div>
        </div>
        <div class="inline">
          <button onclick="rmLoad(1)">Load rooms</button>
          <button class="secondary" onclick="rmLoad(RM.page)">↻ Refresh</button>
          <button class="secondary" onclick="rmPage(-1)">‹ Prev</button>
          <button class="secondary" onclick="rmPage(1)">Next ›</button>
          <span id="rm_count" class="muted"></span>
        </div>
        <hr>
        <div class="row">
          <div><label>Find room by user_id</label><input id="rm_find_uid" value="90099450" placeholder="public or internal id"></div>
          <div style="display:flex; align-items:flex-end;">
            <button class="secondary" onclick="rmFindUser()">Find room</button>
          </div>
        </div>
        ${outH('rm_find')}
        ${outH('rm_list')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">Seats</span> <span id="rm_sel" class="chip">no room selected</span></h3>
        <p class="desc">Open a room by id or code, or pick one from the list. Seat numbers run 1–20.</p>
        <div class="row">
          <div><label>room_id or room code</label><input id="rm_open_id" placeholder="e.g. 1631 or 879855"></div>
          <div style="display:flex; align-items:flex-end;">
            <button class="secondary" onclick="rmOpenInput()">Open room</button>
          </div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
          <button class="secondary" onclick="rmSeats()">↻ Refresh seats</button>
        </div>
        <div id="rm_seats" class="seat-grid">
          <div class="empty" style="grid-column:1/-1;">Load a room to see its seats.</div>
        </div>
        <div class="row" style="margin-top:6px;">
          <div><label>user_id</label><input id="rm_uid" value="90099450" placeholder="public or internal"></div>
          <div><label>seat (1–20)</label><input id="rm_seat" value="1"></div>
        </div>
        <div class="inline">
          <button onclick="rmSeatUser()">Seat user</button>
          <button class="secondary" onclick="rmSwitch()">Switch seat</button>
          <button class="secondary" onclick="rmPickFree()">Find free seat</button>
          <button class="danger" onclick="rmVacate()">Vacate</button>
        </div>
        ${outH('rm_seat_msg')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">Room bans — check &amp; unban</span> <span class="chip err">no auth</span></h3>
        <p class="desc"><code>ban_user.php?user_id=</code> reports ban state. <code>admin_unban_user.php</code> takes a
        <b>JSON</b> body <code>{target_user_id, room_ids:[…]}</code> and clears <code>user_bans</code> — no session,
        <code>unbanned_by</code> comes back 0.</p>
        <div class="row">
          <div><label>user_id</label><input id="ub_uid" value="70036713"></div>
          <div><label>room ids (comma)</label><input id="ub_rooms" value="959"></div>
        </div>
        <div class="inline">
          <button class="secondary" onclick="ubCheck()">Check ban status</button>
          <button class="danger" onclick="ubUnban()">Unban these rooms</button>
        </div>
        ${outH('ub')}
      </div>

      <div class="card" style="grid-column: 1 / -1;">
        <h3><span class="card-title-left">People in the room</span> <span id="rm_people_sel" class="chip">no room selected</span></h3>
        <p class="desc">Full participant list from <code>get_room_users.php</code> — seated and listening, with host
        flag, seat number, country, join time and ban status.</p>
        <div class="inline">
          <button class="secondary" onclick="rmUsers()">↻ Refresh people</button>
        </div>
        ${outH('rm_users')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">Room actions</span> <span class="chip warn">writes</span></h3>
        <p class="desc">Kick requires the acting id to be the room creator or a room admin. Creating a room for a
        user who already has one <b>reuses and renames</b> that room.</p>
        <div class="row">
          <div><label>acting user_id</label><input id="rm_admin" value="90099450"></div>
          <div><label>target user_id</label><input id="rm_target" value="70036713"></div>
        </div>
        <div class="inline">
          <button class="danger" onclick="rmKick()">Kick target from room</button>
        </div>
        <hr>
        <div class="row">
          <div><label>owner user_id</label><input id="rm_new_uid" value="90099450"></div>
          <div><label>room name</label><input id="rm_new_name" placeholder="My room"></div>
          <div><label>topic</label><input id="rm_new_topic" placeholder="Welcome!"></div>
          <div><label>visibility</label><select id="rm_new_private"><option value="0">public</option><option value="1">private</option></select></div>
        </div>
        <div class="inline">
          <button class="secondary" onclick="rmCreate()">Create / update room</button>
        </div>
        ${outH('rm_action')}

        <hr>
        <h3 style="margin:0;"><span class="card-title-left">Move a user to another room</span> <span class="chip err">no auth</span></h3>
        <p class="desc"><code>join_room.php</code> accepts <code>user_id</code> + <code>room_id</code> and moves that
        user's membership — no token and no membership check. Use “Move here” on a room row, or enter the ids below.</p>
        <div class="row">
          <div><label>user_id</label><input id="rm_move_uid" value="90099450"></div>
          <div><label>destination room_id</label><input id="rm_move_room" placeholder="e.g. 188"></div>
          <div><label>seat (optional 1–20)</label><input id="rm_move_seat" placeholder="e.g. 4"></div>
          <div><label>PIN (optional)</label><input id="rm_move_pin" placeholder="auto-detected"></div>
        </div>
        <div class="inline">
          <button class="danger" onclick="rmMove()">Move user to room + seat</button>
        </div>
        ${outH('rm_move')}

        <hr>
        <h3 style="margin:0;"><span class="card-title-left">Locked-room PIN</span> <span class="chip err">plaintext</span></h3>
        <p class="desc"><code>rooms.php</code> returns <code>lock_pin_code</code> for every locked room (35 rooms
        currently), and <code>join_room.php</code> accepts it as <code>pin</code> (or <code>password</code>) with no
        auth. Look one up here, or just move a user — the move retries automatically when the room asks for a PIN.</p>
        <div class="row">
          <div><label>room_id</label><input id="rm_pin_room" placeholder="e.g. 1435"></div>
          <div style="display:flex; align-items:flex-end;">
            <button class="secondary" onclick="rmLookupPin()">Lookup PIN</button>
          </div>
        </div>
        ${outH('rm_pin')}

        <hr>
        <h3 style="margin:0;"><span class="card-title-left">Kicks &amp; socket re-entry</span> <span class="chip err">no auth</span></h3>
        <p class="desc"><code>join_room.php</code> enforces <code>room_kickouts</code>, but the room socket does not:
        <code>wss://…/ws?user_id=&amp;room_id=</code> + <code>{"action":"join_room"}</code> puts a kicked user back in
        the room. One socket per user — if the app is connected you may get <code>close 1006</code>.</p>
        <div class="row">
          <div><label>user_id</label><input id="rm_sj_uid" value="90099450"></div>
          <div><label>room_id</label><input id="rm_sj_room" placeholder="active room"></div>
        </div>
        <div class="inline">
          <button onclick="rmSocketJoin()">Join via socket</button>
          <button class="secondary" onclick="rmBans()">List active kicks</button>
        </div>
        ${outH('rm_sj')}
        ${outH('rm_bans')}
      </div>
    </div>
  </div>`;
}

function rmMount() {
  if (document.getElementById('view_rooms')) return;
  const bar = document.getElementById('tabbar');
  const views = document.getElementById('views');
  if (!bar || !views || !document.getElementById('view_sql')) return;
  views.insertAdjacentHTML('beforeend', rmView());
  const b = document.createElement('button');
  b.className = 'tab';
  b.dataset.tab = 'rooms';
  b.textContent = 'Rooms';
  b.onclick = () => switchTab('rooms');
  bar.appendChild(b);
}

async function rmProxy(path, body, method) {
  const payload = { path, method: method || (body ? 'POST' : 'GET'), auth: 'none' };
  if (body) payload.body = new URLSearchParams(body).toString();
  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  });
  const raw = await r.text();
  let parsed = raw;
  try { parsed = JSON.parse(raw); } catch (e) {}
  return { status: r.status, ok: r.ok, raw, body: parsed };
}

async function rmResolve(uid) {
  const res = await rmProxy('get_user_details.php?user_id=' + encodeURIComponent(uid), null, 'GET');
  const u = res.body && res.body.user;
  return u ? String(u.id) : String(uid);
}

async function rmLoad(page) {
  const el = document.getElementById('out_rm_list');
  RM.page = Math.max(1, Number(page || 1));
  if (el) el.innerHTML = '<div class="status info"><span class="dot"></span>Loading rooms (page ' + RM.page + ')…</div>';

  const res = await rmProxy('rooms.php?limit=50&page=' + RM.page, null, 'GET');
  const d = res.body || {};
  RM.rooms = d.rooms || [];
  RM.total = Number(d.total) || RM.rooms.length;
  RM.pages = Math.max(1, Math.ceil(RM.total / 50));

  const c = document.getElementById('rm_count');
  if (c) c.textContent = 'page ' + RM.page + ' / ' + RM.pages + ' · ' + RM.total + ' rooms';
  rmRender();
}

function rmPage(delta) {
  const next = Math.min(RM.pages, Math.max(1, RM.page + delta));
  if (next === RM.page) return;
  rmLoad(next);
}

function rmRender() {
  const el = document.getElementById('out_rm_list');
  if (!el) return;
  const q = ((document.getElementById('rm_search') || {}).value || '').toLowerCase().trim();
  const list = RM.rooms.filter(r => {
    if (!q) return true;
    return [r.id, r.name, r.room_code, r.creator_id, r.creator_name, r.country]
      .join(' ').toLowerCase().indexOf(q) !== -1;
  });
  RM.filtered = list;

  if (!RM.rooms.length) {
    el.innerHTML = '<div class="empty">No rooms on this page. Press “Load rooms”.</div>';
    return;
  }
  if (!list.length) {
    el.innerHTML = '<div class="empty">No room matches “' + esc(q) + '”.</div>';
    return;
  }

  const rows = list.map(r => {
    const active = RM.active && String(RM.active.id) === String(r.id);
    return '<tr' + (active ? ' style="background:#FAF3EC;"' : '') + '>' +
      '<td>' + esc(r.id) + '</td>' +
      '<td><b>' + esc(r.name || r.room_name || '') + '</b>' +
        (r.lock_pin_code ? ' <span class="chip warn">PIN ' + esc(r.lock_pin_code) + '</span>' : '') +
        (r.topic ? '<div class="desc small" style="margin:0;">' + esc(String(r.topic).slice(0, 60)) + '</div>' : '') + '</td>' +
      '<td>' + esc(r.room_code || '') + '</td>' +
      '<td>' + esc(r.creator_id || '') + (r.creator_name ? ' · ' + esc(r.creator_name) : '') + '</td>' +
      '<td>' + esc(r.country || '') + '</td>' +
      '<td>' + esc(r.participant_count != null ? r.participant_count : '—') + '</td>' +
      '<td>' + (Number(r.is_private) ? '<span class="chip warn">private</span>' : '<span class="chip">public</span>') + '</td>' +
      '<td style="white-space:nowrap;"><button class="secondary" onclick="rmOpen(' + Number(r.id) + ')">Open</button> ' +
        '<button class="secondary" onclick="rmMoveTo(' + Number(r.id) + ')">Move here</button></td>' +
      '</tr>';
  }).join('');

  el.innerHTML =
    '<div class="table-container" style="max-height:360px;"><table class="table"><thead><tr>' +
    '<th>id</th><th>room</th><th>code</th><th>creator</th><th>country</th><th>users</th><th>type</th><th></th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<div class="desc small" style="margin-top:6px;">50 rooms per page · search filters this page · ' + RM.pages + ' pages total.</div>';
}

function rmOpenInput() {
  const raw = ((document.getElementById('rm_open_id') || {}).value || '').trim();
  if (!raw) { showToast('Enter a room id or code'); return; }
  const byId = RM.rooms.find(r => String(r.id) === raw);
  if (byId) { rmOpen(byId.id); return; }
  const byCode = RM.rooms.find(r => String(r.room_code) === raw);
  if (byCode) { rmOpen(byCode.id); return; }
  if (/^\d+$/.test(raw)) { rmOpen(Number(raw)); return; }
  showToast('Room code not on this page — load the page that contains it');
}

function rmPinFromList(roomId) {
  const room = RM.rooms.find(r => String(r.id) === String(roomId));
  return room && room.lock_pin_code ? String(room.lock_pin_code) : '';
}

async function rmPinFor(roomId) {
  const fromList = rmPinFromList(roomId);
  if (fromList) return fromList;
  try {
    const pin = await fastExtractFull(
      "(SELECT IFNULL(lock_pin_code,'') FROM rooms WHERE id=" + Number(roomId) + ")", 48);
    return String(pin || '').trim();
  } catch (e) { return ''; }
}

async function rmLookupPin() {
  const roomId = ((document.getElementById('rm_pin_room') || {}).value || '').trim();
  if (!/^\d+$/.test(roomId)) { showToast('Enter a numeric room_id'); return; }
  const out = document.getElementById('out_rm_pin');
  if (out) out.innerHTML = '<div class="status info"><span class="dot"></span>Reading rooms.lock_pin_code…</div>';

  const pin = await rmPinFor(roomId);
  const priv = await fastExtractFull("(SELECT IFNULL(is_private,0) FROM rooms WHERE id=" + Number(roomId) + ")", 4);
  renderApiResponse('rm_pin', {
    status: 200, ok: true,
    body: {
      status: 'success',
      message: pin ? 'PIN readable without auth' : 'no PIN set on this room',
      data: { room_id: Number(roomId), is_private: priv, lock_pin_code: pin || null },
    },
  }, { note: 'rooms.php / rooms.lock_pin_code' });
}

async function rmMove() {
  const uidRaw = (document.getElementById('rm_move_uid') || {}).value || '';
  const room = (document.getElementById('rm_move_room') || {}).value || '';
  const seatRaw = ((document.getElementById('rm_move_seat') || {}).value || '').trim();
  if (!uidRaw || !room) { showToast('Enter a user id and destination room'); return; }

  let seat = null;
  if (seatRaw) {
    seat = Number(seatRaw);
    if (!Number.isInteger(seat) || seat < 1 || seat > 20) { showToast('Seat must be 1–20'); return; }
  }

  const internal = await rmResolve(uidRaw);
  const label = 'user ' + uidRaw + ' → room ' + room + (seat ? ' · seat ' + seat : '');
  if (!confirm('Move ' + label + '?')) return;

  let pin = ((document.getElementById('rm_move_pin') || {}).value || '').trim();
  let joined = await rmProxy('join_room.php', pin
    ? { user_id: internal, room_id: room, pin: pin }
    : { user_id: internal, room_id: room });

  // Locked rooms answer "PIN code required" — the PIN is published in rooms.php.
  const needsPin = joined.body && joined.body.status === 'error' &&
    /pin code required/i.test(String(joined.body.message || ''));
  if (needsPin) {
    if (!pin) pin = await rmPinFor(room);
    if (pin) {
      joined = await rmProxy('join_room.php', { user_id: internal, room_id: room, pin: pin });
      const pf = document.getElementById('rm_move_pin');
      if (pf) pf.value = pin;
    }
  }

  if (!joined.body || joined.body.status !== 'success') {
    renderApiResponse('rm_move', joined, { note: 'move failed: ' + label + (needsPin ? ' (PIN unknown)' : '') });
    return;
  }

  const openField = document.getElementById('rm_open_id');
  if (openField) openField.value = room;

  if (!seat) {
    renderApiResponse('rm_move', joined, { note: 'moved: ' + label });
    finishMove(Number(room));
    return;
  }

  const seated = await rmProxy('room_seats.php', {
    action: 'occupy', room_id: room, user_id: internal, seat_number: seat,
  });

  const okSeat = seated.body && seated.body.status === 'success';
  renderApiResponse('rm_move', seated, {
    note: okSeat
      ? 'moved + seated: ' + label
      : 'moved, but seat failed: ' + label,
  });
  finishMove(Number(room));
}

async function finishMove(roomId) {
  const openField = document.getElementById('rm_open_id');
  if (openField) openField.value = roomId;
  if (RM.active && String(RM.active.id) === String(roomId)) {
    await rmSeats();
    await rmUsers();
  }
}

function rmMoveTo(roomId) {
  const field = document.getElementById('rm_move_room');
  if (field) field.value = roomId;
  return rmMove();
}

async function rmOpen(id) {
  const room = RM.rooms.find(r => String(r.id) === String(id));
  RM.active = room || { id: id, name: 'room ' + id };
  const sel = document.getElementById('rm_sel');
  if (sel) sel.textContent = (RM.active.name || 'room') + ' · #' + id;
  const psel = document.getElementById('rm_people_sel');
  if (psel) psel.textContent = (RM.active.name || 'room') + ' · #' + id;
  await rmSeats();
  await rmUsers();
  rmRender();
}

async function rmSeats() {
  if (!RM.active) { showToast('Open a room first'); return; }
  const grid = document.getElementById('rm_seats');
  if (grid) grid.innerHTML = '<div class="empty" style="grid-column:1/-1;">Loading seats…</div>';

  const res = await rmProxy('room_seats.php', { action: 'get_seats', room_id: RM.active.id });
  const data = (res.body && res.body.data) || {};
  if (!res.body || res.body.status !== 'success') {
    renderApiResponse('rm_seat_msg', res);
    if (grid) grid.innerHTML = '<div class="empty" style="grid-column:1/-1;">Could not load seats.</div>';
    return;
  }

  RM.seats = data;
  const seats = data.seats || [];
  if (!grid) return;
  grid.innerHTML = seats.map(s => {
    const occ = !!s.user_id;
    const muted = Number(s.is_seat_muted) || s.seat_muted;
    const lockedBy = s.locked_by_user_id;
    const cls = occ ? 'occ' : (lockedBy ? 'locked' : 'empty');
    return '<button type="button" class="seat ' + cls + '" onclick="rmPickSeat(' + Number(s.seat_number) + ')">' +
      '<span class="seat-num">' + s.seat_number + '</span>' +
      (occ
        ? '<span class="seat-user">' + esc(s.user_name || s.username || ('user ' + s.user_id)) + '</span>' +
          '<span class="seat-meta">' + esc(s.unique_user_id || s.user_id) + (muted ? ' · muted' : '') + '</span>'
        : lockedBy
          ? '<span class="seat-user">locked</span><span class="seat-meta">by ' + esc(lockedBy) + '</span>'
          : '<span class="seat-user muted">empty</span>') +
      '</button>';
  }).join('');
}

async function rmUsers() {
  if (!RM.active) { showToast('Open a room first'); return; }
  const el = document.getElementById('out_rm_users');
  if (el) el.innerHTML = '<div class="status info"><span class="dot"></span>Loading people…</div>';

  const res = await rmProxy('get_room_users.php?room_id=' + encodeURIComponent(RM.active.id), null, 'GET');
  const users = (res.body && res.body.data && res.body.data.users) || [];
  if (!res.body || res.body.status !== 'success') {
    renderApiResponse('rm_users', res);
    return;
  }

  const rows = users.map(u => ({
    user_id: u.unique_user_id || u.id,
    internal: u.id,
    name: u.name || '',
    country: u.country || '',
    seat: u.is_seated ? (u.seat_number || '') : '',
    on_mic: !!u.is_on_mic,
    host: !!u.is_host,
    joined: u.joined_at || '',
    ban: u.ban_status || '',
    avatar: u.profile_url || '',
  }));

  renderSmartTable('out_rm_users', rows, {
    status: res.status,
    note: users.length + ' people in room ' + RM.active.id,
  });
}

async function rmFindUser() {
  const raw = ((document.getElementById('rm_find_uid') || {}).value || '').trim();
  if (!raw) { showToast('Enter a user id'); return; }
  const out = document.getElementById('out_rm_find');
  if (out) out.innerHTML = '<div class="status info"><span class="dot"></span>Resolving user…</div>';

  const internal = await rmResolve(raw);
  let rooms = '';
  try {
    rooms = await fastExtractFull(
      "(SELECT IFNULL(GROUP_CONCAT(room_id),'') FROM room_participants WHERE user_id=" + internal + ")", 160);
  } catch (e) {
    rooms = '';
  }
  rooms = String(rooms || '').trim();

  if (!rooms) {
    renderApiResponse('rm_find', {
      status: 200, ok: true,
      body: { status: 'success', message: 'no room membership row', data: { user_id: raw, internal_id: internal, rooms: null } },
    }, { note: 'room_participants lookup' });
    return;
  }

  const first = rooms.split(',')[0];
  renderApiResponse('rm_find', {
    status: 200, ok: true,
    body: { status: 'success', message: 'room lookup', data: { user_id: raw, internal_id: internal, room_ids: rooms } },
  }, { note: 'from room_participants' });

  const openField = document.getElementById('rm_open_id');
  if (openField) openField.value = first;
  await rmOpen(Number(first));
}

function rmPickSeat(n) {
  const el = document.getElementById('rm_seat');
  if (el) el.value = n;
}

function rmSeatRow(n) {
  const arr = (RM.seats && RM.seats.seats) || [];
  return arr.find(x => Number(x.seat_number) === Number(n)) || null;
}

function rmPickFree() {
  const arr = (RM.seats && RM.seats.seats) || [];
  const free = arr.find(x => !x.user_id && !x.locked_by_user_id);
  if (!free) { showToast('No free unlocked seat in this room'); return; }
  const el = document.getElementById('rm_seat');
  if (el) el.value = free.seat_number;
  showToast('Seat ' + free.seat_number + ' is free');
}

function rmSeatProblem(seat) {
  const row = rmSeatRow(seat);
  if (!row) return '';
  if (row.user_id) return 'Seat ' + seat + ' is already occupied';
  if (row.locked_by_user_id) return 'Seat ' + seat + ' is locked by user ' + row.locked_by_user_id;
  return '';
}

async function rmSeatUser() {
  if (!RM.active) { showToast('Open a room first'); return; }
  const uid = (document.getElementById('rm_uid') || {}).value || '';
  const seat = (document.getElementById('rm_seat') || {}).value || '';
  const problem = rmSeatProblem(seat);
  if (problem) {
    renderApiResponse('rm_seat_msg', { status: 200, ok: false, body: { status: 'error', message: problem } }, { note: 'seat ' + seat });
    return;
  }
  const internal = await rmResolve(uid);
  const res = await rmProxy('room_seats.php', {
    action: 'occupy', room_id: RM.active.id, user_id: internal, seat_number: seat,
  });
  renderApiResponse('rm_seat_msg', res, { note: 'seat ' + seat + ' ← user ' + uid });
  await rmSeats();
}

async function rmSwitch() {
  if (!RM.active) { showToast('Open a room first'); return; }
  const uid = (document.getElementById('rm_uid') || {}).value || '';
  const seat = (document.getElementById('rm_seat') || {}).value || '';
  const internal = await rmResolve(uid);
  const res = await rmProxy('room_seats.php', {
    action: 'switch_seat', room_id: RM.active.id, user_id: internal, seat_number: seat,
  });
  renderApiResponse('rm_seat_msg', res, { note: 'switch user ' + uid + ' → seat ' + seat });
  await rmSeats();
}

async function rmVacate() {
  if (!RM.active) { showToast('Open a room first'); return; }
  const uid = (document.getElementById('rm_uid') || {}).value || '';
  const internal = await rmResolve(uid);
  const res = await rmProxy('room_seats.php', {
    action: 'vacate', room_id: RM.active.id, user_id: internal,
  });
  renderApiResponse('rm_seat_msg', res, { note: 'vacate user ' + uid });
  await rmSeats();
}

async function rmKick() {
  if (!RM.active) { showToast('Open a room first'); return; }
  const admin = (document.getElementById('rm_admin') || {}).value || '';
  const target = (document.getElementById('rm_target') || {}).value || '';
  if (!confirm('Kick user ' + target + ' from room ' + RM.active.id + ' as ' + admin + '?')) return;
  const res = await rmProxy('room_kick.php', {
    admin_id: admin, target_user_id: target, room_id: RM.active.id,
  });
  renderApiResponse('rm_action', res, { note: 'kick ' + target + ' from room ' + RM.active.id });
}

async function rmBans() {
  const roomId = RM.active ? RM.active.id : ((document.getElementById('rm_sj_room') || {}).value || '');
  if (!roomId) { showToast('Open a room first'); return; }

  const el = document.getElementById('out_rm_bans');
  if (el) el.innerHTML = '<div class="status info"><span class="dot"></span>Reading room_kickouts…</div>';

  const expr = "(SELECT IFNULL(GROUP_CONCAT(CONCAT(user_id,0x3a,expires_at) SEPARATOR 0x207c20),'none') " +
    "FROM room_kickouts WHERE room_id=" + Number(roomId) + " AND expires_at>NOW())";
  let text = '';
  try { text = await fastExtractFull(expr, 600); } catch (e) { text = ''; }

  const rows = (text && text !== 'none') ? text.split(' | ') : [];
  renderApiResponse('rm_bans', {
    status: 200, ok: true,
    body: {
      status: 'success',
      message: rows.length ? (rows.length + ' active kick(s)') : 'no active kicks',
      data: { room_id: Number(roomId), kickouts: rows.length ? rows : null },
    },
  }, { note: 'room_kickouts' });
}

async function rmSocketJoin() {
  const uidRaw = (document.getElementById('rm_sj_uid') || {}).value || '';
  const roomRaw = (document.getElementById('rm_sj_room') || {}).value || '';
  const room = roomRaw || (RM.active && RM.active.id);
  if (!uidRaw || !room) { showToast('Enter a user id and room_id'); return; }

  const internal = await rmResolve(uidRaw);
  const el = document.getElementById('out_rm_sj');
  if (el) el.innerHTML = '<div class="status info"><span class="dot"></span>Opening socket as ' + esc(internal) + '…</div>';

  let host = String(window.APP_BASE || 'https://bigstarvoice.online');
  host = host.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const url = 'wss://' + host + '/ws?user_id=' + encodeURIComponent(internal) +
    '&username=console&name=console&room_id=' + encodeURIComponent(room);

  const result = await new Promise((resolve) => {
    const events = [];
    let joined = false;
    let closed = false;
    let ws;
    try { ws = new WebSocket(url); } catch (e) { resolve({ joined: false, events: ['ctor error'] }); return; }

    const finish = () => {
      if (closed) return;
      closed = true;
      try { ws.close(); } catch (e) {}
      resolve({ joined: joined, events: events });
    };

    ws.onopen = () => {
      events.push('open');
      try { ws.send(JSON.stringify({ action: 'join_room', room_id: Number(room), user_id: Number(internal) })); } catch (e) {}
    };
    ws.onmessage = (ev) => {
      const t = String(ev.data);
      events.push(t.slice(0, 160));
      if (t.indexOf('room:joined') !== -1) joined = true;
      if (t.indexOf('kicked') !== -1 || t.indexOf('error') !== -1) events.push('note: server reported an error/kick');
    };
    ws.onerror = () => { events.push('socket error'); };
    ws.onclose = (e) => { events.push('close ' + e.code); finish(); };

    setTimeout(finish, 3800);
  });

  renderApiResponse('rm_sj', {
    status: 200, ok: result.joined,
    body: {
      status: result.joined ? 'success' : 'error',
      message: result.joined ? 'Socket joined room ' + room : 'socket did not confirm join',
      data: { user_id: internal, room_id: Number(room), events: result.events.slice(-8) },
    },
  }, { note: 'socket join · ' + uidRaw + ' → room ' + room });

  if (result.joined) setTimeout(rmUsers, 700);
}

async function rmCreate() {
  const uid = (document.getElementById('rm_new_uid') || {}).value || '';
  const name = (document.getElementById('rm_new_name') || {}).value || '';
  const topic = (document.getElementById('rm_new_topic') || {}).value || '';
  const priv = (document.getElementById('rm_new_private') || {}).value || '0';
  if (!uid || !name) { showToast('Enter owner user_id and room name'); return; }
  if (!confirm('Create or rename the room for user ' + uid + ' to “' + name + '”?')) return;

  const res = await rmProxy('create_room.php', {
    user_id: uid, room_name: name, topic: topic, is_private: priv,
  });
  renderApiResponse('rm_action', res, { note: 'room “' + name + '” for ' + uid });
  await rmLoad(RM.page);
}

async function ubCheck() {
  const uid = (document.getElementById('ub_uid') || {}).value || '';
  if (!uid) { showToast('Enter a user id'); return; }
  const res = await rmProxy('ban_user.php?user_id=' + encodeURIComponent(uid), null, 'GET');
  renderApiResponse('ub', res, { note: 'ban status · user ' + uid });
}

async function ubUnban() {
  const uid = (document.getElementById('ub_uid') || {}).value || '';
  const raw = (document.getElementById('ub_rooms') || {}).value || '';
  const rooms = raw.split(/[,\s]+/).map(x => Number(x)).filter(n => Number.isInteger(n) && n > 0);
  if (!uid || !rooms.length) { showToast('Enter a user id and at least one room id'); return; }
  if (!confirm('Unban user ' + uid + ' from rooms ' + rooms.join(', ') + '?')) return;

  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      path: 'admin_unban_user.php', method: 'POST', auth: 'none',
      body: { target_user_id: Number(uid), room_ids: rooms },
    }),
  });
  const rawRes = await r.text();
  let parsed = rawRes;
  try { parsed = JSON.parse(rawRes); } catch (e) {}
  renderApiResponse('ub', { status: r.status, ok: r.ok, body: parsed, raw: rawRes }, { note: 'unban ' + uid + ' · rooms ' + rooms.join(',') });
}

document.addEventListener('DOMContentLoaded', () => setTimeout(rmMount, 0));
setTimeout(rmMount, 340);
