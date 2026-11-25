import { Router, type IRouter, type RequestHandler, type Response } from "express";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  anprReviewDecisionsTable,
  auditLogsTable,
  branchTransactionsTable,
  commercialOrdersTable,
  customerAddressesTable,
  customerBusinessMembersTable,
  customerBusinessVehiclesTable,
  customerConsentsTable,
  customerIdentityMergesTable,
  customerPackageEntitlementsTable,
  db,
  membershipsTable,
  packageVoucherRedemptionsTable,
  transactionsTable,
  usersTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehicleRecognitionResultsTable,
  vehiclesTable,
  washSessionsTable,
  washVisitsTable,
} from "@workspace/db";
import {
  ListMasterDataDuplicatesQueryParams,
  ListMasterDataDuplicatesResponse,
  MergeMasterDataDuplicateBody,
  MergeMasterDataDuplicateResponse,
} from "@workspace/api-zod";
import { z } from "zod";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { clerkIdentityHash, mergedCustomerAccountRecovery } from "../lib/customer-identity-merge";

const router: IRouter = Router();
type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DuplicateKind = "customer" | "vehicle";

const duplicatePath = z.object({
  kind: z.enum(["customer", "vehicle"]),
  sourceId: z.coerce.number().int().positive(),
  targetId: z.coerce.number().int().positive(),
});

function pairKey(kind: DuplicateKind, left: number, right: number) {
  const [first, second] = [left, right].sort((a, b) => a - b);
  return `${kind}:${first}:${second}`;
}

function normalizePhone(value: string) {
  return value.replace(/\D/g, "");
}

function normalizeEmail(value: string | null) {
  return value?.trim().toLowerCase() || "";
}

