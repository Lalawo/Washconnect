import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray, like, or } from "drizzle-orm";
import {
  appUsersTable,
  auditLogsTable,
  branchesTable,
  db,
  deviceCredentialsTable,
  deviceEventsTable,
  devicesTable,
  locationsTable,
  organizationsTable,
  organizationTypesTable,
  partnersTable,
  permissionsTable,
  rolePermissionsTable,
  rolesTable,
  systemSettingsTable,
  userDataScopesTable,
  userInvitationsTable,
  userRoleAssignmentsTable,
} from "@workspace/db";
import accessManagementRouter from "../src/routes/accessManagement";
import devicesRouter from "../src/routes/devices";
import organizationTypesRouter from "../src/routes/organizationTypes";
import systemSettingsRouter from "../src/routes/systemSettings";
import tenancyRouter from "../src/routes/tenancy";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { claimInvitations, grantAccess } from "../src/lib/accessGrants";
import { withConnection } from "../src/lib/deviceConnection";

const run = crypto.randomUUID().slice(0, 8);
const mail = (name: string) => `${name}-${run}@foundation.test`;
type Json = Record<string, any>;
type User = typeof appUsersTable.$inferSelect;

let server: ReturnType<ReturnType<typeof express>["listen"]>;
let base = "";
const users: Record<string, User> = {};
let organizationId = "", partnerA = "", partnerB = "", locationA = "", locationB = "", branchA = 0;

async function call(as: string, path: string, method = "GET", body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-test-user": users[as]!.id },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as Json };
}

async function newUser(name: string, status = "active") {
  const [user] = await db.insert(appUsersTable).values({ clerkUserId: `foundation-${name}-${run}`, email: mail(name), displayName: name, status }).returning();
  users[name] = user!;
  return user!;
}

async function grant(name: string, roleCode: string, scopeType: string, scopeId: string | null, accessLevel = "ADMIN") {
  const [role] = await db.select().from(rolesTable).where(eq(rolesTable.roleCode, roleCode));
  await db.transaction((tx) => grantAccess(tx, { userId: users[name]!.id, roleId: role!.id, scopeType, scopeId, accessLevel, grantedBy: null }));
}

const reload = async (name: string) => (await db.select().from(appUsersTable).where(eq(appUsersTable.id, users[name]!.id)))[0]!;
const auditOf = (entityId: string, action: string) =>
  db.select().from(auditLogsTable).where(and(eq(auditLogsTable.entityId, entityId), eq(auditLogsTable.action, action)));

