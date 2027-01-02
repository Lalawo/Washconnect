import { Router, type IRouter } from "express";
import { and, arrayContains, asc, desc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import {
  ApprovePlatformWashModelParams,
  ApprovePlatformWashModelResponse,
  CreatePlatformWashModelBody,
  DeletePlatformWashModelParams,
  DuplicatePlatformWashModelBody,
  DuplicatePlatformWashModelParams,
  CreatePartnerWashModelPermissionBody,
  CreatePartnerWashModelPermissionParams,
  GetPlatformWashModelsResponse,
  GetPlatformWashModelsResponseItem,
  ListAvailableWashModelsResponse,
  ListPartnerWashModelPermissionsQueryParams,
  ListPartnerWashModelPermissionsResponse,
  UpdatePartnerWashModelPermissionBody,
  UpdatePartnerWashModelPermissionParams,
  UpdatePartnerWashModelPermissionResponse,
  UpdatePlatformWashModelBody,
  UpdatePlatformWashModelConfigurationBody,
  UpdatePlatformWashModelConfigurationParams,
  UpdatePlatformWashModelConfigurationResponse,
  UpdatePlatformWashModelParams,
  UpdatePlatformWashModelResponse,
} from "@workspace/api-zod";
import {
  db,
  partnerWashModelPermissionsTable,
  partnersTable,
  platformWashModelsTable,
  platformWashModelVersionsTable,
  franchiseLocationProposalWashModelsTable,
  franchiseLocationProposalsTable,
  locationBaysTable,
  locationWashModelsTable,
  siteWashModelHistoryTable,
  serviceAddonModelCompatibilitiesTable,
  serviceCatalogItemsTable,
  washModelBayRequirementsTable,
  washModelEquipmentRequirementsTable,
  washModelPricingRulesTable,
  washModelQcTemplatesTable,
  washModelServiceCompatibilitiesTable,
  washModelVehicleTypesTable,
  washModelWorkflowTemplatesTable,
  vehicleTypesTable,
  vehicleTypeProfilesTable,
  washModelsTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { recordTenancyAudit, scopedPartnerIds } from "./tenancy";

const router: IRouter = Router();

const defaultConfigurationSections = [
  "vehicleTypes",
  "facilityRequirements",
  "bayRequirements",
  "equipmentRequirements",
  "serviceCompatibilities",
  "programCompatibility",
  "pricingRules",
  "workflowTemplates",
  "qcTemplates",
  "integrationConfiguration",
];

function getPermissionStateContext(value: typeof partnerWashModelPermissionsTable.$inferSelect) {
  return {
    id: value.id,
    partnerId: value.partnerId,
    platformModelCode: value.platformModelCode,
    permissionStatus: value.permissionStatus,
    validFrom: value.validFrom,
    validTo: value.validTo,
    approvedAt: value.approvedAt,
    revokedReason: value.revokedReason,
  };
}

async function readPlatformModelConfiguration(modelCode: string) {
  const [model] = await db.select().from(platformWashModelsTable)
    .where(eq(platformWashModelsTable.modelCode, modelCode)).limit(1);
  if (!model) return null;

  const [
    vehicleTypes,
    equipmentRequirements,
    bayRequirements,
    serviceCompatibilities,
    pricingRules,
    workflowTemplates,
    qcTemplates,
    versions,
  ] = await Promise.all([
    db.select({
      vehicleTypeCode: washModelVehicleTypesTable.vehicleTypeCode,
      vehicleTypeName: vehicleTypesTable.typeName,
      isSupported: washModelVehicleTypesTable.isSupported,
      requirements: washModelVehicleTypesTable.requirements,
      status: washModelVehicleTypesTable.status,
    })
      .from(washModelVehicleTypesTable)
      .innerJoin(vehicleTypesTable, eq(washModelVehicleTypesTable.vehicleTypeCode, vehicleTypesTable.typeCode))
      .where(eq(washModelVehicleTypesTable.platformModelCode, modelCode))
      .orderBy(asc(washModelVehicleTypesTable.vehicleTypeCode)),
    db.select().from(washModelEquipmentRequirementsTable)
      .where(eq(washModelEquipmentRequirementsTable.platformModelCode, modelCode))
      .orderBy(asc(washModelEquipmentRequirementsTable.equipmentCode)),
    db.select().from(washModelBayRequirementsTable)
      .where(eq(washModelBayRequirementsTable.platformModelCode, modelCode))
      .orderBy(asc(washModelBayRequirementsTable.bayType)),
    db.select({
      serviceId: washModelServiceCompatibilitiesTable.serviceId,
      serviceCode: serviceCatalogItemsTable.code,
      serviceName: serviceCatalogItemsTable.name,
      vehicleTypeCode: washModelServiceCompatibilitiesTable.vehicleTypeCode,
      status: washModelServiceCompatibilitiesTable.status,
      notes: washModelServiceCompatibilitiesTable.notes,
    })
      .from(washModelServiceCompatibilitiesTable)
      .innerJoin(serviceCatalogItemsTable, eq(washModelServiceCompatibilitiesTable.serviceId, serviceCatalogItemsTable.id))
      .where(eq(washModelServiceCompatibilitiesTable.platformModelCode, modelCode))
      .orderBy(asc(serviceCatalogItemsTable.code), asc(washModelServiceCompatibilitiesTable.vehicleTypeCode)),
    db.select().from(washModelPricingRulesTable)
      .where(eq(washModelPricingRulesTable.platformModelCode, modelCode))
      .orderBy(asc(washModelPricingRulesTable.ruleCode)),
    db.select().from(washModelWorkflowTemplatesTable)
      .where(eq(washModelWorkflowTemplatesTable.platformModelCode, modelCode))
      .orderBy(asc(washModelWorkflowTemplatesTable.sequence)),
    db.select().from(washModelQcTemplatesTable)
      .where(eq(washModelQcTemplatesTable.platformModelCode, modelCode))
      .orderBy(asc(washModelQcTemplatesTable.sequence)),
    db.select({
      version: platformWashModelVersionsTable.version,
      approvalStatus: platformWashModelVersionsTable.approvalStatus,
      effectiveFrom: platformWashModelVersionsTable.effectiveFrom,
      effectiveTo: platformWashModelVersionsTable.effectiveTo,
      changeNote: platformWashModelVersionsTable.changeNote,
      createdAt: platformWashModelVersionsTable.createdAt,
      approvedAt: platformWashModelVersionsTable.approvedAt,
    })
      .from(platformWashModelVersionsTable)
      .where(eq(platformWashModelVersionsTable.modelCode, modelCode))
      .orderBy(desc(platformWashModelVersionsTable.version)),
  ]);

  return GetPlatformWashModelsResponseItem.parse({
    modelCode: model.modelCode,
    modelName: model.modelName,
    description: model.description,
    category: model.category,
    icon: model.icon,
    operatingMethod: model.operatingMethod,
    operationMode: model.operationMode,
    parentModelCode: model.parentModelCode,
    isSelectable: model.isSelectable,
    estimatedDurationMinutes: model.estimatedDurationMinutes,
    pricingMethod: model.pricingMethod,
    configurationSections: model.configurationSections,
    facilityRequirements: model.facilityRequirements,
    programCodes: model.programCodes,
    integrationConfiguration: model.integrationConfiguration,
    status: model.status,
    approvalStatus: model.approvalStatus,
    currentVersion: model.currentVersion,
    effectiveFrom: model.effectiveFrom,
    effectiveTo: model.effectiveTo,
    approvedAt: model.approvedAt,
    vehicleTypes,
    equipmentRequirements,
    bayRequirements,
    serviceCompatibilities,
    pricingRules: pricingRules.map((rule) => ({
      ruleCode: rule.ruleCode,
      ruleName: rule.ruleName,
      calculationMethod: rule.calculationMethod,
      vehicleTypeCode: rule.vehicleTypeCode,
      serviceId: rule.serviceId,
      minimumPrice: rule.minimumPrice,
      notes: rule.notes,
      status: rule.status,
    })),
    workflowTemplates: workflowTemplates.map((step) => ({
      stepCode: step.stepCode,
      stepName: step.stepName,
      sequence: step.sequence,
      required: step.required,
      durationMinutes: step.durationMinutes,
      instructions: step.instructions,
      status: step.status,
    })),
    qcTemplates: qcTemplates.map((item) => ({
      checkCode: item.checkCode,
      checkName: item.checkName,
      stage: item.stage,
      sequence: item.sequence,
      required: item.required,
      acceptanceCriteria: item.acceptanceCriteria,
      status: item.status,
    })),
    versions,
  });
}

async function recordCurrentVersion(modelCode: string, changeNote: string, createdBy: string | null) {
  const configuration = await readPlatformModelConfiguration(modelCode);
  if (!configuration) throw new Error("MODEL_NOT_FOUND");
  const alreadyRecorded = await db.select({ id: platformWashModelVersionsTable.id })
    .from(platformWashModelVersionsTable)
    .where(and(
      eq(platformWashModelVersionsTable.modelCode, modelCode),
      eq(platformWashModelVersionsTable.version, configuration.currentVersion),
    ))
    .limit(1);
  if (alreadyRecorded.length) return;
  const snapshot = JSON.parse(JSON.stringify({ ...configuration, versions: undefined })) as Record<string, unknown>;
  const isApproved = configuration.approvalStatus === "approved";
  await db.insert(platformWashModelVersionsTable).values({
    modelCode,
    version: configuration.currentVersion,
    approvalStatus: isApproved ? "approved" : "draft",
    effectiveFrom: configuration.effectiveFrom,
    effectiveTo: configuration.effectiveTo,
    configurationSnapshot: snapshot,
    changeNote,
    createdBy,
    approvedBy: isApproved ? createdBy : null,
    approvedAt: isApproved ? configuration.approvedAt ?? new Date() : null,
  });
}

function normalizeConfiguration(input: ReturnType<typeof UpdatePlatformWashModelConfigurationBody.parse>) {
  return {
    vehicleTypes: input.vehicleTypes ?? [],
    equipmentRequirements: input.equipmentRequirements ?? [],
    bayRequirements: input.bayRequirements ?? [],
    serviceCompatibilities: input.serviceCompatibilities ?? [],
    pricingRules: input.pricingRules ?? [],
    workflowTemplates: input.workflowTemplates ?? [],
    qcTemplates: input.qcTemplates ?? [],
  };
}

class HierarchyError extends Error {}

/** A group gathers concrete models; stations choose a concrete model, never the group. Groups have one level. */
async function hierarchyProblem(modelCode: string, parentModelCode: string | null, isSelectable: boolean, wasSelectable = isSelectable) {
  if (parentModelCode) {
    if (!isSelectable) return "Nhóm mô hình không thể nằm trong một nhóm khác.";
    const [parent] = parentModelCode === modelCode ? [] : await db.select().from(platformWashModelsTable)
      .where(eq(platformWashModelsTable.modelCode, parentModelCode)).limit(1);
    if (!parent || parent.isSelectable || parent.status === "retired") return "Nhóm mô hình đã chọn không tồn tại hoặc không phải là nhóm.";
  }
  if (isSelectable && !wasSelectable) {
    const [child] = await db.select({ code: platformWashModelsTable.modelCode }).from(platformWashModelsTable)
      .where(eq(platformWashModelsTable.parentModelCode, modelCode)).limit(1);
    if (child) return "Nhóm còn mô hình con. Hãy chuyển các mô hình con ra trước.";
  }
  if (!isSelectable && wasSelectable) {
    const [[assigned], [permitted]] = await Promise.all([
      db.select({ id: locationWashModelsTable.id }).from(locationWashModelsTable)
        .innerJoin(washModelsTable, eq(washModelsTable.id, locationWashModelsTable.washModelId))
        .where(eq(washModelsTable.platformModelCode, modelCode)).limit(1),
      db.select({ id: partnerWashModelPermissionsTable.id }).from(partnerWashModelPermissionsTable)
        .where(eq(partnerWashModelPermissionsTable.platformModelCode, modelCode)).limit(1),
    ]);
    if (assigned || permitted) return "Mô hình đã được gán cho trạm hoặc đối tác nên không thể chuyển thành nhóm.";
  }
  return null;
}

async function createPlatformModel(
  input: ReturnType<typeof CreatePlatformWashModelBody.parse>,
  actorId: string | null,
) {
  const modelCode = input.modelCode.trim().toUpperCase();
  const [source] = input.cloneFromModelCode
    ? await db.select().from(platformWashModelsTable)
      .where(eq(platformWashModelsTable.modelCode, input.cloneFromModelCode.trim().toUpperCase())).limit(1)
    : [];
  if (input.cloneFromModelCode && !source) throw new Error("SOURCE_MODEL_NOT_FOUND");

  const hierarchyError = await hierarchyProblem(modelCode, input.parentModelCode ?? null, input.isSelectable ?? true);
  if (hierarchyError) throw new HierarchyError(hierarchyError);

  const [existingWashModel] = await db.select().from(washModelsTable)
    .where(eq(washModelsTable.modelCode, modelCode)).limit(1);
  if (existingWashModel) throw new Error("WASH_MODEL_CODE_CONFLICT");

  const model = await db.transaction(async (tx) => {
    const [created] = await tx.insert(platformWashModelsTable).values({
      modelCode,
      modelName: input.modelName.trim(),
      description: input.description?.trim() ?? "",
      category: input.category.trim(),
      icon: input.icon?.trim() || "Droplets",
      operatingMethod: input.operatingMethod?.trim() ?? "",
      operationMode: input.operationMode ?? source?.operationMode ?? "staffed",
      parentModelCode: input.parentModelCode ?? null,
      isSelectable: input.isSelectable ?? true,
      estimatedDurationMinutes: input.estimatedDurationMinutes ?? null,
      pricingMethod: input.pricingMethod?.trim() ?? "",
      configurationSections: input.configurationSections?.length ? input.configurationSections : defaultConfigurationSections,
      facilityRequirements: input.facilityRequirements ?? {},
      programCodes: input.programCodes ?? [],
      integrationConfiguration: input.integrationConfiguration ?? {},
      status: "draft",
      approvalStatus: "draft",
      currentVersion: 1,
      effectiveFrom: input.effectiveFrom ?? new Date().toISOString().slice(0, 10),
      createdBy: actorId,
    }).returning();
    await tx.insert(washModelsTable).values({
      platformModelCode: modelCode,
      modelCode,
      modelName: created.modelName,
      description: created.description,
      status: "suspended",
    });
    return created;
  });

  if (source) {
    const sourceConfiguration = await readPlatformModelConfiguration(source.modelCode);
    if (sourceConfiguration) {
      const clonedConfiguration = UpdatePlatformWashModelConfigurationBody.parse({
        vehicleTypes: sourceConfiguration.vehicleTypes,
        equipmentRequirements: sourceConfiguration.equipmentRequirements,
        bayRequirements: sourceConfiguration.bayRequirements,
        serviceCompatibilities: sourceConfiguration.serviceCompatibilities,
        pricingRules: sourceConfiguration.pricingRules,
        workflowTemplates: sourceConfiguration.workflowTemplates,
        qcTemplates: sourceConfiguration.qcTemplates,
      });
      const result = await syncWashModelConfiguration(modelCode, normalizeConfiguration(clonedConfiguration));
      if (result.error) throw new Error(result.error);
    }
  }
  await recordCurrentVersion(modelCode, source ? `Bản sao từ ${source.modelCode}` : "Tạo mô hình mới", actorId);
  return readPlatformModelConfiguration(modelCode);
}

async function syncWashModelConfiguration(
  modelCode: string,
  input: ReturnType<typeof UpdatePlatformWashModelConfigurationBody.parse>,
) {
  const configuration = normalizeConfiguration(input);
  const vehicleTypeCodes = configuration.vehicleTypes.map((item) => item.vehicleTypeCode);
  const serviceKeys = configuration.serviceCompatibilities.map((item) => `${item.serviceId}:${item.vehicleTypeCode}`);
  const pricingCodes = configuration.pricingRules.map((item) => item.ruleCode.trim().toUpperCase());
  const equipmentCodes = configuration.equipmentRequirements.map((item) => item.equipmentCode.trim().toUpperCase());
  const bayTypes = configuration.bayRequirements.map((item) => item.bayType);
  const workflowCodes = configuration.workflowTemplates.map((item) => item.stepCode.trim().toUpperCase());
  const qcCodes = configuration.qcTemplates.map((item) => item.checkCode.trim().toUpperCase());

  const unique = (values: string[]) => new Set(values).size === values.length;
  if (
    !unique(vehicleTypeCodes) ||
    !unique(serviceKeys) ||
    !unique(pricingCodes) ||
    !unique(equipmentCodes) ||
    !unique(bayTypes) ||
    !unique(workflowCodes) ||
    !unique(qcCodes)
  ) {
    return { error: "Mỗi loại phương tiện, thiết bị, khoang, quy tắc giá và bước quy trình chỉ được khai báo một lần." } as const;
  }

  const supportedVehicleTypes = new Set(configuration.vehicleTypes
    .filter((item) => item.isSupported && (item.status ?? "active") === "active")
    .map((item) => item.vehicleTypeCode));
  if (
    configuration.serviceCompatibilities.some((item) => !supportedVehicleTypes.has(item.vehicleTypeCode)) ||
    configuration.pricingRules.some((item) => item.vehicleTypeCode && !supportedVehicleTypes.has(item.vehicleTypeCode))
  ) {
    return { error: "Dịch vụ và quy tắc giá phải dùng loại phương tiện đang được mô hình hỗ trợ." } as const;
  }

  const offeredTypes = configuration.vehicleTypes.filter((item) => (item.status ?? "active") === "active").map((item) => item.vehicleTypeCode);
  const [knownTypes, heldTypes] = await Promise.all([
    db.select({ code: vehicleTypesTable.typeCode, status: vehicleTypesTable.status }).from(vehicleTypesTable).where(inArray(vehicleTypesTable.typeCode, vehicleTypeCodes)),
    db.select({ code: washModelVehicleTypesTable.vehicleTypeCode }).from(washModelVehicleTypesTable).where(eq(washModelVehicleTypesTable.platformModelCode, modelCode)),
  ]);
  const held = new Set(heldTypes.map((item) => item.code));
  if (knownTypes.length !== vehicleTypeCodes.length
    || knownTypes.some((type) => type.status !== "active" && offeredTypes.includes(type.code) && !held.has(type.code))) {
    return { error: "Loại xe được chọn không tồn tại hoặc đã ngừng dùng." } as const;
  }

  const serviceIds = [...new Set([
    ...configuration.serviceCompatibilities.map((item) => item.serviceId),
    ...configuration.pricingRules.flatMap((item) => item.serviceId ? [item.serviceId] : []),
  ])];
  if (serviceIds.length) {
    const services = await db.select({ id: serviceCatalogItemsTable.id, status: serviceCatalogItemsTable.status })
      .from(serviceCatalogItemsTable)
      .where(inArray(serviceCatalogItemsTable.id, serviceIds));
    if (services.length !== serviceIds.length || services.some((service) => service.status !== "active")) {
      return { error: "Chỉ có thể gắn dịch vụ đang hoạt động trong danh mục dùng chung." } as const;
    }
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(platformWashModelsTable)
      .where(eq(platformWashModelsTable.modelCode, modelCode)).limit(1);
    if (!before) throw new Error("MODEL_NOT_FOUND");

    await tx.update(washModelVehicleTypesTable).set({ status: "suspended", updatedAt: now })
      .where(eq(washModelVehicleTypesTable.platformModelCode, modelCode));
    await tx.update(washModelEquipmentRequirementsTable).set({ status: "suspended", updatedAt: now })
      .where(eq(washModelEquipmentRequirementsTable.platformModelCode, modelCode));
    await tx.update(washModelBayRequirementsTable).set({ status: "suspended", updatedAt: now })
      .where(eq(washModelBayRequirementsTable.platformModelCode, modelCode));
    await tx.update(washModelServiceCompatibilitiesTable).set({ status: "suspended", updatedAt: now })
      .where(eq(washModelServiceCompatibilitiesTable.platformModelCode, modelCode));
    await tx.update(washModelPricingRulesTable).set({ status: "suspended", updatedAt: now })
      .where(eq(washModelPricingRulesTable.platformModelCode, modelCode));
    await tx.update(washModelWorkflowTemplatesTable).set({ status: "suspended", updatedAt: now })
      .where(eq(washModelWorkflowTemplatesTable.platformModelCode, modelCode));
    await tx.update(washModelQcTemplatesTable).set({ status: "suspended", updatedAt: now })
      .where(eq(washModelQcTemplatesTable.platformModelCode, modelCode));

    for (const item of configuration.vehicleTypes) {
      await tx.insert(washModelVehicleTypesTable).values({
        platformModelCode: modelCode,
        vehicleTypeCode: item.vehicleTypeCode,
        isSupported: item.isSupported,
        requirements: item.requirements ?? {},
        status: item.status ?? "active",
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [washModelVehicleTypesTable.platformModelCode, washModelVehicleTypesTable.vehicleTypeCode],
        set: {
          isSupported: item.isSupported,
          requirements: item.requirements ?? {},
          status: item.status ?? "active",
          updatedAt: now,
        },
      });
    }
    for (const item of configuration.equipmentRequirements) {
      const equipmentCode = item.equipmentCode.trim().toUpperCase();
      await tx.insert(washModelEquipmentRequirementsTable).values({
        platformModelCode: modelCode,
        equipmentCode,
        equipmentName: item.equipmentName.trim(),
        required: item.required,
        minimumQuantity: item.minimumQuantity,
        notes: item.notes ?? "",
        status: item.status ?? "active",
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [washModelEquipmentRequirementsTable.platformModelCode, washModelEquipmentRequirementsTable.equipmentCode],
        set: {
          equipmentName: item.equipmentName.trim(),
          required: item.required,
          minimumQuantity: item.minimumQuantity,
          notes: item.notes ?? "",
          status: item.status ?? "active",
          updatedAt: now,
        },
      });
    }
    for (const item of configuration.bayRequirements) {
      await tx.insert(washModelBayRequirementsTable).values({
        platformModelCode: modelCode,
        bayType: item.bayType,
        minimumCount: item.minimumCount,
        required: item.required,
        notes: item.notes ?? "",
        status: item.status ?? "active",
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [washModelBayRequirementsTable.platformModelCode, washModelBayRequirementsTable.bayType],
        set: {
          minimumCount: item.minimumCount,
          required: item.required,
          notes: item.notes ?? "",
          status: item.status ?? "active",
          updatedAt: now,
        },
      });
    }
    for (const item of configuration.serviceCompatibilities) {
      await tx.insert(washModelServiceCompatibilitiesTable).values({
        platformModelCode: modelCode,
        serviceId: item.serviceId,
        vehicleTypeCode: item.vehicleTypeCode,
        status: item.status ?? "active",
        notes: item.notes ?? "",
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [
          washModelServiceCompatibilitiesTable.platformModelCode,
          washModelServiceCompatibilitiesTable.serviceId,
          washModelServiceCompatibilitiesTable.vehicleTypeCode,
        ],
        set: { status: item.status ?? "active", notes: item.notes ?? "", updatedAt: now },
      });
    }
    for (const item of configuration.pricingRules) {
      const ruleCode = item.ruleCode.trim().toUpperCase();
      await tx.insert(washModelPricingRulesTable).values({
        platformModelCode: modelCode,
        ruleCode,
        ruleName: item.ruleName.trim(),
        calculationMethod: item.calculationMethod,
        vehicleTypeCode: item.vehicleTypeCode,
        serviceId: item.serviceId,
        minimumPrice: item.minimumPrice,
        notes: item.notes ?? "",
        status: item.status ?? "active",
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [washModelPricingRulesTable.platformModelCode, washModelPricingRulesTable.ruleCode],
        set: {
          ruleName: item.ruleName.trim(),
          calculationMethod: item.calculationMethod,
          vehicleTypeCode: item.vehicleTypeCode,
          serviceId: item.serviceId,
          minimumPrice: item.minimumPrice,
          notes: item.notes ?? "",
          status: item.status ?? "active",
          updatedAt: now,
        },
      });
    }
    for (const item of configuration.workflowTemplates) {
      const stepCode = item.stepCode.trim().toUpperCase();
      await tx.insert(washModelWorkflowTemplatesTable).values({
        platformModelCode: modelCode,
        stepCode,
        stepName: item.stepName.trim(),
        sequence: item.sequence,
        required: item.required,
        durationMinutes: item.durationMinutes,
        instructions: item.instructions ?? "",
        status: item.status ?? "active",
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [washModelWorkflowTemplatesTable.platformModelCode, washModelWorkflowTemplatesTable.stepCode],
        set: {
          stepName: item.stepName.trim(),
          sequence: item.sequence,
          required: item.required,
          durationMinutes: item.durationMinutes,
          instructions: item.instructions ?? "",
          status: item.status ?? "active",
          updatedAt: now,
        },
      });
    }
    for (const item of configuration.qcTemplates) {
      const checkCode = item.checkCode.trim().toUpperCase();
      await tx.insert(washModelQcTemplatesTable).values({
        platformModelCode: modelCode,
        checkCode,
        checkName: item.checkName.trim(),
        stage: item.stage.trim(),
        sequence: item.sequence,
        required: item.required,
        acceptanceCriteria: item.acceptanceCriteria ?? "",
        status: item.status ?? "active",
        updatedAt: now,
      }).onConflictDoUpdate({
        target: [washModelQcTemplatesTable.platformModelCode, washModelQcTemplatesTable.checkCode],
        set: {
          checkName: item.checkName.trim(),
          stage: item.stage.trim(),
          sequence: item.sequence,
          required: item.required,
          acceptanceCriteria: item.acceptanceCriteria ?? "",
          status: item.status ?? "active",
          updatedAt: now,
        },
      });
    }

  });

  return { error: null } as const;
}

router.get(
  "/v1/tenancy/platform-wash-models",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (_req, res, next): Promise<void> => {
    try {
      const models = await db.select({ modelCode: platformWashModelsTable.modelCode })
        .from(platformWashModelsTable)
        .orderBy(asc(platformWashModelsTable.modelCode));
      const configurations = await Promise.all(models.map((model) => readPlatformModelConfiguration(model.modelCode)));
      res.json(GetPlatformWashModelsResponse.parse(configurations.filter(Boolean)));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/platform-wash-models",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreatePlatformWashModelBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const configuration = await createPlatformModel(parsed.data, context.user.id);
      await recordTenancyAudit(context, "create", "platform_wash_model", parsed.data.modelCode.toUpperCase(), {
        status: "draft",
        category: parsed.data.category,
        clonedFrom: parsed.data.cloneFromModelCode ?? null,
      });
      res.status(201).json(configuration);
    } catch (error) {
      if (error instanceof HierarchyError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if ((error as { code?: string })?.code === "23505") {
        res.status(409).json({ error: "Mã mô hình đã được sử dụng." });
        return;
      }
      if ((error as Error)?.message === "SOURCE_MODEL_NOT_FOUND") {
        res.status(404).json({ error: "Không tìm thấy mô hình nguồn để sao chép." });
        return;
      }
      if ((error as Error)?.message === "WASH_MODEL_CODE_CONFLICT") {
        res.status(409).json({ error: "Mã mô hình đã được dùng làm danh mục mẫu rửa độc lập." });
        return;
      }
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/platform-wash-models/:modelCode",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdatePlatformWashModelParams.safeParse(req.params);
      const parsed = UpdatePlatformWashModelBody.safeParse(req.body);
      if (!params.success || !parsed.success || !Object.keys(parsed.data ?? {}).length) {
        const errorMessage = !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update.";
        res.status(400).json({ error: errorMessage });
        return;
      }
      const [before] = await db.select().from(platformWashModelsTable)
        .where(eq(platformWashModelsTable.modelCode, params.data.modelCode)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Platform wash model not found." });
        return;
      }
      const requestedStatus = parsed.data.status ?? before.status;
      if (before.status === "draft" && requestedStatus === "active") {
        res.status(409).json({ error: "Mô hình nháp cần được duyệt bằng thao tác phê duyệt riêng." });
        return;
      }
      if (before.status === "retired" && requestedStatus !== "retired") {
        res.status(409).json({ error: "Mô hình đã ngừng vĩnh viễn không thể kích hoạt lại." });
        return;
      }
      if (requestedStatus === "draft" && before.status !== "draft") {
        res.status(409).json({ error: "Không thể chuyển mô hình đã công bố trở lại trạng thái nháp." });
        return;
      }
      if (before.status === "draft" && requestedStatus !== "draft" && requestedStatus !== "retired") {
        res.status(409).json({ error: "Chỉ có thể duyệt mô hình nháp hoặc ngừng mô hình." });
        return;
      }
      if (requestedStatus === "active" && before.approvalStatus !== "approved") {
        res.status(409).json({ error: "Chỉ phiên bản đã được duyệt mới có thể hoạt động." });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const parentModelCode = parsed.data.parentModelCode === undefined ? before.parentModelCode : parsed.data.parentModelCode;
      const isSelectable = parsed.data.isSelectable ?? before.isSelectable;
      if (parentModelCode !== before.parentModelCode || isSelectable !== before.isSelectable) {
        const problem = await hierarchyProblem(before.modelCode, parentModelCode, isSelectable, before.isSelectable);
        if (problem) {
          res.status(409).json({ error: problem });
          return;
        }
      }
      const nextVersion = before.currentVersion + 1;
      const approvedAt = requestedStatus === "active" ? new Date() : before.approvedAt;
      const [updated] = await db.update(platformWashModelsTable).set({
        modelName: parsed.data.modelName?.trim() ?? before.modelName,
        description: parsed.data.description?.trim() ?? before.description,
        category: parsed.data.category?.trim() ?? before.category,
        icon: parsed.data.icon?.trim() ?? before.icon,
        operatingMethod: parsed.data.operatingMethod?.trim() ?? before.operatingMethod,
        operationMode: parsed.data.operationMode ?? before.operationMode,
        parentModelCode,
        isSelectable,
        estimatedDurationMinutes: parsed.data.estimatedDurationMinutes === undefined
          ? before.estimatedDurationMinutes
          : parsed.data.estimatedDurationMinutes,
        pricingMethod: parsed.data.pricingMethod?.trim() ?? before.pricingMethod,
        configurationSections: parsed.data.configurationSections ?? before.configurationSections,
        facilityRequirements: parsed.data.facilityRequirements ?? before.facilityRequirements,
        programCodes: parsed.data.programCodes ?? before.programCodes,
        integrationConfiguration: parsed.data.integrationConfiguration ?? before.integrationConfiguration,
        effectiveFrom: parsed.data.effectiveFrom ?? before.effectiveFrom,
        effectiveTo: parsed.data.effectiveTo === undefined ? before.effectiveTo : parsed.data.effectiveTo,
        status: requestedStatus,
        approvalStatus: requestedStatus === "active" ? "approved" : before.approvalStatus,
        currentVersion: nextVersion,
        approvedBy: requestedStatus === "active" ? context.user.id : before.approvedBy,
        approvedAt,
        updatedAt: new Date(),
      }).where(eq(platformWashModelsTable.modelCode, before.modelCode)).returning();
      await db.update(washModelsTable).set({
        modelName: updated.modelName,
        description: updated.description,
        status: requestedStatus === "active" && isSelectable ? "active" : "suspended",
        updatedAt: new Date(),
      }).where(eq(washModelsTable.platformModelCode, before.modelCode));
      await recordCurrentVersion(before.modelCode, parsed.data.changeNote ?? "Cập nhật hồ sơ mô hình", context.user.id);
      await recordTenancyAudit(
        context,
        "update",
        "platform_wash_model",
        before.modelCode,
        { modelName: updated.modelName, status: updated.status, version: updated.currentVersion },
        { modelName: before.modelName, status: before.status, version: before.currentVersion },
      );
      const configuration = await readPlatformModelConfiguration(before.modelCode);
      res.json(UpdatePlatformWashModelResponse.parse(configuration));
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/v1/tenancy/platform-wash-models/:modelCode",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdatePlatformWashModelConfigurationParams.safeParse(req.params);
      const parsed = UpdatePlatformWashModelConfigurationBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        const errorMessage = !params.success ? params.error.message : parsed.success ? "Invalid configuration." : parsed.error.message;
        res.status(400).json({ error: errorMessage });
        return;
      }
      const [model] = await db.select().from(platformWashModelsTable)
        .where(eq(platformWashModelsTable.modelCode, params.data.modelCode)).limit(1);
      if (!model) {
        res.status(404).json({ error: "Platform wash model not found." });
        return;
      }
      if (model.status === "retired") {
        res.status(409).json({ error: "Không thể chỉnh sửa mô hình đã ngừng vĩnh viễn." });
        return;
      }
      const result = await syncWashModelConfiguration(params.data.modelCode, normalizeConfiguration(parsed.data));
      if (result.error) {
        res.status(400).json({ error: result.error });
        return;
      }
      await db.update(platformWashModelsTable).set({
        currentVersion: model.currentVersion + 1,
        updatedAt: new Date(),
      }).where(eq(platformWashModelsTable.modelCode, model.modelCode));
      const context = res.locals.accessContext as AccessContext;
      await recordCurrentVersion(model.modelCode, "Cập nhật cấu hình vận hành", context.user.id);
      await recordTenancyAudit(
        context,
        "update",
        "platform_wash_model_configuration",
        model.modelCode,
        { modelCode: model.modelCode, changedSections: Object.keys(parsed.data) },
      );
      const configuration = await readPlatformModelConfiguration(model.modelCode);
      res.json(UpdatePlatformWashModelConfigurationResponse.parse(configuration));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/platform-wash-models/:modelCode/duplicate",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = DuplicatePlatformWashModelParams.safeParse(req.params);
      const parsed = DuplicatePlatformWashModelBody.safeParse(req.body);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [source] = await db.select().from(platformWashModelsTable)
        .where(eq(platformWashModelsTable.modelCode, params.data.modelCode)).limit(1);
      if (!source || source.status === "retired") {
        res.status(404).json({ error: "Không tìm thấy mô hình nguồn có thể sao chép." });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const createInput = CreatePlatformWashModelBody.parse({
        modelCode: parsed.data.modelCode,
        modelName: parsed.data.modelName,
        description: source.description,
        category: source.category,
        icon: source.icon,
        operatingMethod: source.operatingMethod,
        operationMode: source.operationMode,
        parentModelCode: source.parentModelCode,
        isSelectable: source.isSelectable,
        estimatedDurationMinutes: source.estimatedDurationMinutes,
        pricingMethod: source.pricingMethod,
        configurationSections: source.configurationSections,
        facilityRequirements: source.facilityRequirements,
        programCodes: source.programCodes,
        integrationConfiguration: source.integrationConfiguration,
        effectiveFrom: parsed.data.effectiveFrom ?? new Date().toISOString().slice(0, 10),
        cloneFromModelCode: source.modelCode,
      });
      const configuration = await createPlatformModel(createInput, context.user.id);
      await recordTenancyAudit(context, "create", "platform_wash_model", parsed.data.modelCode.toUpperCase(), {
        status: "draft",
        clonedFrom: source.modelCode,
      });
      res.status(201).json(configuration);
    } catch (error) {
      if (error instanceof HierarchyError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if ((error as { code?: string })?.code === "23505") {
        res.status(409).json({ error: "Mã mô hình đã được sử dụng." });
        return;
      }
      if ((error as Error)?.message === "WASH_MODEL_CODE_CONFLICT") {
        res.status(409).json({ error: "Mã mô hình đã được dùng làm danh mục mẫu rửa độc lập." });
        return;
      }
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/platform-wash-models/:modelCode/approve",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = ApprovePlatformWashModelParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const [model] = await db.select().from(platformWashModelsTable)
        .where(eq(platformWashModelsTable.modelCode, params.data.modelCode)).limit(1);
      if (!model || model.status !== "draft" || model.approvalStatus !== "draft") {
        res.status(409).json({ error: "Chỉ có thể phê duyệt mô hình đang ở trạng thái nháp." });
        return;
      }
      if (!model.modelName.trim() || !model.category.trim() || !model.operatingMethod.trim()) {
        res.status(400).json({ error: "Cần hoàn tất tên, nhóm mô hình và phương pháp vận hành trước khi duyệt." });
        return;
      }
      const current = await readPlatformModelConfiguration(model.modelCode);
      if (!current) {
        res.status(404).json({ error: "Không tìm thấy cấu hình mô hình." });
        return;
      }
      if (model.configurationSections.includes("vehicleTypes") && !current.vehicleTypes.some((item) => item.isSupported && item.status === "active")) {
        res.status(400).json({ error: "Cần khai báo ít nhất một loại phương tiện được hỗ trợ." });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const now = new Date();
      await db.transaction(async (tx) => {
        await tx.update(platformWashModelsTable).set({
          status: "active",
          approvalStatus: "approved",
          approvedBy: context.user.id,
          approvedAt: now,
          updatedAt: now,
        }).where(eq(platformWashModelsTable.modelCode, model.modelCode));
        await tx.update(washModelsTable).set({
          status: model.isSelectable ? "active" : "suspended",
          updatedAt: now,
        }).where(eq(washModelsTable.platformModelCode, model.modelCode));
        await tx.update(platformWashModelVersionsTable).set({
          approvalStatus: "approved",
          approvedBy: context.user.id,
          approvedAt: now,
        }).where(and(
          eq(platformWashModelVersionsTable.modelCode, model.modelCode),
          eq(platformWashModelVersionsTable.version, model.currentVersion),
        ));
      });
      await recordCurrentVersion(model.modelCode, "Phiên bản được phê duyệt và kích hoạt", context.user.id);
      await recordTenancyAudit(context, "approve", "platform_wash_model", model.modelCode, {
        status: "active",
        version: model.currentVersion,
      });
      res.json(ApprovePlatformWashModelResponse.parse(await readPlatformModelConfiguration(model.modelCode)));
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/v1/tenancy/platform-wash-models/:modelCode",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = DeletePlatformWashModelParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const modelCode = params.data.modelCode;
      const [model] = await db.select().from(platformWashModelsTable)
        .where(eq(platformWashModelsTable.modelCode, modelCode)).limit(1);
      if (!model) {
        res.status(404).json({ error: "Platform wash model not found." });
        return;
      }
      const variants = await db.select({ id: washModelsTable.id }).from(washModelsTable)
        .where(eq(washModelsTable.platformModelCode, modelCode));
      const variantIds = variants.map((item) => item.id);
      const [
        locationAssignment,
        proposalAssignment,
        partnerPermission,
        vehicleProfile,
        assignmentHistory,
        locationBayReference,
        legacyProposalReference,
        addonCompatibility,
      ] = await Promise.all([
        db.select({ id: locationWashModelsTable.id }).from(locationWashModelsTable)
          .where(or(
            eq(locationWashModelsTable.platformModelCode, modelCode),
            ...(variantIds.length ? [inArray(locationWashModelsTable.washModelId, variantIds)] : []),
          )).limit(1),
        db.select({ id: franchiseLocationProposalWashModelsTable.id }).from(franchiseLocationProposalWashModelsTable)
          .where(eq(franchiseLocationProposalWashModelsTable.platformModelCode, modelCode)).limit(1),
        db.select({ id: partnerWashModelPermissionsTable.id }).from(partnerWashModelPermissionsTable)
          .where(eq(partnerWashModelPermissionsTable.platformModelCode, modelCode)).limit(1),
        db.select({ typeCode: vehicleTypeProfilesTable.typeCode }).from(vehicleTypeProfilesTable)
          .where(arrayContains(vehicleTypeProfilesTable.supportedWashModels, [modelCode])).limit(1),
        variantIds.length
          ? db.select({ id: siteWashModelHistoryTable.id }).from(siteWashModelHistoryTable)
            .where(inArray(siteWashModelHistoryTable.assignmentId, variantIds)).limit(1)
          : Promise.resolve([]),
        variantIds.length
          ? db.select({ id: locationBaysTable.id }).from(locationBaysTable)
            .where(inArray(locationBaysTable.washModelId, variantIds)).limit(1)
          : Promise.resolve([]),
        variantIds.length
          ? db.select({ id: franchiseLocationProposalsTable.id }).from(franchiseLocationProposalsTable)
            .where(inArray(franchiseLocationProposalsTable.washModelId, variantIds)).limit(1)
          : Promise.resolve([]),
        db.select({ id: serviceAddonModelCompatibilitiesTable.id })
          .from(serviceAddonModelCompatibilitiesTable)
          .where(eq(serviceAddonModelCompatibilitiesTable.platformModelCode, modelCode)).limit(1),
      ]);
      if (
        locationAssignment.length ||
        proposalAssignment.length ||
        partnerPermission.length ||
        vehicleProfile.length ||
        assignmentHistory.length ||
        locationBayReference.length ||
        legacyProposalReference.length ||
        addonCompatibility.length
      ) {
        res.status(409).json({ error: "Mô hình đã được gán hoặc tham chiếu. Hãy ngừng sử dụng để giữ nguyên lịch sử." });
        return;
      }
      await db.transaction(async (tx) => {
        await tx.delete(washModelVehicleTypesTable).where(eq(washModelVehicleTypesTable.platformModelCode, modelCode));
        await tx.delete(washModelEquipmentRequirementsTable).where(eq(washModelEquipmentRequirementsTable.platformModelCode, modelCode));
        await tx.delete(washModelBayRequirementsTable).where(eq(washModelBayRequirementsTable.platformModelCode, modelCode));
        await tx.delete(washModelServiceCompatibilitiesTable).where(eq(washModelServiceCompatibilitiesTable.platformModelCode, modelCode));
        await tx.delete(washModelPricingRulesTable).where(eq(washModelPricingRulesTable.platformModelCode, modelCode));
        await tx.delete(washModelWorkflowTemplatesTable).where(eq(washModelWorkflowTemplatesTable.platformModelCode, modelCode));
        await tx.delete(washModelQcTemplatesTable).where(eq(washModelQcTemplatesTable.platformModelCode, modelCode));
        await tx.delete(platformWashModelVersionsTable).where(eq(platformWashModelVersionsTable.modelCode, modelCode));
        await tx.delete(washModelsTable).where(eq(washModelsTable.platformModelCode, modelCode));
        await tx.delete(platformWashModelsTable).where(eq(platformWashModelsTable.modelCode, modelCode));
      });
      await recordTenancyAudit(res.locals.accessContext as AccessContext, "delete", "platform_wash_model", modelCode, {
        deletedStatus: model.status,
        currentVersion: model.currentVersion,
      });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/tenancy/partner-wash-model-permissions",
  requirePermission("tenancy.read"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ListPartnerWashModelPermissionsQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const partnerIds = await scopedPartnerIds(context);
      if (!context.isPlatformAdmin && !partnerIds?.length) {
        res.json(ListPartnerWashModelPermissionsResponse.parse({ permissions: [] }));
        return;
      }
      if (!context.isPlatformAdmin && parsed.data.partnerId && !partnerIds?.includes(parsed.data.partnerId)) {
        res.status(404).json({ error: "Partner not found in the current scope." });
        return;
      }
      const filters = [];
      if (parsed.data.partnerId) filters.push(eq(partnerWashModelPermissionsTable.partnerId, parsed.data.partnerId));
      if (!context.isPlatformAdmin && partnerIds?.length) {
        filters.push(inArray(partnerWashModelPermissionsTable.partnerId, partnerIds));
      }
      const rows = await db.select({
        permission: partnerWashModelPermissionsTable,
        partnerName: partnersTable.partnerName,
        modelName: platformWashModelsTable.modelName,
      })
        .from(partnerWashModelPermissionsTable)
        .innerJoin(partnersTable, eq(partnerWashModelPermissionsTable.partnerId, partnersTable.id))
        .innerJoin(platformWashModelsTable, eq(partnerWashModelPermissionsTable.platformModelCode, platformWashModelsTable.modelCode))
        .where(filters.length ? and(...filters) : undefined)
        .orderBy(asc(partnersTable.partnerName), asc(platformWashModelsTable.modelCode), asc(partnerWashModelPermissionsTable.validFrom));
      res.json(ListPartnerWashModelPermissionsResponse.parse({
        permissions: rows.map((row) => ({
          ...getPermissionStateContext(row.permission),
          partnerName: row.partnerName,
          modelName: row.modelName,
        })),
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/tenancy/partners/:partnerId/wash-model-permissions",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = CreatePartnerWashModelPermissionParams.safeParse(req.params);
      const parsed = CreatePartnerWashModelPermissionBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        const errorMessage = !params.success ? params.error.message : parsed.success ? "Invalid permission." : parsed.error.message;
        res.status(400).json({ error: errorMessage });
        return;
      }
      const [partner] = await db.select({ id: partnersTable.id, partnerName: partnersTable.partnerName })
        .from(partnersTable).where(eq(partnersTable.id, params.data.partnerId)).limit(1);
      const [model] = await db.select().from(platformWashModelsTable)
        .where(and(
          eq(platformWashModelsTable.modelCode, parsed.data.platformModelCode),
          eq(platformWashModelsTable.status, "active"),
          eq(platformWashModelsTable.approvalStatus, "approved"),
          eq(platformWashModelsTable.isSelectable, true),
        )).limit(1);
      if (!partner || !model) {
        res.status(404).json({ error: !partner ? "Partner not found." : "Active platform wash model not found." });
        return;
      }
      const validFrom = new Date(parsed.data.validFrom);
      const validTo = parsed.data.validTo ? new Date(parsed.data.validTo) : null;
      if (validTo && validTo < validFrom) {
        res.status(400).json({ error: "Permission end date must be on or after its start date." });
        return;
      }
      const [existing] = await db.select({ id: partnerWashModelPermissionsTable.id })
        .from(partnerWashModelPermissionsTable)
        .where(and(
          eq(partnerWashModelPermissionsTable.partnerId, partner.id),
          eq(partnerWashModelPermissionsTable.platformModelCode, model.modelCode),
          eq(partnerWashModelPermissionsTable.permissionStatus, "active"),
        )).limit(1);
      if (existing) {
        res.status(409).json({ error: "An active permission already exists for this partner and model." });
        return;
      }
      const context = res.locals.accessContext as AccessContext;
      const [permission] = await db.insert(partnerWashModelPermissionsTable).values({
        partnerId: partner.id,
        platformModelCode: model.modelCode,
        permissionStatus: "active",
        validFrom,
        validTo,
        approvedBy: context.user.id,
        approvedAt: new Date(),
        createdBy: context.user.id,
      }).returning();
      await recordTenancyAudit(context, "grant", "partner_wash_model_permission", permission.id, {
        partnerId: partner.id,
        platformModelCode: model.modelCode,
        validFrom: validFrom.toISOString(),
        validTo: validTo?.toISOString() ?? null,
      });
      res.status(201).json(UpdatePartnerWashModelPermissionResponse.parse({
        ...getPermissionStateContext(permission),
        partnerName: partner.partnerName,
        modelName: model.modelName,
      }));
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === "23505") {
        res.status(409).json({ error: "An active permission already exists for this partner and model." });
        return;
      }
      next(error);
    }
  },
);

router.patch(
  "/v1/tenancy/partner-wash-model-permissions/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdatePartnerWashModelPermissionParams.safeParse(req.params);
      const parsed = UpdatePartnerWashModelPermissionBody.safeParse(req.body);
      if (!params.success || !parsed.success || !Object.keys(parsed.data ?? {}).length) {
        const errorMessage = !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update.";
        res.status(400).json({ error: errorMessage });
        return;
      }
      const [before] = await db.select().from(partnerWashModelPermissionsTable)
        .where(eq(partnerWashModelPermissionsTable.id, params.data.id)).limit(1);
      if (!before) {
        res.status(404).json({ error: "Partner wash model permission not found." });
        return;
      }
      const validTo = parsed.data.validTo === undefined
        ? before.validTo
        : parsed.data.validTo
          ? new Date(parsed.data.validTo)
          : null;
      if (validTo && validTo < before.validFrom) {
        res.status(400).json({ error: "Permission end date must be on or after its start date." });
        return;
      }
      const [permission] = await db.update(partnerWashModelPermissionsTable).set({
        ...parsed.data,
        validTo,
        revokedReason: parsed.data.revokedReason?.trim() ?? before.revokedReason,
        updatedAt: new Date(),
      }).where(eq(partnerWashModelPermissionsTable.id, before.id)).returning();
      const [partner, model] = await Promise.all([
        db.select({ partnerName: partnersTable.partnerName }).from(partnersTable)
          .where(eq(partnersTable.id, permission.partnerId)).limit(1).then((rows) => rows[0]),
        db.select({ modelName: platformWashModelsTable.modelName }).from(platformWashModelsTable)
          .where(eq(platformWashModelsTable.modelCode, permission.platformModelCode)).limit(1).then((rows) => rows[0]),
      ]);
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        permission.permissionStatus === "inactive" ? "revoke" : "update",
        "partner_wash_model_permission",
        permission.id,
        { permissionStatus: permission.permissionStatus, validTo: permission.validTo?.toISOString() ?? null, revokedReason: permission.revokedReason },
        { permissionStatus: before.permissionStatus, validTo: before.validTo?.toISOString() ?? null, revokedReason: before.revokedReason },
      );
      res.json(UpdatePartnerWashModelPermissionResponse.parse({
        ...getPermissionStateContext(permission),
        partnerName: partner?.partnerName ?? "",
        modelName: model?.modelName ?? "",
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/franchise/available-wash-models",
  requirePermission("franchise.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const context = res.locals.accessContext as AccessContext;
      const models = await db.select().from(platformWashModelsTable)
        .where(and(
          eq(platformWashModelsTable.status, "active"),
          eq(platformWashModelsTable.approvalStatus, "approved"),
          eq(platformWashModelsTable.isSelectable, true),
        ))
        .orderBy(asc(platformWashModelsTable.modelCode));
      if (context.isPlatformAdmin) {
        res.json(ListAvailableWashModelsResponse.parse(models.map((model) => ({
          platformModelCode: model.modelCode,
          modelName: model.modelName,
          description: model.description,
          operatingMethod: model.operatingMethod,
          pricingMethod: model.pricingMethod,
        }))));
        return;
      }
      const partnerIds = await scopedPartnerIds(context);
      if (!partnerIds?.length) {
        res.json(ListAvailableWashModelsResponse.parse([]));
        return;
      }
      const now = new Date();
      const permissions = await db.select({ modelCode: partnerWashModelPermissionsTable.platformModelCode })
        .from(partnerWashModelPermissionsTable)
        .where(and(
          inArray(partnerWashModelPermissionsTable.partnerId, partnerIds),
          eq(partnerWashModelPermissionsTable.permissionStatus, "active"),
          lte(partnerWashModelPermissionsTable.validFrom, now),
          or(isNull(partnerWashModelPermissionsTable.validTo), gte(partnerWashModelPermissionsTable.validTo, now)),
        ));
      const authorizedCodes = new Set(permissions.map((permission) => permission.modelCode));
      res.json(ListAvailableWashModelsResponse.parse(models
        .filter((model) => authorizedCodes.has(model.modelCode))
        .map((model) => ({
          platformModelCode: model.modelCode,
          modelName: model.modelName,
          description: model.description,
          operatingMethod: model.operatingMethod,
          pricingMethod: model.pricingMethod,
        }))));
    } catch (error) {
      next(error);
    }
  },
);

export default router;
