/* ============================================================
   Gift creator — upload a custom image + MP4/SVGA animation and
   create it in the live gift store through add_gift.php.
   Inserted as its own card in the Gifts & Live view.
   ============================================================ */

const GC = {
  gifts: [],
  loading: false,
  imageUrl: '',
  animUrl: '',
  editing: null,
};

function gcVal(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '').trim() : '';
}

function gcFile(id) {
  const el = document.getElementById(id);
  return el && el.files && el.files[0] ? el.files[0] : null;
}

function gcSize(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function gcPrice(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('en-US') : String(value || '');
}

function gcStatus(kind, html) {
  const el = document.getElementById('out_gc_result');
  if (el) el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}

function gcView() {
  const cats = ['special', 'normal', 'lucky', 'tiktok', 'cp', 'country', 'event'];
  const catOptions = cats.map(c => '<option value="' + c + '"' + (c === 'special' ? ' selected' : '') + '>' + c + '</option>').join('');
  const editCatOptions = cats.map(c => '<option value="' + c + '">' + c + '</option>').join('');
  const filterOptions = ['all'].concat(cats).map(c => '<option value="' + c + '">' + c + '</option>').join('');
  return `
  <div class="card" id="gift_creator_card">
    <h3><span class="card-title-left">Create a special gift</span> <span class="chip err">upload · live write</span></h3>
    <p class="desc">Uploads to <code>add_gift.php</code> (no auth). The image is the store thumbnail; the animation
    is an <b>MP4</b> or <b>SVGA</b> played in the room. Name must be unique. The endpoint always creates the gift
    as active; delete it from the list below to remove it.</p>

    <div class="row">
      <div><label>Gift name</label><input id="gc_name" placeholder="My special gift"></div>
      <div><label>Price (gold)</label><input id="gc_price" type="number" min="1" step="1" value="100000"></div>
    </div>
    <div class="row">
      <div><label>Category</label><select id="gc_category">${catOptions}</select></div>
      <div><label>Description (optional)</label><input id="gc_desc" placeholder="Shown in the gift details"></div>
    </div>
    <div class="row">
      <div><label>Gift image (JPG / PNG / WebP)</label><input id="gc_image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onchange="gcPreview()"></div>
      <div><label>Animation (MP4 or SVGA)</label><input id="gc_anim" type="file" accept="video/mp4,.mp4,.svga" onchange="gcPreview()"></div>
    </div>

    <div id="gc_preview" class="out"><span class="desc">No files selected.</span></div>

    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button onclick="gcCreate()">Create gift</button>
      <button class="secondary" onclick="gcPreview()">Refresh preview</button>
      <button class="secondary" onclick="gcReset()">Reset form</button>
    </div>
    ${outH('gc_result')}

    <hr>
    <h3><span class="card-title-left">Gift catalogue</span> <span class="chip info">get_all_gifts.php</span></h3>
    <div class="row">
      <div><label>Search</label><input id="gc_search" placeholder="name or id" oninput="gcRenderList()"></div>
      <div><label>Category</label><select id="gc_filter" onchange="gcRenderList()">${filterOptions}</select></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
      <button class="secondary" onclick="gcLoad(true)">Reload catalogue</button>
      <span class="desc small" id="gc_count"></span>
    </div>
    <div id="gc_list" class="out"><span class="log">Loading gifts.</span></div>

    <div id="gc_edit_box" style="display:none;margin-top:16px;border-top:1px solid var(--border);padding-top:14px;">
      <h3><span class="card-title-left">Edit gift <span id="gce_id_label"></span></span> <span class="chip warn">live update</span></h3>
      <p class="desc">ID and active state cannot be changed by <code>update_gift.php</code>. Name, price, category,
      description and image can be edited. Leave a file empty to keep the current one.</p>
      <div class="row">
        <div><label>Name</label><input id="gce_name"></div>
        <div><label>Price (gold)</label><input id="gce_price" type="number" min="1" step="1"></div>
      </div>
      <div class="row">
        <div><label>Category</label><select id="gce_category">${editCatOptions}</select></div>
        <div><label>Description</label><input id="gce_desc"></div>
      </div>
      <div class="row">
        <div><label>Replace image (optional)</label><input id="gce_image" type="file" accept="image/jpeg,image/png,image/webp,image/gif"></div>
        <div><label>Replace MP4 (optional)</label><input id="gce_anim" type="file" accept="video/mp4,.mp4"></div>
      </div>
      <p class="desc small"><b>MP4 replacement caveat:</b> the update endpoint changes <code>gift_video</code> but
      leaves <code>gift_file</code> on the old file. If the app still plays the old animation after saving, delete and
      recreate the gift so both fields match. SVGA replacement is not supported by this endpoint.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button onclick="gcSaveEdit()">Save changes</button>
        <button class="secondary" onclick="gcCancelEdit()">Cancel</button>
      </div>
      ${outH('gc_edit')}
    </div>
  </div>`;
}

/* ---------- preview ---------- */

function gcPreview() {
  const out = document.getElementById('gc_preview');
  if (!out) return;
  const img = gcFile('gc_image');
  const anim = gcFile('gc_anim');
  if (GC.imageUrl) URL.revokeObjectURL(GC.imageUrl);
  if (GC.animUrl) URL.revokeObjectURL(GC.animUrl);
  GC.imageUrl = img ? URL.createObjectURL(img) : '';
  GC.animUrl = anim ? URL.createObjectURL(anim) : '';

  let html = '';
  if (img) {
    html += '<div style="display:inline-block;margin:0 12px 8px 0;vertical-align:top;">' +
      '<img src="' + GC.imageUrl + '" alt="Gift image preview" style="max-width:150px;max-height:150px;border-radius:10px;">' +
      '<div class="desc small">' + esc(img.name) + ' · ' + gcSize(img.size) + '</div></div>';
  }
  if (anim) {
    const isVideo = /^video\//.test(anim.type) || /\.(mp4|webm|mov)$/i.test(anim.name);
    html += '<div style="display:inline-block;vertical-align:top;">';
    html += isVideo
      ? '<video src="' + GC.animUrl + '" controls muted loop playsinline style="max-width:280px;max-height:190px;border-radius:10px;"></video>'
      : '<div class="status info" style="margin:0;"><span class="dot"></span>SVGA animation — browser preview is not available; the app plays it.</div>';
    html += '<div class="desc small">' + esc(anim.name) + ' · ' + gcSize(anim.size) + '</div></div>';
  }
  out.innerHTML = html || '<span class="desc">No files selected.</span>';
}

/* ---------- create ---------- */

async function gcCreate() {
  const name = gcVal('gc_name');
  const price = Number(gcVal('gc_price'));
  const category = gcVal('gc_category') || 'special';
  const description = gcVal('gc_desc');
  const image = gcFile('gc_image');
  const anim = gcFile('gc_anim');

  if (!name) return gcStatus('err', 'Enter a gift name.');
  if (!Number.isFinite(price) || price <= 0) return gcStatus('err', 'Enter a price greater than 0.');
  if (!image) return gcStatus('err', 'Choose a gift image.');
  if (!anim) return gcStatus('err', 'Choose an MP4 or SVGA animation.');
  if (!/^image\//.test(image.type) && !/\.(jpe?g|png|webp|gif)$/i.test(image.name)) {
    return gcStatus('err', 'The image must be JPG, PNG, WebP or GIF.');
  }
  if (!/\.(mp4|webm|mov|svga)$/i.test(anim.name)) {
    return gcStatus('err', 'The animation must be .mp4, .webm, .mov or .svga.');
  }
  if (!confirm('Create gift "' + name + '" for ' + gcPrice(price) + ' gold?\n\nThis writes to the live gift store. Continue?')) return;

  const fd = new FormData();
  fd.append('gift_name', name);
  fd.append('gift_price', String(price));
  fd.append('category', category);
  fd.append('coin_type', 'gold');
  fd.append('description', description);
  fd.append('image', image);
  fd.append('animation_file', anim);

  gcStatus('info', 'Uploading image and animation…');
  try {
    const r = await fetch('/api/gift/create', { method: 'POST', body: fd });
    const text = await r.text();
    let d;
    try { d = JSON.parse(text); } catch { d = { message: text }; }
    if (!r.ok || d.status === 'error') throw new Error(d.message || ('HTTP ' + r.status));

    const g = d.data || {};
    const hasImage = !!(g.gift_image || g.gift_image_url);
    const hasAnim = !!(g.gift_video || g.gift_video_url || g.gift_svg || g.gift_svg_url);
    if (!hasImage || !hasAnim) {
      let cleaned = false;
      if (g.id) {
        try {
          const del = await fetch('/api/gift/delete', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ gift_id: g.id }),
          });
          cleaned = del.ok;
        } catch (e) {}
      }
      throw new Error('The server created the gift row but did not store the media' +
        (g.id ? ' (likely an upload size/type limit). ' + (cleaned ? 'Blank gift #' + g.id + ' was deleted; ' : 'Delete #' + g.id + ' and ') : '. ') +
        'use a smaller MP4/SVGA and retry.');
    }
    gcStatus('ok',
      'Gift <b>' + esc(g.gift_name || name) + '</b> created as #' + esc(g.id) + ' · ' +
      gcPrice(g.gift_price || price) + ' gold · ' + esc(g.file_type || category) +
      (g.gift_image_url ? '<br><a href="' + esc(g.gift_image_url) + '" target="_blank" rel="noopener">image</a>' : '') +
      (g.gift_video_url ? ' · <a href="' + esc(g.gift_video_url) + '" target="_blank" rel="noopener">video</a>' : '') +
      (g.gift_svg_url ? ' · <a href="' + esc(g.gift_svg_url) + '" target="_blank" rel="noopener">svga</a>' : ''));
    showToast('Gift created: ' + (g.gift_name || name));
    gcReset(true);
    gcLoad(true);
  } catch (e) {
    gcStatus('err', 'Create failed: ' + esc(e.message || String(e)));
    showToast('Gift create failed');
  }
}

