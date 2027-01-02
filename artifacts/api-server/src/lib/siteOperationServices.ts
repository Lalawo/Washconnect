import { and, eq, inArray } from "drizzle-orm";
import { db, locationsTable, serviceCatalogItemsTable, washServicesTable } from "@workspace/db";
import { serviceSlug, stationServices } from "./stationServices";

/**
 * Builds the branch-level operational service list (used by the kiosk, check-in, order confirmation and pricing at the
 * counter) from what the station can sell right now, see stationServices. Catalog services no longer offered are
 * deactivated, never deleted; services created directly for the branch are not touched.
 */
export async function syncSiteOperationServices(branchId: number) {
  const [location] = await db.select({ id: locationsTable.id }).from(locationsTable)
    .where(eq(locationsTable.legacyBranchId, branchId)).limit(1);
  if (!location) return;
  const state = await stationServices(db, location.id);
  if (!state?.hasModels || !state.hasVehicles) return;

  const offered: string[] = [];
  await db.transaction(async (tx) => {
    for (const [index, service] of state.services.entries()) {
      const offers = service.offers.filter((offer) => offer.available);
      if (!offers.length) continue;
      const code = serviceSlug(service.code);
      offered.push(code);
      const pricingRules = offers.map((offer) => ({
        vehicleType: offer.vehicleClass as "motorcycle" | "car" | "commercial", mode: offer.mode, price: offer.price!, vehicleTypeCode: offer.vehicleTypeCode,
      }));
      const values = {
        name: service.name,
        description: service.description,
        price: String(offers[0]!.price),
        vehicleTypes: [...new Set(pricingRules.map((rule) => rule.vehicleType))],
        modes: [...new Set(pricingRules.map((rule) => rule.mode))],
        pricingRules,
        salesChannels: service.salesChannels as string[],
        isActive: true,
        sortOrder: index,
        updatedAt: new Date(),
      };
      const [existing] = await tx.select({ id: washServicesTable.id }).from(washServicesTable)
        .where(and(eq(washServicesTable.branchId, branchId), eq(washServicesTable.code, code))).limit(1);
      if (existing) await tx.update(washServicesTable).set(values).where(eq(washServicesTable.id, existing.id));
      else await tx.insert(washServicesTable).values({ ...values, branchId, code });
    }
    // Only rows this sync manages (codes derived from the service catalog) are retired.
    // Branch services created by hand at the counter are left alone.
    const catalogCodes = (await tx.select({ code: serviceCatalogItemsTable.code }).from(serviceCatalogItemsTable))
      .map((row) => serviceSlug(row.code));
    const retired = [...new Set(catalogCodes)].filter((code) => !offered.includes(code));
    if (retired.length) {
      await tx.update(washServicesTable).set({ isActive: false, updatedAt: new Date() }).where(and(
        eq(washServicesTable.branchId, branchId),
        inArray(washServicesTable.code, retired),
      ));
    }
  });
}
