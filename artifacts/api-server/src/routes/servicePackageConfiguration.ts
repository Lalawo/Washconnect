import { Router, type IRouter, type Response } from "express";
import {
  CreateServiceAddonBody,
  CreateServiceCategoryBody,
  CreateServiceMasterBody,
  CreatePartnerPackageAssignmentBody,
  CreateSitePackageAssignmentBody,
  ListPackageAssignmentsResponse,
  ListPackageAssignmentsResponseItem,
  ListServiceAddonsResponse,
  ListServiceAddonsResponseItem,
  ListServiceCategoriesResponse,
  ListServiceCategoriesResponseItem,
  ListServiceMasterResponse,
  ListServiceMasterResponseItem,
  ListServicePackageItemsParams,
  ListServicePackageItemsResponse,
  ListServicePackagePriceHistoryParams,
  ListServicePackagePriceHistoryResponse,
  ReviewPartnerPackageAssignmentBody,
  ReviewPartnerPackageAssignmentParams,
  ReviewSitePackageAssignmentBody,
  ReviewSitePackageAssignmentParams,
  UpdateServiceAddonBody,
  UpdateServiceAddonParams,
  UpdateServiceCategoryBody,
  UpdateServiceCategoryParams,
  UpdateServiceMasterBody,
  UpdateServiceMasterParams,
  UpdateServicePackageItemsBody,
  UpdateServicePackageItemsParams,
  UpdateServicePackageItemsResponse,
} from "@workspace/api-zod";
import {
  db,
  locationServiceAssignmentsTable,
  locationWashModelsTable,
  locationsTable,
  partnersTable,
  platformWashModelsTable,
  serviceAddonCompatibilitiesTable,
  serviceAddonModelCompatibilitiesTable,
  serviceAddonVehicleCompatibilitiesTable,
  serviceAddonsTable,
  serviceCatalogItemsTable,
  serviceCategoriesTable,
  serviceMasterDetailsTable,
  servicePackageItemsTable,
  servicePackagePriceHistoryTable,
  servicePackagesTable,
  sitePackageAssignmentsTable,
  partnerPackageAssignmentsTable,
  vehicleTypesTable,
  washModelServiceCompatibilitiesTable,
} from "@workspace/db";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { recordTenancyAudit } from "./tenancy";

const router: IRouter = Router();
const readTenancy = requirePermission("tenancy.read");
const writePlatform = requirePermission("tenancy.write", { platformOnly: true });
const readPackages = requirePermission("customers.read", { platformOnly: true });
const writePackages = requirePermission("customers.write", { platformOnly: true });

function actorId(res: Response): string | null {
  const user = res.locals.appUser as { id?: string } | undefined;
  return user?.id ?? null;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function isDateRangeValid(from: string, to: string | null) {
  return /^\d{4}-\d{2}-\d{2}$/.test(from) &&
    (!to || (/^\d{4}-\d{2}-\d{2}$/.test(to) && to >= from));
}

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const candidate = error as { code?: unknown; cause?: unknown };
  return candidate.code === "23505" || isUniqueViolation(candidate.cause, depth + 1);
}

async function categoryExists(categoryId: string | null, requireActive = true) {
  if (!categoryId) return true;
  const [category] = await db.select({ id: serviceCategoriesTable.id, status: serviceCategoriesTable.status })
    .from(serviceCategoriesTable)
    .where(eq(serviceCategoriesTable.id, categoryId))
    .limit(1);
  return Boolean(category && (!requireActive || category.status === "active"));
}

async function parentIsValid(parentId: string | null, categoryId?: string) {
  if (!parentId) return true;
  if (parentId === categoryId) return false;
  const seen = new Set<string>();
  let currentId: string | null = parentId;
  for (let depth = 0; currentId && depth < 100; depth += 1) {
    if (currentId === categoryId || seen.has(currentId)) return false;
    seen.add(currentId);
    const [parent] = await db.select({ parentId: serviceCategoriesTable.parentId })
      .from(serviceCategoriesTable)
      .where(eq(serviceCategoriesTable.id, currentId))
      .limit(1);
    if (!parent) return false;
    currentId = parent.parentId;
  }
  return currentId === null;
}

router.get("/v1/tenancy/service-categories", readTenancy, async (_req, res): Promise<void> => {
  const rows = await db.select().from(serviceCategoriesTable)
    .orderBy(asc(serviceCategoriesTable.sortOrder), asc(serviceCategoriesTable.categoryName));
  res.json(ListServiceCategoriesResponse.parse(rows));
});

router.post("/v1/tenancy/service-categories", writePlatform, async (req, res): Promise<void> => {
  const parsed = CreateServiceCategoryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const parentId = parsed.data.parentId ?? null;
  if (!(await parentIsValid(parentId))) {
    res.status(400).json({ error: "Danh mục cha không tồn tại hoặc tạo vòng lặp." });
    return;
  }
  try {
    const [category] = await db.insert(serviceCategoriesTable).values({
      categoryCode: parsed.data.categoryCode.trim().toUpperCase(),
      categoryName: parsed.data.categoryName.trim(),
      description: parsed.data.description?.trim() ?? "",
      parentId,
      sortOrder: parsed.data.sortOrder ?? 0,
      status: "active",
    }).returning();
    await recordTenancyAudit(
      res.locals.accessContext as AccessContext,
      "create",
      "service_category",
      category!.id,
      { categoryCode: category!.categoryCode, categoryName: category!.categoryName },
    );
    res.status(201).json(ListServiceCategoriesResponseItem.parse(category));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã danh mục hoặc tên cùng cấp đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.patch("/v1/tenancy/service-categories/:id", writePlatform, async (req, res): Promise<void> => {
  const params = UpdateServiceCategoryParams.safeParse(req.params);
  const parsed = UpdateServiceCategoryBody.safeParse(req.body);
  if (!params.success || !parsed.success || !Object.keys(parsed.data ?? {}).length) {
    res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "Cần có trường cập nhật." });
    return;
  }
  const [before] = await db.select().from(serviceCategoriesTable)
    .where(eq(serviceCategoriesTable.id, params.data.id)).limit(1);
  if (!before) {
    res.status(404).json({ error: "Không tìm thấy nhóm dịch vụ." });
    return;
  }
  const parentId = parsed.data.parentId === undefined ? before.parentId : parsed.data.parentId;
  if (!(await parentIsValid(parentId, before.id))) {
    res.status(400).json({ error: "Danh mục cha không tồn tại hoặc tạo vòng lặp." });
    return;
  }
  if (parsed.data.status === "suspended") {
    const [inUse] = await db.select({ id: serviceMasterDetailsTable.catalogItemId })
      .from(serviceMasterDetailsTable)
      .innerJoin(serviceCatalogItemsTable, eq(serviceMasterDetailsTable.catalogItemId, serviceCatalogItemsTable.id))
      .where(and(
        eq(serviceMasterDetailsTable.categoryId, before.id),
        eq(serviceCatalogItemsTable.status, "active"),
      ))
      .limit(1);
    if (inUse) {
      res.status(409).json({ error: "Hãy chuyển hoặc tạm ngưng dịch vụ đang dùng nhóm này trước." });
      return;
    }
  }
  try {
    const [category] = await db.update(serviceCategoriesTable)
      .set({
        ...parsed.data,
        parentId,
        categoryName: parsed.data.categoryName?.trim(),
        description: parsed.data.description?.trim(),
        updatedAt: new Date(),
      })
      .where(eq(serviceCategoriesTable.id, before.id))
      .returning();
    await recordTenancyAudit(
      res.locals.accessContext as AccessContext,
      "update",
      "service_category",
      category!.id,
      { categoryName: category!.categoryName, status: category!.status },
      { categoryName: before.categoryName, status: before.status },
    );
    res.json(ListServiceCategoriesResponseItem.parse(category));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Tên danh mục cùng cấp đã tồn tại." });
      return;
    }
    throw error;
  }
});

