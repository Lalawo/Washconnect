import { Router, type IRouter } from "express";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  CreatePaymentMethodBody,
  CreatePaymentProviderBody,
  GetLocationCashSettingParams,
  GetLocationCashSettingResponse,
  GetLocationPaymentConfigurationParams,
  GetLocationPaymentConfigurationResponse,
  GetPartnerPaymentConfigurationParams,
  GetPartnerPaymentConfigurationResponse,
  GetPlatformPaymentConfigurationResponse,
  SetLocationPaymentMethodBody,
  SetLocationPaymentMethodParams,
  SetLocationPaymentMethodResponse,
  UpdateLocationCashSettingBody,
  UpdateLocationCashSettingParams,
  UpdateLocationCashSettingResponse,
  SetPartnerPaymentMethodBody,
  SetPartnerPaymentMethodParams,
  SetPartnerPaymentMethodResponse,
  UpdatePaymentMethodBody,
  UpdatePaymentMethodParams,
  UpdatePaymentMethodResponse,
  UpdatePaymentProviderBody,
  UpdatePaymentProviderParams,
  UpdatePaymentProviderResponse,
} from "@workspace/api-zod";
import {
  appUsersTable,
  db,
  locationPaymentMethodsTable,
  locationsTable,
  partnerPaymentMethodsTable,
  partnerBrandsTable,
  partnersTable,
  paymentMethodsTable,
  paymentProviderMethodsTable,
  paymentProvidersTable,
} from "@workspace/db";
import { canManageLocation, visibleLocations } from "./tenancy";
import { BankQrInput, VIETQR_BANKS, readBankQr } from "../lib/bankQr";
import { getAccessContextForRequest, requirePermission, type AccessContext } from "../lib/access-control";
import {
  evaluateLocationPaymentMethod,
  paymentProviderSummary,
  paymentScopesAllow,
} from "../lib/paymentConfigurationPolicy";

const router: IRouter = Router();
const readPlatform = requirePermission("payment_config.read", { platformOnly: true });
const writePlatform = requirePermission("payment_config.write", { platformOnly: true });
const readScoped = requirePermission("payment_config.read");
const writeScoped = requirePermission("payment_config.write");

type MethodRow = typeof paymentMethodsTable.$inferSelect;
type ProviderRow = typeof paymentProvidersTable.$inferSelect;

function connectionStatus(provider: ProviderRow) {
  if (provider.status === "suspended") return "suspended";
  return provider.endpointUrl && provider.credentialSecretRef ? "unverified" : "not_configured";
}

async function hasPartnerScope(context: AccessContext, partnerId: string, requireManage = false) {
  if (context.isPlatformAdmin) return true;
  const [partner] = await db.select({
    organizationId: partnersTable.organizationId,
  }).from(partnersTable).where(eq(partnersTable.id, partnerId)).limit(1);
  if (!partner) return false;

  if (paymentScopesAllow(
    context.scopes,
    (scope) => Boolean(scope.scopeId) && (
      (scope.scopeType === "PARTNER" && scope.scopeId === partnerId) ||
      (scope.scopeType === "ORGANIZATION" && scope.scopeId === partner.organizationId)
    ),
    requireManage,
  )) return true;

  const brandScopes = context.scopes.filter((scope) =>
    scope.scopeType === "BRAND" && Boolean(scope.scopeId),
  );
  if (brandScopes.length && paymentScopesAllow(
    brandScopes,
    (scope) => scope.scopeType === "BRAND",
    requireManage,
  )) {
    const brandIds = brandScopes.map((scope) => scope.scopeId!);
    const [brandLink] = await db.select({ id: partnerBrandsTable.id })
      .from(partnerBrandsTable)
      .where(and(
        eq(partnerBrandsTable.partnerId, partnerId),
        inArray(partnerBrandsTable.brandId, brandIds),
      ))
      .limit(1);
    if (brandLink) return true;
    const [brandLocation] = await db.select({ id: locationsTable.id })
      .from(locationsTable)
      .where(and(
        eq(locationsTable.partnerId, partnerId),
        inArray(locationsTable.brandId, brandIds),
      ))
      .limit(1);
    if (brandLocation) return true;
  }

  const locationScopes = context.scopes.filter((scope) =>
    scope.scopeType === "LOCATION" && Boolean(scope.scopeId),
  );
  if (!locationScopes.length || !paymentScopesAllow(
    locationScopes,
    (scope) => scope.scopeType === "LOCATION",
    requireManage,
  )) return false;
  const [location] = await db.select({ id: locationsTable.id })
    .from(locationsTable)
    .where(and(
      eq(locationsTable.partnerId, partnerId),
      inArray(locationsTable.id, locationScopes.map((scope) => scope.scopeId!)),
    ))
    .limit(1);
  return Boolean(location);
}

