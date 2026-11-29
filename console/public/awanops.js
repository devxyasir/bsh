/* ============================================================
   Awan Party - room/economy tools for the Awan Party tab.
   Read-only and controlled write checks through the proxy.
   ============================================================ */

const AWO = { busy: false, rooms: [] };

function awoH(s) { return esc(s == null ? '' : String(s)); }
function awoVal(id) { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
function awoOut(id, kind, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}
function awoToken() {
  const el = document.getElementById('aw_token');
  if (el && el.value) return el.value.trim();
  try { return localStorage.getItem('apitest:token') || ''; } catch { return ''; }
}
function awoPath(sub) {
  const map = (typeof AW !== 'undefined' && AW.map) ? AW.map : [];
  const hit = map.find(x => x.path === sub) || map.find(x => x.path.includes(sub));
  return hit ? '/' + hit.hash : '';
}
async function awoCall(sub, method, query, body, auth) {
  const path = awoPath(sub);
  if (!path) throw new Error('endpoint map not loaded: ' + sub);
  const r = await fetch('/api/awan/call', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ host: 'api.awanparty.com', path, method: method || 'GET', token: auth === false ? '' : awoToken(), query: query || {}, body: body || null }),
  });
  const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON' }));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

function awoCard() {
  const el = document.createElement('div');
  el.className = 'card';
  el.id = 'awan_ops_card';
  el.innerHTML =
    '<h3><span class="card-title-left">Room & economy checks</span> <span class="chip warn">controlled tests</span></h3>' +
    '<p class="desc">Room password audit, lock-bypass and join-fee checks, wallet, red-packet config, daily rewards, IAP verification and purchase price tamper.</p>' +
    '<div class="inline">' +
      '<button class="secondary" onclick="awoRooms()">Room password audit</button>' +
      '<button class="secondary" onclick="awoWallet()">Wallet</button>' +
      '<button class="secondary" onclick="awoRed()">Red packet config</button>' +
      '<button class="secondary" onclick="awoDaily()">Daily rewards</button>' +
      '<button class="secondary" onclick="awoIap()">IAP verify check</button>' +
      '<button class="secondary" onclick="awoPrice()">Price tamper check</button>' +
    '</div>' +
    '<div id="awo_rooms" class="table-container" style="max-height:260px;margin-top:8px;"></div>' +
    '<div class="row" style="margin-top:10px;">' +
      '<div><label>Room id</label><input id="awo_room_id" placeholder="room id"></div>' +
      '<div><label>Password (pwd)</label><input id="awo_room_pwd" placeholder="password"></div>' +
      '<div style="display:flex;align-items:flex-end;gap:8px;">' +
        '<button onclick="awoBypass()">Test entry</button>' +
        '<button class="secondary" onclick="awoFee()">Join-fee check</button>' +
      '</div>' +
    '</div>' +
    '<div class="row" style="margin-top:8px;">' +
      '<div><label>Gift id</label><input id="awo_gift" placeholder="gift id"></div>' +
      '<div><label>Receiver user id</label><input id="awo_recv" value="2126963811359916034"></div>' +
      '<div><label>Room id (gift)</label><input id="awo_gift_room" placeholder="room id"></div>' +
      '<div style="display:flex;align-items:flex-end;"><button onclick="awoGift()">Send gift test</button></div>' +
    '</div>' +
    '<div id="awo_out" class="out"></div>';
  return el;
}

async function awoRooms() {
  awoOut('awo_out', 'info', 'Loading room list…');
  try {
    const d = await awoCall('/room/live-voice/region/list', 'GET');
    const body = (d.body && d.body.body) || [];
    AWO.rooms = body;
    const leaked = body.filter(x => ((x.extValues || {}).roomSetting || {}).password);
    document.getElementById('awo_rooms').innerHTML = '<table><thead><tr><th>Room</th><th>Password</th><th>Join golds</th><th></th></tr></thead><tbody>' +
      leaked.map(x => {
        const s = (x.extValues || {}).roomSetting || {};
        return '<tr><td>' + awoH(x.roomName) + ' <span class="log">#' + awoH(x.roomAccount) + '</span></td>' +
          '<td><code>' + awoH(s.password) + '</code></td><td>' + awoH(s.joinGolds || 0) + '</td>' +
          '<td><button class="secondary" style="padding:2px 8px;font-size:11px;" onclick="awoPick(\'' + awoH(x.id) + '\',\'' + awoH(s.password) + '\')">Use</button></td></tr>';
      }).join('') + '</tbody></table>';
    awoOut('awo_out', leaked.length ? 'bad' : 'ok', body.length + ' rooms · <b>' + leaked.length + '</b> expose a plaintext password');
  } catch (e) { awoOut('awo_out', 'bad', awoH(e.message)); }
}
function awoPick(id, pwd) {
  document.getElementById('awo_room_id').value = id;
  document.getElementById('awo_room_pwd').value = pwd;
}

async function awoBypass() {
  const id = awoVal('awo_room_id'); const pwd = awoVal('awo_room_pwd');
  if (!id || !pwd) { awoOut('awo_out', 'warn', 'Room id and password required.'); return; }
  awoOut('awo_out', 'info', 'Trying entry…');
  try {
    const d = await awoCall('/room/live-voice/entry', 'POST', {}, { roomId: Number(id), pwd });
    const ok = d.status === 200;
    awoOut('awo_out', ok ? 'bad' : 'ok', ok ? '<b>Lock bypassed</b> - entered room ' + awoH(id) : 'HTTP ' + awoH(d.status) + ' · ' + awoH(((d.body || {}).errorMsg) || ''));
  } catch (e) { awoOut('awo_out', 'bad', awoH(e.message)); }
}