function normalizePlate(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function writePermissionFor(kind: string) {
  return requirePermission(
    kind === "vehicle" ? "vehicles.write" : "customers.write",
    { platformOnly: true },
  );
}

const requireDuplicateWrite: RequestHandler = (req, res, next) => {
  const kind = Array.isArray(req.params.kind) ? req.params.kind[0] : req.params.kind;
  return writePermissionFor(kind ?? "customer")(req, res, next);
};

function actorContext(res: Response): AccessContext {
  return res.locals.accessContext as AccessContext;
}

function addPairReason(
  pairs: Map<string, { first: number; second: number; reasons: Set<string> }>,
  kind: DuplicateKind,
  left: number,
  right: number,
  reason: string,
) {
  if (left === right) return;
  const [first, second] = [left, right].sort((a, b) => a - b);
  const key = pairKey(kind, first, second);
  const pair = pairs.get(key) ?? { first, second, reasons: new Set<string>() };
  pair.reasons.add(reason);
  pairs.set(key, pair);
}

async function listCustomerSuggestions() {
  const customers = await db.select({
    id: usersTable.id,
    name: usersTable.name,
    phone: usersTable.phone,
    email: usersTable.email,
    customerType: usersTable.customerType,
    membershipTier: usersTable.membershipTier,
    walletBalance: usersTable.walletBalance,
    points: usersTable.points,
    createdAt: usersTable.createdAt,
    clerkUserId: usersTable.clerkUserId,
  }).from(usersTable).where(and(
    eq(usersTable.role, "customer"),
    isNull(usersTable.mergedIntoCustomerId),
  )).orderBy(asc(usersTable.id));

  const pairs = new Map<string, { first: number; second: number; reasons: Set<string> }>();
  const phoneGroups = new Map<string, number[]>();
  const emailGroups = new Map<string, number[]>();
  for (const customer of customers) {
    const phone = normalizePhone(customer.phone);
    const email = normalizeEmail(customer.email);
    if (phone.length >= 7) phoneGroups.set(phone, [...(phoneGroups.get(phone) ?? []), customer.id]);
    if (email) emailGroups.set(email, [...(emailGroups.get(email) ?? []), customer.id]);
  }
  for (const ids of phoneGroups.values()) {
    if (ids.length < 2) continue;
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        addPairReason(pairs, "customer", ids[i]!, ids[j]!, "Số điện thoại trùng sau khi chuẩn hóa");
      }
    }
  }
  for (const ids of emailGroups.values()) {
    if (ids.length < 2) continue;
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        addPairReason(pairs, "customer", ids[i]!, ids[j]!, "Email trùng sau khi chuẩn hóa");
      }
    }
  }

  const pairRows = [...pairs.values()];
  if (!pairRows.length) return [];
  const ids = [...new Set(pairRows.flatMap(({ first, second }) => [first, second]))];
  const [links, ownedVehicles, memberRecords] = await Promise.all([
    db.select({ customerId: vehicleCustomerLinksTable.customerId, vehicleId: vehicleCustomerLinksTable.vehicleId })
      .from(vehicleCustomerLinksTable)
      .where(and(inArray(vehicleCustomerLinksTable.customerId, ids), eq(vehicleCustomerLinksTable.status, "active"))),
    db.select({ customerId: vehiclesTable.customerId, id: vehiclesTable.id })
      .from(vehiclesTable)
      .where(inArray(vehiclesTable.customerId, ids)),
    db.select({ userId: membershipsTable.userId }).from(membershipsTable)
      .where(inArray(membershipsTable.userId, ids)),
  ]);
  const vehicleCounts = new Map<number, Set<number>>();
  for (const row of [...links.map(({ customerId, vehicleId }) => ({ id: vehicleId, customerId })), ...ownedVehicles]) {
    const set = vehicleCounts.get(row.customerId) ?? new Set<number>();
    set.add(row.id);
    vehicleCounts.set(row.customerId, set);
  }
  const membershipCustomerIds = new Set(memberRecords.map(({ userId }) => userId));
  const byId = new Map(customers.map((row) => [row.id, row]));
  return pairRows.flatMap((pair) => {
    const first = byId.get(pair.first);
    const second = byId.get(pair.second);
    if (!first || !second) return [];
    return [{
      kind: "customer" as const,
      key: pairKey("customer", first.id, second.id),
      matchReasons: [...pair.reasons],
      first: {
        id: first.id,
        label: first.name,
        primary: first.phone,
        secondary: first.email,
        details: [
          first.customerType === "business" ? "Doanh nghiệp" : "Cá nhân",
          `Hạng ${first.membershipTier}`,
          `${first.points.toLocaleString("vi-VN")} điểm`,
          `Ví ${Number(first.walletBalance).toLocaleString("vi-VN")} ₫`,
          ...(first.clerkUserId ? ["Có tài khoản đăng nhập liên kết"] : []),
        ].join(" · "),
        createdAt: first.createdAt.toISOString(),
        linkedCount: vehicleCounts.get(first.id)?.size ?? 0,
        hasSignInIdentity: Boolean(first.clerkUserId),
      },
      second: {
        id: second.id,
        label: second.name,
        primary: second.phone,
        secondary: second.email,
        details: [
          second.customerType === "business" ? "Doanh nghiệp" : "Cá nhân",
          `Hạng ${second.membershipTier}`,
          `${second.points.toLocaleString("vi-VN")} điểm`,
          `Ví ${Number(second.walletBalance).toLocaleString("vi-VN")} ₫`,
          ...(second.clerkUserId ? ["Có tài khoản đăng nhập liên kết"] : []),
        ].join(" · "),
        createdAt: second.createdAt.toISOString(),
        linkedCount: vehicleCounts.get(second.id)?.size ?? 0,
        hasSignInIdentity: Boolean(second.clerkUserId),
      },
      mergeBlockedReason: membershipCustomerIds.has(first.id) && membershipCustomerIds.has(second.id)
          ? "Cả hai hồ sơ đều có thẻ thành viên; cần rà soát quyền lợi thủ công trước khi gộp."
          : null,
    }];
  });
}

