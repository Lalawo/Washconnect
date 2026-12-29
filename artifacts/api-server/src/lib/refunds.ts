import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  branchTransactionsTable,
  dailySettlementsTable,
  db,
  kioskCreditsTable,
  operationShiftsTable,
  transactionsTable,
  usersTable,
  washOrdersTable,
  type KioskCredit,
} from "@workspace/db";
import type { AccessContext } from "./access-control";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Payment = typeof branchTransactionsTable.$inferSelect;

const PARTNER_ROLES = ["partner_admin", "partner_manager", "organization_admin", "brand_manager"];
export const REFUND_NEEDS_REQUEST = "Đối tác cần gửi yêu cầu hoàn tiền để Super Admin duyệt.";

/** Partner roles ask Super Admin first (refund requests); station staff refund within their own shift. */
export function mayRefundDirectly(access: AccessContext | undefined) {
  return Boolean(access && (access.isPlatformAdmin || !access.roles.some((role) => PARTNER_ROLES.includes(role))));
}

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const vietnamDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());

async function refundedOf(tx: Tx, paymentId: number) {
  const [row] = await tx.select({ total: sql<string>`coalesce(sum(abs(${branchTransactionsTable.amount})), 0)` }).from(branchTransactionsTable)
    .where(and(eq(branchTransactionsTable.originalTransactionId, paymentId), eq(branchTransactionsTable.transactionType, "refund")));
  return Number(row?.total ?? 0);
}

/** Money received for an order and not given back yet. */
export async function orderMoneyKept(tx: Tx, orderId: number) {
  const [row] = await tx.select({ total: sql<string>`coalesce(sum(${branchTransactionsTable.amount}), 0)` }).from(branchTransactionsTable)
    .where(and(eq(branchTransactionsTable.orderId, orderId), inArray(branchTransactionsTable.transactionType, ["payment", "refund"])));
  return Math.max(0, round(Number(row?.total ?? 0)));
}

export const REFUND_ERRORS = {
  idempotency_conflict: { status: 409, message: "Mã yêu cầu hoàn tiền đã được dùng cho giao dịch khác." },
  day_closed: { status: 409, message: "Ngày kinh doanh đã chốt, không thể ghi nhận thêm giao dịch." },
  not_found: { status: 404, message: "Không tìm thấy giao dịch trong chi nhánh." },
  not_refundable: { status: 409, message: "Chỉ giao dịch đã thu tiền mới được hoàn." },
  amount_exceeded: { status: 409, message: "Số tiền hoàn vượt quá số tiền còn có thể hoàn." },
  shift_required: { status: 409, message: "Mở ca làm việc trước khi ghi nhận hoàn tiền." },
  customer_missing: { status: 409, message: "Không tìm thấy ví khách hàng để hoàn tiền." },
} as const;
export type RefundError = keyof typeof REFUND_ERRORS;

