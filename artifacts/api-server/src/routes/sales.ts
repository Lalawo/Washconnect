import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { Router, type IRouter, type Response } from "express";
import {
  ApproveRefundRequestBody,
  ApproveRefundRequestParams,
  CreateOrderPaymentBody,
  CreateOrderPaymentParams,
  CreateRefundRequestBody,
  CreateRefundRequestParams,
  CreateSalesOrderBody,
  ExportPaymentLedgerCsvQueryParams,
  GetSalesOrderParams,
  GetSalesOrderResponse,
  DownloadPaymentReceiptAttachmentParams,
  ListPaymentLedgerQueryParams,
  ListPaymentLedgerExportsResponse,
  ListPaymentLedgerResponse,
  ListSalesReceiptsQueryParams,
  ListSalesReceiptsResponse,
  ListSalesReviewAlertsResponse,
  ListSalesRefundsQueryParams,
  ListSalesRefundsResponse,
  ListSalesOrdersQueryParams,
  ListSalesOrdersResponse,
  ProcessRefundRequestBody,
  ProcessRefundRequestParams,
  RejectRefundRequestBody,
  RejectRefundRequestParams,
  RejectOrderPaymentBody,
  RejectOrderPaymentParams,
  RequestPaymentAttachmentUploadUrlBody,
  RequestPaymentAttachmentUploadUrlResponse,
  VerifyOrderPaymentBody,
  VerifyOrderPaymentParams,
  type ListPaymentLedgerParams,
} from "@workspace/api-zod";
import {
  branchTransactionsTable,
  auditLogsTable,
  commercialOrderLinesTable,
  commercialOrdersTable,
  customerPackageEntitlementsTable,
  dailySettlementsTable,
  db,
  loyaltyProgramsTable,
  locationsTable,
  operationShiftsTable,
  packageLedgerTable,
  paymentAllocationsTable,
  paymentLedgerTable,
  paymentReceiptAttachmentsTable,
  paymentReceiptsTable,
  refundRequestsTable,
  servicePackageBranchesTable,
  servicePackagesTable,
  usersTable,
  washServicesTable,
  branchesTable,
  appUsersTable,
} from "@workspace/db";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { issueCustomerPackage, lockIdempotencyKey, type PackageIssueInput } from "../lib/customer-packages";
import { requirePermission } from "../lib/access-control";
import type { DbTransaction } from "../lib/customer-packages";
import { ObjectNotFoundError, ObjectStorageService } from "../lib/objectStorage";

const router: IRouter = Router();
const readPlatform = requirePermission("customers.read", { platformOnly: true });
const writePlatform = requirePermission("customers.write", { platformOnly: true });
const objectStorage = new ObjectStorageService();
const maxReceiptAttachmentBytes = 10 * 1024 * 1024;
const receiptAttachmentContentTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const receiptAttachmentObjectPath = /^\/objects\/uploads\/[0-9a-f-]{8}-[0-9a-f-]{4}-[0-9a-f-]{4}-[0-9a-f-]{4}-[0-9a-f-]{12}$/i;
const positiveAmount = (value: string | number) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const cents = (value: string | number) => Math.round(Number(value) * 100);
const amountString = (value: number) => (value / 100).toFixed(2);
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

class SalesAbort extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function safeTransaction<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SalesAbort) return { error: error.code };
    throw error;
  }
}

function actorId(res: Response) {
  const user = res.locals.appUser as { id?: string } | undefined;
  return user?.id ?? null;
}

function publicId(prefix: string) {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

function safeAttachmentName(name: string) {
  return name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 200) || "payment-proof";
}

function attachmentDownloadUrl(receiptId: number, attachmentId: number) {
  return `/api/sales/payments/${receiptId}/attachments/${attachmentId}`;
}

async function receiptAttachmentViews(receiptId: number) {
  const rows = await db.select().from(paymentReceiptAttachmentsTable)
    .where(eq(paymentReceiptAttachmentsTable.paymentReceiptId, receiptId))
    .orderBy(asc(paymentReceiptAttachmentsTable.id));
  return rows.map((attachment) => ({
    id: attachment.id,
    name: attachment.originalName,
    contentType: attachment.contentType,
    size: attachment.size,
    downloadUrl: attachmentDownloadUrl(receiptId, attachment.id),
  }));
}

async function validateUploadedReceiptAttachment(
  attachment: { objectPath: string; name: string },
) {
  if (!receiptAttachmentObjectPath.test(attachment.objectPath)) return null;
  let objectFile;
  try {
    objectFile = await objectStorage.getObjectEntityFile(attachment.objectPath);
  } catch (error) {
    if (error instanceof ObjectNotFoundError) return null;
    throw error;
  }
  const [metadata] = await objectFile.getMetadata();
  const contentType = String(metadata.contentType ?? "");
  const size = Number(metadata.size);
  if (
    !receiptAttachmentContentTypes.has(contentType) ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > maxReceiptAttachmentBytes
  ) return null;
  return {
    objectPath: attachment.objectPath,
    originalName: safeAttachmentName(attachment.name),
    contentType,
    size,
  };
}

function currentBusinessDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const ledgerReceipt = alias(paymentReceiptsTable, "ledger_receipt");
const refundLedger = alias(refundRequestsTable, "ledger_refund");
const refundReceipt = alias(paymentReceiptsTable, "ledger_refund_receipt");
const ledgerActor = alias(appUsersTable, "ledger_actor");
const exportActor = alias(appUsersTable, "payment_export_actor");
const ledgerStatus = sql<string>`case
  when ${paymentLedgerTable.action} = 'receipt_recorded' then 'pending_verification'
  when ${paymentLedgerTable.action} = 'payment_verified' then 'verified'
  when ${paymentLedgerTable.action} = 'receipt_rejected' then 'rejected'
  when ${paymentLedgerTable.action} = 'refund_requested' then 'requested'
  when ${paymentLedgerTable.action} = 'refund_approved' then 'approved'
  when ${paymentLedgerTable.action} = 'refund_rejected' then 'rejected'
  when ${paymentLedgerTable.action} = 'refund_processed' then 'processed'
  else 'recorded'
end`;
const ledgerMethod = sql<string | null>`coalesce(${ledgerReceipt.paymentMethod}, ${refundReceipt.paymentMethod})`;
const ledgerReceiptPublicId = sql<string | null>`coalesce(${ledgerReceipt.publicId}, ${refundReceipt.publicId})`;
const ledgerActionLabels: Record<string, string> = {
  order_created: "Đã tạo đơn hàng",
  receipt_recorded: "Đã ghi nhận biên nhận",
  receipt_created: "Đã ghi nhận biên nhận",
  payment_receipt_created: "Đã ghi nhận biên nhận",
  payment_verified: "Đã xác minh thanh toán",
  receipt_verified: "Đã xác minh biên nhận",
  receipt_rejected: "Đã từ chối biên nhận",
  refund_requested: "Đã yêu cầu hoàn tiền",
  refund_approved: "Đã duyệt hoàn tiền",
  refund_rejected: "Đã từ chối hoàn tiền",
  refund_processed: "Đã xử lý hoàn tiền",
};
const ledgerStatusLabels: Record<string, string> = {
  recorded: "Đã ghi sổ",
  pending_verification: "Chờ xác minh",
  verified: "Đã xác minh",
  rejected: "Bị từ chối",
  requested: "Đã yêu cầu",
  approved: "Đã duyệt",
  processed: "Đã xử lý",
};
const ledgerMethodLabels: Record<string, string> = {
  cash: "Tiền mặt",
  qr: "Chuyển khoản qua mã QR",
  bank_transfer: "Chuyển khoản ngân hàng",
};

type PaymentLedgerFilters = Pick<
  ListPaymentLedgerParams,
  "fromDate" | "toDate" | "branchId" | "order" | "paymentMethod" | "status" | "actor"
>;

function paymentLedgerQuery(parsed: PaymentLedgerFilters) {
  const search = parsed.order?.trim();
  const actorSearch = parsed.actor?.trim();
  return [
    parsed.branchId ? eq(commercialOrdersTable.branchId, parsed.branchId) : undefined,
    search
      ? or(
        ilike(commercialOrdersTable.publicId, `%${search}%`),
        /^\d+$/.test(search) ? eq(commercialOrdersTable.id, Number(search)) : undefined,
      )
      : undefined,
    parsed.paymentMethod ? eq(ledgerMethod, parsed.paymentMethod) : undefined,
    parsed.status ? eq(ledgerStatus, parsed.status) : undefined,
    actorSearch
      ? or(
        ilike(ledgerActor.displayName, `%${actorSearch}%`),
        ilike(paymentLedgerTable.actorId, `%${actorSearch}%`),
      )
      : undefined,
    parsed.fromDate ? gte(paymentLedgerTable.createdAt, new Date(`${parsed.fromDate}T00:00:00+07:00`)) : undefined,
    parsed.toDate ? lte(paymentLedgerTable.createdAt, new Date(`${parsed.toDate}T23:59:59.999+07:00`)) : undefined,
  ].filter(Boolean);
}

