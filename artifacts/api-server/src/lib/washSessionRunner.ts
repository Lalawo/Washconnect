import { asc, eq } from "drizzle-orm";
import {
  db,
  machineSessionsTable,
  washSessionStepsTable,
  washStageTimerEventsTable,
  washVisitEventsTable,
  washVisitStatusHistoriesTable,
  washVisitsTable,
  washOrdersTable,
  type MachineSession,
  type WashSessionStep,
} from "@workspace/db";
import { issueCredit } from "./kioskPayments";
import { orderMoneyKept } from "./refunds";
import {
  canCustomerComplete,
  elapsedSeconds,
  phase,
  remainingSeconds,
  budgetSeconds,
  type EngineResult,
  type Outcome,
  type StepSource,
  type StepState,
} from "./washTimer";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Visit = typeof washVisitsTable.$inferSelect;
type Order = typeof washOrdersTable.$inferSelect;
export const KIOSK_ACTOR = "system:kiosk";

export function toState(row: WashSessionStep): StepState {
  return {
    sequenceNo: row.sequenceNo,
    controlType: row.controlType as StepState["controlType"],
    targetDurationSec: row.targetDurationSec,
    minDurationSec: row.minDurationSec,
    warningBeforeSec: row.warningBeforeSec,
    timeoutAction: row.timeoutAction as StepState["timeoutAction"],
    autoComplete: row.autoComplete,
    autoAdvance: row.autoAdvance,
    confirmationBy: row.confirmationBy as StepState["confirmationBy"],
    pauseAllowed: row.pauseAllowed,
    overtimeLimitSec: row.overtimeLimitSec,
    status: row.status as StepState["status"],
    startedAt: row.startedAt,
    pausedAt: row.pausedAt,
    accumulatedPausedSec: row.accumulatedPausedSec,
    extendedSec: row.extendedSec,
    timeoutRecordedAt: row.timeoutRecordedAt,
    completedAt: row.completedAt,
    actualDurationSec: row.actualDurationSec,
    overtimeSec: row.overtimeSec,
    completedBy: row.completedBy,
    completionSource: row.completionSource as StepSource | null,
  };
}

export async function loadSteps(executor: Tx | typeof db, sessionId: string, lock = false) {
  const query = executor.select().from(washSessionStepsTable)
    .where(eq(washSessionStepsTable.machineSessionId, sessionId))
    .orderBy(asc(washSessionStepsTable.sequenceNo));
  return lock ? query.for("update") : query;
}

/** Write the changed steps and their timer events. */
export async function persist(
  tx: Tx,
  rows: WashSessionStep[],
  states: StepState[],
  result: EngineResult,
  deviceEventKey: string | null = null,
) {
  for (const sequenceNo of result.changed) {
    const row = rows.find((candidate) => candidate.sequenceNo === sequenceNo)!;
    const state = states.find((candidate) => candidate.sequenceNo === sequenceNo)!;
    await tx.update(washSessionStepsTable).set({
      status: state.status,
      startedAt: state.startedAt,
      pausedAt: state.pausedAt,
      accumulatedPausedSec: state.accumulatedPausedSec,
      extendedSec: state.extendedSec,
      timeoutRecordedAt: state.timeoutRecordedAt,
      completedAt: state.completedAt,
      actualDurationSec: state.actualDurationSec,
      overtimeSec: state.overtimeSec,
      completedBy: state.completedBy,
      completionSource: state.completionSource,
      updatedAt: new Date(),
    }).where(eq(washSessionStepsTable.id, row.id));
  }
  let keyUsed = false;
  for (const event of result.events) {
    const row = rows.find((candidate) => candidate.sequenceNo === event.sequenceNo)!;
    await tx.insert(washStageTimerEventsTable).values({
      sessionStepId: row.id,
      eventType: event.eventType,
      eventAt: event.at,
      remainingSeconds: event.remainingSeconds,
      source: event.source,
      actorId: event.actorId,
      deviceEventKey: !keyUsed && deviceEventKey ? deviceEventKey : null,
      metadata: event.metadata ?? {},
    });
    keyUsed = keyUsed || Boolean(deviceEventKey);
  }
}

export type StepView = {
  sequenceNo: number;
  stageCode: string;
  stageName: string;
  controlType: string;
  deviceFunction: string | null;
  status: string;
  targetSeconds: number;
  minSeconds: number;
  timeoutAction: string;
  overtimeLimitSeconds: number | null;
  elapsedSeconds: number;
  remainingSeconds: number;
  phase: "running" | "warning" | "overtime" | null;
  startedAt: string | null;
  completedAt: string | null;
  completionSource: string | null;
  canComplete: boolean;
  canPause: boolean;
};

export function stepViews(rows: WashSessionStep[], now: Date): StepView[] {
  return rows.map((row) => {
    const state = toState(row);
    return {
      sequenceNo: row.sequenceNo,
      stageCode: row.stageCode,
      stageName: row.stageName,
      controlType: row.controlType,
      deviceFunction: row.deviceFunction,
      status: row.status,
      targetSeconds: budgetSeconds(state),
      minSeconds: row.minDurationSec,
      timeoutAction: row.timeoutAction,
      overtimeLimitSeconds: row.overtimeLimitSec,
      elapsedSeconds: elapsedSeconds(state, now),
      remainingSeconds: row.startedAt ? remainingSeconds(state, now) : budgetSeconds(state),
      phase: phase(state, now),
      startedAt: row.startedAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      completionSource: row.completionSource,
      canComplete: canCustomerComplete(state, now),
      canPause: row.status === "running" && row.pauseAllowed,
    };
  });
}

