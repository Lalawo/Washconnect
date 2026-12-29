import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Building2, ClipboardCheck, FilePlus2, MapPin, Pencil, Search } from "lucide-react";
import {
  getGetFranchisePartnerProfileQueryKey,
  getListFranchiseApplicationsQueryKey,
  getListPartnersQueryKey,
  getListProvincesQueryKey,
  useCreateFranchiseApplication,
  useListFranchiseApplications,
  useListPartners,
  useListProvinces,
  useTransitionFranchiseApplication,
  useUpdateFranchiseApplication,
  type FranchiseApplication,
  type FranchiseApplicationInput,
  type FranchiseApplicationUpdate,
  type FranchiseApplicationTransitionInput,
} from "@workspace/api-client-react";
import { Form, FormField as ShadFormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { ActionButton, Dialog, errorText, Feedback, Module, PageHeading, Panel, QueryState, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

const statuses = ["draft", "submitted", "needs_information", "approved", "rejected"] as const;
const label: Record<string, string> = { draft: "Bản nháp", submitted: "Đã gửi", needs_information: "Cần bổ sung", approved: "Đã duyệt", rejected: "Từ chối" };
const pill: Record<string, string> = { draft: "neutral", submitted: "blue", needs_information: "amber", approved: "green", rejected: "red" };
const applicationSchema = z.object({
  applicantType: z.enum(["company", "individual"]),
  applicantName: z.string().trim().min(2, "Nhập ít nhất 2 ký tự.").max(200, "Tối đa 200 ký tự."),
  contactName: z.string().trim().min(2, "Nhập ít nhất 2 ký tự.").max(200, "Tối đa 200 ký tự."),
  contactEmail: z.string().trim().max(320, "Tối đa 320 ký tự.").refine(value => !value || z.string().email().safeParse(value).success, "Email không hợp lệ."),
  contactPhone: z.string().trim().max(40, "Tối đa 40 ký tự."),
  partnerId: z.string().max(100, "Mã đối tác không hợp lệ."),
  provinceId: z.string().max(100, "Mã địa bàn không hợp lệ."),
  investmentType: z.string().trim().min(2, "Nhập ít nhất 2 ký tự.").max(120, "Tối đa 120 ký tự."),
  plannedLocationCount: z.string().regex(/^\d+$/, "Nhập số nguyên hợp lệ.").refine(value => Number(value) >= 1 && Number(value) <= 10000, "Số địa điểm phải từ 1 đến 10.000."),
  applicationNotes: z.string().max(4000, "Tối đa 4.000 ký tự."),
});
type ApplicationFormValues = z.infer<typeof applicationSchema>;
const blank: ApplicationFormValues = { applicantType: "company", applicantName: "", contactName: "", contactEmail: "", contactPhone: "", partnerId: "", provinceId: "", investmentType: "", plannedLocationCount: "1", applicationNotes: "" };
const reviewSchema = z.object({
  status: z.enum(["submitted", "needs_information", "approved", "rejected"]),
  partnerId: z.string().max(100, "Mã đối tác không hợp lệ."),
  reviewNotes: z.string().max(4000, "Tối đa 4.000 ký tự."),
}).superRefine((value, context) => {
  if (["needs_information", "rejected"].includes(value.status) && value.reviewNotes.trim().length < 3) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["reviewNotes"], message: "Nhập lý do ít nhất 3 ký tự." });
  }
});
type ReviewFormValues = z.infer<typeof reviewSchema>;
const date = (value?: string | null) => value ? new Date(value).toLocaleDateString("vi-VN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

export default function FranchiseApplicationsPage() {
  const cache = useQueryClient();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [provinceId, setProvinceId] = useState("");
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<FranchiseApplication | null>(null);
  const [reviewing, setReviewing] = useState<FranchiseApplication | null>(null);
  const [open, setOpen] = useState(false);
  const { notice, setNotice } = useNotice();
  const params = useMemo(() => ({ ...(status ? { status: status as typeof statuses[number] } : {}), ...(provinceId ? { provinceId } : {}), ...(q.trim() ? { q: q.trim() } : {}), limit: 20, offset }), [status, provinceId, q, offset]);
  const apps = useListFranchiseApplications(params, { query: { queryKey: getListFranchiseApplicationsQueryKey(params) } });
  const provinces = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey() } });
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const create = useCreateFranchiseApplication();
  const update = useUpdateFranchiseApplication();
  const transition = useTransitionFranchiseApplication();
  const applicationForm = useForm<ApplicationFormValues>({ resolver: zodResolver(applicationSchema), defaultValues: blank });
  const reviewForm = useForm<ReviewFormValues>({ resolver: zodResolver(reviewSchema), defaultValues: { status: "submitted", partnerId: "", reviewNotes: "" } });
  const items = apps.data?.items ?? [];
  const refresh = () => void cache.invalidateQueries({ queryKey: getListFranchiseApplicationsQueryKey() });
  const openCreate = () => { setEditing(null); applicationForm.reset(blank); setOpen(true); setNotice({ message: "" }); };
  const openEdit = (app: FranchiseApplication) => { setEditing(app); applicationForm.reset({ applicantType: app.applicantType, applicantName: app.applicantName, contactName: app.contactName, contactEmail: app.contactEmail, contactPhone: app.contactPhone, partnerId: app.partnerId ?? "", provinceId: app.provinceId ?? "", investmentType: app.investmentType, plannedLocationCount: String(app.plannedLocationCount), applicationNotes: app.applicationNotes }); setOpen(true); };
  const openReview = (app: FranchiseApplication) => {
    setReviewing(app);
    reviewForm.reset({ status: app.status === "submitted" ? "approved" : "submitted", partnerId: app.partnerId ?? "", reviewNotes: app.reviewNotes ?? "" });
  };
  const reviewOptions: FranchiseApplicationTransitionInput["status"][] = reviewing?.status === "submitted"
    ? ["needs_information", "approved", "rejected"]
    : reviewing?.status === "needs_information" || reviewing?.status === "rejected"
      ? ["submitted", "rejected"]
      : ["submitted"];
  const save = (values: ApplicationFormValues) => {
    const data = { partnerId: values.partnerId || null, applicantType: values.applicantType, applicantName: values.applicantName, contactName: values.contactName, contactEmail: values.contactEmail, contactPhone: values.contactPhone, provinceId: values.provinceId || null, investmentType: values.investmentType, plannedLocationCount: Number(values.plannedLocationCount), applicationNotes: values.applicationNotes };
    const onSuccess = () => { refresh(); if (editing?.partnerId) void cache.invalidateQueries({ queryKey: getGetFranchisePartnerProfileQueryKey(editing.partnerId) }); if (values.partnerId) void cache.invalidateQueries({ queryKey: getGetFranchisePartnerProfileQueryKey(values.partnerId) }); setOpen(false); setNotice({ message: editing ? "Đã cập nhật hồ sơ ứng tuyển." : "Đã tạo hồ sơ ứng tuyển." }); };
    if (editing) update.mutate({ id: editing.id, data: data as FranchiseApplicationUpdate }, { onSuccess, onError: (e) => setNotice({ message: `Không thể lưu hồ sơ. ${errorText(e)}`, error: true }) });
    else create.mutate({ data: data as FranchiseApplicationInput }, { onSuccess, onError: (e) => setNotice({ message: `Không thể tạo hồ sơ. ${errorText(e)}`, error: true }) });
  };
  const submitReview = (values: ReviewFormValues) => {
    if (!reviewing) return;
    if (!reviewOptions.includes(values.status)) {
      reviewForm.setError("status", { type: "validate", message: "Quyết định này không hợp lệ với trạng thái hiện tại." });
      return;
    }
    transition.mutate({ id: reviewing.id, data: { status: values.status, partnerId: values.partnerId || null, reviewNotes: values.reviewNotes } }, { onSuccess: () => { refresh(); if (reviewing.partnerId) void cache.invalidateQueries({ queryKey: getGetFranchisePartnerProfileQueryKey(reviewing.partnerId) }); if (values.partnerId) void cache.invalidateQueries({ queryKey: getGetFranchisePartnerProfileQueryKey(values.partnerId) }); setReviewing(null); setNotice({ message: "Đã ghi nhận quyết định rà soát." }); }, onError: (e) => setNotice({ message: `Không thể cập nhật trạng thái. ${errorText(e)}`, error: true }) });
  };
  const pending = create.isPending || update.isPending;
  return <Module>
    <PageHeading eyebrow="Đối tác và nhượng quyền" title="Hồ sơ đối tác và nhượng quyền" description="Tiếp nhận, thẩm định, liên kết đối tác và theo dõi yêu cầu phát triển mạng lưới." action={<ActionButton onClick={openCreate} testId="button-create-franchise-application"><FilePlus2 className="h-4 w-4" />Tạo hồ sơ</ActionButton>} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    <section className="wc-franchise-intro mb-4" data-testid="franchise-applications-summary">
      <div><span className="wc-franchise-kicker">PARTNER ONBOARDING / 01</span><h2>Rà soát hồ sơ với đầy đủ ngữ cảnh.</h2><p>Kiểm tra đầu mối, địa bàn và quy mô trước khi phê duyệt quyền phát triển hoặc liên kết Partner.</p></div>
      <div className="wc-franchise-counter"><b>{apps.data?.total ?? "—"}</b><span>HỒ SƠ TRONG HÀNG ĐỢI</span></div>
    </section>
    <Panel className="overflow-hidden">
      <div className="wc-franchise-filters">
        <label className="wc-franchise-search"><Search size={15}/><input value={q} onChange={e => { setQ(e.target.value); setOffset(0); }} placeholder="Tìm tên, email, người liên hệ…" aria-label="Tìm hồ sơ ứng tuyển" data-testid="input-search-franchise-applications"/></label>
        <label><span>TRẠNG THÁI</span><select value={status} onChange={e => { setStatus(e.target.value); setOffset(0); }} data-testid="select-franchise-status"><option value="">Tất cả trạng thái</option>{statuses.map(s => <option key={s} value={s}>{label[s]}</option>)}</select></label>
        <label><span>TỈNH / THÀNH</span><select value={provinceId} onChange={e => { setProvinceId(e.target.value); setOffset(0); }} data-testid="select-franchise-province"><option value="">Toàn quốc</option>{(provinces.data ?? []).map(p => <option key={p.id} value={p.id}>{p.provinceName}</option>)}</select></label>
        <span className="wc-franchise-total" data-testid="text-franchise-result-count">{apps.data?.total ?? 0} kết quả</span>
      </div>
      {apps.isLoading ? <div className="p-4" data-testid="franchise-applications-loading"><div className="wc-admin-skeleton"><i/><i/><i/><i/></div></div> : apps.isError ? <QueryState loading={false} error={apps.error} onRetry={() => void apps.refetch()}/> : items.length ? <>
         <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[850px] text-left" data-testid="franchise-applications-table"><thead><tr><th>ỨNG VIÊN</th><th>ĐỊA BÀN</th><th>ĐẦU TƯ / QUY MÔ</th><th>TRẠNG THÁI</th><th>NGÀY GỬI</th><th /></tr></thead><tbody>{items.map(app => <tr key={app.id} data-testid={`franchise-application-row-${app.id}`}><td><div className="flex items-center gap-2"><span className="wc-franchise-mini-icon"><Building2 size={14}/></span><div><b data-testid={`text-franchise-applicant-${app.id}`}>{app.applicantName}</b><small>{app.contactName} · {app.contactEmail || "Chưa có email"}</small></div></div></td><td><span className="wc-franchise-location"><MapPin size={12}/>{app.provinceName || "Chưa xác định"}</span></td><td><b>{app.investmentType}</b><small>{app.plannedLocationCount} địa điểm dự kiến</small></td><td><span className={`wc-franchise-status ${pill[app.status]}`} data-testid={`status-franchise-application-${app.id}`}>{label[app.status] ?? app.status}</span></td><td>{date(app.submittedAt)}</td><td><div className="flex justify-end gap-1">{app.status !== "approved" && <button className="wc-franchise-icon-button" onClick={() => openEdit(app)} aria-label={`Sửa ${app.applicantName}`} data-testid={`button-edit-franchise-application-${app.id}`}><Pencil size={14}/></button>}{app.status !== "approved" && <button className="wc-franchise-review-button" onClick={() => openReview(app)} data-testid={`button-review-franchise-application-${app.id}`}><ClipboardCheck size={13}/>{app.status === "rejected" ? "Nộp lại" : "Rà soát"}</button>}</div></td></tr>)}</tbody></table></div>
         <div className="divide-y divide-[#e9efec] md:hidden" data-testid="franchise-applications-mobile">{items.map(app => <article key={app.id} className="wc-franchise-mobile-row" data-testid={`franchise-application-mobile-${app.id}`}><div className="flex justify-between gap-3"><div><b>{app.applicantName}</b><small>{app.contactName} · {app.contactEmail || "Chưa có email"}</small></div><span className={`wc-franchise-status ${pill[app.status]}`}>{label[app.status] ?? app.status}</span></div><p>{app.provinceName || "Chưa xác định"} · {app.investmentType} · {app.plannedLocationCount} địa điểm</p><div className="flex gap-2">{app.status !== "approved" && <button className="wc-franchise-review-button" onClick={() => openEdit(app)} data-testid={`button-edit-franchise-mobile-${app.id}`}><Pencil size={13}/>Sửa hồ sơ</button>}{app.status !== "approved" && <button className="wc-franchise-review-button" onClick={() => openReview(app)} data-testid={`button-review-franchise-mobile-${app.id}`}><ClipboardCheck size={13}/>{app.status === "rejected" ? "Nộp lại" : "Rà soát"}</button>}</div></article>)}</div>
        <div className="wc-franchise-pagination"><span>{offset + 1}–{Math.min(offset + items.length, apps.data?.total ?? 0)} / {apps.data?.total ?? 0}</span><div><button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))} data-testid="button-franchise-previous">Trước</button><button disabled={offset + 20 >= (apps.data?.total ?? 0)} onClick={() => setOffset(offset + 20)} data-testid="button-franchise-next">Tiếp</button></div></div>
      </> : <div className="wc-franchise-empty" data-testid="franchise-applications-empty"><span><ClipboardCheck size={19}/></span><b>{q || status || provinceId ? "Không có hồ sơ phù hợp" : "Hàng đợi đang trống"}</b><p>{q || status || provinceId ? "Thử điều chỉnh bộ lọc để mở rộng kết quả." : "Hồ sơ mới sẽ xuất hiện ở đây để đội ngũ bắt đầu thẩm định."}</p>{!(q || status || provinceId) && <button onClick={openCreate} data-testid="button-create-first-franchise">Tạo hồ sơ đầu tiên</button>}</div>}
    </Panel>
    {open && <Dialog title={editing ? "Chỉnh sửa hồ sơ" : "Tạo hồ sơ ứng tuyển"} onClose={() => setOpen(false)}>
      <Form {...applicationForm}><form onSubmit={applicationForm.handleSubmit(save)} className="space-y-3" data-testid="form-franchise-application">
        <div className="grid gap-3 sm:grid-cols-2">
          <ShadFormField control={applicationForm.control} name="applicantType" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Loại ứng viên</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-applicant-type"><option value="company">Doanh nghiệp</option><option value="individual">Cá nhân</option></select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={applicationForm.control} name="applicantName" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Tên ứng viên</FormLabel><FormControl><input {...field} className={textInputClass()} data-testid="input-applicant-name"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={applicationForm.control} name="contactName" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Người liên hệ</FormLabel><FormControl><input {...field} className={textInputClass()} data-testid="input-applicant-contact"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={applicationForm.control} name="contactEmail" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Email</FormLabel><FormControl><input {...field} type="email" className={textInputClass()} data-testid="input-applicant-email"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={applicationForm.control} name="contactPhone" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Điện thoại</FormLabel><FormControl><input {...field} className={textInputClass()} data-testid="input-applicant-phone"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={applicationForm.control} name="partnerId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Đối tác liên kết</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-application-partner"><option value="">Chưa liên kết</option>{(partners.data ?? []).map(partner => <option key={partner.id} value={partner.id}>{partner.partnerName} · {partner.partnerCode}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={applicationForm.control} name="provinceId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Tỉnh / thành</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-applicant-province"><option value="">Chưa xác định</option>{(provinces.data ?? []).map(p => <option key={p.id} value={p.id}>{p.provinceName}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={applicationForm.control} name="investmentType" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Hình thức đầu tư</FormLabel><FormControl><input {...field} className={textInputClass()} data-testid="input-investment-type"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={applicationForm.control} name="plannedLocationCount" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Địa điểm dự kiến</FormLabel><FormControl><input {...field} inputMode="numeric" className={textInputClass()} data-testid="input-planned-location-count"/></FormControl><FormMessage/></FormItem>}/>
        </div>
        <ShadFormField control={applicationForm.control} name="applicationNotes" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Ghi chú ứng tuyển</FormLabel><FormControl><textarea {...field} rows={3} className={textInputClass()} data-testid="input-application-notes"/></FormControl><FormMessage/></FormItem>}/>
        {provinces.isError && <Feedback message="Không tải được danh mục tỉnh thành. Có thể lưu hồ sơ không gán địa bàn." error/>}
        <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setOpen(false)} testId="button-close-franchise-application">Hủy</ActionButton><ActionButton type="submit" disabled={pending} testId="button-save-franchise-application"><SubmitLabel pending={pending}>Lưu hồ sơ</SubmitLabel></ActionButton></div>
      </form></Form>
    </Dialog>}
    {reviewing && <Dialog title={`Rà soát · ${reviewing.applicantName}`} onClose={() => setReviewing(null)}>
      <Form {...reviewForm}><form onSubmit={reviewForm.handleSubmit(submitReview)} className="space-y-4" data-testid="form-franchise-review">
        <div className="rounded-lg border border-[#e2ebe6] bg-[#f5f9f6] p-3 text-xs leading-5 text-[#667d76]"><b className="text-[#38554e]">Kiểm tra trước khi quyết định</b><br/>Xác nhận năng lực, địa bàn dự kiến và thông tin đầu mối. Quyết định được lưu vào lịch sử kiểm toán.</div>
        <ShadFormField control={reviewForm.control} name="status" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Quyết định</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-franchise-review-decision">{reviewOptions.map(option => <option key={option} value={option}>{label[option] ?? option}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
        <ShadFormField control={reviewForm.control} name="partnerId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Đối tác liên kết</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-review-partner"><option value="">Chưa liên kết</option>{(partners.data ?? []).map(partner => <option key={partner.id} value={partner.id}>{partner.partnerName} · {partner.partnerCode}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
        <ShadFormField control={reviewForm.control} name="reviewNotes" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Ghi chú rà soát</FormLabel><FormControl><textarea {...field} rows={4} className={textInputClass()} data-testid="input-franchise-review-notes"/></FormControl><FormMessage/></FormItem>}/>
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setReviewing(null)} testId="button-close-franchise-review">Đóng</ActionButton><ActionButton type="submit" disabled={transition.isPending} testId="button-submit-franchise-review"><SubmitLabel pending={transition.isPending}>Xác nhận quyết định</SubmitLabel></ActionButton></div>
      </form></Form>
    </Dialog>}
  </Module>;
}
