import { clerkClient, getAuth } from "@clerk/express";
import {
  AllocateCustomerPortalBusinessBenefitBody,
  AddCustomerPortalBusinessDepartmentBody,
  AddCustomerPortalBusinessLocationBody,
  AddCustomerPortalBusinessMemberBody,
  AddCustomerPortalBusinessVehicleBody,
  CreateCustomerPortalBusinessBody,
  CreateCustomerPortalProfileBody,
  CreateCustomerPortalVehicleBody,
  GetCustomerPortalBusinessParams,
  GetCustomerPortalBusinessUsageQueryParams,
  GetCustomerPortalProfileResponse,
  ListCustomerPortalBusinessesResponse,
  ListCustomerPortalVehiclesResponse,
  ShareCustomerPortalVehicleBody,
  ShareCustomerPortalVehicleParams,
  UpdateCustomerPortalBusinessBody,
  UpdateCustomerPortalBusinessMemberBody,
  UpdateCustomerPortalBusinessMemberParams,
  UpdateCustomerPortalBusinessVehicleBody,
  UpdateCustomerPortalBusinessVehicleParams,
  UpdateCustomerPortalProfileBody,
  UpdateCustomerPortalVehicleBody,
  UpdateCustomerPortalVehicleParams,
} from "@workspace/api-zod";
import {
  appUsersTable,
  auditLogsTable,
  branchesTable,
  customerBusinessLocationsTable,
  customerBusinessDepartmentsTable,
  customerBusinessMembersTable,
  customerBusinessesTable,
  customerBusinessVehiclesTable,
  customerPackageEntitlementsTable,
  db,
  machineSessionsTable,
  servicePackageBranchesTable,
  servicePackagesTable,
  transactionsTable,
  usersTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
  washOrdersTable,
  washServicesTable,
  washVisitsTable,
} from "@workspace/db";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { kioskProfileClaim, localPhone } from "../lib/kioskProfileClaim";
import { requireSignedInUser } from "../lib/access-control";
import {
  findMergedCustomerIdentity,
  mergedCustomerAccountRecovery,
} from "../lib/customer-identity-merge";
import { getEntitlementStatus, issueCustomerPackage } from "../lib/customer-packages";

const router: IRouter = Router();
type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Actor = typeof appUsersTable.$inferSelect;

const disabledPassword = () => `disabled:${randomUUID()}`;
const normalizePlate = (value: string) => value.trim().toUpperCase().replace(/\s+/g, " ");
const plateKey = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");

function actorFrom(res: Response): Actor {
  return res.locals.appUser as Actor;
}

function isDevelopmentIdentity(actor: Actor) {
  return process.env.NODE_ENV === "development" &&
    actor.clerkUserId.startsWith("dev:smartwash-portal:");
}

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const value = error as { code?: unknown; cause?: unknown };
  return value.code === "23505" || isUniqueViolation(value.cause, depth + 1);
}

function requestValidationMessage(
  params: { success: boolean; error?: { message: string } },
  body: { success: boolean; error?: { message: string } },
) {
  return !params.success
    ? params.error?.message ?? "Tham số không hợp lệ."
    : body.error?.message ?? "Dữ liệu không hợp lệ.";
}

function audit(
  tx: typeof db | DbTransaction,
  actor: Actor,
  action: string,
  entityType: string,
  entityId: string | number,
  beforeData: Record<string, unknown> | null,
  afterData: Record<string, unknown> | null,
) {
  return tx.insert(auditLogsTable).values({
    userId: actor.id,
    portalType: actor.clerkUserId.endsWith(":business") ? "business" : "customer",
    action,
    module: entityType.startsWith("customer_business") ? "business" : "customer",
    entityType,
    entityId: String(entityId),
    beforeData,
    afterData,
  });
}

async function customerForActor(actor: Actor) {
  const [customer] = await db.select().from(usersTable)
    .where(eq(usersTable.clerkUserId, actor.clerkUserId))
    .limit(1);
  if (customer) return customer.role === "customer" ? customer : null;
  if (!isDevelopmentIdentity(actor)) return null;

  const isBusiness = actor.clerkUserId.endsWith(":business");
  const [existingPhone] = await db.select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.phone, isBusiness ? "0909000002" : "0909000001"))
    .limit(1);
  if (existingPhone) return null;

  const [created] = await db.insert(usersTable).values({
    clerkUserId: actor.clerkUserId,
    name: isBusiness ? "Tài khoản doanh nghiệp mẫu" : "Khách hàng mẫu",
    phone: isBusiness ? "0909000002" : "0909000001",
    email: actor.email,
    passwordHash: disabledPassword(),
    role: "customer",
    customerType: isBusiness ? "business" : "individual",
  }).returning();
  return created ?? null;
}

async function signedInEmail(req: Request, actor: Actor) {
  if (isDevelopmentIdentity(actor)) return actor.email;
  const clerkUserId = getAuth(req).userId;
  if (!clerkUserId) return null;
  const clerkUser = await clerkClient.users.getUser(clerkUserId);
  const address = clerkUser.emailAddresses.find(
    (item) => item.id === clerkUser.primaryEmailAddressId,
  ) ?? clerkUser.emailAddresses[0];
  return address?.verification?.status === "verified" ? address.emailAddress : null;
}

/** Phone numbers the signed-in person has proved to own (Clerk SMS verification). */
async function signedInVerifiedPhones(req: Request, actor: Actor): Promise<string[]> {
  if (isDevelopmentIdentity(actor)) return [];
  const clerkUserId = getAuth(req).userId;
  if (!clerkUserId) return [];
  const clerkUser = await clerkClient.users.getUser(clerkUserId);
  return clerkUser.phoneNumbers
    .filter((item) => item.verification?.status === "verified")
    .map((item) => item.phoneNumber);
}

async function requireCustomer(req: Request, res: Response) {
  const actor = actorFrom(res);
  if (await rejectMergedIdentity(actor, res)) return null;
  const customer = await customerForActor(actor);
  if (!customer) {
    res.status(404).json({ error: "Hãy hoàn tất hồ sơ khách hàng trước.", code: "CUSTOMER_PROFILE_REQUIRED" });
    return null;
  }
  return customer;
}

async function rejectMergedIdentity(actor: Actor, res: Response) {
  const mergedIdentity = await findMergedCustomerIdentity(actor.clerkUserId);
  if (!mergedIdentity) return false;
  res.status(409).json(mergedCustomerAccountRecovery);
  return true;
}

async function addVehicleRelationship(
  tx: DbTransaction,
  vehicleId: number,
  customerId: number,
  relationshipType: "owner" | "user" | "payer" | "driver",
) {
  const [existing] = await tx.select({ id: vehicleCustomerLinksTable.id })
    .from(vehicleCustomerLinksTable)
    .where(and(
      eq(vehicleCustomerLinksTable.vehicleId, vehicleId),
      eq(vehicleCustomerLinksTable.customerId, customerId),
      eq(vehicleCustomerLinksTable.relationshipType, relationshipType),
      eq(vehicleCustomerLinksTable.status, "active"),
    ))
    .limit(1);
  if (!existing) {
    await tx.insert(vehicleCustomerLinksTable).values({ vehicleId, customerId, relationshipType });
  }
}

