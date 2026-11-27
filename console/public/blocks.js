/* ============================================================
   Block / Unblock tool
   - block_unblock_user.php is a NO-AUTH TOGGLE.
   - It uses the internal users.id, not the public/unique id.
   - get_chat_user_status.php reports blocked_by_me / blocked_me.
   The UI checks state first so Block/Unblock never invert by accident.
   ============================================================ */

const BLK = { actor: null, target: null, status: null, busy: false };

function blkBox(label, value, color) {
  return '<div class="stat-box"><div class="stat-label">' + esc(label) + '</div>' +
    '<div class="stat-value"' + (color ? ' style="color:' + color + '"' : '') + '>' + esc(value) + '</div></div>';
}

function blkOut(html, isError) {
  const el = document.getElementById('blk_out');
  if (!el) return;
  el.innerHTML = html ? '<div class="desc"' + (isError ? ' style="color:#94413A"' : '') + '>' + html + '</div>' : '';
}

function blkInput(id) {
  const el = document.getElementById(id);
  return el ? el.value.trim() : '';
}

async function blkResolve(raw, label) {
  const id = String(raw || '').trim();
  if (!/^\d{3,}$/.test(id)) throw new Error(label + ': enter a numeric user id.');
  const r = await req('GET', 'get_user_details.php?user_id=' + encodeURIComponent(id), { auth: 'none' });
  const b = r.body || {};
  if (r.status !== 200 || b.status !== 'success' || !b.user || !b.user.id) {
    const msg = b.message || ('Could not resolve ' + label + ' ' + id + '.');
    throw new Error(msg);
  }
  return {
    internal: String(b.user.id),
    publicId: String(b.user.unique_user_id || b.user.new_id || id),
    name: b.user.name || b.user.username || '',
  };
}

async function blkStatus(actor, target) {
  const r = await req('GET',
    'get_chat_user_status.php?user_id=' + encodeURIComponent(actor) +
    '&blocked_user_id=' + encodeURIComponent(target), { auth: 'none' });
  const b = r.body || {};
  if (r.status !== 200 || b.status !== 'success' || !b.data) {
    throw new Error(b.message || 'Could not read block status.');
  }
  return b.data;
}

async function blkToggle(actor, target) {
  const r = await req('GET',
    'block_unblock_user.php?user_id=' + encodeURIComponent(actor) +
    '&blocked_user_id=' + encodeURIComponent(target), { auth: 'none' });
  const b = r.body || {};
  if (r.status !== 200 || b.status !== 'success') {
    throw new Error(b.message || 'The block/unblock call failed.');
  }
  return b;
}

function blkRenderStatus(both) {
  const out = document.getElementById('blk_status');
  if (!out) return;
  if (!both) {
    out.innerHTML = '<div class="desc">Enter both IDs and check the status.</div>';
    return;
  }
  const s = BLK.status || {};
  const a = BLK.actor || {};
  const t = BLK.target || {};
  out.innerHTML =
    '<div class="stat-grid">' +
    blkBox('Actor', (a.name || '?') + ' · internal ' + a.internal + (a.publicId !== a.internal ? ' · public ' + a.publicId : '')) +
    blkBox('Target', (t.name || '?') + ' · internal ' + t.internal + (t.publicId !== t.internal ? ' · public ' + t.publicId : '')) +
    blkBox('Actor blocked target', s.blocked_by_me ? 'Yes' : 'No', s.blocked_by_me ? '#94413A' : '#3A6247') +
    blkBox('Target blocked actor', s.blocked_me ? 'Yes' : 'No', s.blocked_me ? '#94413A' : '#3A6247') +
    '</div>' +
    '<p class="desc small">is_blocked: ' + (s.is_blocked ? 'yes' : 'no') +
    (s.blocked_at ? ' · blocked_at: ' + esc(s.blocked_at) : '') + '</p>';
}

async function blkCheck(silent) {
  if (BLK.busy) return;
  BLK.busy = true;
  const btn = document.getElementById('blk_check');
  if (btn && !silent) { btn.disabled = true; btn.textContent = 'Checking…'; }
  const out = document.getElementById('blk_status');
  if (out && !silent) out.innerHTML = '<div class="desc">Resolving users…</div>';
  try {
    const [a, t] = await Promise.all([
      blkResolve(blkInput('blk_actor'), 'Actor'),
      blkResolve(blkInput('blk_target'), 'Target'),
    ]);
    if (a.internal === t.internal) throw new Error('Actor and target resolve to the same user.');
    BLK.actor = a;
    BLK.target = t;
    BLK.status = await blkStatus(a.internal, t.internal);
    blkRenderStatus(true);
    if (!silent) blkOut('');
  } catch (e) {
    BLK.actor = BLK.target = BLK.status = null;
    if (out) out.innerHTML = '<div class="desc" style="color:#94413A">' + esc(e.message || String(e)) + '</div>';
    if (!silent) blkOut('');
  } finally {
    BLK.busy = false;
    if (btn && !silent) { btn.disabled = false; btn.textContent = 'Check status'; }
  }
}