async function listVehicleSuggestions() {
  const vehicles = await db.select({
    id: vehiclesTable.id,
    plateNumber: vehiclesTable.plateNumber,
    vehicleType: vehiclesTable.vehicleType,
    brand: vehiclesTable.brand,
    model: vehiclesTable.model,
    createdAt: vehiclesTable.createdAt,
    ownerName: usersTable.name,
    ownerPhone: usersTable.phone,
  }).from(vehiclesTable)
    .innerJoin(usersTable, eq(usersTable.id, vehiclesTable.customerId))
    .where(and(
      isNull(vehiclesTable.mergedIntoVehicleId),
      isNull(usersTable.mergedIntoCustomerId),
    ))
    .orderBy(asc(vehiclesTable.id));
  const grouped = new Map<string, number[]>();
  const byId = new Map(vehicles.map((row) => [row.id, row]));
  for (const vehicle of vehicles) {
    const key = normalizePlate(vehicle.plateNumber);
    if (key.length < 3) continue;
    grouped.set(key, [...(grouped.get(key) ?? []), vehicle.id]);
  }
  const pairs = new Map<string, { first: number; second: number }>();
  for (const ids of grouped.values()) {
    if (ids.length < 2) continue;
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const [first, second] = [ids[i]!, ids[j]!].sort((a, b) => a - b);
        pairs.set(pairKey("vehicle", first, second), { first, second });
      }
    }
  }
  return [...pairs.values()].flatMap(({ first, second }) => {
    const left = byId.get(first);
    const right = byId.get(second);
    if (!left || !right) return [];
    const vehicleLabel = (row: typeof left) =>
      [row.vehicleType, row.brand, row.model].filter(Boolean).join(" · ") || "Chưa bổ sung loại xe";
    return [{
      kind: "vehicle" as const,
      key: pairKey("vehicle", first, second),
      matchReasons: ["Biển số hiện tại trùng sau khi bỏ khoảng trắng và ký tự phân cách"],
      first: {
        id: left.id,
        label: left.plateNumber,
        primary: left.ownerName,
        secondary: left.ownerPhone,
        details: vehicleLabel(left),
        createdAt: left.createdAt.toISOString(),
        linkedCount: 0,
        hasSignInIdentity: false,
      },
      second: {
        id: right.id,
        label: right.plateNumber,
        primary: right.ownerName,
        secondary: right.ownerPhone,
        details: vehicleLabel(right),
        createdAt: right.createdAt.toISOString(),
        linkedCount: 0,
        hasSignInIdentity: false,
      },
      mergeBlockedReason: null,
    }];
  });
}

async function isCurrentDuplicate(kind: DuplicateKind, firstId: number, secondId: number) {
  if (firstId === secondId) return false;
  if (kind === "customer") {
    const records = await db.select({
      id: usersTable.id,
      phone: usersTable.phone,
      email: usersTable.email,
      role: usersTable.role,
      mergedIntoCustomerId: usersTable.mergedIntoCustomerId,
    }).from(usersTable).where(inArray(usersTable.id, [firstId, secondId]));
    if (records.length !== 2 || records.some((row) => row.role !== "customer" || row.mergedIntoCustomerId !== null)) {
      return false;
    }
    const [first, second] = records;
    return normalizePhone(first!.phone) === normalizePhone(second!.phone) ||
      Boolean(normalizeEmail(first!.email) && normalizeEmail(first!.email) === normalizeEmail(second!.email));
  }
  const records = await db.select({
    id: vehiclesTable.id,
    plateNumber: vehiclesTable.plateNumber,
    mergedIntoVehicleId: vehiclesTable.mergedIntoVehicleId,
  }).from(vehiclesTable).where(inArray(vehiclesTable.id, [firstId, secondId]));
  return records.length === 2 &&
    records.every((row) => row.mergedIntoVehicleId === null) &&
    normalizePlate(records[0]!.plateNumber) === normalizePlate(records[1]!.plateNumber);
}

async function saveDuplicateAudit(
  tx: DbTransaction,
  context: AccessContext,
  kind: DuplicateKind,
  sourceId: number,
  targetId: number,
  action: "ignored" | "merged",
  beforeData: Record<string, unknown> | null,
  afterData: Record<string, unknown> | null,
) {
  await tx.insert(auditLogsTable).values({
    userId: context.user.id,
    portalType: "super_admin",
    action,
    module: "master_data_duplicates",
    entityType: `${kind}_duplicate`,
    entityId: pairKey(kind, sourceId, targetId),
    beforeData,
    afterData,
  });
}

