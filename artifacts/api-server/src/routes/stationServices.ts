import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  GetStationServiceAvailabilityParams, GetStationServiceAvailabilityResponse, ListPricePoliciesResponse, RetirePricePolicyBody, RetirePricePolicyParams, RetirePricePolicyResponse,
  SavePricePolicyBody, UpdateStationServiceSettingsBody, UpdateStationServiceSettingsParams, UpdateStationServiceSettingsResponse,
} from "@workspace/api-zod";
import {
  appUsersTable, db, locationBaysTable, locationServiceAssignmentsTable, partnersTable, serviceCatalogItemsTable, servicePricePoliciesTable, stationServiceBaysTable, vehicleTypesTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { rangeText, stationServices } from "../lib/stationServices";
import { syncSiteOperationServices } from "../lib/siteOperationServices";
import { canManageLocation, canManagePartnerProfile, recordTenancyAudit, scopedPartnerIds, visibleLocations } from "./tenancy";

const router: IRouter = Router();
const partners = alias(partnersTable, "policy_partner");

async function availability(context: AccessContext, locationId: string) {
  const [location] = await visibleLocations(context, locationId);
  const state = location && await stationServices(db, location.id);
  return state ? { locationId, canEdit: await canManageLocation(context, location), bays: state.bays, services: state.services } : null;
}

router.get("/v1/tenancy/locations/:locationId/service-availability", requirePermission("tenancy.read"), async (req, res): Promise<void> => {
  const params = GetStationServiceAvailabilityParams.safeParse(req.params);
  const view = params.success ? await availability(res.locals.accessContext as AccessContext, params.data.locationId) : null;
  if (!view) { res.status(404).json({ error: "Không tìm thấy trạm.", code: "RESOURCE_NOT_FOUND" }); return; }
  res.json(GetStationServiceAvailabilityResponse.parse(view));
});

router.put("/v1/tenancy/locations/:locationId/service-settings", requirePermission("tenancy.write"), async (req, res): Promise<void> => {
  const params = UpdateStationServiceSettingsParams.safeParse(req.params), body = UpdateStationServiceSettingsBody.safeParse(req.body);
  if (!params.success || !body.success) { res.status(400).json({ error: "Thông tin khoang hoặc kênh bán không hợp lệ." }); return; }
  const context = res.locals.accessContext as AccessContext, { catalogItemId } = body.data;
  const [location] = await visibleLocations(context, params.data.locationId);
  if (!location || !await canManageLocation(context, location)) { res.status(404).json({ error: "Không tìm thấy trạm.", code: "RESOURCE_NOT_FOUND" }); return; }
  const bayIds = [...new Set(body.data.bayIds)], salesChannels = [...new Set(body.data.salesChannels)];
  const before = (await stationServices(db, location.id))?.services.find((row) => row.catalogItemId === catalogItemId);
  if (!before) { res.status(404).json({ error: "Trạm chưa có dịch vụ này.", code: "RESOURCE_NOT_FOUND" }); return; }
  const problem = await db.transaction(async (tx) => {
    const bays = bayIds.length ? await tx.select({ id: locationBaysTable.id }).from(locationBaysTable).where(and(eq(locationBaysTable.locationId, location.id), inArray(locationBaysTable.id, bayIds))).for("share") : [];
    if (bays.length !== bayIds.length) return "Có khoang không thuộc trạm này.";
    await tx.delete(stationServiceBaysTable).where(and(eq(stationServiceBaysTable.locationId, location.id), eq(stationServiceBaysTable.catalogItemId, catalogItemId)));
    if (bayIds.length) await tx.insert(stationServiceBaysTable).values(bayIds.map((bayId) => ({ locationId: location.id, catalogItemId, bayId, createdBy: context.user.id })));
    // updated_at is part of the signed launch approval; where a service is sold is not, so it keeps its value.
    await tx.update(locationServiceAssignmentsTable).set({ salesChannels, updatedAt: sql`${locationServiceAssignmentsTable.updatedAt}` })
      .where(and(eq(locationServiceAssignmentsTable.locationId, location.id), eq(locationServiceAssignmentsTable.catalogItemId, catalogItemId)));
    return null;
  });
  if (problem) { res.status(400).json({ error: problem }); return; }
  await recordTenancyAudit(context, "update", "station_service", location.id, { locationId: location.id, service: before.code, bayIds, salesChannels }, { bayIds: before.reservedBayIds, salesChannels: before.salesChannels });
  if (location.legacyBranchId) await syncSiteOperationServices(location.legacyBranchId).catch((error) => req.log?.warn({ err: error }, "Không đồng bộ được danh mục dịch vụ của trạm"));
  res.json(UpdateStationServiceSettingsResponse.parse(await availability(context, location.id)));
});

// --- Price policies ---------------------------------------------------------

async function policyRows(context: AccessContext, where?: ReturnType<typeof and>) {
  const rows = await db.select({ policy: servicePricePoliciesTable, itemCode: serviceCatalogItemsTable.code, itemName: serviceCatalogItemsTable.name, vehicleTypeName: vehicleTypesTable.typeName,
    partnerName: partners.partnerName, createdByName: appUsersTable.displayName }).from(servicePricePoliciesTable)
    .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, servicePricePoliciesTable.catalogItemId))
    .leftJoin(vehicleTypesTable, eq(vehicleTypesTable.typeCode, servicePricePoliciesTable.vehicleTypeCode))
    .leftJoin(partners, eq(partners.id, servicePricePoliciesTable.partnerId))
    .leftJoin(appUsersTable, eq(appUsersTable.id, servicePricePoliciesTable.createdBy))
    .where(where).orderBy(desc(servicePricePoliciesTable.createdAt)).limit(500);
  const managed = new Map<string | null, boolean>([[null, context.isPlatformAdmin]]);
  for (const { policy } of rows) if (!managed.has(policy.partnerId)) managed.set(policy.partnerId, await canManagePartnerProfile(context, policy.partnerId!));
  return rows.map(({ policy, ...names }) => ({ ...policy, ...names, minPrice: Number(policy.minPrice), maxPrice: policy.maxPrice === null ? null : Number(policy.maxPrice), canEdit: policy.status === "active" && managed.get(policy.partnerId) === true }));
}

