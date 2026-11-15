import { Router, type IRouter } from "express";
import { db, membershipsTable, usersTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { ListMembershipsResponse } from "@workspace/api-zod";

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

router.get("/membership", async (req, res): Promise<void> => {
  const auth = req.headers.authorization;
  if (!auth) {
    res.json({ userId: 0, tier: "bronze", points: 0, totalWashes: 0, nextTierPoints: 1000, benefits: TIER_BENEFITS.bronze, expiryDate: null });
    return;
  }
  try {
    const token = auth.replace("Bearer ", "");
    const { userId } = JSON.parse(Buffer.from(token, "base64").toString());
    let [membership] = await db.select().from(membershipsTable).where(eq(membershipsTable.userId, userId));
    if (!membership) {
      const [inserted] = await db.insert(membershipsTable).values({ userId, tier: "bronze", points: 0, totalWashes: 0 }).returning();
      membership = inserted;
    }
    res.json({
      userId: membership.userId,
      tier: membership.tier,
      points: membership.points,
      totalWashes: membership.totalWashes,
      nextTierPoints: TIER_NEXT_POINTS[membership.tier] ?? 0,
      benefits: TIER_BENEFITS[membership.tier] ?? [],
      expiryDate: membership.expiryDate?.toISOString() ?? null,
    });
  } catch {
    res.status(401).json({ error: "Unauthorized" });
  }
});

router.get("/memberships", async (_req, res): Promise<void> => {
  const memberships = await db
    .select({
      id: membershipsTable.id,
      userId: membershipsTable.userId,
      customerName: usersTable.name,
      phone: usersTable.phone,
      tier: membershipsTable.tier,
      points: membershipsTable.points,
      totalWashes: membershipsTable.totalWashes,
      expiryDate: membershipsTable.expiryDate,
      createdAt: membershipsTable.createdAt,
    })
    .from(membershipsTable)
    .innerJoin(usersTable, eq(membershipsTable.userId, usersTable.id))
    .where(eq(usersTable.role, "customer"))
    .orderBy(desc(membershipsTable.createdAt));

  const now = new Date();
  const result = memberships.map((membership) => ({
    ...membership,
    expiryDate: membership.expiryDate?.toISOString() ?? null,
    status: membership.expiryDate && membership.expiryDate < now ? "expired" as const : "active" as const,
    createdAt: membership.createdAt.toISOString(),
  }));

  res.json(ListMembershipsResponse.parse(result));
});

export default router;