function paymentLedgerRows(
  filters: ReturnType<typeof paymentLedgerQuery>,
  cursor?: { createdAt: Date; id: number },
  executor: Pick<DbTransaction, "select"> = db,
) {
  return executor.select({
    id: paymentLedgerTable.id,
    orderId: paymentLedgerTable.orderId,
    orderPublicId: commercialOrdersTable.publicId,
    branchId: commercialOrdersTable.branchId,
    branchName: branchesTable.name,
    customerName: usersTable.name,
    currency: commercialOrdersTable.currency,
    paymentReceiptId: paymentLedgerTable.paymentReceiptId,
    paymentReceiptPublicId: ledgerReceiptPublicId,
    refundRequestId: paymentLedgerTable.refundRequestId,
    action: paymentLedgerTable.action,
    status: ledgerStatus,
    amount: paymentLedgerTable.amount,
    paymentMethod: ledgerMethod,
    idempotencyKey: paymentLedgerTable.idempotencyKey,
    actorId: paymentLedgerTable.actorId,
    actorName: ledgerActor.displayName,
    details: paymentLedgerTable.details,
    createdAt: paymentLedgerTable.createdAt,
  }).from(paymentLedgerTable)
    .innerJoin(commercialOrdersTable, eq(paymentLedgerTable.orderId, commercialOrdersTable.id))
    .innerJoin(usersTable, eq(commercialOrdersTable.customerId, usersTable.id))
    .leftJoin(branchesTable, eq(commercialOrdersTable.branchId, branchesTable.id))
    .leftJoin(ledgerReceipt, eq(paymentLedgerTable.paymentReceiptId, ledgerReceipt.id))
    .leftJoin(refundLedger, eq(paymentLedgerTable.refundRequestId, refundLedger.id))
    .leftJoin(refundReceipt, eq(refundLedger.paymentReceiptId, refundReceipt.id))
    .leftJoin(ledgerActor, eq(paymentLedgerTable.actorId, sql<string>`${ledgerActor.id}::text`))
    .where(and(
      ...filters,
      ...(cursor
        ? [or(
          lt(paymentLedgerTable.createdAt, cursor.createdAt),
          and(
            eq(paymentLedgerTable.createdAt, cursor.createdAt),
            lt(paymentLedgerTable.id, cursor.id),
          ),
        )]
        : []),
    ))
    .orderBy(desc(paymentLedgerTable.createdAt), desc(paymentLedgerTable.id));
}

function isValidLedgerDateRange(fromDate?: string, toDate?: string) {
  const validDate = (value?: string) => {
    if (!value) return true;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  return validDate(fromDate) && validDate(toDate) && (!fromDate || !toDate || fromDate <= toDate);
}

function csvCell(value: string | number | null | undefined, protectSpreadsheetFormula = true) {
  let text = value == null ? "" : String(value);
  if (protectSpreadsheetFormula && /^[\s\u0000-\u001f]*[=+\-@]/u.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

function paymentLedgerCsvCell(value: string | number | null | undefined) {
  return csvCell(value);
}

function writeCsvChunk(res: Response, chunk: string): Promise<boolean> {
  if (res.destroyed) return Promise.resolve(false);
  if (res.write(chunk)) return Promise.resolve(true);

  return new Promise((resolve) => {
    const finish = () => {
      res.off("drain", onDrain);
      res.off("close", onClose);
      resolve(!res.destroyed);
    };
    const onDrain = () => finish();
    const onClose = () => finish();
    res.once("drain", onDrain);
    res.once("close", onClose);
  });
}

async function branchSettlementIsClosed(tx: DbTransaction, branchId: number) {
  const [closed] = await tx.select({ id: dailySettlementsTable.id }).from(dailySettlementsTable).where(and(
    eq(dailySettlementsTable.branchId, branchId),
    eq(dailySettlementsTable.businessDate, currentBusinessDate()),
    eq(dailySettlementsTable.status, "closed"),
  )).limit(1);
  return Boolean(closed);
}

async function orderDetail(orderId: number) {
  const [joined] = await db.select({
    order: commercialOrdersTable,
    customerName: usersTable.name,
    branchName: branchesTable.name,
    packageName: servicePackagesTable.packageName,
  }).from(commercialOrdersTable)
    .innerJoin(usersTable, eq(commercialOrdersTable.customerId, usersTable.id))
    .leftJoin(branchesTable, eq(commercialOrdersTable.branchId, branchesTable.id))
    .leftJoin(servicePackagesTable, eq(commercialOrdersTable.packageId, servicePackagesTable.id))
    .where(eq(commercialOrdersTable.id, orderId)).limit(1);
  if (!joined) return null;

  const [lines, payments, allocations, refunds, paymentLedger, pending] = await Promise.all([
    db.select().from(commercialOrderLinesTable).where(eq(commercialOrderLinesTable.orderId, orderId)).orderBy(asc(commercialOrderLinesTable.id)),
    db.select().from(paymentReceiptsTable).where(eq(paymentReceiptsTable.orderId, orderId)).orderBy(desc(paymentReceiptsTable.createdAt)),
    db.select().from(paymentAllocationsTable).where(eq(paymentAllocationsTable.orderId, orderId)).orderBy(asc(paymentAllocationsTable.id)),
    db.select().from(refundRequestsTable).where(eq(refundRequestsTable.orderId, orderId)).orderBy(desc(refundRequestsTable.requestedAt)),
    db.select().from(paymentLedgerTable).where(eq(paymentLedgerTable.orderId, orderId)).orderBy(desc(paymentLedgerTable.createdAt)),
    db.select({ id: paymentReceiptsTable.id }).from(paymentReceiptsTable).where(and(
      eq(paymentReceiptsTable.orderId, orderId),
      eq(paymentReceiptsTable.status, "pending_verification"),
    )).limit(1),
  ]);
  const attachmentRows = payments.length
    ? await db.select().from(paymentReceiptAttachmentsTable)
      .where(inArray(paymentReceiptAttachmentsTable.paymentReceiptId, payments.map((payment) => payment.id)))
      .orderBy(asc(paymentReceiptAttachmentsTable.id))
    : [];
  const attachmentsByReceipt = new Map<number, typeof attachmentRows>();
  for (const attachment of attachmentRows) {
    const rows = attachmentsByReceipt.get(attachment.paymentReceiptId) ?? [];
    rows.push(attachment);
    attachmentsByReceipt.set(attachment.paymentReceiptId, rows);
  }
  const order = joined.order;
  const detail = {
    id: order.id,
    publicId: order.publicId,
    orderType: order.orderType,
    status: order.status,
    customerId: order.customerId,
    customerName: joined.customerName,
    branchId: order.branchId,
    branchName: joined.branchName,
    packageId: order.packageId,
    packageName: joined.packageName,
    channel: order.channel,
    currency: order.currency,
    subtotal: positiveAmount(order.subtotal),
    discountAmount: positiveAmount(order.discountAmount),
    totalAmount: positiveAmount(order.totalAmount),
    paidAmount: positiveAmount(order.paidAmount),
    dueAmount: positiveAmount(order.dueAmount),
    refundedAmount: positiveAmount(order.refundedAmount),
    hasPendingPayment: pending.length > 0,
    packageEntitlementId: order.packageEntitlementId,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    termsSnapshot: order.termsSnapshot,
    lines: lines.map((line) => ({
      ...line,
      unitPrice: positiveAmount(line.unitPrice),
      discountAmount: positiveAmount(line.discountAmount),
      totalAmount: positiveAmount(line.totalAmount),
      paidAmount: positiveAmount(line.paidAmount),
      refundedAmount: positiveAmount(line.refundedAmount),
    })),
    payments: payments.map((payment) => ({
      ...payment,
      amount: positiveAmount(payment.amount),
      attachments: (attachmentsByReceipt.get(payment.id) ?? []).map((attachment) => ({
        id: attachment.id,
        name: attachment.originalName,
        contentType: attachment.contentType,
        size: attachment.size,
        downloadUrl: attachmentDownloadUrl(payment.id, attachment.id),
      })),
    })),
    allocations: allocations.map((allocation) => ({ ...allocation, amount: positiveAmount(allocation.amount) })),
    refunds: refunds.map((refund) => ({ ...refund, amount: positiveAmount(refund.amount) })),
    paymentLedger: paymentLedger.map((entry) => ({ ...entry, amount: positiveAmount(entry.amount) })),
  };
  return GetSalesOrderResponse.parse(detail);
}

async function recordPaymentLedger(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  input: {
    orderId: number;
    paymentReceiptId?: number | null;
    refundRequestId?: number | null;
    action: string;
    amount: string | number;
    idempotencyKey: string;
    actorId: string | null;
    details?: Record<string, unknown>;
  },
) {
  const [previous] = await tx.select({ id: paymentLedgerTable.id }).from(paymentLedgerTable)
    .where(eq(paymentLedgerTable.idempotencyKey, input.idempotencyKey)).limit(1);
  if (previous) return;
  await tx.insert(paymentLedgerTable).values({
    orderId: input.orderId,
    paymentReceiptId: input.paymentReceiptId ?? null,
    refundRequestId: input.refundRequestId ?? null,
    action: input.action,
    amount: String(input.amount),
    idempotencyKey: input.idempotencyKey,
    actorId: input.actorId,
    details: input.details ?? {},
  });
}

router.get("/orders", readPlatform, async (req, res): Promise<void> => {
  const parsed = ListSalesOrdersQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const filters = [
    parsed.data.status ? eq(commercialOrdersTable.status, parsed.data.status) : undefined,
    parsed.data.customerId ? eq(commercialOrdersTable.customerId, parsed.data.customerId) : undefined,
  ].filter(Boolean);
  const rows = await db.select({
    order: commercialOrdersTable,
    customerName: usersTable.name,
    branchName: branchesTable.name,
    packageName: servicePackagesTable.packageName,
  }).from(commercialOrdersTable)
    .innerJoin(usersTable, eq(commercialOrdersTable.customerId, usersTable.id))
    .leftJoin(branchesTable, eq(commercialOrdersTable.branchId, branchesTable.id))
    .leftJoin(servicePackagesTable, eq(commercialOrdersTable.packageId, servicePackagesTable.id))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(commercialOrdersTable.createdAt))
    .limit(200);
  const orderIds = rows.map(({ order }) => order.id);
  const pendingRows = orderIds.length
    ? await db.select({ orderId: paymentReceiptsTable.orderId }).from(paymentReceiptsTable).where(and(
      inArray(paymentReceiptsTable.orderId, orderIds),
      eq(paymentReceiptsTable.status, "pending_verification"),
    ))
    : [];
  const pendingIds = new Set(pendingRows.map(({ orderId }) => orderId));
  const response = rows.map(({ order, customerName, branchName, packageName }) => ({
    id: order.id,
    publicId: order.publicId,
    orderType: order.orderType,
    status: order.status,
    customerId: order.customerId,
    customerName,
    branchId: order.branchId,
    branchName,
    packageId: order.packageId,
    packageName,
    channel: order.channel,
    currency: order.currency,
    subtotal: positiveAmount(order.subtotal),
    discountAmount: positiveAmount(order.discountAmount),
    totalAmount: positiveAmount(order.totalAmount),
    paidAmount: positiveAmount(order.paidAmount),
    dueAmount: positiveAmount(order.dueAmount),
    refundedAmount: positiveAmount(order.refundedAmount),
    hasPendingPayment: pendingIds.has(order.id),
    packageEntitlementId: order.packageEntitlementId,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  }));
  res.json(ListSalesOrdersResponse.parse(response));
});

router.get("/review-alerts", readPlatform, async (_req, res): Promise<void> => {
  const [receiptCountRows, refundCountRows, receipts, refunds] = await Promise.all([
    db.select({ total: count() }).from(paymentReceiptsTable)
      .where(eq(paymentReceiptsTable.status, "pending_verification")),
    db.select({ total: count() }).from(refundRequestsTable)
      .where(eq(refundRequestsTable.status, "requested")),
    db.select({
      recordId: paymentReceiptsTable.id,
      publicId: paymentReceiptsTable.publicId,
      orderId: commercialOrdersTable.id,
      orderPublicId: commercialOrdersTable.publicId,
      customerName: usersTable.name,
      amount: paymentReceiptsTable.amount,
      currency: commercialOrdersTable.currency,
      createdAt: paymentReceiptsTable.createdAt,
    }).from(paymentReceiptsTable)
      .innerJoin(commercialOrdersTable, eq(paymentReceiptsTable.orderId, commercialOrdersTable.id))
      .innerJoin(usersTable, eq(commercialOrdersTable.customerId, usersTable.id))
      .where(eq(paymentReceiptsTable.status, "pending_verification"))
      .orderBy(desc(paymentReceiptsTable.createdAt), desc(paymentReceiptsTable.id))
      .limit(20),
    db.select({
      recordId: refundRequestsTable.id,
      publicId: refundRequestsTable.publicId,
      orderId: commercialOrdersTable.id,
      orderPublicId: commercialOrdersTable.publicId,
      customerName: usersTable.name,
      amount: refundRequestsTable.amount,
      currency: commercialOrdersTable.currency,
      createdAt: refundRequestsTable.requestedAt,
    }).from(refundRequestsTable)
      .innerJoin(commercialOrdersTable, eq(refundRequestsTable.orderId, commercialOrdersTable.id))
      .innerJoin(usersTable, eq(commercialOrdersTable.customerId, usersTable.id))
      .where(eq(refundRequestsTable.status, "requested"))
      .orderBy(desc(refundRequestsTable.requestedAt), desc(refundRequestsTable.id))
      .limit(20),
  ]);
  const items = [
    ...receipts.map((receipt) => ({
      ...receipt,
      kind: "receipt" as const,
      amount: positiveAmount(receipt.amount),
    })),
    ...refunds.map((refund) => ({
      ...refund,
      kind: "refund" as const,
      amount: positiveAmount(refund.amount),
    })),
  ].sort((first, second) =>
    second.createdAt.getTime() - first.createdAt.getTime() ||
    second.recordId - first.recordId,
  ).slice(0, 20);
  res.json(ListSalesReviewAlertsResponse.parse({
    receiptCount: Number(receiptCountRows[0]?.total ?? 0),
    refundCount: Number(refundCountRows[0]?.total ?? 0),
    items,
  }));
});

router.get("/receipts", readPlatform, async (req, res): Promise<void> => {
  const parsed = ListSalesReceiptsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const orderSearch = parsed.data.order?.trim();
  const filters = [
    parsed.data.status ? eq(paymentReceiptsTable.status, parsed.data.status) : undefined,
    parsed.data.branchId ? eq(commercialOrdersTable.branchId, parsed.data.branchId) : undefined,
    orderSearch
      ? or(
        ilike(commercialOrdersTable.publicId, `%${orderSearch}%`),
        /^\d+$/.test(orderSearch) ? eq(commercialOrdersTable.id, Number(orderSearch)) : undefined,
      )
      : undefined,
  ].filter(Boolean);
  const [countRow] = await db.select({ total: count() }).from(paymentReceiptsTable)
    .innerJoin(commercialOrdersTable, eq(paymentReceiptsTable.orderId, commercialOrdersTable.id))
    .where(filters.length ? and(...filters) : undefined);
  const rows = await db.select({
    id: paymentReceiptsTable.id,
    publicId: paymentReceiptsTable.publicId,
    orderId: paymentReceiptsTable.orderId,
    amount: paymentReceiptsTable.amount,
    paymentMethod: paymentReceiptsTable.paymentMethod,
    status: paymentReceiptsTable.status,
    reference: paymentReceiptsTable.reference,
    verificationNote: paymentReceiptsTable.verificationNote,
    idempotencyKey: paymentReceiptsTable.idempotencyKey,
    createdBy: paymentReceiptsTable.createdBy,
    verifiedBy: paymentReceiptsTable.verifiedBy,
    verifiedAt: paymentReceiptsTable.verifiedAt,
    createdAt: paymentReceiptsTable.createdAt,
    orderPublicId: commercialOrdersTable.publicId,
    branchId: commercialOrdersTable.branchId,
    branchName: branchesTable.name,
    customerName: usersTable.name,
    currency: commercialOrdersTable.currency,
  }).from(paymentReceiptsTable)
    .innerJoin(commercialOrdersTable, eq(paymentReceiptsTable.orderId, commercialOrdersTable.id))
    .innerJoin(usersTable, eq(commercialOrdersTable.customerId, usersTable.id))
    .leftJoin(branchesTable, eq(commercialOrdersTable.branchId, branchesTable.id))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(paymentReceiptsTable.createdAt), desc(paymentReceiptsTable.id))
    .limit(parsed.data.limit)
    .offset(parsed.data.offset);
  const receiptAttachmentRows = rows.length
    ? await db.select().from(paymentReceiptAttachmentsTable)
      .where(inArray(paymentReceiptAttachmentsTable.paymentReceiptId, rows.map((receipt) => receipt.id)))
      .orderBy(asc(paymentReceiptAttachmentsTable.id))
    : [];
  const attachmentsByReceipt = new Map<number, typeof receiptAttachmentRows>();
  for (const attachment of receiptAttachmentRows) {
    const receiptAttachments = attachmentsByReceipt.get(attachment.paymentReceiptId) ?? [];
    receiptAttachments.push(attachment);
    attachmentsByReceipt.set(attachment.paymentReceiptId, receiptAttachments);
  }
  res.json(ListSalesReceiptsResponse.parse({
    items: rows.map((row) => ({
      ...row,
      amount: positiveAmount(row.amount),
      attachments: (attachmentsByReceipt.get(row.id) ?? []).map((attachment) => ({
        id: attachment.id,
        name: attachment.originalName,
        contentType: attachment.contentType,
        size: attachment.size,
        downloadUrl: attachmentDownloadUrl(row.id, attachment.id),
      })),
    })),
    total: Number(countRow?.total ?? 0),
    limit: parsed.data.limit,
    offset: parsed.data.offset,
  }));
});

router.post("/payment-attachments/upload-url", writePlatform, async (req, res): Promise<void> => {
  const parsed = RequestPaymentAttachmentUploadUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const uploadURL = await objectStorage.getObjectEntityUploadURL();
    const objectPath = objectStorage.normalizeObjectEntityPath(uploadURL);
    res.json(RequestPaymentAttachmentUploadUrlResponse.parse({ uploadURL, objectPath }));
  } catch (error) {
    req.log.error({ err: error }, "Failed to create private receipt attachment upload URL");
    res.status(500).json({ error: "Không thể chuẩn bị tải lên chứng từ." });
  }
});