async function loadServiceMasters() {
  const rows = await db.select({ catalog: serviceCatalogItemsTable, details: serviceMasterDetailsTable })
    .from(serviceCatalogItemsTable)
    .leftJoin(serviceMasterDetailsTable, eq(serviceCatalogItemsTable.id, serviceMasterDetailsTable.catalogItemId))
    .where(eq(serviceCatalogItemsTable.itemType, "service"))
    .orderBy(asc(serviceCatalogItemsTable.code));
  const ids = rows.map(({ catalog }) => catalog.id);
  const compatibilityRows = ids.length
    ? await db.select().from(washModelServiceCompatibilitiesTable)
      .where(inArray(washModelServiceCompatibilitiesTable.serviceId, ids))
    : [];
  const compatibilityByService = new Map<string, typeof compatibilityRows>();
  for (const compatibility of compatibilityRows) {
    const group = compatibilityByService.get(compatibility.serviceId) ?? [];
    group.push(compatibility);
    compatibilityByService.set(compatibility.serviceId, group);
  }

  return rows.map(({ catalog, details }) => ListServiceMasterResponseItem.parse({
    id: catalog.id,
    itemType: "service",
    code: catalog.code,
    name: catalog.name,
    description: catalog.description,
    status: catalog.status,
    categoryId: details?.categoryId ?? null,
    englishName: details?.englishName ?? "",
    shortName: details?.shortName ?? "",
    customerDescription: details?.customerDescription ?? "",
    imageUrl: details?.imageUrl ?? "",
    serviceType: details?.serviceType ?? "primary",
    serviceGroup: details?.serviceGroup ?? "wash",
    isStandalone: details?.isStandalone ?? true,
    isPackageEligible: details?.isPackageEligible ?? true,
    isCustomerSelectable: details?.isCustomerSelectable ?? true,
    requiresStaff: details?.requiresStaff ?? true,
    requiresBay: details?.requiresBay ?? true,
    requiresEquipment: details?.requiresEquipment ?? false,
    requiresAppointment: details?.requiresAppointment ?? false,
    requiresQc: details?.requiresQc ?? false,
    standardDurationMinutes: details?.standardDurationMinutes ?? null,
    minimumDurationMinutes: details?.minimumDurationMinutes ?? null,
    maximumDurationMinutes: details?.maximumDurationMinutes ?? null,
    requiredStaffCount: details?.requiredStaffCount ?? 1,
    requiredSkillLevel: details?.requiredSkillLevel ?? "standard",
    operationMethod: details?.operationMethod ?? "manual",
    safetyInstructions: details?.safetyInstructions ?? "",
    customerInstructions: details?.customerInstructions ?? "",
    displayOrder: details?.displayOrder ?? 0,
    tags: details?.tags ?? [],
    effectiveFrom: details?.effectiveFrom ?? null,
    effectiveTo: details?.effectiveTo ?? null,
    version: details?.version ?? 1,
    createdAt: catalog.createdAt,
    updatedAt: details?.updatedAt ?? catalog.updatedAt,
    compatibilities: (compatibilityByService.get(catalog.id) ?? []).map((item) => ({
      platformModelCode: item.platformModelCode,
      vehicleTypeCode: item.vehicleTypeCode,
      status: item.status,
      notes: item.notes,
    })),
  }));
}

async function validateServiceMasterInput(input: {
  categoryId: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  compatibilities: Array<{ platformModelCode: string; vehicleTypeCode: string }>;
}) {
  if (!(await categoryExists(input.categoryId))) return "Nhóm dịch vụ không tồn tại hoặc đang tạm ngưng.";
  if (input.effectiveFrom && input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
    return "Ngày kết thúc hiệu lực phải bằng hoặc sau ngày bắt đầu.";
  }
  const keys = input.compatibilities.map((item) => `${item.platformModelCode}:${item.vehicleTypeCode}`);
  if (new Set(keys).size !== keys.length) return "Không thể lặp cặp mô hình rửa và loại xe.";
  const modelCodes = [...new Set(input.compatibilities.map((item) => item.platformModelCode))];
  const vehicleCodes = [...new Set(input.compatibilities.map((item) => item.vehicleTypeCode))];
  const [models, vehicles] = await Promise.all([
    modelCodes.length
      ? db.select({ code: platformWashModelsTable.modelCode })
        .from(platformWashModelsTable)
        .where(and(inArray(platformWashModelsTable.modelCode, modelCodes), eq(platformWashModelsTable.status, "active")))
      : Promise.resolve([]),
    vehicleCodes.length
      ? db.select({ code: vehicleTypesTable.typeCode })
        .from(vehicleTypesTable)
        .where(and(inArray(vehicleTypesTable.typeCode, vehicleCodes), eq(vehicleTypesTable.status, "active")))
      : Promise.resolve([]),
  ]);
  if (models.length !== modelCodes.length || vehicles.length !== vehicleCodes.length) {
    return "Mô hình rửa hoặc loại xe tương thích không tồn tại hay đang tạm ngưng.";
  }
  return null;
}

function serviceDetailsFromInput(input: {
  categoryId: string | null;
  englishName: string;
  shortName: string;
  customerDescription: string;
  imageUrl: string;
  serviceType: string;
  serviceGroup: string;
  isStandalone: boolean;
  isPackageEligible: boolean;
  isCustomerSelectable: boolean;
  requiresStaff: boolean;
  requiresBay: boolean;
  requiresEquipment: boolean;
  requiresAppointment: boolean;
  requiresQc: boolean;
  standardDurationMinutes: number | null;
  minimumDurationMinutes: number | null;
  maximumDurationMinutes: number | null;
  requiredStaffCount: number;
  requiredSkillLevel: string;
  operationMethod: string;
  safetyInstructions: string;
  customerInstructions: string;
  displayOrder: number;
  tags: string[];
  effectiveFrom: string | null;
  effectiveTo: string | null;
}) {
  return {
    categoryId: input.categoryId,
    englishName: input.englishName,
    shortName: input.shortName,
    customerDescription: input.customerDescription,
    imageUrl: input.imageUrl,
    serviceType: input.serviceType,
    serviceGroup: input.serviceGroup,
    isStandalone: input.isStandalone,
    isPackageEligible: input.isPackageEligible,
    isCustomerSelectable: input.isCustomerSelectable,
    requiresStaff: input.requiresStaff,
    requiresBay: input.requiresBay,
    requiresEquipment: input.requiresEquipment,
    requiresAppointment: input.requiresAppointment,
    requiresQc: input.requiresQc,
    standardDurationMinutes: input.standardDurationMinutes,
    minimumDurationMinutes: input.minimumDurationMinutes,
    maximumDurationMinutes: input.maximumDurationMinutes,
    requiredStaffCount: input.requiredStaffCount,
    requiredSkillLevel: input.requiredSkillLevel,
    operationMethod: input.operationMethod,
    safetyInstructions: input.safetyInstructions,
    customerInstructions: input.customerInstructions,
    displayOrder: input.displayOrder,
    tags: input.tags,
    effectiveFrom: input.effectiveFrom,
    effectiveTo: input.effectiveTo,
  };
}

