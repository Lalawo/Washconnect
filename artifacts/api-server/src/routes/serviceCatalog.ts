import { Router, type IRouter } from "express";
import { requireManager, requireStaff } from "../lib/auth-session";
import {
  CreateOperationServiceBody,
  ListOperationServicesQueryParams,
  ListOperationServicesResponseItem,
  UpdateOperationServiceBody,
  UpdateOperationServiceParams,
  type OperationServicePricingRuleInput,
} from "@workspace/api-zod";
import { branchesTable, db, washServicesTable } from "@workspace/db";
import { asc, eq, isNull, or } from "drizzle-orm";
import type { WashServicePricingRule } from "@workspace/db";

const router: IRouter = Router();

function toApiService(service: typeof washServicesTable.$inferSelect) {
  const pricingRules = service.pricingRules.length
    ? service.pricingRules
    : service.vehicleTypes.flatMap((vehicleType) =>
        service.modes.map((mode) => ({
          vehicleType,
          mode,
          price: Number(service.price),
        })),
      );
  const result = {
    ...service,
    price: Number(service.price),
    pricingRules,
  };
  return ListOperationServicesResponseItem.parse(result);
}

function uniquePricingRules(rules: OperationServicePricingRuleInput[]): boolean {
  const keys = rules.map((rule) => `${rule.vehicleType}:${rule.mode}`);
  return new Set(keys).size === keys.length;
}

function defaultPricingRules(
  vehicleTypes: string[],
  modes: string[],
  price: number,
): WashServicePricingRule[] {
  return vehicleTypes.flatMap((vehicleType) =>
    modes.map((mode) => ({
      vehicleType: vehicleType as WashServicePricingRule["vehicleType"],
      mode: mode as WashServicePricingRule["mode"],
      price,
    })),
  );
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
  if (!requireStaff(res)) return;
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
  if (!requireManager(res)) return;
  const parsed = CreateOperationServiceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!(await branchExists(parsed.data.branchId))) {
    res.status(404).json({ error: "Không tìm thấy cơ sở." });
    return;
  }
  const pricingRules =
    parsed.data.pricingRules ??
    defaultPricingRules(parsed.data.vehicleTypes, parsed.data.modes, parsed.data.price);
  if (!pricingRules.length || !uniquePricingRules(pricingRules)) {
    res.status(400).json({ error: "Mỗi loại xe và hình thức rửa chỉ được cấu hình một lần." });
    return;
  }
  const configuredTypes = [...new Set(pricingRules.map((rule) => rule.vehicleType))];
  const configuredModes = [...new Set(pricingRules.map((rule) => rule.mode))];
  try {
    const [service] = await db.insert(washServicesTable)
      .values({
        ...parsed.data,
        vehicleTypes: configuredTypes,
        modes: configuredModes,
        pricingRules,
        price: String(parsed.data.price),
      })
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
  if (!requireManager(res)) return;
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
  const [existingService] = await db
    .select()
    .from(washServicesTable)
    .where(eq(washServicesTable.id, params.data.id))
    .limit(1);
  if (!existingService) {
    res.status(404).json({ error: "Không tìm thấy dịch vụ." });
    return;
  }
  try {
    const { price, pricingRules: suppliedRules, ...rest } = parsed.data;
    const updatesCompatibility = suppliedRules !== undefined || rest.vehicleTypes !== undefined || rest.modes !== undefined || price !== undefined;
    const normalizedRules = suppliedRules
      ? suppliedRules
      : updatesCompatibility
        ? defaultPricingRules(
            rest.vehicleTypes ?? existingService.vehicleTypes,
            rest.modes ?? existingService.modes,
            price ?? Number(existingService.price),
          )
        : undefined;
    if (normalizedRules && (!normalizedRules.length || !uniquePricingRules(normalizedRules))) {
      res.status(400).json({ error: "Mỗi loại xe và hình thức rửa chỉ được cấu hình một lần." });
      return;
    }
    const update = {
      ...rest,
      ...(price !== undefined ? { price: String(price) } : {}),
      ...(normalizedRules
        ? {
            pricingRules: normalizedRules,
            vehicleTypes: [...new Set(normalizedRules.map((rule) => rule.vehicleType))],
            modes: [...new Set(normalizedRules.map((rule) => rule.mode))],
          }
        : {}),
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
