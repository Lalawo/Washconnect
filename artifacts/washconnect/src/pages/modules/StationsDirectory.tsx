import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getListAllBoxesQueryKey, useListAllBoxes, useListBranches, useUpdateBox, type WashBox, type WashBoxStatus } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MetricCard, ModuleHeader, StatusBadge } from "./shared";
import { getApiError } from "./shared-utils";
import { MapPin, RefreshCw, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

type BoxType = WashBox["boxType"];
const typeLabels: Record<BoxType, string> = {
  unclassified: "Chưa phân loại",
  self_service: "Tự phục vụ",
  automatic: "Tự động",
};

export default function StationsDirectory() {
  const queryClient = useQueryClient();
  const branchesQuery = useListBranches();
  const boxesQuery = useListAllBoxes();
  const updateBox = useUpdateBox();
  const branches = branchesQuery.data ?? [];
  const boxes = boxesQuery.data ?? [];
  const [branchId, setBranchId] = useState("all");
  const [status, setStatus] = useState<"all" | WashBoxStatus>("all");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");

  const scopedBoxes = useMemo(
    () => branchId === "all" ? boxes : boxes.filter((box) => box.branchId === Number(branchId)),
    [boxes, branchId],
  );
  const filteredBoxes = useMemo(() => {
    const term = search.trim().toLowerCase();
    return scopedBoxes.filter((box) => {
      const matchesStatus = status === "all" || box.status === status;
      const branch = branches.find((item) => item.id === box.branchId);
      const matchesSearch = `${box.boxCode} ${branch?.name ?? ""} ${branch?.district ?? ""} ${box.branchId}`.toLowerCase().includes(term);
      return matchesStatus && matchesSearch;
    });
  }, [scopedBoxes, search, status, branches]);
  const availableCount = scopedBoxes.filter((box) => box.status === "available").length;
  const unclassifiedCount = scopedBoxes.filter((box) => box.boxType === "unclassified").length;
  const needsAttention = scopedBoxes.filter((box) => ["offline", "maintenance"].includes(box.status)).length;

  const changeType = async (box: WashBox, boxType: BoxType) => {
    try {
      await updateBox.mutateAsync({ id: box.id, data: { boxType } });
      await queryClient.invalidateQueries({ queryKey: getListAllBoxesQueryKey() });
      setMessage(`${box.boxCode} đã được cập nhật thành ${typeLabels[boxType].toLowerCase()}.`);
    } catch (error) {
      setMessage(getApiError(error));
    }
  };

  return (
    <div className="wc-module space-y-5 pb-6">
      <ModuleHeader
        eyebrow="Vận hành mạng lưới · Khoang rửa"
        title="Bay Management"
        description="Theo dõi trạng thái khoang, phiên đang chiếm dụng và loại hình vận hành tại từng trạm."
        actions={<div className="flex flex-col gap-2 sm:flex-row">
          <select
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm sm:min-w-[220px]"
            data-testid="select-station-branch"
          >
            <option value="all">Tất cả cơ sở</option>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as "all" | WashBoxStatus)}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm sm:min-w-[170px]"
            data-testid="select-bay-status"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="available">Sẵn sàng</option>
            <option value="occupied">Đang có phiên</option>
            <option value="maintenance">Bảo trì</option>
            <option value="offline">Mất kết nối</option>
          </select>
        </div>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Khoang trong phạm vi" value={scopedBoxes.length} note="Từ trạng thái máy chủ" />
        <MetricCard label="Sẵn sàng" value={availableCount} note="Có thể nhận phiên mới" color="green" />
        <MetricCard label="Chưa phân loại" value={unclassifiedCount} note="Cần chọn loại khoang" color={unclassifiedCount ? "amber" : "green"} />
        <MetricCard label="Mất kết nối / bảo trì" value={needsAttention} note="Cần kiểm tra" color={needsAttention ? "rose" : "green"} />
      </div>

      {message && <p role="status" className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">{message}</p>}

      <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-semibold text-slate-900">Danh sách khoang rửa</h2><p className="mt-0.5 text-xs text-slate-500">{filteredBoxes.length} khoang phù hợp · đổi loại khoang sẽ cập nhật cách phân nhóm vận hành.</p></div>
          <Button variant="outline" size="sm" onClick={() => { void queryClient.invalidateQueries({ queryKey: getListAllBoxesQueryKey() }); }} className="gap-2" data-testid="button-refresh-boxes"><RefreshCw className="h-3.5 w-3.5" />Làm mới</Button>
        </div>
        <div className="border-b border-slate-100 p-4">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm mã khoang, cơ sở, quận..." className="h-9 pl-9" data-testid="input-bay-search" />
          </div>
        </div>
        {boxesQuery.isError || branchesQuery.isError ? (
          <div role="alert" className="p-5 text-sm text-rose-700">{getApiError(boxesQuery.error ?? branchesQuery.error)}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                <tr><th className="px-4 py-3">Khoang / cơ sở</th><th className="px-4 py-3">Loại module</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Phiên hiện tại</th><th className="px-4 py-3">Chế độ hiện tại</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {boxesQuery.isLoading || branchesQuery.isLoading ? (
                  <tr><td colSpan={5} className="p-10 text-center text-slate-500">Đang tải danh sách…</td></tr>
                ) : filteredBoxes.length ? filteredBoxes.map((box) => (
                  <tr key={box.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3"><div className="flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700"><MapPin className="h-4 w-4" /></span><div><p className="font-mono font-semibold text-slate-900">{box.boxCode}</p><p className="text-[10px] text-slate-500">{branches.find((branch) => branch.id === box.branchId)?.name ?? `Cơ sở ${box.branchId}`}</p></div></div></td>
                    <td className="px-4 py-3"><select value={box.boxType} disabled={updateBox.isPending} onChange={(event) => void changeType(box, event.target.value as BoxType)} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs" data-testid={`select-box-type-${box.id}`}>{Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
                    <td className="px-4 py-3"><StatusBadge value={box.status} /></td>
                    <td className="px-4 py-3 text-xs">{box.currentSessionId ? <span className="font-mono text-blue-700">Phiên #{box.currentSessionId}</span> : <span className="text-slate-400">Trống</span>}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{box.currentMode ?? "—"}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={5} className="p-10 text-center text-sm text-slate-500">{scopedBoxes.length ? "Không có khoang phù hợp với bộ lọc." : "Cơ sở chưa có khoang rửa nào."}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
