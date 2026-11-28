import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams, useSearch } from "wouter";
import {
  getGetPlatformWashModelsQueryKey,
  getListStandardServiceCatalogItemsQueryKey,
  getListPartnerWashModelPermissionsQueryKey,
  getListPartnersQueryKey,
  useCreatePartnerWashModelPermission,
  useGetPlatformWashModels,
  useListPartnerWashModelPermissions,
  useListPartners,
  useListStandardServiceCatalogItems,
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
  CarFront,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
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
import { Feedback, Module, PageHeading, Panel, QueryState, errorText } from "@/components/portal/PortalPrimitives";

type ModelCode = "SELF_WASH" | "AUTOMATIC_WASH";
type ConfigurationKey = keyof PlatformWashModelConfigurationInput;
type SectionKey = "profile" | ConfigurationKey;
type ModelStatus = "active" | "suspended";
type VehicleCode = "MOTORCYCLE" | "CAR";
type BayType = "MANUAL_BAY" | "SELF_SERVICE_BAY" | "AUTOMATIC_BAY" | "WAITING_BAY" | "DETAILING_BAY";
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
const MODEL_NAMES: Record<ModelCode, string> = {
  SELF_WASH: "Rửa tự phục vụ",
  AUTOMATIC_WASH: "Rửa tự động",
};
const ARRAY_SECTIONS: { id: ConfigurationKey; label: string; subtitle: string; icon: typeof CarFront }[] = [
  { id: "vehicleTypes", label: "Phương tiện", subtitle: "Loại xe được hỗ trợ và điều kiện tiếp nhận.", icon: CarFront },
  { id: "equipmentRequirements", label: "Thiết bị", subtitle: "Thiết bị bắt buộc, số lượng tối thiểu và ghi chú.", icon: Wrench },
  { id: "bayRequirements", label: "Khoang rửa", subtitle: "Loại khoang và năng lực tối thiểu cần có.", icon: SlidersHorizontal },
  { id: "serviceCompatibilities", label: "Dịch vụ tương thích", subtitle: "Chỉ những dịch vụ đã được cấu hình mới xuất hiện.", icon: Droplets },
  { id: "pricingRules", label: "Quy tắc giá", subtitle: "Phương pháp tính và mức giá tối thiểu nếu được khai báo.", icon: Gauge },
  { id: "workflowTemplates", label: "Quy trình", subtitle: "Thứ tự bước vận hành, thời lượng và hướng dẫn.", icon: ArrowRight },
  { id: "qcTemplates", label: "Kiểm soát chất lượng", subtitle: "Các điểm kiểm tra và tiêu chí đạt.", icon: FileCheck2 },
];
const vehicleNames: Record<VehicleCode, string> = { MOTORCYCLE: "Xe máy", CAR: "Ô tô" };
const bayNames: Record<BayType, string> = {
  MANUAL_BAY: "Khoang rửa thủ công",
  SELF_SERVICE_BAY: "Khoang tự phục vụ",
  AUTOMATIC_BAY: "Khoang tự động",
  WAITING_BAY: "Khoang chờ",
  DETAILING_BAY: "Khoang chăm sóc chi tiết",
};
const calculationNames: Record<CalculationMethod, string> = {
  per_wash: "Theo lượt rửa",
  per_minute: "Theo phút",
  per_program: "Theo chương trình",
  per_vehicle: "Theo loại phương tiện",
};

const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";
const statusName = (status: string) => status === "active" ? "Đang hoạt động" : "Tạm ngưng";
const statusClass = (status: string) => status === "active"
  ? "border-[#cce5d6] bg-[#edf7ef] text-[#36795e]"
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

export function WashModelListPage() {
  const query = useGetPlatformWashModels({ query: { queryKey: getGetPlatformWashModelsQueryKey() } });
  const [search, setSearch] = useState("");
  const models = query.data ?? [];
  const visible = useMemo(() => models
    .filter((model) => `${model.modelName} ${model.modelCode} ${model.description}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.modelCode.localeCompare(b.modelCode)), [models, search]);
  const activeCount = models.filter((item) => item.status === "active").length;

  return <ModelShell>
    <div className="model-hero mb-4 flex flex-col justify-between gap-5 p-5 sm:flex-row sm:items-end sm:p-7">
      <div className="relative z-[1]">
        <p className="model-kicker">Quản trị nền tảng / Dữ liệu chuẩn</p>
        <h1 className="mt-2 text-2xl font-bold tracking-[-.045em] text-[#1d3939] sm:text-3xl">Mô hình rửa xe</h1>
        <p className="mt-2 max-w-2xl text-xs leading-5 text-[#6a8179]">Hai mô hình vận hành cố định của WashConnect. Quản trị cấu hình gốc và quyền áp dụng theo từng đối tác.</p>
      </div>
      <div className="relative z-[1] flex gap-2">
        <Link href="/configuration/wash-models/permissions" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#cbded2] bg-white/80 px-3 text-[11px] font-bold text-[#3b7165] hover:bg-white" data-testid="link-partner-model-permissions">
          <LockKeyhole className="h-3.5 w-3.5" /> Quyền đối tác
        </Link>
      </div>
    </div>

    {query.isLoading ? <Panel><ModelLoading /></Panel>
      : query.isError ? <Panel><QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} /></Panel>
        : <>
          <div className="mb-4 grid gap-2 sm:grid-cols-3">
            <Summary label="Mô hình chuẩn" value={`${models.length} / 2`} detail="Không tạo thêm loại mô hình" icon={Droplets} />
            <Summary label="Đang hoạt động" value={`${activeCount}`} detail="Có thể được cấp cho đối tác" icon={BadgeCheck} />
            <Summary label="Cần rà soát" value={`${models.filter((item) => completeness(item) < 100).length}`} detail="Thiếu một hoặc nhiều cấu hình" icon={ShieldCheck} />
          </div>
          <Panel className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-[#e5ece7] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div><h2 className="text-sm font-bold text-[#34504a]">Danh mục mô hình nền tảng</h2><p className="mt-1 text-[10px] text-[#84938b]">Danh sách cố định, đọc trực tiếp từ cấu hình nền tảng.</p></div>
              <label className="relative block w-full sm:w-64"><Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8ba097]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className="model-data-input pl-9" placeholder="Tìm tên hoặc mã mô hình" aria-label="Tìm mô hình" data-testid="input-search-platform-models" /></label>
            </div>
            <div className="grid gap-3 p-4 lg:grid-cols-2">
              {visible.map((model) => <ModelCard key={model.modelCode} model={model} />)}
              {!visible.length && <div className="col-span-full rounded-xl border border-dashed border-[#d8e5dc] px-4 py-12 text-center">
                <Droplets className="mx-auto h-6 w-6 text-[#8aa99a]" /><p className="mt-3 text-sm font-semibold text-[#526d64]">Không tìm thấy mô hình</p><p className="mt-1 text-xs text-[#8b9992]">Thử từ khóa khác để tìm trong hai mô hình chuẩn.</p>
              </div>}
            </div>
          </Panel>
          <p className="mt-3 flex items-start gap-2 rounded-lg border border-[#dde8df] bg-[#f7faf6] px-3 py-2.5 text-[10px] leading-5 text-[#75867d]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#548978]" />
            Không có luồng tạo mô hình mới. Việc gán mô hình cho địa điểm hiện hữu tiếp tục được quản lý tại cấu hình địa điểm.
          </p>
        </>}
  </ModelShell>;
}

function ModelCard({ model }: { model: PlatformWashModelConfiguration }) {
  const progress = completeness(model);
  const configuredCount = ARRAY_SECTIONS.filter(({ id }) => model[id].length > 0).length;
  return <article className="rounded-xl border border-[#dfe9e2] bg-[#fffefa] p-4 transition hover:border-[#b9d5c7] hover:shadow-[0_8px_24px_rgba(31,77,60,.07)]" data-testid={`card-platform-model-${model.modelCode}`}>
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e8f3e9] text-[#438674]"><Droplets className="h-5 w-5" /></span>
        <div><h2 className="text-sm font-bold text-[#294744]">{model.modelName || MODEL_NAMES[model.modelCode]}</h2><p className="mt-1 font-mono text-[9px] tracking-wide text-[#82938a]">{model.modelCode}</p></div>
      </div>
      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-bold ${statusClass(model.status)}`}><i className="h-1.5 w-1.5 rounded-full bg-current" />{statusName(model.status)}</span>
    </div>
    <p className="mt-4 min-h-10 text-xs leading-5 text-[#71827a]">{model.description || "Chưa có mô tả."}</p>
    <div className="mt-4 grid grid-cols-3 gap-2 border-y border-[#edf1ec] py-3">
      <MiniStat label="Cấu hình" value={`${configuredCount}/7`} />
      <MiniStat label="Phương tiện" value={`${model.vehicleTypes.filter((item) => item.isSupported).length}`} />
      <MiniStat label="Hoàn thiện" value={`${progress}%`} />
    </div>
    <div className="mt-3 flex items-center justify-between">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e9efea]"><div className="h-full rounded-full bg-[#55a287] transition-all" style={{ width: `${progress}%` }} /></div>
      <Link href={`/configuration/wash-models/${model.modelCode}`} className="ml-4 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[10px] font-bold text-[#347c6d] hover:bg-[#edf6ef]" data-testid={`link-open-model-${model.modelCode}`}>Mở hồ sơ <ChevronRight className="h-3.5 w-3.5" /></Link>
    </div>
  </article>;
}

function Summary({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: typeof Droplets }) {
  return <div className="flex min-h-[76px] items-center gap-3 rounded-xl border border-[#e0e9e2] bg-white p-3.5">
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#edf5ed] text-[#4a8875]"><Icon className="h-4 w-4" /></span>
    <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#85948c]">{label}</p><p className="mt-0.5 text-lg font-bold leading-5 text-[#2b4844]">{value}</p><p className="mt-1 truncate text-[9px] text-[#89978f]">{detail}</p></div>
  </div>;
}
function MiniStat({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[8px] font-bold uppercase tracking-[.1em] text-[#91a097]">{label}</p><p className="mt-1 font-mono text-xs font-semibold text-[#49645a]">{value}</p></div>;
}
function completeness(model: PlatformWashModelConfiguration) {
  const detailFields = [model.description, model.operatingMethod, model.pricingMethod].filter((value) => Boolean(value?.trim())).length;
  const populatedSections = ARRAY_SECTIONS.filter(({ id }) => model[id].length > 0).length;
  return Math.round(((detailFields + populatedSections) / 10) * 100);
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
  const search = useSearch();
  const requestedSection = new URLSearchParams(search).get("section");
  const query = useGetPlatformWashModels({ query: { queryKey: getGetPlatformWashModelsQueryKey() } });
  const servicesQuery = useListStandardServiceCatalogItems({
    query: { queryKey: getListStandardServiceCatalogItemsQueryKey() },
  });
  const profileUpdate = useUpdatePlatformWashModel();
  const configurationUpdate = useUpdatePlatformWashModelConfiguration();
  const [section, setSection] = useState<SectionKey>(requestedSection === "pricingRules" ? "pricingRules" : "profile");
  const [profile, setProfile] = useState<PlatformWashModelUpdate | null>(null);
  const [drafts, setDrafts] = useState<ModelEditorData | null>(null);
  const [feedback, setFeedback] = useState("");
  const [feedbackError, setFeedbackError] = useState(false);
  const model = query.data?.find((item) => item.modelCode.toLowerCase() === modelCode.toLowerCase());

  useEffect(() => {
    if (!model) return;
    setProfile({
      modelName: model.modelName,
      description: model.description,
      operatingMethod: model.operatingMethod,
      pricingMethod: model.pricingMethod,
      status: model.status,
    });
    setDrafts(toModelEditorData(model));
  }, [model]);

  if (query.isLoading) return <ModelShell><Panel><ModelLoading /></Panel></ModelShell>;
  if (query.isError) return <ModelShell><Panel><QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} /></Panel></ModelShell>;
  if (!model || (model.modelCode !== "SELF_WASH" && model.modelCode !== "AUTOMATIC_WASH")) {
    return <ModelShell><PageHeading eyebrow="Cấu hình / Mô hình rửa" title="Không tìm thấy mô hình" description={`Không có hồ sơ chuẩn mang mã ${modelCode}.`} /><Link href="/configuration/wash-models" className="inline-flex items-center gap-2 text-xs font-bold text-[#367969]"><ArrowLeft className="h-4 w-4" /> Quay lại danh mục</Link></ModelShell>;
  }
  const activeSection = ARRAY_SECTIONS.find((item) => item.id === section);
  const activeServices = (servicesQuery.data ?? []).filter((item) => item.itemType === "service" && item.status === "active");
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
      profileUpdate.mutate({ modelCode: model.modelCode, data: profile }, {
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
  const pending = profileUpdate.isPending || configurationUpdate.isPending;

  return <ModelShell>
    <div className="mb-3"><Link href="/configuration/wash-models" className="inline-flex items-center gap-2 text-[10px] font-bold text-[#518276] hover:text-[#28675e]" data-testid="link-back-platform-models"><ArrowLeft className="h-3.5 w-3.5" /> Danh mục mô hình</Link></div>
    <div className="model-hero mb-4 flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-end sm:p-6">
      <div className="relative z-[1]">
        <p className="model-kicker">Hồ sơ dữ liệu chuẩn · {model.modelCode}</p>
        <h1 className="mt-2 text-2xl font-bold tracking-[-.045em] text-[#1d3939]">{model.modelName || MODEL_NAMES[model.modelCode]}</h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-[#6b8078]">Mô tả phương pháp, năng lực hỗ trợ và cấu hình vận hành được lưu cho toàn nền tảng.</p>
      </div>
      <span className={`relative z-[1] inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1.5 text-[9px] font-bold ${statusClass(model.status)}`}><i className="h-1.5 w-1.5 rounded-full bg-current" />{statusName(model.status)}</span>
    </div>
    {feedback && <div className="mb-3"><Feedback message={feedback} error={feedbackError} /></div>}
    <div className="model-tabs mb-3" role="tablist" aria-label="Các phần hồ sơ mô hình">
      <button type="button" role="tab" aria-selected={section === "profile"} onClick={() => { setSection("profile"); setFeedback(""); }} data-testid="tab-model-profile">Tổng quan</button>
      {ARRAY_SECTIONS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={section === item.id} onClick={() => { setSection(item.id); setFeedback(""); }} data-testid={`tab-model-${item.id}`}>{item.label}</button>)}
    </div>
    <form onSubmit={submit} className="model-surface p-4 sm:p-5">
      {section === "profile" && profile && <div className="max-w-4xl">
        <SectionHeading title="Thông tin vận hành" description="Các trường mô tả của mô hình chuẩn. Mã mô hình là cố định và không thể thay đổi." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Mã mô hình"><div className="flex h-[38px] items-center rounded-lg border border-[#e0e9e2] bg-[#f6f9f5] px-3 font-mono text-[10px] text-[#648078]">{model.modelCode}</div></Field>
          <Field label="Trạng thái"><select className="model-data-input" value={profile.status} onChange={(event) => setProfile({ ...profile, status: event.target.value as PlatformWashModelUpdate["status"] })} data-testid="select-platform-model-status"><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></Field>
          <Field label="Tên mô hình"><input required maxLength={200} className="model-data-input" value={profile.modelName ?? ""} onChange={(event) => setProfile({ ...profile, modelName: event.target.value })} data-testid="input-platform-model-name" /></Field>
          <Field label="Phương pháp định giá"><input maxLength={500} className="model-data-input" value={profile.pricingMethod ?? ""} onChange={(event) => setProfile({ ...profile, pricingMethod: event.target.value })} data-testid="input-platform-model-pricing-method" /></Field>
          <Field label="Mô tả" className="sm:col-span-2"><textarea rows={3} maxLength={2000} className="model-data-input" value={profile.description ?? ""} onChange={(event) => setProfile({ ...profile, description: event.target.value })} data-testid="input-platform-model-description" /></Field>
          <Field label="Phương pháp vận hành" className="sm:col-span-2"><textarea rows={4} maxLength={2000} className="model-data-input" value={profile.operatingMethod ?? ""} onChange={(event) => setProfile({ ...profile, operatingMethod: event.target.value })} data-testid="input-platform-model-operating-method" /></Field>
        </div>
      </div>}
      {activeSection && !drafts && <ModelLoading label="Đang chuẩn bị biểu mẫu" />}
      {activeSection && drafts && <div className="max-w-6xl">
        <SectionHeading title={activeSection.label} description={activeSection.subtitle} count={`${drafts[activeSection.id].length} mục`} />
        {(activeSection.id === "serviceCompatibilities" || activeSection.id === "pricingRules") && servicesQuery.isLoading && <div className="mb-3 h-12 animate-pulse rounded-lg bg-[#edf3ee]" aria-label="Đang tải danh mục dịch vụ" />}
        {(activeSection.id === "serviceCompatibilities" || activeSection.id === "pricingRules") && servicesQuery.isError && <div className="mb-3"><QueryState loading={false} error={servicesQuery.error} onRetry={() => void servicesQuery.refetch()} /></div>}
        {activeSection.id === "vehicleTypes" && <div className="space-y-3">
          {drafts.vehicleTypes.map((row, index) => <article key={`vehicle-${index}`} className="rounded-xl border border-[#e1e9e2] bg-[#fffefa] p-3.5" data-testid={`editor-row-vehicle-${index}`}>
            <div className="mb-3 flex items-center justify-between"><b className="text-[10px] font-bold text-[#4c685d]">Phương tiện {index + 1}</b><RemoveRowButton onClick={() => removeRow("vehicleTypes", index)} label="Xóa phương tiện" testId={`button-remove-vehicle-${index}`} /></div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Loại phương tiện"><select required className="model-data-input" value={row.vehicleTypeCode} onChange={(event) => patchRow("vehicleTypes", index, { vehicleTypeCode: event.target.value })} data-testid={`select-vehicle-code-${index}`}><option value="">Chọn loại xe</option>{(["MOTORCYCLE", "CAR"] as const).map((code) => <option key={code} value={code} disabled={drafts.vehicleTypes.some((other, otherIndex) => otherIndex !== index && other.vehicleTypeCode === code)}>{vehicleNames[code]} · {code}</option>)}</select></Field>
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
              <Field label="Loại khoang"><select required className="model-data-input" value={row.bayType} onChange={(event) => patchRow("bayRequirements", index, { bayType: event.target.value })} data-testid={`select-bay-type-${index}`}><option value="">Chọn loại khoang</option>{(Object.keys(bayNames) as BayType[]).map((code) => <option key={code} value={code} disabled={drafts.bayRequirements.some((other, otherIndex) => otherIndex !== index && other.bayType === code)}>{bayNames[code]}</option>)}</select></Field>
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
              <Field label="Phương tiện hỗ trợ"><select required className="model-data-input" value={row.vehicleTypeCode} onChange={(event) => patchRow("serviceCompatibilities", index, { vehicleTypeCode: event.target.value })} data-testid={`select-compatibility-vehicle-${index}`}><option value="">Chọn phương tiện</option>{drafts.vehicleTypes.filter((vehicle) => vehicle.vehicleTypeCode && vehicle.isSupported && vehicle.status === "active").map((vehicle) => <option key={vehicle.vehicleTypeCode} value={vehicle.vehicleTypeCode}>{vehicleNames[vehicle.vehicleTypeCode as VehicleCode]}</option>)}</select></Field>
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
              <Field label="Phương tiện"><select className="model-data-input" value={row.vehicleTypeCode} onChange={(event) => patchRow("pricingRules", index, { vehicleTypeCode: event.target.value })} data-testid={`select-pricing-vehicle-${index}`}><option value="">Tất cả phương tiện</option>{drafts.vehicleTypes.filter((vehicle) => vehicle.vehicleTypeCode && vehicle.isSupported && vehicle.status === "active").map((vehicle) => <option key={vehicle.vehicleTypeCode} value={vehicle.vehicleTypeCode}>{vehicleNames[vehicle.vehicleTypeCode as VehicleCode]}</option>)}</select></Field>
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
        <span className="text-[9px] text-[#8a9991]">Thay đổi được lưu trực tiếp vào master data nền tảng.</span>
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
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const permissionsQuery = useListPartnerWashModelPermissions(undefined, {
    query: { queryKey: getListPartnerWashModelPermissionsQueryKey(), refetchOnMount: "always" },
  });
  const createPermission = useCreatePartnerWashModelPermission();
  const updatePermission = useUpdatePartnerWashModelPermission();
  const [partnerId, setPartnerId] = useState("");
  const [search, setSearch] = useState("");
  const [showGrantForm, setShowGrantForm] = useState(false);
  const [grantModel, setGrantModel] = useState<ModelCode>("SELF_WASH");
  const [validFrom, setValidFrom] = useState(new Date().toISOString().slice(0, 10));
  const [validTo, setValidTo] = useState("");
  const [revoking, setRevoking] = useState<PartnerWashModelPermission | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeDate, setRevokeDate] = useState(new Date().toISOString().slice(0, 10));
  const [feedback, setFeedback] = useState("");
  const [isError, setIsError] = useState(false);
  const permissions = permissionsQuery.data?.permissions ?? [];
  const partners = partnersQuery.data ?? [];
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
    setGrantModel("SELF_WASH");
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
        setFeedback(`Đã cấp quyền ${MODEL_NAMES[grantModel]}.`);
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
      <div className="relative z-[1]"><p className="model-kicker">Quản trị nền tảng / Phân quyền</p><h1 className="mt-2 text-2xl font-bold tracking-[-.045em] text-[#1d3939]">Quyền mô hình theo đối tác</h1><p className="mt-2 max-w-2xl text-xs leading-5 text-[#6b8078]">Cấp hoặc thu hồi quyền sử dụng một trong hai mô hình chuẩn. Mọi lần cấp quyền vẫn được lưu trong lịch sử.</p></div>
      <button type="button" onClick={beginGrant} disabled={!partners.length} className="relative z-[1] inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-[#246f64] px-3.5 text-[10px] font-bold text-white hover:bg-[#1c5e56] disabled:opacity-50" data-testid="button-open-grant-model-permission"><Plus className="h-3.5 w-3.5" /> Cấp quyền</button>
    </div>
    {feedback && <div className="mb-3"><Feedback message={feedback} error={isError} /></div>}
    <div className="mb-3 grid gap-2 sm:grid-cols-3">
      <Summary label="Bản ghi lịch sử" value={`${permissions.length}`} detail="Bao gồm cả quyền đã thu hồi" icon={Clock3} />
      <Summary label="Quyền đang hiệu lực" value={`${permissions.filter((item) => item.permissionStatus === "active").length}`} detail="Trạng thái active từ API" icon={BadgeCheck} />
      <Summary label="Đối tác hiện có" value={`${partners.length}`} detail="Chọn đối tác đã được đăng ký" icon={ShieldCheck} />
    </div>
    {showGrantForm && <form onSubmit={grant} className="mb-3 rounded-xl border border-[#cfe2d5] bg-[#f7fbf6] p-4 sm:p-5" data-testid="form-grant-model-permission">
      <div className="mb-4 flex items-start justify-between gap-4"><div><p className="model-kicker">Cấp quyền mới</p><h2 className="mt-1 text-sm font-bold text-[#33534a]">Chọn đối tác và mô hình chuẩn</h2></div><button type="button" onClick={() => setShowGrantForm(false)} className="rounded-md p-1.5 text-[#7d9185] hover:bg-white" aria-label="Đóng biểu mẫu"><X className="h-4 w-4" /></button></div>
      {partnersQuery.isLoading ? <div className="h-10 animate-pulse rounded-md bg-[#e8f0e9]" /> : partnersQuery.isError ? <QueryState loading={false} error={partnersQuery.error} onRetry={() => void partnersQuery.refetch()} /> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Đối tác"><select required value={partnerId} onChange={(event) => setPartnerId(event.target.value)} className="model-data-input" data-testid="select-permission-partner"><option value="">Chọn đối tác</option>{partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName} · {partner.partnerCode}</option>)}</select></Field>
        <Field label="Mô hình"><select value={grantModel} onChange={(event) => setGrantModel(event.target.value as ModelCode)} className="model-data-input" data-testid="select-permission-model"><option value="SELF_WASH">Rửa tự phục vụ</option><option value="AUTOMATIC_WASH">Rửa tự động</option></select></Field>
        <Field label="Có hiệu lực từ"><input required type="date" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} className="model-data-input" data-testid="input-permission-valid-from" /></Field>
        <Field label="Có hiệu lực đến (không bắt buộc)"><input type="date" min={validFrom} value={validTo} onChange={(event) => setValidTo(event.target.value)} className="model-data-input" data-testid="input-permission-valid-to" /></Field>
      </div>}
      <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setShowGrantForm(false)} className="rounded-lg border border-[#d9e5dd] bg-white px-3 py-2 text-[10px] font-bold text-[#648076]">Hủy</button><button type="submit" disabled={createPermission.isPending || partnersQuery.isLoading} className="inline-flex items-center gap-2 rounded-lg bg-[#246f64] px-3.5 py-2 text-[10px] font-bold text-white disabled:opacity-60" data-testid="button-submit-model-permission"><Check className="h-3.5 w-3.5" />{createPermission.isPending ? "Đang cấp…" : "Xác nhận cấp quyền"}</button></div>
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
        : permissionsQuery.isError ? <QueryState loading={false} error={permissionsQuery.error} onRetry={() => void permissionsQuery.refetch()} />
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
