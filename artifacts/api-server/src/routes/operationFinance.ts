import { Router, type IRouter, type Response } from "express";
import { randomUUID } from "node:crypto";
import {
  ApproveOperationRefundRequestBody,
  ApproveOperationRefundRequestParams,
  ApproveOperationRefundRequestResponse,
  CreateOperationRefundRequestBody,
  CreateOperationRefundRequestParams,
  ListOperationRefundRequestsQueryParams,
  ListOperationRefundRequestsResponse,
  ProcessOperationRefundRequestBody,
  ProcessOperationRefundRequestParams,
  ProcessOperationRefundRequestResponse,
  RejectOperationRefundRequestBody,
  RejectOperationRefundRequestParams,
  RejectOperationRefundRequestResponse,
} from "@workspace/api-zod";
import {
  appUsersTable,
  auditLogsTable,
  branchSettlementTermsTable,
  branchTransactionsTable,
  dailySettlementsTable,
  db,
  locationsTable,
  operationShiftsTable,
  transactionsTable,
  usersTable,
  washOrdersTable,
} from "@workspace/db";
import { and, desc, eq, exists, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { alias } from "drizzle-orm/pg-core";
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
    "refundableAmount", "pendingRefundAmount",
  ]) {
    if (key in output && output[key] !== null) output[key] = money(output[key] as string | number);
  }
  for (const key of ["openedAt", "closedAt", "createdAt", "updatedAt", "paidAt"]) {
    const value = output[key];
    if (value instanceof Date) output[key] = value.toISOString();
  }
  return output;
}

type FinanceTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function userName(res: Response) {
  const appUser = res.locals.appUser as { displayName?: string | null } | undefined;
  return appUser?.displayName?.trim() || null;
}

async function writeRefundAudit(
  tx: FinanceTransaction,
  res: Response,
  branchId: number,
  action: string,
  entityId: string,
  beforeData: Record<string, unknown> | null,
  afterData: Record<string, unknown>,
) {
  const [location] = await tx.select({
    id: locationsTable.id,
    partnerId: locationsTable.partnerId,
  }).from(locationsTable).where(eq(locationsTable.legacyBranchId, branchId)).limit(1);
  const context = res.locals.accessContext as AccessContext | undefined;
  const roleCodes = context?.roles ?? [];
  const portalType = context?.isPlatformAdmin
    ? "super_admin"
    : roleCodes.some((role) => ["partner_admin", "partner_manager", "organization_admin", "brand_manager"].includes(role))
      ? "partner"
      : "staff";
  const appUser = res.locals.appUser as typeof appUsersTable.$inferSelect | undefined;
  await tx.insert(auditLogsTable).values({
    userId: appUser?.id ?? null,
    portalType,
    partnerId: location?.partnerId ?? null,
    locationId: location?.id ?? null,
    action,
    module: "operation_finance",
    entityType: "branch_refund_request",
    entityId,
    beforeData,
    afterData,
  });
}

