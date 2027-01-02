import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { ProbeAdapter } from "./probe";
import type { Host, StationDevice } from "./types";

/**
 * ANPR cameras that push their result over HTTP: POST /cameras/{deviceId}/events on the gateway, with the user name and
 * password of the device's connection profile. A maker with another format needs its own reader in `readPlate`.
 */
export class AnprCameraAdapter extends ProbeAdapter {
  constructor(device: StationDevice, host: Host) { super(device, host, 80); }
  allows(header: string | undefined) {
    if (!this.device.password) return false;
    const digest = (text: string) => createHash("sha256").update(text).digest();
    return timingSafeEqual(digest(header ?? ""), digest(`Basic ${Buffer.from(`${this.device.username}:${this.device.password}`).toString("base64")}`));
  }
  receive(body: unknown) {
    const read = readPlate(body);
    if (!read) return false;
    const { simulated, ...plate } = read;
    this.state = { connected: true, machineState: null, safety: null, message: "", simulated, latencyMs: this.state.latencyMs ?? null };
    this.host.plate(this.device, plate, simulated);
    this.host.changed(this.device);
    return true;
  }
}

function readPlate(body: unknown) {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>, plate = String(value.plate ?? "").trim(), confidence = Number(value.confidence), at = value.capturedAt === undefined ? new Date() : new Date(String(value.capturedAt));
  if (!plate || plate.length > 30 || !(confidence >= 0 && confidence <= 100) || Number.isNaN(at.getTime())) return null;
  const vehicle = value.vehicle && typeof value.vehicle === "object" ? value.vehicle as Record<string, unknown> : null, sure = Number(vehicle?.confidence);
  return {
    externalEventId: typeof value.eventId === "string" && value.eventId.length <= 80 ? value.eventId : randomUUID(), rawPlate: plate, confidence, capturedAt: at.toISOString(), simulated: value.simulated === true,
    ...(value.direction === "exit" || value.direction === "entry" ? { direction: value.direction as "exit" | "entry" } : {}),
    ...(vehicle && typeof vehicle.label === "string" && sure >= 0 && sure <= 100 ? { vehicle: { label: vehicle.label, confidence: sure } } : {}),
  };
}

async function readBody(request: IncomingMessage) {
  let text = "";
  for await (const chunk of request) { text += chunk; if (text.length > 64_000) throw new Error("Too large"); }
  return JSON.parse(text) as unknown;
}

export function cameraReceiver(find: (deviceId: number) => AnprCameraAdapter | null): Server {
  return createServer((request, response) => {
    const answer = (status: number, body: object) => { response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)); };
    const match = /^\/cameras\/(\d+)\/events$/.exec(request.url ?? "");
    const camera = match && request.method === "POST" ? find(Number(match[1])) : null;
    if (!camera || !camera.allows(request.headers.authorization)) { request.resume(); answer(401, { error: "Unknown camera or wrong password." }); return; }
    readBody(request).then((body) => camera.receive(body) ? answer(202, { accepted: true }) : answer(400, { error: "plate and confidence are required." }), () => answer(400, { error: "Invalid JSON." }));
  });
}
