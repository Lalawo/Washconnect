import { Router, type IRouter, type Response } from "express";
import { and, asc, count, desc, eq, ilike, or, sql } from "drizzle-orm";
import {
  appUsersTable, auditLogsTable, db, franchiseLocationMilestonesTable as milestones,
  franchiseLocationProposalsTable as proposals, locationsTable as locations, partnersTable as partners,
  siteCostsTable as costs, siteDocumentsTable as documents,
  siteDossierEventsTable as events, siteDossiersTable as dossiers,
} from "@workspace/db";
import {
  ActOnSiteCostBody, ActOnSiteCostParams, ActOnSiteCostResponse, CompleteSiteDocumentParams, CompleteSiteDocumentResponse,
  CreateSiteCostBody, CreateSiteCostParams, CreateSiteCostResponse, DownloadSiteDocumentParams,
  GetSiteDossierParams, GetSiteDossierResponse, ListSiteDossierTargetsQueryParams, ListSiteDossierTargetsResponse,
  OpenSiteDossierBody, OpenSiteDossierResponse, RequestSiteDocumentUploadBody, RequestSiteDocumentUploadParams,
  RequestSiteDocumentUploadResponse, ReviewSiteDocumentBody, ReviewSiteDocumentParams, ReviewSiteDocumentResponse,
  UpdateSiteCostBody, UpdateSiteCostParams, UpdateSiteCostResponse,
} from "@workspace/api-zod";
import { pipeline } from "node:stream/promises";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { dossierScope, resolveDossierTarget } from "../lib/siteDossierAccess";
import { DossierError, nextCostStatus, validateDocumentName } from "../lib/siteDossierPolicy";
import { siteDocumentStorage, type SiteDocumentStorage } from "../lib/siteDocumentStorage";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Dossier = typeof dossiers.$inferSelect;
const root = "/v1/franchise/site-development";
function context(res: Response) { return res.locals.accessContext as AccessContext; }
function parse<T>(schema: { parse: (value: unknown) => T }, value: unknown): T {
  try { return schema.parse(value); } catch { throw new DossierError(400, "Dữ liệu không hợp lệ. Kiểm tra các trường thông tin và mã hồ sơ."); }
}

async function dossierAccess(ctx: AccessContext, id: string, write = false) {
  const [dossier] = await db.select().from(dossiers).where(eq(dossiers.id, id));
  if (!dossier) throw new DossierError(404, "Không tìm thấy hồ sơ.");
  const target = await resolveDossierTarget(ctx, dossier.proposalId ? "proposal" : "site", dossier.proposalId ?? dossier.locationId!, write);
  if (target.partnerId !== dossier.partnerId) throw new DossierError(404, "Không tìm thấy hồ sơ trong phạm vi được cấp.");
  let canWrite = false;
  if (ctx.permissions.includes("tenancy.write")) {
    try {
      await resolveDossierTarget(ctx, dossier.proposalId ? "proposal" : "site", dossier.proposalId ?? dossier.locationId!, true);
      canWrite = true;
    } catch (error) { if (!(error instanceof DossierError && error.status === 404)) throw error; }
  }
  return { ...dossier, locationId: target.locationId, name: target.name, canWrite, canReview: ctx.isPlatformAdmin && canWrite };
}

async function audit(tx: Tx, dossier: Dossier, ctx: AccessContext, action: string, entityId: string, note: string,
  beforeData: Record<string, unknown> | null, afterData: Record<string, unknown> | null) {
  await tx.insert(events).values({ dossierId: dossier.id, actorId: ctx.user.id, action, entityId, note, beforeData, afterData });
  await tx.insert(auditLogsTable).values({
    userId: ctx.user.id, portalType: ctx.isPlatformAdmin ? "super_admin" : "partner", partnerId: dossier.partnerId,
    locationId: dossier.locationId, module: "site_development", action, entityType: "site_dossier", entityId,
    beforeData, afterData,
  });
}
async function validateMilestone(tx: Tx, dossier: Dossier, milestoneId?: string | null) {
  if (!milestoneId) return;
  const [milestone] = await tx.select({ proposalId: milestones.proposalId }).from(milestones).where(eq(milestones.id, milestoneId));
  if (!milestone || !dossier.proposalId || milestone.proposalId !== dossier.proposalId) {
    throw new DossierError(400, "Mốc tiến độ không thuộc hồ sơ site này.");
  }
}
async function lockDossier(tx: Tx, id: string) {
  await tx.select({ id: dossiers.id }).from(dossiers).where(eq(dossiers.id, id)).for("update");
}
function publicDocument(row: typeof documents.$inferSelect) {
  const { objectPath: _objectPath, createdBy: _createdBy, reviewedBy: _reviewedBy, ...view } = row;
  return view;
}