async function saveServiceMaster(
  id: string | null,
  input: ReturnType<typeof CreateServiceMasterBody.parse>,
  res: Response,
) {
  const problem = await validateServiceMasterInput(input);
  if (problem) return { error: problem };
  return db.transaction(async (tx) => {
    let catalogId = id;
    let before: typeof serviceCatalogItemsTable.$inferSelect | undefined;
    if (id) {
      [before] = await tx.select().from(serviceCatalogItemsTable)
        .where(and(eq(serviceCatalogItemsTable.id, id), eq(serviceCatalogItemsTable.itemType, "service")))
        .limit(1);
      if (!before) return { error: "not_found" as const };
      if (before.code !== input.code.trim().toUpperCase()) {
        return { error: "code_immutable" as const };
      }
      await tx.update(serviceCatalogItemsTable).set({
        name: input.name.trim(),
        description: input.description.trim(),
        status: input.status,
        updatedAt: new Date(),
      }).where(eq(serviceCatalogItemsTable.id, id));
    } else {
      const [created] = await tx.insert(serviceCatalogItemsTable).values({
        code: input.code.trim().toUpperCase(),
        itemType: "service",
        name: input.name.trim(),
        description: input.description.trim(),
        status: input.status,
      }).returning({ id: serviceCatalogItemsTable.id });
      catalogId = created!.id;
    }

    const details = serviceDetailsFromInput(input);
    await tx.insert(serviceMasterDetailsTable).values({
      catalogItemId: catalogId!,
      ...details,
      version: 1,
    }).onConflictDoUpdate({
      target: serviceMasterDetailsTable.catalogItemId,
      set: { ...details, version: sql`${serviceMasterDetailsTable.version} + 1`, updatedAt: new Date() },
    });

    const current = await tx.select().from(washModelServiceCompatibilitiesTable)
      .where(eq(washModelServiceCompatibilitiesTable.serviceId, catalogId!));
    const newKeys = new Set(input.compatibilities.map((item) =>
      `${item.platformModelCode}:${item.vehicleTypeCode}`,
    ));
    for (const compatibility of current) {
      const key = `${compatibility.platformModelCode}:${compatibility.vehicleTypeCode}`;
      if (!newKeys.has(key) && compatibility.status === "active") {
        await tx.update(washModelServiceCompatibilitiesTable)
          .set({ status: "suspended", updatedAt: new Date() })
          .where(eq(washModelServiceCompatibilitiesTable.id, compatibility.id));
      }
    }
    for (const compatibility of input.compatibilities) {
      await tx.insert(washModelServiceCompatibilitiesTable).values({
        serviceId: catalogId!,
        platformModelCode: compatibility.platformModelCode,
        vehicleTypeCode: compatibility.vehicleTypeCode,
        status: compatibility.status,
        notes: compatibility.notes.trim(),
      }).onConflictDoUpdate({
        target: [
          washModelServiceCompatibilitiesTable.platformModelCode,
          washModelServiceCompatibilitiesTable.serviceId,
          washModelServiceCompatibilitiesTable.vehicleTypeCode,
        ],
        set: {
          status: compatibility.status,
          notes: compatibility.notes.trim(),
          updatedAt: new Date(),
        },
      });
    }
    return { id: catalogId!, before };
  });
}

router.get("/v1/tenancy/service-master", readTenancy, async (_req, res): Promise<void> => {
  res.json(ListServiceMasterResponse.parse(await loadServiceMasters()));
});

router.post("/v1/tenancy/service-master", writePlatform, async (req, res): Promise<void> => {
  const parsed = CreateServiceMasterBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const result = await saveServiceMaster(null, parsed.data, res);
    if ("error" in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    const [service] = (await loadServiceMasters()).filter((item) => item.id === result.id);
    if (!service) {
      res.status(500).json({ error: "Không tải lại được dịch vụ vừa tạo." });
      return;
    }
    await recordTenancyAudit(
      res.locals.accessContext as AccessContext,
      "create",
      "service_master",
      service.id,
      { code: service.code, name: service.name, status: service.status },
    );
    res.status(201).json(ListServiceMasterResponseItem.parse(service));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã dịch vụ đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.patch("/v1/tenancy/service-master/:id", writePlatform, async (req, res): Promise<void> => {
  const params = UpdateServiceMasterParams.safeParse(req.params);
  const parsed = UpdateServiceMasterBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "Dữ liệu dịch vụ không hợp lệ." });
    return;
  }
  try {
    const result = await saveServiceMaster(params.data.id, parsed.data, res);
    if ("error" in result) {
      if (result.error === "not_found") {
        res.status(404).json({ error: "Không tìm thấy dịch vụ." });
      } else if (result.error === "code_immutable") {
        res.status(400).json({ error: "Không thể thay đổi mã dịch vụ sau khi tạo." });
      } else {
        res.status(400).json({ error: result.error });
      }
      return;
    }
    const [service] = (await loadServiceMasters()).filter((item) => item.id === params.data.id);
    if (!service) {
      res.status(500).json({ error: "Không tải lại được dịch vụ vừa cập nhật." });
      return;
    }
    await recordTenancyAudit(
      res.locals.accessContext as AccessContext,
      "update",
      "service_master",
      service.id,
      { name: service.name, status: service.status },
      { name: result.before?.name, status: result.before?.status },
    );
    res.json(ListServiceMasterResponseItem.parse(service));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã dịch vụ đã tồn tại." });
      return;
    }
    throw error;
  }
});

async function loadServiceAddons() {
  const addons = await db.select().from(serviceAddonsTable)
    .orderBy(asc(serviceAddonsTable.addonCode));
  const addonIds = addons.map((item) => item.id);
  if (!addonIds.length) return [];
  const [serviceLinks, modelLinks, vehicleLinks] = await Promise.all([
    db.select().from(serviceAddonCompatibilitiesTable)
      .where(and(
        inArray(serviceAddonCompatibilitiesTable.addonId, addonIds),
        eq(serviceAddonCompatibilitiesTable.rule, "allowed"),
      )),
    db.select().from(serviceAddonModelCompatibilitiesTable)
      .where(inArray(serviceAddonModelCompatibilitiesTable.addonId, addonIds)),
    db.select().from(serviceAddonVehicleCompatibilitiesTable)
      .where(inArray(serviceAddonVehicleCompatibilitiesTable.addonId, addonIds)),
  ]);
  return addons.map((addon) => ListServiceAddonsResponseItem.parse({
    ...addon,
    defaultPrice: Number(addon.defaultPrice),
    compatibleServiceIds: serviceLinks.filter((item) => item.addonId === addon.id).map((item) => item.serviceId),
    washModelCodes: modelLinks.filter((item) => item.addonId === addon.id).map((item) => item.platformModelCode),
    vehicleTypeCodes: vehicleLinks.filter((item) => item.addonId === addon.id).map((item) => item.vehicleTypeCode),
  }));
}

