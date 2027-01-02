import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { useFieldArray, useForm } from "react-hook-form";
import { z } from "zod";
import { ArrowRight, CalendarDays, Check, ClipboardList, Clock3, Droplets, ExternalLink, FilePlus2, History, MapPin, Pencil, Plus, Search, ShieldCheck, Trash2 } from "lucide-react";
import { Link, useLocation, useSearch } from "wouter";
import {
  getListDistrictsQueryKey,
  getListFranchiseLocationProposalsQueryKey,
  getListBrandsQueryKey,
  getListPartnersQueryKey,
  getListProvincesQueryKey,
  getListWardsQueryKey,
  getListAvailableWashModelsQueryKey,
  useCreateFranchiseLocationProposal,
  useListDistricts,
  useListFranchiseLocationProposals,
  useListBrands,
  useListPartners,
  useListProvinces,
  useListWards,
  useListAvailableWashModels,
  useReviewFranchiseLocationProposalWashModel,
  useTransitionFranchiseLocationProposal,
  useUpdateFranchiseLocationProposal,
  type FranchiseLocationProposal,
  type FranchiseLocationProposalInput,
  type FranchiseLocationProposalTransitionInput,
  type FranchiseLocationProposalUpdate,
} from "@workspace/api-client-react";
import { Form, FormControl, FormField as ShadFormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { ActionButton, Dialog, errorText, Feedback, formatDate, isPartner, isSuperAdmin, Module, PageHeading, Panel, QueryState, SubmitLabel, textInputClass, useNotice, usePortalAuth, useSchemaReadinessRefresh } from "@/components/portal/PortalPrimitives";

const statuses = ["submitted", "needs_information", "approved", "rejected"] as const;
const statusLabel: Record<string, string> = { submitted: "Đã gửi", needs_information: "Cần bổ sung", approved: "Đã duyệt", rejected: "Từ chối" };
const statusClass: Record<string, string> = {
  submitted: "border-[#c8dce6] bg-[#eff6f8] text-[#426e80]",
  needs_information: "border-[#e9d7a8] bg-[#fff8e8] text-[#866b2a]",
  approved: "border-[#c9e4d5] bg-[#eef8f1] text-[#347456]",
  rejected: "border-[#ecd0c9] bg-[#fff3f0] text-[#9d5a4d]",
};
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Chọn ngày hợp lệ.").refine(value => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Chọn ngày hợp lệ.");
const optionalIntegerText = z.string().refine(value => value === "" || (Number.isSafeInteger(Number(value)) && Number(value) >= 0), "Nhập số nguyên không âm.");
const optionalLatitudeText = z.string().refine(value => value === "" || (Number.isFinite(Number(value)) && Number(value) >= -90 && Number(value) <= 90), "Vĩ độ phải từ -90 đến 90.");
const optionalLongitudeText = z.string().refine(value => value === "" || (Number.isFinite(Number(value)) && Number(value) >= -180 && Number(value) <= 180), "Kinh độ phải từ -180 đến 180.");
const schema = z.object({
  partnerId: z.string().min(1, "Chọn đối tác."),
  brandId: z.string(),
  locationName: z.string().trim().min(2, "Nhập ít nhất 2 ký tự.").max(200),
  address: z.string().trim().min(3, "Nhập địa chỉ đầy đủ.").max(500),
  googleMapsUrl: z.string().trim().url("Nhập liên kết Google Maps hợp lệ.").max(2000).refine(isGoogleMapsLink, "Chỉ dùng liên kết Google Maps HTTPS."),
  contactName: z.string().trim().min(2, "Nhập tên người liên hệ.").max(200),
  contactPhone: z.string().trim().min(8, "Nhập số điện thoại liên hệ hợp lệ.").max(40),
  contactEmail: z.union([z.string().email("Email không hợp lệ.").max(320), z.literal("")]),
  developmentType: z.enum(["company_owned", "franchise", "licensed", "joint_venture"]),
  legalEntityName: z.string().max(200),
  taxCode: z.string().max(40),
  businessRegistrationNumber: z.string().max(80),
  propertyOwnership: z.enum(["owned", "leased", "subleased", "other"]),
  leaseExpiryDate: z.string().refine(value => value === "" || dateSchema.safeParse(value).success, "Chọn ngày hợp lệ."),
  landAreaSqm: optionalIntegerText,
  builtUpAreaSqm: optionalIntegerText,
  plannedBayCount: z.coerce.number().int().min(1).max(500),
  expectedDailyCapacity: z.coerce.number().int().min(1).max(100000),
  latitude: optionalLatitudeText,
  longitude: optionalLongitudeText,
  platformModelCodes: z.array(z.string().min(2)).min(1, "Chọn ít nhất một mô hình rửa."),
  provinceId: z.string().min(1, "Chọn tỉnh / thành."),
  districtId: z.string(),
  wardId: z.string(),
  plannedOpeningDate: dateSchema,
  proposalNotes: z.string().max(4000),
  milestones: z.array(z.object({
    milestoneId: z.string().optional(),
    name: z.string().trim().min(2, "Nhập tên mốc.").max(160),
    plannedDate: dateSchema,
    status: z.enum(["planned", "in_progress", "completed"]),
    notes: z.string().max(1000),
  })).min(1, "Thêm ít nhất một mốc triển khai.").max(20),
}).superRefine((values, context) => {
  if (Boolean(values.latitude) !== Boolean(values.longitude)) {
    context.addIssue({ code: "custom", path: [values.latitude ? "longitude" : "latitude"], message: "Cần nhập cả vĩ độ và kinh độ." });
  }
});
type ProposalForm = z.infer<typeof schema>;
const blank: ProposalForm = {
  partnerId: "", brandId: "", locationName: "", address: "", googleMapsUrl: "", contactName: "", contactPhone: "", contactEmail: "",
  developmentType: "franchise", legalEntityName: "", taxCode: "", businessRegistrationNumber: "", propertyOwnership: "leased",
  leaseExpiryDate: "", landAreaSqm: "", builtUpAreaSqm: "", plannedBayCount: 1, expectedDailyCapacity: 1, latitude: "", longitude: "",
  platformModelCodes: [], provinceId: "", districtId: "", wardId: "", plannedOpeningDate: "",
  proposalNotes: "", milestones: [{ name: "Khảo sát mặt bằng", plannedDate: "", status: "planned", notes: "" }],
};
function isGoogleMapsLink(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    if (host === "google.com" || host === "www.google.com") return url.pathname.startsWith("/maps");
    if (host === "maps.google.com") return url.pathname.length > 1 || url.search.length > 0;
    return ["maps.app.goo.gl", "goo.gl"].includes(host) && url.pathname.length > 1;
  } catch {
    return false;
  }
}
const milestoneLabel: Record<string, string> = { planned: "Dự kiến", in_progress: "Đang thực hiện", completed: "Hoàn tất" };
const washModelApprovalLabel: Record<string, string> = {
  submitted: "Chờ duyệt",
  under_review: "Đang rà soát",
  needs_revision: "Cần bổ sung",
  approved: "Đã duyệt",
  rejected: "Từ chối",
};
const compactTime = (value?: string | null) => value ? new Date(value).toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" }) : "—";

