import { Router, type IRouter } from "express";
import { and, eq, inArray, max } from "drizzle-orm";
import {
  communicationProtocolsTable, db, deviceModelsTable, deviceTypesTable, machineTypesTable, platformWashModelsTable, resourceDeviceRequirementsTable,
  resourceProfileItemsTable, resourceProfilesTable, vehicleTypesTable,
} from "@workspace/db";
import {
  CreateResourceProfileBody, DecideResourceProfileBody, DecideResourceProfileParams, ListResourceProfilesResponse,
  UpdateResourceProfileBody, UpdateResourceProfileParams, UpdateResourceProfileResponse,
} from "@workspace/api-zod";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { loadProfiles, type Tx } from "../lib/stationResources";
import { recordTenancyAudit } from "./tenancy";

const router: IRouter = Router();
const manage = requirePermission("tenancy.write", { platformOnly: true });
type Input = (typeof CreateResourceProfileBody)["_output"];
const BAY_TYPES = ["SELF_SERVICE_BAY", "AUTOMATIC_BAY", "MANUAL_BAY", "DETAILING_BAY"];

async function problem(input: Input): Promise<string | null> {
  const keys = input.items.map((item) => item.itemKey);
  if (new Set(keys).size !== keys.length) return "Mỗi tài nguyên cần một mã riêng trong cấu hình.";
  if ((input.scope === "wash_model") !== Boolean(input.platformModelCode)) return "Cấu hình cho mô hình rửa cần chọn mô hình, cấu hình hạ tầng trạm thì không.";
  for (const item of input.items) {
    const parent = item.parentKey ? input.items.find((row) => row.itemKey === item.parentKey) : null;
    if (item.kind === "bay" && !BAY_TYPES.includes(item.bayType ?? "")) return `${item.name}: chọn loại khoang.`;
    if (item.kind === "machine" && parent?.kind !== "bay") return `${item.name}: máy rửa phải nằm trong một khoang.`;
    if (item.kind !== "machine" && item.parentKey) return `${item.name}: chỉ máy rửa mới nằm trong tài nguyên khác.`;
    if (item.kind === "station" && (input.scope !== "station" || item.quantity !== 1)) return "Tài nguyên toàn trạm chỉ dùng trong cấu hình hạ tầng, số lượng 1.";
    const names = item.requirements.map((row) => row.requirementKey);
    if (new Set(names).size !== names.length) return `${item.name}: mỗi thiết bị cần một mã riêng.`;
  }
  if (input.scope === "wash_model" && !input.items.some((item) => item.kind === "bay")) return "Cấu hình mô hình rửa cần ít nhất một khoang.";
  const requirements = input.items.flatMap((item) => item.requirements);
  const used = (values: Array<string | null>) => [...new Set(values.filter((value): value is string => Boolean(value)))];
  const missing = async (codes: string[], found: () => Promise<Array<{ code: string }>>) => {
    if (!codes.length) return [];
    const held = new Set((await found()).map((row) => row.code));
    return codes.filter((code) => !held.has(code));
  };
  const types = used(requirements.map((row) => row.deviceTypeCode)), machines = used(input.items.map((item) => item.machineTypeCode)), vehicles = used(input.items.map((item) => item.vehicleTypeCode));
  const protocols = used(requirements.flatMap((row) => row.protocolCodes)), models = used(requirements.flatMap((row) => row.deviceModelCodes)), washModels = used([input.platformModelCode]);
  const lost = (await Promise.all([
    missing(types, () => db.select({ code: deviceTypesTable.code }).from(deviceTypesTable).where(inArray(deviceTypesTable.code, types))),
    missing(machines, () => db.select({ code: machineTypesTable.code }).from(machineTypesTable).where(inArray(machineTypesTable.code, machines))),
    missing(vehicles, () => db.select({ code: vehicleTypesTable.typeCode }).from(vehicleTypesTable).where(inArray(vehicleTypesTable.typeCode, vehicles))),
    missing(protocols, () => db.select({ code: communicationProtocolsTable.code }).from(communicationProtocolsTable).where(inArray(communicationProtocolsTable.code, protocols))),
    missing(models, () => db.select({ code: deviceModelsTable.code }).from(deviceModelsTable).where(inArray(deviceModelsTable.code, models))),
    missing(washModels, () => db.select({ code: platformWashModelsTable.modelCode }).from(platformWashModelsTable).where(and(inArray(platformWashModelsTable.modelCode, washModels), eq(platformWashModelsTable.isSelectable, true)))),
  ])).flat();
  return lost.length ? `Không có trong danh mục: ${lost.join(", ")}.` : null;
}

