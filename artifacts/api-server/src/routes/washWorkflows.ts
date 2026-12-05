import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import {
  db,
  devicesTable,
  locationBaysTable,
  locationsTable,
  machineSessionsTable,
  partnersTable,
  washOrdersTable,
  washSessionStepsTable,
  washStageDurationOverridesTable,
  washStagesTable,
  washVisitsTable,
  washWorkflowAssignmentsTable,
  washWorkflowChangeLogsTable,
  washWorkflowStagesTable,
  washWorkflowVersionsTable,
  washWorkflowsTable,
  type WashStage,
  type WashWorkflow,
  type WashWorkflowAssignment,
  type WashWorkflowStage,
  type WashWorkflowVersion,
} from "@workspace/db";
import {
  ConfirmWashSessionStepBody,
  CreateWashStageBody,
  CreateWashWorkflowAssignmentBody,
  CreateWashWorkflowBody,
  GetEffectiveWashWorkflowsQueryParams,
  GetWashMonitorQueryParams,
  GetWashStagePerformanceQueryParams,
  ListWashWorkflowAssignmentsQueryParams,
  ReplaceWashStageDurationOverridesBody,
  ReplaceWashWorkflowStagesBody,
  UpdateWashStageBody,
  UpdateWashWorkflowAssignmentBody,
  UpdateWashWorkflowBody,
} from "@workspace/api-zod";
import {
  hasBranchAccess,
  hasBranchPermission,
  requirePermission,
  type AccessContext,
} from "../lib/access-control";
import { applyOutcome, currentStepNo, loadSteps, persist, stepViews, toState } from "../lib/washSessionRunner";
import { advance, applyAction, phase, type StepAction } from "../lib/washTimer";
import { grantingAssignment, overrideProblem, resolveWorkflows, type WashModelCode } from "../lib/washWorkflow";

const router: IRouter = Router();
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Scope = "PLATFORM" | "PARTNER" | "SITE";

const read = requirePermission("tenancy.read");
const write = requirePermission("tenancy.write");
const platformWrite = requirePermission("tenancy.write", { platformOnly: true });

function fail(res: Response, status: number, code: string, error: string) {
  res.status(status).json({ error, code });
}
function ctx(res: Response) {
  return res.locals.accessContext as AccessContext;
}
function isUnique(error: unknown): boolean {
  const value = error as { code?: string; cause?: unknown };
  return value?.code === "23505" || (value?.cause ? isUnique(value.cause) : false);
}
const iso = (value: Date | null | undefined) => value?.toISOString() ?? null;

