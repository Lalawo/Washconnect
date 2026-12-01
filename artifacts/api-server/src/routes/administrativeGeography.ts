import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  administrativeProvincesTable,
  administrativeVersionsTable,
  administrativeWardsTable,
  appUsersTable,
  auditLogsTable,
  db,
  locationsTable,
  partnerTerritoriesTable,
  partnersTable,
  siteAddressesTable,
  territoriesTable,
  territoryProvincesTable,
  territoryStatusHistoryTable,
  territoryUserAssignmentsTable,
} from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { isGoogleMapsUrl } from "../lib/googleMapsUrlPolicy";
import { recordTenancyAudit } from "./tenancy";

const router: IRouter = Router();
const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Ngày không hợp lệ.");
const nullableDateField = dateField.nullable().optional();
const versionInput = z.object({
  versionCode: z.string().trim().min(2).max(50),
  versionName: z.string().trim().min(2).max(150),
  sourceName: z.string().trim().min(2).max(255),
  sourceReference: z.string().trim().min(2).max(4000),
  effectiveFrom: dateField,
  effectiveTo: nullableDateField,
}).refine((value) => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom, {
  message: "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.",
  path: ["effectiveTo"],
});
const provinceImportRow = z.object({
  provinceCode: z.string().trim().min(1).max(30),
  provinceName: z.string().trim().min(1).max(200),
  provinceNameEn: z.string().trim().max(200).nullable().optional(),
  administrativeType: z.enum(["province", "municipality"]),
  regionCode: z.string().trim().max(30).nullable().optional(),
  regionName: z.string().trim().max(100).nullable().optional(),
  centerLatitude: z.number().min(-90).max(90).nullable().optional(),
  centerLongitude: z.number().min(-180).max(180).nullable().optional(),
  boundaryGeojson: z.record(z.string(), z.unknown()).nullable().optional(),
  effectiveFrom: dateField,
  effectiveTo: nullableDateField,
}).refine((value) => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom, { message: "Ngày kết thúc phải sau ngày bắt đầu.", path: ["effectiveTo"] });
const wardImportRow = z.object({
  provinceCode: z.string().trim().min(1).max(30),
  wardCode: z.string().trim().min(1).max(30),
  wardName: z.string().trim().min(1).max(200),
  wardNameEn: z.string().trim().max(200).nullable().optional(),
  administrativeType: z.enum(["ward", "commune", "special_zone"]),
  centerLatitude: z.number().min(-90).max(90).nullable().optional(),
  centerLongitude: z.number().min(-180).max(180).nullable().optional(),
  boundaryGeojson: z.record(z.string(), z.unknown()).nullable().optional(),
  effectiveFrom: dateField,
  effectiveTo: nullableDateField,
}).refine((value) => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom, { message: "Ngày kết thúc phải sau ngày bắt đầu.", path: ["effectiveTo"] });
const importBody = z.object({
  provinces: z.array(provinceImportRow).min(1).max(1000),
  wards: z.array(wardImportRow).max(100_000).default([]),
});
const territoryBody = z.object({
  territoryCode: z.string().trim().min(2).max(50),
  territoryName: z.string().trim().min(2).max(200),
  territoryNameEn: z.string().trim().max(200).nullable().optional(),
  territoryType: z.enum(["national", "region", "province", "custom"]),
  parentTerritoryId: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(4000).default(""),
  managerUserId: z.string().uuid().nullable().optional(),
  effectiveFrom: dateField,
  effectiveTo: nullableDateField,
  status: z.enum(["draft", "active", "inactive"]).default("draft"),
}).refine((value) => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom, {
  message: "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.",
  path: ["effectiveTo"],
});
const coverageBody = z.object({
  partnerId: z.string().uuid(),
  territoryId: z.string().uuid().nullable().optional(),
  provinceId: z.string().uuid().nullable().optional(),
  coverageType: z.enum(["development", "operation", "both"]),
  approvalStatus: z.enum(["draft", "pending"]).default("draft"),
  effectiveFrom: dateField,
  effectiveTo: nullableDateField,
  notes: z.string().trim().max(4000).default(""),
}).refine((value) => Boolean(value.territoryId) !== Boolean(value.provinceId), {
  message: "Chọn một Territory hoặc một tỉnh/thành.",
}).refine((value) => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom, {
  message: "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.",
  path: ["effectiveTo"],
});
const siteAddressBody = z.object({
  siteId: z.string().uuid(),
  provinceId: z.string().uuid(),
  wardId: z.string().uuid().nullable().optional(),
  addressLine: z.string().trim().min(4).max(500),
  postalCode: z.string().trim().max(20).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  googleMapsUrl: z.string().url().max(2000).nullable().optional(),
  effectiveFrom: dateField,
});

function contextOf(res: Parameters<Parameters<typeof router.get>[1]>[1]) {
  return res.locals.accessContext as AccessContext;
}

router.get(
  "/v1/admin/geography/versions",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (_req, res, next) => {
    try {
      const versions = await db.select().from(administrativeVersionsTable)
        .orderBy(desc(administrativeVersionsTable.effectiveFrom), desc(administrativeVersionsTable.createdAt));
      res.json(versions);
    } catch (error) { next(error); }
  },
);

