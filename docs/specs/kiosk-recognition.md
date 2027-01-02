# Kiosks and vehicle recognition (Phase 07)

## Two engines

The plate reader and the vehicle classifier are separate. Each has its own input, table and confidence, so one can fail or be replaced without the other.

| | Plate reader | Vehicle classifier |
| --- | --- | --- |
| Sent to | `POST /device/anpr/events` | `POST /device/classifications` |
| Stored in | `anpr_events`, `vehicle_recognition_results` | `vehicle_classification_results` |
| Confirm below | `anpr.confirm_below_percent` (90) | `classification.confirm_below_percent` (80) |

- The classifier sends its own label. `vehicle_classification_mappings` turns it into a vehicle type. A label without a mapping is `unmapped`, a low confidence is `needs_confirmation`.
- Results are paired by `anprExternalEventId`, or by the same bay or lane within 10 seconds.
- `vehicleCategory` in a plate event is still accepted and recorded as a result of the engine `camera`. Those cameras give no confidence for it, so it counts as sure, as the kiosk did before.
- A person's answer is stored beside the engine's answer and never replaces it.
- A simulated result carries `simulated = true` and is labelled in the portal. The kiosk's technician panel sends such results.
- Images are optional: `POST /device/recognition-images` returns a private upload address. Without object storage it answers 503 and recognition works without images. Only people with access to the station's operations can open an image.

## Vehicle type and price

- `GET /device/config` lists the exact vehicle types sold and `vehiclePrices` of each package. `POST /device/visits` accepts `vehicleTypeCode`. A type without a price for the package is refused.
- The kiosk asks the customer only when the engine is unsure and the answer changes the price or the packages.
- A kiosk that does not send `vehicleTypeCode` sells at the usual price of the class, as before.
- The counter uses the same rule (`pricingRuleFor`, `counterPrice`).

## Kiosk management

`/kiosks` lists kiosks in the user's scope. A profile shows where it sells, its services, payment methods, screen, recognition of the last 24 hours and recent events. Screen text and disabled payment methods are stored in `devices.configuration.kiosk`. A disabled method is also refused by the server. Assignment to bays and lanes, connection keys and remote commands stay on their existing pages.

## Not verified with hardware

No real camera or classifier has been connected. Both engines were tested with simulated input only.
