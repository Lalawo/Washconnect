import { Router, type IRouter } from "express";
import { db, serviceStepsTable } from "@workspace/db";
import { asc } from "drizzle-orm";

const router: IRouter = Router();

router.get("/service-steps", async (_req, res): Promise<void> => {
  const steps = await db.select().from(serviceStepsTable).orderBy(asc(serviceStepsTable.sequence));
  res.json(steps.map(s => ({
    ...s,
    pricePerMinute: parseFloat(s.pricePerMinute),
  })));
});

export default router;
