import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import {
  ArrowLeft, Ban, Check, CheckCircle2, CircleDashed, Download, FileText, FolderLock, History, ImageIcon,
  LoaderCircle, Lock, MapPin, Pencil, Plus, RefreshCw, Search, Send, ShieldAlert, Upload, Wallet, X,
} from "lucide-react";
import {
  downloadSiteDocument,
  getGetSiteDossierQueryKey,
  getListSiteDossierTargetsQueryKey,
  useActOnSiteCost,
  useCompleteSiteDocument,
  useCreateSiteCost,
  useGetSiteDossier,
  useListSiteDossierTargets,
  useOpenSiteDossier,
  useRequestSiteDocumentUpload,
  useReviewSiteDocument,
  useUpdateSiteCost,
  type SiteCost,
  type SiteCostInput,
  type SiteCostInputCategory,
  type SiteDocument,
  type SiteDocumentInputCategory,
  type SiteDocumentInputContentType,
  type SiteDossierDetail,
  type SiteDossierTarget,
  type SiteReviewInputAction,
} from "@workspace/api-client-react";
import {
  ActionButton, Dialog, Feedback, formatDate, Module, PageHeading, Panel, SubmitLabel, textInputClass, useNotice, usePortalAuth,
} from "@/components/portal/PortalPrimitives";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_FILE = 10 * 1024 * 1024;
const costCategories: Record<SiteCostInputCategory, string> = {
  land: "Mặt bằng", legal: "Pháp lý", construction: "Xây dựng", equipment: "Thiết bị", technology: "Công nghệ", staffing: "Nhân sự", other: "Khác",
};
const docCategories: Record<SiteDocumentInputCategory, string> = {
  legal: "Pháp lý", construction: "Thi công", quotation: "Báo giá", permit: "Giấy phép", other: "Khác",
};
const statusLabel: Record<string, string> = {
  draft: "Nháp", submitted: "Chờ duyệt", approved: "Đã duyệt", rejected: "Bị từ chối", uploading: "Đang tải lên",
};
const statusClass: Record<string, string> = {
  draft: "border-[#dce6e1] bg-[#f4f7f5] text-[#62766f]",
  submitted: "border-[#c8dce6] bg-[#eff6f8] text-[#426e80]",
  approved: "border-[#c9e4d5] bg-[#eef8f1] text-[#347456]",
  rejected: "border-[#ecd0c9] bg-[#fff3f0] text-[#9d5a4d]",
  uploading: "border-[#e9d7a8] bg-[#fff8e8] text-[#866b2a]",
};
const actionLabel: Record<string, string> = {
  dossier_opened: "Mở hồ sơ", cost_created: "Tạo khoản chi", cost_updated: "Sửa khoản chi", cost_submitted: "Gửi duyệt khoản chi",
  cost_approved: "Duyệt khoản chi", cost_rejected: "Từ chối khoản chi", document_reserved: "Đăng ký tài liệu", document_uploaded: "Tải lên tài liệu",
  document_upload_requested: "Đăng ký tải tài liệu", document_downloaded: "Tải xuống tài liệu",
  document_completed: "Hoàn tất tải lên", document_submitted: "Gửi tài liệu", document_approved: "Duyệt tài liệu", document_rejected: "Từ chối tài liệu",
};
const vnd = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 });
const money = (value: number) => vnd.format(value);
const stamp = (value: string) => new Date(value).toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" });
const fileSize = (n: number) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

function serverMessage(error: unknown): { text: string; code?: string; status?: number } {
  const e = error as { status?: number; data?: unknown; message?: string } | null;
  const data = e?.data as { error?: string; code?: string; message?: string } | string | null | undefined;
  const raw = typeof data === "string" ? data : data?.error ?? data?.message ?? "";
  const code = typeof data === "object" && data ? data.code ?? raw : raw;
  const combined = `${raw} ${code ?? ""} ${e?.message ?? ""}`;
  if (combined.includes("schema_not_ready")) return { text: "Cơ sở dữ liệu hồ sơ ngân sách chưa được khởi tạo trên máy chủ (schema_not_ready). Liên hệ quản trị nền tảng để hoàn tất cập nhật.", code: "schema_not_ready", status: e?.status };
  if (e?.status === 403) return { text: "Tài khoản không có quyền truy cập hồ sơ này.", status: 403 };
  if (e?.status === 404) return { text: "Không tìm thấy hồ sơ hoặc hồ sơ nằm ngoài phạm vi của bạn.", status: 404 };
  if (e?.status === 409) return { text: raw || "Bản ghi đã được người khác cập nhật. Hãy kiểm tra dữ liệu mới và thử lại.", status: 409 };
  if (raw) return { text: raw, status: e?.status };
  return { text: e?.status ? `Máy chủ phản hồi lỗi HTTP ${e.status}.` : "Không thể kết nối máy chủ. Vui lòng thử lại.", status: e?.status };
}