export default function FranchiseLocationProposalsPage() {
  const { auth } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const partner = isPartner(auth);
  const cache = useQueryClient();
  const routeSearch = useSearch();
  const [, setLocation] = useLocation();
  const { notice, setNotice } = useNotice();
  const [query, setQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<FranchiseLocationProposal | null>(null);
  const [editing, setEditing] = useState<FranchiseLocationProposal | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [modelReviewTarget, setModelReviewTarget] = useState<{ proposal: FranchiseLocationProposal; model: FranchiseLocationProposal["washModels"][number] } | null>(null);
  const [modelReviewDecision, setModelReviewDecision] = useState<"approve" | "needs_revision" | "reject">("approve");
  const [modelReviewNotes, setModelReviewNotes] = useState("");
  const [decision, setDecision] = useState<"needs_information" | "approved" | "rejected">("needs_information");
  const [reviewNotes, setReviewNotes] = useState("");
  const [reviewTarget, setReviewTarget] = useState<FranchiseLocationProposal | null>(null);
  const [createdSite, setCreatedSite] = useState<{ id: string; code: string } | null>(null);
  const params = useMemo(() => ({
    ...(filterStatus ? { status: filterStatus as typeof statuses[number] } : {}),
    ...(!admin && auth?.scopes.find(scope => scope.scopeType.toLowerCase() === "partner")?.scopeId
      ? { partnerId: auth.scopes.find(scope => scope.scopeType.toLowerCase() === "partner")!.scopeId! } : {}),
    ...(query.trim() ? { q: query.trim() } : {}),
    limit: 20, offset,
  }), [filterStatus, admin, auth?.scopes, query, offset]);
  const proposals = useListFranchiseLocationProposals(params, { query: { queryKey: getListFranchiseLocationProposalsQueryKey(params) } });
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const brands = useListBrands({ query: { queryKey: getListBrandsQueryKey() } });
  const provinces = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey() } });
  const washModelsQuery = useListAvailableWashModels({ query: { queryKey: getListAvailableWashModelsQueryKey() } });
  const createProposal = useCreateFranchiseLocationProposal();
  const updateProposal = useUpdateFranchiseLocationProposal();
  const transitionProposal = useTransitionFranchiseLocationProposal();
  const reviewWashModel = useReviewFranchiseLocationProposalWashModel();
  const form = useForm<ProposalForm>({ resolver: zodResolver(schema), defaultValues: blank });
  const milestones = useFieldArray({ control: form.control, name: "milestones" });
  const provinceId = form.watch("provinceId");
  const districtId = form.watch("districtId");
  const districtParams = useMemo(() => ({ provinceId }), [provinceId]);
  const wardParams = useMemo(() => ({ districtId }), [districtId]);
  const districts = useListDistricts(districtParams, { query: { enabled: Boolean(provinceId), queryKey: getListDistrictsQueryKey(districtParams) } });
  const wards = useListWards(wardParams, { query: { enabled: Boolean(districtId), queryKey: getListWardsQueryKey(wardParams) } });
  const schemaRetry = useSchemaReadinessRefresh([
    { error: proposals.error, isFetching: proposals.isFetching, retry: async () => { await proposals.refetch(); } },
    { error: partners.error, isFetching: partners.isFetching, retry: async () => { await partners.refetch(); } },
    { error: brands.error, isFetching: brands.isFetching, retry: async () => { await brands.refetch(); } },
    { error: provinces.error, isFetching: provinces.isFetching, retry: async () => { await provinces.refetch(); } },
    { error: washModelsQuery.error, isFetching: washModelsQuery.isFetching, retry: async () => { await washModelsQuery.refetch(); } },
    { error: districts.error, isFetching: districts.isFetching, retry: async () => { await districts.refetch(); } },
    { error: wards.error, isFetching: wards.isFetching, retry: async () => { await wards.refetch(); } },
  ], () => {
    void Promise.all([
      cache.invalidateQueries({ queryKey: getListFranchiseLocationProposalsQueryKey() }),
      cache.invalidateQueries({ queryKey: getListPartnersQueryKey() }),
      cache.invalidateQueries({ queryKey: getListBrandsQueryKey() }),
      cache.invalidateQueries({ queryKey: getListProvincesQueryKey() }),
      cache.invalidateQueries({ queryKey: getListAvailableWashModelsQueryKey() }),
      cache.invalidateQueries({ queryKey: getListDistrictsQueryKey(districtParams) }),
      cache.invalidateQueries({ queryKey: getListWardsQueryKey(wardParams) }),
    ]);
  });
  const lookupFailure = [partners.error, brands.error, provinces.error, districts.error, wards.error].find(Boolean);
  const items = proposals.data?.items ?? [];
  const refresh = () => void cache.invalidateQueries({ queryKey: getListFranchiseLocationProposalsQueryKey() });
  const defaultPartnerId = auth?.scopes.find(scope => scope.scopeType.toLowerCase() === "partner")?.scopeId ?? partners.data?.[0]?.id ?? "";
  const canCreate = partner && Boolean(defaultPartnerId);
  const startCreate = () => {
    setEditing(null);
    form.reset({ ...blank, partnerId: defaultPartnerId, milestones: [{ ...blank.milestones[0], plannedDate: "" }] });
    setDialogOpen(true);
    setNotice({ message: "" });
  };
  useEffect(() => {
    if (new URLSearchParams(routeSearch).get("create") !== "1" || !canCreate) return;
    startCreate();
    const next = new URLSearchParams(routeSearch);
    next.delete("create");
    setLocation(`/franchise/location-proposals${next.size ? `?${next.toString()}` : ""}`, { replace: true });
  }, [canCreate, defaultPartnerId, routeSearch, setLocation]);
  const startEdit = (proposal: FranchiseLocationProposal) => {
    setEditing(proposal);
    form.reset({
      partnerId: proposal.partnerId,
      brandId: proposal.brandId ?? "",
      locationName: proposal.locationName, address: proposal.address,
      googleMapsUrl: proposal.googleMapsUrl, contactName: proposal.contactName, contactPhone: proposal.contactPhone,
      contactEmail: proposal.contactEmail ?? "", developmentType: proposal.developmentType ?? "franchise", legalEntityName: proposal.legalEntityName ?? "",
      taxCode: proposal.taxCode, businessRegistrationNumber: proposal.businessRegistrationNumber,
      propertyOwnership: proposal.propertyOwnership ?? "other", leaseExpiryDate: proposal.leaseExpiryDate ?? "",
      landAreaSqm: proposal.landAreaSqm == null ? "" : String(proposal.landAreaSqm),
      builtUpAreaSqm: proposal.builtUpAreaSqm == null ? "" : String(proposal.builtUpAreaSqm),
      plannedBayCount: proposal.plannedBayCount ?? 1, expectedDailyCapacity: proposal.expectedDailyCapacity ?? 1,
      latitude: proposal.latitude == null ? "" : String(proposal.latitude), longitude: proposal.longitude == null ? "" : String(proposal.longitude),
      platformModelCodes: proposal.platformModelCodes?.length
        ? proposal.platformModelCodes
        : proposal.platformModelCode
          ? [proposal.platformModelCode]
          : [],
      provinceId: proposal.provinceId,
      districtId: proposal.districtId ?? "", wardId: proposal.wardId ?? "", plannedOpeningDate: proposal.plannedOpeningDate,
      proposalNotes: proposal.proposalNotes,
      milestones: proposal.milestones.map(m => ({ milestoneId: m.id, name: m.name, plannedDate: m.plannedDate, status: m.status, notes: m.notes })),
    });
    setDialogOpen(true);
  };
  const save = (values: ProposalForm) => {
    const data = {
      locationName: values.locationName, address: values.address, provinceId: values.provinceId, brandId: values.brandId || null,
      googleMapsUrl: values.googleMapsUrl, contactName: values.contactName, contactPhone: values.contactPhone,
      contactEmail: values.contactEmail, platformModelCodes: values.platformModelCodes,
      developmentType: values.developmentType, legalEntityName: values.legalEntityName, taxCode: values.taxCode,
      businessRegistrationNumber: values.businessRegistrationNumber, propertyOwnership: values.propertyOwnership,
      leaseExpiryDate: values.leaseExpiryDate || null, landAreaSqm: values.landAreaSqm ? Number(values.landAreaSqm) : null,
      builtUpAreaSqm: values.builtUpAreaSqm ? Number(values.builtUpAreaSqm) : null,
      plannedBayCount: values.plannedBayCount, expectedDailyCapacity: values.expectedDailyCapacity,
      latitude: values.latitude ? Number(values.latitude) : null, longitude: values.longitude ? Number(values.longitude) : null,
      districtId: values.districtId || null, wardId: values.wardId || null,
      plannedOpeningDate: values.plannedOpeningDate, proposalNotes: values.proposalNotes,
      milestones: values.milestones.map(m => ({
        ...(m.milestoneId ? { id: m.milestoneId } : {}),
        name: m.name,
        plannedDate: m.plannedDate,
        status: m.status,
        notes: m.notes,
      })),
    };
    const opts = {
      onSuccess: (result: FranchiseLocationProposal) => {
        refresh(); setDialogOpen(false); setSelected(result);
        setNotice({ message: editing ? "Đề xuất đã được cập nhật." : "Đề xuất đã được gửi để rà soát." });
      },
      onError: (error: unknown) => setNotice({ message: `Không thể lưu đề xuất. ${errorText(error)}`, error: true }),
    };
    if (editing) updateProposal.mutate({ id: editing.id, data: data as FranchiseLocationProposalUpdate }, opts);
    else createProposal.mutate({ data: { ...data, partnerId: values.partnerId, provinceId: values.provinceId, milestones: data.milestones } as FranchiseLocationProposalInput }, opts);
  };
  const openReview = (proposal: FranchiseLocationProposal, next?: "needs_information" | "approved" | "rejected") => {
    setCreatedSite(null);
    setReviewTarget(proposal);
    setDecision(next ?? "needs_information");
    setReviewNotes(proposal.reviewNotes ?? "");
    setReviewOpen(true);
  };
  const openModelReview = (proposal: FranchiseLocationProposal, model: FranchiseLocationProposal["washModels"][number]) => {
    setModelReviewTarget({ proposal, model });
    setModelReviewDecision("approve");
    setModelReviewNotes("");
  };
  const submitModelReview = () => {
    if (!modelReviewTarget || modelReviewNotes.trim().length < 3) return;
    reviewWashModel.mutate({
      id: modelReviewTarget.proposal.id,
      modelCode: modelReviewTarget.model.platformModelCode,
      data: { decision: modelReviewDecision, reviewNotes: modelReviewNotes.trim() },
    }, {
      onSuccess: () => {
        refresh();
        setModelReviewTarget(null);
        setNotice({ message: "Đã lưu kết quả rà soát Wash Model." });
      },
      onError: error => setNotice({ message: `Không thể lưu rà soát Wash Model. ${errorText(error)}`, error: true }),
    });
  };
  const submitReview = () => {
    if (!reviewTarget) return;
    if (decision !== "approved" && reviewNotes.trim().length < 3) {
      setNotice({ message: "Ghi rõ lý do hoặc thông tin cần bổ sung trước khi tiếp tục.", error: true });
      return;
    }
    const data: FranchiseLocationProposalTransitionInput = { status: decision, reviewNotes: reviewNotes.trim() };
    transitionProposal.mutate({ id: reviewTarget.id, data }, {
      onSuccess: result => {
        refresh(); setSelected(result); setReviewOpen(false);
        if (decision === "approved" && result.locationId) {
          setCreatedSite({ id: result.locationId, code: result.locationCode || result.locationName });
          setNotice({ message: "Đã duyệt. Site mới đã được tạo, gán Wash Model và sinh checklist khai trương; site vẫn cần hoàn tất cấu hình trước khi vận hành." });
        } else {
          setCreatedSite(null);
          setNotice({ message: "Đã ghi nhận quyết định rà soát." });
        }
      },
      onError: error => setNotice({ message: `Không thể cập nhật quyết định. ${errorText(error)}`, error: true }),
    });
  };
  const resubmitProposal = (proposal: FranchiseLocationProposal) => {
    transitionProposal.mutate({ id: proposal.id, data: { status: "submitted" } }, {
      onSuccess: result => {
        refresh(); setSelected(result);
        setNotice({ message: "Đề xuất đã được gửi lại để rà soát." });
      },
      onError: error => setNotice({ message: `Không thể gửi lại đề xuất. ${errorText(error)}`, error: true }),
    });
  };
  const isEditable = (item: FranchiseLocationProposal) => partner && Boolean(partners.data?.some(scopedPartner => scopedPartner.id === item.partnerId)) && ["submitted", "needs_information"].includes(item.status);
  const busy = createProposal.isPending || updateProposal.isPending;

  return <Module>
    <PageHeading eyebrow="Mạng lưới / phát triển địa điểm" title="Đề xuất địa điểm" description={admin ? "Rà soát đề xuất của đối tác và theo dõi từng mốc trước khi trạm được cấu hình." : "Đưa trạm mới từ ý tưởng đến rà soát, cập nhật tiến độ và ngày dự kiến khai trương."} action={canCreate ? <ActionButton onClick={startCreate} testId="button-create-location-proposal"><FilePlus2 className="h-4 w-4"/>Đề xuất địa điểm</ActionButton> : undefined}/>
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error}/></div>}
    {createdSite && <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#cfe2d5] bg-[#f4faf5] px-4 py-3" data-testid="created-site-follow-up">
      <div><b className="block text-xs text-[#36594e]">Site {createdSite.code}</b><p className="mt-1 text-[10px] text-[#72877c]">Đầu việc phát triển đã gắn với site; checklist khai trương được tạo tự động.</p></div>
      <div className="flex flex-wrap gap-2">
        <Link href={`/site-development?view=tasks&locationId=${createdSite.id}`} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[#246f64] px-3 text-[10px] font-bold text-white hover:bg-[#1c5e56]" data-testid="link-open-created-site-tasks"><ClipboardList size={14}/>Xem việc của site</Link>
        <Link href={`/site-development?view=launch&locationId=${createdSite.id}`} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#c8ddd0] bg-white px-3 text-[10px] font-bold text-[#3f7467] hover:bg-[#edf6ef]" data-testid="link-open-created-site-checklist"><MapPin size={14}/>Checklist khai trương</Link>
      </div>
    </div>}
    <section className="mb-4 overflow-hidden rounded-2xl border border-[#bfd8d0] bg-[linear-gradient(110deg,#eaf4ef_0%,#f9fbf7_56%,#e5f0e8_100%)] p-5 sm:flex sm:items-center sm:justify-between" data-testid="proposal-overview">
      <div><span className="font-mono text-[9px] font-bold tracking-[.14em] text-[#488273]">LOCATION PIPELINE / 01</span><h2 className="mt-2 text-xl font-semibold tracking-[-.04em] text-[#294849]">{admin ? "Từ đề xuất đến điểm vận hành." : "Một điểm mới, từng bước rõ ràng."}</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-[#71867d]">Được duyệt chưa có nghĩa là sẵn sàng hoạt động. Mỗi địa điểm mới cần hoàn tất thiết lập tại trạm trước khi vận hành.</p></div>
      <div className="mt-4 flex shrink-0 items-center gap-3 rounded-xl border border-[#d3e3d8] bg-white/75 px-4 py-3 sm:mt-0"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#e5f2eb] text-[#41816e]"><ShieldCheck size={17}/></span><span><b className="block font-mono text-xl text-[#315f54]" data-testid="text-proposal-total">{proposals.data?.total ?? "—"}</b><small className="text-[9px] font-bold uppercase tracking-[.1em] text-[#7b9187]">Đề xuất trong phạm vi</small></span></div>
    </section>
    {lookupFailure && <QueryState loading={false} error={lookupFailure} schemaRetry={schemaRetry} onRetry={() => {
      void Promise.all([partners.refetch(), brands.refetch(), provinces.refetch(), districts.refetch(), wards.refetch()]);
    }} />}
    <Panel className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-[#e5ede9] bg-[#fbfdfb] p-3 sm:flex-row sm:items-center">
        <label className="relative flex min-w-0 flex-1 items-center"><Search size={14} className="absolute left-3 text-[#7f9990]"/><input value={query} onChange={event => { setQuery(event.target.value); setOffset(0); }} placeholder="Tìm tên trạm, địa chỉ hoặc đối tác" className={`${textInputClass()} pl-9`} aria-label="Tìm đề xuất địa điểm" data-testid="input-search-location-proposals"/></label>
        <select value={filterStatus} onChange={event => { setFilterStatus(event.target.value); setOffset(0); }} className={`${textInputClass()} sm:w-48`} aria-label="Lọc trạng thái" data-testid="select-location-proposal-status"><option value="">Mọi trạng thái</option>{statuses.map(value => <option key={value} value={value}>{statusLabel[value]}</option>)}</select>
        <span className="px-2 text-[10px] text-[#82938c]" data-testid="text-location-proposal-results">{proposals.data?.total ?? 0} kết quả</span>
      </div>
      {proposals.isLoading ? <div className="p-4"><div className="wc-admin-skeleton"><i/><i/><i/><i/></div></div> : proposals.isError ? <QueryState loading={false} error={proposals.error} schemaRetry={schemaRetry} onRetry={() => void proposals.refetch()}/> : items.length ? <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,.78fr)]">
        <div className="divide-y divide-[#e9efec]" data-testid="location-proposals-list">
          {items.map(item => <button key={item.id} type="button" onClick={() => setSelected(item)} className={`group block w-full p-4 text-left transition-colors hover:bg-[#f6faf7] ${selected?.id === item.id ? "bg-[#f1f8f4] shadow-[inset_3px_0_#448c78]" : ""}`} data-testid={`button-select-proposal-${item.id}`}>
            <div className="flex items-start justify-between gap-3"><span className="min-w-0"><b className="block truncate text-sm text-[#304b49]" data-testid={`text-proposal-name-${item.id}`}>{item.locationName}</b><small className="mt-1 block truncate text-[10px] text-[#84948d]">{item.partnerName} · {item.locationCode || "Chưa có mã trạm"}</small></span><span className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-semibold ${statusClass[item.status]}`} data-testid={`status-proposal-${item.id}`}>{statusLabel[item.status]}</span></div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-[#738780]"><span className="inline-flex items-center gap-1"><MapPin size={11}/>{[item.wardName, item.districtName, item.provinceName].filter(Boolean).join(", ")}</span><span className="inline-flex items-center gap-1"><CalendarDays size={11}/>Mở dự kiến {formatDate(item.plannedOpeningDate)}</span></div>
             <p className="mt-2 inline-flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-[#547f73]"><Droplets size={11}/>{item.washModels?.length ? item.washModels.map(model => `${model.modelName} · ${washModelApprovalLabel[model.approvalStatus] ?? model.approvalStatus}`).join(" / ") : item.washModelName || "Thiếu Wash Model"}</p>
            <div className="mt-3 flex items-center gap-2"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e8efeb]"><div className="h-full rounded-full bg-[#61a58a] transition-[width] duration-300" style={{ width: `${item.milestones.length ? item.milestones.filter(m => m.status === "completed").length / item.milestones.length * 100 : 0}%` }}/></div><small className="font-mono text-[9px] text-[#81928a]">{item.milestones.filter(m => m.status === "completed").length}/{item.milestones.length} mốc</small></div>
          </button>)}
          <div className="flex items-center justify-between px-4 py-3 text-[10px] text-[#80918a]"><span>{offset + 1}–{Math.min(offset + items.length, proposals.data?.total ?? 0)} / {proposals.data?.total ?? 0}</span><div className="flex gap-1"><button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))} className="rounded-md border border-[#dce7e2] px-2.5 py-1.5 disabled:opacity-40" data-testid="button-proposal-previous">Trước</button><button disabled={offset + 20 >= (proposals.data?.total ?? 0)} onClick={() => setOffset(offset + 20)} className="rounded-md border border-[#dce7e2] px-2.5 py-1.5 disabled:opacity-40" data-testid="button-proposal-next">Tiếp</button></div></div>
        </div>
        <div className="border-t border-[#e6ede9] bg-[#fbfdfb] p-4 lg:border-l lg:border-t-0" data-testid="proposal-detail-panel">
          {selected && items.some(item => item.id === selected.id) ? <ProposalDetail proposal={items.find(item => item.id === selected.id)!} admin={admin} editable={isEditable(selected)} onEdit={() => startEdit(selected)} onReview={openReview} onReviewModel={openModelReview} onResubmit={resubmitProposal}/> : <div className="grid min-h-64 place-items-center rounded-xl border border-dashed border-[#d4e2dc] bg-white px-6 text-center"><div><span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-[#eaf4ee] text-[#528776]"><MapPin size={19}/></span><b className="mt-3 block text-sm text-[#3d5b54]">Chọn một đề xuất</b><p className="mt-1 max-w-xs text-[11px] leading-5 text-[#85958e]">Thông tin địa điểm, tiến độ và lịch sử rà soát sẽ hiển thị tại đây.</p></div></div>}
        </div>
      </div> : <div className="grid min-h-72 place-items-center px-6 py-10 text-center" data-testid="location-proposals-empty"><div><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-[#d8e8df] bg-[#f2f8f3] text-[#528b77]"><MapPin size={20}/></span><b className="mt-3 block text-sm text-[#3b5851]">{query || filterStatus ? "Không có đề xuất phù hợp" : "Chưa có đề xuất địa điểm"}</b><p className="mt-1 max-w-sm text-[11px] leading-5 text-[#83938c]">{query || filterStatus ? "Điều chỉnh bộ lọc để xem các đề xuất khác." : "Đề xuất đầu tiên sẽ mở đầu quy trình phát triển trạm mới."}</p>{canCreate && !query && !filterStatus && <button onClick={startCreate} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#176c70] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#105b60]" data-testid="button-create-first-location-proposal"><Plus size={14}/>Tạo đề xuất đầu tiên</button>}</div></div>}
    </Panel>

    {dialogOpen && <Dialog title={editing ? "Cập nhật đề xuất địa điểm" : "Đề xuất trạm mới"} onClose={() => setDialogOpen(false)}>
      <Form {...form}><form onSubmit={form.handleSubmit(save)} className="space-y-4" data-testid="form-location-proposal">
        <div className="grid gap-3 sm:grid-cols-2">
          {partner && (partners.data ?? []).length > 1 && <ShadFormField control={form.control} name="partnerId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Đối tác</FormLabel><FormControl><select {...field} disabled={Boolean(editing)} className={textInputClass()} data-testid="select-proposal-partner"><option value="">Chọn đối tác</option>{(partners.data ?? []).map(item => <option key={item.id} value={item.id}>{item.partnerName} · {item.partnerCode}</option>)}</select></FormControl><FormMessage/></FormItem>}/>}
          <ShadFormField control={form.control} name="locationName" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Tên trạm dự kiến</FormLabel><FormControl><input {...field} className={textInputClass()} data-testid="input-proposal-location-name"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="plannedOpeningDate" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Ngày khai trương dự kiến</FormLabel><FormControl><input {...field} type="date" className={textInputClass()} data-testid="input-proposal-opening-date"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="brandId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Thương hiệu</FormLabel><FormControl><select {...field} className={textInputClass()} data-testid="select-proposal-brand"><option value="">Chưa gắn thương hiệu</option>{(brands.data ?? []).map(brand => <option key={brand.id} value={brand.id}>{brand.brandName} · {brand.brandCode}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="address" render={({ field }) => <FormItem className="wc-form-field sm:col-span-2"><FormLabel>Địa chỉ chi tiết</FormLabel><FormControl><input {...field} className={textInputClass()} data-testid="input-proposal-address"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="googleMapsUrl" render={({ field }) => <FormItem className="wc-form-field sm:col-span-2"><FormLabel>Liên kết vị trí Google Maps</FormLabel><FormControl><input {...field} type="url" required placeholder="https://maps.google.com/..." className={textInputClass()} data-testid="input-proposal-google-maps-url"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="platformModelCodes" render={({ field }) => <FormItem className="wc-form-field sm:col-span-2">
            <FormLabel>Wash Model dự kiến</FormLabel>
            <FormControl>
              <div className="grid gap-2 sm:grid-cols-2" data-testid="select-proposal-wash-models">
                {washModelsQuery.isLoading ? <div className="rounded-lg border border-[#e0e9e4] bg-white p-3 text-[11px] text-[#82918a]">Đang tải mô hình được cấp quyền…</div>
                   : washModelsQuery.isError ? <QueryState loading={false} error={washModelsQuery.error} schemaRetry={schemaRetry} onRetry={() => void washModelsQuery.refetch()} />
                    : (washModelsQuery.data ?? []).map(model => {
                      const selected = field.value.includes(model.platformModelCode);
                      const lockedByLimit = !selected && field.value.length >= 2;
                      return <label key={model.platformModelCode} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${selected ? "border-[#77b7a0] bg-[#f1f8f2]" : "border-[#e0e9e4] bg-white hover:border-[#b7d2c5]"} ${lockedByLimit ? "cursor-not-allowed opacity-50" : ""}`} data-testid={`checkbox-proposal-model-${model.platformModelCode}`}>
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={lockedByLimit}
                          onChange={event => field.onChange(event.target.checked
                            ? [...field.value, model.platformModelCode]
                            : field.value.filter(code => code !== model.platformModelCode))}
                          className="mt-0.5 h-4 w-4 accent-[#2d826d]"
                        />
                        <span className="min-w-0">
                          <b className="block text-[11px] font-semibold text-[#3c5d52]">{model.modelName}</b>
                          <span className="mt-1 block font-mono text-[9px] text-[#82918a]">{model.platformModelCode}</span>
                          <span className="mt-1 block text-[10px] leading-4 text-[#788a81]">{model.description}</span>
                        </span>
                      </label>;
                    })}
                {!washModelsQuery.isLoading && !washModelsQuery.isError && !(washModelsQuery.data ?? []).length && <div className="sm:col-span-2 rounded-lg border border-dashed border-[#d8e5dd] bg-white p-4 text-[11px] leading-5 text-[#82918a]">Đối tác chưa được cấp quyền mô hình rửa. Liên hệ Super Admin để được cấp quyền trước khi gửi đề xuất.</div>}
              </div>
            </FormControl>
            <p className="text-[9px] text-[#82918a]">Chọn một hoặc cả hai mô hình đã được cấp quyền cho đối tác.</p>
            <FormMessage/>
          </FormItem>}/>
          <ShadFormField control={form.control} name="contactName" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Người liên hệ tại trạm</FormLabel><FormControl><input {...field} required className={textInputClass()} data-testid="input-proposal-contact-name"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="contactPhone" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Số điện thoại</FormLabel><FormControl><input {...field} required type="tel" className={textInputClass()} data-testid="input-proposal-contact-phone"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="contactEmail" render={({ field }) => <FormItem className="wc-form-field sm:col-span-2"><FormLabel>Email liên hệ</FormLabel><FormControl><input {...field} type="email" className={textInputClass()} data-testid="input-proposal-contact-email"/></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="provinceId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Tỉnh / thành</FormLabel><FormControl><select {...field} className={textInputClass()} onChange={event => { field.onChange(event); form.setValue("districtId", ""); form.setValue("wardId", ""); }} data-testid="select-proposal-province"><option value="">Chọn tỉnh / thành</option>{(provinces.data ?? []).map(p => <option key={p.id} value={p.id}>{p.provinceName}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="districtId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Quận / huyện</FormLabel><FormControl><select {...field} className={textInputClass()} disabled={!provinceId} onChange={event => { field.onChange(event); form.setValue("wardId", ""); }} data-testid="select-proposal-district"><option value="">Chọn quận / huyện</option>{(districts.data ?? []).map(d => <option key={d.id} value={d.id}>{d.districtName}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
          <ShadFormField control={form.control} name="wardId" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Phường / xã</FormLabel><FormControl><select {...field} className={textInputClass()} disabled={!districtId} data-testid="select-proposal-ward"><option value="">Chọn phường / xã</option>{(wards.data ?? []).map(w => <option key={w.id} value={w.id}>{w.wardName}</option>)}</select></FormControl><FormMessage/></FormItem>}/>
        </div>
        <section className="rounded-xl border border-[#dce8e1] bg-[#f8fbf8] p-4" data-testid="proposal-master-data">
          <div className="mb-3"><p className="font-mono text-[9px] font-bold tracking-[.12em] text-[#568274]">SITE MASTER DATA</p><h3 className="mt-1 text-sm font-semibold text-[#365650]">Pháp lý, mặt bằng & năng lực</h3></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="wc-form-field"><span>Hình thức phát triển</span><select {...form.register("developmentType")} className={textInputClass()} data-testid="select-proposal-development-type"><option value="company_owned">Công ty sở hữu</option><option value="franchise">Nhượng quyền</option><option value="licensed">Cấp phép</option><option value="joint_venture">Liên doanh</option></select></label>
            <label className="wc-form-field"><span>Chủ thể pháp lý</span><input {...form.register("legalEntityName")} className={textInputClass()} data-testid="input-proposal-legal-entity"/></label>
            <label className="wc-form-field"><span>Mã số thuế</span><input {...form.register("taxCode")} className={textInputClass()} data-testid="input-proposal-tax-code"/></label>
            <label className="wc-form-field"><span>Số đăng ký kinh doanh</span><input {...form.register("businessRegistrationNumber")} className={textInputClass()} data-testid="input-proposal-business-registration"/></label>
            <label className="wc-form-field"><span>Quyền sở hữu mặt bằng</span><select {...form.register("propertyOwnership")} className={textInputClass()} data-testid="select-proposal-property-ownership"><option value="owned">Sở hữu</option><option value="leased">Thuê</option><option value="subleased">Thuê lại</option><option value="other">Khác</option></select></label>
            <label className="wc-form-field"><span>Ngày hết hạn thuê</span><input {...form.register("leaseExpiryDate")} type="date" className={textInputClass()} data-testid="input-proposal-lease-expiry"/></label>
            <label className="wc-form-field"><span>Diện tích đất (m²)</span><input {...form.register("landAreaSqm")} type="number" min="0" step="1" className={textInputClass()} data-testid="input-proposal-land-area"/></label>
            <label className="wc-form-field"><span>Diện tích xây dựng (m²)</span><input {...form.register("builtUpAreaSqm")} type="number" min="0" step="1" className={textInputClass()} data-testid="input-proposal-built-area"/></label>
            <label className="wc-form-field"><span>Số khoang dự kiến</span><input {...form.register("plannedBayCount")} type="number" min="1" max="500" className={textInputClass()} data-testid="input-proposal-bay-count"/></label>
            <label className="wc-form-field"><span>Công suất dự kiến / ngày</span><input {...form.register("expectedDailyCapacity")} type="number" min="1" max="100000" className={textInputClass()} data-testid="input-proposal-daily-capacity"/></label>
            <label className="wc-form-field"><span>Vĩ độ</span><input {...form.register("latitude")} type="number" min="-90" max="90" step="any" className={textInputClass()} data-testid="input-proposal-latitude"/></label>
            <label className="wc-form-field"><span>Kinh độ</span><input {...form.register("longitude")} type="number" min="-180" max="180" step="any" className={textInputClass()} data-testid="input-proposal-longitude"/></label>
          </div>
          {(form.formState.errors.latitude?.message || form.formState.errors.longitude?.message) && <p className="mt-2 text-[10px] text-[#a44e3d]" role="alert">{form.formState.errors.latitude?.message || form.formState.errors.longitude?.message}</p>}
        </section>
        <ShadFormField control={form.control} name="proposalNotes" render={({ field }) => <FormItem className="wc-form-field"><FormLabel>Ghi chú đề xuất</FormLabel><FormControl><textarea {...field} rows={3} className={textInputClass()} placeholder="Bối cảnh mặt bằng, lưu lượng dự kiến hoặc thông tin cần lưu ý" data-testid="input-proposal-notes"/></FormControl><FormMessage/></FormItem>}/>
        <section className="rounded-xl border border-[#e0eae4] bg-[#f9fcfa] p-3" data-testid="proposal-milestones-editor"><div className="mb-3 flex items-center justify-between"><div><b className="text-xs text-[#365650]">Các mốc triển khai</b><p className="mt-0.5 text-[9px] text-[#85968e]">Theo dõi tiến độ trước ngày khai trương.</p></div><button type="button" onClick={() => milestones.append({ name: "", plannedDate: "", status: "planned", notes: "" })} className="inline-flex items-center gap-1 rounded-md border border-[#d8e6df] bg-white px-2.5 py-1.5 text-[10px] font-semibold text-[#477767] hover:bg-[#f0f7f2]" data-testid="button-add-proposal-milestone"><Plus size={12}/>Thêm mốc</button></div>
          <div className="space-y-3">{milestones.fields.map((field, index) => <div key={field.id} className="rounded-lg border border-[#e6ede8] bg-white p-3" data-testid={`proposal-milestone-editor-${index}`}><div className="mb-2 flex items-center justify-between"><span className="font-mono text-[8px] font-bold tracking-[.1em] text-[#92a098]">MILESTONE / {String(index + 1).padStart(2, "0")}</span>{milestones.fields.length > 1 && <button type="button" onClick={() => milestones.remove(index)} className="rounded p-1 text-[#a27a70] hover:bg-[#fff3ef]" aria-label="Xóa mốc" data-testid={`button-remove-proposal-milestone-${index}`}><Trash2 size={13}/></button>}</div><div className="grid gap-2 sm:grid-cols-2">
            <ShadFormField control={form.control} name={`milestones.${index}.name`} render={({ field: input }) => <FormItem className="wc-form-field"><FormLabel>Tên mốc</FormLabel><FormControl><input {...input} className={textInputClass()} placeholder="Ví dụ: Hoàn thiện mặt bằng" data-testid={`input-proposal-milestone-name-${index}`}/></FormControl><FormMessage/></FormItem>}/>
            <ShadFormField control={form.control} name={`milestones.${index}.plannedDate`} render={({ field: input }) => <FormItem className="wc-form-field"><FormLabel>Ngày dự kiến</FormLabel><FormControl><input {...input} type="date" className={textInputClass()} data-testid={`input-proposal-milestone-date-${index}`}/></FormControl><FormMessage/></FormItem>}/>
            <ShadFormField control={form.control} name={`milestones.${index}.status`} render={({ field: input }) => <FormItem className="wc-form-field"><FormLabel>Tiến độ</FormLabel><FormControl><select {...input} className={textInputClass()} data-testid={`select-proposal-milestone-status-${index}`}><option value="planned">Dự kiến</option><option value="in_progress">Đang thực hiện</option><option value="completed">Hoàn tất</option></select></FormControl><FormMessage/></FormItem>}/>
            <ShadFormField control={form.control} name={`milestones.${index}.notes`} render={({ field: input }) => <FormItem className="wc-form-field"><FormLabel>Ghi chú</FormLabel><FormControl><input {...input} className={textInputClass()} data-testid={`input-proposal-milestone-notes-${index}`}/></FormControl><FormMessage/></FormItem>}/>
          </div></div>)}</div>{form.formState.errors.milestones?.root?.message && <p className="text-[10px] text-[#a44e3d]" role="alert">{form.formState.errors.milestones.root.message}</p>}
        </section>
        {(provinces.isError || districts.isError || wards.isError) && <Feedback message="Không tải được đầy đủ địa giới hành chính. Thử tải lại trang trước khi gửi." error/>}
        {washModelsQuery.isError && <QueryState loading={false} error={washModelsQuery.error} schemaRetry={schemaRetry} onRetry={() => void washModelsQuery.refetch()}/>}
        {washModelsQuery.isSuccess && !washModelsQuery.data.length && <Feedback message="Đối tác chưa có quyền sử dụng mô hình rửa nào. Liên hệ Super Admin để được cấp quyền." error/>}
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setDialogOpen(false)} testId="button-cancel-location-proposal">Hủy</ActionButton><ActionButton type="submit" disabled={busy || washModelsQuery.isLoading || washModelsQuery.isError || !washModelsQuery.data?.length} testId="button-save-location-proposal"><SubmitLabel pending={busy}>{editing ? "Lưu cập nhật" : "Gửi đề xuất"}</SubmitLabel></ActionButton></div>
      </form></Form>
    </Dialog>}
    {reviewOpen && reviewTarget && <Dialog title={`Rà soát · ${reviewTarget.locationName}`} onClose={() => setReviewOpen(false)}>
      <div className="space-y-4" data-testid="form-location-proposal-review">
        <div className="rounded-lg border border-[#dce9e1] bg-[#f5faf6] p-3 text-[11px] leading-5 text-[#637a70]"><b className="text-[#36564d]">Ghi nhận quyết định có căn cứ</b><br/>Yêu cầu bổ sung hoặc từ chối cần có ghi chú để đối tác biết bước tiếp theo. Khi duyệt, địa điểm được tạo ở trạng thái chưa phân công.</div>
        <label className="wc-form-field"><span>Quyết định</span><select value={decision} onChange={event => setDecision(event.target.value as typeof decision)} className={textInputClass()} data-testid="select-proposal-review-decision"><option value="needs_information">Yêu cầu bổ sung</option><option value="approved">Duyệt đề xuất</option><option value="rejected">Từ chối</option></select></label>
        <label className="wc-form-field"><span>Ghi chú rà soát</span><textarea value={reviewNotes} onChange={event => setReviewNotes(event.target.value)} rows={4} className={textInputClass()} placeholder="Ghi rõ yêu cầu hoặc lý do quyết định" data-testid="input-proposal-review-notes"/></label>
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setReviewOpen(false)} testId="button-cancel-proposal-review">Đóng</ActionButton><ActionButton onClick={submitReview} disabled={transitionProposal.isPending} testId="button-submit-proposal-review"><SubmitLabel pending={transitionProposal.isPending}>Lưu quyết định</SubmitLabel></ActionButton></div>
      </div>
    </Dialog>}
    {modelReviewTarget && <Dialog title={`Rà soát · ${modelReviewTarget.model.modelName}`} onClose={() => setModelReviewTarget(null)}>
      <div className="space-y-4" data-testid="form-proposal-wash-model-review">
        <div className="rounded-lg border border-[#dce9e1] bg-[#f5faf6] p-3 text-[11px] leading-5 text-[#637a70]"><b className="text-[#36564d]">{modelReviewTarget.proposal.locationName}</b><br/>Đánh giá riêng mô hình {modelReviewTarget.model.platformModelCode}. Chỉ các mô hình được duyệt sẽ được gắn cho địa điểm.</div>
        <label className="wc-form-field"><span>Quyết định cho mô hình này</span><select value={modelReviewDecision} onChange={event => setModelReviewDecision(event.target.value as typeof modelReviewDecision)} className={textInputClass()} data-testid="select-proposal-model-review-decision"><option value="approve">Duyệt mô hình</option><option value="needs_revision">Yêu cầu bổ sung</option><option value="reject">Từ chối mô hình</option></select></label>
        <label className="wc-form-field"><span>Căn cứ rà soát</span><textarea value={modelReviewNotes} onChange={event => setModelReviewNotes(event.target.value)} rows={4} className={textInputClass()} placeholder="Ghi rõ căn cứ duyệt hoặc nội dung cần bổ sung" data-testid="input-proposal-model-review-notes"/></label>
        {modelReviewNotes.trim().length > 0 && modelReviewNotes.trim().length < 3 && <p className="text-[10px] text-[#a44e3d]" role="alert">Ghi chú cần có ít nhất 3 ký tự.</p>}
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setModelReviewTarget(null)} testId="button-cancel-proposal-model-review">Đóng</ActionButton><ActionButton onClick={submitModelReview} disabled={reviewWashModel.isPending || modelReviewNotes.trim().length < 3} testId="button-submit-proposal-model-review"><SubmitLabel pending={reviewWashModel.isPending}>Lưu rà soát</SubmitLabel></ActionButton></div>
      </div>
    </Dialog>}
  </Module>;
}

