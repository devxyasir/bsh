/* =========================================================================
   Console shell — sidebar navigation, header context, dashboard
   Presentation only: every module keeps its existing logic and markup.
   ========================================================================= */

const ICO_PATHS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r=".6"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
  wallet: '<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5"/><path d="M17 13h2"/>',
  gamepad: '<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><rect width="20" height="12" x="2" y="6" rx="6"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.7-3.7a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
  table: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
  coins: '<circle cx="8" cy="8" r="5.5"/><path d="M17.5 10.5A6 6 0 1 1 10 18"/><path d="M6.5 6.5h.01"/><path d="M8 5v5"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  radio: '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.2 19.1 19.1"/>',
  building: '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/>',
  handshake: '<path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.9-3.9a3 3 0 0 0-4.2 0l-.9.9a1 1 0 1 1-3-3l2.8-2.8a5.8 5.8 0 0 1 7.1-.9l.5.3a2 2 0 0 0 1.4.2L21 4"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/>',
  message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  door: '<path d="M13 4h3a2 2 0 0 1 2 2v14"/><path d="M2 20h3"/><path d="M13 20h9"/><path d="M10 12v.01"/><path d="M13 4.6v14.8a1 1 0 0 1-1.2 1L5 19V5l6.8-1.4a1 1 0 0 1 1.2 1z"/>',
  sliders: '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M1 14h6"/><path d="M9 8h6"/><path d="M17 16h6"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.8 9.8 0 0 1 6.7 2.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.8 9.8 0 0 1-6.7-2.7L3 16"/><path d="M3 21v-5h5"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  chevrons: '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/>',
  chevronsRight: '<path d="m13 17 5-5-5-5"/><path d="m6 17 5-5-5-5"/>',
  award: '<circle cx="12" cy="8" r="6"/><path d="M15.5 13.5 17 22l-5-3-5 3 1.5-8.5"/>',
  star: '<path d="M12 2.5l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.9 5.9 20.6l1.4-6.8L2.2 9.6l6.9-.8z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
};

function ico(name, cls) {
  const p = ICO_PATHS[name] || ICO_PATHS.grid;
  return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}

const NAV = [
  { title: 'Overview', items: [{ tab: 'dashboard', label: 'Dashboard', icon: 'grid' }] },
  { title: 'Commerce', items: [
    { tab: 'mall', label: 'Mall', icon: 'tag' },
    { tab: 'gifts', label: 'Gifts & Live', icon: 'gift' },
    { tab: 'economy', label: 'Economy & Coins', icon: 'coins' },
  ] },
  { title: 'Community', items: [
    { tab: 'rooms', label: 'Rooms', icon: 'door' },
    { tab: 'chat', label: 'Chat', icon: 'message' },
    { tab: 'friends', label: 'Friends', icon: 'handshake' },
    { tab: 'blocks', label: 'Blocks', icon: 'sliders' },
    { tab: 'broadcast', label: 'Broadcast', icon: 'megaphone' },
  ] },
  { title: 'Players', items: [
    { tab: 'users', label: 'Users', icon: 'users' },
    { tab: 'badges', label: 'Badges & VIP', icon: 'award' },
    { tab: 'agency', label: 'Agency', icon: 'building' },
    { tab: 'account', label: 'Account & Region', icon: 'user' },
  ] },
  { title: 'Ranking', items: [
    { tab: 'ranking', label: 'Official Ranking', icon: 'award' },
  ] },
  { title: 'History', items: [
    { tab: 'history', label: 'Economy History', icon: 'wallet' },
  ] },
  { title: 'Records', items: [
    { tab: 'record', label: 'Update Record', icon: 'coins' },
    { tab: 'gamerec', label: 'Record Game', icon: 'gamepad' },
  ] },
  { title: 'System', items: [
    { tab: 'games', label: 'Games', icon: 'gamepad' },
    { tab: 'sql', label: 'SQLi Workbench', icon: 'database' },
    { tab: 'dbadmin', label: 'DB Admin', icon: 'database' },
    { tab: 'tools', label: 'Tools', icon: 'wrench' },
    { tab: 'editor', label: 'Table Editor', icon: 'table' },
  ] },
];