router.post(
  "/v1/admin/geography/versions",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const parsed = versionInput.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
      const [version] = await db.insert(administrativeVersionsTable).values(parsed.data).returning();
      await recordTenancyAudit(contextOf(res), "create", "administrative_version", version.id, {
        versionCode: version.versionCode, status: version.status, effectiveFrom: version.effectiveFrom,
      });
      res.status(201).json(version);
    } catch (error) { next(error); }
  },
);

router.get(
  "/v1/admin/geography/provinces",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const versionId = typeof req.query.versionId === "string" ? req.query.versionId : undefined;
      const [active] = versionId ? [] : await db.select({ id: administrativeVersionsTable.id })
        .from(administrativeVersionsTable).where(eq(administrativeVersionsTable.status, "active")).limit(1);
      const selectedVersionId = versionId ?? active?.id;
      if (!selectedVersionId) { res.json({ version: null, items: [] }); return; }
      const [version] = await db.select().from(administrativeVersionsTable)
        .where(eq(administrativeVersionsTable.id, selectedVersionId)).limit(1);
      if (!version) { res.status(404).json({ error: "Không tìm thấy phiên bản địa giới." }); return; }
      const provinces = await db.select().from(administrativeProvincesTable)
        .where(eq(administrativeProvincesTable.administrativeVersionId, selectedVersionId))
        .orderBy(asc(administrativeProvincesTable.provinceName));
      res.json({ version, items: provinces });
    } catch (error) { next(error); }
  },
);

router.get(
  "/v1/admin/geography/provinces/:provinceId/wards",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const provinceId = z.string().uuid().safeParse(req.params.provinceId);
      if (!provinceId.success) { res.status(400).json({ error: "Mã tỉnh/thành không hợp lệ." }); return; }
      const [province] = await db.select().from(administrativeProvincesTable)
        .where(eq(administrativeProvincesTable.id, provinceId.data)).limit(1);
      if (!province) { res.status(404).json({ error: "Không tìm thấy tỉnh/thành." }); return; }
      const wards = await db.select().from(administrativeWardsTable)
        .where(and(
          eq(administrativeWardsTable.administrativeVersionId, province.administrativeVersionId),
          eq(administrativeWardsTable.provinceId, province.id),
        )).orderBy(asc(administrativeWardsTable.wardName));
      res.json({ province, items: wards });
    } catch (error) { next(error); }
  },
);

router.post(
  "/v1/admin/geography/versions/:versionId/import",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const versionId = z.string().uuid().safeParse(req.params.versionId);
      const parsed = importBody.safeParse(req.body);
      if (!versionId.success || !parsed.success) {
        res.status(400).json({ error: !versionId.success ? "Mã phiên bản không hợp lệ." : parsed.error?.message ?? "Tệp import không hợp lệ." });
        return;
      }
      const provinceCodes = parsed.data.provinces.map((row) => row.provinceCode);
      const wardCodes = parsed.data.wards.map((row) => row.wardCode);
      if (new Set(provinceCodes).size !== provinceCodes.length) {
        res.status(400).json({ error: "Tệp có mã tỉnh/thành bị trùng." }); return;
      }
      if (new Set(wardCodes).size !== wardCodes.length) {
        res.status(400).json({ error: "Tệp có mã phường/xã bị trùng." }); return;
      }
      const provinceCodeSet = new Set(provinceCodes);
      const missingParent = parsed.data.wards.find((ward) => !provinceCodeSet.has(ward.provinceCode));
      if (missingParent) {
        res.status(400).json({ error: `Mã tỉnh/thành "${missingParent.provinceCode}" của phường/xã "${missingParent.wardName}" không có trong tệp.` });
        return;
      }
      const [version] = await db.select().from(administrativeVersionsTable)
        .where(eq(administrativeVersionsTable.id, versionId.data)).limit(1);
      if (!version) { res.status(404).json({ error: "Không tìm thấy phiên bản địa giới." }); return; }
      if (version.status !== "draft") { res.status(409).json({ error: "Chỉ phiên bản Nháp mới nhận dữ liệu import." }); return; }
      const result = await db.transaction(async (tx) => {
        const existing = await tx.select({ id: administrativeProvincesTable.id })
          .from(administrativeProvincesTable)
          .where(eq(administrativeProvincesTable.administrativeVersionId, versionId.data)).limit(1);
        if (existing.length) throw new Error("Phiên bản đã có dữ liệu; tạo phiên bản mới để giữ nguyên lịch sử.");
        const insertedProvinces = await tx.insert(administrativeProvincesTable).values(parsed.data.provinces.map((row) => ({
          administrativeVersionId: versionId.data,
          provinceCode: row.provinceCode,
          provinceName: row.provinceName,
          provinceNameEn: row.provinceNameEn ?? null,
          administrativeType: row.administrativeType,
          regionCode: row.regionCode ?? null,
          regionName: row.regionName ?? null,
          centerLatitude: row.centerLatitude?.toString() ?? null,
          centerLongitude: row.centerLongitude?.toString() ?? null,
          boundaryGeojson: row.boundaryGeojson ?? null,
          effectiveFrom: row.effectiveFrom,
          effectiveTo: row.effectiveTo ?? null,
        }))).returning({ id: administrativeProvincesTable.id, provinceCode: administrativeProvincesTable.provinceCode });
        const byCode = new Map(insertedProvinces.map((province) => [province.provinceCode, province.id]));
        if (parsed.data.wards.length) {
          await tx.insert(administrativeWardsTable).values(parsed.data.wards.map((ward) => ({
            administrativeVersionId: versionId.data,
            provinceId: byCode.get(ward.provinceCode)!,
            wardCode: ward.wardCode,
            wardName: ward.wardName,
            wardNameEn: ward.wardNameEn ?? null,
            administrativeType: ward.administrativeType,
            centerLatitude: ward.centerLatitude?.toString() ?? null,
            centerLongitude: ward.centerLongitude?.toString() ?? null,
            boundaryGeojson: ward.boundaryGeojson ?? null,
            effectiveFrom: ward.effectiveFrom,
            effectiveTo: ward.effectiveTo ?? null,
          })));
        }
        await tx.update(administrativeVersionsTable).set({
          importedAt: new Date(),
          importedBy: contextOf(res).user.id,
          updatedAt: new Date(),
        }).where(eq(administrativeVersionsTable.id, versionId.data));
        await tx.insert(auditLogsTable).values({
          userId: contextOf(res).user.id,
          portalType: "super_admin",
          action: "import",
          module: "administrative_geography",
          entityType: "administrative_version",
          entityId: versionId.data,
          beforeData: { provinceCount: 0, wardCount: 0 },
          afterData: { provinceCount: parsed.data.provinces.length, wardCount: parsed.data.wards.length },
        });
        return { provinceCount: insertedProvinces.length, wardCount: parsed.data.wards.length };
      });
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Phiên bản đã có dữ liệu")) {
        res.status(409).json({ error: error.message }); return;
      }
      next(error);
    }
  },
);

