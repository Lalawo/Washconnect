# Stations and their resources (Phase 04 and 05)

## Flow

1. The platform administrator creates a station at `/stations/new`: details, partner, address, vehicle types, operating model, wash models, quantities, review. Details alone make a draft.
2. Creating it generates bays, lanes, machines and the list of devices to install from the approved resource profiles.
3. A technician assigned to the station pairs each device, tests it and runs the validation (SmartWash `/staff/installation`, or `/station-resources/:id` in the portal).
4. When validation passes the station becomes `ready`. It starts selling only after the existing launch approval.

| Status | Name | Set by |
| --- | --- | --- |
| unassigned | Draft | creation |
| setup | Installing | generation, or a required device taken off |
| ready | Ready for activation | validation only |
| active | Operating | launch approval |
| suspended, maintenance, closed | | administrator |

## Resource profiles

- A profile says which bays, machines, lanes and devices one set of a wash model needs. The station profile holds what the whole station shares.
- Only a draft can be edited. Approving it retires the earlier version; stations keep the version they were generated from.
- A profile never holds addresses, serial numbers or passwords.
- The layouts for 2W-HAW, 4W-HW and 4W-DW are drafts to review with the business.

## Rules

- Generation is idempotent: the same `requestKey` returns the same station, and a station has one generation per version.
- Changing quantities later goes through a change request. Applying it keeps resources whose key did not change, keeps removed ones in history, and is refused while a resource to remove is in use.
- Pairing checks the device type, model, protocol, capabilities, serial number and that the device is not in use elsewhere.
- Only a real test counts. A device that reports to the server itself is tested from what the server has seen; anything inside the station network is tested by the gateway. Nobody can mark a test as passed by hand.
- Simulated results are stored with source `simulator`, labelled in the interface and never count.
- Safety devices also need the gateway to report `safetyOk`.

## Who can do what

| | Platform administrator | Partner | Technician |
| --- | --- | --- | --- |
| Profiles | edit, approve | | |
| Create, generate, apply changes | yes | | |
| Request a change | yes | own stations | |
| Pair, test, validate | yes | own stations | assigned stations |

## Gateway

The gateway is a device with its own key (see `docs/kiosk-device-api.md`), paired to the gateway position of the station.

- `GET /api/device/station/devices` returns the paired devices of its station with connection details. The password is only ever returned here.
- `POST /api/device/station/connection-tests` with `{"results":[{"deviceId":12,"passed":true,"safetyOk":true,"latencyMs":8,"message":""}]}` records the results. Ids outside the station come back in `unknown`.

The gateway program, the controller protocol, live state and commands are in `docs/specs/device-gateway.md`.

## Environment variables

| Name | Meaning |
| --- | --- |
| `DEVICE_CREDENTIALS_KEY` | 32 random bytes in base64 (`openssl rand -base64 32`). Without it device passwords cannot be stored. Keep a copy: changing it makes stored passwords unreadable. |
| `DEVICE_SIMULATOR` | `true` shows the simulated test and accepts data of simulated devices outside development. Leave unset in production. |
