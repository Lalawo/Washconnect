# Station gateway and device protocol

The gateway (`artifacts/station-gateway`) is a small Node.js 22 program that runs inside a station. It keeps the links to controllers and cameras and talks to WashConnect for them, over HTTPS that it opens itself. No port of the station is open to the internet.

```
WashConnect API  <-- HTTPS, gateway key --  Station gateway  <-- WC-MCU/1 --> controller (MCU)
                                                             <-- HTTP ------- ANPR camera
                                                             --- probe -----> overview camera, payment terminal
```

**Tested with the simulator only.** No real controller, camera or payment terminal has been connected yet. Test each real device model on site, with the emergency stop within reach, before it washes a car.

## Who decides what

1. The order module sells and confirms payment. It knows nothing about machines.
2. The server gives the controller a **permission** (`authorize_wash`) for one paid car that is called to the bay. It never says "start".
3. The controller starts by itself, and only when the car is in place, the interlock is closed and no emergency stop is pressed. It may refuse any command.

The emergency stop must be wired in hardware. Nothing here replaces it, and it can only be released at the machine.

### When the server refuses a command

`authorize_wash`, `test_program` and `reset_error` can move a machine. They are refused with 409 when the device is disconnected or its state is older than 60 seconds (`DEVICE_NOT_CONNECTED`), when it has not reported its safety state (`SAFETY_UNKNOWN`), when the emergency stop is pressed (`ESTOP`), the interlock is open (`INTERLOCK_OPEN`, except for `reset_error`) or a wash is running (`WASH_IN_PROGRESS`). They are checked again when the gateway takes them, live at most 60 seconds, and are dropped when the link is lost, so nothing old runs after a reconnect. People cannot send `authorize_wash` or `cancel_wash`.

### When something is lost

| Lost | What happens |
| --- | --- |
| Controller to gateway | After 15 seconds of silence: logged, shown as offline, moving commands dropped. A running wash goes on, the controller owns it. The gateway dials again after 1, 2, 4 ... 30 seconds. |
| Gateway to server | Events, plate reads and answers wait in `outbox.ndjson`, in order, also across a restart. No new car gets permission. |
| Gateway stops | After the minutes set in the system settings without a signal the server logs `connection.lost` once for each device. |

## WC-MCU/1

TCP, the controller listens (port 4100), one gateway at a time. One JSON object per line, UTF-8, at most 4096 bytes.

**Handshake.** `secret` is the connection key entered for the device in WashConnect; it never goes over the wire. HMAC is HMAC-SHA256 in lower-case hex.

| From | Line |
| --- | --- |
| controller | `{"t":"hello","v":1,"serial":"SN1","model":"X","fw":"1.0.0","nonce":"<32 hex>"}`, a simulator adds `"sim":true` |
| gateway | `{"t":"auth","v":1,"nonce":"<32 hex>","mac":HMAC(secret,"gateway:"+mcuNonce+":"+gatewayNonce)}` |
| controller | `{"t":"ready","mac":HMAC(secret,"controller:"+mcuNonce+":"+gatewayNonce)}`, or `{"t":"denied"}` and close |

The serial number must be the one registered. After `ready` both sides use `key = HMAC(secret,"session:"+mcuNonce+":"+gatewayNonce)` as 32 raw bytes, and every line is

```
<first 32 hex characters of HMAC(key, side + ":" + json)> <json>
```

`side` is `gateway` or `controller`, whoever writes the line. The JSON carries `n`, which counts up from 1 in each direction. A wrong signature or a repeated `n` closes the connection. The lines are signed, not encrypted: keep the devices on their own network.

**Messages.**

| From | Message | Meaning |
| --- | --- | --- |
| gateway | `ping` | every 5 seconds; the controller answers `pong` |
| controller | `status {state, safety:{estop, interlockOk, vehicleInPosition}, error?, message?}` | every 5 seconds and on every change |
| gateway | `cmd {id, type, payload}` | the same id twice is answered again, never run again |
| controller | `ack {id, status, code?, message?}` | `accepted` (running), `done`, `refused`, `failed` |
| controller | `evt {id, type, age, visitId?, code?, message?, data?}` | kept and sent again until `evt-ok`; `age` is how many milliseconds ago it happened, so no clock is needed |
| gateway | `evt-ok {id}` | stored on disk in the gateway |

