import { createHash, randomBytes } from "node:crypto";
import { Router, type IRouter, type NextFunction, type Request, type Response } from "express";
import { and, asc, desc, eq, getTableColumns, gt, inArray, isNotNull, isNull, lt, max, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import {
  anprEventsTable,
  anprReviewDecisionsTable,
  customerConsentsTable,
  db,
  deviceCredentialsTable,
  deviceEventsTable,
  devicesTable,
  kioskCreditsTable,
  locationBaysTable,
  locationLanesTable,
  locationsTable,
  machineCommandsTable,
  machineSessionsTable,
  paymentIntentsTable,
  paymentWebhookEventsTable,
  membershipsTable,
  serviceCatalogItemsTable,
  serviceMasterDetailsTable,
  usersTable,
  vehiclePlateHistoryTable,
  vehicleCustomerLinksTable,
  vehicleRecognitionResultsTable,
  vehiclesTable,
  washOrdersTable,
  washServicesTable,
  washSessionStepsTable,
  washVisitEventsTable,
  washVisitStatusHistoriesTable,
  washVisitsTable,
  type MachineCommand,
  type MachineSession,
  type WashOrderServiceSnapshot,
  type WashServicePricingRule,
} from "@workspace/db";
import {
  DeviceAckCommandBody,
  DeviceAnprEventBody,
  DeviceAnprLatestQueryParams,
  DeviceAnprPhotoParams,
  DeviceVehicleLookupQueryParams,
  DeviceCancelVisitBody,
  DeviceCreatePaymentIntentBody,
  DeviceCreateVisitBody,
  DeviceHeartbeatBody,
  DevicePostEventsBody,
} from "@workspace/api-zod";
import { bankLabel, readBankQr, transferContentForVisit, vietQrImageUrl, vietQrPayload, type BankQrConfig } from "../lib/bankQr";
import { parseDeviceToken, secretMatches } from "../lib/deviceTokens";
import { siteCanOperate } from "../lib/siteLaunchApproval";
import { operationServiceCode, syncSiteOperationServices } from "../lib/siteOperationServices";
import { applyCashInserted, applyIncomingPayment, creditUnusedCash } from "../lib/kioskPayments";
import {
  applyOutcome,
  currentStepNo,
  finishSession,
  loadSteps,
  moveVisit,
  persist,
  stepViews,
  toState,
} from "../lib/washSessionRunner";
import { advance, applyAction, startSession, type EngineResult, type StepAction, type StepSource, type StepState } from "../lib/washTimer";
import { bayWashModel, resolveWorkflows, sessionSnapshot, type ResolvedWorkflow, type WashModelCode } from "../lib/washWorkflow";
import {
  ANPR_EXIT_LOOKBACK_MS,
  ANPR_LATEST_DEFAULT_SECONDS,
  confirmThreshold,
  displayPlate,
  maskName,
  maskPhone,
  plateKey,
} from "../lib/anprKiosk";
import {
  bayQueueSettings,
  bayTakes,
  CALL_TIMEOUT_MS,
  closeIfVisitEnded,
  dispatchStation,
  lockSessionById,
  lockSessionRows,
  MAX_MISSED_CALLS,
  sharedBays,
  stationQueue,
  VEHICLE_TYPES,
  type SharedBay,
  isKiosk,
  ticketLabel,
} from "../lib/stationQueue";
import { silentDevices } from "../lib/deviceConnection";
import { logger } from "../lib/logger";
import {
  isBankProvider,
  parseWebhook,
  providerConfigured,
  verifyWebhook,
  visitIdFromTransferContent,
  webhookSecretsFromEnv,
} from "../lib/bankWebhooks";
import {
  createWalletPayment,
  enabledWalletMethods,
  isWalletProvider,
  parseWalletCallback,
  WalletProviderError,
  type WalletProvider,
} from "../lib/walletPayments";

const router: IRouter = Router();
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Device = typeof devicesTable.$inferSelect;
type VehicleType = "motorcycle" | "car" | "commercial";
type PaymentMethodCode = "vietqr" | WalletProvider | "cash";

const DEFAULT_QR_SECONDS = 240;
/** A pending payment is kept this long past its QR expiry before the backend cancels it. */
const PAYMENT_GRACE_MS = 2 * 60 * 1000;
const SYSTEM_ACTOR = "system:kiosk";

function fail(res: Response, status: number, code: string, error: string) {
  res.status(status).json({ error, code });
}

function isUniqueViolation(error: unknown, constraint?: string, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const candidate = error as { code?: unknown; constraint?: unknown; cause?: unknown };
  if (candidate.code === "23505" && (!constraint || candidate.constraint === constraint)) return true;
  return isUniqueViolation(candidate.cause, constraint, depth + 1);
}

// ---------------------------------------------------------------------------
// Device authentication
// ---------------------------------------------------------------------------

async function requireDevice(req: Request, res: Response, next: NextFunction): Promise<void> {
  const parsed = parseDeviceToken(req.header("authorization"));
  if (!parsed) {
    fail(res, 401, "DEVICE_TOKEN_REQUIRED", "Thiếu hoặc sai định dạng khóa thiết bị.");
    return;
  }
  const [row] = await db.select({ credential: deviceCredentialsTable, device: devicesTable })
    .from(deviceCredentialsTable)
    .innerJoin(devicesTable, eq(devicesTable.id, deviceCredentialsTable.deviceId))
    .where(and(eq(deviceCredentialsTable.id, parsed.credentialId), isNull(deviceCredentialsTable.revokedAt)))
    .limit(1);
  if (!row || !secretMatches(parsed.secret, row.credential.secretHash)) {
    fail(res, 401, "DEVICE_TOKEN_INVALID", "Khóa thiết bị không hợp lệ hoặc đã bị thu hồi.");
    return;
  }
  const now = Date.now();
  if (!row.credential.lastUsedAt || now - row.credential.lastUsedAt.getTime() > 60_000) {
    await db.update(deviceCredentialsTable).set({ lastUsedAt: new Date(now) })
      .where(eq(deviceCredentialsTable.id, row.credential.id));
  }
  res.locals.device = row.device;
  next();
}

function currentDevice(res: Response): Device {
  return res.locals.device as Device;
}

// ---------------------------------------------------------------------------
// Device context: bay, location, catalog and the sale gate
// ---------------------------------------------------------------------------

type KioskSettings = {
  vehicleTypes: VehicleType[];
  packages: Record<string, { programId?: number; durationSeconds?: number; steps?: string[]; workflowCode?: string; vehicleTypes?: string[] }> | null;
  options: Record<string, { bit: number }>;
  qrExpiresSeconds: number;
  salesPaused: boolean;
  cash: { staff: boolean; acceptor: boolean };
  washModel: unknown;
  ownerInfo: OwnerInfoMode;
  /** The kiosk sells for the whole station: paid cars wait in the shared queue for any free bay. */
  shared: boolean;
  /** Entry lane of a shared kiosk; a camera with the same laneCode feeds it. */
  laneCode: string;
  /** Single kiosks: the machine controller reports start, progress and end with its own credential of this device. */
  machineLink: boolean;
  /** Station rule: vehicle types a package is sold for. Packages not listed are sold for every type they have a price for. */
  packageVehicleTypes: Record<string, unknown>;
  photos: StationPhotos;
};

/** Photos a station shows on its kiosks: the welcome screen and one per vehicle type. Empty means the kiosk's own drawing or stock photo. */
export const PHOTO_SLOTS = ["welcome", "motorcycle", "car", "commercial"] as const;
export type StationPhotos = Record<(typeof PHOTO_SLOTS)[number], string>;
/** The kiosk page is served over https, so a photo address must be too. */
export function photoUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 1000) return "";
  try { return new URL(value.trim()).protocol === "https:" ? value.trim() : ""; } catch { return ""; }
}
function readPhotos(value: unknown): StationPhotos {
  const saved = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return { welcome: photoUrl(saved.welcome), motorcycle: photoUrl(saved.motorcycle), car: photoUrl(saved.car), commercial: photoUrl(saved.commercial) };
}

type OwnerInfoMode = "off" | "optional" | "required";

export function kioskSettings(device: Device): KioskSettings {
  const config = (device.configuration ?? {}) as Record<string, unknown>;
  const kiosk = (config.kiosk && typeof config.kiosk === "object" ? config.kiosk : {}) as Record<string, unknown>;
  const vehicleTypes = Array.isArray(kiosk.vehicleTypes)
    ? kiosk.vehicleTypes.filter((value): value is VehicleType => ["motorcycle", "car", "commercial"].includes(String(value)))
    : [];
  const options: KioskSettings["options"] = {};
  if (kiosk.options && typeof kiosk.options === "object") {
    for (const [code, value] of Object.entries(kiosk.options as Record<string, unknown>)) {
      const bit = Number((value as { bit?: unknown })?.bit);
      if (Number.isInteger(bit) && bit >= 0 && bit <= 15) options[code] = { bit };
    }
  }
  const seconds = Number(kiosk.qrExpiresSeconds);
  return {
    vehicleTypes: vehicleTypes.length ? vehicleTypes : ["car"],
    packages: kiosk.packages && typeof kiosk.packages === "object"
      ? kiosk.packages as KioskSettings["packages"]
      : null,
    options,
    qrExpiresSeconds: Number.isInteger(seconds) && seconds >= 60 && seconds <= 900 ? seconds : DEFAULT_QR_SECONDS,
    salesPaused: config.salesPaused === true,
    cash: {
      staff: (kiosk.cash as { staff?: unknown } | undefined)?.staff === true,
      acceptor: (kiosk.cash as { acceptor?: unknown } | undefined)?.acceptor === true,
    },
    washModel: kiosk.washModel,
    ownerInfo: kiosk.ownerInfo === "off" || kiosk.ownerInfo === "optional" ? kiosk.ownerInfo : "required",
    shared: kiosk.mode === "shared",
    machineLink: kiosk.mode !== "shared" && kiosk.machineLink === true,
    packageVehicleTypes: kiosk.packageVehicleTypes && typeof kiosk.packageVehicleTypes === "object" ? kiosk.packageVehicleTypes as Record<string, unknown> : {},
    photos: readPhotos(kiosk.photos),
    laneCode: typeof kiosk.laneCode === "string" ? kiosk.laneCode.trim().slice(0, 30) : "",
  };
}

type SiteGate = (locationId: string) => Promise<boolean>;
let siteGate: SiteGate = (locationId) => siteCanOperate(locationId);
/** Tests replace the launch-approval check, which needs a fully configured site. */
export function setSiteGateForTests(gate: SiteGate | null) {
  siteGate = gate ?? ((locationId) => siteCanOperate(locationId));
  gateCache.clear();
}
const gateCache = new Map<string, { value: boolean; expiresAt: number }>();
async function siteOperating(locationId: string) {
  const cached = gateCache.get(locationId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = await siteGate(locationId);
  gateCache.set(locationId, { value, expiresAt: Date.now() + 30_000 });
  return value;
}

type DevicePackage = {
  id: string;
  name: string;
  description: string;
  vehicleType: VehicleType;
  price: number;
  durationSeconds: number | null;
  programId: number | null;
  steps: string[];
  sortOrder: number;
  options: Array<{ code: string; name: string; price: number; bit: number }>;
  workflowCode: string | null;
  imageUrl: string | null;
};

type DeviceContext = {
  device: Device;
  settings: KioskSettings;
  bay: typeof locationBaysTable.$inferSelect | null;
  location: typeof locationsTable.$inferSelect | null;
  branchId: number;
  washModel: WashModelCode;
  /** Bays a shared kiosk sells for; empty for a kiosk with its own bay. */
  stationBays: SharedBay[];
  workflows: ResolvedWorkflow[];
  bank: BankQrConfig | null;
  packages: DevicePackage[];
  walletMethods: WalletProvider[];
  saleEnabled: boolean;
  saleDisabledReason: string | null;
  configVersion: string;
};

function modePrice(service: typeof washServicesTable.$inferSelect, vehicleType: VehicleType, mode: "self" | "automatic"): number | null {
  const rules: WashServicePricingRule[] = service.pricingRules.length
    ? service.pricingRules
    : service.vehicleTypes.flatMap((type) => service.modes.map((mode) => ({
      vehicleType: type as VehicleType,
      mode: mode as WashServicePricingRule["mode"],
      price: Number(service.price),
    })));
  const rule = rules.find((candidate) => candidate.mode === mode && candidate.vehicleType === vehicleType);
  return rule ? Math.round(rule.price) : null;
}

export async function loadCatalog(branchId: number, settings: KioskSettings, mode: "self" | "automatic"): Promise<DevicePackage[]> {
  await syncSiteOperationServices(branchId).catch(() => undefined);
  const services = await db.select().from(washServicesTable)
    .where(and(
      or(isNull(washServicesTable.branchId), eq(washServicesTable.branchId, branchId)),
      eq(washServicesTable.isActive, true),
    ))
    .orderBy(asc(washServicesTable.sortOrder), asc(washServicesTable.code));
  const byCode = new Map<string, typeof services[number]>();
  for (const service of services) {
    const existing = byCode.get(service.code);
    if (!existing || (existing.branchId !== branchId && service.branchId === branchId)) byCode.set(service.code, service);
  }
  // Photos are kept on the platform service catalog; a branch service carries the catalog code in lower case.
  const pictures = await db.select({ code: serviceCatalogItemsTable.code, imageUrl: serviceMasterDetailsTable.imageUrl }).from(serviceMasterDetailsTable)
    .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, serviceMasterDetailsTable.catalogItemId))
    .where(ne(serviceMasterDetailsTable.imageUrl, ""));
  const pictureOf = new Map(pictures.map((item) => [operationServiceCode(item.code), photoUrl(item.imageUrl)]));
  const packages: DevicePackage[] = [];
  for (const vehicleType of settings.vehicleTypes) {
    const options = Object.entries(settings.options).flatMap(([code, { bit }]) => {
      const service = byCode.get(code);
      const price = service ? modePrice(service, vehicleType, mode) : null;
      return service && price !== null ? [{ code, name: service.name, price, bit }] : [];
    });
    for (const service of byCode.values()) {
      if (settings.options[service.code]) continue;
      const meta = settings.packages ? settings.packages[service.code] : {};
      if (!meta) continue;
      // A package can be limited to some vehicle types when the site sells the same catalog for all of them.
      if (Array.isArray(meta.vehicleTypes) && !meta.vehicleTypes.includes(vehicleType)) continue;
      const allowed = settings.packageVehicleTypes[service.code];
      if (Array.isArray(allowed) && !allowed.includes(vehicleType)) continue;
      const price = modePrice(service, vehicleType, mode);
      if (price === null) continue;
      packages.push({
        id: service.code,
        name: service.name,
        description: service.description,
        vehicleType,
        price,
        durationSeconds: Number.isInteger(meta.durationSeconds) ? meta.durationSeconds! : null,
        programId: Number.isInteger(meta.programId) ? meta.programId! : null,
        steps: Array.isArray(meta.steps) ? meta.steps.map(String) : [],
        sortOrder: service.sortOrder,
        options,
        workflowCode: typeof meta.workflowCode === "string" && meta.workflowCode ? meta.workflowCode : null,
        imageUrl: pictureOf.get(operationServiceCode(service.code)) || null,
      });
    }
  }
  return packages;
}

