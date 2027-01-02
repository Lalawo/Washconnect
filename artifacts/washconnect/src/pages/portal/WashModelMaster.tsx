import { BAY_TYPES } from "@/lib/washCatalog";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useParams, useSearch } from "wouter";
import {
  getGetPlatformWashModelsQueryKey,
  getListStandardServiceCatalogItemsQueryKey,
  getListPartnerWashModelPermissionsQueryKey,
  getListPartnersQueryKey,
  getListMasterCatalogItemsQueryKey,
  useApprovePlatformWashModel,
  useCreatePlatformWashModel,
  useCreatePartnerWashModelPermission,
  useDeletePlatformWashModel,
  useGetPlatformWashModels,
  useListPartnerWashModelPermissions,
  useListPartners,
  useListStandardServiceCatalogItems,
  useListMasterCatalogItems,
  useUpdatePlatformWashModel,
  useUpdatePlatformWashModelConfiguration,
  useUpdatePartnerWashModelPermission,
  type PartnerWashModelPermission,
  type PlatformWashModelConfiguration,
  type PlatformWashModelConfigurationInput,
  type PlatformWashModelUpdate,
  type ServiceCatalogItem,
} from "@workspace/api-client-react";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Camera,
  CarFront,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  CreditCard,
  Droplets,
  FileCheck2,
  Gauge,
  LockKeyhole,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { Dialog, Feedback, Module, PageHeading, Panel, QueryState, errorText, useSchemaReadinessRefresh } from "@/components/portal/PortalPrimitives";

type ModelCode = string;
type ConfigurationKey =
  | "vehicleTypes"
  | "equipmentRequirements"
  | "bayRequirements"
  | "serviceCompatibilities"
  | "pricingRules"
  | "workflowTemplates"
  | "qcTemplates";
type SectionKey = "profile" | ConfigurationKey;
type ModelStatus = "active" | "suspended";
type VehicleCode = string;
type OperationMode = PlatformWashModelConfiguration["operationMode"];
const operationModeNames: Record<OperationMode, string> = { staffed: "Nhân viên rửa", self_service: "Khách tự rửa", automatic: "Máy tự động" };
type BayType = string;
type CalculationMethod = "per_wash" | "per_minute" | "per_program" | "per_vehicle";
type RequirementEntry = { key: string; value: string };
type VehicleDraft = { vehicleTypeCode: VehicleCode | ""; isSupported: boolean; requirements: RequirementEntry[]; status: ModelStatus };
type EquipmentDraft = { equipmentCode: string; equipmentName: string; required: boolean; minimumQuantity: number | ""; notes: string; status: ModelStatus };
type BayDraft = { bayType: BayType | ""; minimumCount: number | ""; required: boolean; notes: string; status: ModelStatus };
type CompatibilityDraft = { serviceId: string; vehicleTypeCode: VehicleCode | ""; notes: string; status: ModelStatus };
type PricingDraft = { ruleCode: string; ruleName: string; calculationMethod: CalculationMethod | ""; vehicleTypeCode: VehicleCode | ""; serviceId: string; minimumPrice: number | ""; notes: string; status: ModelStatus };
type WorkflowDraft = { stepCode: string; stepName: string; sequence: number | ""; required: boolean; durationMinutes: number | ""; instructions: string; status: ModelStatus };
type QcDraft = { checkCode: string; checkName: string; stage: string; sequence: number | ""; required: boolean; acceptanceCriteria: string; status: ModelStatus };
type ModelEditorData = {
  vehicleTypes: VehicleDraft[];
  equipmentRequirements: EquipmentDraft[];
  bayRequirements: BayDraft[];
  serviceCompatibilities: CompatibilityDraft[];
  pricingRules: PricingDraft[];
  workflowTemplates: WorkflowDraft[];
  qcTemplates: QcDraft[];
};
type EditorKey = keyof ModelEditorData;
const ARRAY_SECTIONS: { id: ConfigurationKey; label: string; subtitle: string; icon: typeof CarFront }[] = [
  { id: "vehicleTypes", label: "Phương tiện", subtitle: "Loại xe được hỗ trợ và điều kiện tiếp nhận.", icon: CarFront },
  { id: "equipmentRequirements", label: "Thiết bị", subtitle: "Thiết bị bắt buộc, số lượng tối thiểu và ghi chú.", icon: Wrench },
  { id: "bayRequirements", label: "Khoang rửa", subtitle: "Loại khoang và năng lực tối thiểu cần có.", icon: SlidersHorizontal },
  { id: "serviceCompatibilities", label: "Dịch vụ tương thích", subtitle: "Chỉ những dịch vụ đã được cấu hình mới xuất hiện.", icon: Droplets },
  { id: "pricingRules", label: "Quy tắc giá", subtitle: "Phương pháp tính và mức giá tối thiểu nếu được khai báo.", icon: Gauge },
  { id: "workflowTemplates", label: "Quy trình", subtitle: "Thứ tự bước vận hành, thời lượng và hướng dẫn.", icon: ArrowRight },
  { id: "qcTemplates", label: "Kiểm soát chất lượng", subtitle: "Các điểm kiểm tra và tiêu chí đạt.", icon: FileCheck2 },
];
const calculationNames: Record<CalculationMethod, string> = {
  per_wash: "Theo lượt rửa",
  per_minute: "Theo phút",
  per_program: "Theo chương trình",
  per_vehicle: "Theo loại phương tiện",
};
const washModelQueryOptions = {
  staleTime: 60_000,
  refetchOnWindowFocus: false,
  retry: false,
} as const;

const MODEL_CONFIGURATION_SECTIONS = [
  "vehicleTypes",
  "facilityRequirements",
  "bayRequirements",
  "equipmentRequirements",
  "serviceCompatibilities",
  "programCompatibility",
  "pricingRules",
  "workflowTemplates",
  "qcTemplates",
  "integrationConfiguration",
] as const;

const MODEL_STARTER_TEMPLATES = [
  {
    id: "manual",
    mode: "MODE 01",
    tag: "Rửa thủ công",
    title: "Manual Bay",
    description: "Mẫu cơ sở cho trạm rửa thủ công, linh hoạt theo số khoang và nhóm dịch vụ.",
    lanes: "1–2 khoang · nhân viên vận hành",
    vehicles: "Xe máy · ô tô",
    payment: "Tiền mặt · QR",
    equipment: "Máy rửa áp lực · máy hút bụi · cấp thoát nước",
    duration: 30,
    pricing: "Theo lượt rửa / loại xe",
    facilityRequirements: { minimumBays: 1, minimumAreaSqm: 100, waterSupply: "Cần cấp nước ổn định", drainage: "Cần hệ thống thu gom nước thải" },
    integrationConfiguration: { anpr: { enabled: false }, machineController: { enabled: false }, payment: { suggestedMethods: ["cash", "qr"], providerSetupRequired: true } },
  },
  {
    id: "automatic",
    mode: "MODE 02",
    tag: "Rửa tự động",
    title: "Automatic In-bay",
    description: "Mẫu cho khoang rửa tự động, có thể bổ sung nhận diện xe và bộ điều khiển thiết bị.",
    lanes: "1 khoang tự động · máy điều khiển",
    vehicles: "Ô tô",
    payment: "QR · thẻ",
    equipment: "Máy rửa tự động · bộ điều khiển · cảm biến an toàn",
    duration: 12,
    pricing: "Theo chương trình rửa",
    facilityRequirements: { minimumBays: 1, minimumAreaSqm: 200, powerSupply: "Cần xác nhận theo máy", waterSupply: "Cần cấp nước ổn định", safetyClearance: "Theo thông số nhà sản xuất" },
    integrationConfiguration: { anpr: { enabled: false, optional: true }, machineController: { enabled: false, setupRequired: true }, payment: { suggestedMethods: ["qr", "card"], providerSetupRequired: true } },
  },
  {
    id: "self-service",
    mode: "MODE 03",
    tag: "Tự phục vụ",
    title: "Self-service Bays",
    description: "Mẫu cho khách tự thao tác tại khoang; cần xác định rõ thời lượng, hướng dẫn và giám sát an toàn.",
    lanes: "2–4 khoang · khách tự thao tác",
    vehicles: "Xe máy · ô tô",
    payment: "QR trả trước",
    equipment: "Vòi phun · bộ định thời · nút dừng khẩn",
    duration: 15,
    pricing: "Theo phút / chương trình",
    facilityRequirements: { minimumBays: 2, minimumAreaSqm: 180, waterSupply: "Cần cấp nước ổn định", drainage: "Cần hệ thống thu gom nước thải", customerSafetySigns: true },
    integrationConfiguration: { anpr: { enabled: false }, machineController: { enabled: false, setupRequired: true }, payment: { suggestedMethods: ["qr"], providerSetupRequired: true } },
  },
  {
    id: "hybrid",
    mode: "MODE 04",
    tag: "Mô hình kết hợp",
    title: "Hybrid Multi-bay",
    description: "Mẫu nhiều khoang kết hợp rửa thủ công và tự động, phù hợp khi cần mở rộng theo từng giai đoạn.",
    lanes: "2–4 khoang · nhiều quy trình",
    vehicles: "Xe máy · ô tô",
    payment: "Tiền mặt · QR · thẻ",
    equipment: "Thiết bị thủ công và tự động theo từng khoang",
    duration: 25,
    pricing: "Theo lượt / chương trình",
    facilityRequirements: { minimumBays: 2, minimumAreaSqm: 250, waterSupply: "Cần cấp nước ổn định", drainage: "Tách khu vực thiết bị và lưu thông xe", expansionReady: true },
    integrationConfiguration: { anpr: { enabled: false, optional: true }, machineController: { enabled: false, setupRequired: true }, payment: { suggestedMethods: ["cash", "qr", "card"], providerSetupRequired: true } },
  },
] as const;

const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";
const statusName = (status: string) => ({
  draft: "Bản nháp",
  active: "Đang hoạt động",
  inactive: "Tạm ngưng",
  retired: "Ngừng vĩnh viễn",
  suspended: "Tạm ngưng",
}[status] ?? status);
const statusClass = (status: string) => status === "active"
  ? "border-[#cce5d6] bg-[#edf7ef] text-[#36795e]"
  : status === "draft"
    ? "border-[#eadfbe] bg-[#faf6e9] text-[#857247]"
    : "border-[#eadad4] bg-[#fbf1ed] text-[#9b6252]";

function ModelShell({ children }: { children: React.ReactNode }) {
  return <div className="wc-model-master"><Module>{children}</Module></div>;
}

function ModelLoading({ label = "Đang tải dữ liệu mô hình" }: { label?: string }) {
  return <div className="space-y-3 p-5" aria-label={label}>
    <div className="h-24 animate-pulse rounded-xl bg-[#e8f0ea]" />
    <div className="h-12 animate-pulse rounded-lg bg-[#edf3ee]" />
    <div className="h-52 animate-pulse rounded-xl bg-[#edf3ee]" />
  </div>;
}

function suggestModelCode(prefix: string, models: PlatformWashModelConfiguration[]) {
  const existing = new Set(models.map((model) => model.modelCode.toUpperCase()));
  let suffix = 1;
  let code = `${prefix.toUpperCase()}_${String(suffix).padStart(2, "0")}`;
  while (existing.has(code)) {
    suffix += 1;
    code = `${prefix.toUpperCase()}_${String(suffix).padStart(2, "0")}`;
  }
  return code;
}

function ModelStarterCard({ template, onChoose }: {
  template: (typeof MODEL_STARTER_TEMPLATES)[number];
  onChoose: () => void;
}) {
  return <article className="flex h-full flex-col rounded-xl border border-[#e2e9e2] bg-[#fffefa] p-4 shadow-[0_2px_10px_rgba(37,67,51,.035)] transition hover:border-[#b6d1bd] hover:shadow-[0_8px_20px_rgba(37,67,51,.08)]">
    <div className="flex items-center justify-between gap-2">
      <span className="model-kicker">{template.mode}</span>
      <span className="rounded-full bg-[#f1f2eb] px-2 py-1 text-[8px] font-semibold text-[#687c6e]">{template.tag}</span>
    </div>
    <h3 className="mt-2 text-sm font-bold text-[#294744]">{template.title}</h3>
    <p className="mt-1 min-h-9 text-[9px] leading-4 text-[#79877f]">{template.description}</p>
    <div className="mt-3 grid grid-cols-2 gap-2">
      <div className="rounded-lg border border-[#e7ece6] bg-[#fcfcf9] p-2">
        <p className="flex items-center gap-1 text-[8px] font-bold text-[#527667]"><SlidersHorizontal className="h-3 w-3" />Khoang</p>
        <p className="mt-1 text-[8px] leading-3 text-[#75837a]">{template.lanes}</p>
      </div>
      <div className="rounded-lg border border-[#e7ece6] bg-[#fcfcf9] p-2">
        <p className="flex items-center gap-1 text-[8px] font-bold text-[#527667]"><CarFront className="h-3 w-3" />Loại xe</p>
        <p className="mt-1 text-[8px] leading-3 text-[#75837a]">{template.vehicles}</p>
      </div>
    </div>
    <div className="mt-3">
      <p className="text-[9px] font-bold text-[#536d61]">THIẾT BỊ VÀ TÍCH HỢP GỢI Ý</p>
      <div className="mt-2 space-y-1.5 text-[8px] leading-3 text-[#748279]">
        <p className="flex items-start gap-1.5"><Wrench className="mt-0.5 h-3 w-3 shrink-0 text-[#789786]" />{template.equipment}</p>
        <p className="flex items-start gap-1.5"><CreditCard className="mt-0.5 h-3 w-3 shrink-0 text-[#789786]" />Thanh toán gợi ý: {template.payment}</p>
        <p className="flex items-start gap-1.5"><Clock3 className="mt-0.5 h-3 w-3 shrink-0 text-[#789786]" />Khoảng {template.duration} phút · {template.pricing}</p>
        <p className="flex items-start gap-1.5"><Camera className="mt-0.5 h-3 w-3 shrink-0 text-[#789786]" />ANPR / bộ điều khiển chỉ là gợi ý; cần cấu hình và kiểm thử riêng.</p>
      </div>
    </div>
    <p className="mt-3 rounded-lg bg-[#faf4e7] px-2.5 py-2 text-[8px] leading-4 text-[#816d42]">Mẫu sẽ tạo bản nháp với thông tin khởi tạo. Rà soát mặt bằng, thiết bị, giá và tích hợp trước khi phê duyệt.</p>
    <button type="button" onClick={onChoose} className="mt-auto flex min-h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#28766b] px-3 py-2 text-[9px] font-bold text-white transition hover:bg-[#1f635a]" data-testid={`button-use-model-template-${template.id}`}>Tạo model theo mẫu này <ArrowRight className="h-3 w-3" /></button>
  </article>;
}

