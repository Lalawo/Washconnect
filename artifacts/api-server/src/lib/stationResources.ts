import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  branchesTable, communicationProtocolsTable, db, deviceConnectionProfilesTable, deviceConnectionTestsTable, deviceModelsTable, deviceRequirementAssignmentsTable,
  devicesTable, locationBaysTable, locationLanesTable, locationsTable, locationStatusHistoriesTable, locationWashModelsTable, locationZonesTable,
  machineSessionsTable, platformWashModelsTable, resourceDeviceRequirementsTable, resourceProfileItemsTable, resourceProfilesTable,
  resourceValidationRecordsTable, siteDevelopmentTasksTable, siteWashModelVehicleTypesTable, stationResourceChangeRequestsTable,
  stationResourceGenerationsTable, stationResourceItemsTable, vehicleTypesTable, washMachinesTable, washModelsTable, washModelVehicleTypesTable,
  type ResourceCheck, type ResourceDiffItem, type ResourceGenerationInput, type StationResourceItem,
} from "@workspace/db";
import { silentDevices } from "./deviceConnection";
import { modelRightMessage, unauthorizedModels, vietnamToday } from "./partnerRights";
import {
  assignResourceCodes, diffPlan, modelFitsOperatingModel, OPERATING_MODELS, planResources,
  type PlanItem, type PlanProfile, type PlanQuantity,
} from "./resourcePlan";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Tx | typeof db;
type Station = { id: string; partnerId: string | null };
type Location = typeof locationsTable.$inferSelect;

/** A rule of the station was broken. The message is for the person, the code for the screen. */
export class StationResourceError extends Error {
  constructor(message: string, readonly code: string, readonly status = 409) { super(message); }
}

const OPEN_SESSIONS = ["pending_payment", "paid", "queued", "washing"];

// --- Profiles ---------------------------------------------------------------

export async function loadProfiles(reader: Reader, ids?: string[]): Promise<Array<PlanProfile & typeof resourceProfilesTable.$inferSelect>> {
  if (ids && !ids.length) return [];
  const profiles = await reader.select().from(resourceProfilesTable).where(ids ? inArray(resourceProfilesTable.id, ids) : undefined)
    .orderBy(asc(resourceProfilesTable.scope), asc(resourceProfilesTable.code), desc(resourceProfilesTable.version));
  if (!profiles.length) return [];
  const items = await reader.select().from(resourceProfileItemsTable)
    .where(inArray(resourceProfileItemsTable.profileId, profiles.map((row) => row.id)))
    .orderBy(asc(resourceProfileItemsTable.sortOrder), asc(resourceProfileItemsTable.itemKey));
  const requirements = items.length ? await reader.select().from(resourceDeviceRequirementsTable)
    .where(inArray(resourceDeviceRequirementsTable.profileItemId, items.map((row) => row.id)))
    .orderBy(asc(resourceDeviceRequirementsTable.sortOrder), asc(resourceDeviceRequirementsTable.requirementKey)) : [];
  return profiles.map((profile) => ({
    ...profile,
    items: items.filter((item) => item.profileId === profile.id)
      .map((item) => ({ ...item, requirements: requirements.filter((row) => row.profileItemId === item.id) })),
  }));
}

// --- Plan -------------------------------------------------------------------

export type StationPlan = {
  items: PlanItem[]; adjustable: PlanQuantity[]; problems: string[];
  profiles: Array<{ id: string; code: string; version: number }>;
  washModels: Array<{ id: string; platformModelCode: string; vehicleTypeCodes: string[] }>;
};