async function awoWallet() {
  try {
    const d = await awoCall('/gold/balance', 'GET');
    awoOut('awo_out', 'ok', 'Gold balance: <b>' + awoH(JSON.stringify(d.body && d.body.body)) + '</b>');
  } catch (e) { awoOut('awo_out', 'bad', awoH(e.message)); }
}

async function awoFee() {
  const id = awoVal('awo_room_id'); const pwd = awoVal('awo_room_pwd');
  if (!id) { awoOut('awo_out', 'warn', 'Room id required.'); return; }
  try {
    const before = await awoCall('/gold/balance', 'GET');
    const w0 = Number((before.body && before.body.body) || 0);
    const d = await awoCall('/room/live-voice/entry', 'POST', {}, { roomId: Number(id), pwd: pwd || undefined });
    const after = await awoCall('/gold/balance', 'GET');
    const w1 = Number((after.body && after.body.body) || 0);
    const delta = w1 - w0;
    const room = AWO.rooms.find(x => String(x.id) === String(id));
    const joinGolds = room ? ((room.extValues || {}).roomSetting || {}).joinGolds : '?';
    awoOut('awo_out', delta === 0 ? 'bad' : 'ok',
      'Entry HTTP ' + awoH(d.status) + ' · joinGolds ' + awoH(joinGolds) + ' · wallet ' + awoH(w0) + ' → ' + awoH(w1) +
      ' (<b>' + (delta === 0 ? 'not charged' : 'delta ' + delta) + '</b>)');
  } catch (e) { awoOut('awo_out', 'bad', awoH(e.message)); }
}

async function awoRed() {
  try {
    const d = await awoCall('/game/red-packet/config', 'GET');
    awoOut('awo_out', 'ok', 'Red packet config: <pre style="white-space:pre-wrap">' + awoH(JSON.stringify(d.body && d.body.body, null, 2)) + '</pre>');
  } catch (e) { awoOut('awo_out', 'bad', awoH(e.message)); }
}

async function awoDaily() {
  try {
    const d = await awoCall('/task/check/in/list/award', 'GET');
    const b = (d.body && d.body.body) || {};
    awoOut('awo_out', 'ok', 'Daily rewards: <b>' + awoH((b.rewards || []).length) + '</b> rules · days ' + awoH(b.days || 0));
  } catch (e) { awoOut('awo_out', 'bad', awoH(e.message)); }
}

async function awoIap() {
  try {
    const d = await awoCall('/purchase-pay/google', 'POST', {}, { purchaseData: 'fake', signature: 'fake', product: '1_dollar_coins' });
    const b = d.body || {};
    awoOut('awo_out', d.status === 200 ? 'bad' : 'ok', 'IAP check: HTTP ' + awoH(d.status) + ' · ' + awoH(b.errorCodeName || '') + ' · ' + awoH((b.errorMsg || '').slice(0, 100)));
  } catch (e) { awoOut('awo_out', 'bad', awoH(e.message)); }
}

async function awoPrice() {
  try {
    const list = await awoCall('/material/props-store/list', 'GET', { currencyType: 'GOLD', propsType: 'AVATAR_FRAME' });
    const items = (list.body && list.body.body) || [];
    if (!items.length) { awoOut('awo_out', 'warn', 'No props returned.'); return; }
    const item = items[0];
    const propsId = item.id;
    const price = ((item.propsPrices || [])[0] || {}).amount;
    const r = await awoCall('/material/props-store/purchasing', 'POST', {}, {
      propsId, days: 1, currencyType: 'GOLD', type: 'AVATAR_FRAME', amount: 0, price: 0, payAmount: 0,
    });
    const b = r.body || {};
    awoOut('awo_out', r.status === 200 ? 'bad' : 'ok',
      'Props "' + awoH((item.propsResources || {}).name) + '" price ' + awoH(price) + ' · tampered purchase HTTP ' + awoH(r.status) + ' · ' + awoH(b.errorCodeName || '') + ' · ' + awoH((b.errorMsg || '').slice(0, 100)));
  } catch (e) { awoOut('awo_out', 'bad', awoH(e.message)); }
}

async function awoGift() {
  const giftId = awoVal('awo_gift'); const recv = awoVal('awo_recv'); const room = awoVal('awo_gift_room');
  if (!giftId || !recv || !room) { awoOut('awo_out', 'warn', 'Gift id, receiver and room id required.'); return; }
  try {
    const d = await awoCall('/gift/give/lucky-gift/v1', 'POST', {}, { giftId, quantity: 1, receiverId: recv, roomId: Number(room) });
    const b = d.body || {};
    awoOut('awo_out', d.status === 200 ? 'ok' : 'warn', 'Gift HTTP ' + awoH(d.status) + ' · ' + awoH(b.errorCodeName || '') + ' · ' + awoH((b.errorMsg || '').slice(0, 100)));
  } catch (e) { awoOut('awo_out', 'bad', awoH(e.message)); }
}

function awoMount() {
  const view = document.getElementById('view_awan');
  if (!view || document.getElementById('awan_ops_card')) return;
  const cards = view.querySelector('.cards');
  if (!cards) return;
  cards.appendChild(awoCard());
  if (typeof buildSubtabs === 'function') setTimeout(() => buildSubtabs(view), 80);
}

const awoTick = setInterval(() => {
  if (document.getElementById('awan_ops_card')) { clearInterval(awoTick); return; }
  awoMount();
}, 500);