async function logChange(
  tx: Tx,
  entityType: string,
  entityId: string,
  action: string,
  before: unknown,
  after: unknown,
  actorId: string | null,
) {
  await tx.insert(washWorkflowChangeLogsTable).values({
    entityType,
    entityId,
    action,
    before: (before ?? null) as Record<string, unknown> | null,
    after: (after ?? null) as Record<string, unknown> | null,
    actorId,
  });
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

function stageView(stage: WashStage) {
  return {
    id: stage.id,
    stageCode: stage.stageCode,
    stageName: stage.stageName,
    stageCategory: stage.stageCategory,
    description: stage.description,
    defaultDurationSec: stage.defaultDurationSec,
    minDurationSec: stage.minDurationSec,
    maxDurationSec: stage.maxDurationSec,
    controlType: stage.controlType,
    requiresDevice: stage.requiresDevice,
    requiresConfirmation: stage.requiresConfirmation,
    autoAdvance: stage.autoAdvance,
    deviceFunction: stage.deviceFunction,
    status: stage.status,
    updatedAt: stage.updatedAt.toISOString(),
  };
}

function workflowStageView(stage: WashWorkflowStage) {
  return {
    sequenceNo: stage.sequenceNo,
    stageCode: stage.stageCode,
    stageName: stage.stageName,
    durationMode: stage.durationMode,
    targetDurationSec: stage.targetDurationSec,
    minDurationSec: stage.minDurationSec,
    maxDurationSec: stage.maxDurationSec,
    countdownEnabled: stage.countdownEnabled,
    autoStart: stage.autoStart,
    autoComplete: stage.autoComplete,
    autoAdvance: stage.autoAdvance,
    requiresConfirmation: stage.requiresConfirmation,
    confirmationBy: stage.confirmationBy,
    controlType: stage.controlType,
    deviceFunction: stage.deviceFunction,
    warningBeforeSec: stage.warningBeforeSec,
    timeoutAction: stage.timeoutAction,
    pauseAllowed: stage.pauseAllowed,
    overtimeLimitSec: stage.overtimeLimitSec,
  };
}

function workflowView(workflow: WashWorkflow, versions: WashWorkflowVersion[]) {
  const published = versions.find((version) => version.status === "published");
  return {
    id: workflow.id,
    workflowCode: workflow.workflowCode,
    workflowName: workflow.workflowName,
    washModel: workflow.platformModelCode as WashModelCode,
    description: workflow.description,
    allowManualOverride: workflow.allowManualOverride,
    status: workflow.status,
    publishedVersion: published?.versionNo ?? null,
    draftVersionId: versions.find((version) => version.status === "draft")?.id ?? null,
    totalTargetDurationSec: published?.totalTargetDurationSec ?? null,
  };
}

async function workflowDetail(executor: Tx | typeof db, workflowId: string) {
  const [workflow] = await executor.select().from(washWorkflowsTable).where(eq(washWorkflowsTable.id, workflowId)).limit(1);
  if (!workflow) return null;
  const versions = await executor.select().from(washWorkflowVersionsTable)
    .where(eq(washWorkflowVersionsTable.workflowId, workflowId))
    .orderBy(desc(washWorkflowVersionsTable.versionNo));
  const stages = versions.length
    ? await executor.select().from(washWorkflowStagesTable)
      .where(inArray(washWorkflowStagesTable.workflowVersionId, versions.map((version) => version.id)))
      .orderBy(asc(washWorkflowStagesTable.sequenceNo))
    : [];
  return {
    workflow: workflowView(workflow, versions),
    versions: versions.map((version) => ({
      id: version.id,
      workflowId: version.workflowId,
      versionNo: version.versionNo,
      versionName: version.versionName,
      status: version.status,
      totalTargetDurationSec: version.totalTargetDurationSec,
      changeNote: version.changeNote,
      publishedAt: iso(version.publishedAt),
      createdAt: version.createdAt.toISOString(),
      stages: stages.filter((stage) => stage.workflowVersionId === version.id).map(workflowStageView),
    })),
  };
}

async function assignmentView(executor: Tx | typeof db, assignment: WashWorkflowAssignment) {
  const [workflow] = await executor.select().from(washWorkflowsTable).where(eq(washWorkflowsTable.id, assignment.workflowId)).limit(1);
  const overrides = await executor.select().from(washStageDurationOverridesTable)
    .where(eq(washStageDurationOverridesTable.assignmentId, assignment.id))
    .orderBy(asc(washStageDurationOverridesTable.stageCode));
  return {
    id: assignment.id,
    workflowId: assignment.workflowId,
    workflowCode: workflow!.workflowCode,
    workflowName: workflow!.workflowName,
    washModel: workflow!.platformModelCode as WashModelCode,
    pinnedVersionId: assignment.pinnedVersionId,
    scopeType: assignment.scopeType as Scope,
    partnerId: assignment.partnerId,
    locationId: assignment.locationId,
    isDefault: assignment.isDefault,
    allowOverride: assignment.allowOverride,
    maxAdjustmentPercent: Number(assignment.maxAdjustmentPercent),
    effectiveFrom: assignment.effectiveFrom.toISOString(),
    effectiveTo: iso(assignment.effectiveTo),
    status: assignment.status,
    approvedAt: iso(assignment.approvedAt),
    overrides: overrides.map((item) => ({ stageCode: item.stageCode, targetDurationSec: item.targetDurationSec, reason: item.reason })),
  };
}

// ---------------------------------------------------------------------------
// Scope checks (Platform → Partner → Site)
// ---------------------------------------------------------------------------

const LEVEL = { VIEW: 1, MANAGE: 2, ADMIN: 3 } as Record<string, number>;

function partnerAccess(context: AccessContext, partnerId: string, write: boolean) {
  if (context.isPlatformAdmin) return true;
  return context.scopes.some((scope) => scope.scopeType === "PARTNER" && scope.scopeId === partnerId
    && (LEVEL[scope.accessLevel] ?? 0) >= (write ? 2 : 1));
}

async function siteAccess(context: AccessContext, locationId: string, permission: string) {
  const [location] = await db.select().from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
  if (!location) return { location: null, allowed: false };
  if (context.isPlatformAdmin) return { location, allowed: true };
  const allowed = location.legacyBranchId !== null
    && hasBranchAccess(context, location.legacyBranchId)
    && hasBranchPermission(context, location.legacyBranchId, permission);
  return { location, allowed };
}

async function canManageAssignment(context: AccessContext, assignment: Pick<WashWorkflowAssignment, "scopeType" | "partnerId" | "locationId">) {
  if (context.isPlatformAdmin) return true;
  if (assignment.scopeType === "PLATFORM") return false;
  if (assignment.scopeType === "PARTNER") return partnerAccess(context, assignment.partnerId!, true);
  return (await siteAccess(context, assignment.locationId!, "tenancy.write")).allowed;
}

// ---------------------------------------------------------------------------
// Stage master
// ---------------------------------------------------------------------------

router.get("/v1/wash-stages", read, async (_req, res): Promise<void> => {
  const stages = await db.select().from(washStagesTable).orderBy(asc(washStagesTable.stageCode));
  res.json(stages.map(stageView));
});

function stageLimitsProblem(values: { defaultDurationSec: number; minDurationSec: number; maxDurationSec: number }) {
  const { defaultDurationSec: def, minDurationSec: min, maxDurationSec: max } = values;
  return min <= def && def <= max ? null : "Cần thỏa: tối thiểu ≤ mặc định ≤ tối đa.";
}

router.post("/v1/wash-stages", platformWrite, async (req, res): Promise<void> => {
  const parsed = CreateWashStageBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const body = parsed.data;
  const values = {
    stageCode: body.stageCode,
    stageName: body.stageName,
    stageCategory: body.stageCategory ?? "other",
    description: body.description ?? "",
    defaultDurationSec: body.defaultDurationSec ?? 30,
    minDurationSec: body.minDurationSec ?? 0,
    maxDurationSec: body.maxDurationSec ?? 600,
    controlType: body.controlType,
    requiresDevice: body.requiresDevice ?? (body.controlType === "DEVICE" || body.controlType === "TIMER_DEVICE"),
    requiresConfirmation: body.requiresConfirmation ?? body.controlType === "MANUAL",
    autoAdvance: body.autoAdvance ?? true,
    deviceFunction: body.deviceFunction ?? null,
  };
  const problem = stageLimitsProblem(values);
  if (problem) {
    fail(res, 400, "INVALID_DURATION", problem);
    return;
  }
  try {
    const stage = await db.transaction(async (tx) => {
      const [created] = await tx.insert(washStagesTable).values(values).returning();
      await logChange(tx, "wash_stage", created!.id, "create", null, values, ctx(res).user.id);
      return created!;
    });
    res.status(201).json(stageView(stage));
  } catch (error) {
    if (isUnique(error)) {
      fail(res, 409, "CODE_EXISTS", "Mã công đoạn đã tồn tại.");
      return;
    }
    throw error;
  }
});

router.patch("/v1/wash-stages/:stageId", platformWrite, async (req, res): Promise<void> => {
  const parsed = UpdateWashStageBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const [stage] = await db.select().from(washStagesTable).where(eq(washStagesTable.id, String(req.params.stageId))).limit(1);
  if (!stage) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy công đoạn.");
    return;
  }
  const next = { ...stage, ...Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined)) };
  const problem = stageLimitsProblem(next);
  if (problem) {
    fail(res, 400, "INVALID_DURATION", problem);
    return;
  }
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(washStagesTable).set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(washStagesTable.id, stage.id)).returning();
    await logChange(tx, "wash_stage", stage.id, "update", stageView(stage), parsed.data, ctx(res).user.id);
    return row!;
  });
  res.json(stageView(updated));
});

// ---------------------------------------------------------------------------
// Workflows and versions
// ---------------------------------------------------------------------------

router.get("/v1/wash-workflows", read, async (req, res): Promise<void> => {
  const model = req.query.washModel === "SELF_WASH" || req.query.washModel === "AUTOMATIC_WASH" ? req.query.washModel : null;
  const workflows = await db.select().from(washWorkflowsTable)
    .where(model ? eq(washWorkflowsTable.platformModelCode, model) : undefined)
    .orderBy(asc(washWorkflowsTable.workflowCode));
  const versions = workflows.length
    ? await db.select().from(washWorkflowVersionsTable)
      .where(inArray(washWorkflowVersionsTable.workflowId, workflows.map((workflow) => workflow.id)))
    : [];
  res.json(workflows.map((workflow) => workflowView(workflow, versions.filter((version) => version.workflowId === workflow.id))));
});