async function mergeCustomer(
  tx: DbTransaction,
  sourceId: number,
  targetId: number,
  context: AccessContext,
  retainedIdentityCustomerId: number | null | undefined,
) {
  const users = await tx.select().from(usersTable)
    .where(inArray(usersTable.id, [sourceId, targetId]))
    .orderBy(asc(usersTable.id))
    .for("update");
  const source = users.find((row) => row.id === sourceId);
  const target = users.find((row) => row.id === targetId);
  if (!source || !target || source.role !== "customer" || target.role !== "customer") {
    return { error: "not_found" as const };
  }
  if (source.mergedIntoCustomerId !== null || target.mergedIntoCustomerId !== null) {
    return { error: "already_merged" as const };
  }
  if (
    normalizePhone(source.phone) !== normalizePhone(target.phone) &&
    (!normalizeEmail(source.email) || normalizeEmail(source.email) !== normalizeEmail(target.email))
  ) {
    return { error: "not_duplicate" as const };
  }

  const linkedAccounts = [source, target].filter((row) => Boolean(row.clerkUserId));
  const retainedIdentityOwner = retainedIdentityCustomerId == null
    ? undefined
    : linkedAccounts.find((row) => row.id === retainedIdentityCustomerId);
  if (linkedAccounts.length && !retainedIdentityOwner) {
    return {
      error: retainedIdentityCustomerId == null
        ? "identity_selection_required" as const
        : "identity_selection_invalid" as const,
    };
  }
  if (!linkedAccounts.length && retainedIdentityCustomerId != null) {
    return { error: "identity_selection_invalid" as const };
  }
  const detachedIdentityOwner = linkedAccounts.find((row) => row.id !== retainedIdentityOwner?.id);

  const memberships = await tx.select().from(membershipsTable)
    .where(inArray(membershipsTable.userId, [sourceId, targetId]));
  if (memberships.some((row) => row.userId === sourceId) && memberships.some((row) => row.userId === targetId)) {
    return { error: "membership_conflict" as const };
  }

  // Clear both unique identity links before transferring the selected one to the survivor.
  if (source.clerkUserId || target.clerkUserId) {
    await tx.update(usersTable).set({ clerkUserId: null })
      .where(inArray(usersTable.id, [sourceId, targetId]));
  }
  const membershipRank: Record<string, number> = { bronze: 0, silver: 1, gold: 2, platinum: 3 };
  await tx.update(usersTable).set({
    clerkUserId: retainedIdentityOwner?.clerkUserId ?? null,
    walletBalance: sql`${usersTable.walletBalance} + ${source.walletBalance}`,
    points: target.points + source.points,
    membershipTier: (membershipRank[source.membershipTier] ?? 0) > (membershipRank[target.membershipTier] ?? 0)
      ? source.membershipTier
      : target.membershipTier,
    customerType: source.customerType === "business" || target.customerType === "business"
      ? "business"
      : "individual",
    name: target.name.trim() ? target.name : source.name,
    email: target.email?.trim() ? target.email : source.email,
    updatedAt: new Date(),
  }).where(eq(usersTable.id, targetId));

  const now = new Date();
  if (detachedIdentityOwner?.clerkUserId) {
    await tx.insert(customerIdentityMergesTable).values({
      identityHash: clerkIdentityHash(detachedIdentityOwner.clerkUserId),
      detachedCustomerId: detachedIdentityOwner.id,
      retainedCustomerId: targetId,
    });
  }
  await tx.update(customerIdentityMergesTable)
    .set({ retainedCustomerId: targetId })
    .where(eq(customerIdentityMergesTable.retainedCustomerId, sourceId));

  const sourceAddresses = await tx.select({
    id: customerAddressesTable.id,
    addressType: customerAddressesTable.addressType,
    isDefault: customerAddressesTable.isDefault,
  }).from(customerAddressesTable).where(eq(customerAddressesTable.customerId, sourceId));
  const targetDefaults = new Set((await tx.select({
    addressType: customerAddressesTable.addressType,
  }).from(customerAddressesTable).where(and(
    eq(customerAddressesTable.customerId, targetId),
    eq(customerAddressesTable.isDefault, true),
  ))).map(({ addressType }) => addressType));
  const collidingDefaults = sourceAddresses
    .filter((row) => row.isDefault && targetDefaults.has(row.addressType))
    .map(({ id }) => id);
  if (collidingDefaults.length) {
    await tx.update(customerAddressesTable).set({ isDefault: false })
      .where(inArray(customerAddressesTable.id, collidingDefaults));
  }
  await tx.update(customerAddressesTable).set({ customerId: targetId })
    .where(eq(customerAddressesTable.customerId, sourceId));

  const sourceVehicleLinks = await tx.select().from(vehicleCustomerLinksTable)
    .where(and(eq(vehicleCustomerLinksTable.customerId, sourceId), eq(vehicleCustomerLinksTable.status, "active")));
  for (const link of sourceVehicleLinks) {
    const [collision] = await tx.select({ id: vehicleCustomerLinksTable.id })
      .from(vehicleCustomerLinksTable).where(and(
        eq(vehicleCustomerLinksTable.customerId, targetId),
        eq(vehicleCustomerLinksTable.vehicleId, link.vehicleId),
        eq(vehicleCustomerLinksTable.relationshipType, link.relationshipType),
        eq(vehicleCustomerLinksTable.status, "active"),
      )).limit(1);
    if (collision) {
      await tx.update(vehicleCustomerLinksTable).set({ status: "inactive", effectiveTo: now })
        .where(eq(vehicleCustomerLinksTable.id, link.id));
    }
  }
  await tx.update(vehicleCustomerLinksTable).set({ customerId: targetId })
    .where(eq(vehicleCustomerLinksTable.customerId, sourceId));

  const sourceBusinessLinks = await tx.select().from(customerBusinessMembersTable)
    .where(and(eq(customerBusinessMembersTable.customerId, sourceId), eq(customerBusinessMembersTable.status, "active")));
  for (const link of sourceBusinessLinks) {
    const [collision] = await tx.select({ id: customerBusinessMembersTable.id })
      .from(customerBusinessMembersTable).where(and(
        eq(customerBusinessMembersTable.customerId, targetId),
        eq(customerBusinessMembersTable.businessId, link.businessId),
        eq(customerBusinessMembersTable.memberRole, link.memberRole),
        eq(customerBusinessMembersTable.status, "active"),
      )).limit(1);
    if (collision) {
      await tx.update(customerBusinessMembersTable).set({ status: "inactive", effectiveTo: now })
        .where(eq(customerBusinessMembersTable.id, link.id));
    }
  }
  await tx.update(customerBusinessMembersTable).set({ customerId: targetId })
    .where(eq(customerBusinessMembersTable.customerId, sourceId));

  const sourceRedemptions = await tx.select().from(packageVoucherRedemptionsTable)
    .where(eq(packageVoucherRedemptionsTable.customerId, sourceId));
  for (const redemption of sourceRedemptions) {
    const [collision] = await tx.select({ id: packageVoucherRedemptionsTable.id })
      .from(packageVoucherRedemptionsTable).where(and(
        eq(packageVoucherRedemptionsTable.customerId, targetId),
        eq(packageVoucherRedemptionsTable.voucherId, redemption.voucherId),
      )).limit(1);
    if (!collision) {
      await tx.update(packageVoucherRedemptionsTable).set({ customerId: targetId })
        .where(eq(packageVoucherRedemptionsTable.id, redemption.id));
    }
  }

  await tx.update(vehiclesTable).set({ customerId: targetId }).where(eq(vehiclesTable.customerId, sourceId));
  await tx.update(customerBusinessVehiclesTable).set({ assignedCustomerId: targetId })
    .where(eq(customerBusinessVehiclesTable.assignedCustomerId, sourceId));
  await tx.update(customerConsentsTable).set({ customerId: targetId })
    .where(eq(customerConsentsTable.customerId, sourceId));
  await tx.update(customerPackageEntitlementsTable).set({ customerId: targetId })
    .where(eq(customerPackageEntitlementsTable.customerId, sourceId));
  await tx.update(washSessionsTable).set({ userId: targetId }).where(eq(washSessionsTable.userId, sourceId));
  await tx.update(washVisitsTable).set({ customerId: targetId }).where(eq(washVisitsTable.customerId, sourceId));
  await tx.update(transactionsTable).set({ userId: targetId }).where(eq(transactionsTable.userId, sourceId));
  await tx.update(branchTransactionsTable).set({ customerId: targetId })
    .where(eq(branchTransactionsTable.customerId, sourceId));
  await tx.update(commercialOrdersTable).set({ customerId: targetId })
    .where(eq(commercialOrdersTable.customerId, sourceId));

  const [sourceMembership] = memberships.filter((row) => row.userId === sourceId);
  if (sourceMembership) {
    await tx.update(membershipsTable).set({ userId: targetId })
      .where(eq(membershipsTable.id, sourceMembership.id));
  }

  await tx.update(usersTable).set({ clerkUserId: null, mergedIntoCustomerId: targetId, mergedAt: now, updatedAt: now })
    .where(eq(usersTable.id, sourceId));
  await saveDuplicateAudit(tx, context, "customer", sourceId, targetId, "merged", {
    sourceId,
    targetId,
    matchedPhone: normalizePhone(source.phone) === normalizePhone(target.phone),
    matchedEmail: Boolean(normalizeEmail(source.email) && normalizeEmail(source.email) === normalizeEmail(target.email)),
    sourceHadSignInIdentity: Boolean(source.clerkUserId),
    targetHadSignInIdentity: Boolean(target.clerkUserId),
  }, {
    sourceArchived: true,
    walletCombined: true,
    pointsCombined: true,
    serviceHistoryReassigned: true,
    voucherRedemptionsKeptOnArchivedSourceWhenAlreadyRedeemed: true,
    retainedIdentityCustomerId: retainedIdentityOwner?.id ?? null,
    displacedIdentityMovedToRecovery: Boolean(detachedIdentityOwner),
  });
  return {
    ok: true as const,
    identityRecoveryGuidance: detachedIdentityOwner
      ? mergedCustomerAccountRecovery.guidance
      : null,
  };
}

