/* =========================================================================
   Fans — filter the directory, select in bulk, follow/unfollow a target
   follow_user.php / unfollow_user.php (no auth; public ids resolved)
   ========================================================================= */

const FANS = {
  users: [],
  selected: new Set(),
  filter: '',
  country: '',
  gender: '',
  contact: 'any',
  account: 'any',
  limit: 0,
  loaded: false,
  busy: false,
};

function fansCard() {
  const el = document.createElement('div');
  el.className = 'card';
  el.id = 'fans_card';
  el.innerHTML =
    '<h3><span class="card-title-left">Fans — filter, select, follow a target</span> <span class="chip err">no auth</span></h3>' +
    '<p class="desc">Filter the directory by country / contact / account state, take any number per filter ' +
    '(e.g. 40 from Pakistan, then 30 from India), and make all selected accounts follow one target. ' +
    '<code>follow_user.php</code> and <code>unfollow_user.php</code> need only <code>user_id</code> + <code>target_user_id</code>.</p>' +

    '<div class="row">' +
      '<div><label>Target user_id (gets the fans)</label><input id="fans_target" value="90099450"></div>' +
      '<div><label>Search</label><input id="fans_filter" placeholder="name, id, email…" oninput="fansSetText(this.value)"></div>' +
    '</div>' +

    '<div class="row">' +
      '<div><label>Country</label><select id="fans_country" onchange="fansSetCountry(this.value)">' +
        '<option value="">All countries</option></select></div>' +
      '<div><label>Gender</label><select id="fans_gender" onchange="fansSetGender(this.value)">' +
        '<option value="">Any gender</option>' +
        '<option value="boy">Boy</option>' +
        '<option value="girl">Girl</option>' +
        '<option value="none">Not set</option>' +
      '</select></div>' +
      '<div><label>Contact</label><select id="fans_contact" onchange="fansSetContact(this.value)">' +
        '<option value="any">Any</option>' +
        '<option value="email">Has email</option>' +
        '<option value="phone">Has phone</option>' +
        '<option value="both">Email + phone</option>' +
        '<option value="none">No email / no phone</option>' +
      '</select></div>' +
      '<div><label>Account</label><select id="fans_account" onchange="fansSetAccount(this.value)">' +
        '<option value="any">Any</option>' +
        '<option value="active">Not banned</option>' +
        '<option value="banned">Banned</option>' +
        '<option value="password">Has password</option>' +
        '<option value="merchant">Merchant</option>' +
      '</select></div>' +
      '<div><label>Take at most</label><input id="fans_limit" value="0" inputmode="numeric" placeholder="0 = all" oninput="fansSetLimit(this.value)"></div>' +
    '</div>' +

    '<div class="inline">' +
      '<button onclick="fansLoad()">Load users</button>' +
      '<button class="secondary" onclick="fansSelectMatching()">Select matching</button>' +
      '<button class="secondary" onclick="fansSelectAll(true)">Select all visible</button>' +
      '<button class="secondary" onclick="fansSelectAll(false)">Clear selection</button>' +
    '</div>' +
    '<div class="inline">' +
      '<span id="fans_count" class="muted">no users loaded</span>' +
      '<span id="fans_breakdown" class="chip info" style="display:none;"></span>' +
    '</div>' +

    '<div class="inline">' +
      '<button onclick="fansApply(\'follow\')">Follow as fans</button>' +
      '<button class="danger" onclick="fansApply(\'unfollow\')">Remove selected fans</button>' +
      '<span id="fans_progress" class="muted"></span>' +
    '</div>' +

    '<div id="fans_list" class="table-container" style="max-height:360px;">' +
      '<div class="empty" style="border:0;">Load users to pick fans.</div>' +
    '</div>' +
    '<div class="out" id="out_fans"><span class="log">Ready — load users, filter, then select matching.</span></div>';
  return el;
}

function fansMount() {
  const view = document.getElementById('view_users');
  if (!view || document.getElementById('fans_card')) return;
  let cards = view.querySelector('.cards');
  if (!cards) {
    cards = document.createElement('div');
    cards.className = 'cards';
    cards.style.marginTop = '18px';
    view.appendChild(cards);
  }
  cards.appendChild(fansCard());
}