async function copyStages(tx: Tx, fromVersionId: string, toVersionId: string) {
  const stages = await tx.select().from(washWorkflowStagesTable)
    .where(eq(washWorkflowStagesTable.workflowVersionId, fromVersionId));
  if (stages.length) {
    await tx.insert(washWorkflowStagesTable).values(stages.map(({ id: _id, workflowVersionId: _v, ...rest }) => ({ ...rest, workflowVersionId: toVersionId })));
  }
  return stages.reduce((sum, stage) => sum + stage.targetDurationSec, 0);
}

router.post("/v1/wash-workflows", platformWrite, async (req, res): Promise<void> => {
  const parsed = CreateWashWorkflowBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const body = parsed.data;
  try {
    const result = await db.transaction(async (tx) => {
      let source: { versionId: string } | null = null;
      if (body.cloneFromWorkflowCode) {
        const [from] = await tx.select({ versionId: washWorkflowVersionsTable.id }).from(washWorkflowVersionsTable)
          .innerJoin(washWorkflowsTable, eq(washWorkflowsTable.id, washWorkflowVersionsTable.workflowId))
          .where(and(eq(washWorkflowsTable.workflowCode, body.cloneFromWorkflowCode), eq(washWorkflowVersionsTable.status, "published")))
          .limit(1);
        if (!from) return { error: "SOURCE_NOT_FOUND" as const };
        source = from;
      }
      const [workflow] = await tx.insert(washWorkflowsTable).values({
        workflowCode: body.workflowCode,
        workflowName: body.workflowName,
        platformModelCode: body.washModel,
        description: body.description ?? "",
        allowManualOverride: body.allowManualOverride ?? true,
        createdBy: ctx(res).user.id,
      }).returning();
      const [version] = await tx.insert(washWorkflowVersionsTable).values({
        workflowId: workflow!.id,
        versionNo: 1,
        versionName: "Bản nháp 1",
        status: "draft",
        createdBy: ctx(res).user.id,
      }).returning();
      if (source) {
        const total = await copyStages(tx, source.versionId, version!.id);
        await tx.update(washWorkflowVersionsTable).set({ totalTargetDurationSec: total }).where(eq(washWorkflowVersionsTable.id, version!.id));
      }
      await logChange(tx, "wash_workflow", workflow!.id, "create", null, body, ctx(res).user.id);
      return { detail: await workflowDetail(tx, workflow!.id) };
    });
    if ("error" in result) {
      fail(res, 404, "SOURCE_NOT_FOUND", "Không tìm thấy quy trình nguồn đã phát hành.");
      return;
    }
    res.status(201).json(result.detail);
  } catch (error) {
    if (isUnique(error)) {
      fail(res, 409, "CODE_EXISTS", "Mã quy trình đã tồn tại.");
      return;
    }
    throw error;
  }
});

router.get("/v1/wash-workflows/:workflowId", read, async (req, res): Promise<void> => {
  const detail = await workflowDetail(db, String(req.params.workflowId));
  if (!detail) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy quy trình.");
    return;
  }
  res.json(detail);
});

router.patch("/v1/wash-workflows/:workflowId", platformWrite, async (req, res): Promise<void> => {
  const parsed = UpdateWashWorkflowBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const workflowId = String(req.params.workflowId);
  const detail = await db.transaction(async (tx) => {
    const [before] = await tx.select().from(washWorkflowsTable).where(eq(washWorkflowsTable.id, workflowId)).for("update");
    if (!before) return null;
    await tx.update(washWorkflowsTable).set({ ...parsed.data, updatedAt: new Date() }).where(eq(washWorkflowsTable.id, workflowId));
    await logChange(tx, "wash_workflow", workflowId, "update", before, parsed.data, ctx(res).user.id);
    return workflowDetail(tx, workflowId);
  });
  if (!detail) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy quy trình.");
    return;
  }
  res.json(detail);
});

router.post("/v1/wash-workflows/:workflowId/versions", platformWrite, async (req, res): Promise<void> => {
  const workflowId = String(req.params.workflowId);
  const detail = await db.transaction(async (tx) => {
    const [workflow] = await tx.select().from(washWorkflowsTable).where(eq(washWorkflowsTable.id, workflowId)).for("update");
    if (!workflow) return null;
    const versions = await tx.select().from(washWorkflowVersionsTable)
      .where(eq(washWorkflowVersionsTable.workflowId, workflowId)).orderBy(desc(washWorkflowVersionsTable.versionNo));
    if (!versions.some((version) => version.status === "draft")) {
      const base = versions.find((version) => version.status === "published") ?? versions[0];
      const [draft] = await tx.insert(washWorkflowVersionsTable).values({
        workflowId,
        versionNo: (versions[0]?.versionNo ?? 0) + 1,
        versionName: `Bản nháp ${(versions[0]?.versionNo ?? 0) + 1}`,
        status: "draft",
        createdBy: ctx(res).user.id,
      }).returning();
      if (base) {
        const total = await copyStages(tx, base.id, draft!.id);
        await tx.update(washWorkflowVersionsTable).set({ totalTargetDurationSec: total }).where(eq(washWorkflowVersionsTable.id, draft!.id));
      }
      await logChange(tx, "wash_workflow_version", draft!.id, "create_draft", null, { fromVersion: base?.versionNo ?? null }, ctx(res).user.id);
    }
    return workflowDetail(tx, workflowId);
  });
  if (!detail) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy quy trình.");
    return;
  }
  res.status(201).json(detail);
});

