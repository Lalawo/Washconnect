import { Router, type IRouter, type NextFunction, type Response } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  appUsersTable, communicationProtocolsTable, db, deviceConnectionProfilesTable, deviceEventsTable, deviceModelsTable, deviceRequirementAssignmentsTable, devicesTable, deviceTypesTable,
  equipmentManufacturersTable, locationsTable, machineModelsTable, platformWashModelsTable, resourceProfilesTable, resourceValidationRecordsTable, stationResourceChangeRequestsTable, stationResourceGenerationsTable,
  stationResourceItemsTable, vehicleTypesTable, washMachinesTable, washModelsTable, washModelVehicleTypesTable, type ResourceGenerationInput,
} from "@workspace/db";
import {
  CreateStationSetupBody, DecideResourceChangeBody, DecideResourceChangeParams, GenerateStationResourcesBody, GetInstallationCatalogResponse, GetStationSetupOptionsQueryParams, GetStationSetupOptionsResponse, GetStationResourcesParams,
  GetStationResourcesResponse, ListInstallationStationsResponse, ListResourceChangeRequestsQueryParams, ListResourceChangeRequestsResponse,
  ListResourceChangeRequestsResponseItem, PairStationDeviceBody, PairStationDeviceParams, PairStationDeviceResponse, PreviewStationResourceChangeBody,
  PreviewStationResourceChangeResponse, PreviewStationSetupBody, PreviewStationSetupResponse, RequestStationResourceChangeBody, TestStationDeviceBody,
  UnpairStationDeviceBody, UpdateStationMachineBody, ValidateStationResourcesResponse,
} from "@workspace/api-zod";
import { hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";
import { canStoreDeviceSecrets, encryptDeviceSecret } from "../lib/deviceSecrets";
import { unauthorizedModels } from "../lib/partnerRights";
import { assignResourceCodes } from "../lib/resourcePlan";
import {
  applyChangeRequest, completeMachineTask, currentGeneration, endAssignment, generateStation, gatewayStation, pairDevice, pairingProblems, planStation, recordConnectionTest, serverEvidence,
  StationResourceError, stationDiff, stationResources, validateStation, type Tx,
} from "../lib/stationResources";
import { auditNewLocation, canManageLocation, insertLocation, newLocationProblem, recordTenancyAudit, scopedPartnerIds, visibleLocations } from "./tenancy";

const router: IRouter = Router();
const platform = requirePermission("tenancy.write", { platformOnly: true });
const readDevices = requirePermission("devices.read");
const manageDevices = requirePermission("devices.manage");
const contextOf = (res: Response) => res.locals.accessContext as AccessContext;
/** Simulated answers exist for demonstrations and training only, never on a production server. */
export const simulatorEnabled = () => process.env.NODE_ENV === "development" || process.env.DEVICE_SIMULATOR === "true";
const notFound = () => new StationResourceError("Không tìm thấy trạm trong phạm vi được cấp.", "RESOURCE_NOT_FOUND", 404);
const invalid = (message = "Dữ liệu gửi lên chưa hợp lệ.") => new StationResourceError(message, "INVALID_BODY", 400);

function violates(error: unknown, constraint?: string, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const value = error as { code?: unknown; constraint?: unknown; cause?: unknown };
  return (value.code === "23505" && (!constraint || value.constraint === constraint)) || violates(value.cause, constraint, depth + 1);
}
function fail(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof StationResourceError) { res.status(error.status).json({ error: error.message, code: error.code }); return; }
  next(error);
}

/** The station, when the caller may use its devices. Technicians only reach the stations they are assigned to. */
async function deviceStation(context: AccessContext, locationId: string, permission: "devices.read" | "devices.manage") {
  const [location] = await db.select().from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
  if (!location || location.legacyBranchId === null || !hasBranchPermission(context, location.legacyBranchId, permission)) throw notFound();
  return location;
}
async function installItem(context: AccessContext, itemId: unknown, kind: "device" | "machine") {
  const params = PairStationDeviceParams.safeParse({ itemId });
  const [item] = params.success ? await db.select().from(stationResourceItemsTable).where(eq(stationResourceItemsTable.id, params.data.itemId)) : [];
  if (!item) throw notFound();
  const location = await deviceStation(context, item.locationId, "devices.manage");
  if (item.kind !== kind || item.status !== "active") throw new StationResourceError("Vị trí này không còn dùng hoặc không lắp được thiết bị.", "INVALID_ITEM");
  if (location.status === "closed") throw new StationResourceError("Trạm đã đóng.", "INVALID_STATUS");
  return { item, location };
}

