import { Link, useParams } from "wouter";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { configurationMenuGroups, getConfigurationItemByPath } from "@/lib/configurationMenu";
import { Module, PageHeading, Panel } from "@/components/portal/PortalPrimitives";
import { ProcessStepsMasterPage } from "./ProcessStepsMasterPage";
import { LocationSetupPage } from "./LocationSetupPage";
import PaymentConfigurationPage from "./PaymentConfigurationPage";
import PackagesPage from "./PackagesPage";
import { BrandsPage } from "./BrandsPage";
import ServiceCatalogPage from "@/pages/service-catalog";
import { PartnerModelPermissionsPage, WashModelListPage, WashModelsRoute } from "./WashModelMaster";
import ServiceConfigurationPage from "./ServiceConfigurationPage";
import PackageItemsPage from "./PackageItemsPage";
import PackageAssignmentsPage from "./PackageAssignmentsPage";
import VehicleTypesPage from "./VehicleTypesPage";

export { PartnerModelPermissionsPage, WashModelListPage, WashModelsRoute };

export function ConfigurationModulePage({ category, slug }: { category: string; slug: string }) {
  if (category === "operations-configuration" && slug === "process-steps") {
    return <ProcessStepsMasterPage />;
  }
  const item = getConfigurationItemByPath(category, slug);
  if (!item) {
    return <Module><PageHeading eyebrow="Configuration" title="Menu chưa được cấu hình" description="Không tìm thấy màn hình cấu hình này." /><Link href="/configuration/wash-models" className="text-sm font-semibold text-[#28776d]">Quay lại Configuration</Link></Module>;
  }
  if (category === "wash-models") return <WashModelListPage />;
  if (category === "services") {
    const initialTab = slug === "categories" ? "categories" : ["add-ons", "compatibility"].includes(slug) ? "addons" : "services";
    return <ServiceConfigurationPage initialTab={initialTab} />;
  }
  if (category === "service-pricing" && slug === "site-pricing") return <LocationSetupPage initialTab="pricing" />;
  if (category === "service-pricing" && ["service-pricing", "partner-pricing"].includes(slug)) return <ServiceCatalogPage />;
  if (category === "programs-packages" && ["program-rules", "programs"].includes(slug)) return <PackagesPage initialTab="programs" />;
  if (category === "programs-packages" && ["packages", "combos"].includes(slug)) return <PackagesPage initialTab="packages" />;
  if (category === "programs-packages" && slug === "package-items") return <PackageItemsPage />;
  if (category === "programs-packages" && slug === "assignments") return <PackageAssignmentsPage />;
  if (category === "programs-packages" && slug === "redemption-rules") return <PackagesPage initialTab="vouchers" />;
  if (category === "vehicle-configuration" && slug === "brands") return <BrandsPage />;
  if (category === "vehicle-configuration" && slug === "types") return <VehicleTypesPage />;
  if (category === "system-configuration" && slug === "payment-methods") return <PaymentConfigurationPage />;

  const categoryLabel = configurationMenuGroups.find((group) => group.id === category)?.label ?? category;
  const relatedHref = category === "service-pricing" ? "/service-catalog"
    : category === "programs-packages" ? "/configuration/programs-packages/packages"
      : category === "vehicle-configuration" ? "/vehicles"
        : category === "system-configuration" ? "/access"
          : category === "operations-configuration" ? "/location-setup?tab=workflow"
            : "/configuration/wash-models";
  return <Module>
    <PageHeading eyebrow={`Configuration / ${categoryLabel}`} title={item.label} description={item.description} />
    <Panel className="p-5 sm:p-7">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#547b71]" />
        <div>
          <h2 className="text-sm font-semibold text-[#304649]">Chưa có luồng dữ liệu được bật</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#718481]">Mục này chưa có API và quyền ghi dữ liệu hoàn chỉnh. Không có bản ghi mẫu hoặc số liệu giả được hiển thị; hãy dùng màn hình liên quan đang kết nối bên dưới.</p>
          <Link href={relatedHref} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[#cbdad7] px-3 py-2 text-xs font-semibold text-[#31575a] hover:bg-[#eff7f4]" data-testid="link-configuration-related-module">Mở module liên quan <ArrowUpRight className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
    </Panel>
  </Module>;
}

export function ConfigurationModuleRoute() {
  const params = useParams<{ category: string; slug: string }>();
  return <ConfigurationModulePage category={params.category ?? ""} slug={params.slug ?? ""} />;
}