async function fansProxy(path, body, method, auth) {
  const payload = { path, method: method || (body ? 'POST' : 'GET'), auth: auth || 'none' };
  if (body) payload.body = new URLSearchParams(body).toString();
  const r = await fetch('/api/proxy', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  });
  const raw = await r.text();
  let parsed = raw;
  try { parsed = JSON.parse(raw); } catch (e) {}
  return { status: r.status, ok: r.ok, raw, body: parsed };
}

async function fansResolve(uid) {
  const r = await fansProxy('get_user_details.php?user_id=' + encodeURIComponent(uid), null, 'GET');
  const u = r.body && r.body.user;
  return u ? { internal: String(u.id), pub: String(u.unique_user_id || u.id), followers: u.followers_count } : null;
}

async function fansLoad() {
  const list = document.getElementById('fans_list');
  if (list) list.innerHTML = '<div class="status info"><span class="dot"></span>Loading directory…</div>';

  let rows = [];
  for (const lim of [1000, 500, 200]) {
    const r = await fansProxy('get_all_users.php?limit=' + lim, null, 'GET', 'static');
    const d = r.body || {};
    rows = d.users || (d.data && d.data.users) || [];
    if (rows.length) break;
  }

  FANS.users = rows.map(u => ({
    internal: String(u.id),
    pub: String(u.unique_user_id || u.id),
    name: u.name || '',
    country: u.country || '',
    gender: (u.gender || '').trim(),
    email: u.email && String(u.email) !== 'null' ? String(u.email) : '',
    phone: u.phone && String(u.phone) !== 'null' ? String(u.phone) : '',
    banned: !!Number(u.is_banned),
    hasPassword: !!Number(u.has_password),
    merchant: !!Number(u.merchant),
  }));
  FANS.loaded = rows.length > 0;
  fansBuildCountries();
  fansBuildGender();
  fansRender();
}

function fansBuildCountries() {
  const sel = document.getElementById('fans_country');
  if (!sel) return;
  const counts = {};
  FANS.users.forEach(u => { const c = u.country || 'Unknown'; counts[c] = (counts[c] || 0) + 1; });
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  sel.innerHTML = '<option value="">All countries (' + FANS.users.length + ')</option>' +
    list.map(([c, n]) => '<option value="' + esc(c) + '">' + esc(c) + ' (' + n + ')</option>').join('');
  sel.value = FANS.country;
}

function fansBuildGender() {
  const sel = document.getElementById('fans_gender');
  if (!sel) return;
  let boy = 0, girl = 0, none = 0;
  FANS.users.forEach(u => {
    const g = (u.gender || '').toLowerCase();
    if (g === 'boy' || g === 'male' || g === 'm') boy++;
    else if (g === 'girl' || g === 'female' || g === 'f') girl++;
    else none++;
  });
  sel.innerHTML =
    '<option value="">Any gender (' + FANS.users.length + ')</option>' +
    '<option value="boy">Boy (' + boy + ')</option>' +
    '<option value="girl">Girl (' + girl + ')</option>' +
    '<option value="none">Not set (' + none + ')</option>';
  sel.value = FANS.gender;
}

function fansSetText(v) { FANS.filter = v || ''; fansRender(); }
function fansSetCountry(v) { FANS.country = v || ''; fansRender(); }
function fansSetGender(v) { FANS.gender = v || ''; fansRender(); }
function fansSetContact(v) { FANS.contact = v || 'any'; fansRender(); }
function fansSetAccount(v) { FANS.account = v || 'any'; fansRender(); }
function fansSetLimit(v) {
  const n = parseInt(v || '0', 10);
  FANS.limit = isNaN(n) || n < 0 ? 0 : n;
  fansRender();
}

