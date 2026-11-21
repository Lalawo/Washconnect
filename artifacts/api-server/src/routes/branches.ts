import { Router, type IRouter } from "express";
import { db, branchesTable, washBoxesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { AccessContext } from "../lib/access-control";

const router: IRouter = Router();

router.get("/branches", async (_req, res): Promise<void> => {
  const context = res.locals.accessContext as AccessContext;
  const branches = await db.select().from(branchesTable).orderBy(branchesTable.id);
  const visibleBranches = context?.isPlatformAdmin
    ? branches
    : branches.filter((branch) => context?.allowedBranchIds.includes(branch.id));
  res.json(visibleBranches.map(b => ({
    ...b,
    lat: b.lat ? parseFloat(b.lat) : null,
    lng: b.lng ? parseFloat(b.lng) : null,
  })));
});

router.get("/branches/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  const [branch] = await db.select().from(branchesTable).where(eq(branchesTable.id, id));
  if (!branch) {
    res.status(404).json({ error: "Branch not found" });
    return;
  }
  res.json({ ...branch, lat: branch.lat ? parseFloat(branch.lat) : null, lng: branch.lng ? parseFloat(branch.lng) : null });
});

router.get("/branches/:branchId/boxes", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.branchId) ? req.params.branchId[0] : req.params.branchId;
  const branchId = parseInt(raw, 10);
  const boxes = await db.select().from(washBoxesTable).where(eq(washBoxesTable.branchId, branchId));
  res.json(boxes);
});

export default router;
