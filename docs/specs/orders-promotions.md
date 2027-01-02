# Orders, payment status and promotions (Phase 08)

## Order status
Derived from the order, its visit, its kiosk session and its transactions (`lib/orderStatus.ts`); nothing stores it twice, so it cannot drift.

`pending_payment`, `confirmed` (counter), `queued` (kiosk, paid), `in_service`, `ready`, `completed`, `cancelled`, `failed` (machine or station fault).
Payment: `pending`, `processing` (wallet request open), `paid`, `failed`, `refunded`, `partially_refunded`.

A payment is `paid` only from a verified wallet or bank callback, a cashier, a package, corporate credit, or a discount that brings the total to zero. A kiosk showing a QR code proves nothing.

## Cancelling
`POST /v1/orders/{id}/cancel`, permission `operations.write`, before the wash starts. Locks session, visit, order, the same order as the kiosk and the callbacks.
Posted money is never erased: what was taken becomes an open amount owed (`kiosk_credits`) that staff refund with the existing steps. A held package use goes back, corporate credit gets a reversing entry, the promotion use is given back.
A wallet callback that arrives after the cancellation also becomes an amount owed.

## Promotions
Tables `promotions`, `promotion_vouchers`, `promotion_redemptions`; `wash_orders.discount_amount` and the snapshot `wash_orders.discount`.

- A promotion applies by itself or needs a voucher code, never both. One promotion for one order; the best one wins.
- Scope: services, vehicle types, stations, channels (counter, kiosk), period, minimum order, total uses, uses for one plate.
- A partner drafts for its own stations. Only the platform activates; an activated promotion is changed by the platform only.
- The server quotes (`POST /v1/operations/visits/{id}/discount-quote`, `POST /device/quotes`) and works the amount out again when the order is made, with the promotion row locked, so a limit holds under parallel sales.
- A package order takes no discount. Listed prices are untouched, so a promotion does not need a new launch approval.
- Uses of cancelled and failed orders do not count against a limit.

## Queue settings
System settings `queue.call_timeout_seconds` (180) and `queue.max_missed_calls` (2), on the System settings page.

## Environment
| Variable | Use |
| --- | --- |
| `PAYMENT_SANDBOX` | `true` offers the sandbox (test) e-wallets on a hosted server. Set it on staging only. Without it production never shows a test wallet. |

## Screens
`/wash-orders` orders of every channel, `/promotions`, the voucher field in both counter workflows, the voucher screen of the web kiosk (kiosk-web 1.5.0). A kiosk on an older version keeps selling at the listed price.

## Tests
`artifacts/api-server/test/orders-promotions.integration.test.ts`.