type View = Awaited<ReturnType<typeof stationResources>>["items"][number];
const testView = (test: View["realTest"]) => test && ({
  passed: test.passed, simulated: test.simulated, safetyOk: test.safetyOk, source: test.source, latencyMs: test.latencyMs, message: test.message, createdAt: test.createdAt,
});
const itemView = ({ item, paired, machine, realTest, simulatedTest, silent }: View) => ({
  ...item,
  device: paired ? {
    id: paired.device.id, serialNumber: paired.device.serialNumber, deviceModelCode: paired.device.deviceModelCode, manufacturer: paired.device.manufacturer, model: paired.device.model,
    status: silent && paired.device.status === "online" ? "offline" : paired.device.status, lastOnline: paired.device.lastOnline, pairedAt: paired.assignment.pairedAt,
    protocolCode: paired.connection?.protocolCode ?? null, host: paired.connection?.host ?? "", port: paired.connection?.port ?? null, path: paired.connection?.path ?? "",
    username: paired.connection?.username ?? "", hasSecret: Boolean(paired.connection?.secretCiphertext), capabilities: paired.connection?.capabilities ?? [],
  } : null,
  machine, realTest: testView(realTest), simulatedTest: testView(simulatedTest),
});
async function oneItem(locationId: string, itemId: string) {
  return PairStationDeviceResponse.parse(itemView((await stationResources(db, locationId)).items.find((row) => row.item.id === itemId)!));
}

const requester = alias(appUsersTable, "requester"), reviewer = alias(appUsersTable, "reviewer");
async function changeRequests(where: ReturnType<typeof and>) {
  const rows = await db.select({ request: stationResourceChangeRequestsTable, locationName: locationsTable.locationName, requestedByName: requester.displayName, reviewedByName: reviewer.displayName })
    .from(stationResourceChangeRequestsTable)
    .innerJoin(locationsTable, eq(locationsTable.id, stationResourceChangeRequestsTable.locationId))
    .leftJoin(requester, eq(requester.id, stationResourceChangeRequestsTable.requestedBy))
    .leftJoin(reviewer, eq(reviewer.id, stationResourceChangeRequestsTable.reviewedBy))
    .where(where).orderBy(desc(stationResourceChangeRequestsTable.createdAt)).limit(200);
  return rows.map(({ request, ...names }) => ({ ...request, ...names, setup: request.input }));
}

// --- Creating a station -----------------------------------------------------

router.get("/v1/tenancy/station-setup/options", requirePermission("tenancy.read"), async (req, res, next): Promise<void> => {
  try {
    const query = GetStationSetupOptionsQueryParams.safeParse(req.query);
    if (!query.success) throw invalid();
    const visible = await scopedPartnerIds(contextOf(res));
    if (query.data.partnerId && visible && !visible.includes(query.data.partnerId)) throw notFound();
    const [vehicleTypes, models, supported, profiles] = await Promise.all([
      db.select({ code: vehicleTypesTable.typeCode, name: vehicleTypesTable.typeName }).from(vehicleTypesTable).where(eq(vehicleTypesTable.status, "active")).orderBy(vehicleTypesTable.sortOrder),
      db.select({ code: platformWashModelsTable.modelCode, name: platformWashModelsTable.modelName, description: platformWashModelsTable.description, operationMode: platformWashModelsTable.operationMode,
        status: platformWashModelsTable.status, approval: platformWashModelsTable.approvalStatus, washModelId: washModelsTable.id })
        .from(platformWashModelsTable).leftJoin(washModelsTable, and(eq(washModelsTable.platformModelCode, platformWashModelsTable.modelCode), eq(washModelsTable.status, "active")))
        .where(eq(platformWashModelsTable.isSelectable, true)).orderBy(platformWashModelsTable.modelCode),
      db.select({ model: washModelVehicleTypesTable.platformModelCode, vehicle: washModelVehicleTypesTable.vehicleTypeCode }).from(washModelVehicleTypesTable).where(eq(washModelVehicleTypesTable.status, "active")),
      db.select({ model: resourceProfilesTable.platformModelCode }).from(resourceProfilesTable).where(and(eq(resourceProfilesTable.status, "approved"), eq(resourceProfilesTable.scope, "wash_model"))),
    ]);
    const refused = new Set(query.data.partnerId ? (await unauthorizedModels(db, { id: "00000000-0000-0000-0000-000000000000", partnerId: query.data.partnerId }, models.flatMap((row) => row.washModelId ? [row.washModelId] : []))).map((row) => row.code) : []);
    res.json(GetStationSetupOptionsResponse.parse({
      vehicleTypes,
      models: models.filter((row, index) => models.findIndex((other) => other.code === row.code) === index).map((row) => ({
        ...row, vehicleTypeCodes: supported.filter((item) => item.model === row.code).map((item) => item.vehicle),
        unavailableReason: row.status !== "active" || row.approval !== "approved" || !row.washModelId ? "Mô hình chưa được duyệt"
          : !profiles.some((item) => item.model === row.code) ? "Chưa có cấu hình tài nguyên được duyệt" : refused.has(row.code) ? "Đối tác chưa được cấp quyền" : null,
      })),
    }));
  } catch (error) { fail(error, res, next); }
});

