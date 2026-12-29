import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  auditLogsTable,
  customerBusinessDepartmentsTable,
  customerBusinessLocationsTable,
  customerBusinessMembersTable,
  customerBusinessesTable,
  customerBusinessVehiclesTable,
  customerPackageEntitlementsTable,
  db,
  packageLedgerTable,
  servicePackagesTable,
  usersTable,
  vehicleCustomerLinksTable,
  vehiclePlateHistoryTable,
  vehiclesTable,
} from "@workspace/db";
import customerPortalRouter from "../src/routes/customerPortal";

let server: ReturnType<typeof app.listen> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let createdBusinessId = 0;
let createdPackageId = 0;
const createdCustomerIds: number[] = [];
const createdVehicleIds: number[] = [];
const createdEntitlementIds: number[] = [];
const createdAuditEntityIds = new Set<string>();
const runId = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

async function request(
  portal: "customer" | "business",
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

function uniquePhone(prefix: string, offset = 0) {
  const suffix = (Number.parseInt(runId.slice(-7), 16) + offset).toString().slice(-7).padStart(7, "0");
  return `${prefix}${suffix}`;
}

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  const app = express();
  app.use(express.json());
  app.use("/api", customerPortalRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  if (createdAuditEntityIds.size) {
    await db.delete(auditLogsTable).where(inArray(auditLogsTable.entityId, [...createdAuditEntityIds]));
  }
  if (createdEntitlementIds.length) {
    await db.delete(packageLedgerTable).where(inArray(packageLedgerTable.entitlementId, createdEntitlementIds));
    await db.delete(customerPackageEntitlementsTable)
      .where(inArray(customerPackageEntitlementsTable.id, createdEntitlementIds));
  }
  if (createdBusinessId) {
    await db.delete(customerBusinessVehiclesTable)
      .where(eq(customerBusinessVehiclesTable.businessId, createdBusinessId));
    await db.delete(customerBusinessMembersTable)
      .where(eq(customerBusinessMembersTable.businessId, createdBusinessId));
    await db.delete(customerBusinessDepartmentsTable)
      .where(eq(customerBusinessDepartmentsTable.businessId, createdBusinessId));
    await db.delete(customerBusinessLocationsTable)
      .where(eq(customerBusinessLocationsTable.businessId, createdBusinessId));
    await db.delete(customerBusinessesTable).where(eq(customerBusinessesTable.id, createdBusinessId));
  }
  if (createdVehicleIds.length) {
    await db.delete(vehicleCustomerLinksTable).where(inArray(vehicleCustomerLinksTable.vehicleId, createdVehicleIds));
    await db.delete(vehiclePlateHistoryTable).where(inArray(vehiclePlateHistoryTable.vehicleId, createdVehicleIds));
    await db.delete(vehiclesTable).where(inArray(vehiclesTable.id, createdVehicleIds));
  }
  if (createdCustomerIds.length) {
    await db.delete(usersTable).where(inArray(usersTable.id, createdCustomerIds));
  }
  if (createdPackageId) {
    await db.delete(servicePackagesTable).where(eq(servicePackagesTable.id, createdPackageId));
  }
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test("typing the phone of a kiosk profile does not open that profile", async () => {
  // The development customer signs in with 0909000001; a kiosk already saved that number.
  const phone = "0909000001";
  if ((await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.phone, phone))).length) return;
  const [saved] = await db.insert(usersTable).values({ name: "Khách kiosk", phone, passwordHash: "x", role: "customer" }).returning();
  try {
    const result = await request("customer", "/customer-portal/me", "POST", { name: "Người khác", phone: "+84 909 000 001" });
    assert.equal(result.response.status, 409);
    assert.equal((result.body as { code?: string }).code, "PHONE_VERIFICATION_REQUIRED");
    const [after] = await db.select().from(usersTable).where(eq(usersTable.id, saved!.id));
    assert.equal(after!.clerkUserId, null);
    assert.equal(after!.name, "Khách kiosk");
  } finally {
    await db.delete(usersTable).where(eq(usersTable.id, saved!.id));
  }
});

