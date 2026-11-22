import { useMemo, useState } from "react";
import { Link, useParams } from "wouter";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronRight,
  Clock3,
  Droplets,
  MapPin,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Wrench,
} from "lucide-react";
import { configurationMenuGroups, getConfigurationItemByPath } from "@/lib/configurationMenu";
import { Module, PageHeading, Panel, textInputClass } from "@/components/portal/PortalPrimitives";

type WashModel = {
  code: string;
  name: string;
  category: string;
  operation: string;
  services: string[];
  duration: string;
  sites: number;
  status: "Active" | "Draft";
  requirements: string[];
  workflow: string[];
};

const washModels: WashModel[] = [
  { code: "MW", name: "Manual Wash", category: "Manual", operation: "Hand-operated", services: ["Rửa xe tiêu chuẩn", "Rửa xe cao cấp"], duration: "35 phút", sites: 84, status: "Active", requirements: ["Nhân sự rửa xe được đào tạo", "Khoang rửa thủ công", "Máy phun áp lực cao"], workflow: ["Tiếp nhận và kiểm tra xe", "Phun làm mềm bụi bẩn", "Rửa thân xe thủ công", "Làm khô và kiểm tra chất lượng", "Bàn giao xe"] },
  { code: "AW", name: "Automatic Wash", category: "Automatic", operation: "Machine-operated", services: ["Rửa xe tự động"], duration: "18 phút", sites: 32, status: "Active", requirements: ["Khoang máy rửa tự động", "Cảm biến an toàn", "Nhân sự giám sát"], workflow: ["Tiếp nhận xe", "Căn chỉnh vị trí", "Chu trình rửa máy", "Kiểm tra và bàn giao"] },
  { code: "SSW", name: "Self-Service Wash", category: "Self-Service", operation: "Customer-operated", services: ["Rửa tự phục vụ"], duration: "25 phút", sites: 21, status: "Active", requirements: ["Khoang tự phục vụ", "Bảng hướng dẫn khách hàng", "Hệ thống thanh toán tại chỗ"], workflow: ["Chọn chương trình", "Thanh toán", "Khách tự thao tác", "Kết thúc phiên"] },
  { code: "MBW", name: "Mobile Wash", category: "Mobile", operation: "Mobile service", services: ["Rửa xe lưu động", "Vệ sinh nội thất"], duration: "50 phút", sites: 14, status: "Active", requirements: ["Nhân sự lưu động", "Bộ thiết bị di động", "Khu vực đỗ xe phù hợp"], workflow: ["Xác nhận vị trí", "Kiểm tra phương tiện", "Thực hiện dịch vụ tại chỗ", "Xác nhận hoàn tất"] },
  { code: "DW", name: "Detailing Wash", category: "Detailing", operation: "Detail-focused", services: ["Vệ sinh nội thất", "Đánh bóng thân xe"], duration: "120 phút", sites: 18, status: "Active", requirements: ["Khoang chăm sóc chi tiết", "Nhân sự kỹ thuật", "Bộ dụng cụ detailing"], workflow: ["Tiếp nhận và chụp tình trạng", "Vệ sinh chi tiết", "Hoàn thiện bề mặt", "Kiểm tra cùng khách hàng"] },
  { code: "PW", name: "Premium Wash", category: "Premium", operation: "Premium service", services: ["Rửa xe cao cấp", "Phủ bảo vệ"], duration: "70 phút", sites: 26, status: "Active", requirements: ["Khoang dịch vụ cao cấp", "Nhân sự chuyên trách", "Vật tư đạt chuẩn"], workflow: ["Tư vấn gói dịch vụ", "Rửa nhiều bước", "Hoàn thiện và kiểm tra", "Bàn giao"] },
  { code: "MCW", name: "Motorcycle Wash", category: "Motorcycle", operation: "Motorcycle-focused", services: ["Rửa xe máy", "Chăm sóc xe máy"], duration: "22 phút", sites: 57, status: "Active", requirements: ["Khu vực xe máy", "Giá đỡ an toàn", "Thiết bị áp lực phù hợp"], workflow: ["Tiếp nhận xe", "Che chắn bộ phận nhạy cảm", "Rửa và làm khô", "Bàn giao"] },
  { code: "HW", name: "Hybrid Wash", category: "Hybrid", operation: "Mixed operation", services: ["Rửa xe tiêu chuẩn", "Rửa xe tự động"], duration: "30 phút", sites: 9, status: "Draft", requirements: ["Khoang linh hoạt", "Thiết bị thủ công và tự động", "Quy trình chuyển chế độ"], workflow: ["Chọn chế độ rửa", "Kiểm tra điều kiện", "Thực hiện chu trình", "Kiểm tra chất lượng"] },
];

