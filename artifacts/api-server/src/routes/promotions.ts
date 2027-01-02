import { randomBytes } from "node:crypto";
import { Router, type IRouter, type Response } from "express";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  CreatePromotionBody, CreatePromotionVouchersBody, ListPromotionsResponse, ListPromotionVouchersParams, ListPromotionVouchersResponse, RevokePromotionVoucherParams, RevokePromotionVoucherResponse, SetPromotionStatusBody,
  SetPromotionStatusParams, SetPromotionStatusResponse, UpdatePromotionBody, UpdatePromotionParams,
} from "@workspace/api-zod";
import { db, locationsTable, partnersTable, promotionsTable, promotionVouchersTable, serviceCatalogItemsTable, vehicleTypesTable, type Promotion } from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { countUses, voucherKey } from "../lib/promotions";
import { canManagePartnerProfile, recordTenancyAudit, scopedPartnerIds } from "./tenancy";

/** Promotions and their voucher codes. A partner drafts for its own stations; only the platform switches one on. */
const router: IRouter = Router();
const ctx = (res: Response) => res.locals.accessContext as AccessContext;
const missing = (res: Response) => { res.status(404).json({ error: "Không tìm thấy khuyến mãi.", code: "RESOURCE_NOT_FOUND" }); };
const isDuplicate = (error: unknown, depth = 0): boolean => Boolean(error && typeof error === "object" && depth < 5 && ((error as { code?: string }).code === "23505" || isDuplicate((error as { cause?: unknown }).cause, depth + 1)));
const number = (value: string | null) => value === null ? null : Number(value);
const manages = (context: AccessContext, promotion: Pick<Promotion, "partnerId">) => promotion.partnerId ? canManagePartnerProfile(context, promotion.partnerId) : Promise.resolve(context.isPlatformAdmin);

async function views(context: AccessContext, where?: ReturnType<typeof and>) {
  const rows = await db.select({ promotion: promotionsTable, partnerName: partnersTable.partnerName, voucherCount: sql<number>`(select count(*)::int from promotion_vouchers v where v.promotion_id = ${promotionsTable.id})` })
    .from(promotionsTable).leftJoin(partnersTable, eq(partnersTable.id, promotionsTable.partnerId)).where(where).orderBy(desc(promotionsTable.createdAt)).limit(500);
  const uses = rows.length ? await countUses(db, "promotion") : new Map<string, { uses: number; amount: number }>(), managed = new Map<string | null, boolean>();
  for (const { promotion } of rows) if (!managed.has(promotion.partnerId)) managed.set(promotion.partnerId, await manages(context, promotion));
  return rows.map(({ promotion, ...rest }) => ({
    ...promotion, ...rest, discountValue: Number(promotion.discountValue), maxDiscount: number(promotion.maxDiscount), minOrderAmount: Number(promotion.minOrderAmount),
    uses: uses.get(promotion.id)?.uses ?? 0, discountGiven: uses.get(promotion.id)?.amount ?? 0,
    // Terms the platform approved stay as approved: a partner changes them only while the promotion is a draft.
    canEdit: promotion.status !== "ended" && managed.get(promotion.partnerId) === true && (context.isPlatformAdmin || promotion.status === "draft"),
    canActivate: context.isPlatformAdmin,
  }));
}
const view = async (context: AccessContext, id: string) => (await views(context, eq(promotionsTable.id, id)))[0]!;

async function find(context: AccessContext, id: string) {
  const [row] = await db.select().from(promotionsTable).where(eq(promotionsTable.id, id)).limit(1);
  return row && await manages(context, row) ? row : null;
}

router.get("/v1/promotions", requirePermission("tenancy.read"), async (_req, res): Promise<void> => {
  const context = ctx(res), ids = await scopedPartnerIds(context);
  res.json(ListPromotionsResponse.parse(await views(context, ids ? and(or(isNull(promotionsTable.partnerId), ids.length ? inArray(promotionsTable.partnerId, ids) : undefined)) : undefined)));
});

