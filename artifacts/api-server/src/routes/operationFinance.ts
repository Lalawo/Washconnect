import { Router, type IRouter, type Response } from "express";
import {
  branchSettlementTermsTable,
  branchTransactionsTable,
  dailySettlementsTable,
  db,
  operationShiftsTable,
  transactionsTable,
  usersTable,
  washOrdersTable,
} from "@workspace/db";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { AccessContext } from "../lib/access-control";

const router: IRouter = Router();
const positiveAmount = z.number().finite().positive().max(1_000_000_000);
const nonNegativeAmount = z.number().finite().min(0).max(1_000_000_000);

function actorId(res: Response): string | null {
  const appUser = res.locals.appUser as { id?: string | number } | undefined;
  return appUser?.id === undefined || appUser.id === null ? null : String(appUser.id);
}

function isPlatformAdmin(res: Parameters<Parameters<typeof router.get>[1]>[1]): boolean {
  return (res.locals.accessContext as AccessContext | undefined)?.isPlatformAdmin === true;
}

function parseBranchId(value: unknown) {
  const parsed = z.coerce.number().int().positive().safeParse(value);
  return parsed.success ? parsed.data : null;
}

function parseBusinessDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const calendarDate = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== value) return null;
  const start = new Date(`${value}T00:00:00+07:00`);
  return { value, start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

function currentBusinessDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function money(value: string | number | null | undefined) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? Math.round((number + Number.EPSILON) * 100) / 100 : 0;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function withNumericValues<T extends Record<string, unknown>>(row: T) {
  const output = { ...row } as Record<string, unknown>;
  for (const key of [
    "openingCash", "expectedCash", "countedCash", "variance", "amount",
    "platformFeePercent", "partnerSharePercent", "grossCollected", "refunds",
    "adjustments", "receivables", "netCollected", "platformFee", "partnerShare", "payoutDue",
  ]) {
    if (key in output && output[key] !== null) output[key] = money(output[key] as string | number);
  }
  for (const key of ["openedAt", "closedAt", "createdAt", "updatedAt", "paidAt"]) {
    const value = output[key];
    if (value instanceof Date) output[key] = value.toISOString();
  }
  return output;
}

async function currentShift(branchId: number, staffUserId: string) {
  const [shift] = await db.select().from(operationShiftsTable).where(and(
    eq(operationShiftsTable.branchId, branchId),
    eq(operationShiftsTable.staffUserId, staffUserId),
    eq(operationShiftsTable.status, "open"),
  )).limit(1);
  return shift ?? null;
}

async function shiftTotals(shiftId: number, openingCash: string) {
  const rows = await db.select({
    transactionType: branchTransactionsTable.transactionType,
    paymentMethod: branchTransactionsTable.paymentMethod,
    amount: branchTransactionsTable.amount,
  }).from(branchTransactionsTable).where(eq(branchTransactionsTable.shiftId, shiftId));
  const totals = { cash: 0, qr: 0, wallet: 0, refunds: 0, adjustments: 0 };
  for (const row of rows) {
    const amount = money(row.amount);
    if (row.transactionType === "refund") totals.refunds += Math.abs(amount);
    if (row.transactionType === "adjustment") totals.adjustments += amount;
    if (row.paymentMethod === "cash") totals.cash += amount;
    if (row.paymentMethod === "qr") totals.qr += amount;
    if (row.paymentMethod === "wallet") totals.wallet += amount;
  }
  totals.cash = roundMoney(totals.cash);
  totals.qr = roundMoney(totals.qr);
  totals.wallet = roundMoney(totals.wallet);
  totals.refunds = roundMoney(totals.refunds);
  totals.adjustments = roundMoney(totals.adjustments);
  return {
    ...totals,
    expectedCash: roundMoney(money(openingCash) + totals.cash),
    transactionCount: rows.length,
  };
}

type SettlementAmounts = {
  grossCollected: number;
  refunds: number;
  adjustments: number;
  receivables: number;
  netCollected: number;
  platformFee: number | null;
  partnerShare: number | null;
  payoutDue: number | null;
};

function calculateSettlement(
  rows: Array<{ transactionType: string; paymentMethod: string; amount: string }>,
  platformFeePercent?: string,
  partnerSharePercent?: string,
): SettlementAmounts {
  let grossCollected = 0;
  let refunds = 0;
  let adjustments = 0;
  let receivables = 0;
  for (const row of rows) {
    const amount = money(row.amount);
    if (row.transactionType === "payment" && amount > 0) grossCollected += amount;
    if (row.transactionType === "refund") refunds += Math.abs(amount);
    if (row.transactionType === "adjustment") adjustments += amount;
    if (row.transactionType === "corporate_credit") receivables += Math.abs(amount);
  }
  grossCollected = roundMoney(grossCollected);
  refunds = roundMoney(refunds);
  adjustments = roundMoney(adjustments);
  receivables = roundMoney(receivables);
  const netCollected = roundMoney(grossCollected - refunds + adjustments);
  if (platformFeePercent === undefined || partnerSharePercent === undefined) {
    return { grossCollected, refunds, adjustments, receivables, netCollected, platformFee: null, partnerShare: null, payoutDue: null };
  }
  const platformFee = roundMoney(netCollected * money(platformFeePercent) / 100);
  const partnerShare = roundMoney(netCollected * money(partnerSharePercent) / 100);
  return { grossCollected, refunds, adjustments, receivables, netCollected, platformFee, partnerShare, payoutDue: partnerShare };
}

async function settlementSnapshot(branchId: number, date: { value: string; start: Date; end: Date }) {
  const [terms] = await db.select().from(branchSettlementTermsTable)
    .where(eq(branchSettlementTermsTable.branchId, branchId)).limit(1);
  const rows = await db.select({
    transactionType: branchTransactionsTable.transactionType,
    paymentMethod: branchTransactionsTable.paymentMethod,
    amount: branchTransactionsTable.amount,
  }).from(branchTransactionsTable).where(and(
    eq(branchTransactionsTable.branchId, branchId),
    gte(branchTransactionsTable.createdAt, date.start),
    lt(branchTransactionsTable.createdAt, date.end),
  ));
  const [stored] = await db.select().from(dailySettlementsTable).where(and(
    eq(dailySettlementsTable.branchId, branchId),
    eq(dailySettlementsTable.businessDate, date.value),
  )).limit(1);
  const appliedFeePercent = stored?.platformFeePercent ?? terms?.platformFeePercent;
  const appliedSharePercent = stored?.partnerSharePercent ?? terms?.partnerSharePercent;
  const liveAmounts = calculateSettlement(rows, appliedFeePercent, appliedSharePercent);
  const amounts = stored ? {
    grossCollected: money(stored.grossCollected),
    refunds: money(stored.refunds),
    adjustments: money(stored.adjustments),
    receivables: money(stored.receivables),
    netCollected: money(stored.netCollected),
    platformFee: money(stored.platformFee),
    partnerShare: money(stored.partnerShare),
    payoutDue: money(stored.payoutDue),
  } : liveAmounts;
  return {
    branchId,
    businessDate: date.value,
    terms: terms ? {
      branchId: terms.branchId,
      platformFeePercent: money(appliedFeePercent),
      partnerSharePercent: money(appliedSharePercent),
      updatedBy: terms.updatedBy,
      updatedAt: terms.updatedAt.toISOString(),
    } : null,
    ...amounts,
    status: stored?.status ?? (terms ? "open" : "terms_missing"),
    settlementId: stored?.id ?? null,
    closedAt: stored?.closedAt?.toISOString() ?? null,
    paidAt: stored?.paidAt?.toISOString() ?? null,
    payoutReference: stored?.payoutReference ?? null,
  };
}

router.get("/operations/shifts", async (req, res): Promise<void> => {
  const branchId = parseBranchId(req.query.branchId);
  const staffId = actorId(res);
  if (!branchId) {
    res.status(400).json({ error: "Chi nhánh không hợp lệ." });
    return;
  }
  if (!staffId) {
    res.status(401).json({ error: "Không xác định được nhân viên đang đăng nhập." });
    return;
  }
  const shift = await currentShift(branchId, staffId);
  res.json(shift ? {
    ...withNumericValues(shift),
    totals: await shiftTotals(shift.id, shift.openingCash),
  } : null);
});

router.post("/operations/shifts/open", async (req, res): Promise<void> => {
  const parsed = z.object({
    branchId: z.number().int().positive(),
    openingCash: nonNegativeAmount,
    openingNote: z.string().trim().max(300).optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const staffId = actorId(res);
  if (!staffId) {
    res.status(401).json({ error: "Không xác định được nhân viên đang đăng nhập." });
    return;
  }
  try {
    const opened = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${parsed.data.branchId}, 0)`);
      const today = parseBusinessDate(currentBusinessDate());
      if (today) {
        const [closedSettlement] = await tx.select({ id: dailySettlementsTable.id }).from(dailySettlementsTable).where(and(
          eq(dailySettlementsTable.branchId, parsed.data.branchId),
          eq(dailySettlementsTable.businessDate, today.value),
        )).limit(1);
        if (closedSettlement) return { error: "day_closed" as const };
      }
      const [existing] = await tx.select().from(operationShiftsTable).where(and(
        eq(operationShiftsTable.branchId, parsed.data.branchId),
        eq(operationShiftsTable.staffUserId, staffId),
        eq(operationShiftsTable.status, "open"),
      )).for("update").limit(1);
      if (existing) return { shift: existing, created: false };
      const [shift] = await tx.insert(operationShiftsTable).values({
        branchId: parsed.data.branchId,
        staffUserId: staffId,
        openingCash: String(parsed.data.openingCash),
        openingNote: parsed.data.openingNote || null,
      }).returning();
      return { shift: shift!, created: true };
    });
    if ("error" in opened) {
      res.status(409).json({ error: "Ngày kinh doanh đã chốt, không thể mở thêm ca." });
      return;
    }
    res.status(opened.created ? 201 : 200).json({
      ...withNumericValues(opened.shift),
      totals: await shiftTotals(opened.shift.id, opened.shift.openingCash),
    });
  } catch (error) {
    if ((error as { code?: string })?.code === "23505") {
      res.status(409).json({ error: "Nhân viên đã có ca đang mở tại chi nhánh này." });
      return;
    }
    throw error;
  }
});

router.post("/operations/shifts/:id/close", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const parsed = z.object({
    branchId: z.number().int().positive(),
    countedCash: nonNegativeAmount,
    closingNote: z.string().trim().max(300).optional(),
  }).safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    res.status(400).json({ error: parsed.success ? "Mã ca không hợp lệ." : parsed.error.message });
    return;
  }
  const staffId = actorId(res);
  if (!staffId) {
    res.status(401).json({ error: "Không xác định được nhân viên đang đăng nhập." });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [shift] = await tx.select().from(operationShiftsTable)
      .where(eq(operationShiftsTable.id, id)).for("update").limit(1);
    if (!shift || shift.branchId !== parsed.data.branchId || shift.staffUserId !== staffId) return { error: "not_found" as const };
    if (shift.status !== "open") return { shift };
    const [totals] = await tx.select({
      cash: sql<string>`coalesce(sum(case when ${branchTransactionsTable.paymentMethod} = 'cash' then ${branchTransactionsTable.amount} else 0 end), 0)`,
    }).from(branchTransactionsTable).where(eq(branchTransactionsTable.shiftId, shift.id));
    const expectedCash = roundMoney(money(shift.openingCash) + money(totals?.cash));
    const [closed] = await tx.update(operationShiftsTable).set({
      status: "closed",
      expectedCash: String(expectedCash),
      countedCash: String(parsed.data.countedCash),
      variance: String(roundMoney(parsed.data.countedCash - expectedCash)),
      closingNote: parsed.data.closingNote || null,
      closedAt: new Date(),
    }).where(eq(operationShiftsTable.id, shift.id)).returning();
    return { shift: closed! };
  });
  if ("error" in result) {
    res.status(404).json({ error: "Không tìm thấy ca của nhân viên tại chi nhánh này." });
    return;
  }
  res.json({ ...withNumericValues(result.shift), totals: await shiftTotals(result.shift.id, result.shift.openingCash) });
});

router.get("/operations/transactions", async (req, res): Promise<void> => {
  const branchId = parseBranchId(req.query.branchId);
  const dateValue = req.query.date === undefined ? null : parseBusinessDate(req.query.date);
  if (!branchId || (req.query.date !== undefined && !dateValue)) {
    res.status(400).json({ error: "Chi nhánh hoặc ngày giao dịch không hợp lệ." });
    return;
  }
  const where = dateValue
    ? and(eq(branchTransactionsTable.branchId, branchId), gte(branchTransactionsTable.createdAt, dateValue.start), lt(branchTransactionsTable.createdAt, dateValue.end))
    : eq(branchTransactionsTable.branchId, branchId);
  const rows = await db.select().from(branchTransactionsTable).where(where)
    .orderBy(desc(branchTransactionsTable.createdAt)).limit(200);
  res.json(rows.map((row) => withNumericValues(row)));
});

router.post("/operations/transactions/:id/refund", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const parsed = z.object({
    branchId: z.number().int().positive(),
    amount: positiveAmount,
    reason: z.string().trim().min(3).max(300),
    idempotencyKey: z.string().trim().min(8).max(100),
  }).safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    res.status(400).json({ error: parsed.success ? "Mã giao dịch không hợp lệ." : parsed.error.message });
    return;
  }
  const staffId = actorId(res);
  if (!staffId) {
    res.status(401).json({ error: "Không xác định được nhân viên đang đăng nhập." });
    return;
  }
  const refund = await db.transaction(async (tx) => {
    const key = `refund:${parsed.data.idempotencyKey}`;
    const [replayed] = await tx.select().from(branchTransactionsTable)
      .where(eq(branchTransactionsTable.idempotencyKey, key)).limit(1);
    if (replayed) {
      return replayed.branchId === parsed.data.branchId && replayed.originalTransactionId === id
        ? { transaction: replayed, replayed: true }
        : { error: "idempotency_conflict" as const };
    }
    await tx.execute(sql`select pg_advisory_xact_lock(${parsed.data.branchId}, 0)`);
    const today = parseBusinessDate(currentBusinessDate());
    if (today) {
      const [closedSettlement] = await tx.select({ id: dailySettlementsTable.id }).from(dailySettlementsTable).where(and(
        eq(dailySettlementsTable.branchId, parsed.data.branchId),
        eq(dailySettlementsTable.businessDate, today.value),
      )).limit(1);
      if (closedSettlement) return { error: "day_closed" as const };
    }
    const [original] = await tx.select().from(branchTransactionsTable)
      .where(eq(branchTransactionsTable.id, id)).for("update").limit(1);
    if (!original || original.branchId !== parsed.data.branchId) return { error: "not_found" as const };
    if (original.transactionType !== "payment" || !["cash", "qr", "wallet"].includes(original.paymentMethod)) {
      return { error: "not_refundable" as const };
    }
    const [existingRefunds] = await tx.select({
      total: sql<string>`coalesce(sum(abs(${branchTransactionsTable.amount})), 0)`,
    }).from(branchTransactionsTable).where(and(
      eq(branchTransactionsTable.originalTransactionId, original.id),
      eq(branchTransactionsTable.transactionType, "refund"),
    ));
    const remaining = roundMoney(money(original.amount) - money(existingRefunds?.total));
    if (parsed.data.amount > remaining || remaining <= 0) return { error: "amount_exceeded" as const };
    const [shift] = await tx.select().from(operationShiftsTable).where(and(
      eq(operationShiftsTable.branchId, original.branchId),
      eq(operationShiftsTable.staffUserId, staffId),
      eq(operationShiftsTable.status, "open"),
    )).for("update").limit(1);
    if (!shift) return { error: "shift_required" as const };

    let balanceAfter: string | null = null;
    if (original.paymentMethod === "wallet" && original.customerId) {
      const [customer] = await tx.select().from(usersTable).where(eq(usersTable.id, original.customerId)).for("update").limit(1);
      if (!customer) return { error: "customer_missing" as const };
      balanceAfter = String(roundMoney(money(customer.walletBalance) + parsed.data.amount));
      await tx.update(usersTable).set({ walletBalance: balanceAfter }).where(eq(usersTable.id, customer.id));
      await tx.insert(transactionsTable).values({
        userId: customer.id,
        type: "refund",
        amount: String(parsed.data.amount),
        description: parsed.data.reason,
        actorId: staffId,
        idempotencyKey: `branch-${parsed.data.idempotencyKey}`,
        balanceAfter,
      });
    }
    const [created] = await tx.insert(branchTransactionsTable).values({
      publicId: `BT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      branchId: original.branchId,
      shiftId: shift.id,
      visitId: original.visitId,
      orderId: original.orderId,
      customerId: original.customerId,
      originalTransactionId: original.id,
      transactionType: "refund",
      paymentMethod: original.paymentMethod,
      amount: String(-parsed.data.amount),
      status: "recorded",
      idempotencyKey: key,
      actorId: staffId,
      reason: parsed.data.reason,
    }).returning();
    const fullyRefunded = parsed.data.amount === remaining;
    await tx.update(branchTransactionsTable).set({ status: fullyRefunded ? "refunded" : "partially_refunded" })
      .where(eq(branchTransactionsTable.id, original.id));
    if (original.orderId) {
      await tx.update(washOrdersTable).set({ paymentStatus: fullyRefunded ? "refunded" : "partially_refunded" })
        .where(eq(washOrdersTable.id, original.orderId));
    }
    return { transaction: created!, replayed: false, balanceAfter };
  });
  if ("error" in refund && refund.error) {
    type RefundError = "idempotency_conflict" | "day_closed" | "not_found" | "not_refundable" | "amount_exceeded" | "shift_required" | "customer_missing";
    const error = refund.error as RefundError;
    const errors: Record<RefundError, { status: number; message: string }> = {
      idempotency_conflict: { status: 409, message: "Mã yêu cầu hoàn tiền đã được dùng cho giao dịch khác." },
      day_closed: { status: 409, message: "Ngày kinh doanh đã chốt, không thể ghi nhận thêm giao dịch." },
      not_found: { status: 404, message: "Không tìm thấy giao dịch trong chi nhánh." },
      not_refundable: { status: 409, message: "Chỉ giao dịch đã thu tiền mới được hoàn." },
      amount_exceeded: { status: 409, message: "Số tiền hoàn vượt quá số tiền còn có thể hoàn." },
      shift_required: { status: 409, message: "Mở ca làm việc trước khi ghi nhận hoàn tiền." },
      customer_missing: { status: 409, message: "Không tìm thấy ví khách hàng để hoàn tiền." },
    };
    res.status(errors[error].status).json({ error: errors[error].message });
    return;
  }
  res.status(refund.replayed ? 200 : 201).json({
    ...withNumericValues(refund.transaction),
    ...(refund.balanceAfter ? { balanceAfter: money(refund.balanceAfter) } : {}),
  });
});