function Pill({ value }: { value: string }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[9px] font-semibold ${statusClass[value] ?? statusClass.draft}`} data-testid={`status-${value}`}>{statusLabel[value] ?? value}</span>;
}
function Kicker({ children }: { children: ReactNode }) { return <span className="dev-kicker">{children}</span>; }
function Skel({ rows = 3 }: { rows?: number }) {
  return <div className="space-y-2 p-4" aria-label="Đang tải">{Array.from({ length: rows }, (_, i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-[#edf3ef]" style={{ width: `${96 - i * 4}%` }} />)}</div>;
}
function ErrorBox({ error, onRetry, title = "Không thể tải dữ liệu" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const info = serverMessage(error);
  const denied = info.status === 403;
  return <div role="alert" className={`m-4 flex items-start gap-3 rounded-xl border p-4 ${info.code === "schema_not_ready" ? "border-[#e9d7a8] bg-[#fffaf0] text-[#7d6428]" : denied ? "border-[#e2dcd0] bg-[#faf8f3] text-[#6d6247]" : "border-[#efcfca] bg-[#fff5f2] text-[#8c493e]"}`} data-testid="dossier-error">
    {denied ? <Lock className="mt-0.5 h-4 w-4 shrink-0" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />}
    <div className="min-w-0 flex-1"><b className="block text-xs">{info.code === "schema_not_ready" ? "Hệ thống chưa sẵn sàng" : denied ? "Không có quyền truy cập" : title}</b><p className="mt-1 text-[11px] leading-5">{info.text}</p>
      {onRetry && <button type="button" onClick={onRetry} className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-current/30 px-2.5 py-1 text-[10px] font-semibold hover:bg-white" data-testid="button-retry"><RefreshCw size={11} />Thử lại</button>}</div>
  </div>;
}

/* ---------------- Target picker ---------------- */
function TargetPicker({ onOpen, opening, identity }: { onOpen: (t: SiteDossierTarget) => void; opening: string | null; identity: string }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setDebounced(q.trim()); setOffset(0); }, 280); return () => clearTimeout(t); }, [q]);
  const params = useMemo(() => ({ ...(debounced ? { q: debounced } : {}), offset }), [debounced, offset]);
  const targets = useListSiteDossierTargets(params, { query: { enabled: Boolean(identity), queryKey: [...getListSiteDossierTargetsQueryKey(params), identity] } });
  const items = targets.data?.items ?? [];
  return <Panel className="overflow-hidden">
    <div className="border-b border-[#e7eeea] px-4 py-3.5"><Kicker>Dossier index</Kicker><h2 className="mt-1 text-sm font-semibold text-[#2c4847]">Chọn đề xuất hoặc địa điểm</h2><p className="mt-1 text-[10px] text-[#82928b]">Mỗi đề xuất hoặc trạm có một hồ sơ ngân sách và tài liệu riêng. Mở lần đầu sẽ tạo hồ sơ.</p></div>
    <div className="border-b border-[#e7eeea] bg-[#fafcf9] p-3"><label className="relative flex items-center"><Search size={14} className="absolute left-3 text-[#82958d]" /><input value={q} onChange={e => setQ(e.target.value)} maxLength={160} className={`${textInputClass()} pl-9`} placeholder="Tìm tên địa điểm hoặc đối tác" aria-label="Tìm hồ sơ" data-testid="input-search-dossier-target" /></label></div>
    {targets.isLoading ? <Skel rows={5} /> : targets.isError ? <ErrorBox error={targets.error} onRetry={() => void targets.refetch()} /> : items.length ? <ul className="divide-y divide-[#edf2ee]" data-testid="list-dossier-targets">
      {items.map(t => { const key = `${t.targetType}-${t.targetId}`; const busy = opening === key; return <li key={key}>
        <button type="button" disabled={Boolean(opening)} onClick={() => onOpen(t)} className="group flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#f6faf7] disabled:opacity-60" data-testid={`button-open-target-${t.targetId}`}>
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${t.targetType === "site" ? "bg-[#e1eff0] text-[#347a7e]" : "bg-[#f8f2e5] text-[#9a8050]"}`}>{t.targetType === "site" ? <MapPin size={15} /> : <FileText size={15} />}</span>
          <span className="min-w-0 flex-1"><b className="block truncate text-[12px] font-semibold text-[#3c5753]">{t.name}</b><small className="mt-0.5 block truncate text-[10px] text-[#83938c]">{t.targetType === "site" ? "Trạm" : "Đề xuất"} · {t.partnerName}</small></span>
          {busy ? <LoaderCircle size={15} className="animate-spin text-[#418471]" /> : <span className="text-[10px] font-bold text-[#377e70] opacity-0 transition group-hover:opacity-100">Mở hồ sơ</span>}
        </button></li>; })}
    </ul> : <div className="grid min-h-56 place-items-center px-6 text-center" data-testid="empty-dossier-targets"><div><FolderLock className="mx-auto h-8 w-8 text-[#8fb3a5]" /><b className="mt-3 block text-sm text-[#3b5851]">{debounced ? "Không có kết quả phù hợp" : "Chưa có đề xuất hoặc trạm trong phạm vi"}</b><p className="mt-1 text-[11px] text-[#83938c]">{debounced ? "Thử từ khóa khác." : "Hồ sơ xuất hiện khi có đề xuất địa điểm hoặc trạm được giao."}</p></div></div>}
    {(offset > 0 || targets.data?.hasMore) && <div className="flex items-center justify-between border-t border-[#edf2ee] px-4 py-2.5 text-[10px] text-[#80918a]"><span>Từ mục {offset + 1}</span><span className="flex gap-1"><button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - items.length || 0))} className="rounded-md border border-[#dce7e2] px-2.5 py-1 disabled:opacity-40" data-testid="button-targets-prev">Trước</button><button type="button" disabled={!targets.data?.hasMore} onClick={() => setOffset(offset + items.length)} className="rounded-md border border-[#dce7e2] px-2.5 py-1 disabled:opacity-40" data-testid="button-targets-next">Tiếp</button></span></div>}
  </Panel>;
}

