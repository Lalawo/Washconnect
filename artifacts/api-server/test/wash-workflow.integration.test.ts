import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq } from "drizzle-orm";
import {
  branchesTable,
  db,
  deviceCredentialsTable,
  devicesTable,
  kioskCreditsTable,
  locationBaysTable,
  locationZonesTable,
  locationsTable,
  machineSessionsTable,
  organizationsTable,
  partnersTable,
  pool,
  washOrdersTable,
  washServicesTable,
  washSessionStepsTable,
  washStageTimerEventsTable,
  washWorkflowChangeLogsTable,
} from "@workspace/db";
import deviceApiRouter, { setSiteGateForTests } from "../src/routes/deviceApi";
import washWorkflowsRouter from "../src/routes/washWorkflows";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { formatDeviceToken, hashDeviceSecret, newDeviceSecret, tokenPrefix } from "../src/lib/deviceTokens";

const runId = randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let partnerId = "";
let siteId = "";
let site2Id = "";
const tokens: Record<"self" | "auto", string> = { self: "", auto: "" };

type CallInit = { method?: string; body?: unknown; headers?: Record<string, string>; device?: "self" | "auto"; portal?: "super_admin" | "partner" };
async function call(path: string, init: CallInit = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", ...(init.headers ?? {}) };
  if (init.device) headers.authorization = `Bearer ${tokens[init.device]}`;
  if (init.portal) headers["x-washconnect-dev-portal"] = init.portal;
  const response = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? "GET",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

function ev(type: string, visitId: number, data: Record<string, unknown> = {}, secondsAgo = 0, eventId = randomUUID()) {
  return { eventId, type, visitId, occurredAt: new Date(Date.now() - secondsAgo * 1000).toISOString(), data };
}
async function post(device: "self" | "auto", ...events: ReturnType<typeof ev>[]) {
  const result = await call("/api/device/events", { method: "POST", device, body: { events } });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body.results as Array<{ status: string; error: string | null }>;
}
async function visit(device: "self" | "auto", id: number) {
  const result = await call(`/api/device/visits/${id}`, { device });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body;
}

async function makeDevice(branchId: number, configuration: Record<string, unknown>) {
  const [device] = await db.insert(devicesTable).values({
    branchId, deviceType: "kiosk", iotTopic: `wc/wf/${runId}/${randomUUID().slice(0, 6)}`, status: "online", configuration,
  }).returning();
  const id = randomUUID();
  const secret = newDeviceSecret();
  const token = formatDeviceToken(id, secret);
  await db.insert(deviceCredentialsTable).values({ id, deviceId: device!.id, tokenPrefix: tokenPrefix(token), secretHash: hashDeviceSecret(secret) });
  return { device: device!, token };
}

before(async () => {
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();
  setSiteGateForTests(async () => true);

  const [existingPartner] = await db.select({ id: partnersTable.id }).from(partnersTable)
    .where(eq(partnersTable.status, "active")).orderBy(partnersTable.createdAt).limit(1);
  if (existingPartner) {
    partnerId = existingPartner.id;
  } else {
    const [organization] = await db.insert(organizationsTable).values({ organizationCode: `WF-${runId}`, organizationName: `WF ${runId}` }).returning();
    const [partner] = await db.insert(partnersTable).values({
      organizationId: organization!.id, partnerCode: `WFP-${runId}`, partnerName: `Partner ${runId}`,
    }).returning();
    partnerId = partner!.id;
  }
  const [branch] = await db.insert(branchesTable).values({ name: `WF ${runId}`, address: "Test" }).returning();
  const [branch2] = await db.insert(branchesTable).values({ name: `WF2 ${runId}`, address: "Test" }).returning();
  const [location] = await db.insert(locationsTable).values({
    partnerId, locationCode: `WF${runId}`, locationName: `Trạm WF ${runId}`, legacyBranchId: branch!.id, status: "active",
    developmentProfile: {
      englishName: "", siteType: "", siteCategory: "", timezone: "Asia/Ho_Chi_Minh", expectedStaffCount: null,
      contacts: [], holidaySchedule: [], managementNotes: "",
      bankQr: { bankBin: "970436", accountNumber: "0011009999999", accountName: "Tram WF" },
    } as never,
  }).returning();
  const [location2] = await db.insert(locationsTable).values({
    partnerId, locationCode: `WF2${runId}`, locationName: `Trạm WF2 ${runId}`, legacyBranchId: branch2!.id, status: "active",
  }).returning();
  siteId = location!.id;
  site2Id = location2!.id;
  const [zone] = await db.insert(locationZonesTable).values({ locationId: siteId, zoneCode: "Z1", zoneName: "Zone 1" } as never).returning();

  await db.insert(washServicesTable).values([
    {
      branchId: branch!.id, code: `BASIC_${runId}`, name: "Rửa cơ bản", modes: ["self", "automatic"], vehicleTypes: ["car"],
      pricingRules: [{ vehicleType: "car", mode: "self", price: 30000 }, { vehicleType: "car", mode: "automatic", price: 60000 }],
    },
  ]);
  const self = await makeDevice(branch!.id, {
    kiosk: { vehicleTypes: ["car"], packages: { [`BASIC_${runId}`]: {} }, cash: { staff: true, acceptor: true } },
  });
  const auto = await makeDevice(branch!.id, {
    kiosk: { vehicleTypes: ["car"], packages: { [`BASIC_${runId}`]: { programId: 3 } }, cash: { staff: true } },
  });
  tokens.self = self.token;
  tokens.auto = auto.token;
  await db.insert(locationBaysTable).values([
    { locationId: siteId, zoneId: zone!.id, bayCode: "S1", bayName: "Khoang tự rửa 1", bayType: "SELF_SERVICE_BAY", machineId: self.device.id },
    { locationId: siteId, zoneId: zone!.id, bayCode: "A1", bayName: "Buồng tự động 1", bayType: "AUTOMATIC_BAY", machineId: auto.device.id },
  ]);

  const app = express();
  app.use(express.json());
  app.use("/api", deviceApiRouter);
  app.use("/api", washWorkflowsRouter);
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server?.close();
  await pool.end();
});

test("kiosk config carries the bay's wash model, inherited workflows and cash settings", async () => {
  const self = await call("/api/device/config", { device: "self" });
  assert.equal(self.status, 200, JSON.stringify(self.body));
  assert.equal(self.body.washModel, "SELF_WASH");
  assert.equal(self.body.workflows[0].code, "WF-SELF-001");
  assert.equal(self.body.workflows[0].isDefault, true);
  assert.deepEqual(self.body.workflows[0].stages.map((stage: { stageCode: string }) => stage.stageCode),
    ["PRE_RINSE", "FOAM", "BRUSH_WASH", "FINAL_RINSE", "COMPLETION_CHECK"]);
  assert.equal(self.body.workflows[0].stages[2].timeoutAction, "advance");
  assert.equal(self.body.workflows[0].stages[2].overtimeLimitSeconds, 300);
  assert.equal(self.body.packages[0].price, 30000);
  assert.ok(self.body.payment.methods.includes("cash"));
  assert.deepEqual(self.body.payment.cash, { staff: true, acceptor: true });

  const auto = await call("/api/device/config", { device: "auto" });
  assert.equal(auto.body.washModel, "AUTOMATIC_WASH");
  assert.deepEqual(auto.body.workflows.map((workflow: { code: string }) => workflow.code), ["WF-AUTO-001", "WF-AUTO-002"]);
  assert.equal(auto.body.packages[0].price, 60000);
  assert.equal(auto.body.workflows[0].stages.some((stage: { stageCode: string }) => stage.stageCode === "VEHICLE_EXIT"), false);
});

test("self-wash: bill acceptor pays, timers chain on the server, customer finishes", async () => {
  const created = await call("/api/device/visits", {
    method: "POST", device: "self", headers: { "idempotency-key": randomUUID() },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 30000 },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.washMode, "self");
  assert.equal(created.body.workflow.code, "WF-SELF-001");
  assert.equal(created.body.steps.length, 5);
  assert.equal(created.body.steps[0].status, "pending");
  const id = created.body.id as number;

  // Bill acceptor: 20k + 20k for a 30k order → paid, 10k credited.
  const noteA = randomUUID();
  assert.equal((await post("self", ev("cash.inserted", id, { amount: 20000, noteId: "n1" }, 0, noteA)))[0]!.status, "accepted");
  assert.equal((await post("self", ev("cash.inserted", id, { amount: 20000, noteId: "n1" }, 0, noteA)))[0]!.status, "duplicate");
  let status = await call(`/api/device/visits/${id}/payment`, { device: "self" });
  assert.equal(status.body.cashReceived, 20000);
  assert.equal(status.body.paymentStatus, "unpaid");
  await post("self", ev("cash.inserted", id, { amount: 20000, noteId: "n2" }));
  status = await call(`/api/device/visits/${id}/payment`, { device: "self" });
  assert.equal(status.body.paymentStatus, "paid");
  assert.equal(status.body.paidMethod, "cash");
  assert.equal(status.body.confirmedBy, "cash_acceptor");
  const credits = await db.select().from(kioskCreditsTable).where(eq(kioskCreditsTable.visitId, id));
  assert.deepEqual(credits.map((credit) => [credit.reason, Number(credit.amount)]), [["overpayment", 10000]]);

  // Started 55 s ago (replayed): PRE_RINSE 30 + FOAM 20 done by timer, BRUSH_WASH running for 5 s.
  await post("self", ev("wash.started", id, {}, 55));
  let view = await visit("self", id);
  assert.equal(view.status, "washing");
  assert.deepEqual(view.steps.map((step: { status: string }) => step.status), ["completed", "completed", "running", "pending", "pending"]);
  assert.equal(view.steps[0].completionSource, "timer");
  assert.equal(view.currentStep, 3);
  assert.ok(view.steps[2].remainingSeconds <= 55 && view.steps[2].remainingSeconds >= 53, String(view.steps[2].remainingSeconds));
  assert.equal(view.steps[2].canComplete, true);

  // A customer cannot finish FINAL_RINSE before its minimum; the kiosk's own timer (device) can.
  assert.equal((await post("self", ev("stage.completed", id, { sequenceNo: 3, source: "customer" })))[0]!.status, "accepted");
  const early = await post("self", ev("stage.completed", id, { sequenceNo: 4, source: "customer" }));
  assert.equal(early[0]!.error, "MIN_DURATION_NOT_REACHED");
  assert.equal((await post("self", ev("stage.completed", id, { sequenceNo: 5, source: "customer" })))[0]!.error, "STEP_NOT_RUNNING");
  await post("self", ev("stage.completed", id, { sequenceNo: 4, source: "device" }));
  view = await visit("self", id);
  assert.equal(view.currentStep, 5);
  assert.equal((await post("self", ev("stage.completed", id, { sequenceNo: 5, source: "customer" })))[0]!.status, "accepted");
  view = await visit("self", id);
  assert.equal(view.status, "exited");
  assert.equal(view.outcome, "completed");
  const [session] = await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, id));
  const events = await db.select().from(washStageTimerEventsTable)
    .innerJoin(washSessionStepsTable, eq(washSessionStepsTable.id, washStageTimerEventsTable.sessionStepId))
    .where(eq(washSessionStepsTable.machineSessionId, session!.id));
  assert.ok(events.length >= 10);
});