router.post("/operations/transactions/adjustment", async (req, res): Promise<void> => {
  const parsed = z.object({
    branchId: z.number().int().positive(),
    amount: z.number().finite().min(-1_000_000_000).max(1_000_000_000).refine((value) => value !== 0),
    paymentMethod: z.enum(["cash", "qr"]),
    reason: z.string().trim().min(3).max(300),
    idempotencyKey: z.string().trim().min(8).max(100),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const staffId = actorId(res);
  if (!staffId) {
    res.status(401).json({ error: "Không xác định được nhân viên đang đăng nhập." });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const key = `adjustment:${parsed.data.idempotencyKey}`;
    const [existing] = await tx.select().from(branchTransactionsTable)
      .where(eq(branchTransactionsTable.idempotencyKey, key)).limit(1);
    if (existing) {
      return existing.branchId === parsed.data.branchId
        ? { transaction: existing, replayed: true }
        : { error: "idempotency_conflict" as const };
    }
    await tx.execute(sql`select pg_advisory_xact_lock(${parsed.data.branchId}, 0)`);
    const today = parseBusinessDate(currentBusinessDate());
    if (today) {
      const [closedSettlement] = await tx.select({ id: dailySettlementsTable.id }).from(dailySettlementsTable).where(and(
        eq(dailySettlementsTable.branchId, parsed.data.branchId),
        eq(dailySettlementsTable.businessDate, today.value),
      )).limit(1);
      if (closedSettlement) return { error: "day_closed" as const };
    }
    const [shift] = await tx.select().from(operationShiftsTable).where(and(
      eq(operationShiftsTable.branchId, parsed.data.branchId),
      eq(operationShiftsTable.staffUserId, staffId),
      eq(operationShiftsTable.status, "open"),
    )).for("update").limit(1);
    if (!shift) return { error: "shift_required" as const };
    const [transaction] = await tx.insert(branchTransactionsTable).values({
      publicId: `BT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      branchId: parsed.data.branchId,
      shiftId: shift.id,
      transactionType: "adjustment",
      paymentMethod: parsed.data.paymentMethod,
      amount: parsed.data.amount.toFixed(2),
      status: "recorded",
      idempotencyKey: key,
      actorId: staffId,
      reason: parsed.data.reason,
    }).returning();
    return { transaction: transaction!, replayed: false };
  });
  if ("error" in result && result.error) {
    const error = result.error as "idempotency_conflict" | "day_closed" | "shift_required";
    const messages = {
      idempotency_conflict: "Mã yêu cầu đã được dùng cho giao dịch khác.",
      day_closed: "Ngày kinh doanh đã chốt, không thể ghi nhận thêm giao dịch.",
      shift_required: "Mở ca làm việc trước khi ghi nhận điều chỉnh.",
    };
    res.status(409).json({ error: messages[error] });
    return;
  }
  res.status(result.replayed ? 200 : 201).json(withNumericValues(result.transaction));
});

router.get("/operations/settlement-terms", async (req, res): Promise<void> => {
  const branchId = parseBranchId(req.query.branchId);
  if (!branchId) {
    res.status(400).json({ error: "Chi nhánh không hợp lệ." });
    return;
  }
  const [terms] = await db.select().from(branchSettlementTermsTable)
    .where(eq(branchSettlementTermsTable.branchId, branchId)).limit(1);
  res.json(terms ? withNumericValues(terms) : null);
});

router.put("/operations/settlement-terms", async (req, res): Promise<void> => {
  const parsed = z.object({
    branchId: z.number().int().positive(),
    platformFeePercent: z.number().finite().min(0).max(100),
    partnerSharePercent: z.number().finite().min(0).max(100),
  }).refine((data) => Math.abs(data.platformFeePercent + data.partnerSharePercent - 100) < 0.001, {
    message: "Tỷ lệ phí nền tảng và chia sẻ đối tác phải bằng 100%.",
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!isPlatformAdmin(res)) {
    res.status(403).json({ error: "Chỉ Super Admin được cấu hình tỷ lệ đối soát." });
    return;
  }
  const [terms] = await db.insert(branchSettlementTermsTable).values({
    branchId: parsed.data.branchId,
    platformFeePercent: String(parsed.data.platformFeePercent),
    partnerSharePercent: String(parsed.data.partnerSharePercent),
    updatedBy: actorId(res),
  }).onConflictDoUpdate({
    target: branchSettlementTermsTable.branchId,
    set: {
      platformFeePercent: String(parsed.data.platformFeePercent),
      partnerSharePercent: String(parsed.data.partnerSharePercent),
      updatedBy: actorId(res),
      updatedAt: new Date(),
    },
  }).returning();
  res.json(withNumericValues(terms!));
});

router.get("/operations/settlements", async (req, res): Promise<void> => {
  const branchId = parseBranchId(req.query.branchId);
  const date = parseBusinessDate(req.query.date ?? currentBusinessDate());
  if (!branchId || !date) {
    res.status(400).json({ error: "Chi nhánh hoặc ngày đối soát không hợp lệ." });
    return;
  }
  res.json(await settlementSnapshot(branchId, date));
});

router.post("/operations/settlements/close", async (req, res): Promise<void> => {
  const parsed = z.object({
    branchId: z.number().int().positive(),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const date = parseBusinessDate(parsed.data.businessDate);
  if (!date) {
    res.status(400).json({ error: "Ngày đối soát không hợp lệ." });
    return;
  }
  const snapshot = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${parsed.data.branchId}, 0)`);
    const [existing] = await tx.select().from(dailySettlementsTable).where(and(
      eq(dailySettlementsTable.branchId, parsed.data.branchId),
      eq(dailySettlementsTable.businessDate, date.value),
    )).for("update").limit(1);
    if (existing) return { settlement: existing, error: null };
    const [terms] = await tx.select().from(branchSettlementTermsTable)
      .where(eq(branchSettlementTermsTable.branchId, parsed.data.branchId)).limit(1);
    if (!terms) return { settlement: null, error: "terms_missing" as const };
    const [openShift] = await tx.select({ id: operationShiftsTable.id }).from(operationShiftsTable)
      .where(and(eq(operationShiftsTable.branchId, parsed.data.branchId), eq(operationShiftsTable.status, "open")))
      .limit(1);
    if (openShift) return { settlement: null, error: "open_shifts" as const };
    const rows = await tx.select({
      transactionType: branchTransactionsTable.transactionType,
      paymentMethod: branchTransactionsTable.paymentMethod,
      amount: branchTransactionsTable.amount,
    }).from(branchTransactionsTable).where(and(
      eq(branchTransactionsTable.branchId, parsed.data.branchId),
      gte(branchTransactionsTable.createdAt, date.start),
      lt(branchTransactionsTable.createdAt, date.end),
    ));
    const amounts = calculateSettlement(rows, terms.platformFeePercent, terms.partnerSharePercent);
    const [created] = await tx.insert(dailySettlementsTable).values({
      branchId: parsed.data.branchId,
      businessDate: date.value,
      platformFeePercent: terms.platformFeePercent,
      partnerSharePercent: terms.partnerSharePercent,
      grossCollected: String(amounts.grossCollected),
      refunds: String(amounts.refunds),
      adjustments: String(amounts.adjustments),
      receivables: String(amounts.receivables),
      netCollected: String(amounts.netCollected),
      platformFee: String(amounts.platformFee ?? 0),
      partnerShare: String(amounts.partnerShare ?? 0),
      payoutDue: String(amounts.payoutDue ?? 0),
      preparedBy: actorId(res),
      status: "closed",
    }).returning();
    return { settlement: created!, error: null };
  });
  if (snapshot.error) {
    const messages = {
      terms_missing: "Cấu hình tỷ lệ đối soát trước khi chốt ngày.",
      open_shifts: "Đóng tất cả ca làm việc của chi nhánh trước khi chốt đối soát.",
    };
    res.status(409).json({ error: messages[snapshot.error] });
    return;
  }
  res.json(withNumericValues(snapshot.settlement!));
});

router.post("/operations/settlements/:id/payout", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const parsed = z.object({
    branchId: z.number().int().positive(),
    payoutReference: z.string().trim().min(2).max(120),
  }).safeParse(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) {
    res.status(400).json({ error: parsed.success ? "Mã đối soát không hợp lệ." : parsed.error.message });
    return;
  }
  if (!isPlatformAdmin(res)) {
    res.status(403).json({ error: "Chỉ Super Admin được xác nhận khoản chi trả." });
    return;
  }
  const [settlement] = await db.select().from(dailySettlementsTable).where(and(
    eq(dailySettlementsTable.id, id),
    eq(dailySettlementsTable.branchId, parsed.data.branchId),
  )).limit(1);
  if (!settlement) {
    res.status(404).json({ error: "Không tìm thấy bản đối soát trong chi nhánh." });
    return;
  }
  if (settlement.status === "paid") {
    res.json(withNumericValues(settlement));
    return;
  }
  const [updated] = await db.update(dailySettlementsTable).set({
    status: "paid",
    paidBy: actorId(res),
    paidAt: new Date(),
    payoutReference: parsed.data.payoutReference,
  }).where(and(eq(dailySettlementsTable.id, id), eq(dailySettlementsTable.status, "closed"))).returning();
  if (!updated) {
    res.status(409).json({ error: "Chỉ bản đối soát đã chốt mới được xác nhận chi trả." });
    return;
  }
  res.json(withNumericValues(updated));
});

export default router;
