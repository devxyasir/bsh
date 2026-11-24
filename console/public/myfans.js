/* =========================================================================
   Fans of a target — load followers, filter, select (including random N)
   and remove them (unfollow). Read side uses the SQL oracle; removal uses
   unfollow_user.php with no auth.
   ========================================================================= */

const MF = {
  target: null,
  targetPub: '',
  rows: [],
  offset: 0,
  page: 30,
  selected: new Set(),
  loading: false,
};

function mfCard() {
  const el = document.createElement('div');
  el.className = 'card';
  el.id = 'mf_card';
  el.innerHTML =
    '<h3><span class="card-title-left">Fans of a target — inspect &amp; remove</span> <span class="chip err">no auth</span></h3>' +
    '<p class="desc">Loads <code>user_follows</code> for any account, enriches every fan with profile data, ' +
    'then lets you remove them in bulk — including a random N. Removing calls <code>unfollow_user.php</code> ' +
    '(user_id = fan, target_user_id = target).</p>' +
    '<div class="row">' +
      '<div><label>Target user_id</label><input id="mf_target" value="90099450"></div>' +
      '<div><label>Search name / id</label><input id="mf_search" placeholder="filter loaded fans…" oninput="mfRender()"></div>' +
    '</div>' +
    '<div class="row">' +
      '<div><label>Country</label><select id="mf_country" onchange="mfRender()"><option value="">All countries</option></select></div>' +
      '<div><label>Gender</label><select id="mf_gender" onchange="mfRender()">' +
        '<option value="">Any</option><option value="boy">Boy</option><option value="girl">Girl</option><option value="none">Not set</option>' +
      '</select></div>' +
      '<div><label>Min level</label><input id="mf_level" value="0" inputmode="numeric" oninput="mfRender()"></div>' +
      '<div><label>VIP ≥</label><select id="mf_vip" onchange="mfRender()">' +
        '<option value="">Any</option><option value="1">1</option><option value="3">3</option><option value="5">5</option><option value="8">8</option>' +
      '</select></div>' +
    '</div>' +
    '<div class="inline">' +
      '<button onclick="mfLoad(true)">Load fans</button>' +
      '<button class="secondary" onclick="mfMore()">Load 30 more</button>' +
      '<button class="secondary" onclick="mfSelectAll(true)">Select visible</button>' +
      '<button class="secondary" onclick="mfSelectAll(false)">Clear</button>' +
    '</div>' +
    '<div class="inline">' +
      '<input id="mf_random" value="5" inputmode="numeric" style="width:84px;margin:0;">' +
      '<button class="secondary" onclick="mfSelectRandom()">Select random N</button>' +
      '<span id="mf_count" class="muted">not loaded</span>' +
    '</div>' +
    '<div class="inline">' +
      '<button class="danger" onclick="mfRemove()">Remove selected fans</button>' +
      '<span id="mf_progress" class="muted"></span>' +
    '</div>' +
    '<div id="mf_list" class="table-container" style="max-height:400px;">' +
      '<div class="empty" style="border:0;">Load a target to list its fans.</div>' +
    '</div>' +
    '<div class="out" id="out_mf"><span class="log">Ready — load fans, filter, then remove.</span></div>';
  return el;
}

function mfMount() {
  const view = document.getElementById('view_users');
  if (!view || document.getElementById('mf_card')) return;
  let cards = view.querySelector('.cards');
  if (!cards) {
    cards = document.createElement('div');
    cards.className = 'cards';
    cards.style.marginTop = '18px';
    view.appendChild(cards);
  }
  cards.appendChild(mfCard());
  if (typeof buildSubtabs === 'function') setTimeout(() => buildSubtabs(view), 60);
}