router.post("/v1/tenancy/station-setup/preview", platform, async (req, res, next): Promise<void> => {
  try {
    const body = PreviewStationSetupBody.safeParse(req.body);
    if (!body.success) throw invalid();
    const [location] = body.data.locationId ? await db.select().from(locationsTable).where(eq(locationsTable.id, body.data.locationId)) : [];
    if (body.data.locationId && !location) throw notFound();
    const station = location ?? { id: "00000000-0000-0000-0000-000000000000", partnerId: body.data.partnerId ?? null };
    const plan = await planStation(db, station, body.data.setup);
    const codes = assignResourceCodes(location?.locationCode ?? (body.data.locationCode?.trim() || "TRAM"), plan.items, []);
    res.json(PreviewStationSetupResponse.parse({
      ...plan, problems: station.partnerId ? plan.problems : [...plan.problems, "Chọn đối tác vận hành trạm."],
      items: plan.items.map((item) => ({ ...item, resourceCode: codes.get(item.itemKey)! })),
    }));
  } catch (error) { fail(error, res, next); }
});

const generatedBy = async (requestKey: string) => (await db.select().from(stationResourceGenerationsTable).where(eq(stationResourceGenerationsTable.requestKey, requestKey)))[0];

router.post("/v1/tenancy/station-setup", platform, async (req, res, next): Promise<void> => {
  const context = contextOf(res);
  try {
    const body = CreateStationSetupBody.safeParse(req.body);
    if (!body.success) throw invalid("Hồ sơ trạm còn thiếu hoặc chưa hợp lệ. Kiểm tra lại các bước trước.");
    const repeated = await generatedBy(body.data.requestKey);
    if (repeated) { res.status(200).json({ locationId: repeated.locationId, version: repeated.version, created: false }); return; }
    if (!body.data.location.partnerId) throw new StationResourceError("Chọn đối tác vận hành trạm.", "PARTNER_REQUIRED", 400);
    const problem = await newLocationProblem(context, body.data.location);
    if (problem) { res.status(problem.status).json(problem.body); return; }
    const location = await db.transaction(async (tx) => {
      const created = await insertLocation(tx, context, body.data.location);
      await generateStation(tx, { locationId: created.id, requestKey: body.data.requestKey, input: body.data.setup, actorId: context.user.id });
      return created;
    });
    await auditNewLocation(context, location);
    await recordTenancyAudit(context, "generate", "station_resources", location.id, { locationId: location.id, version: 1, ...summary(body.data.setup) });
    res.status(201).json({ locationId: location.id, version: 1, created: true });
  } catch (error) {
    // Two clicks at once: the second one finds what the first one created.
    const repeated = typeof req.body?.requestKey === "string" && violates(error) ? await generatedBy(req.body.requestKey) : null;
    if (repeated) { res.status(200).json({ locationId: repeated.locationId, version: repeated.version, created: false }); return; }
    if (violates(error)) { res.status(409).json({ error: "Mã trạm đã được dùng.", code: "LOCATION_CODE_TAKEN" }); return; }
    fail(error, res, next);
  }
});

const summary = (input: ResourceGenerationInput) => ({ operatingModel: input.operatingModel, units: input.units, vehicleTypeCodes: input.vehicleTypeCodes });

router.post("/v1/tenancy/locations/:locationId/resources/generate", platform, async (req, res, next): Promise<void> => {
  try {
    const params = GetStationResourcesParams.safeParse(req.params), body = GenerateStationResourcesBody.safeParse(req.body);
    if (!params.success || !body.success) throw invalid();
    const context = contextOf(res);
    const { generation, created } = await db.transaction((tx) => generateStation(tx, {
      locationId: params.data.locationId, requestKey: body.data.requestKey, input: body.data.setup, actorId: context.user.id }));
    if (created) await recordTenancyAudit(context, "generate", "station_resources", params.data.locationId, { locationId: params.data.locationId, version: generation.version, ...summary(body.data.setup) });
    res.status(created ? 201 : 200).json({ locationId: generation.locationId, version: generation.version, created });
  } catch (error) { fail(error, res, next); }
});

