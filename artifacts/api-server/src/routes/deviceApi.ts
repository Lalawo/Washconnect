import { createHash, randomBytes } from "node:crypto";
import { Router, type IRouter, type NextFunction, type Request, type Response } from "express";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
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
  deviceRequirementAssignmentsTable,
  locationLanesTable,
  stationResourceItemsTable,
  locationsTable,
  machineCommandsTable,
  machineSessionsTable,
  paymentIntentsTable,
  paymentWebhookEventsTable,
  membershipsTable,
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
  CreateDeviceRecognitionImageBody,
  DeviceAnprEventBody,
  PostDeviceClassificationBody,
  DeviceAnprLatestQueryParams,
  DeviceVehicleLookupQueryParams,
  DeviceCancelVisitBody,
  DeviceCreatePaymentIntentBody,
  DeviceCreateVisitBody,
  DeviceQuoteBody,
  DeviceHeartbeatBody,
  DevicePostEventsBody,
  DeviceReportStationStatusBody,
  DeviceTakeStationCommandsBody,
  DeviceReportConnectionTestsBody,
} from "@workspace/api-zod";
import { bankLabel, readBankQr, transferContentForVisit, vietQrImageUrl, vietQrPayload, type BankQrConfig } from "../lib/bankQr";
import { parseDeviceToken, secretMatches } from "../lib/deviceTokens";
import { decryptDeviceSecret } from "../lib/deviceSecrets";
import { applyStatusReports, gatewayDevices, simulatorEnabled, takeStationCommands } from "../lib/deviceGateway";
import { deliverRelease, recordSync } from "../lib/configReleases";
import { gatewayStation, recordConnectionTest, stationResources } from "../lib/stationResources";
import { siteCanOperate } from "../lib/siteLaunchApproval";
import { syncSiteOperationServices } from "../lib/siteOperationServices";
import { closedServicesByBay } from "../lib/stationServices";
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
  closeIfVisitEnded,
  dispatchStation,
  lockSessionById,
  lockSessionRows,
  queueRules,
  sharedBays,
  stationQueue,
  VEHICLE_TYPES,
  type SharedBay,
  isKiosk,
} from "../lib/stationQueue";
import { getSystemSetting } from "../lib/systemSettings";
import { findDiscount, PROMOTION_ERRORS, recordRedemption, type Discount, type PromotionError } from "../lib/promotions";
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

