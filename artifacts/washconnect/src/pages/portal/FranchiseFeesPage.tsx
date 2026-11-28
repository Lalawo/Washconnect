import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { BadgeCheck, Banknote, CalendarDays, CircleDollarSign, FilePlus2, History, Pencil, Plus, ShieldCheck } from "lucide-react";
import {
  getListFranchiseFeeChargesQueryKey,
  getListFranchiseFeePartnersQueryKey,
  useGenerateFranchiseFeeCharge,
  useListFranchiseFeeCharges,
  useListFranchiseFeePartners,
  useSaveFranchiseFeeSchedule,
  useTransitionFranchiseFeeCharge,
  type FranchiseFeeCharge,
  type FranchiseFeePartner,
} from "@workspace/api-client-react";
import {
  ActionButton, Dialog, errorText, Feedback, FormField, isSuperAdmin, Module, PageHeading,
  Panel, QueryState, SubmitLabel, textInputClass, useNotice, usePortalAuth,
} from "@/components/portal/PortalPrimitives";

type FeeTab = "schedules" | "charges";
type FeeKind = "royalty" | "annual_site_fee";
type FeeAction = "approve" | "mark_paid" | "void";

const feeStatus: Record<string, string> = {
  draft: "Chờ rà soát",
  approved: "Đã duyệt",
  paid: "Đã ghi nhận thanh toán",
  void: "Đã hủy",
};
const feeKindLabel: Record<FeeKind, string> = {
  royalty: "Royalty theo dịch vụ hoàn tất",
  annual_site_fee: "Phí cố định hằng năm theo trạm",
};
const feeStatusStyle: Record<string, string> = {
  draft: "border-amber-200 bg-amber-50 text-amber-800",
  approved: "border-blue-200 bg-blue-50 text-blue-800",
  paid: "border-emerald-200 bg-emerald-50 text-emerald-800",
  void: "border-slate-200 bg-slate-50 text-slate-600",
};
const money = (value: number) => `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(value)} ₫`;
const dateLabel = (value: string) => new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
const inputClass = textInputClass();

function annualPeriod(year: number) {
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

function selectedPeriod(year: number, period: "monthly" | "quarterly" | "annual", segment: number) {
  if (period === "annual") return annualPeriod(year);
  if (period === "quarterly") {
    const startMonth = (segment - 1) * 3;
    const end = new Date(Date.UTC(year, startMonth + 3, 0));
    return {
      start: `${year}-${String(startMonth + 1).padStart(2, "0")}-01`,
      end: `${year}-${String(end.getUTCMonth() + 1).padStart(2, "0")}-${String(end.getUTCDate()).padStart(2, "0")}`,
    };
  }
  const end = new Date(Date.UTC(year, segment, 0));
  return {
    start: `${year}-${String(segment).padStart(2, "0")}-01`,
    end: `${year}-${String(segment).padStart(2, "0")}-${String(end.getUTCDate()).padStart(2, "0")}`,
  };
}

function StatusPill({ value }: { value: string }) {
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold ${feeStatusStyle[value] ?? feeStatusStyle.draft}`}>{feeStatus[value] ?? value}</span>;
}

function Metric({ label, value, icon: Icon, accent = false }: { label: string; value: string; icon: typeof Banknote; accent?: boolean }) {
  return <Panel className={`flex min-w-0 items-center gap-3 p-4 ${accent ? "border-[#c4dfd2] bg-[#f1faf4]" : ""}`}>
    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${accent ? "bg-[#d9efe0] text-[#357655]" : "bg-[#eaf4ef] text-[#388379]"}`}><Icon size={18} /></span>
    <span className="min-w-0"><span className="block truncate text-[10px] font-bold uppercase tracking-[.12em] text-[#82918b]">{label}</span><b className="mt-1 block truncate text-lg font-semibold tracking-[-.03em] text-[#294747]">{value}</b></span>
  </Panel>;
}

