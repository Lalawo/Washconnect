import { useState } from "react";
import { Activity } from "lucide-react";
import { getListBranchesQueryKey, useListBranches } from "@workspace/api-client-react";
import { AnprReviewPanel } from "@/components/portal/AnprReviewPanel";
import { Module, PageHeading, QueryState, textInputClass } from "@/components/portal/PortalPrimitives";

export default function AnprEventsPage() {
  const branchesQuery = useListBranches({
    query: { queryKey: getListBranchesQueryKey() },
  });
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);
  const branches = branchesQuery.data ?? [];
  const branchId = branches.some((branch) => branch.id === selectedBranchId)
    ? selectedBranchId!
    : branches[0]?.id ?? 0;

  return <Module>
    <PageHeading
      eyebrow="Master Data / nhận dạng xe"
      title="Sự kiện ANPR"
      description="Theo dõi sự kiện biển số đã được lưu, xác nhận hoặc từ chối kết quả và lưu người duyệt để truy vết."
      action={branches.length > 0 ? <label className="flex items-center gap-2 text-xs font-semibold text-[#718481]">
        <span>Trạm</span>
        <select value={branchId} onChange={(event) => setSelectedBranchId(Number(event.target.value))} className={`${textInputClass()} min-w-[220px]`} aria-label="Chọn trạm xem sự kiện ANPR" data-testid="select-anpr-branch">
          {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
        </select>
      </label> : undefined}
    />
    {branchesQuery.isLoading ? <QueryState loading onRetry={() => void branchesQuery.refetch()} />
      : branchesQuery.isError ? <QueryState loading={false} error={branchesQuery.error} onRetry={() => void branchesQuery.refetch()} />
        : branchId > 0 ? <AnprReviewPanel key={branchId} branchId={branchId} admin /> :
          <div className="rounded-xl border border-dashed border-[#cbdad7] bg-white p-10 text-center">
            <Activity className="mx-auto h-7 w-7 text-[#72918a]" />
            <h2 className="mt-3 text-sm font-semibold text-[#385052]">Chưa có trạm để theo dõi</h2>
            <p className="mt-1 text-xs text-[#82918f]">Tạo hoặc kết nối trạm trước khi xem sự kiện nhận dạng.</p>
          </div>}
  </Module>;
}