async function validateAddonInput(input: {
  categoryId: string | null;
  isOptional: boolean;
  isMandatory: boolean;
  compatibleServiceIds: string[];
  washModelCodes: string[];
  vehicleTypeCodes: string[];
}) {
  if (!(await categoryExists(input.categoryId))) return "Nhóm dịch vụ không tồn tại hoặc đang tạm ngưng.";
  if (input.isOptional && input.isMandatory) return "Add-on không thể vừa tùy chọn vừa bắt buộc.";
  if (new Set(input.compatibleServiceIds).size !== input.compatibleServiceIds.length ||
      new Set(input.washModelCodes).size !== input.washModelCodes.length ||
      new Set(input.vehicleTypeCodes).size !== input.vehicleTypeCodes.length) {
    return "Không thể lặp dịch vụ, mô hình rửa hoặc loại xe tương thích.";
  }
  const [services, models, vehicles] = await Promise.all([
    input.compatibleServiceIds.length
      ? db.select({ id: serviceCatalogItemsTable.id })
        .from(serviceCatalogItemsTable)
        .where(and(
          inArray(serviceCatalogItemsTable.id, input.compatibleServiceIds),
          eq(serviceCatalogItemsTable.itemType, "service"),
          eq(serviceCatalogItemsTable.status, "active"),
        ))
      : Promise.resolve([]),
    input.washModelCodes.length
      ? db.select({ id: platformWashModelsTable.modelCode })
        .from(platformWashModelsTable)
        .where(and(
          inArray(platformWashModelsTable.modelCode, input.washModelCodes),
          eq(platformWashModelsTable.status, "active"),
        ))
      : Promise.resolve([]),
    input.vehicleTypeCodes.length
      ? db.select({ id: vehicleTypesTable.typeCode })
        .from(vehicleTypesTable)
        .where(and(
          inArray(vehicleTypesTable.typeCode, input.vehicleTypeCodes),
          eq(vehicleTypesTable.status, "active"),
        ))
      : Promise.resolve([]),
  ]);
  if (services.length !== input.compatibleServiceIds.length ||
      models.length !== input.washModelCodes.length ||
      vehicles.length !== input.vehicleTypeCodes.length) {
    return "Một hoặc nhiều dịch vụ, mô hình rửa hoặc loại xe đang chọn không còn hoạt động.";
  }
  return null;
}

async function saveAddonRelations(
  addonId: string,
  input: ReturnType<typeof CreateServiceAddonBody.parse>,
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
) {
  const currentServiceLinks = await tx.select().from(serviceAddonCompatibilitiesTable)
    .where(eq(serviceAddonCompatibilitiesTable.addonId, addonId));
  const serviceIds = new Set(input.compatibleServiceIds);
  for (const link of currentServiceLinks) {
    if (!serviceIds.has(link.serviceId) && link.rule !== "excluded") {
      await tx.update(serviceAddonCompatibilitiesTable)
        .set({ rule: "excluded", updatedAt: new Date() })
        .where(eq(serviceAddonCompatibilitiesTable.id, link.id));
    }
  }
  for (const serviceId of input.compatibleServiceIds) {
    await tx.insert(serviceAddonCompatibilitiesTable).values({ addonId, serviceId, rule: "allowed" })
      .onConflictDoUpdate({
        target: [serviceAddonCompatibilitiesTable.addonId, serviceAddonCompatibilitiesTable.serviceId],
        set: { rule: "allowed", updatedAt: new Date() },
      });
  }

  await tx.delete(serviceAddonModelCompatibilitiesTable)
    .where(eq(serviceAddonModelCompatibilitiesTable.addonId, addonId));
  if (input.washModelCodes.length) {
    await tx.insert(serviceAddonModelCompatibilitiesTable)
      .values(input.washModelCodes.map((platformModelCode) => ({ addonId, platformModelCode })));
  }
  await tx.delete(serviceAddonVehicleCompatibilitiesTable)
    .where(eq(serviceAddonVehicleCompatibilitiesTable.addonId, addonId));
  if (input.vehicleTypeCodes.length) {
    await tx.insert(serviceAddonVehicleCompatibilitiesTable)
      .values(input.vehicleTypeCodes.map((vehicleTypeCode) => ({ addonId, vehicleTypeCode })));
  }
}

async function saveAddon(
  id: string | null,
  input: ReturnType<typeof CreateServiceAddonBody.parse>,
) {
  const problem = await validateAddonInput(input);
  if (problem) return { error: problem };
  return db.transaction(async (tx) => {
    const details = {
      addonName: input.addonName.trim(),
      englishName: input.englishName.trim(),
      categoryId: input.categoryId,
      description: input.description.trim(),
      imageUrl: input.imageUrl.trim(),
      status: input.status,
      durationMinutes: input.durationMinutes,
      requiresStaff: input.requiresStaff,
      requiresBay: input.requiresBay,
      requiresEquipment: input.requiresEquipment,
      requiresQc: input.requiresQc,
      defaultPrice: String(input.defaultPrice),
      pricingMethod: input.pricingMethod,
      allowDiscount: input.allowDiscount,
      packageEligible: input.packageEligible,
      isOptional: input.isOptional,
      isMandatory: input.isMandatory,
      maxQuantity: input.maxQuantity,
      selectionStage: input.selectionStage,
      updatedAt: new Date(),
    };
    let addonId = id;
    let before: typeof serviceAddonsTable.$inferSelect | undefined;
    if (id) {
      [before] = await tx.select().from(serviceAddonsTable)
        .where(eq(serviceAddonsTable.id, id)).limit(1);
      if (!before) return { error: "not_found" as const };
      if (before.addonCode !== input.addonCode.trim().toUpperCase()) {
        return { error: "code_immutable" as const };
      }
      await tx.update(serviceAddonsTable).set(details).where(eq(serviceAddonsTable.id, id));
    } else {
      const [created] = await tx.insert(serviceAddonsTable).values({
        addonCode: input.addonCode.trim().toUpperCase(),
        ...details,
      }).returning({ id: serviceAddonsTable.id });
      addonId = created!.id;
    }
    await saveAddonRelations(addonId!, input, tx);
    return { id: addonId!, before };
  });
}

router.get("/v1/tenancy/service-addons", readTenancy, async (_req, res): Promise<void> => {
  res.json(ListServiceAddonsResponse.parse(await loadServiceAddons()));
});