async function writeItems(tx: Tx, profileId: string, input: Input) {
  await tx.delete(resourceProfileItemsTable).where(eq(resourceProfileItemsTable.profileId, profileId));
  for (const [sortOrder, { requirements, ...item }] of input.items.entries()) {
    const [saved] = await tx.insert(resourceProfileItemsTable).values({ ...item, profileId, sortOrder }).returning({ id: resourceProfileItemsTable.id });
    if (requirements.length) await tx.insert(resourceDeviceRequirementsTable).values(requirements.map((row, index) => ({ ...row, profileItemId: saved!.id, sortOrder: index })));
  }
}
const one = async (id: string) => UpdateResourceProfileResponse.parse((await loadProfiles(db, [id]))[0]);
const audit = (input: { code: string; version: number; status: string; name: string }) => ({ code: input.code, version: input.version, status: input.status, name: input.name });
const actor = (locals: Record<string, unknown>) => locals.accessContext as AccessContext;

router.get("/v1/tenancy/resource-profiles", requirePermission("tenancy.read"), async (_req, res, next): Promise<void> => {
  try { res.json(ListResourceProfilesResponse.parse(await loadProfiles(db))); } catch (error) { next(error); }
});

router.post("/v1/tenancy/resource-profiles", manage, async (req, res, next): Promise<void> => {
  try {
    const body = CreateResourceProfileBody.safeParse(req.body);
    const wrong = body.success ? await problem(body.data) : "Cấu hình chưa đầy đủ hoặc có giá trị không hợp lệ.";
    if (!body.success || wrong) { res.status(400).json({ error: wrong }); return; }
    const { items: _items, ...values } = body.data;
    const saved = await db.transaction(async (tx) => {
      const versions = await tx.select().from(resourceProfilesTable).where(eq(resourceProfilesTable.code, values.code)).for("update");
      if (versions.some((row) => row.scope !== values.scope || row.platformModelCode !== values.platformModelCode)) return "Mã cấu hình này đang dùng cho đối tượng khác.";
      if (versions.some((row) => row.status === "draft")) return "Cấu hình này đã có một bản nháp. Hãy sửa bản nháp đó.";
      const [last] = await tx.select({ version: max(resourceProfilesTable.version) }).from(resourceProfilesTable).where(eq(resourceProfilesTable.code, values.code));
      const [row] = await tx.insert(resourceProfilesTable).values({ ...values, version: (last?.version ?? 0) + 1, createdBy: actor(res.locals).user.id }).returning();
      await writeItems(tx, row!.id, body.data);
      return row!;
    });
    if (typeof saved === "string") { res.status(409).json({ error: saved }); return; }
    await recordTenancyAudit(actor(res.locals), "create", "resource_profile", saved.id, audit(saved));
    res.status(201).json(await one(saved.id));
  } catch (error) { next(error); }
});

