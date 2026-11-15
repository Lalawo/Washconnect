import { Router, type IRouter } from "express";
import { requireAdmin, requireStaff } from "../lib/auth-session";
import { db, devicesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { z } from "zod/v4";

const router: IRouter = Router();

function parseDevice(d: typeof devicesTable.$inferSelect) {
  return {
    ...d,
    lastOnline: d.lastOnline?.toISOString() ?? null,
    pressure: d.pressure ? parseFloat(d.pressure) : null,
    temperature: d.temperature ? parseFloat(d.temperature) : null,
    flowRate: d.flowRate ? parseFloat(d.flowRate) : null,
  };
}

router.get("/devices", async (req, res): Promise<void> => {
  if (!requireStaff(res)) return;
  const branchIdRaw = req.query["branchId"];
  if (branchIdRaw) {
    const branchId = parseInt(branchIdRaw as string, 10);
    const devices = await db.select().from(devicesTable).where(eq(devicesTable.branchId, branchId));
    res.json(devices.map(parseDevice));
    return;
  }
  const devices = await db.select().from(devicesTable).orderBy(devicesTable.branchId);
  res.json(devices.map(parseDevice));
});

router.get("/devices/:id", async (req, res): Promise<void> => {
  if (!requireStaff(res)) return;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  const [device] = await db.select().from(devicesTable).where(eq(devicesTable.id, id));
  if (!device) {
    res.status(404).json({ error: "Device not found" });
    return;
  }
  res.json(parseDevice(device));
});

router.post("/devices/:id/restart", async (req, res): Promise<void> => {
  if (!requireAdmin(res)) return;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  const [device] = await db.update(devicesTable)
    .set({ status: "online", lastOnline: new Date() })
    .where(eq(devicesTable.id, id))
    .returning();
  if (!device) {
    res.status(404).json({ error: "Device not found" });
    return;
  }
  res.json(parseDevice(device));
});

router.get("/devices/:id/telemetry", async (req, res): Promise<void> => {
  if (!requireStaff(res)) return;
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  const [device] = await db.select().from(devicesTable).where(eq(devicesTable.id, id));
  if (!device) {
    res.status(404).json({ error: "Device not found" });
    return;
  }
  // Return simulated live telemetry
  res.json({
    deviceId: device.id,
    pressure: device.pressure ? parseFloat(device.pressure) + (Math.random() * 4 - 2) : null,
    flowRate: device.flowRate ? parseFloat(device.flowRate) + (Math.random() * 1 - 0.5) : null,
    temperature: device.temperature ? parseFloat(device.temperature) + (Math.random() * 2 - 1) : null,
    chemicalLevel: 72.5,
    timestamp: new Date().toISOString(),
  });
});

export default router;
