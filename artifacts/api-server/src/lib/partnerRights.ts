import { and, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import {
  businessModelsTable,
  db,
  franchiseContractsTable,
  locationServiceAssignmentsTable,
  locationsTable,
  locationWashModelsTable,
  partnersTable,
  partnerServiceAuthorizationsTable,
  partnerWashModelPermissionsTable,
  platformWashModelsTable,
  serviceCatalogItemsTable,
  washModelsTable,
} from "@workspace/db";

type Reader = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;
type Station = { id: string; partnerId: string | null };
// Dates are judged in Vietnam time, whatever time zone the database server uses.
export const vietnamToday = sql`(now() at time zone 'Asia/Ho_Chi_Minh')::date`;

export const serviceRightMessage = (names: string[]) =>
  `Đối tác chưa được cấp quyền bán dịch vụ: ${names.join(", ")}. Quản trị viên nền tảng cấp quyền tại mục Quyền dịch vụ của đối tác.`;
export const modelRightMessage = (names: string[]) =>
  `Đối tác chưa được cấp quyền dùng mô hình rửa: ${names.join(", ")}. Quản trị viên nền tảng cấp quyền tại mục Mô hình rửa.`;

const currentAuthorization = and(
  eq(partnerServiceAuthorizationsTable.status, "active"),
  lte(partnerServiceAuthorizationsTable.effectiveFrom, vietnamToday),
  or(isNull(partnerServiceAuthorizationsTable.effectiveTo), gte(partnerServiceAuthorizationsTable.effectiveTo, vietnamToday)),
);

/** Services the station's partner may not offer there. A station without a partner belongs to the platform itself. */
export async function unauthorizedServices(reader: Reader, station: Station, serviceIds: string[]) {
  if (!station.partnerId || !serviceIds.length) return [];
  const granted = new Set((await reader.select({ id: partnerServiceAuthorizationsTable.catalogItemId })
    .from(partnerServiceAuthorizationsTable).where(and(
      eq(partnerServiceAuthorizationsTable.partnerId, station.partnerId),
      inArray(partnerServiceAuthorizationsTable.catalogItemId, serviceIds),
      or(isNull(partnerServiceAuthorizationsTable.locationId), eq(partnerServiceAuthorizationsTable.locationId, station.id)),
      currentAuthorization,
    ))).map((row) => row.id));
  return serviceIds.filter((id) => !granted.has(id));
}

/** Station wash models whose platform model the station's partner may not use. */
export async function unauthorizedModels(reader: Reader, station: Station, washModelIds: string[]) {
  if (!station.partnerId || !washModelIds.length) return [];
  const now = new Date();
  const models = await reader.select({ id: washModelsTable.id, name: washModelsTable.modelName, code: washModelsTable.platformModelCode })
    .from(washModelsTable).where(inArray(washModelsTable.id, washModelIds));
  const codes = models.flatMap((model) => model.code ? [model.code] : []);
  const granted = new Set(codes.length ? (await reader.select({ code: partnerWashModelPermissionsTable.platformModelCode })
    .from(partnerWashModelPermissionsTable).where(and(
      eq(partnerWashModelPermissionsTable.partnerId, station.partnerId),
      inArray(partnerWashModelPermissionsTable.platformModelCode, codes),
      eq(partnerWashModelPermissionsTable.permissionStatus, "active"),
      lte(partnerWashModelPermissionsTable.validFrom, now),
      or(isNull(partnerWashModelPermissionsTable.validTo), gte(partnerWashModelPermissionsTable.validTo, now)),
    ))).map((row) => row.code) : []);
  return models.filter((model) => model.code && !granted.has(model.code));
}

export type PartnerRightIssue = {
  kind: "service" | "wash_model" | "contract";
  partnerId: string; partnerName: string;
  locationId: string | null; locationName: string | null;
  code: string; name: string;
};

/** What partners do today without a matching right. Reported only: nothing is switched off. */
export async function partnerRightsReview(partnerIds: string[] | null): Promise<PartnerRightIssue[]> {
  if (partnerIds && !partnerIds.length) return [];
  const own = partnerIds ? inArray(partnersTable.id, partnerIds) : undefined;
  const station = { partnerId: partnersTable.id, partnerName: partnersTable.partnerName, locationId: locationsTable.id, locationName: locationsTable.locationName };
  const [services, models, contracts] = await Promise.all([
    db.selectDistinct({ ...station, code: serviceCatalogItemsTable.code, name: serviceCatalogItemsTable.name })
      .from(locationServiceAssignmentsTable)
      .innerJoin(locationsTable, eq(locationsTable.id, locationServiceAssignmentsTable.locationId))
      .innerJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
      .innerJoin(serviceCatalogItemsTable, eq(serviceCatalogItemsTable.id, locationServiceAssignmentsTable.catalogItemId))
      .leftJoin(partnerServiceAuthorizationsTable, and(
        eq(partnerServiceAuthorizationsTable.partnerId, partnersTable.id),
        eq(partnerServiceAuthorizationsTable.catalogItemId, serviceCatalogItemsTable.id),
        or(isNull(partnerServiceAuthorizationsTable.locationId), eq(partnerServiceAuthorizationsTable.locationId, locationsTable.id)),
        currentAuthorization,
      ))
      .where(and(own, eq(serviceCatalogItemsTable.itemType, "service"),
        eq(locationServiceAssignmentsTable.enabled, true), eq(locationServiceAssignmentsTable.status, "active"),
        or(isNull(locationServiceAssignmentsTable.effectiveTo), gte(locationServiceAssignmentsTable.effectiveTo, vietnamToday)),
        isNull(partnerServiceAuthorizationsTable.id))),
    db.selectDistinct({ ...station, code: platformWashModelsTable.modelCode, name: platformWashModelsTable.modelName })
      .from(locationWashModelsTable)
      .innerJoin(locationsTable, eq(locationsTable.id, locationWashModelsTable.locationId))
      .innerJoin(partnersTable, eq(partnersTable.id, locationsTable.partnerId))
      .innerJoin(washModelsTable, eq(washModelsTable.id, locationWashModelsTable.washModelId))
      .innerJoin(platformWashModelsTable, eq(platformWashModelsTable.modelCode, washModelsTable.platformModelCode))
      .leftJoin(partnerWashModelPermissionsTable, and(
        eq(partnerWashModelPermissionsTable.partnerId, partnersTable.id),
        eq(partnerWashModelPermissionsTable.platformModelCode, platformWashModelsTable.modelCode),
        eq(partnerWashModelPermissionsTable.permissionStatus, "active"),
        lte(partnerWashModelPermissionsTable.validFrom, sql`now()`),
        or(isNull(partnerWashModelPermissionsTable.validTo), gte(partnerWashModelPermissionsTable.validTo, sql`now()`)),
      ))
      .where(and(own, eq(locationWashModelsTable.enabled, true), eq(locationWashModelsTable.status, "active"),
        or(isNull(locationWashModelsTable.effectiveTo), gte(locationWashModelsTable.effectiveTo, vietnamToday)),
        isNull(partnerWashModelPermissionsTable.id))),
    db.selectDistinct({ partnerId: partnersTable.id, partnerName: partnersTable.partnerName, code: businessModelsTable.code, name: businessModelsTable.name })
      .from(partnersTable)
      .innerJoin(businessModelsTable, eq(businessModelsTable.partnerTypeCode, partnersTable.partnerTypeCode))
      .innerJoin(locationsTable, and(eq(locationsTable.partnerId, partnersTable.id), isNotNull(locationsTable.partnerId)))
      .leftJoin(franchiseContractsTable, and(
        eq(franchiseContractsTable.partnerId, partnersTable.id),
        eq(franchiseContractsTable.status, "active"),
        lte(franchiseContractsTable.effectiveFrom, vietnamToday),
        or(isNull(franchiseContractsTable.effectiveTo), gte(franchiseContractsTable.effectiveTo, vietnamToday)),
      ))
      .where(and(own, eq(partnersTable.status, "active"), eq(businessModelsTable.requiresContract, true), isNull(franchiseContractsTable.id))),
  ]);
  return [
    ...services.map((row) => ({ kind: "service" as const, ...row })),
    ...models.map((row) => ({ kind: "wash_model" as const, ...row })),
    ...contracts.map((row) => ({ kind: "contract" as const, locationId: null, locationName: null, ...row })),
  ].sort((a, b) => a.partnerName.localeCompare(b.partnerName, "vi") || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, "vi"));
}