async function mfProxy(path, body, method, auth) {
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

async function mfResolve(uid) {
  const r = await mfProxy('get_user_details.php?user_id=' + encodeURIComponent(uid), null, 'GET');
  const u = r.body && r.body.user;
  return u ? {
    internal: String(u.id), pub: String(u.unique_user_id || u.id),
    followers: Number(u.followers_count || 0), name: u.name || '',
  } : null;
}

function mfFansQuery(target, offset) {
  return "(SELECT IFNULL(GROUP_CONCAT(follower_id SEPARATOR 0x2c),'') FROM (" +
    "SELECT follower_id FROM user_follows WHERE following_id=" + Number(target) +
    " ORDER BY follower_id LIMIT " + MF.page + " OFFSET " + offset + ") x)";
}

async function mfLoad(reset) {
  if (MF.loading) return;
  const rawTarget = (document.getElementById('mf_target') || {}).value || '';
  if (!rawTarget) { showToast('Enter a target user id'); return; }

  if (reset) { MF.rows = []; MF.offset = 0; MF.selected.clear(); }

  MF.loading = true;
  const list = document.getElementById('mf_list');
  if (list) list.innerHTML = '<div class="status info"><span class="dot"></span>Resolving target and reading fans…</div>';

  const target = await mfResolve(rawTarget);
  if (!target) {
    MF.loading = false;
    if (list) list.innerHTML = '<div class="empty" style="border:0;">Target user not found.</div>';
    return;
  }
  MF.target = target.internal;
  MF.targetPub = target.pub;

  let raw = '';
  try { raw = await fastExtractFull(mfFansQuery(target.internal, MF.offset), 1600); } catch (e) { raw = ''; }
  const ids = String(raw || '').split(',').map(x => x.trim()).filter(Boolean);

  if (!ids.length) {
    MF.loading = false;
    mfRender();
    if (!MF.rows.length && list) {
      list.innerHTML = '<div class="empty" style="border:0;">' +
        (target.followers ? 'No more fans to load.' : 'This account has no fans.') + '</div>';
    }
    return;
  }

  MF.offset += ids.length;
  const enriched = await mfEnrich(ids);
  MF.rows = MF.rows.concat(enriched);
  MF.loading = false;
  mfBuildCountries();
  mfRender();
}

async function mfEnrich(ids) {
  const out = [];
  const chunk = 6;
  for (let i = 0; i < ids.length; i += chunk) {
    const part = ids.slice(i, i + chunk);
    const done = await Promise.all(part.map(async (id) => {
      try {
        const r = await mfProxy('get_user_details.php?user_id=' + encodeURIComponent(id), null, 'GET');
        const u = r.body && r.body.user;
        if (!u) return null;
        return {
          internal: String(u.id),
          pub: String(u.unique_user_id || u.id),
          name: u.name || u.username || '',
          country: u.country || '',
          gender: (u.gender || '').trim(),
          level: Number(u.sending_level || 0),
          vip: Number(u.vip_level || 0),
          banned: !!Number(u.is_banned),
        };
      } catch (e) { return null; }
    }));
    done.forEach(x => { if (x) out.push(x); });
  }
  return out;
}

function mfBuildCountries() {
  const sel = document.getElementById('mf_country');
  if (!sel) return;
  const counts = {};
  MF.rows.forEach(r => { const c = r.country || 'Unknown'; counts[c] = (counts[c] || 0) + 1; });
  sel.innerHTML = '<option value="">All countries</option>' +
    Object.entries(counts).sort((a, b) => b[1] - a[1])
      .map(([c, n]) => '<option value="' + esc(c) + '">' + esc(c) + ' (' + n + ')</option>').join('');
}

function mfMatching() {
  const q = ((document.getElementById('mf_search') || {}).value || '').toLowerCase().trim();
  const country = (document.getElementById('mf_country') || {}).value || '';
  const gender = (document.getElementById('mf_gender') || {}).value || '';
  const minLevel = Number((document.getElementById('mf_level') || {}).value || 0) || 0;
  const vip = Number((document.getElementById('mf_vip') || {}).value || 0);

  return MF.rows.filter(r => {
    if (country && r.country !== country) return false;
    const g = (r.gender || '').toLowerCase();
    if (gender === 'boy' && !(g === 'boy' || g === 'male' || g === 'm')) return false;
    if (gender === 'girl' && !(g === 'girl' || g === 'female' || g === 'f')) return false;
    if (gender === 'none' && g && g !== 'null') return false;
    if (r.level < minLevel) return false;
    if (vip && r.vip < vip) return false;
    if (q && [r.internal, r.pub, r.name, r.country, r.gender].join(' ').toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}

function mfRender() {
  const list = document.getElementById('mf_list');
  const count = document.getElementById('mf_count');
  if (!list) return;

  const rows = mfMatching();
  if (count) count.textContent = MF.selected.size + ' selected · ' + rows.length + ' matching · ' + MF.rows.length + ' loaded';

  if (!rows.length) {
    list.innerHTML = '<div class="empty" style="border:0;">' +
      (MF.rows.length ? 'No fan matches these filters.' : 'Load a target to list its fans.') + '</div>';
    return;
  }

  const body = rows.map(r => {
    const checked = MF.selected.has(r.internal);
    const g = (r.gender || '').toLowerCase();
    const gChip = g ? '<span class="chip ' + (/girl|female/.test(g) ? 'accent' : 'info') + '">' + esc(r.gender) + '</span>' : '<span class="muted">—</span>';
    return '<tr>' +
      '<td style="width:34px;"><input type="checkbox" style="width:15px;height:15px;" data-mf="' + esc(r.internal) + '"' +
        (checked ? ' checked' : '') + ' onchange="mfToggle(this)"></td>' +
      '<td>' + esc(r.pub) + '</td>' +
      '<td>' + esc(r.name) + '</td>' +
      '<td>' + esc(r.country) + '</td>' +
      '<td>' + gChip + '</td>' +
      '<td>' + Number(r.level).toLocaleString('en-US') + '</td>' +
      '<td>' + (r.vip ? '<span class="chip ok">VIP ' + r.vip + '</span>' : '<span class="muted">—</span>') + '</td>' +
      '<td>' + (r.banned ? '<span class="chip err">banned</span>' : '<span class="chip">active</span>') + '</td>' +
      '</tr>';
  }).join('');

  list.innerHTML =
    '<table class="table"><thead><tr>' +
      '<th><input type="checkbox" style="width:15px;height:15px;" onchange="mfSelectAll(this.checked)"></th>' +
      '<th>user_id</th><th>name</th><th>country</th><th>gender</th><th>level</th><th>vip</th><th>state</th>' +
    '</tr></thead><tbody>' + body + '</tbody></table>';
}

function mfToggle(cb) {
  const id = cb.getAttribute('data-mf');
  if (!id) return;
  if (cb.checked) MF.selected.add(id);
  else MF.selected.delete(id);
  mfRender();
}

function mfSelectAll(on) {
  mfMatching().forEach(r => { if (on) MF.selected.add(r.internal); else MF.selected.delete(r.internal); });
  mfRender();
}

function mfSelectRandom() {
  const n = Math.max(1, Number((document.getElementById('mf_random') || {}).value || 1) | 0);
  const pool = mfMatching().slice();
  if (!pool.length) { showToast('No fan matches the filters'); return; }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
  }
  const take = pool.slice(0, Math.min(n, pool.length));
  take.forEach(r => MF.selected.add(r.internal));
  mfRender();
  showToast('Selected ' + take.length + ' random fan(s) of ' + MF.targetPub);
}

function mfMore() {
  if (!MF.rows.length) { mfLoad(true); return; }
  mfLoad(false);
}

function mfOut(html) {
  const el = document.getElementById('out_mf');
  if (el) el.innerHTML = html;
}

function mfLine(t) {
  const el = document.getElementById('mf_progress');
  if (el) el.textContent = t;
}

async function mfRemove() {
  if (!MF.target) { showToast('Load fans first'); return; }
  if (!MF.selected.size) { showToast('Select at least one fan'); return; }
  const ids = [...MF.selected];
  if (!confirm('Remove ' + ids.length + ' fan(s) from target ' + MF.targetPub + '? This unfollows them.')) return;

  let ok = 0, fail = 0, notFollowing = 0;
  const errors = [];
  for (let i = 0; i < ids.length; i++) {
    mfLine('removing ' + (i + 1) + ' / ' + ids.length + '…');
    const r = await mfProxy('unfollow_user.php', { user_id: ids[i], target_user_id: MF.target });
    const msg = (r.body && r.body.message) || ('HTTP ' + r.status);
    if (/not following/i.test(msg)) notFollowing++;
    else if (r.body && r.body.status === 'success') ok++;
    else { fail++; if (errors.length < 3) errors.push(ids[i] + ': ' + msg); }
    if (i % 6 === 5) await new Promise(res => setTimeout(res, 180));
  }

  mfLine('');
  const removed = new Set(ids);
  MF.rows = MF.rows.filter(r => !removed.has(r.internal));
  MF.selected.clear();

  const info = await mfResolve(MF.targetPub);
  mfRender();
  mfOut(
    '<div class="status ' + (fail ? 'warn' : 'ok') + '"><span class="dot"></span>' +
      'removed ' + ok + ' · not following ' + notFollowing + ' · failed ' + fail +
      ' — target now has ' + (info ? info.followers : '?') + ' fans' +
    '</div>' +
    (errors.length ? '<pre style="margin-top:8px;">' + esc(errors.join('\n')) + '</pre>' : '')
  );
}

document.addEventListener('DOMContentLoaded', () => setTimeout(mfMount, 1500));
setTimeout(mfMount, 1800);
