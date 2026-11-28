import { createHash } from "node:crypto";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { and, asc, desc, eq, inArray, isNull, lte, gte, or } from "drizzle-orm";
import {
  db, appUsersTable, auditLogsTable, locationsTable, siteDevelopmentTasksTable,
  locationWashModelsTable, washModelsTable, locationServiceAssignmentsTable,
  serviceCatalogItemsTable, servicePriceRecordsTable, locationOperatingHoursTable,
  locationBaysTable, locationPaymentMethodsTable, paymentMethodsTable,
  partnerPaymentMethodsTable, userDataScopesTable, washModelWorkflowTemplatesTable,
  devicesTable, washModelQcTemplatesTable,
  userRoleAssignmentsTable, rolesTable, platformWashModelsTable,
} from "@workspace/db";
import { standardLaunchChecklist } from "./siteDevelopmentPolicy";

type Reader = Pick<typeof db, "select">;
const date = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());
const effective = (table: { effectiveFrom: AnyPgColumn; effectiveTo: AnyPgColumn }) =>
  and(lte(table.effectiveFrom, date()), or(isNull(table.effectiveTo), gte(table.effectiveTo, date())));

export async function siteLaunchState(locationId: string, reader: Reader = db) {
  const [location] = await reader.select().from(locationsTable).where(eq(locationsTable.id, locationId));
  if (!location) return null;
  const [tasks, models, services, prices, hours, bays, methods, staff, history] = await Promise.all([
    reader.select().from(siteDevelopmentTasksTable).where(and(
      eq(siteDevelopmentTasksTable.locationId, locationId),
      eq(siteDevelopmentTasksTable.taskType, "launch_checklist"),
    )).orderBy(asc(siteDevelopmentTasksTable.id)),
    reader.select({ assignment: locationWashModelsTable, model: washModelsTable }).from(locationWashModelsTable)
      .innerJoin(washModelsTable, eq(washModelsTable.id, locationWashModelsTable.washModelId))
      .innerJoin(platformWashModelsTable, eq(platformWashModelsTable.modelCode, washModelsTable.platformModelCode))
      .where(and(eq(locationWashModelsTable.locationId, locationId), eq(locationWashModelsTable.enabled, true),
        eq(locationWashModelsTable.status, "active"), eq(washModelsTable.status, "active"),
        eq(platformWashModelsTable.status, "active"),
        inArray(locationWashModelsTable.assignmentStatus, ["active", "approved"]), effective(locationWashModelsTable)))
      .orderBy(asc(locationWashModelsTable.id)),
    reader.select({ assignment: locationServiceAssignmentsTable, catalog: serviceCatalogItemsTable }).from(locationServiceAssignmentsTable)
      .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, locationServiceAssignmentsTable.catalogItemId))
      .where(and(eq(locationServiceAssignmentsTable.locationId, locationId), eq(locationServiceAssignmentsTable.enabled, true),
        eq(locationServiceAssignmentsTable.status, "active"), eq(serviceCatalogItemsTable.status, "active"),
        effective(locationServiceAssignmentsTable))).orderBy(asc(locationServiceAssignmentsTable.id)),
    reader.select().from(servicePriceRecordsTable).where(and(
      eq(servicePriceRecordsTable.status, "approved"), effective(servicePriceRecordsTable),
      inArray(servicePriceRecordsTable.catalogItemId,
        reader.select({ catalogItemId: locationServiceAssignmentsTable.catalogItemId })
          .from(locationServiceAssignmentsTable)
          .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, locationServiceAssignmentsTable.catalogItemId))
          .where(and(eq(locationServiceAssignmentsTable.locationId, locationId),
            eq(locationServiceAssignmentsTable.enabled, true), eq(locationServiceAssignmentsTable.status, "active"),
            eq(serviceCatalogItemsTable.status, "active"), eq(serviceCatalogItemsTable.itemType, "service"),
            effective(locationServiceAssignmentsTable)))),
      or(eq(servicePriceRecordsTable.locationId, locationId),
        location.partnerId ? and(eq(servicePriceRecordsTable.scopeType, "partner"), eq(servicePriceRecordsTable.partnerId, location.partnerId)) : undefined,
        eq(servicePriceRecordsTable.scopeType, "platform")),
    )).orderBy(asc(servicePriceRecordsTable.id)),
    reader.select().from(locationOperatingHoursTable).where(and(eq(locationOperatingHoursTable.locationId, locationId),
      eq(locationOperatingHoursTable.status, "active"), effective(locationOperatingHoursTable))).orderBy(asc(locationOperatingHoursTable.id)),
    reader.select().from(locationBaysTable).where(and(eq(locationBaysTable.locationId, locationId),
      eq(locationBaysTable.status, "active"))).orderBy(asc(locationBaysTable.id)),
    reader.select({ id: locationPaymentMethodsTable.id, method: paymentMethodsTable.methodCode })
      .from(locationPaymentMethodsTable)
      .innerJoin(paymentMethodsTable, eq(paymentMethodsTable.id, locationPaymentMethodsTable.methodId))
      .innerJoin(partnerPaymentMethodsTable, and(eq(partnerPaymentMethodsTable.methodId, paymentMethodsTable.id),
        location.partnerId ? eq(partnerPaymentMethodsTable.partnerId, location.partnerId) : eq(partnerPaymentMethodsTable.partnerId, locationId)))
      .where(and(eq(locationPaymentMethodsTable.locationId, locationId), eq(locationPaymentMethodsTable.enabled, true),
        eq(partnerPaymentMethodsTable.enabled, true), eq(paymentMethodsTable.status, "active")))
      .orderBy(asc(locationPaymentMethodsTable.id)),
    reader.select({ id: userDataScopesTable.id, userId: appUsersTable.id, roleId: rolesTable.id,
      assignmentId: userRoleAssignmentsTable.id }).from(userDataScopesTable)
      .innerJoin(appUsersTable, eq(appUsersTable.id, userDataScopesTable.userId))
      .innerJoin(userRoleAssignmentsTable, eq(userRoleAssignmentsTable.userId, appUsersTable.id))
      .innerJoin(rolesTable, eq(rolesTable.id, userRoleAssignmentsTable.roleId))
      .where(and(eq(userDataScopesTable.scopeType, "LOCATION"), eq(userDataScopesTable.scopeId, locationId),
        eq(userDataScopesTable.status, "active"), eq(appUsersTable.status, "active"),
        eq(userRoleAssignmentsTable.status, "active"), eq(rolesTable.status, "active"),
        inArray(rolesTable.roleCode, ["location_manager", "cashier", "staff", "technician"]),
        lte(userRoleAssignmentsTable.effectiveFrom, new Date()),
        or(isNull(userRoleAssignmentsTable.effectiveTo), gte(userRoleAssignmentsTable.effectiveTo, new Date())),
        lte(userDataScopesTable.effectiveFrom, new Date()),
        or(isNull(userDataScopesTable.effectiveTo), gte(userDataScopesTable.effectiveTo, new Date()))))
      .orderBy(asc(userDataScopesTable.id), asc(userRoleAssignmentsTable.id)),
    reader.select({ event: auditLogsTable, actorName: appUsersTable.displayName }).from(auditLogsTable)
      .leftJoin(appUsersTable, eq(appUsersTable.id, auditLogsTable.userId))
      .where(and(eq(auditLogsTable.entityType, "site_launch"), eq(auditLogsTable.entityId, locationId)))
      .orderBy(desc(auditLogsTable.createdAt), desc(auditLogsTable.id)),
  ]);
  const modelCodes = models.map(row => row.model.platformModelCode).filter((code): code is string => Boolean(code));
  const workflows = modelCodes.length ? await reader.select().from(washModelWorkflowTemplatesTable)
    .where(and(inArray(washModelWorkflowTemplatesTable.platformModelCode, modelCodes),
      eq(washModelWorkflowTemplatesTable.status, "active"))).orderBy(asc(washModelWorkflowTemplatesTable.id)) : [];
  const qcTemplates = modelCodes.length ? await reader.select().from(washModelQcTemplatesTable)
    .where(and(inArray(washModelQcTemplatesTable.platformModelCode, modelCodes),
      eq(washModelQcTemplatesTable.status, "active"))).orderBy(asc(washModelQcTemplatesTable.id)) : [];
  const devices = location.legacyBranchId ? await reader.select({
    id: devicesTable.id, status: devicesTable.status, lastOnline: devicesTable.lastOnline,
  }).from(devicesTable).where(eq(devicesTable.branchId, location.legacyBranchId)).orderBy(asc(devicesTable.id)) : [];
  const serviceItems = services.filter(row => row.catalog.itemType === "service");
  // Only the winning effective price of each offered service affects this site's operation.
  // A platform/partner record overridden by a site price is not a reviewed dependency.
  const priceRank = { location: 3, partner: 2, platform: 1 } as const;
  const appliedPrices = serviceItems.flatMap(service => {
    const candidates = prices.filter(price => price.catalogItemId === service.catalog.id).sort((left, right) =>
      (priceRank[right.scopeType as keyof typeof priceRank] ?? 0) - (priceRank[left.scopeType as keyof typeof priceRank] ?? 0)
      || right.effectiveFrom.localeCompare(left.effectiveFrom)
      || right.id.localeCompare(left.id));
    return candidates[0] ? [candidates[0]] : [];
  });
  const complete = (code: string) => tasks.some(task => task.code === code && task.status === "completed");
  const checks = [
    { code: "master", title: "Hồ sơ trạm", passed: Boolean(location.partnerId && location.address.trim() && location.googleMapsUrl.trim()
      && location.contactName.trim() && location.contactPhone.trim() && location.legacyBranchId), detail: "Đối tác, địa chỉ, Google Maps, liên hệ và chi nhánh vận hành." },
    { code: "checklist", title: "Checklist bắt buộc", passed: standardLaunchChecklist.every(item => complete(item.code))
      && tasks.filter(task => task.required).every(task => task.status === "completed"), detail: "Hoàn tất tất cả mục chuẩn và các mục bổ sung bắt buộc; hủy mục không được tính là hoàn tất." },
    { code: "models", title: "Wash Models", passed: models.length > 0, detail: `${models.length} mô hình đã được duyệt và còn hiệu lực.` },
    { code: "services", title: "Dịch vụ", passed: serviceItems.length > 0, detail: `${serviceItems.length} dịch vụ đang được gán, còn hiệu lực.` },
    { code: "pricing", title: "Giá đã duyệt", passed: serviceItems.length > 0 && serviceItems.every(service =>
      appliedPrices.some(price => price.catalogItemId === service.catalog.id)), detail: "Mỗi dịch vụ có giá đã duyệt ở cấp trạm, đối tác hoặc nền tảng." },
    { code: "payment", title: "Thanh toán", passed: methods.length > 0 && complete("payment_methods"), detail: `${methods.length} phương thức bật đồng thời ở nền tảng, đối tác và trạm; cần xác nhận chạy thử.` },
    { code: "hours", title: "Giờ hoạt động", passed: new Set(hours.map(hour => hour.dayOfWeek)).size === 7 && hours.some(hour => !hour.isClosed),
      detail: "Đủ lịch 7 ngày và có ít nhất một ngày mở cửa." },
    { code: "staff", title: "Nhân sự", passed: staff.length > 0 && complete("staff_readiness"), detail: `${staff.length} phân công địa điểm còn hiệu lực, có tài khoản hoạt động.` },
    { code: "equipment", title: "Khoang & thiết bị", passed: bays.length > 0 && models.every(model => bays.some(bay =>
      bay.washModelId === model.model.id &&
      (model.model.platformModelCode === "SELF_WASH" ? bay.bayType === "SELF_SERVICE_BAY" : bay.bayType === "AUTOMATIC_BAY")))
      && bays.every(bay =>
      !["AUTOMATIC_BAY", "SELF_SERVICE_BAY"].includes(bay.bayType) || devices.some(device => device.id === bay.machineId && device.status === "online")),
      detail: "Mỗi mô hình có khoang đúng loại; khoang tự động/tự phục vụ phải có máy online tại chi nhánh." },
    { code: "qc", title: "Quy trình & QC", passed: modelCodes.length === models.length && models.length > 0
      && modelCodes.every(code => workflows.some(step => step.platformModelCode === code && /qc|quality/i.test(`${step.stepCode} ${step.stepName}`)))
      && modelCodes.every(code => qcTemplates.some(template => template.platformModelCode === code))
      && complete("wash_workflow_qc"), detail: "Mỗi mô hình có bước QC trong quy trình đang hoạt động và đã xác nhận chạy thử." },
    { code: "connectivity", title: "Kết nối", passed: Boolean(location.legacyBranchId) && complete("platform_connectivity")
      && tasks.some(task => task.code === "platform_connectivity" && task.completionNote.trim().length >= 3),
      detail: "Đã nối chi nhánh server và có ghi chú kết quả kiểm tra kết nối." },
  ];
  // Review the complete master profile, including legal/premises and coordinates.
  // Activation itself and bookkeeping timestamps must not invalidate the signature.
  const { status: _status, createdAt: _createdAt, updatedAt: _updatedAt, ...reviewedProfile } = location;
  const fingerprint = createHash("sha256").update(JSON.stringify({
    profile: reviewedProfile,
    tasks, models, services, prices: appliedPrices, hours, bays, methods, staff, workflows, qcTemplates,
  })).digest("hex");
  const latest = history[0]?.event;
  const action = latest?.action;
  const status = action === "approved" ? "approved" : action === "submitted" ? "submitted" : action === "returned" ? "returned" : "not_submitted";
  const ready = checks.every(check => check.passed);
  return {
    locationId, status, ready, fingerprint,
    approvalValid: status === "approved" && ready && latest?.afterData?.fingerprint === fingerprint,
    checks,
    history: history.map(({ event, actorName }) => ({
      id: event.id, action: event.action, note: String(event.afterData?.note ?? ""), actorName, createdAt: event.createdAt,
    })),
  };
}

export async function siteCanOperate(locationId: string, reader: Reader = db) {
  const [location] = await reader.select({ status: locationsTable.status }).from(locationsTable).where(eq(locationsTable.id, locationId));
  if (location?.status !== "active") return false;
  return (await siteLaunchState(locationId, reader))?.approvalValid === true;
}