async function canViewLocation(context: AccessContext, locationId: string) {
  if (context.isPlatformAdmin) return true;
  const visible = await visibleLocations(context);
  return visible.some((location) => location.id === locationId);
}

async function providerSupportedMethodIds(providerIds: string[]) {
  if (!providerIds.length) return new Map<string, string[]>();
  const links = await db.select({
    providerId: paymentProviderMethodsTable.providerId,
    methodId: paymentProviderMethodsTable.methodId,
  }).from(paymentProviderMethodsTable).where(inArray(paymentProviderMethodsTable.providerId, providerIds));
  const result = new Map<string, string[]>();
  for (const link of links) {
    const values = result.get(link.providerId) ?? [];
    values.push(link.methodId);
    result.set(link.providerId, values);
  }
  return result;
}

async function buildPlatformConfiguration() {
  const [methods, providers] = await Promise.all([
    db.select().from(paymentMethodsTable).orderBy(asc(paymentMethodsTable.methodName)),
    db.select().from(paymentProvidersTable).orderBy(asc(paymentProvidersTable.providerName)),
  ]);
  const supported = await providerSupportedMethodIds(providers.map((provider) => provider.id));
  return GetPlatformPaymentConfigurationResponse.parse({
    methods,
    providers: providers.map((provider) => ({
      ...provider,
      credentialSecretRef: provider.credentialSecretRef,
      connectionStatus: connectionStatus(provider),
      supportedMethodIds: supported.get(provider.id) ?? [],
    })),
  });
}

async function buildPartnerConfiguration(partnerId: string) {
  const [partner] = await db.select().from(partnersTable)
    .where(eq(partnersTable.id, partnerId)).limit(1);
  if (!partner) return null;

  const [methods, grants, providers] = await Promise.all([
    db.select().from(paymentMethodsTable).orderBy(asc(paymentMethodsTable.methodName)),
    db.select().from(partnerPaymentMethodsTable)
      .where(eq(partnerPaymentMethodsTable.partnerId, partnerId)),
    db.select().from(paymentProvidersTable).orderBy(asc(paymentProvidersTable.providerName)),
  ]);
  const supported = await providerSupportedMethodIds(providers.map((provider) => provider.id));
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const grantByMethod = new Map(grants.map((grant) => [grant.methodId, grant]));
  return GetPartnerPaymentConfigurationResponse.parse({
    partnerId: partner.id,
    partnerName: partner.partnerName,
    methods: methods.map((method) => {
      const grant = grantByMethod.get(method.id);
      const selectedProvider = grant?.providerId ? providerById.get(grant.providerId) : undefined;
      return {
        methodId: method.id,
        methodCode: method.methodCode,
        methodName: method.methodName,
        category: method.category,
        description: method.description,
        status: method.status,
        enabled: grant?.enabled ?? false,
        providerId: grant?.providerId ?? null,
        providerName: selectedProvider?.providerName ?? null,
        providers: providers
          .filter((provider) => (supported.get(provider.id) ?? []).includes(method.id))
          .map(paymentProviderSummary),
      };
    }),
  });
}