/** With machineLink the stored status and lastOnline come from the machine controller only, never from the kiosk screen. */
const MACHINE_SILENT_MS = 90_000;
function linkedMachineStatus(device: Device): "online" | "offline" | "error" {
  if (!device.lastOnline || Date.now() - device.lastOnline.getTime() > MACHINE_SILENT_MS) return "offline";
  return device.status === "online" ? "online" : device.status === "offline" ? "offline" : "error";
}
const isKioskScreen = (softwareVersion: string | null | undefined) => Boolean(softwareVersion?.startsWith("kiosk-web"));

async function loadDeviceContext(device: Device): Promise<DeviceContext> {
  const settings = kioskSettings(device);
  const [ownBay] = await db.select().from(locationBaysTable).where(eq(locationBaysTable.machineId, device.id)).limit(1);
  const bay = settings.shared ? undefined : ownBay;
  const [location] = bay
    ? await db.select().from(locationsTable).where(eq(locationsTable.id, bay.locationId)).limit(1)
    : await db.select().from(locationsTable).where(eq(locationsTable.legacyBranchId, device.branchId)).limit(1);
  const branchId = location?.legacyBranchId ?? device.branchId;
  const bank = readBankQr(location?.developmentProfile);
  // A shared kiosk sells one wash model: the configured one, else the one of the station's first shared bay.
  const shared = settings.shared && location ? await sharedBays(db, location.id) : [];
  const washModel = settings.shared
    ? settings.washModel === "SELF_WASH" || settings.washModel === "AUTOMATIC_WASH" ? settings.washModel : shared[0]?.washModel ?? "AUTOMATIC_WASH"
    : await bayWashModel(db, bay ?? null, settings.washModel);
  const stationBays = shared.filter((item) => item.washModel === washModel);
  const workflows = location
    ? await resolveWorkflows(db, { locationId: location.id, partnerId: location.partnerId }, washModel)
    : [];
  const packages = (await loadCatalog(branchId, settings, washModel === "SELF_WASH" ? "self" : "automatic"))
    .filter((pkg) => !settings.shared || stationBays.some((item) => bayTakes(item, pkg.vehicleType, washModel)))
    .map((pkg) => (pkg.workflowCode && !workflows.some((workflow) => workflow.code === pkg.workflowCode)
      ? { ...pkg, workflowCode: null }
      : pkg));
  const walletMethods = enabledWalletMethods();
  const cashEnabled = settings.cash.staff || settings.cash.acceptor;
  let reason: string | null = null;
  if (!location) reason = "NO_LOCATION";
  else if (settings.shared && !stationBays.length) reason = "NO_SHARED_BAY";
  else if (!settings.shared && !bay) reason = "NO_BAY";
  else if (bay && bay.status !== "active") reason = "BAY_NOT_ACTIVE";
  else if (settings.salesPaused) reason = "SALES_PAUSED";
  else if (settings.machineLink && linkedMachineStatus(device) !== "online") reason = "MACHINE_OFFLINE";
  else if (!bank && !walletMethods.length && !cashEnabled) reason = "PAYMENT_NOT_CONFIGURED";
  else if (!packages.length) reason = "NO_PACKAGES";
  else if (!await siteOperating(location.id)) reason = "SITE_NOT_OPERATING";
  const methods: PaymentMethodCode[] = [...(bank ? ["vietqr" as const] : []), ...walletMethods, ...(cashEnabled ? ["cash" as const] : [])];
  const versionSource = JSON.stringify({
    packages, bank, methods, reason, qr: settings.qrExpiresSeconds, bay: bay?.id, cfg: device.updatedAt, washModel,
    workflows: workflows.map((workflow) => [workflow.code, workflow.version, workflow.isDefault, workflow.stages.map((stage) => stage.targetSeconds)]),
    cash: settings.cash,
    ownerInfo: settings.ownerInfo,
    ...(settings.shared ? { station: stationBays.map(({ machineStatus: _status, silent: _silent, ...item }) => item), lane: settings.laneCode } : {}),
  });
  return {
    device,
    settings,
    bay: bay ?? null,
    location: location ?? null,
    branchId,
    washModel,
    stationBays,
    workflows,
    bank,
    packages,
    walletMethods,
    saleEnabled: reason === null,
    saleDisabledReason: reason,
    configVersion: createHash("sha1").update(versionSource).digest("hex").slice(0, 16),
  };
}

function bankAutoConfirm() {
  const secrets = webhookSecretsFromEnv();
  return providerConfigured("sepay", secrets) || providerConfigured("casso", secrets);
}

// ---------------------------------------------------------------------------
// Visit views
// ---------------------------------------------------------------------------

function clientStatus(session: MachineSession, visit: typeof washVisitsTable.$inferSelect) {
  if (session.status === "cancelled") return "cancelled" as const;
  if (visit.status === "exited") return "exited" as const;
  if (visit.status === "washing") return "washing" as const;
  return "waiting" as const;
}

function clientPaymentStatus(order: typeof washOrdersTable.$inferSelect, credited: boolean) {
  if (credited) return "credited" as const;
  if (order.paymentStatus === "refunded") return "refunded" as const;
  if (order.paymentStatus === "unpaid") return "unpaid" as const;
  return "paid" as const;
}

async function paymentView(
  session: MachineSession,
  visit: typeof washVisitsTable.$inferSelect,
  amount: number,
  order: typeof washOrdersTable.$inferSelect,
) {
  const transferContent = transferContentForVisit(visit.id);
  if (order.paymentMethod === "cash") {
    return {
      method: "cash" as const,
      transferContent,
      amount,
      qrString: null,
      qrImageUrl: null,
      deeplink: null,
      providerRef: null,
      expiresAt: session.paymentExpiresAt.toISOString(),
      bankName: null,
      accountNumber: null,
      accountName: null,
      cashReceived: session.cashReceived,
    };
  }
  const [intent] = await db.select().from(paymentIntentsTable)
    .where(and(eq(paymentIntentsTable.machineSessionId, session.id), inArray(paymentIntentsTable.status, ["pending", "paid"])))
    .orderBy(desc(paymentIntentsTable.createdAt))
    .limit(1);
  const [location] = visit.locationId
    ? await db.select({ profile: locationsTable.developmentProfile }).from(locationsTable)
      .where(eq(locationsTable.id, visit.locationId)).limit(1)
    : [];
  const bank = readBankQr(location?.profile);
  if (intent) {
    return {
      method: intent.provider as PaymentMethodCode,
      transferContent,
      amount: Number(intent.amount),
      qrString: intent.qrString,
      qrImageUrl: null,
      deeplink: intent.deeplink,
      providerRef: intent.providerRef,
      expiresAt: intent.expiresAt.toISOString(),
      bankName: null,
      accountNumber: null,
      accountName: null,
      cashReceived: 0,
    };
  }
  return {
    method: "vietqr" as const,
    transferContent,
    amount,
    qrString: bank && amount > 0 ? vietQrPayload(bank, amount, transferContent) : null,
    qrImageUrl: bank && amount > 0 ? vietQrImageUrl(bank, amount, transferContent) : null,
    deeplink: null,
    providerRef: null,
    expiresAt: session.paymentExpiresAt.toISOString(),
    bankName: bank ? bankLabel(bank.bankBin) : null,
    accountNumber: bank?.accountNumber ?? null,
    accountName: bank?.accountName ?? null,
    cashReceived: 0,
  };
}

/** Sessions a device may read: its own, and for a shared kiosk also those it sold that now wait or wash elsewhere. */
const ownedBy = (deviceId: number) => or(eq(machineSessionsTable.deviceId, deviceId), eq(machineSessionsTable.kioskDeviceId, deviceId));

async function loadSessionRows(deviceId: number, visitId: number) {
  const [row] = await db.select({ session: machineSessionsTable, visit: washVisitsTable, order: washOrdersTable })
    .from(machineSessionsTable)
    .innerJoin(washVisitsTable, eq(washVisitsTable.id, machineSessionsTable.visitId))
    .innerJoin(washOrdersTable, eq(washOrdersTable.id, machineSessionsTable.orderId))
    .where(and(eq(machineSessionsTable.visitId, visitId), ownedBy(deviceId)))
    .limit(1);
  return row ?? null;
}

async function hasOutcomeCredit(sessionId: string) {
  const [credit] = await db.select({ id: kioskCreditsTable.id }).from(kioskCreditsTable)
    .where(and(eq(kioskCreditsTable.machineSessionId, sessionId), inArray(kioskCreditsTable.reason, ["faulted", "abandoned"])))
    .limit(1);
  return Boolean(credit);
}

/** Move the shared queue before reading it. A failed pass only delays the next call: the next reader repeats it. */
export async function moveQueue(locationId: string) {
  try {
    await dispatchStation(locationId);
  } catch (error) {
    logger.warn({ err: error, locationId }, "Station queue pass failed; it will run again on the next read");
  }
}

async function moveQueueOf(deviceId: number, visitId: number) {
  const [session] = await db.select({ locationId: machineSessionsTable.locationId, kiosk: machineSessionsTable.kioskDeviceId })
    .from(machineSessionsTable).where(and(eq(machineSessionsTable.visitId, visitId), ownedBy(deviceId))).limit(1);
  if (session?.kiosk) await moveQueue(session.locationId);
}

async function queueView(session: MachineSession) {
  if (!session.kioskDeviceId || session.ticketNo === null) return null;
  const entry = (await stationQueue(session.locationId)).entries.find((item) => item.sessionId === session.id);
  return entry ? {
    ticket: entry.ticket,
    state: entry.state,
    position: entry.position,
    etaMinutes: entry.etaMinutes,
    bayCode: entry.bayCode,
    bayName: entry.bayName,
  } : null;
}

/** Seconds left as the machine last reported, else the planned time minus what has passed. Every screen counts from this. */
function remainingOf({ status, startedAt, plannedSeconds, remainingSeconds, updatedAt }: MachineSession, now: Date) {
  if (status !== "washing" || !startedAt) return null;
  const [seconds, since] = remainingSeconds === null ? [plannedSeconds, startedAt] : [remainingSeconds, updatedAt];
  return seconds === null ? null : Math.max(0, Math.round(seconds - (now.getTime() - since.getTime()) / 1000));
}

async function deviceVisitView(deviceId: number, visitId: number) {
  const row = await loadSessionRows(deviceId, visitId);
  if (!row) return null;
  const { session, visit, order } = row;
  const amount = Math.round(Number(order.totalAmount));
  const outcome = session.status === "completed" && session.endReason === "timeout"
    ? "timed_out"
    : ["completed", "faulted", "abandoned"].includes(session.status) ? session.status : null;
  const steps = await loadSteps(db, session.id);
  const snapshot = session.workflowSnapshot as { code?: string; name?: string; version?: number } | null;
  const now = new Date();
  return {
    id: visit.id,
    code: transferContentForVisit(visit.id),
    trackId: session.id,
    status: clientStatus(session, visit),
    outcome: outcome as "completed" | "faulted" | "abandoned" | "timed_out" | null,
    washMode: visit.washMode === "self" ? "self" as const : "automatic" as const,
    washModel: (session.washModel as WashModelCode | null) ?? null,
    workflow: snapshot?.code ? { code: snapshot.code, name: snapshot.name ?? snapshot.code, version: snapshot.version ?? 1 } : null,
    serverTime: now.toISOString(),
    currentStep: currentStepNo(steps),
    steps: stepViews(steps, now),
    packageId: session.serviceCode,
    optionCodes: session.optionCodes,
    programId: session.programId,
    optionsMask: session.optionsMask,
    plateNumber: visit.detectedPlate,
    order: {
      id: order.id,
      amount,
      paymentStatus: clientPaymentStatus(order, await hasOutcomeCredit(session.id)),
    },
    payment: await paymentView(session, visit, amount, order),
    createdAt: session.createdAt.toISOString(),
    startedAt: session.startedAt?.toISOString() ?? null,
    remainingSeconds: remainingOf(session, now),
    exitedAt: visit.exitedAt?.toISOString() ?? null,
    queue: await queueView(session),
  };
}

// ---------------------------------------------------------------------------
// Session state changes (all inside a transaction holding the session row)
// ---------------------------------------------------------------------------

/** The device that runs the session, or with `sold` also the shared kiosk that sold it (payment and rating only). */
async function lockSession(tx: Tx, deviceId: number, visitId: number, sold = false) {
  const [session] = await tx.select().from(machineSessionsTable)
    .where(and(eq(machineSessionsTable.visitId, visitId), sold ? ownedBy(deviceId) : eq(machineSessionsTable.deviceId, deviceId)))
    .for("update");
  return lockSessionRows(tx, session);
}

async function cancelPendingSession(tx: Tx, session: MachineSession, visit: typeof washVisitsTable.$inferSelect, reason: string) {
  const now = new Date();
  await tx.update(machineSessionsTable).set({ status: "cancelled", endedAt: now, endReason: reason, updatedAt: now })
    .where(eq(machineSessionsTable.id, session.id));
  await tx.update(paymentIntentsTable).set({ status: "cancelled" })
    .where(and(eq(paymentIntentsTable.machineSessionId, session.id), eq(paymentIntentsTable.status, "pending")));
  const labels: Record<string, string> = {
    payment_timeout: "hết thời gian thanh toán",
    customer_cancelled: "khách hủy",
    machine_unavailable: "máy không sẵn sàng",
    expired_by_server: "quá hạn thanh toán, hệ thống tự hủy",
  };
  const cashCredit = await creditUnusedCash(tx, session, visit);
  await moveVisit(
    tx,
    visit,
    "exited",
    "kiosk_cancelled",
    `Lượt tự phục vụ bị hủy (${labels[reason] ?? reason}); ${cashCredit ? `đã ghi credit ${session.cashReceived} tiền mặt đã đưa vào máy` : "chưa thu tiền"}.`,
    reason,
  );
}