router.post(
  "/v1/admin/geography/versions/:versionId/publish",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const versionId = z.string().uuid().safeParse(req.params.versionId);
      if (!versionId.success) { res.status(400).json({ error: "Mã phiên bản không hợp lệ." }); return; }
      const [version] = await db.select().from(administrativeVersionsTable)
        .where(eq(administrativeVersionsTable.id, versionId.data)).limit(1);
      if (!version) { res.status(404).json({ error: "Không tìm thấy phiên bản địa giới." }); return; }
      const [provinceRows, wardRows] = await Promise.all([
        db.select({ id: administrativeProvincesTable.id }).from(administrativeProvincesTable)
          .where(eq(administrativeProvincesTable.administrativeVersionId, versionId.data)).limit(1),
        db.select({ id: administrativeWardsTable.id }).from(administrativeWardsTable)
          .where(eq(administrativeWardsTable.administrativeVersionId, versionId.data)).limit(1),
      ]);
      if (!provinceRows.length || !wardRows.length) {
        res.status(409).json({ error: "Phiên bản phải có ít nhất một tỉnh/thành và một phường/xã trước khi kích hoạt." });
        return;
      }
      if (version.status === "active") {
        res.status(409).json({ error: "Phiên bản này đang được áp dụng." });
        return;
      }
      const [currentActive] = await db.select().from(administrativeVersionsTable)
        .where(eq(administrativeVersionsTable.status, "active")).limit(1);
      if (currentActive && version.effectiveFrom <= currentActive.effectiveFrom) {
        res.status(409).json({ error: "Ngày hiệu lực của phiên bản mới phải sau ngày bắt đầu của phiên bản đang áp dụng." });
        return;
      }
      await db.transaction(async (tx) => {
        if (currentActive) {
          const priorEffectiveTo = new Date(`${version.effectiveFrom}T00:00:00.000Z`);
          priorEffectiveTo.setUTCDate(priorEffectiveTo.getUTCDate() - 1);
          await tx.update(administrativeVersionsTable).set({
            status: "archived",
            effectiveTo: priorEffectiveTo.toISOString().slice(0, 10),
            updatedAt: new Date(),
          }).where(eq(administrativeVersionsTable.id, currentActive.id));
        }
        await tx.update(administrativeVersionsTable).set({ status: "active", updatedAt: new Date() })
          .where(eq(administrativeVersionsTable.id, versionId.data));
        await tx.insert(auditLogsTable).values({
          userId: contextOf(res).user.id,
          portalType: "super_admin",
          action: "publish",
          module: "administrative_geography",
          entityType: "administrative_version",
          entityId: versionId.data,
          beforeData: { status: version.status },
          afterData: { status: "active", versionCode: version.versionCode },
        });
      });
      res.json({ id: versionId.data, status: "active" });
    } catch (error) { next(error); }
  },
);

