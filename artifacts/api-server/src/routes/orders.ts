import { Router, type IRouter, type Response } from "express";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import {
  CancelWashOrderBody, CancelWashOrderParams, CancelWashOrderResponse, GetWashOrderParams, GetWashOrderResponse, ListWashOrdersQueryParams, ListWashOrdersResponse,
} from "@workspace/api-zod";
import {
  appUsersTable, branchesTable, branchTransactionsTable, dailySettlementsTable, db, kioskCreditsTable, locationBaysTable, locationsTable, machineSessionsTable, paymentIntentsTable, vehicleTypesTable,
  washOrdersTable, washVisitEventsTable, washVisitsTable,
} from "@workspace/db";
import { hasBranchAccess, hasBranchPermission, requirePermission, type AccessContext } from "../lib/access-control";
import { releaseReservedPackageUse } from "../lib/customer-packages";
import { issueCredit } from "../lib/kioskPayments";
import { orderStatusSql, paymentStatusSql, type OrderStatus } from "../lib/orderStatus";
import { orderMoneyKept } from "../lib/refunds";
import { lockSessionRows, ticketLabel } from "../lib/stationQueue";
import { finishSession, moveVisit } from "../lib/washSessionRunner";
import { cancelPendingSession } from "./deviceApi";

/** Wash orders of every channel in one place: items, listed price, discount, payments, history and cancellation. */
const router: IRouter = Router();
const PAGE_SIZE = 50;
const CANCELLABLE: OrderStatus[] = ["pending_payment", "confirmed", "queued"];
const ctx = (res: Response) => res.locals.accessContext as AccessContext;
const allowed = (context: AccessContext, branchId: number, permission: string) => context.isPlatformAdmin || (hasBranchAccess(context, branchId) && hasBranchPermission(context, branchId, permission));
const channelSql = sql<"counter" | "kiosk">`case when ${machineSessionsTable.id} is null then 'counter' else 'kiosk' end`;
const missing = (res: Response) => { res.status(404).json({ error: "Không tìm thấy đơn.", code: "RESOURCE_NOT_FOUND" }); };

const columns = {
  order: washOrdersTable, visit: washVisitsTable, session: machineSessionsTable, locationName: locationsTable.locationName, branchName: branchesTable.name, vehicleTypeName: vehicleTypesTable.typeName,
  channel: channelSql, status: orderStatusSql, paymentStatus: paymentStatusSql,
};
const orders = () => db.select(columns).from(washOrdersTable)
  .innerJoin(washVisitsTable, eq(washVisitsTable.id, washOrdersTable.visitId)).innerJoin(branchesTable, eq(branchesTable.id, washVisitsTable.branchId))
  .leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id)).leftJoin(locationsTable, eq(locationsTable.id, washVisitsTable.locationId))
  .leftJoin(vehicleTypesTable, eq(vehicleTypesTable.typeCode, washVisitsTable.vehicleTypeCode)).$dynamic();
type Row = Awaited<ReturnType<typeof orders>>[number];

function rowView({ order, visit, locationName, branchName, vehicleTypeName, channel, status, paymentStatus }: Row) {
  return {
    id: order.id, publicId: order.publicId, visitId: visit.id, plate: visit.plateNumber.startsWith("KIOSK-") ? null : visit.plateNumber, customerName: visit.customerName, locationId: visit.locationId, locationName: locationName ?? branchName,
    channel, vehicleType: visit.vehicleType, vehicleTypeName, items: order.services, subtotal: Number(order.totalAmount) + Number(order.discountAmount), discountAmount: Number(order.discountAmount), totalAmount: Number(order.totalAmount),
    paymentMethod: order.paymentMethod, status, paymentStatus, createdAt: order.createdAt.toISOString(), cancelledAt: order.cancelledAt?.toISOString() ?? null,
  };
}

