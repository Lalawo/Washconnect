import { eq, inArray } from "drizzle-orm";
import {
  appUsersTable,
  auditLogsTable,
  db,
  locationOperatingHoursTable,
  locationPaymentMethodsTable,
  locationServiceAssignmentsTable,
  locationsTable,
  locationWashModelsTable,
  partnerPaymentMethodsTable,
  paymentMethodsTable,
  platformWashModelsTable,
  rolesTable,
  serviceCatalogItemsTable,
  servicePriceRecordsTable,
  siteDevelopmentTasksTable,
  siteWashModelVehicleTypesTable,
  userDataScopesTable,
  userRoleAssignmentsTable,
  vehicleTypesTable,
  washModelQcTemplatesTable,
  washModelsTable,
  washModelVehicleTypesTable,
  washModelWorkflowTemplatesTable,
} from "@workspace/db";
import { standardLaunchChecklist } from "../../src/lib/siteDevelopmentPolicy";
import { siteCanOperate, siteLaunchState } from "../../src/lib/siteLaunchApproval";

/**
 * Brings an existing test site to a reviewed, approved launch so that the
 * operations rules (check-in, orders) can be exercised. The site keeps its own
 * wash model and bays: the model is attached to a test-only platform model
 * without bay or device requirements. Returns a cleanup function that removes
 * everything it added (call it before deleting the site).
 */
