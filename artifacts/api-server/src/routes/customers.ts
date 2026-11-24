import { Router, type IRouter } from "express";
import { randomBytes } from "node:crypto";
import {
  customerAddressesTable,
  customerBusinessesTable,
  customerBusinessMembersTable,
  customerConsentsTable,
  customerPackageEntitlementsTable,
  db,
  membershipBenefitsTable,
  membershipsTable,
  servicePackagesTable,
  transactionsTable,
  usersTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
  washOrdersTable,
  washSessionsTable,
  washVisitsTable,
  branchesTable,
} from "@workspace/db";
import { eq, ilike, or, desc, and, count, inArray, asc, sum, max, isNull } from "drizzle-orm";
import {
  CreateCustomerAddressBody,
  CreateCustomerAddressParams,
  CreateCustomerBody,
  ExportCustomersQueryParams,
  DeleteCustomerAddressParams,
  ExportCustomersResponse,
  GetBranchCustomerDetailQueryParams,
  GetBranchCustomerDetailResponse,
  GetCustomerResponse,
  ListBranchCustomersQueryParams,
  ListBranchCustomersResponse,
  ListCustomerAddressesParams,
  ListCustomerAddressesResponse,
  ListCustomerConsentsParams,
  ListCustomerConsentsResponse,
  ListCustomersQueryParams,
  ListCustomersResponse,
  RecordCustomerConsentBody,
  RecordCustomerConsentParams,
  UpdateCustomerAddressBody,
  UpdateCustomerAddressParams,
  UpdateCustomerAddressResponse,
  UpdateCustomerBody,
  UpdateCustomerParams,
  WithdrawCustomerConsentBody,
  WithdrawCustomerConsentParams,
} from "@workspace/api-zod";
import { requirePermission } from "../lib/access-control";
import {
  getBranchCustomer,
  listBranchCustomers,
} from "../lib/branch-customers";
import {
  listMasterWashVisits,
  summarizeFavoriteSites,
  summarizeMasterWashOrder,
  summarizeMasterWashVisit,
} from "../lib/master-data-history";

const router: IRouter = Router();
type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const readCustomerData = requirePermission("customers.read", { platformOnly: true });
const writeCustomerData = requirePermission("customers.write", { platformOnly: true });
const exportCustomerData = requirePermission("customers.export", { platformOnly: true });

async function upsertCustomerBusinessLink(
  tx: DbTransaction,
  input: {
    customerId: number;
    legalName: string;
    taxCode?: string | null;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
    role: "owner" | "administrator" | "driver";
  },
) {
  const legalName = input.legalName.trim();
  const taxCode = input.taxCode?.trim() || null;
  const values = {
    legalName,
    taxCode,
    contactName: input.contactName,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
  };
  const [business] = taxCode
    ? await tx.insert(customerBusinessesTable).values(values).onConflictDoUpdate({
        target: customerBusinessesTable.taxCode,
        set: { legalName, updatedAt: new Date() },
      }).returning({ id: customerBusinessesTable.id })
    : await tx.insert(customerBusinessesTable).values(values).returning({ id: customerBusinessesTable.id });

  const [existingLink] = await tx.select().from(customerBusinessMembersTable)
    .where(and(
      eq(customerBusinessMembersTable.businessId, business!.id),
      eq(customerBusinessMembersTable.customerId, input.customerId),
      eq(customerBusinessMembersTable.status, "active"),
    )).limit(1);
  if (existingLink?.memberRole === input.role) return;
  if (existingLink) {
    await tx.update(customerBusinessMembersTable).set({
      status: "inactive",
      effectiveTo: new Date(),
    }).where(eq(customerBusinessMembersTable.id, existingLink.id));
  }
  await tx.insert(customerBusinessMembersTable).values({
    businessId: business!.id,
    customerId: input.customerId,
    memberRole: input.role,
  });
}

router.get(
  "/branch-customers",
  requirePermission("customers.read", { branchDomain: "operations", requireBranch: true }),
  async (req, res): Promise<void> => {
    const parsed = ListBranchCustomersQueryParams.safeParse({
      branchId: req.query.branchId,
      q: typeof req.query.q === "string" ? req.query.q.trim() : undefined,
    });
    if (!parsed.success) {
      res.status(400).json({ error: "Nhập ít nhất 2 ký tự để tra cứu." });
      return;
    }

    const customers = await listBranchCustomers(parsed.data.branchId, parsed.data.q);
    res.json(ListBranchCustomersResponse.parse(customers));
  },
);

router.get(
  "/branch-customers/detail",
  requirePermission("customers.read", { branchDomain: "operations", requireBranch: true }),
  async (req, res): Promise<void> => {
    const parsed = GetBranchCustomerDetailQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: "Tham số tra cứu khách hàng không hợp lệ." });
      return;
    }

    const customer = await getBranchCustomer(parsed.data.branchId, parsed.data.customerId);
    if (!customer) {
      res.status(404).json({ error: "Không tìm thấy hồ sơ tại chi nhánh này." });
      return;
    }

    res.json(GetBranchCustomerDetailResponse.parse(customer));
  },
);

