import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListServiceAddonsQueryKey,
  getListServiceCategoriesQueryKey,
  getListServiceMasterQueryKey,
  getListMasterCatalogItemsQueryKey,
  getReviewServiceCompatibilityQueryKey,
  useListMasterCatalogItems,
  useReviewServiceCompatibility,
  getListAvailableWashModelsQueryKey,
  useListAvailableWashModels,
  useCreateServiceAddon,
  useCreateServiceCategory,
  useCreateServiceMaster,
  useListServiceAddons,
  useListServiceCategories,
  useListServiceMaster,
  useUpdateServiceAddon,
  useUpdateServiceCategory,
  useUpdateServiceMaster,
  type ServiceAddon,
  type ServiceAddonInput,
  type ServiceCategory,
  type ServiceCategoryInput,
  type ServiceCategoryUpdate,
  type ServiceMaster,
  type ServiceMasterInput,
} from "@workspace/api-client-react";
import { Check, Edit3, Plus, Search, X } from "lucide-react";
import {
  ActionButton,
  Feedback,
  FormField,
  Module,
  PageHeading,
  Panel,
  QueryState,
  useSchemaReadinessRefresh,
  StatusTag,
  SubmitLabel,
  textInputClass,
} from "@/components/portal/PortalPrimitives";

type Tab = "categories" | "services" | "addons";
const tabs: Array<{ id: Tab; label: string; helper: string }> = [
  { id: "categories", label: "Nhóm dịch vụ", helper: "Chuẩn hóa nhóm và thứ tự hiển thị cho toàn mạng lưới." },
  { id: "services", label: "Dịch vụ chuẩn", helper: "Thông tin master, quy trình, yêu cầu nguồn lực và tương thích xe." },
  { id: "addons", label: "Add-on", helper: "Dịch vụ bổ sung, giá mặc định và quy tắc ghép hợp lệ." },
];

const serviceTypes = [
  ["primary", "Dịch vụ chính"],
  ["add_on", "Dịch vụ bổ sung"],
  ["other", "Khác"],
] as const;
const serviceGroups = [
  ["wash", "Rửa xe"],
  ["care", "Chăm sóc xe"],
  ["detailing", "Detailing"],
  ["other", "Khác"],
] as const;

function messageFrom(error: unknown) {
  return error instanceof Error
    ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "")
    : "Không thể lưu dữ liệu.";
}

function emptyCategory(): ServiceCategoryInput {
  return { categoryCode: "", categoryName: "", description: "", parentId: null, sortOrder: 0 };
}

function emptyService(): ServiceMasterInput {
  return {
    code: "",
    name: "",
    description: "",
    status: "active",
    categoryId: null,
    englishName: "",
    shortName: "",
    customerDescription: "",
    imageUrl: "",
    serviceType: "primary",
    serviceGroup: "wash",
    isStandalone: true,
    isPackageEligible: true,
    isCustomerSelectable: true,
    requiresStaff: true,
    requiresBay: true,
    requiresEquipment: false,
    requiresAppointment: false,
    requiresQc: false,
    standardDurationMinutes: 30,
    minimumDurationMinutes: 10,
    maximumDurationMinutes: 90,
    requiredStaffCount: 1,
    requiredSkillLevel: "standard",
    operationMethod: "manual",
    safetyInstructions: "",
    customerInstructions: "",
    displayOrder: 0,
    tags: [],
    effectiveFrom: new Date().toISOString().slice(0, 10),
    effectiveTo: null,
    compatibilities: [],
  };
}

function emptyAddon(): ServiceAddonInput {
  return {
    addonCode: "",
    addonName: "",
    englishName: "",
    categoryId: null,
    description: "",
    imageUrl: "",
    status: "active",
    durationMinutes: null,
    requiresStaff: false,
    requiresBay: false,
    requiresEquipment: false,
    requiresQc: false,
    defaultPrice: 0,
    pricingMethod: "fixed",
    allowDiscount: true,
    packageEligible: true,
    isOptional: true,
    isMandatory: false,
    maxQuantity: 1,
    selectionStage: "order",
    compatibleServiceIds: [],
    washModelCodes: [],
    vehicleTypeCodes: [],
  };
}

function Fieldset({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className="space-y-3 rounded-xl border border-[#e3ece9] bg-[#fbfdfc] p-3"><legend className="px-1 text-xs font-bold text-[#385052]">{title}</legend>{children}</fieldset>;
}

function CheckOption({ checked, label, onChange }: { checked: boolean; label: string; onChange: (checked: boolean) => void }) {
  return <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#e0e9e6] bg-white px-2.5 py-2 text-xs text-[#526c69]">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="accent-[#176c70]" />
    <span>{label}</span>
  </label>;
}

function CheckboxGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-2 sm:grid-cols-2">{children}</div>;
}

