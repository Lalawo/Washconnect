import { syncSiteOperationServices } from "../lib/siteOperationServices";
import { Router, type IRouter } from "express";
import {
  CreateOperationServiceBody,
  CreateStandardServiceCatalogItemBody,
  ListOperationServicesQueryParams,
  ListOperationServicesResponseItem,
  ListStandardServiceCatalogItemsResponse,
  ListStandardServiceCatalogItemsResponseItem,
  UpdateOperationServiceBody,
  UpdateOperationServiceParams,
  UpdateStandardServiceCatalogItemBody,
  UpdateStandardServiceCatalogItemParams,
  UpdateStandardServiceCatalogItemResponse,
} from "@workspace/api-zod";
import {
  branchesTable,
  db,
  locationServiceAssignmentsTable,
  serviceCatalogItemsTable,
  washServicesTable,
} from "@workspace/db";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { recordTenancyAudit } from "./tenancy";

const router: IRouter = Router();

router.get(
  "/v1/tenancy/service-catalog",
  requirePermission("tenancy.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const items = await db.select().from(serviceCatalogItemsTable)
        .orderBy(asc(serviceCatalogItemsTable.itemType), asc(serviceCatalogItemsTable.name));
      res.json(ListStandardServiceCatalogItemsResponse.parse(items));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/service-catalog",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    const parsed = CreateStandardServiceCatalogItemBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    try {
      const [item] = await db.insert(serviceCatalogItemsTable).values({
        code: parsed.data.code.trim().toUpperCase(),
        itemType: parsed.data.itemType,
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() ?? "",
      }).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "create",
        "service_catalog_item",
        item.id,
        { code: item.code, itemType: item.itemType, name: item.name },
      );
      res.status(201).json(ListStandardServiceCatalogItemsResponseItem.parse(item));
    } catch (error) {
      if (isUniqueViolation(error)) {
        res.status(409).json({ error: "Mã dịch vụ hoặc tiện ích đã tồn tại." });
        return;
      }
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/service-catalog/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    const params = UpdateStandardServiceCatalogItemParams.safeParse(req.params);
    const parsed = UpdateStandardServiceCatalogItemBody.safeParse(req.body);
    if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
      res.status(400).json({
        error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update.",
      });
      return;
    }
    try {
      const [before] = await db.select().from(serviceCatalogItemsTable)
        .where(eq(serviceCatalogItemsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Không tìm thấy mục danh mục." });
        return;
      }
      if (parsed.data.status === "suspended") {
        const [enabledAssignment] = await db.select({ id: locationServiceAssignmentsTable.id })
          .from(locationServiceAssignmentsTable)
          .where(and(
            eq(locationServiceAssignmentsTable.catalogItemId, before.id),
            eq(locationServiceAssignmentsTable.enabled, true),
            eq(locationServiceAssignmentsTable.status, "active"),
          ))
          .limit(1);
        if (enabledAssignment) {
          res.status(409).json({ error: "Hãy tạm ngưng mục này tại các trạm trước khi tạm ngưng danh mục dùng chung." });
          return;
        }
      }
      const [item] = await db.update(serviceCatalogItemsTable)
        .set({
          ...parsed.data,
          name: parsed.data.name?.trim(),
          description: parsed.data.description?.trim(),
          updatedAt: new Date(),
        })
        .where(eq(serviceCatalogItemsTable.id, params.data.id))
        .returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "service_catalog_item",
        item.id,
        { name: item.name, description: item.description, status: item.status },
        { name: before.name, description: before.description, status: before.status },
      );
      res.json(UpdateStandardServiceCatalogItemResponse.parse(item));
    } catch (error) {
      next(error);
    }
  },
);

function toApiService(service: typeof washServicesTable.$inferSelect) {
  const result = {
    ...service,
    price: Number(service.price),
  };
  return ListOperationServicesResponseItem.parse(result);
}

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const candidate = error as { code?: unknown; cause?: unknown };
  return candidate.code === "23505" || isUniqueViolation(candidate.cause, depth + 1);
}

async function branchExists(branchId: number | null): Promise<boolean> {
  if (branchId === null) return true;
  const [branch] = await db.select({ id: branchesTable.id })
    .from(branchesTable)
    .where(eq(branchesTable.id, branchId))
    .limit(1);
  return Boolean(branch);
}

router.get("/operations/services", async (req, res): Promise<void> => {
  const parsed = ListOperationServicesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const branchId = parsed.data.branchId;
  // Keep the counter's service list in line with the site configuration.
  if (branchId) await syncSiteOperationServices(branchId).catch((error) => req.log?.warn({ err: error }, "Could not sync site services"));
  const filter = branchId
    ? or(isNull(washServicesTable.branchId), eq(washServicesTable.branchId, branchId))
    : undefined;
  const services = await db.select().from(washServicesTable)
    .where(filter)
    .orderBy(asc(washServicesTable.sortOrder), asc(washServicesTable.code));
  res.json(services.map(toApiService));
});

router.post("/operations/services", async (req, res): Promise<void> => {
  const parsed = CreateOperationServiceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!(await branchExists(parsed.data.branchId))) {
    res.status(404).json({ error: "Không tìm thấy cơ sở." });
    return;
  }
  try {
    const [service] = await db.insert(washServicesTable)
      .values({ ...parsed.data, price: String(parsed.data.price) })
      .returning();
    res.status(201).json(toApiService(service));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã dịch vụ đã được dùng trong phạm vi này." });
      return;
    }
    throw error;
  }
});

router.patch("/operations/services/:id", async (req, res): Promise<void> => {
  const params = UpdateOperationServiceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateOperationServiceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!Object.keys(parsed.data).length) {
    res.status(400).json({ error: "Cần cung cấp ít nhất một trường để cập nhật." });
    return;
  }
  if ("branchId" in parsed.data && !(await branchExists(parsed.data.branchId ?? null))) {
    res.status(404).json({ error: "Không tìm thấy cơ sở." });
    return;
  }
  try {
    const { price, ...rest } = parsed.data;
    const update = {
      ...rest,
      ...(price !== undefined ? { price: String(price) } : {}),
      updatedAt: new Date(),
    };
    const [service] = await db.update(washServicesTable)
      .set(update)
      .where(eq(washServicesTable.id, params.data.id))
      .returning();
    if (!service) {
      res.status(404).json({ error: "Không tìm thấy dịch vụ." });
      return;
    }
    res.json(toApiService(service));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã dịch vụ đã được dùng trong phạm vi này." });
      return;
    }
    throw error;
  }
});

export default router;
