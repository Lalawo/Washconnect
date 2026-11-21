import { Router, type IRouter } from "express";
import { db, usersTable, membershipsTable, washSessionsTable, vehiclesTable } from "@workspace/db";
import { eq, ilike, or, desc, and, sql, count } from "drizzle-orm";
import {
  GetBranchCustomerDetailQueryParams,
  GetBranchCustomerDetailResponse,
  ListBranchCustomersQueryParams,
  ListBranchCustomersResponse,
} from "@workspace/api-zod";
import { requirePermission } from "../lib/access-control";
import {
  getBranchCustomer,
  listBranchCustomers,
} from "../lib/branch-customers";

const router: IRouter = Router();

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

  const vehicleCounts = await db
    .select({ customerId: vehiclesTable.customerId, cnt: count() })
    .from(vehiclesTable)
    .groupBy(vehiclesTable.customerId);

  const sessionCounts = await db
    .select({ userId: washSessionsTable.userId, cnt: count() })
    .from(washSessionsTable)
    .where(eq(washSessionsTable.status, "completed"))
    .groupBy(washSessionsTable.userId);

  const vcMap: Record<number, number> = Object.fromEntries(vehicleCounts.map((v) => [v.customerId, v.cnt]));
  const scMap: Record<number, number> = Object.fromEntries(
    sessionCounts.filter((s) => s.userId != null).map((s) => [s.userId!, s.cnt]),
  );

  res.json(
    customers.map((c) => ({
      ...c,
      walletBalance: parseFloat(c.walletBalance),
      vehicleCount: vcMap[c.id] ?? 0,
      totalVisits: scMap[c.id] ?? 0,
      createdAt: c.createdAt.toISOString(),
    })),
  );
});

router.get("/customers/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);

  const [user] = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.id, id), eq(usersTable.role, "customer")));
  if (!user) {
    res.status(404).json({ error: "Customer not found" });
    return;
  }

  const vehicles = await db.select().from(vehiclesTable).where(eq(vehiclesTable.customerId, id));
  const sessions = await db
    .select()
    .from(washSessionsTable)
    .where(eq(washSessionsTable.userId, id))
    .orderBy(desc(washSessionsTable.startTime))
    .limit(20);
  const [membership] = await db.select().from(membershipsTable).where(eq(membershipsTable.userId, id));

  const totalSpend = sessions
    .filter((s) => s.status === "completed")
    .reduce((sum, s) => sum + parseFloat(s.totalAmount), 0);

  res.json({
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    membershipTier: user.membershipTier,
    walletBalance: parseFloat(user.walletBalance),
    points: user.points,
    createdAt: user.createdAt.toISOString(),
    totalSpend,
    membership: membership
      ? { ...membership, expiryDate: membership.expiryDate?.toISOString() ?? null }
      : null,
    vehicles: vehicles.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() })),
    recentSessions: sessions.map((s) => ({
      ...s,
      totalAmount: parseFloat(s.totalAmount),
      remainingBalance: parseFloat(s.remainingBalance),
      startTime: s.startTime.toISOString(),
      endTime: s.endTime?.toISOString() ?? null,
    })),
  });
});

export default router;
