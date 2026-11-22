import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import express from "express";
import { eq } from "drizzle-orm";
import { db, pool, usersTable, vehiclesTable } from "@workspace/db";
import vehiclesRouter from "../src/routes/vehicles";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: Server | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let customerId = 0;
let vehicleId = 0;
let plateNumber = "";

async function request(portal: "super_admin" | "partner", path: string) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { "x-washconnect-dev-portal": portal },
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

  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const [customer] = await db.insert(usersTable).values({
    name: `Vehicle 360 ${suffix}`,
    phone: `093${suffix.slice(-7)}`,
    passwordHash: "integration-test-only",
    role: "customer",
  }).returning({ id: usersTable.id });
  customerId = customer!.id;
  plateNumber = `V360-${suffix}`;
  const [vehicle] = await db.insert(vehiclesTable).values({
    customerId,
    plateNumber,
    vehicleType: "car",
    brand: "Test",
    model: "Network",
    color: "Blue",
  }).returning({ id: vehiclesTable.id });
  vehicleId = vehicle!.id;

  const app = express();
  app.use(express.json());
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
  if (vehicleId) await db.delete(vehiclesTable).where(eq(vehiclesTable.id, vehicleId));
  if (customerId) await db.delete(usersTable).where(eq(usersTable.id, customerId));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  await pool.end();
});

test("Super Admin can load live vehicle list and 360 history fields", async () => {
  const list = await request("super_admin", `/vehicles?q=${encodeURIComponent(plateNumber)}`);
  assert.equal(list.response.status, 200);
  const item = (list.body as Array<Record<string, unknown>>).find((row) => row.id === vehicleId);
  assert.ok(item);
  assert.equal(item.plateNumber, plateNumber);
  assert.equal(item.totalVisits, 0);
  assert.equal(item.partnerName, null);
  assert.equal(item.provinceName, null);

  const detail = await request("super_admin", `/vehicles/${vehicleId}`);
  assert.equal(detail.response.status, 200);
  const profile = detail.body as Record<string, unknown>;
  assert.equal(profile.totalVisits, 0);
  assert.equal(profile.totalSpend, 0);
  assert.deepEqual(profile.recentVisits, []);
  assert.deepEqual(profile.sitesVisited, []);
  assert.deepEqual(profile.packageBalances, []);
  assert.deepEqual(profile.anprHistory, []);
});

test("partner portal cannot read the global vehicle master", async () => {
  const result = await request("partner", `/vehicles/${vehicleId}`);
  assert.equal(result.response.status, 403);
});
