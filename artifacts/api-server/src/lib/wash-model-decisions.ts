import {
  and,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
} from "drizzle-orm";
import {
  db,
  deviceMaintenanceTable,
  devicesTable,
  locationBaysTable,
  locationWashModelsTable,
  locationsTable,
  partnerWashModelPermissionsTable,
  platformWashModelsTable,
  siteBayWashModelsTable,
  siteWashModelVehicleTypesTable,
  washModelBayRequirementsTable,
  washModelEquipmentRequirementsTable,
  washModelVehicleTypesTable,
  washModelsTable,
} from "@workspace/db";

export const canonicalWashModels = {
  SELF_WASH: "self",
  AUTOMATIC_WASH: "automatic",
} as const;

export type CanonicalWashModelCode = keyof typeof canonicalWashModels;
export type OperationVehicleType = "motorcycle" | "car" | "commercial";
export type VehicleDimensionsMm = {
  lengthMm?: number;
  widthMm?: number;
  heightMm?: number;
};

export type WashModelDecisionReason =
  | "MODEL_NOT_CONFIGURED"
  | "MODEL_NOT_APPROVED"
  | "MODEL_NOT_ASSIGNED_TO_SITE"
  | "PARTNER_PERMISSION_MISSING"
  | "VEHICLE_TYPE_UNSUPPORTED"
  | "VEHICLE_TYPE_NOT_ASSIGNED_TO_SITE"
  | "VEHICLE_DIMENSIONS_REQUIRED"
  | "VEHICLE_SIZE_EXCEEDS_LIMIT"
  | "COMPATIBLE_BAY_MISSING"
  | "BAY_UNAVAILABLE"
  | "BAY_MACHINE_NOT_CONFIGURED"
  | "BAY_MACHINE_OFFLINE"
  | "EQUIPMENT_MISSING"
  | "EQUIPMENT_OFFLINE";

export type WashModelDecision = {
  modelCode: CanonicalWashModelCode;
  modelName: string;
  mode: "self" | "automatic";
  eligible: boolean;
  available: boolean;
  activeBayCount: number;
  compatibleBayCount: number;
  reasons: WashModelDecisionReason[];
};

export type WashModelCandidateFacts = {
  modelCode: CanonicalWashModelCode;
  modelName: string;
  modelConfigured: boolean;
  modelApproved: boolean;
  siteAssigned: boolean;
  partnerPermitted: boolean;
  platformSupportsVehicle: boolean;
  siteAssignedVehicle: boolean;
  dimensions?: VehicleDimensionsMm;
  vehicleRequirements: Record<string, unknown>;
  compatibleBayCount: number;
  activeBayCount: number;
  compatibleBayMinimums: Array<{ bayType: string; minimumCount: number; activeCount: number }>;
  bayRequiresMachine: boolean;
  bayMachineReady: boolean;
  equipmentRequirements: Array<{
    equipmentCode: string;
    required: boolean;
    minimumQuantity: number;
    onlineCount: number;
    configuredCount: number;
  }>;
};

const reasonLabels: Record<WashModelDecisionReason, string> = {
  MODEL_NOT_CONFIGURED: "Mô hình chưa được khai báo tại nền tảng.",
  MODEL_NOT_APPROVED: "Mô hình chưa được duyệt hoặc đang tạm ngưng.",
  MODEL_NOT_ASSIGNED_TO_SITE: "Trạm chưa được gán mô hình này trong thời hạn hiệu lực.",
  PARTNER_PERMISSION_MISSING: "Đối tác chưa được cấp quyền sử dụng mô hình này.",
  VEHICLE_TYPE_UNSUPPORTED: "Mô hình không hỗ trợ loại xe đã chọn.",
  VEHICLE_TYPE_NOT_ASSIGNED_TO_SITE: "Loại xe chưa được gán cho mô hình tại trạm.",
  VEHICLE_DIMENSIONS_REQUIRED: "Cần khai báo kích thước xe để kiểm tra giới hạn khoang.",
  VEHICLE_SIZE_EXCEEDS_LIMIT: "Kích thước xe vượt giới hạn của mô hình.",
  COMPATIBLE_BAY_MISSING: "Trạm chưa có đủ khoang đúng loại cho mô hình.",
  BAY_UNAVAILABLE: "Khoang tương thích đang bảo trì hoặc chưa hoạt động.",
  BAY_MACHINE_NOT_CONFIGURED: "Khoang tự động/tự phục vụ chưa gắn thiết bị.",
  BAY_MACHINE_OFFLINE: "Thiết bị gắn với khoang chưa ở trạng thái sẵn sàng.",
  EQUIPMENT_MISSING: "Trạm chưa khai báo đủ thiết bị bắt buộc.",
  EQUIPMENT_OFFLINE: "Có thiết bị bắt buộc đang ngoại tuyến hoặc bảo trì.",
};

