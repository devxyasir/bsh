#!/usr/bin/env node
/**
 * Alias entrypoint for the Financial Wallet Management & Ledger Synchronization Tool.
 * Forwards execution to ./wallet_tool.mjs so both `node wallet.mjs` and
 * `node wallet_tool.mjs` behave identically.
 */
import './wallet_tool.mjs';
