import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CarFront,
  Check,
  ClipboardCheck,
  Pencil,
  Plus,
  Ruler,
  Search,
  ShieldCheck,
  Truck,
} from "lucide-react";
import {
  getGetPlatformWashModelsQueryKey,
  getListVehicleTypeProfilesQueryKey,
  useCreateVehicleTypeProfile,
  useGetPlatformWashModels,
  useListVehicleTypeProfiles,
  useUpdateVehicleTypeProfile,
  type VehicleTypeProfile,
  type VehicleTypeProfileInput,
  type VehicleTypeProfileUpdate,
  type PlatformWashModelConfiguration,
} from "@workspace/api-client-react";
import {
  ActionButton,
  Dialog,
  errorText,
  Feedback,
  FormField,
  Module,
  PageHeading,
  Panel,
  QueryState,
  StatusTag,
  SubmitLabel,
  formatDate,
  isSuperAdmin,
  textInputClass,
  useNotice,
  usePortalAuth,
} from "@/components/portal/PortalPrimitives";

type VehicleClass = VehicleTypeProfileInput["vehicleClass"];
type BodyStyle = VehicleTypeProfileInput["bodyStyle"];
type WashModel = VehicleTypeProfileInput["supportedWashModels"][number];
type VehicleCategory = "2W" | "4W";

const classLabels: Record<VehicleClass, string> = {
  motorcycle: "2W · Hai bánh",
  car: "4W · Ô tô",
  commercial: "4W · Thương mại",
};

const bodyStylesByCategory: Record<VehicleCategory, { value: BodyStyle; label: string }[]> = {
  "2W": [
    { value: "standard_motorcycle", label: "Xe số / xe côn" },
    { value: "scooter", label: "Xe tay ga" },
    { value: "sport_motorcycle", label: "Mô tô phân khối lớn" },
  ],
  "4W": [
    { value: "sedan", label: "Sedan" },
    { value: "hatchback", label: "Hatchback" },
    { value: "coupe", label: "Coupe" },
    { value: "suv", label: "SUV / Crossover" },
    { value: "mpv", label: "MPV" },
    { value: "pickup", label: "Bán tải" },
    { value: "van", label: "Van / Minibus 4 bánh" },
    { value: "light_truck", label: "Xe tải nhẹ 4 bánh" },
    { value: "other", label: "Khác" },
  ],
};

const bodyStylesByClass: Record<VehicleClass, { value: BodyStyle; label: string }[]> = {
  motorcycle: [
    { value: "standard_motorcycle", label: "Xe số / xe côn" },
    { value: "scooter", label: "Xe tay ga" },
    { value: "sport_motorcycle", label: "Mô tô phân khối lớn" },
  ],
  car: [
    { value: "sedan", label: "Sedan" },
    { value: "hatchback", label: "Hatchback" },
    { value: "coupe", label: "Coupe" },
    { value: "suv", label: "SUV / Crossover" },
    { value: "mpv", label: "MPV" },
    { value: "other", label: "Khác" },
  ],
  commercial: [
    { value: "pickup", label: "Bán tải" },
    { value: "van", label: "Van / minibus" },
    { value: "light_truck", label: "Xe tải nhẹ" },
    { value: "heavy_truck", label: "Xe tải nặng" },
    { value: "bus", label: "Xe khách / xe buýt" },
    { value: "other", label: "Khác" },
  ],
};

const bodyStyleLabels = new Map(
  Object.values(bodyStylesByClass).flat().map(({ value, label }) => [value, label]),
);

function categoryForClass(vehicleClass: VehicleClass): VehicleCategory {
  return vehicleClass === "motorcycle" ? "2W" : "4W";
}

function classForBodyStyle(category: VehicleCategory, style: BodyStyle): VehicleClass {
  if (category === "2W") return "motorcycle";
  return ["pickup", "van", "light_truck", "heavy_truck", "bus"].includes(style) ? "commercial" : "car";
}

function bodyStyleLabel(style: BodyStyle) {
  return bodyStyleLabels.get(style) ?? "Khác";
}

function washModelName(models: PlatformWashModelConfiguration[], code: string) {
  return models.find((model) => model.modelCode === code)?.modelName ?? code;
}

