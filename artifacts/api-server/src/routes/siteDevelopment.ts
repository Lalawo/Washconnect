import { syncSiteOperationServices } from "../lib/siteOperationServices";
import { Router, type IRouter } from "express";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  CreateSiteDevelopmentTaskBody,
  GetSiteDevelopmentOverviewResponse,
  GetSiteDevelopmentTaskParams,
  GetSiteDevelopmentTaskResponse,
  InitializeSiteLaunchChecklistParams,
  InitializeSiteLaunchChecklistResponse,
  ListSiteDevelopmentTasksQueryParams,
  ListSiteDevelopmentTasksResponse,
  UpdateSiteDevelopmentTaskBody,
  UpdateSiteDevelopmentTaskParams,
  UpdateSiteDevelopmentTaskResponse,
  GetSiteLaunchApprovalParams,
  GetSiteLaunchApprovalResponse,
  DecideSiteLaunchApprovalBody,
} from "@workspace/api-zod";
import {
  appUsersTable,
  auditLogsTable,
  db,
  franchiseLocationMilestonesTable,
  franchiseLocationProposalsTable,
  locationsTable,
  locationStatusHistoriesTable,
  branchesTable,
  partnersTable,
  siteDevelopmentTaskEventsTable,
  siteDevelopmentTasksTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import {
  siteDevelopmentTaskEventSnapshot,
  standardLaunchChecklist,
  vietnamToday,
} from "../lib/siteDevelopmentPolicy";
import { isValidCalendarDate } from "../lib/franchiseLocationDevelopmentPolicy";
import { siteLaunchState } from "../lib/siteLaunchApproval";
import {
  canManageLocation,
  canManagePartnerProfile,
  scopedPartnerIds,
} from "./tenancy";

const router: IRouter = Router();
type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type TaskStatus = "not_started" | "in_progress" | "blocked" | "completed" | "cancelled";
type TaskType = "development" | "launch_checklist";

router.get("/v1/franchise/locations/:locationId/launch-approval", requirePermission("franchise.read"), async (req, res): Promise<void> => {
  const params = GetSiteLaunchApprovalParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: params.error.message }); return; }
  const [location] = await db.select().from(locationsTable).where(eq(locationsTable.id, params.data.locationId));
  if (!location || !await canManageLocation(contextFrom(res), location)) {
    res.status(404).json({ error: "Không tìm thấy địa điểm trong phạm vi được cấp." }); return;
  }
  res.json(GetSiteLaunchApprovalResponse.parse(await siteLaunchState(location.id)));
});

