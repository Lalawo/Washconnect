import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { appUsersTable, auditLogsTable, db, systemSettingsTable } from "@workspace/db";
import {
  ListSystemSettingsResponse,
  UpdateSystemSettingBody,
  UpdateSystemSettingParams,
  UpdateSystemSettingResponse,
} from "@workspace/api-zod";
import { requirePermission, type AccessContext } from "../lib/access-control";
import {
  isAllowedSettingValue,
  isSystemSettingKey,
  systemSettingDefinitions,
  type SystemSettingKey,
} from "../lib/systemSettings";

const router: IRouter = Router();
const manageSettings = requirePermission("access.manage", { platformOnly: true });

async function settingViews() {
  const rows = await db.select({ setting: systemSettingsTable, updatedByName: appUsersTable.displayName })
    .from(systemSettingsTable).leftJoin(appUsersTable, eq(appUsersTable.id, systemSettingsTable.updatedBy));
  return (Object.keys(systemSettingDefinitions) as SystemSettingKey[]).map((key) => {
    const row = rows.find((item) => item.setting.key === key);
    const definition = systemSettingDefinitions[key];
    return {
      key,
      ...definition,
      value: isAllowedSettingValue(key, row?.setting.value) ? row!.setting.value : definition.defaultValue,
      version: row?.setting.version ?? 0,
      updatedAt: row?.setting.updatedAt ?? null,
      updatedByName: row?.updatedByName?.trim() || null,
    };
  });
}

router.get("/v1/system-settings", manageSettings, async (_req, res, next): Promise<void> => {
  try {
    res.json(ListSystemSettingsResponse.parse(await settingViews()));
  } catch (error) { next(error); }
});

router.put("/v1/system-settings/:key", manageSettings, async (req, res, next): Promise<void> => {
  try {
    const params = UpdateSystemSettingParams.safeParse(req.params);
    const body = UpdateSystemSettingBody.safeParse(req.body);
    if (!params.success || !body.success) { res.status(400).json({ error: "Giá trị cấu hình không hợp lệ." }); return; }
    const { key } = params.data;
    if (!isSystemSettingKey(key)) { res.status(404).json({ error: "Không có cấu hình này." }); return; }
    const definition = systemSettingDefinitions[key];
    const { value, version } = body.data;
    if (value !== null && !isAllowedSettingValue(key, value)) {
      res.status(400).json({ error: `Giá trị phải là số nguyên từ ${definition.minimum} đến ${definition.maximum} ${definition.unit}.` });
      return;
    }
    const context = res.locals.accessContext as AccessContext;
    const nextValue = value ?? definition.defaultValue;
    const saved = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(systemSettingsTable).where(eq(systemSettingsTable.key, key)).for("update");
      if ((current?.version ?? 0) !== version) return false;
      const change = { value: nextValue, version: version + 1, updatedBy: context.user.id, updatedAt: new Date() };
      const written = current
        ? await tx.update(systemSettingsTable).set(change).where(eq(systemSettingsTable.key, key)).returning({ key: systemSettingsTable.key })
        : await tx.insert(systemSettingsTable).values({ key, ...change }).onConflictDoNothing().returning({ key: systemSettingsTable.key });
      if (!written.length) return false;
      await tx.insert(auditLogsTable).values({
        userId: context.user.id,
        portalType: "super_admin",
        action: "update",
        module: "system",
        entityType: "system_setting",
        entityId: key,
        beforeData: { value: current?.value ?? definition.defaultValue },
        afterData: { value: nextValue },
      });
      return true;
    });
    if (!saved) {
      res.status(409).json({ error: "Cấu hình vừa được người khác thay đổi. Hãy tải lại rồi sửa tiếp.", code: "VERSION_CONFLICT" });
      return;
    }
    res.json(UpdateSystemSettingResponse.parse((await settingViews()).find((item) => item.key === key)));
  } catch (error) { next(error); }
});

export default router;