/**
 * Cancel visits nobody paid for in time, on every kiosk of the site: a kiosk that was switched off cannot cancel its own,
 * and the open visit would keep that plate from being sold at another kiosk or taken in by staff.
 */
export async function expireStaleSessions(tx: Tx, locationId: string) {
  const stale = await tx.select().from(machineSessionsTable).where(and(
    eq(machineSessionsTable.locationId, locationId),
    eq(machineSessionsTable.status, "pending_payment"),
    lt(machineSessionsTable.paymentExpiresAt, new Date(Date.now() - PAYMENT_GRACE_MS)),
  )).orderBy(asc(machineSessionsTable.id)).for("update", { skipLocked: true });
  for (const session of stale) {
    const locked = await lockSessionRows(tx, session);
    if (locked && locked.session.status === "pending_payment") {
      await cancelPendingSession(tx, locked.session, locked.visit, "expired_by_server");
    }
  }
}

// ---------------------------------------------------------------------------
// Routes: /device/*
// ---------------------------------------------------------------------------

function deviceWorkflowView(workflow: ResolvedWorkflow) {
  return {
    code: workflow.code,
    name: workflow.name,
    washModel: workflow.washModel,
    version: workflow.version,
    isDefault: workflow.isDefault,
    totalSeconds: workflow.totalSeconds,
    stages: workflow.stages.map((stage) => ({
      sequenceNo: stage.sequenceNo,
      stageCode: stage.stageCode,
      stageName: stage.stageName,
      controlType: stage.controlType,
      deviceFunction: stage.deviceFunction,
      targetSeconds: stage.targetSeconds,
      minSeconds: stage.minSeconds,
      warningBeforeSeconds: stage.warningBeforeSeconds,
      timeoutAction: stage.timeoutAction,
      overtimeLimitSeconds: stage.overtimeLimitSeconds,
      autoAdvance: stage.autoAdvance,
      autoComplete: stage.autoComplete,
      confirmationBy: stage.confirmationBy,
      pauseAllowed: stage.pauseAllowed,
    })),
  };
}

const deviceRouter: IRouter = Router();
deviceRouter.use(requireDevice);

deviceRouter.get("/config", async (req, res): Promise<void> => {
  const context = await loadDeviceContext(currentDevice(res));
  res.setHeader("ETag", `"${context.configVersion}"`);
  const ifNoneMatch = req.header("if-none-match")?.replaceAll("\"", "");
  if (ifNoneMatch && ifNoneMatch === context.configVersion) {
    res.status(304).end();
    return;
  }
  const { device, location, bay, bank } = context;
  res.json({
    configVersion: context.configVersion,
    serverTime: new Date().toISOString(),
    saleEnabled: context.saleEnabled,
    saleDisabledReason: context.saleDisabledReason,
    device: {
      id: device.id,
      name: [device.manufacturer, device.model].filter(Boolean).join(" ") || device.deviceType,
      manufacturer: device.manufacturer,
      model: device.model,
      configuration: device.configuration,
    },
    bay: bay ? { id: bay.id, code: bay.bayCode, name: bay.bayName, type: bay.bayType, status: bay.status } : null,
    location: {
      id: location?.id ?? "00000000-0000-0000-0000-000000000000",
      branchId: context.branchId,
      name: location?.locationName ?? "",
      hotline: location?.contactPhone || null,
      timezone: (location?.developmentProfile as { timezone?: string } | undefined)?.timezone || "Asia/Ho_Chi_Minh",
    },
    washModel: context.washModel,
    ownerInfo: context.settings.ownerInfo,
    station: {
      mode: context.settings.shared ? "shared" : "single",
      laneCode: context.settings.laneCode || null,
      machineLink: context.settings.machineLink,
      photos: context.settings.photos,
      bays: context.stationBays.map((item) => ({
        code: item.code,
        name: item.name,
        vehicleTypes: item.vehicleTypes.length ? item.vehicleTypes : [...VEHICLE_TYPES],
      })),
    },
    workflows: context.workflows.map(deviceWorkflowView),
    packages: context.packages,
    payment: {
      methods: [
        ...(bank ? ["vietqr"] : []),
        ...context.walletMethods,
        ...(context.settings.cash.staff || context.settings.cash.acceptor ? ["cash"] : []),
      ],
      cash: context.settings.cash,
      qrExpiresSeconds: context.settings.qrExpiresSeconds,
      autoConfirm: bankAutoConfirm(),
      bankAccount: bank ? {
        bankBin: bank.bankBin,
        bankName: bankLabel(bank.bankBin),
        accountNumber: bank.accountNumber,
        accountName: bank.accountName,
      } : null,
    },
  });
});

const heartbeatCache = new Map<number, { configVersion: string; saleEnabled: boolean; expiresAt: number }>();

deviceRouter.post("/heartbeat", async (req, res): Promise<void> => {
  const parsed = DeviceHeartbeatBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const device = currentDevice(res);
  const body = parsed.data;
  const settings = kioskSettings(device);
  const screenOnly = settings.machineLink && isKioskScreen(body.softwareVersion);
  const nextStatus = screenOnly ? device.status : body.status === "busy" ? "online" : body.status;
  const metrics = (body.metrics ?? {}) as Record<string, unknown>;
  const numeric = (value: unknown, max: number) => {
    const number = Number(value);
    return Number.isFinite(number) && Math.abs(number) < max ? number.toFixed(2) : undefined;
  };
  const now = new Date();
  if (!screenOnly) await db.update(devicesTable).set({
    status: nextStatus,
    lastOnline: now,
    firmwareVersion: body.firmwareVersion ?? body.softwareVersion ?? undefined,
    temperature: numeric(metrics.cpuTempC ?? metrics.temperatureC ?? metrics.waterTempC, 1000),
    pressure: numeric(metrics.pressureBar, 10000),
  }).where(eq(devicesTable.id, device.id));
  if (device.status !== nextStatus) {
    await db.insert(deviceEventsTable).values({
      deviceId: device.id,
      branchId: device.branchId,
      eventType: "status_changed",
      severity: nextStatus === "error" ? "error" : "info",
      message: `Thiết bị báo trạng thái ${nextStatus} (máy: ${body.machineState ?? "không rõ"}).`,
      details: { previousStatus: device.status, status: nextStatus, machineState: body.machineState ?? null, softwareVersion: body.softwareVersion ?? null },
      source: "device",
    });
  }
  const cached = heartbeatCache.get(device.id);
  let summary = cached && cached.expiresAt > Date.now() ? cached : null;
  if (!summary) {
    const context = await loadDeviceContext(screenOnly ? device : { ...device, status: nextStatus, lastOnline: now });
    summary = { configVersion: context.configVersion, saleEnabled: context.saleEnabled, expiresAt: Date.now() + 8_000 };
    heartbeatCache.set(device.id, summary);
  }
  const [pending] = await db.select({ count: sql<number>`count(*)::int` }).from(machineCommandsTable).where(and(
    eq(machineCommandsTable.deviceId, device.id),
    eq(machineCommandsTable.status, "queued"),
    sql`${machineCommandsTable.expiresAt} > now()`,
  ));
  res.json({
    serverTime: now.toISOString(),
    configVersion: summary.configVersion,
    pendingCommands: pending?.count ?? 0,
    saleEnabled: summary.saleEnabled,
    machineStatus: settings.machineLink ? linkedMachineStatus(screenOnly ? device : { ...device, status: nextStatus, lastOnline: now }) : null,
  });
});

deviceRouter.post("/visits", async (req, res): Promise<void> => {
  const idempotencyKey = req.header("idempotency-key")?.trim();
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
    fail(res, 400, "IDEMPOTENCY_KEY_REQUIRED", "Cần header Idempotency-Key.");
    return;
  }
  const parsed = DeviceCreateVisitBody.safeParse(req.body);
  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => issue.path[0] === "owner")) {
      fail(res, 422, "OWNER_INVALID", "Thông tin chủ xe chưa hợp lệ: tên 2–60 ký tự, số điện thoại 10 số bắt đầu bằng 0 và khách phải đồng ý lưu thông tin.");
      return;
    }
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const ownerName = parsed.data.owner?.name.trim().replace(/\s+/g, " ") ?? "";
  if (parsed.data.owner && (parsed.data.owner.consent !== true || ownerName.length < 2 || ownerName.length > 60)) {
    fail(res, 422, "OWNER_INVALID", "Thông tin chủ xe chưa hợp lệ: tên 2–60 ký tự, số điện thoại 10 số bắt đầu bằng 0 và khách phải đồng ý lưu thông tin.");
    return;
  }
  const device = currentDevice(res);
  const [replay] = await db.select({ visitId: machineSessionsTable.visitId }).from(machineSessionsTable)
    .where(and(ownedBy(device.id), eq(machineSessionsTable.createIdempotencyKey, idempotencyKey)))
    .limit(1);
  if (replay) {
    res.status(200).json(await deviceVisitView(device.id, replay.visitId));
    return;
  }

  const context = await loadDeviceContext(device);
  const shared = context.settings.shared;
  if (!context.saleEnabled || !context.location || (!shared && !context.bay)) {
    fail(res, 409, "SALES_DISABLED", `Máy đang tạm ngưng bán (${context.saleDisabledReason}).`);
    return;
  }
  const body = parsed.data;
  const vehicleType = (body.vehicleType ?? context.settings.vehicleTypes[0]) as VehicleType;
  const pkg = context.packages.find((candidate) => candidate.id === body.packageId && candidate.vehicleType === vehicleType);
  const optionCodes = [...new Set(body.optionCodes ?? [])];
  const options = optionCodes.map((code) => pkg?.options.find((option) => option.code === code));
  if (!pkg || options.some((option) => !option)) {
    fail(res, 422, "PACKAGE_UNAVAILABLE", "Gói hoặc tùy chọn không còn bán tại máy này.");
    return;
  }
  const workflowCode = body.workflowCode ?? pkg.workflowCode;
  const workflow = workflowCode
    ? context.workflows.find((candidate) => candidate.code === workflowCode)
    : context.workflows.find((candidate) => candidate.isDefault);
  if (body.workflowCode && !workflow) {
    fail(res, 422, "WORKFLOW_UNAVAILABLE", "Chương trình rửa này không áp dụng tại khoang.");
    return;
  }
  const frozen = workflow ? sessionSnapshot(workflow) : null;
  const total = pkg.price + options.reduce((sum, option) => sum + option!.price, 0);
  if (total !== body.expectedAmount) {
    fail(res, 422, "PRICE_MISMATCH", `Giá đã thay đổi: tổng mới là ${total}. Hãy tải lại cấu hình.`);
    return;
  }
  const optionsMask = options.reduce((mask, option) => mask | (1 << option!.bit), 0);
  const anprEventId = body.anprEventId ?? null;
  let plateSource = body.plateSource ?? (anprEventId ? "anpr" : "manual");
  if (anprEventId && plateSource === "manual") plateSource = "anpr_corrected";
  const typedPlate = body.plateNumber?.trim().toUpperCase().replace(/\s+/g, " ") || null;
  if (plateSource === "anpr_corrected" && !typedPlate) {
    fail(res, 422, "PLATE_REQUIRED", "Cần nhập biển số khi khách sửa biển đọc từ camera.");
    return;
  }
  const publicId = `WV-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const location = context.location;
  const bay = context.bay;
  const plannedSeconds = pkg.durationSeconds ?? workflow?.totalSeconds ?? null;
  // The previous car of a shared kiosk may be paid but not queued yet; it must not block the next customer.
  if (shared) await moveQueue(location.id);
  const snapshots: WashOrderServiceSnapshot[] = [
    { id: pkg.id, name: pkg.name, price: pkg.price },
    ...options.map((option) => ({ id: option!.code, name: option!.name, price: option!.price })),
  ];

  try {
    const visitId = await db.transaction(async (tx) => {
      await expireStaleSessions(tx, location.id);
      const [open] = await tx.select({ id: machineSessionsTable.id }).from(machineSessionsTable).where(and(
        eq(machineSessionsTable.deviceId, device.id),
        inArray(machineSessionsTable.status, ["pending_payment", "paid", "washing"]),
      )).limit(1).for("update");
      if (open) {
        const locked = await lockSessionById(tx, open.id);
        // Staff closed or refunded this visit on another screen: the machine is free again.
        if (!locked || !await closeIfVisitEnded(tx, locked)) return { error: "BAY_BUSY" as const };
      }
      let anpr: { event: typeof anprEventsTable.$inferSelect; resultId: string; confidence: number } | null = null;
      if (anprEventId) {
        const [event] = await tx.select().from(anprEventsTable).where(and(
          eq(anprEventsTable.id, anprEventId),
          eq(anprEventsTable.locationId, location.id),
          anprForKiosk(device, context.settings, bay?.id ?? null),
          sql`coalesce(${anprEventsTable.payload}->'input'->>'direction', 'entry') = 'entry'`,
          sql`${anprEventsTable.processingStatus} <> 'rejected'`,
        )).for("update").limit(1);
        const [result] = event
          ? await tx.select().from(vehicleRecognitionResultsTable)
            .where(eq(vehicleRecognitionResultsTable.eventId, event.id))
            .orderBy(desc(vehicleRecognitionResultsTable.createdAt)).limit(1)
          : [];
        if (!event || !result) return { error: "ANPR_NOT_FOUND" as const };
        const [used] = await tx.select({ id: washVisitsTable.id }).from(washVisitsTable)
          .where(eq(washVisitsTable.anprEventId, event.id)).limit(1);
        if (used) return { error: "ANPR_ALREADY_USED" as const };
        anpr = { event, resultId: result.id, confidence: result.confidence };
      }
      const plate = plateSource === "anpr" && anpr ? anpr.event.rawPlate : typedPlate;
      let match: VehicleMatch | null = plate ? await matchVehicle(tx, plateKey(plate)) : null;
      const owner = context.settings.ownerInfo !== "off" && body.owner ? { ...body.owner, name: ownerName } : null;
      if (plate && !match && plateKey(plate).length >= 2) {
        if (owner) {
          match = await registerKioskOwner(tx, { plate, vehicleType, owner, deviceId: device.id });
        } else if (context.settings.ownerInfo === "required") {
          return { error: "OWNER_REQUIRED" as const };
        }
      }
      const [visit] = await tx.insert(washVisitsTable).values({
        publicId,
        branchId: context.branchId,
        locationId: location.id,
        anprEventId: anpr?.event.id ?? null,
        plateNumber: plate ?? `KIOSK-${publicId.slice(3)}`,
        detectedPlate: anpr?.event.rawPlate ?? plate,
        confidence: anpr ? (plateSource === "anpr" ? anpr.confidence : 100) : plate ? 80 : 0,
        lane: bay?.bayCode ?? (context.settings.laneCode || "CHO"),
        vehicleType,
        customerName: match?.name || "Khách tự phục vụ",
        customerKind: "walkin",
        customerId: match?.customerId ?? null,
        vehicleId: match?.vehicleId ?? null,
        washMode: context.washModel === "SELF_WASH" ? "self" : "automatic",
        status: "waiting",
      }).returning();
      if (anpr) {
        await tx.insert(anprReviewDecisionsTable).values({
          eventId: anpr.event.id,
          resultId: anpr.resultId,
          locationId: location.id,
          decision: "accepted",
          acceptedPlate: plate!.slice(0, 20),
          reason: plateSource === "anpr" ? "Khách xác nhận tại kiosk" : "Khách sửa biển số tại kiosk",
          actorId: null,
        }).onConflictDoNothing();
        await tx.update(anprEventsTable).set({ processingStatus: "accepted" }).where(eq(anprEventsTable.id, anpr.event.id));
      }
      const [order] = await tx.insert(washOrdersTable).values({
        publicId: `WO-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        visitId: visit!.id,
        services: snapshots,
        totalAmount: total.toFixed(2),
        paymentMethod: "qr",
        paymentStatus: "unpaid",
      }).returning();
      await tx.insert(washVisitStatusHistoriesTable).values({
        visitId: visit!.id,
        locationId: location.id,
        previousStatus: null,
        nextStatus: "waiting",
        action: "kiosk_arrival",
        reason: "",
        actorId: null,
      });
      await tx.insert(washVisitEventsTable).values({
        visitId: visit!.id,
        eventType: "arrival",
        message: `Khách chọn gói ${pkg.name} tại kiosk ${bay?.bayName ?? (context.settings.laneCode || device.id)}; chờ thanh toán ${total}.`,
        actorId: SYSTEM_ACTOR,
      });
      const [session] = await tx.insert(machineSessionsTable).values({
        deviceId: device.id,
        branchId: context.branchId,
        locationId: location.id,
        bayId: bay?.id ?? null,
        kioskDeviceId: shared ? device.id : null,
        plannedSeconds,
        visitId: visit!.id,
        orderId: order!.id,
        status: "pending_payment",
        serviceCode: pkg.id,
        optionCodes,
        programId: pkg.programId,
        optionsMask,
        createIdempotencyKey: idempotencyKey,
        localSessionId: body.localSessionId ?? null,
        customerPhone: body.customerPhone?.replace(/[^0-9+]/g, "").slice(0, 15) || match?.phone?.slice(0, 15) || null,
        paymentExpiresAt: new Date(Date.now() + context.settings.qrExpiresSeconds * 1000),
        washModel: context.washModel,
        workflowVersionId: workflow?.versionId ?? null,
        workflowSnapshot: frozen?.snapshot ?? null,
      }).returning({ id: machineSessionsTable.id });
      if (frozen?.steps.length) {
        await tx.insert(washSessionStepsTable).values(frozen.steps.map((step) => ({ ...step, machineSessionId: session!.id })));
      }
      return { visitId: visit!.id };
    });
    if ("error" in visitId) {
      if (visitId.error === "ANPR_NOT_FOUND") fail(res, 422, "ANPR_NOT_FOUND", "Không tìm thấy lần đọc biển số này tại khoang.");
      else if (visitId.error === "ANPR_ALREADY_USED") fail(res, 409, "ANPR_ALREADY_USED", "Lần đọc biển số này đã gắn với lượt rửa khác.");
      else if (visitId.error === "OWNER_REQUIRED") fail(res, 422, "OWNER_REQUIRED", "Biển số chưa đăng ký: cần nhập tên và số điện thoại chủ xe.");
      else fail(res, 409, "BAY_BUSY", "Máy đang có lượt chưa kết thúc.");
      return;
    }
    res.status(201).json(await deviceVisitView(device.id, visitId.visitId));
  } catch (error) {
    if (isUniqueViolation(error, "machine_sessions_create_idempotency_unique")) {
      const [again] = await db.select({ visitId: machineSessionsTable.visitId }).from(machineSessionsTable)
        .where(and(ownedBy(device.id), eq(machineSessionsTable.createIdempotencyKey, idempotencyKey)))
        .limit(1);
      if (again) {
        res.status(200).json(await deviceVisitView(device.id, again.visitId));
        return;
      }
    }
    if (isUniqueViolation(error, "machine_sessions_device_open_unique")) {
      fail(res, 409, "BAY_BUSY", "Máy đang có lượt chưa kết thúc.");
      return;
    }
    if (isUniqueViolation(error, "wash_visits_anpr_event_unique")) {
      fail(res, 409, "ANPR_ALREADY_USED", "Lần đọc biển số này đã gắn với lượt rửa khác.");
      return;
    }
    if (isUniqueViolation(error)) {
      fail(res, 409, "PLATE_OPEN", "Biển số này đang có lượt chưa kết thúc.");
      return;
    }
    throw error;
  }
});