export function createSiteDossiersRouter(storage: SiteDocumentStorage = siteDocumentStorage): IRouter {
  const router: IRouter = Router();
  router.use(`${root}/dossier-targets`, requirePermission("franchise.read"));
  router.use(`${root}/dossiers`, requirePermission("franchise.read"));
  // Fail explicitly while the reviewed development migration has not been applied.
  router.use(`${root}/dossiers`, async (_req, res, next): Promise<void> => {
    try {
      const result = await db.execute(sql`select to_regclass('public.site_dossiers') is not null as ready`);
      if (!(result.rows[0] as { ready?: boolean })?.ready) {
        res.status(503).json({ error: "Chức năng ngân sách và hồ sơ đang chờ cập nhật cấu trúc database development.", code: "schema_not_ready" });
        return;
      }
      next();
    } catch (error) { next(error); }
  });
  router.get(`${root}/dossier-targets`, async (req, res): Promise<void> => {
    const query = parse(ListSiteDossierTargetsQueryParams, req.query);
    if (!Number.isSafeInteger(query.offset) || query.offset > 10000) throw new DossierError(400, "Trang tìm kiếm không hợp lệ.");
    const scope = await dossierScope(context(res));
    const pattern = query.q?.trim() ? `%${query.q.trim()}%` : undefined;
    const p = await db.select({
      targetId: proposals.id, name: proposals.locationName, partnerName: partners.partnerName,
    }).from(proposals).innerJoin(partners, eq(proposals.partnerId, partners.id))
      .where(and(scope.proposal, pattern ? or(ilike(proposals.locationName, pattern), ilike(partners.partnerName, pattern)) : undefined))
      .orderBy(asc(proposals.locationName), asc(proposals.id)).limit(query.offset + 51);
    const l = await db.select({
      targetId: locations.id, name: locations.locationName, partnerName: partners.partnerName,
    }).from(locations).innerJoin(partners, eq(locations.partnerId, partners.id))
      .where(and(scope.location, pattern ? or(ilike(locations.locationName, pattern), ilike(partners.partnerName, pattern)) : undefined))
      .orderBy(asc(locations.locationName), asc(locations.id)).limit(query.offset + 51);
    const items = [...p.map(x => ({ ...x, targetType: "proposal" as const })), ...l.map(x => ({ ...x, targetType: "site" as const }))]
      .sort((a, b) => a.name.localeCompare(b.name) || a.targetId.localeCompare(b.targetId));
    res.json(ListSiteDossierTargetsResponse.parse({ items: items.slice(query.offset, query.offset + 50), hasMore: items.length > query.offset + 50 }));
  });
  router.post(`${root}/dossiers`, async (req, res): Promise<void> => {
    const input = parse(OpenSiteDossierBody, req.body);
    const ctx = context(res);
    const target = await resolveDossierTarget(ctx, input.targetType, input.targetId);
    const id = await db.transaction(async tx => {
      const key = target.proposalId ?? target.locationId!;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`site-dossier:${key}`}, 0))`);
      const existing = await tx.select().from(dossiers).where(or(
        target.proposalId ? eq(dossiers.proposalId, target.proposalId) : sql`false`,
        target.locationId ? eq(dossiers.locationId, target.locationId) : sql`false`,
      )).for("update");
      if (existing.length > 1) throw new DossierError(409, "Đề xuất và site đã có hai hồ sơ ngân sách riêng. Cần đối chiếu trước khi tiếp tục.");
      if (existing[0]) {
        if (existing[0].partnerId !== target.partnerId) throw new DossierError(409, "Đối tác của hồ sơ đã thay đổi; cần đối chiếu ngân sách.");
        await tx.update(dossiers).set({ proposalId: target.proposalId, locationId: target.locationId }).where(eq(dossiers.id, existing[0].id));
        return existing[0].id;
      }
      const [created] = await tx.insert(dossiers).values({ ...target, createdBy: ctx.user.id }).returning();
      await audit(tx, created!, ctx, "dossier_opened", created!.id, "", null, { proposalId: target.proposalId, locationId: target.locationId });
      return created!.id;
    });
    res.json(OpenSiteDossierResponse.parse(await dossierAccess(ctx, id)));
  });
  router.get(`${root}/dossiers/:id`, async (req, res): Promise<void> => {
    const { id } = parse(GetSiteDossierParams, req.params);
    const dossier = await dossierAccess(context(res), id);
    const [costRows, docRows, history, milestoneRows] = await Promise.all([
      db.select().from(costs).where(eq(costs.dossierId, id)).orderBy(desc(costs.createdAt)),
      db.select().from(documents).where(eq(documents.dossierId, id)).orderBy(desc(documents.createdAt)),
      db.select({ id: events.id, action: events.action, entityId: events.entityId, actorName: appUsersTable.displayName, note: events.note, createdAt: events.createdAt })
        .from(events).leftJoin(appUsersTable, eq(events.actorId, appUsersTable.id)).where(eq(events.dossierId, id))
        .orderBy(desc(events.createdAt), desc(events.id)).limit(100),
      dossier.proposalId ? db.select({ id: milestones.id, name: milestones.name }).from(milestones).where(eq(milestones.proposalId, dossier.proposalId)) : [],
    ]);
    res.json(GetSiteDossierResponse.parse({
      dossier, costs: costRows, documents: docRows.map(publicDocument), history, milestones: milestoneRows,
      plannedTotal: costRows.reduce((sum, row) => sum + row.plannedAmount, 0),
      actualTotal: costRows.reduce((sum, row) => sum + row.actualAmount, 0),
      approvedBudget: costRows.filter(row => row.status === "approved").reduce((sum, row) => sum + row.plannedAmount, 0),
    }));
  });
  router.post(`${root}/dossiers/:id/costs`, requirePermission("tenancy.write"), async (req, res): Promise<void> => {
    const { id } = parse(CreateSiteCostParams, req.params);
    const data = parse(CreateSiteCostBody, req.body);
    if (![data.plannedAmount, data.actualAmount].every(Number.isSafeInteger)) throw new DossierError(400, "Số tiền VND phải là số nguyên.");
    if (data.title.trim().length < 2) throw new DossierError(400, "Tên hạng mục cần ít nhất 2 ký tự.");
    const ctx = context(res);
    const dossier = await dossierAccess(ctx, id, true);
    const saved = await db.transaction(async tx => {
      await lockDossier(tx, id);
      if ((await tx.select({ n: count() }).from(costs).where(eq(costs.dossierId, id)))[0]!.n >= 200) throw new DossierError(409, "Hồ sơ đã đạt giới hạn 200 hạng mục.");
      await validateMilestone(tx, dossier, data.milestoneId);
      const [row] = await tx.insert(costs).values({ ...data, title: data.title.trim(), dossierId: id, createdBy: ctx.user.id }).returning();
      await audit(tx, dossier, ctx, "cost_created", row!.id, data.notes ?? "", null, row!);
      return row!;
    });
    res.status(201).json(CreateSiteCostResponse.parse(saved));
  });
  router.put(`${root}/dossiers/:id/costs/:costId`, requirePermission("tenancy.write"), async (req, res): Promise<void> => {
    const { id, costId } = parse(UpdateSiteCostParams, req.params);
    const { version, ...data } = parse(UpdateSiteCostBody, req.body);
    if (![version, data.plannedAmount, data.actualAmount].every(Number.isSafeInteger)) throw new DossierError(400, "Phiên bản và số tiền VND phải là số nguyên.");
    if (data.title.trim().length < 2) throw new DossierError(400, "Tên hạng mục cần ít nhất 2 ký tự.");
    const ctx = context(res);
    const dossier = await dossierAccess(ctx, id, true);
    const saved = await db.transaction(async tx => {
      await lockDossier(tx, id);
      const [before] = await tx.select().from(costs).where(and(eq(costs.id, costId), eq(costs.dossierId, id))).for("update");
      if (!before) throw new DossierError(404, "Không tìm thấy hạng mục.");
      if (before.version !== version || !["draft", "rejected"].includes(before.status)) throw new DossierError(409, "Hạng mục đã thay đổi hoặc không còn cho phép sửa. Hãy tải lại.");
      await validateMilestone(tx, dossier, data.milestoneId);
      const [row] = await tx.update(costs).set({ ...data, milestoneId: data.milestoneId ?? null, notes: data.notes ?? "",
        title: data.title.trim(), status: "draft", reviewNote: "", reviewedBy: null, version: version + 1, updatedAt: new Date() }).where(eq(costs.id, costId)).returning();
      await audit(tx, dossier, ctx, "cost_updated", costId, "", before, row!);
      return row!;
    });
    res.json(UpdateSiteCostResponse.parse(saved));
  });
  router.post(`${root}/dossiers/:id/costs/:costId/action`, requirePermission("tenancy.write"), async (req, res): Promise<void> => {
    const { id, costId } = parse(ActOnSiteCostParams, req.params);
    const data = parse(ActOnSiteCostBody, req.body);
    if (!Number.isSafeInteger(data.version)) throw new DossierError(400, "Phiên bản không hợp lệ.");
    const ctx = context(res);
    const dossier = await dossierAccess(ctx, id, true);
    const saved = await db.transaction(async tx => {
      await lockDossier(tx, id);
      const [before] = await tx.select().from(costs).where(and(eq(costs.id, costId), eq(costs.dossierId, id))).for("update");
      if (!before) throw new DossierError(404, "Không tìm thấy hạng mục.");
      if (before.version !== data.version) throw new DossierError(409, "Hạng mục vừa thay đổi. Hãy tải lại.");
      const status = nextCostStatus(before.status, data.action, dossier.canReview, data.note);
      const [row] = await tx.update(costs).set({ status, version: before.version + 1, reviewNote: data.action === "submit" ? "" : data.note?.trim() ?? "",
        reviewedBy: data.action === "submit" ? null : ctx.user.id, updatedAt: new Date() }).where(eq(costs.id, costId)).returning();
      await audit(tx, dossier, ctx, `cost_${status}`, costId, data.note?.trim() ?? "", before, row!);
      return row!;
    });
    res.json(ActOnSiteCostResponse.parse(saved));
  });
  router.post(`${root}/dossiers/:id/documents`, requirePermission("tenancy.write"), async (req, res): Promise<void> => {
    const { id } = parse(RequestSiteDocumentUploadParams, req.params);
    const data = parse(RequestSiteDocumentUploadBody, req.body);
    if (!Number.isSafeInteger(data.size)) throw new DossierError(400, "Kích thước tệp không hợp lệ.");
    validateDocumentName(data.name, data.contentType);
    const ctx = context(res);
    const dossier = await dossierAccess(ctx, id, true);
    const reservation = await storage.reserve();
    const docId = await db.transaction(async tx => {
      await lockDossier(tx, id);
      if ((await tx.select({ n: count() }).from(documents).where(eq(documents.dossierId, id)))[0]!.n >= 200) throw new DossierError(409, "Hồ sơ đã đạt giới hạn 200 tài liệu.");
      await validateMilestone(tx, dossier, data.milestoneId);
      const [doc] = await tx.insert(documents).values({ ...data, dossierId: id, objectPath: reservation.objectPath, createdBy: ctx.user.id }).returning();
      await audit(tx, dossier, ctx, "document_upload_requested", doc!.id, "", null, publicDocument(doc!));
      return doc!.id;
    });
    res.status(201).json(RequestSiteDocumentUploadResponse.parse({ documentId: docId, uploadURL: reservation.uploadURL }));
  });
  router.post(`${root}/dossiers/:id/documents/:documentId/complete`, requirePermission("tenancy.write"), async (req, res): Promise<void> => {
    const { id, documentId } = parse(CompleteSiteDocumentParams, req.params);
    const ctx = context(res);
    const dossier = await dossierAccess(ctx, id, true);
    const saved = await db.transaction(async tx => {
      await lockDossier(tx, id);
      const [doc] = await tx.select().from(documents).where(and(eq(documents.id, documentId), eq(documents.dossierId, id))).for("update");
      if (!doc || doc.createdBy !== ctx.user.id) throw new DossierError(404, "Không tìm thấy phiên tải của bạn.");
      if (doc.status !== "uploading") return doc;
      const objectPath = await storage.seal({ ...doc, ownerId: ctx.user.id });
      const [row] = await tx.update(documents).set({ status: "submitted", objectPath, version: doc.version + 1 }).where(eq(documents.id, doc.id)).returning();
      await audit(tx, dossier, ctx, "document_submitted", doc.id, "", publicDocument(doc), publicDocument(row!));
      return row!;
    });
    res.json(CompleteSiteDocumentResponse.parse(publicDocument(saved)));
  });
  router.post(`${root}/dossiers/:id/documents/:documentId/review`, requirePermission("tenancy.write", { platformOnly: true }), async (req, res): Promise<void> => {
    const { id, documentId } = parse(ReviewSiteDocumentParams, req.params);
    const data = parse(ReviewSiteDocumentBody, req.body);
    if (!Number.isSafeInteger(data.version)) throw new DossierError(400, "Phiên bản không hợp lệ.");
    if (data.action === "submit") throw new DossierError(400, "Tài liệu được gửi duyệt sau khi tải tệp hoàn tất.");
    const ctx = context(res);
    const dossier = await dossierAccess(ctx, id, true);
    const saved = await db.transaction(async tx => {
      await lockDossier(tx, id);
      const [doc] = await tx.select().from(documents).where(and(eq(documents.id, documentId), eq(documents.dossierId, id))).for("update");
      if (!doc) throw new DossierError(404, "Không tìm thấy tài liệu.");
      if (doc.version !== data.version) throw new DossierError(409, "Tài liệu vừa thay đổi. Hãy tải lại.");
      const status = nextCostStatus(doc.status, data.action, dossier.canReview, data.note);
      const [row] = await tx.update(documents).set({ status, reviewNote: data.note?.trim() ?? "", reviewedBy: ctx.user.id, version: doc.version + 1 }).where(eq(documents.id, doc.id)).returning();
      await audit(tx, dossier, ctx, `document_${status}`, doc.id, data.note?.trim() ?? "", publicDocument(doc), publicDocument(row!));
      return row!;
    });
    res.json(ReviewSiteDocumentResponse.parse(publicDocument(saved)));
  });
  router.get(`${root}/dossiers/:id/documents/:documentId/download`, async (req, res): Promise<void> => {
    const { id, documentId } = parse(DownloadSiteDocumentParams, req.params);
    const ctx = context(res);
    const dossier = await dossierAccess(ctx, id);
    const [doc] = await db.select().from(documents).where(and(eq(documents.id, documentId), eq(documents.dossierId, id)));
    if (!doc || doc.status === "uploading") throw new DossierError(404, "Chưa có tài liệu để tải.");
    const stream = await storage.read(doc.objectPath);
    await db.transaction(tx => audit(tx, dossier, ctx, "document_downloaded", doc.id, "", null, { documentId: doc.id, name: doc.name }));
    res.set({ "Content-Type": "application/octet-stream", "Content-Length": String(doc.size),
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(doc.name).replace(/['()]/g, c => `%${c.charCodeAt(0).toString(16)}`)}` });
    await pipeline(stream, res);
  });
  router.use((error: unknown, req: Parameters<Parameters<typeof router.get>[1]>[0], res: Response, next: (error?: unknown) => void) => {
    if (res.headersSent) { next(error); return; }
    if (error instanceof DossierError) { res.status(error.status).json({ error: error.message }); return; }
    req.log?.error({ err: error }, "Site dossier request failed");
    res.status(500).json({ error: "Không thể xử lý hồ sơ site lúc này. Vui lòng thử lại." });
  });
  return router;
}
export default createSiteDossiersRouter();