router.post("/v1/franchise/locations/:locationId/launch-approval", requirePermission("tenancy.write"), async (req, res): Promise<void> => {
  const params = GetSiteLaunchApprovalParams.safeParse(req.params);
  const parsed = DecideSiteLaunchApprovalBody.safeParse(req.body);
  if (!params.success || !parsed.success || parsed.data.note.trim().length < 3) {
    res.status(400).json({ error: "Chọn hành động và nhập ghi chú từ 3 ký tự." }); return;
  }
  const context = contextFrom(res);
  const [location] = await db.select().from(locationsTable).where(eq(locationsTable.id, params.data.locationId));
  if (!location || !await canManageLocation(context, location)) {
    res.status(404).json({ error: "Không tìm thấy địa điểm trong phạm vi được cấp." }); return;
  }
  if (parsed.data.action !== "submit" && !context.isPlatformAdmin) {
    res.status(403).json({ error: "Chỉ Super Admin được duyệt hoặc trả lại yêu cầu khai trương." }); return;
  }
  const result = await db.transaction(async tx => {
    await tx.select().from(locationsTable).where(eq(locationsTable.id, location.id)).for("update");
    const state = await siteLaunchState(location.id, tx);
    if (!state) return "Không tìm thấy địa điểm.";
    const action = parsed.data.action;
    if (action === "submit" && state.status === "submitted") return "Yêu cầu đang chờ duyệt.";
    if (action === "submit" && state.approvalValid) return "Trạm đã có phê duyệt hợp lệ.";
    if (action !== "submit" && state.status !== "submitted") return "Cần yêu cầu khai trương đang chờ duyệt.";
    if (action === "approve") {
      if (!state.ready) return `Chưa đủ điều kiện: ${state.checks.filter(check => !check.passed).map(check => check.title).join(", ")}.`;
    }
    await tx.insert(auditLogsTable).values({
      userId: context.user.id, portalType: context.isPlatformAdmin ? "super_admin" : "partner",
      partnerId: location.partnerId, locationId: location.id, module: "site_development",
      entityType: "site_launch", entityId: location.id,
      action: action === "submit" ? "submitted" : action === "approve" ? "approved" : "returned",
      beforeData: { status: state.status },
      afterData: { note: parsed.data.note.trim(), fingerprint: state.fingerprint, checks: state.checks },
    });
    // Approval activates the site in the same step (status is not part of the
    // reviewed fingerprint), and opens its operational branch.
    if (action === "approve" && location.status !== "active") {
      await tx.update(locationsTable).set({ status: "active", updatedAt: new Date() }).where(eq(locationsTable.id, location.id));
      await tx.insert(locationStatusHistoriesTable).values({
        locationId: location.id,
        previousStatus: location.status,
        nextStatus: "active",
        reason: `Kích hoạt sau phê duyệt khai trương: ${parsed.data.note.trim()}`.slice(0, 500),
        changedBy: context.user.id,
      });
    }
    if (action === "approve" && location.legacyBranchId) {
      await tx.update(branchesTable).set({ status: "open" }).where(eq(branchesTable.id, location.legacyBranchId));
    }
    return null;
  });
  if (result) { res.status(409).json({ error: result }); return; }
  if (parsed.data.action === "approve" && location.legacyBranchId) {
    await syncSiteOperationServices(location.legacyBranchId).catch((error) => req.log?.warn({ err: error }, "Could not sync site services"));
  }
  res.json(GetSiteLaunchApprovalResponse.parse(await siteLaunchState(location.id)));
});

function contextFrom(res: Parameters<Parameters<typeof router.get>[1]>[1]) {
  return res.locals.accessContext as AccessContext;
}

function today() {
  return vietnamToday();
}

async function taskRows(
  conditions: SQL<unknown>[],
  limit: number,
  offset = 0,
) {
  const where = conditions.length ? and(...conditions) : undefined;
  const [countRows, rows] = await Promise.all([
    db.select({ total: count() })
      .from(siteDevelopmentTasksTable)
      .leftJoin(partnersTable, eq(siteDevelopmentTasksTable.partnerId, partnersTable.id))
      .leftJoin(franchiseLocationProposalsTable, eq(siteDevelopmentTasksTable.proposalId, franchiseLocationProposalsTable.id))
      .leftJoin(locationsTable, eq(siteDevelopmentTasksTable.locationId, locationsTable.id))
      .where(where),
    db.select({
      task: siteDevelopmentTasksTable,
      partnerName: partnersTable.partnerName,
      proposalLocationName: franchiseLocationProposalsTable.locationName,
      locationName: locationsTable.locationName,
    })
      .from(siteDevelopmentTasksTable)
      .innerJoin(partnersTable, eq(siteDevelopmentTasksTable.partnerId, partnersTable.id))
      .leftJoin(franchiseLocationProposalsTable, eq(siteDevelopmentTasksTable.proposalId, franchiseLocationProposalsTable.id))
      .leftJoin(locationsTable, eq(siteDevelopmentTasksTable.locationId, locationsTable.id))
      .where(where)
      .orderBy(
        sql`${siteDevelopmentTasksTable.dueDate} asc nulls last`,
        asc(siteDevelopmentTasksTable.sortOrder),
        desc(siteDevelopmentTasksTable.updatedAt),
      )
      .limit(limit)
      .offset(offset),
  ]);
  return {
    total: countRows[0]?.total ?? 0,
    items: rows.map(({ task, partnerName, proposalLocationName, locationName }) => ({
      ...task,
      partnerName,
      proposalLocationName,
      locationName,
    })),
  };
}

