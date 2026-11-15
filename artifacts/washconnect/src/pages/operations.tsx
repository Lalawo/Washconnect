import { useEffect, useMemo, useState } from "react";
import {
  Activity, AlertTriangle, ArrowRight, Check, CheckCircle2, CircleDollarSign,
  ClipboardCheck, Clock3, Droplets, Edit3, Gauge, History, KeyRound, Plus,
  RefreshCw, Search, ShieldCheck, Sparkles, UserRound, X
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type VehicleType = "motorcycle" | "car" | "commercial";
type VisitStatus = "waiting" | "assigned" | "washing" | "quality" | "ready" | "handed" | "exited";
type Service = { id: string; name: string; description: string; price: number; types: VehicleType[]; modes: Visit["mode"][] };
type Visit = {
  id: string; plate: string; confidence: number; arrivedAt: string; lane: string; type: VehicleType;
  customer: string; customerKind: "customer" | "walkin"; mode: "manual" | "self" | "automatic";
  services: string[]; status: VisitStatus; paymentMethod: "cash" | "qr" | "package" | "corporate";
  paid: boolean; orderConfirmed: boolean; packageHeld: boolean; handoverConfirmed: boolean;
  reworkCount: number; notes: string[];
};

const services: Service[] = [
  { id: "quick", name: "Rửa nhanh", description: "Ngoại thất cơ bản", price: 45000, types: ["motorcycle", "car"], modes: ["manual"] },
  { id: "premium", name: "Rửa & chăm sóc", description: "Ngoại thất + hút bụi", price: 125000, types: ["car"], modes: ["manual"] },
  { id: "motor-detail", name: "Vệ sinh xe máy", description: "Rửa thân xe, làm sạch vành", price: 35000, types: ["motorcycle"], modes: ["manual"] },
  { id: "underbody", name: "Rửa gầm xe", description: "Làm sạch gầm & bánh xe", price: 85000, types: ["car", "commercial"], modes: ["manual"] },
  { id: "fleet", name: "Rửa xe thương mại", description: "Khoang lớn · quy trình thủ công", price: 240000, types: ["commercial"], modes: ["manual"] },
  { id: "self-program", name: "Chương trình tự phục vụ", description: "Xịt áp lực · bọt tuyết · tráng nước", price: 30000, types: ["motorcycle", "car"], modes: ["self"] },
  { id: "automatic-basic", name: "Chương trình rửa tự động", description: "Chỉ dành cho xe phù hợp giới hạn máy", price: 90000, types: ["car"], modes: ["automatic"] },
];
const statusLabels: Record<VisitStatus, string> = { waiting: "Chờ tiếp nhận", assigned: "Đã phân công", washing: "Đang rửa", quality: "Kiểm tra chất lượng", ready: "Chờ bàn giao", handed: "Đã bàn giao", exited: "Đã rời trạm" };
const typeLabels: Record<VehicleType, string> = { motorcycle: "Xe máy", car: "Ô tô", commercial: "Xe thương mại" };
const modeLabels = { manual: "Thủ công", self: "Tự phục vụ", automatic: "Tự động" };
const paymentLabels = { cash: "Tiền mặt", qr: "QR mô phỏng", package: "Gói thành viên", corporate: "Công nợ doanh nghiệp" };
const seed: Visit[] = [
  { id: "WC-2408", plate: "51K-843.26", confidence: 98, arrivedAt: "09:42", lane: "Làn 01", type: "car", customer: "Nguyễn Minh Anh", customerKind: "customer", mode: "manual", services: ["premium"], status: "washing", paymentMethod: "qr", paid: false, orderConfirmed: true, packageHeld: false, handoverConfirmed: false, reworkCount: 0, notes: [] },
  { id: "WC-2407", plate: "59X2-184.75", confidence: 71, arrivedAt: "09:38", lane: "Làn 02", type: "motorcycle", customer: "Khách vãng lai", customerKind: "walkin", mode: "self", services: ["motor-detail"], status: "waiting", paymentMethod: "cash", paid: false, orderConfirmed: false, packageHeld: false, handoverConfirmed: false, reworkCount: 0, notes: [] },
  { id: "WC-2406", plate: "51D-208.19", confidence: 95, arrivedAt: "09:26", lane: "Làn 01", type: "commercial", customer: "An Phát Logistics", customerKind: "customer", mode: "manual", services: ["fleet", "underbody"], status: "quality", paymentMethod: "corporate", paid: true, orderConfirmed: true, packageHeld: false, handoverConfirmed: false, reworkCount: 0, notes: [] },
  { id: "WC-2405", plate: "60A-772.04", confidence: 99, arrivedAt: "09:14", lane: "Làn 03", type: "car", customer: "Lê Quang Huy", customerKind: "customer", mode: "automatic", services: ["quick"], status: "ready", paymentMethod: "package", paid: true, orderConfirmed: true, packageHeld: true, handoverConfirmed: false, reworkCount: 0, notes: [] },
];
const storeKey = "washconnect-operations-v1";
const money = (n: number) => new Intl.NumberFormat("vi-VN").format(n) + " ₫";
const openStatus = (s: VisitStatus) => s !== "exited";
const compatibleServices = (type: VehicleType, mode: Visit["mode"]) =>
  services.filter(service => service.types.includes(type) && service.modes.includes(mode));

export default function Operations() {
  const [visits, setVisits] = useState<Visit[]>(() => {
    try { const saved = localStorage.getItem(storeKey); return saved ? JSON.parse(saved) as Visit[] : seed; } catch { return seed; }
  });
  const [selectedId, setSelectedId] = useState<string>(() => {
    try { const saved = localStorage.getItem(storeKey); const parsed = saved ? JSON.parse(saved) as Visit[] : seed; return parsed[0]?.id ?? ""; } catch { return seed[0].id; }
  });
  const [filter, setFilter] = useState<"all" | "incoming" | "active" | "done">("all");
  const [search, setSearch] = useState("");
  const [arrivalOpen, setArrivalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [toast, setToast] = useState("");
  const [draft, setDraft] = useState({ plate: "51H-628.43", confidence: "86", lane: "Làn 01", type: "car" as VehicleType, customer: "Khách vãng lai", customerKind: "walkin" as "customer" | "walkin", mode: "manual" as Visit["mode"], services: [] as string[], paymentMethod: "cash" as Visit["paymentMethod"] });
  useEffect(() => { localStorage.setItem(storeKey, JSON.stringify(visits)); }, [visits]);
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(""), 2800); return () => window.clearTimeout(t); }, [toast]);

  const selected = visits.find(v => v.id === selectedId) ?? visits[0];
  const filtered = useMemo(() => visits.filter(v => {
    const matches = `${v.plate} ${v.customer} ${v.id}`.toLowerCase().includes(search.toLowerCase());
    return matches && (filter === "all" || (filter === "incoming" ? v.status === "waiting" : filter === "active" ? ["assigned", "washing", "quality", "ready"].includes(v.status) : ["handed", "exited"].includes(v.status)));
  }).sort((a,b) => b.arrivedAt.localeCompare(a.arrivedAt)), [visits, filter, search]);
  const duplicate = selected ? visits.some(v => v.id !== selected.id && v.plate.replace(/\W/g, "").toUpperCase() === selected.plate.replace(/\W/g, "").toUpperCase() && openStatus(v.status) && v.orderConfirmed) : false;
  const selectedServices = selected ? services.filter(s => selected.services.includes(s.id)) : [];
  const total = selectedServices.reduce((sum, item) => sum + item.price, 0);
  const activeCount = visits.filter(v => !["handed", "exited"].includes(v.status)).length;
  const updateVisit = (id: string, patch: Partial<Visit>) => setVisits(prev => prev.map(v => v.id === id ? { ...v, ...patch } : v));
  const addNote = (id: string, note: string) => setVisits(prev => prev.map(v => v.id === id ? { ...v, notes: [...v.notes, `${new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · ${note}`] } : v));
  const createArrival = () => {
    const plate = draft.plate.trim().toUpperCase();
    if (!plate) { setToast("Vui lòng nhập biển số trước khi tạo lượt."); return; }
    if (visits.some(v => v.id !== editingId && v.plate.replace(/\W/g, "") === plate.replace(/\W/g, "") && openStatus(v.status))) { setToast("Biển số này đã có lượt đang mở. Hãy chọn lượt hiện có."); return; }
    if (editingId) {
      const editing = visits.find(v => v.id === editingId);
      if (!editing) return;
      updateVisit(editingId, {
        plate,
        confidence: Math.max(0, Math.min(100, Number(draft.confidence) || 0)),
        lane: draft.lane,
        type: draft.type,
        customer: draft.customerKind === "walkin" ? "Khách vãng lai" : draft.customer,
        customerKind: draft.customerKind,
        mode: draft.mode,
        paymentMethod: draft.paymentMethod,
        services: editing.services.filter(id => compatibleServices(draft.type, draft.mode).some(s => s.id === id)),
      });
      setArrivalOpen(false); setEditingId(null); setToast("Đã cập nhật thông tin lượt xe."); return;
    }
    const id = `WC-${Math.floor(2409 + Math.random() * 5000)}`;
    const visit: Visit = { id, plate, confidence: Math.max(0, Math.min(100, Number(draft.confidence) || 0)), arrivedAt: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }), lane: draft.lane, type: draft.type, customer: draft.customerKind === "walkin" ? "Khách vãng lai" : draft.customer, customerKind: draft.customerKind, mode: draft.mode, services: draft.services.filter(id => compatibleServices(draft.type, draft.mode).some(s => s.id === id)), status: "waiting", paymentMethod: draft.paymentMethod, paid: false, orderConfirmed: false, packageHeld: false, handoverConfirmed: false, reworkCount: 0, notes: ["Lượt vào mô phỏng · dữ liệu mẫu ANPR"] };
    setVisits(prev => [visit, ...prev]); setSelectedId(id); setArrivalOpen(false); setToast("Đã thêm lượt mô phỏng vào hàng chờ.");
  };
  const confirmOrder = () => {
    if (!selected) return;
    if (selected.confidence < 80) { setToast("Cần xác nhận biển số trước khi tạo đơn."); return; }
    if (duplicate) { setToast("Đã phát hiện đơn đang mở trùng biển số."); return; }
    if (!selected.services.length) { setToast("Chọn ít nhất một dịch vụ phù hợp với loại xe."); return; }
    updateVisit(selected.id, { orderConfirmed: true, status: "assigned", packageHeld: selected.paymentMethod === "package" });
    addNote(selected.id, selected.paymentMethod === "package" ? "Xác nhận đơn · quyền gói được giữ tại bước xác nhận" : "Đơn dịch vụ đã xác nhận");
    setToast(selected.paymentMethod === "package" ? "Đơn xác nhận. Quyền gói được giữ (mô phỏng)." : "Đơn dịch vụ đã xác nhận.");
  };
  const advance = () => {
    if (!selected) return;
    const next: Partial<Record<VisitStatus, VisitStatus>> = { waiting: "assigned", assigned: "washing", washing: "quality", quality: "ready", ready: "handed", handed: "exited" };
    if (selected.status === "waiting" && !selected.orderConfirmed) { setToast("Xác nhận đơn trước khi phân công."); return; }
    if (selected.status === "quality" && !selected.orderConfirmed) { setToast("Chưa có đơn dịch vụ được xác nhận."); return; }
    if (selected.status === "ready" && !selected.paid) { setToast("Chưa ghi nhận thanh toán. Chọn trạng thái thanh toán trước khi bàn giao."); return; }
    if (selected.status === "ready") updateVisit(selected.id, { status: "handed", handoverConfirmed: true });
    else if (selected.status === "handed") { if (!selected.paid || !selected.orderConfirmed || !selected.handoverConfirmed) { setOverrideOpen(true); return; } updateVisit(selected.id, { status: "exited" }); }
    else if (next[selected.status]) updateVisit(selected.id, { status: next[selected.status]! });
    addNote(selected.id, `Trạng thái: ${statusLabels[next[selected.status] ?? selected.status]}`); setToast("Đã cập nhật trạng thái lượt.");
  };
  const forceExit = () => {
    if (!selected || !overrideReason.trim()) { setToast("Nhập lý do xác nhận ngoại lệ để tiếp tục."); return; }
    updateVisit(selected.id, { status: "exited" }); addNote(selected.id, `Rời trạm có ngoại lệ: ${overrideReason.trim()}`); setOverrideOpen(false); setOverrideReason(""); setToast("Đã ghi nhận rời trạm có xác nhận ngoại lệ.");
  };
  const rework = () => { if (!selected) return; updateVisit(selected.id, { status: "washing", reworkCount: selected.reworkCount + 1 }); addNote(selected.id, "Yêu cầu làm lại · không tạo phí mới"); setToast("Đã chuyển về bước rửa để làm lại, không phát sinh đơn/phí mới."); };
  const markPaid = () => { if (!selected) return; updateVisit(selected.id, { paid: true }); addNote(selected.id, `Đã ghi nhận thanh toán mẫu · ${paymentLabels[selected.paymentMethod]}`); setToast("Đã cập nhật trạng thái thanh toán mẫu."); };
  const stageIndex: VisitStatus[] = ["waiting", "assigned", "washing", "quality", "ready", "handed", "exited"];
  const stageAction = selected ? ({ waiting: "Xác nhận & phân công", assigned: "Bắt đầu rửa", washing: "Hoàn tất rửa · kiểm tra", quality: "Đạt kiểm tra", ready: "Xác nhận bàn giao", handed: "Xác nhận xe rời trạm" } as Partial<Record<VisitStatus,string>>)[selected.status] : "";
  const toggleService = (id: string) => selected && !selected.orderConfirmed && updateVisit(selected.id, { services: selected.services.includes(id) ? selected.services.filter(x => x !== id) : [...selected.services, id] });

  return <div className="ops-page space-y-5 pb-8">
    <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
      <div><div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.16em] text-slate-500"><span className="h-2 w-2 rounded-full bg-emerald-500"/>Điều hành · Trạm Thảo Điền</div><h1 className="text-3xl font-semibold tracking-tight text-slate-900">Trung tâm vận hành</h1><p className="mt-1 text-sm text-slate-500">Theo dõi một lượt xe, từ cổng vào đến lúc rời trạm.</p></div>
      <div className="flex flex-wrap items-center gap-2"><span className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500"/>Ca sáng · 07:00–15:00</span><Button onClick={() => setArrivalOpen(true)} className="h-10 gap-2 rounded-lg bg-slate-900 px-4 text-white hover:bg-slate-800" data-testid="button-simulate-arrival"><Plus className="h-4 w-4"/>Mô phỏng xe vào</Button></div>
    </div>
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Metric icon={<Activity className="h-4 w-4"/>} label="Lượt đang xử lý" value={String(activeCount).padStart(2,"0")} detail="Tại trạm hiện tại" tone="blue"/>
      <Metric icon={<Clock3 className="h-4 w-4"/>} label="Đang chờ tiếp nhận" value={String(visits.filter(v=>v.status==="waiting").length).padStart(2,"0")} detail="Cần xác nhận thông tin" tone="amber"/>
      <Metric icon={<ClipboardCheck className="h-4 w-4"/>} label="Chờ kiểm tra / bàn giao" value={String(visits.filter(v=>["quality","ready"].includes(v.status)).length).padStart(2,"0")} detail="Ưu tiên hoàn tất" tone="teal"/>
      <Metric icon={<ShieldCheck className="h-4 w-4"/>} label="Quyền gói đang giữ" value={String(visits.filter(v=>v.packageHeld && v.status!=="exited").length).padStart(2,"0")} detail="Chỉ giữ sau xác nhận đơn" tone="violet"/>
    </div>

    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(320px,0.83fr)_minmax(0,1.67fr)]">
      <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
        <div className="border-b border-slate-100 bg-white p-4">
          <div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Hàng xe tại trạm</h2><p className="mt-0.5 text-xs text-slate-500">Lượt vào và lượt đang thực hiện</p></div><Badge variant="secondary" className="rounded-full bg-slate-100 text-slate-600">{filtered.length} lượt</Badge></div>
          <div className="relative mt-4"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400"/><Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tìm biển số, khách hàng..." className="h-9 rounded-lg border-slate-200 pl-9 text-sm" data-testid="input-queue-search"/></div>
          <div className="mt-3 flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">{([["all","Tất cả"],["incoming","Tiếp nhận"],["active","Đang xử lý"],["done","Hoàn tất"]] as const).map(([key,label])=><button key={key} onClick={()=>setFilter(key)} className={`shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${filter===key?"bg-white text-slate-900 shadow-sm":"text-slate-500 hover:text-slate-800"}`} data-testid={`filter-queue-${key}`}>{label}</button>)}</div>
        </div>
        <div className="max-h-[740px] overflow-y-auto bg-slate-50/60 p-2.5">
          {filtered.length ? filtered.map(v=><button key={v.id} onClick={()=>setSelectedId(v.id)} className={`mb-2 w-full rounded-lg border p-3.5 text-left transition-all ${selectedId===v.id?"border-blue-300 bg-blue-50/70 ring-1 ring-blue-200":"border-slate-200 bg-white hover:border-slate-300"}`} data-testid={`select-visit-${v.id}`}>
            <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="flex items-center gap-2"><span className="font-mono text-[17px] font-bold tracking-wide text-slate-900" data-testid={`plate-${v.id}`}>{v.plate}</span>{v.confidence<80&&<span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">Kiểm tra biển số</span>}</div><p className="mt-1 truncate text-xs text-slate-500">{v.customer} <span className="mx-1">·</span>{typeLabels[v.type]}</p></div><StatusPill status={v.status}/></div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500"><span className="flex items-center gap-1"><Clock3 className="h-3 w-3"/>{v.arrivedAt} · {v.lane}</span><span className="font-medium text-slate-600">{v.id}</span></div>
          </button>) : <div className="py-12 text-center"><div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400"><Search className="h-4 w-4"/></div><p className="text-sm font-medium text-slate-700">Không có lượt phù hợp</p><p className="mt-1 text-xs text-slate-500">Thử bộ lọc khác hoặc mô phỏng xe mới.</p></div>}
        </div>
      </Card>

      {selected ? <div className="min-w-0 space-y-4">
        <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-white p-4 sm:p-5">
            <div className="flex min-w-0 items-center gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Droplets className="h-5 w-5"/></div><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xl font-bold tracking-wide text-slate-900">{selected.plate}</span><StatusPill status={selected.status}/></div><p className="mt-1 text-xs text-slate-500">{selected.id} <span className="mx-1">·</span> Vào lúc {selected.arrivedAt} <span className="mx-1">·</span>{selected.lane}</p></div></div>
            <div className="flex gap-2"><Button variant="outline" size="sm" disabled={selected.orderConfirmed} onClick={()=>{setDraft({...draft, plate:selected.plate, confidence:String(selected.confidence), lane:selected.lane, type:selected.type, customer:selected.customer, customerKind:selected.customerKind, mode:selected.mode, paymentMethod:selected.paymentMethod, services:selected.services});setEditingId(selected.id);setArrivalOpen(true);}} className="h-8 gap-1.5 text-xs" data-testid="button-edit-visit"><Edit3 className="h-3.5 w-3.5"/>{selected.orderConfirmed?"Đơn đã khóa":"Sửa lượt"}</Button></div>
          </div>
          <CardContent className="p-4 sm:p-5">
            {duplicate&&<div className="mb-4 flex gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0"/><span><b>Trùng đơn đang mở:</b> đã có lượt khác dùng biển số này. Không thể xác nhận thêm đơn.</span></div>}
            {selected.confidence<80&&<div className="mb-4 flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-2 text-xs text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0"/><span><b>Độ tin cậy {selected.confidence}%.</b> Kiểm tra và xác nhận biển số trước khi tạo đơn.</span></div><Button size="sm" onClick={()=>{updateVisit(selected.id,{confidence:100});addNote(selected.id,"Nhân viên xác nhận biển số");setToast("Đã xác nhận biển số theo nhân viên.");}} className="h-8 shrink-0 bg-amber-800 text-white hover:bg-amber-900" data-testid="button-confirm-plate"><Check className="mr-1 h-3.5 w-3.5"/>Xác nhận biển số</Button></div>}
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Biển số xe"><div className="flex gap-2"><Input value={selected.plate} disabled={selected.orderConfirmed} onChange={e=>updateVisit(selected.id,{plate:e.target.value.toUpperCase()})} className="h-9 font-mono font-semibold uppercase tracking-wider" data-testid="input-plate-correction"/><span className={`flex shrink-0 items-center rounded-md px-2 text-[10px] font-semibold ${selected.confidence>=80?"bg-emerald-50 text-emerald-700":"bg-amber-50 text-amber-700"}`}>{selected.confidence}% mẫu</span></div></Field>
              <Field label="Phân loại xe"><select value={selected.type} disabled={selected.orderConfirmed} onChange={e=>updateVisit(selected.id,{type:e.target.value as VehicleType, services:selected.services.filter(id=>compatibleServices(e.target.value as VehicleType,selected.mode).some(s=>s.id===id))})} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-blue-200" data-testid="select-vehicle-type">{Object.entries(typeLabels).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></Field>
              <Field label="Khách hàng"><div className="flex gap-2"><select value={selected.customerKind} disabled={selected.orderConfirmed} onChange={e=>updateVisit(selected.id,{customerKind:e.target.value as Visit["customerKind"], customer:e.target.value==="walkin"?"Khách vãng lai":selected.customer})} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-xs" data-testid="select-customer-kind"><option value="walkin">Vãng lai</option><option value="customer">Thành viên</option></select>{selected.customerKind==="customer"&&<Input value={selected.customer} disabled={selected.orderConfirmed} onChange={e=>updateVisit(selected.id,{customer:e.target.value})} className="h-9 min-w-0" placeholder="Tên khách hàng" data-testid="input-customer-name"/>}</div></Field>
              <Field label="Hình thức rửa"><select value={selected.mode} disabled={selected.orderConfirmed} onChange={e=>{const mode=e.target.value as Visit["mode"];updateVisit(selected.id,{mode,services:selected.services.filter(id=>compatibleServices(selected.type,mode).some(s=>s.id===id))});}} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-wash-mode">{Object.entries(modeLabels).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></Field>
            </div>
            <div className="mt-5"><div className="mb-2 flex items-end justify-between"><div><h3 className="text-sm font-semibold text-slate-800">Dịch vụ phù hợp</h3><p className="mt-0.5 text-[11px] text-slate-500">Lọc theo {typeLabels[selected.type].toLowerCase()} và hình thức {modeLabels[selected.mode].toLowerCase()}.</p></div><span className="text-xs font-semibold text-slate-700">{selectedServices.length} đã chọn</span></div>
              <div className="grid gap-2 sm:grid-cols-2">{compatibleServices(selected.type, selected.mode).map(s=><button key={s.id} disabled={selected.orderConfirmed} onClick={()=>toggleService(s.id)} className={`flex items-start justify-between gap-3 rounded-lg border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${selected.services.includes(s.id)?"border-blue-300 bg-blue-50/60":"border-slate-200 bg-white hover:bg-slate-50"}`} data-testid={`toggle-service-${s.id}`}><span className="flex gap-2.5"><span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${selected.services.includes(s.id)?"border-blue-600 bg-blue-600 text-white":"border-slate-300"}`}>{selected.services.includes(s.id)&&<Check className="h-3 w-3"/>}</span><span><span className="block text-xs font-semibold text-slate-800">{s.name}</span><span className="mt-0.5 block text-[10px] text-slate-500">{s.description}</span></span></span><span className="shrink-0 text-xs font-semibold text-slate-700">{money(s.price)}</span></button>)}</div>
            </div>
            <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_auto] sm:items-center"><Field label="Thanh toán mẫu"><select value={selected.paymentMethod} disabled={selected.orderConfirmed} onChange={e=>updateVisit(selected.id,{paymentMethod:e.target.value as Visit["paymentMethod"]})} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-payment-method">{Object.entries(paymentLabels).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></Field><div className="text-right"><p className="text-[10px] uppercase tracking-wide text-slate-500">Tổng đơn mẫu</p><p className="font-mono text-lg font-bold text-slate-900">{money(total)}</p></div></div>
            <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-relaxed text-slate-500"><KeyRound className="mt-0.5 h-3 w-3 shrink-0"/>Không trừ quyền gói khi xe đến. Quyền chỉ được giữ sau khi nhân viên xác nhận đơn; toàn bộ giá trị thanh toán là dữ liệu mô phỏng.</p>
            {!selected.orderConfirmed&&<div className="mt-4 flex flex-wrap justify-end gap-2"><Button onClick={confirmOrder} disabled={selected.confidence<80||duplicate||!selected.services.length} className="h-9 gap-2 rounded-lg bg-blue-700 px-4 text-white hover:bg-blue-800 disabled:opacity-45" data-testid="button-confirm-order"><CheckCircle2 className="h-4 w-4"/>Xác nhận đơn & phân công</Button></div>}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-[1.3fr_.7fr]">
          <Card className="rounded-xl border-slate-200 shadow-sm"><CardContent className="p-4 sm:p-5"><div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Tiến trình lượt xe</h2><p className="mt-0.5 text-xs text-slate-500">Cập nhật thủ công theo vận hành thực tế</p></div><span className="rounded bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-500">{selected.status.toUpperCase()}</span></div>
            <div className="mt-5 flex items-start overflow-x-auto pb-2">{stageIndex.map((stage,i)=>{const done=stageIndex.indexOf(selected.status)>=i;return <div className="relative flex min-w-[75px] flex-1 flex-col items-center" key={stage}><div className={`z-10 flex h-7 w-7 items-center justify-center rounded-full border text-[10px] font-bold ${done?"border-blue-700 bg-blue-700 text-white":"border-slate-200 bg-white text-slate-400"}`}>{done&&stage!==selected.status?<Check className="h-3.5 w-3.5"/>:String(i+1).padStart(2,"0")}</div>{i<stageIndex.length-1&&<div className={`absolute left-[calc(50%+12px)] top-3.5 h-px w-[calc(100%-24px)] ${stageIndex.indexOf(selected.status)>i?"bg-blue-500":"bg-slate-200"}`}/>}<span className={`mt-2 max-w-[74px] text-center text-[9px] leading-tight ${stage===selected.status?"font-bold text-blue-800":"text-slate-500"}`}>{statusLabels[stage]}</span></div>})}</div>
            {selected.reworkCount>0&&<div className="mt-2 flex items-center gap-1.5 text-xs text-amber-700"><RefreshCw className="h-3.5 w-3.5"/>Đã làm lại {selected.reworkCount} lần · không tạo phí mới</div>}
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">{stageAction&&<Button onClick={advance} disabled={!selected.orderConfirmed&&selected.status!=="waiting"} className="h-9 gap-2 bg-slate-900 text-white hover:bg-slate-800" data-testid="button-advance-stage">{stageAction}<ArrowRight className="h-3.5 w-3.5"/></Button>}{selected.status==="quality"&&<Button onClick={rework} variant="outline" className="h-9 gap-2 border-amber-300 text-amber-800 hover:bg-amber-50" data-testid="button-rework"><RefreshCw className="h-3.5 w-3.5"/>Yêu cầu làm lại</Button>}{selected.orderConfirmed&&!selected.paid&&<Button onClick={markPaid} variant="outline" className="h-9 gap-2 border-emerald-300 text-emerald-800 hover:bg-emerald-50" data-testid="button-mark-paid"><CircleDollarSign className="h-4 w-4"/>Ghi nhận đã thanh toán</Button>}{selected.paid&&<span className="inline-flex h-9 items-center gap-1.5 rounded-md bg-emerald-50 px-3 text-xs font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4"/>Đã thanh toán mẫu</span>}</div>
            <p className="mt-3 flex items-center gap-1.5 text-[10px] text-slate-400"><Gauge className="h-3 w-3"/>Trạng thái thiết bị / máy rửa không được kết nối trong bản mô phỏng.</p>
          </CardContent></Card>
          <Card className="rounded-xl border-slate-200 shadow-sm"><CardContent className="p-4 sm:p-5"><div className="flex items-center gap-2"><History className="h-4 w-4 text-slate-500"/><h2 className="font-semibold text-slate-900">Ghi chú lượt</h2></div><div className="mt-4 max-h-44 space-y-3 overflow-auto">{selected.notes.length?selected.notes.slice().reverse().map((n,i)=><div className="flex gap-2 text-[11px] leading-relaxed text-slate-600" key={`${n}-${i}`}><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500"/>{n}</div>):<p className="text-xs text-slate-400">Chưa có cập nhật.</p>}</div><div className="mt-4 border-t border-slate-100 pt-3"><div className="flex items-center justify-between text-xs"><span className="text-slate-500">Khách / người nhận</span><span className="font-medium text-slate-800">{selected.customer}</span></div><div className="mt-2 flex items-center justify-between text-xs"><span className="text-slate-500">Thanh toán</span><span className={`font-medium ${selected.paid?"text-emerald-700":"text-amber-700"}`}>{paymentLabels[selected.paymentMethod]} · {selected.paid?"Đã trả":"Chưa trả"}</span></div></div></CardContent></Card>
        </div>
      </div> : <Card className="flex min-h-[400px] items-center justify-center rounded-xl border-dashed border-slate-300 bg-slate-50"><div className="text-center"><UserRound className="mx-auto mb-3 h-8 w-8 text-slate-400"/><p className="font-semibold text-slate-700">Chọn một lượt xe</p><p className="mt-1 text-xs text-slate-500">Thông tin và tiến trình sẽ hiển thị tại đây.</p></div></Card>}
    </div>

    {arrivalOpen&&<Modal title={editingId?"Chỉnh sửa lượt xe":"Thêm lượt xe mô phỏng"} subtitle="Nhập dữ liệu đến mẫu — không kết nối camera hoặc thiết bị." onClose={()=>{setArrivalOpen(false);setEditingId(null);}}><div className="space-y-4"><div className="rounded-lg border border-blue-100 bg-blue-50/70 p-3 text-xs leading-relaxed text-blue-900"><Sparkles className="mr-1 inline h-3.5 w-3.5"/>Dữ liệu ANPR mẫu có thể chỉnh sửa. Nhân viên xác nhận biển số chưa chắc chắn trước khi tạo đơn.</div><div className="grid gap-3 sm:grid-cols-2"><Field label="Biển số"><Input value={draft.plate} onChange={e=>setDraft({...draft,plate:e.target.value.toUpperCase()})} className="font-mono uppercase" data-testid="input-arrival-plate"/></Field><Field label="Độ tin cậy mẫu (%)"><Input type="number" min="0" max="100" value={draft.confidence} onChange={e=>setDraft({...draft,confidence:e.target.value})} data-testid="input-arrival-confidence"/></Field><Field label="Thời điểm đến"><Input type="text" value={new Date().toLocaleTimeString("vi-VN",{hour:"2-digit",minute:"2-digit"})} readOnly className="bg-slate-50" data-testid="display-arrival-time"/></Field><Field label="Làn vào"><select value={draft.lane} onChange={e=>setDraft({...draft,lane:e.target.value})} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-lane"><option>Làn 01</option><option>Làn 02</option><option>Làn 03</option></select></Field><Field label="Loại xe"><select value={draft.type} onChange={e=>setDraft({...draft,type:e.target.value as VehicleType,services:[]})} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-type">{Object.entries(typeLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field><Field label="Hình thức rửa"><select value={draft.mode} onChange={e=>setDraft({...draft,mode:e.target.value as Visit["mode"]})} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-mode">{Object.entries(modeLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field><Field label="Khách hàng"><select value={draft.customerKind} onChange={e=>setDraft({...draft,customerKind:e.target.value as Visit["customerKind"]})} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-customer-kind"><option value="walkin">Khách vãng lai</option><option value="customer">Thành viên</option></select></Field>{draft.customerKind==="customer"&&<Field label="Tên khách"><Input value={draft.customer} onChange={e=>setDraft({...draft,customer:e.target.value})} placeholder="Tên khách hàng" data-testid="input-arrival-customer"/></Field>}</div><Field label="Thanh toán dự kiến"><select value={draft.paymentMethod} onChange={e=>setDraft({...draft,paymentMethod:e.target.value as Visit["paymentMethod"]})} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-payment">{Object.entries(paymentLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field><div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><Button variant="outline" onClick={()=>{setArrivalOpen(false);setEditingId(null);}} data-testid="button-cancel-arrival">Hủy</Button><Button onClick={createArrival} className="gap-2 bg-blue-700 text-white hover:bg-blue-800" data-testid="button-create-arrival">{editingId?<Check className="h-4 w-4"/>:<Plus className="h-4 w-4"/>}{editingId?"Lưu thay đổi":"Thêm vào hàng chờ"}</Button></div></div></Modal>}
    {overrideOpen&&<Modal title="Xác nhận ngoại lệ rời trạm" subtitle="Đơn chưa đủ điều kiện. Hành động này sẽ được ghi vào lịch sử lượt." onClose={()=>setOverrideOpen(false)}><div className="space-y-4"><div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><AlertTriangle className="mr-1.5 inline h-4 w-4"/>Kiểm tra lại trạng thái thanh toán, đơn dịch vụ và bàn giao trước khi cho xe rời trạm.</div><Field label="Lý do ngoại lệ (bắt buộc)"><textarea value={overrideReason} onChange={e=>setOverrideReason(e.target.value)} className="min-h-20 w-full resize-y rounded-md border border-slate-200 p-3 text-sm outline-none focus:ring-2 focus:ring-amber-200" placeholder="Ví dụ: quản lý xác nhận xử lý ngoài quy trình" data-testid="input-exit-override-reason"/></Field><div className="flex justify-end gap-2"><Button variant="outline" onClick={()=>setOverrideOpen(false)} data-testid="button-cancel-override">Quay lại</Button><Button onClick={forceExit} className="bg-amber-800 text-white hover:bg-amber-900" data-testid="button-confirm-override">Xác nhận ngoại lệ</Button></div></div></Modal>}
    {toast&&<div role="status" className="fixed bottom-5 right-5 z-[100] flex max-w-sm items-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-xl" data-testid="status-toast"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400"/>{toast}<button onClick={()=>setToast("")} className="ml-2 text-slate-300 hover:text-white" aria-label="Đóng thông báo" data-testid="button-dismiss-toast"><X className="h-3.5 w-3.5"/></button></div>}
  </div>;
}

function Metric({icon,label,value,detail,tone}:{icon:React.ReactNode;label:string;value:string;detail:string;tone:string}) { const shades:Record<string,string>={blue:"bg-blue-50 text-blue-700",amber:"bg-amber-50 text-amber-700",teal:"bg-teal-50 text-teal-700",violet:"bg-violet-50 text-violet-700"};return <Card className="rounded-xl border-slate-200 shadow-sm"><CardContent className="flex items-center justify-between gap-2 p-4"><div className="min-w-0"><p className="truncate text-xs font-medium text-slate-500">{label}</p><p className="mt-1 font-mono text-2xl font-bold tracking-tight text-slate-900">{value}</p><p className="mt-0.5 truncate text-[10px] text-slate-400">{detail}</p></div><div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${shades[tone]}`}>{icon}</div></CardContent></Card>; }
function Field({label,children}:{label:string;children:React.ReactNode}) { return <label className="block min-w-0"><span className="mb-1.5 block text-[11px] font-semibold text-slate-600">{label}</span>{children}</label>; }
function StatusPill({status}:{status:VisitStatus}) { const styles:Record<VisitStatus,string>={waiting:"border-amber-200 bg-amber-50 text-amber-800",assigned:"border-sky-200 bg-sky-50 text-sky-800",washing:"border-blue-200 bg-blue-50 text-blue-800",quality:"border-violet-200 bg-violet-50 text-violet-800",ready:"border-teal-200 bg-teal-50 text-teal-800",handed:"border-emerald-200 bg-emerald-50 text-emerald-800",exited:"border-slate-200 bg-slate-100 text-slate-600"};return <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-1 text-[9px] font-semibold ${styles[status]}`} data-testid={`status-${status}`}>{statusLabels[status]}</span>; }
function Modal({title,subtitle,onClose,children}:{title:string;subtitle:string;onClose:()=>void;children:React.ReactNode}) { return <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div role="dialog" aria-modal="true" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6"><div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">{subtitle}</p></div><button onClick={onClose} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Đóng" data-testid="button-close-dialog"><X className="h-4 w-4"/></button></div>{children}</div></div>; }