// ---------------------------------------------------------------------------
// ANPR: camera plate reads at the bay, used by the kiosk to pre-fill the plate
// ---------------------------------------------------------------------------

type AnprInput = { deviceId: number; bayId: string | null; laneCode?: string | null; direction: "entry" | "exit"; vehicleCategory?: string | null };
type AnprEventRow = typeof anprEventsTable.$inferSelect;

function anprInput(event: AnprEventRow): AnprInput {
  return (event.payload?.input ?? {}) as unknown as AnprInput;
}

type VehicleMatch = {
  vehicleId: number; vehicleType: string; customerId: number | null; name: string | null; phone: string | null; tier: string | null; hasApp: boolean;
};

/**
 * Registers the owner typed on the kiosk for a plate that matches no vehicle: finds the customer by
 * phone (or creates one), records consent, then creates the vehicle, its plate history and the owner
 * link. Runs in a savepoint so a plate registered concurrently falls back to that registration.
 * The returned name is the one typed on the kiosk, so an existing account's name is never shown.
 */
async function registerKioskOwner(
  tx: Tx,
  input: { plate: string; vehicleType: VehicleType; owner: { name: string; phone: string }; deviceId: number },
): Promise<VehicleMatch | null> {
  const key = plateKey(input.plate);
  try {
    return await tx.transaction(async (sp) => {
      await sp.insert(usersTable).values({
        name: input.owner.name,
        phone: input.owner.phone,
        email: null,
        passwordHash: `disabled:${randomBytes(32).toString("hex")}`,
        role: "customer",
        customerType: "individual",
      }).onConflictDoNothing({ target: usersTable.phone });
      const [customer] = await sp.select({ id: usersTable.id, role: usersTable.role }).from(usersTable)
        .where(eq(usersTable.phone, input.owner.phone)).limit(1);
      // A staff or admin account is never turned into a vehicle owner from a kiosk.
      if (!customer || customer.role !== "customer") return null;
      await sp.insert(customerConsentsTable).values({
        customerId: customer.id,
        purpose: "kiosk_customer_profile",
        policyVersion: "kiosk-v1",
        decision: "granted",
        source: "kiosk",
        actorId: `device:${input.deviceId}`,
      });
      const plateNumber = input.plate.slice(0, 20);
      const [vehicle] = await sp.insert(vehiclesTable).values({
        customerId: customer.id,
        plateNumber,
        vehicleType: input.vehicleType,
      }).returning({ id: vehiclesTable.id });
      await sp.insert(vehiclePlateHistoryTable).values({
        vehicleId: vehicle!.id,
        plateNumber,
        normalizedPlate: key,
        source: "kiosk",
      });
      await sp.insert(vehicleCustomerLinksTable).values({
        vehicleId: vehicle!.id,
        customerId: customer.id,
        relationshipType: "owner",
      }).onConflictDoNothing();
      return {
        vehicleId: vehicle!.id,
        vehicleType: input.vehicleType as string,
        customerId: customer.id,
        name: input.owner.name,
        phone: input.owner.phone,
        tier: null,
        hasApp: false,
      };
    });
  } catch (error) {
    if (isUniqueViolation(error, "vehicle_plate_history_active_unique")) return matchVehicle(tx, key);
    throw error;
  }
}

/** Vehicle and owner registered with this plate (active plate history first, then the vehicle's own plate). */
async function matchVehicle(executor: Tx | typeof db, key: string) {
  if (key.length < 2) return null;
  const columns = {
    vehicleId: vehiclesTable.id,
    vehicleType: vehiclesTable.vehicleType,
    customerId: usersTable.id,
    name: usersTable.name,
    phone: usersTable.phone,
    clerkUserId: usersTable.clerkUserId,
  };
  let [row] = await executor.select(columns).from(vehiclePlateHistoryTable)
    .innerJoin(vehiclesTable, eq(vehiclesTable.id, vehiclePlateHistoryTable.vehicleId))
    .leftJoin(usersTable, eq(usersTable.id, vehiclesTable.customerId))
    .where(and(
      eq(vehiclePlateHistoryTable.normalizedPlate, key),
      isNull(vehiclePlateHistoryTable.effectiveTo),
      isNull(vehiclesTable.mergedIntoVehicleId),
    ))
    .limit(1);
  if (!row) {
    [row] = await executor.select(columns).from(vehiclesTable)
      .leftJoin(usersTable, eq(usersTable.id, vehiclesTable.customerId))
      .where(and(
        sql`regexp_replace(upper(${vehiclesTable.plateNumber}), '[^A-Z0-9]', '', 'g') = ${key}`,
        isNull(vehiclesTable.mergedIntoVehicleId),
      ))
      .orderBy(desc(vehiclesTable.id))
      .limit(1);
  }
  if (!row) return null;
  const [membership] = row.customerId
    ? await executor.select({ tier: membershipsTable.tier }).from(membershipsTable)
      .where(and(eq(membershipsTable.userId, row.customerId), eq(membershipsTable.status, "active"))).limit(1)
    : [];
  const { clerkUserId, ...vehicle } = row;
  return { ...vehicle, tier: membership?.tier ?? null, hasApp: Boolean(clerkUserId) };
}

/** What the kiosk may show about a registered plate: names and phones are always masked. */
async function vehicleView(match: VehicleMatch | null, device: Device) {
  const [last] = match
    ? await db.select({ packageId: machineSessionsTable.serviceCode, at: machineSessionsTable.paidAt }).from(machineSessionsTable)
      .innerJoin(washVisitsTable, eq(washVisitsTable.id, machineSessionsTable.visitId))
      .where(and(
        eq(washVisitsTable.vehicleId, match.vehicleId),
        eq(machineSessionsTable.branchId, device.branchId),
        isNotNull(machineSessionsTable.paidAt),
      ))
      .orderBy(desc(machineSessionsTable.paidAt)).limit(1)
    : [];
  return {
    vehicle: match ? { id: match.vehicleId, vehicleType: match.vehicleType ?? null } : null,
    customer: match?.customerId ? {
      id: String(match.customerId),
      displayName: maskName(match.name),
      tier: match.tier,
      phoneMasked: maskPhone(match.phone),
      hasApp: match.hasApp,
    } : null,
    lastWash: last?.at ? { packageId: last.packageId, at: last.at.toISOString() } : null,
  };
}

async function detectionView(event: AnprEventRow, device: Device) {
  const [recognition] = await db.select().from(vehicleRecognitionResultsTable)
    .where(eq(vehicleRecognitionResultsTable.eventId, event.id))
    .orderBy(desc(vehicleRecognitionResultsTable.createdAt))
    .limit(1);
  const confidence = Number((recognition?.resultPayload as { confidence?: unknown } | undefined)?.confidence ?? recognition?.confidence ?? 0);
  const match = await matchVehicle(db, event.normalizedPlate);
  return {
    eventId: event.id,
    plateNumber: event.normalizedPlate,
    displayPlate: displayPlate(event.normalizedPlate),
    confidence,
    capturedAt: event.capturedAt.toISOString(),
    direction: anprInput(event).direction === "exit" ? "exit" as const : "entry" as const,
    needsConfirmation: confidence < confirmThreshold(device.configuration),
    vehicleCategory: anprInput(event).vehicleCategory ?? null,
    hasPhoto: Boolean(event.payload?.photo),
    ...await vehicleView(match, device),
  };
}

/** Bay the camera read belongs to: the device's own bay, else bayCode from the body, else configuration.anpr.bayCode. */
async function resolveAnprBay(device: Device, bayCode: string | undefined) {
  const [own] = await db.select().from(locationBaysTable).where(eq(locationBaysTable.machineId, device.id)).limit(1);
  if (own) return own;
  const configured = ((device.configuration ?? {}) as { anpr?: { bayCode?: unknown } }).anpr?.bayCode;
  const code = bayCode?.trim() || (typeof configured === "string" ? configured.trim() : "");
  const [location] = await db.select({ id: locationsTable.id }).from(locationsTable)
    .where(eq(locationsTable.legacyBranchId, device.branchId)).limit(1);
  if (!code || !location) return null;
  const [bay] = await db.select().from(locationBaysTable)
    .where(and(eq(locationBaysTable.locationId, location.id), eq(locationBaysTable.bayCode, code))).limit(1);
  return bay ?? null;
}

/** Camera reads a kiosk may use: those of its bay, or for a shared kiosk its own reads and those of its entry lane. */
function anprForKiosk(device: Device, settings: KioskSettings, bayId: string | null) {
  if (!settings.shared) return sql`${anprEventsTable.payload}->'input'->>'bayId' = ${bayId}`;
  const own = sql`${anprEventsTable.payload}->'input'->>'deviceId' = ${String(device.id)}`;
  return settings.laneCode ? or(own, sql`${anprEventsTable.payload}->'input'->>'laneCode' = ${settings.laneCode}`)! : own;
}

/** A car left without its wash; staff see it on the station page. */
export const EXIT_UNEXPECTED = "anpr.exit_unexpected";

