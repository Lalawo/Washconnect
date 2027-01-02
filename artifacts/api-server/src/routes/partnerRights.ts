import { Router, type IRouter } from "express";
import { and, asc, eq, gte, inArray, isNull, or } from "drizzle-orm";
import {
  businessModelsTable,
  db,
  locationServiceAssignmentsTable,
  locationsTable,
  partnersTable,
  partnerServiceAuthorizationsTable,
  serviceCatalogItemsTable,
} from "@workspace/db";
import {
  GrantPartnerServicesBody,
  ListBusinessModelsResponse,
  ListBusinessModelsResponseItem,
  ListPartnerServiceAuthorizationsQueryParams,
  ListPartnerServiceAuthorizationsResponse,
  ListPartnerServiceAuthorizationsResponseItem,
  ReviewPartnerRightsQueryParams,
  ReviewPartnerRightsResponse,
  UpdateBusinessModelBody,
  UpdatePartnerServiceAuthorizationBody,
  UpdatePartnerServiceAuthorizationParams,
} from "@workspace/api-zod";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { partnerRightsReview, unauthorizedServices } from "../lib/partnerRights";
import { recordTenancyAudit, scopedPartnerIds } from "./tenancy";

const router: IRouter = Router();
const read = requirePermission("tenancy.read");
const manage = requirePermission("tenancy.write", { platformOnly: true });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
const isDate = (value: string) => new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const validDate = (value: string) => { try { return isDate(value); } catch { return false; } };

/** The partners a request covers: null is every partner, an empty list is none. */
async function requestedPartners(context: AccessContext, partnerId?: string) {
  const visible = await scopedPartnerIds(context);
  if (!partnerId) return visible;
  return visible === null || visible.includes(partnerId) ? [partnerId] : [];
}

const authorizations = (reader: typeof db) => reader.select({
  id: partnerServiceAuthorizationsTable.id,
  partnerId: partnerServiceAuthorizationsTable.partnerId,
  catalogItemId: partnerServiceAuthorizationsTable.catalogItemId,
  serviceCode: serviceCatalogItemsTable.code,
  serviceName: serviceCatalogItemsTable.name,
  locationId: partnerServiceAuthorizationsTable.locationId,
  locationName: locationsTable.locationName,
  status: partnerServiceAuthorizationsTable.status,
  effectiveFrom: partnerServiceAuthorizationsTable.effectiveFrom,
  effectiveTo: partnerServiceAuthorizationsTable.effectiveTo,
  note: partnerServiceAuthorizationsTable.note,
  revokedReason: partnerServiceAuthorizationsTable.revokedReason,
}).from(partnerServiceAuthorizationsTable)
  .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, partnerServiceAuthorizationsTable.catalogItemId))
  .leftJoin(locationsTable, eq(locationsTable.id, partnerServiceAuthorizationsTable.locationId));

router.get("/v1/tenancy/business-models", read, async (_req, res, next): Promise<void> => {
  try {
    res.json(ListBusinessModelsResponse.parse(await db.select().from(businessModelsTable).orderBy(asc(businessModelsTable.sortOrder))));
  } catch (error) { next(error); }
});

router.patch("/v1/tenancy/business-models/:code", manage, async (req, res, next): Promise<void> => {
  try {
    const body = UpdateBusinessModelBody.safeParse(req.body);
    if (!body.success || !Object.keys(body.data).length) { res.status(400).json({ error: "Không có thay đổi hợp lệ." }); return; }
    const [before] = await db.select().from(businessModelsTable).where(eq(businessModelsTable.code, String(req.params.code))).limit(1);
    if (!before) { res.status(404).json({ error: "Không tìm thấy mô hình kinh doanh." }); return; }
    const [updated] = await db.update(businessModelsTable).set({ ...body.data, updatedAt: new Date() })
      .where(eq(businessModelsTable.code, before.code)).returning();
    const audit = (row: typeof before) => ({ name: row.name, description: row.description, requiresContract: row.requiresContract, status: row.status });
    await recordTenancyAudit(res.locals.accessContext as AccessContext, "update", "business_model", before.code, audit(updated!), audit(before));
    res.json(ListBusinessModelsResponseItem.parse(updated));
  } catch (error) { next(error); }
});

