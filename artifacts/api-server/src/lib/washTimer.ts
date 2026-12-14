/**
 * Server-side stage timer engine (docs/specs/wash-workflow.md §3).
 * Pure functions over step state; callers persist the changed steps and the returned timer events.
 */

export type ControlType = "TIMER" | "DEVICE" | "MANUAL" | "TIMER_DEVICE";
export type TimeoutAction = "advance" | "wait" | "end_session" | "fault";
export type StepStatus = "pending" | "running" | "paused" | "completed" | "skipped" | "timed_out" | "failed";
export type StepSource = "timer" | "device" | "customer" | "staff" | "system";
export type TimerEventType = "start" | "pause" | "resume" | "warning" | "timeout" | "complete" | "skip" | "extend" | "override" | "fault";

export type StepState = {
  sequenceNo: number;
  controlType: ControlType;
  targetDurationSec: number;
  minDurationSec: number;
  warningBeforeSec: number;
  timeoutAction: TimeoutAction;
  autoComplete: boolean;
  autoAdvance: boolean;
  confirmationBy: "customer" | "staff" | "any";
  pauseAllowed: boolean;
  overtimeLimitSec: number | null;
  status: StepStatus;
  startedAt: Date | null;
  pausedAt: Date | null;
  accumulatedPausedSec: number;
  extendedSec: number;
  timeoutRecordedAt: Date | null;
  completedAt: Date | null;
  actualDurationSec: number | null;
  overtimeSec: number | null;
  completedBy: string | null;
  completionSource: StepSource | null;
};

export type TimerEvent = {
  sequenceNo: number;
  eventType: TimerEventType;
  at: Date;
  source: StepSource;
  actorId: string | null;
  remainingSeconds: number | null;
  metadata?: Record<string, unknown>;
};

export type Outcome = "completed" | "end_session" | "fault" | null;

export type EngineResult = {
  changed: Set<number>;
  events: TimerEvent[];
  outcome: Outcome;
  error: string | null;
};

const DONE: StepStatus[] = ["completed", "skipped", "timed_out", "failed"];
const isDone = (step: StepState) => DONE.includes(step.status);
const seconds = (ms: number) => Math.floor(ms / 1000);

export function elapsedSeconds(step: StepState, now: Date): number {
  if (!step.startedAt) return 0;
  const end = step.completedAt ?? step.pausedAt ?? now;
  return Math.max(0, seconds(end.getTime() - step.startedAt.getTime()) - step.accumulatedPausedSec);
}

export function budgetSeconds(step: StepState) {
  return step.targetDurationSec + step.extendedSec;
}

export function remainingSeconds(step: StepState, now: Date): number {
  return budgetSeconds(step) - elapsedSeconds(step, now);
}

export function phase(step: StepState, now: Date): "running" | "warning" | "overtime" | null {
  if (step.status !== "running" && step.status !== "paused") return null;
  const remaining = remainingSeconds(step, now);
  if (remaining <= 0) return "overtime";
  if (step.warningBeforeSec > 0 && remaining <= step.warningBeforeSec) return "warning";
  return "running";
}

/** Who may complete a step by hand or by signal. */
export function sourceAllowed(step: StepState, source: StepSource, allowManualOverride: boolean): boolean {
  if (source === "system") return true;
  switch (step.controlType) {
    case "DEVICE":
      return source === "device" || (source === "staff" && allowManualOverride);
    case "MANUAL":
      if (source === "device" || source === "timer") return false;
      if (step.confirmationBy === "customer") return source === "customer" || source === "staff";
      if (step.confirmationBy === "staff") return source === "staff";
      return true;
    case "TIMER":
    case "TIMER_DEVICE":
      return true;
  }
}

export function canCustomerComplete(step: StepState, now: Date) {
  return (step.status === "running" || step.status === "paused")
    && sourceAllowed(step, "customer", false)
    && (step.controlType === "MANUAL" || elapsedSeconds(step, now) >= step.minDurationSec);
}

function result(): EngineResult {
  return { changed: new Set(), events: [], outcome: null, error: null };
}

function event(step: StepState, eventType: TimerEventType, at: Date, source: StepSource, actorId: string | null, metadata?: Record<string, unknown>): TimerEvent {
  return { sequenceNo: step.sequenceNo, eventType, at, source, actorId, remainingSeconds: remainingSeconds(step, at), metadata };
}

function startStep(step: StepState, at: Date, source: StepSource, out: EngineResult, actorId: string | null = null) {
  step.status = "running";
  step.startedAt = at;
  step.pausedAt = null;
  out.changed.add(step.sequenceNo);
  out.events.push(event(step, "start", at, source, actorId));
}