async function taskById(taskId: string) {
  const [row] = await db.select({
    task: siteDevelopmentTasksTable,
    partnerName: partnersTable.partnerName,
    proposalLocationName: franchiseLocationProposalsTable.locationName,
    locationName: locationsTable.locationName,
  })
    .from(siteDevelopmentTasksTable)
    .innerJoin(partnersTable, eq(siteDevelopmentTasksTable.partnerId, partnersTable.id))
    .leftJoin(franchiseLocationProposalsTable, eq(siteDevelopmentTasksTable.proposalId, franchiseLocationProposalsTable.id))
    .leftJoin(locationsTable, eq(siteDevelopmentTasksTable.locationId, locationsTable.id))
    .where(eq(siteDevelopmentTasksTable.id, taskId))
    .limit(1);
  if (!row) return undefined;
  return {
    ...row.task,
    partnerName: row.partnerName,
    proposalLocationName: row.proposalLocationName,
    locationName: row.locationName,
  };
}

async function taskHistory(taskId: string) {
  const rows = await db.select({
    event: siteDevelopmentTaskEventsTable,
    actorName: appUsersTable.displayName,
  })
    .from(siteDevelopmentTaskEventsTable)
    .leftJoin(appUsersTable, eq(siteDevelopmentTaskEventsTable.actorId, appUsersTable.id))
    .where(eq(siteDevelopmentTaskEventsTable.taskId, taskId))
    .orderBy(desc(siteDevelopmentTaskEventsTable.createdAt), desc(siteDevelopmentTaskEventsTable.id))
    .limit(50);
  return rows.map(({ event, actorName }) => ({
    ...event,
    actorName: actorName?.trim() || null,
  }));
}

async function recordTaskEvent(
  tx: DbTx,
  taskId: string,
  actorId: string,
  action: string,
  beforeData: Record<string, unknown> | null,
  afterData: Record<string, unknown> | null,
) {
  await tx.insert(siteDevelopmentTaskEventsTable).values({
    taskId,
    actorId,
    action,
    beforeData,
    afterData,
  });
}

function scopedPartnerCondition(partnerIds: string[] | null, partnerId?: string) {
  if (partnerIds === null) return partnerId ? eq(siteDevelopmentTasksTable.partnerId, partnerId) : undefined;
  if (!partnerIds.length) return null;
  const scoped = inArray(siteDevelopmentTasksTable.partnerId, partnerIds);
  return partnerId ? and(scoped, eq(siteDevelopmentTasksTable.partnerId, partnerId)) : scoped;
}

async function isTaskVisible(context: AccessContext, task: typeof siteDevelopmentTasksTable.$inferSelect) {
  if (context.isPlatformAdmin) return true;
  const partners = await scopedPartnerIds(context);
  return Boolean(partners?.includes(task.partnerId));
}

async function targetForTask(
  context: AccessContext,
  proposalId: string | null | undefined,
  locationId: string | null | undefined,
  taskType: TaskType,
) {
  if (!proposalId && !locationId) return { error: "Chọn một đề xuất hoặc địa điểm để gắn đầu việc." } as const;
  let proposal: typeof franchiseLocationProposalsTable.$inferSelect | undefined;
  let location: typeof locationsTable.$inferSelect | undefined;

  if (proposalId) {
    [proposal] = await db.select().from(franchiseLocationProposalsTable)
      .where(eq(franchiseLocationProposalsTable.id, proposalId))
      .limit(1);
    if (!proposal) return { notFound: true } as const;
    if (!await canManagePartnerProfile(context, proposal.partnerId)) return { notFound: true } as const;
    if (!locationId && proposal.status === "approved" && proposal.locationId) {
      [location] = await db.select().from(locationsTable)
        .where(eq(locationsTable.id, proposal.locationId))
        .limit(1);
      locationId = proposal.locationId;
    }
  }
  if (locationId) {
    [location] = await db.select().from(locationsTable)
      .where(eq(locationsTable.id, locationId))
      .limit(1);
    if (!location) return { notFound: true } as const;
    if (!location.partnerId) return { error: "Địa điểm cần được gán đối tác trước khi quản lý đầu việc." } as const;
    if (!await canManageLocation(context, location)) return { notFound: true } as const;
  }
  if (proposal && location) {
    if (proposal.partnerId !== location.partnerId || proposal.locationId !== location.id) {
      return { error: "Đề xuất và địa điểm không thuộc cùng một hồ sơ phát triển." } as const;
    }
  }
  if (taskType === "launch_checklist" && !location) {
    return { error: "Checklist khai trương chỉ áp dụng khi đề xuất đã tạo địa điểm." } as const;
  }
  const partnerId = proposal?.partnerId ?? location?.partnerId ?? null;
  if (!partnerId) return { error: "Không xác định được đối tác của hồ sơ phát triển." } as const;
  return {
    proposal,
    location,
    locationId: location?.id ?? null,
    partnerId,
  } as const;
}

