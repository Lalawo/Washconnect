import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

const router: IRouter = Router();

router.get("/healthz", async (_req, res) => {
  try {
    await db.execute(sql`select 1`);
    const data = HealthCheckResponse.parse({ status: "ok" });
    res.json(data);
  } catch {
    res.status(503).json(HealthCheckResponse.parse({ status: "unavailable" }));
  }
});

// Public, non-secret settings the web portals read when they load, so the
// Clerk application is configured in one place (the server's environment).
router.get("/public-config", (_req, res) => {
  const clerkPublishableKey = process.env.CLERK_PUBLISHABLE_KEY?.trim() || undefined;
  const clerkProxyUrl = process.env.CLERK_PROXY_URL?.trim() || undefined;
  res.json({ clerkPublishableKey, clerkProxyUrl });
});

export default router;
