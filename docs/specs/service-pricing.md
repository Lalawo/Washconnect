# Services, prices and the bays that run them (Phase 06)

## When a service is sold

`GET /v1/tenancy/locations/{id}/service-availability` judges each service of a station on eight conditions, in this order: catalog, partner right, switched on at the station, vehicle type, wash model, working bay, approved price, sales channel. `lib/stationServices.ts` is the only place that decides this. The kiosk, the counter and the customer app read `wash_services`, which is rebuilt from it each time a list is requested.

- A station without wash models or vehicle types keeps its hand-made service list, as before.
- A service with no compatibility rule runs on every wash model of the station.
- Without a choice of bays, a service runs in every active bay of a fitting wash model. `station_service_bays` narrows that; the shared queue and a kiosk with its own bay both follow it.

## Prices

- Order: the station's price, then the partner's, then the platform's. Within a record, `vehicle_prices` holds prices per vehicle type and `price` covers the others.
- `service_price_policies` is the allowed range. The platform's range binds every price, a partner's range lies inside it and binds that partner's stations. A range for one vehicle type replaces the general range for that type.
- A price is checked when proposed and again when approved (`PRICE_OUT_OF_RANGE`), for each vehicle type at the price it would pay.
- A new range never changes a price in use. The station page shows prices that fall outside.
- Platform prices take effect at once. Partner and station prices wait for the platform, and nobody approves their own.

## Launch approval

A launch approval signs the price each service applies at the station, including its prices per vehicle type. When an applied price changes, or a planned price starts, the station needs a new launch approval before it sells again. This rule existed before this Phase and was kept. Sales channels and the choice of bays are daily settings and are not signed.

## Left for Phase 08

Promotions and discount vouchers are applied to an order and need its price snapshot, so they are built with the order changes.