/** What the station would get, and every reason why it cannot be generated. */
export async function planStation(reader: Reader, station: Station, input: ResourceGenerationInput): Promise<StationPlan> {
  const problems: string[] = [];
  const modelCodes = input.units.map((unit) => unit.modelCode);
  const [vehicles, models, supported, approved] = await Promise.all([
    reader.select().from(vehicleTypesTable),
    reader.select({
      code: platformWashModelsTable.modelCode, name: platformWashModelsTable.modelName, mode: platformWashModelsTable.operationMode,
      status: platformWashModelsTable.status, approval: platformWashModelsTable.approvalStatus, selectable: platformWashModelsTable.isSelectable,
      washModelId: washModelsTable.id,
    }).from(platformWashModelsTable)
      .leftJoin(washModelsTable, and(eq(washModelsTable.platformModelCode, platformWashModelsTable.modelCode), eq(washModelsTable.status, "active")))
      .where(inArray(platformWashModelsTable.modelCode, modelCodes)).orderBy(asc(washModelsTable.createdAt)),
    reader.select({ code: washModelVehicleTypesTable.platformModelCode, vehicle: washModelVehicleTypesTable.vehicleTypeCode })
      .from(washModelVehicleTypesTable).where(and(inArray(washModelVehicleTypesTable.platformModelCode, modelCodes), eq(washModelVehicleTypesTable.status, "active"))),
    reader.select({ id: resourceProfilesTable.id }).from(resourceProfilesTable).where(eq(resourceProfilesTable.status, "approved")),
  ]);
  const profiles = (await loadProfiles(reader, approved.map((row) => row.id)))
    .filter((row) => row.scope === "station" || modelCodes.includes(row.platformModelCode!));
  const vehicleName = (code: string) => vehicles.find((row) => row.typeCode === code)?.typeName ?? code;
  const modelVehicles: Record<string, string[]> = {};
  for (const row of supported) (modelVehicles[row.code] ??= []).push(row.vehicle);

  if (!(OPERATING_MODELS as readonly string[]).includes(input.operatingModel)) problems.push("Chọn mô hình vận hành của trạm.");
  if (!input.vehicleTypeCodes.length) problems.push("Chọn ít nhất một loại xe trạm phục vụ.");
  if (!input.units.length) problems.push("Chọn ít nhất một mô hình rửa.");
  if (new Set(modelCodes).size !== modelCodes.length) problems.push("Mỗi mô hình rửa chỉ khai báo một dòng số lượng.");
  for (const code of input.vehicleTypeCodes) {
    if (vehicles.find((row) => row.typeCode === code)?.status !== "active") problems.push(`Loại xe ${vehicleName(code)} không tồn tại hoặc đã ngừng dùng.`);
  }
  const washModels: StationPlan["washModels"] = [];
  for (const code of new Set(modelCodes)) {
    const model = models.find((row) => row.code === code);
    if (!model || model.status !== "active" || model.approval !== "approved" || !model.selectable || !model.washModelId) {
      problems.push(`Mô hình rửa ${model?.name ?? code} chưa được duyệt hoặc không dùng được tại trạm.`);
      continue;
    }
    if (!modelFitsOperatingModel(input.operatingModel, model.mode)) problems.push(`Mô hình rửa ${model.name} không hợp với mô hình vận hành đã chọn.`);
    const usable = input.vehicleTypeCodes.filter((vehicle) => modelVehicles[code]?.includes(vehicle));
    if (!usable.length) problems.push(`Mô hình rửa ${model.name} không phục vụ loại xe nào đã chọn.`);
    if (!profiles.some((row) => row.platformModelCode === code)) problems.push(`Mô hình rửa ${model.name} chưa có cấu hình tài nguyên được duyệt.`);
    washModels.push({ id: model.washModelId, platformModelCode: code, vehicleTypeCodes: usable });
  }
  for (const code of input.vehicleTypeCodes) {
    if (!modelCodes.some((model) => modelVehicles[model]?.includes(code))) problems.push(`Chưa có mô hình rửa nào phục vụ ${vehicleName(code)}.`);
  }
  if (!profiles.some((row) => row.scope === "station")) problems.push("Chưa có cấu hình hạ tầng trạm được duyệt.");
  const withoutRight = await unauthorizedModels(reader, station, washModels.map((row) => row.id));
  if (withoutRight.length) problems.push(modelRightMessage(withoutRight.map((model) => model.name)));

  const plan = planResources({
    profiles, input, modelVehicles,
    vehicleCodes: Object.fromEntries(vehicles.map((row) => [row.typeCode, (row.standardCode ?? row.typeCode).toUpperCase().replace(/[^A-Z0-9]/g, "")])),
  });
  const known = new Set(plan.adjustable.map((row) => row.requirementKey));
  for (const row of input.deviceQuantities) if (!known.has(row.requirementKey)) problems.push(`Không có thiết bị ${row.requirementKey} để chỉnh số lượng.`);
  for (const row of plan.adjustable) if (row.required && row.quantity < 1) problems.push(`${row.name}: cần ít nhất 1 thiết bị.`);
  return {
    ...plan, problems: [...new Set(problems)], washModels,
    profiles: profiles.map(({ id, code, version }) => ({ id, code, version })),
  };
}

// --- Generation -------------------------------------------------------------

export async function lockLocation(tx: Tx, id: string) {
  const [location] = await tx.select().from(locationsTable).where(eq(locationsTable.id, id)).for("update");
  if (!location) throw new StationResourceError("Không tìm thấy trạm.", "RESOURCE_NOT_FOUND", 404);
  return location;
}

export async function currentGeneration(reader: Reader, locationId: string) {
  const [row] = await reader.select().from(stationResourceGenerationsTable).where(eq(stationResourceGenerationsTable.locationId, locationId))
    .orderBy(desc(stationResourceGenerationsTable.version)).limit(1);
  return row ?? null;
}

export async function changeStatus(tx: Tx, location: Pick<Location, "id" | "status">, next: string, reason: string, actorId: string | null) {
  if (location.status === next) return;
  await tx.update(locationsTable).set({ status: next, updatedAt: new Date() }).where(eq(locationsTable.id, location.id));
  await tx.insert(locationStatusHistoriesTable).values({ locationId: location.id, previousStatus: location.status, nextStatus: next, reason, changedBy: actorId });
}

/** Creates version 1 of a station's resources. The same request key always gives the same generation. */
export async function generateStation(tx: Tx, options: { locationId: string; requestKey: string; input: ResourceGenerationInput; actorId: string }) {
  const location = await lockLocation(tx, options.locationId);
  const [repeated] = await tx.select().from(stationResourceGenerationsTable).where(eq(stationResourceGenerationsTable.requestKey, options.requestKey));
  if (repeated) {
    if (repeated.locationId !== location.id) throw new StationResourceError("Mã yêu cầu đã dùng cho trạm khác.", "REQUEST_KEY_REUSED");
    return { generation: repeated, created: false };
  }
  if (await currentGeneration(tx, location.id)) {
    throw new StationResourceError("Trạm đã có tài nguyên. Hãy gửi yêu cầu thay đổi thay vì tạo lại.", "RESOURCES_EXIST");
  }
  if (location.status !== "unassigned") throw new StationResourceError("Chỉ sinh tài nguyên cho trạm ở trạng thái Nháp.", "INVALID_STATUS");
  if (!location.partnerId || !location.legacyBranchId) throw new StationResourceError("Gán đối tác cho trạm trước khi sinh tài nguyên.", "PARTNER_REQUIRED");
  const [[bay], [lane]] = await Promise.all([
    tx.select({ id: locationBaysTable.id }).from(locationBaysTable).where(eq(locationBaysTable.locationId, location.id)).limit(1),
    tx.select({ id: locationLanesTable.id }).from(locationLanesTable).where(eq(locationLanesTable.locationId, location.id)).limit(1),
  ]);
  if (bay || lane) throw new StationResourceError("Trạm đã có khoang hoặc làn khai báo tay, không thể sinh tự động để tránh trùng.", "MANUAL_RESOURCES_EXIST");
  const generation = await applyVersion(tx, location, { ...options, version: 1, changeRequestId: null });
  await changeStatus(tx, location, "setup", "Đã sinh tài nguyên theo cấu hình được duyệt, chờ lắp đặt.", options.actorId);
  return { generation, created: true };
}

