import { useMemo, useState, type FormEvent } from "react";
import {
  getGetMeQueryKey,
  getGetNationwideBiQueryKey,
  getListBranchesQueryKey,
  getListPartnersQueryKey,
  getListRegionsQueryKey,
  useGetMe,
  useGetNationwideBi,
  useListBranches,
  useListPartners,
  useListRegions,
  type GetNationwideBiParams,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, Filter, RefreshCw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MetricCard, ModuleHeader } from "./modules/shared";
import { csvDownload, formatMoney, getApiError } from "./modules/shared-utils";

const modeNames: Record<string, string> = {
  pre_wash: "Xịt sơ",
  foam: "Phun bọt",
  high_pressure: "Áp lực cao",
  wax: "Phủ sáp",
  spot_free: "Nước khử khoáng",
  air_blow: "Thổi khô",
  vacuum: "Hút bụi",
  stop: "Dừng",
  unclassified: "Chưa phân loại",
};

type DateFilters = { from: string; to: string; regionId: string; partnerId: string; branchId: string };

function localDateValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function defaultFilters(): DateFilters {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 29);
  return { from: localDateValue(from), to: localDateValue(to), regionId: "", partnerId: "", branchId: "" };
}

function shortDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

export default function Reports() {
  const meQuery = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const superAdmin = meQuery.data?.roles.some((role) => role.code === "platform_super_admin") ?? false;
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey() } });
  const regionsQuery = useListRegions({ query: { queryKey: getListRegionsQueryKey() } });
  const partnersQuery = useListPartners({
    query: { queryKey: getListPartnersQueryKey(), enabled: superAdmin },
  });
  const [draft, setDraft] = useState<DateFilters>(defaultFilters);
  const [filters, setFilters] = useState<DateFilters>(defaultFilters);
  const [formError, setFormError] = useState("");
  const params = useMemo<GetNationwideBiParams>(() => ({
    from: filters.from,
    to: filters.to,
    ...(filters.regionId ? { regionId: filters.regionId } : {}),
    ...(filters.partnerId ? { partnerId: filters.partnerId } : {}),
    ...(filters.branchId ? { branchId: Number(filters.branchId) } : {}),
  }), [filters]);
  const reportQuery = useGetNationwideBi(params, {
    query: {
      queryKey: getGetNationwideBiQueryKey(params),
      refetchInterval: 60000,
    },
  });
  const report = reportQuery.data;
  const summary = report?.summary;

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");
    if (!draft.from || !draft.to || draft.from > draft.to) {
      setFormError("Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.");
      return;
    }
    setFilters({ ...draft });
  };

  const exportReport = () => {
    if (!report) return;
    const rows: (string | number | null | undefined)[][] = [
      ["Báo cáo hoạt động WashConnect", `${report.from} – ${report.to}`],
      ["Chỉ số", "Giá trị"],
      ["Giá trị phiên hoàn tất (VND)", report.summary.revenue],
      ["Phiên hoàn tất", report.summary.completedWashes],
      ["Khách hàng có phiên", report.summary.uniqueCustomers],
      ["Khách quay lại", report.summary.repeatCustomers],
      ["Tỷ lệ quay lại (%)", report.summary.repeatCustomerRate],
      ["Lượt dùng gói", report.summary.packageRedemptions],
      ["Thiết bị đang kết nối", report.summary.activeDevices],
      ["Tổng thiết bị", report.summary.totalDevices],
      ["Tỷ lệ thiết bị đang kết nối (%)", report.summary.deviceUptimePercent],
      ["Tiền chờ đối soát (VND)", report.summary.payoutDue],
      [],
      ["Xu hướng theo ngày"],
      ["Ngày", "Giá trị phiên hoàn tất (VND)", "Phiên"],
      ...report.trend.map((entry) => [entry.date, entry.revenue, entry.washes]),
      [],
      ["Theo chế độ rửa"],
      ["Chế độ", "Giá trị phiên hoàn tất (VND)", "Phiên"],
      ...report.byMode.map((entry) => [modeNames[entry.mode] ?? entry.mode, entry.revenue, entry.washes]),
      [],
      ["Theo địa điểm"],
      ["Khu vực", "Đối tác", "Địa điểm", "Giá trị phiên hoàn tất (VND)", "Phiên", "Khách duy nhất", "Phiên đang chạy", "Lượt dùng gói", "Thiết bị trực tuyến", "Tổng thiết bị"],
      ...report.branches.map((branch) => [
        branch.regionName, branch.partnerName, branch.branchName, branch.revenue, branch.washes,
        branch.uniqueCustomers, branch.activeSessions, branch.packageRedemptions,
        branch.onlineDevices, branch.totalDevices,
      ]),
    ];
    csvDownload(`washconnect-bi-${report.from}-${report.to}.csv`, rows);
  };

  return (
    <div className="wc-module space-y-5 pb-6">
      <ModuleHeader
        eyebrow="Báo cáo · Phân tích"
        title="BI hoạt động toàn mạng lưới"
        description="Tổng hợp phiên hoàn tất, nhóm dịch vụ, khách quay lại, thiết bị và đối soát trong phạm vi bạn được cấp."
        actions={
          <Button variant="outline" onClick={exportReport} disabled={!report}>
            <Download className="mr-2 h-4 w-4" />Xuất CSV
          </Button>
        }
      />

      <Card className="rounded-xl border-slate-200 shadow-sm">
        <CardContent className="p-4">
          <form onSubmit={applyFilters} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <label className="space-y-1 text-xs font-medium text-slate-600">Từ ngày<Input type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></label>
            <label className="space-y-1 text-xs font-medium text-slate-600">Đến ngày<Input type="date" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></label>
            <label className="space-y-1 text-xs font-medium text-slate-600">Khu vực<select value={draft.regionId} onChange={(event) => setDraft({ ...draft, regionId: event.target.value, branchId: "" })} className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"><option value="">Tất cả khu vực được cấp</option>{(regionsQuery.data ?? []).map((region) => <option key={region.id} value={region.id}>{region.regionName}</option>)}</select></label>
            {superAdmin && <label className="space-y-1 text-xs font-medium text-slate-600">Đối tác<select value={draft.partnerId} onChange={(event) => setDraft({ ...draft, partnerId: event.target.value, branchId: "" })} className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"><option value="">Tất cả đối tác</option>{(partnersQuery.data ?? []).map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName}</option>)}</select></label>}
            <label className="space-y-1 text-xs font-medium text-slate-600">Địa điểm<select value={draft.branchId} onChange={(event) => setDraft({ ...draft, branchId: event.target.value })} className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"><option value="">Tất cả địa điểm được cấp</option>{(branchesQuery.data ?? []).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
            <div className="flex items-end gap-2"><Button type="submit" className="bg-[#176c70] text-white hover:bg-[#105b60]"><Filter className="mr-2 h-4 w-4" />Áp dụng</Button><Button type="button" variant="outline" aria-label="Làm mới báo cáo" onClick={() => void reportQuery.refetch()}><RefreshCw className="h-4 w-4" /></Button></div>
          </form>
          {formError && <p role="alert" className="mt-3 text-xs text-rose-700">{formError}</p>}
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">Giới hạn tối đa 366 ngày. Máy chủ luôn áp dụng quyền truy cập theo tài khoản, kể cả khi thay đổi bộ lọc. “Giá trị phiên” tính từ phiên hoàn tất, không đồng nghĩa tiền đã thanh toán; tỷ lệ thiết bị là trạng thái online hiện tại.</p>
        </CardContent>
      </Card>

      {reportQuery.isError ? (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{getApiError(reportQuery.error)}</div>
      ) : reportQuery.isLoading ? (
        <Card><CardContent className="p-8 text-center text-sm text-slate-500">Đang tổng hợp dữ liệu trong phạm vi được cấp…</CardContent></Card>
      ) : report && summary ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Giá trị phiên hoàn tất" value={formatMoney(summary.revenue)} note={`${report.from} – ${report.to}`} color="green" />
            <MetricCard label="Phiên hoàn tất" value={summary.completedWashes} note="Đã ghi nhận trong kỳ" />
            <MetricCard label="Khách quay lại" value={`${summary.repeatCustomers} / ${summary.uniqueCustomers}`} note={`${summary.repeatCustomerRate}% khách có nhiều phiên`} color="blue" />
            <MetricCard label="Lượt dùng gói" value={summary.packageRedemptions} note="Ghi nhận trong kỳ" color="amber" />
            <MetricCard label="Thiết bị online" value={`${summary.activeDevices} / ${summary.totalDevices}`} note={`${summary.deviceUptimePercent}% online hiện tại`} color={summary.deviceUptimePercent >= 90 ? "green" : "rose"} />
            <MetricCard label="Tiền chờ đối soát" value={formatMoney(summary.payoutDue)} note="Settlement đã chốt, chưa thanh toán" color="amber" />
            <MetricCard label="Địa điểm" value={report.branches.length} note="Trong phạm vi bộ lọc" />
            <MetricCard label="Chế độ dịch vụ" value={report.byMode.length} note="Nhóm có phiên hoàn tất" />
          </div>

          <div className="grid gap-4 xl:grid-cols-[1.35fr_.65fr]">
            <Card className="rounded-xl border-slate-200">
              <CardHeader><CardTitle>Giá trị và số phiên theo ngày</CardTitle><CardDescription>Khoảng ngày không có phiên vẫn hiển thị đầy đủ với giá trị 0.</CardDescription></CardHeader>
              <CardContent className="h-[340px]">
                {report.trend.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={report.trend} margin={{ top: 8, right: 12, left: 5, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 10 }} minTickGap={18} /><YAxis yAxisId="revenue" tickFormatter={(value) => new Intl.NumberFormat("vi-VN", { notation: "compact" }).format(Number(value))} tick={{ fontSize: 10 }} width={52} /><YAxis yAxisId="washes" orientation="right" allowDecimals={false} tick={{ fontSize: 10 }} width={32} /><Tooltip labelFormatter={(label) => new Date(`${label}T00:00:00`).toLocaleDateString("vi-VN")} formatter={(value, name) => [name === "Doanh thu" ? formatMoney(Number(value)) : Number(value), name]} /><Bar yAxisId="revenue" dataKey="revenue" name="Doanh thu" fill="#0f766e" radius={[4, 4, 0, 0]} /><Bar yAxisId="washes" dataKey="washes" name="Phiên" fill="#6ea7a0" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer> : <EmptyState text="Không có dữ liệu xu hướng trong phạm vi này." />}
              </CardContent>
            </Card>
            <Card className="rounded-xl border-slate-200">
              <CardHeader><CardTitle>Nhóm dịch vụ</CardTitle><CardDescription>Phân loại theo chế độ được ghi trên phiên rửa hoàn tất.</CardDescription></CardHeader>
              <CardContent className="space-y-3">
                {report.byMode.length ? report.byMode.map((item) => {
                  const share = summary.revenue > 0 ? Math.max(0, (item.revenue / summary.revenue) * 100) : 0;
                  return <div key={item.mode}><div className="flex justify-between gap-3 text-xs"><span className="font-medium text-slate-700">{modeNames[item.mode] ?? item.mode}</span><span className="text-slate-500">{item.washes} phiên · {formatMoney(item.revenue)}</span></div><div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-700" style={{ width: `${Math.min(100, share)}%` }} /></div></div>;
                }) : <EmptyState text="Chưa có phiên hoàn tất để phân tích chế độ." />}
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden rounded-xl border-slate-200">
            <CardHeader><CardTitle>Hiệu suất từng địa điểm</CardTitle><CardDescription>Doanh thu, lượng khách, vận hành, sử dụng gói và trạng thái thiết bị. Danh sách đã được máy chủ giới hạn theo quyền truy cập.</CardDescription></CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-sm">
                <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Khu vực / đối tác / địa điểm</th><th className="px-4 py-3 text-right">Giá trị phiên</th><th className="px-4 py-3 text-right">Phiên hoàn tất</th><th className="px-4 py-3 text-right">Khách riêng</th><th className="px-4 py-3 text-right">Đang chạy</th><th className="px-4 py-3 text-right">Dùng gói</th><th className="px-4 py-3 text-right">Thiết bị online</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {report.branches.map((branch) => <tr key={branch.branchId}><td className="px-4 py-3"><p className="font-medium text-slate-900">{branch.branchName}</p><p className="text-[11px] text-slate-500">{branch.regionName ?? "Chưa gán khu vực"} · {branch.partnerName ?? "Chưa gán đối tác"}</p></td><td className="px-4 py-3 text-right font-mono">{formatMoney(branch.revenue)}</td><td className="px-4 py-3 text-right">{branch.washes}</td><td className="px-4 py-3 text-right">{branch.uniqueCustomers}</td><td className="px-4 py-3 text-right">{branch.activeSessions}</td><td className="px-4 py-3 text-right">{branch.packageRedemptions}</td><td className="px-4 py-3 text-right">{branch.onlineDevices} / {branch.totalDevices} <span className="text-xs text-slate-500">({branch.uptimePercent}%)</span></td></tr>)}
                  {!report.branches.length && <tr><td colSpan={7} className="px-4 py-9 text-center text-slate-500">Không có địa điểm hoặc dữ liệu trong bộ lọc này.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : <EmptyState text="Không có dữ liệu báo cáo." />}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="flex h-full min-h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 px-5 text-center text-sm text-slate-500">{text}</div>;
}