router.get("/v1/orders", requirePermission("operations.read"), async (req, res): Promise<void> => {
  const query = ListWashOrdersQueryParams.safeParse(req.query);
  if (!query.success) { res.status(400).json({ error: "Bộ lọc đơn không hợp lệ." }); return; }
  const context = ctx(res), { locationId, status, paymentStatus, channel, search } = query.data, page = query.data.page ?? 1;
  const branches = context.isPlatformAdmin ? null : context.allowedBranchIds.filter((id) => hasBranchPermission(context, id, "operations.read"));
  const day = (value: unknown, next: number): SQL => sql`((${value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10)})::date + ${next}::int)::timestamp at time zone 'Asia/Ho_Chi_Minh'`;
  const term = search?.trim(), key = term?.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const where = and(
    branches ? branches.length ? inArray(washVisitsTable.branchId, branches) : sql`false` : undefined,
    locationId ? eq(washVisitsTable.locationId, locationId) : undefined,
    status ? sql`${orderStatusSql} = ${status}` : undefined, paymentStatus ? sql`${paymentStatusSql} = ${paymentStatus}` : undefined, channel ? sql`${channelSql} = ${channel}` : undefined,
    query.data.from ? sql`${washOrdersTable.createdAt} >= ${day(query.data.from, 0)}` : undefined, query.data.to ? sql`${washOrdersTable.createdAt} < ${day(query.data.to, 1)}` : undefined,
    term ? or(ilike(washOrdersTable.publicId, `%${term}%`), ilike(washVisitsTable.customerName, `%${term}%`), key ? sql`regexp_replace(upper(${washVisitsTable.plateNumber}), '[^A-Z0-9]', '', 'g') like ${`%${key}%`}` : undefined) : undefined,
  );
  const [rows, [totals]] = await Promise.all([
    orders().where(where).orderBy(desc(washOrdersTable.createdAt), desc(washOrdersTable.id)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
    db.select({
      total: sql<number>`count(*)::int`, discounts: sql<number>`coalesce(sum(${washOrdersTable.discountAmount}) filter (where ${orderStatusSql} not in ('cancelled', 'failed')), 0)::float`,
      collected: sql<number>`coalesce(sum((select sum(t.amount) from branch_transactions t where t.order_id = ${washOrdersTable.id} and t.transaction_type in ('payment', 'refund'))), 0)::float`,
    }).from(washOrdersTable).innerJoin(washVisitsTable, eq(washVisitsTable.id, washOrdersTable.visitId)).leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id)).where(where),
  ]);
  res.json(ListWashOrdersResponse.parse({ items: rows.map(rowView), page, pageSize: PAGE_SIZE, ...totals! }));
});

async function detail(context: AccessContext, row: Row) {
  const { order, visit, session } = row;
  const [payments, wallets, credits, events, [bay], people] = await Promise.all([
    db.select().from(branchTransactionsTable).where(eq(branchTransactionsTable.visitId, visit.id)).orderBy(asc(branchTransactionsTable.id)),
    db.select().from(paymentIntentsTable).where(eq(paymentIntentsTable.visitId, visit.id)).orderBy(asc(paymentIntentsTable.createdAt)),
    db.select({ amount: kioskCreditsTable.amount }).from(kioskCreditsTable).where(and(eq(kioskCreditsTable.visitId, visit.id), eq(kioskCreditsTable.status, "open"))),
    db.select().from(washVisitEventsTable).where(eq(washVisitEventsTable.visitId, visit.id)).orderBy(asc(washVisitEventsTable.id)),
    session?.bayId ? db.select({ name: locationBaysTable.bayName }).from(locationBaysTable).where(eq(locationBaysTable.id, session.bayId)) : Promise.resolve([]),
    db.select({ id: appUsersTable.id, name: appUsersTable.displayName }).from(appUsersTable).innerJoin(washVisitEventsTable, and(eq(washVisitEventsTable.visitId, visit.id), sql`${washVisitEventsTable.actorId} = ${appUsersTable.id}::text`)),
  ]);
  const nameOf = (id: string | null) => people.find((person) => person.id === id)?.name ?? null;
  return {
    order: rowView(row), discount: order.discount, washModel: session?.washModel ?? null, bayName: bay?.name ?? null, ticket: session?.ticketNo != null ? ticketLabel(visit.vehicleType, session.ticketNo) : null,
    queuedAt: session?.queuedAt?.toISOString() ?? null, paidAt: (session?.paidAt ?? payments.find((item) => item.transactionType === "payment" && item.orderId === order.id)?.createdAt)?.toISOString() ?? null,
    startedAt: (session?.startedAt ?? events.find((event) => event.eventType === "start_wash")?.createdAt)?.toISOString() ?? null, endedAt: (session?.endedAt ?? visit.exitedAt)?.toISOString() ?? null,
    cancelReason: order.cancelReason, cancelledByName: nameOf(order.cancelledBy),
    payments: payments.map((item) => ({ id: item.id, publicId: item.publicId, type: item.transactionType, method: item.paymentMethod, amount: Number(item.amount), status: item.status, reference: item.reference, reason: item.reason, createdAt: item.createdAt.toISOString() })),
    walletRequests: wallets.map((item) => ({ provider: item.provider, status: item.status === "pending" && item.expiresAt < new Date() ? "expired" : item.status, amount: Number(item.amount), createdAt: item.createdAt.toISOString(), paidAt: item.paidAt?.toISOString() ?? null })),
    owed: credits.reduce((sum, credit) => sum + Number(credit.amount), 0),
    events: events.map((event) => ({ at: event.createdAt.toISOString(), type: event.eventType, message: event.message, actorName: nameOf(event.actorId) })),
    canCancel: CANCELLABLE.includes(row.status) && allowed(context, visit.branchId, "operations.write"),
  };
}

router.get("/v1/orders/:orderId", requirePermission("operations.read"), async (req, res): Promise<void> => {
  const params = GetWashOrderParams.safeParse(req.params), [row] = params.success ? await orders().where(eq(washOrdersTable.id, params.data.orderId)).limit(1) : [];
  if (!row || !allowed(ctx(res), row.visit.branchId, "operations.read")) { missing(res); return; }
  res.json(GetWashOrderResponse.parse(await detail(ctx(res), row)));
});

/**
 * Cancel before the wash starts. Nothing posted is erased: money already taken becomes an amount owed to the customer,
 * which staff refund with the usual refund steps; a held package use goes back; corporate credit is reversed.
 */