router.get("/customers", readCustomerData, async (req, res): Promise<void> => {
  const parsed = ListCustomersQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Tham số lọc khách hàng không hợp lệ." });
    return;
  }
  const { q, tier, customerType, partnerId, provinceId, locationId } = parsed.data;

  const customers = await db
    .select({
      id: usersTable.id,
      customerType: usersTable.customerType,
      name: usersTable.name,
      phone: usersTable.phone,
      email: usersTable.email,
      membershipTier: usersTable.membershipTier,
      walletBalance: usersTable.walletBalance,
      points: usersTable.points,
      createdAt: usersTable.createdAt,
    })
    .from(usersTable)
    .where(
      and(
        eq(usersTable.role, "customer"),
        isNull(usersTable.mergedIntoCustomerId),
        q ? or(ilike(usersTable.name, `%${q}%`), ilike(usersTable.phone, `%${q}%`)) : undefined,
        tier ? eq(usersTable.membershipTier, tier) : undefined,
        customerType ? eq(usersTable.customerType, customerType) : undefined,
      ),
    )
    .orderBy(desc(usersTable.createdAt));

  const customerIds = customers.map(({ id }) => id);
  const [sessionRows, visitRows] = customerIds.length
    ? await Promise.all([
        db.select({
          userId: washSessionsTable.userId,
          totalAmount: washSessionsTable.totalAmount,
          startTime: washSessionsTable.startTime,
        }).from(washSessionsTable)
          .where(and(
            eq(washSessionsTable.status, "completed"),
            inArray(washSessionsTable.userId, customerIds),
          )),
        listMasterWashVisits({ customerIds }),
      ])
    : [[], []];

  const vehicleLinks = await db
    .select({ customerId: vehicleCustomerLinksTable.customerId, vehicleId: vehicleCustomerLinksTable.vehicleId })
    .from(vehicleCustomerLinksTable)
    .where(eq(vehicleCustomerLinksTable.status, "active"));
  const businesses = customers.length
    ? await db
        .select({
          customerId: customerBusinessMembersTable.customerId,
          legalName: customerBusinessesTable.legalName,
        })
        .from(customerBusinessMembersTable)
        .innerJoin(customerBusinessesTable, eq(customerBusinessMembersTable.businessId, customerBusinessesTable.id))
        .where(and(
          inArray(customerBusinessMembersTable.customerId, customers.map(({ id }) => id)),
          eq(customerBusinessMembersTable.status, "active"),
        ))
    : [];
  const vcMap: Record<number, Set<number>> = {};
  const vehicleIdRows = await db
    .select({ customerId: vehiclesTable.customerId, vehicleId: vehiclesTable.id })
    .from(vehiclesTable)
    .where(isNull(vehiclesTable.mergedIntoVehicleId));
  for (const vehicle of vehicleIdRows) (vcMap[vehicle.customerId] ??= new Set()).add(vehicle.vehicleId);
  for (const link of vehicleLinks) (vcMap[link.customerId] ??= new Set()).add(link.vehicleId);
  const selectedCustomers = customers.filter((customer) =>
    visitRows.some((row) =>
      row.visit.customerId === customer.id &&
      (!partnerId || row.partnerId === partnerId) &&
      (!provinceId || row.provinceId === provinceId) &&
      (!locationId || row.locationId === locationId),
    ) || (!partnerId && !provinceId && !locationId),
  );
  const namesByCustomer = new Map<number, string[]>();
  for (const business of businesses) {
    const names = namesByCustomer.get(business.customerId) ?? [];
    names.push(business.legalName);
    namesByCustomer.set(business.customerId, names);
  }

  const sessionsByCustomer = new Map<number, typeof sessionRows>();
  for (const session of sessionRows) {
    if (session.userId === null) continue;
    const rows = sessionsByCustomer.get(session.userId) ?? [];
    rows.push(session);
    sessionsByCustomer.set(session.userId, rows);
  }
  const visitsByCustomer = new Map<number, typeof visitRows>();
  for (const row of visitRows) {
    const rows = row.visit.customerId === null ? [] : visitsByCustomer.get(row.visit.customerId) ?? [];
    if (row.visit.customerId !== null) {
      rows.push(row);
      visitsByCustomer.set(row.visit.customerId, rows);
    }
  }
  const response = selectedCustomers.map((customer) => {
    const customerVisits = visitsByCustomer.get(customer.id) ?? [];
    const completedVisits = customerVisits.filter((row) => row.visit.status === "exited");
    const sessions = sessionsByCustomer.get(customer.id) ?? [];
    const favoriteSite = summarizeFavoriteSites(completedVisits)[0] ?? null;
    const lastVisit = [
      ...completedVisits.map((row) => row.visit.arrivedAt),
      ...sessions.map((session) => session.startTime),
    ].sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return {
      ...customer,
      walletBalance: Number(customer.walletBalance),
      vehicleCount: vcMap[customer.id]?.size ?? 0,
      totalVisits: completedVisits.length + sessions.length,
      totalSpend: completedVisits.reduce((sum, row) => sum + (row.order ? Number(row.order.totalAmount) : 0), 0)
        + sessions.reduce((sum, session) => sum + Number(session.totalAmount), 0),
      createdAt: customer.createdAt.toISOString(),
      lastVisit: lastVisit?.toISOString() ?? null,
      preferredSite: favoriteSite?.name ?? null,
      partnerName: favoriteSite?.partnerName ?? null,
      provinceName: favoriteSite?.provinceName ?? null,
      businessNames: namesByCustomer.get(customer.id) ?? [],
    };
  });
  res.json(ListCustomersResponse.parse(response));
});

