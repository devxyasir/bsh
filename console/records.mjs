/* Update Record: coherent ledger writes for one user on one domain.
   Four tabs share one bridge layer:
     diamonds - gift receipts that land an exact diamond total
     coins    - game rounds (small/big wins, banner logs) landing an exact net
     send     - outgoing gifts that land an exact gold total
     start    - account creation, signup bonus, daily rewards, first rooms
   Every write goes through the per-domain DB bridge; receivers of gifts are
   credited exactly what their rows are worth. */

import crypto from 'node:crypto';

const DAY_MS = 86400000;
const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
  `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const dayOf = (s) => String(s).slice(0, 10);
const parseDate = (s) => {
  if (!s) return null;
  const d = new Date(String(s).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
};
const int = (v, d = 0) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : d;
};
const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const rid19 = () => {
  let s = '75';
  for (let i = 0; i < 17; i++) s += Math.floor(Math.random() * 10);
  return s;
};
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
const shuffle = (list) => {
  const c = list.slice();
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
};

/* Sending / receiving / wealth level ladder used by wealth_level_helper.php. */
const WEALTH_STEPS = [
  [0, 0], [1, 200000], [2, 500000], [3, 800000], [4, 1200000], [5, 1800000],
  [6, 2500000], [7, 3500000], [8, 4800000], [9, 6500000], [10, 8500000],
  [11, 11000000], [12, 14000000], [13, 18000000], [14, 23000000], [15, 29000000],
  [16, 36000000],
];
export function levelForCoins(total) {
  let level = 0;
  for (const [lv, min] of WEALTH_STEPS) if (total >= min) level = lv;
  return total >= WEALTH_STEPS[WEALTH_STEPS.length - 1][1] ? '16+' : level;
}

const COUNTRY_CODES = {
  pakistan: 'PK', india: 'IN', bangladesh: 'BD', indonesia: 'ID', philippines: 'PH',
  'saudi arabia': 'SA', 'united arab emirates': 'AE', uae: 'AE', malaysia: 'MY',
  'united states': 'US', 'united kingdom': 'GB', egypt: 'EG', iraq: 'IQ', turkey: 'TR',
  iran: 'IR', nigeria: 'NG', kenya: 'KE', thailand: 'TH', vietnam: 'VN', nepal: 'NP',
  'sri lanka': 'LK', afghanistan: 'AF', qatar: 'QA', kuwait: 'KW', oman: 'OM',
};
function countryCode(user) {
  const c = String((user && user.country) || '').trim().toLowerCase();
  return COUNTRY_CODES[c] || (c.length === 2 ? c.toUpperCase() : 'PK');
}
function absUrl(url, base) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  return String(base || '').replace(/\/+$/, '') + '/' + u.replace(/^\/+/, '');
}

export function createRecordTools(dbCall) {
  const tableCache = new Map();
  const colCache = new Map();
  const capsCache = new Map();

  async function call(domain, action, payload = {}) {
    return (await dbCall(domain, action, payload)) || {};
  }

  async function tables(domain) {
    if (tableCache.has(domain)) return tableCache.get(domain);
    const r = await call(domain, 'tables');
    const rows = Array.isArray(r.data) ? r.data : [];
    const set = new Set(rows.map((t) => (typeof t === 'string' ? t : t.name)).filter(Boolean));
    tableCache.set(domain, set);
    return set;
  }

  async function hasTable(domain, table) {
    return (await tables(domain)).has(table);
  }

  async function cols(domain, table) {
    const key = domain + '|' + table;
    if (colCache.has(key)) return colCache.get(key);
    const r = await call(domain, 'describe', { table });
    const arr = Array.isArray(r.data) ? r.data : [];
    const map = {};
    for (const c of arr) {
      const name = typeof c === 'string' ? c : c.name;
      if (name) map[name] = c;
    }
    colCache.set(key, map);
    return map;
  }

  async function caps(domain, action) {
    const key = domain + '|' + action;
    if (capsCache.has(key)) return capsCache.get(key);
    const r = await call(domain, action, action === 'batch_insert' ? { table: '__probe__', rows: [] } : { items: [] });
    const ok = r.status !== 404 && !/unknown action|not found/i.test(String(r.error || ''));
    capsCache.set(key, ok);
    return ok;
  }

  async function selectAll(domain, table, filters = [], limit = 500) {
    const out = [];
    let cursor = 0;
    for (let guard = 0; guard < 60; guard++) {
      const f = filters.slice();
      f.push({ col: 'id', op: '>', value: cursor });
      const r = await call(domain, 'select', { table, filters: f, limit, order_by: 'id', order_dir: 'asc' });
      const rows = Array.isArray(r.data) ? r.data : [];
      if (!rows.length) break;
      out.push(...rows);
      cursor = int(rows[rows.length - 1].id);
      if (rows.length < limit) break;
    }
    return out;
  }

  async function one(domain, table, filters) {
    const r = await call(domain, 'select', { table, filters, limit: 1 });
    return (Array.isArray(r.data) && r.data[0]) || null;
  }

  async function insertRows(domain, table, rows) {
    if (!rows.length) return { inserted: 0, errors: [] };
    const map = await cols(domain, table);
    const clean = rows
      .map((r) => {
        const o = {};
        for (const [k, v] of Object.entries(r)) if (map[k]) o[k] = v;
        return o;
      })
      .filter((r) => Object.keys(r).length);
    if (!clean.length) return { inserted: 0, errors: ['no matching columns for ' + table] };

    const errors = [];
    let inserted = 0;
    if (await caps(domain, 'batch_insert')) {
      for (let i = 0; i < clean.length; i += 150) {
        const part = clean.slice(i, i + 150);
        const r = await call(domain, 'batch_insert', { table, rows: part });
        if (r.ok) inserted += num(r.inserted, part.length);
        else errors.push(String(r.error || 'batch insert failed'));
        if (Array.isArray(r.errors)) errors.push(...r.errors.slice(0, 2).map((e) => e.error || String(e)));
      }
      return { inserted, errors };
    }
    for (const row of clean) {
      const r = await call(domain, 'insert', { table, fields: row });
      if (r.ok) inserted++;
      else errors.push(String(r.error || 'insert failed'));
    }
    return { inserted, errors };
  }

  async function updateRows(domain, items) {
    if (!items.length) return { applied: 0, errors: [] };
    // Drop fields the target table does not have, so a shared spec can run on
    // domains with slightly different schemas (King has no user_levels.created_at).
    const clean = [];
    for (const it of items) {
      const map = await cols(domain, it.table);
      const fields = {};
      for (const [k, v] of Object.entries(it.fields || {})) if (map[k]) fields[k] = v;
      if (Object.keys(fields).length) clean.push({ ...it, fields });
    }
    if (!clean.length) return { applied: 0, errors: [] };
    const errors = [];
    if (await caps(domain, 'batch_update')) {
      let applied = 0;
      for (let i = 0; i < clean.length; i += 200) {
        const r = await call(domain, 'batch_update', { items: clean.slice(i, i + 200) });
        if (r.ok) applied += num(r.applied, 0);
        else errors.push(String(r.error || 'batch update failed'));
        if (Array.isArray(r.errors)) errors.push(...r.errors.slice(0, 2).map((e) => e.error || String(e)));
      }
      return { applied, errors };
    }
    let applied = 0;
    for (const it of clean) {
      const r = await call(domain, 'update', { table: it.table, filters: it.filters, fields: it.fields });
      if (r.ok) applied++;
      else errors.push(String(r.error || 'update failed'));
    }
    return { applied, errors };
  }

  /* ---------- catalogs ---------- */

  async function giftCatalog(domain) {
    const r = await call(domain, 'select', {
      table: 'gifts',
      filters: [{ col: 'coin_type', op: '=', value: 'gold' }],
      limit: 400, order_by: 'gift_price', order_dir: 'asc',
    });
    let rows = Array.isArray(r.data) ? r.data : [];
    if (!rows.length) {
      const r2 = await call(domain, 'select', { table: 'gifts', limit: 400, order_by: 'gift_price', order_dir: 'asc' });
      rows = Array.isArray(r2.data) ? r2.data : [];
    }
    return rows
      .map((g) => ({ id: int(g.id), price: int(g.gift_price), name: String(g.gift_name || g.name || '') }))
      .filter((g) => g.id > 0 && g.price > 0);
  }

  async function gameCatalog(domain) {
    const out = [];
    const seen = new Set();
    const push = (g) => {
      const key = g.provider + ':' + g.id;
      if (!g.id || !g.name || seen.has(key)) return;
      seen.add(key);
      out.push(g);
    };
    const r = await call(domain, 'games_list');
    const data = (r.data && typeof r.data === 'object') ? r.data : {};
    for (const provider of ['leadercc', 'hiveplay']) {
      for (const g of (data[provider] || [])) {
        push({
          provider: g.provider || provider,
          id: String(g.game_id || '').trim(),
          name: String(g.name || g.title || '').trim(),
          image: String(g.image || ''),
        });
      }
    }
    return out;
  }

  async function pickUsers(domain, exclude, count) {
    if (count <= 0) return [];
    const r = await call(domain, 'select', {
      table: 'users',
      filters: [{ col: 'is_banned', op: '=', value: 0 }],
      limit: Math.min(500, Math.max(count * 8, 60)),
      order_by: 'last_activity', order_dir: 'desc',
    });
    const ids = (Array.isArray(r.data) ? r.data : [])
      .map((u) => int(u.id))
      .filter((id) => id > 0 && id !== exclude);
    return shuffle(Array.from(new Set(ids))).slice(0, count);
  }

  async function roomsFor(domain, userId, count = 12) {
    const mine = [];
    if (await hasTable(domain, 'daily_seat_activity')) {
      const r = await call(domain, 'select', {
        table: 'daily_seat_activity',
        filters: [{ col: 'user_id', op: '=', value: userId }],
        limit: 500, order_by: 'id', order_dir: 'desc',
      });
      for (const row of r.data || []) {
        const id = int(row.room_id);
        if (id && !mine.includes(id)) mine.push(id);
      }
    }
    if (mine.length) return mine;
    if (!(await hasTable(domain, 'rooms'))) return [];
    const r = await call(domain, 'select', {
      table: 'rooms', filters: [{ col: 'status', op: '=', value: 'open' }],
      limit: count, order_by: 'participant_count', order_dir: 'desc',
    });
    return (r.data || []).map((x) => int(x.id)).filter(Boolean);
  }

  /* ---------- planners ---------- */

  function planGiftRows(total, catalog, opts = {}) {
    const want = Math.max(0, int(total));
    const rows = [];
    if (!want || !catalog.length) return { rows, unallocated: want };
    // Prefer prices that are multiples of 5 so totals land exactly.
    const fives = catalog.filter((g) => g.price % 5 === 0);
    const sorted = (fives.length ? fives : catalog).slice().sort((a, b) => a.price - b.price);
    const cheapest = sorted[0];
    const maxRows = Math.max(1, int(opts.maxRows, 600));
    let remaining = want;
    let guard = 0;
    while (remaining > cheapest.price * 3 && rows.length < maxRows && guard++ < maxRows * 4) {
      const affordable = sorted.filter((g) => g.price <= remaining);
      if (!affordable.length) break;
      const target = remaining / (12 + Math.random() * 20);
      const near = affordable.filter((g) => g.price >= target);
      const g = near.length ? near[0] : affordable[affordable.length - 1];
      rows.push({ giftId: g.id, price: g.price, name: g.name });
      remaining -= g.price;
    }
    // Close the tail with the largest gift that still fits; a 5-gold gift
    // makes any multiple of 5 reachable exactly.
    let tailGuard = 0;
    while (remaining > 0 && tailGuard++ < maxRows * 3) {
      const affordable = sorted.filter((g) => g.price <= remaining);
      if (!affordable.length) break;
      const g = affordable[affordable.length - 1];
      rows.push({ giftId: g.id, price: g.price, name: g.name });
      remaining -= g.price;
    }
    return { rows, unallocated: remaining };
  }

  function planRounds(spec) {
    const net = int(spec.net);
    const count = Math.max(2, int(spec.rounds, 60));
    const winRatio = Math.min(0.95, Math.max(0.05, num(spec.winRatio, 0.55)));
    const betMin = Math.max(1000, int(spec.betMin, 25000));
    const betMax = Math.max(betMin, int(spec.betMax, 500000));

    const wins = Math.max(1, Math.min(count - 1, Math.round(count * winRatio)));
    const losses = count - wins;
    const roundBet = () => Math.max(1000, Math.round((betMin + Math.random() * (betMax - betMin)) / 1000) * 1000);

    const betsW = Array.from({ length: wins }, roundBet);
    const betsL = Array.from({ length: losses }, roundBet);
    const stakeW = betsW.reduce((a, b) => a + b, 0);
    const stakeL = betsL.reduce((a, b) => a + b, 0);
    const stake = stakeW + stakeL;
    const wantGross = Math.max(0, net + stake);

    // Small and big wins: roughly one in five rounds pays a large multiplier.
    let gross = betsW.map((bet) => {
      const big = Math.random() < 0.2;
      const mult = big ? 4 + Math.random() * 6 : 1.2 + Math.random() * 2.2;
      return Math.max(Math.round(bet * 1.05), Math.round((bet * mult) / 1000) * 1000);
    });
    let sum = gross.reduce((a, b) => a + b, 0);
    if (sum > 0 && wantGross > 0) {
      const scale = wantGross / sum;
      gross = gross.map((g, i) => Math.max(Math.round(betsW[i] * 1.05), Math.round((g * scale) / 1000) * 1000));
    }
    let diff = wantGross - gross.reduce((a, b) => a + b, 0);
    const largest = gross.indexOf(Math.max(...gross));
    gross[largest] = Math.max(Math.round(betsW[largest] * 1.05), gross[largest] + diff);

    const events = [
      ...betsW.map((bet, i) => ({ win: true, bet, gross: gross[i], net: gross[i] - bet })),
      ...betsL.map((bet) => ({ win: false, bet, gross: 0, net: -bet })),
    ];
    return {
      events: shuffle(events),
      wins, losses,
      stake,
      gross: gross.reduce((a, b) => a + b, 0),
      net: gross.reduce((a, b) => a + b, 0) - stake,
    };
  }

  function spreadTimes(from, to, count) {
    const span = Math.max(1, to.getTime() - from.getTime());
    return Array.from({ length: count }, () => new Date(from.getTime() + Math.random() * span)).sort((a, b) => a - b);
  }

  function perDayTimes(from, to, perDay) {
    const out = [];
    const first = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
    const last = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();
    for (let t = first; t <= last; t += DAY_MS) {
      for (let i = 0; i < perDay; i++) {
        out.push(new Date(t + 8 * 3600000 + Math.random() * 15 * 3600000));
      }
    }
    return out.filter((d) => d >= from && d <= to).sort((a, b) => a - b);
  }

  function scheduleTimes(spec, from, to, count) {
    const perDay = int(spec.perDay, 0);
    if (perDay > 0) {
      const slots = perDayTimes(from, to, perDay);
      if (slots.length >= count) return shuffle(slots).slice(0, count).sort((a, b) => a - b);
      return slots.concat(spreadTimes(from, to, count - slots.length)).sort((a, b) => a - b);
    }
    return spreadTimes(from, to, count);
  }

  /* ---------- shared state ---------- */

  async function account(domain, userId) {
    const user = await one(domain, 'users', [{ col: 'id', op: '=', value: userId }]);
    if (!user) throw new Error('user not found on ' + domain + ': ' + userId);
    const coins = (await one(domain, 'user_coins', [{ col: 'user_id', op: '=', value: userId }])) || {
      gold_coins: user.gold_coins || 0,
      diamond_coins: user.diamond_coins || 0,
    };
    return { user, coins };
  }

  async function giftTotals(domain, userId) {
    let sent = 0;
    let received = 0;
    let sentRows = 0;
    let receivedRows = 0;
    if (await hasTable(domain, 'gift_transactions')) {
      for (const r of await selectAll(domain, 'gift_transactions', [{ col: 'sender_id', op: '=', value: userId }])) {
        sent += num(r.gift_price) * Math.max(1, int(r.quantity, 1));
        sentRows++;
      }
      for (const r of await selectAll(domain, 'gift_transactions', [{ col: 'receiver_id', op: '=', value: userId }])) {
        received += num(r.gift_price) * Math.max(1, int(r.quantity, 1));
        receivedRows++;
      }
    }
    if (await hasTable(domain, 'coin_transactions')) {
      const r = await call(domain, 'select', {
        table: 'coin_transactions',
        filters: [
          { col: 'sender_id', op: '=', value: userId },
          { col: 'transaction_type', op: '=', value: 'user_to_user' },
        ],
        limit: 500,
      });
      for (const row of r.data || []) sent += num(row.gold_coins_sent);
    }
    return { sent, received, sentRows, receivedRows };
  }

  async function levelsOf(domain, userId) {
    const t = await giftTotals(domain, userId);
    // The app derives wealth_level from total gold sent (same ladder as
    // sending), so report it that way instead of inventing a combined score.
    return {
      totalSent: t.sent,
      totalReceived: t.received,
      sending: levelForCoins(t.sent),
      receiving: levelForCoins(t.received),
      wealth: levelForCoins(t.sent),
    };
  }

  async function ensureRoomCoverage(domain, userId, entries) {
    if (!(await hasTable(domain, 'daily_seat_activity'))) return { rows: 0, errors: [] };
    const existing = await selectAll(domain, 'daily_seat_activity', [{ col: 'user_id', op: '=', value: userId }]);
    const have = new Set(existing.map((r) => int(r.room_id) + '|' + dayOf(r.activity_date)));
    const roomMap = new Map();
    for (const e of entries) {
      const roomId = int(e.roomId);
      if (!roomId) continue;
      const day = dayOf(e.at);
      if (have.has(roomId + '|' + day)) continue;
      have.add(roomId + '|' + day);
      if (!roomMap.has(roomId + '|' + day)) {
        roomMap.set(roomId + '|' + day, {
          user_id: userId, room_id: roomId, activity_date: day,
          minutes_on_seat: 20 + Math.floor(Math.random() * 130),
          created_at: day + ' 19:00:00', updated_at: day + ' 23:00:00',
        });
      }
    }
    const rows = [...roomMap.values()];
    const r = await insertRows(domain, 'daily_seat_activity', rows);
    return { rows: rows.length, ...r };
  }

  async function creditWallet(domain, userId, { gold = 0, diamond = 0 }) {
    const { user, coins } = await account(domain, userId);
    const goldAfter = num(coins.gold_coins) + gold;
    const diaAfter = num(coins.diamond_coins) + diamond;
    const items = [
      {
        table: 'user_coins',
        filters: [{ col: 'user_id', op: '=', value: userId }],
        fields: { gold_coins: goldAfter, diamond_coins: diaAfter },
      },
      {
        table: 'users',
        filters: [{ col: 'id', op: '=', value: userId }],
        fields: { gold_coins: goldAfter, diamond_coins: diaAfter },
      },
    ];
    await updateRows(domain, items);
    return { gold: goldAfter, diamond: diaAfter, before: { gold: num(coins.gold_coins), diamond: num(coins.diamond_coins) } };
  }

  /* Re-anchor diamond_before/after on exchange rows after new gift receipts. */
  async function reanchorExchanges(domain, userId) {
    if (!(await hasTable(domain, 'diamond_gold_exchanges'))) return 0;
    const r = await call(domain, 'select', {
      table: 'diamond_gold_exchanges',
      filters: [{ col: 'user_id', op: '=', value: userId }],
      limit: 200, order_by: 'created_at', order_dir: 'asc',
    });
    const exchanges = r.data || [];
    if (!exchanges.length) return 0;
    const gifts = await selectAll(domain, 'gift_transactions', [{ col: 'receiver_id', op: '=', value: userId }]);
    const events = [
      ...gifts.map((g) => ({ at: String(g.created_at), value: num(g.gift_price) * Math.max(1, int(g.quantity, 1)), exchange: null })),
      ...exchanges.map((x) => ({ at: String(x.created_at), value: 0, exchange: x })),
    ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

    let running = 0;
    const items = [];
    for (const e of events) {
      if (!e.exchange) { running += e.value; continue; }
      const spent = num(e.exchange.diamond_spent);
      const before = running;
      const after = running - spent;
      if (num(e.exchange.diamond_before) !== before || num(e.exchange.diamond_after) !== after) {
        items.push({
          table: 'diamond_gold_exchanges',
          filters: [{ col: 'id', op: '=', value: int(e.exchange.id) }],
          fields: { diamond_before: before, diamond_after: after },
        });
      }
      running = after;
    }
    const applied = await updateRows(domain, items);
    return applied.applied;
  }

  /* ---------- tab: diamonds ---------- */

  async function diamonds(spec, dryRun) {
    const domain = spec.domain;
    const userId = int(spec.userId);
    if (!userId) throw new Error('user id required');
    const { coins } = await account(domain, userId);
    const current = num(coins.diamond_coins);
    // Record-only rows document diamonds that were already earned and spent
    // (for example a withdrawal the wallet has already been debited for), so
    // they must not credit the balance a second time.
    const credit = spec.credit !== false;
    const mode = credit && spec.mode !== 'delta' ? 'target' : (credit ? 'delta' : 'record');
    const target = int(spec.amount);
    let needed = !credit ? target : (mode === 'target' ? target - current : target);
    const warnings = [];
    if (needed <= 0) {
      return {
        tab: 'diamonds', userId,
        plan: { mode, target, current, needed: 0, rows: 0, diamonds: 0 },
        warnings: ['diamonds already at or above the requested amount; nothing planned'],
        written: {},
      };
    }

    const catalog = await giftCatalog(domain);
    if (!catalog.length) throw new Error('no gift catalogue on ' + domain);
    const priceCap = num(spec.maxGiftPrice, 0);
    const priced = priceCap > 0 ? catalog.filter((g) => g.price <= priceCap) : catalog;
    const chosen = Array.isArray(spec.giftIds) && spec.giftIds.length
      ? priced.filter((g) => spec.giftIds.map(String).includes(String(g.id)))
      : priced;
    if (!chosen.length) throw new Error('selected gifts not found in the catalogue');

    const plan = planGiftRows(needed, chosen, { maxRows: int(spec.maxRows, 600) });
    const planned = plan.rows;
    if (plan.unallocated > 0) {
      warnings.push('gift prices cannot hit the exact total; ' + plan.unallocated + ' diamonds left unallocated');
    }
    const total = planned.reduce((a, r) => a + r.price, 0);

    let senders = Array.isArray(spec.senders) ? spec.senders.map(int).filter((x) => x > 0 && x !== userId) : [];
    if (!senders.length) senders = await pickUsers(domain, userId, Math.max(1, int(spec.senderCount, 30)));
    else {
      const valid = [];
      const missing = [];
      for (const id of senders) {
        const u = await one(domain, 'users', [{ col: 'id', op: '=', value: id }]);
        if (u) valid.push(id); else missing.push(id);
      }
      if (missing.length) warnings.push('senders not found on ' + domain + ' and skipped: ' + missing.join(', '));
      senders = valid;
    }
    if (!senders.length) throw new Error('no senders available');

    const from = parseDate(spec.from) || new Date(Date.now() - 30 * DAY_MS);
    const to = parseDate(spec.to) || new Date();
    if (from >= to) throw new Error('from date must be before to date');
    const times = scheduleTimes(spec, from, to, planned.length);
    const rooms = Array.isArray(spec.roomIds) && spec.roomIds.length
      ? spec.roomIds.map(int).filter(Boolean)
      : await roomsFor(domain, userId);

    const rows = planned.map((g, i) => ({
      sender_id: pickOne(senders),
      receiver_id: userId,
      gift_id: g.giftId,
      gift_price: g.price,
      coin_type: 'gold',
      room_id: rooms.length ? pickOne(rooms) : 0,
      seat_number: 1 + Math.floor(Math.random() * 8),
      quantity: 1,
      created_at: fmt(times[i]),
    }));
    rows.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));

    const summary = {
      tab: 'diamonds', userId,
      plan: {
        mode, target, current, needed, rows: rows.length, diamonds: total,
        credit,
        senders: new Set(rows.map((r) => r.sender_id)).size,
        rooms: new Set(rows.map((r) => r.room_id).filter(Boolean)).size,
        from: fmt(from), to: fmt(to),
        unallocated: plan.unallocated,
      },
      warnings,
      written: {},
      levelsBefore: await levelsOf(domain, userId),
    };
    if (dryRun) return summary;

    const ins = await insertRows(domain, 'gift_transactions', rows);
    summary.written.gift_rows = ins.inserted;
    if (ins.errors.length) warnings.push(...ins.errors);
    if (credit) {
      const wallet = await creditWallet(domain, userId, { diamond: total });
      summary.written.wallet = wallet;
      // Rewriting real exchange rows is opt-out: they may be settled history.
      if (spec.reanchor !== false) summary.written.exchanges = await reanchorExchanges(domain, userId);
    } else {
      warnings.push('record-only rows: wallet left unchanged so existing withdrawals stay balanced');
    }
    const cover = await ensureRoomCoverage(domain, userId, rows.map((r) => ({ roomId: r.room_id, at: r.created_at })));
    summary.written.room_coverage = cover.rows;
    summary.levelsAfter = await levelsOf(domain, userId);
    return summary;
  }

  /* ---------- tab: coins ---------- */

  /* Round ids copied from the database for one game, newest first. Reusing the
     real round ids is what makes a new round look like it came from the same
     game session history rather than a random string. Rounds this user already
     has are excluded, so a day set never books the same round twice. */
  async function roundIdsFor(domain, gameId, userId = 0) {
    const pool = [];
    const seen = new Set();
    if (userId) {
      const mine = await selectAll(domain, 'game_transactions', [{ col: 'user_id', op: '=', value: userId }]);
      const mineWins = (await hasTable(domain, 'game_match_wins'))
        ? await selectAll(domain, 'game_match_wins', [{ col: 'user_id', op: '=', value: userId }])
        : [];
      for (const row of mine) seen.add(String(row.round_id || '').trim());
      for (const row of mineWins) seen.add(String(row.round_id || '').trim());
    }
    for (const table of ['game_transactions', 'game_match_wins']) {
      if (!(await hasTable(domain, table))) continue;
      const r = await call(domain, 'select', {
        table,
        filters: [{ col: 'game_id', op: '=', value: String(gameId) }],
        limit: 300, order_by: 'id', order_dir: 'desc',
      });
      for (const row of r.data || []) {
        const rid = String(row.round_id || '').trim();
        if (rid && !seen.has(rid)) { seen.add(rid); pool.push(rid); }
      }
      if (pool.length >= 80) break;
    }
    return shuffle(pool);
  }

  async function coinsTab(spec, dryRun) {
    const domain = spec.domain;
    const userId = int(spec.userId);
    if (!userId) throw new Error('user id required');
    const { user } = await account(domain, userId);
    const net = int(spec.amount);
    if (!net && !int(spec.rounds, 0)) throw new Error('coin amount or a round count is required');

    const last = await call(domain, 'select', {
      table: 'game_transactions',
      filters: [{ col: 'user_id', op: '=', value: userId }],
      limit: 1, order_by: 'id', order_dir: 'desc',
    });
    const lastRow = (last.data || [])[0];
    const base = spec.continueBalance === false ? int(spec.baseBalance, 0) : int(lastRow && lastRow.new_balance, 0);

    // Selected games with their own round counts. An explicit but empty
    // selection means "nothing ticked", not "use everything".
    const catalog = await gameCatalog(domain);
    const byId = new Map(catalog.map((g) => [String(g.id), g]));
    const warnings = [];
    const explicitPicks = Array.isArray(spec.picks);
    let picks = explicitPicks
      ? spec.picks.filter((p) => p && p.id).map((p) => {
        const known = byId.get(String(p.id));
        return {
          provider: p.provider || (known && known.provider) || 'leadercc',
          id: String(p.id),
          name: p.name || (known && known.name) || String(p.id),
          image: p.image || (known && known.image) || '',
          rounds: Math.max(0, int(p.rounds, 0)),
          known: !!known,
        };
      })
      : [];
    if (explicitPicks) {
      const unknown = picks.filter((p) => !p.known).map((p) => p.id);
      if (unknown.length) warnings.push('games not in the enabled list and skipped: ' + unknown.join(', '));
      picks = picks.filter((p) => p.known);
      if (!picks.length) throw new Error('tick at least one game to add rounds for');
    } else {
      const all = catalog.length ? catalog : [{ provider: 'leadercc', id: '0', name: 'Game', image: '' }];
      picks = all.map((g) => ({ ...g, rounds: 0, known: true }));
    }

    // Total rounds: sum of the per-game counts when given, else the global count
    // spread evenly across the ticked games.
    let totalRounds = picks.reduce((a, p) => a + p.rounds, 0);
    const spreadFromTotal = !totalRounds;
    if (spreadFromTotal) {
      totalRounds = Math.max(2, int(spec.rounds, 60));
      const each = Math.floor(totalRounds / picks.length);
      picks.forEach((p) => { p.rounds = each; });
      let extra = totalRounds - each * picks.length;
      for (let i = 0; extra > 0; i = (i + 1) % picks.length, extra--) picks[i].rounds++;
    }
    picks = picks.filter((p) => p.rounds > 0);
    if (!picks.length) throw new Error('no games or rounds selected');

    const plan = planRounds({ ...spec, net, rounds: totalRounds });
    const from = parseDate(spec.from) || new Date(Date.now() - 30 * DAY_MS);
    const to = parseDate(spec.to) || new Date();
    if (from >= to) throw new Error('from date must be before to date');
    const times = scheduleTimes(spec, from, to, plan.events.length);

    // One game slot per round, then shuffled so games are interleaved.
    const gameSeq = [];
    for (const p of picks) for (let i = 0; i < p.rounds; i++) gameSeq.push(p);
    const shuffledGames = shuffle(gameSeq);

    const roundPools = new Map();
    for (const p of picks) roundPools.set(p.id, await roundIdsFor(domain, p.id, userId));

    const rooms = await roomsFor(domain, userId);
    const bigThreshold = Math.max(0, int(spec.bigThreshold, 50000));
    const roomRatio = Math.min(1, Math.max(0, num(spec.roomRatio, 0.45)));

    let balance = base;
    let minBalance = base;
    let reusedRounds = 0;
    const txs = [];
    const wins = [];
    const announcements = [];
    const reports = [];
    const scoreDelta = new Map();
    const perGame = new Map(picks.map((p) => [p.id, { id: p.id, name: p.name, rounds: 0, wins: 0, net: 0 }]));

    plan.events.forEach((e, i) => {
      const game = shuffledGames[i] || picks[0];
      const orderId = rid19();
      const pool = roundPools.get(game.id) || [];
      let roundId;
      if (pool.length) { roundId = pool.pop(); reusedRounds++; }
      else roundId = rid19();
      balance += e.net;
      if (balance < minBalance) minBalance = balance;
      const at = fmt(times[i]);
      txs.push({
        order_id: orderId, user_id: userId, game_id: game.id, round_id: roundId,
        coins_change: e.net, type: e.win ? 'win' : 'consume', new_balance: balance, created_at: at,
      });
      const stat = perGame.get(game.id);
      if (stat) { stat.rounds++; stat.net += e.net; }
      if (e.win) {
        if (stat) stat.wins++;
        wins.push({
          event_key: winEventKey(game.provider, userId, game.id, roundId), provider: game.provider, user_id: userId,
          country_code: countryCode(user), game_id: game.id, round_id: roundId,
          order_id: orderId, win_coins: e.gross, wager: e.bet, created_at: at,
        });
        if (e.gross >= bigThreshold) {
          announcements.push({
            user_id: userId, user_name: user.name || '', profile_url: absUrl(user.profile_url, spec.baseUrl),
            country: user.country || '', country_code: countryCode(user), game_id: game.id,
            game_name: game.name, game_image: game.image || '', win_coins: e.gross,
            round_id: roundId, order_id: orderId, created_at: at,
          });
        }
      }
      if (rooms.length && Math.random() < roomRatio) {
        reports.push({
          user_id: userId, report_type: 'game_settle', mg_id: game.id, room_id: pickOne(rooms),
          game_round_id: roundId,
          report_data: JSON.stringify({
            game_id: game.id, game_name: game.name, provider: game.provider,
            bet: e.bet, win: e.win ? e.gross : 0, result: e.win ? 'win' : 'loss', order_id: orderId,
          }),
          created_at: at,
        });
      }
      scoreDelta.set(game.id, (scoreDelta.get(game.id) || 0) + e.net);
    });

    let startBalance = base;
    if (minBalance < 0) startBalance = base - minBalance;
    if (startBalance !== base) {
      let b = startBalance;
      for (const t of txs) { b += num(t.coins_change); t.new_balance = b; }
    }

    if (startBalance !== base) warnings.push('opening game balance raised to ' + startBalance + ' so the ladder never goes negative');
    if (!(await hasTable(domain, 'game_match_wins'))) warnings.push('game_match_wins missing on this domain; wins recorded only in game_transactions');

    // Game winning level: current columns where the domain has them.
    const userCols = await cols(domain, 'users');
    const hasGameLevel = !!(userCols.game_winning_lifetime_coins && userCols.game_winning_current_coins && userCols.game_winning_level);
    let levelBefore = hasGameLevel ? int(user.game_winning_level, 0) : 0;
    let lifetime = hasGameLevel ? int(user.game_winning_lifetime_coins, 0) : 0;
    const levelFor = (life) => (hasGameLevel ? Math.min(100, Math.floor(life / 1500000)) : 0);

    const adminLogs = [];
    for (const w of wins) {
      const lb = levelFor(lifetime);
      lifetime += int(w.win_coins, 0);
      const la = levelFor(lifetime);
      adminLogs.push({
        admin_id: int(spec.actorId, 1), user_id: userId, provider: w.provider, game_id: w.game_id,
        game_name: (picks.find((p) => p.id === w.game_id) || {}).name || '',
        game_image: (picks.find((p) => p.id === w.game_id) || {}).image || '',
        win_coins: w.win_coins, fee_percent: 0, fee_coins: 0, net_coins: w.win_coins,
        order_id: w.order_id, round_id: w.round_id, level_before: lb, level_after: la, created_at: w.created_at,
      });
    }

    const summary = {
      tab: 'coins', userId,
      plan: {
        net, rounds: plan.events.length, wins: plan.wins, losses: plan.losses,
        stake: plan.stake, gross: plan.gross, base: startBalance,
        finalBalance: txs.length ? txs[txs.length - 1].new_balance : startBalance,
        bigWins: announcements.length, bigThreshold,
        games: picks.length, reusedRounds,
        perGame: [...perGame.values()].filter((g) => g.rounds > 0),
        rooms: new Set(reports.map((r) => r.room_id)).size,
        from: fmt(from), to: fmt(to),
      },
      warnings,
      written: {},
      levelsBefore: await levelsOf(domain, userId),
    };
    if (dryRun) return summary;

    const txIns = await insertRows(domain, 'game_transactions', txs);
    summary.written.game_rows = txIns.inserted;
    if (txIns.errors.length) warnings.push(...txIns.errors);

    if (wins.length && await hasTable(domain, 'game_match_wins')) {
      const winIns = await insertRows(domain, 'game_match_wins', wins);
      summary.written.match_wins = winIns.inserted;
      if (winIns.errors.length) warnings.push(...winIns.errors);
    }

    if (announcements.length && await hasTable(domain, 'game_win_announcements')) {
      const annIns = await insertRows(domain, 'game_win_announcements', announcements);
      summary.written.banner_logs = annIns.inserted;
      if (annIns.errors.length) warnings.push(...annIns.errors);
    }

    if (adminLogs.length && await hasTable(domain, 'game_win_admin_logs')) {
      const logIns = await insertRows(domain, 'game_win_admin_logs', adminLogs);
      summary.written.win_admin_logs = logIns.inserted;
      if (logIns.errors.length) warnings.push(...logIns.errors);
    }

    if (reports.length && await hasTable(domain, 'game_reports')) {
      const repIns = await insertRows(domain, 'game_reports', reports);
      summary.written.room_reports = repIns.inserted;
      if (repIns.errors.length) warnings.push(...repIns.errors);
    }

    // game_scores: add the per-game delta to existing rows, insert missing ones
    if (await hasTable(domain, 'game_scores')) {
      const existing = await selectAll(domain, 'game_scores', [{ col: 'user_id', op: '=', value: userId }]);
      const byGame = new Map(existing.map((r) => [String(r.game_id), r]));
      const updates = [];
      const inserts = [];
      for (const [gameId, delta] of scoreDelta) {
        const row = byGame.get(String(gameId));
        if (row) {
          updates.push({
            table: 'game_scores',
            filters: [{ col: 'id', op: '=', value: int(row.id) }],
            fields: { score: num(row.score) + delta, updated_at: fmt(to) },
          });
        } else {
          inserts.push({ user_id: userId, game_id: gameId, score: delta, created_at: fmt(from), updated_at: fmt(to) });
        }
      }
      const upd = await updateRows(domain, updates);
      const ins2 = await insertRows(domain, 'game_scores', inserts);
      summary.written.game_scores = upd.applied + ins2.inserted;
    }

    const wallet = await creditWallet(domain, userId, { gold: net });
    summary.written.wallet = wallet;

    if (hasGameLevel) {
      const levelAfter = levelFor(lifetime);
      const currentCoins = int(user.game_winning_current_coins, 0) + net;
      const upd = await updateRows(domain, [{
        table: 'users',
        filters: [{ col: 'id', op: '=', value: userId }],
        fields: {
          game_winning_lifetime_coins: lifetime,
          game_winning_current_coins: currentCoins,
          game_winning_level: levelAfter,
        },
      }]);
      summary.written.game_level = { applied: upd.applied, level: levelAfter, lifetime };
      if (await hasTable(domain, 'game_winning_level_ledger')) {
        const ledger = adminLogs.map((l) => ({
          user_id: userId, game_id: l.game_id, order_id: l.order_id, round_id: l.round_id,
          win_coins: l.win_coins, level_before: l.level_before, level_after: l.level_after,
          current_coins_before: 0, current_coins_after: 0, created_at: l.created_at,
        }));
        const led = await insertRows(domain, 'game_winning_level_ledger', ledger);
        summary.written.game_level_ledger = led.inserted;
      }
    }

    const cover = await ensureRoomCoverage(domain, userId, reports.map((r) => ({ roomId: r.room_id, at: r.created_at })));
    summary.written.room_coverage = cover.rows;
    summary.levelsAfter = await levelsOf(domain, userId);
    return summary;
  }

  /* ---------- tab: send ---------- */

  async function sendTab(spec, dryRun) {
    const domain = spec.domain;
    const userId = int(spec.userId);
    if (!userId) throw new Error('user id required');
    const { coins } = await account(domain, userId);
    const total = Math.max(0, int(spec.amount));
    if (!total) throw new Error('gold amount required');

    const warnings = [];
    if (num(coins.gold_coins) < total) {
      warnings.push('sender gold (' + num(coins.gold_coins) + ') is below the requested ' + total);
      if (spec.allowNegative !== true) throw new Error('not enough gold to send ' + total);
    }

    const catalog = await giftCatalog(domain);
    if (!catalog.length) throw new Error('no gift catalogue on ' + domain);
    const priceCap = num(spec.maxGiftPrice, 0);
    const priced = priceCap > 0 ? catalog.filter((g) => g.price <= priceCap) : catalog;
    const chosen = Array.isArray(spec.giftIds) && spec.giftIds.length
      ? priced.filter((g) => spec.giftIds.map(String).includes(String(g.id)))
      : priced;
    if (!chosen.length) throw new Error('selected gifts not found in the catalogue');

    let receivers = Array.isArray(spec.receivers) ? spec.receivers.map(int).filter((x) => x > 0 && x !== userId) : [];
    if (!receivers.length) receivers = await pickUsers(domain, userId, Math.max(1, int(spec.receiverCount, 5)));
    if (!receivers.length) throw new Error('no receivers available');
    // Only real users can receive: an id from another domain would otherwise
    // create an orphan user_coins row with no matching users row.
    const validReceivers = [];
    const missingReceivers = [];
    for (const id of receivers) {
      const u = await one(domain, 'users', [{ col: 'id', op: '=', value: id }]);
      if (u) validReceivers.push(id);
      else missingReceivers.push(id);
    }
    if (missingReceivers.length) warnings.push('receivers not found on ' + domain + ' and skipped: ' + missingReceivers.join(', '));
    receivers = validReceivers;
    if (!receivers.length) throw new Error('no receivers exist on ' + domain + ' for the ids given');

    const per = Math.floor(total / receivers.length);
    const from = parseDate(spec.from) || new Date(Date.now() - 30 * DAY_MS);
    const to = parseDate(spec.to) || new Date();
    if (from >= to) throw new Error('from date must be before to date');
    const rooms = Array.isArray(spec.roomIds) && spec.roomIds.length
      ? spec.roomIds.map(int).filter(Boolean)
      : await roomsFor(domain, userId);

    // Split the total into whole gift units so every receiver lands exactly.
    const unit = Math.max(1, Math.min(...chosen.map((g) => g.price)));
    const baseShare = Math.floor(per / unit) * unit;
    const shares = receivers.map(() => baseShare);
    let remainder = total - baseShare * receivers.length;
    for (let i = 0; remainder >= unit; i = (i + 1) % shares.length) {
      shares[i] += unit;
      remainder -= unit;
    }

    const rows = [];
    let unallocated = 0;
    for (let i = 0; i < receivers.length; i++) {
      const rid = receivers[i];
      const share = shares[i];
      if (share <= 0) continue;
      const plan = planGiftRows(share, chosen, { maxRows: int(spec.rowsPerReceiver, 200) });
      unallocated += plan.unallocated;
      for (const g of plan.rows) {
        rows.push({
          sender_id: userId, receiver_id: rid, gift_id: g.giftId, gift_price: g.price,
          coin_type: 'gold', room_id: rooms.length ? pickOne(rooms) : 0,
          seat_number: 1 + Math.floor(Math.random() * 8), quantity: 1,
          created_at: '', // filled below
        });
      }
    }

    const times = scheduleTimes(spec, from, to, rows.length);
    rows.forEach((r, i) => { r.created_at = fmt(times[i]); });
    rows.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    const actual = rows.reduce((a, r) => a + r.gift_price, 0);
    if (unallocated) warnings.push(unallocated + ' gold could not be split into whole gifts');

    // Sum what was actually planned per receiver — this is what gets credited.
    const perReceiver = [];
    const byReceiver = new Map();
    for (const r of rows) {
      const cur = byReceiver.get(r.receiver_id) || { id: r.receiver_id, value: 0, rows: 0 };
      cur.value += r.gift_price;
      cur.rows++;
      byReceiver.set(r.receiver_id, cur);
    }
    for (const r of receivers) if (byReceiver.has(r)) perReceiver.push(byReceiver.get(r));

    const summary = {
      tab: 'send', userId,
      plan: {
        requested: total, gold: actual, rows: rows.length, receivers: perReceiver.length,
        perReceiver, rooms: new Set(rows.map((r) => r.room_id).filter(Boolean)).size,
        from: fmt(from), to: fmt(to), unallocated,
      },
      warnings,
      written: {},
      levelsBefore: await levelsOf(domain, userId),
    };
    if (dryRun) return summary;

    const ins = await insertRows(domain, 'gift_transactions', rows);
    summary.written.gift_rows = ins.inserted;
    if (ins.errors.length) warnings.push(...ins.errors);

    const wallet = await creditWallet(domain, userId, { gold: -actual });
    summary.written.wallet = wallet;

    // credit each receiver with the diamonds their rows are worth
    const credits = [];
    for (const r of perReceiver) {
      if (!r.value) continue;
      const ru = await one(domain, 'users', [{ col: 'id', op: '=', value: r.id }]);
      if (!ru) { warnings.push('receiver ' + r.id + ' missing on this domain; not credited'); continue; }
      const rc = await one(domain, 'user_coins', [{ col: 'user_id', op: '=', value: r.id }]);
      if (rc) {
        credits.push({
          table: 'user_coins',
          filters: [{ col: 'user_id', op: '=', value: r.id }],
          fields: { diamond_coins: num(rc.diamond_coins) + r.value },
        });
      } else {
        await insertRows(domain, 'user_coins', [{
          user_id: r.id, gold_coins: num(ru.gold_coins), diamond_coins: r.value,
          created_at: fmt(from), updated_at: fmt(to),
        }]);
      }
      credits.push({
        table: 'users',
        filters: [{ col: 'id', op: '=', value: r.id }],
        fields: { diamond_coins: num(ru.diamond_coins) + r.value },
      });
    }
    const credited = await updateRows(domain, credits);
    summary.written.receiver_credits = credited.applied;
    if (credited.errors.length) warnings.push(...credited.errors);

    const cover = await ensureRoomCoverage(domain, userId, rows.map((r) => ({ roomId: r.room_id, at: r.created_at })));
    summary.written.room_coverage = cover.rows;
    summary.levelsAfter = await levelsOf(domain, userId);
    return summary;
  }

  /* ---------- tab: start ---------- */

  const ROOM_NAMES = [
    'Night Chai Session', 'Bewafa Ki Mehfil', 'Late Night Talks', 'Sunday Chill Room',
    'Golden Hour', 'Chai & Sitar', 'Moonlight Lounge', 'Open Mic Night',
  ];

  async function startTab(spec, dryRun) {
    const domain = spec.domain;
    const userId = int(spec.userId);
    if (!userId) throw new Error('user id required');
    const { user, coins } = await account(domain, userId);
    const warnings = [];

    const ageDays = int(spec.ageDays, 0);
    const created = parseDate(spec.createdAt) ||
      (ageDays > 0 ? new Date(Date.now() - ageDays * DAY_MS) : null);
    if (!created) throw new Error('created date or account age required');
    if (created > new Date()) throw new Error('created date cannot be in the future');

    const bonus = Math.max(0, int(spec.bonus, 0));
    const dailyDays = Math.min(30, Math.max(0, int(spec.dailyDays, 7)));
    const rewards = [10000, 20000, 30000, 40000, 50000, 60000, 70000];
    let dailyGold = 0;
    const dailyRows = [];
    for (let i = 0; i < dailyDays; i++) {
      const at = new Date(created.getTime() + i * DAY_MS + 14 * 3600000 + Math.floor(Math.random() * 3600000));
      const amount = rewards[i % rewards.length];
      dailyGold += amount;
      dailyRows.push({
        user_id: userId, claim_date: fmt(at).slice(0, 10), reward_day: (i % 7) + 1,
        reward_coins: amount, created_at: fmt(at),
      });
    }

    const seedRooms = Math.min(12, Math.max(0, int(spec.seedRooms, 0)));
    const roomPlan = [];
    const roomNames = Array.isArray(spec.roomNames) && spec.roomNames.length
      ? spec.roomNames.map((n) => String(n).trim()).filter(Boolean)
      : shuffle(ROOM_NAMES);
    for (let i = 0; i < seedRooms; i++) {
      const at = new Date(created.getTime() + (i + 1) * 3 * DAY_MS + Math.floor(Math.random() * 10) * 3600000);
      roomPlan.push({
        room_code: 'R' + Math.floor(100000 + Math.random() * 899999),
        creator_id: userId, host_user_id: userId,
        name: roomNames[i % roomNames.length],
        topic: '',
        max_participants: 0, participant_count: 0,
        status: 'closed', room_status: 'closed',
        created_at: fmt(at), updated_at: fmt(at),
      });
    }

    const summary = {
      tab: 'start', userId,
      plan: {
        name: user.name || '', created: fmt(created), bonus, dailyRows: dailyRows.length,
        dailyGold, seedRooms: roomPlan.length,
        totalGold: bonus + dailyGold,
      },
      warnings,
      written: {},
      levelsBefore: await levelsOf(domain, userId),
    };
    if (dryRun) return summary;

    const items = [
      { table: 'users', filters: [{ col: 'id', op: '=', value: userId }], fields: { created_at: fmt(created) } },
    ];
    for (const t of ['user_coins', 'user_levels']) {
      if (await hasTable(domain, t)) {
        items.push({ table: t, filters: [{ col: 'user_id', op: '=', value: userId }], fields: { created_at: fmt(created) } });
      }
    }
    const upd = await updateRows(domain, items);
    summary.written.dates = upd.applied;

    if (bonus > 0) {
      const ins = await insertRows(domain, 'coin_transactions', [{
        sender_id: userId, receiver_id: userId, gold_coins_sent: bonus, diamond_coins_received: 0,
        transaction_type: 'signup_bonus', description: 'Welcome bonus on account registration',
        created_at: fmt(new Date(created.getTime() + 3 * 60000)),
      }]);
      summary.written.bonus = ins.inserted;
      if (ins.errors.length) warnings.push(...ins.errors);
    }

    if (dailyRows.length) {
      const ins = await insertRows(domain, 'daily_signin_history', dailyRows);
      summary.written.daily = ins.inserted;
      if (ins.errors.length) warnings.push(...ins.errors);
      if (await hasTable(domain, 'daily_signin_state')) {
        const state = await one(domain, 'daily_signin_state', [{ col: 'user_id', op: '=', value: userId }]);
        const totalClaims = int(state && state.total_claims, 0) + dailyRows.length;
        const lastDate = dailyRows[dailyRows.length - 1].claim_date;
        const today = fmt(new Date()).slice(0, 10);
        const fields = {
          current_day: (dailyRows.length % 7) + 1,
          current_streak: (dailyRows.length % 7),
          total_claims: totalClaims,
          last_claim_date: lastDate > today ? lastDate : today,
          updated_at: fmt(new Date()),
        };
        if (state) {
          await updateRows(domain, [{
            table: 'daily_signin_state',
            filters: [{ col: 'user_id', op: '=', value: userId }],
            fields,
          }]);
        } else {
          await insertRows(domain, 'daily_signin_state', [{
            user_id: userId, ...fields, created_at: fmt(created),
          }]);
        }
        summary.written.signin_state = 1;
      }
    }

    if (roomPlan.length && await hasTable(domain, 'rooms')) {
      const ins = await insertRows(domain, 'rooms', roomPlan);
      summary.written.rooms = ins.inserted;
      if (ins.errors.length) warnings.push(...ins.errors);
    }

    const wallet = await creditWallet(domain, userId, { gold: bonus + dailyGold });
    summary.written.wallet = wallet;
    summary.levelsAfter = await levelsOf(domain, userId);
    return summary;
  }

  /* ---------- tab: one game round ---------- */

  const GAME_LEVEL_CACHE = new Map();

  async function gameLevelTiers(domain) {
    if (!GAME_LEVEL_CACHE.has(domain)) {
      let tiers = [];
      if (await hasTable(domain, 'game_winning_levels_config')) {
        const rows = await selectAll(domain, 'game_winning_levels_config', [], 500);
        tiers = rows
          .map((r) => ({ level: int(r.level), target: num(r.target_coins) }))
          .filter((t) => t.level >= 0)
          .sort((a, b) => a.target - b.target);
      }
      GAME_LEVEL_CACHE.set(domain, tiers);
    }
    return GAME_LEVEL_CACHE.get(domain);
  }

  function levelFromTiers(tiers, coins) {
    if (tiers.length) {
      let lvl = 0;
      for (const t of tiers) if (coins >= t.target) lvl = Math.max(lvl, t.level);
      return lvl;
    }
    return Math.min(100, Math.floor(Math.max(0, coins) / 1500000));
  }

  async function gameLevelFor(domain, coins) {
    return levelFromTiers(await gameLevelTiers(domain), coins);
  }

  // The app's game_win_helper builds the match-win key from provider, user,
  // game and round, so use the same identity here.
  const winEventKey = (provider, userId, gameId, roundId) =>
    sha256([provider, userId, gameId, 'round:' + roundId].join('|'));

  /* Real round ids for one game, newest first. Used by the UI picker so a new
     row reuses an id that actually exists for that game. */
  async function rounds(domain, gameId, limit = 60, userId = 0) {
    const cap = Math.min(200, Math.max(1, int(limit, 60)));
    const out = [];
    const seen = new Set();
    for (const table of ['game_transactions', 'game_match_wins']) {
      if (!(await hasTable(domain, table))) continue;
      const r = await call(domain, 'select', {
        table,
        filters: [{ col: 'game_id', op: '=', value: String(gameId) }],
        limit: Math.min(500, Math.max(cap * 3, 60)),
        order_by: 'id', order_dir: 'desc',
      });
      for (const row of r.data || []) {
        const rid = String(row.round_id || '').trim();
        if (!rid || seen.has(rid)) continue;
        seen.add(rid);
        out.push({
          round_id: rid,
          game_id: String(row.game_id),
          user_id: int(row.user_id),
          created_at: row.created_at,
          win_coins: row.win_coins != null ? num(row.win_coins) : null,
        });
      }
      if (out.length >= cap) break;
    }
    if (userId) {
      const mine = await selectAll(domain, 'game_transactions', [{ col: 'user_id', op: '=', value: userId }]);
      const used = new Set(mine.map((x) => String(x.round_id)));
      for (const x of out) x.used_by_target = used.has(x.round_id);
    }
    return out.slice(0, cap);
  }

  async function gameRoundTab(spec, dryRun) {
    const domain = spec.domain;
    const userId = int(spec.userId);
    if (!userId) throw new Error('user id required');
    const { user, coins } = await account(domain, userId);
    const warnings = [];

    const catalog = await gameCatalog(domain);
    const gameId = String(spec.gameId || '').trim();
    if (!gameId) throw new Error('pick a game first');
    const known = catalog.find((g) => String(g.id) === gameId);
    const game = {
      provider: String((known && known.provider) || spec.provider || 'leadercc'),
      id: gameId,
      name: String((known && known.name) || spec.gameName || gameId),
      image: String((known && known.image) || spec.gameImage || ''),
    };
    if (!known) warnings.push('game ' + gameId + ' is not in the enabled games list; recording it anyway');

    const roundId = String(spec.roundId || '').trim();
    if (!roundId) throw new Error('round id required');
    if (roundId.length > 128) throw new Error('round id is too long (max 128)');
    const dup = await one(domain, 'game_transactions', [
      { col: 'user_id', op: '=', value: userId },
      { col: 'round_id', op: '=', value: roundId },
    ]);
    if (dup) throw new Error('round ' + roundId + ' is already recorded for this user (transaction ' + dup.id + ')');

    const result = String(spec.result || 'win').toLowerCase() === 'loss' ? 'loss' : 'win';
    const bet = Math.max(0, int(spec.bet));
    if (!bet) throw new Error('bet amount required');
    const payout = result === 'win' ? Math.max(0, int(spec.win)) : 0;
    const net = payout - bet;
    const at = parseDate(spec.at) || new Date();
    if (at.getTime() > Date.now() + 5 * 60000) throw new Error('round time cannot be in the future');
    const atStr = fmt(at);
    const orderId = String(spec.orderId || '').trim() || rid19();
    if (orderId.length > 128) throw new Error('order id is too long (max 128)');

    const userCols = await cols(domain, 'users');
    const hasGameCols = !!(userCols.game_winning_current_coins && userCols.game_winning_lifetime_coins && userCols.game_winning_level);
    const last = await call(domain, 'select', {
      table: 'game_transactions',
      filters: [{ col: 'user_id', op: '=', value: userId }],
      limit: 1, order_by: 'id', order_dir: 'desc',
    });
    const lastRow = (last.data || [])[0];
    const hasBase = spec.baseBalance !== '' && spec.baseBalance != null;
    const base = hasBase ? int(spec.baseBalance)
      : (hasGameCols ? int(user.game_winning_current_coins)
        : int(lastRow ? lastRow.new_balance : num(coins.gold_coins)));
    const finalBalance = base + net;
    if (finalBalance < 0) throw new Error('this round would push the game balance negative (' + finalBalance + ')');

    const roomId = Math.max(0, int(spec.roomId));
    const bigThreshold = Math.max(0, int(spec.bigThreshold, 50000));
    const levelBefore = hasGameCols ? int(user.game_winning_level) : await gameLevelFor(domain, base);
    const levelAfter = await gameLevelFor(domain, finalBalance);
    const lifetime = (hasGameCols ? int(user.game_winning_lifetime_coins) : 0) + payout;

    const tx = {
      order_id: orderId, user_id: userId, game_id: game.id, round_id: roundId,
      coins_change: net, type: net >= 0 ? 'win' : 'consume', new_balance: finalBalance, created_at: atStr,
    };
    const winRow = {
      event_key: winEventKey(game.provider, userId, game.id, roundId),
      provider: game.provider, user_id: userId, country_code: countryCode(user),
      game_id: game.id, round_id: roundId, order_id: orderId, win_coins: payout,
      wager: bet, created_at: atStr,
    };
    const isBig = payout > 0 && payout >= bigThreshold;
    const announcement = isBig ? {
      user_id: userId, user_name: user.name || '',
      profile_url: absUrl(user.profile_url, spec.baseUrl),
      country: user.country || '', country_code: countryCode(user),
      game_id: game.id, game_name: game.name, game_image: game.image,
      win_coins: payout, round_id: roundId, order_id: orderId, created_at: atStr,
    } : null;
    const adminLog = {
      admin_id: int(spec.actorId, 1), user_id: userId, provider: game.provider,
      game_id: game.id, game_name: game.name, game_image: game.image,
      win_coins: payout, fee_percent: 0, fee_coins: 0, net_coins: net,
      order_id: orderId, round_id: roundId, level_before: levelBefore, level_after: levelAfter,
      created_at: atStr,
    };
    const report = roomId ? {
      user_id: userId, report_type: 'game_settle', mg_id: game.id, room_id: roomId,
      game_round_id: roundId,
      report_data: JSON.stringify({
        game_id: game.id, game_name: game.name, provider: game.provider,
        bet, win: result === 'win' ? payout : 0, result, order_id: orderId,
      }),
      created_at: atStr,
    } : null;

    const summary = {
      tab: 'round', userId,
      plan: {
        gameId: game.id, gameName: game.name, provider: game.provider,
        roundId, orderId, result, bet, win: payout, net,
        base, finalBalance, levelBefore, levelAfter,
        bigWin: isBig, bigThreshold, roomId, at: atStr,
      },
      warnings,
      written: {},
      levelsBefore: await levelsOf(domain, userId),
    };
    if (dryRun) return summary;

    const txIns = await insertRows(domain, 'game_transactions', [tx]);
    summary.written.game_rows = txIns.inserted;
    if (txIns.errors.length) warnings.push(...txIns.errors);

    if (result === 'win' && payout > 0 && await hasTable(domain, 'game_match_wins')) {
      const r = await insertRows(domain, 'game_match_wins', [winRow]);
      summary.written.match_wins = r.inserted;
      if (r.errors.length) warnings.push(...r.errors);
    }
    if (announcement && await hasTable(domain, 'game_win_announcements')) {
      const r = await insertRows(domain, 'game_win_announcements', [announcement]);
      summary.written.banner_logs = r.inserted;
      if (r.errors.length) warnings.push(...r.errors);
    }
    if (await hasTable(domain, 'game_win_admin_logs')) {
      const r = await insertRows(domain, 'game_win_admin_logs', [adminLog]);
      summary.written.win_admin_logs = r.inserted;
      if (r.errors.length) warnings.push(...r.errors);
    }
    if (result === 'win' && payout > 0 && await hasTable(domain, 'game_winning_level_ledger')) {
      const ledger = {
        user_id: userId, game_id: game.id, order_id: orderId, round_id: roundId,
        win_coins: payout, level_before: levelBefore, level_after: levelAfter,
        current_coins_before: base, current_coins_after: finalBalance, created_at: atStr,
      };
      const r = await insertRows(domain, 'game_winning_level_ledger', [ledger]);
      summary.written.game_level_ledger = r.inserted;
      if (r.errors.length) warnings.push(...r.errors);
    }
    if (report && await hasTable(domain, 'game_reports')) {
      const r = await insertRows(domain, 'game_reports', [report]);
      summary.written.room_reports = r.inserted;
      if (r.errors.length) warnings.push(...r.errors);
    }
    if (await hasTable(domain, 'game_scores')) {
      const row = await one(domain, 'game_scores', [
        { col: 'user_id', op: '=', value: userId }, { col: 'game_id', op: '=', value: game.id },
      ]);
      if (row) {
        const upd = await updateRows(domain, [{
          table: 'game_scores',
          filters: [{ col: 'id', op: '=', value: int(row.id) }],
          fields: { score: num(row.score) + net, updated_at: atStr },
        }]);
        summary.written.game_scores = upd.applied;
      } else {
        const r = await insertRows(domain, 'game_scores', [{
          user_id: userId, game_id: game.id, score: net, created_at: atStr, updated_at: atStr,
        }]);
        summary.written.game_scores = r.inserted;
      }
    }

    const wallet = await creditWallet(domain, userId, { gold: net });
    summary.written.wallet = wallet;
    if (hasGameCols) {
      const upd = await updateRows(domain, [{
        table: 'users',
        filters: [{ col: 'id', op: '=', value: userId }],
        fields: {
          game_winning_current_coins: finalBalance,
          game_winning_lifetime_coins: lifetime,
          game_winning_level: levelAfter,
        },
      }]);
      summary.written.game_level = { applied: upd.applied, level: levelAfter, lifetime };
    }
    if (roomId) {
      const cover = await ensureRoomCoverage(domain, userId, [{ roomId, at: atStr }]);
      summary.written.room_coverage = cover.rows;
    }
    summary.levelsAfter = await levelsOf(domain, userId);
    return summary;
  }

  const TABS = { diamonds, coins: coinsTab, send: sendTab, start: startTab, round: gameRoundTab };

  async function run(tab, spec, dryRun) {
    const fn = TABS[tab];
    if (!fn) throw new Error('unknown tab: ' + tab);
    const summary = await fn({ ...spec, domain: spec.domain }, !!dryRun);
    if (!dryRun) {
      const { coins, user } = await account(spec.domain, int(spec.userId));
      summary.wallet = { gold: num(coins.gold_coins), diamond: num(coins.diamond_coins) };
      summary.account = { id: user.id, name: user.name, country: user.country };
    }
    return summary;
  }

  return { run, giftCatalog, gameCatalog, rounds, tables };
}
