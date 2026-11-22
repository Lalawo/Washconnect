import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, isNotNull, or } from "drizzle-orm";
import {
  CreateBrandBody,
  CreateLocationBody,
  CreateOrganizationBody,
  CreatePartnerBody,
  CreateProvinceBody,
  CreateRegionBody,
  ListBrandsResponse,
  ListLocationsResponse,
  ListOrganizationsResponse,
  ListPartnersResponse,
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
  brandsTable,
  branchesTable,
  countriesTable,
  districtsTable,
  db,
  auditLogsTable,
  locationStatusHistoriesTable,
  locationsTable,
  organizationsTable,
  partnerBrandsTable,
  partnersTable,
  provincesTable,
  regionsTable,
  wardsTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";

const router: IRouter = Router();

async function scopedPartnerIds(context: AccessContext) {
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

export async function visibleLocations(context: AccessContext) {
  if (context.isPlatformAdmin) return db.select().from(locationsTable);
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
  return db.select({ location: locationsTable })
    .from(locationsTable)
    .leftJoin(partnersTable, eq(locationsTable.partnerId, partnersTable.id))
    .where(or(...conditions))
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

async function canManagePartnerProfile(context: AccessContext, partnerId: string) {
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

export async function recordTenancyAudit(
  context: AccessContext,
  action: string,
  entityType: string,
  entityId: string,
  afterData: Record<string, unknown>,
  beforeData: Record<string, unknown> | null = null,
) {
  const partnerRole = context.roles.find((role) => role.startsWith("partner_"));
  await db.insert(auditLogsTable).values({
    userId: context.user.id,
    portalType: context.isPlatformAdmin ? "super_admin" : partnerRole ? "partner" : "staff",
    action,
    module: "tenancy",
    entityType,
    entityId,
    beforeData,
    afterData,
  });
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
      const [organization] = await db.insert(organizationsTable).values(parsed.data).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "organization",
        organization.id,
        { organizationCode: organization.organizationCode, organizationName: organization.organizationName },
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
        { organizationName: organization.organizationName, status: organization.status },
        { organizationName: before.organizationName, status: before.status },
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
      const [partner] = await db.insert(partnersTable).values(parsed.data).returning();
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
        const editableProfileFields = ["partnerName", "contactName", "contactEmail", "contactPhone"];
        if (Object.keys(parsed.data).some((key) => !editableProfileFields.includes(key))) {
          res.status(403).json({ error: "Partner users can only update their own profile.", code: "SCOPE_DENIED" });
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

      const [partner] = await db.update(partnersTable)
        .set({ ...parsed.data, updatedAt: new Date() })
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
          contactName: partner.contactName,
          contactEmail: partner.contactEmail,
          contactPhone: partner.contactPhone,
          status: partner.status,
        },
        {
          partnerName: before.partnerName,
          contactName: before.contactName,
          contactEmail: before.contactEmail,
          contactPhone: before.contactPhone,
          status: before.status,
        },
      );
      res.json(UpdatePartnerResponse.parse(partner));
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

router.post(
  "/v1/tenancy/locations",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateLocationBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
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
      if (parsed.data.brandId) {
        const [brand] = await db.select({ id: brandsTable.id }).from(brandsTable)
          .where(eq(brandsTable.id, parsed.data.brandId)).limit(1);
        if (!brand) {
          res.status(404).json({ error: "Brand not found." });
          return;
        }
      }
      const geographyError = await validateLocationGeography(
        parsed.data.provinceId,
        parsed.data.districtId,
        parsed.data.wardId,
      );
      if (geographyError) {
        res.status(400).json({ error: geographyError });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const [location] = await db.transaction(async (tx) => {
        const [created] = await tx.insert(locationsTable).values({
          ...parsed.data,
          partnerId: parsed.data.partnerId ?? null,
          brandId: parsed.data.brandId ?? null,
          provinceId: parsed.data.provinceId ?? null,
          districtId: parsed.data.districtId ?? null,
          wardId: parsed.data.wardId ?? null,
          address: parsed.data.address ?? "",
          status: parsed.data.partnerId ? "active" : "unassigned",
        }).returning();
        await tx.insert(locationStatusHistoriesTable).values({
          locationId: created.id,
          previousStatus: null,
          nextStatus: created.status,
          reason: "Location created",
          changedBy: context.user.id,
        });
        return [created];
      });
      await recordTenancyAudit(
        context,
        "create",
        "location",
        location.id,
        { partnerId: location.partnerId, brandId: location.brandId, locationCode: location.locationCode, locationName: location.locationName },
      );
      res.status(201).json(location);
    } catch (error) {
      next(error);
    }
  },
);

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
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateLocationParams.safeParse(req.params);
      const parsed = UpdateLocationBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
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
      if (parsed.data.brandId) {
        const [brand] = await db.select({ id: brandsTable.id }).from(brandsTable)
          .where(eq(brandsTable.id, parsed.data.brandId)).limit(1);
        if (!brand) {
          res.status(404).json({ error: "Brand not found." });
          return;
        }
      }
      const [before] = await db.select().from(locationsTable)
        .where(eq(locationsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Location not found." });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      if (!context.isPlatformAdmin) {
        if (!await canManageLocation(context, before)) {
          res.status(404).json({ error: "Location not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
          return;
        }
        const editableProfileFields = ["locationName", "address", "provinceId", "districtId", "wardId"];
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
      const [location] = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(locationsTable)
          .where(eq(locationsTable.id, params.data.id))
          .for("update")
          .limit(1);
        if (!current) return [];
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
      if (!location) {
        res.status(404).json({ error: "Location not found." });
        return;
      }
      await recordTenancyAudit(
        context,
        "update",
        "location",
        location.id,
        { partnerId: location.partnerId, brandId: location.brandId, provinceId: location.provinceId, districtId: location.districtId, wardId: location.wardId, locationName: location.locationName, address: location.address, status: location.status },
        { partnerId: before.partnerId, brandId: before.brandId, provinceId: before.provinceId, districtId: before.districtId, wardId: before.wardId, locationName: before.locationName, address: before.address, status: before.status },
      );
      res.json(UpdateLocationResponse.parse(location));
    } catch (error) {
      next(error);
    }
  },
);

export default router;
