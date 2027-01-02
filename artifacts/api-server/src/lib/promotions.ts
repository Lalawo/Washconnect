import { and, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import {
  db, locationsTable, machineSessionsTable, promotionRedemptionsTable, promotionsTable, promotionVouchersTable, washOrdersTable, washVisitsTable,
  type OrderDiscountSnapshot, type Promotion,
} from "@workspace/db";
import { orderStatusSql } from "./orderStatus";
import { serviceSlug } from "./stationServices";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Tx | typeof db;
type Voucher = typeof promotionVouchersTable.$inferSelect;

export const voucherKey = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const plateKeyOf = (value: string | null | undefined) => value && !value.startsWith("KIOSK-") ? value.toUpperCase().replace(/[^A-Z0-9]/g, "") || null : null;

export type PromotionRequest = {
  locationId: string | null;
  channel: "counter" | "kiosk";
  vehicleTypeCode: string | null;
  items: Array<{ code: string; price: number }>;
  plate: string | null;
  customerId: number | null;
};
export type Discount = { amount: number; snapshot: OrderDiscountSnapshot; promotionId: string; voucherId: string | null };

export const PROMOTION_ERRORS = {
  VOUCHER_NOT_FOUND: "Không có mã giảm giá này.",
  VOUCHER_EXPIRED: "Mã giảm giá đã hết hạn hoặc đã bị thu hồi.",
  VOUCHER_USED_UP: "Mã giảm giá đã được dùng hết lượt.",
  PROMOTION_CLOSED: "Chương trình khuyến mãi chưa mở hoặc đã kết thúc.",
  PROMOTION_USED_UP: "Chương trình khuyến mãi đã hết lượt.",
  VEHICLE_LIMIT: "Xe này đã dùng hết số lượt của chương trình.",
  NOT_APPLICABLE: "Mã giảm giá không áp dụng cho trạm, loại xe hoặc dịch vụ này.",
  BELOW_MINIMUM: "Đơn chưa đạt giá trị tối thiểu của chương trình.",
} as const;
export type PromotionError = keyof typeof PROMOTION_ERRORS;

/** What a promotion takes off these items. The discount never exceeds the price of the services it is for. */
export function discountOf(promotion: Pick<Promotion, "discountType" | "discountValue" | "maxDiscount" | "serviceCodes">, items: PromotionRequest["items"]) {
  // Promotions name services of the catalog; what a station sells carries the same code as a slug.
  const codes = promotion.serviceCodes.map(serviceSlug);
  const base = items.filter((item) => !codes.length || codes.includes(serviceSlug(item.code))).reduce((sum, item) => sum + item.price, 0);
  const value = Number(promotion.discountValue), raw = promotion.discountType === "percent" ? Math.floor(base * value / 100) : value;
  return Math.max(0, Math.round(Math.min(raw, base, promotion.maxDiscount === null ? Infinity : Number(promotion.maxDiscount))));
}

/** A use counts while its order stands; a wash that was cancelled or failed gives it back. */
async function uses(reader: Reader, where: ReturnType<typeof eq>, plate: string | null) {
  const [row] = await reader.select({
    total: sql<number>`count(*)::int`,
    vehicle: sql<number>`(count(*) filter (where ${promotionRedemptionsTable.plateKey} = ${plate ?? ""}))::int`,
  }).from(promotionRedemptionsTable)
    .innerJoin(washOrdersTable, eq(washOrdersTable.id, promotionRedemptionsTable.orderId))
    .innerJoin(washVisitsTable, eq(washVisitsTable.id, washOrdersTable.visitId))
    .leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id))
    .where(and(where, sql`${orderStatusSql} not in ('cancelled', 'failed')`));
  return row ?? { total: 0, vehicle: 0 };
}

async function problemOf(reader: Reader, promotion: Promotion, request: PromotionRequest, partnerId: string | null, now: Date): Promise<PromotionError | null> {
  if (promotion.status !== "active" || promotion.startsAt > now || (promotion.endsAt && promotion.endsAt <= now)) return "PROMOTION_CLOSED";
  if (promotion.partnerId && promotion.partnerId !== partnerId) return "NOT_APPLICABLE";
  if (promotion.locationIds.length && !(request.locationId && promotion.locationIds.includes(request.locationId))) return "NOT_APPLICABLE";
  if (!promotion.salesChannels.includes(request.channel)) return "NOT_APPLICABLE";
  if (promotion.vehicleTypeCodes.length && !(request.vehicleTypeCode && promotion.vehicleTypeCodes.includes(request.vehicleTypeCode))) return "NOT_APPLICABLE";
  if (discountOf(promotion, request.items) <= 0) return "NOT_APPLICABLE";
  if (request.items.reduce((sum, item) => sum + item.price, 0) < Number(promotion.minOrderAmount)) return "BELOW_MINIMUM";
  if (promotion.usageLimit === null && promotion.perVehicleLimit === null) return null;
  const plate = plateKeyOf(request.plate);
  // A limit per vehicle needs a plate to count by.
  if (promotion.perVehicleLimit !== null && !plate) return "NOT_APPLICABLE";
  const used = await uses(reader, eq(promotionRedemptionsTable.promotionId, promotion.id), plate);
  if (promotion.usageLimit !== null && used.total >= promotion.usageLimit) return "PROMOTION_USED_UP";
  return promotion.perVehicleLimit !== null && used.vehicle >= promotion.perVehicleLimit ? "VEHICLE_LIMIT" : null;
}

