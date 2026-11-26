import { CarFront, GitMerge, UsersRound } from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { DuplicateReviewPanel } from "@/components/DuplicateReviewPanel";
import { Module, PageHeading, Panel } from "@/components/portal/PortalPrimitives";

type DuplicateKind = "customer" | "vehicle";

export default function MasterDataDuplicatesPage({ embedded = false }: { embedded?: boolean } = {}) {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(search);
  const kind: DuplicateKind = params.get("kind") === "vehicle" ? "vehicle" : "customer";
  const activeLabel = kind === "customer" ? "Khách hàng" : "Phương tiện";

  const selectKind = (next: DuplicateKind) => {
    setLocation(embedded
      ? `/customer-vehicle?view=duplicates&kind=${next}`
      : `/master-data/duplicates?kind=${next}`);
  };

  return (
    <Module>
      <PageHeading
        eyebrow="Master Data / Chất lượng dữ liệu"
        title="Phát hiện hồ sơ trùng"
        description="Rà soát các cặp khách hàng hoặc phương tiện có dấu hiệu trùng. Chỉ gộp khi đã kiểm tra bằng chứng và chọn rõ hồ sơ cần giữ."
      />
      <Panel className="mb-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5ece8] px-4 py-3.5 sm:px-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#47847b]">Hàng đợi kiểm tra</p>
            <h2 className="mt-1 text-sm font-semibold text-[#304649]">{activeLabel}</h2>
          </div>
          <div className="flex rounded-lg border border-[#dce7e2] bg-[#f7faf8] p-1" role="tablist" aria-label="Loại hồ sơ trùng">
            <button
              type="button"
              role="tab"
              aria-selected={kind === "customer"}
              onClick={() => selectKind("customer")}
              className={`inline-flex min-h-9 items-center gap-2 rounded-md px-3 text-xs font-semibold transition ${kind === "customer" ? "bg-white text-[#236e67] shadow-sm" : "text-[#718481] hover:text-[#365d57]"}`}
              data-testid="tab-duplicate-customers"
            >
              <UsersRound className="h-4 w-4" />Khách hàng
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kind === "vehicle"}
              onClick={() => selectKind("vehicle")}
              className={`inline-flex min-h-9 items-center gap-2 rounded-md px-3 text-xs font-semibold transition ${kind === "vehicle" ? "bg-white text-[#236e67] shadow-sm" : "text-[#718481] hover:text-[#365d57]"}`}
              data-testid="tab-duplicate-vehicles"
            >
              <CarFront className="h-4 w-4" />Phương tiện
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2.5 px-4 py-3.5 text-[11px] leading-5 text-[#718481] sm:px-5">
          <GitMerge className="mt-0.5 h-4 w-4 shrink-0 text-[#438b79]" />
          <p>
            Gợi ý được tạo từ dữ liệu chuẩn hóa; không tự gộp hồ sơ. Hồ sơ có tài khoản đăng nhập hoặc quyền lợi thành viên xung đột sẽ bị chặn để tránh mất liên kết.
          </p>
        </div>
      </Panel>
      <div role="tabpanel" aria-label={`Hồ sơ trùng: ${activeLabel}`} data-testid={`panel-duplicate-${kind}`}>
        <DuplicateReviewPanel kind={kind} />
      </div>
    </Module>
  );
}