/** Writes one version: adds what is new, updates what differs and removes what is no longer planned. Nothing is deleted. */
async function applyVersion(tx: Tx, location: Location, options: {
  version: number; requestKey: string; input: ResourceGenerationInput; changeRequestId: string | null; actorId: string;
}) {
  const plan = await planStation(tx, location, options.input);
  if (plan.problems.length) throw new StationResourceError(plan.problems.join(" "), "PLAN_INVALID");
  const held = await tx.select().from(stationResourceItemsTable).where(eq(stationResourceItemsTable.locationId, location.id));
  const diff = diffPlan(held, plan.items);
  const [generation] = await tx.insert(stationResourceGenerationsTable).values({
    locationId: location.id, version: options.version, requestKey: options.requestKey, input: options.input,
    profileVersions: plan.profiles, changeRequestId: options.changeRequestId, createdBy: options.actorId,
  }).returning();

  await applyModels(tx, location, plan, options.actorId);
  await removeItems(tx, location, held.filter((item) => diff.some((row) => row.change === "removed" && row.itemKey === item.itemKey) && item.status === "active"), generation!.id, options.actorId);

  const active = new Map(held.filter((item) => item.status === "active").map((item) => [item.itemKey, item]));
  const planned = new Map(plan.items.map((item) => [item.itemKey, item]));
  const modelId = (code: string | null) => plan.washModels.find((row) => row.platformModelCode === code)?.id ?? null;
  for (const row of diff.filter((entry) => entry.change === "modified")) {
    const item = planned.get(row.itemKey)!, existing = active.get(row.itemKey)!;
    await tx.update(stationResourceItemsTable).set({ ...itemValues(item), generationId: generation!.id }).where(eq(stationResourceItemsTable.id, existing.id));
    if (existing.bayId) await tx.update(locationBaysTable).set({ bayType: item.bayType!, bayName: item.name, washModelId: modelId(item.platformModelCode) }).where(eq(locationBaysTable.id, existing.bayId));
    if (existing.laneId) await tx.update(locationLanesTable).set({ direction: item.laneDirection!, laneName: item.name }).where(eq(locationLanesTable.id, existing.laneId));
    if (existing.machineId) await tx.update(washMachinesTable).set({ machineTypeCode: item.machineTypeCode, machineName: item.name }).where(eq(washMachinesTable.id, existing.machineId));
  }

  const added = plan.items.filter((item) => !active.has(item.itemKey));
  const codes = assignResourceCodes(location.locationCode, added, held.map((item) => item.resourceCode));
  const rows = new Map<string, StationResourceItem>(active);
  let zoneId: string | null = null;
  const tasks: Array<typeof siteDevelopmentTasksTable.$inferInsert> = [];
  for (const item of added) {
    const resourceCode = codes.get(item.itemKey)!;
    const parent = item.parentKey ? rows.get(item.parentKey) ?? null : null;
    const links: { laneId?: string; bayId?: string; machineId?: string } = {};
    if (item.kind === "lane") {
      const [lane] = await tx.insert(locationLanesTable).values({ locationId: location.id, laneCode: resourceCode, laneName: item.name, direction: item.laneDirection! }).returning({ id: locationLanesTable.id });
      links.laneId = lane!.id;
    }
    if (item.kind === "bay") {
      zoneId ??= await washZone(tx, location.id);
      // A bay takes no car before the station passes validation.
      const [bay] = await tx.insert(locationBaysTable).values({
        locationId: location.id, zoneId, bayCode: resourceCode, bayName: item.name, bayType: item.bayType!, washModelId: modelId(item.platformModelCode), status: "maintenance",
      }).returning({ id: locationBaysTable.id });
      links.bayId = bay!.id;
    }
    if (item.kind === "machine") {
      const [machine] = await tx.insert(washMachinesTable).values({
        locationId: location.id, machineCode: resourceCode, machineName: item.name, machineTypeCode: item.machineTypeCode, bayId: parent?.bayId ?? null,
      }).returning({ id: washMachinesTable.id });
      links.machineId = machine!.id;
    }
    const [saved] = await tx.insert(stationResourceItemsTable).values({
      locationId: location.id, generationId: generation!.id, itemKey: item.itemKey, parentId: parent?.id ?? null, kind: item.kind, resourceCode, ...itemValues(item), ...links,
    }).returning();
    rows.set(item.itemKey, saved!);
    if (item.kind === "device" || item.kind === "machine") {
      tasks.push({
        partnerId: location.partnerId!, locationId: location.id, taskType: "installation", code: resourceCode,
        title: `Lắp đặt ${item.name}`.slice(0, 200), required: item.required, priority: item.safetyCritical ? "high" : "normal",
        description: item.kind === "machine" ? "Ghi số serial của máy sau khi lắp." : "Kết nối thiết bị và chạy kiểm tra. Đầu việc tự hoàn thành khi thiết bị trả lời thật.",
        sortOrder: tasks.length + 1, createdBy: options.actorId, updatedBy: options.actorId,
      });
    }
  }
  if (tasks.length) await tx.insert(siteDevelopmentTasksTable).values(tasks).onConflictDoNothing();
  await tx.update(locationsTable).set({ operatingModel: options.input.operatingModel, updatedAt: new Date() }).where(eq(locationsTable.id, location.id));
  await tx.update(branchesTable).set({ totalBoxes: plan.items.filter((item) => item.kind === "bay").length }).where(eq(branchesTable.id, location.legacyBranchId!));
  return generation!;
}

const itemValues = (item: PlanItem) => ({
  name: item.name, platformModelCode: item.platformModelCode, vehicleTypeCodes: item.vehicleTypeCodes, bayType: item.bayType, laneDirection: item.laneDirection,
  capacity: item.capacity, machineTypeCode: item.machineTypeCode, deviceTypeCode: item.deviceTypeCode, role: item.role, required: item.required,
  safetyCritical: item.safetyCritical, protocolCodes: item.protocolCodes, deviceModelCodes: item.deviceModelCodes, capabilities: item.capabilities,
});

