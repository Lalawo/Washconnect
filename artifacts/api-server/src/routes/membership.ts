import { Router, type IRouter } from "express";
import { db, membershipsTable, usersTable } from "@workspace/db";
import { and, desc, eq } from "drizzle-orm";
import {
  GetMembershipResponse,
  IssueMembershipCardBody,
  ListMembershipsResponse,
  UpdateMembershipCardBody,
  UpdateMembershipCardParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

const TIER_BENEFITS: Record<string, string[]> = {
  bronze: ["Tích điểm cơ bản", "Ưu đãi sinh nhật 10%"],
  silver: ["Tích điểm x1.5", "Giảm 5% mỗi lần rửa", "Ưu đãi sinh nhật 15%"],
  gold: ["Tích điểm x2", "Giảm 10% mỗi lần rửa", "Ưu đãi sinh nhật 20%", "Ưu tiên đặt chỗ"],
  platinum: ["Tích điểm x3", "Giảm 15% mỗi lần rửa", "Ưu đãi sinh nhật 30%", "Ưu tiên tuyệt đối", "Dịch vụ detailing miễn phí 2 lần/năm"],
};

const TIER_NEXT_POINTS: Record<string, number> = {
  bronze: 1000,
  silver: 5000,
  gold: 15000,
  platinum: 0,
};

function membershipStatus(status: string, expiryDate: Date | null): "active" | "suspended" | "expired" {
  if (status === "suspended") return "suspended";
  return expiryDate && expiryDate < new Date() ? "expired" : "active";
}

async function getMembershipCard(id: number) {
  const [row] = await db
    .select({
      id: membershipsTable.id,
      userId: membershipsTable.userId,
      cardNumber: membershipsTable.cardNumber,
      customerName: usersTable.name,
      phone: usersTable.phone,
      tier: membershipsTable.tier,
      points: membershipsTable.points,
      totalWashes: membershipsTable.totalWashes,
      coveredVehicleTypes: membershipsTable.coveredVehicleTypes,
      coveredModes: membershipsTable.coveredModes,
      expiryDate: membershipsTable.expiryDate,
      status: membershipsTable.status,
      createdAt: membershipsTable.createdAt,
    })
    .from(membershipsTable)
    .innerJoin(usersTable, eq(membershipsTable.userId, usersTable.id))
    .where(and(eq(membershipsTable.id, id), eq(usersTable.role, "customer")));
  if (!row) return null;
  return {
    ...row,
    expiryDate: row.expiryDate?.toISOString() ?? null,
    status: membershipStatus(row.status, row.expiryDate),
    createdAt: row.createdAt.toISOString(),
  };
}

router.get("/membership", async (req, res): Promise<void> => {
  const auth = req.headers.authorization;
  if (!auth) {
    res.json({
      userId: 0,
      tier: "bronze",
      points: 0,
      totalWashes: 0,
      nextTierPoints: 1000,
      benefits: TIER_BENEFITS.bronze,
      expiryDate: null,
    });
    return;
  }
  try {
    const token = auth.replace("Bearer ", "");
    const { userId } = JSON.parse(Buffer.from(token, "base64").toString());
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    let [membership] = await db.select().from(membershipsTable).where(eq(membershipsTable.userId, userId));
    if (!membership) {
      [membership] = await db.insert(membershipsTable).values({
        userId,
        tier: "bronze",
        points: 0,
        totalWashes: 0,
      }).returning();
    }
    res.json(GetMembershipResponse.parse({
      userId: membership.userId,
      tier: membership.tier,
      points: membership.points,
      totalWashes: membership.totalWashes,
      nextTierPoints: TIER_NEXT_POINTS[membership.tier] ?? 0,
      benefits: TIER_BENEFITS[membership.tier] ?? [],
      expiryDate: membership.expiryDate?.toISOString() ?? null,
    }));
  } catch {
    res.status(401).json({ error: "Unauthorized" });
  }
});

router.get("/memberships", async (_req, res): Promise<void> => {
  const rows = await db
    .select({ id: membershipsTable.id })
    .from(membershipsTable)
    .innerJoin(usersTable, eq(membershipsTable.userId, usersTable.id))
    .where(eq(usersTable.role, "customer"))
    .orderBy(desc(membershipsTable.createdAt));
  const cards = await Promise.all(rows.map((row) => getMembershipCard(row.id)));
  res.json(ListMembershipsResponse.parse(cards.filter(Boolean)));
});

router.post("/memberships", async (req, res): Promise<void> => {
  const parsed = IssueMembershipCardBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [customer] = await db
    .select({ id: usersTable.id, role: usersTable.role, points: usersTable.points })
    .from(usersTable)
    .where(eq(usersTable.id, parsed.data.userId));
  if (!customer || customer.role !== "customer") {
    res.status(404).json({ error: "Customer not found" });
    return;
  }

  try {
    const issuedId = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(membershipsTable)
        .where(eq(membershipsTable.userId, customer.id));
      if (existing?.cardNumber) return null;

      let membershipId: number;
      if (existing) {
        membershipId = existing.id;
        await tx.update(membershipsTable).set({
          cardNumber: `WC-${String(existing.id).padStart(8, "0")}`,
          tier: parsed.data.tier,
          expiryDate: parsed.data.expiryDate ?? existing.expiryDate,
          status: "active",
        }).where(eq(membershipsTable.id, existing.id));
      } else {
        const [created] = await tx.insert(membershipsTable).values({
          userId: customer.id,
          cardNumber: null,
          tier: parsed.data.tier,
          points: customer.points,
          totalWashes: 0,
          expiryDate: parsed.data.expiryDate ?? null,
          status: "active",
        }).returning({ id: membershipsTable.id });
        membershipId = created.id;
        await tx.update(membershipsTable).set({
          cardNumber: `WC-${String(created.id).padStart(8, "0")}`,
        }).where(eq(membershipsTable.id, created.id));
      }
      await tx.update(usersTable).set({ membershipTier: parsed.data.tier }).where(eq(usersTable.id, customer.id));
      return membershipId;
    });

    if (issuedId === null) {
      res.status(409).json({ error: "Customer already has a membership card" });
      return;
    }
    const card = await getMembershipCard(issuedId);
    if (!card) {
      res.status(500).json({ error: "Issued membership could not be loaded" });
      return;
    }
    res.status(201).json(ListMembershipsResponse.element.parse(card));
  } catch (error) {
    const pgError = error as { code?: string };
    if (pgError.code === "23505") {
      res.status(409).json({ error: "Membership card already exists" });
      return;
    }
    throw error;
  }
});