async function recordExit(event: AnprEventRow, device: Device) {
  const since = new Date(event.capturedAt.getTime() - ANPR_EXIT_LOOKBACK_MS);
  const [visit] = await db.select({ id: washVisitsTable.id, status: washVisitsTable.status, session: machineSessionsTable.status }).from(washVisitsTable)
    .leftJoin(machineSessionsTable, eq(machineSessionsTable.visitId, washVisitsTable.id)).where(and(
    eq(washVisitsTable.locationId, event.locationId),
    sql`regexp_replace(upper(${washVisitsTable.plateNumber}), '[^A-Z0-9]', '', 'g') = ${event.normalizedPlate}`,
    sql`${washVisitsTable.createdAt} >= ${since.toISOString()}`,
    sql`${washVisitsTable.createdAt} <= ${event.capturedAt.toISOString()}`,
  )).orderBy(desc(washVisitsTable.createdAt)).limit(1);
  const problem = !visit ? "không có lượt rửa nào trong ngày"
    : ["exited", "handed"].includes(visit.status) ? null
      : visit.session === "pending_payment" ? "chưa thanh toán"
        : visit.session === "paid" || visit.session === "queued" || (!visit.session && ["waiting", "assigned"].includes(visit.status)) ? "chưa rửa"
          : "chưa rửa xong";
  if (problem) {
    await db.insert(deviceEventsTable).values({
      deviceId: device.id,
      branchId: device.branchId,
      eventType: EXIT_UNEXPECTED,
      severity: "warning",
      message: `Xe ${displayPlate(event.normalizedPlate)} rời trạm khi ${problem}.`,
      details: { visitId: visit?.id ?? null, plateNumber: event.normalizedPlate, anprEventId: event.id },
      source: "device",
      idempotencyKey: `anpr-exit:${event.id}`,
    }).onConflictDoNothing();
  }
  if (!visit) return;
  const time = event.capturedAt.toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
  await db.insert(washVisitEventsTable).values({
    visitId: visit.id,
    eventType: "anpr_exit",
    message: `Camera ghi nhận xe ${displayPlate(event.normalizedPlate)} rời bãi lúc ${time} (sự kiện ${event.id}).`,
    actorId: SYSTEM_ACTOR,
    createdAt: event.capturedAt,
  });
}

/** A picture that is not a JPEG is left out; the plate read itself is still kept. */
const isJpeg = (photo: string) => Buffer.from(photo.slice(0, 8), "base64").subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));

deviceRouter.post("/anpr/events", async (req, res): Promise<void> => {
  const parsed = DeviceAnprEventBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const body = parsed.data;
  const key = plateKey(body.rawPlate);
  if (key.length < 2 || key.length > 20) {
    fail(res, 400, "INVALID_PLATE", "Biển số đọc được không hợp lệ.");
    return;
  }
  if (Number.isNaN(new Date(body.capturedAt).getTime())) {
    fail(res, 400, "INVALID_BODY", "capturedAt không hợp lệ.");
    return;
  }
  // A camera clock running ahead would keep its old read the "latest" one for hours.
  const capturedAt = eventTime(body.capturedAt);
  const device = currentDevice(res);
  const anprLane = ((device.configuration ?? {}) as { anpr?: { laneCode?: unknown } }).anpr?.laneCode;
  const kiosk = kioskSettings(device);
  const laneCode = body.laneCode?.trim() || (typeof anprLane === "string" ? anprLane.trim() : "") || kiosk.laneCode || null;
  const bay = kiosk.shared ? null : await resolveAnprBay(device, body.bayCode);
  // A camera at the entry lane of a shared queue has no bay: the read belongs to the lane. An exit camera belongs to the station.
  const [site] = bay || !(kiosk.shared || laneCode || body.direction === "exit")
    ? []
    : await db.select({ id: locationsTable.id }).from(locationsTable).where(eq(locationsTable.legacyBranchId, device.branchId)).limit(1);
  const locationId = bay?.locationId ?? site?.id;
  if (!locationId) {
    fail(res, 409, "NO_BAY", "Thiết bị chưa được gắn với khoang rửa nào.");
    return;
  }
  const externalEventId = `${device.id}:${body.externalEventId}`;
  const [existing] = await db.select().from(anprEventsTable).where(and(
    eq(anprEventsTable.locationId, locationId),
    eq(anprEventsTable.source, "provider"),
    eq(anprEventsTable.externalEventId, externalEventId),
  )).limit(1);
  if (existing) {
    res.status(200).json(await detectionView(existing, device));
    return;
  }
  const [lane] = laneCode
    ? await db.select({ id: locationLanesTable.id }).from(locationLanesTable)
      .where(and(eq(locationLanesTable.locationId, locationId), eq(locationLanesTable.laneCode, laneCode))).limit(1)
    : [];
  const direction = body.direction ?? "entry";
  // Only cars staff receive by hand need a person to check the plate; at a kiosk the customer does, and a leaving car is no arrival.
  const branchDevices = direction === "exit" ? [] : await db.select().from(devicesTable).where(eq(devicesTable.branchId, device.branchId));
  const needsStaff = direction === "entry" && !branchDevices.filter(isKiosk).some((item) => {
    const settings = kioskSettings(item);
    return item.id === device.id || item.id === bay?.machineId || (settings.shared && Boolean(laneCode) && settings.laneCode === laneCode);
  });
  const photo = body.photo && isJpeg(body.photo) ? body.photo : null;
  const match = await matchVehicle(db, key);
  const rawPlate = body.rawPlate.trim().toUpperCase().replace(/\s+/g, " ").slice(0, 20);
  let event: AnprEventRow;
  try {
    event = await db.transaction(async (tx) => {
      // Only the car now at the camera needs its picture: the earlier ones of this camera are dropped.
      await tx.update(anprEventsTable).set({ payload: sql`${anprEventsTable.payload} - 'photo'` }).where(and(
        eq(anprEventsTable.locationId, locationId),
        sql`${anprEventsTable.payload}->'input'->>'deviceId' = ${String(device.id)}`,
        sql`jsonb_exists(${anprEventsTable.payload}, 'photo')`,
      ));
      const [created] = await tx.insert(anprEventsTable).values({
        locationId: locationId,
        laneId: lane?.id ?? null,
        source: "provider",
        externalEventId,
        rawPlate: rawPlate.length >= 2 ? rawPlate : key,
        normalizedPlate: key,
        capturedAt,
        processingStatus: needsStaff ? "review_required" : "accepted",
        payload: {
          adapterLabel: `kiosk:${device.id}`,
          demoOnly: false,
          input: { deviceId: device.id, bayId: bay?.id ?? null, laneCode, direction, vehicleCategory: body.vehicleCategory ?? null },
          ...(photo ? { photo } : {}),
        },
      }).returning();
      await tx.insert(vehicleRecognitionResultsTable).values({
        eventId: created!.id,
        locationId: locationId,
        providerCode: "kiosk_camera",
        providerLabel: [device.manufacturer, device.model].filter(Boolean).join(" ") || `Camera thiết bị ${device.id}`,
        recognizedPlate: rawPlate.length >= 2 ? rawPlate : key,
        normalizedPlate: key,
        confidence: Math.round(body.confidence),
        candidateVehicleId: match?.vehicleId ?? null,
        resultPayload: { demoOnly: false, confidence: body.confidence, direction, deviceId: device.id },
      });
      return created!;
    });
  } catch (error) {
    if (isUniqueViolation(error, "anpr_events_location_source_external_unique")) {
      const [again] = await db.select().from(anprEventsTable).where(and(
        eq(anprEventsTable.locationId, locationId),
        eq(anprEventsTable.source, "provider"),
        eq(anprEventsTable.externalEventId, externalEventId),
      )).limit(1);
      if (again) {
        res.status(200).json(await detectionView(again, device));
        return;
      }
    }
    throw error;
  }
  if (direction === "exit") await recordExit(event, device);
  res.status(201).json(await detectionView(event, device));
});

deviceRouter.get("/anpr/latest", async (req, res): Promise<void> => {
  const parsed = DeviceAnprLatestQueryParams.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "INVALID_QUERY", parsed.error.message);
    return;
  }
  const device = currentDevice(res);
  const settings = kioskSettings(device);
  const [bay] = await db.select().from(locationBaysTable).where(eq(locationBaysTable.machineId, device.id)).limit(1);
  const [site] = bay || !settings.shared
    ? []
    : await db.select({ id: locationsTable.id }).from(locationsTable).where(eq(locationsTable.legacyBranchId, device.branchId)).limit(1);
  const locationId = bay?.locationId ?? site?.id;
  if (!locationId) {
    fail(res, 409, "NO_BAY", "Thiết bị chưa được gắn với khoang rửa nào.");
    return;
  }
  const maxAge = parsed.data.maxAgeSeconds ?? ANPR_LATEST_DEFAULT_SECONDS;
  const since = new Date(Date.now() - maxAge * 1000);
  // The kiosk asks every second or two: tell it that a picture exists, do not read the picture each time.
  const payload = sql<AnprEventRow["payload"]>`case when jsonb_exists(${anprEventsTable.payload}, 'photo') then jsonb_set(${anprEventsTable.payload}, '{photo}', '"1"') else ${anprEventsTable.payload} end`;
  const [row] = await db.select({ event: { ...getTableColumns(anprEventsTable), payload } }).from(anprEventsTable)
    .leftJoin(washVisitsTable, eq(washVisitsTable.anprEventId, anprEventsTable.id))
    .where(and(
      eq(anprEventsTable.locationId, locationId),
      anprForKiosk(device, settings, bay?.id ?? null),
      sql`coalesce(${anprEventsTable.payload}->'input'->>'direction', 'entry') = 'entry'`,
      sql`${anprEventsTable.processingStatus} <> 'rejected'`,
      sql`${anprEventsTable.capturedAt} >= ${since.toISOString()}`,
      isNull(washVisitsTable.id),
    ))
    .orderBy(desc(anprEventsTable.capturedAt))
    .limit(1);
  res.json({ detection: row ? await detectionView(row.event, device) : null });
});

deviceRouter.get("/anpr/events/:eventId/photo", async (req, res): Promise<void> => {
  const parsed = DeviceAnprPhotoParams.safeParse(req.params);
  if (!parsed.success) {
    fail(res, 400, "INVALID_ID", "Mã lần đọc không hợp lệ.");
    return;
  }
  const device = currentDevice(res);
  const [bay] = await db.select({ id: locationBaysTable.id }).from(locationBaysTable).where(eq(locationBaysTable.machineId, device.id)).limit(1);
  const [row] = await db.select({ payload: anprEventsTable.payload }).from(anprEventsTable)
    .innerJoin(locationsTable, eq(locationsTable.id, anprEventsTable.locationId))
    .where(and(
      eq(anprEventsTable.id, parsed.data.eventId),
      eq(locationsTable.legacyBranchId, device.branchId),
      anprForKiosk(device, kioskSettings(device), bay?.id ?? null),
    )).limit(1);
  if (!row?.payload.photo) {
    fail(res, 404, "NO_PHOTO", "Lần đọc này không có ảnh xe.");
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.type("image/jpeg").send(Buffer.from(row.payload.photo, "base64"));
});

deviceRouter.get("/vehicles/lookup", async (req, res): Promise<void> => {
  const parsed = DeviceVehicleLookupQueryParams.safeParse(req.query);
  const key = parsed.success ? plateKey(parsed.data.plate) : "";
  if (key.length < 2 || key.length > 20) {
    fail(res, 400, "INVALID_PLATE", "Biển số không hợp lệ.");
    return;
  }
  const device = currentDevice(res);
  res.json({ plateNumber: key, displayPlate: displayPlate(key), ...await vehicleView(await matchVehicle(db, key), device) });
});

function parseVisitId(value: string | undefined) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

deviceRouter.get("/visits/:visitId", async (req, res): Promise<void> => {
  const visitId = parseVisitId(req.params.visitId);
  if (visitId) {
    await syncSessionTimers(currentDevice(res).id, visitId);
    await moveQueueOf(currentDevice(res).id, visitId);
  }
  const view = visitId ? await deviceVisitView(currentDevice(res).id, visitId) : null;
  if (!view) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy lượt của máy này.");
    return;
  }
  res.json(view);
});

deviceRouter.get("/visits/:visitId/payment", async (req, res): Promise<void> => {
  const visitId = parseVisitId(req.params.visitId);
  const device = currentDevice(res);
  if (!visitId) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy lượt của máy này.");
    return;
  }
  await moveQueueOf(device.id, visitId);
  const locked = await db.transaction((tx) => lockSession(tx, device.id, visitId, true));
  if (!locked) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy lượt của máy này.");
    return;
  }
  const { session, visit, order } = locked;
  res.json({
    visitId: visit.id,
    visitStatus: clientStatus(session, visit),
    paymentStatus: clientPaymentStatus(order, await hasOutcomeCredit(session.id)),
    paidAmount: session.paidAmount ? Math.round(Number(session.paidAmount)) : 0,
    paidAt: session.paidAt?.toISOString() ?? null,
    confirmedBy: session.confirmedBy,
    paidMethod: session.paidMethod,
    cashReceived: session.cashReceived,
    expiresAt: session.paymentExpiresAt.toISOString(),
  });
});

deviceRouter.post("/visits/:visitId/cancel", async (req, res): Promise<void> => {
  const visitId = parseVisitId(req.params.visitId);
  const parsed = DeviceCancelVisitBody.safeParse(req.body ?? {});
  if (!visitId || !parsed.success) {
    fail(res, 400, "INVALID_BODY", "Yêu cầu hủy không hợp lệ.");
    return;
  }
  const device = currentDevice(res);
  const result = await db.transaction(async (tx) => {
    const locked = await lockSession(tx, device.id, visitId, true);
    if (!locked) return "not_found" as const;
    if (locked.session.status === "cancelled") return "ok" as const;
    if (locked.session.status !== "pending_payment") return "paid" as const;
    await cancelPendingSession(tx, locked.session, locked.visit, parsed.data.reason ?? "customer_cancelled");
    return "ok" as const;
  });
  if (result === "not_found") {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy lượt của máy này.");
    return;
  }
  if (result === "paid") {
    fail(res, 409, "ALREADY_PAID", "Lượt đã được thanh toán, không hủy được; hãy tiếp tục rửa.");
    return;
  }
  res.json(await deviceVisitView(device.id, visitId));
});