router.post("/v1/tenancy/service-addons", writePlatform, async (req, res): Promise<void> => {
  const parsed = CreateServiceAddonBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const result = await saveAddon(null, parsed.data);
    if ("error" in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    const [addon] = (await loadServiceAddons()).filter((item) => item.id === result.id);
    if (!addon) {
      res.status(500).json({ error: "Không tải lại được add-on vừa tạo." });
      return;
    }
    await recordTenancyAudit(
      res.locals.accessContext as AccessContext,
      "create",
      "service_addon",
      addon.id,
      { addonCode: addon.addonCode, addonName: addon.addonName },
    );
    res.status(201).json(ListServiceAddonsResponseItem.parse(addon));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã add-on đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.patch("/v1/tenancy/service-addons/:id", writePlatform, async (req, res): Promise<void> => {
  const params = UpdateServiceAddonParams.safeParse(req.params);
  const parsed = UpdateServiceAddonBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "Dữ liệu add-on không hợp lệ." });
    return;
  }
  try {
    const result = await saveAddon(params.data.id, parsed.data);
    if ("error" in result) {
      if (result.error === "not_found") {
        res.status(404).json({ error: "Không tìm thấy add-on." });
      } else if (result.error === "code_immutable") {
        res.status(400).json({ error: "Không thể thay đổi mã add-on sau khi tạo." });
      } else {
        res.status(400).json({ error: result.error });
      }
      return;
    }
    const [addon] = (await loadServiceAddons()).filter((item) => item.id === params.data.id);
    if (!addon) {
      res.status(500).json({ error: "Không tải lại được add-on vừa cập nhật." });
      return;
    }
    await recordTenancyAudit(
      res.locals.accessContext as AccessContext,
      "update",
      "service_addon",
      addon.id,
      { addonName: addon.addonName, status: addon.status },
      { addonName: result.before?.addonName, status: result.before?.status },
    );
    res.json(ListServiceAddonsResponseItem.parse(addon));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã add-on đã tồn tại." });
      return;
    }
    throw error;
  }
});

async function packageExists(packageId: number) {
  const [item] = await db.select({
    id: servicePackagesTable.id,
    status: servicePackagesTable.status,
    price: servicePackagesTable.price,
    coveredVehicleTypes: servicePackagesTable.coveredVehicleTypes,
    coveredModes: servicePackagesTable.coveredModes,
  }).from(servicePackagesTable).where(eq(servicePackagesTable.id, packageId)).limit(1);
  return item ?? null;
}

async function loadPackageItems(packageId: number) {
  const rows = await db.select({
    item: servicePackageItemsTable,
    serviceCode: serviceCatalogItemsTable.code,
    serviceName: serviceCatalogItemsTable.name,
    addonCode: serviceAddonsTable.addonCode,
    addonName: serviceAddonsTable.addonName,
  })
    .from(servicePackageItemsTable)
    .leftJoin(serviceCatalogItemsTable, eq(servicePackageItemsTable.serviceId, serviceCatalogItemsTable.id))
    .leftJoin(serviceAddonsTable, eq(servicePackageItemsTable.addonId, serviceAddonsTable.id))
    .where(eq(servicePackageItemsTable.packageId, packageId))
    .orderBy(asc(servicePackageItemsTable.sortOrder), asc(servicePackageItemsTable.id));
  return rows.map(({ item, serviceCode, serviceName, addonCode, addonName }) => ({
    ...item,
    itemCode: serviceCode ?? addonCode ?? item.itemCode,
    itemNameSnapshot: item.itemNameSnapshot || serviceName || addonName || "",
    itemType: item.serviceId ? "service" : "addon",
    priceAllocation: Number(item.priceAllocation),
  }));
}

router.get("/packages/:id/items", readPackages, async (req, res): Promise<void> => {
  const params = ListServicePackageItemsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!(await packageExists(params.data.id))) {
    res.status(404).json({ error: "Không tìm thấy gói dịch vụ." });
    return;
  }
  res.json(ListServicePackageItemsResponse.parse(await loadPackageItems(params.data.id)));
});

router.put("/packages/:id/items", writePackages, async (req, res): Promise<void> => {
  const params = UpdateServicePackageItemsParams.safeParse(req.params);
  const parsed = UpdateServicePackageItemsBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "Cấu phần gói không hợp lệ." });
    return;
  }
  const servicePackage = await packageExists(params.data.id);
  if (!servicePackage) {
    res.status(404).json({ error: "Không tìm thấy gói dịch vụ." });
    return;
  }
  if (servicePackage.status !== "draft") {
    res.status(409).json({ error: "Chỉ gói nháp mới được sửa cấu phần; gói đã phát hành cần tạo phiên bản mới." });
    return;
  }
  const items = parsed.data.items;
  if (items.some((item) => (item.serviceId === null) === (item.addonId === null))) {
    res.status(400).json({ error: "Mỗi dòng phải chọn đúng một dịch vụ hoặc một add-on." });
    return;
  }
  const itemKeys = items.map((item) => item.serviceId ?? item.addonId!);
  if (new Set(itemKeys).size !== itemKeys.length) {
    res.status(400).json({ error: "Không thể thêm trùng dịch vụ hoặc add-on vào cùng một gói." });
    return;
  }
  const serviceIds = items.flatMap((item) => item.serviceId ? [item.serviceId] : []);
  const addonIds = items.flatMap((item) => item.addonId ? [item.addonId] : []);
  const services: Array<{
    item: typeof serviceCatalogItemsTable.$inferSelect;
    details: typeof serviceMasterDetailsTable.$inferSelect | null;
  }> = serviceIds.length
    ? await db.select({ item: serviceCatalogItemsTable, details: serviceMasterDetailsTable })
      .from(serviceCatalogItemsTable)
      .leftJoin(serviceMasterDetailsTable, eq(serviceCatalogItemsTable.id, serviceMasterDetailsTable.catalogItemId))
      .where(inArray(serviceCatalogItemsTable.id, serviceIds))
    : [];
  const addons: Array<typeof serviceAddonsTable.$inferSelect> = addonIds.length
    ? await db.select().from(serviceAddonsTable).where(inArray(serviceAddonsTable.id, addonIds))
    : [];
  if (services.length !== serviceIds.length || services.some(({ item, details }) =>
    item.itemType !== "service" || item.status !== "active" || !details?.isPackageEligible
  )) {
    res.status(400).json({ error: "Gói chỉ được chứa dịch vụ đang hoạt động và được phép đưa vào gói." });
    return;
  }
  if (addons.length !== addonIds.length || addons.some((item) => item.status !== "active" || !item.packageEligible)) {
    res.status(400).json({ error: "Gói chỉ được chứa add-on đang hoạt động và được phép đưa vào gói." });
    return;
  }
  const allocationTotal = items.reduce((sum, item) => sum + item.priceAllocation, 0);
  if (allocationTotal > Number(servicePackage.price) + 0.01) {
    res.status(400).json({ error: "Tổng phân bổ giá của các quyền lợi không được vượt giá bán gói." });
    return;
  }
  const serviceById = new Map(services.map(({ item }) => [item.id, item]));
  const addonById = new Map(addons.map((item) => [item.id, item]));
  const rows = items.map((item, index) => {
    const service = item.serviceId ? serviceById.get(item.serviceId) : undefined;
    const addon = item.addonId ? addonById.get(item.addonId) : undefined;
    return {
      packageId: servicePackage.id,
      serviceId: item.serviceId,
      addonId: item.addonId,
      itemCode: service?.code ?? addon!.addonCode,
      itemNameSnapshot: service?.name ?? addon!.addonName,
      quantity: item.quantity,
      quantityUnit: item.quantityUnit,
      redemptionMode: item.redemptionMode,
      maxQuantityPerOrder: item.maxQuantityPerOrder,
      isOptional: item.isOptional,
      isRequired: item.isRequired,
      validityDays: item.validityDays,
      priceAllocation: String(item.priceAllocation),
      sortOrder: item.sortOrder ?? index,
    };
  });
  const itemCodes = rows.map((item) => item.itemCode.toUpperCase());
  if (new Set(itemCodes).size !== itemCodes.length) {
    res.status(400).json({ error: "Mã dịch vụ và add-on trong cùng một gói phải khác nhau." });
    return;
  }
  await db.transaction(async (tx) => {
    await tx.delete(servicePackageItemsTable)
      .where(eq(servicePackageItemsTable.packageId, servicePackage.id));
    if (rows.length) {
      await tx.insert(servicePackageItemsTable).values(rows);
    }
    // Keep the legacy order snapshot readable while the structured item catalog is adopted.
    await tx.update(servicePackagesTable).set({
      benefits: items.map((item) => {
        const service = item.serviceId ? serviceById.get(item.serviceId) : undefined;
        const addon = item.addonId ? addonById.get(item.addonId) : undefined;
        return {
          benefitCode: service?.code ?? addon!.addonCode,
          benefitName: service?.name ?? addon!.addonName,
          benefitType: "service" as const,
          quantity: item.quantity,
          serviceCode: service?.code ?? addon!.addonCode,
          value: item.priceAllocation,
        };
      }),
      updatedAt: new Date(),
    }).where(eq(servicePackagesTable.id, servicePackage.id));
  });
  const response = await loadPackageItems(servicePackage.id);
  res.json(UpdateServicePackageItemsResponse.parse(response));
});