const emptyForm = (): VehicleTypeProfileInput => ({
  typeCode: "",
  typeName: "",
  vehicleClass: "car",
  washTypeCode: "CAR",
  bodyStyle: "sedan",
  description: "",
  seatCountMin: null,
  seatCountMax: null,
  lengthMm: null,
  widthMm: null,
  heightMm: null,
  maxPayloadKg: null,
  maxGrossWeightKg: null,
  supportedWashModels: [],
  requiresManualInspection: false,
  oversized: false,
  handlingNotes: "",
  status: "active",
  effectiveFrom: null,
  effectiveTo: null,
  sortOrder: 0,
});

function toForm(profile: VehicleTypeProfile): VehicleTypeProfileInput {
  return {
    typeCode: profile.typeCode,
    typeName: profile.typeName,
    vehicleClass: profile.vehicleClass,
    washTypeCode: profile.washTypeCode,
    bodyStyle: profile.bodyStyle,
    description: profile.description,
    seatCountMin: profile.seatCountMin,
    seatCountMax: profile.seatCountMax,
    lengthMm: profile.lengthMm,
    widthMm: profile.widthMm,
    heightMm: profile.heightMm,
    maxPayloadKg: profile.maxPayloadKg,
    maxGrossWeightKg: profile.maxGrossWeightKg,
    supportedWashModels: [...profile.supportedWashModels],
    requiresManualInspection: profile.requiresManualInspection,
    oversized: profile.oversized,
    handlingNotes: profile.handlingNotes,
    status: profile.status,
    effectiveFrom: profile.effectiveFrom,
    effectiveTo: profile.effectiveTo,
    sortOrder: profile.sortOrder,
  };
}