router.put("/v1/wash-workflow-versions/:versionId/stages", platformWrite, async (req, res): Promise<void> => {
  const parsed = ReplaceWashWorkflowStagesBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const versionId = String(req.params.versionId);
  const result = await db.transaction(async (tx) => {
    const [version] = await tx.select().from(washWorkflowVersionsTable).where(eq(washWorkflowVersionsTable.id, versionId)).for("update");
    if (!version) return { status: 404, code: "NOT_FOUND", error: "Không tìm thấy phiên bản." } as const;
    if (version.status !== "draft") return { status: 409, code: "VERSION_LOCKED", error: "Chỉ sửa được bản nháp; hãy tạo bản nháp mới." } as const;
    const codes = [...new Set(parsed.data.stages.map((stage) => stage.stageCode))];
    const masters = await tx.select().from(washStagesTable).where(inArray(washStagesTable.stageCode, codes));
    const rows: Array<typeof washWorkflowStagesTable.$inferInsert> = [];
    for (const [index, input] of parsed.data.stages.entries()) {
      const master = masters.find((stage) => stage.stageCode === input.stageCode && stage.status === "active");
      if (!master) return { status: 422, code: "STAGE_NOT_FOUND", error: `Công đoạn ${input.stageCode} không có hoặc đã ngưng.` } as const;
      const controlType = input.controlType ?? master.controlType;
      const min = input.minDurationSec ?? master.minDurationSec;
      const max = input.maxDurationSec ?? master.maxDurationSec;
      if (!(min <= input.targetDurationSec && input.targetDurationSec <= max)) {
        return { status: 422, code: "DURATION_OUT_OF_RANGE", error: `${master.stageName}: thời gian phải trong khoảng ${min}–${max} giây.` } as const;
      }
      const timerDriven = controlType === "TIMER" || controlType === "TIMER_DEVICE";
      rows.push({
        workflowVersionId: version.id,
        stageId: master.id,
        sequenceNo: index + 1,
        stageCode: master.stageCode,
        stageName: input.stageName?.trim() || master.stageName,
        durationMode: input.durationMode ?? (controlType === "MANUAL" ? "MANUAL" : "FIXED"),
        targetDurationSec: input.targetDurationSec,
        minDurationSec: min,
        maxDurationSec: max,
        countdownEnabled: input.countdownEnabled ?? true,
        autoStart: input.autoStart ?? index === 0,
        autoComplete: input.autoComplete ?? timerDriven,
        autoAdvance: input.autoAdvance ?? master.autoAdvance,
        requiresConfirmation: input.requiresConfirmation ?? master.requiresConfirmation,
        confirmationBy: input.confirmationBy ?? "any",
        controlType,
        deviceFunction: input.deviceFunction === undefined ? master.deviceFunction : input.deviceFunction,
        warningBeforeSec: input.warningBeforeSec ?? 0,
        timeoutAction: input.timeoutAction ?? (timerDriven ? "advance" : "wait"),
        pauseAllowed: input.pauseAllowed ?? false,
        overtimeLimitSec: input.overtimeLimitSec ?? null,
      });
    }
    const before = await tx.select().from(washWorkflowStagesTable).where(eq(washWorkflowStagesTable.workflowVersionId, version.id));
    await tx.delete(washWorkflowStagesTable).where(eq(washWorkflowStagesTable.workflowVersionId, version.id));
    await tx.insert(washWorkflowStagesTable).values(rows);
    await tx.update(washWorkflowVersionsTable).set({
      totalTargetDurationSec: rows.reduce((sum, row) => sum + (row.targetDurationSec ?? 0), 0),
      versionName: parsed.data.versionName ?? version.versionName,
      changeNote: parsed.data.changeNote ?? version.changeNote,
    }).where(eq(washWorkflowVersionsTable.id, version.id));
    await logChange(tx, "wash_workflow_version", version.id, "replace_stages",
      { stages: before.map(workflowStageView) }, { stages: rows }, ctx(res).user.id);
    return { detail: await workflowDetail(tx, version.workflowId) };
  });
  if ("error" in result) {
    const problem = result as { status: number; code: string; error: string };
    fail(res, problem.status, problem.code, problem.error);
    return;
  }
  res.json(result.detail);
});

router.post("/v1/wash-workflow-versions/:versionId/publish", platformWrite, async (req, res): Promise<void> => {
  const versionId = String(req.params.versionId);
  const result = await db.transaction(async (tx) => {
    const [version] = await tx.select().from(washWorkflowVersionsTable).where(eq(washWorkflowVersionsTable.id, versionId)).for("update");
    if (!version) return { status: 404, code: "NOT_FOUND", error: "Không tìm thấy phiên bản." } as const;
    if (version.status !== "draft") return { status: 409, code: "VERSION_LOCKED", error: "Phiên bản này đã phát hành hoặc đã ngưng." } as const;
    const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(washWorkflowStagesTable)
      .where(eq(washWorkflowStagesTable.workflowVersionId, version.id));
    if (!count?.n) return { status: 409, code: "EMPTY_VERSION", error: "Bản nháp chưa có công đoạn nào." } as const;
    await tx.update(washWorkflowVersionsTable).set({ status: "retired" }).where(and(
      eq(washWorkflowVersionsTable.workflowId, version.workflowId),
      eq(washWorkflowVersionsTable.status, "published"),
    ));
    await tx.update(washWorkflowVersionsTable).set({
      status: "published",
      publishedAt: new Date(),
      publishedBy: ctx(res).user.id,
    }).where(eq(washWorkflowVersionsTable.id, version.id));
    await logChange(tx, "wash_workflow_version", version.id, "publish", null, { versionNo: version.versionNo }, ctx(res).user.id);
    return { detail: await workflowDetail(tx, version.workflowId) };
  });
  if ("error" in result) {
    const problem = result as { status: number; code: string; error: string };
    fail(res, problem.status, problem.code, problem.error);
    return;
  }
  res.json(result.detail);
});

// ---------------------------------------------------------------------------
// Assignments and duration overrides
// ---------------------------------------------------------------------------

router.get("/v1/wash-workflow-assignments", read, async (req, res): Promise<void> => {
  const parsed = ListWashWorkflowAssignmentsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "INVALID_QUERY", parsed.error.message);
    return;
  }
  const context = ctx(res);
  const { partnerId, locationId, status } = parsed.data;
  const rows = await db.select().from(washWorkflowAssignmentsTable).where(and(
    status ? eq(washWorkflowAssignmentsTable.status, status) : undefined,
    partnerId ? sql`(${washWorkflowAssignmentsTable.partnerId} = ${partnerId} or ${washWorkflowAssignmentsTable.scopeType} = 'PLATFORM')` : undefined,
    locationId ? sql`(${washWorkflowAssignmentsTable.locationId} = ${locationId} or ${washWorkflowAssignmentsTable.scopeType} <> 'SITE')` : undefined,
  )).orderBy(asc(washWorkflowAssignmentsTable.scopeType), asc(washWorkflowAssignmentsTable.createdAt));
  const visible: WashWorkflowAssignment[] = [];
  for (const row of rows) {
    if (context.isPlatformAdmin || row.scopeType === "PLATFORM") visible.push(row);
    else if (row.scopeType === "PARTNER" && partnerAccess(context, row.partnerId!, false)) visible.push(row);
    else if (row.scopeType === "SITE" && (await siteAccess(context, row.locationId!, "tenancy.read")).allowed) visible.push(row);
  }
  res.json(await Promise.all(visible.map((row) => assignmentView(db, row))));
});

