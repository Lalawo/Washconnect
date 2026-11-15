import { Router, type IRouter } from "express";
import { requireManager } from "../lib/auth-session";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router: IRouter = Router();

router.get("/technicians", async (_req, res): Promise<void> => {
  if (!requireManager(res)) return;
  const techs = await db
    .select({
      id: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      email: usersTable.email,
      createdAt: usersTable.createdAt,
    })
    .from(usersTable)
    .where(eq(usersTable.role, "technician"))
    .orderBy(usersTable.id);

  res.json(techs.map(t => ({
    ...t,
    createdAt: t.createdAt.toISOString(),
    sessionsToday: 0,
    status: "available" as const,
  })));
});

export default router;
