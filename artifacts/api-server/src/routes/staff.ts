import { Router, type IRouter } from "express";
import { db, usersTable } from "@workspace/db";
import { asc, ne } from "drizzle-orm";
import { ListStaffResponse } from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/staff", async (_req, res): Promise<void> => {
  const staff = await db
    .select({
      id: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      email: usersTable.email,
      role: usersTable.role,
      createdAt: usersTable.createdAt,
    })
    .from(usersTable)
    .where(ne(usersTable.role, "customer"))
    .orderBy(asc(usersTable.role), asc(usersTable.name));

  res.json(ListStaffResponse.parse(staff.map((member) => ({
    ...member,
    createdAt: member.createdAt.toISOString(),
  }))));
});

export default router;
