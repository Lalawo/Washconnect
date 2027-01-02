import { Router, type IRouter } from "express";
import { and, asc, desc, eq, gt, inArray, isNull, lte, or } from "drizzle-orm";
import {
  AssignLocationStaffBody,
  AssignLocationStaffParams,
  AssignLocationStaffResponse,
  ApplySiteConfigurationTemplateBody,
  GetLocationStaffParams,
  GetLocationStaffResponse,
  RemoveLocationStaffParams,
  RemoveLocationStaffResponse,
  ApplySiteConfigurationTemplateParams,
  ApplySiteConfigurationTemplateResponse,
  CreateSiteConfigurationTemplateBody,
  GetLocationWashModelVehicleTypesParams,
  GetLocationWashModelVehicleTypesResponse,
  GetSiteSetupProgressParams,
  GetSiteSetupProgressResponse,
  ListSiteConfigurationTemplatesResponse,
  PreviewSiteConfigurationTemplateParams,
  PreviewSiteConfigurationTemplateResponse,
  UpdateLocationWashModelVehicleTypesBody,
  UpdateLocationWashModelVehicleTypesParams,
  UpdateLocationWashModelVehicleTypesResponse,
  UpdateSiteSetupProgressBody,
  UpdateSiteSetupProgressParams,
  UpdateSiteSetupProgressResponse,
} from "@workspace/api-zod";
import {
  db,
  appUsersTable,
  auditLogsTable,
  locationBaysTable,
  locationLanesTable,
  locationOperatingHoursTable,
  locationServiceAssignmentsTable,
  locationWashModelsTable,
  locationZonesTable,
  locationsTable,
  rolesTable,
  platformWashModelsTable,
  serviceCatalogItemsTable,
  siteConfigurationTemplateApplicationsTable,
  siteConfigurationTemplatesTable,
  sitePackageAssignmentsTable,
  siteSetupProgressTable,
  siteWashModelVehicleTypesTable,
  userDataScopesTable,
  userRoleAssignmentsTable,
  vehicleTypesTable,
  washModelVehicleTypesTable,
  washModelsTable,
  type SiteConfigurationTemplateSnapshot,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { incompatibleMessage, incompatibleServices } from "../lib/serviceCompatibility";
import { modelRightMessage, serviceRightMessage, unauthorizedModels, unauthorizedServices } from "../lib/partnerRights";
import { siteLaunchState } from "../lib/siteLaunchApproval";
import { canManageLocation, recordTenancyAudit } from "./tenancy";

const router: IRouter = Router();
class IncompatibleTemplateError extends Error {
  constructor(message: string, readonly code = "SERVICE_INCOMPATIBLE") { super(message); }
}
type SiteScope = { id: string; partnerId: string | null; brandId: string | null };
const locationStaffRoleCodes = ["location_manager", "receptionist", "cashier", "technician"] as const;
function localDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const setupStepDefinitions = [
  { key: "site_master", label: "Hồ sơ trạm", tab: "site", checkCodes: ["master"] },
  { key: "wash_models_vehicle_types", label: "Wash Model & loại xe", tab: "models", checkCodes: ["models", "vehicle_types"] },
  { key: "services_programs", label: "Dịch vụ & chương trình", tab: "services", checkCodes: ["services"] },
  { key: "pricing", label: "Bảng giá", tab: "pricing", checkCodes: ["pricing"] },
  { key: "payments", label: "Thanh toán", tab: "payments", checkCodes: ["payment"] },
  { key: "bays_equipment", label: "Khoang & thiết bị", tab: "bays", checkCodes: ["equipment"] },
  { key: "operating_hours", label: "Giờ hoạt động", tab: "hours", checkCodes: ["hours"] },
  { key: "staff", label: "Nhân sự", tab: "staff", checkCodes: ["staff"] },
  { key: "workflow_connectivity", label: "Quy trình, ANPR & an toàn", tab: "launch", checkCodes: ["qc", "connectivity", "anpr", "safety"] },
  { key: "launch_approval", label: "Checklist & phê duyệt", tab: "launch", checkCodes: ["checklist"] },
] as const;

async function manageableSite(context: AccessContext, locationId: string): Promise<SiteScope | null> {
  const [site] = await db.select({
    id: locationsTable.id,
    partnerId: locationsTable.partnerId,
    brandId: locationsTable.brandId,
  }).from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
  if (!site || !await canManageLocation(context, site)) return null;
  return site;
}

async function locationStaffData(context: AccessContext, site: SiteScope) {
  const now = new Date();
  const [staff, roleOptions, candidateRows] = await Promise.all([
    db.select({
      userId: appUsersTable.id,
      name: appUsersTable.displayName,
      email: appUsersTable.email,
      roleCode: rolesTable.roleCode,
      roleName: rolesTable.roleName,
      scopeId: userDataScopesTable.scopeId,
      assignedAt: userDataScopesTable.createdAt,
    }).from(userDataScopesTable)
      .innerJoin(appUsersTable, eq(appUsersTable.id, userDataScopesTable.userId))
      .innerJoin(userRoleAssignmentsTable, eq(userRoleAssignmentsTable.userId, appUsersTable.id))
      .innerJoin(rolesTable, eq(rolesTable.id, userRoleAssignmentsTable.roleId))
      .where(and(
        eq(userDataScopesTable.scopeType, "LOCATION"),
        eq(userDataScopesTable.scopeId, site.id),
        eq(userDataScopesTable.status, "active"),
        lte(userDataScopesTable.effectiveFrom, now),
        or(isNull(userDataScopesTable.effectiveTo), gt(userDataScopesTable.effectiveTo, now)),
        eq(userRoleAssignmentsTable.status, "active"),
        lte(userRoleAssignmentsTable.effectiveFrom, now),
        or(isNull(userRoleAssignmentsTable.effectiveTo), gt(userRoleAssignmentsTable.effectiveTo, now)),
        eq(rolesTable.scopeType, "LOCATION"),
        eq(rolesTable.portalType, "staff"),
        eq(rolesTable.status, "active"),
        eq(appUsersTable.status, "active"),
        inArray(rolesTable.roleCode, [...locationStaffRoleCodes]),
      ))
      .orderBy(asc(appUsersTable.displayName), asc(rolesTable.roleName)),
    db.select({
      roleCode: rolesTable.roleCode,
      roleName: rolesTable.roleName,
    }).from(rolesTable).where(and(
      eq(rolesTable.scopeType, "LOCATION"),
      eq(rolesTable.portalType, "staff"),
      eq(rolesTable.status, "active"),
      inArray(rolesTable.roleCode, [...locationStaffRoleCodes]),
    )).orderBy(asc(rolesTable.roleName)),
    context.isPlatformAdmin
      ? db.select({
        id: appUsersTable.id,
        name: appUsersTable.displayName,
        email: appUsersTable.email,
      }).from(appUsersTable)
        .where(eq(appUsersTable.status, "active"))
        .orderBy(asc(appUsersTable.displayName), asc(appUsersTable.email))
      : site.partnerId
        ? db.select({
          id: appUsersTable.id,
          name: appUsersTable.displayName,
          email: appUsersTable.email,
        }).from(appUsersTable)
          .innerJoin(userDataScopesTable, eq(userDataScopesTable.userId, appUsersTable.id))
          .where(and(
            eq(appUsersTable.status, "active"),
            eq(userDataScopesTable.scopeType, "PARTNER"),
            eq(userDataScopesTable.scopeId, site.partnerId),
            eq(userDataScopesTable.status, "active"),
            lte(userDataScopesTable.effectiveFrom, now),
            or(isNull(userDataScopesTable.effectiveTo), gt(userDataScopesTable.effectiveTo, now)),
          ))
          .orderBy(asc(appUsersTable.displayName), asc(appUsersTable.email))
        : Promise.resolve([]),
  ]);
  const uniqueCandidates = [...new Map(candidateRows.map((user) => [user.id, user])).values()];
  return GetLocationStaffResponse.parse({
    locationId: site.id,
    staff: staff.map((row) => ({
      ...row,
      scopeId: row.scopeId ?? site.id,
    })),
    availableUsers: uniqueCandidates,
    roleOptions,
  });
}

async function setupProgress(locationId: string) {
  const [stored, launch, packageAssignments] = await Promise.all([
    db.select().from(siteSetupProgressTable)
      .where(eq(siteSetupProgressTable.locationId, locationId)).limit(1),
    siteLaunchState(locationId),
    db.select({ id: sitePackageAssignmentsTable.id })
      .from(sitePackageAssignmentsTable)
      .where(and(
        eq(sitePackageAssignmentsTable.locationId, locationId),
        inArray(sitePackageAssignmentsTable.status, ["approved", "active"]),
      )),
  ]);
  if (!launch) return null;
  const checkByCode = new Map(launch.checks.map((item) => [item.code, item]));
  const currentStep = stored[0]?.currentStep ?? 1;
  const steps = setupStepDefinitions.map((definition, index) => {
    const checks = definition.checkCodes.map((code) => checkByCode.get(code)).filter(Boolean);
    const passed = definition.key === "launch_approval"
      ? launch.approvalValid
      : checks.length > 0 && checks.every((item) => item!.passed);
    const missing = checks.filter((item) => !item!.passed).map((item) => item!.detail);
    const status = passed
      ? "complete"
      : index + 1 === currentStep
        ? "in_progress"
        : index + 1 < currentStep
          ? "blocked"
          : "pending";
    let summary = passed
      ? checks.map((item) => item!.detail).join(" ")
      : missing.join(" ");
    if (definition.key === "services_programs") {
      summary = `${summary} ${packageAssignments.length} gói đang được gán (không bắt buộc để mở trạm).`.trim();
    }
    if (definition.key === "launch_approval" && launch.approvalValid) {
      summary = "Checklist đạt yêu cầu và cấu hình đã được duyệt.";
    } else if (definition.key === "launch_approval" && launch.ready) {
      summary = "Đã đủ điều kiện kiểm tra; cần hoàn tất gửi duyệt và phê duyệt mở trạm.";
    } else if (definition.key === "launch_approval") {
      summary = launch.checks.filter((item) => !item.passed).map((item) => item.detail).join(" ");
    }
    return {
      step: index + 1,
      key: definition.key,
      label: definition.label,
      status,
      summary,
      href: `/location-setup?locationId=${encodeURIComponent(locationId)}&tab=${definition.tab}`,
    };
  });
  return GetSiteSetupProgressResponse.parse({
    locationId,
    currentStep,
    completionPercent: Math.round((steps.filter((step) => step.status === "complete").length / steps.length) * 100),
    steps,
    updatedAt: stored[0]?.updatedAt ?? null,
  });
}

async function loadVehicleTypeAssignments(locationId: string) {
  const models = await db.select({
    assignmentId: locationWashModelsTable.id,
    washModelId: washModelsTable.id,
    modelCode: washModelsTable.modelCode,
    modelName: washModelsTable.modelName,
    platformModelCode: washModelsTable.platformModelCode,
  }).from(locationWashModelsTable)
    .innerJoin(washModelsTable, eq(washModelsTable.id, locationWashModelsTable.washModelId))
    .where(and(
      eq(locationWashModelsTable.locationId, locationId),
      eq(locationWashModelsTable.enabled, true),
      eq(locationWashModelsTable.status, "active"),
      inArray(locationWashModelsTable.assignmentStatus, ["active", "approved"]),
      eq(washModelsTable.status, "active"),
    ))
    .orderBy(asc(washModelsTable.modelName));

  const assignmentIds = models.map((item) => item.assignmentId);
  const modelsById = new Map<string, (typeof models)[number][]>();
  for (const model of models) {
    const grouped = modelsById.get(model.washModelId) ?? [];
    grouped.push(model);
    modelsById.set(model.washModelId, grouped);
  }
  const modelCodes = [...new Set(models.flatMap((item) => item.platformModelCode ? [item.platformModelCode] : []))];
  const supported: Array<{ platformModelCode: string; typeCode: string; typeName: string }> = modelCodes.length
      ? await db.select({
        platformModelCode: washModelVehicleTypesTable.platformModelCode,
        typeCode: vehicleTypesTable.typeCode,
        typeName: vehicleTypesTable.typeName,
      }).from(washModelVehicleTypesTable)
        .innerJoin(vehicleTypesTable, eq(vehicleTypesTable.typeCode, washModelVehicleTypesTable.vehicleTypeCode))
        .where(and(
          inArray(washModelVehicleTypesTable.platformModelCode, modelCodes),
          eq(washModelVehicleTypesTable.isSupported, true),
          eq(washModelVehicleTypesTable.status, "active"),
          eq(vehicleTypesTable.status, "active"),
        ))
        .orderBy(asc(vehicleTypesTable.typeName))
      : [];
  const assigned: Array<{ assignmentId: string; vehicleTypeCode: string }> = assignmentIds.length
      ? await db.select({
        assignmentId: siteWashModelVehicleTypesTable.assignmentId,
        vehicleTypeCode: siteWashModelVehicleTypesTable.vehicleTypeCode,
      }).from(siteWashModelVehicleTypesTable)
        .where(and(
          inArray(siteWashModelVehicleTypesTable.assignmentId, assignmentIds),
          eq(siteWashModelVehicleTypesTable.status, "active"),
        ))
      : [];
  return GetLocationWashModelVehicleTypesResponse.parse({
    locationId,
    models: [...modelsById.entries()].map(([washModelId, assignments]) => {
      const model = assignments[0]!;
      const assignmentIdsForModel = new Set(assignments.map((item) => item.assignmentId));
      return {
        washModelId,
        modelCode: model.modelCode,
        modelName: model.modelName,
        supportedVehicleTypes: supported
          .filter((type) => type.platformModelCode === model.platformModelCode)
          .map(({ typeCode, typeName }) => ({ typeCode, typeName })),
        assignedVehicleTypeCodes: [...new Set(assigned
          .filter((type) => assignmentIdsForModel.has(type.assignmentId))
          .map((type) => type.vehicleTypeCode))],
      };
    }),
  });
}

async function readTemplateSnapshot(locationId: string): Promise<SiteConfigurationTemplateSnapshot> {
  const today = localDate();
  const [models, hours, zones, lanes, services] = await Promise.all([
    db.select({
      modelCode: washModelsTable.modelCode,
      assignmentId: locationWashModelsTable.id,
      enabled: locationWashModelsTable.enabled,
      effectiveFrom: locationWashModelsTable.effectiveFrom,
      effectiveTo: locationWashModelsTable.effectiveTo,
      status: locationWashModelsTable.status,
      assignmentStatus: locationWashModelsTable.assignmentStatus,
    }).from(locationWashModelsTable)
      .innerJoin(washModelsTable, eq(washModelsTable.id, locationWashModelsTable.washModelId))
      .innerJoin(platformWashModelsTable, and(
        eq(platformWashModelsTable.modelCode, washModelsTable.platformModelCode),
        eq(platformWashModelsTable.status, "active"),
      ))
      .where(and(
        eq(locationWashModelsTable.locationId, locationId),
        eq(washModelsTable.status, "active"),
      ))
      .orderBy(asc(locationWashModelsTable.effectiveFrom), asc(washModelsTable.modelCode)),
    db.select().from(locationOperatingHoursTable)
      .where(and(eq(locationOperatingHoursTable.locationId, locationId), eq(locationOperatingHoursTable.status, "active")))
      .orderBy(asc(locationOperatingHoursTable.dayOfWeek), asc(locationOperatingHoursTable.effectiveFrom)),
    db.select().from(locationZonesTable)
      .where(and(eq(locationZonesTable.locationId, locationId), eq(locationZonesTable.status, "active")))
      .orderBy(asc(locationZonesTable.zoneCode)),
    db.select().from(locationLanesTable)
      .where(and(eq(locationLanesTable.locationId, locationId), eq(locationLanesTable.status, "active")))
      .orderBy(asc(locationLanesTable.laneCode)),
    db.select({
      catalogCode: serviceCatalogItemsTable.code,
      enabled: locationServiceAssignmentsTable.enabled,
      effectiveFrom: locationServiceAssignmentsTable.effectiveFrom,
      effectiveTo: locationServiceAssignmentsTable.effectiveTo,
      status: locationServiceAssignmentsTable.status,
    }).from(locationServiceAssignmentsTable)
      .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, locationServiceAssignmentsTable.catalogItemId))
      .where(and(
        eq(locationServiceAssignmentsTable.locationId, locationId),
        eq(locationServiceAssignmentsTable.enabled, true),
        eq(locationServiceAssignmentsTable.status, "active"),
        eq(serviceCatalogItemsTable.status, "active"),
      ))
      .orderBy(asc(locationServiceAssignmentsTable.effectiveFrom), asc(serviceCatalogItemsTable.code)),
  ]);

  const currentByModelCode = new Map<string, (typeof models)[number]>();
  for (const model of models) {
    if (
      !model.enabled ||
      model.status !== "active" ||
      !["active", "approved"].includes(model.assignmentStatus) ||
      model.effectiveFrom > today ||
      (model.effectiveTo && model.effectiveTo < today)
    ) continue;
    const current = currentByModelCode.get(model.modelCode);
    if (!current || model.effectiveFrom > current.effectiveFrom) currentByModelCode.set(model.modelCode, model);
  }
  const assignments = [...currentByModelCode.values()];
  const activeAssignmentIds = assignments.map((model) => model.assignmentId);
  const vehicleAssignments: Array<{ assignmentId: string; vehicleTypeCode: string }> = activeAssignmentIds.length
      ? await db.select({
        assignmentId: siteWashModelVehicleTypesTable.assignmentId,
        vehicleTypeCode: siteWashModelVehicleTypesTable.vehicleTypeCode,
      }).from(siteWashModelVehicleTypesTable)
        .innerJoin(vehicleTypesTable, eq(vehicleTypesTable.typeCode, siteWashModelVehicleTypesTable.vehicleTypeCode))
        .where(and(
          inArray(siteWashModelVehicleTypesTable.assignmentId, activeAssignmentIds),
          eq(siteWashModelVehicleTypesTable.status, "active"),
          eq(vehicleTypesTable.status, "active"),
        ))
      : [];
  const bays = await db.select({
      zoneCode: locationZonesTable.zoneCode,
      bayCode: locationBaysTable.bayCode,
      bayName: locationBaysTable.bayName,
      bayType: locationBaysTable.bayType,
      modelCode: washModelsTable.modelCode,
      status: locationBaysTable.status,
    }).from(locationBaysTable)
      .innerJoin(locationZonesTable, and(
        eq(locationZonesTable.id, locationBaysTable.zoneId),
        eq(locationZonesTable.locationId, locationBaysTable.locationId),
      ))
      .leftJoin(washModelsTable, eq(washModelsTable.id, locationBaysTable.washModelId))
      .where(and(
        eq(locationBaysTable.locationId, locationId),
        eq(locationBaysTable.status, "active"),
      ))
      .orderBy(asc(locationBaysTable.bayCode));
  const assignedModelCodes = new Set(assignments.map((model) => model.modelCode));
  const modelVehicleTypes = assignments.flatMap((model) => {
    const vehicleTypeCodes = vehicleAssignments
      .filter((assignment) => assignment.assignmentId === model.assignmentId)
      .map((assignment) => assignment.vehicleTypeCode);
    return vehicleTypeCodes.length ? [{ modelCode: model.modelCode, vehicleTypeCodes }] : [];
  });
  const currentHoursByDay = new Map<number, (typeof hours)[number]>();
  for (const hour of hours) {
    if (hour.effectiveFrom > today || (hour.effectiveTo && hour.effectiveTo < today)) continue;
    const current = currentHoursByDay.get(hour.dayOfWeek);
    if (!current || hour.effectiveFrom > current.effectiveFrom) currentHoursByDay.set(hour.dayOfWeek, hour);
  }
  const currentServicesByCode = new Map<string, (typeof services)[number]>();
  for (const service of services) {
    if (service.effectiveFrom > today || (service.effectiveTo && service.effectiveTo < today)) continue;
    const current = currentServicesByCode.get(service.catalogCode);
    if (!current || service.effectiveFrom > current.effectiveFrom) currentServicesByCode.set(service.catalogCode, service);
  }

  return {
    washModels: assignments.map((model) => ({
      modelCode: model.modelCode,
      enabled: model.enabled,
      effectiveFrom: today,
      effectiveTo: null,
      status: model.status as "active" | "suspended",
    })),
    modelVehicleTypes,
    operatingHours: [...currentHoursByDay.values()].map((item) => ({
      dayOfWeek: item.dayOfWeek,
      opensAt: item.opensAt?.slice(0, 5) ?? null,
      closesAt: item.closesAt?.slice(0, 5) ?? null,
      isClosed: item.isClosed,
      effectiveFrom: today,
      effectiveTo: null,
      status: item.status as "active" | "suspended",
    })),
    zones: zones.map((item) => ({
      zoneCode: item.zoneCode,
      zoneName: item.zoneName,
      zoneType: item.zoneType,
      status: item.status as "active" | "suspended",
    })),
    lanes: lanes.map((item) => ({
      laneCode: item.laneCode,
      laneName: item.laneName,
      direction: item.direction as "entry" | "exit" | "both",
      status: item.status as "active" | "suspended" | "maintenance",
    })),
    bays: bays.map((item) => ({
      zoneCode: item.zoneCode,
      bayCode: item.bayCode,
      bayName: item.bayName,
      bayType: item.bayType as SiteConfigurationTemplateSnapshot["bays"][number]["bayType"],
      washModelCode: item.modelCode && assignedModelCodes.has(item.modelCode)
        ? item.modelCode
        : null,
      status: item.status as "active" | "suspended" | "maintenance",
    })),
    serviceAssignments: [...currentServicesByCode.values()].map((item) => ({
      catalogCode: item.catalogCode,
      enabled: item.enabled,
      effectiveFrom: today,
      effectiveTo: null,
      status: item.status as "active" | "suspended",
    })),
  };
}