import {
  activeVehicleType, classificationOfRead, classificationView, confirmClassification, IMAGE_PATH, linkWaitingClassification, recordClassification, settledType, vehicleTypesByCode,
} from "../lib/vehicleRecognition";
import { siteDocumentStorage } from "../lib/siteDocumentStorage";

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
  res.locals.simulated = req.header("x-device-simulated") === "true";
  if (res.locals.simulated && !simulatorEnabled()) {
    fail(res, 403, "SIMULATOR_DISABLED", "Máy chủ này không nhận dữ liệu từ thiết bị mô phỏng.");
    return;
  }
  // A station gateway may speak for a device that is paired in its station, for example a camera without its own key.
  const behalf = Number(req.header("x-device-id"));
  if (req.header("x-device-id") !== undefined && behalf !== row.device.id) {
    const locationId = await gatewayStation(db, row.device.id);
    const found = locationId ? (await gatewayDevices(db, locationId)).find((item) => item.device.id === behalf) : undefined;
    if (!found) {
      fail(res, 403, "NOT_A_GATEWAY", "Thiết bị này không được gửi thay cho thiết bị đó.");
      return;
    }
    res.locals.device = found.device;
  } else res.locals.device = row.device;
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
  /** Text and timing of the customer screen. */
  screen: { welcome: string; notice: string; idleSeconds: number };
  /** Payment methods the station switched off at this kiosk. */
  disabledMethods: string[];
  /** Station rule: vehicle types a package is sold for. Packages not listed are sold for every type they have a price for. */
  packageVehicleTypes: Record<string, unknown>;
};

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
  const screen = (kiosk.screen && typeof kiosk.screen === "object" ? kiosk.screen : {}) as Record<string, unknown>;
  const idle = Number(screen.idleSeconds);
  const disabledMethods = Array.isArray(kiosk.disabledMethods) ? kiosk.disabledMethods.map(String) : [];
  const cashOn = !disabledMethods.includes("cash");
  return {
    vehicleTypes: vehicleTypes.length ? vehicleTypes : ["car"],
    packages: kiosk.packages && typeof kiosk.packages === "object"
      ? kiosk.packages as KioskSettings["packages"]
      : null,
    options,
    qrExpiresSeconds: Number.isInteger(seconds) && seconds >= 60 && seconds <= 900 ? seconds : DEFAULT_QR_SECONDS,
    salesPaused: config.salesPaused === true,
    cash: {
      staff: cashOn && (kiosk.cash as { staff?: unknown } | undefined)?.staff === true,
      acceptor: cashOn && (kiosk.cash as { acceptor?: unknown } | undefined)?.acceptor === true,
    },
    washModel: kiosk.washModel,
    ownerInfo: kiosk.ownerInfo === "off" || kiosk.ownerInfo === "optional" ? kiosk.ownerInfo : "required",
    shared: kiosk.mode === "shared",
    screen: {
      welcome: typeof screen.welcome === "string" ? screen.welcome.slice(0, 80) : "",
      notice: typeof screen.notice === "string" ? screen.notice.slice(0, 160) : "",
      idleSeconds: Number.isInteger(idle) && idle >= 30 && idle <= 300 ? idle : 90,
    },
    disabledMethods,
    packageVehicleTypes: kiosk.packageVehicleTypes && typeof kiosk.packageVehicleTypes === "object" ? kiosk.packageVehicleTypes as Record<string, unknown> : {},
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

type VehiclePrice = { vehicleTypeCode: string; price: number };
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
  options: Array<{ code: string; name: string; price: number; bit: number; vehiclePrices?: VehiclePrice[] }>;
  /** Prices per exact vehicle type; empty when the package has one price for the class. */
  vehiclePrices: VehiclePrice[];
  workflowCode: string | null;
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

function vehiclePrices(service: typeof washServicesTable.$inferSelect, vehicleType: VehicleType, mode: "self" | "automatic"): VehiclePrice[] {
  return service.pricingRules.flatMap((rule) => rule.mode === mode && rule.vehicleType === vehicleType && rule.vehicleTypeCode
    ? [{ vehicleTypeCode: rule.vehicleTypeCode, price: Math.round(rule.price) }] : []);
}

/** What one vehicle pays, or null when this package or option is not sold for its type. */
const priceOf = (item: { price: number; vehiclePrices?: VehiclePrice[] }, vehicleTypeCode: string | null) =>
  vehicleTypeCode && item.vehiclePrices?.length ? item.vehiclePrices.find((row) => row.vehicleTypeCode === vehicleTypeCode)?.price ?? null : item.price;

export async function loadCatalog(branchId: number, settings: KioskSettings, mode: "self" | "automatic"): Promise<DevicePackage[]> {
  await syncSiteOperationServices(branchId).catch(() => undefined);
  const services = await db.select().from(washServicesTable)
    .where(and(
      or(isNull(washServicesTable.branchId), eq(washServicesTable.branchId, branchId)),
      eq(washServicesTable.isActive, true),
      sql`'kiosk' = any(${washServicesTable.salesChannels})`,
    ))
    .orderBy(asc(washServicesTable.sortOrder), asc(washServicesTable.code));
  const byCode = new Map<string, typeof services[number]>();
  for (const service of services) {
    const existing = byCode.get(service.code);
    if (!existing || (existing.branchId !== branchId && service.branchId === branchId)) byCode.set(service.code, service);
  }
  const packages: DevicePackage[] = [];
  for (const vehicleType of settings.vehicleTypes) {
    const options = Object.entries(settings.options).flatMap(([code, { bit }]) => {
      const service = byCode.get(code);
      const price = service ? modePrice(service, vehicleType, mode) : null, byType = service ? vehiclePrices(service, vehicleType, mode) : [];
      return service && price !== null ? [{ code, name: service.name, price, bit, ...(byType.length ? { vehiclePrices: byType } : {}) }] : [];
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
        vehiclePrices: vehiclePrices(service, vehicleType, mode),
        workflowCode: typeof meta.workflowCode === "string" && meta.workflowCode ? meta.workflowCode : null,
      });
    }
  }
  return packages;
}

