import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { asc, eq, inArray } from "drizzle-orm";
import {
  auditLogsTable,
  brandsTable,
  db,
  locationsTable,
  organizationsTable,
  partnersTable,
  provincesTable,
  regionsTable,
} from "@workspace/db";
import tenancyRouter from "../src/routes/tenancy";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: ReturnType<typeof app.listen> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let scopedPartnerId: string | undefined;
let outsidePartnerId: string | undefined;
let scopedLocationId: string | undefined;
let outsideLocationId: string | undefined;
let testOrganizationIds: string[] = [];
let testCreatedPartnerIds: string[] = [];
let testRegionIds: string[] = [];
let testProvinceIds: string[] = [];
let testBrandIds: string[] = [];
let initialScopedContactName: string | undefined;
const runId = crypto.randomUUID().replaceAll("-", "").slice(0, 12);

async function request(
  portal: "partner" | "super_admin",
  path: string,
  method = "GET",
  body?: unknown,
) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-washconnect-dev-portal": portal,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    response,
    body: text ? JSON.parse(text) as Record<string, unknown> | Array<Record<string, unknown>> : null,
  };
}

async function createOrganizationAndPartner(code: string) {
  const [organization] = await db.insert(organizationsTable).values({
    organizationCode: `TEN-${code}`,
    organizationName: `Tenancy test organization ${code}`,
  }).returning({ id: organizationsTable.id });
  testOrganizationIds.push(organization.id);
  const [partner] = await db.insert(partnersTable).values({
    organizationId: organization.id,
    partnerCode: `TEN-${code}`,
    partnerName: `Tenancy test partner ${code}`,
  }).returning({ id: partnersTable.id });
  testCreatedPartnerIds.push(partner.id);
  return partner.id;
}

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();

  const [existingPartner] = await db.select({
    id: partnersTable.id,
    contactName: partnersTable.contactName,
  })
    .from(partnersTable)
    .where(eq(partnersTable.status, "active"))
    .orderBy(asc(partnersTable.createdAt))
    .limit(1);
  scopedPartnerId = existingPartner?.id ?? await createOrganizationAndPartner(`${runId}-SCOPE`);
  initialScopedContactName = existingPartner?.contactName;
  outsidePartnerId = await createOrganizationAndPartner(`${runId}-OUTSIDE`);

  const [scopedLocation] = await db.insert(locationsTable).values({
    partnerId: scopedPartnerId,
    locationCode: `TEN-${runId}-IN`,
    locationName: "Scoped test location",
    address: "Test address in scope",
    status: "active",
  }).returning({ id: locationsTable.id });
  scopedLocationId = scopedLocation.id;
  const [outsideLocation] = await db.insert(locationsTable).values({
    partnerId: outsidePartnerId,
    locationCode: `TEN-${runId}-OUT`,
    locationName: "Outside test location",
    address: "Test address outside scope",
    status: "active",
  }).returning({ id: locationsTable.id });
  outsideLocationId = outsideLocation.id;

  const app = express();
  app.use(express.json());
  app.use("/api", tenancyRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }

  const auditEntityIds = [
    scopedPartnerId,
    outsidePartnerId,
    scopedLocationId,
    outsideLocationId,
    ...testRegionIds,
    ...testProvinceIds,
    ...testBrandIds,
  ].filter((id): id is string => Boolean(id));
  if (auditEntityIds.length) {
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.entityId, auditEntityIds));
  }
  const locationIds = [scopedLocationId, outsideLocationId].filter((id): id is string => Boolean(id));
  if (locationIds.length) {
    await db.delete(locationsTable).where(inArray(locationsTable.id, locationIds));
  }
  if (testProvinceIds.length) {
    await db.delete(provincesTable).where(inArray(provincesTable.id, testProvinceIds));
  }
  if (testBrandIds.length) {
    await db.delete(brandsTable).where(inArray(brandsTable.id, testBrandIds));
  }
  if (testRegionIds.length) {
    await db.delete(regionsTable).where(inArray(regionsTable.id, testRegionIds));
  }
  if (scopedPartnerId && initialScopedContactName !== undefined) {
    await db.update(partnersTable)
      .set({ contactName: initialScopedContactName })
      .where(eq(partnersTable.id, scopedPartnerId));
  }
  if (testCreatedPartnerIds.length) {
    await db.delete(partnersTable).where(inArray(partnersTable.id, testCreatedPartnerIds));
  }
  if (testOrganizationIds.length) {
    await db.delete(organizationsTable).where(inArray(organizationsTable.id, testOrganizationIds));
  }
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test("partner access is scoped and only permits profile/location edits", async () => {
  assert.ok(scopedPartnerId);
  assert.ok(outsidePartnerId);
  assert.ok(scopedLocationId);
  assert.ok(outsideLocationId);

  const list = await request("partner", "/v1/tenancy/partners");
  assert.equal(list.response.status, 200);
  assert.ok(Array.isArray(list.body));
  const visiblePartnerIds = (list.body as Array<{ id: string }>).map(({ id }) => id);
  assert.ok(visiblePartnerIds.includes(scopedPartnerId));
  assert.ok(!visiblePartnerIds.includes(outsidePartnerId));

  const profileUpdate = await request("partner", `/v1/tenancy/partners/${scopedPartnerId}`, "PATCH", {
    contactName: "Scoped partner contact",
  });
  assert.equal(profileUpdate.response.status, 200);

  const outOfScopePartnerUpdate = await request("partner", `/v1/tenancy/partners/${outsidePartnerId}`, "PATCH", {
    contactName: "Must not be saved",
  });
  assert.equal(outOfScopePartnerUpdate.response.status, 404);

  const forbiddenPartnerStatus = await request("partner", `/v1/tenancy/partners/${scopedPartnerId}`, "PATCH", {
    status: "suspended",
  });
  assert.equal(forbiddenPartnerStatus.response.status, 403);

  const locationUpdate = await request("partner", `/v1/tenancy/locations/${scopedLocationId}`, "PATCH", {
    locationName: "Updated scoped location",
    address: "New scoped address",
  });
  assert.equal(locationUpdate.response.status, 200);

  const outOfScopeLocationUpdate = await request("partner", `/v1/tenancy/locations/${outsideLocationId}`, "PATCH", {
    locationName: "Must not be saved",
  });
  assert.equal(outOfScopeLocationUpdate.response.status, 404);

  const forbiddenReassignment = await request("partner", `/v1/tenancy/locations/${scopedLocationId}`, "PATCH", {
    partnerId: outsidePartnerId,
  });
  assert.equal(forbiddenReassignment.response.status, 403);
});

