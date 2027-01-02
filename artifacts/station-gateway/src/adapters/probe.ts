import { connect } from "node:net";
import { offline, pending, type Answer, type DeviceAdapter, type DeviceCommand, type DeviceState, type Host, type StationDevice } from "./types";

/**
 * Overview cameras (RTSP, ONVIF) and payment terminals: only whether they answer on the network. Streams go to the
 * recorder, not through the gateway. A terminal's result never counts as a payment here: the payment provider tells the server.
 */
export class ProbeAdapter implements DeviceAdapter {
  state: DeviceState = pending();
  private timer: NodeJS.Timeout | null = null;
  constructor(protected readonly device: StationDevice, protected readonly host: Host, private readonly defaultPort: number) {}
  start() { void this.check(); this.timer = setInterval(() => void this.check(), 30_000); }
  stop() { if (this.timer) clearInterval(this.timer); }

  protected check() {
    return new Promise<void>((resolve) => {
      const began = Date.now(), socket = connect({ host: this.device.host, port: this.device.port ?? this.defaultPort }), done = (state: DeviceState) => {
        socket.destroy();
        const changed = this.state.pending || state.connected !== this.state.connected || state.message !== this.state.message;
        this.state = state;
        if (changed) this.host.changed(this.device);
        resolve();
      };
      socket.setTimeout(5000, () => done(offline("Thiết bị không trả lời.")));
      socket.once("error", (error: NodeJS.ErrnoException) => done(offline(`Không kết nối được thiết bị (${error.code}).`)));
      socket.once("connect", () => {
        const answered = () => done({ connected: true, machineState: null, safety: null, message: "", simulated: false, latencyMs: Date.now() - began });
        if (this.device.protocolCode !== "RTSP") { answered(); return; }
        socket.once("data", (data) => String(data).startsWith("RTSP/") ? answered() : done(offline("Thiết bị không trả lời theo RTSP.")));
        socket.write(`OPTIONS rtsp://${this.device.host}${this.device.path || "/"} RTSP/1.0\r\nCSeq: 1\r\n\r\n`);
      });
    });
  }
  execute(command: DeviceCommand, answer: Answer) {
    if (command.type !== "request_status") { answer("rejected", "Thiết bị này không nhận lệnh điều khiển."); return; }
    void this.check().then(() => answer(this.state.connected ? "verified" : "failed", this.state.message));
  }
}
