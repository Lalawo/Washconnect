import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import branchesRouter from "./branches";
import boxesRouter from "./boxes";
import sessionsRouter from "./sessions";
import serviceStepsRouter from "./serviceSteps";
import devicesRouter from "./devices";
import walletRouter from "./wallet";
import membershipRouter from "./membership";
import dashboardRouter from "./dashboard";
import technicianRouter from "./technician";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(branchesRouter);
router.use(boxesRouter);
router.use(sessionsRouter);
router.use(serviceStepsRouter);
router.use(devicesRouter);
router.use(walletRouter);
router.use(membershipRouter);
router.use(dashboardRouter);
router.use(technicianRouter);

export default router;