async function blkDo(action) {
  // Always re-read the live state: the toggle endpoint must never act on a
  // cached "blocked" value that changed since the last check.
  await blkCheck(true);
  if (!BLK.status) return;
  const a = BLK.actor, t = BLK.target, s = BLK.status;
  if (action === 'block' && s.blocked_by_me) {
    blkOut('Already blocked: ' + esc(a.name || a.internal) + ' already blocks ' + esc(t.name || t.internal) + '. Nothing sent.');
    return;
  }
  if (action === 'unblock' && !s.blocked_by_me) {
    blkOut('Not blocked: ' + esc(a.name || a.internal) + ' does not block ' + esc(t.name || t.internal) + '. Nothing sent.');
    return;
  }
  const verb = action === 'block' ? 'Block' : 'Unblock';
  if (!confirm(verb + ' ' + (t.name || t.internal) + ' ' +
      (action === 'block' ? 'from' : 'for') + ' ' + (a.name || a.internal) + '?\n\n' +
      'This writes the block relation on the live server.')) return;
  try {
    const res = await blkToggle(a.internal, t.internal);
    const d = res.data || {};
    blkOut('<b>' + esc(res.message || verb + 'ed') + '</b><br>action: <code>' + esc(d.action || '') +
      '</code> · is_blocked: ' + esc(String(d.is_blocked)) +
      (d.blocked_at ? ' · blocked_at: ' + esc(d.blocked_at) : ''));
    await blkCheck(true);
  } catch (e) {
    blkOut(esc(e.message || String(e)), true);
  }
}

async function blkBoth() {
  if (!BLK.status) { await blkCheck(); if (!BLK.status) return; }
  const a = BLK.actor, t = BLK.target, s = BLK.status;
  if (!s.blocked_by_me && !s.blocked_me) {
    blkOut('No block exists in either direction. Nothing sent.');
    return;
  }
  const dirs = [];
  if (s.blocked_by_me) dirs.push(a.name + ' → ' + t.name);
  if (s.blocked_me) dirs.push(t.name + ' → ' + a.name);
  if (!confirm('Remove every block between these two users?\n\n' + dirs.join('\n') +
      '\n\nThis toggles each existing direction on the live server.')) return;
  try {
    const done = [];
    if (s.blocked_by_me) {
      const r = await blkToggle(a.internal, t.internal);
      done.push((r.data && r.data.action) || 'actor→target');
    }
    if (s.blocked_me) {
      const r = await blkToggle(t.internal, a.internal);
      done.push((r.data && r.data.action) || 'target→actor');
    }
    blkOut('<b>Unblock both directions done.</b><br>' + done.map(esc).join(' · '));
    await blkCheck(true);
  } catch (e) {
    blkOut(esc(e.message || String(e)), true);
  }
}

function blkSwap() {
  const a = document.getElementById('blk_actor');
  const t = document.getElementById('blk_target');
  if (!a || !t) return;
  const v = a.value;
  a.value = t.value;
  t.value = v;
  BLK.actor = BLK.target = BLK.status = null;
  blkRenderStatus(false);
  blkOut('');
}

function openBlockTool(actor, target) {
  const a = document.getElementById('blk_actor');
  const t = document.getElementById('blk_target');
  if (a && actor) a.value = actor;
  if (t && target) t.value = target;
  switchTab('blocks');
  setTimeout(() => { if (a && a.value && t && t.value) blkCheck(); }, 120);
}

function blocksView() {
  return `
  <div class="view" id="view_blocks">
    <h2>Block / Unblock — on behalf of any user</h2>
    <p class="sub"><code>block_unblock_user.php</code> is a <b>no-auth toggle</b>: it blocks an unblocked pair and unblocks a blocked pair.
    This tool checks <code>get_chat_user_status.php</code> first, so the action you pick does what it says. The write endpoint uses the
    internal <code>users.id</code>; public IDs are resolved through <code>get_user_details.php</code>.</p>

    <section class="card">
      <h3><span class="card-title-left">Pair</span> <span class="chip err">write · live</span></h3>
      <p class="desc">Actor is the user whose block list is changed; target is the other user. To remove a block the target placed on the actor,
      swap the pair (or use <b>Unblock both</b>).</p>
      <div class="row">
        <div><label for="blk_actor">Actor (on behalf of)</label><input id="blk_actor" placeholder="internal id or public id" inputmode="numeric"></div>
        <div><label for="blk_target">Target (blocked user)</label><input id="blk_target" placeholder="internal id or public id" inputmode="numeric"></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
        <button id="blk_check" onclick="blkCheck()">Check status</button>
        <button class="secondary" onclick="blkSwap()">Swap</button>
      </div>
      <div id="blk_status" class="out" style="margin-top:10px">Enter both IDs and check the status.</div>
    </section>

    <section class="card" style="margin-top:12px;">
      <h3><span class="card-title-left">Actions</span> <span class="chip warn">toggle guarded by status</span></h3>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="danger" onclick="blkDo('block')">Block target from actor</button>
        <button onclick="blkDo('unblock')">Unblock target for actor</button>
        <button class="secondary" onclick="blkBoth()">Unblock both directions</button>
      </div>
      <div id="blk_out" class="out" style="margin-top:10px"></div>
    </section>
  </div>`;
}

function blocksMount() {
  if (document.getElementById('view_blocks')) return;
  const bar = document.getElementById('tabbar');
  const views = document.getElementById('views');
  if (!bar || !views || !document.getElementById('view_sql')) return;
  views.insertAdjacentHTML('beforeend', blocksView());
  const b = document.createElement('button');
  b.className = 'tab';
  b.dataset.tab = 'blocks';
  b.textContent = 'Blocks';
  b.onclick = () => switchTab('blocks');
  bar.appendChild(b);
  const direct = location.pathname.replace(/\/+$/, '') === '/blocks' ||
    location.hash === '#blocks' ||
    new URLSearchParams(location.search).get('tab') === 'blocks';
  if (direct) {
    const activate = () => {
      if (typeof switchTab === 'function') switchTab('blocks');
      if (typeof navSetActive === 'function') navSetActive('blocks');
    };
    setTimeout(activate, 1600);
    setTimeout(activate, 2800);
  }
}

document.addEventListener('DOMContentLoaded', () => setTimeout(blocksMount, 130));
setTimeout(blocksMount, 660);
