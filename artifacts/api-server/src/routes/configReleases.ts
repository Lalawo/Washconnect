import { Router, type IRouter, type Response } from "express";
import { alias } from "drizzle-orm/pg-core";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  CreateConfigReleaseBody, GetConfigReleaseParams, GetConfigReleaseResponse, ListConfigReleasesResponse, UpdateConfigReleaseBody, UpdateConfigReleaseResponse,
} from "@workspace/api-zod";
import { appUsersTable, configReleaseDevicesTable, configReleasesTable, db, devicesTable, locationsTable, partnersTable, type ConfigRelease, type ConfigReleaseSettings, type ConfigReleaseTarget } from "@workspace/db";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { isGateway } from "../lib/configReleases";
import { withConnection } from "../lib/deviceConnection";
import { isKiosk } from "../lib/stationQueue";
import { kioskSettings, loadDeviceContext } from "./deviceApi";
import { recordTenancyAudit } from "./tenancy";

/** Versions of the kiosk and gateway settings for the network, and how far each one has come. Platform administrators only. */
const router: IRouter = Router();
const manage = requirePermission("devices.manage", { platformOnly: true });
const ctx = (res: Response) => res.locals.accessContext as AccessContext;
const creator = alias(appUsersTable, "creator"), publisher = alias(appUsersTable, "publisher");
type Device = typeof devicesTable.$inferSelect;
const METHOD_NAMES: Record<string, string> = { vietqr: "chuyển khoản", momo: "MoMo", zalopay: "ZaloPay", vnpay: "VNPAY", cash: "tiền mặt" };

async function releases(id?: string) {
  const rows = await db.select({ release: configReleasesTable, createdByName: creator.displayName, publishedByName: publisher.displayName }).from(configReleasesTable)
    .leftJoin(creator, eq(creator.id, configReleasesTable.createdBy)).leftJoin(publisher, eq(publisher.id, configReleasesTable.publishedBy))
    .where(id ? eq(configReleasesTable.id, id) : undefined).orderBy(desc(configReleasesTable.version)).limit(100);
  const devices = rows.length ? await db.select({ releaseId: configReleaseDevicesTable.releaseId, status: configReleaseDevicesTable.status }).from(configReleaseDevicesTable).where(inArray(configReleaseDevicesTable.releaseId, rows.map((row) => row.release.id))) : [];
  return rows.map(({ release, createdByName, publishedByName }) => {
    const own = devices.filter((row) => row.releaseId === release.id), count = (...statuses: string[]) => own.filter((row) => statuses.includes(row.status)).length;
    return {
      ...release, createdAt: release.createdAt.toISOString(), publishedAt: release.publishedAt?.toISOString() ?? null, createdByName, publishedByName,
      counts: { total: own.length, applied: count("applied"), waiting: count("pending", "sent"), failed: count("failed"), skipped: count("skipped", "superseded", "cancelled") },
    };
  });
}

const siteColumns = { branchId: locationsTable.legacyBranchId, name: locationsTable.locationName, status: locationsTable.status, partnerName: partnersTable.partnerName };
const sites = (target?: ConfigReleaseTarget) => db.select(siteColumns).from(locationsTable).leftJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId)).where(
  target?.scope === "partners" ? inArray(locationsTable.partnerId, target.partnerIds) : target?.scope === "stations" ? inArray(locationsTable.id, target.locationIds) : undefined);

/** Why this device cannot take the release, or null. */
async function incompatible(device: Device, settings: ConfigReleaseSettings): Promise<string | null> {
  // A program that reports but does not say which version it runs can never confirm.
  if (device.syncState && device.syncState.appliedVersion === null) return "Phần mềm trên thiết bị là bản cũ, chưa báo được phiên bản cấu hình. Hãy cập nhật phần mềm trước.";
  const off = settings.kiosk?.disabledMethods;
  if (isGateway(device) || !off) return null;
  const { bank, walletMethods } = await loadDeviceContext({ ...device, configuration: { ...device.configuration, kiosk: { ...(device.configuration.kiosk as object | undefined), disabledMethods: off } } });
  const cash = kioskSettings({ ...device, configuration: { ...device.configuration, kiosk: { ...(device.configuration.kiosk as object | undefined), disabledMethods: off } } }).cash;
  return (bank && !off.includes("vietqr")) || walletMethods.length || cash.staff || cash.acceptor ? null : `Kiosk sẽ không còn cách thanh toán nào sau khi tắt ${off.map((method) => METHOD_NAMES[method] ?? method).join(", ")}.`;
}