const asDiscount = (promotion: Promotion, voucher: Voucher | null, request: PromotionRequest): Discount => ({
  amount: discountOf(promotion, request.items), promotionId: promotion.id, voucherId: voucher?.id ?? null,
  snapshot: { promotionId: promotion.id, code: promotion.code, name: promotion.name, voucherCode: voucher?.code ?? null },
});

/**
 * The discount for one order: the voucher when the customer gives one, the named promotion, or else the open promotion
 * that takes off the most. Inside the transaction that creates the order pass `lock`, so two orders cannot share the
 * last use.
 */
export async function findDiscount(reader: Reader, request: PromotionRequest, choice: { voucherCode?: string | null; promotionCode?: string | null }, lock = false): Promise<{ discount: Discount | null; error?: undefined } | { error: PromotionError }> {
  const now = new Date();
  const [location] = request.locationId ? await reader.select({ partnerId: locationsTable.partnerId }).from(locationsTable).where(eq(locationsTable.id, request.locationId)).limit(1) : [];
  const partnerId = location?.partnerId ?? null;
  const load = async (where: ReturnType<typeof eq>) => {
    const query = reader.select().from(promotionsTable).where(where).limit(1);
    return (await (lock ? query.for("update") : query))[0];
  };
  if (choice.voucherCode?.trim()) {
    const [voucher] = await reader.select().from(promotionVouchersTable).where(eq(promotionVouchersTable.code, voucherKey(choice.voucherCode))).limit(1);
    const promotion = voucher && await load(eq(promotionsTable.id, voucher.promotionId));
    if (!voucher || !promotion) return { error: "VOUCHER_NOT_FOUND" };
    if (voucher.status !== "active" || (voucher.expiresAt && voucher.expiresAt <= now)) return { error: "VOUCHER_EXPIRED" };
    const problem = await problemOf(reader, promotion, request, partnerId, now);
    if (problem) return { error: problem };
    if (voucher.maxRedemptions !== null && (await uses(reader, eq(promotionRedemptionsTable.voucherId, voucher.id), null)).total >= voucher.maxRedemptions) return { error: "VOUCHER_USED_UP" };
    return { discount: asDiscount(promotion, voucher, request) };
  }
  if (choice.promotionCode?.trim()) {
    const promotion = await load(eq(promotionsTable.code, choice.promotionCode.trim().toUpperCase()));
    if (!promotion || promotion.requiresVoucher) return { error: "NOT_APPLICABLE" };
    const problem = await problemOf(reader, promotion, request, partnerId, now);
    return problem ? { error: problem } : { discount: asDiscount(promotion, null, request) };
  }
  const open = await reader.select().from(promotionsTable).where(and(
    eq(promotionsTable.status, "active"), eq(promotionsTable.requiresVoucher, false), lte(promotionsTable.startsAt, now),
    or(isNull(promotionsTable.endsAt), gt(promotionsTable.endsAt, now)), or(isNull(promotionsTable.partnerId), partnerId ? eq(promotionsTable.partnerId, partnerId) : sql`false`),
  )).orderBy(desc(promotionsTable.createdAt));
  for (const promotion of open.sort((a, b) => discountOf(b, request.items) - discountOf(a, request.items))) {
    if (!await problemOf(reader, promotion, request, partnerId, now)) return { discount: asDiscount(promotion, null, request) };
  }
  return { discount: null };
}

export async function recordRedemption(tx: Tx, orderId: number, discount: Discount, who: { customerId: number | null; plate: string | null }) {
  await tx.insert(promotionRedemptionsTable).values({
    promotionId: discount.promotionId, voucherId: discount.voucherId, orderId, customerId: who.customerId, plateKey: plateKeyOf(who.plate), amount: discount.amount.toFixed(2),
  });
}

/** Uses that still count, per promotion or voucher, for the management pages. */
export async function countUses(reader: Reader, by: "promotion" | "voucher") {
  const key = by === "promotion" ? promotionRedemptionsTable.promotionId : promotionRedemptionsTable.voucherId;
  const rows = await reader.select({ id: key, uses: sql<number>`count(*)::int`, amount: sql<number>`sum(${promotionRedemptionsTable.amount})::float` }).from(promotionRedemptionsTable)
    .innerJoin(washOrdersTable, eq(washOrdersTable.id, promotionRedemptionsTable.orderId))
    .innerJoin(washVisitsTable, eq(washVisitsTable.id, washOrdersTable.visitId))
    .leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id))
    .where(sql`${key} is not null and ${orderStatusSql} not in ('cancelled', 'failed')`).groupBy(key);
  return new Map(rows.map((row) => [row.id!, row]));
}