/** Unset other defaults of the same wash model at the same scope. */
async function clearOtherDefaults(tx: Tx, assignment: WashWorkflowAssignment, model: string) {
  const siblings = await tx.select({ id: washWorkflowAssignmentsTable.id }).from(washWorkflowAssignmentsTable)
    .innerJoin(washWorkflowsTable, eq(washWorkflowsTable.id, washWorkflowAssignmentsTable.workflowId))
    .where(and(
      eq(washWorkflowAssignmentsTable.scopeType, assignment.scopeType),
      assignment.partnerId && assignment.scopeType === "PARTNER" ? eq(washWorkflowAssignmentsTable.partnerId, assignment.partnerId) : undefined,
      assignment.locationId ? eq(washWorkflowAssignmentsTable.locationId, assignment.locationId) : undefined,
      eq(washWorkflowsTable.platformModelCode, model),
      eq(washWorkflowAssignmentsTable.isDefault, true),
      ne(washWorkflowAssignmentsTable.id, assignment.id),
    ));
  if (siblings.length) {
    await tx.update(washWorkflowAssignmentsTable).set({ isDefault: false, updatedAt: new Date() })
      .where(inArray(washWorkflowAssignmentsTable.id, siblings.map((row) => row.id)));
  }
}

async function versionIdFor(tx: Tx, workflowId: string, versionNo: number | null | undefined) {
  if (!versionNo) return { id: null };
  const [version] = await tx.select().from(washWorkflowVersionsTable).where(and(
    eq(washWorkflowVersionsTable.workflowId, workflowId),
    eq(washWorkflowVersionsTable.versionNo, versionNo),
  )).limit(1);
  if (!version || version.status === "draft") return null;
  return { id: version.id };
}

router.post("/v1/wash-workflow-assignments", write, async (req, res): Promise<void> => {
  const parsed = CreateWashWorkflowAssignmentBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const body = parsed.data;
  const context = ctx(res);
  const [workflow] = await db.select().from(washWorkflowsTable).where(eq(washWorkflowsTable.workflowCode, body.workflowCode)).limit(1);
  if (!workflow) {
    fail(res, 404, "WORKFLOW_NOT_FOUND", "Không tìm thấy quy trình.");
    return;
  }
  let partnerId: string | null = null;
  let locationId: string | null = null;
  if (body.scopeType === "PLATFORM") {
    if (!context.isPlatformAdmin) {
      fail(res, 403, "SCOPE_DENIED", "Chỉ Super Admin gán cấu hình cho toàn hệ thống.");
      return;
    }
  } else if (body.scopeType === "PARTNER") {
    if (!body.partnerId || body.locationId) {
      fail(res, 400, "INVALID_SCOPE", "Gán cho đối tác cần partnerId và không có locationId.");
      return;
    }
    const [partner] = await db.select({ id: partnersTable.id }).from(partnersTable).where(eq(partnersTable.id, body.partnerId)).limit(1);
    if (!partner) {
      fail(res, 404, "PARTNER_NOT_FOUND", "Không tìm thấy đối tác.");
      return;
    }
    if (!partnerAccess(context, partner.id, true)) {
      fail(res, 403, "SCOPE_DENIED", "Bạn không quản lý đối tác này.");
      return;
    }
    partnerId = partner.id;
  } else {
    if (!body.locationId) {
      fail(res, 400, "INVALID_SCOPE", "Gán cho trạm cần locationId.");
      return;
    }
    const access = await siteAccess(context, body.locationId, "tenancy.write");
    if (!access.location) {
      fail(res, 404, "SITE_NOT_FOUND", "Không tìm thấy trạm.");
      return;
    }
    if (!access.allowed) {
      fail(res, 403, "SCOPE_DENIED", "Bạn không quản lý trạm này.");
      return;
    }
    if (body.partnerId && body.partnerId !== access.location.partnerId) {
      fail(res, 422, "SITE_PARTNER_MISMATCH", "Trạm không thuộc đối tác đã chọn.");
      return;
    }
    partnerId = access.location.partnerId;
    locationId = access.location.id;
  }
  try {
    const result = await db.transaction(async (tx) => {
      const pinned = await versionIdFor(tx, workflow.id, body.pinnedVersionNo);
      if (!pinned) return { error: "VERSION_NOT_FOUND" as const };
      const [created] = await tx.insert(washWorkflowAssignmentsTable).values({
        workflowId: workflow.id,
        pinnedVersionId: pinned.id,
        scopeType: body.scopeType,
        partnerId,
        locationId,
        isDefault: body.isDefault ?? false,
        allowOverride: body.allowOverride ?? false,
        maxAdjustmentPercent: String(body.maxAdjustmentPercent ?? 0),
        effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : new Date(),
        effectiveTo: body.effectiveTo ? new Date(body.effectiveTo) : null,
        status: context.isPlatformAdmin ? "active" : "pending_approval",
        approvedBy: context.isPlatformAdmin ? context.user.id : null,
        approvedAt: context.isPlatformAdmin ? new Date() : null,
        createdBy: context.user.id,
      }).returning();
      if (created!.isDefault) await clearOtherDefaults(tx, created!, workflow.platformModelCode);
      await logChange(tx, "wash_workflow_assignment", created!.id, "create", null, body, context.user.id);
      return { view: await assignmentView(tx, created!) };
    });
    if ("error" in result) {
      fail(res, 404, "VERSION_NOT_FOUND", "Không tìm thấy phiên bản đã phát hành để ghim.");
      return;
    }
    res.status(201).json(result.view);
  } catch (error) {
    if (isUnique(error)) {
      fail(res, 409, "ASSIGNMENT_EXISTS", "Quy trình này đã được gán ở phạm vi này.");
      return;
    }
    throw error;
  }
});

