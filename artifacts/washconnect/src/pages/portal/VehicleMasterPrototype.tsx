import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  CarFront,
  CheckCircle2,
  ChevronRight,
  Clock3,
  MapPin,
  Search,
  ShieldCheck,
  UsersRound,
  Wrench,
} from "lucide-react";
import { Link } from "wouter";
import { Dialog, Module, Panel } from "@/components/portal/PortalPrimitives";

type Visit = { id: string; date: string; station: string; customer: string; service: string; amount: number };
type LinkedCustomer = { id: string; name: string; role: string; phone: string };
type Vehicle = {
  id: string; plate: string; type: string; brand: string; model: string; color: string;
  owner: string; status: string; station: string; lastService: string;
  customers: LinkedCustomer[]; visits: Visit[];
};

const vehicles: Vehicle[] = [
  {
    id: "VH-77102", plate: "51K-284.16", type: "Ô tô", brand: "Mazda", model: "CX-5", color: "Xám máy",
    owner: "Nguyễn Minh Anh", status: "Đang hoạt động", station: "WashConnect Thảo Điền", lastService: "18/06/2025 · 09:42",
    customers: [
      { id: "KH-20481", name: "Nguyễn Minh Anh", role: "Chủ sở hữu", phone: "•••• •• 4821" },
      { id: "KH-20492", name: "Trần Quốc Bảo", role: "Người sử dụng", phone: "•••• •• 7306" },
    ],
    visits: [
      { id: "SV-61842", date: "18/06/2025 · 09:42", station: "WashConnect Thảo Điền", customer: "Nguyễn Minh Anh", service: "Rửa xe tiêu chuẩn", amount: 120000 },
      { id: "SV-58703", date: "21/05/2025 · 11:06", station: "WashConnect Thảo Điền", customer: "Nguyễn Minh Anh", service: "Vệ sinh nội thất", amount: 260000 },
      { id: "SV-56119", date: "07/05/2025 · 15:32", station: "WashConnect Nguyễn Văn Linh", customer: "Trần Quốc Bảo", service: "Rửa xe cao cấp", amount: 185000 },
    ],
  },
  {
    id: "VH-77118", plate: "65A-517.42", type: "Ô tô", brand: "Toyota", model: "Corolla Cross", color: "Trắng ngọc trai",
    owner: "Trần Quốc Bảo", status: "Đang hoạt động", station: "WashConnect Ninh Kiều", lastService: "16/06/2025 · 14:12",
    customers: [{ id: "KH-20492", name: "Trần Quốc Bảo", role: "Chủ sở hữu", phone: "•••• •• 7306" }],
    visits: [
      { id: "SV-61780", date: "16/06/2025 · 14:12", station: "WashConnect Ninh Kiều", customer: "Trần Quốc Bảo", service: "Rửa xe cao cấp", amount: 185000 },
      { id: "SV-59802", date: "28/05/2025 · 08:51", station: "WashConnect Ninh Kiều", customer: "Trần Quốc Bảo", service: "Rửa xe tiêu chuẩn", amount: 120000 },
    ],
  },
  {
    id: "VH-77131", plate: "59A-923.08", type: "Xe máy", brand: "Honda", model: "Vision", color: "Đỏ đô",
    owner: "Nguyễn Minh Anh", status: "Đang hoạt động", station: "WashConnect Nguyễn Văn Linh", lastService: "02/06/2025 · 16:18",
    customers: [{ id: "KH-20481", name: "Nguyễn Minh Anh", role: "Người sử dụng", phone: "•••• •• 4821" }],
    visits: [{ id: "SV-60417", date: "02/06/2025 · 16:18", station: "WashConnect Nguyễn Văn Linh", customer: "Nguyễn Minh Anh", service: "Rửa nhanh", amount: 45000 }],
  },
  {
    id: "VH-77222", plate: "51D-408.31", type: "Xe thương mại", brand: "Ford", model: "Transit", color: "Bạc",
    owner: "Công ty TNHH Gió Nam", status: "Đang hoạt động", station: "WashConnect Tân Bình", lastService: "17/06/2025 · 08:16",
    customers: [{ id: "KH-20517", name: "Công ty TNHH Gió Nam", role: "Chủ sở hữu", phone: "•••• •• 8810" }],
    visits: [{ id: "SV-61612", date: "17/06/2025 · 08:16", station: "WashConnect Tân Bình", customer: "Công ty TNHH Gió Nam", service: "Vệ sinh xe thương mại", amount: 320000 }],
  },
  {
    id: "VH-77205", plate: "49A-316.72", type: "Ô tô", brand: "Kia", model: "Seltos", color: "Xanh đậm",
    owner: "Lê Hoàng Phúc", status: "Cần xác minh", station: "WashConnect Đà Lạt", lastService: "11/06/2025 · 17:25",
    customers: [{ id: "KH-20503", name: "Lê Hoàng Phúc", role: "Chủ sở hữu", phone: "•••• •• 1629" }],
    visits: [{ id: "SV-60944", date: "11/06/2025 · 17:25", station: "WashConnect Đà Lạt", customer: "Lê Hoàng Phúc", service: "Rửa xe tiêu chuẩn", amount: 120000 }],
  },
];

