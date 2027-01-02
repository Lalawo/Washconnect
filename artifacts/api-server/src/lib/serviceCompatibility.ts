import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  db,
  locationServiceAssignmentsTable,
  locationsTable,
  locationWashModelsTable,
  serviceCatalogItemsTable,
  siteWashModelVehicleTypesTable,
  washModelServiceCompatibilitiesTable,
  washModelsTable,
} from "@workspace/db";

type Reader = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;
type Pair = { modelCode: string; vehicleTypeCode: string | null };

export const incompatibleMessage = (names: string[]) =>
  `Mô hình rửa và loại xe của trạm không hỗ trợ dịch vụ: ${names.join(", ")}. Kiểm tra mục tương thích của dịch vụ hoặc mô hình rửa của trạm.`;

/**
 * Services with compatibility rules that no wash model of the station satisfies. A service without any rule is
 * not restricted, and a station without a wash model has nothing to compare with yet.
 */
export async function incompatibleServices(reader: Reader, stations: Array<{ locationId: string; serviceIds: string[] }>) {
  const serviceIds = [...new Set(stations.flatMap((station) => station.serviceIds))];
  const result = new Map<string, string[]>();
  if (!serviceIds.length) return result;
  const [rules, models] = await Promise.all([
    reader.select({
      serviceId: washModelServiceCompatibilitiesTable.serviceId,
      modelCode: washModelServiceCompatibilitiesTable.platformModelCode,
      vehicleTypeCode: washModelServiceCompatibilitiesTable.vehicleTypeCode,
    }).from(washModelServiceCompatibilitiesTable).where(and(
      inArray(washModelServiceCompatibilitiesTable.serviceId, serviceIds),
      eq(washModelServiceCompatibilitiesTable.status, "active"),
    )),
    reader.select({
      locationId: locationWashModelsTable.locationId,
      modelCode: washModelsTable.platformModelCode,
      vehicleTypeCode: siteWashModelVehicleTypesTable.vehicleTypeCode,
    }).from(locationWashModelsTable)
      .innerJoin(washModelsTable, eq(washModelsTable.id, locationWashModelsTable.washModelId))
      .leftJoin(siteWashModelVehicleTypesTable, and(
        eq(siteWashModelVehicleTypesTable.assignmentId, locationWashModelsTable.id),
        eq(siteWashModelVehicleTypesTable.status, "active"),
      ))
      .where(and(
        inArray(locationWashModelsTable.locationId, stations.map((station) => station.locationId)),
        eq(locationWashModelsTable.enabled, true),
        eq(locationWashModelsTable.status, "active"),
        or(isNull(locationWashModelsTable.effectiveTo), sql`${locationWashModelsTable.effectiveTo} >= current_date`),
      )),
  ]);
  for (const station of stations) {
    const offered = models.filter((model): model is typeof model & Pair => model.locationId === station.locationId && Boolean(model.modelCode));
    if (!offered.length) continue;
    const refused = station.serviceIds.filter((serviceId) => {
      const own = rules.filter((rule) => rule.serviceId === serviceId);
      return own.length > 0 && !own.some((rule) => offered.some((model) =>
        model.modelCode === rule.modelCode && (model.vehicleTypeCode === null || model.vehicleTypeCode === rule.vehicleTypeCode)));
    });
    if (refused.length) result.set(station.locationId, refused);
  }
  return result;
}

/** Stations that already offer a service their wash models do not support. Reported only: nothing is switched off. */
export async function compatibilityReview() {
  const rows = await db.select({
    locationId: locationsTable.id,
    locationName: locationsTable.locationName,
    locationCode: locationsTable.locationCode,
    serviceId: serviceCatalogItemsTable.id,
    serviceCode: serviceCatalogItemsTable.code,
    serviceName: serviceCatalogItemsTable.name,
  }).from(locationServiceAssignmentsTable)
    .innerJoin(locationsTable, eq(locationsTable.id, locationServiceAssignmentsTable.locationId))
    .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, locationServiceAssignmentsTable.catalogItemId))
    .where(and(
      eq(serviceCatalogItemsTable.itemType, "service"),
      eq(locationServiceAssignmentsTable.enabled, true),
      eq(locationServiceAssignmentsTable.status, "active"),
      or(isNull(locationServiceAssignmentsTable.effectiveTo), sql`${locationServiceAssignmentsTable.effectiveTo} >= current_date`),
    ));
  const stations = [...new Set(rows.map((row) => row.locationId))].map((locationId) => ({
    locationId, serviceIds: rows.filter((row) => row.locationId === locationId).map((row) => row.serviceId),
  }));
  const refused = await incompatibleServices(db, stations);
  return rows.filter((row) => refused.get(row.locationId)?.includes(row.serviceId));
}
