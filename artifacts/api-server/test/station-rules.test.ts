import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { getTableColumns } from "drizzle-orm";
import {
  locationBaysTable, locationOperatingHoursTable, locationsTable, locationServiceAssignmentsTable, locationWashModelsTable, serviceCatalogItemsTable, servicePriceRecordsTable,
  siteDevelopmentTasksTable, washModelQcTemplatesTable, washModelsTable,
} from "@workspace/db";
import { launchFingerprint, launchFingerprintColumns } from "../src/lib/launchFingerprint";
import { assignResourceCodes, planResources, type PlanProfile } from "../src/lib/resourcePlan";

const tables = {
  profile: locationsTable, task: siteDevelopmentTasksTable, modelAssignment: locationWashModelsTable, model: washModelsTable, serviceAssignment: locationServiceAssignmentsTable,
  service: serviceCatalogItemsTable, price: servicePriceRecordsTable, hours: locationOperatingHoursTable, bay: locationBaysTable, qcTemplate: washModelQcTemplatesTable,
};
/** Columns deliberately left out of the lists; prices per vehicle type are signed through `extras`. A new column must be added here or signed through `extras`. */
const unsigned: Partial<Record<keyof typeof tables, string[]>> = { profile: ["status", "createdAt", "updatedAt", "operatingModel"], serviceAssignment: ["salesChannels"], price: ["vehiclePrices"] };
const row = (kind: keyof typeof tables, without: string[] = []) =>
  Object.fromEntries(Object.keys(getTableColumns(tables[kind])).filter((name) => !without.includes(name)).map((name) => [name, `${kind}-${name}`]));

test("every column of a signed table is either signed or listed as unsigned", () => {
  for (const [kind, table] of Object.entries(tables) as Array<[keyof typeof tables, (typeof tables)["bay"]]>) {
    assert.deepEqual([...launchFingerprintColumns[kind], ...(unsigned[kind] ?? [])].sort(), Object.keys(getTableColumns(table)).sort(), kind);
  }
});

test("approvals given before the column lists existed stay valid, and a new column does not change them", () => {
  const rows = {
    profile: row("profile"), tasks: [row("task")], models: [{ assignment: row("modelAssignment"), model: row("model") }], services: [{ assignment: row("serviceAssignment", unsigned.serviceAssignment), catalog: row("service") }],
    prices: [row("price", unsigned.price)], hours: [row("hours")], bays: [row("bay")], methods: [{ id: 1 }], staff: [{ id: 2 }], workflows: [{ id: 3 }], qcTemplates: [row("qcTemplate")],
  };
  // The algorithm before the lists: whole rows, in database column order, without the bookkeeping columns of the station.
  const old = createHash("sha256").update(JSON.stringify({ ...rows, profile: row("profile", unsigned.profile) })).digest("hex");
  assert.equal(launchFingerprint(rows), old);
  assert.equal(launchFingerprint({ ...rows, bays: [{ ...rows.bays[0], addedLater: 1 }] }), old);
  assert.notEqual(launchFingerprint({ ...rows, bays: [{ ...rows.bays[0], bayType: "other" }] }), old);
  assert.notEqual(launchFingerprint(rows, { operatingModel: "hybrid" }), old);
});

test("the plan is repeatable and codes are never given twice", () => {
  const profile: PlanProfile = {
    id: "1", code: "P", version: 1, scope: "wash_model", platformModelCode: "M",
    items: [{ itemKey: "BAY", kind: "bay", name: "Khoang", parentKey: null, vehicleTypeCode: null, bayType: "SELF_SERVICE_BAY", laneDirection: null, machineTypeCode: null, quantity: 2, capacity: 1, requirements: [
      { requirementKey: "VAC", name: "Máy hút", deviceTypeCode: "X", role: "general", quantity: 1, adjustable: true, required: false, safetyCritical: false, protocolCodes: [], deviceModelCodes: [], capabilities: [] },
    ] }],
  };
  const options = {
    profiles: [profile], vehicleCodes: { CAR: "4W" }, modelVehicles: { M: ["CAR", "MOTORCYCLE"] },
    input: { operatingModel: "self_service", vehicleTypeCodes: ["CAR"], units: [{ modelCode: "M", quantity: 2 }], deviceQuantities: [{ requirementKey: "M/BAY/VAC", quantity: 2 }] },
  };
  const { items, adjustable } = planResources(options);
  assert.deepEqual(planResources(options).items, items);
  assert.equal(items.filter((item) => item.kind === "bay").length, 4);
  assert.deepEqual(items.filter((item) => item.kind === "bay").map((item) => item.name), ["Khoang 1", "Khoang 2", "Khoang 3", "Khoang 4"]);
  assert.equal(items.filter((item) => item.kind === "device").length, 8, "the quantity applies to every bay");
  assert.equal(adjustable.length, 1);
  assert.equal(new Set(items.map((item) => item.itemKey)).size, items.length);
  const codes = assignResourceCodes("S1", items, ["S1-BAY-4W-07", "S1-BAY-4W-02", "S10-BAY-4W-99"]);
  assert.deepEqual([...codes.values()].filter((code) => code.includes("BAY")), ["S1-BAY-4W-08", "S1-BAY-4W-09", "S1-BAY-4W-10", "S1-BAY-4W-11"]);
});