async function washZone(tx: Tx, locationId: string) {
  await tx.insert(locationZonesTable).values({ locationId, zoneCode: "RUA", zoneName: "Khu rửa xe", zoneType: "wash" }).onConflictDoNothing();
  const [zone] = await tx.select({ id: locationZonesTable.id }).from(locationZonesTable).where(and(eq(locationZonesTable.locationId, locationId), eq(locationZonesTable.zoneCode, "RUA")));
  return zone!.id;
}

/** The station's wash models follow the plan: new ones are approved with it, dropped ones are suspended. */
async function applyModels(tx: Tx, location: Location, plan: StationPlan, actorId: string) {
  const held = await tx.select().from(locationWashModelsTable).where(eq(locationWashModelsTable.locationId, location.id)).orderBy(desc(locationWashModelsTable.effectiveFrom));
  const wanted = new Set(plan.washModels.map((row) => row.id));
  const dropped = held.filter((row) => row.enabled && row.status === "active" && !wanted.has(row.washModelId));
  if (dropped.length) await tx.update(locationWashModelsTable).set({ enabled: false, status: "suspended", assignmentStatus: "suspended" }).where(inArray(locationWashModelsTable.id, dropped.map((row) => row.id)));
  const now = new Date();
  for (const model of plan.washModels) {
    const existing = held.find((row) => row.washModelId === model.id);
    const running = existing && existing.enabled && existing.status === "active" && ["approved", "active"].includes(existing.assignmentStatus);
    const values = { enabled: true, status: "active", assignmentStatus: "approved", platformModelCode: model.platformModelCode, approvedBy: actorId, approvedAt: now };
    const [assignment] = running ? [existing]
      : existing ? await tx.update(locationWashModelsTable).set({ ...values, effectiveTo: null }).where(eq(locationWashModelsTable.id, existing.id)).returning()
        : await tx.insert(locationWashModelsTable).values({ locationId: location.id, washModelId: model.id, effectiveFrom: sql`${vietnamToday}` as unknown as string, createdBy: actorId, ...values }).returning();
    const types = await tx.select().from(siteWashModelVehicleTypesTable).where(eq(siteWashModelVehicleTypesTable.assignmentId, assignment!.id));
    const gone = types.filter((row) => row.status === "active" && !model.vehicleTypeCodes.includes(row.vehicleTypeCode));
    if (gone.length) await tx.update(siteWashModelVehicleTypesTable).set({ status: "suspended" }).where(inArray(siteWashModelVehicleTypesTable.id, gone.map((row) => row.id)));
    const missing = model.vehicleTypeCodes.filter((code) => !types.some((row) => row.vehicleTypeCode === code && row.status === "active"));
    if (missing.length) {
      await tx.insert(siteWashModelVehicleTypesTable).values(missing.map((vehicleTypeCode) => ({ assignmentId: assignment!.id, vehicleTypeCode, approvedBy: actorId, approvedAt: now })))
        .onConflictDoUpdate({ target: [siteWashModelVehicleTypesTable.assignmentId, siteWashModelVehicleTypesTable.vehicleTypeCode], set: { status: "active", approvedBy: actorId, approvedAt: now } });
    }
  }
}

async function removeItems(tx: Tx, location: Location, items: StationResourceItem[], generationId: string, actorId: string) {
  if (!items.length) return;
  const ids = items.map((item) => item.id);
  const bayIds = items.flatMap((item) => item.bayId ? [item.bayId] : []);
  const laneIds = items.flatMap((item) => item.laneId ? [item.laneId] : []);
  const machineIds = items.flatMap((item) => item.machineId ? [item.machineId] : []);
  await tx.update(deviceRequirementAssignmentsTable).set({ status: "ended", endedAt: new Date(), endedBy: actorId, endReason: "Tài nguyên được bỏ theo yêu cầu thay đổi." })
    .where(and(inArray(deviceRequirementAssignmentsTable.itemId, ids), eq(deviceRequirementAssignmentsTable.status, "active")));
  if (bayIds.length) await tx.update(locationBaysTable).set({ status: "suspended", machineId: null }).where(inArray(locationBaysTable.id, bayIds));
  if (laneIds.length) await tx.update(locationLanesTable).set({ status: "suspended" }).where(inArray(locationLanesTable.id, laneIds));
  if (machineIds.length) await tx.update(washMachinesTable).set({ status: "retired", controllerDeviceId: null }).where(inArray(washMachinesTable.id, machineIds));
  await tx.update(stationResourceItemsTable).set({ status: "removed", removedInGenerationId: generationId }).where(inArray(stationResourceItemsTable.id, ids));
  await tx.update(siteDevelopmentTasksTable).set({ status: "cancelled", updatedBy: actorId, completionNote: "Tài nguyên được bỏ theo yêu cầu thay đổi." }).where(and(
    eq(siteDevelopmentTasksTable.locationId, location.id), eq(siteDevelopmentTasksTable.taskType, "installation"),
    inArray(siteDevelopmentTasksTable.code, items.map((item) => item.resourceCode)), inArray(siteDevelopmentTasksTable.status, ["not_started", "in_progress", "blocked"]),
  ));
}

// --- Changes after generation -----------------------------------------------