async function vehicleView(vehicleId: number, customerId: number) {
  const [vehicle] = await db.select({
    id: vehiclesTable.id,
    customerId: vehiclesTable.customerId,
    plateNumber: vehiclesTable.plateNumber,
    vehicleType: vehiclesTable.vehicleType,
    brand: vehiclesTable.brand,
    model: vehiclesTable.model,
    color: vehiclesTable.color,
  }).from(vehiclesTable)
    .where(and(
      eq(vehiclesTable.id, vehicleId),
      isNull(vehiclesTable.mergedIntoVehicleId),
    ))
    .limit(1);
  if (!vehicle) return null;
  const [links, [visitSummary]] = await Promise.all([
    db.select({
      customerId: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      relationshipType: vehicleCustomerLinksTable.relationshipType,
      status: vehicleCustomerLinksTable.status,
    }).from(vehicleCustomerLinksTable)
      .innerJoin(usersTable, eq(vehicleCustomerLinksTable.customerId, usersTable.id))
      .where(and(
        eq(vehicleCustomerLinksTable.vehicleId, vehicleId),
        eq(vehicleCustomerLinksTable.status, "active"),
      )),
    db.select({
      totalVisits: sql<number>`count(*)::int`,
      lastWash: sql<Date | null>`max(${washVisitsTable.arrivedAt})`,
    }).from(washVisitsTable)
      .where(and(
        eq(washVisitsTable.vehicleId, vehicleId),
        eq(washVisitsTable.status, "exited"),
      )),
  ]);
  const relationshipType = vehicle.customerId === customerId
    ? "owner"
    : links.find((link) => link.customerId === customerId)?.relationshipType ?? "user";
  return {
    ...vehicle,
    relationshipType,
    customerRelations: links.map(({ customerId: linkedId, name, phone, relationshipType: role, status }) => ({
      customerId: linkedId,
      name,
      phone,
      relationshipType: role,
      status,
    })),
    totalVisits: visitSummary?.totalVisits ?? 0,
    lastWash: visitSummary?.lastWash?.toISOString() ?? null,
  };
}

async function listCustomerVehicles(customerId: number) {
  const owned = await db.select({ id: vehiclesTable.id })
    .from(vehiclesTable)
    .where(and(
      eq(vehiclesTable.customerId, customerId),
      isNull(vehiclesTable.mergedIntoVehicleId),
    ));
  const linked = await db.select({ id: vehicleCustomerLinksTable.vehicleId })
    .from(vehicleCustomerLinksTable)
    .where(and(
      eq(vehicleCustomerLinksTable.customerId, customerId),
      eq(vehicleCustomerLinksTable.status, "active"),
    ));
  const ids = [...new Set([...owned.map(({ id }) => id), ...linked.map(({ id }) => id)])];
  const views = await Promise.all(ids.map((id) => vehicleView(id, customerId)));
  return views.filter((view): view is NonNullable<typeof view> => Boolean(view));
}

async function businessSummaries(customerId: number) {
  const rows = await db.select({
    business: customerBusinessesTable,
    role: customerBusinessMembersTable.memberRole,
  }).from(customerBusinessMembersTable)
    .innerJoin(customerBusinessesTable, eq(customerBusinessMembersTable.businessId, customerBusinessesTable.id))
    .where(and(
      eq(customerBusinessMembersTable.customerId, customerId),
      eq(customerBusinessMembersTable.status, "active"),
    ))
    .orderBy(asc(customerBusinessesTable.legalName));
  return Promise.all(rows.map(async ({ business, role }) => {
    const driver = role === "driver";
    const [members, vehicles, locations] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(customerBusinessMembersTable)
        .where(and(
          eq(customerBusinessMembersTable.businessId, business.id),
          eq(customerBusinessMembersTable.status, "active"),
          driver ? eq(customerBusinessMembersTable.customerId, customerId) : undefined,
        )),
      db.select({ count: sql<number>`count(*)::int` }).from(customerBusinessVehiclesTable)
        .where(and(
          eq(customerBusinessVehiclesTable.businessId, business.id),
          eq(customerBusinessVehiclesTable.status, "active"),
          driver ? eq(customerBusinessVehiclesTable.assignedCustomerId, customerId) : undefined,
        )),
      driver
        ? db.select({
            count: sql<number>`count(distinct ${customerBusinessVehiclesTable.locationId})::int`,
          }).from(customerBusinessVehiclesTable).where(and(
            eq(customerBusinessVehiclesTable.businessId, business.id),
            eq(customerBusinessVehiclesTable.status, "active"),
            eq(customerBusinessVehiclesTable.assignedCustomerId, customerId),
          ))
        : db.select({ count: sql<number>`count(*)::int` }).from(customerBusinessLocationsTable)
            .where(and(eq(customerBusinessLocationsTable.businessId, business.id), eq(customerBusinessLocationsTable.status, "active"))),
    ]);
    return {
      id: business.id,
      legalName: business.legalName,
      taxCode: driver ? null : business.taxCode,
      status: business.status,
      role,
      memberCount: members[0]?.count ?? 0,
      vehicleCount: vehicles[0]?.count ?? 0,
      locationCount: locations[0]?.count ?? 0,
      createdAt: business.createdAt.toISOString(),
    };
  }));
}

async function getBusinessMembership(businessId: number, customerId: number) {
  const [row] = await db.select({
    memberId: customerBusinessMembersTable.id,
    role: customerBusinessMembersTable.memberRole,
    status: customerBusinessMembersTable.status,
    businessStatus: customerBusinessesTable.status,
  }).from(customerBusinessMembersTable)
    .innerJoin(customerBusinessesTable, eq(customerBusinessMembersTable.businessId, customerBusinessesTable.id))
    .where(and(
      eq(customerBusinessMembersTable.businessId, businessId),
      eq(customerBusinessMembersTable.customerId, customerId),
      eq(customerBusinessMembersTable.status, "active"),
    ))
    .limit(1);
  return row ?? null;
}

async function requireBusinessAdmin(
  businessId: number,
  customerId: number,
  res: Response,
) {
  const membership = await getBusinessMembership(businessId, customerId);
  if (!membership || membership.businessStatus !== "active") {
    res.status(404).json({ error: "Không tìm thấy doanh nghiệp hoặc bạn không có quyền truy cập." });
    return null;
  }
  if (membership.role !== "owner" && membership.role !== "administrator") {
    res.status(403).json({ error: "Chỉ chủ doanh nghiệp hoặc quản trị viên mới được thực hiện thao tác này." });
    return null;
  }
  return membership;
}

