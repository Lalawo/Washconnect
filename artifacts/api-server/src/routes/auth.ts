import { Router, type IRouter } from "express";
import { db, usersTable, membershipsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { z } from "zod";

const router: IRouter = Router();

const loginSchema = z.object({ phone: z.string(), password: z.string() });
const registerSchema = z.object({ name: z.string(), phone: z.string(), password: z.string() });

function hashPassword(password: string): string {
  // Simple hash for demo — in production use bcrypt
  return Buffer.from(password).toString("base64");
}

function makeToken(userId: number): string {
  return Buffer.from(JSON.stringify({ userId, ts: Date.now() })).toString("base64");
}

router.post("/auth/login", async (req, res): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { phone, password } = parsed.data;
  const [user] = await db.select().from(usersTable).where(eq(usersTable.phone, phone));
  if (!user || user.passwordHash !== hashPassword(password)) {
    res.status(401).json({ error: "Invalid phone or password" });
    return;
  }
  res.json({
    token: makeToken(user.id),
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      role: user.role,
      membershipTier: user.membershipTier,
      walletBalance: parseFloat(user.walletBalance),
      points: user.points,
      createdAt: user.createdAt.toISOString(),
    },
  });
});

router.post("/auth/register", async (req, res): Promise<void> => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { name, phone, password } = parsed.data;
  const existing = await db.select().from(usersTable).where(eq(usersTable.phone, phone));
  if (existing.length > 0) {
    res.status(400).json({ error: "Phone already registered" });
    return;
  }
  const [user] = await db.insert(usersTable).values({
    name,
    phone,
    passwordHash: hashPassword(password),
    role: "customer",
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
  res.status(201).json({
    token: makeToken(user.id),
    user: {
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      role: user.role,
      membershipTier: user.membershipTier,
      walletBalance: parseFloat(user.walletBalance),
      points: user.points,
      createdAt: user.createdAt.toISOString(),
    },
  });
});

router.get("/auth/me", async (req, res): Promise<void> => {
  const auth = req.headers.authorization;
  if (!auth) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  try {
    const token = auth.replace("Bearer ", "");
    const { userId } = JSON.parse(Buffer.from(token, "base64").toString());
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json({
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      role: user.role,
      membershipTier: user.membershipTier,
      walletBalance: parseFloat(user.walletBalance),
      points: user.points,
      createdAt: user.createdAt.toISOString(),
    });
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
});

export default router;
