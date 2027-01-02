import { Router, type IRouter } from "express";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import {
  auditLogsTable,
  branchesTable,
  db,
  locationBaysTable,
  locationLanesTable,
  locationOperatingHoursTable,
  locationServiceAssignmentsTable,
  locationStatusHistoriesTable,
  locationsTable,
  locationWashModelsTable,
  locationZonesTable,
  organizationsTable,
  partnerBrandsTable,
  partnersTable,
  partnerServiceAuthorizationsTable,
  partnerWashModelPermissionsTable,
  siteAddressesTable,
  siteBayWashModelsTable,
  deviceRequirementAssignmentsTable, resourceValidationRecordsTable, siteDevelopmentTaskEventsTable, siteDevelopmentTasksTable, stationResourceChangeRequestsTable,
  stationResourceGenerationsTable, stationResourceItemsTable, washMachinesTable,
  siteConfigurationTemplateApplicationsTable,
  siteSetupProgressTable,
  siteWashModelVehicleTypesTable,
  userDataScopesTable,
} from "@workspace/db";
import { DeletePartnersBody, DeletePartnersResponse, DeleteSitesBody, DeleteSitesResponse } from "@workspace/api-zod";
import { requirePermission, type AccessContext } from "../lib/access-control";

// Permanent removal of partners and stations that were never used. Only setup
// data goes with them. Anything else that points at the record (visits, money,
// prices, contracts, accounts, devices) keeps it: foreign keys without a
// cascade refuse the delete, and links the database would not refuse are
// checked by hand below.

const router: IRouter = Router();
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Deleted = { name: string; before: Record<string, unknown> };
class Blocked extends Error {}

const IN_USE = "Đã có dữ liệu liên quan (hợp đồng, giá, hồ sơ, lượt rửa, thanh toán…). Hãy chuyển sang Tạm ngưng thay vì xoá.";

function isForeignKeyViolation(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 5) return false;
  const value = error as { code?: unknown; cause?: unknown };
  return value.code === "23503" || isForeignKeyViolation(value.cause, depth + 1);
}

async function refuseIfAccountsLinked(tx: Tx, scopeType: "PARTNER" | "LOCATION", id: string) {
  const [linked] = await tx.select({ total: count() }).from(userDataScopesTable).where(and(
    eq(userDataScopesTable.scopeType, scopeType), eq(userDataScopesTable.scopeId, id), eq(userDataScopesTable.status, "active"),
  ));
  if (linked!.total) throw new Blocked("Còn tài khoản đang được cấp quyền; hãy thu hồi quyền trước.");
}

async function deleteSite(tx: Tx, id: string): Promise<Deleted> {
  const [site] = await tx.select().from(locationsTable).where(eq(locationsTable.id, id)).for("update");
  if (!site) throw new Blocked("Không tìm thấy trạm.");
  const [opened] = await tx.select({ total: count() }).from(locationStatusHistoriesTable)
    .where(and(eq(locationStatusHistoriesTable.locationId, id), eq(locationStatusHistoriesTable.nextStatus, "active")));
  if (!["unassigned", "setup", "ready"].includes(site.status) || opened!.total) {
    throw new Blocked("Trạm đã hoặc đang hoạt động; chỉ xoá được trạm chưa khai trương.");
  }
  await refuseIfAccountsLinked(tx, "LOCATION", id);
  const branchId = site.legacyBranchId;
  if (branchId !== null) {
    // Tables without a foreign key, or whose rows would vanish or lose their branch silently.
    const result = await tx.execute(sql`select
      exists (select 1 from devices where branch_id = ${branchId})
      or exists (select 1 from device_events where branch_id = ${branchId})
      or exists (select 1 from device_maintenance where branch_id = ${branchId}) as devices,
      exists (select 1 from wash_services where branch_id = ${branchId})
      or exists (select 1 from service_package_branches where branch_id = ${branchId})
      or exists (select 1 from branch_settlement_terms where branch_id = ${branchId})
      or exists (select 1 from customer_business_locations where linked_branch_id = ${branchId})
      or exists (select 1 from package_ledger where branch_id = ${branchId})
      or exists (select 1 from payment_webhook_events where branch_id = ${branchId}) as records`);
    const used = result.rows[0] as { devices: boolean; records: boolean };
    if (used.devices) throw new Blocked("Trạm còn thiết bị hoặc lịch sử thiết bị.");
    if (used.records) throw new Blocked(IN_USE);
  }
  const recognition = await tx.execute(sql`select
    exists (select 1 from anpr_review_decisions where location_id = ${id})
    or exists (select 1 from vehicle_recognition_results where location_id = ${id}) as used`);
  if ((recognition.rows[0] as { used: boolean }).used) throw new Blocked(IN_USE);

  // Generated resources go with a station that never opened. A station with paired devices was refused above.
  const items = tx.select({ id: stationResourceItemsTable.id }).from(stationResourceItemsTable).where(eq(stationResourceItemsTable.locationId, id));
  await tx.delete(deviceRequirementAssignmentsTable).where(inArray(deviceRequirementAssignmentsTable.itemId, items));
  await tx.delete(resourceValidationRecordsTable).where(eq(resourceValidationRecordsTable.locationId, id));
  await tx.delete(stationResourceItemsTable).where(eq(stationResourceItemsTable.locationId, id));
  await tx.delete(stationResourceGenerationsTable).where(eq(stationResourceGenerationsTable.locationId, id));
  await tx.delete(stationResourceChangeRequestsTable).where(eq(stationResourceChangeRequestsTable.locationId, id));
  await tx.delete(washMachinesTable).where(eq(washMachinesTable.locationId, id));
  const tasks = tx.select({ id: siteDevelopmentTasksTable.id }).from(siteDevelopmentTasksTable)
    .where(and(eq(siteDevelopmentTasksTable.locationId, id), eq(siteDevelopmentTasksTable.taskType, "installation")));
  await tx.delete(siteDevelopmentTaskEventsTable).where(inArray(siteDevelopmentTaskEventsTable.taskId, tasks));
  await tx.delete(siteDevelopmentTasksTable).where(inArray(siteDevelopmentTasksTable.id, tasks));

  const bays = tx.select({ id: locationBaysTable.id }).from(locationBaysTable).where(eq(locationBaysTable.locationId, id));
  const models = tx.select({ id: locationWashModelsTable.id }).from(locationWashModelsTable).where(eq(locationWashModelsTable.locationId, id));
  await tx.delete(siteBayWashModelsTable).where(inArray(siteBayWashModelsTable.bayId, bays));
  await tx.delete(siteWashModelVehicleTypesTable).where(inArray(siteWashModelVehicleTypesTable.assignmentId, models));
  for (const table of [
    locationBaysTable, locationZonesTable, locationLanesTable, locationWashModelsTable, locationOperatingHoursTable,
    locationServiceAssignmentsTable, locationStatusHistoriesTable, siteSetupProgressTable, siteConfigurationTemplateApplicationsTable,
  ]) await tx.delete(table).where(eq(table.locationId, id));
  await tx.delete(partnerServiceAuthorizationsTable).where(eq(partnerServiceAuthorizationsTable.locationId, id));
  await tx.delete(siteAddressesTable).where(eq(siteAddressesTable.siteId, id));
  await tx.delete(locationsTable).where(eq(locationsTable.id, id));
  if (branchId !== null) await tx.delete(branchesTable).where(eq(branchesTable.id, branchId));
  return {
    name: site.locationName,
    before: { locationCode: site.locationCode, locationName: site.locationName, partnerId: site.partnerId, provinceId: site.provinceId, address: site.address },
  };
}

