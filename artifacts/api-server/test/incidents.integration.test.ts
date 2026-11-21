import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import {
  branchesTable,
  appUsersTable,
  db,
  incidentActivityTable,
  incidentCommentsTable,
  incidentEvidenceTable,
  incidentTicketsTable,
  locationsTable,
  organizationsTable,
  partnersTable,
} from "@workspace/db";
import incidentsRouter from "../src/routes/incidents";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let inScopePartnerId: string | undefined;
let outsidePartnerId: string | undefined;
let inScopeBranchId: number | undefined;
let outsideBranchId: number | undefined;
let inScopeLocationId: string | undefined;
let unlinkedLocationId: string | undefined;
let outsideLocationId: string | undefined;
let incidentIds: number[] = [];
let createdPartnerIds: string[] = [];
let createdOrganizationIds: string[] = [];
const runId = randomUUID().replaceAll("-", "").slice(0, 12);

async function request(
  portal: "partner" | "super_admin" | "customer",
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
    body: text ? JSON.parse(text) as Record<string, any> | Array<Record<string, any>> : null,
  };
}

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();
  const [partner] = await db.select({ id: partnersTable.id })
    .from(partnersTable).where(eq(partnersTable.status, "active"))
    .orderBy(partnersTable.createdAt).limit(1);
  inScopePartnerId = partner?.id;
  if (!inScopePartnerId) {
    const [organization] = await db.insert(organizationsTable).values({
      organizationCode: `INC-${runId}-ORG`,
      organizationName: `Incident integration ${runId}`,
    }).returning({ id: organizationsTable.id });
    createdOrganizationIds.push(organization.id);
    const [newPartner] = await db.insert(partnersTable).values({
      organizationId: organization.id,
      partnerCode: `INC-${runId}-P`,
      partnerName: `Incident partner ${runId}`,
    }).returning({ id: partnersTable.id });
    inScopePartnerId = newPartner.id;
    createdPartnerIds.push(newPartner.id);
  }

  const [scopeBranch] = await db.insert(branchesTable).values({
    name: `Incident scope ${runId}`,
    address: "Incident test branch",
  }).returning({ id: branchesTable.id });
  inScopeBranchId = scopeBranch.id;
  const [scopeLocation] = await db.insert(locationsTable).values({
    partnerId: inScopePartnerId,
    locationCode: `INC-${runId}-IN`,
    locationName: "Scoped incident location",
    status: "active",
    legacyBranchId: scopeBranch.id,
  }).returning({ id: locationsTable.id });
  inScopeLocationId = scopeLocation.id;
  const [unlinkedLocation] = await db.insert(locationsTable).values({
    partnerId: inScopePartnerId,
    locationCode: `INC-${runId}-UNLINKED`,
    locationName: "Scoped location without legacy branch",
    status: "active",
  }).returning({ id: locationsTable.id });
  unlinkedLocationId = unlinkedLocation.id;

  const [outsideOrganization] = await db.insert(organizationsTable).values({
    organizationCode: `INC-${runId}-OUT-ORG`,
    organizationName: `Outside incident organization ${runId}`,
  }).returning({ id: organizationsTable.id });
  createdOrganizationIds.push(outsideOrganization.id);
  const [outsidePartner] = await db.insert(partnersTable).values({
    organizationId: outsideOrganization.id,
    partnerCode: `INC-${runId}-OUT`,
    partnerName: `Outside incident partner ${runId}`,
  }).returning({ id: partnersTable.id });
  outsidePartnerId = outsidePartner.id;
  createdPartnerIds.push(outsidePartner.id);
  const [otherBranch] = await db.insert(branchesTable).values({
    name: `Incident outside ${runId}`,
    address: "Outside incident test branch",
  }).returning({ id: branchesTable.id });
  outsideBranchId = otherBranch.id;
  const [otherLocation] = await db.insert(locationsTable).values({
    partnerId: outsidePartner.id,
    locationCode: `INC-${runId}-OUT-L`,
    locationName: "Outside incident location",
    status: "active",
    legacyBranchId: otherBranch.id,
  }).returning({ id: locationsTable.id });
  outsideLocationId = otherLocation.id;

  const app = express();
  app.use(express.json());
  app.use("/api", incidentsRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  if (incidentIds.length) {
    await db.delete(incidentActivityTable).where(inArray(incidentActivityTable.incidentId, incidentIds));
    await db.delete(incidentEvidenceTable).where(inArray(incidentEvidenceTable.incidentId, incidentIds));
    await db.delete(incidentCommentsTable).where(inArray(incidentCommentsTable.incidentId, incidentIds));
    await db.delete(incidentTicketsTable).where(inArray(incidentTicketsTable.id, incidentIds));
  }
  const locationIds = [inScopeLocationId, unlinkedLocationId, outsideLocationId].filter((id): id is string => Boolean(id));
  if (locationIds.length) await db.delete(locationsTable).where(inArray(locationsTable.id, locationIds));
  const branchIds = [inScopeBranchId, outsideBranchId].filter((id): id is number => id !== undefined);
  if (branchIds.length) await db.delete(branchesTable).where(inArray(branchesTable.id, branchIds));
  if (createdPartnerIds.length) await db.delete(partnersTable).where(inArray(partnersTable.id, createdPartnerIds));
  if (createdOrganizationIds.length) await db.delete(organizationsTable).where(inArray(organizationsTable.id, createdOrganizationIds));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test("tenant scope filters lists and hides tickets from other partners", async () => {
  assert.ok(inScopeBranchId);
  assert.ok(outsideBranchId);
  const own = await request("super_admin", "/incidents", "POST", {
    branchId: inScopeBranchId,
    sourceType: "location",
    title: "Scoped incident ticket",
    description: "Ticket belongs to the assigned partner.",
    severity: "high",
    evidence: [{ url: "https://example.com/incident-proof.jpg", label: "Ảnh chứng cứ" }],
  });
  assert.equal(own.response.status, 201, JSON.stringify(own.body));
  const ownTicket = own.body as { id: number; evidence: Array<{ url: string }>; history: unknown[] };
  incidentIds.push(ownTicket.id);
  assert.equal(ownTicket.evidence.length, 1);
  assert.equal(ownTicket.history.length, 1);

  const outside = await request("super_admin", "/incidents", "POST", {
    branchId: outsideBranchId,
    sourceType: "location",
    title: "Outside incident ticket",
    description: "Must stay hidden from the first partner.",
    severity: "medium",
  });
  assert.equal(outside.response.status, 201, JSON.stringify(outside.body));
  const outsideTicket = outside.body as { id: number };
  incidentIds.push(outsideTicket.id);

  const visible = await request("partner", `/incidents?branchId=${inScopeBranchId}`);
  assert.equal(visible.response.status, 200);
  assert.deepEqual((visible.body as Array<{ id: number }>).map(({ id }) => id), [ownTicket.id]);

  const outOfScopeList = await request("partner", `/incidents?branchId=${outsideBranchId}`);
  assert.equal(outOfScopeList.response.status, 404);
  const outOfScopeDetail = await request("partner", `/incidents/${outsideTicket.id}`);
  assert.equal(outOfScopeDetail.response.status, 404);
  const outOfScopeUpdate = await request("partner", `/incidents/${outsideTicket.id}`, "PATCH", {
    severity: "critical",
  });
  assert.equal(outOfScopeUpdate.response.status, 404);
});

test("resolution and closed-ticket changes require explicit, recorded actions", async () => {
  assert.ok(inScopeBranchId);
  const created = await request("super_admin", "/incidents", "POST", {
    branchId: inScopeBranchId,
    sourceType: "location",
    title: "Incident closure behavior",
    description: "Check comments, close reason and immutable closure.",
    severity: "low",
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const ticket = created.body as { id: number };
  incidentIds.push(ticket.id);

  const comment = await request("partner", `/incidents/${ticket.id}/comments`, "POST", {
    content: "Đã tiếp nhận và kiểm tra.",
  });
  assert.equal(comment.response.status, 201, JSON.stringify(comment.body));
  const [partnerUser] = await db.select({ id: appUsersTable.id })
    .from(appUsersTable).where(eq(appUsersTable.clerkUserId, "dev:smartwash-portal:partner")).limit(1);
  assert.ok(partnerUser);
  const assigned = await request("partner", `/incidents/${ticket.id}`, "PATCH", {
    assigneeId: partnerUser.id,
  });
  assert.equal(assigned.response.status, 200, JSON.stringify(assigned.body));
  assert.equal((assigned.body as { assigneeId: string }).assigneeId, partnerUser.id);
  const [platformUser] = await db.select({ id: appUsersTable.id })
    .from(appUsersTable).where(eq(appUsersTable.clerkUserId, "dev:smartwash-portal:super_admin")).limit(1);
  assert.ok(platformUser);
  const outOfScopeAssignee = await request("partner", `/incidents/${ticket.id}`, "PATCH", {
    assigneeId: platformUser.id,
  });
  assert.equal(outOfScopeAssignee.response.status, 404);

  const missingResolution = await request("partner", `/incidents/${ticket.id}`, "PATCH", {
    status: "closed",
    reason: "Đóng thử",
  });
  assert.equal(missingResolution.response.status, 400);

  const close = await request("partner", `/incidents/${ticket.id}`, "PATCH", {
    status: "closed",
    reason: "Hoàn tất xử lý",
    resolutionReason: "Đã thay linh kiện lỗi và kiểm tra lại thiết bị.",
  });
  assert.equal(close.response.status, 200, JSON.stringify(close.body));
  assert.equal((close.body as { resolutionReason: string }).resolutionReason, "Đã thay linh kiện lỗi và kiểm tra lại thiết bị.");
  assert.ok(((close.body as { history: unknown[] }).history).length >= 2);

  const hiddenEdit = await request("partner", `/incidents/${ticket.id}`, "PATCH", {
    severity: "critical",
  });
  assert.equal(hiddenEdit.response.status, 409);
  const hiddenComment = await request("partner", `/incidents/${ticket.id}/comments`, "POST", {
    content: "Không thể thêm bình luận sau khi đóng.",
  });
  assert.equal(hiddenComment.response.status, 409);
  const unauthorizedCreate = await request("customer", "/incidents", "POST", {
    branchId: inScopeBranchId,
    sourceType: "location",
    title: "Forbidden incident",
    description: "Customer has no incident permission.",
    severity: "low",
  });
  assert.equal(unauthorizedCreate.response.status, 403);
  const unauthorizedUpdate = await request("customer", `/incidents/${ticket.id}`, "PATCH", {
    status: "open",
  });
  assert.equal(unauthorizedUpdate.response.status, 403);
});

test("location-scoped partner can create a ticket before legacy branch linking", async () => {
  assert.ok(unlinkedLocationId);
  const created = await request("partner", "/incidents", "POST", {
    locationId: unlinkedLocationId,
    sourceType: "location",
    title: "New location incident",
    description: "This location has no legacy branch yet.",
    severity: "medium",
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const ticket = created.body as { id: number; branchId: number | null; locationId: string };
  incidentIds.push(ticket.id);
  assert.equal(ticket.branchId, null);
  assert.equal(ticket.locationId, unlinkedLocationId);
  const visible = await request("partner", `/incidents?locationId=${unlinkedLocationId}`);
  assert.equal(visible.response.status, 200);
  assert.equal((visible.body as Array<{ id: number }>).some((item) => item.id === ticket.id), true);
});
