import { and, eq, inArray } from "drizzle-orm";
import { db, locationsTable, platformWashModelsTable, serviceCatalogItemsTable, washServicesTable } from "@workspace/db";
import { siteLaunchState } from "./siteLaunchApproval";

type Mode = "manual" | "self" | "automatic";
type VehicleType = "motorcycle" | "car" | "commercial";

function modeOf(model: { modelCode: string; operatingMethod: string; category: string }): Mode {
  const text = `${model.modelCode} ${model.category} ${model.operatingMethod}`.toUpperCase();
  if (/SELF/.test(text)) return "self";
  if (/AUTOMATIC|TỰ ĐỘNG|TU DONG/.test(text)) return "automatic";
  return "manual";
}

/**
 * Builds the branch-level operational service list (used by check-in, order
 * confirmation and pricing at the counter) from the site configuration:
 * assigned services, their winning approved price, the site's wash models and
 * vehicle types. Catalog services no longer offered are deactivated, never deleted;
 * services created directly for the branch are not touched.
 */
export async function syncSiteOperationServices(branchId: number) {
  const [location] = await db.select({ id: locationsTable.id }).from(locationsTable)
    .where(eq(locationsTable.legacyBranchId, branchId)).limit(1);
  if (!location) return;
  const state = await siteLaunchState(location.id);
  if (!state) return;
  const { services, prices, platformModelCodes, vehicleTypeCodes } = state.operational;
  const models = platformModelCodes.length
    ? await db.select({
      modelCode: platformWashModelsTable.modelCode,
      operatingMethod: platformWashModelsTable.operatingMethod,
      category: platformWashModelsTable.category,
    }).from(platformWashModelsTable).where(inArray(platformWashModelsTable.modelCode, platformModelCodes))
    : [];
  const modes = [...new Set(models.map(modeOf))];
  const vehicleTypes = [...new Set(vehicleTypeCodes.map((code): VehicleType => code === "MOTORCYCLE" ? "motorcycle" : "car"))];
  if (!modes.length || !vehicleTypes.length) return;

  const offered: string[] = [];
  await db.transaction(async (tx) => {
    for (const [index, service] of services.entries()) {
      const price = prices.find((record) => record.catalogItemId === service.id);
      if (!price) continue;
      const code = service.code.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
      offered.push(code);
      const values = {
        name: service.name,
        description: service.description ?? "",
        price: String(price.price),
        vehicleTypes,
        modes,
        pricingRules: [],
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
      .map((row) => row.code.toLowerCase().replace(/[^a-z0-9-]+/g, "-"));
    const retired = [...new Set(catalogCodes)].filter((code) => !offered.includes(code));
    if (retired.length) {
      await tx.update(washServicesTable).set({ isActive: false, updatedAt: new Date() }).where(and(
        eq(washServicesTable.branchId, branchId),
        inArray(washServicesTable.code, retired),
      ));
    }
  });
}