before(async () => {
  await syncBuiltInAccessControl();
  const [organization] = await db.insert(organizationsTable).values({ organizationCode: `FND-${run}`, organizationName: `Foundation ${run}` }).returning();
  organizationId = organization!.id;
  const [otherOrganization] = await db.insert(organizationsTable).values({ organizationCode: `FNB-${run}`, organizationName: `Foundation B ${run}` }).returning();
  const partners = await db.insert(partnersTable).values([
    { organizationId, partnerCode: `FNA-${run}`, partnerName: "Partner A" },
    { organizationId: otherOrganization!.id, partnerCode: `FNB-${run}`, partnerName: "Partner B" },
  ]).returning();
  [partnerA, partnerB] = [partners[0]!.id, partners[1]!.id];
  const [branch] = await db.insert(branchesTable).values({ name: `Foundation ${run}`, address: "Test" }).returning();
  branchA = branch!.id;
  const locations = await db.insert(locationsTable).values([
    { partnerId: partnerA, locationCode: `FNA-${run}`, locationName: "Station A", address: "A", status: "active", legacyBranchId: branchA },
    { partnerId: partnerB, locationCode: `FNB-${run}`, locationName: "Station B", address: "B", status: "active" },
  ]).returning();
  [locationA, locationB] = [locations[0]!.id, locations[1]!.id];

  for (const name of ["root", "adminA", "orgAdmin", "managerA", "cashierA", "managerB", "both"]) await newUser(name);
  await grant("root", "platform_super_admin", "PLATFORM", null);
  await grant("adminA", "partner_admin", "PARTNER", partnerA);
  await grant("orgAdmin", "organization_admin", "ORGANIZATION", organizationId);
  await grant("managerA", "location_manager", "LOCATION", locationA, "MANAGE");
  await grant("cashierA", "cashier", "LOCATION", locationA, "MANAGE");
  await grant("managerB", "location_manager", "LOCATION", locationB, "MANAGE");
  await grant("both", "technician", "LOCATION", locationA, "MANAGE");
  await grant("both", "technician", "LOCATION", locationB, "MANAGE");

  const app = express();
  app.use(express.json());
  // Stands in for the sign-in provider: the same place the real middleware leaves the signed-in user.
  app.use(async (req, res, next) => {
    const [user] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, String(req.header("x-test-user"))));
    res.locals.appUser = user;
    next();
  });
  app.use("/api", accessManagementRouter, systemSettingsRouter, organizationTypesRouter, tenancyRouter, devicesRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  server?.close();
  const userIds = Object.values(users).map((user) => user.id);
  const deviceRows = await db.select({ id: devicesTable.id }).from(devicesTable).where(eq(devicesTable.branchId, branchA));
  const deviceIds = deviceRows.map((row) => row.id);
  await db.delete(auditLogsTable).where(or(
    inArray(auditLogsTable.userId, userIds),
    inArray(auditLogsTable.entityId, [...userIds, partnerA, partnerB, locationA, locationB, organizationId]),
  ));
  await db.delete(userInvitationsTable).where(like(userInvitationsTable.email, `%-${run}@foundation.test`));
  await db.delete(systemSettingsTable).where(inArray(systemSettingsTable.updatedBy, userIds));
  if (deviceIds.length) {
    await db.delete(deviceEventsTable).where(inArray(deviceEventsTable.deviceId, deviceIds));
    await db.delete(deviceCredentialsTable).where(inArray(deviceCredentialsTable.deviceId, deviceIds));
    await db.delete(devicesTable).where(inArray(devicesTable.id, deviceIds));
  }
  await db.delete(appUsersTable).where(inArray(appUsersTable.id, userIds));
  await db.delete(locationsTable).where(inArray(locationsTable.id, [locationA, locationB]));
  await db.delete(branchesTable).where(eq(branchesTable.id, branchA));
  await db.delete(partnersTable).where(inArray(partnersTable.id, [partnerA, partnerB]));
  await db.delete(organizationsTable).where(inArray(organizationsTable.organizationCode, [`FND-${run}`, `FNB-${run}`]));
  await db.delete(organizationTypesTable).where(eq(organizationTypesTable.code, `T_${run.toUpperCase()}`));
});

test("only the platform administrator manages access, settings and organization types", async () => {
  for (const as of ["adminA", "orgAdmin", "managerA"]) {
    for (const [path, method, body] of [
      ["/v1/access/users", "GET"],
      ["/v1/access/invitations", "GET"],
      ["/v1/access/role-permissions", "GET"],
      ["/v1/system-settings", "GET"],
      [`/v1/access/users/${users.cashierA!.id}/status`, "PATCH", { status: "suspended", reason: "no right" }],
      [`/v1/access/users/${users.cashierA!.id}/roles/cashier`, "DELETE"],
      ["/v1/access/roles/cashier/permissions", "PUT", { permissions: ["portal.access"] }],
      ["/v1/tenancy/organization-types", "POST", { code: "XX", name: "No right" }],
    ] as Array<[string, string, unknown?]>) {
      assert.equal((await call(as, path, method, body)).status, 403, `${as} ${method} ${path}`);
    }
  }
  assert.equal((await reload("cashierA")).status, "active");
});

test("a revoked role stops working on the next request, and can be given back", async () => {
  await newUser("temp");
  await grant("temp", "partner_admin", "PARTNER", partnerA);
  await grant("temp", "partner_manager", "PARTNER", partnerA);
  const path = `/v1/access/users/${users.temp!.id}/roles`;
  assert.equal((await call("temp", "/v1/tenancy/partners")).body.length, 1);

  const first = await call("root", `${path}/partner_admin`, "DELETE");
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.roles, ["partner_manager"]);
  assert.equal(first.body.scopes.length, 1, "the other partner role still needs the scope");

  const second = await call("root", `${path}/partner_manager`, "DELETE");
  assert.deepEqual([second.body.roles, second.body.scopes], [[], []]);
  assert.equal((await call("temp", "/v1/tenancy/partners")).status, 403);
  assert.equal((await call("root", `${path}/partner_manager`, "DELETE")).status, 404);

  const again = await call("root", path, "POST", { roleCode: "partner_admin", scopeType: "PARTNER", scopeId: partnerA, accessLevel: "VIEW" });
  assert.equal(again.status, 201);
  assert.equal(again.body.scopes[0].accessLevel, "VIEW");
  assert.equal((await call("temp", "/v1/tenancy/partners")).body.length, 1);
  assert.equal((await auditOf(users.temp!.id, "role_revoked")).length, 2);
});

