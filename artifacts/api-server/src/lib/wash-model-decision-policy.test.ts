import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateWashModelCandidate,
  type WashModelCandidateFacts,
} from "./wash-model-decision-policy.js";

function eligibleModel(modelCode: "SELF_WASH" | "AUTOMATIC_WASH", vehicleType: "car" | "motorcycle"): WashModelCandidateFacts {
  const isSelf = modelCode === "SELF_WASH";
  const bayType = isSelf ? "SELF_SERVICE_BAY" : "AUTOMATIC_BAY";
  const equipmentCodes = isSelf
    ? ["PRESSURE_WASHER", "FOAM_CANNON"]
    : ["AUTOMATIC_WASH_MACHINE", "MACHINE_CONTROLLER", "SAFETY_SENSOR"];
  return {
    modelCode,
    modelName: modelCode,
    modelConfigured: true,
    modelApproved: true,
    siteAssigned: true,
    partnerPermitted: true,
    platformSupportsVehicle: !(modelCode === "AUTOMATIC_WASH" && vehicleType === "motorcycle"),
    siteAssignedVehicle: true,
    vehicleRequirements: {},
    compatibleBayCount: 1,
    activeBayCount: 1,
    compatibleBayMinimums: [{ bayType, minimumCount: 1, activeCount: 1 }],
    bayRequiresMachine: true,
    bayMachineReady: true,
    equipmentRequirements: equipmentCodes.map((equipmentCode) => ({
      equipmentCode,
      required: true,
      minimumQuantity: 1,
      onlineCount: 1,
      configuredCount: 1,
    })),
  };
}

test("supports cars on self-service and automatic models", () => {
  for (const model of ["SELF_WASH", "AUTOMATIC_WASH"] as const) {
    const result = evaluateWashModelCandidate(eligibleModel(model, "car"));
    assert.equal(result.eligible, true);
    assert.equal(result.available, true);
    assert.deepEqual(result.reasons, []);
  }
});

test("supports motorcycles on self-service but not automatic models", () => {
  const selfWash = evaluateWashModelCandidate(eligibleModel("SELF_WASH", "motorcycle"));
  assert.equal(selfWash.eligible, true);
  assert.equal(selfWash.available, true);

  const automatic = evaluateWashModelCandidate(eligibleModel("AUTOMATIC_WASH", "motorcycle"));
  assert.equal(automatic.eligible, false);
  assert.ok(automatic.reasons.includes("VEHICLE_TYPE_UNSUPPORTED"));
});

test("blocks missing vehicle measurements and dimensions above model limits", () => {
  const constrained = {
    ...eligibleModel("AUTOMATIC_WASH", "car"),
    vehicleRequirements: { maxLengthMm: 5100, maxHeightMm: 2050 },
  };
  const missing = evaluateWashModelCandidate(constrained);
  assert.equal(missing.available, false);
  assert.ok(missing.reasons.includes("VEHICLE_DIMENSIONS_REQUIRED"));

  const tooLarge = evaluateWashModelCandidate({
    ...constrained,
    dimensions: { lengthMm: 5300, heightMm: 1800 },
  });
  assert.equal(tooLarge.eligible, false);
  assert.ok(tooLarge.reasons.includes("VEHICLE_SIZE_EXCEEDS_LIMIT"));
});

test("blocks maintenance bays and unavailable required devices", () => {
  const maintenance = evaluateWashModelCandidate({
    ...eligibleModel("SELF_WASH", "car"),
    activeBayCount: 0,
    bayMachineReady: false,
  });
  assert.equal(maintenance.available, false);
  assert.ok(maintenance.reasons.includes("BAY_UNAVAILABLE"));

  const offline = evaluateWashModelCandidate({
    ...eligibleModel("AUTOMATIC_WASH", "car"),
    bayMachineReady: false,
    equipmentRequirements: [{
      equipmentCode: "SAFETY_SENSOR",
      required: true,
      minimumQuantity: 1,
      configuredCount: 1,
      onlineCount: 0,
    }],
  });
  assert.equal(offline.available, false);
  assert.ok(offline.reasons.includes("BAY_MACHINE_OFFLINE"));
  assert.ok(offline.reasons.includes("EQUIPMENT_OFFLINE"));
});