router.get("/packages/:id/price-history", readPackages, async (req, res): Promise<void> => {
  const params = ListServicePackagePriceHistoryParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!(await packageExists(params.data.id))) {
    res.status(404).json({ error: "Không tìm thấy gói dịch vụ." });
    return;
  }
  const rows = await db.select().from(servicePackagePriceHistoryTable)
    .where(eq(servicePackagePriceHistoryTable.packageId, params.data.id))
    .orderBy(desc(servicePackagePriceHistoryTable.effectiveFrom), desc(servicePackagePriceHistoryTable.id));
  res.json(ListServicePackagePriceHistoryResponse.parse(rows.map((row) => ({
    ...row,
    price: Number(row.price),
  }))));
});

async function loadPartnerAssignment(id: number) {
  const [row] = await db.select({
    assignment: partnerPackageAssignmentsTable,
    pkg: servicePackagesTable,
    partner: partnersTable,
  })
    .from(partnerPackageAssignmentsTable)
    .innerJoin(servicePackagesTable, eq(partnerPackageAssignmentsTable.packageId, servicePackagesTable.id))
    .innerJoin(partnersTable, eq(partnerPackageAssignmentsTable.partnerId, partnersTable.id))
    .where(eq(partnerPackageAssignmentsTable.id, id))
    .limit(1);
  if (!row) return null;
  return ListPackageAssignmentsResponseItem.parse({
    id: row.assignment.id,
    scopeType: "partner",
    packageId: row.pkg.id,
    packageCode: row.pkg.packageCode,
    packageName: row.pkg.packageName,
    partnerId: row.partner.id,
    partnerName: row.partner.partnerName,
    locationId: null,
    locationName: null,
    salesEnabled: row.assignment.salesEnabled,
    redemptionEnabled: row.assignment.redemptionEnabled,
    sellingPriceOverride: null,
    status: row.assignment.status,
    effectiveFrom: row.assignment.effectiveFrom,
    effectiveTo: row.assignment.effectiveTo,
    submittedAt: row.assignment.submittedAt,
    approvedAt: row.assignment.approvedAt,
    reviewReason: row.assignment.reviewReason,
    createdAt: row.assignment.createdAt,
  });
}

async function loadSiteAssignment(id: number) {
  const [row] = await db.select({
    assignment: sitePackageAssignmentsTable,
    partnerAssignment: partnerPackageAssignmentsTable,
    pkg: servicePackagesTable,
    partner: partnersTable,
    location: locationsTable,
  })
    .from(sitePackageAssignmentsTable)
    .innerJoin(partnerPackageAssignmentsTable, eq(sitePackageAssignmentsTable.partnerAssignmentId, partnerPackageAssignmentsTable.id))
    .innerJoin(servicePackagesTable, eq(partnerPackageAssignmentsTable.packageId, servicePackagesTable.id))
    .innerJoin(partnersTable, eq(partnerPackageAssignmentsTable.partnerId, partnersTable.id))
    .innerJoin(locationsTable, eq(sitePackageAssignmentsTable.locationId, locationsTable.id))
    .where(eq(sitePackageAssignmentsTable.id, id))
    .limit(1);
  if (!row) return null;
  return ListPackageAssignmentsResponseItem.parse({
    id: row.assignment.id,
    scopeType: "site",
    packageId: row.pkg.id,
    packageCode: row.pkg.packageCode,
    packageName: row.pkg.packageName,
    partnerId: row.partner.id,
    partnerName: row.partner.partnerName,
    locationId: row.location.id,
    locationName: row.location.locationName,
    salesEnabled: row.assignment.salesEnabled,
    redemptionEnabled: row.assignment.redemptionEnabled,
    sellingPriceOverride: row.assignment.sellingPriceOverride === null
      ? null
      : Number(row.assignment.sellingPriceOverride),
    status: row.assignment.status,
    effectiveFrom: row.assignment.effectiveFrom,
    effectiveTo: row.assignment.effectiveTo,
    submittedAt: row.assignment.submittedAt,
    approvedAt: row.assignment.approvedAt,
    reviewReason: row.assignment.reviewReason,
    createdAt: row.assignment.createdAt,
  });
}

router.get("/package-assignments", readPackages, async (_req, res): Promise<void> => {
  const [partnerRows, siteRows] = await Promise.all([
    db.select({ id: partnerPackageAssignmentsTable.id }).from(partnerPackageAssignmentsTable)
      .orderBy(desc(partnerPackageAssignmentsTable.createdAt)),
    db.select({ id: sitePackageAssignmentsTable.id }).from(sitePackageAssignmentsTable)
      .orderBy(desc(sitePackageAssignmentsTable.createdAt)),
  ]);
  const items = await Promise.all([
    ...partnerRows.map(({ id }) => loadPartnerAssignment(id)),
    ...siteRows.map(({ id }) => loadSiteAssignment(id)),
  ]);
  res.json(ListPackageAssignmentsResponse.parse(items.filter(Boolean)));
});

