/* =========================================================================
   Top fans leaderboard — ranks accounts by follower count, then joins
   level / VIP / SVIP / region / gender for filtering.
   Ranking comes from the SQL oracle (users LEFT JOIN user_follows);
   profile fields are enriched through get_user_details.php.
   ========================================================================= */

const LB = {
  rows: [],
  offset: 0,
  pageSize: 30,
  loading: false,
  countries: [],
};

function lbCard() {
  const el = document.createElement('div');
  el.className = 'card';
  el.id = 'lb_card';
  el.innerHTML =
    '<h3><span class="card-title-left">Top fans — leaderboard</span> <span class="chip err">IDOR</span></h3>' +
    '<p class="desc">Ranks accounts by follower count (<code>user_follows</code>), then joins region, gender, ' +
    'sending level, VIP, SVIP and wealth. Filter the loaded set by any of them.</p>' +
    '<div class="row">' +
      '<div><label>Country</label><select id="lb_country" onchange="lbRender()"><option value="">All countries</option></select></div>' +
      '<div><label>Gender</label><select id="lb_gender" onchange="lbRender()">' +
        '<option value="">Any</option><option value="boy">Boy</option><option value="girl">Girl</option><option value="none">Not set</option>' +
      '</select></div>' +
      '<div><label>Min fans</label><input id="lb_min_fans" value="0" inputmode="numeric" oninput="lbRender()"></div>' +
      '<div><label>Min level</label><input id="lb_min_level" value="0" inputmode="numeric" oninput="lbRender()"></div>' +
      '<div><label>VIP</label><select id="lb_vip" onchange="lbRender()">' +
        '<option value="">Any</option><option value="1">≥ 1</option><option value="2">≥ 2</option><option value="3">≥ 3</option>' +
        '<option value="5">≥ 5</option><option value="8">≥ 8</option>' +
      '</select></div>' +
      '<div><label>SVIP</label><select id="lb_svip" onchange="lbRender()">' +
        '<option value="">Any</option><option value="1">≥ 1</option><option value="2">≥ 2</option><option value="3">≥ 3</option>' +
        '<option value="5">≥ 5</option><option value="8">≥ 8</option>' +
      '</select></div>' +
    '</div>' +
    '<div class="inline">' +
      '<button onclick="lbLoad(true)">Load leaderboard</button>' +
      '<button class="secondary" onclick="lbMore()">Load 30 more</button>' +
      '<span id="lb_count" class="muted">not loaded</span>' +
    '</div>' +
    '<div id="lb_list" class="table-container" style="max-height:420px;">' +
      '<div class="empty" style="border:0;">Load the leaderboard to rank accounts by fans.</div>' +
    '</div>';
  return el;
}

function lbMount() {
  const view = document.getElementById('view_users');
  if (!view || document.getElementById('lb_card')) return;
  let cards = view.querySelector('.cards');
  if (!cards) {
    cards = document.createElement('div');
    cards.className = 'cards';
    cards.style.marginTop = '18px';
    view.appendChild(cards);
  }
  cards.appendChild(lbCard());
  if (typeof buildSubtabs === 'function') setTimeout(() => buildSubtabs(view), 60);
}

function lbRankQuery(offset) {
  return "(SELECT IFNULL(GROUP_CONCAT(CONCAT(id,0x3a,c) SEPARATOR 0x2c),'') FROM (" +
    "SELECT u.id, COUNT(f.id) c FROM users u LEFT JOIN user_follows f ON f.following_id=u.id " +
    "GROUP BY u.id ORDER BY c DESC, u.id ASC LIMIT " + LB.pageSize + " OFFSET " + offset + ") x)";
}

async function lbLoad(reset) {
  if (LB.loading) { showToast('Already loading'); return; }
  if (reset) { LB.rows = []; LB.offset = 0; }
  LB.loading = true;

  const list = document.getElementById('lb_list');
  if (list && reset) list.innerHTML = '<div class="status info"><span class="dot"></span>Ranking accounts by fans…</div>';

  let raw = '';
  try { raw = await fastExtractFull(lbRankQuery(LB.offset), 2400); } catch (e) { raw = ''; }

  const parsed = String(raw || '').split(',').map(pair => {
    const p = pair.split(':');
    return { id: p[0], fans: Number(p[1] || 0) };
  }).filter(r => r.id);

  if (!parsed.length) {
    LB.loading = false;
    if (list) list.innerHTML = '<div class="empty" style="border:0;">No rows returned — the oracle may be busy, try again.</div>';
    return;
  }

  LB.offset += parsed.length;
  const enriched = await lbEnrich(parsed);
  LB.rows = LB.rows.concat(enriched);
  LB.rows.sort((a, b) => b.fans - a.fans);

  LB.loading = false;
  lbBuildCountries();
  lbRender();
}

