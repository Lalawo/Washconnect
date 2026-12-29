import { randomBytes } from "node:crypto";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import {
  branchTransactionsTable,
  db,
  kioskCreditsTable,
  locationsTable,
  machineSessionsTable,
  paymentIntentsTable,
  paymentWebhookEventsTable,
  washOrdersTable,
  washVisitEventsTable,
  washVisitsTable,
} from "@workspace/db";
import { readBankQr } from "./bankQr";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type PaidMethod = "vietqr" | "momo" | "zalopay" | "vnpay" | "cash";
export type ConfirmedBy = "webhook" | "staff" | "momo" | "zalopay" | "vnpay" | "cash_acceptor";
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
    method?: "qr" | "cash";
    actorId?: string;
  },
): Promise<number | null> {
  const [row] = await tx.insert(branchTransactionsTable).values({
    publicId: newTransactionPublicId(),
    branchId: input.branchId,
    visitId: input.visitId,
    orderId: input.orderId,
    customerId: input.customerId,
    transactionType: "payment",
    paymentMethod: input.method ?? "qr",
    amount: input.amount.toFixed(2),
    status: "recorded",
    idempotencyKey: input.idempotencyKey,
    actorId: input.actorId ?? SYSTEM_ACTOR,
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
  cash: "tiền mặt",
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

  // Session before visit, the order every kiosk and queue transaction uses: the other way round can deadlock with them.
  const [session] = await tx.select().from(machineSessionsTable)
    .where(eq(machineSessionsTable.visitId, input.visitId)).for("update");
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

  await tx.execute(sql`select pg_advisory_xact_lock(${visit.branchId}, 0)`);

  const total = Number(order.totalAmount);
  // The customer may pick cash after sending the transfer: the money still pays this wash unless notes are in the machine.
  const waitingForPayment = order.paymentStatus === "unpaid"
    && (order.paymentMethod === "qr" || (order.paymentMethod === "cash" && session?.cashReceived === 0))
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
    await tx.update(washOrdersTable).set({ paymentStatus: "paid", paymentMethod: "qr" }).where(eq(washOrdersTable.id, order.id));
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

const CASH_ACTOR = "system:kiosk-cash";

/**
 * A bill acceptor on the kiosk reported a note. Notes add up on the session;
 * once they cover the order it is paid (excess becomes an overpayment credit).
 * Notes arriving when the visit no longer waits for payment are credited.
 */
export async function applyCashInserted(
  tx: Tx,
  input: { visitId: number; amount: number; key: string; noteId?: string | null },
): Promise<{ status: "accumulating" | "paid" | "credited"; received: number; creditId: string | null } | null> {
  const [session] = await tx.select().from(machineSessionsTable)
    .where(eq(machineSessionsTable.visitId, input.visitId)).for("update");
  const [visit] = await tx.select().from(washVisitsTable).where(eq(washVisitsTable.id, input.visitId)).for("update");
  if (!visit) return null;
  const [order] = await tx.select().from(washOrdersTable).where(eq(washOrdersTable.visitId, visit.id)).for("update");
  if (!order || !session) return null;
  await tx.execute(sql`select pg_advisory_xact_lock(${visit.branchId}, 0)`);
  const total = Math.round(Number(order.totalAmount));
  const waiting = session.status === "pending_payment" && order.paymentStatus === "unpaid" && visit.status !== "exited";
  const reference = input.noteId ? `cash:${input.noteId}` : `cash:${input.key}`;
  if (!waiting) {
    await recordReceipt(tx, {
      branchId: visit.branchId, visitId: visit.id, orderId: null, customerId: visit.customerId, amount: input.amount,
      idempotencyKey: `kiosk-cash:${input.key}`, reference, reason: "Tiền mặt vào máy sau khi lượt không còn chờ thanh toán",
      method: "cash", actorId: CASH_ACTOR,
    });
    const reason: CreditReason = order.paymentStatus !== "unpaid" ? "duplicate_payment" : "late_payment";
    const creditId = await issueCredit(tx, {
      branchId: visit.branchId, visitId: visit.id, machineSessionId: session.id, amount: input.amount, reason,
      note: `Máy nhận tiền ghi nhận ${input.amount} khi lượt không còn chờ thanh toán.`,
      customerPhone: session.customerPhone, plateNumber: visit.detectedPlate,
    });
    return { status: "credited", received: session.cashReceived, creditId };
  }
  const received = session.cashReceived + input.amount;
  const now = new Date();
  if (order.paymentMethod !== "cash") {
    await tx.update(washOrdersTable).set({ paymentMethod: "cash" }).where(eq(washOrdersTable.id, order.id));
  }
  if (received < total) {
    await tx.update(machineSessionsTable).set({ cashReceived: received, updatedAt: now })
      .where(eq(machineSessionsTable.id, session.id));
    return { status: "accumulating", received, creditId: null };
  }
  await recordReceipt(tx, {
    branchId: visit.branchId, visitId: visit.id, orderId: order.id, customerId: visit.customerId, amount: total,
    idempotencyKey: `wash-order:${order.id}:payment`, reference, reason: null, method: "cash", actorId: CASH_ACTOR,
  });
  await tx.update(washOrdersTable).set({ paymentStatus: "paid", paymentMethod: "cash" }).where(eq(washOrdersTable.id, order.id));
  await tx.update(machineSessionsTable).set({
    status: "paid", cashReceived: received, paidAt: now, paidAmount: received.toFixed(2), paidMethod: "cash",
    confirmedBy: "cash_acceptor", updatedAt: now,
  }).where(eq(machineSessionsTable.id, session.id));
  await tx.update(paymentIntentsTable).set({ status: "cancelled" })
    .where(and(eq(paymentIntentsTable.machineSessionId, session.id), eq(paymentIntentsTable.status, "pending")));
  let creditId: string | null = null;
  const excess = received - total;
  if (excess > 0) {
    await recordReceipt(tx, {
      branchId: visit.branchId, visitId: visit.id, orderId: null, customerId: visit.customerId, amount: excess,
      idempotencyKey: `wash-order:${order.id}:cash-excess`, reference, reason: "Khách đưa dư tiền mặt",
      method: "cash", actorId: CASH_ACTOR,
    });
    creditId = await issueCredit(tx, {
      branchId: visit.branchId, visitId: visit.id, machineSessionId: session.id, amount: excess, reason: "overpayment",
      note: `Đưa dư ${excess} tiền mặt so với đơn ${total}.`, customerPhone: session.customerPhone, plateNumber: visit.detectedPlate,
    });
  }
  await tx.insert(washVisitEventsTable).values({
    visitId: visit.id,
    eventType: "payment_confirmed",
    message: `Máy nhận tiền đã nhận đủ ${received} tiền mặt cho đơn ${total}${excess > 0 ? `; dư ${excess} ghi credit` : ""}.`,
    actorId: CASH_ACTOR,
  });
  return { status: "paid", received, creditId };
}

/** Cash already in the acceptor when a session is cancelled or expires is owed back to the customer. */
export async function creditUnusedCash(
  tx: Tx,
  session: { id: string; cashReceived: number; customerPhone: string | null },
  visit: { id: number; branchId: number; customerId: number | null; detectedPlate: string | null },
) {
  if (session.cashReceived <= 0) return null;
  await recordReceipt(tx, {
    branchId: visit.branchId, visitId: visit.id, orderId: null, customerId: visit.customerId, amount: session.cashReceived,
    idempotencyKey: `kiosk-cash:${session.id}:unused`, reference: `cash:${session.id}`,
    reason: "Tiền mặt đã đưa vào máy nhưng lượt bị hủy trước khi đủ tiền", method: "cash", actorId: CASH_ACTOR,
  });
  return issueCredit(tx, {
    branchId: visit.branchId, visitId: visit.id, machineSessionId: session.id, amount: session.cashReceived,
    reason: "underpayment", note: `Đã đưa ${session.cashReceived} tiền mặt nhưng lượt bị hủy trước khi đủ tiền.`,
    customerPhone: session.customerPhone, plateNumber: visit.detectedPlate,
  });
}

/** Transfers that name no visit: in this branch, or in the bank account this station shows on its QR. */
export function stationTransfers(location: Pick<typeof locationsTable.$inferSelect, "developmentProfile">, branchId: number) {
  const account = readBankQr(location.developmentProfile)?.accountNumber.replace(/\s/g, "");
  return and(
    eq(paymentWebhookEventsTable.matchStatus, "unmatched"),
    eq(paymentWebhookEventsTable.direction, "in"),
    or(
      eq(paymentWebhookEventsTable.branchId, branchId),
      account ? and(isNull(paymentWebhookEventsTable.branchId), sql`regexp_replace(${paymentWebhookEventsTable.accountNumber}, '\\s', '', 'g') = ${account}`) : undefined,
    ),
  );
}
