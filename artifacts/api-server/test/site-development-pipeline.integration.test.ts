import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { asc, eq, inArray } from "drizzle-orm";
import {
  auditLogsTable, countriesTable, db, franchiseLocationMilestonesTable, franchiseLocationProposalEventsTable, franchiseLocationProposalsTable, locationsTable, locationStatusHistoriesTable,
  organizationsTable, partnersTable, provincesTable, regionsTable, siteCostsTable, siteDevelopmentTasksTable, siteDossiersTable,
} from "@workspace/db";
import siteDevelopmentRouter from "../src/routes/siteDevelopment";
import proposalsRouter from "../src/routes/franchiseLocationDevelopment";
import pipelineRouter from "../src/routes/siteDevelopmentPipeline";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { developmentStage } from "../src/lib/siteDevelopmentPolicy";

type Row = Record<string, unknown>;
const run = crypto.randomUUID().slice(0, 8).toUpperCase();
let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined, base = "";
let own = "", other = "", provinceId = "", site = "", foreignSite = "", draft = "", approved = "", rejected = "", foreign = "", dossier = "";
const made = { organizations: [] as string[], partners: [] as string[] };
let madeRegion = "", madeProvince = "";

async function call(portal: "partner" | "super_admin", path: string, method = "GET", body?: unknown) {
  const response = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-washconnect-dev-portal": portal }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() as Row & { projects: Row[]; approvals: Row[]; items: Row[]; milestones: Row[]; history: Row[]; total: number } };
}
async function addPartner(code: string) {
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `PIPE-${run}-${code}`, organizationName: `Pipeline ${code}` }).returning();
  const [partner] = await db.insert(partnersTable).values({ organizationId: organization!.id, partnerCode: `PIPE-${run}-${code}`, partnerName: `Pipeline ${code}`, status: "active", onboardingStatus: "approved" }).returning();
  made.organizations.push(organization!.id); made.partners.push(partner!.id);
  return partner!.id;
}
const addSite = async (partnerId: string, code: string) => (await db.insert(locationsTable).values({ partnerId, locationCode: `PIPE-${run}-${code}`, locationName: `Trạm ${run} ${code}`, address: "1 Đường Thử", status: "unassigned", plannedOpeningDate: "2099-06-01" }).returning())[0]!.id;
const addProposal = async (partnerId: string, name: string, status: string, locationId: string | null = null) => (await db.insert(franchiseLocationProposalsTable).values({
  partnerId, provinceId, locationId, locationName: `Đề xuất ${run} ${name}`, address: "1 Đường Thử", plannedOpeningDate: "2099-05-01", status,
}).returning())[0]!.id;

