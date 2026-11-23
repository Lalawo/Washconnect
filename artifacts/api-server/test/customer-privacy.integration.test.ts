import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import express from "express";
import { and, eq } from "drizzle-orm";
import {
  customerAddressesTable,
  customerConsentsTable,
  db,
  pool,
  usersTable,
  vehiclesTable,
} from "@workspace/db";
import customersRouter from "../src/routes/customers";
import vehiclesRouter from "../src/routes/vehicles";
import { syncBuiltInAccessControl } from "../src/routes/auth";
import { requirePermission } from "../src/lib/access-control";

let server: Server | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let customerId = 0;
let vehicleId = 0;
let vehiclePlate = "";
let createdAddressIds: number[] = [];
let createdConsentIds: number[] = [];

async function request(
  portal: "super_admin" | "partner" | "customer",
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

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();
  const unique = crypto.randomUUID().replaceAll("-", "");
  const [customer] = await db.insert(usersTable).values({
    name: `Privacy Integration ${unique.slice(0, 6)}`,
    phone: `092${unique.slice(-7)}`,
    passwordHash: "integration-test-only",
    role: "customer",
  }).returning({ id: usersTable.id });
  customerId = customer!.id;
  vehiclePlate = `PRIVACY-${unique.slice(0, 8)}`;
  const [vehicle] = await db.insert(vehiclesTable).values({
    customerId,
    plateNumber: vehiclePlate,
    vehicleType: "car",
  }).returning({ id: vehiclesTable.id });
  vehicleId = vehicle!.id;

  const app = express();
  app.use(express.json());
  app.use("/api/customers", requirePermission("customers.read", { platformOnly: true }));
  app.use("/api/vehicles", requirePermission("vehicles.read", { platformOnly: true }));
  app.use("/api", customersRouter);
  app.use("/api", vehiclesRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  if (createdConsentIds.length) {
    for (const id of [...createdConsentIds].reverse()) {
      await db.delete(customerConsentsTable).where(eq(customerConsentsTable.id, id));
    }
  }
  if (createdAddressIds.length) {
    for (const id of createdAddressIds) {
      await db.delete(customerAddressesTable).where(eq(customerAddressesTable.id, id));
    }
  }
  if (vehicleId) await db.delete(vehiclesTable).where(eq(vehiclesTable.id, vehicleId));
  if (customerId) await db.delete(usersTable).where(eq(usersTable.id, customerId));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  await pool.end();
});

