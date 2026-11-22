import { Router, type IRouter } from "express";
import {
  CreateOperationServiceBody,
  ListOperationServicesQueryParams,
  ListOperationServicesResponseItem,
  UpdateOperationServiceBody,
  UpdateOperationServiceParams,
} from "@workspace/api-zod";
import { auditLogsTable, branchesTable, db, washServicesTable } from "@workspace/db";
import { asc, eq, isNull, or } from "drizzle-orm";
import { requirePermission } from "../lib/access-control";

const router: IRouter = Router();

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

router.get("/operations/services", requirePermission("operations.read"), async (req, res): Promise<void> => {
  const parsed = ListOperationServicesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const branchId = parsed.data.branchId;
  const filter = branchId
    ? or(isNull(washServicesTable.branchId), eq(washServicesTable.branchId, branchId))
    : undefined;
  const services = await db.select().from(washServicesTable)
    .where(filter)
    .orderBy(asc(washServicesTable.sortOrder), asc(washServicesTable.code));
  res.json(services.map(toApiService));
});

router.post("/operations/services", requirePermission("operations.write", { platformOnly: true }), async (req, res): Promise<void> => {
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
    const service = await db.transaction(async (tx) => {
      const [created] = await tx.insert(washServicesTable)
        .values({ ...parsed.data, price: String(parsed.data.price) })
        .returning();
      const userId = (res.locals.appUser as { id?: string } | undefined)?.id ?? null;
      await tx.insert(auditLogsTable).values({
        userId,
        portalType: "super_admin",
        action: "created",
        module: "service_catalog",
        entityType: "wash_service",
        entityId: String(created!.id),
        beforeData: null,
        afterData: toApiService(created!),
      });
      return created!;
    });
    res.status(201).json(toApiService(service));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã dịch vụ đã được dùng trong phạm vi này." });
      return;
    }
    throw error;
  }
});

router.patch("/operations/services/:id", requirePermission("operations.write", { platformOnly: true }), async (req, res): Promise<void> => {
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
    const service = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(washServicesTable)
        .where(eq(washServicesTable.id, params.data.id)).for("update").limit(1);
      if (!before) return null;
      const [updatedService] = await tx.update(washServicesTable)
        .set(update)
        .where(eq(washServicesTable.id, params.data.id))
        .returning();
      if (!updatedService) return null;
      const userId = (res.locals.appUser as { id?: string } | undefined)?.id ?? null;
      await tx.insert(auditLogsTable).values({
        userId,
        portalType: "super_admin",
        action: "updated",
        module: "service_catalog",
        entityType: "wash_service",
        entityId: String(updatedService.id),
        beforeData: toApiService(before),
        afterData: toApiService(updatedService),
      });
      return updatedService;
    });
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