function ScheduleDialog({ partner, saving, onClose, onSave }: {
  partner: FranchiseFeePartner;
  saving: boolean;
  onClose: () => void;
  onSave: (data: { royaltyRatePercent: number; royaltyPeriod: "monthly" | "quarterly" | "annual"; annualFeePerSite: number; effectiveFrom: string; effectiveTo: string | null; status: "active" | "suspended"; notes: string }) => void;
}) {
  const existing = partner.schedule;
  const [rate, setRate] = useState(existing ? String(existing.royaltyRatePercent) : "");
  const [period, setPeriod] = useState<"monthly" | "quarterly" | "annual">(existing?.royaltyPeriod ?? "monthly");
  const [annualFee, setAnnualFee] = useState(existing ? String(existing.annualFeePerSite) : "");
  const [effectiveFrom, setEffectiveFrom] = useState(existing?.effectiveFrom ?? new Date().toISOString().slice(0, 10));
  const [effectiveTo, setEffectiveTo] = useState(existing?.effectiveTo ?? "");
  const [status, setStatus] = useState<"active" | "suspended">(existing?.status ?? "active");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [error, setError] = useState("");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedRate = Number(rate);
    const parsedAnnualFee = Number(annualFee);
    if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 100 ||
        !Number.isFinite(parsedAnnualFee) || parsedAnnualFee < 0 || !effectiveFrom ||
        (effectiveTo && effectiveTo < effectiveFrom)) {
      setError("Kiểm tra tỷ lệ, phí theo trạm và khoảng ngày hiệu lực.");
      return;
    }
    setError("");
    onSave({
      royaltyRatePercent: parsedRate,
      royaltyPeriod: period,
      annualFeePerSite: parsedAnnualFee,
      effectiveFrom,
      effectiveTo: effectiveTo || null,
      status,
      notes: notes.trim(),
    });
  };
  return <Dialog title={existing ? `Cập nhật biểu phí · ${partner.partnerName}` : `Thiết lập biểu phí · ${partner.partnerName}`} onClose={onClose}>
    <form onSubmit={submit} className="space-y-4" data-testid="form-franchise-fee-schedule">
      <div className="rounded-xl border border-[#dce9e2] bg-[#f6faf7] p-3 text-xs leading-5 text-[#667d76]">
        <b className="text-[#36554d]">Cơ sở tính đã thống nhất</b>
        <p className="mt-1">Royalty dựa trên giá trị dịch vụ của lượt rửa hoàn tất. Phí cố định là mức hằng năm cho mỗi trạm đang hoạt động. Mức cụ thể do bạn nhập tại đây.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Royalty (% dịch vụ hoàn tất)"><input type="number" min="0" max="100" step="0.01" required value={rate} onChange={event => setRate(event.target.value)} className={inputClass} placeholder="Nhập tỷ lệ đã thỏa thuận" data-testid="input-franchise-royalty-rate" /></FormField>
        <FormField label="Chu kỳ royalty"><select value={period} onChange={event => setPeriod(event.target.value as typeof period)} className={inputClass} data-testid="select-franchise-royalty-period"><option value="monthly">Hằng tháng</option><option value="quarterly">Hằng quý</option><option value="annual">Hằng năm</option></select></FormField>
        <FormField label="Phí cố định / trạm / năm (VND)"><input type="number" min="0" step="1000" required value={annualFee} onChange={event => setAnnualFee(event.target.value)} className={inputClass} placeholder="Nhập mức phí theo hợp đồng" data-testid="input-franchise-annual-site-fee" /></FormField>
        <FormField label="Trạng thái biểu phí"><select value={status} onChange={event => setStatus(event.target.value as typeof status)} className={inputClass}><option value="active">Đang áp dụng</option><option value="suspended">Tạm ngưng</option></select></FormField>
        <FormField label="Hiệu lực từ"><input type="date" required value={effectiveFrom} onChange={event => setEffectiveFrom(event.target.value)} className={inputClass} data-testid="input-franchise-fee-effective-from" /></FormField>
        <FormField label="Hiệu lực đến"><input type="date" value={effectiveTo} onChange={event => setEffectiveTo(event.target.value)} className={inputClass} data-testid="input-franchise-fee-effective-to" /></FormField>
      </div>
      <FormField label="Ghi chú / tham chiếu điều khoản"><textarea rows={3} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} className={inputClass} placeholder="Ghi số hợp đồng, điều khoản hoặc ngoại lệ liên quan" data-testid="input-franchise-fee-notes" /></FormField>
      {error && <Feedback message={error} error />}
      <div className="flex justify-end gap-2 border-t border-[#e7eeea] pt-3"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={saving}><SubmitLabel pending={saving}>Lưu biểu phí</SubmitLabel></ActionButton></div>
    </form>
  </Dialog>;
}

