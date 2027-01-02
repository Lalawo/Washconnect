import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  ListServicePricingQueryParams,
  ListServicePricingResponse,
  ProposeServicePriceBody,
  ReviewServicePriceBody,
  ReviewServicePriceParams,
  ReviewServicePriceResponse,
  type ServicePriceRecord,
} from "@workspace/api-zod";
import {
  appUsersTable,
  db,
  locationsTable,
  partnersTable,
  serviceCatalogItemsTable,
  locationWashModelsTable,
  servicePricePoliciesTable,
  servicePriceRecordsTable,
  siteWashModelVehicleTypesTable,
  vehicleTypesTable,
  washModelServiceCompatibilitiesTable,
} from "@workspace/db";
import { priceProblem } from "../lib/stationServices";
import { alias } from "drizzle-orm/pg-core";
import { requirePermission, type AccessContext } from "../lib/access-control";
import {
  canManageLocation,
  canManagePartnerProfile,
  recordTenancyAudit,
  scopedPartnerIds,
  visibleLocations,
} from "./tenancy";

const router: IRouter = Router();
const reviewerUsers = alias(appUsersTable, "reviewer_users");

function isCalendarDate(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function intervalOverlaps(
  first: { effectiveFrom: string; effectiveTo: string | null },
  second: { effectiveFrom: string; effectiveTo: string | null },
) {
  return first.effectiveFrom <= (second.effectiveTo ?? "9999-12-31") &&
    second.effectiveFrom <= (first.effectiveTo ?? "9999-12-31");
}

function scopeFilter(input: { scopeType: string; scopeId: string | null }) {
  if (input.scopeType === "platform") return and(
    eq(servicePriceRecordsTable.scopeType, "platform"),
    isNull(servicePriceRecordsTable.partnerId),
    isNull(servicePriceRecordsTable.locationId),
  );
  if (input.scopeType === "partner") return and(
    eq(servicePriceRecordsTable.scopeType, "partner"),
    eq(servicePriceRecordsTable.partnerId, input.scopeId!),
  );
  return and(
    eq(servicePriceRecordsTable.scopeType, "location"),
    eq(servicePriceRecordsTable.locationId, input.scopeId!),
  );
}

async function serializeRecord(row: typeof servicePriceRecordsTable.$inferSelect): Promise<ServicePriceRecord> {
  const [item, requester, reviewer, partner, location] = await Promise.all([
    db.select({ code: serviceCatalogItemsTable.code, name: serviceCatalogItemsTable.name })
      .from(serviceCatalogItemsTable).where(eq(serviceCatalogItemsTable.id, row.catalogItemId)).limit(1),
    db.select({ name: appUsersTable.displayName })
      .from(appUsersTable).where(eq(appUsersTable.id, row.requestedBy)).limit(1),
    row.reviewedBy
      ? db.select({ name: reviewerUsers.displayName }).from(reviewerUsers).where(eq(reviewerUsers.id, row.reviewedBy)).limit(1)
      : Promise.resolve([]),
    row.partnerId
      ? db.select({ name: partnersTable.partnerName }).from(partnersTable).where(eq(partnersTable.id, row.partnerId)).limit(1)
      : Promise.resolve([]),
    row.locationId
      ? db.select({ name: locationsTable.locationName }).from(locationsTable).where(eq(locationsTable.id, row.locationId)).limit(1)
      : Promise.resolve([]),
  ]);
  return {
    id: row.id,
    catalogItemId: row.catalogItemId,
    itemCode: item[0]?.code ?? "",
    itemName: item[0]?.name ?? "",
    scopeType: row.scopeType as ServicePriceRecord["scopeType"],
    scopeId: row.partnerId ?? row.locationId,
    scopeName: row.scopeType === "platform" ? "Nền tảng" : partner[0]?.name ?? location[0]?.name ?? "",
    price: Number(row.price),
    vehiclePrices: row.vehiclePrices,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    status: row.status as ServicePriceRecord["status"],
    reason: row.reason,
    requestedBy: row.requestedBy,
    requestedByName: requester[0]?.name ?? "Không rõ",
    createdAt: row.createdAt,
    reviewedBy: row.reviewedBy,
    reviewedByName: reviewer[0]?.name ?? null,
    reviewedAt: row.reviewedAt,
    reviewReason: row.reviewReason,
  };
}

async function selectRelevantRecords(context: AccessContext, locationId?: string) {
  if (locationId) {
    const visible = await visibleLocations(context, locationId);
    const location = visible[0];
    if (!location) return null;
    const scopes = [
      scopeFilter({ scopeType: "platform", scopeId: null }),
      ...(location.partnerId ? [scopeFilter({ scopeType: "partner", scopeId: location.partnerId })] : []),
      scopeFilter({ scopeType: "location", scopeId: location.id }),
    ];
    return db.select().from(servicePriceRecordsTable)
      .where(or(...scopes))
      .orderBy(asc(servicePriceRecordsTable.effectiveFrom));
  }

  if (context.isPlatformAdmin) {
    return db.select().from(servicePriceRecordsTable)
      .orderBy(asc(servicePriceRecordsTable.effectiveFrom));
  }

  const partnerIds = await scopedPartnerIds(context);
  if (!partnerIds?.length) {
    return db.select().from(servicePriceRecordsTable)
      .where(scopeFilter({ scopeType: "platform", scopeId: null }))
      .orderBy(asc(servicePriceRecordsTable.effectiveFrom));
  }
  const scopedLocationRows = await db.select({ id: locationsTable.id }).from(locationsTable)
    .where(inArray(locationsTable.partnerId, partnerIds));
  const scopes = [
    scopeFilter({ scopeType: "platform", scopeId: null }),
    ...partnerIds.map((id) => scopeFilter({ scopeType: "partner", scopeId: id })),
    ...scopedLocationRows.map(({ id }) => scopeFilter({ scopeType: "location", scopeId: id })),
  ];
  return db.select().from(servicePriceRecordsTable)
    .where(or(...scopes))
    .orderBy(asc(servicePriceRecordsTable.effectiveFrom));
}

type Reader = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

/** The price against the ranges that bind it, for every vehicle type it will be charged to. */
async function rangeProblem(reader: Reader, record: Pick<typeof servicePriceRecordsTable.$inferSelect, "catalogItemId" | "scopeType" | "partnerId" | "locationId" | "price" | "vehiclePrices">) {
  const policies = await reader.select().from(servicePricePoliciesTable)
    .where(and(eq(servicePricePoliciesTable.catalogItemId, record.catalogItemId), eq(servicePricePoliciesTable.status, "active")));
  if (!policies.length) return null;
  const [types, rules, station, own] = await Promise.all([
    reader.select({ code: vehicleTypesTable.typeCode, name: vehicleTypesTable.typeName }).from(vehicleTypesTable).where(eq(vehicleTypesTable.status, "active")),
    reader.select({ code: washModelServiceCompatibilitiesTable.vehicleTypeCode }).from(washModelServiceCompatibilitiesTable)
      .where(and(eq(washModelServiceCompatibilitiesTable.serviceId, record.catalogItemId), eq(washModelServiceCompatibilitiesTable.status, "active"))),
    reader.select({ partnerId: locationsTable.partnerId }).from(locationsTable).where(eq(locationsTable.id, record.locationId ?? "00000000-0000-0000-0000-000000000000")),
    reader.select({ code: siteWashModelVehicleTypesTable.vehicleTypeCode }).from(siteWashModelVehicleTypesTable)
      .innerJoin(locationWashModelsTable, eq(locationWashModelsTable.id, siteWashModelVehicleTypesTable.assignmentId))
      .where(and(eq(locationWashModelsTable.locationId, record.locationId ?? "00000000-0000-0000-0000-000000000000"), eq(locationWashModelsTable.enabled, true), eq(siteWashModelVehicleTypesTable.status, "active"))),
  ]);
  const sold = types.filter((type) => (!rules.length || rules.some((rule) => rule.code === type.code)) && (!own.length || own.some((row) => row.code === type.code)));
  return priceProblem(policies, { ...record, partnerId: record.partnerId ?? station[0]?.partnerId ?? null }, sold);
}

async function applyApprovedPrice(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  record: typeof servicePriceRecordsTable.$inferSelect,
  reviewerId: string,
) {
  const lockKey = `${record.scopeType}:${record.partnerId ?? record.locationId ?? "platform"}:${record.catalogItemId}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);
  const sameScope = scopeFilter({
    scopeType: record.scopeType,
    scopeId: record.partnerId ?? record.locationId,
  });
  const approved = await tx.select().from(servicePriceRecordsTable)
    .where(and(
      sameScope,
      eq(servicePriceRecordsTable.catalogItemId, record.catalogItemId),
      eq(servicePriceRecordsTable.status, "approved"),
    ));
  const overlaps = approved.filter((other) => intervalOverlaps(
    { effectiveFrom: record.effectiveFrom, effectiveTo: record.effectiveTo },
    { effectiveFrom: other.effectiveFrom, effectiveTo: other.effectiveTo },
  ));

  for (const previous of overlaps) {
    const proposalCoversPreviousEnd = record.effectiveTo === null ||
      (previous.effectiveTo !== null && record.effectiveTo >= previous.effectiveTo);
    if (previous.effectiveFrom >= record.effectiveFrom || !proposalCoversPreviousEnd) {
      return { conflict: true as const };
    }
  }

  const dayBeforeStart = new Date(`${record.effectiveFrom}T00:00:00.000Z`);
  dayBeforeStart.setUTCDate(dayBeforeStart.getUTCDate() - 1);
  const newEnd = dayBeforeStart.toISOString().slice(0, 10);
  const closedRecords: typeof servicePriceRecordsTable.$inferSelect[] = [];
  for (const previous of overlaps) {
    await tx.update(servicePriceRecordsTable)
      .set({ effectiveTo: newEnd })
      .where(and(
        eq(servicePriceRecordsTable.id, previous.id),
        eq(servicePriceRecordsTable.status, "approved"),
      ));
    closedRecords.push(previous);
  }

  const [approvedRecord] = await tx.update(servicePriceRecordsTable)
    .set({
      status: "approved",
      reviewedBy: reviewerId,
      reviewedAt: new Date(),
      reviewReason: "Được phê duyệt khi tạo giá tại phạm vi nền tảng.",
    })
    .where(eq(servicePriceRecordsTable.id, record.id))
    .returning();
  return { conflict: false as const, record: approvedRecord, closedRecords };
}

router.get(
  "/v1/tenancy/service-pricing",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ListServicePricingQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const rows = await selectRelevantRecords(
        res.locals.accessContext as AccessContext,
        parsed.data.locationId,
      );
      if (rows === null) {
        res.status(404).json({ error: "Location not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const records = await Promise.all(rows.map(serializeRecord));
      res.json(ListServicePricingResponse.parse({ locationId: parsed.data.locationId ?? null, records }));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/service-pricing",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ProposeServicePriceBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const input = parsed.data;
      if (!isCalendarDate(input.effectiveFrom) ||
        (input.effectiveTo && (!isCalendarDate(input.effectiveTo) || input.effectiveTo < input.effectiveFrom))) {
        res.status(400).json({ error: "Ngày hiệu lực không hợp lệ." });
        return;
      }
      if (
        (input.scopeType === "platform" && (!context.isPlatformAdmin || input.scopeId !== null)) ||
        (input.scopeType !== "platform" && !input.scopeId)
      ) {
        res.status(403).json({ error: "Không có quyền thay đổi giá trong phạm vi đã chọn.", code: "SCOPE_DENIED" });
        return;
      }
      if (input.scopeType === "partner") {
        if (!(await canManagePartnerProfile(context, input.scopeId!))) {
          res.status(404).json({ error: "Partner not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
          return;
        }
      } else if (input.scopeType === "location") {
        const [location] = await db.select({
          id: locationsTable.id,
          partnerId: locationsTable.partnerId,
          brandId: locationsTable.brandId,
        }).from(locationsTable).where(eq(locationsTable.id, input.scopeId!)).limit(1);
        if (!location || !await canManageLocation(context, location)) {
          res.status(404).json({ error: "Location not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
          return;
        }
      }
      const [item] = await db.select().from(serviceCatalogItemsTable)
        .where(eq(serviceCatalogItemsTable.id, input.catalogItemId)).limit(1);
      if (!item || item.status !== "active") {
        res.status(404).json({ error: "Không tìm thấy dịch vụ đang hoạt động." });
        return;
      }

      const vehiclePrices = input.vehiclePrices ?? {}, vehicleCodes = Object.keys(vehiclePrices);
      const known = vehicleCodes.length ? await db.select({ code: vehicleTypesTable.typeCode }).from(vehicleTypesTable).where(and(inArray(vehicleTypesTable.typeCode, vehicleCodes), eq(vehicleTypesTable.status, "active"))) : [];
      if (known.length !== vehicleCodes.length) {
        res.status(400).json({ error: "Có loại xe không còn trong danh mục." });
        return;
      }
      const outOfRange = await rangeProblem(db, {
        catalogItemId: input.catalogItemId, scopeType: input.scopeType, partnerId: input.scopeType === "partner" ? input.scopeId : null,
        locationId: input.scopeType === "location" ? input.scopeId : null, price: String(input.price), vehiclePrices,
      });
      if (outOfRange) {
        res.status(409).json({ error: outOfRange, code: "PRICE_OUT_OF_RANGE" });
        return;
      }

      const autoApprove = input.scopeType === "platform" && context.isPlatformAdmin;
      let created: typeof servicePriceRecordsTable.$inferSelect | undefined;
      let closedRecords: typeof servicePriceRecordsTable.$inferSelect[] = [];
      await db.transaction(async (tx) => {
        const lockKey = `${input.scopeType}:${input.scopeId ?? "platform"}:${input.catalogItemId}`;
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);
        const [row] = await tx.insert(servicePriceRecordsTable).values({
          catalogItemId: input.catalogItemId,
          scopeType: input.scopeType,
          partnerId: input.scopeType === "partner" ? input.scopeId : null,
          locationId: input.scopeType === "location" ? input.scopeId : null,
          price: String(input.price),
          vehiclePrices,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo ?? null,
          status: autoApprove ? "pending" : "pending",
          reason: input.reason.trim(),
          requestedBy: context.user.id,
        }).returning();
        if (!row) return;
        if (autoApprove) {
          const applied = await applyApprovedPrice(tx, row, context.user.id);
          if (applied.conflict) throw new PriceConflictError();
          created = applied.record;
          closedRecords = applied.closedRecords;
        } else {
          created = row;
        }
      });
      if (!created) {
        res.status(500).json({ error: "Không thể tạo đề xuất giá." });
        return;
      }
      await recordTenancyAudit(context, "create", "service_price_record", created.id, {
        catalogItemId: created.catalogItemId,
        scopeType: created.scopeType,
        scopeId: created.partnerId ?? created.locationId,
        price: Number(created.price),
        ...(vehicleCodes.length ? { vehiclePrices } : {}),
        effectiveFrom: created.effectiveFrom,
        effectiveTo: created.effectiveTo,
        status: created.status,
        reason: created.reason,
        closedPriceRecordIds: closedRecords.map((record) => record.id),
      });
      res.status(201).json(ReviewServicePriceResponse.parse(await serializeRecord(created)));
    } catch (error) {
      if (error instanceof PriceConflictError || isUniqueViolation(error)) {
        res.status(409).json({ error: "Khoảng hiệu lực bị trùng với một giá khác trong cùng phạm vi." });
        return;
      }
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/service-pricing/:id/review",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = ReviewServicePriceParams.safeParse(req.params);
      const parsed = ReviewServicePriceBody.safeParse(req.body);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const reviewerId = (res.locals.accessContext as AccessContext).user.id;
      const result = await db.transaction(async (tx) => {
        const [pending] = await tx.select().from(servicePriceRecordsTable)
          .where(and(
            eq(servicePriceRecordsTable.id, params.data.id),
            eq(servicePriceRecordsTable.status, "pending"),
          ))
          .limit(1);
        if (!pending) return { kind: "missing" as const };
        if (pending.requestedBy === reviewerId && parsed.data.decision === "approve") {
          return { kind: "self" as const };
        }
        if (parsed.data.decision === "reject") {
          const [rejected] = await tx.update(servicePriceRecordsTable).set({
            status: "rejected",
            reviewedBy: reviewerId,
            reviewedAt: new Date(),
            reviewReason: parsed.data.reason.trim(),
          }).where(and(
            eq(servicePriceRecordsTable.id, pending.id),
            eq(servicePriceRecordsTable.status, "pending"),
          )).returning();
          return rejected
            ? { kind: "reviewed" as const, record: rejected, closedRecords: [] }
            : { kind: "missing" as const };
        }
        // The range may have changed since the price was proposed.
        const outOfRange = await rangeProblem(tx, pending);
        if (outOfRange) return { kind: "range" as const, error: outOfRange };
        const applied = await applyApprovedPrice(tx, pending, reviewerId);
        if (applied.conflict) return { kind: "conflict" as const };
        if (!applied.record) return { kind: "missing" as const };
        const [record] = await tx.update(servicePriceRecordsTable).set({
          reviewReason: parsed.data.reason.trim(),
        }).where(eq(servicePriceRecordsTable.id, applied.record.id)).returning();
        return record
          ? { kind: "reviewed" as const, record, closedRecords: applied.closedRecords }
          : { kind: "missing" as const };
      });
      if (result.kind === "missing") {
        res.status(404).json({ error: "Không tìm thấy đề xuất giá đang chờ duyệt." });
        return;
      }
      if (result.kind === "self") {
        res.status(400).json({ error: "Người đề xuất không thể tự phê duyệt thay đổi giá." });
        return;
      }
      if (result.kind === "range") {
        res.status(409).json({ error: result.error, code: "PRICE_OUT_OF_RANGE" });
        return;
      }
      if (result.kind === "conflict") {
        res.status(409).json({ error: "Khoảng hiệu lực xung đột với giá đã duyệt trong cùng phạm vi." });
        return;
      }
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        parsed.data.decision,
        "service_price_record",
        result.record.id,
        {
          status: result.record.status,
          reviewedBy: reviewerId,
          reviewedAt: result.record.reviewedAt?.toISOString() ?? null,
          reviewReason: result.record.reviewReason,
          closedPriceRecordIds: result.closedRecords.map((record) => record.id),
        },
        { status: "pending" },
      );
      res.json(ReviewServicePriceResponse.parse(await serializeRecord(result.record)));
    } catch (error) {
      next(error);
    }
  },
);

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const candidate = error as { code?: unknown; cause?: unknown };
  return candidate.code === "23505" || isUniqueViolation(candidate.cause, depth + 1);
}

class PriceConflictError extends Error {}

export default router;
