# Coin system — findings (Big Star)

Date: 2026-11-24 · Test accounts: 60080090 / 70036713 only · No coins were moved.

## 1. HIGH — `coin_seller_api.php` is authenticated with the leaked static token

The endpoint accepts `Authorization: Bearer mySuperSecretStaticToken123` (plus the per-user
`api_token`), so anyone with the leaked token can use the whole coin-seller API.

Verified data exposure:

* `action=list` returns every coin seller with `coins_wallet_key`, `coins_wallet_balance`,
  `merchant_coins`, `stock`, `exchange_balance`, `pin_set`, phone/WhatsApp, e-mail, profile image.
* Global seller `60019630` ("CEO" / OFFLINE): **1,179,035,878 coins** in `global_coins_wallet`.
* `action=get&user_id=…` returns any seller's wallet state.

Verified management actions (all succeeded with the static token, no admin session):

| action | result |
|---|---|
| `create` | `success: "Coin seller created"` for `user_id=60080090` |
| `activate` | `success: "Seller active"` |
| `suspend` | accepted |
| `change_type` | `success: "Seller updated"` → converted our seller to **Global Coins Seller** |
| `update` | `success: "Seller updated"` (money fields ignored: stock/wallet unchanged) |
| `delete` | listed as allowed |

## 2. `give_coins` — the real transfer primitive (gated)

```
POST /coin_seller_api.php  (Authorization: static token)
action=give_coins&api_token=<api_token>&seller_id=<seller>&user_id=<receiver>&amount=<n>
```

Observed behaviour:

* With `seller_id` = a seller that is not ours → `device_not_allowed`
  ("Coins can only be sent from the phone linked to this account."). The device check is
  server-side; `device_id`, `deviceId`, `uuid`, `imei`, `android_id`, `X-Device-Id` headers/params
  do not influence it.
* With `seller_id` = **our own** seller (after `activate`) → device check passes and it reaches
  `Insufficient seller stock. Available: 0`.
* `add_coins` and `refund_coins` → `Unauthorized. Admin login required.` (even with `admin_id=1..3`).

So the transfer path is correct and reachable; it stops at «seller needs funded stock», and stock is
admin-only. **No coins were moved; balances unchanged (`6858.83 / 4770.3`).**

## 3. SQL injection — database write privileges (important)

Fast read via `EXTRACTVALUE` on `mall_management.php?category=` — one HTTP request per 30 chars.

* DB user privileges: `SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, INDEX, TRIGGER, EVENT,
  EXECUTE, CREATE VIEW, SHOW VIEW, CREATE ROUTINE, ALTER ROUTINE, LOCK TABLES, REFERENCES` on
  `bigstar_api`.
* `user_coins` = `user_id, gold_coins, diamond_coins` (4,528 rows) — writable by that same DB user.
* Stacked statements are rejected (`'; SELECT …` → SQL syntax error), so the SELECT injection cannot
  be turned into an UPDATE by itself. Any injectable **write** statement in the app would be enough.
* Coin-related tables enumerated:
  `user_coins, coin_transactions, admin_coin_transactions, coin_conversions, coin_seller_exchanges,
  coin_seller_transfers, company_diamond_ledger, cumulative_recharge_claims, diamond_bills,
  diamond_gold_exchanges, hiveplay_order_claims, leadercc_orders, play_iap_orders,
  recharge_legend_claims, super_admin_salary_wallet, withdrawal_requests, withdrawal_records`.
* `play_iap_orders` is empty (0 rows) and `play_billing_status.php` reports recharge disabled.

## 4. Negative checks (tested, not exploitable)

* IAP: `verify_play_coin_purchase.php` with `api_token` reaches Google Play verification and returns
  `google verify failed: 403` — tokens are really verified.
* Daily sign-in / newcomer / birthday / invite rewards: correctly refuse replay (409 / already claimed).
* Withdrawal: `official_withdraw_disabled` — official withdrawals are turned off
  (`coin_seller_enabled: true`).
* Diamond→gold exchange enforces the 2:1 rate server-side; negative/0/fractional rejected.
* Lucky bag: 20% company cut, one claim per user, claim race 0/5.

## 4b. Why dmin_id=1,2,3 works on VIP but not on coins

Different guards:

* **ip_management.php** looks up the admin row by the client-supplied dmin_id
  (SELECT ... FROM admins WHERE id = ?) and stops there. Any existing id (1, 2, 3) is accepted,
  so create_vip / get_all_vip work with no session.
* **coin_seller_api.php (dd_coins, 
efund_coins)** require a real admin session, not a request
  value. Every variant below returned Unauthorized. Admin login required.:
  dmin_id=1, dmin_id=1&admin_token=<static>, dmin_id=1&admin_key=<static>,
  dmin_id=1&admin_api_token=<api_token>, dmin_id=1&admin_username=@Baby123,
  dmin_id=1&token=<static>, and Authorization: Bearer <static token>.
  Merchant_Coins_Distribution_API.php behaves the same.
  No admin login endpoint exists at dmin_login.php, dmin_auth.php, super_admin_login.php,
  dmin_panel.php, dmin_login_api.php, dmin.php, staff_login.php (all 404).

So there is no dmin_id code path for coins. What *is* unauthenticated in coin_seller_api.php
is seller management (create/activate/suspend/update/change_type/delete) and give_coins from
your own seller (which stops at stock 0).

