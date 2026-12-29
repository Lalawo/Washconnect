import { useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useSearch } from "wouter";
import {
  getGetMeQueryKey,
  getGetNationwideBiQueryKey,
  getListBranchesQueryKey,
  getListPartnersQueryKey,
  getListLocationsQueryKey,
  getListProvincesQueryKey,
  getListRegionsQueryKey,
  useGetMe,
  useGetNationwideBi,
  useListBranches,
  useListLocations,
  useListPartners,
  useListProvinces,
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
  automatic: "Máy rửa tự động",
  self: "Khách tự rửa",
  manual: "Nhân viên rửa",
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
type ReportView = "platform" | "partners" | "sites" | "province" | "revenue" | "washes" | "customers" | "programs";

const reportViews: { id: ReportView; label: string; title: string; description: string }[] = [
  { id: "platform", label: "Nền tảng", title: "Báo cáo hoạt động", description: "KPI tổng hợp về phiên rửa, khách hàng, thiết bị và đối soát trong phạm vi bạn được cấp." },
  { id: "partners", label: "Đối tác", title: "Xếp hạng đối tác", description: "So sánh hiệu quả đối tác theo doanh thu phiên hoàn tất, lượt rửa và tình trạng thiết bị." },
  { id: "sites", label: "Trạm rửa", title: "Hiệu suất trạm rửa", description: "Xếp hạng địa điểm theo kết quả trong kỳ đã chọn; có thể lọc theo khu vực và đối tác." },
  { id: "province", label: "Tỉnh / thành", title: "Hiệu suất theo tỉnh / thành", description: "Tổng hợp các địa điểm đã gắn tỉnh / thành trong hồ sơ địa điểm." },
  { id: "revenue", label: "Doanh thu", title: "Báo cáo giá trị phiên", description: "Theo dõi giá trị phiên hoàn tất và tiền chờ đối soát riêng biệt; đây không phải số tiền đã thu." },
  { id: "washes", label: "Dịch vụ / lượt rửa", title: "Phân tích lượt rửa", description: "Phân tích lượt hoàn tất theo chế độ rửa và hiệu quả theo địa điểm." },
  { id: "customers", label: "Khách hàng & xe", title: "Báo cáo khách hàng", description: "Xem lượng khách có phiên và tỷ lệ quay lại; mở hồ sơ master để tra cứu chi tiết khách và xe." },
  { id: "programs", label: "Chương trình", title: "Báo cáo lượt dùng gói", description: "Theo dõi lượt đổi quyền lợi gói đã ghi nhận trong kỳ và mở danh mục chương trình." },
];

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
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

export default function Reports() {
  const [, setLocation] = useLocation();
  const queryView = new URLSearchParams(useSearch()).get("view");
  const requestedView: ReportView = reportViews.some((item) => item.id === queryView)
    ? queryView as ReportView
    : "platform";
  const meQuery = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const superAdmin = meQuery.data?.roles.some((role) => role.code === "platform_super_admin") ?? false;
  const view: ReportView = superAdmin ? requestedView : "platform";
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey() } });
  const regionsQuery = useListRegions({ query: { queryKey: getListRegionsQueryKey() } });
  const partnersQuery = useListPartners({
    query: { queryKey: getListPartnersQueryKey(), enabled: superAdmin },
  });
  const locationsQuery = useListLocations({
    query: { queryKey: getListLocationsQueryKey(), enabled: view === "province" && superAdmin },
  });
  const provincesQuery = useListProvinces(undefined, {
    query: { queryKey: getListProvincesQueryKey(), enabled: view === "province" && superAdmin },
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
  // Show the period the user selected (YYYY-MM-DD) as dd/MM/yyyy, not raw API timestamps.
  const displayDate = (value: string) => {
    const [year, month, day] = value.slice(0, 10).split("-");
    return year && month && day ? `${day}/${month}/${year}` : value;
  };
  const periodLabel = `${displayDate(filters.from)} – ${displayDate(filters.to)}`;
  const summary = report?.summary;
  const activeView = reportViews.find((item) => item.id === view) ?? reportViews[0];
  const visibleViews = superAdmin ? reportViews : reportViews.filter((item) => item.id === "platform");

  const partnerRows = useMemo(() => {
    const grouped = new Map<string, {
      key: string; name: string; sites: number; revenue: number; washes: number;
      activeSessions: number; onlineDevices: number; totalDevices: number;
    }>();
    for (const branch of report?.branches ?? []) {
      const key = branch.partnerId ?? "unassigned";
      const row = grouped.get(key) ?? {
        key,
        name: branch.partnerName ?? "Chưa gán đối tác",
        sites: 0,
        revenue: 0,
        washes: 0,
        activeSessions: 0,
        onlineDevices: 0,
        totalDevices: 0,
      };
      row.sites += 1;
      row.revenue += branch.revenue;
      row.washes += branch.washes;
      row.activeSessions += branch.activeSessions;
      row.onlineDevices += branch.onlineDevices;
      row.totalDevices += branch.totalDevices;
      grouped.set(key, row);
    }
    return [...grouped.values()].sort((a, b) => b.revenue - a.revenue);
  }, [report?.branches]);

  const provinceRows = useMemo(() => {
    const provinceNames = new Map((provincesQuery.data ?? []).map((province) => [province.id, province.provinceName]));
    const locationsByBranch = new Map<number, (typeof locationsQuery.data extends (infer T)[] | undefined ? T : never)>();
    for (const location of locationsQuery.data ?? []) {
      if (location.legacyBranchId != null) locationsByBranch.set(location.legacyBranchId, location);
    }
    const grouped = new Map<string, {
      key: string; name: string; sites: number; revenue: number; washes: number;
      activeSessions: number; onlineDevices: number; totalDevices: number;
    }>();
    for (const branch of report?.branches ?? []) {
      const location = locationsByBranch.get(branch.branchId);
      const key = location?.provinceId ?? "unassigned";
      const row = grouped.get(key) ?? {
        key,
        name: location?.provinceId
          ? provinceNames.get(location.provinceId) ?? "Tỉnh / thành chưa xác định"
          : "Chưa gán tỉnh / thành",
        sites: 0,
        revenue: 0,
        washes: 0,
        activeSessions: 0,
        onlineDevices: 0,
        totalDevices: 0,
      };
      row.sites += 1;
      row.revenue += branch.revenue;
      row.washes += branch.washes;
      row.activeSessions += branch.activeSessions;
      row.onlineDevices += branch.onlineDevices;
      row.totalDevices += branch.totalDevices;
      grouped.set(key, row);
    }
    return [...grouped.values()].sort((a, b) => b.revenue - a.revenue);
  }, [locationsQuery.data, provincesQuery.data, report?.branches]);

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
      ["Báo cáo hoạt động WashConnect", periodLabel],
      ["Chỉ số", "Giá trị"],
      ["Giá trị phiên hoàn tất (VND)", report.summary.revenue],
      ["Tiền đã thu (VND)", report.summary.grossCollected],
      ["Tiền hoàn đã ghi nhận (VND)", report.summary.refunds],
      ["Điều chỉnh (VND)", report.summary.adjustments],
      ["Công nợ ghi nhận (VND)", report.summary.receivables],
      ["Thực thu (VND)", report.summary.netCollected],
      ["Thực thu đã quyết toán (VND)", report.summary.settledNetCollected],
      ["Chênh lệch với quyết toán (VND)", report.summary.settlementVariance],
      ["Phiên hoàn tất", report.summary.completedWashes],
      ["Khách hàng có phiên", report.summary.uniqueCustomers],
      ["Khách quay lại", report.summary.repeatCustomers],
      ["Tỷ lệ quay lại (%)", report.summary.repeatCustomerRate],
      ["Lượt dùng gói", report.summary.packageRedemptions],
      ["Lượt đổi gói", report.summary.packageExchanges],
      ["Thiết bị đang kết nối", report.summary.activeDevices],
      ["Tổng thiết bị", report.summary.totalDevices],
      ["Tỷ lệ thiết bị đang kết nối (%)", report.summary.deviceUptimePercent],
      ["Tiền phải trả của lần đối soát đã chốt (VND)", report.summary.payoutDue],
      ["Số lần đối soát đã chốt", report.summary.settlementCount],
      [],
      ["Xu hướng theo ngày"],
      ["Ngày", "Giá trị phiên hoàn tất (VND)", "Đã thu (VND)", "Đã hoàn (VND)", "Thực thu (VND)", "Phiên"],
      ...report.trend.map((entry) => [entry.date, entry.revenue, entry.grossCollected, entry.refunds, entry.netCollected, entry.washes]),
      [],
      ["Theo chế độ rửa"],
      ["Chế độ", "Giá trị phiên hoàn tất (VND)", "Phiên"],
      ...report.byMode.map((entry) => [modeNames[entry.mode] ?? entry.mode, entry.revenue, entry.washes]),
      [],
      ["Theo địa điểm"],
      ["Khu vực", "Đối tác", "Địa điểm", "Giá trị phiên hoàn tất (VND)", "Đã thu (VND)", "Đã hoàn (VND)", "Điều chỉnh (VND)", "Công nợ (VND)", "Thực thu (VND)", "Thực thu đã quyết toán (VND)", "Chênh lệch quyết toán (VND)", "Tiền phải trả đối tác (VND)", "Settlement đã chốt", "Phiên", "Khách duy nhất", "Phiên đang chạy", "Lượt dùng gói", "Lượt đổi gói", "Thiết bị trực tuyến", "Tổng thiết bị"],
      ...report.branches.map((branch) => [
        branch.regionName, branch.partnerName, branch.branchName, branch.revenue,
        branch.grossCollected, branch.refunds, branch.adjustments, branch.receivables, branch.netCollected,
        branch.settledNetCollected, branch.settlementVariance, branch.payoutDue, branch.settlementCount,
        branch.washes, branch.uniqueCustomers, branch.activeSessions,
        branch.packageRedemptions, branch.packageExchanges,
        branch.onlineDevices, branch.totalDevices,
      ]),
    ];
    csvDownload(`washconnect-bi-${filters.from}-${filters.to}.csv`, rows);
  };

  return (
    <div className="wc-module space-y-5 pb-6">
      <ModuleHeader
        eyebrow={superAdmin ? "Super Admin · Báo cáo & phân tích" : "Báo cáo · Phân tích"}
        title={activeView.title}
        description={activeView.description}
        actions={
          <Button variant="outline" onClick={exportReport} disabled={!report}>
            <Download className="mr-2 h-4 w-4" />Xuất CSV
          </Button>
        }
      />
      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5" aria-label={superAdmin ? "Các báo cáo Super Admin" : "Báo cáo"}>
        {visibleViews.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setLocation(item.id === "platform" ? "/reports" : `/reports?view=${item.id}`)}
            aria-current={view === item.id ? "page" : undefined}
            className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition ${view === item.id ? "bg-[#176c70] text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
            data-testid={`report-view-${item.id}`}
          >
            {item.label}
          </button>
        ))}
      </nav>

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
          {(view === "platform" || view === "revenue" || view === "customers" || view === "programs") && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Giá trị phiên hoàn tất" value={formatMoney(summary.revenue)} note={periodLabel} color="green" />
            {(view === "platform" || view === "revenue") && <>
              <MetricCard label="Tiền đã thu" value={formatMoney(summary.grossCollected)} note="Giao dịch thanh toán đã ghi nhận" color="blue" />
              <MetricCard label="Tiền hoàn đã ghi nhận" value={formatMoney(summary.refunds)} note="Không tính yêu cầu hoàn đang chờ" color="rose" />
              <MetricCard label="Thực thu" value={formatMoney(summary.netCollected)} note="Đã thu − đã hoàn + điều chỉnh" color="green" />
              <MetricCard label="Thực thu đã quyết toán" value={formatMoney(summary.settledNetCollected)} note={`${summary.settlementCount} lần đối soát đã chốt`} color="blue" />
              <MetricCard label="Lệch so với quyết toán" value={formatMoney(summary.settlementVariance)} note="0 VND nghĩa là khớp sổ giao dịch" color={summary.settlementVariance === 0 ? "green" : "rose"} />
            </>}
            <MetricCard label="Phiên hoàn tất" value={summary.completedWashes} note="Đã ghi nhận trong kỳ" />
            {(view === "platform" || view === "customers") && <MetricCard label="Khách quay lại" value={`${summary.repeatCustomers} / ${summary.uniqueCustomers}`} note={`${summary.repeatCustomerRate}% khách có nhiều phiên`} color="blue" />}
            {(view === "platform" || view === "programs") && <MetricCard label="Lượt dùng gói" value={summary.packageRedemptions} note="Ghi nhận trong kỳ" color="amber" />}
            {(view === "platform" || view === "revenue") && <MetricCard label="Tiền phải trả đối tác" value={formatMoney(summary.payoutDue)} note={`${summary.settlementCount} lần đối soát đã chốt`} color="amber" />}
            {(view === "platform" || view === "programs") && <MetricCard label="Lượt đổi gói" value={summary.packageExchanges} note="Không tính là tiền thu" color="amber" />}
            {(view === "platform" || view === "revenue") && <MetricCard label="Thiết bị online" value={`${summary.activeDevices} / ${summary.totalDevices}`} note={`${summary.deviceUptimePercent}% online hiện tại`} color={summary.deviceUptimePercent >= 90 ? "green" : "rose"} />}
            {view === "platform" && <><MetricCard label="Địa điểm" value={report.branches.length} note="Trong phạm vi bộ lọc" /><MetricCard label="Chế độ dịch vụ" value={report.byMode.length} note="Nhóm có phiên hoàn tất" /></>}
          </div>}

          {(view === "platform" || view === "revenue" || view === "washes") && <div className="grid gap-4 xl:grid-cols-[1.35fr_.65fr]">
            <Card className="rounded-xl border-slate-200">
              <CardHeader><CardTitle>Giá trị và số phiên theo ngày</CardTitle><CardDescription>Khoảng ngày không có phiên vẫn hiển thị đầy đủ với giá trị 0.</CardDescription></CardHeader>
              <CardContent className="h-[340px]">
                {report.trend.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={report.trend} margin={{ top: 8, right: 12, left: 5, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 10 }} minTickGap={18} /><YAxis yAxisId="revenue" tickFormatter={(value) => new Intl.NumberFormat("vi-VN", { notation: "compact" }).format(Number(value))} tick={{ fontSize: 10 }} width={52} /><YAxis yAxisId="washes" orientation="right" allowDecimals={false} tick={{ fontSize: 10 }} width={32} /><Tooltip labelFormatter={(label) => new Date(`${String(label).slice(0, 10)}T00:00:00`).toLocaleDateString("vi-VN")} formatter={(value, name) => [name === "Doanh thu" ? formatMoney(Number(value)) : Number(value), name]} /><Bar yAxisId="revenue" dataKey="revenue" name="Doanh thu" fill="#0f766e" radius={[4, 4, 0, 0]} /><Bar yAxisId="washes" dataKey="washes" name="Phiên" fill="#6ea7a0" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer> : <EmptyState text="Không có dữ liệu xu hướng trong phạm vi này." />}
              </CardContent>
            </Card>
            {(view === "platform" || view === "washes") && <Card className="rounded-xl border-slate-200">
              <CardHeader><CardTitle>Nhóm dịch vụ</CardTitle><CardDescription>Phân loại theo chế độ được ghi trên phiên rửa hoàn tất.</CardDescription></CardHeader>
              <CardContent className="space-y-3">
                {report.byMode.length ? report.byMode.map((item) => {
                  const share = summary.revenue > 0 ? Math.max(0, (item.revenue / summary.revenue) * 100) : 0;
                  return <div key={item.mode}><div className="flex justify-between gap-3 text-xs"><span className="font-medium text-slate-700">{modeNames[item.mode] ?? item.mode}</span><span className="text-slate-500">{item.washes} phiên · {formatMoney(item.revenue)}</span></div><div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-700" style={{ width: `${Math.min(100, share)}%` }} /></div></div>;
                }) : <EmptyState text="Chưa có phiên hoàn tất để phân tích chế độ." />}
              </CardContent>
            </Card>}
          </div>}

          {view === "customers" && <Card className="rounded-xl border-slate-200">
            <CardHeader><CardTitle>Tra cứu hồ sơ master</CardTitle><CardDescription>Báo cáo BI chỉ tổng hợp số lượng khách có phiên, không trả thông tin cá nhân hoặc số xe.</CardDescription></CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Link href="/customers" className="rounded-lg bg-[#176c70] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#105b60]">Mở hồ sơ khách</Link>
              <Link href="/vehicles" className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Mở hồ sơ xe</Link>
            </CardContent>
          </Card>}

          {view === "programs" && <Card className="rounded-xl border-slate-200">
            <CardHeader><CardTitle>Lượt sử dụng quyền lợi</CardTitle><CardDescription>Số lượt đổi gói thực tế trong kỳ báo cáo; không suy diễn thành doanh thu gói.</CardDescription></CardHeader>
            <CardContent><Link href="/packages" className="inline-flex rounded-lg bg-[#176c70] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#105b60]">Mở chương trình & gói dịch vụ</Link></CardContent>
          </Card>}

          {(view === "platform" || view === "sites" || view === "partners" || view === "province" || view === "washes") && <Card className="overflow-hidden rounded-xl border-slate-200">
            <CardHeader><CardTitle>{view === "partners" ? "Xếp hạng theo đối tác" : view === "province" ? "Tổng hợp theo tỉnh / thành" : view === "washes" ? "Hiệu suất theo địa điểm" : "Hiệu suất từng địa điểm"}</CardTitle><CardDescription>{view === "partners" ? "Các chỉ số được cộng từ địa điểm có liên kết đối tác trong phạm vi báo cáo." : view === "province" ? "Chỉ gộp địa điểm có mã tỉnh / thành; hồ sơ chưa liên kết được giữ riêng để không mất dữ liệu." : "Doanh thu, lượt rửa, vận hành và thiết bị. Danh sách đã được máy chủ giới hạn theo quyền truy cập."}</CardDescription></CardHeader>
            {view === "province" && (locationsQuery.isLoading || provincesQuery.isLoading) ? (
              <div className="p-8 text-center text-sm text-slate-500">Đang tải liên kết địa điểm và tỉnh / thành…</div>
            ) : view === "province" && (locationsQuery.isError || provincesQuery.isError) ? (
              <div className="p-5 text-sm text-rose-700" role="alert">
                Không tải được danh mục tỉnh / thành.{" "}
                <button type="button" className="font-semibold underline" onClick={() => { void locationsQuery.refetch(); void provincesQuery.refetch(); }}>Thử tải lại</button>
              </div>
            ) : <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-sm">
                 <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{view === "partners" ? "Đối tác" : view === "province" ? "Tỉnh / thành" : "Khu vực / đối tác / địa điểm"}</th>{(view === "partners" || view === "province") && <th className="px-4 py-3 text-right">Số trạm</th>}<th className="px-4 py-3 text-right">Giá trị phiên</th>{(view === "sites" || view === "platform" || view === "washes") && <><th className="px-4 py-3 text-right">Đã thu</th><th className="px-4 py-3 text-right">Đã hoàn</th><th className="px-4 py-3 text-right">Thực thu</th><th className="px-4 py-3 text-right">Đã quyết toán</th><th className="px-4 py-3 text-right">Chênh lệch</th><th className="px-4 py-3 text-right">Phải trả đối tác</th><th className="px-4 py-3 text-right">Số lần chốt</th></>}<th className="px-4 py-3 text-right">Phiên hoàn tất</th>{view === "sites" || view === "platform" || view === "washes" ? <><th className="px-4 py-3 text-right">Khách riêng</th><th className="px-4 py-3 text-right">Đang chạy</th><th className="px-4 py-3 text-right">Dùng gói</th><th className="px-4 py-3 text-right">Đổi gói</th></> : <th className="px-4 py-3 text-right">Đang chạy</th>}<th className="px-4 py-3 text-right">Thiết bị online</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {view === "partners" ? partnerRows.map((partner) => <tr key={partner.key}><td className="px-4 py-3 font-medium text-slate-900">{partner.name}</td><td className="px-4 py-3 text-right">{partner.sites}</td><td className="px-4 py-3 text-right font-mono">{formatMoney(partner.revenue)}</td><td className="px-4 py-3 text-right">{partner.washes}</td><td className="px-4 py-3 text-right">{partner.activeSessions}</td><td className="px-4 py-3 text-right">{partner.onlineDevices} / {partner.totalDevices}</td></tr>)
                    : view === "province" ? provinceRows.map((province) => <tr key={province.key}><td className="px-4 py-3 font-medium text-slate-900">{province.name}</td><td className="px-4 py-3 text-right">{province.sites}</td><td className="px-4 py-3 text-right font-mono">{formatMoney(province.revenue)}</td><td className="px-4 py-3 text-right">{province.washes}</td><td className="px-4 py-3 text-right">{province.activeSessions}</td><td className="px-4 py-3 text-right">{province.onlineDevices} / {province.totalDevices}</td></tr>)
                     : [...report.branches].sort((a, b) => view === "sites" ? b.revenue - a.revenue : b.washes - a.washes).map((branch) => <tr key={branch.branchId}><td className="px-4 py-3"><p className="font-medium text-slate-900">{branch.branchName}</p><p className="text-[11px] text-slate-500">{branch.regionName ?? "Chưa gán khu vực"} · {branch.partnerName ?? "Chưa gán đối tác"}</p></td><td className="px-4 py-3 text-right font-mono">{formatMoney(branch.revenue)}</td><td className="px-4 py-3 text-right font-mono">{formatMoney(branch.grossCollected)}</td><td className="px-4 py-3 text-right font-mono">{formatMoney(branch.refunds)}</td><td className="px-4 py-3 text-right font-mono">{formatMoney(branch.netCollected)}</td><td className="px-4 py-3 text-right font-mono">{formatMoney(branch.settledNetCollected)}</td><td className="px-4 py-3 text-right font-mono">{formatMoney(branch.settlementVariance)}</td><td className="px-4 py-3 text-right font-mono">{formatMoney(branch.payoutDue)}</td><td className="px-4 py-3 text-right">{branch.settlementCount}</td><td className="px-4 py-3 text-right">{branch.washes}</td><td className="px-4 py-3 text-right">{branch.uniqueCustomers}</td><td className="px-4 py-3 text-right">{branch.activeSessions}</td><td className="px-4 py-3 text-right">{branch.packageRedemptions}</td><td className="px-4 py-3 text-right">{branch.packageExchanges}</td><td className="px-4 py-3 text-right">{branch.onlineDevices} / {branch.totalDevices} <span className="text-xs text-slate-500">({branch.uptimePercent}%)</span></td></tr>)}
                   {!report.branches.length && <tr><td colSpan={15} className="px-4 py-9 text-center text-slate-500">Không có địa điểm hoặc dữ liệu trong bộ lọc này.</td></tr>}
                </tbody>
              </table>
            </div>}
          </Card>}
        </>
      ) : <EmptyState text="Không có dữ liệu báo cáo." />}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="flex h-full min-h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 px-5 text-center text-sm text-slate-500">{text}</div>;
}
