import { Router, type IRouter } from "express";
import { asc, count, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import {
  communicationProtocolsTable,
  db,
  deviceModelsTable,
  devicesTable,
  deviceTypesTable,
  equipmentCategoriesTable,
  equipmentManufacturersTable,
  machineModelsTable,
  machineTypesTable,
  platformWashModelsTable,
  siteWashModelVehicleTypesTable,
  vehicleBrandsTable,
  vehicleClassificationMappingsTable,
  vehicleModelsTable,
  vehicleTypeProfilesTable,
  vehicleTypesTable,
  washModelVehicleTypesTable,
} from "@workspace/db";
import {
  CreateMasterCatalogItemBody,
  ListMasterCatalogItemsParams,
  ListMasterCatalogItemsResponse,
  ListMasterCatalogItemsResponseItem,
  ReviewServiceCompatibilityResponse,
  UpdateMasterCatalogItemBody,
  UpdateMasterCatalogItemParams,
} from "@workspace/api-zod";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { compatibilityReview } from "../lib/serviceCompatibility";
import { recordTenancyAudit } from "./tenancy";

const router: IRouter = Router();
type Row = Record<string, unknown>;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Where the codes of a field come from. `only` narrows them, such as machine categories for a machine type. */
type Source = { table: PgTable; code: PgColumn; status: PgColumn; only?: SQL };
type Field =
  | { kind: "text"; label: string; maxLength: number; pattern?: RegExp; nullable?: boolean }
  | { kind: "choice"; label: string; values: readonly string[]; fixed?: boolean }
  | { kind: "ref" | "refs"; label: string; source: Source; optional?: boolean };
type Catalog = {
  label: string;
  table: PgTable;
  code: PgColumn;
  /** Column names in the table when they differ from code and name. */
  codeKey?: string;
  nameKey?: string;
  fields: Record<string, Field>;
  usedBy: Array<{ table: PgTable; column: PgColumn; list?: boolean }>;
};

const source = (table: PgTable & { code: PgColumn; status: PgColumn }, only?: SQL): Source => ({ table, code: table.code, status: table.status, only });
const vehicleTypeSource: Source = { table: vehicleTypesTable, code: vehicleTypesTable.typeCode, status: vehicleTypesTable.status };
const vehicleClassSource: Source = { table: vehicleTypeProfilesTable, code: vehicleTypeProfilesTable.typeCode, status: vehicleTypeProfilesTable.status };
const washModelSource: Source = {
  table: platformWashModelsTable, code: platformWashModelsTable.modelCode, status: platformWashModelsTable.status,
  only: sql`${platformWashModelsTable.status} <> 'retired'`,
};
const protocols: Field = { kind: "refs", label: "Giao thức", source: source(communicationProtocolsTable), optional: true };
const manufacturer: Field = { kind: "ref", label: "Nhà sản xuất", source: source(equipmentManufacturersTable) };

const catalogs = {
  "vehicle-types": {
    label: "loại xe", table: vehicleTypesTable, code: vehicleTypesTable.typeCode, codeKey: "typeCode", nameKey: "typeName",
    fields: {
      standardCode: { kind: "text", label: "Mã chuẩn", maxLength: 20, pattern: /^[A-Z0-9][A-Z0-9_-]*$/, nullable: true },
      categoryName: { kind: "text", label: "Nhóm xe", maxLength: 100 },
      // Prices, bays and past orders are stored by this group, so it is settled when the type is created.
      operationalClass: { kind: "choice", label: "Nhóm giá và vận hành", values: ["motorcycle", "car", "commercial"], fixed: true },
    },
    usedBy: [
      { table: vehicleTypeProfilesTable, column: vehicleTypeProfilesTable.washTypeCode },
      { table: washModelVehicleTypesTable, column: washModelVehicleTypesTable.vehicleTypeCode },
      { table: siteWashModelVehicleTypesTable, column: siteWashModelVehicleTypesTable.vehicleTypeCode },
    ],
  },
  "vehicle-brands": {
    label: "hãng xe", table: vehicleBrandsTable, code: vehicleBrandsTable.code, fields: {},
    usedBy: [{ table: vehicleModelsTable, column: vehicleModelsTable.brandCode }],
  },
  "vehicle-models": {
    label: "mẫu xe", table: vehicleModelsTable, code: vehicleModelsTable.code,
    fields: {
      brandCode: { kind: "ref", label: "Hãng xe", source: source(vehicleBrandsTable) },
      vehicleClassCode: { kind: "ref", label: "Dòng xe", source: vehicleClassSource },
    },
    usedBy: [],
  },
  "vehicle-classifications": {
    label: "ánh xạ nhận diện", table: vehicleClassificationMappingsTable, code: vehicleClassificationMappingsTable.code,
    fields: {
      vehicleTypeCode: { kind: "ref", label: "Loại xe", source: vehicleTypeSource },
      vehicleClassCode: { kind: "ref", label: "Dòng xe", source: vehicleClassSource, optional: true },
    },
    usedBy: [],
  },
  "equipment-categories": {
    label: "nhóm thiết bị và máy", table: equipmentCategoriesTable, code: equipmentCategoriesTable.code,
    fields: { kind: { kind: "choice", label: "Dùng cho", values: ["device", "machine"], fixed: true } },
    usedBy: [
      { table: deviceTypesTable, column: deviceTypesTable.categoryCode },
      { table: machineTypesTable, column: machineTypesTable.categoryCode },
    ],
  },
  manufacturers: {
    label: "nhà sản xuất", table: equipmentManufacturersTable, code: equipmentManufacturersTable.code, fields: {},
    usedBy: [
      { table: deviceModelsTable, column: deviceModelsTable.manufacturerCode },
      { table: machineModelsTable, column: machineModelsTable.manufacturerCode },
    ],
  },
  protocols: {
    label: "giao thức", table: communicationProtocolsTable, code: communicationProtocolsTable.code,
    fields: { transport: { kind: "choice", label: "Đường truyền", values: ["ethernet", "serial"] } },
    usedBy: [
      { table: deviceModelsTable, column: deviceModelsTable.protocolCodes, list: true },
      { table: machineModelsTable, column: machineModelsTable.protocolCodes, list: true },
    ],
  },
  "device-types": {
    label: "loại thiết bị", table: deviceTypesTable, code: deviceTypesTable.code,
    fields: { categoryCode: { kind: "ref", label: "Nhóm thiết bị", source: source(equipmentCategoriesTable, eq(equipmentCategoriesTable.kind, "device")) } },
    usedBy: [{ table: deviceModelsTable, column: deviceModelsTable.deviceTypeCode }],
  },
  "device-models": {
    label: "mẫu thiết bị", table: deviceModelsTable, code: deviceModelsTable.code,
    fields: { deviceTypeCode: { kind: "ref", label: "Loại thiết bị", source: source(deviceTypesTable) }, manufacturerCode: manufacturer, protocolCodes: protocols },
    usedBy: [{ table: devicesTable, column: devicesTable.deviceModelCode }],
  },
  "machine-types": {
    label: "loại máy rửa", table: machineTypesTable, code: machineTypesTable.code,
    fields: {
      categoryCode: { kind: "ref", label: "Nhóm máy", source: source(equipmentCategoriesTable, eq(equipmentCategoriesTable.kind, "machine")) },
      washModelCodes: { kind: "refs", label: "Mô hình rửa tương thích", source: washModelSource },
    },
    usedBy: [{ table: machineModelsTable, column: machineModelsTable.machineTypeCode }],
  },
  "machine-models": {
    label: "mẫu máy rửa", table: machineModelsTable, code: machineModelsTable.code,
    fields: { machineTypeCode: { kind: "ref", label: "Loại máy", source: source(machineTypesTable) }, manufacturerCode: manufacturer, protocolCodes: protocols },
    usedBy: [],
  },
} satisfies Record<string, Catalog>;

const catalogOf = (key: string): Catalog => catalogs[key as keyof typeof catalogs];
const message = (error: unknown, depth = 0): string | null => {
  if (!error || typeof error !== "object" || depth > 5) return null;
  const candidate = error as { code?: unknown; cause?: unknown };
  return candidate.code === "23505" ? "Mã này đã được dùng trong danh mục." : message(candidate.cause, depth + 1);
};

async function usage(catalog: Catalog, codes: string[]) {
  const totals = new Map<string, number>();
  if (!codes.length) return totals;
  const results = await Promise.all(catalog.usedBy.map(({ table, column, list }) => {
    const code = list ? sql<string>`unnest(${column})` : sql<string>`${column}`;
    const rows = db.$with("used").as(db.select({ code: code.as("code") }).from(table));
    return db.with(rows).select({ code: rows.code, total: count() }).from(rows).where(inArray(rows.code, codes)).groupBy(rows.code);
  }));
  for (const row of results.flat()) totals.set(row.code, (totals.get(row.code) ?? 0) + row.total);
  return totals;
}

function present(catalog: Catalog, row: Row, used: number) {
  return ListMasterCatalogItemsResponseItem.parse({
    code: row[catalog.codeKey ?? "code"],
    name: row[catalog.nameKey ?? "name"],
    description: row.description,
    status: row.status,
    sortOrder: row.sortOrder,
    attributes: Object.fromEntries(Object.keys(catalog.fields).map((key) => [key, row[key] ?? null])),
    usedBy: used,
  });
}

/** Checks the catalog's own fields. New codes must be in use; codes the entry already holds may be suspended since. */
async function readAttributes(tx: Tx, catalog: Catalog, input: Row, before: Row | null): Promise<{ values: Row } | { error: string }> {
  const values: Row = {};
  const unknown = Object.keys(input).filter((key) => !Object.hasOwn(catalog.fields, key));
  if (unknown.length) return { error: `Trường không hợp lệ: ${unknown.join(", ")}.` };
  for (const [key, field] of Object.entries(catalog.fields)) {
    const given = input[key];
    if (given === undefined) {
      if (!before && field.kind !== "text" && !("optional" in field && field.optional)) return { error: `Cần chọn ${field.label.toLowerCase()}.` };
      continue;
    }
    if (field.kind === "text") {
      const text = typeof given === "string" ? given.trim() : given === null ? "" : null;
      if (text === null || text.length > field.maxLength || (text && field.pattern && !field.pattern.test(text))) return { error: `${field.label} không hợp lệ.` };
      values[key] = text || (field.nullable ? null : "");
    } else if (field.kind === "choice") {
      if (typeof given !== "string" || !field.values.includes(given)) return { error: `${field.label} không hợp lệ.` };
      if (field.fixed && before && before[key] !== given) return { error: `${field.label} không đổi được sau khi tạo.` };
      values[key] = given;
    } else {
      const codes = field.kind === "refs"
        ? Array.isArray(given) && given.every((code) => typeof code === "string") ? [...new Set(given as string[])] : null
        : typeof given === "string" && given ? [given] : given === null && field.optional ? [] : null;
      if (!codes || (!codes.length && !field.optional)) return { error: `Cần chọn ${field.label.toLowerCase()}.` };
      const held = new Set(before ? [before[key]].flat() : []);
      const added = codes.filter((code) => !held.has(code));
      if (added.length) {
        const conditions = [inArray(field.source.code, added), field.source.only ?? eq(field.source.status, "active")];
        if (field.source.only && field.source !== washModelSource) conditions.push(eq(field.source.status, "active"));
        const found = await tx.select({ code: field.source.code }).from(field.source.table).where(sql.join(conditions, sql` and `));
        if (found.length !== added.length) return { error: `${field.label} không tồn tại hoặc đã ngừng dùng.` };
      }
      values[key] = field.kind === "refs" ? codes : codes[0] ?? null;
    }
  }
  return { values };
}

/** A station that serves this vehicle type would lose it at once, so the stations come first. */
async function blocksSuspension(tx: Tx, key: string, code: string) {
  if (key !== "vehicle-types") return null;
  const [row] = await tx.select({ total: count() }).from(siteWashModelVehicleTypesTable)
    .where(sql`${siteWashModelVehicleTypesTable.vehicleTypeCode} = ${code} and ${siteWashModelVehicleTypesTable.status} = 'active'`);
  return row?.total ? "Loại xe đang được trạm phục vụ. Hãy bỏ loại xe này khỏi các trạm trước khi ngừng dùng." : null;
}

router.get("/v1/tenancy/master-catalogs/:catalog", requirePermission("tenancy.read"), async (req, res, next): Promise<void> => {
  try {
    const params = ListMasterCatalogItemsParams.safeParse(req.params);
    if (!params.success) { res.status(404).json({ error: "Không có danh mục này." }); return; }
    const catalog = catalogOf(params.data.catalog);
    const rows = await db.select().from(catalog.table).orderBy(asc(sql`sort_order`), asc(catalog.code)) as Row[];
    const totals = await usage(catalog, rows.map((row) => String(row[catalog.codeKey ?? "code"])));
    res.json(ListMasterCatalogItemsResponse.parse(rows.map((row) => present(catalog, row, totals.get(String(row[catalog.codeKey ?? "code"])) ?? 0))));
  } catch (error) { next(error); }
});

router.post("/v1/tenancy/master-catalogs/:catalog", requirePermission("tenancy.write", { platformOnly: true }), async (req, res, next): Promise<void> => {
  try {
    const params = ListMasterCatalogItemsParams.safeParse(req.params);
    if (!params.success) { res.status(404).json({ error: "Không có danh mục này." }); return; }
    const body = CreateMasterCatalogItemBody.safeParse(req.body);
    if (!body.success) { res.status(400).json({ error: "Mã gồm chữ in hoa không dấu, số, gạch nối hoặc gạch dưới. Tên từ 1 đến 120 ký tự." }); return; }
    const catalog = catalogOf(params.data.catalog);
    const { code, name, attributes, ...common } = body.data;
    const result = await db.transaction(async (tx) => {
      const checked = await readAttributes(tx, catalog, attributes ?? {}, null);
      if ("error" in checked) return checked;
      const [row] = await tx.insert(catalog.table).values({
        ...common, ...checked.values, [catalog.codeKey ?? "code"]: code, [catalog.nameKey ?? "name"]: name.trim(),
      }).returning() as Row[];
      return { row: row! };
    });
    if ("error" in result) { res.status(400).json({ error: result.error }); return; }
    const item = present(catalog, result.row, 0);
    await recordTenancyAudit(res.locals.accessContext as AccessContext, "create", "master_catalog", `${params.data.catalog}:${item.code}`, { catalog: catalog.label, ...item });
    res.status(201).json(item);
  } catch (error) {
    const conflict = message(error);
    if (conflict) { res.status(409).json({ error: conflict }); return; }
    next(error);
  }
});

router.patch("/v1/tenancy/master-catalogs/:catalog/:code", requirePermission("tenancy.write", { platformOnly: true }), async (req, res, next): Promise<void> => {
  try {
    const params = UpdateMasterCatalogItemParams.safeParse(req.params);
    const body = UpdateMasterCatalogItemBody.safeParse(req.body);
    if (!params.success || !body.success || !Object.keys(body.data).length) { res.status(400).json({ error: "Không có thay đổi hợp lệ." }); return; }
    const { catalog: key, code } = params.data;
    const catalog = catalogOf(key);
    const { name, attributes, ...common } = body.data;
    const result = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(catalog.table).where(eq(catalog.code, code)).for("update") as Row[];
      if (!before) return { status: 404, error: "Không tìm thấy mục này." };
      const blocked = common.status === "suspended" && before.status === "active" ? await blocksSuspension(tx, key, code) : null;
      if (blocked) return { status: 409, error: blocked };
      const checked = await readAttributes(tx, catalog, attributes ?? {}, before);
      if ("error" in checked) return { status: 400, error: checked.error };
      const [row] = await tx.update(catalog.table).set({
        ...common, ...checked.values, ...(name === undefined ? {} : { [catalog.nameKey ?? "name"]: name.trim() }), updatedAt: new Date(),
      }).where(eq(catalog.code, code)).returning() as Row[];
      return { before, row: row! };
    });
    if (result.error !== undefined) { res.status(result.status).json({ error: result.error }); return; }
    const used = (await usage(catalog, [code])).get(code) ?? 0;
    const item = present(catalog, result.row, used);
    await recordTenancyAudit(res.locals.accessContext as AccessContext, "update", "master_catalog", `${key}:${code}`, { catalog: catalog.label, ...item }, { catalog: catalog.label, ...present(catalog, result.before, used) });
    res.json(item);
  } catch (error) {
    const conflict = message(error);
    if (conflict) { res.status(409).json({ error: conflict }); return; }
    next(error);
  }
});

router.get("/v1/tenancy/service-compatibility-review", requirePermission("tenancy.read", { platformOnly: true }), async (_req, res, next): Promise<void> => {
  try {
    res.json(ReviewServiceCompatibilityResponse.parse(await compatibilityReview()));
  } catch (error) { next(error); }
});

export default router;
