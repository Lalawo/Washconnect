import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import {
  appUsersTable, auditLogsTable, db, franchiseContractsTable, locationServiceAssignmentsTable, locationsTable, locationWashModelsTable, organizationsTable,
  partnersTable, partnerServiceAuthorizationsTable, partnerWashModelPermissionsTable, rolesTable, serviceCatalogItemsTable, washModelsTable,
} from "@workspace/db";
import { grantAccess } from "../src/lib/accessGrants";
import { unauthorizedModels } from "../src/lib/partnerRights";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import locationConfigurationRouter from "../src/routes/locationConfiguration";
import partnerRightsRouter from "../src/routes/partnerRights";
import tenancyRouter from "../src/routes/tenancy";

const run = crypto.randomUUID().slice(0, 8).toUpperCase();
const rights = "/v1/tenancy/partner-service-authorizations";
type Json = Record<string, any>;
let server: ReturnType<ReturnType<typeof express>["listen"]>, base = "";
const users: Record<string, string> = {}, partners: Record<string, string> = {}, stations: Record<string, string> = {}, services: Record<string, string> = {};
const organizations: string[] = [];

async function call(path: string, method = "GET", body?: unknown, as = "root") {
  const response = await fetch(`${base}${path}`, {
    method, headers: { "content-type": "application/json", "x-test-user": users[as]! },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as Json };
}
const offer = (station: string, keys: string[], as = "partner") => call(`/v1/tenancy/locations/${stations[station]}/service-assignments`, "PUT", {
  assignments: keys.map((key) => ({ catalogItemId: services[key], enabled: true, effectiveFrom: "2026-01-01", status: "active" })),
}, as);

before(async () => {
  await syncBuiltInAccessControl();
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `PR-${run}`, organizationName: "Rights" }).returning();
  organizations.push(organization!.id);
  for (const key of ["own", "other"]) {
    const [partner] = await db.insert(partnersTable).values({ organizationId: organization!.id, partnerCode: `PR-${key}-${run}`, partnerName: `Partner ${key}`, partnerTypeCode: "FRANCHISE" }).returning();
    partners[key] = partner!.id;
  }
  for (const [key, owner] of [["a", "own"], ["b", "own"], ["c", "other"]] as const) {
    const [station] = await db.insert(locationsTable).values({ partnerId: partners[owner], locationCode: `PR-${key}-${run}`, locationName: `Station ${key}`, address: "A", status: "active" }).returning();
    stations[key] = station!.id;
  }
  for (const key of ["foam", "wax", "old"]) {
    const [service] = await db.insert(serviceCatalogItemsTable).values({ code: `PR-${key.toUpperCase()}-${run}`, name: `Service ${key}`, itemType: "service" }).returning();
    services[key] = service!.id;
  }
  for (const [name, roleCode, scopeType, scopeId] of [["root", "platform_super_admin", "PLATFORM", null], ["partner", "partner_admin", "PARTNER", partners.own]] as const) {
    const [user] = await db.insert(appUsersTable).values({ clerkUserId: `rights-${name}-${run}`, email: `${name}-${run}@rights.test`.toLowerCase(), displayName: name, status: "active" }).returning();
    users[name] = user!.id;
    const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, roleCode));
    await db.transaction((tx) => grantAccess(tx, { userId: user!.id, roleId: role!.id, scopeType, scopeId: scopeId ?? null, accessLevel: "ADMIN", grantedBy: null }));
  }
  const app = express();
  app.use(express.json());
  app.use(async (req, res, next) => {
    const [user] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, String(req.header("x-test-user"))));
    res.locals.appUser = user; next();
  });
  app.use("/api", tenancyRouter, partnerRightsRouter, locationConfigurationRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  server?.close();
  const own = Object.values(partners), places = Object.values(stations);
  await db.delete(auditLogsTable).where(inArray(auditLogsTable.userId, Object.values(users)));
  await db.delete(franchiseContractsTable).where(inArray(franchiseContractsTable.partnerId, own));
  await db.delete(partnerServiceAuthorizationsTable).where(inArray(partnerServiceAuthorizationsTable.partnerId, own));
  await db.delete(partnerWashModelPermissionsTable).where(inArray(partnerWashModelPermissionsTable.partnerId, own));
  await db.delete(locationServiceAssignmentsTable).where(inArray(locationServiceAssignmentsTable.locationId, places));
  await db.delete(locationWashModelsTable).where(inArray(locationWashModelsTable.locationId, places));
  await db.delete(serviceCatalogItemsTable).where(inArray(serviceCatalogItemsTable.id, Object.values(services)));
  await db.delete(appUsersTable).where(inArray(appUsersTable.id, Object.values(users)));
  await db.delete(locationsTable).where(inArray(locationsTable.id, places));
  await db.delete(partnersTable).where(inArray(partnersTable.organizationId, organizations));
  await db.delete(organizationsTable).where(inArray(organizationsTable.id, organizations));
});

test("the three business models exist and only the platform administrator edits them", async () => {
  const { body } = await call("/v1/tenancy/business-models", "GET", undefined, "partner");
  assert.deepEqual((body as unknown as Json[]).map((row) => [row.code, row.partnerTypeCode]), [["BM01", "COMPANY_OWNED"], ["BM02", "MANAGED_OPERATOR"], ["BM03", "FRANCHISE"]]);
  assert.equal((await call("/v1/tenancy/business-models/BM01", "PATCH", { name: "Không được" }, "partner")).status, 403);
});