router.put("/v1/tenancy/resource-profiles/:id", manage, async (req, res, next): Promise<void> => {
  try {
    const params = UpdateResourceProfileParams.safeParse(req.params), body = UpdateResourceProfileBody.safeParse(req.body);
    const wrong = params.success && body.success ? await problem(body.data) : "Cấu hình chưa đầy đủ hoặc có giá trị không hợp lệ.";
    if (!params.success || !body.success || wrong) { res.status(400).json({ error: wrong }); return; }
    const result = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(resourceProfilesTable).where(eq(resourceProfilesTable.id, params.data.id)).for("update");
      if (!before) return 404;
      // An approved version is what stations were generated from, so it never changes.
      if (before.status !== "draft" || before.code !== body.data.code || before.platformModelCode !== body.data.platformModelCode) return 409;
      const [row] = await tx.update(resourceProfilesTable).set({ name: body.data.name, description: body.data.description }).where(eq(resourceProfilesTable.id, before.id)).returning();
      await writeItems(tx, before.id, body.data);
      return { before, row: row! };
    });
    if (result === 404) { res.status(404).json({ error: "Không tìm thấy cấu hình." }); return; }
    if (result === 409) { res.status(409).json({ error: "Chỉ sửa được bản nháp. Hãy tạo phiên bản mới từ cấu hình đã duyệt." }); return; }
    if (typeof result === "number") return;
    await recordTenancyAudit(actor(res.locals), "update", "resource_profile", result.row.id, audit(result.row), audit(result.before));
    res.json(await one(result.row.id));
  } catch (error) { next(error); }
});

router.delete("/v1/tenancy/resource-profiles/:id", manage, async (req, res, next): Promise<void> => {
  try {
    const params = UpdateResourceProfileParams.safeParse(req.params);
    if (!params.success) { res.status(400).json({ error: "Mã cấu hình không hợp lệ." }); return; }
    const [removed] = await db.delete(resourceProfilesTable).where(and(eq(resourceProfilesTable.id, params.data.id), eq(resourceProfilesTable.status, "draft"))).returning();
    if (!removed) { res.status(409).json({ error: "Chỉ xóa được bản nháp." }); return; }
    await recordTenancyAudit(actor(res.locals), "delete", "resource_profile", removed.id, {}, audit(removed));
    res.status(204).end();
  } catch (error) { next(error); }
});

router.post("/v1/tenancy/resource-profiles/:id/decision", manage, async (req, res, next): Promise<void> => {
  try {
    const params = DecideResourceProfileParams.safeParse(req.params), body = DecideResourceProfileBody.safeParse(req.body);
    if (!params.success || !body.success) { res.status(400).json({ error: "Yêu cầu không hợp lệ." }); return; }
    const context = actor(res.locals);
    const result = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(resourceProfilesTable).where(eq(resourceProfilesTable.id, params.data.id)).for("update");
      if (!before) return null;
      if (before.status !== (body.data.action === "approve" ? "draft" : "approved")) return { before, row: null };
      if (body.data.action === "approve") {
        await tx.update(resourceProfilesTable).set({ status: "retired" }).where(and(eq(resourceProfilesTable.status, "approved"), eq(resourceProfilesTable.scope, before.scope),
          before.platformModelCode ? eq(resourceProfilesTable.platformModelCode, before.platformModelCode) : undefined));
      }
      const [row] = await tx.update(resourceProfilesTable).set(body.data.action === "approve"
        ? { status: "approved", approvedBy: context.user.id, approvedAt: new Date() } : { status: "retired" }).where(eq(resourceProfilesTable.id, before.id)).returning();
      return { before, row: row! };
    });
    if (!result) { res.status(404).json({ error: "Không tìm thấy cấu hình." }); return; }
    if (!result.row) { res.status(409).json({ error: body.data.action === "approve" ? "Chỉ duyệt được bản nháp." : "Chỉ ngừng dùng được bản đã duyệt." }); return; }
    await recordTenancyAudit(context, body.data.action, "resource_profile", result.row.id, audit(result.row), audit(result.before));
    res.json(await one(result.row.id));
  } catch (error) { next(error); }
});

export default router;
