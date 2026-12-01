#!/usr/bin/env node
/**
 * Financial Wallet Management & Transaction Synchronization Tool
 * 
 * Provides an administrative interface (CLI & Web Dashboard) to manage
 * Gold and Diamond wallets, process adjustments, conversions, and view
 * synchronized multi-source transaction ledgers.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAYLOAD_FILE = path.join(HERE, 'wallet_payload.php');

const SERVERS = {
    fairystar: {
        id: 'fairystar',
        label: 'Fairy Star',
        domain: 'fairystarvoice.online',
        baseUrl: 'https://fairystarvoice.online',
        dbLabel: 'fairystar_api',
        defaultUserId: 90073882
    },
    sukoonstar: {
        id: 'sukoonstar',
        label: 'Sukoon Star',
        domain: 'sukoonstar.online',
        baseUrl: 'https://sukoonstar.online',
        dbLabel: 'sukoonstar_api',
        defaultUserId: 10039044
    }
};

function resolveServer(keyOrDomain) {
    const raw = String(keyOrDomain || currentServerKey || process.env.TARGET_SERVER || 'fairystar').trim().toLowerCase();
    for (const srv of Object.values(SERVERS)) {
        if (srv.id === raw || srv.domain === raw || srv.baseUrl.toLowerCase() === raw.replace(/\/+$/, '')) {
            return srv;
        }
    }
    return SERVERS.fairystar;
}

// Active session state
let currentServerKey = resolveServer(process.env.TARGET_SERVER || 'fairystar').id;
let currentUserId = 90073882;

/**
 * Executes an API command against a fresh one-shot self-deleting payload
 * Ensures zero persistent files on the selected server.
 */
async function callWalletApi(action, params = {}, serverOverride = null) {
    if (!fs.existsSync(PAYLOAD_FILE)) {
        throw new Error(`Payload file not found: ${PAYLOAD_FILE}`);
    }

    const srv = resolveServer(serverOverride || params.server || currentServerKey);
    const key = crypto.randomBytes(16).toString('hex');
    let source = fs.readFileSync(PAYLOAD_FILE, 'utf8');
    source = source.replace('__WALLET_TOOL_KEY__', key);

    const fd = new FormData();
    fd.append('image', new Blob([source], { type: 'image/jpeg' }), `wallet_oneshot_${Date.now()}.php`);

    const uploadRes = await fetch(`${srv.baseUrl}/upload_image.php`, {
        method: 'POST',
        body: fd,
        headers: { 'User-Agent': 'Dart/3.13 (dart:io)' }
    });
    const uploadJson = await uploadRes.json().catch(() => ({ status: 'error' }));
    if (uploadJson.status !== 'success' || !uploadJson.image_path) {
        throw new Error(`[${srv.domain}] Failed to deploy wallet engine: ` + JSON.stringify(uploadJson) +
            ' — the one-shot worker needs <webroot>/assets/ writable by the PHP user.');
    }

    const endpoint = uploadJson.image_path;
    const cleanParams = { ...params };
    delete cleanParams.server;
    const payload = {
        key: key,
        action: action,
        user_id: currentUserId,
        ...cleanParams
    };

    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
            },
            body: JSON.stringify(payload)
        });

        const text = await res.text();
        return JSON.parse(text);
    } catch (e) {
        throw new Error(`[${srv.domain}] Execution error: ${e.message}`);
    }
}

async function probeServerStatus(serverOverride = null) {
    const srv = resolveServer(serverOverride);
    const status = {
        ok: false,
        server: srv.id,
        label: srv.label,
        domain: srv.domain,
        baseUrl: srv.baseUrl,
        api_ok: false,
        worker_ok: false,
        db_name: srv.dbLabel,
        users_count: null,
        error: null
    };
    try {
        const r = await fetch(`${srv.baseUrl}/check_ban.php?user_id=1`, {
            headers: { 'User-Agent': 'Dart/3.13 (dart:io)' }
        });
        status.api_ok = r.ok;
    } catch (e) {
        status.error = e.message;
    }
    try {
        const info = await callWalletApi('get_server_info', {}, srv.id);
        if (info && info.ok) {
            status.worker_ok = true;
            status.ok = true;
            if (info.server) {
                status.db_name = info.server.db_name || status.db_name;
                status.users_count = info.server.users_count ?? null;
                status.server_time = info.server.server_time || null;
            }
        } else {
            status.error = info?.error || 'Worker probe failed';
        }
    } catch (e) {
        status.worker_ok = false;
        status.error = e.message;
    }
    return status;
}

/**
 * Format currency numbers with commas
 */
