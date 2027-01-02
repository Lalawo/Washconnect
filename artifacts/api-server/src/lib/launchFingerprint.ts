import { createHash } from "node:crypto";

/**
 * The columns a launch approval signs, in the order they are hashed. The order and the names are part of every
 * approval already given: changing a list closes approved stations until they are approved again. A column added
 * to one of these tables is therefore not signed. To sign a new fact, add it to `extras` and leave it out while
 * it is empty.
 */
export const launchFingerprintColumns = {
  profile: ["id", "partnerId", "brandId", "provinceId", "districtId", "wardId", "legacyBranchId", "locationCode", "locationName", "developmentProfile", "address", "googleMapsUrl", "contactName", "contactPhone", "contactEmail", "developmentType", "legalEntityName", "taxCode", "businessRegistrationNumber", "propertyOwnership", "leaseExpiryDate", "landAreaSqm", "builtUpAreaSqm", "plannedBayCount", "expectedDailyCapacity", "latitude", "longitude", "plannedOpeningDate"],
  task: ["id", "partnerId", "proposalId", "locationId", "taskType", "code", "title", "description", "status", "priority", "required", "assignedToName", "dueDate", "completedAt", "completionNote", "sortOrder", "createdBy", "updatedBy", "createdAt", "updatedAt"],
  modelAssignment: ["id", "locationId", "washModelId", "platformModelCode", "enabled", "effectiveFrom", "effectiveTo", "status", "assignmentStatus", "submittedAt", "approvedBy", "approvedAt", "activatedAt", "revisionNumber", "createdBy", "createdAt", "updatedAt"],
  model: ["id", "modelCode", "platformModelCode", "modelName", "description", "status", "createdAt", "updatedAt"],
  serviceAssignment: ["id", "locationId", "catalogItemId", "enabled", "effectiveFrom", "effectiveTo", "status", "createdAt", "updatedAt"],
  service: ["id", "code", "itemType", "name", "description", "status", "createdAt", "updatedAt"],
  price: ["id", "catalogItemId", "scopeType", "partnerId", "locationId", "price", "effectiveFrom", "effectiveTo", "status", "reason", "requestedBy", "createdAt", "reviewedBy", "reviewedAt", "reviewReason"],
  hours: ["id", "locationId", "dayOfWeek", "opensAt", "closesAt", "isClosed", "effectiveFrom", "effectiveTo", "status", "createdAt", "updatedAt"],
  bay: ["id", "locationId", "zoneId", "bayCode", "bayName", "bayType", "washModelId", "machineId", "status", "createdAt", "updatedAt"],
  qcTemplate: ["id", "platformModelCode", "checkCode", "checkName", "stage", "sequence", "required", "acceptanceCriteria", "status", "createdAt", "updatedAt"],
} as const;

type Row = Record<string, unknown>;
type Kind = keyof typeof launchFingerprintColumns;

const signed = (kind: Kind, row: Row) => Object.fromEntries(launchFingerprintColumns[kind].map((column) => [column, row[column]]));
const signedAll = (kind: Kind, rows: Row[]) => rows.map((row) => signed(kind, row));

export type LaunchConfiguration = {
  profile: Row;
  tasks: Row[];
  models: Array<{ assignment: Row; model: Row }>;
  services: Array<{ assignment: Row; catalog: Row }>;
  prices: Row[];
  hours: Row[];
  bays: Row[];
  /** These three are already selected column by column. */
  methods: Row[];
  staff: Row[];
  workflows: Row[];
  qcTemplates: Row[];
};

/** The hash of a station's configuration. Facts that did not exist when older approvals were given go into `extras`. */
export function launchFingerprint(input: LaunchConfiguration, extras: Record<string, unknown> = {}) {
  return createHash("sha256").update(JSON.stringify({
    profile: signed("profile", input.profile),
    tasks: signedAll("task", input.tasks),
    models: input.models.map((row) => ({ assignment: signed("modelAssignment", row.assignment), model: signed("model", row.model) })),
    services: input.services.map((row) => ({ assignment: signed("serviceAssignment", row.assignment), catalog: signed("service", row.catalog) })),
    prices: signedAll("price", input.prices),
    hours: signedAll("hours", input.hours),
    bays: signedAll("bay", input.bays),
    methods: input.methods,
    staff: input.staff,
    workflows: input.workflows,
    qcTemplates: signedAll("qcTemplate", input.qcTemplates),
    ...extras,
  })).digest("hex");
}
