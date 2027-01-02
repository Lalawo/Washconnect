import { and, asc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import {
  db, locationBaysTable, locationServiceAssignmentsTable, locationsTable, locationWashModelsTable, platformWashModelsTable, serviceCatalogItemsTable, servicePricePoliciesTable,
  servicePriceRecordsTable, siteWashModelVehicleTypesTable, stationServiceBaysTable, vehicleTypesTable, washModelServiceCompatibilitiesTable, washModelsTable, washModelVehicleTypesTable,
} from "@workspace/db";
import { unauthorizedServices, vietnamToday } from "./partnerRights";

type Reader = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;
export type PriceRecord = typeof servicePriceRecordsTable.$inferSelect;
export type PricePolicy = typeof servicePricePoliciesTable.$inferSelect;
export const SALES_CHANNELS = ["kiosk", "counter", "online"] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

const scopeRank: Record<string, number> = { location: 3, partner: 2, platform: 1 };
const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} đ`;

/** The record a station sells at: its own price before the partner's, the partner's before the platform's. */
export function winningPrice<T extends Pick<PriceRecord, "id" | "scopeType" | "effectiveFrom">>(records: T[]): T | null {
  return [...records].sort((a, b) => (scopeRank[b.scopeType] ?? 0) - (scopeRank[a.scopeType] ?? 0)
    || b.effectiveFrom.localeCompare(a.effectiveFrom) || b.id.localeCompare(a.id))[0] ?? null;
}
export const priceFor = (record: Pick<PriceRecord, "price" | "vehiclePrices">, vehicleTypeCode: string) => record.vehiclePrices[vehicleTypeCode] ?? Number(record.price);

/** Policies that bind a price: the platform's always, the partner's for that partner's stations. */
export function bindingPolicies(policies: PricePolicy[], price: { catalogItemId: string; scopeType: string; partnerId: string | null }, vehicleTypeCode: string) {
  return [null, ...(price.scopeType === "location" && price.partnerId ? [price.partnerId] : [])].flatMap((partnerId) => {
    const own = policies.filter((policy) => policy.status === "active" && policy.catalogItemId === price.catalogItemId && policy.partnerId === partnerId);
    const policy = own.find((item) => item.vehicleTypeCode === vehicleTypeCode) ?? own.find((item) => !item.vehicleTypeCode);
    return policy ? [policy] : [];
  });
}
export const rangeText = (policy: Pick<PricePolicy, "minPrice" | "maxPrice">) =>
  policy.maxPrice === null ? `từ ${money(Number(policy.minPrice))}` : `từ ${money(Number(policy.minPrice))} đến ${money(Number(policy.maxPrice))}`;

/** Why a price may not be used, or null. Every vehicle type is judged at the price it would pay. */
export function priceProblem(
  policies: PricePolicy[],
  price: { catalogItemId: string; scopeType: string; partnerId: string | null; price: number | string; vehiclePrices: Record<string, number> },
  vehicleTypes: Array<{ code: string; name: string }>,
) {
  for (const type of vehicleTypes) {
    const value = priceFor({ price: String(price.price), vehiclePrices: price.vehiclePrices }, type.code);
    const broken = bindingPolicies(policies, price, type.code).find((policy) => value < Number(policy.minPrice) || (policy.maxPrice !== null && value > Number(policy.maxPrice)));
    if (broken) return `Giá ${money(value)} cho ${type.name} nằm ngoài khung ${broken.partnerId ? "của đối tác" : "của nền tảng"}: ${rangeText(broken)}.`;
  }
  return null;
}

export type ServiceCheck = { code: string; title: string; passed: boolean; detail: string };
export type ServiceOffer = {
  vehicleTypeCode: string; vehicleTypeName: string; vehicleClass: string; modelCode: string; modelName: string; mode: "manual" | "self" | "automatic";
  bayIds: string[]; price: number | null; priceScope: string | null; priceProblem: string | null; available: boolean;
};
export type StationService = {
  catalogItemId: string; code: string; name: string; description: string; salesChannels: SalesChannel[]; reservedBayIds: string[];
  checks: ServiceCheck[]; offers: ServiceOffer[]; available: boolean;
};
const modeOf: Record<string, ServiceOffer["mode"]> = { self_service: "self", automatic: "automatic", staffed: "manual" };
const unique = <T>(values: T[]) => [...new Set(values)];
export const serviceSlug = (code: string) => code.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

/** What a station can sell right now and, for the rest, which of the eight conditions is missing. Changes nothing. */
export async function stationServices(reader: Reader, locationId: string) {
  const [location] = await reader.select().from(locationsTable).where(eq(locationsTable.id, locationId)).limit(1);
  if (!location) return null;
  const current = (table: typeof locationWashModelsTable | typeof servicePriceRecordsTable | typeof locationServiceAssignmentsTable) =>
    and(lte(table.effectiveFrom, vietnamToday), or(isNull(table.effectiveTo), gte(table.effectiveTo, vietnamToday)));
  const [assignments, models, bays, reserved, vehicleTypes] = await Promise.all([
    reader.select({ assignment: locationServiceAssignmentsTable, catalog: serviceCatalogItemsTable, today: vietnamToday.mapWith(String) }).from(locationServiceAssignmentsTable)
      .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, locationServiceAssignmentsTable.catalogItemId))
      .where(and(eq(locationServiceAssignmentsTable.locationId, locationId), eq(serviceCatalogItemsTable.itemType, "service"))).orderBy(asc(locationServiceAssignmentsTable.id)),
    reader.select({ assignmentId: locationWashModelsTable.id, washModelId: washModelsTable.id, code: platformWashModelsTable.modelCode, name: platformWashModelsTable.modelName, operationMode: platformWashModelsTable.operationMode })
      .from(locationWashModelsTable).innerJoin(washModelsTable, eq(washModelsTable.id, locationWashModelsTable.washModelId))
      .innerJoin(platformWashModelsTable, eq(platformWashModelsTable.modelCode, washModelsTable.platformModelCode))
      .where(and(eq(locationWashModelsTable.locationId, locationId), eq(locationWashModelsTable.enabled, true), eq(locationWashModelsTable.status, "active"), eq(washModelsTable.status, "active"),
        eq(platformWashModelsTable.status, "active"), eq(platformWashModelsTable.approvalStatus, "approved"), inArray(locationWashModelsTable.assignmentStatus, ["active", "approved"]), current(locationWashModelsTable))),
    reader.select({ id: locationBaysTable.id, code: locationBaysTable.bayCode, name: locationBaysTable.bayName, washModelId: locationBaysTable.washModelId, status: locationBaysTable.status })
      .from(locationBaysTable).where(eq(locationBaysTable.locationId, locationId)).orderBy(asc(locationBaysTable.bayCode)),
    reader.select({ serviceId: stationServiceBaysTable.catalogItemId, bayId: stationServiceBaysTable.bayId }).from(stationServiceBaysTable).where(eq(stationServiceBaysTable.locationId, locationId)),
    reader.select({ code: vehicleTypesTable.typeCode, name: vehicleTypesTable.typeName, operationalClass: vehicleTypesTable.operationalClass }).from(vehicleTypesTable)
      .where(eq(vehicleTypesTable.status, "active")).orderBy(asc(vehicleTypesTable.sortOrder), asc(vehicleTypesTable.typeCode)),
  ]);
  const serviceIds = unique(assignments.map((row) => row.catalog.id)), modelCodes = models.map((row) => row.code);
  const none = ["-"], noId = ["00000000-0000-0000-0000-000000000000"];
  const [siteVehicles, modelVehicles, rules, prices, policies, withoutRight] = await Promise.all([
    reader.select({ assignmentId: siteWashModelVehicleTypesTable.assignmentId, code: siteWashModelVehicleTypesTable.vehicleTypeCode }).from(siteWashModelVehicleTypesTable)
      .where(and(inArray(siteWashModelVehicleTypesTable.assignmentId, models.length ? models.map((row) => row.assignmentId) : noId), eq(siteWashModelVehicleTypesTable.status, "active"))),
    reader.select({ model: washModelVehicleTypesTable.platformModelCode, code: washModelVehicleTypesTable.vehicleTypeCode }).from(washModelVehicleTypesTable)
      .where(and(inArray(washModelVehicleTypesTable.platformModelCode, modelCodes.length ? modelCodes : none), eq(washModelVehicleTypesTable.isSupported, true), eq(washModelVehicleTypesTable.status, "active"))),
    reader.select({ serviceId: washModelServiceCompatibilitiesTable.serviceId, model: washModelServiceCompatibilitiesTable.platformModelCode, code: washModelServiceCompatibilitiesTable.vehicleTypeCode })
      .from(washModelServiceCompatibilitiesTable).where(and(inArray(washModelServiceCompatibilitiesTable.serviceId, serviceIds.length ? serviceIds : noId), eq(washModelServiceCompatibilitiesTable.status, "active"))),
    reader.select().from(servicePriceRecordsTable).where(and(
      inArray(servicePriceRecordsTable.catalogItemId, serviceIds.length ? serviceIds : noId), eq(servicePriceRecordsTable.status, "approved"), current(servicePriceRecordsTable),
      or(eq(servicePriceRecordsTable.locationId, locationId), eq(servicePriceRecordsTable.scopeType, "platform"), location.partnerId ? eq(servicePriceRecordsTable.partnerId, location.partnerId) : undefined))),
    reader.select().from(servicePricePoliciesTable).where(and(inArray(servicePricePoliciesTable.catalogItemId, serviceIds.length ? serviceIds : noId), eq(servicePricePoliciesTable.status, "active"))),
    unauthorizedServices(reader, location, serviceIds),
  ]);

  const services = serviceIds.map((id): StationService => {
    const own = assignments.filter((row) => row.catalog.id === id), { catalog } = own[0]!;
    const offered = own.find(({ assignment: row, today }) => row.enabled && row.status === "active" && row.effectiveFrom <= today && (!row.effectiveTo || row.effectiveTo >= today));
    const salesChannels = SALES_CHANNELS.filter((channel) => (offered ?? own[own.length - 1]!).assignment.salesChannels.includes(channel));
    const serviceRules = rules.filter((rule) => rule.serviceId === id), reservedBayIds = reserved.filter((row) => row.serviceId === id).map((row) => row.bayId);
    const winner = winningPrice(prices.filter((row) => row.catalogItemId === id));
    // Model and vehicle pairs of the station, in catalog order of the vehicle types.
    const pairs = vehicleTypes.flatMap((type) => models.filter((model) => siteVehicles.some((row) => row.assignmentId === model.assignmentId && row.code === type.code)
      && modelVehicles.some((row) => row.model === model.code && row.code === type.code)).map((model) => ({ type, model })));
    const matching = pairs.filter(({ type, model }) => !serviceRules.length || serviceRules.some((rule) => rule.model === model.code && rule.code === type.code));
    const offers = matching.map(({ type, model }): ServiceOffer => {
      const bayIds = bays.filter((bay) => bay.status === "active" && bay.washModelId === model.washModelId && (!reservedBayIds.length || reservedBayIds.includes(bay.id))).map((bay) => bay.id);
      const price = winner ? priceFor(winner, type.code) : null;
      const problem = winner ? priceProblem(policies, { ...winner, scopeType: "location", partnerId: location.partnerId }, [type]) : null;
      return { vehicleTypeCode: type.code, vehicleTypeName: type.name, vehicleClass: type.operationalClass, modelCode: model.code, modelName: model.name, mode: modeOf[model.operationMode] ?? "manual",
        bayIds, price, priceScope: winner?.scopeType ?? null, priceProblem: problem, available: false };
    });
    const check = (code: string, title: string, passed: boolean, good: string, bad: string): ServiceCheck => ({ code, title, passed, detail: passed ? good : bad });
    const checks = [
      check("service", "Dịch vụ trong danh mục", catalog.status === "active", "Đang hoạt động.", "Danh mục đã tạm ngưng dịch vụ này."),
      check("partner", "Quyền của đối tác", !withoutRight.includes(id), "Đối tác được bán dịch vụ này.", "Đối tác chưa có quyền bán dịch vụ này hoặc quyền đã hết hạn."),
      check("station", "Trạm bật dịch vụ", Boolean(offered), "Đang bật và còn hiệu lực.", "Trạm chưa bật dịch vụ hoặc ngoài thời hạn hiệu lực."),
      check("vehicle", "Loại xe", pairs.length > 0, `${unique(pairs.map(({ type }) => type.name)).join(", ")}.`, "Trạm chưa chọn loại xe cho mô hình rửa nào."),
      check("model", "Mô hình rửa", matching.length > 0, `${unique(matching.map(({ model }) => model.name)).join(", ")}.`, models.length ? "Không mô hình rửa nào của trạm chạy được dịch vụ này." : "Trạm chưa có mô hình rửa còn hiệu lực."),
      check("bay", "Khoang rửa", offers.some((offer) => offer.bayIds.length), `${unique(offers.flatMap((offer) => offer.bayIds)).length} khoang chạy được.`,
        reservedBayIds.length ? "Các khoang đã chọn không hoạt động hoặc khác mô hình rửa." : "Không có khoang đang hoạt động thuộc mô hình rửa phù hợp."),
      check("price", "Giá hiệu lực", Boolean(winner), "Có giá đã duyệt.", "Chưa có giá đã duyệt ở trạm, đối tác hoặc nền tảng."),
      check("channel", "Kênh bán", salesChannels.length > 0, `${salesChannels.length} kênh đang bật.`, "Chưa bật kênh bán nào."),
    ];
    const open = checks.every((row) => row.passed);
    for (const offer of offers) offer.available = open && offer.bayIds.length > 0 && offer.price !== null;
    return { catalogItemId: id, code: catalog.code, name: catalog.name, description: catalog.description, salesChannels, reservedBayIds, checks, offers, available: offers.some((offer) => offer.available) };
  });
  const modelName = new Map(models.map((row) => [row.washModelId, row.name]));
  return {
    location, hasModels: models.length > 0, hasVehicles: siteVehicles.length > 0, services,
    bays: bays.map((bay) => ({ id: bay.id, code: bay.code, name: bay.name, status: bay.status, modelName: bay.washModelId ? modelName.get(bay.washModelId) ?? null : null })),
  };
}

/** Service codes each bay must not run, because the station reserved other bays for them. */
export async function closedServicesByBay(reader: Reader, locationId: string) {
  const rows = await reader.select({ code: serviceCatalogItemsTable.code, bayId: stationServiceBaysTable.bayId }).from(stationServiceBaysTable)
    .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, stationServiceBaysTable.catalogItemId)).where(eq(stationServiceBaysTable.locationId, locationId));
  const reserved = new Map<string, Set<string>>();
  for (const row of rows) reserved.set(serviceSlug(row.code), (reserved.get(serviceSlug(row.code)) ?? new Set()).add(row.bayId));
  return (bayId: string) => [...reserved].filter(([, bays]) => !bays.has(bayId)).map(([code]) => code);
}
