import { Router, type IRouter } from "express";
import { and, count, desc, eq, gte, ilike, lt, or, type SQL } from "drizzle-orm";
import { appUsersTable, auditLogsTable, db } from "@workspace/db";
import {
  GetAdminAuditLogsQueryParams,
  GetAdminAuditLogsResponse,
} from "@workspace/api-zod";
import { requirePermission } from "../lib/access-control";

const router: IRouter = Router();
const sensitiveKey = /(password|secret|token|credential|authorization|cookie|api.?key|private.?key)/i;

function redactSnapshot(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSnapshot);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, nested]) => [
    key,
    sensitiveKey.test(key) ? "[REDACTED]" : redactSnapshot(nested),
  ]));
}

function dayStart(value: Date) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

router.get(
  "/admin/audit-logs",
  requirePermission("access.manage", { platformOnly: true }),
  async (req, res): Promise<void> => {
    const parsed = GetAdminAuditLogsQueryParams.safeParse({
      ...req.query,
      from: req.query.from == null ? undefined : new Date(String(req.query.from)),
      to: req.query.to == null ? undefined : new Date(String(req.query.to)),
    });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const filters = parsed.data;
    const conditions: SQL[] = [];
    if (filters.module?.trim()) conditions.push(eq(auditLogsTable.module, filters.module.trim()));
    if (filters.action?.trim()) conditions.push(eq(auditLogsTable.action, filters.action.trim()));
    if (filters.from) conditions.push(gte(auditLogsTable.createdAt, dayStart(filters.from)));
    if (filters.to) {
      const end = dayStart(filters.to);
      end.setUTCDate(end.getUTCDate() + 1);
      conditions.push(lt(auditLogsTable.createdAt, end));
    }
    if (filters.from && filters.to && dayStart(filters.from) > dayStart(filters.to)) {
      res.status(400).json({ error: "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc." });
      return;
    }
    if (filters.q?.trim()) {
      const term = `%${filters.q.trim().replace(/[\\%_]/g, "\\$&")}%`;
      conditions.push(or(
        ilike(appUsersTable.displayName, term),
        ilike(appUsersTable.email, term),
        ilike(auditLogsTable.module, term),
        ilike(auditLogsTable.action, term),
        ilike(auditLogsTable.entityType, term),
        ilike(auditLogsTable.entityId, term),
      )!);
    }
    const where = conditions.length ? and(...conditions) : undefined;
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 25;
    const offset = (page - 1) * pageSize;

    const [totalRow, rows] = await Promise.all([
      db.select({ total: count() })
        .from(auditLogsTable)
        .leftJoin(appUsersTable, eq(auditLogsTable.userId, appUsersTable.id))
        .where(where),
      db.select({
        id: auditLogsTable.id,
        actorName: appUsersTable.displayName,
        actorEmail: appUsersTable.email,
        portalType: auditLogsTable.portalType,
        action: auditLogsTable.action,
        module: auditLogsTable.module,
        entityType: auditLogsTable.entityType,
        entityId: auditLogsTable.entityId,
        beforeData: auditLogsTable.beforeData,
        afterData: auditLogsTable.afterData,
        createdAt: auditLogsTable.createdAt,
      })
        .from(auditLogsTable)
        .leftJoin(appUsersTable, eq(auditLogsTable.userId, appUsersTable.id))
        .where(where)
        .orderBy(desc(auditLogsTable.createdAt), desc(auditLogsTable.id))
        .limit(pageSize)
        .offset(offset),
    ]);

    res.json(GetAdminAuditLogsResponse.parse({
      items: rows.map((row) => ({
        ...row,
        actorName: row.actorName || row.actorEmail || null,
        beforeData: redactSnapshot(row.beforeData) as Record<string, unknown> | null,
        afterData: redactSnapshot(row.afterData) as Record<string, unknown> | null,
        createdAt: row.createdAt.toISOString(),
      })),
      total: totalRow[0]?.total ?? 0,
      page,
      pageSize,
    }));
  },
);

export default router;
