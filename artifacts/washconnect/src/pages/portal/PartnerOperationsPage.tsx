import { useMemo, useState, type ReactNode } from "react";
import { Activity, AlertCircle, Clock3, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import {
  getListBranchesQueryKey,
  getListLocationsQueryKey,
  getListOperationVisitsQueryKey,
  useListBranches,
  useListLocations,
  useListOperationVisits,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { Module, PageHeading, Panel, QueryState, StatusTag, isPartner, isSuperAdmin, textInputClass, usePortalAuth } from "@/components/portal/PortalPrimitives";

type QueueFilter = "all" | "waiting" | "active" | "completed";
const stageNames: Record<string, string> = {
  waiting: "Đang chờ",
  assigned: "Đã phân công",
  washing: "Đang rửa",
  quality: "Kiểm tra chất lượng",
  ready: "Chờ bàn giao",
  handed: "Đã bàn giao",
  exited: "Đã rời trạm",
};
const vehicleNames: Record<string, string> = { motorcycle: "Xe máy", car: "Ô tô", commercial: "Xe thương mại" };
const modeNames: Record<string, string> = { manual: "Thủ công", self: "Tự phục vụ", automatic: "Tự động" };
const paymentNames: Record<string, string> = { cash: "Tiền mặt", qr: "QR", package: "Gói thành viên", corporate: "Công nợ doanh nghiệp" };

export function PartnerOperationsPage({ authContext }: { authContext?: PortalAuthContext }) {
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const partner = isPartner(auth);
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: partner } });
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey(), enabled: admin } });
  const branches = useMemo(() => admin
    ? (branchesQuery.data ?? []).map((branch) => ({ id: branch.id, name: branch.name, address: branch.address }))
    : (locationsQuery.data ?? []).filter((location) => typeof location.legacyBranchId === "number").map((location) => ({
      id: location.legacyBranchId as number,
      name: location.locationName,
      address: location.address,
    })), [admin, branchesQuery.data, locationsQuery.data]);
  const [selectedBranch, setSelectedBranch] = useState<number | null>(null);
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [search, setSearch] = useState("");
  const branchId = branches.some((branch) => branch.id === selectedBranch) ? selectedBranch! : branches[0]?.id ?? 0;
  const visitsQuery = useListOperationVisits(
    { branchId },
    { query: { queryKey: getListOperationVisitsQueryKey({ branchId }), enabled: branchId > 0 && (admin || partner), refetchInterval: 12000 } },
  );
  const visits = visitsQuery.data ?? [];
  const filtered = visits.filter((visit) => {
    const term = search.toLowerCase();
    const matches = `${visit.plate} ${visit.customer} ${visit.lane} ${visit.publicId}`.toLowerCase().includes(term);
    const statusGroup = filter === "waiting" ? visit.status === "waiting" : filter === "active" ? ["assigned", "washing", "quality", "ready"].includes(visit.status) : filter === "completed" ? ["handed", "exited"].includes(visit.status) : true;
    return matches && statusGroup;
  }).sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt));
  const activeCount = visits.filter((visit) => !["handed", "exited"].includes(visit.status)).length;
  const waitingCount = visits.filter((visit) => visit.status === "waiting").length;
  const completedCount = visits.filter((visit) => ["handed", "exited"].includes(visit.status)).length;

  if (!admin && !partner) return <Module><PageHeading eyebrow="Vận hành tại cơ sở" title="Vận hành đối tác" description="Hàng đợi lượt xe trong phạm vi được cấp quyền." /><Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền truy cập vận hành"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Trang này yêu cầu vai trò Quản trị viên cấp cao hoặc Đối tác.</p></Panel></Module>;

  return <Module>
    <PageHeading eyebrow="Vận hành tại cơ sở / hàng đợi trực tiếp" title="Vận hành đối tác" description="Lượt xe tại các địa điểm thuộc phạm vi vận hành được cấp quyền. Hàng đợi tự làm mới; các thao tác chuyển trạng thái chưa khả dụng tại đây." action={<div className="inline-flex items-center gap-2 rounded-lg border border-[#cfdfdb] bg-[#f8fbf9] px-3 py-2 text-xs font-semibold text-[#59736f]"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#66b49c] opacity-40" /><span className="relative h-2 w-2 rounded-full bg-[#38917d]" /></span>Làm mới mỗi 12 giây</div>} />
    {(partner && locationsQuery.isLoading) || (admin && branchesQuery.isLoading) ? <Panel><QueryState loading onRetry={() => { void locationsQuery.refetch(); void branchesQuery.refetch(); }} /></Panel> : locationsQuery.isError && partner ? <Panel><QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} /></Panel> : branchesQuery.isError && admin ? <Panel><QueryState loading={false} error={branchesQuery.error} onRetry={() => void branchesQuery.refetch()} /></Panel> : !branches.length ? (
      <Panel className="p-8 text-center"><div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#f0f5f2] text-[#78918a]"><AlertCircle className="h-5 w-5" /></div><p className="text-sm font-semibold text-[#334b4d]">{partner ? "Chưa liên kết chi nhánh cũ" : "Chưa có chi nhánh"}</p><p className="mx-auto mt-1 max-w-md text-xs leading-5 text-[#7b8e8c]">{partner ? "Các địa điểm được phân công hiện chưa tham chiếu ID chi nhánh vận hành. Chưa thể liên kết an toàn với hàng đợi cho đến khi có kết nối này." : "Dịch vụ chi nhánh chưa trả về bản ghi nào."}</p></Panel>
    ) : (
      <>
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-[#dce7e4] bg-[#fffefa] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#52817a]">Cơ sở hiện chọn</p><p className="mt-1 text-sm font-semibold text-[#2f484a]">{branches.find((branch) => branch.id === branchId)?.name}</p><p className="mt-1 text-xs text-[#81918e]">{branches.find((branch) => branch.id === branchId)?.address}</p></div>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#718481]"><SlidersHorizontal className="h-4 w-4" />Chi nhánh<select value={branchId} onChange={(event) => setSelectedBranch(Number(event.target.value))} className="h-10 min-w-[220px] rounded-lg border border-[#d5e1de] bg-white px-3 text-sm text-[#304849] outline-none focus:border-[#6daaa4]" data-testid="select-operations-branch">{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
        </div>
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <QueueMetric label="Lượt xe đang xử lý" value={activeCount} icon={<Activity className="h-4 w-4" />} />
          <QueueMetric label="Đang chờ tiếp nhận" value={waitingCount} icon={<Clock3 className="h-4 w-4" />} />
          <QueueMetric label="Lượt xe đã hoàn tất" value={completedCount} icon={<RefreshCw className="h-4 w-4" />} />
        </div>
        <Panel className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 lg:flex-row lg:items-center lg:justify-between lg:px-5"><div><h2 className="font-semibold text-[#2c4547]">Hàng đợi lượt xe</h2><p className="mt-1 text-xs text-[#82918f]">{filtered.length}/{visits.length} lượt xe tại chi nhánh đang chọn</p></div><div className="flex flex-col gap-2 sm:flex-row"><label className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9 sm:w-64`} placeholder="Biển số, khách hàng, làn" aria-label="Tìm lượt xe" data-testid="input-search-visits" /></label><div className="flex gap-1 rounded-lg bg-[#f0f5f3] p-1">{([["all", "Tất cả"], ["waiting", "Đang chờ"], ["active", "Đang xử lý"], ["completed", "Hoàn tất"]] as const).map(([key, label]) => <button key={key} onClick={() => setFilter(key)} className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${filter === key ? "bg-white text-[#325452] shadow-sm" : "text-[#82918e] hover:text-[#405c59]"}`} data-testid={`button-filter-${key}`}>{label}</button>)}</div></div></div>
          {visitsQuery.isLoading ? <QueryState loading onRetry={() => void visitsQuery.refetch()} /> : visitsQuery.isError ? <QueryState loading={false} error={visitsQuery.error} onRetry={() => void visitsQuery.refetch()} /> : filtered.length ? <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Xe / khách hàng</th><th className="px-5 py-3 font-bold">Thời điểm đến</th><th className="px-5 py-3 font-bold">Làn / hình thức</th><th className="px-5 py-3 font-bold">Dịch vụ</th><th className="px-5 py-3 font-bold">Thanh toán</th><th className="px-5 py-3 font-bold">Tiến trình</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{filtered.map((visit) => <tr key={visit.id} data-testid={`visit-row-${visit.id}`}><td className="px-5 py-4"><p className="font-mono text-sm font-bold tracking-wide text-[#2d4546]">{visit.plate}</p><p className="mt-1 text-xs text-[#82918f]">{visit.customer || "Khách vãng lai"} · {vehicleNames[visit.type] ?? visit.type}</p></td><td className="px-5 py-4 text-xs text-[#718481]">{new Date(visit.arrivedAt).toLocaleString("vi-VN")}</td><td className="px-5 py-4"><p className="text-xs font-semibold text-[#506a68]">{visit.lane}</p><p className="mt-1 text-[10px] uppercase text-[#8a9b98]">{modeNames[visit.mode] ?? visit.mode}</p></td><td className="max-w-[220px] px-5 py-4 text-xs text-[#718481]">{visit.services.length ? visit.services.map((service) => service.name).join(", ") : "Chưa xác nhận"}</td><td className="px-5 py-4"><p className="text-xs text-[#506a68]">{paymentNames[visit.paymentMethod] ?? visit.paymentMethod}</p><p className="mt-1"><StatusTag value={visit.paymentStatus} /></p></td><td className="px-5 py-4"><StatusTag value={stageNames[visit.status] ?? visit.status} /></td></tr>)}</tbody></table></div> : <QueryState loading={false} onRetry={() => void visitsQuery.refetch()} empty emptyTitle={search || filter !== "all" ? "Không có lượt xe phù hợp với bộ lọc" : "Chưa có lượt xe trong hàng đợi"} />}
        </Panel>
        <p className="mt-3 text-[11px] text-[#879693]">Các thao tác chuyển tiến trình chưa khả dụng tại đây. Trang này chỉ hiển thị hàng đợi ở chế độ xem do API vận hành cung cấp.</p>
      </>
    )}
  </Module>;
}

function QueueMetric({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return <Panel className="flex items-center justify-between p-4"><div><p className="text-xs font-medium text-[#7b8b88]">{label}</p><p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#284244]">{value}</p></div><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#e8f2ef] text-[#45847b]">{icon}</span></Panel>;
}

export default PartnerOperationsPage;