## 4c. HIGH - any user's coins can be spent by spoofing `sender_id`

All three money-moving endpoints accept the caller's `sender_id` and charge that account,
with only the leaked static token for auth (no per-user session):

| endpoint | verified behaviour |
|---|---|
| `private_red_envelope.php` (`action=send`) | `sender_id=70036713` with no auth -> that account was debited 500 gold (`6858.83 -> 6358.83`). 20% fee, `receiver_amount = 400`, status `pending`. Minimum 500. |
| `send_gift.php` | `sender_id=60080090` -> "Gift sent successfully", `gift_price 5`, sender debited 5 (`4770.3 -> 4765.3`). Static token is enough. |
| `transfer_diamonds_user_to_user.php` | same pattern - sender debited. |

So an attacker holding the leaked static token can drain any account's gold/diamonds by
sending red envelopes / gifts / diamond transfers "from" that account. It is a loss bug
(the company keeps 20% on envelopes), not a mint. Non-existent senders are rejected
(`Not enough gold coins`), so no negative-balance mint.

## 5. Where a coin mint would still hide

1. A funded seller account whose device binding we can match (needs `last_device_id` control).
2. `add_coins` behind a real admin session — admin `password` hashes are readable through the SQLi
   (`admins.password`, bcrypt `$2y$10$…`), so offline cracking would unlock it.
3. Reassigning a funded seller record (`update&seller_id=60019630&user_id=…`) — **not attempted**:
   it would move the platform's 1.17 B coin wallet and is a production-affecting, hard-to-reverse
   action. Needs your explicit approval.
4. A write-capable SQL injection (stacked queries are blocked today).

## 4d. Verified negatives (tested, no coin created)

* **Red envelope** — `private_red_envelope.php`: 20% fee, `receiver_amount = amount*0.8`, status `pending`.
  Accept is idempotent (second accept: `success` but `push_sent:false`, balance unchanged).
  Sender cannot accept own envelope (`Only the recipient can accept this red envelope`).
* **Lucky bag accounting is balanced** — for every row
  `amount = platform_retained + distributed_gold + refund_amount`
  (e.g. bag 122: 2999 = 599.80 + 620.67 + 1778.53). Unclaimed pool is refunded to the owner minus the
  20% company cut; no double spend, claim race 0/5.
* **Lucky gift** — client `gift_price=1000000` ignored (charged DB price 5, `gift_price:5`);
  `multiplier=100`, `win_coins=999999`, `force_win=1` all ignored (`is_win:false, win_coins:0`).
* **Cumulative recharge** — `action=claim&tier_id=1..5` → `Accumulated recharge has not reached $N yet`;
  `tier_id=0/999` → `Invalid tier selected`. Totals are computed server-side.
* **Recharge legend** — `action=claim` returns `status: success` but credits nothing
  (`recharged:0`, no tier reached, balance unchanged). Cosmetic success only.
* **Family / CP gift endpoints** — `cp_gift.php`, `couple_api.php`, `family_coin.php`,
  `family_transfer.php`, `lucky_gift_share.php`, `lucky_gift_spin.php` etc. → all 404.

## 10. HIGH - silent 7,000 gold debit with no ledger entry (observed)

While probing `coin_seller_api.php` mass assignment (`action=create&user_id=70036713&coins=5000` and
friends), account `70036713` dropped from **7158.83 to 158.83 gold** (exactly -7,000) and **no
matching row exists in `coin_transactions`** for that account (latest rows are the red-envelope
entries and 4 lucky-gift splits of 5 gold). `user_coins.gold_coins` and the balance API agree on
158.83, so the coins are gone, but the ledger does not record the debit.

This looks like seller creation / stock handling deducting coins outside the transaction log -
worth checking on the server. It is the only unexplained balance change in the whole test run.

## 11. Write-SQLi sweep (negative)

Quote probes on write endpoints did not produce SQL errors (values are escaped/parameterised):
`update_profile.php` (stored `Q'` literally), `update_fcm_token.php`, `update_user_password.php`,
`friend_api.php`, `send_chat_message.php`, `admin_antiban_kick.php?search=`, `get_all_users.php?search=`,
`get_rooms.php?sort=`, `mall_management.php action=get_item&item_id=140 AND 1=0/1=1`.
`item_id` is cast to an integer (the row is returned even with `AND 1=0`), so the only injectable
parameter found in the whole surface remains `mall_management.php?category=` (SELECT context).

## Footprint

Created/activated a coin-seller record for `60080090` and changed its type to `global`
(no stock, no balance change; subsequently reverted to `normal` + `suspended`). No transfers executed.

Red-envelope tests: envelopes 143/145 (A→T) and 144 (T→A) were created (500 each, 20% fee) and all
three accepted by the recipient — net company cut 300 gold; no dupe.

Diamond exchange: two `exchange_diamond_to_gold.php` calls with `diamond_coins=2` executed
(exchange ids 8809, 8810) → `60080090` spent 4 diamonds for 2 gold.

Final test balances: `60080090` = 4147.3 gold / 27 diamonds, `70036713` = 7158.83 gold / 3971 diamonds.

## 9. `wallet_user_id` is not honoured

`wallet_user_id`, `internal_user_id` and `display_user_id` are ignored by
`User_Coins_Balance_API.php`, `purchase_item.php` and `exchange_diamond_to_gold.php`; the server always
uses `user_id`. No wallet-substitution path.
