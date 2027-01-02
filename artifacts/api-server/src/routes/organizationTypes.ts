import { Router, type IRouter } from "express";
import { asc, eq } from "drizzle-orm";
import { db, organizationTypesTable } from "@workspace/db";
import {
  CreateOrganizationTypeBody,
  ListOrganizationTypesResponse,
  ListOrganizationTypesResponseItem,
  UpdateOrganizationTypeBody,
  UpdateOrganizationTypeParams,
} from "@workspace/api-zod";
import { requirePermission, type AccessContext } from "../lib/access-control";
import { recordTenancyAudit } from "./tenancy";

const router: IRouter = Router();
const manageTypes = requirePermission("tenancy.write", { platformOnly: true });

router.get("/v1/tenancy/organization-types", requirePermission("tenancy.read"), async (_req, res, next): Promise<void> => {
  try {
    res.json(ListOrganizationTypesResponse.parse(await db.select().from(organizationTypesTable)
      .orderBy(asc(organizationTypesTable.sortOrder), asc(organizationTypesTable.code))));
  } catch (error) { next(error); }
});

router.post("/v1/tenancy/organization-types", manageTypes, async (req, res, next): Promise<void> => {
  try {
    const body = CreateOrganizationTypeBody.safeParse(req.body);
    if (!body.success) { res.status(400).json({ error: "Mã chỉ gồm chữ in hoa, số và dấu gạch dưới; tên từ 2 đến 120 ký tự." }); return; }
    const [created] = await db.insert(organizationTypesTable).values(body.data).onConflictDoNothing().returning();
    if (!created) { res.status(409).json({ error: "Mã loại tổ chức đã tồn tại." }); return; }
    await recordTenancyAudit(res.locals.accessContext as AccessContext, "create", "organization_type", created.code, { code: created.code, name: created.name });
    res.status(201).json(ListOrganizationTypesResponseItem.parse(created));
  } catch (error) { next(error); }
});

router.patch("/v1/tenancy/organization-types/:code", manageTypes, async (req, res, next): Promise<void> => {
  try {
    const params = UpdateOrganizationTypeParams.safeParse(req.params);
    const body = UpdateOrganizationTypeBody.safeParse(req.body);
    if (!params.success || !body.success || !Object.keys(body.data).length) { res.status(400).json({ error: "Không có thay đổi hợp lệ." }); return; }
    const [before] = await db.select().from(organizationTypesTable).where(eq(organizationTypesTable.code, params.data.code)).limit(1);
    const [updated] = before
      ? await db.update(organizationTypesTable).set({ ...body.data, updatedAt: new Date() }).where(eq(organizationTypesTable.code, before.code)).returning()
      : [];
    if (!before || !updated) { res.status(404).json({ error: "Không tìm thấy loại tổ chức." }); return; }
    await recordTenancyAudit(res.locals.accessContext as AccessContext, "update", "organization_type", updated.code,
      { name: updated.name, description: updated.description, status: updated.status, sortOrder: updated.sortOrder },
      { name: before.name, description: before.description, status: before.status, sortOrder: before.sortOrder });
    res.json(ListOrganizationTypesResponseItem.parse(updated));
  } catch (error) { next(error); }
});

export default router;
