import { Router, type IRouter } from "express";
import { and, asc, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import {
  CheckFranchiseTerritoryConflictsBody,
  CheckFranchiseTerritoryConflictsResponse,
  CreateFranchiseApplicationBody,
  CreateFranchiseContractBody,
  CreateFranchiseContractParams,
  CreateFranchiseTerritoryBody,
  CreateFranchiseTerritoryParams,
  GetFranchisePartnerProfileParams,
  GetFranchisePartnerProfileResponse,
  ListFranchiseApplicationsQueryParams,
  ListFranchiseApplicationsResponse,
  TransitionFranchiseApplicationBody,
  TransitionFranchiseApplicationParams,
  UpdateFranchiseApplicationBody,
  UpdateFranchiseApplicationParams,
  UpdateFranchiseContractBody,
  UpdateFranchiseContractParams,
  UpdateFranchiseTerritoryBody,
  UpdateFranchiseTerritoryParams,
  UpdateFranchiseTerritoryResponse,
} from "@workspace/api-zod";
import {
  appUsersTable,
  auditLogsTable,
  db,
  districtsTable,
  franchiseApplicationsTable,
  franchiseContractsTable,
  franchiseTerritoriesTable,
  partnersTable,
  provincesTable,
  regionsTable,
  countriesTable,
  wardsTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import {
  canTransitionFranchiseApplication,
  franchiseDateRangesOverlap,
  franchiseTerritoriesOverlap,
  isValidFranchiseDateRange,
  territoryConflictIsExclusive,
  type FranchiseApplicationStatus,
} from "../lib/franchisePolicy";
import { scopedPartnerIds } from "./tenancy";

const router: IRouter = Router();
type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type FranchiseReader = Pick<DbTx, "select">;

function contextFrom(res: Parameters<Parameters<typeof router.get>[1]>[1]) {
  return res.locals.accessContext as AccessContext;
}

function parseApplication(row: Record<string, unknown>) {
  return ListFranchiseApplicationsResponse.shape.items.element.parse(row);
}

function parseContract(row: Record<string, unknown>) {
  return GetFranchisePartnerProfileResponse.shape.contracts.element.parse(row);
}

function parseTerritory(row: Record<string, unknown>) {
  return GetFranchisePartnerProfileResponse.shape.territories.element.parse(row);
}

function hasUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: string }).code === "23505";
}

function isCalendarDateRangeValid(from: string, to: string | null | undefined) {
  return isValidFranchiseDateRange(from, to ?? null);
}

async function recordFranchiseAudit(
  tx: DbTx,
  context: AccessContext,
  action: string,
  entityType: string,
  entityId: string,
  partnerId: string | null,
  beforeData: Record<string, unknown> | null,
  afterData: Record<string, unknown>,
) {
  await tx.insert(auditLogsTable).values({
    userId: context.user.id,
    portalType: context.isPlatformAdmin ? "super_admin" : "partner",
    partnerId,
    action,
    module: "franchise",
    entityType,
    entityId,
    beforeData,
    afterData,
  });
}

async function loadApplicationResponse(applicationId: string) {
  const [row] = await db
    .select({
      application: franchiseApplicationsTable,
      partnerName: partnersTable.partnerName,
      provinceName: provincesTable.provinceName,
      reviewerName: appUsersTable.displayName,
    })
    .from(franchiseApplicationsTable)
    .leftJoin(partnersTable, eq(franchiseApplicationsTable.partnerId, partnersTable.id))
    .leftJoin(provincesTable, eq(franchiseApplicationsTable.provinceId, provincesTable.id))
    .leftJoin(appUsersTable, eq(franchiseApplicationsTable.reviewedBy, appUsersTable.id))
    .where(eq(franchiseApplicationsTable.id, applicationId))
    .limit(1);
  return row
    ? parseApplication({
        ...row.application,
        partnerName: row.partnerName,
        provinceName: row.provinceName,
        reviewerName: row.reviewerName?.trim() || null,
      })
    : undefined;
}

async function partnerIsAvailable(partnerId: string) {
  const [partner] = await db.select({ id: partnersTable.id })
    .from(partnersTable)
    .where(eq(partnersTable.id, partnerId))
    .limit(1);
  return Boolean(partner);
}

async function partnerIsVisible(context: AccessContext, partnerId: string) {
  const visibleIds = await scopedPartnerIds(context);
  return visibleIds === null || visibleIds.includes(partnerId);
}

