import { useMemo, useState } from "react";
import { getListSessionsQueryKey, useListAllBoxes, useListBranches, useListSessions, type WashBox, type WashSession } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Download, Search } from "lucide-react";
import { MetricCard, ModuleHeader, StatusBadge } from "./shared";
import { csvDownload, formatDateTime, formatMoney, getApiError } from "./shared-utils";

type TransactionScope = "all" | Extract<WashBox["boxType"], "self_service" | "automatic">;
const scopeTitle: Record<TransactionScope, string> = {
  all: "Wash Session Monitoring",
  self_service: "Giao dịch tự phục vụ",
  automatic: "Giao dịch buồng rửa tự động",
};

export default function TransactionsPage({ scope = "all" }: { scope?: TransactionScope }) {
  const sessionsQuery = useListSessions({ query: { queryKey: getListSessionsQueryKey(), refetchInterval: 15000 } });
  const boxesQuery = useListAllBoxes();
  const branchesQuery = useListBranches();
  const sessions = sessionsQuery.data ?? [];
  const boxes = boxesQuery.data ?? [];
  const branches = branchesQuery.data ?? [];
  const [branchId, setBranchId] = useState("all");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const boxById = useMemo(() => new Map(boxes.map((box) => [box.id, box])), [boxes]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return sessions.filter((session) => {
      const box = boxById.get(session.boxId);
      const inScope = scope === "all" || box?.boxType === scope;
      const inBranch = branchId === "all" || box?.branchId === Number(branchId);
      const inStatus = status === "all" || session.status === status;
      const searchText = `${session.plateNumber ?? ""} ${session.boxCode} ${session.id}`.toLowerCase();
      return inScope && inBranch && inStatus && (!needle || searchText.includes(needle));
    }).sort((a, b) => b.startTime.localeCompare(a.startTime));
  }, [boxById, branchId, scope, search, sessions, status]);

  const active = filtered.filter((session) => session.status === "active").length;
  const completed = filtered.filter((session) => session.status === "completed").length;
  const revenue = filtered.filter((session) => session.status === "completed").reduce((sum, session) => sum + session.totalAmount, 0);
  const exportCsv = () => {
    const header = ["Mã phiên", "Biển số", "Buồng", "Cơ sở", "Trạng thái", "Bắt đầu", "Kết thúc", "Thời lượng giây", "Thành tiền VND"];
    const rows = filtered.map((session) => {
      const box = boxById.get(session.boxId);
      return [
        session.id,
        session.plateNumber,
        session.boxCode,
        branches.find((branch) => branch.id === box?.branchId)?.name ?? box?.branchId ?? "",
        session.status,
        session.startTime,
        session.endTime,
        session.durationSeconds,
        session.totalAmount,
      ];
    });
    csvDownload("washconnect-giao-dich.csv", [header, ...rows]);
  };

  const noTypeMatches = scope !== "all" && !boxes.some((box) => box.boxType === scope);

  return (
    <div className="wc-module space-y-5 pb-6">
      <ModuleHeader
        eyebrow="Vận hành mạng lưới · Phiên rửa"
        title={scopeTitle[scope]}
        description="Theo dõi phiên rửa từ máy chủ, lọc theo trạm và trạng thái, hoặc tìm bằng biển số và mã phiên."
        actions={<Button variant="outline" onClick={exportCsv} disabled={!filtered.length} className="gap-2" data-testid="button-export-transactions"><Download className="h-4 w-4" />Xuất CSV</Button>}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard label="Số phiên" value={filtered.length} note="Theo bộ lọc hiện tại" />
        <MetricCard label="Đang hoạt động" value={active} note="Phiên chưa kết thúc" color="blue" />
        <MetricCard label="Doanh thu phiên hoàn tất" value={formatMoney(revenue)} note={`${completed} phiên đã hoàn tất`} color="green" />
      </div>
      {noTypeMatches && <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">Chưa có buồng nào được phân loại cho module này. Phân loại buồng tại mục “Trạm rửa” để xem đúng giao dịch.</div>}
      <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row">
          <div className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm biển số, buồng hoặc mã phiên..." className="h-9 pl-9" data-testid="input-transaction-search" /></div>
          <select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm lg:w-auto" data-testid="select-transaction-branch"><option value="all">Tất cả cơ sở</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
          <select value={status} onChange={(event) => setStatus(event.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm lg:w-auto" data-testid="select-transaction-status"><option value="all">Mọi trạng thái</option><option value="active">Đang hoạt động</option><option value="paused">Tạm dừng</option><option value="completed">Hoàn tất</option><option value="cancelled">Đã hủy</option></select>
        </div>
        {sessionsQuery.isError || boxesQuery.isError || branchesQuery.isError ? (
          <div role="alert" className="p-5 text-sm text-rose-700">{getApiError(sessionsQuery.error ?? boxesQuery.error ?? branchesQuery.error)}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Phiên</th><th className="px-4 py-3">Cơ sở / buồng</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Bắt đầu</th><th className="px-4 py-3">Kết thúc</th><th className="px-4 py-3 text-right">Thời lượng</th><th className="px-4 py-3 text-right">Thành tiền</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {sessionsQuery.isLoading ? <tr><td colSpan={7} className="p-10 text-center text-slate-500">Đang tải giao dịch…</td></tr> : filtered.length ? filtered.map((session) => {
                  const box = boxById.get(session.boxId);
                  const branch = branches.find((item) => item.id === box?.branchId);
                  return <tr key={session.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3"><p className="font-mono font-semibold text-slate-900">#{session.id}</p><p className="mt-0.5 font-mono text-[10px] text-slate-500">{session.plateNumber || "Không có biển số"}</p></td>
                    <td className="px-4 py-3"><p className="font-medium text-slate-800">{branch?.name ?? `Cơ sở ${box?.branchId ?? "—"}`}</p><p className="mt-0.5 text-xs text-slate-500">{session.boxCode} · {box?.boxType === "automatic" ? "Tự động" : box?.boxType === "self_service" ? "Tự phục vụ" : "Chưa phân loại"}</p></td>
                    <td className="px-4 py-3"><StatusBadge value={session.status} /></td>
                    <td className="px-4 py-3 text-xs text-slate-600">{formatDateTime(session.startTime)}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{formatDateTime(session.endTime)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs">{formatDuration(session.durationSeconds)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold">{formatMoney(session.totalAmount)}</td>
                  </tr>;
                }) : <tr><td colSpan={7} className="p-10 text-center text-sm text-slate-500">Không có phiên phù hợp với bộ lọc.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-[11px] leading-relaxed text-slate-500">Các trường cảm biến và doanh thu chỉ hiển thị đúng theo dữ liệu phiên được lưu; màn hình này không tự điều khiển máy rửa.</p>
    </div>
  );
}

function formatDuration(seconds: WashSession["durationSeconds"]) {
  if (!seconds) return "—";
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return minutes ? `${minutes} phút ${remainingSeconds} giây` : `${remainingSeconds} giây`;
}
