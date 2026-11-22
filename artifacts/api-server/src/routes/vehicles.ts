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
  anprReviewDecisionsTable,
  branchesTable,
  customerPackageEntitlementsTable,
  locationsTable,
  partnersTable,
  provincesTable,
  servicePackagesTable,
  usersTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
  vehicleRecognitionResultsTable,
  washOrdersTable,
  washSessionsTable,
  washVisitsTable,
} from "@workspace/db";
import { and, count, desc, eq, ilike, inArray, isNull, or, sum } from "drizzle-orm";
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
  const visitRows = await db.select({
    visit: washVisitsTable,
    order: washOrdersTable,
    branchName: branchesTable.name,
    siteName: locationsTable.locationName,
    partnerName: partnersTable.partnerName,
    provinceName: provincesTable.provinceName,
  }).from(washVisitsTable)
    .innerJoin(branchesTable, eq(branchesTable.id, washVisitsTable.branchId))
    .leftJoin(locationsTable, or(
      eq(locationsTable.id, washVisitsTable.locationId),
      eq(locationsTable.legacyBranchId, washVisitsTable.branchId),
    ))
    .leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
    .leftJoin(provincesTable, eq(provincesTable.id, locationsTable.provinceId))
    .leftJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
    .where(and(
      or(
        eq(washVisitsTable.vehicleId, id),
        inArray(washVisitsTable.plateNumber, activePlates),
      ),
      eq(washVisitsTable.status, "exited"),
    ))
    .orderBy(desc(washVisitsTable.arrivedAt));
  const sessionAggregate = activePlates.length && relationIds.length
    ? await db.select({
        total: count(),
        amount: sum(washSessionsTable.totalAmount),
      }).from(washSessionsTable)
        .where(and(
          eq(washSessionsTable.status, "completed"),
          inArray(washSessionsTable.plateNumber, activePlates),
          inArray(washSessionsTable.userId, relationIds),
        ))
    : [{ total: 0, amount: null }];
  const packageRows = relationIds.length
    ? await db.select({
        entitlement: customerPackageEntitlementsTable,
        servicePackage: servicePackagesTable,
      }).from(customerPackageEntitlementsTable)
        .innerJoin(servicePackagesTable, eq(servicePackagesTable.id, customerPackageEntitlementsTable.packageId))
        .where(or(
          eq(customerPackageEntitlementsTable.vehicleId, id),
          and(
            inArray(customerPackageEntitlementsTable.customerId, relationIds),
            isNull(customerPackageEntitlementsTable.vehicleId),
          ),
        ))
        .orderBy(desc(customerPackageEntitlementsTable.issuedAt))
    : [];
  const normalizedPlates = [...new Set(activePlates.map(plateKey))];
  const anprHistory = normalizedPlates.length
    ? await db.select({
        eventId: anprEventsTable.id,
        plateNumber: vehicleRecognitionResultsTable.recognizedPlate,
        eventPlate: anprEventsTable.rawPlate,
        source: anprEventsTable.source,
        capturedAt: anprEventsTable.capturedAt,
        locationName: locationsTable.locationName,
        processingStatus: anprEventsTable.processingStatus,
        confidence: vehicleRecognitionResultsTable.confidence,
        reviewDecision: anprReviewDecisionsTable.decision,
        acceptedPlate: anprReviewDecisionsTable.acceptedPlate,
      }).from(anprEventsTable)
        .leftJoin(locationsTable, eq(locationsTable.id, anprEventsTable.locationId))
        .leftJoin(vehicleRecognitionResultsTable, and(
          eq(vehicleRecognitionResultsTable.eventId, anprEventsTable.id),
          eq(vehicleRecognitionResultsTable.locationId, anprEventsTable.locationId),
        ))
        .leftJoin(anprReviewDecisionsTable, eq(anprReviewDecisionsTable.eventId, anprEventsTable.id))
        .where(or(
          inArray(anprEventsTable.normalizedPlate, normalizedPlates),
          eq(vehicleRecognitionResultsTable.candidateVehicleId, id),
        ))
        .orderBy(desc(anprEventsTable.capturedAt))
        .limit(50)
    : [];
  const visitSpend = visitRows.reduce((total, { order }) => total + Number(order?.totalAmount ?? 0), 0);
  const sessionSpend = Number(sessionAggregate[0]?.amount ?? 0);
  const sitesByBranch = new Map<number, {
    branchId: number;
    siteName: string;
    partnerName: string | null;
    provinceName: string | null;
    totalVisits: number;
    lastVisit: string | null;
  }>();
  for (const { visit, branchName, siteName, partnerName, provinceName } of visitRows) {
    const current = sitesByBranch.get(visit.branchId) ?? {
      branchId: visit.branchId,
      siteName: siteName || branchName,
      partnerName,
      provinceName,
      totalVisits: 0,
      lastVisit: null,
    };
    current.totalVisits += 1;
    current.lastVisit ??= visit.exitedAt?.toISOString() ?? visit.arrivedAt.toISOString();
    sitesByBranch.set(visit.branchId, current);
  }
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
    totalVisits: visitRows.length + Number(sessionAggregate[0]?.total ?? 0),
    totalSpend: visitSpend + sessionSpend,
    recentVisits: visitRows.slice(0, 50).map(({ visit, order, branchName }) => ({
      id: visit.id,
      publicId: visit.publicId,
      branchName,
      plateNumber: visit.plateNumber,
      vehicleType: visit.vehicleType,
      washMode: visit.washMode,
      status: visit.status,
      totalAmount: Number(order?.totalAmount ?? 0),
      orderPublicId: order?.publicId ?? null,
      paymentMethod: order?.paymentMethod ?? null,
      paymentStatus: order?.paymentStatus ?? null,
      services: order?.services ?? [],
      arrivedAt: visit.arrivedAt,
      exitedAt: visit.exitedAt,
    })),
    sitesVisited: [...sitesByBranch.values()].sort((a, b) => b.totalVisits - a.totalVisits),
    packageBalances: packageRows.map(({ entitlement, servicePackage }) => ({
      id: entitlement.id,
      customerId: entitlement.customerId,
      businessId: entitlement.businessId,
      vehicleId: entitlement.vehicleId,
      businessLocationId: entitlement.businessLocationId,
      packageId: entitlement.packageId,
      packageCode: servicePackage.packageCode,
      packageName: servicePackage.packageName,
      status: entitlement.status === "suspended"
        ? "suspended"
        : entitlement.expiresAt && entitlement.expiresAt <= new Date()
          ? "expired"
          : entitlement.remainingUses === 0 && entitlement.reservedUses === 0
            ? "exhausted"
            : "active",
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
    })),
    anprHistory: anprHistory.map((event) => ({
      eventId: event.eventId,
      plateNumber: event.plateNumber || event.eventPlate,
      source: event.source,
      capturedAt: event.capturedAt.toISOString(),
      locationName: event.locationName,
      processingStatus: event.processingStatus,
      confidence: event.confidence,
      reviewDecision: event.reviewDecision,
      acceptedPlate: event.acceptedPlate,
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

router.get("/vehicles", requirePermission("vehicles.read", { platformOnly: true }), async (req, res): Promise<void> => {
  const parsed = ListVehiclesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Bộ lọc phương tiện không hợp lệ." });
    return;
  }
  const { q, type, partnerId, provinceId, branchId } = parsed.data;
  const allRows = await db.select({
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

  const ids = allRows.map(({ id }) => id);
  const [history, relations, visitRows] = ids.length
    ? await Promise.all([
        db.select().from(vehiclePlateHistoryTable).where(inArray(vehiclePlateHistoryTable.vehicleId, ids)),
        db.select().from(vehicleCustomerLinksTable)
          .where(and(inArray(vehicleCustomerLinksTable.vehicleId, ids), eq(vehicleCustomerLinksTable.status, "active"))),
        db.select({
          id: washVisitsTable.id,
          vehicleId: washVisitsTable.vehicleId,
          branchId: washVisitsTable.branchId,
          branchName: branchesTable.name,
          siteName: locationsTable.locationName,
          partnerId: locationsTable.partnerId,
          partnerName: partnersTable.partnerName,
          provinceId: locationsTable.provinceId,
          provinceName: provincesTable.provinceName,
          arrivedAt: washVisitsTable.arrivedAt,
          amount: washOrdersTable.totalAmount,
          status: washVisitsTable.status,
        }).from(washVisitsTable)
          .innerJoin(branchesTable, eq(branchesTable.id, washVisitsTable.branchId))
          .leftJoin(locationsTable, or(
            eq(locationsTable.id, washVisitsTable.locationId),
            eq(locationsTable.legacyBranchId, washVisitsTable.branchId),
          ))
          .leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
          .leftJoin(provincesTable, eq(provincesTable.id, locationsTable.provinceId))
          .leftJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
          .where(and(inArray(washVisitsTable.vehicleId, ids), eq(washVisitsTable.status, "exited")))
          .orderBy(desc(washVisitsTable.arrivedAt)),
      ])
    : [[], [], []];
  const matchingVehicleIds = partnerId || provinceId || branchId != null
    ? new Set(visitRows.filter((visit) =>
        visit.vehicleId !== null
        && (!partnerId || visit.partnerId === partnerId)
        && (!provinceId || visit.provinceId === provinceId)
        && (branchId == null || visit.branchId === branchId),
      ).map((visit) => visit.vehicleId as number))
    : null;
  const rows = matchingVehicleIds
    ? allRows.filter(({ id }) => matchingVehicleIds.has(id))
    : allRows;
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
    preferredSite: (() => {
      const grouped = new Map<number, { count: number; label: string }>();
      for (const visit of visitRows) {
        if (visit.vehicleId !== vehicle.id) continue;
        const current = grouped.get(visit.branchId) ?? { count: 0, label: visit.siteName || visit.branchName };
        current.count += 1;
        grouped.set(visit.branchId, current);
      }
      return [...grouped.values()].sort((a, b) => b.count - a.count)[0]?.label ?? null;
    })(),
    partnerId: (() => visitRows.find((visit) => visit.vehicleId === vehicle.id)?.partnerId ?? null)(),
    partnerName: (() => visitRows.find((visit) => visit.vehicleId === vehicle.id)?.partnerName ?? null)(),
    provinceId: (() => visitRows.find((visit) => visit.vehicleId === vehicle.id)?.provinceId ?? null)(),
    provinceName: (() => visitRows.find((visit) => visit.vehicleId === vehicle.id)?.provinceName ?? null)(),
    branchId: (() => visitRows.find((visit) => visit.vehicleId === vehicle.id)?.branchId ?? null)(),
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

router.get("/vehicles/:id", requirePermission("vehicles.read", { platformOnly: true }), async (req, res): Promise<void> => {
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
