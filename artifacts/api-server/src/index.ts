import type { Server } from "node:http";
import { clerkClient } from "@clerk/express";
import { pool } from "@workspace/db";
import app from "./app";
import { watchConnections } from "./lib/deviceGateway";
import { logger } from "./lib/logger";
import { validateRuntimeConfig } from "./lib/runtimeConfig";
import { syncBuiltInAccessControl } from "./routes/auth";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

let server: Server | undefined;
let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down API server");
  const forceExit = setTimeout(() => {
    logger.error("Graceful shutdown timed out; exiting");
    process.exit(1);
  }, Number(process.env.SHUTDOWN_TIMEOUT_MS ?? 15_000));
  forceExit.unref();

  try {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await pool.end();
    logger.info("API server stopped");
    process.exit(0);
  } catch (err) {
    logger.error({ err }, "Error during shutdown");
    process.exit(1);
  }
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection");
});

async function startServer() {
  validateRuntimeConfig();
  await syncBuiltInAccessControl();
  server = app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port, env: process.env.NODE_ENV }, "Server listening");
  });
  const watch = setInterval(() => void watchConnections().catch((err) => logger.error({ err }, "Could not check device connections")), 60_000);
  watch.unref();
  // Keep-alive must outlive the platform proxy's idle timeout to avoid 502s.
  server.keepAliveTimeout = Number(process.env.KEEP_ALIVE_TIMEOUT_MS ?? 65_000);
  server.headersTimeout = server.keepAliveTimeout + 5_000;
}

function clerkFrontendApiFromPublishableKey(key: string | undefined) {
  const encoded = key?.trim().replace(/^pk_(test|live)_/, "");
  if (!encoded) return null;
  try {
    return Buffer.from(encoded, "base64").toString("utf8").replace(/\$$/, "");
  } catch {
    return null;
  }
}

// Verifies at start-up that CLERK_SECRET_KEY is accepted by Clerk. A wrong,
// revoked or mismatched key makes every signed-in API call return 401.
async function checkClerkKeys() {
  const frontendApi = clerkFrontendApiFromPublishableKey(process.env.CLERK_PUBLISHABLE_KEY);
  try {
    const users = await clerkClient.users.getCount();
    logger.info({ clerkFrontendApi: frontendApi, clerkUserCount: users }, "Clerk secret key accepted");
  } catch (err) {
    const status = (err as { status?: number }).status;
    logger.error(
      { clerkFrontendApi: frontendApi, status },
      "CLERK_SECRET_KEY was rejected by Clerk. Sign-in will not work: copy the Secret key from the SAME Clerk application as the publishable key and redeploy.",
    );
  }
}

void startServer().then(() => checkClerkKeys()).catch((err: unknown) => {
  logger.error({ err }, "Error preparing API server");
  process.exit(1);
});
