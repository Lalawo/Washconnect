import { useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Building2,
  CarFront,
  MapPin,
  RefreshCw,
  UsersRound,
  Waves,
  WashingMachine,
} from "lucide-react";
import {
  getGetNationwideBiQueryKey,
  useGetNationwideBi,
  type GetNationwideBiParams,
  type NationwideBi,
} from "@workspace/api-client-react";
import { Module, PageHeading, Panel, QueryState } from "@/components/portal/PortalPrimitives";

type Filters = {
  from: string;
  to: string;
  provinceId: string;
  partnerId: string;
  branchId: string;
  model: string;
  vehicleType: string;
  customerType: string;
};

const today = new Date().toISOString().slice(0, 10);
const defaultFrom = (() => {
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 29);
  return date.toISOString().slice(0, 10);
})();

const emptyFilters: Filters = {
  from: defaultFrom,
  to: today,
  provinceId: "",
  partnerId: "",
  branchId: "",
  model: "",
  vehicleType: "",
  customerType: "",
};

const numberFormat = new Intl.NumberFormat("vi-VN");
const currencyFormat = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

function currency(value: number) {
  return `${currencyFormat.format(value)} ₫`;
}

function dimensionLabel(value: string) {
  const labels: Record<string, string> = {
    manual: "Thủ công",
    automatic: "Tự động",
    self: "Tự phục vụ",
    self_service: "Tự phục vụ",
    detailing: "Chăm sóc chi tiết",
    motorcycle: "Xe máy",
    car: "Ô tô",
    commercial: "Xe thương mại",
    individual: "Cá nhân",
    business: "Doanh nghiệp",
    unclassified: "Chưa phân loại",
  };
  return labels[value] ?? value;
}

