/* Account history builder for the console.
   Generates a coherent ledger for one user on one domain: account age, signup
   bonus, daily rewards, gifts received, gifts sent, game rounds and room
   coverage. All writes go through the per-domain DB bridge. */

import crypto from 'node:crypto';

const DAY_MS = 86400000;

const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
  `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const parseDate = (s) => {
  if (!s) return null;
  const d = new Date(String(s).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
};
const randTime = (from, to) => new Date(from.getTime() + Math.random() * (to.getTime() - from.getTime()));
const rid19 = () => {
  let s = '75';
  for (let i = 0; i < 17; i++) s += Math.floor(Math.random() * 10);
  return s;
};
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const int = (v, d = 0) => Math.round(num(v, d));

function bucket(days) {
  // distribute an event count across days, denser in recent days
  const weights = days.map((_, i) => 1 + i / Math.max(1, days.length));
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}

export function createHistoryBuilder(dbCall) {
  const tableCache = new Map();
  const colCache = new Map();
  const batchUpdateSupport = new Map();
  const batchInsertSupport = new Map();

  async function call(domain, action, payload = {}) {
    const r = await dbCall(domain, action, payload);
    return r || {};
  }

  async function tables(domain) {
    if (tableCache.has(domain)) return tableCache.get(domain);
    const r = await call(domain, 'tables');
    const rows = Array.isArray(r.data) ? r.data : [];
    const set = new Set(rows.map((t) => (typeof t === 'string' ? t : t.name)).filter(Boolean));
    tableCache.set(domain, set);
    return set;
  }

  async function cols(domain, table) {
    const key = domain + '|' + table;
    if (colCache.has(key)) return colCache.get(key);
    const r = await call(domain, 'describe', { table });
    const d = r.data;
    const arr = Array.isArray(d) ? d : (d && (d.columns || d.fields || d.data)) || [];
    const map = {};
    for (const c of arr) {
      const name = typeof c === 'string' ? c : c.name || c.Field;
      if (name) map[name] = typeof c === 'object' ? c : { name };
    }
    colCache.set(key, map);
    return map;
  }

  async function hasTable(domain, table) {
    return (await tables(domain)).has(table);
  }

  async function selectAll(domain, table, filters = [], limit = 500) {
    const out = [];
    let cursor = 0;
    for (let guard = 0; guard < 40; guard++) {
      const f = filters.slice();
      f.push({ col: 'id', op: '>', value: cursor });
      const r = await call(domain, 'select', { table, filters: f, limit, order_by: 'id', order_dir: 'asc' });
      const rows = Array.isArray(r.data) ? r.data : [];
      if (!rows.length) break;
      out.push(...rows);
      cursor = num(rows[rows.length - 1].id, 0);
      if (rows.length < limit) break;
    }
    return out;
  }

  async function canBatchInsert(domain) {
    if (batchInsertSupport.has(domain)) return batchInsertSupport.get(domain);
    const r = await call(domain, 'batch_insert', { table: '__probe__', rows: [] });
    const ok = r.status !== 404 && !/unknown action/i.test(String(r.error || ''));
    batchInsertSupport.set(domain, ok);
    return ok;
  }

  async function canBatchUpdate(domain) {
    if (batchUpdateSupport.has(domain)) return batchUpdateSupport.get(domain);
    const r = await call(domain, 'batch_update', { items: [] });
    const ok = r.status !== 404 && !/unknown action/i.test(String(r.error || ''));
    batchUpdateSupport.set(domain, ok);
    return ok;
  }

  async function insertRows(domain, table, rows) {
    if (!rows.length) return { inserted: 0, errors: [] };
    const colsMap = await cols(domain, table);
    const clean = rows.map((r) => {
      const o = {};
      for (const [k, v] of Object.entries(r)) if (colsMap[k]) o[k] = v;
      return o;
    }).filter((r) => Object.keys(r).length);
    if (!clean.length) return { inserted: 0, errors: ['no matching columns'] };

    const useBatch = await canBatchInsert(domain);
    let inserted = 0;
    const errors = [];
    if (useBatch) {
      for (let i = 0; i < clean.length; i += 150) {
        const part = clean.slice(i, i + 150);
        const r = await call(domain, 'batch_insert', { table, rows: part });
        if (r.ok) inserted += (r.ids ? r.ids.length : part.length);
        else errors.push(String(r.error || 'batch insert failed'));
        if (Array.isArray(r.errors)) errors.push(...r.errors.slice(0, 3).map((e) => e.error || String(e)));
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

  async function applyUpdates(domain, items) {
    if (!items.length) return { applied: 0, errors: [] };
    if (await canBatchUpdate(domain)) {
      let applied = 0;
      const errors = [];
      for (let i = 0; i < items.length; i += 200) {
        const r = await call(domain, 'batch_update', { items: items.slice(i, i + 200) });
        if (r.ok) applied += num(r.applied, 0);
        else errors.push(String(r.error || 'batch update failed'));
        if (Array.isArray(r.errors)) errors.push(...r.errors.slice(0, 3).map((e) => e.error || String(e)));
      }
      return { applied, errors };
    }
    let applied = 0;
    const errors = [];
    for (const it of items) {
      const r = await call(domain, 'update', { table: it.table, filters: it.filters, fields: it.fields });
      if (r.ok) applied++;
      else errors.push(String(r.error || 'update failed'));
    }
    return { applied, errors };
  }

  async function userBundle(domain, userId) {
    const r = await call(domain, 'select', { table: 'users', filters: [{ col: 'id', op: '=', value: userId }], limit: 1 });
    const user = (r.data || [])[0];
    if (!user) throw new Error('user not found: ' + userId);
    const c = await call(domain, 'select', { table: 'user_coins', filters: [{ col: 'user_id', op: '=', value: userId }], limit: 1 });
    const coins = (c.data || [])[0] || { gold_coins: user.gold_coins || 0, diamond_coins: user.diamond_coins || 0 };
    return { user, coins };
  }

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
      .map((g) => ({ id: int(g.id), price: num(g.gift_price), name: g.gift_name || g.name || '' }))
      .filter((g) => g.id > 0 && g.price > 0 && g.price % 5 === 0)
      .sort((a, b) => a.price - b.price);
  }

  async function gameCatalog(domain, baseUrl) {
    const out = [];
    for (const [provider, path, field] of [
      ['leadercc', '/leadercc_catalog.php', 'gameId'],
      ['hiveplay', '/hiveplay_catalog.php', 'engameId'],
    ]) {
      try {
        const res = await fetch(baseUrl + path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'user-agent': 'Dart/3.13 (dart:io)' },
          body: '{}',
        });
        if (!res.ok) continue;
        const j = await res.json();
        const list = (j && j.data && j.data.games) || j.games || [];
        for (const g of list) {
          const id = String(g.gameId || g[field] || '').trim();
          const name = String(g.name || g.title || '').trim();
          if (!id || !name) continue;
          out.push({ provider, id, name, icon: String(g.iconUrl || g.icon || g.imageUrl || '') });
        }
      } catch (e) { /* provider offline */ }
    }
    return out;
  }

  async function activeUsers(domain, exclude, limit = 300) {
    const r = await call(domain, 'select', {
      table: 'users',
      filters: [{ col: 'is_banned', op: '=', value: 0 }],
      limit, order_by: 'last_activity', order_dir: 'desc',
    });
    const rows = Array.isArray(r.data) ? r.data : [];
    return rows.map((u) => int(u.id)).filter((id) => id > 0 && id !== exclude);
  }

  async function roomsFor(domain, userId, fallbackCount = 12) {
    const seat = await call(domain, 'select', {
      table: 'daily_seat_activity',
      filters: [{ col: 'user_id', op: '=', value: userId }],
      limit: 500, order_by: 'id', order_dir: 'desc',
    });
    const mine = Array.from(new Set((seat.data || []).map((r) => int(r.room_id)).filter(Boolean)));
    if (mine.length) return mine;
    const r = await call(domain, 'select', {
      table: 'rooms', filters: [{ col: 'status', op: '=', value: 'open' }],
      limit: fallbackCount, order_by: 'participant_count', order_dir: 'desc',
    });
    return (r.data || []).map((x) => int(x.id)).filter(Boolean);
  }

  function pick(list, n) {
    const copy = list.slice();
    const out = [];
    while (copy.length && out.length < n) out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
    return out;
  }

  function makeGiftPlan(total, catalog, opts = {}) {
    const maxPrice = num(opts.maxPrice, 50000) || 50000;
    const maxRows = Math.max(1, int(opts.maxRows, 400));
    // Prefer prices that are multiples of 5 so totals land exactly and the
    // admin report (which sums gift_price, not price*quantity) agrees.
    const fives = catalog.filter((g) => g.price % 5 === 0 && g.price <= maxPrice);
    const pool = fives.length ? fives : catalog.filter((g) => g.price <= maxPrice);
    const sorted = (pool.length ? pool : catalog).slice().sort((a, b) => a.price - b.price);
    const rows = [];
    let remaining = Math.max(0, Math.round(total));
    if (!remaining || !sorted.length) return { rows, leftover: remaining };
    const cheapest = sorted[0];

    let guard = 0;
    while (remaining > cheapest.price * 3 && rows.length < maxRows && guard++ < maxRows * 4) {
      const affordable = sorted.filter((g) => g.price <= remaining);
      if (!affordable.length) break;
      const target = remaining / (12 + Math.random() * 20);
      const near = affordable.filter((g) => g.price >= target);
      const g = near.length ? near[0] : affordable[affordable.length - 1];
      rows.push({ giftId: g.id, price: g.price, qty: 1 });
      remaining -= g.price;
    }
    // Close the tail with the largest gift that still fits; a 5-gold gift
    // makes any multiple of 5 reachable exactly.
    let tailGuard = 0;
    while (remaining > 0 && tailGuard++ < maxRows * 3) {
      const affordable = sorted.filter((g) => g.price <= remaining);
      if (!affordable.length) break;
      const g = affordable[affordable.length - 1];
      rows.push({ giftId: g.id, price: g.price, qty: 1 });
      remaining -= g.price;
    }
    return { rows, leftover: remaining };
  }

  function planGames(net, rounds, winRatio, opts = {}) {
    const n = Math.max(2, int(rounds, 100));
    const wins = Math.max(1, Math.min(n - 1, Math.round(n * Math.min(0.95, Math.max(0.05, num(winRatio, 0.55))))));
    const losses = n - wins;
    const maxBet = num(opts.maxBet, 500000) || 500000;
    const minBet = Math.min(maxBet, num(opts.minBet, 25000) || 25000);

    const betsW = Array.from({ length: wins }, () => Math.round((minBet + Math.random() * (maxBet - minBet)) / 5000) * 5000);
    const betsL = Array.from({ length: losses }, () => Math.round((minBet + Math.random() * (maxBet - minBet)) / 5000) * 5000);
    const stake = betsW.reduce((a, b) => a + b, 0) + betsL.reduce((a, b) => a + b, 0);
    const wantGross = Math.max(0, net) + stake;

    let gross = betsW.map((b) => Math.round((b * (1.3 + Math.random() * 7.2)) / 1000) * 1000);
    const sum = gross.reduce((a, b) => a + b, 0);
    const scale = sum > 0 ? wantGross / sum : 1;
    gross = gross.map((g, i) => Math.max(Math.round(betsW[i] * 1.05), Math.round((g * scale) / 1000) * 1000));
    let diff = wantGross - gross.reduce((a, b) => a + b, 0);
    const biggest = gross.indexOf(Math.max(...gross));
    gross[biggest] += diff;

    const events = [];
    for (let i = 0; i < wins; i++) events.push({ win: true, bet: betsW[i], gross: gross[i] });
    for (let i = 0; i < losses; i++) events.push({ win: false, bet: betsL[i], gross: 0 });
    for (let i = events.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [events[i], events[j]] = [events[j], events[i]];
    }
    const totalStake = stake;
    const grossTotal = gross.reduce((a, b) => a + b, 0);
    return { events, wins, losses, stake: totalStake, gross: grossTotal, net: grossTotal - totalStake };
  }

  async function build({ domain, baseUrl, spec, dryRun }) {
    const userId = int(spec.userId);
    if (!userId) throw new Error('user id required');
    const caps = await tables(domain);
    if (!caps.has('users')) throw new Error('users table missing on ' + domain);

    const { user, coins } = await userBundle(domain, userId);
    const goldBefore = num(coins.gold_coins);
    const diaBefore = num(coins.diamond_coins);

    const warnings = [];
    const now = new Date();
    const ageDays = int(spec.ageDays, 0);
    const from = parseDate(spec.from) || new Date(now.getTime() - Math.max(ageDays, 30) * DAY_MS);
    const to = parseDate(spec.to) || now;
    if (from >= to) throw new Error('from date must be before to date');

    const catalog = await giftCatalog(domain);
    if (!catalog.length) warnings.push('no gift catalog found; gift sections skipped');
    const gamesCat = await gameCatalog(domain, baseUrl);
    if (!gamesCat.length) warnings.push('no game catalog fetched; rounds use game id 0');
    const users = await activeUsers(domain, userId);
    const rooms = await roomsFor(domain, userId);
    if (!rooms.length) warnings.push('no rooms found for this domain; rounds/gifts have no room id');

    const summary = {
      domain, userId, dryRun: !!dryRun,
      user: { id: user.id, name: user.name, country: user.country },
      wallet: { goldBefore, diamondBefore: diaBefore },
      sections: {},
      warnings,
    };

    // ---------- helpers bound to this run
    const pickRoom = () => (rooms.length ? rooms[Math.floor(Math.random() * rooms.length)] : 0);
    const pickGame = () => (gamesCat.length ? gamesCat[Math.floor(Math.random() * gamesCat.length)] : { provider: 'leadercc', id: '0', name: 'Game', icon: '' });
    const giftRows = [];
    const gameRows = [];
    const otherWrites = [];

    // ---------- 1. account age
    if (ageDays > 0) {
      const born = new Date(now.getTime() - ageDays * DAY_MS);
      summary.sections.age = { created_at: fmt(born) };
      if (!dryRun) {
        const items = [{ table: 'users', filters: [{ col: 'id', op: '=', value: userId }], fields: { created_at: fmt(born) } }];
        for (const t of ['user_coins', 'user_levels']) {
          if (caps.has(t)) items.push({ table: t, filters: [{ col: t === 'user_coins' ? 'user_id' : 'user_id', op: '=', value: userId }], fields: { created_at: fmt(born) } });
        }
        const r = await applyUpdates(domain, items);
        summary.sections.age.applied = r.applied;
        if (r.errors.length) warnings.push(...r.errors);
      }
    }

    // ---------- 2. signup bonus + daily rewards
    const bonus = int(spec.bonus, 0);
    if (bonus > 0 && caps.has('coin_transactions')) {
      summary.sections.bonus = { gold: bonus };
      if (!dryRun) {
        const at = new Date(from.getTime() + 3600000);
        const r = await insertRows(domain, 'coin_transactions', [{
          sender_id: userId, receiver_id: userId, gold_coins_sent: bonus, diamond_coins_received: 0,
          transaction_type: 'signup_bonus', description: 'Welcome bonus on account registration', created_at: fmt(at),
        }]);
        summary.sections.bonus.inserted = r.inserted;
        if (r.errors.length) warnings.push(...r.errors);
      }
    }

    let dailyGold = 0;
    if (spec.dailyRewards !== false && caps.has('daily_signin_history')) {
      const rewards = [10000, 20000, 30000, 40000, 50000, 60000, 70000];
      const base = new Date(from.getTime());
      const rows = rewards.map((amount, i) => {
        const d = new Date(base.getTime() + i * DAY_MS);
        return {
          user_id: userId, claim_date: fmt(d).slice(0, 10), reward_day: i + 1, reward_coins: amount,
          created_at: fmt(new Date(d.getTime() + 14 * 3600000)),
        };
      });
      dailyGold = rewards.reduce((a, b) => a + b, 0);
      summary.sections.daily = { rows: rows.length, gold: dailyGold };
      if (!dryRun) {
        const r = await insertRows(domain, 'daily_signin_history', rows);
        summary.sections.daily.inserted = r.inserted;
        if (r.errors.length) warnings.push(...r.errors);
        if (caps.has('daily_signin_state')) {
          await insertRows(domain, 'daily_signin_state', [{
            user_id: userId, current_day: 7, current_streak: 7, total_claims: 7,
            last_claim_date: fmt(new Date(base.getTime() + 6 * DAY_MS)).slice(0, 10),
            created_at: fmt(base), updated_at: fmt(new Date(base.getTime() + 6 * DAY_MS + 4 * 3600000)),
          }]);
        }
      }
    }

    // ---------- 3. received gifts
    let receivedTotal = 0;
    if (spec.receive && num(spec.receive.total) > 0 && catalog.length) {
      const senders = Array.isArray(spec.receive.senders) && spec.receive.senders.length
        ? spec.receive.senders.map((x) => int(x)).filter(Boolean)
        : pick(users, Math.max(1, int(spec.receive.senderCount, 40)));
      const validSenders = [];
      for (const id of senders) {
        const row = await call(domain, 'select', { table: 'users', filters: [{ col: 'id', op: '=', value: id }], limit: 1 });
        if ((row.data || [])[0]) validSenders.push(id);
        else warnings.push('received-gift sender ' + id + ' missing on this domain; skipped');
      }
      if (!validSenders.length) throw new Error('no valid senders found for received gifts');
      senders.length = 0;
      senders.push(...validSenders);
      const plan = makeGiftPlan(num(spec.receive.total), catalog, spec.receive);
      const rows = [];
      const dayList = [];
      const days = Math.max(1, Math.min(45, int(spec.receive.days, Math.ceil((to - from) / DAY_MS))));
      for (let i = 0; i < days; i++) dayList.push(new Date(from.getTime() + (i + Math.random() * 0.9) * ((to - from) / days)));
      for (const g of plan.rows) {
        const at = randTime(from, to);
        rows.push({
          sender_id: senders[Math.floor(Math.random() * senders.length)],
          receiver_id: userId, gift_id: g.giftId, gift_price: g.price, coin_type: 'gold',
          room_id: spec.receive.roomIds && spec.receive.roomIds.length ? int(spec.receive.roomIds[Math.floor(Math.random() * spec.receive.roomIds.length)]) : pickRoom(),
          seat_number: 1 + Math.floor(Math.random() * 8), quantity: g.qty, created_at: fmt(at),
          _day: fmt(at).slice(0, 10),
        });
      }
      receivedTotal = rows.reduce((a, r) => a + r.gift_price * r.quantity, 0);
      rows.sort((a, b) => (String(a.created_at) < String(b.created_at) ? -1 : 1));
      summary.sections.receive = {
        rows: rows.length, diamonds: receivedTotal,
        senders: new Set(rows.map((r) => r.sender_id)).size,
        leftover: plan.leftover || 0,
      };
      if (plan.leftover) warnings.push('received gifts: ' + plan.leftover + ' diamonds could not be allocated');
      if (!dryRun) {
        const r = await insertRows(domain, 'gift_transactions', rows.map(({ _day, ...x }) => x));
        summary.sections.receive.inserted = r.inserted;
        if (r.errors.length) warnings.push(...r.errors);
      }
    }

    // ---------- 4. sent gifts
    let sentTotal = 0;
    const sentReceivers = [];
    if (spec.send && num(spec.send.total) > 0 && catalog.length) {
      const explicit = Array.isArray(spec.send.receivers) ? spec.send.receivers.map((x) => int(x)).filter(Boolean) : [];
      let receivers = explicit.length ? explicit : pick(users, Math.max(1, int(spec.send.receiverCount, 5)));
      const validReceivers = [];
      for (const id of receivers) {
        if (id === userId) continue;
        const row = await call(domain, 'select', { table: 'users', filters: [{ col: 'id', op: '=', value: id }], limit: 1 });
        if ((row.data || [])[0]) validReceivers.push(id);
        else warnings.push('gift receiver ' + id + ' missing on this domain; skipped');
      }
      if (!validReceivers.length) throw new Error('no valid receivers found for sent gifts');
      receivers = validReceivers;
      const per = Math.floor(num(spec.send.total) / Math.max(1, receivers.length));
      const unit = Math.max(1, Math.min(...catalog.map((g) => g.price)));
      const baseShare = Math.floor(per / unit) * unit;
      const shares = receivers.map(() => baseShare);
      let remainder = num(spec.send.total) - baseShare * receivers.length;
      for (let i = 0; remainder >= unit; i = (i + 1) % shares.length) {
        shares[i] += unit;
        remainder -= unit;
      }
      const rows = [];
      for (let i = 0; i < receivers.length; i++) {
        const rid = receivers[i];
        if (rid === userId) continue;
        const share = shares[i];
        if (share <= 0) continue;
        const plan = makeGiftPlan(share, catalog, spec.send);
        if (plan.leftover) warnings.push('sent gifts to ' + rid + ': ' + plan.leftover + ' gold could not be allocated');
        for (const g of plan.rows) {
          rows.push({
            sender_id: userId, receiver_id: rid, gift_id: g.giftId, gift_price: g.price, coin_type: 'gold',
            room_id: pickRoom(), seat_number: 1 + Math.floor(Math.random() * 8),
            quantity: g.qty, created_at: fmt(randTime(from, to)),
          });
        }
      }
      rows.sort((a, b) => (String(a.created_at) < String(b.created_at) ? -1 : 1));
      sentTotal = rows.reduce((a, r) => a + r.gift_price * r.quantity, 0);
      // Credit receivers exactly what their rows are worth.
      const byReceiver = new Map();
      for (const r of rows) byReceiver.set(r.receiver_id, (byReceiver.get(r.receiver_id) || 0) + r.gift_price * r.quantity);
      for (const [id, value] of byReceiver) sentReceivers.push({ id, value });
      summary.sections.send = { rows: rows.length, gold: sentTotal, receivers: sentReceivers.length };
      if (!dryRun) {
        const r = await insertRows(domain, 'gift_transactions', rows);
        summary.sections.send.inserted = r.inserted;
        if (r.errors.length) warnings.push(...r.errors);
      }
    }

    // ---------- 5. games
    let gameNet = 0;
    let gameRounds = 0;
    if (spec.games && num(spec.games.net) !== 0) {
      const rounds = int(spec.games.rounds, 120);
      const plan = planGames(num(spec.games.net), rounds, num(spec.games.winRatio, 0.55), spec.games);
      gameRounds = plan.events.length;
      gameNet = plan.net;
      summary.sections.games = { rounds: plan.events.length, wins: plan.wins, losses: plan.losses, gross: plan.gross, stake: plan.stake, net: plan.net };
      if (!dryRun) {
        gameRows.push(...plan.events);
        summary.sections.games.planned = true;
      }
    }

    // ---------- write games (chronological, running balance)
    if (!dryRun && gameRows.length) {
      const timeline = gameRows.map((e) => ({ ...e, at: randTime(from, to) }))
        .sort((a, b) => a.at - b.at);
      const txRows = [];
      const matchRows = [];
      const annRows = [];
      const reportRows = [];
      const scores = new Map();
      let balance = 0;
      for (const e of timeline) {
        const g = pickGame();
        const order = rid19();
        const round = rid19();
        const net = e.win ? e.gross - e.bet : -e.bet;
        balance += net;
        txRows.push({
          order_id: order, user_id: userId, game_id: g.id, round_id: round,
          coins_change: net, type: e.win ? 'win' : 'consume', new_balance: balance, created_at: fmt(e.at),
        });
        if (e.win && caps.has('game_match_wins')) {
          matchRows.push({
            event_key: sha256(order), provider: g.provider, user_id: userId,
            country_code: (user.country_code || 'PK'), game_id: g.id,
            round_id: round, order_id: order, win_coins: e.gross, created_at: fmt(e.at),
          });
        }
        if (e.win && caps.has('game_win_announcements') && e.gross >= 50000) {
          annRows.push({
            user_id: userId, user_name: user.name,
            profile_url: (user.profile_url && String(user.profile_url).startsWith('http')) ? user.profile_url
              : (baseUrl + '/' + String(user.profile_url || '').replace(/^\/+/, '')),
            country: user.country || '', country_code: countryCode(user),
            game_id: g.id, game_name: g.name, game_image: g.icon,
            win_coins: e.gross, round_id: round, order_id: order, created_at: fmt(e.at),
          });
        }
        if (caps.has('game_reports') && rooms.length && Math.random() < num(spec.games.roomRatio, 0.45)) {
          reportRows.push({
            user_id: userId, report_type: 'game_settle', mg_id: g.id, room_id: pickRoom(),
            game_round_id: round,
            report_data: JSON.stringify({
              game_id: g.id, game_name: g.name, provider: g.provider,
              bet: e.bet, win: e.win ? e.gross : 0, result: e.win ? 'win' : 'loss', order_id: order,
            }),
            created_at: fmt(e.at),
          });
        }
        const s = scores.get(g.id) || { score: 0, first: fmt(e.at), last: fmt(e.at) };
        s.score += net;
        s.last = fmt(e.at);
        scores.set(g.id, s);
      }

      const r1 = await insertRows(domain, 'game_transactions', txRows);
      summary.sections.games.inserted = r1.inserted;
      if (r1.errors.length) warnings.push(...r1.errors);
      if (matchRows.length) {
        const r2 = await insertRows(domain, 'game_match_wins', matchRows);
        summary.sections.games.match_wins = r2.inserted;
        if (r2.errors.length) warnings.push(...r2.errors);
      }
      if (annRows.length) {
        const r3 = await insertRows(domain, 'game_win_announcements', annRows);
        summary.sections.games.announcements = r3.inserted;
        if (r3.errors.length) warnings.push(...r3.errors);
      }
      if (reportRows.length) {
        const r4 = await insertRows(domain, 'game_reports', reportRows);
        summary.sections.games.room_reports = r4.inserted;
        if (r4.errors.length) warnings.push(...r4.errors);
      }
      if (caps.has('game_scores') && scores.size) {
        const scoreRows = [...scores.entries()].map(([gid, s]) => ({
          user_id: userId, game_id: gid, score: s.score, created_at: s.first, updated_at: s.last,
        }));
        const r5 = await insertRows(domain, 'game_scores', scoreRows);
        summary.sections.games.game_scores = r5.inserted;
        if (r5.errors.length) warnings.push(...r5.errors);
      }
      summary.sections.games.final_balance = balance;
    }

    // ---------- 6. room coverage for every gift room
    if (spec.roomCoverage !== false && !dryRun && caps.has('daily_seat_activity')) {
      const seat = await selectAll(domain, 'daily_seat_activity', [{ col: 'user_id', op: '=', value: userId }]);
      const have = new Set(seat.map((r) => int(r.room_id) + '|' + r.activity_date));
      const giftRowsAll = await selectAll(domain, 'gift_transactions', [
        { col: 'receiver_id', op: '=', value: userId },
      ]);
      const sentRows = await selectAll(domain, 'gift_transactions', [
        { col: 'sender_id', op: '=', value: userId },
      ]);
      const roomDates = new Map();
      for (const r of [...giftRowsAll, ...sentRows]) {
        const rid = int(r.room_id);
        if (!rid) continue;
        if (!roomDates.has(rid)) roomDates.set(rid, []);
        roomDates.get(rid).push(r.created_at);
      }
      const rows = [];
      for (const [rid, dates] of roomDates) {
        const day = String(dates[Math.floor(Math.random() * dates.length)]).slice(0, 10);
        if (have.has(rid + '|' + day)) continue;
        rows.push({
          user_id: userId, room_id: rid, activity_date: day,
          minutes_on_seat: 20 + Math.floor(Math.random() * 130),
          created_at: day + ' 19:00:00', updated_at: day + ' 23:00:00',
        });
        have.add(rid + '|' + day);
      }
      if (rows.length) {
        const r = await insertRows(domain, 'daily_seat_activity', rows);
        summary.sections.roomCoverage = { rows: rows.length, inserted: r.inserted };
        if (r.errors.length) warnings.push(...r.errors);
      }
    }

    // ---------- 7. badges
    if (Array.isArray(spec.badges) && spec.badges.length && caps.has('user_admin_badges')) {
      const rows = spec.badges.map((b, i) => ({
        user_id: userId, badge_id: int(b), assigned_by: int(spec.actorId, 1),
        created_at: fmt(new Date(from.getTime() + (i + 2) * DAY_MS)),
      })).filter((r) => r.badge_id > 0);
      if (rows.length && !dryRun) {
        const r = await insertRows(domain, 'user_admin_badges', rows);
        summary.sections.badges = { rows: rows.length, inserted: r.inserted };
        if (r.errors.length) warnings.push(...r.errors);
      } else if (rows.length) {
        summary.sections.badges = { rows: rows.length };
      }
    }

    // ---------- 8. wallet
    const goldDelta = bonus + dailyGold + gameNet - sentTotal;
    const diaDelta = receivedTotal;
    const goldAfter = goldBefore + goldDelta;
    const diaAfter = diaBefore + diaDelta;
    summary.wallet.goldAfter = goldAfter;
    summary.wallet.diamondAfter = diaAfter;
    summary.totals = { receivedDiamonds: receivedTotal, sentGold: sentTotal, gameNet, bonus, dailyGold };

    if (!dryRun && (goldDelta !== 0 || diaDelta !== 0)) {
      const items = [
        { table: 'user_coins', filters: [{ col: 'user_id', op: '=', value: userId }], fields: { gold_coins: goldAfter, diamond_coins: diaAfter } },
      ];
      if (caps.has('users')) {
        items.push({ table: 'users', filters: [{ col: 'id', op: '=', value: userId }], fields: { gold_coins: goldAfter, diamond_coins: diaAfter } });
      }
      // receivers of sent gifts get diamonds (user_coins + users mirror)
      for (const r of sentReceivers) {
        if (!r.value) continue;
        const rc = await call(domain, 'select', { table: 'user_coins', filters: [{ col: 'user_id', op: '=', value: r.id }], limit: 1 });
        const row = (rc.data || [])[0];
        if (row) {
          items.push({ table: 'user_coins', filters: [{ col: 'user_id', op: '=', value: r.id }], fields: { diamond_coins: num(row.diamond_coins) + r.value } });
        }
        if (caps.has('users')) {
          const ru = await call(domain, 'select', { table: 'users', filters: [{ col: 'id', op: '=', value: r.id }], limit: 1 });
          const urow = (ru.data || [])[0];
          if (urow) {
            items.push({ table: 'users', filters: [{ col: 'id', op: '=', value: r.id }], fields: { diamond_coins: num(urow.diamond_coins) + r.value } });
          }
        }
      }
      const r = await applyUpdates(domain, items);
      summary.wallet.applied = r.applied;
      if (r.errors.length) warnings.push(...r.errors);
    }

    return summary;
  }

  return { build, tables, userBundle };
}

function countryCode(user) {
  const c = String(user.country || '').toLowerCase();
  if (c.includes('pakistan')) return 'PK';
  if (c.includes('indonesia')) return 'ID';
  if (c.includes('philippines')) return 'PH';
  if (c.includes('bangladesh')) return 'BD';
  if (c.includes('india')) return 'IN';
  return 'PK';
}