async function buildLocationConfiguration(locationId: string) {
  const [location] = await db.select({
    id: locationsTable.id,
    name: locationsTable.locationName,
    partnerId: locationsTable.partnerId,
    partnerName: partnersTable.partnerName,
  }).from(locationsTable)
    .leftJoin(partnersTable, eq(locationsTable.partnerId, partnersTable.id))
    .where(eq(locationsTable.id, locationId))
    .limit(1);
  if (!location) return null;

  const [methods, siteRows, grants, providers] = await Promise.all([
    db.select().from(paymentMethodsTable).orderBy(asc(paymentMethodsTable.methodName)),
    db.select().from(locationPaymentMethodsTable)
      .where(eq(locationPaymentMethodsTable.locationId, locationId)),
    location.partnerId
      ? db.select().from(partnerPaymentMethodsTable)
        .where(eq(partnerPaymentMethodsTable.partnerId, location.partnerId))
      : Promise.resolve([]),
    db.select().from(paymentProvidersTable).orderBy(asc(paymentProvidersTable.providerName)),
  ]);
  const supported = await providerSupportedMethodIds(providers.map((provider) => provider.id));
  const siteByMethod = new Map(siteRows.map((row) => [row.methodId, row]));
  const grantByMethod = new Map(grants.map((row) => [row.methodId, row]));
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));

  return GetLocationPaymentConfigurationResponse.parse({
    locationId: location.id,
    locationName: location.name,
    partnerId: location.partnerId,
    partnerName: location.partnerName,
    methods: methods.map((method) => {
      const grant = grantByMethod.get(method.id);
      const site = siteByMethod.get(method.id);
      const provider = grant?.providerId ? providerById.get(grant.providerId) : undefined;
      const providerAvailable = !grant?.providerId || Boolean(
        provider &&
        provider.status === "active" &&
        (supported.get(provider.id) ?? []).includes(method.id),
      );
      const platformEnabled = method.status === "active";
      const partnerEnabled = Boolean(grant?.enabled);
      const policy = evaluateLocationPaymentMethod({
        platformEnabled,
        partnerEnabled,
        hasPartner: Boolean(location.partnerId),
        providerAvailable,
        siteEnabled: Boolean(site?.enabled),
      });
      return {
        methodId: method.id,
        methodCode: method.methodCode,
        methodName: method.methodName,
        category: method.category,
        platformEnabled,
        partnerEnabled,
        enabled: Boolean(site?.enabled),
        effectiveEnabled: policy.enabled,
        canEnable: policy.canEnable,
        provider: provider ? paymentProviderSummary(provider) : null,
        merchantReference: site?.merchantReference ?? "",
        terminalReference: site?.terminalReference ?? "",
        configurationSource: site ? "location" : partnerEnabled ? "partner" : "platform",
        blockedReason: policy.blockedReason,
        updatedAt: site?.updatedAt ?? null,
      };
    }),
  });
}

async function buildCashSetting(locationId: string, context: AccessContext) {
  const [location] = await db.select({
    id: locationsTable.id,
    name: locationsTable.locationName,
    partnerId: locationsTable.partnerId,
  }).from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
  if (!location) return null;

  const [method] = await db.select().from(paymentMethodsTable)
    .where(eq(paymentMethodsTable.methodCode, "cash")).limit(1);
  if (!method) return null;
  const [site] = await db.select().from(locationPaymentMethodsTable).where(and(
    eq(locationPaymentMethodsTable.locationId, location.id),
    eq(locationPaymentMethodsTable.methodId, method.id),
  )).limit(1);
  const [grant] = location.partnerId
    ? await db.select().from(partnerPaymentMethodsTable).where(and(
      eq(partnerPaymentMethodsTable.partnerId, location.partnerId),
      eq(partnerPaymentMethodsTable.methodId, method.id),
    )).limit(1)
    : [];
  const partnerEnabled = Boolean(grant?.enabled);
  const platformEnabled = method.status === "active";
  const canEnable = platformEnabled && (context.isPlatformAdmin || partnerEnabled);
  return GetLocationCashSettingResponse.parse({
    locationId: location.id,
    locationName: location.name,
    enabled: Boolean(site?.enabled),
    effectiveEnabled: Boolean(site?.enabled) && platformEnabled && (context.isPlatformAdmin || partnerEnabled),
    canEnable,
    blockedReason: !platformEnabled
      ? "Phương thức tiền mặt đang bị tạm dừng ở cấp nền tảng."
      : !context.isPlatformAdmin && !partnerEnabled
        ? "Đối tác chưa được cấp quyền nhận thanh toán tiền mặt."
        : null,
    updatedAt: site?.updatedAt ?? null,
  });
}