router.patch("/v1/wash-workflow-assignments/:assignmentId", write, async (req, res): Promise<void> => {
  const parsed = UpdateWashWorkflowAssignmentBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const context = ctx(res);
  const assignmentId = String(req.params.assignmentId);
  const [assignment] = await db.select().from(washWorkflowAssignmentsTable).where(eq(washWorkflowAssignmentsTable.id, assignmentId)).limit(1);
  if (!assignment) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy phân công.");
    return;
  }
  if (!(await canManageAssignment(context, assignment))) {
    fail(res, 403, "SCOPE_DENIED", "Bạn không quản lý phạm vi này.");
    return;
  }
  if (parsed.data.status === "active" && assignment.status === "pending_approval" && !context.isPlatformAdmin) {
    fail(res, 403, "APPROVAL_REQUIRED", "Cần Super Admin duyệt trước khi áp dụng.");
    return;
  }
  const view = await db.transaction(async (tx) => {
    const patch: Partial<typeof washWorkflowAssignmentsTable.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.pinnedVersionNo !== undefined) {
      const pinned = await versionIdFor(tx, assignment.workflowId, parsed.data.pinnedVersionNo);
      if (!pinned) return null;
      patch.pinnedVersionId = pinned.id;
    }
    if (parsed.data.isDefault !== undefined) patch.isDefault = parsed.data.isDefault;
    if (parsed.data.allowOverride !== undefined) patch.allowOverride = parsed.data.allowOverride;
    if (parsed.data.maxAdjustmentPercent !== undefined) patch.maxAdjustmentPercent = String(parsed.data.maxAdjustmentPercent);
    if (parsed.data.effectiveTo !== undefined) patch.effectiveTo = parsed.data.effectiveTo ? new Date(parsed.data.effectiveTo) : null;
    if (parsed.data.status !== undefined) patch.status = parsed.data.status;
    const [updated] = await tx.update(washWorkflowAssignmentsTable).set(patch).where(eq(washWorkflowAssignmentsTable.id, assignment.id)).returning();
    if (updated!.isDefault) {
      const [workflow] = await tx.select().from(washWorkflowsTable).where(eq(washWorkflowsTable.id, updated!.workflowId));
      await clearOtherDefaults(tx, updated!, workflow!.platformModelCode);
    }
    await logChange(tx, "wash_workflow_assignment", assignment.id, "update", assignment, parsed.data, context.user.id);
    return assignmentView(tx, updated!);
  });
  if (!view) {
    fail(res, 404, "VERSION_NOT_FOUND", "Không tìm thấy phiên bản đã phát hành để ghim.");
    return;
  }
  res.json(view);
});

router.post("/v1/wash-workflow-assignments/:assignmentId/approve", platformWrite, async (req, res): Promise<void> => {
  const assignmentId = String(req.params.assignmentId);
  const result = await db.transaction(async (tx) => {
    const [assignment] = await tx.select().from(washWorkflowAssignmentsTable)
      .where(eq(washWorkflowAssignmentsTable.id, assignmentId)).for("update");
    if (!assignment) return { status: 404, code: "NOT_FOUND" } as const;
    if (assignment.status !== "pending_approval") return { status: 409, code: "NOT_PENDING" } as const;
    const [updated] = await tx.update(washWorkflowAssignmentsTable).set({
      status: "active",
      approvedBy: ctx(res).user.id,
      approvedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(washWorkflowAssignmentsTable.id, assignment.id)).returning();
    await logChange(tx, "wash_workflow_assignment", assignment.id, "approve", null, null, ctx(res).user.id);
    return { view: await assignmentView(tx, updated!) };
  });
  if ("code" in result) {
    fail(res, result.status ?? 409, result.code ?? "NOT_PENDING", result.code === "NOT_FOUND" ? "Không tìm thấy phân công." : "Phân công không ở trạng thái chờ duyệt.");
    return;
  }
  res.json(result.view);
});

router.put("/v1/wash-workflow-assignments/:assignmentId/overrides", write, async (req, res): Promise<void> => {
  const parsed = ReplaceWashStageDurationOverridesBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const context = ctx(res);
  const assignmentId = String(req.params.assignmentId);
  const [assignment] = await db.select().from(washWorkflowAssignmentsTable).where(eq(washWorkflowAssignmentsTable.id, assignmentId)).limit(1);
  if (!assignment) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy phân công.");
    return;
  }
  if (assignment.scopeType === "PLATFORM") {
    fail(res, 400, "INVALID_SCOPE", "Cấu hình hệ thống sửa trực tiếp trên phiên bản quy trình, không dùng điều chỉnh.");
    return;
  }
  if (!(await canManageAssignment(context, assignment))) {
    fail(res, 403, "SCOPE_DENIED", "Bạn không quản lý phạm vi này.");
    return;
  }
  // Ancestors of this assignment for the same workflow decide whether and how much it may adjust.
  const ancestors = await db.select().from(washWorkflowAssignmentsTable).where(and(
    eq(washWorkflowAssignmentsTable.workflowId, assignment.workflowId),
    eq(washWorkflowAssignmentsTable.status, "active"),
    assignment.scopeType === "SITE" && assignment.partnerId
      ? sql`(${washWorkflowAssignmentsTable.scopeType} = 'PLATFORM' or (${washWorkflowAssignmentsTable.scopeType} = 'PARTNER' and ${washWorkflowAssignmentsTable.partnerId} = ${assignment.partnerId}))`
      : eq(washWorkflowAssignmentsTable.scopeType, "PLATFORM"),
  ));
  const chain = [...ancestors, assignment];
  const grant = grantingAssignment(chain, assignment.scopeType as Scope);
  const selfGranted = grant?.id === assignment.id;
  if (!grant || (!selfGranted && !grant.allowOverride) || (selfGranted && !context.isPlatformAdmin)) {
    fail(res, 403, "OVERRIDE_NOT_ALLOWED", "Cấp trên chưa cho phép điều chỉnh thời gian của quy trình này.");
    return;
  }
  const percent = Number(grant.maxAdjustmentPercent);
  const [version] = await db.select().from(washWorkflowVersionsTable).where(assignment.pinnedVersionId
    ? eq(washWorkflowVersionsTable.id, assignment.pinnedVersionId)
    : and(eq(washWorkflowVersionsTable.workflowId, assignment.workflowId), eq(washWorkflowVersionsTable.status, "published")))
    .limit(1);
  const stages = version
    ? await db.select().from(washWorkflowStagesTable).where(eq(washWorkflowStagesTable.workflowVersionId, version.id))
    : [];
  for (const item of parsed.data.overrides) {
    const stage = stages.find((candidate) => candidate.stageCode === item.stageCode);
    if (!stage) {
      fail(res, 422, "STAGE_NOT_FOUND", `Quy trình không có công đoạn ${item.stageCode}.`);
      return;
    }
    const problem = overrideProblem(stage, item.targetDurationSec, percent);
    if (problem) {
      fail(res, 422, "DURATION_OUT_OF_RANGE", `${stage.stageName}: ${problem}`);
      return;
    }
  }
  const view = await db.transaction(async (tx) => {
    const before = await tx.select().from(washStageDurationOverridesTable).where(eq(washStageDurationOverridesTable.assignmentId, assignment.id));
    await tx.delete(washStageDurationOverridesTable).where(eq(washStageDurationOverridesTable.assignmentId, assignment.id));
    if (parsed.data.overrides.length) {
      await tx.insert(washStageDurationOverridesTable).values(parsed.data.overrides.map((item) => ({
        assignmentId: assignment.id,
        stageCode: item.stageCode,
        targetDurationSec: item.targetDurationSec,
        reason: item.reason,
        createdBy: context.user.id,
      })));
    }
    await logChange(tx, "wash_workflow_assignment", assignment.id, "replace_overrides",
      { overrides: before }, { overrides: parsed.data.overrides, percent }, context.user.id);
    return assignmentView(tx, assignment);
  });
  res.json(view);
});