function gcReset(quiet) {
  ['gc_name', 'gc_desc'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  const price = document.getElementById('gc_price');
  if (price) price.value = '100000';
  const cat = document.getElementById('gc_category');
  if (cat) cat.value = 'special';
  ['gc_image', 'gc_anim'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  if (GC.imageUrl) URL.revokeObjectURL(GC.imageUrl);
  if (GC.animUrl) URL.revokeObjectURL(GC.animUrl);
  GC.imageUrl = '';
  GC.animUrl = '';
  const preview = document.getElementById('gc_preview');
  if (preview) preview.innerHTML = '<span class="desc">No files selected.</span>';
  if (!quiet) gcStatus('info', 'Form reset.');
}

/* ---------- catalogue ---------- */

async function gcLoad(force) {
  const box = document.getElementById('gc_list');
  if (!box || GC.loading) return;
  GC.loading = true;
  box.innerHTML = '<span class="log">Loading gifts.</span>';
  try {
    const r = await fetch('/api/gift/catalog?limit=300');
    const d = await r.json();
    const data = d.data || d || {};
    GC.gifts = Array.isArray(data.gifts) ? data.gifts : [];
    gcRenderList();
  } catch (e) {
    box.innerHTML = '<div class="status err"><span class="dot"></span>' + esc(e.message) + '</div>';
  } finally {
    GC.loading = false;
  }
}

function gcRenderList() {
  const box = document.getElementById('gc_list');
  if (!box) return;
  const term = gcVal('gc_search').toLowerCase();
  const cat = gcVal('gc_filter') || 'all';
  const rows = GC.gifts.filter(g => {
    if (cat !== 'all' && String(g.category) !== cat) return false;
    if (!term) return true;
    return String(g.id) === term || String(g.gift_name || '').toLowerCase().includes(term);
  });

  const count = document.getElementById('gc_count');
  if (count) count.textContent = rows.length + ' of ' + GC.gifts.length + ' gifts';

  if (!rows.length) {
    box.innerHTML = '<span class="desc">No gifts match this filter.</span>';
    return;
  }

  box.innerHTML = '<div class="table-container" style="max-height:430px">' +
    '<table class="table"><thead><tr><th>Image</th><th>Gift</th><th>Price</th><th>Category</th><th>Type</th><th></th></tr></thead><tbody>' +
    rows.map(g => {
      const thumb = g.gift_image_url
        ? '<img src="' + esc(g.gift_image_url) + '" alt="" loading="lazy" style="width:46px;height:46px;object-fit:cover;border-radius:8px;">'
        : '<span class="desc">none</span>';
      return '<tr>' +
        '<td>' + thumb + '</td>' +
        '<td><b>' + esc(g.gift_name) + '</b><div class="desc small">#' + esc(g.id) +
          (g.description ? ' · ' + esc(g.description) : '') + '</div></td>' +
        '<td>' + esc(gcPrice(g.gift_price)) + ' <span class="desc small">gold</span></td>' +
        '<td>' + esc(g.category) + '</td>' +
        '<td>' + (g.file_type ? '<span class="chip info">' + esc(g.file_type) + '</span>' : '<span class="desc">image</span>') +
          (g.is_active ? '' : ' <span class="chip warn">inactive</span>') + '</td>' +
        '<td style="white-space:nowrap"><button class="secondary" onclick="gcEdit(' + Number(g.id) + ')">Edit</button> ' +
          '<button class="secondary" onclick="gcDelete(' + Number(g.id) + ')">Delete</button></td>' +
        '</tr>';
    }).join('') + '</tbody></table></div>';
}

/* ---------- edit an existing gift ---------- */

function gcEditStatus(kind, html) {
  const el = document.getElementById('out_gc_edit');
  if (el) el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}

function gcEdit(id) {
  const g = GC.gifts.find(x => Number(x.id) === Number(id));
  if (!g) { showToast('Gift not found'); return; }
  GC.editing = Number(g.id);
  const set = (elId, value) => {
    const el = document.getElementById(elId);
    if (el) el.value = value;
  };
  set('gce_name', g.gift_name || '');
  set('gce_price', String(Number(g.gift_price) || 1));
  set('gce_category', g.category || 'special');
  set('gce_desc', g.description || '');
  const label = document.getElementById('gce_id_label');
  if (label) label.textContent = '#' + g.id;
  ['gce_image', 'gce_anim'].forEach(elId => set(elId, ''));
  const box = document.getElementById('gc_edit_box');
  if (box) {
    box.style.display = 'block';
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  gcEditStatus('info', 'Editing gift #' + esc(g.id) + '. Active: ' + (g.is_active ? 'yes' : 'no') +
    ' (cannot be changed here). ID is read-only.');
}

function gcCancelEdit() {
  GC.editing = null;
  const box = document.getElementById('gc_edit_box');
  if (box) box.style.display = 'none';
  gcEditStatus('info', 'Edit cancelled.');
}

async function gcSaveEdit() {
  const id = GC.editing;
  if (!id) { showToast('Select a gift to edit'); return; }
  const g = GC.gifts.find(x => Number(x.id) === Number(id));
  if (!g) { showToast('Gift no longer in the catalogue'); return; }
  const name = gcVal('gce_name');
  const price = Number(gcVal('gce_price'));
  const category = gcVal('gce_category') || 'special';
  const description = gcVal('gce_desc');
  const image = gcFile('gce_image');
  const anim = gcFile('gce_anim');

  if (!name) return gcEditStatus('err', 'Gift name is required.');
  if (!Number.isFinite(price) || price <= 0) return gcEditStatus('err', 'Price must be greater than 0.');
  if (image && !/^image\//.test(image.type) && !/\.(jpe?g|png|webp|gif)$/i.test(image.name)) {
    return gcEditStatus('err', 'Image must be JPG, PNG, WebP or GIF.');
  }
  if (anim) {
    if (/\.svga$/i.test(anim.name)) {
      return gcEditStatus('err', 'SVGA replacement is not supported by update_gift.php. Delete and recreate the gift.');
    }
    if (!/\.(mp4|webm|mov)$/i.test(anim.name)) {
      return gcEditStatus('err', 'Animation replacement must be MP4, WebM or MOV.');
    }
  }
  if (!confirm('Update gift #' + id + ' "' + name + '"?\n\nThis writes to the live gift store. Continue?')) return;

  const fd = new FormData();
  fd.append('gift_id', String(id));
  fd.append('gift_name', name);
  fd.append('gift_price', String(price));
  fd.append('category', category);
  fd.append('coin_type', 'gold');
  fd.append('description', description);
  if (image) fd.append('image', image);
  if (anim) fd.append('video_file', anim);

  gcEditStatus('info', 'Saving gift #' + id + '…');
  try {
    const r = await fetch('/api/gift/update', { method: 'POST', body: fd });
    const text = await r.text();
    let d;
    try { d = JSON.parse(text); } catch { d = { message: text }; }
    if (!r.ok || d.status === 'error') throw new Error(d.message || ('HTTP ' + r.status));
    const out = d.data || {};
    const mismatch = anim && out.gift_video && out.gift_file && out.gift_video !== out.gift_file;
    const statusKind = mismatch ? 'warn' : 'ok';
    const statusHtml = mismatch
      ? 'Gift #' + esc(id) + ' updated, but <code>gift_file</code> still points to the old animation. ' +
        'If the app keeps playing the old video, delete and recreate the gift so both fields match.'
      : 'Gift #' + esc(id) + ' updated · ' + esc(out.gift_name || name) + ' · ' +
        esc(gcPrice(out.gift_price || price)) + ' gold · ' + esc(out.category || category);
    showToast('Gift updated');
    await gcLoad(true);
    gcEdit(id);
    gcEditStatus(statusKind, statusHtml);
  } catch (e) {
    gcEditStatus('err', 'Update failed: ' + esc(e.message || String(e)));
    showToast('Gift update failed');
  }
}

async function gcDelete(id) {
  const g = GC.gifts.find(x => Number(x.id) === Number(id));
  if (!g) return;
  if (!confirm('Delete gift "' + g.gift_name + '" (#' + g.id + ')?\n\nThis removes it from the live gift store. Uploaded files stay on the server. Continue?')) return;
  gcStatus('info', 'Deleting gift #' + g.id + '…');
  try {
    const r = await fetch('/api/gift/delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ gift_id: g.id }),
    });
    const text = await r.text();
    let d;
    try { d = JSON.parse(text); } catch { d = { message: text }; }
    if (!r.ok || d.status === 'error') throw new Error(d.message || ('HTTP ' + r.status));
    if (GC.editing === Number(g.id)) gcCancelEdit();
    gcStatus('ok', 'Gift #' + esc(g.id) + ' deleted.');
    showToast('Gift deleted');
    gcLoad(true);
  } catch (e) {
    gcStatus('err', 'Delete failed: ' + esc(e.message || String(e)));
    showToast('Gift delete failed');
  }
}

/* ---------- mount into Gifts & Live ---------- */

(function () {
  function targetCards() {
    const gifts = document.getElementById('view_gifts');
    const cards = gifts && gifts.querySelector('.cards');
    if (cards) return cards;
    const ws = document.getElementById('view_giftws');
    return ws && ws.querySelector('.cards');
  }

  function mount() {
    const cards = targetCards();
    if (!cards) return false;
    const existing = document.getElementById('gift_creator_card');
    if (existing) {
      // reorg.js may have created the Gifts view after this card mounted.
      if (existing.parentElement !== cards) cards.appendChild(existing);
      return true;
    }
    cards.insertAdjacentHTML('beforeend', gcView());
    if (typeof buildAllSubtabs === 'function') setTimeout(buildAllSubtabs, 60);
    gcPreview();
    gcLoad();
    return true;
  }

  let tries = 0;
  const timer = setInterval(() => {
    if (mount() || ++tries > 300) clearInterval(timer);
  }, 200);

  const views = document.getElementById('views');
  if (views) {
    new MutationObserver(() => {
      if (!document.getElementById('gift_creator_card')) mount();
    }).observe(views, { childList: true, subtree: true });
  }
})();
