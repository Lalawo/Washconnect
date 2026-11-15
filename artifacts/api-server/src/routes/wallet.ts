import { Router, type IRouter } from "express";
import { db, usersTable, transactionsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";

const router: IRouter = Router();

function getUserIdFromAuth(authHeader: string | undefined): number | null {
  if (!authHeader) return null;
  try {
    const token = authHeader.replace("Bearer ", "");
    const { userId } = JSON.parse(Buffer.from(token, "base64").toString());
    return userId;
  } catch {
    return null;
  }
}

router.get("/wallet", async (req, res): Promise<void> => {
  const userId = getUserIdFromAuth(req.headers.authorization);
  if (!userId) {
    res.json({ userId: 0, balance: 150000, currency: "VND" });
    return;
  }
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  res.json({ userId: user?.id ?? 0, balance: parseFloat(user?.walletBalance ?? "0"), currency: "VND" });
});

router.post("/wallet/topup", async (req, res): Promise<void> => {
  const bodySchema = z.object({ amount: z.number(), method: z.string() });
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const userId = getUserIdFromAuth(req.headers.authorization);
  if (!userId) {
    res.json({ userId: 0, balance: parsed.data.amount, currency: "VND" });
    return;
  }
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  const newBalance = parseFloat(user.walletBalance) + parsed.data.amount;
  await db.update(usersTable).set({ walletBalance: newBalance.toString() }).where(eq(usersTable.id, userId));
  await db.insert(transactionsTable).values({
    userId,
    type: "topup",
    amount: parsed.data.amount.toString(),
    description: `Nạp tiền qua ${parsed.data.method}`,
  });
  res.json({ userId, balance: newBalance, currency: "VND" });
});

router.get("/wallet/transactions", async (req, res): Promise<void> => {
  const userId = getUserIdFromAuth(req.headers.authorization);
  if (!userId) {
    res.json([]);
    return;
  }
  const txns = await db.select().from(transactionsTable)
    .where(eq(transactionsTable.userId, userId))
    .orderBy(desc(transactionsTable.createdAt))
    .limit(50);
  res.json(txns.map(t => ({
    ...t,
    amount: parseFloat(t.amount),
    createdAt: t.createdAt.toISOString(),
  })));
});

export default router;
