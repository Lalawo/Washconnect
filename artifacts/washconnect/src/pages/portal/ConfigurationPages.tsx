import { Link, useParams } from "wouter";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { configurationMenuGroups, getConfigurationItemByPath } from "@/lib/configurationMenu";
import { Module, PageHeading, Panel } from "@/components/portal/PortalPrimitives";
import { ProcessStepsMasterPage } from "./ProcessStepsMasterPage";
import PaymentConfigurationPage from "./PaymentConfigurationPage";
import PackagesPage from "./PackagesPage";
import { MasterCatalogPage } from "./MasterCatalogPage";
import { WorkflowQcPage } from "./WashCatalogPages";
import { PartnerModelPermissionsPage, WashModelListPage, WashModelsRoute } from "./WashModelMaster";
import ServiceConfigurationPage from "./ServiceConfigurationPage";
import PackageItemsPage from "./PackageItemsPage";
import PackageAssignmentsPage from "./PackageAssignmentsPage";
import VehicleTypesPage from "./VehicleTypesPage";
import { ResourceProfilesPage } from "./ResourceProfilesPage";
import { PricingManagementPage } from "./PricingManagementPage";
import PackageExpiryPage from "./PackageExpiryPage";

export { PartnerModelPermissionsPage, WashModelListPage, WashModelsRoute };

/** Roadmap phase of each page that has no data yet; a page missing here is not planned in the roadmap. */
const plannedPhase: Record<string, string> = {
  "queue-rules": "Phase 08 (đơn hàng và vận hành)",
  "booking-types": "Phase 08 (đơn hàng và vận hành)",
  "order-status": "Phase 08 (đơn hàng và vận hành)",
};

export function ConfigurationModulePage({ category, slug }: { category: string; slug: string }) {
  if (category === "operations-configuration" && slug === "process-steps") {
    return <ProcessStepsMasterPage />;
  }
  const item = getConfigurationItemByPath(category, slug);
  if (!item) {
    return <Module><PageHeading eyebrow="Cấu hình" title="Menu chưa được cấu hình" description="Không tìm thấy màn hình cấu hình này." /><Link href="/configuration/wash-models" className="text-sm font-semibold text-[#28776d]">Quay lại Configuration</Link></Module>;
  }
  if (category === "wash-models") return <WashModelListPage />;
  if (category === "services") {
    const initialTab = slug === "categories" ? "categories" : ["add-ons", "compatibility"].includes(slug) ? "addons" : "services";
    return <ServiceConfigurationPage initialTab={initialTab} />;
  }
  if (category === "service-pricing") return <PricingManagementPage slug={slug} />;
  if (category === "programs-packages" && ["program-rules", "programs"].includes(slug)) return <PackagesPage initialTab="programs" />;
  if (category === "programs-packages" && ["packages", "combos"].includes(slug)) return <PackagesPage initialTab="packages" />;
  if (category === "programs-packages" && slug === "package-items") return <PackageItemsPage />;
  if (category === "programs-packages" && slug === "assignments") return <PackageAssignmentsPage />;
  if (category === "programs-packages" && slug === "expiry") return <PackageExpiryPage />;
  if (category === "programs-packages" && slug === "redemption-rules") return <PackagesPage initialTab="vouchers" />;
  if (category === "vehicle-configuration" && slug === "categories") return <MasterCatalogPage page="vehicles" />;
  if (category === "vehicle-configuration" && ["brands", "models"].includes(slug)) return <MasterCatalogPage key={slug} page="brands" initial={slug === "models" ? 1 : 0} />;
  if (category === "operations-configuration" && ["workflow-templates", "checklist-templates"].includes(slug)) return <WorkflowQcPage />;
  if (category === "vehicle-configuration" && slug === "types") return <VehicleTypesPage />;
  if (category === "system-configuration" && slug === "payment-methods") return <PaymentConfigurationPage />;

  if (category === "operations-configuration" && slug === "bay-configuration") return <ResourceProfilesPage />;

  const categoryLabel = configurationMenuGroups.find((group) => group.id === category)?.label ?? category;
  const phase = plannedPhase[slug];
  const relatedHref = category === "service-pricing" ? "/service-catalog"
    : category === "programs-packages" ? "/configuration/programs-packages/packages"
      : category === "vehicle-configuration" ? "/vehicles"
        : category === "system-configuration" ? "/access"
          : category === "operations-configuration" ? "/location-setup?tab=workflow"
            : "/configuration/wash-models";
  return <Module>
    <PageHeading eyebrow={`Cấu hình / ${categoryLabel}`} title={item.label} description={item.description} />
    <Panel className="p-5 sm:p-7">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#547b71]" />
        <div>
          <h2 className="text-sm font-semibold text-[#304649]">{phase ? `Chưa xây dựng, thuộc ${phase}` : "Chưa nằm trong lộ trình 10 Phase"}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#718481]">Trang này chưa đọc hoặc ghi dữ liệu. Trong lúc chờ, hãy dùng màn hình liên quan đang hoạt động bên dưới.</p>
          <Link href={relatedHref} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[#cbdad7] px-3 py-2 text-xs font-semibold text-[#31575a] hover:bg-[#eff7f4]" data-testid="link-configuration-related-module">Mở màn hình liên quan <ArrowUpRight className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
    </Panel>
  </Module>;
}

export function ConfigurationModuleRoute() {
  const params = useParams<{ category: string; slug: string }>();
  return <ConfigurationModulePage category={params.category ?? ""} slug={params.slug ?? ""} />;
}