async function validateActiveProvince(provinceId: string) {
  const [province] = await db
    .select({ id: provincesTable.id, provinceName: provincesTable.provinceName })
    .from(provincesTable)
    .innerJoin(regionsTable, eq(provincesTable.regionId, regionsTable.id))
    .innerJoin(countriesTable, eq(provincesTable.countryId, countriesTable.id))
    .where(and(
      eq(provincesTable.id, provinceId),
      eq(provincesTable.status, "active"),
      eq(regionsTable.status, "active"),
      eq(countriesTable.status, "active"),
    ))
    .limit(1);
  return province ?? null;
}

async function validateTerritoryGeography(input: {
  scopeLevel: "province" | "district" | "ward";
  provinceId: string;
  districtId?: string | null;
  wardId?: string | null;
}) {
  const districtId = input.districtId ?? null;
  const wardId = input.wardId ?? null;
  const province = await validateActiveProvince(input.provinceId);
  if (!province) return { error: "Chọn một tỉnh/thành đang hoạt động." } as const;

  if (input.scopeLevel === "province") {
    if (districtId || wardId) return { error: "Phạm vi cấp tỉnh không được chứa quận/huyện hoặc phường/xã." } as const;
    return { provinceName: province.provinceName, districtName: null, wardName: null } as const;
  }
  if (!districtId) return { error: "Chọn quận/huyện thuộc tỉnh/thành đã chọn." } as const;
  const [district] = await db.select({
    id: districtsTable.id,
    districtName: districtsTable.districtName,
  })
    .from(districtsTable)
    .where(and(
      eq(districtsTable.id, districtId),
      eq(districtsTable.provinceId, input.provinceId),
      eq(districtsTable.status, "active"),
    ))
    .limit(1);
  if (!district) return { error: "Quận/huyện không thuộc tỉnh/thành đã chọn hoặc đã ngừng hoạt động." } as const;
  if (input.scopeLevel === "district") {
    if (wardId) return { error: "Phạm vi cấp quận/huyện không được chứa phường/xã." } as const;
    return {
      provinceName: province.provinceName,
      districtName: district.districtName,
      wardName: null,
    } as const;
  }
  if (!wardId) return { error: "Chọn phường/xã thuộc quận/huyện đã chọn." } as const;
  const [ward] = await db.select({ wardName: wardsTable.wardName })
    .from(wardsTable)
    .where(and(
      eq(wardsTable.id, wardId),
      eq(wardsTable.districtId, districtId),
      eq(wardsTable.status, "active"),
    ))
    .limit(1);
  if (!ward) return { error: "Phường/xã không thuộc quận/huyện đã chọn hoặc đã ngừng hoạt động." } as const;
  return {
    provinceName: province.provinceName,
    districtName: district.districtName,
    wardName: ward.wardName,
  } as const;
}

async function contractForPartner(contractId: string, partnerId: string) {
  const [contract] = await db.select()
    .from(franchiseContractsTable)
    .where(and(
      eq(franchiseContractsTable.id, contractId),
      eq(franchiseContractsTable.partnerId, partnerId),
    ))
    .limit(1);
  return contract ?? null;
}

