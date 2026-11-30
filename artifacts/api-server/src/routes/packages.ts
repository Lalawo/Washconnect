import { Router, type IRouter, type Request, type Response } from "express";
import {
  AdjustCustomerPackageBody,
  AdjustCustomerPackageParams,
  AdjustCustomerPackageResponse,
  ApproveLoyaltyProgramBody,
  ApproveLoyaltyProgramParams,
  ApproveLoyaltyProgramResponse,
  CreateLoyaltyProgramBody,
  CreateMembershipBenefitBody,
  CreatePackageVoucherBody,
  CreateServicePackageBody,
  IssueCustomerPackageBody,
  IssueCustomerPackageParams,
  ListPackageExpiriesQueryParams,
  ListPackageExpiriesResponse,
  ListCustomerPackageLedgerParams,
  ListCustomerPackageLedgerResponse,
  ListCustomerPackagesParams,
  ListCustomerPackagesResponse,
  ListEligibleCustomerPackagesQueryParams,
  ListEligibleCustomerPackagesResponse,
  ListLoyaltyProgramsResponse,
  ListLoyaltyProgramHistoryParams,
  ListLoyaltyProgramHistoryResponse,
  ListMembershipBenefitsResponse,
  ListPackageVouchersResponse,
  ListServicePackagesQueryParams,
  ListServicePackagesResponse,
  RedeemPackageVoucherBody,
  PublishLoyaltyProgramParams,
  PublishLoyaltyProgramResponse,
  SubmitLoyaltyProgramBody,
  SubmitLoyaltyProgramParams,
  SubmitLoyaltyProgramResponse,
  SuspendLoyaltyProgramParams,
  SuspendLoyaltyProgramResponse,
  UpdateLoyaltyProgramBody,
  UpdateLoyaltyProgramParams,
  UpdateMembershipBenefitBody,
  UpdateMembershipBenefitParams,
  UpdatePackageVoucherBody,
  UpdatePackageVoucherParams,
  UpdateServicePackageBody,
  UpdateServicePackageParams,
} from "@workspace/api-zod";
import {
  branchesTable,
  customerPackageEntitlementsTable,
  db,
  loyaltyProgramEventsTable,
  loyaltyProgramsTable,
  loyaltyProgramVersionsTable,
  membershipBenefitsTable,
  packageLedgerTable,
  packageVoucherRedemptionsTable,
  packageVouchersTable,
  servicePackageBranchesTable,
  servicePackagePriceHistoryTable,
  servicePackagesTable,
  usersTable,
  partnersTable,
  vehiclesTable,
} from "@workspace/db";
import { and, asc, count, desc, eq, gt, ilike, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { getEntitlementStatus, entitlementFitsVisit, issueCustomerPackage, lockIdempotencyKey } from "../lib/customer-packages";
import { requirePermission } from "../lib/access-control";
import type { DbTransaction } from "../lib/customer-packages";

const router: IRouter = Router();
const readPlatform = requirePermission("customers.read", { platformOnly: true });
const writePlatform = requirePermission("customers.write", { platformOnly: true });

function actorId(res: Response) {
  const user = res.locals.appUser as { id?: string } | undefined;
  return user?.id ?? null;
}

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const value = error as { code?: unknown; cause?: unknown };
  return value.code === "23505" || isUniqueViolation(value.cause, depth + 1);
}

async function packageView(entitlementId: number) {
  const [row] = await db
    .select({ entitlement: customerPackageEntitlementsTable, servicePackage: servicePackagesTable })
    .from(customerPackageEntitlementsTable)
    .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
    .where(eq(customerPackageEntitlementsTable.id, entitlementId))
    .limit(1);
  if (!row) return null;
  return {
    id: row.entitlement.id,
    customerId: row.entitlement.customerId,
    businessId: row.entitlement.businessId,
    vehicleId: row.entitlement.vehicleId,
    businessLocationId: row.entitlement.businessLocationId,
    packageId: row.entitlement.packageId,
    packageCode: row.servicePackage.packageCode,
    packageName: row.servicePackage.packageName,
    status: getEntitlementStatus(row.entitlement),
    totalUses: row.entitlement.totalUses,
    remainingUses: row.entitlement.remainingUses,
    reservedUses: row.entitlement.reservedUses,
    issuedAt: row.entitlement.issuedAt,
    validFrom: row.entitlement.validFrom,
    expiresAt: row.entitlement.expiresAt,
    branchIds: row.entitlement.branchIds,
    coveredVehicleTypes: row.entitlement.coveredVehicleTypes,
    coveredModes: row.entitlement.coveredModes,
    voucherCode: row.entitlement.voucherCode,
  };
}

async function packageViewsForCustomer(customerId: number) {
  const rows = await db
    .select({ entitlement: customerPackageEntitlementsTable, servicePackage: servicePackagesTable })
    .from(customerPackageEntitlementsTable)
    .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
    .where(eq(customerPackageEntitlementsTable.customerId, customerId))
    .orderBy(desc(customerPackageEntitlementsTable.issuedAt));
  return rows.map(({ entitlement, servicePackage }) => ({
    id: entitlement.id,
    customerId: entitlement.customerId,
    businessId: entitlement.businessId,
    vehicleId: entitlement.vehicleId,
    businessLocationId: entitlement.businessLocationId,
    packageId: entitlement.packageId,
    packageCode: servicePackage.packageCode,
    packageName: servicePackage.packageName,
    status: getEntitlementStatus(entitlement),
    totalUses: entitlement.totalUses,
    remainingUses: entitlement.remainingUses,
    reservedUses: entitlement.reservedUses,
    issuedAt: entitlement.issuedAt,
    validFrom: entitlement.validFrom,
    expiresAt: entitlement.expiresAt,
    branchIds: entitlement.branchIds,
    coveredVehicleTypes: entitlement.coveredVehicleTypes,
    coveredModes: entitlement.coveredModes,
    voucherCode: entitlement.voucherCode,
  }));
}