router.get("/v1/wash-workflow-effective", read, async (req, res): Promise<void> => {
  const parsed = GetEffectiveWashWorkflowsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "INVALID_QUERY", parsed.error.message);
    return;
  }
  const access = await siteAccess(ctx(res), parsed.data.locationId, "tenancy.read");
  if (!access.location || !access.allowed) {
    fail(res, 404, "SITE_NOT_FOUND", "Không tìm thấy trạm.");
    return;
  }
  const workflows = await resolveWorkflows(db, { locationId: access.location.id, partnerId: access.location.partnerId }, parsed.data.washModel);
  res.json(workflows.map((workflow) => ({
    code: workflow.code,
    name: workflow.name,
    washModel: workflow.washModel,
    version: workflow.version,
    isDefault: workflow.isDefault,
    assignmentScope: workflow.assignmentScope,
    totalSeconds: workflow.totalSeconds,
    stages: workflow.stages.map((stage) => ({
      sequenceNo: stage.sequenceNo,
      stageCode: stage.stageCode,
      stageName: stage.stageName,
      controlType: stage.controlType,
      baseTargetSeconds: stage.baseTargetSeconds,
      targetSeconds: stage.targetSeconds,
      minSeconds: stage.minSeconds,
      maxSeconds: stage.maxSeconds,
      durationSource: stage.durationSource,
    })),
  })));
});

router.get("/v1/wash-workflow-performance", requirePermission("reports.read"), async (req, res): Promise<void> => {
  const parsed = GetWashStagePerformanceQueryParams.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "INVALID_QUERY", parsed.error.message);
    return;
  }
  const context = ctx(res);
  const { from, to, locationId, workflowCode } = parsed.data;
  const toDate = (value: unknown) => (value instanceof Date ? value : value ? new Date(String(value)) : null);
  const fromAt = toDate(from);
  const toAt = toDate(to);
  if (!context.isPlatformAdmin && !context.allowedBranchIds.length) {
    res.json([]);
    return;
  }
  const workflowCodeSql = sql<string>`coalesce(${machineSessionsTable.workflowSnapshot}->>'code', '')`;
  const finished = sql`${washSessionStepsTable.status} in ('completed', 'skipped', 'timed_out', 'failed')`;
  const rows = await db.select({
    workflowCode: workflowCodeSql,
    stageCode: washSessionStepsTable.stageCode,
    stageName: sql<string>`max(${washSessionStepsTable.stageName})`,
    sessions: sql<number>`count(distinct ${washSessionStepsTable.machineSessionId})::int`,
    standardSeconds: sql<number>`avg(${washSessionStepsTable.targetDurationSec})::float`,
    averageActualSeconds: sql<number | null>`avg(${washSessionStepsTable.actualDurationSec}) filter (where ${washSessionStepsTable.status} = 'completed')::float`,
    finished: sql<number>`count(*) filter (where ${finished})::int`,
    overtime: sql<number>`count(*) filter (where ${finished} and coalesce(${washSessionStepsTable.overtimeSec}, 0) > 0)::int`,
    completed: sql<number>`count(*) filter (where ${washSessionStepsTable.status} = 'completed')::int`,
  }).from(washSessionStepsTable)
    .innerJoin(machineSessionsTable, eq(machineSessionsTable.id, washSessionStepsTable.machineSessionId))
    .where(and(
      fromAt ? gte(machineSessionsTable.createdAt, fromAt) : undefined,
      toAt ? lt(machineSessionsTable.createdAt, new Date(toAt.getTime() + 24 * 3600 * 1000)) : undefined,
      locationId ? eq(machineSessionsTable.locationId, locationId) : undefined,
      workflowCode ? sql`${workflowCodeSql} = ${workflowCode}` : undefined,
      context.isPlatformAdmin ? undefined : inArray(machineSessionsTable.branchId, context.allowedBranchIds),
    ))
    .groupBy(workflowCodeSql, washSessionStepsTable.stageCode)
    .orderBy(workflowCodeSql, sql`min(${washSessionStepsTable.sequenceNo})`);
  res.json(rows.map((row) => ({
    workflowCode: row.workflowCode,
    stageCode: row.stageCode,
    stageName: row.stageName,
    sessions: row.sessions,
    standardSeconds: Math.round(row.standardSeconds * 10) / 10,
    averageActualSeconds: row.averageActualSeconds === null ? null : Math.round(row.averageActualSeconds * 10) / 10,
    varianceSeconds: row.averageActualSeconds === null ? null : Math.round((row.averageActualSeconds - row.standardSeconds) * 10) / 10,
    overtimeRate: row.finished ? row.overtime / row.finished : 0,
    completionRate: row.finished ? row.completed / row.finished : 0,
  })));
});

// ---------------------------------------------------------------------------
// Live monitor and staff actions
// ---------------------------------------------------------------------------

async function lockSessionById(tx: Tx, sessionId: string) {
  const [session] = await tx.select().from(machineSessionsTable).where(eq(machineSessionsTable.id, sessionId)).for("update");
  if (!session) return null;
  const [visit] = await tx.select().from(washVisitsTable).where(eq(washVisitsTable.id, session.visitId)).for("update");
  const [order] = await tx.select().from(washOrdersTable).where(eq(washOrdersTable.id, session.orderId)).for("update");
  return visit && order ? { session, visit, order } : null;
}

/** Server-clock catch-up: timer stages and advance-after-grace only, never fault. */
async function catchUp(sessionId: string) {
  await db.transaction(async (tx) => {
    const locked = await lockSessionById(tx, sessionId);
    if (!locked || locked.session.status !== "washing") return;
    const rows = await loadSteps(tx, sessionId, true);
    if (!rows.length) return;
    const states = rows.map(toState);
    const now = new Date();
    const result = advance(states, now, undefined, { applyTimeoutActions: false });
    await persist(tx, rows, states, result);
    await applyOutcome(tx, locked, result.outcome, now);
  });
}

