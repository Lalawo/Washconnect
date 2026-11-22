import type { ReactNode } from "react";
import { useEffect } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useHeader } from "@/contexts/HeaderContext";

export function ModuleHeader({ eyebrow, title, description, actions }: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  const { setBreadcrumb } = useHeader();
  useEffect(() => {
    setBreadcrumb(`${eyebrow} > ${title}`);
  }, [eyebrow, setBreadcrumb, title]);
  return (
    <div className="module-heading flex flex-col gap-3 rounded-xl border border-[#dce6e7] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
      <div>
        <p className="wc-eyebrow text-[9px] font-bold uppercase tracking-[.14em]">{eyebrow}</p>
        <h1 className="mt-0.5 text-2xl font-bold leading-tight text-[#21313a] sm:text-[1.65rem]">{title}</h1>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#697b83]">{description}</p>
      </div>
      {actions && <div className="wc-header-actions flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function MetricCard({ label, value, note, color = "blue" }: {
  label: string;
  value: string | number;
  note: string;
  color?: "blue" | "green" | "amber" | "rose";
}) {
  const colors = {
    blue: "bg-blue-50 text-blue-700",
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-800",
    rose: "bg-rose-50 text-rose-700",
  };
  return (
    <Card className="rounded-xl border-slate-200 bg-[#fbfdfc] shadow-sm">
      <CardContent className="relative overflow-hidden p-3 sm:p-3.5">
        <span className="absolute bottom-0 left-0 top-0 w-1 bg-[#8fbfba]" />
        <p className="text-[10px] font-semibold uppercase tracking-[.07em] text-[#697b83]">{label}</p>
        <p className="mt-1 text-xl font-bold tracking-tight text-[#21313a]">{value}</p>
        <Badge variant="secondary" className={`mt-1.5 max-w-full border-0 text-[9px] ${colors[color]}`}>{note}</Badge>
      </CardContent>
    </Card>
  );
}

export function StatusBadge({ value }: { value: string }) {
  const labels: Record<string, string> = {
    online: "Đang kết nối",
    available: "Sẵn sàng",
    occupied: "Đang sử dụng",
    active: "Đang chạy",
    completed: "Hoàn tất",
    offline: "Mất kết nối",
    error: "Lỗi",
    maintenance: "Bảo trì",
    paused: "Tạm dừng",
    cancelled: "Đã hủy",
  };
  const styles: Record<string, string> = {
    online: "border-emerald-200 bg-emerald-50 text-emerald-700",
    available: "border-emerald-200 bg-emerald-50 text-emerald-700",
    occupied: "border-blue-200 bg-blue-50 text-blue-700",
    active: "border-blue-200 bg-blue-50 text-blue-700",
    completed: "border-slate-200 bg-slate-100 text-slate-600",
    offline: "border-rose-200 bg-rose-50 text-rose-700",
    error: "border-rose-200 bg-rose-50 text-rose-700",
    maintenance: "border-amber-200 bg-amber-50 text-amber-800",
    paused: "border-amber-200 bg-amber-50 text-amber-800",
    cancelled: "border-slate-200 bg-slate-100 text-slate-600",
  };
  const style = styles[value] ?? "border-slate-200 bg-slate-50 text-slate-600";
  return <Badge variant="outline" className={style}>{labels[value] ?? value}</Badge>;
}
