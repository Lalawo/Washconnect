import { useMemo, useState } from "react";
import { getListServiceStepsQueryKey, useListServiceSteps } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Activity, Droplets, Search, Waves } from "lucide-react";
import { MetricCard, ModuleHeader } from "./shared";
import { getApiError } from "./shared-utils";

export default function WashProgramsPage() {
  const stepsQuery = useListServiceSteps({ query: { queryKey: getListServiceStepsQueryKey(), refetchInterval: 60000 } });
  const [search, setSearch] = useState("");
  const steps = stepsQuery.data ?? [];
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return steps.filter((step) => `${step.name} ${step.nameVi} ${step.code} ${step.deviceCode}`.toLowerCase().includes(needle));
  }, [search, steps]);
  const averagePrice = steps.length ? steps.reduce((sum, step) => sum + step.pricePerMinute, 0) / steps.length : 0;

  return (
    <div className="wc-module space-y-5 pb-6">
      <ModuleHeader
        eyebrow="Buồng rửa tự động · Cấu hình"
        title="Chương trình rửa"
        description="Các bước rửa và thiết bị tương ứng được lấy từ cấu hình trên máy chủ."
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard label="Bước dịch vụ" value={steps.length} note="Theo thứ tự thực hiện" />
        <MetricCard label="Mã thiết bị" value={new Set(steps.map((step) => step.deviceCode)).size} note="Thiết bị được gọi theo bước" color="green" />
        <MetricCard label="Giá trung bình" value={`${new Intl.NumberFormat("vi-VN").format(Math.round(averagePrice))} ₫/phút`} note="Tham khảo cấu hình" color="amber" />
      </div>
      <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
        <div className="border-b border-slate-100 p-4">
          <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm bước rửa, mã hoặc thiết bị..." className="h-9 pl-9" data-testid="input-program-search" /></div>
        </div>
        {stepsQuery.isError ? <div role="alert" className="p-5 text-sm text-rose-700">{getApiError(stepsQuery.error)}</div> : (
          <div className="divide-y divide-slate-100">
            {stepsQuery.isLoading ? <p className="p-10 text-center text-sm text-slate-500">Đang tải chương trình…</p> : visible.length ? visible.map((step) => (
              <div key={step.id} className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-[#f4f8f7] sm:flex-row sm:items-center">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Droplets className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-slate-900">{step.nameVi || step.name}</h2><Badge variant="outline" className="font-mono text-[10px]">{step.code}</Badge></div>
                  <p className="mt-1 text-xs text-slate-500">{step.description || "Bước trong quy trình rửa xe."}</p>
                </div>
                <div className="grid grid-cols-2 gap-4 text-xs sm:min-w-[320px]">
                  <div><p className="text-[10px] uppercase tracking-wide text-slate-400">Thiết bị</p><p className="mt-1 flex items-center gap-1.5 font-mono text-slate-700"><Activity className="h-3 w-3 text-blue-600" />{step.deviceCode}</p></div>
                  <div><p className="text-[10px] uppercase tracking-wide text-slate-400">Giá mỗi phút</p><p className="mt-1 flex items-center gap-1.5 font-mono font-semibold text-slate-800"><Waves className="h-3 w-3 text-blue-600" />{new Intl.NumberFormat("vi-VN").format(step.pricePerMinute)} ₫</p></div>
                  <div className="col-span-2 flex items-center justify-between border-t border-slate-100 pt-2 text-[10px] text-slate-400"><span>Thứ tự thực hiện</span><span className="font-mono text-slate-600">{String(step.sequence).padStart(2, "0")}</span></div>
                </div>
              </div>
            )) : <p className="p-10 text-center text-sm text-slate-500">Chưa có bước dịch vụ phù hợp.</p>}
          </div>
        )}
      </Card>
      <p className="text-[11px] text-slate-500">Danh sách hiện là bước dịch vụ, không phải chương trình kéo-thả. Chỉnh sửa bước vẫn cần quyền cấu hình backend.</p>
    </div>
  );
}