type Input = typeof CreatePromotionBody._output;
async function readInput(context: AccessContext, input: Input): Promise<{ values: typeof promotionsTable.$inferInsert; problem?: undefined } | { problem: string; status: number }> {
  const code = input.code.trim().toUpperCase(), partnerId = input.partnerId ?? null;
  const serviceCodes = [...new Set(input.serviceCodes)], vehicleTypeCodes = [...new Set(input.vehicleTypeCodes)], locationIds = [...new Set(input.locationIds)];
  const startsAt = new Date(input.startsAt), endsAt = input.endsAt ? new Date(input.endsAt) : null;
  if (!await manages(context, { partnerId })) return { problem: "Không có quyền tạo khuyến mãi trong phạm vi này.", status: 403 };
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) return { problem: "Mã chương trình chỉ gồm chữ không dấu, số, gạch nối, từ 3 đến 30 ký tự.", status: 400 };
  if (input.discountType === "percent" && input.discountValue > 100) return { problem: "Mức giảm theo phần trăm không quá 100%.", status: 400 };
  if (endsAt && endsAt <= startsAt) return { problem: "Ngày kết thúc phải sau ngày bắt đầu.", status: 400 };
  const [services, types, places] = await Promise.all([
    serviceCodes.length ? db.select({ id: serviceCatalogItemsTable.id }).from(serviceCatalogItemsTable).where(inArray(serviceCatalogItemsTable.code, serviceCodes)) : Promise.resolve([]),
    vehicleTypeCodes.length ? db.select({ id: vehicleTypesTable.typeCode }).from(vehicleTypesTable).where(inArray(vehicleTypesTable.typeCode, vehicleTypeCodes)) : [],
    locationIds.length ? db.select({ id: locationsTable.id, partnerId: locationsTable.partnerId }).from(locationsTable).where(inArray(locationsTable.id, locationIds)) : Promise.resolve([] as Array<{ id: string; partnerId: string | null }>),
  ]);
  if (services.length !== serviceCodes.length || types.length !== vehicleTypeCodes.length) return { problem: "Có dịch vụ hoặc loại xe không còn trong danh mục.", status: 400 };
  if (places.length !== locationIds.length || (partnerId && places.some((place) => place.partnerId !== partnerId))) return { problem: "Có trạm không thuộc phạm vi của chương trình.", status: 400 };
  return { values: {
    code, name: input.name.trim(), description: input.description.trim(), partnerId, discountType: input.discountType, discountValue: String(input.discountValue), maxDiscount: input.maxDiscount === null ? null : String(input.maxDiscount),
    minOrderAmount: String(input.minOrderAmount), serviceCodes, vehicleTypeCodes, locationIds, salesChannels: [...new Set(input.salesChannels)], requiresVoucher: input.requiresVoucher, startsAt, endsAt, usageLimit: input.usageLimit, perVehicleLimit: input.perVehicleLimit,
  } };
}
const badInput = (res: Response) => { res.status(400).json({ error: "Thông tin khuyến mãi chưa đầy đủ hoặc không hợp lệ." }); };

router.post("/v1/promotions", requirePermission("tenancy.write"), async (req, res): Promise<void> => {
  const body = CreatePromotionBody.safeParse(req.body), context = ctx(res);
  if (!body.success) { badInput(res); return; }
  const input = await readInput(context, body.data);
  if (input.problem !== undefined) { res.status(input.status).json({ error: input.problem }); return; }
  try {
    const [row] = await db.insert(promotionsTable).values({ ...input.values, createdBy: context.user.id }).returning();
    await recordTenancyAudit(context, "create", "promotion", row!.id, { ...body.data, code: row!.code });
    res.status(201).json(SetPromotionStatusResponse.parse(await view(context, row!.id)));
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    res.status(409).json({ error: "Mã chương trình này đã có." });
  }
});

router.put("/v1/promotions/:promotionId", requirePermission("tenancy.write"), async (req, res): Promise<void> => {
  const params = UpdatePromotionParams.safeParse(req.params), body = UpdatePromotionBody.safeParse(req.body), context = ctx(res);
  const row = params.success ? await find(context, params.data.promotionId) : null;
  if (!row) { missing(res); return; }
  if (!body.success) { badInput(res); return; }
  if (!(await view(context, row.id)).canEdit) { res.status(409).json({ error: row.status === "ended" ? "Chương trình đã kết thúc nên không sửa được." : "Chương trình đã được nền tảng duyệt. Hãy tạo chương trình mới nếu cần điều kiện khác." }); return; }
  const input = await readInput(context, body.data);
  if (input.problem !== undefined) { res.status(input.status).json({ error: input.problem }); return; }
  try {
    await db.update(promotionsTable).set({ ...input.values, updatedAt: new Date() }).where(eq(promotionsTable.id, row.id));
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    res.status(409).json({ error: "Mã chương trình này đã có." }); return;
  }
  await recordTenancyAudit(context, "update", "promotion", row.id, { ...body.data }, { ...row });
  res.json(SetPromotionStatusResponse.parse(await view(context, row.id)));
});