async function findTerritoryConflicts(input: {
  partnerId: string;
  territoryId?: string;
  scopeLevel: "province" | "district" | "ward";
  provinceId: string;
  districtId?: string | null;
  wardId?: string | null;
  territoryMode: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
}, reader: FranchiseReader) {
  const existing = await reader
    .select({
      territory: franchiseTerritoriesTable,
      partnerName: partnersTable.partnerName,
      provinceName: provincesTable.provinceName,
      districtName: districtsTable.districtName,
      wardName: wardsTable.wardName,
    })
    .from(franchiseTerritoriesTable)
    .innerJoin(partnersTable, eq(franchiseTerritoriesTable.partnerId, partnersTable.id))
    .innerJoin(provincesTable, eq(franchiseTerritoriesTable.provinceId, provincesTable.id))
    .leftJoin(districtsTable, eq(franchiseTerritoriesTable.districtId, districtsTable.id))
    .leftJoin(wardsTable, eq(franchiseTerritoriesTable.wardId, wardsTable.id))
    .where(and(
      eq(franchiseTerritoriesTable.provinceId, input.provinceId),
      eq(franchiseTerritoriesTable.status, "active"),
    ));
  return existing
    .filter(({ territory }) => territory.partnerId !== input.partnerId)
    .filter(({ territory }) => territory.id !== input.territoryId)
    .filter(({ territory }) => franchiseDateRangesOverlap(
      { effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo ?? null },
      { effectiveFrom: territory.effectiveFrom, effectiveTo: territory.effectiveTo },
    ))
    .filter(({ territory }) => franchiseTerritoriesOverlap(
      {
        scopeLevel: input.scopeLevel,
        provinceId: input.provinceId,
        districtId: input.districtId ?? null,
        wardId: input.wardId ?? null,
      },
      {
        scopeLevel: territory.scopeLevel as "province" | "district" | "ward",
        provinceId: territory.provinceId,
        districtId: territory.districtId,
        wardId: territory.wardId,
      },
    ))
    .map(({ territory, partnerName, provinceName, districtName, wardName }) => {
      const scopeLabel = [
        territory.scopeLevel === "province" ? provinceName : null,
        territory.scopeLevel === "district" ? districtName : null,
        territory.scopeLevel === "ward" ? wardName : null,
      ].filter(Boolean).join(" · ");
      return {
        id: territory.id,
        partnerId: territory.partnerId,
        partnerName,
        scopeLevel: territory.scopeLevel,
        scopeLabel: scopeLabel || provinceName,
        territoryMode: territory.territoryMode,
        effectiveFrom: territory.effectiveFrom,
        effectiveTo: territory.effectiveTo,
        exclusiveConflict: territoryConflictIsExclusive(input.territoryMode, territory.territoryMode),
      };
    });
}

function territoryAuditSnapshot(value: {
  contractId: string;
  scopeLevel: string;
  provinceId: string;
  districtId: string | null;
  wardId: string | null;
  territoryMode: string;
  status: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}) {
  return {
    contractId: value.contractId,
    scopeLevel: value.scopeLevel,
    provinceId: value.provinceId,
    districtId: value.districtId,
    wardId: value.wardId,
    territoryMode: value.territoryMode,
    status: value.status,
    effectiveFrom: value.effectiveFrom,
    effectiveTo: value.effectiveTo,
  };
}