router.get("/v1/tenancy/price-policies", requirePermission("tenancy.read"), async (_req, res): Promise<void> => {
  const context = res.locals.accessContext as AccessContext, ids = await scopedPartnerIds(context);
  res.json(ListPricePoliciesResponse.parse(await policyRows(context, ids ? and(or(isNull(servicePricePoliciesTable.partnerId), ids.length ? inArray(servicePricePoliciesTable.partnerId, ids) : undefined)) : undefined)));
});

router.post("/v1/tenancy/price-policies", requirePermission("tenancy.write"), async (req, res): Promise<void> => {
  const body = SavePricePolicyBody.safeParse(req.body);
  if (!body.success || (body.data.maxPrice !== null && body.data.maxPrice < body.data.minPrice)) { res.status(400).json({ error: "Khung giá không hợp lệ: giá cao nhất phải từ giá thấp nhất trở lên." }); return; }
  const context = res.locals.accessContext as AccessContext, input = body.data, partnerId = input.partnerId ?? null, vehicleTypeCode = input.vehicleTypeCode ?? null;
  if (partnerId ? !await canManagePartnerProfile(context, partnerId) : !context.isPlatformAdmin) { res.status(403).json({ error: "Không có quyền đặt khung giá trong phạm vi này.", code: "SCOPE_DENIED" }); return; }
  const [[item], [vehicle]] = await Promise.all([
    db.select().from(serviceCatalogItemsTable).where(and(eq(serviceCatalogItemsTable.id, input.catalogItemId), eq(serviceCatalogItemsTable.itemType, "service"))),
    vehicleTypeCode ? db.select({ code: vehicleTypesTable.typeCode }).from(vehicleTypesTable).where(eq(vehicleTypesTable.typeCode, vehicleTypeCode)) : Promise.resolve([{ code: "" }]),
  ]);
  if (!item || !vehicle) { res.status(400).json({ error: "Không tìm thấy dịch vụ hoặc loại xe." }); return; }
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`price-policy:${item.id}`}))`);
    const active = await tx.select().from(servicePricePoliciesTable).where(and(eq(servicePricePoliciesTable.catalogItemId, item.id), eq(servicePricePoliciesTable.status, "active")));
    if (partnerId) {
      // A partner range for every vehicle type must fit each platform range it covers.
      const above = active.filter((row) => row.partnerId === null && (!vehicleTypeCode || row.vehicleTypeCode === vehicleTypeCode));
      const limits = vehicleTypeCode && !above.length ? active.filter((row) => row.partnerId === null && !row.vehicleTypeCode) : above;
      const broken = limits.find((row) => input.minPrice < Number(row.minPrice) || (row.maxPrice !== null && (input.maxPrice === null || input.maxPrice > Number(row.maxPrice))));
      if (broken) return { problem: `Khung giá của đối tác phải nằm trong khung của nền tảng: ${rangeText(broken)}.` };
    }
    const previous = active.find((row) => row.partnerId === partnerId && row.vehicleTypeCode === vehicleTypeCode);
    if (previous) await tx.update(servicePricePoliciesTable).set({ status: "retired", retiredAt: new Date(), retiredBy: context.user.id }).where(eq(servicePricePoliciesTable.id, previous.id));
    const [row] = await tx.insert(servicePricePoliciesTable).values({ catalogItemId: item.id, vehicleTypeCode, partnerId, minPrice: String(input.minPrice), maxPrice: input.maxPrice === null ? null : String(input.maxPrice), reason: input.reason.trim(), createdBy: context.user.id }).returning();
    return { row: row!, previous };
  });
  if ("problem" in result) { res.status(409).json({ error: result.problem, code: "PRICE_OUT_OF_RANGE" }); return; }
  await recordTenancyAudit(context, result.previous ? "update" : "create", "service_price_policy", result.row.id, { service: item.code, vehicleTypeCode, partnerId, minPrice: input.minPrice, maxPrice: input.maxPrice, reason: input.reason },
    result.previous ? { minPrice: Number(result.previous.minPrice), maxPrice: result.previous.maxPrice === null ? null : Number(result.previous.maxPrice) } : undefined);
  const [view] = await policyRows(context, eq(servicePricePoliciesTable.id, result.row.id));
  res.status(201).json(RetirePricePolicyResponse.parse(view));
});

router.post("/v1/tenancy/price-policies/:id/retire", requirePermission("tenancy.write"), async (req, res): Promise<void> => {
  const params = RetirePricePolicyParams.safeParse(req.params), body = RetirePricePolicyBody.safeParse(req.body);
  if (!params.success || !body.success) { res.status(400).json({ error: "Nhập lý do bỏ khung giá." }); return; }
  const context = res.locals.accessContext as AccessContext;
  const [row] = await db.select().from(servicePricePoliciesTable).where(and(eq(servicePricePoliciesTable.id, params.data.id), eq(servicePricePoliciesTable.status, "active")));
  if (!row || !(row.partnerId ? await canManagePartnerProfile(context, row.partnerId) : context.isPlatformAdmin)) { res.status(404).json({ error: "Không tìm thấy khung giá đang dùng.", code: "RESOURCE_NOT_FOUND" }); return; }
  await db.update(servicePricePoliciesTable).set({ status: "retired", retiredAt: new Date(), retiredBy: context.user.id }).where(and(eq(servicePricePoliciesTable.id, row.id), eq(servicePricePoliciesTable.status, "active")));
  await recordTenancyAudit(context, "retire", "service_price_policy", row.id, { reason: body.data.reason.trim() }, { minPrice: Number(row.minPrice), maxPrice: row.maxPrice === null ? null : Number(row.maxPrice) });
  const [view] = await policyRows(context, eq(servicePricePoliciesTable.id, row.id));
  res.json(RetirePricePolicyResponse.parse(view));
});

export default router;
