import { Router, type IRouter, type Response } from "express";
import {
  AddIncidentCommentBody,
  AddIncidentCommentParams,
  CreateIncidentBody,
  GetIncidentParams,
  GetIncidentResponse,
  IncidentActivity as IncidentActivityType,
  Incident as IncidentType,
  IncidentSeverity,
  IncidentSourceType,
  IncidentStatus,
  ListIncidentAssigneesQueryParams,
  ListIncidentAssigneesResponse,
  ListIncidentsQueryParams,
  ListIncidentsResponse,
  UpdateIncidentBody,
  UpdateIncidentParams,
  UpdateIncidentResponse,
} from "@workspace/api-zod";
import {
  appUsersTable,
  branchTransactionsTable,
  branchesTable,
  db,
  devicesTable,
  incidentActivityTable,
  incidentCommentsTable,
  incidentEvidenceTable,
  incidentTicketsTable,
  locationsTable,
  partnersTable,
  rolesTable,
  userRoleAssignmentsTable,
  userDataScopesTable,
  washVisitsTable,
} from "@workspace/db";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  or,
  type SQL,
} from "drizzle-orm";
import {
  hasBranchPermission,
  requirePermission,
  type AccessContext,
} from "../lib/access-control";

const router: IRouter = Router();
const slaHours: Record<IncidentSeverity, number> = {
  critical: 4,
  high: 12,
  medium: 24,
  low: 72,
};
const accessRank: Record<string, number> = { VIEW: 1, MANAGE: 2, ADMIN: 3 };

function contextFor(res: Response): AccessContext {
  return res.locals.accessContext as AccessContext;
}

function actorId(res: Response): string {
  return String((res.locals.appUser as { id: string }).id);
}

function hasScope(
  context: AccessContext,
  scopeType: string,
  scopeId: string | null,
  minimum: "VIEW" | "MANAGE",
) {
  if (context.isPlatformAdmin) return true;
  if (!scopeId) return false;
  const requiredRank = accessRank[minimum];
  return context.scopes.some((scope) =>
    scope.scopeType === scopeType &&
    scope.scopeId === scopeId &&
    (accessRank[scope.accessLevel.toUpperCase()] ?? 0) >= requiredRank,
  );
}

function canAccessTicket(
  context: AccessContext,
  ticket: typeof incidentTicketsTable.$inferSelect,
  minimum: "VIEW" | "MANAGE",
) {
  if (context.isPlatformAdmin) return true;
  if (ticket.branchId !== null && minimum === "VIEW" && context.allowedBranchIds.includes(ticket.branchId) &&
      hasBranchPermission(context, ticket.branchId, "incidents.read")) return true;
  if (ticket.branchId !== null && minimum === "MANAGE" && context.allowedBranchIds.includes(ticket.branchId) &&
      hasBranchPermission(context, ticket.branchId, "incidents.write")) return true;
  return hasScope(context, "LOCATION", ticket.locationId, minimum) ||
    hasScope(context, "PARTNER", ticket.partnerId, minimum) ||
    hasScope(context, "ORGANIZATION", ticket.organizationId, minimum) ||
    hasScope(context, "BRAND", ticket.brandId, minimum);
}

function scopedReadConditions(context: AccessContext): SQL[] {
  if (context.isPlatformAdmin) return [];
  const conditions: SQL[] = [];
  for (const scope of context.scopes) {
    if (!scope.scopeId || (accessRank[scope.accessLevel.toUpperCase()] ?? 0) < accessRank.VIEW) continue;
    if (scope.scopeType === "ORGANIZATION") conditions.push(eq(incidentTicketsTable.organizationId, scope.scopeId));
    if (scope.scopeType === "PARTNER") conditions.push(eq(incidentTicketsTable.partnerId, scope.scopeId));
    if (scope.scopeType === "BRAND") conditions.push(eq(incidentTicketsTable.brandId, scope.scopeId));
    if (scope.scopeType === "LOCATION") conditions.push(eq(incidentTicketsTable.locationId, scope.scopeId));
  }
  const readableBranches = context.allowedBranchIds.filter((branchId) =>
    hasBranchPermission(context, branchId, "incidents.read"),
  );
  if (readableBranches.length) conditions.push(inArray(incidentTicketsTable.branchId, readableBranches));
  return conditions;
}