// --- Station view and validation --------------------------------------------

router.get("/v1/tenancy/locations/:locationId/resources", readDevices, async (req, res, next): Promise<void> => {
  try {
    const params = GetStationResourcesParams.safeParse(req.params);
    if (!params.success) throw invalid();
    const context = contextOf(res);
    const location = await deviceStation(context, params.data.locationId, "devices.read");
    const [view, [validation], [openChange]] = await Promise.all([
      stationResources(db, location.id),
      db.select().from(resourceValidationRecordsTable).where(eq(resourceValidationRecordsTable.locationId, location.id)).orderBy(desc(resourceValidationRecordsTable.createdAt)).limit(1),
      changeRequests(and(eq(stationResourceChangeRequestsTable.locationId, location.id), eq(stationResourceChangeRequestsTable.status, "submitted"))),
    ]);
    res.json(GetStationResourcesResponse.parse({
      locationId: location.id, locationCode: location.locationCode, locationName: location.locationName, status: location.status,
      version: view.generation?.version ?? null, setup: view.generation?.input ?? null, profiles: view.generation?.profileVersions ?? [],
      items: view.items.map(itemView), validation: validation ? { ...validation, status: location.status } : null, openChange: openChange ?? null,
      canInstall: hasBranchPermission(context, location.legacyBranchId!, "devices.manage") && location.status !== "closed",
      canRequestChange: context.permissions.includes("tenancy.write") && await canManageLocation(context, location),
      secretsEnabled: canStoreDeviceSecrets(), simulatorEnabled: simulatorEnabled(),
    }));
  } catch (error) { fail(error, res, next); }
});

router.post("/v1/tenancy/locations/:locationId/resources/validate", manageDevices, async (req, res, next): Promise<void> => {
  try {
    const params = GetStationResourcesParams.safeParse(req.params);
    if (!params.success) throw invalid();
    const context = contextOf(res);
    const location = await deviceStation(context, params.data.locationId, "devices.manage");
    const { record, status } = await db.transaction((tx) => validateStation(tx, location.id, context.user.id));
    await recordTenancyAudit(context, "validate", "station_resources", location.id,
      { locationId: location.id, passed: record.passed, status, failed: record.checks.filter((row) => !row.passed).map((row) => row.code) }, { status: location.status });
    res.json(ValidateStationResourcesResponse.parse({ ...record, status }));
  } catch (error) { fail(error, res, next); }
});

// --- Changes after generation -----------------------------------------------

async function changeableStation(context: AccessContext, rawParams: unknown) {
  const params = GetStationResourcesParams.safeParse(rawParams);
  const [location] = params.success ? await db.select().from(locationsTable).where(eq(locationsTable.id, params.data.locationId)) : [];
  if (!location || !await canManageLocation(context, location)) throw notFound();
  const generation = await currentGeneration(db, location.id);
  if (!generation) throw new StationResourceError("Trạm chưa có tài nguyên sinh tự động.", "NO_RESOURCES");
  return { location, generation };
}

router.post("/v1/tenancy/locations/:locationId/resource-changes/preview", requirePermission("tenancy.write"), async (req, res, next): Promise<void> => {
  try {
    const body = PreviewStationResourceChangeBody.safeParse(req.body);
    if (!body.success) throw invalid();
    const { location } = await changeableStation(contextOf(res), req.params);
    const { plan, diff } = await stationDiff(db, location, body.data);
    res.json(PreviewStationResourceChangeResponse.parse({ problems: plan.problems, diff, adjustable: plan.adjustable }));
  } catch (error) { fail(error, res, next); }
});

router.post("/v1/tenancy/locations/:locationId/resource-changes", requirePermission("tenancy.write"), async (req, res, next): Promise<void> => {
  try {
    const body = RequestStationResourceChangeBody.safeParse(req.body);
    if (!body.success) throw invalid("Nhập lý do thay đổi, ít nhất 3 ký tự.");
    const context = contextOf(res);
    const { location, generation } = await changeableStation(context, req.params);
    if (location.status === "closed") throw new StationResourceError("Trạm đã đóng.", "INVALID_STATUS");
    const { plan, diff } = await stationDiff(db, location, body.data.setup);
    if (plan.problems.length) throw new StationResourceError(plan.problems.join(" "), "PLAN_INVALID");
    if (!diff.length) throw new StationResourceError("Số lượng mới giống tài nguyên hiện tại.", "NO_CHANGE");
    const [request] = await db.insert(stationResourceChangeRequestsTable).values({
      locationId: location.id, baseVersion: generation.version, input: body.data.setup, diff, reason: body.data.reason.trim(), requestedBy: context.user.id,
    }).onConflictDoNothing().returning();
    if (!request) throw new StationResourceError("Trạm đang có một yêu cầu thay đổi chờ duyệt.", "CHANGE_PENDING");
    await recordTenancyAudit(context, "submit", "station_resource_change", location.id, { locationId: location.id, requestId: request.id, changes: diff.length, reason: request.reason });
    res.status(201).json(ListResourceChangeRequestsResponseItem.parse((await changeRequests(eq(stationResourceChangeRequestsTable.id, request.id)))[0]));
  } catch (error) { fail(error, res, next); }
});