/** Give money of one payment back in the open shift of `actorId`. The payment stays as posted; the refund is its own entry. */
export async function recordRefund(
  tx: Tx,
  input: { branchId: number; transactionId: number; amount: number; reason: string; idempotencyKey: string; actorId: string; paidBackIn?: "cash" | "qr" },
): Promise<{ transaction: Payment; replayed: boolean; balanceAfter: string | null; error?: undefined } | { error: RefundError }> {
  const key = `refund:${input.idempotencyKey}`;
  await tx.execute(sql`select pg_advisory_xact_lock(${input.branchId}, 0)`);
  const [replayed] = await tx.select().from(branchTransactionsTable).where(eq(branchTransactionsTable.idempotencyKey, key)).limit(1);
  if (replayed) {
    return replayed.branchId === input.branchId && replayed.originalTransactionId === input.transactionId
      ? { transaction: replayed, replayed: true, balanceAfter: null }
      : { error: "idempotency_conflict" };
  }
  const [closed] = await tx.select({ id: dailySettlementsTable.id }).from(dailySettlementsTable)
    .where(and(eq(dailySettlementsTable.branchId, input.branchId), eq(dailySettlementsTable.businessDate, vietnamDate()))).limit(1);
  if (closed) return { error: "day_closed" };
  const [original] = await tx.select().from(branchTransactionsTable).where(eq(branchTransactionsTable.id, input.transactionId)).for("update").limit(1);
  if (!original || original.branchId !== input.branchId) return { error: "not_found" };
  if (original.transactionType !== "payment" || !["cash", "qr", "wallet"].includes(original.paymentMethod)) return { error: "not_refundable" };
  const refunded = await refundedOf(tx, original.id);
  const [reserved] = await tx.select({ total: sql<string>`coalesce(sum(${branchTransactionsTable.amount}), 0)` }).from(branchTransactionsTable).where(and(
    eq(branchTransactionsTable.originalTransactionId, original.id),
    eq(branchTransactionsTable.transactionType, "refund_request"),
    inArray(branchTransactionsTable.status, ["requested", "approved"]),
  ));
  const remaining = round(Number(original.amount) - refunded - Number(reserved?.total ?? 0));
  if (input.amount > remaining || remaining <= 0) return { error: "amount_exceeded" };
  const [shift] = await tx.select().from(operationShiftsTable).where(and(
    eq(operationShiftsTable.branchId, original.branchId),
    eq(operationShiftsTable.staffUserId, input.actorId),
    eq(operationShiftsTable.status, "open"),
  )).for("update").limit(1);
  if (!shift) return { error: "shift_required" };

  let balanceAfter: string | null = null;
  if (original.paymentMethod === "wallet" && original.customerId) {
    const [customer] = await tx.select().from(usersTable).where(eq(usersTable.id, original.customerId)).for("update").limit(1);
    if (!customer) return { error: "customer_missing" };
    balanceAfter = String(round(Number(customer.walletBalance) + input.amount));
    await tx.update(usersTable).set({ walletBalance: balanceAfter }).where(eq(usersTable.id, customer.id));
    await tx.insert(transactionsTable).values({
      userId: customer.id,
      type: "refund",
      amount: String(input.amount),
      description: input.reason,
      actorId: input.actorId,
      idempotencyKey: `branch-${input.idempotencyKey}`,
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
    // Cash handed over for a transfer leaves the drawer, so it must count in the shift's cash.
    paymentMethod: original.paymentMethod === "wallet" ? "wallet" : input.paidBackIn ?? original.paymentMethod,
    amount: String(-input.amount),
    status: "recorded",
    idempotencyKey: key,
    actorId: input.actorId,
    reason: input.reason,
  }).returning();
  const status = round(refunded + input.amount) >= Number(original.amount) ? "refunded" : "partially_refunded";
  await tx.update(branchTransactionsTable).set({ status }).where(eq(branchTransactionsTable.id, original.id));
  if (original.orderId) await tx.update(washOrdersTable).set({ paymentStatus: status }).where(eq(washOrdersTable.id, original.orderId));
  await settleCreditsOf(tx, original, input.amount, input.actorId);
  return { transaction: created!, replayed: false, balanceAfter };
}

/** Owed because the paid wash did not happen; the other reasons are money that never belonged to the order. */
const ORDER_REASONS = ["faulted", "abandoned"];

/** The customer has the money back: the matching debt is settled, so nobody pays it a second time. */
export async function settleCreditsOf(tx: Tx, payment: Payment, amount: number, actorId: string) {
  if (!payment.visitId) return;
  const open = await tx.select().from(kioskCreditsTable)
    .where(and(eq(kioskCreditsTable.visitId, payment.visitId), eq(kioskCreditsTable.status, "open")))
    .orderBy(asc(kioskCreditsTable.createdAt)).for("update");
  const credit = open.find((item) => ORDER_REASONS.includes(item.reason) === (payment.orderId !== null) && Number(item.amount) <= amount
    && (payment.orderId !== null || Number(item.amount) === Number(payment.amount)));
  if (credit) await closeCredit(tx, credit, "refunded", actorId);
  else if (payment.orderId !== null) {
    // Only part of the wash was given back: the customer is owed the rest.
    const partly = open.find((item) => ORDER_REASONS.includes(item.reason) && Number(item.amount) > amount);
    if (partly) await tx.update(kioskCreditsTable).set({ amount: round(Number(partly.amount) - amount).toFixed(2) }).where(eq(kioskCreditsTable.id, partly.id));
  }
}

export async function closeCredit(tx: Tx, credit: KioskCredit, status: "refunded" | "redeemed", actorId: string, note?: string) {
  await tx.update(kioskCreditsTable).set({
    status,
    resolvedAt: new Date(),
    resolvedBy: actorId,
    ...(note ? { note: `${credit.note ?? ""} ${note}`.trim() } : {}),
  }).where(and(eq(kioskCreditsTable.id, credit.id), eq(kioskCreditsTable.status, "open")));
}

/** The posted payment a debt has to be refunded from. */
export async function paymentOfCredit(tx: Tx, credit: KioskCredit) {
  if (!credit.visitId) return null;
  const forOrder = ORDER_REASONS.includes(credit.reason);
  const payments = await tx.select().from(branchTransactionsTable).where(and(
    eq(branchTransactionsTable.visitId, credit.visitId),
    eq(branchTransactionsTable.branchId, credit.branchId),
    eq(branchTransactionsTable.transactionType, "payment"),
    forOrder ? isNotNull(branchTransactionsTable.orderId) : isNull(branchTransactionsTable.orderId),
  )).orderBy(asc(branchTransactionsTable.id));
  for (const payment of payments) {
    const left = round(Number(payment.amount) - await refundedOf(tx, payment.id));
    if (forOrder ? left >= Number(credit.amount) : Number(payment.amount) === Number(credit.amount) && left === Number(credit.amount)) return payment;
  }
  return null;
}