function fmt(num, decimals = 2) {
    if (num === null || num === undefined) return '0.00';
    return Number(num).toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

// -------------------------------------------------------------
// CLI Actions
// -------------------------------------------------------------

async function printOverview(userId = currentUserId) {
    currentUserId = userId;
    const srv = resolveServer(currentServerKey);
    console.log(`\n\x1b[1;36m[${srv.label} — ${srv.domain}] Fetching Financial Overview for User ID ${userId}...\x1b[0m`);
    const data = await callWalletApi('get_overview');
    if (!data.ok) {
        console.error('\x1b[1;31mError:\x1b[0m', data.error);
        return;
    }

    const u = data.user;
    const b = data.balances;
    const t = data.financial_totals;
    const s = data.sources_breakdown;

    console.log('\n========================================================================');
    console.log(`  \x1b[1;33mACCOUNT FINANCIAL OVERVIEW\x1b[0m | User: \x1b[1m${u.name}\x1b[0m (ID: ${u.id})`);
    console.log(`  Country: ${u.country || 'N/A'} | Wealth Level: ${u.wealth_level} | SVIP: ${u.svip_level}`);
    console.log('========================================================================');

    console.log('\n  \x1b[1mREAL-TIME WALLET BALANCES:\x1b[0m');
    console.log(`  ----------------------------------------------------------------------`);
    console.log(`  Canonical (user_coins):  \x1b[1;32m${fmt(b.canonical.gold_coins)} Gold\x1b[0m  |  \x1b[1;36m${fmt(b.canonical.diamond_coins)} Diamonds\x1b[0m`);
    console.log(`  Mirror (users table):   \x1b[1;32m${fmt(b.mirror.gold_coins)} Gold\x1b[0m  |  \x1b[1;36m${fmt(b.mirror.diamond_coins)} Diamonds\x1b[0m`);
    console.log(`  Sync Status:            ${b.reconciliation.in_sync ? '\x1b[1;32m✓ VERIFIED SYNCHRONIZED (100% Agreement)\x1b[0m' : '\x1b[1;31m⚠ DISCREPANCY DETECTED\x1b[0m'}`);
    if (!b.reconciliation.in_sync) {
        console.log(`  Discrepancy:            Gold Diff: ${b.reconciliation.gold_difference} | Diamond Diff: ${b.reconciliation.diamond_difference}`);
    }

    console.log('\n  \x1b[1mVERIFIED FINANCIAL FLOWS (All Historical Records):\x1b[0m');
    console.log(`  ----------------------------------------------------------------------`);
    console.log(`  Gold Inflow:   \x1b[32m+${fmt(t.gold.total_verified_incoming)}\x1b[0m  |  Gold Outflow:   \x1b[31m-${fmt(t.gold.total_verified_outgoing)}\x1b[0m  |  Net: ${fmt(t.gold.net_gold_ledger_flow)}`);
    console.log(`  Diamond Inflow:\x1b[32m+${fmt(t.diamond.total_verified_incoming)}\x1b[0m  |  Diamond Outflow:\x1b[31m-${fmt(t.diamond.total_verified_outgoing)}\x1b[0m  |  Net: ${fmt(t.diamond.net_diamond_ledger_flow)}`);

    console.log('\n  \x1b[1mTRANSACTION SOURCE BREAKDOWN:\x1b[0m');
    console.log(`  ----------------------------------------------------------------------`);
    console.log(`  • Admin Adjustments:   ${s.admin_adjustments.count} tx (Gold: +${fmt(s.admin_adjustments.gold_added)} / -${fmt(s.admin_adjustments.gold_deducted)}, Dia: +${fmt(s.admin_adjustments.diamond_added)} / -${fmt(s.admin_adjustments.diamond_deducted)})`);
    console.log(`  • Diamond -> Gold:     ${s.diamond_to_gold_exchanges.count} exchanges (Spent ${fmt(s.diamond_to_gold_exchanges.diamond_spent)} Dia → Received ${fmt(s.diamond_to_gold_exchanges.gold_received)} Gold)`);
    console.log(`  • Gold -> Diamond:     ${s.gold_to_diamond_conversions.count} conversions (Spent ${fmt(s.gold_to_diamond_conversions.gold_spent)} Gold → Received ${fmt(s.gold_to_diamond_conversions.diamond_received)} Dia)`);
    console.log(`  • Gifting / Transfers: Sent ${s.gifting.sent_count} (${fmt(s.gifting.gold_sent)} Gold) | Received ${s.gifting.received_count} (${fmt(s.gifting.diamonds_received)} Diamonds)`);
    console.log(`  • Gaming Activity:     ${s.gaming.rounds_count} rounds (Won ${fmt(s.gaming.gold_won)} | Bet ${fmt(s.gaming.gold_bet)} | Net: ${fmt(s.gaming.net_game_profit)})`);
    console.log(`  • Play Store IAP:      ${s.recharges_iap.completed_orders} orders (${fmt(s.recharges_iap.gold_credited)} coins credited)`);
    console.log(`  • Withdrawals:         ${s.withdrawals.requests_count} requests (${fmt(s.withdrawals.approved_diamonds)} diamonds approved)`);
    console.log('========================================================================\n');
}

async function adjustBalanceCli(operation, currency, amount, reason = 'Official administrative adjustment', note = '') {
    console.log(`\n\x1b[1;36mProcessing ${operation.toUpperCase()} ${fmt(amount)} ${currency.toUpperCase()}...\x1b[0m`);
    const res = await callWalletApi('adjust_balance', {
        operation: operation,
        currency: currency,
        amount: amount,
        reason: reason,
        note: note
    });

    if (!res.ok) {
        console.error('\x1b[1;31mOperation Failed:\x1b[0m', res.error);
        return;
    }

    const tx = res.transaction;
    console.log('\x1b[1;32m✓ TRANSACTION COMPLETED SUCCESSFULLY\x1b[0m');
    console.log(`Transaction ID:  ${tx.transaction_id} (${tx.reference})`);
    console.log(`Operation:       ${tx.operation.toUpperCase()} ${fmt(tx.amount)} ${tx.currency.toUpperCase()}`);
    console.log(`Previous:        Gold: ${fmt(tx.previous_balance.gold_coins)} | Diamonds: ${fmt(tx.previous_balance.diamond_coins)}`);
    console.log(`Updated:         Gold: ${fmt(tx.updated_balance.gold_coins)} | Diamonds: ${fmt(tx.updated_balance.diamond_coins)}`);
    console.log(`Timestamp:       ${tx.timestamp}`);
    console.log(`Audit Note:      ${tx.reason}`);
}

async function exchangeDiamondsCli(diamonds) {
    console.log(`\n\x1b[1;36mExchanging ${fmt(diamonds)} Diamonds to Gold (Rate 2:1)...\x1b[0m`);
    const res = await callWalletApi('exchange_diamonds_to_gold', {
        diamond_amount: diamonds
    });

    if (!res.ok) {
        console.error('\x1b[1;31mExchange Failed:\x1b[0m', res.error);
        return;
    }

    const ex = res.exchange;
    console.log('\x1b[1;32m✓ EXCHANGE EXECUTED SUCCESSFULLY\x1b[0m');
    console.log(`Exchange ID:     ${ex.exchange_id} (${ex.reference})`);
    console.log(`Rate:            ${ex.rate}`);
    console.log(`Diamonds Spent:  -${fmt(ex.diamonds_spent)}`);
    console.log(`Gold Received:   +${fmt(ex.gold_received)}`);
    console.log(`Previous:        Gold: ${fmt(ex.previous_balance.gold_coins)} | Diamonds: ${fmt(ex.previous_balance.diamond_coins)}`);
    console.log(`Updated:         Gold: ${fmt(ex.updated_balance.gold_coins)} | Diamonds: ${fmt(ex.updated_balance.diamond_coins)}`);
}

async function convertGoldCli(gold) {
    console.log(`\n\x1b[1;36mConverting ${fmt(gold)} Gold to Diamonds (Rate 2:1)...\x1b[0m`);
    const res = await callWalletApi('convert_gold_to_diamonds', {
        gold_amount: gold
    });

    if (!res.ok) {
        console.error('\x1b[1;31mConversion Failed:\x1b[0m', res.error);
        return;
    }

    const c = res.conversion;
    console.log('\x1b[1;32m✓ CONVERSION EXECUTED SUCCESSFULLY\x1b[0m');
    console.log(`Conversion ID:   ${c.conversion_id} (${c.reference})`);
    console.log(`Rate:            ${c.rate}`);
    console.log(`Gold Spent:      -${fmt(c.gold_spent)}`);
    console.log(`Diamonds Recv:   +${fmt(c.diamonds_received)}`);
    console.log(`Previous:        Gold: ${fmt(c.previous_balance.gold_coins)} | Diamonds: ${fmt(c.previous_balance.diamond_coins)}`);
    console.log(`Updated:         Gold: ${fmt(c.updated_balance.gold_coins)} | Diamonds: ${fmt(c.updated_balance.diamond_coins)}`);
}

async function printTransactions(limit = 25, source = 'all', currency = 'all') {
    console.log(`\n\x1b[1;36mFetching Ledger Transactions (Source: ${source}, Currency: ${currency}, Limit: ${limit})...\x1b[0m`);
    const res = await callWalletApi('get_transactions', {
        limit: limit,
        source: source,
        currency: currency
    });

    if (!res.ok) {
        console.error('\x1b[1;31mFailed to load transactions:\x1b[0m', res.error);
        return;
    }

    console.log(`\nTotal verified records found: ${res.total_count}`);
    console.log('-----------------------------------------------------------------------------------------------------------');
    console.log(' ID             | TIMESTAMP           | SOURCE                    | TYPE               | AMOUNT    | DETAILS');
    console.log('-----------------------------------------------------------------------------------------------------------');
    for (const tx of res.transactions) {
        const id = tx.transaction_id.padEnd(14).slice(0, 14);
        const ts = tx.timestamp.padEnd(19);
        const src = tx.source_label.padEnd(25).slice(0, 25);
        const typ = tx.transaction_type.padEnd(18).slice(0, 18);
        const sign = tx.direction === 'in' ? '+' : (tx.direction === 'out' ? '-' : '⇄');
        const amtStr = `${sign}${fmt(tx.amount, 0)} ${tx.currency_type.toUpperCase()}`.padEnd(18);
        console.log(` ${id} | ${ts} | ${src} | ${typ} | ${amtStr} | ${tx.description.slice(0, 40)}`);
    }
    console.log('-----------------------------------------------------------------------------------------------------------\n');
}

// -------------------------------------------------------------
// Interactive Web Dashboard Server
// -------------------------------------------------------------

function startWebDashboard(port = 3300) {
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, `http://localhost:${port}`);

        if (url.pathname === '/api/servers') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, default: currentServerKey, servers: Object.values(SERVERS) }));
            return;
        }

        if (url.pathname === '/api/server-status') {
            const srvKey = url.searchParams.get('server') || currentServerKey;
            const status = await probeServerStatus(srvKey);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(status));
            return;
        }

        if (url.pathname === '/api/overview') {
            const srvKey = url.searchParams.get('server') || currentServerKey;
            const rawUid = url.searchParams.get('user_id');
            const uid = rawUid !== null && rawUid !== '' ? parseInt(rawUid, 10) : parseInt(currentUserId, 10);
            if (!uid || isNaN(uid) || uid <= 0) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: 'Valid Account ID is required' }));
                return;
            }
            try {
                const data = await callWalletApi('get_overview', { user_id: uid }, srvKey);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(data));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: err.message }));
            }
            return;
        }

        if (url.pathname === '/api/adjust' && req.method === 'POST') {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', async () => {
                try {
                    const json = JSON.parse(body || '{}');
                    const srvKey = json.server || url.searchParams.get('server') || currentServerKey;
                    const result = await callWalletApi('adjust_balance', json, srvKey);
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message }));
                }
            });
            return;
        }

        if (url.pathname === '/api/exchange' && req.method === 'POST') {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', async () => {
                try {
                    const json = JSON.parse(body || '{}');
                    const srvKey = json.server || url.searchParams.get('server') || currentServerKey;
                    const action = json.direction === 'gold_to_dia' ? 'convert_gold_to_diamonds' : 'exchange_diamonds_to_gold';
                    const result = await callWalletApi(action, json, srvKey);
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message }));
                }
            });
            return;
        }

        if (url.pathname === '/api/reconcile' && req.method === 'POST') {
            let body = '';
            req.on('data', chunk => body += chunk);
            req.on('end', async () => {
                try {
                    const json = JSON.parse(body || '{}');
                    const srvKey = json.server || url.searchParams.get('server') || currentServerKey;
                    const result = await callWalletApi('reconcile_wallets', json, srvKey);
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: false, error: err.message }));
                }
            });
            return;
        }

        if (url.pathname === '/api/transactions') {
            const srvKey = url.searchParams.get('server') || currentServerKey;
            const rawUid = url.searchParams.get('user_id');
            const uid = rawUid !== null && rawUid !== '' ? parseInt(rawUid, 10) : parseInt(currentUserId, 10);
            const limit = parseInt(url.searchParams.get('limit') || '50', 10);
            const source = url.searchParams.get('source') || 'all';
            const currency = url.searchParams.get('currency') || 'all';
            if (!uid || isNaN(uid) || uid <= 0) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: 'Valid Account ID is required' }));
                return;
            }
            try {
                const data = await callWalletApi('get_transactions', {
                    user_id: uid,
                    limit: limit,
                    source: source,
                    currency: currency
                }, srvKey);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(data));
            } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: err.message }));
            }
            return;
        }

        // Render Web Dashboard HTML
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(getDashboardHtml(currentUserId, currentServerKey));
    });

    server.listen(port, () => {
        const srv = resolveServer(currentServerKey);
        console.log(`\n\x1b[1;32m========================================================================\x1b[0m`);
        console.log(`  \x1b[1;33mFINANCIAL WALLET MANAGEMENT WEB DASHBOARD RUNNING\x1b[0m`);
        console.log(`  Access URL:  \x1b[1;36mhttp://127.0.0.1:${port}\x1b[0m`);
        console.log(`  Default:     \x1b[1m${srv.label} (${srv.domain})\x1b[0m | User: ${currentUserId}`);
        console.log(`  Servers:     \x1b[1m${Object.values(SERVERS).map(s => s.domain).join(', ')}\x1b[0m`);
        console.log(`\x1b[1;32m========================================================================\x1b[0m\n`);
    });
}