router.post("/v1/orders/:orderId/cancel", requirePermission("operations.write"), async (req, res): Promise<void> => {
  const params = CancelWashOrderParams.safeParse(req.params), body = CancelWashOrderBody.safeParse(req.body), context = ctx(res);
  const reason = body.success ? body.data.reason.trim() : "";
  const [found] = params.success ? await orders().where(eq(washOrdersTable.id, params.data.orderId)).limit(1) : [];
  if (!found || !allowed(context, found.visit.branchId, "operations.write")) { missing(res); return; }
  if (reason.length < 3) { res.status(400).json({ error: "Nhập lý do hủy đơn." }); return; }
  const actorId = context.user.id;
  const problem = await db.transaction(async (tx) => {
    // Session, visit, order: the lock order of the kiosk, the queue and the payment callbacks.
    const [session] = await tx.select().from(machineSessionsTable).where(eq(machineSessionsTable.visitId, found.visit.id)).for("update");
    const locked = session ? await lockSessionRows(tx, session) : null;
    const [visit] = await tx.select().from(washVisitsTable).where(eq(washVisitsTable.id, found.visit.id)).for("update");
    const [order] = await tx.select().from(washOrdersTable).where(eq(washOrdersTable.id, found.order.id)).for("update");
    const [now] = await tx.select({ status: orderStatusSql }).from(washOrdersTable).innerJoin(washVisitsTable, eq(washVisitsTable.id, washOrdersTable.visitId))
      .leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id)).where(eq(washOrdersTable.id, found.order.id));
    if (!visit || !order || !now || !CANCELLABLE.includes(now.status)) return now?.status === "cancelled" ? "Đơn này đã hủy rồi." : "Xe đã vào rửa hoặc lượt đã kết thúc nên không hủy được đơn.";
    if (locked) {
      if (locked.session.status === "pending_payment") await cancelPendingSession(tx, locked.session, locked.visit, "staff_cancelled");
      else await finishSession(tx, locked, "abandoned", { at: new Date(), message: "cancelled_by_staff", cancelledBy: { actorId, reason } });
    } else {
      if (order.packageHeld && order.customerPackageId && !await releaseReservedPackageUse(tx, { entitlementId: order.customerPackageId, visitId: visit.id, branchId: visit.branchId, actorId, reason: `Order cancelled: ${reason}` })) return "Chưa trả lại được lượt của gói. Hãy tải lại và thử lại.";
      if (order.paymentStatus === "corporate_credit") {
        await tx.execute(sql`select pg_advisory_xact_lock(${visit.branchId}, 0)`);
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
        const [closed] = await tx.select({ id: dailySettlementsTable.id }).from(dailySettlementsTable).where(and(eq(dailySettlementsTable.branchId, visit.branchId), eq(dailySettlementsTable.businessDate, today))).limit(1);
        if (closed) return "Ngày kinh doanh đã chốt nên chưa giảm được công nợ của đơn này. Hãy hủy vào ngày làm việc tiếp theo.";
        const [credit] = await tx.select().from(branchTransactionsTable).where(and(eq(branchTransactionsTable.orderId, order.id), eq(branchTransactionsTable.transactionType, "corporate_credit"), isNull(branchTransactionsTable.originalTransactionId)));
        if (credit) await tx.insert(branchTransactionsTable).values({
          publicId: `BT-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, branchId: visit.branchId, visitId: visit.id, orderId: order.id, customerId: visit.customerId, originalTransactionId: credit.id,
          transactionType: "corporate_credit", paymentMethod: "corporate", amount: (-Number(credit.amount)).toFixed(2), status: "reversed", idempotencyKey: `wash-order:${order.id}:corporate-credit:cancel`, actorId, reason,
        });
      }
      const kept = await orderMoneyKept(tx, order.id);
      const credit = await issueCredit(tx, { branchId: visit.branchId, visitId: visit.id, amount: kept, reason: "abandoned", plateNumber: visit.detectedPlate ?? visit.plateNumber, note: `Đơn đã thu tiền bị hủy: ${reason}` }) ?? kept > 0;
      await moveVisit(tx, visit, "exited", "order_cancelled", `Nhân viên hủy đơn ${order.publicId} (${reason})${credit ? `; còn phải trả khách ${kept}` : ""}.`, reason, actorId);
    }
    await tx.update(washOrdersTable).set({ cancelledAt: new Date(), cancelledBy: actorId, cancelReason: reason, packageHeld: false }).where(eq(washOrdersTable.id, order.id));
    if (locked?.session.status === "pending_payment") await tx.insert(washVisitEventsTable).values({ visitId: visit.id, eventType: "order_cancelled", message: `Nhân viên hủy đơn ${order.publicId} (${reason}).`, actorId });
    return null;
  });
  if (problem) { res.status(409).json({ error: problem, code: "ORDER_NOT_CANCELLABLE" }); return; }
  const [row] = await orders().where(eq(washOrdersTable.id, found.order.id)).limit(1);
  res.json(CancelWashOrderResponse.parse(await detail(context, row!)));
});

export default router;
