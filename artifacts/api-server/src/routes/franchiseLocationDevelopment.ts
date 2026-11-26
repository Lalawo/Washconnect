import { Router, type IRouter } from "express";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, lte, gte } from "drizzle-orm";
import {
  CreateFranchiseLocationProposalBody,
  ListFranchiseLocationProposalsQueryParams,
  ListFranchiseLocationProposalsResponse,
  TransitionFranchiseLocationProposalBody,
  TransitionFranchiseLocationProposalParams,
  UpdateFranchiseLocationProposalBody,
  UpdateFranchiseLocationProposalParams,
} from "@workspace/api-zod";
import {
  appUsersTable,
  brandsTable,
  db,
  districtsTable,
  franchiseContractsTable,
  franchiseLocationMilestonesTable,
  franchiseLocationProposalEventsTable,
  franchiseLocationProposalsTable,
  franchiseTerritoriesTable,
  locationsTable,
  locationWashModelsTable,
  partnersTable,
  provincesTable,
  platformWashModelsTable,
  partnerBrandsTable,
  regionsTable,
  countriesTable,
  wardsTable,
  washModelsTable,
  siteDevelopmentTaskEventsTable,
  siteDevelopmentTasksTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import {
  canTransitionFranchiseLocationProposal,
  isFutureOrToday,
  isValidCalendarDate,
  territoryIncludesProposedLocation,
  validMilestonePlan,
} from "../lib/franchiseLocationDevelopmentPolicy";
import { canManagePartnerProfile, scopedPartnerIds } from "./tenancy";
import { isGoogleMapsUrl } from "../lib/googleMapsUrlPolicy";
import { isCoordinatePairComplete, isValidContactEmail } from "../lib/siteMasterPolicy";
import { siteDevelopmentTaskEventSnapshot, standardLaunchChecklist } from "../lib/siteDevelopmentPolicy";

const router: IRouter = Router();
type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ProposalStatus = "submitted" | "needs_information" | "approved" | "rejected";
type MilestoneInput = {
  id?: string | null;
  name: string;
  plannedDate: string;
  status?: "planned" | "in_progress" | "completed";
  notes?: string;
};
type Geography = { provinceId: string; districtId: string | null; wardId: string | null };

class ProposalConflictError extends Error {}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function contextFrom(res: Parameters<Parameters<typeof router.get>[1]>[1]) {
  return res.locals.accessContext as AccessContext;
}

function hasUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: string }).code === "23505";
}

async function validateActiveGeography(geography: Geography) {
  const [province] = await db.select({ id: provincesTable.id })
    .from(provincesTable)
    .innerJoin(regionsTable, eq(provincesTable.regionId, regionsTable.id))
    .innerJoin(countriesTable, eq(provincesTable.countryId, countriesTable.id))
    .where(and(
      eq(provincesTable.id, geography.provinceId),
      eq(provincesTable.status, "active"),
      eq(regionsTable.status, "active"),
      eq(countriesTable.status, "active"),
    ))
    .limit(1);
  if (!province) return "Tỉnh/thành đã chọn không còn hoạt động.";
  if (geography.wardId && !geography.districtId) return "Cần chọn quận/huyện trước khi chọn phường/xã.";

  if (geography.districtId) {
    const [district] = await db.select({ id: districtsTable.id })
      .from(districtsTable)
      .where(and(
        eq(districtsTable.id, geography.districtId),
        eq(districtsTable.provinceId, geography.provinceId),
        eq(districtsTable.status, "active"),
      ))
      .limit(1);
    if (!district) return "Quận/huyện không thuộc tỉnh/thành đã chọn hoặc đã ngừng hoạt động.";
  }
  if (geography.wardId) {
    const [ward] = await db.select({ id: wardsTable.id })
      .from(wardsTable)
      .where(and(
        eq(wardsTable.id, geography.wardId),
        eq(wardsTable.districtId, geography.districtId!),
        eq(wardsTable.status, "active"),
      ))
      .limit(1);
    if (!ward) return "Phường/xã không thuộc quận/huyện đã chọn hoặc đã ngừng hoạt động.";
  }
  return null;
}

async function findActiveWashModel(washModelId: string) {
  const [model] = await db.select({
    id: washModelsTable.id,
    modelCode: washModelsTable.modelCode,
    modelName: washModelsTable.modelName,
    platformModelCode: washModelsTable.platformModelCode,
  })
    .from(washModelsTable)
    .innerJoin(platformWashModelsTable, eq(washModelsTable.platformModelCode, platformWashModelsTable.modelCode))
    .where(and(
      eq(washModelsTable.id, washModelId),
      eq(washModelsTable.status, "active"),
      eq(platformWashModelsTable.status, "active"),
    ))
    .limit(1);
  return model;
}

async function partnerHasActiveBrand(partnerId: string, brandId: string) {
  const [brand] = await db.select({ id: brandsTable.id })
    .from(partnerBrandsTable)
    .innerJoin(brandsTable, eq(partnerBrandsTable.brandId, brandsTable.id))
    .where(and(
      eq(partnerBrandsTable.partnerId, partnerId),
      eq(partnerBrandsTable.brandId, brandId),
      eq(partnerBrandsTable.status, "active"),
      eq(brandsTable.status, "active"),
    ))
    .limit(1);
  return Boolean(brand);
}

