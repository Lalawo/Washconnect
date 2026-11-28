import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { after, before, test } from "node:test";
import { schemaReadinessErrorHandler } from "./schemaReadiness.ts";

let server;
let baseUrl = "";

before(async () => {
  const app = express();
  app.get("/missing-table", (_req, _res, next) => next({
    code: "42P01",
    message: 'relation "private_service_master" does not exist',
  }));
  app.get("/wrapped-missing-column", (_req, _res, next) => next({
    cause: { code: "42703", message: 'column "internal_column" does not exist' },
  }));
  app.get("/schema-ready", (_req, res) => res.json({ ready: true }));
  app.use(schemaReadinessErrorHandler);
  app.use((error, _req, res, _next) => {
    res.status(500).json({ code: "internal_error", error: error.message });
  });
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, "close");
  }
});

test("missing database relations return actionable 503 without exposing SQL details", async () => {
  const response = await fetch(`${baseUrl}/missing-table`);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.deepEqual(Object.keys(body).sort(), ["action", "code", "error"]);
  assert.equal(body.code, "schema_not_ready");
  assert.match(body.error, /database development/);
  assert.match(body.action, /migration.*Replit/i);
  assert.ok(!JSON.stringify(body).includes("private_service_master"));
});

test("wrapped schema errors are translated and ready requests still succeed", async () => {
  const missingColumn = await fetch(`${baseUrl}/wrapped-missing-column`);
  assert.equal(missingColumn.status, 503);
  assert.equal((await missingColumn.json()).code, "schema_not_ready");

  const ready = await fetch(`${baseUrl}/schema-ready`);
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), { ready: true });
});