/* ---------------- Cost form ---------------- */
type CostDraft = { title: string; category: SiteCostInputCategory; planned: string; actual: string; milestoneId: string; notes: string };
const toAmount = (v: string) => (v === "" ? NaN : Number(v));
function CostDialog({ cost, milestones, pending, onClose, onSave }: { cost?: SiteCost; milestones: SiteDossierDetail["milestones"]; pending: boolean; onClose: () => void; onSave: (data: SiteCostInput) => void }) {
  const [d, setD] = useState<CostDraft>({ title: cost?.title ?? "", category: cost?.category ?? "construction", planned: cost ? String(cost.plannedAmount) : "", actual: cost ? String(cost.actualAmount) : "0", milestoneId: cost?.milestoneId ?? "", notes: cost?.notes ?? "" });
  const set = <K extends keyof CostDraft>(k: K, v: CostDraft[K]) => setD(prev => ({ ...prev, [k]: v }));
  const digits = (k: "planned" | "actual") => (e: ChangeEvent<HTMLInputElement>) => set(k, e.target.value.replace(/\D/g, "").slice(0, 13));
  const p = toAmount(d.planned), a = toAmount(d.actual);
  const amountOk = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12;
  const valid = d.title.trim().length >= 2 && amountOk(p) && amountOk(a);
  const submit = (e: FormEvent) => { e.preventDefault(); if (!valid) return; onSave({ title: d.title.trim(), category: d.category, plannedAmount: p, actualAmount: a, milestoneId: d.milestoneId || null, notes: d.notes.trim() }); };
  const label = "text-[10px] font-semibold text-[#607770]";
  return <Dialog title={cost ? "Sửa khoản chi" : "Thêm khoản chi"} onClose={onClose}>
    <form onSubmit={submit} className="space-y-3.5" data-testid="form-site-cost">
      {cost?.status === "rejected" && cost.reviewNote && <div className="rounded-lg border border-[#ecd0c9] bg-[#fff6f3] px-3 py-2 text-[11px] text-[#8f5144]"><b>Lý do từ chối:</b> {cost.reviewNote}</div>}
      <label className="block space-y-1"><span className={label}>Tên khoản chi</span><input required minLength={2} maxLength={200} className="dev-input" value={d.title} onChange={e => set("title", e.target.value)} data-testid="input-cost-title" /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1"><span className={label}>Hạng mục</span><select className="dev-input" value={d.category} onChange={e => set("category", e.target.value as SiteCostInputCategory)} data-testid="select-cost-category">{Object.entries(costCategories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="block space-y-1"><span className={label}>Mốc triển khai</span><select className="dev-input" value={d.milestoneId} onChange={e => set("milestoneId", e.target.value)} data-testid="select-cost-milestone"><option value="">Không gắn mốc</option>{milestones.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label className="block space-y-1"><span className={label}>Dự toán (VND)</span><input inputMode="numeric" required className="dev-input font-mono" value={d.planned} onChange={digits("planned")} placeholder="0" data-testid="input-cost-planned" /><small className="block text-[9px] text-[#8a9a93]">{amountOk(p) ? money(p) : "Số nguyên từ 0 đến 1.000 tỷ"}</small></label>
        <label className="block space-y-1"><span className={label}>Thực chi (VND)</span><input inputMode="numeric" required className="dev-input font-mono" value={d.actual} onChange={digits("actual")} placeholder="0" data-testid="input-cost-actual" /><small className="block text-[9px] text-[#8a9a93]">{amountOk(a) ? money(a) : "Số nguyên từ 0 đến 1.000 tỷ"}</small></label>
      </div>
      <label className="block space-y-1"><span className={label}>Ghi chú</span><textarea rows={3} maxLength={2000} className="dev-input resize-y" value={d.notes} onChange={e => set("notes", e.target.value)} data-testid="input-cost-notes" /></label>
      <div className="flex justify-end gap-2 border-t border-[#e9efeb] pt-3"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={pending || !valid} testId="button-save-cost"><SubmitLabel pending={pending}>{cost ? "Lưu thay đổi" : "Tạo khoản nháp"}</SubmitLabel></ActionButton></div>
    </form>
  </Dialog>;
}

/* ---------------- Review dialog ---------------- */
function ReviewDialog({ title, subject, action, pending, onClose, onConfirm }: { title: string; subject: string; action: SiteReviewInputAction; pending: boolean; onClose: () => void; onConfirm: (note: string) => void }) {
  const [note, setNote] = useState("");
  const needs = action === "reject";
  const ok = !needs || note.trim().length >= 3;
  return <Dialog title={title} onClose={onClose}>
    <form onSubmit={e => { e.preventDefault(); if (ok) onConfirm(note.trim()); }} className="space-y-3.5" data-testid="form-review">
      <p className="rounded-lg bg-[#f5f8f5] px-3 py-2 text-[11px] text-[#4d6862]"><b>{subject}</b></p>
      <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">{needs ? "Lý do từ chối (bắt buộc, tối thiểu 3 ký tự)" : "Ghi chú (không bắt buộc)"}</span><textarea rows={3} maxLength={2000} required={needs} className="dev-input resize-y" value={note} onChange={e => setNote(e.target.value)} aria-invalid={needs && !ok} data-testid="input-review-note" /></label>
      <div className="flex justify-end gap-2 border-t border-[#e9efeb] pt-3"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={pending || !ok} testId="button-confirm-review"><SubmitLabel pending={pending}>{action === "approve" ? "Duyệt" : action === "reject" ? "Từ chối" : "Gửi duyệt"}</SubmitLabel></ActionButton></div>
    </form>
  </Dialog>;
}

/* ---------------- Upload panel ---------------- */
type PendingUpload = { documentId: string; uploadURL: string; file: File; stage: "put" | "complete"; error: string };
function UploadForm({ dossierId, milestones, onDone, notify }: { dossierId: string; milestones: SiteDossierDetail["milestones"]; onDone: () => void; notify: (m: string, err?: boolean) => void }) {
  const request = useRequestSiteDocumentUpload();
  const complete = useCompleteSiteDocument();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<SiteDocumentInputCategory>("legal");
  const [milestoneId, setMilestoneId] = useState("");
  const [pending, setPending] = useState<PendingUpload | null>(null);
  const [busy, setBusy] = useState<"" | "reserve" | "put" | "complete">("");
  const inputRef = useRef<HTMLInputElement>(null);
  const allowed: SiteDocumentInputContentType[] = ["application/pdf", "image/jpeg", "image/png"];
  const fileError = file ? (!allowed.includes(file.type as SiteDocumentInputContentType) ? "Chỉ chấp nhận PDF, JPEG hoặc PNG." : file.size < 1 || file.size > MAX_FILE ? "Dung lượng phải từ 1 byte đến 10 MB." : "") : "";
  const reset = () => { setFile(null); setName(""); setMilestoneId(""); setPending(null); if (inputRef.current) inputRef.current.value = ""; };
  const finish = async (p: PendingUpload) => {
    setBusy("complete");
    try { await complete.mutateAsync({ id: dossierId, documentId: p.documentId }); reset(); onDone(); notify("Tài liệu đã được tải lên và gửi duyệt."); }
    catch (err) { setPending({ ...p, stage: "complete", error: serverMessage(err).text }); notify("Tệp đã tải lên nhưng chưa xác nhận hoàn tất. Hãy thử lại bước xác nhận.", true); }
    finally { setBusy(""); }
  };
  const put = async (p: PendingUpload) => {
    setBusy("put");
    try {
      const res = await fetch(p.uploadURL, { method: "PUT", headers: { "Content-Type": p.file.type }, body: p.file });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      setBusy(""); setPending({ ...p, stage: "put", error: err instanceof Error ? `Tải tệp thất bại (${err.message}).` : "Tải tệp thất bại." });
      notify("Không thể tải tệp lên kho lưu trữ. Bạn có thể thử lại mà không tạo bản ghi mới.", true); return;
    }
    await finish({ ...p, stage: "complete", error: "" });
  };
  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || fileError || pending) return;
    setBusy("reserve");
    try {
      const r = await request.mutateAsync({ id: dossierId, data: { name: (name.trim() || file.name).slice(0, 200), contentType: file.type as SiteDocumentInputContentType, size: file.size, category, milestoneId: milestoneId || null } });
      const p: PendingUpload = { documentId: r.documentId, uploadURL: r.uploadURL, file, stage: "put", error: "" };
      setPending(p); await put(p);
    } catch (err) { setBusy(""); notify(`Không thể đăng ký tài liệu. ${serverMessage(err).text}`, true); }
  };
  const working = busy !== "";
  return <form onSubmit={start} className="space-y-3 border-b border-[#e7eeea] bg-[#fafcf9] p-4" data-testid="form-upload-document">
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border border-dashed px-4 py-3 transition ${file ? "border-[#9ccab7] bg-white" : "border-[#cfded7] bg-white hover:border-[#9ccab7]"} ${pending ? "pointer-events-none opacity-60" : ""}`}>
      <Upload size={16} className="text-[#4b8b78]" />
      <span className="min-w-0 flex-1"><b className="block truncate text-[11px] text-[#3c5753]">{file ? file.name : "Chọn tệp PDF, JPEG hoặc PNG"}</b><small className="text-[10px] text-[#83938c]">{file ? `${fileSize(file.size)} · ${file.type || "không rõ định dạng"}` : "Tối đa 10 MB mỗi tệp"}</small></span>
      <input ref={inputRef} type="file" accept="application/pdf,image/jpeg,image/png" className="sr-only" disabled={Boolean(pending)} onChange={e => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !name) setName(f.name.slice(0, 200)); }} data-testid="input-document-file" />
    </label>
    {fileError && <p role="alert" className="text-[10px] font-medium text-[#9d5a4d]">{fileError}</p>}
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="block space-y-1 sm:col-span-3"><span className="text-[10px] font-semibold text-[#607770]">Tên tài liệu</span><input maxLength={200} className="dev-input" value={name} disabled={Boolean(pending)} onChange={e => setName(e.target.value)} data-testid="input-document-name" /></label>
      <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Loại</span><select className="dev-input" value={category} disabled={Boolean(pending)} onChange={e => setCategory(e.target.value as SiteDocumentInputCategory)} data-testid="select-document-category">{Object.entries(docCategories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label className="block space-y-1 sm:col-span-2"><span className="text-[10px] font-semibold text-[#607770]">Mốc triển khai</span><select className="dev-input" value={milestoneId} disabled={Boolean(pending)} onChange={e => setMilestoneId(e.target.value)} data-testid="select-document-milestone"><option value="">Không gắn mốc</option>{milestones.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
    </div>
    {pending && pending.error && !working && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-[#e9d7a8] bg-[#fffaf0] px-3 py-2 text-[10px] text-[#7d6428]" data-testid="upload-retry-panel">
      <span className="flex-1">{pending.stage === "put" ? "Bước tải tệp" : "Bước xác nhận"} chưa thành công. {pending.error}</span>
      <button type="button" onClick={() => void (pending.stage === "put" ? put(pending) : finish(pending))} className="inline-flex items-center gap-1 rounded-md bg-[#176c70] px-2.5 py-1 font-semibold text-white" data-testid="button-retry-upload"><RefreshCw size={11} />Thử lại</button>
      <button type="button" onClick={reset} className="rounded-md border border-[#dcc99a] px-2.5 py-1 font-semibold" data-testid="button-cancel-upload">Bỏ qua</button>
    </div>}
    <div className="flex items-center justify-between gap-2">
      <span className="text-[10px] text-[#82928b]" aria-live="polite">{busy === "reserve" ? "Đang đăng ký tài liệu…" : busy === "put" ? "Đang tải tệp lên…" : busy === "complete" ? "Đang xác nhận…" : ""}</span>
      <ActionButton type="submit" disabled={!file || Boolean(fileError) || Boolean(pending) || working} testId="button-upload-document">{working ? <LoaderCircle size={14} className="animate-spin" /> : <Upload size={14} />}Tải lên</ActionButton>
    </div>
  </form>;
}

/* ---------------- Dossier workspace ---------------- */
function DossierWorkspace({ detail, onRefresh, notify }: { detail: SiteDossierDetail; onRefresh: () => void; notify: (m: string, err?: boolean) => void }) {
  const { dossier, costs, documents, history, milestones } = detail;
  const createCost = useCreateSiteCost();
  const updateCost = useUpdateSiteCost();
  const actCost = useActOnSiteCost();
  const reviewDoc = useReviewSiteDocument();
  const [costDialog, setCostDialog] = useState<{ cost?: SiteCost } | null>(null);
  const [review, setReview] = useState<{ kind: "cost"; item: SiteCost; action: SiteReviewInputAction } | { kind: "doc"; item: SiteDocument; action: SiteReviewInputAction } | null>(null);
  const [group, setGroup] = useState<"category" | "milestone">("category");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [tab, setTab] = useState<"costs" | "documents" | "history">("costs");
  const milestoneName = (id?: string | null) => (id ? milestones.find(m => m.id === id)?.name ?? "Mốc không còn tồn tại" : "Không gắn mốc");
  const onErr = (prefix: string) => (err: unknown) => { const info = serverMessage(err); if (info.status === 409) onRefresh(); notify(`${prefix} ${info.text}`, true); };

  const saveCost = (data: SiteCostInput) => {
    const cost = costDialog?.cost;
    if (cost) updateCost.mutate({ id: dossier.id, costId: cost.id, data: { ...data, version: cost.version } }, { onSuccess: () => { setCostDialog(null); onRefresh(); notify("Đã lưu khoản chi."); }, onError: onErr("Không thể lưu khoản chi.") });
    else createCost.mutate({ id: dossier.id, data }, { onSuccess: () => { setCostDialog(null); onRefresh(); notify("Đã tạo khoản chi ở trạng thái nháp."); }, onError: onErr("Không thể tạo khoản chi.") });
  };
  const confirmReview = (note: string) => {
    if (!review) return;
    const data = { action: review.action, version: review.item.version, ...(note ? { note } : {}) };
    const done = { onSuccess: () => { setReview(null); onRefresh(); notify(review.action === "submit" ? "Đã gửi duyệt." : review.action === "approve" ? "Đã duyệt." : "Đã từ chối và ghi nhận lý do."); }, onError: onErr("Không thể cập nhật trạng thái.") };
    if (review.kind === "cost") actCost.mutate({ id: dossier.id, costId: review.item.id, data }, done);
    else reviewDoc.mutate({ id: dossier.id, documentId: review.item.id, data }, done);
  };
  const download = async (doc: SiteDocument) => {
    setDownloading(doc.id);
    try {
      const result: unknown = await downloadSiteDocument(dossier.id, doc.id);
      if (!(result instanceof Blob)) throw new Error("Máy chủ chưa trả về nội dung tệp hợp lệ.");
      const blob = result;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = doc.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { notify(`Không thể tải tài liệu. ${serverMessage(err).text}`, true); }
    finally { setDownloading(null); }
  };

  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; items: SiteCost[]; planned: number; actual: number }>();
    for (const c of costs) {
      const key = group === "category" ? c.category : c.milestoneId ?? "none";
      const label = group === "category" ? costCategories[c.category] : milestoneName(c.milestoneId);
      const g = map.get(key) ?? { label, items: [], planned: 0, actual: 0 };
      g.items.push(c); g.planned += c.plannedAmount; g.actual += c.actualAmount; map.set(key, g);
    }
    return [...map.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [costs, group, milestones]);
  const variance = detail.actualTotal - detail.approvedBudget;
  const usage = detail.approvedBudget > 0 ? Math.min(100, (detail.actualTotal / detail.approvedBudget) * 100) : 0;
  const costPending = createCost.isPending || updateCost.isPending;
  const reviewPending = actCost.isPending || reviewDoc.isPending;
  const sortedHistory = [...history].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const entityName = (id: string) => costs.find(c => c.id === id)?.title ?? documents.find(d => d.id === id)?.name ?? "";

  return <div className="dev-reveal space-y-3">
    {/* ledger header */}
    <section className="dev-surface overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e7eeea] bg-[linear-gradient(110deg,#eef6f1_0%,#fbfdfb_70%)] px-4 py-4">
        <div className="min-w-0"><Kicker>Dossier / {dossier.id.slice(0, 8).toUpperCase()}</Kicker><h2 className="mt-1 truncate text-lg font-semibold tracking-[-.035em] text-[#294849]" data-testid="text-dossier-name">{dossier.name}</h2><p className="mt-1 text-[10px] text-[#7d8f88]">{dossier.proposalId ? "Gắn với đề xuất địa điểm" : "Gắn với trạm"} · mở {formatDate(dossier.createdAt)}</p></div>
        <div className="flex flex-wrap gap-1.5">
          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[9px] font-semibold ${dossier.canWrite ? "border-[#c9e4d5] bg-white text-[#347456]" : "border-[#e2e5e2] bg-[#f6f7f6] text-[#7b8985]"}`} data-testid="badge-can-write">{dossier.canWrite ? <Pencil size={10} /> : <Lock size={10} />}{dossier.canWrite ? "Được lập & gửi" : "Chỉ xem"}</span>
          {dossier.canReview && <span className="inline-flex items-center gap-1 rounded-full border border-[#c8dce6] bg-white px-2 py-1 text-[9px] font-semibold text-[#426e80]" data-testid="badge-can-review"><CheckCircle2 size={10} />Quyền phê duyệt</span>}
        </div>
      </div>
      <div className="grid divide-y divide-[#edf2ee] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {[["Tổng dự toán", detail.plannedTotal, "text-[#294747]", "metric-planned"], ["Ngân sách đã duyệt", detail.approvedBudget, "text-[#2f7559]", "metric-approved"], ["Tổng thực chi", detail.actualTotal, variance > 0 && detail.approvedBudget > 0 ? "text-[#a0563f]" : "text-[#294747]", "metric-actual"]].map(([l, v, c, id]) => <div key={id as string} className="px-4 py-3"><span className="block text-[9px] font-semibold uppercase tracking-[.075em] text-[#82918b]">{l}</span><b className={`mt-1 block font-mono text-[17px] font-semibold tracking-[-.03em] ${c}`} data-testid={`text-${id}`}>{money(v as number)}</b></div>)}
      </div>
      <div className="border-t border-[#edf2ee] px-4 py-2.5"><div className="flex items-center justify-between text-[9px] text-[#82918b]"><span>Thực chi so với ngân sách đã duyệt</span><span className="font-mono">{detail.approvedBudget > 0 ? `${((detail.actualTotal / detail.approvedBudget) * 100).toFixed(1)}%` : "Chưa có ngân sách duyệt"}</span></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#e8efeb]"><div className={`h-full origin-left rounded-full transition-transform duration-500 ${variance > 0 ? "bg-[#c47b58]" : "bg-[#4b9c80]"}`} style={{ transform: `scaleX(${usage / 100})` }} /></div>{variance > 0 && detail.approvedBudget > 0 && <p className="mt-1.5 text-[10px] font-medium text-[#a0563f]">Vượt ngân sách {money(variance)}</p>}</div>
    </section>

    <nav className="flex gap-1 overflow-x-auto rounded-xl border border-[#dce7e1] bg-[#f6f9f6] p-1.5" aria-label="Hồ sơ">
      {([["costs", "Ngân sách", costs.length], ["documents", "Tài liệu", documents.length], ["history", "Lịch sử", history.length]] as const).map(([k, l, n]) => <button key={k} type="button" onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined} className={`shrink-0 rounded-lg px-3.5 py-2 text-[11px] font-semibold ${tab === k ? "bg-white text-[#176c70] shadow-sm" : "text-[#72847e] hover:bg-white/70"}`} data-testid={`tab-dossier-${k}`}>{l} <span className="ml-1 font-mono text-[9px] opacity-70">{n}</span></button>)}
    </nav>

    {tab === "costs" && <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e7eeea] px-4 py-3">
        <div><Kicker>Budget lines</Kicker><p className="mt-1 text-[10px] text-[#82928b]">Khoản đã gửi hoặc đã duyệt không thể sửa. Phát sinh sau duyệt cần thêm dòng chi mới.</p></div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-[#dce7e1] p-0.5 text-[10px] font-semibold" role="group" aria-label="Nhóm theo">{(["category", "milestone"] as const).map(g => <button key={g} type="button" onClick={() => setGroup(g)} aria-pressed={group === g} className={`rounded-md px-2.5 py-1 ${group === g ? "bg-[#e5f1e9] text-[#2d6f5f]" : "text-[#7b8d86]"}`} data-testid={`button-group-${g}`}>{g === "category" ? "Hạng mục" : "Mốc"}</button>)}</div>
          {dossier.canWrite && <ActionButton onClick={() => setCostDialog({})} testId="button-add-cost"><Plus size={14} />Thêm khoản chi</ActionButton>}
        </div>
      </div>
      {costs.length ? grouped.map(([key, g]) => <section key={key} data-testid={`cost-group-${key}`}>
        <header className="flex items-center justify-between bg-[#f7faf7] px-4 py-2 text-[10px]"><b className="text-[#4a6660]">{g.label}</b><span className="font-mono text-[#7f9089]">{money(g.planned)} dự toán · {money(g.actual)} thực chi</span></header>
        <ul className="divide-y divide-[#edf2ee]">{g.items.map(c => { const editable = dossier.canWrite && (c.status === "draft" || c.status === "rejected"); return <li key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center" data-testid={`row-cost-${c.id}`}>
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="truncate text-[12px] text-[#3c5753]">{c.title}</b><Pill value={c.status} /><span className="font-mono text-[9px] text-[#9aa8a2]">v{c.version}</span></div>
            <small className="mt-1 block text-[10px] text-[#83938c]">{group === "category" ? milestoneName(c.milestoneId) : costCategories[c.category]} · cập nhật {stamp(c.updatedAt)}</small>
            {c.notes && <p className="mt-1 text-[10px] leading-4 text-[#71847d]">{c.notes}</p>}
            {c.reviewNote && <p className={`mt-1 text-[10px] leading-4 ${c.status === "rejected" ? "text-[#9d5a4d]" : "text-[#5d7b70]"}`}>Ghi chú duyệt: {c.reviewNote}</p>}</div>
          <div className="shrink-0 text-left font-mono text-[11px] sm:text-right"><span className="block text-[#2f4c4a]">{money(c.plannedAmount)}</span><span className="block text-[10px] text-[#8a9a93]">thực chi {money(c.actualAmount)}</span></div>
          <div className="flex shrink-0 flex-wrap gap-1">
            {editable && <button type="button" onClick={() => setCostDialog({ cost: c })} className="rounded-md border border-[#dce7e2] px-2 py-1 text-[10px] font-semibold text-[#477266] hover:bg-[#f2f7f3]" data-testid={`button-edit-cost-${c.id}`}><Pencil size={11} className="mr-1 inline" />Sửa</button>}
            {editable && <button type="button" disabled={reviewPending} onClick={() => setReview({ kind: "cost", item: c, action: "submit" })} className="rounded-md bg-[#176c70] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#105b60] disabled:opacity-50" data-testid={`button-submit-cost-${c.id}`}><Send size={11} className="mr-1 inline" />Gửi duyệt</button>}
            {dossier.canReview && c.status === "submitted" && <><button type="button" disabled={reviewPending} onClick={() => setReview({ kind: "cost", item: c, action: "approve" })} className="rounded-md border border-[#c9e4d5] bg-[#eef8f1] px-2 py-1 text-[10px] font-semibold text-[#347456] disabled:opacity-50" data-testid={`button-approve-cost-${c.id}`}><Check size={11} className="mr-1 inline" />Duyệt</button><button type="button" disabled={reviewPending} onClick={() => setReview({ kind: "cost", item: c, action: "reject" })} className="rounded-md border border-[#ecd0c9] bg-[#fff3f0] px-2 py-1 text-[10px] font-semibold text-[#9d5a4d] disabled:opacity-50" data-testid={`button-reject-cost-${c.id}`}><Ban size={11} className="mr-1 inline" />Từ chối</button></>}
          </div>
        </li>; })}</ul>
      </section>) : <div className="grid min-h-48 place-items-center px-6 text-center" data-testid="empty-costs"><div><Wallet className="mx-auto h-7 w-7 text-[#8fb3a5]" /><b className="mt-2 block text-sm text-[#3b5851]">Chưa có khoản chi</b><p className="mt-1 text-[11px] text-[#83938c]">{dossier.canWrite ? "Thêm dòng dự toán đầu tiên để bắt đầu lập ngân sách." : "Đối tác chưa lập dự toán cho hồ sơ này."}</p></div></div>}
    </Panel>}

    {tab === "documents" && <Panel className="overflow-hidden">
      <div className="border-b border-[#e7eeea] px-4 py-3"><Kicker>Private documents</Kicker><p className="mt-1 text-[10px] text-[#82928b]">Tài liệu riêng tư, chỉ tải xuống qua phiên đăng nhập. Tài liệu bị từ chối được thay bằng bản tải lên mới, bản cũ vẫn lưu trong lịch sử.</p></div>
      {dossier.canWrite && <UploadForm dossierId={dossier.id} milestones={milestones} onDone={onRefresh} notify={notify} />}
      {documents.length ? <ul className="divide-y divide-[#edf2ee]">{documents.map(doc => <li key={doc.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center" data-testid={`row-document-${doc.id}`}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#eef5f0] text-[#518474]">{doc.contentType === "application/pdf" ? <FileText size={15} /> : <ImageIcon size={15} />}</span>
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="truncate text-[12px] text-[#3c5753]">{doc.name}</b><Pill value={doc.status} /></div><small className="mt-1 block text-[10px] text-[#83938c]">{docCategories[doc.category]} · {milestoneName(doc.milestoneId)} · {fileSize(doc.size)} · {stamp(doc.createdAt)}</small>{doc.reviewNote && <p className={`mt-1 text-[10px] ${doc.status === "rejected" ? "text-[#9d5a4d]" : "text-[#5d7b70]"}`}>Ghi chú duyệt: {doc.reviewNote}</p>}</div>
        <div className="flex shrink-0 flex-wrap gap-1">
          {doc.status !== "uploading" ? <button type="button" disabled={downloading === doc.id} onClick={() => void download(doc)} className="rounded-md border border-[#dce7e2] px-2 py-1 text-[10px] font-semibold text-[#477266] hover:bg-[#f2f7f3] disabled:opacity-50" data-testid={`button-download-document-${doc.id}`}>{downloading === doc.id ? <LoaderCircle size={11} className="mr-1 inline animate-spin" /> : <Download size={11} className="mr-1 inline" />}Tải xuống</button> : <span className="inline-flex items-center gap-1 text-[10px] text-[#866b2a]"><CircleDashed size={11} />Chưa hoàn tất</span>}
          {dossier.canReview && doc.status === "submitted" && <><button type="button" disabled={reviewPending} onClick={() => setReview({ kind: "doc", item: doc, action: "approve" })} className="rounded-md border border-[#c9e4d5] bg-[#eef8f1] px-2 py-1 text-[10px] font-semibold text-[#347456] disabled:opacity-50" data-testid={`button-approve-document-${doc.id}`}><Check size={11} className="mr-1 inline" />Duyệt</button><button type="button" disabled={reviewPending} onClick={() => setReview({ kind: "doc", item: doc, action: "reject" })} className="rounded-md border border-[#ecd0c9] bg-[#fff3f0] px-2 py-1 text-[10px] font-semibold text-[#9d5a4d] disabled:opacity-50" data-testid={`button-reject-document-${doc.id}`}><Ban size={11} className="mr-1 inline" />Từ chối</button></>}
        </div>
      </li>)}</ul> : <div className="grid min-h-40 place-items-center px-6 text-center" data-testid="empty-documents"><div><FolderLock className="mx-auto h-7 w-7 text-[#8fb3a5]" /><b className="mt-2 block text-sm text-[#3b5851]">Chưa có tài liệu</b><p className="mt-1 text-[11px] text-[#83938c]">Giấy phép, báo giá và hồ sơ pháp lý sẽ được lưu tại đây.</p></div></div>}
    </Panel>}

    {tab === "history" && <Panel className="overflow-hidden">
      <div className="border-b border-[#e7eeea] px-4 py-3"><Kicker>Audit trail</Kicker><p className="mt-1 text-[10px] text-[#82928b]">Toàn bộ thao tác trên hồ sơ, không thể chỉnh sửa.</p></div>
      {sortedHistory.length ? <ol className="relative px-4 py-3" data-testid="list-dossier-history">{sortedHistory.map(ev => <li key={ev.id} className="relative border-l border-[#dce7e1] pb-4 pl-5 last:pb-0" data-testid={`row-history-${ev.id}`}>
        <span className="absolute -left-[5px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#4b9c80]" />
        <div className="flex flex-wrap items-baseline gap-x-2"><b className="text-[11px] text-[#3c5753]">{actionLabel[ev.action] ?? ev.action.replaceAll("_", " ")}</b>{entityName(ev.entityId) && <span className="text-[10px] text-[#5f7a72]">· {entityName(ev.entityId)}</span>}</div>
        <small className="mt-0.5 block text-[10px] text-[#83938c]">{ev.actorName ?? "Hệ thống"} · {stamp(ev.createdAt)}</small>
        {ev.note && <p className="mt-1 rounded-md bg-[#f6f9f6] px-2 py-1 text-[10px] leading-4 text-[#5f7570]">{ev.note}</p>}
      </li>)}</ol> : <div className="grid min-h-32 place-items-center text-[11px] text-[#83938c]" data-testid="empty-history"><span className="flex items-center gap-2"><History size={14} />Chưa có thao tác nào được ghi nhận.</span></div>}
    </Panel>}

    {costDialog && <CostDialog cost={costDialog.cost} milestones={milestones} pending={costPending} onClose={() => setCostDialog(null)} onSave={saveCost} />}
    {review && <ReviewDialog title={review.action === "submit" ? "Gửi khoản chi để duyệt" : review.action === "approve" ? "Xác nhận phê duyệt" : "Từ chối"} subject={review.kind === "cost" ? `${review.item.title} · ${money(review.item.plannedAmount)}` : review.item.name} action={review.action} pending={reviewPending} onClose={() => setReview(null)} onConfirm={confirmReview} />}
  </div>;
}