export function currentStepNo(rows: WashSessionStep[]) {
  return rows.find((row) => row.status === "running" || row.status === "paused")?.sequenceNo ?? null;
}

export async function moveVisit(
  tx: Tx,
  visit: Visit,
  nextStatus: "washing" | "exited",
  action: string,
  message: string,
  reason = "",
  actorId: string = KIOSK_ACTOR,
) {
  const now = new Date();
  await tx.update(washVisitsTable).set({
    status: nextStatus,
    exitedAt: nextStatus === "exited" ? now : visit.exitedAt,
    updatedAt: now,
  }).where(eq(washVisitsTable.id, visit.id));
  if (visit.locationId && visit.status !== nextStatus) {
    await tx.insert(washVisitStatusHistoriesTable).values({
      visitId: visit.id,
      locationId: visit.locationId,
      previousStatus: visit.status,
      nextStatus,
      action,
      reason,
      actorId: null,
    });
  }
  await tx.insert(washVisitEventsTable).values({ visitId: visit.id, eventType: action, message, actorId });
}

export type FinishInput = {
  at: Date;
  errorCode?: string | null;
  message?: string | null;
  counters?: Record<string, unknown> | null;
  /** Staff cancelled the order before the wash started: said so instead of "the customer did not come". */
  cancelledBy?: { actorId: string; reason: string };
};

/** Close a session: completed (machine done / customer done), timed out, faulted or abandoned. */
export async function finishSession(
  tx: Tx,
  locked: { session: MachineSession; visit: Visit; order: Order },
  outcome: "completed" | "timeout" | "faulted" | "abandoned",
  input: FinishInput,
) {
  const { session, visit, order } = locked;
  const self = session.washModel === "SELF_WASH";
  if (outcome === "completed" || outcome === "timeout") {
    await tx.update(machineSessionsTable).set({
      status: "completed",
      startedAt: session.startedAt ?? input.at,
      endedAt: input.at,
      remainingSeconds: 0,
      counters: input.counters ?? session.counters,
      endReason: outcome === "timeout" ? "timeout" : "completed",
      updatedAt: new Date(),
    }).where(eq(machineSessionsTable.id, session.id));
    const message = outcome === "timeout"
      ? "Quá thời gian chờ khách xác nhận; hệ thống tự kết thúc lượt tự rửa."
      : self ? "Khách xác nhận đã rửa xong; lượt tự rửa kết thúc." : "Máy báo rửa xong; lượt tự động kết thúc.";
    await moveVisit(tx, visit, "exited", self ? (outcome === "timeout" ? "self_wash_timeout" : "self_wash_completed") : "machine_completed", message);
    return null;
  }
  await tx.update(machineSessionsTable).set({
    status: outcome,
    endedAt: input.at,
    errorCode: input.errorCode ?? session.errorCode,
    counters: input.counters ?? session.counters,
    endReason: input.message ?? outcome,
    updatedAt: new Date(),
  }).where(eq(machineSessionsTable.id, session.id));
  const amount = await orderMoneyKept(tx, order.id);
  const creditId = await issueCredit(tx, {
    branchId: visit.branchId,
    visitId: visit.id,
    machineSessionId: session.id,
    amount,
    reason: outcome,
    customerPhone: session.customerPhone,
    plateNumber: visit.detectedPlate,
    note: outcome === "faulted"
      ? `Máy lỗi${input.errorCode ? ` (mã ${input.errorCode})` : ""}; hoàn lại cho khách.`
      : input.cancelledBy ? `Đơn đã thu tiền bị hủy: ${input.cancelledBy.reason}` : "Khách đã trả tiền nhưng không vào vị trí rửa.",
  });
  await moveVisit(
    tx,
    visit,
    "exited",
    outcome === "faulted" ? "machine_faulted" : input.cancelledBy ? "order_cancelled" : "customer_abandoned",
    outcome === "faulted"
      ? `Máy lỗi${input.errorCode ? ` (mã ${input.errorCode})` : ""}; lượt kết thúc${creditId ? ", đã ghi credit cho khách" : ""}.`
      : `${input.cancelledBy ? `Nhân viên hủy đơn (${input.cancelledBy.reason})` : "Khách không vào vị trí"}; lượt kết thúc${creditId ? ", đã ghi credit cho khách" : ""}.`,
    input.errorCode ?? input.cancelledBy?.reason ?? "",
    input.cancelledBy?.actorId,
  );
  return creditId;
}

/** Apply an engine outcome to the session (only while it is washing). */
export async function applyOutcome(
  tx: Tx,
  locked: { session: MachineSession; visit: Visit; order: Order },
  outcome: Outcome,
  at: Date,
) {
  if (!outcome || locked.session.status !== "washing") return;
  if (outcome === "completed") await finishSession(tx, locked, "completed", { at });
  else if (outcome === "end_session") await finishSession(tx, locked, "timeout", { at });
  else if (outcome === "fault") await finishSession(tx, locked, "faulted", { at, errorCode: "STAGE_TIMEOUT", message: "Công đoạn máy quá thời gian" });
}

export function lastEventTime(result: EngineResult, fallback: Date) {
  return result.events.reduce((latest, event) => (event.at > latest ? event.at : latest), new Date(0)).getTime() > 0
    ? result.events.reduce((latest, event) => (event.at > latest ? event.at : latest), new Date(0))
    : fallback;
}
