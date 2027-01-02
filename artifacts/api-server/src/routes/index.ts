import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import accessManagementRouter from "./accessManagement";
import systemSettingsRouter from "./systemSettings";
import organizationTypesRouter from "./organizationTypes";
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
import masterDataImportRouter from "./masterDataImport";
import operationsRouter from "./operations";
import anprRouter from "./anpr";
import operationFinanceRouter from "./operationFinance";
import serviceCatalogRouter from "./serviceCatalog";
import servicePackageConfigurationRouter from "./servicePackageConfiguration";
import servicePricingRouter from "./servicePricing";
import staffRouter from "./staff";
import packagesRouter from "./packages";
import salesRouter from "./sales";
import partnerSiteDeleteRouter from "./partnerSiteDelete";
import partnerSiteImportRouter from "./partnerSiteImport";
import tenancyRouter from "./tenancy";
import geographyRouter from "./geography";
import administrativeGeographyRouter from "./administrativeGeography";
import locationConfigurationRouter from "./locationConfiguration";
import paymentConfigurationRouter from "./paymentConfiguration";
import franchiseRouter from "./franchise";
import franchiseLocationDevelopmentRouter from "./franchiseLocationDevelopment";
import siteDevelopmentRouter from "./siteDevelopment";
import siteDossiersRouter from "./siteDossiers";
import siteSetupRouter from "./siteSetup";
import washModelsRouter from "./washModels";
import washWorkflowsRouter from "./washWorkflows";
import stationOperationsRouter from "./stationOperations";
import customerPortalRouter from "./customerPortal";
import incidentsRouter from "./incidents";
import masterDataDuplicatesRouter from "./masterDataDuplicates";
import partnerRightsRouter from "./partnerRights";
import resourceProfilesRouter from "./resourceProfiles";
import stationResourcesRouter from "./stationResources";
import masterCatalogsRouter from "./masterCatalogs";
import vehicleTypeProfilesRouter from "./vehicleTypeProfiles";
import { requireActivePortalUser, requirePermission } from "../lib/access-control";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(customerPortalRouter);
router.use(requireActivePortalUser);
router.use(accessManagementRouter);
router.use(systemSettingsRouter);
router.use(organizationTypesRouter);
router.use(masterDataImportRouter);
router.use(masterDataDuplicatesRouter);
router.use(partnerSiteDeleteRouter);
router.use(partnerSiteImportRouter);
router.use(tenancyRouter);
router.use(vehicleTypeProfilesRouter);
router.use(masterCatalogsRouter);
router.use(partnerRightsRouter);
router.use(resourceProfilesRouter);
router.use(stationResourcesRouter);
router.use(geographyRouter);
router.use(administrativeGeographyRouter);
router.use(locationConfigurationRouter);
router.use(paymentConfigurationRouter);
router.use(franchiseRouter);
router.use(franchiseLocationDevelopmentRouter);
router.use(siteDevelopmentRouter);
router.use(siteDossiersRouter);
router.use(siteSetupRouter);
router.use(washModelsRouter);
router.use(washWorkflowsRouter);
router.use(stationOperationsRouter);
router.use(incidentsRouter);
router.use(
  "/branches",
  requirePermission("branches.read", { branchDomain: "branches" }),
);
router.use(
  "/operations",
  (req, res, next) =>
    requirePermission(
      req.method === "GET" ? "operations.read" : "operations.write",
      { branchDomain: "operations", requireBranch: true },
    )(req, res, next),
);
router.use("/boxes", requirePermission("branches.read", { platformOnly: true }));
router.use("/sessions", requirePermission("operations.read", { platformOnly: true }));
router.use("/service-steps", requirePermission("operations.write", { platformOnly: true }));
router.use("/devices", requirePermission("devices.read"));
router.use("/wallet", requirePermission("customers.read", { platformOnly: true }));
router.use("/membership", requirePermission("customers.read", { platformOnly: true }));
router.use("/memberships", requirePermission("customers.read", { platformOnly: true }));
router.use("/dashboard", requirePermission("reports.read"));
router.use("/technician", requirePermission("technician.read", { platformOnly: true }));
router.use("/technicians", requirePermission("staff.read", { platformOnly: true }));
router.use("/customers", requirePermission("customers.read", { platformOnly: true }));
router.use("/vehicles", requirePermission("vehicles.read", { platformOnly: true }));
router.use("/programs", requirePermission("customers.read", { platformOnly: true }));
router.use("/packages", requirePermission("customers.read", { platformOnly: true }));
router.use("/sales", requirePermission("customers.read", { platformOnly: true }));
router.use("/vouchers", requirePermission("customers.read", { platformOnly: true }));
router.use("/membership-benefits", requirePermission("customers.read", { platformOnly: true }));
router.use("/services", requirePermission("operations.write", { platformOnly: true }));
router.use("/staff", requirePermission("staff.read", { platformOnly: true }));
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
router.use(anprRouter);
router.use(operationFinanceRouter);
router.use(serviceCatalogRouter);
router.use(servicePackageConfigurationRouter);
router.use(servicePricingRouter);
router.use(staffRouter);
router.use(packagesRouter);
router.use("/sales", salesRouter);

export default router;