router.get("/refunds", readPlatform, async (req, res): Promise<void> => {
  const parsed = ListSalesRefundsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const orderSearch = parsed.data.order?.trim();
  const filters = [
    parsed.data.status ? eq(refundRequestsTable.status, parsed.data.status) : undefined,
    parsed.data.branchId ? eq(commercialOrdersTable.branchId, parsed.data.branchId) : undefined,
    orderSearch
      ? or(
        ilike(commercialOrdersTable.publicId, `%${orderSearch}%`),
        /^\d+$/.test(orderSearch) ? eq(commercialOrdersTable.id, Number(orderSearch)) : undefined,
      )
      : undefined,
  ].filter(Boolean);
  const [countRow] = await db.select({ total: count() }).from(refundRequestsTable)
    .innerJoin(commercialOrdersTable, eq(refundRequestsTable.orderId, commercialOrdersTable.id))
    .where(filters.length ? and(...filters) : undefined);
  const rows = await db.select({
    id: refundRequestsTable.id,
    publicId: refundRequestsTable.publicId,
    orderId: refundRequestsTable.orderId,
    paymentReceiptId: refundRequestsTable.paymentReceiptId,
    amount: refundRequestsTable.amount,
    status: refundRequestsTable.status,
    reason: refundRequestsTable.reason,
    decisionNote: refundRequestsTable.decisionNote,
    idempotencyKey: refundRequestsTable.idempotencyKey,
    requestedBy: refundRequestsTable.requestedBy,
    approvedBy: refundRequestsTable.approvedBy,
    processedBy: refundRequestsTable.processedBy,
    requestedAt: refundRequestsTable.requestedAt,
    approvedAt: refundRequestsTable.approvedAt,
    processedAt: refundRequestsTable.processedAt,
    orderPublicId: commercialOrdersTable.publicId,
    branchId: commercialOrdersTable.branchId,
    branchName: branchesTable.name,
    customerName: usersTable.name,
    currency: commercialOrdersTable.currency,
  }).from(refundRequestsTable)
    .innerJoin(commercialOrdersTable, eq(refundRequestsTable.orderId, commercialOrdersTable.id))
    .innerJoin(usersTable, eq(commercialOrdersTable.customerId, usersTable.id))
    .leftJoin(branchesTable, eq(commercialOrdersTable.branchId, branchesTable.id))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(refundRequestsTable.requestedAt), desc(refundRequestsTable.id))
    .limit(parsed.data.limit)
    .offset(parsed.data.offset);
  res.json(ListSalesRefundsResponse.parse({
    items: rows.map((row) => ({ ...row, amount: positiveAmount(row.amount) })),
    total: Number(countRow?.total ?? 0),
    limit: parsed.data.limit,
    offset: parsed.data.offset,
  }));
});

