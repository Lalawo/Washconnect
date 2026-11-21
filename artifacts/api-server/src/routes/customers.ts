import { Router, type IRouter } from "express";
import { randomBytes } from "node:crypto";
import {
  customerBusinessesTable,
  customerBusinessMembersTable,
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
import { eq, ilike, or, desc, and, count, inArray } from "drizzle-orm";
import {
  CreateCustomerBody,
  GetBranchCustomerDetailQueryParams,
  GetBranchCustomerDetailResponse,
  GetCustomerResponse,
  ListBranchCustomersQueryParams,
  ListBranchCustomersResponse,
  ListCustomersResponse,
  UpdateCustomerBody,
  UpdateCustomerParams,
} from "@workspace/api-zod";
import { requirePermission } from "../lib/access-control";
import {
  getBranchCustomer,
  listBranchCustomers,
} from "../lib/branch-customers";

const router: IRouter = Router();
type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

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

router.get("/customers", async (req, res): Promise<void> => {
  const q = typeof req.query.q === "string" ? req.query.q : undefined;
  const tier = typeof req.query.tier === "string" ? req.query.tier : undefined;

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
        q ? or(ilike(usersTable.name, `%${q}%`), ilike(usersTable.phone, `%${q}%`)) : undefined,
        tier ? eq(usersTable.membershipTier, tier) : undefined,
      ),
    )
    .orderBy(desc(usersTable.createdAt));

  const sessionCounts = await db
    .select({ userId: washSessionsTable.userId, cnt: count() })
    .from(washSessionsTable)
    .where(eq(washSessionsTable.status, "completed"))
    .groupBy(washSessionsTable.userId);
  const visitCounts = await db
    .select({ customerId: washVisitsTable.customerId, cnt: count() })
    .from(washVisitsTable)
    .where(and(eq(washVisitsTable.status, "exited"), inArray(washVisitsTable.customerId, customers.map(({ id }) => id))))
    .groupBy(washVisitsTable.customerId);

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
    .from(vehiclesTable);
  for (const vehicle of vehicleIdRows) (vcMap[vehicle.customerId] ??= new Set()).add(vehicle.vehicleId);
  for (const link of vehicleLinks) (vcMap[link.customerId] ??= new Set()).add(link.vehicleId);
  const scMap: Record<number, number> = Object.fromEntries(
    sessionCounts.filter((s) => s.userId != null).map((s) => [s.userId!, s.cnt]),
  );
  const visitMap: Record<number, number> = Object.fromEntries(
    visitCounts.filter((visit) => visit.customerId !== null).map((visit) => [visit.customerId!, visit.cnt]),
  );
  const namesByCustomer = new Map<number, string[]>();
  for (const business of businesses) {
    const names = namesByCustomer.get(business.customerId) ?? [];
    names.push(business.legalName);
    namesByCustomer.set(business.customerId, names);
  }

  const response = customers.map((c) => ({
      ...c,
      walletBalance: parseFloat(c.walletBalance),
      vehicleCount: vcMap[c.id]?.size ?? 0,
      totalVisits: (scMap[c.id] ?? 0) + (visitMap[c.id] ?? 0),
      createdAt: c.createdAt.toISOString(),
      businessNames: namesByCustomer.get(c.id) ?? [],
    }));
  res.json(ListCustomersResponse.parse(response));
});

