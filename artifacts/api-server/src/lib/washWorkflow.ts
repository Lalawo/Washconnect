import { and, asc, eq, gt, inArray, isNull, lte, or } from "drizzle-orm";
import {
  db,
  platformWashModelsTable,
  washModelsTable,
  washStageDurationOverridesTable,
  washWorkflowAssignmentsTable,
  washWorkflowStagesTable,
  washWorkflowVersionsTable,
  washWorkflowsTable,
  type WashWorkflowAssignment,
  type WashWorkflowStage,
} from "@workspace/db";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = Tx | typeof db;

export type WashModelCode = "SELF_WASH" | "AUTOMATIC_WASH";
export const SCOPE_RANK = { PLATFORM: 0, PARTNER: 1, SITE: 2 } as const;
type ScopeType = keyof typeof SCOPE_RANK;

export type ResolvedStage = {
  sequenceNo: number;
  stageCode: string;
  stageName: string;
  controlType: WashWorkflowStage["controlType"];
  deviceFunction: string | null;
  durationMode: string;
  baseTargetSeconds: number;
  targetSeconds: number;
  minSeconds: number;
  maxSeconds: number;
  warningBeforeSeconds: number;
  timeoutAction: string;
  autoStart: boolean;
  autoComplete: boolean;
  autoAdvance: boolean;
  countdownEnabled: boolean;
  requiresConfirmation: boolean;
  confirmationBy: string;
  pauseAllowed: boolean;
  overtimeLimitSeconds: number | null;
  /** Which level set the effective duration. */
  durationSource: ScopeType | "VERSION";
};

export type ResolvedWorkflow = {
  workflowId: string;
  code: string;
  name: string;
  washModel: WashModelCode;
  versionId: string;
  version: number;
  isDefault: boolean;
  allowManualOverride: boolean;
  assignmentId: string;
  assignmentScope: ScopeType;
  totalSeconds: number;
  stages: ResolvedStage[];
};

/** Bay → wash model: explicit site wash model, then bay type, then kiosk configuration. */
export async function bayWashModel(
  executor: Executor,
  bay: { washModelId: string | null; bayType: string } | null,
  configured?: unknown,
): Promise<WashModelCode> {
  if (bay?.washModelId) {
    const [model] = await executor.select({ mode: platformWashModelsTable.operationMode }).from(washModelsTable)
      .innerJoin(platformWashModelsTable, eq(platformWashModelsTable.modelCode, washModelsTable.platformModelCode))
      .where(eq(washModelsTable.id, bay.washModelId)).limit(1);
    if (model?.mode === "self_service") return "SELF_WASH";
    if (model?.mode === "automatic") return "AUTOMATIC_WASH";
  }
  if (bay?.bayType === "SELF_SERVICE_BAY") return "SELF_WASH";
  if (bay?.bayType === "AUTOMATIC_BAY") return "AUTOMATIC_WASH";
  return configured === "SELF_WASH" ? "SELF_WASH" : "AUTOMATIC_WASH";
}

/** Largest allowed deviation (seconds) from the base duration. */
export function adjustmentBound(base: number, percent: number) {
  return Math.floor((base * percent) / 100);
}

export function overrideProblem(
  stage: { targetDurationSec: number; minDurationSec: number; maxDurationSec: number },
  value: number,
  percent: number,
): string | null {
  if (!Number.isInteger(value) || value < 0) return "Thời gian phải là số giây không âm.";
  if (value < stage.minDurationSec || value > stage.maxDurationSec) {
    return `Thời gian phải trong khoảng ${stage.minDurationSec}–${stage.maxDurationSec} giây.`;
  }
  const bound = adjustmentBound(stage.targetDurationSec, percent);
  if (Math.abs(value - stage.targetDurationSec) > bound) {
    return `Chỉ được điều chỉnh tối đa ±${percent}% (${stage.targetDurationSec - bound}–${stage.targetDurationSec + bound} giây).`;
  }
  return null;
}

/**
 * The ancestor that grants override rights to an assignment at `scope`:
 * the nearest less specific assignment of the same workflow, or the assignment itself when it has none.
 */
