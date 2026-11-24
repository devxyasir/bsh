/* ============================================================
   Room Gifts (WebSocket) — wss://bigstarvoice.online/ws/gifts
   Identity is only the query string (?user_id=&username=&name=&room_id=).
   The send_gift frame takes sender_id from the client, so any socket can
   send a gift "from" any user to any live room. Verified live.
   ============================================================ */

let GW2 = { ws: null, log: [], room: 1631 };

function gwsView() {
  return `
  <div class="view" id="view_giftws">
    <h2>Room Gifts over WebSocket</h2>
    <p class="sub"><code>wss://bigstarvoice.online/ws/gifts?user_id=…&amp;username=…&amp;name=…&amp;room_id=…</code> —
    no token, no auth. The <code>send_gift</code> frame carries <code>sender_id</code> from the client, so a socket can send
    a gift <b>as any user</b> into any live room.</p>

    <div class="cards">
      <div class="card">
        <h3><span class="card-title-left">Room gift — connect &amp; send</span> <span class="chip err">no auth</span></h3>
        <div class="row">
          <div><label>user_id</label><input id="gw2_uid" value="90099450"></div>
          <div><label>username</label><input id="gw2_uname" value="m222"></div>
          <div><label>name</label><input id="gw2_name" value="m222"></div>
          <div><label>room_id</label><input id="gw2_room" value="1631"></div>
        </div>
        <p class="desc" style="margin:6px 0 0;"><b>One socket per user:</b> if the app (or another tab) is already connected
        for this user_id, the server kicks one of them and you see <code>close 1006</code>. Close the app/tab first, or connect
        with a different user_id. Also use the <b>same user_id as the sender</b> and keep it a member of the room.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button onclick="gwsConnect()">Connect + join room</button>
          <button class="secondary" onclick="gwsClose()">Disconnect</button>
          <label style="display:inline-flex;gap:6px;align-items:center;margin:0;font-size:12px;">
            <input type="checkbox" id="gw2_hb" checked style="width:auto;margin:0;"> heartbeat</label>
        </div>
        ${outH('gw2_conn')}

        <hr>
        <h3><span class="card-title-left">Send gift (sender spoof)</span> <span class="chip warn">spends gold</span></h3>
        <p class="desc">Goes out to everyone in the room as a gift announcement. The server debits the
        <code>sender_id</code> you supply — it is not tied to the socket identity.
        <b>If the socket is closed, Send connects first and then sends.</b></p>
        <label>Gift</label>
        <div class="combo" data-combo="gifts">
          <input id="gw2_gift_search" class="combo-input" placeholder="Search gifts by name or id…" autocomplete="off" role="combobox" aria-expanded="false">
          <input type="hidden" id="gw2_gift" value="">
          <div class="combo-list" role="listbox" hidden></div>
          <div class="combo-picked" data-picked>No gift selected</div>
        </div>
        <div class="row">
          <div><label>sender_id</label><input id="gw2_sender" value="90099450"></div>
          <div><label>receiver_id</label><input id="gw2_recv" value="70036713"></div>
          <div><label>quantity</label><input id="gw2_qty" value="1"></div>
          <div><label>seat</label><input id="gw2_seat" value="1"></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="danger" onclick="gwsSend()">Connect &amp; send gift</button>
          <button class="secondary" onclick="gwsClear()">Clear log</button>
        </div>
        ${outH('gw2_log')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">User levels</span> <span class="chip info">no auth</span></h3>
        <p class="desc"><code>level.php?action=get_user_levels&amp;user_id=…</code> — sending/receiving level and EXP for any user.
        Note: the action is <b>plural</b> (<code>get_user_levels</code>); <code>get_user_level</code> returns “Invalid action”.</p>
        <div class="row">
          <div><label>user_id</label><input id="gw2_lvl_uid" value="90099450"></div>
        </div>
        <button onclick="gwsLevels()">Fetch levels</button>
        ${outH('gw2_lvl')}
      </div>
    </div>
  </div>`;
}

function gwsMount() {
  if (document.getElementById('view_giftws')) return;
  const bar = document.getElementById('tabbar');
  const views = document.getElementById('views');
  if (!bar || !views || !document.getElementById('view_sql')) return;
  views.insertAdjacentHTML('beforeend', gwsView());
  const b = document.createElement('button');
  b.className = 'tab';
  b.dataset.tab = 'giftws';
  b.textContent = '🎁 Room Gifts (WS)';
  b.onclick = () => switchTab('giftws');
  bar.appendChild(b);
}

function gwsOut(html) {
  const el = document.getElementById('out_gw2_log');
  if (el) el.innerHTML = html;
}

function gwsRenderConn(state) {
  const el = document.getElementById('out_gw2_conn');
  if (el) el.innerHTML = '<div class="status ' + (state === 'open' ? 'ok' : state === 'closed' ? 'err' : 'info') +
    '"><span class="dot"></span>socket: ' + esc(state) + '</div>';
}

function gwsLog(line) {
  GW2.log.push(line);
  if (GW2.log.length > 60) GW2.log.shift();
  gwsOut('<pre>' + esc(GW2.log.join('\n')) + '</pre>');
}