deviceRouter.post("/visits/:visitId/payment-intents", async (req, res): Promise<void> => {
  const visitId = parseVisitId(req.params.visitId);
  const idempotencyKey = req.header("idempotency-key")?.trim();
  const parsed = DeviceCreatePaymentIntentBody.safeParse(req.body);
  if (!visitId || !parsed.success) {
    fail(res, 400, "INVALID_BODY", "Yêu cầu không hợp lệ.");
    return;
  }
  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 100) {
    fail(res, 400, "IDEMPOTENCY_KEY_REQUIRED", "Cần header Idempotency-Key.");
    return;
  }
  const device = currentDevice(res);
  const row = await loadSessionRows(device.id, visitId);
  if (!row) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy lượt của máy này.");
    return;
  }
  if (row.session.status !== "pending_payment" || row.order.paymentStatus !== "unpaid") {
    fail(res, 409, "NOT_AWAITING_PAYMENT", "Lượt không còn chờ thanh toán.");
    return;
  }
  const method = parsed.data.method as PaymentMethodCode;
  if (method === "cash") {
    const settings = kioskSettings(device);
    if (!settings.cash.staff && !settings.cash.acceptor) {
      fail(res, 422, "METHOD_NOT_AVAILABLE", "Trạm chưa bật thanh toán tiền mặt.");
      return;
    }
    await db.transaction(async (tx) => {
      await tx.update(paymentIntentsTable).set({ status: "cancelled" }).where(and(
        eq(paymentIntentsTable.machineSessionId, row.session.id),
        eq(paymentIntentsTable.status, "pending"),
      ));
      await tx.update(washOrdersTable).set({ paymentMethod: "cash" })
        .where(and(eq(washOrdersTable.id, row.order.id), eq(washOrdersTable.paymentStatus, "unpaid")));
      await tx.insert(washVisitEventsTable).values({
        visitId,
        eventType: "payment_method_changed",
        message: settings.cash.acceptor
          ? "Khách chọn trả tiền mặt tại kiosk (máy nhận tiền hoặc nhân viên thu)."
          : "Khách chọn trả tiền mặt; chờ nhân viên thu và xác nhận.",
        actorId: SYSTEM_ACTOR,
      });
    });
    const view = await deviceVisitView(device.id, visitId);
    res.status(201).json(view!.payment);
    return;
  }
  if (row.order.paymentMethod !== "qr" && row.session.cashReceived === 0) {
    await db.update(washOrdersTable).set({ paymentMethod: "qr" })
      .where(and(eq(washOrdersTable.id, row.order.id), eq(washOrdersTable.paymentStatus, "unpaid")));
  } else if (row.session.cashReceived > 0) {
    fail(res, 409, "CASH_IN_PROGRESS", "Khách đã đưa tiền mặt vào máy; hãy đưa đủ tiền hoặc hủy lượt.");
    return;
  }
  if (method === "vietqr") {
    await db.update(paymentIntentsTable).set({ status: "cancelled" }).where(and(
      eq(paymentIntentsTable.machineSessionId, row.session.id),
      eq(paymentIntentsTable.status, "pending"),
    ));
    const view = await deviceVisitView(device.id, visitId);
    res.status(201).json(view!.payment);
    return;
  }
  if (!enabledWalletMethods().includes(method)) {
    fail(res, 422, "METHOD_NOT_AVAILABLE", "Trạm chưa bật phương thức thanh toán này.");
    return;
  }
  const [existing] = await db.select().from(paymentIntentsTable).where(and(
    eq(paymentIntentsTable.machineSessionId, row.session.id),
    eq(paymentIntentsTable.idempotencyKey, idempotencyKey),
  )).limit(1);
  if (!existing) {
    const amount = Math.round(Number(row.order.totalAmount));
    const reference = `WC${visitId}X${Date.now().toString(36).toUpperCase()}`;
    const expiresAt = new Date(Math.max(row.session.paymentExpiresAt.getTime(), Date.now() + 5 * 60 * 1000));
    let response;
    try {
      response = await createWalletPayment(method, {
        reference,
        amount,
        description: `Rua xe ${transferContentForVisit(visitId)}`,
        expiresAt,
        callbackBaseUrl: publicBaseUrl(req),
        clientIp: req.ip || "127.0.0.1",
      });
    } catch (error) {
      req.log?.warn({ err: error, method }, "Wallet payment creation failed");
      fail(res, 502, "PROVIDER_ERROR", error instanceof WalletProviderError ? error.message : "Cổng ví không phản hồi.");
      return;
    }
    await db.transaction(async (tx) => {
      await tx.update(paymentIntentsTable).set({ status: "cancelled" }).where(and(
        eq(paymentIntentsTable.machineSessionId, row.session.id),
        eq(paymentIntentsTable.status, "pending"),
      ));
      await tx.update(machineSessionsTable).set({ paymentExpiresAt: expiresAt, updatedAt: new Date() })
        .where(eq(machineSessionsTable.id, row.session.id));
      await tx.insert(paymentIntentsTable).values({
        machineSessionId: row.session.id,
        visitId,
        branchId: row.session.branchId,
        provider: method,
        providerOrderId: response.providerOrderId,
        providerRef: response.providerRef,
        amount: amount.toFixed(2),
        qrString: response.qrString,
        deeplink: response.deeplink,
        idempotencyKey,
        expiresAt,
        providerResponse: response.raw,
      }).onConflictDoNothing();
    });
  }
  const view = await deviceVisitView(device.id, visitId);
  res.status(201).json(view!.payment);
});

export function publicBaseUrl(req: Request) {
  const configured = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  return configured || `${req.protocol}://${req.get("host")}`;
}

// ----- events ---------------------------------------------------------------

type EventInput = ReturnType<typeof DevicePostEventsBody.parse>["events"][number];
type EventResult = { eventId: string; status: "accepted" | "duplicate" | "rejected"; error: string | null };

const EVENT_MESSAGES: Record<string, string> = {
  "wash.start_requested": "Khách bấm bắt đầu rửa, chờ máy chạy.",
  "wash.stop_requested": "Khách bấm rửa xong, chờ máy dừng.",
  "wash.started": "Máy bắt đầu rửa.",
  "wash.progress": "Cập nhật tiến trình rửa.",
  "wash.completed": "Máy báo rửa xong.",
  "wash.faulted": "Máy lỗi trong lượt rửa.",
  "wash.abandoned": "Khách đã trả tiền nhưng không vào vị trí rửa.",
  "machine.error": "Máy báo lỗi.",
  "machine.estop": "Nút dừng khẩn cấp được nhấn.",
  "machine.recovered": "Máy hoạt động lại bình thường.",
  "plc.offline": "Mất kết nối PLC.",
  "plc.online": "Kết nối PLC trở lại.",
  "kiosk.started": "Phần mềm kiosk khởi động.",
  "kiosk.offline_resumed": "Kiosk có mạng trở lại.",
  "kiosk.config_applied": "Kiosk áp dụng cấu hình mới.",
  "kiosk.help_requested": "Khách ở kiosk cần nhân viên hỗ trợ.",
  "visit.rated": "Khách đánh giá lượt rửa.",
  "stage.started": "Bắt đầu công đoạn.",
  "stage.completed": "Hoàn thành công đoạn.",
  "stage.paused": "Tạm dừng công đoạn.",
  "stage.resumed": "Tiếp tục công đoạn.",
  "stage.extended": "Thêm thời gian cho công đoạn.",
  "cash.inserted": "Máy nhận tiền ghi nhận tiền mặt.",
  "vehicle.exited": "Máy báo xe đã rời khoang.",
};

type Locked = NonNullable<Awaited<ReturnType<typeof lockSession>>>;

/** Event time from the kiosk (offline replay), never in the future of the server clock. */
function eventTime(occurredAt: string | Date) {
  const at = new Date(occurredAt);
  const now = Date.now();
  return Number.isNaN(at.getTime()) || at.getTime() > now ? new Date(now) : at;
}

/** Load the session's steps, run the engine, persist, and close the session when the engine says so. */
async function runSteps(
  tx: Tx,
  locked: Locked,
  run: (states: StepState[]) => EngineResult,
  deviceEventKey: string | null,
  at: Date,
) {
  const rows = await loadSteps(tx, locked.session.id, true);
  if (!rows.length) return null;
  const states = rows.map(toState);
  const result = run(states);
  if (result.error) return result;
  await persist(tx, rows, states, result, deviceEventKey);
  await applyOutcome(tx, locked, result.outcome, at);
  return result;
}

export async function beginWashing(tx: Tx, locked: Locked, at: Date, data: Record<string, unknown>, key: string | null) {
  const int = (value: unknown) => (Number.isSafeInteger(Number(value)) ? Number(value) : undefined);
  const { session, visit } = locked;
  const [updated] = await tx.update(machineSessionsTable).set({
    status: "washing",
    startedAt: at,
    programId: int(data.programId) ?? session.programId,
    optionsMask: int(data.optionsMask) ?? session.optionsMask,
    sessionSeq: int(data.sessionSeq) ?? session.sessionSeq,
    updatedAt: new Date(),
  }).where(eq(machineSessionsTable.id, session.id)).returning();
  await moveVisit(
    tx,
    visit,
    "washing",
    "machine_started",
    session.washModel === "SELF_WASH" ? "Khách bắt đầu tự rửa." : "Máy bắt đầu chương trình rửa tự động.",
  );
  const washing = { ...locked, session: updated! };
  await runSteps(tx, washing, (states) => startSession(states, at), key, at);
  return washing;
}

/** Bring timers up to date on read (timer stages and advance-after-grace only; never faults). */
async function syncSessionTimers(deviceId: number, visitId: number) {
  await db.transaction(async (tx) => {
    const locked = await lockSession(tx, deviceId, visitId);
    if (!locked || locked.session.status !== "washing") return;
    const now = new Date();
    await runSteps(tx, locked, (states) => advance(states, now, undefined, { applyTimeoutActions: false }), null, now);
  });
}

async function applyStageEvent(tx: Tx, device: Device, event: EventInput, key: string): Promise<string | null> {
  if (!event.visitId) return "VISIT_REQUIRED";
  let locked = await lockSession(tx, device.id, event.visitId);
  if (!locked) return "VISIT_NOT_FOUND";
  const data = (event.data ?? {}) as Record<string, unknown>;
  const sequenceNo = Number(data.sequenceNo);
  if (!Number.isInteger(sequenceNo) || sequenceNo < 1) return "STEP_NOT_FOUND";
  const source: StepSource = data.source === "customer" ? "customer" : "device";
  const at = eventTime(event.occurredAt);
  if (locked.session.status === "paid" && event.type === "stage.started") {
    locked = await beginWashing(tx, locked, at, data, null);
  }
  if (locked.session.status === "pending_payment") return "PAYMENT_REQUIRED";
  if (locked.session.status !== "washing") return "INVALID_TRANSITION";
  const actions: Record<string, StepAction> = {
    "stage.started": { type: "start", sequenceNo },
    "stage.completed": { type: "complete", sequenceNo },
    "stage.paused": { type: "pause", sequenceNo },
    "stage.resumed": { type: "resume", sequenceNo },
    "stage.extended": { type: "extend", sequenceNo, seconds: Number(data.seconds) || 30 },
  };
  const action = actions[event.type];
  if (!action) return null;
  const allowManualOverride = (locked.session.workflowSnapshot as { allowManualOverride?: boolean } | null)?.allowManualOverride ?? false;
  const result = await runSteps(
    tx,
    locked,
    (states) => applyAction(states, action, at, source, { allowManualOverride, now: new Date(), applyTimeoutActions: false }),
    key,
    at,
  );
  if (!result) return "STEP_NOT_FOUND";
  return result.error;
}

async function applyCashEvent(tx: Tx, device: Device, event: EventInput, key: string): Promise<string | null> {
  if (!event.visitId) return "VISIT_REQUIRED";
  const amount = Number((event.data as Record<string, unknown> | undefined)?.amount);
  if (!Number.isInteger(amount) || amount <= 0 || amount > 10_000_000) return "INVALID_AMOUNT";
  const [session] = await tx.select({ id: machineSessionsTable.id }).from(machineSessionsTable)
    .where(and(eq(machineSessionsTable.visitId, event.visitId), eq(machineSessionsTable.deviceId, device.id))).limit(1);
  if (!session) return "VISIT_NOT_FOUND";
  if (!kioskSettings(device).cash.acceptor) return "METHOD_NOT_AVAILABLE";
  const noteId = (event.data as Record<string, unknown> | undefined)?.noteId;
  const outcome = await applyCashInserted(tx, {
    visitId: event.visitId,
    amount,
    key,
    noteId: typeof noteId === "string" ? noteId.slice(0, 80) : null,
  });
  return outcome ? null : "VISIT_NOT_FOUND";
}

/** The machine finished its program (or staff confirm it did): every remaining stage is done by the device. */
export async function completeWash(tx: Tx, locked: Locked, at: Date, data: Record<string, unknown> = {}, key: string | null = null) {
  const { session } = locked;
  const counters = (data.counters as Record<string, unknown> | undefined) ?? null;
  const washing = session.status === "paid" ? await beginWashing(tx, locked, at, data, null) : locked;
  const result = await runSteps(tx, washing, (states) => applyAction(states, { type: "finish_all" }, at, "device", { applyTimeoutActions: false }), key, at);
  const [fresh] = await tx.select().from(machineSessionsTable).where(eq(machineSessionsTable.id, session.id));
  if (fresh?.status === "washing" || !result) {
    await finishSession(tx, { ...washing, session: fresh ?? washing.session }, "completed", { at, counters });
  } else if (counters) {
    await tx.update(machineSessionsTable).set({ counters }).where(eq(machineSessionsTable.id, session.id));
  }
}

async function applyWashEvent(tx: Tx, device: Device, event: EventInput, key: string | null = null): Promise<string | null> {
  if (!event.visitId) return "VISIT_REQUIRED";
  const locked = await lockSession(tx, device.id, event.visitId);
  if (!locked) return "VISIT_NOT_FOUND";
  const { session } = locked;
  const data = (event.data ?? {}) as Record<string, unknown>;
  const int = (value: unknown) => (Number.isSafeInteger(Number(value)) ? Number(value) : undefined);
  const at = eventTime(event.occurredAt);
  switch (event.type) {
    case "wash.started": {
      if (session.status === "washing") return null;
      if (session.status !== "paid") return session.status === "pending_payment" ? "PAYMENT_REQUIRED" : "INVALID_TRANSITION";
      await beginWashing(tx, locked, at, data, key);
      return null;
    }
    case "wash.progress": {
      if (session.status !== "washing") return null;
      await tx.update(machineSessionsTable).set({
        lastStep: data.step == null ? session.lastStep : String(data.step).slice(0, 80),
        remainingSeconds: int(data.remainingSeconds) ?? session.remainingSeconds,
        updatedAt: new Date(),
      }).where(eq(machineSessionsTable.id, session.id));
      return null;
    }
    case "wash.completed": {
      if (session.status === "completed") return null;
      if (session.status !== "washing" && session.status !== "paid") return "INVALID_TRANSITION";
      await completeWash(tx, locked, at, data, key);
      return null;
    }
    case "wash.faulted":
    case "wash.abandoned": {
      const outcome = event.type === "wash.faulted" ? "faulted" : "abandoned";
      if (session.status === outcome) return null;
      if (session.status !== "washing" && session.status !== "paid") return "INVALID_TRANSITION";
      await finishSession(tx, locked, outcome, {
        at,
        errorCode: event.errorCode ?? null,
        message: event.message ?? outcome,
        counters: (data.counters as Record<string, unknown> | undefined) ?? null,
      });
      return null;
    }
    default:
      return null;
  }
}