const NAV_DESC = {
  dashboard: 'Target, account and quick access to every workspace.',
  mall: 'Catalog, item CRUD, grants and user inventory.',
  gifts: 'Gift catalog, sending and the live room gift socket.',
  users: 'Directory, bulk fans and account records.',
  economy: 'Balances, transfers, coin seller and game wallet.',
  games: 'Provider sessions and game wallets.',
  broadcast: 'Compose, send and review broadcasts.',
  chat: 'Inboxes, transcripts and live messages.',
  rooms: 'Browse rooms and control mic seats.',
  friends: 'Friend lists, requests and removals.',
  blocks: 'Block or unblock any pair; checks direction before toggling.',
  giftws: 'Room gift socket and live events.',

  agency: 'Agencies, members and commissions.',
  account: 'Profile, region and contact fields.',
  badges: 'Badge catalogue, assignments and VIP/SVIP status.',
  sql: 'Injection oracle and database explorer.',
  tools: 'Themes, backpacks, grants and raw HTTP.',
  editor: 'Fetch and edit table rows directly.',
  dbadmin: 'Direct DB Admin for Big Star, Fairy Star and King Star: users, coins, levels, VIP/SVIP, mastermind, roles, badges and every table.',
  ranking: 'Read-only official board, duplicate/0-tx flags, agency creator recon and a what-if simulator.',
  history: 'Per-user economy ledger (seller, envelopes, gifts, invite income) and official ranking snapshots.',
  record: 'Guided ledger writers: diamonds in, coins in, gift send, account start and the full history builder.',
  gamerec: 'Record one game round with its own round id, or a day of rounds; updates games, wins, banners, room reports and the wallet.',
};

const NAV_META = {};
NAV.forEach(sec => sec.items.forEach(it => {
  NAV_META[it.tab] = { label: it.label, section: sec.title, icon: it.icon, desc: NAV_DESC[it.tab] || '' };
}));

function tabMounted(tab) {
  if (tab === 'dashboard') return true;
  return !!document.querySelector('#tabbar button[data-tab="' + tab + '"]');
}

function navBuild() {
  const root = document.getElementById('sbNav');
  if (!root) return;
  let html = '';
  for (const sec of NAV) {
    const items = sec.items.filter(it => tabMounted(it.tab));
    if (!items.length) continue;
    html += '<div class="sb-sec">' + esc(sec.title) + '</div>';
    for (const it of items) {
      html += '<button type="button" class="sb-item" data-tab="' + it.tab + '" title="' + esc(it.label) + '"' +
        ' onclick="switchTab(\'' + it.tab + '\')">' + ico(it.icon) + '<span>' + esc(it.label) + '</span></button>';
    }
  }
  root.innerHTML = html;
  navSetActive(window.ACTIVE || 'dashboard');
}

function navSetActive(tab) {
  const meta = NAV_META[tab];
  document.querySelectorAll('.sb-item').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  const crumb = document.getElementById('crumb');
  const title = document.getElementById('pageTitle');
  if (crumb) crumb.textContent = (meta ? meta.section : 'Administration') + ' / ' + (meta ? meta.label : tab);
  if (title) title.textContent = meta ? meta.label : tab;
  document.title = (meta ? meta.label : 'Console') + ' — Big Star Administration';
  if (tab === 'dashboard') dashRefresh();
  hydrateCatalog(tab);
}

// Render mall/gift tables from the saved cache when the tab opens; the tab
// buttons are the only thing that triggers a network refresh.
function hydrateCatalog(tab) {
  const kind = (tab === 'mall' || tab === 'gifts') ? tab : null;
  if (!kind) return;
  if (typeof catalogRows !== 'function' || !catalogRows(kind)) return;
  const out = document.getElementById('out_' + kind);
  if (!out || out.querySelector('table')) return;
  if (typeof showMall !== 'function') return;
  if (kind === 'mall') showMall(); else showGifts();
}

/* ---------- dashboard ---------- */