function SelectFilter({
  label,
  value,
  options,
  onChange,
  testId,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  testId: string;
}) {
  return <label className="space-y-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#718481]">
    {label}
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#3f5b57]"
      data-testid={testId}
    >
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

function Metric({
  label,
  value,
  caption,
  icon: Icon,
  testId,
}: {
  label: string;
  value: string;
  caption: string;
  icon: typeof Activity;
  testId: string;
}) {
  return <Panel className="relative overflow-hidden p-4" data-testid={testId}>
    <div className="absolute -right-3 -top-4 h-16 w-16 rounded-full bg-[#edf5f0]" />
    <div className="relative flex items-start justify-between gap-2">
      <span className="text-[10px] font-bold uppercase tracking-[.1em] text-[#7b8d87]">{label}</span>
      <Icon className="h-4 w-4 shrink-0 text-[#43877a]" />
    </div>
    <p className="relative mt-3 font-mono text-xl font-semibold tracking-[-.04em] text-[#294447]">{value}</p>
    <p className="relative mt-1 text-[10px] leading-4 text-[#8a9993]">{caption}</p>
  </Panel>;
}

function BarList({
  title,
  rows,
  valueLabel,
  formatValue = (value) => numberFormat.format(value),
  testId,
}: {
  title: string;
  rows: Array<{ label: string; value: number; detail?: string }>;
  valueLabel: string;
  formatValue?: (value: number) => string;
  testId: string;
}) {
  const max = Math.max(...rows.map((row) => row.value), 1);
  return <Panel className="overflow-hidden" data-testid={testId}>
    <div className="border-b border-[#e4ece9] px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-[#334c4c]">{title}</h2>
        <span className="text-[9px] font-bold uppercase tracking-wide text-[#82928d]">{valueLabel}</span>
      </div>
    </div>
    {rows.length ? <div className="divide-y divide-[#edf1ef]">
      {rows.map((row, index) => <div key={`${row.label}-${index}`} className="px-4 py-3.5 sm:px-5">
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[#405b58]">{row.label}</p>
            {row.detail && <p className="mt-0.5 truncate text-[10px] text-[#899791]">{row.detail}</p>}
          </div>
          <span className="shrink-0 font-mono text-[10px] font-semibold text-[#55776f]">{formatValue(row.value)}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-[#edf2ee]">
          <div className="h-full rounded-full bg-[#65a18d]" style={{ width: `${Math.max(2, row.value / max * 100)}%` }} />
        </div>
      </div>)}
    </div> : <p className="px-5 py-9 text-center text-xs text-[#83938f]">Không có dữ liệu trong kỳ và bộ lọc đã chọn.</p>}
  </Panel>;
}

function TrendBars({ data, metric }: { data: NationwideBi["trend"]; metric: "revenue" | "washes" }) {
  const isRevenue = metric === "revenue";
  const maxValue = Math.max(...data.map((item) => item[metric]), 1);
  const title = isRevenue ? "Doanh thu theo ngày" : "Lượt rửa theo ngày";
  const unit = isRevenue ? "VND · phiên hoàn tất" : "lượt rửa";
  return <Panel className="p-4 sm:p-5">
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold text-[#334c4c]">{title}</h2>
      <span className="text-[9px] font-bold uppercase tracking-wide text-[#82928d]">{unit}</span>
    </div>
    {data.length ? <div className="overflow-x-auto pb-1">
      <div className="flex h-40 min-w-[560px] items-end gap-1.5 border-b border-l border-[#e5ede8] px-2 pb-2 sm:gap-2">
        {data.map((item) => <div key={item.date} className="group flex h-full min-w-0 flex-1 flex-col justify-end" title={`${item.date}: ${isRevenue ? currency(item.revenue) : `${numberFormat.format(item.washes)} lượt`}`}>
          <div className={`min-h-1 w-full rounded-t-sm transition-opacity group-hover:opacity-70 ${isRevenue ? "bg-[#62a892]" : "bg-[#7d9daf]"}`} style={{ height: `${Math.max(item[metric] ? 4 : 0, item[metric] / maxValue * 100)}%` }} />
          <span className="mt-1 hidden truncate text-center text-[8px] text-[#83938f] group-hover:block">{item.date.slice(5)}</span>
        </div>)}
      </div>
      <div className="mt-2 flex justify-between text-[9px] text-[#879691]"><span>{data[0]?.date}</span><span>{data[data.length - 1]?.date}</span></div>
    </div> : <p className="py-8 text-center text-xs text-[#83938f]">Không có phiên hoàn tất trong kỳ.</p>}
    <div className="mt-4 flex items-center justify-between gap-3 border-t border-[#edf1ef] pt-3 text-[10px] text-[#778984]">
      <span className="flex items-center gap-2"><i className={`h-2 w-2 rounded-sm ${isRevenue ? "bg-[#62a892]" : "bg-[#7d9daf]"}`} /> {isRevenue ? "Doanh thu ghi nhận" : "Lượt rửa ghi nhận"}</span>
      <span>{isRevenue ? currency(data.reduce((sum, row) => sum + row.revenue, 0)) : `${numberFormat.format(data.reduce((sum, row) => sum + row.washes, 0))} lượt`}</span>
    </div>
    <p className="sr-only">{isRevenue ? `Thang so sánh doanh thu tối đa ${currency(maxValue)}.` : `Thang so sánh lượt rửa tối đa ${numberFormat.format(maxValue)}.`}</p>
  </Panel>;
}

function makeReportParams(filters: Filters, includeDimensions = true): GetNationwideBiParams {
  return {
    from: filters.from,
    to: filters.to,
    ...(filters.provinceId ? { provinceId: filters.provinceId } : {}),
    ...(filters.partnerId ? { partnerId: filters.partnerId } : {}),
    ...(filters.branchId ? { branchId: Number(filters.branchId) } : {}),
    ...(includeDimensions && filters.model ? { model: filters.model } : {}),
    ...(includeDimensions && filters.vehicleType ? { vehicleType: filters.vehicleType } : {}),
    ...(includeDimensions && filters.customerType ? { customerType: filters.customerType } : {}),
  };
}

export function PlatformAnalyticsPage() {
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const reportParams = useMemo(() => makeReportParams(filters), [filters]);
  const optionParams = useMemo<GetNationwideBiParams>(() => ({ from: filters.from, to: filters.to }), [filters.from, filters.to]);
  const reportQuery = useGetNationwideBi(reportParams, {
    query: { queryKey: getGetNationwideBiQueryKey(reportParams), refetchInterval: 60_000 },
  });
  const optionsQuery = useGetNationwideBi(optionParams, {
    query: { queryKey: getGetNationwideBiQueryKey(optionParams), refetchInterval: 60_000 },
  });
  const report = reportQuery.data;
  const options = optionsQuery.data;
  const provinces = useMemo(() => {
    const entries = new Map<string, string>();
    for (const branch of options?.branches ?? []) {
      if (branch.provinceId && branch.provinceName) entries.set(branch.provinceId, branch.provinceName);
    }
    return [...entries].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "vi"));
  }, [options]);
  const partners = useMemo(() => {
    const entries = new Map<string, string>();
    for (const branch of options?.branches ?? []) {
      if (branch.partnerId && branch.partnerName &&
        (!filters.provinceId || branch.provinceId === filters.provinceId)) {
        entries.set(branch.partnerId, branch.partnerName);
      }
    }
    return [...entries].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "vi"));
  }, [filters.provinceId, options]);
  const sites = useMemo(() => (options?.branches ?? [])
    .filter((branch) =>
      (!filters.provinceId || branch.provinceId === filters.provinceId) &&
      (!filters.partnerId || branch.partnerId === filters.partnerId),
    )
    .map((branch) => ({ value: String(branch.branchId), label: branch.branchName }))
    .sort((a, b) => a.label.localeCompare(b.label, "vi")),
  [filters.partnerId, filters.provinceId, options]);

  function update<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((current) => ({
      ...current,
      [key]: value,
      ...(key === "provinceId" ? { partnerId: "", branchId: "" } : {}),
      ...(key === "partnerId" ? { branchId: "" } : {}),
    }));
  }

  const partnerRanking = useMemo(() => {
    const grouped = new Map<string, { name: string; revenue: number; washes: number }>();
    for (const branch of report?.branches ?? []) {
      const key = branch.partnerId ?? branch.partnerName ?? branch.branchName;
      const item = grouped.get(key) ?? { name: branch.partnerName ?? "Chưa gắn đối tác", revenue: 0, washes: 0 };
      item.revenue += branch.revenue;
      item.washes += branch.washes;
      grouped.set(key, item);
    }
    return [...grouped.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 8);
  }, [report]);
  const provinceRanking = useMemo(() => {
    const grouped = new Map<string, { revenue: number; washes: number }>();
    for (const branch of report?.branches ?? []) {
      const key = branch.provinceName ?? "Chưa có tỉnh/thành";
      const item = grouped.get(key) ?? { revenue: 0, washes: 0 };
      item.revenue += branch.revenue;
      item.washes += branch.washes;
      grouped.set(key, item);
    }
    return [...grouped.entries()].map(([label, value]) => ({ label, value: value.revenue, detail: `${numberFormat.format(value.washes)} lượt rửa` }))
      .sort((a, b) => b.value - a.value).slice(0, 8);
  }, [report]);

  return <Module>
    <PageHeading
      eyebrow="Super Admin · Dashboard"
      title="Platform Analytics"
      description="Báo cáo trực tiếp từ phiên rửa hoàn tất và danh mục mạng lưới. Bộ lọc áp dụng ở máy chủ cho tất cả chỉ số liên quan."
      action={<button type="button" onClick={() => { void reportQuery.refetch(); void optionsQuery.refetch(); }} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#cbdad7] bg-white px-3.5 text-xs font-semibold text-[#31575a] hover:bg-[#eff7f4]" data-testid="button-refresh-platform-analytics"><RefreshCw className="h-3.5 w-3.5" />Làm mới</button>}
    />
    <Panel className="mb-5 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#4a857b]">Bộ lọc báo cáo</p><h2 className="mt-1 text-sm font-semibold text-[#334c4c]">Phạm vi và kỳ dữ liệu</h2></div>
        <span className="rounded-full bg-[#edf6f0] px-2.5 py-1 font-mono text-[10px] text-[#4d7b6d]" data-testid="analytics-report-period">{report ? `${report.from} — ${report.to}` : `${filters.from} — ${filters.to}`}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#718481]">Từ ngày<input type="date" value={filters.from} max={filters.to} onChange={(event) => update("from", event.target.value)} className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#3f5b57]" data-testid="analytics-filter-from" /></label>
        <label className="space-y-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#718481]">Đến ngày<input type="date" value={filters.to} min={filters.from} max={today} onChange={(event) => update("to", event.target.value)} className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#3f5b57]" data-testid="analytics-filter-to" /></label>
        <SelectFilter label="Tỉnh/thành" value={filters.provinceId} options={[{ value: "", label: "Toàn mạng lưới" }, ...provinces]} onChange={(value) => update("provinceId", value)} testId="analytics-filter-province" />
        <SelectFilter label="Đối tác" value={filters.partnerId} options={[{ value: "", label: "Tất cả đối tác" }, ...partners]} onChange={(value) => update("partnerId", value)} testId="analytics-filter-partner" />
        <SelectFilter label="Trạm rửa" value={filters.branchId} options={[{ value: "", label: "Tất cả trạm" }, ...sites]} onChange={(value) => update("branchId", value)} testId="analytics-filter-site" />
        <SelectFilter label="Mô hình rửa" value={filters.model} options={[{ value: "", label: "Tất cả mô hình" }, ...(options?.byMode ?? []).map((item) => ({ value: item.mode, label: dimensionLabel(item.mode) }))]} onChange={(value) => update("model", value)} testId="analytics-filter-model" />
        <SelectFilter label="Loại xe" value={filters.vehicleType} options={[{ value: "", label: "Tất cả loại xe" }, ...(options?.byVehicleType ?? []).map((item) => ({ value: item.type, label: dimensionLabel(item.type) }))]} onChange={(value) => update("vehicleType", value)} testId="analytics-filter-vehicle" />
        <SelectFilter label="Nhóm khách" value={filters.customerType} options={[{ value: "", label: "Tất cả nhóm khách" }, ...(options?.byCustomerType ?? []).map((item) => ({ value: item.type, label: dimensionLabel(item.type) }))]} onChange={(value) => update("customerType", value)} testId="analytics-filter-customer-type" />
      </div>
      {report && <p className="mt-3 text-[10px] leading-5 text-[#84938e]">Tổng doanh thu và lượt rửa chỉ tính phiên hoàn tất trong kỳ. Giá trị phiên không đồng nghĩa tiền đã thu; thiết bị và quyết toán không bị phân bổ theo loại xe hoặc nhóm khách.</p>}
    </Panel>

    {reportQuery.isError ? <Panel className="mb-5"><QueryState loading={false} error={reportQuery.error} onRetry={() => void reportQuery.refetch()} /></Panel>
      : reportQuery.isLoading || optionsQuery.isLoading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, index) => <div key={index} className="h-28 animate-pulse rounded-xl bg-[#e6efec]" />)}</div>
        : report && options ? <>
          <section className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" aria-label="Chỉ số nền tảng" data-testid="dashboard-kpi-grid">
            <Metric label="Doanh thu phiên" value={currency(report.summary.revenue)} caption="Phiên hoàn tất · VND" icon={BarChart3} testId="dashboard-kpi-revenue" />
            <Metric label="Lượt rửa hoàn tất" value={numberFormat.format(report.summary.completedWashes)} caption="Trong kỳ và bộ lọc hiện tại" icon={WashingMachine} testId="dashboard-kpi-washes" />
            <Metric label="Giá trị trung bình" value={currency(report.summary.completedWashes ? report.summary.revenue / report.summary.completedWashes : 0)} caption="Doanh thu phiên / lượt hoàn tất" icon={Activity} testId="dashboard-kpi-average-ticket" />
            <Metric label="Khách hàng duy nhất" value={numberFormat.format(report.summary.uniqueCustomers)} caption="Có tài khoản liên kết với lượt rửa" icon={UsersRound} testId="dashboard-kpi-customers" />
            <Metric label="Phương tiện duy nhất" value={numberFormat.format(report.summary.uniqueVehicles)} caption="Biển số đã ghép hồ sơ xe" icon={CarFront} testId="dashboard-kpi-vehicles" />
            <Metric label="Tỉnh/thành" value={numberFormat.format(new Set(report.branches.map((row) => row.provinceId).filter(Boolean)).size)} caption="Trong phạm vi mạng lưới" icon={MapPin} testId="dashboard-kpi-provinces" />
            <Metric label="Đối tác" value={numberFormat.format(new Set(report.branches.map((row) => row.partnerId).filter(Boolean)).size)} caption="Có trạm trong kết quả" icon={Building2} testId="dashboard-kpi-partners" />
            <Metric label="Trạm rửa" value={numberFormat.format(report.branches.length)} caption="Trong phạm vi lọc" icon={Waves} testId="dashboard-kpi-sites" />
          </section>

          {report.branches.length === 0 && report.summary.completedWashes === 0
            ? <Panel className="mb-5"><QueryState loading={false} onRetry={() => void reportQuery.refetch()} empty emptyTitle="Không có dữ liệu với kỳ và bộ lọc này" /></Panel>
            : <section className="grid gap-4 lg:grid-cols-2">
              <TrendBars data={report.trend} metric="revenue" />
              <TrendBars data={report.trend} metric="washes" />
              <BarList title="Lượt rửa theo mô hình" rows={report.byMode.map((item) => ({ label: dimensionLabel(item.mode), value: item.washes, detail: currency(item.revenue) }))} valueLabel="lượt rửa" testId="analytics-by-model" />
              <BarList title="Xếp hạng đối tác" rows={partnerRanking.map((item) => ({ label: item.name, value: item.revenue, detail: `${numberFormat.format(item.washes)} lượt rửa` }))} valueLabel="doanh thu" formatValue={currency} testId="analytics-partner-ranking" />
              <BarList title="Xếp hạng trạm rửa" rows={(report.branches ?? []).slice(0, 8).map((item) => ({ label: item.branchName, value: item.revenue, detail: `${item.partnerName ?? "Chưa gắn đối tác"} · ${numberFormat.format(item.washes)} lượt` }))} valueLabel="doanh thu" formatValue={currency} testId="analytics-site-ranking" />
              <BarList title="Doanh thu theo tỉnh/thành" rows={provinceRanking} valueLabel="doanh thu" formatValue={currency} testId="analytics-province-ranking" />
              <BarList title="Phân bổ theo loại xe" rows={report.byVehicleType.map((item) => ({ label: dimensionLabel(item.type), value: item.washes, detail: `${numberFormat.format(item.uniqueVehicles)} xe · ${currency(item.revenue)}` }))} valueLabel="lượt rửa" testId="analytics-vehicle-mix" />
              <BarList title="Phân bổ theo nhóm khách" rows={report.byCustomerType.map((item) => ({ label: dimensionLabel(item.type), value: item.washes, detail: `${numberFormat.format(item.uniqueCustomers)} khách · ${currency(item.revenue)}` }))} valueLabel="lượt rửa" testId="analytics-customer-mix" />
              <Panel className="p-5" data-testid="analytics-retention">
                <h2 className="text-sm font-semibold text-[#334c4c]">Khách quay lại</h2>
                <p className="mt-4 font-mono text-3xl font-semibold tracking-[-.05em] text-[#2c5650]">{report.summary.repeatCustomerRate.toLocaleString("vi-VN")}%</p>
                <p className="mt-2 text-xs leading-5 text-[#7b8e8c]">{numberFormat.format(report.summary.repeatCustomers)} / {numberFormat.format(report.summary.uniqueCustomers)} khách có từ hai lượt rửa hoàn tất trong kỳ.</p>
              </Panel>
            </section>}
        </> : <Panel className="px-5 py-8 text-center text-sm text-[#718381]">Không thể đọc báo cáo mạng lưới.</Panel>}
  </Module>;
}