before(async () => {
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();
  // The development partner portal uses the oldest active partner.
  const [first] = await db.select({ id: partnersTable.id }).from(partnersTable).where(eq(partnersTable.status, "active")).orderBy(asc(partnersTable.createdAt), asc(partnersTable.id)).limit(1);
  own = first?.id ?? await addPartner("OWN");
  other = await addPartner("OTHER");
  const [province] = await db.select({ id: provincesTable.id }).from(provincesTable).limit(1);
  if (province) provinceId = province.id;
  else {
    const [country] = await db.select({ id: countriesTable.id }).from(countriesTable).limit(1);
    const [region] = await db.insert(regionsTable).values({ regionCode: `PIPE-${run}`, regionName: "Pipeline region" }).returning();
    const [created] = await db.insert(provincesTable).values({ countryId: country!.id, regionId: region!.id, provinceCode: `PIPE-${run}`, provinceName: "Pipeline province" }).returning();
    madeRegion = region!.id; madeProvince = provinceId = created!.id;
  }
  site = await addSite(own, "A"); foreignSite = await addSite(other, "B");
  draft = await addProposal(own, "chờ duyệt", "submitted"); approved = await addProposal(own, "đã duyệt", "approved", site);
  rejected = await addProposal(own, "từ chối", "rejected"); foreign = await addProposal(other, "nơi khác", "submitted");
  await db.insert(franchiseLocationMilestonesTable).values([approved, rejected].map((proposalId) => ({ proposalId, name: "Khảo sát mặt bằng", plannedDate: "2026-01-10" })));
  await db.insert(siteDevelopmentTasksTable).values([
    { partnerId: own, proposalId: approved, locationId: site, taskType: "development", code: `pipe-${run}-1`, title: `Việc quá hạn ${run}`, status: "in_progress", dueDate: "2026-01-01" },
    { partnerId: own, locationId: site, taskType: "development", code: `pipe-${run}-2`, title: `Việc còn hạn ${run}`, status: "not_started", dueDate: "2099-01-01" },
    { partnerId: own, locationId: site, taskType: "launch_checklist", code: `pipe-${run}-3`, title: `Checklist ${run}`, status: "completed", required: true, dueDate: "2026-01-01" },
  ]);
  const [created] = await db.insert(siteDossiersTable).values({ partnerId: own, proposalId: approved, locationId: site }).returning();
  dossier = created!.id;
  await db.insert(siteCostsTable).values([{ status: "submitted" }, { status: "submitted" }, { status: "draft" }].map((row, index) => ({ ...row, dossierId: dossier, title: `Khoản ${index}`, category: "land", plannedAmount: 1000, actualAmount: 0 })));
  await db.insert(locationStatusHistoriesTable).values([site, foreignSite].map((locationId) => ({ locationId, previousStatus: null, nextStatus: "unassigned", reason: `Tạo trạm ${run}` })));
  const app = express(); app.use(express.json()); app.use(siteDevelopmentRouter); app.use(pipelineRouter); app.use(proposalsRouter);
  server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  if (server) { server.close(); await once(server, "close"); }
  const sites = [site, foreignSite].filter(Boolean), proposals = [draft, approved, rejected, foreign].filter(Boolean);
  if (dossier) { await db.delete(siteCostsTable).where(eq(siteCostsTable.dossierId, dossier)); await db.delete(siteDossiersTable).where(eq(siteDossiersTable.id, dossier)); }
  if (sites.length) {
    await db.delete(siteDevelopmentTasksTable).where(inArray(siteDevelopmentTasksTable.locationId, sites));
    await db.delete(locationStatusHistoriesTable).where(inArray(locationStatusHistoriesTable.locationId, sites));
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.entityId, sites));
  }
  if (proposals.length) await db.delete(franchiseLocationProposalsTable).where(inArray(franchiseLocationProposalsTable.id, proposals));
  if (sites.length) await db.delete(locationsTable).where(inArray(locationsTable.id, sites));
  if (made.partners.length) await db.delete(partnersTable).where(inArray(partnersTable.id, made.partners));
  if (made.organizations.length) await db.delete(organizationsTable).where(inArray(organizationsTable.id, made.organizations));
  if (madeProvince) await db.delete(provincesTable).where(eq(provincesTable.id, madeProvince));
  if (madeRegion) await db.delete(regionsTable).where(eq(regionsTable.id, madeRegion));
});

test("the stage names the step that holds up the opening", () => {
  const station = { hasPartner: true, hasResources: true, status: "setup" };
  assert.equal(developmentStage({ ...station, hasPartner: false }), "assign_partner");
  assert.equal(developmentStage({ ...station, hasResources: false }), "resources");
  assert.equal(developmentStage(station), "installation");
  assert.equal(developmentStage({ ...station, status: "ready" }), "preparation");
  assert.equal(developmentStage({ ...station, status: "ready", launchAction: "returned" }), "launch_returned");
  assert.equal(developmentStage({ ...station, status: "ready", launchAction: "submitted" }), "launch_review");
});

test("the pipeline lists proposals and stations once, with progress, within the partner's scope", async () => {
  const { status, body } = await call("partner", "/v1/franchise/site-development/pipeline");
  assert.equal(status, 200);
  const station = body.projects.filter((row) => row.locationId === site);
  assert.equal(station.length, 1);
  assert.deepEqual([station[0]!.proposalId, station[0]!.stage, station[0]!.milestonesTotal, station[0]!.tasksOpen, station[0]!.tasksOverdue, station[0]!.checklistCompleted, station[0]!.checklistTotal],
    [approved, "resources", 1, 2, 1, 1, 1]);
  assert.equal(body.projects.find((row) => row.proposalId === draft)?.stage, "proposal_review");
  assert.ok(!body.projects.some((row) => [rejected, foreign].includes(String(row.proposalId)) || row.locationId === foreignSite));
  assert.ok(body.approvals.some((row) => row.kind === "proposal" && row.targetId === draft));
  assert.equal(body.approvals.find((row) => row.targetId === dossier)?.count, 2);
  assert.ok(!body.approvals.some((row) => row.targetId === foreign));
  const platform = await call("super_admin", "/v1/franchise/site-development/pipeline");
  assert.ok(platform.body.approvals.some((row) => row.targetId === foreign));
});