function gwsConnect() {
  gwsClose();
  const uid = get('gw2_uid'), uname = get('gw2_uname'), name = get('gw2_name'), room = get('gw2_room');
  GW2.room = Number(room) || 1631;
  let host = String(window.APP_BASE || 'https://bigstarvoice.online');
  host = host.split('https://').join('').split('http://').join('');
  while (host.endsWith('/')) host = host.slice(0, -1);
  const url = 'wss://' + host + '/ws/gifts?user_id=' + encodeURIComponent(uid) +
    '&username=' + encodeURIComponent(uname) + '&name=' + encodeURIComponent(name) +
    '&room_id=' + encodeURIComponent(room);
  gwsLog('connecting ' + url);
  try { GW2.ws = new WebSocket(url); } catch (e) { gwsLog('ERR ' + e); return; }
  const senderEl = document.getElementById('gw2_sender'); if (senderEl) senderEl.value = uid;
  gwsRenderConn('connecting');
  GW2.ws.onopen = () => {
    gwsRenderConn('open');
    gwsLog('open — sending join_room ' + GW2.room);
    GW2.ws.send(JSON.stringify({ action: 'join_room', room_id: GW2.room, user_id: Number(uid) }));
  };
  GW2.ws.onmessage = (ev) => gwsLog('<< ' + String(ev.data).slice(0, 400));
  if (document.getElementById('gw2_hb') && document.getElementById('gw2_hb').checked) {
    GW2.hb = setInterval(() => {
      try { if (GW2.ws && GW2.ws.readyState === 1) { GW2.ws.send(JSON.stringify({ action: 'ping' })); } } catch (e) {}
    }, 20000);
  }
  GW2.ws.onerror = () => { gwsRenderConn('error'); gwsLog('socket error'); };
  GW2.ws.onclose = (e) => {
    if (GW2.hb) { clearInterval(GW2.hb); GW2.hb = null; }
    gwsRenderConn('closed');
    let hint = '';
    if (e.code === 1006) hint = ' — abnormal close. Most common cause: another socket is already connected for this user_id (the app, or another tab). The server allows one session per user and kicks the other one. Second cause: the sender is not a participant of that room.';
    gwsLog('close ' + e.code + (e.reason ? ' ' + e.reason : '') + hint);
  };
}

function gwsClose() {
  if (GW2.hb) { clearInterval(GW2.hb); GW2.hb = null; }
  if (GW2.ws) { try { GW2.ws.close(); } catch (e) {} GW2.ws = null; }
  gwsRenderConn('closed');
}

async function gwsWaitOpen(ms) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (GW2.ws && GW2.ws.readyState === 1) return true;
    await new Promise(r => setTimeout(r, 120));
  }
  return false;
}

async function gwsSend() {
  if (!get('gw2_gift')) { gwsLog('select a gift from the list first'); return; }
  if (!GW2.ws || GW2.ws.readyState !== 1) {
    gwsLog('not connected — connecting as ' + get('gw2_uid') + ' into room ' + get('gw2_room') + '…');
    gwsConnect();
    const ok = await gwsWaitOpen(6000);
    if (!ok) { gwsLog('connect failed — check user_id/room and the one-socket-per-user rule'); return; }
    gwsLog('socket open — sending gift');
  }
  const sockUid = (document.getElementById('gw2_uid') || {}).value || '';
  const sender = (document.getElementById('gw2_sender') || {}).value || '';
  if (sockUid && sender && String(sockUid) !== String(sender)) {
    gwsLog('WARN sender_id (' + sender + ') != socket user_id (' + sockUid + ') — the server may reject or drop the socket');
  }
  const frame = {
    action: 'send_gift',
    sender_id: Number(get('gw2_sender')),
    receiver_id: Number(get('gw2_recv')),
    gift_id: Number(get('gw2_gift')),
    room_id: Number(get('gw2_room')),
    quantity: Number(get('gw2_qty') || 1),
    seat_number: Number(get('gw2_seat') || 1),
  };
  gwsLog('>> ' + JSON.stringify(frame));
  GW2.ws.send(JSON.stringify(frame));
}

function gwsClear() { GW2.log = []; gwsOut('<pre></pre>'); }

async function gwsLevels() {
  const uid = get('gw2_lvl_uid');
  const el = document.getElementById('out_gw2_lvl');
  el.innerHTML = '<div class="status info"><span class="dot"></span>Loading…</div>';
  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'level.php?action=get_user_levels&user_id=' + encodeURIComponent(uid), method: 'GET', auth: 'none' }),
  });
  const raw = await r.text();
  let parsed = raw; try { parsed = JSON.parse(raw); } catch (e) {}
  renderApiResponse('out_gw2_lvl', { status: r.status, ok: r.ok, body: parsed, raw });
}

(function () {
  let ticks = 0;
  const t = setInterval(() => {
    try { if (document.getElementById('view_sql')) gwsMount(); } catch (e) {}
    if (++ticks > 100) clearInterval(t);
  }, 150);
})();