router.get("/v1/tenancy/resource-changes", requirePermission("tenancy.read"), async (req, res, next): Promise<void> => {
  try {
    const query = ListResourceChangeRequestsQueryParams.safeParse(req.query);
    if (!query.success) throw invalid();
    const visible = (await visibleLocations(contextOf(res), query.data.locationId)).map((row) => row.id);
    res.json(ListResourceChangeRequestsResponse.parse(visible.length ? await changeRequests(and(
      inArray(stationResourceChangeRequestsTable.locationId, visible), query.data.status ? eq(stationResourceChangeRequestsTable.status, query.data.status) : undefined)) : []));
  } catch (error) { fail(error, res, next); }
});

router.post("/v1/tenancy/resource-changes/:id/decision", requirePermission("tenancy.write"), async (req, res, next): Promise<void> => {
  try {
    const params = DecideResourceChangeParams.safeParse(req.params), body = DecideResourceChangeBody.safeParse(req.body);
    if (!params.success || !body.success) throw invalid();
    const context = contextOf(res), note = body.data.note?.trim() ?? "";
    const [found] = await db.select({ request: stationResourceChangeRequestsTable, location: locationsTable }).from(stationResourceChangeRequestsTable)
      .innerJoin(locationsTable, eq(locationsTable.id, stationResourceChangeRequestsTable.locationId)).where(eq(stationResourceChangeRequestsTable.id, params.data.id));
    if (!found || !await canManageLocation(context, found.location)) throw new StationResourceError("Không tìm thấy yêu cầu thay đổi.", "RESOURCE_NOT_FOUND", 404);
    // Partners may withdraw a request; applying or rejecting it is the platform's decision.
    if (body.data.action !== "cancel" && !context.isPlatformAdmin) throw new StationResourceError("Chỉ quản trị viên nền tảng được duyệt thay đổi tài nguyên.", "SCOPE_DENIED", 403);
    if (body.data.action === "reject" && note.length < 3) throw invalid("Nhập lý do từ chối, ít nhất 3 ký tự.");
    if (body.data.action === "apply") await db.transaction((tx) => applyChangeRequest(tx, found.request.id, context.user.id, note));
    else {
      const [closed] = await db.update(stationResourceChangeRequestsTable).set({ status: body.data.action === "reject" ? "rejected" : "cancelled", reviewedBy: context.user.id, reviewedAt: new Date(), reviewNote: note })
        .where(and(eq(stationResourceChangeRequestsTable.id, found.request.id), eq(stationResourceChangeRequestsTable.status, "submitted"))).returning();
      if (!closed) throw new StationResourceError("Yêu cầu này đã được xử lý.", "INVALID_STATUS");
    }
    await recordTenancyAudit(context, body.data.action, "station_resource_change", found.location.id, { locationId: found.location.id, requestId: found.request.id, note }, { status: "submitted" });
    res.json(ListResourceChangeRequestsResponseItem.parse((await changeRequests(eq(stationResourceChangeRequestsTable.id, found.request.id)))[0]));
  } catch (error) { fail(error, res, next); }
});

// --- Installation -----------------------------------------------------------

router.get("/v1/installation/catalog", readDevices, async (_req, res, next): Promise<void> => {
  try {
    const maker = equipmentManufacturersTable;
    const [deviceTypes, deviceModels, machineModels, protocols] = await Promise.all([
      db.select({ code: deviceTypesTable.code, name: deviceTypesTable.name }).from(deviceTypesTable).orderBy(deviceTypesTable.sortOrder),
      db.select({ code: deviceModelsTable.code, name: deviceModelsTable.name, typeCode: deviceModelsTable.deviceTypeCode, manufacturer: maker.name, protocolCodes: deviceModelsTable.protocolCodes })
        .from(deviceModelsTable).innerJoin(maker, eq(maker.code, deviceModelsTable.manufacturerCode)).where(eq(deviceModelsTable.status, "active")).orderBy(maker.name, deviceModelsTable.name),
      db.select({ code: machineModelsTable.code, name: machineModelsTable.name, typeCode: machineModelsTable.machineTypeCode, manufacturer: maker.name, protocolCodes: machineModelsTable.protocolCodes })
        .from(machineModelsTable).innerJoin(maker, eq(maker.code, machineModelsTable.manufacturerCode)).where(eq(machineModelsTable.status, "active")).orderBy(maker.name, machineModelsTable.name),
      db.select({ code: communicationProtocolsTable.code, name: communicationProtocolsTable.name }).from(communicationProtocolsTable).where(eq(communicationProtocolsTable.status, "active")).orderBy(communicationProtocolsTable.sortOrder),
    ]);
    res.json(GetInstallationCatalogResponse.parse({ deviceTypes, deviceModels, machineModels, protocols }));
  } catch (error) { fail(error, res, next); }
});

