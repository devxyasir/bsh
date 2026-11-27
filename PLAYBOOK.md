# PLAYBOOK — replicating the voice-app console on a new target

This is the process used for `bigstarvoice.online` (and its `fairystar` /
`kingstar` clones). Use it on another voice-chat app you own or are authorised
to test, with your own accounts.

---

## 1. Scope and authorisation

- Written permission / ownership of the app and domain.
- Use owned accounts only. Record every write and its before/after.
- Never write to other users, never delete data, never mass-DM/ban real users.
- Keep a footprint log from the first write.

## 2. Recon

1. Get the app binary or web build; note package id, API host, User-Agent
   (`Dart/3.x (dart:io)` for Flutter).
2. Capture traffic (HTTP Toolkit / mitmproxy / Burp) while using the app:
   - login, profile, balance, mall, gifts, room join, chat, DMs, VIP pages.
3. Save captures per feature; they reveal endpoint names and WebSocket URLs.
4. Check common paths: `/admin/`, `/api/`, `robots.txt`, `*.php`.
5. DNS/subdomains: `api.`, `admin.`, `ws.`, `livekit.`, `cdn.`.

## 3. Endpoint discovery

Probe a curated name list per feature (404 vs JSON is the signal).
The console already contains the lists used for Big Star; start there.

Common families to try:

- user: `get_user_details.php`, `get_all_users.php`, `User_Coins_Balance_API.php`,
  `update_profile.php`, `Admin_Change_User_ID_API.php`, `level.php`,
  `ban_user.php`, `admin_ban_user.php`, `admin_unban_user.php`
- social: `follow_user.php`, `unfollow_user.php`, `friend_api.php`
- chat: `get_conversations.php`, `get_conversation_messages.php`,
  `send_chat_message.php`, `delete_conversation.php`, `/ws/chat`
- rooms: `rooms.php`, `get_room_users.php`, `join_room.php`, `room_seats.php`,
  `room_kick.php`, `create_room.php`, `/ws` (room socket)
- gifts: `get_all_gifts.php`, `send_gift.php`, `/ws/gifts`
- finance: `coin_seller_api.php`, `private_red_envelope.php`,
  `transfer_diamonds_user_to_user.php`, `exchange_diamond_to_gold.php`
- rewards: `invite_api.php`, `newcomer_reward_api.php`, `birthday_gift_api.php`,
  `daily_signin_api.php`, `cumulative_recharge_api.php`
- identity: `badge_api.php`, `vip_management.php`, `get_livekit_token.php`
- admin-ish: file names starting `admin_`, `Admin_`; test required-field errors
  to learn parameters.

Record for each: required params, auth needed?, response shape, write/read.

## 4. High-yield checks (what actually paid off)

1. **IDOR reads:** `get_user_details.php?user_id=` (also leaks `api_token`),
   `get_all_users.php`, `get_rooms`, `get_room_users`, `get_backpack`.
2. **Unauthenticated writes:** item grant (`admin_send_item.php`), badge
   assign/unassign (`badge_api.php`), invite apply, follow/unfollow, seat
   occupy/switch/vacate, join room, room unban (`admin_unban_user.php`, JSON).
3. **Static/global tokens:** grep JS/APK for `token`, `secret`, `appSecret`.
4. **SQL injection:** try `'` on every `limit`/`category`/`search`; error-based
   `EXTRACTVALUE` gives ~30 chars/request. Use it for read-only schema and
   targeted values; never dump mass PII or password hashes.
5. **WebSockets:** try `/ws/chat`, `/ws/gifts`, `/ws/game-win`, `/ws` with
   `?user_id=&room_id=`. Discover actions from client code/captures
   (`join_room`, `send_message`, `send_gift`, `take_seat`). Check authz
   (sender spoof, kicked users).
6. **LiveKit/voice:** `get_livekit_token.php` (POST user_id, room_id); decode
   JWT `video.canPublish`. Seat users to unlock publish.
7. **Rewards:** claim endpoints; test replay, spoofed user_id, eligibility flags.
8. **Admin surface:** `/admin/` login handler, bcrypt in `admins`, API tokens
   embedded in admin JS, id-only auth checks. Crack weak bcrypt only if
   authorised; keep results private.