async function businessDetail(businessId: number, customerId: number) {
  const membership = await getBusinessMembership(businessId, customerId);
  if (!membership || membership.businessStatus !== "active") return null;
  const [business] = await db.select().from(customerBusinessesTable)
    .where(eq(customerBusinessesTable.id, businessId))
    .limit(1);
  if (!business) return null;
  const driver = membership.role === "driver";
  const driverLocationRows = driver
    ? await db.select({ locationId: customerBusinessVehiclesTable.locationId })
        .from(customerBusinessVehiclesTable)
        .where(and(
          eq(customerBusinessVehiclesTable.businessId, businessId),
          eq(customerBusinessVehiclesTable.assignedCustomerId, customerId),
          eq(customerBusinessVehiclesTable.status, "active"),
        ))
    : [];
  const driverLocationIds = [...new Set(
    driverLocationRows
      .map(({ locationId }) => locationId)
      .filter((locationId): locationId is number => locationId !== null),
  )];
  const memberConditions = [
    eq(customerBusinessMembersTable.businessId, businessId),
    eq(customerBusinessMembersTable.status, "active"),
    driver ? eq(customerBusinessMembersTable.customerId, customerId) : undefined,
  ];
  const locationConditions = [
    eq(customerBusinessLocationsTable.businessId, businessId),
    eq(customerBusinessLocationsTable.status, "active"),
    driver ? inArray(customerBusinessLocationsTable.id, driverLocationIds) : undefined,
  ];
  const departmentConditions = [
    eq(customerBusinessDepartmentsTable.businessId, businessId),
    eq(customerBusinessDepartmentsTable.status, "active"),
  ];
  const fleetConditions = [
    eq(customerBusinessVehiclesTable.businessId, businessId),
    eq(customerBusinessVehiclesTable.status, "active"),
    driver ? eq(customerBusinessVehiclesTable.assignedCustomerId, customerId) : undefined,
  ];
  const entitlementConditions = [
    eq(customerPackageEntitlementsTable.businessId, businessId),
    driver ? eq(customerPackageEntitlementsTable.customerId, customerId) : undefined,
  ];
  const [memberRows, locations, departments, fleet, entitlements] = await Promise.all([
    db.select({
      businessId: customerBusinessMembersTable.businessId,
      customerId: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      email: usersTable.email,
      memberRole: customerBusinessMembersTable.memberRole,
      departmentId: customerBusinessMembersTable.departmentId,
      departmentName: customerBusinessDepartmentsTable.departmentName,
      status: customerBusinessMembersTable.status,
      joinedAt: customerBusinessMembersTable.effectiveFrom,
    }).from(customerBusinessMembersTable)
      .innerJoin(usersTable, eq(customerBusinessMembersTable.customerId, usersTable.id))
      .leftJoin(customerBusinessDepartmentsTable, eq(customerBusinessMembersTable.departmentId, customerBusinessDepartmentsTable.id))
      .where(and(...memberConditions))
      .orderBy(asc(usersTable.name)),
    db.select().from(customerBusinessLocationsTable)
      .where(and(...locationConditions))
      .orderBy(asc(customerBusinessLocationsTable.locationName)),
    db.select().from(customerBusinessDepartmentsTable)
      .where(and(...departmentConditions))
      .orderBy(asc(customerBusinessDepartmentsTable.departmentName)),
    db.select({
      assignment: customerBusinessVehiclesTable,
      vehicle: vehiclesTable,
      assignedName: usersTable.name,
      locationName: customerBusinessLocationsTable.locationName,
      totalVisits: sql<number>`count(${washVisitsTable.id})::int`,
      lastWash: sql<Date | null>`max(${washVisitsTable.arrivedAt})`,
    }).from(customerBusinessVehiclesTable)
      .innerJoin(vehiclesTable, eq(customerBusinessVehiclesTable.vehicleId, vehiclesTable.id))
      .leftJoin(usersTable, eq(customerBusinessVehiclesTable.assignedCustomerId, usersTable.id))
      .leftJoin(customerBusinessLocationsTable, eq(customerBusinessVehiclesTable.locationId, customerBusinessLocationsTable.id))
      .leftJoin(washVisitsTable, eq(washVisitsTable.vehicleId, vehiclesTable.id))
      .where(and(...fleetConditions))
      .groupBy(
        customerBusinessVehiclesTable.id, vehiclesTable.id, usersTable.id, customerBusinessLocationsTable.id,
      )
      .orderBy(asc(vehiclesTable.plateNumber)),
    db.select({
      entitlement: customerPackageEntitlementsTable,
      servicePackage: servicePackagesTable,
    }).from(customerPackageEntitlementsTable)
      .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
      .where(and(...entitlementConditions))
      .orderBy(desc(customerPackageEntitlementsTable.issuedAt)),
  ]);
  const summaries = await businessSummaries(customerId);
  const summary = summaries.find((item) => item.id === businessId);
  const visibleDepartments = driver
    ? departments.filter((department) => memberRows.some((member) => member.departmentId === department.id))
    : departments;
  return {
    ...summary,
    ...(driver ? {
      taxCode: null,
      memberCount: memberRows.length,
      vehicleCount: fleet.length,
      locationCount: locations.length,
    } : {}),
    contactName: business.contactName,
    contactEmail: business.contactEmail,
    contactPhone: business.contactPhone,
    role: membership.role,
    members: memberRows.map((member) => ({ ...member, joinedAt: member.joinedAt.toISOString() })),
    locations: locations.map((location) => ({ ...location, createdAt: location.createdAt.toISOString() })),
    departments: visibleDepartments.map((department) => ({ ...department, createdAt: department.createdAt.toISOString() })),
    vehicles: fleet.map(({ assignment, vehicle, assignedName, locationName, totalVisits, lastWash }) => ({
      id: assignment.id,
      businessId: assignment.businessId,
      vehicleId: vehicle.id,
      plateNumber: vehicle.plateNumber,
      vehicleType: vehicle.vehicleType,
      brand: vehicle.brand,
      model: vehicle.model,
      color: vehicle.color,
      assignedCustomerId: assignment.assignedCustomerId,
      assignedCustomerName: assignedName,
      locationId: assignment.locationId,
      locationName,
      status: assignment.status,
      totalVisits,
      lastWash: lastWash?.toISOString() ?? null,
    })),
    benefits: entitlements.map(({ entitlement, servicePackage }) => ({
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
      issuedAt: entitlement.issuedAt.toISOString(),
      validFrom: entitlement.validFrom.toISOString(),
      expiresAt: entitlement.expiresAt?.toISOString() ?? null,
      branchIds: entitlement.branchIds,
      coveredVehicleTypes: entitlement.coveredVehicleTypes,
      coveredModes: entitlement.coveredModes,
      voucherCode: entitlement.voucherCode,
    })),
  };
}

async function customerPortalProfile(customer: typeof usersTable.$inferSelect) {
  const vehicles = await listCustomerVehicles(customer.id);
  const [businesses, visits, packageRows, walletRows] = await Promise.all([
    businessSummaries(customer.id),
    db.select({
      visit: washVisitsTable,
      branchName: branchesTable.name,
      amount: washOrdersTable.totalAmount,
      trackId: sql<string | null>`(select s.id from ${machineSessionsTable} s where s.visit_id = ${washVisitsTable.id} and s.created_at > now() - interval '90 days' order by s.created_at desc limit 1)`,
    }).from(washVisitsTable)
      .innerJoin(branchesTable, eq(washVisitsTable.branchId, branchesTable.id))
      .leftJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
      .where(or(
        eq(washVisitsTable.customerId, customer.id),
        inArray(washVisitsTable.vehicleId, vehicles.length ? vehicles.map((vehicle) => vehicle.id) : [-1]),
      ))
      .orderBy(desc(washVisitsTable.arrivedAt))
      .limit(10),
    db.select({
      entitlement: customerPackageEntitlementsTable,
      servicePackage: servicePackagesTable,
    }).from(customerPackageEntitlementsTable)
      .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
      .where(eq(customerPackageEntitlementsTable.customerId, customer.id))
      .orderBy(desc(customerPackageEntitlementsTable.issuedAt)),
    db.select().from(transactionsTable)
      .where(eq(transactionsTable.userId, customer.id))
      .orderBy(desc(transactionsTable.createdAt))
      .limit(20),
  ]);
  return {
    profile: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      customerType: customer.customerType,
      membershipTier: customer.membershipTier,
      walletBalance: Number(customer.walletBalance),
      points: customer.points,
      createdAt: customer.createdAt.toISOString(),
    },
    vehicles,
    businesses,
    recentVisits: visits.map(({ visit, branchName, amount, trackId }) => ({
      trackId,
      id: visit.id,
      publicId: visit.publicId,
      branchName,
      plateNumber: visit.plateNumber,
      vehicleType: visit.vehicleType,
      washMode: visit.washMode,
      status: visit.status,
      totalAmount: amount ? Number(amount) : 0,
      arrivedAt: visit.arrivedAt.toISOString(),
      exitedAt: visit.exitedAt?.toISOString() ?? null,
    })),
    packages: packageRows.map(({ entitlement, servicePackage }) => ({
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
      issuedAt: entitlement.issuedAt.toISOString(),
      validFrom: entitlement.validFrom.toISOString(),
      expiresAt: entitlement.expiresAt?.toISOString() ?? null,
      branchIds: entitlement.branchIds,
      coveredVehicleTypes: entitlement.coveredVehicleTypes,
      coveredModes: entitlement.coveredModes,
      voucherCode: entitlement.voucherCode,
    })),
    walletTransactions: walletRows.map((transaction) => ({
      id: transaction.id,
      type: transaction.type,
      amount: Number(transaction.amount),
      description: transaction.description ?? undefined,
      balanceAfter: transaction.balanceAfter === null ? null : Number(transaction.balanceAfter),
      idempotencyKey: transaction.idempotencyKey,
      createdAt: transaction.createdAt.toISOString(),
    })),
  };
}

router.use(requireSignedInUser);

router.get("/customer-portal/me", async (req, res): Promise<void> => {
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  res.json(GetCustomerPortalProfileResponse.parse(await customerPortalProfile(customer)));
});

