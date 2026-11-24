/* ============================================================
   Data Explorer — no-SQL filter runner on top of EXTRACTVALUE
   Uses the verified error-based oracle: fastExtractFull(expr)
   Leaks ~30 chars per HTTP request, paged automatically.
   ============================================================ */

const DX = { table: 'users', cols: [], picked: [], offset: 0, limit: 20, total: null, page: 1 };

function dxLit(v) {
  return "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "''") + "'";
}

/* The oracle returns the value from the raw JSON body, where control chars are
   escaped (\u001f). Decode them back to real separators. */
function dxDecode(s) {
  return String(s).replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
                  .replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\r/g, '');
}

function dxCardHtml() {
  return `
  <div class="card" id="dx_card">
    <h3><span class="card-title-left"> Data Explorer (filter builder)</span> <span class="chip ok">no SQL needed</span></h3>
    <p class="desc">Pick a table, tick columns, add filters, press Fetch. Uses the fast <code>EXTRACTVALUE</code> read (SELECT only — it never writes).</p>

    <div class="row">
      <div><label>Table name</label><input id="dx_table" value="users" placeholder="users, admins, mall_items…"></div>
      <div><label>Row limit per page</label><input id="dx_limit" value="20"></div>
      <div><label>Offset (page start)</label><input id="dx_offset" value="0"></div>
    </div>

    <div style="display:flex; gap:8px; flex-wrap:wrap; margin:8px 0;">
      <button onclick="dxLoadSchema()">1. Load columns</button>
      <button class="secondary" onclick="dxListTables()">List all tables</button>
      <button class="secondary" onclick="dxPreset('users')">users</button>
      <button class="secondary" onclick="dxPreset('admins')">admins</button>
      <button class="secondary" onclick="dxPreset('mall_items')">mall_items</button>
      <button class="secondary" onclick="dxPreset('gifts')">gifts</button>
      <button class="secondary" onclick="dxPreset('coin_transactions')">coin_transactions</button>
      <button class="secondary" onclick="dxPreset('broadcast_messages')">broadcast_messages</button>
    </div>

    <div id="dx_cols" class="desc"></div>

    <div id="dx_filters" class="desc" style="margin-top:8px;"></div>

    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">
      <button class="danger" onclick="dxFetch(0)">2. Fetch rows</button>
      <button class="secondary" onclick="dxFetch(-1)">◀ Prev page</button>
      <button class="secondary" onclick="dxFetch(1)">Next page ▶</button>
      <button class="secondary" onclick="dxCountRows()">Count rows</button>
    </div>

    ${outH('dx')}
  </div>`;
}

function dxMount() {
  const cards = document.querySelector('#view_sql .cards');
  if (!cards || document.getElementById('dx_table')) return;
  cards.insertAdjacentHTML('afterbegin', dxCardHtml());
}

function dxPreset(t) {
  const el = document.getElementById('dx_table');
  if (el) el.value = t;
  dxLoadSchema();
}

function dxSetOut(html) {
  const el = document.getElementById('out_dx');
  if (el) el.innerHTML = html;
}

function dxLog(msg) {
  dxSetOut('<div class="status info"><span class="dot"></span>' + esc(msg) + '</div>');
}

/* ---------- schema ---------- */

async function dxLoadSchema() {
  const t = (get('dx_table') || '').replace(/[^A-Za-z0-9_]/g, '');
  if (!t) { dxSetOut('<div class="status err">Enter a table name.</div>'); return; }
  dxLog('Reading columns of ' + t + ' via EXTRACTVALUE…');

  const raw = await fastExtractFull(
    '(SELECT GROUP_CONCAT(column_name ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=' + dxLit(t) + ')',
    4096);

  if (!raw) {
    dxSetOut('<div class="status err"><span class="dot"></span>No columns found for "' + esc(t) + '". Check the spelling (case-sensitive table name).</div>');
    return;
  }
  DX.table = t;
  DX.cols = raw.split(',').map(s => s.trim()).filter(Boolean);
  DX.picked = DX.cols.slice(0, 8);

  document.getElementById('dx_cols').innerHTML =
    '<div class="desc" style="margin-bottom:4px;"><b>' + DX.cols.length + ' columns</b> — tick the ones to show:</div>' +
    '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
    DX.cols.map(c =>
      '<label style="display:inline-flex;gap:5px;align-items:center;background:#0e1219;border:1px solid #232a36;border-radius:6px;padding:4px 8px;">' +
      '<input type="checkbox" data-dxcol="' + esc(c) + '" ' + (DX.picked.includes(c) ? 'checked' : '') + ' style="width:auto;margin:0;">' +
      '<span style="font-size:12px;">' + esc(c) + '</span></label>'
    ).join('') +
    '</div>' +
    '<div style="margin-top:6px;"><button class="secondary" onclick="dxAllCols(true)">Select all</button> <button class="secondary" onclick="dxAllCols(false)">Clear</button></div>';

  dxBuildFilters();
  dxSetOut('<div class="status ok"><span class="dot"></span>Schema loaded for <code>' + esc(t) + '</code> — ' + DX.cols.length + ' columns.</div>');
}