function auditData(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

async function serializeRefundRequests(rows: (typeof branchTransactionsTable.$inferSelect)[]) {
  if (!rows.length) return [];
  const originalIds = [...new Set(rows
    .map((row) => row.originalTransactionId)
    .filter((id): id is number => id !== null))];
  const requestIds = rows.map((row) => String(row.id));
  const [originals, auditRows, processedTransactions] = await Promise.all([
    originalIds.length
      ? db.select({
        id: branchTransactionsTable.id,
        publicId: branchTransactionsTable.publicId,
      }).from(branchTransactionsTable).where(inArray(branchTransactionsTable.id, originalIds))
      : Promise.resolve([]),
    db.select({
      entityId: auditLogsTable.entityId,
      action: auditLogsTable.action,
      afterData: auditLogsTable.afterData,
      createdAt: auditLogsTable.createdAt,
      reviewerName: appUsersTable.displayName,
    }).from(auditLogsTable)
      .leftJoin(appUsersTable, eq(appUsersTable.id, auditLogsTable.userId))
      .where(and(
        eq(auditLogsTable.entityType, "branch_refund_request"),
        inArray(auditLogsTable.entityId, requestIds),
      ))
      .orderBy(desc(auditLogsTable.createdAt)),
    db.select({
      idempotencyKey: branchTransactionsTable.idempotencyKey,
      shiftId: branchTransactionsTable.shiftId,
      createdAt: branchTransactionsTable.createdAt,
      processorName: appUsersTable.displayName,
    }).from(branchTransactionsTable)
      .leftJoin(appUsersTable, sql`${appUsersTable.id}::text = ${branchTransactionsTable.actorId}`)
      .where(and(
        eq(branchTransactionsTable.transactionType, "refund"),
        inArray(
          branchTransactionsTable.idempotencyKey,
          rows.map((row) => `operation-refund-request-processed:${row.id}`),
        ),
      )),
  ]);
  const originalPublicIds = new Map(originals.map((row) => [row.id, row.publicId]));
  const auditsByRequest = new Map<string, typeof auditRows>();
  for (const audit of auditRows) {
    const list = auditsByRequest.get(audit.entityId) ?? [];
    list.push(audit);
    auditsByRequest.set(audit.entityId, list);
  }
  const processedByRequest = new Map(
    auditRows
      .filter((audit) => audit.action === "operation_refund_processed")
      .map((audit) => [audit.entityId, audit]),
  );
  const processedTransactionsByRequest = new Map(
    processedTransactions.map((transaction) => [transaction.idempotencyKey, transaction]),
  );

  return rows.map((row) => {
    const audit = auditsByRequest.get(String(row.id)) ?? [];
    const createdAudit = [...audit].reverse().find((entry) => entry.action === "operation_refund_requested");
    const decisionAudit = audit.find((entry) =>
      entry.action === "operation_refund_approved" || entry.action === "operation_refund_rejected");
    const decisionData = auditData(decisionAudit?.afterData);
    const createdData = auditData(createdAudit?.afterData);
    const processedAudit = processedByRequest.get(String(row.id));
    const processedData = auditData(processedAudit?.afterData);
    const processedTransaction = processedTransactionsByRequest.get(
      `operation-refund-request-processed:${row.id}`,
    );
    return {
      id: row.id,
      publicId: row.publicId,
      branchId: row.branchId,
      originalTransactionId: row.originalTransactionId ?? 0,
      originalTransactionPublicId: row.originalTransactionId
        ? originalPublicIds.get(row.originalTransactionId) ?? null
        : null,
      customerId: row.customerId,
      paymentMethod: row.paymentMethod,
      amount: money(row.amount),
      reason: row.reason ?? "",
      status: row.status,
      requestedByName: typeof createdData?.requestedByName === "string" ? createdData.requestedByName : null,
      requestedAt: row.createdAt,
      decisionNote: typeof decisionData?.note === "string" ? decisionData.note : null,
      reviewedByName: decisionAudit?.reviewerName ?? null,
      reviewedAt: decisionAudit?.createdAt ?? null,
      processedReference: row.reference,
      processedByName: processedTransaction?.processorName
        ?? (typeof processedData?.processedByName === "string" ? processedData.processedByName : null),
      processedAt: processedTransaction?.createdAt ?? processedAudit?.createdAt ?? null,
      processedShiftId: processedTransaction?.shiftId
        ?? (typeof processedData?.shiftId === "number" ? processedData.shiftId : null),
    };
  });
}

async function loadRefundRequest(id: number, branchId: number) {
  const [request] = await db.select().from(branchTransactionsTable).where(and(
    eq(branchTransactionsTable.id, id),
    eq(branchTransactionsTable.branchId, branchId),
    eq(branchTransactionsTable.transactionType, "refund_request"),
  )).limit(1);
  if (!request) return null;
  const [serialized] = await serializeRefundRequests([request]);
  return serialized ?? null;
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
  const paymentIds = rows.filter((row) => row.transactionType === "payment").map((row) => row.id);
  const [refundRows, requestRows] = paymentIds.length
    ? await Promise.all([
      db.select({
        originalTransactionId: branchTransactionsTable.originalTransactionId,
        amount: branchTransactionsTable.amount,
      }).from(branchTransactionsTable).where(and(
        inArray(branchTransactionsTable.originalTransactionId, paymentIds),
        eq(branchTransactionsTable.transactionType, "refund"),
      )),
      db.select({
        originalTransactionId: branchTransactionsTable.originalTransactionId,
        amount: branchTransactionsTable.amount,
      }).from(branchTransactionsTable).where(and(
        inArray(branchTransactionsTable.originalTransactionId, paymentIds),
        eq(branchTransactionsTable.transactionType, "refund_request"),
        inArray(branchTransactionsTable.status, ["requested", "approved"]),
      )),
    ])
    : [[], []] as const;
  const refundedByPayment = new Map<number, number>();
  const reservedByPayment = new Map<number, number>();
  for (const refund of refundRows) {
    if (refund.originalTransactionId !== null) {
      refundedByPayment.set(
        refund.originalTransactionId,
        (refundedByPayment.get(refund.originalTransactionId) ?? 0) + Math.abs(money(refund.amount)),
      );
    }
  }
  for (const request of requestRows) {
    if (request.originalTransactionId !== null) {
      reservedByPayment.set(
        request.originalTransactionId,
        (reservedByPayment.get(request.originalTransactionId) ?? 0) + money(request.amount),
      );
    }
  }
  res.json(rows.map((row) => {
    const refunded = refundedByPayment.get(row.id) ?? 0;
    const pending = reservedByPayment.get(row.id) ?? 0;
    return withNumericValues({
      ...row,
      refundableAmount: row.transactionType === "payment"
        ? Math.max(0, roundMoney(money(row.amount) - refunded - pending))
        : 0,
      pendingRefundAmount: pending,
    });
  }));
});

