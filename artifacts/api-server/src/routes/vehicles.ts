import { Router, type IRouter } from "express";
import {
  CreateVehicleBody,
  GetVehicleResponse,
  ListVehiclesResponse,
  UpdateVehicleBody,
  UpdateVehicleParams,
} from "@workspace/api-zod";
import {
  db,
  usersTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
  washSessionsTable,
  washVisitsTable,
} from "@workspace/db";
import { and, desc, eq, ilike, inArray, isNull, or } from "drizzle-orm";
import { requirePermission } from "../lib/access-control";

const router: IRouter = Router();
type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function normalizePlate(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

function plateKey(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const value = error as { code?: unknown; cause?: unknown };
  return value.code === "23505" || isUniqueViolation(value.cause, depth + 1);
}

async function addRelationship(
  tx: DbTransaction,
  vehicleId: number,
  customerId: number,
  relationshipType: string,
) {
  if (relationshipType === "owner") {
    await tx.update(vehicleCustomerLinksTable).set({
      status: "inactive",
      effectiveTo: new Date(),
    }).where(and(
      eq(vehicleCustomerLinksTable.vehicleId, vehicleId),
      eq(vehicleCustomerLinksTable.relationshipType, "owner"),
      eq(vehicleCustomerLinksTable.status, "active"),
    ));
    await tx.update(vehiclesTable).set({ customerId }).where(eq(vehiclesTable.id, vehicleId));
  }
  const [active] = await tx.select({ id: vehicleCustomerLinksTable.id })
    .from(vehicleCustomerLinksTable)
    .where(and(
      eq(vehicleCustomerLinksTable.vehicleId, vehicleId),
      eq(vehicleCustomerLinksTable.customerId, customerId),
      eq(vehicleCustomerLinksTable.relationshipType, relationshipType),
      eq(vehicleCustomerLinksTable.status, "active"),
    )).limit(1);
  if (!active) {
    await tx.insert(vehicleCustomerLinksTable).values({
      vehicleId,
      customerId,
      relationshipType,
    });
  }
}

async function getVehicleDetail(id: number) {
  const [row] = await db.select({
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
  }).from(vehiclesTable)
    .innerJoin(usersTable, eq(vehiclesTable.customerId, usersTable.id))
    .where(eq(vehiclesTable.id, id))
    .limit(1);
  if (!row) return null;

  const [plateHistory, relations] = await Promise.all([
    db.select().from(vehiclePlateHistoryTable)
      .where(eq(vehiclePlateHistoryTable.vehicleId, id))
      .orderBy(desc(vehiclePlateHistoryTable.effectiveFrom)),
    db.select({
      customerId: usersTable.id,
      customerName: usersTable.name,
      customerPhone: usersTable.phone,
      relationshipType: vehicleCustomerLinksTable.relationshipType,
      status: vehicleCustomerLinksTable.status,
      effectiveFrom: vehicleCustomerLinksTable.effectiveFrom,
      effectiveTo: vehicleCustomerLinksTable.effectiveTo,
    }).from(vehicleCustomerLinksTable)
      .innerJoin(usersTable, eq(vehicleCustomerLinksTable.customerId, usersTable.id))
      .where(eq(vehicleCustomerLinksTable.vehicleId, id))
      .orderBy(desc(vehicleCustomerLinksTable.effectiveFrom)),
  ]);
  const activePlates = [...new Set([row.plateNumber, ...plateHistory.map(({ plateNumber }) => plateNumber)])];
  const relationIds = [...new Set([row.customerId, ...relations.map(({ customerId }) => customerId)])];
  const sessions = activePlates.length && relationIds.length
    ? await db.select().from(washSessionsTable)
        .where(and(
          inArray(washSessionsTable.plateNumber, activePlates),
          inArray(washSessionsTable.userId, relationIds),
        ))
        .orderBy(desc(washSessionsTable.startTime))
        .limit(20)
    : [];
  return GetVehicleResponse.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    recentSessions: sessions.map((session) => ({
      ...session,
      totalAmount: Number(session.totalAmount),
      remainingBalance: Number(session.remainingBalance),
      startTime: session.startTime.toISOString(),
      endTime: session.endTime?.toISOString() ?? null,
    })),
    plateHistory: plateHistory.map((plate) => ({
      plateNumber: plate.plateNumber,
      effectiveFrom: plate.effectiveFrom,
      effectiveTo: plate.effectiveTo,
      source: plate.source,
    })),
    customerRelations: relations.map((relation) => ({
      ...relation,
      effectiveFrom: relation.effectiveFrom.toISOString(),
      effectiveTo: relation.effectiveTo?.toISOString() ?? null,
    })),
  });
}

