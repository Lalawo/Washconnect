import { Router, type IRouter } from "express";
import { requireStaff } from "../lib/auth-session";
import { db, washSessionsTable, devicesTable } from "@workspace/db";
import type { QueueEntry } from "@workspace/api-zod";
import { eq, desc } from "drizzle-orm";

const router: IRouter = Router();

router.get("/technician/queue", async (_req, res): Promise<void> => {
  if (!requireStaff(res)) return;
  const sessions = await db.select().from(washSessionsTable)
    .where(eq(washSessionsTable.status, "active"))
    .orderBy(desc(washSessionsTable.startTime))
    .limit(20);

  const queue: QueueEntry[] = sessions.map((s, i) => ({
    id: s.id,
    plateNumber: s.plateNumber ?? `51G-${10000 + i * 137}`,
    vehicleBrand: ["Honda", "Toyota", "Mazda", "Hyundai", "Ford"][i % 5],
    boxCode: s.boxCode,
    service: s.currentMode === "high_pressure" ? "Rửa áp lực cao" :
      s.currentMode === "foam" ? "Foam" :
        s.currentMode === "wax" ? "Wax & Bóng" :
          s.currentMode === "vacuum" ? "Hút bụi" :
            "Dịch vụ cơ bản",
    status: "in_progress" as const,
    startedAt: s.startTime.toISOString(),
    estimatedMinutes: 15,
  }));

  // Add some waiting entries if queue is small
  if (queue.length < 3) {
    queue.push(
      { id: 9001, plateNumber: "59A-12345", vehicleBrand: "Honda", boxCode: "A1", service: "Premium Wash", status: "waiting", startedAt: null, estimatedMinutes: 20 },
      { id: 9002, plateNumber: "30H-67890", vehicleBrand: "Toyota", boxCode: "A3", service: "Foam & Wax", status: "waiting", startedAt: null, estimatedMinutes: 25 },
    );
  }

  res.json(queue);
});

router.get("/technician/chemical-levels", async (_req, res): Promise<void> => {
  if (!requireStaff(res)) return;
  res.json([
    { id: 1, name: "Foam Soap", levelPercent: 68, status: "ok", lastRefilled: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(), branchName: "Chi nhánh Thủ Đức" },
    { id: 2, name: "Wax Coating", levelPercent: 22, status: "low", lastRefilled: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(), branchName: "Chi nhánh Thủ Đức" },
    { id: 3, name: "Spot Free Rinse", levelPercent: 85, status: "ok", lastRefilled: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString(), branchName: "Chi nhánh Quận 7" },
    { id: 4, name: "Tire Shine", levelPercent: 7, status: "critical", lastRefilled: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(), branchName: "Chi nhánh Quận 7" },
    { id: 5, name: "Engine Degreaser", levelPercent: 0, status: "empty", lastRefilled: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(), branchName: "Chi nhánh Bình Thạnh" },
    { id: 6, name: "Interior Cleaner", levelPercent: 54, status: "ok", lastRefilled: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(), branchName: "Chi nhánh Bình Thạnh" },
  ]);
});

export default router;