test("customer and business portals keep shared records scoped and auditable", async () => {
  const customerProfileResult = await request("customer", "/customer-portal/me");
  assert.equal(customerProfileResult.response.status, 200);
  const customerProfile = customerProfileResult.body as {
    profile: { id: number };
    vehicles: unknown[];
  };
  assert.ok(customerProfile.profile.id > 0);

  const personalVehicleResult = await request("customer", "/customer-portal/vehicles", "POST", {
    plateNumber: `TST-${runId}`,
    vehicleType: "car",
    brand: "Test brand",
  });
  assert.equal(personalVehicleResult.response.status, 201);
  const personalVehicle = personalVehicleResult.body as { id: number; relationshipType: string };
  createdVehicleIds.push(personalVehicle.id);
  assert.equal(personalVehicle.relationshipType, "owner");

  const delegatePhone = uniquePhone("091");
  const sharedAsUser = await request("customer", `/customer-portal/vehicles/${personalVehicle.id}/users`, "POST", {
    name: "Vehicle user test",
    phone: delegatePhone,
    relationshipType: "user",
  });
  assert.equal(sharedAsUser.response.status, 201);
  const delegate = (sharedAsUser.body as { customerRelations: Array<{ customerId: number; relationshipType: string }> })
    .customerRelations.find((item) => item.relationshipType === "user");
  assert.ok(delegate);
  createdCustomerIds.push(delegate.customerId);

  const sharedAsPayer = await request("customer", `/customer-portal/vehicles/${personalVehicle.id}/users`, "POST", {
    name: "Vehicle payer test",
    phone: delegatePhone,
    relationshipType: "payer",
  });
  assert.equal(sharedAsPayer.response.status, 201);
  const relationships = (sharedAsPayer.body as { customerRelations: Array<{ relationshipType: string }> }).customerRelations;
  assert.ok(relationships.some((item) => item.relationshipType === "user"));
  assert.ok(relationships.some((item) => item.relationshipType === "payer"));

  const ownershipTransfer = await request(
    "customer",
    `/customer-portal/vehicles/${personalVehicle.id}/users`,
    "POST",
    { name: "Vehicle user test", phone: delegatePhone, relationshipType: "owner" },
  );
  assert.equal(ownershipTransfer.response.status, 201);
  assert.equal((ownershipTransfer.body as { relationshipType: string }).relationshipType, "owner");
  const currentOwners = await db.select().from(vehicleCustomerLinksTable)
    .where(and(
      eq(vehicleCustomerLinksTable.vehicleId, personalVehicle.id),
      eq(vehicleCustomerLinksTable.relationshipType, "owner"),
      eq(vehicleCustomerLinksTable.status, "active"),
    ));
  assert.equal(currentOwners.length, 1);
  assert.equal(currentOwners[0]?.customerId, delegate.customerId);
  createdAuditEntityIds.add(String(personalVehicle.id));
  const oldOwnerEdit = await request("customer", `/customer-portal/vehicles/${personalVehicle.id}`, "PATCH", {
    color: "black",
  });
  assert.equal(oldOwnerEdit.response.status, 404);

  const businessProfileResult = await request("business", "/customer-portal/me");
  assert.equal(businessProfileResult.response.status, 200);
  const businessProfile = businessProfileResult.body as { profile: { id: number } };
  const taxCode = `T${runId}`;
  const createdBusiness = await request("business", "/customer-portal/businesses", "POST", {
    legalName: `Portal integration company ${runId}`,
    taxCode,
    contactName: "Test Owner",
    email: `owner-${runId}@example.test`,
    phone: uniquePhone("093"),
    locationName: "Head office",
    address: "1 Integration Street",
  });
  assert.equal(createdBusiness.response.status, 201);
  createdBusinessId = (createdBusiness.body as { id: number }).id;
  createdAuditEntityIds.add(String(createdBusinessId));

  const initialDetailResult = await request("business", `/customer-portal/businesses/${createdBusinessId}`);
  assert.equal(initialDetailResult.response.status, 200);
  const initialDetail = initialDetailResult.body as {
    locations: Array<{ id: number }>;
    members: Array<{ customerId: number; memberRole: string }>;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
  };
  assert.equal(initialDetail.contactName, "Test Owner");
  assert.equal(initialDetail.contactEmail, `owner-${runId}@example.test`);
  assert.ok(initialDetail.contactPhone.length > 0);
  assert.equal(initialDetail.members.find((member) => member.customerId === businessProfile.profile.id)?.memberRole, "owner");
  const locationId = initialDetail.locations[0]!.id;
  createdAuditEntityIds.add(String(locationId));

  const departmentResult = await request("business", `/customer-portal/businesses/${createdBusinessId}/departments`, "POST", {
    departmentName: `Fleet ${runId}`,
  });
  assert.equal(departmentResult.response.status, 201);
  const departmentId = (departmentResult.body as { id: number }).id;
  createdAuditEntityIds.add(String(departmentId));

  const employeePhone = uniquePhone("094", 1);
  const employeeResult = await request("business", `/customer-portal/businesses/${createdBusinessId}/members`, "POST", {
    name: "Fleet driver test",
    phone: employeePhone,
    email: `driver-${runId}@example.test`,
    role: "driver",
    departmentId,
  });
  assert.equal(employeeResult.response.status, 201);
  const employee = employeeResult.body as { customerId: number; departmentId: number | null };
  assert.equal(employee.departmentId, departmentId);
  createdCustomerIds.push(employee.customerId);
  const [employeeMembership] = await db.select({ id: customerBusinessMembersTable.id })
    .from(customerBusinessMembersTable)
    .where(and(
      eq(customerBusinessMembersTable.businessId, createdBusinessId),
      eq(customerBusinessMembersTable.customerId, employee.customerId),
    ))
    .limit(1);
  if (employeeMembership) createdAuditEntityIds.add(String(employeeMembership.id));

  const packageCode = `PORTAL-${runId}`;
  const [servicePackage] = await db.insert(servicePackagesTable).values({
    packageCode,
    packageName: `Portal test package ${runId}`,
    description: "",
    price: "100",
    includedUses: 5,
    validDays: 30,
    coveredVehicleTypes: ["car"],
    coveredModes: ["manual"],
    status: "active",
  }).returning({ id: servicePackagesTable.id });
  createdPackageId = servicePackage.id;

  const businessVehicleResult = await request("business", `/customer-portal/businesses/${createdBusinessId}/vehicles`, "POST", {
    plateNumber: `BIZ-${runId}`,
    vehicleType: "car",
    brand: "Fleet brand",
    assignedCustomerId: employee.customerId,
    locationId,
  });
  assert.equal(businessVehicleResult.response.status, 201);
  const businessVehicle = businessVehicleResult.body as { vehicleId: number; id: number; assignedCustomerId: number };
  assert.equal(businessVehicle.assignedCustomerId, employee.customerId);
  createdVehicleIds.push(businessVehicle.vehicleId);
  createdAuditEntityIds.add(String(businessVehicle.id));

  const benefitResult = await request("business", `/customer-portal/businesses/${createdBusinessId}/benefits`, "POST", {
    packageId: createdPackageId,
    customerId: employee.customerId,
    vehicleId: businessVehicle.vehicleId,
    businessLocationId: locationId,
    idempotencyKey: `benefit-${runId}`,
    reason: "Integration test allocation",
  });
  assert.equal(benefitResult.response.status, 201);
  const entitlement = benefitResult.body as { id: number; businessId: number; vehicleId: number; remainingUses: number };
  createdEntitlementIds.push(entitlement.id);
  createdAuditEntityIds.add(String(entitlement.id));
  assert.equal(entitlement.businessId, createdBusinessId);
  assert.equal(entitlement.vehicleId, businessVehicle.vehicleId);
  assert.equal(entitlement.remainingUses, 5);

  const businessUsage = await request(
    "business",
    `/customer-portal/business-usage?businessId=${createdBusinessId}&from=2026-01-01&to=2026-12-31`,
  );
  assert.equal(businessUsage.response.status, 200);
  assert.equal((businessUsage.body as { totalVisits: number }).totalVisits, 0);

  const unrelatedCustomerAccess = await request("customer", `/customer-portal/businesses/${createdBusinessId}`);
  assert.equal(unrelatedCustomerAccess.response.status, 404);

  await db.update(customerBusinessMembersTable).set({ memberRole: "driver" })
    .where(and(
      eq(customerBusinessMembersTable.businessId, createdBusinessId),
      eq(customerBusinessMembersTable.customerId, businessProfile.profile.id),
    ));
  await db.update(customerBusinessVehiclesTable)
    .set({ assignedCustomerId: businessProfile.profile.id })
    .where(and(
      eq(customerBusinessVehiclesTable.businessId, createdBusinessId),
      eq(customerBusinessVehiclesTable.vehicleId, businessVehicle.vehicleId),
    ));
  const driverDetailResult = await request("business", `/customer-portal/businesses/${createdBusinessId}`);
  assert.equal(driverDetailResult.response.status, 200);
  const driverDetail = driverDetailResult.body as {
    taxCode: string | null;
    members: Array<{ customerId: number }>;
    vehicles: Array<{ vehicleId: number }>;
    benefits: Array<{ id: number }>;
  };
  assert.equal(driverDetail.taxCode, null);
  assert.deepEqual(driverDetail.members.map((member) => member.customerId), [businessProfile.profile.id]);
  assert.deepEqual(driverDetail.vehicles.map((vehicle) => vehicle.vehicleId), [businessVehicle.vehicleId]);
  assert.equal(driverDetail.benefits.length, 0);
});
