import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Socket } from "node:net";

/**
 * WC-MCU/1, the protocol between the station gateway and a controller (see docs/specs/device-protocol.md).
 * One JSON object per line over TCP. After the handshake every line starts with the first 16 bytes of its HMAC, and `n`
 * counts up in each direction, so a line can be neither changed nor replayed.
 */
export const VERSION = 1;
export const MAX_LINE = 4096;
/** No line for this long means the link is gone. The controller reports its state every 5 seconds. */
export const SILENCE_MS = 15_000;

export type Safety = { estop: boolean; interlockOk: boolean; vehicleInPosition?: boolean };
export type Hello = { t: "hello"; v: number; serial: string; model: string; fw: string; nonce: string; sim?: boolean };
export type Auth = { t: "auth"; v: number; nonce: string; mac: string };
export type Status = { t: "status"; state: "idle" | "armed" | "washing" | "fault" | "estop" | "maintenance"; safety: Safety | null; error?: string; message?: string };
export type Command = { t: "cmd"; id: string; type: string; payload: Record<string, unknown> };
/** accepted: running. done: finished. refused: not allowed by the controller. failed: tried and did not work. */
export type Ack = { t: "ack"; id: string; status: "accepted" | "done" | "refused" | "failed"; code?: string; message?: string };
/** `age` is how many milliseconds ago it happened: a controller needs no clock. Sent again until `evt-ok`. */
export type McuEvent = { t: "evt"; id: string; type: string; age: number; visitId?: number; code?: string; message?: string; data?: Record<string, unknown> };
export type Message = Hello | Auth | { t: "ready"; mac: string } | { t: "denied" } | { t: "ping" } | { t: "pong" } | Status | Command | Ack | McuEvent | { t: "evt-ok"; id: string };

const hmac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest();
export const newNonce = () => randomBytes(16).toString("hex");
export const gatewayProof = (secret: string, mcuNonce: string, gatewayNonce: string) => hmac(secret, `gateway:${mcuNonce}:${gatewayNonce}`).toString("hex");
export const controllerProof = (secret: string, mcuNonce: string, gatewayNonce: string) => hmac(secret, `controller:${mcuNonce}:${gatewayNonce}`).toString("hex");
export const sessionKey = (secret: string, mcuNonce: string, gatewayNonce: string) => hmac(secret, `session:${mcuNonce}:${gatewayNonce}`);
export const sameProof = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Lines in and out of one socket. `side` keeps a line from being sent back to the one who wrote it. */
export class Link {
  private key: Buffer | null = null;
  private sent = 0;
  private received = 0;
  private buffer = "";
  constructor(private readonly socket: Socket, private readonly side: "gateway" | "controller", onMessage: (message: Message) => void) {
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      for (let end = this.buffer.indexOf("\n"); end >= 0 && !socket.destroyed; end = this.buffer.indexOf("\n")) {
        const line = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 1);
        try { onMessage(this.read(line)); } catch (error) { socket.destroy(error instanceof Error ? error : new Error("Bad line")); return; }
      }
      if (this.buffer.length > MAX_LINE) socket.destroy(new Error("Line too long"));
    });
  }
  secure(key: Buffer) { this.key = key; }
  send(message: Message) {
    if (this.socket.destroyed) return;
    if (!this.key) { this.socket.write(`${JSON.stringify(message)}\n`); return; }
    const body = JSON.stringify({ ...message, n: ++this.sent });
    this.socket.write(`${this.tag(this.side, body)} ${body}\n`);
  }
  private tag(side: string, body: string) { return hmac(this.key!, `${side}:${body}`).subarray(0, 16).toString("hex"); }
  private read(line: string): Message {
    if (!this.key) return JSON.parse(line) as Message;
    const body = line.slice(33);
    if (!sameProof(line.slice(0, 32), this.tag(this.side === "gateway" ? "controller" : "gateway", body))) throw new Error("Bad signature");
    const message = JSON.parse(body) as Message & { n: number };
    if (!(message.n > this.received)) throw new Error("Replayed line");
    this.received = message.n;
    return message;
  }
}
