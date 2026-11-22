import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  CarFront,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  Mail,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { Link } from "wouter";
import { Dialog, Module, Panel } from "@/components/portal/PortalPrimitives";

type CustomerVisit = {
  id: string;
  date: string;
  station: string;
  vehicle: string;
  service: string;
  amount: number;
};
type CustomerVehicle = {
  id: string;
  plate: string;
  model: string;
  role: string;
  status: string;
};
type Customer = {
  id: string;
  name: string;
  type: "Cá nhân" | "Doanh nghiệp";
  phone: string;
  email: string;
  tier: string;
  points: number;
  wallet: number;
  lastVisit: string;
  consent: string;
  addresses: { label: string; address: string; default?: boolean }[];
  vehicles: CustomerVehicle[];
  visits: CustomerVisit[];
};

const customers: Customer[] = [
  {
    id: "KH-20481", name: "Nguyễn Minh Anh", type: "Cá nhân", phone: "•••• •• 4821",
    email: "minhanh.nguyen@example.test", tier: "Platinum", points: 2840, wallet: 425000,
    lastVisit: "18/06/2025 · 09:42", consent: "Đã đồng ý · 04/03/2025",
    addresses: [
      { label: "Nhà riêng", address: "18 Nguyễn Thị Minh Khai, P. Đa Kao, Q. 1, TP. Hồ Chí Minh", default: true },
      { label: "Nơi làm việc", address: "Tầng 8, 26 Lê Văn Lương, P. Tân Hưng, Q. 7, TP. Hồ Chí Minh" },
    ],
    vehicles: [
      { id: "VH-77102", plate: "51K-284.16", model: "Mazda CX-5 · Xám", role: "Chủ sở hữu", status: "Đang hoạt động" },
      { id: "VH-77131", plate: "59A-923.08", model: "Honda Vision · Đỏ", role: "Người sử dụng", status: "Đang hoạt động" },
    ],
    visits: [
      { id: "SV-61842", date: "18/06/2025 · 09:42", station: "WashConnect Thảo Điền", vehicle: "51K-284.16", service: "Rửa xe tiêu chuẩn", amount: 120000 },
      { id: "SV-60417", date: "02/06/2025 · 16:18", station: "WashConnect Nguyễn Văn Linh", vehicle: "59A-923.08", service: "Rửa nhanh", amount: 45000 },
      { id: "SV-58703", date: "21/05/2025 · 11:06", station: "WashConnect Thảo Điền", vehicle: "51K-284.16", service: "Vệ sinh nội thất", amount: 260000 },
    ],
  },
  {
    id: "KH-20492", name: "Trần Quốc Bảo", type: "Cá nhân", phone: "•••• •• 7306",
    email: "quocbao.tran@example.test", tier: "Gold", points: 1265, wallet: 180000,
    lastVisit: "16/06/2025 · 14:12", consent: "Đã đồng ý · 19/02/2025",
    addresses: [{ label: "Nhà riêng", address: "42 Nguyễn Văn Cừ, P. An Khánh, Q. Ninh Kiều, Cần Thơ", default: true }],
    vehicles: [{ id: "VH-77118", plate: "65A-517.42", model: "Toyota Corolla Cross · Trắng", role: "Chủ sở hữu", status: "Đang hoạt động" }],
    visits: [
      { id: "SV-61780", date: "16/06/2025 · 14:12", station: "WashConnect Ninh Kiều", vehicle: "65A-517.42", service: "Rửa xe cao cấp", amount: 185000 },
      { id: "SV-59802", date: "28/05/2025 · 08:51", station: "WashConnect Ninh Kiều", vehicle: "65A-517.42", service: "Rửa xe tiêu chuẩn", amount: 120000 },
    ],
  },
  {
    id: "KH-20503", name: "Lê Hoàng Phúc", type: "Cá nhân", phone: "•••• •• 1629",
    email: "hoangphuc.le@example.test", tier: "Silver", points: 410, wallet: 65000,
    lastVisit: "11/06/2025 · 17:25", consent: "Chưa ghi nhận",
    addresses: [{ label: "Nhà riêng", address: "7A Phan Chu Trinh, P. 2, TP. Đà Lạt, Lâm Đồng", default: true }],
    vehicles: [{ id: "VH-77205", plate: "49A-316.72", model: "Kia Seltos · Xanh đậm", role: "Chủ sở hữu", status: "Đang hoạt động" }],
    visits: [{ id: "SV-60944", date: "11/06/2025 · 17:25", station: "WashConnect Đà Lạt", vehicle: "49A-316.72", service: "Rửa xe tiêu chuẩn", amount: 120000 }],
  },
  {
    id: "KH-20517", name: "Công ty TNHH Gió Nam", type: "Doanh nghiệp", phone: "•••• •• 8810",
    email: "dieuphoi@gionam.example.test", tier: "Gold", points: 3120, wallet: 2150000,
    lastVisit: "17/06/2025 · 08:16", consent: "Đã đồng ý · 08/01/2025",
    addresses: [{ label: "Văn phòng", address: "88 Võ Văn Kiệt, P. Nguyễn Thái Bình, Q. 1, TP. Hồ Chí Minh", default: true }],
    vehicles: [
      { id: "VH-77222", plate: "51D-408.31", model: "Ford Transit · Bạc", role: "Chủ sở hữu", status: "Đang hoạt động" },
      { id: "VH-77224", plate: "51D-609.55", model: "Hyundai Solati · Trắng", role: "Chủ sở hữu", status: "Đang hoạt động" },
    ],
    visits: [{ id: "SV-61612", date: "17/06/2025 · 08:16", station: "WashConnect Tân Bình", vehicle: "51D-408.31", service: "Vệ sinh xe thương mại", amount: 320000 }],
  },
];

