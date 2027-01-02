import { Router, type IRouter } from "express";
import { and, count, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import {
  AddFranchiseLocationMilestoneBody, GetSiteDevelopmentPipelineResponse, ListLocationStatusHistoryQueryParams, ListLocationStatusHistoryResponse,
  UpdateFranchiseLocationMilestoneBody, UpdateFranchiseLocationMilestoneParams, UpdateFranchiseLocationMilestoneResponse,
} from "@workspace/api-zod";
import {
  db, appUsersTable, auditLogsTable, deviceRequirementAssignmentsTable, franchiseLocationMilestonesTable, franchiseLocationProposalEventsTable, franchiseLocationProposalsTable,
  locationsTable, locationStatusHistoriesTable, partnersTable, siteCostsTable, siteDevelopmentTasksTable, siteDocumentsTable, siteDossiersTable,
  stationResourceChangeRequestsTable, stationResourceGenerationsTable, stationResourceItemsTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { isValidCalendarDate } from "../lib/franchiseLocationDevelopmentPolicy";
import { developmentStage, vietnamToday } from "../lib/siteDevelopmentPolicy";
import { loadProposal } from "./franchiseLocationDevelopment";
import { canManagePartnerProfile, scopedPartnerIds, visibleLocations } from "./tenancy";

/** Where every new station stands, what waits for a decision, and progress recorded after a proposal was approved. */
const router: IRouter = Router();
const open = ["unassigned", "setup", "ready"];
const MAX_MILESTONES = 20;

router.get("/v1/franchise/site-development/pipeline", requirePermission("franchise.read"), async (_req, res, next): Promise<void> => {
  try {
    const partnerIds = await scopedPartnerIds(res.locals.accessContext as AccessContext);
    if (partnerIds && !partnerIds.length) { res.json({ projects: [], approvals: [] }); return; }
    const mine = (column: typeof partnersTable.id | typeof locationsTable.partnerId | typeof franchiseLocationProposalsTable.partnerId | typeof siteDossiersTable.partnerId) =>
      partnerIds ? inArray(column, partnerIds) : undefined;

    const [proposals, sites] = await Promise.all([
      db.select({ proposal: franchiseLocationProposalsTable, partnerName: partnersTable.partnerName }).from(franchiseLocationProposalsTable)
        .innerJoin(partnersTable, eq(partnersTable.id, franchiseLocationProposalsTable.partnerId))
        .where(and(mine(franchiseLocationProposalsTable.partnerId), sql`${franchiseLocationProposalsTable.status} <> 'rejected'`)),
      db.select({ site: locationsTable, partnerName: partnersTable.partnerName }).from(locationsTable)
        .leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
        .where(and(mine(locationsTable.partnerId), inArray(locationsTable.status, open))),
    ]);
    const proposalOfSite = new Map(proposals.flatMap(({ proposal }) => proposal.locationId ? [[proposal.locationId, proposal] as const] : []));
    const waitingProposals = proposals.filter(({ proposal }) => proposal.status !== "approved");
    const siteIds = sites.map(({ site }) => site.id), proposalIds = proposals.map(({ proposal }) => proposal.id);

    const [milestones, tasks, generations, devices, launches, changes, dossiers] = await Promise.all([
      db.select({ proposalId: franchiseLocationMilestonesTable.proposalId, total: count(), completed: sql<number>`count(*) filter (where ${franchiseLocationMilestonesTable.status} = 'completed')::int` })
        .from(franchiseLocationMilestonesTable).where(inArray(franchiseLocationMilestonesTable.proposalId, proposalIds)).groupBy(franchiseLocationMilestonesTable.proposalId),
      db.select({
        proposalId: siteDevelopmentTasksTable.proposalId, locationId: siteDevelopmentTasksTable.locationId, status: siteDevelopmentTasksTable.status,
        type: siteDevelopmentTasksTable.taskType, required: siteDevelopmentTasksTable.required, dueDate: siteDevelopmentTasksTable.dueDate,
      }).from(siteDevelopmentTasksTable).where(and(partnerIds ? inArray(siteDevelopmentTasksTable.partnerId, partnerIds) : undefined, notInArray(siteDevelopmentTasksTable.status, ["cancelled"]))),
      db.selectDistinct({ locationId: stationResourceGenerationsTable.locationId }).from(stationResourceGenerationsTable).where(inArray(stationResourceGenerationsTable.locationId, siteIds)),
      db.select({ locationId: stationResourceItemsTable.locationId, required: count(), paired: count(deviceRequirementAssignmentsTable.deviceId) }).from(stationResourceItemsTable)
        .leftJoin(deviceRequirementAssignmentsTable, and(eq(deviceRequirementAssignmentsTable.itemId, stationResourceItemsTable.id), eq(deviceRequirementAssignmentsTable.status, "active")))
        .where(and(inArray(stationResourceItemsTable.locationId, siteIds), eq(stationResourceItemsTable.kind, "device"), eq(stationResourceItemsTable.status, "active"), eq(stationResourceItemsTable.required, true)))
        .groupBy(stationResourceItemsTable.locationId),
      // The newest launch decision of each station, running ones included: a changed configuration needs approval again.
      db.selectDistinctOn([auditLogsTable.entityId], { locationId: auditLogsTable.entityId, action: auditLogsTable.action, createdAt: auditLogsTable.createdAt, name: locationsTable.locationName, partnerName: partnersTable.partnerName })
        .from(auditLogsTable).innerJoin(locationsTable, eq(sql`${locationsTable.id}::text`, auditLogsTable.entityId)).leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
        .where(and(eq(auditLogsTable.entityType, "site_launch"), mine(locationsTable.partnerId))).orderBy(auditLogsTable.entityId, desc(auditLogsTable.createdAt), desc(auditLogsTable.id)),
      db.select({ locationId: locationsTable.id, name: locationsTable.locationName, partnerName: partnersTable.partnerName, createdAt: stationResourceChangeRequestsTable.createdAt })
        .from(stationResourceChangeRequestsTable).innerJoin(locationsTable, eq(locationsTable.id, stationResourceChangeRequestsTable.locationId)).leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
        .where(and(eq(stationResourceChangeRequestsTable.status, "submitted"), mine(locationsTable.partnerId))),
      db.select({
        id: siteDossiersTable.id, name: sql<string>`coalesce(${locationsTable.locationName}, ${franchiseLocationProposalsTable.locationName})`, partnerName: partnersTable.partnerName,
        costs: sql<number>`(select count(*)::int from ${siteCostsTable} where ${siteCostsTable.dossierId} = ${siteDossiersTable.id} and ${siteCostsTable.status} = 'submitted')`,
        documents: sql<number>`(select count(*)::int from ${siteDocumentsTable} where ${siteDocumentsTable.dossierId} = ${siteDossiersTable.id} and ${siteDocumentsTable.status} = 'submitted')`,
        since: sql<string | null>`(select min(at) from (select ${siteCostsTable.updatedAt} as at from ${siteCostsTable} where ${siteCostsTable.dossierId} = ${siteDossiersTable.id} and ${siteCostsTable.status} = 'submitted' union all select ${siteDocumentsTable.createdAt} from ${siteDocumentsTable} where ${siteDocumentsTable.dossierId} = ${siteDossiersTable.id} and ${siteDocumentsTable.status} = 'submitted') as waiting)`,
      }).from(siteDossiersTable).innerJoin(partnersTable, eq(partnersTable.id, siteDossiersTable.partnerId))
        .leftJoin(locationsTable, eq(locationsTable.id, siteDossiersTable.locationId)).leftJoin(franchiseLocationProposalsTable, eq(franchiseLocationProposalsTable.id, siteDossiersTable.proposalId))
        .where(mine(siteDossiersTable.partnerId)),
    ]);

    const today = vietnamToday();
    const generated = new Set(generations.map((row) => row.locationId));
    const progress = (proposalId: string | null, locationId: string | null) => {
      const own = tasks.filter((task) => (locationId && task.locationId === locationId) || (proposalId && task.proposalId === proposalId));
      const unfinished = own.filter((task) => task.status !== "completed"), checklist = own.filter((task) => task.type === "launch_checklist" && task.required);
      const steps = milestones.find((row) => row.proposalId === proposalId), equipment = devices.find((row) => row.locationId === locationId);
      return {
        milestonesCompleted: steps?.completed ?? 0, milestonesTotal: steps?.total ?? 0,
        tasksOpen: unfinished.length, tasksOverdue: unfinished.filter((task) => task.dueDate && task.dueDate < today).length, tasksBlocked: unfinished.filter((task) => task.status === "blocked").length,
        checklistCompleted: checklist.filter((task) => task.status === "completed").length, checklistTotal: checklist.length,
        devicesRequired: equipment?.required ?? 0, devicesPaired: equipment?.paired ?? 0,
      };
    };
    const projects = [
      ...waitingProposals.map(({ proposal, partnerName }) => ({
        proposalId: proposal.id, locationId: null, name: proposal.locationName, code: null, partnerId: proposal.partnerId, partnerName, plannedOpeningDate: proposal.plannedOpeningDate,
        stage: proposal.status === "needs_information" ? "proposal_revision" : "proposal_review", ...progress(proposal.id, null),
      })),
      ...sites.map(({ site, partnerName }) => {
        const proposal = proposalOfSite.get(site.id);
        return {
          proposalId: proposal?.id ?? null, locationId: site.id, name: site.locationName, code: site.locationCode, partnerId: site.partnerId, partnerName,
          plannedOpeningDate: site.plannedOpeningDate ?? proposal?.plannedOpeningDate ?? null,
          stage: developmentStage({ hasPartner: Boolean(site.partnerId), hasResources: generated.has(site.id), status: site.status, launchAction: launches.find((row) => row.locationId === site.id)?.action }),
          ...progress(proposal?.id ?? null, site.id),
        };
      }),
    ].sort((a, b) => (a.plannedOpeningDate ?? "9999").localeCompare(b.plannedOpeningDate ?? "9999") || a.name.localeCompare(b.name));
    const approvals = [
      ...waitingProposals.filter(({ proposal }) => proposal.status === "submitted").map(({ proposal, partnerName }) => ({ kind: "proposal", targetId: proposal.id, name: proposal.locationName, partnerName, count: 1, requestedAt: proposal.submittedAt })),
      ...changes.map((row) => ({ kind: "resource_change", targetId: row.locationId, name: row.name, partnerName: row.partnerName, count: 1, requestedAt: row.createdAt })),
      ...launches.filter((row) => row.action === "submitted").map((row) => ({ kind: "launch", targetId: row.locationId, name: row.name, partnerName: row.partnerName, count: 1, requestedAt: row.createdAt })),
      ...dossiers.filter((row) => row.since).map((row) => ({ kind: "dossier", targetId: row.id, name: row.name, partnerName: row.partnerName, count: row.costs + row.documents, requestedAt: new Date(row.since!) })),
    ].sort((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime());
    res.json(GetSiteDevelopmentPipelineResponse.parse({ projects, approvals }));
  } catch (error) { next(error); }
});

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
class MilestoneError extends Error { constructor(readonly status: number, message: string) { super(message); } }

/** Locks the proposal and answers as if it did not exist when it belongs to another partner. */
async function writableProposal(tx: Tx, context: AccessContext, proposalId: string) {
  const [proposal] = await tx.select().from(franchiseLocationProposalsTable).where(eq(franchiseLocationProposalsTable.id, proposalId)).for("update");
  if (!proposal || !await canManagePartnerProfile(context, proposal.partnerId)) throw new MilestoneError(404, "Không tìm thấy đề xuất trong phạm vi được cấp.");
  if (proposal.status === "rejected") throw new MilestoneError(409, "Đề xuất đã bị từ chối nên không cập nhật tiến độ.");
  const [site] = proposal.locationId ? await tx.select({ opening: locationsTable.plannedOpeningDate }).from(locationsTable).where(eq(locationsTable.id, proposal.locationId)) : [];
  return { proposal, opening: site?.opening ?? proposal.plannedOpeningDate };
}
function checkDate(date: string, opening: string) {
  if (!isValidCalendarDate(date)) throw new MilestoneError(400, "Ngày của mốc không hợp lệ.");
  if (date > opening) throw new MilestoneError(400, "Ngày của mốc không được sau ngày khai trương dự kiến.");
}
const record = (tx: Tx, context: AccessContext, proposalId: string, action: string, beforeData: Record<string, unknown> | null, afterData: Record<string, unknown>) =>
  tx.insert(franchiseLocationProposalEventsTable).values({ proposalId, actorId: context.user.id, action, beforeData, afterData });

router.post("/v1/franchise/location-proposals/:id/milestones", requirePermission("tenancy.write"), async (req, res, next): Promise<void> => {
  try {
    const id = UpdateFranchiseLocationMilestoneParams.shape.id.safeParse(req.params.id), body = AddFranchiseLocationMilestoneBody.safeParse(req.body);
    if (!id.success || !body.success || body.data.name.trim().length < 2) { res.status(400).json({ error: "Nhập tên mốc từ 2 ký tự và ngày dự kiến." }); return; }
    const context = res.locals.accessContext as AccessContext;
    await db.transaction(async (tx) => {
      const { proposal, opening } = await writableProposal(tx, context, id.data);
      checkDate(body.data.plannedDate, opening);
      const name = body.data.name.trim();
      const existing = await tx.select({ name: franchiseLocationMilestonesTable.name }).from(franchiseLocationMilestonesTable).where(eq(franchiseLocationMilestonesTable.proposalId, proposal.id));
      if (existing.length >= MAX_MILESTONES) throw new MilestoneError(409, `Mỗi đề xuất có tối đa ${MAX_MILESTONES} mốc.`);
      if (existing.some((row) => row.name.toLocaleLowerCase("vi") === name.toLocaleLowerCase("vi"))) throw new MilestoneError(409, "Đã có mốc cùng tên.");
      await tx.insert(franchiseLocationMilestonesTable).values({ proposalId: proposal.id, name, plannedDate: body.data.plannedDate, notes: body.data.notes?.trim() ?? "", updatedBy: context.user.id });
      await record(tx, context, proposal.id, "milestone_added", null, { name, plannedDate: body.data.plannedDate });
    });
    res.status(201).json(UpdateFranchiseLocationMilestoneResponse.parse(await loadProposal(id.data)));
  } catch (error) { if (error instanceof MilestoneError) res.status(error.status).json({ error: error.message }); else next(error); }
});

router.patch("/v1/franchise/location-proposals/:id/milestones/:milestoneId", requirePermission("tenancy.write"), async (req, res, next): Promise<void> => {
  try {
    const params = UpdateFranchiseLocationMilestoneParams.safeParse(req.params), body = UpdateFranchiseLocationMilestoneBody.safeParse(req.body);
    if (!params.success || !body.success || !Object.keys(body.data).length) { res.status(400).json({ error: "Không có nội dung cần cập nhật." }); return; }
    const context = res.locals.accessContext as AccessContext, data = body.data;
    await db.transaction(async (tx) => {
      const { proposal, opening } = await writableProposal(tx, context, params.data.id);
      const [before] = await tx.select().from(franchiseLocationMilestonesTable)
        .where(and(eq(franchiseLocationMilestonesTable.id, params.data.milestoneId), eq(franchiseLocationMilestonesTable.proposalId, proposal.id)));
      if (!before) throw new MilestoneError(404, "Không tìm thấy mốc trong đề xuất này.");
      if (data.plannedDate && data.plannedDate !== before.plannedDate) checkDate(data.plannedDate, opening);
      const after = { plannedDate: data.plannedDate ?? before.plannedDate, status: data.status ?? before.status, notes: data.notes?.trim() ?? before.notes };
      if (after.plannedDate === before.plannedDate && after.status === before.status && after.notes === before.notes) return;
      await tx.update(franchiseLocationMilestonesTable).set({ ...after, updatedBy: context.user.id }).where(eq(franchiseLocationMilestonesTable.id, before.id));
      await record(tx, context, proposal.id, "milestone_updated", { name: before.name, plannedDate: before.plannedDate, status: before.status, notes: before.notes }, { name: before.name, ...after });
    });
    res.json(UpdateFranchiseLocationMilestoneResponse.parse(await loadProposal(params.data.id)));
  } catch (error) { if (error instanceof MilestoneError) res.status(error.status).json({ error: error.message }); else next(error); }
});

router.get("/v1/tenancy/location-status-history", requirePermission("tenancy.read"), async (req, res, next): Promise<void> => {
  try {
    const query = ListLocationStatusHistoryQueryParams.safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: query.error.message }); return; }
    const { locationId, status, limit, offset } = query.data, context = res.locals.accessContext as AccessContext;
    const visible = context.isPlatformAdmin ? null : (await visibleLocations(context, locationId)).map((row) => row.id);
    if (visible && !visible.length) { res.json({ items: [], total: 0, limit, offset }); return; }
    const where = and(
      visible ? inArray(locationStatusHistoriesTable.locationId, visible) : undefined, locationId ? eq(locationStatusHistoriesTable.locationId, locationId) : undefined,
      status ? eq(locationStatusHistoriesTable.nextStatus, status) : undefined,
    );
    const [[total], items] = await Promise.all([
      db.select({ value: count() }).from(locationStatusHistoriesTable).where(where),
      db.select({
        id: locationStatusHistoriesTable.id, locationId: locationsTable.id, locationName: locationsTable.locationName, locationCode: locationsTable.locationCode,
        previousStatus: locationStatusHistoriesTable.previousStatus, nextStatus: locationStatusHistoriesTable.nextStatus, reason: locationStatusHistoriesTable.reason,
        changedByName: appUsersTable.displayName, createdAt: locationStatusHistoriesTable.createdAt,
      }).from(locationStatusHistoriesTable).innerJoin(locationsTable, eq(locationsTable.id, locationStatusHistoriesTable.locationId))
        .leftJoin(appUsersTable, eq(appUsersTable.id, locationStatusHistoriesTable.changedBy)).where(where)
        .orderBy(desc(locationStatusHistoriesTable.createdAt), desc(locationStatusHistoriesTable.id)).limit(limit).offset(offset),
    ]);
    res.json(ListLocationStatusHistoryResponse.parse({ items, total: total!.value, limit, offset }));
  } catch (error) { next(error); }
});

export default router;