/* ---------------- Page ---------------- */
export default function SiteDossierPage() {
  const { auth } = usePortalAuth();
  const cache = useQueryClient();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const rawDossier = params.get("dossierId") ?? "";
  const dossierId = UUID.test(rawDossier) ? rawDossier : "";
  const proposalId = params.get("proposalId") ?? "";
  const locationId = params.get("locationId") ?? "";
  const { notice, setNotice } = useNotice();
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<unknown>(null);
  const openDossier = useOpenSiteDossier();
  const openRef = useRef(openDossier.mutateAsync);
  openRef.current = openDossier.mutateAsync;
  const autoOpened = useRef<string>("");
  const identity = auth?.id ?? "";
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const lastIdentity = useRef(identity);

  // Identity change: drop all dossier state and return to index.
  useEffect(() => {
    if (lastIdentity.current && lastIdentity.current !== identity) {
      cache.removeQueries({ predicate: q => String(q.queryKey[0] ?? "").includes("/site-development/dossier") });
      autoOpened.current = ""; setOpenError(null); setOpening(null); setNotice({ message: "" });
      setLocation("/site-development/dossier", { replace: true });
    }
    lastIdentity.current = identity;
  }, [identity, cache, setLocation, setNotice]);

  const detail = useGetSiteDossier(dossierId, { query: { enabled: Boolean(dossierId) && Boolean(identity), queryKey: [...getGetSiteDossierQueryKey(dossierId), identity], refetchInterval: 30000, refetchIntervalInBackground: false, retry: 1 } });
  const current = detail.data && detail.data.dossier.id === dossierId ? detail.data : undefined;

  const open = async (targetType: "proposal" | "site", targetId: string) => {
    const requestedIdentity = identity;
    const key = `${targetType}-${targetId}`;
    setOpening(key); setOpenError(null); setNotice({ message: "" });
    try {
      const d = await openRef.current({ data: { targetType, targetId } });
      if (identityRef.current !== requestedIdentity) return;
      void cache.invalidateQueries({ queryKey: getListSiteDossierTargetsQueryKey() });
      setLocation(`/site-development/dossier?dossierId=${d.id}`, { replace: true });
    } catch (err) { setOpenError(err); }
    finally { setOpening(null); }
  };
  const openRefFn = useRef(open);
  openRefFn.current = open;

  useEffect(() => {
    if (dossierId || !identity) return;
    const target = UUID.test(proposalId) ? { t: "proposal" as const, id: proposalId } : UUID.test(locationId) ? { t: "site" as const, id: locationId } : null;
    if (!target) return;
    const key = `${identity}:${target.t}:${target.id}`;
    if (autoOpened.current === key) return;
    autoOpened.current = key;
    void openRefFn.current(target.t, target.id);
  }, [dossierId, proposalId, locationId, identity]);

  const invalidProposal = ((Boolean(proposalId) && !UUID.test(proposalId)) || (Boolean(locationId) && !UUID.test(locationId))) && !dossierId;
  const invalidDossier = Boolean(rawDossier) && !dossierId;
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: getGetSiteDossierQueryKey(dossierId) });
    void cache.invalidateQueries({ queryKey: getListSiteDossierTargetsQueryKey() });
  };
  const notify = (message: string, error?: boolean) => setNotice({ message, error });
  const back = () => { setNotice({ message: "" }); setOpenError(null); autoOpened.current = ""; setLocation("/site-development/dossier"); };

  return <Module>
    <div className="wc-development">
      <PageHeading eyebrow="WashConnect / site development / dossier" title="Ngân sách & hồ sơ" description="Một sổ ghi chung cho dự toán, chi phí thực tế và tài liệu riêng tư của từng địa điểm, mỗi thay đổi đều có người chịu trách nhiệm." action={<Link href="/site-development" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#cfddd6] bg-white px-3.5 text-xs font-semibold text-[#476860] hover:bg-[#f2f7f3]" data-testid="link-dossier-site-development"><ArrowLeft size={14} />Site Development</Link>} />
      <div className="mb-3 space-y-2" aria-live="polite">
        {notice.message && <div className="relative"><Feedback message={notice.message} error={notice.error} /><button type="button" onClick={() => setNotice({ message: "" })} aria-label="Đóng thông báo" className="absolute right-2 top-2 rounded p-1 text-current opacity-60 hover:opacity-100" data-testid="button-dismiss-notice"><X size={13} /></button></div>}
      </div>
      {(dossierId || opening || openError || invalidDossier || invalidProposal) && <button type="button" onClick={back} className="mb-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#377e70] hover:text-[#1f5f55]" data-testid="button-back-to-index"><ArrowLeft size={13} />Chọn hồ sơ khác</button>}
      {invalidDossier || invalidProposal ? <Panel><div className="m-4 rounded-xl border border-[#ecd0c9] bg-[#fff5f2] p-4 text-[11px] text-[#8c493e]" role="alert" data-testid="dossier-invalid-link"><b className="block text-xs">Liên kết không hợp lệ</b>Mã hồ sơ hoặc mã đề xuất trong đường dẫn không đúng định dạng.</div></Panel>
        : dossierId ? (detail.isError ? <Panel><ErrorBox error={detail.error} onRetry={() => void detail.refetch()} title="Không thể tải hồ sơ" /></Panel>
          : current ? <DossierWorkspace key={current.dossier.id} detail={current} onRefresh={refresh} notify={notify} />
            : <Panel><Skel rows={6} /></Panel>)
          : opening ? <Panel><div className="flex items-center gap-3 p-6 text-[12px] text-[#4d6862]" role="status"><LoaderCircle size={16} className="animate-spin text-[#418471]" />Đang mở hồ sơ…</div></Panel>
            : openError ? <Panel><ErrorBox error={openError} title="Không thể mở hồ sơ" onRetry={UUID.test(proposalId) ? () => { autoOpened.current = ""; void open("proposal", proposalId); } : UUID.test(locationId) ? () => { autoOpened.current = ""; void open("site", locationId); } : undefined} /></Panel>
              : <TargetPicker key={identity} identity={identity} opening={opening} onOpen={t => void open(t.targetType, t.targetId)} />}
    </div>
  </Module>;
}