async function mergeVehicle(tx: DbTransaction, sourceId: number, targetId: number, context: AccessContext) {
  const locked = await tx.select().from(vehiclesTable)
    .where(inArray(vehiclesTable.id, [sourceId, targetId]))
    .orderBy(asc(vehiclesTable.id))
    .for("update");
  const source = locked.find((row) => row.id === sourceId);
  const target = locked.find((row) => row.id === targetId);
  if (!source || !target) return { error: "not_found" as const };
  if (source.mergedIntoVehicleId !== null || target.mergedIntoVehicleId !== null) {
    return { error: "already_merged" as const };
  }
  if (normalizePlate(source.plateNumber) !== normalizePlate(target.plateNumber)) {
    return { error: "not_duplicate" as const };
  }
  const now = new Date();
  const [sourcePlateHistory, targetActivePlates] = await Promise.all([
    tx.select().from(vehiclePlateHistoryTable)
      .where(eq(vehiclePlateHistoryTable.vehicleId, sourceId)),
    tx.select({ normalizedPlate: vehiclePlateHistoryTable.normalizedPlate })
      .from(vehiclePlateHistoryTable)
      .where(and(
        eq(vehiclePlateHistoryTable.vehicleId, targetId),
        isNull(vehiclePlateHistoryTable.effectiveTo),
      )),
  ]);
  const targetActivePlateKeys = new Set(targetActivePlates.map(({ normalizedPlate }) => normalizedPlate));
  for (const plate of sourcePlateHistory) {
    const effectiveTo = plate.effectiveTo ?? (targetActivePlateKeys.has(plate.normalizedPlate) ? now : null);
    const [sameVersion] = await tx.select({ id: vehiclePlateHistoryTable.id })
      .from(vehiclePlateHistoryTable).where(and(
        eq(vehiclePlateHistoryTable.vehicleId, targetId),
        eq(vehiclePlateHistoryTable.normalizedPlate, plate.normalizedPlate),
        eq(vehiclePlateHistoryTable.effectiveFrom, plate.effectiveFrom),
      )).limit(1);
    if (sameVersion) {
      if (plate.effectiveTo === null && effectiveTo !== null) {
        await tx.update(vehiclePlateHistoryTable).set({ effectiveTo })
          .where(eq(vehiclePlateHistoryTable.id, plate.id));
      }
      continue;
    }
    await tx.update(vehiclePlateHistoryTable).set({ vehicleId: targetId, effectiveTo })
      .where(eq(vehiclePlateHistoryTable.id, plate.id));
  }
  const sourceLinks = await tx.select().from(vehicleCustomerLinksTable)
    .where(eq(vehicleCustomerLinksTable.vehicleId, sourceId));
  for (const link of sourceLinks.filter((row) => row.status === "active")) {
    const [collision] = await tx.select({ id: vehicleCustomerLinksTable.id })
      .from(vehicleCustomerLinksTable).where(and(
        eq(vehicleCustomerLinksTable.vehicleId, targetId),
        eq(vehicleCustomerLinksTable.customerId, link.customerId),
        eq(vehicleCustomerLinksTable.relationshipType, link.relationshipType),
        eq(vehicleCustomerLinksTable.status, "active"),
      )).limit(1);
    if (collision) {
      await tx.update(vehicleCustomerLinksTable).set({ status: "inactive", effectiveTo: now })
        .where(eq(vehicleCustomerLinksTable.id, link.id));
    }
  }
  const sourceBusinessVehicleLinks = await tx.select().from(customerBusinessVehiclesTable)
    .where(and(
      eq(customerBusinessVehiclesTable.vehicleId, sourceId),
      eq(customerBusinessVehiclesTable.status, "active"),
    ));
  for (const link of sourceBusinessVehicleLinks) {
    const [collision] = await tx.select({ id: customerBusinessVehiclesTable.id })
      .from(customerBusinessVehiclesTable).where(and(
        eq(customerBusinessVehiclesTable.vehicleId, targetId),
        eq(customerBusinessVehiclesTable.status, "active"),
      )).limit(1);
    if (collision) {
      await tx.update(customerBusinessVehiclesTable).set({ status: "inactive", updatedAt: now })
        .where(eq(customerBusinessVehiclesTable.id, link.id));
    }
  }
  await tx.update(vehicleCustomerLinksTable).set({ vehicleId: targetId })
    .where(eq(vehicleCustomerLinksTable.vehicleId, sourceId));
  await tx.update(customerBusinessVehiclesTable).set({ vehicleId: targetId })
    .where(eq(customerBusinessVehiclesTable.vehicleId, sourceId));
  await tx.update(customerPackageEntitlementsTable).set({ vehicleId: targetId })
    .where(eq(customerPackageEntitlementsTable.vehicleId, sourceId));
  await tx.update(washVisitsTable).set({ vehicleId: targetId }).where(eq(washVisitsTable.vehicleId, sourceId));
  await tx.update(vehicleRecognitionResultsTable).set({ candidateVehicleId: targetId })
    .where(eq(vehicleRecognitionResultsTable.candidateVehicleId, sourceId));
  await tx.update(anprReviewDecisionsTable).set({ masterVehicleId: targetId })
    .where(eq(anprReviewDecisionsTable.masterVehicleId, sourceId));
  await tx.update(vehiclesTable).set({
    brand: target.brand || source.brand,
    model: target.model || source.model,
    color: target.color || source.color,
    notes: target.notes || source.notes,
  }).where(eq(vehiclesTable.id, targetId));
  await tx.update(vehiclesTable).set({ mergedIntoVehicleId: targetId, mergedAt: now })
    .where(eq(vehiclesTable.id, sourceId));
  await saveDuplicateAudit(tx, context, "vehicle", sourceId, targetId, "merged", {
    sourceId,
    targetId,
    matchedCurrentPlate: true,
  }, {
    sourceArchived: true,
    plateHistoryTransferredToSurvivor: true,
    serviceHistoryReassigned: true,
    recognitionReferencesReassigned: true,
  });
  return { ok: true as const };
}