/** The difference between the station today and the new numbers. An item that a customer is using says so. */
export async function stationDiff(reader: Reader, location: Station, input: ResourceGenerationInput) {
  const plan = await planStation(reader, location, input);
  const items = await reader.select().from(stationResourceItemsTable)
    .where(and(eq(stationResourceItemsTable.locationId, location.id), eq(stationResourceItemsTable.status, "active")));
  const assignments = items.length ? await reader.select({ itemId: deviceRequirementAssignmentsTable.itemId, deviceId: deviceRequirementAssignmentsTable.deviceId })
    .from(deviceRequirementAssignmentsTable).where(and(inArray(deviceRequirementAssignmentsTable.itemId, items.map((row) => row.id)), eq(deviceRequirementAssignmentsTable.status, "active"))) : [];
  const sessions = await reader.select({ bayId: machineSessionsTable.bayId, deviceId: machineSessionsTable.deviceId, kioskId: machineSessionsTable.kioskDeviceId })
    .from(machineSessionsTable).where(and(eq(machineSessionsTable.locationId, location.id), inArray(machineSessionsTable.status, OPEN_SESSIONS)));
  const diff = diffPlan(items, plan.items).map((row): ResourceDiffItem => {
    if (row.change === "added") return row;
    const item = items.find((entry) => entry.itemKey === row.itemKey)!;
    const deviceId = assignments.find((entry) => entry.itemId === item.id)?.deviceId;
    const busy = sessions.some((session) => (item.bayId && session.bayId === item.bayId) || (deviceId && [session.deviceId, session.kioskId].includes(deviceId)));
    return busy ? { ...row, inUse: "Đang có lượt rửa hoặc lượt chờ thanh toán." } : row;
  });
  return { plan, diff };
}

export async function applyChangeRequest(tx: Tx, requestId: string, actorId: string, note: string) {
  const [found] = await tx.select({ locationId: stationResourceChangeRequestsTable.locationId }).from(stationResourceChangeRequestsTable).where(eq(stationResourceChangeRequestsTable.id, requestId));
  if (!found) throw new StationResourceError("Không tìm thấy yêu cầu thay đổi.", "RESOURCE_NOT_FOUND", 404);
  const location = await lockLocation(tx, found.locationId);
  const [request] = await tx.select().from(stationResourceChangeRequestsTable).where(eq(stationResourceChangeRequestsTable.id, requestId)).for("update");
  if (request!.status !== "submitted") throw new StationResourceError("Yêu cầu này đã được xử lý.", "INVALID_STATUS");
  const generation = await currentGeneration(tx, location.id);
  if (!generation || generation.version !== request!.baseVersion) throw new StationResourceError("Tài nguyên trạm đã thay đổi sau khi gửi yêu cầu. Hãy gửi lại.", "STALE_REQUEST");
  const { plan, diff } = await stationDiff(tx, location, request!.input);
  if (plan.problems.length) throw new StationResourceError(plan.problems.join(" "), "PLAN_INVALID");
  // The requester and the approver must have looked at the same list.
  const shape = (rows: ResourceDiffItem[]) => JSON.stringify(rows.map((row) => [row.change, row.itemKey, row.fields]));
  if (shape(diff) !== shape(request!.diff)) throw new StationResourceError("Cấu hình tài nguyên đã có phiên bản mới nên danh sách thay đổi khác lúc gửi. Hãy gửi lại.", "STALE_REQUEST");
  const busy = diff.filter((row) => row.inUse);
  if (busy.length) throw new StationResourceError(`Đang có xe sử dụng: ${busy.map((row) => row.name).join(", ")}. Chờ xong rồi duyệt lại.`, "RESOURCE_IN_USE");
  const applied = await applyVersion(tx, location, { version: generation.version + 1, requestKey: `change:${request!.id}`, input: request!.input, changeRequestId: request!.id, actorId });
  await tx.update(stationResourceChangeRequestsTable).set({ status: "applied", reviewedBy: actorId, reviewedAt: new Date(), reviewNote: note }).where(eq(stationResourceChangeRequestsTable.id, request!.id));
  if (location.status === "ready") await changeStatus(tx, location, "setup", "Tài nguyên thay đổi, cần nghiệm thu lại.", actorId);
  return { generation: applied, location };
}

// --- Devices ----------------------------------------------------------------

export type PairingDevice = { deviceTypeCode: string | null; deviceModelCode: string | null; protocolCode: string; capabilities: string[] };

/** Why this device cannot fill this place. */
export async function pairingProblems(reader: Reader, item: StationResourceItem, device: PairingDevice): Promise<string[]> {
  const [[model], [protocol]] = await Promise.all([
    device.deviceModelCode ? reader.select().from(deviceModelsTable).where(eq(deviceModelsTable.code, device.deviceModelCode)) : Promise.resolve([]),
    reader.select().from(communicationProtocolsTable).where(eq(communicationProtocolsTable.code, device.protocolCode)),
  ]);
  const problems: string[] = [];
  if (!model) problems.push("Chọn mẫu thiết bị trong danh mục để kiểm tra tương thích.");
  else if (model.deviceTypeCode !== item.deviceTypeCode) problems.push(`Mẫu ${model.name} không đúng loại thiết bị cần lắp.`);
  else if (item.deviceModelCodes.length && !item.deviceModelCodes.includes(model.code)) problems.push(`Mẫu ${model.name} không nằm trong danh sách được duyệt cho vị trí này.`);
  if (!protocol || protocol.status !== "active") problems.push("Giao thức kết nối không tồn tại hoặc đã ngừng dùng.");
  else {
    if (item.protocolCodes.length && !item.protocolCodes.includes(protocol.code)) problems.push(`Vị trí này không dùng giao thức ${protocol.name}.`);
    if (model?.protocolCodes.length && !model.protocolCodes.includes(protocol.code)) problems.push(`Mẫu ${model.name} không hỗ trợ giao thức ${protocol.name}.`);
  }
  const missing = item.capabilities.filter((capability) => !device.capabilities.includes(capability));
  if (missing.length) problems.push(`Thiết bị thiếu chức năng: ${missing.join(", ")}.`);
  return problems;
}

/** Vehicle groups that the queue knows (motorcycle, car, commercial) for the platform's vehicle types. */
async function operationalClasses(reader: Reader, codes: string[]) {
  if (!codes.length) return [];
  const rows = await reader.select({ group: vehicleTypesTable.operationalClass }).from(vehicleTypesTable).where(inArray(vehicleTypesTable.typeCode, codes));
  return [...new Set(rows.map((row) => row.group))];
}