router.get("/v1/installation/stations", readDevices, async (_req, res, next): Promise<void> => {
  try {
    const context = contextOf(res);
    const locations = (await db.selectDistinct({ id: locationsTable.id, locationCode: locationsTable.locationCode, locationName: locationsTable.locationName, status: locationsTable.status, branchId: locationsTable.legacyBranchId })
      .from(locationsTable).innerJoin(stationResourceGenerationsTable, eq(stationResourceGenerationsTable.locationId, locationsTable.id)).orderBy(locationsTable.locationName))
      .filter((row) => row.branchId !== null && hasBranchPermission(context, row.branchId, "devices.read"));
    if (!locations.length) { res.json([]); return; }
    const items = await db.select({ locationId: stationResourceItemsTable.locationId, itemId: stationResourceItemsTable.id, deviceId: deviceRequirementAssignmentsTable.deviceId, status: devicesTable.status })
      .from(stationResourceItemsTable)
      .leftJoin(deviceRequirementAssignmentsTable, and(eq(deviceRequirementAssignmentsTable.itemId, stationResourceItemsTable.id), eq(deviceRequirementAssignmentsTable.status, "active")))
      .leftJoin(devicesTable, eq(devicesTable.id, deviceRequirementAssignmentsTable.deviceId))
      .where(and(inArray(stationResourceItemsTable.locationId, locations.map((row) => row.id)), eq(stationResourceItemsTable.kind, "device"), eq(stationResourceItemsTable.status, "active"), eq(stationResourceItemsTable.required, true)));
    res.json(ListInstallationStationsResponse.parse(locations.map((row) => {
      const own = items.filter((item) => item.locationId === row.id);
      return { ...row, locationId: row.id, required: own.length, paired: own.filter((item) => item.deviceId).length, connected: own.filter((item) => item.status === "online").length };
    })));
  } catch (error) { fail(error, res, next); }
});

/** Registers a new device from its label, or finds the one already registered at this station. */
async function registerDevice(tx: Tx, options: { branchId: number; serialNumber: string; modelCode: string; topic: string; actorId: string }) {
  const [existing] = await tx.select().from(devicesTable).where(eq(devicesTable.serialNumber, options.serialNumber)).for("update");
  if (existing) {
    if (existing.branchId !== options.branchId) throw new StationResourceError("Số serial này đã đăng ký ở trạm khác.", "SERIAL_TAKEN");
    return existing;
  }
  const [model] = await tx.select({ name: deviceModelsTable.name, typeCode: deviceModelsTable.deviceTypeCode, typeName: deviceTypesTable.name, manufacturer: equipmentManufacturersTable.name, status: deviceModelsTable.status })
    .from(deviceModelsTable).innerJoin(deviceTypesTable, eq(deviceTypesTable.code, deviceModelsTable.deviceTypeCode))
    .innerJoin(equipmentManufacturersTable, eq(equipmentManufacturersTable.code, deviceModelsTable.manufacturerCode)).where(eq(deviceModelsTable.code, options.modelCode));
  if (!model || model.status !== "active") throw new StationResourceError("Mẫu thiết bị không tồn tại hoặc đã ngừng dùng.", "INVALID_MODEL");
  const [device] = await tx.insert(devicesTable).values({
    branchId: options.branchId, deviceType: model.typeCode === "KIOSK" ? "kiosk" : model.typeName, deviceTypeCode: model.typeCode, deviceModelCode: options.modelCode,
    manufacturer: model.manufacturer, model: model.name, serialNumber: options.serialNumber, iotTopic: options.topic, status: "offline",
  }).returning();
  await tx.insert(deviceEventsTable).values({ deviceId: device!.id, branchId: device!.branchId, eventType: "registered", message: "Đã đăng ký thiết bị khi lắp đặt trạm.", actorId: options.actorId });
  return device!;
}

