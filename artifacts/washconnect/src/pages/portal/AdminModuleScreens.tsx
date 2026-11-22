import { useMemo, useState } from "react";
import {
  Activity, ArrowUpRight, BarChart3, Building2, CarFront, CheckCircle2,
  Clock3, MapPin, UsersRound, Waves, WashingMachine,
} from "lucide-react";
import { Module, Panel } from "@/components/portal/PortalPrimitives";

function SampleNotice() {
  return <div className="mb-5 flex items-start gap-3 rounded-xl border border-[#dbcda9] bg-[#fbf5e7] px-4 py-3.5 text-[#695a39]" role="status" data-testid="sample-data-notice">
    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#c5ae72] font-mono text-[10px] font-bold">i</span>
    <div><p className="text-xs font-bold tracking-wide">Bản xem trước · dữ liệu mẫu, không kết nối dữ liệu</p><p className="mt-1 text-[11px] leading-5 text-[#81724f]">Mọi hồ sơ và chỉ số đều hư cấu. Bộ lọc, lựa chọn và drill-down chỉ thay đổi giao diện cục bộ; không có dữ liệu trực tiếp.</p></div>
  </div>;
}

function ScreenHeading({ group, title, description }: { group: string; title: string; description: string }) {
  return <header className="mb-5 rounded-2xl border border-[#cfe0d8] bg-[#e8f2ed] px-5 py-5 sm:px-7 sm:py-6">
    <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#488078]">{group} / local preview</p>
    <h1 className="mt-2 text-[clamp(1.8rem,4vw,2.65rem)] font-semibold leading-tight tracking-[-.05em] text-[#20383a]" data-testid="text-module-preview-title">{title}</h1>
    <p className="mt-2 max-w-3xl text-sm leading-6 text-[#657c77]">{description}</p>
  </header>;
}

function MetricCard({ label, value, caption, icon: Icon, testId }: { label: string; value: string; caption: string; icon: typeof Activity; testId: string }) {
  return <Panel className="relative overflow-hidden p-4" data-testid={testId}>
    <div className="absolute -right-3 -top-4 h-16 w-16 rounded-full bg-[#edf5f0]" />
    <div className="relative flex items-start justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-[.1em] text-[#7b8d87]">{label}</span><Icon className="h-4 w-4 shrink-0 text-[#43877a]" /></div>
    <p className="relative mt-3 font-mono text-xl font-semibold tracking-[-.04em] text-[#294447]">{value}</p>
    <p className="relative mt-1 text-[10px] text-[#8a9993]">{caption}</p>
  </Panel>;
}

function BarStrip({ title, values, color = "#62a892", suffix = "" }: { title: string; values: Array<{ label: string; value: number }>; color?: string; suffix?: string }) {
  const max = Math.max(...values.map((item) => item.value), 1);
  return <div className="rounded-xl border border-[#e0eae5] bg-white p-4 sm:p-5">
    <div className="mb-4 flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-[#334c4c]">{title}</h3><span className="rounded-full bg-[#edf6f0] px-2 py-1 text-[9px] font-bold text-[#4d7b6d]">MẪU</span></div>
    <div className="flex h-36 items-end gap-2 border-b border-l border-[#e5ede8] px-2 pb-2">
      {values.map((item) => <div key={item.label} className="group flex h-full min-w-0 flex-1 flex-col justify-end" title={`${item.label}: ${item.value}${suffix}`} data-testid={`bar-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${item.label}`}>
        <span className="mb-1 hidden text-center font-mono text-[8px] text-[#728680] group-hover:block">{item.value}{suffix}</span>
        <div className="min-h-1 w-full rounded-t-sm transition-opacity group-hover:opacity-75" style={{ height: `${Math.max(5, item.value / max * 100)}%`, backgroundColor: color }} />
      </div>)}
    </div>
    <div className="mt-2 flex justify-between gap-1 text-[9px] text-[#879691]">{values.map((item) => <span key={item.label} className="min-w-0 truncate text-center">{item.label}</span>)}</div>
  </div>;
}

type DashboardRecord = {
  province: string; partner: string; site: string; model: string; vehicle: string; customerType: string;
  revenue: number; orders: number; customers: number; ageDays: number;
};

const dashboardRecords: DashboardRecord[] = [
  { province: "TP. Hồ Chí Minh", partner: "An Phúc Mobility", site: "Thảo Điền", model: "Rửa thủ công", vehicle: "Ô tô", customerType: "Cá nhân", revenue: 128450000, orders: 642, customers: 284, ageDays: 3 },
  { province: "TP. Hồ Chí Minh", partner: "An Phúc Mobility", site: "Nguyễn Văn Linh", model: "Rửa tự động", vehicle: "Xe máy", customerType: "Cá nhân", revenue: 82460000, orders: 518, customers: 211, ageDays: 8 },
  { province: "Cần Thơ", partner: "Mekong Auto Care", site: "Ninh Kiều", model: "Rửa thủ công", vehicle: "Ô tô", customerType: "Doanh nghiệp", revenue: 96750000, orders: 421, customers: 186, ageDays: 12 },
  { province: "Đà Nẵng", partner: "Bờ Biển Service", site: "Hải Châu", model: "Chăm sóc chi tiết", vehicle: "Ô tô", customerType: "Cá nhân", revenue: 74280000, orders: 364, customers: 152, ageDays: 18 },
  { province: "Lâm Đồng", partner: "Cao Nguyên Wash", site: "Đà Lạt", model: "Rửa thủ công", vehicle: "Xe máy", customerType: "Cá nhân", revenue: 53490000, orders: 296, customers: 143, ageDays: 24 },
  { province: "Hà Nội", partner: "Thành Đô Car Care", site: "Cầu Giấy", model: "Rửa tự động", vehicle: "Xe thương mại", customerType: "Doanh nghiệp", revenue: 116280000, orders: 487, customers: 198, ageDays: 28 },
];