async function applyRating(tx: Tx, device: Device, event: EventInput): Promise<string | null> {
  if (!event.visitId) return "VISIT_REQUIRED";
  const stars = Number((event.data as Record<string, unknown> | undefined)?.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return "INVALID_RATING";
  const [session] = await tx.select().from(machineSessionsTable)
    .where(and(eq(machineSessionsTable.visitId, event.visitId), ownedBy(device.id))).for("update");
  if (!session) return "VISIT_NOT_FOUND";
  await tx.update(machineSessionsTable).set({ rating: stars, ratedAt: eventTime(event.occurredAt), updatedAt: new Date() })
    .where(eq(machineSessionsTable.id, session.id));
  await tx.insert(washVisitEventsTable).values({
    visitId: session.visitId,
    eventType: "customer_rating",
    message: `Khách đánh giá ${stars}/5 sao tại kiosk.`,
    actorId: SYSTEM_ACTOR,
  });
  return null;
}

/**
 * Machine reports the bay empty after a finished wash. wash.completed already closed the visit and
 * stamped exitedAt with the completion time; the real leave time replaces it only when later, so an
 * earlier record is never moved back. The visit status does not change.
 */
async function applyVehicleExit(tx: Tx, device: Device, event: EventInput): Promise<string | null> {
  if (!event.visitId) return "VISIT_REQUIRED";
  const [session] = await tx.select({ visitId: machineSessionsTable.visitId }).from(machineSessionsTable)
    .where(and(eq(machineSessionsTable.visitId, event.visitId), eq(machineSessionsTable.deviceId, device.id))).limit(1);
  if (!session) return "VISIT_NOT_FOUND";
  const [visit] = await tx.select().from(washVisitsTable).where(eq(washVisitsTable.id, session.visitId)).for("update");
  if (!visit) return "VISIT_NOT_FOUND";
  if (visit.status !== "exited") return "VISIT_NOT_FINISHED";
  const at = eventTime(event.occurredAt);
  if (!visit.exitedAt || at > visit.exitedAt) {
    await tx.update(washVisitsTable).set({ exitedAt: at, updatedAt: new Date() }).where(eq(washVisitsTable.id, visit.id));
  }
  const waited = Number((event.data as Record<string, unknown> | undefined)?.waitedSeconds);
  const time = at.toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
  await tx.insert(washVisitEventsTable).values({
    visitId: visit.id,
    eventType: "machine_exit",
    message: `Máy ghi nhận xe rời khoang lúc ${time}${Number.isFinite(waited) && waited >= 0 ? ` (chờ ${Math.round(waited)} giây sau khi rửa xong)` : ""}.`,
    actorId: SYSTEM_ACTOR,
    createdAt: at,
  });
  return null;
}

deviceRouter.post("/events", async (req, res): Promise<void> => {
  const parsed = DevicePostEventsBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", parsed.error.message);
    return;
  }
  const device = currentDevice(res);
  const results: EventResult[] = [];
  for (const event of parsed.data.events) {
    const result = await db.transaction(async (tx): Promise<EventResult> => {
      const key = `device:${device.id}:${event.eventId}`;
      const severity = event.severity ?? (event.type === "machine.estop" ? "critical" : event.type.endsWith("error") || event.type === "wash.faulted" ? "error" : "info");
      const [inserted] = await tx.insert(deviceEventsTable).values({
        deviceId: device.id,
        branchId: device.branchId,
        eventType: event.type,
        severity,
        message: (event.message?.trim() || EVENT_MESSAGES[event.type] || event.type).slice(0, 500),
        details: { ...(event.data ?? {}), visitId: event.visitId ?? null, errorCode: event.errorCode ?? null, occurredAt: event.occurredAt },
        source: "device",
        idempotencyKey: key,
      }).onConflictDoNothing().returning({ id: deviceEventsTable.id });
      let recordId = inserted?.id;
      if (!recordId) {
        // Already applied: nothing to do. Refused before (e.g. started before the money arrived): try it again.
        const [earlier] = await tx.select({ id: deviceEventsTable.id, details: deviceEventsTable.details }).from(deviceEventsTable)
          .where(eq(deviceEventsTable.idempotencyKey, key)).for("update");
        if (!earlier?.details?.rejected) return { eventId: event.eventId, status: "duplicate", error: null };
        recordId = earlier.id;
        await tx.update(deviceEventsTable).set({ details: sql`${deviceEventsTable.details} - 'rejected'` }).where(eq(deviceEventsTable.id, recordId));
      }
      if (event.type.startsWith("wash.") || event.type.startsWith("stage.") || event.type === "visit.rated" || event.type === "cash.inserted" || event.type === "vehicle.exited") {
        const error = event.type === "visit.rated"
          ? await applyRating(tx, device, event)
          : event.type === "vehicle.exited"
            ? await applyVehicleExit(tx, device, event)
          : event.type.startsWith("stage.")
            ? await applyStageEvent(tx, device, event, key)
            : event.type === "cash.inserted"
              ? await applyCashEvent(tx, device, event, key)
              : await applyWashEvent(tx, device, event, key);
        if (error) {
          await tx.update(deviceEventsTable).set({
            details: sql`${deviceEventsTable.details} || ${JSON.stringify({ rejected: error })}::jsonb`,
          }).where(eq(deviceEventsTable.id, recordId));
          return { eventId: event.eventId, status: "rejected", error };
        }
      }
      const statusByEvent: Record<string, string> = {
        "machine.error": "error",
        "machine.estop": "error",
        "plc.offline": "error",
        "machine.recovered": "online",
        "plc.online": "online",
      };
      const nextStatus = statusByEvent[event.type];
      if (nextStatus) {
        await tx.update(devicesTable).set({ status: nextStatus, lastOnline: new Date() }).where(eq(devicesTable.id, device.id));
      }
      return { eventId: event.eventId, status: "accepted", error: null };
    });
    results.push(result);
  }
  // A shared bay may be free now: call the next car at once instead of waiting for the next read.
  const queueAt = bayQueueSettings(device).sharedQueue ? await deviceLocationId(device) : null;
  if (queueAt) await moveQueue(queueAt);
  res.json({ results });
});

async function deviceLocationId(device: Device) {
  const [bay] = await db.select({ id: locationBaysTable.locationId }).from(locationBaysTable).where(eq(locationBaysTable.machineId, device.id)).limit(1);
  if (bay) return bay.id;
  const [location] = await db.select({ id: locationsTable.id }).from(locationsTable).where(eq(locationsTable.legacyBranchId, device.branchId)).limit(1);
  return location?.id ?? null;
}

/** Shared queue of the station, for the calling board and for bay machines (`current` is the car this machine must wash). */
deviceRouter.get("/queue", async (_req, res): Promise<void> => {
  const device = currentDevice(res);
  const locationId = await deviceLocationId(device);
  if (!locationId) {
    fail(res, 409, "NO_LOCATION", "Thiết bị chưa gắn với trạm nào.");
    return;
  }
  await moveQueue(locationId);
  const [location] = await db.select({ name: locationsTable.locationName }).from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
  const [bay] = await db.select({ id: locationBaysTable.id }).from(locationBaysTable).where(eq(locationBaysTable.machineId, device.id)).limit(1);
  const { serverTime, entries, bays } = await stationQueue(locationId);
  const view = entries.map(({ sessionId: _session, kioskDeviceId: _kiosk, bayId: _bay, ...entry }) => entry);
  const current = bay ? entries.findIndex((entry) => entry.bayId === bay.id) : -1;
  res.json({ serverTime, stationName: location?.name ?? "", entries: view, bays: bays.map(({ id: _id, ...item }) => item), current: view[current] ?? null });
});

const BAY_LAST_MS = 2 * 60 * 1000;

/** One bay, for its machine controller and the screen over its door. Same answer for single-kiosk and shared-queue stations. */
deviceRouter.get("/bay", async (req, res): Promise<void> => {
  const device = currentDevice(res);
  const locationId = await deviceLocationId(device);
  if (!locationId) {
    fail(res, 409, "NO_LOCATION", "Thiết bị chưa gắn với trạm nào.");
    return;
  }
  await moveQueue(locationId);
  const rows = await db.select({ bay: locationBaysTable, station: locationsTable.locationName, machine: devicesTable }).from(locationBaysTable)
    .innerJoin(locationsTable, eq(locationsTable.id, locationBaysTable.locationId))
    .leftJoin(devicesTable, eq(devicesTable.id, locationBaysTable.machineId))
    .where(eq(locationBaysTable.locationId, locationId))
    .orderBy(asc(locationBaysTable.bayCode));
  const code = typeof req.query.bay === "string" ? req.query.bay : "";
  const row = code ? rows.find((item) => item.bay.bayCode === code) : rows.find((item) => item.bay.machineId === device.id) ?? (rows.length === 1 ? rows[0] : undefined);
  const list = rows.map((item) => ({ code: item.bay.bayCode, name: item.bay.bayName }));
  if (!row) {
    res.status(404).json({ code: "NO_BAY", error: "Chưa chọn khoang rửa cho màn hình này.", bays: list });
    return;
  }
  const { bay, machine } = row;
  // A single-kiosk session belongs to the device of the bay; a shared one carries the bay it was called to.
  const mine = machine
    ? or(eq(machineSessionsTable.bayId, bay.id), and(eq(machineSessionsTable.deviceId, machine.id), isNull(machineSessionsTable.kioskDeviceId)))
    : eq(machineSessionsTable.bayId, bay.id);
  const read = (where: SQL | undefined) => db.select({ session: machineSessionsTable, visit: washVisitsTable }).from(machineSessionsTable)
    .innerJoin(washVisitsTable, eq(washVisitsTable.id, machineSessionsTable.visitId))
    .where(and(eq(machineSessionsTable.locationId, locationId), mine, where));
  const [[open], [ended]] = await Promise.all([
    read(and(inArray(machineSessionsTable.status, ["paid", "washing"]), notInArray(washVisitsTable.status, ["exited", "handed"]))).orderBy(desc(machineSessionsTable.createdAt)).limit(1),
    read(and(inArray(machineSessionsTable.status, ["completed", "faulted"]), gt(machineSessionsTable.endedAt, new Date(Date.now() - BAY_LAST_MS)))).orderBy(desc(machineSessionsTable.endedAt)).limit(1),
  ]);
  type Visit = typeof washVisitsTable.$inferSelect;
  const now = new Date();
  const plate = (visit: Visit) => visit.plateNumber.startsWith("KIOSK-") ? null : visit.detectedPlate ?? visit.plateNumber;
  const ticket = (session: MachineSession, visit: Visit) => ticketLabel(visit.vehicleType, session.ticketNo) || null;
  const asked = open && machine
    ? await db.select({ type: deviceEventsTable.eventType, at: max(deviceEventsTable.createdAt) }).from(deviceEventsTable)
      .where(and(
        eq(deviceEventsTable.deviceId, machine.id),
        inArray(deviceEventsTable.eventType, ["wash.start_requested", "wash.stop_requested"]),
        gt(deviceEventsTable.createdAt, open.session.createdAt),
        sql`${deviceEventsTable.details}->>'visitId' = ${String(open.session.visitId)}`,
      )).groupBy(deviceEventsTable.eventType)
    : [];
  const askedAt = (type: string) => asked.find((item) => item.type === type)?.at?.toISOString() ?? null;
  const linked = machine ? kioskSettings(machine).machineLink : false;
  const stopped = bay.status !== "active" || !machine || ["error", "maintenance"].includes(machine.status)
    || (linked ? linkedMachineStatus(machine) !== "online" : (await silentDevices(db, [machine])).has(machine.id));
  const state = open?.session.status === "washing" ? "washing" as const : "called" as const;
  res.json({
    serverTime: now.toISOString(),
    stationName: row.station,
    bay: { code: bay.bayCode, name: bay.bayName, washModel: await bayWashModel(db, bay), status: stopped ? "stopped" : open ? state : "free" },
    bays: list,
    current: open ? {
      visitId: open.session.visitId,
      code: transferContentForVisit(open.session.visitId),
      ticket: ticket(open.session, open.visit),
      plateNumber: plate(open.visit),
      vehicleType: open.visit.vehicleType,
      state,
      packageId: open.session.serviceCode,
      programId: open.session.programId,
      optionsMask: open.session.optionsMask,
      calledAt: (open.session.calledAt ?? open.session.paidAt)?.toISOString() ?? null,
      startRequestedAt: askedAt("wash.start_requested"),
      stopRequestedAt: askedAt("wash.stop_requested"),
      startedAt: open.session.startedAt?.toISOString() ?? null,
      plannedSeconds: open.session.plannedSeconds,
      remainingSeconds: remainingOf(open.session, now),
    } : null,
    last: ended ? {
      plateNumber: plate(ended.visit),
      ticket: ticket(ended.session, ended.visit),
      outcome: ended.session.status as "completed" | "faulted",
      endedAt: ended.session.endedAt!.toISOString(),
    } : null,
  });
});

// ----- commands -------------------------------------------------------------

export function commandView(command: MachineCommand) {
  return {
    id: command.id,
    deviceId: command.deviceId,
    type: command.commandType,
    payload: command.payload,
    status: command.status,
    message: command.message,
    createdAt: command.createdAt.toISOString(),
    expiresAt: command.expiresAt.toISOString(),
    sentAt: command.sentAt?.toISOString() ?? null,
    acknowledgedAt: command.acknowledgedAt?.toISOString() ?? null,
    completedAt: command.completedAt?.toISOString() ?? null,
  };
}

