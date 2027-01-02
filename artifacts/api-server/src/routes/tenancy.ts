import { siteLaunchState } from "../lib/siteLaunchApproval";
import { currentGeneration, StationResourceError } from "../lib/stationResources";
import { Router, type IRouter, type RequestHandler } from "express";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, ne, lte, or, sql, type SQL } from "drizzle-orm";
import {
  CreateBrandBody,
  CreateLocationBody,
  CreateOrganizationBody,
  CreatePartnerBody,
  CreateProvinceBody,
  CreateRegionBody,
  ListBrandsResponse,
  ListAuditLogsQueryParams,
  ListLocationsResponse,
  ListOrganizationsResponse,
  ListPartnersResponse,
  GetPartner360Params,
  GetPartner360Response,
  GetPartnerWashSite360Params,
  GetPartnerWashSite360Response,
  ListPartnerServiceHistoryQueryParams,
  ListPartnerServiceHistoryResponse,
  ListProvincesQueryParams,
  ListProvincesResponse,
  ListRegionsResponse,
  SyncLegacyBranchesResponse,
  UpdateBrandBody,
  UpdateBrandParams,
  UpdateBrandResponse,
  UpdateLocationBody,
  UpdateLocationParams,
  UpdateLocationResponse,
  UpdateOrganizationBody,
  UpdateOrganizationParams,
  UpdateOrganizationResponse,
  UpdatePartnerBody,
  UpdatePartnerParams,
  UpdatePartnerResponse,
  UpdateProvinceBody,
  UpdateProvinceParams,
  UpdateProvinceResponse,
  UpdateRegionBody,
  UpdateRegionParams,
  UpdateRegionResponse,
} from "@workspace/api-zod";
import {
  appUsersTable,
  brandsTable,
  branchesTable,
  businessModelsTable,
  countriesTable,
  districtsTable,
  db,
  auditLogsTable,
  locationBaysTable,
  locationServiceAssignmentsTable,
  locationStatusHistoriesTable,
  locationsTable,
  locationWashModelsTable,
  type LocationDevelopmentProfile,
  organizationsTable,
  organizationTypesTable,
  partnerBrandsTable,
  partnersTable,
  platformWashModelsTable,
  partnerTypesTable,
  provincesTable,
  regionsTable,
  serviceCatalogItemsTable,
  siteSetupProgressTable,
  usersTable,
  vehiclesTable,
  washModelsTable,
  washVisitsTable,
  wardsTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { isGoogleMapsUrl } from "../lib/googleMapsUrlPolicy";
import { isCoordinatePairComplete, isValidContactEmail } from "../lib/siteMasterPolicy";

const router: IRouter = Router();
const requireLocationDevelopmentProfileSchema: RequestHandler = async (_req, res, next) => {
  try {
    const result = await db.execute(sql`
      select exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'locations'
          and column_name = 'development_profile'
      ) as ready
    `);
    if (!(result.rows[0] as { ready?: boolean })?.ready) {
      res.status(503).json({
        error: "Site Master mới đang chờ migration database development.",
        code: "schema_not_ready",
      });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
};

const defaultLocationDevelopmentProfile: LocationDevelopmentProfile = {
  englishName: "",
  siteType: "",
  siteCategory: "",
  timezone: "Asia/Ho_Chi_Minh",
  expectedStaffCount: null,
  contacts: [],
  holidaySchedule: [],
  managementNotes: "",
};

function validateLocationDevelopmentProfile(profile?: LocationDevelopmentProfile): string | null {
  if (!profile) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: profile.timezone }).format(new Date());
  } catch {
    return "Múi giờ không hợp lệ.";
  }
  if (profile.contacts.some((contact) => !isValidContactEmail(contact.email))) {
    return "Email của người liên hệ bổ sung không hợp lệ.";
  }
  for (const holiday of profile.holidaySchedule) {
    const parsedDate = new Date(`${holiday.date}T00:00:00.000Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== holiday.date) {
      return "Ngày nghỉ hoặc lịch đặc biệt không hợp lệ.";
    }
    if (!holiday.isClosed && (!holiday.opensAt || !holiday.closesAt || holiday.opensAt === holiday.closesAt)) {
      return "Lịch mở cửa đặc biệt cần có giờ mở và giờ đóng khác nhau.";
    }
    if (holiday.isClosed && (holiday.opensAt || holiday.closesAt)) {
      return "Ngày đóng cửa không được kèm giờ hoạt động.";
    }
  }
  return null;
}

export async function scopedPartnerIds(context: AccessContext) {
  if (context.isPlatformAdmin) return null;
  const ids = new Set<string>();
  for (const scope of context.scopes) {
    if (!scope.scopeId) continue;
    if (scope.scopeType === "PARTNER") ids.add(scope.scopeId);
    if (scope.scopeType === "ORGANIZATION") {
      const rows = await db.select({ id: partnersTable.id }).from(partnersTable)
        .where(eq(partnersTable.organizationId, scope.scopeId));
      rows.forEach((row) => ids.add(row.id));
    }
    if (scope.scopeType === "LOCATION") {
      const [location] = await db.select({ partnerId: locationsTable.partnerId }).from(locationsTable)
        .where(eq(locationsTable.id, scope.scopeId)).limit(1);
      if (location?.partnerId) ids.add(location.partnerId);
    }
    if (scope.scopeType === "BRAND") {
      const [brandPartners, brandLocations] = await Promise.all([
        db.select({ partnerId: partnerBrandsTable.partnerId }).from(partnerBrandsTable)
          .where(eq(partnerBrandsTable.brandId, scope.scopeId)),
        db.select({ partnerId: locationsTable.partnerId }).from(locationsTable)
          .where(and(eq(locationsTable.brandId, scope.scopeId), isNotNull(locationsTable.partnerId))),
      ]);
      brandPartners.forEach((row) => ids.add(row.partnerId));
      brandLocations.forEach((row) => { if (row.partnerId) ids.add(row.partnerId); });
    }
  }
  return [...ids];
}

export async function visibleLocations(context: AccessContext, locationId?: string) {
  if (context.isPlatformAdmin) {
    return locationId
      ? db.select().from(locationsTable).where(eq(locationsTable.id, locationId))
      : db.select().from(locationsTable);
  }
  const conditions = context.scopes.flatMap((scope) => {
    if (!scope.scopeId) return [];
    switch (scope.scopeType) {
      case "LOCATION":
        return [eq(locationsTable.id, scope.scopeId)];
      case "PARTNER":
        return [eq(locationsTable.partnerId, scope.scopeId)];
      case "BRAND":
        return [eq(locationsTable.brandId, scope.scopeId)];
      case "ORGANIZATION":
        return [eq(partnersTable.organizationId, scope.scopeId)];
      default:
        return [];
    }
  });
  if (!conditions.length) return [];
  const scopeCondition = or(...conditions);
  return db.select({ location: locationsTable })
    .from(locationsTable)
    .leftJoin(partnersTable, eq(locationsTable.partnerId, partnersTable.id))
    .where(locationId
      ? and(scopeCondition, eq(locationsTable.id, locationId))
      : scopeCondition)
    .then((rows) => rows.map((row) => row.location));
}

async function visibleBrands(context: AccessContext) {
  if (context.isPlatformAdmin) return db.select().from(brandsTable);
  const brandIds = new Set<string>();
  for (const scope of context.scopes) {
    if (!scope.scopeId) continue;
    if (scope.scopeType === "BRAND") {
      brandIds.add(scope.scopeId);
      continue;
    }
    if (scope.scopeType === "LOCATION") {
      const [location] = await db.select({ brandId: locationsTable.brandId }).from(locationsTable)
        .where(eq(locationsTable.id, scope.scopeId)).limit(1);
      if (location?.brandId) brandIds.add(location.brandId);
      continue;
    }

    let partnerIds: string[] = [];
    if (scope.scopeType === "PARTNER") partnerIds = [scope.scopeId];
    if (scope.scopeType === "ORGANIZATION") {
      const rows = await db.select({ id: partnersTable.id }).from(partnersTable)
        .where(eq(partnersTable.organizationId, scope.scopeId));
      partnerIds = rows.map((row) => row.id);
    }
    if (!partnerIds.length) continue;
    const [brandLinks, locationBrands] = await Promise.all([
      db.select({ brandId: partnerBrandsTable.brandId }).from(partnerBrandsTable)
        .where(inArray(partnerBrandsTable.partnerId, partnerIds)),
      db.select({ brandId: locationsTable.brandId }).from(locationsTable)
        .where(and(inArray(locationsTable.partnerId, partnerIds), isNotNull(locationsTable.brandId))),
    ]);
    brandLinks.forEach((row) => brandIds.add(row.brandId));
    locationBrands.forEach((row) => { if (row.brandId) brandIds.add(row.brandId); });
  }
  if (!brandIds.size) return [];
  return db.select().from(brandsTable).where(inArray(brandsTable.id, [...brandIds]));
}

function hasWritableScope(context: AccessContext, scopeType: string, scopeId: string) {
  return context.scopes.some((scope) =>
    scope.scopeType === scopeType &&
    scope.scopeId === scopeId &&
    ["MANAGE", "ADMIN"].includes(scope.accessLevel.toUpperCase()),
  );
}

export async function canManagePartnerProfile(context: AccessContext, partnerId: string) {
  if (context.isPlatformAdmin) return true;
  const [partner] = await db
    .select({ organizationId: partnersTable.organizationId })
    .from(partnersTable)
    .where(eq(partnersTable.id, partnerId))
    .limit(1);
  if (!partner) return false;
  return hasWritableScope(context, "PARTNER", partnerId) ||
    hasWritableScope(context, "ORGANIZATION", partner.organizationId);
}

export async function canManageLocation(context: AccessContext, location: {
  id: string;
  partnerId: string | null;
  brandId: string | null;
}) {
  if (context.isPlatformAdmin) return true;
  const partner = location.partnerId
    ? await db.select({ organizationId: partnersTable.organizationId })
      .from(partnersTable)
      .where(eq(partnersTable.id, location.partnerId))
      .limit(1)
      .then((rows) => rows[0])
    : undefined;
  return hasWritableScope(context, "LOCATION", location.id) ||
    Boolean(location.partnerId && hasWritableScope(context, "PARTNER", location.partnerId)) ||
    Boolean(partner && hasWritableScope(context, "ORGANIZATION", partner.organizationId)) ||
    Boolean(location.brandId && hasWritableScope(context, "BRAND", location.brandId));
}

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The station and partner a change belongs to, so that partners can read the log of their own records. */
async function auditOwner(entityId: string, data: Record<string, unknown>) {
  const ids = (values: unknown[]) => values.filter((value): value is string => typeof value === "string" && uuidPattern.test(value));
  const locationIds = ids([data.locationId, data.siteId, entityId]);
  const [location] = locationIds.length
    ? await db.select({ id: locationsTable.id, partnerId: locationsTable.partnerId }).from(locationsTable)
      .where(inArray(locationsTable.id, locationIds)).limit(1)
    : [];
  if (location) return { locationId: location.id, partnerId: location.partnerId };
  const partnerIds = ids([data.partnerId, entityId]);
  const [partner] = partnerIds.length
    ? await db.select({ id: partnersTable.id }).from(partnersTable).where(inArray(partnersTable.id, partnerIds)).limit(1)
    : [];
  return { locationId: null, partnerId: partner?.id ?? null };
}

/** Log records a caller may read: everything for the platform, otherwise only records of the caller's own partners. */
async function auditScope(context: AccessContext) {
  if (context.isPlatformAdmin) return undefined;
  const scopeIds = (type: string) => context.scopes.flatMap((scope) => (scope.scopeType === type && scope.scopeId ? [scope.scopeId] : []));
  const partnerIds = scopeIds("PARTNER");
  const organizationIds = scopeIds("ORGANIZATION");
  if (organizationIds.length) {
    const rows = await db.select({ id: partnersTable.id }).from(partnersTable).where(inArray(partnersTable.organizationId, organizationIds));
    partnerIds.push(...rows.map((row) => row.id));
  }
  if (!partnerIds.length) return sql`false`;
  const locations = await db.select({ id: locationsTable.id }).from(locationsTable).where(inArray(locationsTable.partnerId, partnerIds));
  const locationIds = locations.map((row) => row.id);
  // Older records name their station or partner only in entity_id.
  return or(
    inArray(auditLogsTable.partnerId, partnerIds),
    // A station that changed hands keeps its earlier history with the earlier partner.
    and(isNull(auditLogsTable.partnerId), or(
      inArray(auditLogsTable.entityId, [...partnerIds, ...locationIds]),
      ...(locationIds.length ? [inArray(auditLogsTable.locationId, locationIds)] : []),
    )),
  )!;
}

export async function recordTenancyAudit(
  context: AccessContext,
  action: string,
  entityType: string,
  entityId: string,
  afterData: Record<string, unknown>,
  beforeData: Record<string, unknown> | null = null,
) {
  const partnerRole = context.roles.find((role) =>
    role.startsWith("partner_") || role === "organization_admin" || role === "brand_manager");
  await db.insert(auditLogsTable).values({
    userId: context.user.id,
    portalType: context.isPlatformAdmin ? "super_admin" : partnerRole ? "partner" : "staff",
    ...await auditOwner(entityId, afterData),
    action,
    module: "tenancy",
    entityType,
    entityId,
    beforeData,
    afterData,
  });
}

function redactAuditValue(value: unknown, depth = 0, entityType = ""): unknown {
  if (value === null || typeof value !== "object" || depth > 5) return value;
  if (Array.isArray(value)) return value.map((item) => redactAuditValue(item, depth + 1, entityType));
  const privateField = /password|token|secret|authorization|credential|email|phone|mobile|address|tax.?code|card.?number|bank.?account|license.?plate/i;
  const personalNameField = /^(?:name|fullName|firstName|lastName)$/i;
  const containsPersonName = /(customer|user|vehicle|staff|contact)/i.test(entityType);
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, fieldValue]) => [
      key,
      privateField.test(key) || (containsPersonName && personalNameField.test(key))
        ? "[Đã ẩn]"
        : redactAuditValue(fieldValue, depth + 1, entityType),
    ]),
  );
}

async function validateLocationGeography(
  provinceId: string | null | undefined,
  districtId: string | null | undefined,
  wardId: string | null | undefined,
) {
  if (!provinceId && (districtId || wardId)) {
    return "Select a province before assigning a district or ward.";
  }
  if (!districtId && wardId) {
    return "Select a district before assigning a ward.";
  }
  if (provinceId) {
    const [province] = await db.select({ id: provincesTable.id })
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
    if (!province) return "Active country, region, and province were not found.";
  }
  if (districtId) {
    const [district] = await db.select({ id: districtsTable.id })
      .from(districtsTable)
      .innerJoin(provincesTable, eq(districtsTable.provinceId, provincesTable.id))
      .where(and(
        eq(districtsTable.id, districtId),
        eq(districtsTable.provinceId, provinceId!),
        eq(districtsTable.status, "active"),
        eq(provincesTable.status, "active"),
      ))
      .limit(1);
    if (!district) return "The selected district does not belong to the selected province.";
  }
  if (wardId) {
    const [ward] = await db.select({ id: wardsTable.id })
      .from(wardsTable)
      .innerJoin(districtsTable, eq(wardsTable.districtId, districtsTable.id))
      .where(and(
        eq(wardsTable.id, wardId),
        eq(wardsTable.districtId, districtId!),
        eq(wardsTable.status, "active"),
        eq(districtsTable.status, "active"),
      ))
      .limit(1);
    if (!ward) return "The selected ward does not belong to the selected district.";
  }
  return null;
}

async function organizationTypeError(code: string | null | undefined) {
  if (!code) return null;
  const [type] = await db.select({ code: organizationTypesTable.code }).from(organizationTypesTable)
    .where(and(eq(organizationTypesTable.code, code), eq(organizationTypesTable.status, "active"))).limit(1);
  return type ? null : "Loại tổ chức không tồn tại hoặc đã ngừng dùng.";
}

/** An organization has one business model, and its partners have the partner type of that model. */
async function organizationModelError(code: string | null | undefined, organizationId?: string) {
  if (!code) return null;
  const [model] = await db.select().from(businessModelsTable)
    .where(and(eq(businessModelsTable.code, code), eq(businessModelsTable.status, "active"))).limit(1);
  if (!model) return "Mô hình kinh doanh không tồn tại hoặc đã ngừng dùng.";
  if (!organizationId) return null;
  const others = await db.select({ name: partnersTable.partnerName }).from(partnersTable).where(and(
    eq(partnersTable.organizationId, organizationId), isNotNull(partnersTable.partnerTypeCode),
    ne(partnersTable.partnerTypeCode, model.partnerTypeCode),
  )).limit(3);
  return others.length ? `Tổ chức đang có đối tác thuộc mô hình khác: ${others.map((row) => row.name).join(", ")}.` : null;
}

async function partnerModelError(organizationId: string, partnerTypeCode: string | null | undefined) {
  if (!partnerTypeCode) return null;
  const [model] = await db.select({ name: businessModelsTable.name, partnerTypeCode: businessModelsTable.partnerTypeCode })
    .from(organizationsTable)
    .innerJoin(businessModelsTable, eq(businessModelsTable.code, organizationsTable.businessModelCode))
    .where(eq(organizationsTable.id, organizationId)).limit(1);
  return model && model.partnerTypeCode !== partnerTypeCode
    ? `Tổ chức đã chọn theo mô hình "${model.name}", đối tác cần cùng mô hình đó.` : null;
}

async function organizationTaxCodeTaken(taxCode: string | null | undefined, organizationId?: string) {
  if (!taxCode) return false;
  const [existing] = await db.select({ id: organizationsTable.id }).from(organizationsTable)
    .where(eq(organizationsTable.taxCode, taxCode)).limit(1);
  return Boolean(existing && existing.id !== organizationId);
}

const organizationAudit = (row: typeof organizationsTable.$inferSelect) => ({
  organizationCode: row.organizationCode, organizationName: row.organizationName, organizationTypeCode: row.organizationTypeCode,
  businessModelCode: row.businessModelCode, taxCode: row.taxCode, legalRepresentative: row.legalRepresentative,
  contactName: row.contactName, contactPhone: row.contactPhone, contactEmail: row.contactEmail, address: row.address, status: row.status,
});

router.get(
  "/v1/audit-logs",
  requirePermission("audit.read"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ListAuditLogsQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const { q, module: moduleName, action, entityType, userId, from, to, limit, offset } = parsed.data;
      if (from && to && from > to) {
        res.status(400).json({ error: "The start date must be on or before the end date." });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const conditions: SQL[] = [];
      const scope = await auditScope(context);
      if (scope) conditions.push(scope);
      if (moduleName) conditions.push(eq(auditLogsTable.module, moduleName));
      if (entityType) conditions.push(eq(auditLogsTable.entityType, entityType));
      if (userId) conditions.push(eq(auditLogsTable.userId, userId));
      // Partners see platform staff without a name, so they cannot search for one either.
      if (userId && !context.isPlatformAdmin) conditions.push(ne(auditLogsTable.portalType, "super_admin"));
      if (action) conditions.push(eq(auditLogsTable.action, action));
      if (from) conditions.push(gte(auditLogsTable.createdAt, new Date(`${from}T00:00:00.000+07:00`)));
      if (to) {
        const until = new Date(`${to}T00:00:00.000+07:00`);
        until.setUTCDate(until.getUTCDate() + 1);
        conditions.push(lt(auditLogsTable.createdAt, until));
      }
      if (q?.trim()) {
        const pattern = `%${q.trim()}%`;
        conditions.push(or(
          context.isPlatformAdmin
            ? ilike(appUsersTable.displayName, pattern)
            : and(ne(auditLogsTable.portalType, "super_admin"), ilike(appUsersTable.displayName, pattern)),
          ilike(auditLogsTable.action, pattern),
          ilike(auditLogsTable.module, pattern),
          ilike(auditLogsTable.entityType, pattern),
          ilike(auditLogsTable.entityId, pattern),
        )!);
      }
      const where = conditions.length ? and(...conditions) : undefined;
      const [countResult, rows] = await Promise.all([
        db.select({ total: count() })
          .from(auditLogsTable)
          .leftJoin(appUsersTable, eq(auditLogsTable.userId, appUsersTable.id))
          .where(where),
        db.select({
          id: auditLogsTable.id,
          userId: auditLogsTable.userId,
          actorName: appUsersTable.displayName,
          portalType: auditLogsTable.portalType,
          action: auditLogsTable.action,
          module: auditLogsTable.module,
          entityType: auditLogsTable.entityType,
          entityId: auditLogsTable.entityId,
          beforeData: auditLogsTable.beforeData,
          afterData: auditLogsTable.afterData,
          createdAt: auditLogsTable.createdAt,
        })
          .from(auditLogsTable)
          .leftJoin(appUsersTable, eq(auditLogsTable.userId, appUsersTable.id))
          .where(where)
          .orderBy(desc(auditLogsTable.createdAt), desc(auditLogsTable.id))
          .limit(limit)
          .offset(offset),
      ]);
      res.json({
        items: rows.map((row) => ({
          ...row,
          ...(!context.isPlatformAdmin && row.portalType === "super_admin"
            ? { userId: null, actorName: "Quản trị nền tảng" }
            : { actorName: row.actorName?.trim() || "Tài khoản đã ngừng hoạt động" }),
          beforeData: redactAuditValue(row.beforeData, 0, row.entityType) as Record<string, unknown> | null,
          afterData: redactAuditValue(row.afterData, 0, row.entityType) as Record<string, unknown> | null,
        })),
        total: countResult[0]?.total ?? 0,
        limit,
        offset,
      });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/organizations",
  requirePermission("tenancy.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const context = res.locals.accessContext as AccessContext;
      if (context.isPlatformAdmin) {
        const rows = await db.select().from(organizationsTable);
        res.json(ListOrganizationsResponse.parse(rows));
        return;
      }
      const partnerIds = await scopedPartnerIds(context);
      if (!partnerIds?.length) {
        res.json([]);
        return;
      }
      const partnerRows = await db.select({ organizationId: partnersTable.organizationId })
        .from(partnersTable)
        .where(inArray(partnersTable.id, partnerIds));
      const organizationIds = [...new Set(partnerRows.map((row) => row.organizationId))];
      const rows = organizationIds.length
        ? await db.select().from(organizationsTable).where(inArray(organizationsTable.id, organizationIds))
        : [];
      res.json(ListOrganizationsResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/organizations",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateOrganizationBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const typeError = await organizationTypeError(parsed.data.organizationTypeCode);
      if (typeError) {
        res.status(400).json({ error: typeError });
        return;
      }
      const modelError = await organizationModelError(parsed.data.businessModelCode);
      if (modelError) {
        res.status(400).json({ error: modelError });
        return;
      }
      if (await organizationTaxCodeTaken(parsed.data.taxCode)) {
        res.status(409).json({ error: "Mã số thuế này đã thuộc tổ chức khác.", code: "DUPLICATE_TAX_CODE" });
        return;
      }
      const [organization] = await db.insert(organizationsTable).values(parsed.data).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "organization",
        organization.id,
        organizationAudit(organization),
      );
      res.status(201).json(organization);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/organizations/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateOrganizationParams.safeParse(req.params);
      const parsed = UpdateOrganizationBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(organizationsTable)
        .where(eq(organizationsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Organization not found." });
        return;
      }
      const typeError = parsed.data.organizationTypeCode === before.organizationTypeCode
        ? null
        : await organizationTypeError(parsed.data.organizationTypeCode);
      if (typeError) {
        res.status(400).json({ error: typeError });
        return;
      }
      if (parsed.data.businessModelCode !== before.businessModelCode) {
        const modelError = await organizationModelError(parsed.data.businessModelCode, before.id);
        if (modelError) {
          res.status(409).json({ error: modelError, code: "BUSINESS_MODEL_CONFLICT" });
          return;
        }
      }
      if (await organizationTaxCodeTaken(parsed.data.taxCode, before.id)) {
        res.status(409).json({ error: "Mã số thuế này đã thuộc tổ chức khác.", code: "DUPLICATE_TAX_CODE" });
        return;
      }
      const [organization] = await db.update(organizationsTable)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(organizationsTable.id, params.data.id))
        .returning();
      if (!organization) {
        res.status(404).json({ error: "Organization not found." });
        return;
      }
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "organization",
        organization.id,
        organizationAudit(organization),
        organizationAudit(before),
      );
      res.json(UpdateOrganizationResponse.parse(organization));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/partners",
  requirePermission("tenancy.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const context = res.locals.accessContext as AccessContext;
      const partnerIds = await scopedPartnerIds(context);
      const rows = partnerIds === null
        ? await db.select().from(partnersTable)
        : partnerIds.length
          ? await db.select().from(partnersTable).where(inArray(partnersTable.id, partnerIds))
          : [];
      res.json(ListPartnersResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/partners",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreatePartnerBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [organization] = await db.select({ id: organizationsTable.id }).from(organizationsTable)
        .where(eq(organizationsTable.id, parsed.data.organizationId)).limit(1);
      if (!organization) {
        res.status(404).json({ error: "Organization not found." });
        return;
      }
      if (parsed.data.taxCode) {
        const [existingTaxCode] = await db.select({ id: partnersTable.id }).from(partnersTable)
          .where(eq(partnersTable.taxCode, parsed.data.taxCode)).limit(1);
        if (existingTaxCode) {
          res.status(409).json({ error: "This partner tax code is already in use.", code: "DUPLICATE_TAX_CODE" });
          return;
        }
      }
      if (parsed.data.partnerTypeCode) {
        const [partnerType] = await db.select({ typeCode: partnerTypesTable.typeCode })
          .from(partnerTypesTable)
          .where(and(
            eq(partnerTypesTable.typeCode, parsed.data.partnerTypeCode),
            eq(partnerTypesTable.status, "active"),
          ))
          .limit(1);
        if (!partnerType) {
          res.status(400).json({ error: "Choose an active partner type." });
          return;
        }
      }
      const modelError = await partnerModelError(organization.id, parsed.data.partnerTypeCode);
      if (modelError) {
        res.status(409).json({ error: modelError, code: "BUSINESS_MODEL_CONFLICT" });
        return;
      }
      const [partner] = await db.insert(partnersTable).values({
        ...parsed.data,
        partnerCode: parsed.data.partnerCode.trim().toUpperCase(),
        partnerName: parsed.data.partnerName.trim(),
        legalEntityName: parsed.data.legalEntityName?.trim() ?? "",
        businessRegistrationNumber: parsed.data.businessRegistrationNumber?.trim() ?? "",
        registeredAddress: parsed.data.registeredAddress?.trim() ?? "",
        representativeName: parsed.data.representativeName?.trim() ?? "",
        representativeTitle: parsed.data.representativeTitle?.trim() ?? "",
        websiteUrl: parsed.data.websiteUrl?.trim() ?? "",
        settlementBankName: parsed.data.settlementBankName?.trim() ?? "",
        settlementAccountHolder: parsed.data.settlementAccountHolder?.trim() ?? "",
        settlementAccountLast4: parsed.data.settlementAccountLast4?.trim() ?? "",
        settlementBranch: parsed.data.settlementBranch?.trim() ?? "",
        onboardingStatus: "draft",
        onboardingReviewNote: "",
      }).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "partner",
        partner.id,
        { organizationId: partner.organizationId, partnerCode: partner.partnerCode, partnerName: partner.partnerName },
      );
      res.status(201).json(partner);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/partners/:id",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdatePartnerParams.safeParse(req.params);
      const parsed = UpdatePartnerBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }

      const context = res.locals.accessContext as AccessContext;
      const [before] = await db.select().from(partnersTable)
        .where(eq(partnersTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      if (!await canManagePartnerProfile(context, before.id)) {
        res.status(404).json({ error: "Partner not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }

      if (!context.isPlatformAdmin) {
        const editableProfileFields = [
          "partnerName", "contactName", "contactEmail", "contactPhone",
          "legalEntityName", "businessRegistrationNumber", "registeredAddress",
          "representativeName", "representativeTitle", "websiteUrl",
          "settlementBankName", "settlementAccountHolder", "settlementAccountLast4",
          "settlementBranch", "onboardingStatus",
        ];
        if (Object.keys(parsed.data).some((key) => !editableProfileFields.includes(key))) {
          res.status(403).json({ error: "Partner users can only update their own profile.", code: "SCOPE_DENIED" });
          return;
        }
        if (parsed.data.onboardingStatus && !["draft", "submitted"].includes(parsed.data.onboardingStatus)) {
          res.status(403).json({ error: "Only Super Admin can review or approve a partner profile.", code: "SCOPE_DENIED" });
          return;
        }
      }
      if (context.isPlatformAdmin && parsed.data.organizationId) {
        const [organization] = await db.select({ id: organizationsTable.id })
          .from(organizationsTable)
          .where(eq(organizationsTable.id, parsed.data.organizationId))
          .limit(1);
        if (!organization) {
          res.status(404).json({ error: "Organization not found." });
          return;
        }
      }
      if (parsed.data.taxCode) {
        const [existingTaxCode] = await db.select({ id: partnersTable.id }).from(partnersTable)
          .where(eq(partnersTable.taxCode, parsed.data.taxCode)).limit(1);
        if (existingTaxCode && existingTaxCode.id !== params.data.id) {
          res.status(409).json({ error: "This partner tax code is already in use.", code: "DUPLICATE_TAX_CODE" });
          return;
        }
      }
      if (parsed.data.partnerTypeCode) {
        const [partnerType] = await db.select({ typeCode: partnerTypesTable.typeCode })
          .from(partnerTypesTable)
          .where(and(
            eq(partnerTypesTable.typeCode, parsed.data.partnerTypeCode),
            eq(partnerTypesTable.status, "active"),
          ))
          .limit(1);
        if (!partnerType) {
          res.status(400).json({ error: "Choose an active partner type." });
          return;
        }
      }

      const nextOrganizationId = parsed.data.organizationId ?? before.organizationId;
      const nextPartnerType = parsed.data.partnerTypeCode === undefined ? before.partnerTypeCode : parsed.data.partnerTypeCode;
      if (nextOrganizationId !== before.organizationId || nextPartnerType !== before.partnerTypeCode) {
        const modelError = await partnerModelError(nextOrganizationId, nextPartnerType);
        if (modelError) {
          res.status(409).json({ error: modelError, code: "BUSINESS_MODEL_CONFLICT" });
          return;
        }
      }

      const nextOnboardingStatus = parsed.data.onboardingStatus ?? before.onboardingStatus;
      if (nextOnboardingStatus !== before.onboardingStatus) {
        const validTransition =
          (before.onboardingStatus === "draft" && nextOnboardingStatus === "submitted") ||
          (before.onboardingStatus === "returned" && nextOnboardingStatus === "submitted") ||
          (before.onboardingStatus === "submitted" && ["approved", "returned"].includes(nextOnboardingStatus));
        if (!validTransition) {
          res.status(409).json({ error: "Partner onboarding status cannot move through that transition.", code: "INVALID_ONBOARDING_TRANSITION" });
          return;
        }
        if (nextOnboardingStatus === "approved" || nextOnboardingStatus === "submitted") {
          const candidate = { ...before, ...parsed.data };
          const requiredFields = [
            candidate.partnerTypeCode,
            candidate.legalEntityName,
            candidate.businessRegistrationNumber,
            candidate.registeredAddress,
            candidate.representativeName,
            candidate.contactName,
            candidate.contactEmail,
            candidate.contactPhone,
          ];
          if (!candidate.taxCode || !/^\d{10}$/.test(candidate.taxCode) || requiredFields.some((value) => !String(value ?? "").trim())) {
            res.status(400).json({ error: "Complete the legal name, 10-digit tax code, business registration, registered address, representative, and contact details before submitting for review." });
            return;
          }
          const settlementFields = [
            candidate.settlementBankName,
            candidate.settlementAccountHolder,
            candidate.settlementAccountLast4,
          ];
          if (settlementFields.some(Boolean) && settlementFields.some((value) => !String(value ?? "").trim())) {
            res.status(400).json({ error: "Enter the bank name, account holder, and last four account digits together, or leave all settlement fields blank." });
            return;
          }
        }
        if (nextOnboardingStatus === "approved" && !context.isPlatformAdmin) {
          res.status(403).json({ error: "Only Super Admin can approve a partner profile.", code: "SCOPE_DENIED" });
          return;
        }
      }
      const legalProfileFields = [
        "partnerName", "taxCode", "legalEntityName", "businessRegistrationNumber",
        "registeredAddress", "representativeName", "representativeTitle",
        "websiteUrl", "partnerTypeCode",
      ] as const;
      const legalProfileChanged = legalProfileFields.some((key) =>
        parsed.data[key] !== undefined && parsed.data[key] !== before[key],
      );
      const onboardingStatus =
        before.onboardingStatus === "approved" && legalProfileChanged &&
        parsed.data.onboardingStatus === undefined
          ? "draft"
          : nextOnboardingStatus;
      const [partner] = await db.update(partnersTable)
        .set({
          ...parsed.data,
          onboardingStatus,
          updatedAt: new Date(),
        })
        .where(eq(partnersTable.id, params.data.id))
        .returning();
      if (!partner) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      await recordTenancyAudit(
        context,
        "update",
        "partner",
        partner.id,
        {
          partnerName: partner.partnerName,
          taxCode: partner.taxCode,
          contactName: partner.contactName,
          contactEmail: partner.contactEmail,
          contactPhone: partner.contactPhone,
          status: partner.status,
          onboardingStatus: partner.onboardingStatus,
        },
        {
          partnerName: before.partnerName,
          taxCode: before.taxCode,
          contactName: before.contactName,
          contactEmail: before.contactEmail,
          contactPhone: before.contactPhone,
          status: before.status,
          onboardingStatus: before.onboardingStatus,
        },
      );
      if (partner.onboardingStatus !== before.onboardingStatus) {
        await recordTenancyAudit(
          context,
          partner.onboardingStatus,
          "partner_onboarding",
          partner.id,
          { onboardingStatus: partner.onboardingStatus, reviewNote: partner.onboardingReviewNote },
          { onboardingStatus: before.onboardingStatus },
        );
      }
      res.json(UpdatePartnerResponse.parse(partner));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/partners/:id/360",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = GetPartner360Params.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }

      const [partnerRow] = await db.select({
        partner: partnersTable,
        organizationName: organizationsTable.organizationName,
      })
        .from(partnersTable)
        .innerJoin(organizationsTable, eq(partnersTable.organizationId, organizationsTable.id))
        .where(eq(partnersTable.id, params.data.id))
        .limit(1);
      if (!partnerRow) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }

      const locations = await db.select({
        id: locationsTable.id,
        locationCode: locationsTable.locationCode,
        locationName: locationsTable.locationName,
        address: locationsTable.address,
        status: locationsTable.status,
        provinceName: provincesTable.provinceName,
      })
        .from(locationsTable)
        .leftJoin(provincesTable, eq(locationsTable.provinceId, provincesTable.id))
        .where(eq(locationsTable.partnerId, params.data.id))
        .orderBy(asc(locationsTable.locationName), asc(locationsTable.locationCode));

      const visitLocationJoin = or(
        eq(washVisitsTable.locationId, locationsTable.id),
        and(isNull(washVisitsTable.locationId), eq(washVisitsTable.branchId, locationsTable.legacyBranchId)),
      );
      const visitCustomerKey = sql<string>`coalesce(${washVisitsTable.customerId}::text, nullif(lower(trim(${washVisitsTable.customerName})), ''))`;
      const visitVehicleKey = sql<string>`coalesce(${washVisitsTable.vehicleId}::text, nullif(regexp_replace(upper(${washVisitsTable.plateNumber}), '[^A-Z0-9]', '', 'g'), ''))`;
      const [networkStats] = await db.select({
        completedServices: sql<number>`count(${washVisitsTable.id})::int`,
        uniqueCustomers: sql<number>`count(distinct ${visitCustomerKey})::int`,
        uniqueVehicles: sql<number>`count(distinct ${visitVehicleKey})::int`,
      })
        .from(locationsTable)
        .innerJoin(washVisitsTable, and(eq(washVisitsTable.status, "exited"), visitLocationJoin))
        .where(eq(locationsTable.partnerId, params.data.id));

      const locationStats = locations.length
        ? await db.select({
            locationId: locationsTable.id,
            completedServices: sql<number>`count(${washVisitsTable.id})::int`,
            uniqueCustomers: sql<number>`count(distinct ${visitCustomerKey})::int`,
            uniqueVehicles: sql<number>`count(distinct ${visitVehicleKey})::int`,
          })
            .from(locationsTable)
            .leftJoin(washVisitsTable, and(eq(washVisitsTable.status, "exited"), visitLocationJoin))
            .where(eq(locationsTable.partnerId, params.data.id))
            .groupBy(locationsTable.id)
        : [];
      const statsByLocation = new Map(locationStats.map((stats) => [stats.locationId, stats]));
      const response = {
        partner: partnerRow.partner,
        organizationName: partnerRow.organizationName,
        summary: {
          locationCount: locations.length,
          activeLocationCount: locations.filter((location) => location.status === "active").length,
          completedServices: networkStats?.completedServices ?? 0,
          uniqueCustomers: networkStats?.uniqueCustomers ?? 0,
          uniqueVehicles: networkStats?.uniqueVehicles ?? 0,
        },
        locations: locations.map((location) => {
          const stats = statsByLocation.get(location.id);
          return {
            ...location,
            completedServices: stats?.completedServices ?? 0,
            uniqueCustomers: stats?.uniqueCustomers ?? 0,
            uniqueVehicles: stats?.uniqueVehicles ?? 0,
          };
        }),
      };
      res.json(GetPartner360Response.parse(response));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/partner-service-history",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ListPartnerServiceHistoryQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const { partnerId, locationId, q, completedFrom, completedTo, washMode, limit, offset } = parsed.data;
      if (completedFrom && completedTo && completedFrom > completedTo) {
        res.status(400).json({ error: "Completion date range is invalid." });
        return;
      }
      for (const date of [completedFrom, completedTo]) {
        if (date) {
          const parsedDate = new Date(`${date}T00:00:00Z`);
          if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
            res.status(400).json({ error: "Completion dates must be valid calendar dates." });
            return;
          }
        }
      }
      const context = res.locals.accessContext as AccessContext;
      const [location] = await visibleLocations(context, locationId);
      if (!location || location.partnerId !== partnerId) {
        res.status(404).json({ error: "Station not found for this partner." });
        return;
      }

      const stationVisitMatch = location.legacyBranchId === null
        ? eq(washVisitsTable.locationId, location.id)
        : or(
            eq(washVisitsTable.locationId, location.id),
            and(isNull(washVisitsTable.locationId), eq(washVisitsTable.branchId, location.legacyBranchId)),
          );
      const conditions = [eq(washVisitsTable.status, "exited"), stationVisitMatch];
      const completedAt = sql<Date>`coalesce(${washVisitsTable.exitedAt}, ${washVisitsTable.updatedAt}, ${washVisitsTable.arrivedAt})`;
      if (completedFrom) {
        conditions.push(gte(completedAt, new Date(`${completedFrom}T00:00:00+07:00`)));
      }
      if (completedTo) {
        const endExclusive = new Date(`${completedTo}T00:00:00+07:00`);
        endExclusive.setTime(endExclusive.getTime() + 24 * 60 * 60 * 1000);
        conditions.push(lt(completedAt, endExclusive));
      }
      if (washMode) {
        conditions.push(eq(washVisitsTable.washMode, washMode));
      }
      const normalizedSearch = q?.trim();
      if (normalizedSearch) {
        const pattern = `%${normalizedSearch}%`;
        conditions.push(or(
          ilike(washVisitsTable.plateNumber, pattern),
          ilike(washVisitsTable.publicId, pattern),
          ilike(washVisitsTable.customerName, pattern),
          ilike(usersTable.name, pattern),
          ilike(vehiclesTable.brand, pattern),
          ilike(vehiclesTable.model, pattern),
        )!);
      }

      const fromVisits = () => db.select({ visitId: washVisitsTable.id })
        .from(washVisitsTable)
        .leftJoin(usersTable, eq(washVisitsTable.customerId, usersTable.id))
        .leftJoin(vehiclesTable, eq(washVisitsTable.vehicleId, vehiclesTable.id))
        .where(and(...conditions));
      const [{ total }] = await db.select({ total: sql<number>`count(*)::int` })
        .from(fromVisits().as("partner_service_history"));
      const rows = await db.select({
        visitId: washVisitsTable.id,
        publicId: washVisitsTable.publicId,
        customerId: washVisitsTable.customerId,
        customerName: sql<string>`coalesce(nullif(${washVisitsTable.customerName}, ''), nullif(${usersTable.name}, ''), 'Khách vãng lai')`,
        vehicleId: washVisitsTable.vehicleId,
        plateNumber: sql<string>`coalesce(nullif(${washVisitsTable.plateNumber}, ''), ${vehiclesTable.plateNumber}, 'Chưa có biển số')`,
        vehicleType: sql<string>`coalesce(${vehiclesTable.vehicleType}, ${washVisitsTable.vehicleType})`,
        vehicleBrand: vehiclesTable.brand,
        vehicleModel: vehiclesTable.model,
        washMode: washVisitsTable.washMode,
        completedAt,
      })
        .from(washVisitsTable)
        .leftJoin(usersTable, eq(washVisitsTable.customerId, usersTable.id))
        .leftJoin(vehiclesTable, eq(washVisitsTable.vehicleId, vehiclesTable.id))
        .where(and(...conditions))
        .orderBy(desc(completedAt), desc(washVisitsTable.id))
        .limit(limit)
        .offset(offset);

      res.json(ListPartnerServiceHistoryResponse.parse({ items: rows, total, limit, offset }));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/locations/:locationId/site-360",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const params = GetPartnerWashSite360Params.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }

      const context = res.locals.accessContext as AccessContext;
      const [visibleLocation] = await visibleLocations(context, params.data.locationId);
      if (!visibleLocation?.partnerId) {
        res.status(404).json({ error: "Wash site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }

      const [site] = await db.select({
        id: locationsTable.id,
        partnerId: locationsTable.partnerId,
        partnerName: partnersTable.partnerName,
        locationCode: locationsTable.locationCode,
        locationName: locationsTable.locationName,
        address: locationsTable.address,
        googleMapsUrl: locationsTable.googleMapsUrl,
        contactName: locationsTable.contactName,
        contactPhone: locationsTable.contactPhone,
        contactEmail: locationsTable.contactEmail,
        developmentType: locationsTable.developmentType,
        legalEntityName: locationsTable.legalEntityName,
        taxCode: locationsTable.taxCode,
        businessRegistrationNumber: locationsTable.businessRegistrationNumber,
        propertyOwnership: locationsTable.propertyOwnership,
        leaseExpiryDate: locationsTable.leaseExpiryDate,
        landAreaSqm: locationsTable.landAreaSqm,
        builtUpAreaSqm: locationsTable.builtUpAreaSqm,
        plannedBayCount: locationsTable.plannedBayCount,
        expectedDailyCapacity: locationsTable.expectedDailyCapacity,
        latitude: locationsTable.latitude,
        longitude: locationsTable.longitude,
        plannedOpeningDate: locationsTable.plannedOpeningDate,
        status: locationsTable.status,
        brandId: locationsTable.brandId,
        brandName: brandsTable.brandName,
        provinceName: provincesTable.provinceName,
        districtName: districtsTable.districtName,
        wardName: wardsTable.wardName,
        legacyBranchId: locationsTable.legacyBranchId,
        createdAt: locationsTable.createdAt,
        updatedAt: locationsTable.updatedAt,
      })
        .from(locationsTable)
        .leftJoin(partnersTable, eq(locationsTable.partnerId, partnersTable.id))
        .leftJoin(brandsTable, eq(locationsTable.brandId, brandsTable.id))
        .leftJoin(provincesTable, eq(locationsTable.provinceId, provincesTable.id))
        .leftJoin(districtsTable, eq(locationsTable.districtId, districtsTable.id))
        .leftJoin(wardsTable, eq(locationsTable.wardId, wardsTable.id))
        .where(eq(locationsTable.id, visibleLocation.id))
        .limit(1);
      if (!site?.partnerId || !site.partnerName) {
        res.status(404).json({ error: "Wash site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }

      const now = new Date();
      const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const today = new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const completedAt = sql<Date>`coalesce(${washVisitsTable.exitedAt}, ${washVisitsTable.updatedAt}, ${washVisitsTable.arrivedAt})`;
      const visitLocationMatch = site.legacyBranchId === null
        ? eq(washVisitsTable.locationId, site.id)
        : or(
            eq(washVisitsTable.locationId, site.id),
            and(isNull(washVisitsTable.locationId), eq(washVisitsTable.branchId, site.legacyBranchId)),
          );
      const [
        [visitStats],
        [bayStats],
        [washModelStats],
        [serviceStats],
      ] = await Promise.all([
        db.select({
          completedVisits: sql<number>`count(*)::int`,
          completedVisitsLast30Days: sql<number>`count(*) filter (where ${completedAt} >= ${since})::int`,
          uniqueCustomers: sql<number>`count(distinct coalesce(${washVisitsTable.customerId}::text, nullif(lower(trim(${washVisitsTable.customerName})), '')))::int`,
          uniqueVehicles: sql<number>`count(distinct coalesce(${washVisitsTable.vehicleId}::text, nullif(regexp_replace(upper(${washVisitsTable.plateNumber}), '[^A-Z0-9]', '', 'g'), '')))::int`,
          lastCompletedAt: sql<Date | null>`max(${completedAt})`,
        })
          .from(washVisitsTable)
          .where(and(eq(washVisitsTable.status, "exited"), visitLocationMatch)),
        db.select({
          total: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${locationBaysTable.status} = 'active')::int`,
        })
          .from(locationBaysTable)
          .where(eq(locationBaysTable.locationId, site.id)),
        db.select({ total: sql<number>`count(*)::int` })
          .from(locationWashModelsTable)
          .innerJoin(washModelsTable, eq(locationWashModelsTable.washModelId, washModelsTable.id))
          .where(and(
            eq(locationWashModelsTable.locationId, site.id),
            eq(locationWashModelsTable.enabled, true),
            eq(locationWashModelsTable.status, "active"),
            lte(locationWashModelsTable.effectiveFrom, today),
            or(isNull(locationWashModelsTable.effectiveTo), gte(locationWashModelsTable.effectiveTo, today)),
            eq(washModelsTable.status, "active"),
          )),
        db.select({ total: sql<number>`count(*)::int` })
          .from(locationServiceAssignmentsTable)
          .innerJoin(serviceCatalogItemsTable, eq(locationServiceAssignmentsTable.catalogItemId, serviceCatalogItemsTable.id))
          .where(and(
            eq(locationServiceAssignmentsTable.locationId, site.id),
            eq(locationServiceAssignmentsTable.enabled, true),
            eq(locationServiceAssignmentsTable.status, "active"),
            lte(locationServiceAssignmentsTable.effectiveFrom, today),
            or(isNull(locationServiceAssignmentsTable.effectiveTo), gte(locationServiceAssignmentsTable.effectiveTo, today)),
            eq(serviceCatalogItemsTable.status, "active"),
          )),
      ]);

      res.json(GetPartnerWashSite360Response.parse({
        site,
        performance: {
          completedVisits: visitStats.completedVisits,
          completedVisitsLast30Days: visitStats.completedVisitsLast30Days,
          uniqueCustomers: visitStats.uniqueCustomers,
          uniqueVehicles: visitStats.uniqueVehicles,
          lastCompletedAt: visitStats.lastCompletedAt,
          activeBays: bayStats.active,
          totalBays: bayStats.total,
          activeWashModels: washModelStats.total,
          activeServices: serviceStats.total,
        },
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/brands",
  requirePermission("tenancy.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const context = res.locals.accessContext as AccessContext;
      const rows = await visibleBrands(context);
      res.json(ListBrandsResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/brands",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateBrandBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [brand] = await db.insert(brandsTable).values(parsed.data).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "brand",
        brand.id,
        { brandCode: brand.brandCode, brandName: brand.brandName },
      );
      res.status(201).json(brand);
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/brands/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateBrandParams.safeParse(req.params);
      const parsed = UpdateBrandBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(brandsTable)
        .where(eq(brandsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Brand not found." });
        return;
      }
      const [brand] = await db.update(brandsTable)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(brandsTable.id, params.data.id))
        .returning();
      if (!brand) {
        res.status(404).json({ error: "Brand not found." });
        return;
      }
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "brand",
        brand.id,
        { brandName: brand.brandName, status: brand.status },
        { brandName: before.brandName, status: before.status },
      );
      res.json(UpdateBrandResponse.parse(brand));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/regions",
  requirePermission("tenancy.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const rows = await db.select().from(regionsTable).orderBy(asc(regionsTable.regionName));
      res.json(ListRegionsResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/regions",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateRegionBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [region] = await db.insert(regionsTable).values(parsed.data).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "region",
        region.id,
        { regionCode: region.regionCode, regionName: region.regionName },
      );
      res.status(201).json(ListRegionsResponse.element.parse(region));
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/regions/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateRegionParams.safeParse(req.params);
      const parsed = UpdateRegionBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [before] = await db.select().from(regionsTable)
        .where(eq(regionsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Region not found." });
        return;
      }
      const [region] = await db.update(regionsTable)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(regionsTable.id, params.data.id))
        .returning();
      if (!region) {
        res.status(404).json({ error: "Region not found." });
        return;
      }
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "region",
        region.id,
        { regionName: region.regionName, status: region.status },
        { regionName: before.regionName, status: before.status },
      );
      res.json(UpdateRegionResponse.parse(region));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/provinces",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ListProvincesQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const rows = parsed.data.regionId
        ? await db.select().from(provincesTable)
          .where(eq(provincesTable.regionId, parsed.data.regionId))
          .orderBy(asc(provincesTable.provinceName))
        : await db.select().from(provincesTable).orderBy(asc(provincesTable.provinceName));
      res.json(ListProvincesResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/provinces",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateProvinceBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [region] = await db.select({ id: regionsTable.id })
        .from(regionsTable)
        .where(and(eq(regionsTable.id, parsed.data.regionId), eq(regionsTable.status, "active")))
        .limit(1);
      if (!region) {
        res.status(404).json({ error: "Active region not found." });
        return;
      }
      const [country] = await db.select({ id: countriesTable.id })
        .from(countriesTable)
        .where(and(
          parsed.data.countryId
            ? eq(countriesTable.id, parsed.data.countryId)
            : eq(countriesTable.countryCode, "VN"),
          eq(countriesTable.status, "active"),
        ))
        .limit(1);
      if (!country) {
        res.status(404).json({ error: "Active country not found. Select a country or configure VN first." });
        return;
      }
      const [province] = await db.insert(provincesTable).values({
        ...parsed.data,
        countryId: country.id,
      }).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "province",
        province.id,
        { countryId: province.countryId, regionId: province.regionId, provinceCode: province.provinceCode, provinceName: province.provinceName },
      );
      res.status(201).json(ListProvincesResponse.element.parse(province));
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/provinces/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateProvinceParams.safeParse(req.params);
      const parsed = UpdateProvinceBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      if (parsed.data.regionId) {
        const [region] = await db.select({ id: regionsTable.id })
          .from(regionsTable)
          .where(and(eq(regionsTable.id, parsed.data.regionId), eq(regionsTable.status, "active")))
          .limit(1);
        if (!region) {
          res.status(404).json({ error: "Active region not found." });
          return;
        }
      }
      if (parsed.data.countryId) {
        const [country] = await db.select({ id: countriesTable.id })
          .from(countriesTable)
          .where(and(eq(countriesTable.id, parsed.data.countryId), eq(countriesTable.status, "active")))
          .limit(1);
        if (!country) {
          res.status(404).json({ error: "Active country not found." });
          return;
        }
      }
      const [before] = await db.select().from(provincesTable)
        .where(eq(provincesTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Province not found." });
        return;
      }
      const [province] = await db.update(provincesTable)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(provincesTable.id, params.data.id))
        .returning();
      if (!province) {
        res.status(404).json({ error: "Province not found." });
        return;
      }
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "province",
        province.id,
        { countryId: province.countryId, regionId: province.regionId, provinceName: province.provinceName, status: province.status },
        { countryId: before.countryId, regionId: before.regionId, provinceName: before.provinceName, status: before.status },
      );
      res.json(UpdateProvinceResponse.parse(province));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/locations",
  requirePermission("tenancy.read"),
  requireLocationDevelopmentProfileSchema,
  async (_req, res, next): Promise<void> => {
    try {
      const context = res.locals.accessContext as AccessContext;
      const rows = await visibleLocations(context);
      res.json(ListLocationsResponse.parse(rows));
    } catch (error) {
      next(error);
    }
  },
);

type NewLocation = (typeof CreateLocationBody)["_output"];

/** Why this station cannot be created, or null. */
export async function newLocationProblem(context: AccessContext, data: NewLocation): Promise<{ status: number; body: { error: string; code?: string } } | null> {
  if (!isGoogleMapsUrl(data.googleMapsUrl)) {
    return { status: 400, body: { error: "Nhập liên kết Google Maps HTTPS hợp lệ." } };
  }
  if (!isCoordinatePairComplete(data.latitude, data.longitude)) {
    return { status: 400, body: { error: "Cần nhập cả vĩ độ và kinh độ để định vị chính xác." } };
  }
  if (!isValidContactEmail(data.contactEmail ?? "")) {
    return { status: 400, body: { error: "Email liên hệ không hợp lệ." } };
  }
  const profileError = validateLocationDevelopmentProfile(data.developmentProfile);
  if (profileError) {
    return { status: 400, body: { error: profileError } };
  }
  if (data.washModelId) {
    const [selectedWashModel] = await db.select({ id: washModelsTable.id })
      .from(washModelsTable)
      .innerJoin(platformWashModelsTable, eq(washModelsTable.platformModelCode, platformWashModelsTable.modelCode))
      .where(and(
        eq(washModelsTable.id, data.washModelId),
        eq(washModelsTable.status, "active"),
        eq(platformWashModelsTable.status, "active"),
        eq(platformWashModelsTable.approvalStatus, "approved"),
      ))
      .limit(1);
    if (!selectedWashModel) {
      return { status: 400, body: { error: "Wash Model được chọn không còn hoạt động." } };
    }
  }
  if (data.partnerId) {
    const [partner] = await db.select({
      id: partnersTable.id,
      status: partnersTable.status,
      onboardingStatus: partnersTable.onboardingStatus,
    }).from(partnersTable)
      .where(eq(partnersTable.id, data.partnerId)).limit(1);
    if (!partner) {
      return { status: 404, body: { error: "Partner not found." } };
    }
    if (partner.status !== "active" || partner.onboardingStatus !== "approved") {
      return { status: 400, body: { error: "Site can only be created for an active, approved partner." } };
    }
    if (!await canManagePartnerProfile(context, partner.id)) {
      return { status: 404, body: { error: "Partner not found in the current scope.", code: "RESOURCE_NOT_FOUND" } };
    }
  } else if (!context.isPlatformAdmin) {
    return { status: 400, body: { error: "Select the partner that will own this new site." } };
  }
  if (data.brandId) {
    const [brand] = await db.select({ id: brandsTable.id })
      .from(brandsTable)
      .leftJoin(
        partnerBrandsTable,
        and(
          eq(partnerBrandsTable.brandId, brandsTable.id),
          data.partnerId ? eq(partnerBrandsTable.partnerId, data.partnerId) : sql`true`,
          eq(partnerBrandsTable.status, "active"),
        ),
      )
      .where(and(
        eq(brandsTable.id, data.brandId),
        eq(brandsTable.status, "active"),
        data.partnerId ? isNotNull(partnerBrandsTable.id) : sql`true`,
      ))
      .limit(1);
    if (!brand) {
      return { status: 400, body: { error: "Thương hiệu chưa được kích hoạt cho đối tác đã chọn." } };
    }
  }
  const geographyError = await validateLocationGeography(
    data.provinceId,
    data.districtId,
    data.wardId,
  );
  if (geographyError) {
    return { status: 400, body: { error: geographyError } };
  }
  return null;
}

/** The station, its operational branch, its setup checklist and the first line of its status history. */
export async function insertLocation(tx: TenancyTx, context: AccessContext, data: NewLocation) {
  const { washModelId, ...locationData } = data;
  const [created] = await tx.insert(locationsTable).values({
    ...locationData,
    developmentProfile: data.developmentProfile ?? defaultLocationDevelopmentProfile,
    partnerId: data.partnerId ?? null,
    brandId: data.brandId ?? null,
    provinceId: data.provinceId ?? null,
    districtId: data.districtId ?? null,
    wardId: data.wardId ?? null,
    address: data.address ?? "",
    status: "unassigned",
  }).returning();
  if (washModelId) {
    await tx.insert(locationWashModelsTable).values({
      locationId: created.id,
      washModelId,
      enabled: false,
      effectiveFrom: new Date().toISOString().slice(0, 10),
      status: "suspended",
      assignmentStatus: "draft",
    });
  }
  const legacyBranchId = await provisionOperationalBranch(tx, created);
  await tx.insert(siteSetupProgressTable).values({
    locationId: created.id,
    currentStep: 1,
    updatedBy: context.user.id,
  });
  await tx.insert(locationStatusHistoriesTable).values({
    locationId: created.id,
    previousStatus: null,
    nextStatus: created.status,
    reason: "Location created",
    changedBy: context.user.id,
  });
  return { ...created, legacyBranchId };
}

export const auditNewLocation = (context: AccessContext, location: typeof locationsTable.$inferSelect) =>
  recordTenancyAudit(
    context,
    "create",
    "location",
    location.id,
    {
      partnerId: location.partnerId,
      brandId: location.brandId,
      locationCode: location.locationCode,
      locationName: location.locationName,
      developmentType: location.developmentType,
      propertyOwnership: location.propertyOwnership,
      plannedBayCount: location.plannedBayCount,
      expectedDailyCapacity: location.expectedDailyCapacity,
    },
  );

router.post(
  "/v1/tenancy/locations",
  requirePermission("tenancy.write", { platformOnly: true }),
  requireLocationDevelopmentProfileSchema,
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateLocationBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const problem = await newLocationProblem(context, parsed.data);
      if (problem) { res.status(problem.status).json(problem.body); return; }
      const location = await db.transaction((tx) => insertLocation(tx, context, parsed.data));
      await auditNewLocation(context, location);
      res.status(201).json(location);
    } catch (error) {
      next(error);
    }
  },
);


