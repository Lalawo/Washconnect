import type { Server } from "node:http";
import { AnprCameraAdapter, cameraReceiver } from "./adapters/camera";
import { McuAdapter } from "./adapters/mcu";
import { ProbeAdapter } from "./adapters/probe";
import { offline, type Answer, type DeviceAdapter, type DeviceCommand, type DeviceState, type Host, type StationDevice } from "./adapters/types";
import { Cloud, Outbox } from "./cloud";

export const GATEWAY_VERSION = "station-gateway 1.0.0";
export type GatewayOptions = { url: string; key: string; dataDir: string; listenPort: number; log?: (message: string, details?: Record<string, unknown>) => void; commandEveryMs?: number; statusEveryMs?: number; devicesEveryMs?: number };

class Unsupported implements DeviceAdapter {
  state: DeviceState;
  constructor(device: StationDevice) { this.state = offline(device.protocolCode ? `Gateway chưa có bộ kết nối cho giao thức ${device.protocolCode}.` : "Chưa khai báo cách kết nối."); }
  start() {} stop() {}
  execute(_command: DeviceCommand, answer: Answer) { answer("rejected", this.state.message); }
}

export function adapterFor(device: StationDevice, host: Host): DeviceAdapter {
  if (device.protocolCode === "WC_MCU") return new McuAdapter(device, host);
  if (device.deviceTypeCode === "ANPR_CAMERA" && device.protocolCode === "HTTP_API") return new AnprCameraAdapter(device, host);
  if (device.deviceTypeCode?.endsWith("_CAMERA") && ["RTSP", "ONVIF"].includes(device.protocolCode ?? "")) return new ProbeAdapter(device, host, device.protocolCode === "RTSP" ? 554 : 80);
  if (device.deviceTypeCode === "PAYMENT_TERMINAL" && device.protocolCode) return new ProbeAdapter(device, host, 80);
  return new Unsupported(device);
}

/** Runs inside the station: keeps the links to the devices and talks to WashConnect for them. */
export class StationGateway {
  private readonly cloud: Cloud;
  private readonly outbox: Outbox;
  private readonly adapters = new Map<number, { device: StationDevice; adapter: DeviceAdapter; tested: string }>();
  private readonly timers: NodeJS.Timeout[] = [];
  private receiver: Server | null = null;
  private reporting: Promise<void> | null = null;
  private reportAgain = false;
  private taking = false;
  /** Commands already handed to a device, so a repeated delivery does nothing. */
  private readonly handled = new Set<string>();
  private readonly log: NonNullable<GatewayOptions["log"]>;

  constructor(private readonly options: GatewayOptions) {
    this.log = options.log ?? ((message, details) => console.log(JSON.stringify({ at: new Date().toISOString(), message, ...details })));
    this.cloud = new Cloud(options.url, options.key);
    this.outbox = new Outbox(options.dataDir, this.cloud, this.log);
  }

  async start() {
    this.receiver = cameraReceiver((id) => { const found = this.adapters.get(id)?.adapter; return found instanceof AnprCameraAdapter ? found : null; });
    await new Promise<void>((resolve, reject) => this.receiver!.once("error", reject).listen(this.options.listenPort, resolve));
    const every = (ms: number, work: () => Promise<unknown>) => this.timers.push(setInterval(() => void work(), ms));
    await this.refreshDevices();
    await this.heartbeat();
    every(this.options.devicesEveryMs ?? 60_000, () => this.refreshDevices());
    every(this.options.statusEveryMs ?? 15_000, async () => { await this.heartbeat(); await this.report(); await this.outbox.flush(); });
    every(this.options.commandEveryMs ?? 3000, () => this.takeCommands());
    this.log("Gateway started", { version: GATEWAY_VERSION, devices: this.adapters.size, cameraPort: this.cameraPort });
  }
  async stop() {
    this.timers.forEach(clearInterval);
    for (const { adapter } of this.adapters.values()) adapter.stop();
    await new Promise<void>((resolve) => this.receiver ? this.receiver.close(() => resolve()) : resolve());
  }
  get cameraPort() { const address = this.receiver?.address(); return address && typeof address === "object" ? address.port : null; }
  get waiting() { return this.outbox.size; }
  state(deviceId: number) { return this.adapters.get(deviceId)?.adapter.state ?? null; }

  /** Calls the server; a failure is logged and the next round tries again. */
  private async ask(method: "GET" | "POST", path: string, body?: unknown) {
    try {
      const answer = await this.cloud.call(method, path, body);
      if (answer.status < 400) return answer.body;
      this.log("The server refused a request", { path, status: answer.status, body: answer.body });
    } catch (error) { this.log("The server did not answer", { path, reason: (error as Error).message }); }
    return null;
  }