router.get(
  "/v1/admin/territories",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (_req, res, next) => {
    try {
      const rows = await db.select({
        territory: territoriesTable,
        parentName: sql<string | null>`parent.territory_name`,
        managerName: sql<string | null>`coalesce(
          (select manager.display_name
             from territory_user_assignments assignment
             join app_users manager on manager.id = assignment.user_id
            where assignment.territory_id = ${territoriesTable.id}
              and assignment.assignment_role = 'territory_manager'
              and assignment.status = 'active'
              and assignment.is_primary = true
              and assignment.effective_from <= current_date
              and (assignment.effective_to is null or assignment.effective_to >= current_date)
            order by assignment.effective_from desc limit 1),
          ${appUsersTable.displayName}
        )`,
        assignedProvinceNames: sql<string[]>`coalesce(
          (select array_agg(distinct province.province_name order by province.province_name)
             from territory_provinces territory_province
             join administrative_provinces province on province.id = territory_province.province_id
             join administrative_versions version on version.id = province.administrative_version_id
            where territory_province.territory_id = ${territoriesTable.id}
              and version.status = 'active'
              and territory_province.effective_from <= current_date
              and (territory_province.effective_to is null or territory_province.effective_to >= current_date)),
          '{}'::text[]
        )`,
      }).from(territoriesTable)
        .leftJoin(sql`territories as parent`, sql`parent.id = ${territoriesTable.parentTerritoryId}`)
        .leftJoin(appUsersTable, eq(appUsersTable.id, territoriesTable.managerUserId))
        .orderBy(asc(territoriesTable.territoryName));
      res.json(rows.map(({ territory, parentName, managerName, assignedProvinceNames }) => ({ ...territory, parentName, managerName, assignedProvinceNames })));
    } catch (error) { next(error); }
  },
);

router.post(
  "/v1/admin/territories",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const parsed = territoryBody.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
      const [territory] = await db.insert(territoriesTable).values({
        ...parsed.data,
        parentTerritoryId: parsed.data.parentTerritoryId ?? null,
        territoryNameEn: parsed.data.territoryNameEn ?? null,
        managerUserId: parsed.data.managerUserId ?? null,
        effectiveTo: parsed.data.effectiveTo ?? null,
      }).returning();
      await db.insert(territoryStatusHistoryTable).values({
        territoryId: territory.id,
        oldStatus: null,
        newStatus: territory.status,
        changeReason: "Tạo mới",
        changedBy: contextOf(res).user.id,
      });
      await recordTenancyAudit(contextOf(res), "create", "territory", territory.id, {
        territoryCode: territory.territoryCode, status: territory.status,
      });
      res.status(201).json(territory);
    } catch (error) { next(error); }
  },
);

router.patch(
  "/v1/admin/territories/:id",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const id = z.string().uuid().safeParse(req.params.id);
      const parsed = territoryBody.partial().safeParse(req.body);
      if (!id.success || !parsed.success || !Object.keys(parsed.data).length) {
        res.status(400).json({ error: !id.success ? "Mã Territory không hợp lệ." : parsed.success ? "Không có trường cần cập nhật." : parsed.error.message });
        return;
      }
      const [before] = await db.select().from(territoriesTable).where(eq(territoriesTable.id, id.data)).limit(1);
      if (!before) { res.status(404).json({ error: "Không tìm thấy Territory." }); return; }
      const nextParentId = parsed.data.parentTerritoryId === undefined ? before.parentTerritoryId : parsed.data.parentTerritoryId;
      if (nextParentId === id.data) { res.status(409).json({ error: "Territory không thể là cha của chính nó." }); return; }
      if (nextParentId) {
        const cycle = await db.execute(sql`
          with recursive parents as (
            select id, parent_territory_id from territories where id = ${nextParentId}::uuid
            union all
            select t.id, t.parent_territory_id
            from territories t join parents p on t.id = p.parent_territory_id
          )
          select exists(select 1 from parents where id = ${id.data}::uuid) as creates_cycle
        `);
        if ((cycle.rows[0] as { creates_cycle?: boolean } | undefined)?.creates_cycle) {
          res.status(409).json({ error: "Không thể gán Territory con vì thao tác này tạo vòng lặp." }); return;
        }
      }
      const [updated] = await db.update(territoriesTable).set({
        ...parsed.data,
        territoryNameEn: parsed.data.territoryNameEn === undefined ? before.territoryNameEn : parsed.data.territoryNameEn,
        parentTerritoryId: nextParentId,
        managerUserId: parsed.data.managerUserId === undefined ? before.managerUserId : parsed.data.managerUserId,
        effectiveTo: parsed.data.effectiveTo === undefined ? before.effectiveTo : parsed.data.effectiveTo,
        updatedAt: new Date(),
      }).where(eq(territoriesTable.id, id.data)).returning();
      if (updated.status !== before.status) {
        await db.insert(territoryStatusHistoryTable).values({
          territoryId: updated.id,
          oldStatus: before.status,
          newStatus: updated.status,
          changeReason: typeof req.body.changeReason === "string" ? req.body.changeReason.slice(0, 1000) : "",
          changedBy: contextOf(res).user.id,
        });
      }
      await recordTenancyAudit(contextOf(res), "update", "territory", updated.id, {
        territoryName: updated.territoryName, status: updated.status, parentTerritoryId: updated.parentTerritoryId,
      }, {
        territoryName: before.territoryName, status: before.status, parentTerritoryId: before.parentTerritoryId,
      });
      res.json(updated);
    } catch (error) { next(error); }
  },
);

