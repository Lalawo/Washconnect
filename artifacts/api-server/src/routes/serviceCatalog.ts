import { Router, type IRouter } from "express";
import {
  CreateOperationServiceBody,
  ListOperationServicesQueryParams,
  ListOperationServicesResponseItem,
  UpdateOperationServiceBody,
  UpdateOperationServiceParams,
} from "@workspace/api-zod";
import { branchesTable, db, washServicesTable } from "@workspace/db";
import { asc, eq, isNull, or } from "drizzle-orm";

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

router.get("/operations/services", async (req, res): Promise<void> => {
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