function getDashboardHtml(initialUid, initialServerKey = 'fairystar') {
    const serversJson = JSON.stringify(SERVERS);
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Financial Wallet Management & Ledger Synchronization</title>
    <style>
        :root {
            --bg: #0b0f19;
            --surface: #151c2c;
            --surface-card: #1c2538;
            --border: #2a374f;
            --text-main: #f3f4f6;
            --text-muted: #94a3b8;
            --gold: #f59e0b;
            --gold-glow: rgba(245, 158, 11, 0.2);
            --diamond: #06b6d4;
            --diamond-glow: rgba(6, 182, 212, 0.2);
            --success: #10b981;
            --danger: #ef4444;
            --primary: #6366f1;
        }
        * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        body { background: var(--bg); color: var(--text-main); line-height: 1.5; padding: 24px; min-height: 100vh; }
        .container { max-width: 1200px; margin: 0 auto; }
        header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; padding-bottom: 16px; border-bottom: 1px solid var(--border); flex-wrap: wrap; gap: 12px; }
        .logo-area { display: flex; align-items: center; gap: 12px; }
        .logo-badge { background: linear-gradient(135deg, #f59e0b, #6366f1); width: 40px; height: 40px; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 20px; font-weight: bold; }
        .header-title h1 { font-size: 20px; font-weight: 700; color: #fff; }
        .header-title p { font-size: 13px; color: var(--text-muted); }
        .header-controls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .server-picker { display: flex; align-items: center; gap: 8px; background: var(--surface); padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border); }
        .server-picker span { font-size: 12px; color: var(--text-muted); font-weight: 600; }
        .server-picker select { background: var(--surface-card); border: 1px solid var(--border); color: #fff; font-size: 13px; padding: 5px 10px; border-radius: 6px; outline: none; font-weight: 600; cursor: pointer; }
        .srv-pill { font-size: 12px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); color: var(--text-muted); font-weight: 600; }
        .srv-pill.ok { color: #34d399; border-color: #10b98144; background: #10b98118; }
        .srv-pill.warn { color: #fbbf24; border-color: #f59e0b44; background: #f59e0b18; }
        .srv-pill.error { color: #f87171; border-color: #ef444444; background: #ef444418; }
        .user-picker { display: flex; align-items: center; gap: 8px; background: var(--surface); padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border); }
        .user-picker input { background: transparent; border: none; color: #fff; font-size: 14px; width: 110px; outline: none; font-weight: 600; }
        .user-picker button { background: var(--primary); color: #fff; border: none; padding: 6px 14px; border-radius: 6px; cursor: pointer; font-weight: 600; font-size: 13px; }
        .alert-banner { display: none; padding: 12px 16px; border-radius: 10px; margin-bottom: 18px; font-size: 13px; border: 1px solid #ef444444; background: #ef444418; color: #fca5a5; }
        .alert-banner.visible { display: block; }
        
        .user-hero { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 18px 24px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; }
        .user-info { display: flex; align-items: center; gap: 16px; }
        .avatar { width: 56px; height: 56px; border-radius: 50%; border: 2px solid var(--border); object-fit: cover; background: #222; }
        .user-details h2 { font-size: 18px; margin-bottom: 4px; }
        .badges { display: flex; gap: 8px; }
        .badge { font-size: 11px; padding: 2px 8px; border-radius: 4px; font-weight: 600; text-transform: uppercase; }
        .badge-vip { background: #3b82f622; color: #60a5fa; border: 1px solid #3b82f644; }
        .badge-svip { background: #ec489922; color: #f472b6; border: 1px solid #ec489944; }
        .badge-country { background: #10b98122; color: #34d399; border: 1px solid #10b98144; }

        .sync-banner { display: flex; align-items: center; gap: 8px; font-size: 13px; padding: 8px 14px; border-radius: 8px; background: #10b98118; color: #34d399; border: 1px solid #10b98133; }
        .sync-banner.error { background: #ef444418; color: #f87171; border-color: #ef444433; }

        /* Balance Cards */
        .grid-wallets { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 24px; }
        .wallet-card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 20px; position: relative; overflow: hidden; }
        .wallet-card.gold-card { box-shadow: 0 4px 24px var(--gold-glow); border-top: 3px solid var(--gold); }
        .wallet-card.dia-card { box-shadow: 0 4px 24px var(--diamond-glow); border-top: 3px solid var(--diamond); }
        .wallet-card .top-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
        .wallet-card .title { font-size: 13px; text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px; }
        .gold-card .title { color: var(--gold); }
        .dia-card .title { color: var(--diamond); }
        .wallet-card .balance-amount { font-size: 32px; font-weight: 800; margin-bottom: 8px; letter-spacing: -0.5px; }
        .wallet-card .sub-balances { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted); border-top: 1px solid var(--border); padding-top: 10px; margin-top: 12px; }

        /* Stats Strip */
        .stats-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 24px; }
        .stat-card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px; }
        .stat-card .label { font-size: 12px; color: var(--text-muted); margin-bottom: 4px; }
        .stat-card .val { font-size: 18px; font-weight: 700; }
        .val-in { color: var(--success); }
        .val-out { color: var(--danger); }

        /* Tabs & Operations */
        .ops-container { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; margin-bottom: 24px; overflow: hidden; }
        .tab-bar { display: flex; border-bottom: 1px solid var(--border); background: #111726; }
        .tab-btn { padding: 14px 24px; background: transparent; border: none; color: var(--text-muted); font-size: 14px; font-weight: 600; cursor: pointer; border-bottom: 2px solid transparent; transition: all 0.2s; }
        .tab-btn.active { color: #fff; border-bottom-color: var(--primary); background: var(--surface); }
        .tab-pane { padding: 24px; display: none; }
        .tab-pane.active { display: block; }

        .form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; margin-bottom: 16px; }
        .form-group label { display: block; font-size: 12px; font-weight: 600; color: var(--text-muted); margin-bottom: 6px; }
        .form-group input, .form-group select { width: 100%; padding: 10px 14px; background: var(--surface-card); border: 1px solid var(--border); border-radius: 8px; color: #fff; font-size: 14px; outline: none; }
        .form-group input:focus, .form-group select:focus { border-color: var(--primary); }

        .btn-submit { background: var(--primary); color: #fff; border: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; font-size: 14px; cursor: pointer; transition: opacity 0.2s; }
        .btn-submit:hover { opacity: 0.9; }

        /* Transactions Table */
        .ledger-box { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 20px; }
        .ledger-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
        .filters { display: flex; gap: 10px; }
        .filters select { background: var(--surface-card); border: 1px solid var(--border); color: #fff; padding: 6px 12px; border-radius: 6px; font-size: 13px; }
        
        table { width: 100%; border-collapse: collapse; font-size: 13px; }
        th { text-align: left; padding: 12px 14px; color: var(--text-muted); border-bottom: 1px solid var(--border); font-weight: 600; text-transform: uppercase; font-size: 11px; }
        td { padding: 12px 14px; border-bottom: 1px solid var(--border); }
        tr:hover td { background: rgba(255, 255, 255, 0.02); }
        .badge-source { font-size: 11px; padding: 3px 8px; border-radius: 4px; font-weight: 600; }
        .source-admin { background: #ec489922; color: #f472b6; }
        .source-exchange { background: #3b82f622; color: #60a5fa; }
        .source-game { background: #10b98122; color: #34d399; }
        .source-gift { background: #f59e0b22; color: #fbbf24; }
        .source-iap { background: #8b5cf622; color: #a78bfa; }
        .source-with { background: #ef444422; color: #f87171; }
    </style>
</head>
<body>
    <div class="container">
        <header>
            <div class="logo-area">
                <div class="logo-badge">✦</div>
                <div class="header-title">
                    <h1 id="dashTitle">Fairy Star — Financial Wallet Management</h1>
                    <p id="dashSubtitle">Database &amp; Ledger Synchronized System (fairystarvoice.online)</p>
                </div>
            </div>
            <div class="header-controls">
                <div class="server-picker">
                    <span>Server:</span>
                    <select id="serverSelect" onchange="switchServer()">
                        <option value="fairystar">Fairy Star (fairystarvoice.online)</option>
                        <option value="sukoonstar">Sukoon Star (sukoonstar.online)</option>
                    </select>
                </div>
                <span class="srv-pill" id="serverStatusPill">Checking...</span>
                <div class="user-picker">
                    <span>Account ID:</span>
                    <input type="number" id="targetUidInput" value="${initialUid}" placeholder="User ID">
                    <button onclick="loadUser()">Load</button>
                </div>
            </div>
        </header>

        <div class="alert-banner" id="errorBanner"></div>

        <!-- User Profile Hero -->
        <div class="user-hero" id="userHero">
            <div class="user-info">
                <img class="avatar" id="uAvatar" src="https://fairystarvoice.online/uploads/profiles/default.png" alt="">
                <div class="user-details">
                    <h2 id="uName">Loading Account...</h2>
                    <div class="badges">
                        <span class="badge badge-country" id="uCountry">PK</span>
                        <span class="badge badge-vip" id="uVip">VIP 0</span>
                        <span class="badge badge-svip" id="uSvip">SVIP 0</span>
                    </div>
                </div>
            </div>
            <div class="sync-banner" id="syncStatus">
                <span>●</span> Synchronizing...
            </div>
        </div>

        <!-- Wallets Grid -->
        <div class="grid-wallets">
            <div class="wallet-card gold-card">
                <div class="top-row">
                    <span class="title">Gold Wallet (Coins)</span>
                    <span class="badge" style="background:#f59e0b22; color:#f59e0b;">Primary Gaming & Gifting</span>
                </div>
                <div class="balance-amount" id="goldAmount">0.00</div>
                <div class="sub-balances">
                    <span>Canonical (user_coins): <strong id="canonGold">0.00</strong></span>
                    <span>Users Mirror: <strong id="mirrorGold">0.00</strong></span>
                </div>
            </div>

            <div class="wallet-card dia-card">
                <div class="top-row">
                    <span class="title">Diamond Wallet</span>
                    <span class="badge" style="background:#06b6d422; color:#06b6d4;">Platform Earnings & Cashout</span>
                </div>
                <div class="balance-amount" id="diaAmount">0.00</div>
                <div class="sub-balances">
                    <span>Canonical (user_coins): <strong id="canonDia">0.00</strong></span>
                    <span>Users Mirror: <strong id="mirrorDia">0.00</strong></span>
                </div>
            </div>
        </div>

        <!-- Stats Grid -->
        <div class="stats-grid">
            <div class="stat-card">
                <div class="label">Total Gold Inflow</div>
                <div class="val val-in" id="goldIn">+0.00</div>
            </div>
            <div class="stat-card">
                <div class="label">Total Gold Outflow</div>
                <div class="val val-out" id="goldOut">-0.00</div>
            </div>
            <div class="stat-card">
                <div class="label">Total Diamond Inflow</div>
                <div class="val val-in" id="diaIn">+0.00</div>
            </div>
            <div class="stat-card">
                <div class="label">Total Diamond Outflow</div>
                <div class="val val-out" id="diaOut">-0.00</div>
            </div>
        </div>

        <!-- Operations Area -->
        <div class="ops-container">
            <div class="tab-bar">
                <button class="tab-btn active" onclick="showTab('adjustTab')">Adjust Balance (Admin)</button>
                <button class="tab-btn" onclick="showTab('exchangeTab')">Currency Exchange (2:1)</button>
                <button class="tab-btn" onclick="showTab('reconcileTab')">Wallet Health & Healing</button>
            </div>

            <!-- Tab 1: Adjust Balance -->
            <div class="tab-pane active" id="adjustTab">
                <form onsubmit="handleAdjust(event)">
                    <div class="form-row">
                        <div class="form-group">
                            <label>Currency</label>
                            <select id="adjCurrency">
                                <option value="gold">Gold Coins</option>
                                <option value="diamond">Diamonds</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Operation</label>
                            <select id="adjOp">
                                <option value="add">Add Balance (+)</option>
                                <option value="deduct">Deduct Balance (-)</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Amount</label>
                            <input type="number" id="adjAmount" step="1000" placeholder="e.g. 100000" required>
                        </div>
                    </div>
                    <div class="form-row">
                        <div class="form-group">
                            <label>Reason (Audit Ledger)</label>
                            <select id="adjReason">
                                <option value="Official administrative adjustment">Official administrative adjustment</option>
                                <option value="Customer compensation">Customer compensation</option>
                                <option value="Promotion / bonus reward">Promotion / bonus reward</option>
                                <option value="Refund and reversal">Refund and reversal</option>
                                <option value="System reconciliation">System reconciliation</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Audit Memo / Note</label>
                            <input type="text" id="adjNote" placeholder="Detailed reference notes...">
                        </div>
                    </div>
                    <button type="submit" class="btn-submit">Process Adjustment & Audit Log</button>
                </form>
            </div>

            <!-- Tab 2: Currency Exchange -->
            <div class="tab-pane" id="exchangeTab">
                <form onsubmit="handleExchange(event)">
                    <div class="form-row">
                        <div class="form-group">
                            <label>Conversion Direction</label>
                            <select id="exDirection">
                                <option value="dia_to_gold">Diamond → Gold (2 Diamonds = 1 Gold)</option>
                                <option value="gold_to_dia">Gold → Diamond (2 Gold = 1 Diamond)</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Amount to Spend</label>
                            <input type="number" id="exAmount" step="2" placeholder="e.g. 50000" required>
                        </div>
                    </div>
                    <button type="submit" class="btn-submit">Execute Synchronized Conversion</button>
                </form>
            </div>

            <!-- Tab 3: Reconcile -->
            <div class="tab-pane" id="reconcileTab">
                <p style="margin-bottom: 16px; color: var(--text-muted); font-size: 14px;">
                    Ensures canonical <code>user_coins</code> and mirror <code>users</code> tables maintain 100% agreement.
                    If any drift occurs due to concurrent requests, this locks the account atomically and synchronizes the mirror.
                </p>
                <button type="button" class="btn-submit" onclick="handleReconcile()">Run Full Wallet Reconciliation Now</button>
            </div>
        </div>

        <!-- Ledger Table -->
        <div class="ledger-box">
            <div class="ledger-head">
                <h3 style="font-size: 16px;">Unified Multi-Source Transaction Ledger</h3>
                <div class="filters">
                    <select id="filterSource" onchange="loadLedger()">
                        <option value="all">All Sources</option>
                        <option value="admin">Admin Adjustments</option>
                        <option value="exchange">Exchanges (Diamond→Gold)</option>
                        <option value="conversion">Conversions (Gold→Diamond)</option>
                        <option value="game">Gaming Activity</option>
                        <option value="gifting">Gifting & Transfers</option>
                        <option value="recharge">IAP Recharges</option>
                        <option value="withdrawal">Withdrawals</option>
                    </select>
                    <select id="filterCurrency" onchange="loadLedger()">
                        <option value="all">All Currencies</option>
                        <option value="gold">Gold Coins</option>
                        <option value="diamond">Diamonds</option>
                    </select>
                </div>
            </div>

            <div style="overflow-x: auto;">
                <table>
                    <thead>
                        <tr>
                            <th>TX ID</th>
                            <th>Timestamp</th>
                            <th>Source</th>
                            <th>Type</th>
                            <th>Amount</th>
                            <th>Actor / Reference</th>
                            <th>Description</th>
                        </tr>
                    </thead>
                    <tbody id="ledgerBody">
                        <tr><td colspan="7" style="text-align: center; color: var(--text-muted);">Loading ledger transactions...</td></tr>
                    </tbody>
                </table>
            </div>
        </div>
    </div>

    <script>
        const SERVERS = ${serversJson};
        let currentServer = localStorage.getItem('wallet_active_server') || '${initialServerKey}';
        if (!SERVERS[currentServer]) currentServer = 'fairystar';
        let currentUid = null;

        function activeServer() {
            return SERVERS[currentServer] || SERVERS.fairystar;
        }

        function saveServerUid(serverId, uid) {
            try {
                const map = JSON.parse(localStorage.getItem('wallet_server_uids') || '{}');
                map[serverId] = String(uid || '');
                localStorage.setItem('wallet_server_uids', JSON.stringify(map));
            } catch {}
        }

        function loadServerUid(serverId) {
            try {
                const map = JSON.parse(localStorage.getItem('wallet_server_uids') || '{}');
                if (typeof map[serverId] === 'string') return map[serverId];
            } catch {}
            const def = SERVERS[serverId]?.defaultUserId;
            return def ? String(def) : '';
        }

        function showBannerError(msg) {
            const b = document.getElementById('errorBanner');
            if (!msg) {
                b.className = 'alert-banner';
                b.innerText = '';
            } else {
                b.className = 'alert-banner visible';
                b.innerText = msg;
            }
        }

        function resetDashboardView(statusLabel) {
            const srv = activeServer();
            document.getElementById('uName').innerText = statusLabel || 'No account loaded';
            document.getElementById('uAvatar').src = srv.baseUrl + '/uploads/profiles/default.png';
            document.getElementById('uCountry').innerText = '—';
            document.getElementById('uVip').innerText = 'VIP 0';
            document.getElementById('uSvip').innerText = 'SVIP 0';
            document.getElementById('syncStatus').className = 'sync-banner';
            document.getElementById('syncStatus').innerHTML = '<span>●</span> Waiting';
            document.getElementById('goldAmount').innerText = '0.00';
            document.getElementById('canonGold').innerText = '0.00';
            document.getElementById('mirrorGold').innerText = '0.00';
            document.getElementById('diaAmount').innerText = '0.00';
            document.getElementById('canonDia').innerText = '0.00';
            document.getElementById('mirrorDia').innerText = '0.00';
            document.getElementById('goldIn').innerText = '+0.00';
            document.getElementById('goldOut').innerText = '-0.00';
            document.getElementById('diaIn').innerText = '+0.00';
            document.getElementById('diaOut').innerText = '-0.00';
            document.getElementById('ledgerBody').innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">No records loaded for ' + srv.label + '.</td></tr>';
        }

        function updateServerBranding(dbName) {
            const srv = activeServer();
            document.getElementById('serverSelect').value = srv.id;
            document.getElementById('dashTitle').innerText = srv.label + ' — Financial Wallet Management';
            document.getElementById('dashSubtitle').innerText = 'Database & Ledger Synchronized System — ' + srv.domain + ' (' + (dbName || srv.dbLabel) + ')';
            document.title = srv.label + ' — Financial Wallet Management';
        }

        async function checkServerStatus() {
            const pill = document.getElementById('serverStatusPill');
            pill.className = 'srv-pill';
            pill.innerText = 'Checking...';
            try {
                const res = await fetch('/api/server-status?server=' + encodeURIComponent(currentServer));
                const st = await res.json();
                if (st.ok && st.worker_ok) {
                    pill.className = 'srv-pill ok';
                    pill.innerText = 'Connected (' + (st.db_name || activeServer().dbLabel) + ')';
                    updateServerBranding(st.db_name);
                } else if (st.api_ok) {
                    pill.className = 'srv-pill warn';
                    pill.innerText = 'API OK • Upload Blocked';
                    if (st.error) showBannerError(st.error);
                } else {
                    pill.className = 'srv-pill error';
                    pill.innerText = 'Offline';
                    if (st.error) showBannerError(st.error);
                }
            } catch (e) {
                pill.className = 'srv-pill error';
                pill.innerText = 'Status Error';
            }
        }

        async function switchServer() {
            const prevUid = document.getElementById('targetUidInput').value.trim();
            saveServerUid(currentServer, prevUid);
            currentServer = document.getElementById('serverSelect').value;
            localStorage.setItem('wallet_active_server', currentServer);
            const nextUid = loadServerUid(currentServer);
            document.getElementById('targetUidInput').value = nextUid;
            currentUid = nextUid ? parseInt(nextUid, 10) : null;
            showBannerError('');
            updateServerBranding();
            resetDashboardView(currentUid ? 'Loading account...' : 'Enter Account ID for ' + activeServer().label);
            await checkServerStatus();
            if (currentUid) {
                await loadUser();
            }
        }

        function showTab(tabId, btnEl) {
            document.querySelectorAll('.tab-pane').forEach(el => el.classList.remove('active'));
            document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
            document.getElementById(tabId).classList.add('active');
            const btn = btnEl || (typeof event !== 'undefined' && event.target);
            if (btn) btn.classList.add('active');
        }

        function fmt(n) {
            return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }

        async function loadUser() {
            const raw = document.getElementById('targetUidInput').value.trim();
            saveServerUid(currentServer, raw);
            currentUid = raw ? parseInt(raw, 10) : null;
            showBannerError('');
            if (!currentUid || isNaN(currentUid) || currentUid <= 0) {
                resetDashboardView('Enter Account ID for ' + activeServer().label);
                return;
            }
            await Promise.all([loadOverview(), loadLedger()]);
        }

        async function loadOverview() {
            try {
                const res = await fetch('/api/overview?user_id=' + encodeURIComponent(currentUid) + '&server=' + encodeURIComponent(currentServer));
                const data = await res.json();
                if (!data.ok) {
                    showBannerError('[' + activeServer().domain + '] ' + (data.error || 'Failed to load overview'));
                    resetDashboardView('Unavailable on ' + activeServer().label);
                    return;
                }

                if (data.server && data.server.db_name) {
                    updateServerBranding(data.server.db_name);
                }

                const u = data.user;
                const b = data.balances;
                const t = data.financial_totals;

                document.getElementById('uName').innerText = u.name + ' (ID: ' + u.id + ')';
                document.getElementById('uAvatar').src = u.profile_url
                    ? (u.profile_url.startsWith('http') ? u.profile_url : (activeServer().baseUrl + '/' + u.profile_url.replace(/^\\//, '')))
                    : (activeServer().baseUrl + '/uploads/profiles/default.png');
                document.getElementById('uCountry').innerText = u.country || 'PK';
                document.getElementById('uVip').innerText = 'VIP ' + u.vip_level;
                document.getElementById('uSvip').innerText = 'SVIP ' + u.svip_level;

                const syncEl = document.getElementById('syncStatus');
                if (b.reconciliation.in_sync) {
                    syncEl.className = 'sync-banner';
                    syncEl.innerHTML = '<span>✓</span> Synchronized (user_coins ≡ users)';
                } else {
                    syncEl.className = 'sync-banner error';
                    syncEl.innerHTML = '<span>⚠</span> Discrepancy Detected';
                }

                document.getElementById('goldAmount').innerText = fmt(b.canonical.gold_coins);
                document.getElementById('canonGold').innerText = fmt(b.canonical.gold_coins);
                document.getElementById('mirrorGold').innerText = fmt(b.mirror.gold_coins);

                document.getElementById('diaAmount').innerText = fmt(b.canonical.diamond_coins);
                document.getElementById('canonDia').innerText = fmt(b.canonical.diamond_coins);
                document.getElementById('mirrorDia').innerText = fmt(b.mirror.diamond_coins);

                document.getElementById('goldIn').innerText = '+' + fmt(t.gold.total_verified_incoming);
                document.getElementById('goldOut').innerText = '-' + fmt(t.gold.total_verified_outgoing);
                document.getElementById('diaIn').innerText = '+' + fmt(t.diamond.total_verified_incoming);
                document.getElementById('diaOut').innerText = '-' + fmt(t.diamond.total_verified_outgoing);
            } catch (e) {
                showBannerError('[' + activeServer().domain + '] Overview error: ' + e.message);
                console.error(e);
            }
        }

        async function loadLedger() {
            const src = document.getElementById('filterSource').value;
            const curr = document.getElementById('filterCurrency').value;
            const tbody = document.getElementById('ledgerBody');
            tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">Loading ledger transactions...</td></tr>';

            try {
                const res = await fetch(\`/api/transactions?user_id=\${encodeURIComponent(currentUid)}&server=\${encodeURIComponent(currentServer)}&source=\${encodeURIComponent(src)}&currency=\${encodeURIComponent(curr)}&limit=50\`);
                const data = await res.json();
                if (!data.ok) {
                    tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--danger);">' + (data.error || 'Failed to load transactions') + '</td></tr>';
                    return;
                }
                if (!data.transactions.length) {
                    tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">No records found matching filters.</td></tr>';
                    return;
                }

                tbody.innerHTML = data.transactions.map(tx => {
                    let srcClass = 'source-admin';
                    if (tx.source.includes('exchange')) srcClass = 'source-exchange';
                    if (tx.source.includes('game')) srcClass = 'source-game';
                    if (tx.source.includes('gift')) srcClass = 'source-gift';
                    if (tx.source.includes('iap')) srcClass = 'source-iap';
                    if (tx.source.includes('with')) srcClass = 'source-with';

                    const sign = tx.direction === 'in' ? '+' : (tx.direction === 'out' ? '-' : '⇄');
                    const color = tx.direction === 'in' ? 'var(--success)' : (tx.direction === 'out' ? 'var(--danger)' : '#fff');

                    return \`<tr>
                        <td><strong>\${tx.transaction_id}</strong></td>
                        <td style="color:var(--text-muted);">\${tx.timestamp}</td>
                        <td><span class="badge-source \${srcClass}">\${tx.source_label}</span></td>
                        <td>\${tx.transaction_type}</td>
                        <td style="color:\${color}; font-weight:700;">\${sign}\${fmt(tx.amount)} \${tx.currency_type.toUpperCase()}</td>
                        <td style="color:var(--text-muted);">\${tx.actor} <br><small>\${tx.reference || ''}</small></td>
                        <td>\${tx.description}</td>
                    </tr>\`;
                }).join('');
            } catch (e) {
                tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--danger);">Failed to load ledger: ' + e.message + '</td></tr>';
            }
        }

        async function handleAdjust(e) {
            e.preventDefault();
            if (!currentUid) return alert('Enter a valid Account ID first.');
            const payload = {
                server: currentServer,
                user_id: currentUid,
                currency: document.getElementById('adjCurrency').value,
                operation: document.getElementById('adjOp').value,
                amount: parseFloat(document.getElementById('adjAmount').value),
                reason: document.getElementById('adjReason').value,
                note: document.getElementById('adjNote').value
            };

            const res = await fetch('/api/adjust', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const j = await res.json();
            if (j.ok) {
                alert('Success (' + activeServer().domain + '): ' + j.message);
                document.getElementById('adjAmount').value = '';
                document.getElementById('adjNote').value = '';
                await loadUser();
            } else {
                alert('Error (' + activeServer().domain + '): ' + j.error);
            }
        }

        async function handleExchange(e) {
            e.preventDefault();
            if (!currentUid) return alert('Enter a valid Account ID first.');
            const payload = {
                server: currentServer,
                user_id: currentUid,
                direction: document.getElementById('exDirection').value,
                diamond_amount: parseFloat(document.getElementById('exAmount').value),
                gold_amount: parseFloat(document.getElementById('exAmount').value)
            };

            const res = await fetch('/api/exchange', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const j = await res.json();
            if (j.ok) {
                alert('Success (' + activeServer().domain + '): ' + j.message);
                document.getElementById('exAmount').value = '';
                await loadUser();
            } else {
                alert('Error (' + activeServer().domain + '): ' + j.error);
            }
        }

        async function handleReconcile() {
            if (!currentUid) return alert('Enter a valid Account ID first.');
            const res = await fetch('/api/reconcile', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ server: currentServer, user_id: currentUid })
            });
            const j = await res.json();
            if (j.ok) {
                alert('Success (' + activeServer().domain + '): ' + j.message);
                await loadUser();
            } else {
                alert('Error (' + activeServer().domain + '): ' + j.error);
            }
        }

        // Initialize per-server state cleanly
        (async function init() {
            const storedUid = loadServerUid(currentServer);
            document.getElementById('targetUidInput').value = storedUid;
            currentUid = storedUid ? parseInt(storedUid, 10) : null;
            updateServerBranding();
            await checkServerStatus();
            if (currentUid) {
                await loadUser();
            } else {
                resetDashboardView('Enter Account ID for ' + activeServer().label);
            }
        })();
    </script>
</body>
</html>`;
}

// -------------------------------------------------------------
// Main CLI Entrypoint
// -------------------------------------------------------------

async function main() {
    const args = process.argv.slice(2);
    const getArg = (flag) => {
        const idx = args.indexOf(flag);
        return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : null;
    };

    if (args.includes('--server') || args.includes('--domain')) {
        const sArg = getArg('--server') || getArg('--domain');
        currentServerKey = resolveServer(sArg).id;
    }

    if (args.includes('--user')) {
        currentUserId = parseInt(getArg('--user'), 10);
    }

    if (args.includes('--web') || args.includes('--serve')) {
        const port = parseInt(getArg('--port') || '3300', 10);
        startWebDashboard(port);
        return;
    }

    if (args.includes('--status')) {
        const st = await probeServerStatus(currentServerKey);
        console.log(JSON.stringify(st, null, 2));
        return;
    }

    if (args.includes('--overview')) {
        await printOverview(currentUserId);
        return;
    }

    if (args.includes('--add-gold')) {
        const amt = parseFloat(getArg('--add-gold'));
        const reason = getArg('--reason') || 'Official administrative adjustment';
        await adjustBalanceCli('add', 'gold', amt, reason);
        return;
    }

    if (args.includes('--deduct-gold')) {
        const amt = parseFloat(getArg('--deduct-gold'));
        const reason = getArg('--reason') || 'Official administrative adjustment';
        await adjustBalanceCli('deduct', 'gold', amt, reason);
        return;
    }

    if (args.includes('--add-diamond')) {
        const amt = parseFloat(getArg('--add-diamond'));
        const reason = getArg('--reason') || 'Official administrative adjustment';
        await adjustBalanceCli('add', 'diamond', amt, reason);
        return;
    }

    if (args.includes('--deduct-diamond')) {
        const amt = parseFloat(getArg('--deduct-diamond'));
        const reason = getArg('--reason') || 'Official administrative adjustment';
        await adjustBalanceCli('deduct', 'diamond', amt, reason);
        return;
    }

    if (args.includes('--exchange-diamond')) {
        const amt = parseFloat(getArg('--exchange-diamond'));
        await exchangeDiamondsCli(amt);
        return;
    }

    if (args.includes('--convert-gold')) {
        const amt = parseFloat(getArg('--convert-gold'));
        await convertGoldCli(amt);
        return;
    }

    if (args.includes('--transactions') || args.includes('--ledger')) {
        const limit = parseInt(getArg('--limit') || '25');
        const src = getArg('--source') || 'all';
        const curr = getArg('--currency') || 'all';
        await printTransactions(limit, src, curr);
        return;
    }

    // Default: print overview
    await printOverview(currentUserId);
}

main().catch(console.error);