async function methodExists(methodId: string): Promise<MethodRow | undefined> {
  const [method] = await db.select().from(paymentMethodsTable)
    .where(eq(paymentMethodsTable.id, methodId)).limit(1);
  return method;
}

async function validProviderMethod(providerId: string, methodId: string) {
  const [row] = await db.select({
    provider: paymentProvidersTable,
  }).from(paymentProvidersTable)
    .innerJoin(paymentProviderMethodsTable, eq(paymentProviderMethodsTable.providerId, paymentProvidersTable.id))
    .where(and(
      eq(paymentProvidersTable.id, providerId),
      eq(paymentProviderMethodsTable.methodId, methodId),
    ))
    .limit(1);
  return row?.provider;
}

function isUniqueConstraint(error: unknown) {
  return Boolean(
    error &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: string }).code === "23505",
  );
}

router.get(
  "/v1/payment-config/platform",
  readPlatform,
  async (_req, res, next): Promise<void> => {
    try {
      res.json(await buildPlatformConfiguration());
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/payment-config/methods",
  writePlatform,
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreatePaymentMethodBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const [method] = await db.insert(paymentMethodsTable).values({
        ...parsed.data,
        methodCode: parsed.data.methodCode.trim(),
        methodName: parsed.data.methodName.trim(),
        description: parsed.data.description?.trim() ?? "",
      }).returning();
      res.status(201).json(UpdatePaymentMethodResponse.parse(method));
    } catch (error) {
      if (isUniqueConstraint(error)) {
        res.status(409).json({ error: "Payment method code already exists." });
        return;
      }
      next(error);
    }
  },
);

router.patch(
  "/v1/payment-config/methods/:id",
  writePlatform,
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdatePaymentMethodParams.safeParse(req.params);
      const parsed = UpdatePaymentMethodBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [method] = await db.update(paymentMethodsTable)
        .set({ ...parsed.data, methodName: parsed.data.methodName?.trim(), description: parsed.data.description?.trim(), updatedAt: new Date() })
        .where(eq(paymentMethodsTable.id, params.data.id))
        .returning();
      if (!method) {
        res.status(404).json({ error: "Payment method not found." });
        return;
      }
      res.json(UpdatePaymentMethodResponse.parse(method));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/payment-config/providers",
  writePlatform,
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreatePaymentProviderBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const { supportedMethodIds, ...input } = parsed.data;
      const matchedMethods = supportedMethodIds.length
        ? await db.select({ id: paymentMethodsTable.id }).from(paymentMethodsTable)
          .where(inArray(paymentMethodsTable.id, supportedMethodIds))
        : [];
      if (matchedMethods.length !== supportedMethodIds.length) {
        res.status(400).json({ error: "One or more supported payment methods were not found." });
        return;
      }
      const result = await db.transaction(async (tx) => {
        const [provider] = await tx.insert(paymentProvidersTable).values({
          ...input,
          providerCode: input.providerCode.trim(),
          providerName: input.providerName.trim(),
          providerType: input.providerType.trim(),
          endpointUrl: input.endpointUrl?.trim() ?? "",
          credentialSecretRef: input.credentialSecretRef?.trim() || null,
          notes: input.notes?.trim() ?? "",
        }).returning();
        if (supportedMethodIds.length) {
          await tx.insert(paymentProviderMethodsTable).values(
            supportedMethodIds.map((methodId) => ({ providerId: provider.id, methodId })),
          );
        }
        return provider;
      });
      const response = UpdatePaymentProviderResponse.parse({
        ...result,
        connectionStatus: connectionStatus(result),
        supportedMethodIds,
      });
      res.status(201).json(response);
    } catch (error) {
      if (isUniqueConstraint(error)) {
        res.status(409).json({ error: "Payment provider code already exists." });
        return;
      }
      next(error);
    }
  },
);