router.get("/operations/refund-requests", async (req, res): Promise<void> => {
  const parsed = ListOperationRefundRequestsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!Number.isSafeInteger(parsed.data.limit) || !Number.isSafeInteger(parsed.data.offset)) {
    res.status(400).json({ error: "Số bản ghi hoặc vị trí trang không hợp lệ." });
    return;
  }
  if (!parsed.data.branchId && !isPlatformAdmin(res)) {
    res.status(403).json({ error: "Cần chọn chi nhánh trong phạm vi được cấp quyền." });
    return;
  }
  const requestedFrom = parsed.data.requestedFrom
    ? parseBusinessDate(parsed.data.requestedFrom)
    : null;
  const requestedTo = parsed.data.requestedTo
    ? parseBusinessDate(parsed.data.requestedTo)
    : null;
  if (
    (parsed.data.requestedFrom && !requestedFrom)
    || (parsed.data.requestedTo && !requestedTo)
    || (requestedFrom && requestedTo && requestedFrom.start > requestedTo.start)
  ) {
    res.status(400).json({ error: "Khoảng ngày gửi yêu cầu không hợp lệ." });
    return;
  }
  const filters = [
    eq(branchTransactionsTable.transactionType, "refund_request"),
  ];
  if (parsed.data.branchId) {
    filters.push(eq(branchTransactionsTable.branchId, parsed.data.branchId));
  }
  if (parsed.data.status) filters.push(eq(branchTransactionsTable.status, parsed.data.status));
  if (requestedFrom) filters.push(gte(branchTransactionsTable.createdAt, requestedFrom.start));
  if (requestedTo) filters.push(lt(branchTransactionsTable.createdAt, requestedTo.end));
  const search = parsed.data.q?.trim();
  if (search) {
    const originalTransaction = alias(branchTransactionsTable, "original_refund_transaction");
    const numericId = /^\d+$/.test(search) ? Number(search) : null;
    const matches = [
      ilike(branchTransactionsTable.publicId, `%${search}%`),
      exists(db.select({ id: originalTransaction.id }).from(originalTransaction).where(and(
        eq(originalTransaction.id, branchTransactionsTable.originalTransactionId),
        ilike(originalTransaction.publicId, `%${search}%`),
      ))),
      ...(numericId !== null && Number.isSafeInteger(numericId)
        ? [
          eq(branchTransactionsTable.id, numericId),
          eq(branchTransactionsTable.originalTransactionId, numericId),
        ]
        : []),
    ];
    filters.push(or(...matches)!);
  }
  const where = and(...filters);
  const [countRow] = await db.select({
    total: sql<number>`count(*)::int`,
  }).from(branchTransactionsTable).where(where);
  const rows = await db.select().from(branchTransactionsTable).where(where)
    .orderBy(desc(branchTransactionsTable.createdAt), desc(branchTransactionsTable.id))
    .limit(parsed.data.limit)
    .offset(parsed.data.offset);
  res.json(ListOperationRefundRequestsResponse.parse({
    items: await serializeRefundRequests(rows),
    total: Number(countRow?.total ?? 0),
    limit: parsed.data.limit,
    offset: parsed.data.offset,
  }));
});