async function partnerHasCurrentDevelopmentRight(partnerId: string, geography: Geography) {
  const date = today();
  const territories = await db.select({
    scopeLevel: franchiseTerritoriesTable.scopeLevel,
    provinceId: franchiseTerritoriesTable.provinceId,
    districtId: franchiseTerritoriesTable.districtId,
    wardId: franchiseTerritoriesTable.wardId,
  })
    .from(franchiseTerritoriesTable)
    .innerJoin(franchiseContractsTable, eq(franchiseTerritoriesTable.contractId, franchiseContractsTable.id))
    .where(and(
      eq(franchiseTerritoriesTable.partnerId, partnerId),
      eq(franchiseTerritoriesTable.status, "active"),
      lte(franchiseTerritoriesTable.effectiveFrom, date),
      or(isNull(franchiseTerritoriesTable.effectiveTo), gte(franchiseTerritoriesTable.effectiveTo, date)),
      eq(franchiseContractsTable.status, "active"),
      lte(franchiseContractsTable.effectiveFrom, date),
      or(isNull(franchiseContractsTable.effectiveTo), gte(franchiseContractsTable.effectiveTo, date)),
    ));
  return territories.some((territory) => territoryIncludesProposedLocation({
    scopeLevel: territory.scopeLevel as "province" | "district" | "ward",
    provinceId: territory.provinceId,
    districtId: territory.districtId,
    wardId: territory.wardId,
  }, geography));
}

async function partnerCanWrite(context: AccessContext, partnerId: string) {
  return !context.isPlatformAdmin && canManagePartnerProfile(context, partnerId);
}

function milestoneSnapshot(rows: Array<{
  id?: string | null;
  name: string;
  plannedDate: string;
  status?: string;
  notes?: string;
}>) {
  return rows.map((row) => ({
    id: row.id ?? null,
    name: row.name,
    plannedDate: row.plannedDate,
    status: row.status ?? "planned",
    notes: row.notes ?? "",
  })).sort((left, right) => (left.id ?? "").localeCompare(right.id ?? ""));
}

async function recordProposalEvent(
  tx: DbTx,
  context: AccessContext,
  proposalId: string,
  action: string,
  beforeData: Record<string, unknown> | null,
  afterData: Record<string, unknown> | null,
) {
  await tx.insert(franchiseLocationProposalEventsTable).values({
    proposalId,
    actorId: context.user.id,
    action,
    beforeData,
    afterData,
  });
}

async function loadProposal(proposalId: string) {
  const [row] = await db.select({
    proposal: franchiseLocationProposalsTable,
    partnerName: partnersTable.partnerName,
    brandName: brandsTable.brandName,
    provinceName: provincesTable.provinceName,
    districtName: districtsTable.districtName,
    wardName: wardsTable.wardName,
    washModelCode: washModelsTable.modelCode,
    washModelName: washModelsTable.modelName,
    platformModelCode: washModelsTable.platformModelCode,
    reviewerName: appUsersTable.displayName,
    locationCode: locationsTable.locationCode,
    locationStatus: locationsTable.status,
  })
    .from(franchiseLocationProposalsTable)
    .innerJoin(partnersTable, eq(franchiseLocationProposalsTable.partnerId, partnersTable.id))
    .leftJoin(brandsTable, eq(franchiseLocationProposalsTable.brandId, brandsTable.id))
    .innerJoin(provincesTable, eq(franchiseLocationProposalsTable.provinceId, provincesTable.id))
    .leftJoin(districtsTable, eq(franchiseLocationProposalsTable.districtId, districtsTable.id))
    .leftJoin(wardsTable, eq(franchiseLocationProposalsTable.wardId, wardsTable.id))
    .leftJoin(washModelsTable, eq(franchiseLocationProposalsTable.washModelId, washModelsTable.id))
    .leftJoin(appUsersTable, eq(franchiseLocationProposalsTable.reviewedBy, appUsersTable.id))
    .leftJoin(locationsTable, eq(franchiseLocationProposalsTable.locationId, locationsTable.id))
    .where(eq(franchiseLocationProposalsTable.id, proposalId))
    .limit(1);
  if (!row) return undefined;

  const [milestones, history] = await Promise.all([
    db.select({
      milestone: franchiseLocationMilestonesTable,
      actorName: appUsersTable.displayName,
    })
      .from(franchiseLocationMilestonesTable)
      .leftJoin(appUsersTable, eq(franchiseLocationMilestonesTable.updatedBy, appUsersTable.id))
      .where(eq(franchiseLocationMilestonesTable.proposalId, proposalId))
      .orderBy(asc(franchiseLocationMilestonesTable.plannedDate), asc(franchiseLocationMilestonesTable.createdAt)),
    db.select({
      event: franchiseLocationProposalEventsTable,
      actorName: appUsersTable.displayName,
    })
      .from(franchiseLocationProposalEventsTable)
      .leftJoin(appUsersTable, eq(franchiseLocationProposalEventsTable.actorId, appUsersTable.id))
      .where(eq(franchiseLocationProposalEventsTable.proposalId, proposalId))
      .orderBy(desc(franchiseLocationProposalEventsTable.createdAt), desc(franchiseLocationProposalEventsTable.id)),
  ]);
  return {
    ...row.proposal,
    partnerName: row.partnerName,
    brandName: row.brandName,
    locationCode: row.locationCode,
    locationStatus: row.locationStatus,
    washModelCode: row.washModelCode,
    washModelName: row.washModelName,
    platformModelCode: row.platformModelCode,
    provinceName: row.provinceName,
    districtName: row.districtName,
    wardName: row.wardName,
    reviewerName: row.reviewerName?.trim() || null,
    milestones: milestones.map(({ milestone, actorName }) => ({
      id: milestone.id,
      name: milestone.name,
      plannedDate: milestone.plannedDate,
      status: milestone.status,
      notes: milestone.notes,
      updatedAt: milestone.updatedAt,
      actorName: actorName?.trim() || null,
    })),
    history: history.map(({ event, actorName }) => ({
      id: event.id,
      action: event.action,
      actorName: actorName?.trim() || null,
      beforeData: event.beforeData,
      afterData: event.afterData,
      createdAt: event.createdAt,
    })),
  };
}