router.post(
  "/customers",
  writeCustomerData,
  async (req, res): Promise<void> => {
    const parsed = CreateCustomerBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    if (parsed.data.customerType === "business" && !parsed.data.businessName?.trim()) {
      res.status(400).json({ error: "Khách hàng doanh nghiệp cần có tên pháp lý." });
      return;
    }
    try {
      const id = await db.transaction(async (tx) => {
        const [user] = await tx.insert(usersTable).values({
          name: parsed.data.name.trim(),
          phone: parsed.data.phone.trim(),
          email: parsed.data.email?.trim() ?? null,
          passwordHash: `disabled:${randomBytes(32).toString("hex")}`,
          role: "customer",
          customerType: parsed.data.customerType,
        }).returning({ id: usersTable.id });
        if (parsed.data.customerType === "business" && parsed.data.businessName) {
          await upsertCustomerBusinessLink(tx, {
            customerId: user!.id,
            legalName: parsed.data.businessName,
            taxCode: parsed.data.taxCode,
            contactName: parsed.data.name.trim(),
            contactEmail: parsed.data.email?.trim() ?? "",
            contactPhone: parsed.data.phone.trim(),
            role: parsed.data.businessRole ?? "owner",
          });
        }
        return user!.id;
      });
      const response = await loadCustomerListItem(id);
      res.status(201).json(ListCustomersResponse.element.parse(response));
    } catch (error) {
      if (isUniqueViolation(error)) {
        res.status(409).json({ error: "Số điện thoại hoặc mã số thuế đã được sử dụng." });
        return;
      }
      throw error;
    }
  },
);

router.get("/customers/export", exportCustomerData, async (req, res): Promise<void> => {
  const parsed = ExportCustomersQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Tham số xuất dữ liệu khách hàng không hợp lệ." });
    return;
  }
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
  }).from(usersTable).where(and(
    eq(usersTable.role, "customer"),
    isNull(usersTable.mergedIntoCustomerId),
    parsed.data.q ? or(ilike(usersTable.name, `%${parsed.data.q}%`), ilike(usersTable.phone, `%${parsed.data.q}%`)) : undefined,
    parsed.data.tier ? eq(usersTable.membershipTier, parsed.data.tier) : undefined,
    parsed.data.customerType ? eq(usersTable.customerType, parsed.data.customerType) : undefined,
  )).orderBy(desc(usersTable.createdAt));

  let exportCustomers = customers;
  const exportVisitRows = customers.length
    ? await listMasterWashVisits({ customerIds: customers.map((customer) => customer.id) })
    : [];
  if (parsed.data.partnerId || parsed.data.provinceId || parsed.data.locationId) {
    const matchingIds = new Set(exportVisitRows.filter((row) =>
      (!parsed.data.partnerId || row.partnerId === parsed.data.partnerId) &&
      (!parsed.data.provinceId || row.provinceId === parsed.data.provinceId) &&
      (!parsed.data.locationId || row.locationId === parsed.data.locationId),
    ).map((row) => row.visit.customerId).filter((id): id is number => id !== null));
    exportCustomers = customers.filter((customer) => matchingIds.has(customer.id));
  }

  const ids = exportCustomers.map(({ id }) => id);
  const [addresses, consentHistory, sessionStats, ownedVehicles, vehicleLinks] = ids.length
    ? await Promise.all([
        db.select().from(customerAddressesTable).where(inArray(customerAddressesTable.customerId, ids))
          .orderBy(asc(customerAddressesTable.customerId), asc(customerAddressesTable.addressType), desc(customerAddressesTable.isDefault)),
        db.select().from(customerConsentsTable).where(inArray(customerConsentsTable.customerId, ids))
          .orderBy(asc(customerConsentsTable.customerId), desc(customerConsentsTable.occurredAt), desc(customerConsentsTable.id)),
        db.select({
          customerId: washSessionsTable.userId,
          total: count(),
          totalSpend: sum(washSessionsTable.totalAmount),
          lastVisit: max(washSessionsTable.startTime),
        }).from(washSessionsTable)
          .where(and(eq(washSessionsTable.status, "completed"), inArray(washSessionsTable.userId, ids)))
          .groupBy(washSessionsTable.userId),
        db.select({ customerId: vehiclesTable.customerId, vehicleId: vehiclesTable.id }).from(vehiclesTable)
          .where(and(inArray(vehiclesTable.customerId, ids), isNull(vehiclesTable.mergedIntoVehicleId))),
        db.select({ customerId: vehicleCustomerLinksTable.customerId, vehicleId: vehicleCustomerLinksTable.vehicleId })
          .from(vehicleCustomerLinksTable).where(and(
            eq(vehicleCustomerLinksTable.status, "active"),
            inArray(vehicleCustomerLinksTable.customerId, ids),
          )),
      ])
      : [[], [], [], [], []];
  const addressesByCustomer = groupByCustomer(addresses);
  const consentsByCustomer = groupByCustomer(consentHistory);
  const sessionStatsByCustomer = new Map(sessionStats.filter((row) => row.customerId !== null).map((row) => [row.customerId!, row]));
  const vehicleIdsByCustomer = new Map<number, Set<number>>();
  for (const vehicle of [...ownedVehicles, ...vehicleLinks]) {
    const customerVehicles = vehicleIdsByCustomer.get(vehicle.customerId) ?? new Set<number>();
    customerVehicles.add(vehicle.vehicleId);
    vehicleIdsByCustomer.set(vehicle.customerId, customerVehicles);
  }
  res.json(ExportCustomersResponse.parse(exportCustomers.map((customer) => {
    const customerVisits = exportVisitRows.filter((row) => row.visit.customerId === customer.id && row.visit.status === "exited");
    const favoriteSite = summarizeFavoriteSites(customerVisits)[0] ?? null;
    const sessionStats = sessionStatsByCustomer.get(customer.id);
    const lastVisit = [
      ...(sessionStats?.lastVisit ? [sessionStats.lastVisit] : []),
      ...customerVisits.map((row) => row.visit.arrivedAt),
    ].sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return {
      ...customer,
      customerType: customer.customerType === "business" ? "business" : "individual",
      walletBalance: parseFloat(customer.walletBalance),
      vehicleCount: vehicleIdsByCustomer.get(customer.id)?.size ?? 0,
      totalVisits: Number(sessionStats?.total ?? 0) + customerVisits.length,
      totalSpend: Number(sessionStats?.totalSpend ?? 0)
        + customerVisits.reduce((total, row) => total + (row.order ? Number(row.order.totalAmount) : 0), 0),
      createdAt: customer.createdAt.toISOString(),
      lastVisit: lastVisit?.toISOString() ?? null,
      preferredSite: favoriteSite?.name ?? null,
      partnerName: favoriteSite?.partnerName ?? null,
      provinceName: favoriteSite?.provinceName ?? null,
      addresses: addressesByCustomer.get(customer.id) ?? [],
      consentHistory: consentsByCustomer.get(customer.id) ?? [],
    };
  })));
});

