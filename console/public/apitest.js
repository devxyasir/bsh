/* ============================================================
   API Tester - authorized API checks from the console.
   Proxied server-side so browser CORS never blocks requests.
   Token stays in localStorage; nothing is stored in the repo.
   ============================================================ */

const API_T = { token: '', busy: false, lastScan: [] };

function atH(s) { return esc(s == null ? '' : String(s)); }
function atVal(id) { const el = document.getElementById(id); return el ? String(el.value || '').trim() : ''; }
function atOut(id, kind, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = '<div class="status ' + kind + '"><span class="dot"></span>' + html + '</div>';
}
function atLoad() {
  try { API_T.token = localStorage.getItem('apitest:token') || ''; } catch {}
  const el = document.getElementById('api_token');
  if (el) el.value = API_T.token;
}
function atSaveToken() {
  API_T.token = atVal('api_token');
  try { localStorage.setItem('apitest:token', API_T.token); } catch {}
}

async function atPost(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({ ok: false, error: 'bad JSON' }));
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

function atQuery() {
  const out = {};
  for (const line of atVal('api_query').split('\n')) {
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

async function atSend() {
  if (API_T.busy) return;
  atSaveToken();
  const host = atVal('api_host') || 'api.awanparty.com';
  const path = atVal('api_path');
  if (!/^\//.test(path)) { atOut('api_out', 'warn', 'Path must start with /. Load a route first.'); return; }
  const method = atVal('api_method') || 'GET';
  let body = null;
  if (method !== 'GET') {
    const raw = atVal('api_body');
    try { body = raw ? JSON.parse(raw) : {}; } catch (e) { atOut('api_out', 'warn', 'Body is not valid JSON.'); return; }
  }
  API_T.busy = true;
  atOut('api_out', 'info', 'Sending…');
  try {
    const d = await atPost('/api/awan/call', { host, path, method, token: API_T.token, query: atQuery(), body });
    const st = d.status;
    const cls = st >= 200 && st < 300 ? 'ok' : st === 401 || st === 403 ? 'warn' : 'bad';
    atOut('api_out', cls, '<b>HTTP ' + atH(st) + '</b> · ' + atH(d.url));
    document.getElementById('api_resp').textContent = typeof d.body === 'string' ? d.body : JSON.stringify(d.body, null, 2);
    const b = d.body || {};
    if (b.errorCode) atOut('api_out', cls, '<b>HTTP ' + st + '</b> · ' + atH(b.errorCodeName || '') + ' · ' + atH(b.errorMsg || ''));
  } catch (e) {
    atOut('api_out', 'bad', atH(e.message));
    document.getElementById('api_resp').textContent = '';
  } finally {
    API_T.busy = false;
  }
}


async function atProbe() {
  atSaveToken();
  const host = atVal("api_host") || "api.awanparty.com";
  const path = atVal("api_path");
  if (!/^\//.test(path)) { atOut("api_out", "warn", "Path must start with /."); return; }
  const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"];
  const rows = [];
  for (const m of methods) {
    let body = null;
    if (m !== "GET") { const raw = atVal("api_body"); try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; } }
    try {
      const d = await atPost("/api/awan/call", { host, path, method: m, token: API_T.token, query: atQuery(), body });
      const b = d.body || {};
      rows.push({ m, status: d.status, code: b.errorCodeName || "", msg: (b.errorMsg || "").slice(0, 80) });
    } catch (e) { rows.push({ m, status: "ERR", code: "", msg: e.message }); }
  }
  document.getElementById("api_probe").innerHTML = "<table><thead><tr><th>Method</th><th>Status</th><th>Code</th><th>Message</th></tr></thead><tbody>" +
    rows.map(r => "<tr><td>" + atH(r.m) + "</td><td>" + atH(r.status) + "</td><td>" + atH(r.code) + "</td><td>" + atH(r.msg) + "</td></tr>").join("") + "</tbody></table>";
}

async function atScan() {
  atSaveToken();
  const lines = atVal('api_paths').split('\n').map(s => s.trim()).filter(Boolean);
  if (!lines.length) { atOut('api_scan_out', 'warn', 'Paste at least one path (one per line).'); return; }
  const paths = lines.map(l => l.startsWith('/') ? l : '/' + l);
  atOut('api_scan_out', 'info', 'Scanning ' + paths.length + ' paths without token…');
  try {
    const d = await atPost('/api/awan/scan', { host: atVal('api_host'), paths });
    API_T.lastScan = d.results || [];
    const open = API_T.lastScan.filter(r => r.status === 200);
    const reqd = API_T.lastScan.filter(r => r.status === 401 || r.status === 403);
    atOut('api_scan_out', open.length ? 'warn' : 'ok',
      'Done · ' + API_T.lastScan.length + ' checked · <b>' + open.length + '</b> open without token · <b>' + reqd.length + '</b> require auth');
    document.getElementById('api_scan').innerHTML = '<table><thead><tr><th>Path</th><th>Status</th><th>Code</th><th>Error</th></tr></thead><tbody>' +
      API_T.lastScan.map(r => '<tr><td class="log">' + atH(r.path.slice(0, 26)) + '…</td><td>' + atH(r.status) + '</td><td>' + atH(r.code || '') + '</td><td>' + atH(r.name || r.error || '') + '</td></tr>').join('') +
      '</tbody></table>';
  } catch (e) {
    atOut('api_scan_out', 'bad', atH(e.message));
  }
}

function atUse(p) {
  document.getElementById('api_path').value = p;
  document.getElementById('api_method').value = 'GET';
  atSend();
}

function atView() {
  return `
  <div class="view" id="view_apitest">
    <h2>API Tester</h2>
    <p class="sub">Authorized API checks from the console. Requests are proxied server-side to <code>api.awanparty.com</code> /
    <code>api-2.awanparty.com</code> with the app headers. The bearer token is kept in this browser only. Use it only on apps you own.</p>
    <div class="cards">
      <div class="card">
        <h3><span class="card-title-left">Request</span> <span class="chip warn">own apps only</span></h3>
        <div class="row">
          <div><label>Host</label><select id="api_host"><option>api.awanparty.com</option><option>api-2.awanparty.com</option></select></div>
          <div><label>Method</label><select id="api_method"><option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option><option>DELETE</option></select></div>
          <div><label>Bearer token</label><input id="api_token" placeholder="paste token (kept locally)"></div>
        </div>
        <div class="row">
          <div><label>Path</label><input id="api_path" placeholder="/ hash route"></div>
          <div><label>Query (key=value per line)</label><textarea id="api_query" rows="2"></textarea></div>
        </div>
        <div class="row">
          <div><label>POST body (JSON)</label><textarea id="api_body" rows="3" placeholder="{}"></textarea></div>
        </div>
        <div class="inline"><button onclick="atSend()">Send request</button><button class="secondary" onclick="atProbe()">Probe methods</button><button class="secondary" onclick="atLoad()">Load saved token</button></div>
        <div id="api_out" class="out"></div>
        <div id="api_probe" class="table-container" style="max-height:200px;"></div>
        <pre id="api_resp" class="out" style="max-height:340px;overflow:auto"></pre>
      </div>
      <div class="card">
        <h3><span class="card-title-left">Auth coverage scan</span> <span class="chip accent">401 vs 200</span></h3>
        <p class="desc">Paste route hashes (one per line). Each is requested without a token; anything returning 200 is public.</p>
        <div class="row"><div><label>Routes</label><textarea id="api_paths" rows="6" placeholder="64-hex route per line"></textarea></div></div>
        <div class="inline"><button onclick="atScan()">Scan without token</button></div>
        <div id="api_scan_out" class="out"></div>
        <div id="api_scan" class="table-container" style="max-height:320px;"></div>
      </div>
    </div>
  </div>`;
}

function atMount() {
  if (document.getElementById('view_apitest')) return;
  const views = document.getElementById('views');
  const bar = document.getElementById('tabbar');
  if (!views || !bar) return;
  views.insertAdjacentHTML('beforeend', atView());
  const b = document.createElement('button');
  b.className = 'tab'; b.dataset.tab = 'apitest'; b.textContent = 'API Tester';
  b.onclick = () => switchTab('apitest');
  bar.appendChild(b);
  if (typeof navBuild === 'function') navBuild();
  atLoad();
}

(function () {
  let n = 0;
  const t = setInterval(() => {
    if (document.getElementById('view_sql')) { clearInterval(t); atMount(); }
    if (++n > 200) clearInterval(t);
  }, 200);
})();