function GenerateChargeDialog({ partners, initialPartnerId, saving, onClose, onGenerate }: {
  partners: FranchiseFeePartner[];
  initialPartnerId: string;
  saving: boolean;
  onClose: () => void;
  onGenerate: (data: { partnerId: string; feeType: FeeKind; periodStart: string; periodEnd: string }) => void;
}) {
  const [partnerId, setPartnerId] = useState(initialPartnerId);
  const partner = partners.find(item => item.partnerId === partnerId);
  const [feeType, setFeeType] = useState<FeeKind>("royalty");
  const [year, setYear] = useState(new Date().getFullYear());
  const [segment, setSegment] = useState(new Date().getMonth() + 1);
  const cadence = feeType === "annual_site_fee" ? "annual" : partner?.schedule?.royaltyPeriod ?? "monthly";
  const hasActiveSchedule = partner?.schedule?.status === "active";
  const period = useMemo(() => feeType === "annual_site_fee" ? annualPeriod(year) : selectedPeriod(year, cadence, segment), [cadence, feeType, segment, year]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!partnerId || !hasActiveSchedule) return;
    onGenerate({ partnerId, feeType, periodStart: period.start, periodEnd: period.end });
  };
  const years = Array.from({ length: 7 }, (_, index) => new Date().getFullYear() - index);
  return <Dialog title="Tạo khoản phải thu nháp" onClose={onClose}>
    <form onSubmit={submit} className="space-y-4" data-testid="form-generate-franchise-charge">
      <div className="rounded-xl border border-[#e5dfc4] bg-[#fffaf0] p-3 text-xs leading-5 text-[#77683b]">
        Tạo bản nháp để rà soát. Không phát sinh thu tiền hoặc gọi cổng thanh toán. Royalty dùng giá trị dịch vụ của lượt đã hoàn tất; phí năm nhân mức phí với số trạm hoạt động tại thời điểm lập.
      </div>
      <FormField label="Đối tác"><select required value={partnerId} onChange={event => setPartnerId(event.target.value)} className={inputClass} data-testid="select-fee-charge-partner"><option value="">Chọn đối tác</option>{partners.map(item => <option key={item.partnerId} value={item.partnerId}>{item.partnerCode} · {item.partnerName}</option>)}</select></FormField>
      <FormField label="Khoản cần tính"><select value={feeType} onChange={event => setFeeType(event.target.value as FeeKind)} className={inputClass} data-testid="select-fee-charge-type"><option value="royalty">Royalty theo dịch vụ hoàn tất</option><option value="annual_site_fee">Phí cố định hằng năm theo trạm</option></select></FormField>
      {!hasActiveSchedule ? <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{partner?.schedule ? "Biểu phí của đối tác đang tạm ngưng." : "Đối tác này chưa có biểu phí đang áp dụng. Hãy thiết lập biểu phí trước."}</p> : <>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Năm tính phí"><select value={year} onChange={event => setYear(Number(event.target.value))} className={inputClass} data-testid="select-fee-period-year">{years.map(value => <option key={value} value={value}>{value}</option>)}</select></FormField>
          {feeType === "royalty" && cadence !== "annual" && <FormField label={cadence === "monthly" ? "Tháng" : "Quý"}><select value={segment} onChange={event => setSegment(Number(event.target.value))} className={inputClass} data-testid="select-fee-period-segment">{Array.from({ length: cadence === "monthly" ? 12 : 4 }, (_, index) => index + 1).map(value => <option key={value} value={value}>{cadence === "monthly" ? `Tháng ${String(value).padStart(2, "0")}` : `Quý ${value}`}</option>)}</select></FormField>}
        </div>
        <div className="rounded-lg border border-[#e4ece8] bg-[#f9fbf9] px-3 py-2 text-xs text-[#617974]">Kỳ áp dụng: <b>{dateLabel(period.start)} – {dateLabel(period.end)}</b>{feeType === "royalty" && <span> · Chu kỳ biểu phí: {cadence === "monthly" ? "tháng" : cadence === "quarterly" ? "quý" : "năm"}</span>}</div>
      </>}
      <div className="flex justify-end gap-2 border-t border-[#e7eeea] pt-3"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={saving || !hasActiveSchedule}><SubmitLabel pending={saving}><FilePlus2 size={14} />Lập bản nháp</SubmitLabel></ActionButton></div>
    </form>
  </Dialog>;
}