router.put("/v1/installation/items/:itemId/device", manageDevices, async (req, res, next): Promise<void> => {
  try {
    const body = PairStationDeviceBody.safeParse(req.body);
    if (!body.success || (!body.data.deviceId && !body.data.serialNumber?.trim())) throw invalid("Nhập số serial hoặc chọn thiết bị đã có tại trạm.");
    const context = contextOf(res);
    const { item, location } = await installItem(context, req.params.itemId, "device");
    const { connection } = body.data;
    if (connection.password && !canStoreDeviceSecrets()) throw new StationResourceError("Máy chủ chưa cấu hình khóa mã hóa nên chưa lưu được mật khẩu thiết bị. Liên hệ quản trị viên nền tảng.", "SECRETS_DISABLED");
    const device = await db.transaction(async (tx) => {
      const [chosen] = body.data.deviceId ? await tx.select().from(devicesTable).where(and(eq(devicesTable.id, body.data.deviceId), eq(devicesTable.branchId, location.legacyBranchId!))).for("update") : [];
      if (body.data.deviceId && !chosen) throw new StationResourceError("Thiết bị không thuộc trạm này.", "DEVICE_NOT_FOUND", 404);
      if (!chosen && !body.data.deviceModelCode) throw invalid("Chọn mẫu thiết bị trong danh mục.");
      let row = chosen ?? await registerDevice(tx, {
        branchId: location.legacyBranchId!, serialNumber: body.data.serialNumber!.trim(), modelCode: body.data.deviceModelCode!, topic: `station/${location.locationCode}/${item.resourceCode}`, actorId: context.user.id });
      // A device registered before the catalog existed gets its model here.
      if (!row.deviceModelCode && body.data.deviceModelCode) {
        const [model] = await tx.select().from(deviceModelsTable).where(eq(deviceModelsTable.code, body.data.deviceModelCode));
        if (model) [row] = await tx.update(devicesTable).set({ deviceModelCode: model.code, deviceTypeCode: model.deviceTypeCode }).where(eq(devicesTable.id, row.id)).returning() as [typeof row];
      }
      const problems = await pairingProblems(tx, item, { deviceTypeCode: row.deviceTypeCode, deviceModelCode: row.deviceModelCode, protocolCode: connection.protocolCode, capabilities: connection.capabilities ?? [] });
      if (problems.length) throw new StationResourceError(problems.join(" "), "DEVICE_INCOMPATIBLE");
      const values = {
        protocolCode: connection.protocolCode, host: connection.host?.trim() ?? "", port: connection.port ?? null, path: connection.path?.trim() ?? "", username: connection.username?.trim() ?? "",
        capabilities: connection.capabilities ?? [], updatedBy: context.user.id,
        ...(connection.password === undefined ? {} : { secretCiphertext: connection.password ? encryptDeviceSecret(row.id, connection.password) : null }),
      };
      await tx.insert(deviceConnectionProfilesTable).values({ deviceId: row.id, ...values }).onConflictDoUpdate({ target: deviceConnectionProfilesTable.deviceId, set: { ...values, updatedAt: new Date() } });
      await pairDevice(tx, item, row, context.user.id);
      return row;
    });
    await recordTenancyAudit(context, "pair", "station_device", item.locationId, { locationId: item.locationId, resourceCode: item.resourceCode, deviceId: device.id, serialNumber: device.serialNumber, deviceModelCode: device.deviceModelCode, protocolCode: connection.protocolCode });
    res.json(await oneItem(item.locationId, item.id));
  } catch (error) {
    if (violates(error, "devices_serial_number_unique")) { res.status(409).json({ error: "Số serial này đã được đăng ký.", code: "SERIAL_TAKEN" }); return; }
    fail(error, res, next);
  }
});

router.post("/v1/installation/items/:itemId/unpair", manageDevices, async (req, res, next): Promise<void> => {
  try {
    const body = UnpairStationDeviceBody.safeParse(req.body);
    if (!body.success) throw invalid("Nhập lý do gỡ thiết bị, ít nhất 3 ký tự.");
    const context = contextOf(res);
    const { item, location } = await installItem(context, req.params.itemId, "device");
    const deviceId = await db.transaction(async (tx) => {
      const removed = await endAssignment(tx, item, context.user.id, body.data.reason.trim());
      if (removed && location.status === "ready") await validateStation(tx, location.id, context.user.id);
      return removed;
    });
    if (!deviceId) throw new StationResourceError("Vị trí này chưa có thiết bị.", "NOT_PAIRED");
    await recordTenancyAudit(context, "unpair", "station_device", item.locationId, { locationId: item.locationId, resourceCode: item.resourceCode, reason: body.data.reason.trim() }, { deviceId });
    res.json(await oneItem(item.locationId, item.id));
  } catch (error) { fail(error, res, next); }
});