router.post("/customer-portal/me", async (req, res): Promise<void> => {
  const parsed = CreateCustomerPortalProfileBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const actor = actorFrom(res);
  if (await rejectMergedIdentity(actor, res)) return;
  const alreadyLinked = await customerForActor(actor);
  if (alreadyLinked) {
    res.status(409).json({ error: "Tài khoản đã được liên kết với hồ sơ khách hàng." });
    return;
  }
  const [nonCustomerAccount] = await db.select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.clerkUserId, actor.clerkUserId))
    .limit(1);
  if (nonCustomerAccount) {
    res.status(403).json({ error: "Tài khoản này không thể tạo hồ sơ khách hàng." });
    return;
  }
  const email = await signedInEmail(req, actor);
  if (!email) {
    res.status(403).json({ error: "Cần xác minh email đăng nhập trước khi tạo hồ sơ." });
    return;
  }
  const existingByEmail = await db.select().from(usersTable)
    .where(ilike(usersTable.email, email))
    .limit(2);
  let linked = existingByEmail.find((row) => !row.clerkUserId);
  if (existingByEmail.some((row) => row.clerkUserId && row.clerkUserId !== actor.clerkUserId)) {
    res.status(409).json({ error: "Email này đã được liên kết với một tài khoản khác." });
    return;
  }
  if (existingByEmail.length > 1) {
    res.status(409).json({ error: "Có nhiều hồ sơ cùng email. Vui lòng liên hệ hỗ trợ để hợp nhất dữ liệu." });
    return;
  }
  if (!linked) {
    // A profile created at a kiosk has a phone but no email. It is handed over only to someone who
    // verified that phone: a typed number alone must not open another person's profile.
    const [byPhone] = await db.select().from(usersTable)
      .where(eq(usersTable.phone, localPhone(parsed.data.phone))).limit(1);
    const claim = kioskProfileClaim(byPhone, byPhone ? await signedInVerifiedPhones(req, actor) : []);
    if (claim === "verify") {
      res.status(409).json({
        error: "Số điện thoại này đã có hồ sơ tại trạm. Hãy xác minh số điện thoại trong tài khoản rồi thử lại, hoặc nhờ nhân viên trạm.",
        code: "PHONE_VERIFICATION_REQUIRED",
      });
      return;
    }
    if (claim === "link") linked = byPhone;
  }
  try {
    const customer = await db.transaction(async (tx) => {
      const [saved] = linked
        ? await tx.update(usersTable)
            .set({ clerkUserId: actor.clerkUserId, name: parsed.data.name.trim(), email: linked.email ?? email, updatedAt: new Date() })
            .where(and(eq(usersTable.id, linked.id), isNull(usersTable.clerkUserId)))
            .returning()
        : await tx.insert(usersTable).values({
            clerkUserId: actor.clerkUserId,
            name: parsed.data.name.trim(),
            phone: localPhone(parsed.data.phone),
            email,
            passwordHash: disabledPassword(),
            role: "customer",
            customerType: "individual",
          }).returning();
      if (!saved) return null;
      await audit(tx, actor, linked ? "linked" : "created", "customer_profile", saved.id, linked
        ? { id: linked.id, name: linked.name, phone: linked.phone }
        : null, {
        id: saved.id,
        name: saved.name,
        phone: saved.phone,
        email: saved.email,
      });
      return saved;
    });
    if (!customer) {
      res.status(500).json({ error: "Không thể lưu hồ sơ khách hàng." });
      return;
    }
    res.status(201).json(await customerPortalProfile(customer));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Số điện thoại hoặc tài khoản đã được sử dụng." });
      return;
    }
    throw error;
  }
});

router.patch("/customer-portal/me", async (req, res): Promise<void> => {
  const parsed = UpdateCustomerPortalProfileBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  try {
    await db.transaction(async (tx) => {
      await tx.update(usersTable).set({
        ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
        ...(parsed.data.phone ? { phone: parsed.data.phone.trim() } : {}),
        updatedAt: new Date(),
      }).where(eq(usersTable.id, customer.id));
      await audit(tx, actorFrom(res), "updated", "customer_profile", customer.id, {
        name: customer.name,
        phone: customer.phone,
      }, parsed.data);
    });
    const refreshed = await customerForActor(actorFrom(res));
    if (!refreshed) {
      res.status(500).json({ error: "Không thể tải lại hồ sơ." });
      return;
    }
    res.json(await customerPortalProfile(refreshed));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Số điện thoại này đã thuộc về hồ sơ khác." });
      return;
    }
    throw error;
  }
});

router.get("/customer-portal/catalog", async (_req, res): Promise<void> => {
  const [branches, services, packages] = await Promise.all([
    db.select().from(branchesTable).orderBy(asc(branchesTable.name)),
    db.select().from(washServicesTable).where(eq(washServicesTable.isActive, true))
      .orderBy(asc(washServicesTable.sortOrder), asc(washServicesTable.name)),
    db.select().from(servicePackagesTable).where(eq(servicePackagesTable.status, "active"))
      .orderBy(asc(servicePackagesTable.packageName)),
  ]);
  const packageBranches = packages.length
    ? await db.select().from(servicePackageBranchesTable)
        .where(inArray(servicePackageBranchesTable.packageId, packages.map(({ id }) => id)))
    : [];
  const branchIdsByPackage = new Map<number, number[]>();
  for (const row of packageBranches) {
    const ids = branchIdsByPackage.get(row.packageId) ?? [];
    ids.push(row.branchId);
    branchIdsByPackage.set(row.packageId, ids);
  }
  res.json({
    branches: branches.filter((branch) => branch.status === "open" || branch.status === "busy").map((branch) => ({
      id: branch.id,
      name: branch.name,
      address: branch.address,
      district: branch.district,
      status: branch.status,
      lat: branch.lat === null ? null : Number(branch.lat),
      lng: branch.lng === null ? null : Number(branch.lng),
    })),
    services: services.map((service) => ({
      code: service.code,
      name: service.name,
      description: service.description,
      branchId: service.branchId,
      basePrice: Number(service.price),
      vehicleTypes: service.vehicleTypes,
      modes: service.modes,
      pricingRules: service.pricingRules,
    })),
    packages: packages.map((servicePackage) => ({
      ...servicePackage,
      price: Number(servicePackage.price),
      branchIds: branchIdsByPackage.get(servicePackage.id) ?? [],
    })),
  });
});

router.get("/customer-portal/vehicles", async (_req, res): Promise<void> => {
  const customer = await requireCustomer(_req, res);
  if (!customer) return;
  const views = await listCustomerVehicles(customer.id);
  res.json(ListCustomerPortalVehiclesResponse.parse(views));
});

router.post("/customer-portal/vehicles", async (req, res): Promise<void> => {
  const parsed = CreateCustomerPortalVehicleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  const plateNumber = normalizePlate(parsed.data.plateNumber);
  try {
    const vehicle = await db.transaction(async (tx) => {
      const [created] = await tx.insert(vehiclesTable).values({
        customerId: customer.id,
        plateNumber,
        vehicleType: parsed.data.vehicleType,
        brand: parsed.data.brand ?? null,
        model: parsed.data.model ?? null,
        color: parsed.data.color ?? null,
      }).returning();
      await tx.insert(vehiclePlateHistoryTable).values({
        vehicleId: created.id,
        plateNumber,
        normalizedPlate: plateKey(plateNumber),
        source: "customer_portal",
      });
      await addVehicleRelationship(tx, created.id, customer.id, "owner");
      await audit(tx, actorFrom(res), "created", "vehicle", created.id, null, {
        plateNumber, vehicleType: created.vehicleType,
      });
      return created;
    });
    res.status(201).json(await vehicleView(vehicle.id, customer.id));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Biển số xe đã được đăng ký." });
      return;
    }
    throw error;
  }
});