router.post(
  "/v1/admin/territories/:id/provinces",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const id = z.string().uuid().safeParse(req.params.id);
      const body = z.object({ provinceIds: z.array(z.string().uuid()).min(1).max(1000), effectiveFrom: dateField, effectiveTo: nullableDateField }).safeParse(req.body);
      if (!id.success || !body.success) { res.status(400).json({ error: !id.success ? "Mã Territory không hợp lệ." : body.error?.message ?? "Dữ liệu phân công không hợp lệ." }); return; }
      const [territory] = await db.select().from(territoriesTable).where(eq(territoriesTable.id, id.data)).limit(1);
      if (!territory) { res.status(404).json({ error: "Không tìm thấy Territory." }); return; }
      if (body.data.effectiveTo && body.data.effectiveTo < body.data.effectiveFrom) {
        res.status(400).json({ error: "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu." }); return;
      }
      const [activeVersion] = await db.select({ id: administrativeVersionsTable.id }).from(administrativeVersionsTable)
        .where(eq(administrativeVersionsTable.status, "active")).limit(1);
      if (!activeVersion) { res.status(409).json({ error: "Chưa có phiên bản địa giới đang áp dụng." }); return; }
      const provinces = await db.select({ id: administrativeProvincesTable.id }).from(administrativeProvincesTable)
        .where(and(
          eq(administrativeProvincesTable.administrativeVersionId, activeVersion.id),
          inArray(administrativeProvincesTable.id, body.data.provinceIds),
        ));
      if (provinces.length !== new Set(body.data.provinceIds).size) {
        res.status(400).json({ error: "Một hoặc nhiều tỉnh/thành không thuộc phiên bản địa giới đang áp dụng." }); return;
      }
      const assignments = await db.insert(territoryProvincesTable).values(body.data.provinceIds.map((provinceId) => ({
        territoryId: id.data,
        provinceId,
        effectiveFrom: body.data.effectiveFrom,
        effectiveTo: body.data.effectiveTo ?? null,
      }))).onConflictDoNothing().returning();
      await recordTenancyAudit(contextOf(res), "assign_provinces", "territory", id.data, {
        provinceIds: assignments.map((assignment) => assignment.provinceId),
      });
      res.status(201).json({ assignments });
    } catch (error) { next(error); }
  },
);

router.get(
  "/v1/admin/territories/:id/provinces",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const id = z.string().uuid().safeParse(req.params.id);
      if (!id.success) { res.status(400).json({ error: "Mã Territory không hợp lệ." }); return; }
      const rows = await db.select({
        assignment: territoryProvincesTable,
        provinceName: administrativeProvincesTable.provinceName,
        provinceCode: administrativeProvincesTable.provinceCode,
      }).from(territoryProvincesTable)
        .innerJoin(administrativeProvincesTable, eq(administrativeProvincesTable.id, territoryProvincesTable.provinceId))
        .where(eq(territoryProvincesTable.territoryId, id.data))
        .orderBy(asc(territoryProvincesTable.effectiveFrom), asc(administrativeProvincesTable.provinceName));
      res.json(rows.map(({ assignment, provinceName, provinceCode }) => ({ ...assignment, provinceName, provinceCode })));
    } catch (error) { next(error); }
  },
);

router.get(
  "/v1/admin/territory-users",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (_req, res, next) => {
    try {
      const users = await db.select({
        id: appUsersTable.id,
        displayName: appUsersTable.displayName,
        email: appUsersTable.email,
      }).from(appUsersTable).where(eq(appUsersTable.status, "active"))
        .orderBy(asc(appUsersTable.displayName), asc(appUsersTable.email));
      res.json(users);
    } catch (error) { next(error); }
  },
);

router.get(
  "/v1/admin/territories/:id/users",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const id = z.string().uuid().safeParse(req.params.id);
      if (!id.success) { res.status(400).json({ error: "Mã Territory không hợp lệ." }); return; }
      const rows = await db.select({
        assignment: territoryUserAssignmentsTable,
        displayName: appUsersTable.displayName,
        email: appUsersTable.email,
      }).from(territoryUserAssignmentsTable)
        .innerJoin(appUsersTable, eq(appUsersTable.id, territoryUserAssignmentsTable.userId))
        .where(eq(territoryUserAssignmentsTable.territoryId, id.data))
        .orderBy(desc(territoryUserAssignmentsTable.effectiveFrom));
      res.json(rows.map(({ assignment, displayName, email }) => ({ ...assignment, displayName, email })));
    } catch (error) { next(error); }
  },
);