async function monitorView(sessionId: string) {
  const [row] = await db.select({
    session: machineSessionsTable,
    visit: washVisitsTable,
    order: washOrdersTable,
    bay: locationBaysTable,
    deviceStatus: devicesTable.status,
  }).from(machineSessionsTable)
    .innerJoin(washVisitsTable, eq(washVisitsTable.id, machineSessionsTable.visitId))
    .innerJoin(washOrdersTable, eq(washOrdersTable.id, machineSessionsTable.orderId))
    .leftJoin(locationBaysTable, eq(locationBaysTable.id, machineSessionsTable.bayId))
    .leftJoin(devicesTable, eq(devicesTable.id, machineSessionsTable.deviceId))
    .where(eq(machineSessionsTable.id, sessionId)).limit(1);
  if (!row) return null;
  const now = new Date();
  const steps = await loadSteps(db, sessionId);
  const current = steps.find((step) => step.status === "running" || step.status === "paused");
  const currentPhase = current ? phase(toState(current), now) : null;
  const alert = row.session.status === "pending_payment"
    ? "waiting_payment"
    : current && current.confirmationBy === "staff" ? "waiting_staff"
      : currentPhase === "overtime" ? "overtime"
        : currentPhase === "warning" ? "warning" : null;
  return {
    sessionId: row.session.id,
    visitId: row.visit.id,
    visitCode: `WC${row.visit.id}`,
    plateNumber: row.visit.detectedPlate,
    bayCode: row.bay?.bayCode ?? null,
    bayName: row.bay?.bayName ?? null,
    washModel: row.session.washModel,
    workflowCode: (row.session.workflowSnapshot as { code?: string } | null)?.code ?? null,
    sessionStatus: row.session.status,
    paymentStatus: row.order.paymentStatus,
    currentStep: currentStepNo(steps),
    steps: stepViews(steps, now),
    startedAt: iso(row.session.startedAt),
    elapsedSeconds: row.session.startedAt ? Math.max(0, Math.floor((now.getTime() - row.session.startedAt.getTime()) / 1000)) : 0,
    deviceStatus: row.deviceStatus ?? null,
    alert: alert as "warning" | "overtime" | "waiting_staff" | "waiting_payment" | null,
  };
}

router.get("/v1/operations/wash-monitor", requirePermission("operations.read"), async (req, res): Promise<void> => {
  const parsed = GetWashMonitorQueryParams.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "INVALID_QUERY", parsed.error.message);
    return;
  }
  const access = await siteAccess(ctx(res), parsed.data.locationId, "operations.read");
  if (!access.location || !access.allowed) {
    fail(res, 404, "SITE_NOT_FOUND", "Không tìm thấy trạm.");
    return;
  }
  const open = await db.select({ id: machineSessionsTable.id }).from(machineSessionsTable).where(and(
    eq(machineSessionsTable.locationId, access.location.id),
    inArray(machineSessionsTable.status, ["pending_payment", "paid", "washing"]),
  )).orderBy(asc(machineSessionsTable.createdAt));
  for (const session of open) await catchUp(session.id);
  const sessions = (await Promise.all(open.map((session) => monitorView(session.id)))).filter(Boolean);
  res.json({ serverTime: new Date().toISOString(), sessions });
});

router.post(
  "/v1/operations/wash-sessions/:sessionId/steps/:sequenceNo",
  requirePermission("operations.write"),
  async (req, res): Promise<void> => {
    const parsed = ConfirmWashSessionStepBody.safeParse(req.body);
    const sequenceNo = Number(req.params.sequenceNo);
    if (!parsed.success || !Number.isInteger(sequenceNo) || sequenceNo < 1) {
      fail(res, 400, "INVALID_BODY", parsed.success ? "Số thứ tự công đoạn không hợp lệ." : parsed.error.message);
      return;
    }
    const context = ctx(res);
    const sessionId = String(req.params.sessionId);
    const [target] = await db.select({ branchId: machineSessionsTable.branchId }).from(machineSessionsTable)
      .where(eq(machineSessionsTable.id, sessionId)).limit(1);
    if (!target || !hasBranchAccess(context, target.branchId)) {
      fail(res, 404, "NOT_FOUND", "Không tìm thấy phiên rửa.");
      return;
    }
    if (!hasBranchPermission(context, target.branchId, "operations.write")) {
      fail(res, 403, "PERMISSION_DENIED", "Bạn không có quyền thao tác tại trạm này.");
      return;
    }
    const { action, reason, seconds } = parsed.data;
    if ((action === "override" || action === "skip") && !reason?.trim()) {
      fail(res, 422, "REASON_REQUIRED", "Cần ghi lý do khi bỏ qua hoặc xác nhận thay máy.");
      return;
    }
    const error = await db.transaction(async (tx) => {
      const locked = await lockSessionById(tx, sessionId);
      if (!locked) return "NOT_FOUND";
      if (locked.session.status !== "washing") return "STEP_NOT_RUNNING";
      const rows = await loadSteps(tx, sessionId, true);
      if (!rows.length) return "STEP_NOT_FOUND";
      const states = rows.map(toState);
      const now = new Date();
      const step: StepAction = action === "skip"
        ? { type: "skip", sequenceNo }
        : action === "pause" ? { type: "pause", sequenceNo }
          : action === "resume" ? { type: "resume", sequenceNo }
            : action === "extend" ? { type: "extend", sequenceNo, seconds: seconds ?? 60 }
              : { type: "complete", sequenceNo };
      const snapshot = locked.session.workflowSnapshot as { allowManualOverride?: boolean } | null;
      const result = applyAction(states, step, now, "staff", {
        actorId: context.user.id,
        allowManualOverride: action === "override" && (snapshot?.allowManualOverride ?? false),
        applyTimeoutActions: false,
      });
      if (result.error) return result.error;
      for (const event of result.events) {
        if (event.source === "staff") event.metadata = { ...(event.metadata ?? {}), reason: reason ?? "" };
      }
      await persist(tx, rows, states, result);
      if (reason?.trim()) {
        const row = rows.find((candidate) => candidate.sequenceNo === sequenceNo)!;
        await tx.update(washSessionStepsTable).set({ note: reason.trim().slice(0, 500) }).where(eq(washSessionStepsTable.id, row.id));
      }
      await applyOutcome(tx, locked, result.outcome, now);
      return null;
    });
    if (error) {
      const status = error === "NOT_FOUND" || error === "STEP_NOT_FOUND" ? 404 : error === "SOURCE_NOT_ALLOWED" || error === "PAUSE_NOT_ALLOWED" ? 403 : 409;
      const messages: Record<string, string> = {
        NOT_FOUND: "Không tìm thấy phiên rửa.",
        STEP_NOT_FOUND: "Không tìm thấy công đoạn.",
        STEP_NOT_RUNNING: "Công đoạn hoặc phiên không đang chạy.",
        SOURCE_NOT_ALLOWED: "Công đoạn do máy xác nhận; chỉ được xác nhận thay khi quy trình cho phép (thao tác override).",
        PAUSE_NOT_ALLOWED: "Công đoạn này không cho tạm dừng.",
      };
      fail(res, status, error, messages[error] ?? error);
      return;
    }
    res.json(await monitorView(sessionId));
  },
);

export default router;