deviceRouter.get("/commands", async (_req, res): Promise<void> => {
  const device = currentDevice(res);
  const commands = await db.transaction(async (tx) => {
    await tx.update(machineCommandsTable).set({ status: "expired" }).where(and(
      eq(machineCommandsTable.deviceId, device.id),
      inArray(machineCommandsTable.status, ["queued", "sent"]),
      lt(machineCommandsTable.expiresAt, new Date()),
    ));
    const rows = await tx.select().from(machineCommandsTable).where(and(
      eq(machineCommandsTable.deviceId, device.id),
      inArray(machineCommandsTable.status, ["queued", "sent"]),
    )).orderBy(asc(machineCommandsTable.createdAt)).limit(20).for("update");
    const now = new Date();
    const queuedIds = rows.filter((row) => row.status === "queued").map((row) => row.id);
    if (queuedIds.length) {
      await tx.update(machineCommandsTable).set({ status: "sent", sentAt: now }).where(inArray(machineCommandsTable.id, queuedIds));
    }
    return rows.map((row) => row.status === "queued" ? { ...row, status: "sent", sentAt: now } : row);
  });
  res.json({ commands: commands.map(commandView) });
});

const ACK_TRANSITIONS: Record<string, string[]> = {
  queued: ["acknowledged", "verified", "failed", "rejected"],
  sent: ["acknowledged", "verified", "failed", "rejected"],
  acknowledged: ["verified", "failed"],
};

deviceRouter.post("/commands/:commandId/ack", async (req, res): Promise<void> => {
  const parsed = DeviceAckCommandBody.safeParse(req.body);
  const commandId = req.params.commandId;
  if (!parsed.success || !/^[0-9a-f-]{36}$/i.test(commandId ?? "")) {
    fail(res, 400, "INVALID_BODY", "Xác nhận lệnh không hợp lệ.");
    return;
  }
  const device = currentDevice(res);
  const result = await db.transaction(async (tx) => {
    const [command] = await tx.select().from(machineCommandsTable)
      .where(and(eq(machineCommandsTable.id, commandId!), eq(machineCommandsTable.deviceId, device.id))).for("update");
    if (!command) return { error: "not_found" as const };
    if (command.status === parsed.data.status) return { command };
    if (!ACK_TRANSITIONS[command.status]?.includes(parsed.data.status)) return { error: "invalid" as const };
    const now = new Date();
    const [updated] = await tx.update(machineCommandsTable).set({
      status: parsed.data.status,
      message: parsed.data.message ?? command.message,
      result: (parsed.data.result as Record<string, unknown> | undefined) ?? command.result,
      acknowledgedAt: command.acknowledgedAt ?? now,
      completedAt: parsed.data.status === "acknowledged" ? null : now,
    }).where(eq(machineCommandsTable.id, command.id)).returning();
    return { command: updated! };
  });
  if ("error" in result) {
    if (result.error === "not_found") fail(res, 404, "NOT_FOUND", "Không tìm thấy lệnh.");
    else fail(res, 409, "INVALID_TRANSITION", "Không thể chuyển trạng thái lệnh.");
    return;
  }
  res.json(commandView(result.command));
});

router.use("/device", deviceRouter);

// ---------------------------------------------------------------------------
// The customer's own page for one wash, opened from the QR code the kiosk shows after ordering. No sign-in: the random
// session id is the key, so the page shows nothing about the owner (no name, no phone) and can change nothing.
// ---------------------------------------------------------------------------

const TRACK_DAYS = 90;

function trackPhase(session: MachineSession, queueState: string | undefined) {
  if (session.status === "queued") return queueState === "held" ? "held" as const : "waiting" as const;
  if (session.status === "paid") return "called" as const;
  if (session.status === "washing") return "washing" as const;
  if (session.status === "completed") return "done" as const;
  if (["faulted", "abandoned"].includes(session.status)) return "problem" as const;
  return session.status === "cancelled" ? "cancelled" as const : "unpaid" as const;
}

router.get("/public/washes/:trackId", async (req, res): Promise<void> => {
  const trackId = req.params.trackId ?? "";
  const find = async () => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(trackId)
    ? (await db.select({ session: machineSessionsTable, visit: washVisitsTable, order: washOrdersTable, location: locationsTable, bayName: locationBaysTable.bayName })
      .from(machineSessionsTable)
      .innerJoin(washVisitsTable, eq(washVisitsTable.id, machineSessionsTable.visitId))
      .innerJoin(washOrdersTable, eq(washOrdersTable.id, machineSessionsTable.orderId))
      .innerJoin(locationsTable, eq(locationsTable.id, machineSessionsTable.locationId))
      .leftJoin(locationBaysTable, eq(locationBaysTable.id, machineSessionsTable.bayId))
      .where(and(eq(machineSessionsTable.id, trackId), gt(machineSessionsTable.createdAt, new Date(Date.now() - TRACK_DAYS * 86_400_000))))
      .limit(1))[0]
    : undefined;
  let row = await find();
  if (row?.session.kioskDeviceId && ["queued", "paid"].includes(row.session.status)) {
    await moveQueue(row.session.locationId);
    row = await find();
  }
  if (!row) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy lượt rửa này.");
    return;
  }
  const { session, visit, order, location } = row;
  const [queue, steps, credits] = await Promise.all([
    queueView(session),
    loadSteps(db, session.id),
    db.select({ amount: kioskCreditsTable.amount, reason: kioskCreditsTable.reason, status: kioskCreditsTable.status })
      .from(kioskCreditsTable).where(and(eq(kioskCreditsTable.visitId, visit.id), ne(kioskCreditsTable.status, "void"))).orderBy(asc(kioskCreditsTable.createdAt)),
  ]);
  const now = new Date();
  const phase = trackPhase(session, queue?.state);
  res.json({
    serverTime: now.toISOString(),
    code: transferContentForVisit(visit.id),
    phase,
    station: { name: location.locationName, hotline: location.contactPhone || null },
    plateNumber: visit.plateNumber.startsWith("KIOSK-") ? null : visit.detectedPlate ?? visit.plateNumber,
    vehicleType: visit.vehicleType,
    washMode: visit.washMode === "self" ? "self" : "automatic",
    packageName: order.services[0]?.name ?? null,
    amount: Math.round(Number(order.totalAmount)),
    paidAt: session.paidAt?.toISOString() ?? null,
    paidMethod: session.paidMethod,
    ticket: queue?.ticket ?? null,
    position: phase === "waiting" ? queue?.position ?? null : null,
    etaMinutes: phase === "waiting" ? queue?.etaMinutes ?? null : null,
    bayName: ["called", "washing", "done", "problem"].includes(phase) ? row.bayName : null,
    /** Only a car called from the shared queue can lose its turn. */
    callEndsAt: phase === "called" && session.kioskDeviceId && session.calledAt ? new Date(session.calledAt.getTime() + CALL_TIMEOUT_MS).toISOString() : null,
    lastCall: phase === "called" && session.missedCalls >= MAX_MISSED_CALLS - 1,
    startedAt: session.startedAt?.toISOString() ?? null,
    plannedSeconds: session.plannedSeconds,
    remainingSeconds: remainingOf(session, now),
    endedAt: session.endedAt?.toISOString() ?? null,
    currentStep: currentStepNo(steps),
    steps: stepViews(steps, now).map((step) => ({ no: step.sequenceNo, name: step.stageName })),
    credits: credits.map((credit) => ({ ...credit, amount: Math.round(Number(credit.amount)) })),
  });
});

// ---------------------------------------------------------------------------
// Bank balance-change webhooks (public; authenticated by gateway secret)
// ---------------------------------------------------------------------------

router.post("/payment-webhooks/:provider", async (req, res): Promise<void> => {
  const provider = req.params.provider ?? "";
  if (!isBankProvider(provider)) {
    fail(res, 404, "UNKNOWN_PROVIDER", "Cổng không được hỗ trợ.");
    return;
  }
  const secrets = webhookSecretsFromEnv();
  if (!providerConfigured(provider, secrets)) {
    fail(res, 503, "PROVIDER_NOT_CONFIGURED", "Cổng báo số dư chưa được cấu hình trên máy chủ.");
    return;
  }
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody?.toString("utf8");
  if (!verifyWebhook(provider, { headers: req.headers, body: req.body, rawBody }, secrets)) {
    req.log?.warn({ provider }, "Rejected payment webhook with invalid credentials");
    fail(res, 401, "INVALID_SIGNATURE", "Sai khóa hoặc chữ ký.");
    return;
  }
  const transfers = parseWebhook(provider, req.body);
  if (!transfers) {
    fail(res, 400, "INVALID_BODY", "Không đọc được dữ liệu giao dịch.");
    return;
  }
  let processed = 0;
  for (const transfer of transfers) {
    await db.transaction(async (tx) => {
      const [event] = await tx.insert(paymentWebhookEventsTable).values({
        provider,
        providerTransactionId: transfer.providerTransactionId,
        accountNumber: transfer.accountNumber,
        amount: transfer.amount.toFixed(2),
        content: transfer.content.slice(0, 1000),
        transferredAt: transfer.transferredAt,
        direction: transfer.direction,
        matchStatus: "received",
        rawPayload: transfer.raw,
      }).onConflictDoNothing().returning({ id: paymentWebhookEventsTable.id });
      if (!event) return; // already processed (gateway retry)
      processed += 1;
      if (transfer.direction !== "in" || transfer.amount <= 0) {
        await tx.update(paymentWebhookEventsTable).set({ matchStatus: "ignored", note: "Giao dịch tiền ra hoặc số tiền không hợp lệ." })
          .where(eq(paymentWebhookEventsTable.id, event.id));
        return;
      }
      const outcome = await applyIncomingPayment(tx, {
        visitId: visitIdFromTransferContent(transfer.content),
        amount: transfer.amount,
        method: "vietqr",
        confirmedBy: "webhook",
        reference: `${provider}:${transfer.providerTransactionId}`,
        idempotencyKey: `bank:${provider}:${transfer.providerTransactionId}`,
        accountNumber: transfer.accountNumber,
        webhookEventId: event.id,
      });
      await tx.update(paymentWebhookEventsTable).set({
        matchStatus: outcome.matchStatus,
        note: outcome.note,
        visitId: outcome.visitId,
        branchId: outcome.branchId,
        branchTransactionId: outcome.branchTransactionId,
      }).where(eq(paymentWebhookEventsTable.id, event.id));
    });
  }
  res.status(200).json({ success: true, processed });
});

// ---------------------------------------------------------------------------
// Wallet callbacks: MoMo IPN (POST), ZaloPay callback (POST), VNPay IPN (GET)
// ---------------------------------------------------------------------------

type WalletAck = { status: number; body?: Record<string, unknown> };

function walletAck(provider: WalletProvider, kind: "ok" | "bad_signature" | "not_found" | "amount" | "duplicate" | "error"): WalletAck {
  if (provider === "momo") return { status: kind === "bad_signature" ? 400 : 204 };
  if (provider === "zalopay") {
    return kind === "bad_signature"
      ? { status: 200, body: { return_code: -1, return_message: "mac not equal" } }
      : kind === "error"
        ? { status: 200, body: { return_code: 0, return_message: "retry" } }
        : { status: 200, body: { return_code: 1, return_message: "success" } };
  }
  const codes = {
    ok: ["00", "Confirm Success"],
    duplicate: ["02", "Order already confirmed"],
    not_found: ["01", "Order not found"],
    amount: ["04", "Invalid amount"],
    bad_signature: ["97", "Invalid signature"],
    error: ["99", "Unknown error"],
  } as const;
  return { status: 200, body: { RspCode: codes[kind][0], Message: codes[kind][1] } };
}

async function handleWalletCallback(req: Request, res: Response, payload: Record<string, unknown>) {
  const provider = String(req.params.provider ?? "");
  if (!isWalletProvider(provider)) {
    fail(res, 404, "UNKNOWN_PROVIDER", "Cổng không được hỗ trợ.");
    return;
  }
  const send = (ack: WalletAck) => (ack.body ? res.status(ack.status).json(ack.body) : res.status(ack.status).end());
  const callback = parseWalletCallback(provider, payload);
  if (!callback) {
    req.log?.warn({ provider }, "Rejected wallet callback with invalid signature");
    send(walletAck(provider, "bad_signature"));
    return;
  }
  const [intent] = await db.select().from(paymentIntentsTable).where(and(
    eq(paymentIntentsTable.provider, provider),
    eq(paymentIntentsTable.providerOrderId, callback.providerOrderId),
  )).limit(1);
  if (!intent) {
    send(walletAck(provider, "not_found"));
    return;
  }
  if (Math.round(callback.amount) !== Math.round(Number(intent.amount))) {
    send(walletAck(provider, "amount"));
    return;
  }
  try {
    const kind = await db.transaction(async (tx) => {
      const [event] = await tx.insert(paymentWebhookEventsTable).values({
        provider,
        providerTransactionId: `${callback.providerOrderId}:${callback.providerTransactionId}:${callback.success ? "ok" : "fail"}`,
        amount: callback.amount.toFixed(2),
        content: callback.providerOrderId,
        direction: "in",
        matchStatus: "received",
        visitId: intent.visitId,
        branchId: intent.branchId,
        rawPayload: callback.raw,
      }).onConflictDoNothing().returning({ id: paymentWebhookEventsTable.id });
      if (!event) return "duplicate" as const;
      if (!callback.success) {
        await tx.update(paymentIntentsTable).set({ status: "failed" })
          .where(and(eq(paymentIntentsTable.id, intent.id), eq(paymentIntentsTable.status, "pending")));
        await tx.update(paymentWebhookEventsTable).set({ matchStatus: "ignored", note: "Ví báo giao dịch không thành công." })
          .where(eq(paymentWebhookEventsTable.id, event.id));
        return "ok" as const;
      }
      const outcome = await applyIncomingPayment(tx, {
        visitId: intent.visitId,
        amount: callback.amount,
        method: provider,
        confirmedBy: provider,
        reference: `${provider}:${callback.providerTransactionId}`,
        idempotencyKey: `wallet:${provider}:${callback.providerOrderId}`,
        webhookEventId: event.id,
        paymentIntentId: intent.id,
      });
      await tx.update(paymentWebhookEventsTable).set({
        matchStatus: outcome.matchStatus,
        note: outcome.note,
        branchTransactionId: outcome.branchTransactionId,
      }).where(eq(paymentWebhookEventsTable.id, event.id));
      return "ok" as const;
    });
    send(walletAck(provider, kind));
  } catch (error) {
    req.log?.error({ err: error, provider }, "Wallet callback processing failed");
    send(walletAck(provider, "error"));
  }
}

router.post("/payment-callbacks/:provider", (req, res) => handleWalletCallback(req, res, (req.body ?? {}) as Record<string, unknown>));
router.get("/payment-callbacks/:provider", (req, res) => handleWalletCallback(req, res, req.query as Record<string, unknown>));

export default router;