States: `idle`, `armed` (has permission, waits for the car), `washing`, `fault`, `estop`, `maintenance`.

**Commands.**

| Type | Payload | The controller |
| --- | --- | --- |
| `request_status` | | sends `status` |
| `authorize_wash` | `visitId, washModel, programId, optionsMask, plannedSeconds, validSeconds, stages[{sequenceNo, stageCode, deviceFunction, seconds}]` | arms for this one car, forgets it after `validSeconds`; `done` means armed |
| `cancel_wash` | `visitId` | disarms if it holds this car and has not started |
| `stop_wash` | | stops the running wash and sends `wash.faulted` |
| `reset_error` | | leaves `fault`; refused while the emergency stop is pressed |
| `test_program` | `programId` | runs one program without a car |

Refusal codes: `ESTOP`, `INTERLOCK_OPEN`, `BUSY`, `FAULT`, `UNKNOWN_PROGRAM`, `UNKNOWN_COMMAND`.

**Events.** `wash.started`, `stage.completed {sequenceNo}`, `wash.completed {counters}`, `wash.faulted` with `code`. Losing the link must never start, stop or repeat anything in the controller.

## Cameras and other devices

| Device | Protocol | What the gateway does |
| --- | --- | --- |
| ANPR camera | `HTTP_API` | The camera posts to `http://<gateway>:4180/cameras/<deviceId>/events` with Basic authentication (user name and password of its connection): `{"plate":"51H12345","confidence":97,"eventId":"...","capturedAt":"...","direction":"entry","vehicle":{"label":"suv","confidence":91}}`. Only `plate` and `confidence` are required. The lane and direction come from where the camera was paired. |
| Overview camera | `RTSP`, `ONVIF` | Checks every 30 seconds that it answers. Video does not go through the gateway. |
| Payment terminal | any | Checks that it answers. It never confirms a payment: only the payment provider does, to the server. |
| Anything else | | Shown as not connected, with the reason. |

Not built: the own formats of camera makers (Hikvision, Dahua), Modbus and OPC UA. Each needs the register map or the message format of a real device; it is one new file in `src/adapters`.

## Gateway API

All with the key of the gateway. See also `docs/specs/station-resources.md`.

- `GET /api/device/station/devices`, every 60 seconds.
- `POST /api/device/station/status`, every 15 seconds and on change: `{"devices":[{"deviceId":12,"connected":true,"machineState":"idle","safety":{"estop":false,"interlockOk":true},"errorCode":null,"message":"","firmwareVersion":"1.0.0","simulated":false}]}`.
- `POST /api/device/station/commands` with `{"connectedDeviceIds":[12]}`, every 3 seconds. Only these devices get commands.
- `X-Device-Id: 12` on `/events`, `/anpr/events`, `/classifications` and `/commands/{id}/ack`: the gateway speaks for a device paired in its own station. `X-Device-Simulated: true` labels the data.

## Running it

```
pnpm --filter @workspace/station-gateway run build
WASHCONNECT_URL=https://... WASHCONNECT_GATEWAY_KEY=wcd_... node artifacts/station-gateway/dist/main.mjs
```

| Name | Meaning |
| --- | --- |
| `WASHCONNECT_URL`, `WASHCONNECT_GATEWAY_KEY` | required; the key is made on the Devices page for the gateway |
| `GATEWAY_DATA_DIR` | where messages wait, default `./data`; use a disk that survives a restart |
| `GATEWAY_LISTEN_PORT` | port for cameras, default 4180 |

Run it under systemd or another supervisor that restarts it.

**Simulator.** Give a controller the protocol `WC_MCU`, the address of the computer and a connection key, then:

```
SIM_SERIAL=<serial of the device> SIM_SECRET=<connection key> node artifacts/station-gateway/dist/simulate.mjs
```

It always says it is a simulator. Everything it causes is labelled "Mô phỏng", and it never makes a station ready. A hosted server accepts simulated data only with `DEVICE_SIMULATOR=true`: set it on staging, never in production.

## Monitoring

`/device-monitor` ("Giám sát thiết bị") shows the gateway, the live state and safety of each device, the event log and the commands. Reading needs `devices.read`, commands need `devices.manage`, both limited to the person's own stations.
