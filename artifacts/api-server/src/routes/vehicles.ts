import { Router, type IRouter } from "express";
import {
  CreateVehicleBody,
  GetVehicleResponse,
  ListVehiclesQueryParams,
  ListVehiclesResponse,
  UpdateVehicleBody,
  UpdateVehicleParams,
} from "@workspace/api-zod";
import {
  db,
  anprEventsTable,
  customerPackageEntitlementsTable,
  servicePackagesTable,
  usersTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
  locationsTable,
  partnersTable,
  provincesTable,
  vehicleRecognitionResultsTable,
  washSessionsTable,
  washVisitsTable,
} from "@workspace/db";
import { and, desc, eq, ilike, inArray, isNull, or, count, sum, max } from "drizzle-orm";
import { requirePermission } from "../lib/access-control";
import {
  listMasterWashVisits,
  summarizeFavoriteSites,
  summarizeMasterWashOrder,
  summarizeMasterWashVisit,
} from "../lib/master-data-history";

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
    .where(and(
      eq(vehiclesTable.id, id),
      isNull(vehiclesTable.mergedIntoVehicleId),
      isNull(usersTable.mergedIntoCustomerId),
    ))
    .limit(1);
  if (!row) return null;

  const [plateHistory, relations, mergedSources] = await Promise.all([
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
    db.select({
      customerId: vehiclesTable.customerId,
      plateNumber: vehiclesTable.plateNumber,
    }).from(vehiclesTable)
      .where(eq(vehiclesTable.mergedIntoVehicleId, id)),
  ]);
  const activePlates = [...new Set([
    row.plateNumber,
    ...plateHistory.map(({ plateNumber }) => plateNumber),
    ...mergedSources.map(({ plateNumber }) => plateNumber),
  ])];
  const relationIds = [...new Set([
    row.customerId,
    ...relations.map(({ customerId }) => customerId),
    ...mergedSources.map(({ customerId }) => customerId),
  ])];
  const normalizedPlates = [...new Set(activePlates.map(plateKey))];
  const [sessions, serviceVisits, packageRows, anprRows, sessionStats] = await Promise.all([
    db.select().from(washSessionsTable)
      .where(and(
        eq(washSessionsTable.status, "completed"),
        inArray(washSessionsTable.plateNumber, activePlates),
        inArray(washSessionsTable.userId, relationIds),
      ))
      .orderBy(desc(washSessionsTable.startTime))
      .limit(100),
    listMasterWashVisits({ vehicleIds: [id], plateNumbers: activePlates }),
    db.select({ entitlement: customerPackageEntitlementsTable, servicePackage: servicePackagesTable })
      .from(customerPackageEntitlementsTable)
      .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
      .where(or(
        eq(customerPackageEntitlementsTable.customerId, row.customerId),
        eq(customerPackageEntitlementsTable.vehicleId, id),
      ))
      .orderBy(desc(customerPackageEntitlementsTable.issuedAt)),
    db.select({
      event: anprEventsTable,
      recognizedPlate: vehicleRecognitionResultsTable.recognizedPlate,
      confidence: vehicleRecognitionResultsTable.confidence,
      locationName: locationsTable.locationName,
      partnerName: partnersTable.partnerName,
      provinceName: provincesTable.provinceName,
    })
      .from(anprEventsTable)
      .leftJoin(vehicleRecognitionResultsTable, eq(vehicleRecognitionResultsTable.eventId, anprEventsTable.id))
      .innerJoin(locationsTable, eq(locationsTable.id, anprEventsTable.locationId))
      .leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
      .leftJoin(provincesTable, eq(provincesTable.id, locationsTable.provinceId))
      .where(or(
        inArray(anprEventsTable.normalizedPlate, normalizedPlates),
        eq(vehicleRecognitionResultsTable.candidateVehicleId, id),
      ))
      .orderBy(desc(anprEventsTable.capturedAt))
      .limit(100),
    db.select({
      totalVisits: count(),
      totalSpend: sum(washSessionsTable.totalAmount),
      lastWash: max(washSessionsTable.startTime),
    }).from(washSessionsTable).where(and(
      eq(washSessionsTable.status, "completed"),
      inArray(washSessionsTable.plateNumber, activePlates),
      inArray(washSessionsTable.userId, relationIds),
    )),
  ]);
  const serviceHistory = serviceVisits.filter(({ visit }) => visit.status === "exited");
  const washOrders = serviceVisits
    .map(summarizeMasterWashOrder)
    .filter((order): order is NonNullable<typeof order> => order !== null);
  const totalVisits = serviceHistory.length + Number(sessionStats[0]?.totalVisits ?? 0);
  const totalSpend = serviceHistory.reduce((sum, row) => sum + (row.order ? Number(row.order.totalAmount) : 0), 0)
    + Number(sessionStats[0]?.totalSpend ?? 0);
  const allVisitDates = [
    ...serviceHistory.map(({ visit }) => visit.arrivedAt),
    ...(sessionStats[0]?.lastWash ? [sessionStats[0].lastWash] : []),
  ].sort((a, b) => b.getTime() - a.getTime());
  const anprByEvent = new Map<string, (typeof anprRows)[number]>();
  for (const record of anprRows) {
    if (!anprByEvent.has(record.event.id)) anprByEvent.set(record.event.id, record);
  }
  return GetVehicleResponse.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    totalVisits,
    totalSpend,
    lastWash: allVisitDates[0]?.toISOString() ?? null,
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
    serviceHistory: serviceHistory.slice(0, 100).map(summarizeMasterWashVisit),
    washOrders: washOrders.slice(0, 100),
    favoriteSites: summarizeFavoriteSites(serviceHistory),
    packageBalances: packageRows.map(({ entitlement, servicePackage }) => ({
      id: entitlement.id,
      customerId: entitlement.customerId,
      packageId: entitlement.packageId,
      packageCode: servicePackage.packageCode,
      packageName: servicePackage.packageName,
      status: entitlement.expiresAt && entitlement.expiresAt.getTime() <= Date.now()
        ? "expired"
        : entitlement.remainingUses <= 0
          ? "exhausted"
          : entitlement.status,
      totalUses: entitlement.totalUses,
      remainingUses: entitlement.remainingUses,
      reservedUses: entitlement.reservedUses,
      issuedAt: entitlement.issuedAt.toISOString(),
      validFrom: entitlement.validFrom.toISOString(),
      expiresAt: entitlement.expiresAt?.toISOString() ?? null,
      branchIds: entitlement.branchIds,
      coveredVehicleTypes: entitlement.coveredVehicleTypes,
      coveredModes: entitlement.coveredModes,
      voucherCode: entitlement.voucherCode,
      businessId: entitlement.businessId,
      vehicleId: entitlement.vehicleId,
      businessLocationId: entitlement.businessLocationId,
    })),
    anprHistory: [...anprByEvent.values()].map((record) => ({
      id: record.event.id,
      capturedAt: record.event.capturedAt.toISOString(),
      source: record.event.source,
      processingStatus: record.event.processingStatus,
      rawPlate: record.event.rawPlate,
      recognizedPlate: record.recognizedPlate,
      confidence: record.confidence,
      locationName: record.locationName,
      partnerName: record.partnerName,
      provinceName: record.provinceName,
    })),
  });
}

