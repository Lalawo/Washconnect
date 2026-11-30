import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  auditLogsTable,
  branchesTable,
  db,
  franchiseFeeChargesTable,
  franchiseFeeSchedulesTable,
  locationsTable,
  organizationsTable,
  partnersTable,
  washOrdersTable,
  washVisitsTable,
} from "@workspace/db";
import franchiseRouter from "../src/routes/franchise";
import { syncBuiltInAccessControl } from "../src/routes/auth";

if (process.env.WASHCONNECT_INTEGRATION_TESTS !== "1") {
  throw new Error("Run through the explicit test:franchise-fees command.");
}
if (process.env.DB_MIGRATION_TARGET !== "development" && process.env.DB_MIGRATION_TARGET !== "test") {
  throw new Error("Set DB_MIGRATION_TARGET to development or test before running fee integration tests.");
}
if (process.env.REPLIT_DEPLOYMENT || process.env.NODE_ENV === "production") {
  throw new Error("Franchise fee integration tests are restricted to a non-production database.");
}

const runId = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
const partnerIds: string[] = [];
const organizationIds: string[] = [];
const locationIds: string[] = [];
const branchIds: number[] = [];
const visitIds: number[] = [];
let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let monthlyPartnerId = "";
let quarterlyPartnerId = "";
let annualPartnerId = "";
let monthlyScheduleId = "";
let quarterlyScheduleId = "";
let annualScheduleId = "";
let annualActiveSiteIds: string[] = [];
let fixtureNumber = 0;

type TestSite = { id: string; branchId: number };
type FeeResponse = {
  id: string;
  partnerId: string;
  scheduleId: string;
  status: string;
  serviceValueBase: number;
  royaltyRatePercent: number;
  royaltyAmount: number;
  annualFeePerSite: number;
  siteCount: number;
  fixedFeeAmount: number;
  totalAmount: number;
  paymentReference: string;
  notes: string;
};

async function request(path: string, method = "GET", body?: unknown) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-washconnect-dev-portal": "super_admin",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    response,
    body: text ? JSON.parse(text) as Record<string, any> : null,
  };
}

async function createPartner(label: string) {
  const code = `TEST-FEE-${runId}-${label}`;
  const [organization] = await db.insert(organizationsTable).values({
    organizationCode: `${code}-ORG`,
    organizationName: `${code} test organization`,
  }).returning({ id: organizationsTable.id });
  organizationIds.push(organization.id);
  const [partner] = await db.insert(partnersTable).values({
    organizationId: organization.id,
    partnerCode: code,
    partnerName: `${code} test partner`,
  }).returning({ id: partnersTable.id });
  partnerIds.push(partner.id);
  return partner.id;
}

async function createSite(partnerId: string, label: string, status: "active" | "suspended" = "active"): Promise<TestSite> {
  const code = `TEST-FEE-${runId}-${label}`;
  const [branch] = await db.insert(branchesTable).values({
    name: code,
    address: "TEST ONLY",
  }).returning({ id: branchesTable.id });
  branchIds.push(branch.id);
  const [location] = await db.insert(locationsTable).values({
    partnerId,
    legacyBranchId: branch.id,
    locationCode: code,
    locationName: `${code} test site`,
    address: "TEST ONLY",
    status,
  }).returning({ id: locationsTable.id });
  locationIds.push(location.id);
  return { id: location.id, branchId: branch.id };
}

async function createWashOrder(
  site: TestSite,
  amount: number,
  timestamp: string,
  options: { status?: "exited" | "waiting"; legacySiteLink?: boolean } = {},
) {
  const fixtureId = ++fixtureNumber;
  const status = options.status ?? "exited";
  const [visit] = await db.insert(washVisitsTable).values({
    publicId: `TEST-FEE-${runId}-${fixtureId}`,
    branchId: site.branchId,
    locationId: options.legacySiteLink ? null : site.id,
    plateNumber: `TESTFEE${runId}${fixtureId}`,
    lane: "test-only",
    vehicleType: "car",
    customerName: "TEST only",
    customerKind: "walkin",
    washMode: "manual",
    status,
    arrivedAt: new Date(timestamp),
    exitedAt: status === "exited" ? new Date(timestamp) : null,
  }).returning({ id: washVisitsTable.id });
  visitIds.push(visit.id);
  await db.insert(washOrdersTable).values({
    publicId: `TEST-FEE-ORDER-${runId}-${fixtureId}`,
    visitId: visit.id,
    services: [{ id: "TEST-FEE-SERVICE", name: "TEST fee fixture", price: amount }],
    totalAmount: amount.toFixed(2),
    paymentMethod: "cash",
    paymentStatus: "paid",
  });
}