router.post("/operations/transactions/:id/refund-requests", async (req, res): Promise<void> => {
  const params = CreateOperationRefundRequestParams.safeParse(req.params);
  const parsed = CreateOperationRefundRequestBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: !params.success ? params.error.message : (parsed as { success: false; error: { message: string } }).error.message });
    return;
  }
  const requesterId = actorId(res);
  if (!requesterId) {
    res.status(401).json({ error: "Không xác định được người gửi yêu cầu." });
    return;
  }
  const amount = roundMoney(parsed.data.amount);
  const reason = parsed.data.reason.trim();
  const key = `operation-refund-request:${parsed.data.idempotencyKey.trim()}`;
  const created = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${parsed.data.branchId}, 0)`);
    const [replayed] = await tx.select().from(branchTransactionsTable)
      .where(eq(branchTransactionsTable.idempotencyKey, key)).limit(1);
    if (replayed) {
      return replayed.branchId === parsed.data.branchId &&
        replayed.originalTransactionId === params.data.id &&
        money(replayed.amount) === amount &&
        replayed.reason === reason
        ? { id: replayed.id, replayed: true }
        : { error: "idempotency_conflict" as const };
    }
    const [original] = await tx.select().from(branchTransactionsTable)
      .where(eq(branchTransactionsTable.id, params.data.id)).for("update").limit(1);
    if (!original || original.branchId !== parsed.data.branchId) return { error: "not_found" as const };
    if (original.transactionType !== "payment" || !["cash", "qr", "wallet"].includes(original.paymentMethod)) {
      return { error: "not_refundable" as const };
    }
    const [refunds] = await tx.select({
      total: sql<string>`coalesce(sum(abs(${branchTransactionsTable.amount})), 0)`,
    }).from(branchTransactionsTable).where(and(
      eq(branchTransactionsTable.originalTransactionId, original.id),
      eq(branchTransactionsTable.transactionType, "refund"),
    ));
    const [reserved] = await tx.select({
      total: sql<string>`coalesce(sum(${branchTransactionsTable.amount}), 0)`,
    }).from(branchTransactionsTable).where(and(
      eq(branchTransactionsTable.originalTransactionId, original.id),
      eq(branchTransactionsTable.transactionType, "refund_request"),
      inArray(branchTransactionsTable.status, ["requested", "approved"]),
    ));
    const remaining = roundMoney(
      money(original.amount) - money(refunds?.total) - money(reserved?.total),
    );
    if (amount > remaining || remaining <= 0) return { error: "amount_exceeded" as const };
    const [request] = await tx.insert(branchTransactionsTable).values({
      publicId: `BRQ-${randomUUID().slice(0, 12).toUpperCase()}`,
      branchId: original.branchId,
      shiftId: null,
      visitId: original.visitId,
      orderId: original.orderId,
      customerId: original.customerId,
      originalTransactionId: original.id,
      transactionType: "refund_request",
      paymentMethod: original.paymentMethod,
      amount: amount.toFixed(2),
      status: "requested",
      idempotencyKey: key,
      actorId: requesterId,
      reason,
    }).returning();
    await writeRefundAudit(tx, res, original.branchId, "operation_refund_requested", String(request!.id), null, {
      status: "requested",
      amount,
      reason,
      originalTransactionId: original.id,
      requestedByName: userName(res),
    });
    return { id: request!.id, replayed: false };
  });
  if ("error" in created) {
    const error = created.error as "idempotency_conflict" | "not_found" | "not_refundable" | "amount_exceeded";
    const errors = {
      idempotency_conflict: { status: 409, message: "Mã yêu cầu đã được dùng cho nội dung khác." },
      not_found: { status: 404, message: "Không tìm thấy giao dịch trong chi nhánh được phép." },
      not_refundable: { status: 409, message: "Chỉ khoản thu tiền mặt, QR hoặc ví mới có thể đề nghị hoàn." },
      amount_exceeded: { status: 409, message: "Số tiền đề nghị vượt quá số dư còn được hoàn." },
    };
    res.status(errors[error].status).json({ error: errors[error].message });
    return;
  }
  const response = await loadRefundRequest(created.id, parsed.data.branchId);
  if (!response) {
    res.status(500).json({ error: "Không tải lại được yêu cầu hoàn tiền vừa tạo." });
    return;
  }
  res.status(created.replayed ? 200 : 201).json(response);
});

async function decideRefundRequest(
  id: number,
  branchId: number,
  decision: "approved" | "rejected",
  note: string | undefined,
  res: Response,
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${branchId}, 0)`);
    const [request] = await tx.select().from(branchTransactionsTable).where(and(
      eq(branchTransactionsTable.id, id),
      eq(branchTransactionsTable.branchId, branchId),
      eq(branchTransactionsTable.transactionType, "refund_request"),
    )).for("update").limit(1);
    if (!request) return { error: "not_found" as const };
    if (request.status !== "requested") return { error: "not_pending" as const };
    const [updated] = await tx.update(branchTransactionsTable).set({ status: decision })
      .where(eq(branchTransactionsTable.id, request.id)).returning();
    await writeRefundAudit(
      tx,
      res,
      branchId,
      decision === "approved" ? "operation_refund_approved" : "operation_refund_rejected",
      String(request.id),
      { status: request.status },
      { status: decision, note: note?.trim() || null },
    );
    return { id: updated!.id };
  });
}