router.patch("/memberships/:id", async (req, res): Promise<void> => {
  const params = UpdateMembershipCardParams.safeParse(req.params);
  const parsed = UpdateMembershipCardBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (
    (parsed.data.coveredVehicleTypes &&
      new Set(parsed.data.coveredVehicleTypes).size !== parsed.data.coveredVehicleTypes.length) ||
    (parsed.data.coveredModes &&
      new Set(parsed.data.coveredModes).size !== parsed.data.coveredModes.length)
  ) {
    res.status(400).json({ error: "Không thể chọn trùng loại xe hoặc hình thức rửa." });
    return;
  }
  const current = await getMembershipCard(params.data.id);
  if (!current) {
    res.status(404).json({ error: "Membership not found" });
    return;
  }
  const update: Partial<typeof membershipsTable.$inferInsert> = {};
  if (parsed.data.tier !== undefined) update.tier = parsed.data.tier;
  if (parsed.data.expiryDate !== undefined) update.expiryDate = parsed.data.expiryDate;
  if (parsed.data.status !== undefined) update.status = parsed.data.status;
  if (parsed.data.coveredVehicleTypes !== undefined) update.coveredVehicleTypes = parsed.data.coveredVehicleTypes;
  if (parsed.data.coveredModes !== undefined) update.coveredModes = parsed.data.coveredModes;
  if (!Object.keys(update).length) {
    res.status(400).json({ error: "Provide at least one field to update" });
    return;
  }
  await db.update(membershipsTable).set(update).where(eq(membershipsTable.id, params.data.id));
  if (parsed.data.tier !== undefined) {
    await db.update(usersTable).set({ membershipTier: parsed.data.tier }).where(eq(usersTable.id, current.userId));
  }
  const card = await getMembershipCard(params.data.id);
  if (!card) {
    res.status(404).json({ error: "Membership not found" });
    return;
  }
  res.json(ListMembershipsResponse.element.parse(card));
});

export default router;