function dxAllCols(on) {
  document.querySelectorAll('#dx_cols input[data-dxcol]').forEach(c => { c.checked = on; });
}

function dxBuildFilters() {
  const opts = '<option value="">— column —</option>' + DX.cols.map(c => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('');
  const ops = ['=', 'LIKE', '>', '<', '>=', '<='].map(o => '<option>' + o + '</option>').join('');
  let html = '<div class="desc" style="margin-bottom:4px;"><b>Filters</b> (leave empty to fetch everything):</div>';
  for (let i = 0; i < 3; i++) {
    html += '<div class="row" style="margin-bottom:6px;">' +
      '<div><select id="dxf_col' + i + '">' + opts + '</select></div>' +
      '<div style="max-width:110px;flex:0 0 110px;"><select id="dxf_op' + i + '">' + ops + '</select></div>' +
      '<div><input id="dxf_val' + i + '" placeholder="value"></div>' +
      '</div>';
  }
  html += '<div class="row"><div><label>Order by</label><select id="dx_order">' +
    '<option value="">— none —</option>' + DX.cols.map(c => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('') +
    '</select></div><div><label>Direction</label><select id="dx_dir"><option>ASC</option><option>DESC</option></select></div></div>';
  document.getElementById('dx_filters').innerHTML = html;
}

function dxWhere() {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const c = (document.getElementById('dxf_col' + i) || {}).value || '';
    const o = (document.getElementById('dxf_op' + i) || {}).value || '=';
    const v = (document.getElementById('dxf_val' + i) || {}).value || '';
    if (!c || v === '') continue;
    if (o === 'LIKE') parts.push(c + " LIKE " + dxLit('%' + v + '%'));
    else if (['>', '<', '>=', '<='].includes(o) && /^-?\d+(\.\d+)?$/.test(v)) parts.push(c + ' ' + o + ' ' + v);
    else if (['>', '<', '>=', '<='].includes(o)) parts.push(c + ' ' + o + ' ' + dxLit(v));
    else parts.push(c + ' = ' + dxLit(v));
  }
  return parts.length ? ' WHERE ' + parts.join(' AND ') : '';
}

function dxPickedCols() {
  const picked = [...document.querySelectorAll('#dx_cols input[data-dxcol]')].filter(c => c.checked).map(c => c.dataset.dxcol);
  return picked.length ? picked : DX.cols.slice(0, 6);
}

/* ---------- fetch ---------- */

async function dxCountRows() {
  const t = (get('dx_table') || DX.table).replace(/[^A-Za-z0-9_]/g, '');
  dxLog('Counting rows of ' + t + '…');
  const n = await fastExtractFull('(SELECT COUNT(*) FROM ' + t + dxWhere() + ')', 20);
  DX.total = n;
  dxSetOut('<div class="status ok"><span class="dot"></span><b>' + esc(n) + '</b> rows in <code>' + esc(t) + '</code>' + (dxWhere() ? ' matching the current filters' : '') + '.</div>');
}

async function dxFetch(dir) {
  const t = (get('dx_table') || DX.table).replace(/[^A-Za-z0-9_]/g, '');
  if (!DX.cols.length || DX.table !== t) {
    await dxLoadSchema();
    if (!DX.cols.length) return;   // keep going once the schema is loaded
  }

  DX.limit = Math.max(1, Math.min(50, Number(get('dx_limit') || 20)));
  let offset = Math.max(0, Number(get('dx_offset') || 0));
  if (dir === 1) offset += DX.limit;
  if (dir === -1) offset = Math.max(0, offset - DX.limit);
  document.getElementById('dx_offset').value = offset;
  DX.offset = offset;

  const cols = dxPickedCols();
  if (!cols.length) { dxSetOut('<div class="status err">Tick at least one column.</div>'); return; }

  const order = (document.getElementById('dx_order') || {}).value || '';
  const dirn = (document.getElementById('dx_dir') || {}).value || 'ASC';
  const where = dxWhere();

  // rows are concatenated with 0x1e, fields with 0x1f
  const inner = 'SELECT CONCAT_WS(0x1f,' + cols.map(c => 'IFNULL(' + c + ',\'\')').join(',') + ') AS rowdata FROM ' + t +
    where + (order ? ' ORDER BY ' + order + ' ' + dirn : '') + ' LIMIT ' + DX.limit + ' OFFSET ' + offset;
  const expr = '(SELECT GROUP_CONCAT(rowdata SEPARATOR 0x1e) FROM (' + inner + ') _dx)';

  dxLog('Fetching rows ' + (offset + 1) + '–' + (offset + DX.limit) + ' from ' + t + '…');
  const t0 = Date.now();
  const raw = await fastExtractFull(expr, 4095);
  const ms = Date.now() - t0;

  if (!raw) {
    dxSetOut('<div class="status warn"><span class="dot"></span>No rows returned for this page/filter.</div>');
    return;
  }

  const rows = dxDecode(raw).split(String.fromCharCode(30)).map(r => r.split(String.fromCharCode(31)));
  const thead = '<tr>' + cols.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr>';
  const tbody = rows.map(r => '<tr>' + cols.map((_, i) => '<td>' + esc(r[i] === undefined ? '' : r[i]) + '</td>').join('') + '</tr>').join('');

  dxSetOut(
    '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px;">' +
      '<span class="status ok"><span class="dot"></span><code>' + esc(t) + '</code> — rows ' + (offset + 1) + '–' + (offset + rows.length) + ' · ' + ms + ' ms' +
      (DX.total !== null ? ' · total ' + esc(DX.total) : '') + '</span>' +
      '<span class="chip accent">' + esc(cols.length) + ' columns</span>' +
    '</div>' +
    (where ? '<div class="desc" style="margin:0 0 6px;">Filter: <code>' + esc(where.replace(/^ WHERE /, '')) + '</code></div>' : '') +
    '<div class="table-container"><table class="table"><thead>' + thead + '</thead><tbody>' + tbody + '</tbody></table></div>' +
    (DX.total !== null && Number(DX.total) > offset + rows.length
      ? '<p class="desc">There are more rows — press <b>Next page ▶</b>.</p>' : '')
  );
}

/* ---------- all-tables browser ---------- */

async function dxListTables() {
  dxLog('Listing tables from information_schema…');
  const raw = await fastExtractFull(
    '(SELECT GROUP_CONCAT(table_name ORDER BY table_name SEPARATOR 0x2c) FROM information_schema.tables WHERE table_schema=DATABASE())',
    4095);
  if (!raw) { dxSetOut('<div class="status err">Could not list tables.</div>'); return; }
  const names = raw.split(',').map(s => s.trim()).filter(Boolean);
  dxSetOut('<div class="status ok"><span class="dot"></span>' + names.length + ' tables (paged at 30 chars/request; the list may be truncated to the first ~130 names)</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">' +
    names.map(n => '<button class="secondary" style="padding:4px 8px;font-size:11.5px;" onclick="document.getElementById(\'dx_table\').value=\'' + esc(n) + '\';dxLoadSchema()">' + esc(n) + '</button>').join('') +
    '</div>');
}

/* mount after the app renders its views (renderViews may replace #views later,
   so keep re-checking for a while and remount whenever the card disappears) */
(function () {
  let ticks = 0;
  const t = setInterval(() => {
    try {
      if (document.getElementById('view_sql')) {
        if (!document.getElementById('dx_table')) dxMount();
        if (document.getElementById('dx_table')) ticks = 0;
      }
    } catch (e) {}
    if (++ticks > 100) clearInterval(t);
  }, 150);
  window.addEventListener('load', () => { try { if (document.getElementById('view_sql')) dxMount(); } catch (e) {} });
})();
