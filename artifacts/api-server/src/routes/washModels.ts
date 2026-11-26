import { Router, type IRouter } from "express";
import { and, asc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import {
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
  serviceCatalogItemsTable,
  washModelBayRequirementsTable,
  washModelEquipmentRequirementsTable,
  washModelPricingRulesTable,
  washModelQcTemplatesTable,
  washModelServiceCompatibilitiesTable,
  washModelVehicleTypesTable,
  washModelWorkflowTemplatesTable,
  vehicleTypesTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { recordTenancyAudit, scopedPartnerIds } from "./tenancy";

const router: IRouter = Router();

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
  ]);

  return GetPlatformWashModelsResponseItem.parse({
    modelCode: model.modelCode,
    modelName: model.modelName,
    description: model.description,
    operatingMethod: model.operatingMethod,
    pricingMethod: model.pricingMethod,
    status: model.status,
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
  });
}

async function syncWashModelConfiguration(
  modelCode: string,
  input: ReturnType<typeof UpdatePlatformWashModelConfigurationBody.parse>,
) {
  const vehicleTypeCodes = input.vehicleTypes.map((item) => item.vehicleTypeCode);
  const serviceKeys = input.serviceCompatibilities.map((item) => `${item.serviceId}:${item.vehicleTypeCode}`);
  const pricingCodes = input.pricingRules.map((item) => item.ruleCode.trim().toUpperCase());
  const equipmentCodes = input.equipmentRequirements.map((item) => item.equipmentCode.trim().toUpperCase());
  const bayTypes = input.bayRequirements.map((item) => item.bayType);
  const workflowCodes = input.workflowTemplates.map((item) => item.stepCode.trim().toUpperCase());
  const qcCodes = input.qcTemplates.map((item) => item.checkCode.trim().toUpperCase());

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

  const supportedVehicleTypes = new Set(input.vehicleTypes
    .filter((item) => item.isSupported && (item.status ?? "active") === "active")
    .map((item) => item.vehicleTypeCode));
  if (
    input.serviceCompatibilities.some((item) => !supportedVehicleTypes.has(item.vehicleTypeCode)) ||
    input.pricingRules.some((item) => item.vehicleTypeCode && !supportedVehicleTypes.has(item.vehicleTypeCode))
  ) {
    return { error: "Dịch vụ và quy tắc giá phải dùng loại phương tiện đang được mô hình hỗ trợ." } as const;
  }

  const serviceIds = [...new Set([
    ...input.serviceCompatibilities.map((item) => item.serviceId),
    ...input.pricingRules.flatMap((item) => item.serviceId ? [item.serviceId] : []),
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

    for (const item of input.vehicleTypes) {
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
    for (const item of input.equipmentRequirements) {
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
    for (const item of input.bayRequirements) {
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
    for (const item of input.serviceCompatibilities) {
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
    for (const item of input.pricingRules) {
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
    for (const item of input.workflowTemplates) {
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
    for (const item of input.qcTemplates) {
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
      const [updated] = await db.update(platformWashModelsTable).set({
        ...parsed.data,
        modelName: parsed.data.modelName?.trim(),
        description: parsed.data.description?.trim(),
        operatingMethod: parsed.data.operatingMethod?.trim(),
        pricingMethod: parsed.data.pricingMethod?.trim(),
        updatedAt: new Date(),
      }).where(eq(platformWashModelsTable.modelCode, before.modelCode)).returning();
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
        "update",
        "platform_wash_model",
        before.modelCode,
        { modelName: updated.modelName, status: updated.status },
        { modelName: before.modelName, status: before.status },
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
      const [model] = await db.select({ modelCode: platformWashModelsTable.modelCode })
        .from(platformWashModelsTable)
        .where(eq(platformWashModelsTable.modelCode, params.data.modelCode)).limit(1);
      if (!model) {
        res.status(404).json({ error: "Platform wash model not found." });
        return;
      }
      const result = await syncWashModelConfiguration(params.data.modelCode, parsed.data);
      if (result.error) {
        res.status(400).json({ error: result.error });
        return;
      }
      await recordTenancyAudit(
        res.locals.accessContext as AccessContext,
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
        .where(eq(platformWashModelsTable.status, "active"))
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
