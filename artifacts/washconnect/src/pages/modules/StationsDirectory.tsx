import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getListAllBoxesQueryKey, useListAllBoxes, useListBranches, useUpdateBox, type WashBox } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MetricCard, ModuleHeader, StatusBadge } from "./shared";
import { getApiError } from "./shared-utils";
import { MapPin, RefreshCw } from "lucide-react";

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
  const [branchId, setBranchId] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (branchId === null && branches.length) setBranchId(branches[0].id);
  }, [branchId, branches]);

  const branchBoxes = useMemo(() => boxes.filter((box) => box.branchId === branchId), [boxes, branchId]);
  const availableCount = branchBoxes.filter((box) => box.status === "available").length;
  const unclassifiedCount = branchBoxes.filter((box) => box.boxType === "unclassified").length;
  const needsAttention = branchBoxes.filter((box) => ["offline", "maintenance"].includes(box.status)).length;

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
        eyebrow="Trạm & thiết bị · Danh bạ"
        title="Trạm rửa"
        description="Xem khu vực, trạng thái buồng và phân loại từng buồng để tách đúng các module tự phục vụ, tự động."
        actions={
          <select
            value={branchId ?? ""}
            onChange={(event) => setBranchId(Number(event.target.value))}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm sm:min-w-[220px]"
            data-testid="select-station-branch"
          >
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Buồng tại cơ sở" value={branchBoxes.length} note="Từ danh mục máy chủ" />
        <MetricCard label="Sẵn sàng" value={availableCount} note="Có thể nhận phiên mới" color="green" />
        <MetricCard label="Chưa phân loại" value={unclassifiedCount} note="Cần chọn loại buồng" color={unclassifiedCount ? "amber" : "green"} />
        <MetricCard label="Mất kết nối / bảo trì" value={needsAttention} note="Cần kiểm tra" color={needsAttention ? "rose" : "green"} />
      </div>

      {message && <p role="status" className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">{message}</p>}

      <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-semibold text-slate-900">Danh sách buồng rửa</h2><p className="mt-0.5 text-xs text-slate-500">Thay đổi loại buồng sẽ cập nhật bộ lọc giao dịch và module tương ứng.</p></div>
          <Button variant="outline" size="sm" onClick={() => { void queryClient.invalidateQueries({ queryKey: getListAllBoxesQueryKey() }); }} className="gap-2" data-testid="button-refresh-boxes"><RefreshCw className="h-3.5 w-3.5" />Làm mới</Button>
        </div>
        {boxesQuery.isError || branchesQuery.isError ? (
          <div role="alert" className="p-5 text-sm text-rose-700">{getApiError(boxesQuery.error ?? branchesQuery.error)}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                <tr><th className="px-4 py-3">Buồng</th><th className="px-4 py-3">Loại module</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Phiên hiện tại</th><th className="px-4 py-3">Cập nhật</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {boxesQuery.isLoading ? (
                  <tr><td colSpan={5} className="p-10 text-center text-slate-500">Đang tải danh sách…</td></tr>
                ) : branchBoxes.length ? branchBoxes.map((box) => (
                  <tr key={box.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3"><div className="flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700"><MapPin className="h-4 w-4" /></span><div><p className="font-mono font-semibold text-slate-900">{box.boxCode}</p><p className="text-[10px] text-slate-500">{branches.find((branch) => branch.id === box.branchId)?.name ?? `Cơ sở ${box.branchId}`}</p></div></div></td>
                    <td className="px-4 py-3"><select value={box.boxType} disabled={updateBox.isPending} onChange={(event) => void changeType(box, event.target.value as BoxType)} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs" data-testid={`select-box-type-${box.id}`}>{Object.entries(typeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
                    <td className="px-4 py-3"><StatusBadge value={box.status} /></td>
                    <td className="px-4 py-3 text-xs">{box.currentSessionId ? <span className="font-mono text-blue-700">Phiên #{box.currentSessionId}</span> : <span className="text-slate-400">Trống</span>}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{box.currentMode ?? "—"}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={5} className="p-10 text-center text-sm text-slate-500">Cơ sở chưa có buồng rửa nào.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