router.get("/customers/:id", readCustomerData, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Mã khách hàng không hợp lệ." });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.id, id), eq(usersTable.role, "customer"), isNull(usersTable.mergedIntoCustomerId)));
  if (!user) {
    res.status(404).json({ error: "Customer not found" });
    return;
  }

  const links = await db.select({ vehicleId: vehicleCustomerLinksTable.vehicleId })
    .from(vehicleCustomerLinksTable)
    .where(and(eq(vehicleCustomerLinksTable.customerId, id), eq(vehicleCustomerLinksTable.status, "active")));
  const linkedVehicleIds = [...new Set([
    ...links.map(({ vehicleId }) => vehicleId),
    ...(await db.select({ id: vehiclesTable.id }).from(vehiclesTable).where(and(
      eq(vehiclesTable.customerId, id),
      isNull(vehiclesTable.mergedIntoVehicleId),
    ))).map(({ id }) => id),
  ])];
  const vehicles = linkedVehicleIds.length
    ? await db.select({
        vehicle: vehiclesTable,
        ownerName: usersTable.name,
        ownerPhone: usersTable.phone,
      }).from(vehiclesTable)
        .innerJoin(usersTable, eq(vehiclesTable.customerId, usersTable.id))
        .where(and(inArray(vehiclesTable.id, linkedVehicleIds), isNull(vehiclesTable.mergedIntoVehicleId)))
    : [];
  const plateRows = linkedVehicleIds.length
    ? await db.select().from(vehiclePlateHistoryTable)
        .where(inArray(vehiclePlateHistoryTable.vehicleId, linkedVehicleIds))
        .orderBy(desc(vehiclePlateHistoryTable.effectiveFrom))
    : [];
  const platesByVehicle = new Map<number, typeof plateRows>();
  for (const plate of plateRows) {
    const records = platesByVehicle.get(plate.vehicleId) ?? [];
    records.push(plate);
    platesByVehicle.set(plate.vehicleId, records);
  }
  const vehicleServiceRows = linkedVehicleIds.length
    ? await listMasterWashVisits({ vehicleIds: linkedVehicleIds })
    : [];
  const sessions = await db
    .select()
    .from(washSessionsTable)
    .where(eq(washSessionsTable.userId, id))
    .orderBy(desc(washSessionsTable.startTime))
    .limit(20);
  const [sessionStats] = await db.select({
    totalSpend: sum(washSessionsTable.totalAmount),
    totalVisits: count(),
    lastVisit: max(washSessionsTable.startTime),
  }).from(washSessionsTable).where(and(
    eq(washSessionsTable.userId, id),
    eq(washSessionsTable.status, "completed"),
  ));
  const [membership] = await db.select().from(membershipsTable).where(eq(membershipsTable.userId, id));
  const [businessLinks, packageRows, walletRows, visits, addresses, consentHistory] = await Promise.all([
    db.select({
      businessId: customerBusinessesTable.id,
      legalName: customerBusinessesTable.legalName,
      taxCode: customerBusinessesTable.taxCode,
      role: customerBusinessMembersTable.memberRole,
      status: customerBusinessMembersTable.status,
    })
      .from(customerBusinessMembersTable)
      .innerJoin(customerBusinessesTable, eq(customerBusinessMembersTable.businessId, customerBusinessesTable.id))
      .where(and(eq(customerBusinessMembersTable.customerId, id), eq(customerBusinessMembersTable.status, "active"))),
    db.select({ entitlement: customerPackageEntitlementsTable, servicePackage: servicePackagesTable })
      .from(customerPackageEntitlementsTable)
      .innerJoin(servicePackagesTable, eq(customerPackageEntitlementsTable.packageId, servicePackagesTable.id))
      .where(eq(customerPackageEntitlementsTable.customerId, id))
      .orderBy(desc(customerPackageEntitlementsTable.issuedAt)),
    db.select().from(transactionsTable).where(eq(transactionsTable.userId, id))
      .orderBy(desc(transactionsTable.createdAt)).limit(20),
    listMasterWashVisits({ customerIds: [id] }),
    db.select().from(customerAddressesTable).where(eq(customerAddressesTable.customerId, id))
      .orderBy(asc(customerAddressesTable.addressType), desc(customerAddressesTable.isDefault), asc(customerAddressesTable.id)),
    db.select().from(customerConsentsTable).where(eq(customerConsentsTable.customerId, id))
      .orderBy(desc(customerConsentsTable.occurredAt), desc(customerConsentsTable.id)),
  ]);
  const benefits = membership
    ? await db.select({ benefitName: membershipBenefitsTable.benefitName, description: membershipBenefitsTable.description })
        .from(membershipBenefitsTable)
        .where(and(
          eq(membershipBenefitsTable.tier, membership.tier),
          eq(membershipBenefitsTable.status, "active"),
        ))
    : [];

  const totalSpend = Number(sessionStats?.totalSpend ?? 0)
    + visits.filter(({ visit }) => visit.status === "exited")
      .reduce((sum, { order }) => sum + (order ? Number(order.totalAmount) : 0), 0);
  const serviceRowsByVehicle = new Map<number, typeof vehicleServiceRows>();
  for (const vehicle of vehicles) {
    const knownPlates = new Set([
      vehicle.vehicle.plateNumber,
      ...(platesByVehicle.get(vehicle.vehicle.id) ?? []).map(({ plateNumber }) => plateNumber),
    ]);
    const matching = vehicleServiceRows.filter((row) =>
      row.visit.vehicleId === vehicle.vehicle.id || knownPlates.has(row.visit.plateNumber),
    );
    serviceRowsByVehicle.set(vehicle.vehicle.id, matching);
  }

  const response = {
    id: user.id,
    customerType: user.customerType === "business" ? "business" : "individual",
    name: user.name,
    phone: user.phone,
    email: user.email,
    membershipTier: user.membershipTier,
    walletBalance: parseFloat(user.walletBalance),
    points: user.points,
    createdAt: user.createdAt.toISOString(),
    totalSpend,
    membership: membership
      ? {
          tier: membership.tier,
          points: membership.points,
          totalWashes: membership.totalWashes,
          expiryDate: membership.expiryDate?.toISOString() ?? null,
          benefits: benefits.map(({ benefitName, description }) => description ? `${benefitName}: ${description}` : benefitName),
        }
      : null,
    vehicles: vehicles.map(({ vehicle: v, ownerName, ownerPhone }) => ({
      ...v,
      ownerName,
      ownerPhone,
      totalVisits: (serviceRowsByVehicle.get(v.id) ?? []).filter((row) => row.visit.status === "exited").length,
      totalSpend: (serviceRowsByVehicle.get(v.id) ?? []).filter((row) => row.visit.status === "exited").reduce((sum, row) => sum + (row.order ? Number(row.order.totalAmount) : 0), 0),
      lastWash: (serviceRowsByVehicle.get(v.id) ?? []).find((row) => row.visit.status === "exited")?.visit.arrivedAt.toISOString() ?? null,
      lastSite: (serviceRowsByVehicle.get(v.id) ?? []).find((row) => row.visit.status === "exited")?.locationName || (serviceRowsByVehicle.get(v.id) ?? []).find((row) => row.visit.status === "exited")?.branchName || null,
      partnerName: (serviceRowsByVehicle.get(v.id) ?? []).find((row) => row.visit.status === "exited")?.partnerName ?? null,
      provinceName: (serviceRowsByVehicle.get(v.id) ?? []).find((row) => row.visit.status === "exited")?.provinceName ?? null,
      createdAt: v.createdAt.toISOString(),
      plateHistory: (platesByVehicle.get(v.id) ?? []).map((plate) => ({
        plateNumber: plate.plateNumber,
        effectiveFrom: plate.effectiveFrom,
        effectiveTo: plate.effectiveTo,
        source: plate.source,
      })),
    })),
    recentSessions: sessions.map((s) => ({
      ...s,
      totalAmount: parseFloat(s.totalAmount),
      remainingBalance: parseFloat(s.remainingBalance),
      startTime: s.startTime.toISOString(),
      endTime: s.endTime?.toISOString() ?? null,
    })),
    businessLinks: businessLinks.map(({ taxCode, ...item }) => ({ ...item, taxCode })),
    packageBalances: packageRows.map(({ entitlement, servicePackage }) => ({
      id: entitlement.id,
      customerId: entitlement.customerId,
      packageId: entitlement.packageId,
      packageCode: servicePackage.packageCode,
      packageName: servicePackage.packageName,
      status: entitlementStatus(entitlement),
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
    recentVisits: visits.slice(0, 50).map(summarizeMasterWashVisit),
    favoriteSites: summarizeFavoriteSites(visits.filter(({ visit }) => visit.status === "exited")),
    washOrders: visits
      .map(summarizeMasterWashOrder)
      .filter((order): order is NonNullable<typeof order> => order !== null)
      .slice(0, 50),
    addresses,
    consentHistory,
  };
  res.json(GetCustomerResponse.parse(response));
});

router.patch(
  "/customers/:id",
  writeCustomerData,
  async (req, res): Promise<void> => {
    const params = UpdateCustomerParams.safeParse(req.params);
    const parsed = UpdateCustomerBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({ error: params.success ? "Thông tin cập nhật không hợp lệ." : params.error.message });
      return;
    }
    if (!Object.keys(parsed.data).length) {
      res.status(400).json({ error: "Cần có ít nhất một trường để cập nhật." });
      return;
    }
    if (parsed.data.customerType === "business" && parsed.data.businessName !== undefined && !parsed.data.businessName?.trim()) {
      res.status(400).json({ error: "Khách hàng doanh nghiệp cần có tên pháp lý." });
      return;
    }
    if (parsed.data.customerType === "business" && !parsed.data.businessName?.trim()) {
      const [existingBusiness] = await db.select({ id: customerBusinessMembersTable.id })
        .from(customerBusinessMembersTable)
        .where(and(
          eq(customerBusinessMembersTable.customerId, params.data.id),
          eq(customerBusinessMembersTable.status, "active"),
        ))
        .limit(1);
      if (!existingBusiness) {
        res.status(400).json({ error: "Cần liên kết khách hàng với một doanh nghiệp." });
        return;
      }
    }
    try {
      await db.transaction(async (tx) => {
        const [current] = await tx.select().from(usersTable)
          .where(and(eq(usersTable.id, params.data.id), eq(usersTable.role, "customer"), isNull(usersTable.mergedIntoCustomerId)))
          .for("update").limit(1);
        if (!current) return false;
        const update: Partial<typeof usersTable.$inferInsert> = {};
        if (parsed.data.name !== undefined) update.name = parsed.data.name.trim();
        if (parsed.data.phone !== undefined) update.phone = parsed.data.phone.trim();
        if (parsed.data.email !== undefined) update.email = parsed.data.email?.trim() ?? null;
        if (parsed.data.customerType !== undefined) update.customerType = parsed.data.customerType;
        if (Object.keys(update).length) {
          update.updatedAt = new Date();
          await tx.update(usersTable).set(update).where(eq(usersTable.id, current.id));
        }
        if (parsed.data.customerType === "individual") {
          await tx.update(customerBusinessMembersTable).set({
            status: "inactive",
            effectiveTo: new Date(),
          }).where(and(
            eq(customerBusinessMembersTable.customerId, current.id),
            eq(customerBusinessMembersTable.status, "active"),
          ));
        } else if (parsed.data.businessName) {
          await upsertCustomerBusinessLink(tx, {
            customerId: current.id,
            legalName: parsed.data.businessName,
            taxCode: parsed.data.taxCode,
            contactName: parsed.data.name?.trim() ?? current.name,
            contactEmail: parsed.data.email?.trim() ?? current.email ?? "",
            contactPhone: parsed.data.phone?.trim() ?? current.phone,
            role: parsed.data.businessRole ?? "owner",
          });
          await tx.update(usersTable).set({ customerType: "business" }).where(eq(usersTable.id, current.id));
        }
        return true;
      });
      const response = await loadCustomerListItem(params.data.id);
      if (!response) {
        res.status(404).json({ error: "Không tìm thấy khách hàng." });
        return;
      }
      res.json(ListCustomersResponse.element.parse(response));
    } catch (error) {
      if (isUniqueViolation(error)) {
        res.status(409).json({ error: "Số điện thoại hoặc mã số thuế đã được sử dụng." });
        return;
      }
      throw error;
    }
  },
);

router.get("/customers/:id/addresses", readCustomerData, async (req, res): Promise<void> => {
  const params = ListCustomerAddressesParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Mã khách hàng không hợp lệ." });
    return;
  }
  if (!(await customerExists(params.data.id))) {
    res.status(404).json({ error: "Không tìm thấy khách hàng." });
    return;
  }
  const addresses = await db.select().from(customerAddressesTable)
    .where(eq(customerAddressesTable.customerId, params.data.id))
    .orderBy(asc(customerAddressesTable.addressType), desc(customerAddressesTable.isDefault), asc(customerAddressesTable.id));
  res.json(ListCustomerAddressesResponse.parse(addresses));
});