function dashBuild() {
  if (document.getElementById('view_dashboard')) return;
  const views = document.getElementById('views');
  if (!views) return;

  const tiles = [];
  NAV.forEach(sec => {
    if (sec.title === 'Overview') return;
    sec.items.forEach(it => {
      const m = NAV_META[it.tab];
      tiles.push('<button type="button" class="dash-tile" onclick="switchTab(\'' + it.tab + '\')">' +
        '<span class="tile-ico">' + ico(it.icon) + '</span>' +
        '<span class="tile-txt"><b>' + esc(it.label) + '</b><span>' + esc(m.desc) + '</span></span>' +
        '</button>');
    });
  });

  const el = document.createElement('div');
  el.className = 'view';
  el.id = 'view_dashboard';
  el.innerHTML = `
    <h2>Dashboard</h2>
    <p class="sub">One workspace for the selected target. Switch the domain or acting account in the header and every module below uses that context.</p>

    <div class="stat-grid dash-stats">
      <div class="stat-box"><div class="stat-label">Target domain</div><div class="stat-value" id="dashDomain">—</div></div>
      <div class="stat-box"><div class="stat-label">Acting account</div><div class="stat-value" id="dashAccount">—</div></div>
      <div class="stat-box"><div class="stat-label">Workspaces</div><div class="stat-value" id="dashModules">—</div></div>
      <div class="stat-box"><div class="stat-label">Proxy</div><div class="stat-value" id="dashProxy">—</div></div>
    </div>

    <div class="dash-split">
      <section class="card">
        <h3>Workspaces</h3>
        <p class="desc">Every module runs against the active domain through the local proxy.</p>
        <div class="dash-grid">${tiles.join('')}</div>
      </section>

      <section class="card">
        <h3>Session context</h3>
        <p class="desc">Where requests go and which identity they use.</p>
        <dl class="dash-dl">
          <dt>Proxy</dt><dd id="dashCtxProxy">—</dd>
          <dt>Target</dt><dd id="dashCtxTarget">—</dd>
          <dt>Account</dt><dd id="dashCtxAccount">—</dd>
          <dt>Chat socket</dt><dd id="dashCtxSocket">—</dd>
          <dt>Transport</dt><dd>POST /api/proxy</dd>
        </dl>
      </section>
    </div>`;

  views.insertBefore(el, views.firstChild);
}

function dashRefresh() {
  const domain = (document.getElementById('srcVal') || {}).textContent || '';
  const acct = (document.getElementById('acctId') || {}).value || '';
  const proxy = (document.getElementById('proxyVal') || {}).textContent || '';
  const modules = document.querySelectorAll('#tabbar button').length;
  const stateEl = document.getElementById('proxyStatus');
  const online = !!(stateEl && stateEl.classList.contains('ok'));

  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v || '—'; };
  set('dashDomain', domain.replace('https://', ''));
  set('dashAccount', acct);
  set('dashModules', String(modules));
  set('dashProxy', online ? 'Connected' : (stateEl ? 'Offline' : 'Checking'));

  set('dashCtxProxy', proxy);
  set('dashCtxTarget', domain);
  set('dashCtxAccount', acct);
  set('dashCtxSocket', domain ? 'wss://' + domain.replace('https://', '').replace(/\/$/, '') + '/ws/chat' : '');

  const conn = document.getElementById('sbConn');
  if (conn) {
    conn.classList.toggle('off', !online);
    const label = conn.querySelector('span:last-child');
    if (label) label.textContent = online ? 'Proxy connected' : 'Proxy offline';
  }
}

/* ---------- shell behaviour ---------- */

function toggleSidebar() {
  if (window.matchMedia('(max-width: 900px)').matches) {
    document.body.classList.toggle('sb-open');
    return;
  }
  document.body.classList.toggle('sb-collapsed');
  try { localStorage.setItem('sbCollapsed', document.body.classList.contains('sb-collapsed') ? '1' : '0'); } catch (e) {}
}

function openSidebar() {
  if (window.matchMedia('(max-width: 900px)').matches) document.body.classList.add('sb-open');
  else toggleSidebar();
}

function closeSidebar() { document.body.classList.remove('sb-open'); }

function bootShell() {
  dashBuild();
  navBuild();

  // Keep the rail in sync when modules mount their tabs after load.
  let pending = null;
  const bar = document.getElementById('tabbar');
  if (bar && window.MutationObserver) {
    new MutationObserver(() => {
      clearTimeout(pending);
      pending = setTimeout(navBuild, 60);
    }).observe(bar, { childList: true });
  }

  // Wrap navigation so the sidebar, breadcrumb and title follow the active view.
  if (typeof window.switchTab === 'function' && !window.__navWrapped) {
    const inner = window.switchTab;
    window.switchTab = function (name) {
      inner(name);
      navSetActive(name);
      closeSidebar();
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.__navWrapped = true;
  }

  if (typeof window.refreshConnections === 'function' && !window.__connWrapped) {
    const innerConn = window.refreshConnections;
    window.refreshConnections = function () {
      innerConn();
      setTimeout(dashRefresh, 700);
    };
    window.__connWrapped = true;
  }

  try {
    if (localStorage.getItem('sbCollapsed') === '1' && window.innerWidth > 900) {
      document.body.classList.add('sb-collapsed');
    }
  } catch (e) {}

  // Land on the dashboard once, so the console opens with an overview.
  const startTab = (window.ACTIVE && window.ACTIVE !== 'sql') ? window.ACTIVE : 'dashboard';
  switchTab(startTab);
  setTimeout(dashRefresh, 400);
}

document.addEventListener('DOMContentLoaded', () => setTimeout(bootShell, 700));
setTimeout(bootShell, 900);