const object = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** The place a device gets in the station: its bay, its lane and the shared queue. Settings that already exist are kept. */
async function linkDevice(tx: Tx, item: StationResourceItem, device: typeof devicesTable.$inferSelect) {
  const configuration = object(device.configuration);
  const parents = new Map((await tx.select().from(stationResourceItemsTable)
    .where(and(eq(stationResourceItemsTable.locationId, item.locationId), eq(stationResourceItemsTable.status, "active")))).map((row) => [row.id, row]));
  const parent = item.parentId ? parents.get(item.parentId) : undefined;
  const groups = await operationalClasses(tx, item.vehicleTypeCodes);
  const next: Record<string, unknown> = { ...configuration };
  if (item.role === "controller") {
    const bay = parent?.kind === "machine" ? parents.get(parent.parentId ?? "") : parent;
    if (bay?.bayId) await tx.update(locationBaysTable).set({ machineId: device.id }).where(eq(locationBaysTable.id, bay.bayId));
    if (parent?.machineId) await tx.update(washMachinesTable).set({ controllerDeviceId: device.id }).where(eq(washMachinesTable.id, parent.machineId));
    next.bay = { sharedQueue: true, vehicleTypes: groups, ...object(configuration.bay) };
  }
  if (item.role === "anpr" && parent?.kind === "lane") next.anpr = { laneCode: parent.resourceCode, ...object(configuration.anpr) };
  if (item.role === "kiosk") {
    const entry = [...parents.values()].find((row) => row.kind === "lane" && row.laneDirection !== "exit");
    next.kiosk = { mode: "shared", vehicleTypes: groups, ...(entry ? { laneCode: entry.resourceCode } : {}), ...object(configuration.kiosk) };
  }
  await tx.update(devicesTable).set({ configuration: next, ...(device.installedAt ? {} : { installedAt: new Date() }) }).where(eq(devicesTable.id, device.id));
}

async function setTask(tx: Tx, item: Pick<StationResourceItem, "locationId" | "resourceCode">, status: "not_started" | "in_progress" | "completed", note: string, actorId: string | null) {
  await tx.update(siteDevelopmentTasksTable).set({
    status, completedAt: status === "completed" ? new Date() : null, completionNote: note, updatedAt: new Date(), ...(actorId ? { updatedBy: actorId } : {}),
  }).where(and(eq(siteDevelopmentTasksTable.locationId, item.locationId), eq(siteDevelopmentTasksTable.taskType, "installation"), eq(siteDevelopmentTasksTable.code, item.resourceCode)));
}

export const completeMachineTask = (tx: Tx, item: Pick<StationResourceItem, "locationId" | "resourceCode">, actorId: string) =>
  setTask(tx, item, "completed", "Đã ghi số serial của máy.", actorId);

export async function endAssignment(tx: Tx, item: StationResourceItem, actorId: string, reason: string) {
  const [assignment] = await tx.select().from(deviceRequirementAssignmentsTable)
    .where(and(eq(deviceRequirementAssignmentsTable.itemId, item.id), eq(deviceRequirementAssignmentsTable.status, "active"))).for("update");
  if (!assignment) return null;
  const [busy] = await tx.select({ id: machineSessionsTable.id }).from(machineSessionsTable)
    .where(and(eq(machineSessionsTable.deviceId, assignment.deviceId), inArray(machineSessionsTable.status, OPEN_SESSIONS))).limit(1);
  if (busy) throw new StationResourceError("Thiết bị đang phục vụ một lượt rửa. Chờ xong rồi gỡ.", "RESOURCE_IN_USE");
  await tx.update(deviceRequirementAssignmentsTable).set({ status: "ended", endedAt: new Date(), endedBy: actorId, endReason: reason }).where(eq(deviceRequirementAssignmentsTable.id, assignment.id));
  await tx.update(locationBaysTable).set({ machineId: null }).where(and(eq(locationBaysTable.locationId, item.locationId), eq(locationBaysTable.machineId, assignment.deviceId)));
  await tx.update(washMachinesTable).set({ controllerDeviceId: null }).where(eq(washMachinesTable.controllerDeviceId, assignment.deviceId));
  await setTask(tx, item, "not_started", "", actorId);
  return assignment.deviceId;
}

export async function pairDevice(tx: Tx, item: StationResourceItem, device: typeof devicesTable.$inferSelect, actorId: string) {
  const [elsewhere] = await tx.select({ itemId: deviceRequirementAssignmentsTable.itemId, name: stationResourceItemsTable.name }).from(deviceRequirementAssignmentsTable)
    .innerJoin(stationResourceItemsTable, eq(stationResourceItemsTable.id, deviceRequirementAssignmentsTable.itemId))
    .where(and(eq(deviceRequirementAssignmentsTable.deviceId, device.id), eq(deviceRequirementAssignmentsTable.status, "active")));
  if (elsewhere && elsewhere.itemId !== item.id) throw new StationResourceError(`Thiết bị đang dùng cho vị trí khác: ${elsewhere.name}.`, "DEVICE_ALREADY_PAIRED");
  if (!elsewhere) {
    await endAssignment(tx, item, actorId, "Thay thiết bị khác.");
    await tx.insert(deviceRequirementAssignmentsTable).values({ itemId: item.id, deviceId: device.id, pairedBy: actorId });
    await setTask(tx, item, "in_progress", "", actorId);
  }
  await linkDevice(tx, item, device);
  const location = await lockLocation(tx, item.locationId);
  if (!elsewhere && location.status === "ready") await changeStatus(tx, location, "setup", "Thiết bị thay đổi, cần nghiệm thu lại.", actorId);
}

type Evidence = {
  deviceId: number; source: "server" | "gateway" | "simulator"; passed: boolean; safetyOk?: boolean | null; latencyMs?: number | null;
  message?: string; details?: Record<string, unknown>; requestedBy?: string | null; reportedByDeviceId?: number | null;
};

