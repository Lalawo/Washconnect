import { Router, type IRouter } from "express";
import { db, washSessionsTable, washBoxesTable, usersTable, membershipsTable, transactionsTable, locationsTable } from "@workspace/db";
import { siteCanOperate } from "../lib/siteLaunchApproval";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";

const router: IRouter = Router();

function parseSession(s: typeof washSessionsTable.$inferSelect) {
  return {
    ...s,
    startTime: s.startTime.toISOString(),
    endTime: s.endTime?.toISOString() ?? null,
    totalAmount: parseFloat(s.totalAmount),
    remainingBalance: parseFloat(s.remainingBalance),
    pressure: s.pressure ? parseFloat(s.pressure) : null,
    waterTemp: s.waterTemp ? parseFloat(s.waterTemp) : null,
    waterFlow: s.waterFlow ? parseFloat(s.waterFlow) : null,
    chemicalLevel: s.chemicalLevel ? parseFloat(s.chemicalLevel) : null,
  };
}

router.get("/sessions", async (_req, res): Promise<void> => {
  const sessions = await db.select().from(washSessionsTable).orderBy(desc(washSessionsTable.createdAt)).limit(100);
  res.json(sessions.map(parseSession));
});

router.post("/sessions", async (req, res): Promise<void> => {
  const bodySchema = z.object({
    boxId: z.number(),
    plateNumber: z.string().optional(),
    mode: z.string().optional(),
  });
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { boxId, plateNumber, mode } = parsed.data;
  const [box] = await db.select().from(washBoxesTable).where(eq(washBoxesTable.id, boxId));
  if (!box) {
    res.status(404).json({ error: "Box not found" });
    return;
  }
  const [location] = await db.select({ id: locationsTable.id }).from(locationsTable)
    .where(eq(locationsTable.legacyBranchId, box.branchId));
  if (!location || !await siteCanOperate(location.id)) {
    res.status(409).json({ error: "Trạm chưa có phê duyệt khai trương hợp lệ.", code: "SITE_LAUNCH_NOT_APPROVED" });
    return;
  }
  // Determine user from token
  let userId: number | null = null;
  const auth = req.headers.authorization;
  if (auth) {
    try {
      const token = auth.replace("Bearer ", "");
      const { userId: uid } = JSON.parse(Buffer.from(token, "base64").toString());
      userId = uid;
    } catch { /* no-op */ }
  }
  const [session] = await db.insert(washSessionsTable).values({
    boxId,
    boxCode: box.boxCode,
    userId,
    plateNumber: plateNumber ?? null,
    status: "active",
    currentMode: mode ?? "pre_wash",
    remainingBalance: "150000",
    pressure: "85.5",
    waterTemp: "28.5",
    waterFlow: "11.2",
    chemicalLevel: "78.0",
  }).returning();
  // Mark box as occupied
  await db.update(washBoxesTable).set({ status: "occupied", currentSessionId: session.id, currentMode: mode ?? "pre_wash" }).where(eq(washBoxesTable.id, boxId));
  res.status(201).json(parseSession(session));
});

router.get("/sessions/my", async (req, res): Promise<void> => {
  const auth = req.headers.authorization;
  if (!auth) {
    res.json([]);
    return;
  }
  try {
    const token = auth.replace("Bearer ", "");
    const { userId } = JSON.parse(Buffer.from(token, "base64").toString());
    const sessions = await db.select().from(washSessionsTable).where(eq(washSessionsTable.userId, userId)).orderBy(desc(washSessionsTable.createdAt));
    res.json(sessions.map(parseSession));
  } catch {
    res.json([]);
  }
});

router.get("/sessions/active", async (req, res): Promise<void> => {
  const auth = req.headers.authorization;
  if (!auth) {
    res.json(null);
    return;
  }
  try {
    const token = auth.replace("Bearer ", "");
    const { userId } = JSON.parse(Buffer.from(token, "base64").toString());
    const sessions = await db.select().from(washSessionsTable)
      .where(eq(washSessionsTable.userId, userId))
      .orderBy(desc(washSessionsTable.createdAt))
      .limit(1);
    const active = sessions.find(s => s.status === "active");
    res.json(active ? parseSession(active) : null);
  } catch {
    res.json(null);
  }
});

router.get("/sessions/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  const [session] = await db.select().from(washSessionsTable).where(eq(washSessionsTable.id, id));
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  res.json(parseSession(session));
});

router.patch("/sessions/:id/mode", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  const bodySchema = z.object({ mode: z.string() });
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { mode } = parsed.data;
  const [session] = await db.update(washSessionsTable)
    .set({ currentMode: mode })
    .where(eq(washSessionsTable.id, id))
    .returning();
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  await db.update(washBoxesTable).set({ currentMode: mode }).where(eq(washBoxesTable.id, session.boxId));
  res.json(parseSession(session));
});

router.post("/sessions/:id/stop", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  const now = new Date();
  const [session] = await db.select().from(washSessionsTable).where(eq(washSessionsTable.id, id));
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  const duration = Math.floor((now.getTime() - session.startTime.getTime()) / 1000);
  const totalAmount = duration * 500;
  const [updated] = await db.update(washSessionsTable)
    .set({ status: "completed", endTime: now, durationSeconds: duration, totalAmount: totalAmount.toString() })
    .where(eq(washSessionsTable.id, id))
    .returning();
  await db.update(washBoxesTable).set({ status: "available", currentSessionId: null, currentMode: null }).where(eq(washBoxesTable.id, session.boxId));
  if (session.userId) {
    await db.insert(transactionsTable).values({
      userId: session.userId,
      type: "wash",
      amount: (-totalAmount).toString(),
      description: `Rửa xe tại ${session.boxCode}`,
    });
  }
  res.json(parseSession(updated));
});

router.post("/sessions/:id/extend", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  const bodySchema = z.object({ amount: z.number() });
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [session] = await db.select().from(washSessionsTable).where(eq(washSessionsTable.id, id));
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  const newBalance = parseFloat(session.remainingBalance) + parsed.data.amount;
  const [updated] = await db.update(washSessionsTable)
    .set({ remainingBalance: newBalance.toString() })
    .where(eq(washSessionsTable.id, id))
    .returning();
  res.json(parseSession(updated));
});

export default router;
