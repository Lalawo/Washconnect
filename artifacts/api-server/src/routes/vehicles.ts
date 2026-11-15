import { Router, type IRouter } from "express";
import { requireManager } from "../lib/auth-session";
import { db, vehiclesTable, usersTable, washSessionsTable } from "@workspace/db";
import { eq, ilike, or, and, desc } from "drizzle-orm";

const router: IRouter = Router();

router.get("/vehicles", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const q = typeof req.query.q === "string" ? req.query.q : undefined;
  const type = typeof req.query.type === "string" ? req.query.type : undefined;

  const rows = await db
    .select({
      id: vehiclesTable.id,
      plateNumber: vehiclesTable.plateNumber,
      vehicleType: vehiclesTable.vehicleType,
      brand: vehiclesTable.brand,
      model: vehiclesTable.model,
      color: vehiclesTable.color,
      customerId: vehiclesTable.customerId,
      createdAt: vehiclesTable.createdAt,
      ownerName: usersTable.name,
      ownerPhone: usersTable.phone,
    })
    .from(vehiclesTable)
    .innerJoin(usersTable, eq(vehiclesTable.customerId, usersTable.id))
    .where(
      and(
        q
          ? or(ilike(vehiclesTable.plateNumber, `%${q}%`), ilike(usersTable.name, `%${q}%`))
          : undefined,
        type ? eq(vehiclesTable.vehicleType, type) : undefined,
      ),
    )
    .orderBy(desc(vehiclesTable.createdAt));

  const sessions = await db
    .select({ plateNumber: washSessionsTable.plateNumber })
    .from(washSessionsTable)
    .where(eq(washSessionsTable.status, "completed"));

  const visitMap: Record<string, number> = {};
  const lastWashMap: Record<string, string> = {};

  const allSessions = await db
    .select({
      plateNumber: washSessionsTable.plateNumber,
      startTime: washSessionsTable.startTime,
    })
    .from(washSessionsTable)
    .where(eq(washSessionsTable.status, "completed"))
    .orderBy(desc(washSessionsTable.startTime));

  for (const s of allSessions) {
    if (!s.plateNumber) continue;
    visitMap[s.plateNumber] = (visitMap[s.plateNumber] ?? 0) + 1;
    if (!lastWashMap[s.plateNumber]) lastWashMap[s.plateNumber] = s.startTime.toISOString();
  }

  res.json(
    rows.map((v) => ({
      ...v,
      createdAt: v.createdAt.toISOString(),
      totalVisits: visitMap[v.plateNumber] ?? 0,
      lastWash: lastWashMap[v.plateNumber] ?? null,
    })),
  );
});

router.get("/vehicles/:id", async (req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const id = parseInt(req.params.id, 10);

  const [row] = await db
    .select({
      id: vehiclesTable.id,
      plateNumber: vehiclesTable.plateNumber,
      vehicleType: vehiclesTable.vehicleType,
      brand: vehiclesTable.brand,
      model: vehiclesTable.model,
      color: vehiclesTable.color,
      notes: vehiclesTable.notes,
      customerId: vehiclesTable.customerId,
      createdAt: vehiclesTable.createdAt,
      ownerName: usersTable.name,
      ownerPhone: usersTable.phone,
      ownerTier: usersTable.membershipTier,
    })
    .from(vehiclesTable)
    .innerJoin(usersTable, eq(vehiclesTable.customerId, usersTable.id))
    .where(eq(vehiclesTable.id, id));

  if (!row) {
    res.status(404).json({ error: "Vehicle not found" });
    return;
  }

  const sessions = await db
    .select()
    .from(washSessionsTable)
    .where(eq(washSessionsTable.plateNumber, row.plateNumber))
    .orderBy(desc(washSessionsTable.startTime))
    .limit(20);

  res.json({
    ...row,
    createdAt: row.createdAt.toISOString(),
    recentSessions: sessions.map((s) => ({
      ...s,
      totalAmount: parseFloat(s.totalAmount),
      remainingBalance: parseFloat(s.remainingBalance),
      startTime: s.startTime.toISOString(),
      endTime: s.endTime?.toISOString() ?? null,
    })),
  });
});

export default router;
