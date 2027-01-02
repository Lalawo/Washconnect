import { sql } from "drizzle-orm";
import { machineSessionsTable, washOrdersTable, washVisitsTable } from "@workspace/db";

/**
 * Status of a wash order. It is read from the records that already say what happened (the visit, the kiosk session and
 * the cancellation), so it can never disagree with them. Use it in queries that select from wash_orders joined with
 * wash_visits and left joined with machine_sessions. Payment has its own status below.
 */
export const ORDER_STATUSES = ["pending_payment", "confirmed", "queued", "in_service", "ready", "completed", "cancelled", "failed"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const orderStatusSql = sql<OrderStatus>`case
  when ${washOrdersTable.cancelledAt} is not null or ${machineSessionsTable.status} = 'cancelled' then 'cancelled'
  when ${machineSessionsTable.status} in ('faulted', 'abandoned') then 'failed'
  when ${machineSessionsTable.status} = 'completed' then 'completed'
  when ${washVisitsTable.status} = 'exited' and ${washVisitsTable.locationId} is not null
    and not exists (select 1 from wash_visit_status_histories h where h.visit_id = ${washVisitsTable.id} and h.next_status = 'washing') then 'cancelled'
  when ${washVisitsTable.status} in ('handed', 'exited') then 'completed'
  when ${washVisitsTable.status} = 'ready' then 'ready'
  when ${washVisitsTable.status} in ('washing', 'quality') then 'in_service'
  when ${machineSessionsTable.status} = 'queued' then 'queued'
  when ${machineSessionsTable.status} = 'pending_payment' and ${washOrdersTable.paymentStatus} = 'unpaid' then 'pending_payment'
  else 'confirmed' end`;

export const PAYMENT_STATUSES = ["pending", "processing", "paid", "failed", "refunded", "partially_refunded"] as const;
export type OrderPaymentStatus = (typeof PAYMENT_STATUSES)[number];

/**
 * Payment of an order, apart from its order status. `processing`: a wallet request is open or a kiosk holds part of the
 * cash. `paid` only follows a gateway confirmation, staff who counted the money, or a package that covers the wash.
 * Corporate credit stays `pending` because the money has not been collected.
 */
export const paymentStatusSql = sql<OrderPaymentStatus>`case
  when ${washOrdersTable.paymentStatus} in ('refunded', 'partially_refunded') then ${washOrdersTable.paymentStatus}
  when ${washOrdersTable.paymentStatus} in ('paid', 'package_covered') then 'paid'
  when ${orderStatusSql} in ('cancelled', 'failed') then 'failed'
  when ${washOrdersTable.paymentStatus} = 'corporate_credit' then 'pending'
  when coalesce(${machineSessionsTable.cashReceived}, 0) > 0
    or exists (select 1 from payment_intents i where i.visit_id = ${washVisitsTable.id} and i.status = 'pending' and i.expires_at > now()) then 'processing'
  when exists (select 1 from payment_intents i where i.visit_id = ${washVisitsTable.id} and i.status = 'failed') then 'failed'
  else 'pending' end`;