function validateMilestones(milestones: MilestoneInput[], plannedOpeningDate: string) {
  return validMilestonePlan(milestones, plannedOpeningDate);
}

router.get(
  "/v1/franchise/location-proposals",
  requirePermission("franchise.read"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ListFranchiseLocationProposalsQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const context = contextFrom(res);
      const { status, partnerId, q, limit, offset } = parsed.data;
      const conditions = [];
      if (!context.isPlatformAdmin) {
        const partnerIds = await scopedPartnerIds(context);
        if (!partnerIds?.length) {
          res.json(ListFranchiseLocationProposalsResponse.parse({ items: [], total: 0, limit, offset }));
          return;
        }
        conditions.push(inArray(franchiseLocationProposalsTable.partnerId, partnerIds));
      }
      if (partnerId) conditions.push(eq(franchiseLocationProposalsTable.partnerId, partnerId));
      if (status) conditions.push(eq(franchiseLocationProposalsTable.status, status));
      if (q?.trim()) {
        const pattern = `%${q.trim()}%`;
        conditions.push(or(
          ilike(franchiseLocationProposalsTable.locationName, pattern),
          ilike(franchiseLocationProposalsTable.address, pattern),
          ilike(partnersTable.partnerName, pattern),
        )!);
      }
      const where = conditions.length ? and(...conditions) : undefined;
      const [totalRows, ids] = await Promise.all([
        db.select({ total: count() })
          .from(franchiseLocationProposalsTable)
          .leftJoin(partnersTable, eq(franchiseLocationProposalsTable.partnerId, partnersTable.id))
          .where(where),
        db.select({ id: franchiseLocationProposalsTable.id })
          .from(franchiseLocationProposalsTable)
          .leftJoin(partnersTable, eq(franchiseLocationProposalsTable.partnerId, partnersTable.id))
          .where(where)
          .orderBy(desc(franchiseLocationProposalsTable.createdAt), asc(franchiseLocationProposalsTable.locationName))
          .limit(limit)
          .offset(offset),
      ]);
      const items = await Promise.all(ids.map(({ id }) => loadProposal(id)));
      res.json(ListFranchiseLocationProposalsResponse.parse({
        items: items.filter(Boolean),
        total: totalRows[0]?.total ?? 0,
        limit,
        offset,
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/franchise/location-proposals",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateFranchiseLocationProposalBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const data = parsed.data;
      if (!isGoogleMapsUrl(data.googleMapsUrl)) {
        res.status(400).json({ error: "Nhập liên kết Google Maps HTTPS hợp lệ." });
        return;
      }
      if (!isCoordinatePairComplete(data.latitude, data.longitude)) {
        res.status(400).json({ error: "Cần nhập cả vĩ độ và kinh độ để định vị chính xác." });
        return;
      }
      if (!isValidContactEmail(data.contactEmail ?? "")) {
        res.status(400).json({ error: "Email liên hệ không hợp lệ." });
        return;
      }
      if (!(await findActiveWashModel(data.washModelId))) {
        res.status(400).json({ error: "Chọn Wash Model nền tảng đang hoạt động." });
        return;
      }
      const context = contextFrom(res);
      const partner = await db.select({ id: partnersTable.id })
        .from(partnersTable)
        .where(eq(partnersTable.id, data.partnerId))
        .limit(1)
        .then((rows) => rows[0]);
      if (!partner) {
        res.status(404).json({ error: "Không tìm thấy đối tác." });
        return;
      }
      if (data.brandId && !(await partnerHasActiveBrand(data.partnerId, data.brandId))) {
        res.status(400).json({ error: "Thương hiệu chưa được kích hoạt cho đối tác đã chọn." });
        return;
      }
      if (!(await canManagePartnerProfile(context, data.partnerId))) {
        res.status(403).json({ error: "Bạn không có quyền gửi đề xuất cho đối tác này." });
        return;
      }
      const geography: Geography = {
        provinceId: data.provinceId,
        districtId: data.districtId ?? null,
        wardId: data.wardId ?? null,
      };
      const geographyError = await validateActiveGeography(geography);
      if (geographyError) {
        res.status(400).json({ error: geographyError });
        return;
      }
      if (!isFutureOrToday(data.plannedOpeningDate, today()) ||
          !validateMilestones(data.milestones, data.plannedOpeningDate)) {
        res.status(400).json({ error: "Ngày khai trương phải từ hôm nay trở đi; các mốc cần có tên riêng, ngày hợp lệ và không sau ngày khai trương." });
        return;
      }
      if (!(await partnerHasCurrentDevelopmentRight(data.partnerId, geography))) {
        res.status(409).json({ error: "Đối tác chưa có quyền phát triển còn hiệu lực tại địa bàn đã chọn." });
        return;
      }

      const [created] = await db.transaction(async (tx) => {
        const [proposal] = await tx.insert(franchiseLocationProposalsTable).values({
          partnerId: data.partnerId,
          brandId: data.brandId ?? null,
          locationName: data.locationName.trim(),
          address: data.address.trim(),
          googleMapsUrl: data.googleMapsUrl.trim(),
          contactName: data.contactName?.trim() ?? "",
          contactPhone: data.contactPhone?.trim() ?? "",
          contactEmail: data.contactEmail?.trim() ?? "",
          developmentType: data.developmentType,
          legalEntityName: data.legalEntityName?.trim() ?? "",
          taxCode: data.taxCode?.trim() ?? "",
          businessRegistrationNumber: data.businessRegistrationNumber?.trim() ?? "",
          propertyOwnership: data.propertyOwnership,
          leaseExpiryDate: data.leaseExpiryDate ?? null,
          landAreaSqm: data.landAreaSqm ?? null,
          builtUpAreaSqm: data.builtUpAreaSqm ?? null,
          plannedBayCount: data.plannedBayCount,
          expectedDailyCapacity: data.expectedDailyCapacity,
          latitude: data.latitude ?? null,
          longitude: data.longitude ?? null,
          provinceId: geography.provinceId,
          districtId: geography.districtId,
          wardId: geography.wardId,
          washModelId: data.washModelId,
          plannedOpeningDate: data.plannedOpeningDate,
          proposalNotes: data.proposalNotes?.trim() ?? "",
          status: "submitted",
          createdBy: context.user.id,
        }).returning();
        await tx.insert(franchiseLocationMilestonesTable).values(data.milestones.map((milestone) => ({
          proposalId: proposal!.id,
          name: milestone.name.trim(),
          plannedDate: milestone.plannedDate,
          status: milestone.status ?? "planned",
          notes: milestone.notes?.trim() ?? "",
          updatedBy: context.user.id,
        })));
        await recordProposalEvent(tx, context, proposal!.id, "submitted", null, {
          status: "submitted",
          partnerId: data.partnerId,
          brandId: proposal!.brandId,
          locationName: proposal!.locationName,
          googleMapsUrl: proposal!.googleMapsUrl,
          washModelId: proposal!.washModelId,
          developmentType: proposal!.developmentType,
          legalEntityName: proposal!.legalEntityName,
          taxCode: proposal!.taxCode,
          businessRegistrationNumber: proposal!.businessRegistrationNumber,
          propertyOwnership: proposal!.propertyOwnership,
          leaseExpiryDate: proposal!.leaseExpiryDate,
          landAreaSqm: proposal!.landAreaSqm,
          builtUpAreaSqm: proposal!.builtUpAreaSqm,
          plannedBayCount: proposal!.plannedBayCount,
          expectedDailyCapacity: proposal!.expectedDailyCapacity,
          latitude: proposal!.latitude,
          longitude: proposal!.longitude,
          provinceId: geography.provinceId,
          districtId: geography.districtId,
          wardId: geography.wardId,
          plannedOpeningDate: data.plannedOpeningDate,
          milestones: milestoneSnapshot(data.milestones),
        });
        return [proposal];
      });
      const response = await loadProposal(created!.id);
      res.status(201).json(ListFranchiseLocationProposalsResponse.shape.items.element.parse(response));
    } catch (error) {
      if (hasUniqueViolation(error)) {
        res.status(409).json({ error: "Không thể tạo đề xuất do mã địa điểm bị trùng." });
        return;
      }
      next(error);
    }
  },
);

router.patch(
  "/v1/franchise/location-proposals/:id",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateFranchiseLocationProposalParams.safeParse(req.params);
      const parsed = UpdateFranchiseLocationProposalBody.safeParse(req.body);
      if (!params.success || !parsed.success || !Object.keys(parsed.data ?? {}).length) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "Không có nội dung cần cập nhật." });
        return;
      }
      const [before] = await db.select().from(franchiseLocationProposalsTable)
        .where(eq(franchiseLocationProposalsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Không tìm thấy đề xuất." });
        return;
      }
      const context = contextFrom(res);
      if (!(await partnerCanWrite(context, before.partnerId))) {
        res.status(403).json({ error: "Chỉ đối tác được phân công mới có thể cập nhật đề xuất." });
        return;
      }
      if (before.status === "approved" || before.status === "rejected") {
        res.status(409).json({ error: "Đề xuất đã có quyết định cuối cùng và không thể chỉnh sửa." });
        return;
      }
      const data = parsed.data;
      if (data.googleMapsUrl !== undefined && !isGoogleMapsUrl(data.googleMapsUrl)) {
        res.status(400).json({ error: "Nhập liên kết Google Maps HTTPS hợp lệ." });
        return;
      }
      if (data.contactEmail !== undefined && !isValidContactEmail(data.contactEmail)) {
        res.status(400).json({ error: "Email liên hệ không hợp lệ." });
        return;
      }
      if (data.washModelId && !(await findActiveWashModel(data.washModelId))) {
        res.status(400).json({ error: "Chọn Wash Model nền tảng đang hoạt động." });
        return;
      }
      if (data.brandId && !(await partnerHasActiveBrand(before.partnerId, data.brandId))) {
        res.status(400).json({ error: "Thương hiệu chưa được kích hoạt cho đối tác này." });
        return;
      }
      if (!isCoordinatePairComplete(
        data.latitude === undefined ? before.latitude : data.latitude,
        data.longitude === undefined ? before.longitude : data.longitude,
      )) {
        res.status(400).json({ error: "Cần nhập cả vĩ độ và kinh độ để định vị chính xác." });
        return;
      }
      const geography: Geography = {
        provinceId: data.provinceId ?? before.provinceId,
        districtId: data.districtId === undefined ? before.districtId : data.districtId,
        wardId: data.wardId === undefined ? before.wardId : data.wardId,
      };
      const geographyError = await validateActiveGeography(geography);
      if (geographyError) {
        res.status(400).json({ error: geographyError });
        return;
      }
      if (!(await partnerHasCurrentDevelopmentRight(before.partnerId, geography))) {
        res.status(409).json({ error: "Địa bàn mới không nằm trong quyền phát triển còn hiệu lực của đối tác." });
        return;
      }
      const plannedOpeningDate = data.plannedOpeningDate ?? before.plannedOpeningDate;
      const washModelId = data.washModelId ?? before.washModelId;
      if (!isValidCalendarDate(plannedOpeningDate) ||
          (data.milestones && !validateMilestones(data.milestones, plannedOpeningDate))) {
        res.status(400).json({ error: "Ngày khai trương phải hợp lệ; các mốc cần có tên riêng, ngày hợp lệ và không sau ngày khai trương." });
        return;
      }
      const oldMilestones = data.milestones ? await db.select().from(franchiseLocationMilestonesTable)
        .where(eq(franchiseLocationMilestonesTable.proposalId, before.id)) : [];
      if (data.milestones) {
        const incomingIds = data.milestones.flatMap((item) => item.id ? [item.id] : []);
        if (new Set(incomingIds).size !== incomingIds.length || incomingIds.some((id) =>
          !oldMilestones.some((milestone) => milestone.id === id)
        )) {
          res.status(400).json({ error: "Một hoặc nhiều mốc không thuộc đề xuất này." });
          return;
        }
      }
      const saved = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(franchiseLocationProposalsTable)
          .where(eq(franchiseLocationProposalsTable.id, before.id))
          .for("update");
        if (!current || current.status === "approved" || current.status === "rejected" ||
            current.locationName !== before.locationName ||
            current.brandId !== before.brandId ||
            current.address !== before.address ||
            current.provinceId !== before.provinceId ||
            current.districtId !== before.districtId ||
            current.wardId !== before.wardId ||
            current.googleMapsUrl !== before.googleMapsUrl ||
            current.contactName !== before.contactName ||
            current.contactPhone !== before.contactPhone ||
            current.contactEmail !== before.contactEmail ||
            current.developmentType !== before.developmentType ||
            current.legalEntityName !== before.legalEntityName ||
            current.taxCode !== before.taxCode ||
            current.businessRegistrationNumber !== before.businessRegistrationNumber ||
            current.propertyOwnership !== before.propertyOwnership ||
            current.leaseExpiryDate !== before.leaseExpiryDate ||
            current.landAreaSqm !== before.landAreaSqm ||
            current.builtUpAreaSqm !== before.builtUpAreaSqm ||
            current.plannedBayCount !== before.plannedBayCount ||
            current.expectedDailyCapacity !== before.expectedDailyCapacity ||
            current.latitude !== before.latitude ||
            current.longitude !== before.longitude ||
            current.washModelId !== before.washModelId ||
            current.plannedOpeningDate !== before.plannedOpeningDate ||
            current.proposalNotes !== before.proposalNotes) {
          throw new ProposalConflictError("The proposal changed while it was being edited.");
        }
        const currentMilestones = data.milestones
          ? await tx.select().from(franchiseLocationMilestonesTable)
            .where(eq(franchiseLocationMilestonesTable.proposalId, before.id))
          : [];
        if (data.milestones && JSON.stringify(milestoneSnapshot(currentMilestones)) !==
            JSON.stringify(milestoneSnapshot(oldMilestones))) {
          throw new ProposalConflictError("The development plan changed while it was being edited.");
        }
        const [proposal] = await tx.update(franchiseLocationProposalsTable).set({
          locationName: data.locationName?.trim() ?? current.locationName,
          brandId: data.brandId === undefined ? current.brandId : data.brandId,
          address: data.address?.trim() ?? current.address,
          googleMapsUrl: data.googleMapsUrl?.trim() ?? current.googleMapsUrl,
          contactName: data.contactName?.trim() ?? current.contactName,
          contactPhone: data.contactPhone?.trim() ?? current.contactPhone,
          contactEmail: data.contactEmail?.trim() ?? current.contactEmail,
          developmentType: data.developmentType ?? current.developmentType,
          legalEntityName: data.legalEntityName?.trim() ?? current.legalEntityName,
          taxCode: data.taxCode?.trim() ?? current.taxCode,
          businessRegistrationNumber: data.businessRegistrationNumber?.trim() ?? current.businessRegistrationNumber,
          propertyOwnership: data.propertyOwnership ?? current.propertyOwnership,
          leaseExpiryDate: data.leaseExpiryDate === undefined ? current.leaseExpiryDate : data.leaseExpiryDate,
          landAreaSqm: data.landAreaSqm === undefined ? current.landAreaSqm : data.landAreaSqm,
          builtUpAreaSqm: data.builtUpAreaSqm === undefined ? current.builtUpAreaSqm : data.builtUpAreaSqm,
          plannedBayCount: data.plannedBayCount ?? current.plannedBayCount,
          expectedDailyCapacity: data.expectedDailyCapacity ?? current.expectedDailyCapacity,
          latitude: data.latitude === undefined ? current.latitude : data.latitude,
          longitude: data.longitude === undefined ? current.longitude : data.longitude,
          provinceId: geography.provinceId,
          districtId: geography.districtId,
          wardId: geography.wardId,
          washModelId,
          plannedOpeningDate,
          proposalNotes: data.proposalNotes?.trim() ?? current.proposalNotes,
          updatedAt: new Date(),
        }).where(eq(franchiseLocationProposalsTable.id, before.id)).returning();

        if (data.milestones) {
          const keepIds = data.milestones.flatMap((item) => item.id ? [item.id] : []);
          const removeIds = currentMilestones.filter((item) => !keepIds.includes(item.id)).map((item) => item.id);
          if (removeIds.length) {
            await tx.delete(franchiseLocationMilestonesTable)
              .where(and(
                eq(franchiseLocationMilestonesTable.proposalId, before.id),
                inArray(franchiseLocationMilestonesTable.id, removeIds),
              ));
          }
          for (const milestone of data.milestones) {
            const values = {
              name: milestone.name.trim(),
              plannedDate: milestone.plannedDate,
              status: milestone.status ?? "planned",
              notes: milestone.notes?.trim() ?? "",
              updatedBy: context.user.id,
              updatedAt: new Date(),
            };
            if (milestone.id) {
              await tx.update(franchiseLocationMilestonesTable).set(values)
                .where(and(
                  eq(franchiseLocationMilestonesTable.id, milestone.id),
                  eq(franchiseLocationMilestonesTable.proposalId, before.id),
                ));
            } else {
              await tx.insert(franchiseLocationMilestonesTable).values({
                proposalId: before.id,
                ...values,
              });
            }
          }
        }
        await recordProposalEvent(tx, context, before.id, "updated", {
          locationName: current.locationName,
          brandId: current.brandId,
          address: current.address,
          googleMapsUrl: current.googleMapsUrl,
          contactName: current.contactName,
          contactPhone: current.contactPhone,
          contactEmail: current.contactEmail,
          developmentType: current.developmentType,
          legalEntityName: current.legalEntityName,
          taxCode: current.taxCode,
          businessRegistrationNumber: current.businessRegistrationNumber,
          propertyOwnership: current.propertyOwnership,
          leaseExpiryDate: current.leaseExpiryDate,
          landAreaSqm: current.landAreaSqm,
          builtUpAreaSqm: current.builtUpAreaSqm,
          plannedBayCount: current.plannedBayCount,
          expectedDailyCapacity: current.expectedDailyCapacity,
          latitude: current.latitude,
          longitude: current.longitude,
          washModelId: current.washModelId,
          provinceId: current.provinceId,
          districtId: current.districtId,
          wardId: current.wardId,
          plannedOpeningDate: current.plannedOpeningDate,
          proposalNotes: current.proposalNotes,
          ...(data.milestones ? { milestones: milestoneSnapshot(currentMilestones) } : {}),
        }, {
          locationName: proposal!.locationName,
          brandId: proposal!.brandId,
          address: proposal!.address,
          googleMapsUrl: proposal!.googleMapsUrl,
          contactName: proposal!.contactName,
          contactPhone: proposal!.contactPhone,
          contactEmail: proposal!.contactEmail,
          developmentType: proposal!.developmentType,
          legalEntityName: proposal!.legalEntityName,
          taxCode: proposal!.taxCode,
          businessRegistrationNumber: proposal!.businessRegistrationNumber,
          propertyOwnership: proposal!.propertyOwnership,
          leaseExpiryDate: proposal!.leaseExpiryDate,
          landAreaSqm: proposal!.landAreaSqm,
          builtUpAreaSqm: proposal!.builtUpAreaSqm,
          plannedBayCount: proposal!.plannedBayCount,
          expectedDailyCapacity: proposal!.expectedDailyCapacity,
          latitude: proposal!.latitude,
          longitude: proposal!.longitude,
          washModelId: proposal!.washModelId,
          provinceId: proposal!.provinceId,
          districtId: proposal!.districtId,
          wardId: proposal!.wardId,
          plannedOpeningDate: proposal!.plannedOpeningDate,
          proposalNotes: proposal!.proposalNotes,
          ...(data.milestones ? { milestones: milestoneSnapshot(data.milestones) } : {}),
        });
        return proposal!;
      });
      res.json(ListFranchiseLocationProposalsResponse.shape.items.element.parse(await loadProposal(saved.id)));
    } catch (error) {
      if (error instanceof ProposalConflictError) {
        res.status(409).json({ error: "Đề xuất vừa được thay đổi hoặc đã có quyết định cuối. Hãy tải lại dữ liệu." });
        return;
      }
      next(error);
    }
  },
);