type ModelTab = "overview" | "services" | "workflow" | "requirements" | "pricing" | "sites" | "performance" | "history";
const modelTabs: { id: ModelTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "services", label: "Services" },
  { id: "workflow", label: "Workflow" },
  { id: "requirements", label: "Requirements" },
  { id: "pricing", label: "Pricing Reference" },
  { id: "sites", label: "Assigned Sites" },
  { id: "performance", label: "Performance" },
  { id: "history", label: "History" },
];

function PrototypeNotice() {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-[#eadfb9] bg-[#fffbec] px-4 py-3 text-xs text-[#74632c]" data-testid="configuration-prototype-notice">
      <Sparkles className="h-4 w-4 shrink-0" />
      <span><strong>Dữ liệu minh họa.</strong> Các màn hình cấu hình mới hiện là prototype, chưa đọc hoặc ghi dữ liệu hệ thống.</span>
    </div>
  );
}

export function WashModelListPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const visibleModels = useMemo(() => washModels.filter((model) => {
    const matchesSearch = `${model.name} ${model.code} ${model.category} ${model.operation}`.toLowerCase().includes(search.trim().toLowerCase());
    return matchesSearch && (status === "all" || model.status.toLowerCase() === status);
  }), [search, status]);

  return (
    <Module>
      <PageHeading
        eyebrow="Configuration / Wash Models"
        title="Wash Models"
        description="Danh mục mô hình rửa xe dùng chung toàn mạng lưới. Mỗi mô hình có thể liên kết dịch vụ, quy trình, điều kiện vận hành và các trạm đủ năng lực."
        action={<span className="rounded-lg border border-[#d4e2dc] bg-white px-3 py-2 text-xs font-semibold text-[#52746c]">8 Models · prototype</span>}
      />
      <PrototypeNotice />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Total models" value="08" detail="Manual, Automatic, Self-Service…" icon={Droplets} />
        <Metric label="Active" value="07" detail="Có thể được phân công cho trạm" icon={BadgeCheck} />
        <Metric label="Assigned sites" value="261" detail="Tổng lượt phân công mẫu" icon={MapPin} />
        <Metric label="Draft" value="01" detail="Chưa phát hành toàn hệ thống" icon={Settings2} />
      </div>
      <Panel>
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="text-sm font-semibold text-[#304649]">Wash Model List</h2><p className="mt-1 text-xs text-[#82918f]">{visibleModels.length} mô hình theo bộ lọc hiện tại</p></div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative block sm:w-64"><Search className="absolute left-3 top-3 h-4 w-4 text-[#8ba09a]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm model, mã, loại…" aria-label="Tìm mô hình rửa" data-testid="input-search-wash-models" /></label>
            <select value={status} onChange={(event) => setStatus(event.target.value)} className={`${textInputClass()} sm:w-40`} aria-label="Lọc trạng thái mô hình">
              <option value="all">All statuses</option><option value="active">Active</option><option value="draft">Draft</option>
            </select>
          </div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          {visibleModels.map((model) => (
            <Link key={model.code} href={`/configuration/wash-models/${model.code}`} className="group rounded-xl border border-[#e0eae6] bg-[#fffefa] p-4 transition hover:-translate-y-0.5 hover:border-[#a9cec1] hover:shadow-[0_8px_24px_rgba(29,77,68,.08)]" data-testid={`wash-model-card-${model.code}`}>
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf4ef] text-[#398477]"><Droplets className="h-5 w-5" /></span>
                <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.1em] ${model.status === "Active" ? "bg-[#edf7f0] text-[#3d8060]" : "bg-[#f5f1e4] text-[#8c7132]"}`}>{model.status}</span>
              </div>
              <h3 className="mt-4 text-sm font-semibold text-[#304649]">{model.name}</h3>
              <p className="mt-1 font-mono text-[10px] text-[#82918f]">{model.code} · {model.operation}</p>
              <div className="mt-4 flex items-center justify-between border-t border-[#edf1ef] pt-3 text-[10px] text-[#718481]"><span>{model.category}</span><span>{model.sites} sites</span></div>
              <span className="mt-3 flex items-center justify-between text-[10px] font-semibold text-[#398477]">Open Model 360 <ArrowUpRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></span>
            </Link>
          ))}
          {!visibleModels.length && <div className="col-span-full rounded-xl border border-dashed border-[#d8e5df] py-12 text-center text-sm text-[#82918f]">Không tìm thấy mô hình phù hợp.</div>}
        </div>
      </Panel>
      <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#dce8e3] bg-white px-4 py-3 text-[11px] leading-5 text-[#718481]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#438b79]" /><p>Danh mục mô hình toàn mạng lưới được tách khỏi cấu hình riêng của từng trạm. Dùng <strong>Site Assignment</strong> để mở danh sách trạm; việc phân công hiện được thực hiện trong cấu hình từng địa điểm.</p></div>
    </Module>
  );
}

export function WashModelsRoute() {
  const params = useParams<{ view: string }>();
  const view = params.view ?? "";
  if (view === "WM") return <WashModel360Page modelCode="MW" />;
  const item = getConfigurationItemByPath("wash-models", view);
  if (item) return <ConfigurationModulePage category="wash-models" slug={view} />;
  return <WashModel360Page modelCode={view} />;
}

export function WashModel360Page({ modelCode }: { modelCode: string }) {
  const model = washModels.find((item) => item.code.toLowerCase() === modelCode.toLowerCase()) ?? washModels[0];
  const [tab, setTab] = useState<ModelTab>("overview");
  return (
    <Module>
      <div className="mb-5"><Link href="/configuration/wash-models" className="inline-flex items-center gap-2 text-xs font-semibold text-[#4b7f75] hover:text-[#215e59]"><ArrowLeft className="h-4 w-4" />Back to Wash Models</Link></div>
      <PageHeading
        eyebrow="Configuration / Wash Models / 360"
        title={`${model.name} — Model 360`}
        description={`${model.code} · ${model.category} · ${model.operation}. Hồ sơ tổng hợp cấu hình, phân công và hiệu suất của mô hình.`}
        action={<span className={`rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.1em] ${model.status === "Active" ? "bg-[#edf7f0] text-[#3d8060]" : "bg-[#f5f1e4] text-[#8c7132]"}`}>{model.status}</span>}
      />
      <PrototypeNotice />
      <div className="mb-5 overflow-x-auto border-b border-[#dce7e3]">
        <nav className="flex min-w-max gap-1" aria-label="Wash Model 360 tabs" role="tablist">
          {modelTabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`border-b-2 px-3 py-3 text-xs font-semibold transition ${tab === item.id ? "border-[#338579] text-[#26786e]" : "border-transparent text-[#7b8b87] hover:text-[#456c67]"}`} data-testid={`tab-wash-model-${item.id}`}>{item.label}</button>)}
        </nav>
      </div>
      {tab === "overview" && <div className="grid gap-4 lg:grid-cols-[1.2fr_.8fr]">
        <Panel className="p-5"><h2 className="text-sm font-semibold text-[#304649]">Model definition</h2><div className="mt-4 grid gap-4 sm:grid-cols-2"><Detail label="Model code" value={model.code} /><Detail label="Category" value={model.category} /><Detail label="Operation mode" value={model.operation} /><Detail label="Target duration" value={model.duration} /><Detail label="Assigned sites" value={`${model.sites} trạm`} /><Detail label="Status" value={model.status} /></div></Panel>
        <Panel className="p-5"><h2 className="text-sm font-semibold text-[#304649]">Connected configuration</h2><div className="mt-4 space-y-3"><OverviewLink icon={Wrench} label="Services" value={`${model.services.length} dịch vụ`} onClick={() => setTab("services")} /><OverviewLink icon={Clock3} label="Workflow" value={`${model.workflow.length} bước`} onClick={() => setTab("workflow")} /><OverviewLink icon={Settings2} label="Requirements" value={`${model.requirements.length} điều kiện`} onClick={() => setTab("requirements")} /></div></Panel>
      </div>}
      {tab === "services" && <RecordList title="Services included in this model" items={model.services} icon={Wrench} />}
      {tab === "workflow" && <RecordList title="Workflow steps" items={model.workflow} icon={Check} numbered />}
      {tab === "requirements" && <RecordList title="Model requirements" items={model.requirements} icon={ShieldCheck} />}
      {tab === "pricing" && <Panel className="p-5"><h2 className="text-sm font-semibold text-[#304649]">Pricing reference</h2><p className="mt-1 text-xs text-[#82918f]">Giá được quản lý ở module Service Pricing, không lưu trực tiếp trong Wash Model.</p><div className="mt-4 grid gap-3 sm:grid-cols-3"><Detail label="Reference price list" value="Bảng giá tiêu chuẩn" /><Detail label="Vehicle adjustments" value="Theo loại xe" /><Detail label="Site override" value="Cho phép theo trạm" /></div></Panel>}
      {tab === "sites" && <Panel><div className="flex items-center justify-between gap-3 border-b border-[#e4ece9] p-5"><div><h2 className="text-sm font-semibold text-[#304649]">Assigned sites</h2><p className="mt-1 text-xs text-[#82918f]">{model.sites} trạm được gán trong dữ liệu minh họa</p></div><Link href="/locations" className="inline-flex items-center gap-2 rounded-lg border border-[#cbdad7] px-3 py-2 text-xs font-semibold text-[#31575a] hover:bg-[#eff7f4]">Open Site Assignment <ChevronRight className="h-3.5 w-3.5" /></Link></div><div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-3">{["WashConnect Nguyễn Văn Linh", "WashConnect Thảo Điền", "WashConnect Ninh Kiều"].map((site, index) => <div key={site} className="rounded-lg border border-[#e4ece9] bg-[#fbfdfb] p-4"><div className="flex items-center gap-2 text-[#398477]"><MapPin className="h-4 w-4" /><span className="text-xs font-semibold text-[#3b5756]">{site}</span></div><p className="mt-2 text-[10px] text-[#82918f]">Hiệu lực từ 01/01/2025 · {index === 2 ? "Đang rà soát" : "Đang hoạt động"}</p></div>)}</div></Panel>}
      {tab === "performance" && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Monthly washes" value="12,480" detail="Lượt hoàn tất trong tháng" icon={Droplets} /><Metric label="Avg. duration" value={model.duration} detail="Thời lượng mục tiêu" icon={Clock3} /><Metric label="Quality pass" value="97.8%" detail="Tỷ lệ đạt checklist" icon={Check} /><Metric label="Customer rating" value="4.7 / 5" detail="Điểm đánh giá trung bình" icon={Sparkles} /></div>}
      {tab === "history" && <Panel className="p-5"><h2 className="text-sm font-semibold text-[#304649]">Configuration history</h2><div className="mt-4 space-y-4">{["Model created · 12/03/2025", "Service mapping reviewed · 28/04/2025", "Requirements updated · 16/06/2025"].map((event, index) => <div key={event} className="flex gap-3"><span className="mt-1 h-2 w-2 rounded-full bg-[#60ad98]" /><div><p className="text-xs font-semibold text-[#405a58]">{event.split(" · ")[0]}</p><p className="mt-1 text-[10px] text-[#8a9995]">{event.split(" · ")[1]} · Dữ liệu minh họa</p>{index < 2 && <div className="ml-[-15px] mt-3 h-4 border-l border-[#dce7e3]" />}</div></div>)}</div></Panel>}
    </Module>
  );
}

export function ConfigurationModulePage({ category, slug }: { category: string; slug: string }) {
  const item = getConfigurationItemByPath(category, slug);
  const [search, setSearch] = useState("");
  if (!item) {
    return <Module><PageHeading eyebrow="Configuration" title="Menu chưa được cấu hình" description="Không tìm thấy màn hình cấu hình này." /><Link href="/configuration/wash-models" className="text-sm font-semibold text-[#28776d]">Quay lại Configuration</Link></Module>;
  }
  const records = item.records?.length ? item.records : ["Tùy chọn mặc định", "Giá trị theo phạm vi", "Cấu hình đang áp dụng"];
  const rows = records.map((name, index) => ({
    code: `${slug.slice(0, 3).toUpperCase()}-${String(index + 1).padStart(3, "0")}`,
    name,
    scope: index === 0 ? "Toàn hệ thống" : index === 1 ? "Theo đối tác / trạm" : "Theo hiệu lực",
    status: index === records.length - 1 && records.length > 2 ? "Draft" : "Active",
  }));
  const visibleRows = rows.filter((row) => `${row.code} ${row.name} ${row.scope}`.toLowerCase().includes(search.trim().toLowerCase()));
  const fields = ["Mã cấu hình", "Tên hiển thị", "Phạm vi áp dụng", "Ngày hiệu lực", "Trạng thái"];
  return (
    <Module>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[.14em] text-[#80928e]">
        <Link href="/configuration/wash-models" className="hover:text-[#28776d]">Configuration</Link><ChevronRight className="h-3 w-3" />
        <span>{configurationMenuGroups.find((group) => group.id === category)?.label ?? category}</span><ChevronRight className="h-3 w-3" /><span className="text-[#28776d]">{item.label}</span>
      </div>
      <PageHeading eyebrow={`Configuration / ${configurationMenuGroups.find((group) => group.id === category)?.label ?? category}`} title={item.label} description={item.description} />
      <PrototypeNotice />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Metric label="Sample records" value={String(rows.length).padStart(2, "0")} detail="Bộ dữ liệu cục bộ minh họa" icon={Settings2} />
        <Metric label="Active" value={String(rows.filter((row) => row.status === "Active").length).padStart(2, "0")} detail="Trạng thái hiển thị mẫu" icon={BadgeCheck} />
        <Metric label="Config fields" value={String(fields.length).padStart(2, "0")} detail="Nhóm thông tin cần quản lý" icon={UsersRound} />
      </div>
      <Panel>
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="text-sm font-semibold text-[#304649]">{item.label}</h2><p className="mt-1 text-xs text-[#82918f]">Trường chuẩn: {fields.join(" · ")}</p></div>
          <label className="relative block sm:w-72"><Search className="absolute left-3 top-3 h-4 w-4 text-[#8ba09a]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm trong dữ liệu mẫu…" aria-label={`Tìm ${item.label}`} /></label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left">
            <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-5 py-3">Mã</th><th className="px-5 py-3">Tên / giá trị</th><th className="px-5 py-3">Phạm vi</th><th className="px-5 py-3">Trạng thái</th><th className="px-5 py-3" /></tr></thead>
            <tbody className="divide-y divide-[#edf1ef]">{visibleRows.map((row) => <tr key={row.code} data-testid={`config-row-${row.code}`}><td className="px-5 py-4 font-mono text-xs text-[#718481]">{row.code}</td><td className="px-5 py-4 text-sm font-semibold text-[#3b5554]">{row.name}</td><td className="px-5 py-4 text-xs text-[#718481]">{row.scope}</td><td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-[9px] font-bold uppercase ${row.status === "Active" ? "bg-[#edf7f0] text-[#3d8060]" : "bg-[#f5f1e4] text-[#8c7132]"}`}>{row.status}</span></td><td className="px-5 py-4 text-right"><span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#638079]">Prototype <ArrowUpRight className="h-3 w-3" /></span></td></tr>)}
              {!visibleRows.length && <tr><td colSpan={5} className="px-5 py-12 text-center text-sm text-[#82918f]">Không tìm thấy dữ liệu phù hợp.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="mt-4 rounded-xl border border-[#dce8e3] bg-white p-4"><h2 className="text-xs font-semibold text-[#415d59]">Phạm vi phát triển tiếp theo</h2><p className="mt-1 text-xs leading-5 text-[#7a8c87]">Màn hình này xác định vị trí và thông tin nghiệp vụ cho menu. Các bản ghi hiển thị chỉ để minh họa, chưa được lưu vào API hoặc cơ sở dữ liệu.</p></div>
    </Module>
  );
}

export function ConfigurationModuleRoute() {
  const params = useParams<{ category: string; slug: string }>();
  return <ConfigurationModulePage category={params.category ?? ""} slug={params.slug ?? ""} />;
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: typeof Droplets }) {
  return <Panel className="p-4"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[.13em] text-[#84938f]">{label}</p><p className="mt-2 text-2xl font-semibold tracking-tight text-[#2e4848]">{value}</p><p className="mt-1 text-[10px] text-[#879591]">{detail}</p></div><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#eaf4ef] text-[#438b79]"><Icon className="h-4 w-4" /></span></div></Panel>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border border-[#e5ece8] bg-[#fbfdfb] p-3"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#899793]">{label}</p><p className="mt-1.5 text-xs font-semibold text-[#3c5654]">{value}</p></div>;
}

function OverviewLink({ icon: Icon, label, value, onClick }: { icon: typeof Wrench; label: string; value: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-lg border border-[#e5ece8] p-3 text-left hover:bg-[#f5faf7]"><Icon className="h-4 w-4 text-[#438b79]" /><span className="flex-1"><span className="block text-xs font-semibold text-[#415d59]">{label}</span><span className="mt-1 block text-[10px] text-[#82918f]">{value}</span></span><ChevronRight className="h-4 w-4 text-[#9aaba5]" /></button>;
}

function RecordList({ title, items, icon: Icon, numbered = false }: { title: string; items: string[]; icon: typeof Check; numbered?: boolean }) {
  return <Panel className="p-5"><h2 className="text-sm font-semibold text-[#304649]">{title}</h2><div className="mt-4 space-y-2">{items.map((item, index) => <div key={item} className="flex items-center gap-3 rounded-lg border border-[#e5ece8] bg-[#fbfdfb] p-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eaf4ef] text-[#438b79]">{numbered ? <span className="text-xs font-bold">{index + 1}</span> : <Icon className="h-4 w-4" />}</span><span className="text-xs font-semibold text-[#415d59]">{item}</span><Check className="ml-auto h-4 w-4 text-[#55a188]" /></div>)}</div></Panel>;
}