function finishStep(step: StepState, at: Date, source: StepSource, actorId: string | null, out: EngineResult, status: StepStatus = "completed") {
  if (step.status === "paused" && step.pausedAt) {
    step.accumulatedPausedSec += Math.max(0, seconds(at.getTime() - step.pausedAt.getTime()));
    step.pausedAt = null;
  }
  step.status = status;
  step.completedAt = at;
  step.actualDurationSec = elapsedSeconds(step, at);
  step.overtimeSec = Math.max(0, step.actualDurationSec - budgetSeconds(step));
  step.completedBy = actorId;
  step.completionSource = source;
  out.changed.add(step.sequenceNo);
  out.events.push(event(step, status === "skipped" ? "skip" : status === "failed" ? "fault" : "complete", at, source, actorId));
}

function nextPending(steps: StepState[], after: number) {
  return steps.filter((step) => step.sequenceNo > after && step.status === "pending")
    .sort((a, b) => a.sequenceNo - b.sequenceNo)[0] ?? null;
}

function current(steps: StepState[]) {
  return steps.find((step) => step.status === "running" || step.status === "paused") ?? null;
}

function settle(steps: StepState[], out: EngineResult) {
  if (!out.outcome && steps.length && steps.every(isDone)) out.outcome = "completed";
}

/** The moment a running step's budget ran out (pauses excluded). */
function expiryTime(step: StepState): Date {
  return new Date(step.startedAt!.getTime() + (budgetSeconds(step) + step.accumulatedPausedSec) * 1000);
}

function afterFinish(steps: StepState[], step: StepState, at: Date, out: EngineResult) {
  if (!step.autoAdvance) return;
  const next = nextPending(steps, step.sequenceNo);
  if (next) startStep(next, at, "system", out);
}

/** Start the first pending step (session start). */
export function startSession(steps: StepState[], at: Date): EngineResult {
  const out = result();
  if (!current(steps)) {
    const first = nextPending(steps, 0);
    if (first) startStep(first, at, "system", out);
  }
  return out;
}

export type AdvanceOptions = {
  /**
   * Apply `fault` / `end_session` timeout actions. Off for the server clock: the kiosk runs the
   * same engine locally and reports what really happened, so a silent kiosk is never faulted.
   */
  applyTimeoutActions?: boolean;
};

/** Move time forward to `now`: auto-complete timer stages, record timeouts, apply timeout actions. */
export function advance(steps: StepState[], now: Date, out: EngineResult = result(), options: AdvanceOptions = {}): EngineResult {
  const applyTimeoutActions = options.applyTimeoutActions ?? true;
  for (let guard = 0; guard < steps.length * 2 + 2; guard += 1) {
    const step = current(steps);
    if (!step || step.status !== "running") break;
    if (remainingSeconds(step, now) > 0) break;
    const endAt = expiryTime(step);
    const timerDriven = step.controlType === "TIMER" || step.controlType === "TIMER_DEVICE";
    if (timerDriven && step.autoComplete) {
      finishStep(step, endAt, "timer", null, out);
      afterFinish(steps, step, endAt, out);
      continue;
    }
    if (!step.timeoutRecordedAt) {
      step.timeoutRecordedAt = endAt;
      out.changed.add(step.sequenceNo);
      out.events.push(event(step, "timeout", endAt, "timer", null));
    }
    if (step.timeoutAction === "advance") {
      // overtimeLimitSec is the grace period after the target before moving on.
      const advanceAt = new Date(endAt.getTime() + (step.overtimeLimitSec ?? 0) * 1000);
      if (now.getTime() < advanceAt.getTime()) break;
      finishStep(step, advanceAt, "timer", null, out);
      afterFinish(steps, step, advanceAt, out);
      continue;
    }
    if (!applyTimeoutActions) break;
    if (step.timeoutAction === "fault") {
      finishStep(step, endAt, "system", null, out, "failed");
      out.outcome = "fault";
      return out;
    }
    if (step.timeoutAction === "end_session") {
      const limit = step.overtimeLimitSec ?? 0;
      const endSessionAt = new Date(endAt.getTime() + limit * 1000);
      if (now.getTime() >= endSessionAt.getTime()) {
        finishStep(step, endSessionAt, "system", null, out, "timed_out");
        for (const rest of steps.filter((candidate) => candidate.status === "pending")) {
          finishStep(rest, endSessionAt, "system", null, out, "skipped");
        }
        out.outcome = "end_session";
        return out;
      }
    }
    break;
  }
  settle(steps, out);
  return out;
}