/** Stores a test result. Only a real pass completes the installation task; a simulated one is kept and labelled. */
export async function recordConnectionTest(tx: Tx, item: StationResourceItem | null, evidence: Evidence) {
  const simulated = evidence.source === "simulator";
  const [saved] = await tx.insert(deviceConnectionTestsTable).values({
    deviceId: evidence.deviceId, source: evidence.source, passed: evidence.passed, simulated, safetyOk: evidence.safetyOk ?? null, latencyMs: evidence.latencyMs ?? null,
    message: evidence.message ?? "", details: evidence.details ?? {}, requestedBy: evidence.requestedBy ?? null, reportedByDeviceId: evidence.reportedByDeviceId ?? null,
  }).returning();
  const complete = evidence.passed && !simulated && (!item?.safetyCritical || evidence.safetyOk === true);
  if (item && complete) await setTask(tx, item, "completed", "Thiết bị đã trả lời kiểm tra kết nối.", evidence.requestedBy ?? null);
  return saved!;
}

/**
 * Checks a device with what the server can see: a device that signs in by itself must have spoken recently. Devices behind
 * the gateway are tested by the gateway, because the server cannot reach an address inside the station.
 */
export async function serverEvidence(reader: Reader, device: typeof devicesTable.$inferSelect): Promise<Omit<Evidence, "deviceId"> | null> {
  const [credential] = (await reader.execute(sql`select max(last_used_at) as used from device_credentials where device_id = ${device.id} and revoked_at is null`)).rows as Array<{ used: string | Date | null }>;
  const last = Math.max(credential?.used ? new Date(credential.used).getTime() : 0, credential?.used ? device.lastOnline?.getTime() ?? 0 : 0);
  if (!last) return null;
  const silent = (await silentDevices(reader, [device])).has(device.id);
  const at = new Date(last).toISOString();
  if (silent) return { source: "server", passed: false, message: "Thiết bị đã ngừng gửi tín hiệu.", details: { lastSeenAt: at } };
  if (["error", "maintenance"].includes(device.status)) return { source: "server", passed: false, message: device.status === "error" ? "Thiết bị đang báo lỗi." : "Thiết bị đang ở chế độ bảo trì.", details: { lastSeenAt: at } };
  return { source: "server", passed: true, message: "Thiết bị đang gửi tín hiệu về hệ thống.", details: { lastSeenAt: at } };
}

/** The gateway a device answers for, when this device is paired as the station's gateway. */
export async function gatewayStation(reader: Reader, deviceId: number) {
  const [row] = await reader.select({ locationId: stationResourceItemsTable.locationId }).from(deviceRequirementAssignmentsTable)
    .innerJoin(stationResourceItemsTable, eq(stationResourceItemsTable.id, deviceRequirementAssignmentsTable.itemId))
    .where(and(eq(deviceRequirementAssignmentsTable.deviceId, deviceId), eq(deviceRequirementAssignmentsTable.status, "active"), eq(stationResourceItemsTable.role, "gateway"), eq(stationResourceItemsTable.status, "active")));
  return row?.locationId ?? null;
}

// --- View and validation ----------------------------------------------------

export async function stationResources(reader: Reader, locationId: string) {
  const [items, machines, generation] = await Promise.all([
    reader.select().from(stationResourceItemsTable).where(eq(stationResourceItemsTable.locationId, locationId)).orderBy(asc(stationResourceItemsTable.createdAt), asc(stationResourceItemsTable.resourceCode)),
    reader.select().from(washMachinesTable).where(eq(washMachinesTable.locationId, locationId)),
    currentGeneration(reader, locationId),
  ]);
  const assignments = items.length ? await reader.select({ assignment: deviceRequirementAssignmentsTable, device: devicesTable, connection: deviceConnectionProfilesTable })
    .from(deviceRequirementAssignmentsTable)
    .innerJoin(devicesTable, eq(devicesTable.id, deviceRequirementAssignmentsTable.deviceId))
    .leftJoin(deviceConnectionProfilesTable, eq(deviceConnectionProfilesTable.deviceId, devicesTable.id))
    .where(and(inArray(deviceRequirementAssignmentsTable.itemId, items.map((row) => row.id)), eq(deviceRequirementAssignmentsTable.status, "active"))) : [];
  const deviceIds = assignments.map((row) => row.device.id);
  // The newest result of each device, and the newest real one. A test belongs to the pairing it was made in.
  const tests = deviceIds.length ? await reader.selectDistinctOn([deviceConnectionTestsTable.deviceId, deviceConnectionTestsTable.simulated]).from(deviceConnectionTestsTable)
    .where(inArray(deviceConnectionTestsTable.deviceId, deviceIds))
    .orderBy(deviceConnectionTestsTable.deviceId, deviceConnectionTestsTable.simulated, desc(deviceConnectionTestsTable.createdAt)) : [];
  const silent = await silentDevices(reader, assignments.map((row) => row.device));
  return {
    generation, machines,
    items: items.map((item) => {
      const paired = assignments.find((row) => row.assignment.itemId === item.id) ?? null;
      const own = paired ? tests.filter((row) => row.deviceId === paired.device.id && row.createdAt >= paired.assignment.pairedAt) : [];
      const realTest = own.find((row) => !row.simulated) ?? null, simulatedTest = own.find((row) => row.simulated) ?? null;
      return {
        item, paired, machine: machines.find((row) => row.id === item.machineId) ?? null, realTest, simulatedTest,
        silent: paired ? silent.has(paired.device.id) : false,
      };
    }),
  };
}