router.get("/v1/tenancy/partner-service-authorizations", read, async (req, res, next): Promise<void> => {
  try {
    const query = ListPartnerServiceAuthorizationsQueryParams.safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Đối tác không hợp lệ." }); return; }
    const partnerIds = await requestedPartners(res.locals.accessContext as AccessContext, query.data.partnerId);
    if (partnerIds && !partnerIds.length) { res.json([]); return; }
    res.json(ListPartnerServiceAuthorizationsResponse.parse(await authorizations(db)
      .where(partnerIds ? inArray(partnerServiceAuthorizationsTable.partnerId, partnerIds) : undefined)
      .orderBy(asc(partnerServiceAuthorizationsTable.status), asc(serviceCatalogItemsTable.name))));
  } catch (error) { next(error); }
});

router.post("/v1/tenancy/partner-service-authorizations", manage, async (req, res, next): Promise<void> => {
  try {
    const body = GrantPartnerServicesBody.safeParse(req.body);
    if (!body.success) { res.status(400).json({ error: "Chọn đối tác và ít nhất một dịch vụ." }); return; }
    const { partnerId, locationId = null, effectiveFrom = today(), effectiveTo = null, note = "" } = body.data;
    if (!validDate(effectiveFrom) || (effectiveTo && (!validDate(effectiveTo) || effectiveTo < effectiveFrom))) {
      res.status(400).json({ error: "Ngày kết thúc phải từ ngày bắt đầu trở đi." }); return;
    }
    const serviceIds = [...new Set(body.data.catalogItemIds)];
    const [[partner], services, [station]] = await Promise.all([
      db.select({ id: partnersTable.id, status: partnersTable.status }).from(partnersTable).where(eq(partnersTable.id, partnerId)).limit(1),
      db.select({ id: serviceCatalogItemsTable.id }).from(serviceCatalogItemsTable).where(and(
        inArray(serviceCatalogItemsTable.id, serviceIds), eq(serviceCatalogItemsTable.itemType, "service"), eq(serviceCatalogItemsTable.status, "active"))),
      locationId ? db.select({ id: locationsTable.id }).from(locationsTable)
        .where(and(eq(locationsTable.id, locationId), eq(locationsTable.partnerId, partnerId))).limit(1) : Promise.resolve([]),
    ]);
    if (!partner) { res.status(404).json({ error: "Không tìm thấy đối tác." }); return; }
    if (partner.status !== "active") { res.status(409).json({ error: "Đối tác đang tạm ngưng, chưa thể cấp quyền." }); return; }
    if (services.length !== serviceIds.length) { res.status(400).json({ error: "Có dịch vụ không tồn tại hoặc đã ngừng dùng." }); return; }
    if (locationId && !station) { res.status(400).json({ error: "Trạm không thuộc đối tác này." }); return; }
    const context = res.locals.accessContext as AccessContext;
    const granted = await db.insert(partnerServiceAuthorizationsTable).values(serviceIds.map((catalogItemId) => ({
      partnerId, catalogItemId, locationId, effectiveFrom, effectiveTo, note: note.trim(), grantedBy: context.user.id,
    }))).onConflictDoNothing().returning({ id: partnerServiceAuthorizationsTable.id, catalogItemId: partnerServiceAuthorizationsTable.catalogItemId });
    if (granted.length) {
      await recordTenancyAudit(context, "grant", "partner_service_authorization", partnerId,
        { partnerId, locationId, effectiveFrom, effectiveTo, catalogItemIds: granted.map((row) => row.catalogItemId) });
    }
    res.status(201).json({ granted: granted.length, skipped: serviceIds.length - granted.length });
  } catch (error) { next(error); }
});

class RightInUseError extends Error {}