test("one scope can be taken away without touching the role", async () => {
  const list = await call("root", "/v1/access/users");
  const scopes = (list.body as Json[]).find((user) => user.id === users.both!.id)!.scopes as Json[];
  assert.deepEqual(scopes.map((scope) => scope.scopeName).sort(), ["Station A", "Station B"]);
  const stationB = scopes.find((scope) => scope.scopeId === locationB)!;
  assert.equal((await call("root", `/v1/access/users/${users.cashierA!.id}/scopes/${stationB.id}`, "DELETE")).status, 404, "scope of another user");
  const updated = await call("root", `/v1/access/users/${users.both!.id}/scopes/${stationB.id}`, "DELETE");
  assert.deepEqual([updated.body.roles, updated.body.scopes.length], [["technician"], 1]);
  await grant("both", "technician", "LOCATION", locationB, "MANAGE");
});

test("a locked user loses access at once and a new role does not unlock the account", async () => {
  const path = `/v1/access/users/${users.cashierA!.id}`;
  assert.equal((await call("root", `${path}/status`, "PATCH", { status: "suspended", reason: "  " })).status, 400);
  assert.equal((await call("root", `${path}/status`, "PATCH", { status: "suspended", reason: "Nghỉ việc" })).body.status, "suspended");
  const denied = await call("cashierA", "/v1/tenancy/staff");
  assert.deepEqual([denied.status, denied.body.code], [403, "PORTAL_ACCESS_PENDING"]);
  const assigned = await call("root", `${path}/roles`, "POST", { roleCode: "receptionist", scopeType: "LOCATION", scopeId: locationA, accessLevel: "MANAGE" });
  assert.equal(assigned.status, 201);
  assert.equal((await reload("cashierA")).status, "suspended");
  assert.equal((await auditOf(users.cashierA!.id, "user_locked"))[0]!.afterData!.reason, "Nghỉ việc");
  assert.equal((await call("root", `${path}/status`, "PATCH", { status: "active", reason: "Đi làm lại" })).body.status, "active");
});

test("roles are only given with a matching scope that exists", async () => {
  const path = `/v1/access/users/${users.managerA!.id}/roles`;
  const give = (body: Json) => call("root", path, "POST", { accessLevel: "VIEW", ...body });
  assert.equal((await give({ roleCode: "cashier", scopeType: "PARTNER", scopeId: partnerA })).status, 400);
  assert.equal((await give({ roleCode: "cashier", scopeType: "LOCATION" })).status, 400);
  assert.equal((await give({ roleCode: "cashier", scopeType: "LOCATION", scopeId: crypto.randomUUID() })).status, 404);
});

test("the last platform administrator cannot be locked, lowered or stripped of the role", async () => {
  // Other administrators may exist in the database, so set them aside while this runs.
  const others = await db.select({ id: appUsersTable.id, status: appUsersTable.status }).from(appUsersTable)
    .innerJoin(userRoleAssignmentsTable, eq(userRoleAssignmentsTable.userId, appUsersTable.id))
    .innerJoin(rolesTable, eq(rolesTable.id, userRoleAssignmentsTable.roleId))
    .where(and(eq(rolesTable.roleCode, "platform_super_admin"), eq(appUsersTable.status, "active")));
  const otherIds = others.map((row) => row.id).filter((id) => id !== users.root!.id);
  if (otherIds.length) await db.update(appUsersTable).set({ status: "suspended" }).where(inArray(appUsersTable.id, otherIds));
  try {
    const path = `/v1/access/users/${users.root!.id}`;
    const stripped = await call("root", `${path}/roles/platform_super_admin`, "DELETE");
    assert.deepEqual([stripped.status, stripped.body.code], [409, "LAST_PLATFORM_ADMIN"]);
    const lowered = await call("root", `${path}/roles`, "POST", { roleCode: "platform_super_admin", scopeType: "PLATFORM", accessLevel: "VIEW" });
    assert.equal(lowered.status, 409);
    assert.equal((await call("root", `${path}/status`, "PATCH", { status: "suspended", reason: "self" })).status, 409);

    await newUser("second");
    await grant("second", "platform_super_admin", "PLATFORM", null);
    // Two administrators remove each other at the same moment: exactly one may succeed.
    const results = await Promise.all([
      call("root", `/v1/access/users/${users.second!.id}/status`, "PATCH", { status: "suspended", reason: "race" }),
      call("second", `${path}/status`, "PATCH", { status: "suspended", reason: "race" }),
    ]);
    assert.ok(results.filter((result) => result.status === 200).length <= 1, JSON.stringify(results.map((result) => result.status)));
    const left = [await reload("root"), await reload("second")].filter((user) => user.status === "active");
    assert.equal(left.length, 1);
  } finally {
    await db.update(appUsersTable).set({ status: "active" }).where(eq(appUsersTable.id, users.root!.id));
    if (otherIds.length) await db.update(appUsersTable).set({ status: "active" }).where(inArray(appUsersTable.id, otherIds));
  }
});