function StatCard({ label, value, caption, icon }: { label: string; value: number; caption: string; icon: ReactNode }) {
  return (
    <Panel className="p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#7c8d89]">{label}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-[-.05em] text-[#243d3f]">{value}</p>
        </div>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eaf3f0] text-[#377d76]">{icon}</span>
      </div>
      <p className="mt-2 text-[10px] text-[#899792]">{caption}</p>
    </Panel>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[#e5ece9] bg-[#fbfdfb] px-3 py-2.5">
      <p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#82918d]">{label}</p>
      <p className="mt-1.5 text-xs font-semibold text-[#3c5958]">{value}</p>
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  unit: string;
  onChange: (value: number | null) => void;
}) {
  return (
    <FormField label={label} hint={unit}>
      <input
        type="number"
        min={min}
        max={max}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}
        className={textInputClass()}
      />
    </FormField>
  );
}

function VehicleTypeForm({
  editing,
  value,
  onChange,
  onSubmit,
  onCancel,
  pending,
  message,
  error,
  washModels,
}: {
  editing: boolean;
  value: VehicleTypeProfileInput;
  onChange: (next: VehicleTypeProfileInput) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  pending: boolean;
  message: string;
  error: boolean;
  washModels: PlatformWashModelConfiguration[];
}) {
  const set = <K extends keyof VehicleTypeProfileInput>(key: K, next: VehicleTypeProfileInput[K]) =>
    onChange({ ...value, [key]: next });

  const changeCategory = (category: VehicleCategory) => {
    const vehicleClass: VehicleClass = category === "2W" ? "motorcycle" : "car";
    const washTypeCode = vehicleClass === "motorcycle" ? "MOTORCYCLE" : "CAR";
    const bodyStyle = bodyStylesByCategory[category][0]!.value;
    onChange({ ...value, vehicleClass, washTypeCode, bodyStyle });
  };

  const toggleWashModel = (model: WashModel, checked: boolean) => {
    const selected = value.supportedWashModels.filter((item) => item !== model);
    if (checked) selected.push(model);
    set("supportedWashModels", selected);
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <p className="text-xs leading-5 text-[#718481]">
        Danh mục cấp 1 chỉ gồm 2W và 4W; cấp 2 là kiểu xe cụ thể. Category không quyết định xe dùng tự rửa hay tự động — trạm phải có mô hình, khoang và thiết bị tương thích.
      </p>

      <section className="space-y-3">
        <SectionTitle title="Thông tin định danh" step="01" />
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Mã loại xe" hint={editing ? "Mã đã tạo không thể đổi." : "Ví dụ: CAR-SUV-MID"}>
            <input
              required
              minLength={2}
              maxLength={50}
              disabled={editing}
              value={value.typeCode}
              onChange={(event) => set("typeCode", event.target.value.toUpperCase().replace(/\s+/g, "-"))}
              className={`${textInputClass()} font-mono uppercase disabled:bg-[#f3f6f4]`}
              data-testid="input-vehicle-type-code"
            />
          </FormField>
          <FormField label="Tên hiển thị">
            <input
              required
              minLength={2}
              maxLength={150}
              value={value.typeName}
              onChange={(event) => set("typeName", event.target.value)}
              className={textInputClass()}
              placeholder="SUV cỡ trung"
              data-testid="input-vehicle-type-name"
            />
          </FormField>
          <FormField label="Vehicle Category · Cấp 1" hint="Chỉ có hai nhóm danh mục: 2W và 4W.">
            <select
              value={categoryForClass(value.vehicleClass)}
              onChange={(event) => changeCategory(event.target.value as VehicleCategory)}
              className={textInputClass()}
              data-testid="select-vehicle-class"
            >
              <option value="2W">TWO_WHEELS · 2W · Phương tiện hai bánh</option>
              <option value="4W">FOUR_WHEELS · 4W · Phương tiện bốn bánh</option>
            </select>
          </FormField>
          <FormField label="Vehicle Type · Cấp 2" hint="Ví dụ: xe tay ga, Sedan, SUV, bán tải.">
            <select
              value={value.bodyStyle}
              onChange={(event) => {
                const bodyStyle = event.target.value as BodyStyle;
                const vehicleClass = classForBodyStyle(categoryForClass(value.vehicleClass), bodyStyle);
                onChange({ ...value, bodyStyle, vehicleClass, washTypeCode: vehicleClass === "motorcycle" ? "MOTORCYCLE" : "CAR" });
              }}
              className={textInputClass()}
              data-testid="select-vehicle-body-style"
            >
              {!bodyStylesByCategory[categoryForClass(value.vehicleClass)].some((item) => item.value === value.bodyStyle) && (
                <option value={value.bodyStyle}>{bodyStyleLabel(value.bodyStyle)} · dữ liệu cũ, cần xác minh số bánh</option>
              )}
              {bodyStylesByCategory[categoryForClass(value.vehicleClass)].map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </FormField>
          <FormField label="Mã phân loại vận hành hiện có" hint="Ánh xạ tương thích dữ liệu cũ; không phải Wash Model.">
            <input
              readOnly
              value={value.washTypeCode === "MOTORCYCLE" ? "MOTORCYCLE · Xe máy" : "CAR · Ô tô / xe thương mại"}
              className={`${textInputClass()} bg-[#f3f7f5] text-[#5f7773]`}
              data-testid="input-wash-type-code"
            />
          </FormField>
          <FormField label="Thứ tự hiển thị">
            <input
              type="number"
              min={0}
              value={value.sortOrder}
              onChange={(event) => set("sortOrder", Math.max(0, Number(event.target.value) || 0))}
              className={textInputClass()}
              data-testid="input-vehicle-type-sort-order"
            />
          </FormField>
          <div className="sm:col-span-2">
            <FormField label="Mô tả">
              <textarea
                maxLength={1000}
                rows={2}
                value={value.description}
                onChange={(event) => set("description", event.target.value)}
                className={`${textInputClass()} resize-y`}
                placeholder="Đặc điểm nhận biết và phạm vi áp dụng"
                data-testid="textarea-vehicle-type-description"
              />
            </FormField>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <SectionTitle title="Thông số tiếp nhận" step="02" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <NumberField label="Số chỗ tối thiểu" value={value.seatCountMin} min={1} max={100} unit="chỗ" onChange={(next) => set("seatCountMin", next)} />
          <NumberField label="Số chỗ tối đa" value={value.seatCountMax} min={1} max={100} unit="chỗ" onChange={(next) => set("seatCountMax", next)} />
          <NumberField label="Chiều dài tối đa" value={value.lengthMm} min={1} max={30000} unit="mm" onChange={(next) => set("lengthMm", next)} />
          <NumberField label="Chiều rộng tối đa" value={value.widthMm} min={1} max={6000} unit="mm" onChange={(next) => set("widthMm", next)} />
          <NumberField label="Chiều cao tối đa" value={value.heightMm} min={1} max={8000} unit="mm" onChange={(next) => set("heightMm", next)} />
          <NumberField label="Tải trọng hàng" value={value.maxPayloadKg} min={1} max={100000} unit="kg" onChange={(next) => set("maxPayloadKg", next)} />
          <NumberField label="Khối lượng toàn bộ" value={value.maxGrossWeightKg} min={1} max={100000} unit="kg" onChange={(next) => set("maxGrossWeightKg", next)} />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <ToggleCard
            checked={value.oversized}
            onChange={(checked) => set("oversized", checked)}
            title="Xe vượt chuẩn kích thước"
            description="Cần xác nhận kích thước khoang trước khi nhận xe."
            testId="toggle-vehicle-oversized"
          />
          <ToggleCard
            checked={value.requiresManualInspection}
            onChange={(checked) => set("requiresManualInspection", checked)}
            title="Bắt buộc kiểm tra thủ công"
            description="Nhân viên cần kiểm tra điều kiện xe trước khi rửa."
            testId="toggle-vehicle-manual-inspection"
          />
        </div>
      </section>

      <section className="space-y-3">
        <SectionTitle title="Mô hình rửa và hiệu lực" step="03" />
        <div className="rounded-lg border border-[#e3ebe7] bg-[#fbfdfb] p-3">
          <p className="text-[10px] font-semibold text-[#385052]">Mô hình có thể hỗ trợ</p>
          <p className="mt-1 text-[10px] leading-4 text-[#82918d]">Đây là khả năng ở cấp danh mục. Site chỉ nhận xe khi cấu hình Wash Model, bay và thiết bị thực tế tương thích.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {washModels.filter((model) => model.status === "active" && model.approvalStatus === "approved").map((washModel) => {
              const model = washModel.modelCode as WashModel;
              return (
              <label key={model} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition ${value.supportedWashModels.includes(model) ? "border-[#9bc8b9] bg-[#edf7f2] text-[#326c5a]" : "border-[#dfe8e4] bg-white text-[#788985]"}`}>
                <input
                  type="checkbox"
                  checked={value.supportedWashModels.includes(model)}
                  onChange={(event) => toggleWashModel(model, event.target.checked)}
                  className="accent-[#176c70]"
                  data-testid={`checkbox-wash-model-${model}`}
                />
                {washModel.modelName}
              </label>
              );
            })}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Có hiệu lực từ">
            <input type="date" value={value.effectiveFrom ?? ""} onChange={(event) => set("effectiveFrom", event.target.value || null)} className={textInputClass()} data-testid="input-vehicle-type-effective-from" />
          </FormField>
          <FormField label="Có hiệu lực đến">
            <input type="date" value={value.effectiveTo ?? ""} onChange={(event) => set("effectiveTo", event.target.value || null)} className={textInputClass()} data-testid="input-vehicle-type-effective-to" />
          </FormField>
          <FormField label="Trạng thái">
            <select value={value.status} onChange={(event) => set("status", event.target.value as VehicleTypeProfileInput["status"])} className={textInputClass()} data-testid="select-vehicle-type-status">
              <option value="active">Đang hoạt động</option>
              <option value="suspended">Tạm ngưng</option>
            </select>
          </FormField>
        </div>
        <FormField label="Lưu ý vận hành" hint="Ví dụ: giới hạn khoang, phụ kiện nóc xe hoặc vị trí cần che chắn.">
          <textarea
            maxLength={1000}
            rows={2}
            value={value.handlingNotes}
            onChange={(event) => set("handlingNotes", event.target.value)}
            className={`${textInputClass()} resize-y`}
            data-testid="textarea-vehicle-type-handling-notes"
          />
        </FormField>
      </section>

      {message && <Feedback message={message} error={error} />}
      <div className="flex flex-wrap justify-end gap-2 border-t border-[#e7eeeb] pt-4">
        <ActionButton kind="secondary" onClick={onCancel}>Hủy</ActionButton>
        <ActionButton type="submit" disabled={pending || value.supportedWashModels.length === 0} testId="button-submit-vehicle-type">
          <SubmitLabel pending={pending}>{editing ? "Lưu loại xe" : "Tạo loại xe"}</SubmitLabel>
        </ActionButton>
      </div>
    </form>
  );
}

function SectionTitle({ title, step }: { title: string; step: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-[#e7eeeb] pb-2">
      <span className="font-mono text-[9px] font-bold text-[#559087]">{step}</span>
      <h3 className="text-xs font-semibold text-[#30494a]">{title}</h3>
    </div>
  );
}

function ToggleCard({
  checked,
  onChange,
  title,
  description,
  testId,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  description: string;
  testId: string;
}) {
  return (
    <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition ${checked ? "border-[#a7cdbd] bg-[#f2f8f4]" : "border-[#e3ebe7] bg-white"}`}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 accent-[#176c70]" data-testid={testId} />
      <span>
        <span className="block text-[11px] font-semibold text-[#405a57]">{title}</span>
        <span className="mt-1 block text-[10px] leading-4 text-[#82918d]">{description}</span>
      </span>
    </label>
  );
}

export default function VehicleTypesPage() {
  const client = useQueryClient();
  const { auth, query: authQuery } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const query = useListVehicleTypeProfiles({
    query: { queryKey: getListVehicleTypeProfilesQueryKey(), enabled: admin },
  });
  const washModelsQuery = useGetPlatformWashModels({
    query: { queryKey: getGetPlatformWashModelsQueryKey(), enabled: admin },
  });
  const create = useCreateVehicleTypeProfile();
  const update = useUpdateVehicleTypeProfile();
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | VehicleCategory>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "suspended">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<VehicleTypeProfile | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<VehicleTypeProfileInput>(emptyForm());
  const [formMessage, setFormMessage] = useState("");
  const [formError, setFormError] = useState(false);
  const { notice, setNotice } = useNotice();
  const profiles = query.data ?? [];
  const filtered = useMemo(() => profiles.filter((profile) => {
    const text = `${profile.typeCode} ${profile.typeName} ${profile.description} ${profile.bodyStyle}`.toLowerCase();
    return text.includes(search.trim().toLowerCase()) &&
      (categoryFilter === "all" || categoryForClass(profile.vehicleClass) === categoryFilter) &&
      (statusFilter === "all" || profile.status === statusFilter);
  }), [profiles, search, categoryFilter, statusFilter]);
  const selected = filtered.find((profile) => profile.id === selectedId) ?? filtered[0] ?? null;
  const activeCount = profiles.filter((profile) => profile.status === "active").length;
  const oversizedCount = profiles.filter((profile) => profile.oversized).length;
  const categoryCounts = {
    "2W": profiles.filter((profile) => categoryForClass(profile.vehicleClass) === "2W").length,
    "4W": profiles.filter((profile) => categoryForClass(profile.vehicleClass) === "4W").length,
  };

  const startCreate = () => {
    setNotice({ message: "" });
    setFormMessage("");
    setFormError(false);
    setEditing(null);
    setForm(emptyForm());
    setFormOpen(true);
  };

  const startEdit = (profile: VehicleTypeProfile) => {
    setNotice({ message: "" });
    setFormMessage("");
    setFormError(false);
    setEditing(profile);
    setForm(toForm(profile));
    setFormOpen(true);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormMessage("");
    setFormError(false);
    if (form.seatCountMin !== null && form.seatCountMax !== null && form.seatCountMax < form.seatCountMin) {
      setFormMessage("Số chỗ tối đa phải bằng hoặc lớn hơn số chỗ tối thiểu.");
      setFormError(true);
      return;
    }
    if (form.effectiveFrom && form.effectiveTo && form.effectiveTo < form.effectiveFrom) {
      setFormMessage("Ngày kết thúc hiệu lực không thể sớm hơn ngày bắt đầu.");
      setFormError(true);
      return;
    }
    if (form.supportedWashModels.length === 0) {
      setFormMessage("Chọn ít nhất một mô hình rửa được phép.");
      setFormError(true);
      return;
    }

    const onSuccess = (profile: VehicleTypeProfile) => {
      void client.invalidateQueries({ queryKey: getListVehicleTypeProfilesQueryKey() });
      setSelectedId(profile.id);
      setFormOpen(false);
      setNotice({ message: editing ? "Đã cập nhật hồ sơ loại xe." : "Đã tạo hồ sơ loại xe." });
    };
    const onError = (error: unknown) => {
      setFormMessage(`Không thể lưu hồ sơ loại xe. ${errorText(error)}`);
      setFormError(true);
    };

    if (editing) {
      const { typeCode, ...data } = form;
      void typeCode;
      update.mutate({ id: editing.id, data: data as VehicleTypeProfileUpdate }, { onSuccess, onError });
    } else {
      create.mutate({ data: form }, { onSuccess, onError });
    }
  };

  return (
    <Module>
      <PageHeading
        eyebrow="Master data / Vehicle configuration"
        title="Vehicle Types"
        description="Danh mục phân cấp: 2W / 4W → loại xe cụ thể. Khả năng rửa thực tế được quyết định tại từng Site theo Wash Model, bay và thiết bị."
        action={admin ? <ActionButton onClick={startCreate} testId="button-create-vehicle-type"><Plus className="h-4 w-4" />Thêm loại xe</ActionButton> : undefined}
      />
      {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
      <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#eadfbd] bg-[#fffaf0] px-3.5 py-3 text-[11px] leading-5 text-[#79683d]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <p><b>Quy tắc phân loại:</b> 2W và 4W là Vehicle Category, không phải Wash Model. Xe tải nặng hoặc xe khách nhiều hơn 4 bánh cần xác minh và mở rộng danh mục riêng; không được mặc định xem là 4W.</p>
      </div>
      {!admin ? (
        <Panel className="p-8 text-center">
          <p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền quản trị loại xe"}</p>
          <p className="mt-1 text-xs text-[#7b8e8c]">Danh mục Vehicle Types chỉ dành cho Super Admin.</p>
        </Panel>
      ) : (
        <>
          <section className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Tổng quan loại xe">
            <StatCard label="Tổng loại xe" value={profiles.length} caption="Hồ sơ master đã khai báo" icon={<CarFront className="h-4 w-4" />} />
            <StatCard label="Đang hoạt động" value={activeCount} caption="Được phép chọn trong cấu hình" icon={<Check className="h-4 w-4" />} />
            <StatCard label="Vehicle Category" value={2} caption="2W · phương tiện hai bánh / 4W · phương tiện bốn bánh" icon={<Truck className="h-4 w-4" />} />
            <StatCard label="Cần kiểm tra kích thước" value={oversizedCount} caption="Xe vượt chuẩn hoặc cần xác nhận" icon={<Ruler className="h-4 w-4" />} />
          </section>

          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(360px,.75fr)]">
            <Panel className="overflow-hidden">
              <div className="border-b border-[#e5ece9] px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#2c4547]">Danh mục loại xe</h2>
                    <p className="mt-1 text-[11px] text-[#82918f]">{filtered.length} / {profiles.length} hồ sơ · dữ liệu master trên server</p>
                  </div>
                  <label className="relative w-full sm:max-w-xs">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" />
                    <input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm mã, tên hoặc mô tả" aria-label="Tìm loại xe" data-testid="input-search-vehicle-types" />
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-[#e3ebe7] bg-[#f7faf8] p-1" role="tablist" aria-label="Vehicle Category">
                    {([
                      { value: "all", label: "Tất cả", count: profiles.length },
                      { value: "2W", label: "2W · Hai bánh", count: categoryCounts["2W"] },
                      { value: "4W", label: "4W · Bốn bánh", count: categoryCounts["4W"] },
                    ] as const).map((tab) => (
                      <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={categoryFilter === tab.value}
                        onClick={() => setCategoryFilter(tab.value)}
                        className={`rounded-md px-3 py-2 text-[10px] font-semibold transition ${categoryFilter === tab.value ? "bg-white text-[#28675e] shadow-sm" : "text-[#788985] hover:text-[#385b55]"}`}
                        data-testid={`tab-vehicle-category-${tab.value}`}
                      >
                        {tab.label} <span className="ml-1 font-mono opacity-70">{tab.count}</span>
                      </button>
                    ))}
                  </div>
                  <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "all" | "active" | "suspended")} className={`${textInputClass()} sm:max-w-[190px]`} aria-label="Lọc theo trạng thái" data-testid="select-filter-vehicle-status">
                    <option value="all">Tất cả trạng thái</option>
                    <option value="active">Đang hoạt động</option>
                    <option value="suspended">Tạm ngưng</option>
                  </select>
                </div>
              </div>
              {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} />
                : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} />
                  : filtered.length ? (
                    <div className="divide-y divide-[#edf1ef]" data-testid="vehicle-type-list">
                      {filtered.map((profile) => (
                        <button
                          key={profile.id}
                          type="button"
                          onClick={() => setSelectedId(profile.id)}
                          aria-pressed={selected?.id === profile.id}
                          className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition sm:px-5 ${selected?.id === profile.id ? "bg-[#edf7f3]" : "bg-white hover:bg-[#f8fbf9]"}`}
                          data-testid={`vehicle-type-row-${profile.id}`}
                        >
                          <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${selected?.id === profile.id ? "bg-[#d9eee4] text-[#3b8174]" : "bg-[#eef3f0] text-[#718983]"}`}>
                            {profile.vehicleClass === "commercial" ? <Truck className="h-4 w-4" /> : <CarFront className="h-4 w-4" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-xs font-semibold text-[#30494a]">{profile.typeName}</span>
                              <StatusTag value={profile.status} />
                            </span>
                            <span className="mt-1 block font-mono text-[10px] text-[#8a9995]">{profile.typeCode} · {categoryForClass(profile.vehicleClass)} · {classLabels[profile.vehicleClass]} · {bodyStyleLabel(profile.bodyStyle)}</span>
                            <span className="mt-1.5 flex flex-wrap gap-1">
                              {profile.supportedWashModels.map((model) => <span key={model} className="rounded-full bg-[#eef5f2] px-2 py-0.5 text-[9px] font-medium text-[#5e7772]">{washModelName(washModelsQuery.data ?? [], model)}</span>)}
                              {profile.oversized && <span className="rounded-full bg-[#fff6e7] px-2 py-0.5 text-[9px] font-medium text-[#8a6b29]">Kiểm tra kích thước</span>}
                            </span>
                          </span>
                          <span className="hidden shrink-0 text-right text-[10px] text-[#82918d] md:block">
                            {profile.lengthMm ? `${profile.lengthMm.toLocaleString("vi-VN")} × ${profile.widthMm?.toLocaleString("vi-VN") ?? "—"} × ${profile.heightMm?.toLocaleString("vi-VN") ?? "—"} mm` : "Chưa khai báo kích thước"}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <QueryState loading={false} onRetry={() => void query.refetch()} empty emptyTitle={search || categoryFilter !== "all" || statusFilter !== "all" ? "Không tìm thấy loại xe phù hợp" : "Chưa có loại xe trong danh mục"} />
                  )}
            </Panel>

            <Panel className="overflow-hidden">
              {selected ? (
                <>
                  <div className="bg-[linear-gradient(125deg,#eef6f2_0%,#f8fbf8_100%)] p-4 sm:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#51877b]">Vehicle type profile</p>
                        <h2 className="mt-1 truncate text-lg font-semibold tracking-tight text-[#263f41]">{selected.typeName}</h2>
                        <p className="mt-1 font-mono text-[10px] text-[#7c918b]">{selected.typeCode}</p>
                      </div>
                      <button type="button" onClick={() => startEdit(selected)} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#cbdad7] bg-white px-3 text-[11px] font-semibold text-[#31575a] hover:bg-[#f2f8f5]" data-testid="button-edit-vehicle-type">
                        <Pencil className="h-3.5 w-3.5" />Sửa
                      </button>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <StatusTag value={selected.status} />
                      <span className="rounded-full border border-[#d8e5df] bg-white/80 px-2.5 py-1 text-[10px] font-semibold text-[#59736e]">{categoryForClass(selected.vehicleClass)} · {classLabels[selected.vehicleClass]}</span>
                      <span className="rounded-full border border-[#d8e5df] bg-white/80 px-2.5 py-1 text-[10px] font-semibold text-[#59736e]">{bodyStyleLabel(selected.bodyStyle)}</span>
                    </div>
                    {selected.description && <p className="mt-3 text-xs leading-5 text-[#718481]">{selected.description}</p>}
                    {["heavy_truck", "bus"].includes(selected.bodyStyle) && <p className="mt-3 rounded-lg border border-[#eadfbd] bg-[#fffaf0] px-3 py-2 text-[10px] leading-4 text-[#79683d]">Loại xe dữ liệu cũ này có thể có hơn 4 bánh. Xác minh cấu hình bánh trước khi dùng trong phân nhóm 4W.</p>}
                  </div>
                  <div className="space-y-4 p-4 sm:p-5">
                    <section>
                      <SectionTitle title="Thông số phương tiện" step="01" />
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <Metric label="Vehicle Category" value={categoryForClass(selected.vehicleClass) === "2W" ? "TWO_WHEELS · 2W" : "FOUR_WHEELS · 4W"} />
                        <Metric label="Mã tương thích dữ liệu cũ" value={selected.washTypeCode} />
                        <Metric label="Số chỗ" value={selected.seatCountMin || selected.seatCountMax ? `${selected.seatCountMin ?? "—"}–${selected.seatCountMax ?? "—"}` : "Chưa khai báo"} />
                        <Metric label="D × R × C" value={selected.lengthMm ? `${selected.lengthMm.toLocaleString("vi-VN")} × ${selected.widthMm?.toLocaleString("vi-VN") ?? "—"} × ${selected.heightMm?.toLocaleString("vi-VN") ?? "—"} mm` : "Chưa khai báo"} />
                        <Metric label="Tải trọng hàng" value={selected.maxPayloadKg ? `${selected.maxPayloadKg.toLocaleString("vi-VN")} kg` : "Không áp dụng"} />
                        <Metric label="Khối lượng toàn bộ" value={selected.maxGrossWeightKg ? `${selected.maxGrossWeightKg.toLocaleString("vi-VN")} kg` : "Chưa khai báo"} />
                        <Metric label="Thứ tự" value={String(selected.sortOrder)} />
                      </div>
                    </section>
                    <section>
                      <SectionTitle title="Mô hình có thể hỗ trợ" step="02" />
                      <div className="mt-2 flex flex-wrap gap-2">
                        {selected.supportedWashModels.map((model) => <span key={model} className="inline-flex items-center gap-1.5 rounded-lg border border-[#dce9e2] bg-[#f6faf7] px-2.5 py-2 text-[10px] font-medium text-[#54736b]"><ShieldCheck className="h-3.5 w-3.5 text-[#388379]" />{washModelName(washModelsQuery.data ?? [], model)}</span>)}
                        {!selected.supportedWashModels.length && <p className="text-xs text-[#8a9995]">Chưa có mô hình rửa được chọn.</p>}
                      </div>
                    </section>
                    <section>
                      <SectionTitle title="Điều kiện vận hành" step="03" />
                      <div className="mt-2 space-y-2">
                        <div className="flex items-start gap-2 rounded-lg border border-[#e6ece8] p-2.5 text-[10px]">
                          {selected.oversized || selected.requiresManualInspection ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a67b2b]" /> : <ClipboardCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#488575]" />}
                          <div>
                            <p className="font-semibold text-[#465f5c]">{selected.oversized ? "Xe vượt chuẩn kích thước" : "Kích thước tiêu chuẩn"}</p>
                            <p className="mt-0.5 text-[#82918d]">{selected.requiresManualInspection ? "Bắt buộc kiểm tra thủ công trước khi nhận xe." : "Không yêu cầu kiểm tra bổ sung theo loại xe."}</p>
                          </div>
                        </div>
                        {selected.handlingNotes && <p className="rounded-lg bg-[#f7faf8] p-3 text-xs leading-5 text-[#6c807c]">{selected.handlingNotes}</p>}
                      </div>
                    </section>
                    <div className="grid grid-cols-2 gap-2 border-t border-[#e7eeeb] pt-3 text-[10px] text-[#83918d]">
                      <span>Hiệu lực từ: <b className="font-medium text-[#566f6b]">{formatDate(selected.effectiveFrom)}</b></span>
                      <span>Hiệu lực đến: <b className="font-medium text-[#566f6b]">{formatDate(selected.effectiveTo)}</b></span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex min-h-64 flex-col items-center justify-center p-7 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf5f2] text-[#568b80]"><CarFront className="h-5 w-5" /></span>
                  <h2 className="mt-3 text-sm font-semibold text-[#385456]">Chọn một hồ sơ loại xe</h2>
                  <p className="mt-1 max-w-xs text-xs leading-5 text-[#82918d]">Xem nhóm, kích thước, tải trọng và khả năng nhận xe trước khi phân công dịch vụ.</p>
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
      {formOpen && (
        <Dialog title={editing ? "Cập nhật loại xe" : "Tạo loại xe"} onClose={() => setFormOpen(false)}>
          <VehicleTypeForm
            editing={Boolean(editing)}
            value={form}
            onChange={setForm}
            onSubmit={submit}
            onCancel={() => setFormOpen(false)}
            pending={create.isPending || update.isPending}
            message={formMessage}
            error={formError}
            washModels={washModelsQuery.data ?? []}
          />
        </Dialog>
      )}
    </Module>
  );
}
