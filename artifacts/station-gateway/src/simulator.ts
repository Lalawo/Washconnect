import { randomUUID } from "node:crypto";
import { createServer, type Server, type Socket } from "node:net";
import { controllerProof, gatewayProof, Link, newNonce, sameProof, sessionKey, VERSION, type Command, type McuEvent, type Safety, type Status } from "./protocol";

/**
 * SIMULATOR. Behaves like a controller that speaks WC-MCU/1, without any hardware. It always says `sim: true`, and
 * everything it causes is labelled as simulated by the gateway and the server.
 */
type Stage = { sequenceNo: number; seconds: number };
type Armed = { visitId: number; stages: Stage[]; seconds: number; until: number };
export type SimulatorOptions = { serial: string; secret: string; port?: number; model?: string; firmware?: string; /** 10 runs a 60 second stage in 6 seconds. */ speed?: number; /** Drives the called car in after this long. Leave out to do it by hand. */ carArrivesMs?: number };
const PROGRAMS = [1, 2, 3];

export class McuSimulator {
  private server: Server | null = null;
  private port = 0;
  private link: Link | null = null;
  private socket: Socket | null = null;
  private state: Status["state"] = "idle";
  private error: string | undefined;
  private safety: Safety = { estop: false, interlockOk: true, vehicleInPosition: false };
  private armed: Armed | null = null;
  private running: { visitId: number; stop: () => void } | null = null;
  private events: Array<{ event: Omit<McuEvent, "age">; at: number }> = [];
  private done = new Map<string, { status: "done" | "refused" | "failed"; code?: string; message?: string }>();
  /** Every command that reached the controller, for tests. */
  readonly received: Command[] = [];
  constructor(private readonly options: SimulatorOptions) {}

  async start() {
    this.server = createServer((socket) => this.accept(socket));
    await new Promise<void>((resolve) => this.server!.listen(this.port || (this.options.port ?? 0), resolve));
    this.port = (this.server.address() as { port: number }).port;
    return this.port;
  }
  async stop() { this.running?.stop(); this.socket?.destroy(); await new Promise<void>((resolve) => this.server ? this.server.close(() => resolve()) : resolve()); }
  /** Pulls the network cable: the running wash goes on, as in a real controller. */
  async unplug() { const { server, socket } = this; this.server = null; socket?.destroy(); await new Promise<void>((resolve) => server ? server.close(() => resolve()) : resolve()); }

  private accept(socket: Socket) {
    const nonce = newNonce();
    let ready = false, beat: NodeJS.Timeout | null = null;
    socket.on("error", () => {});
    socket.on("close", () => { if (beat) clearInterval(beat); if (this.socket === socket) this.link = this.socket = null; });
    const link = new Link(socket, "controller", (message) => {
      if (!ready) {
        if (message.t !== "auth" || !sameProof(message.mac, gatewayProof(this.options.secret, nonce, message.nonce))) { link.send({ t: "denied" }); socket.end(); return; }
        link.send({ t: "ready", mac: controllerProof(this.options.secret, nonce, message.nonce) });
        link.secure(sessionKey(this.options.secret, nonce, message.nonce));
        ready = true;
        this.socket?.destroy(); // One gateway at a time: the newest wins.
        this.link = link; this.socket = socket;
        this.report();
        beat = setInterval(() => this.report(), 5000);
        for (const item of this.events) this.send(item);
      } else if (message.t === "ping") link.send({ t: "pong" });
      else if (message.t === "evt-ok") this.events = this.events.filter((item) => item.event.id !== message.id);
      else if (message.t === "cmd") this.command(message);
    });
    link.send({ t: "hello", v: VERSION, serial: this.options.serial, model: this.options.model ?? "WC-MCU-SIM", fw: this.options.firmware ?? "1.0.0-sim", nonce, sim: true });
  }
  private report() { this.link?.send({ t: "status", state: this.state, safety: this.safety, ...(this.error ? { error: this.error } : {}) }); }
  private send(item: { event: Omit<McuEvent, "age">; at: number }) { this.link?.send({ ...item.event, age: Date.now() - item.at }); }
  private emit(type: string, visitId: number, extra: Pick<McuEvent, "code" | "message" | "data"> = {}) {
    const item = { event: { t: "evt" as const, id: randomUUID(), type, visitId, ...extra }, at: Date.now() };
    this.events.push(item); this.send(item);
  }