test("customer data requires scoped permissions and consent withdrawal preserves history", async () => {
  const deniedDetail = await request("partner", `/customers/${customerId}`);
  assert.equal(deniedDetail.response.status, 403);
  const deniedVehicleDetail = await request("partner", `/vehicles/${vehicleId}`);
  assert.equal(deniedVehicleDetail.response.status, 403);
  const deniedAddressWrite = await request("partner", `/customers/${customerId}/addresses`, "POST", {
    addressType: "home",
    addressLine: "Test address",
  });
  assert.equal(deniedAddressWrite.response.status, 403);
  const deniedExport = await request("partner", "/customers/export");
  assert.equal(deniedExport.response.status, 403);

  const customerDeniedExport = await request("customer", "/customers/export");
  assert.equal(customerDeniedExport.response.status, 403);

  const firstAddress = await request("super_admin", `/customers/${customerId}/addresses`, "POST", {
    addressType: "home",
    label: "Home",
    addressLine: "12 Test Street",
    isDefault: true,
  });
  assert.equal(firstAddress.response.status, 201);
  const firstAddressBody = firstAddress.body as { id: number; isDefault: boolean };
  createdAddressIds.push(firstAddressBody.id);
  assert.equal(firstAddressBody.isDefault, true);

  const replacementDefault = await request("super_admin", `/customers/${customerId}/addresses`, "POST", {
    addressType: "home",
    label: "Second home",
    addressLine: "34 Sample Avenue",
    isDefault: true,
  });
  assert.equal(replacementDefault.response.status, 201);
  const replacement = replacementDefault.body as { id: number; isDefault: boolean };
  createdAddressIds.push(replacement.id);
  assert.equal(replacement.isDefault, true);
  const defaults = await db.select().from(customerAddressesTable).where(and(
    eq(customerAddressesTable.customerId, customerId),
    eq(customerAddressesTable.addressType, "home"),
    eq(customerAddressesTable.isDefault, true),
  ));
  assert.equal(defaults.length, 1);
  const updatedAddress = await request(
    "super_admin",
    `/customers/${customerId}/addresses/${firstAddressBody.id}`,
    "PATCH",
    { addressLine: "12 Updated Test Street", isDefault: true },
  );
  assert.equal(updatedAddress.response.status, 200);
  assert.equal((updatedAddress.body as { addressLine: string }).addressLine, "12 Updated Test Street");
  const updatedDefaults = await db.select().from(customerAddressesTable).where(and(
    eq(customerAddressesTable.customerId, customerId),
    eq(customerAddressesTable.addressType, "home"),
    eq(customerAddressesTable.isDefault, true),
  ));
  assert.equal(updatedDefaults.length, 1);
  assert.equal(updatedDefaults[0]?.id, firstAddressBody.id);

  const grant = await request("super_admin", `/customers/${customerId}/consents`, "POST", {
    purpose: "service_updates",
    policyVersion: "2026-01",
    decision: "granted",
    source: "staff",
  });
  assert.equal(grant.response.status, 201);
  const grantBody = grant.body as { id: number; actorId: string; decision: string };
  createdConsentIds.push(grantBody.id);
  assert.equal(grantBody.decision, "granted");
  assert.ok(grantBody.actorId);

  const withdrawal = await request(
    "super_admin",
    `/customers/${customerId}/consents/${grantBody.id}/withdraw`,
    "POST",
    { source: "staff" },
  );
  assert.equal(withdrawal.response.status, 201);
  const withdrawalBody = withdrawal.body as { id: number; decision: string; previousConsentId: number };
  createdConsentIds.push(withdrawalBody.id);
  assert.equal(withdrawalBody.decision, "withdrawn");
  assert.equal(withdrawalBody.previousConsentId, grantBody.id);

  const consentList = await request("super_admin", `/customers/${customerId}/consents`);
  assert.equal(consentList.response.status, 200);
  assert.equal((consentList.body as Array<{ id: number }>).length, 2);

  const duplicateWithdrawal = await request(
    "super_admin",
    `/customers/${customerId}/consents/${grantBody.id}/withdraw`,
    "POST",
    { source: "staff" },
  );
  assert.equal(duplicateWithdrawal.response.status, 409);

  const detail = await request("super_admin", `/customers/${customerId}`);
  assert.equal(detail.response.status, 200);
  const detailBody = detail.body as {
    addresses: Array<{ id: number }>;
    consentHistory: Array<{ id: number; decision: string }>;
    favoriteSites: unknown[];
    washOrders: unknown[];
  };
  assert.deepEqual(detailBody.addresses.map(({ id }) => id).sort(), createdAddressIds.sort());
  assert.deepEqual(detailBody.consentHistory.map(({ decision }) => decision), ["withdrawn", "granted"]);
  assert.ok(Array.isArray(detailBody.favoriteSites));
  assert.ok(Array.isArray(detailBody.washOrders));

  const listed = await request("super_admin", "/customers");
  assert.equal(listed.response.status, 200);
  const listItem = (listed.body as Array<{
    id: number;
    totalSpend: number;
    lastVisit: string | null;
    preferredSite: string | null;
    partnerName: string | null;
    provinceName: string | null;
  }>).find((item) => item.id === customerId);
  assert.ok(listItem);
  assert.equal(typeof listItem.totalSpend, "number");
  assert.equal(typeof listItem.lastVisit === "string" || listItem.lastVisit === null, true);

  const vehicleDetail = await request("super_admin", `/vehicles/${vehicleId}`);
  assert.equal(vehicleDetail.response.status, 200);
  const vehicleBody = vehicleDetail.body as {
    totalVisits: number;
    totalSpend: number;
    serviceHistory: unknown[];
    washOrders: unknown[];
    favoriteSites: unknown[];
    packageBalances: unknown[];
    anprHistory: unknown[];
  };
  assert.equal(vehicleBody.totalVisits, 0);
  assert.equal(vehicleBody.totalSpend, 0);
  assert.ok(Array.isArray(vehicleBody.serviceHistory));
  assert.ok(Array.isArray(vehicleBody.washOrders));
  assert.ok(Array.isArray(vehicleBody.favoriteSites));
  assert.ok(Array.isArray(vehicleBody.packageBalances));
  assert.ok(Array.isArray(vehicleBody.anprHistory));
  const listedVehicles = await request("super_admin", `/vehicles?q=${encodeURIComponent(vehiclePlate)}`);
  assert.equal(listedVehicles.response.status, 200);
  const listedVehicle = (listedVehicles.body as Array<{
    id: number;
    totalSpend: number;
    lastSite: string | null;
    partnerName: string | null;
    provinceName: string | null;
  }>).find((item) => item.id === vehicleId);
  assert.ok(listedVehicle);
  assert.equal(listedVehicle.totalSpend, 0);

  const exported = await request("super_admin", "/customers/export");
  assert.equal(exported.response.status, 200);
  const exportedCustomer = (exported.body as Array<{ id: number; addresses: unknown[]; consentHistory: unknown[]; totalSpend: number }>)
    .find((item) => item.id === customerId);
  assert.ok(exportedCustomer);
  assert.equal(exportedCustomer.addresses.length, 2);
  assert.equal(exportedCustomer.consentHistory.length, 2);
  assert.equal(typeof exportedCustomer.totalSpend, "number");

  const removedAddress = await request(
    "super_admin",
    `/customers/${customerId}/addresses/${replacement.id}`,
    "DELETE",
  );
  assert.equal(removedAddress.response.status, 204);

  const addressReadDenied = await request("partner", `/customers/${customerId}/addresses`);
  assert.equal(addressReadDenied.response.status, 403);
  const consentReadDenied = await request("partner", `/customers/${customerId}/consents`);
  assert.equal(consentReadDenied.response.status, 403);
});