function templateSections(configuration: SiteConfigurationTemplateSnapshot) {
  return [
    ...(configuration.washModels.length ? ["wash_models"] : []),
    ...(configuration.modelVehicleTypes.length ? ["vehicle_types"] : []),
    ...(configuration.operatingHours.length ? ["operating_hours"] : []),
    ...(configuration.zones.length ? ["zones"] : []),
    ...(configuration.lanes.length ? ["lanes"] : []),
    ...(configuration.bays.length ? ["bays_without_hardware_binding"] : []),
    ...(configuration.serviceAssignments.length ? ["services"] : []),
  ];
}

async function templateById(templateId: string) {
  const [template] = await db.select().from(siteConfigurationTemplatesTable)
    .where(and(
      eq(siteConfigurationTemplatesTable.id, templateId),
      eq(siteConfigurationTemplatesTable.status, "active"),
    ))
    .limit(1);
  return template ?? null;
}

router.get(
  "/v1/tenancy/locations/:locationId/setup-progress",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const params = GetSiteSetupProgressParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      if (!await manageableSite(context, params.data.locationId)) {
        res.status(404).json({ error: "Site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const result = await setupProgress(params.data.locationId);
      if (!result) {
        res.status(404).json({ error: "Site not found.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/v1/tenancy/locations/:locationId/setup-progress",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateSiteSetupProgressParams.safeParse(req.params);
      const parsed = UpdateSiteSetupProgressBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({ error: params.success ? parsed.error?.message ?? "Invalid setup progress." : params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      if (!await manageableSite(context, params.data.locationId)) {
        res.status(404).json({ error: "Site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      await db.insert(siteSetupProgressTable).values({
        locationId: params.data.locationId,
        currentStep: parsed.data.currentStep,
        updatedBy: context.user.id,
      }).onConflictDoUpdate({
        target: siteSetupProgressTable.locationId,
        set: {
          currentStep: parsed.data.currentStep,
          updatedBy: context.user.id,
          updatedAt: new Date(),
        },
      });
      await recordTenancyAudit(context, "update", "site_setup_progress", params.data.locationId, {
        currentStep: parsed.data.currentStep,
      });
      const result = await setupProgress(params.data.locationId);
      if (!result) {
        res.status(404).json({ error: "Site not found.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      res.json(UpdateSiteSetupProgressResponse.parse(result));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/locations/:locationId/staff",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const params = GetLocationStaffParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const site = await manageableSite(context, params.data.locationId);
      if (!site) {
        res.status(404).json({ error: "Site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      res.json(await locationStaffData(context, site));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/locations/:locationId/staff",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = AssignLocationStaffParams.safeParse(req.params);
      const body = AssignLocationStaffBody.safeParse(req.body);
      if (!params.success || !body.success) {
        res.status(400).json({ error: params.success ? body.error?.message ?? "Invalid staff assignment." : params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const site = await manageableSite(context, params.data.locationId);
      if (!site) {
        res.status(404).json({ error: "Site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const [targetUser, role] = await Promise.all([
        db.select({ id: appUsersTable.id }).from(appUsersTable)
          .where(and(eq(appUsersTable.id, body.data.userId), eq(appUsersTable.status, "active"))).limit(1),
        db.select({ id: rolesTable.id, roleCode: rolesTable.roleCode, roleName: rolesTable.roleName })
          .from(rolesTable).where(and(
            eq(rolesTable.roleCode, body.data.roleCode),
            eq(rolesTable.scopeType, "LOCATION"),
            eq(rolesTable.portalType, "staff"),
            eq(rolesTable.status, "active"),
          )).limit(1),
      ]);
      if (!targetUser[0] || !role[0]) {
        res.status(404).json({ error: "Active user or operational role not found.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      if (!context.isPlatformAdmin) {
        const [partnerScope] = site.partnerId
          ? await db.select({ id: userDataScopesTable.id }).from(userDataScopesTable).where(and(
            eq(userDataScopesTable.userId, body.data.userId),
            eq(userDataScopesTable.scopeType, "PARTNER"),
            eq(userDataScopesTable.scopeId, site.partnerId),
            eq(userDataScopesTable.status, "active"),
            lte(userDataScopesTable.effectiveFrom, new Date()),
            or(isNull(userDataScopesTable.effectiveTo), gt(userDataScopesTable.effectiveTo, new Date())),
          )).limit(1)
          : [];
        if (!partnerScope) {
          res.status(403).json({ error: "You can assign only users already scoped to your partner." });
          return;
        }
      }

      const now = new Date();
      await db.transaction(async (tx) => {
        const [existingRoleAssignment] = await tx.select({ id: userRoleAssignmentsTable.id })
          .from(userRoleAssignmentsTable).where(and(
            eq(userRoleAssignmentsTable.userId, body.data.userId),
            eq(userRoleAssignmentsTable.roleId, role[0]!.id),
            eq(userRoleAssignmentsTable.status, "active"),
            lte(userRoleAssignmentsTable.effectiveFrom, now),
            or(isNull(userRoleAssignmentsTable.effectiveTo), gt(userRoleAssignmentsTable.effectiveTo, now)),
          )).limit(1);
        if (!existingRoleAssignment) {
          await tx.insert(userRoleAssignmentsTable).values({
            userId: body.data.userId,
            roleId: role[0]!.id,
            status: "active",
            createdBy: context.user.id,
          });
        }
        const [existingScope] = await tx.select({ id: userDataScopesTable.id })
          .from(userDataScopesTable).where(and(
            eq(userDataScopesTable.userId, body.data.userId),
            eq(userDataScopesTable.scopeType, "LOCATION"),
            eq(userDataScopesTable.scopeId, site.id),
          )).limit(1);
        if (existingScope) {
          await tx.update(userDataScopesTable).set({
            accessLevel: "MANAGE",
            effectiveFrom: now,
            effectiveTo: null,
            status: "active",
          }).where(eq(userDataScopesTable.id, existingScope.id));
        } else {
          await tx.insert(userDataScopesTable).values({
            userId: body.data.userId,
            scopeType: "LOCATION",
            scopeId: site.id,
            accessLevel: "MANAGE",
            status: "active",
            effectiveFrom: now,
          });
        }
      });
      await recordTenancyAudit(context, "assign", "location_staff", site.id, {
        userId: body.data.userId,
        roleCode: role[0]!.roleCode,
        roleName: role[0]!.roleName,
      });
      res.json(AssignLocationStaffResponse.parse(await locationStaffData(context, site)));
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/v1/tenancy/locations/:locationId/staff/:userId",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = RemoveLocationStaffParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const site = await manageableSite(context, params.data.locationId);
      if (!site) {
        res.status(404).json({ error: "Site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const [scope] = await db.select({ id: userDataScopesTable.id }).from(userDataScopesTable).where(and(
        eq(userDataScopesTable.userId, params.data.userId),
        eq(userDataScopesTable.scopeType, "LOCATION"),
        eq(userDataScopesTable.scopeId, site.id),
        eq(userDataScopesTable.status, "active"),
      )).limit(1);
      if (!scope) {
        res.status(404).json({ error: "Staff assignment not found.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const now = new Date();
      await db.update(userDataScopesTable).set({
        status: "suspended",
        effectiveTo: now,
      }).where(eq(userDataScopesTable.id, scope.id));
      await recordTenancyAudit(context, "remove", "location_staff", site.id, {
        userId: params.data.userId,
      });
      res.json(RemoveLocationStaffResponse.parse(await locationStaffData(context, site)));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/locations/:locationId/model-vehicle-types",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const params = GetLocationWashModelVehicleTypesParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      if (!await manageableSite(context, params.data.locationId)) {
        res.status(404).json({ error: "Site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      res.json(await loadVehicleTypeAssignments(params.data.locationId));
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/v1/tenancy/locations/:locationId/model-vehicle-types",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateLocationWashModelVehicleTypesParams.safeParse(req.params);
      const parsed = UpdateLocationWashModelVehicleTypesBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({ error: params.success ? parsed.error?.message ?? "Invalid vehicle type assignments." : params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      if (!await manageableSite(context, params.data.locationId)) {
        res.status(404).json({ error: "Site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const assignmentKeys = parsed.data.assignments.map((item) => item.washModelId);
      if (new Set(assignmentKeys).size !== assignmentKeys.length) {
        res.status(400).json({ error: "A Wash Model can only appear once in the assignment form." });
        return;
      }
      const requestedModelIds = [...new Set(assignmentKeys)];
      const activeAssignments = requestedModelIds.length
        ? await db.select({
          id: locationWashModelsTable.id,
          washModelId: locationWashModelsTable.washModelId,
          platformModelCode: washModelsTable.platformModelCode,
        }).from(locationWashModelsTable)
          .innerJoin(washModelsTable, eq(washModelsTable.id, locationWashModelsTable.washModelId))
          .where(and(
            eq(locationWashModelsTable.locationId, params.data.locationId),
            inArray(locationWashModelsTable.washModelId, requestedModelIds),
            eq(locationWashModelsTable.enabled, true),
            eq(locationWashModelsTable.status, "active"),
            inArray(locationWashModelsTable.assignmentStatus, ["active", "approved"]),
            eq(washModelsTable.status, "active"),
          ))
        : [];
      if (activeAssignments.length !== requestedModelIds.length) {
        res.status(400).json({ error: "Vehicle types can only be assigned to active Wash Models at this site." });
        return;
      }
      const supportedCodesByModel = new Map<string, Set<string>>();
      const platformCodes = [...new Set(activeAssignments.flatMap((item) => item.platformModelCode ? [item.platformModelCode] : []))];
      const supportedTypes = platformCodes.length
        ? await db.select({
          platformModelCode: washModelVehicleTypesTable.platformModelCode,
          vehicleTypeCode: washModelVehicleTypesTable.vehicleTypeCode,
        }).from(washModelVehicleTypesTable)
          .innerJoin(vehicleTypesTable, eq(vehicleTypesTable.typeCode, washModelVehicleTypesTable.vehicleTypeCode))
          .where(and(
            inArray(washModelVehicleTypesTable.platformModelCode, platformCodes),
            eq(washModelVehicleTypesTable.status, "active"),
            eq(washModelVehicleTypesTable.isSupported, true),
            eq(vehicleTypesTable.status, "active"),
          ))
        : [];
      for (const assignment of activeAssignments) {
        if (!assignment.platformModelCode) {
          res.status(400).json({ error: "A selected Wash Model has no platform model mapping." });
          return;
        }
        supportedCodesByModel.set(assignment.washModelId, new Set(
          supportedTypes
            .filter((type) => type.platformModelCode === assignment.platformModelCode)
            .map((type) => type.vehicleTypeCode),
        ));
      }
      for (const assignment of parsed.data.assignments) {
        const allowedCodes = supportedCodesByModel.get(assignment.washModelId) ?? new Set();
        if (assignment.vehicleTypeCodes.some((code) => !allowedCodes.has(code))) {
          res.status(400).json({ error: "A selected vehicle type is not supported by its Wash Model." });
          return;
        }
        if (new Set(assignment.vehicleTypeCodes).size !== assignment.vehicleTypeCodes.length) {
          res.status(400).json({ error: "Vehicle type codes must be unique for each Wash Model." });
          return;
        }
      }
      await db.transaction(async (tx) => {
        const assignmentIds = activeAssignments.map((item) => item.id);
        if (assignmentIds.length) {
          await tx.update(siteWashModelVehicleTypesTable)
            .set({ status: "suspended", updatedAt: new Date() })
            .where(and(
              inArray(siteWashModelVehicleTypesTable.assignmentId, assignmentIds),
              eq(siteWashModelVehicleTypesTable.status, "active"),
            ));
        }
        for (const assignment of parsed.data.assignments) {
          const matchingAssignments = activeAssignments.filter((item) => item.washModelId === assignment.washModelId);
          for (const siteAssignment of matchingAssignments) {
            for (const vehicleTypeCode of assignment.vehicleTypeCodes) {
              await tx.insert(siteWashModelVehicleTypesTable).values({
                assignmentId: siteAssignment.id,
                vehicleTypeCode,
                status: "active",
                approvedBy: context.isPlatformAdmin ? context.user.id : null,
                approvedAt: context.isPlatformAdmin ? new Date() : null,
              }).onConflictDoUpdate({
                target: [siteWashModelVehicleTypesTable.assignmentId, siteWashModelVehicleTypesTable.vehicleTypeCode],
                set: {
                  status: "active",
                  approvedBy: context.isPlatformAdmin ? context.user.id : null,
                  approvedAt: context.isPlatformAdmin ? new Date() : null,
                  updatedAt: new Date(),
                },
              });
            }
          }
        }
      });
      await recordTenancyAudit(context, "update", "site_wash_model_vehicle_types", params.data.locationId, {
        modelsUpdated: parsed.data.assignments.length,
        vehicleTypeAssignments: parsed.data.assignments.reduce((total, item) => total + item.vehicleTypeCodes.length, 0),
      });
      res.json(UpdateLocationWashModelVehicleTypesResponse.parse(await loadVehicleTypeAssignments(params.data.locationId)));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/site-configuration-templates",
  requirePermission("tenancy.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const templates = await db.select().from(siteConfigurationTemplatesTable)
        .where(eq(siteConfigurationTemplatesTable.status, "active"))
        .orderBy(asc(siteConfigurationTemplatesTable.templateCode), desc(siteConfigurationTemplatesTable.version));
      res.json(ListSiteConfigurationTemplatesResponse.parse(templates.map((template) => ({
        id: template.id,
        templateCode: template.templateCode,
        version: template.version,
        name: template.name,
        description: template.description,
        sections: templateSections(template.configuration),
        status: template.status,
        createdAt: template.createdAt,
      }))));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/site-configuration-templates",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateSiteConfigurationTemplateBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const sourceSite = await manageableSite(context, parsed.data.sourceLocationId);
      if (!sourceSite) {
        res.status(404).json({ error: "Source site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const templateCode = parsed.data.templateCode.trim().toUpperCase();
      const snapshot = await readTemplateSnapshot(sourceSite.id);
      if (!templateSections(snapshot).length) {
        res.status(400).json({ error: "Save at least one Wash Model, schedule, layout, or service assignment before creating a template." });
        return;
      }
      const [previous] = await db.select({ version: siteConfigurationTemplatesTable.version })
        .from(siteConfigurationTemplatesTable)
        .where(eq(siteConfigurationTemplatesTable.templateCode, templateCode))
        .orderBy(desc(siteConfigurationTemplatesTable.version))
        .limit(1);
      const [created] = await db.insert(siteConfigurationTemplatesTable).values({
        templateCode,
        version: (previous?.version ?? 0) + 1,
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() ?? "",
        configuration: snapshot,
        createdBy: context.user.id,
      }).returning();
      await recordTenancyAudit(context, "create", "site_configuration_template", created.id, {
        templateCode: created.templateCode,
        version: created.version,
        sections: templateSections(snapshot),
      });
      const [templateResponse] = ListSiteConfigurationTemplatesResponse.parse([{
        id: created.id,
        templateCode: created.templateCode,
        version: created.version,
        name: created.name,
        description: created.description,
        sections: templateSections(snapshot),
        status: created.status,
        createdAt: created.createdAt,
      }]);
      res.status(201).json(templateResponse);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/locations/:locationId/site-configuration-templates/:templateId",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const params = PreviewSiteConfigurationTemplateParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      if (!await manageableSite(context, params.data.locationId)) {
        res.status(404).json({ error: "Site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const template = await templateById(params.data.templateId);
      if (!template) {
        res.status(404).json({ error: "Template not found.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const [hours, zones, lanes, bays, services, modelAssignments] = await Promise.all([
        db.select({ id: locationOperatingHoursTable.id }).from(locationOperatingHoursTable)
          .where(eq(locationOperatingHoursTable.locationId, params.data.locationId)),
        db.select({ id: locationZonesTable.id }).from(locationZonesTable)
          .where(eq(locationZonesTable.locationId, params.data.locationId)),
        db.select({ id: locationLanesTable.id }).from(locationLanesTable)
          .where(eq(locationLanesTable.locationId, params.data.locationId)),
        db.select({ id: locationBaysTable.id }).from(locationBaysTable)
          .where(eq(locationBaysTable.locationId, params.data.locationId)),
        db.select({ id: locationServiceAssignmentsTable.id }).from(locationServiceAssignmentsTable)
          .where(eq(locationServiceAssignmentsTable.locationId, params.data.locationId)),
        db.select({ id: locationWashModelsTable.id }).from(locationWashModelsTable)
          .where(eq(locationWashModelsTable.locationId, params.data.locationId)),
      ]);
      const hasExistingConfiguration = Boolean(hours.length || zones.length || lanes.length || bays.length || services.length || modelAssignments.length);
      const canApply = !hours.length && !zones.length && !lanes.length && !bays.length && !services.length;
      const warning = canApply
        ? "Mẫu sẽ bổ sung lịch, layout và dịch vụ. Wash Model hiện có được giữ; loại xe của cùng model sẽ đồng bộ theo mẫu. Không sao chép giá, thanh toán, phần cứng, khách hàng, xe, giao dịch hoặc dữ liệu ANPR."
        : "Trạm đã có lịch, layout hoặc dịch vụ. Không thể áp dụng an toàn vì thao tác có thể ghi đè cấu hình hiện hữu.";
      res.json(PreviewSiteConfigurationTemplateResponse.parse({
        locationId: params.data.locationId,
        templateId: template.id,
        templateCode: template.templateCode,
        name: template.name,
        version: template.version,
        sections: templateSections(template.configuration),
        hasExistingConfiguration,
        canApply,
        warning,
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/locations/:locationId/site-configuration-templates/:templateId",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = ApplySiteConfigurationTemplateParams.safeParse(req.params);
      const parsed = ApplySiteConfigurationTemplateBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({ error: params.success ? parsed.error?.message ?? "Invalid template application." : params.error.message });
        return;
      }
      if (!parsed.data.confirmApplication) {
        res.status(400).json({ error: "Confirm the template application before saving." });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const site = await manageableSite(context, params.data.locationId);
      if (!site) {
        res.status(404).json({ error: "Site not found in the current scope.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const template = await templateById(params.data.templateId);
      if (!template) {
        res.status(404).json({ error: "Template not found.", code: "RESOURCE_NOT_FOUND" });
        return;
      }
      const configuration = template.configuration;
      const configuredModelCodes = new Set(configuration.washModels.map((model) => model.modelCode));
      if (
        configuration.modelVehicleTypes.some((item) => !configuredModelCodes.has(item.modelCode)) ||
        configuration.bays.some((bay) => bay.washModelCode && !configuredModelCodes.has(bay.washModelCode))
      ) {
        res.status(400).json({ error: "The template contains vehicle or bay settings without a matching Wash Model assignment." });
        return;
      }
      const [hours, zones, lanes, bays, services] = await Promise.all([
        db.select({ id: locationOperatingHoursTable.id }).from(locationOperatingHoursTable)
          .where(eq(locationOperatingHoursTable.locationId, site.id)),
        db.select({ id: locationZonesTable.id }).from(locationZonesTable)
          .where(eq(locationZonesTable.locationId, site.id)),
        db.select({ id: locationLanesTable.id }).from(locationLanesTable)
          .where(eq(locationLanesTable.locationId, site.id)),
        db.select({ id: locationBaysTable.id }).from(locationBaysTable)
          .where(eq(locationBaysTable.locationId, site.id)),
        db.select({ id: locationServiceAssignmentsTable.id }).from(locationServiceAssignmentsTable)
          .where(eq(locationServiceAssignmentsTable.locationId, site.id)),
      ]);
      if (hours.length || zones.length || lanes.length || bays.length || services.length) {
        res.status(409).json({ error: "Site configuration already exists. Use the setup screens to edit it instead of applying a template over it.", code: "TEMPLATE_WOULD_OVERWRITE" });
        return;
      }

      const modelCodes = [...new Set([
        ...configuration.washModels.map((model) => model.modelCode),
        ...configuration.bays.flatMap((bay) => bay.washModelCode ? [bay.washModelCode] : []),
        ...configuration.modelVehicleTypes.map((item) => item.modelCode),
      ])];
      const catalogCodes = [...new Set(configuration.serviceAssignments.map((item) => item.catalogCode))];
      const [models, catalogs, existingModels] = await Promise.all([
        modelCodes.length
          ? db.select({
            id: washModelsTable.id,
            modelCode: washModelsTable.modelCode,
            platformModelCode: washModelsTable.platformModelCode,
          }).from(washModelsTable)
            .innerJoin(platformWashModelsTable, and(
              eq(platformWashModelsTable.modelCode, washModelsTable.platformModelCode),
              eq(platformWashModelsTable.status, "active"),
            ))
            .where(and(inArray(washModelsTable.modelCode, modelCodes), eq(washModelsTable.status, "active")))
          : [],
        catalogCodes.length
          ? db.select().from(serviceCatalogItemsTable)
            .where(and(inArray(serviceCatalogItemsTable.code, catalogCodes), eq(serviceCatalogItemsTable.status, "active")))
          : [],
        db.select({
          assignment: locationWashModelsTable,
          modelCode: washModelsTable.modelCode,
        }).from(locationWashModelsTable)
          .innerJoin(washModelsTable, eq(washModelsTable.id, locationWashModelsTable.washModelId))
          .where(eq(locationWashModelsTable.locationId, site.id)),
      ]);
      if (models.length !== modelCodes.length || catalogs.length !== catalogCodes.length) {
        res.status(400).json({ error: "The template refers to a suspended or unavailable Wash Model or service catalog item." });
        return;
      }
      const modelByCode = new Map(models.map((model) => [model.modelCode, model]));
      const platformCodes = [...new Set(models.flatMap((model) => model.platformModelCode ? [model.platformModelCode] : []))];
      const platformVehicleTypes = platformCodes.length
        ? await db.select({
          platformModelCode: washModelVehicleTypesTable.platformModelCode,
          vehicleTypeCode: washModelVehicleTypesTable.vehicleTypeCode,
        }).from(washModelVehicleTypesTable)
          .innerJoin(vehicleTypesTable, eq(vehicleTypesTable.typeCode, washModelVehicleTypesTable.vehicleTypeCode))
          .where(and(
            inArray(washModelVehicleTypesTable.platformModelCode, platformCodes),
            eq(washModelVehicleTypesTable.status, "active"),
            eq(washModelVehicleTypesTable.isSupported, true),
            eq(vehicleTypesTable.status, "active"),
          ))
        : [];
      for (const item of configuration.modelVehicleTypes) {
        const model = modelByCode.get(item.modelCode);
        const supportedCodes = new Set(platformVehicleTypes
          .filter((type) => type.platformModelCode === model?.platformModelCode)
          .map((type) => type.vehicleTypeCode));
        if (!model?.platformModelCode || item.vehicleTypeCodes.some((code) => !supportedCodes.has(code))) {
          res.status(400).json({ error: `The vehicle types in the template are no longer supported by model ${item.modelCode}.` });
          return;
        }
      }
      const modelIdsByCode = new Map(models.map((model) => [model.modelCode, model.id]));
      const catalogByCode = new Map(catalogs.map((catalog) => [catalog.code, catalog]));
      const appliedAt = new Date();
      const today = localDate();
      await db.transaction(async (tx) => {
        const assignmentIdByCode = new Map<string, string>();
        for (const model of configuration.washModels) {
          const candidates = existingModels.filter((item) => item.modelCode === model.modelCode);
          const current = candidates
            .filter((item) => item.assignment.enabled &&
              item.assignment.status === "active" &&
              ["active", "approved"].includes(item.assignment.assignmentStatus) &&
              item.assignment.effectiveFrom <= today &&
              (!item.assignment.effectiveTo || item.assignment.effectiveTo >= today))
            .sort((left, right) => right.assignment.effectiveFrom.localeCompare(left.assignment.effectiveFrom))[0]?.assignment
            ?? candidates.find((item) => item.assignment.effectiveFrom === model.effectiveFrom)?.assignment;
          let assignmentId = current?.id;
          if (current) {
            if (
              !current.enabled ||
              current.status !== "active" ||
              (current.assignmentStatus !== "active" && current.assignmentStatus !== "approved")
            ) {
              throw new Error(`Wash Model ${model.modelCode} already has an inactive or pending assignment and cannot be copied.`);
            }
          } else {
            const washModelId = modelIdsByCode.get(model.modelCode);
            if (!washModelId) throw new Error(`Wash Model ${model.modelCode} is unavailable.`);
            const [created] = await tx.insert(locationWashModelsTable).values({
              locationId: site.id,
              washModelId,
              enabled: model.enabled,
              effectiveFrom: model.effectiveFrom,
              effectiveTo: model.effectiveTo,
              status: model.status,
              assignmentStatus: "active",
              createdBy: context.user.id,
            }).returning({ id: locationWashModelsTable.id });
            assignmentId = created.id;
          }
          if (assignmentId) assignmentIdByCode.set(model.modelCode, assignmentId);
        }
        for (const modelType of configuration.modelVehicleTypes) {
          const assignmentId = assignmentIdByCode.get(modelType.modelCode);
          if (!assignmentId) continue;
          for (const vehicleTypeCode of modelType.vehicleTypeCodes) {
            await tx.insert(siteWashModelVehicleTypesTable).values({
              assignmentId,
              vehicleTypeCode,
              status: "active",
              approvedBy: context.isPlatformAdmin ? context.user.id : null,
              approvedAt: context.isPlatformAdmin ? appliedAt : null,
            }).onConflictDoUpdate({
              target: [siteWashModelVehicleTypesTable.assignmentId, siteWashModelVehicleTypesTable.vehicleTypeCode],
              set: { status: "active", approvedBy: context.isPlatformAdmin ? context.user.id : null, approvedAt: context.isPlatformAdmin ? appliedAt : null, updatedAt: appliedAt },
            });
          }
        }
        for (const hour of configuration.operatingHours) {
          await tx.insert(locationOperatingHoursTable).values({
            locationId: site.id,
            dayOfWeek: hour.dayOfWeek,
            opensAt: hour.opensAt,
            closesAt: hour.closesAt,
            isClosed: hour.isClosed,
            effectiveFrom: hour.effectiveFrom,
            effectiveTo: hour.effectiveTo,
            status: hour.status,
          });
        }
        const zoneIdByCode = new Map<string, string>();
        for (const zone of configuration.zones) {
          const [created] = await tx.insert(locationZonesTable).values({
            locationId: site.id,
            zoneCode: zone.zoneCode,
            zoneName: zone.zoneName,
            zoneType: zone.zoneType,
            status: zone.status,
          }).returning({ id: locationZonesTable.id });
          zoneIdByCode.set(zone.zoneCode, created.id);
        }
        for (const lane of configuration.lanes) {
          await tx.insert(locationLanesTable).values({
            locationId: site.id,
            laneCode: lane.laneCode,
            laneName: lane.laneName,
            direction: lane.direction,
            status: lane.status,
          });
        }
        for (const bay of configuration.bays) {
          const zoneId = zoneIdByCode.get(bay.zoneCode);
          if (!zoneId) throw new Error(`Zone ${bay.zoneCode} is missing from the template.`);
          await tx.insert(locationBaysTable).values({
            locationId: site.id,
            zoneId,
            bayCode: bay.bayCode,
            bayName: bay.bayName,
            bayType: bay.bayType,
            washModelId: bay.washModelCode ? modelIdsByCode.get(bay.washModelCode) ?? null : null,
            machineId: null,
            status: bay.status,
          });
        }
        for (const service of configuration.serviceAssignments) {
          const catalog = catalogByCode.get(service.catalogCode);
          if (!catalog) throw new Error(`Service ${service.catalogCode} is unavailable.`);
          await tx.insert(locationServiceAssignmentsTable).values({
            locationId: site.id,
            catalogItemId: catalog.id,
            enabled: service.enabled,
            effectiveFrom: service.effectiveFrom,
            effectiveTo: service.effectiveTo,
            status: service.status,
          });
        }
        const services = configuration.serviceAssignments.filter((item) => item.enabled && catalogByCode.get(item.catalogCode)?.itemType === "service")
          .map((item) => catalogByCode.get(item.catalogCode)!);
        const refused = (await incompatibleServices(tx, [{ locationId: site.id, serviceIds: services.map((item) => item.id) }])).get(site.id);
        if (refused) throw new IncompatibleTemplateError(incompatibleMessage(services.filter((item) => refused.includes(item.id)).map((item) => item.name)));
        const serviceRights = await unauthorizedServices(tx, site, services.map((item) => item.id));
        if (serviceRights.length) throw new IncompatibleTemplateError(serviceRightMessage(services.filter((item) => serviceRights.includes(item.id)).map((item) => item.name)), "PARTNER_SERVICE_NOT_AUTHORIZED");
        const newModels = configuration.washModels.filter((model) => model.enabled && !existingModels.some((item) => item.modelCode === model.modelCode && item.assignment.enabled))
          .flatMap((model) => modelIdsByCode.get(model.modelCode) ?? []);
        const modelRights = await unauthorizedModels(tx, site, newModels);
        if (modelRights.length) throw new IncompatibleTemplateError(modelRightMessage(modelRights.map((model) => model.name)), "PARTNER_MODEL_NOT_AUTHORIZED");
        await tx.insert(siteConfigurationTemplateApplicationsTable).values({
          templateId: template.id,
          locationId: site.id,
          appliedBy: context.user.id,
        });
        await tx.insert(auditLogsTable).values({
          userId: context.user.id,
          portalType: context.isPlatformAdmin ? "super_admin" : "partner",
          action: "apply_template",
          module: "tenancy",
          entityType: "site_configuration_template",
          entityId: template.id,
          beforeData: null,
          afterData: {
            locationId: site.id,
            templateCode: template.templateCode,
            version: template.version,
            sections: templateSections(configuration),
          },
        });
      });
      res.json(ApplySiteConfigurationTemplateResponse.parse({
        locationId: site.id,
        templateId: template.id,
        templateCode: template.templateCode,
        version: template.version,
        appliedSections: templateSections(configuration),
        appliedAt,
      }));
    } catch (error) {
      if (error instanceof IncompatibleTemplateError) {
        res.status(409).json({ error: error.message, code: error.code });
        return;
      }
      if (error instanceof Error && (
        error.message.includes("cannot be copied") ||
        error.message.includes("is unavailable") ||
        error.message.includes("is missing")
      )) {
        res.status(400).json({ error: error.message });
        return;
      }
      next(error);
    }
  },
);

export default router;