export async function makeSiteLaunchReady(input: {
  locationId: string;
  partnerId: string;
  washModelId: string;
  actorUserId: string;
  runId: string;
}) {
  const code = `OPS_LAUNCH_${input.runId.replace(/[^A-Za-z0-9]/g, "").slice(0, 20).toUpperCase()}`;
  const today = new Date().toISOString().slice(0, 10);
  const created = {
    catalogIds: [] as string[],
    priceIds: [] as string[],
    assignmentIds: [] as string[],
    taskIds: [] as string[],
    hourIds: [] as string[],
    userIds: [] as string[],
    partnerMethodIds: [] as string[],
    locationMethodIds: [] as string[],
    workflowIds: [] as string[],
    qcIds: [] as string[],
  };

  await db.update(locationsTable).set({
    googleMapsUrl: "https://maps.google.com/?q=10.77,106.70",
    contactName: "Operations test contact",
    contactPhone: "0900000000",
    status: "active",
  }).where(eq(locationsTable.id, input.locationId));

  // Test-only platform model; vehicle support, workflow QC step and QC template.
  await db.insert(platformWashModelsTable).values({ modelCode: code, modelName: "Operations launch test model" }).onConflictDoNothing();
  await db.update(washModelsTable).set({ platformModelCode: code }).where(eq(washModelsTable.id, input.washModelId));
  const vehicleTypes = (await db.select({ typeCode: vehicleTypesTable.typeCode }).from(vehicleTypesTable)
    .where(eq(vehicleTypesTable.status, "active"))).map((row) => row.typeCode);
  if (vehicleTypes.length) {
    await db.insert(washModelVehicleTypesTable).values(vehicleTypes.map((vehicleTypeCode) => ({
      platformModelCode: code, vehicleTypeCode, isSupported: true, status: "active",
    }))).onConflictDoNothing();
  }
  const [workflow] = await db.insert(washModelWorkflowTemplatesTable).values({
    platformModelCode: code, stepCode: "QC_CHECK", stepName: "Kiểm tra chất lượng", sequence: 1,
  }).returning({ id: washModelWorkflowTemplatesTable.id });
  created.workflowIds.push(workflow!.id);
  const [qc] = await db.insert(washModelQcTemplatesTable).values({
    platformModelCode: code, checkCode: "OPS_QC", checkName: "Thân xe sạch", stage: "handover", sequence: 1,
  }).returning({ id: washModelQcTemplatesTable.id });
  created.qcIds.push(qc!.id);

  const assignments = await db.select({ id: locationWashModelsTable.id }).from(locationWashModelsTable)
    .where(eq(locationWashModelsTable.locationId, input.locationId));
  created.assignmentIds.push(...assignments.map((row) => row.id));
  if (assignments.length && vehicleTypes.length) {
    await db.insert(siteWashModelVehicleTypesTable).values(assignments.flatMap((assignment) =>
      vehicleTypes.map((vehicleTypeCode) => ({ assignmentId: assignment.id, vehicleTypeCode })))).onConflictDoNothing();
  }

  // Launch checklist, all completed.
  const tasks = await db.insert(siteDevelopmentTasksTable).values(standardLaunchChecklist.map((item, index) => ({
    partnerId: input.partnerId, locationId: input.locationId, taskType: "launch_checklist",
    code: item.code, title: item.title, status: "completed", required: true, sortOrder: index,
    completionNote: "Kiểm thử tích hợp",
  }))).returning({ id: siteDevelopmentTasksTable.id });
  created.taskIds.push(...tasks.map((row) => row.id));

  // Seven days of opening hours (the days the site does not have yet).
  const existingDays = new Set((await db.select({ day: locationOperatingHoursTable.dayOfWeek }).from(locationOperatingHoursTable)
    .where(eq(locationOperatingHoursTable.locationId, input.locationId))).map((row) => row.day));
  const missingDays = Array.from({ length: 7 }, (_, day) => day).filter((day) => !existingDays.has(day));
  if (missingDays.length) {
    const hours = await db.insert(locationOperatingHoursTable).values(missingDays.map((dayOfWeek) => ({
      locationId: input.locationId, dayOfWeek, opensAt: "08:00", closesAt: "18:00", effectiveFrom: "2020-01-01",
    }))).returning({ id: locationOperatingHoursTable.id });
    created.hourIds.push(...hours.map((row) => row.id));
  }

  // One offered service with an approved site price.
  const [catalog] = await db.insert(serviceCatalogItemsTable).values({
    code: `${code}-SVC`, name: "Operations launch test service", itemType: "service",
  }).returning({ id: serviceCatalogItemsTable.id });
  created.catalogIds.push(catalog!.id);
  await db.insert(locationServiceAssignmentsTable).values({ locationId: input.locationId, catalogItemId: catalog!.id, effectiveFrom: "2020-01-01" });
  const [price] = await db.insert(servicePriceRecordsTable).values({
    catalogItemId: catalog!.id, scopeType: "location", locationId: input.locationId, price: "50000",
    effectiveFrom: "2020-01-01", status: "approved", reason: "Integration test", requestedBy: input.actorUserId,
  }).returning({ id: servicePriceRecordsTable.id });
  created.priceIds.push(price!.id);

  // Cash enabled for the partner and the site.
  const [cash] = await db.select({ id: paymentMethodsTable.id }).from(paymentMethodsTable).where(eq(paymentMethodsTable.methodCode, "cash")).limit(1);
  if (cash) {
    const partnerMethods = await db.insert(partnerPaymentMethodsTable).values({ partnerId: input.partnerId, methodId: cash.id, enabled: true })
      .onConflictDoNothing().returning({ id: partnerPaymentMethodsTable.id });
    created.partnerMethodIds.push(...partnerMethods.map((row) => row.id));
    const locationMethods = await db.insert(locationPaymentMethodsTable).values({ locationId: input.locationId, methodId: cash.id, enabled: true })
      .onConflictDoNothing().returning({ id: locationPaymentMethodsTable.id });
    created.locationMethodIds.push(...locationMethods.map((row) => row.id));
  }

  // A station manager assigned to the site.
  const [manager] = await db.insert(appUsersTable).values({
    clerkUserId: `ops-launch-manager:${input.runId}`, email: `ops-launch-${input.runId}@example.test`,
    displayName: "Quản lý trạm kiểm thử", status: "active",
  }).returning({ id: appUsersTable.id });
  created.userIds.push(manager!.id);
  const [managerRole] = await db.select({ id: rolesTable.id }).from(rolesTable).where(eq(rolesTable.roleCode, "location_manager")).limit(1);
  if (managerRole) await db.insert(userRoleAssignmentsTable).values({ userId: manager!.id, roleId: managerRole.id });
  await db.insert(userDataScopesTable).values({ userId: manager!.id, scopeType: "LOCATION", scopeId: input.locationId, accessLevel: "MANAGE" });

  // Approve the launch against the configuration as it now stands.
  const state = await siteLaunchState(input.locationId);
  if (!state?.ready) {
    throw new Error(`Test site is not launch-ready: ${JSON.stringify(state?.checks.filter((check) => !check.passed))}`);
  }
  await db.insert(auditLogsTable).values({
    userId: input.actorUserId, portalType: "super_admin", partnerId: input.partnerId, locationId: input.locationId,
    module: "site_development", entityType: "site_launch", entityId: input.locationId, action: "approved",
    beforeData: { status: state.status }, afterData: { note: "Integration test approval", fingerprint: state.fingerprint, checks: state.checks },
  });
  if (!(await siteCanOperate(input.locationId))) throw new Error("Test site still cannot operate after approval.");

  return async function cleanup() {
    await db.delete(auditLogsTable).where(eq(auditLogsTable.entityId, input.locationId));
    if (created.assignmentIds.length) {
      await db.delete(siteWashModelVehicleTypesTable).where(inArray(siteWashModelVehicleTypesTable.assignmentId, created.assignmentIds));
    }
    await db.delete(servicePriceRecordsTable).where(inArray(servicePriceRecordsTable.id, created.priceIds));
    await db.delete(locationServiceAssignmentsTable).where(eq(locationServiceAssignmentsTable.locationId, input.locationId));
    if (created.catalogIds.length) await db.delete(serviceCatalogItemsTable).where(inArray(serviceCatalogItemsTable.id, created.catalogIds));
    if (created.taskIds.length) await db.delete(siteDevelopmentTasksTable).where(inArray(siteDevelopmentTasksTable.id, created.taskIds));
    if (created.hourIds.length) await db.delete(locationOperatingHoursTable).where(inArray(locationOperatingHoursTable.id, created.hourIds));
    if (created.locationMethodIds.length) await db.delete(locationPaymentMethodsTable).where(inArray(locationPaymentMethodsTable.id, created.locationMethodIds));
    if (created.partnerMethodIds.length) await db.delete(partnerPaymentMethodsTable).where(inArray(partnerPaymentMethodsTable.id, created.partnerMethodIds));
    if (created.userIds.length) {
      await db.delete(userDataScopesTable).where(inArray(userDataScopesTable.userId, created.userIds));
      await db.delete(userRoleAssignmentsTable).where(inArray(userRoleAssignmentsTable.userId, created.userIds));
      await db.delete(appUsersTable).where(inArray(appUsersTable.id, created.userIds));
    }
    if (created.qcIds.length) await db.delete(washModelQcTemplatesTable).where(inArray(washModelQcTemplatesTable.id, created.qcIds));
    if (created.workflowIds.length) await db.delete(washModelWorkflowTemplatesTable).where(inArray(washModelWorkflowTemplatesTable.id, created.workflowIds));
    await db.update(washModelsTable).set({ platformModelCode: null }).where(eq(washModelsTable.id, input.washModelId));
    await db.delete(washModelVehicleTypesTable).where(eq(washModelVehicleTypesTable.platformModelCode, code));
    await db.delete(platformWashModelsTable).where(eq(platformWashModelsTable.modelCode, code));
  };
}