async function packageCatalogView(packageId: number) {
  const [servicePackage] = await db
    .select()
    .from(servicePackagesTable)
    .where(eq(servicePackagesTable.id, packageId))
    .limit(1);
  if (!servicePackage) return null;
  const branches = await db
    .select({ branchId: servicePackageBranchesTable.branchId })
    .from(servicePackageBranchesTable)
    .where(eq(servicePackageBranchesTable.packageId, packageId));
  return {
    ...servicePackage,
    price: Number(servicePackage.price),
    branchIds: branches.map(({ branchId }) => branchId),
  };
}

async function validateBranchIds(branchIds: number[]) {
  if (new Set(branchIds).size !== branchIds.length) return false;
  if (!branchIds.length) return true;
  const branches = await db
    .select({ id: branchesTable.id })
    .from(branchesTable)
    .where(inArray(branchesTable.id, branchIds));
  return branches.length === branchIds.length;
}

async function validatePartnerIds(partnerIds: string[]) {
  if (new Set(partnerIds).size !== partnerIds.length) return false;
  if (!partnerIds.length) return true;
  const partners = await db.select({ id: partnersTable.id }).from(partnersTable)
    .where(inArray(partnersTable.id, partnerIds));
  return partners.length === partnerIds.length;
}

async function programExists(programId: number | null | undefined) {
  if (programId == null) return true;
  const [program] = await db.select({ id: loyaltyProgramsTable.id })
    .from(loyaltyProgramsTable).where(eq(loyaltyProgramsTable.id, programId)).limit(1);
  return Boolean(program);
}

async function programIsCurrentlyActive(programId: number | null | undefined) {
  if (programId == null) return true;
  const [program] = await db.select({
    status: loyaltyProgramsTable.status,
    startsAt: loyaltyProgramsTable.startsAt,
    endsAt: loyaltyProgramsTable.endsAt,
  }).from(loyaltyProgramsTable).where(eq(loyaltyProgramsTable.id, programId)).limit(1);
  const now = new Date();
  return Boolean(
    program?.status === "active" &&
    (!program.startsAt || program.startsAt <= now) &&
    (!program.endsAt || program.endsAt > now),
  );
}

function stableValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableValue).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableValue(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function samePackageConfiguration(
  current: typeof servicePackagesTable.$inferSelect,
  currentBranchIds: number[],
  next: {
    programId?: number | null;
    packageCode: string;
    packageName: string;
    description: string;
    commerceType: string;
    price: number;
    includedUses: number;
    validDays?: number | null;
    coveredVehicleTypes: string[];
    coveredModes: string[];
    branchIds: number[];
    targetAudience: string[];
    salesChannels: string[];
    benefits: unknown[];
  },
) {
  const currentConfiguration = {
    programId: current.programId,
    packageCode: current.packageCode,
    packageName: current.packageName,
    description: current.description,
    commerceType: current.commerceType,
    price: Number(current.price),
    includedUses: current.includedUses,
    validDays: current.validDays,
    coveredVehicleTypes: current.coveredVehicleTypes,
    coveredModes: current.coveredModes,
    branchIds: [...currentBranchIds].sort((a, b) => a - b),
    targetAudience: current.targetAudience,
    salesChannels: current.salesChannels,
    benefits: current.benefits,
  };
  const nextConfiguration = {
    programId: next.programId ?? null,
    packageCode: next.packageCode,
    packageName: next.packageName,
    description: next.description,
    commerceType: next.commerceType,
    price: next.price,
    includedUses: next.includedUses,
    validDays: next.validDays ?? null,
    coveredVehicleTypes: next.coveredVehicleTypes,
    coveredModes: next.coveredModes,
    branchIds: [...next.branchIds].sort((a, b) => a - b),
    targetAudience: next.targetAudience,
    salesChannels: next.salesChannels,
    benefits: next.benefits,
  };
  return stableValue(currentConfiguration) === stableValue(nextConfiguration);
}

async function servicePackageExists(packageId: number) {
  const [servicePackage] = await db.select({ id: servicePackagesTable.id })
    .from(servicePackagesTable).where(eq(servicePackagesTable.id, packageId)).limit(1);
  return Boolean(servicePackage);
}

function programSnapshot(row: typeof loyaltyProgramsTable.$inferSelect) {
  return {
    programCode: row.programCode,
    programName: row.programName,
    description: row.description,
    programType: row.programType,
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    targetAudience: row.targetAudience,
    coveredVehicleTypes: row.coveredVehicleTypes,
    serviceCodes: row.serviceCodes,
    partnerIds: row.partnerIds,
    branchIds: row.branchIds,
    salesChannels: row.salesChannels,
    conditions: row.conditions,
  };
}

async function addProgramVersion(
  tx: DbTransaction,
  row: typeof loyaltyProgramsTable.$inferSelect,
  createdBy: string | null,
) {
  await tx.insert(loyaltyProgramVersionsTable).values({
    programId: row.id,
    version: row.version,
    status: row.status,
    snapshot: programSnapshot(row),
    createdBy,
  });
}

async function addProgramEvent(
  tx: DbTransaction,
  row: typeof loyaltyProgramsTable.$inferSelect,
  eventType: string,
  actorId: string | null,
  note: string,
) {
  await tx.insert(loyaltyProgramEventsTable).values({
    programId: row.id,
    version: row.version,
    eventType,
    actorId,
    note,
  });
}

async function transitionProgram(
  id: number,
  eventType: "submitted" | "approved" | "published" | "suspended",
  actor: string | null,
  note: string,
) {
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(loyaltyProgramsTable)
      .where(eq(loyaltyProgramsTable.id, id)).for("update").limit(1);
    if (!current) return { error: "not_found" as const };
    if (
      (eventType === "submitted" && current.status !== "draft") ||
      (eventType === "approved" && current.status !== "pending_review") ||
      (eventType === "published" && current.status !== "approved") ||
      (eventType === "suspended" && current.status !== "active")
    ) return { error: "invalid_state" as const };
    if (eventType === "approved" && (!actor || actor === current.createdBy || actor === current.submittedBy)) {
      return { error: "self_approval" as const };
    }
    const now = new Date();
    const status = {
      submitted: "pending_review",
      approved: "approved",
      published: "active",
      suspended: "suspended",
    }[eventType];
    const [row] = await tx.update(loyaltyProgramsTable).set({
      status,
      ...(eventType === "submitted" ? { submittedBy: actor } : {}),
      ...(eventType === "approved" ? { approvedBy: actor, approvedAt: now } : {}),
      ...(eventType === "published" ? { publishedAt: now } : {}),
      updatedAt: now,
    }).where(eq(loyaltyProgramsTable.id, id)).returning();
    await addProgramEvent(tx, row!, eventType, actor, note);
    return { row: row! };
  });
}