  private command(command: Command) {
    const reply = (status: "accepted" | "done" | "refused" | "failed", code?: string, message?: string) => {
      if (status !== "accepted") this.done.set(command.id, { status, code, message });
      this.link?.send({ t: "ack", id: command.id, status, ...(code ? { code } : {}), ...(message ? { message } : {}) });
    };
    // The same command twice is answered again, never run again.
    const before = this.done.get(command.id);
    if (before) { reply(before.status, before.code, before.message); return; }
    this.received.push(command);
    const { payload } = command, blocked = this.safety.estop ? "ESTOP" : !this.safety.interlockOk ? "INTERLOCK_OPEN" : this.state === "fault" ? "FAULT" : this.running ? "BUSY" : null;
    switch (command.type) {
      case "request_status": this.report(); reply("done"); return;
      case "authorize_wash": {
        if (blocked) { reply("refused", blocked); return; }
        const stages = Array.isArray(payload.stages) ? payload.stages as Stage[] : [];
        this.armed = { visitId: Number(payload.visitId), stages, seconds: Number(payload.plannedSeconds) || 120, until: Date.now() + Number(payload.validSeconds) * 1000 };
        this.set("armed"); reply("done");
        if (this.options.carArrivesMs !== undefined) setTimeout(() => this.vehicle(true), this.options.carArrivesMs);
        else this.tryStart();
        return;
      }
      case "cancel_wash": if (this.armed?.visitId === Number(payload.visitId)) { this.armed = null; this.set("idle"); } reply("done"); return;
      case "stop_wash": if (this.running) this.fail("STOPPED_BY_OPERATOR", false); this.armed = null; reply("done"); return;
      case "reset_error": if (this.safety.estop) { reply("refused", "ESTOP"); return; } this.error = undefined; if (this.state !== "washing" && this.state !== "armed") this.set("idle"); reply("done"); return;
      case "test_program": if (blocked || this.armed) { reply("refused", blocked ?? "BUSY"); return; } if (!PROGRAMS.includes(Number(payload.programId))) { reply("refused", "UNKNOWN_PROGRAM"); return; } reply("accepted"); setTimeout(() => reply("done"), 1000 / (this.options.speed ?? 1)); return;
      default: reply("refused", "UNKNOWN_COMMAND");
    }
  }
  private set(state: Status["state"]) { this.state = state; this.report(); }

  /** The controller alone decides to start: permission, car in place, interlocks closed, no emergency stop. */
  private tryStart() {
    if (this.armed && this.armed.until < Date.now()) { this.armed = null; this.set("idle"); }
    if (!this.armed || this.running || this.safety.estop || !this.safety.interlockOk || !this.safety.vehicleInPosition || this.state === "fault") return;
    const { visitId, stages, seconds } = this.armed, speed = this.options.speed ?? 1, plan = stages.length ? stages : [{ sequenceNo: 0, seconds }];
    this.armed = null;
    let timer: NodeJS.Timeout, index = 0;
    this.running = { visitId, stop: () => clearTimeout(timer) };
    this.set("washing"); this.emit("wash.started", visitId);
    const next = () => {
      const stage = plan[index]!;
      timer = setTimeout(() => {
        index += 1;
        if (index < plan.length) { if (stage.sequenceNo) this.emit("stage.completed", visitId, { data: { sequenceNo: stage.sequenceNo, source: "device" } }); next(); return; }
        this.running = null;
        this.emit("wash.completed", visitId, { data: { counters: { stages: plan.length } } });
        this.set("idle");
        if (this.options.carArrivesMs !== undefined) this.vehicle(false);
      }, (stage.seconds || 1) * 1000 / speed);
    };
    next();
  }

  // What happens around the machine.
  vehicle(present: boolean) { this.safety = { ...this.safety, vehicleInPosition: present }; this.report(); this.tryStart(); }
  interlock(closed: boolean) { this.safety = { ...this.safety, interlockOk: closed }; if (!closed && this.running) this.fail("INTERLOCK_OPEN", true); this.report(); this.tryStart(); }
  estop(pressed: boolean) {
    this.safety = { ...this.safety, estop: pressed };
    if (pressed) { if (this.running) this.fail("ESTOP", false); this.armed = null; this.set("estop"); } else { this.error = "ESTOP_RELEASED"; this.set("fault"); } // Running again needs a reset.
  }
  fail(code: string, latch = true) {
    const visitId = this.running?.visitId;
    this.running?.stop(); this.running = null;
    if (latch) { this.error = code; this.state = "fault"; } else if (this.state === "washing") this.state = "idle";
    if (visitId !== undefined) this.emit("wash.faulted", visitId, { code });
    this.report();
  }
}