router.patch("/customer-portal/vehicles/:vehicleId", async (req, res): Promise<void> => {
  const params = UpdateCustomerPortalVehicleParams.safeParse(req.params);
  const parsed = UpdateCustomerPortalVehicleBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  const [vehicle] = await db.select().from(vehiclesTable)
    .where(and(
      eq(vehiclesTable.id, params.data.vehicleId),
      eq(vehiclesTable.customerId, customer.id),
      isNull(vehiclesTable.mergedIntoVehicleId),
    ))
    .limit(1);
  if (!vehicle) {
    res.status(404).json({ error: "Chỉ chủ sở hữu mới có thể sửa thông tin phương tiện." });
    return;
  }
  const nextPlate = parsed.data.plateNumber ? normalizePlate(parsed.data.plateNumber) : vehicle.plateNumber;
  try {
    await db.transaction(async (tx) => {
      if (plateKey(nextPlate) !== plateKey(vehicle.plateNumber)) {
        await tx.update(vehiclePlateHistoryTable).set({ effectiveTo: new Date() })
          .where(and(eq(vehiclePlateHistoryTable.vehicleId, vehicle.id), isNull(vehiclePlateHistoryTable.effectiveTo)));
        await tx.insert(vehiclePlateHistoryTable).values({
          vehicleId: vehicle.id,
          plateNumber: nextPlate,
          normalizedPlate: plateKey(nextPlate),
          source: "customer_portal",
        });
      }
      await tx.update(vehiclesTable).set({
        plateNumber: nextPlate,
        ...(parsed.data.vehicleType ? { vehicleType: parsed.data.vehicleType } : {}),
        ...(parsed.data.brand !== undefined ? { brand: parsed.data.brand } : {}),
        ...(parsed.data.model !== undefined ? { model: parsed.data.model } : {}),
        ...(parsed.data.color !== undefined ? { color: parsed.data.color } : {}),
      }).where(eq(vehiclesTable.id, vehicle.id));
      await audit(tx, actorFrom(res), "updated", "vehicle", vehicle.id, {
        plateNumber: vehicle.plateNumber,
        vehicleType: vehicle.vehicleType,
      }, {
        plateNumber: nextPlate,
        vehicleType: parsed.data.vehicleType ?? vehicle.vehicleType,
      });
    });
    res.json(await vehicleView(vehicle.id, customer.id));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Biển số xe này đã được sử dụng." });
      return;
    }
    throw error;
  }
});

router.post("/customer-portal/vehicles/:vehicleId/users", async (req, res): Promise<void> => {
  const params = ShareCustomerPortalVehicleParams.safeParse(req.params);
  const parsed = ShareCustomerPortalVehicleBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  const [vehicle] = await db.select().from(vehiclesTable)
    .where(and(
      eq(vehiclesTable.id, params.data.vehicleId),
      eq(vehiclesTable.customerId, customer.id),
      isNull(vehiclesTable.mergedIntoVehicleId),
    ))
    .limit(1);
  if (!vehicle) {
    res.status(404).json({ error: "Chỉ chủ sở hữu mới có thể chia sẻ phương tiện." });
    return;
  }
  let [linkedCustomer] = await db.select().from(usersTable)
    .where(eq(usersTable.phone, parsed.data.phone.trim()))
    .limit(1);
  if (!linkedCustomer) {
    try {
      [linkedCustomer] = await db.insert(usersTable).values({
        name: parsed.data.name.trim(),
        phone: parsed.data.phone.trim(),
        email: parsed.data.email ?? null,
        passwordHash: disabledPassword(),
        role: "customer",
        customerType: "individual",
      }).returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        res.status(409).json({ error: "Số điện thoại đã được đăng ký." });
        return;
      }
      throw error;
    }
  }
  if (linkedCustomer.role !== "customer") {
    res.status(409).json({ error: "Số điện thoại này đang thuộc một tài khoản nhân viên." });
    return;
  }
  if (linkedCustomer.id === customer.id) {
    res.status(400).json({ error: "Không thể chia sẻ xe với chính mình." });
    return;
  }
  await db.transaction(async (tx) => {
    if (parsed.data.relationshipType === "owner") {
      await tx.update(vehicleCustomerLinksTable).set({
        status: "inactive",
        effectiveTo: new Date(),
      }).where(and(
        eq(vehicleCustomerLinksTable.vehicleId, vehicle.id),
        eq(vehicleCustomerLinksTable.relationshipType, "owner"),
        eq(vehicleCustomerLinksTable.status, "active"),
      ));
      await tx.update(vehiclesTable).set({ customerId: linkedCustomer.id })
        .where(eq(vehiclesTable.id, vehicle.id));
    }
    await addVehicleRelationship(tx, vehicle.id, linkedCustomer.id, parsed.data.relationshipType);
    await audit(tx, actorFrom(res), "shared", "vehicle", vehicle.id, null, {
      customerId: linkedCustomer.id,
      relationshipType: parsed.data.relationshipType,
    });
  });
  res.status(201).json(await vehicleView(
    vehicle.id,
    parsed.data.relationshipType === "owner" ? linkedCustomer.id : customer.id,
  ));
});

router.get("/customer-portal/businesses", async (_req, res): Promise<void> => {
  const customer = await requireCustomer(_req, res);
  if (!customer) return;
  res.json(ListCustomerPortalBusinessesResponse.parse(await businessSummaries(customer.id)));
});

router.post("/customer-portal/businesses", async (req, res): Promise<void> => {
  const parsed = CreateCustomerPortalBusinessBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  try {
    const businessId = await db.transaction(async (tx) => {
      const [business] = await tx.insert(customerBusinessesTable).values({
        legalName: parsed.data.legalName.trim(),
        taxCode: parsed.data.taxCode?.trim() || null,
        contactName: parsed.data.contactName.trim(),
        contactEmail: parsed.data.email.trim(),
        contactPhone: parsed.data.phone.trim(),
        status: "active",
      }).returning();
      await tx.insert(customerBusinessMembersTable).values({
        businessId: business.id,
        customerId: customer.id,
        memberRole: "owner",
      });
      await tx.insert(customerBusinessLocationsTable).values({
        businessId: business.id,
        locationName: parsed.data.locationName.trim(),
        address: parsed.data.address.trim(),
        contactName: parsed.data.contactName.trim(),
        contactPhone: parsed.data.phone.trim(),
      });
      await tx.update(usersTable).set({ customerType: "business", updatedAt: new Date() })
        .where(eq(usersTable.id, customer.id));
      await audit(tx, actorFrom(res), "created", "customer_business", business.id, null, {
        legalName: business.legalName,
        taxCode: business.taxCode,
      });
      return business.id;
    });
    const summaries = await businessSummaries(customer.id);
    res.status(201).json(summaries.find((item) => item.id === businessId));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã số thuế này đã được đăng ký." });
      return;
    }
    throw error;
  }
});

router.get("/customer-portal/businesses/:businessId", async (req, res): Promise<void> => {
  const params = GetCustomerPortalBusinessParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  const detail = await businessDetail(params.data.businessId, customer.id);
  if (!detail) {
    res.status(404).json({ error: "Không tìm thấy doanh nghiệp hoặc bạn không có quyền truy cập." });
    return;
  }
  res.json(detail);
});

router.patch("/customer-portal/businesses/:businessId", async (req, res): Promise<void> => {
  const params = GetCustomerPortalBusinessParams.safeParse(req.params);
  const parsed = UpdateCustomerPortalBusinessBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  const membership = await requireBusinessAdmin(params.data.businessId, customer.id, res);
  if (!membership) return;
  try {
    const [before] = await db.select().from(customerBusinessesTable)
      .where(eq(customerBusinessesTable.id, params.data.businessId)).limit(1);
    if (!before) {
      res.status(404).json({ error: "Không tìm thấy doanh nghiệp." });
      return;
    }
    await db.transaction(async (tx) => {
      await tx.update(customerBusinessesTable).set({
        ...(parsed.data.legalName ? { legalName: parsed.data.legalName.trim() } : {}),
        ...(parsed.data.taxCode !== undefined ? { taxCode: parsed.data.taxCode?.trim() || null } : {}),
        ...(parsed.data.contactName !== undefined ? { contactName: parsed.data.contactName.trim() } : {}),
        ...(parsed.data.email !== undefined ? { contactEmail: parsed.data.email.trim() } : {}),
        ...(parsed.data.phone !== undefined ? { contactPhone: parsed.data.phone.trim() } : {}),
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        updatedAt: new Date(),
      }).where(eq(customerBusinessesTable.id, params.data.businessId));
      await audit(tx, actorFrom(res), "updated", "customer_business", params.data.businessId, {
        legalName: before.legalName,
        status: before.status,
      }, parsed.data);
    });
    const summaries = await businessSummaries(customer.id);
    res.json(summaries.find((item) => item.id === params.data.businessId));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Mã số thuế này đã được đăng ký." });
      return;
    }
    throw error;
  }
});