test("an invitation gives access only to the verified owner of the address, once, before it expires", async () => {
  const invite = (name: string, extra: Json = {}) => call("root", "/v1/access/invitations", "POST",
    { email: mail(name).toUpperCase(), roleCode: "partner_admin", scopeType: "PARTNER", scopeId: partnerA, accessLevel: "MANAGE", ...extra });
  const created = await invite("guest");
  assert.equal(created.status, 201);
  assert.deepEqual([created.body.email, created.body.status, created.body.scopeName], [mail("guest"), "pending", "Partner A"]);
  const days = (Date.parse(created.body.expiresAt) - Date.now()) / 86_400_000;
  assert.ok(days > 6.9 && days <= 7);
  assert.equal((await invite("guest")).body.code, "INVITATION_EXISTS");
  assert.equal((await invite("adminA")).body.code, "ACCOUNT_EXISTS");
  assert.equal((await invite("guest2", { scopeId: crypto.randomUUID() })).status, 404);

  const guest = await newUser("guest", "pending");
  assert.equal(await claimInvitations(guest, async () => []), false, "address not verified");
  assert.equal(await claimInvitations(guest, async () => ["someone-else@foundation.test"]), false);
  assert.equal((await reload("guest")).status, "pending");
  const claims = await Promise.all([claimInvitations(guest, async () => [mail("guest")]), claimInvitations(guest, async () => [mail("guest")])]);
  assert.deepEqual(claims.sort(), [false, true]);
  assert.equal((await reload("guest")).status, "active");
  assert.deepEqual((await call("guest", "/v1/tenancy/partners")).body.map((partner: Json) => partner.id), [partnerA]);

  const expired = await invite("late");
  await db.update(userInvitationsTable).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(userInvitationsTable.id, expired.body.id));
  const late = await newUser("late", "pending");
  assert.equal(await claimInvitations(late, async () => [mail("late")]), false);
  assert.equal(((await call("root", "/v1/access/invitations")).body as Json[]).find((item) => item.id === expired.body.id)!.status, "expired");

  const withdrawn = await invite("gone");
  assert.equal((await call("root", `/v1/access/invitations/${withdrawn.body.id}/revoke`, "POST")).body.status, "revoked");
  assert.equal((await call("root", `/v1/access/invitations/${withdrawn.body.id}/revoke`, "POST")).status, 409);
  const gone = await newUser("gone", "pending");
  assert.equal(await claimInvitations(gone, async () => [mail("gone")]), false);

  await invite("locked");
  const locked = await newUser("locked", "suspended");
  assert.equal(await claimInvitations(locked, async () => [mail("locked")]), false);
});

test("role permissions can be changed, take effect at once and survive a restart", async () => {
  const matrix = await call("root", "/v1/access/role-permissions");
  const role = (matrix.body.roles as Json[]).find((item) => item.code === "partner_admin")!;
  const original = role.permissions as string[];
  const save = (code: string, permissions: string[]) => call("root", `/v1/access/roles/${code}/permissions`, "PUT", { permissions });
  try {
    assert.equal((await call("adminA", "/v1/tenancy/staff")).status, 200);
    const saved = await save("partner_admin", original.filter((code) => code !== "staff.read"));
    assert.equal(saved.status, 200);
    assert.equal((await call("adminA", "/v1/tenancy/staff")).status, 403);
    await syncBuiltInAccessControl();
    assert.equal((await call("adminA", "/v1/tenancy/staff")).status, 403, "start-up must not give the permission back");
    assert.equal((await save("partner_admin", [...original, "access.manage"])).status, 400);
    assert.equal((await save("partner_admin", [...original, "no.such"])).status, 400);
    assert.equal((await save("partner_admin", ["tenancy.read"])).status, 400);
    assert.equal((await save("platform_super_admin", ["portal.access"])).status, 409);
  } finally {
    assert.equal((await save("partner_admin", original)).status, 200);
  }
  assert.equal((await call("adminA", "/v1/tenancy/staff")).status, 200);
});