router.post(
  "/v1/admin/territories/:id/users",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const id = z.string().uuid().safeParse(req.params.id);
      const body = z.object({
        userId: z.string().uuid(),
        assignmentRole: z.enum(["territory_manager", "supervisor", "viewer"]),
        effectiveFrom: dateField,
        effectiveTo: nullableDateField,
        isPrimary: z.boolean().default(false),
      }).safeParse(req.body);
      if (!id.success || !body.success) { res.status(400).json({ error: !id.success ? "Mã Territory không hợp lệ." : body.error?.message ?? "Dữ liệu phân công không hợp lệ." }); return; }
      if (body.data.effectiveTo && body.data.effectiveTo < body.data.effectiveFrom) {
        res.status(400).json({ error: "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu." }); return;
      }
      const [[territory], [user]] = await Promise.all([
        db.select({ id: territoriesTable.id }).from(territoriesTable).where(eq(territoriesTable.id, id.data)).limit(1),
        db.select({ id: appUsersTable.id }).from(appUsersTable).where(and(eq(appUsersTable.id, body.data.userId), eq(appUsersTable.status, "active"))).limit(1),
      ]);
      if (!territory) { res.status(404).json({ error: "Không tìm thấy Territory." }); return; }
      if (!user) { res.status(400).json({ error: "Người dùng không tồn tại hoặc chưa được kích hoạt." }); return; }
      if (body.data.isPrimary) {
        const rangeEnd = body.data.effectiveTo ?? "9999-12-31";
        const [conflict] = await db.select({ id: territoryUserAssignmentsTable.id })
          .from(territoryUserAssignmentsTable)
          .where(and(
            eq(territoryUserAssignmentsTable.territoryId, id.data),
            eq(territoryUserAssignmentsTable.isPrimary, true),
            eq(territoryUserAssignmentsTable.status, "active"),
            sql`${territoryUserAssignmentsTable.effectiveFrom} <= ${rangeEnd}::date`,
            sql`(${territoryUserAssignmentsTable.effectiveTo} is null or ${territoryUserAssignmentsTable.effectiveTo} >= ${body.data.effectiveFrom}::date)`,
          )).limit(1);
        if (conflict) { res.status(409).json({ error: "Đã có người phụ trách chính trong khoảng thời gian bị trùng." }); return; }
      }
      const [assignment] = await db.insert(territoryUserAssignmentsTable).values({
        ...body.data,
        territoryId: id.data,
        effectiveTo: body.data.effectiveTo ?? null,
      }).returning();
      await recordTenancyAudit(contextOf(res), "assign_user", "territory", id.data, {
        assignmentId: assignment.id, userId: assignment.userId, assignmentRole: assignment.assignmentRole,
      });
      res.status(201).json(assignment);
    } catch (error) { next(error); }
  },
);

router.get(
  "/v1/admin/partner-coverage",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (_req, res, next) => {
    try {
      const rows = await db.select({
        coverage: partnerTerritoriesTable,
        partnerName: partnersTable.partnerName,
        territoryName: territoriesTable.territoryName,
        provinceName: administrativeProvincesTable.provinceName,
      }).from(partnerTerritoriesTable)
        .innerJoin(partnersTable, eq(partnersTable.id, partnerTerritoriesTable.partnerId))
        .leftJoin(territoriesTable, eq(territoriesTable.id, partnerTerritoriesTable.territoryId))
        .leftJoin(administrativeProvincesTable, eq(administrativeProvincesTable.id, partnerTerritoriesTable.provinceId))
        .orderBy(desc(partnerTerritoriesTable.createdAt));
      res.json(rows.map(({ coverage, partnerName, territoryName, provinceName }) => ({
        ...coverage, partnerName, territoryName, provinceName,
      })));
    } catch (error) { next(error); }
  },
);

router.post(
  "/v1/admin/partner-coverage",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const parsed = coverageBody.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
      if (parsed.data.provinceId) {
        const [activeVersion] = await db.select({ id: administrativeVersionsTable.id }).from(administrativeVersionsTable)
          .where(eq(administrativeVersionsTable.status, "active")).limit(1);
        const [province] = activeVersion ? await db.select({ id: administrativeProvincesTable.id }).from(administrativeProvincesTable)
          .where(and(eq(administrativeProvincesTable.id, parsed.data.provinceId), eq(administrativeProvincesTable.administrativeVersionId, activeVersion.id))).limit(1) : [];
        if (!province) { res.status(400).json({ error: "Tỉnh/thành phải thuộc phiên bản địa giới đang áp dụng." }); return; }
      }
      const [coverage] = await db.insert(partnerTerritoriesTable).values({
        ...parsed.data,
        territoryId: parsed.data.territoryId ?? null,
        provinceId: parsed.data.provinceId ?? null,
        effectiveTo: parsed.data.effectiveTo ?? null,
      }).returning();
      await recordTenancyAudit(contextOf(res), "create", "partner_coverage", coverage.id, {
        partnerId: coverage.partnerId, territoryId: coverage.territoryId, provinceId: coverage.provinceId,
        approvalStatus: coverage.approvalStatus,
      });
      res.status(201).json(coverage);
    } catch (error) { next(error); }
  },
);

router.post(
  "/v1/admin/partner-coverage/:id/:decision",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const id = z.string().uuid().safeParse(req.params.id);
      const decision = z.enum(["approve", "reject"]).safeParse(req.params.decision);
      const body = z.object({ notes: z.string().trim().max(4000).optional() }).safeParse(req.body);
      if (!id.success || !decision.success || !body.success) {
        res.status(400).json({ error: !id.success ? "Mã coverage không hợp lệ." : !decision.success ? "Thao tác phê duyệt không hợp lệ." : body.error?.message ?? "Dữ liệu quyết định không hợp lệ." });
        return;
      }
      const [before] = await db.select().from(partnerTerritoriesTable).where(eq(partnerTerritoriesTable.id, id.data)).limit(1);
      if (!before) { res.status(404).json({ error: "Không tìm thấy coverage." }); return; }
      if (before.approvalStatus !== "pending") { res.status(409).json({ error: "Chỉ coverage đang chờ mới được phê duyệt hoặc từ chối." }); return; }
      const status = decision.data === "approve" ? "approved" : "rejected";
      const [coverage] = await db.update(partnerTerritoriesTable).set({
        approvalStatus: status,
        approvedBy: contextOf(res).user.id,
        approvedAt: new Date(),
        notes: body.data.notes ?? before.notes,
        updatedAt: new Date(),
      }).where(eq(partnerTerritoriesTable.id, id.data)).returning();
      await recordTenancyAudit(contextOf(res), decision.data, "partner_coverage", coverage.id, {
        approvalStatus: status, approvedBy: coverage.approvedBy,
      }, { approvalStatus: before.approvalStatus });
      res.json(coverage);
    } catch (error) { next(error); }
  },
);