export default function FranchiseFeesPage() {
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const activeTab: FeeTab = params.get("view") === "charges" ? "charges" : "schedules";
  const { auth } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const cache = useQueryClient();
  const { notice, setNotice } = useNotice();
  const [filterPartner, setFilterPartner] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [chargeOffset, setChargeOffset] = useState(0);
  const [scheduleTarget, setScheduleTarget] = useState<FranchiseFeePartner | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generatePartnerId, setGeneratePartnerId] = useState("");
  const [actionTarget, setActionTarget] = useState<{ charge: FranchiseFeeCharge; action: FeeAction } | null>(null);
  const [actionValue, setActionValue] = useState("");
  const partnersQuery = useListFranchiseFeePartners({ query: { queryKey: getListFranchiseFeePartnersQueryKey(), enabled: admin } });
  const chargeParams = {
    limit: 25,
    offset: chargeOffset,
    ...(filterPartner ? { partnerId: filterPartner } : {}),
    ...(filterStatus ? { status: filterStatus as "draft" | "approved" | "paid" | "void" } : {}),
  };
  const chargesQuery = useListFranchiseFeeCharges(chargeParams, { query: { queryKey: getListFranchiseFeeChargesQueryKey(chargeParams), enabled: admin } });
  const saveSchedule = useSaveFranchiseFeeSchedule();
  const generateCharge = useGenerateFranchiseFeeCharge();
  const transitionCharge = useTransitionFranchiseFeeCharge();
  const partners = partnersQuery.data ?? [];
  const charges = chargesQuery.data?.items ?? [];
  const scheduled = partners.filter(item => item.schedule?.status === "active");
  const activeSiteCount = partners.reduce((total, item) => total + item.activeSiteCount, 0);
  const outstanding = charges.filter(item => ["draft", "approved"].includes(item.status)).reduce((total, item) => total + item.totalAmount, 0);
  const setTab = (tab: FeeTab) => {
    const next = new URLSearchParams(search);
    if (tab === "schedules") next.delete("view");
    else next.set("view", tab);
    setLocation(`/franchise/fees${next.size ? `?${next.toString()}` : ""}`, { replace: true });
  };
  const invalidate = async () => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: getListFranchiseFeePartnersQueryKey() }),
      cache.invalidateQueries({ queryKey: getListFranchiseFeeChargesQueryKey() }),
    ]);
  };
  const saveFeeSchedule = (data: Parameters<typeof saveSchedule.mutate>[0]["data"]) => {
    if (!scheduleTarget) return;
    saveSchedule.mutate({ partnerId: scheduleTarget.partnerId, data }, {
      onSuccess: async () => { await invalidate(); setScheduleTarget(null); setNotice({ message: `Đã lưu biểu phí cho ${scheduleTarget.partnerName}.` }); },
      onError: error => setNotice({ message: `Không thể lưu biểu phí. ${errorText(error)}`, error: true }),
    });
  };
  const createCharge = (data: { partnerId: string; feeType: FeeKind; periodStart: string; periodEnd: string }) => {
    generateCharge.mutate({ data }, {
      onSuccess: async () => { await invalidate(); setGenerateOpen(false); setChargeOffset(0); setTab("charges"); setNotice({ message: "Đã lập khoản phải thu nháp để rà soát." }); },
      onError: error => setNotice({ message: `Không thể lập khoản phải thu. ${errorText(error)}`, error: true }),
    });
  };
  const runAction = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!actionTarget) return;
    transitionCharge.mutate({
      id: actionTarget.charge.id,
      data: {
        action: actionTarget.action,
        paymentReference: actionTarget.action === "mark_paid" ? actionValue.trim() : "",
        note: actionTarget.action === "void" ? actionValue.trim() : "",
      },
    }, {
      onSuccess: async () => { await invalidate(); setActionTarget(null); setActionValue(""); setNotice({ message: actionTarget.action === "mark_paid" ? "Đã ghi nhận tham chiếu thanh toán thủ công." : actionTarget.action === "approve" ? "Đã duyệt khoản phải thu." : "Đã hủy khoản phải thu và giữ nguyên lịch sử." }); },
      onError: error => setNotice({ message: `Không thể cập nhật khoản phải thu. ${errorText(error)}`, error: true }),
    });
  };

  return <Module>
    <PageHeading
      eyebrow="Super Admin / Partner & Franchise"
      title="Phí & Royalty nhượng quyền"
      description="Cấu hình royalty theo dịch vụ hoàn tất, phí cố định hằng năm theo trạm và theo dõi khoản phải thu có thể kiểm tra lại."
      action={<ActionButton onClick={() => { setGeneratePartnerId(filterPartner || partners[0]?.partnerId || ""); setGenerateOpen(true); }} disabled={!partners.length} testId="button-generate-franchise-charge"><Plus size={15} />Lập khoản phải thu</ActionButton>}
    />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {!admin ? <Panel className="p-8 text-center"><ShieldCheck className="mx-auto h-7 w-7 text-[#8aa6a0]" /><p className="mt-3 text-sm font-semibold text-[#344b4d]">Chỉ Super Admin được quản lý biểu phí franchise</p></Panel> : <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Đối tác trong mạng lưới" value={String(partners.length)} icon={ShieldCheck} />
        <Metric label="Biểu phí đang áp dụng" value={String(scheduled.length)} icon={BadgeCheck} />
        <Metric label="Trạm đang hoạt động" value={String(activeSiteCount)} icon={CalendarDays} />
        <Metric label="Khoản mở đang hiển thị" value={money(outstanding)} icon={CircleDollarSign} accent />
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl border border-[#dce7e5] bg-white p-1" role="tablist" aria-label="Màn hình phí nhượng quyền">
          <button onClick={() => setTab("schedules")} role="tab" aria-selected={activeTab === "schedules"} className={`rounded-lg px-3 py-2 text-xs font-semibold ${activeTab === "schedules" ? "bg-[#eaf5f0] text-[#27695e]" : "text-[#7a8c88]"}`} data-testid="tab-franchise-fee-schedules">Biểu phí</button>
          <button onClick={() => setTab("charges")} role="tab" aria-selected={activeTab === "charges"} className={`rounded-lg px-3 py-2 text-xs font-semibold ${activeTab === "charges" ? "bg-[#eaf5f0] text-[#27695e]" : "text-[#7a8c88]"}`} data-testid="tab-franchise-fee-charges">Khoản phải thu</button>
        </div>
        <p className="inline-flex items-center gap-1.5 text-[10px] text-[#82918b]"><History size={13} />Mỗi kỳ được lưu thành ảnh chụp bất biến để đối chiếu lịch sử.</p>
      </div>
      {partnersQuery.isLoading ? <Panel><QueryState loading onRetry={() => void partnersQuery.refetch()} /></Panel>
        : partnersQuery.isError ? <Panel><QueryState loading={false} error={partnersQuery.error} onRetry={() => void partnersQuery.refetch()} /></Panel>
          : activeTab === "schedules" ? <Panel className="overflow-hidden">
            <div className="flex flex-col justify-between gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:px-5">
              <div><h2 className="text-sm font-semibold text-[#2c4547]">Biểu phí theo đối tác</h2><p className="mt-1 text-xs text-[#82918f]">Tỷ lệ và phí giữ riêng theo đối tác; việc thay đổi chỉ áp dụng cho khoản phát sinh mới.</p></div>
              <label className="flex items-center gap-2 text-xs text-[#718481]">Đối tác<select value={filterPartner} onChange={event => setFilterPartner(event.target.value)} className={`${inputClass} min-w-[210px]`} data-testid="select-fee-partner-filter"><option value="">Tất cả đối tác</option>{partners.map(item => <option key={item.partnerId} value={item.partnerId}>{item.partnerCode} · {item.partnerName}</option>)}</select></label>
            </div>
            {partners.filter(item => !filterPartner || item.partnerId === filterPartner).length ? <div className="divide-y divide-[#edf1ef]">
              {partners.filter(item => !filterPartner || item.partnerId === filterPartner).map(item => <article key={item.partnerId} className="grid gap-4 px-4 py-4 sm:px-5 xl:grid-cols-[minmax(220px,1.2fr)_minmax(260px,1fr)_minmax(200px,.8fr)_auto]" data-testid={`franchise-fee-partner-${item.partnerId}`}>
                <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><b className="truncate text-sm text-[#30494a]">{item.partnerName}</b><span className="rounded-full bg-[#f1f6f3] px-2 py-0.5 font-mono text-[9px] text-[#6f8580]">{item.partnerCode}</span></div><p className="mt-1 text-xs text-[#82918f]">{item.activeSiteCount} trạm đang hoạt động · trạng thái đối tác: {item.status === "active" ? "Hoạt động" : item.status}</p></div>
                <div className="min-w-0 text-xs text-[#617974]">{item.schedule ? <><p><b>{item.schedule.royaltyRatePercent}%</b> royalty · {item.schedule.royaltyPeriod === "monthly" ? "hằng tháng" : item.schedule.royaltyPeriod === "quarterly" ? "hằng quý" : "hằng năm"}</p><p className="mt-1"><b>{money(item.schedule.annualFeePerSite)}</b> / trạm / năm</p><p className="mt-1 text-[10px] text-[#899994]">Hiệu lực {dateLabel(item.schedule.effectiveFrom)}{item.schedule.effectiveTo ? ` – ${dateLabel(item.schedule.effectiveTo)}` : " – không giới hạn"}</p></> : <p className="rounded-lg border border-dashed border-[#dce7e5] px-3 py-2 text-[#859590]">Chưa thiết lập biểu phí</p>}</div>
                <div className="text-xs text-[#617974]"><p>Giá trị royalty: dịch vụ của lượt đã rời trạm hoàn tất trong kỳ</p><p className="mt-1">Phí năm: số trạm hoạt động × mức phí / trạm</p><p className="mt-1 text-[10px] text-[#899994]">{item.schedule?.status === "suspended" ? "Biểu phí đang tạm ngưng" : item.schedule ? "Biểu phí đang áp dụng" : "Cần cấu hình trước khi lập khoản thu"}</p></div>
                <div className="flex items-start gap-2 xl:justify-end"><ActionButton kind="secondary" onClick={() => setScheduleTarget(item)} testId={`button-edit-fee-schedule-${item.partnerId}`}><Pencil size={13} />{item.schedule ? "Sửa biểu phí" : "Thiết lập"}</ActionButton></div>
              </article>)}
            </div> : <div className="p-10 text-center text-sm text-[#82918f]">Không có đối tác phù hợp.</div>}
          </Panel> : <Panel className="overflow-hidden">
            <div className="flex flex-col justify-between gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:px-5">
              <div><h2 className="text-sm font-semibold text-[#2c4547]">Sổ khoản phải thu</h2><p className="mt-1 text-xs text-[#82918f]">Bản nháp cần duyệt trước; trạng thái thanh toán chỉ ghi nhận tham chiếu, không chuyển tiền.</p></div>
              <div className="flex flex-col gap-2 sm:flex-row"><select aria-label="Lọc theo trạng thái khoản thu" value={filterStatus} onChange={event => { setFilterStatus(event.target.value); setChargeOffset(0); }} className={`${inputClass} sm:w-44`} data-testid="select-franchise-charge-status"><option value="">Tất cả trạng thái</option><option value="draft">Chờ rà soát</option><option value="approved">Đã duyệt</option><option value="paid">Đã thanh toán</option><option value="void">Đã hủy</option></select><select aria-label="Lọc theo đối tác" value={filterPartner} onChange={event => { setFilterPartner(event.target.value); setChargeOffset(0); }} className={`${inputClass} sm:w-56`} data-testid="select-franchise-charge-partner"><option value="">Tất cả đối tác</option>{partners.map(item => <option key={item.partnerId} value={item.partnerId}>{item.partnerName}</option>)}</select></div>
            </div>
            {chargesQuery.isLoading ? <QueryState loading onRetry={() => void chargesQuery.refetch()} />
              : chargesQuery.isError ? <QueryState loading={false} error={chargesQuery.error} onRetry={() => void chargesQuery.refetch()} />
                : charges.length ? <>
                  <div className="hidden overflow-x-auto lg:block"><table className="w-full min-w-[1000px] text-left" data-testid="franchise-fee-charge-table">
                    <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Đối tác / kỳ</th><th className="px-4 py-3">Loại phí</th><th className="px-4 py-3">Căn cứ</th><th className="px-4 py-3">Số tiền</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3" /></tr></thead>
                    <tbody className="divide-y divide-[#edf1ef]">{charges.map(charge => <tr key={charge.id} data-testid={`franchise-fee-charge-${charge.id}`}>
                      <td className="px-4 py-3.5"><b className="block text-xs text-[#30494a]">{charge.partnerName}</b><span className="mt-1 block text-[10px] text-[#82918f]">{dateLabel(charge.periodStart)} – {dateLabel(charge.periodEnd)}</span></td>
                      <td className="px-4 py-3.5 text-xs text-[#526c69]">{feeKindLabel[charge.feeType]}<span className="mt-1 block text-[10px] text-[#879693]">{charge.feeType === "royalty" ? `${charge.royaltyRatePercent}%` : `${charge.siteCount} trạm × ${money(charge.annualFeePerSite)}`}</span>{charge.notes && <span className="mt-1 block max-w-60 text-[10px] leading-4 text-[#899994]">{charge.notes}</span>}</td>
                      <td className="px-4 py-3.5 text-xs text-[#526c69]">{charge.feeType === "royalty" ? `${money(charge.serviceValueBase)} giá trị dịch vụ` : `${charge.siteCount} trạm tại lúc lập`}</td>
                      <td className="px-4 py-3.5 font-mono text-sm font-semibold text-[#30494a]">{money(charge.totalAmount)}</td>
                      <td className="px-4 py-3.5"><StatusPill value={charge.status} />{charge.paymentReference && <span className="mt-1 block max-w-40 truncate text-[9px] text-[#82918f]" title={charge.paymentReference}>Tham chiếu: {charge.paymentReference}</span>}</td>
                      <td className="px-4 py-3.5 text-right"><div className="inline-flex gap-1">{charge.status === "draft" && <button onClick={() => setActionTarget({ charge, action: "approve" })} className="rounded-md px-2 py-1.5 text-[10px] font-semibold text-[#397866] hover:bg-[#edf7f1]" data-testid={`button-approve-franchise-charge-${charge.id}`}>Duyệt</button>}{charge.status === "approved" && <button onClick={() => { setActionValue(""); setActionTarget({ charge, action: "mark_paid" }); }} className="rounded-md px-2 py-1.5 text-[10px] font-semibold text-[#397866] hover:bg-[#edf7f1]" data-testid={`button-paid-franchise-charge-${charge.id}`}>Ghi nhận thu</button>}{["draft", "approved"].includes(charge.status) && <button onClick={() => { setActionValue(""); setActionTarget({ charge, action: "void" }); }} className="rounded-md px-2 py-1.5 text-[10px] font-semibold text-[#99634b] hover:bg-[#fff4eb]" data-testid={`button-void-franchise-charge-${charge.id}`}>Hủy</button>}</div></td>
                    </tr>)}</tbody>
                  </table></div>
                  <div className="divide-y divide-[#edf1ef] lg:hidden">{charges.map(charge => <article key={charge.id} className="space-y-2 px-4 py-3.5" data-testid={`franchise-fee-charge-mobile-${charge.id}`}><div className="flex items-start justify-between gap-2"><div><b className="text-xs text-[#30494a]">{charge.partnerName}</b><p className="mt-1 text-[10px] text-[#82918f]">{dateLabel(charge.periodStart)} – {dateLabel(charge.periodEnd)}</p></div><StatusPill value={charge.status} /></div><p className="text-xs text-[#617974]">{feeKindLabel[charge.feeType]} · {charge.feeType === "royalty" ? `${money(charge.serviceValueBase)} × ${charge.royaltyRatePercent}%` : `${charge.siteCount} trạm × ${money(charge.annualFeePerSite)}`}</p>{charge.notes && <p className="text-[10px] leading-4 text-[#899994]">{charge.notes}</p>}{charge.paymentReference && <p className="text-[10px] text-[#82918f]">Tham chiếu: {charge.paymentReference}</p>}<div className="flex items-center justify-between"><b className="font-mono text-sm text-[#30494a]">{money(charge.totalAmount)}</b><div className="flex gap-1">{charge.status === "draft" && <button onClick={() => setActionTarget({ charge, action: "approve" })} className="rounded px-2 py-1 text-[10px] font-semibold text-[#397866]">Duyệt</button>}{charge.status === "approved" && <button onClick={() => { setActionValue(""); setActionTarget({ charge, action: "mark_paid" }); }} className="rounded px-2 py-1 text-[10px] font-semibold text-[#397866]">Ghi nhận thu</button>}{["draft", "approved"].includes(charge.status) && <button onClick={() => { setActionValue(""); setActionTarget({ charge, action: "void" }); }} className="rounded px-2 py-1 text-[10px] font-semibold text-[#99634b]">Hủy</button>}</div></div></article>)}</div>
                </> : <div className="p-10 text-center" data-testid="franchise-fees-empty"><CircleDollarSign className="mx-auto h-7 w-7 text-[#9aaca6]" /><p className="mt-3 text-sm font-semibold text-[#435e59]">Chưa có khoản phải thu</p><p className="mx-auto mt-1 max-w-md text-xs leading-5 text-[#82918f]">Thiết lập biểu phí cho đối tác, sau đó lập kỳ royalty hoặc phí năm để tạo bản nháp kiểm tra.</p><div className="mt-4"><ActionButton onClick={() => { setGeneratePartnerId(filterPartner || partners[0]?.partnerId || ""); setGenerateOpen(true); }} disabled={!partners.length}><Plus size={14} />Lập khoản đầu tiên</ActionButton></div></div>}
          </Panel>}
      {activeTab === "charges" && chargesQuery.data && chargesQuery.data.total > 0 && <div className="mt-3 flex items-center justify-between gap-3 px-1 text-xs text-[#82918f]"><span>{chargeOffset + 1}–{Math.min(chargeOffset + charges.length, chargesQuery.data.total)} / {chargesQuery.data.total} khoản</span><div className="flex gap-2"><ActionButton kind="secondary" disabled={chargeOffset === 0} onClick={() => setChargeOffset(Math.max(0, chargeOffset - 25))}>Trước</ActionButton><ActionButton kind="secondary" disabled={chargeOffset + 25 >= chargesQuery.data.total} onClick={() => setChargeOffset(chargeOffset + 25)}>Tiếp</ActionButton></div></div>}
    </>}
    {scheduleTarget && <ScheduleDialog partner={scheduleTarget} saving={saveSchedule.isPending} onClose={() => setScheduleTarget(null)} onSave={saveFeeSchedule} />}
    {generateOpen && <GenerateChargeDialog partners={partners} initialPartnerId={generatePartnerId} saving={generateCharge.isPending} onClose={() => setGenerateOpen(false)} onGenerate={createCharge} />}
    {actionTarget && <Dialog title={actionTarget.action === "approve" ? "Duyệt khoản phải thu" : actionTarget.action === "mark_paid" ? "Ghi nhận thanh toán" : "Hủy khoản phải thu"} onClose={() => setActionTarget(null)}>
      <form onSubmit={runAction} className="space-y-4" data-testid="form-franchise-charge-action">
        <div className="rounded-lg border border-[#e5ece8] bg-[#f8fbf9] p-3 text-xs leading-5 text-[#617974]"><b>{actionTarget.charge.partnerName}</b> · {dateLabel(actionTarget.charge.periodStart)} – {dateLabel(actionTarget.charge.periodEnd)}<p className="mt-1 font-mono text-sm font-semibold text-[#30494a]">{money(actionTarget.charge.totalAmount)}</p></div>
        {actionTarget.action === "mark_paid" && <FormField label="Mã tham chiếu chứng từ / thanh toán"><input required minLength={2} maxLength={160} value={actionValue} onChange={event => setActionValue(event.target.value)} className={inputClass} placeholder="Mã chứng từ đã thu" data-testid="input-franchise-payment-reference" /></FormField>}
        {actionTarget.action === "void" && <FormField label="Lý do hủy"><textarea required minLength={3} maxLength={1000} rows={3} value={actionValue} onChange={event => setActionValue(event.target.value)} className={inputClass} data-testid="input-franchise-charge-void-note" /></FormField>}
        {actionTarget.action === "approve" && <p className="text-xs leading-5 text-[#718481]">Bản ghi được chuyển sang “Đã duyệt”. Việc này không tự thu tiền.</p>}
        <div className="flex justify-end gap-2 border-t border-[#e7eeea] pt-3"><ActionButton kind="secondary" onClick={() => setActionTarget(null)}>Đóng</ActionButton><ActionButton type="submit" disabled={transitionCharge.isPending}><SubmitLabel pending={transitionCharge.isPending}>{actionTarget.action === "approve" ? "Duyệt khoản" : actionTarget.action === "mark_paid" ? "Ghi nhận thu" : "Xác nhận hủy"}</SubmitLabel></ActionButton></div>
      </form>
    </Dialog>}
  </Module>;
}
