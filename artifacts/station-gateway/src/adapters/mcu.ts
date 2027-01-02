import { connect, type Socket } from "node:net";
import { controllerProof, gatewayProof, Link, newNonce, sameProof, sessionKey, SILENCE_MS, VERSION, type Message } from "../protocol";
import { offline, pending, type Answer, type DeviceAdapter, type DeviceCommand, type DeviceState, type Host, type StationDevice } from "./types";

/** Controllers, machines and safety sensors that speak WC-MCU/1. The gateway dials, the controller listens. */
export class McuAdapter implements DeviceAdapter {
  state: DeviceState = pending();
  private socket: Socket | null = null;
  private link: Link | null = null;
  private timer: NodeJS.Timeout | null = null;
  private attempts = 0;
  private stopped = false;
  private waiting = new Map<string, Answer>();
  constructor(private readonly device: StationDevice, private readonly host: Host) {}

  start() { this.stopped = false; this.dial(); }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); const { socket } = this; this.socket = this.link = null; socket?.destroy(); }

  private set(next: DeviceState) {
    const key = ({ latencyMs: _latency, ...state }: DeviceState) => JSON.stringify(state), changed = key(next) !== key(this.state);
    this.state = next;
    if (changed) this.host.changed(this.device);
  }

  private dial() {
    const { device } = this;
    if (!device.password) { this.set(offline("Chưa nhập khóa kết nối của thiết bị.")); return; }
    const began = Date.now(), nonce = newNonce(), secret = device.password;
    let hello: Extract<Message, { t: "hello" }> | null = null, problem = "Không kết nối được thiết bị.";
    const socket = connect({ host: device.host, port: device.port ?? 4100 }), refuse = (message: string) => { problem = message; socket.destroy(); };
    this.socket = socket;
    socket.setTimeout(SILENCE_MS, () => refuse("Thiết bị ngừng trả lời."));
    const ping = setInterval(() => { if (this.link) this.link.send({ t: "ping" }); }, 5000);
    const link = new Link(socket, "gateway", (message) => {
      if (message.t === "hello" && !hello) {
        if (message.v !== VERSION) { refuse(`Thiết bị dùng phiên bản giao thức ${message.v}, gateway dùng ${VERSION}.`); return; }
        if (device.serialNumber && message.serial !== device.serialNumber) { refuse(`Số serial ${message.serial} khác thiết bị đã khai báo.`); return; }
        hello = message;
        link.send({ t: "auth", v: VERSION, nonce, mac: gatewayProof(secret, message.nonce, nonce) });
      } else if (message.t === "denied") refuse("Thiết bị từ chối khóa kết nối.");
      else if (message.t === "ready" && hello && !this.link) {
        if (!sameProof(message.mac, controllerProof(secret, hello.nonce, nonce))) { refuse("Thiết bị không chứng minh được khóa kết nối."); return; }
        link.secure(sessionKey(secret, hello.nonce, nonce));
        this.link = link; this.attempts = 0;
      } else if (this.link && hello) this.receive(message, hello, Date.now() - began);
    });
    socket.on("error", (error: NodeJS.ErrnoException) => { if (error.code) problem = `Không kết nối được thiết bị (${error.code}).`; else problem = `Kết nối bị cắt: ${error.message}.`; });
    socket.on("close", () => {
      clearInterval(ping);
      if (this.socket !== socket) return;
      this.socket = this.link = null;
      // The controller may or may not have got these. Nobody repeats them: the server decides again from the new state.
      for (const answer of this.waiting.values()) answer("failed", "Mất kết nối khi đang chờ thiết bị trả lời.");
      this.waiting.clear();
      this.set(offline(problem));
      if (!this.stopped) this.timer = setTimeout(() => this.dial(), Math.min(30_000, 1000 * 2 ** this.attempts++));
    });
  }

  private receive(message: Message, hello: Extract<Message, { t: "hello" }>, latencyMs: number) {
    if (message.t === "status") {
      this.set({ connected: true, machineState: message.state, safety: message.safety, errorCode: message.error ?? null, message: message.message ?? "", firmwareVersion: hello.fw, simulated: hello.sim === true, latencyMs: this.state.latencyMs ?? latencyMs });
    } else if (message.t === "evt") {
      this.host.event(this.device, {
        eventId: message.id, type: message.type, occurredAt: new Date(Date.now() - Math.max(0, message.age)).toISOString(), visitId: message.visitId ?? null, errorCode: message.code ?? null, message: message.message ?? null, data: message.data,
      }, hello.sim === true);
      this.link?.send({ t: "evt-ok", id: message.id });
    } else if (message.t === "ack") {
      const answer = this.waiting.get(message.id);
      if (message.status !== "accepted") this.waiting.delete(message.id);
      answer?.(({ accepted: "acknowledged", done: "verified", refused: "rejected", failed: "failed" } as const)[message.status], [message.code, message.message].filter(Boolean).join(": ") || undefined);
    }
  }

  execute(command: DeviceCommand, answer: Answer) {
    if (!this.link || !this.state.connected) { answer("failed", "Thiết bị đang mất kết nối."); return; }
    this.waiting.set(command.id, answer);
    this.link.send({ t: "cmd", id: command.id, type: command.type, payload: command.payload });
  }
}