const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} ₫`;

function SampleNotice() {
  return (
    <div className="mb-5 flex items-start gap-3 rounded-xl border border-[#dfcfaa] bg-[#fbf6e9] px-4 py-3 text-[#695b3b]" role="status" data-testid="sample-data-notice">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#e9d9ae] text-[10px] font-bold">i</span>
      <div><p className="text-xs font-bold tracking-wide">Giao diện mẫu · chưa kết nối dữ liệu</p><p className="mt-0.5 text-[11px] leading-4 text-[#81724d]">Hồ sơ minh họa được lưu cục bộ trong giao diện này; mọi thao tác chỉ ảnh hưởng trạng thái xem.</p></div>
    </div>
  );
}

function Metric({ label, value, detail, icon: Icon, tone = "plain", testId }: {
  label: string; value: string; detail: string; icon: typeof UserRound; tone?: "plain" | "mint" | "gold"; testId: string;
}) {
  const toneClass = tone === "mint" ? "bg-[#eaf5ef] border-[#cce4d7]" : tone === "gold" ? "bg-[#fbf5e6] border-[#ebdfbd]" : "bg-[#fffefa] border-[#dce7e5]";
  return <div className={`rounded-xl border p-4 ${toneClass}`} data-testid={testId}><div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-[.12em] text-[#788a85]">{label}</span><Icon className="h-4 w-4 text-[#47847b]" /></div><p className="mt-3 font-mono text-xl font-semibold tracking-[-.04em] text-[#294447]">{value}</p><p className="mt-1 text-[11px] text-[#81918c]">{detail}</p></div>;
}

export function CustomerMasterPrototype() {
  const [query, setQuery] = useState("");
  const [tier, setTier] = useState("Tất cả hạng");
  const [kind, setKind] = useState("Tất cả loại");
  const [selectedId, setSelectedId] = useState(customers[0].id);
  const [activeTab, setActiveTab] = useState("overview");
  const [dialog, setDialog] = useState<"contact" | "record" | null>(null);
  const selected = customers.find((customer) => customer.id === selectedId) ?? customers[0];
  const filtered = useMemo(() => customers.filter((customer) => {
    const text = `${customer.name} ${customer.id} ${customer.phone} ${customer.email}`.toLowerCase();
    return text.includes(query.toLowerCase()) && (tier === "Tất cả hạng" || customer.tier === tier) && (kind === "Tất cả loại" || customer.type === kind);
  }), [query, tier, kind]);

  const selectCustomer = (id: string) => { setSelectedId(id); setActiveTab("overview"); };
  const copied = () => setDialog("record");

  return (
    <Module>
      <SampleNotice />
      <div className="mb-6 flex flex-col justify-between gap-4 border-b border-[#d9e5e3] pb-5 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-[#187276]"><span className="h-1.5 w-1.5 rounded-full bg-[#35a596]" />Master data / Customer & vehicle</div>
          <h1 className="text-[clamp(1.8rem,3vw,2.55rem)] font-semibold leading-tight tracking-[-.045em] text-[#1b3035]">Customer 360</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#687d81]">Một góc nhìn xuyên suốt về khách hàng, phương tiện liên kết và dịch vụ trên toàn mạng lưới.</p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-[#dce7e5] bg-[#fffefa] px-3 py-2 text-[11px] text-[#627a76]"><ShieldCheck className="h-4 w-4 text-[#388379]" /> Phạm vi: toàn hệ thống</div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
        <Panel className="overflow-hidden">
          <div className="border-b border-[#e4ece9] p-4">
            <div className="flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#47847b]">Hồ sơ khách hàng</p><h2 className="mt-1 text-base font-semibold text-[#263f41]">Danh mục mẫu</h2></div><span className="rounded-md bg-[#edf5f2] px-2 py-1 font-mono text-[11px] font-semibold text-[#417a71]" data-testid="text-customer-count">{filtered.length.toString().padStart(2, "0")}</span></div>
            <label className="relative mt-4 block"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tên, mã hoặc liên hệ" aria-label="Tìm khách hàng mẫu" data-testid="input-search-customers" className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df]" /></label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <select value={tier} onChange={(event) => setTier(event.target.value)} aria-label="Lọc theo hạng thành viên" data-testid="select-customer-tier" className="h-9 min-w-0 rounded-lg border border-[#d5e1de] bg-white px-2 text-[11px] text-[#536c69]"><option>Tất cả hạng</option><option>Platinum</option><option>Gold</option><option>Silver</option><option>Bronze</option></select>
              <select value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Lọc theo loại khách" data-testid="select-customer-kind" className="h-9 min-w-0 rounded-lg border border-[#d5e1de] bg-white px-2 text-[11px] text-[#536c69]"><option>Tất cả loại</option><option>Cá nhân</option><option>Doanh nghiệp</option></select>
            </div>
          </div>
          <div className="max-h-[670px] space-y-1 overflow-y-auto p-2" data-testid="customer-list">
            {filtered.map((customer) => {
              const active = customer.id === selected.id;
              return <button key={customer.id} type="button" onClick={() => selectCustomer(customer.id)} aria-pressed={active} data-testid={`button-select-customer-${customer.id}`} className={`w-full rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#79b9b4] ${active ? "border-[#a9d1c5] bg-[#edf7f2] shadow-[inset_3px_0_0_#287c76]" : "border-transparent hover:border-[#e0eae6] hover:bg-[#f7faf8]"}`}>
                <div className="flex items-start gap-3">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-semibold ${active ? "bg-[#d7ece2] text-[#31796d]" : "bg-[#edf2ef] text-[#6c8580]"}`}>{customer.name.split(" ").slice(-2).map((part) => part[0]).join("")}</span>
                  <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold text-[#2e4648]" data-testid={`text-customer-name-${customer.id}`}>{customer.name}</span><ChevronRight className={`h-3.5 w-3.5 shrink-0 ${active ? "text-[#43877c]" : "text-[#a8b6b1]"}`} /></span><span className="mt-1 flex items-center justify-between gap-2"><span className="font-mono text-[10px] text-[#849492]">{customer.id}</span><span className="rounded-full bg-[#f3f6f4] px-2 py-0.5 text-[9px] font-semibold text-[#71827f]">{customer.tier}</span></span><span className="mt-1.5 block text-[11px] text-[#758783]">{customer.phone} <span className="text-[#a9b5b1]">· {customer.vehicles.length} xe</span></span></span>
                </div>
              </button>;
            })}
            {!filtered.length && <div className="px-4 py-12 text-center" data-testid="customer-empty-state"><UserRound className="mx-auto h-6 w-6 text-[#9aafaa]" /><p className="mt-3 text-sm font-semibold text-[#526966]">Không tìm thấy hồ sơ</p><p className="mt-1 text-xs text-[#83938f]">Thử đổi từ khóa hoặc bộ lọc.</p></div>}
          </div>
          <div className="border-t border-[#e5ece9] px-4 py-3 text-[10px] text-[#879792]">Các hồ sơ và mã định danh đều là dữ liệu giả lập.</div>
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel className="relative overflow-hidden">
            <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full border border-[#d7e8df] before:absolute before:inset-8 before:rounded-full before:border before:border-[#d7e8df]" />
            <div className="relative flex flex-col justify-between gap-5 p-5 sm:p-6 lg:flex-row lg:items-start">
              <div className="flex min-w-0 gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#176c70] text-lg font-semibold text-white shadow-[0_8px_22px_rgba(23,108,112,.17)]">{selected.name.split(" ").slice(-2).map((part) => part[0]).join("")}</div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><span className="text-[10px] font-bold uppercase tracking-[.16em] text-[#47847b]">Customer profile</span><span className="rounded-full border border-[#d9e6e1] bg-[#f7faf8] px-2 py-0.5 text-[9px] font-bold text-[#69817c]" data-testid="status-customer-type">{selected.type}</span></div>
                  <h2 className="mt-1 break-words text-2xl font-semibold tracking-[-.04em] text-[#213a3d]" data-testid="text-selected-customer-name">{selected.name}</h2>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#718481]"><span className="font-mono" data-testid="text-selected-customer-id">{selected.id}</span><span className="inline-flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" />{selected.phone}</span><span className="inline-flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" />{selected.email}</span></div>
                </div>
              </div>
              <div className="relative flex shrink-0 flex-wrap items-center gap-2">
                <span className="rounded-lg border border-[#eadcb4] bg-[#fbf5e6] px-3 py-2 text-xs font-bold text-[#836b2e]" data-testid="status-membership-tier">{selected.tier} member</span>
                <button type="button" onClick={() => setDialog("contact")} className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-semibold text-[#426965] hover:bg-[#f2f8f5]" data-testid="button-contact-customer"><Mail className="h-3.5 w-3.5" /> Liên hệ</button>
              </div>
            </div>
            <div className="relative grid grid-cols-2 border-t border-[#e6eeea] bg-[#fcfdfb] sm:grid-cols-4">
              <div className="border-r border-[#e6eeea] px-4 py-3.5 sm:px-5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#84938f]">Mã khách hàng</p><p className="mt-1 font-mono text-xs font-semibold text-[#415f5d]">{selected.id}</p></div>
              <div className="border-b border-[#e6eeea] px-4 py-3.5 sm:border-b-0 sm:border-r sm:px-5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#84938f]">Lần ghé gần nhất</p><p className="mt-1 text-xs font-semibold text-[#415f5d]" data-testid="text-customer-last-visit">{selected.lastVisit}</p></div>
              <div className="border-r border-[#e6eeea] px-4 py-3.5 sm:px-5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#84938f]">Trạng thái đồng ý</p><p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3c7669]" data-testid="status-customer-consent"><Check className="h-3.5 w-3.5" />{selected.consent}</p></div>
              <div className="px-4 py-3.5 sm:px-5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#84938f]">Loại hồ sơ</p><p className="mt-1 text-xs font-semibold text-[#415f5d]">{selected.type}</p></div>
            </div>
          </Panel>

          <section className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Chỉ số khách hàng">
            <Metric label="Số dư ví" value={money(selected.wallet)} detail="Số dư minh họa" icon={Wallet} tone="mint" testId="metric-customer-wallet" />
            <Metric label="Điểm tích lũy" value={selected.points.toLocaleString("vi-VN")} detail="Điểm thành viên" icon={Check} tone="gold" testId="metric-customer-points" />
            <Metric label="Phương tiện" value={String(selected.vehicles.length).padStart(2, "0")} detail="Xe được liên kết" icon={CarFront} testId="metric-customer-vehicles" />
            <Metric label="Lượt hoàn tất" value={String(selected.visits.length).padStart(2, "0")} detail="Trong lịch sử mẫu" icon={Clock3} testId="metric-customer-visits" />
          </section>

          <Panel className="overflow-hidden">
            <div className="flex gap-1 overflow-x-auto border-b border-[#e4ece9] px-3 pt-3" role="tablist" aria-label="Các mục hồ sơ khách hàng" data-testid="customer-profile-tabs">
              {[
                ["overview", "Tổng quan"], ["vehicles", "Phương tiện"], ["history", "Lịch sử dịch vụ"],
                ["wash-orders", "Wash Orders"], ["booking", "Booking"], ["programs", "Programs & Packages"],
                ["wallet", "Wallet"], ["transactions", "Transactions"], ["favorite-sites", "Favorite Sites"],
                ["activity", "Customer Activity"], ["addresses", "Địa chỉ & đồng ý"],
              ].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)} data-testid={`tab-customer-${id}`} className={`whitespace-nowrap rounded-t-lg border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${activeTab === id ? "border-[#338579] text-[#26786e]" : "border-transparent text-[#7b8b87] hover:text-[#456c67]"}`}>{label}</button>)}
            </div>
            <div className="p-4 sm:p-5" role="tabpanel" data-testid={`panel-customer-${activeTab}`}>
              {activeTab === "overview" && <div className="grid gap-5 lg:grid-cols-[1fr_.88fr]">
                <section><div className="mb-3 flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#47847b]">Gắn kết trên mạng lưới</p><h3 className="mt-1 text-base font-semibold text-[#2c4547]">Phương tiện liên kết</h3></div><button type="button" onClick={() => setActiveTab("vehicles")} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#398077]" data-testid="button-see-all-customer-vehicles">Xem tất cả <ArrowUpRight className="h-3.5 w-3.5" /></button></div>
                  <div className="space-y-2">{selected.vehicles.slice(0, 2).map((vehicle) => <div key={vehicle.id} className="flex items-center gap-3 rounded-xl border border-[#e2ebe7] bg-[#fbfdfb] p-3" data-testid={`card-linked-vehicle-${vehicle.id}`}><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#eaf3ef] text-[#47847b]"><CarFront className="h-5 w-5" /></span><div className="min-w-0 flex-1"><p className="font-mono text-sm font-semibold tracking-wide text-[#31575a]">{vehicle.plate}</p><p className="mt-0.5 truncate text-xs text-[#778984]">{vehicle.model}</p></div><div className="text-right"><span className="rounded-full bg-[#edf6f0] px-2 py-1 text-[9px] font-semibold text-[#4b806a]">{vehicle.role}</span><p className="mt-1.5 text-[9px] text-[#91a09c]">{vehicle.id}</p></div></div>)}</div>
                </section>
                <section><div className="mb-3"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#47847b]">Hoạt động gần đây</p><h3 className="mt-1 text-base font-semibold text-[#2c4547]">Dịch vụ hoàn tất</h3></div><div className="space-y-3">{selected.visits.slice(0, 2).map((visit) => <div key={visit.id} className="relative flex gap-3" data-testid={`customer-recent-visit-${visit.id}`}><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#57a58d] ring-4 ring-[#edf6f0]" /><div className="min-w-0 flex-1 border-b border-[#edf1ef] pb-3"><div className="flex justify-between gap-2"><p className="truncate text-xs font-semibold text-[#405b59]">{visit.service}</p><span className="shrink-0 font-mono text-[10px] text-[#56736f]">{money(visit.amount)}</span></div><p className="mt-1 text-[10px] text-[#7d8e89]">{visit.station} · {visit.date}</p></div></div>)}</div><button type="button" onClick={() => setActiveTab("history")} className="mt-2 text-[11px] font-semibold text-[#398077]" data-testid="button-see-customer-history">Mở lịch sử đầy đủ <ArrowUpRight className="ml-1 inline h-3.5 w-3.5" /></button></section>
              </div>}
              {activeTab === "vehicles" && <div className="space-y-3">{selected.vehicles.map((vehicle) => <Link key={vehicle.id} href="/vehicles" className="group flex flex-col gap-3 rounded-xl border border-[#e1ebe6] bg-[#fcfdfb] p-4 transition hover:border-[#b8d6ca] hover:bg-[#f5faf7] sm:flex-row sm:items-center" data-testid={`link-customer-vehicle-${vehicle.id}`}><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eaf3ef] text-[#47847b]"><CarFront className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block font-mono text-sm font-semibold tracking-wide text-[#31575a]">{vehicle.plate}</span><span className="mt-1 block text-xs text-[#778984]">{vehicle.model}</span></span><span className="flex items-center gap-3 text-xs text-[#718481]"><span>{vehicle.id}</span><span className="rounded-full bg-[#edf6f0] px-2.5 py-1 text-[10px] font-semibold text-[#4b806a]">{vehicle.role}</span><ChevronRight className="h-4 w-4 text-[#8ba19a] transition group-hover:translate-x-0.5" /></span></Link>)}</div>}
              {activeTab === "history" && <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left"><thead><tr className="text-[9px] uppercase tracking-[.12em] text-[#7b8d88]"><th className="pb-3 pr-4 font-bold">Ngày giờ</th><th className="pb-3 pr-4 font-bold">Dịch vụ / trạm</th><th className="pb-3 pr-4 font-bold">Phương tiện</th><th className="pb-3 text-right font-bold">Giá trị</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{selected.visits.map((visit) => <tr key={visit.id} data-testid={`row-customer-visit-${visit.id}`}><td className="py-3 pr-4 text-xs text-[#526c6b]">{visit.date}<span className="mt-1 block font-mono text-[9px] text-[#93a19d]">{visit.id}</span></td><td className="py-3 pr-4"><p className="text-xs font-semibold text-[#405b59]">{visit.service}</p><p className="mt-1 text-[10px] text-[#82918d]">{visit.station}</p></td><td className="py-3 pr-4 font-mono text-xs text-[#52706c]">{visit.vehicle}</td><td className="py-3 text-right font-mono text-xs font-semibold text-[#456b65]">{money(visit.amount)}</td></tr>)}</tbody></table></div>}
              {activeTab === "wash-orders" && <div className="space-y-3" data-testid="customer-wash-orders">{selected.visits.map((visit, index) => <article key={visit.id} className="rounded-xl border border-[#e2ebe7] bg-[#fcfdfb] p-4" data-testid={`customer-wash-order-${visit.id}`}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] text-[#81918c]">WO-S{String(61842 - index * 317).padStart(5, "0")}</p><h3 className="mt-1 text-sm font-semibold text-[#405b59]">{visit.service}</h3><p className="mt-1 text-[10px] text-[#82918d]">{visit.station} · {visit.date}</p></div><span className="rounded-full bg-[#edf6f0] px-2.5 py-1 text-[9px] font-bold text-[#4b806a]">Hoàn tất · mẫu</span></div><div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#e8efeb] pt-3 text-[10px] sm:grid-cols-3"><span><b className="block text-[#8a9994]">Phương tiện</b><span className="mt-1 block font-mono text-[#526e68]">{visit.vehicle}</span></span><span><b className="block text-[#8a9994]">Giá trị mẫu</b><span className="mt-1 block font-mono text-[#526e68]">{money(visit.amount)}</span></span><span><b className="block text-[#8a9994]">Nguồn</b><span className="mt-1 block text-[#526e68]">WashConnect sample</span></span></div></article>)}</div>}
              {activeTab === "booking" && <div className="space-y-3" data-testid="customer-bookings"><div className="rounded-xl border border-[#dce8e2] bg-[#f8fbf9] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-mono text-[10px] text-[#84938e]">BK-S20481</p><h3 className="mt-1 text-sm font-semibold text-[#405b59]">Lịch rửa định kỳ · WashConnect Thảo Điền</h3><p className="mt-1 text-xs text-[#788b84]">21/06/2025 · 10:30 · 51K-284.16</p></div><span className="rounded-full bg-[#edf6f0] px-2.5 py-1 text-[9px] font-bold text-[#4b806a]">Đã xác nhận · mẫu</span></div><p className="mt-3 border-t border-[#e5ede8] pt-3 text-[10px] leading-5 text-[#81918c]">Booking minh họa trong prototype. Không gửi thông báo và không tạo lịch hẹn thực.</p></div><button type="button" onClick={() => setActiveTab("history")} className="rounded-lg border border-[#d5e1de] px-3 py-2 text-xs font-semibold text-[#47776f] hover:bg-[#f4faf6]" data-testid="button-customer-booking-history">Mở lịch sử dịch vụ</button></div>}
              {activeTab === "programs" && <div className="grid gap-3 md:grid-cols-2" data-testid="customer-programs-packages"><article className="rounded-xl border border-[#e2ebe7] bg-white p-4"><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-[#405b59]">Gói rửa linh hoạt 05 lượt</p><span className="rounded-full bg-[#edf6f0] px-2 py-1 text-[9px] font-bold text-[#4b806a]">Đang dùng · mẫu</span></div><p className="mt-2 text-xs text-[#7b8c87]">4 / 5 lượt còn lại · áp dụng trạm trong fixture</p><div className="mt-3 h-2 overflow-hidden rounded-full bg-[#edf2ee]"><div className="h-full w-4/5 rounded-full bg-[#76aa93]" /></div><p className="mt-3 text-[10px] text-[#879590]">Hiệu lực đến 31/08/2025 · dữ liệu giả lập</p></article><article className="rounded-xl border border-[#e2ebe7] bg-white p-4"><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-[#405b59]">Tích điểm thành viên</p><span className="rounded-full bg-[#fbf5e6] px-2 py-1 text-[9px] font-bold text-[#896f34]">Platinum</span></div><p className="mt-2 text-xs text-[#7b8c87]">2,840 điểm · 01 quyền lợi mở khóa</p><p className="mt-3 rounded-lg bg-[#f8fbf9] p-3 text-[10px] leading-5 text-[#879590]">Chương trình, số dư và điều kiện chỉ nhằm minh họa, không đại diện quyền lợi thực.</p></article></div>}
              {activeTab === "wallet" && <div className="grid gap-4 lg:grid-cols-[.75fr_1.25fr]" data-testid="customer-wallet"><div className="rounded-xl border border-[#cce4d7] bg-[#eaf5ef] p-5"><p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#47847b]">Số dư ví mẫu</p><p className="mt-2 font-mono text-2xl font-semibold text-[#294447]">{money(selected.wallet)}</p><p className="mt-2 text-xs text-[#718481]">Không phải số dư có thể giao dịch.</p><div className="mt-4 border-t border-[#d5e8dc] pt-3"><p className="text-[10px] text-[#84938e]">Điểm thành viên</p><p className="mt-1 font-mono text-lg font-semibold text-[#47786d]">{selected.points.toLocaleString("vi-VN")} điểm</p></div></div><div className="rounded-xl border border-[#e2ebe7] p-4"><h3 className="text-sm font-semibold text-[#405b59]">Quyền lợi / số dư</h3><div className="mt-3 divide-y divide-[#edf1ef]">{[["Số dư đầu kỳ", money(selected.wallet + 180000)], ["Sử dụng dịch vụ", `− ${money(180000)}`], ["Lượt gói còn lại", "04 lượt"], ["Điểm khả dụng", `${selected.points.toLocaleString("vi-VN")} điểm`]].map(([label, value]) => <div key={label} className="flex justify-between gap-3 py-3 text-xs"><span className="text-[#718481]">{label}</span><span className="font-mono font-semibold text-[#526e68]">{value}</span></div>)}</div></div></div>}
              {activeTab === "transactions" && <div className="overflow-x-auto" data-testid="customer-transactions"><table className="w-full min-w-[620px] text-left"><thead><tr className="bg-[#f2f7f5] text-[9px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Mã giao dịch</th><th className="px-4 py-3">Ngày</th><th className="px-4 py-3">Phương thức</th><th className="px-4 py-3 text-right">Số tiền</th><th className="px-4 py-3">Trạng thái</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{selected.visits.map((visit, index) => <tr key={visit.id} data-testid={`customer-transaction-${visit.id}`}><td className="px-4 py-3 font-mono text-[10px] text-[#58736e]">TX-S{visit.id.slice(-5)}</td><td className="px-4 py-3 text-xs text-[#687d77]">{visit.date}</td><td className="px-4 py-3 text-xs text-[#687d77]">{index % 2 ? "Ví mẫu" : "Chuyển khoản · fixture"}</td><td className="px-4 py-3 text-right font-mono text-xs">{money(visit.amount)}</td><td className="px-4 py-3"><span className="rounded-full bg-[#edf6f0] px-2 py-1 text-[9px] font-bold text-[#4b806a]">Đã ghi nhận · mẫu</span></td></tr>)}</tbody></table></div>}
              {activeTab === "favorite-sites" && <div className="grid gap-3 md:grid-cols-2" data-testid="customer-favorite-sites">{[...new Set(selected.visits.map((visit) => visit.station))].map((station, index) => <button key={station} type="button" onClick={() => setActiveTab("history")} className="flex items-center gap-3 rounded-xl border border-[#e2ebe7] bg-[#fbfdfb] p-4 text-left hover:border-[#b8d6ca]" data-testid={`button-customer-favorite-site-${index}`}><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf3ef] text-[#47847b]"><MapPin className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[#405b59]">{station}</span><span className="mt-1 block text-[10px] text-[#879590]">{index === 0 ? "Trạm thường sử dụng · mẫu" : "Đã ghé trong fixture"}</span></span><span className="font-mono text-[10px] text-[#66857c]">{selected.visits.filter((visit) => visit.station === station).length} lượt</span></button>)}</div>}
              {activeTab === "activity" && <div className="space-y-3" data-testid="customer-activity-timeline">{[
                ["18/06/2025 · 09:42", "Hoàn tất lượt rửa", "WashConnect Thảo Điền · dữ liệu mẫu"],
                ["04/03/2025 · 12:10", "Cập nhật quyền đồng ý", "Trạng thái minh họa · không liên hệ khách"],
                ["15/02/2025 · 08:30", "Liên kết phương tiện", `${selected.vehicles.length} phương tiện trong hồ sơ mẫu`],
                ["02/01/2025 · 10:05", "Tạo hồ sơ khách hàng", "Nguồn dữ liệu giả lập"],
              ].map(([date, title, detail], index) => <article key={title} className="flex gap-3 rounded-xl border border-[#e2ebe7] bg-white p-4" data-testid={`customer-activity-${index}`}><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#57a58d] ring-4 ring-[#edf6f0]" /><div className="min-w-0 flex-1"><div className="flex flex-wrap justify-between gap-2"><p className="text-xs font-semibold text-[#405b59]">{title}</p><span className="text-[10px] text-[#82918d]">{date}</span></div><p className="mt-1 text-[10px] text-[#879590]">{detail}</p></div></article>)}</div>}
              {activeTab === "addresses" && <div className="grid gap-5 lg:grid-cols-[1fr_.8fr]"><section><div className="mb-3"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#47847b]">Thông tin địa chỉ</p><h3 className="mt-1 text-base font-semibold text-[#2c4547]">Địa chỉ đã lưu</h3></div><div className="space-y-2">{selected.addresses.map((address, index) => <div key={address.label} className="rounded-xl border border-[#e1ebe6] p-4" data-testid={`card-customer-address-${index}`}><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-[#405b59]">{address.label}</span>{address.default && <span className="rounded-full bg-[#edf6f0] px-2 py-1 text-[9px] font-bold text-[#4b806a]">Mặc định</span>}</div><p className="mt-2 flex items-start gap-2 text-xs leading-5 text-[#718481]"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6c9991]" />{address.address}</p></div>)}</div></section><section className="rounded-xl border border-[#e3ebe7] bg-[#f8fbf9] p-4"><div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-[#43877c]" /><h3 className="text-sm font-semibold text-[#385653]">Quyền đồng ý</h3></div><p className="mt-3 text-xs text-[#70827e]">Thông tin tiếp thị và cập nhật dịch vụ</p><div className="mt-3 flex items-center justify-between rounded-lg border border-[#dce9e2] bg-white px-3 py-2.5"><span className="text-xs font-medium text-[#506b67]">Thông báo dịch vụ</span><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${selected.consent.startsWith("Đã") ? "bg-[#edf6f0] text-[#4b806a]" : "bg-[#f6f0df] text-[#896f34]"}`} data-testid="status-customer-consent-detail">{selected.consent.startsWith("Đã") ? "Đã đồng ý" : "Chưa ghi nhận"}</span></div><p className="mt-3 text-[10px] leading-4 text-[#879691]">Trạng thái chỉ để minh họa và không phản ánh quyết định thực tế của khách hàng.</p></section></div>}
            </div>
          </Panel>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-[#8a9b96]"><span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5" /> Lần ghé gần nhất: {selected.lastVisit}</span><button type="button" onClick={copied} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium text-[#62817b] hover:bg-[#eaf3ef]" data-testid="button-copy-customer-id"><Copy className="h-3 w-3" /> Sao chép mã hồ sơ</button></div>
        </div>
      </div>
      {dialog && <Dialog title={dialog === "contact" ? "Thông tin liên hệ mẫu" : "Mã hồ sơ khách hàng"} onClose={() => setDialog(null)}><div className="space-y-3"><p className="text-sm leading-6 text-[#647a76]">{dialog === "contact" ? "Các kênh liên hệ dưới đây là thông tin giả lập, chỉ hiển thị để xem trước giao diện." : "Mã hồ sơ đã được chọn để tham chiếu trong phiên xem mẫu."}</p><div className="rounded-lg border border-[#e0eae6] bg-[#f8fbf9] p-3 text-sm text-[#3e5f5a]" data-testid="dialog-customer-detail">{dialog === "contact" ? <><span className="block">{selected.phone}</span><span className="mt-1 block">{selected.email}</span></> : selected.id}</div><button type="button" onClick={() => setDialog(null)} className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#176c70] px-4 text-sm font-semibold text-white hover:bg-[#105b60]" data-testid="button-dismiss-customer-dialog"><X className="h-4 w-4" /> Đóng</button></div></Dialog>}
    </Module>
  );
}

export default CustomerMasterPrototype;
