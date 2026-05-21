import { Router, type IRouter } from "express";
import { db, washBoxesTable, branchesTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router: IRouter = Router();

router.get("/boxes", async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      id: washBoxesTable.id,
      boxCode: washBoxesTable.boxCode,
      branchId: washBoxesTable.branchId,
      status: washBoxesTable.status,
      currentSessionId: washBoxesTable.currentSessionId,
      currentMode: washBoxesTable.currentMode,
      updatedAt: washBoxesTable.updatedAt,
      branchName: branchesTable.name,
      branchDistrict: branchesTable.district,
    })
    .from(washBoxesTable)
    .leftJoin(branchesTable, eq(washBoxesTable.branchId, branchesTable.id))
    .orderBy(washBoxesTable.branchId, washBoxesTable.id);
  res.json(rows);
});

router.get("/boxes/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  const [box] = await db.select().from(washBoxesTable).where(eq(washBoxesTable.id, id));
  if (!box) {
    res.status(404).json({ error: "Box not found" });
    return;
  }
  res.json(box);
});

export default router;
