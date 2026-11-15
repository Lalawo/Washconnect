import { useMemo, useState } from "react";
import { Link } from "wouter";
import { useListAllBoxes, useListBranches, type WashBox } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MetricCard, ModuleHeader, StatusBadge } from "./shared";
import { getApiError } from "./shared-utils";
import { ArrowRight, CarFront, RefreshCw, Sparkles } from "lucide-react";

type BoxType = Extract<WashBox["boxType"], "self_service" | "automatic">;
const moduleMeta: Record<BoxType, { title: string; eyebrow: string; desc: string }> = {
  self_service: {
    title: "Rửa xe tự phục vụ",
    eyebrow: "Khu vực vận hành · Tự phục vụ",
    desc: "Theo dõi các buồng đã phân loại là tự phục vụ và trạng thái kết nối tại từng cơ sở.",
  },
  automatic: {
    title: "Buồng rửa tự động",
    eyebrow: "Khu vực vận hành · Tự động",
    desc: "Theo dõi các buồng rửa tự động được cấu hình trong danh mục trạm.",
  },
};

export default function WashBoxOverview({ boxType }: { boxType: BoxType }) {
  const meta = moduleMeta[boxType];
  const boxesQuery = useListAllBoxes();
  const branchesQuery = useListBranches();
  const [branchId, setBranchId] = useState("all");
  const boxes = boxesQuery.data ?? [];
  const branches = branchesQuery.data ?? [];
  const moduleBoxes = useMemo(
    () => boxes.filter((box) => box.boxType === boxType && (branchId === "all" || box.branchId === Number(branchId))),
    [boxType, boxes, branchId],
  );
  const available = moduleBoxes.filter((box) => box.status === "available").length;
  const occupied = moduleBoxes.filter((box) => box.status === "occupied").length;
  const attention = moduleBoxes.filter((box) => ["offline", "maintenance"].includes(box.status)).length;

  return (
    <div className="wc-module space-y-5 pb-6">
      <ModuleHeader
        eyebrow={meta.eyebrow}
        title={meta.title}
        description={meta.desc}
        actions={<select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm sm:min-w-[210px]" data-testid="select-washbox-branch"><option value="all">Tất cả cơ sở</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard label="Tổng số buồng" value={moduleBoxes.length} note="Đã phân loại theo module" />
        <MetricCard label="Sẵn sàng / đang chạy" value={`${available} / ${occupied}`} note="Trạng thái hiện tại" color="green" />
        <MetricCard label="Cần kiểm tra" value={attention} note="Mất kết nối hoặc bảo trì" color={attention ? "amber" : "green"} />
      </div>
      {boxesQuery.isError || branchesQuery.isError ? (
        <Card><CardContent className="p-6 text-sm text-rose-700">{getApiError(boxesQuery.error ?? branchesQuery.error)}</CardContent></Card>
      ) : moduleBoxes.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {moduleBoxes.map((box) => (
            <Card key={box.id} className="rounded-xl border-slate-200 shadow-sm">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><CarFront className="h-5 w-5" /></span><div><p className="font-mono text-lg font-bold text-slate-900">{box.boxCode}</p><p className="text-xs text-slate-500">{branches.find((branch) => branch.id === box.branchId)?.name ?? `Cơ sở ${box.branchId}`}</p></div></div>
                  <StatusBadge value={box.status} />
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                  <span className="text-slate-500">Phiên hiện tại</span><span className="text-right font-medium text-slate-700">{box.currentSessionId ? `#${box.currentSessionId}` : "Không có"}</span>
                  <span className="text-slate-500">Chế độ máy</span><span className="text-right font-medium text-slate-700">{box.currentMode ?? "Sẵn sàng"}</span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="rounded-xl border-dashed border-slate-300">
          <CardContent className="flex min-h-64 flex-col items-center justify-center p-8 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-700">{boxType === "automatic" ? <Sparkles className="h-5 w-5" /> : <CarFront className="h-5 w-5" />}</span>
            <h2 className="mt-3 font-semibold text-slate-800">{boxesQuery.isLoading ? "Đang tải buồng rửa…" : "Chưa có buồng thuộc module này"}</h2>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">Để tránh phân loại nhầm thiết bị, các buồng hiện có được đánh dấu “Chưa phân loại”. Hãy gán đúng loại trong danh mục trạm trước khi theo dõi tại đây.</p>
            <Link href="/stations" className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white transition-colors hover:bg-slate-800" data-testid="button-classify-boxes">Phân loại buồng rửa<ArrowRight className="h-4 w-4" /></Link>
            <Button variant="ghost" size="sm" onClick={() => { void boxesQuery.refetch(); }} className="mt-1 gap-2 text-slate-500"><RefreshCw className="h-3.5 w-3.5" />Làm mới</Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
