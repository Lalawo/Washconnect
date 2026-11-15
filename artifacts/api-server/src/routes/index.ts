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
import techniciansRouter from "./technicians";
import customersRouter from "./customers";
import vehiclesRouter from "./vehicles";
import operationsRouter from "./operations";
import serviceCatalogRouter from "./serviceCatalog";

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
router.use(techniciansRouter);
router.use(customersRouter);
router.use(vehiclesRouter);
router.use(operationsRouter);
router.use(serviceCatalogRouter);

export default router;
