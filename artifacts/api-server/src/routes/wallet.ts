import { Router, type IRouter } from "express";
import { db, usersTable, transactionsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { z } from "zod";
import {
  AdjustCustomerWalletBody,
  AdjustCustomerWalletParams,
  AdjustCustomerWalletResponse,
} from "@workspace/api-zod";
import { requirePermission } from "../lib/access-control";
import { lockIdempotencyKey } from "../lib/customer-packages";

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

router.post(
  "/customers/:id/wallet",
  requirePermission("customers.write", { platformOnly: true }),
  async (req, res): Promise<void> => {
    const params = AdjustCustomerWalletParams.safeParse(req.params);
    const parsed = AdjustCustomerWalletBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res.status(400).json({ error: params.success ? "Dữ liệu điều chỉnh ví không hợp lệ." : params.error.message });
      return;
    }
    if (!Number.isSafeInteger(parsed.data.amount) || parsed.data.amount === 0) {
      res.status(400).json({ error: "Số tiền phải là số nguyên VND khác 0." });
      return;
    }
    const actor = res.locals.appUser as { id?: string } | undefined;
    const result = await db.transaction(async (tx) => {
      await lockIdempotencyKey(tx, `wallet-adjustment:${parsed.data.idempotencyKey}`);
      const [prior] = await tx.select().from(transactionsTable)
        .where(eq(transactionsTable.idempotencyKey, parsed.data.idempotencyKey))
        .limit(1);
      if (prior) {
        if (
          prior.userId !== params.data.id ||
          prior.type !== "adjustment" ||
          Number(prior.amount) !== parsed.data.amount
        ) return { error: "key_conflict" as const };
        return { balance: Number(prior.balanceAfter ?? 0) };
      }
      const [user] = await tx.select().from(usersTable)
        .where(eq(usersTable.id, params.data.id))
        .for("update")
        .limit(1);
      if (!user || user.role !== "customer") return { error: "not_found" as const };
      const balance = Number(user.walletBalance);
      const nextBalance = balance + parsed.data.amount;
      if (!Number.isSafeInteger(nextBalance) || nextBalance < 0) return { error: "low_balance" as const };
      await tx.update(usersTable).set({ walletBalance: nextBalance.toFixed(2), updatedAt: new Date() })
        .where(eq(usersTable.id, user.id));
      await tx.insert(transactionsTable).values({
        userId: user.id,
        type: "adjustment",
        amount: parsed.data.amount.toFixed(2),
        description: parsed.data.reason,
        actorId: actor?.id ?? null,
        balanceAfter: nextBalance.toFixed(2),
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return { balance: nextBalance };
    });
    if ("error" in result) {
      res.status(result.error === "not_found" ? 404 : 409).json({
        error: result.error === "not_found"
          ? "Không tìm thấy khách hàng."
          : result.error === "low_balance"
            ? "Số dư ví không đủ để trừ khoản điều chỉnh."
            : "Khóa yêu cầu đã được dùng cho một giao dịch khác.",
      });
      return;
    }
    res.json(AdjustCustomerWalletResponse.parse({
      userId: params.data.id,
      balance: result.balance,
      currency: "VND",
    }));
  },
);

export default router;