async function initializeChecklist(
  tx: DbTx,
  input: {
    partnerId: string;
    proposalId: string | null;
    locationId: string;
    dueDate: string | null;
    actorId: string;
  },
) {
  const inserted = await tx.insert(siteDevelopmentTasksTable)
    .values(standardLaunchChecklist.map((item, index) => ({
      partnerId: input.partnerId,
      proposalId: input.proposalId,
      locationId: input.locationId,
      taskType: "launch_checklist" as const,
      code: item.code,
      title: item.title,
      description: item.description,
      status: "not_started" as const,
      priority: "normal" as const,
      required: true,
      dueDate: input.dueDate,
      sortOrder: (index + 1) * 10,
      createdBy: input.actorId,
      updatedBy: input.actorId,
    })))
    .onConflictDoNothing()
    .returning();
  for (const task of inserted) {
    await recordTaskEvent(
      tx,
      task.id,
      input.actorId,
      "checklist_item_added",
      null,
      siteDevelopmentTaskEventSnapshot(task),
    );
  }
  return inserted;
}

router.get(
  "/v1/franchise/site-development/overview",
  requirePermission("franchise.read"),
  async (_req, res, next): Promise<void> => {
    try {
      const context = contextFrom(res);
      const partnerIds = await scopedPartnerIds(context);
      if (partnerIds && partnerIds.length === 0) {
        res.json(GetSiteDevelopmentOverviewResponse.parse({
          proposalCounts: ["submitted", "needs_information", "approved", "rejected"].map((status) => ({ status, count: 0 })),
          projectCount: 0,
          openTaskCount: 0,
          overdueTaskCount: 0,
          blockedChecklistCount: 0,
          activeLaunchSiteCount: 0,
          readyLaunchSiteCount: 0,
          upcomingTasks: [],
          upcomingMilestones: [],
          launchReadiness: [],
        }));
        return;
      }
      const proposalWhere = partnerIds ? inArray(franchiseLocationProposalsTable.partnerId, partnerIds) : undefined;
      const taskWhere = partnerIds ? inArray(siteDevelopmentTasksTable.partnerId, partnerIds) : undefined;
      const proposalCountsRaw = await db.select({
        status: franchiseLocationProposalsTable.status,
        count: count(),
      })
        .from(franchiseLocationProposalsTable)
        .where(proposalWhere)
        .groupBy(franchiseLocationProposalsTable.status);
      const proposalCountByStatus = new Map(proposalCountsRaw.map((row) => [row.status, row.count]));
      const proposalCounts = ["submitted", "needs_information", "approved", "rejected"].map((status) => ({
        status,
        count: proposalCountByStatus.get(status) ?? 0,
      }));
      const taskCounts = await db.select({
        open: sql<number>`count(*) filter (where ${siteDevelopmentTasksTable.status} not in ('completed', 'cancelled'))`,
        overdue: sql<number>`count(*) filter (where ${siteDevelopmentTasksTable.status} not in ('completed', 'cancelled') and ${siteDevelopmentTasksTable.dueDate} < ${today()})`,
        blockedChecklist: sql<number>`count(*) filter (where ${siteDevelopmentTasksTable.taskType} = 'launch_checklist' and ${siteDevelopmentTasksTable.status} = 'blocked')`,
      }).from(siteDevelopmentTasksTable).where(taskWhere);
      const rawTaskCounts = taskCounts[0] ?? { open: 0, overdue: 0, blockedChecklist: 0 };
      const upcomingTaskRows = await taskRows([
        ...(taskWhere ? [taskWhere] : []),
        sql`${siteDevelopmentTasksTable.status} not in ('completed', 'cancelled')`,
        gte(siteDevelopmentTasksTable.dueDate, today()),
      ], 8);
      const milestoneWhere = and(
        proposalWhere,
        sql`${franchiseLocationMilestonesTable.status} <> 'completed'`,
        sql`${franchiseLocationProposalsTable.status} <> 'rejected'`,
        gte(franchiseLocationMilestonesTable.plannedDate, today()),
      );
      const upcomingMilestonesRows = await db.select({
        id: franchiseLocationMilestonesTable.id,
        proposalId: franchiseLocationProposalsTable.id,
        locationId: franchiseLocationProposalsTable.locationId,
        partnerName: partnersTable.partnerName,
        locationName: franchiseLocationProposalsTable.locationName,
        name: franchiseLocationMilestonesTable.name,
        plannedDate: franchiseLocationMilestonesTable.plannedDate,
        status: franchiseLocationMilestonesTable.status,
      })
        .from(franchiseLocationMilestonesTable)
        .innerJoin(franchiseLocationProposalsTable, eq(franchiseLocationMilestonesTable.proposalId, franchiseLocationProposalsTable.id))
        .innerJoin(partnersTable, eq(franchiseLocationProposalsTable.partnerId, partnersTable.id))
        .where(milestoneWhere)
        .orderBy(asc(franchiseLocationMilestonesTable.plannedDate), asc(franchiseLocationMilestonesTable.createdAt))
        .limit(8);
      const checklistLocationIds = db.select({
        locationId: siteDevelopmentTasksTable.locationId,
      })
        .from(siteDevelopmentTasksTable)
        .where(and(
          eq(siteDevelopmentTasksTable.taskType, "launch_checklist"),
          isNotNull(siteDevelopmentTasksTable.locationId),
          ...(partnerIds ? [inArray(siteDevelopmentTasksTable.partnerId, partnerIds)] : []),
        ));
      const locationConditions = [
        or(
          inArray(locationsTable.status, ["unassigned", "setup", "ready"]),
          inArray(locationsTable.id, checklistLocationIds),
        )!,
        ...(partnerIds ? [inArray(locationsTable.partnerId, partnerIds)] : []),
      ];
      const candidateLocations = await db.select({
        locationId: locationsTable.id,
        partnerId: locationsTable.partnerId,
        partnerName: partnersTable.partnerName,
        locationName: locationsTable.locationName,
        plannedOpeningDate: locationsTable.plannedOpeningDate,
      })
        .from(locationsTable)
        .leftJoin(partnersTable, eq(locationsTable.partnerId, partnersTable.id))
        .where(and(...locationConditions))
        .orderBy(asc(locationsTable.plannedOpeningDate), asc(locationsTable.locationName))
        .limit(100);
      const locationIds = candidateLocations.map((location) => location.locationId);
      const checklistRows = locationIds.length
        ? await db.select({
          locationId: siteDevelopmentTasksTable.locationId,
          status: siteDevelopmentTasksTable.status,
          required: siteDevelopmentTasksTable.required,
        })
          .from(siteDevelopmentTasksTable)
          .where(and(
            inArray(siteDevelopmentTasksTable.locationId, locationIds),
            eq(siteDevelopmentTasksTable.taskType, "launch_checklist"),
          ))
        : [];
      const readinessByLocation = new Map<string, { total: number; completed: number; blocked: number }>();
      for (const task of checklistRows) {
        if (!task.locationId || !task.required || task.status === "cancelled") continue;
        const readiness = readinessByLocation.get(task.locationId) ?? { total: 0, completed: 0, blocked: 0 };
        readiness.total += 1;
        if (task.status === "completed") readiness.completed += 1;
        if (task.status === "blocked") readiness.blocked += 1;
        readinessByLocation.set(task.locationId, readiness);
      }
      const launchReadiness = candidateLocations.map((location) => {
        const readiness = readinessByLocation.get(location.locationId) ?? { total: 0, completed: 0, blocked: 0 };
        return {
          locationId: location.locationId,
          partnerId: location.partnerId,
          partnerName: location.partnerName ?? "Chưa phân công",
          locationName: location.locationName,
          plannedOpeningDate: location.plannedOpeningDate,
          totalRequired: readiness.total,
          completedRequired: readiness.completed,
          blockedRequired: readiness.blocked,
          completionPercent: readiness.total ? Math.round(readiness.completed / readiness.total * 100) : 0,
        };
      });
      const readyLaunchSiteCount = launchReadiness.filter((site) =>
        site.totalRequired > 0 && site.completedRequired === site.totalRequired && site.blockedRequired === 0,
      ).length;
      const activeLaunchSiteCount = launchReadiness.filter((site) =>
        site.totalRequired === 0 || site.completedRequired < site.totalRequired || site.blockedRequired > 0,
      ).length;
      res.json(GetSiteDevelopmentOverviewResponse.parse({
        proposalCounts,
        projectCount: proposalCounts
          .filter(({ status }) => status !== "rejected")
          .reduce((total, item) => total + item.count, 0),
        openTaskCount: Number(rawTaskCounts.open),
        overdueTaskCount: Number(rawTaskCounts.overdue),
        blockedChecklistCount: Number(rawTaskCounts.blockedChecklist),
        activeLaunchSiteCount,
        readyLaunchSiteCount,
        upcomingTasks: upcomingTaskRows.items,
        upcomingMilestones: upcomingMilestonesRows,
        launchReadiness,
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/franchise/site-development/tasks",
  requirePermission("franchise.read"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = ListSiteDevelopmentTasksQueryParams.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const context = contextFrom(res);
      const partnerIds = await scopedPartnerIds(context);
      if (partnerIds && !partnerIds.length) {
        res.json(ListSiteDevelopmentTasksResponse.parse({
          items: [],
          total: 0,
          limit: parsed.data.limit,
          offset: parsed.data.offset,
        }));
        return;
      }
      const conditions = [];
      const partnerCondition = scopedPartnerCondition(partnerIds, parsed.data.partnerId);
      if (partnerCondition === null) {
        res.json(ListSiteDevelopmentTasksResponse.parse({
          items: [],
          total: 0,
          limit: parsed.data.limit,
          offset: parsed.data.offset,
        }));
        return;
      }
      if (partnerCondition) conditions.push(partnerCondition);
      if (parsed.data.proposalId) conditions.push(eq(siteDevelopmentTasksTable.proposalId, parsed.data.proposalId));
      if (parsed.data.locationId) conditions.push(eq(siteDevelopmentTasksTable.locationId, parsed.data.locationId));
      if (parsed.data.taskType) conditions.push(eq(siteDevelopmentTasksTable.taskType, parsed.data.taskType));
      if (parsed.data.status) conditions.push(eq(siteDevelopmentTasksTable.status, parsed.data.status));
      if (parsed.data.overdue) conditions.push(sql`${siteDevelopmentTasksTable.status} not in ('completed', 'cancelled') and ${siteDevelopmentTasksTable.dueDate} < ${today()}`);
      if (parsed.data.q?.trim()) {
        const pattern = `%${parsed.data.q.trim()}%`;
        conditions.push(or(
          ilike(siteDevelopmentTasksTable.title, pattern),
          ilike(siteDevelopmentTasksTable.description, pattern),
          ilike(partnersTable.partnerName, pattern),
          ilike(franchiseLocationProposalsTable.locationName, pattern),
          ilike(locationsTable.locationName, pattern),
        )!);
      }
      const result = await taskRows(conditions, parsed.data.limit, parsed.data.offset);
      res.json(ListSiteDevelopmentTasksResponse.parse({
        ...result,
        limit: parsed.data.limit,
        offset: parsed.data.offset,
      }));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/franchise/site-development/tasks",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const parsed = CreateSiteDevelopmentTaskBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
      }
      const data = parsed.data;
      if (data.taskType === "installation") {
        res.status(400).json({ error: "Đầu việc lắp đặt được tạo cùng tài nguyên của trạm." });
        return;
      }
      if (!data.proposalId && !data.locationId) {
        res.status(400).json({ error: "Chọn một đề xuất hoặc địa điểm để gắn đầu việc." });
        return;
      }
      if (data.dueDate && !isValidCalendarDate(data.dueDate)) {
        res.status(400).json({ error: "Ngày hạn hoàn thành không hợp lệ." });
        return;
      }
      const context = contextFrom(res);
      const target = await targetForTask(context, data.proposalId, data.locationId, data.taskType);
      if ("notFound" in target) {
        res.status(404).json({ error: "Không tìm thấy hồ sơ phát triển trong phạm vi được cấp." });
        return;
      }
      if ("error" in target) {
        res.status(400).json({ error: target.error });
        return;
      }
      const status = data.status ?? "not_started";
      const task = await db.transaction(async (tx) => {
        const [created] = await tx.insert(siteDevelopmentTasksTable).values({
          partnerId: target.partnerId,
          proposalId: target.proposal?.id ?? null,
          locationId: target.locationId,
          taskType: data.taskType,
          code: `manual-${crypto.randomUUID()}`,
          title: data.title.trim(),
          description: data.description?.trim() ?? "",
          status,
          priority: data.priority ?? "normal",
          required: data.required ?? true,
          assignedToName: data.assignedToName?.trim() ?? "",
          dueDate: data.dueDate ?? null,
          completedAt: status === "completed" ? new Date() : null,
          completionNote: data.completionNote?.trim() ?? "",
          sortOrder: data.sortOrder ?? 0,
          createdBy: context.user.id,
          updatedBy: context.user.id,
        }).returning();
        await recordTaskEvent(
          tx,
          created!.id,
          context.user.id,
          "task_created",
          null,
          siteDevelopmentTaskEventSnapshot(created!),
        );
        return created!;
      });
      const result = await taskById(task.id);
      res.status(201).json(ListSiteDevelopmentTasksResponse.shape.items.element.parse(result));
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/v1/franchise/locations/:locationId/launch-checklist/initialize",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = InitializeSiteLaunchChecklistParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const [location] = await db.select().from(locationsTable)
        .where(eq(locationsTable.id, params.data.locationId))
        .limit(1);
      if (!location || !location.partnerId) {
        res.status(404).json({ error: "Không tìm thấy địa điểm trong phạm vi được cấp." });
        return;
      }
      const context = contextFrom(res);
      if (!await canManageLocation(context, location)) {
        res.status(404).json({ error: "Không tìm thấy địa điểm trong phạm vi được cấp." });
        return;
      }
      const [proposal] = await db.select({
        id: franchiseLocationProposalsTable.id,
        plannedOpeningDate: franchiseLocationProposalsTable.plannedOpeningDate,
      })
        .from(franchiseLocationProposalsTable)
        .where(eq(franchiseLocationProposalsTable.locationId, location.id))
        .limit(1);
      await db.transaction((tx) => initializeChecklist(tx, {
        partnerId: location.partnerId!,
        proposalId: proposal?.id ?? null,
        locationId: location.id,
        dueDate: location.plannedOpeningDate ?? proposal?.plannedOpeningDate ?? null,
        actorId: context.user.id,
      }));
      const result = await taskRows([
        eq(siteDevelopmentTasksTable.locationId, location.id),
        eq(siteDevelopmentTasksTable.taskType, "launch_checklist"),
      ], 100);
      res.json(InitializeSiteLaunchChecklistResponse.parse(result.items));
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/v1/franchise/site-development/tasks/:id",
  requirePermission("franchise.read"),
  async (req, res, next): Promise<void> => {
    try {
      const params = GetSiteDevelopmentTaskParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ error: params.error.message });
        return;
      }
      const [task, history] = await Promise.all([
        taskById(params.data.id),
        taskHistory(params.data.id),
      ]);
      if (!task) {
        res.status(404).json({ error: "Không tìm thấy đầu việc." });
        return;
      }
      const [baseTask] = await db.select().from(siteDevelopmentTasksTable)
        .where(eq(siteDevelopmentTasksTable.id, task.id))
        .limit(1);
      if (!baseTask || !await isTaskVisible(contextFrom(res), baseTask)) {
        res.status(404).json({ error: "Không tìm thấy đầu việc trong phạm vi được cấp." });
        return;
      }
      res.json(GetSiteDevelopmentTaskResponse.parse({ ...task, history }));
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/v1/franchise/site-development/tasks/:id",
  requirePermission("tenancy.write"),
  async (req, res, next): Promise<void> => {
    try {
      const params = UpdateSiteDevelopmentTaskParams.safeParse(req.params);
      const parsed = UpdateSiteDevelopmentTaskBody.safeParse(req.body);
      if (!params.success || !parsed.success || !Object.keys(parsed.data ?? {}).length) {
        res.status(400).json({ error: !params.success ? params.error.message : !parsed.success ? parsed.error.message : "Không có nội dung cần cập nhật." });
        return;
      }
      const [before] = await db.select().from(siteDevelopmentTasksTable)
        .where(eq(siteDevelopmentTasksTable.id, params.data.id))
        .limit(1);
      if (!before) {
        res.status(404).json({ error: "Không tìm thấy đầu việc." });
        return;
      }
      const context = contextFrom(res);
      if (!await isTaskVisible(context, before)) {
        res.status(404).json({ error: "Không tìm thấy đầu việc trong phạm vi được cấp." });
        return;
      }
      const [location] = before.locationId
        ? await db.select().from(locationsTable).where(eq(locationsTable.id, before.locationId)).limit(1)
        : [];
      const canWrite = location
        ? await canManageLocation(context, location)
        : await canManagePartnerProfile(context, before.partnerId);
      if (!canWrite) {
        res.status(404).json({ error: "Không tìm thấy đầu việc trong phạm vi được cấp." });
        return;
      }
      const data = parsed.data;
      // Pairing and a real test result move these tasks. Nobody marks an installation as done by hand.
      if (before.taskType === "installation" && data.status && data.status !== before.status && data.status !== "blocked") {
        res.status(409).json({ error: "Đầu việc lắp đặt tự hoàn thành khi thiết bị qua kiểm tra. Hãy làm tại mục Lắp đặt thiết bị.", code: "INSTALLATION_TASK_AUTOMATIC" });
        return;
      }
      if (data.dueDate && !isValidCalendarDate(data.dueDate)) {
        res.status(400).json({ error: "Ngày hạn hoàn thành không hợp lệ." });
        return;
      }
      if (data.status === "blocked" && (data.completionNote ?? before.completionNote).trim().length < 3) {
        res.status(400).json({ error: "Ghi lý do ngắn trước khi chuyển đầu việc sang trạng thái bị chặn." });
        return;
      }
      const nextStatus = data.status ?? before.status as TaskStatus;
      const changedFields = Object.keys(data);
      const updated = await db.transaction(async (tx) => {
        const [current] = await tx.select().from(siteDevelopmentTasksTable)
          .where(eq(siteDevelopmentTasksTable.id, before.id))
          .for("update");
        if (!current || current.updatedAt.getTime() !== before.updatedAt.getTime()) return null;
        const patch: Partial<typeof siteDevelopmentTasksTable.$inferInsert> = {
          updatedBy: context.user.id,
          updatedAt: new Date(),
          ...(data.title !== undefined ? { title: data.title.trim() } : {}),
          ...(data.description !== undefined ? { description: data.description.trim() } : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.priority !== undefined ? { priority: data.priority } : {}),
          ...(data.required !== undefined ? { required: data.required } : {}),
          ...(data.assignedToName !== undefined ? { assignedToName: data.assignedToName.trim() } : {}),
          ...(data.dueDate !== undefined ? { dueDate: data.dueDate } : {}),
          ...(data.completionNote !== undefined ? { completionNote: data.completionNote.trim() } : {}),
          ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
          ...(nextStatus === "completed"
            ? { completedAt: current.completedAt ?? new Date() }
            : data.status && current.status === "completed"
              ? { completedAt: null }
              : {}),
        };
        const [saved] = await tx.update(siteDevelopmentTasksTable)
          .set(patch)
          .where(eq(siteDevelopmentTasksTable.id, current.id))
          .returning();
        const beforeSnapshot = siteDevelopmentTaskEventSnapshot(current);
        const afterSnapshot = siteDevelopmentTaskEventSnapshot(saved!);
        await recordTaskEvent(
          tx,
          current.id,
          context.user.id,
          data.status && data.status !== current.status ? "status_changed" : "task_updated",
          { ...beforeSnapshot, changedFields },
          { ...afterSnapshot, changedFields },
        );
        return saved!;
      });
      if (!updated) {
        res.status(409).json({ error: "Đầu việc vừa được thay đổi bởi người khác. Hãy tải lại dữ liệu." });
        return;
      }
      const [task, history] = await Promise.all([taskById(updated.id), taskHistory(updated.id)]);
      res.json(UpdateSiteDevelopmentTaskResponse.parse({ ...task, history }));
    } catch (error) {
      next(error);
    }
  },
);

export default router;
