import { Router, type IRouter } from "express";
import { db, usersTable, transactionsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";
import type { AuthenticatedUser } from "../lib/auth-session";

const router: IRouter = Router();

router.get("/wallet", async (req, res): Promise<void> => {
  const userId = (res.locals.authUser as AuthenticatedUser).id;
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
  const userId = (res.locals.authUser as AuthenticatedUser).id;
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
  const userId = (res.locals.authUser as AuthenticatedUser).id;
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