export function washModeForModel(modelCode: string | null | undefined) {
  return modelCode === "SELF_WASH" || modelCode === "AUTOMATIC_WASH"
    ? canonicalWashModels[modelCode]
    : null;
}

export function washModelForMode(mode: string | null | undefined): CanonicalWashModelCode | null {
  if (mode === "self") return "SELF_WASH";
  if (mode === "automatic") return "AUTOMATIC_WASH";
  return null;
}

export function vehicleTypeCodeForOperation(type: OperationVehicleType) {
  if (type === "motorcycle") return "MOTORCYCLE";
  if (type === "car") return "CAR";
  return null;
}

function numericRequirement(requirements: Record<string, unknown>, key: string) {
  const value = requirements[key];
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function evaluateWashModelCandidate(facts: WashModelCandidateFacts) {
  const reasons: WashModelDecisionReason[] = [];
  const add = (reason: WashModelDecisionReason) => {
    if (!reasons.includes(reason)) reasons.push(reason);
  };

  if (!facts.modelConfigured) add("MODEL_NOT_CONFIGURED");
  else if (!facts.modelApproved) add("MODEL_NOT_APPROVED");
  if (!facts.siteAssigned) add("MODEL_NOT_ASSIGNED_TO_SITE");
  if (!facts.partnerPermitted) add("PARTNER_PERMISSION_MISSING");
  if (!facts.platformSupportsVehicle) add("VEHICLE_TYPE_UNSUPPORTED");
  if (!facts.siteAssignedVehicle) add("VEHICLE_TYPE_NOT_ASSIGNED_TO_SITE");

  for (const [dimension, key] of [
    ["lengthMm", "maxLengthMm"],
    ["widthMm", "maxWidthMm"],
    ["heightMm", "maxHeightMm"],
  ] as const) {
    const maximum = numericRequirement(facts.vehicleRequirements, key);
    if (maximum === null) continue;
    const measured = facts.dimensions?.[dimension];
    if (typeof measured !== "number" || !Number.isFinite(measured) || measured <= 0) {
      add("VEHICLE_DIMENSIONS_REQUIRED");
    } else if (measured > maximum) {
      add("VEHICLE_SIZE_EXCEEDS_LIMIT");
    }
  }

  const eligibleReasons = new Set<WashModelDecisionReason>([
    "MODEL_NOT_CONFIGURED",
    "MODEL_NOT_APPROVED",
    "MODEL_NOT_ASSIGNED_TO_SITE",
    "PARTNER_PERMISSION_MISSING",
    "VEHICLE_TYPE_UNSUPPORTED",
    "VEHICLE_TYPE_NOT_ASSIGNED_TO_SITE",
    "VEHICLE_DIMENSIONS_REQUIRED",
    "VEHICLE_SIZE_EXCEEDS_LIMIT",
  ]);
  const eligible = !reasons.some((reason) => eligibleReasons.has(reason));

  if (facts.compatibleBayCount === 0) add("COMPATIBLE_BAY_MISSING");
  if (facts.activeBayCount < facts.compatibleBayCount) add("BAY_UNAVAILABLE");
  for (const requirement of facts.compatibleBayMinimums) {
    if (requirement.activeCount < requirement.minimumCount) add("COMPATIBLE_BAY_MISSING");
  }
  if (facts.bayRequiresMachine && facts.compatibleBayCount > 0) {
    if (!facts.bayMachineReady) {
      add(facts.activeBayCount === 0 ? "BAY_UNAVAILABLE" : "BAY_MACHINE_OFFLINE");
    }
  }
  for (const requirement of facts.equipmentRequirements) {
    if (!requirement.required) continue;
    if (requirement.configuredCount < requirement.minimumQuantity) add("EQUIPMENT_MISSING");
    else if (requirement.onlineCount < requirement.minimumQuantity) add("EQUIPMENT_OFFLINE");
  }

  return {
    modelCode: facts.modelCode,
    modelName: facts.modelName,
    mode: canonicalWashModels[facts.modelCode],
    eligible,
    available: eligible && !reasons.some((reason) => !eligibleReasons.has(reason)),
    activeBayCount: facts.activeBayCount,
    compatibleBayCount: facts.compatibleBayCount,
    reasons,
    reasonDetails: reasons.map((code) => ({ code, message: reasonLabels[code] })),
  };
}

const canonicalCodes = Object.keys(canonicalWashModels) as CanonicalWashModelCode[];
const normalizeEquipmentCode = (value: unknown) =>
  typeof value === "string" ? value.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";

type Reader = Pick<typeof db, "select">;

export async function getLocationWashModelDecisions(
  input: {
    locationId: string;
    branchId: number;
    vehicleType: OperationVehicleType;
    dimensions?: VehicleDimensionsMm;
  },
  reader: Reader = db,
) {
  const vehicleTypeCode = vehicleTypeCodeForOperation(input.vehicleType);
  const [location] = await reader.select({
    id: locationsTable.id,
    partnerId: locationsTable.partnerId,
    legacyBranchId: locationsTable.legacyBranchId,
  }).from(locationsTable).where(eq(locationsTable.id, input.locationId)).limit(1);
  if (!location || location.legacyBranchId !== input.branchId) return null;

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const now = new Date();
  const [platformModels, localModels, permissions, platformTypes, bays, devices, maintenance] = await Promise.all([
    reader.select().from(platformWashModelsTable)
      .where(inArray(platformWashModelsTable.modelCode, canonicalCodes)),
    reader.select({ assignment: locationWashModelsTable, model: washModelsTable })
      .from(locationWashModelsTable)
      .innerJoin(washModelsTable, eq(locationWashModelsTable.washModelId, washModelsTable.id))
      .where(and(
        eq(locationWashModelsTable.locationId, input.locationId),
        inArray(washModelsTable.platformModelCode, canonicalCodes),
      )),
    location.partnerId
      ? reader.select().from(partnerWashModelPermissionsTable)
        .where(and(
          eq(partnerWashModelPermissionsTable.partnerId, location.partnerId),
          inArray(partnerWashModelPermissionsTable.platformModelCode, canonicalCodes),
          eq(partnerWashModelPermissionsTable.permissionStatus, "active"),
          lte(partnerWashModelPermissionsTable.validFrom, now),
          or(isNull(partnerWashModelPermissionsTable.validTo), gte(partnerWashModelPermissionsTable.validTo, now)),
        ))
      : Promise.resolve([] as (typeof partnerWashModelPermissionsTable.$inferSelect)[]),
    reader.select().from(washModelVehicleTypesTable)
      .where(and(
        inArray(washModelVehicleTypesTable.platformModelCode, canonicalCodes),
        eq(washModelVehicleTypesTable.status, "active"),
      )),
    reader.select().from(locationBaysTable)
      .where(and(
        eq(locationBaysTable.locationId, input.locationId),
        inArray(locationBaysTable.status, ["active", "maintenance"]),
      )),
    reader.select().from(devicesTable).where(eq(devicesTable.branchId, input.branchId)),
    reader.select().from(deviceMaintenanceTable).where(eq(deviceMaintenanceTable.branchId, input.branchId)),
  ]);
  const assignedLocationModels = localModels.filter(({ assignment, model }) =>
    assignment.enabled &&
    assignment.status === "active" &&
    ["active", "approved"].includes(assignment.assignmentStatus) &&
    assignment.effectiveFrom <= today &&
    (!assignment.effectiveTo || assignment.effectiveTo >= today) &&
    model.status === "active",
  );
  const assignmentIds = assignedLocationModels.map(({ assignment }) => assignment.id);
  const [siteVehicleTypes, bayModelAssignments, bayRequirements, equipmentRequirements] = await Promise.all([
    assignmentIds.length
      ? reader.select().from(siteWashModelVehicleTypesTable)
        .where(and(
          inArray(siteWashModelVehicleTypesTable.assignmentId, assignmentIds),
          eq(siteWashModelVehicleTypesTable.status, "active"),
        ))
      : Promise.resolve([] as (typeof siteWashModelVehicleTypesTable.$inferSelect)[]),
    assignmentIds.length
      ? reader.select().from(siteBayWashModelsTable)
        .where(and(
          inArray(siteBayWashModelsTable.assignmentId, assignmentIds),
          eq(siteBayWashModelsTable.status, "active"),
          lte(siteBayWashModelsTable.effectiveFrom, today),
          or(isNull(siteBayWashModelsTable.effectiveTo), gte(siteBayWashModelsTable.effectiveTo, today)),
        ))
      : Promise.resolve([] as (typeof siteBayWashModelsTable.$inferSelect)[]),
    reader.select().from(washModelBayRequirementsTable)
      .where(and(
        inArray(washModelBayRequirementsTable.platformModelCode, canonicalCodes),
        eq(washModelBayRequirementsTable.status, "active"),
      )),
    reader.select().from(washModelEquipmentRequirementsTable)
      .where(and(
        inArray(washModelEquipmentRequirementsTable.platformModelCode, canonicalCodes),
        eq(washModelEquipmentRequirementsTable.status, "active"),
      )),
  ]);
  const devicesById = new Map(devices.map((device) => [device.id, device]));
  const devicesUnderMaintenance = new Set(maintenance
    .filter((record) => {
      const status = record.status.toLowerCase();
      return !["completed", "cancelled", "resolved"].includes(status) &&
        (record.startedAt !== null || record.scheduledAt <= now);
    })
    .map((record) => record.deviceId));
  const assignmentsByCode = new Map<CanonicalWashModelCode, typeof assignedLocationModels>();
  for (const row of assignedLocationModels) {
    const code = row.model.platformModelCode as CanonicalWashModelCode | null;
    if (!code || !canonicalCodes.includes(code)) continue;
    assignmentsByCode.set(code, [...(assignmentsByCode.get(code) ?? []), row]);
  }

  return canonicalCodes.map((modelCode) => {
    const platform = platformModels.find((item) => item.modelCode === modelCode);
    const assignedModels = assignmentsByCode.get(modelCode) ?? [];
    const assignmentIdsForModel = new Set(assignedModels.map(({ assignment }) => assignment.id));
    const assignedVehicleType = siteVehicleTypes.some((row) =>
      assignmentIdsForModel.has(row.assignmentId) && row.vehicleTypeCode === vehicleTypeCode,
    );
    const platformVehicleType = platformTypes.find((row) =>
      row.platformModelCode === modelCode && row.vehicleTypeCode === vehicleTypeCode && row.isSupported,
    );
    const mappedBays = bays.filter((bay) =>
      assignedModels.some(({ assignment, model }) =>
        bay.washModelId === model.id ||
        bayModelAssignments.some((row) => row.bayId === bay.id && row.assignmentId === assignment.id),
      ),
    );
    const specificBayRequirements = bayRequirements.filter((row) =>
      row.platformModelCode === modelCode && row.required,
    );
    const bayMinimums = specificBayRequirements.length
      ? specificBayRequirements.map((requirement) => ({
          bayType: requirement.bayType,
          minimumCount: requirement.minimumCount,
          activeCount: mappedBays.filter((bay) => bay.status === "active" && bay.bayType === requirement.bayType).length,
        }))
      : [{
          bayType: modelCode === "SELF_WASH" ? "SELF_SERVICE_BAY" : "AUTOMATIC_BAY",
          minimumCount: 1,
          activeCount: mappedBays.filter((bay) =>
            bay.status === "active" &&
            bay.bayType === (modelCode === "SELF_WASH" ? "SELF_SERVICE_BAY" : "AUTOMATIC_BAY"),
          ).length,
        }];
    const expectedBayType = modelCode === "SELF_WASH" ? "SELF_SERVICE_BAY" : "AUTOMATIC_BAY";
    const modelBays = mappedBays.filter((bay) => bay.bayType === expectedBayType);
    const activeModelBays = modelBays.filter((bay) => bay.status === "active");
    const bayDeviceReady = activeModelBays.some((bay) => {
      if (!["AUTOMATIC_BAY", "SELF_SERVICE_BAY"].includes(bay.bayType)) return true;
      const device = bay.machineId === null ? undefined : devicesById.get(bay.machineId);
      return Boolean(device && device.status.toLowerCase() === "online" && !devicesUnderMaintenance.has(device.id));
    });
    const configuredEquipment = devices.map((device) => {
      const configuration = device.configuration ?? {};
      const configuredCode = (configuration as Record<string, unknown>).equipmentCode
        ?? (configuration as Record<string, unknown>).code;
      const aliases = new Set([
        normalizeEquipmentCode(device.deviceType),
        normalizeEquipmentCode(device.model),
        normalizeEquipmentCode(configuredCode),
      ].filter(Boolean));
      return {
        aliases,
        online: device.status.toLowerCase() === "online" && !devicesUnderMaintenance.has(device.id),
      };
    });
    const equipment = equipmentRequirements.filter((row) => row.platformModelCode === modelCode).map((requirement) => {
      const code = normalizeEquipmentCode(requirement.equipmentCode);
      const matches = configuredEquipment.filter((item) => item.aliases.has(code));
      return {
        equipmentCode: requirement.equipmentCode,
        required: requirement.required,
        minimumQuantity: requirement.minimumQuantity,
        configuredCount: matches.length,
        onlineCount: matches.filter((item) => item.online).length,
      };
    });
    const permissionsForCode = permissions.filter((permission) => permission.platformModelCode === modelCode);
    const hasPermission = permissionsForCode.length > 0;
    const currentDate = today;
    const platformIsApproved = Boolean(platform) &&
      platform!.status === "active" &&
      platform!.approvalStatus === "approved" &&
      platform!.effectiveFrom <= currentDate &&
      (!platform!.effectiveTo || platform!.effectiveTo >= currentDate);
    const facts: WashModelCandidateFacts = {
      modelCode,
      modelName: platform?.modelName ?? (modelCode === "SELF_WASH" ? "Tự phục vụ" : "Tự động"),
      modelConfigured: Boolean(platform),
      modelApproved: platformIsApproved,
      siteAssigned: assignedModels.length > 0,
      partnerPermitted: hasPermission,
      platformSupportsVehicle: Boolean(platformVehicleType),
      siteAssignedVehicle: Boolean(assignedVehicleType),
      dimensions: input.dimensions,
      vehicleRequirements: (platformVehicleType?.requirements ?? {}) as Record<string, unknown>,
      compatibleBayCount: modelBays.length,
      activeBayCount: activeModelBays.length,
      compatibleBayMinimums: bayMinimums,
      bayRequiresMachine: ["AUTOMATIC_BAY", "SELF_SERVICE_BAY"].includes(expectedBayType),
      bayMachineReady: bayDeviceReady,
      equipmentRequirements: equipment,
    };
    const decision = evaluateWashModelCandidate(facts);
    return {
      ...decision,
      reasonDetails: decision.reasonDetails,
      deviceStatusSource: "stored_device_status" as const,
    };
  });
}

export function washModelReasonMessage(code: WashModelDecisionReason) {
  return reasonLabels[code];
}

export async function validateWashModelChoice(
  input: {
    locationId: string;
    branchId: number;
    vehicleType: OperationVehicleType;
    mode: "manual" | "self" | "automatic";
    washModelCode?: string | null;
    dimensions?: VehicleDimensionsMm;
  },
  reader: Reader = db,
) {
  const decisions = await getLocationWashModelDecisions({
    locationId: input.locationId,
    branchId: input.branchId,
    vehicleType: input.vehicleType,
    dimensions: input.dimensions,
  }, reader);
  if (!decisions) return { ok: false as const, error: "Không tìm thấy trạm đang liên kết với cơ sở này." };

  const requestedCode = input.washModelCode ?? washModelForMode(input.mode);
  if (!requestedCode && input.mode === "manual" &&
      decisions.every((decision) => decision.reasons.includes("MODEL_NOT_CONFIGURED"))) {
    return { ok: true as const, modelCode: null, mode: "manual" as const, legacy: true as const };
  }
  if (!requestedCode) {
    return { ok: false as const, error: "Chọn một Wash Model đã được cấu hình cho trạm." };
  }
  const decision = decisions.find((item) => item.modelCode === requestedCode);
  if (!decision || decision.mode !== input.mode) {
    return { ok: false as const, error: "Wash Model không khớp với hình thức rửa đã chọn." };
  }
  if (!decision.available) {
    return {
      ok: false as const,
      error: decision.reasonDetails.map((item) => item.message).join(" "),
      reasons: decision.reasons,
    };
  }
  return {
    ok: true as const,
    modelCode: decision.modelCode,
    mode: decision.mode,
    legacy: false as const,
  };
}