router.post("/operations/refund-requests/:id/approve", async (req, res): Promise<void> => {
  const params = ApproveOperationRefundRequestParams.safeParse(req.params);
  const parsed = ApproveOperationRefundRequestBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: !params.success ? params.error.message : (parsed as { success: false; error: { message: string } }).error.message });
    return;
  }
  if (!isPlatformAdmin(res)) {
    res.status(403).json({ error: "Chỉ Super Admin được duyệt yêu cầu hoàn tiền." });
    return;
  }
  const result = await decideRefundRequest(params.data.id, parsed.data.branchId, "approved", parsed.data.note, res);
  if ("error" in result) {
    res.status(result.error === "not_found" ? 404 : 409).json({
      error: result.error === "not_found" ? "Không tìm thấy yêu cầu trong chi nhánh." : "Yêu cầu này đã được xử lý.",
    });
    return;
  }
  const response = await loadRefundRequest(result.id, parsed.data.branchId);
  res.json(response ? ApproveOperationRefundRequestResponse.parse(response) : { error: "Request not found." });
});

router.post("/operations/refund-requests/:id/reject", async (req, res): Promise<void> => {
  const params = RejectOperationRefundRequestParams.safeParse(req.params);
  const parsed = RejectOperationRefundRequestBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: !params.success ? params.error.message : (parsed as { success: false; error: { message: string } }).error.message });
    return;
  }
  if (!isPlatformAdmin(res)) {
    res.status(403).json({ error: "Chỉ Super Admin được từ chối yêu cầu hoàn tiền." });
    return;
  }
  const note = parsed.data.note?.trim();
  if (!note || note.length < 3) {
    res.status(400).json({ error: "Nhập lý do từ chối từ 3 ký tự trở lên." });
    return;
  }
  const result = await decideRefundRequest(params.data.id, parsed.data.branchId, "rejected", note, res);
  if ("error" in result) {
    res.status(result.error === "not_found" ? 404 : 409).json({
      error: result.error === "not_found" ? "Không tìm thấy yêu cầu trong chi nhánh." : "Yêu cầu này đã được xử lý.",
    });
    return;
  }
  const response = await loadRefundRequest(result.id, parsed.data.branchId);
  res.json(response ? RejectOperationRefundRequestResponse.parse(response) : { error: "Request not found." });
});