router.get(
  "/v1/franchise/applications",
  requirePermission("franchise.read", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const query = ListFranchiseApplicationsQueryParams.safeParse(req.query);
      if (!query.success) {
        res.status(400).json({ error: query.error.message });
        return;
      }
      const { status, provinceId, q, limit, offset } = query.data;
      const conditions = [];
      if (status) conditions.push(eq(franchiseApplicationsTable.status, status));
      if (provinceId) conditions.push(eq(franchiseApplicationsTable.provinceId, provinceId));
      if (q?.trim()) {
        const pattern = `%${q.trim()}%`;
        conditions.push(or(
          ilike(franchiseApplicationsTable.applicantName, pattern),
          ilike(franchiseApplicationsTable.contactName, pattern),
          ilike(franchiseApplicationsTable.contactEmail, pattern),
          ilike(franchiseApplicationsTable.contactPhone, pattern),
          ilike(franchiseApplicationsTable.investmentType, pattern),
        )!);
      }
      const where = conditions.length ? and(...conditions) : undefined;
      const [countRows, rows] = await Promise.all([
        db.select({ total: count() }).from(franchiseApplicationsTable).where(where),
        db.select({
          application: franchiseApplicationsTable,
          partnerName: partnersTable.partnerName,
          provinceName: provincesTable.provinceName,
          reviewerName: appUsersTable.displayName,
        })
          .from(franchiseApplicationsTable)
          .leftJoin(partnersTable, eq(franchiseApplicationsTable.partnerId, partnersTable.id))
          .leftJoin(provincesTable, eq(franchiseApplicationsTable.provinceId, provincesTable.id))
          .leftJoin(appUsersTable, eq(franchiseApplicationsTable.reviewedBy, appUsersTable.id))
          .where(where)
          .orderBy(desc(franchiseApplicationsTable.createdAt), asc(franchiseApplicationsTable.applicantName))
          .limit(limit)
          .offset(offset),
      ]);
      res.json(ListFranchiseApplicationsResponse.parse({
        items: rows.map(({ application, partnerName, provinceName, reviewerName }) => ({
          ...application,
          partnerName,
          provinceName,
          reviewerName: reviewerName?.trim() || null,
        })),
        total: countRows[0]?.total ?? 0,
        limit,
        offset,
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/franchise/applications",
  requirePermission("franchise.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateFranchiseApplicationBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const data = parsed.data;
      if (data.partnerId && !(await partnerIsAvailable(data.partnerId))) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      if (data.provinceId && !(await validateActiveProvince(data.provinceId))) {
        res.status(400).json({ error: "The selected province is not active." });
        return;
      }
      const context = contextFrom(res);
      const [application] = await db.transaction(async (tx) => {
        const [created] = await tx.insert(franchiseApplicationsTable).values({
          partnerId: data.partnerId ?? null,
          applicantType: data.applicantType,
          applicantName: data.applicantName.trim(),
          contactName: data.contactName.trim(),
          contactEmail: data.contactEmail?.trim() ?? "",
          contactPhone: data.contactPhone?.trim() ?? "",
          provinceId: data.provinceId ?? null,
          investmentType: data.investmentType.trim(),
          plannedLocationCount: data.plannedLocationCount,
          applicationNotes: data.applicationNotes?.trim() ?? "",
          createdBy: context.user.id,
        }).returning();
        await recordFranchiseAudit(tx, context, "create", "franchise_application", created.id, created.partnerId, null, {
          status: created.status,
          applicantType: created.applicantType,
          investmentType: created.investmentType,
          plannedLocationCount: created.plannedLocationCount,
          provinceId: created.provinceId,
        });
        return [created];
      });
      const response = await loadApplicationResponse(application!.id);
      res.status(201).json(response);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/franchise/applications/:id",
  requirePermission("franchise.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateFranchiseApplicationParams.safeParse(req.params);
      const parsed = UpdateFranchiseApplicationBody.safeParse(req.body);
      if (!params.success || !parsed.success || !Object.keys(parsed.data ?? {}).length) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(franchiseApplicationsTable)
        .where(eq(franchiseApplicationsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Application not found." });
        return;
      }
      if (!["draft", "needs_information", "rejected"].includes(before.status)) {
        res.status(409).json({ error: "Application details can only be edited before a final decision." });
        return;
      }
      const data = parsed.data;
      if (data.partnerId && !(await partnerIsAvailable(data.partnerId))) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      if (data.provinceId && !(await validateActiveProvince(data.provinceId))) {
        res.status(400).json({ error: "The selected province is not active." });
        return;
      }
      const changes = {
        ...data,
        applicantName: data.applicantName?.trim(),
        contactName: data.contactName?.trim(),
        contactEmail: data.contactEmail?.trim(),
        contactPhone: data.contactPhone?.trim(),
        investmentType: data.investmentType?.trim(),
        applicationNotes: data.applicationNotes?.trim(),
        updatedAt: new Date(),
      };
      const context = contextFrom(res);
      await db.transaction(async (tx) => {
        await tx.update(franchiseApplicationsTable)
          .set(changes)
          .where(eq(franchiseApplicationsTable.id, before.id));
        await recordFranchiseAudit(tx, context, "update", "franchise_application", before.id, data.partnerId ?? before.partnerId, {
          status: before.status,
          applicantType: before.applicantType,
          investmentType: before.investmentType,
          plannedLocationCount: before.plannedLocationCount,
          provinceId: before.provinceId,
        }, {
          status: before.status,
          applicantType: data.applicantType ?? before.applicantType,
          investmentType: data.investmentType?.trim() ?? before.investmentType,
          plannedLocationCount: data.plannedLocationCount ?? before.plannedLocationCount,
          provinceId: data.provinceId === undefined ? before.provinceId : data.provinceId,
        });
      });
      res.json(await loadApplicationResponse(before.id));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/franchise/applications/:id/transition",
  requirePermission("franchise.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = TransitionFranchiseApplicationParams.safeParse(req.params);
      const parsed = TransitionFranchiseApplicationBody.safeParse(req.body);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [before] = await db.select().from(franchiseApplicationsTable)
        .where(eq(franchiseApplicationsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Application not found." });
        return;
      }
      const nextStatus = parsed.data.status as FranchiseApplicationStatus;
      if (!canTransitionFranchiseApplication(before.status as FranchiseApplicationStatus, nextStatus)) {
        res.status(409).json({ error: `Cannot move an application from ${before.status} to ${nextStatus}.` });
        return;
      }
      const reviewNotes = parsed.data.reviewNotes?.trim() ?? before.reviewNotes;
      if (["needs_information", "rejected"].includes(nextStatus) && reviewNotes.length < 3) {
        res.status(400).json({ error: "Add a short explanation before requesting information or rejecting." });
        return;
      }
      const requestedPartnerId = parsed.data.partnerId === undefined ? before.partnerId : parsed.data.partnerId;
      if (requestedPartnerId && !(await partnerIsAvailable(requestedPartnerId))) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      const context = contextFrom(res);
      await db.transaction(async (tx) => {
        await tx.update(franchiseApplicationsTable).set({
          status: nextStatus,
          partnerId: requestedPartnerId ?? null,
          reviewNotes,
          submittedAt: nextStatus === "submitted" ? new Date() : before.submittedAt,
          reviewedAt: nextStatus === "submitted" ? before.reviewedAt : new Date(),
          reviewedBy: nextStatus === "submitted" ? before.reviewedBy : context.user.id,
          updatedAt: new Date(),
        }).where(eq(franchiseApplicationsTable.id, before.id));
        await recordFranchiseAudit(tx, context, "transition", "franchise_application", before.id, requestedPartnerId ?? before.partnerId, {
          status: before.status,
          partnerId: before.partnerId,
        }, {
          status: nextStatus,
          partnerId: requestedPartnerId ?? null,
          reviewNotesUpdated: parsed.data.reviewNotes !== undefined,
        });
      });
      res.json(await loadApplicationResponse(before.id));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/franchise/partners/:partnerId",
  requirePermission("franchise.read"),
  async (req, res, next): Promise<void> => {
    try {
      const params = GetFranchisePartnerProfileParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = contextFrom(res);
      if (!(await partnerIsVisible(context, params.data.partnerId))) {
        res.status(403).json({ error: "Partner is outside the user's assigned scope." });
        return;
      }
      const [partner] = await db.select().from(partnersTable)
        .where(eq(partnersTable.id, params.data.partnerId)).limit(1);
      if (!partner) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      const [applications, contracts, territories, history] = await Promise.all([
        db.select({
          application: franchiseApplicationsTable,
          partnerName: partnersTable.partnerName,
          provinceName: provincesTable.provinceName,
          reviewerName: appUsersTable.displayName,
        })
          .from(franchiseApplicationsTable)
          .leftJoin(partnersTable, eq(franchiseApplicationsTable.partnerId, partnersTable.id))
          .leftJoin(provincesTable, eq(franchiseApplicationsTable.provinceId, provincesTable.id))
          .leftJoin(appUsersTable, eq(franchiseApplicationsTable.reviewedBy, appUsersTable.id))
          .where(eq(franchiseApplicationsTable.partnerId, partner.id))
          .orderBy(desc(franchiseApplicationsTable.createdAt)),
        db.select().from(franchiseContractsTable)
          .where(eq(franchiseContractsTable.partnerId, partner.id))
          .orderBy(desc(franchiseContractsTable.effectiveFrom), desc(franchiseContractsTable.createdAt)),
        db.select({
          territory: franchiseTerritoriesTable,
          provinceName: provincesTable.provinceName,
          districtName: districtsTable.districtName,
          wardName: wardsTable.wardName,
        })
          .from(franchiseTerritoriesTable)
          .innerJoin(provincesTable, eq(franchiseTerritoriesTable.provinceId, provincesTable.id))
          .leftJoin(districtsTable, eq(franchiseTerritoriesTable.districtId, districtsTable.id))
          .leftJoin(wardsTable, eq(franchiseTerritoriesTable.wardId, wardsTable.id))
          .where(eq(franchiseTerritoriesTable.partnerId, partner.id))
          .orderBy(desc(franchiseTerritoriesTable.effectiveFrom)),
        db.select({
          id: auditLogsTable.id,
          action: auditLogsTable.action,
          entityType: auditLogsTable.entityType,
          entityId: auditLogsTable.entityId,
          actorName: appUsersTable.displayName,
          beforeData: auditLogsTable.beforeData,
          afterData: auditLogsTable.afterData,
          createdAt: auditLogsTable.createdAt,
        })
          .from(auditLogsTable)
          .leftJoin(appUsersTable, eq(auditLogsTable.userId, appUsersTable.id))
          .where(and(
            eq(auditLogsTable.module, "franchise"),
            eq(auditLogsTable.partnerId, partner.id),
          ))
          .orderBy(desc(auditLogsTable.createdAt))
          .limit(50),
      ]);
      res.json(GetFranchisePartnerProfileResponse.parse({
        partner,
        applications: applications.map(({ application, partnerName, provinceName, reviewerName }) => ({
          ...application,
          partnerName,
          provinceName,
          reviewerName: reviewerName?.trim() || null,
        })),
        contracts: contracts.map((contract) => parseContract(contract)),
        territories: territories.map(({ territory, provinceName, districtName, wardName }) =>
          parseTerritory({ ...territory, provinceName, districtName, wardName })),
        history: history.map((event) => ({
          ...event,
          actorName: event.actorName?.trim() || "Tài khoản đã ngừng hoạt động",
        })),
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/franchise/partners/:partnerId/contracts",
  requirePermission("franchise.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = CreateFranchiseContractParams.safeParse(req.params);
      const parsed = CreateFranchiseContractBody.safeParse(req.body);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const partnerId = params.data.partnerId;
      if (!(await partnerIsAvailable(partnerId))) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      const data = parsed.data;
      if (!isCalendarDateRangeValid(data.effectiveFrom, data.effectiveTo)) {
        res.status(400).json({ error: "Contract effective dates are invalid or out of order." });
        return;
      }
      if (data.renewalAt && !isCalendarDateRangeValid(data.effectiveFrom, data.renewalAt)) {
        res.status(400).json({ error: "Renewal date must be a valid calendar date on or after the contract start." });
        return;
      }
      if (data.applicationId) {
        const [application] = await db.select({
          id: franchiseApplicationsTable.id,
          partnerId: franchiseApplicationsTable.partnerId,
          status: franchiseApplicationsTable.status,
        }).from(franchiseApplicationsTable)
          .where(eq(franchiseApplicationsTable.id, data.applicationId)).limit(1);
        if (!application || application.partnerId !== partnerId || application.status !== "approved") {
          res.status(404).json({ error: "An approved application for this partner was not found." });
          return;
        }
      }
      const context = contextFrom(res);
      try {
        const [contract] = await db.transaction(async (tx) => {
          const [created] = await tx.insert(franchiseContractsTable).values({
            partnerId,
            applicationId: data.applicationId ?? null,
            contractNumber: data.contractNumber.trim(),
            contractType: data.contractType,
            status: data.status,
            effectiveFrom: data.effectiveFrom,
            effectiveTo: data.effectiveTo ?? null,
            renewalAt: data.renewalAt ?? null,
            committedLocationCount: data.committedLocationCount ?? 0,
            developmentRights: data.developmentRights?.trim() ?? "",
            termsSummary: data.termsSummary?.trim() ?? "",
            documentLabel: data.documentLabel?.trim() ?? "",
            documentReference: data.documentReference?.trim() ?? "",
            createdBy: context.user.id,
            updatedBy: context.user.id,
          }).returning();
          await recordFranchiseAudit(tx, context, "create", "franchise_contract", created.id, partnerId, null, {
            contractNumber: created.contractNumber,
            contractType: created.contractType,
            status: created.status,
            effectiveFrom: created.effectiveFrom,
            effectiveTo: created.effectiveTo,
            renewalAt: created.renewalAt,
            committedLocationCount: created.committedLocationCount,
            developmentRightsUpdated: Boolean(created.developmentRights),
            documentReferenceUpdated: Boolean(created.documentReference),
          });
          return [created];
        });
        res.status(201).json(parseContract(contract!));
      } catch (error) {
        if (hasUniqueViolation(error)) {
          res.status(409).json({ error: "Contract number already exists." });
          return;
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/franchise/contracts/:id",
  requirePermission("franchise.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateFranchiseContractParams.safeParse(req.params);
      const parsed = UpdateFranchiseContractBody.safeParse(req.body);
      if (!params.success || !parsed.success || !Object.keys(parsed.data ?? {}).length) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(franchiseContractsTable)
        .where(eq(franchiseContractsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Contract not found." });
        return;
      }
      const data = parsed.data;
      const effectiveFrom = data.effectiveFrom ?? before.effectiveFrom;
      const effectiveTo = data.effectiveTo === undefined ? before.effectiveTo : data.effectiveTo;
      const renewalAt = data.renewalAt === undefined ? before.renewalAt : data.renewalAt;
      if (!isCalendarDateRangeValid(effectiveFrom, effectiveTo)) {
        res.status(400).json({ error: "Contract effective dates are invalid or out of order." });
        return;
      }
      if (renewalAt && !isCalendarDateRangeValid(effectiveFrom, renewalAt)) {
        res.status(400).json({ error: "Renewal date must be a valid calendar date on or after the contract start." });
        return;
      }
      const changes = { ...data, contractNumber: data.contractNumber?.trim(), developmentRights: data.developmentRights?.trim(), termsSummary: data.termsSummary?.trim(), documentLabel: data.documentLabel?.trim(), documentReference: data.documentReference?.trim(), updatedBy: contextFrom(res).user.id, updatedAt: new Date() };
      try {
        const [updated] = await db.transaction(async (tx) => {
          const [saved] = await tx.update(franchiseContractsTable)
            .set(changes)
            .where(eq(franchiseContractsTable.id, before.id))
            .returning();
          await recordFranchiseAudit(tx, contextFrom(res), "update", "franchise_contract", before.id, before.partnerId, {
            contractNumber: before.contractNumber,
            contractType: before.contractType,
            status: before.status,
            effectiveFrom: before.effectiveFrom,
            effectiveTo: before.effectiveTo,
            renewalAt: before.renewalAt,
            committedLocationCount: before.committedLocationCount,
            developmentRightsUpdated: Boolean(before.developmentRights),
            documentReferenceUpdated: Boolean(before.documentReference),
          }, {
            contractNumber: saved.contractNumber,
            contractType: saved.contractType,
            status: saved.status,
            effectiveFrom: saved.effectiveFrom,
            effectiveTo: saved.effectiveTo,
            renewalAt: saved.renewalAt,
            committedLocationCount: saved.committedLocationCount,
            developmentRightsUpdated: Boolean(saved.developmentRights),
            documentReferenceUpdated: Boolean(saved.documentReference),
          });
          return [saved];
        });
        res.json(parseContract(updated!));
      } catch (error) {
        if (hasUniqueViolation(error)) {
          res.status(409).json({ error: "Contract number already exists." });
          return;
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/franchise/territory-conflicts",
  requirePermission("franchise.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CheckFranchiseTerritoryConflictsBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const input = parsed.data;
      if (!isCalendarDateRangeValid(input.effectiveFrom, input.effectiveTo)) {
        res.status(400).json({ error: "Territory effective dates are invalid or out of order." });
        return;
      }
      const geography = await validateTerritoryGeography(input);
      if ("error" in geography) {
        res.status(400).json({ error: geography.error });
        return;
      }
      if (input.territoryId) {
        const [territory] = await db.select({ id: franchiseTerritoriesTable.id })
          .from(franchiseTerritoriesTable)
          .where(and(
            eq(franchiseTerritoriesTable.id, input.territoryId),
            eq(franchiseTerritoriesTable.partnerId, input.partnerId),
          ))
          .limit(1);
        if (!territory) {
          res.status(404).json({ error: "The territory being edited was not found for this partner." });
          return;
        }
      }
      const contract = await contractForPartner(input.contractId, input.partnerId);
      if (!contract || ["terminated", "expired"].includes(contract.status)) {
        res.status(404).json({ error: "An available contract for this partner was not found." });
        return;
      }
      const conflicts = await findTerritoryConflicts(input, db);
      res.json(CheckFranchiseTerritoryConflictsResponse.parse({ conflicts }));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/franchise/partners/:partnerId/territories",
  requirePermission("franchise.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = CreateFranchiseTerritoryParams.safeParse(req.params);
      const parsed = CreateFranchiseTerritoryBody.safeParse(req.body);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const partnerId = params.data.partnerId;
      if (!(await partnerIsAvailable(partnerId))) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      const input = { ...parsed.data, partnerId };
      if (!isCalendarDateRangeValid(input.effectiveFrom, input.effectiveTo)) {
        res.status(400).json({ error: "Territory effective dates are invalid or out of order." });
        return;
      }
      const geography = await validateTerritoryGeography(input);
      if ("error" in geography) {
        res.status(400).json({ error: geography.error });
        return;
      }
      const contract = await contractForPartner(input.contractId, partnerId);
      if (!contract || ["terminated", "expired"].includes(contract.status)) {
        res.status(404).json({ error: "An available contract for this partner was not found." });
        return;
      }
      const context = contextFrom(res);
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.provinceId}))`);
        const conflicts = await findTerritoryConflicts(input, tx);
        if (conflicts.length && !input.acknowledgeConflicts) {
          return { conflicts };
        }
        const [created] = await tx.insert(franchiseTerritoriesTable).values({
          partnerId,
          contractId: input.contractId,
          scopeLevel: input.scopeLevel,
          provinceId: input.provinceId,
          districtId: input.districtId ?? null,
          wardId: input.wardId ?? null,
          territoryMode: input.territoryMode,
          status: input.status ?? "active",
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo ?? null,
          createdBy: context.user.id,
          updatedBy: context.user.id,
        }).returning();
        await recordFranchiseAudit(tx, context, "create", "franchise_territory", created.id, partnerId, null, {
          ...territoryAuditSnapshot(created),
          acknowledgedConflictIds: input.acknowledgeConflicts ? conflicts.map((conflict) => conflict.id) : [],
        });
        return { territory: created };
      });
      if ("conflicts" in result) {
        res.status(409).json({ error: "Review overlapping territory rights before saving.", conflicts: result.conflicts });
        return;
      }
      const territory = result.territory;
      res.status(201).json(UpdateFranchiseTerritoryResponse.parse({
        ...territory,
        ...geography,
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/franchise/territories/:id",
  requirePermission("franchise.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateFranchiseTerritoryParams.safeParse(req.params);
      const parsed = UpdateFranchiseTerritoryBody.safeParse(req.body);
      if (!params.success || !parsed.success || !Object.keys(parsed.data ?? {}).length) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(franchiseTerritoriesTable)
        .where(eq(franchiseTerritoriesTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Territory not found." });
        return;
      }
      const data = parsed.data;
      const input = {
        partnerId: before.partnerId,
        contractId: data.contractId ?? before.contractId,
        scopeLevel: data.scopeLevel ?? before.scopeLevel as "province" | "district" | "ward",
        provinceId: data.provinceId ?? before.provinceId,
        districtId: data.districtId === undefined ? before.districtId : data.districtId,
        wardId: data.wardId === undefined ? before.wardId : data.wardId,
        territoryMode: data.territoryMode ?? before.territoryMode,
        status: data.status ?? before.status,
        effectiveFrom: data.effectiveFrom ?? before.effectiveFrom,
        effectiveTo: data.effectiveTo === undefined ? before.effectiveTo : data.effectiveTo,
        territoryId: before.id,
      };
      if (!isCalendarDateRangeValid(input.effectiveFrom, input.effectiveTo)) {
        res.status(400).json({ error: "Territory effective dates are invalid or out of order." });
        return;
      }
      const geography = await validateTerritoryGeography(input);
      if ("error" in geography) {
        res.status(400).json({ error: geography.error });
        return;
      }
      const contract = await contractForPartner(input.contractId, before.partnerId);
      if (!contract || ["terminated", "expired"].includes(contract.status)) {
        res.status(404).json({ error: "An available contract for this partner was not found." });
        return;
      }
      const context = contextFrom(res);
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.provinceId}))`);
        const conflicts = await findTerritoryConflicts(input, tx);
        if (conflicts.length && !data.acknowledgeConflicts) {
          return { conflicts };
        }
        const [saved] = await tx.update(franchiseTerritoriesTable).set({
          contractId: input.contractId,
          scopeLevel: input.scopeLevel,
          provinceId: input.provinceId,
          districtId: input.districtId,
          wardId: input.wardId,
          territoryMode: input.territoryMode,
          status: input.status,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo,
          updatedBy: context.user.id,
          updatedAt: new Date(),
        }).where(eq(franchiseTerritoriesTable.id, before.id)).returning();
        await recordFranchiseAudit(tx, context, "update", "franchise_territory", before.id, before.partnerId,
          territoryAuditSnapshot(before),
          {
            ...territoryAuditSnapshot(saved),
            acknowledgedConflictIds: data.acknowledgeConflicts ? conflicts.map((conflict) => conflict.id) : [],
          },
        );
        return { territory: saved };
      });
      if ("conflicts" in result) {
        res.status(409).json({ error: "Review overlapping territory rights before saving.", conflicts: result.conflicts });
        return;
      }
      const updated = result.territory;
      res.json(UpdateFranchiseTerritoryResponse.parse({ ...updated, ...geography }));
    } catch (error) {
      next(error);
    }
  },
);

export default router;