export async function stationChecks(reader: Reader, locationId: string): Promise<{ generationId: string; checks: ResourceCheck[] }> {
  const view = await stationResources(reader, locationId);
  if (!view.generation) throw new StationResourceError("Trạm chưa có tài nguyên để nghiệm thu.", "NO_RESOURCES");
  const active = view.items.filter((row) => row.item.status === "active");
  const devices = active.filter((row) => row.item.kind === "device");
  const required = devices.filter((row) => row.item.required);
  const names = (rows: typeof active) => rows.slice(0, 6).map((row) => row.item.resourceCode).join(", ") + (rows.length > 6 ? ` và ${rows.length - 6} vị trí khác` : "");
  const check = (code: string, title: string, failed: typeof active, good: string, bad: (list: string) => string, mandatory = true): ResourceCheck =>
    ({ code, title, mandatory, passed: !failed.length, detail: failed.length ? bad(names(failed)) : good });
  const incompatible: typeof active = [];
  for (const row of devices) {
    if (!row.paired) continue;
    const problems = await pairingProblems(reader, row.item, {
      deviceTypeCode: row.paired.device.deviceTypeCode, deviceModelCode: row.paired.device.deviceModelCode,
      protocolCode: row.paired.connection?.protocolCode ?? "", capabilities: row.paired.connection?.capabilities ?? [],
    });
    if (problems.length) incompatible.push(row);
  }
  const connected = (row: typeof active[number]) => row.realTest?.passed === true && !row.silent && !row.paired?.device.simulated && row.paired?.device.status !== "error";
  const untested = required.filter((row) => !connected(row));
  const onlySimulated = untested.filter((row) => row.simulatedTest?.passed);
  return {
    generationId: view.generation.id,
    checks: [
      check("bays", "Khoang và làn", active.some((row) => row.item.kind === "bay") ? [] : active.slice(0, 1), "Có đủ khoang rửa theo cấu hình.", () => "Trạm chưa có khoang rửa."),
      check("machines", "Máy rửa", active.filter((row) => row.item.kind === "machine" && !row.machine?.serialNumber), active.some((row) => row.item.kind === "machine") ? "Mọi máy rửa đã có số serial." : "Trạm không có máy rửa cần ghi serial.", (list) => `Chưa ghi số serial: ${list}.`),
      check("pairing", "Lắp đủ thiết bị", required.filter((row) => !row.paired), "Mọi vị trí bắt buộc đã có thiết bị.", (list) => `Chưa có thiết bị: ${list}.`),
      check("compatibility", "Đúng loại thiết bị", incompatible, "Loại, mẫu, giao thức và chức năng đều phù hợp.", (list) => `Thiết bị không phù hợp: ${list}.`),
      check("connection", "Kết nối thật", untested, "Mọi thiết bị bắt buộc đã trả lời kiểm tra.", (list) =>
        `Chưa có kết quả kiểm tra thật: ${list}.${onlySimulated.length ? ` ${onlySimulated.length} vị trí mới chỉ có kết quả mô phỏng, không được tính.` : ""}`),
      check("safety", "An toàn", devices.filter((row) => row.item.safetyCritical && !(connected(row) && row.realTest?.safetyOk === true)), devices.some((row) => row.item.safetyCritical) ? "Thiết bị an toàn đã báo trạng thái an toàn." : "Cấu hình không yêu cầu thiết bị an toàn.", (list) => `Chưa xác nhận an toàn: ${list}.`),
      check("optional", "Thiết bị tùy chọn", devices.filter((row) => !row.item.required && !connected(row)), "Thiết bị tùy chọn đã kết nối.", (list) => `Chưa kết nối, không chặn nghiệm thu: ${list}.`, false),
    ],
  };
}

/** Runs the mandatory checks and moves the station. A station never becomes ready while one of them fails. */
export async function validateStation(tx: Tx, locationId: string, actorId: string) {
  const location = await lockLocation(tx, locationId);
  const { generationId, checks } = await stationChecks(tx, locationId);
  const passed = checks.every((row) => row.passed || !row.mandatory);
  const [record] = await tx.insert(resourceValidationRecordsTable).values({ locationId, generationId, passed, checks, createdBy: actorId }).returning();
  if (passed) {
    // At a running station only the newly generated bays open; a bay staff put in maintenance stays closed.
    const opening = await tx.select({ bayId: stationResourceItemsTable.bayId, machineId: stationResourceItemsTable.machineId }).from(stationResourceItemsTable).where(and(
      eq(stationResourceItemsTable.locationId, locationId), eq(stationResourceItemsTable.status, "active"),
      location.status === "setup" ? undefined : eq(stationResourceItemsTable.generationId, generationId),
    ));
    const bayIds = opening.flatMap((row) => row.bayId ? [row.bayId] : []), machineIds = opening.flatMap((row) => row.machineId ? [row.machineId] : []);
    if (bayIds.length && ["setup", "active"].includes(location.status)) await tx.update(locationBaysTable).set({ status: "active" }).where(and(inArray(locationBaysTable.id, bayIds), eq(locationBaysTable.status, "maintenance")));
    if (machineIds.length) await tx.update(washMachinesTable).set({ status: "ready", installedAt: new Date() }).where(and(inArray(washMachinesTable.id, machineIds), eq(washMachinesTable.status, "pending_installation")));
    if (location.status === "setup") await changeStatus(tx, location, "ready", "Nghiệm thu lắp đặt đạt.", actorId);
  } else if (location.status === "ready") await changeStatus(tx, location, "setup", "Nghiệm thu lại không đạt.", actorId);
  return { record: record!, status: passed && location.status === "setup" ? "ready" : !passed && location.status === "ready" ? "setup" : location.status };
}

/** For the launch review: null when the station was not generated, so older stations keep their rules. */
export async function resourceReadiness(reader: Reader, location: { id: string; status: string }) {
  const generation = await currentGeneration(reader, location.id);
  if (!generation) return null;
  const passed = await reader.select({ generationId: resourceValidationRecordsTable.generationId }).from(resourceValidationRecordsTable)
    .where(and(eq(resourceValidationRecordsTable.locationId, location.id), eq(resourceValidationRecordsTable.passed, true)));
  // A running station keeps selling while a newly approved change is being installed.
  return passed.some((row) => row.generationId === generation.id) || (location.status === "active" && passed.length > 0);
}