test("staff lists stay inside the caller's scope", async () => {
  const names = async (as: string, query = "") => ((await call(as, `/v1/tenancy/staff${query}`)).body as Json[]).map((member) => member.name);
  const partnerView = (await call("adminA", "/v1/tenancy/staff")).body as Json[];
  const partnerNames = partnerView.map((member) => member.name);
  for (const expected of ["adminA", "managerA", "cashierA", "both"]) assert.ok(partnerNames.includes(expected), expected);
  for (const hidden of ["managerB", "root", "orgAdmin"]) assert.ok(!partnerNames.includes(hidden), hidden);
  assert.deepEqual(partnerView.find((member) => member.name === "both")!.scopes.map((scope: Json) => scope.scopeName), ["Station A"], "work for another partner stays hidden");
  assert.ok((await names("orgAdmin")).includes("orgAdmin"));
  assert.ok(!(await names("orgAdmin")).includes("managerB"));
  assert.ok(!(await names("managerA")).includes("adminA"), "a station sees only its own people");
  assert.deepEqual(await names("adminA", "?q=cashiera"), ["cashierA"]);
  assert.equal((await call("adminA", `/v1/tenancy/staff?locationId=${locationB}`)).status, 404);
  assert.ok((await names("root", `?locationId=${locationB}`)).includes("managerB"));
});

test("partners read the log of their own records only", async () => {
  assert.equal((await call("root", `/v1/tenancy/partners/${partnerA}`, "PATCH", { contactName: "Contact A" })).status, 200);
  assert.equal((await call("root", `/v1/tenancy/partners/${partnerB}`, "PATCH", { contactName: "Contact B" })).status, 200);
  await db.insert(auditLogsTable).values({ userId: users.root!.id, portalType: "super_admin", action: "update", module: "tenancy", entityType: "location", entityId: locationA, afterData: { old: true } });
  for (const as of ["adminA", "orgAdmin"]) {
    const page = await call(as, "/v1/audit-logs?limit=100");
    assert.equal(page.status, 200);
    const items = page.body.items as Json[];
    assert.ok(items.some((item) => item.entityId === partnerA));
    assert.ok(items.some((item) => item.entityId === locationA), "records written before owners were stored");
    assert.ok(!items.some((item) => [partnerB, locationB, ...Object.values(users).map((user) => user.id)].includes(item.entityId)));
    assert.ok(items.filter((item) => item.portalType === "super_admin").every((item) => item.actorName === "Quản trị nền tảng" && item.userId === null));
  }
  // Platform staff are unnamed to partners, so neither their name nor their id finds anything.
  assert.equal((await call("adminA", `/v1/audit-logs?q=${encodeURIComponent(users.root!.displayName ?? "")}`)).body.total, 0);
  assert.equal((await call("adminA", `/v1/audit-logs?userId=${users.root!.id}`)).body.total, 0);
  assert.equal((await call("managerA", "/v1/audit-logs")).status, 403);
  const filtered = await call("root", `/v1/audit-logs?entityType=partner&userId=${users.root!.id}&limit=100`);
  assert.ok(filtered.body.total >= 2);
  assert.ok((filtered.body.items as Json[]).every((item) => item.entityType === "partner" && item.userId === users.root!.id));
});

