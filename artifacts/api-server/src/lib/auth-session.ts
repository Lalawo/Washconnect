import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";

const SESSION_COOKIE = "washconnect_session";
const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export type AuthenticatedUser = {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  role: string;
  branchId: number | null;
  isActive: boolean;
  isPreview: boolean;
};

function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET must be configured before issuing sessions.");
  return secret;
}

function sign(payload: string) {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

export function createSessionToken(userId: number, isPreview = false) {
  const payload = Buffer.from(JSON.stringify({
    userId,
    exp: Date.now() + SESSION_MAX_AGE_MS,
    preview: isPreview,
  })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function getRequestToken(req: Request) {
  const authorization = req.headers.authorization;
  if (authorization?.startsWith("Bearer ")) return authorization.slice(7);

  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const entry of cookieHeader.split(";")) {
    const [name, ...value] = entry.trim().split("=");
    if (name === SESSION_COOKIE) {
      try {
        return decodeURIComponent(value.join("="));
      } catch {
        return null;
      }
    }
  }
  return null;
}

function decodeSessionToken(token: string) {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { userId?: unknown; exp?: unknown; preview?: unknown };
    if (!Number.isInteger(data.userId) || typeof data.exp !== "number" || data.exp <= Date.now()) return null;
    if (data.preview !== undefined && typeof data.preview !== "boolean") return null;
    return { userId: data.userId as number, isPreview: data.preview === true };
  } catch {
    return null;
  }
}

export async function authenticateRequest(req: Request): Promise<AuthenticatedUser | null> {
  const token = getRequestToken(req);
  if (!token) return null;
  const session = decodeSessionToken(token);
  if (!session) return null;

  const [user] = await db
    .select({
      id: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      email: usersTable.email,
      role: usersTable.role,
      branchId: usersTable.branchId,
      isActive: usersTable.isActive,
    })
    .from(usersTable)
    .where(eq(usersTable.id, session.userId));

  if (!user || !user.isActive) return null;
  return { ...user, isPreview: session.isPreview };
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_MS,
    path: "/api",
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api",
  });
}

export function requireAdmin(res: Response) {
  const user = res.locals.authUser as AuthenticatedUser | undefined;
  if (!user) {
    res.status(401).json({ error: "Authentication required" });
    return false;
  }
  if (user.role !== "admin") {
    res.status(403).json({ error: "Administrator access required" });
    return false;
  }
  return true;
}

export function requireStaff(res: Response) {
  const user = res.locals.authUser as AuthenticatedUser | undefined;
  if (!user) {
    res.status(401).json({ error: "Authentication required" });
    return false;
  }
  if (user.role === "customer") {
    res.status(403).json({ error: "Staff access required" });
    return false;
  }
  return true;
}

export function requireManager(res: Response) {
  const user = res.locals.authUser as AuthenticatedUser | undefined;
  if (!user) {
    res.status(401).json({ error: "Authentication required" });
    return false;
  }
  if (user.role !== "admin" && user.role !== "supervisor") {
    res.status(403).json({ error: "Manager access required" });
    return false;
  }
  return true;
}
