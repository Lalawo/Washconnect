import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  branchTransactionsTable,
  db,
  kioskCreditsTable,
  locationsTable,
  machineSessionsTable,
  paymentIntentsTable,
  washOrdersTable,
  washVisitEventsTable,
  washVisitsTable,
} from "@workspace/db";
import { readBankQr } from "./bankQr";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type PaidMethod = "vietqr" | "momo" | "zalopay" | "vnpay";
export type ConfirmedBy = "webhook" | "staff" | "momo" | "zalopay" | "vnpay";
export type CreditReason =
  | "faulted"
  | "abandoned"
  | "late_payment"
  | "overpayment"
  | "underpayment"
  | "duplicate_payment";

export type IncomingPayment = {
  visitId: number | null;
  amount: number;
  method: PaidMethod;
  confirmedBy: ConfirmedBy;
  /** Gateway transaction id, stored as the branch transaction reference. */
  reference: string;
  /** Unique per gateway transaction, e.g. `bank:sepay:92704`. */
  idempotencyKey: string;
  /** Receiving account reported by the gateway; checked against the station's VietQR account. */
  accountNumber?: string | null;
  webhookEventId?: string | null;
  paymentIntentId?: string | null;
};

export type PaymentOutcome = {
  matchStatus:
    | "matched"
    | "matched_overpaid"
    | "credited"
    | "unmatched"
    | "account_mismatch";
  visitId: number | null;
  branchId: number | null;
  branchTransactionId: number | null;
  creditId: string | null;
  note: string;
};

const SYSTEM_ACTOR = "system:payment-gateway";

export function newCreditCode() {
  return `CR-${randomBytes(5).toString("hex").toUpperCase()}`;
}