router.get("/programs", readPlatform, async (_req, res): Promise<void> => {
  const rows = await db.select().from(loyaltyProgramsTable).orderBy(asc(loyaltyProgramsTable.programName));
  res.json(ListLoyaltyProgramsResponse.parse(rows));
});

router.post("/programs", writePlatform, async (req, res): Promise<void> => {
  const parsed = CreateLoyaltyProgramBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!await validateBranchIds(parsed.data.branchIds)) {
    res.status(400).json({ error: "Một hoặc nhiều cơ sở không hợp lệ." });
    return;
  }
  if (!await validatePartnerIds(parsed.data.partnerIds)) {
    res.status(400).json({ error: "Một hoặc nhiều đối tác không hợp lệ." });
    return;
  }
  try {
    const row = await db.transaction(async (tx) => {
      const [created] = await tx.insert(loyaltyProgramsTable).values({
        ...parsed.data,
        status: "draft",
        startsAt: parsed.data.startsAt ?? null,
        endsAt: parsed.data.endsAt ?? null,
        createdBy: actorId(res),
        version: 1,
      }).returning();
      await addProgramVersion(tx, created!, actorId(res));
      await addProgramEvent(tx, created!, "created", actorId(res), "");
      return created!;
    });
    res.status(201).json(ListLoyaltyProgramsResponse.parse([row])[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã chương trình đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.patch("/programs/:id", writePlatform, async (req, res): Promise<void> => {
  const params = UpdateLoyaltyProgramParams.safeParse(req.params);
  const parsed = UpdateLoyaltyProgramBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: params.success ? "Dữ liệu chương trình không hợp lệ." : params.error.message });
    return;
  }
  if (!await validateBranchIds(parsed.data.branchIds)) {
    res.status(400).json({ error: "Một hoặc nhiều cơ sở không hợp lệ." });
    return;
  }
  if (!await validatePartnerIds(parsed.data.partnerIds)) {
    res.status(400).json({ error: "Một hoặc nhiều đối tác không hợp lệ." });
    return;
  }
  try {
    const result = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(loyaltyProgramsTable)
        .where(eq(loyaltyProgramsTable.id, params.data.id)).for("update").limit(1);
      if (!current) return { error: "not_found" as const };
      if (current.status !== "draft" || (current.createdBy && current.createdBy !== actorId(res))) {
        return { error: "not_editable" as const };
      }
      const [row] = await tx.update(loyaltyProgramsTable).set({
        ...parsed.data,
        startsAt: parsed.data.startsAt ?? null,
        endsAt: parsed.data.endsAt ?? null,
        version: current.version + 1,
        updatedAt: new Date(),
      }).where(eq(loyaltyProgramsTable.id, params.data.id)).returning();
      await addProgramVersion(tx, row!, actorId(res));
      await addProgramEvent(tx, row!, "updated", actorId(res), "");
      return { row: row! };
    });
    if ("error" in result) {
      if (result.error === "not_found") {
        res.status(404).json({ error: "Không tìm thấy chương trình." });
        return;
      }
      res.status(409).json({ error: "Chỉ người tạo mới được sửa chương trình ở trạng thái bản nháp." });
      return;
    }
    if (!result.row) {
      res.status(404).json({ error: "Không tìm thấy chương trình." });
      return;
    }
    res.json(ListLoyaltyProgramsResponse.parse([result.row])[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã chương trình đã tồn tại." });
      return;
    }
    throw error;
  }
});

function programActionRoute(
  eventType: "submitted" | "approved" | "published" | "suspended",
  paramsSchema: typeof SubmitLoyaltyProgramParams | typeof ApproveLoyaltyProgramParams | typeof PublishLoyaltyProgramParams | typeof SuspendLoyaltyProgramParams,
  responseSchema: typeof SubmitLoyaltyProgramResponse | typeof ApproveLoyaltyProgramResponse | typeof PublishLoyaltyProgramResponse | typeof SuspendLoyaltyProgramResponse,
) {
  return async (req: Request, res: Response): Promise<void> => {
    const params = paramsSchema.safeParse(req.params);
    const body = SubmitLoyaltyProgramBody.safeParse(req.body ?? {});
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const note = body.data.note?.trim() ?? "";
    if (eventType === "suspended" && !note) {
      res.status(400).json({ error: "Cần ghi lý do tạm dừng chương trình." });
      return;
    }
    const result = await transitionProgram(params.data.id, eventType, actorId(res), note);
    if ("error" in result) {
      const message = result.error === "not_found"
        ? "Không tìm thấy chương trình."
        : result.error === "self_approval"
          ? "Người tạo hoặc người gửi duyệt không thể tự phê duyệt chương trình."
          : "Trạng thái chương trình không cho phép thao tác này.";
      res.status(result.error === "not_found" ? 404 : 409).json({ error: message });
      return;
    }
    res.json(responseSchema.parse(result.row));
  };
}