router.post("/customer-portal/businesses/:businessId/departments", async (req, res): Promise<void> => {
  const params = GetCustomerPortalBusinessParams.safeParse(req.params);
  const parsed = AddCustomerPortalBusinessDepartmentBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  if (!await requireBusinessAdmin(params.data.businessId, customer.id, res)) return;
  const departmentName = parsed.data.departmentName.trim();
  if (!departmentName) {
    res.status(400).json({ error: "Tên phòng ban không được để trống." });
    return;
  }
  try {
    const department = await db.transaction(async (tx) => {
      const [created] = await tx.insert(customerBusinessDepartmentsTable).values({
        businessId: params.data.businessId,
        departmentName,
      }).returning();
      await audit(tx, actorFrom(res), "created", "customer_business_department", created.id, null, {
        businessId: created.businessId,
        departmentName: created.departmentName,
      });
      return created;
    });
    res.status(201).json({ ...department, createdAt: department.createdAt.toISOString() });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Phòng ban này đã tồn tại." });
      return;
    }
    throw error;
  }
});

router.post("/customer-portal/businesses/:businessId/members", async (req, res): Promise<void> => {
  const params = GetCustomerPortalBusinessParams.safeParse(req.params);
  const parsed = AddCustomerPortalBusinessMemberBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  const membership = await requireBusinessAdmin(params.data.businessId, customer.id, res);
  if (!membership) return;
  let [memberCustomer] = await db.select().from(usersTable)
    .where(eq(usersTable.phone, parsed.data.phone.trim()))
    .limit(1);
  if (!memberCustomer) {
    try {
      [memberCustomer] = await db.insert(usersTable).values({
        name: parsed.data.name.trim(),
        phone: parsed.data.phone.trim(),
        email: parsed.data.email ?? null,
        passwordHash: disabledPassword(),
        role: "customer",
        customerType: "individual",
      }).returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        res.status(409).json({ error: "Số điện thoại đã được đăng ký." });
        return;
      }
      throw error;
    }
  }
  if (memberCustomer.id === customer.id) {
    res.status(400).json({ error: "Chủ doanh nghiệp không thể được thêm lần nữa." });
    return;
  }
  if (memberCustomer.role !== "customer") {
    res.status(409).json({ error: "Số điện thoại này đang thuộc một tài khoản nhân viên." });
    return;
  }
  const department = parsed.data.departmentId
    ? (await db.select({ id: customerBusinessDepartmentsTable.id, name: customerBusinessDepartmentsTable.departmentName })
        .from(customerBusinessDepartmentsTable)
        .where(and(
          eq(customerBusinessDepartmentsTable.id, parsed.data.departmentId),
          eq(customerBusinessDepartmentsTable.businessId, params.data.businessId),
          eq(customerBusinessDepartmentsTable.status, "active"),
        ))
        .limit(1))[0]
    : null;
  if (parsed.data.departmentId && !department) {
    res.status(400).json({ error: "Phòng ban không thuộc doanh nghiệp." });
    return;
  }
  const [existing] = await db.select().from(customerBusinessMembersTable)
    .where(and(
      eq(customerBusinessMembersTable.businessId, params.data.businessId),
      eq(customerBusinessMembersTable.customerId, memberCustomer.id),
      eq(customerBusinessMembersTable.status, "active"),
    ))
    .limit(1);
  if (existing) {
    res.status(409).json({ error: "Khách hàng này đã là thành viên doanh nghiệp." });
    return;
  }
  const member = await db.transaction(async (tx) => {
    const [created] = await tx.insert(customerBusinessMembersTable).values({
      businessId: params.data.businessId,
      customerId: memberCustomer.id,
      memberRole: parsed.data.role,
      departmentId: parsed.data.departmentId ?? null,
    }).returning();
    await audit(tx, actorFrom(res), "added", "customer_business_member", created.id, null, {
      businessId: params.data.businessId,
      customerId: memberCustomer.id,
      role: parsed.data.role,
      departmentId: parsed.data.departmentId ?? null,
    });
    return created;
  });
  res.status(201).json({
    businessId: member.businessId,
    customerId: memberCustomer.id,
    name: memberCustomer.name,
    phone: memberCustomer.phone,
    email: memberCustomer.email,
    memberRole: member.memberRole,
    departmentId: member.departmentId,
    departmentName: department?.name ?? null,
    status: member.status,
    joinedAt: member.effectiveFrom.toISOString(),
  });
});

router.patch("/customer-portal/businesses/:businessId/members/:customerId", async (req, res): Promise<void> => {
  const params = UpdateCustomerPortalBusinessMemberParams.safeParse(req.params);
  const parsed = UpdateCustomerPortalBusinessMemberBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  const membership = await requireBusinessAdmin(params.data.businessId, customer.id, res);
  if (!membership) return;
  const [member] = await db.select({
    link: customerBusinessMembersTable,
    person: usersTable,
  }).from(customerBusinessMembersTable)
    .innerJoin(usersTable, eq(customerBusinessMembersTable.customerId, usersTable.id))
    .where(and(
      eq(customerBusinessMembersTable.businessId, params.data.businessId),
      eq(customerBusinessMembersTable.customerId, params.data.customerId),
      eq(customerBusinessMembersTable.status, "active"),
    ))
    .limit(1);
  if (!member || member.link.memberRole === "owner") {
    res.status(404).json({ error: "Không thể thay đổi thành viên này." });
    return;
  }
  const department = parsed.data.departmentId
    ? (await db.select({ name: customerBusinessDepartmentsTable.departmentName })
        .from(customerBusinessDepartmentsTable)
        .where(and(
          eq(customerBusinessDepartmentsTable.id, parsed.data.departmentId),
          eq(customerBusinessDepartmentsTable.businessId, params.data.businessId),
          eq(customerBusinessDepartmentsTable.status, "active"),
        ))
        .limit(1))[0]
    : parsed.data.departmentId === null
      ? null
      : member.link.departmentId
        ? (await db.select({ name: customerBusinessDepartmentsTable.departmentName })
            .from(customerBusinessDepartmentsTable)
            .where(eq(customerBusinessDepartmentsTable.id, member.link.departmentId))
            .limit(1))[0]
        : null;
  if (parsed.data.departmentId && !department) {
    res.status(400).json({ error: "Phòng ban không thuộc doanh nghiệp." });
    return;
  }
  await db.transaction(async (tx) => {
    await tx.update(customerBusinessMembersTable).set({
      ...(parsed.data.role ? { memberRole: parsed.data.role } : {}),
      ...(parsed.data.departmentId !== undefined ? { departmentId: parsed.data.departmentId } : {}),
      ...(parsed.data.status ? {
        status: parsed.data.status,
        effectiveTo: parsed.data.status === "inactive" ? new Date() : null,
      } : {}),
    }).where(eq(customerBusinessMembersTable.id, member.link.id));
    await audit(tx, actorFrom(res), "updated", "customer_business_member", member.link.id, {
      role: member.link.memberRole,
      status: member.link.status,
    }, parsed.data);
  });
  res.json({
    businessId: member.link.businessId,
    customerId: member.person.id,
    name: member.person.name,
    phone: member.person.phone,
    email: member.person.email,
    memberRole: parsed.data.role ?? member.link.memberRole,
    departmentId: parsed.data.departmentId !== undefined
      ? parsed.data.departmentId
      : member.link.departmentId,
    departmentName: department?.name ?? null,
    status: parsed.data.status ?? member.link.status,
    joinedAt: member.link.effectiveFrom.toISOString(),
  });
});

router.post("/customer-portal/businesses/:businessId/locations", async (req, res): Promise<void> => {
  const params = GetCustomerPortalBusinessParams.safeParse(req.params);
  const parsed = AddCustomerPortalBusinessLocationBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  if (!await requireBusinessAdmin(params.data.businessId, customer.id, res)) return;
  if (parsed.data.linkedBranchId) {
    const [branch] = await db.select({ id: branchesTable.id }).from(branchesTable)
      .where(eq(branchesTable.id, parsed.data.linkedBranchId)).limit(1);
    if (!branch) {
      res.status(404).json({ error: "Điểm rửa xe không tồn tại." });
      return;
    }
  }
  const location = await db.transaction(async (tx) => {
    const [created] = await tx.insert(customerBusinessLocationsTable).values({
      businessId: params.data.businessId,
      locationName: parsed.data.locationName.trim(),
      address: parsed.data.address.trim(),
      contactName: parsed.data.contactName?.trim() ?? "",
      contactPhone: parsed.data.contactPhone?.trim() ?? "",
      linkedBranchId: parsed.data.linkedBranchId ?? null,
    }).returning();
    await audit(tx, actorFrom(res), "created", "customer_business_location", created.id, null, {
      businessId: created.businessId,
      locationName: created.locationName,
    });
    return created;
  });
  res.status(201).json({ ...location, createdAt: location.createdAt.toISOString() });
});