router.post("/partner-package-assignments", writePackages, async (req, res): Promise<void> => {
  const parsed = CreatePartnerPackageAssignmentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const input = parsed.data;
  if ((!input.salesEnabled && !input.redemptionEnabled) || !isDateRangeValid(input.effectiveFrom, input.effectiveTo)) {
    res.status(400).json({ error: "Chọn quyền bán hoặc sử dụng và nhập khoảng hiệu lực hợp lệ." });
    return;
  }
  const [pkg, partner] = await Promise.all([
    db.select({ id: servicePackagesTable.id, status: servicePackagesTable.status })
      .from(servicePackagesTable).where(eq(servicePackagesTable.id, input.packageId)).limit(1),
    db.select({ id: partnersTable.id, status: partnersTable.status })
      .from(partnersTable).where(eq(partnersTable.id, input.partnerId)).limit(1),
  ]);
  if (!pkg[0] || pkg[0].status !== "active" || !partner[0] || partner[0].status !== "active") {
    res.status(409).json({ error: "Chỉ có thể gán gói đang bán cho đối tác đang hoạt động." });
    return;
  }
  try {
    const [assignment] = await db.insert(partnerPackageAssignmentsTable).values({
      packageId: input.packageId,
      partnerId: input.partnerId,
      salesEnabled: input.salesEnabled,
      redemptionEnabled: input.redemptionEnabled,
      status: "submitted",
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo,
      submittedBy: actorId(res),
      submittedAt: new Date(),
    }).returning({ id: partnerPackageAssignmentsTable.id });
    const result = await loadPartnerAssignment(assignment!.id);
    if (!result) {
      res.status(500).json({ error: "Không tải lại được quyền gán gói vừa tạo." });
      return;
    }
    res.status(201).json(result);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Đối tác đã có một quyền gán gói cùng ngày hiệu lực." });
      return;
    }
    throw error;
  }
});

async function reviewAssignment(
  scope: "partner" | "site",
  id: number,
  decision: "approve" | "reject" | "suspend",
  reason: string,
  res: Response,
) {
  if (scope === "partner") {
    const [current] = await db.select().from(partnerPackageAssignmentsTable)
      .where(eq(partnerPackageAssignmentsTable.id, id)).limit(1);
    if (!current) return { error: "not_found" as const };
    const nextStatus = decision === "approve" ? "active" : decision === "reject" ? "rejected" : "suspended";
    if (decision === "suspend" && current.status !== "active" && current.status !== "approved") {
      return { error: "invalid_status" as const };
    }
    if (decision !== "suspend" && current.status !== "submitted" && current.status !== "under_review") {
      return { error: "invalid_status" as const };
    }
    await db.update(partnerPackageAssignmentsTable).set({
      status: nextStatus,
      approvedBy: decision === "approve" ? actorId(res) : current.approvedBy,
      approvedAt: decision === "approve" ? new Date() : current.approvedAt,
      reviewReason: reason.trim() || null,
      updatedAt: new Date(),
    }).where(eq(partnerPackageAssignmentsTable.id, id));
    return { item: await loadPartnerAssignment(id) };
  }
  const [current] = await db.select().from(sitePackageAssignmentsTable)
    .where(eq(sitePackageAssignmentsTable.id, id)).limit(1);
  if (!current) return { error: "not_found" as const };
  const nextStatus = decision === "approve" ? "active" : decision === "reject" ? "rejected" : "suspended";
  if (decision === "suspend" && current.status !== "active" && current.status !== "approved") {
    return { error: "invalid_status" as const };
  }
  if (decision !== "suspend" && current.status !== "submitted" && current.status !== "under_review") {
    return { error: "invalid_status" as const };
  }
  await db.update(sitePackageAssignmentsTable).set({
    status: nextStatus,
    approvedBy: decision === "approve" ? actorId(res) : current.approvedBy,
    approvedAt: decision === "approve" ? new Date() : current.approvedAt,
    reviewReason: reason.trim() || null,
    updatedAt: new Date(),
  }).where(eq(sitePackageAssignmentsTable.id, id));
  return { item: await loadSiteAssignment(id) };
}

router.post("/partner-package-assignments/:id/review", writePackages, async (req, res): Promise<void> => {
  const params = ReviewPartnerPackageAssignmentParams.safeParse(req.params);
  const parsed = ReviewPartnerPackageAssignmentBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "Quyết định duyệt không hợp lệ." });
    return;
  }
  if (parsed.data.decision !== "approve" && !parsed.data.reason.trim()) {
    res.status(400).json({ error: "Nhập lý do từ chối hoặc tạm ngưng." });
    return;
  }
  const result = await reviewAssignment("partner", params.data.id, parsed.data.decision, parsed.data.reason, res);
  if ("error" in result) {
    res.status(result.error === "not_found" ? 404 : 409).json({
      error: result.error === "not_found" ? "Không tìm thấy quyền gán cho đối tác." : "Trạng thái hiện tại không cho phép duyệt.",
    });
    return;
  }
  res.json(result.item);
});