function ProposalDetail({ proposal, admin, editable, onEdit, onReview, onReviewModel, onResubmit }: { proposal: FranchiseLocationProposal; admin: boolean; editable: boolean; onEdit: () => void; onReview: (proposal: FranchiseLocationProposal, next?: "needs_information" | "approved" | "rejected") => void; onReviewModel: (proposal: FranchiseLocationProposal, model: FranchiseLocationProposal["washModels"][number]) => void; onResubmit: (proposal: FranchiseLocationProposal) => void }) {
  const allModelsReviewed = proposal.washModels.length > 0 && proposal.washModels.every(model => ["approved", "rejected"].includes(model.approvalStatus));
  const hasApprovedModel = proposal.washModels.some(model => model.approvalStatus === "approved");
  return <article className="animate-in fade-in duration-200" data-testid={`proposal-detail-${proposal.id}`}>
    <div className="flex items-start justify-between gap-3"><div><span className="font-mono text-[8px] font-bold tracking-[.13em] text-[#6b9384]">PROPOSAL / {proposal.id.slice(0, 8).toUpperCase()}</span><h2 className="mt-1 text-lg font-semibold tracking-[-.035em] text-[#304d49]" data-testid={`text-proposal-detail-name-${proposal.id}`}>{proposal.locationName}</h2><p className="mt-1 text-[10px] text-[#82938c]">{proposal.partnerName} · Gửi {compactTime(proposal.submittedAt)}</p></div><span className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-semibold ${statusClass[proposal.status]}`}>{statusLabel[proposal.status]}</span></div>
    <div className="mt-4 grid grid-cols-2 gap-2"><DetailCell label="ĐỊA CHỈ" value={proposal.address} wide/><DetailCell label="ĐỊA GIỚI" value={[proposal.wardName, proposal.districtName, proposal.provinceName].filter(Boolean).join(" / ")}/><DetailCell label="THƯƠNG HIỆU" value={proposal.brandName || "Chưa gắn thương hiệu"}/><DetailCell label="HÌNH THỨC PHÁT TRIỂN" value={(proposal.developmentType ?? "franchise").replaceAll("_", " ")}/><DetailCell label="CHỦ THỂ PHÁP LÝ" value={proposal.legalEntityName || "Chưa cập nhật"}/><DetailCell label="MÃ SỐ THUẾ" value={proposal.taxCode || "Chưa cập nhật"}/><DetailCell label="ĐĂNG KÝ KINH DOANH" value={proposal.businessRegistrationNumber || "Chưa cập nhật"}/><DetailCell label="QUYỀN MẶT BẰNG" value={(proposal.propertyOwnership ?? "other").replaceAll("_", " ")}/><DetailCell label="HẾT HẠN THUÊ" value={formatDate(proposal.leaseExpiryDate)}/><DetailCell label="DIỆN TÍCH ĐẤT" value={proposal.landAreaSqm == null ? "Chưa cập nhật" : `${proposal.landAreaSqm} m²`}/><DetailCell label="DIỆN TÍCH XÂY DỰNG" value={proposal.builtUpAreaSqm == null ? "Chưa cập nhật" : `${proposal.builtUpAreaSqm} m²`}/><DetailCell label="KHOANG DỰ KIẾN" value={proposal.plannedBayCount == null ? "Chưa cập nhật" : String(proposal.plannedBayCount)}/><DetailCell label="CÔNG SUẤT / NGÀY" value={proposal.expectedDailyCapacity == null ? "Chưa cập nhật" : String(proposal.expectedDailyCapacity)}/><DetailCell label="TỌA ĐỘ" value={proposal.latitude == null || proposal.longitude == null ? "Chưa cập nhật" : `${proposal.latitude}, ${proposal.longitude}`}/><DetailCell label="KHAI TRƯƠNG DỰ KIẾN" value={formatDate(proposal.plannedOpeningDate)}/><DetailCell label="MÃ ĐỊA ĐIỂM" value={proposal.locationCode || "Chưa cấp"}/><DetailCell label="NGƯỜI LIÊN HỆ" value={proposal.contactName || "Chưa cập nhật"}/><DetailCell label="ĐIỆN THOẠI" value={proposal.contactPhone || "Chưa cập nhật"}/><DetailCell label="EMAIL" value={proposal.contactEmail || "Chưa cập nhật"} wide/><DetailCell label="WASH MODELS" value={proposal.washModels?.length ? proposal.washModels.map(model => `${model.modelName} · ${washModelApprovalLabel[model.approvalStatus] ?? model.approvalStatus}`).join(" / ") : proposal.washModelName ? `${proposal.washModelName} · ${proposal.washModelCode}` : "Chưa cấu hình"} wide/></div>
    <Link href={`/site-development/dossier?proposalId=${proposal.id}`} className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#d6e6dd] bg-white px-3 py-2.5 text-[11px] font-semibold text-[#3f7466] hover:bg-[#f2f8f4]" data-testid={`link-proposal-dossier-${proposal.id}`}><span className="inline-flex items-center gap-2"><ExternalLink size={13}/>Ngân sách & hồ sơ tài liệu</span><ArrowRight size={13}/></Link>
    <section className="mt-3 rounded-xl border border-[#dfeae3] bg-[#f8fbf8] p-3" data-testid={`proposal-wash-model-review-${proposal.id}`}>
      <div className="mb-2 flex items-center justify-between"><div><h3 className="text-[11px] font-bold text-[#46645a]">Rà soát từng Wash Model</h3><p className="mt-0.5 text-[9px] text-[#82928a]">Mỗi mô hình được duyệt hoặc yêu cầu bổ sung độc lập.</p></div><span className="font-mono text-[9px] text-[#82928a]">{proposal.washModels.filter(model => ["approved", "rejected"].includes(model.approvalStatus)).length}/{proposal.washModels.length}</span></div>
      <div className="space-y-2">{proposal.washModels.map(model => <div key={model.platformModelCode} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e4ece7] bg-white p-3" data-testid={`proposal-model-${model.platformModelCode}`}>
        <div className="min-w-0"><b className="block text-[10px] text-[#3d5c51]">{model.modelName}</b><span className="mt-1 block font-mono text-[8px] text-[#87968e]">{model.platformModelCode} · {washModelApprovalLabel[model.approvalStatus] ?? model.approvalStatus}</span>{model.reviewNotes && <p className="mt-1 text-[9px] leading-4 text-[#788980]">{model.reviewNotes}</p>}</div>
        {admin && ["submitted", "under_review", "needs_revision"].includes(model.approvalStatus) && ["submitted", "needs_information"].includes(proposal.status) && <ActionButton kind="secondary" onClick={() => onReviewModel(proposal, model)} testId={`button-review-model-${model.platformModelCode}`}>Rà soát mô hình</ActionButton>}
      </div>)}</div>
    </section>
    {proposal.googleMapsUrl && <a href={proposal.googleMapsUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#cfe0d6] bg-white px-3 py-2 text-[10px] font-semibold text-[#477b6d] hover:bg-[#f1f8f3]" data-testid={`link-proposal-map-${proposal.id}`}>Mở vị trí Google Maps <ExternalLink size={12}/></a>}
    {proposal.proposalNotes && <div className="mt-3 rounded-lg border border-[#e4ece7] bg-white p-3"><b className="text-[9px] uppercase tracking-[.08em] text-[#7e9388]">Ghi chú đối tác</b><p className="mt-1 whitespace-pre-wrap text-[10px] leading-5 text-[#61766d]" data-testid={`text-proposal-notes-${proposal.id}`}>{proposal.proposalNotes}</p></div>}
    {proposal.reviewNotes && <div className="mt-2 rounded-lg border border-[#eadfbd] bg-[#fffaf0] p-3"><b className="text-[9px] uppercase tracking-[.08em] text-[#8c7543]">Ghi chú rà soát · {proposal.reviewerName || "Quản trị viên"}</b><p className="mt-1 whitespace-pre-wrap text-[10px] leading-5 text-[#756b52]" data-testid={`text-proposal-review-notes-${proposal.id}`}>{proposal.reviewNotes}</p></div>}
    <section className="mt-4" data-testid={`proposal-milestones-${proposal.id}`}><div className="mb-2 flex items-center justify-between"><h3 className="text-[11px] font-bold text-[#46625a]">Tiến độ triển khai</h3><span className="font-mono text-[9px] text-[#87978e]">{proposal.milestones.filter(m => m.status === "completed").length} / {proposal.milestones.length} xong</span></div><div className="space-y-2">{proposal.milestones.map((milestone, index) => <div key={milestone.id} className="relative flex gap-3 rounded-lg border border-[#e5ede8] bg-white p-3" data-testid={`proposal-milestone-${milestone.id}`}><span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${milestone.status === "completed" ? "bg-[#e6f3eb] text-[#4c9677]" : milestone.status === "in_progress" ? "bg-[#eef5f5] text-[#538b89]" : "bg-[#f2f5f2] text-[#98a69e]"}`}>{milestone.status === "completed" ? <Check size={12}/> : milestone.status === "in_progress" ? <Clock3 size={12}/> : <span className="font-mono text-[8px]">{String(index + 1).padStart(2, "0")}</span>}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-1"><b className="text-[10px] text-[#3f5b52]">{milestone.name}</b><span className="text-[9px] text-[#819189]">{milestoneLabel[milestone.status]}</span></div><p className="mt-1 text-[9px] text-[#8a9991]">Dự kiến {formatDate(milestone.plannedDate)}{milestone.actorName ? ` · cập nhật bởi ${milestone.actorName}` : ""}</p>{milestone.notes && <p className="mt-1 text-[9px] leading-4 text-[#75877e]">{milestone.notes}</p>}</div></div>)}</div></section>
    {proposal.status === "approved" && <div className="mt-4 rounded-xl border border-[#cde3d5] bg-[#f0f8f2] p-3.5" data-testid={`approved-location-next-step-${proposal.id}`}><div className="flex items-start gap-2"><span className="mt-0.5 text-[#428465]"><ShieldCheck size={16}/></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="text-[11px] text-[#37664f]">Địa điểm đã tạo</b><span className="rounded-full border border-[#e7d9b4] bg-[#fff9e9] px-2 py-0.5 text-[8px] font-bold text-[#816c32]" data-testid={`status-created-location-${proposal.id}`}>Nháp</span></div><p className="mt-1 text-[10px] leading-4 text-[#71877a]">Wash Model đã được gắn theo ngày khai trương. Sinh tài nguyên cho trạm, lắp thiết bị rồi hoàn tất checklist trước khi vận hành.</p>{proposal.locationId && <><p className="mt-1 font-mono text-[8px] text-[#8b9a91]" data-testid={`text-created-location-id-${proposal.id}`}>{proposal.locationCode || proposal.locationId}</p><div className="mt-2 flex flex-wrap gap-2"><Link href={`/station-resources/${proposal.locationId}`} className="inline-flex items-center gap-1.5 rounded-md border border-[#bddac8] bg-white px-2.5 py-1.5 text-[10px] font-semibold text-[#42795d] transition hover:bg-[#f3faf5]">Tài nguyên và lắp đặt<ArrowRight size={12}/></Link><Link href={`/location-setup?locationId=${encodeURIComponent(proposal.locationId)}`} className="inline-flex items-center gap-1.5 rounded-md bg-[#176c70] px-2.5 py-1.5 text-[10px] font-semibold text-white transition hover:bg-[#105b60]" data-testid={`link-setup-approved-location-${proposal.id}`}>Thiết lập địa điểm<ArrowRight size={12}/></Link><Link href={`/site-development?view=launch&locationId=${encodeURIComponent(proposal.locationId)}`} className="inline-flex items-center gap-1.5 rounded-md border border-[#bddac8] bg-white px-2.5 py-1.5 text-[10px] font-semibold text-[#42795d] transition hover:bg-[#f3faf5]" data-testid={`link-launch-checklist-${proposal.id}`}>Mở checklist khai trương<ArrowRight size={12}/></Link></div></>}</div></div></div>}
    {proposal.status !== "approved" && <div className="mt-3 flex flex-wrap gap-2">
      {editable && <ActionButton kind="secondary" onClick={onEdit} testId={`button-edit-proposal-${proposal.id}`}><Pencil size={13}/>Cập nhật đề xuất</ActionButton>}
      {editable && proposal.status !== "submitted" && <ActionButton onClick={() => onResubmit(proposal)} testId={`button-resubmit-proposal-${proposal.id}`}>Gửi lại để rà soát<ArrowRight size={13}/></ActionButton>}
       {admin && proposal.status === "submitted" && <><ActionButton kind="secondary" onClick={() => onReview(proposal, "needs_information")} testId={`button-request-information-${proposal.id}`}>Yêu cầu bổ sung</ActionButton><ActionButton onClick={() => onReview(proposal, "approved")} disabled={!allModelsReviewed || !hasApprovedModel} testId={`button-approve-proposal-${proposal.id}`}><Check size={13}/>{allModelsReviewed ? "Duyệt địa điểm" : "Duyệt sau khi rà soát"}</ActionButton><ActionButton kind="secondary" onClick={() => onReview(proposal, "rejected")} testId={`button-reject-proposal-${proposal.id}`}>Từ chối</ActionButton></>}
    </div>}
    <section className="mt-5 border-t border-[#e5ede9] pt-4" data-testid={`proposal-history-${proposal.id}`}><div className="mb-3 flex items-center gap-2"><History size={13} className="text-[#668f7e]"/><h3 className="text-[11px] font-bold text-[#49645a]">Lịch sử thay đổi</h3><span className="ml-auto font-mono text-[9px] text-[#87968e]">{proposal.history.length} sự kiện</span></div>{proposal.history.length ? <ol className="space-y-3">{proposal.history.slice().reverse().map(event => <li key={event.id} className="flex gap-2.5" data-testid={`proposal-history-event-${event.id}`}><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#70a58e]"/><div className="min-w-0 flex-1"><div className="flex flex-wrap items-baseline justify-between gap-x-2"><b className="text-[10px] text-[#4e685e]">{event.action.replaceAll("_", " ")}</b><time className="text-[9px] text-[#98a59e]">{compactTime(event.createdAt)}</time></div><p className="mt-0.5 text-[9px] text-[#829189]">{event.actorName || "Hệ thống"}</p>{(event.afterData || event.beforeData) && <details className="mt-1"><summary className="cursor-pointer text-[9px] text-[#719283]">Xem dữ liệu thay đổi</summary><pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-md bg-[#f5f8f5] p-2 font-mono text-[8px] leading-4 text-[#73847b]">{JSON.stringify(event.afterData ?? event.beforeData, null, 2)}</pre></details>}</div></li>)}</ol> : <p className="text-[10px] text-[#87968e]">Chưa có lịch sử thay đổi được ghi nhận.</p>}</section>
  </article>;
}

function DetailCell({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  return <div className={`rounded-lg border border-[#e5ede8] bg-white px-3 py-2.5 ${wide ? "col-span-2" : ""}`}><span className="block font-mono text-[8px] font-bold tracking-[.08em] text-[#91a097]">{label}</span><span className="mt-1 block break-words text-[10px] leading-4 text-[#4c675d]" data-testid={`detail-${label.toLowerCase().replaceAll(" ", "-")}`}>{value}</span></div>;
}