router.get("/ledger", readPlatform, async (req, res): Promise<void> => {
  const parsed = ListPaymentLedgerQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!isValidLedgerDateRange(parsed.data.fromDate, parsed.data.toDate)) {
    res.status(400).json({ error: "Dates must be valid calendar dates." });
    return;
  }
  if (parsed.data.fromDate && parsed.data.toDate && parsed.data.fromDate > parsed.data.toDate) {
    res.status(400).json({ error: "fromDate must be on or before toDate." });
    return;
  }
  const filters = paymentLedgerQuery(parsed.data);
  const [countRow] = await db.select({ total: count() }).from(paymentLedgerTable)
    .innerJoin(commercialOrdersTable, eq(paymentLedgerTable.orderId, commercialOrdersTable.id))
    .innerJoin(usersTable, eq(commercialOrdersTable.customerId, usersTable.id))
    .leftJoin(branchesTable, eq(commercialOrdersTable.branchId, branchesTable.id))
    .leftJoin(ledgerReceipt, eq(paymentLedgerTable.paymentReceiptId, ledgerReceipt.id))
    .leftJoin(refundLedger, eq(paymentLedgerTable.refundRequestId, refundLedger.id))
    .leftJoin(refundReceipt, eq(refundLedger.paymentReceiptId, refundReceipt.id))
    .leftJoin(ledgerActor, eq(paymentLedgerTable.actorId, sql<string>`${ledgerActor.id}::text`))
    .where(filters.length ? and(...filters) : undefined);
  const rows = await paymentLedgerRows(filters).limit(parsed.data.limit).offset(parsed.data.offset);
  res.json(ListPaymentLedgerResponse.parse({
    items: rows.map((row) => ({ ...row, amount: positiveAmount(row.amount) })),
    total: Number(countRow?.total ?? 0),
    limit: parsed.data.limit,
    offset: parsed.data.offset,
  }));
});

router.get("/ledger/exports", readPlatform, async (_req, res): Promise<void> => {
  const rows = await db.select({
    id: auditLogsTable.id,
    actorId: auditLogsTable.userId,
    actorName: exportActor.displayName,
    filters: auditLogsTable.afterData,
    createdAt: auditLogsTable.createdAt,
  }).from(auditLogsTable)
    .leftJoin(exportActor, eq(auditLogsTable.userId, exportActor.id))
    .where(and(
      eq(auditLogsTable.module, "sales"),
      eq(auditLogsTable.entityType, "payment_ledger_csv"),
      eq(auditLogsTable.action, "exported"),
    ))
    .orderBy(desc(auditLogsTable.createdAt), desc(auditLogsTable.id))
    .limit(50);

  res.json(ListPaymentLedgerExportsResponse.parse(rows.map((row) => ({
    id: row.id,
    actorId: row.filters?.actor && typeof row.filters.actor === "object" &&
      typeof (row.filters.actor as Record<string, unknown>).id === "string"
      ? (row.filters.actor as Record<string, string>).id
      : row.actorId,
    actorName: row.filters?.actor && typeof row.filters.actor === "object" &&
      typeof (row.filters.actor as Record<string, unknown>).name === "string"
      ? (row.filters.actor as Record<string, string>).name
      : row.actorName,
    filters: row.filters?.filters && typeof row.filters.filters === "object" && !Array.isArray(row.filters.filters)
      ? row.filters.filters
      : {},
    createdAt: row.createdAt,
  }))));
});