router.post("/customer-portal/businesses/:businessId/vehicles", async (req, res): Promise<void> => {
  const params = GetCustomerPortalBusinessParams.safeParse(req.params);
  const parsed = AddCustomerPortalBusinessVehicleBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  if (!await requireBusinessAdmin(params.data.businessId, customer.id, res)) return;
  const members = await db.select({
    customerId: customerBusinessMembersTable.customerId,
    memberRole: customerBusinessMembersTable.memberRole,
  }).from(customerBusinessMembersTable)
    .where(and(
      eq(customerBusinessMembersTable.businessId, params.data.businessId),
      eq(customerBusinessMembersTable.status, "active"),
    ));
  const owner = members.find((item) => item.memberRole === "owner");
  if (!owner) {
    res.status(409).json({ error: "Doanh nghiệp chưa có chủ sở hữu hợp lệ." });
    return;
  }
  if (parsed.data.assignedCustomerId && !members.some(({ customerId }) => customerId === parsed.data.assignedCustomerId)) {
    res.status(400).json({ error: "Người được phân công chưa là thành viên đang hoạt động." });
    return;
  }
  if (parsed.data.locationId) {
    const [location] = await db.select({ id: customerBusinessLocationsTable.id })
      .from(customerBusinessLocationsTable)
      .where(and(
        eq(customerBusinessLocationsTable.id, parsed.data.locationId),
        eq(customerBusinessLocationsTable.businessId, params.data.businessId),
        eq(customerBusinessLocationsTable.status, "active"),
      ))
      .limit(1);
    if (!location) {
      res.status(400).json({ error: "Vui lòng chọn địa điểm thuộc doanh nghiệp." });
      return;
    }
  }
  const plateNumber = normalizePlate(parsed.data.plateNumber);
  try {
    const vehicleId = await db.transaction(async (tx) => {
      const [vehicle] = await tx.insert(vehiclesTable).values({
        customerId: owner.customerId,
        plateNumber,
        vehicleType: parsed.data.vehicleType,
        brand: parsed.data.brand ?? null,
        model: parsed.data.model ?? null,
        color: parsed.data.color ?? null,
      }).returning();
      await tx.insert(vehiclePlateHistoryTable).values({
        vehicleId: vehicle.id,
        plateNumber,
        normalizedPlate: plateKey(plateNumber),
        source: "business_portal",
      });
      await addVehicleRelationship(tx, vehicle.id, owner.customerId, "owner");
      if (parsed.data.assignedCustomerId) {
        await addVehicleRelationship(tx, vehicle.id, parsed.data.assignedCustomerId, "driver");
      }
      const [assignment] = await tx.insert(customerBusinessVehiclesTable).values({
        businessId: params.data.businessId,
        vehicleId: vehicle.id,
        assignedCustomerId: parsed.data.assignedCustomerId ?? null,
        locationId: parsed.data.locationId ?? null,
        createdBy: actorFrom(res).id,
      }).returning();
      await audit(tx, actorFrom(res), "created", "customer_business_vehicle", assignment.id, null, {
        businessId: params.data.businessId,
        vehicleId: vehicle.id,
        plateNumber,
      });
      return vehicle.id;
    });
    const detail = await businessDetail(params.data.businessId, customer.id);
    const view = detail?.vehicles.find((item) => item.vehicleId === vehicleId);
    res.status(201).json(view);
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: "Biển số xe đã được đăng ký hoặc xe đã thuộc một đội xe khác." });
      return;
    }
    throw error;
  }
});

router.patch("/customer-portal/businesses/:businessId/vehicles/:vehicleId", async (req, res): Promise<void> => {
  const params = UpdateCustomerPortalBusinessVehicleParams.safeParse(req.params);
  const parsed = UpdateCustomerPortalBusinessVehicleBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  if (!await requireBusinessAdmin(params.data.businessId, customer.id, res)) return;
  const [assignment] = await db.select().from(customerBusinessVehiclesTable)
    .where(and(
      eq(customerBusinessVehiclesTable.businessId, params.data.businessId),
      eq(customerBusinessVehiclesTable.vehicleId, params.data.vehicleId),
      eq(customerBusinessVehiclesTable.status, "active"),
    ))
    .limit(1);
  if (!assignment) {
    res.status(404).json({ error: "Không tìm thấy xe đang hoạt động trong đội xe." });
    return;
  }
  if (parsed.data.assignedCustomerId) {
    const [member] = await db.select({ id: customerBusinessMembersTable.customerId })
      .from(customerBusinessMembersTable)
      .where(and(
        eq(customerBusinessMembersTable.businessId, params.data.businessId),
        eq(customerBusinessMembersTable.customerId, parsed.data.assignedCustomerId),
        eq(customerBusinessMembersTable.status, "active"),
      ))
      .limit(1);
    if (!member) {
      res.status(400).json({ error: "Người được phân công chưa là thành viên đang hoạt động." });
      return;
    }
  }
  if (parsed.data.locationId) {
    const [location] = await db.select({ id: customerBusinessLocationsTable.id })
      .from(customerBusinessLocationsTable)
      .where(and(
        eq(customerBusinessLocationsTable.id, parsed.data.locationId),
        eq(customerBusinessLocationsTable.businessId, params.data.businessId),
        eq(customerBusinessLocationsTable.status, "active"),
      ))
      .limit(1);
    if (!location) {
      res.status(400).json({ error: "Vui lòng chọn địa điểm thuộc doanh nghiệp." });
      return;
    }
  }
  await db.transaction(async (tx) => {
    if (parsed.data.assignedCustomerId !== undefined &&
      parsed.data.assignedCustomerId !== assignment.assignedCustomerId) {
      if (assignment.assignedCustomerId) {
        await tx.update(vehicleCustomerLinksTable).set({
          status: "inactive",
          effectiveTo: new Date(),
        }).where(and(
          eq(vehicleCustomerLinksTable.vehicleId, assignment.vehicleId),
          eq(vehicleCustomerLinksTable.customerId, assignment.assignedCustomerId),
          eq(vehicleCustomerLinksTable.relationshipType, "driver"),
          eq(vehicleCustomerLinksTable.status, "active"),
        ));
      }
      if (parsed.data.assignedCustomerId) {
        await addVehicleRelationship(tx, assignment.vehicleId, parsed.data.assignedCustomerId, "driver");
      }
    }
    await tx.update(customerBusinessVehiclesTable).set({
      ...(parsed.data.assignedCustomerId !== undefined ? { assignedCustomerId: parsed.data.assignedCustomerId } : {}),
      ...(parsed.data.locationId !== undefined ? { locationId: parsed.data.locationId } : {}),
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      updatedAt: new Date(),
    }).where(eq(customerBusinessVehiclesTable.id, assignment.id));
    await audit(tx, actorFrom(res), "updated", "customer_business_vehicle", assignment.id, {
      assignedCustomerId: assignment.assignedCustomerId,
      locationId: assignment.locationId,
      status: assignment.status,
    }, parsed.data);
  });
  const detail = await businessDetail(params.data.businessId, customer.id);
  res.json(detail?.vehicles.find((item) => item.vehicleId === params.data.vehicleId) ?? null);
});