router.post("/programs/:id/submit", writePlatform, programActionRoute("submitted", SubmitLoyaltyProgramParams, SubmitLoyaltyProgramResponse));
router.post("/programs/:id/approve", writePlatform, programActionRoute("approved", ApproveLoyaltyProgramParams, ApproveLoyaltyProgramResponse));
router.post("/programs/:id/publish", writePlatform, programActionRoute("published", PublishLoyaltyProgramParams, PublishLoyaltyProgramResponse));
router.post("/programs/:id/suspend", writePlatform, programActionRoute("suspended", SuspendLoyaltyProgramParams, SuspendLoyaltyProgramResponse));

router.get("/programs/:id/history", readPlatform, async (req, res): Promise<void> => {
  const params = ListLoyaltyProgramHistoryParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [program] = await db.select({ id: loyaltyProgramsTable.id }).from(loyaltyProgramsTable)
    .where(eq(loyaltyProgramsTable.id, params.data.id)).limit(1);
  if (!program) {
    res.status(404).json({ error: "Không tìm thấy chương trình." });
    return;
  }
  const [versions, events] = await Promise.all([
    db.select().from(loyaltyProgramVersionsTable)
      .where(eq(loyaltyProgramVersionsTable.programId, program.id))
      .orderBy(desc(loyaltyProgramVersionsTable.version)),
    db.select().from(loyaltyProgramEventsTable)
      .where(eq(loyaltyProgramEventsTable.programId, program.id))
      .orderBy(desc(loyaltyProgramEventsTable.createdAt)),
  ]);
  res.json(ListLoyaltyProgramHistoryResponse.parse({ versions, events }));
});

router.get("/packages", readPlatform, async (req, res): Promise<void> => {
  const parsed = ListServicePackagesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const rows = await db
    .select({ id: servicePackagesTable.id })
    .from(servicePackagesTable)
    .where(parsed.data.status ? eq(servicePackagesTable.status, parsed.data.status) : undefined)
    .orderBy(asc(servicePackagesTable.packageName));
  const packages = await Promise.all(rows.map(({ id }) => packageCatalogView(id)));
  res.json(ListServicePackagesResponse.parse(packages.filter(Boolean)));
});