test("device changes are in the audit log without keys or configuration contents", async () => {
  const created = await call("adminA", "/devices", "POST", { branchId: branchA, deviceType: "kiosk", iotTopic: `foundation/${run}`, serialNumber: `SN-${run}`, configuration: { hidden: "value-123" } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.id as number;
  assert.equal((await call("adminA", `/devices/${id}`, "PATCH", { model: "K2", configuration: { hidden: "value-456" } })).status, 200);
  const key = await call("adminA", `/devices/${id}/credentials`, "POST", { label: "Kiosk" });
  assert.equal(key.status, 201);
  assert.equal((await call("adminA", `/devices/${id}/credentials/${key.body.id}`, "DELETE")).status, 204);
  const rows = await db.select().from(auditLogsTable).where(and(eq(auditLogsTable.module, "devices"), eq(auditLogsTable.entityId, String(id))));
  assert.deepEqual(rows.map((row) => row.action).sort(), ["create", "key_issued", "key_revoked", "update"]);
  assert.ok(rows.every((row) => row.partnerId === partnerA && row.locationId === locationA && row.portalType === "partner"));
  const update = rows.find((row) => row.action === "update")!;
  assert.deepEqual([update.beforeData, update.afterData], [{ model: "" }, { model: "K2", configurationChanged: true }]);
  const text = JSON.stringify(rows);
  assert.ok(!text.includes("value-") && !text.includes(key.body.token));

  const seen = new Date(Date.now() - 8 * 60_000);
  await db.update(devicesTable).set({ status: "online", lastOnline: seen }).where(eq(devicesTable.id, id));
  await db.insert(deviceCredentialsTable).values({ deviceId: id, tokenPrefix: `t${run}`, secretHash: run, lastUsedAt: seen });
  const [device] = await db.select().from(devicesTable).where(eq(devicesTable.id, id));
  const statusNow = async () => (await withConnection(db, [device!]))[0]!.status;
  const settings = (await call("root", "/v1/system-settings")).body as Json[];
  const setting = settings.find((item) => item.key === "devices.offline_after_minutes")!;
  if (setting.version === 0) {
    assert.equal(await statusNow(), "offline");
    const path = `/v1/system-settings/${setting.key}`;
    assert.equal((await call("root", path, "PUT", { value: 500, version: 0 })).status, 400);
    assert.equal((await call("root", "/v1/system-settings/no.such", "PUT", { value: 5, version: 0 })).status, 404);
    const saved = await call("root", path, "PUT", { value: 20, version: 0 });
    assert.deepEqual([saved.status, saved.body.value, saved.body.version], [200, 20, 1]);
    assert.equal(await statusNow(), "online", "the new limit applies without a restart");
    assert.equal((await call("root", path, "PUT", { value: 30, version: 0 })).status, 409, "based on an old version");
    assert.equal((await call("root", path, "PUT", { value: null, version: 1 })).body.value, 5);
  }
});

test("organization types can be added and retired, and an organization can only take an active one", async () => {
  const code = `T_${run.toUpperCase()}`;
  assert.equal((await call("root", "/v1/tenancy/organization-types", "POST", { code, name: "Hợp tác xã" })).status, 201);
  assert.equal((await call("root", "/v1/tenancy/organization-types", "POST", { code, name: "Hợp tác xã" })).status, 409);
  const path = `/v1/tenancy/organizations/${organizationId}`;
  assert.equal((await call("root", path, "PATCH", { organizationTypeCode: "NO_SUCH" })).status, 400);
  assert.equal((await call("root", path, "PATCH", { organizationTypeCode: code })).body.organizationTypeCode, code);
  assert.equal((await call("root", `/v1/tenancy/organization-types/${code}`, "PATCH", { status: "inactive" })).body.status, "inactive");
  assert.equal((await call("root", path, "PATCH", { organizationName: `Renamed ${run}`, organizationTypeCode: code })).status, 200, "keeps the type it already has");
  const other = (await call("root", "/v1/tenancy/organizations")).body as Json[];
  const otherId = other.find((item) => item.organizationCode === `FNB-${run}`)!.id;
  assert.equal((await call("root", `/v1/tenancy/organizations/${otherId}`, "PATCH", { organizationTypeCode: code })).status, 400);
  await db.update(organizationsTable).set({ organizationTypeCode: null }).where(eq(organizationsTable.id, organizationId));
});

test("the permissions added for partners reach databases that were seeded earlier", async () => {
  const rows = await db.select({ role: rolesTable.roleCode, permission: permissionsTable.permissionCode }).from(rolePermissionsTable)
    .innerJoin(rolesTable, eq(rolesTable.id, rolePermissionsTable.roleId))
    .innerJoin(permissionsTable, eq(permissionsTable.id, rolePermissionsTable.permissionId))
    .where(and(eq(rolePermissionsTable.allowed, true), inArray(permissionsTable.permissionCode, ["audit.read", "staff.read"])));
  const has = (role: string, permission: string) => rows.some((row) => row.role === role && row.permission === permission);
  assert.ok(has("partner_admin", "audit.read") && has("organization_admin", "audit.read") && has("partner_manager", "staff.read"));
  assert.ok(!has("partner_manager", "audit.read") && !has("cashier", "staff.read"));
});