// Every location needs an operational branch: visits, shifts, devices and the
// launch checklist are keyed on it. New sites get one automatically (closed
// until launch approval governs operation).
type TenancyTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function provisionOperationalBranch(
  tx: TenancyTx,
  location: typeof locationsTable.$inferSelect,
) {
  if (location.legacyBranchId) return location.legacyBranchId;
  const [branch] = await tx.insert(branchesTable).values({
    name: location.locationName,
    address: location.address || location.locationName,
    status: "closed",
    totalBoxes: location.plannedBayCount ?? 0,
    availableBoxes: 0,
    lat: location.latitude == null ? null : String(location.latitude),
    lng: location.longitude == null ? null : String(location.longitude),
  }).returning({ id: branchesTable.id });
  await tx.update(locationsTable)
    .set({ legacyBranchId: branch.id, updatedAt: new Date() })
    .where(eq(locationsTable.id, location.id));
  return branch.id;
}

router.post(
  "/v1/tenancy/locations/sync-branches",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (_req, res, next): Promise<void> => {
    try {
      const branches = await db.select().from(branchesTable);
      let synced = 0;
      for (const branch of branches) {
        await db.insert(locationsTable).values({
          legacyBranchId: branch.id,
          locationCode: `BRANCH-${branch.id}`,
          locationName: branch.name,
          address: branch.address,
          status: "unassigned",
        }).onConflictDoUpdate({
          target: locationsTable.legacyBranchId,
          set: {
            locationName: branch.name,
            address: branch.address,
            updatedAt: new Date(),
          },
        });
        synced += 1;
      }
      // Give locations created without an operational branch their own one.
      const unlinked = await db.select().from(locationsTable).where(isNull(locationsTable.legacyBranchId));
      for (const location of unlinked) {
        await db.transaction((tx) => provisionOperationalBranch(tx, location));
        synced += 1;
      }
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "sync",
        "legacy_branches",
        "all",
        { synced },
      );
      res.json(SyncLegacyBranchesResponse.parse({ synced }));
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/locations/:id",
  requirePermission("tenancy.write"),
  requireLocationDevelopmentProfileSchema,
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateLocationParams.safeParse(req.params);
      const parsed = UpdateLocationBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      if (parsed.data.googleMapsUrl !== undefined &&
          parsed.data.googleMapsUrl !== "" &&
          !isGoogleMapsUrl(parsed.data.googleMapsUrl)) {
        res.status(400).json({ error: "Nhập liên kết Google Maps HTTPS hợp lệ." });
        return;
      }
      if (parsed.data.contactEmail !== undefined && !isValidContactEmail(parsed.data.contactEmail)) {
        res.status(400).json({ error: "Email liên hệ không hợp lệ." });
        return;
      }
      const profileError = validateLocationDevelopmentProfile(parsed.data.developmentProfile);
      if (profileError) {
        res.status(400).json({ error: profileError });
        return;
      }
      if (parsed.data.partnerId) {
        const [partner] = await db.select({ id: partnersTable.id }).from(partnersTable)
          .where(eq(partnersTable.id, parsed.data.partnerId)).limit(1);
        if (!partner) {
          res.status(404).json({ error: "Partner not found." });
          return;
        }
      }
      const [before] = await db.select().from(locationsTable)
        .where(eq(locationsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Location not found." });
        return;
      }
      const nextPartnerId = parsed.data.partnerId === undefined ? before.partnerId : parsed.data.partnerId;
      const nextBrandId = parsed.data.brandId === undefined ? before.brandId : parsed.data.brandId;
      if (nextBrandId) {
        const [brand] = await db.select({ id: brandsTable.id })
          .from(brandsTable)
          .leftJoin(
            partnerBrandsTable,
            and(
              eq(partnerBrandsTable.brandId, brandsTable.id),
              nextPartnerId ? eq(partnerBrandsTable.partnerId, nextPartnerId) : sql`true`,
              eq(partnerBrandsTable.status, "active"),
            ),
          )
          .where(and(
            eq(brandsTable.id, nextBrandId),
            eq(brandsTable.status, "active"),
            nextPartnerId ? isNotNull(partnerBrandsTable.id) : sql`true`,
          ))
          .limit(1);
        if (!brand) {
          res.status(400).json({ error: "Thương hiệu chưa được kích hoạt cho đối tác đã chọn." });
          return;
        }
      }
      const nextLatitude = parsed.data.latitude === undefined ? before.latitude : parsed.data.latitude;
      const nextLongitude = parsed.data.longitude === undefined ? before.longitude : parsed.data.longitude;
      if (!isCoordinatePairComplete(nextLatitude, nextLongitude)) {
        res.status(400).json({ error: "Cần nhập cả vĩ độ và kinh độ để định vị chính xác." });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      if (!context.isPlatformAdmin) {
        if (!await canManageLocation(context, before)) {
          res.status(404).json({ error: "Location not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
          return;
        }
        const editableProfileFields = [
          "locationName", "developmentProfile", "address", "provinceId", "districtId", "wardId",
          "googleMapsUrl", "contactName", "contactPhone", "contactEmail",
          "developmentType", "legalEntityName", "taxCode", "businessRegistrationNumber",
          "propertyOwnership", "leaseExpiryDate", "landAreaSqm", "builtUpAreaSqm",
          "plannedBayCount", "expectedDailyCapacity", "latitude", "longitude", "plannedOpeningDate",
        ];
        if (Object.keys(parsed.data).some((key) => !editableProfileFields.includes(key))) {
          res.status(403).json({ error: "Partner users can only update location details within their assigned scope.", code: "SCOPE_DENIED" });
          return;
        }
      }
      if (
        parsed.data.statusReason !== undefined &&
        (parsed.data.status === undefined || parsed.data.status === before.status)
      ) {
        res.status(400).json({ error: "A status-change reason must accompany a new status." });
        return;
      }
      if (
        parsed.data.status !== undefined &&
        parsed.data.status !== before.status &&
        !parsed.data.statusReason?.trim()
      ) {
        res.status(400).json({ error: "Provide a reason when changing the location status." });
        return;
      }
      const nextProvinceId = parsed.data.provinceId !== undefined ? parsed.data.provinceId : before.provinceId;
      const nextDistrictId = parsed.data.districtId !== undefined ? parsed.data.districtId : before.districtId;
      const nextWardId = parsed.data.wardId !== undefined ? parsed.data.wardId : before.wardId;
      const geographyError = await validateLocationGeography(
        nextProvinceId,
        nextDistrictId,
        nextWardId,
      );
      if (geographyError) {
        res.status(400).json({ error: geographyError });
        return;
      }
      const { statusReason, ...locationUpdate } = parsed.data;
      let launchBlocked = false;
      const [location] = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(locationsTable)
          .where(eq(locationsTable.id, params.data.id))
          .for("update")
          .limit(1);
        if (!current) return [];
        if (locationUpdate.status && locationUpdate.status !== current.status && ["setup", "unassigned"].includes(locationUpdate.status)) {
          const generated = await currentGeneration(tx, current.id);
          // Installation starts with generated resources, and a generated station can only go back to installation.
          if (locationUpdate.status === "setup" ? !generated || !["suspended", "maintenance", "closed"].includes(current.status) : Boolean(generated)) {
            throw new StationResourceError(locationUpdate.status === "setup"
              ? "Chỉ trạm đã có tài nguyên và đang tạm ngưng, bảo trì hoặc đóng mới quay lại lắp đặt được."
              : "Trạm đã có tài nguyên nên không quay lại Nháp được.", "INVALID_STATUS");
          }
        }
        if (locationUpdate.status === "active") {
          const launch = await siteLaunchState(current.id, tx);
          // Do not allow a profile/ownership change to piggyback on activation.
          const changesConfiguration = Object.entries(locationUpdate).some(([key, value]) =>
            key !== "status" && value !== current[key as keyof typeof current]);
          if (!launch?.approvalValid || changesConfiguration) {
            launchBlocked = true;
            return [];
          }
        }
        const [updated] = await tx.update(locationsTable)
          .set({
            ...locationUpdate,
            provinceId: nextProvinceId ?? null,
            districtId: nextDistrictId ?? null,
            wardId: nextWardId ?? null,
            updatedAt: new Date(),
          })
          .where(eq(locationsTable.id, params.data.id))
          .returning();
        if (updated && current.status !== updated.status) {
          await tx.insert(locationStatusHistoriesTable).values({
            locationId: updated.id,
            previousStatus: current.status,
            nextStatus: updated.status,
            reason: statusReason?.trim() ?? "",
            changedBy: context.user.id,
          });
        }
        return updated ? [updated] : [];
      });
      if (launchBlocked) {
        res.status(409).json({ error: "Cần phê duyệt khai trương hợp lệ với cấu hình hiện tại trước khi kích hoạt. Lưu thay đổi hồ sơ riêng rồi gửi duyệt lại.", code: "SITE_LAUNCH_NOT_APPROVED" });
        return;
      }
      if (!location) {
        res.status(404).json({ error: "Location not found." });
        return;
      }
      await recordTenancyAudit(
        context,
        "update",
        "location",
        location.id,
        {
          partnerId: location.partnerId, brandId: location.brandId, provinceId: location.provinceId,
          districtId: location.districtId, wardId: location.wardId, locationName: location.locationName,
          address: location.address, developmentType: location.developmentType,
          propertyOwnership: location.propertyOwnership, plannedBayCount: location.plannedBayCount,
          expectedDailyCapacity: location.expectedDailyCapacity, status: location.status,
        },
        {
          partnerId: before.partnerId, brandId: before.brandId, provinceId: before.provinceId,
          districtId: before.districtId, wardId: before.wardId, locationName: before.locationName,
          address: before.address, developmentType: before.developmentType,
          propertyOwnership: before.propertyOwnership, plannedBayCount: before.plannedBayCount,
          expectedDailyCapacity: before.expectedDailyCapacity, status: before.status,
        },
      );
      res.json(UpdateLocationResponse.parse(location));
    } catch (error) {
      if (error instanceof StationResourceError) { res.status(error.status).json({ error: error.message, code: error.code }); return; }
      next(error);
    }
  },
);

export default router;