router.get(
  "/v1/admin/site-addresses",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const siteId = typeof req.query.siteId === "string" ? req.query.siteId : undefined;
      const rows = await db.select({
        address: siteAddressesTable,
        siteName: locationsTable.locationName,
        partnerName: partnersTable.partnerName,
        provinceName: administrativeProvincesTable.provinceName,
      }).from(siteAddressesTable)
        .innerJoin(locationsTable, eq(locationsTable.id, siteAddressesTable.siteId))
        .leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
        .innerJoin(administrativeProvincesTable, eq(administrativeProvincesTable.id, siteAddressesTable.provinceId))
        .where(siteId ? eq(siteAddressesTable.siteId, siteId) : undefined)
        .orderBy(desc(siteAddressesTable.effectiveFrom));
      res.json(rows.map(({ address, siteName, partnerName, provinceName }) => ({ ...address, siteName, partnerName, provinceName })));
    } catch (error) { next(error); }
  },
);

router.post(
  "/v1/admin/site-addresses",
  requirePermission("tenancy.write", { platformOnly: true }),
  async (req, res, next) => {
    try {
      const parsed = siteAddressBody.safeParse(req.body);
      if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
      if (parsed.data.googleMapsUrl && !isGoogleMapsUrl(parsed.data.googleMapsUrl)) {
        res.status(400).json({ error: "Google Maps URL không hợp lệ." });
        return;
      }
      if ((parsed.data.latitude == null) !== (parsed.data.longitude == null)) {
        res.status(400).json({ error: "Cần nhập đồng thời vĩ độ và kinh độ." }); return;
      }
      const [site] = await db.select().from(locationsTable).where(eq(locationsTable.id, parsed.data.siteId)).limit(1);
      if (!site) { res.status(404).json({ error: "Không tìm thấy trạm." }); return; }
      const [currentAddress] = await db.select().from(siteAddressesTable)
        .where(and(eq(siteAddressesTable.siteId, parsed.data.siteId), eq(siteAddressesTable.isPrimary, true), isNull(siteAddressesTable.effectiveTo)))
        .limit(1);
      if (currentAddress && parsed.data.effectiveFrom <= currentAddress.effectiveFrom) {
        res.status(409).json({ error: "Ngày hiệu lực địa chỉ mới phải sau ngày bắt đầu của địa chỉ hiện tại." });
        return;
      }
      const [activeVersion] = await db.select({ id: administrativeVersionsTable.id }).from(administrativeVersionsTable)
        .where(eq(administrativeVersionsTable.status, "active")).limit(1);
      if (!activeVersion) { res.status(409).json({ error: "Chưa có phiên bản địa giới được phê duyệt." }); return; }
      const [province] = await db.select({ id: administrativeProvincesTable.id }).from(administrativeProvincesTable)
        .where(and(
          eq(administrativeProvincesTable.id, parsed.data.provinceId),
          eq(administrativeProvincesTable.administrativeVersionId, activeVersion.id),
        )).limit(1);
      if (!province) { res.status(400).json({ error: "Tỉnh/thành không thuộc phiên bản địa giới đang áp dụng." }); return; }
      if (parsed.data.wardId) {
        const [ward] = await db.select({ id: administrativeWardsTable.id }).from(administrativeWardsTable)
          .where(and(
            eq(administrativeWardsTable.id, parsed.data.wardId),
            eq(administrativeWardsTable.provinceId, parsed.data.provinceId),
            eq(administrativeWardsTable.administrativeVersionId, activeVersion.id),
          )).limit(1);
        if (!ward) { res.status(400).json({ error: "Phường/xã không thuộc tỉnh/thành và phiên bản đã chọn." }); return; }
      }
      if (site.partnerId) {
        const approvedCoverage = await db.select({ id: partnerTerritoriesTable.id })
          .from(partnerTerritoriesTable)
          .leftJoin(territoryProvincesTable, eq(territoryProvincesTable.territoryId, partnerTerritoriesTable.territoryId))
          .leftJoin(territoriesTable, eq(territoriesTable.id, partnerTerritoriesTable.territoryId))
          .where(and(
            eq(partnerTerritoriesTable.partnerId, site.partnerId),
            eq(partnerTerritoriesTable.approvalStatus, "approved"),
            inArray(partnerTerritoriesTable.coverageType, ["development", "both"]),
            sql`${partnerTerritoriesTable.effectiveFrom} <= ${parsed.data.effectiveFrom}::date`,
            sql`(${partnerTerritoriesTable.effectiveTo} is null or ${partnerTerritoriesTable.effectiveTo} >= ${parsed.data.effectiveFrom}::date)`,
            or(
              eq(partnerTerritoriesTable.provinceId, parsed.data.provinceId),
              and(
                eq(territoryProvincesTable.provinceId, parsed.data.provinceId),
                eq(territoriesTable.status, "active"),
                sql`${territoriesTable.effectiveFrom} <= ${parsed.data.effectiveFrom}::date`,
                sql`(${territoriesTable.effectiveTo} is null or ${territoriesTable.effectiveTo} >= ${parsed.data.effectiveFrom}::date)`,
                sql`${territoryProvincesTable.effectiveFrom} <= ${parsed.data.effectiveFrom}::date`,
                sql`(${territoryProvincesTable.effectiveTo} is null or ${territoryProvincesTable.effectiveTo} >= ${parsed.data.effectiveFrom}::date)`,
              ),
            ),
          )).limit(1);
        if (!approvedCoverage.length) {
          res.status(403).json({ error: "Đối tác chưa có coverage phát triển được duyệt tại tỉnh/thành này." }); return;
        }
      }
      const inserted = await db.transaction(async (tx) => {
        const previousDate = new Date(`${parsed.data.effectiveFrom}T00:00:00.000Z`);
        previousDate.setUTCDate(previousDate.getUTCDate() - 1);
        await tx.update(siteAddressesTable).set({ effectiveTo: previousDate.toISOString().slice(0, 10), isPrimary: false, updatedAt: new Date() })
          .where(and(eq(siteAddressesTable.siteId, parsed.data.siteId), eq(siteAddressesTable.isPrimary, true), isNull(siteAddressesTable.effectiveTo)));
        const [address] = await tx.insert(siteAddressesTable).values({
          ...parsed.data,
          administrativeVersionId: activeVersion.id,
          wardId: parsed.data.wardId ?? null,
          postalCode: parsed.data.postalCode ?? null,
          latitude: parsed.data.latitude?.toString() ?? null,
          longitude: parsed.data.longitude?.toString() ?? null,
          googleMapsUrl: parsed.data.googleMapsUrl ?? null,
        }).returning();
        await tx.insert(auditLogsTable).values({
          userId: contextOf(res).user.id,
          portalType: "super_admin",
          action: "create",
          module: "site_location",
          entityType: "site_address",
          entityId: address.id,
          afterData: { siteId: address.siteId, provinceId: address.provinceId, administrativeVersionId: address.administrativeVersionId },
        });
        return address;
      });
      res.status(201).json(inserted);
    } catch (error) { next(error); }
  },
);

