# Project: Big Star console (attack/)

Authorised security testing of voice-chat apps owned by the account owner.
Only ever test apps/accounts you own or have written permission to test.
Use the owned test accounts; never write to third-party users.

## Layout

- `console/server.mjs` — Node 18+ HTTP server, **zero dependencies**.
  - Static files from `console/public` (whitelist `STATIC_FILES`).
  - `/api/proxy` — forwards any endpoint server-side (no CORS).
  - `/api/config`, `/api/target` — active domain.
  - `/api/game/*` — provider crypto (AES-128-ECB + MD5 sign).
  - `/api/wm/status|config|daily-race` — owned WM Live account, server-side login.
  - `/healthz` — public health check; everything else behind `/login`.
- `console/public/*.js` — one module per tab; all UI logic.
  - `app.js` core + SQLi oracle (`fastExtractFull`), tables, tabs host.
  - `nav.js` sidebar/header/dashboard; `reorg.js` card consolidation;
    `subtabs.js` one-card-at-a-time switcher.
  - Feature tabs: `rooms.js`, `roomlive.js`, `chat.js`, `fans.js`,
    `myfans.js`, `leaderboard.js`, `credleak.js`, `picker.js`, etc.
  - `wmdaily.js` — WM Daily Booster tab + direct route `/wmdaily`.
- `attack/*.md` — findings (`PENTEST_SUMMARY.md`, `COIN_FINDINGS.md`,
  `GAME_FINDINGS.md`, `PLAYBOOK.md`).
- Probe scripts live in `%TEMP%\opencode\bigstar_extract\*.py` and
  `attack\game_*.js`, `attack\gift_ws_test.js` (not in repo).

## Run locally

```powershell
cd "C:\Users\Arham\Desktop\big star\attack"
npm start                     # node console/server.mjs  → :31337
# login: admin / password in console/.console-password
```

## Deploy (Hostinger Node web app)

- Repo: `github.com/devxyasir/bsh`, branch `main`
- Root `./`, Start `npm start`, Entry `console/server.mjs`, Node 20/22, no build
- Env: `CONSOLE_USER`, `CONSOLE_PASS`, `SESSION_SECRET`, `DEFAULT_TARGET`
- WM: `WM_PASSWORD` (or save it from the WM password card), optional `WM_EMAIL`,
  `WM_USER_ID`, `WM_BASE`
- Health check `/healthz` (public); login at `/login`

## WM Daily Booster

- URL: `/wmdaily` (direct) or sidebar → **WM Live → Daily Booster**.
- Multi-account: add each owned WM account from the **Accounts** card (label,
  email, and password or refresh token). The server logs in to verify, then
  stores the credentials in `console/.wm-accounts.json` (git-ignored, mode 0600)
  and runs the race for the selected account. Secrets are never returned to the
  browser. If WM rejects a saved password (`invalid_credentials`), paste the
  `refreshToken` from the WM signup/login response; the server falls back to
  `/api/auth/refresh` and saves the rotated token.
- Bootstrap: if no accounts file exists, the default account is seeded from
  `WM_EMAIL` + `WM_PASSWORD`/`console/.wm-password`. `WM_ACCOUNTS` can supply
  an initial JSON array. Never commit any credential file.
- `GET /api/wm/accounts` — public account list (no secrets; includes
  `hasRefreshToken`).
- `POST /api/wm/accounts` — `{label,email,password|refreshToken,confirm:"SAVE"}`;
  verifies the WM login/refresh and saves/updates.
- `POST /api/wm/accounts/delete` — `{id,confirm:"DELETE"}`.
- `GET /api/wm/status?accountId=` — day, reward, `canClaim`, coins/diamonds.
- `POST /api/wm/daily-race` — `{accountId,workers,multiplier,confirm:"RACE"}`;
  fires `workers × multiplier` parallel claims (max 60) for that account. Only
  runs when `canClaim` is true. Sequential claims pay once; the parallel burst
  is the confirmed TOCTOU. Once per UTC day per account.
- The exploit was proven on 2026-11-27: 10 parallel claims → 10,000 coins
  (`totalClaims` 1 → 11). Record future runs in the WM findings log.

## Target map (bigstarvoice.online family)

- Three installs: bigstarvoice.online, fairystarvoice.online, kingstarvoice.online
  (same code, different DB/users). Switch via header → `/api/target`.
- Auth is mostly absent; static token `mySuperSecretStaticToken123` is accepted by
  many endpoints; per-user `api_token` leaks via `get_user_details.php`.
- High-value endpoints (see PLAYBOOK.md §4 for the full list):
  `get_user_details.php`, `get_all_users.php`, `rooms.php`, `get_room_users.php`,
  `join_room.php`, `room_seats.php`, `room_kick.php`, `admin_unban_user.php`,
  `follow_user.php`, `followers`, `invite_api.php`, `badge_api.php`,
  `newcomer_reward_api.php`, `birthday_gift_api.php`, `coin_seller_api.php`,
  `send_chat_message.php`, `get_conversation_messages.php`, `ws/chat`, `ws/gifts`,
  `ws/game-win`, `get_livekit_token.php`.
- SQLi oracle: `mall_management.php?action=get_all_items&category=` →
  `EXTRACTVALUE` read, ~30 chars/request. Read-only; no stacked queries.

## Rules for this repo

- Owned accounts only; record deltas; restore state where possible.
- Never delete data, agencies, or third-party items.
- Every write goes in `PENTEST_SUMMARY.md` Footprint.
- Keep the console UI/UX (warm editorial theme, sidebar, pills).
- Do not commit `.console-password`, `.console-secret`, or `.wm-password`.
- Before changes: `git status`; commits are short lowercase (`deploy auth + port`).

## New chat bootstrap

A fresh chat has no memory of earlier sessions. Paste:

> Read `attack/AGENTS.md` and `attack/PLAYBOOK.md` first. Continue the
> authorised pentest of <domain> using owned accounts. Follow the repo rules.

## Reusing for another app

See `attack/PLAYBOOK.md` §7–§9: clone the console, change `CONFIG`/`DOMAINS`/
`DOMAIN_IDS`, re-run endpoint discovery, then deploy the same way.