async function validateSitePackageCompatibility(packageId: number, locationId: string) {
  const [location] = await db.select({
    id: locationsTable.id,
    partnerId: locationsTable.partnerId,
    status: locationsTable.status,
  }).from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
  if (!location || location.status !== "active") {
    return { error: "Trạm không tồn tại hoặc chưa hoạt động." as const };
  }
  const [pkg] = await db.select().from(servicePackagesTable)
    .where(eq(servicePackagesTable.id, packageId)).limit(1);
  if (!pkg || pkg.status !== "active") {
    return { error: "Gói phải đang hoạt động trước khi gán cho trạm." as const };
  }
  const items = await db.select().from(servicePackageItemsTable)
    .where(eq(servicePackageItemsTable.packageId, packageId));
  // Existing packages without structured items remain readable and retain their old branch scope.
  if (!items.length) return { location };

  const date = today();
  const siteModels = await db.select({
    modelCode: locationWashModelsTable.platformModelCode,
  }).from(locationWashModelsTable)
    .where(and(
      eq(locationWashModelsTable.locationId, locationId),
      eq(locationWashModelsTable.enabled, true),
      eq(locationWashModelsTable.status, "active"),
      lte(locationWashModelsTable.effectiveFrom, date),
      or(isNull(locationWashModelsTable.effectiveTo), gte(locationWashModelsTable.effectiveTo, date)),
    ));
  const modelCodes = [...new Set(siteModels.map((item) => item.modelCode).filter((code): code is string => Boolean(code)))];
  if (!modelCodes.length) return { error: "Trạm chưa có mô hình rửa đang hiệu lực." as const };

  const serviceIds = [...new Set(items.flatMap((item) => item.serviceId ? [item.serviceId] : []))];
  const addonIds = [...new Set(items.flatMap((item) => item.addonId ? [item.addonId] : []))];
  const supportedVehicleTypes = pkg.coveredVehicleTypes
    .map((type) => type === "motorcycle" ? "MOTORCYCLE" : type === "car" || type === "commercial" ? "CAR" : null)
    .filter((type): type is "MOTORCYCLE" | "CAR" => Boolean(type));
  if (!supportedVehicleTypes.length) {
    return { error: "Gói chưa khai báo loại xe có thể sử dụng." as const };
  }

  if (serviceIds.length) {
    const assignments = await db.select({ catalogItemId: locationServiceAssignmentsTable.catalogItemId })
      .from(locationServiceAssignmentsTable)
      .where(and(
        eq(locationServiceAssignmentsTable.locationId, locationId),
        eq(locationServiceAssignmentsTable.enabled, true),
        eq(locationServiceAssignmentsTable.status, "active"),
        inArray(locationServiceAssignmentsTable.catalogItemId, serviceIds),
        lte(locationServiceAssignmentsTable.effectiveFrom, date),
        or(isNull(locationServiceAssignmentsTable.effectiveTo), gte(locationServiceAssignmentsTable.effectiveTo, date)),
      ));
    const assignedServiceIds = new Set(assignments.map((item) => item.catalogItemId));
    if (serviceIds.some((id) => !assignedServiceIds.has(id))) {
      return { error: "Trạm chưa được gán đầy đủ dịch vụ có trong gói." as const };
    }
    const compatibilities = await db.select().from(washModelServiceCompatibilitiesTable)
      .where(and(
        inArray(washModelServiceCompatibilitiesTable.serviceId, serviceIds),
        inArray(washModelServiceCompatibilitiesTable.platformModelCode, modelCodes),
        inArray(washModelServiceCompatibilitiesTable.vehicleTypeCode, supportedVehicleTypes),
        eq(washModelServiceCompatibilitiesTable.status, "active"),
      ));
    const compatibleKeys = new Set(compatibilities.map((item) => `${item.serviceId}:${item.vehicleTypeCode}`));
    if (serviceIds.some((id) => supportedVehicleTypes.some((type) => !compatibleKeys.has(`${id}:${type}`)))) {
      return { error: "Dịch vụ trong gói chưa tương thích đầy đủ với mô hình rửa hoặc loại xe của trạm." as const };
    }
  }

  if (addonIds.length) {
    const [models, vehicles] = await Promise.all([
      db.select().from(serviceAddonModelCompatibilitiesTable)
        .where(and(
          inArray(serviceAddonModelCompatibilitiesTable.addonId, addonIds),
          inArray(serviceAddonModelCompatibilitiesTable.platformModelCode, modelCodes),
        )),
      db.select().from(serviceAddonVehicleCompatibilitiesTable)
        .where(and(
          inArray(serviceAddonVehicleCompatibilitiesTable.addonId, addonIds),
          inArray(serviceAddonVehicleCompatibilitiesTable.vehicleTypeCode, supportedVehicleTypes),
        )),
    ]);
    const modelSets = new Map<string, Set<string>>();
    for (const item of models) {
      const set = modelSets.get(item.addonId) ?? new Set<string>();
      set.add(item.platformModelCode);
      modelSets.set(item.addonId, set);
    }
    const vehicleSets = new Map<string, Set<string>>();
    for (const item of vehicles) {
      const set = vehicleSets.get(item.addonId) ?? new Set<string>();
      set.add(item.vehicleTypeCode);
      vehicleSets.set(item.addonId, set);
    }
    if (addonIds.some((id) => !modelSets.get(id)?.size || supportedVehicleTypes.some((type) => !vehicleSets.get(id)?.has(type)))) {
      return { error: "Add-on trong gói chưa tương thích đầy đủ với mô hình rửa hoặc loại xe của trạm." as const };
    }
    if (serviceIds.length) {
      const allowedLinks = await db.select().from(serviceAddonCompatibilitiesTable)
        .where(and(
          inArray(serviceAddonCompatibilitiesTable.addonId, addonIds),
          inArray(serviceAddonCompatibilitiesTable.serviceId, serviceIds),
          eq(serviceAddonCompatibilitiesTable.rule, "allowed"),
        ));
      const excludedLinks = await db.select().from(serviceAddonCompatibilitiesTable)
        .where(and(
          inArray(serviceAddonCompatibilitiesTable.addonId, addonIds),
          inArray(serviceAddonCompatibilitiesTable.serviceId, serviceIds),
          eq(serviceAddonCompatibilitiesTable.rule, "excluded"),
        ));
      const excluded = new Set(excludedLinks.map((item) => `${item.addonId}:${item.serviceId}`));
      const restrictedAddonIds = new Set([...allowedLinks, ...excludedLinks].map((item) => item.addonId));
      const invalidLink = addonIds.some((addonId) =>
        restrictedAddonIds.has(addonId) &&
        !serviceIds.some((serviceId) =>
          allowedLinks.some((item) => item.addonId === addonId && item.serviceId === serviceId) &&
          !excluded.has(`${addonId}:${serviceId}`),
        ),
      );
      if (invalidLink) {
        return { error: "Add-on không được cấu hình tương thích với dịch vụ chính trong gói." as const };
      }
    }
  }
  return { location };
}

router.post("/site-package-assignments", writePackages, async (req, res): Promise<void> => {
  const parsed = CreateSitePackageAssignmentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const input = parsed.data;
  if ((!input.salesEnabled && !input.redemptionEnabled) || !isDateRangeValid(input.effectiveFrom, input.effectiveTo)) {
    res.status(400).json({ error: "Chọn quyền bán hoặc sử dụng và nhập khoảng hiệu lực hợp lệ." });
    return;
  }
  const [parent] = await db.select().from(partnerPackageAssignmentsTable)
    .where(eq(partnerPackageAssignmentsTable.id, input.partnerAssignmentId)).limit(1);
  if (!parent || !["active", "approved"].includes(parent.status)) {
    res.status(409).json({ error: "Cần có quyền gán gói cho đối tác ở trạng thái đã duyệt trước." });
    return;
  }
  if ((input.salesEnabled && !parent.salesEnabled) || (input.redemptionEnabled && !parent.redemptionEnabled)) {
    res.status(400).json({ error: "Trạm không thể nhận quyền vượt quá quyền đã cấp cho đối tác." });
    return;
  }
  const compatibility = await validateSitePackageCompatibility(parent.packageId, input.locationId);
  if ("error" in compatibility) {
    res.status(400).json({ error: compatibility.error });
    return;
  }
  if (compatibility.location.partnerId !== parent.partnerId) {
    res.status(400).json({ error: "Trạm được chọn không thuộc đối tác đã nhận gói." });
    return;
  }
  try {
    const [assignment] = await db.insert(sitePackageAssignmentsTable).values({
      partnerAssignmentId: input.partnerAssignmentId,
      locationId: input.locationId,
      salesEnabled: input.salesEnabled,
      redemptionEnabled: input.redemptionEnabled,
      sellingPriceOverride: input.sellingPriceOverride === null ? null : String(input.sellingPriceOverride),
      status: "submitted",
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo,
      submittedBy: actorId(res),
      submittedAt: new Date(),
    }).returning({ id: sitePackageAssignmentsTable.id });
    const result = await loadSiteAssignment(assignment!.id);
    if (!result) {
      res.status(500).json({ error: "Không tải lại được quyền gán gói tại trạm." });
      return;
    }
    res.status(201).json(result);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Trạm đã có một quyền gán gói cùng ngày hiệu lực." });
      return;
    }
    throw error;
  }
});

router.post("/site-package-assignments/:id/review", writePackages, async (req, res): Promise<void> => {
  const params = ReviewSitePackageAssignmentParams.safeParse(req.params);
  const parsed = ReviewSitePackageAssignmentBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "Quyết định duyệt không hợp lệ." });
    return;
  }
  if (parsed.data.decision !== "approve" && !parsed.data.reason.trim()) {
    res.status(400).json({ error: "Nhập lý do từ chối hoặc tạm ngưng." });
    return;
  }
  const result = await reviewAssignment("site", params.data.id, parsed.data.decision, parsed.data.reason, res);
  if ("error" in result) {
    res.status(result.error === "not_found" ? 404 : 409).json({
      error: result.error === "not_found" ? "Không tìm thấy quyền gán cho trạm." : "Trạng thái hiện tại không cho phép duyệt.",
    });
    return;
  }
  res.json(result.item);
});

export default router;