function fansMatching() {
  const q = FANS.filter.toLowerCase().trim();
  return FANS.users.filter(u => {
    if (FANS.country && u.country !== FANS.country) return false;
    const g = (u.gender || '').toLowerCase();
    if (FANS.gender === 'boy' && !(g === 'boy' || g === 'male' || g === 'm')) return false;
    if (FANS.gender === 'girl' && !(g === 'girl' || g === 'female' || g === 'f')) return false;
    if (FANS.gender === 'none' && g && g !== 'null') return false;
    if (FANS.contact === 'email' && !u.email) return false;
    if (FANS.contact === 'phone' && !u.phone) return false;
    if (FANS.contact === 'both' && !(u.email && u.phone)) return false;
    if (FANS.contact === 'none' && (u.email || u.phone)) return false;
    if (FANS.account === 'active' && u.banned) return false;
    if (FANS.account === 'banned' && !u.banned) return false;
    if (FANS.account === 'password' && !u.hasPassword) return false;
    if (FANS.account === 'merchant' && !u.merchant) return false;
    if (!q) return true;
    return [u.internal, u.pub, u.name, u.country, u.gender, u.email, u.phone].join(' ').toLowerCase().indexOf(q) !== -1;
  });
}

function fansBreakdown() {
  const counts = {};
  FANS.selected.forEach(id => {
    const u = FANS.users.find(x => x.internal === id);
    const c = u && u.country ? u.country : 'Unknown';
    counts[c] = (counts[c] || 0) + 1;
  });
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
}

function fansUpdateCounts(matchingCount) {
  const count = document.getElementById('fans_count');
  if (count) {
    count.textContent = FANS.selected.size + ' selected · ' +
      (matchingCount != null ? matchingCount + ' matching · ' : '') +
      FANS.users.length + ' loaded';
  }
  const bd = document.getElementById('fans_breakdown');
  if (bd) {
    const parts = fansBreakdown();
    if (parts.length) {
      bd.style.display = '';
      bd.textContent = parts.slice(0, 4).map(([c, n]) => c + ' ' + n).join(' · ') +
        (parts.length > 4 ? ' · +' + (parts.length - 4) : '');
    } else {
      bd.style.display = 'none';
    }
  }
}

function fansRender() {
  const list = document.getElementById('fans_list');
  if (!list) return;

  if (!FANS.users.length) {
    list.innerHTML = '<div class="empty" style="border:0;">No users loaded. Press “Load users”.</div>';
    fansUpdateCounts();
    return;
  }

  const matching = fansMatching();
  const shown = matching.slice(0, 300);

  const rows = shown.map(u => {
    const checked = FANS.selected.has(u.internal);
    return '<tr>' +
      '<td style="width:34px;"><input type="checkbox" style="width:15px;height:15px;" data-fan="' + esc(u.internal) + '"' +
        (checked ? ' checked' : '') + ' onchange="fansToggle(this)"></td>' +
      '<td>' + esc(u.pub) + '</td>' +
      '<td>' + esc(u.name) + '</td>' +
      '<td>' + esc(u.country) + '</td>' +
      '<td>' + (u.gender
        ? '<span class="chip ' + (/girl|female/i.test(u.gender) ? 'accent' : 'info') + '">' + esc(u.gender) + '</span>'
        : '<span class="muted">—</span>') + '</td>' +
      '<td>' + (u.email ? '<span class="chip ok">email</span>' : '<span class="muted">—</span>') + '</td>' +
      '<td>' + (u.phone ? '<span class="chip ok">phone</span>' : '<span class="muted">—</span>') + '</td>' +
      '<td>' + (u.banned ? '<span class="chip err">banned</span>' : '<span class="chip">active</span>') + '</td>' +
      '</tr>';
  }).join('');

  list.innerHTML =
    '<table class="table"><thead><tr>' +
      '<th><input type="checkbox" style="width:15px;height:15px;" onchange="fansSelectAll(this.checked)"></th>' +
      '<th>user_id</th><th>name</th><th>country</th><th>gender</th><th>email</th><th>phone</th><th>state</th>' +
    '</tr></thead><tbody>' +
    (rows || '<tr><td colspan="8"><div class="empty" style="border:0;">No users match these filters.</div></td></tr>') +
    '</tbody></table>' +
    (matching.length > 300
      ? '<div class="desc small" style="padding:8px 10px;">Showing 300 of ' + matching.length + ' matching — narrow the filters.</div>'
      : '');

  fansUpdateCounts(matching.length);
}

