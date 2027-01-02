import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FileText, History, MapPinned, Plus, ShieldCheck } from "lucide-react";
import {
  getGetFranchisePartnerProfileQueryKey,
  getListDistrictsQueryKey,
  getListProvincesQueryKey,
  getListWardsQueryKey,
  useCheckFranchiseTerritoryConflicts,
  useCreateFranchiseContract,
  useCreateFranchiseTerritory,
  useGetFranchisePartnerProfile,
  useListDistricts,
  useListProvinces,
  useListWards,
  useUpdateFranchiseContract,
  useUpdateFranchiseTerritory,
  type FranchiseContract,
  type FranchiseContractInput,
  type FranchiseTerritory,
  type FranchiseTerritoryConflictInput,
  type FranchiseTerritorySaveInput,
} from "@workspace/api-client-react";
import { Form, FormField as ShadFormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { ActionButton, Dialog, errorText, Feedback, Panel, QueryState, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

const today = new Date().toISOString().slice(0, 10);
const shortDate = (value?: string | null) => value ? new Date(value).toLocaleDateString("vi-VN", { day: "2-digit", month: "short", year: "numeric" }) : "Không thời hạn";
const pretty = (value: string) => ({
  franchise: "Nhượng quyền",
  partnership: "Hợp tác",
  renewal: "Gia hạn",
  amendment: "Sửa đổi",
  draft: "Bản nháp",
  active: "Đang hiệu lực",
  expired: "Hết hạn",
  terminated: "Chấm dứt",
  province: "Tỉnh / thành",
  district: "Quận / huyện",
  ward: "Phường / xã",
  exclusive: "Độc quyền",
  non_exclusive: "Không độc quyền",
  requires_approval: "Cần phê duyệt",
  open: "Mở",
  suspended: "Tạm ngưng",
  approved: "Đã duyệt",
  rejected: "Từ chối",
  needs_information: "Cần bổ sung",
  submitted: "Đã gửi",
}[value] ?? value.replaceAll("_", " "));
const dateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Chọn ngày hợp lệ.")
  .refine(value => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Chọn ngày hợp lệ.");
const optionalDateSchema = z.union([z.literal(""), dateSchema]);
const contractSchema = z.object({
  applicationId: z.string().max(100, "Mã hồ sơ không hợp lệ."),
  contractNumber: z.string().trim().min(2, "Nhập ít nhất 2 ký tự.").max(80, "Tối đa 80 ký tự."),
  contractType: z.enum(["franchise", "partnership", "renewal", "amendment"]),
  status: z.enum(["draft", "active", "expired", "terminated"]),
  effectiveFrom: dateSchema,
  effectiveTo: optionalDateSchema,
  renewalAt: optionalDateSchema,
  committedLocationCount: z.string().regex(/^\d+$/, "Nhập số nguyên hợp lệ.").refine(value => Number(value) >= 0 && Number(value) <= 10000, "Số lượng phải từ 0 đến 10.000."),
  developmentRights: z.string().max(4000, "Tối đa 4.000 ký tự."),
  termsSummary: z.string().max(4000, "Tối đa 4.000 ký tự."),
  documentLabel: z.string().max(200, "Tối đa 200 ký tự."),
  documentReference: z.string().max(1000, "Tối đa 1.000 ký tự."),
}).superRefine((value, context) => {
  if (value.effectiveTo && value.effectiveTo < value.effectiveFrom) context.addIssue({ code: z.ZodIssueCode.custom, path: ["effectiveTo"], message: "Ngày kết thúc phải từ ngày bắt đầu trở đi." });
  if (value.renewalAt && value.renewalAt < value.effectiveFrom) context.addIssue({ code: z.ZodIssueCode.custom, path: ["renewalAt"], message: "Ngày gia hạn phải từ ngày bắt đầu trở đi." });
});
type ContractForm = z.infer<typeof contractSchema>;
const emptyContract: ContractForm = { applicationId: "", contractNumber: "", contractType: "franchise", status: "draft", effectiveFrom: today, effectiveTo: "", renewalAt: "", committedLocationCount: "1", developmentRights: "", termsSummary: "", documentLabel: "", documentReference: "" };
const territorySchema = z.object({
  contractId: z.string().min(1, "Chọn hợp đồng.").max(100, "Mã hợp đồng không hợp lệ."),
  scopeLevel: z.enum(["province", "district", "ward"]),
  provinceId: z.string().min(1, "Chọn tỉnh / thành.").max(100, "Mã địa bàn không hợp lệ."),
  districtId: z.string().max(100, "Mã quận / huyện không hợp lệ."),
  wardId: z.string().max(100, "Mã phường / xã không hợp lệ."),
  territoryMode: z.enum(["exclusive", "non_exclusive", "requires_approval", "open"]),
  status: z.enum(["active", "suspended", "expired"]),
  effectiveFrom: dateSchema,
  effectiveTo: optionalDateSchema,
  acknowledgeConflicts: z.boolean(),
}).superRefine((value, context) => {
  if (value.scopeLevel !== "province" && !value.districtId) context.addIssue({ code: z.ZodIssueCode.custom, path: ["districtId"], message: "Chọn quận / huyện." });
  if (value.scopeLevel === "ward" && !value.wardId) context.addIssue({ code: z.ZodIssueCode.custom, path: ["wardId"], message: "Chọn phường / xã." });
  if (value.effectiveTo && value.effectiveTo < value.effectiveFrom) context.addIssue({ code: z.ZodIssueCode.custom, path: ["effectiveTo"], message: "Ngày kết thúc phải từ ngày bắt đầu trở đi." });
});
type TerritoryForm = z.infer<typeof territorySchema>;
const emptyTerritory: TerritoryForm = { contractId: "", scopeLevel: "province", provinceId: "", districtId: "", wardId: "", territoryMode: "exclusive", status: "active", effectiveFrom: today, effectiveTo: "", acknowledgeConflicts: false };

export function FranchisePartnerSection({ partnerId, admin = false }: { partnerId: string; admin?: boolean }) {
  const client = useQueryClient();
  const profile = useGetFranchisePartnerProfile(partnerId, { query: { queryKey: getGetFranchisePartnerProfileQueryKey(partnerId), enabled: Boolean(partnerId) } });
  const createContract = useCreateFranchiseContract();
  const updateContract = useUpdateFranchiseContract();
  const checkConflicts = useCheckFranchiseTerritoryConflicts();
  const createTerritory = useCreateFranchiseTerritory();
  const updateTerritory = useUpdateFranchiseTerritory();
  const provinces = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey() } });
  const [contractOpen, setContractOpen] = useState(false);
  const [contractEditing, setContractEditing] = useState<FranchiseContract | null>(null);
  const contractForm = useForm<ContractForm>({ resolver: zodResolver(contractSchema), defaultValues: emptyContract });
  const [territoryOpen, setTerritoryOpen] = useState(false);
  const [territoryEditing, setTerritoryEditing] = useState<FranchiseTerritory | null>(null);
  const territoryForm = useForm<TerritoryForm>({ resolver: zodResolver(territorySchema), defaultValues: emptyTerritory });
  const [conflicts, setConflicts] = useState<Awaited<ReturnType<typeof checkConflicts.mutateAsync>>["conflicts"]>([]);
  const { notice, setNotice } = useNotice();
  const selectedProvinceId = territoryForm.watch("provinceId");
  const selectedDistrictId = territoryForm.watch("districtId");
  const selectedScope = territoryForm.watch("scopeLevel");
  const provinceParams = useMemo(() => ({ provinceId: selectedProvinceId }), [selectedProvinceId]);
  const districts = useListDistricts(provinceParams, { query: { queryKey: getListDistrictsQueryKey(provinceParams), enabled: Boolean(selectedProvinceId) } });
  const wardParams = useMemo(() => ({ districtId: selectedDistrictId }), [selectedDistrictId]);
  const wards = useListWards(wardParams, { query: { queryKey: getListWardsQueryKey(wardParams), enabled: Boolean(selectedDistrictId) } });
  const data = profile.data;
  const refresh = () => void client.invalidateQueries({ queryKey: getGetFranchisePartnerProfileQueryKey(partnerId) });
  const openContract = (contract?: FranchiseContract) => {
    setContractEditing(contract ?? null);
    contractForm.reset(contract ? { applicationId: contract.applicationId ?? "", contractNumber: contract.contractNumber, contractType: contract.contractType, status: contract.status, effectiveFrom: contract.effectiveFrom, effectiveTo: contract.effectiveTo ?? "", renewalAt: contract.renewalAt ?? "", committedLocationCount: String(contract.committedLocationCount), developmentRights: contract.developmentRights, termsSummary: contract.termsSummary, documentLabel: contract.documentLabel, documentReference: contract.documentReference } : { ...emptyContract, applicationId: data?.applications.find(a => a.status === "approved" && a.partnerId === partnerId)?.id ?? "" });
    setContractOpen(true);
  };
  const submitContract = (values: ContractForm) => {
    const input = { applicationId: values.applicationId || null, contractNumber: values.contractNumber, contractType: values.contractType, status: values.status, effectiveFrom: values.effectiveFrom, effectiveTo: values.effectiveTo || null, renewalAt: values.renewalAt || null, committedLocationCount: Number(values.committedLocationCount), developmentRights: values.developmentRights, termsSummary: values.termsSummary, documentLabel: values.documentLabel, documentReference: values.documentReference };
    const opts = { onSuccess: () => { refresh(); setContractOpen(false); setNotice({ message: "Đã lưu hợp đồng." }); }, onError: (e: unknown) => setNotice({ message: `Không thể lưu hợp đồng. ${errorText(e)}`, error: true }) };
    if (contractEditing) updateContract.mutate({ id: contractEditing.id, data: input }, opts);
    else createContract.mutate({ partnerId, data: input as FranchiseContractInput }, opts);
  };
  const openTerritory = (territory?: FranchiseTerritory) => {
    setTerritoryEditing(territory ?? null);
    territoryForm.reset(territory ? { contractId: territory.contractId, scopeLevel: territory.scopeLevel, provinceId: territory.provinceId, districtId: territory.districtId ?? "", wardId: territory.wardId ?? "", territoryMode: territory.territoryMode, status: territory.status, effectiveFrom: territory.effectiveFrom, effectiveTo: territory.effectiveTo ?? "", acknowledgeConflicts: false } : { ...emptyTerritory, contractId: data?.contracts.find(c => c.status === "active")?.id ?? "" });
    setConflicts([]);
    setTerritoryOpen(true);
  };
  const saveTerritory = async (values: TerritoryForm) => {
    const input: FranchiseTerritoryConflictInput = ({ partnerId, contractId: values.contractId, scopeLevel: values.scopeLevel, provinceId: values.provinceId, districtId: values.scopeLevel !== "province" ? values.districtId || null : null, wardId: values.scopeLevel === "ward" ? values.wardId || null : null, territoryMode: values.territoryMode, status: values.status, effectiveFrom: values.effectiveFrom, effectiveTo: values.effectiveTo || null, ...(territoryEditing ? { territoryId: territoryEditing.id } : {}) });
    try {
      const checked = await checkConflicts.mutateAsync({ data: input });
      setConflicts(checked.conflicts);
      if (checked.conflicts.length && !values.acknowledgeConflicts) {
        territoryForm.setError("acknowledgeConflicts", { type: "validate", message: "Xác nhận đã xem xét xung đột trước khi lưu." });
        setNotice({ message: checked.conflicts.some(c => c.exclusiveConflict) ? "Có xung đột độc quyền. Xem chi tiết và xác nhận rõ ràng trước khi lưu." : "Đã phát hiện phạm vi đang được đối tác khác sử dụng." , error: true });
        return;
      }
      const saveData = { contractId: input.contractId, scopeLevel: input.scopeLevel, provinceId: input.provinceId, districtId: input.districtId, wardId: input.wardId, territoryMode: input.territoryMode, status: input.status, effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo, acknowledgeConflicts: values.acknowledgeConflicts };
      const opts = { onSuccess: () => { refresh(); setTerritoryOpen(false); setNotice({ message: "Đã lưu quyền địa bàn." }); }, onError: (e: unknown) => setNotice({ message: `Không thể lưu quyền địa bàn. ${errorText(e)}`, error: true }) };
      if (territoryEditing) updateTerritory.mutate({ id: territoryEditing.id, data: saveData }, opts);
      else createTerritory.mutate({ partnerId, data: saveData as FranchiseTerritorySaveInput }, opts);
    } catch (error) {
      setNotice({ message: `Không thể kiểm tra xung đột địa bàn. ${errorText(error)}`, error: true });
    }
  };
  if (profile.isLoading) return <Panel className="mt-4"><div className="wc-admin-skeleton" data-testid={`franchise-profile-loading-${partnerId}`}><i/><i/><i/></div></Panel>;
  if (profile.isError) return <Panel className="mt-4"><QueryState loading={false} error={profile.error} onRetry={() => void profile.refetch()}/></Panel>;
  if (!data) return null;
  return <section className="wc-franchise-partner" data-testid={`franchise-partner-section-${partnerId}`}>
    <header className="wc-franchise-section-head"><div><span className="wc-franchise-kicker">FRANCHISE RECORD / 02</span><h2>Nhượng quyền & quyền địa bàn</h2><p>Hợp đồng, phạm vi phát triển và dấu vết thay đổi đã ghi nhận.</p></div>{admin && <div className="flex gap-2"><ActionButton kind="secondary" onClick={() => openTerritory()} testId={`button-add-territory-${partnerId}`}><MapPinned className="h-3.5 w-3.5"/>Thêm địa bàn</ActionButton><ActionButton onClick={() => openContract()} testId={`button-add-contract-${partnerId}`}><Plus className="h-3.5 w-3.5"/>Thêm hợp đồng</ActionButton></div>}</header>
    {notice.message && <div className="mb-3"><Feedback message={notice.message} error={notice.error}/></div>}
    <Panel className="mb-3 overflow-hidden"><div className="wc-franchise-panel-head"><FileText size={15}/><h3>Hồ sơ ứng tuyển</h3><span data-testid={`franchise-application-count-${partnerId}`}>{data.applications.length}</span></div>{data.applications.length ? <div className="wc-franchise-applications-mini" data-testid={`franchise-partner-applications-${partnerId}`}>{data.applications.map(app => <article key={app.id} data-testid={`franchise-partner-application-${app.id}`}><div><b>{app.applicantName}</b><span className={`wc-franchise-status ${app.status === "approved" ? "green" : app.status === "rejected" ? "red" : app.status === "needs_information" ? "amber" : "blue"}`}>{pretty(app.status)}</span></div><p>{app.provinceName || "Địa bàn chưa xác định"} · {app.investmentType} · {app.plannedLocationCount} địa điểm dự kiến</p>{app.reviewNotes && <small>Ghi chú rà soát: {app.reviewNotes}</small>}</article>)}</div> : <div className="wc-franchise-compact-empty" data-testid={`franchise-partner-applications-empty-${partnerId}`}>Chưa có hồ sơ ứng tuyển trong phạm vi tài khoản.</div>}</Panel>
    <div className="wc-franchise-panels">
       <Panel className="overflow-hidden">
         <div className="wc-franchise-panel-head"><FileText size={15}/><h3>Hợp đồng</h3><span data-testid={`franchise-contract-count-${partnerId}`}>{data.contracts.length}</span></div>
         {data.contracts.length ? <div className="wc-franchise-record-list">
           {data.contracts.map(c => <article key={c.id} data-testid={`franchise-contract-${c.id}`}>
             <div><b>{c.contractNumber}</b><span className={`wc-franchise-status ${c.status === "active" ? "green" : c.status === "draft" ? "amber" : "neutral"}`} data-testid={`franchise-contract-status-${c.id}`}>{pretty(c.status)}</span></div>
             <p>{pretty(c.contractType)} · {c.committedLocationCount} trạm cam kết</p>
             <p data-testid={`franchise-contract-dates-${c.id}`}>Hiệu lực: {shortDate(c.effectiveFrom)} – {shortDate(c.effectiveTo)} · Gia hạn: {c.renewalAt ? shortDate(c.renewalAt) : "Chưa đặt lịch"}</p>
             {c.developmentRights && <p className="wc-franchise-record-note" data-testid={`franchise-contract-rights-${c.id}`}><b>Quyền phát triển:</b> {c.developmentRights}</p>}
             {c.termsSummary && <p className="wc-franchise-record-note" data-testid={`franchise-contract-terms-${c.id}`}><b>Điều khoản:</b> {c.termsSummary}</p>}
             {(c.documentLabel || c.documentReference) && <p className="wc-franchise-record-note" data-testid={`franchise-contract-document-${c.id}`}><b>Tài liệu tham chiếu:</b> {[c.documentLabel, c.documentReference].filter(Boolean).join(" · ")}</p>}
             {!c.developmentRights && !c.termsSummary && !c.documentReference && <p className="wc-franchise-record-note">Chưa có thông tin điều khoản hoặc tài liệu tham chiếu.</p>}
             {admin && <button className="wc-franchise-text-button" onClick={() => openContract(c)} data-testid={`button-edit-contract-${c.id}`}>Chỉnh sửa hợp đồng</button>}
           </article>)}
         </div> : <div className="wc-franchise-compact-empty" data-testid={`franchise-contract-empty-${partnerId}`}>Chưa có hợp đồng nào được ghi nhận.</div>}
       </Panel>
      <Panel className="overflow-hidden"><div className="wc-franchise-panel-head"><MapPinned size={15}/><h3>Quyền địa bàn</h3><span data-testid={`franchise-territory-count-${partnerId}`}>{data.territories.length}</span></div>{data.territories.length ? <div className="wc-franchise-record-list">{data.territories.map(t => <article key={t.id} data-testid={`franchise-territory-${t.id}`}><div><b>{[t.wardName, t.districtName, t.provinceName].filter(Boolean).join(" / ")}</b><span className={`wc-franchise-status ${t.status === "active" ? "green" : "neutral"}`}>{pretty(t.status)}</span></div><p>{pretty(t.scopeLevel)} · {pretty(t.territoryMode)} · {shortDate(t.effectiveFrom)} – {shortDate(t.effectiveTo)}</p>{admin && <button className="wc-franchise-text-button" onClick={() => openTerritory(t)} data-testid={`button-edit-territory-${t.id}`}>Chỉnh sửa quyền</button>}</article>)}</div> : <div className="wc-franchise-compact-empty" data-testid={`franchise-territory-empty-${partnerId}`}>Chưa có quyền địa bàn nào được cấp.</div>}</Panel>
    </div>
    <Panel className="mt-3 overflow-hidden"><div className="wc-franchise-panel-head"><History size={15}/><h3>Lịch sử kiểm toán</h3><span data-testid={`franchise-audit-count-${partnerId}`}>{data.history.length}</span></div>{data.history.length ? <div className="wc-franchise-audit-list" data-testid={`franchise-audit-history-${partnerId}`}>{data.history.slice(0, 12).map(event => <article key={event.id} data-testid={`franchise-audit-event-${event.id}`}><i/><div><b>{pretty(event.action)}</b><p>{event.entityType} · {event.actorName || "Hệ thống"} · {new Date(event.createdAt).toLocaleString("vi-VN")}</p>{(event.afterData || event.beforeData) && <small title={JSON.stringify(event.afterData ?? event.beforeData)}>{JSON.stringify(event.afterData ?? event.beforeData)}</small>}</div></article>)}</div> : <div className="wc-franchise-compact-empty">Chưa có sự kiện kiểm toán.</div>}</Panel>
    {contractOpen && <Dialog title={contractEditing ? "Chỉnh sửa hợp đồng" : "Thêm hợp đồng"} onClose={() => setContractOpen(false)}>
      <Form {...contractForm}><form onSubmit={contractForm.handleSubmit(submitContract)} className="space-y-3" data-testid="form-franchise-contract">
        <div className="grid gap-3 sm:grid-cols-2">
          <ShadFormField control={contractForm.control} name="contractNumber" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Số hợp đồng</FormLabel><FormControl><input {...field} className={textInputClass()} data-testid="input-contract-number"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={contractForm.control} name="contractType" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Loại hợp đồng</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-contract-type"><option value="franchise">Nhượng quyền</option><option value="partnership">Hợp tác</option><option value="renewal">Gia hạn</option><option value="amendment">Sửa đổi</option></select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={contractForm.control} name="status" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Trạng thái</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-contract-status"><option value="draft">Bản nháp</option><option value="active">Đang hiệu lực</option><option value="expired">Hết hạn</option><option value="terminated">Chấm dứt</option></select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={contractForm.control} name="applicationId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Hồ sơ ứng tuyển liên kết</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-contract-application"><option value="">Không liên kết</option>{data.applications.filter(a => a.status === "approved" && a.partnerId === partnerId).map(a => <option key={a.id} value={a.id}>{a.applicantName} · {a.id.slice(0, 8)}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={contractForm.control} name="effectiveFrom" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Hiệu lực từ</FormLabel><FormControl><input {...field} type="date" className={textInputClass()} data-testid="input-contract-start"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={contractForm.control} name="effectiveTo" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Hiệu lực đến</FormLabel><FormControl><input {...field} type="date" className={textInputClass()} data-testid="input-contract-end"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={contractForm.control} name="renewalAt" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Gia hạn vào</FormLabel><FormControl><input {...field} type="date" className={textInputClass()} data-testid="input-contract-renewal"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={contractForm.control} name="committedLocationCount" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Cam kết địa điểm</FormLabel><FormControl><input {...field} inputMode="numeric" className={textInputClass()} data-testid="input-contract-locations"/></FormControl><FormMessage/></FormItem>}/>
        </div>
        <ShadFormField control={contractForm.control} name="developmentRights" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Quyền phát triển</FormLabel><FormControl><textarea {...field} rows={2} className={textInputClass()} data-testid="input-contract-rights"/></FormControl><FormMessage/></FormItem>}/>
        <ShadFormField control={contractForm.control} name="termsSummary" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Tóm tắt điều khoản</FormLabel><FormControl><textarea {...field} rows={2} className={textInputClass()} data-testid="input-contract-terms"/></FormControl><FormMessage/></FormItem>}/>
        <div className="grid gap-3 sm:grid-cols-2">
          <ShadFormField control={contractForm.control} name="documentLabel" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Tên tài liệu</FormLabel><FormControl><input {...field} className={textInputClass()} data-testid="input-contract-document-label"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={contractForm.control} name="documentReference" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Tham chiếu tài liệu</FormLabel><FormControl><input {...field} className={textInputClass()} data-testid="input-contract-document-reference"/></FormControl><FormMessage/></FormItem>}/>
        </div>
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setContractOpen(false)} testId="button-close-contract">Hủy</ActionButton><ActionButton type="submit" disabled={createContract.isPending || updateContract.isPending} testId="button-save-contract"><SubmitLabel pending={createContract.isPending || updateContract.isPending}>Lưu hợp đồng</SubmitLabel></ActionButton></div>
      </form></Form>
    </Dialog>}
    {territoryOpen && <Dialog title={territoryEditing ? "Chỉnh sửa quyền địa bàn" : "Cấp quyền địa bàn"} onClose={() => setTerritoryOpen(false)}>
      <Form {...territoryForm}><form onSubmit={territoryForm.handleSubmit(saveTerritory)} className="space-y-3" data-testid="form-franchise-territory">
        <ShadFormField control={territoryForm.control} name="contractId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Hợp đồng</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-territory-contract"><option value="">Chọn hợp đồng</option>{data.contracts.map(c => <option key={c.id} value={c.id}>{c.contractNumber} · {pretty(c.status)}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
        <div className="grid gap-3 sm:grid-cols-2">
          <ShadFormField control={territoryForm.control} name="scopeLevel" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Cấp phạm vi</FormLabel><FormControl><select {...field} className={textInputClass()} onChange={event => { field.onChange(event); territoryForm.setValue("districtId", "", { shouldValidate: true }); territoryForm.setValue("wardId", "", { shouldValidate: true }); }} data-testid="select-territory-scope"><option value="province">Tỉnh / thành</option><option value="district">Quận / huyện</option><option value="ward">Phường / xã</option></select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={territoryForm.control} name="provinceId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Tỉnh / thành</FormLabel><FormControl><select {...field} className={textInputClass()} onChange={event => { field.onChange(event); territoryForm.setValue("districtId", "", { shouldValidate: true }); territoryForm.setValue("wardId", "", { shouldValidate: true }); }} data-testid="select-territory-province"><option value="">Chọn tỉnh thành</option>{(provinces.data ?? []).map(p => <option key={p.id} value={p.id}>{p.provinceName}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
          {selectedScope !== "province" && <ShadFormField control={territoryForm.control} name="districtId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Quận / huyện</FormLabel><FormControl><select {...field} className={textInputClass()} onChange={event => { field.onChange(event); territoryForm.setValue("wardId", "", { shouldValidate: true }); }} data-testid="select-territory-district"><option value="">Chọn quận huyện</option>{(districts.data ?? []).map(d => <option key={d.id} value={d.id}>{d.districtName}</option>)}</select></FormControl><FormMessage/></FormItem>}/>}
          {selectedScope === "ward" && <ShadFormField control={territoryForm.control} name="wardId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Phường / xã</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-territory-ward"><option value="">Chọn phường xã</option>{(wards.data ?? []).map(w => <option key={w.id} value={w.id}>{w.wardName}</option>)}</select></FormControl><FormMessage/></FormItem>}/>}
          <ShadFormField control={territoryForm.control} name="territoryMode" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Chế độ quyền</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-territory-mode"><option value="exclusive">Độc quyền</option><option value="non_exclusive">Không độc quyền</option><option value="requires_approval">Cần phê duyệt</option><option value="open">Mở</option></select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={territoryForm.control} name="status" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Trạng thái</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-territory-status"><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option><option value="expired">Hết hạn</option></select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={territoryForm.control} name="effectiveFrom" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Có hiệu lực từ</FormLabel><FormControl><input {...field} type="date" className={textInputClass()} data-testid="input-territory-start"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={territoryForm.control} name="effectiveTo" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Có hiệu lực đến</FormLabel><FormControl><input {...field} type="date" className={textInputClass()} data-testid="input-territory-end"/></FormControl><FormMessage/></FormItem>}/>
        </div>
        {conflicts.length > 0 && <div className="wc-franchise-conflicts" role="alert" data-testid="territory-conflicts"><b><ShieldCheck size={14}/> Phạm vi có ghi nhận trùng lặp</b>{conflicts.map(c => <p key={c.id}>{c.partnerName} · {c.scopeLabel} · {c.territoryMode}{c.exclusiveConflict ? " · XUNG ĐỘT ĐỘC QUYỀN" : ""}</p>)}<ShadFormField control={territoryForm.control} name="acknowledgeConflicts" render={({ field }) => <FormItem className="mt-2"><label className="flex items-center gap-2 text-[10px] font-semibold"><FormControl><input ref={field.ref} name={field.name} type="checkbox" checked={field.value} onBlur={field.onBlur} onChange={event => { field.onChange(event.target.checked); territoryForm.clearErrors("acknowledgeConflicts"); }} data-testid="checkbox-acknowledge-conflicts"/></FormControl><span>Tôi đã xem xét xung đột và muốn tiếp tục</span></label><FormMessage/></FormItem>}/></div>}
        {(provinces.isError || districts.isError || wards.isError) && <Feedback message="Không tải đủ địa giới hành chính. Kiểm tra lại trước khi cấp quyền." error/>}
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setTerritoryOpen(false)} testId="button-close-territory">Hủy</ActionButton><ActionButton type="submit" disabled={checkConflicts.isPending || createTerritory.isPending || updateTerritory.isPending} testId="button-save-territory"><SubmitLabel pending={checkConflicts.isPending || createTerritory.isPending || updateTerritory.isPending}>Kiểm tra & lưu</SubmitLabel></ActionButton></div>
      </form></Form>
    </Dialog>}
  </section>;
}
