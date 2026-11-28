import { Link } from "wouter";
import { useGetPlatformWashModels } from "@workspace/api-client-react";
import { ArrowRight, CarFront, Gauge, SlidersHorizontal } from "lucide-react";
import { Module, PageHeading, Panel, QueryState } from "@/components/portal/PortalPrimitives";
import { PackagesPage } from "./PackagesPage";
import { ServicePricingPanel } from "./ServicePricingPanel";

const pricingPages = {
  "price-lists": {
    title: "Price Lists",
    description: "Theo dõi các mức giá đã tạo theo dịch vụ, phạm vi và thời hạn hiệu lực.",
    scope: "platform",
    showAllScopes: true,
  },
  "platform-pricing": {
    title: "Platform Pricing",
    description: "Thiết lập mức giá nền tảng; giá nền tảng đã duyệt được kế thừa xuống đối tác và trạm.",
    scope: "platform",
  },
  "service-pricing": {
    title: "Service Pricing",
    description: "Quản lý mức giá dịch vụ và thời hạn áp dụng trên mạng lưới.",
    scope: "platform",
  },
  "partner-pricing": {
    title: "Partner Pricing",
    description: "Thiết lập mức giá theo đối tác. Mọi thay đổi ở cấp đối tác cần được duyệt trước khi có hiệu lực.",
    scope: "partner",
  },
  "site-pricing": {
    title: "Site Pricing",
    description: "Thiết lập giá riêng cho trạm; giá trạm có mức ưu tiên cao nhất khi tính giá áp dụng.",
    scope: "location",
  },
  "approval-requests": {
    title: "Approval Requests",
    description: "Duyệt hoặc từ chối các đề xuất giá theo đối tác và trạm, kèm lý do lưu vết.",
    scope: "platform",
  },
  "price-history": {
    title: "Price History",
    description: "Tra cứu thay đổi giá, người đề xuất, người duyệt và thời hạn hiệu lực.",
    scope: "platform",
  },
} as const;

type PricingPageSlug = keyof typeof pricingPages;

function WashModelPricingDirectory({ vehicleOnly = false }: { vehicleOnly?: boolean }) {
  const modelsQuery = useGetPlatformWashModels();
  const models = modelsQuery.data ?? [];
  const title = vehicleOnly ? "Vehicle Pricing" : "Pricing Rules";
  const description = vehicleOnly
    ? "Quản lý quy tắc giá tối thiểu theo loại xe và Wash Model."
    : "Quản lý phương pháp tính, điều kiện xe/dịch vụ và mức giá tối thiểu trong từng Wash Model.";

  return (
    <Module>
      <PageHeading eyebrow="Pricing Management" title={title} description={description} />
      {modelsQuery.isLoading || modelsQuery.isError
        ? <QueryState loading={modelsQuery.isLoading} error={modelsQuery.error} onRetry={() => void modelsQuery.refetch()} />
        : (
          <div className="grid gap-3 lg:grid-cols-2">
            {models.map((model) => {
              const supportedVehicles = model.vehicleTypes.filter((vehicle) => vehicle.isSupported && vehicle.status === "active").length;
              const activeRules = model.pricingRules.filter((rule) => rule.status === "active").length;
              return (
                <Panel key={model.modelCode} className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e8f3e9] text-[#438674]">
                        {vehicleOnly ? <CarFront className="h-5 w-5" /> : <Gauge className="h-5 w-5" />}
                      </span>
                      <div>
                        <h2 className="text-sm font-bold text-[#294744]">{model.modelName}</h2>
                        <p className="mt-1 font-mono text-[10px] text-[#82938a]">{model.modelCode}</p>
                      </div>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${model.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                      {model.status === "active" ? "Đang hoạt động" : "Tạm ngưng"}
                    </span>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-[#f7faf8] p-3">
                      <p className="text-[10px] font-medium text-[#82918f]">Loại xe được hỗ trợ</p>
                      <p className="mt-1 text-lg font-bold text-[#304649]">{supportedVehicles}</p>
                    </div>
                    <div className="rounded-lg bg-[#f7faf8] p-3">
                      <p className="text-[10px] font-medium text-[#82918f]">Quy tắc giá đang bật</p>
                      <p className="mt-1 text-lg font-bold text-[#304649]">{activeRules}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-5 text-[#718481]">
                    {activeRules
                      ? model.pricingRules.filter((rule) => rule.status === "active").map((rule) => `${rule.ruleName}${rule.vehicleTypeCode ? ` · ${rule.vehicleTypeCode}` : " · mọi loại xe"}`).join(" / ")
                      : "Chưa có quy tắc giá hoạt động; mở cấu hình để thêm điều kiện."}
                  </p>
                  <Link
                    href={`/configuration/wash-models/${model.modelCode}?section=pricingRules`}
                    className="mt-4 inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#d6e2de] px-3 text-xs font-semibold text-[#315f59] hover:bg-[#f3f8f5]"
                    data-testid={`link-pricing-rules-${model.modelCode}`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Cấu hình giá và loại xe
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Panel>
              );
            })}
            {!models.length && <Panel className="p-6 text-center text-sm text-[#718481]">Chưa có Wash Model để cấu hình quy tắc giá.</Panel>}
          </div>
        )}
    </Module>
  );
}

export function PricingManagementPage({ slug }: { slug: string }) {
  if (slug === "discounts-promotions") {
    return <PackagesPage key="pricing-promotions" initialTab="programs" />;
  }
  if (slug === "vehicle-pricing") {
    return <WashModelPricingDirectory vehicleOnly />;
  }
  if (slug === "price-rules") {
    return <WashModelPricingDirectory />;
  }

  const page = pricingPages[slug as PricingPageSlug];
  if (!page) {
    return (
      <Module>
        <PageHeading eyebrow="Pricing Management" title="Không tìm thấy màn hình" description="Mục quản lý giá này không tồn tại." />
      </Module>
    );
  }
  const focus = slug === "approval-requests" ? "approvals" : slug === "price-history" ? "history" : "manage";

  return (
    <Module>
      <PageHeading eyebrow="Pricing Management" title={page.title} description={page.description} />
      <ServicePricingPanel
        key={slug}
        standalone
        initialScopeType={page.scope}
        focus={focus}
        showAllScopes={"showAllScopes" in page && page.showAllScopes}
      />
    </Module>
  );
}
