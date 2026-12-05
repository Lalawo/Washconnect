import assert from "node:assert/strict";
import { test } from "node:test";
import { advance, applyAction, remainingSeconds, phase, startSession } from "./washTimer.ts";

const T0 = new Date("2026-12-05T10:00:00Z");
const at = (s) => new Date(T0.getTime() + s * 1000);

function step(sequenceNo, controlType, target, extra = {}) {
  return {
    sequenceNo, controlType, targetDurationSec: target, minDurationSec: 0, warningBeforeSec: 5,
    timeoutAction: "wait", autoComplete: controlType === "TIMER" || controlType === "TIMER_DEVICE", autoAdvance: true,
    confirmationBy: "any", pauseAllowed: true, overtimeLimitSec: null, status: "pending", startedAt: null, pausedAt: null,
    accumulatedPausedSec: 0, extendedSec: 0, timeoutRecordedAt: null, completedAt: null, actualDurationSec: null,
    overtimeSec: null, completedBy: null, completionSource: null, ...extra,
  };
}

function selfWash() {
  return [
    step(1, "TIMER_DEVICE", 30),
    step(2, "TIMER_DEVICE", 20),
    step(3, "MANUAL", 60, { confirmationBy: "customer", overtimeLimitSec: 300, timeoutAction: "advance" }),
    step(4, "TIMER_DEVICE", 30),
    step(5, "MANUAL", 10, { timeoutAction: "end_session", overtimeLimitSec: 120, pauseAllowed: false }),
  ];
}

test("timer stages chain exactly even when read late", () => {
  const steps = selfWash();
  startSession(steps, at(0));
  const out = advance(steps, at(75));
  assert.equal(steps[0].status, "completed");
  assert.equal(steps[0].completedAt.getTime(), at(30).getTime());
  assert.equal(steps[1].completedAt.getTime(), at(50).getTime());
  assert.equal(steps[2].status, "running");
  assert.equal(steps[2].startedAt.getTime(), at(50).getTime());
  assert.equal(remainingSeconds(steps[2], at(75)), 35);
  assert.equal(out.outcome, null);
  // manual brush stage waits for the customer, then advances after its grace period
  advance(steps, at(200));
  assert.equal(steps[2].status, "running");
  assert.equal(phase(steps[2], at(200)), "overtime");
  advance(steps, at(50 + 60 + 300));
  assert.equal(steps[2].status, "completed");
  assert.equal(steps[2].completionSource, "timer");
  assert.equal(steps[3].startedAt.getTime(), at(410).getTime());
});

test("server clock never faults or ends a session by itself", () => {
  const steps = [step(1, "DEVICE", 40, { timeoutAction: "fault" })];
  startSession(steps, at(0));
  const quiet = advance(steps, at(500), undefined, { applyTimeoutActions: false });
  assert.equal(quiet.outcome, null);
  assert.equal(steps[0].status, "running");
  assert.ok(steps[0].timeoutRecordedAt);
  assert.equal(advance(steps, at(500)).outcome, "fault");
});

test("kiosk timer may close a manual stage after its grace", () => {
  const steps = [step(1, "MANUAL", 10, { overtimeLimitSec: 60 })];
  startSession(steps, at(0));
  assert.equal(applyAction(steps, { type: "complete", sequenceNo: 1 }, at(30), "device").error, "SOURCE_NOT_ALLOWED");
  assert.equal(applyAction(steps, { type: "complete", sequenceNo: 1 }, at(70), "device").error, null);
});

test("customer completes manual stages; session completes", () => {
  const steps = selfWash();
  startSession(steps, at(0));
  assert.equal(applyAction(steps, { type: "complete", sequenceNo: 3 }, at(80), "customer").error, null);
  assert.equal(steps[3].status, "running");
  const out = applyAction(steps, { type: "complete", sequenceNo: 5 }, at(115), "customer");
  assert.equal(out.error, null);
  assert.equal(out.outcome, "completed");
});

test("pause keeps remaining time; extend adds time", () => {
  const steps = selfWash();
  startSession(steps, at(0));
  applyAction(steps, { type: "pause", sequenceNo: 1 }, at(10), "customer");
  assert.equal(remainingSeconds(steps[0], at(100)), 20);
  applyAction(steps, { type: "resume", sequenceNo: 1 }, at(100), "customer");
  applyAction(steps, { type: "extend", sequenceNo: 1, seconds: 15 }, at(101), "customer");
  advance(steps, at(130));
  assert.equal(steps[0].status, "running");
  advance(steps, at(136));
  assert.equal(steps[0].status, "completed");
  assert.equal(steps[0].completedAt.getTime(), at(135).getTime());
});

test("device stages refuse customers; staff override needs permission", () => {
  const steps = [step(1, "DEVICE", 40), step(2, "DEVICE", 10)];
  startSession(steps, at(0));
  assert.equal(applyAction(steps, { type: "complete", sequenceNo: 1 }, at(5), "customer").error, "SOURCE_NOT_ALLOWED");
  assert.equal(applyAction(steps, { type: "complete", sequenceNo: 1 }, at(5), "staff").error, "SOURCE_NOT_ALLOWED");
  assert.equal(applyAction(steps, { type: "complete", sequenceNo: 1 }, at(5), "staff", { allowManualOverride: true }).error, null);
  advance(steps, at(500));
  assert.equal(steps[1].status, "running"); // timer never completes a device stage
  const out = applyAction(steps, { type: "finish_all" }, at(501), "device");
  assert.equal(out.outcome, "completed");
});

test("manual confirmation times out and ends the session", () => {
  const steps = selfWash();
  startSession(steps, at(0));
  applyAction(steps, { type: "complete", sequenceNo: 3 }, at(60), "customer");
  const out = advance(steps, at(60 + 30 + 10 + 121));
  assert.equal(out.outcome, "end_session");
  assert.equal(steps[4].status, "timed_out");
});

test("minimum duration is enforced for customers on timer stages", () => {
  const steps = [step(1, "TIMER", 30, { minDurationSec: 10 }), step(2, "TIMER", 30)];
  startSession(steps, at(0));
  assert.equal(applyAction(steps, { type: "complete", sequenceNo: 1 }, at(5), "customer").error, "MIN_DURATION_NOT_REACHED");
  assert.equal(applyAction(steps, { type: "complete", sequenceNo: 1 }, at(12), "customer").error, null);
  assert.equal(steps[1].startedAt.getTime(), at(12).getTime());
});
