import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import {
  branchesTable,
  db,
  usersTable,
  vehiclesTable,
  washBoxesTable,
  washSessionsTable,
} from "@workspace/db";
import dashboardRouter from "../src/routes/dashboard";
import { syncBuiltInAccessControl } from "../src/routes/auth";

let server: ReturnType<ReturnType<typeof express>["listen"]> | undefined;
let baseUrl = "";
let originalNodeEnv: string | undefined;
let branchId: number | undefined;
let boxId: number | undefined;
let userId: number | undefined;
let vehicleId: number | undefined;
let sessionIds: number[] = [];
let fixtureDay = "";
const runId = randomUUID().replaceAll("-", "").slice(0, 12);

before(async () => {
  originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  await syncBuiltInAccessControl();
  const app = express();
  app.use(express.json());
  app.use("/api", dashboardRouter);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const [branch] = await db.insert(branchesTable).values({
    name: `BI filter test ${runId}`,
    address: "Integration test",
    status: "open",
  }).returning({ id: branchesTable.id });
  branchId = branch.id;
  const [box] = await db.insert(washBoxesTable).values({
    branchId,
    boxCode: `BIF-${runId}`,
    boxType: "automatic",
  }).returning({ id: washBoxesTable.id });
  boxId = box.id;
  const [user] = await db.insert(usersTable).values({
    name: `BI customer ${runId}`,
    phone: `+845${runId.slice(0, 9)}`,
    passwordHash: "integration-test",
    customerType: "individual",
  }).returning({ id: usersTable.id });
  userId = user.id;
  const [vehicle] = await db.insert(vehiclesTable).values({
    customerId: user.id,
    plateNumber: `BIF-${runId}`,
    vehicleType: "car",
    model: "Test sedan",
  }).returning({ id: vehiclesTable.id, plateNumber: vehiclesTable.plateNumber });
  vehicleId = vehicle.id;
  const startedAt = new Date(Date.now() - 60_000);
  fixtureDay = startedAt.toISOString().slice(0, 10);
  const sessions = await db.insert(washSessionsTable).values([
    {
      boxId,
      boxCode: `BIF-${runId}`,
      userId: user.id,
      plateNumber: vehicle.plateNumber,
      status: "completed",
      currentMode: "foam",
      startTime: startedAt,
      endTime: new Date(startedAt.getTime() + 30_000),
      durationSeconds: 30,
      totalAmount: "1200.00",
    },
    {
      boxId,
      boxCode: `BIF-${runId}`,
      status: "completed",
      currentMode: null,
      startTime: new Date(startedAt.getTime() + 31_000),
      endTime: new Date(startedAt.getTime() + 60_000),
      durationSeconds: 29,
      totalAmount: "500.00",
    },
  ]).returning({ id: washSessionsTable.id });
  sessionIds = sessions.map((session) => session.id);
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
  if (sessionIds.length) await db.delete(washSessionsTable).where(inArray(washSessionsTable.id, sessionIds));
  if (boxId) await db.delete(washBoxesTable).where(eq(washBoxesTable.id, boxId));
  if (vehicleId) await db.delete(vehiclesTable).where(eq(vehiclesTable.id, vehicleId));
  if (userId) await db.delete(usersTable).where(eq(usersTable.id, userId));
  if (branchId) await db.delete(branchesTable).where(eq(branchesTable.id, branchId));
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

async function report(query: string) {
  const response = await fetch(`${baseUrl}/api/dashboard/bi?${query}`, {
    headers: { "x-washconnect-dev-portal": "super_admin" },
  });
  const body = await response.json() as Record<string, any>;
  assert.equal(response.status, 200, JSON.stringify(body));
  return body;
}

test("BI filters classify completed washes by model, vehicle, and customer type", async () => {
  assert.ok(branchId);
  const base = `from=${fixtureDay}&to=${fixtureDay}&branchId=${branchId}`;
  const classified = await report(`${base}&model=foam&vehicleType=car&customerType=individual`);
  assert.equal(classified.summary.completedWashes, 1, JSON.stringify(classified));
  assert.equal(classified.summary.uniqueVehicles, 1);
  assert.deepEqual(classified.byVehicleType, [{ type: "car", revenue: 1200, washes: 1, uniqueVehicles: 1 }]);
  assert.deepEqual(classified.byCustomerType, [{ type: "individual", revenue: 1200, washes: 1, uniqueCustomers: 1 }]);

  const unclassified = await report(`${base}&model=unclassified&vehicleType=unclassified&customerType=unclassified`);
  assert.equal(unclassified.summary.completedWashes, 1);
  assert.deepEqual(unclassified.byMode, [{ mode: "unclassified", washes: 1, revenue: 500 }]);
  assert.deepEqual(unclassified.byVehicleType, [{ type: "unclassified", revenue: 500, washes: 1, uniqueVehicles: 0 }]);
  assert.deepEqual(unclassified.byCustomerType, [{ type: "unclassified", revenue: 500, washes: 1, uniqueCustomers: 0 }]);
});