router.post("/v1/installation/items/:itemId/test", manageDevices, async (req, res, next): Promise<void> => {
  try {
    const body = TestStationDeviceBody.safeParse(req.body ?? {});
    if (!body.success) throw invalid();
    const context = contextOf(res);
    const { item } = await installItem(context, req.params.itemId, "device");
    const view = (await stationResources(db, item.locationId)).items.find((row) => row.item.id === item.id)!;
    if (!view.paired) throw new StationResourceError("Ghép thiết bị trước khi kiểm tra.", "NOT_PAIRED");
    const device = view.paired.device;
    if (body.data.simulate) {
      if (!simulatorEnabled()) throw new StationResourceError("Bộ mô phỏng không bật trên máy chủ này.", "SIMULATOR_DISABLED");
      await db.transaction((tx) => recordConnectionTest(tx, item, { deviceId: device.id, source: "simulator", passed: true, safetyOk: item.safetyCritical ? true : null, message: "Kết quả mô phỏng, không được tính khi nghiệm thu.", requestedBy: context.user.id }));
    } else {
      const evidence = await serverEvidence(db, device);
      const recent = view.realTest?.source === "gateway" && Date.now() - view.realTest.createdAt.getTime() < 10 * 60_000;
      // The gateway's own fresh answer says more than "the server cannot see this device".
      if (evidence && !(item.safetyCritical && evidence.passed)) await db.transaction((tx) => recordConnectionTest(tx, item, { ...evidence, deviceId: device.id, requestedBy: context.user.id }));
      else if (!recent) {
        const gateway = await stationGateway(item.locationId);
        await db.transaction((tx) => recordConnectionTest(tx, item, { deviceId: device.id, source: "server", passed: false, requestedBy: context.user.id,
          message: gateway ? "Chưa có kết quả từ gateway trạm. Gateway tự kiểm tra thiết bị trong mạng trạm và gửi kết quả về." : "Hệ thống chưa nhận được tín hiệu của thiết bị, và trạm chưa có gateway để kiểm tra trong mạng nội bộ." }));
      }
    }
    res.json(await oneItem(item.locationId, item.id));
  } catch (error) { fail(error, res, next); }
});

async function stationGateway(locationId: string) {
  const [row] = await db.select({ deviceId: deviceRequirementAssignmentsTable.deviceId }).from(deviceRequirementAssignmentsTable)
    .innerJoin(stationResourceItemsTable, eq(stationResourceItemsTable.id, deviceRequirementAssignmentsTable.itemId))
    .where(and(eq(stationResourceItemsTable.locationId, locationId), eq(stationResourceItemsTable.role, "gateway"), eq(stationResourceItemsTable.status, "active"), eq(deviceRequirementAssignmentsTable.status, "active")));
  return row ? gatewayStation(db, row.deviceId) : null;
}

router.put("/v1/installation/items/:itemId/machine", manageDevices, async (req, res, next): Promise<void> => {
  try {
    const body = UpdateStationMachineBody.safeParse(req.body);
    if (!body.success) throw invalid("Nhập số serial của máy rửa.");
    const context = contextOf(res);
    const { item } = await installItem(context, req.params.itemId, "machine");
    const [model] = body.data.machineModelCode ? await db.select().from(machineModelsTable).where(eq(machineModelsTable.code, body.data.machineModelCode)) : [];
    if (body.data.machineModelCode && (!model || model.status !== "active" || (item.machineTypeCode && model.machineTypeCode !== item.machineTypeCode))) {
      throw new StationResourceError("Mẫu máy không đúng loại máy của khoang này.", "MACHINE_INCOMPATIBLE");
    }
    await db.transaction(async (tx) => {
      await tx.update(washMachinesTable).set({ serialNumber: body.data.serialNumber.trim(), machineModelCode: body.data.machineModelCode }).where(eq(washMachinesTable.id, item.machineId!));
      await completeMachineTask(tx, item, context.user.id);
    });
    await recordTenancyAudit(context, "update", "wash_machine", item.locationId, { locationId: item.locationId, resourceCode: item.resourceCode, serialNumber: body.data.serialNumber.trim(), machineModelCode: body.data.machineModelCode });
    res.json(await oneItem(item.locationId, item.id));
  } catch (error) {
    if (violates(error, "wash_machines_serial_unique")) { res.status(409).json({ error: "Số serial này đã dùng cho máy khác.", code: "SERIAL_TAKEN" }); return; }
    fail(error, res, next);
  }
});

export default router;