## 5. Data model to query (MySQL examples)

Adapt names to the target:

- `users(id, unique_user_id, username, name, country, gender, vip_level,
  svip_level, sending_level, sending_exp, gold_coins, diamond_coins,
  api_token, fcm_token, last_device_id, is_banned, …)`
- `user_follows(follower_id, following_id)`
- `rooms(id, name, creator_id, is_private, password, lock_pin_code, …)`
- `room_participants(room_id, user_id, banned_until)`, `room_seats`,
  `room_kickouts`, `user_bans`
- `chat_messages / chat_conversations` (DMs), `room_messages` (room chat)
- `gifts`, `mall_items`, `backpack`
- `admins(id, username, password, role)`, `badges`, `user_badges`
- `user_vips`, `user_svips`, `invite_binds`, `invite_income_claims`

## 6. Build the console

Clone this repo and adapt:

1. `console/server.mjs`
   - `CONFIG.baseUrl`, `DOMAINS`, tokens (`MASTER_TOKEN`, `API_TOKEN`,
     `SESSION_COOKIE`) via env.
   - `/api/game/*` only if the target uses the same provider.
   - Static map: add every new `*.js`/`*.css`.
2. `console/public/index.html`
   - `DOMAIN_IDS` per-domain account id.
3. UI modules
   - keep `nav.js` (sidebar/header/dashboard), `reorg.js` (card grouping),
     `subtabs.js` (one card at a time), `picker.js` (searchable selects).
   - add tabs per feature: rooms/chat/gifts/fans/leaderboard/credentials.
4. SQLi helpers in `app.js` (`fastExtractFull`, `fastQuery`) are reused by many
   tabs; keep them.
5. Theme: warm editorial (limestone/ivory/olive/terracotta). See `app.css`.

## 7. New target: what to change

Placeholders to fill for the new app:

```
DOMAIN            = https://newapp.example
API_HOST          = api.newapp.example (if separate)
STATIC_TOKEN      = <from client>
USER_TOKEN        = <owned account api_token>
SESSION_COOKIE    = PHPSESSID=…
WS_ROOM           = wss://newapp.example/ws
WS_CHAT           = wss://newapp.example/ws/chat
WS_GIFTS          = wss://newapp.example/ws/gifts
LIVEKIT_API       = /get_livekit_token.php
ADMIN_PATH        = /admin/
SQLI_ENDPOINT     = <endpoint>?<param>=
```

Then:
1. Re-run §3 discovery; delete endpoint modules that don't exist and add new ones.
2. Re-map tables in §5 if names differ.
3. Update `get_user_details` field names used by the UI (vip, level, tokens).
4. Test each tab against one owned account; fix empty states.
5. Add the domain to the header switcher if multiple installs share code.

## 8. Test discipline

- Owned accounts only. Small amounts for money flows; log deltas.
- Reversible writes: grant → note; unban → note; follow → unfollow.
- Never mass-apply writes (invite/follow/ban) to third-party accounts.
- After each session: close sockets, stop LiveKit, clear seats, restore rooms.
- Update `PENTEST_SUMMARY.md` findings and `Footprint`.

## 9. Deploy (Hostinger Node app)

- Repo root, Start `npm start`, Entry `console/server.mjs`, Node 20/22, no build.
- Env: `CONSOLE_USER`, `CONSOLE_PASS`, `SESSION_SECRET`, `DEFAULT_TARGET`.
- Login at `/login`; health `/healthz`; TCP port from `process.env.PORT`.
- Outbound HTTPS must be allowed to the target and provider hosts.

## 10. New chat bootstrap

New sessions do not inherit memory. Put the repo in the same folder and paste:

```
Read attack/AGENTS.md and attack/PLAYBOOK.md.
Target: <new domain>. Owned accounts: <ids>.
Continue the authorised test; follow the repo rules; update the summary.
```

Or ask for a subagent with the same text + the task (subagents also start with
no memory, so the files/prompt are the handoff).