router.get("/vehicles", async (req, res): Promise<void> => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : undefined;
  const type = typeof req.query.type === "string" ? req.query.type : undefined;
  const rows = await db.select({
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
  }).from(vehiclesTable)
    .innerJoin(usersTable, eq(vehiclesTable.customerId, usersTable.id))
    .where(and(
      q ? or(
        ilike(vehiclesTable.plateNumber, `%${q}%`),
        ilike(usersTable.name, `%${q}%`),
        ilike(usersTable.phone, `%${q}%`),
      ) : undefined,
      type ? eq(vehiclesTable.vehicleType, type) : undefined,
    ))
    .orderBy(desc(vehiclesTable.createdAt));

  const ids = rows.map(({ id }) => id);
  const [history, relations, visitRows] = ids.length
    ? await Promise.all([
        db.select().from(vehiclePlateHistoryTable).where(inArray(vehiclePlateHistoryTable.vehicleId, ids)),
        db.select().from(vehicleCustomerLinksTable)
          .where(and(inArray(vehicleCustomerLinksTable.vehicleId, ids), eq(vehicleCustomerLinksTable.status, "active"))),
        db.select({ id: washVisitsTable.id, vehicleId: washVisitsTable.vehicleId, arrivedAt: washVisitsTable.arrivedAt })
          .from(washVisitsTable)
          .where(and(inArray(washVisitsTable.vehicleId, ids), eq(washVisitsTable.status, "exited")))
          .orderBy(desc(washVisitsTable.arrivedAt)),
      ])
    : [[], [], []];
  const sessionPlates = [...new Set([...rows.map(({ plateNumber }) => plateNumber), ...history.map(({ plateNumber }) => plateNumber)])];
  const relationIds = [...new Set([...rows.map(({ customerId }) => customerId), ...relations.map(({ customerId }) => customerId)])];
  const legacySessions = sessionPlates.length && relationIds.length
    ? await db.select({
        userId: washSessionsTable.userId,
        plateNumber: washSessionsTable.plateNumber,
        startTime: washSessionsTable.startTime,
      }).from(washSessionsTable)
        .where(and(
          eq(washSessionsTable.status, "completed"),
          inArray(washSessionsTable.plateNumber, sessionPlates),
          inArray(washSessionsTable.userId, relationIds),
        ))
        .orderBy(desc(washSessionsTable.startTime))
    : [];

  const historyByVehicle = new Map<number, typeof history>();
  for (const plate of history) {
    const values = historyByVehicle.get(plate.vehicleId) ?? [];
    values.push(plate);
    historyByVehicle.set(plate.vehicleId, values);
  }
  const customerIdsByVehicle = new Map<number, Set<number>>();
  for (const row of rows) customerIdsByVehicle.set(row.id, new Set([row.customerId]));
  for (const relation of relations) {
    const values = customerIdsByVehicle.get(relation.vehicleId) ?? new Set<number>();
    values.add(relation.customerId);
    customerIdsByVehicle.set(relation.vehicleId, values);
  }
  const visitCounts = new Map<number, number>();
  const lastWash = new Map<number, string>();
  for (const visit of visitRows) {
    if (visit.vehicleId === null) continue;
    visitCounts.set(visit.vehicleId, (visitCounts.get(visit.vehicleId) ?? 0) + 1);
    if (!lastWash.has(visit.vehicleId)) lastWash.set(visit.vehicleId, visit.arrivedAt.toISOString());
  }
  const sessionCountByVehicle = new Map<number, number>();
  for (const session of legacySessions) {
    for (const row of rows) {
      const validPlates = new Set([
        row.plateNumber,
        ...(historyByVehicle.get(row.id) ?? []).map(({ plateNumber }) => plateNumber),
      ]);
      if (
        validPlates.has(session.plateNumber ?? "") &&
        session.userId !== null &&
        customerIdsByVehicle.get(row.id)?.has(session.userId)
      ) {
        sessionCountByVehicle.set(row.id, (sessionCountByVehicle.get(row.id) ?? 0) + 1);
        if (!lastWash.has(row.id)) lastWash.set(row.id, session.startTime.toISOString());
      }
    }
  }

  res.json(ListVehiclesResponse.parse(rows.map((vehicle) => ({
    ...vehicle,
    createdAt: vehicle.createdAt.toISOString(),
    totalVisits: (visitCounts.get(vehicle.id) ?? 0) + (sessionCountByVehicle.get(vehicle.id) ?? 0),
    lastWash: lastWash.get(vehicle.id) ?? null,
    plateHistory: (historyByVehicle.get(vehicle.id) ?? []).map((plate) => ({
      plateNumber: plate.plateNumber,
      effectiveFrom: plate.effectiveFrom,
      effectiveTo: plate.effectiveTo,
      source: plate.source,
    })),
  }))));
});