  private heartbeat() { return this.ask("POST", "/heartbeat", { status: "online", softwareVersion: GATEWAY_VERSION }); }

  /** Devices that were paired, changed or taken off in WashConnect. While offline the known ones stay. */
  async refreshDevices() {
    const list = await this.ask("GET", "/station/devices") as StationDevice[] | null;
    if (!Array.isArray(list)) return;
    for (const [id, held] of this.adapters) if (JSON.stringify(list.find((device) => device.deviceId === id)) !== JSON.stringify(held.device)) { held.adapter.stop(); this.adapters.delete(id); }
    for (const device of list) {
      if (this.adapters.has(device.deviceId)) continue;
      const adapter = adapterFor(device, this.host);
      this.adapters.set(device.deviceId, { device, adapter, tested: "" });
      adapter.start();
    }
  }

  private readonly host: Host = {
    changed: () => void this.report(),
    event: (device, event, simulated) => this.outbox.push({ path: "/events", body: { events: [event] }, deviceId: device.deviceId, simulated }),
    plate: (device, { vehicle, ...read }, simulated) => {
      this.outbox.push({ path: "/anpr/events", body: read, deviceId: device.deviceId, simulated });
      if (vehicle) this.outbox.push({ path: "/classifications", body: { externalEventId: `v:${read.externalEventId}`, anprExternalEventId: read.externalEventId, engineCode: "gateway", label: vehicle.label, confidence: vehicle.confidence, capturedAt: read.capturedAt, simulated }, deviceId: device.deviceId, simulated });
    },
    log: (message, details) => this.log(message, details),
  };

  /** One report at a time; a change during a report sends one more with the newest state. */
  report(): Promise<void> {
    if (this.reporting) { this.reportAgain = true; return this.reporting; }
    this.reporting = (async () => {
      do { this.reportAgain = false; await this.sendStatus(); } while (this.reportAgain);
    })().finally(() => { this.reporting = null; });
    return this.reporting;
  }
  private async sendStatus() {
    const rows = [...this.adapters.values()].filter(({ adapter }) => !adapter.state.pending);
    if (!rows.length) return;
    const devices = rows.map(({ device, adapter: { state } }) => ({
      deviceId: device.deviceId, connected: state.connected, machineState: state.machineState, safety: state.safety, errorCode: state.errorCode ?? null, message: (state.message ?? "").slice(0, 300), simulated: state.simulated, ...(state.firmwareVersion ? { firmwareVersion: state.firmwareVersion } : {}),
    }));
    if (!await this.ask("POST", "/station/status", { devices })) return;
    // The connection test of the installation page: sent when the answer changes, not every round.
    const due = rows.map((row) => ({ row, now: JSON.stringify([row.adapter.state.connected, safe(row.adapter.state), row.adapter.state.simulated]) })).filter(({ row, now }) => row.tested !== now);
    if (!due.length) return;
    const results = due.map(({ row: { device, adapter: { state } } }) => ({ deviceId: device.deviceId, passed: state.connected, safetyOk: safe(state), latencyMs: state.latencyMs ?? null, message: (state.message ?? "").slice(0, 300), simulated: state.simulated }));
    if (await this.ask("POST", "/station/connection-tests", { results })) for (const { row, now } of due) row.tested = now;
  }

  async takeCommands() {
    if (this.taking) return;
    const connected = [...this.adapters.values()].filter(({ adapter }) => adapter.state.connected).map(({ device }) => device.deviceId);
    if (!connected.length) return;
    this.taking = true;
    try {
      const answer = await this.ask("POST", "/station/commands", { connectedDeviceIds: connected }) as { commands?: DeviceCommand[] } | null;
      for (const command of answer?.commands ?? []) this.execute(command);
    } finally { this.taking = false; }
  }
  private execute(command: DeviceCommand) {
    if (this.handled.has(command.id)) return;
    this.handled.add(command.id);
    if (this.handled.size > 2000) this.handled.delete(this.handled.values().next().value!);
    const answer: Answer = (status, message) => this.outbox.push({ path: `/commands/${command.id}/ack`, body: { status, ...(message ? { message: message.slice(0, 300) } : {}) }, deviceId: command.deviceId });
    const held = this.adapters.get(command.deviceId);
    if (!held) { answer("failed", "Gateway không còn quản lý thiết bị này."); return; }
    if (new Date(command.expiresAt).getTime() < Date.now()) { answer("failed", "Lệnh đã quá hạn khi tới gateway."); return; }
    held.adapter.execute(command, answer);
  }
}

const safe = (state: DeviceState) => state.safety ? !state.safety.estop && state.safety.interlockOk : null;