const dashboardFilters = [
  { key: "period", label: "Period", options: ["30 ngày qua", "7 ngày qua", "Quý hiện tại", "Năm hiện tại"] },
  { key: "province", label: "Province", options: ["Tất cả tỉnh/thành", ...dashboardRecords.map((row) => row.province)] },
  { key: "partner", label: "Partner", options: ["Tất cả Partner", ...dashboardRecords.map((row) => row.partner)] },
  { key: "site", label: "Wash Site", options: ["Tất cả trạm", ...dashboardRecords.map((row) => row.site)] },
  { key: "model", label: "Service Model", options: ["Tất cả mô hình", ...dashboardRecords.map((row) => row.model)] },
  { key: "vehicle", label: "Vehicle Type", options: ["Tất cả loại xe", ...dashboardRecords.map((row) => row.vehicle)] },
  { key: "customerType", label: "Customer Type", options: ["Tất cả loại khách", ...dashboardRecords.map((row) => row.customerType)] },
] as const;

export function DashboardAnalyticsPreview() {
  const [filters, setFilters] = useState<Record<string, string>>({
    period: dashboardFilters[0].options[0], province: dashboardFilters[1].options[0],
    partner: dashboardFilters[2].options[0], site: dashboardFilters[3].options[0],
    model: dashboardFilters[4].options[0], vehicle: dashboardFilters[5].options[0],
    customerType: dashboardFilters[6].options[0],
  });
  const [selectedDrill, setSelectedDrill] = useState("");
  const filtered = useMemo(() => dashboardRecords.filter((row) =>
    (filters.period !== "7 ngày qua" || row.ageDays <= 7) &&
    (filters.province === "Tất cả tỉnh/thành" || row.province === filters.province) &&
    (filters.partner === "Tất cả Partner" || row.partner === filters.partner) &&
    (filters.site === "Tất cả trạm" || row.site === filters.site) &&
    (filters.model === "Tất cả mô hình" || row.model === filters.model) &&
    (filters.vehicle === "Tất cả loại xe" || row.vehicle === filters.vehicle) &&
    (filters.customerType === "Tất cả loại khách" || row.customerType === filters.customerType),
  ), [filters]);
  const orderTotal = filtered.reduce((sum, row) => sum + row.orders, 0);
  const revenueTotal = filtered.reduce((sum, row) => sum + row.revenue, 0);
  const activePartners = new Set(filtered.map((row) => row.partner)).size;
  const activeSites = filtered.length;
  const totalCustomers = filtered.reduce((sum, row) => sum + row.customers, 0);
  const kpis = [
    ["Total Partners", String(new Set(dashboardRecords.map((row) => row.partner)).size), "Partner trong bộ mẫu", Building2],
    ["Active Partners", String(activePartners), "Theo bộ lọc cục bộ", CheckCircle2],
    ["Total Wash Sites", String(dashboardRecords.length), "Site fixture", MapPin],
    ["Active Wash Sites", String(activeSites), "Site trong phạm vi lọc", Activity],
    ["Total Customers", totalCustomers.toLocaleString("vi-VN"), "Khách hàng mẫu", UsersRound],
    ["Total Vehicles", "1,482", "Phương tiện giả lập", CarFront],
    ["Total Wash Orders", orderTotal.toLocaleString("vi-VN"), "Lượt rửa trong mẫu", WashingMachine],
    ["Total Revenue", `${new Intl.NumberFormat("vi-VN").format(revenueTotal)} ₫`, "Giá trị mẫu · không phải doanh thu thực", BarChart3],
    ["Average Ticket", `${new Intl.NumberFormat("vi-VN").format(orderTotal ? Math.round(revenueTotal / orderTotal) : 0)} ₫`, "Trung bình trên fixture đang lọc", BarChart3],
    ["Active Programs", "07", "Chương trình minh họa", Waves],
  ] as const;
  const partnerRanking = [
    ["An Phúc Mobility", "1,160", "210,910,000 ₫"],
    ["Thành Đô Car Care", "487", "116,280,000 ₫"],
    ["Mekong Auto Care", "421", "96,750,000 ₫"],
  ];
  const siteRanking = filtered.slice().sort((a, b) => b.orders - a.orders).slice(0, 4);
  const serviceMix = [{ name: "Rửa thủ công", value: 46 }, { name: "Tự động", value: 31 }, { name: "Chăm sóc chi tiết", value: 23 }];

  return <Module>
    <SampleNotice />
    <ScreenHeading group="Dashboard" title="Platform analytics preview" description="Toàn cảnh mẫu với bộ lọc điều khiển cục bộ. Các biểu đồ không phản ánh số liệu vận hành thật." />
    <Panel className="mb-5 p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#4a857b]">Local filters</p><h2 className="mt-1 text-sm font-semibold text-[#334c4c]">Bộ lọc Dashboard</h2></div><span className="rounded-full bg-[#edf6f0] px-2.5 py-1 font-mono text-[10px] text-[#4d7b6d]" data-testid="dashboard-filter-result-count">{filtered.length} / {dashboardRecords.length} hồ sơ mẫu</span></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {dashboardFilters.map((filter) => <label key={filter.key} className="space-y-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#718481]">{filter.label}<select value={filters[filter.key]} onChange={(event) => setFilters((current) => ({ ...current, [filter.key]: event.target.value }))} className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#3f5b57]" data-testid={`dashboard-filter-${filter.key}`}>{[...new Set(filter.options)].map((option) => <option key={option}>{option}</option>)}</select></label>)}
      </div>
      <p className="mt-3 text-[10px] leading-5 text-[#84938e]">Khoảng thời gian: {filters.period}. Bộ lọc chỉ chạy trên sáu bản ghi giả lập trong trình duyệt.</p>
    </Panel>
    <section className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" aria-label="10 platform KPIs" data-testid="dashboard-kpi-grid">
      {kpis.map(([label, value, caption, icon]) => <MetricCard key={label} label={label} value={value} caption={caption} icon={icon} testId={`dashboard-kpi-${label.toLowerCase().replaceAll(" ", "-")}`} />)}
    </section>
    <section className="grid gap-4 lg:grid-cols-2">
      <BarStrip title="Revenue Trend" values={[{ label: "T2", value: 34 }, { label: "T3", value: 49 }, { label: "T4", value: 42 }, { label: "T5", value: 66 }, { label: "T6", value: 73 }, { label: "T7", value: 91 }, { label: "CN", value: 58 }]} suffix="M" />
      <BarStrip title="Wash Volume" values={[{ label: "W1", value: 302 }, { label: "W2", value: 348 }, { label: "W3", value: 286 }, { label: "W4", value: 421 }, { label: "W5", value: 384 }, { label: "W6", value: 447 }, { label: "W7", value: 398 }]} color="#7d9daf" />
      <RankingPanel title="Partner Performance Ranking" rows={partnerRanking.map((row, index) => ({ rank: index + 1, name: row[0], value: row[1], detail: row[2] }))} onSelect={setSelectedDrill} />
      <RankingPanel title="Wash Site Performance Ranking" rows={siteRanking.map((row, index) => ({ rank: index + 1, name: row.site, value: row.orders.toLocaleString("vi-VN"), detail: row.partner }))} onSelect={setSelectedDrill} />
      <RankingPanel title="Revenue by Province" rows={[["TP. Hồ Chí Minh", "210,910,000 ₫"], ["Hà Nội", "116,280,000 ₫"], ["Cần Thơ", "96,750,000 ₫"], ["Đà Nẵng", "74,280,000 ₫"]].map((row, index) => ({ rank: index + 1, name: row[0], value: row[1], detail: "Doanh thu mẫu" }))} onSelect={setSelectedDrill} />
      <div className="rounded-xl border border-[#e0eae5] bg-white p-4 sm:p-5"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-[#334c4c]">Service Mix</h3><span className="rounded-full bg-[#edf6f0] px-2 py-1 text-[9px] font-bold text-[#4d7b6d]">MẪU</span></div><div className="mt-4 grid grid-cols-[120px_1fr] items-center gap-4"><div className="mx-auto h-28 w-28 rounded-full" style={{ background: "conic-gradient(#39867b 0 46%, #86b39e 46% 77%, #d5ba76 77% 100%)" }}><div className="m-[22px] flex h-[72px] w-[72px] items-center justify-center rounded-full bg-white text-center font-mono text-[9px] text-[#6f827d]">SERVICE<br />MIX</div></div><div className="space-y-3">{serviceMix.map((item, index) => <div key={item.name} className="flex items-center justify-between gap-2 text-xs"><span className="flex items-center gap-2 text-[#617873]"><i className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: ["#39867b", "#86b39e", "#d5ba76"][index] }} />{item.name}</span><span className="font-mono text-[#456d66]">{item.value}%</span></div>)}</div></div></div>
      <BarStrip title="Customer Growth" values={[{ label: "T1", value: 118 }, { label: "T2", value: 142 }, { label: "T3", value: 136 }, { label: "T4", value: 168 }, { label: "T5", value: 191 }, { label: "T6", value: 224 }]} color="#78a892" />
      <div className="rounded-xl border border-[#e0eae5] bg-white p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><h3 className="text-sm font-semibold text-[#334c4c]">Vehicle Type Distribution</h3><CarFront className="h-4 w-4 text-[#49877b]" /></div><div className="space-y-4">{[["Ô tô", 58], ["Xe máy", 31], ["Xe thương mại", 11]].map(([label, value]) => <div key={label}><div className="mb-1 flex justify-between text-[11px]"><span className="text-[#627873]">{label}</span><span className="font-mono text-[#4e7069]">{value}%</span></div><div className="h-2 overflow-hidden rounded-full bg-[#edf2ee]"><div className="h-full rounded-full bg-[#6c9c8b]" style={{ width: `${value}%` }} /></div></div>)}</div></div>
      <RetentionPanel />
      <PeakHoursPanel />
      <LiveOperationsSample />
    </section>
    {selectedDrill && <div className="mt-4 rounded-xl border border-[#bcd9cb] bg-[#eff8f2] px-4 py-3 text-xs text-[#456e5e]" role="status" data-testid="dashboard-drill-selection">Đang xem phạm vi mẫu: <strong>{selectedDrill}</strong> <button type="button" className="ml-2 font-bold underline" onClick={() => setSelectedDrill("")} data-testid="button-clear-dashboard-drill">Bỏ chọn</button></div>}
  </Module>;
}

function RankingPanel({ title, rows, onSelect }: { title: string; rows: Array<{ rank: number; name: string; value: string; detail: string }>; onSelect: (value: string) => void }) {
  return <Panel className="overflow-hidden"><div className="border-b border-[#e4ece9] px-4 py-4"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-[#334c4c]">{title}</h3><span className="rounded-full bg-[#edf6f0] px-2 py-1 text-[9px] font-bold text-[#4d7b6d]">MẪU</span></div></div><div className="divide-y divide-[#edf1ef]">{rows.map((row) => <button key={`${row.rank}-${row.name}`} type="button" onClick={() => onSelect(`${title}: ${row.name}`)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#f7faf8]" data-testid={`button-dashboard-ranking-${row.rank}`}><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#edf5f0] font-mono text-[10px] font-bold text-[#4d7c70]">{String(row.rank).padStart(2, "0")}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-[#405b58]">{row.name}</span><span className="mt-1 block truncate text-[10px] text-[#84938e]">{row.detail}</span></span><span className="font-mono text-[10px] font-semibold text-[#55776f]">{row.value}</span></button>)}</div></Panel>;
}

function RetentionPanel() {
  return <Panel className="p-4 sm:p-5"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-[#334c4c]">Customer Retention</h3><UsersRound className="h-4 w-4 text-[#49877b]" /></div><div className="mt-4 flex items-end gap-3"><p className="font-mono text-3xl font-semibold tracking-[-.05em] text-[#2c5650]">61.1%</p><span className="mb-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#5b8b70]"><ArrowUpRight className="h-3 w-3" /> mẫu</span></div><div className="mt-4 grid grid-cols-3 gap-2">{[["Lần đầu", "38.9%"], ["Quay lại", "47.6%"], ["Thường xuyên", "13.5%"]].map(([label, value]) => <div key={label} className="rounded-lg bg-[#f4f8f5] p-2.5"><p className="font-mono text-xs font-semibold text-[#4d766b]">{value}</p><p className="mt-1 text-[9px] text-[#81918c]">{label}</p></div>)}</div></Panel>;
}

function PeakHoursPanel() {
  const hours = Array.from({ length: 12 }, (_, index) => ({ label: `${String(index + 7).padStart(2, "0")}:00`, value: [15, 26, 52, 73, 44, 32, 57, 86, 91, 69, 42, 24][index] }));
  return <Panel className="p-4 sm:p-5"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-[#334c4c]">Peak Hours</h3><Clock3 className="h-4 w-4 text-[#49877b]" /></div><div className="mt-4 grid grid-cols-6 gap-2 sm:grid-cols-12">{hours.map((hour) => <div key={hour.label} className="text-center" title={`${hour.label}: ${hour.value}% mẫu`}><div className="flex h-14 items-end overflow-hidden rounded-md bg-[#edf3ef]"><div className="w-full rounded-t-sm bg-[#69a58e]" style={{ height: `${hour.value}%`, opacity: .35 + hour.value / 150 }} /></div><span className="mt-1 block text-[8px] text-[#84938e]">{hour.label.slice(0, 2)}</span></div>)}</div><p className="mt-3 text-[10px] text-[#84938e]">Mật độ hoạt động minh họa · khung 15:00–16:00 cao nhất trong fixture.</p></Panel>;
}

function LiveOperationsSample() {
  const entries = [["09:18", "Thảo Điền", "Rửa xe · khoang A", "Đang thực hiện"], ["09:24", "Ninh Kiều", "Xe chờ phân khoang", "Đang chờ"], ["09:31", "Hải Châu", "Rửa nhanh · khoang B", "Đang thực hiện"]];
  return <Panel className="overflow-hidden lg:col-span-2"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4ece9] px-4 py-4 sm:px-5"><div><h3 className="text-sm font-semibold text-[#334c4c]">Real-time Operations</h3><p className="mt-1 text-[10px] text-[#81918c]">Danh sách mô phỏng, không phải luồng sự kiện trực tiếp.</p></div><span className="inline-flex items-center gap-1.5 rounded-full border border-[#e2d3ad] bg-[#fbf5e7] px-2.5 py-1 text-[9px] font-bold text-[#8c713d]" data-testid="dashboard-operations-sample-tag"><span className="h-1.5 w-1.5 rounded-full bg-[#b6904b]" /> SAMPLE · KHÔNG LIVE</span></div><div className="divide-y divide-[#edf1ef] sm:grid sm:grid-cols-3 sm:divide-y-0">{entries.map(([time, site, label, status], index) => <div key={time} className={`flex items-center gap-3 px-4 py-3 sm:px-5 ${index ? "sm:border-l sm:border-[#edf1ef]" : ""}`} data-testid={`dashboard-operation-sample-${index}`}><span className="font-mono text-[10px] text-[#7e918a]">{time}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-[#4a625e]">{site}</span><span className="mt-1 block truncate text-[10px] text-[#83938e]">{label}</span></span><span className="rounded-full bg-[#eaf4ee] px-2 py-1 text-[9px] font-semibold text-[#4c7b67]">{status}</span></div>)}</div></Panel>;
}

const provinceTabs = ["Overview", "Partners", "Wash Sites", "Customers", "Vehicles", "Service History", "Revenue", "Analytics", "Map"] as const;

export function Province360Preview() {
  const [tab, setTab] = useState<(typeof provinceTabs)[number]>("Overview");
  const [selected, setSelected] = useState("An Phúc Mobility");
  const [search, setSearch] = useState("");
  const names: Record<(typeof provinceTabs)[number], string[]> = {
    Overview: ["TP. Hồ Chí Minh", "Miền Nam", "Tổng quan địa bàn"],
    Partners: ["An Phúc Mobility", "Mekong Auto Care", "Bờ Biển Service"],
    "Wash Sites": ["Thảo Điền", "Nguyễn Văn Linh", "Tân Bình"],
    Customers: ["Nguyễn Minh Anh", "Trần Quốc Bảo", "Công ty Gió Nam"],
    Vehicles: ["51K-284.16 · Mazda CX-5", "59A-923.08 · Honda Vision", "51D-408.31 · Ford Transit"],
    "Service History": ["SV-S61842 · Rửa tiêu chuẩn", "SV-S60417 · Rửa nhanh", "SV-S58703 · Chăm sóc nội thất"],
    Revenue: ["Thảo Điền · 128.4M ₫", "Tân Bình · 82.5M ₫", "Nguyễn Văn Linh · 61.8M ₫"],
    Analytics: ["Customer retention · 61.1%", "Wash volume · 2,416", "Average ticket · 201,400 ₫"],
    Map: ["Thảo Điền · pin mẫu", "Tân Bình · pin mẫu", "Ninh Kiều · pin mẫu"],
  };
  const visibleNames = names[tab].filter((name) => name.toLocaleLowerCase("vi").includes(search.toLocaleLowerCase("vi")));
  return <Module><SampleNotice /><ScreenHeading group="Province Management" title="Province 360 · TP. Hồ Chí Minh" description="Góc nhìn địa bàn tổng hợp với 9 tab theo đặc tả. Các đối tác, khách hàng và chỉ số đều là fixture." />
    <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">{[["Partners", "12"], ["Wash sites", "38"], ["Customers", "4,280"], ["Wash orders", "18,642"]].map(([label, value], index) => <MetricCard key={label} label={label} value={value} caption="Giá trị mẫu" icon={[Building2, MapPin, UsersRound, WashingMachine][index]} testId={`province360-metric-${index}`} />)}</section>
    <Panel className="overflow-hidden">
      <nav className="flex gap-1 overflow-x-auto border-b border-[#e4ece9] bg-[#f8fbf9] p-2" role="tablist" aria-label="Province 360 tabs" data-testid="province360-tabs">{provinceTabs.map((item) => <button type="button" key={item} role="tab" aria-selected={tab === item} onClick={() => { setTab(item); setSelected(""); }} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${tab === item ? "bg-[#176c70] text-white" : "text-[#6e827c] hover:bg-white"}`} data-testid={`tab-province360-${item.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>{item}</button>)}</nav>
      {tab === "Map" ? <div className="relative min-h-[340px] overflow-hidden bg-[#e9f0eb] p-5" data-testid="province360-map"><div className="absolute inset-0 opacity-70" style={{ backgroundImage: "linear-gradient(24deg, transparent 48%, #d0ddd2 49%, #d0ddd2 50%, transparent 51%), linear-gradient(112deg, transparent 48%, #d0ddd2 49%, #d0ddd2 50%, transparent 51%)", backgroundSize: "170px 135px" }} />{names.Map.map((name, index) => <button key={name} type="button" onClick={() => setSelected(name)} className="absolute z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#176c70] text-white shadow" style={{ left: `${18 + index * 24}%`, top: `${24 + index * 17}%` }} aria-label={`Chọn pin ${name}`} data-testid={`button-province360-map-pin-${index}`}><MapPin className="h-4 w-4" /></button>)}{selected && <div className="absolute right-4 top-4 z-10 max-w-[min(18rem,calc(100%-2rem))] rounded-xl border border-[#dce7e2] bg-white/95 p-3 shadow-sm" data-testid="province360-map-selection"><p className="text-[9px] font-bold uppercase tracking-wide text-[#54847a]">Pin mẫu đã chọn</p><p className="mt-1 text-xs font-semibold text-[#405b58]">{selected}</p><p className="mt-1 text-[9px] text-[#879590]">Vị trí minh họa, không có tọa độ thật.</p></div>}<p className="absolute bottom-4 left-4 rounded-lg bg-white/90 px-3 py-2 text-[10px] text-[#627871]">Bản đồ minh họa · không có tọa độ thực</p></div> : <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_300px] sm:p-5">
        <div><div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#4a857b]">{tab}</p><h2 className="mt-1 text-base font-semibold text-[#334c4c]">{tab === "Overview" ? "Tổng quan địa bàn" : `Danh sách mẫu · ${tab}`}</h2></div><input value={search} onChange={(event) => setSearch(event.target.value)} className="h-10 rounded-lg border border-[#d5e1de] bg-white px-3 text-sm outline-none focus:border-[#6daaa4] sm:max-w-xs" placeholder={`Tìm ${tab.toLocaleLowerCase("vi")} mẫu`} aria-label={`Tìm ${tab}`} data-testid="input-province360-search" /></div>
          {tab === "Analytics" ? <div className="grid gap-3 sm:grid-cols-2">{["Revenue trend", "Wash volume", "Partner ranking", "Site performance", "Customer retention", "Service mix"].map((label, index) => <button key={label} type="button" onClick={() => setSelected(label)} className="rounded-xl border border-[#e2ebe7] p-4 text-left hover:bg-[#f7faf8]" data-testid={`button-province360-analytics-${index}`}><span className="text-xs font-semibold text-[#405b58]">{label}</span><span className="mt-3 block font-mono text-lg font-semibold text-[#438176]">{["+8.4%", "2,416", "#03", "38 sites", "61.1%", "4 nhóm"][index]}</span><span className="mt-1 block text-[10px] text-[#879590]">Chỉ số minh họa</span></button>)}</div> : <div className="divide-y divide-[#edf1ef] rounded-xl border border-[#e6ede9]">{visibleNames.map((name, index) => <button key={name} type="button" onClick={() => setSelected(name)} className={`flex w-full items-center gap-3 px-4 py-3.5 text-left ${selected === name ? "bg-[#eff7f2]" : "hover:bg-[#f8fbf9]"}`} data-testid={`button-province360-record-${index}`}><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#eaf3ee] text-[#4c8175]"><MapPin className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-[#405b58]">{name}</span><span className="mt-1 block text-[10px] text-[#879590]">{tab === "Overview" ? "Địa bàn mẫu · 12 đối tác · 38 trạm" : "Bản ghi hư cấu · chỉ để xem giao diện"}</span></span><span className="font-mono text-[10px] text-[#8a9993]">{String(128 - index * 17).padStart(2, "0")}</span></button>)}</div>}
          {!visibleNames.length && tab !== "Analytics" && <p className="py-8 text-center text-xs text-[#83938f]" data-testid="province360-empty">Không tìm thấy bản ghi mẫu.</p>}
        </div>
        <aside className="rounded-xl border border-[#e2ebe7] bg-[#f8fbf9] p-4" data-testid="province360-drilldown"><p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#4a857b]">Selected detail</p><h3 className="mt-2 text-sm font-semibold text-[#334c4c]">{selected || "Chọn một bản ghi"}</h3><p className="mt-2 text-xs leading-5 text-[#788b84]">Mọi nội dung trên Province 360 là fixture cho mục đích thiết kế. Drill-down chỉ đổi bản ghi đang chọn.</p><div className="mt-4 space-y-2 text-[10px] text-[#71847e]"><p className="flex justify-between gap-2"><span>Province</span><b className="text-[#456a63]">TP. Hồ Chí Minh</b></p><p className="flex justify-between gap-2"><span>Record ID</span><b className="font-mono text-[#456a63]">PV-S01</b></p><p className="flex justify-between gap-2"><span>Status</span><b className="text-[#456a63]">Mẫu minh họa</b></p></div></aside>
      </div>}
    </Panel>
  </Module>;
}

const partnerPerformanceMetrics = [
  ["Tổng số trạm", "08"], ["Số trạm hoạt động", "07"], ["Tổng khách hàng", "4,280"], ["Tổng phương tiện", "5,612"],
  ["Tổng lượt rửa", "18,642"], ["Tổng doanh thu", "3.84 tỷ ₫"], ["Doanh thu trung bình / trạm", "480 triệu ₫"],
  ["Lượt rửa trung bình / trạm", "2,330"], ["Average Ticket", "206,000 ₫"], ["Khách hàng mới", "624"],
  ["Khách quay lại", "2,614"], ["Tỷ lệ khách quay lại", "61.1%"], ["Dịch vụ bán nhiều nhất", "Rửa tiêu chuẩn"],
  ["Hiệu suất theo từng trạm", "08 site"], ["Xếp hạng Partner", "#03 / 24"],
];

const partnerSites = [
  { name: "Thảo Điền", province: "TP. Hồ Chí Minh", orders: "3,820", revenue: "812 triệu ₫", customers: "1,120", vehicles: "1,408" },
  { name: "Nguyễn Văn Linh", province: "TP. Hồ Chí Minh", orders: "2,918", revenue: "604 triệu ₫", customers: "842", vehicles: "1,006" },
  { name: "Ninh Kiều", province: "Cần Thơ", orders: "2,475", revenue: "486 triệu ₫", customers: "674", vehicles: "812" },
  { name: "Hải Châu", province: "Đà Nẵng", orders: "2,216", revenue: "438 triệu ₫", customers: "512", vehicles: "688" },
];

export function PartnerPerformancePreview() {
  const [selectedSite, setSelectedSite] = useState(partnerSites[0].name);
  const [detailTab, setDetailTab] = useState("Tổng quan");
  const selected = partnerSites.find((site) => site.name === selectedSite) ?? partnerSites[0];
  return <Module><SampleNotice /><ScreenHeading group="Partner Management" title="Partner Performance · An Phúc Mobility" description="Hiệu suất đối tác theo khách hàng, phương tiện, dịch vụ, doanh thu và từng trạm. Dữ liệu chỉ là fixture." />
    <section className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" data-testid="partner-performance-metrics">{partnerPerformanceMetrics.map(([label, value], index) => <MetricCard key={label} label={label} value={value} caption="Chỉ số hư cấu" icon={[Building2, Activity, UsersRound, CarFront, WashingMachine][index % 5]} testId={`partner-performance-metric-${index}`} />)}</section>
    <Panel className="overflow-hidden">
      <nav className="flex gap-1 overflow-x-auto border-b border-[#e4ece9] bg-[#f8fbf9] p-2" role="tablist" aria-label="Phân tích Partner" data-testid="partner-performance-tabs">{["Tổng quan", "Trạm", "Khách hàng", "Phương tiện", "Dịch vụ", "Doanh thu"].map((item) => <button type="button" key={item} role="tab" aria-selected={detailTab === item} onClick={() => setDetailTab(item)} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${detailTab === item ? "bg-[#176c70] text-white" : "text-[#6e827c] hover:bg-white"}`} data-testid={`tab-partner-performance-${item.toLowerCase()}`}>{item}</button>)}</nav>
      <div className="grid gap-4 p-4 lg:grid-cols-[1.2fr_.8fr] sm:p-5">
        <div><div className="mb-4"><h2 className="text-base font-semibold text-[#334c4c]">{detailTab === "Tổng quan" ? "Site performance ranking" : `${detailTab} · partner`}</h2><p className="mt-1 text-[11px] text-[#81918c]">Chọn trạm để mở phân tích sâu hơn trong bộ dữ liệu mẫu.</p></div>
          <div className="overflow-x-auto rounded-xl border border-[#e2ebe7]"><table className="w-full min-w-[650px] text-left"><thead><tr className="bg-[#f2f7f5] text-[9px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Wash site</th><th className="px-4 py-3">Province</th><th className="px-4 py-3 text-right">Wash orders</th><th className="px-4 py-3 text-right">Revenue</th><th className="px-4 py-3 text-right">Customers</th><th className="px-4 py-3 text-right">Vehicles</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{partnerSites.map((site, index) => <tr key={site.name} className={selectedSite === site.name ? "bg-[#eff7f2]" : ""}><td className="px-4 py-3"><button type="button" onClick={() => setSelectedSite(site.name)} className="text-left text-xs font-semibold text-[#3f5a56]" data-testid={`button-partner-site-${index}`}>{site.name}</button><span className="mt-1 block text-[9px] text-[#84938e]">Rank #{index + 1} · sample</span></td><td className="px-4 py-3 text-xs text-[#617873]">{site.province}</td><td className="px-4 py-3 text-right font-mono text-xs">{site.orders}</td><td className="px-4 py-3 text-right font-mono text-xs">{site.revenue}</td><td className="px-4 py-3 text-right font-mono text-xs">{site.customers}</td><td className="px-4 py-3 text-right font-mono text-xs">{site.vehicles}</td></tr>)}</tbody></table></div>
        </div>
        <aside className="rounded-xl border border-[#e0eae5] bg-[#f8fbf8] p-4" data-testid="partner-performance-selected-site"><p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#4a857b]">Drill-down · {detailTab}</p><h3 className="mt-1 text-base font-semibold text-[#334c4c]">{selected.name}</h3><p className="mt-1 text-xs text-[#81918c]">{selected.province} · An Phúc Mobility</p><div className="mt-4 grid grid-cols-2 gap-2">{[["Orders", selected.orders], ["Revenue", selected.revenue], ["Customers", selected.customers], ["Vehicles", selected.vehicles]].map(([label, value]) => <div key={label} className="rounded-lg border border-[#e1ebe6] bg-white p-3"><p className="text-[9px] uppercase tracking-wide text-[#84938e]">{label}</p><p className="mt-1 font-mono text-xs font-semibold text-[#47786d]">{value}</p></div>)}</div><p className="mt-4 text-[10px] leading-5 text-[#7b8d87]">{detailTab === "Khách hàng" ? "Khách mới: 96 · khách quay lại: 418 · tần suất trung bình: 2.7 lượt." : detailTab === "Phương tiện" ? "Xe mới: 128 · xe đã rửa: 812 · doanh thu trung bình / xe: 473,900 ₫." : detailTab === "Dịch vụ" ? "Dịch vụ bán nhiều nhất: Rửa tiêu chuẩn · tỷ trọng mẫu 46%." : detailTab === "Doanh thu" ? "Xu hướng doanh thu, average ticket và doanh thu theo từng site là fixture." : "Xếp hạng và các giá trị được dựng để trình diễn cấu trúc báo cáo, không phản ánh kết quả kinh doanh thực."}</p></aside>
      </div>
    </Panel>
  </Module>;
}

const site360Tabs = ["Overview", "Site Information", "Map", "Partner", "Service Models", "Services", "Pricing", "Bays & Equipment", "Staff", "Operations", "Bookings", "Wash Orders", "Queue", "Customers", "Vehicles", "Service History", "Revenue", "Performance", "Activity Log"] as const;
type Site360Tab = (typeof site360Tabs)[number];
type SiteRecord = { name: string; detail: string; status: string; value: string };
const siteRecords: Partial<Record<Site360Tab, SiteRecord[]>> = {
  Partner: [{ name: "An Phúc Mobility", detail: "Partner · mã PT-S01", status: "Đang hoạt động", value: "Partner admin: Võ Thu Hà" }],
  "Service Models": [{ name: "Rửa thủ công", detail: "Mô hình trung tâm · v2.4", status: "Được phép", value: "Thời lượng mẫu 28 phút" }, { name: "Rửa tự động", detail: "Mô hình trung tâm · v1.8", status: "Được phép", value: "Thời lượng mẫu 16 phút" }],
  Services: [{ name: "Rửa xe tiêu chuẩn", detail: "SV-STD · gói cơ bản", status: "Đang cung cấp", value: "120,000 ₫" }, { name: "Vệ sinh nội thất", detail: "SV-INT · add-on", status: "Đang cung cấp", value: "260,000 ₫" }],
  Pricing: [{ name: "Giá mặc định · Rửa tiêu chuẩn", detail: "Platform → Partner → Site", status: "Mẫu", value: "120,000 ₫" }, { name: "Giá site · Chăm sóc chi tiết", detail: "Hiệu lực mẫu đến 31/12", status: "Chờ xem xét", value: "350,000 ₫" }],
  "Bays & Equipment": [{ name: "Khoang A · Thủ công", detail: "Làn 01 · Thiết bị W-204", status: "Đang hoạt động", value: "1 thiết bị" }, { name: "Khoang B · Tự động", detail: "Làn 02 · Thiết bị W-218", status: "Bảo trì", value: "1 thiết bị" }],
  Staff: [{ name: "Võ Thu Hà", detail: "Quản lý địa điểm · Staff sample", status: "Đang trực", value: "Ca sáng" }, { name: "Lê Minh Khoa", detail: "Kỹ thuật viên · Staff sample", status: "Đang trực", value: "Khoang A" }],
  Operations: [{ name: "Vehicle Arrival", detail: "Tiếp nhận xe", status: "Bước 01", value: "3 phút" }, { name: "Quality Control", detail: "Kiểm tra chất lượng", status: "Bước 06", value: "4 phút" }],
  Bookings: [{ name: "BK-S284 · 51K-284.16", detail: "Hôm nay · 10:30", status: "Đã xác nhận", value: "Rửa tiêu chuẩn" }],
  "Wash Orders": [{ name: "WO-S61842 · 51K-284.16", detail: "Khách Nguyễn Minh Anh · 09:42", status: "Hoàn tất", value: "120,000 ₫" }],
  Queue: [{ name: "Q-S02 · 65A-517.42", detail: "Khoang B · khách mẫu", status: "Đang chờ", value: "8 phút" }, { name: "Q-S03 · 51D-408.31", detail: "Đã nhận xe · khách mẫu", status: "Chờ phân khoang", value: "4 phút" }],
  Customers: [{ name: "Nguyễn Minh Anh", detail: "KH-S481 · khách mẫu", status: "Hoạt động", value: "08 lượt" }, { name: "Trần Quốc Bảo", detail: "KH-S492 · khách mẫu", status: "Hoạt động", value: "05 lượt" }],
  Vehicles: [{ name: "51K-284.16 · Mazda CX-5", detail: "VH-S014 · xe mẫu", status: "Đã xác minh", value: "08 lượt" }, { name: "65A-517.42 · Toyota Corolla Cross", detail: "VH-S018 · xe mẫu", status: "Đã xác minh", value: "05 lượt" }],
  "Service History": [{ name: "SV-S61842 · Rửa xe tiêu chuẩn", detail: "18/06/2025 · khách mẫu", status: "Hoàn tất", value: "120,000 ₫" }, { name: "SV-S58703 · Vệ sinh nội thất", detail: "21/05/2025 · khách mẫu", status: "Hoàn tất", value: "260,000 ₫" }],
  Revenue: [{ name: "Tháng 06 · sample", detail: "Đơn hoàn tất ước lệ", status: "Fixture", value: "128,450,000 ₫" }, { name: "Tháng 05 · sample", detail: "Đơn hoàn tất ước lệ", status: "Fixture", value: "116,820,000 ₫" }],
  Performance: [{ name: "Average ticket", detail: "Giá trị trung bình / đơn", status: "Mẫu", value: "201,400 ₫" }, { name: "Khách quay lại", detail: "Customer retention", status: "Mẫu", value: "61.1%" }],
  "Activity Log": [{ name: "Cập nhật giờ hoạt động", detail: "Võ Thu Hà · 18/06/2025 09:42", status: "Thành công", value: "ACT-S208" }, { name: "Gán mô hình rửa", detail: "Lê Minh Khoa · 17/06/2025 14:13", status: "Thành công", value: "ACT-S194" }],
};

export function WashSite360Preview() {
  const [tab, setTab] = useState<Site360Tab>("Overview");
  const [selectedId, setSelectedId] = useState("");
  const records = siteRecords[tab] ?? [];
  const selected = records.find((record) => record.name === selectedId) ?? records[0];
  return <Module><SampleNotice /><ScreenHeading group="Wash Site Management" title="Wash Site 360 · Thảo Điền" description="Hồ sơ trạm mẫu gồm thông tin vị trí, dịch vụ, vận hành, khách hàng, xe và hiệu suất. Các thông tin nhạy cảm/định danh đều là fixture." />
    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["Site ID", "SITE-S014"], ["Site Name", "WashConnect Thảo Điền"], ["Partner", "An Phúc Mobility"], ["Province", "TP. Hồ Chí Minh"]].map(([label, value], index) => <div key={label} className="rounded-xl border border-[#dce7e5] bg-[#fffefa] p-4" data-testid={`site360-identity-${index}`}><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#84938f]">{label}</p><p className="mt-2 break-words text-sm font-semibold text-[#415f5d]">{value}</p></div>)}</div>
    <Panel className="overflow-hidden">
      <nav className="flex gap-1 overflow-x-auto border-b border-[#e4ece9] bg-[#f8fbf9] p-2" role="tablist" aria-label="Wash Site 360 tabs" data-testid="site360-tabs">{site360Tabs.map((item) => <button type="button" key={item} role="tab" aria-selected={tab === item} onClick={() => { setTab(item); setSelectedId(""); }} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${tab === item ? "bg-[#176c70] text-white" : "text-[#6e827c] hover:bg-white"}`} data-testid={`tab-site360-${item.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>{item}</button>)}</nav>
      {tab === "Overview" ? <div className="grid gap-4 p-4 lg:grid-cols-[1.1fr_.9fr] sm:p-5"><div className="grid grid-cols-2 gap-3">{[["Bays", "04"], ["Orders in sample", "642"], ["Customers", "284"], ["Devices", "06"]].map(([label, value], index) => <MetricCard key={label} label={label} value={value} caption="Fixture hư cấu" icon={[MapPin, WashingMachine, UsersRound, Activity][index]} testId={`site360-overview-${index}`} />)}</div><div className="rounded-xl border border-[#e0eae5] bg-[#f8fbf8] p-4"><p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#4a857b]">Site status</p><h2 className="mt-2 text-lg font-semibold text-[#334c4c]">Đang hoạt động · sample</h2><p className="mt-2 text-xs leading-5 text-[#788b84]">Thứ Hai–Thứ Bảy · 07:00–21:00<br />Chủ nhật · 08:00–20:00</p><div className="mt-4 rounded-lg border border-[#e0eae5] bg-white p-3 text-[10px] leading-5 text-[#71847e]">Không phải trạng thái site live. Chi tiết và trạng thái hiển thị được dựng để minh họa bố cục.</div></div></div>
        : tab === "Site Information" ? <div className="grid gap-4 p-4 lg:grid-cols-[1fr_.8fr] sm:p-5"><div className="grid gap-3 sm:grid-cols-2">{[["Địa chỉ", "18 Nguyễn Thị Minh Khai, P. Thảo Điền, TP. Hồ Chí Minh"], ["Tỉnh / thành", "TP. Hồ Chí Minh"], ["Phường / xã", "Phường Thảo Điền · fixture"], ["Latitude", "10.8031° N"], ["Longitude", "106.7314° E"], ["Google Maps Link", "maps.example.test/site-s014"], ["Geocoding Status", "Đã kiểm tra · mẫu"], ["Location Verified", "Chưa xác minh thực"], ["Operating Area", "Cụm miền Nam · minh họa"]].map(([label, value]) => <div key={label} className="rounded-lg border border-[#e2ebe7] bg-[#fbfdfb] p-3" data-testid={`site360-field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}><p className="text-[9px] font-bold uppercase tracking-wide text-[#84938e]">{label}</p><p className="mt-1 break-words text-xs font-semibold text-[#4c6962]">{value}</p></div>)}</div><div className="rounded-xl border border-[#dfebe3] bg-[#edf4ee] p-4"><MapPin className="h-5 w-5 text-[#4c8778]" /><p className="mt-3 text-sm font-semibold text-[#3b5c54]">Vị trí địa điểm</p><p className="mt-2 text-xs leading-5 text-[#71857d]">Pin minh họa; tọa độ không dùng để chỉ đường hoặc xác minh cơ sở.</p></div></div>
          : tab === "Map" ? <div className="relative min-h-[330px] overflow-hidden bg-[#e9f0eb]" data-testid="site360-map"><div className="absolute inset-0 opacity-70" style={{ backgroundImage: "linear-gradient(24deg, transparent 48%, #d0ddd2 49%, #d0ddd2 50%, transparent 51%), linear-gradient(112deg, transparent 48%, #d0ddd2 49%, #d0ddd2 50%, transparent 51%)", backgroundSize: "170px 135px" }} /><button type="button" onClick={() => setSelectedId("SITE-S014 · WashConnect Thảo Điền")} className="absolute left-[47%] top-[39%] flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-[#176c70] text-white shadow" aria-label="Chọn pin địa điểm mẫu" data-testid="button-site360-map-pin"><MapPin className="h-5 w-5" /></button>{selectedId && <div className="absolute right-4 top-4 max-w-[min(18rem,calc(100%-2rem))] rounded-xl border border-[#dce7e2] bg-white/95 p-3 shadow-sm" data-testid="site360-map-selection"><p className="text-[9px] font-bold uppercase tracking-wide text-[#54847a]">Pin mẫu đã chọn</p><p className="mt-1 text-xs font-semibold text-[#405b58]">{selectedId}</p><p className="mt-1 text-[9px] text-[#879590]">Vị trí minh họa · chưa được xác minh.</p></div>}<p className="absolute bottom-4 left-4 rounded-lg bg-white/90 px-3 py-2 text-[10px] text-[#627871]">Bản đồ khái niệm · vị trí hư cấu</p></div>
          : <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_290px] sm:p-5"><div><div className="mb-3"><p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#4a857b]">{tab}</p><h2 className="mt-1 text-base font-semibold text-[#334c4c]">{tab} · danh mục mẫu</h2></div>{records.length ? <div className="divide-y divide-[#edf1ef] rounded-xl border border-[#e2ebe7]">{records.map((record, index) => <button type="button" key={record.name} onClick={() => setSelectedId(record.name)} className={`flex w-full items-center gap-3 p-3.5 text-left ${selected?.name === record.name ? "bg-[#eff7f2]" : "hover:bg-[#f8fbf9]"}`} data-testid={`button-site360-record-${index}`}><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eaf3ee] text-[#4c8175]"><MapPin className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-[#405b58]">{record.name}</span><span className="mt-1 block truncate text-[10px] text-[#84938e]">{record.detail}</span></span><span className="text-right"><span className="block text-[9px] font-semibold text-[#598071]">{record.status}</span><span className="mt-1 block font-mono text-[9px] text-[#7e918a]">{record.value}</span></span></button>)}</div> : <p className="rounded-xl border border-dashed border-[#d8e5de] p-8 text-center text-xs text-[#81918c]">Chưa có fixture cho mục này.</p>}</div><aside className="rounded-xl border border-[#e0eae5] bg-[#f8fbf8] p-4" data-testid="site360-detail"><p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#4a857b]">Chi tiết mẫu</p><h3 className="mt-2 text-sm font-semibold text-[#334c4c]">{selected?.name ?? "Chọn bản ghi"}</h3><p className="mt-2 text-xs leading-5 text-[#788b84]">{selected?.detail ?? "Dữ liệu của tab hiện tại chỉ dùng để xem trước giao diện."}</p>{selected && <><div className="mt-4 rounded-lg bg-white p-3"><p className="text-[9px] uppercase text-[#84938e]">Status</p><p className="mt-1 text-xs font-semibold text-[#4d786c]">{selected.status}</p></div><div className="mt-2 rounded-lg bg-white p-3"><p className="text-[9px] uppercase text-[#84938e]">Giá trị</p><p className="mt-1 font-mono text-xs font-semibold text-[#4d786c]">{selected.value}</p></div></>}</aside></div>}
    </Panel>
  </Module>;
}