router.post("/customers/:id/addresses", writeCustomerData, async (req, res): Promise<void> => {
  const params = CreateCustomerAddressParams.safeParse(req.params);
  const parsed = CreateCustomerAddressBody.safeParse(req.body);
  if (!params.success || !parsed.success || parsed.data.addressLine.trim().length < 3) {
    res.status(400).json({ error: "Thông tin địa chỉ không hợp lệ." });
    return;
  }
  const address = await db.transaction(async (tx) => {
    if (!(await lockCustomer(tx, params.data.id))) return null;
    const [existingDefault] = await tx.select({ id: customerAddressesTable.id })
      .from(customerAddressesTable).where(and(
        eq(customerAddressesTable.customerId, params.data.id),
        eq(customerAddressesTable.addressType, parsed.data.addressType),
        eq(customerAddressesTable.isDefault, true),
      )).limit(1);
    const isDefault = parsed.data.isDefault ?? !existingDefault;
    if (isDefault) {
      await tx.update(customerAddressesTable).set({ isDefault: false, updatedAt: new Date() })
        .where(and(
          eq(customerAddressesTable.customerId, params.data.id),
          eq(customerAddressesTable.addressType, parsed.data.addressType),
          eq(customerAddressesTable.isDefault, true),
        ));
    }
    const [created] = await tx.insert(customerAddressesTable).values({
      ...trimAddressStrings(parsed.data),
      customerId: params.data.id,
      isDefault,
    }).returning();
    return created ?? null;
  });
  if (!address) {
    res.status(404).json({ error: "Không tìm thấy khách hàng." });
    return;
  }
  res.status(201).json(ListCustomerAddressesResponse.element.parse(address));
});