function newTransactionPublicId() {
  return `BT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

export async function issueCredit(
  tx: Tx,
  input: {
    branchId: number;
    visitId: number | null;
    machineSessionId?: string | null;
    webhookEventId?: string | null;
    amount: number;
    reason: CreditReason;
    note: string;
    customerPhone?: string | null;
    plateNumber?: string | null;
  },
): Promise<string | null> {
  if (!(input.amount > 0)) return null;
  const [credit] = await tx.insert(kioskCreditsTable).values({
    publicCode: newCreditCode(),
    branchId: input.branchId,
    visitId: input.visitId,
    machineSessionId: input.machineSessionId ?? null,
    webhookEventId: input.webhookEventId ?? null,
    amount: input.amount.toFixed(2),
    customerPhone: input.customerPhone ?? null,
    plateNumber: input.plateNumber ?? null,
    reason: input.reason,
    note: input.note,
  }).onConflictDoNothing().returning({ id: kioskCreditsTable.id });
  if (credit) return credit.id;
  // Same session outcome (or same gateway transaction) already credited: return it.
  if (!input.webhookEventId && !input.machineSessionId) return null;
  const [existing] = await tx.select({ id: kioskCreditsTable.id }).from(kioskCreditsTable).where(
    input.webhookEventId
      ? eq(kioskCreditsTable.webhookEventId, input.webhookEventId)
      : and(eq(kioskCreditsTable.machineSessionId, input.machineSessionId ?? ""), eq(kioskCreditsTable.reason, input.reason)),
  ).limit(1);
  return existing?.id ?? null;
}

async function recordReceipt(
  tx: Tx,
  input: {
    branchId: number;
    visitId: number;
    orderId: number | null;
    customerId: number | null;
    amount: number;
    idempotencyKey: string;
    reference: string;
    reason: string | null;
  },
): Promise<number | null> {
  const [row] = await tx.insert(branchTransactionsTable).values({
    publicId: newTransactionPublicId(),
    branchId: input.branchId,
    visitId: input.visitId,
    orderId: input.orderId,
    customerId: input.customerId,
    transactionType: "payment",
    paymentMethod: "qr",
    amount: input.amount.toFixed(2),
    status: "recorded",
    idempotencyKey: input.idempotencyKey,
    actorId: SYSTEM_ACTOR,
    reference: input.reference,
    reason: input.reason,
  }).onConflictDoNothing().returning({ id: branchTransactionsTable.id });
  if (row) return row.id;
  const [existing] = await tx.select({ id: branchTransactionsTable.id }).from(branchTransactionsTable)
    .where(eq(branchTransactionsTable.idempotencyKey, input.idempotencyKey)).limit(1);
  return existing?.id ?? null;
}

const METHOD_LABEL: Record<PaidMethod, string> = {
  vietqr: "chuyển khoản VietQR",
  momo: "MoMo",
  zalopay: "ZaloPay",
  vnpay: "VNPay",
};

/**
 * Applies money that a gateway says has arrived. The order is marked paid
 * only when the visit is still waiting for payment and the amount covers it;
 * any other money is still recorded as received and turned into a credit so
 * the customer can be refunded or offered a wash.
 */
export async function applyIncomingPayment(tx: Tx, input: IncomingPayment): Promise<PaymentOutcome> {
  const empty = { visitId: null, branchId: null, branchTransactionId: null, creditId: null };
  if (!input.visitId) return { ...empty, matchStatus: "unmatched", note: "Không tìm thấy mã WC trong nội dung chuyển khoản." };

  const [visit] = await tx.select().from(washVisitsTable).where(eq(washVisitsTable.id, input.visitId)).for("update");
  if (!visit) return { ...empty, matchStatus: "unmatched", note: `Không có lượt xe ${input.visitId}.` };

  if (input.method === "vietqr" && input.accountNumber && visit.locationId) {
    const [location] = await tx.select({ profile: locationsTable.developmentProfile }).from(locationsTable)
      .where(eq(locationsTable.id, visit.locationId)).limit(1);
    const bank = readBankQr(location?.profile);
    const normalise = (value: string) => value.replace(/\s/g, "");
    if (bank && normalise(bank.accountNumber) !== normalise(input.accountNumber)) {
      return {
        ...empty,
        visitId: visit.id,
        branchId: visit.branchId,
        matchStatus: "account_mismatch",
        note: "Tiền vào tài khoản khác với tài khoản nhận tiền của trạm; cần đối soát tay.",
      };
    }
  }

  const [order] = await tx.select().from(washOrdersTable).where(eq(washOrdersTable.visitId, visit.id)).for("update");
  if (!order) {
    return { ...empty, visitId: visit.id, branchId: visit.branchId, matchStatus: "unmatched", note: "Lượt xe chưa có đơn." };
  }
  const [session] = await tx.select().from(machineSessionsTable)
    .where(eq(machineSessionsTable.visitId, visit.id)).for("update");

  await tx.execute(sql`select pg_advisory_xact_lock(${visit.branchId}, 0)`);

  const total = Number(order.totalAmount);
  const waitingForPayment = order.paymentStatus === "unpaid"
    && order.paymentMethod === "qr"
    && visit.status !== "exited"
    && (!session || session.status === "pending_payment");

  if (waitingForPayment && input.amount >= total) {
    const branchTransactionId = await recordReceipt(tx, {
      branchId: visit.branchId,
      visitId: visit.id,
      orderId: order.id,
      customerId: visit.customerId,
      amount: total,
      idempotencyKey: `wash-order:${order.id}:payment`,
      reference: input.reference,
      reason: null,
    });
    const now = new Date();
    await tx.update(washOrdersTable).set({ paymentStatus: "paid" }).where(eq(washOrdersTable.id, order.id));
    if (session) {
      await tx.update(machineSessionsTable).set({
        status: "paid",
        paidAt: now,
        paidAmount: input.amount.toFixed(2),
        paidMethod: input.method,
        confirmedBy: input.confirmedBy,
        updatedAt: now,
      }).where(eq(machineSessionsTable.id, session.id));
    }
    if (input.paymentIntentId) {
      await tx.update(paymentIntentsTable).set({ status: "paid", paidAt: now })
        .where(eq(paymentIntentsTable.id, input.paymentIntentId));
    }
    let creditId: string | null = null;
    const excess = input.amount - total;
    if (excess > 0) {
      await recordReceipt(tx, {
        branchId: visit.branchId,
        visitId: visit.id,
        orderId: null,
        customerId: visit.customerId,
        amount: excess,
        idempotencyKey: `${input.idempotencyKey}:excess`,
        reference: input.reference,
        reason: "Khách chuyển dư so với đơn",
      });
      creditId = await issueCredit(tx, {
        branchId: visit.branchId,
        visitId: visit.id,
        machineSessionId: session?.id ?? null,
        webhookEventId: input.webhookEventId,
        amount: excess,
        reason: "overpayment",
        customerPhone: session?.customerPhone,
        plateNumber: visit.detectedPlate,
        note: `Chuyển dư ${excess} so với đơn ${total}.`,
      });
    }
    await tx.insert(washVisitEventsTable).values({
      visitId: visit.id,
      eventType: "payment_confirmed",
      message: `Tự xác nhận đã nhận ${total} qua ${METHOD_LABEL[input.method]} (mã giao dịch ${input.reference}).`,
      actorId: SYSTEM_ACTOR,
    });
    return {
      visitId: visit.id,
      branchId: visit.branchId,
      branchTransactionId,
      creditId,
      matchStatus: excess > 0 ? "matched_overpaid" : "matched",
      note: excess > 0 ? `Đã xác nhận đơn; ${excess} chuyển dư thành credit.` : "Đã xác nhận đơn.",
    };
  }

  // Money arrived but cannot pay this order: record it and owe it back.
  const reason: CreditReason = waitingForPayment
    ? "underpayment"
    : order.paymentStatus !== "unpaid"
      ? "duplicate_payment"
      : "late_payment";
  const notes: Record<CreditReason, string> = {
    underpayment: `Chuyển thiếu: nhận ${input.amount}, đơn ${total}. Đơn chưa được xác nhận.`,
    duplicate_payment: "Đơn đã được thanh toán trước đó; khoản này là chuyển trùng.",
    late_payment: "Tiền về sau khi lượt đã hủy hoặc hết hạn.",
    faulted: "",
    abandoned: "",
    overpayment: "",
  };
  const branchTransactionId = await recordReceipt(tx, {
    branchId: visit.branchId,
    visitId: visit.id,
    orderId: null,
    customerId: visit.customerId,
    amount: input.amount,
    idempotencyKey: input.idempotencyKey,
    reference: input.reference,
    reason: notes[reason],
  });
  const creditId = await issueCredit(tx, {
    branchId: visit.branchId,
    visitId: visit.id,
    machineSessionId: session?.id ?? null,
    webhookEventId: input.webhookEventId,
    amount: input.amount,
    reason,
    note: notes[reason],
    customerPhone: session?.customerPhone,
    plateNumber: visit.detectedPlate,
  });
  await tx.insert(washVisitEventsTable).values({
    visitId: visit.id,
    eventType: "payment_credited",
    message: `Nhận ${input.amount} qua ${METHOD_LABEL[input.method]} nhưng không dùng cho đơn: ${notes[reason]} Đã ghi credit.`,
    actorId: SYSTEM_ACTOR,
  });
  return {
    visitId: visit.id,
    branchId: visit.branchId,
    branchTransactionId,
    creditId,
    matchStatus: "credited",
    note: notes[reason],
  };
}