export function grantingAssignment<T extends Pick<WashWorkflowAssignment, "scopeType" | "allowOverride" | "maxAdjustmentPercent">>(
  chain: T[],
  scope: ScopeType,
): T | null {
  const ancestors = chain.filter((item) => SCOPE_RANK[item.scopeType as ScopeType] < SCOPE_RANK[scope])
    .sort((a, b) => SCOPE_RANK[b.scopeType as ScopeType] - SCOPE_RANK[a.scopeType as ScopeType]);
  if (ancestors.length) return ancestors[0]!;
  return chain.find((item) => item.scopeType === scope) ?? null;
}

export async function activeAssignmentChain(
  executor: Executor,
  site: { locationId: string; partnerId: string | null },
  now = new Date(),
) {
  const scopeFilter = or(
    eq(washWorkflowAssignmentsTable.scopeType, "PLATFORM"),
    site.partnerId
      ? and(eq(washWorkflowAssignmentsTable.scopeType, "PARTNER"), eq(washWorkflowAssignmentsTable.partnerId, site.partnerId))
      : undefined,
    and(eq(washWorkflowAssignmentsTable.scopeType, "SITE"), eq(washWorkflowAssignmentsTable.locationId, site.locationId)),
  );
  return executor.select({ assignment: washWorkflowAssignmentsTable, workflow: washWorkflowsTable })
    .from(washWorkflowAssignmentsTable)
    .innerJoin(washWorkflowsTable, eq(washWorkflowsTable.id, washWorkflowAssignmentsTable.workflowId))
    .where(and(
      scopeFilter,
      eq(washWorkflowAssignmentsTable.status, "active"),
      eq(washWorkflowsTable.status, "active"),
      lte(washWorkflowAssignmentsTable.effectiveFrom, now),
      or(isNull(washWorkflowAssignmentsTable.effectiveTo), gt(washWorkflowAssignmentsTable.effectiveTo, now)),
    ))
    .orderBy(asc(washWorkflowsTable.workflowCode));
}