router.post(
  "/customers",
  requirePermission("customers.write", { platformOnly: true }),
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

router.get("/customers/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Mã khách hàng không hợp lệ." });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.id, id), eq(usersTable.role, "customer")));
  if (!user) {
    res.status(404).json({ error: "Customer not found" });
    return;
  }

  const links = await db.select({ vehicleId: vehicleCustomerLinksTable.vehicleId })
    .from(vehicleCustomerLinksTable)
    .where(and(eq(vehicleCustomerLinksTable.customerId, id), eq(vehicleCustomerLinksTable.status, "active")));
  const linkedVehicleIds = [...new Set([
    ...links.map(({ vehicleId }) => vehicleId),
    ...(await db.select({ id: vehiclesTable.id }).from(vehiclesTable).where(eq(vehiclesTable.customerId, id))).map(({ id }) => id),
  ])];
  const vehicles = linkedVehicleIds.length
    ? await db.select({
        vehicle: vehiclesTable,
        ownerName: usersTable.name,
        ownerPhone: usersTable.phone,
      }).from(vehiclesTable)
        .innerJoin(usersTable, eq(vehiclesTable.customerId, usersTable.id))
        .where(inArray(vehiclesTable.id, linkedVehicleIds))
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
  const sessions = await db
    .select()
    .from(washSessionsTable)
    .where(eq(washSessionsTable.userId, id))
    .orderBy(desc(washSessionsTable.startTime))
    .limit(20);
  const [membership] = await db.select().from(membershipsTable).where(eq(membershipsTable.userId, id));
  const [businessLinks, packageRows, walletRows, visits] = await Promise.all([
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
    db.select({ visit: washVisitsTable, order: washOrdersTable, branchName: branchesTable.name })
      .from(washVisitsTable)
      .innerJoin(branchesTable, eq(washVisitsTable.branchId, branchesTable.id))
      .leftJoin(washOrdersTable, eq(washOrdersTable.visitId, washVisitsTable.id))
      .where(eq(washVisitsTable.customerId, id))
      .orderBy(desc(washVisitsTable.arrivedAt))
      .limit(20),
  ]);
  const benefits = membership
    ? await db.select({ benefitName: membershipBenefitsTable.benefitName, description: membershipBenefitsTable.description })
        .from(membershipBenefitsTable)
        .where(and(
          eq(membershipBenefitsTable.tier, membership.tier),
          eq(membershipBenefitsTable.status, "active"),
        ))
    : [];

  const totalSpend = sessions
    .filter((s) => s.status === "completed")
    .reduce((sum, s) => sum + parseFloat(s.totalAmount), 0)
    + visits.filter(({ visit }) => visit.status === "exited")
      .reduce((sum, { order }) => sum + (order ? Number(order.totalAmount) : 0), 0);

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
      totalVisits: 0,
      lastWash: null,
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
    recentVisits: visits.map(({ visit, order, branchName }) => ({
      id: visit.id,
      publicId: visit.publicId,
      branchName,
      plateNumber: visit.plateNumber,
      vehicleType: visit.vehicleType,
      washMode: visit.washMode,
      status: visit.status,
      totalAmount: order ? Number(order.totalAmount) : 0,
      arrivedAt: visit.arrivedAt,
      exitedAt: visit.exitedAt,
    })),
  };
  res.json(GetCustomerResponse.parse(response));
});

router.patch(
  "/customers/:id",
  requirePermission("customers.write", { platformOnly: true }),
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
          .where(and(eq(usersTable.id, params.data.id), eq(usersTable.role, "customer")))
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

async function loadCustomerListItem(id: number) {
  const [customer] = await db.select().from(usersTable)
    .where(and(eq(usersTable.id, id), eq(usersTable.role, "customer"))).limit(1);
  if (!customer) return null;
  const [owned, links, sessions, visits, businesses] = await Promise.all([
    db.select({ id: vehiclesTable.id }).from(vehiclesTable).where(eq(vehiclesTable.customerId, id)),
    db.select({ vehicleId: vehicleCustomerLinksTable.vehicleId }).from(vehicleCustomerLinksTable)
      .where(and(eq(vehicleCustomerLinksTable.customerId, id), eq(vehicleCustomerLinksTable.status, "active"))),
    db.select({ count: count() }).from(washSessionsTable)
      .where(and(eq(washSessionsTable.userId, id), eq(washSessionsTable.status, "completed"))),
    db.select({ count: count() }).from(washVisitsTable)
      .where(and(eq(washVisitsTable.customerId, id), eq(washVisitsTable.status, "exited"))),
    db.select({ legalName: customerBusinessesTable.legalName })
      .from(customerBusinessMembersTable)
      .innerJoin(customerBusinessesTable, eq(customerBusinessMembersTable.businessId, customerBusinessesTable.id))
      .where(and(eq(customerBusinessMembersTable.customerId, id), eq(customerBusinessMembersTable.status, "active"))),
  ]);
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
    totalVisits: Number(sessions[0]?.count ?? 0) + Number(visits[0]?.count ?? 0),
    createdAt: customer.createdAt.toISOString(),
    businessNames: businesses.map(({ legalName }) => legalName),
  };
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