router.post("/operations/refund-requests/:id/process", async (req, res): Promise<void> => {
  const params = ProcessOperationRefundRequestParams.safeParse(req.params);
  const parsed = ProcessOperationRefundRequestBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: !params.success ? params.error.message : (parsed as { success: false; error: { message: string } }).error.message });
    return;
  }
  const access = res.locals.accessContext as AccessContext | undefined;
  const platformAdmin = access?.isPlatformAdmin === true;
  const canProcessFromStation = access?.permissions.includes("operations.write") === true &&
    access.roles.some((role) => role === "cashier" || role === "location_manager");
  if (!platformAdmin && !canProcessFromStation) {
    res.status(403).json({ error: "Chỉ thu ngân hoặc quản lý địa điểm được phân quyền mới có thể xử lý hoàn tiền." });
    return;
  }
  const processorId = actorId(res);
  if (!processorId) {
    res.status(401).json({ error: "Không xác định được người xử lý." });
    return;
  }
  const reference = parsed.data.manualReference.trim();
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${parsed.data.branchId}, 0)`);
    const [request] = await tx.select().from(branchTransactionsTable).where(and(
      eq(branchTransactionsTable.id, params.data.id),
      eq(branchTransactionsTable.branchId, parsed.data.branchId),
      eq(branchTransactionsTable.transactionType, "refund_request"),
    )).for("update").limit(1);
    if (!request) return { error: "not_found" as const };
    if (request.status === "processed" && request.reference === reference) {
      return { id: request.id, replayed: true };
    }
    if (request.status !== "approved" || !request.originalTransactionId) return { error: "not_approved" as const };
    let shiftId: number | null = null;
    if (!platformAdmin) {
      const [shift] = await tx.select({ id: operationShiftsTable.id }).from(operationShiftsTable).where(and(
        eq(operationShiftsTable.branchId, request.branchId),
        eq(operationShiftsTable.staffUserId, processorId),
        eq(operationShiftsTable.status, "open"),
      )).for("update").limit(1);
      if (!shift) return { error: "shift_required" as const };
      shiftId = shift.id;
    }
    const today = parseBusinessDate(currentBusinessDate());
    if (today) {
      const [closedSettlement] = await tx.select({ id: dailySettlementsTable.id }).from(dailySettlementsTable).where(and(
        eq(dailySettlementsTable.branchId, parsed.data.branchId),
        eq(dailySettlementsTable.businessDate, today.value),
      )).limit(1);
      if (closedSettlement) return { error: "day_closed" as const };
    }
    const [original] = await tx.select().from(branchTransactionsTable)
      .where(eq(branchTransactionsTable.id, request.originalTransactionId)).for("update").limit(1);
    if (!original || original.branchId !== request.branchId || original.transactionType !== "payment") {
      return { error: "original_missing" as const };
    }
    const [refunds] = await tx.select({
      total: sql<string>`coalesce(sum(abs(${branchTransactionsTable.amount})), 0)`,
    }).from(branchTransactionsTable).where(and(
      eq(branchTransactionsTable.originalTransactionId, original.id),
      eq(branchTransactionsTable.transactionType, "refund"),
    ));
    const [otherReservations] = await tx.select({
      total: sql<string>`coalesce(sum(${branchTransactionsTable.amount}), 0)`,
    }).from(branchTransactionsTable).where(and(
      eq(branchTransactionsTable.originalTransactionId, original.id),
      eq(branchTransactionsTable.transactionType, "refund_request"),
      inArray(branchTransactionsTable.status, ["requested", "approved"]),
      sql`${branchTransactionsTable.id} <> ${request.id}`,
    ));
    const totalRefunded = roundMoney(money(refunds?.total) + money(request.amount));
    const remaining = roundMoney(money(original.amount) - money(refunds?.total) - money(otherReservations?.total));
    if (money(request.amount) > remaining || remaining <= 0) return { error: "amount_exceeded" as const };

    let balanceAfter: string | null = null;
    if (original.paymentMethod === "wallet" && original.customerId) {
      const [customer] = await tx.select().from(usersTable)
        .where(eq(usersTable.id, original.customerId)).for("update").limit(1);
      if (!customer) return { error: "customer_missing" as const };
      balanceAfter = String(roundMoney(money(customer.walletBalance) + money(request.amount)));
      await tx.update(usersTable).set({ walletBalance: balanceAfter }).where(eq(usersTable.id, customer.id));
      await tx.insert(transactionsTable).values({
        userId: customer.id,
        type: "refund",
        amount: String(money(request.amount)),
        description: request.reason ?? "Hoàn tiền theo yêu cầu đã duyệt",
        actorId: processorId,
        idempotencyKey: `branch-refund-request-${request.id}`,
        balanceAfter,
      });
    }
    const [refund] = await tx.insert(branchTransactionsTable).values({
      publicId: `BT-${randomUUID().slice(0, 12).toUpperCase()}`,
      branchId: original.branchId,
      shiftId,
      visitId: original.visitId,
      orderId: original.orderId,
      customerId: original.customerId,
      originalTransactionId: original.id,
      transactionType: "refund",
      paymentMethod: original.paymentMethod,
      amount: String(-money(request.amount)),
      status: "recorded",
      idempotencyKey: `operation-refund-request-processed:${request.id}`,
      actorId: processorId,
      reason: request.reason,
      reference,
    }).returning();
    const fullyRefunded = totalRefunded >= money(original.amount);
    await tx.update(branchTransactionsTable).set({ status: fullyRefunded ? "refunded" : "partially_refunded" })
      .where(eq(branchTransactionsTable.id, original.id));
    if (original.orderId) {
      await tx.update(washOrdersTable).set({ paymentStatus: fullyRefunded ? "refunded" : "partially_refunded" })
        .where(eq(washOrdersTable.id, original.orderId));
    }
    await tx.update(branchTransactionsTable).set({ status: "processed", reference })
      .where(eq(branchTransactionsTable.id, request.id));
    await writeRefundAudit(
      tx,
      res,
      request.branchId,
      "operation_refund_processed",
      String(request.id),
      { status: "approved" },
      {
        status: "processed",
        manualReference: reference,
        refundTransactionId: refund!.id,
        processedByName: userName(res),
        shiftId,
      },
    );
    return { id: request.id, replayed: false, balanceAfter };
  });
  if ("error" in result) {
    const error = result.error as "not_found" | "not_approved" | "day_closed" | "original_missing" | "amount_exceeded" | "customer_missing" | "shift_required";
    const errors = {
      not_found: { status: 404, message: "Không tìm thấy yêu cầu trong chi nhánh." },
      not_approved: { status: 409, message: "Chỉ yêu cầu đã được duyệt mới được ghi nhận hoàn tiền." },
      shift_required: { status: 409, message: "Mở ca của bạn tại chi nhánh này trước khi xử lý hoàn tiền." },
      day_closed: { status: 409, message: "Ngày kinh doanh đã chốt, không thể ghi nhận thêm giao dịch." },
      original_missing: { status: 409, message: "Không còn giao dịch thu tiền gốc để đối chiếu." },
      amount_exceeded: { status: 409, message: "Số dư được hoàn đã thay đổi; cần rà soát lại yêu cầu." },
      customer_missing: { status: 409, message: "Không tìm thấy ví khách hàng để ghi nhận hoàn tiền." },
    };
    res.status(errors[error].status).json({ error: errors[error].message });
    return;
  }
  const response = await loadRefundRequest(result.id, parsed.data.branchId);
  if (!response) {
    res.status(500).json({ error: "Không tải lại được yêu cầu hoàn tiền." });
    return;
  }
  res.json(ProcessOperationRefundRequestResponse.parse(response));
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
  const access = res.locals.accessContext as AccessContext | undefined;
  const partnerRoles = ["partner_admin", "partner_manager", "organization_admin", "brand_manager"];
  if (!access?.isPlatformAdmin && access?.roles.some((role) => partnerRoles.includes(role))) {
    res.status(403).json({ error: "Đối tác cần gửi yêu cầu hoàn tiền để Super Admin duyệt." });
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
    const [reservedRequests] = await tx.select({
      total: sql<string>`coalesce(sum(${branchTransactionsTable.amount}), 0)`,
    }).from(branchTransactionsTable).where(and(
      eq(branchTransactionsTable.originalTransactionId, original.id),
      eq(branchTransactionsTable.transactionType, "refund_request"),
      inArray(branchTransactionsTable.status, ["requested", "approved"]),
    ));
    const remaining = roundMoney(
      money(original.amount) - money(existingRefunds?.total) - money(reservedRequests?.total),
    );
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