router.get("/vehicles", async (req, res): Promise<void> => {
  const parsed = ListVehiclesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Tham số lọc phương tiện không hợp lệ." });
    return;
  }
  const { q, type, partnerId, provinceId, locationId } = parsed.data;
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
      isNull(vehiclesTable.mergedIntoVehicleId),
      isNull(usersTable.mergedIntoCustomerId),
      q ? or(
        ilike(vehiclesTable.plateNumber, `%${q}%`),
        ilike(usersTable.name, `%${q}%`),
        ilike(usersTable.phone, `%${q}%`),
      ) : undefined,
      type ? eq(vehiclesTable.vehicleType, type) : undefined,
    ))
    .orderBy(desc(vehiclesTable.createdAt));

  const ids = rows.map(({ id }) => id);
  const [history, relations, mergedSources] = ids.length
    ? await Promise.all([
        db.select().from(vehiclePlateHistoryTable).where(inArray(vehiclePlateHistoryTable.vehicleId, ids)),
        db.select().from(vehicleCustomerLinksTable)
          .where(and(inArray(vehicleCustomerLinksTable.vehicleId, ids), eq(vehicleCustomerLinksTable.status, "active"))),
        db.select({
          customerId: vehiclesTable.customerId,
          plateNumber: vehiclesTable.plateNumber,
          mergedIntoVehicleId: vehiclesTable.mergedIntoVehicleId,
        }).from(vehiclesTable)
          .where(inArray(vehiclesTable.mergedIntoVehicleId, ids)),
      ])
    : [[], [], []];
  const sessionPlates = [...new Set([
    ...rows.map(({ plateNumber }) => plateNumber),
    ...history.map(({ plateNumber }) => plateNumber),
    ...mergedSources.map(({ plateNumber }) => plateNumber),
  ])];
  const visitRows = ids.length
    ? await listMasterWashVisits({ vehicleIds: ids, plateNumbers: sessionPlates })
    : [];
  const relationIds = [...new Set([
    ...rows.map(({ customerId }) => customerId),
    ...relations.map(({ customerId }) => customerId),
    ...mergedSources.map(({ customerId }) => customerId),
  ])];
  const legacySessions = sessionPlates.length && relationIds.length
    ? await db.select({
        userId: washSessionsTable.userId,
        plateNumber: washSessionsTable.plateNumber,
        startTime: washSessionsTable.startTime,
        totalAmount: washSessionsTable.totalAmount,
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
  const visitSpend = new Map<number, number>();
  const latestSite = new Map<number, (typeof visitRows)[number]>();
  for (const row of visitRows) {
    if (row.visit.status !== "exited") continue;
    const matchingVehicles = row.visit.vehicleId !== null
      ? [row.visit.vehicleId]
      : rows.filter((vehicle) => new Set([
          vehicle.plateNumber,
          ...(historyByVehicle.get(vehicle.id) ?? []).map(({ plateNumber }) => plateNumber),
        ]).has(row.visit.plateNumber)).map((vehicle) => vehicle.id);
    for (const vehicleId of matchingVehicles) {
      visitCounts.set(vehicleId, (visitCounts.get(vehicleId) ?? 0) + 1);
      visitSpend.set(vehicleId, (visitSpend.get(vehicleId) ?? 0) + (row.order ? Number(row.order.totalAmount) : 0));
      if (!lastWash.has(vehicleId)) lastWash.set(vehicleId, row.visit.arrivedAt.toISOString());
      if (!latestSite.has(vehicleId)) latestSite.set(vehicleId, row);
    }
  }
  const sessionCountByVehicle = new Map<number, number>();
  const sessionSpendByVehicle = new Map<number, number>();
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
        sessionSpendByVehicle.set(row.id, (sessionSpendByVehicle.get(row.id) ?? 0) + Number(session.totalAmount));
        if (!lastWash.has(row.id)) lastWash.set(row.id, session.startTime.toISOString());
      }
    }
  }

  const filteredRows = rows.filter((vehicle) =>
    visitRows.some((row) =>
      (row.visit.vehicleId === vehicle.id ||
        (row.visit.vehicleId === null && new Set([
          vehicle.plateNumber,
          ...(historyByVehicle.get(vehicle.id) ?? []).map(({ plateNumber }) => plateNumber),
        ]).has(row.visit.plateNumber))) &&
      (!partnerId || row.partnerId === partnerId) &&
      (!provinceId || row.provinceId === provinceId) &&
      (!locationId || row.locationId === locationId),
    ) || (!partnerId && !provinceId && !locationId),
  );
  res.json(ListVehiclesResponse.parse(filteredRows.map((vehicle) => {
    const site = latestSite.get(vehicle.id);
    return {
    ...vehicle,
    createdAt: vehicle.createdAt.toISOString(),
    totalVisits: (visitCounts.get(vehicle.id) ?? 0) + (sessionCountByVehicle.get(vehicle.id) ?? 0),
    lastWash: lastWash.get(vehicle.id) ?? null,
    totalSpend: (visitSpend.get(vehicle.id) ?? 0) + (sessionSpendByVehicle.get(vehicle.id) ?? 0),
    lastSite: site?.locationName || site?.branchName || null,
    partnerName: site?.partnerName ?? null,
    provinceName: site?.provinceName ?? null,
    plateHistory: (historyByVehicle.get(vehicle.id) ?? []).map((plate) => ({
      plateNumber: plate.plateNumber,
      effectiveFrom: plate.effectiveFrom,
      effectiveTo: plate.effectiveTo,
      source: plate.source,
    })),
  };
  })));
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
          .where(and(
            eq(usersTable.id, parsed.data.customerId),
            eq(usersTable.role, "customer"),
            isNull(usersTable.mergedIntoCustomerId),
          ))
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
        if (current.mergedIntoVehicleId !== null) return { error: "not_found" as const };
        if (parsed.data.customerId !== undefined) {
          const [customer] = await tx.select({ id: usersTable.id }).from(usersTable)
            .where(and(
              eq(usersTable.id, parsed.data.customerId),
              eq(usersTable.role, "customer"),
              isNull(usersTable.mergedIntoCustomerId),
            ))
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