async function deletePartner(tx: Tx, id: string): Promise<Deleted> {
  const [partner] = await tx.select().from(partnersTable).where(eq(partnersTable.id, id)).for("update");
  if (!partner) throw new Blocked("Không tìm thấy đối tác.");
  const [sites] = await tx.select({ total: count() }).from(locationsTable).where(eq(locationsTable.partnerId, id));
  if (sites!.total) throw new Blocked(`Đối tác còn ${sites!.total} trạm; hãy xoá các trạm trước.`);
  await refuseIfAccountsLinked(tx, "PARTNER", id);
  await tx.delete(partnerBrandsTable).where(eq(partnerBrandsTable.partnerId, id));
  // Rights of a partner that never had a station are settings, not history.
  await tx.delete(partnerServiceAuthorizationsTable).where(eq(partnerServiceAuthorizationsTable.partnerId, id));
  await tx.delete(partnerWashModelPermissionsTable).where(eq(partnerWashModelPermissionsTable.partnerId, id));
  await tx.delete(partnersTable).where(eq(partnersTable.id, id));

  // The import gives each partner its own organization under the same code.
  const [organization] = await tx.select().from(organizationsTable).where(eq(organizationsTable.id, partner.organizationId));
  if (organization?.organizationCode === partner.partnerCode) {
    const [scopes] = await tx.select({ total: count() }).from(userDataScopesTable)
      .where(and(eq(userDataScopesTable.scopeType, "ORGANIZATION"), eq(userDataScopesTable.scopeId, organization.id)));
    if (!scopes!.total) {
      try {
        await tx.transaction((inner) => inner.delete(organizationsTable).where(eq(organizationsTable.id, organization.id)));
      } catch (error) {
        if (!isForeignKeyViolation(error)) throw error; // still used elsewhere: keep it
      }
    }
  }
  return { name: partner.partnerName, before: { partnerCode: partner.partnerCode, partnerName: partner.partnerName, organizationId: partner.organizationId } };
}

async function deleteAll(kind: "partner" | "location", ids: string[], actorId: string) {
  const results: Array<{ id: string; deleted: boolean; error: string | null }> = [];
  for (const id of new Set(ids)) {
    try {
      await db.transaction(async (tx) => {
        const { before } = kind === "partner" ? await deletePartner(tx, id) : await deleteSite(tx, id);
        await tx.insert(auditLogsTable).values({
          userId: actorId, portalType: "super_admin", action: "delete", module: "tenancy", entityType: kind, entityId: id, beforeData: before,
        });
      });
      results.push({ id, deleted: true, error: null });
    } catch (error) {
      if (!(error instanceof Blocked) && !isForeignKeyViolation(error)) throw error;
      results.push({ id, deleted: false, error: error instanceof Blocked ? error.message : IN_USE });
    }
  }
  return { deletedCount: results.filter(({ deleted }) => deleted).length, results };
}

const superAdmin = requirePermission("tenancy.write", { platformOnly: true });

router.post("/v1/tenancy/partners/delete", superAdmin, async (req, res): Promise<void> => {
  const parsed = DeletePartnersBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const actor = (res.locals.accessContext as AccessContext).user.id;
  res.json(DeletePartnersResponse.parse(await deleteAll("partner", parsed.data.ids, actor)));
});

router.post("/v1/tenancy/locations/delete", superAdmin, async (req, res): Promise<void> => {
  const parsed = DeleteSitesBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const actor = (res.locals.accessContext as AccessContext).user.id;
  res.json(DeleteSitesResponse.parse(await deleteAll("location", parsed.data.ids, actor)));
});

export default router;
