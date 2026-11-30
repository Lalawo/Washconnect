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

  const eligibilityReasons = new Set<WashModelDecisionReason>([
    "MODEL_NOT_CONFIGURED",
    "MODEL_NOT_APPROVED",
    "MODEL_NOT_ASSIGNED_TO_SITE",
    "PARTNER_PERMISSION_MISSING",
    "VEHICLE_TYPE_UNSUPPORTED",
    "VEHICLE_TYPE_NOT_ASSIGNED_TO_SITE",
    "VEHICLE_DIMENSIONS_REQUIRED",
    "VEHICLE_SIZE_EXCEEDS_LIMIT",
  ]);
  const eligible = !reasons.some((reason) => eligibilityReasons.has(reason));

  if (facts.compatibleBayCount === 0) add("COMPATIBLE_BAY_MISSING");
  if (facts.activeBayCount < facts.compatibleBayCount) add("BAY_UNAVAILABLE");
  for (const requirement of facts.compatibleBayMinimums) {
    if (requirement.activeCount < requirement.minimumCount) add("COMPATIBLE_BAY_MISSING");
  }
  if (facts.bayRequiresMachine && facts.compatibleBayCount > 0 && !facts.bayMachineReady) {
    add(facts.activeBayCount === 0 ? "BAY_UNAVAILABLE" : "BAY_MACHINE_OFFLINE");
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
    available: eligible && !reasons.some((reason) => !eligibilityReasons.has(reason)),
    activeBayCount: facts.activeBayCount,
    compatibleBayCount: facts.compatibleBayCount,
    reasons,
    reasonDetails: reasons.map((code) => ({ code, message: reasonLabels[code] })),
  };
}

export function washModelReasonMessage(code: WashModelDecisionReason) {
  return reasonLabels[code];
}