router.get("/ledger/export", readPlatform, async (req, res): Promise<void> => {
  const parsed = ExportPaymentLedgerCsvQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!isValidLedgerDateRange(parsed.data.fromDate, parsed.data.toDate)) {
    res.status(400).json({ error: "Dates must be valid and fromDate must be on or before toDate." });
    return;
  }
  const requestedBy = actorId(res);
  if (!requestedBy) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  const requester = res.locals.appUser as { displayName?: string };
  await db.insert(auditLogsTable).values({
    userId: requestedBy,
    portalType: "super_admin",
    action: "exported",
    module: "sales",
    entityType: "payment_ledger_csv",
    entityId: randomUUID(),
    afterData: {
      filters: parsed.data,
      actor: { id: requestedBy, name: requester.displayName ?? "" },
    },
  });

  const header = [
    "Thời gian giao dịch",
    "Đơn hàng",
    "Cơ sở",
    "Hành động",
    "Số tiền",
    "Tiền tệ",
    "Phương thức",
    "Trạng thái",
    "Người thao tác",
  ];
  const filename = `washconnect-payment-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
  const filters = paymentLedgerQuery(parsed.data);
  const batchSize = 500;
  let cursor: { createdAt: Date; id: number } | undefined;

  res.status(200).set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store",
  });

  try {
    const headerLine = header.map((value) => paymentLedgerCsvCell(value)).join(",");
    if (!(await writeCsvChunk(res, `\uFEFF${headerLine}`))) return;

    // Hold one read-only PostgreSQL snapshot across every batch. Ledger entries
    // and joined receipt/order/actor data changed after the first read must not
    // alter or appear in this download.
    await db.transaction(async (tx) => {
      while (!res.destroyed) {
        const rows = await paymentLedgerRows(filters, cursor, tx).limit(batchSize);
        if (rows.length === 0) break;

        for (const row of rows) {
          const record = [
            row.createdAt.toISOString(),
            row.orderPublicId,
            row.branchName ?? "Toàn mạng lưới",
            ledgerActionLabels[row.action] ?? row.action,
            positiveAmount(row.amount).toFixed(2),
            row.currency,
            row.paymentMethod ? ledgerMethodLabels[row.paymentMethod] ?? row.paymentMethod : "",
            ledgerStatusLabels[row.status] ?? row.status,
            row.actorName && row.actorId
              ? `${row.actorName} (${row.actorId})`
              : row.actorName ?? row.actorId ?? "Không rõ",
          ];
          const line = record.map((value) => paymentLedgerCsvCell(value)).join(",");
          if (!(await writeCsvChunk(res, `\r\n${line}`))) return;
        }

        const lastRow = rows[rows.length - 1]!;
        cursor = { createdAt: lastRow.createdAt, id: lastRow.id };
        if (rows.length < batchSize) break;
      }
    }, { isolationLevel: "repeatable read", accessMode: "read only" });

    if (!res.destroyed) res.end();
  } catch (error) {
    if (res.headersSent) {
      res.destroy(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    throw error;
  }
});

router.post("/orders", writePlatform, async (req, res): Promise<void> => {
  const parsed = CreateSalesOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const input = parsed.data;
  const requestSnapshot = {
    orderType: input.orderType,
    customerId: input.customerId,
    branchId: input.branchId,
    packageId: input.packageId,
    serviceLines: input.serviceLines,
    discountAmount: positiveAmount(input.discountAmount),
    discountReason: input.discountReason.trim(),
    channel: input.channel,
  };
  const result = await db.transaction(async (tx) => {
    await lockIdempotencyKey(tx, `sales-order:${input.idempotencyKey}`);
    const [existing] = await tx.select().from(commercialOrdersTable)
      .where(eq(commercialOrdersTable.idempotencyKey, input.idempotencyKey)).limit(1);
    if (existing) {
      return stableStringify(existing.termsSnapshot.request) === stableStringify(requestSnapshot)
        ? { orderId: existing.id, replayed: true }
        : { error: "idempotency_conflict" as const };
    }
    const [customer] = await tx.select({
      id: usersTable.id,
      name: usersTable.name,
      customerType: usersTable.customerType,
      membershipTier: usersTable.membershipTier,
      role: usersTable.role,
    }).from(usersTable).where(eq(usersTable.id, input.customerId)).limit(1);
    if (!customer || customer.role !== "customer") return { error: "customer" as const };
    if (input.branchId !== null) {
      const [branch] = await tx.select({ id: branchesTable.id }).from(branchesTable)
        .where(eq(branchesTable.id, input.branchId)).limit(1);
      if (!branch) return { error: "branch" as const };
    }

    const orderLines: Array<{
      lineType: "package" | "service";
      packageId: number | null;
      serviceCode: string | null;
      title: string;
      quantity: number;
      unitPrice: number;
      snapshot: Record<string, unknown>;
    }> = [];
    let orderPackageId: number | null = null;
    let termsSnapshot: Record<string, unknown> = { request: requestSnapshot };

    if (input.orderType === "package") {
      if (!input.packageId || input.serviceLines.length) return { error: "product" as const };
      const [servicePackage] = await tx.select().from(servicePackagesTable)
        .where(eq(servicePackagesTable.id, input.packageId)).for("update").limit(1);
      if (!servicePackage || servicePackage.status !== "active") return { error: "package" as const };
      const branchRows = await tx.select({ branchId: servicePackageBranchesTable.branchId })
        .from(servicePackageBranchesTable).where(eq(servicePackageBranchesTable.packageId, servicePackage.id));
      const packageBranchIds = branchRows.map(({ branchId }) => branchId);
      if (input.branchId !== null && packageBranchIds.length && !packageBranchIds.includes(input.branchId)) {
        return { error: "scope" as const };
      }
      if (!servicePackage.targetAudience.some((audience) => audience === customer.customerType || audience === "member" && customer.membershipTier !== "none")) {
        return { error: "audience" as const };
      }
      if (!servicePackage.salesChannels.includes(input.channel)) return { error: "channel" as const };
      let programSnapshot: Record<string, unknown> | null = null;
      if (servicePackage.programId) {
        const [program] = await tx.select().from(loyaltyProgramsTable)
          .where(eq(loyaltyProgramsTable.id, servicePackage.programId)).for("update").limit(1);
        const now = new Date();
        if (
          !program ||
          program.status !== "active" ||
          (program.startsAt && program.startsAt > now) ||
          (program.endsAt && program.endsAt <= now)
        ) return { error: "program" as const };
        if (!program.targetAudience.some((audience) => audience === customer.customerType || audience === "member" && customer.membershipTier !== "none")) {
          return { error: "audience" as const };
        }
        if (!program.salesChannels.includes(input.channel)) return { error: "channel" as const };
        if (input.branchId !== null && program.branchIds.length && !program.branchIds.includes(input.branchId)) {
          return { error: "scope" as const };
        }
        if (!servicePackage.coveredVehicleTypes.every((vehicleType) => program.coveredVehicleTypes.includes(vehicleType))) {
          return { error: "vehicle_scope" as const };
        }
        if (program.serviceCodes.length && !servicePackage.benefits.some((benefit) =>
          benefit.serviceCode !== null && program.serviceCodes.includes(benefit.serviceCode),
        )) {
          return { error: "service_scope" as const };
        }
        if (program.partnerIds.length) {
          if (input.branchId === null) return { error: "scope" as const };
          const linkedPartners = await tx.select({ partnerId: locationsTable.partnerId })
            .from(locationsTable).where(and(
              eq(locationsTable.legacyBranchId, input.branchId),
              eq(locationsTable.status, "active"),
            ));
          const allowedPartnerIds = new Set(program.partnerIds);
          if (!linkedPartners.some(({ partnerId }) => partnerId !== null && allowedPartnerIds.has(partnerId))) {
            return { error: "scope" as const };
          }
        }
        programSnapshot = {
          id: program.id,
          version: program.version,
          programCode: program.programCode,
          programName: program.programName,
          programType: program.programType,
          conditions: program.conditions,
          targetAudience: program.targetAudience,
          coveredVehicleTypes: program.coveredVehicleTypes,
          serviceCodes: program.serviceCodes,
          branchIds: program.branchIds,
          salesChannels: program.salesChannels,
        };
      }
      const packageSnapshot = {
        id: servicePackage.id,
        packageCode: servicePackage.packageCode,
        packageName: servicePackage.packageName,
        commerceType: servicePackage.commerceType,
        description: servicePackage.description,
        price: positiveAmount(servicePackage.price),
        includedUses: servicePackage.includedUses,
        validDays: servicePackage.validDays,
        coveredVehicleTypes: servicePackage.coveredVehicleTypes,
        coveredModes: servicePackage.coveredModes,
        branchIds: packageBranchIds,
        targetAudience: servicePackage.targetAudience,
        salesChannels: servicePackage.salesChannels,
        benefits: servicePackage.benefits,
        programSnapshot,
      };
      if (!packageSnapshot.includedUses || !packageSnapshot.benefits.length && servicePackage.commerceType !== "wash_uses") {
        return { error: "benefits" as const };
      }
      orderPackageId = servicePackage.id;
      orderLines.push({
        lineType: "package",
        packageId: servicePackage.id,
        serviceCode: null,
        title: servicePackage.packageName,
        quantity: 1,
        unitPrice: positiveAmount(servicePackage.price),
        snapshot: { packageSnapshot },
      });
      termsSnapshot = { ...termsSnapshot, packageSnapshot };
    } else {
      if (input.packageId || !input.serviceLines.length || input.branchId === null) return { error: "product" as const };
      const serviceCodes = input.serviceLines.map((line) => line.serviceCode);
      if (new Set(serviceCodes).size !== serviceCodes.length) return { error: "product" as const };
      const services = await tx.select().from(washServicesTable).where(and(
        inArray(washServicesTable.code, serviceCodes),
        or(isNull(washServicesTable.branchId), eq(washServicesTable.branchId, input.branchId)),
        eq(washServicesTable.isActive, true),
      ));
      const serviceByCode = new Map<string, typeof services[number]>();
      for (const service of services) {
        const previous = serviceByCode.get(service.code);
        if (!previous || service.branchId === input.branchId) serviceByCode.set(service.code, service);
      }
      for (const line of input.serviceLines) {
        const service = serviceByCode.get(line.serviceCode);
        if (!service) return { error: "service" as const };
        orderLines.push({
          lineType: "service",
          packageId: null,
          serviceCode: service.code,
          title: service.name,
          quantity: line.quantity,
          unitPrice: positiveAmount(service.price),
          snapshot: {
            serviceCode: service.code,
            serviceName: service.name,
            description: service.description,
            price: positiveAmount(service.price),
            vehicleTypes: service.vehicleTypes,
            modes: service.modes,
            pricingRules: service.pricingRules,
            branchId: service.branchId,
          },
        });
      }
    }

    const subtotalCents = orderLines.reduce((sum, line) => sum + cents(line.unitPrice) * line.quantity, 0);
    const discountCents = cents(input.discountAmount);
    if (subtotalCents < 1 || discountCents > subtotalCents || (discountCents > 0 && !input.discountReason.trim())) {
      return { error: "discount" as const };
    }
    let remainingDiscount = discountCents;
    const preparedLines = orderLines.map((line, index) => {
      const rawCents = cents(line.unitPrice) * line.quantity;
      const lineDiscount = index === orderLines.length - 1
        ? remainingDiscount
        : Math.min(remainingDiscount, Math.round(discountCents * rawCents / subtotalCents));
      remainingDiscount -= lineDiscount;
      const totalCents = rawCents - lineDiscount;
      return {
        ...line,
        discountAmount: amountString(lineDiscount),
        totalAmount: amountString(totalCents),
      };
    });
    const totalCents = subtotalCents - discountCents;
    if (totalCents < 1) return { error: "discount" as const };
    termsSnapshot = {
      ...termsSnapshot,
      customerSnapshot: { id: customer.id, name: customer.name, customerType: customer.customerType },
      discountReason: input.discountReason.trim(),
      currency: "VND",
      createdAt: new Date().toISOString(),
    };
    const [order] = await tx.insert(commercialOrdersTable).values({
      publicId: publicId("SO"),
      orderType: input.orderType,
      status: "pending_payment",
      customerId: customer.id,
      branchId: input.branchId,
      packageId: orderPackageId,
      channel: input.channel,
      currency: "VND",
      subtotal: amountString(subtotalCents),
      discountAmount: amountString(discountCents),
      totalAmount: amountString(totalCents),
      paidAmount: "0.00",
      dueAmount: amountString(totalCents),
      termsSnapshot,
      idempotencyKey: input.idempotencyKey,
      createdBy: actorId(res),
    }).returning();
    const insertedLines = await tx.insert(commercialOrderLinesTable).values(preparedLines.map((line) => ({
      orderId: order!.id,
      lineType: line.lineType,
      packageId: line.packageId,
      serviceCode: line.serviceCode,
      title: line.title,
      quantity: line.quantity,
      unitPrice: line.unitPrice.toFixed(2),
      discountAmount: line.discountAmount,
      totalAmount: line.totalAmount,
      snapshot: line.snapshot,
    }))).returning();
    await recordPaymentLedger(tx, {
      orderId: order!.id,
      action: "order_created",
      amount: amountString(totalCents),
      idempotencyKey: `sales-order:${order!.id}:created`,
      actorId: actorId(res),
      details: {
        orderType: input.orderType,
        lineCount: insertedLines.length,
        discountReason: input.discountReason.trim(),
      },
    });
    return { orderId: order!.id, replayed: false };
  });
  if ("error" in result) {
    const messages: Record<string, string> = {
      idempotency_conflict: "Khóa yêu cầu đã được dùng cho nội dung đơn khác.",
      customer: "Không tìm thấy khách hàng đang hoạt động.",
      branch: "Không tìm thấy trạm rửa.",
      product: "Danh sách sản phẩm không hợp lệ.",
      package: "Gói không hoạt động hoặc không tồn tại.",
      scope: "Sản phẩm không áp dụng tại trạm đã chọn.",
      vehicle_scope: "Loại xe của gói nằm ngoài phạm vi chương trình.",
      service_scope: "Quyền lợi dịch vụ của gói không khớp phạm vi chương trình.",
      audience: "Khách hàng không thuộc nhóm áp dụng.",
      channel: "Kênh bán không được chương trình hoặc gói cho phép.",
      program: "Chương trình chưa được phê duyệt và công bố hoặc đã hết hiệu lực.",
      benefits: "Gói chưa có quyền lợi có thể cấp.",
      service: "Một hoặc nhiều dịch vụ không hoạt động tại trạm này.",
      discount: "Chiết khấu vượt giá trị đơn hoặc thiếu lý do.",
    };
    const errorCode = result.error ?? "";
    res.status(errorCode === "customer" || errorCode === "branch" ? 404 : 409).json({ error: messages[errorCode] ?? "Không thể tạo đơn hàng." });
    return;
  }
  const detail = await orderDetail(result.orderId);
  if (!detail) {
    res.status(500).json({ error: "Không thể tải lại đơn vừa tạo." });
    return;
  }
  res.status(result.replayed ? 200 : 201).json(detail);
});

router.get("/orders/:id", readPlatform, async (req, res): Promise<void> => {
  const params = GetSalesOrderParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const detail = await orderDetail(params.data.id);
  if (!detail) {
    res.status(404).json({ error: "Không tìm thấy đơn hàng." });
    return;
  }
  res.json(detail);
});

router.post("/orders/:id/payments", writePlatform, async (req, res): Promise<void> => {
  const params = CreateOrderPaymentParams.safeParse(req.params);
  const parsed = CreateOrderPaymentBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const requestedAttachments = parsed.data.attachments ?? [];
  if (new Set(requestedAttachments.map((attachment) => attachment.objectPath)).size !== requestedAttachments.length) {
    res.status(400).json({ error: "Không thể đính kèm cùng một tệp nhiều lần." });
    return;
  }
  let validatedAttachments: Array<{
    objectPath: string;
    originalName: string;
    contentType: string;
    size: number;
  }>;
  try {
    const verified = await Promise.all(requestedAttachments.map(validateUploadedReceiptAttachment));
    if (verified.some((attachment) => attachment === null)) {
      res.status(400).json({ error: "Tệp đính kèm không tồn tại hoặc không thuộc loại được hỗ trợ." });
      return;
    }
    validatedAttachments = verified.filter(
      (attachment): attachment is NonNullable<typeof attachment> => attachment !== null,
    );
  } catch (error) {
    req.log.error({ err: error }, "Failed to inspect uploaded receipt evidence");
    res.status(500).json({ error: "Không thể kiểm tra tệp đính kèm." });
    return;
  }
  const result = await db.transaction(async (tx) => {
    await lockIdempotencyKey(tx, `payment-receipt:${parsed.data.idempotencyKey}`);
    const [existing] = await tx.select().from(paymentReceiptsTable)
      .where(eq(paymentReceiptsTable.idempotencyKey, parsed.data.idempotencyKey)).limit(1);
    if (existing) {
      const existingAttachments = await tx.select({
        objectPath: paymentReceiptAttachmentsTable.objectPath,
        originalName: paymentReceiptAttachmentsTable.originalName,
      }).from(paymentReceiptAttachmentsTable)
        .where(eq(paymentReceiptAttachmentsTable.paymentReceiptId, existing.id));
      const same = existing.orderId === params.data.id &&
        cents(existing.amount) === cents(parsed.data.amount) &&
        existing.paymentMethod === parsed.data.paymentMethod &&
        (existing.reference ?? "") === parsed.data.reference.trim() &&
        existingAttachments.length === validatedAttachments.length &&
        validatedAttachments.every((attachment) => existingAttachments.some((saved) =>
          saved.objectPath === attachment.objectPath && saved.originalName === attachment.originalName,
        ));
      return same ? { payment: existing, replayed: true } : { error: "idempotency_conflict" as const };
    }
    const [order] = await tx.select().from(commercialOrdersTable)
      .where(eq(commercialOrdersTable.id, params.data.id)).for("update").limit(1);
    if (!order) return { error: "not_found" as const };
    if (["cancelled", "refunded", "refund_pending"].includes(order.status) || Number(order.dueAmount) <= 0) {
      return { error: "not_payable" as const };
    }
    const pendingRows = await tx.select({ amount: paymentReceiptsTable.amount }).from(paymentReceiptsTable).where(and(
      eq(paymentReceiptsTable.orderId, order.id),
      eq(paymentReceiptsTable.status, "pending_verification"),
    ));
    const reservedCents = pendingRows.reduce((sum, payment) => sum + cents(payment.amount), 0);
    const dueCents = cents(order.dueAmount);
    const amountCents = cents(parsed.data.amount);
    if (amountCents > dueCents - reservedCents) return { error: "amount_exceeded" as const };
    const [payment] = await tx.insert(paymentReceiptsTable).values({
      publicId: publicId("PMT"),
      orderId: order.id,
      amount: amountString(amountCents),
      paymentMethod: parsed.data.paymentMethod,
      status: "pending_verification",
      reference: parsed.data.reference.trim() || null,
      idempotencyKey: parsed.data.idempotencyKey,
      createdBy: actorId(res),
    }).returning();
    if (validatedAttachments.length > 0) {
      await tx.insert(paymentReceiptAttachmentsTable).values(validatedAttachments.map((attachment) => ({
        ...attachment,
        paymentReceiptId: payment!.id,
        uploadedBy: actorId(res),
      })));
    }
    await recordPaymentLedger(tx, {
      orderId: order.id,
      paymentReceiptId: payment!.id,
      action: "receipt_recorded",
      amount: amountString(amountCents),
      idempotencyKey: `payment-receipt:${payment!.id}:created`,
      actorId: actorId(res),
      details: { paymentMethod: parsed.data.paymentMethod, reference: parsed.data.reference.trim() },
    });
    return { payment: payment!, replayed: false };
  });
  if ("error" in result) {
    const messages: Record<string, string> = {
      idempotency_conflict: "Khóa yêu cầu đã được dùng cho biên nhận khác.",
      not_found: "Không tìm thấy đơn hàng.",
      not_payable: "Đơn không còn số dư cần thu.",
      amount_exceeded: "Tổng biên nhận đang chờ hoặc đã xác minh vượt số dư còn phải thu.",
    };
    const errorCode = result.error ?? "";
    res.status(errorCode === "not_found" ? 404 : 409).json({ error: messages[errorCode] ?? "Không thể ghi nhận biên nhận." });
    return;
  }
  const payment = result.payment;
  res.status(result.replayed ? 200 : 201).json({
    ...payment,
    amount: positiveAmount(payment.amount),
    attachments: await receiptAttachmentViews(payment.id),
  });
});

router.get("/payments/:id/attachments/:attachmentId", readPlatform, async (req, res): Promise<void> => {
  const params = DownloadPaymentReceiptAttachmentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [attachment] = await db.select().from(paymentReceiptAttachmentsTable).where(and(
    eq(paymentReceiptAttachmentsTable.id, params.data.attachmentId),
    eq(paymentReceiptAttachmentsTable.paymentReceiptId, params.data.id),
  )).limit(1);
  if (!attachment) {
    res.status(404).json({ error: "Không tìm thấy tệp chứng từ." });
    return;
  }
  try {
    const objectFile = await objectStorage.getObjectEntityFile(attachment.objectPath);
    const response = await objectStorage.downloadObject(objectFile, 0);
    res.status(response.status);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    const encodedName = encodeURIComponent(attachment.originalName).replace(/['()*]/g, (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    res.setHeader("Content-Type", attachment.contentType);
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodedName}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "sandbox");
    if (response.body) {
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>).pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Không tìm thấy tệp chứng từ." });
      return;
    }
    req.log.error({ err: error, attachmentId: attachment.id }, "Failed to serve private receipt evidence");
    res.status(500).json({ error: "Không thể mở tệp chứng từ." });
  }
});

router.post("/payments/:id/verify", writePlatform, async (req, res): Promise<void> => {
  const params = VerifyOrderPaymentParams.safeParse(req.params);
  const parsed = VerifyOrderPaymentBody.safeParse(req.body ?? {});
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const result = await safeTransaction(() => db.transaction(async (tx) => {
    const [payment] = await tx.select().from(paymentReceiptsTable)
      .where(eq(paymentReceiptsTable.id, params.data.id)).for("update").limit(1);
    if (!payment) return { error: "not_found" as const };
    const [order] = await tx.select().from(commercialOrdersTable)
      .where(eq(commercialOrdersTable.id, payment.orderId)).for("update").limit(1);
    if (!order) return { error: "not_found" as const };
    if (payment.status === "verified") return { orderId: order.id, replayed: true };
    if (payment.status !== "pending_verification") return { error: "not_pending" as const };
    if (cents(payment.amount) > cents(order.dueAmount)) return { error: "amount_exceeded" as const };
    let shiftId: number | null = null;
    if (order.branchId !== null) {
      if (await branchSettlementIsClosed(tx, order.branchId)) return { error: "day_closed" as const };
      const [shift] = await tx.select({ id: operationShiftsTable.id }).from(operationShiftsTable).where(and(
        eq(operationShiftsTable.branchId, order.branchId),
        eq(operationShiftsTable.staffUserId, actorId(res) ?? ""),
        eq(operationShiftsTable.status, "open"),
      )).limit(1);
      if (payment.paymentMethod === "cash" && !shift) return { error: "shift_required" as const };
      shiftId = shift?.id ?? null;
    }

    const lines = await tx.select().from(commercialOrderLinesTable)
      .where(eq(commercialOrderLinesTable.orderId, order.id)).orderBy(asc(commercialOrderLinesTable.id)).for("update");
    let amountRemaining = cents(payment.amount);
    for (const line of lines) {
      if (amountRemaining <= 0) break;
      const available = cents(line.totalAmount) - cents(line.paidAmount);
      const allocated = Math.min(available, amountRemaining);
      if (allocated <= 0) continue;
      await tx.insert(paymentAllocationsTable).values({
        paymentReceiptId: payment.id,
        orderId: order.id,
        orderLineId: line.id,
        amount: amountString(allocated),
        idempotencyKey: `payment:${payment.id}:line:${line.id}`,
      });
      await tx.update(commercialOrderLinesTable).set({
        paidAmount: amountString(cents(line.paidAmount) + allocated),
      }).where(eq(commercialOrderLinesTable.id, line.id));
      amountRemaining -= allocated;
    }
    if (amountRemaining !== 0) throw new SalesAbort("allocation_mismatch");
    const paidCents = cents(order.paidAmount) + cents(payment.amount);
    const dueCents = Math.max(0, cents(order.totalAmount) - paidCents);
    const fullyPaid = dueCents === 0;
    let entitlementId = order.packageEntitlementId;
    if (fullyPaid && order.orderType === "package" && order.packageId && !entitlementId) {
      const packageLine = lines.find((line) => line.lineType === "package");
      const packageSnapshot = packageLine?.snapshot.packageSnapshot as PackageIssueInput["packageSnapshot"] | undefined;
      if (!packageSnapshot) throw new SalesAbort("snapshot_missing");
      const issued = await issueCustomerPackage(tx, {
        customerId: order.customerId,
        packageId: order.packageId,
        branchIds: packageSnapshot.branchIds,
        packageSnapshot,
        idempotencyKey: `sales-order:${order.id}:package-issue`,
        actorId: actorId(res),
        reason: `Verified sale ${order.publicId}`,
      });
      if ("error" in issued) throw new SalesAbort("entitlement");
      entitlementId = issued.entitlementId;
    }
    const status = fullyPaid ? (order.orderType === "package" ? "fulfilled" : "paid") : "partially_paid";
    await tx.update(paymentReceiptsTable).set({
      status: "verified",
      verifiedBy: actorId(res),
      verifiedAt: new Date(),
      verificationNote: parsed.data.verificationNote?.trim() || null,
    }).where(eq(paymentReceiptsTable.id, payment.id));
    await tx.update(commercialOrdersTable).set({
      paidAmount: amountString(paidCents),
      dueAmount: amountString(dueCents),
      status,
      packageEntitlementId: entitlementId,
      updatedAt: new Date(),
    }).where(eq(commercialOrdersTable.id, order.id));
    await recordPaymentLedger(tx, {
      orderId: order.id,
      paymentReceiptId: payment.id,
      action: "payment_verified",
      amount: payment.amount,
      idempotencyKey: `payment:${payment.id}:verified`,
      actorId: actorId(res),
      details: { method: payment.paymentMethod, note: parsed.data.verificationNote?.trim() ?? "" },
    });
    if (order.branchId !== null) {
      await tx.insert(branchTransactionsTable).values({
        publicId: publicId("BT"),
        branchId: order.branchId,
        shiftId,
        customerId: order.customerId,
        transactionType: "payment",
        paymentMethod: payment.paymentMethod,
        amount: payment.amount,
        status: "recorded",
        idempotencyKey: `sales-payment:${payment.id}`,
        actorId: actorId(res),
        reason: `Commercial order ${order.publicId}`,
        reference: payment.reference ?? order.publicId,
      });
    }
    return { orderId: order.id, replayed: false };
  }));
  if ("error" in result) {
    const messages: Record<string, string> = {
      not_found: "Không tìm thấy khoản thu hoặc đơn hàng.",
      not_pending: "Chỉ biên nhận đang chờ mới được xác minh.",
      amount_exceeded: "Khoản thu vượt số dư phải thu.",
      day_closed: "Ngày đối soát tại trạm đã khóa.",
      shift_required: "Cần ca thu ngân đang mở tại trạm để xác minh tiền mặt.",
      allocation_mismatch: "Không thể phân bổ đủ khoản thu cho các dòng đơn.",
      snapshot_missing: "Thiếu bản chụp điều khoản gói trong đơn.",
      entitlement: "Không thể cấp quyền lợi gói; giao dịch chưa được xác nhận.",
    };
    const errorCode = result.error ?? "";
    res.status(errorCode === "not_found" ? 404 : 409).json({ error: messages[errorCode] ?? "Không thể xác minh khoản thu." });
    return;
  }
  const detail = await orderDetail(result.orderId);
  if (!detail) {
    res.status(500).json({ error: "Không thể tải lại đơn hàng." });
    return;
  }
  res.json(detail);
});

router.post("/payments/:id/reject", writePlatform, async (req, res): Promise<void> => {
  const params = RejectOrderPaymentParams.safeParse(req.params);
  const parsed = RejectOrderPaymentBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [payment] = await tx.select().from(paymentReceiptsTable)
      .where(eq(paymentReceiptsTable.id, params.data.id)).for("update").limit(1);
    if (!payment) return { error: "not_found" as const };
    if (payment.status === "rejected") return { payment, replayed: true };
    if (payment.status !== "pending_verification") return { error: "not_pending" as const };
    const [updated] = await tx.update(paymentReceiptsTable).set({
      status: "rejected",
      verificationNote: parsed.data.reason.trim(),
    }).where(eq(paymentReceiptsTable.id, payment.id)).returning();
    await recordPaymentLedger(tx, {
      orderId: payment.orderId,
      paymentReceiptId: payment.id,
      action: "receipt_rejected",
      amount: payment.amount,
      idempotencyKey: `payment:${payment.id}:rejected`,
      actorId: actorId(res),
      details: { reason: parsed.data.reason.trim() },
    });
    return { payment: updated!, replayed: false };
  });
  if ("error" in result) {
    res.status(result.error === "not_found" ? 404 : 409).json({
      error: result.error === "not_found" ? "Không tìm thấy biên nhận." : "Biên nhận đã được xử lý.",
    });
    return;
  }
  res.status(200).json({ ...result.payment, amount: positiveAmount(result.payment.amount) });
});

router.post("/orders/:id/refund-requests", writePlatform, async (req, res): Promise<void> => {
  const params = CreateRefundRequestParams.safeParse(req.params);
  const parsed = CreateRefundRequestBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const result = await db.transaction(async (tx) => {
    await lockIdempotencyKey(tx, `sales-refund-request:${parsed.data.idempotencyKey}`);
    const [existing] = await tx.select().from(refundRequestsTable)
      .where(eq(refundRequestsTable.idempotencyKey, parsed.data.idempotencyKey)).limit(1);
    if (existing) {
      return existing.orderId === params.data.id && cents(existing.amount) === cents(parsed.data.amount)
        ? { refund: existing, replayed: true }
        : { error: "idempotency_conflict" as const };
    }
    const [order] = await tx.select().from(commercialOrdersTable)
      .where(eq(commercialOrdersTable.id, params.data.id)).for("update").limit(1);
    if (!order) return { error: "not_found" as const };
    if (order.status === "cancelled" || order.status === "refunded") return { error: "not_refundable" as const };
    const previousRefunds = await tx.select().from(refundRequestsTable).where(and(
      eq(refundRequestsTable.orderId, order.id),
      inArray(refundRequestsTable.status, ["requested", "approved"]),
    ));
    const reservedRefundCents = previousRefunds.reduce((sum, refund) => sum + cents(refund.amount), 0);
    let maxRefundCents = Math.max(0, cents(order.paidAmount) - cents(order.refundedAmount) - reservedRefundCents);
    const [entitlement] = order.packageEntitlementId
      ? await tx.select().from(customerPackageEntitlementsTable).where(eq(customerPackageEntitlementsTable.id, order.packageEntitlementId)).for("update").limit(1)
      : [null];
    if (entitlement) {
      const [line] = await tx.select().from(commercialOrderLinesTable).where(and(
        eq(commercialOrderLinesTable.orderId, order.id),
        eq(commercialOrderLinesTable.lineType, "package"),
      )).limit(1);
      const packageSnapshot = line?.snapshot.packageSnapshot as PackageIssueInput["packageSnapshot"] | undefined;
      const uses = packageSnapshot?.includedUses ?? entitlement.totalUses;
      const unused = Math.max(0, entitlement.remainingUses - entitlement.reservedUses);
      const unitCents = uses > 0 && line ? Math.round(cents(line.totalAmount) / uses) : 0;
      const reservedUnits = unitCents > 0 ? Math.round(reservedRefundCents / unitCents) : 0;
      maxRefundCents = Math.min(maxRefundCents, Math.max(0, unused - reservedUnits) * unitCents);
      const requestedCents = cents(parsed.data.amount);
      if (unitCents < 1 || requestedCents % unitCents !== 0) return { error: "package_amount" as const };
    }
    const amountCents = cents(parsed.data.amount);
    if (amountCents > maxRefundCents || amountCents < 1) return { error: "amount_exceeded" as const };
    const verifiedPayments = await tx.select().from(paymentReceiptsTable).where(and(
      eq(paymentReceiptsTable.orderId, order.id),
      eq(paymentReceiptsTable.status, "verified"),
    )).orderBy(desc(paymentReceiptsTable.createdAt)).limit(1);
    const [refund] = await tx.insert(refundRequestsTable).values({
      publicId: publicId("RF"),
      orderId: order.id,
      paymentReceiptId: verifiedPayments[0]?.id ?? null,
      amount: amountString(amountCents),
      status: "requested",
      reason: parsed.data.reason.trim(),
      idempotencyKey: parsed.data.idempotencyKey,
      requestedBy: actorId(res),
    }).returning();
    await tx.update(commercialOrdersTable).set({ status: "refund_pending", updatedAt: new Date() })
      .where(eq(commercialOrdersTable.id, order.id));
    await recordPaymentLedger(tx, {
      orderId: order.id,
      refundRequestId: refund!.id,
      action: "refund_requested",
      amount: amountString(amountCents),
      idempotencyKey: `refund:${refund!.id}:requested`,
      actorId: actorId(res),
      details: { reason: parsed.data.reason.trim() },
    });
    return { refund: refund!, replayed: false };
  });
  if ("error" in result) {
    const messages: Record<string, string> = {
      idempotency_conflict: "Khóa yêu cầu đã được dùng cho yêu cầu hoàn khác.",
      not_found: "Không tìm thấy đơn hàng.",
      not_refundable: "Đơn không còn đủ điều kiện hoàn.",
      amount_exceeded: "Số tiền vượt tổng thu còn có thể hoàn.",
      package_amount: "Hoàn gói phải tương ứng với số lượt còn dùng được.",
    };
    const errorCode = result.error ?? "";
    res.status(errorCode === "not_found" ? 404 : 409).json({ error: messages[errorCode] ?? "Không thể tạo yêu cầu hoàn tiền." });
    return;
  }
  res.status(result.replayed ? 200 : 201).json({ ...result.refund, amount: positiveAmount(result.refund.amount) });
});

router.post("/refunds/:id/approve", writePlatform, async (req, res): Promise<void> => {
  const params = ApproveRefundRequestParams.safeParse(req.params);
  const parsed = ApproveRefundRequestBody.safeParse(req.body ?? {});
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [refund] = await tx.select().from(refundRequestsTable)
      .where(eq(refundRequestsTable.id, params.data.id)).for("update").limit(1);
    if (!refund) return { error: "not_found" as const };
    if (refund.status === "approved") return { refund, replayed: true };
    if (refund.status !== "requested") return { error: "invalid_state" as const };
    if (!actorId(res) || actorId(res) === refund.requestedBy) return { error: "self_approval" as const };
    const [updated] = await tx.update(refundRequestsTable).set({
      status: "approved",
      approvedBy: actorId(res),
      approvedAt: new Date(),
      decisionNote: parsed.data.note?.trim() || null,
    }).where(eq(refundRequestsTable.id, refund.id)).returning();
    await recordPaymentLedger(tx, {
      orderId: refund.orderId,
      refundRequestId: refund.id,
      action: "refund_approved",
      amount: refund.amount,
      idempotencyKey: `refund:${refund.id}:approved`,
      actorId: actorId(res),
      details: { note: parsed.data.note?.trim() ?? "" },
    });
    return { refund: updated!, replayed: false };
  });
  if ("error" in result) {
    const messages: Record<string, string> = {
      not_found: "Không tìm thấy yêu cầu hoàn tiền.",
      invalid_state: "Yêu cầu không ở trạng thái chờ duyệt.",
      self_approval: "Người yêu cầu hoàn tiền không thể tự phê duyệt.",
    };
    const errorCode = result.error ?? "";
    res.status(errorCode === "not_found" ? 404 : 409).json({ error: messages[errorCode] ?? "Không thể duyệt yêu cầu hoàn tiền." });
    return;
  }
  res.json({ ...result.refund, amount: positiveAmount(result.refund.amount) });
});

router.post("/refunds/:id/reject", writePlatform, async (req, res): Promise<void> => {
  const params = RejectRefundRequestParams.safeParse(req.params);
  const parsed = RejectRefundRequestBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [refund] = await tx.select().from(refundRequestsTable)
      .where(eq(refundRequestsTable.id, params.data.id)).for("update").limit(1);
    if (!refund) return { error: "not_found" as const };
    if (refund.status === "rejected") return { refund, replayed: true };
    if (refund.status === "processed") return { error: "invalid_state" as const };
    if (!actorId(res) || actorId(res) === refund.requestedBy) return { error: "self_review" as const };
    const [order] = await tx.select().from(commercialOrdersTable)
      .where(eq(commercialOrdersTable.id, refund.orderId)).for("update").limit(1);
    if (!order) return { error: "not_found" as const };
    const [updated] = await tx.update(refundRequestsTable).set({
      status: "rejected",
      approvedBy: actorId(res),
      approvedAt: new Date(),
      decisionNote: parsed.data.reason.trim(),
    }).where(eq(refundRequestsTable.id, refund.id)).returning();
    const otherOpen = await tx.select({ id: refundRequestsTable.id }).from(refundRequestsTable).where(and(
      eq(refundRequestsTable.orderId, order.id),
      inArray(refundRequestsTable.status, ["requested", "approved"]),
    ));
    if (!otherOpen.length) {
      const refunded = cents(order.refundedAmount);
      const paid = cents(order.paidAmount);
      const due = cents(order.dueAmount);
      const status = refunded > 0
        ? "partially_refunded"
        : paid >= cents(order.totalAmount)
          ? (order.orderType === "package" ? "fulfilled" : "paid")
          : paid > 0
            ? "partially_paid"
            : due > 0 ? "pending_payment" : "paid";
      await tx.update(commercialOrdersTable).set({ status, updatedAt: new Date() })
        .where(eq(commercialOrdersTable.id, order.id));
    }
    await recordPaymentLedger(tx, {
      orderId: order.id,
      refundRequestId: refund.id,
      action: "refund_rejected",
      amount: refund.amount,
      idempotencyKey: `refund:${refund.id}:rejected`,
      actorId: actorId(res),
      details: { reason: parsed.data.reason.trim() },
    });
    return { refund: updated!, replayed: false };
  });
  if ("error" in result) {
    const messages: Record<string, string> = {
      not_found: "Không tìm thấy yêu cầu hoàn tiền hoặc đơn hàng.",
      invalid_state: "Khoản hoàn đã xử lý, không thể từ chối.",
      self_review: "Người yêu cầu không thể tự duyệt hoặc từ chối.",
    };
    const errorCode = result.error ?? "";
    res.status(errorCode === "not_found" ? 404 : 409).json({ error: messages[errorCode] ?? "Không thể từ chối yêu cầu." });
    return;
  }
  res.json({ ...result.refund, amount: positiveAmount(result.refund.amount) });
});

router.post("/refunds/:id/process", writePlatform, async (req, res): Promise<void> => {
  const params = ProcessRefundRequestParams.safeParse(req.params);
  const parsed = ProcessRefundRequestBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const result = await db.transaction(async (tx) => {
    const [refund] = await tx.select().from(refundRequestsTable)
      .where(eq(refundRequestsTable.id, params.data.id)).for("update").limit(1);
    if (!refund) return { error: "not_found" as const };
    const [order] = await tx.select().from(commercialOrdersTable)
      .where(eq(commercialOrdersTable.id, refund.orderId)).for("update").limit(1);
    if (!order) return { error: "not_found" as const };
    if (refund.status === "processed") return { orderId: order.id, replayed: true };
    if (refund.status !== "approved") return { error: "not_approved" as const };
    if (!actorId(res) || actorId(res) === refund.approvedBy) return { error: "processor_conflict" as const };
    const amountCents = cents(refund.amount);
    if (amountCents > cents(order.paidAmount) - cents(order.refundedAmount)) return { error: "amount_exceeded" as const };
    if (order.branchId !== null && await branchSettlementIsClosed(tx, order.branchId)) return { error: "day_closed" as const };
    let entitlement: typeof customerPackageEntitlementsTable.$inferSelect | null = null;
    let packageUnitsToRevoke = 0;
    if (order.packageEntitlementId !== null) {
      const [found] = await tx.select().from(customerPackageEntitlementsTable)
        .where(eq(customerPackageEntitlementsTable.id, order.packageEntitlementId)).for("update").limit(1);
      entitlement = found ?? null;
      const [line] = await tx.select().from(commercialOrderLinesTable).where(and(
        eq(commercialOrderLinesTable.orderId, order.id),
        eq(commercialOrderLinesTable.lineType, "package"),
      )).limit(1);
      const packageSnapshot = line?.snapshot.packageSnapshot as PackageIssueInput["packageSnapshot"] | undefined;
      const uses = packageSnapshot?.includedUses ?? entitlement?.totalUses ?? 0;
      const unitCents = uses > 0 && line ? Math.round(cents(line.totalAmount) / uses) : 0;
      if (!entitlement || unitCents < 1 || amountCents % unitCents !== 0) return { error: "package_amount" as const };
      packageUnitsToRevoke = amountCents / unitCents;
      if (packageUnitsToRevoke > entitlement.remainingUses - entitlement.reservedUses) return { error: "benefits_used" as const };
      const remainingAfter = entitlement.remainingUses - packageUnitsToRevoke;
      const status = remainingAfter === 0 && entitlement.reservedUses === 0 ? "exhausted" : entitlement.status;
      await tx.update(customerPackageEntitlementsTable).set({ remainingUses: remainingAfter, status })
        .where(eq(customerPackageEntitlementsTable.id, entitlement.id));
      await tx.insert(packageLedgerTable).values({
        entitlementId: entitlement.id,
        action: "refund",
        remainingDelta: -packageUnitsToRevoke,
        reservedDelta: 0,
        remainingAfter,
        reservedAfter: entitlement.reservedUses,
        idempotencyKey: `sales-refund:${refund.id}:package`,
        actorId: actorId(res),
        reason: `Unused package rights revoked for refund ${refund.publicId}`,
      });
    }
    if (order.branchId !== null) {
      const [original] = refund.paymentReceiptId
        ? await tx.select().from(branchTransactionsTable).where(eq(
          branchTransactionsTable.idempotencyKey,
          `sales-payment:${refund.paymentReceiptId}`,
        )).limit(1)
        : [null];
      const originalPayment = refund.paymentReceiptId
        ? await tx.select({ paymentMethod: paymentReceiptsTable.paymentMethod }).from(paymentReceiptsTable)
          .where(eq(paymentReceiptsTable.id, refund.paymentReceiptId)).limit(1)
        : [];
      await tx.insert(branchTransactionsTable).values({
        publicId: publicId("BT"),
        branchId: order.branchId,
        customerId: order.customerId,
        originalTransactionId: original?.id ?? null,
        transactionType: "refund",
        paymentMethod: originalPayment[0]?.paymentMethod ?? "manual_refund",
        amount: amountString(-amountCents),
        status: "recorded",
        idempotencyKey: `sales-refund:${refund.id}`,
        actorId: actorId(res),
        reason: `Commercial order ${order.publicId}`,
        reference: parsed.data.manualReference.trim(),
      });
    }
    const refundedCents = cents(order.refundedAmount) + amountCents;
    const paidCents = cents(order.paidAmount);
    const status = refundedCents >= paidCents ? "refunded" : "partially_refunded";
    await tx.update(commercialOrdersTable).set({
      refundedAmount: amountString(refundedCents),
      status,
      updatedAt: new Date(),
    }).where(eq(commercialOrdersTable.id, order.id));
    const [updatedRefund] = await tx.update(refundRequestsTable).set({
      status: "processed",
      processedBy: actorId(res),
      processedAt: new Date(),
      decisionNote: [refund.decisionNote, `Đã hoàn thủ công: ${parsed.data.manualReference.trim()}`].filter(Boolean).join(" | "),
    }).where(eq(refundRequestsTable.id, refund.id)).returning();
    await recordPaymentLedger(tx, {
      orderId: order.id,
      refundRequestId: refund.id,
      paymentReceiptId: refund.paymentReceiptId,
      action: "refund_processed",
      amount: amountString(-amountCents),
      idempotencyKey: `refund:${refund.id}:processed`,
      actorId: actorId(res),
      details: { manualReference: parsed.data.manualReference.trim(), packageUnitsRevoked: packageUnitsToRevoke },
    });
    return { orderId: order.id, replayed: false, refund: updatedRefund };
  });
  if ("error" in result) {
    const messages: Record<string, string> = {
      not_found: "Không tìm thấy yêu cầu hoặc đơn hàng.",
      not_approved: "Chỉ yêu cầu đã duyệt mới được xử lý.",
      processor_conflict: "Người duyệt không thể tự ghi nhận bước hoàn tiền cuối cùng.",
      amount_exceeded: "Số tiền đã hoàn vượt khoản thu còn lại.",
      package_amount: "Hoàn gói phải tương ứng chính xác với số lượt chưa dùng.",
      benefits_used: "Không thể thu hồi lượt đã dùng hoặc đang giữ cho lượt rửa.",
      day_closed: "Ngày đối soát tại trạm đã khóa.",
    };
    const errorCode = result.error ?? "";
    res.status(errorCode === "not_found" ? 404 : 409).json({ error: messages[errorCode] ?? "Không thể xử lý khoản hoàn." });
    return;
  }
  const detail = await orderDetail(result.orderId);
  if (!detail) {
    res.status(500).json({ error: "Không thể tải lại đơn hàng." });
    return;
  }
  res.json(detail);
});

export default router;