router.patch(
  "/v1/payment-config/providers/:id",
  writePlatform,
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdatePaymentProviderParams.safeParse(req.params);
      const parsed = UpdatePaymentProviderBody.safeParse(req.body);
      if (!params.success || !parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "No fields to update." });
        return;
      }
      const [existing] = await db.select().from(paymentProvidersTable)
        .where(eq(paymentProvidersTable.id, params.data.id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: "Payment provider not found." });
        return;
      }
      const methodIds = parsed.data.supportedMethodIds;
      if (methodIds) {
        const matchedMethods = methodIds.length
          ? await db.select({ id: paymentMethodsTable.id }).from(paymentMethodsTable)
            .where(inArray(paymentMethodsTable.id, methodIds))
          : [];
        if (matchedMethods.length !== methodIds.length) {
          res.status(400).json({ error: "One or more supported payment methods were not found." });
          return;
        }
      }
      const { supportedMethodIds: _ignored, ...fields } = parsed.data;
      const result = await db.transaction(async (tx) => {
        const [provider] = await tx.update(paymentProvidersTable)
          .set({
            ...fields,
            providerName: fields.providerName?.trim(),
            providerType: fields.providerType?.trim(),
            endpointUrl: fields.endpointUrl?.trim(),
            credentialSecretRef: fields.credentialSecretRef?.trim() || fields.credentialSecretRef,
            notes: fields.notes?.trim(),
            updatedAt: new Date(),
          })
          .where(eq(paymentProvidersTable.id, params.data.id))
          .returning();
        if (methodIds) {
          await tx.delete(paymentProviderMethodsTable)
            .where(eq(paymentProviderMethodsTable.providerId, params.data.id));
          if (methodIds.length) {
            await tx.insert(paymentProviderMethodsTable).values(
              methodIds.map((methodId) => ({ providerId: params.data.id, methodId })),
            );
          }
        }
        return provider;
      });
      const supported = methodIds ?? (await providerSupportedMethodIds([result.id])).get(result.id) ?? [];
      res.json(UpdatePaymentProviderResponse.parse({
        ...result,
        connectionStatus: connectionStatus(result),
        supportedMethodIds: supported,
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/payment-config/partners/:partnerId",
  readScoped,
  async (req, res, next): Promise<void> => {
    try {
      const params = GetPartnerPaymentConfigurationParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext | undefined ??
        await getAccessContextForRequest(req);
      if (!context || !(await hasPartnerScope(context, params.data.partnerId))) {
        res.status(404).json({ error: "Partner not found in the current scope." });
        return;
      }
      const configuration = await buildPartnerConfiguration(params.data.partnerId);
      if (!configuration) {
        res.status(404).json({ error: "Partner not found." });
        return;
      }
      res.json(configuration);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/v1/payment-config/partners/:partnerId/methods/:methodId",
  writePlatform,
  async (req, res, next): Promise<void> => {
    try {
      const params = SetPartnerPaymentMethodParams.safeParse(req.params);
      const parsed = SetPartnerPaymentMethodBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({ error: !params.success ? params.error.message : (parsed as { success: false; error: { message: string } }).error.message });
        return;
      }
      const [partner] = await db.select({ id: partnersTable.id })
        .from(partnersTable).where(eq(partnersTable.id, params.data.partnerId)).limit(1);
      const method = await methodExists(params.data.methodId);
      if (!partner || !method) {
        res.status(404).json({ error: "Partner or payment method not found." });
        return;
      }
      if (parsed.data.enabled && method.status !== "active") {
        res.status(409).json({ error: "A suspended payment method cannot be granted." });
        return;
      }
      if (parsed.data.providerId) {
        const provider = await validProviderMethod(parsed.data.providerId, method.id);
        if (!provider || provider.status !== "active") {
          res.status(400).json({ error: "Select an active provider that supports this method." });
          return;
        }
      }
      await db.insert(partnerPaymentMethodsTable).values({
        partnerId: partner.id,
        methodId: method.id,
        providerId: parsed.data.providerId,
        enabled: parsed.data.enabled,
      }).onConflictDoUpdate({
        target: [partnerPaymentMethodsTable.partnerId, partnerPaymentMethodsTable.methodId],
        set: {
          providerId: parsed.data.providerId,
          enabled: parsed.data.enabled,
          updatedAt: new Date(),
        },
      });
      const configuration = await buildPartnerConfiguration(partner.id);
      res.json(SetPartnerPaymentMethodResponse.parse(configuration));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/payment-config/locations/:locationId",
  readScoped,
  async (req, res, next): Promise<void> => {
    try {
      const params = GetLocationPaymentConfigurationParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext | undefined ??
        await getAccessContextForRequest(req);
      if (!context || !(await canViewLocation(context, params.data.locationId))) {
        res.status(404).json({ error: "Location not found in the current scope." });
        return;
      }
      const configuration = await buildLocationConfiguration(params.data.locationId);
      if (!configuration) {
        res.status(404).json({ error: "Location not found." });
        return;
      }
      res.json(configuration);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/v1/payment-config/locations/:locationId",
  writeScoped,
  async (req, res, next): Promise<void> => {
    try {
      const params = SetLocationPaymentMethodParams.safeParse(req.params);
      const parsed = SetLocationPaymentMethodBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({ error: !params.success ? params.error.message : (parsed as { success: false; error: { message: string } }).error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext | undefined ??
        await getAccessContextForRequest(req);
      const [location] = await db.select().from(locationsTable)
        .where(eq(locationsTable.id, params.data.locationId)).limit(1);
      if (!context || !location || !(await canManageLocation(context, location))) {
        res.status(404).json({ error: "Location not found in the current scope." });
        return;
      }
      const method = await methodExists(parsed.data.methodId);
      if (!method) {
        res.status(404).json({ error: "Payment method not found." });
        return;
      }
      if (parsed.data.enabled) {
        const [grant] = location.partnerId
          ? await db.select().from(partnerPaymentMethodsTable)
            .where(and(
              eq(partnerPaymentMethodsTable.partnerId, location.partnerId),
              eq(partnerPaymentMethodsTable.methodId, method.id),
              eq(partnerPaymentMethodsTable.enabled, true),
            ))
            .limit(1)
          : [];
        const provider = grant?.providerId
          ? await validProviderMethod(grant.providerId, method.id)
          : undefined;
        const policy = evaluateLocationPaymentMethod({
          platformEnabled: method.status === "active",
          partnerEnabled: Boolean(grant),
          hasPartner: Boolean(location.partnerId),
          providerAvailable: !grant?.providerId || Boolean(provider?.status === "active"),
          siteEnabled: true,
        });
        if (!policy.canEnable) {
          res.status(409).json({ error: policy.blockedReason ?? "The payment method is unavailable." });
          return;
        }
      }
      const user = res.locals.appUser as typeof appUsersTable.$inferSelect | undefined;
      await db.insert(locationPaymentMethodsTable).values({
        locationId: location.id,
        methodId: method.id,
        enabled: parsed.data.enabled,
        merchantReference: parsed.data.merchantReference.trim(),
        terminalReference: parsed.data.terminalReference.trim(),
        updatedBy: user?.id ?? null,
      }).onConflictDoUpdate({
        target: [locationPaymentMethodsTable.locationId, locationPaymentMethodsTable.methodId],
        set: {
          enabled: parsed.data.enabled,
          merchantReference: parsed.data.merchantReference.trim(),
          terminalReference: parsed.data.terminalReference.trim(),
          updatedBy: user?.id ?? null,
          updatedAt: new Date(),
        },
      });
      const configuration = await buildLocationConfiguration(location.id);
      res.json(SetLocationPaymentMethodResponse.parse(configuration));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/payment-config/locations/:locationId/cash",
  readScoped,
  async (req, res, next): Promise<void> => {
    try {
      const params = GetLocationCashSettingParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext | undefined ??
        await getAccessContextForRequest(req);
      if (!context || !(await canViewLocation(context, params.data.locationId))) {
        res.status(404).json({ error: "Location not found in the current scope." });
        return;
      }
      const setting = await buildCashSetting(params.data.locationId, context);
      if (!setting) {
        res.status(404).json({ error: "Location or cash payment method not found." });
        return;
      }
      res.json(setting);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/v1/payment-config/locations/:locationId/cash",
  writeScoped,
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateLocationCashSettingParams.safeParse(req.params);
      const parsed = UpdateLocationCashSettingBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res.status(400).json({ error: !params.success ? params.error.message : (parsed as { success: false; error: { message: string } }).error.message });
        return;
      }
      const context = res.locals.accessContext as AccessContext | undefined ??
        await getAccessContextForRequest(req);
      const [location] = await db.select().from(locationsTable)
        .where(eq(locationsTable.id, params.data.locationId)).limit(1);
      if (!context || !location || !(await canManageLocation(context, location))) {
        res.status(404).json({ error: "Location not found in the current scope." });
        return;
      }
      const [method] = await db.select().from(paymentMethodsTable)
        .where(eq(paymentMethodsTable.methodCode, "cash")).limit(1);
      if (!method) {
        res.status(404).json({ error: "Cash payment method not found." });
        return;
      }
      if (parsed.data.enabled) {
        const [grant] = location.partnerId
          ? await db.select().from(partnerPaymentMethodsTable).where(and(
            eq(partnerPaymentMethodsTable.partnerId, location.partnerId),
            eq(partnerPaymentMethodsTable.methodId, method.id),
            eq(partnerPaymentMethodsTable.enabled, true),
          )).limit(1)
          : [];
        if (method.status !== "active" || (!context.isPlatformAdmin && !grant)) {
          res.status(409).json({
            error: method.status !== "active"
              ? "Cash payment is disabled by the platform."
              : "Cash payment has not been granted to this partner.",
          });
          return;
        }
      }
      const user = res.locals.appUser as typeof appUsersTable.$inferSelect | undefined;
      await db.insert(locationPaymentMethodsTable).values({
        locationId: location.id,
        methodId: method.id,
        enabled: parsed.data.enabled,
        updatedBy: user?.id ?? null,
      }).onConflictDoUpdate({
        target: [locationPaymentMethodsTable.locationId, locationPaymentMethodsTable.methodId],
        set: {
          enabled: parsed.data.enabled,
          updatedBy: user?.id ?? null,
          updatedAt: new Date(),
        },
      });
      const setting = await buildCashSetting(location.id, context);
      if (!setting) {
        res.status(404).json({ error: "Cash payment method not found." });
        return;
      }
      res.json(UpdateLocationCashSettingResponse.parse(setting));
    } catch (error) {
      next(error);
    }
  },
);

// Site bank account for transfer QR (VietQR). Stored on the location profile; account
// numbers are not secrets (they are printed on the QR), so no secret store is needed.
router.get(
  "/v1/payment-config/locations/:locationId/bank-qr",
  readScoped,
  async (req, res, next): Promise<void> => {
    try {
      const locationId = String(req.params.locationId ?? "");
      const context = res.locals.accessContext as AccessContext | undefined ?? await getAccessContextForRequest(req);
      if (!context || !(await canViewLocation(context, locationId))) {
        res.status(404).json({ error: "Location not found in the current scope." });
        return;
      }
      const [location] = await db.select({ profile: locationsTable.developmentProfile }).from(locationsTable)
        .where(eq(locationsTable.id, locationId)).limit(1);
      if (!location) {
        res.status(404).json({ error: "Location not found." });
        return;
      }
      res.json({ bankQr: readBankQr(location.profile), banks: VIETQR_BANKS });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/v1/payment-config/locations/:locationId/bank-qr",
  writeScoped,
  async (req, res, next): Promise<void> => {
    try {
      const locationId = String(req.params.locationId ?? "");
      const remove = (req.body as { remove?: unknown } | undefined)?.remove === true;
      const parsed = remove ? null : BankQrInput.safeParse(req.body);
      if (parsed && !parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Thông tin tài khoản chưa hợp lệ." });
        return;
      }
      const context = res.locals.accessContext as AccessContext | undefined ?? await getAccessContextForRequest(req);
      const [location] = await db.select().from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
      if (!context || !location || !(await canManageLocation(context, location))) {
        res.status(404).json({ error: "Location not found in the current scope." });
        return;
      }
      const profile = { ...(location.developmentProfile as Record<string, unknown>) };
      if (parsed?.success) profile.bankQr = parsed.data;
      else delete profile.bankQr;
      await db.update(locationsTable)
        .set({ developmentProfile: profile as typeof location.developmentProfile, updatedAt: new Date() })
        .where(eq(locationsTable.id, locationId));
      res.json({ bankQr: readBankQr(profile), banks: VIETQR_BANKS });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