router.patch("/v1/tenancy/partner-service-authorizations/:id", manage, async (req, res, next): Promise<void> => {
  try {
    const params = UpdatePartnerServiceAuthorizationParams.safeParse(req.params);
    const body = UpdatePartnerServiceAuthorizationBody.safeParse(req.body);
    if (!params.success || !body.success || !Object.keys(body.data).length) { res.status(400).json({ error: "Không có thay đổi hợp lệ." }); return; }
    const [before] = await db.select().from(partnerServiceAuthorizationsTable).where(eq(partnerServiceAuthorizationsTable.id, params.data.id)).limit(1);
    if (!before) { res.status(404).json({ error: "Không tìm thấy quyền dịch vụ." }); return; }
    if (before.status === "revoked") { res.status(409).json({ error: "Quyền này đã thu hồi. Hãy cấp quyền mới." }); return; }
    const { effectiveTo, status, revokedReason = "" } = body.data;
    if (effectiveTo && (!validDate(effectiveTo) || effectiveTo < before.effectiveFrom)) { res.status(400).json({ error: "Ngày kết thúc phải từ ngày bắt đầu trở đi." }); return; }
    if (status === "revoked" && revokedReason.trim().length < 3) { res.status(400).json({ error: "Nhập lý do thu hồi, ít nhất 3 ký tự." }); return; }
    // Ending a right must never leave a station selling without one, so the station stops the service first.
    await db.transaction(async (tx) => {
      await tx.update(partnerServiceAuthorizationsTable).set({
        ...(effectiveTo === undefined ? {} : { effectiveTo }),
        ...(status ? { status, revokedReason: revokedReason.trim() } : {}),
        updatedAt: new Date(),
      }).where(eq(partnerServiceAuthorizationsTable.id, before.id));
      if (!status && !(effectiveTo && effectiveTo < today())) return;
      const selling = await tx.selectDistinct({ id: locationsTable.id, partnerId: locationsTable.partnerId, name: locationsTable.locationName })
        .from(locationServiceAssignmentsTable)
        .innerJoin(locationsTable, eq(locationsTable.id, locationServiceAssignmentsTable.locationId))
        .where(and(eq(locationsTable.partnerId, before.partnerId), before.locationId ? eq(locationsTable.id, before.locationId) : undefined,
          eq(locationServiceAssignmentsTable.catalogItemId, before.catalogItemId),
          eq(locationServiceAssignmentsTable.enabled, true), eq(locationServiceAssignmentsTable.status, "active"),
          or(isNull(locationServiceAssignmentsTable.effectiveTo), gte(locationServiceAssignmentsTable.effectiveTo, today()))));
      const left: string[] = [];
      for (const station of selling) {
        if ((await unauthorizedServices(tx, station, [before.catalogItemId])).length) left.push(station.name);
      }
      if (left.length) throw new RightInUseError(`Các trạm đang bán dịch vụ này: ${left.slice(0, 5).join(", ")}. Tắt dịch vụ tại trạm trước khi thu hồi quyền.`);
    });
    const [updated] = await authorizations(db).where(eq(partnerServiceAuthorizationsTable.id, before.id));
    await recordTenancyAudit(res.locals.accessContext as AccessContext, status ? "revoke" : "update", "partner_service_authorization", before.partnerId,
      { authorizationId: before.id, partnerId: before.partnerId, service: updated!.serviceCode, status: updated!.status, effectiveTo: updated!.effectiveTo, revokedReason: updated!.revokedReason },
      { status: before.status, effectiveTo: before.effectiveTo });
    res.json(ListPartnerServiceAuthorizationsResponseItem.parse(updated));
  } catch (error) {
    if (error instanceof RightInUseError) { res.status(409).json({ error: error.message, code: "PARTNER_RIGHT_IN_USE" }); return; }
    next(error);
  }
});

router.get("/v1/tenancy/partner-rights-review", read, async (req, res, next): Promise<void> => {
  try {
    const query = ReviewPartnerRightsQueryParams.safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Đối tác không hợp lệ." }); return; }
    res.json(ReviewPartnerRightsResponse.parse(await partnerRightsReview(
      await requestedPartners(res.locals.accessContext as AccessContext, query.data.partnerId))));
  } catch (error) { next(error); }
});

export default router;