router.patch("/customers/:id/addresses/:addressId", writeCustomerData, async (req, res): Promise<void> => {
  const params = UpdateCustomerAddressParams.safeParse(req.params);
  const parsed = UpdateCustomerAddressBody.safeParse(req.body);
  if (!params.success || !parsed.success || !Object.keys(parsed.data).length ||
      (parsed.data.addressLine !== undefined && parsed.data.addressLine.trim().length < 3)) {
    res.status(400).json({ error: "Thông tin cập nhật địa chỉ không hợp lệ." });
    return;
  }
  const address = await db.transaction(async (tx) => {
    if (!(await lockCustomer(tx, params.data.id))) return null;
    const [current] = await tx.select().from(customerAddressesTable).where(and(
      eq(customerAddressesTable.id, params.data.addressId),
      eq(customerAddressesTable.customerId, params.data.id),
    )).for("update").limit(1);
    if (!current) return null;
    const addressType = parsed.data.addressType ?? current.addressType;
    const [existingDefault] = await tx.select({ id: customerAddressesTable.id })
      .from(customerAddressesTable).where(and(
        eq(customerAddressesTable.customerId, params.data.id),
        eq(customerAddressesTable.addressType, addressType),
        eq(customerAddressesTable.isDefault, true),
      )).limit(1);
    const isDefault = parsed.data.isDefault ??
      (addressType === current.addressType ? current.isDefault : !existingDefault);
    if (isDefault) {
      await tx.update(customerAddressesTable).set({ isDefault: false, updatedAt: new Date() })
        .where(and(
          eq(customerAddressesTable.customerId, params.data.id),
          eq(customerAddressesTable.addressType, addressType),
          eq(customerAddressesTable.isDefault, true),
        ));
    }
    const [updated] = await tx.update(customerAddressesTable).set({
      ...trimAddressStrings(parsed.data),
      addressType,
      isDefault,
      updatedAt: new Date(),
    }).where(and(
      eq(customerAddressesTable.id, params.data.addressId),
      eq(customerAddressesTable.customerId, params.data.id),
    )).returning();
    return updated ?? null;
  });
  if (!address) {
    res.status(404).json({ error: "Không tìm thấy địa chỉ của khách hàng." });
    return;
  }
  res.json(UpdateCustomerAddressResponse.parse(address));
});