async function lbEnrich(rows) {
  const out = [];
  const chunk = 6;

  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const results = await Promise.all(part.map(async (r) => {
      try {
        const res = await fetch('/api/proxy', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: 'get_user_details.php?user_id=' + encodeURIComponent(r.id), method: 'GET', auth: 'none' }),
        });
        const d = await res.json();
        const u = d && d.user;
        if (!u) return Object.assign({}, r, { name: '', country: '', gender: '', level: 0, vip: 0, svip: 0, wealth: 0, banned: false });
        return {
          id: String(u.id),
          pub: String(u.unique_user_id || u.id),
          name: u.name || u.username || '',
          country: u.country || '',
          gender: (u.gender || '').trim(),
          fans: Number(u.followers_count != null ? u.followers_count : r.fans),
          level: Number(u.sending_level || 0),
          vip: Number(u.vip_level || 0),
          svip: Number(u.svip_level || 0),
          wealth: Number(u.wealth_level || 0),
          banned: !!Number(u.is_banned),
        };
      } catch (e) {
        return Object.assign({}, r, { name: '', country: '', gender: '', level: 0, vip: 0, svip: 0, wealth: 0, banned: false });
      }
    }));
    results.forEach(x => out.push(x));
  }
  return out;
}

function lbBuildCountries() {
  const sel = document.getElementById('lb_country');
  if (!sel) return;
  const counts = {};
  LB.rows.forEach(r => { const c = r.country || 'Unknown'; counts[c] = (counts[c] || 0) + 1; });
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  sel.innerHTML = '<option value="">All countries</option>' +
    list.map(([c, n]) => '<option value="' + esc(c) + '">' + esc(c) + ' (' + n + ')</option>').join('');
}

function lbNum(id) {
  const n = Number((document.getElementById(id) || {}).value || 0);
  return isNaN(n) ? 0 : n;
}

function lbMatching() {
  const country = (document.getElementById('lb_country') || {}).value || '';
  const gender = (document.getElementById('lb_gender') || {}).value || '';
  const minFans = lbNum('lb_min_fans');
  const minLevel = lbNum('lb_min_level');
  const vip = Number((document.getElementById('lb_vip') || {}).value || 0);
  const svip = Number((document.getElementById('lb_svip') || {}).value || 0);

  return LB.rows.filter(r => {
    if (country && r.country !== country) return false;
    const g = (r.gender || '').toLowerCase();
    if (gender === 'boy' && !(g === 'boy' || g === 'male' || g === 'm')) return false;
    if (gender === 'girl' && !(g === 'girl' || g === 'female' || g === 'f')) return false;
    if (gender === 'none' && g && g !== 'null') return false;
    if (r.fans < minFans) return false;
    if (r.level < minLevel) return false;
    if (vip && r.vip < vip) return false;
    if (svip && r.svip < svip) return false;
    return true;
  });
}

function lbRender() {
  const list = document.getElementById('lb_list');
  const count = document.getElementById('lb_count');
  if (!list) return;

  const rows = lbMatching();
  if (count) {
    count.textContent = rows.length + ' shown · ' + LB.rows.length + ' loaded · ranked by fans';
  }

  if (!rows.length) {
    list.innerHTML = '<div class="empty" style="border:0;">' +
      (LB.rows.length ? 'No account matches these filters.' : 'Load the leaderboard to rank accounts by fans.') + '</div>';
    return;
  }

  const body = rows.map((r, i) => {
    const g = (r.gender || '').toLowerCase();
    const gChip = g ? '<span class="chip ' + (/girl|female/.test(g) ? 'accent' : 'info') + '">' + esc(r.gender) + '</span>' : '<span class="muted">—</span>';
    return '<tr>' +
      '<td>' + (i + 1) + '</td>' +
      '<td>' + esc(r.pub || r.id) + '</td>' +
      '<td>' + esc(r.name) + '</td>' +
      '<td>' + esc(r.country) + '</td>' +
      '<td>' + gChip + '</td>' +
      '<td><b>' + Number(r.fans).toLocaleString('en-US') + '</b></td>' +
      '<td>' + Number(r.level).toLocaleString('en-US') + '</td>' +
      '<td>' + (r.vip ? '<span class="chip ok">VIP ' + r.vip + '</span>' : '<span class="muted">—</span>') + '</td>' +
      '<td>' + (r.svip ? '<span class="chip accent">SVIP ' + r.svip + '</span>' : '<span class="muted">—</span>') + '</td>' +
      '<td>' + Number(r.wealth).toLocaleString('en-US') + '</td>' +
      '<td>' + (r.banned ? '<span class="chip err">banned</span>' : '<span class="chip">active</span>') + '</td>' +
      '</tr>';
  }).join('');

  list.innerHTML =
    '<table class="table"><thead><tr>' +
      '<th>#</th><th>user_id</th><th>name</th><th>country</th><th>gender</th>' +
      '<th>fans</th><th>level</th><th>vip</th><th>svip</th><th>wealth</th><th>state</th>' +
    '</tr></thead><tbody>' + body + '</tbody></table>';
}

function lbMore() {
  if (!LB.rows.length) { lbLoad(true); return; }
  lbLoad(false);
}

document.addEventListener('DOMContentLoaded', () => setTimeout(lbMount, 1300));
setTimeout(lbMount, 1600);
