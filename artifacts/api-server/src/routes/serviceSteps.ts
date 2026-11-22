import { Router, type IRouter } from "express";
import {
  CreateServiceStepBody,
  UpdateServiceStepBody,
  UpdateServiceStepParams,
} from "@workspace/api-zod";
import { auditLogsTable, db, serviceStepsTable } from "@workspace/db";
import { asc, eq } from "drizzle-orm";
import { type AccessContext } from "../lib/access-control";

const router: IRouter = Router();

function toApiStep(step: typeof serviceStepsTable.$inferSelect) {
  return {
    ...step,
    pricePerMinute: Number(step.pricePerMinute),
  };
}

function auditSnapshot(step: ReturnType<typeof toApiStep>) {
  return {
    name: step.name,
    nameVi: step.nameVi,
    code: step.code,
    deviceCode: step.deviceCode,
    pricePerMinute: step.pricePerMinute,
    sequence: step.sequence,
    icon: step.icon,
    description: step.description,
  };
}

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const candidate = error as { code?: unknown; cause?: unknown };
  return candidate.code === "23505" || isUniqueViolation(candidate.cause, depth + 1);
}

router.get("/service-steps", async (_req, res): Promise<void> => {
  const steps = await db.select().from(serviceStepsTable).orderBy(asc(serviceStepsTable.sequence));
  res.json(steps.map(toApiStep));
});

router.post("/service-steps", async (req, res): Promise<void> => {
  const parsed = CreateServiceStepBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const context = res.locals.accessContext as AccessContext;
  try {
    const step = await db.transaction(async (tx) => {
      const [created] = await tx.insert(serviceStepsTable).values({
        ...parsed.data,
        pricePerMinute: String(parsed.data.pricePerMinute),
      }).returning();
      const apiStep = toApiStep(created);
      await tx.insert(auditLogsTable).values({
        userId: context.user.id,
        portalType: "super_admin",
        action: "created",
        module: "service_steps",
        entityType: "service_step",
        entityId: String(created.id),
        afterData: auditSnapshot(apiStep),
      });
      return apiStep;
    });
    res.status(201).json(step);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã bước dịch vụ đã được sử dụng." });
      return;
    }
    throw error;
  }
});

router.patch("/service-steps/:id", async (req, res): Promise<void> => {
  const params = UpdateServiceStepParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateServiceStepBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!Object.keys(parsed.data).length) {
    res.status(400).json({ error: "Cần cung cấp ít nhất một trường để cập nhật." });
    return;
  }

  const context = res.locals.accessContext as AccessContext;
  const updated = await db.transaction(async (tx) => {
    const [before] = await tx.select().from(serviceStepsTable)
      .where(eq(serviceStepsTable.id, params.data.id))
      .limit(1);
    if (!before) return null;

    const { pricePerMinute, ...rest } = parsed.data;
    const [after] = await tx.update(serviceStepsTable).set({
      ...rest,
      ...(pricePerMinute !== undefined ? { pricePerMinute: String(pricePerMinute) } : {}),
    }).where(eq(serviceStepsTable.id, params.data.id)).returning();
    const apiStep = toApiStep(after);
    await tx.insert(auditLogsTable).values({
      userId: context.user.id,
      portalType: "super_admin",
      action: "updated",
      module: "service_steps",
      entityType: "service_step",
      entityId: String(after.id),
      beforeData: auditSnapshot(toApiStep(before)),
      afterData: auditSnapshot(apiStep),
    });
    return apiStep;
  });
  if (!updated) {
    res.status(404).json({ error: "Không tìm thấy bước dịch vụ." });
    return;
  }
  res.json(updated);
});

export default router;