async function check(release: Pick<ConfigRelease, "settings" | "target">) {
  const places = (await sites(release.target)).filter((site) => site.branchId !== null);
  const stored = places.length ? await db.select().from(devicesTable).where(inArray(devicesTable.branchId, places.map((site) => site.branchId!))).orderBy(devicesTable.branchId, devicesTable.id) : [];
  const devices = stored.filter((device) => isGateway(device) ? release.settings.gateway : isKiosk(device) && release.settings.kiosk), connected = await withConnection(db, devices);
  return Promise.all(devices.map(async (device, index) => ({ device: connected[index]!, site: places.find((site) => site.branchId === device.branchId)!, problem: await incompatible(device, release.settings) })));
}

const deviceView = (device: Device, site: { name: string; partnerName: string | null } | undefined) => ({
  deviceId: device.id, name: [device.manufacturer, device.model].filter(Boolean).join(" ") || device.serialNumber || `${isGateway(device) ? "Gateway" : "Kiosk"} #${device.id}`, kind: isGateway(device) ? "gateway" as const : "kiosk" as const,
  locationName: site?.name ?? "", partnerName: site?.partnerName ?? null, online: device.lastOnline !== null && device.status !== "offline",
});

async function detail(id: string) {
  const [release] = await releases(id);
  if (!release) return null;
  if (release.status === "draft") return GetConfigReleaseResponse.parse({ release, devices: (await check(release)).map(({ device, site, problem }) => ({ ...deviceView(device, site), status: null, compatible: !problem, message: problem ?? "", sentAt: null, appliedAt: null })) });
  const rows = await db.select({ row: configReleaseDevicesTable, device: devicesTable }).from(configReleaseDevicesTable).innerJoin(devicesTable, eq(devicesTable.id, configReleaseDevicesTable.deviceId)).where(eq(configReleaseDevicesTable.releaseId, id)).orderBy(devicesTable.branchId, devicesTable.id);
  const [connected, places] = await Promise.all([withConnection(db, rows.map((row) => row.device)), sites()]);
  return GetConfigReleaseResponse.parse({ release, devices: rows.map(({ row }, index) => ({
    ...deviceView(connected[index]!, places.find((site) => site.branchId === connected[index]!.branchId)), status: row.status, compatible: row.status !== "skipped", message: row.message, sentAt: row.sentAt?.toISOString() ?? null, appliedAt: row.appliedAt?.toISOString() ?? null,
  })) });
}

/** The cleaned input, or what is wrong with it. */
function readInput(body: unknown) {
  const parsed = CreateConfigReleaseBody.safeParse(body);
  if (!parsed.success) return { error: "Nội dung cấu hình không hợp lệ." };
  const { name, notes, settings, target } = parsed.data, filled = (section?: object) => section && Object.values(section).some((value) => value !== undefined) ? section : undefined;
  const clean = { ...(filled(settings.kiosk) ? { kiosk: settings.kiosk } : {}), ...(filled(settings.gateway) ? { gateway: settings.gateway } : {}) };
  if (!name.trim()) return { error: "Hãy đặt tên cho phiên bản." };
  if (!Object.keys(clean).length) return { error: "Hãy chọn ít nhất một cấu hình để thay đổi." };
  if ((target.scope === "partners" && !target.partnerIds.length) || (target.scope === "stations" && !target.locationIds.length)) return { error: "Hãy chọn đối tác hoặc trạm nhận cấu hình." };
  return { value: { name: name.trim(), notes: notes.trim(), settings: clean, target: { scope: target.scope, partnerIds: target.scope === "partners" ? target.partnerIds : [], locationIds: target.scope === "stations" ? target.locationIds : [] } } };
}

const releaseId = (res: Response, params: unknown) => {
  const parsed = GetConfigReleaseParams.safeParse(params);
  if (!parsed.success) { res.status(404).json({ error: "Không tìm thấy phiên bản cấu hình.", code: "RESOURCE_NOT_FOUND" }); return null; }
  return parsed.data.releaseId;
};
const notDraft = (res: Response) => { res.status(409).json({ error: "Chỉ bản nháp mới sửa hoặc phát hành được. Hãy tạo phiên bản mới.", code: "NOT_A_DRAFT" }); };

router.get("/v1/config-releases", manage, async (_req, res): Promise<void> => { res.json(ListConfigReleasesResponse.parse(await releases())); });