async function saveSchedule(partnerId: string, input: {
  royaltyRatePercent: number;
  royaltyPeriod: "monthly" | "quarterly" | "annual";
  annualFeePerSite: number;
}) {
  const result = await request(`/v1/franchise/fees/partners/${partnerId}/schedule`, "PUT", {
    ...input,
    effectiveFrom: "2024-01-01",
    effectiveTo: null,
    status: "active",
    notes: `TEST ONLY ${runId}; synthetic terms, not a contract`,
  });
  assert.equal(result.response.status, 200, JSON.stringify(result.body));
  return result.body as { id: string };
}

async function generate(partnerId: string, feeType: "royalty" | "annual_site_fee", periodStart: string, periodEnd: string) {
  const result = await request("/v1/franchise/fees/charges/generate", "POST", {
    partnerId,
    feeType,
    periodStart,
    periodEnd,
  });
  return { status: result.response.status, body: result.body as FeeResponse | null };
}

async function transition(chargeId: string, action: "approve" | "mark_paid" | "void", extras: { paymentReference?: string; note?: string } = {}) {
  const result = await request(`/v1/franchise/fees/charges/${chargeId}/action`, "POST", {
    action,
    paymentReference: extras.paymentReference ?? "",
    note: extras.note ?? "",
  });
  return { status: result.response.status, body: result.body as FeeResponse | null };
}

