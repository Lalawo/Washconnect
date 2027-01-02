# National operations

Report of the whole network, configuration releases and the sync state of stations.

## Report

`GET /api/v1/network-report?from&to&regionId&partnerId&branchId` (`reports.read`), page `/network-report`. A partner sees its own stations only. Days are Viet Nam days, at most 366.

- Wash counts, wash value and collected money come from the same code as `/dashboard/bi`, so the two reports cannot disagree.
- **Value** is what finished washes were sold for, after discounts. Refunded washes and washes paid with a package count as 0. A discount is spread over the services of its order by listed price.
- **Collected** is payments minus refunds in the period.
- **Payments** counts the orders created in the period by their payment status now.
- **Wait** is payment to call at a kiosk, arrival to the first wash step at the counter. **Service** is the wash itself.
- **New customer**: no finished wash before the period in the stations shown. Cars without a customer profile count by plate.
- **Machine use and downtime** are shares of the whole time, 24 hours a day, since the machine was registered. Downtime is lost connection, reported faults and emergency stops; overlapping causes count once.
- **Station offline**: an active station whose devices have all lost their connection.

History of actions stays in the audit log (`/logs`), which also records every release.

## Configuration releases

Page `/config-releases`, platform administrators only (`devices.manage`). A release is one version of:

| Device | Settings |
| --- | --- |
| Kiosk | welcome text, notice, seconds to the waiting screen, seconds until the QR expires, payment methods switched off |
| Gateway | seconds between status reports and between command checks |

A field that is left out keeps its value on the device. Prices, services and wash workflows have their own approval and are not part of a release. Kiosks receive them through the same version check.

1. **Draft**: content and target (chosen stations, chosen partners or the whole network).
2. **Check**: every kiosk and gateway of the target is checked. One that would be left without any way to pay, or whose program is too old to confirm a version, is not compatible and is skipped.
3. **Publish**: the version can no longer be changed. An older release that still waits on the same device is replaced.
4. **Delivery**: the device gets it with its next heartbeat. The server waits while the device has an unpaid order, a paid order or a running wash, and the kiosk itself keeps its old configuration until it is back on the waiting screen.
5. **Confirmation**: a release is applied only when the device says that it runs that version. If it cannot use it, a kiosk goes back to the previous configuration and reports the error. A connected device that does not confirm within 30 minutes is marked as failed. It still turns to applied when it confirms later.

A device that is offline receives the release when it is back. A station added after the publication does not receive it: start a new version from the old one. Stopping a release affects only devices that have not received it; to go back, publish a new version with the old values. The values a device had before are kept in `config_release_devices.previous`.

## Offline and sync

Page `/network-sync` (`GET /api/v1/network-sync`, `devices.read`) lists devices that are offline, behind or still have messages to send. A device is behind when it has run an older configuration for more than 10 minutes, or when a release waits for it or failed.

| Without a network | What happens |
| --- | --- |
| Kiosk | Sells nothing new and never decides by itself that a customer has paid. What already happened waits in the browser and is sent in order later. |
| Gateway | Keeps its links to the machines; events wait on disk. |
| Machine | A running wash goes on, no new car gets permission. |

Selling while offline is not offered. It would need its own policy for prices, limits and who carries the loss of a payment that never arrives.

## Heartbeat fields

`POST /api/device/heartbeat` takes `appliedConfigVersion` (version in use), `configError` (why the newest one could not be used) and `outboxPending`. Programs that do not send them keep working and show as "Chưa báo".
