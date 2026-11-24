/* =========================================================================
   Layout consolidation — one home per subject.
   Moves existing cards between views (same DOM nodes, so all handlers keep
   working) and removes the now-empty tabs:
     Mall      <- mall CRUD + grant item + user inventory
     Gifts     <- send gift + live room gift socket
     Economy   <- balances/transfer/exchange + coin seller + game wallet
     Badges    <- badges + VIP/SVIP
   ========================================================================= */

function reorgCardsContainer(view) {
  let cards = view.querySelector('.cards');
  if (!cards) {
    cards = document.createElement('div');
    cards.className = 'cards';
    cards.style.marginTop = '18px';
    view.appendChild(cards);
  }
  return cards;
}

function reorgCardByMarker(id) {
  const el = document.getElementById(id);
  return el ? el.closest('.card') : null;
}

function reorgMove(markerId, targetCards) {
  const card = reorgCardByMarker(markerId);
  if (card && targetCards) targetCards.appendChild(card);
  return !!card;
}

function reorgBadgesView() {
  let view = document.getElementById('view_badges');
  if (view) return view;

  view = document.createElement('div');
  view.className = 'view';
  view.id = 'view_badges';
  view.innerHTML =
    '<h2>Badges &amp; VIP</h2>' +
    '<p class="sub">Identity layers in one place: the server badge catalogue (staff roles and recharge medals), ' +
    'and VIP / SVIP status for any account.</p>' +
    '<div class="cards"></div>';
  document.getElementById('views').appendChild(view);

  const bar = document.getElementById('tabbar');
  if (bar && !bar.querySelector('button[data-tab="badges"]')) {
    const b = document.createElement('button');
    b.className = 'tab';
    b.dataset.tab = 'badges';
    b.textContent = 'Badges & VIP';
    b.onclick = () => switchTab('badges');
    bar.appendChild(b);
  }
  return view;
}

function reorgInventoryCard() {
  const card = document.createElement('div');
  card.className = 'card';
  card.innerHTML =
    '<h3><span class="card-title-left">User inventory</span> <span class="chip info">backpack</span></h3>' +
    '<p class="desc">Every item an account owns, from <code>get_backpack.php</code>: item id, name, category, ' +
    'remaining days and equipped state. The public API exposes <code>admin_send_item.php</code> (grant) but no ' +
    'revoke/remove endpoint, so owned items can only expire — removing a catalogue item below does not take it ' +
    'out of a backpack.</p>' +
    '<div class="row">' +
      '<div><label>user_id</label><input id="inv_uid" value="90099450" placeholder="public or internal id"></div>' +
    '</div>' +
    '<div class="inline"><button onclick="invLoad()">Load inventory</button></div>' +
    '<div class="out" id="out_inv"><span class="log">Ready — click button to execute.</span></div>';
  return card;
}

async function invLoad() {
  const uid = (document.getElementById('inv_uid') || {}).value || '';
  const el = document.getElementById('out_inv');
  if (el) el.innerHTML = '<div class="status info"><span class="dot"></span>Loading backpack…</div>';

  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'get_backpack.php?user_id=' + encodeURIComponent(uid), method: 'GET', auth: 'none' }),
  });
  const raw = await r.text();
  let body = raw;
  try { body = JSON.parse(raw); } catch (e) {}

  const data = (body && body.data) || {};
  const items = data.items || [];
  if (!items.length) {
    renderApiResponse('inv', { status: r.status, ok: r.ok, body: body, raw: raw });
    return;
  }
  renderSmartTable('out_inv', items, {
    status: r.status,
    note: items.length + ' items · ' + (data.active_items || 0) + ' active',
  });
}

function runReorg() {
  if (window.__reorgDone) return;

  const required = ['view_mall', 'view_gifts', 'view_economy', 'view_tools', 'view_account',
                    'view_giftws', 'view_coinseller', 'view_gamewallet'];
  if (!required.every(id => document.getElementById(id))) {
    setTimeout(runReorg, 400);
    return;
  }

  const mall = document.getElementById('view_mall');
  const gifts = document.getElementById('view_gifts');
  const economy = document.getElementById('view_economy');
  const tools = document.getElementById('view_tools');
  const account = document.getElementById('view_account');
  const giftws = document.getElementById('view_giftws');
  const coinseller = document.getElementById('view_coinseller');
  const gamewallet = document.getElementById('view_gamewallet');

  // ---------------- Mall ----------------
  const mallCards = reorgCardsContainer(mall);
  reorgMove('mi_name', mallCards);        // catalogue CRUD (create/update/delete)
  reorgMove('grant_uid', mallCards);      // grant item to a user
  mallCards.appendChild(reorgInventoryCard());

  // ---------------- Gifts ----------------
  const giftCards = reorgCardsContainer(gifts);
  reorgMove('gift_uid', giftCards);       // send a gift to a user
  if (giftws) {
    [...giftws.querySelectorAll('.cards > .card')].forEach(c => giftCards.appendChild(c));
  }

  // ---------------- Economy ----------------
  const econCards = economy.querySelector('.cards') || reorgCardsContainer(economy);
  if (coinseller) [...coinseller.querySelectorAll('.cards > .card')].forEach(c => econCards.appendChild(c));
  if (gamewallet) [...gamewallet.querySelectorAll('.cards > .card')].forEach(c => econCards.appendChild(c));

  // ---------------- Badges & VIP ----------------
  const badgesView = reorgBadgesView();
  const badgeCards = badgesView.querySelector('.cards');
  reorgMove('bdg_uid', badgeCards);
  reorgMove('vs_uid', badgeCards);

  // ---------------- retire merged tabs ----------------
  // Keep the (now empty) view nodes in the DOM so each module's mount guard
  // sees them and does not re-create duplicate inputs; just hide them and
  // strip their tab buttons.
  const retired = ['giftws', 'coinseller', 'gamewallet'];
  const stripRetiredTabs = () => retired.forEach(tab => {
    const node = document.getElementById('view_' + tab);
    if (node) {
      node.classList.add('reorg-hidden');
      node.classList.remove('active');
      node.style.display = 'none';
    }
    document.querySelectorAll('#tabbar button[data-tab="' + tab + '"]').forEach(b => b.remove());
  });
  stripRetiredTabs();
  let stripTicks = 0;
  const stripTimer = setInterval(() => {
    stripRetiredTabs();
    if (++stripTicks > 12) clearInterval(stripTimer);
  }, 500);

  const active = (window.ACTIVE || '').toString();
  if (['giftws', 'coinseller', 'gamewallet'].indexOf(active) !== -1) {
    switchTab('mall');
  }

  window.__reorgDone = true;
  if (typeof navBuild === 'function') navBuild();
}

document.addEventListener('DOMContentLoaded', () => setTimeout(runReorg, 1500));
setTimeout(runReorg, 1700);