function fansToggle(cb) {
  const id = cb.getAttribute('data-fan');
  if (!id) return;
  if (cb.checked) FANS.selected.add(id);
  else FANS.selected.delete(id);
  fansUpdateCounts(fansMatching().length);
}

function fansSelectMatching() {
  const matching = fansMatching();
  if (!matching.length) { showToast('No users match these filters'); return; }
  const take = FANS.limit > 0 ? matching.slice(0, FANS.limit) : matching;
  take.forEach(u => FANS.selected.add(u.internal));
  fansRender();
  showToast('Selected ' + take.length + ' user(s) matching the filters');
}

function fansSelectAll(on) {
  const matching = fansMatching().slice(0, 300);
  matching.forEach(u => { if (on) FANS.selected.add(u.internal); else FANS.selected.delete(u.internal); });
  fansRender();
}

function fansOut(html) {
  const el = document.getElementById('out_fans');
  if (el) el.innerHTML = html;
}

function fansLine(t) {
  const el = document.getElementById('fans_progress');
  if (el) el.textContent = t;
}

async function fansApply(mode) {
  if (FANS.busy) { showToast('Already running'); return; }
  if (!FANS.selected.size) { showToast('Tick at least one user'); return; }

  const targetRaw = (document.getElementById('fans_target') || {}).value || '';
  const target = await fansResolve(targetRaw);
  if (!target) { fansOut('<div class="status err"><span class="dot"></span>Target user not found</span></div>'); return; }

  const verb = mode === 'follow' ? 'follow' : 'unfollow';
  if (!confirm('Make ' + FANS.selected.size + ' selected user(s) ' + verb + ' target ' + target.pub + ' (id ' + target.internal + ')?')) return;

  FANS.busy = true;
  const ids = [...FANS.selected];
  let ok = 0, already = 0, fail = 0, notFollowing = 0;
  const errors = [];

  for (let i = 0; i < ids.length; i++) {
    const uid = ids[i];
    fansLine(verb + ' ' + (i + 1) + ' / ' + ids.length + '…');
    const res = await fansProxy(mode === 'follow' ? 'follow_user.php' : 'unfollow_user.php', {
      user_id: uid, target_user_id: target.internal,
    });
    const msg = (res.body && res.body.message) || ('HTTP ' + res.status);
    if (/already following/i.test(msg)) already++;
    else if (/not following/i.test(msg)) notFollowing++;
    else if (res.body && res.body.status === 'success') ok++;
    else { fail++; if (errors.length < 3) errors.push(uid + ': ' + msg); }
    if (i % 6 === 5) await new Promise(r => setTimeout(r, 180));
  }

  FANS.busy = false;
  const after = await fansResolve(targetRaw);
  fansLine('');
  fansOut(
    '<div class="status ' + (fail ? 'warn' : 'ok') + '"><span class="dot"></span>' +
      esc(verb) + ' finished — ' + ok + ' done · ' + already + ' already · ' + notFollowing + ' not following · ' + fail + ' failed' +
    '</div>' +
    '<div class="prop-grid" style="margin-top:8px;">' +
      '<div class="prop-item"><div class="prop-k">target</div><div class="prop-v">' + esc(target.pub) + ' (id ' + esc(target.internal) + ')</div></div>' +
      '<div class="prop-item"><div class="prop-k">followers now</div><div class="prop-v">' + esc(String(after ? after.followers : '?')) + '</div></div>' +
      '<div class="prop-item"><div class="prop-k">selected</div><div class="prop-v">' + ids.length + '</div></div>' +
    '</div>' +
    (errors.length ? '<pre style="margin-top:8px;">' + esc(errors.join('\n')) + '</pre>' : '')
  );
}

document.addEventListener('DOMContentLoaded', () => setTimeout(fansMount, 1100));
setTimeout(fansMount, 1400);