router.get("/master-data/duplicates", requirePermission("customers.read", { platformOnly: true }), async (req, res): Promise<void> => {
  const parsed = ListMasterDataDuplicatesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Loại hồ sơ cần rà soát không hợp lệ." });
    return;
  }
  const suggestions = parsed.data.kind === "customer"
    ? await listCustomerSuggestions()
    : await listVehicleSuggestions();
  const auditRows = suggestions.length
    ? await db.select({ entityId: auditLogsTable.entityId, action: auditLogsTable.action })
      .from(auditLogsTable)
      .where(and(
        eq(auditLogsTable.module, "master_data_duplicates"),
        inArray(auditLogsTable.action, ["ignored", "merged"]),
        inArray(auditLogsTable.entityId, suggestions.map(({ key }) => key)),
      ))
    : [];
  const dismissed = new Set(auditRows.map(({ entityId }) => entityId));
  res.json(ListMasterDataDuplicatesResponse.parse(suggestions.filter(({ key }) => !dismissed.has(key))));
});

router.post(
  "/master-data/duplicates/:kind/:sourceId/:targetId/ignore",
  requireDuplicateWrite,
  async (req, res): Promise<void> => {
    const parsed = duplicatePath.safeParse(req.params);
    if (!parsed.success || parsed.data.sourceId === parsed.data.targetId) {
      res.status(400).json({ error: "Hồ sơ trùng không hợp lệ." });
      return;
    }
    const { kind, sourceId, targetId } = parsed.data;
    const ignored = await db.transaction(async (tx) => {
      if (!await isCurrentDuplicate(kind, sourceId, targetId)) return false;
      await saveDuplicateAudit(tx, actorContext(res), kind, sourceId, targetId, "ignored", {
        sourceId,
        targetId,
      }, { ignored: true });
      return true;
    });
    if (!ignored) {
      res.status(409).json({ error: "Hai hồ sơ không còn khớp theo tiêu chí trùng." });
      return;
    }
    res.sendStatus(204);
  },
);