router.post("/v1/promotions/:promotionId/status", requirePermission("tenancy.write"), async (req, res): Promise<void> => {
  const params = SetPromotionStatusParams.safeParse(req.params), body = SetPromotionStatusBody.safeParse(req.body), context = ctx(res);
  const row = params.success ? await find(context, params.data.promotionId) : null;
  if (!row) { missing(res); return; }
  if (!body.success) { badInput(res); return; }
  const { status } = body.data;
  if (status === "active" && !context.isPlatformAdmin) { res.status(403).json({ error: "Nền tảng duyệt và bật khuyến mãi. Bạn có thể tạm dừng hoặc kết thúc.", code: "SCOPE_DENIED" }); return; }
  if (row.status === "ended" || (status === "paused" && row.status !== "active")) { res.status(409).json({ error: "Không chuyển được trạng thái của chương trình này." }); return; }
  await db.update(promotionsTable).set({ status, updatedAt: new Date() }).where(and(eq(promotionsTable.id, row.id), eq(promotionsTable.status, row.status)));
  await recordTenancyAudit(context, "update", "promotion", row.id, { status }, { status: row.status });
  res.json(SetPromotionStatusResponse.parse(await view(context, row.id)));
});

async function voucherViews(where: ReturnType<typeof eq>) {
  const rows = await db.select().from(promotionVouchersTable).where(where).orderBy(desc(promotionVouchersTable.createdAt), promotionVouchersTable.code).limit(2000), uses = rows.length ? await countUses(db, "voucher") : null;
  return rows.map((row) => ({ ...row, uses: uses?.get(row.id)?.uses ?? 0 }));
}

router.get("/v1/promotions/:promotionId/vouchers", requirePermission("tenancy.read"), async (req, res): Promise<void> => {
  const params = ListPromotionVouchersParams.safeParse(req.params), row = params.success ? await find(ctx(res), params.data.promotionId) : null;
  if (!row) { missing(res); return; }
  res.json(ListPromotionVouchersResponse.parse(await voucherViews(eq(promotionVouchersTable.promotionId, row.id))));
});

/** Letters and digits nobody mixes up when typing at a kiosk. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const randomCode = () => Array.from(randomBytes(8), (byte) => ALPHABET[byte % ALPHABET.length]).join("");

router.post("/v1/promotions/:promotionId/vouchers", requirePermission("tenancy.write"), async (req, res): Promise<void> => {
  const params = ListPromotionVouchersParams.safeParse(req.params), body = CreatePromotionVouchersBody.safeParse(req.body), context = ctx(res);
  const row = params.success ? await find(context, params.data.promotionId) : null;
  if (!row) { missing(res); return; }
  if (!body.success) { res.status(400).json({ error: "Số lượng mã hoặc số lượt dùng không hợp lệ." }); return; }
  if (row.status === "ended") { res.status(409).json({ error: "Chương trình đã kết thúc nên không phát thêm mã." }); return; }
  const named = body.data.code?.trim() ? voucherKey(body.data.code) : null;
  if (named !== null && (named.length < 4 || body.data.count !== 1)) { res.status(400).json({ error: "Mã tự đặt gồm ít nhất 4 chữ hoặc số và tạo từng mã một." }); return; }
  const values = Array.from({ length: body.data.count }, () => ({ promotionId: row.id, code: named ?? randomCode(), maxRedemptions: body.data.maxRedemptions, expiresAt: body.data.expiresAt ? new Date(body.data.expiresAt) : null, createdBy: context.user.id }));
  try {
    const created = await db.insert(promotionVouchersTable).values(values).returning();
    await recordTenancyAudit(context, "create", "promotion_voucher", row.id, { promotion: row.code, count: created.length, maxRedemptions: body.data.maxRedemptions });
    res.status(201).json(ListPromotionVouchersResponse.parse(created.map((item) => ({ ...item, uses: 0 }))));
  } catch (error) {
    if (!isDuplicate(error)) throw error;
    res.status(409).json({ error: named ? "Mã này đã có." : "Có mã bị trùng. Hãy bấm tạo lại." });
  }
});

router.post("/v1/promotion-vouchers/:voucherId/revoke", requirePermission("tenancy.write"), async (req, res): Promise<void> => {
  const params = RevokePromotionVoucherParams.safeParse(req.params), context = ctx(res);
  const [voucher] = params.success ? await db.select().from(promotionVouchersTable).where(eq(promotionVouchersTable.id, params.data.voucherId)).limit(1) : [];
  const row = voucher && await find(context, voucher.promotionId);
  if (!voucher || !row) { missing(res); return; }
  await db.update(promotionVouchersTable).set({ status: "revoked" }).where(eq(promotionVouchersTable.id, voucher.id));
  await recordTenancyAudit(context, "update", "promotion_voucher", row.id, { promotion: row.code, code: voucher.code, status: "revoked" }, { status: voucher.status });
  res.json(RevokePromotionVoucherResponse.parse((await voucherViews(eq(promotionVouchersTable.id, voucher.id)))[0]));
});

export default router;