router.delete("/customers/:id/addresses/:addressId", writeCustomerData, async (req, res): Promise<void> => {
  const params = DeleteCustomerAddressParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Mã địa chỉ không hợp lệ." });
    return;
  }
  const [deleted] = await db.delete(customerAddressesTable).where(and(
    eq(customerAddressesTable.id, params.data.addressId),
    eq(customerAddressesTable.customerId, params.data.id),
  )).returning({ id: customerAddressesTable.id });
  if (!deleted) {
    res.status(404).json({ error: "Không tìm thấy địa chỉ của khách hàng." });
    return;
  }
  res.sendStatus(204);
});

router.get("/customers/:id/consents", readCustomerData, async (req, res): Promise<void> => {
  const params = ListCustomerConsentsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Mã khách hàng không hợp lệ." });
    return;
  }
  if (!(await customerExists(params.data.id))) {
    res.status(404).json({ error: "Không tìm thấy khách hàng." });
    return;
  }
  const history = await db.select().from(customerConsentsTable)
    .where(eq(customerConsentsTable.customerId, params.data.id))
    .orderBy(desc(customerConsentsTable.occurredAt), desc(customerConsentsTable.id));
  res.json(ListCustomerConsentsResponse.parse(history));
});

router.post("/customers/:id/consents", writeCustomerData, async (req, res): Promise<void> => {
  const params = RecordCustomerConsentParams.safeParse(req.params);
  const parsed = RecordCustomerConsentBody.safeParse(req.body);
  if (!params.success || !parsed.success || !parsed.data.purpose.trim() || !parsed.data.policyVersion.trim()) {
    res.status(400).json({ error: "Thông tin đồng ý không hợp lệ." });
    return;
  }
  const actorId = (res.locals.appUser as { id: string }).id;
  const consent = await db.transaction(async (tx) => {
    if (!(await lockCustomer(tx, params.data.id))) return null;
    const [created] = await tx.insert(customerConsentsTable).values({
      customerId: params.data.id,
      purpose: parsed.data.purpose.trim(),
      policyVersion: parsed.data.policyVersion.trim(),
      decision: parsed.data.decision,
      source: parsed.data.source,
      actorId,
    }).returning();
    return created ?? null;
  });
  if (!consent) {
    res.status(404).json({ error: "Không tìm thấy khách hàng." });
    return;
  }
  res.status(201).json(ListCustomerConsentsResponse.element.parse(consent));
});

router.post("/customers/:id/consents/:consentId/withdraw", writeCustomerData, async (req, res): Promise<void> => {
  const params = WithdrawCustomerConsentParams.safeParse(req.params);
  const parsed = WithdrawCustomerConsentBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "Thông tin rút lại đồng ý không hợp lệ." });
    return;
  }
  const actorId = (res.locals.appUser as { id: string }).id;
  const outcome = await db.transaction(async (tx) => {
    if (!(await lockCustomer(tx, params.data.id))) return { kind: "missing-customer" as const };
    const [target] = await tx.select().from(customerConsentsTable).where(and(
      eq(customerConsentsTable.id, params.data.consentId),
      eq(customerConsentsTable.customerId, params.data.id),
    )).limit(1);
    if (!target) return { kind: "missing-consent" as const };
    const [latest] = await tx.select().from(customerConsentsTable).where(and(
      eq(customerConsentsTable.customerId, params.data.id),
      eq(customerConsentsTable.purpose, target.purpose),
    )).orderBy(desc(customerConsentsTable.occurredAt), desc(customerConsentsTable.id)).limit(1);
    if (latest?.id !== target.id || target.decision !== "granted") {
      return { kind: "inactive" as const };
    }
    const [withdrawal] = await tx.insert(customerConsentsTable).values({
      customerId: params.data.id,
      purpose: target.purpose,
      policyVersion: target.policyVersion,
      decision: "withdrawn",
      source: parsed.data.source,
      actorId,
      previousConsentId: target.id,
    }).returning();
    return withdrawal ? { kind: "created" as const, consent: withdrawal } : { kind: "missing-consent" as const };
  });
  if (outcome.kind === "missing-customer" || outcome.kind === "missing-consent") {
    res.status(404).json({ error: "Không tìm thấy đồng ý còn hiệu lực." });
    return;
  }
  if (outcome.kind === "inactive") {
    res.status(409).json({ error: "Đồng ý này không còn hiệu lực để rút lại." });
    return;
  }
  res.status(201).json(ListCustomerConsentsResponse.element.parse(outcome.consent));
});