router.post("/packages", writePlatform, async (req, res): Promise<void> => {
  const parsed = CreateServicePackageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!await validateBranchIds(parsed.data.branchIds)) {
    res.status(400).json({ error: "Một hoặc nhiều cơ sở không hợp lệ." });
    return;
  }
  if (!await programExists(parsed.data.programId)) {
    res.status(400).json({ error: "Không tìm thấy chương trình." });
    return;
  }
  if (parsed.data.status === "active" && !await programIsCurrentlyActive(parsed.data.programId)) {
    res.status(409).json({ error: "Chỉ được mở bán gói khi chương trình đã công bố và đang trong thời hạn áp dụng." });
    return;
  }
  if (parsed.data.status === "active" && parsed.data.commerceType !== "wash_uses" && !parsed.data.benefits.length) {
    res.status(409).json({ error: "Gói dịch vụ cần có ít nhất một quyền lợi dịch vụ/add-on trước khi mở bán." });
    return;
  }
  if (parsed.data.status !== "draft" && parsed.data.status !== "active") {
    res.status(400).json({ error: "Gói mới chỉ được tạo ở trạng thái nháp hoặc đang bán." });
    return;
  }
  try {
    const id = await db.transaction(async (tx) => {
      const [created] = await tx.insert(servicePackagesTable).values({
        programId: parsed.data.programId ?? null,
        packageCode: parsed.data.packageCode,
        packageName: parsed.data.packageName,
        description: parsed.data.description,
        commerceType: parsed.data.commerceType,
        price: parsed.data.price.toString(),
        includedUses: parsed.data.includedUses,
        validDays: parsed.data.validDays ?? null,
        coveredVehicleTypes: parsed.data.coveredVehicleTypes,
        coveredModes: parsed.data.coveredModes,
        targetAudience: parsed.data.targetAudience,
        salesChannels: parsed.data.salesChannels,
        benefits: parsed.data.benefits,
        status: parsed.data.status,
      }).returning({ id: servicePackagesTable.id });
      await tx.insert(servicePackagePriceHistoryTable).values({
        packageId: created!.id,
        price: parsed.data.price.toString(),
        currency: "VND",
        effectiveFrom: new Date().toISOString().slice(0, 10),
        changeReason: "Giá khởi tạo",
        changedBy: actorId(res),
      });
      if (parsed.data.branchIds.length) {
        await tx.insert(servicePackageBranchesTable).values(
          parsed.data.branchIds.map((branchId) => ({ packageId: created!.id, branchId })),
        );
      }
      return created!.id;
    });
    const view = await packageCatalogView(id);
    res.status(201).json(ListServicePackagesResponse.parse([view])[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã gói đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.patch("/packages/:id", writePlatform, async (req, res): Promise<void> => {
  const params = UpdateServicePackageParams.safeParse(req.params);
  const parsed = UpdateServicePackageBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: params.success ? "Dữ liệu gói không hợp lệ." : params.error.message });
    return;
  }
  if (!await validateBranchIds(parsed.data.branchIds)) {
    res.status(400).json({ error: "Một hoặc nhiều cơ sở không hợp lệ." });
    return;
  }
  if (!await programExists(parsed.data.programId)) {
    res.status(400).json({ error: "Không tìm thấy chương trình." });
    return;
  }
  if (parsed.data.status === "active" && parsed.data.commerceType !== "wash_uses" && !parsed.data.benefits.length) {
    res.status(409).json({ error: "Gói dịch vụ cần có ít nhất một quyền lợi dịch vụ/add-on trước khi mở bán." });
    return;
  }
  try {
    const found = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(servicePackagesTable)
        .where(eq(servicePackagesTable.id, params.data.id))
        .for("update")
        .limit(1);
      if (!current) return { error: "not_found" as const };
      const currentBranchRows = await tx.select({ branchId: servicePackageBranchesTable.branchId })
        .from(servicePackageBranchesTable)
        .where(eq(servicePackageBranchesTable.packageId, current.id));
      const currentBranchIds = currentBranchRows.map(({ branchId }) => branchId);
      const configurationUnchanged = samePackageConfiguration(current, currentBranchIds, parsed.data);
      if (current.status !== "draft" && !configurationUnchanged) {
        return { error: "immutable" as const };
      }
      const allowedStatuses: Record<string, string[]> = {
        draft: ["draft", "active", "archived"],
        active: ["active", "suspended", "archived"],
        suspended: ["suspended", "active", "archived"],
        archived: ["archived"],
      };
      if (!allowedStatuses[current.status]?.includes(parsed.data.status)) {
        return { error: "invalid_state" as const };
      }
      if (parsed.data.status === "active" && !await programIsCurrentlyActive(parsed.data.programId)) {
        return { error: "program_inactive" as const };
      }
      const priceChanged = Number(current.price) !== parsed.data.price;
      const [updated] = await tx.update(servicePackagesTable).set({
        programId: parsed.data.programId ?? null,
        packageCode: parsed.data.packageCode,
        packageName: parsed.data.packageName,
        description: parsed.data.description,
        commerceType: parsed.data.commerceType,
        price: parsed.data.price.toString(),
        includedUses: parsed.data.includedUses,
        validDays: parsed.data.validDays ?? null,
        coveredVehicleTypes: parsed.data.coveredVehicleTypes,
        coveredModes: parsed.data.coveredModes,
        targetAudience: parsed.data.targetAudience,
        salesChannels: parsed.data.salesChannels,
        benefits: parsed.data.benefits,
        status: parsed.data.status,
        updatedAt: new Date(),
      }).where(eq(servicePackagesTable.id, params.data.id)).returning({ id: servicePackagesTable.id });
      if (!updated) return { error: "not_found" as const };
      if (priceChanged) {
        const effectiveFrom = new Date().toISOString().slice(0, 10);
        await tx.update(servicePackagePriceHistoryTable)
          .set({ effectiveTo: effectiveFrom })
          .where(and(
            eq(servicePackagePriceHistoryTable.packageId, updated.id),
            isNull(servicePackagePriceHistoryTable.effectiveTo),
          ));
        await tx.insert(servicePackagePriceHistoryTable).values({
          packageId: updated.id,
          price: parsed.data.price.toString(),
          currency: "VND",
          effectiveFrom,
          changeReason: "Cập nhật giá gói",
          changedBy: actorId(res),
        });
      }
      await tx.delete(servicePackageBranchesTable).where(eq(servicePackageBranchesTable.packageId, updated.id));
      if (parsed.data.branchIds.length) {
        await tx.insert(servicePackageBranchesTable).values(
          parsed.data.branchIds.map((branchId) => ({ packageId: updated.id, branchId })),
        );
      }
      return { ok: true as const };
    });
    if ("error" in found) {
      if (found.error === "not_found") {
        res.status(404).json({ error: "Không tìm thấy gói dịch vụ." });
        return;
      }
      const message = found.error === "immutable"
        ? "Gói đã phát hành không thể sửa điều kiện, giá hoặc quyền lợi. Hãy tạo gói phiên bản mới."
        : found.error === "program_inactive"
          ? "Chỉ được mở bán gói khi chương trình đã công bố và đang trong thời hạn áp dụng."
          : "Trạng thái hiện tại không cho phép chuyển sang trạng thái đã chọn.";
      res.status(409).json({ error: message });
      return;
    }
    if (!found.ok) {
      res.status(404).json({ error: "Không tìm thấy gói dịch vụ." });
      return;
    }
    const view = await packageCatalogView(params.data.id);
    res.json(ListServicePackagesResponse.parse([view])[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã gói đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.get("/customers/:id/packages", readPlatform, async (req, res): Promise<void> => {
  const parsed = ListCustomerPackagesParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  res.json(ListCustomerPackagesResponse.parse(await packageViewsForCustomer(parsed.data.id)));
});

router.post("/customers/:id/packages", writePlatform, async (req, res): Promise<void> => {
  const params = IssueCustomerPackageParams.safeParse(req.params);
  const parsed = IssueCustomerPackageBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: params.success ? "Dữ liệu cấp gói không hợp lệ." : params.error.message });
    return;
  }
  const result = await db.transaction((tx) => issueCustomerPackage(tx, {
    customerId: params.data.id,
    packageId: parsed.data.packageId,
    expiresAt: parsed.data.expiresAt ?? null,
    idempotencyKey: parsed.data.idempotencyKey,
    reason: parsed.data.reason ?? "Admin issued package",
    actorId: actorId(res),
  }));
  if ("error" in result) {
    const message = result.error === "customer"
      ? "Không tìm thấy khách hàng."
      : result.error === "package"
        ? "Gói không hoạt động hoặc không tồn tại."
        : result.error === "program"
          ? "Chương trình chưa có hiệu lực."
          : "Khóa yêu cầu đã được dùng cho một giao dịch khác.";
    res.status(result.error === "customer" ? 404 : 409).json({ error: message });
    return;
  }
  const view = await packageView(result.entitlementId);
  if (!view) {
    res.status(500).json({ error: "Không thể tải lại gói vừa cấp." });
    return;
  }
  res.status(201).json(ListCustomerPackagesResponse.parse([view])[0]);
});

router.get("/customer-packages", requirePermission("operations.read", { branchDomain: "operations", requireBranch: true }), async (req, res): Promise<void> => {
  const parsed = ListEligibleCustomerPackagesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const rows = await db
    .select({ entitlement: customerPackageEntitlementsTable, servicePackage: servicePackagesTable })
    .from(customerPackageEntitlementsTable)
    .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
    .where(eq(customerPackageEntitlementsTable.customerId, parsed.data.customerId))
    .orderBy(asc(customerPackageEntitlementsTable.expiresAt));
  const eligible = rows
    .filter(({ entitlement }) => entitlementFitsVisit(entitlement, {
      customerId: parsed.data.customerId,
      branchId: parsed.data.branchId,
      vehicleType: parsed.data.vehicleType,
      mode: parsed.data.mode,
      vehicleId: parsed.data.vehicleId ?? null,
    }))
    .map(({ entitlement, servicePackage }) => ({
      id: entitlement.id,
      customerId: entitlement.customerId,
      businessId: entitlement.businessId,
      vehicleId: entitlement.vehicleId,
      businessLocationId: entitlement.businessLocationId,
      packageId: entitlement.packageId,
      packageCode: servicePackage.packageCode,
      packageName: servicePackage.packageName,
      status: getEntitlementStatus(entitlement),
      totalUses: entitlement.totalUses,
      remainingUses: entitlement.remainingUses,
      reservedUses: entitlement.reservedUses,
      issuedAt: entitlement.issuedAt,
      validFrom: entitlement.validFrom,
      expiresAt: entitlement.expiresAt,
      branchIds: entitlement.branchIds,
      coveredVehicleTypes: entitlement.coveredVehicleTypes,
      coveredModes: entitlement.coveredModes,
      voucherCode: entitlement.voucherCode,
    }));
  res.json(ListEligibleCustomerPackagesResponse.parse(eligible));
});

router.get("/package-expiries", readPlatform, async (req, res): Promise<void> => {
  const parsed = ListPackageExpiriesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const now = new Date();
  const cutoff = new Date(now.getTime() + parsed.data.days * 24 * 60 * 60 * 1000);
  const conditions = [isNotNull(customerPackageEntitlementsTable.expiresAt)];
  if (parsed.data.status === "expiring") {
    conditions.push(
      eq(customerPackageEntitlementsTable.status, "active"),
      gt(customerPackageEntitlementsTable.remainingUses, 0),
      gt(customerPackageEntitlementsTable.expiresAt, now),
      lte(customerPackageEntitlementsTable.expiresAt, cutoff),
    );
  } else if (parsed.data.status === "expired") {
    const expiredCondition = or(
      lte(customerPackageEntitlementsTable.expiresAt, now),
      eq(customerPackageEntitlementsTable.status, "expired"),
    );
    if (expiredCondition) conditions.push(expiredCondition);
  }
  const search = parsed.data.search?.trim();
  if (search) {
    const pattern = `%${search}%`;
    const searchCondition = or(
      ilike(usersTable.name, pattern),
      ilike(usersTable.phone, pattern),
      ilike(servicePackagesTable.packageCode, pattern),
      ilike(servicePackagesTable.packageName, pattern),
      ilike(vehiclesTable.plateNumber, pattern),
    );
    if (searchCondition) conditions.push(searchCondition);
  }
  const where = and(...conditions);
  const [totalRow] = await db.select({ total: count() })
    .from(customerPackageEntitlementsTable)
    .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
    .innerJoin(usersTable, eq(customerPackageEntitlementsTable.customerId, usersTable.id))
    .leftJoin(vehiclesTable, eq(customerPackageEntitlementsTable.vehicleId, vehiclesTable.id))
    .where(where);
  const rows = await db.select({
    entitlement: customerPackageEntitlementsTable,
    packageCode: servicePackagesTable.packageCode,
    packageName: servicePackagesTable.packageName,
    customerName: usersTable.name,
    customerPhone: usersTable.phone,
    vehiclePlate: vehiclesTable.plateNumber,
  })
    .from(customerPackageEntitlementsTable)
    .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
    .innerJoin(usersTable, eq(customerPackageEntitlementsTable.customerId, usersTable.id))
    .leftJoin(vehiclesTable, eq(customerPackageEntitlementsTable.vehicleId, vehiclesTable.id))
    .where(where)
    .orderBy(asc(customerPackageEntitlementsTable.expiresAt), asc(customerPackageEntitlementsTable.id))
    .limit(parsed.data.limit)
    .offset(parsed.data.offset);
  const items = rows.map(({ entitlement, packageCode, packageName, customerName, customerPhone, vehiclePlate }) => ({
    id: entitlement.id,
    customerId: entitlement.customerId,
    customerName,
    customerPhone,
    vehicleId: entitlement.vehicleId,
    vehiclePlate,
    packageId: entitlement.packageId,
    packageCode,
    packageName,
    status: getEntitlementStatus(entitlement),
    totalUses: entitlement.totalUses,
    remainingUses: entitlement.remainingUses,
    reservedUses: entitlement.reservedUses,
    issuedAt: entitlement.issuedAt,
    validFrom: entitlement.validFrom,
    expiresAt: entitlement.expiresAt,
    daysUntilExpiry: Math.ceil((entitlement.expiresAt!.getTime() - now.getTime()) / (24 * 60 * 60 * 1000)),
    branchIds: entitlement.branchIds,
  }));
  res.json(ListPackageExpiriesResponse.parse({
    items,
    total: totalRow?.total ?? 0,
    limit: parsed.data.limit,
    offset: parsed.data.offset,
  }));
});

router.get("/customer-packages/:id/ledger", readPlatform, async (req, res): Promise<void> => {
  const params = ListCustomerPackageLedgerParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const rows = await db
    .select()
    .from(packageLedgerTable)
    .where(eq(packageLedgerTable.entitlementId, params.data.id))
    .orderBy(desc(packageLedgerTable.createdAt));
  res.json(ListCustomerPackageLedgerResponse.parse(rows));
});

router.post("/customer-packages/:id/adjust", writePlatform, async (req, res): Promise<void> => {
  const params = AdjustCustomerPackageParams.safeParse(req.params);
  const parsed = AdjustCustomerPackageBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: params.success ? "Dữ liệu điều chỉnh không hợp lệ." : params.error.message });
    return;
  }
  if (!Number.isInteger(parsed.data.delta) || parsed.data.delta === 0 || (parsed.data.action === "refund" && parsed.data.delta < 0)) {
    res.status(400).json({ error: "Số lượt điều chỉnh phải là số nguyên khác 0; hoàn lượt phải là số dương." });
    return;
  }
  const result = await db.transaction(async (tx) => {
    await lockIdempotencyKey(tx, `package-adjustment:${parsed.data.idempotencyKey}`);
    const [previous] = await tx.select().from(packageLedgerTable)
      .where(eq(packageLedgerTable.idempotencyKey, parsed.data.idempotencyKey)).limit(1);
    if (previous) {
      if (
        previous.entitlementId !== params.data.id ||
        previous.remainingDelta !== parsed.data.delta ||
        previous.action !== parsed.data.action
      ) return { error: "key_conflict" as const };
      return { ok: true as const };
    }
    const [entitlement] = await tx.select().from(customerPackageEntitlementsTable)
      .where(eq(customerPackageEntitlementsTable.id, params.data.id)).for("update").limit(1);
    if (!entitlement) return { error: "not_found" as const };
    const remainingAfter = entitlement.remainingUses + parsed.data.delta;
    if (remainingAfter < 0) return { error: "low_balance" as const };
    const reservedAfter = entitlement.reservedUses;
    const status = getEntitlementStatus({
      ...entitlement,
      remainingUses: remainingAfter,
    });
    await tx.update(customerPackageEntitlementsTable).set({
      remainingUses: remainingAfter,
      status: status === "expired" ? "expired" : status === "suspended" ? "suspended" : status,
    }).where(eq(customerPackageEntitlementsTable.id, entitlement.id));
    await tx.insert(packageLedgerTable).values({
      entitlementId: entitlement.id,
      action: parsed.data.action,
      remainingDelta: parsed.data.delta,
      reservedDelta: 0,
      remainingAfter,
      reservedAfter,
      idempotencyKey: parsed.data.idempotencyKey,
      actorId: actorId(res),
      reason: parsed.data.reason,
    });
    return { ok: true as const };
  });
  if ("error" in result) {
    const status = result.error === "not_found" ? 404 : 409;
    res.status(status).json({
      error: result.error === "not_found" ? "Không tìm thấy số dư gói." :
        result.error === "low_balance" ? "Số lượt còn lại không đủ để điều chỉnh." :
          "Khóa yêu cầu đã được dùng cho một giao dịch khác.",
    });
    return;
  }
  const view = await packageView(params.data.id);
  if (!view) {
    res.status(404).json({ error: "Không tìm thấy số dư gói." });
    return;
  }
  res.json(AdjustCustomerPackageResponse.parse(view));
});