router.post("/customer-portal/businesses/:businessId/benefits", async (req, res): Promise<void> => {
  const params = GetCustomerPortalBusinessParams.safeParse(req.params);
  const parsed = AllocateCustomerPortalBusinessBenefitBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: requestValidationMessage(params, parsed) });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  if (!await requireBusinessAdmin(params.data.businessId, customer.id, res)) return;
  const [member] = await db.select({ id: customerBusinessMembersTable.customerId })
    .from(customerBusinessMembersTable)
    .where(and(
      eq(customerBusinessMembersTable.businessId, params.data.businessId),
      eq(customerBusinessMembersTable.customerId, parsed.data.customerId),
      eq(customerBusinessMembersTable.status, "active"),
    ))
    .limit(1);
  if (!member) {
    res.status(400).json({ error: "Quyền lợi chỉ được cấp cho thành viên đang hoạt động." });
    return;
  }
  if (parsed.data.businessLocationId) {
    const [location] = await db.select({ id: customerBusinessLocationsTable.id })
      .from(customerBusinessLocationsTable)
      .where(and(
        eq(customerBusinessLocationsTable.id, parsed.data.businessLocationId),
        eq(customerBusinessLocationsTable.businessId, params.data.businessId),
        eq(customerBusinessLocationsTable.status, "active"),
      ))
      .limit(1);
    if (!location) {
      res.status(400).json({ error: "Địa điểm không thuộc doanh nghiệp." });
      return;
    }
  }
  if (parsed.data.vehicleId) {
    const [fleetVehicle] = await db.select({
      id: customerBusinessVehiclesTable.id,
      assignedCustomerId: customerBusinessVehiclesTable.assignedCustomerId,
    })
      .from(customerBusinessVehiclesTable)
      .where(and(
        eq(customerBusinessVehiclesTable.businessId, params.data.businessId),
        eq(customerBusinessVehiclesTable.vehicleId, parsed.data.vehicleId),
        eq(customerBusinessVehiclesTable.status, "active"),
      ))
      .limit(1);
    if (!fleetVehicle) {
      res.status(400).json({ error: "Xe không thuộc đội xe đang hoạt động của doanh nghiệp." });
      return;
    }
    if (fleetVehicle.assignedCustomerId && fleetVehicle.assignedCustomerId !== parsed.data.customerId) {
      res.status(400).json({ error: "Quyền lợi phải được cấp cho nhân viên đang được phân công chiếc xe." });
      return;
    }
  }
  const expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null;
  if (expiresAt && expiresAt <= new Date()) {
    res.status(400).json({ error: "Ngày hết hạn phải nằm trong tương lai." });
    return;
  }
  const idempotencyKey = `business:${params.data.businessId}:${parsed.data.idempotencyKey}`;
  const result = await db.transaction(async (tx) => {
    const issued = await issueCustomerPackage(tx, {
      customerId: parsed.data.customerId,
      packageId: parsed.data.packageId,
      businessId: params.data.businessId,
      vehicleId: parsed.data.vehicleId ?? null,
      businessLocationId: parsed.data.businessLocationId ?? null,
      branchIds: parsed.data.branchIds,
      expiresAt,
      idempotencyKey,
      actorId: actorFrom(res).id,
      reason: parsed.data.reason?.trim() || `Business ${params.data.businessId} benefit`,
    });
    if (!("error" in issued)) {
      await audit(tx, actorFrom(res), "allocated", "customer_package_entitlement", issued.entitlementId, null, {
        businessId: params.data.businessId,
        customerId: parsed.data.customerId,
        vehicleId: parsed.data.vehicleId ?? null,
      });
    }
    return issued;
  });
  if ("error" in result) {
    const message = result.error === "customer"
      ? "Không tìm thấy thành viên."
      : result.error === "branches"
        ? "Gói này không áp dụng tại một trong các điểm đã chọn."
        : "Gói không hoạt động, chương trình chưa có hiệu lực hoặc khóa yêu cầu đã được dùng.";
    res.status(result.error === "customer" ? 404 : 409).json({ error: message });
    return;
  }
  const [entitlement] = await db.select({
    entitlement: customerPackageEntitlementsTable,
    servicePackage: servicePackagesTable,
  }).from(customerPackageEntitlementsTable)
    .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
    .where(eq(customerPackageEntitlementsTable.id, result.entitlementId))
    .limit(1);
  if (!entitlement) {
    res.status(500).json({ error: "Không thể tải lại quyền lợi vừa cấp." });
    return;
  }
  res.status(201).json({
    id: entitlement.entitlement.id,
    customerId: entitlement.entitlement.customerId,
    businessId: entitlement.entitlement.businessId,
    vehicleId: entitlement.entitlement.vehicleId,
    businessLocationId: entitlement.entitlement.businessLocationId,
    packageId: entitlement.entitlement.packageId,
    packageCode: entitlement.servicePackage.packageCode,
    packageName: entitlement.servicePackage.packageName,
    status: getEntitlementStatus(entitlement.entitlement),
    totalUses: entitlement.entitlement.totalUses,
    remainingUses: entitlement.entitlement.remainingUses,
    reservedUses: entitlement.entitlement.reservedUses,
    issuedAt: entitlement.entitlement.issuedAt.toISOString(),
    validFrom: entitlement.entitlement.validFrom.toISOString(),
    expiresAt: entitlement.entitlement.expiresAt?.toISOString() ?? null,
    branchIds: entitlement.entitlement.branchIds,
    coveredVehicleTypes: entitlement.entitlement.coveredVehicleTypes,
    coveredModes: entitlement.entitlement.coveredModes,
    voucherCode: entitlement.entitlement.voucherCode,
  });
});

router.get("/customer-portal/business-usage", async (req, res): Promise<void> => {
  const parsed = GetCustomerPortalBusinessUsageQueryParams.safeParse({
    ...req.query,
    from: typeof req.query.from === "string" ? new Date(req.query.from) : req.query.from,
    to: typeof req.query.to === "string" ? new Date(req.query.to) : req.query.to,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const customer = await requireCustomer(req, res);
  if (!customer) return;
  const businessId = parsed.data.businessId;
  if (!Number.isSafeInteger(businessId) || businessId < 1) {
    res.status(400).json({ error: "Mã doanh nghiệp không hợp lệ." });
    return;
  }
  const membership = await getBusinessMembership(businessId, customer.id);
  if (!membership || membership.businessStatus !== "active") {
    res.status(404).json({ error: "Không tìm thấy doanh nghiệp hoặc bạn không có quyền truy cập." });
    return;
  }
  const from = new Date(`${parsed.data.from.toISOString().slice(0, 10)}T00:00:00.000Z`);
  const toInclusive = new Date(`${parsed.data.to.toISOString().slice(0, 10)}T23:59:59.999Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(toInclusive.getTime()) || from > toInclusive) {
    res.status(400).json({ error: "Khoảng thời gian không hợp lệ." });
    return;
  }
  const fleet = await db.select({ vehicleId: customerBusinessVehiclesTable.vehicleId })
    .from(customerBusinessVehiclesTable)
    .where(and(
      eq(customerBusinessVehiclesTable.businessId, businessId),
      membership.role === "driver"
        ? eq(customerBusinessVehiclesTable.assignedCustomerId, customer.id)
        : undefined,
    ));
  if (!fleet.length) {
    res.json({
      from: parsed.data.from.toISOString().slice(0, 10),
      to: parsed.data.to.toISOString().slice(0, 10),
      totalVisits: 0,
      totalAmount: 0,
      rows: [],
    });
    return;
  }
  const rows = await db.select({
    visitId: washVisitsTable.id,
    branchName: branchesTable.name,
    plateNumber: washVisitsTable.plateNumber,
    vehicleType: washVisitsTable.vehicleType,
    status: washVisitsTable.status,
    totalAmount: sql<number>`coalesce(${washOrdersTable.totalAmount}, 0)::float`,
    arrivedAt: washVisitsTable.arrivedAt,
    customerName: washVisitsTable.customerName,
  }).from(washVisitsTable)
    .innerJoin(branchesTable, eq(washVisitsTable.branchId, branchesTable.id))
    .leftJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
    .where(and(
      inArray(washVisitsTable.vehicleId, fleet.map(({ vehicleId }) => vehicleId)),
      gte(washVisitsTable.arrivedAt, from),
      lt(washVisitsTable.arrivedAt, new Date(toInclusive.getTime() + 1)),
    ))
    .orderBy(desc(washVisitsTable.arrivedAt))
    .limit(2000);
  const totalAmount = rows.reduce((sum, row) => sum + row.totalAmount, 0);
  res.json({
    from: parsed.data.from.toISOString().slice(0, 10),
    to: parsed.data.to.toISOString().slice(0, 10),
    totalVisits: rows.length,
    totalAmount,
    rows: rows.map((row) => ({
      ...row,
      arrivedAt: row.arrivedAt.toISOString(),
    })),
  });
});

export default router;