test("snapshot: a site override changes new sessions only", async () => {
  const created = await call("/api/device/visits", {
    method: "POST", device: "self", headers: { "idempotency-key": randomUUID() },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 30000 },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const before = (await call("/api/device/config", { device: "self" })).body.configVersion;

  // Super admin adds a site assignment of WF-SELF-001 with FOAM 20 → 24 (platform grants ±20%).
  const assignment = await call("/api/v1/wash-workflow-assignments", {
    method: "POST", portal: "super_admin", body: { workflowCode: "WF-SELF-001", scopeType: "SITE", locationId: siteId },
  });
  assert.equal(assignment.status, 201, JSON.stringify(assignment.body));
  assert.equal(assignment.body.status, "active");
  const tooMuch = await call(`/api/v1/wash-workflow-assignments/${assignment.body.id}/overrides`, {
    method: "PUT", portal: "super_admin", body: { overrides: [{ stageCode: "FOAM", targetDurationSec: 30, reason: "test" }] },
  });
  assert.equal(tooMuch.status, 422);
  assert.equal(tooMuch.body.code, "DURATION_OUT_OF_RANGE");
  const saved = await call(`/api/v1/wash-workflow-assignments/${assignment.body.id}/overrides`, {
    method: "PUT", portal: "super_admin", body: { overrides: [{ stageCode: "FOAM", targetDurationSec: 24, reason: "Xà phòng đặc" }] },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));

  const config = (await call("/api/device/config", { device: "self" })).body;
  assert.notEqual(config.configVersion, before);
  assert.equal(config.workflows[0].stages[1].targetSeconds, 24);
  const running = await visit("self", created.body.id);
  assert.equal(running.steps[1].targetSeconds, 20);

  const effective = await call(`/api/v1/wash-workflow-effective?locationId=${siteId}&washModel=SELF_WASH`, { portal: "super_admin" });
  assert.equal(effective.status, 200);
  assert.equal(effective.body[0].stages[1].durationSource, "SITE");
  assert.equal(effective.body[0].assignmentScope, "SITE");

  await call(`/api/device/visits/${created.body.id}/cancel`, { method: "POST", device: "self", body: { reason: "customer_cancelled" } });
});

test("automatic: chosen workflow, staff cash, machine stages, staff override, machine done closes", async () => {
  const wrong = await call("/api/device/visits", {
    method: "POST", device: "auto", headers: { "idempotency-key": randomUUID() },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 60000, workflowCode: "WF-SELF-001" },
  });
  assert.equal(wrong.status, 422);
  assert.equal(wrong.body.code, "WORKFLOW_UNAVAILABLE");
  const created = await call("/api/device/visits", {
    method: "POST", device: "auto", headers: { "idempotency-key": randomUUID() },
    body: { packageId: `BASIC_${runId}`, expectedAmount: 60000, workflowCode: "WF-AUTO-002" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.workflow.code, "WF-AUTO-002");
  assert.equal(created.body.steps[3].targetSeconds, 70);
  const id = created.body.id as number;

  const cash = await call(`/api/device/visits/${id}/payment-intents`, {
    method: "POST", device: "auto", headers: { "idempotency-key": randomUUID() }, body: { method: "cash" },
  });
  assert.equal(cash.status, 201, JSON.stringify(cash.body));
  assert.equal(cash.body.method, "cash");
  // The acceptor is not enabled on this kiosk.
  assert.equal((await post("auto", ev("cash.inserted", id, { amount: 50000 })))[0]!.error, "METHOD_NOT_AVAILABLE");
  // Staff mark the order paid in the operations screen.
  await db.update(washOrdersTable).set({ paymentStatus: "paid" }).where(eq(washOrdersTable.visitId, id));
  const status = await call(`/api/device/visits/${id}/payment`, { device: "auto" });
  assert.equal(status.body.paymentStatus, "paid");
  assert.equal(status.body.paidMethod, "cash");

  // Machine accepts START: washing begins with VEHICLE_POSITIONING.
  await post("auto", ev("stage.started", id, { sequenceNo: 1, source: "device" }));
  let view = await visit("auto", id);
  assert.equal(view.status, "washing");
  assert.equal(view.currentStep, 1);
  assert.equal((await post("auto", ev("wash.started", id)))[0]!.status, "accepted");
  // PLC jumps to stage 4: 1 completes, 2 and 3 are recorded as skipped.
  await post("auto", ev("stage.started", id, { sequenceNo: 4, source: "device" }));
  view = await visit("auto", id);
  assert.deepEqual(view.steps.map((step: { status: string }) => step.status), ["completed", "skipped", "skipped", "running", "pending", "pending"]);
  // Customers cannot finish a machine stage.
  assert.equal((await post("auto", ev("stage.completed", id, { sequenceNo: 4, source: "customer" })))[0]!.error, "SOURCE_NOT_ALLOWED");

  const [session] = await db.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, id));
  const monitor = await call(`/api/v1/operations/wash-monitor?locationId=${siteId}`, { portal: "super_admin" });
  assert.equal(monitor.status, 200, JSON.stringify(monitor.body));
  const row = monitor.body.sessions.find((item: { sessionId: string }) => item.sessionId === session!.id);
  assert.equal(row.currentStep, 4);
  assert.equal(row.bayCode, "A1");
  const plain = await call(`/api/v1/operations/wash-sessions/${session!.id}/steps/4`, {
    method: "POST", portal: "super_admin", body: { action: "complete" },
  });
  assert.equal(plain.status, 403);
  const noReason = await call(`/api/v1/operations/wash-sessions/${session!.id}/steps/4`, {
    method: "POST", portal: "super_admin", body: { action: "override" },
  });
  assert.equal(noReason.status, 422);
  const override = await call(`/api/v1/operations/wash-sessions/${session!.id}/steps/4`, {
    method: "POST", portal: "super_admin", body: { action: "override", reason: "Cảm biến chổi hỏng, đã kiểm tra bằng mắt" },
  });
  assert.equal(override.status, 200, JSON.stringify(override.body));
  assert.equal(override.body.currentStep, 5);
  assert.equal(override.body.steps[3].completionSource, "staff");

  await post("auto", ev("wash.completed", id, { counters: { water: 12 } }));
  view = await visit("auto", id);
  assert.equal(view.status, "exited");
  assert.equal(view.outcome, "completed");
  assert.ok(view.steps.every((step: { status: string }) => ["completed", "skipped"].includes(step.status)));
});

