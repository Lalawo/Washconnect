import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Post = { path: string; body: unknown; deviceId?: number; simulated?: boolean };
type Log = (message: string, details?: Record<string, unknown>) => void;
const MAX_WAITING = 20_000;

/** Calls to WashConnect with the gateway's own key. */
export class Cloud {
  constructor(private readonly url: string, private readonly key: string) {}
  async call(method: "GET" | "POST", path: string, body?: unknown, from?: Pick<Post, "deviceId" | "simulated">): Promise<{ status: number; body: unknown }> {
    const response = await fetch(`${this.url.replace(/\/+$/, "")}/api/device${path}`, {
      method, signal: AbortSignal.timeout(10_000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json", ...(from?.deviceId ? { "x-device-id": String(from.deviceId) } : {}), ...(from?.simulated ? { "x-device-simulated": "true" } : {}) },
    });
    const text = await response.text();
    let parsed: unknown = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* a proxy page, not the API */ }
    return { status: response.status, body: parsed };
  }
}

/**
 * Events, plate reads and command answers wait on disk until the server has them, in order. They survive a restart and a
 * long outage. The server knows each one by its id, so sending one twice is harmless.
 */
export class Outbox {
  private waiting: Post[] = [];
  private busy = false;
  private readonly file: string;
  constructor(directory: string, private readonly cloud: Cloud, private readonly log: Log) {
    mkdirSync(directory, { recursive: true });
    this.file = join(directory, "outbox.ndjson");
    if (existsSync(this.file)) for (const line of readFileSync(this.file, "utf8").split("\n")) if (line) try { this.waiting.push(JSON.parse(line) as Post); } catch { /* the line being written when the power went */ }
  }
  get size() { return this.waiting.length; }
  push(post: Post) {
    this.waiting.push(post);
    appendFileSync(this.file, `${JSON.stringify(post)}\n`);
    if (this.waiting.length > MAX_WAITING) { this.waiting.shift(); this.log("Outbox is full, the oldest message was dropped"); }
    void this.flush();
  }
  async flush() {
    if (this.busy) return;
    this.busy = true;
    let sent = 0;
    try {
      while (this.waiting.length) {
        const post = this.waiting[0]!, { status, body } = await this.cloud.call("POST", post.path, post.body, post);
        if (status >= 500 || [401, 408, 429].includes(status)) throw new Error(`Server answered ${status}`);
        if (status >= 400) this.log("The server refused a message", { path: post.path, status, body });
        this.waiting.shift(); sent += 1;
      }
    } catch (error) { this.log("Messages wait for the server", { waiting: this.waiting.length, reason: (error as Error).message }); } finally { this.busy = false; if (sent) this.save(); }
  }
  private save() {
    writeFileSync(`${this.file}.tmp`, this.waiting.map((post) => `${JSON.stringify(post)}\n`).join(""));
    renameSync(`${this.file}.tmp`, this.file);
  }
}