test("an organization and its partners share one business model", async () => {
  assert.equal((await call(`/v1/tenancy/organizations/${organizations[0]}`, "PATCH", { businessModelCode: "BM01" })).status, 409, "its partners are franchisees");
  const taxCode = `9${Date.now() % 1_000_000_000}`.padEnd(10, "0");
  const set = await call(`/v1/tenancy/organizations/${organizations[0]}`, "PATCH", { businessModelCode: "BM03", taxCode, legalRepresentative: "Nguyễn A", address: "Hà Nội" });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.legalRepresentative, "Nguyễn A");
  assert.equal((await call("/v1/tenancy/partners", "POST", { organizationId: organizations[0], partnerCode: `PX-${run}`, partnerName: "Wrong model", partnerTypeCode: "MANAGED_OPERATOR" })).status, 409);
  assert.equal((await call(`/v1/tenancy/partners/${partners.own}`, "PATCH", { partnerTypeCode: "COMPANY_OWNED" })).status, 409);
  const second = await call("/v1/tenancy/organizations", "POST", { organizationCode: `PS-${run}`, organizationName: "Second", businessModelCode: "BM02" });
  assert.equal(second.status, 201);
  organizations.push(second.body.id);
  assert.equal((await call(`/v1/tenancy/organizations/${second.body.id}`, "PATCH", { taxCode })).status, 409, "a tax code belongs to one organization");
});

test("a station can only start a service its partner is authorized for", async () => {
  const refused = await offer("a", ["foam"]);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, "PARTNER_SERVICE_NOT_AUTHORIZED");
  assert.equal((await offer("a", ["foam"], "root")).status, 409, "the administrator grants the right first, too");
  assert.equal((await call(rights, "POST", { partnerId: partners.own, catalogItemIds: [services.foam] }, "partner")).status, 403);
  assert.equal((await call(rights, "POST", { partnerId: partners.own, catalogItemIds: [services.foam], locationId: stations.c })).status, 400, "a station of another partner");

  const grant = await call(rights, "POST", { partnerId: partners.own, catalogItemIds: [services.foam], locationId: stations.a });
  assert.deepEqual(grant.body, { granted: 1, skipped: 0 });
  assert.deepEqual((await call(rights, "POST", { partnerId: partners.own, catalogItemIds: [services.foam], locationId: stations.a })).body, { granted: 0, skipped: 1 });
  assert.equal((await offer("a", ["foam"])).status, 200);
  assert.equal((await offer("b", ["foam"])).status, 409, "the right covers station a only");
  await call(rights, "POST", { partnerId: partners.own, catalogItemIds: [services.foam, services.wax] });
  assert.equal((await offer("b", ["foam", "wax"])).status, 200);
});

test("a right that a station still needs cannot be revoked", async () => {
  const { body } = await call(`${rights}?partnerId=${partners.own}`);
  const rows = body as unknown as Json[];
  const wax = rows.find((row) => row.catalogItemId === services.wax)!, stationFoam = rows.find((row) => row.catalogItemId === services.foam && row.locationId)!;
  assert.equal((await call(`${rights}/${wax.id}`, "PATCH", { status: "revoked" })).status, 400, "a reason is required");
  const used = await call(`${rights}/${wax.id}`, "PATCH", { status: "revoked", revokedReason: "Hết hợp tác" });
  assert.equal(used.status, 409);
  assert.match(used.body.error, /Station b/);
  assert.equal((await call(`${rights}/${stationFoam.id}`, "PATCH", { status: "revoked", revokedReason: "Đã có quyền chung" })).status, 200, "the network right still covers station a");
  assert.equal((await offer("b", ["foam"])).status, 200);
  const revoked = await call(`${rights}/${wax.id}`, "PATCH", { status: "revoked", revokedReason: "Hết hợp tác" });
  assert.equal(revoked.body.status, "revoked");
  assert.equal((await offer("b", ["foam", "wax"])).status, 409);
});

test("what already runs is kept and shown for review, inside the caller's scope", async () => {
  await db.insert(locationServiceAssignmentsTable).values({ locationId: stations.c!, catalogItemId: services.old!, effectiveFrom: "2026-01-01" });
  await db.insert(locationServiceAssignmentsTable).values({ locationId: stations.b!, catalogItemId: services.old!, effectiveFrom: "2026-01-01" });
  assert.equal((await offer("b", ["foam", "old"])).status, 200, "a service already on sale stays");
  const [model] = await db.select().from(washModelsTable).where(eq(washModelsTable.platformModelCode, "WASH_SELF_SERVICE")).limit(1);
  if (model) {
    await db.insert(locationWashModelsTable).values({ locationId: stations.a!, washModelId: model.id, effectiveFrom: "2026-01-01" });
    assert.deepEqual((await unauthorizedModels(db, { id: stations.a!, partnerId: partners.own! }, [model.id])).map((row) => row.id), [model.id]);
  }
  const review = async (as: string) => (await call("/v1/tenancy/partner-rights-review", "GET", undefined, as)).body as unknown as Json[];
  const mine = await review("partner");
  assert.ok(mine.some((row) => row.kind === "service" && row.locationId === stations.b && row.code === `PR-OLD-${run}`));
  assert.ok(mine.some((row) => row.kind === "contract" && row.partnerId === partners.own), "a franchise without a contract");
  if (model) assert.ok(mine.some((row) => row.kind === "wash_model" && row.locationId === stations.a));
  assert.ok(mine.every((row) => row.partnerId === partners.own));
  assert.ok((await review("root")).some((row) => row.partnerId === partners.other));
  assert.deepEqual((await call(`${rights}?partnerId=${partners.other}`, "GET", undefined, "partner")).body, []);
  await db.insert(franchiseContractsTable).values({ partnerId: partners.own!, contractNumber: `PR-${run}`, contractType: "partnership", status: "active", effectiveFrom: "2026-01-01" });
  assert.ok(!(await review("partner")).some((row) => row.kind === "contract"));
});
