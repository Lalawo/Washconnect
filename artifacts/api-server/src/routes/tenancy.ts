import { Router, type IRouter } from "express";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import {
  CreateBrandBody,
  CreateLocationBody,
  CreateOrganizationBody,
  CreatePartnerBody,
  ListBrandsResponse,
  ListLocationsResponse,
  ListOrganizationsResponse,
  ListPartnersResponse,
  SyncLegacyBranchesResponse,
  UpdateLocationBody,
  UpdateLocationParams,
  UpdateLocationResponse,
} from "@workspace/api-zod";
import {
  brandsTable,
  branchesTable,
  db,
  auditLogsTable,
  locationsTable,
  organizationsTable,
  partnerBrandsTable,
  partnersTable,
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

async function visibleLocations(context: AccessContext) {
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

async function recordTenancyAudit(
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
      const [location] = await db.insert(locationsTable).values({
        ...parsed.data,
        partnerId: parsed.data.partnerId ?? null,
        brandId: parsed.data.brandId ?? null,
        address: parsed.data.address ?? "",
        status: parsed.data.partnerId ? "active" : "unassigned",
      }).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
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
  requirePermission("tenancy.write", { platformOnly: true }),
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
      const [location] = await db.update(locationsTable)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(locationsTable.id, params.data.id))
        .returning();
      if (!location) {
        res.status(404).json({ error: "Location not found." });
        return;
      }
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "location",
        location.id,
        { partnerId: location.partnerId, brandId: location.brandId, locationName: location.locationName, address: location.address, status: location.status },
        { partnerId: before.partnerId, brandId: before.brandId, locationName: before.locationName, address: before.address, status: before.status },
      );
      res.json(UpdateLocationResponse.parse(location));
    } catch (error) {
      next(error);
    }
  },
);

export default router;
