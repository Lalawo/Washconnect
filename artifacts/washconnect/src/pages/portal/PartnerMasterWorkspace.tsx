import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowUpRight, Check, ClipboardList, Pencil, Plus, Search, Send, ShieldCheck, Trash2, Upload } from "lucide-react";
import {
  getGetPartner360QueryKey,
  getListOrganizationsQueryKey,
  getListPartnersQueryKey,
  useCreatePartner,
  useListOrganizations,
  useListPartners,
  useUpdatePartner,
  type Partner,
  type PartnerCreateInput,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, formatDate, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { MasterDataImportDialog } from "@/components/MasterDataImportDialog";
import { DeleteRecordsDialog, type DeletableRecord } from "@/components/portal/DeleteRecordsDialog";
import { FranchisePartnerSection } from "./FranchisePartnerSection";

type PartnerDraft = Omit<PartnerCreateInput, "organizationId"> & { organizationId: string };
const emptyDraft = (): PartnerDraft => ({
  organizationId: "", partnerCode: "", partnerName: "", taxCode: "", partnerTypeCode: "",
  legalEntityName: "", businessRegistrationNumber: "", registeredAddress: "",
  representativeName: "", representativeTitle: "", websiteUrl: "", contactName: "",
  contactEmail: "", contactPhone: "", settlementBankName: "", settlementAccountHolder: "",
  settlementAccountLast4: "", settlementBranch: "",
});
const partnerTypeCodes = ["COMPANY_OWNED", "FRANCHISE", "MANAGED_OPERATOR"] as const;
type PartnerField = { key: keyof PartnerDraft; label: string; required?: boolean; type?: string; wide?: boolean; max?: number; placeholder?: string; onboarding?: boolean };
// Primary fields are shown first; the rest is grouped in collapsible sections
// and only needed before submitting onboarding (marked "cần khi gửi duyệt").
const fieldGroups: Array<{ title: string; collapsible?: boolean; fields: PartnerField[] }> = [
  { title: "Thông tin chính", fields: [
    { key: "partnerName", label: "Tên đối tác", required: true, placeholder: "VD: Công ty Rửa xe Sài Gòn" },
    { key: "partnerCode", label: "Mã đối tác", required: true, placeholder: "Tự tạo từ tên, có thể sửa" },
    { key: "taxCode", label: "Mã số thuế (10 số)", max: 10, onboarding: true, placeholder: "0312345678" },
    { key: "contactName", label: "Người liên hệ", onboarding: true },
    { key: "contactPhone", label: "Điện thoại", type: "tel", onboarding: true },
    { key: "contactEmail", label: "Email", type: "email", onboarding: true },
  ] },
  { title: "Thông tin pháp lý", collapsible: true, fields: [
    { key: "legalEntityName", label: "Tên pháp nhân", onboarding: true, placeholder: "Để trống sẽ dùng tên đối tác" },
    { key: "businessRegistrationNumber", label: "Số đăng ký kinh doanh", onboarding: true, placeholder: "Để trống sẽ dùng mã số thuế" },
    { key: "registeredAddress", label: "Địa chỉ đăng ký", wide: true, onboarding: true },
    { key: "representativeName", label: "Người đại diện pháp luật", onboarding: true }, { key: "representativeTitle", label: "Chức danh" },
    { key: "websiteUrl", label: "Website", type: "url" },
  ] },
  { title: "Tài khoản nhận thanh toán · chỉ lưu 4 số cuối", collapsible: true, fields: [
    { key: "settlementBankName", label: "Ngân hàng" }, { key: "settlementBranch", label: "Chi nhánh" },
    { key: "settlementAccountHolder", label: "Chủ tài khoản" }, { key: "settlementAccountLast4", label: "4 số cuối", max: 4 },
  ] },
];
const onboardingFields: Array<{ key: keyof Partner; label: string }> = [
  { key: "partnerTypeCode", label: "Mô hình đối tác" }, { key: "taxCode", label: "Mã số thuế" },
  { key: "legalEntityName", label: "Tên pháp nhân" }, { key: "businessRegistrationNumber", label: "Số đăng ký kinh doanh" },
  { key: "registeredAddress", label: "Địa chỉ đăng ký" }, { key: "representativeName", label: "Người đại diện" },
  { key: "contactName", label: "Người liên hệ" }, { key: "contactEmail", label: "Email" }, { key: "contactPhone", label: "Điện thoại" },
];
/** "Công ty Rửa xe Sài Gòn" → "CONG-TY-RUA-XE-SAI-GON" */
function suggestCode(name: string) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "D")
    .toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

