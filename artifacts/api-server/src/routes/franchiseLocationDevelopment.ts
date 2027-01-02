import { Router, type IRouter } from "express";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, lte, gte } from "drizzle-orm";
import {
  CreateFranchiseLocationProposalBody,
  ListFranchiseLocationProposalsQueryParams,
  ListFranchiseLocationProposalsResponse,
  ReviewFranchiseLocationProposalWashModelBody,
  ReviewFranchiseLocationProposalWashModelParams,
  ReviewFranchiseLocationProposalWashModelResponse,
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
  franchiseLocationProposalWashModelsTable,
  franchiseTerritoriesTable,
  locationsTable,
  locationWashModelsTable,
  partnersTable,
  provincesTable,
  platformWashModelsTable,
  partnerWashModelPermissionsTable,
  partnerBrandsTable,
  regionsTable,
  countriesTable,
  wardsTable,
  washModelsTable,
  washModelVehicleTypesTable,
  siteWashModelHistoryTable,
  siteWashModelVehicleTypesTable,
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

async function findActivePlatformModelVariant(platformModelCode: string) {
  const [model] = await db.select({
    id: washModelsTable.id,
    modelCode: washModelsTable.modelCode,
    modelName: washModelsTable.modelName,
    platformModelCode: washModelsTable.platformModelCode,
  })
    .from(washModelsTable)
    .innerJoin(platformWashModelsTable, eq(washModelsTable.platformModelCode, platformWashModelsTable.modelCode))
    .where(and(
      eq(washModelsTable.platformModelCode, platformModelCode),
      eq(washModelsTable.status, "active"),
      eq(platformWashModelsTable.status, "active"),
    ))
    .orderBy(asc(washModelsTable.modelCode))
    .limit(1);
  return model;
}

async function partnerHasWashModelPermissions(partnerId: string, platformModelCodes: string[]) {
  if (!platformModelCodes.length) return false;
  const now = new Date();
  const rows = await db.select({ code: partnerWashModelPermissionsTable.platformModelCode })
    .from(partnerWashModelPermissionsTable)
    .where(and(
      eq(partnerWashModelPermissionsTable.partnerId, partnerId),
      inArray(partnerWashModelPermissionsTable.platformModelCode, platformModelCodes),
      eq(partnerWashModelPermissionsTable.permissionStatus, "active"),
      lte(partnerWashModelPermissionsTable.validFrom, now),
      or(isNull(partnerWashModelPermissionsTable.validTo), gte(partnerWashModelPermissionsTable.validTo, now)),
    ));
  return new Set(rows.map((row) => row.code)).size === platformModelCodes.length;
}

async function loadProposalWashModels(proposalId: string, fallbackWashModelId: string | null) {
  const rows = await db.select({
    platformModelCode: franchiseLocationProposalWashModelsTable.platformModelCode,
    modelName: platformWashModelsTable.modelName,
    approvalStatus: franchiseLocationProposalWashModelsTable.approvalStatus,
    reviewNotes: franchiseLocationProposalWashModelsTable.reviewNotes,
    approvedAt: franchiseLocationProposalWashModelsTable.approvedAt,
    revisionNumber: franchiseLocationProposalWashModelsTable.revisionNumber,
  })
    .from(franchiseLocationProposalWashModelsTable)
    .innerJoin(platformWashModelsTable, eq(franchiseLocationProposalWashModelsTable.platformModelCode, platformWashModelsTable.modelCode))
    .where(eq(franchiseLocationProposalWashModelsTable.proposalId, proposalId))
    .orderBy(asc(franchiseLocationProposalWashModelsTable.platformModelCode));
  if (rows.length) return rows;
  if (!fallbackWashModelId) return [];
  const [legacy] = await db.select({
    platformModelCode: washModelsTable.platformModelCode,
    modelName: platformWashModelsTable.modelName,
  })
    .from(washModelsTable)
    .leftJoin(platformWashModelsTable, eq(washModelsTable.platformModelCode, platformWashModelsTable.modelCode))
    .where(eq(washModelsTable.id, fallbackWashModelId))
    .limit(1);
  if (!legacy?.platformModelCode) return [];
  return [{
    platformModelCode: legacy.platformModelCode,
    modelName: legacy.modelName ?? legacy.platformModelCode,
    approvalStatus: "submitted",
    reviewNotes: "",
    approvedAt: null,
    revisionNumber: 1,
  }];
}

async function selectedPlatformModelCodes(
  requestedCodes: string[] | undefined,
  fallbackWashModelId: string | null | undefined,
) {
  const codes = requestedCodes !== undefined
    ? requestedCodes
    : fallbackWashModelId
      ? [((await findActiveWashModel(fallbackWashModelId))?.platformModelCode ?? "")]
      : [];
  const normalized = [...new Set(codes.filter(Boolean))];
  if (normalized.length < 1 || normalized.length > 2 || normalized.length !== codes.length) return null;
  const variants = await Promise.all(normalized.map((code) => findActivePlatformModelVariant(code)));
  if (variants.some((variant) => !variant)) return null;
  return {
    codes: normalized,
    variants: variants as NonNullable<(typeof variants)[number]>[],
  };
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

export async function loadProposal(proposalId: string) {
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

  const [milestones, history, washModels] = await Promise.all([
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
    loadProposalWashModels(proposalId, row.proposal.washModelId),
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
    platformModelCodes: washModels.map((item) => item.platformModelCode),
    washModels,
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
      const { id, status, partnerId, q, limit, offset } = parsed.data;
      const conditions = [];
      if (id) conditions.push(eq(franchiseLocationProposalsTable.id, id));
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
      const selectedModels = await selectedPlatformModelCodes(data.platformModelCodes, data.washModelId);
      if (!selectedModels) {
        res.status(400).json({ error: "Chọn một hoặc hai Wash Model nền tảng đang hoạt động." });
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
      if (!context.isPlatformAdmin &&
          !(await partnerHasWashModelPermissions(data.partnerId, selectedModels.codes))) {
        res.status(403).json({ error: "Đối tác chưa được cấp quyền sử dụng một hoặc nhiều mô hình đã chọn." });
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
          washModelId: selectedModels.variants[0]!.id,
          plannedOpeningDate: data.plannedOpeningDate,
          proposalNotes: data.proposalNotes?.trim() ?? "",
          status: "submitted",
          createdBy: context.user.id,
        }).returning();
        await tx.insert(franchiseLocationProposalWashModelsTable).values(selectedModels.variants.map((variant) => ({
          proposalId: proposal!.id,
          platformModelCode: variant.platformModelCode!,
          washModelId: variant.id,
          approvalStatus: "submitted" as const,
          submittedAt: new Date(),
          revisionNumber: 1,
        })));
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
          platformModelCodes: selectedModels.codes,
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
      const oldProposalModels = await db.select().from(franchiseLocationProposalWashModelsTable)
        .where(eq(franchiseLocationProposalWashModelsTable.proposalId, before.id));
      const oldActiveCodes = oldProposalModels.map((item) => item.platformModelCode);
      const selectedModels = await selectedPlatformModelCodes(
        data.platformModelCodes ?? (oldActiveCodes.length ? oldActiveCodes : undefined),
        data.washModelId ?? before.washModelId,
      );
      if (!selectedModels) {
        res.status(400).json({ error: "Chọn một hoặc hai Wash Model nền tảng đang hoạt động." });
        return;
      }
      if (!context.isPlatformAdmin &&
          !(await partnerHasWashModelPermissions(before.partnerId, selectedModels.codes))) {
        res.status(403).json({ error: "Đối tác chưa được cấp quyền sử dụng một hoặc nhiều mô hình đã chọn." });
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
      const washModelId = selectedModels.variants[0]!.id;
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
        const currentModelRows = await tx.select().from(franchiseLocationProposalWashModelsTable)
          .where(eq(franchiseLocationProposalWashModelsTable.proposalId, before.id));
        const modelSnapshot = (rows: typeof currentModelRows) => rows
          .map((item) => `${item.platformModelCode}:${item.approvalStatus}:${item.revisionNumber}`)
          .sort();
        if (JSON.stringify(modelSnapshot(currentModelRows)) !== JSON.stringify(modelSnapshot(oldProposalModels))) {
          throw new ProposalConflictError("The selected wash models changed while the proposal was being edited.");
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

        const selectedCodeSet = new Set(selectedModels.codes);
        const currentByCode = new Map(currentModelRows.map((item) => [item.platformModelCode, item]));
        for (const currentModel of currentModelRows) {
          if (!selectedCodeSet.has(currentModel.platformModelCode)) {
            await tx.insert(franchiseLocationProposalEventsTable).values({
              proposalId: before.id,
              actorId: context.user.id,
              action: "wash_model_withdrawn",
              beforeData: {
                platformModelCode: currentModel.platformModelCode,
                approvalStatus: currentModel.approvalStatus,
                revisionNumber: currentModel.revisionNumber,
              },
              afterData: { reason: "Partner removed this wash model from the proposal." },
            });
            await tx.delete(franchiseLocationProposalWashModelsTable)
              .where(eq(franchiseLocationProposalWashModelsTable.id, currentModel.id));
            currentByCode.delete(currentModel.platformModelCode);
          }
        }
        for (const variant of selectedModels.variants) {
          const code = variant.platformModelCode!;
          const existingModel = currentByCode.get(code);
          if (!existingModel) {
            await tx.insert(franchiseLocationProposalWashModelsTable).values({
              proposalId: before.id,
              platformModelCode: code,
              washModelId: variant.id,
              approvalStatus: "submitted",
              submittedAt: new Date(),
              revisionNumber: 1,
            });
          } else if (existingModel.washModelId !== variant.id) {
            await tx.update(franchiseLocationProposalWashModelsTable).set({
              washModelId: variant.id,
              updatedAt: new Date(),
            }).where(eq(franchiseLocationProposalWashModelsTable.id, existingModel.id));
          }
        }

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
  "/v1/franchise/location-proposals/:id/wash-models/:modelCode/review",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = ReviewFranchiseLocationProposalWashModelParams.safeParse(req.params);
      const parsed = ReviewFranchiseLocationProposalWashModelBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({
          error: !params.success
            ? params.error.message
            : !parsed.success
              ? parsed.error.message
              : "Invalid request.",
        });
        return;
      }
      const context = contextFrom(res);
      if (!context.isPlatformAdmin) {
        res.status(403).json({ error: "Chỉ Super Admin được rà soát Wash Model của đề xuất." });
        return;
      }
      const [proposal] = await db.select().from(franchiseLocationProposalsTable)
        .where(eq(franchiseLocationProposalsTable.id, params.data.id)).limit(1);
      if (!proposal) {
        res.status(404).json({ error: "Không tìm thấy đề xuất." });
        return;
      }
      if (!["submitted", "needs_information"].includes(proposal.status)) {
        res.status(409).json({ error: "Đề xuất đã có quyết định cuối hoặc không còn ở trạng thái rà soát." });
        return;
      }
      const [currentModel] = await db.select({
        model: franchiseLocationProposalWashModelsTable,
        modelName: platformWashModelsTable.modelName,
      })
        .from(franchiseLocationProposalWashModelsTable)
        .innerJoin(platformWashModelsTable, eq(franchiseLocationProposalWashModelsTable.platformModelCode, platformWashModelsTable.modelCode))
        .where(and(
          eq(franchiseLocationProposalWashModelsTable.proposalId, proposal.id),
          eq(franchiseLocationProposalWashModelsTable.platformModelCode, params.data.modelCode),
        ))
        .limit(1);
      if (!currentModel) {
        res.status(404).json({ error: "Mô hình không thuộc đề xuất hiện tại." });
        return;
      }
      if (["approved", "rejected"].includes(currentModel.model.approvalStatus)) {
        res.status(409).json({ error: "Mô hình này đã được rà soát. Hãy yêu cầu đối tác cập nhật đề xuất trước khi đánh giá lại." });
        return;
      }
      const nextStatus = parsed.data.decision === "approve"
        ? "approved"
        : parsed.data.decision === "reject"
          ? "rejected"
          : "needs_revision";
      const saved = await db.transaction(async (tx) => {
        const [currentProposal] = await tx.select({ status: franchiseLocationProposalsTable.status })
          .from(franchiseLocationProposalsTable)
          .where(eq(franchiseLocationProposalsTable.id, proposal.id))
          .for("update");
        if (!currentProposal || !["submitted", "needs_information"].includes(currentProposal.status)) {
          throw new ProposalConflictError("The parent proposal has already been finalized.");
        }
        const [updated] = await tx.update(franchiseLocationProposalWashModelsTable).set({
          approvalStatus: nextStatus,
          reviewNotes: parsed.data.reviewNotes,
          approvedBy: nextStatus === "approved" ? context.user.id : null,
          approvedAt: nextStatus === "approved" ? new Date() : null,
          updatedAt: new Date(),
        }).where(and(
          eq(franchiseLocationProposalWashModelsTable.id, currentModel.model.id),
          inArray(franchiseLocationProposalWashModelsTable.approvalStatus, ["submitted", "under_review", "needs_revision"]),
        )).returning();
        if (!updated) throw new ProposalConflictError("The wash model review changed while it was being saved.");
        await tx.insert(franchiseLocationProposalEventsTable).values({
          proposalId: proposal.id,
          actorId: context.user.id,
          action: `wash_model_${parsed.data.decision}`,
          beforeData: {
            platformModelCode: currentModel.model.platformModelCode,
            approvalStatus: currentModel.model.approvalStatus,
          },
          afterData: {
            platformModelCode: currentModel.model.platformModelCode,
            modelName: currentModel.modelName,
            approvalStatus: updated.approvalStatus,
            reviewNotes: updated.reviewNotes,
            revisionNumber: updated.revisionNumber,
          },
        });
        return updated;
      });
      res.json(ReviewFranchiseLocationProposalWashModelResponse.parse({
        platformModelCode: saved.platformModelCode,
        modelName: currentModel.modelName,
        approvalStatus: saved.approvalStatus,
        reviewNotes: saved.reviewNotes,
        approvedAt: saved.approvedAt,
        revisionNumber: saved.revisionNumber,
      }));
    } catch (error) {
      if (error instanceof ProposalConflictError) {
        res.status(409).json({ error: "Wash Model vừa được thay đổi. Tải lại đề xuất rồi thử lại." });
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
      const currentWashModels = await loadProposalWashModels(before.id, before.washModelId);
      const modelSelection = await selectedPlatformModelCodes(
        currentWashModels.map((item) => item.platformModelCode),
        before.washModelId,
      );
      if (!modelSelection) {
        res.status(409).json({ error: "Đề xuất cần có ít nhất một mô hình rửa đang hoạt động." });
        return;
      }
      const approvedModelCodes = currentWashModels
        .filter((item) => item.approvalStatus === "approved")
        .map((item) => item.platformModelCode);
      const unresolvedModels = currentWashModels.filter((item) =>
        item.approvalStatus !== "approved" && item.approvalStatus !== "rejected",
      );
      if (nextStatus === "approved" && unresolvedModels.length) {
        res.status(409).json({ error: "Rà soát riêng từng Wash Model trước khi duyệt địa điểm." });
        return;
      }
      if (nextStatus === "approved" && !approvedModelCodes.length) {
        res.status(409).json({ error: "Cần duyệt ít nhất một Wash Model trước khi tạo địa điểm." });
        return;
      }
      if (nextStatus === "submitted" && !context.isPlatformAdmin &&
          !(await partnerHasWashModelPermissions(before.partnerId, modelSelection.codes))) {
        res.status(403).json({ error: "Quyền sử dụng một hoặc nhiều mô hình đã hết hiệu lực hoặc bị thu hồi." });
        return;
      }
      if (nextStatus === "submitted" || nextStatus === "approved") {
        if (!isGoogleMapsUrl(before.googleMapsUrl)) {
          res.status(409).json({ error: "Cần bổ sung liên kết Google Maps hợp lệ trước khi gửi hoặc duyệt đề xuất." });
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
            !isGoogleMapsUrl(current.googleMapsUrl)) {
          throw new ProposalConflictError("The proposal needs a valid map link.");
        }
        const currentModelRows = await tx.select().from(franchiseLocationProposalWashModelsTable)
          .where(and(
            eq(franchiseLocationProposalWashModelsTable.proposalId, current.id),
          ));
        const activeModelCodes = currentModelRows.length
          ? currentModelRows.map((item) => item.platformModelCode)
          : modelSelection.codes;
        if (JSON.stringify([...activeModelCodes].sort()) !== JSON.stringify([...modelSelection.codes].sort())) {
          throw new ProposalConflictError("The selected platform models changed before review.");
        }
        const currentModelSelection = await selectedPlatformModelCodes(activeModelCodes, current.washModelId);
        if (!currentModelSelection) {
          throw new ProposalConflictError("The proposal has no active platform model.");
        }
        const modelCodesForSite = nextStatus === "approved"
          ? currentModelRows.filter((item) => item.approvalStatus === "approved").map((item) => item.platformModelCode)
          : activeModelCodes;
        const siteModelSelection = await selectedPlatformModelCodes(modelCodesForSite, current.washModelId);
        if (nextStatus === "approved" && (!siteModelSelection || modelCodesForSite.length === 0)) {
          throw new ProposalConflictError("At least one model must be approved before creating the site.");
        }
        if (!currentModelRows.length) {
          await tx.insert(franchiseLocationProposalWashModelsTable).values(currentModelSelection.variants.map((variant) => ({
            proposalId: current.id,
            platformModelCode: variant.platformModelCode!,
            washModelId: variant.id,
            approvalStatus: "submitted" as const,
            submittedAt: current.submittedAt,
            revisionNumber: 1,
          })));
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
        let linkedDevelopmentTaskCount = 0;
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
          for (const variant of siteModelSelection!.variants) {
            const approvedAt = new Date();
            const [assignment] = await tx.insert(locationWashModelsTable).values({
              locationId: locationId!,
              washModelId: variant.id,
              platformModelCode: variant.platformModelCode!,
              enabled: false,
              effectiveFrom: current.plannedOpeningDate,
              status: "active",
              assignmentStatus: "approved",
              submittedAt: current.submittedAt,
              approvedBy: context.user.id,
              approvedAt,
              createdBy: context.user.id,
            }).returning();
            const compatibleVehicles = await tx.select({ vehicleTypeCode: washModelVehicleTypesTable.vehicleTypeCode })
              .from(washModelVehicleTypesTable)
              .where(and(
                eq(washModelVehicleTypesTable.platformModelCode, variant.platformModelCode!),
                eq(washModelVehicleTypesTable.isSupported, true),
                eq(washModelVehicleTypesTable.status, "active"),
              ));
            if (compatibleVehicles.length) {
              await tx.insert(siteWashModelVehicleTypesTable).values(compatibleVehicles.map((vehicle) => ({
                assignmentId: assignment!.id,
                vehicleTypeCode: vehicle.vehicleTypeCode,
                status: "active",
                approvedBy: context.user.id,
                approvedAt,
              })));
            }
            await tx.insert(siteWashModelHistoryTable).values({
              assignmentId: assignment!.id,
              locationId: locationId!,
              actorId: context.user.id,
              action: "approved_from_site_proposal",
              beforeData: null,
              afterData: {
                platformModelCode: variant.platformModelCode,
                assignmentStatus: "approved",
                enabled: false,
              },
            });
          }
        }
        if (nextStatus === "approved" && locationId) {
          const unlinkedTasks = await tx.select().from(siteDevelopmentTasksTable)
            .where(and(
              eq(siteDevelopmentTasksTable.proposalId, current.id),
              eq(siteDevelopmentTasksTable.taskType, "development"),
              isNull(siteDevelopmentTasksTable.locationId),
            ));
          if (unlinkedTasks.length) {
            const linkedTasks = await tx.update(siteDevelopmentTasksTable).set({
              locationId,
              updatedBy: context.user.id,
              updatedAt: new Date(),
            }).where(and(
              eq(siteDevelopmentTasksTable.proposalId, current.id),
              eq(siteDevelopmentTasksTable.taskType, "development"),
              isNull(siteDevelopmentTasksTable.locationId),
            )).returning();
            linkedDevelopmentTaskCount = linkedTasks.length;
            if (linkedTasks.length) {
              await tx.insert(siteDevelopmentTaskEventsTable).values(linkedTasks.map((task) => {
                const beforeTask = unlinkedTasks.find((item) => item.id === task.id);
                return {
                  taskId: task.id,
                  actorId: context.user.id,
                  action: "task_linked_to_site",
                  beforeData: beforeTask
                    ? { ...siteDevelopmentTaskEventSnapshot(beforeTask), locationId: null, proposalId: current.id }
                    : null,
                  afterData: {
                    ...siteDevelopmentTaskEventSnapshot(task),
                    locationId,
                    proposalId: current.id,
                  },
                };
              }));
            }
          }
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
        if (nextStatus === "rejected" || nextStatus === "needs_information" || nextStatus === "submitted") {
          const statusesToChange = nextStatus === "submitted" ? ["needs_revision"] :
            nextStatus === "needs_information" ? ["submitted", "under_review"] : ["submitted", "under_review", "needs_revision"];
          const approvalStatus = nextStatus === "submitted" ? "submitted" :
            nextStatus === "needs_information" ? "needs_revision" : "rejected";
          await tx.update(franchiseLocationProposalWashModelsTable).set({
            approvalStatus,
            reviewNotes: nextStatus === "submitted" ? "" : reviewNotes,
            approvedBy: null,
            approvedAt: null,
            updatedAt: new Date(),
          }).where(and(
            eq(franchiseLocationProposalWashModelsTable.proposalId, current.id),
            inArray(franchiseLocationProposalWashModelsTable.approvalStatus, statusesToChange),
          ));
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
          developmentTaskCountLinked: nextStatus === "approved" ? linkedDevelopmentTaskCount : undefined,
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
