import { Router, type IRouter, type Request } from "express";
import { db, usersTable, membershipsTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { GetMeResponse, LoginBody, LoginResponse, RegisterBody } from "@workspace/api-zod";
import { authenticateRequest, clearSessionCookie, createSessionToken, setSessionCookie } from "../lib/auth-session";
import { hashPassword, verifyPassword } from "../lib/passwords";

const router: IRouter = Router();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_LOGIN_ATTEMPTS = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function loginKey(req: Request) {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function isRateLimited(key: string) {
  const attempt = loginAttempts.get(key);
  if (!attempt) return false;
  if (attempt.resetAt <= Date.now()) {
    loginAttempts.delete(key);
    return false;
  }
  return attempt.count >= MAX_LOGIN_ATTEMPTS;
}

function recordLoginFailure(key: string) {
  const now = Date.now();
  const current = loginAttempts.get(key);
  if (!current || current.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }
  current.count += 1;
}

router.post("/auth/login", async (req, res): Promise<void> => {
  const key = loginKey(req);
  if (isRateLimited(key)) {
    res.status(429).json({ error: "Too many login attempts. Try again later." });
    return;
  }
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.phone, parsed.data.phone));
  const passwordStatus = user?.isActive
    ? await verifyPassword(parsed.data.password, user.passwordHash)
    : "invalid";
  if (!user || !user.isActive || passwordStatus === "invalid") {
    recordLoginFailure(key);
    res.status(401).json({ error: "Invalid phone or password" });
    return;
  }

  loginAttempts.delete(key);
  if (passwordStatus === "legacy") {
    const upgradedHash = await hashPassword(parsed.data.password);
    await db.update(usersTable).set({ passwordHash: upgradedHash }).where(eq(usersTable.id, user.id));
  }

  const token = createSessionToken(user.id);
  setSessionCookie(res, token);
  res.json(LoginResponse.parse({
    token,
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      role: user.role,
      membershipTier: user.membershipTier,
      walletBalance: Number(user.walletBalance),
      points: user.points,
      createdAt: user.createdAt.toISOString(),
    },
  }));
});

router.post("/auth/preview", async (_req, res): Promise<void> => {
  const [admin] = await db
    .select()
    .from(usersTable)
    .where(and(eq(usersTable.role, "admin"), eq(usersTable.isActive, true)))
    .orderBy(usersTable.id)
    .limit(1);
  if (!admin) {
    res.status(503).json({ error: "No active administrator is available for preview." });
    return;
  }
  const token = createSessionToken(admin.id, true);
  setSessionCookie(res, token);
  res.json(LoginResponse.parse({
    token,
    user: {
      id: admin.id,
      name: "Phiên quản trị dùng chung",
      phone: "",
      email: null,
      role: "admin",
      membershipTier: admin.membershipTier,
      walletBalance: Number(admin.walletBalance),
      points: admin.points,
      createdAt: admin.createdAt.toISOString(),
    },
  }));
});

router.post("/auth/register", async (req, res): Promise<void> => {
  const parsed = RegisterBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { name, phone, password } = parsed.data;
  const [existing] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.phone, phone));
  if (existing) {
    res.status(409).json({ error: "Phone already registered" });
    return;
  }

  const passwordHash = await hashPassword(password);
  const [user] = await db.insert(usersTable).values({
    name,
    phone,
    passwordHash,
    role: "customer",
    branchId: null,
    isActive: true,
    membershipTier: "bronze",
    walletBalance: "0",
    points: 0,
  }).returning();
  await db.insert(membershipsTable).values({
    userId: user.id,
    tier: "bronze",
    points: 0,
    totalWashes: 0,
  });

  const token = createSessionToken(user.id);
  setSessionCookie(res, token);
  res.status(201).json(LoginResponse.parse({
    token,
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      role: user.role,
      membershipTier: user.membershipTier,
      walletBalance: Number(user.walletBalance),
      points: user.points,
      createdAt: user.createdAt.toISOString(),
    },
  }));
});

router.post("/auth/logout", (_req, res): void => {
  clearSessionCookie(res);
  res.sendStatus(204);
});

router.get("/auth/me", async (req, res): Promise<void> => {
  const user = await authenticateRequest(req);
  if (!user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const [record] = await db.select().from(usersTable).where(eq(usersTable.id, user.id));
  if (!record || !record.isActive) {
    clearSessionCookie(res);
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.json(GetMeResponse.parse({
    id: record.id,
    name: user.isPreview ? "Phiên quản trị dùng chung" : record.name,
    phone: user.isPreview ? "" : record.phone,
    email: user.isPreview ? null : record.email,
    role: record.role,
    membershipTier: record.membershipTier,
    walletBalance: Number(record.walletBalance),
    points: record.points,
    createdAt: record.createdAt.toISOString(),
  }));
});

export default router;