test("super admin can create, list, and update regions and provinces", async () => {
  const organizationResult = await request("super_admin", "/v1/tenancy/organizations", "POST", {
    organizationCode: `TEN-${runId}-ORG`,
    organizationName: "Tenancy test organization",
  });
  assert.equal(organizationResult.response.status, 201);
  const organization = organizationResult.body as { id: string };
  testOrganizationIds.push(organization.id);

  const organizationUpdate = await request(
    "super_admin",
    `/v1/tenancy/organizations/${organization.id}`,
    "PATCH",
    { organizationName: "Updated test organization", status: "suspended" },
  );
  assert.equal(organizationUpdate.response.status, 200);
  assert.equal((organizationUpdate.body as { status: string }).status, "suspended");

  const partnerResult = await request("super_admin", "/v1/tenancy/partners", "POST", {
    organizationId: organization.id,
    partnerCode: `TEN-${runId}-PARTNER`,
    partnerName: "Tenancy test partner",
  });
  assert.equal(partnerResult.response.status, 201);
  const partner = partnerResult.body as { id: string };
  testCreatedPartnerIds.push(partner.id);
  const partnerUpdate = await request("super_admin", `/v1/tenancy/partners/${partner.id}`, "PATCH", {
    contactName: "Admin contact",
    status: "suspended",
  });
  assert.equal(partnerUpdate.response.status, 200);
  assert.equal((partnerUpdate.body as { status: string }).status, "suspended");

  const brandResult = await request("super_admin", "/v1/tenancy/brands", "POST", {
    brandCode: `TEN-${runId}-BRAND`,
    brandName: "Tenancy test brand",
  });
  assert.equal(brandResult.response.status, 201);
  const brand = brandResult.body as { id: string };
  testBrandIds.push(brand.id);
  const brandUpdate = await request("super_admin", `/v1/tenancy/brands/${brand.id}`, "PATCH", {
    brandName: "Updated test brand",
    status: "suspended",
  });
  assert.equal(brandUpdate.response.status, 200);
  assert.equal((brandUpdate.body as { status: string }).status, "suspended");

  const regionCode = `TEN-${runId}-REGION`;
  const regionResult = await request("super_admin", "/v1/tenancy/regions", "POST", {
    regionCode,
    regionName: "Tenancy test region",
  });
  assert.equal(regionResult.response.status, 201);
  const region = regionResult.body as { id: string };
  testRegionIds.push(region.id);

  const provinceResult = await request("super_admin", "/v1/tenancy/provinces", "POST", {
    regionId: region.id,
    provinceCode: `TEN-${runId}-PROV`,
    provinceName: "Tenancy test province",
  });
  assert.equal(provinceResult.response.status, 201);
  const province = provinceResult.body as { id: string };
  testProvinceIds.push(province.id);

  const listedProvinces = await request("super_admin", `/v1/tenancy/provinces?regionId=${region.id}`);
  assert.equal(listedProvinces.response.status, 200);
  assert.ok(Array.isArray(listedProvinces.body));
  assert.ok((listedProvinces.body as Array<{ id: string }>).some(({ id }) => id === province.id));

  const update = await request("super_admin", `/v1/tenancy/provinces/${province.id}`, "PATCH", {
    provinceName: "Updated test province",
    status: "suspended",
  });
  assert.equal(update.response.status, 200);
  assert.equal((update.body as { status: string }).status, "suspended");
});