before(async () => {
  if (!process.env.DATABASE_URL) throw new Error("Development DATABASE_URL is required for fee integration tests.");
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();

  const app = express();
  app.use(express.json());
  app.use("/api", franchiseRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

  monthlyPartnerId = await createPartner("MONTH");
  quarterlyPartnerId = await createPartner("QUARTER");
  annualPartnerId = await createPartner("YEAR");

  const monthlySite = await createSite(monthlyPartnerId, "MONTH-ACTIVE");
  const monthlyLegacySite = await createSite(monthlyPartnerId, "MONTH-LEGACY");
  await createSite(monthlyPartnerId, "MONTH-SUSPENDED", "suspended");
  const quarterlySite = await createSite(quarterlyPartnerId, "QUARTER-ACTIVE");
  const quarterlyLegacySite = await createSite(quarterlyPartnerId, "QUARTER-LEGACY");
  await createSite(quarterlyPartnerId, "QUARTER-SUSPENDED", "suspended");
  const annualSite = await createSite(annualPartnerId, "YEAR-ACTIVE-A");
  const annualSecondSite = await createSite(annualPartnerId, "YEAR-ACTIVE-B");
  await createSite(annualPartnerId, "YEAR-SUSPENDED", "suspended");
  annualActiveSiteIds = [annualSite.id, annualSecondSite.id];

  const otherPartnerId = await createPartner("OUTSIDE");
  const outsideSite = await createSite(otherPartnerId, "OUTSIDE-ACTIVE");

  monthlyScheduleId = (await saveSchedule(monthlyPartnerId, {
    royaltyRatePercent: 3.25,
    royaltyPeriod: "monthly",
    annualFeePerSite: 120_000,
  })).id;
  quarterlyScheduleId = (await saveSchedule(quarterlyPartnerId, {
    royaltyRatePercent: 2.5,
    royaltyPeriod: "quarterly",
    annualFeePerSite: 250_000,
  })).id;
  annualScheduleId = (await saveSchedule(annualPartnerId, {
    royaltyRatePercent: 4,
    royaltyPeriod: "annual",
    annualFeePerSite: 90_000,
  })).id;

  await Promise.all([
    createWashOrder(monthlySite, 10_000, "2024-02-01T00:00:00+07:00"),
    createWashOrder(monthlyLegacySite, 20_000, "2024-02-29T23:59:59+07:00", { legacySiteLink: true }),
    createWashOrder(monthlySite, 30_000, "2024-01-31T23:59:59+07:00"),
    createWashOrder(monthlySite, 40_000, "2024-03-01T00:00:00+07:00"),
    createWashOrder(monthlySite, 50_000, "2024-02-10T12:00:00+07:00", { status: "waiting" }),
    createWashOrder(outsideSite, 70_000, "2024-02-10T12:00:00+07:00"),
    createWashOrder(quarterlySite, 10_000, "2024-04-01T00:00:00+07:00"),
    createWashOrder(quarterlySite, 30_000, "2024-06-30T23:59:59+07:00"),
    createWashOrder(quarterlyLegacySite, 5_000, "2024-05-15T12:00:00+07:00", { legacySiteLink: true }),
    createWashOrder(quarterlySite, 50_000, "2024-03-31T23:59:59+07:00"),
    createWashOrder(quarterlySite, 60_000, "2024-07-01T00:00:00+07:00"),
    createWashOrder(annualSite, 100_000, "2024-01-01T00:00:00+07:00"),
    createWashOrder(annualSecondSite, 500_000, "2024-12-31T23:59:59+07:00"),
    createWashOrder(annualSite, 700_000, "2023-12-31T23:59:59+07:00"),
    createWashOrder(annualSecondSite, 800_000, "2025-01-01T00:00:00+07:00"),
  ]);

});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  if (partnerIds.length) {
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.partnerId, partnerIds));
    await db.delete(franchiseFeeChargesTable).where(inArray(franchiseFeeChargesTable.partnerId, partnerIds));
    await db.delete(franchiseFeeSchedulesTable).where(inArray(franchiseFeeSchedulesTable.partnerId, partnerIds));
  }
  if (visitIds.length) {
    await db.delete(washOrdersTable).where(inArray(washOrdersTable.visitId, visitIds));
    await db.delete(washVisitsTable).where(inArray(washVisitsTable.id, visitIds));
  }
  if (locationIds.length) await db.delete(locationsTable).where(inArray(locationsTable.id, locationIds));
  if (branchIds.length) await db.delete(branchesTable).where(inArray(branchesTable.id, branchIds));
  if (partnerIds.length) await db.delete(partnersTable).where(inArray(partnersTable.id, partnerIds));
  if (organizationIds.length) await db.delete(organizationsTable).where(inArray(organizationsTable.id, organizationIds));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test("fee drafts use only completed partner washes and preserve fee history", async () => {
  const monthly = await generate(monthlyPartnerId, "royalty", "2024-02-01", "2024-02-29");
  assert.equal(monthly.status, 201, JSON.stringify(monthly.body));
  assert.deepEqual({
    partnerId: monthly.body?.partnerId,
    scheduleId: monthly.body?.scheduleId,
    serviceValueBase: monthly.body?.serviceValueBase,
    royaltyRatePercent: monthly.body?.royaltyRatePercent,
    royaltyAmount: monthly.body?.royaltyAmount,
    totalAmount: monthly.body?.totalAmount,
    status: monthly.body?.status,
  }, {
    partnerId: monthlyPartnerId,
    scheduleId: monthlyScheduleId,
    serviceValueBase: 30_000,
    royaltyRatePercent: 3.25,
    royaltyAmount: 975,
    totalAmount: 975,
    status: "draft",
  });
  const monthlyId = monthly.body!.id;

  const quarterly = await generate(quarterlyPartnerId, "royalty", "2024-04-01", "2024-06-30");
  assert.equal(quarterly.status, 201, JSON.stringify(quarterly.body));
  assert.deepEqual({
    partnerId: quarterly.body?.partnerId,
    scheduleId: quarterly.body?.scheduleId,
    serviceValueBase: quarterly.body?.serviceValueBase,
    royaltyRatePercent: quarterly.body?.royaltyRatePercent,
    royaltyAmount: quarterly.body?.royaltyAmount,
  }, {
    partnerId: quarterlyPartnerId,
    scheduleId: quarterlyScheduleId,
    serviceValueBase: 45_000,
    royaltyRatePercent: 2.5,
    royaltyAmount: 1_125,
  });
  const quarterlyId = quarterly.body!.id;

  const annual = await generate(annualPartnerId, "royalty", "2024-01-01", "2024-12-31");
  assert.equal(annual.status, 201, JSON.stringify(annual.body));
  assert.deepEqual({
    partnerId: annual.body?.partnerId,
    scheduleId: annual.body?.scheduleId,
    serviceValueBase: annual.body?.serviceValueBase,
    royaltyRatePercent: annual.body?.royaltyRatePercent,
    royaltyAmount: annual.body?.royaltyAmount,
  }, {
    partnerId: annualPartnerId,
    scheduleId: annualScheduleId,
    serviceValueBase: 600_000,
    royaltyRatePercent: 4,
    royaltyAmount: 24_000,
  });

  const annualSiteFee = await generate(annualPartnerId, "annual_site_fee", "2024-01-01", "2024-12-31");
  assert.equal(annualSiteFee.status, 201, JSON.stringify(annualSiteFee.body));
  assert.deepEqual({
    siteCount: annualSiteFee.body?.siteCount,
    annualFeePerSite: annualSiteFee.body?.annualFeePerSite,
    fixedFeeAmount: annualSiteFee.body?.fixedFeeAmount,
    totalAmount: annualSiteFee.body?.totalAmount,
  }, {
    siteCount: 2,
    annualFeePerSite: 90_000,
    fixedFeeAmount: 180_000,
    totalAmount: 180_000,
  });
  await db.update(locationsTable).set({ status: "suspended" }).where(eq(locationsTable.id, annualActiveSiteIds[0]!));
  const [siteFeeSnapshot] = await db.select().from(franchiseFeeChargesTable)
    .where(eq(franchiseFeeChargesTable.id, annualSiteFee.body!.id)).limit(1);
  assert.equal(siteFeeSnapshot?.siteCount, 2, "annual fees keep the site count captured when the draft was created");

  const duplicate = await generate(monthlyPartnerId, "royalty", "2024-02-01", "2024-02-29");
  assert.equal(duplicate.status, 409, "a repeated period must not create a second charge");

  await db.insert(franchiseFeeChargesTable).values({
    partnerId: monthlyPartnerId,
    scheduleId: monthlyScheduleId,
    feeType: "royalty",
    periodStart: "2024-03-15",
    periodEnd: "2024-03-20",
    serviceValueBase: "1.00",
    royaltyRatePercent: "3.25",
    royaltyAmount: "0.03",
    totalAmount: "0.03",
    notes: `TEST ONLY overlapping period ${runId}`,
  });
  const overlap = await generate(monthlyPartnerId, "royalty", "2024-03-01", "2024-03-31");
  assert.equal(overlap.status, 409, "an existing overlapping interval must block a new draft");

  // This records an offline reference only; the endpoint does not call a payment provider.
  assert.equal((await transition(monthlyId, "approve")).status, 200);
  const paid = await transition(monthlyId, "mark_paid", { paymentReference: `TEST-MANUAL-${runId}` });
  assert.equal(paid.status, 200);
  assert.equal(paid.body?.status, "paid");
  assert.equal(paid.body?.paymentReference, `TEST-MANUAL-${runId}`);
  assert.equal((await transition(monthlyId, "void", { note: "TEST cannot void paid" })).status, 409);

  assert.equal((await transition(quarterlyId, "approve")).status, 200);
  const voided = await transition(quarterlyId, "void", { note: `TEST void ${runId}` });
  assert.equal(voided.status, 200);
  assert.equal(voided.body?.status, "void");
  assert.match(voided.body?.notes ?? "", new RegExp(`TEST void ${runId}`));

  const history = await db.select({
    entityId: auditLogsTable.entityId,
    action: auditLogsTable.action,
    afterData: auditLogsTable.afterData,
  }).from(auditLogsTable).where(and(
    eq(auditLogsTable.module, "franchise"),
    inArray(auditLogsTable.entityId, [monthlyId, quarterlyId]),
  ));
  const monthHistory = history.filter((row) => row.entityId === monthlyId);
  const quarterHistory = history.filter((row) => row.entityId === quarterlyId);
  assert.ok(monthHistory.some((row) => row.action === "approve"));
  assert.ok(monthHistory.some((row) => row.action === "mark_paid" && (row.afterData as Record<string, unknown>)?.status === "paid"));
  assert.ok(quarterHistory.some((row) => row.action === "approve"));
  assert.ok(quarterHistory.some((row) => row.action === "void" && (row.afterData as Record<string, unknown>)?.status === "void"));

  const charges = await request(`/v1/franchise/fees/charges?partnerId=${monthlyPartnerId}`);
  assert.equal(charges.response.status, 200);
  assert.ok(charges.body.items.some((row: FeeResponse) => row.id === monthlyId && row.status === "paid"));
  assert.ok(charges.body.items.some((row: FeeResponse) => row.feeType === "royalty" && String(row.periodStart).startsWith("2024-03-15")));
});