router.post("/v1/config-releases", manage, async (req, res): Promise<void> => {
  const input = readInput(req.body), context = ctx(res);
  if (!input.value) { res.status(400).json({ error: input.error }); return; }
  const [row] = await db.insert(configReleasesTable).values({ ...input.value, createdBy: context.user.id }).returning();
  await recordTenancyAudit(context, "create", "config_release", row!.id, { version: row!.version, ...input.value });
  res.status(201).json((await releases(row!.id))[0]);
});

router.get("/v1/config-releases/:releaseId", manage, async (req, res): Promise<void> => {
  const id = releaseId(res, req.params);
  if (!id) return;
  const view = await detail(id);
  if (!view) { res.status(404).json({ error: "Không tìm thấy phiên bản cấu hình.", code: "RESOURCE_NOT_FOUND" }); return; }
  res.json(view);
});

router.put("/v1/config-releases/:releaseId", manage, async (req, res): Promise<void> => {
  const id = releaseId(res, req.params), input = readInput(req.body);
  if (!id) return;
  if (!input.value || !UpdateConfigReleaseBody.safeParse(req.body).success) { res.status(400).json({ error: input.error }); return; }
  const [before] = await releases(id);
  const [row] = await db.update(configReleasesTable).set(input.value).where(and(eq(configReleasesTable.id, id), eq(configReleasesTable.status, "draft"))).returning();
  if (!row) { notDraft(res); return; }
  await recordTenancyAudit(ctx(res), "update", "config_release", id, { version: row.version, ...input.value }, before && { name: before.name, settings: before.settings, target: before.target });
  res.json(UpdateConfigReleaseResponse.parse((await releases(id))[0]));
});

router.post("/v1/config-releases/:releaseId/publish", manage, async (req, res): Promise<void> => {
  const id = releaseId(res, req.params), context = ctx(res);
  if (!id) return;
  const [draft] = await releases(id);
  if (draft?.status !== "draft") { notDraft(res); return; }
  const rows = await check(draft);
  const result = await db.transaction(async (tx) => {
    const [release] = await tx.select().from(configReleasesTable).where(eq(configReleasesTable.id, id)).for("update");
    // The draft was checked as it was read; a change in between needs a new look.
    if (release?.status !== "draft" || release.updatedAt.getTime() !== draft.updatedAt.getTime()) return "changed";
    const fit = rows.filter((row) => !row.problem);
    if (!fit.length) return "empty";
    await tx.update(configReleaseDevicesTable).set({ status: "superseded", message: `Được thay bằng phiên bản ${release.version}.` }).where(and(inArray(configReleaseDevicesTable.deviceId, fit.map((row) => row.device.id)), inArray(configReleaseDevicesTable.status, ["pending", "sent"])));
    await tx.insert(configReleaseDevicesTable).values(rows.map((row) => ({ releaseId: id, deviceId: row.device.id, status: row.problem ? "skipped" : "pending", message: row.problem ?? "" })));
    await tx.update(configReleasesTable).set({ status: "published", publishedAt: new Date(), publishedBy: context.user.id }).where(eq(configReleasesTable.id, id));
    return null;
  });
  if (result === "changed") { notDraft(res); return; }
  if (result === "empty") { res.status(409).json({ error: "Không có kiosk hoặc gateway nào nhận được cấu hình này.", code: "NO_DEVICE" }); return; }
  await recordTenancyAudit(context, "publish", "config_release", id, { version: draft.version, devices: rows.filter((row) => !row.problem).length, skipped: rows.filter((row) => row.problem).length });
  res.json(await detail(id));
});

router.post("/v1/config-releases/:releaseId/cancel", manage, async (req, res): Promise<void> => {
  const id = releaseId(res, req.params);
  if (!id) return;
  const [row] = await db.transaction(async (tx) => {
    const changed = await tx.update(configReleasesTable).set({ status: "cancelled" }).where(and(eq(configReleasesTable.id, id), inArray(configReleasesTable.status, ["draft", "published"]))).returning();
    if (changed.length) await tx.update(configReleaseDevicesTable).set({ status: "cancelled", message: "Đã dừng phát hành trước khi thiết bị nhận." }).where(and(eq(configReleaseDevicesTable.releaseId, id), eq(configReleaseDevicesTable.status, "pending")));
    return changed;
  });
  if (!row) { res.status(409).json({ error: "Phiên bản này đã dừng.", code: "ALREADY_CANCELLED" }); return; }
  await recordTenancyAudit(ctx(res), "cancel", "config_release", id, { version: row.version });
  res.json(await detail(id));
});

export default router;
