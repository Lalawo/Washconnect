import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { after, before, test } from "node:test";
import express from "express";
import { clerkMiddleware } from "@clerk/express";
import { asc, eq, inArray, sql } from "drizzle-orm";
import {
  appUsersTable, auditLogsTable, db, franchiseLocationMilestonesTable as milestones,
  franchiseLocationProposalsTable as proposals, locationsTable as locations,
  countriesTable, organizationsTable, partnersTable, provincesTable, regionsTable, siteCostsTable as costs,
  siteDocumentsTable as docs, siteDossierEventsTable as events, siteDossiersTable as dossiers,
} from "@workspace/db";
import { createSiteDossiersRouter } from "../src/routes/siteDossiers";
import { resolveDossierTarget } from "../src/lib/siteDossierAccess";
import type { AccessContext } from "../src/lib/access-control";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import type { SiteDocumentStorage } from "../src/lib/siteDocumentStorage";

const run = crypto.randomUUID();
const payload = Buffer.from("%PDF-1.7\nTEST dossier document\n%%EOF");
const storage: SiteDocumentStorage = {
  async reserve() { return { uploadURL: "https://upload.example.invalid/test", objectPath: `/objects/test/${crypto.randomUUID()}` }; },
  async seal(input) {
    assert.equal(input.size, payload.byteLength);
    return `/objects/sealed/${input.id}`;
  },
  async read(path) { assert.match(path, /^\/objects\/sealed\//); return Readable.from(payload); },
};
let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let base = "";
let partnerId = "";
let outsidePartner = "";
let organizationId = "";
let internalSite = "";
let siblingSite = "";
let externalSite = "";
let proposalId = "";
let foreignProposalId = "";
let milestoneId = "";
let foreignMilestoneId = "";
let ready = false;
let originalEnv: string | undefined;
const root = "/v1/franchise/site-development";
const dossierIds: string[] = [];
let createdPartnerId = "";
let createdOrganizationId = "";
let createdProvinceId = "";
let createdRegionId = "";

async function request(portal: "partner" | "super_admin" | undefined, path: string, method = "GET", body?: unknown) {
  const response = await fetch(base + path, {
    method, headers: { "content-type": "application/json", ...(portal ? { "x-washconnect-dev-portal": portal } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  const data = response.headers.get("content-type")?.includes("json") ? JSON.parse(bytes.toString()) : null;
  return { status: response.status, data, bytes, headers: response.headers };
}
before(async () => {
  if (process.env.NODE_ENV === "production" || process.env.REPLIT_DEPLOYMENT) throw new Error("Development/test database only.");
  originalEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();
  let [partner] = await db.select({ id: partnersTable.id }).from(partnersTable).where(eq(partnersTable.status, "active"))
    .orderBy(asc(partnersTable.createdAt), asc(partnersTable.id)).limit(1);
  if (!partner) {
    // A clean test database (CI) has no partner yet; the development partner portal uses the oldest active one.
    const suffix = Date.now().toString(36).toUpperCase();
    const [organization] = await db.insert(organizationsTable).values({ organizationCode: `DOSSIER-ORG-${suffix}`, organizationName: "Dossier test organization" }).returning({ id: organizationsTable.id });
    createdOrganizationId = organization!.id;
    [partner] = await db.insert(partnersTable).values({
      organizationId: organization!.id, partnerCode: `DOSSIER-${suffix}`, partnerName: "Dossier test partner",
      status: "active", onboardingStatus: "approved",
    }).returning({ id: partnersTable.id });
    createdPartnerId = partner!.id;
  }
  assert.ok(partner, "An existing development partner is required");
  partnerId = partner.id;
  const app = express();
  app.use(express.json());
  app.use(clerkMiddleware());
  app.use("/api", createSiteDossiersRouter(storage));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  ready = Boolean((await db.execute(sql`select to_regclass('public.site_dossiers') is not null as ready`)).rows[0]?.ready);
});
after(async () => {
  if (server?.listening) { server.close(); await once(server, "close"); }
  if (dossierIds.length) {
    const eventRows = await db.select({ entityId: events.entityId }).from(events).where(inArray(events.dossierId, dossierIds));
    const entityIds = [...dossierIds, ...eventRows.map(e => e.entityId)];
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.entityId, entityIds));
    await db.delete(events).where(inArray(events.dossierId, dossierIds));
    await db.delete(docs).where(inArray(docs.dossierId, dossierIds));
    await db.delete(costs).where(inArray(costs.dossierId, dossierIds));
    await db.delete(dossiers).where(inArray(dossiers.id, dossierIds));
  }
  const proposalIds = [proposalId, foreignProposalId].filter(Boolean);
  if (proposalIds.length) {
    await db.delete(milestones).where(inArray(milestones.proposalId, proposalIds));
    await db.delete(proposals).where(inArray(proposals.id, proposalIds));
  }
  const sites = [internalSite, siblingSite, externalSite].filter(Boolean);
  if (sites.length) await db.delete(locations).where(inArray(locations.id, sites));
  if (outsidePartner) await db.delete(partnersTable).where(eq(partnersTable.id, outsidePartner));
  if (organizationId) await db.delete(organizationsTable).where(eq(organizationsTable.id, organizationId));
  if (originalEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalEnv;
  if (createdPartnerId) await db.delete(partnersTable).where(eq(partnersTable.id, createdPartnerId)).catch(() => undefined);
  if (createdOrganizationId) await db.delete(organizationsTable).where(eq(organizationsTable.id, createdOrganizationId)).catch(() => undefined);
  if (createdProvinceId) await db.delete(provincesTable).where(eq(provincesTable.id, createdProvinceId)).catch(() => undefined);
  if (createdRegionId) await db.delete(regionsTable).where(eq(regionsTable.id, createdRegionId)).catch(() => undefined);
});

test("anonymous access is denied and missing dossier schema is explicit", async () => {
  assert.equal((await request(undefined, `${root}/dossier-targets`)).status, 401);
  const r = await request("partner", `${root}/dossiers/${crypto.randomUUID()}`);
  assert.equal(r.status, ready ? 404 : 503);
  if (!ready) assert.equal(r.data.code, "schema_not_ready");
});

test("site-only access never expands to sibling sites or another partner", async () => {
  const org = (await db.insert(organizationsTable).values({ organizationCode: `DOS-${run}`, organizationName: `TEST dossier ${run}` }).returning())[0]!;
  organizationId = org.id;
  const p = (await db.insert(partnersTable).values({ organizationId, partnerCode: `DOS-${run}`, partnerName: `TEST external ${run}` }).returning())[0]!;
  outsidePartner = p.id;
  const createSite = async (owner: string, suffix: string) => (await db.insert(locations).values({
    partnerId: owner, locationCode: `DOS-${suffix}-${run}`, locationName: `TEST dossier ${suffix}`, address: "TEST address",
  }).returning({ id: locations.id }))[0]!.id;
  internalSite = await createSite(partnerId, "OWN");
  siblingSite = await createSite(partnerId, "SIBLING");
  externalSite = await createSite(outsidePartner, "OUT");
  const actor = (await db.select().from(appUsersTable).where(eq(appUsersTable.clerkUserId, "dev:smartwash-portal:partner")))[0]!;
  const ctx: AccessContext = { user: actor, isPlatformAdmin: false, roles: [], permissions: ["franchise.read", "tenancy.write"],
    scopes: [{ scopeType: "LOCATION", scopeId: internalSite, accessLevel: "VIEW" }], allowedBranchIds: [], allowedBranchAccessLevels: new Map() };
  assert.equal((await resolveDossierTarget(ctx, "site", internalSite)).locationId, internalSite);
  await assert.rejects(resolveDossierTarget(ctx, "site", siblingSite));
  await assert.rejects(resolveDossierTarget(ctx, "site", externalSite));
  await assert.rejects(resolveDossierTarget(ctx, "site", internalSite, true));
  ctx.scopes[0]!.accessLevel = "MANAGE";
  assert.equal((await resolveDossierTarget(ctx, "site", internalSite, true)).locationId, internalSite);
});

test("canonical dossier, cost review, private documents, versions and audit persist", async t => {
  if (!ready) { t.skip("Apply reviewed development migration 0019 using MIGRATION_DATABASE_URL before the persistence test."); return; }
  let province = (await db.select({ id: provincesTable.id }).from(provincesTable).limit(1))[0];
  if (!province) {
    // A clean database (CI) has countries only; proposals need a province.
    const suffix = Date.now().toString(36).toUpperCase();
    const [country] = await db.select({ id: countriesTable.id }).from(countriesTable).where(eq(countriesTable.countryCode, "VN")).limit(1);
    const [region] = await db.insert(regionsTable).values({ regionCode: `DOSSIER-R-${suffix}`, regionName: "Dossier test region" }).returning({ id: regionsTable.id });
    createdRegionId = region!.id;
    [province] = await db.insert(provincesTable).values({ countryId: country!.id, regionId: region!.id, provinceCode: `DOSSIER-P-${suffix}`, provinceName: "Dossier test province" }).returning({ id: provincesTable.id });
    createdProvinceId = province!.id;
  }
  const createProposal = async (owner: string, site: string) => (await db.insert(proposals).values({
    partnerId: owner, locationId: site, locationName: `TEST dossier proposal ${site}`, address: "TEST address",
    provinceId: province.id, plannedOpeningDate: "2099-01-01", status: "approved",
  }).returning())[0]!.id;
  proposalId = await createProposal(partnerId, internalSite);
  foreignProposalId = await createProposal(outsidePartner, externalSite);
  milestoneId = (await db.insert(milestones).values({ proposalId, name: "TEST equipment", plannedDate: "2099-01-01" }).returning())[0]!.id;
  foreignMilestoneId = (await db.insert(milestones).values({ proposalId: foreignProposalId, name: "TEST outside", plannedDate: "2099-01-01" }).returning())[0]!.id;
  const own = await request("partner", `${root}/dossiers`, "POST", { targetType: "proposal", targetId: proposalId });
  assert.equal(own.status, 200);
  const id = own.data.id as string;
  dossierIds.push(id);
  const path = `${root}/dossiers/${id}`;
  assert.equal(own.data.canWrite, true);
  assert.equal(own.data.canReview, false);
  assert.equal((await request("partner", `${root}/dossiers`, "POST", { targetType: "site", targetId: internalSite })).data.id, id);
  const outside = await request("super_admin", `${root}/dossiers`, "POST", { targetType: "site", targetId: externalSite });
  assert.equal(outside.status, 200);
  dossierIds.push(outside.data.id);
  assert.equal((await request("partner", `${root}/dossiers/${outside.data.id}`)).status, 404);
  const input = { title: "TEST equipment estimate", category: "equipment", plannedAmount: 1000000, actualAmount: 800000, milestoneId, notes: "TEST quote" };
  assert.equal((await request("partner", `${path}/costs`, "POST", { ...input, plannedAmount: 0.5 })).status, 400);
  assert.equal((await request("partner", `${path}/costs`, "POST", { ...input, milestoneId: foreignMilestoneId })).status, 400);
  const cost = await request("partner", `${path}/costs`, "POST", input);
  assert.equal(cost.status, 201);
  const costPath = `${path}/costs/${cost.data.id}`;
  assert.equal((await request("partner", `${costPath}/action`, "POST", { action: "submit", version: 1 })).status, 200);
  assert.equal((await request("partner", costPath, "PUT", { ...input, version: 1 })).status, 409);
  assert.equal((await request("partner", `${costPath}/action`, "POST", { action: "approve", version: 2 })).status, 403);
  assert.equal((await request("super_admin", `${costPath}/action`, "POST", { action: "reject", version: 2, note: "" })).status, 400);
  const decisions = await Promise.all([
    request("super_admin", `${costPath}/action`, "POST", { action: "approve", version: 2, note: "TEST approved" }),
    request("super_admin", `${costPath}/action`, "POST", { action: "approve", version: 2, note: "TEST duplicate" }),
  ]);
  assert.deepEqual(decisions.map(r => r.status).sort(), [200, 409]);
  assert.equal((await request("partner", costPath, "PUT", { ...input, version: 3 })).status, 409);
  assert.equal((await request("partner", `${root}/dossiers/${outside.data.id}/costs`, "POST", input)).status, 404);
  const reservation = await request("partner", `${path}/documents`, "POST", { name: "TEST permit.pdf", contentType: "application/pdf", size: payload.length, category: "permit", milestoneId });
  assert.equal(reservation.status, 201);
  assert.equal(reservation.data.objectPath, undefined);
  const documentPath = `${path}/documents/${reservation.data.documentId}`;
  assert.equal((await request("super_admin", `${documentPath}/complete`, "POST")).status, 404);
  assert.equal((await request("partner", `${documentPath}/download`)).status, 404);
  assert.equal((await request("partner", `${documentPath}/complete`, "POST")).data.status, "submitted");
  assert.equal((await request("partner", `${documentPath}/review`, "POST", { action: "approve", version: 2 })).status, 403);
  assert.equal((await request("super_admin", `${documentPath}/review`, "POST", { action: "approve", version: 2 })).data.status, "approved");
  const download = await request("partner", `${documentPath}/download`);
  assert.equal(download.status, 200);
  assert.deepEqual(download.bytes, payload);
  assert.equal(download.headers.get("cache-control"), "private, no-store");
  assert.equal((await request("partner", `${root}/dossiers/${outside.data.id}/documents/${reservation.data.documentId}/download`)).status, 404);
  const detail = await request("partner", path);
  assert.equal(detail.data.approvedBudget, 1000000);
  assert.equal(detail.data.actualTotal, 800000);
  assert.equal(detail.data.documents[0].objectPath, undefined);
  assert.ok(detail.data.history.some((row: { action: string }) => row.action === "document_downloaded"));
  const decisionAudit = await db.select().from(auditLogsTable).where(eq(auditLogsTable.entityId, cost.data.id));
  assert.equal(decisionAudit.filter(row => row.action === "cost_approved").length, 1);
});