export type StepAction =
  | { type: "start"; sequenceNo: number }
  | { type: "complete"; sequenceNo: number }
  | { type: "skip"; sequenceNo: number }
  | { type: "pause"; sequenceNo: number }
  | { type: "resume"; sequenceNo: number }
  | { type: "extend"; sequenceNo: number; seconds: number }
  /** Machine finished its program: complete every remaining machine stage. */
  | { type: "finish_all" };

export function applyAction(
  steps: StepState[],
  action: StepAction,
  at: Date,
  source: StepSource,
  options: { actorId?: string | null; allowManualOverride?: boolean; now?: Date } & AdvanceOptions = {},
): EngineResult {
  const now = options.now ?? at;
  const actorId = options.actorId ?? null;
  const out = advance(steps, at, undefined, options);
  if (out.outcome) return out;
  const fail = (error: string) => ({ ...out, error });

  if (action.type === "finish_all") {
    for (const step of steps.filter((candidate) => !isDone(candidate)).sort((a, b) => a.sequenceNo - b.sequenceNo)) {
      if (!step.startedAt) startStep(step, at, source, out, actorId);
      finishStep(step, at, source, actorId, out);
    }
    settle(steps, out);
    return out;
  }

  const step = steps.find((candidate) => candidate.sequenceNo === action.sequenceNo);
  if (!step) return fail("STEP_NOT_FOUND");
  switch (action.type) {
    case "start": {
      if (step.status === "running" || isDone(step)) return out;
      const running = current(steps);
      if (running && running.sequenceNo !== step.sequenceNo) {
        // A device starting the next stage implies the previous one ended.
        if (running.sequenceNo < step.sequenceNo && sourceAllowed(running, source, options.allowManualOverride ?? false)) {
          finishStep(running, at, source, actorId, out);
        } else {
          return fail("STEP_NOT_RUNNING");
        }
      }
      for (const skipped of steps.filter((candidate) => candidate.status === "pending" && candidate.sequenceNo < step.sequenceNo)) {
        finishStep(skipped, at, source, actorId, out, "skipped");
      }
      startStep(step, at, source, out, actorId);
      break;
    }
    case "complete":
    case "skip": {
      if (isDone(step)) return out;
      if (step.status === "pending") {
        const running = current(steps);
        if (running) return fail("STEP_NOT_RUNNING");
        startStep(step, at, source, out, actorId);
      }
      const override = source === "staff" && step.controlType === "DEVICE";
      // The kiosk's own timer may close a manual stage once its grace period has run out.
      const deviceTimeout = source === "device" && step.controlType === "MANUAL"
        && remainingSeconds(step, at) <= -(step.overtimeLimitSec ?? 0);
      if (!deviceTimeout && !sourceAllowed(step, source, options.allowManualOverride ?? false)) return fail("SOURCE_NOT_ALLOWED");
      if (action.type === "complete" && source === "customer" && step.controlType !== "MANUAL"
        && elapsedSeconds(step, at) < step.minDurationSec) {
        return fail("MIN_DURATION_NOT_REACHED");
      }
      if (override) out.events.push(event(step, "override", at, source, actorId));
      finishStep(step, at, source, actorId, out, action.type === "skip" ? "skipped" : "completed");
      afterFinish(steps, step, at, out);
      break;
    }
    case "pause": {
      if (step.status === "paused") return out;
      if (step.status !== "running") return fail("STEP_NOT_RUNNING");
      if (!step.pauseAllowed && source !== "staff") return fail("PAUSE_NOT_ALLOWED");
      step.status = "paused";
      step.pausedAt = at;
      out.changed.add(step.sequenceNo);
      out.events.push(event(step, "pause", at, source, actorId));
      break;
    }
    case "resume": {
      if (step.status === "running") return out;
      if (step.status !== "paused" || !step.pausedAt) return fail("STEP_NOT_RUNNING");
      step.accumulatedPausedSec += Math.max(0, seconds(at.getTime() - step.pausedAt.getTime()));
      step.pausedAt = null;
      step.status = "running";
      out.changed.add(step.sequenceNo);
      out.events.push(event(step, "resume", at, source, actorId));
      break;
    }
    case "extend": {
      if (step.status !== "running" && step.status !== "paused") return fail("STEP_NOT_RUNNING");
      const extra = Math.max(1, Math.min(600, Math.round(action.seconds)));
      step.extendedSec += extra;
      step.timeoutRecordedAt = null;
      out.changed.add(step.sequenceNo);
      out.events.push(event(step, "extend", at, source, actorId, { seconds: extra }));
      break;
    }
  }
  advance(steps, now, out, options);
  settle(steps, out);
  return out;
}
