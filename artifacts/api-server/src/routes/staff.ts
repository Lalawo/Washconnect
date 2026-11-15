import { Router, type IRouter } from "express";
import { db, branchesTable, usersTable } from "@workspace/db";
import { and, asc, eq, ne } from "drizzle-orm";
import {
  CreateStaffBody,
  ListStaffResponse,
  ListStaffResponseItem,
  UpdateStaffBody,
  UpdateStaffParams,
} from "@workspace/api-zod";
import { hashPassword } from "../lib/passwords";
import { requireAdmin, type AuthenticatedUser } from "../lib/auth-session";

const router: IRouter = Router();

async function staffById(id: number) {
  const [member] = await db
    .select({
      id: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      email: usersTable.email,
      role: usersTable.role,
      branchId: usersTable.branchId,
      branchName: branchesTable.name,
      isActive: usersTable.isActive,
      createdAt: usersTable.createdAt,
    })
    .from(usersTable)
    .leftJoin(branchesTable, eq(usersTable.branchId, branchesTable.id))
    .where(and(eq(usersTable.id, id), ne(usersTable.role, "customer")));
  return member
    ? ListStaffResponseItem.parse({ ...member, createdAt: member.createdAt.toISOString() })
    : null;
}

async function branchExists(branchId: number | null | undefined) {
  if (branchId == null) return true;
  const [branch] = await db.select({ id: branchesTable.id }).from(branchesTable).where(eq(branchesTable.id, branchId));
  return Boolean(branch);
}

function handlePhoneConflict(error: unknown) {
  return (error as { code?: string } | null)?.code === "23505";
}

router.get("/staff", async (_req, res): Promise<void> => {
  if (!requireAdmin(res)) return;
  const staff = await db
    .select({
      id: usersTable.id,
      name: usersTable.name,
      phone: usersTable.phone,
      email: usersTable.email,
      role: usersTable.role,
      branchId: usersTable.branchId,
      branchName: branchesTable.name,
      isActive: usersTable.isActive,
      createdAt: usersTable.createdAt,
    })
    .from(usersTable)
    .leftJoin(branchesTable, eq(usersTable.branchId, branchesTable.id))
    .where(ne(usersTable.role, "customer"))
    .orderBy(asc(usersTable.role), asc(usersTable.name));

  res.json(ListStaffResponse.parse(staff.map((member) => ({
    ...member,
    branchName: member.branchName ?? null,
    createdAt: member.createdAt.toISOString(),
  }))));
});

router.post("/staff", async (req, res): Promise<void> => {
  if (!requireAdmin(res)) return;
  const parsed = CreateStaffBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!(await branchExists(parsed.data.branchId))) {
    res.status(400).json({ error: "Branch not found" });
    return;
  }
  const [existing] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.phone, parsed.data.phone));
  if (existing) {
    res.status(409).json({ error: "Phone number already exists" });
    return;
  }

  try {
    const passwordHash = await hashPassword(parsed.data.password);
    const [created] = await db.insert(usersTable).values({
      name: parsed.data.name.trim(),
      phone: parsed.data.phone.trim(),
      email: parsed.data.email ?? null,
      passwordHash,
      role: parsed.data.role,
      branchId: parsed.data.branchId ?? null,
      isActive: true,
    }).returning({ id: usersTable.id });
    const member = await staffById(created.id);
    if (!member) {
      res.status(500).json({ error: "Staff account could not be loaded" });
      return;
    }
    res.status(201).json(member);
  } catch (error) {
    if (handlePhoneConflict(error)) {
      res.status(409).json({ error: "Phone number already exists" });
      return;
    }
    throw error;
  }
});

router.patch("/staff/:id", async (req, res): Promise<void> => {
  if (!requireAdmin(res)) return;
  const params = UpdateStaffParams.safeParse(req.params);
  const parsed = UpdateStaffBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const data = parsed.data;
  if (!Object.keys(data).length) {
    res.status(400).json({ error: "Provide at least one field to update" });
    return;
  }
  if (!(await branchExists(data.branchId))) {
    res.status(400).json({ error: "Branch not found" });
    return;
  }

  const [current] = await db.select().from(usersTable).where(eq(usersTable.id, params.data.id));
  if (!current || current.role === "customer") {
    res.status(404).json({ error: "Staff account not found" });
    return;
  }
  const admin = res.locals.authUser as AuthenticatedUser;
  if (current.id === admin.id && (data.isActive === false || (data.role !== undefined && data.role !== "admin"))) {
    res.status(400).json({ error: "You cannot remove your own administrator access" });
    return;
  }
  const demotesActiveAdmin = current.role === "admin" && current.isActive
    && (data.isActive === false || (data.role !== undefined && data.role !== "admin"));
  if (demotesActiveAdmin) {
    const activeAdmins = await db.select({ id: usersTable.id }).from(usersTable).where(and(
      eq(usersTable.role, "admin"),
      eq(usersTable.isActive, true),
    ));
    if (activeAdmins.length <= 1) {
      res.status(400).json({ error: "At least one active administrator must remain" });
      return;
    }
  }
  if (data.phone !== undefined && data.phone !== current.phone) {
    const [duplicate] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.phone, data.phone));
    if (duplicate) {
      res.status(409).json({ error: "Phone number already exists" });
      return;
    }
  }

  const update: Partial<typeof usersTable.$inferInsert> = {};
  if (data.name !== undefined) update.name = data.name.trim();
  if (data.phone !== undefined) update.phone = data.phone.trim();
  if (data.email !== undefined) update.email = data.email;
  if (data.role !== undefined) update.role = data.role;
  if (data.branchId !== undefined) update.branchId = data.branchId;
  if (data.isActive !== undefined) update.isActive = data.isActive;
  if (data.password) update.passwordHash = await hashPassword(data.password);

  try {
    await db.update(usersTable).set(update).where(eq(usersTable.id, params.data.id));
    const member = await staffById(params.data.id);
    if (!member) {
      res.status(404).json({ error: "Staff account not found" });
      return;
    }
    res.json(member);
  } catch (error) {
    if (handlePhoneConflict(error)) {
      res.status(409).json({ error: "Phone number already exists" });
      return;
    }
    throw error;
  }
});

export default router;