router.get("/vouchers", readPlatform, async (_req, res): Promise<void> => {
  const rows = await db.select().from(packageVouchersTable).orderBy(desc(packageVouchersTable.createdAt));
  res.json(ListPackageVouchersResponse.parse(rows));
});

router.post("/vouchers", writePlatform, async (req, res): Promise<void> => {
  const parsed = CreatePackageVoucherBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!await servicePackageExists(parsed.data.packageId)) {
    res.status(400).json({ error: "Không tìm thấy gói dịch vụ." });
    return;
  }
  try {
    const [row] = await db.insert(packageVouchersTable).values({
      ...parsed.data,
      startsAt: parsed.data.startsAt ?? null,
      expiresAt: parsed.data.expiresAt ?? null,
    }).returning();
    res.status(201).json(ListPackageVouchersResponse.parse([row])[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã voucher đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.patch("/vouchers/:id", writePlatform, async (req, res): Promise<void> => {
  const params = UpdatePackageVoucherParams.safeParse(req.params);
  const parsed = UpdatePackageVoucherBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: params.success ? "Dữ liệu voucher không hợp lệ." : params.error.message });
    return;
  }
  if (!await servicePackageExists(parsed.data.packageId)) {
    res.status(400).json({ error: "Không tìm thấy gói dịch vụ." });
    return;
  }
  try {
    const result = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(packageVouchersTable)
        .where(eq(packageVouchersTable.id, params.data.id)).for("update").limit(1);
      if (!current) return { error: "not_found" as const };
      if (parsed.data.maxRedemptions !== null && parsed.data.maxRedemptions < current.redeemedCount) {
        return { error: "below_redeemed" as const };
      }
      const [row] = await tx.update(packageVouchersTable).set({
        ...parsed.data,
        startsAt: parsed.data.startsAt ?? null,
        expiresAt: parsed.data.expiresAt ?? null,
        updatedAt: new Date(),
      }).where(eq(packageVouchersTable.id, params.data.id)).returning();
      return { row };
    });
    if ("error" in result) {
      if (result.error === "not_found") {
        res.status(404).json({ error: "Không tìm thấy voucher." });
        return;
      }
      res.status(409).json({ error: "Giới hạn đổi không thể thấp hơn số lần đã sử dụng." });
      return;
    }
    if (!result.row) {
      res.status(404).json({ error: "Không tìm thấy voucher." });
      return;
    }
    res.json(ListPackageVouchersResponse.parse([result.row])[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã voucher đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.post("/vouchers/redeem", writePlatform, async (req, res): Promise<void> => {
  const parsed = RedeemPackageVoucherBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const result = await db.transaction(async (tx) => {
      await lockIdempotencyKey(tx, `voucher-redemption:${parsed.data.idempotencyKey}`);
      const [prior] = await tx.select().from(packageVoucherRedemptionsTable)
        .where(eq(packageVoucherRedemptionsTable.idempotencyKey, parsed.data.idempotencyKey)).limit(1);
      if (prior) {
        return prior.customerId === parsed.data.customerId
          ? { entitlementId: prior.entitlementId }
          : { error: "key_conflict" as const };
      }
      const [voucher] = await tx.select().from(packageVouchersTable)
        .where(eq(packageVouchersTable.code, parsed.data.code.trim().toUpperCase())).for("update").limit(1);
      const now = new Date();
      if (
        !voucher ||
        voucher.status !== "active" ||
        (voucher.startsAt && voucher.startsAt > now) ||
        (voucher.expiresAt && voucher.expiresAt <= now) ||
        (voucher.maxRedemptions !== null && voucher.redeemedCount >= voucher.maxRedemptions)
      ) return { error: "voucher" as const };
      const issued = await issueCustomerPackage(tx, {
        customerId: parsed.data.customerId,
        packageId: voucher.packageId,
        idempotencyKey: `voucher:${parsed.data.idempotencyKey}`,
        voucherCode: voucher.code,
        actorId: actorId(res),
        reason: `Voucher ${voucher.code} redeemed`,
      });
      if ("error" in issued) return { error: issued.error };
      await tx.update(packageVouchersTable)
        .set({ redeemedCount: voucher.redeemedCount + 1, updatedAt: now })
        .where(eq(packageVouchersTable.id, voucher.id));
      await tx.insert(packageVoucherRedemptionsTable).values({
        voucherId: voucher.id,
        customerId: parsed.data.customerId,
        entitlementId: issued.entitlementId,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return issued;
    });
    if ("error" in result) {
      const message = result.error === "voucher"
        ? "Voucher không còn hiệu lực hoặc đã hết lượt."
        : result.error === "customer"
          ? "Không tìm thấy khách hàng."
          : result.error === "program"
            ? "Chương trình chưa có hiệu lực."
            : result.error === "package"
              ? "Gói trong voucher không hoạt động."
              : "Khóa yêu cầu đã được dùng cho một giao dịch khác.";
      res.status(result.error === "customer" ? 404 : 409).json({ error: message });
      return;
    }
    const view = await packageView(result.entitlementId);
    if (!view) {
      res.status(500).json({ error: "Không thể tải lại gói vừa cấp." });
      return;
    }
    res.status(201).json(ListCustomerPackagesResponse.parse([view])[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Voucher này đã được khách hàng sử dụng." });
      return;
    }
    throw error;
  }
});

router.get("/membership-benefits", readPlatform, async (_req, res): Promise<void> => {
  const rows = await db.select().from(membershipBenefitsTable)
    .orderBy(asc(membershipBenefitsTable.tier), asc(membershipBenefitsTable.benefitName));
  res.json(ListMembershipBenefitsResponse.parse(rows.map((row) => ({
    ...row,
    value: row.value === null ? null : Number(row.value),
  }))));
});

router.post("/membership-benefits", writePlatform, async (req, res): Promise<void> => {
  const parsed = CreateMembershipBenefitBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [row] = await db.insert(membershipBenefitsTable).values({
      ...parsed.data,
      value: parsed.data.value == null ? null : parsed.data.value.toString(),
    }).returning();
    res.status(201).json(ListMembershipBenefitsResponse.parse([{
      ...row!,
      value: row!.value === null ? null : Number(row!.value),
    }])[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã quyền lợi đã tồn tại trong hạng này." });
      return;
    }
    throw error;
  }
});

router.patch("/membership-benefits/:id", writePlatform, async (req, res): Promise<void> => {
  const params = UpdateMembershipBenefitParams.safeParse(req.params);
  const parsed = UpdateMembershipBenefitBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: params.success ? "Dữ liệu quyền lợi không hợp lệ." : params.error.message });
    return;
  }
  try {
    const [row] = await db.update(membershipBenefitsTable).set({
      ...parsed.data,
      value: parsed.data.value == null ? null : parsed.data.value.toString(),
      updatedAt: new Date(),
    }).where(eq(membershipBenefitsTable.id, params.data.id)).returning();
    if (!row) {
      res.status(404).json({ error: "Không tìm thấy quyền lợi." });
      return;
    }
    res.json(ListMembershipBenefitsResponse.parse([{
      ...row,
      value: row.value === null ? null : Number(row.value),
    }])[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã quyền lợi đã tồn tại trong hạng này." });
      return;
    }
    throw error;
  }
});

export default router;