export function WashModelListPage() {
  const client = useQueryClient();
  const query = useGetPlatformWashModels({ query: { queryKey: getGetPlatformWashModelsQueryKey(), ...washModelQueryOptions } });
  const schemaRetry = useSchemaReadinessRefresh([
    { error: query.error, isFetching: query.isFetching, retry: async () => { await query.refetch(); } },
  ], () => {
    void client.invalidateQueries({ queryKey: getGetPlatformWashModelsQueryKey() });
  });
  const createModel = useCreatePlatformWashModel();
  const [search, setSearch] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createStep, setCreateStep] = useState<"templates" | "details">("templates");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [newModel, setNewModel] = useState({
    modelCode: "",
    modelName: "",
    category: "Rửa xe",
    description: "",
    operatingMethod: "",
    operationMode: "staffed" as OperationMode,
    parentModelCode: "",
    estimatedDurationMinutes: "",
    pricingMethod: "",
    cloneFromModelCode: "",
  });
  const [createFeedback, setCreateFeedback] = useState("");
  const [createError, setCreateError] = useState(false);
  const [createdModelCode, setCreatedModelCode] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const models = query.data ?? [];
  const selectedTemplate = MODEL_STARTER_TEMPLATES.find((template) => template.id === selectedTemplateId);
  const visible = useMemo(() => models
    .filter((model) => (statusFilter === "all" ||
      (statusFilter === "paused" ? ["inactive", "retired", "suspended"].includes(model.status) : model.status === statusFilter)) &&
      `${model.modelName} ${model.modelCode} ${model.category} ${model.description}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.modelCode.localeCompare(b.modelCode)), [models, search, statusFilter]);
  const activeCount = models.filter((item) => item.status === "active").length;
  const draftCount = models.filter((item) => item.status === "draft").length;
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreateFeedback("");
    setCreatedModelCode("");
    const modelCode = newModel.modelCode.trim().toUpperCase();
    createModel.mutate({
      data: {
        modelCode,
        modelName: newModel.modelName.trim(),
        category: newModel.category.trim(),
        description: newModel.description.trim(),
        operatingMethod: newModel.operatingMethod.trim() || undefined,
        operationMode: newModel.operationMode,
        parentModelCode: newModel.parentModelCode || null,
        estimatedDurationMinutes: newModel.estimatedDurationMinutes ? Number(newModel.estimatedDurationMinutes) : null,
        pricingMethod: newModel.pricingMethod.trim() || undefined,
        cloneFromModelCode: newModel.cloneFromModelCode || undefined,
        configurationSections: selectedTemplate ? [...MODEL_CONFIGURATION_SECTIONS] : undefined,
        facilityRequirements: selectedTemplate?.facilityRequirements,
        integrationConfiguration: selectedTemplate?.integrationConfiguration,
        programCodes: selectedTemplate ? [] : undefined,
      },
    }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetPlatformWashModelsQueryKey() });
        setCreateFeedback(`Đã tạo bản nháp ${modelCode}. Hoàn tất cấu hình rồi phê duyệt để sử dụng.`);
        setCreatedModelCode(modelCode);
        setCreateError(false);
        setShowCreateForm(false);
        setCreateStep("templates");
        setSelectedTemplateId("");
        setNewModel({ modelCode: "", modelName: "", category: "Rửa xe", description: "", operatingMethod: "", operationMode: "staffed", parentModelCode: "", estimatedDurationMinutes: "", pricingMethod: "", cloneFromModelCode: "" });
      },
      onError: (error) => {
        setCreateFeedback(`Không thể tạo mô hình. ${errorText(error)}`);
        setCreateError(true);
      },
    });
  };
  const openCreateDialog = () => {
    setShowCreateForm(true);
    setCreateStep("templates");
    setSelectedTemplateId("");
    setNewModel({ modelCode: "", modelName: "", category: "Rửa xe", description: "", operatingMethod: "", operationMode: "staffed", parentModelCode: "", estimatedDurationMinutes: "", pricingMethod: "", cloneFromModelCode: "" });
    setCreateFeedback("");
    setCreateError(false);
    setCreatedModelCode("");
  };
  const chooseTemplate = (template: (typeof MODEL_STARTER_TEMPLATES)[number]) => {
    const codePrefix = template.id === "self-service" ? "SELF" : template.id.toUpperCase();
    setSelectedTemplateId(template.id);
    setNewModel({
      modelCode: suggestModelCode(codePrefix, models),
      modelName: template.title,
      category: template.tag,
      description: template.description,
      operatingMethod: template.lanes,
      operationMode: template.id === "self-service" ? "self_service" : template.id === "automatic" ? "automatic" : "staffed",
      parentModelCode: "",
      estimatedDurationMinutes: String(template.duration),
      pricingMethod: template.pricing,
      cloneFromModelCode: "",
    });
    setCreateStep("details");
  };
  const chooseBlankModel = () => {
    setSelectedTemplateId("");
    setNewModel({ modelCode: "", modelName: "", category: "Rửa xe", description: "", operatingMethod: "", operationMode: "staffed", parentModelCode: "", estimatedDurationMinutes: "", pricingMethod: "", cloneFromModelCode: "" });
    setCreateStep("details");
  };

  return <ModelShell>
    <div className="model-hero mb-4 flex flex-col justify-between gap-5 p-5 sm:flex-row sm:items-end sm:p-7">
      <div className="relative z-[1] max-w-3xl">
        <p className="model-kicker">Super Admin / Master service</p>
        <h1 className="mt-2 text-2xl font-bold tracking-[-.045em] text-[#1d3939] sm:text-3xl">Wash Model</h1>
        <p className="mt-2 max-w-2xl text-xs leading-5 text-[#6a8179]">Xem thông tin mô hình, cấu hình phương tiện–khoang–quy trình và quản lý trạng thái sử dụng. Chỉ model đã phê duyệt mới được cấp cho đối tác hoặc Site.</p>
      </div>
      <div className="relative z-[1] flex flex-wrap gap-2">
        <button type="button" onClick={openCreateDialog} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#246f64] px-4 text-[11px] font-bold text-white shadow-sm hover:bg-[#1c5e56]" data-testid="button-create-platform-model">
          <Plus className="h-4 w-4" /> Tạo model mới
        </button>
        <Link href="/configuration/wash-models/permissions" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#cbded2] bg-white/90 px-3 text-[11px] font-bold text-[#3b7165] hover:bg-white" data-testid="link-partner-model-permissions">
          <LockKeyhole className="h-3.5 w-3.5" /> Quyền đối tác
        </Link>
      </div>
    </div>

    {createFeedback && <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <Feedback message={createFeedback} error={createError} />
      {createdModelCode && !createError && <Link href={`/configuration/wash-models/${createdModelCode}`} className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg border border-[#cfe2d5] bg-white px-3 text-[10px] font-bold text-[#347c6d] hover:bg-[#edf6ef]" data-testid="link-open-new-model">Mở model vừa tạo <ChevronRight className="h-3.5 w-3.5" /></Link>}
    </div>}

    {query.isLoading ? <Panel><ModelLoading /></Panel>
      : <>
          {query.isError && <div className="mb-4 flex flex-col gap-2 rounded-lg bg-[#fff9e9] px-4 py-3 text-[#765f2d]" role="status" data-testid="wash-model-data-notice">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold"><CircleAlert className="h-4 w-4 shrink-0" />Chưa tải được dữ liệu Wash Model</div>
              <button type="button" onClick={() => { schemaRetry.restartPolling(); void query.refetch(); }} className="rounded-md bg-white/80 px-3 py-1.5 text-[10px] font-bold text-[#765f2d] hover:bg-white" data-testid="button-retry-wash-models">Thử tải lại</button>
            </div>
            <p className="text-[10px] leading-4">{errorText(query.error)}</p>
            {schemaRetry.isPolling && <p className="text-[9px] leading-4">Hệ thống đang tự kiểm tra lại; còn {schemaRetry.attemptsRemaining} lần.</p>}
          </div>}
          <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <Summary label="Tổng model" value={`${models.length}`} detail="Master model trên toàn nền tảng" icon={Droplets} />
            <Summary label="Đang hoạt động" value={`${activeCount}`} detail="Sẵn sàng cấp theo quyền" icon={BadgeCheck} />
            <Summary label="Bản nháp" value={`${draftCount}`} detail="Cần hoàn tất và phê duyệt" icon={ShieldCheck} />
            <Summary label="Chưa cấu hình đủ" value={`${models.filter((model) => completeness(model) < 70).length}`} detail="Cần rà soát trước khi đưa vào dùng" icon={CircleAlert} />
          </div>

          <Panel className="mb-4 overflow-hidden">
            <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div><h2 className="text-sm font-bold text-[#34504a]">Danh mục Wash Model</h2><p className="mt-1 text-[10px] text-[#84938b]">{visible.length} model phù hợp · chọn thẻ để mở toàn bộ hồ sơ</p></div>
              <label className="relative block w-full sm:max-w-xs">
                <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8ba097]" />
                <input value={search} onChange={(event) => setSearch(event.target.value)} className="model-data-input pl-9" placeholder="Tìm tên, mã hoặc nhóm model" aria-label="Tìm mô hình" data-testid="input-search-platform-models" />
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-[#edf1ec] px-4 py-3" role="group" aria-label="Lọc trạng thái model">
              {[["all", "Tất cả"], ["active", "Hoạt động"], ["draft", "Bản nháp"], ["paused", "Ngừng / tạm dừng"]].map(([value, label]) =>
                <button key={value} type="button" onClick={() => setStatusFilter(value)} aria-pressed={statusFilter === value} className={`rounded-full border px-2.5 py-1.5 text-[9px] font-bold transition ${statusFilter === value ? "border-[#9fc5b1] bg-[#eaf5ed] text-[#286958]" : "border-[#e5ece7] bg-white text-[#7a8b82] hover:bg-[#f5f8f4]"}`} data-testid={`filter-wash-model-${value}`}>{label}</button>)}
            </div>
          </Panel>
          <div className="grid gap-3 lg:grid-cols-2">
            {visible.map((model, index) => <ModelCard key={model.modelCode} model={model} index={index} />)}
            {!visible.length && <div className="col-span-full rounded-xl border border-dashed border-[#d8e5dc] bg-white px-4 py-12 text-center">
              <Droplets className="mx-auto h-6 w-6 text-[#8aa99a]" /><p className="mt-3 text-sm font-semibold text-[#526d64]">{models.length ? "Không tìm thấy model" : "Chưa có Wash Model"}</p><p className="mt-1 text-xs text-[#8b9992]">{models.length ? "Thử từ khóa hoặc trạng thái khác." : "Tạo model đầu tiên để bắt đầu cấu hình dịch vụ rửa."}</p>
              {!models.length && <button type="button" onClick={openCreateDialog} className="mt-4 rounded-lg bg-[#246f64] px-3 py-2 text-[10px] font-bold text-white">Tạo model đầu tiên</button>}
            </div>}
          </div>
          <p className="mt-3 flex items-start gap-2 rounded-lg border border-[#dde8df] bg-[#f7faf6] px-3 py-2.5 text-[10px] leading-5 text-[#75867d]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#548978]" />
            Model đã liên kết site, quyền đối tác, đề xuất hoặc giao dịch không thể xóa; tạm ngưng hoặc ngừng vĩnh viễn để giữ lịch sử.
          </p>
        </>}

    {showCreateForm && <Dialog title={createStep === "templates" ? "Chọn mẫu Wash Model" : "Thông tin bản nháp Wash Model"} size="wide" onClose={() => setShowCreateForm(false)}>
      {createStep === "templates" ? <div className="space-y-4">
        <div className="rounded-xl border border-[#dce9df] bg-[#f6faf5] p-3">
          <p className="model-kicker">Chọn cấu hình khởi tạo</p>
          <p className="mt-1 text-[10px] leading-4 text-[#6c8077]">Các thẻ là mẫu gợi ý. Chọn một mẫu để điền trước thông tin; bạn vẫn rà soát và chỉnh sửa trước khi lưu bản nháp.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {MODEL_STARTER_TEMPLATES.map((template) => <ModelStarterCard key={template.id} template={template} onChoose={() => chooseTemplate(template)} />)}
        </div>
        <div className="flex flex-col justify-between gap-2 border-t border-[#e8efea] pt-3 sm:flex-row sm:items-center">
          <p className="text-[9px] leading-4 text-[#829087]">Nếu đã có Wash Model tương tự, bạn có thể sao chép cấu hình ở bước tiếp theo.</p>
          <button type="button" onClick={chooseBlankModel} className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-[#d3e2d6] bg-white px-3 text-[9px] font-bold text-[#4d7365] hover:bg-[#f5f8f4]" data-testid="button-start-blank-model">Bắt đầu từ model trống <ArrowRight className="h-3 w-3" /></button>
        </div>
      </div> : <form onSubmit={create} className="space-y-4" data-testid="form-create-platform-model">
        <button type="button" onClick={() => setCreateStep("templates")} className="inline-flex items-center gap-1.5 text-[9px] font-bold text-[#4c796b] hover:text-[#285d52]"><ArrowLeft className="h-3 w-3" />Chọn mẫu khác</button>
        {selectedTemplate && <div className="rounded-xl border border-[#dce9df] bg-[#f6faf5] p-3">
          <div className="flex items-center justify-between gap-2"><p className="model-kicker">{selectedTemplate.mode} · {selectedTemplate.tag}</p><span className="text-[8px] font-semibold text-[#6e8376]">{selectedTemplate.lanes}</span></div>
          <p className="mt-1 text-[10px] leading-4 text-[#6c8077]">Thông tin cơ sở, cấu hình yêu cầu và gợi ý tích hợp sẽ được đưa vào hồ sơ model. ANPR, thiết bị và thanh toán vẫn cần cấu hình thực tế riêng.</p>
        </div>}
        <div className="rounded-xl border border-[#dce9df] bg-white p-3">
          <p className="model-kicker">Thông tin master</p>
          <p className="mt-1 text-[10px] leading-4 text-[#829087]">Lưu bản nháp trước; sau đó cấu hình đầy đủ dịch vụ, loại xe, khoang, thiết bị, quy trình và QC trong hồ sơ.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mã model"><input required minLength={2} pattern="[A-Za-z0-9][A-Za-z0-9_-]*" maxLength={50} className="model-data-input font-mono uppercase" value={newModel.modelCode} onChange={(event) => setNewModel({ ...newModel, modelCode: event.target.value.toUpperCase() })} placeholder="DETAILING_01" data-testid="input-new-model-code" /></Field>
          <Field label="Tên model"><input required minLength={2} maxLength={200} className="model-data-input" value={newModel.modelName} onChange={(event) => setNewModel({ ...newModel, modelName: event.target.value })} placeholder="Chăm sóc xe chuyên sâu" data-testid="input-new-model-name" /></Field>
          <Field label="Nhóm model"><input required minLength={2} maxLength={80} className="model-data-input" value={newModel.category} onChange={(event) => setNewModel({ ...newModel, category: event.target.value })} placeholder="Rửa xe, detailing…" data-testid="input-new-model-category" /></Field>
          <Field label="Cách vận hành"><select className="model-data-input" value={newModel.operationMode} onChange={(event) => setNewModel({ ...newModel, operationMode: event.target.value as OperationMode })} data-testid="select-new-model-mode"><option value="staffed">Nhân viên rửa</option><option value="self_service">Khách tự rửa</option><option value="automatic">Máy tự động</option></select></Field>
          <Field label="Thuộc nhóm"><select className="model-data-input" value={newModel.parentModelCode} onChange={(event) => setNewModel({ ...newModel, parentModelCode: event.target.value })} data-testid="select-new-model-parent"><option value="">Không thuộc nhóm</option>{models.filter((model) => !model.isSelectable && model.status !== "retired").map((model) => <option key={model.modelCode} value={model.modelCode}>{model.modelName} · {model.modelCode}</option>)}</select></Field>
          <Field label="Sao chép cấu hình từ model"><select className="model-data-input" value={newModel.cloneFromModelCode} onChange={(event) => setNewModel({ ...newModel, cloneFromModelCode: event.target.value })} data-testid="select-clone-model"><option value="">Không sao chép model khác</option>{models.filter((model) => model.status !== "retired").map((model) => <option key={model.modelCode} value={model.modelCode}>{model.modelName} · {model.modelCode}</option>)}</select></Field>
          <Field label="Mô tả" className="sm:col-span-2"><textarea rows={2} maxLength={2000} className="model-data-input" value={newModel.description} onChange={(event) => setNewModel({ ...newModel, description: event.target.value })} placeholder="Mục tiêu vận hành và phạm vi áp dụng" data-testid="input-new-model-description" /></Field>
          <Field label="Phương pháp vận hành" className="sm:col-span-2"><textarea rows={3} maxLength={2000} className="model-data-input" value={newModel.operatingMethod} onChange={(event) => setNewModel({ ...newModel, operatingMethod: event.target.value })} placeholder="Các đặc điểm vận hành chính; có thể hoàn thiện trong hồ sơ model" data-testid="input-new-model-operation" /></Field>
          <Field label="Thời lượng dự kiến (phút)"><input type="number" min={1} max={1440} step={1} className="model-data-input" value={newModel.estimatedDurationMinutes} onChange={(event) => setNewModel({ ...newModel, estimatedDurationMinutes: event.target.value })} placeholder="Ví dụ: 45" data-testid="input-new-model-duration" /></Field>
          <Field label="Phương pháp định giá"><input maxLength={500} className="model-data-input" value={newModel.pricingMethod} onChange={(event) => setNewModel({ ...newModel, pricingMethod: event.target.value })} placeholder="Theo lượt, thời lượng hoặc gói" data-testid="input-new-model-pricing" /></Field>
        </div>
        {createFeedback && <Feedback message={createFeedback} error={createError} />}
        <div className="flex justify-end gap-2 border-t border-[#e8efea] pt-3">
          <button type="button" onClick={() => setShowCreateForm(false)} className="rounded-lg border border-[#dce6de] px-3.5 py-2 text-[10px] font-bold text-[#657c71]">Hủy</button>
          <button type="submit" disabled={createModel.isPending} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[#246f64] px-4 text-[10px] font-bold text-white disabled:opacity-60" data-testid="button-submit-create-model">{createModel.isPending ? "Đang tạo…" : "Tạo bản nháp"}</button>
        </div>
      </form>}
    </Dialog>}
  </ModelShell>;
}

function ModelCard({ model, index }: { model: PlatformWashModelConfiguration; index: number }) {
  const progress = completeness(model);
  const configuredCount = model.configurationSections.filter((id) => {
    if (id === "facilityRequirements") return Object.keys(model.facilityRequirements).length > 0;
    if (id === "programCompatibility") return model.programCodes.length > 0;
    if (id === "integrationConfiguration") return Object.keys(model.integrationConfiguration).length > 0;
    const section = ARRAY_SECTIONS.find((item) => item.id === id);
    return section ? model[section.id].length > 0 : false;
  }).length;
  const vehicles = model.vehicleTypes.filter((item) => item.isSupported && item.status === "active").map((item) => item.vehicleTypeName || item.vehicleTypeCode);
  const bayTypes = model.bayRequirements.filter((item) => item.status === "active").map((item) => item.bayType).slice(0, 3);
  const equipment = model.equipmentRequirements.filter((item) => item.status === "active").map((item) => item.equipmentName).slice(0, 3);
  const operations = [
    { label: "Khoang rửa", icon: SlidersHorizontal, value: bayTypes.join(", ") || "Chưa cấu hình khoang" },
    { label: "Thiết bị", icon: Wrench, value: equipment.join(", ") || "Chưa khai báo thiết bị" },
    { label: "Dịch vụ & giá", icon: Droplets, value: `${model.serviceCompatibilities.filter((item) => item.status === "active").length} dịch vụ · ${model.pricingRules.filter((item) => item.status === "active").length} quy tắc giá` },
    { label: "Quy trình & QC", icon: FileCheck2, value: `${model.workflowTemplates.filter((item) => item.status === "active").length} bước · ${model.qcTemplates.filter((item) => item.status === "active").length} tiêu chí` },
  ];
  const extra = [
    model.programCodes.length ? `Chương trình: ${model.programCodes.join(", ")}` : "",
    Object.keys(model.integrationConfiguration).length ? `Tích hợp: ${Object.keys(model.integrationConfiguration).join(", ")}` : "",
    Object.keys(model.facilityRequirements).length ? `${Object.keys(model.facilityRequirements).length} yêu cầu cơ sở` : "",
  ].filter(Boolean).join(" · ");
  return <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-[#dce7dd] bg-[#fffefa] p-4 shadow-[0_3px_14px_rgba(35,71,56,.045)] transition hover:-translate-y-0.5 hover:border-[#b5d0bd] hover:shadow-[0_12px_26px_rgba(35,71,56,.09)] sm:p-5" data-testid={`card-platform-model-${model.modelCode}`}>
    <div className="flex items-center justify-between gap-3">
      <p className="model-kicker">MODEL {String(index + 1).padStart(2, "0")} · {model.modelCode}</p>
      <span className={`inline-flex shrink-0 rounded-full border px-2.5 py-1 text-[8px] font-bold ${statusClass(model.status)}`}>{statusName(model.status)}</span>
    </div>
    <div className="mt-2 flex items-start justify-between gap-3">
      <div><h3 className="text-sm font-bold text-[#294744]">{model.modelName || model.modelCode}</h3><p className="mt-1 text-[9px] font-medium text-[#71877c]">{model.category} · {operationModeNames[model.operationMode]}{model.isSelectable ? "" : " · nhóm, trạm không chọn trực tiếp"}{model.parentModelCode ? ` · thuộc ${model.parentModelCode}` : ""} · v{model.currentVersion}</p></div>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eaf3ea] text-[#438674]"><Droplets className="h-4 w-4" /></span>
    </div>
    <p className="mt-2 min-h-9 text-[10px] leading-4 text-[#78877f]">{model.description || "Chưa có mô tả cho mô hình này."}</p>

    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg border border-[#e6ede7] bg-[#fbfcf9] p-2.5">
        <div className="flex items-center gap-1.5 text-[9px] font-bold text-[#527667]"><ArrowRight className="h-3 w-3" />Vận hành</div>
        <p className="mt-1 line-clamp-2 text-[9px] leading-4 text-[#71827a]">{model.operatingMethod || "Chưa mô tả phương pháp"}</p>
      </div>
      <div className="rounded-lg border border-[#e6ede7] bg-[#fbfcf9] p-2.5">
        <div className="flex items-center gap-1.5 text-[9px] font-bold text-[#527667]"><CarFront className="h-3 w-3" />Phương tiện</div>
        <p className="mt-1 line-clamp-2 text-[9px] leading-4 text-[#71827a]">{vehicles.join(", ") || "Chưa khai báo"}{model.estimatedDurationMinutes ? ` · ${model.estimatedDurationMinutes} phút` : ""}</p>
      </div>
    </div>

    <div className="mt-3">
      <p className="mb-2 text-[9px] font-bold text-[#536d61]">CẤU HÌNH MODEL</p>
      <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
        {operations.map(({ label, icon: Icon, value }) => <div key={label} className="flex min-w-0 items-start gap-1.5 text-[9px] leading-4 text-[#6e8177]"><Icon className="mt-0.5 h-3 w-3 shrink-0 text-[#709785]" /><span className="min-w-0"><b className="font-semibold text-[#50675b]">{label}:</b> {value}</span></div>)}
      </div>
      {extra && <p className="mt-2 rounded-md bg-[#f4f7f1] px-2.5 py-2 text-[8px] leading-4 text-[#7a897c]">{extra}</p>}
    </div>

    <div className="mt-auto pt-4">
      <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-[#f8f6ea] px-2.5 py-2 text-[8px] leading-4 text-[#806f48]">
        <span>{model.approvalStatus === "approved" ? model.isSelectable ? "Đã phê duyệt · có thể cấp quyền" : "Đã phê duyệt · trạm chọn mô hình con" : model.approvalStatus === "returned" ? "Cần cập nhật trước khi gửi duyệt" : "Cần hoàn thiện và phê duyệt"}</span>
        <span className="shrink-0 font-bold">{configuredCount}/{model.configurationSections.length} · {progress}%</span>
      </div>
      <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-[#e8eee7]"><div className="h-full rounded-full bg-[#4c9481] transition-all" style={{ width: `${progress}%` }} /></div>
      <Link href={`/configuration/wash-models/${model.modelCode}`} className="flex min-h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#26766b] px-3 text-[10px] font-bold text-white transition hover:bg-[#1d635b]" data-testid={`link-open-model-${model.modelCode}`}>Mở hồ sơ model <ArrowRight className="h-3.5 w-3.5" /></Link>
    </div>
  </article>;
}

function Summary({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: typeof Droplets }) {
  return <div className="flex min-h-[76px] items-center gap-3 rounded-xl border border-[#e0e9e2] bg-white p-3.5">
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#edf5ed] text-[#4a8875]"><Icon className="h-4 w-4" /></span>
    <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#85948c]">{label}</p><p className="mt-0.5 text-lg font-bold leading-5 text-[#2b4844]">{value}</p><p className="mt-1 truncate text-[9px] text-[#89978f]">{detail}</p></div>
  </div>;
}
function completeness(model: PlatformWashModelConfiguration) {
  const detailFields = [model.description, model.operatingMethod, model.pricingMethod, model.category].filter((value) => Boolean(value?.trim())).length;
  const enabled = model.configurationSections;
  const populated = enabled.filter((id) => {
    if (id === "facilityRequirements") return Object.keys(model.facilityRequirements).length > 0;
    if (id === "programCompatibility") return model.programCodes.length > 0;
    if (id === "integrationConfiguration") return Object.keys(model.integrationConfiguration).length > 0;
    const section = ARRAY_SECTIONS.find((item) => item.id === id);
    return section ? model[section.id].length > 0 : false;
  }).length;
  return Math.round(((detailFields + populated) / (4 + Math.max(enabled.length, 1))) * 100);
}

function toModelEditorData(model: PlatformWashModelConfiguration): ModelEditorData {
  return {
    vehicleTypes: model.vehicleTypes.map((row) => ({
      vehicleTypeCode: row.vehicleTypeCode,
      isSupported: row.isSupported,
      requirements: Object.entries(row.requirements).map(([key, value]) => ({
        key,
        value: typeof value === "string" ? value : JSON.stringify(value) ?? "",
      })),
      status: row.status,
    })),
    equipmentRequirements: model.equipmentRequirements.map((row) => ({ ...row })),
    bayRequirements: model.bayRequirements.map((row) => ({ ...row })),
    serviceCompatibilities: model.serviceCompatibilities.map(({ serviceId, vehicleTypeCode, status, notes }) => ({ serviceId, vehicleTypeCode, status, notes })),
    pricingRules: model.pricingRules.map((row) => ({ ...row, vehicleTypeCode: row.vehicleTypeCode ?? "", serviceId: row.serviceId ?? "", minimumPrice: row.minimumPrice ?? "" })),
    workflowTemplates: model.workflowTemplates.map((row) => ({ ...row, durationMinutes: row.durationMinutes ?? "" })),
    qcTemplates: model.qcTemplates.map((row) => ({ ...row })),
  };
}

function parseRequirementValue(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function uniqueFieldError<T>(rows: T[], getValue: (row: T) => string, label: string) {
  const values = rows.map(getValue).filter(Boolean);
  return new Set(values).size !== values.length ? `Mỗi ${label} chỉ được khai báo một lần.` : "";
}

function validateEditorSection(section: ConfigurationKey, drafts: ModelEditorData, services: ServiceCatalogItem[]) {
  const activeServiceIds = new Set(services.filter((item) => item.itemType === "service" && item.status === "active").map((item) => item.id));
  const supportedVehicles = new Set(drafts.vehicleTypes.filter((row) => row.vehicleTypeCode && row.isSupported && row.status === "active").map((row) => row.vehicleTypeCode));
  const hasSupportedVehicle = (code: string) => Boolean(code && supportedVehicles.has(code as VehicleCode));
  const allText = (rows: Array<Record<string, unknown>>, fields: string[]) => rows.every((row) => fields.every((field) => typeof row[field] === "string" && String(row[field]).trim()));
  const validSequences = (rows: Array<{ sequence: number | "" }>) => rows.every((row) => Number.isInteger(row.sequence) && Number(row.sequence) >= 1);

  if (section === "vehicleTypes") {
    const rows = drafts.vehicleTypes;
    if (rows.some((row) => !row.vehicleTypeCode)) return "Chọn loại phương tiện cho từng dòng.";
    const duplicate = uniqueFieldError(rows, (row) => row.vehicleTypeCode, "loại phương tiện");
    if (duplicate) return duplicate;
    for (const row of rows) {
      const keys = row.requirements.map((item) => item.key.trim()).filter(Boolean);
      if (row.requirements.some((item) => !item.key.trim() || !item.value.trim())) return "Mỗi điều kiện phương tiện cần có khóa và giá trị, hoặc hãy xóa dòng trống.";
      if (new Set(keys).size !== keys.length) return "Khóa điều kiện phương tiện không được trùng nhau.";
    }
  }
  if (section === "equipmentRequirements") {
    const rows = drafts.equipmentRequirements;
    if (!allText(rows as Array<Record<string, unknown>>, ["equipmentCode", "equipmentName"])) return "Nhập mã và tên thiết bị cho từng dòng.";
    const duplicate = uniqueFieldError(rows, (row) => row.equipmentCode.trim(), "mã thiết bị");
    if (duplicate) return duplicate;
    if (rows.some((row) => !Number.isInteger(row.minimumQuantity) || Number(row.minimumQuantity) < 1)) return "Số lượng tối thiểu của thiết bị phải là số nguyên từ 1 trở lên.";
  }
  if (section === "bayRequirements") {
    const rows = drafts.bayRequirements;
    if (rows.some((row) => !row.bayType)) return "Chọn loại khoang rửa cho từng dòng.";
    const duplicate = uniqueFieldError(rows, (row) => row.bayType, "loại khoang");
    if (duplicate) return duplicate;
    if (rows.some((row) => !Number.isInteger(row.minimumCount) || Number(row.minimumCount) < 0)) return "Số khoang tối thiểu phải là số nguyên từ 0 trở lên.";
  }
  if (section === "serviceCompatibilities") {
    const rows = drafts.serviceCompatibilities;
    if (rows.some((row) => !activeServiceIds.has(row.serviceId))) return "Chỉ chọn dịch vụ đang hoạt động trong danh mục chuẩn.";
    if (rows.some((row) => !hasSupportedVehicle(row.vehicleTypeCode))) return "Phương tiện tương thích phải được hỗ trợ và đang hoạt động trong mô hình.";
    const duplicate = uniqueFieldError(rows, (row) => `${row.serviceId}|${row.vehicleTypeCode}`, "cặp dịch vụ và phương tiện");
    if (duplicate) return duplicate;
  }
  if (section === "pricingRules") {
    const rows = drafts.pricingRules;
    if (!allText(rows as Array<Record<string, unknown>>, ["ruleCode", "ruleName"])) return "Nhập mã và tên quy tắc giá cho từng dòng.";
    if (rows.some((row) => !row.calculationMethod)) return "Chọn phương pháp tính cho từng quy tắc giá.";
    const duplicate = uniqueFieldError(rows, (row) => row.ruleCode.trim(), "mã quy tắc giá");
    if (duplicate) return duplicate;
    if (rows.some((row) => row.minimumPrice !== "" && (!Number.isFinite(row.minimumPrice) || Number(row.minimumPrice) < 0))) return "Giá tối thiểu phải là số không âm.";
    if (rows.some((row) => row.vehicleTypeCode && !hasSupportedVehicle(row.vehicleTypeCode))) return "Quy tắc giá không thể áp dụng cho phương tiện chưa được hỗ trợ.";
    if (rows.some((row) => row.serviceId && !activeServiceIds.has(row.serviceId))) return "Quy tắc giá chỉ được tham chiếu dịch vụ đang hoạt động.";
  }
  if (section === "workflowTemplates") {
    const rows = drafts.workflowTemplates;
    if (!allText(rows as Array<Record<string, unknown>>, ["stepCode", "stepName"])) return "Nhập mã và tên bước cho từng dòng.";
    const duplicate = uniqueFieldError(rows, (row) => row.stepCode.trim(), "mã bước");
    if (duplicate) return duplicate;
    if (!validSequences(rows)) return "Thứ tự bước phải là số nguyên từ 1 trở lên.";
    if (rows.some((row) => row.durationMinutes !== "" && (!Number.isInteger(row.durationMinutes) || Number(row.durationMinutes) < 1))) return "Thời lượng cần là số nguyên từ 1 phút trở lên hoặc để trống.";
  }
  if (section === "qcTemplates") {
    const rows = drafts.qcTemplates;
    if (!allText(rows as Array<Record<string, unknown>>, ["checkCode", "checkName", "stage", "acceptanceCriteria"])) return "Nhập mã, tên, giai đoạn và tiêu chí đạt cho từng kiểm tra.";
    const duplicate = uniqueFieldError(rows, (row) => row.checkCode.trim(), "mã kiểm tra");
    if (duplicate) return duplicate;
    if (!validSequences(rows)) return "Thứ tự kiểm tra phải là số nguyên từ 1 trở lên.";
  }
  return "";
}

function buildConfigurationPayload(model: PlatformWashModelConfiguration, drafts: ModelEditorData, section: ConfigurationKey): PlatformWashModelConfigurationInput {
  const data: PlatformWashModelConfigurationInput = {
    vehicleTypes: model.vehicleTypes.map(({ vehicleTypeCode, isSupported, requirements, status }) => ({ vehicleTypeCode, isSupported, requirements, status })),
    equipmentRequirements: model.equipmentRequirements,
    bayRequirements: model.bayRequirements,
    serviceCompatibilities: model.serviceCompatibilities.map(({ serviceId, vehicleTypeCode, status, notes }) => ({ serviceId, vehicleTypeCode, status, notes })),
    pricingRules: model.pricingRules,
    workflowTemplates: model.workflowTemplates,
    qcTemplates: model.qcTemplates,
  };
  if (section === "vehicleTypes") {
    data.vehicleTypes = drafts.vehicleTypes.map((row) => ({
      vehicleTypeCode: row.vehicleTypeCode as VehicleCode,
      isSupported: row.isSupported,
      requirements: Object.fromEntries(row.requirements.map((item) => [item.key.trim(), parseRequirementValue(item.value)])),
      status: row.status,
    }));
  }
  if (section === "equipmentRequirements") {
    data.equipmentRequirements = drafts.equipmentRequirements.map((row) => ({
      equipmentCode: row.equipmentCode.trim(),
      equipmentName: row.equipmentName.trim(),
      required: row.required,
      minimumQuantity: Number(row.minimumQuantity),
      notes: row.notes.trim(),
      status: row.status,
    }));
  }
  if (section === "bayRequirements") {
    data.bayRequirements = drafts.bayRequirements.map((row) => ({
      bayType: row.bayType as BayType,
      minimumCount: Number(row.minimumCount),
      required: row.required,
      notes: row.notes.trim(),
      status: row.status,
    }));
  }
  if (section === "serviceCompatibilities") {
    data.serviceCompatibilities = drafts.serviceCompatibilities.map((row) => ({
      serviceId: row.serviceId,
      vehicleTypeCode: row.vehicleTypeCode as VehicleCode,
      status: row.status,
      notes: row.notes.trim(),
    }));
  }
  if (section === "pricingRules") {
    data.pricingRules = drafts.pricingRules.map((row) => ({
      ruleCode: row.ruleCode.trim(),
      ruleName: row.ruleName.trim(),
      calculationMethod: row.calculationMethod as CalculationMethod,
      vehicleTypeCode: row.vehicleTypeCode ? row.vehicleTypeCode as VehicleCode : null,
      serviceId: row.serviceId || null,
      minimumPrice: row.minimumPrice === "" ? null : Number(row.minimumPrice),
      notes: row.notes.trim(),
      status: row.status,
    }));
  }
  if (section === "workflowTemplates") {
    data.workflowTemplates = drafts.workflowTemplates.map((row) => ({
      stepCode: row.stepCode.trim(),
      stepName: row.stepName.trim(),
      sequence: Number(row.sequence),
      required: row.required,
      durationMinutes: row.durationMinutes === "" ? null : Number(row.durationMinutes),
      instructions: row.instructions.trim(),
      status: row.status,
    }));
  }
  if (section === "qcTemplates") {
    data.qcTemplates = drafts.qcTemplates.map((row) => ({
      checkCode: row.checkCode.trim(),
      checkName: row.checkName.trim(),
      stage: row.stage.trim(),
      sequence: Number(row.sequence),
      required: row.required,
      acceptanceCriteria: row.acceptanceCriteria.trim(),
      status: row.status,
    }));
  }
  return data;
}

export function WashModelsRoute() {
  const params = useParams<{ view: string }>();
  const view = params.view ?? "";
  if (view === "permissions") return <PartnerModelPermissionsPage />;
  if (view === "categories" || view === "service-mapping" || view === "workflow" || view === "requirements") {
    return <WashModelListPage />;
  }
  return <WashModelProfilePage modelCode={view} />;
}

function WashModelProfilePage({ modelCode }: { modelCode: string }) {
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const search = useSearch();
  const requestedSection = new URLSearchParams(search).get("section");
  const query = useGetPlatformWashModels({ query: { queryKey: getGetPlatformWashModelsQueryKey(), ...washModelQueryOptions } });
  const servicesQuery = useListStandardServiceCatalogItems({
    query: { queryKey: getListStandardServiceCatalogItemsQueryKey(), ...washModelQueryOptions },
  });
  const vehicleTypesQuery = useListMasterCatalogItems("vehicle-types", {
    query: { queryKey: getListMasterCatalogItemsQueryKey("vehicle-types"), ...washModelQueryOptions },
  });
  const schemaRetry = useSchemaReadinessRefresh([
    { error: query.error, isFetching: query.isFetching, retry: async () => { await query.refetch(); } },
    { error: servicesQuery.error, isFetching: servicesQuery.isFetching, retry: async () => { await servicesQuery.refetch(); } },
    { error: vehicleTypesQuery.error, isFetching: vehicleTypesQuery.isFetching, retry: async () => { await vehicleTypesQuery.refetch(); } },
  ], () => {
    void Promise.all([
      client.invalidateQueries({ queryKey: getGetPlatformWashModelsQueryKey() }),
      client.invalidateQueries({ queryKey: getListStandardServiceCatalogItemsQueryKey() }),
      client.invalidateQueries({ queryKey: getListMasterCatalogItemsQueryKey("vehicle-types") }),
    ]);
  });
  const profileUpdate = useUpdatePlatformWashModel();
  const configurationUpdate = useUpdatePlatformWashModelConfiguration();
  const approveModel = useApprovePlatformWashModel();
  const deleteModel = useDeletePlatformWashModel();
  const [section, setSection] = useState<SectionKey>(requestedSection === "pricingRules" ? "pricingRules" : "profile");
  const [profile, setProfile] = useState<PlatformWashModelUpdate | null>(null);
  const [drafts, setDrafts] = useState<ModelEditorData | null>(null);
  const [facilityRequirementsText, setFacilityRequirementsText] = useState("{}");
  const [integrationConfigurationText, setIntegrationConfigurationText] = useState("{}");
  const [programCodesText, setProgramCodesText] = useState("");
  const [changeNote, setChangeNote] = useState("");
  const [feedback, setFeedback] = useState("");
  const [feedbackError, setFeedbackError] = useState(false);
  const model = query.data?.find((item) => item.modelCode.toLowerCase() === modelCode.toLowerCase());

  useEffect(() => {
    if (!model) return;
    setProfile({
      modelName: model.modelName,
      description: model.description,
      operatingMethod: model.operatingMethod,
      operationMode: model.operationMode,
      parentModelCode: model.parentModelCode,
      isSelectable: model.isSelectable,
      pricingMethod: model.pricingMethod,
      category: model.category,
      icon: model.icon,
      estimatedDurationMinutes: model.estimatedDurationMinutes,
      configurationSections: model.configurationSections,
      facilityRequirements: model.facilityRequirements,
      programCodes: model.programCodes,
      integrationConfiguration: model.integrationConfiguration,
      effectiveFrom: model.effectiveFrom,
      effectiveTo: model.effectiveTo,
      status: model.status,
    });
    setFacilityRequirementsText(JSON.stringify(model.facilityRequirements, null, 2));
    setIntegrationConfigurationText(JSON.stringify(model.integrationConfiguration, null, 2));
    setProgramCodesText(model.programCodes.join(", "));
    setChangeNote("");
    setDrafts(toModelEditorData(model));
  }, [model]);

  if (query.isLoading) return <ModelShell><Panel><ModelLoading /></Panel></ModelShell>;
  if (query.isError) return <ModelShell><Panel><QueryState loading={false} error={query.error} schemaRetry={schemaRetry} onRetry={() => void query.refetch()} /></Panel></ModelShell>;
  if (!model) {
    return <ModelShell><PageHeading eyebrow="Cấu hình / Mô hình rửa" title="Không tìm thấy mô hình" description={`Không có hồ sơ chuẩn mang mã ${modelCode}.`} /><Link href="/configuration/wash-models" className="inline-flex items-center gap-2 text-xs font-bold text-[#367969]"><ArrowLeft className="h-4 w-4" /> Quay lại danh mục</Link></ModelShell>;
  }
  const enabledSections = profile?.configurationSections ?? model.configurationSections;
  const visibleSections = ARRAY_SECTIONS.filter((item) => enabledSections.includes(item.id));
  const activeSection = visibleSections.find((item) => item.id === section);
  const activeServices = (servicesQuery.data ?? []).filter((item) => item.itemType === "service" && item.status === "active");
  const activeVehicleTypes = (vehicleTypesQuery.data ?? [])
    .filter((item) => item.status === "active" || model.vehicleTypes.some((row) => row.vehicleTypeCode === item.code))
    .map((item) => ({ typeCode: item.code, typeName: item.name }));
  const vehicleName = (code: string) => activeVehicleTypes.find((item) => item.typeCode === code)?.typeName ?? code;
  const sectionReadiness = visibleSections.map((item) => {
    const populated = item.id === "vehicleTypes"
      ? model.vehicleTypes.some((row) => row.isSupported && row.status === "active")
      : item.id === "equipmentRequirements"
        ? model.equipmentRequirements.some((row) => row.status === "active")
        : item.id === "bayRequirements"
          ? model.bayRequirements.some((row) => row.status === "active")
          : item.id === "serviceCompatibilities"
            ? model.serviceCompatibilities.some((row) => row.status === "active")
            : item.id === "pricingRules"
              ? model.pricingRules.some((row) => row.status === "active")
              : item.id === "workflowTemplates"
                ? model.workflowTemplates.some((row) => row.status === "active")
                : item.id === "qcTemplates"
                  ? model.qcTemplates.some((row) => row.status === "active")
                  : false;
    return { ...item, populated };
  });
  const patchRow = (key: EditorKey, index: number, patch: Record<string, unknown>) => {
    setDrafts((current) => {
      if (!current) return current;
      return {
        ...current,
        [key]: current[key].map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row),
      } as ModelEditorData;
    });
  };
  const removeRow = (key: EditorKey, index: number) => {
    setDrafts((current) => current ? { ...current, [key]: current[key].filter((_, rowIndex) => rowIndex !== index) } as ModelEditorData : current);
  };
  const addRow = (key: EditorKey) => {
    setDrafts((current) => {
      if (!current) return current;
      if (key === "vehicleTypes") return { ...current, vehicleTypes: [...current.vehicleTypes, { vehicleTypeCode: "", isSupported: true, requirements: [], status: "active" }] };
      if (key === "equipmentRequirements") return { ...current, equipmentRequirements: [...current.equipmentRequirements, { equipmentCode: "", equipmentName: "", required: true, minimumQuantity: 1, notes: "", status: "active" }] };
      if (key === "bayRequirements") return { ...current, bayRequirements: [...current.bayRequirements, { bayType: "", minimumCount: 0, required: true, notes: "", status: "active" }] };
      if (key === "serviceCompatibilities") return { ...current, serviceCompatibilities: [...current.serviceCompatibilities, { serviceId: "", vehicleTypeCode: "", notes: "", status: "active" }] };
      if (key === "pricingRules") return { ...current, pricingRules: [...current.pricingRules, { ruleCode: "", ruleName: "", calculationMethod: "", vehicleTypeCode: "", serviceId: "", minimumPrice: "", notes: "", status: "active" }] };
      if (key === "workflowTemplates") return { ...current, workflowTemplates: [...current.workflowTemplates, { stepCode: "", stepName: "", sequence: current.workflowTemplates.length + 1, required: true, durationMinutes: "", instructions: "", status: "active" }] };
      return { ...current, qcTemplates: [...current.qcTemplates, { checkCode: "", checkName: "", stage: "", sequence: current.qcTemplates.length + 1, required: true, acceptanceCriteria: "", status: "active" }] };
    });
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile) return;
    setFeedback("");
    if (section === "profile") {
      let facilityRequirements: Record<string, unknown>;
      let integrationConfiguration: Record<string, unknown>;
      try {
        facilityRequirements = JSON.parse(facilityRequirementsText) as Record<string, unknown>;
        integrationConfiguration = JSON.parse(integrationConfigurationText) as Record<string, unknown>;
        if (!facilityRequirements || Array.isArray(facilityRequirements) || typeof facilityRequirements !== "object") throw new Error("Facility requirements phải là JSON object.");
        if (!integrationConfiguration || Array.isArray(integrationConfiguration) || typeof integrationConfiguration !== "object") throw new Error("Integration configuration phải là JSON object.");
      } catch (error) {
        setFeedback(`JSON cấu hình chưa hợp lệ. ${error instanceof Error ? error.message : ""}`);
        setFeedbackError(true);
        return;
      }
      profileUpdate.mutate({ modelCode: model.modelCode, data: {
        ...profile,
        facilityRequirements,
        integrationConfiguration,
        programCodes: [...new Set(programCodesText.split(",").map((code) => code.trim().toUpperCase()).filter(Boolean))],
        changeNote: changeNote.trim() || undefined,
      } }, {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: getGetPlatformWashModelsQueryKey() });
          setFeedback("Đã lưu thông tin mô hình.");
          setFeedbackError(false);
        },
        onError: (error) => { setFeedback(`Không thể lưu thông tin mô hình. ${errorText(error)}`); setFeedbackError(true); },
      });
      return;
    }
    if (!activeSection || !drafts) return;
    if ((activeSection.id === "serviceCompatibilities" || activeSection.id === "pricingRules") && (servicesQuery.isLoading || servicesQuery.isError)) {
      setFeedback("Cần tải được danh mục dịch vụ để xác minh các tham chiếu trước khi lưu.");
      setFeedbackError(true);
      return;
    }
    const validationMessage = validateEditorSection(activeSection.id, drafts, activeServices);
    if (validationMessage) {
      setFeedback(validationMessage);
      setFeedbackError(true);
      return;
    }
    const data = buildConfigurationPayload(model, drafts, activeSection.id);
    configurationUpdate.mutate({ modelCode: model.modelCode, data }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetPlatformWashModelsQueryKey() });
        setFeedback(`Đã lưu cấu hình ${activeSection.label.toLowerCase()}.`);
        setFeedbackError(false);
      },
      onError: (error) => { setFeedback(`Không thể lưu cấu hình. ${errorText(error)}`); setFeedbackError(true); },
    });
  };
  const pending = profileUpdate.isPending || configurationUpdate.isPending || approveModel.isPending || deleteModel.isPending;
  const approve = () => {
    approveModel.mutate({ modelCode: model.modelCode }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetPlatformWashModelsQueryKey() });
        setFeedback("Phiên bản đã được duyệt và mô hình có thể gán cho đối tác, site.");
        setFeedbackError(false);
      },
      onError: (error) => { setFeedback(`Không thể duyệt mô hình. ${errorText(error)}`); setFeedbackError(true); },
    });
  };
  const removeUnused = () => {
    if (!window.confirm(`Xóa mô hình ${model.modelCode}? Chỉ xóa được khi chưa có liên kết site, đối tác, proposal hoặc hồ sơ xe.`)) return;
    deleteModel.mutate({ modelCode: model.modelCode }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetPlatformWashModelsQueryKey() });
        navigate("/configuration/wash-models");
      },
      onError: (error) => { setFeedback(`Không thể xóa mô hình. ${errorText(error)}`); setFeedbackError(true); },
    });
  };

  return <ModelShell>
    <div className="mb-3"><Link href="/configuration/wash-models" className="inline-flex items-center gap-2 text-[10px] font-bold text-[#518276] hover:text-[#28675e]" data-testid="link-back-platform-models"><ArrowLeft className="h-3.5 w-3.5" /> Danh mục mô hình</Link></div>
    <div className="model-hero mb-4 flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-end sm:p-6">
      <div className="relative z-[1]">
        <p className="model-kicker">Master data · {model.modelCode} · Phiên bản v{model.currentVersion}</p>
        <h1 className="mt-2 text-2xl font-bold tracking-[-.045em] text-[#1d3939]">{model.modelName || model.modelCode}</h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-[#6b8078]">{model.category} · Có hiệu lực từ {formatDate(model.effectiveFrom)} · {model.approvalStatus === "approved" ? "Đã phê duyệt" : "Chờ phê duyệt"}</p>
      </div>
      <div className="relative z-[1] flex flex-wrap items-center gap-2">
        <span className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1.5 text-[9px] font-bold ${statusClass(model.status)}`}><i className="h-1.5 w-1.5 rounded-full bg-current" />{statusName(model.status)}</span>
        {model.status === "draft" && <button type="button" onClick={approve} disabled={pending} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[#246f64] px-3 text-[10px] font-bold text-white disabled:opacity-50" data-testid="button-approve-platform-model"><BadgeCheck className="h-3.5 w-3.5" />{approveModel.isPending ? "Đang duyệt…" : "Phê duyệt"}</button>}
        {model.status === "draft" && <button type="button" onClick={removeUnused} disabled={pending} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#e8d8d1] bg-[#fffaf7] px-3 text-[10px] font-bold text-[#9b6654] disabled:opacity-50" data-testid="button-delete-platform-model"><Trash2 className="h-3.5 w-3.5" />{deleteModel.isPending ? "Đang xóa…" : "Xóa nếu chưa liên kết"}</button>}
      </div>
    </div>
    {feedback && <div className="mb-3"><Feedback message={feedback} error={feedbackError} /></div>}
    {model.status === "draft" && <section className="mb-3 rounded-xl border border-[#e2ebe4] bg-white p-4" aria-label="Tiến độ cấu hình mô hình">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-xs font-bold text-[#34504a]">Rà soát trước khi phê duyệt</h2><p className="mt-1 text-[10px] leading-4 text-[#84938b]">Mở từng nhóm để hoàn thiện master data. API vẫn kiểm tra điều kiện bắt buộc khi bấm phê duyệt.</p></div>
        <span className="rounded-full bg-[#edf5ed] px-2.5 py-1 text-[9px] font-bold text-[#497866]">{completeness(model)}% thông tin</span>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {sectionReadiness.map((item) => <button key={item.id} type="button" onClick={() => { setSection(item.id); setFeedback(""); }} className="flex min-h-10 items-center justify-between gap-2 rounded-lg border border-[#e5ece7] bg-[#fbfcfa] px-3 py-2 text-left hover:border-[#b8d3c3] hover:bg-[#f4f9f4]" data-testid={`button-review-section-${item.id}`}>
          <span className="text-[10px] font-semibold text-[#536e63]">{item.label}</span>
          <span className={`shrink-0 text-[9px] font-bold ${item.populated ? "text-[#43816a]" : "text-[#a17b4c]"}`}>{item.populated ? "Có dữ liệu" : "Cần cấu hình"}</span>
        </button>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[9px] text-[#7a8b82]">
        <span>Luồng site: duyệt Wash Model → đối tác gửi đề xuất → duyệt đề xuất tạo site và gán mô hình → checklist khai trương gắn với site.</span>
        <Link href="/configuration/wash-models/permissions" className="font-bold text-[#347c6d] hover:underline" data-testid="link-review-partner-permissions">Kiểm tra quyền đối tác</Link>
      </div>
    </section>}
    <div className="model-tabs mb-3" role="tablist" aria-label="Các phần hồ sơ mô hình">
      <button type="button" role="tab" aria-selected={section === "profile"} onClick={() => { setSection("profile"); setFeedback(""); }} data-testid="tab-model-profile">Tổng quan</button>
      {visibleSections.map((item) => <button key={item.id} type="button" role="tab" aria-selected={section === item.id} onClick={() => { setSection(item.id); setFeedback(""); }} data-testid={`tab-model-${item.id}`}>{item.label}</button>)}
    </div>
    <form onSubmit={submit} className="model-surface p-4 sm:p-5">
      {section === "profile" && profile && <div className="max-w-4xl">
        <SectionHeading title="Master data và quản trị phiên bản" description="Mã định danh ổn định; mỗi lần lưu tạo phiên bản có hiệu lực riêng. Bản nháp phải được duyệt trước khi cấp quyền." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Mã mô hình"><div className="flex h-[38px] items-center rounded-lg border border-[#e0e9e2] bg-[#f6f9f5] px-3 font-mono text-[10px] text-[#648078]">{model.modelCode}</div></Field>
          <Field label="Trạng thái sử dụng"><select className="model-data-input" value={profile.status ?? model.status} onChange={(event) => setProfile({ ...profile, status: event.target.value as PlatformWashModelUpdate["status"] })} data-testid="select-platform-model-status">
            {model.status === "draft" && <option value="draft">Bản nháp</option>}
            {model.status !== "draft" && <option value="active">Đang hoạt động</option>}
            {model.status !== "draft" && <option value="inactive">Tạm ngưng</option>}
            {model.status !== "draft" && <option value="suspended">Tạm ngưng (cũ)</option>}
            {model.status !== "retired" && <option value="retired">Ngừng vĩnh viễn</option>}
            {model.status === "retired" && <option value="retired">Ngừng vĩnh viễn</option>}
          </select></Field>
          <Field label="Tên mô hình"><input required maxLength={200} className="model-data-input" value={profile.modelName ?? ""} onChange={(event) => setProfile({ ...profile, modelName: event.target.value })} data-testid="input-platform-model-name" /></Field>
          <Field label="Nhóm mô hình"><input required maxLength={80} className="model-data-input" value={profile.category ?? ""} onChange={(event) => setProfile({ ...profile, category: event.target.value })} data-testid="input-platform-model-category" /></Field>
          <Field label="Cách vận hành"><select className="model-data-input" value={profile.operationMode ?? model.operationMode} onChange={(event) => setProfile({ ...profile, operationMode: event.target.value as OperationMode })} data-testid="select-platform-model-mode"><option value="staffed">Nhân viên rửa</option><option value="self_service">Khách tự rửa</option><option value="automatic">Máy tự động</option></select></Field>
          <Field label="Vai trò trong danh mục"><select className="model-data-input" value={(profile.isSelectable ?? model.isSelectable) ? "model" : "group"} onChange={(event) => setProfile({ ...profile, isSelectable: event.target.value === "model", ...(event.target.value === "group" ? { parentModelCode: null } : {}) })} data-testid="select-platform-model-role"><option value="model">Mô hình, trạm chọn được</option><option value="group">Nhóm, chỉ để gom các mô hình</option></select></Field>
          {(profile.isSelectable ?? model.isSelectable) && <Field label="Thuộc nhóm"><select className="model-data-input" value={profile.parentModelCode ?? ""} onChange={(event) => setProfile({ ...profile, parentModelCode: event.target.value || null })} data-testid="select-platform-model-parent"><option value="">Không thuộc nhóm</option>{(query.data ?? []).filter((item) => !item.isSelectable && item.status !== "retired" && item.modelCode !== model.modelCode).map((item) => <option key={item.modelCode} value={item.modelCode}>{item.modelName} · {item.modelCode}</option>)}</select></Field>}
          <Field label="Biểu tượng"><input maxLength={80} className="model-data-input" value={profile.icon ?? ""} onChange={(event) => setProfile({ ...profile, icon: event.target.value })} placeholder="Droplets, CarFront…" data-testid="input-platform-model-icon" /></Field>
          <Field label="Thời lượng dự kiến (phút)"><input type="number" min={1} max={1440} className="model-data-input" value={profile.estimatedDurationMinutes ?? ""} onChange={(event) => setProfile({ ...profile, estimatedDurationMinutes: event.target.value === "" ? null : Number(event.target.value) })} data-testid="input-platform-model-duration" /></Field>
          <Field label="Phương pháp định giá"><input maxLength={500} className="model-data-input" value={profile.pricingMethod ?? ""} onChange={(event) => setProfile({ ...profile, pricingMethod: event.target.value })} data-testid="input-platform-model-pricing-method" /></Field>
          <Field label="Ngày hiệu lực từ"><input required type="date" className="model-data-input" value={profile.effectiveFrom ?? model.effectiveFrom} onChange={(event) => setProfile({ ...profile, effectiveFrom: event.target.value })} data-testid="input-platform-model-effective-from" /></Field>
          <Field label="Ngày hiệu lực đến"><input type="date" className="model-data-input" value={profile.effectiveTo ?? ""} onChange={(event) => setProfile({ ...profile, effectiveTo: event.target.value || null })} data-testid="input-platform-model-effective-to" /></Field>
          <Field label="Mô tả" className="sm:col-span-2"><textarea rows={3} maxLength={2000} className="model-data-input" value={profile.description ?? ""} onChange={(event) => setProfile({ ...profile, description: event.target.value })} data-testid="input-platform-model-description" /></Field>
          <Field label="Phương pháp vận hành" className="sm:col-span-2"><textarea rows={4} maxLength={2000} className="model-data-input" value={profile.operatingMethod ?? ""} onChange={(event) => setProfile({ ...profile, operatingMethod: event.target.value })} data-testid="input-platform-model-operating-method" /></Field>
          <Field label="Ghi chú phiên bản" className="sm:col-span-2"><input maxLength={1000} className="model-data-input" value={changeNote} onChange={(event) => setChangeNote(event.target.value)} placeholder="Ví dụ: Bổ sung quy trình chăm sóc xe điện" data-testid="input-platform-model-change-note" /></Field>
        </div>
        <div className="mt-5 rounded-xl border border-[#e2ebe4] bg-[#f9fbf8] p-4">
          <SectionHeading title="Nhóm cấu hình áp dụng" description="Tắt nhóm không dùng để ẩn khỏi màn hình cấu hình; dữ liệu đã lưu vẫn được giữ nguyên." />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {[...ARRAY_SECTIONS.map(({ id, label }) => ({ id, label })), { id: "facilityRequirements", label: "Yêu cầu mặt bằng" }, { id: "programCompatibility", label: "Chương trình tương thích" }, { id: "integrationConfiguration", label: "Tích hợp ANPR / PLC / thanh toán" }].map((item) => <ToggleField key={item.id} label={item.label} checked={enabledSections.includes(item.id)} onChange={(checked) => setProfile({ ...profile, configurationSections: checked ? [...new Set([...enabledSections, item.id])] : enabledSections.filter((sectionId) => sectionId !== item.id) })} testId={`toggle-model-section-${item.id}`} />)}
          </div>
        </div>
        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          <Field label="Yêu cầu mặt bằng (JSON)"><textarea rows={7} className="model-data-input font-mono text-[10px]" value={facilityRequirementsText} onChange={(event) => setFacilityRequirementsText(event.target.value)} placeholder='{"areaSqm": 120, "waterSupply": true}' data-testid="textarea-model-facility-requirements" /></Field>
          <Field label="Mã chương trình tương thích (phân cách bằng dấu phẩy)"><textarea rows={7} className="model-data-input font-mono text-[10px]" value={programCodesText} onChange={(event) => setProgramCodesText(event.target.value)} placeholder="WELCOME_2026, MEMBER_PLUS" data-testid="textarea-model-program-codes" /></Field>
          <Field label="Cấu hình tích hợp (JSON)"><textarea rows={7} className="model-data-input font-mono text-[10px]" value={integrationConfigurationText} onChange={(event) => setIntegrationConfigurationText(event.target.value)} placeholder='{"anpr": {"enabled": false}, "machineController": {"enabled": false}}' data-testid="textarea-model-integrations" /></Field>
        </div>
        <div className="mt-5 rounded-xl border border-[#e2ebe4] bg-white p-4">
          <SectionHeading title="Lịch sử phiên bản" description="Lưu dấu nội dung, thời điểm hiệu lực và phê duyệt; đơn hàng đã hoàn tất không bị ghi đè." />
          {model.versions.length ? <div className="space-y-2">{model.versions.map((version) => <div key={`${version.version}-${version.createdAt}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f8faf7] px-3 py-2.5"><span className="text-[10px] font-bold text-[#46655a]">v{version.version} · {version.changeNote || "Cập nhật cấu hình"}</span><span className="text-[9px] text-[#829188]">{statusName(version.approvalStatus)} · Hiệu lực {formatDate(version.effectiveFrom)} · {formatDate(version.createdAt)}</span></div>)}</div> : <p className="text-[10px] text-[#87968d]">Chưa có lịch sử trước khi bật quản lý phiên bản; phiên bản hiện tại là v{model.currentVersion}.</p>}
        </div>
      </div>}
      {activeSection && !drafts && <ModelLoading label="Đang chuẩn bị biểu mẫu" />}
      {activeSection && drafts && <div className="max-w-6xl">
        <SectionHeading title={activeSection.label} description={activeSection.subtitle} count={`${drafts[activeSection.id].length} mục`} />
        {(activeSection.id === "serviceCompatibilities" || activeSection.id === "pricingRules") && servicesQuery.isLoading && <div className="mb-3 h-12 animate-pulse rounded-lg bg-[#edf3ee]" aria-label="Đang tải danh mục dịch vụ" />}
        {(activeSection.id === "serviceCompatibilities" || activeSection.id === "pricingRules") && servicesQuery.isError && <div className="mb-3"><QueryState loading={false} error={servicesQuery.error} schemaRetry={schemaRetry} onRetry={() => void servicesQuery.refetch()} /></div>}
        {activeSection.id === "vehicleTypes" && vehicleTypesQuery.isError && <div className="mb-3"><QueryState loading={false} error={vehicleTypesQuery.error} schemaRetry={schemaRetry} onRetry={() => void vehicleTypesQuery.refetch()} /></div>}
        {activeSection.id === "vehicleTypes" && vehicleTypesQuery.isSuccess && activeVehicleTypes.length === 0 && <Feedback message="Chưa có loại phương tiện đang hoạt động. Hãy thêm loại xe chuẩn tại trang Nhóm xe và nhận diện trước khi cấu hình mô hình." error />}
        {activeSection.id === "vehicleTypes" && <div className="space-y-3">
          {drafts.vehicleTypes.map((row, index) => <article key={`vehicle-${index}`} className="rounded-xl border border-[#e1e9e2] bg-[#fffefa] p-3.5" data-testid={`editor-row-vehicle-${index}`}>
            <div className="mb-3 flex items-center justify-between"><b className="text-[10px] font-bold text-[#4c685d]">Phương tiện {index + 1}</b><RemoveRowButton onClick={() => removeRow("vehicleTypes", index)} label="Xóa phương tiện" testId={`button-remove-vehicle-${index}`} /></div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Loại phương tiện"><select required className="model-data-input" value={row.vehicleTypeCode} onChange={(event) => patchRow("vehicleTypes", index, { vehicleTypeCode: event.target.value })} data-testid={`select-vehicle-code-${index}`}><option value="">Chọn loại xe</option>{activeVehicleTypes.map((item) => <option key={item.typeCode} value={item.typeCode} disabled={drafts.vehicleTypes.some((other, otherIndex) => otherIndex !== index && other.vehicleTypeCode === item.typeCode)}>{item.typeName} · {item.typeCode}</option>)}</select></Field>
              <ToggleField label="Được hỗ trợ" checked={row.isSupported} onChange={(checked) => patchRow("vehicleTypes", index, { isSupported: checked })} testId={`toggle-vehicle-supported-${index}`} />
              <StatusField value={row.status} onChange={(value) => patchRow("vehicleTypes", index, { status: value })} testId={`select-vehicle-status-${index}`} />
            </div>
            <div className="mt-3 border-t border-[#edf1ec] pt-3">
              <div className="mb-2 flex items-center justify-between"><span className="text-[9px] font-bold uppercase tracking-[.08em] text-[#74867d]">Điều kiện phương tiện</span><button type="button" onClick={() => patchRow("vehicleTypes", index, { requirements: [...row.requirements, { key: "", value: "" }] })} className="text-[9px] font-bold text-[#397d6c]" data-testid={`button-add-vehicle-requirement-${index}`}><Plus className="mr-1 inline h-3 w-3" />Thêm điều kiện</button></div>
              {row.requirements.length === 0 && <p className="text-[9px] text-[#98a49c]">Chưa khai báo điều kiện riêng.</p>}
              <div className="space-y-2">{row.requirements.map((requirement, reqIndex) => <div key={reqIndex} className="grid grid-cols-[1fr_1.4fr_30px] items-end gap-2">
                <Field label="Khóa"><input className="model-data-input" value={requirement.key} onChange={(event) => patchRow("vehicleTypes", index, { requirements: row.requirements.map((item, i) => i === reqIndex ? { ...item, key: event.target.value } : item) })} placeholder="Tên thuộc tính" data-testid={`input-vehicle-requirement-key-${index}-${reqIndex}`} /></Field>
                <Field label="Giá trị"><input className="model-data-input" value={requirement.value} onChange={(event) => patchRow("vehicleTypes", index, { requirements: row.requirements.map((item, i) => i === reqIndex ? { ...item, value: event.target.value } : item) })} placeholder="Giá trị yêu cầu" data-testid={`input-vehicle-requirement-value-${index}-${reqIndex}`} /></Field>
                <button type="button" onClick={() => patchRow("vehicleTypes", index, { requirements: row.requirements.filter((_, i) => i !== reqIndex) })} className="mb-0.5 flex h-8 w-8 items-center justify-center rounded-md text-[#9a7669] hover:bg-[#fbefea]" aria-label="Xóa điều kiện" data-testid={`button-remove-vehicle-requirement-${index}-${reqIndex}`}><Trash2 className="h-3.5 w-3.5" /></button>
              </div>)}</div>
            </div>
          </article>)}
          <AddRowButton label="Thêm loại phương tiện" onClick={() => addRow("vehicleTypes")} testId="button-add-vehicle-type" />
        </div>}
        {activeSection.id === "equipmentRequirements" && <div className="space-y-3">
          {drafts.equipmentRequirements.map((row, index) => <article key={`equipment-${index}`} className="rounded-xl border border-[#e1e9e2] bg-[#fffefa] p-3.5" data-testid={`editor-row-equipment-${index}`}>
            <RowHeading title={`Thiết bị ${index + 1}`} onRemove={() => removeRow("equipmentRequirements", index)} testId={`button-remove-equipment-${index}`} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Mã thiết bị"><input required maxLength={80} className="model-data-input font-mono" value={row.equipmentCode} onChange={(event) => patchRow("equipmentRequirements", index, { equipmentCode: event.target.value })} data-testid={`input-equipment-code-${index}`} /></Field>
              <Field label="Tên thiết bị"><input required maxLength={200} className="model-data-input" value={row.equipmentName} onChange={(event) => patchRow("equipmentRequirements", index, { equipmentName: event.target.value })} data-testid={`input-equipment-name-${index}`} /></Field>
              <Field label="Số lượng tối thiểu"><input required type="number" min={1} step={1} className="model-data-input" value={row.minimumQuantity} onChange={(event) => patchRow("equipmentRequirements", index, { minimumQuantity: event.target.value === "" ? "" : Number(event.target.value) })} data-testid={`input-equipment-quantity-${index}`} /></Field>
              <StatusField value={row.status} onChange={(value) => patchRow("equipmentRequirements", index, { status: value })} testId={`select-equipment-status-${index}`} />
              <ToggleField label="Bắt buộc" checked={row.required} onChange={(checked) => patchRow("equipmentRequirements", index, { required: checked })} testId={`toggle-equipment-required-${index}`} />
              <Field label="Ghi chú" className="sm:col-span-2 lg:col-span-3"><input maxLength={1000} className="model-data-input" value={row.notes} onChange={(event) => patchRow("equipmentRequirements", index, { notes: event.target.value })} data-testid={`input-equipment-notes-${index}`} /></Field>
            </div>
          </article>)}
          <AddRowButton label="Thêm yêu cầu thiết bị" onClick={() => addRow("equipmentRequirements")} testId="button-add-equipment" />
        </div>}
        {activeSection.id === "bayRequirements" && <div className="space-y-3">
          {drafts.bayRequirements.map((row, index) => <article key={`bay-${index}`} className="rounded-xl border border-[#e1e9e2] bg-[#fffefa] p-3.5" data-testid={`editor-row-bay-${index}`}>
            <RowHeading title={`Yêu cầu khoang ${index + 1}`} onRemove={() => removeRow("bayRequirements", index)} testId={`button-remove-bay-${index}`} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Loại khoang"><select required className="model-data-input" value={row.bayType} onChange={(event) => patchRow("bayRequirements", index, { bayType: event.target.value })} data-testid={`select-bay-type-${index}`}><option value="">Chọn loại khoang</option>{BAY_TYPES.map((type) => <option key={type.code} value={type.code}>{type.label} · {type.code}</option>)}{row.bayType && !BAY_TYPES.some((type) => type.code === row.bayType) && <option value={row.bayType}>{row.bayType}</option>}</select><small className="mt-1 block text-[9px] text-[#819087]">Danh mục chuẩn xem tại Bay Type Master.</small></Field>
              <Field label="Số lượng tối thiểu"><input required type="number" min={0} step={1} className="model-data-input" value={row.minimumCount} onChange={(event) => patchRow("bayRequirements", index, { minimumCount: event.target.value === "" ? "" : Number(event.target.value) })} data-testid={`input-bay-count-${index}`} /></Field>
              <StatusField value={row.status} onChange={(value) => patchRow("bayRequirements", index, { status: value })} testId={`select-bay-status-${index}`} />
              <ToggleField label="Bắt buộc" checked={row.required} onChange={(checked) => patchRow("bayRequirements", index, { required: checked })} testId={`toggle-bay-required-${index}`} />
              <Field label="Ghi chú" className="sm:col-span-2 lg:col-span-4"><input maxLength={1000} className="model-data-input" value={row.notes} onChange={(event) => patchRow("bayRequirements", index, { notes: event.target.value })} data-testid={`input-bay-notes-${index}`} /></Field>
            </div>
          </article>)}
          <AddRowButton label="Thêm yêu cầu khoang" onClick={() => addRow("bayRequirements")} testId="button-add-bay-requirement" />
        </div>}
        {activeSection.id === "serviceCompatibilities" && <div className="space-y-3">
          {!drafts.vehicleTypes.some((row) => row.vehicleTypeCode && row.isSupported && row.status === "active") && <InlineNotice message="Chưa có phương tiện được hỗ trợ và hoạt động. Hãy cấu hình phương tiện trước khi thêm dịch vụ tương thích." />}
          {activeServices.length === 0 && !servicesQuery.isLoading && !servicesQuery.isError && <InlineNotice message="Danh mục chưa có dịch vụ đang hoạt động. Không thể thêm quan hệ tương thích." />}
          {drafts.serviceCompatibilities.map((row, index) => <article key={`compatibility-${index}`} className="rounded-xl border border-[#e1e9e2] bg-[#fffefa] p-3.5" data-testid={`editor-row-compatibility-${index}`}>
            <RowHeading title={`Dịch vụ tương thích ${index + 1}`} onRemove={() => removeRow("serviceCompatibilities", index)} testId={`button-remove-compatibility-${index}`} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Dịch vụ chuẩn"><select required className="model-data-input" value={row.serviceId} onChange={(event) => patchRow("serviceCompatibilities", index, { serviceId: event.target.value })} disabled={servicesQuery.isLoading || servicesQuery.isError} data-testid={`select-compatibility-service-${index}`}><option value="">Chọn dịch vụ đang hoạt động</option>{activeServices.map((service) => <option key={service.id} value={service.id}>{service.name} · {service.code}</option>)}</select></Field>
              <Field label="Phương tiện hỗ trợ"><select required className="model-data-input" value={row.vehicleTypeCode} onChange={(event) => patchRow("serviceCompatibilities", index, { vehicleTypeCode: event.target.value })} data-testid={`select-compatibility-vehicle-${index}`}><option value="">Chọn phương tiện</option>{drafts.vehicleTypes.filter((vehicle) => vehicle.vehicleTypeCode && vehicle.isSupported && vehicle.status === "active").map((vehicle) => <option key={vehicle.vehicleTypeCode} value={vehicle.vehicleTypeCode}>{vehicleName(vehicle.vehicleTypeCode)}</option>)}</select></Field>
              <StatusField value={row.status} onChange={(value) => patchRow("serviceCompatibilities", index, { status: value })} testId={`select-compatibility-status-${index}`} />
              <Field label="Ghi chú"><input maxLength={1000} className="model-data-input" value={row.notes} onChange={(event) => patchRow("serviceCompatibilities", index, { notes: event.target.value })} data-testid={`input-compatibility-notes-${index}`} /></Field>
            </div>
          </article>)}
          <AddRowButton label="Thêm dịch vụ tương thích" onClick={() => addRow("serviceCompatibilities")} disabled={activeServices.length === 0 || !drafts.vehicleTypes.some((row) => row.vehicleTypeCode && row.isSupported && row.status === "active")} testId="button-add-compatibility" />
        </div>}
        {activeSection.id === "pricingRules" && <div className="space-y-3">
          {drafts.pricingRules.map((row, index) => <article key={`pricing-${index}`} className="rounded-xl border border-[#e1e9e2] bg-[#fffefa] p-3.5" data-testid={`editor-row-pricing-${index}`}>
            <RowHeading title={`Quy tắc giá ${index + 1}`} onRemove={() => removeRow("pricingRules", index)} testId={`button-remove-pricing-${index}`} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Mã quy tắc"><input required maxLength={80} className="model-data-input font-mono" value={row.ruleCode} onChange={(event) => patchRow("pricingRules", index, { ruleCode: event.target.value })} data-testid={`input-pricing-code-${index}`} /></Field>
              <Field label="Tên quy tắc"><input required maxLength={200} className="model-data-input" value={row.ruleName} onChange={(event) => patchRow("pricingRules", index, { ruleName: event.target.value })} data-testid={`input-pricing-name-${index}`} /></Field>
              <Field label="Phương pháp tính"><select required className="model-data-input" value={row.calculationMethod} onChange={(event) => patchRow("pricingRules", index, { calculationMethod: event.target.value })} data-testid={`select-pricing-method-${index}`}><option value="">Chọn phương pháp</option>{(Object.keys(calculationNames) as CalculationMethod[]).map((code) => <option key={code} value={code}>{calculationNames[code]}</option>)}</select></Field>
              <Field label="Giá tối thiểu"><input type="number" min={0} step="any" className="model-data-input" value={row.minimumPrice} onChange={(event) => patchRow("pricingRules", index, { minimumPrice: event.target.value === "" ? "" : Number(event.target.value) })} placeholder="Không quy định" data-testid={`input-pricing-minimum-${index}`} /></Field>
              <Field label="Phương tiện"><select className="model-data-input" value={row.vehicleTypeCode} onChange={(event) => patchRow("pricingRules", index, { vehicleTypeCode: event.target.value })} data-testid={`select-pricing-vehicle-${index}`}><option value="">Tất cả phương tiện</option>{drafts.vehicleTypes.filter((vehicle) => vehicle.vehicleTypeCode && vehicle.isSupported && vehicle.status === "active").map((vehicle) => <option key={vehicle.vehicleTypeCode} value={vehicle.vehicleTypeCode}>{vehicleName(vehicle.vehicleTypeCode)}</option>)}</select></Field>
              <Field label="Dịch vụ"><select className="model-data-input" value={row.serviceId} onChange={(event) => patchRow("pricingRules", index, { serviceId: event.target.value })} disabled={servicesQuery.isLoading || servicesQuery.isError} data-testid={`select-pricing-service-${index}`}><option value="">Tất cả dịch vụ</option>{activeServices.map((service) => <option key={service.id} value={service.id}>{service.name} · {service.code}</option>)}</select></Field>
              <StatusField value={row.status} onChange={(value) => patchRow("pricingRules", index, { status: value })} testId={`select-pricing-status-${index}`} />
              <Field label="Ghi chú"><input maxLength={1000} className="model-data-input" value={row.notes} onChange={(event) => patchRow("pricingRules", index, { notes: event.target.value })} data-testid={`input-pricing-notes-${index}`} /></Field>
            </div>
          </article>)}
          <AddRowButton label="Thêm quy tắc giá" onClick={() => addRow("pricingRules")} testId="button-add-pricing-rule" />
        </div>}
        {activeSection.id === "workflowTemplates" && <div className="space-y-3">
          {drafts.workflowTemplates.map((row, index) => <article key={`workflow-${index}`} className="rounded-xl border border-[#e1e9e2] bg-[#fffefa] p-3.5" data-testid={`editor-row-workflow-${index}`}>
            <RowHeading title={`Bước ${index + 1}`} onRemove={() => removeRow("workflowTemplates", index)} testId={`button-remove-workflow-${index}`} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Mã bước"><input required maxLength={80} className="model-data-input font-mono" value={row.stepCode} onChange={(event) => patchRow("workflowTemplates", index, { stepCode: event.target.value })} data-testid={`input-workflow-code-${index}`} /></Field>
              <Field label="Tên bước"><input required maxLength={200} className="model-data-input" value={row.stepName} onChange={(event) => patchRow("workflowTemplates", index, { stepName: event.target.value })} data-testid={`input-workflow-name-${index}`} /></Field>
              <Field label="Thứ tự"><input required type="number" min={1} step={1} className="model-data-input" value={row.sequence} onChange={(event) => patchRow("workflowTemplates", index, { sequence: event.target.value === "" ? "" : Number(event.target.value) })} data-testid={`input-workflow-sequence-${index}`} /></Field>
              <Field label="Thời lượng (phút)"><input type="number" min={1} step={1} className="model-data-input" value={row.durationMinutes} onChange={(event) => patchRow("workflowTemplates", index, { durationMinutes: event.target.value === "" ? "" : Number(event.target.value) })} placeholder="Không quy định" data-testid={`input-workflow-duration-${index}`} /></Field>
              <StatusField value={row.status} onChange={(value) => patchRow("workflowTemplates", index, { status: value })} testId={`select-workflow-status-${index}`} />
              <ToggleField label="Bắt buộc" checked={row.required} onChange={(checked) => patchRow("workflowTemplates", index, { required: checked })} testId={`toggle-workflow-required-${index}`} />
              <Field label="Hướng dẫn" className="sm:col-span-2"><input maxLength={2000} className="model-data-input" value={row.instructions} onChange={(event) => patchRow("workflowTemplates", index, { instructions: event.target.value })} data-testid={`input-workflow-instructions-${index}`} /></Field>
            </div>
          </article>)}
          <AddRowButton label="Thêm bước quy trình" onClick={() => addRow("workflowTemplates")} testId="button-add-workflow-step" />
        </div>}
        {activeSection.id === "qcTemplates" && <div className="space-y-3">
          {drafts.qcTemplates.map((row, index) => <article key={`qc-${index}`} className="rounded-xl border border-[#e1e9e2] bg-[#fffefa] p-3.5" data-testid={`editor-row-qc-${index}`}>
            <RowHeading title={`Điểm kiểm tra ${index + 1}`} onRemove={() => removeRow("qcTemplates", index)} testId={`button-remove-qc-${index}`} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Mã kiểm tra"><input required maxLength={80} className="model-data-input font-mono" value={row.checkCode} onChange={(event) => patchRow("qcTemplates", index, { checkCode: event.target.value })} data-testid={`input-qc-code-${index}`} /></Field>
              <Field label="Tên kiểm tra"><input required maxLength={200} className="model-data-input" value={row.checkName} onChange={(event) => patchRow("qcTemplates", index, { checkName: event.target.value })} data-testid={`input-qc-name-${index}`} /></Field>
              <Field label="Giai đoạn"><input required maxLength={100} className="model-data-input" value={row.stage} onChange={(event) => patchRow("qcTemplates", index, { stage: event.target.value })} data-testid={`input-qc-stage-${index}`} /></Field>
              <Field label="Thứ tự"><input required type="number" min={1} step={1} className="model-data-input" value={row.sequence} onChange={(event) => patchRow("qcTemplates", index, { sequence: event.target.value === "" ? "" : Number(event.target.value) })} data-testid={`input-qc-sequence-${index}`} /></Field>
              <StatusField value={row.status} onChange={(value) => patchRow("qcTemplates", index, { status: value })} testId={`select-qc-status-${index}`} />
              <ToggleField label="Bắt buộc" checked={row.required} onChange={(checked) => patchRow("qcTemplates", index, { required: checked })} testId={`toggle-qc-required-${index}`} />
              <Field label="Tiêu chí đạt" className="sm:col-span-2"><input required maxLength={2000} className="model-data-input" value={row.acceptanceCriteria} onChange={(event) => patchRow("qcTemplates", index, { acceptanceCriteria: event.target.value })} data-testid={`input-qc-criteria-${index}`} /></Field>
            </div>
          </article>)}
          <AddRowButton label="Thêm điểm kiểm tra" onClick={() => addRow("qcTemplates")} testId="button-add-qc-check" />
        </div>}
        {feedback && feedbackError && <div role="alert" className="mt-3"><Feedback message={feedback} error /></div>}
      </div>}
      <div className="mt-5 flex flex-col-reverse gap-2 border-t border-[#edf1ec] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-[9px] text-[#8a9991]">{model.status === "draft" ? "Bản nháp chưa thể gán cho đối tác hoặc site." : "Thay đổi trên mô hình đang hoạt động sẽ áp dụng theo phiên bản mới và được ghi lịch sử."}</span>
        <button type="submit" disabled={pending || (section === "profile" && !profile) || (section !== "profile" && !drafts) || ((section === "serviceCompatibilities" || section === "pricingRules") && (servicesQuery.isLoading || servicesQuery.isError))} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-[#246f64] px-4 text-[10px] font-bold text-white hover:bg-[#1c5e56] disabled:cursor-wait disabled:opacity-60" data-testid="button-save-model-master">
          {pending ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}{pending ? "Đang lưu…" : "Lưu cấu hình"}
        </button>
      </div>
    </form>
  </ModelShell>;
}

function SectionHeading({ title, description, count }: { title: string; description: string; count?: string }) {
  return <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
    <div><p className="model-kicker">Cấu hình chi tiết</p><h2 className="mt-1 text-base font-bold text-[#2e4b46]">{title}</h2><p className="mt-1 text-[10px] leading-5 text-[#829188]">{description}</p></div>
    {count && <span className="rounded-full border border-[#e1e9e2] bg-[#f7faf6] px-2.5 py-1 font-mono text-[9px] text-[#6e857a]">{count}</span>}
  </div>;
}
function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="mb-1.5 block text-[9px] font-bold uppercase tracking-[.08em] text-[#74867d]">{label}</span>{children}</label>;
}
function StatusField({ value, onChange, testId }: { value: ModelStatus; onChange: (value: ModelStatus) => void; testId: string }) {
  return <Field label="Trạng thái"><select className="model-data-input" value={value} onChange={(event) => onChange(event.target.value as ModelStatus)} data-testid={testId}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></Field>;
}
function ToggleField({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (value: boolean) => void; testId: string }) {
  return <label className="flex min-h-[38px] items-center gap-2.5 self-end rounded-lg border border-[#e1e9e2] bg-[#f8faf6] px-3 text-[10px] font-semibold text-[#5c7468]"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 accent-[#367c69]" data-testid={testId} />{label}</label>;
}
function RemoveRowButton({ onClick, label, testId }: { onClick: () => void; label: string; testId: string }) {
  return <button type="button" onClick={onClick} aria-label={label} title={label} className="flex h-7 w-7 items-center justify-center rounded-md text-[#9a7669] hover:bg-[#fbefea] hover:text-[#85523f]" data-testid={testId}><Trash2 className="h-3.5 w-3.5" /></button>;
}
function RowHeading({ title, onRemove, testId }: { title: string; onRemove: () => void; testId: string }) {
  return <div className="mb-3 flex items-center justify-between"><b className="text-[10px] font-bold text-[#4c685d]">{title}</b><RemoveRowButton onClick={onRemove} label="Xóa dòng" testId={testId} /></div>;
}
function AddRowButton({ label, onClick, disabled = false, testId }: { label: string; onClick: () => void; disabled?: boolean; testId: string }) {
  return <button type="button" onClick={onClick} disabled={disabled} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-dashed border-[#b9d4c4] bg-[#f6faf5] px-3 text-[10px] font-bold text-[#397967] hover:border-[#78ae92] hover:bg-[#edf6ee] disabled:cursor-not-allowed disabled:opacity-50" data-testid={testId}><Plus className="h-3.5 w-3.5" />{label}</button>;
}
function InlineNotice({ message }: { message: string }) {
  return <div className="flex items-start gap-2 rounded-lg border border-[#e6dfc9] bg-[#faf8ef] px-3 py-2.5 text-[10px] leading-5 text-[#807b5e]"><CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{message}</div>;
}

export function PartnerModelPermissionsPage() {
  const client = useQueryClient();
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), ...washModelQueryOptions } });
  const modelsQuery = useGetPlatformWashModels({ query: { queryKey: getGetPlatformWashModelsQueryKey(), ...washModelQueryOptions } });
  const permissionsQuery = useListPartnerWashModelPermissions(undefined, {
    query: { queryKey: getListPartnerWashModelPermissionsQueryKey(), ...washModelQueryOptions },
  });
  const schemaRetry = useSchemaReadinessRefresh([
    { error: partnersQuery.error, isFetching: partnersQuery.isFetching, retry: async () => { await partnersQuery.refetch(); } },
    { error: modelsQuery.error, isFetching: modelsQuery.isFetching, retry: async () => { await modelsQuery.refetch(); } },
    { error: permissionsQuery.error, isFetching: permissionsQuery.isFetching, retry: async () => { await permissionsQuery.refetch(); } },
  ], () => {
    void Promise.all([
      client.invalidateQueries({ queryKey: getListPartnersQueryKey() }),
      client.invalidateQueries({ queryKey: getGetPlatformWashModelsQueryKey() }),
      client.invalidateQueries({ queryKey: getListPartnerWashModelPermissionsQueryKey() }),
    ]);
  });
  const createPermission = useCreatePartnerWashModelPermission();
  const updatePermission = useUpdatePartnerWashModelPermission();
  const [partnerId, setPartnerId] = useState("");
  const [search, setSearch] = useState("");
  const [showGrantForm, setShowGrantForm] = useState(false);
  const [grantModel, setGrantModel] = useState<ModelCode>("");
  const [validFrom, setValidFrom] = useState(new Date().toISOString().slice(0, 10));
  const [validTo, setValidTo] = useState("");
  const [revoking, setRevoking] = useState<PartnerWashModelPermission | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeDate, setRevokeDate] = useState(new Date().toISOString().slice(0, 10));
  const [feedback, setFeedback] = useState("");
  const [isError, setIsError] = useState(false);
  const permissions = permissionsQuery.data?.permissions ?? [];
  const partners = partnersQuery.data ?? [];
  const availableModels = (modelsQuery.data ?? []).filter((model) => model.status === "active" && model.approvalStatus === "approved" && model.isSelectable);
  const selectedPermissions = useMemo(() => permissions
    .filter((permission) => !partnerId || permission.partnerId === partnerId)
    .filter((permission) => `${permission.partnerName} ${permission.modelName} ${permission.platformModelCode} ${permission.permissionStatus}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom)), [permissions, partnerId, search]);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: getListPartnerWashModelPermissionsQueryKey() });
    void client.invalidateQueries({ queryKey: getListPartnersQueryKey() });
  };
  const beginGrant = () => {
    setFeedback("");
    setGrantModel(availableModels[0]?.modelCode ?? "");
    setValidFrom(new Date().toISOString().slice(0, 10));
    setValidTo("");
    setShowGrantForm(true);
  };
  const grant = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!partnerId) {
      setFeedback("Chọn đối tác trước khi cấp quyền.");
      setIsError(true);
      return;
    }
    const existingActive = permissions.some((item) => item.partnerId === partnerId && item.platformModelCode === grantModel && item.permissionStatus === "active");
    if (existingActive) {
      setFeedback("Đối tác hiện đã có quyền đang hoạt động cho mô hình này.");
      setIsError(true);
      return;
    }
    createPermission.mutate({ partnerId, data: { platformModelCode: grantModel, validFrom, validTo: validTo || null } }, {
      onSuccess: () => {
        refresh();
        setShowGrantForm(false);
        setFeedback(`Đã cấp quyền ${availableModels.find((model) => model.modelCode === grantModel)?.modelName ?? grantModel}.`);
        setIsError(false);
      },
      onError: (error) => { setFeedback(`Không thể cấp quyền. ${errorText(error)}`); setIsError(true); },
    });
  };
  const revoke = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!revoking) return;
    updatePermission.mutate({ id: revoking.id, data: { permissionStatus: "inactive", validTo: revokeDate, revokedReason: revokeReason.trim() } }, {
      onSuccess: () => {
        refresh();
        setRevoking(null);
        setRevokeReason("");
        setFeedback("Đã thu hồi quyền; lịch sử cấp quyền được giữ nguyên.");
        setIsError(false);
      },
      onError: (error) => { setFeedback(`Không thể thu hồi quyền. ${errorText(error)}`); setIsError(true); },
    });
  };

  return <ModelShell>
    <div className="mb-3"><Link href="/configuration/wash-models" className="inline-flex items-center gap-2 text-[10px] font-bold text-[#518276]" data-testid="link-back-model-list"><ArrowLeft className="h-3.5 w-3.5" /> Danh mục mô hình</Link></div>
    <div className="model-hero mb-4 flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-end sm:p-6">
      <div className="relative z-[1]"><p className="model-kicker">Quản trị nền tảng / Phân quyền</p><h1 className="mt-2 text-2xl font-bold tracking-[-.045em] text-[#1d3939]">Quyền mô hình theo đối tác</h1><p className="mt-2 max-w-2xl text-xs leading-5 text-[#6b8078]">Chỉ mô hình đã được duyệt và đang hoạt động mới có thể cấp quyền. Lịch sử cấp, thu hồi luôn được giữ nguyên.</p></div>
      <button type="button" onClick={beginGrant} disabled={!partners.length || !availableModels.length} className="relative z-[1] inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-[#246f64] px-3.5 text-[10px] font-bold text-white hover:bg-[#1c5e56] disabled:opacity-50" data-testid="button-open-grant-model-permission"><Plus className="h-3.5 w-3.5" /> Cấp quyền</button>
    </div>
    {feedback && <div className="mb-3"><Feedback message={feedback} error={isError} /></div>}
    <div className="mb-3 grid gap-2 sm:grid-cols-3">
      <Summary label="Bản ghi lịch sử" value={`${permissions.length}`} detail="Bao gồm cả quyền đã thu hồi" icon={Clock3} />
      <Summary label="Quyền đang hiệu lực" value={`${permissions.filter((item) => item.permissionStatus === "active").length}`} detail="Trạng thái active từ API" icon={BadgeCheck} />
      <Summary label="Đối tác hiện có" value={`${partners.length}`} detail="Chọn đối tác đã được đăng ký" icon={ShieldCheck} />
    </div>
    {showGrantForm && <form onSubmit={grant} className="mb-3 rounded-xl border border-[#cfe2d5] bg-[#f7fbf6] p-4 sm:p-5" data-testid="form-grant-model-permission">
      <div className="mb-4 flex items-start justify-between gap-4"><div><p className="model-kicker">Cấp quyền mới</p><h2 className="mt-1 text-sm font-bold text-[#33534a]">Chọn đối tác và mô hình chuẩn</h2></div><button type="button" onClick={() => setShowGrantForm(false)} className="rounded-md p-1.5 text-[#7d9185] hover:bg-white" aria-label="Đóng biểu mẫu"><X className="h-4 w-4" /></button></div>
      {partnersQuery.isLoading || modelsQuery.isLoading ? <div className="h-10 animate-pulse rounded-md bg-[#e8f0e9]" /> : partnersQuery.isError ? <QueryState loading={false} error={partnersQuery.error} schemaRetry={schemaRetry} onRetry={() => void partnersQuery.refetch()} /> : modelsQuery.isError ? <QueryState loading={false} error={modelsQuery.error} schemaRetry={schemaRetry} onRetry={() => void modelsQuery.refetch()} /> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Đối tác"><select required value={partnerId} onChange={(event) => setPartnerId(event.target.value)} className="model-data-input" data-testid="select-permission-partner"><option value="">Chọn đối tác</option>{partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName} · {partner.partnerCode}</option>)}</select></Field>
        <Field label="Mô hình"><select required value={grantModel} onChange={(event) => setGrantModel(event.target.value)} className="model-data-input" data-testid="select-permission-model"><option value="">Chọn mô hình đã duyệt</option>{availableModels.map((model) => <option key={model.modelCode} value={model.modelCode}>{model.modelName} · {model.modelCode}</option>)}</select></Field>
        <Field label="Có hiệu lực từ"><input required type="date" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} className="model-data-input" data-testid="input-permission-valid-from" /></Field>
        <Field label="Có hiệu lực đến (không bắt buộc)"><input type="date" min={validFrom} value={validTo} onChange={(event) => setValidTo(event.target.value)} className="model-data-input" data-testid="input-permission-valid-to" /></Field>
      </div>}
      <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setShowGrantForm(false)} className="rounded-lg border border-[#d9e5dd] bg-white px-3 py-2 text-[10px] font-bold text-[#648076]">Hủy</button><button type="submit" disabled={createPermission.isPending || partnersQuery.isLoading || modelsQuery.isLoading || !grantModel} className="inline-flex items-center gap-2 rounded-lg bg-[#246f64] px-3.5 py-2 text-[10px] font-bold text-white disabled:opacity-60" data-testid="button-submit-model-permission"><Check className="h-3.5 w-3.5" />{createPermission.isPending ? "Đang cấp…" : "Xác nhận cấp quyền"}</button></div>
    </form>}
    <Panel className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[#e5ece7] p-4 sm:flex-row sm:items-end sm:justify-between">
        <div><h2 className="text-sm font-bold text-[#34504a]">Sổ quyền và lịch sử</h2><p className="mt-1 text-[10px] text-[#84938b]">Ngày hiệu lực, phê duyệt và lý do thu hồi được hiển thị theo bản ghi.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="relative block sm:w-48"><Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8ba097]" /><input className="model-data-input pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm trong lịch sử" aria-label="Tìm quyền mô hình" data-testid="input-search-model-permissions" /></label>
          <select value={partnerId} onChange={(event) => setPartnerId(event.target.value)} className="model-data-input sm:w-52" aria-label="Lọc theo đối tác" data-testid="select-filter-permission-partner"><option value="">Tất cả đối tác</option>{partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName}</option>)}</select>
        </div>
      </div>
      {permissionsQuery.isLoading || partnersQuery.isLoading ? <ModelLoading label="Đang tải sổ quyền" />
        : permissionsQuery.isError ? <QueryState loading={false} error={permissionsQuery.error} schemaRetry={schemaRetry} onRetry={() => void permissionsQuery.refetch()} />
          : <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <thead><tr><th>Đối tác / mô hình</th><th>Trạng thái</th><th>Hiệu lực</th><th>Phê duyệt</th><th>Lý do thu hồi</th><th className="text-right">Thao tác</th></tr></thead>
              <tbody>{selectedPermissions.map((permission) => <tr key={permission.id} data-testid={`row-model-permission-${permission.id}`}>
                <td><div className="flex items-center gap-2.5"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#edf5ed] text-[#4a8875]"><Droplets className="h-4 w-4" /></span><span><b className="block text-[11px] text-[#36554c]">{permission.partnerName}</b><small className="mt-0.5 block font-mono text-[8px] text-[#83938b]">{permission.modelName} · {permission.platformModelCode}</small></span></div></td>
                <td><span className={`inline-flex rounded-full border px-2 py-1 text-[9px] font-bold ${permission.permissionStatus === "active" ? statusClass("active") : "border-[#e4e6de] bg-[#f4f5ef] text-[#7d8471]"}`}>{permission.permissionStatus === "active" ? "Đang cấp" : "Đã thu hồi"}</span></td>
                <td><span className="block text-[10px] text-[#516b60]">{formatDate(permission.validFrom)} – {formatDate(permission.validTo)}</span><small className="mt-1 block text-[8px] text-[#91a097]">Từ – đến</small></td>
                <td><span className="text-[10px] text-[#516b60]">{formatDate(permission.approvedAt)}</span></td>
                <td className="max-w-[170px] text-[9px] leading-4 text-[#849188]">{permission.revokedReason || "—"}</td>
                <td className="text-right">{permission.permissionStatus === "active" ? <button type="button" onClick={() => { setRevokeDate(new Date().toISOString().slice(0, 10)); setRevokeReason(""); setRevoking(permission); }} className="rounded-md border border-[#e8d8d1] bg-[#fffaf7] px-2.5 py-1.5 text-[9px] font-bold text-[#9b6654] hover:bg-[#fff0e9]" data-testid={`button-revoke-permission-${permission.id}`}>Thu hồi</button> : <span className="text-[9px] text-[#a0aaa2]">Lưu lịch sử</span>}</td>
              </tr>)}
              {!selectedPermissions.length && <tr><td colSpan={6}><div className="px-5 py-12 text-center"><LockKeyhole className="mx-auto h-6 w-6 text-[#8ca99b]" /><p className="mt-3 text-xs font-semibold text-[#5c766b]">Chưa có bản ghi phù hợp</p><p className="mt-1 text-[10px] text-[#8b9990]">Không tự tạo quyền hoặc đối tác mẫu.</p></div></td></tr>}
              </tbody>
            </table>
          </div>}
    </Panel>
    {revoking && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#183532]/35 p-4" role="presentation">
      <form onSubmit={revoke} className="w-full max-w-md rounded-2xl border border-[#dbe7de] bg-[#fffefa] p-5 shadow-[0_22px_70px_rgba(20,54,47,.2)]" role="dialog" aria-modal="true" aria-labelledby="revoke-title">
        <div className="flex items-start justify-between gap-4"><div><p className="model-kicker">Lịch sử được giữ nguyên</p><h2 id="revoke-title" className="mt-1 text-base font-bold text-[#304d46]">Thu hồi quyền mô hình</h2><p className="mt-1 text-[10px] text-[#7d8d84]">{revoking.partnerName} · {revoking.modelName}</p></div><button type="button" onClick={() => setRevoking(null)} className="rounded-md p-1.5 text-[#809187] hover:bg-[#f0f5ef]" aria-label="Đóng"><X className="h-4 w-4" /></button></div>
        <div className="mt-4 space-y-3"><Field label="Ngày kết thúc hiệu lực"><input type="date" required value={revokeDate} onChange={(event) => setRevokeDate(event.target.value)} className="model-data-input" data-testid="input-revoke-valid-to" /></Field><Field label="Lý do thu hồi"><textarea required minLength={3} maxLength={1000} rows={3} value={revokeReason} onChange={(event) => setRevokeReason(event.target.value)} className="model-data-input" placeholder="Nêu lý do để lưu vào lịch sử phân quyền" data-testid="input-revoke-reason" /></Field></div>
        <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setRevoking(null)} className="rounded-lg border border-[#dce6de] px-3 py-2 text-[10px] font-bold text-[#657c71]">Hủy</button><button type="submit" disabled={updatePermission.isPending} className="inline-flex items-center gap-2 rounded-lg bg-[#915e4e] px-3.5 py-2 text-[10px] font-bold text-white disabled:opacity-60" data-testid="button-confirm-revoke">{updatePermission.isPending ? "Đang lưu…" : "Thu hồi quyền"}</button></div>
      </form>
    </div>}
  </ModelShell>;
}