router.post(
  "/master-data/duplicates/:kind/:sourceId/:targetId/merge",
  requireDuplicateWrite,
  async (req, res): Promise<void> => {
    const parsed = duplicatePath.safeParse(req.params);
    if (!parsed.success || parsed.data.sourceId === parsed.data.targetId) {
      res.status(400).json({ error: "Hồ sơ gộp không hợp lệ." });
      return;
    }
    const body = MergeMasterDataDuplicateBody.safeParse(req.body ?? {});
    if (!body.success) {
      res.status(400).json({ error: "Lựa chọn tài khoản đăng nhập không hợp lệ." });
      return;
    }
    const { kind, sourceId, targetId } = parsed.data;
    if (kind === "vehicle" && body.data.retainedIdentityCustomerId != null) {
      res.status(400).json({ error: "Không thể chọn tài khoản đăng nhập khi gộp phương tiện." });
      return;
    }
    const result = await db.transaction(async (tx) => {
      if (kind === "customer") {
        return mergeCustomer(
          tx,
          sourceId,
          targetId,
          actorContext(res),
          body.data.retainedIdentityCustomerId,
        );
      }
      return mergeVehicle(tx, sourceId, targetId, actorContext(res));
    });
    if ("error" in result) {
      const status = result.error === "not_found" ? 404 : result.error === "already_merged" ? 409 : 409;
      const errorCode = result.error ?? "not_found";
      const messages: Record<
        | "not_found"
        | "already_merged"
        | "not_duplicate"
        | "identity_selection_required"
        | "identity_selection_invalid"
        | "membership_conflict",
        string
      > = {
        not_found: "Không tìm thấy hồ sơ cần gộp.",
        already_merged: "Một trong hai hồ sơ đã được gộp trước đó.",
        not_duplicate: "Hai hồ sơ không còn khớp theo tiêu chí trùng.",
        identity_selection_required: "Chọn tài khoản đăng nhập sẽ được giữ lại trước khi gộp.",
        identity_selection_invalid: "Tài khoản đăng nhập đã chọn không còn gắn với một trong hai hồ sơ.",
        membership_conflict: "Cả hai hồ sơ đều có thẻ thành viên; cần rà soát thủ công trước khi gộp.",
      };
      res.status(status).json({ error: messages[errorCode] });
      return;
    }
    res.json(MergeMasterDataDuplicateResponse.parse({
      kind,
      sourceId,
      targetId,
      message: kind === "customer"
        ? body.data.retainedIdentityCustomerId != null
          ? "Đã gộp hồ sơ khách hàng; lịch sử và liên kết được giữ lại. Tài khoản đăng nhập đã chọn vẫn truy cập được hồ sơ sống sót."
          : "Đã gộp hồ sơ khách hàng; lịch sử và liên kết được giữ lại."
        : "Đã gộp hồ sơ phương tiện; lịch sử và liên kết được giữ lại.",
      identityRecoveryGuidance: "identityRecoveryGuidance" in result
        ? result.identityRecoveryGuidance
        : null,
    }));
  },
);

export default router;