export async function loadDeviceContext(device: Device): Promise<DeviceContext> {
  const settings = kioskSettings(device);
  const [ownBay] = await db.select().from(locationBaysTable).where(eq(locationBaysTable.machineId, device.id)).limit(1);
  const bay = settings.shared ? undefined : ownBay;
  const [location] = bay
    ? await db.select().from(locationsTable).where(eq(locationsTable.id, bay.locationId)).limit(1)
    : await db.select().from(locationsTable).where(eq(locationsTable.legacyBranchId, device.branchId)).limit(1);
  const branchId = location?.legacyBranchId ?? device.branchId;
  const bank = settings.disabledMethods.includes("vietqr") ? null : readBankQr(location?.developmentProfile);
  // A shared kiosk sells one wash model: the configured one, else the one of the station's first shared bay.
  const shared = settings.shared && location ? await sharedBays(db, location.id) : [];
  const washModel = settings.shared
    ? settings.washModel === "SELF_WASH" || settings.washModel === "AUTOMATIC_WASH" ? settings.washModel : shared[0]?.washModel ?? "AUTOMATIC_WASH"
    : await bayWashModel(db, bay ?? null, settings.washModel);
  const stationBays = shared.filter((item) => item.washModel === washModel);
  const workflows = location
    ? await resolveWorkflows(db, { locationId: location.id, partnerId: location.partnerId }, washModel)
    : [];
  const closedHere = bay ? (await closedServicesByBay(db, bay.locationId))(bay.id) : [];
  const packages = (await loadCatalog(branchId, settings, washModel === "SELF_WASH" ? "self" : "automatic"))
    .filter((pkg) => settings.shared ? stationBays.some((item) => bayTakes(item, pkg.vehicleType, washModel, pkg.id)) : !closedHere.includes(pkg.id))
    .map((pkg) => (pkg.workflowCode && !workflows.some((workflow) => workflow.code === pkg.workflowCode)
      ? { ...pkg, workflowCode: null }
      : pkg));
  const walletMethods = enabledWalletMethods().filter((method) => !settings.disabledMethods.includes(method));
  const cashEnabled = settings.cash.staff || settings.cash.acceptor;
  let reason: string | null = null;
  if (!location) reason = "NO_LOCATION";
  else if (settings.shared && !stationBays.length) reason = "NO_SHARED_BAY";
  else if (!settings.shared && !bay) reason = "NO_BAY";
  else if (bay && bay.status !== "active") reason = "BAY_NOT_ACTIVE";
  else if (settings.salesPaused) reason = "SALES_PAUSED";
  else if (!bank && !walletMethods.length && !cashEnabled) reason = "PAYMENT_NOT_CONFIGURED";
  else if (!packages.length) reason = "NO_PACKAGES";
  else if (!await siteOperating(location.id)) reason = "SITE_NOT_OPERATING";
  const methods: PaymentMethodCode[] = [...(bank ? ["vietqr" as const] : []), ...walletMethods, ...(cashEnabled ? ["cash" as const] : [])];
  const versionSource = JSON.stringify({
    packages, bank, methods, reason, qr: settings.qrExpiresSeconds, bay: bay && [bay.id, bay.bayCode, bay.bayName, bay.status], washModel,
    // Not updatedAt: every heartbeat changes that, and the kiosk would reload for nothing.
    device: [device.manufacturer, device.model, device.configuration], site: location && [location.locationName, location.contactPhone],
    workflows: workflows.map((workflow) => [workflow.code, workflow.version, workflow.isDefault, workflow.stages.map((stage) => stage.targetSeconds)]),
    cash: settings.cash,
    ownerInfo: settings.ownerInfo,
    screen: settings.screen,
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

export async function cancelPendingSession(tx: Tx, session: MachineSession, visit: typeof washVisitsTable.$inferSelect, reason: string) {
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
    staff_cancelled: "nhân viên hủy đơn",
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
      bays: context.stationBays.map((item) => ({
        code: item.code,
        name: item.name,
        vehicleTypes: item.vehicleTypes.length ? item.vehicleTypes : [...VEHICLE_TYPES],
      })),
    },
    workflows: context.workflows.map(deviceWorkflowView),
    packages: context.packages,
    vehicleTypes: await vehicleTypesByCode(db, context.packages.flatMap((pkg) => pkg.vehiclePrices.map((row) => row.vehicleTypeCode))),
    screen: context.settings.screen,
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
  const nextStatus = body.status === "busy" ? "online" : body.status;
  const metrics = (body.metrics ?? {}) as Record<string, unknown>;
  const numeric = (value: unknown, max: number) => {
    const number = Number(value);
    return Number.isFinite(number) && Math.abs(number) < max ? number.toFixed(2) : undefined;
  };
  const now = new Date();
  await db.update(devicesTable).set({
    status: nextStatus,
    lastOnline: now,
    firmwareVersion: body.firmwareVersion ?? body.softwareVersion ?? undefined,
    softwareVersion: body.softwareVersion ?? undefined,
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
  // A release waits until the customer at this kiosk is done.
  const busy = body.status === "busy" || body.currentVisitId != null;
  const changed = await deliverRelease(device.id, busy);
  const cached = heartbeatCache.get(device.id);
  let summary = cached && !changed && cached.expiresAt > Date.now() && (body.appliedConfigVersion ?? cached.configVersion) === cached.configVersion ? cached : null;
  if (!summary) {
    const context = await loadDeviceContext({ ...(changed ?? device), status: nextStatus });
    summary = { configVersion: context.configVersion, saleEnabled: context.saleEnabled, expiresAt: Date.now() + 30_000 };
    heartbeatCache.set(device.id, summary);
  }
  await recordSync(device, { expected: summary.configVersion, applied: body.appliedConfigVersion, error: changed ? null : body.configError, outboxPending: body.outboxPending ?? 0, busy });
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
  });
});

/** Package, options and listed prices for one vehicle at this kiosk. */
async function priceSale(context: DeviceContext, body: { packageId: string; optionCodes?: string[]; vehicleType?: VehicleType; vehicleTypeCode?: string }) {
  const exactType = body.vehicleTypeCode ? await activeVehicleType(db, body.vehicleTypeCode) : null;
  if (body.vehicleTypeCode && (!exactType || (body.vehicleType && body.vehicleType !== exactType.vehicleClass))) {
    return { error: { code: "VEHICLE_TYPE_INVALID", message: "Loại xe này không dùng được. Hãy tải lại cấu hình." } };
  }
  const vehicleType = (exactType?.vehicleClass ?? body.vehicleType ?? context.settings.vehicleTypes[0]) as VehicleType;
  const pkg = context.packages.find((candidate) => candidate.id === body.packageId && candidate.vehicleType === vehicleType);
  const optionCodes = [...new Set(body.optionCodes ?? [])];
  const options = optionCodes.map((code) => pkg?.options.find((option) => option.code === code));
  const prices = [pkg, ...options].map((item) => item ? priceOf(item, exactType?.code ?? null) : null);
  if (!pkg || prices.some((price) => price === null)) {
    return { error: { code: "PACKAGE_UNAVAILABLE", message: "Gói hoặc tùy chọn không còn bán tại máy này." } };
  }
  const items: WashOrderServiceSnapshot[] = [
    { id: pkg.id, name: pkg.name, price: prices[0]! },
    ...options.map((option, index) => ({ id: option!.code, name: option!.name, price: prices[index + 1]! })),
  ];
  return { error: undefined, exactType, vehicleType, pkg, optionCodes, options, items };
}

/** What the customer will pay, with the best open promotion or the voucher they typed. Nothing is stored. */
deviceRouter.post("/quotes", async (req, res): Promise<void> => {
  const body = DeviceQuoteBody.safeParse(req.body);
  if (!body.success) {
    fail(res, 400, "INVALID_BODY", "Yêu cầu báo giá không hợp lệ.");
    return;
  }
  const context = await loadDeviceContext(currentDevice(res));
  if (!context.saleEnabled || !context.location) {
    fail(res, 409, "SALES_DISABLED", `Máy đang tạm ngưng bán (${context.saleDisabledReason}).`);
    return;
  }
  const sale = await priceSale(context, body.data);
  if (sale.error !== undefined) {
    fail(res, 422, sale.error.code, sale.error.message);
    return;
  }
  const found = await findDiscount(db, {
    locationId: context.location.id, channel: "kiosk", vehicleTypeCode: sale.exactType?.code ?? null, plate: body.data.plateNumber ?? null, customerId: null,
    items: sale.items.map((item) => ({ code: item.id, price: item.price })),
  }, { voucherCode: body.data.voucherCode });
  if (found.error !== undefined) {
    fail(res, 422, found.error, PROMOTION_ERRORS[found.error]);
    return;
  }
  const subtotal = sale.items.reduce((sum, item) => sum + item.price, 0), discount = found.discount?.amount ?? 0;
  res.json({ subtotal, discount, total: subtotal - discount, promotion: found.discount?.snapshot ?? null });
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
  const sale = await priceSale(context, body);
  if (sale.error !== undefined) {
    fail(res, 422, sale.error.code, sale.error.message);
    return;
  }
  const { exactType, vehicleType, pkg, optionCodes, options, items } = sale;
  const workflowCode = body.workflowCode ?? pkg.workflowCode;
  const workflow = workflowCode
    ? context.workflows.find((candidate) => candidate.code === workflowCode)
    : context.workflows.find((candidate) => candidate.isDefault);
  if (body.workflowCode && !workflow) {
    fail(res, 422, "WORKFLOW_UNAVAILABLE", "Chương trình rửa này không áp dụng tại khoang.");
    return;
  }
  const frozen = workflow ? sessionSnapshot(workflow) : null;
  const typedPlate = body.plateNumber?.trim().toUpperCase().replace(/\s+/g, " ") || null;
  // A kiosk that asks for no discount sells at the listed price, as kiosks without promotions always did.
  const wantsDiscount = Boolean(body.voucherCode?.trim() || body.promotionCode?.trim());
  const request = (plate: string | null, customerId: number | null) => ({
    locationId: context.location!.id, channel: "kiosk" as const, vehicleTypeCode: exactType?.code ?? null, plate, customerId, items: items.map((item) => ({ code: item.id, price: item.price })),
  });
  const quoted = wantsDiscount ? await findDiscount(db, request(typedPlate, null), body) : { discount: null };
  if (quoted.error !== undefined) {
    fail(res, 422, quoted.error, PROMOTION_ERRORS[quoted.error]);
    return;
  }
  const total = items.reduce((sum, item) => sum + item.price, 0) - (quoted.discount?.amount ?? 0);
  if (total !== body.expectedAmount) {
    fail(res, 422, "PRICE_MISMATCH", `Giá đã thay đổi: tổng mới là ${total}. Hãy tải lại cấu hình.`);
    return;
  }
  const optionsMask = options.reduce((mask, option) => mask | (1 << option!.bit), 0);
  const anprEventId = body.anprEventId ?? null;
  let plateSource = body.plateSource ?? (anprEventId ? "anpr" : "manual");
  if (anprEventId && plateSource === "manual") plateSource = "anpr_corrected";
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
      let discount: Discount | null = null;
      if (wantsDiscount) {
        // Checked again with the promotion locked: two kiosks cannot both take its last use.
        const found = await findDiscount(tx, request(plate, null), body, true);
        if (found.error !== undefined) return { error: found.error };
        if ((found.discount?.amount ?? 0) !== (quoted.discount?.amount ?? 0)) return { error: "NOT_APPLICABLE" as const };
        discount = found.discount;
      }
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
        vehicleTypeCode: exactType?.code ?? null,
        customerName: match?.name || "Khách tự phục vụ",
        customerKind: "walkin",
        customerId: match?.customerId ?? null,
        vehicleId: match?.vehicleId ?? null,
        washMode: context.washModel === "SELF_WASH" ? "self" : "automatic",
        status: "waiting",
      }).returning();
      if (anpr && exactType) {
        const read = await classificationOfRead(tx, anpr.event.id);
        // The customer is asked only when the engine is unsure; an answer that differs from a sure result is kept for staff to see.
        if (read && settledType(read) !== exactType.code) await confirmClassification(tx, read.id, { vehicleTypeCode: exactType.code, source: "customer" });
      }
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
      const now = new Date();
      // A voucher can cover the whole price: there is nothing to pay, so the wash is settled at once.
      const settled = discount !== null && total === 0;
      const [order] = await tx.insert(washOrdersTable).values({
        publicId: `WO-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        visitId: visit!.id,
        services: items,
        totalAmount: total.toFixed(2),
        discountAmount: (discount?.amount ?? 0).toFixed(2),
        discount: discount?.snapshot ?? null,
        paymentMethod: "qr",
        paymentStatus: settled ? "paid" : "unpaid",
      }).returning();
      if (discount) await recordRedemption(tx, order!.id, discount, { customerId: match?.customerId ?? null, plate });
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
        message: `Khách chọn gói ${pkg.name} tại kiosk ${bay?.bayName ?? (context.settings.laneCode || device.id)}; ${discount ? `giảm ${discount.amount} theo ${discount.snapshot.name}; ` : ""}${settled ? "không phải trả thêm" : `chờ thanh toán ${total}`}.`,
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
        status: settled ? "paid" : "pending_payment",
        ...(settled ? { paidAt: now, paidAmount: "0", confirmedBy: "promotion" } : {}),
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
      else if (visitId.error && visitId.error in PROMOTION_ERRORS) fail(res, 422, visitId.error, PROMOTION_ERRORS[visitId.error as PromotionError]);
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
    ? await db.select({ packageId: machineSessionsTable.serviceCode, at: machineSessionsTable.paidAt, vehicleTypeCode: washVisitsTable.vehicleTypeCode }).from(machineSessionsTable)
      .innerJoin(washVisitsTable, eq(washVisitsTable.id, machineSessionsTable.visitId))
      .where(and(
        eq(washVisitsTable.vehicleId, match.vehicleId),
        eq(machineSessionsTable.branchId, device.branchId),
        isNotNull(machineSessionsTable.paidAt),
      ))
      .orderBy(desc(machineSessionsTable.paidAt)).limit(1)
    : [];
  return {
    vehicle: match ? { id: match.vehicleId, vehicleType: match.vehicleType ?? null, ...(last?.vehicleTypeCode ? { vehicleTypeCode: last.vehicleTypeCode } : {}) } : null,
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
  const classification = await classificationOfRead(db, event.id);
  return {
    eventId: event.id,
    plateNumber: event.normalizedPlate,
    displayPlate: displayPlate(event.normalizedPlate),
    confidence,
    capturedAt: event.capturedAt.toISOString(),
    direction: anprInput(event).direction === "exit" ? "exit" as const : "entry" as const,
    needsConfirmation: confidence < confirmThreshold(device.configuration, await getSystemSetting(db, "anpr.confirm_below_percent")),
    vehicleCategory: anprInput(event).vehicleCategory ?? null,
    classification: classification ? await classificationView(db, classification) : null,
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

/** The generated lane a camera was paired to on the installation page. */
async function pairedLane(deviceId: number) {
  const lane = alias(stationResourceItemsTable, "lane_item");
  const [row] = await db.select({ laneCode: locationLanesTable.laneCode, direction: locationLanesTable.direction }).from(deviceRequirementAssignmentsTable)
    .innerJoin(stationResourceItemsTable, eq(stationResourceItemsTable.id, deviceRequirementAssignmentsTable.itemId))
    .innerJoin(lane, eq(lane.id, stationResourceItemsTable.parentId))
    .innerJoin(locationLanesTable, eq(locationLanesTable.id, lane.laneId))
    .where(and(eq(deviceRequirementAssignmentsTable.deviceId, deviceId), eq(deviceRequirementAssignmentsTable.status, "active"))).limit(1);
  return row ?? null;
}

/** Where a camera result belongs: the bay, else the entry lane of a shared queue. An exit camera belongs to the station. */
async function readPlace(device: Device, body: { laneCode?: string; bayCode?: string; direction?: "entry" | "exit" }) {
  const anprLane = ((device.configuration ?? {}) as { anpr?: { laneCode?: unknown } }).anpr?.laneCode;
  const kiosk = kioskSettings(device), paired = await pairedLane(device.id);
  const direction = body.direction ?? (paired?.direction === "exit" ? "exit" as const : "entry" as const);
  const laneCode = body.laneCode?.trim() || (typeof anprLane === "string" ? anprLane.trim() : "") || kiosk.laneCode || paired?.laneCode || null;
  const bay = kiosk.shared ? null : await resolveAnprBay(device, body.bayCode);
  const [site] = bay || !(kiosk.shared || laneCode || direction === "exit")
    ? []
    : await db.select({ id: locationsTable.id }).from(locationsTable).where(eq(locationsTable.legacyBranchId, device.branchId)).limit(1);
  return { bay, laneCode, direction, locationId: bay?.locationId ?? site?.id ?? null };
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
  const { bay, laneCode, direction, locationId } = await readPlace(device, body);
  if (!locationId) {
    fail(res, 409, "NO_BAY", "Thiết bị chưa được gắn với khoang rửa nào.");
    return;
  }
  if (body.imagePath && !IMAGE_PATH.test(body.imagePath)) {
    fail(res, 400, "INVALID_IMAGE", "Đường dẫn ảnh không hợp lệ.");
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
  // Only cars staff receive by hand need a person to check the plate; at a kiosk the customer does, and a leaving car is no arrival.
  const branchDevices = direction === "exit" ? [] : await db.select().from(devicesTable).where(eq(devicesTable.branchId, device.branchId));
  const needsStaff = direction === "entry" && !branchDevices.filter(isKiosk).some((item) => {
    const settings = kioskSettings(item);
    return item.id === device.id || item.id === bay?.machineId || (settings.shared && Boolean(laneCode) && settings.laneCode === laneCode);
  });
  const match = await matchVehicle(db, key);
  const rawPlate = body.rawPlate.trim().toUpperCase().replace(/\s+/g, " ").slice(0, 20);
  let event: AnprEventRow;
  try {
    event = await db.transaction(async (tx) => {
      const [created] = await tx.insert(anprEventsTable).values({
        locationId: locationId,
        laneId: lane?.id ?? null,
        source: "provider",
        externalEventId,
        rawPlate: rawPlate.length >= 2 ? rawPlate : key,
        normalizedPlate: key,
        capturedAt,
        imagePath: body.imagePath ?? null,
        processingStatus: needsStaff ? "review_required" : "accepted",
        payload: {
          adapterLabel: `kiosk:${device.id}`,
          demoOnly: res.locals.simulated === true,
          input: { deviceId: device.id, bayId: bay?.id ?? null, laneCode, direction, vehicleCategory: body.vehicleCategory ?? null },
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
        resultPayload: { demoOnly: res.locals.simulated === true, confidence: body.confidence, direction, deviceId: device.id },
      });
      if (direction === "entry" && body.vehicleCategory?.trim()) {
        // A camera that reads both still answers as two engines. It gives no separate confidence, so the plate's is not borrowed.
        await recordClassification(tx, {
          locationId, deviceId: device.id, externalEventId: `anpr:${body.externalEventId}`, engineCode: "camera", label: body.vehicleCategory, confidence: 100,
          capturedAt, bayId: bay?.id ?? null, laneCode, anprEventId: created!.id, imagePath: body.imagePath,
        });
      } else if (direction === "entry") await linkWaitingClassification(tx, created!, bay?.id ?? null, laneCode);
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

deviceRouter.post("/classifications", async (req, res): Promise<void> => {
  const parsed = PostDeviceClassificationBody.safeParse(req.body);
  if (!parsed.success || Number.isNaN(new Date(parsed.data.capturedAt).getTime()) || !parsed.data.label.trim() || (parsed.data.imagePath && !IMAGE_PATH.test(parsed.data.imagePath))) {
    fail(res, 400, "INVALID_BODY", parsed.error?.message ?? "Kết quả nhận diện loại xe không hợp lệ.");
    return;
  }
  const device = currentDevice(res), body = parsed.data;
  const { bay, laneCode, locationId } = await readPlace(device, body);
  if (!locationId) {
    fail(res, 409, "NO_BAY", "Thiết bị chưa được gắn với khoang hoặc làn nào.");
    return;
  }
  const row = await db.transaction((tx) => recordClassification(tx, { ...body, locationId, deviceId: device.id, capturedAt: eventTime(body.capturedAt), bayId: bay?.id ?? null, laneCode }));
  res.json(await classificationView(db, row));
});

deviceRouter.post("/recognition-images", async (req, res): Promise<void> => {
  const parsed = CreateDeviceRecognitionImageBody.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "INVALID_BODY", "Chỉ nhận ảnh JPEG hoặc PNG.");
    return;
  }
  try {
    const { uploadURL, objectPath } = await siteDocumentStorage.reserve();
    res.json({ uploadUrl: uploadURL, imagePath: objectPath });
  } catch (error) {
    logger.warn({ err: error }, "Image storage is not available; recognition continues without images");
    fail(res, 503, "IMAGE_STORAGE_UNAVAILABLE", "Kho ảnh chưa sẵn sàng. Kết quả nhận diện vẫn gửi được khi không có ảnh.");
  }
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
  const [row] = await db.select({ event: anprEventsTable }).from(anprEventsTable)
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
  if (kioskSettings(device).disabledMethods.includes(method)) {
    fail(res, 422, "METHOD_NOT_AVAILABLE", "Kiosk này không nhận phương thức thanh toán đã chọn.");
    return;
  }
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
        simulated: res.locals.simulated === true,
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

// The gateway is the only device that reaches the other devices of its station, so it gets their addresses and passwords.
deviceRouter.get("/station/devices", async (_req, res): Promise<void> => {
  const locationId = await gatewayStation(db, currentDevice(res).id);
  if (!locationId) { fail(res, 403, "NOT_A_GATEWAY", "Thiết bị này không phải gateway của trạm."); return; }
  const { items } = await stationResources(db, locationId);
  res.setHeader("Cache-Control", "no-store");
  res.json(items.flatMap(({ item, paired }) => item.status === "active" && paired && paired.device.id !== currentDevice(res).id ? [{
    deviceId: paired.device.id, resourceCode: item.resourceCode, deviceTypeCode: item.deviceTypeCode, role: item.role, safetyCritical: item.safetyCritical, serialNumber: paired.device.serialNumber,
    protocolCode: paired.connection?.protocolCode ?? null, host: paired.connection?.host ?? "", port: paired.connection?.port ?? null, path: paired.connection?.path ?? "", username: paired.connection?.username ?? "",
    password: paired.connection?.secretCiphertext ? decryptDeviceSecret(paired.device.id, paired.connection.secretCiphertext) : null,
  }] : []));
});

deviceRouter.post("/station/connection-tests", async (req, res): Promise<void> => {
  const parsed = DeviceReportConnectionTestsBody.safeParse(req.body);
  if (!parsed.success) { fail(res, 400, "INVALID_BODY", parsed.error.message); return; }
  const gateway = currentDevice(res), locationId = await gatewayStation(db, gateway.id);
  if (!locationId) { fail(res, 403, "NOT_A_GATEWAY", "Thiết bị này không phải gateway của trạm."); return; }
  const { items } = await stationResources(db, locationId);
  const unknown: number[] = [];
  await db.transaction(async (tx) => {
    for (const result of parsed.data.results) {
      const found = items.find(({ item, paired }) => item.status === "active" && paired?.device.id === result.deviceId);
      if (!found) { unknown.push(result.deviceId); continue; }
      await recordConnectionTest(tx, found.item, {
        deviceId: result.deviceId, source: result.simulated ? "simulator" : "gateway", passed: result.passed, safetyOk: result.safetyOk ?? null, latencyMs: result.latencyMs ?? null,
        message: result.message ?? "", reportedByDeviceId: gateway.id,
      });
      if (!result.simulated) await tx.update(devicesTable).set(result.passed ? { status: "online", lastOnline: new Date() } : { status: "offline" }).where(eq(devicesTable.id, result.deviceId));
    }
  });
  res.json({ accepted: parsed.data.results.length - unknown.length, unknown });
});

deviceRouter.post("/station/status", async (req, res): Promise<void> => {
  const parsed = DeviceReportStationStatusBody.safeParse(req.body);
  if (!parsed.success) { fail(res, 400, "INVALID_BODY", parsed.error.message); return; }
  const gateway = currentDevice(res), locationId = await gatewayStation(db, gateway.id);
  if (!locationId) { fail(res, 403, "NOT_A_GATEWAY", "Thiết bị này không phải gateway của trạm."); return; }
  if (!simulatorEnabled() && parsed.data.devices.some((item) => item.simulated)) { fail(res, 403, "SIMULATOR_DISABLED", "Máy chủ này không nhận dữ liệu từ thiết bị mô phỏng."); return; }
  res.json(await applyStatusReports(gateway, locationId, parsed.data.devices));
});

deviceRouter.post("/station/commands", async (req, res): Promise<void> => {
  const parsed = DeviceTakeStationCommandsBody.safeParse(req.body);
  if (!parsed.success) { fail(res, 400, "INVALID_BODY", parsed.error.message); return; }
  const locationId = await gatewayStation(db, currentDevice(res).id);
  if (!locationId) { fail(res, 403, "NOT_A_GATEWAY", "Thiết bị này không phải gateway của trạm."); return; }
  await moveQueue(locationId);
  res.json({ commands: (await takeStationCommands(locationId, parsed.data.connectedDeviceIds)).map(commandView) });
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
  const [queue, rules, steps, credits] = await Promise.all([
    queueView(session),
    queueRules(db),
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
    callEndsAt: phase === "called" && session.kioskDeviceId && session.calledAt ? new Date(session.calledAt.getTime() + rules.callTimeoutMs).toISOString() : null,
    lastCall: phase === "called" && session.missedCalls >= rules.maxMissedCalls - 1,
    startedAt: session.startedAt?.toISOString() ?? null,
    plannedSeconds: session.plannedSeconds,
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
