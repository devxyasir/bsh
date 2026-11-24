/* =========================================================================
   Searchable pickers — mall items and gifts
   Renders into any `.combo[data-combo="mall|gifts"]` block; the chosen id is
   written to the block's hidden input so existing handlers keep working.
   ========================================================================= */

/* ---------- persistent catalogue cache (mall + gifts) ---------- */

// Cache is namespaced per target domain so switching domains never shows another
// install's catalogue.
function catalogHost() {
  const base = String(window.APP_BASE || '');
  const host = base.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return host || 'default';
}

function catalogKey(kind) {
  return 'bsCatalog:' + catalogHost() + ':' + kind + ':v1';
}

function catalogRead(kind) {
  try {
    const raw = localStorage.getItem(catalogKey(kind));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !Array.isArray(obj.rows) || !obj.rows.length) return null;
    return obj;
  } catch (e) { return null; }
}

function catalogRows(kind) {
  const c = catalogRead(kind);
  return c ? c.rows : null;
}

function catalogSave(kind, rows) {
  if (!rows || !rows.length) return;
  try { localStorage.setItem(catalogKey(kind), JSON.stringify({ ts: Date.now(), rows })); } catch (e) {}
}

function catalogAge(kind) {
  const c = catalogRead(kind);
  if (!c) return '';
  const mins = Math.max(0, Math.round((Date.now() - c.ts) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + ' min ago';
  const hours = Math.round(mins / 60);
  if (hours < 48) return hours + ' h ago';
  return Math.round(hours / 24) + ' d ago';
}

// Drop the in-memory copy so open pickers read the refreshed cache next time.
function catalogInvalidate(kind) {
  document.querySelectorAll('.combo[data-combo="' + kind + '"]').forEach(root => {
    if (root._combo) { root._combo.items = null; root._combo.loading = false; root._combo.selected = null; }
  });
}

async function catalogGetJson(path, auth) {
  const r = await fetch('/api/proxy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path, method: 'GET', auth: auth }),
  });
  try { return await r.json(); } catch (e) { return null; }
}

async function catalogFetchMall() {
  const tries = ['', '&admin_id=3', '&admin_id=1'];
  for (const suffix of tries) {
    const d = await catalogGetJson('mall_management.php?action=get_all_items&limit=400' + suffix, 'static');
    const data = (d && d.data) || {};
    const rows = data.mall_items || data.items || (Array.isArray(data) ? data : []);
    if (rows && rows.length) return rows;
  }
  return [];
}

async function catalogFetchGifts() {
  const d = await catalogGetJson('get_all_gifts.php?limit=300', 'none');
  const data = (d && d.data) || {};
  return data.gifts || [];
}

function comboFmtNum(n) {
  const v = Number(n);
  return isNaN(v) ? '' : v.toLocaleString('en-US');
}

function comboAbs(u) {
  const s = String(u || '');
  if (!s) return '';
  if (/^(https?:)?\/\//i.test(s) || s.startsWith('data:')) return s;
  const base = String(window.APP_BASE || '').replace(/\/$/, '');
  return base ? base + '/' + s.replace(/^\/+/, '') : s;
}

function comboState(root) {
  if (!root) return null;
  if (!root._combo) {
    root._combo = {
      key: root.dataset.combo,
      items: null,
      filtered: [],
      active: -1,
      selected: null,
      loading: false,
    };
  }
  return root._combo;
}

function comboParts(root) {
  return {
    input: root.querySelector('.combo-input'),
    hidden: root.querySelector('input[type="hidden"]'),
    list: root.querySelector('.combo-list'),
    picked: root.querySelector('[data-picked]'),
  };
}

async function comboFetch(key) {
  const cached = catalogRows(key);
  if (cached && cached.length) return comboNormalize(key, cached);

  const rows = key === 'mall' ? await catalogFetchMall() : await catalogFetchGifts();
  if (rows && rows.length) catalogSave(key, rows);
  return comboNormalize(key, rows || []);
}

function comboNormalize(key, rows) {
  return rows.map(x => key === 'mall'
    ? {
        id: x.id,
        name: x.item_name || x.name || ('Item ' + x.id),
        meta: [x.category, x.price_7_days ? '7d ' + comboFmtNum(x.price_7_days) : ''].filter(Boolean).join(' · '),
        thumb: comboAbs(x.image_url || x.svga_url || ''),
      }
    : {
        id: x.id,
        name: x.gift_name || ('Gift ' + x.id),
        meta: [x.coin_type, x.gift_price ? comboFmtNum(x.gift_price) : '', x.category].filter(Boolean).join(' · '),
        thumb: comboAbs(x.gift_image || x.gift_image_url || ''),
      });
}

function comboRender(root, query) {
  const st = comboState(root);
  const parts = comboParts(root);
  if (!parts.list) return;

  const q = String(query == null ? parts.input.value : query).trim().toLowerCase();
  const items = st.items || [];
  const filtered = !q ? items : items.filter(it =>
    String(it.id) === q ||
    String(it.name || '').toLowerCase().indexOf(q) !== -1 ||
    String(it.meta || '').toLowerCase().indexOf(q) !== -1);

  st.filtered = filtered;
  st.active = filtered.length ? 0 : -1;

  if (!filtered.length) {
    parts.list.innerHTML = '<div class="combo-empty">No matches for “' + esc(q) + '”.</div>';
    return;
  }

  const shown = filtered.slice(0, 150);
  parts.list.innerHTML = shown.map((it, i) => {
    const thumb = it.thumb
      ? '<img src="' + esc(it.thumb) + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'">'
      : '<span class="ci-blank"></span>';
    return '<button type="button" class="combo-item' + (i === 0 ? ' kbd' : '') + '" role="option" data-id="' + esc(it.id) + '">' +
      thumb +
      '<span class="ci-main"><b>' + esc(it.name) + '</b>' +
        (it.meta ? '<span class="ci-meta">' + esc(it.meta) + '</span>' : '') + '</span>' +
      '<span class="ci-id">#' + esc(it.id) + '</span>' +
      '</button>';
  }).join('') + (filtered.length > shown.length
    ? '<div class="combo-empty">' + (filtered.length - shown.length) + ' more — keep typing to narrow.</div>'
    : '');
}

function comboOpen(root) {
  if (!root) return;
  const st = comboState(root);
  const parts = comboParts(root);
  if (!parts.list) return;

  root.classList.add('open');
  parts.list.hidden = false;
  if (parts.input) parts.input.setAttribute('aria-expanded', 'true');

  // Reopening after a pick: clear the filter text so the full list shows.
  if (st.selected && parts.input && parts.input.value === st.selected.name) {
    comboRender(root, '');
    return;
  }

  if (!st.items && !st.loading) {
    st.loading = true;
    parts.list.innerHTML = '<div class="combo-empty">Loading ' + (st.key === 'mall' ? 'mall items' : 'gifts') + '…</div>';
    comboFetch(st.key).then(items => {
      st.loading = false;
      st.items = items;
      comboRender(root, '');
    }).catch(() => {
      st.loading = false;
      st.items = [];
      parts.list.innerHTML = '<div class="combo-empty">Could not load the list.</div>';
    });
    return;
  }

  comboRender(root, parts.input ? (parts.input.value === (st.selected && st.selected.name) ? '' : parts.input.value) : '');
}

function comboClose(root) {
  const parts = comboParts(root);
  root.classList.remove('open');
  if (parts.list) parts.list.hidden = true;
  if (parts.input) parts.input.setAttribute('aria-expanded', 'false');
}

function comboCloseAll() {
  document.querySelectorAll('.combo.open').forEach(comboClose);
}

function comboSelect(root, id) {
  const st = comboState(root);
  const parts = comboParts(root);
  const it = (st.items || []).find(x => String(x.id) === String(id));
  if (!it) return;

  st.selected = it;
  if (parts.hidden) parts.hidden.value = it.id;
  if (parts.input) parts.input.value = it.name;
  if (parts.picked) {
    parts.picked.textContent = 'Selected: ' + it.name + ' · #' + it.id + (it.meta ? ' · ' + it.meta : '');
    parts.picked.classList.add('has');
  }
  comboClose(root);
}

function comboClearSelection(root) {
  const st = comboState(root);
  const parts = comboParts(root);
  st.selected = null;
  if (parts.hidden) parts.hidden.value = '';
  if (parts.picked) {
    parts.picked.textContent = 'No item selected';
    parts.picked.classList.remove('has');
  }
}

function comboMove(root, delta) {
  const st = comboState(root);
  const parts = comboParts(root);
  if (!st.filtered.length) return;
  st.active = (st.active + delta + st.filtered.length) % st.filtered.length;
  const nodes = parts.list.querySelectorAll('.combo-item');
  nodes.forEach((n, i) => n.classList.toggle('kbd', i === st.active));
  const node = nodes[st.active];
  if (node) node.scrollIntoView({ block: 'nearest' });
}

/* -------- delegated events (views mount after this script loads) -------- */

document.addEventListener('focusin', (e) => {
  const input = e.target.closest && e.target.closest('.combo-input');
  if (!input) return;
  comboOpen(input.closest('.combo'));
});

document.addEventListener('input', (e) => {
  const input = e.target.closest && e.target.closest('.combo-input');
  if (!input) return;
  const root = input.closest('.combo');
  const st = comboState(root);
  if (st.selected && input.value !== st.selected.name) comboClearSelection(root);
  root.classList.add('open');
  const list = root.querySelector('.combo-list');
  if (list) list.hidden = false;
  if (!st.items) { comboOpen(root); return; }
  comboRender(root, input.value);
});

document.addEventListener('keydown', (e) => {
  const input = e.target.closest && e.target.closest('.combo-input');
  if (!input) return;
  const root = input.closest('.combo');
  const st = comboState(root);
  if (e.key === 'ArrowDown') { e.preventDefault(); if (!root.classList.contains('open')) comboOpen(root); else comboMove(root, 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); comboMove(root, -1); }
  else if (e.key === 'Enter') {
    if (root.classList.contains('open') && st.filtered.length) {
      e.preventDefault();
      const pick = st.filtered[st.active] || st.filtered[0];
      comboSelect(root, pick.id);
    }
  } else if (e.key === 'Escape') { e.preventDefault(); comboClose(root); }
});

document.addEventListener('mousedown', (e) => {
  const item = e.target.closest && e.target.closest('.combo-item');
  if (!item) return;
  e.preventDefault();
  comboSelect(item.closest('.combo'), item.dataset.id);
});

document.addEventListener('click', (e) => {
  if (!e.target.closest || !e.target.closest('.combo')) comboCloseAll();
});