const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} ₫`;

function SampleNotice() {
  return <div className="mb-5 flex items-start gap-3 rounded-xl border border-[#dfcfaa] bg-[#fbf6e9] px-4 py-3 text-[#695b3b]" role="status" data-testid="sample-data-notice"><span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#e9d9ae] text-[10px] font-bold">i</span><div><p className="text-xs font-bold tracking-wide">Giao diện mẫu · chưa kết nối dữ liệu</p><p className="mt-0.5 text-[11px] leading-4 text-[#81724d]">Thông tin phương tiện và lượt dịch vụ chỉ là dữ liệu giả lập trên thiết bị.</p></div></div>;
}

function Stat({ label, value, caption, icon: Icon, testId }: { label: string; value: string; caption: string; icon: typeof CarFront; testId: string }) {
  return <div className="rounded-xl border border-[#dce7e5] bg-[#fffefa] p-4" data-testid={testId}><div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-[.12em] text-[#788a85]">{label}</span><Icon className="h-4 w-4 text-[#47847b]" /></div><p className="mt-3 font-mono text-xl font-semibold tracking-[-.04em] text-[#294447]">{value}</p><p className="mt-1 text-[11px] text-[#81918c]">{caption}</p></div>;
}

export function VehicleMasterPrototype() {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("Tất cả loại xe");
  const [stationFilter, setStationFilter] = useState("Tất cả trạm");
  const [statusFilter, setStatusFilter] = useState("Tất cả trạng thái");
  const [selectedId, setSelectedId] = useState(vehicles[0].id);
  const [activeTab, setActiveTab] = useState("overview");
  const [dialogOpen, setDialogOpen] = useState(false);
  const selected = vehicles.find((vehicle) => vehicle.id === selectedId) ?? vehicles[0];
  const stations = useMemo(() => [...new Set(vehicles.map((vehicle) => vehicle.station))], []);
  const filtered = useMemo(() => vehicles.filter((vehicle) => {
    const text = `${vehicle.plate} ${vehicle.brand} ${vehicle.model} ${vehicle.owner} ${vehicle.id}`.toLowerCase();
    return text.includes(query.toLowerCase()) && (typeFilter === "Tất cả loại xe" || vehicle.type === typeFilter) && (stationFilter === "Tất cả trạm" || vehicle.station === stationFilter) && (statusFilter === "Tất cả trạng thái" || vehicle.status === statusFilter);
  }), [query, typeFilter, stationFilter, statusFilter]);

  const chooseVehicle = (id: string) => { setSelectedId(id); setActiveTab("overview"); };

  return (
    <Module>
      <SampleNotice />
      <div className="mb-6 flex flex-col justify-between gap-4 border-b border-[#d9e5e3] pb-5 lg:flex-row lg:items-end">
        <div><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-[#187276]"><span className="h-1.5 w-1.5 rounded-full bg-[#35a596]" />Master data / Customer & vehicle</div><h1 className="text-[clamp(1.8rem,3vw,2.55rem)] font-semibold leading-tight tracking-[-.045em] text-[#1b3035]">Vehicle master</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[#687d81]">Tra cứu định danh phương tiện, các vai trò khách hàng và hành trình dịch vụ xuyên trạm.</p></div>
        <div className="flex items-center gap-2 rounded-lg border border-[#dce7e5] bg-[#fffefa] px-3 py-2 text-[11px] text-[#627a76]"><ShieldCheck className="h-4 w-4 text-[#388379]" /> Phạm vi: toàn hệ thống</div>
      </div>

      <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Tổng quan danh mục phương tiện">
        <Stat label="Phương tiện" value={String(vehicles.length).padStart(2, "0")} caption="Hồ sơ trong bộ mẫu" icon={CarFront} testId="metric-vehicle-total" />
        <Stat label="Xe hoạt động" value={String(vehicles.filter((vehicle) => vehicle.status === "Đang hoạt động").length).padStart(2, "0")} caption="Trạng thái đang hoạt động" icon={CheckCircle2} testId="metric-vehicle-active" />
        <Stat label="Lượt hoàn tất" value={String(vehicles.reduce((sum, vehicle) => sum + vehicle.visits.length, 0)).padStart(2, "0")} caption="Lượt dịch vụ minh họa" icon={Clock3} testId="metric-vehicle-visits" />
        <Stat label="Trạm trong mẫu" value={String(stations.length).padStart(2, "0")} caption="Có liên kết lịch sử" icon={MapPin} testId="metric-vehicle-stations" />
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(360px,.92fr)]">
        <Panel className="overflow-hidden">
          <div className="border-b border-[#e4ece9] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#47847b]">Danh mục xe toàn quốc</p><h2 className="mt-1 text-base font-semibold text-[#263f41]">Hồ sơ phương tiện</h2></div><span className="rounded-md bg-[#edf5f2] px-2 py-1 font-mono text-[11px] font-semibold text-[#417a71]" data-testid="text-vehicle-count">{filtered.length} / {vehicles.length}</span></div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <label className="relative sm:col-span-2"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Biển số, mã xe hoặc khách hàng" aria-label="Tìm phương tiện mẫu" data-testid="input-search-vehicles" className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df]" /></label>
              <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Lọc theo loại xe" data-testid="select-vehicle-type" className="h-9 min-w-0 rounded-lg border border-[#d5e1de] bg-white px-2.5 text-[11px] text-[#536c69]"><option>Tất cả loại xe</option><option>Ô tô</option><option>Xe máy</option><option>Xe thương mại</option></select>
              <select value={stationFilter} onChange={(event) => setStationFilter(event.target.value)} aria-label="Lọc theo trạm" data-testid="select-vehicle-station" className="h-9 min-w-0 rounded-lg border border-[#d5e1de] bg-white px-2.5 text-[11px] text-[#536c69]"><option>Tất cả trạm</option>{stations.map((station) => <option key={station}>{station}</option>)}</select>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Lọc theo trạng thái xe" data-testid="select-vehicle-status" className="h-9 min-w-0 rounded-lg border border-[#d5e1de] bg-white px-2.5 text-[11px] text-[#536c69] sm:col-span-2"><option>Tất cả trạng thái</option><option>Đang hoạt động</option><option>Cần xác minh</option></select>
            </div>
          </div>
          <div className="divide-y divide-[#edf1ef]" data-testid="vehicle-list">
            {filtered.map((vehicle) => {
              const active = selected.id === vehicle.id;
              return <button key={vehicle.id} type="button" onClick={() => chooseVehicle(vehicle.id)} aria-pressed={active} data-testid={`button-select-vehicle-${vehicle.id}`} className={`flex w-full items-start gap-3 p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#79b9b4] sm:items-center sm:px-5 ${active ? "bg-[#edf7f2]" : "bg-[#fffefa] hover:bg-[#f8fbf9]"}`}>
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${active ? "bg-[#d9eee4] text-[#3b8174]" : "bg-[#eef3f0] text-[#708983]"}`}><CarFront className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2"><span className="font-mono text-sm font-bold tracking-wide text-[#31575a]" data-testid={`text-vehicle-plate-${vehicle.id}`}>{vehicle.plate}</span><span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${vehicle.status === "Đang hoạt động" ? "bg-[#edf6f0] text-[#4b806a]" : "bg-[#fbf5e6] text-[#896f34]"}`} data-testid={`status-vehicle-${vehicle.id}`}>{vehicle.status}</span></span>
                  <span className="mt-1 block truncate text-xs text-[#6f827d]">{vehicle.brand} {vehicle.model} · {vehicle.color} · {vehicle.type}</span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#899893]"><span>{vehicle.owner}</span><span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{vehicle.station.replace("WashConnect ", "")}</span></span>
                </span>
                <ChevronRight className={`mt-1 h-4 w-4 shrink-0 ${active ? "text-[#43877c]" : "text-[#a8b6b1]"}`} />
              </button>;
            })}
            {!filtered.length && <div className="px-5 py-14 text-center" data-testid="vehicle-empty-state"><CarFront className="mx-auto h-7 w-7 text-[#9aafaa]" /><p className="mt-3 text-sm font-semibold text-[#526966]">Không tìm thấy phương tiện</p><p className="mt-1 text-xs text-[#83938f]">Thử điều chỉnh từ khóa hoặc bộ lọc.</p></div>}
          </div>
          <div className="border-t border-[#e5ece9] px-4 py-3 text-[10px] text-[#879792]">Danh sách được tạo riêng cho bản xem trước, không thay đổi dữ liệu hệ thống.</div>
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel className="overflow-hidden">
            <div className="relative overflow-hidden bg-[#eaf3ef] p-5 sm:p-6">
              <div className="pointer-events-none absolute -right-7 -top-20 h-56 w-56 rounded-full border border-[#cbded5] before:absolute before:inset-7 before:rounded-full before:border before:border-[#cbded5] after:absolute after:inset-14 after:rounded-full after:border after:border-[#cbded5]" />
              <div className="relative flex items-start justify-between gap-3">
                <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#47847b]">Vehicle profile · {selected.id}</p><h2 className="mt-2 font-mono text-[clamp(1.55rem,3vw,2rem)] font-semibold tracking-[.015em] text-[#203b3d]" data-testid="text-selected-vehicle-plate">{selected.plate}</h2><p className="mt-1 text-sm text-[#627976]" data-testid="text-selected-vehicle-model">{selected.brand} {selected.model} <span className="text-[#a0b0aa]">·</span> {selected.color}</p></div>
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#d0e1d8] bg-[#f6faf7] text-[#3e8377]"><CarFront className="h-6 w-6" /></span>
              </div>
              <div className="relative mt-5 flex flex-wrap gap-2"><span className="rounded-full border border-[#d0e1d8] bg-[#f6faf7] px-2.5 py-1 text-[10px] font-semibold text-[#52726a]" data-testid="text-selected-vehicle-type">{selected.type}</span><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${selected.status === "Đang hoạt động" ? "bg-[#dcefe4] text-[#457861]" : "bg-[#f5ebd1] text-[#826a31]"}`} data-testid="status-selected-vehicle">{selected.status}</span></div>
            </div>
            <div className="grid grid-cols-2 divide-x divide-y divide-[#e6eeea] bg-[#fffefa] sm:grid-cols-2">
              <div className="px-4 py-3.5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#84938f]">Chủ sở hữu</p><p className="mt-1 truncate text-xs font-semibold text-[#415f5d]" data-testid="text-vehicle-owner">{selected.owner}</p></div>
              <div className="px-4 py-3.5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#84938f]">Loại phương tiện</p><p className="mt-1 text-xs font-semibold text-[#415f5d]">{selected.type}</p></div>
              <div className="px-4 py-3.5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#84938f]">Trạm thường ghé</p><p className="mt-1 truncate text-xs font-semibold text-[#415f5d]" data-testid="text-vehicle-home-station">{selected.station}</p></div>
              <div className="px-4 py-3.5"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#84938f]">Lần rửa gần nhất</p><p className="mt-1 text-xs font-semibold text-[#415f5d]" data-testid="text-vehicle-last-service">{selected.lastService}</p></div>
            </div>
          </Panel>

          <Panel className="overflow-hidden">
            <div className="flex gap-1 overflow-x-auto border-b border-[#e4ece9] px-3 pt-3" role="tablist" aria-label="Các mục hồ sơ phương tiện" data-testid="vehicle-profile-tabs">{[
              ["overview", "Overview"], ["vehicle-information", "Vehicle Information"], ["customers", "Owner / Customer"],
              ["history", "Service History"], ["wash-orders", "Wash Orders"], ["sites-visited", "Wash Sites Visited"],
              ["programs", "Programs & Packages"], ["transactions", "Transactions"], ["anpr", "ANPR History"],
              ["activity", "Vehicle Activity Timeline"],
            ].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)} data-testid={`tab-vehicle-${id}`} className={`whitespace-nowrap rounded-t-lg border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${activeTab === id ? "border-[#338579] text-[#26786e]" : "border-transparent text-[#7b8b87] hover:text-[#456c67]"}`}>{label}</button>)}</div>
            <div className="p-4 sm:p-5" role="tabpanel" data-testid={`panel-vehicle-${activeTab}`}>
              {activeTab === "overview" && <div className="space-y-5"><section><div className="mb-3 flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#47847b]">Mối quan hệ</p><h3 className="mt-1 text-base font-semibold text-[#2c4547]">Khách hàng liên kết</h3></div><button type="button" onClick={() => setActiveTab("customers")} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#398077]" data-testid="button-see-vehicle-customers">Xem chi tiết <ArrowUpRight className="h-3.5 w-3.5" /></button></div>
                <div className="space-y-2">{selected.customers.slice(0, 2).map((customer) => <div key={`${customer.id}-${customer.role}`} className="flex items-center gap-3 rounded-xl border border-[#e2ebe7] bg-[#fbfdfb] p-3" data-testid={`card-vehicle-customer-${customer.id}`}><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#edf4f0] text-[#5a8178]"><UsersRound className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-[#405b59]">{customer.name}</span><span className="mt-1 block text-[10px] text-[#82918d]">{customer.id} · {customer.phone}</span></span><span className="rounded-full bg-[#edf6f0] px-2 py-1 text-[9px] font-semibold text-[#4b806a]">{customer.role}</span></div>)}</div>
                </section><section className="rounded-xl border border-[#e3ebe7] bg-[#f8fbf9] p-4"><div className="flex items-center gap-2"><Wrench className="h-4 w-4 text-[#47847b]" /><h3 className="text-sm font-semibold text-[#385653]">Tình trạng hồ sơ</h3></div><p className="mt-2 text-xs leading-5 text-[#718481]">{selected.status === "Đang hoạt động" ? "Hồ sơ mẫu đang được gắn với các lượt dịch vụ hoàn tất." : "Bản ghi minh họa cần được rà soát thông tin liên kết."} Trạng thái không được gửi hoặc lưu lên hệ thống.</p></section></div>}
              {activeTab === "customers" && <div className="space-y-3">{selected.customers.map((customer) => <div key={`${customer.id}-${customer.role}`} className="flex flex-col gap-3 rounded-xl border border-[#e1ebe6] p-4 sm:flex-row sm:items-center" data-testid={`vehicle-linked-customer-${customer.id}`}><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf3ef] text-[#47847b]"><UsersRound className="h-5 w-5" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-[#405b59]" data-testid={`text-linked-customer-${customer.id}`}>{customer.name}</p><p className="mt-1 text-xs text-[#7c8d89]">{customer.id} · {customer.phone}</p></div><div className="flex items-center justify-between gap-3"><span className="rounded-full bg-[#edf6f0] px-2.5 py-1 text-[10px] font-semibold text-[#4b806a]">{customer.role}</span><Link href="/customers" className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#428078]" data-testid={`link-linked-customer-${customer.id}`}>Hồ sơ <ArrowUpRight className="h-3 w-3" /></Link></div></div>)}</div>}
              {activeTab === "history" && <div className="space-y-3">{selected.visits.map((visit) => <article key={visit.id} className="rounded-xl border border-[#e2ebe7] bg-[#fcfdfb] p-3.5" data-testid={`card-vehicle-visit-${visit.id}`}><div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start"><div><p className="text-sm font-semibold text-[#405b59]">{visit.service}</p><p className="mt-1 inline-flex items-center gap-1.5 text-[10px] text-[#82918d]"><MapPin className="h-3 w-3" />{visit.station}</p></div><span className="font-mono text-xs font-semibold text-[#52706c]">{money(visit.amount)}</span></div><div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-[#ebf0ed] pt-2.5 text-[10px] text-[#80908b]"><span className="inline-flex items-center gap-1.5"><Clock3 className="h-3 w-3" />{visit.date}</span><span>Khách hàng: {visit.customer}</span><span className="font-mono">{visit.id}</span></div></article>)}</div>}
              {activeTab === "vehicle-information" && <div className="grid gap-3 sm:grid-cols-2" data-testid="vehicle-information-fields">{[["Vehicle ID", selected.id], ["License Plate", selected.plate], ["Vehicle Type", selected.type], ["Brand", selected.brand], ["Model", selected.model], ["Color", selected.color], ["Registration Status", selected.status], ["Last Wash", selected.lastService], ["Province", selected.station.includes("Ninh Kiều") ? "Cần Thơ" : selected.station.includes("Đà Lạt") ? "Lâm Đồng" : "TP. Hồ Chí Minh"], ["Partner", "An Phúc Mobility · fixture"]].map(([label, value]) => <div key={label} className="rounded-lg border border-[#e2ebe7] bg-[#fbfdfb] p-3" data-testid={`vehicle-field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}><p className="text-[9px] font-bold uppercase tracking-wide text-[#84938e]">{label}</p><p className="mt-1 break-words text-xs font-semibold text-[#4c6962]">{value}</p></div>)}</div>}
              {activeTab === "wash-orders" && <div className="space-y-3" data-testid="vehicle-wash-orders">{selected.visits.map((visit, index) => <article key={visit.id} className="rounded-xl border border-[#e2ebe7] p-4" data-testid={`vehicle-wash-order-${visit.id}`}><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-mono text-[10px] text-[#82918d]">WO-S{visit.id.slice(-5)}</p><h3 className="mt-1 text-sm font-semibold text-[#405b59]">{visit.service}</h3><p className="mt-1 text-[10px] text-[#82918d]">{visit.date} · {visit.station}</p></div><span className="rounded-full bg-[#edf6f0] px-2.5 py-1 text-[9px] font-bold text-[#4b806a]">Hoàn tất · fixture</span></div><div className="mt-3 grid grid-cols-2 gap-3 border-t border-[#ebf0ed] pt-3 text-[10px]"><span className="text-[#80908b]">Khách: <b className="text-[#526e68]">{visit.customer}</b></span><span className="text-right font-mono text-[#526e68]">{money(visit.amount)}</span></div></article>)}</div>}
              {activeTab === "sites-visited" && <div className="grid gap-3 sm:grid-cols-2" data-testid="vehicle-sites-visited">{[...new Set(selected.visits.map((visit) => visit.station))].map((station, index) => <button key={station} type="button" onClick={() => setActiveTab("history")} className="flex items-center gap-3 rounded-xl border border-[#e2ebe7] bg-[#fbfdfb] p-4 text-left hover:border-[#b8d6ca]" data-testid={`button-vehicle-site-visited-${index}`}><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf3ef] text-[#47847b]"><MapPin className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[#405b59]">{station}</span><span className="mt-1 block text-[10px] text-[#82918d]">Địa điểm đã ghé trong bộ mẫu</span></span><span className="font-mono text-[10px] text-[#66857c]">{selected.visits.filter((visit) => visit.station === station).length} lượt</span></button>)}</div>}
              {activeTab === "programs" && <div className="grid gap-3 md:grid-cols-2" data-testid="vehicle-programs-packages"><article className="rounded-xl border border-[#e2ebe7] bg-white p-4"><p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#47847b]">Gói dịch vụ · fixture</p><h3 className="mt-2 text-sm font-semibold text-[#405b59]">Gói rửa linh hoạt 05 lượt</h3><p className="mt-2 text-xs text-[#7b8c87]">2 lượt sử dụng cho xe này · còn 3 lượt mẫu</p><p className="mt-3 text-[10px] text-[#879590]">Không đại diện quyền lợi của khách hàng thực.</p></article><article className="rounded-xl border border-[#e2ebe7] bg-white p-4"><p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#47847b]">Chương trình tương thích</p><h3 className="mt-2 text-sm font-semibold text-[#405b59]">Chăm sóc định kỳ</h3><p className="mt-2 text-xs text-[#7b8c87]">Áp dụng cho {selected.type.toLocaleLowerCase("vi")} · trạng thái minh họa</p><p className="mt-3 text-[10px] text-[#879590]">Dữ liệu hư cấu, không có quyền lợi được cấp.</p></article></div>}
              {activeTab === "transactions" && <div className="overflow-x-auto" data-testid="vehicle-transactions"><table className="w-full min-w-[600px] text-left"><thead><tr className="bg-[#f2f7f5] text-[9px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Transaction</th><th className="px-4 py-3">Service</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3">Status</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{selected.visits.map((visit) => <tr key={visit.id} data-testid={`vehicle-transaction-${visit.id}`}><td className="px-4 py-3 font-mono text-[10px] text-[#58736e]">TX-S{visit.id.slice(-5)}</td><td className="px-4 py-3 text-xs text-[#687d77]">{visit.service}</td><td className="px-4 py-3 text-xs text-[#687d77]">{visit.customer}</td><td className="px-4 py-3 text-right font-mono text-xs">{money(visit.amount)}</td><td className="px-4 py-3 text-[9px] font-bold text-[#4b806a]">Đã ghi nhận · mẫu</td></tr>)}</tbody></table></div>}
              {activeTab === "anpr" && <div className="space-y-4" data-testid="vehicle-anpr-history"><div className="flex items-start gap-3 rounded-xl border border-[#dfcfaa] bg-[#fbf6e9] p-4 text-[#695b3b]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="text-xs font-bold">ANPR History · fixture only</p><p className="mt-1 text-[10px] leading-5">WashConnect không xác nhận tích hợp nhận diện biển số trên trang mẫu này. Các sự kiện bên dưới là giả lập.</p></div></div>{selected.visits.map((visit, index) => <article key={visit.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e2ebe7] p-4" data-testid={`vehicle-anpr-event-${index}`}><div><p className="font-mono text-sm font-semibold text-[#31575a]">{selected.plate}</p><p className="mt-1 text-[10px] text-[#82918d]">{visit.station} · {visit.date}</p></div><div className="text-right"><span className="rounded-full bg-[#edf6f0] px-2 py-1 text-[9px] font-bold text-[#4b806a]">Match mẫu</span><p className="mt-1 text-[9px] text-[#91a09c]">Độ tin cậy không có ý nghĩa thực</p></div></article>)}</div>}
              {activeTab === "activity" && <div className="space-y-3" data-testid="vehicle-activity-timeline">{[
                ["18/06/2025 · 09:42", "Hoàn tất dịch vụ", selected.station],
                ["02/06/2025 · 16:18", "Cập nhật liên kết khách hàng", selected.owner],
                ["15/02/2025 · 08:30", "Tạo hồ sơ phương tiện", "Bản ghi mẫu"],
              ].map(([date, title, detail], index) => <article key={title} className="flex gap-3 rounded-xl border border-[#e2ebe7] bg-white p-4" data-testid={`vehicle-activity-${index}`}><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#57a58d] ring-4 ring-[#edf6f0]" /><div className="min-w-0 flex-1"><div className="flex flex-wrap justify-between gap-2"><p className="text-xs font-semibold text-[#405b59]">{title}</p><span className="text-[10px] text-[#82918d]">{date}</span></div><p className="mt-1 text-[10px] text-[#879590]">{detail}</p></div></article>)}</div>}
            </div>
          </Panel>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-[#8a9b96]"><span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" /> Trạm thường ghé: {selected.station}</span><button type="button" onClick={() => setDialogOpen(true)} className="rounded-md px-2 py-1 font-medium text-[#62817b] hover:bg-[#eaf3ef]" data-testid="button-vehicle-data-note">Ghi chú dữ liệu mẫu</button></div>
        </div>
      </div>
      {dialogOpen && <Dialog title="Ghi chú dữ liệu mẫu" onClose={() => setDialogOpen(false)}><div className="space-y-4"><div className="rounded-lg border border-[#dfe9e4] bg-[#f8fbf9] p-3.5 text-sm leading-6 text-[#647a76]" data-testid="vehicle-sample-dialog-content">Biển số, chủ sở hữu, trạm và lịch sử trên trang này được dựng sẵn để xem trước quan hệ phương tiện. Không có thay đổi nào được lưu.</div><button type="button" onClick={() => setDialogOpen(false)} className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#176c70] px-4 text-sm font-semibold text-white hover:bg-[#105b60]" data-testid="button-close-vehicle-note"><CheckCircle2 className="h-4 w-4" /> Đã hiểu</button></div></Dialog>}
    </Module>
  );
}

export default VehicleMasterPrototype;