router.get(
  "/v1/admin/geography/dashboard",
  requirePermission("tenancy.read", { platformOnly: true }),
  async (_req, res, next) => {
    try {
      const [version] = await db.select().from(administrativeVersionsTable)
        .where(eq(administrativeVersionsTable.status, "active")).limit(1);
      if (!version) { res.json({ version: null, totals: null, note: "Chưa có bộ dữ liệu địa giới chính thức được kích hoạt." }); return; }
      const [provinceRows, partnerRows, siteRows, activeSiteRows, wardRows] = await Promise.all([
        db.select({ count: sql<number>`count(*)::int` }).from(administrativeProvincesTable)
          .where(eq(administrativeProvincesTable.administrativeVersionId, version.id)),
        db.select({ count: sql<number>`count(distinct ${partnerTerritoriesTable.partnerId})::int` }).from(partnerTerritoriesTable)
          .leftJoin(territoryProvincesTable, eq(territoryProvincesTable.territoryId, partnerTerritoriesTable.territoryId))
          .where(and(
            eq(partnerTerritoriesTable.approvalStatus, "approved"),
            sql`(${partnerTerritoriesTable.provinceId} in (select id from administrative_provinces where administrative_version_id = ${version.id}) or ${territoryProvincesTable.provinceId} in (select id from administrative_provinces where administrative_version_id = ${version.id}))`,
          )),
        db.select({ count: sql<number>`count(distinct ${siteAddressesTable.siteId})::int` }).from(siteAddressesTable)
          .where(and(eq(siteAddressesTable.administrativeVersionId, version.id), isNull(siteAddressesTable.effectiveTo))),
        db.select({ count: sql<number>`count(distinct ${siteAddressesTable.siteId})::int` }).from(siteAddressesTable)
          .innerJoin(locationsTable, eq(locationsTable.id, siteAddressesTable.siteId))
          .where(and(eq(siteAddressesTable.administrativeVersionId, version.id), isNull(siteAddressesTable.effectiveTo), eq(locationsTable.status, "active"))),
        db.select({ count: sql<number>`count(*)::int` }).from(administrativeWardsTable)
          .where(eq(administrativeWardsTable.administrativeVersionId, version.id)),
      ]);
      res.json({
        version,
        totals: {
          provinces: provinceRows[0]?.count ?? 0,
          partnersWithApprovedCoverage: partnerRows[0]?.count ?? 0,
          sitesWithVersionedAddress: siteRows[0]?.count ?? 0,
          activeSitesWithVersionedAddress: activeSiteRows[0]?.count ?? 0,
          wards: wardRows[0]?.count ?? 0,
        },
        note: "Các KPI chỉ gồm số liệu có quan hệ địa giới phiên bản hóa; chưa liên kết đơn hàng/khách/xe vào phiên bản chính thức.",
      });
    } catch (error) { next(error); }
  },
);

export default router;