export default function ServiceConfigurationPage({ initialTab = "services" }: { initialTab?: Tab }) {
  const cache = useQueryClient();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [addonId, setAddonId] = useState<string | null>(null);
  const [categoryDraft, setCategoryDraft] = useState<ServiceCategoryInput>(emptyCategory);
  const [categoryStatus, setCategoryStatus] = useState<ServiceCategoryUpdate["status"]>("active");
  const [serviceDraft, setServiceDraft] = useState<ServiceMasterInput>(emptyService);
  const [addonDraft, setAddonDraft] = useState<ServiceAddonInput>(emptyAddon);
  const [tagsText, setTagsText] = useState("");

  const categoriesQuery = useListServiceCategories();
  const servicesQuery = useListServiceMaster();
  const addonsQuery = useListServiceAddons();
  const modelsQuery = useListAvailableWashModels({ query: { queryKey: getListAvailableWashModelsQueryKey() } });
  const schemaRetry = useSchemaReadinessRefresh([
    { error: categoriesQuery.error, isFetching: categoriesQuery.isFetching, retry: async () => { await categoriesQuery.refetch(); } },
    { error: servicesQuery.error, isFetching: servicesQuery.isFetching, retry: async () => { await servicesQuery.refetch(); } },
    { error: addonsQuery.error, isFetching: addonsQuery.isFetching, retry: async () => { await addonsQuery.refetch(); } },
    { error: modelsQuery.error, isFetching: modelsQuery.isFetching, retry: async () => { await modelsQuery.refetch(); } },
  ], () => {
    void Promise.all([
      cache.invalidateQueries({ queryKey: getListServiceCategoriesQueryKey() }),
      cache.invalidateQueries({ queryKey: getListServiceMasterQueryKey() }),
      cache.invalidateQueries({ queryKey: getListServiceAddonsQueryKey() }),
      cache.invalidateQueries({ queryKey: getListAvailableWashModelsQueryKey() }),
    ]);
  });
  const categories = categoriesQuery.data ?? [];
  const services = servicesQuery.data ?? [];
  const addons = addonsQuery.data ?? [];
  const vehicleTypesQuery = useListMasterCatalogItems("vehicle-types", { query: { queryKey: getListMasterCatalogItemsQueryKey("vehicle-types") } });
  const vehicleChoices = (vehicleTypesQuery.data ?? []).filter((item) => item.status === "active").map((item) => ({ code: item.code, label: item.name }));
  const conflictsQuery = useReviewServiceCompatibility({ query: { queryKey: getReviewServiceCompatibilityQueryKey() } });
  const conflicts = conflictsQuery.data ?? [];
  const modelChoices = (modelsQuery.data ?? []).map((model) => ({
    code: model.platformModelCode,
    label: `${model.modelName} · ${model.platformModelCode}`,
  }));

  const createCategory = useCreateServiceCategory();
  const updateCategory = useUpdateServiceCategory();
  const createService = useCreateServiceMaster();
  const updateService = useUpdateServiceMaster();
  const createAddon = useCreateServiceAddon();
  const updateAddon = useUpdateServiceAddon();
  const saving = createCategory.isPending || updateCategory.isPending || createService.isPending ||
    updateService.isPending || createAddon.isPending || updateAddon.isPending;

  const filteredCategories = useMemo(() => categories.filter((item) =>
    `${item.categoryCode} ${item.categoryName} ${item.description}`.toLowerCase().includes(search.toLowerCase()),
  ), [categories, search]);
  const filteredServices = useMemo(() => services.filter((item) =>
    `${item.code} ${item.name} ${item.description}`.toLowerCase().includes(search.toLowerCase()),
  ), [services, search]);
  const filteredAddons = useMemo(() => addons.filter((item) =>
    `${item.addonCode} ${item.addonName} ${item.description}`.toLowerCase().includes(search.toLowerCase()),
  ), [addons, search]);

  const clearFeedback = () => { setNotice(""); setError(""); };
  const refresh = async (...keys: (readonly unknown[])[]) => {
    await Promise.all(keys.map((queryKey) => cache.invalidateQueries({ queryKey })));
  };

  const saveCategory = async (event: FormEvent) => {
    event.preventDefault();
    clearFeedback();
    try {
      const payload = { ...categoryDraft, categoryCode: categoryDraft.categoryCode.trim().toUpperCase() };
      if (categoryId) {
        const update: ServiceCategoryUpdate = {
          categoryName: payload.categoryName,
          description: payload.description,
          parentId: payload.parentId,
          sortOrder: payload.sortOrder,
          status: categoryStatus,
        };
        await updateCategory.mutateAsync({ id: categoryId, data: update });
      } else {
        await createCategory.mutateAsync({ data: payload });
      }
      await refresh(getListServiceCategoriesQueryKey());
      setCategoryId(null);
      setCategoryDraft(emptyCategory());
      setCategoryStatus("active");
      setNotice(categoryId ? "Đã cập nhật nhóm dịch vụ." : "Đã tạo nhóm dịch vụ.");
    } catch (caught) { setError(messageFrom(caught)); }
  };

  const saveService = async (event: FormEvent) => {
    event.preventDefault();
    clearFeedback();
    if (serviceDraft.effectiveFrom && serviceDraft.effectiveTo && serviceDraft.effectiveTo < serviceDraft.effectiveFrom) {
      setError("Ngày kết thúc hiệu lực phải bằng hoặc sau ngày bắt đầu.");
      return;
    }
    try {
      const payload = {
        ...serviceDraft,
        code: serviceDraft.code.trim().toUpperCase(),
        tags: tagsText.split(",").map((tag) => tag.trim()).filter(Boolean),
      };
      if (serviceId) await updateService.mutateAsync({ id: serviceId, data: payload });
      else await createService.mutateAsync({ data: payload });
      await refresh(getListServiceMasterQueryKey());
      setServiceId(null);
      setServiceDraft(emptyService());
      setTagsText("");
      setNotice(serviceId ? "Đã cập nhật dịch vụ chuẩn." : "Đã tạo dịch vụ chuẩn.");
    } catch (caught) { setError(messageFrom(caught)); }
  };

  const saveAddon = async (event: FormEvent) => {
    event.preventDefault();
    clearFeedback();
    try {
      const payload = { ...addonDraft, addonCode: addonDraft.addonCode.trim().toUpperCase() };
      if (addonId) await updateAddon.mutateAsync({ id: addonId, data: payload });
      else await createAddon.mutateAsync({ data: payload });
      await refresh(getListServiceAddonsQueryKey());
      setAddonId(null);
      setAddonDraft(emptyAddon());
      setNotice(addonId ? "Đã cập nhật add-on." : "Đã tạo add-on.");
    } catch (caught) { setError(messageFrom(caught)); }
  };

  const editCategory = (item: ServiceCategory) => {
    setCategoryId(item.id);
    setCategoryDraft({
      categoryCode: item.categoryCode,
      categoryName: item.categoryName,
      description: item.description,
      parentId: item.parentId,
      sortOrder: item.sortOrder,
    });
    setCategoryStatus(item.status);
    clearFeedback();
  };
  const editService = (item: ServiceMaster) => {
    setServiceId(item.id);
    setServiceDraft({
      code: item.code,
      name: item.name,
      description: item.description,
      status: item.status,
      categoryId: item.categoryId,
      englishName: item.englishName,
      shortName: item.shortName,
      customerDescription: item.customerDescription,
      imageUrl: item.imageUrl,
      serviceType: item.serviceType,
      serviceGroup: item.serviceGroup,
      isStandalone: item.isStandalone,
      isPackageEligible: item.isPackageEligible,
      isCustomerSelectable: item.isCustomerSelectable,
      requiresStaff: item.requiresStaff,
      requiresBay: item.requiresBay,
      requiresEquipment: item.requiresEquipment,
      requiresAppointment: item.requiresAppointment,
      requiresQc: item.requiresQc,
      standardDurationMinutes: item.standardDurationMinutes,
      minimumDurationMinutes: item.minimumDurationMinutes,
      maximumDurationMinutes: item.maximumDurationMinutes,
      requiredStaffCount: item.requiredStaffCount,
      requiredSkillLevel: item.requiredSkillLevel,
      operationMethod: item.operationMethod,
      safetyInstructions: item.safetyInstructions,
      customerInstructions: item.customerInstructions,
      displayOrder: item.displayOrder,
      tags: item.tags,
      effectiveFrom: item.effectiveFrom,
      effectiveTo: item.effectiveTo,
      compatibilities: item.compatibilities,
    });
    setTagsText(item.tags.join(", "));
    clearFeedback();
  };
  const editAddon = (item: ServiceAddon) => {
    setAddonId(item.id);
    setAddonDraft({
      addonCode: item.addonCode,
      addonName: item.addonName,
      englishName: item.englishName,
      categoryId: item.categoryId,
      description: item.description,
      imageUrl: item.imageUrl,
      status: item.status,
      durationMinutes: item.durationMinutes,
      requiresStaff: item.requiresStaff,
      requiresBay: item.requiresBay,
      requiresEquipment: item.requiresEquipment,
      requiresQc: item.requiresQc,
      defaultPrice: item.defaultPrice,
      pricingMethod: item.pricingMethod,
      allowDiscount: item.allowDiscount,
      packageEligible: item.packageEligible,
      isOptional: item.isOptional,
      isMandatory: item.isMandatory,
      maxQuantity: item.maxQuantity,
      selectionStage: item.selectionStage,
      compatibleServiceIds: item.compatibleServiceIds,
      washModelCodes: item.washModelCodes,
      vehicleTypeCodes: item.vehicleTypeCodes,
    });
    clearFeedback();
  };

  const toggleCompatibility = (modelCode: string, vehicleTypeCode: string) => {
    setServiceDraft((current) => {
      const existing = current.compatibilities.find((item) => item.platformModelCode === modelCode && item.vehicleTypeCode === vehicleTypeCode);
      return {
        ...current,
        compatibilities: existing
          ? current.compatibilities.filter((item) => item.platformModelCode !== modelCode || item.vehicleTypeCode !== vehicleTypeCode)
          : [...current.compatibilities, { platformModelCode: modelCode, vehicleTypeCode, status: "active", notes: "" }],
      };
    });
  };

  return (
    <Module>
      <PageHeading
        eyebrow="Cấu hình dịch vụ · dữ liệu master"
        title="Cấu hình dịch vụ và gói"
        description="Quản lý danh mục dịch vụ chuẩn, khả năng tương thích và add-on dùng chung; gói bán hàng được cấu hình riêng trong Programs & Packages."
        action={<ActionButton onClick={() => {
          clearFeedback();
          if (tab === "categories") { setCategoryId(null); setCategoryDraft(emptyCategory()); }
          if (tab === "services") { setServiceId(null); setServiceDraft(emptyService()); setTagsText(""); }
          if (tab === "addons") { setAddonId(null); setAddonDraft(emptyAddon()); }
        }}><Plus size={15} />Thêm {tab === "categories" ? "nhóm" : tab === "services" ? "dịch vụ" : "add-on"}</ActionButton>}
      />
      <div className="mb-4 flex gap-2 overflow-x-auto border-b border-[#dce7e5]" role="tablist" aria-label="Danh mục dịch vụ">
        {tabs.map((item) => (
          <button key={item.id} role="tab" aria-selected={tab === item.id} onClick={() => { setTab(item.id); clearFeedback(); setSearch(""); }}
            className={`shrink-0 border-b-2 px-3 py-3 text-sm font-semibold transition ${tab === item.id ? "border-[#176c70] text-[#176c70]" : "border-transparent text-[#718481] hover:text-[#31575a]"}`}>
            {item.label}
          </button>
        ))}
      </div>
      <p className="mb-4 text-xs text-[#718481]">{tabs.find((item) => item.id === tab)?.helper}</p>
      {conflicts.length > 0 && <Panel className="mb-4 border-[#eadfbd] bg-[#fffaf0] p-4">
        <h2 className="text-sm font-semibold text-[#6b5a2b]">{conflicts.length} dịch vụ đang bật tại trạm chưa khớp mô hình rửa hoặc loại xe</h2>
        <p className="mt-1 text-xs leading-5 text-[#79683d]">Trạm vẫn hoạt động như cũ, hệ thống không tự tắt dịch vụ nào. Hãy bổ sung tương thích cho dịch vụ hoặc bỏ dịch vụ khỏi trạm.</p>
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs text-[#5f5330]" data-testid="list-compatibility-conflicts">{conflicts.map((item) => <li key={`${item.locationId}-${item.serviceId}`}><b>{item.locationName}</b> ({item.locationCode}): {item.serviceName}</li>)}</ul>
      </Panel>}
      <div className="mb-4 space-y-2"><Feedback message={notice} /><Feedback message={error} error /></div>
      {modelsQuery.isError && <div className="mb-4"><QueryState loading={false} error={modelsQuery.error} schemaRetry={schemaRetry} onRetry={() => void modelsQuery.refetch()} /></div>}
      <div className="mb-4 relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#82918e]" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo mã, tên hoặc mô tả…" className={`${textInputClass()} pl-9`} aria-label="Tìm trong danh mục" />
      </div>

      {tab === "categories" && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,.75fr)]">
          <Panel className="overflow-hidden">
            <div className="border-b border-[#e2ebe8] px-4 py-3"><h2 className="text-sm font-semibold text-[#304649]">Nhóm dịch vụ ({filteredCategories.length})</h2></div>
            <QueryState loading={categoriesQuery.isLoading} error={categoriesQuery.error} schemaRetry={schemaRetry} onRetry={() => void categoriesQuery.refetch()} empty={!categoriesQuery.isLoading && !categoriesQuery.isError && filteredCategories.length === 0} emptyTitle="Chưa có nhóm dịch vụ" />
            {!categoriesQuery.isLoading && !categoriesQuery.isError && filteredCategories.length > 0 && <div className="divide-y divide-[#edf1ef]">
              {filteredCategories.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-[10px] text-[#81918e]">{item.categoryCode}</span><StatusTag value={item.status} /></div><p className="mt-1 text-sm font-semibold text-[#304649]">{item.categoryName}</p><p className="mt-1 text-xs text-[#718481]">{item.description || "Chưa có mô tả"} · Thứ tự {item.sortOrder}</p></div>
                <button onClick={() => editCategory(item)} aria-label={`Sửa nhóm ${item.categoryName}`} className="rounded-lg border border-[#d5e1de] p-2 text-[#55736e] hover:bg-[#f5faf8]"><Edit3 size={14} /></button>
              </div>)}
            </div>}
          </Panel>
          <Panel className="p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-[#304649]">{categoryId ? "Cập nhật nhóm dịch vụ" : "Tạo nhóm dịch vụ"}</h2>
            <form onSubmit={saveCategory} className="mt-4 space-y-3">
              <FormField label="Mã nhóm"><input required disabled={Boolean(categoryId)} maxLength={40} value={categoryDraft.categoryCode} onChange={(event) => setCategoryDraft({ ...categoryDraft, categoryCode: event.target.value.toUpperCase() })} className={textInputClass()} /></FormField>
              <FormField label="Tên nhóm"><input required maxLength={120} value={categoryDraft.categoryName} onChange={(event) => setCategoryDraft({ ...categoryDraft, categoryName: event.target.value })} className={textInputClass()} /></FormField>
              <FormField label="Nhóm cha"><select value={categoryDraft.parentId ?? ""} onChange={(event) => setCategoryDraft({ ...categoryDraft, parentId: event.target.value || null })} className={textInputClass()}><option value="">Không có</option>{categories.filter((item) => item.id !== categoryId).map((item) => <option key={item.id} value={item.id}>{item.categoryName}</option>)}</select></FormField>
              <FormField label="Mô tả"><textarea maxLength={1000} value={categoryDraft.description} onChange={(event) => setCategoryDraft({ ...categoryDraft, description: event.target.value })} className={`${textInputClass()} min-h-20 py-2`} /></FormField>
              <div className="grid gap-3 sm:grid-cols-2"><FormField label="Thứ tự"><input type="number" min={0} value={categoryDraft.sortOrder} onChange={(event) => setCategoryDraft({ ...categoryDraft, sortOrder: Number(event.target.value) })} className={textInputClass()} /></FormField>{categoryId && <FormField label="Trạng thái"><select value={categoryStatus} onChange={(event) => setCategoryStatus(event.target.value as ServiceCategoryUpdate["status"])} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>}</div>
              <SaveActions saving={saving} editing={Boolean(categoryId)} onCancel={() => { setCategoryId(null); setCategoryDraft(emptyCategory()); }} />
            </form>
          </Panel>
        </div>
      )}

      {tab === "services" && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(360px,.9fr)]">
          <Panel className="overflow-hidden">
            <div className="border-b border-[#e2ebe8] px-4 py-3"><h2 className="text-sm font-semibold text-[#304649]">Dịch vụ chuẩn ({filteredServices.length})</h2></div>
            <QueryState loading={servicesQuery.isLoading} error={servicesQuery.error} schemaRetry={schemaRetry} onRetry={() => void servicesQuery.refetch()} empty={!servicesQuery.isLoading && !servicesQuery.isError && filteredServices.length === 0} emptyTitle="Chưa có dịch vụ chuẩn" />
            {!servicesQuery.isLoading && !servicesQuery.isError && filteredServices.length > 0 && <div className="divide-y divide-[#edf1ef]">
              {filteredServices.map((item) => <div key={item.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-[10px] text-[#81918e]">{item.code}</span><StatusTag value={item.status} /></div><p className="mt-1 text-sm font-semibold text-[#304649]">{item.name}</p><p className="mt-1 text-xs text-[#718481]">{item.categoryId ? categories.find((category) => category.id === item.categoryId)?.categoryName ?? "Nhóm dịch vụ" : "Chưa phân nhóm"} · {item.standardDurationMinutes ?? "—"} phút · {item.compatibilities.filter((pair) => pair.status === "active").length} cấu hình xe</p><p className="mt-1 text-[10px] text-[#879693]">{item.isPackageEligible ? "Được đưa vào gói" : "Không đưa vào gói"} · {item.requiresStaff ? `${item.requiredStaffCount} nhân sự` : "Không yêu cầu nhân sự"}</p></div>
                <button onClick={() => editService(item)} aria-label={`Sửa dịch vụ ${item.name}`} className="rounded-lg border border-[#d5e1de] p-2 text-[#55736e] hover:bg-[#f5faf8]"><Edit3 size={14} /></button>
              </div>)}
            </div>}
          </Panel>
          <Panel className="p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-[#304649]">{serviceId ? "Cập nhật dịch vụ chuẩn" : "Tạo dịch vụ chuẩn"}</h2>
            <form onSubmit={saveService} className="mt-4 space-y-3">
              <Fieldset title="Định danh master">
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Mã dịch vụ"><input required disabled={Boolean(serviceId)} maxLength={50} value={serviceDraft.code} onChange={(event) => setServiceDraft({ ...serviceDraft, code: event.target.value.toUpperCase() })} className={textInputClass()} /></FormField>
                  <FormField label="Tên dịch vụ"><input required maxLength={200} value={serviceDraft.name} onChange={(event) => setServiceDraft({ ...serviceDraft, name: event.target.value })} className={textInputClass()} /></FormField>
                  <FormField label="Tên tiếng Anh"><input maxLength={200} value={serviceDraft.englishName} onChange={(event) => setServiceDraft({ ...serviceDraft, englishName: event.target.value })} className={textInputClass()} /></FormField>
                  <FormField label="Tên rút gọn"><input maxLength={100} value={serviceDraft.shortName} onChange={(event) => setServiceDraft({ ...serviceDraft, shortName: event.target.value })} className={textInputClass()} /></FormField>
                  <FormField label="Nhóm dịch vụ"><select value={serviceDraft.categoryId ?? ""} onChange={(event) => setServiceDraft({ ...serviceDraft, categoryId: event.target.value || null })} className={textInputClass()}><option value="">Chưa phân nhóm</option>{categories.filter((item) => item.status === "active").map((item) => <option key={item.id} value={item.id}>{item.categoryName}</option>)}</select></FormField>
                  <FormField label="Trạng thái"><select value={serviceDraft.status} onChange={(event) => setServiceDraft({ ...serviceDraft, status: event.target.value as ServiceMasterInput["status"] })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>
                </div>
                <FormField label="Mô tả nội bộ"><textarea maxLength={1000} value={serviceDraft.description} onChange={(event) => setServiceDraft({ ...serviceDraft, description: event.target.value })} className={`${textInputClass()} min-h-16 py-2`} /></FormField>
                <FormField label="Mô tả cho khách"><textarea maxLength={1000} value={serviceDraft.customerDescription} onChange={(event) => setServiceDraft({ ...serviceDraft, customerDescription: event.target.value })} className={`${textInputClass()} min-h-16 py-2`} /></FormField>
                <FormField label="Ảnh minh họa (URL)"><input maxLength={1000} value={serviceDraft.imageUrl} onChange={(event) => setServiceDraft({ ...serviceDraft, imageUrl: event.target.value })} className={textInputClass()} /></FormField>
              </Fieldset>
              <Fieldset title="Phân loại & vận hành">
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Loại dịch vụ"><select value={serviceDraft.serviceType} onChange={(event) => setServiceDraft({ ...serviceDraft, serviceType: event.target.value as ServiceMasterInput["serviceType"] })} className={textInputClass()}>{serviceTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField>
                  <FormField label="Nhóm nghiệp vụ"><select value={serviceDraft.serviceGroup} onChange={(event) => setServiceDraft({ ...serviceDraft, serviceGroup: event.target.value as ServiceMasterInput["serviceGroup"] })} className={textInputClass()}>{serviceGroups.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField>
                  <FormField label="Cách thực hiện"><select value={serviceDraft.operationMethod} onChange={(event) => setServiceDraft({ ...serviceDraft, operationMethod: event.target.value as ServiceMasterInput["operationMethod"] })} className={textInputClass()}><option value="manual">Thủ công</option><option value="automatic">Tự động</option><option value="mixed">Kết hợp</option></select></FormField>
                  <FormField label="Kỹ năng tối thiểu"><input maxLength={40} value={serviceDraft.requiredSkillLevel} onChange={(event) => setServiceDraft({ ...serviceDraft, requiredSkillLevel: event.target.value })} className={textInputClass()} /></FormField>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <NumberField label="Phút chuẩn" value={serviceDraft.standardDurationMinutes} onChange={(value) => setServiceDraft({ ...serviceDraft, standardDurationMinutes: value })} />
                  <NumberField label="Phút tối thiểu" value={serviceDraft.minimumDurationMinutes} onChange={(value) => setServiceDraft({ ...serviceDraft, minimumDurationMinutes: value })} />
                  <NumberField label="Phút tối đa" value={serviceDraft.maximumDurationMinutes} onChange={(value) => setServiceDraft({ ...serviceDraft, maximumDurationMinutes: value })} />
                  <FormField label="Số nhân sự"><input type="number" min={0} value={serviceDraft.requiredStaffCount} onChange={(event) => setServiceDraft({ ...serviceDraft, requiredStaffCount: Number(event.target.value) })} className={textInputClass()} /></FormField>
                  <FormField label="Thứ tự hiển thị"><input type="number" min={0} value={serviceDraft.displayOrder} onChange={(event) => setServiceDraft({ ...serviceDraft, displayOrder: Number(event.target.value) })} className={textInputClass()} /></FormField>
                  <FormField label="Thẻ tìm kiếm"><input value={tagsText} onChange={(event) => setTagsText(event.target.value)} placeholder="ngoại thất, nhanh" className={textInputClass()} /></FormField>
                </div>
                <CheckboxGrid>
                  <Flag label="Dịch vụ độc lập" value={serviceDraft.isStandalone} onChange={(value) => setServiceDraft({ ...serviceDraft, isStandalone: value })} />
                  <Flag label="Đưa vào gói bán" value={serviceDraft.isPackageEligible} onChange={(value) => setServiceDraft({ ...serviceDraft, isPackageEligible: value })} />
                  <Flag label="Khách được tự chọn" value={serviceDraft.isCustomerSelectable} onChange={(value) => setServiceDraft({ ...serviceDraft, isCustomerSelectable: value })} />
                  <Flag label="Cần nhân sự" value={serviceDraft.requiresStaff} onChange={(value) => setServiceDraft({ ...serviceDraft, requiresStaff: value })} />
                  <Flag label="Cần khoang rửa" value={serviceDraft.requiresBay} onChange={(value) => setServiceDraft({ ...serviceDraft, requiresBay: value })} />
                  <Flag label="Cần thiết bị" value={serviceDraft.requiresEquipment} onChange={(value) => setServiceDraft({ ...serviceDraft, requiresEquipment: value })} />
                  <Flag label="Cần đặt lịch" value={serviceDraft.requiresAppointment} onChange={(value) => setServiceDraft({ ...serviceDraft, requiresAppointment: value })} />
                  <Flag label="Cần kiểm tra QC" value={serviceDraft.requiresQc} onChange={(value) => setServiceDraft({ ...serviceDraft, requiresQc: value })} />
                </CheckboxGrid>
              </Fieldset>
              <Fieldset title="Tương thích mô hình rửa × loại xe">
                <div className="grid gap-2 sm:grid-cols-2">{modelChoices.flatMap((model) => vehicleChoices.map((vehicle) => {
                  const selected = serviceDraft.compatibilities.some((item) => item.platformModelCode === model.code && item.vehicleTypeCode === vehicle.code && item.status === "active");
                  return <CheckOption key={`${model.code}-${vehicle.code}`} checked={selected} label={`${model.label} · ${vehicle.label}`} onChange={() => toggleCompatibility(model.code, vehicle.code)} />;
                }))}</div>
              </Fieldset>
              <Fieldset title="Hiệu lực & hướng dẫn">
                <div className="grid gap-3 sm:grid-cols-2"><FormField label="Hiệu lực từ"><input type="date" value={serviceDraft.effectiveFrom ?? ""} onChange={(event) => setServiceDraft({ ...serviceDraft, effectiveFrom: event.target.value || null })} className={textInputClass()} /></FormField><FormField label="Đến ngày"><input type="date" value={serviceDraft.effectiveTo ?? ""} onChange={(event) => setServiceDraft({ ...serviceDraft, effectiveTo: event.target.value || null })} className={textInputClass()} /></FormField></div>
                <FormField label="An toàn vận hành"><textarea maxLength={2000} value={serviceDraft.safetyInstructions} onChange={(event) => setServiceDraft({ ...serviceDraft, safetyInstructions: event.target.value })} className={`${textInputClass()} min-h-16 py-2`} /></FormField>
                <FormField label="Hướng dẫn khách hàng"><textarea maxLength={2000} value={serviceDraft.customerInstructions} onChange={(event) => setServiceDraft({ ...serviceDraft, customerInstructions: event.target.value })} className={`${textInputClass()} min-h-16 py-2`} /></FormField>
              </Fieldset>
              <SaveActions saving={saving} editing={Boolean(serviceId)} onCancel={() => { setServiceId(null); setServiceDraft(emptyService()); setTagsText(""); }} />
            </form>
          </Panel>
        </div>
      )}

      {tab === "addons" && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,.9fr)]">
          <Panel className="overflow-hidden">
            <div className="border-b border-[#e2ebe8] px-4 py-3"><h2 className="text-sm font-semibold text-[#304649]">Add-on ({filteredAddons.length})</h2></div>
            <QueryState loading={addonsQuery.isLoading} error={addonsQuery.error} schemaRetry={schemaRetry} onRetry={() => void addonsQuery.refetch()} empty={!addonsQuery.isLoading && !addonsQuery.isError && filteredAddons.length === 0} emptyTitle="Chưa có add-on" />
            {!addonsQuery.isLoading && !addonsQuery.isError && filteredAddons.length > 0 && <div className="divide-y divide-[#edf1ef]">
              {filteredAddons.map((item) => <div key={item.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="font-mono text-[10px] text-[#81918e]">{item.addonCode}</span><StatusTag value={item.status} /></div><p className="mt-1 text-sm font-semibold text-[#304649]">{item.addonName}</p><p className="mt-1 text-xs text-[#718481]">{new Intl.NumberFormat("vi-VN").format(item.defaultPrice)} ₫ · {item.durationMinutes ?? "—"} phút · {item.isMandatory ? "Bắt buộc" : item.isOptional ? "Tùy chọn" : "Theo quy tắc"}</p><p className="mt-1 text-[10px] text-[#879693]">{item.compatibleServiceIds.length} dịch vụ · {item.washModelCodes.length} mô hình · {item.vehicleTypeCodes.length} loại xe</p></div>
                <button onClick={() => editAddon(item)} aria-label={`Sửa add-on ${item.addonName}`} className="rounded-lg border border-[#d5e1de] p-2 text-[#55736e] hover:bg-[#f5faf8]"><Edit3 size={14} /></button>
              </div>)}
            </div>}
          </Panel>
          <Panel className="p-4 sm:p-5">
            <h2 className="text-sm font-semibold text-[#304649]">{addonId ? "Cập nhật add-on" : "Tạo add-on"}</h2>
            <form onSubmit={saveAddon} className="mt-4 space-y-3">
              <Fieldset title="Thông tin master">
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Mã add-on"><input required disabled={Boolean(addonId)} maxLength={50} value={addonDraft.addonCode} onChange={(event) => setAddonDraft({ ...addonDraft, addonCode: event.target.value.toUpperCase() })} className={textInputClass()} /></FormField>
                  <FormField label="Tên add-on"><input required maxLength={200} value={addonDraft.addonName} onChange={(event) => setAddonDraft({ ...addonDraft, addonName: event.target.value })} className={textInputClass()} /></FormField>
                  <FormField label="Tên tiếng Anh"><input maxLength={200} value={addonDraft.englishName} onChange={(event) => setAddonDraft({ ...addonDraft, englishName: event.target.value })} className={textInputClass()} /></FormField>
                  <FormField label="Nhóm dịch vụ"><select value={addonDraft.categoryId ?? ""} onChange={(event) => setAddonDraft({ ...addonDraft, categoryId: event.target.value || null })} className={textInputClass()}><option value="">Chưa phân nhóm</option>{categories.filter((item) => item.status === "active").map((item) => <option key={item.id} value={item.id}>{item.categoryName}</option>)}</select></FormField>
                  <FormField label="Trạng thái"><select value={addonDraft.status} onChange={(event) => setAddonDraft({ ...addonDraft, status: event.target.value as ServiceAddonInput["status"] })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>
                  <FormField label="Ảnh minh họa (URL)"><input maxLength={1000} value={addonDraft.imageUrl} onChange={(event) => setAddonDraft({ ...addonDraft, imageUrl: event.target.value })} className={textInputClass()} /></FormField>
                </div>
                <FormField label="Mô tả"><textarea maxLength={1000} value={addonDraft.description} onChange={(event) => setAddonDraft({ ...addonDraft, description: event.target.value })} className={`${textInputClass()} min-h-16 py-2`} /></FormField>
              </Fieldset>
              <Fieldset title="Giá & nguồn lực">
                <div className="grid gap-3 sm:grid-cols-3"><FormField label="Giá mặc định (VND)"><input type="number" min={0} step={1000} value={addonDraft.defaultPrice} onChange={(event) => setAddonDraft({ ...addonDraft, defaultPrice: Number(event.target.value) })} className={textInputClass()} /></FormField><FormField label="Cách tính giá"><select value={addonDraft.pricingMethod} onChange={(event) => setAddonDraft({ ...addonDraft, pricingMethod: event.target.value as ServiceAddonInput["pricingMethod"] })} className={textInputClass()}><option value="fixed">Cố định</option><option value="per_minute">Theo phút</option><option value="per_unit">Theo đơn vị</option></select></FormField><NumberField label="Thời lượng (phút)" value={addonDraft.durationMinutes} onChange={(value) => setAddonDraft({ ...addonDraft, durationMinutes: value })} /></div>
                <FormField label="Giai đoạn chọn"><select value={addonDraft.selectionStage} onChange={(event) => setAddonDraft({ ...addonDraft, selectionStage: event.target.value as ServiceAddonInput["selectionStage"] })} className={textInputClass()}><option value="checkin">Khi tiếp nhận xe</option><option value="order">Khi tạo đơn</option><option value="operation">Trong quá trình thực hiện</option></select></FormField>
                <div className="grid gap-2 sm:grid-cols-2"><Flag label="Cho phép giảm giá" value={addonDraft.allowDiscount} onChange={(value) => setAddonDraft({ ...addonDraft, allowDiscount: value })} /><Flag label="Được đưa vào gói" value={addonDraft.packageEligible} onChange={(value) => setAddonDraft({ ...addonDraft, packageEligible: value })} /><Flag label="Tùy chọn" value={addonDraft.isOptional} onChange={(value) => setAddonDraft({ ...addonDraft, isOptional: value, isMandatory: value ? false : addonDraft.isMandatory })} /><Flag label="Bắt buộc" value={addonDraft.isMandatory} onChange={(value) => setAddonDraft({ ...addonDraft, isMandatory: value, isOptional: value ? false : addonDraft.isOptional })} /><FormField label="Số lượng tối đa"><input type="number" min={1} value={addonDraft.maxQuantity} onChange={(event) => setAddonDraft({ ...addonDraft, maxQuantity: Number(event.target.value) })} className={textInputClass()} /></FormField></div>
                <CheckboxGrid><Flag label="Cần nhân sự" value={addonDraft.requiresStaff} onChange={(value) => setAddonDraft({ ...addonDraft, requiresStaff: value })} /><Flag label="Cần khoang rửa" value={addonDraft.requiresBay} onChange={(value) => setAddonDraft({ ...addonDraft, requiresBay: value })} /><Flag label="Cần thiết bị" value={addonDraft.requiresEquipment} onChange={(value) => setAddonDraft({ ...addonDraft, requiresEquipment: value })} /><Flag label="Cần kiểm tra QC" value={addonDraft.requiresQc} onChange={(value) => setAddonDraft({ ...addonDraft, requiresQc: value })} /></CheckboxGrid>
              </Fieldset>
              <Fieldset title="Dịch vụ, mô hình và loại xe tương thích">
                {services.length ? <div className="grid gap-2 sm:grid-cols-2">{services.filter((item) => item.status === "active").map((item) => <CheckOption key={item.id} checked={addonDraft.compatibleServiceIds.includes(item.id)} label={`${item.code} · ${item.name}`} onChange={(checked) => setAddonDraft({ ...addonDraft, compatibleServiceIds: checked ? [...addonDraft.compatibleServiceIds, item.id] : addonDraft.compatibleServiceIds.filter((id) => id !== item.id) })} />)}</div> : <p className="text-xs text-[#81918e]">Tạo dịch vụ chuẩn trước để khai báo ghép add-on.</p>}
                <div className="grid gap-2 sm:grid-cols-2">{modelChoices.map((item) => <CheckOption key={item.code} checked={addonDraft.washModelCodes.includes(item.code)} label={item.label} onChange={(checked) => setAddonDraft({ ...addonDraft, washModelCodes: checked ? [...addonDraft.washModelCodes, item.code] : addonDraft.washModelCodes.filter((code) => code !== item.code) })} />)}{vehicleChoices.map((item) => <CheckOption key={item.code} checked={addonDraft.vehicleTypeCodes.includes(item.code)} label={item.label} onChange={(checked) => setAddonDraft({ ...addonDraft, vehicleTypeCodes: checked ? [...addonDraft.vehicleTypeCodes, item.code] : addonDraft.vehicleTypeCodes.filter((code) => code !== item.code) })} />)}</div>
              </Fieldset>
              <SaveActions saving={saving} editing={Boolean(addonId)} onCancel={() => { setAddonId(null); setAddonDraft(emptyAddon()); }} />
            </form>
          </Panel>
        </div>
      )}
    </Module>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  return <FormField label={label}><input type="number" min={1} value={value ?? ""} onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)} className={textInputClass()} /></FormField>;
}

function Flag({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return <CheckOption checked={value} label={label} onChange={onChange} />;
}

function SaveActions({ saving, editing, onCancel }: { saving: boolean; editing: boolean; onCancel: () => void }) {
  return <div className="flex flex-wrap gap-2 border-t border-[#e5eeeb] pt-3"><ActionButton type="submit" disabled={saving}><SubmitLabel pending={saving}>{editing ? "Lưu thay đổi" : "Tạo mới"}</SubmitLabel></ActionButton>{editing && <ActionButton kind="secondary" onClick={onCancel}><X size={14} />Hủy</ActionButton>}</div>;
}