export function PartnerMasterWorkspace() {
  const client = useQueryClient();
  const routeSearch = useSearch();
  const params = new URLSearchParams(routeSearch);
  const franchiseView = ["agreements", "territories"].includes(params.get("view") ?? "");
  const [search, setSearch] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<DeletableRecord[] | null>(null);
  const toggleSelected = (id: string) => setSelectedIds((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Partner | null>(null);
  const [draft, setDraft] = useState<PartnerDraft>(emptyDraft);
  const [reviewNote, setReviewNote] = useState("");
  const { auth } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin } });
  const organizationsQuery = useListOrganizations({ query: { queryKey: getListOrganizationsQueryKey(), enabled: admin } });
  const create = useCreatePartner();
  const update = useUpdatePartner();
  const { notice, setNotice } = useNotice();
  const partners = useMemo(() => (partnersQuery.data ?? []).filter((partner) =>
    `${partner.partnerName} ${partner.partnerCode} ${partner.taxCode ?? ""} ${partner.legalEntityName}`.toLowerCase().includes(search.toLowerCase())), [partnersQuery.data, search]);
  const organizations = organizationsQuery.data ?? [];
  const recordOf = (partner: Partner): DeletableRecord => ({ id: partner.id, name: partner.partnerName, code: partner.partnerCode });
  const selectedRecords = partners.filter(({ id }) => selectedIds.has(id)).map(recordOf);
  const refresh = (partnerId?: string) => {
    void client.invalidateQueries({ queryKey: getListPartnersQueryKey() });
    if (partnerId) void client.invalidateQueries({ queryKey: getGetPartner360QueryKey(partnerId) });
  };
  const openCreate = () => { setEditing(null); setDraft({ ...emptyDraft(), organizationId: organizations.length === 1 ? organizations[0].id : "" }); setNotice({ message: "" }); setDialogOpen(true); };
  const [, setLocation] = useLocation();
  // Menu entry "Create Partner" links to /partners?create=1: open the form once, then drop the flag.
  useEffect(() => {
    if (!admin || params.get("create") !== "1") return;
    openCreate();
    params.delete("create");
    setLocation(`/partners${params.size ? `?${params.toString()}` : ""}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, routeSearch]);
  const openEdit = (partner: Partner) => {
    setEditing(partner);
    const fields = emptyDraft();
    for (const key of Object.keys(fields) as Array<keyof PartnerDraft>) {
      if (key !== "organizationId") (fields[key] as string) = String(partner[key as keyof Partner] ?? "");
    }
    fields.organizationId = partner.organizationId;
    setDraft(fields); setReviewNote(partner.onboardingReviewNote ?? "");
    setNotice({ message: "" }); setDialogOpen(true);
  };
  const setField = (key: keyof PartnerDraft, value: string) => setDraft((old) => {
    const next = { ...old, [key]: value };
    if (key === "partnerName" && !editing && (!old.partnerCode || old.partnerCode === suggestCode(old.partnerName))) next.partnerCode = suggestCode(value);
    if (key === "taxCode") next.taxCode = value.replace(/\D/g, "").slice(0, 10);
    return next;
  });
  const submitDraft = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.organizationId || draft.partnerCode.trim().length < 2 || draft.partnerName.trim().length < 2) {
      setNotice({ message: "Chọn tổ chức và nhập mã, tên đối tác hợp lệ.", error: true }); return;
    }
    if (draft.taxCode && !/^\d{10}$/.test(draft.taxCode)) {
      setNotice({ message: "Mã số thuế cần đúng 10 chữ số.", error: true }); return;
    }
    if (draft.partnerTypeCode && !partnerTypeCodes.includes(draft.partnerTypeCode as (typeof partnerTypeCodes)[number])) {
      setNotice({ message: "Loại đối tác phải là COMPANY_OWNED, FRANCHISE hoặc MANAGED_OPERATOR.", error: true }); return;
    }
    if (draft.settlementAccountLast4 && !/^\d{4}$/.test(draft.settlementAccountLast4)) {
      setNotice({ message: "Chỉ nhập đúng 4 số cuối tài khoản thanh toán.", error: true }); return;
    }
    if (draft.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.contactEmail)) {
      setNotice({ message: "Email liên hệ không hợp lệ.", error: true }); return;
    }
    const data = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value])) as PartnerDraft;
    if (!data.legalEntityName) data.legalEntityName = data.partnerName;
    if (!data.businessRegistrationNumber && data.taxCode) data.businessRegistrationNumber = data.taxCode;
    if (editing) {
      const { organizationId, ...updates } = data;
      void organizationId;
      update.mutate({ id: editing.id, data: { ...updates, onboardingReviewNote: reviewNote.trim() } }, {
        onSuccess: () => { refresh(editing.id); setDialogOpen(false); setNotice({ message: "Đã lưu hồ sơ đối tác." }); },
        onError: (e) => setNotice({ message: `Không thể cập nhật hồ sơ. ${errorText(e)}`, error: true }),
      });
    } else {
      const clean = Object.fromEntries(Object.entries(data).filter(([key, value]) => key === "organizationId" || value !== "")) as unknown as PartnerCreateInput;
      create.mutate({ data: clean }, {
        onSuccess: () => { refresh(); setDialogOpen(false); setNotice({ message: "Đã tạo master record đối tác ở trạng thái nháp." }); },
        onError: (e) => setNotice({ message: `Không thể tạo hồ sơ. ${errorText(e)}`, error: true }),
      });
    }
  };
  const transition = (partner: Partner, onboardingStatus: "submitted" | "approved" | "returned") => {
    if (onboardingStatus === "submitted") {
      const required = [
        partner.partnerTypeCode,
        partner.legalEntityName,
        partner.taxCode,
        partner.businessRegistrationNumber,
        partner.registeredAddress,
        partner.representativeName,
        partner.contactName,
        partner.contactEmail,
        partner.contactPhone,
      ];
      void required;
      const missing = onboardingFields.filter(({ key }) => !String(partner[key] ?? "").trim()).map(({ label }) => label);
      if (partner.taxCode && !/^\d{10}$/.test(partner.taxCode)) missing.push("Mã số thuế đúng 10 số");
      if (missing.length) {
        openEdit(partner);
        setNotice({ message: `Cần bổ sung trước khi gửi duyệt: ${missing.join(", ")}.`, error: true }); return;
      }
    }
    const note = onboardingStatus === "returned" ? window.prompt("Nêu lý do trả hồ sơ:")?.trim() : "";
    if (onboardingStatus === "returned" && (!note || note.length < 3)) return;
    update.mutate({ id: partner.id, data: { onboardingStatus, ...(note ? { onboardingReviewNote: note } : {}) } }, {
      onSuccess: () => { refresh(partner.id); setNotice({ message: onboardingStatus === "submitted" ? "Đã gửi hồ sơ onboarding để rà soát; đây chưa phải phê duyệt." : onboardingStatus === "approved" ? "Đã ghi nhận quyết định phê duyệt onboarding." : "Đã trả hồ sơ kèm ghi chú." }); },
      onError: (e) => setNotice({ message: `Không thể cập nhật trạng thái onboarding. ${errorText(e)}`, error: true }),
    });
  };
  const currentPartnerId = params.get("partnerId") ?? partners[0]?.id ?? "";

  return <Module>
    <PageHeading eyebrow="Quản trị mạng lưới / master data" title={franchiseView ? (params.get("view") === "agreements" ? "Hợp đồng nhượng quyền" : "Phân công địa bàn") : "Đối tác"} description={franchiseView ? "Hồ sơ hợp đồng, phạm vi địa bàn và lịch sử theo master record đối tác." : "Hồ sơ đối tác là bản ghi chủ quản; onboarding được gửi và rà soát riêng, không tự động kích hoạt quyền vận hành."} action={!franchiseView && admin ? <><ActionButton kind="secondary" onClick={() => setImportOpen(true)} testId="button-import-partners"><Upload className="h-4 w-4" />Nhập danh sách</ActionButton><ActionButton onClick={openCreate}><Plus className="h-4 w-4" />Thêm đối tác</ActionButton></> : undefined} />
    {admin && <MasterDataImportDialog kind="partners" open={importOpen} onOpenChange={setImportOpen} onImported={() => { void client.invalidateQueries({ queryKey: getListPartnersQueryKey() }); void client.invalidateQueries({ queryKey: getListOrganizationsQueryKey() }); }} />}
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {!admin ? <Panel className="p-8 text-center"><ShieldCheck className="mx-auto text-[#7caaa0]" /><p className="mt-3 text-sm font-semibold text-[#334b4d]">Danh mục này chỉ dành cho Super Admin.</p></Panel>
      : franchiseView ? <div className="space-y-4">
        <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-sm font-semibold text-[#2c4547]">Hồ sơ đối tác</h2><p className="mt-1 text-xs text-[#82918f]">Các surfaces hợp đồng và địa bàn hiện hữu vẫn được giữ nguyên.</p></div><select value={currentPartnerId} onChange={(e) => { const next = new URLSearchParams(routeSearch); next.set("partnerId", e.target.value); window.history.replaceState(null, "", `/partners?${next}`); window.dispatchEvent(new PopStateEvent("popstate")); }} className={textInputClass()}>{partners.map((p) => <option key={p.id} value={p.id}>{p.partnerName} · {p.partnerCode}</option>)}</select></Panel>
        {currentPartnerId && <FranchisePartnerSection partnerId={currentPartnerId} admin />}
      </div>
      : <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="font-semibold text-[#2c4547]">Danh sách đối tác</h2><p className="mt-1 text-xs text-[#82918f]">{partners.length} hồ sơ · mã ngân hàng chỉ hiển thị 4 số cuối</p></div><label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(e) => setSearch(e.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm tên, mã, MST" /></label></div>
        {admin && partners.length > 0 && <div className="flex flex-wrap items-center gap-3 border-b border-[#e4ece9] bg-[#fafcfb] px-4 py-2.5 text-xs text-[#526c6b] sm:px-5"><label className="inline-flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[#176c70]" checked={partners.every(({ id }) => selectedIds.has(id))} onChange={(event) => setSelectedIds(event.target.checked ? new Set(partners.map(({ id }) => id)) : new Set())} data-testid="checkbox-select-all" />Chọn tất cả {partners.length} đối tác đang hiển thị</label>{selectedRecords.length > 0 && <button type="button" onClick={() => setDeleting(selectedRecords)} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[#e3beb3] px-3 font-semibold text-[#a8432f] hover:bg-[#fff3ef]" data-testid="button-delete-selected"><Trash2 className="h-3.5 w-3.5" />Xoá {selectedRecords.length} đối tác đã chọn</button>}</div>}
        {partnersQuery.isLoading || organizationsQuery.isLoading ? <QueryState loading onRetry={() => { void partnersQuery.refetch(); void organizationsQuery.refetch(); }} />
          : partnersQuery.isError ? <QueryState loading={false} error={partnersQuery.error} onRetry={() => void partnersQuery.refetch()} />
            : partners.length ? <div className="divide-y divide-[#edf1ef]">{partners.map((p) => <article key={p.id} className="grid gap-3 px-4 py-4 md:grid-cols-[minmax(220px,1.2fr)_minmax(190px,1fr)_140px_auto] md:items-center md:px-5">
              <div className="flex min-w-0 gap-3"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#176c70]" checked={selectedIds.has(p.id)} onChange={() => toggleSelected(p.id)} aria-label={`Chọn ${p.partnerName}`} /><div className="min-w-0"><Link href={`/partners/${p.id}`} className="inline-flex items-center gap-1 text-sm font-semibold text-[#2e4648] hover:text-[#176c70]">{p.partnerName}<ArrowUpRight size={13} /></Link><p className="mt-1 font-mono text-[10px] text-[#82918f]">{p.partnerCode} · MST {p.taxCode || "chưa cập nhật"}</p><p className="mt-1 truncate text-[10px] text-[#718481]">{p.legalEntityName || p.contactName || "Chưa cập nhật pháp nhân"}</p></div></div>
              <div><p className="text-[9px] uppercase tracking-wider text-[#93a19a]">Tổ chức</p><p className="mt-1 text-xs text-[#526c6b]">{organizations.find((o) => o.id === p.organizationId)?.organizationName ?? "Không có thông tin"}</p><p className="mt-1 text-[10px] text-[#82918f]">Đại diện: {p.representativeName || "Chưa cập nhật"}</p></div>
              <div className="flex flex-wrap gap-1.5"><StatusTag value={p.status} /><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${p.onboardingStatus === "approved" ? "bg-[#e8f4eb] text-[#3f7d63]" : p.onboardingStatus === "returned" ? "bg-[#fff1e9] text-[#a2624c]" : p.onboardingStatus === "submitted" ? "bg-[#edf3fa] text-[#597c9a]" : "bg-[#f1f3ed] text-[#7a8267]"}`}>{p.onboardingStatus === "approved" ? "Onboarding · đã duyệt" : p.onboardingStatus === "returned" ? "Onboarding · trả lại" : p.onboardingStatus === "submitted" ? "Onboarding · chờ rà soát" : "Onboarding · nháp"}</span></div>
              <div className="flex flex-wrap gap-1">{p.onboardingStatus === "draft" || p.onboardingStatus === "returned" ? <button type="button" onClick={() => transition(p, "submitted")} className="inline-flex min-h-8 items-center gap-1 rounded-md bg-[#eaf5ee] px-2.5 text-[10px] font-semibold text-[#397967]"><Send size={12} />Gửi rà soát</button> : null}{p.onboardingStatus === "submitted" && <><button type="button" onClick={() => transition(p, "approved")} className="inline-flex min-h-8 items-center gap-1 rounded-md bg-[#eaf5ee] px-2.5 text-[10px] font-semibold text-[#397967]"><Check size={12} />Phê duyệt</button><button type="button" onClick={() => transition(p, "returned")} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-[#e8d3c9] px-2.5 text-[10px] font-semibold text-[#9a614f]">Trả hồ sơ</button></>}<button type="button" onClick={() => openEdit(p)} className="inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 text-[10px] font-semibold text-[#477b77] hover:bg-[#eef6f3]"><Pencil size={12} />Sửa</button><Link href={`/partners/${p.id}`} className="inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 text-[10px] font-semibold text-[#477b77] hover:bg-[#eef6f3]"><ClipboardList size={12} />360°</Link><button type="button" onClick={() => setDeleting([recordOf(p)])} className="inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 text-[10px] font-semibold text-[#a8432f] hover:bg-[#fff3ef]"><Trash2 size={12} />Xoá</button></div>
            </article>)}</div>
              : <QueryState loading={false} onRetry={() => void partnersQuery.refetch()} empty emptyTitle={search ? "Không tìm thấy đối tác" : "Chưa có master record đối tác"} />}
      </Panel>}
    {deleting && <DeleteRecordsDialog kind="partners" records={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setSelectedIds(new Set()); void client.invalidateQueries({ queryKey: getListPartnersQueryKey() }); void client.invalidateQueries({ queryKey: getListOrganizationsQueryKey() }); }} />}
    {dialogOpen && <Dialog title={editing ? "Cập nhật hồ sơ master" : "Tạo partner master"} onClose={() => setDialogOpen(false)}>
      <form noValidate onSubmit={submitDraft} className="max-h-[78vh] space-y-4 overflow-y-auto pr-1">
        <p className="rounded-lg border border-[#dce9e1] bg-[#f4f8f4] p-3 text-[11px] leading-5 text-[#687e75]">Chỉ cần nhập các trường có dấu * để tạo hồ sơ. Các thông tin khác bổ sung sau, trước khi bấm “Gửi rà soát”.</p>
        <FormField label="Tổ chức quản lý"><select value={draft.organizationId} onChange={(e) => setField("organizationId", e.target.value)} className={textInputClass()} required disabled={Boolean(editing)}><option value="">Chọn tổ chức</option>{organizations.map((org) => <option key={org.id} value={org.id}>{org.organizationName} · {org.organizationCode}</option>)}</select></FormField>
         <fieldset className="rounded-xl border border-[#e0e9e3] p-3"><legend className="px-1 text-[10px] font-bold uppercase tracking-[.1em] text-[#528273]">Loại đối tác</legend><FormField label="Mô hình đối tác"><select value={draft.partnerTypeCode ?? ""} onChange={(e) => setField("partnerTypeCode", e.target.value)} className={textInputClass()}><option value="">Chọn mô hình</option><option value="COMPANY_OWNED">Chuỗi tự đầu tư</option><option value="FRANCHISE">Nhượng quyền</option><option value="MANAGED_OPERATOR">Đối tác hợp tác</option></select></FormField></fieldset>
         {fieldGroups.map((group) => {
           const fields = <div className="grid gap-3 sm:grid-cols-2">{group.fields.map((field) => <div key={field.key} className={field.wide ? "sm:col-span-2" : ""}><FormField label={`${field.label}${field.required ? " *" : ""}`} hint={field.onboarding && !field.required ? "Cần khi gửi duyệt" : undefined}><input type={field.type ?? "text"} value={String(draft[field.key] ?? "")} onChange={(e) => setField(field.key, e.target.value)} required={field.required} placeholder={field.placeholder} maxLength={field.max ?? (field.key === "registeredAddress" ? 500 : 320)} inputMode={field.key === "taxCode" || field.key === "settlementAccountLast4" ? "numeric" : undefined} className={textInputClass()} /></FormField></div>)}</div>;
           const filled = group.fields.filter((field) => String(draft[field.key] ?? "").trim()).length;
           return group.collapsible
             ? <details key={group.title} className="rounded-xl border border-[#e0e9e3] p-3" open={Boolean(editing) && filled > 0}><summary className="cursor-pointer text-[11px] font-bold text-[#3f6f63]">{group.title} <span className="font-normal text-[#8a9b96]">· {filled}/{group.fields.length} đã nhập · có thể bổ sung sau</span></summary><div className="mt-3">{fields}</div>{group.title.startsWith("Tài khoản") && <p className="mt-2 text-[9px] text-[#9b7652]">Không nhập hoặc lưu toàn bộ số tài khoản. Chỉ cung cấp bốn số cuối.</p>}</details>
             : <fieldset key={group.title} className="rounded-xl border border-[#cfe3d8] bg-[#fbfdfb] p-3"><legend className="px-1 text-[10px] font-bold uppercase tracking-[.1em] text-[#528273]">{group.title}</legend>{fields}</fieldset>;
         })}
         {editing && <><FormField label="Ghi chú rà soát onboarding"><textarea value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} maxLength={1000} className={`${textInputClass()} min-h-20`} /></FormField><FormField label="Trạng thái master"><select value={editing.status} onChange={(e) => update.mutate({ id: editing.id, data: { status: e.target.value as "active" | "suspended" } }, { onSuccess: () => refresh(editing.id) })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField></>}
        {notice.message && <Feedback message={notice.message} error={notice.error} />}
        <div className="sticky bottom-0 flex justify-end gap-2 border-t border-[#e4ece7] bg-white py-3"><ActionButton kind="secondary" onClick={() => setDialogOpen(false)}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending || update.isPending}><SubmitLabel pending={create.isPending || update.isPending}>{editing ? "Lưu hồ sơ" : "Tạo hồ sơ"}</SubmitLabel></ActionButton></div>
      </form>
    </Dialog>}
  </Module>;
}