test("a launch request moves the station to review, and a returned one leaves the queue", async () => {
  const [log] = await db.insert(auditLogsTable).values({ partnerId: own, locationId: site, module: "site_development", entityType: "site_launch", entityId: site, action: "submitted", portalType: "partner" }).returning();
  let body = (await call("super_admin", "/v1/franchise/site-development/pipeline")).body;
  assert.equal(body.projects.find((row) => row.locationId === site)?.stage, "launch_review");
  assert.ok(body.approvals.some((row) => row.kind === "launch" && row.targetId === site));
  await db.insert(auditLogsTable).values({ partnerId: own, locationId: site, module: "site_development", entityType: "site_launch", entityId: site, action: "returned", portalType: "super_admin", createdAt: new Date(log!.createdAt.getTime() + 1000) });
  body = (await call("super_admin", "/v1/franchise/site-development/pipeline")).body;
  assert.ok(!body.approvals.some((row) => row.kind === "launch" && row.targetId === site));
});

test("milestones move on after approval, with history, and never outside the scope", async () => {
  const path = `/v1/franchise/location-proposals/${approved}/milestones`;
  const [milestone] = await db.select().from(franchiseLocationMilestonesTable).where(eq(franchiseLocationMilestonesTable.proposalId, approved));
  const done = await call("partner", `${path}/${milestone!.id}`, "PATCH", { status: "completed", notes: "Đã đo đạc" });
  assert.equal(done.status, 200);
  assert.equal(done.body.milestones[0]!.status, "completed");
  assert.equal(done.body.status, "approved");
  assert.equal(done.body.history[0]!.action, "milestone_updated");
  // Saving the same values again leaves no second event.
  await call("partner", `${path}/${milestone!.id}`, "PATCH", { status: "completed" });
  assert.equal((await db.select().from(franchiseLocationProposalEventsTable).where(eq(franchiseLocationProposalEventsTable.proposalId, approved))).length, 1);
  assert.equal((await call("partner", path, "POST", { name: "Lắp mái che", plannedDate: "2099-05-20" })).status, 201, "the station's own opening date is the limit");
  assert.equal((await call("partner", path, "POST", { name: "lắp mái che", plannedDate: "2099-05-20" })).status, 409);
  assert.equal((await call("partner", path, "POST", { name: "Sau khai trương", plannedDate: "2099-07-01" })).status, 400);
  assert.equal((await call("partner", path, "POST", { name: "Ngày sai", plannedDate: "2099-02-31" })).status, 400);
  assert.equal((await call("partner", `/v1/franchise/location-proposals/${foreign}/milestones`, "POST", { name: "Mốc lạ", plannedDate: "2099-01-01" })).status, 404);
  assert.equal((await call("super_admin", `/v1/franchise/location-proposals/${draft}/milestones/${milestone!.id}`, "PATCH", { status: "planned" })).status, 404);
  const [closed] = await db.select().from(franchiseLocationMilestonesTable).where(eq(franchiseLocationMilestonesTable.proposalId, rejected));
  assert.equal((await call("partner", `/v1/franchise/location-proposals/${rejected}/milestones/${closed!.id}`, "PATCH", { status: "completed" })).status, 409);
});

test("a link opens exactly one proposal, and a rejected one sends no reminders", async () => {
  const one = await call("partner", `/v1/franchise/location-proposals?id=${draft}`);
  assert.deepEqual(one.body.items.map((row) => row.id), [draft]);
  assert.equal((await call("partner", `/v1/franchise/location-proposals?id=${foreign}`)).body.total, 0);
  await db.insert(franchiseLocationMilestonesTable).values({ proposalId: rejected, name: `Mốc bỏ ${run}`, plannedDate: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10) });
  const overview = (await call("partner", "/v1/franchise/site-development/overview")).body as unknown as { upcomingMilestones: Row[] };
  assert.ok(!overview.upcomingMilestones.some((row) => row.name === `Mốc bỏ ${run}`));
});

test("the overdue filter lists only open tasks past their date", async () => {
  const { body } = await call("partner", `/v1/franchise/site-development/tasks?overdue=true&locationId=${site}`);
  assert.deepEqual(body.items.map((row) => row.title), [`Việc quá hạn ${run}`]);
});

test("status history covers the stations in scope only", async () => {
  const mine = await call("partner", "/v1/tenancy/location-status-history?limit=100");
  assert.ok(mine.body.items.some((row) => row.locationId === site && row.reason === `Tạo trạm ${run}`));
  assert.ok(!mine.body.items.some((row) => row.locationId === foreignSite));
  assert.equal((await call("partner", `/v1/tenancy/location-status-history?locationId=${foreignSite}`)).body.total, 0);
  assert.equal((await call("super_admin", `/v1/tenancy/location-status-history?locationId=${foreignSite}&status=unassigned`)).body.total, 1);
});