async function loadCustomerListItem(id: number) {
  const [customer] = await db.select().from(usersTable)
    .where(and(eq(usersTable.id, id), eq(usersTable.role, "customer"), isNull(usersTable.mergedIntoCustomerId))).limit(1);
  if (!customer) return null;
  const [owned, links, sessions, visits, businesses] = await Promise.all([
    db.select({ id: vehiclesTable.id }).from(vehiclesTable).where(and(
      eq(vehiclesTable.customerId, id),
      isNull(vehiclesTable.mergedIntoVehicleId),
    )),
    db.select({ vehicleId: vehicleCustomerLinksTable.vehicleId }).from(vehicleCustomerLinksTable)
      .where(and(eq(vehicleCustomerLinksTable.customerId, id), eq(vehicleCustomerLinksTable.status, "active"))),
    db.select({
      count: count(),
      totalSpend: sum(washSessionsTable.totalAmount),
      lastVisit: max(washSessionsTable.startTime),
    }).from(washSessionsTable)
      .where(and(eq(washSessionsTable.userId, id), eq(washSessionsTable.status, "completed"))),
    listMasterWashVisits({ customerIds: [id] }),
    db.select({ legalName: customerBusinessesTable.legalName })
      .from(customerBusinessMembersTable)
      .innerJoin(customerBusinessesTable, eq(customerBusinessMembersTable.businessId, customerBusinessesTable.id))
      .where(and(eq(customerBusinessMembersTable.customerId, id), eq(customerBusinessMembersTable.status, "active"))),
  ]);
  const completedVisits = visits.filter((row) => row.visit.status === "exited");
  const favoriteSite = summarizeFavoriteSites(completedVisits)[0] ?? null;
  const lastVisit = [
    ...(sessions[0]?.lastVisit ? [sessions[0].lastVisit] : []),
    ...completedVisits.map((row) => row.visit.arrivedAt),
  ].sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  return {
    id: customer.id,
    customerType: customer.customerType === "business" ? "business" : "individual",
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    membershipTier: customer.membershipTier,
    walletBalance: Number(customer.walletBalance),
    points: customer.points,
    vehicleCount: new Set([...owned.map(({ id: vehicleId }) => vehicleId), ...links.map(({ vehicleId }) => vehicleId)]).size,
    totalVisits: Number(sessions[0]?.count ?? 0) + completedVisits.length,
    totalSpend: Number(sessions[0]?.totalSpend ?? 0)
      + completedVisits.reduce((amount, row) => amount + (row.order ? Number(row.order.totalAmount) : 0), 0),
    createdAt: customer.createdAt.toISOString(),
    lastVisit: lastVisit?.toISOString() ?? null,
    preferredSite: favoriteSite?.name ?? null,
    partnerName: favoriteSite?.partnerName ?? null,
    provinceName: favoriteSite?.provinceName ?? null,
    businessNames: businesses.map(({ legalName }) => legalName),
  };
}

async function customerExists(id: number) {
  const [customer] = await db.select({ id: usersTable.id }).from(usersTable)
    .where(and(eq(usersTable.id, id), eq(usersTable.role, "customer"), isNull(usersTable.mergedIntoCustomerId))).limit(1);
  return Boolean(customer);
}

async function lockCustomer(tx: DbTransaction, id: number) {
  const [customer] = await tx.select({ id: usersTable.id }).from(usersTable)
    .where(and(eq(usersTable.id, id), eq(usersTable.role, "customer"), isNull(usersTable.mergedIntoCustomerId)))
    .for("update").limit(1);
  return customer ?? null;
}

function groupByCustomer<T extends { customerId: number }>(rows: readonly T[]) {
  const grouped = new Map<number, T[]>();
  for (const row of rows) {
    const customerRows = grouped.get(row.customerId) ?? [];
    customerRows.push(row);
    grouped.set(row.customerId, customerRows);
  }
  return grouped;
}

function trimAddressStrings<T extends object>(value: T): T {
  const trimmed = { ...value };
  for (const [key, item] of Object.entries(trimmed)) {
    if (typeof item === "string") (trimmed as Record<string, unknown>)[key] = item.trim();
  }
  return trimmed;
}

function entitlementStatus(entitlement: {
  status: string;
  remainingUses: number;
  reservedUses: number;
  expiresAt: Date | null;
}) {
  if (entitlement.status === "suspended") return "suspended";
  if (entitlement.expiresAt && entitlement.expiresAt <= new Date()) return "expired";
  if (entitlement.remainingUses === 0 && entitlement.reservedUses === 0) return "exhausted";
  return "active";
}

function isUniqueViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const value = error as { code?: unknown; cause?: unknown };
  return value.code === "23505" || isUniqueViolation(value.cause, depth + 1);
}

export default router;