test("super admin versions a workflow; partner assigns within limits and needs approval", async () => {
  const code = `WF-T-${runId}`;
  const createdWf = await call("/api/v1/wash-workflows", {
    method: "POST", portal: "super_admin",
    body: { workflowCode: code, workflowName: "Tự rửa thử", washModel: "SELF_WASH", cloneFromWorkflowCode: "WF-SELF-001" },
  });
  assert.equal(createdWf.status, 201, JSON.stringify(createdWf.body));
  const draft = createdWf.body.versions[0];
  assert.equal(draft.status, "draft");
  assert.equal(draft.stages.length, 5);
  const stagesWithFoam = (foam: number) => draft.stages.map((stage: { stageCode: string; targetDurationSec: number }) => ({
    stageCode: stage.stageCode,
    targetDurationSec: stage.stageCode === "FOAM" ? foam : stage.targetDurationSec,
  }));
  const badRange = await call(`/api/v1/wash-workflow-versions/${draft.id}/stages`, {
    method: "PUT", portal: "super_admin", body: { stages: [{ stageCode: "FOAM", targetDurationSec: 5 }] },
  });
  assert.equal(badRange.status, 422);
  assert.equal((await call(`/api/v1/wash-workflow-versions/${draft.id}/stages`, {
    method: "PUT", portal: "super_admin", body: { stages: stagesWithFoam(25), changeNote: "Xà phòng 25 giây" },
  })).status, 200);
  const published = await call(`/api/v1/wash-workflow-versions/${draft.id}/publish`, { method: "POST", portal: "super_admin" });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  assert.equal(published.body.workflow.publishedVersion, 1);
  assert.equal((await call(`/api/v1/wash-workflow-versions/${draft.id}/stages`, {
    method: "PUT", portal: "super_admin", body: { stages: stagesWithFoam(30) },
  })).body.code, "VERSION_LOCKED");

  // Partner may not edit the platform catalogue.
  assert.equal((await call("/api/v1/wash-stages", {
    method: "POST", portal: "partner", body: { stageCode: `X_${runId}`, stageName: "X", controlType: "TIMER" },
  })).status, 403);

  // Super admin assigns to the partner with ±20%; the partner proposes a site assignment.
  const partnerAssignment = await call("/api/v1/wash-workflow-assignments", {
    method: "POST", portal: "super_admin",
    body: { workflowCode: code, scopeType: "PARTNER", partnerId, allowOverride: true, maxAdjustmentPercent: 20 },
  });
  assert.equal(partnerAssignment.status, 201, JSON.stringify(partnerAssignment.body));
  const ownOverride = await call(`/api/v1/wash-workflow-assignments/${partnerAssignment.body.id}/overrides`, {
    method: "PUT", portal: "partner", body: { overrides: [{ stageCode: "FOAM", targetDurationSec: 28, reason: "x" }] },
  });
  assert.equal(ownOverride.status, 403);
  assert.equal(ownOverride.body.code, "OVERRIDE_NOT_ALLOWED");

  const siteAssignment = await call("/api/v1/wash-workflow-assignments", {
    method: "POST", portal: "partner", body: { workflowCode: code, scopeType: "SITE", locationId: site2Id, isDefault: true },
  });
  assert.equal(siteAssignment.status, 201, JSON.stringify(siteAssignment.body));
  assert.equal(siteAssignment.body.status, "pending_approval");
  assert.equal(siteAssignment.body.partnerId, partnerId);
  const selfApprove = await call(`/api/v1/wash-workflow-assignments/${siteAssignment.body.id}`, {
    method: "PATCH", portal: "partner", body: { status: "active" },
  });
  assert.equal(selfApprove.body.code, "APPROVAL_REQUIRED");
  assert.equal((await call(`/api/v1/wash-workflow-assignments/${siteAssignment.body.id}/approve`, { method: "POST", portal: "partner" })).status, 403);
  assert.equal((await call(`/api/v1/wash-workflow-assignments/${siteAssignment.body.id}/approve`, { method: "POST", portal: "super_admin" })).status, 200);

  // Site override within the partner's ±20% of 25 s (20–30 s).
  assert.equal((await call(`/api/v1/wash-workflow-assignments/${siteAssignment.body.id}/overrides`, {
    method: "PUT", portal: "partner", body: { overrides: [{ stageCode: "FOAM", targetDurationSec: 31, reason: "x" }] },
  })).status, 422);
  assert.equal((await call(`/api/v1/wash-workflow-assignments/${siteAssignment.body.id}/overrides`, {
    method: "PUT", portal: "partner", body: { overrides: [{ stageCode: "FOAM", targetDurationSec: 30, reason: "Trạm nhiều bụi" }] },
  })).status, 200);

  let effective = await call(`/api/v1/wash-workflow-effective?locationId=${site2Id}&washModel=SELF_WASH`, { portal: "partner" });
  assert.equal(effective.status, 200, JSON.stringify(effective.body));
  let mine = effective.body.find((item: { code: string }) => item.code === code);
  assert.equal(mine.isDefault, true);
  assert.equal(mine.stages[1].targetSeconds, 30);
  assert.equal(mine.stages[1].durationSource, "SITE");

  // Version 2 sets FOAM to 40: the old 30 s override is now outside ±20% and stops applying.
  const draft2 = await call(`/api/v1/wash-workflows/${createdWf.body.workflow.id}/versions`, { method: "POST", portal: "super_admin" });
  const v2 = draft2.body.versions.find((version: { status: string }) => version.status === "draft");
  assert.equal(v2.versionNo, 2);
  await call(`/api/v1/wash-workflow-versions/${v2.id}/stages`, { method: "PUT", portal: "super_admin", body: { stages: stagesWithFoam(40) } });
  await call(`/api/v1/wash-workflow-versions/${v2.id}/publish`, { method: "POST", portal: "super_admin" });
  effective = await call(`/api/v1/wash-workflow-effective?locationId=${site2Id}&washModel=SELF_WASH`, { portal: "partner" });
  mine = effective.body.find((item: { code: string }) => item.code === code);
  assert.equal(mine.version, 2);
  assert.equal(mine.stages[1].targetSeconds, 40);
  assert.equal(mine.stages[1].durationSource, "VERSION");
  const detail = await call(`/api/v1/wash-workflows/${createdWf.body.workflow.id}`, { portal: "partner" });
  assert.deepEqual(detail.body.versions.map((version: { status: string }) => version.status), ["published", "retired"]);

  const logs = await db.select().from(washWorkflowChangeLogsTable)
    .where(and(eq(washWorkflowChangeLogsTable.entityType, "wash_workflow_assignment"), eq(washWorkflowChangeLogsTable.entityId, siteAssignment.body.id)));
  assert.deepEqual(logs.map((log) => log.action).sort(), ["approve", "create", "replace_overrides"].sort());
});

test("stage performance report compares standard and actual durations", async () => {
  const report = await call(`/api/v1/wash-workflow-performance?locationId=${siteId}&workflowCode=WF-SELF-001`, { portal: "super_admin" });
  assert.equal(report.status, 200, JSON.stringify(report.body));
  const foam = report.body.find((row: { stageCode: string }) => row.stageCode === "FOAM");
  assert.equal(foam.standardSeconds, 20);
  assert.equal(foam.averageActualSeconds, 20);
  const brush = report.body.find((row: { stageCode: string }) => row.stageCode === "BRUSH_WASH");
  assert.equal(brush.completionRate, 1);
});
