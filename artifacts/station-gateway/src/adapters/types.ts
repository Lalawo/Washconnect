import type { Safety } from "../protocol";

/** A paired device as the server describes it to its gateway. */
export type StationDevice = {
  deviceId: number; resourceCode: string; deviceTypeCode: string | null; role: string | null; safetyCritical: boolean; serialNumber: string | null;
  protocolCode: string | null; host: string; port: number | null; path: string; username: string; password: string | null;
};
/** `pending`: not tried yet, so there is nothing to report. */
export type DeviceState = { pending?: boolean; connected: boolean; machineState: string | null; safety: Safety | null; errorCode?: string | null; message?: string; firmwareVersion?: string; simulated: boolean; latencyMs?: number | null };
export type DeviceCommand = { id: string; deviceId: number; type: string; payload: Record<string, unknown>; expiresAt: string };
export type DeviceEvent = { eventId: string; type: string; occurredAt: string; visitId?: number | null; errorCode?: string | null; message?: string | null; data?: Record<string, unknown> };
export type PlateRead = { externalEventId: string; rawPlate: string; confidence: number; capturedAt: string; direction?: "entry" | "exit"; vehicle?: { label: string; confidence: number } };
export type Answer = (status: "acknowledged" | "verified" | "failed" | "rejected", message?: string) => void;

/** What an adapter tells the gateway. `event` and `plate` return once the message is safely stored on disk. */
export type Host = {
  changed: (device: StationDevice) => void;
  event: (device: StationDevice, event: DeviceEvent, simulated: boolean) => void;
  plate: (device: StationDevice, read: PlateRead, simulated: boolean) => void;
  log: (message: string, details?: Record<string, unknown>) => void;
};

/** One kind of device. The gateway knows nothing about wires, and an adapter nothing about orders or payments. */
export interface DeviceAdapter {
  readonly state: DeviceState;
  start(): void;
  stop(): void;
  execute(command: DeviceCommand, answer: Answer): void;
}
export const offline = (message = ""): DeviceState => ({ connected: false, machineState: null, safety: null, message, simulated: false });
export const pending = (): DeviceState => ({ ...offline(), pending: true });