router.post(
  "/v1/franchise/location-proposals/:id/transition",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = TransitionFranchiseLocationProposalParams.safeParse(req.params);
      const parsed = TransitionFranchiseLocationProposalBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "Invalid request." });
        return;
      }
      const [before] = await db.select().from(franchiseLocationProposalsTable)
        .where(eq(franchiseLocationProposalsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Không tìm thấy đề xuất." });
        return;
      }
      const context = contextFrom(res);
      const nextStatus = parsed.data.status as ProposalStatus;
      if (!canTransitionFranchiseLocationProposal(before.status as ProposalStatus, nextStatus, context.isPlatformAdmin)) {
        res.status(403).json({ error: context.isPlatformAdmin
          ? "Đề xuất không thể chuyển từ trạng thái hiện tại."
          : "Đối tác chỉ có thể gửi lại hồ sơ đang chờ bổ sung." });
        return;
      }
      if (!context.isPlatformAdmin && !(await canManagePartnerProfile(context, before.partnerId))) {
        res.status(403).json({ error: "Bạn không có quyền gửi lại đề xuất này." });
        return;
      }
      if (nextStatus === "submitted" || nextStatus === "approved") {
        if (!isGoogleMapsUrl(before.googleMapsUrl)) {
          res.status(409).json({ error: "Cần bổ sung liên kết Google Maps hợp lệ trước khi gửi hoặc duyệt đề xuất." });
          return;
        }
        if (!before.washModelId || !(await findActiveWashModel(before.washModelId))) {
          res.status(409).json({ error: "Cần chọn Wash Model nền tảng đang hoạt động trước khi gửi hoặc duyệt đề xuất." });
          return;
        }
      }
      if (before.brandId && !(await partnerHasActiveBrand(before.partnerId, before.brandId))) {
        res.status(409).json({ error: "Thương hiệu không còn được kích hoạt cho đối tác này." });
        return;
      }
      const reviewNotes = parsed.data.reviewNotes?.trim() ?? before.reviewNotes;
      if ((nextStatus === "needs_information" || nextStatus === "rejected") && reviewNotes.length < 3) {
        res.status(400).json({ error: "Cần ghi lý do ít nhất 3 ký tự khi yêu cầu bổ sung hoặc từ chối." });
        return;
      }
      const geography = {
        provinceId: before.provinceId,
        districtId: before.districtId,
        wardId: before.wardId,
      };
      if (nextStatus === "approved") {
        const geographyError = await validateActiveGeography(geography);
        if (geographyError) {
          res.status(409).json({ error: geographyError });
          return;
        }
        if (!(await partnerHasCurrentDevelopmentRight(before.partnerId, geography))) {
          res.status(409).json({ error: "Đối tác không còn quyền phát triển còn hiệu lực tại địa bàn này." });
          return;
        }
      }
      const updated = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(franchiseLocationProposalsTable)
          .where(eq(franchiseLocationProposalsTable.id, before.id))
          .for("update");
        if (!current || !canTransitionFranchiseLocationProposal(
          current.status as ProposalStatus,
          nextStatus,
          context.isPlatformAdmin,
        )) {
          throw new ProposalConflictError("The proposal was reviewed by another user.");
        }
        if ((nextStatus === "submitted" || nextStatus === "approved") &&
            (!isGoogleMapsUrl(current.googleMapsUrl) ||
              !current.washModelId ||
              !(await findActiveWashModel(current.washModelId)))) {
          throw new ProposalConflictError("The proposal needs a valid map link and active wash model.");
        }
        if (current.brandId) {
          const [activeBrand] = await tx.select({ id: brandsTable.id })
            .from(partnerBrandsTable)
            .innerJoin(brandsTable, eq(partnerBrandsTable.brandId, brandsTable.id))
            .where(and(
              eq(partnerBrandsTable.partnerId, current.partnerId),
              eq(partnerBrandsTable.brandId, current.brandId),
              eq(partnerBrandsTable.status, "active"),
              eq(brandsTable.status, "active"),
            ))
            .limit(1);
          if (!activeBrand) throw new ProposalConflictError("The proposal brand is no longer active for this partner.");
        }
        const currentGeography = {
          provinceId: current.provinceId,
          districtId: current.districtId,
          wardId: current.wardId,
        };
        if (nextStatus === "approved" &&
            !(await partnerHasCurrentDevelopmentRight(current.partnerId, currentGeography))) {
          throw new ProposalConflictError("Development rights changed before approval.");
        }
        const currentMilestones = nextStatus === "approved"
          ? await tx.select().from(franchiseLocationMilestonesTable)
            .where(eq(franchiseLocationMilestonesTable.proposalId, current.id))
          : [];
        let locationId = current.locationId;
        if (nextStatus === "approved" && !locationId) {
          const [location] = await tx.insert(locationsTable).values({
            partnerId: current.partnerId,
            brandId: current.brandId,
            locationCode: `FR-${current.id.replaceAll("-", "").toUpperCase()}`,
            locationName: current.locationName,
            address: current.address,
            googleMapsUrl: current.googleMapsUrl,
            contactName: current.contactName,
            contactPhone: current.contactPhone,
            contactEmail: current.contactEmail,
            developmentType: current.developmentType,
            legalEntityName: current.legalEntityName,
            taxCode: current.taxCode,
            businessRegistrationNumber: current.businessRegistrationNumber,
            propertyOwnership: current.propertyOwnership,
            leaseExpiryDate: current.leaseExpiryDate,
            landAreaSqm: current.landAreaSqm,
            builtUpAreaSqm: current.builtUpAreaSqm,
            plannedBayCount: current.plannedBayCount,
            expectedDailyCapacity: current.expectedDailyCapacity,
            latitude: current.latitude,
            longitude: current.longitude,
            plannedOpeningDate: current.plannedOpeningDate,
            provinceId: current.provinceId,
            districtId: current.districtId,
            wardId: current.wardId,
            status: "unassigned",
          }).returning({ id: locationsTable.id });
          locationId = location!.id;
          await tx.insert(locationWashModelsTable).values({
            locationId: locationId!,
            washModelId: current.washModelId!,
            enabled: true,
            effectiveFrom: current.plannedOpeningDate,
            status: "active",
          });
        }
        let launchChecklistCount = 0;
        if (nextStatus === "approved" && locationId) {
          const checklistTasks = await tx.insert(siteDevelopmentTasksTable).values(
            standardLaunchChecklist.map((item, index) => ({
              partnerId: current.partnerId,
              proposalId: current.id,
              locationId: locationId!,
              taskType: "launch_checklist" as const,
              code: item.code,
              title: item.title,
              description: item.description,
              status: "not_started" as const,
              priority: "normal" as const,
              required: true,
              dueDate: current.plannedOpeningDate,
              sortOrder: (index + 1) * 10,
              createdBy: context.user.id,
              updatedBy: context.user.id,
            })),
          ).onConflictDoNothing().returning();
          launchChecklistCount = checklistTasks.length;
          if (checklistTasks.length) {
            await tx.insert(siteDevelopmentTaskEventsTable).values(checklistTasks.map((task) => ({
              taskId: task.id,
              actorId: context.user.id,
              action: "checklist_item_added",
              beforeData: null,
              afterData: siteDevelopmentTaskEventSnapshot(task),
            })));
          }
        }
        const [proposal] = await tx.update(franchiseLocationProposalsTable).set({
          status: nextStatus,
          reviewNotes,
          locationId,
          submittedAt: nextStatus === "submitted" ? new Date() : current.submittedAt,
          reviewedAt: nextStatus === "submitted" ? null : new Date(),
          reviewedBy: nextStatus === "submitted" ? null : context.user.id,
          updatedAt: new Date(),
        }).where(eq(franchiseLocationProposalsTable.id, current.id)).returning();
        await recordProposalEvent(tx, context, current.id, nextStatus, {
          status: current.status,
          reviewNotes: current.reviewNotes,
          locationId: current.locationId,
          brandId: current.brandId,
          washModelId: current.washModelId,
          plannedOpeningDate: current.plannedOpeningDate,
        }, {
          status: nextStatus,
          reviewNotes,
          locationId,
          locationStatus: nextStatus === "approved" ? "unassigned" : null,
          brandId: current.brandId,
          washModelId: current.washModelId,
          plannedOpeningDate: current.plannedOpeningDate,
          milestones: nextStatus === "approved" ? milestoneSnapshot(currentMilestones) : undefined,
          launchChecklistCount: nextStatus === "approved" ? launchChecklistCount : undefined,
        });
        return proposal!;
      });
      res.json(ListFranchiseLocationProposalsResponse.shape.items.element.parse(await loadProposal(updated.id)));
    } catch (error) {
      if (error instanceof ProposalConflictError) {
        res.status(409).json({ error: "Đề xuất vừa được thay đổi hoặc quyền địa bàn không còn hiệu lực. Hãy tải lại danh sách." });
        return;
      }
      if (hasUniqueViolation(error)) {
        res.status(409).json({ error: "Địa điểm đã được tạo từ một đề xuất khác." });
        return;
      }
      next(error);
    }
  },
);

export default router;