/** Effective workflows (with inherited durations) for one site and wash model. */
export async function resolveWorkflows(
  executor: Executor,
  site: { locationId: string; partnerId: string | null },
  washModel: WashModelCode,
  now = new Date(),
): Promise<ResolvedWorkflow[]> {
  const rows = (await activeAssignmentChain(executor, site, now))
    .filter((row) => row.workflow.platformModelCode === washModel);
  if (!rows.length) return [];
  const byWorkflow = new Map<string, typeof rows>();
  for (const row of rows) {
    byWorkflow.set(row.workflow.id, [...(byWorkflow.get(row.workflow.id) ?? []), row]);
  }
  const assignmentIds = rows.map((row) => row.assignment.id);
  const overrides = await executor.select().from(washStageDurationOverridesTable)
    .where(inArray(washStageDurationOverridesTable.assignmentId, assignmentIds));

  const resolved: ResolvedWorkflow[] = [];
  for (const [workflowId, chainRows] of byWorkflow) {
    const chain = chainRows.map((row) => row.assignment)
      .sort((a, b) => SCOPE_RANK[a.scopeType as ScopeType] - SCOPE_RANK[b.scopeType as ScopeType]);
    const winner = chain[chain.length - 1]!;
    const pinned = [...chain].reverse().find((item) => item.pinnedVersionId)?.pinnedVersionId ?? null;
    const [version] = await executor.select().from(washWorkflowVersionsTable).where(pinned
      ? eq(washWorkflowVersionsTable.id, pinned)
      : and(eq(washWorkflowVersionsTable.workflowId, workflowId), eq(washWorkflowVersionsTable.status, "published")))
      .limit(1);
    if (!version || version.status === "draft") continue;
    const stageRows = await executor.select().from(washWorkflowStagesTable)
      .where(eq(washWorkflowStagesTable.workflowVersionId, version.id))
      .orderBy(asc(washWorkflowStagesTable.sequenceNo));
    if (!stageRows.length) continue;
    const stages = stageRows.map((stage): ResolvedStage => {
      let target = stage.targetDurationSec;
      let source: ResolvedStage["durationSource"] = "VERSION";
      for (const assignment of chain) {
        if (assignment.scopeType === "PLATFORM") continue;
        const override = overrides.find((item) => item.assignmentId === assignment.id && item.stageCode === stage.stageCode);
        if (!override) continue;
        const grant = grantingAssignment(chain, assignment.scopeType as ScopeType);
        if (!grant?.allowOverride && grant !== assignment) continue;
        // Out-of-range values cannot be saved; re-check in case the platform tightened limits later.
        if (overrideProblem(stage, override.targetDurationSec, Number(grant?.maxAdjustmentPercent ?? 0))) continue;
        target = override.targetDurationSec;
        source = assignment.scopeType as ScopeType;
      }
      return {
        sequenceNo: stage.sequenceNo,
        stageCode: stage.stageCode,
        stageName: stage.stageName,
        controlType: stage.controlType,
        deviceFunction: stage.deviceFunction,
        durationMode: stage.durationMode,
        baseTargetSeconds: stage.targetDurationSec,
        targetSeconds: target,
        minSeconds: stage.minDurationSec,
        maxSeconds: stage.maxDurationSec,
        warningBeforeSeconds: stage.warningBeforeSec,
        timeoutAction: stage.timeoutAction,
        autoStart: stage.autoStart,
        autoComplete: stage.autoComplete,
        autoAdvance: stage.autoAdvance,
        countdownEnabled: stage.countdownEnabled,
        requiresConfirmation: stage.requiresConfirmation,
        confirmationBy: stage.confirmationBy,
        pauseAllowed: stage.pauseAllowed,
        overtimeLimitSeconds: stage.overtimeLimitSec,
        durationSource: source,
      };
    });
    const workflow = chainRows[0]!.workflow;
    resolved.push({
      workflowId,
      code: workflow.workflowCode,
      name: workflow.workflowName,
      washModel,
      versionId: version.id,
      version: version.versionNo,
      isDefault: false,
      allowManualOverride: workflow.allowManualOverride,
      assignmentId: winner.id,
      assignmentScope: winner.scopeType as ScopeType,
      totalSeconds: stages.reduce((sum, stage) => sum + stage.targetSeconds, 0),
      stages,
    });
  }
  // Default: the most specific scope that marks one as default.
  const defaults = rows.filter((row) => row.assignment.isDefault && resolved.some((item) => item.workflowId === row.workflow.id))
    .sort((a, b) => SCOPE_RANK[b.assignment.scopeType as ScopeType] - SCOPE_RANK[a.assignment.scopeType as ScopeType]
      || a.workflow.workflowCode.localeCompare(b.workflow.workflowCode));
  const defaultId = defaults[0]?.workflow.id ?? resolved[0]?.workflowId;
  for (const item of resolved) item.isDefault = item.workflowId === defaultId;
  return resolved.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.code.localeCompare(b.code));
}

/** Session snapshot (frozen copy) and step rows for wash_session_steps. */
export function sessionSnapshot(workflow: ResolvedWorkflow) {
  return {
    snapshot: {
      workflowId: workflow.workflowId,
      code: workflow.code,
      name: workflow.name,
      washModel: workflow.washModel,
      versionId: workflow.versionId,
      version: workflow.version,
      allowManualOverride: workflow.allowManualOverride,
      assignmentId: workflow.assignmentId,
      totalSeconds: workflow.totalSeconds,
      stages: workflow.stages,
      takenAt: new Date().toISOString(),
    } as Record<string, unknown>,
    steps: workflow.stages.map((stage) => ({
      sequenceNo: stage.sequenceNo,
      stageCode: stage.stageCode,
      stageName: stage.stageName,
      controlType: stage.controlType,
      deviceFunction: stage.deviceFunction,
      targetDurationSec: stage.targetSeconds,
      minDurationSec: stage.minSeconds,
      warningBeforeSec: stage.warningBeforeSeconds,
      timeoutAction: stage.timeoutAction,
      autoComplete: stage.autoComplete,
      autoAdvance: stage.autoAdvance,
      confirmationBy: stage.confirmationBy,
      pauseAllowed: stage.pauseAllowed,
      overtimeLimitSec: stage.overtimeLimitSeconds,
    })),
  };
}