function slaDeadline(createdAt: Date, severity: IncidentSeverity) {
  return new Date(createdAt.getTime() + slaHours[severity] * 60 * 60 * 1000);
}

function parseId(value: string | null | undefined) {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

async function validateSource(
  sourceType: IncidentSourceType,
  sourceId: string | null | undefined,
  branchId: number | null,
) {
  if (sourceType === "location") return sourceId == null || (branchId !== null && sourceId === String(branchId));
  if (branchId === null) return false;
  const id = parseId(sourceId);
  if (!id) return false;
  if (sourceType === "visit") {
    const [source] = await db.select({ branchId: washVisitsTable.branchId })
      .from(washVisitsTable).where(eq(washVisitsTable.id, id)).limit(1);
    return source?.branchId === branchId;
  }
  if (sourceType === "payment") {
    const [source] = await db.select({ branchId: branchTransactionsTable.branchId })
      .from(branchTransactionsTable).where(eq(branchTransactionsTable.id, id)).limit(1);
    return source?.branchId === branchId;
  }
  const [source] = await db.select({ branchId: devicesTable.branchId })
    .from(devicesTable).where(eq(devicesTable.id, id)).limit(1);
  return source?.branchId === branchId;
}

async function ticketScopeMetadata(branchId?: number, locationId?: string) {
  const [location] = await db.select({
    id: locationsTable.id,
    legacyBranchId: locationsTable.legacyBranchId,
    partnerId: locationsTable.partnerId,
    brandId: locationsTable.brandId,
    organizationId: partnersTable.organizationId,
  }).from(locationsTable)
    .leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
    .where(locationId
      ? eq(locationsTable.id, locationId)
      : branchId
        ? eq(locationsTable.legacyBranchId, branchId)
        : eq(locationsTable.id, ""))
    .limit(1);
  return {
    branchId: location?.legacyBranchId ?? branchId ?? null,
    locationId: location?.id ?? null,
    partnerId: location?.partnerId ?? null,
    brandId: location?.brandId ?? null,
    organizationId: location?.organizationId ?? null,
  };
}

type TicketScope = Pick<
  typeof incidentTicketsTable.$inferSelect,
  "locationId" | "partnerId" | "organizationId" | "brandId"
>;

async function eligibleAssignees(
  ticket: TicketScope,
  currentActorId: string,
) {
  const now = new Date();
  const scopeMatch = [
    ticket.locationId
      ? and(eq(userDataScopesTable.scopeType, "LOCATION"), eq(userDataScopesTable.scopeId, ticket.locationId))
      : undefined,
    ticket.partnerId
      ? and(eq(userDataScopesTable.scopeType, "PARTNER"), eq(userDataScopesTable.scopeId, ticket.partnerId))
      : undefined,
    ticket.organizationId
      ? and(eq(userDataScopesTable.scopeType, "ORGANIZATION"), eq(userDataScopesTable.scopeId, ticket.organizationId))
      : undefined,
    ticket.brandId
      ? and(eq(userDataScopesTable.scopeType, "BRAND"), eq(userDataScopesTable.scopeId, ticket.brandId))
      : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  const rows = scopeMatch.length
    ? await db.select({ id: appUsersTable.id, name: appUsersTable.displayName, email: appUsersTable.email })
      .from(userDataScopesTable)
      .innerJoin(appUsersTable, eq(appUsersTable.id, userDataScopesTable.userId))
      .innerJoin(userRoleAssignmentsTable, eq(userRoleAssignmentsTable.userId, appUsersTable.id))
      .innerJoin(rolesTable, eq(rolesTable.id, userRoleAssignmentsTable.roleId))
      .where(and(
        or(...scopeMatch),
        eq(userDataScopesTable.status, "active"),
        lte(userDataScopesTable.effectiveFrom, now),
        or(isNull(userDataScopesTable.effectiveTo), gt(userDataScopesTable.effectiveTo, now)),
        eq(appUsersTable.status, "active"),
        eq(userRoleAssignmentsTable.status, "active"),
        lte(userRoleAssignmentsTable.effectiveFrom, now),
        or(isNull(userRoleAssignmentsTable.effectiveTo), gt(userRoleAssignmentsTable.effectiveTo, now)),
        eq(rolesTable.status, "active"),
      ))
    : [];
  const assignees = new Map(rows.map((row) => [
    row.id,
    { id: row.id, name: row.name.trim() || row.email },
  ]));
  if (!assignees.has(currentActorId)) {
    const [actor] = await db.select({
      id: appUsersTable.id,
      name: appUsersTable.displayName,
      email: appUsersTable.email,
    }).from(appUsersTable).where(eq(appUsersTable.id, currentActorId)).limit(1);
    if (actor) assignees.set(actor.id, { id: actor.id, name: actor.name.trim() || actor.email });
  }
  return [...assignees.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

async function incidentView(ticket: typeof incidentTicketsTable.$inferSelect): Promise<IncidentType> {
  const [reporter] = await db.select({ name: appUsersTable.displayName, email: appUsersTable.email })
    .from(appUsersTable).where(eq(appUsersTable.id, ticket.reporterId)).limit(1);
  const assignee = ticket.assigneeId
    ? await db.select({ name: appUsersTable.displayName, email: appUsersTable.email })
      .from(appUsersTable).where(eq(appUsersTable.id, ticket.assigneeId)).limit(1).then((rows) => rows[0])
    : undefined;
  const [evidence, comments, history] = await Promise.all([
    db.select().from(incidentEvidenceTable)
      .where(eq(incidentEvidenceTable.incidentId, ticket.id))
      .orderBy(asc(incidentEvidenceTable.createdAt), asc(incidentEvidenceTable.id)),
    db.select({
      id: incidentCommentsTable.id,
      authorId: incidentCommentsTable.authorId,
      authorName: appUsersTable.displayName,
      authorEmail: appUsersTable.email,
      content: incidentCommentsTable.content,
      createdAt: incidentCommentsTable.createdAt,
    }).from(incidentCommentsTable)
      .innerJoin(appUsersTable, eq(appUsersTable.id, incidentCommentsTable.authorId))
      .where(eq(incidentCommentsTable.incidentId, ticket.id))
      .orderBy(asc(incidentCommentsTable.createdAt), asc(incidentCommentsTable.id)),
    db.select({
      id: incidentActivityTable.id,
      eventType: incidentActivityTable.eventType,
      fromValue: incidentActivityTable.fromValue,
      toValue: incidentActivityTable.toValue,
      reason: incidentActivityTable.reason,
      actorName: appUsersTable.displayName,
      actorEmail: appUsersTable.email,
      createdAt: incidentActivityTable.createdAt,
    }).from(incidentActivityTable)
      .innerJoin(appUsersTable, eq(appUsersTable.id, incidentActivityTable.actorId))
      .where(eq(incidentActivityTable.incidentId, ticket.id))
      .orderBy(desc(incidentActivityTable.createdAt), desc(incidentActivityTable.id)),
  ]);
  return GetIncidentResponse.parse({
    ...ticket,
    reporterName: reporter?.name.trim() || reporter?.email || "Không rõ",
    assigneeName: assignee ? assignee.name.trim() || assignee.email : null,
    slaDueAt: ticket.slaDueAt,
    closedAt: ticket.closedAt,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    evidence: evidence.map(({ id, url, label, createdAt }) => ({ id, url, label, createdAt })),
    comments: comments.map(({ id, authorId, authorName, authorEmail, content, createdAt }) => ({
      id, authorId, authorName: authorName.trim() || authorEmail, content, createdAt,
    })),
    history: history.map(({ id, eventType, fromValue, toValue, reason, actorName, actorEmail, createdAt }) => ({
      id,
      eventType,
      fromValue,
      toValue,
      reason,
      actorName: actorName.trim() || actorEmail,
      createdAt,
    })),
  });
}

async function getScopedTicket(id: number, context: AccessContext, minimum: "VIEW" | "MANAGE") {
  const [ticket] = await db.select().from(incidentTicketsTable)
    .where(eq(incidentTicketsTable.id, id)).limit(1);
  return ticket && canAccessTicket(context, ticket, minimum) ? ticket : null;
}

router.get("/incidents", requirePermission("incidents.read"), async (req, res): Promise<void> => {
  const parsed = ListIncidentsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const context = contextFor(res);
  const scopedConditions = scopedReadConditions(context);
  if (!context.isPlatformAdmin && !scopedConditions.length) {
    res.json([]);
    return;
  }
  if (parsed.data.branchId && !context.isPlatformAdmin &&
      (!context.allowedBranchIds.includes(parsed.data.branchId) ||
       !hasBranchPermission(context, parsed.data.branchId, "incidents.read"))) {
    res.status(404).json({ error: "Không tìm thấy sự cố trong phạm vi hiện tại." });
    return;
  }
  const filters: SQL[] = [
    ...(scopedConditions.length ? [or(...scopedConditions)!] : []),
    ...(parsed.data.branchId ? [eq(incidentTicketsTable.branchId, parsed.data.branchId)] : []),
    ...(parsed.data.locationId ? [eq(incidentTicketsTable.locationId, parsed.data.locationId)] : []),
    ...(parsed.data.status ? [eq(incidentTicketsTable.status, parsed.data.status)] : []),
    ...(parsed.data.sourceType ? [eq(incidentTicketsTable.sourceType, parsed.data.sourceType)] : []),
  ];
  const tickets = await db.select().from(incidentTicketsTable)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(incidentTicketsTable.createdAt))
    .limit(200);
  const views = await Promise.all(tickets.map(incidentView));
  res.json(ListIncidentsResponse.parse(views));
});

router.post("/incidents", requirePermission("incidents.write"), async (req, res): Promise<void> => {
  const parsed = CreateIncidentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (parsed.data.evidence?.some((item) => {
    try {
      const protocol = new URL(item.url).protocol;
      return protocol !== "http:" && protocol !== "https:";
    } catch {
      return true;
    }
  })) {
    res.status(400).json({ error: "Liên kết chứng cứ phải dùng HTTPS hoặc HTTP." });
    return;
  }
  const context = contextFor(res);
  const requestedBranchId = parsed.data.branchId;
  const metadata = await ticketScopeMetadata(requestedBranchId, parsed.data.locationId);
  const branchId = metadata.branchId;
  if (parsed.data.locationId && !metadata.locationId) {
    res.status(404).json({ error: "Không tìm thấy địa điểm trong phạm vi hiện tại." });
    return;
  }
  if (requestedBranchId && branchId !== requestedBranchId) {
    res.status(400).json({ error: "Chi nhánh không thuộc địa điểm đã chọn." });
    return;
  }
  if (!parsed.data.locationId && !requestedBranchId) {
    res.status(400).json({ error: "Chọn địa điểm hoặc chi nhánh cho sự cố." });
    return;
  }
  if (branchId !== null) {
    const [branch] = await db.select({ id: branchesTable.id })
      .from(branchesTable).where(eq(branchesTable.id, branchId)).limit(1);
    if (!branch) {
      res.status(400).json({ error: "Chi nhánh liên kết không tồn tại." });
      return;
    }
  }
  const canWrite =
    context.isPlatformAdmin ||
    hasScope(context, "LOCATION", metadata.locationId, "MANAGE") ||
    hasScope(context, "PARTNER", metadata.partnerId, "MANAGE") ||
    hasScope(context, "ORGANIZATION", metadata.organizationId, "MANAGE") ||
    hasScope(context, "BRAND", metadata.brandId, "MANAGE") ||
    (branchId !== null && context.allowedBranchIds.includes(branchId) &&
      hasBranchPermission(context, branchId, "incidents.write"));
  if (!canWrite) {
    res.status(404).json({ error: "Không tìm thấy địa điểm trong phạm vi hiện tại." });
    return;
  }
  if (!(await validateSource(parsed.data.sourceType, parsed.data.sourceId, branchId))) {
    res.status(400).json({ error: "Nguồn sự cố không tồn tại hoặc không thuộc địa điểm đã chọn." });
    return;
  }
  if (parsed.data.assigneeId && !context.permissions.includes("incidents.manage")) {
    res.status(403).json({ error: "Bạn không có quyền phân công sự cố." });
    return;
  }
  if (parsed.data.assigneeId) {
    const candidates = await eligibleAssignees(metadata, context.user.id);
    if (!candidates.some((candidate) => candidate.id === parsed.data.assigneeId)) {
      res.status(404).json({ error: "Người được giao không thuộc phạm vi sự cố." });
      return;
    }
  }
  const now = new Date();
  const ticketNo = `INC-${now.toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const ticket = await db.transaction(async (tx) => {
    const [created] = await tx.insert(incidentTicketsTable).values({
      ticketNo,
      ...metadata,
      sourceType: parsed.data.sourceType,
      sourceId: parsed.data.sourceId ?? null,
      title: parsed.data.title.trim(),
      description: parsed.data.description.trim(),
      severity: parsed.data.severity,
      reporterId: context.user.id,
      assigneeId: parsed.data.assigneeId ?? null,
      slaDueAt: slaDeadline(now, parsed.data.severity),
    }).returning();
    if (!created) throw new Error("Không thể tạo sự cố.");
    await tx.insert(incidentActivityTable).values({
      incidentId: created.id,
      eventType: "created",
      toValue: "open",
      reason: "Tạo sự cố",
      actorId: context.user.id,
    });
    if (parsed.data.assigneeId) {
      await tx.insert(incidentActivityTable).values({
        incidentId: created.id,
        eventType: "assignee",
        toValue: parsed.data.assigneeId,
        reason: "Phân công khi tạo",
        actorId: context.user.id,
      });
    }
    if (parsed.data.evidence?.length) {
      await tx.insert(incidentEvidenceTable).values(parsed.data.evidence.map((item) => ({
        incidentId: created.id,
        url: item.url,
        label: item.label?.trim() || "Chứng cứ",
        addedBy: context.user.id,
      })));
    }
    return created;
  });
  res.status(201).json(await incidentView(ticket));
});

router.get("/incidents/assignees", requirePermission("incidents.manage"), async (req, res): Promise<void> => {
  const parsed = ListIncidentAssigneesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const ticket = await getScopedTicket(parsed.data.incidentId, contextFor(res), "MANAGE");
  if (!ticket) {
    res.status(404).json({ error: "Không tìm thấy sự cố trong phạm vi hiện tại." });
    return;
  }
  const assignees = await eligibleAssignees(ticket, actorId(res));
  res.json(ListIncidentAssigneesResponse.parse(assignees));
});

router.get("/incidents/:id", requirePermission("incidents.read"), async (req, res): Promise<void> => {
  const parsed = GetIncidentParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const ticket = await getScopedTicket(parsed.data.id, contextFor(res), "VIEW");
  if (!ticket) {
    res.status(404).json({ error: "Không tìm thấy sự cố trong phạm vi hiện tại." });
    return;
  }
  res.json(await incidentView(ticket));
});

router.patch("/incidents/:id", requirePermission("incidents.manage"), async (req, res): Promise<void> => {
  const params = UpdateIncidentParams.safeParse(req.params);
  const body = UpdateIncidentBody.safeParse(req.body);
  if (!params.success || !body.success || !Object.keys(body.data ?? {}).length) {
    res.status(400).json({ error: !params.success ? params.error.message : !body.success ? body.error.message : "Không có trường cần cập nhật." });
    return;
  }
  const context = contextFor(res);
  const ticket = await getScopedTicket(params.data.id, context, "MANAGE");
  if (!ticket) {
    res.status(404).json({ error: "Không tìm thấy sự cố trong phạm vi hiện tại." });
    return;
  }
  const input = body.data;
  if (ticket.status === "closed" && input.status !== "open") {
    res.status(409).json({ error: "Sự cố đã đóng. Hãy mở lại với lý do rõ ràng trước khi cập nhật." });
    return;
  }
  if (input.assigneeId) {
    const eligible = await eligibleAssignees(ticket, context.user.id);
    if (!eligible.some((candidate) => candidate.id === input.assigneeId)) {
      res.status(404).json({ error: "Người được giao không thuộc phạm vi sự cố." });
      return;
    }
  }
  const statusChanged = input.status !== undefined && input.status !== ticket.status;
  const allowedTransitions: Record<IncidentStatus, IncidentStatus[]> = {
    open: ["in_progress", "waiting", "closed"],
    in_progress: ["waiting", "closed"],
    waiting: ["in_progress", "closed"],
    closed: ["open"],
  };
  if (statusChanged && !allowedTransitions[ticket.status as IncidentStatus].includes(input.status!)) {
    res.status(409).json({ error: "Trạng thái sự cố không thể chuyển theo hướng đã chọn." });
    return;
  }
  if (statusChanged && !input.reason?.trim()) {
    res.status(400).json({ error: "Cần ghi lý do cho mỗi lần đổi trạng thái." });
    return;
  }
  if (input.resolutionReason !== undefined && input.status !== "closed") {
    res.status(400).json({ error: "Nguyên nhân xử lý chỉ được ghi khi đóng sự cố." });
    return;
  }
  if (input.status === "closed" && !input.resolutionReason?.trim()) {
    res.status(400).json({ error: "Cần ghi nguyên nhân xử lý trước khi đóng sự cố." });
    return;
  }
  if (ticket.status === "closed" && input.status === "open" && !input.reason?.trim()) {
    res.status(400).json({ error: "Cần ghi lý do mở lại sự cố." });
    return;
  }

  const updateValues: Partial<typeof incidentTicketsTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.assigneeId !== undefined) updateValues.assigneeId = input.assigneeId;
  if (input.severity !== undefined) {
    updateValues.severity = input.severity;
    updateValues.slaDueAt = slaDeadline(ticket.createdAt, input.severity);
  }
  if (statusChanged) {
    updateValues.status = input.status;
    if (input.status === "closed") {
      updateValues.resolutionReason = input.resolutionReason!.trim();
      updateValues.closedAt = new Date();
      updateValues.closedBy = context.user.id;
    } else if (input.status === "open") {
      updateValues.resolutionReason = null;
      updateValues.closedAt = null;
      updateValues.closedBy = null;
    }
  }
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx.update(incidentTicketsTable).set(updateValues)
      .where(eq(incidentTicketsTable.id, ticket.id)).returning();
    if (!row) throw new Error("Sự cố không còn tồn tại.");
    const activityRows: Array<typeof incidentActivityTable.$inferInsert> = [];
    if (statusChanged) activityRows.push({
      incidentId: ticket.id,
      eventType: "status",
      fromValue: ticket.status,
      toValue: input.status!,
      reason: input.reason!.trim(),
      actorId: context.user.id,
    });
    if (input.assigneeId !== undefined && input.assigneeId !== ticket.assigneeId) {
      activityRows.push({
        incidentId: ticket.id,
        eventType: "assignee",
        fromValue: ticket.assigneeId,
        toValue: input.assigneeId,
        reason: input.reason?.trim() ?? "",
        actorId: context.user.id,
      });
    }
    if (input.severity !== undefined && input.severity !== ticket.severity) {
      activityRows.push({
        incidentId: ticket.id,
        eventType: "severity",
        fromValue: ticket.severity,
        toValue: input.severity,
        reason: input.reason?.trim() ?? "",
        actorId: context.user.id,
      });
    }
    if (activityRows.length) await tx.insert(incidentActivityTable).values(activityRows);
    return row;
  });
  res.json(UpdateIncidentResponse.parse(await incidentView(updated)));
});

router.post("/incidents/:id/comments", requirePermission("incidents.write"), async (req, res): Promise<void> => {
  const params = AddIncidentCommentParams.safeParse(req.params);
  const body = AddIncidentCommentBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const context = contextFor(res);
  const ticket = await getScopedTicket(params.data.id, context, "MANAGE");
  if (!ticket) {
    res.status(404).json({ error: "Không tìm thấy sự cố trong phạm vi hiện tại." });
    return;
  }
  if (ticket.status === "closed") {
    res.status(409).json({ error: "Sự cố đã đóng và không nhận thêm bình luận." });
    return;
  }
  const [comment] = await db.insert(incidentCommentsTable).values({
    incidentId: ticket.id,
    authorId: context.user.id,
    content: body.data.content.trim(),
  }).returning();
  const [author] = await db.select({
    name: appUsersTable.displayName,
    email: appUsersTable.email,
  }).from(appUsersTable).where(eq(appUsersTable.id, context.user.id)).limit(1);
  res.status(201).json({
    id: comment!.id,
    authorId: comment!.authorId,
    authorName: author?.name.trim() || author?.email || "Không rõ",
    content: comment!.content,
    createdAt: comment!.createdAt.toISOString(),
  });
});

export default router;