router.post(
  "/vehicles",
  requirePermission("vehicles.write", { platformOnly: true }),
  async (req, res): Promise<void> => {
    const parsed = CreateVehicleBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const plateNumber = normalizePlate(parsed.data.plateNumber);
    try {
      const id = await db.transaction(async (tx) => {
        const [customer] = await tx.select({ id: usersTable.id }).from(usersTable)
          .where(and(eq(usersTable.id, parsed.data.customerId), eq(usersTable.role, "customer")))
          .limit(1);
        if (!customer) return null;
        const [vehicle] = await tx.insert(vehiclesTable).values({
          plateNumber,
          vehicleType: parsed.data.vehicleType,
          brand: parsed.data.brand ?? null,
          model: parsed.data.model ?? null,
          color: parsed.data.color ?? null,
          notes: parsed.data.notes ?? null,
          customerId: parsed.data.customerId,
        }).returning({ id: vehiclesTable.id });
        await tx.insert(vehiclePlateHistoryTable).values({
          vehicleId: vehicle!.id,
          plateNumber,
          normalizedPlate: plateKey(plateNumber),
          source: "initial",
        });
        await addRelationship(
          tx,
          vehicle!.id,
          parsed.data.customerId,
          parsed.data.relationshipType ?? "owner",
        );
        return vehicle!.id;
      });
      if (!id) {
        res.status(404).json({ error: "Không tìm thấy khách hàng." });
        return;
      }
      const detail = await getVehicleDetail(id);
      res.status(201).json(detail);
    } catch (error) {
      if (isUniqueViolation(error)) {
        res.status(409).json({ error: "Không thể lưu hồ sơ phương tiện." });
        return;
      }
      throw error;
    }
  },
);

router.get("/vehicles/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Mã phương tiện không hợp lệ." });
    return;
  }
  const detail = await getVehicleDetail(id);
  if (!detail) {
    res.status(404).json({ error: "Không tìm thấy phương tiện." });
    return;
  }
  res.json(detail);
});

router.patch(
  "/vehicles/:id",
  requirePermission("vehicles.write", { platformOnly: true }),
  async (req, res): Promise<void> => {
    const params = UpdateVehicleParams.safeParse(req.params);
    const parsed = UpdateVehicleBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({ error: params.success ? "Dữ liệu phương tiện không hợp lệ." : params.error.message });
      return;
    }
    if (!Object.keys(parsed.data).length) {
      res.status(400).json({ error: "Cần có ít nhất một trường để cập nhật." });
      return;
    }
    try {
      const result = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(vehiclesTable)
          .where(eq(vehiclesTable.id, params.data.id))
          .for("update")
          .limit(1);
        if (!current) return { error: "not_found" as const };
        if (parsed.data.customerId !== undefined) {
          const [customer] = await tx.select({ id: usersTable.id }).from(usersTable)
            .where(and(eq(usersTable.id, parsed.data.customerId), eq(usersTable.role, "customer")))
            .limit(1);
          if (!customer) return { error: "customer" as const };
        }
        const update: Partial<typeof vehiclesTable.$inferInsert> = {};
        if (parsed.data.plateNumber !== undefined) {
          const nextPlate = normalizePlate(parsed.data.plateNumber);
          if (nextPlate !== current.plateNumber) {
            await tx.update(vehiclePlateHistoryTable).set({ effectiveTo: new Date() })
              .where(and(
                eq(vehiclePlateHistoryTable.vehicleId, current.id),
                eq(vehiclePlateHistoryTable.normalizedPlate, plateKey(current.plateNumber)),
                isNull(vehiclePlateHistoryTable.effectiveTo),
              ));
            await tx.insert(vehiclePlateHistoryTable).values({
              vehicleId: current.id,
              plateNumber: nextPlate,
              normalizedPlate: plateKey(nextPlate),
              source: "manual",
            });
            update.plateNumber = nextPlate;
          }
        }
        if (parsed.data.vehicleType !== undefined) update.vehicleType = parsed.data.vehicleType;
        if (parsed.data.brand !== undefined) update.brand = parsed.data.brand ?? null;
        if (parsed.data.model !== undefined) update.model = parsed.data.model ?? null;
        if (parsed.data.color !== undefined) update.color = parsed.data.color ?? null;
        if (parsed.data.notes !== undefined) update.notes = parsed.data.notes ?? null;
        if (Object.keys(update).length) {
          await tx.update(vehiclesTable).set(update).where(eq(vehiclesTable.id, current.id));
        }
        if (parsed.data.customerId !== undefined) {
          await addRelationship(
            tx,
            current.id,
            parsed.data.customerId,
            parsed.data.relationshipType ?? "owner",
          );
        }
        return { ok: true as const };
      });
      if ("error" in result) {
        res.status(result.error === "not_found" ? 404 : 404)
          .json({ error: result.error === "not_found" ? "Không tìm thấy phương tiện." : "Không tìm thấy khách hàng." });
        return;
      }
      const detail = await getVehicleDetail(params.data.id);
      if (!detail) {
        res.status(404).json({ error: "Không tìm thấy phương tiện." });
        return;
      }
      res.json(detail);
    } catch (error) {
      if (isUniqueViolation(error)) {
        res.status(409).json({ error: "Không thể cập nhật quan hệ phương tiện." });
        return;
      }
      throw error;
    }
  },
);

export default router;
