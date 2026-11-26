import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Clock3, MapPin, Plus, Save, Settings2, Trash2 } from "lucide-react";
import {
  getGetLocationConfigurationQueryKey,
  getListDevicesQueryKey,
  getListLocationsQueryKey,
  getListPartnersQueryKey,
  getListBrandsQueryKey,
  getListWashModelsQueryKey,
  useCreateWashModel,
  useGetLocationConfiguration,
  useListDevices,
  useListLocations,
  useListPartners,
  useListBrands,
  useListWashModels,
  useUpdateLocationConfiguration,
  useUpdateWashModel,
  type LocationBayInput,
  type LocationConfigurationInput,
  type LocationLaneInput,
  type LocationOperatingHoursInput,
  type LocationWashModelInput,
  type LocationZoneInput,
  type PortalAuthContext,
  type WashModel,
  getGetLocationServiceAssignmentsQueryKey,
  getListStandardServiceCatalogItemsQueryKey,
  useGetLocationServiceAssignments,
  useListStandardServiceCatalogItems,
  useUpdateLocationServiceAssignments,
  type LocationServiceAssignmentInput,
  type ServiceCatalogItem,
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
  isPartner,
  isSuperAdmin,
  textInputClass,
  useNotice,
  usePortalAuth,
} from "@/components/portal/PortalPrimitives";
import { PaymentSetupPanel } from "@/pages/portal/PaymentSetupPanel";
import { ServicePricingPanel } from "@/pages/portal/ServicePricingPanel";

type Tab = "site" | "models" | "services" | "pricing" | "payments" | "bays" | "staff" | "hours" | "workflow" | "launch" | "catalog";

const days = [
  { value: 1, label: "Thứ Hai" },
  { value: 2, label: "Thứ Ba" },
  { value: 3, label: "Thứ Tư" },
  { value: 4, label: "Thứ Năm" },
  { value: 5, label: "Thứ Sáu" },
  { value: 6, label: "Thứ Bảy" },
  { value: 0, label: "Chủ nhật" },
];
const bayTypes = [
  ["MANUAL_BAY", "Khoang rửa thủ công"],
  ["SELF_SERVICE_BAY", "Khoang tự phục vụ"],
  ["AUTOMATIC_BAY", "Khoang tự động"],
  ["WAITING_BAY", "Khu vực chờ"],
  ["DETAILING_BAY", "Khoang chăm sóc chi tiết"],
] as const;

function today() {
  return new Date().toISOString().slice(0, 10);
}

function dateInput(value: string | null | undefined) {
  return value ? value.slice(0, 10) : "";
}

function validDate(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validTime(value: string | null | undefined) {
  return Boolean(value && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.slice(0, 5)));
}

function emptyHours(): LocationOperatingHoursInput[] {
  return days.map(({ value }) => ({
    dayOfWeek: value,
    opensAt: null,
    closesAt: null,
    isClosed: false,
    effectiveFrom: today(),
    effectiveTo: null,
    status: "active",
  }));
}

export function LocationSetupPage({ authContext, initialTab = "site" }: { authContext?: PortalAuthContext; initialTab?: Tab }) {
  const client = useQueryClient();
  const search = useSearch();
  const requestedTab = new URLSearchParams(search).get("tab");
  const validTabs: Tab[] = ["site", "models", "services", "pricing", "payments", "bays", "staff", "hours", "workflow", "launch", "catalog"];
  const selectedInitialTab = validTabs.includes(requestedTab as Tab) ? requestedTab as Tab : initialTab;
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const partner = isPartner(auth);
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: admin || partner } });
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin || partner } });
  const brandsQuery = useListBrands({ query: { queryKey: getListBrandsQueryKey(), enabled: admin || partner } });
  const locations = locationsQuery.data ?? [];
  const initialLocationId = new URLSearchParams(window.location.search).get("locationId") ?? "";
  const [locationId, setLocationId] = useState(initialLocationId);
  const [tab, setTab] = useState<Tab>(selectedInitialTab);
  const configurationQuery = useGetLocationConfiguration(locationId, {
    query: {
      queryKey: getGetLocationConfigurationQueryKey(locationId),
      enabled: Boolean(locationId) && (admin || partner),
    },
  });
  const washModelsQuery = useListWashModels({ query: { queryKey: getListWashModelsQueryKey(), enabled: admin || partner } });
  const serviceCatalogQuery = useListStandardServiceCatalogItems({
    query: {
      queryKey: getListStandardServiceCatalogItemsQueryKey(),
      enabled: admin || partner,
    },
  });
  const serviceAssignmentsQuery = useGetLocationServiceAssignments(locationId, {
    query: {
      queryKey: getGetLocationServiceAssignmentsQueryKey(locationId),
      enabled: Boolean(locationId) && (admin || partner),
    },
  });
  const selectedLocation = locations.find((location) => location.id === locationId);
  const deviceQuery = useListDevices(
    selectedLocation?.legacyBranchId ? { branchId: selectedLocation.legacyBranchId } : undefined,
    {
      query: {
        queryKey: getListDevicesQueryKey(selectedLocation?.legacyBranchId ? { branchId: selectedLocation.legacyBranchId } : undefined),
        enabled: Boolean(selectedLocation?.legacyBranchId) && (admin || partner),
      },
    },
  );

  const updateConfiguration = useUpdateLocationConfiguration();
  const updateServiceAssignments = useUpdateLocationServiceAssignments();
  const createWashModel = useCreateWashModel();
  const updateWashModel = useUpdateWashModel();
  const [modelAssignments, setModelAssignments] = useState<LocationWashModelInput[]>([]);
  const [serviceAssignments, setServiceAssignments] = useState<LocationServiceAssignmentInput[]>([]);
  const [newServiceCatalogItemId, setNewServiceCatalogItemId] = useState("");
  const [serviceEffectiveFrom, setServiceEffectiveFrom] = useState(today());
  const [hours, setHours] = useState<LocationOperatingHoursInput[]>(emptyHours);
  const [zones, setZones] = useState<LocationZoneInput[]>([]);
  const [lanes, setLanes] = useState<LocationLaneInput[]>([]);
  const [bays, setBays] = useState<LocationBayInput[]>([]);
  const [newModelId, setNewModelId] = useState("");
  const [modelEffectiveFrom, setModelEffectiveFrom] = useState(today());
  const [catalogDialog, setCatalogDialog] = useState<"create" | WashModel | null>(null);
  const [catalogCode, setCatalogCode] = useState("");
  const [catalogPlatformModelCode, setCatalogPlatformModelCode] = useState("");
  const [catalogName, setCatalogName] = useState("");
  const [catalogDescription, setCatalogDescription] = useState("");
  const [catalogStatus, setCatalogStatus] = useState<"active" | "suspended">("active");
  const { notice, setNotice } = useNotice();

  useEffect(() => {
    if (!locations.length) return;
    if (!locationId || !locations.some((location) => location.id === locationId)) {
      setLocationId(locations[0].id);
    }
  }, [locations, locationId]);

  useEffect(() => {
    setTab(selectedInitialTab);
  }, [selectedInitialTab]);

  useEffect(() => {
    const config = configurationQuery.data;
    if (!config || config.locationId !== locationId) return;
    setModelAssignments(config.washModels.map((item) => ({
      washModelId: item.washModelId,
      enabled: item.enabled,
      effectiveFrom: dateInput(item.effectiveFrom),
      effectiveTo: dateInput(item.effectiveTo),
      status: item.status,
    })));
    const savedHours = new Map(config.operatingHours.map((item) => [item.dayOfWeek, item]));
    setHours(days.map(({ value }) => {
      const saved = savedHours.get(value);
      return saved ? {
        ...saved,
        opensAt: saved.opensAt?.slice(0, 5) ?? null,
        closesAt: saved.closesAt?.slice(0, 5) ?? null,
        effectiveFrom: dateInput(saved.effectiveFrom),
        effectiveTo: dateInput(saved.effectiveTo),
      } : {
        dayOfWeek: value,
        opensAt: null,
        closesAt: null,
        isClosed: false,
        effectiveFrom: today(),
        effectiveTo: null,
        status: "active",
      };
    }));
    setZones(config.zones.map((item) => ({ ...item })));
    setLanes(config.lanes.map((item) => ({ ...item })));
    setBays(config.bays.map((item) => ({ ...item })));
  }, [configurationQuery.data, locationId]);

  useEffect(() => {
    const result = serviceAssignmentsQuery.data;
    if (!result || result.locationId !== locationId) return;
    setServiceAssignments(result.assignments.map((item) => ({
      catalogItemId: item.catalogItemId,
      enabled: item.enabled,
      effectiveFrom: dateInput(item.effectiveFrom),
      effectiveTo: dateInput(item.effectiveTo),
      status: item.status,
    })));
  }, [serviceAssignmentsQuery.data, locationId]);

  const washModels = washModelsQuery.data ?? [];
  const serviceCatalogItems = serviceCatalogQuery.data ?? [];
  const activeWashModels = washModels.filter((model) => model.status === "active" && model.platformModelCode);
  const devices = deviceQuery.data ?? [];
  const assignedModelIds = useMemo(() => new Set(modelAssignments.map((item) => item.washModelId)), [modelAssignments]);
  const assignedServiceCatalogItemIds = useMemo(
    () => new Set(serviceAssignments.map((item) => item.catalogItemId)),
    [serviceAssignments],
  );
  const activeZoneCodes = useMemo(() => new Set(zones.filter((zone) => zone.status === "active").map((zone) => zone.zoneCode.trim().toUpperCase())), [zones]);
  const configurationValid = hours.length === 7 &&
    new Set(hours.map((item) => item.dayOfWeek)).size === 7 &&
    hours.every((item) =>
      validDate(item.effectiveFrom) &&
      (!item.effectiveTo || (validDate(item.effectiveTo) && item.effectiveTo >= item.effectiveFrom)) &&
      (item.isClosed
        ? !item.opensAt && !item.closesAt
        : validTime(item.opensAt) && validTime(item.closesAt) && item.opensAt! < item.closesAt!)
    ) &&
    modelAssignments.every((item) =>
      validDate(item.effectiveFrom) &&
      (!item.effectiveTo || (validDate(item.effectiveTo) && item.effectiveTo >= item.effectiveFrom))
    ) &&
    zones.every((item) => item.zoneCode.trim().length >= 2 && item.zoneName.trim().length >= 2) &&
    new Set(zones.map((item) => item.zoneCode.trim().toUpperCase())).size === zones.length &&
    lanes.every((item) => item.laneCode.trim() && item.laneName.trim().length >= 2) &&
    new Set(lanes.map((item) => item.laneCode.trim().toUpperCase())).size === lanes.length &&
    bays.every((item) =>
      item.bayCode.trim() &&
      item.bayName.trim().length >= 2 &&
      activeZoneCodes.has(item.zoneCode.trim().toUpperCase()) &&
      (!item.washModelId || modelAssignments.some((assignment) =>
        assignment.washModelId === item.washModelId && assignment.enabled && assignment.status === "active"
      ))
    ) &&
    new Set(bays.map((item) => item.bayCode.trim().toUpperCase())).size === bays.length;

  const setHour = (dayOfWeek: number, patch: Partial<LocationOperatingHoursInput>) =>
    setHours((current) => current.map((item) => item.dayOfWeek === dayOfWeek ? { ...item, ...patch } : item));
  const setZone = (index: number, patch: Partial<LocationZoneInput>) =>
    setZones((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  const setLane = (index: number, patch: Partial<LocationLaneInput>) =>
    setLanes((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  const setBay = (index: number, patch: Partial<LocationBayInput>) =>
    setBays((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));

  const saveConfiguration = () => {
    if (!locationId || !configurationValid) {
      setNotice({ message: "Kiểm tra giờ hoạt động, mã khu vực và liên kết khoang rửa trước khi lưu.", error: true });
      return;
    }
    setNotice({ message: "" });
    const data: LocationConfigurationInput = { washModels: modelAssignments, operatingHours: hours, zones, lanes, bays };
    updateConfiguration.mutate({ locationId, data }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetLocationConfigurationQueryKey(locationId) });
        setNotice({ message: "Đã lưu cấu hình vận hành cho địa điểm." });
      },
      onError: (error) => setNotice({ message: `Không thể lưu cấu hình. ${errorText(error)}`, error: true }),
    });
  };

  const saveServiceConfiguration = () => {
    const validAssignments = serviceAssignments.every((item) =>
      validDate(item.effectiveFrom) &&
      (!item.effectiveTo || (validDate(item.effectiveTo) && item.effectiveTo >= item.effectiveFrom))
    );
    if (!locationId || !validAssignments) {
      setNotice({ message: "Kiểm tra ngày hiệu lực của dịch vụ và tiện ích trước khi lưu.", error: true });
      return;
    }
    setNotice({ message: "" });
    updateServiceAssignments.mutate({ locationId, data: { assignments: serviceAssignments } }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetLocationServiceAssignmentsQueryKey(locationId) });
        setNotice({ message: "Đã lưu dịch vụ và tiện ích tại trạm." });
      },
      onError: (error) => setNotice({ message: `Không thể lưu dịch vụ và tiện ích. ${errorText(error)}`, error: true }),
    });
  };

  const addServiceAssignment = () => {
    if (!newServiceCatalogItemId || assignedServiceCatalogItemIds.has(newServiceCatalogItemId) || !validDate(serviceEffectiveFrom)) return;
    setServiceAssignments((current) => [...current, {
      catalogItemId: newServiceCatalogItemId,
      enabled: true,
      effectiveFrom: serviceEffectiveFrom,
      effectiveTo: null,
      status: "active",
    }]);
    setNewServiceCatalogItemId("");
  };

  const addModelAssignment = () => {
    if (!newModelId || assignedModelIds.has(newModelId)) return;
    setModelAssignments((current) => [...current, {
      washModelId: newModelId,
      enabled: true,
      effectiveFrom: modelEffectiveFrom,
      effectiveTo: null,
      status: "active",
    }]);
    setNewModelId("");
  };

  const openCatalogEditor = (model: WashModel | null = null) => {
    setNotice({ message: "" });
    setCatalogCode(model?.modelCode ?? "");
    setCatalogPlatformModelCode(model?.platformModelCode ?? "");
    setCatalogName(model?.modelName ?? "");
    setCatalogDescription(model?.description ?? "");
    setCatalogStatus(model?.status === "suspended" ? "suspended" : "active");
    setCatalogDialog(model ?? "create");
  };
  const submitCatalog = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!catalogPlatformModelCode) {
      setNotice({ message: "Chọn loại Wash Model nền tảng để phân loại chuẩn.", error: true });
      return;
    }
    const common = { modelName: catalogName.trim(), description: catalogDescription.trim() };
    const onSuccess = () => {
      void client.invalidateQueries({ queryKey: getListWashModelsQueryKey() });
      setCatalogDialog(null);
      setNotice({ message: catalogDialog === "create" ? "Đã tạo mẫu rửa." : "Đã cập nhật mẫu rửa." });
    };
    const onError = (error: unknown) => setNotice({ message: `Không thể lưu mẫu rửa. ${errorText(error)}`, error: true });
    if (catalogDialog === "create") {
      createWashModel.mutate({ data: { modelCode: catalogCode.trim().toUpperCase(), platformModelCode: catalogPlatformModelCode as "SELF_WASH" | "AUTOMATIC_WASH", ...common } }, { onSuccess, onError });
    } else if (catalogDialog) {
      updateWashModel.mutate({ id: catalogDialog.id, data: { ...common, platformModelCode: catalogPlatformModelCode as "SELF_WASH" | "AUTOMATIC_WASH", status: catalogStatus } }, { onSuccess, onError });
    }
  };

  const updatePending = updateConfiguration.isPending;
  const savedConfiguration = configurationQuery.data;
  const savedHours = savedConfiguration?.operatingHours ?? [];
  const savedZones = savedConfiguration?.zones ?? [];
  const savedLanes = savedConfiguration?.lanes ?? [];
  const savedBays = savedConfiguration?.bays ?? [];
  const launchChecks = [
    { label: "Hồ sơ cấu hình địa điểm", ready: savedConfiguration?.locationId === locationId, detail: savedConfiguration?.locationId === locationId ? "Đã tải cấu hình cho địa điểm đang chọn" : "Chưa có hồ sơ cấu hình từ API" },
    { label: "Mô hình rửa", ready: Boolean(savedConfiguration?.washModels.some((item) => item.enabled && item.status === "active")), detail: `${savedConfiguration?.washModels.filter((item) => item.enabled && item.status === "active").length ?? 0} mô hình đang bật` },
    { label: "Giờ hoạt động", ready: savedHours.length === 7 && savedHours.every((item) => validDate(dateInput(item.effectiveFrom)) && (item.isClosed || (validTime(item.opensAt) && validTime(item.closesAt)))), detail: `${savedHours.length}/7 ngày có cấu hình` },
    { label: "Khu vực", ready: savedZones.some((item) => item.status === "active"), detail: `${savedZones.filter((item) => item.status === "active").length} khu vực hoạt động` },
    { label: "Làn xe", ready: savedLanes.some((item) => item.status === "active"), detail: `${savedLanes.filter((item) => item.status === "active").length} làn hoạt động` },
    { label: "Khoang rửa", ready: savedBays.some((item) => item.status === "active"), detail: `${savedBays.filter((item) => item.status === "active").length} khoang hoạt động` },
    { label: "Thiết bị gắn với khoang", ready: savedBays.some((item) => item.machineId !== null), detail: `${savedBays.filter((item) => item.machineId !== null).length} khoang có mã máy` },
  ];
  const tabItems: Array<{ id: Tab; label: string; count?: number }> = [
    { id: "site", label: "01 · Thông tin trạm" },
    { id: "models", label: "02 · Mô hình & loại xe", count: modelAssignments.length },
    { id: "services", label: "03 · Dịch vụ & bổ sung" },
    { id: "pricing", label: "04 · Giá dịch vụ" },
    { id: "payments", label: "05 · Thanh toán" },
    { id: "bays", label: "06 · Khoang & thiết bị", count: bays.length },
    { id: "staff", label: "07 · Nhân sự & vai trò" },
    { id: "hours", label: "08 · Giờ & công suất", count: hours.length },
    { id: "workflow", label: "09 · Quy trình & QC" },
    { id: "launch", label: "10 · Checklist khai trương" },
    ...(admin ? [{ id: "catalog" as const, label: "Danh mục mẫu rửa", count: washModels.length }] : []),
  ];

  return (
    <Module>
      <PageHeading
        eyebrow="Quản trị mạng lưới / địa điểm"
        title="Cấu hình trạm rửa"
        description="Quản lý mô hình rửa, lịch mở cửa, khu vực, làn xe, khoang rửa và lịch sử trạng thái trong đúng phạm vi được cấp."
        action={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <select value={locationId} onChange={(event) => { setLocationId(event.target.value); setNotice({ message: "" }); }} className={`${textInputClass()} sm:min-w-64`} aria-label="Chọn địa điểm" data-testid="select-setup-location">
              <option value="">Chọn địa điểm</option>
              {locations.map((location) => <option key={location.id} value={location.id}>{location.locationName} · {location.locationCode}</option>)}
            </select>
            <ActionButton onClick={saveConfiguration} disabled={!locationId || !configurationValid || updatePending || configurationQuery.isLoading || configurationQuery.isError} testId="button-save-location-configuration">
              <Save className="h-4 w-4" /><SubmitLabel pending={updatePending}>Lưu cấu hình</SubmitLabel>
            </ActionButton>
          </div>
        }
      />

      {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
      {!admin && !partner ? (
        <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền cấu hình trạm"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Cấu hình chỉ hiển thị với Super Admin và đối tác được phân công.</p></Panel>
      ) : locationsQuery.isLoading ? <QueryState loading onRetry={() => void locationsQuery.refetch()} />
        : locationsQuery.isError ? <QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} />
          : !locations.length ? <Panel><QueryState loading={false} onRetry={() => void locationsQuery.refetch()} empty emptyTitle="Chưa có địa điểm trong phạm vi này" /></Panel>
            : (
              <>
                {selectedLocation && <Panel className="mb-5 flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#6e8984]">Địa điểm đang cấu hình</p><h2 className="mt-1 text-lg font-semibold text-[#2e4648]">{selectedLocation.locationName}</h2><p className="mt-1 font-mono text-xs text-[#82918f]">{selectedLocation.locationCode} · {selectedLocation.address || "Chưa có địa chỉ"}</p></div><div className="flex flex-wrap gap-2"><StatusTag value={selectedLocation.status} /><span className="rounded-full border border-[#dce7e5] bg-[#f7faf8] px-3 py-1 text-[10px] font-semibold text-[#687d78]">{modelAssignments.filter((item) => item.enabled && item.status === "active").length} mô hình rửa đang bật</span></div></Panel>}
                {selectedLocation && <div className="mb-4 flex items-center gap-2 text-[10px] text-[#6f8580]"><span className="rounded-full bg-[#e8f2ed] px-2.5 py-1 font-bold uppercase tracking-wider text-[#37766a]">Phạm vi trạm</span><span>Danh mục dịch vụ, phương tiện, giá và quy trình thuộc cấu hình trung tâm; chỉ nội dung có API mới có thể chỉnh tại đây.</span></div>}
                {configurationQuery.isLoading ? <Panel><QueryState loading onRetry={() => void configurationQuery.refetch()} /></Panel>
                  : configurationQuery.isError ? <Panel><QueryState loading={false} error={configurationQuery.error} onRetry={() => void configurationQuery.refetch()} /></Panel>
                    : (
                      <Panel className="overflow-hidden">
                        <nav className="flex gap-1 overflow-x-auto border-b border-[#e4ece9] bg-[#f8fbf9] p-2" aria-label="Cấu hình trạm">
                          {tabItems.map((item) => <button type="button" key={item.id} onClick={() => setTab(item.id)} className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${tab === item.id ? "bg-white text-[#176c70] shadow-sm" : "text-[#718481] hover:bg-white/70"}`} data-testid={`setup-tab-${item.id}`}>{item.label}{item.count !== undefined && <span className="rounded-full bg-[#edf5f2] px-1.5 py-0.5 font-mono text-[10px]">{item.count}</span>}</button>)}
                        </nav>
                        <div className="p-4 sm:p-6">
                           {tab === "site" && <section data-testid="setup-group-site-information">
                             <SectionIntro title="Thông tin trạm" description="Thông tin nhận dạng và trạng thái đọc trực tiếp từ hồ sơ địa điểm. Các trường này chưa thể sửa trong cấu hình trạm." />
                             {selectedLocation && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[
                               ["Mã địa điểm", selectedLocation.locationCode],
                               ["Tên địa điểm", selectedLocation.locationName],
                               ["Địa chỉ", selectedLocation.address || "Chưa có địa chỉ"],
                                ["Người liên hệ", selectedLocation.contactName || "Chưa cập nhật"],
                                ["Điện thoại", selectedLocation.contactPhone || "Chưa cập nhật"],
                                ["Email", selectedLocation.contactEmail || "Chưa cập nhật"],
                                ["Đối tác", partnersQuery.data?.find((item) => item.id === selectedLocation.partnerId)?.partnerName ?? "Chưa phân công"],
                                ["Thương hiệu", brandsQuery.data?.find((item) => item.id === selectedLocation.brandId)?.brandName ?? "Chưa gắn thương hiệu"],
                                ["Hình thức phát triển", (selectedLocation.developmentType ?? "franchise").replaceAll("_", " ")],
                                ["Chủ thể pháp lý", selectedLocation.legalEntityName || "Chưa cập nhật"],
                                ["Mã số thuế", selectedLocation.taxCode || "Chưa cập nhật"],
                                ["Đăng ký kinh doanh", selectedLocation.businessRegistrationNumber || "Chưa cập nhật"],
                                ["Quyền mặt bằng", (selectedLocation.propertyOwnership ?? "other").replaceAll("_", " ")],
                                ["Ngày hết hạn thuê", selectedLocation.leaseExpiryDate ?? "Chưa cập nhật"],
                                ["Diện tích đất", selectedLocation.landAreaSqm == null ? "Chưa cập nhật" : `${selectedLocation.landAreaSqm} m²`],
                                ["Diện tích xây dựng", selectedLocation.builtUpAreaSqm == null ? "Chưa cập nhật" : `${selectedLocation.builtUpAreaSqm} m²`],
                                ["Khoang dự kiến", selectedLocation.plannedBayCount == null ? "Chưa cập nhật" : String(selectedLocation.plannedBayCount)],
                                ["Công suất dự kiến / ngày", selectedLocation.expectedDailyCapacity == null ? "Chưa cập nhật" : String(selectedLocation.expectedDailyCapacity)],
                                ["Khai trương dự kiến", selectedLocation.plannedOpeningDate?.slice(0, 10) ?? "Chưa cập nhật"],
                                ["Tọa độ", selectedLocation.latitude == null || selectedLocation.longitude == null ? "Chưa cập nhật" : `${selectedLocation.latitude}, ${selectedLocation.longitude}`],
                               ["Trạng thái", selectedLocation.status],
                               ["Mã hồ sơ", selectedLocation.id],
                               ["Mã chi nhánh thiết bị", selectedLocation.legacyBranchId ? String(selectedLocation.legacyBranchId) : "Chưa liên kết"],
                             ].map(([label, value]) => <div key={label} className="rounded-xl border border-[#e2ebe7] bg-[#fbfdfb] p-4"><p className="text-[10px] font-bold uppercase tracking-wider text-[#82918f]">{label}</p><p className="mt-2 break-words text-sm font-semibold text-[#354b4d]" data-testid={`site-info-${label.toLowerCase().replaceAll(" ", "-")}`}>{value}</p></div>)}</div>}
                              {selectedLocation?.googleMapsUrl && <a href={selectedLocation.googleMapsUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[#cfe0d9] bg-white px-3 py-2 text-xs font-semibold text-[#3f8277] hover:bg-[#eef7f2]"><MapPin className="h-3.5 w-3.5"/>Mở vị trí Google Maps</a>}
                           </section>}
                           {tab === "services" && <section data-testid="setup-group-services">
                             <SectionIntro title="Dịch vụ và tiện ích được cung cấp tại trạm" description="Danh mục tên và mô tả do Super Admin quản lý tập trung. Tại đây, đối tác chỉ gán, bật/tắt và đặt ngày hiệu lực cho địa điểm đang được cấp quyền; giá được quản lý ở phần riêng." />
                             <div className="mb-5 rounded-xl border border-[#cfe1dc] bg-[#f4faf7] p-4">
                               <p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#37766a]">Danh mục trung tâm · chỉ xem</p>
                               <p className="mt-1 text-xs leading-5 text-[#617773]">Mã, tên, mô tả và trạng thái chuẩn thuộc sở hữu của Super Admin. Thay đổi trạng thái cung cấp và ngày hiệu lực bên dưới chỉ áp dụng cho {selectedLocation?.locationName ?? "trạm đang chọn"}.</p>
                             </div>
                             {serviceCatalogQuery.isLoading ? <QueryState loading onRetry={() => void serviceCatalogQuery.refetch()} />
                               : serviceCatalogQuery.isError ? <QueryState loading={false} error={serviceCatalogQuery.error} onRetry={() => void serviceCatalogQuery.refetch()} />
                                 : serviceAssignmentsQuery.isLoading ? <QueryState loading onRetry={() => void serviceAssignmentsQuery.refetch()} />
                                   : serviceAssignmentsQuery.isError ? <QueryState loading={false} error={serviceAssignmentsQuery.error} onRetry={() => void serviceAssignmentsQuery.refetch()} />
                                     : <>
                                       <div className="mb-5 flex flex-col gap-2 rounded-xl border border-[#e2ebe7] bg-white p-4 sm:flex-row sm:items-end">
                                         <FormField label="Mục từ danh mục trung tâm"><select value={newServiceCatalogItemId} onChange={(event) => setNewServiceCatalogItemId(event.target.value)} className={textInputClass()} data-testid="select-location-service-catalog"><option value="">Chọn dịch vụ hoặc tiện ích</option>{serviceCatalogItems.filter((item) => item.status === "active" && !assignedServiceCatalogItemIds.has(item.id)).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.itemType === "service" ? "Dịch vụ" : "Tiện ích"}</option>)}</select></FormField>
                                         <FormField label="Ngày hiệu lực từ"><input type="date" value={serviceEffectiveFrom} onChange={(event) => setServiceEffectiveFrom(event.target.value)} className={textInputClass()} data-testid="input-location-service-effective-from" /></FormField>
                                         <ActionButton kind="secondary" onClick={addServiceAssignment} disabled={!newServiceCatalogItemId || !validDate(serviceEffectiveFrom)} testId="button-add-location-service"><Plus className="h-4 w-4" />Gán vào trạm</ActionButton>
                                       </div>
                                       {serviceAssignments.length ? <div className="space-y-3">{serviceAssignments.map((assignment, index) => {
                                         const item = serviceCatalogItems.find((catalogItem) => catalogItem.id === assignment.catalogItemId);
                                         const canEnable = item?.status === "active";
                                         return <div key={`${assignment.catalogItemId}-${index}`} className="grid gap-3 rounded-xl border border-[#e2ebe7] bg-white p-4 sm:grid-cols-[1fr_135px_145px_145px] sm:items-end">
                                           <div className="min-w-0"><p className="text-sm font-semibold text-[#354b4d]">{item?.name ?? "Mục không còn trong danh mục"}</p><p className="mt-1 text-[10px] text-[#82918f]"><span className="font-mono">{item?.code ?? assignment.catalogItemId}</span> · {item?.itemType === "amenity" ? "Tiện ích" : "Dịch vụ"}{item?.status === "suspended" ? " · Danh mục đã tạm ngưng" : ""}</p><label className="mt-2 flex items-center gap-2 text-xs text-[#617773]"><input type="checkbox" checked={assignment.enabled} disabled={!canEnable} onChange={(event) => setServiceAssignments((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, enabled: event.target.checked } : row))} data-testid={`checkbox-location-service-enabled-${index}`} />Đang cung cấp tại trạm</label></div>
                                           <FormField label="Trạng thái tại trạm"><select value={assignment.status ?? "active"} onChange={(event) => setServiceAssignments((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, status: event.target.value as LocationServiceAssignmentInput["status"], enabled: event.target.value === "suspended" ? false : row.enabled } : row))} className={textInputClass()} data-testid={`select-location-service-status-${index}`}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>
                                           <FormField label="Hiệu lực từ"><input type="date" value={assignment.effectiveFrom} onChange={(event) => setServiceAssignments((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, effectiveFrom: event.target.value } : row))} className={textInputClass()} aria-label={`Ngày hiệu lực từ ${item?.name ?? "mục danh mục"}`} /></FormField>
                                           <FormField label="Hiệu lực đến"><input type="date" value={assignment.effectiveTo ?? ""} onChange={(event) => setServiceAssignments((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, effectiveTo: event.target.value || null } : row))} className={textInputClass()} aria-label={`Ngày hiệu lực đến ${item?.name ?? "mục danh mục"}`} /></FormField>
                                         </div>;
                                       })}</div> : <div className="rounded-lg border border-dashed border-[#d6e4df] p-8 text-center text-xs text-[#82918f]">Chưa gán dịch vụ hoặc tiện ích nào cho trạm.</div>}
                                       <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#e7efeb] pt-4"><p className="text-[10px] text-[#82918f]">Danh mục trung tâm và trạng thái gán theo trạm được lưu riêng.</p><ActionButton onClick={saveServiceConfiguration} disabled={updateServiceAssignments.isPending} testId="button-save-location-services"><Save className="h-4 w-4" /><SubmitLabel pending={updateServiceAssignments.isPending}>Lưu dịch vụ tại trạm</SubmitLabel></ActionButton></div>
                                     </>}
                           </section>}
                           {tab === "pricing" && <section data-testid="setup-group-pricing">
                             <SectionIntro title="Giá dịch vụ theo cấp kế thừa" description="Giá tại trạm ghi đè giá đối tác; nếu chưa có thì dùng giá đối tác, rồi đến giá nền tảng. Thay đổi do đối tác gửi sẽ chờ Super Admin duyệt." />
                             {selectedLocation && <ServicePricingPanel locationId={selectedLocation.id} partnerId={selectedLocation.partnerId ?? null} />}
                           </section>}
                           {tab === "payments" && <PaymentSetupPanel locationId={locationId} />}
                           {tab === "staff" && <UnavailableSetupGroup title="Nhân sự & vai trò" description="Phân công nhân sự và vai trò theo trạm chưa có API trong cấu hình hiện tại." />}
                           {tab === "workflow" && <UnavailableSetupGroup title="Quy trình & kiểm tra chất lượng" description="Mẫu quy trình và checklist QC được quản lý tập trung; cấu hình gắn mẫu theo trạm chưa được API hỗ trợ." />}
                           {tab === "launch" && <section data-testid="setup-group-launch-checklist">
                             <SectionIntro title="Checklist khai trương" description="Các mục bên dưới chỉ được suy ra từ trường API cấu hình địa điểm: mã địa điểm, mô hình rửa, giờ hoạt động, khu vực, làn và khoang." />
                             <div className="mb-4 rounded-xl border border-[#eadcb4] bg-[#fff9e9] p-4 text-xs leading-5 text-[#806826]">Trạng thái khai trương và kích hoạt trạm chưa được API hỗ trợ. Các mục chưa có cấu hình thật sẽ không được đánh dấu hoàn tất; không thể chuyển trạm sang hoạt động từ màn hình này.</div>
                             <div className="divide-y divide-[#e8efeb] rounded-xl border border-[#e2ebe7] bg-white">{launchChecks.map((check, index) => <div key={check.label} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center"><span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${check.ready ? "bg-[#e8f4ed] text-[#378260]" : "bg-[#f5eee0] text-[#9a7530]"}`}>{check.ready ? "✓" : "—"}</span><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-[#3b5450]">{check.label}</p><p className="mt-0.5 text-[10px] text-[#859591]">{check.detail}</p></div><span className={`text-[10px] font-bold ${check.ready ? "text-[#378260]" : "text-[#9a7530]"}`} data-testid={`launch-check-${index}`}>{check.ready ? "Đã có dữ liệu" : "Chưa hoàn tất"}</span></div>)}</div>
                             <div className="mt-4 grid gap-2 sm:grid-cols-2">{["Dịch vụ & bổ sung", "Giá dịch vụ", "Thanh toán", "Nhân sự & vai trò", "Quy trình & QC"].map((name) => <div key={name} className="flex items-center justify-between rounded-lg border border-dashed border-[#d8e3de] bg-[#fafcfb] px-3 py-2.5"><span className="text-xs text-[#657a75]">{name}</span><span className="rounded-full border border-[#dfe6e2] px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-[#81918c]">Chưa kết nối</span></div>)}</div>
                           </section>}
                           {(tab === "models" || tab === "hours") && <section>
                             {tab === "models" && <>
                             <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h3 className="font-semibold text-[#30494a]">Mô hình rửa dùng tại trạm</h3><p className="mt-1 text-xs text-[#82918f]">Chọn từ danh mục trung tâm. Loại phương tiện chưa có cấu hình riêng tại API trạm.</p></div><div className="flex flex-wrap gap-2"><select value={newModelId} onChange={(event) => setNewModelId(event.target.value)} className={`${textInputClass()} min-w-48`} aria-label="Chọn mô hình rửa" data-testid="select-setup-wash-model"><option value="">Chọn mô hình rửa</option>{activeWashModels.filter((model) => !assignedModelIds.has(model.id)).map((model) => <option key={model.id} value={model.id}>{model.modelName} · {model.modelCode}</option>)}</select><input type="date" value={modelEffectiveFrom} onChange={(event) => setModelEffectiveFrom(event.target.value)} className={`${textInputClass()} w-40`} aria-label="Ngày hiệu lực mô hình rửa" data-testid="input-model-effective-date" /><ActionButton kind="secondary" onClick={addModelAssignment} disabled={!newModelId || !validDate(modelEffectiveFrom)} testId="button-assign-wash-model"><Plus className="h-4 w-4" />Gắn mẫu</ActionButton></div></div>
                            {washModelsQuery.isError && <div className="mb-4"><QueryState loading={false} error={washModelsQuery.error} onRetry={() => void washModelsQuery.refetch()} /></div>}
                            <div className="mb-6 space-y-2">{modelAssignments.length ? modelAssignments.map((item, index) => {
                              const model = washModels.find((entry) => entry.id === item.washModelId);
                              return <div key={`${item.washModelId}-${item.effectiveFrom}-${index}`} className="grid gap-3 rounded-xl border border-[#e2ebe7] bg-white p-3 sm:grid-cols-[1fr_150px_140px_auto] sm:items-center"><div><p className="text-sm font-semibold text-[#354b4d]">{model?.modelName ?? "Mẫu rửa không khả dụng"}</p><p className="font-mono text-[10px] text-[#8a9a96]">{model?.modelCode ?? item.washModelId}</p></div><label className="flex items-center gap-2 text-xs text-[#617773]"><input type="checkbox" checked={item.enabled} onChange={(event) => setModelAssignments((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, enabled: event.target.checked, status: event.target.checked ? "active" : row.status } : row))} />Bật tại trạm</label><input type="date" value={item.effectiveFrom} onChange={(event) => setModelAssignments((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, effectiveFrom: event.target.value } : row))} className={textInputClass()} aria-label="Ngày hiệu lực mẫu rửa" /><button type="button" onClick={() => setModelAssignments((rows) => rows.filter((_, rowIndex) => rowIndex !== index))} className="rounded-lg p-2 text-[#a45c4e] hover:bg-[#fff3ef]" aria-label="Gỡ mô hình rửa"><Trash2 className="h-4 w-4" /></button></div>;
                            }) : <div className="rounded-lg border border-dashed border-[#d6e4df] p-5 text-center text-xs text-[#82918f]">Chưa gắn mô hình rửa cho trạm.</div>}</div>
                             <UnavailableSetupGroup title="Loại phương tiện" description="API cấu hình địa điểm hiện chưa lưu phạm vi phương tiện được phục vụ." />
                             </>}
                             {tab === "hours" && <>
                            <div className="mb-3 flex items-center gap-2"><Clock3 className="h-4 w-4 text-[#43827d]" /><h4 className="font-semibold text-[#354b4d]">Lịch mở cửa theo tuần</h4></div>
                            <div className="overflow-x-auto rounded-lg border border-[#e2ebe7]"><table className="w-full min-w-[780px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Ngày</th><th className="px-4 py-3">Mở cửa</th><th className="px-4 py-3">Đóng cửa</th><th className="px-4 py-3">Đóng cả ngày</th><th className="px-4 py-3">Hiệu lực từ</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{days.map(({ value, label }) => { const item = hours.find((row) => row.dayOfWeek === value); if (!item) return null; return <tr key={value}><td className="px-4 py-3 text-sm font-semibold text-[#405a57]">{label}</td><td className="px-4 py-3"><input type="time" value={item.opensAt ?? ""} disabled={item.isClosed} onChange={(event) => setHour(value, { opensAt: event.target.value || null })} className={`${textInputClass()} max-w-36`} aria-label={`${label} mở cửa`} /></td><td className="px-4 py-3"><input type="time" value={item.closesAt ?? ""} disabled={item.isClosed} onChange={(event) => setHour(value, { closesAt: event.target.value || null })} className={`${textInputClass()} max-w-36`} aria-label={`${label} đóng cửa`} /></td><td className="px-4 py-3"><input type="checkbox" checked={item.isClosed} onChange={(event) => setHour(value, { isClosed: event.target.checked, opensAt: event.target.checked ? null : item.opensAt, closesAt: event.target.checked ? null : item.closesAt })} aria-label={`${label} đóng cả ngày`} /></td><td className="px-4 py-3"><input type="date" value={item.effectiveFrom} onChange={(event) => setHour(value, { effectiveFrom: event.target.value })} className={`${textInputClass()} max-w-44`} aria-label={`${label} ngày hiệu lực`} /></td></tr>; })}</tbody></table></div>
                            {!configurationValid && <p className="mt-3 text-xs text-[#a45c4e]">Hãy nhập giờ mở/đóng hợp lệ hoặc đánh dấu ngày nghỉ trước khi lưu.</p>}
                             <UnavailableSetupGroup title="Công suất phục vụ" description="API chưa có trường công suất hoặc năng lực theo khung giờ; chưa thể cấu hình tại đây." />
                             </>}
                          </section>}

                           {tab === "bays" && <section>
                            <div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="font-semibold text-[#30494a]">Khu vực trong trạm</h3><p className="mt-1 text-xs text-[#82918f]">Ví dụ: tiếp nhận, rửa, hút bụi hoặc chăm sóc chi tiết.</p></div><ActionButton kind="secondary" onClick={() => setZones((current) => [...current, { zoneCode: "", zoneName: "", zoneType: "general", status: "active" }])}><Plus className="h-4 w-4" />Thêm khu vực</ActionButton></div>
                            {zones.length ? <div className="space-y-3">{zones.map((item, index) => <div key={item.id ?? `zone-${index}`} className="grid gap-3 rounded-xl border border-[#e2ebe7] bg-white p-4 sm:grid-cols-[150px_1fr_180px_160px_auto] sm:items-end"><FormField label="Mã"><input value={item.zoneCode} onChange={(event) => setZone(index, { zoneCode: event.target.value.toUpperCase() })} className={`${textInputClass()} font-mono`} /></FormField><FormField label="Tên khu vực"><input value={item.zoneName} onChange={(event) => setZone(index, { zoneName: event.target.value })} className={textInputClass()} /></FormField><FormField label="Loại khu vực"><input value={item.zoneType} onChange={(event) => setZone(index, { zoneType: event.target.value })} className={textInputClass()} /></FormField><FormField label="Trạng thái"><select value={item.status} onChange={(event) => setZone(index, { status: event.target.value as LocationZoneInput["status"] })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField><button type="button" onClick={() => setZones((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="mb-1 rounded-lg p-2 text-[#a45c4e] hover:bg-[#fff3ef]" aria-label="Ngừng khu vực"><Trash2 className="h-4 w-4" /></button></div>)}</div> : <div className="rounded-lg border border-dashed border-[#d6e4df] p-10 text-center text-xs text-[#82918f]">Chưa cấu hình khu vực. Thêm khu vực để tiếp tục.</div>}
                            <div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="font-semibold text-[#30494a]">Làn xe</h3><p className="mt-1 text-xs text-[#82918f]">Quản lý hướng vào, hướng ra hoặc làn hai chiều.</p></div><ActionButton kind="secondary" onClick={() => setLanes((current) => [...current, { laneCode: "", laneName: "", direction: "both", status: "active" }])}><Plus className="h-4 w-4" />Thêm làn</ActionButton></div>
                            {lanes.length ? <div className="space-y-3">{lanes.map((item, index) => <div key={item.id ?? `lane-${index}`} className="grid gap-3 rounded-xl border border-[#e2ebe7] bg-white p-4 sm:grid-cols-[150px_1fr_180px_180px_auto] sm:items-end"><FormField label="Mã làn"><input value={item.laneCode} onChange={(event) => setLane(index, { laneCode: event.target.value.toUpperCase() })} className={`${textInputClass()} font-mono`} /></FormField><FormField label="Tên làn"><input value={item.laneName} onChange={(event) => setLane(index, { laneName: event.target.value })} className={textInputClass()} /></FormField><FormField label="Hướng"><select value={item.direction} onChange={(event) => setLane(index, { direction: event.target.value as LocationLaneInput["direction"] })} className={textInputClass()}><option value="entry">Vào</option><option value="exit">Ra</option><option value="both">Hai chiều</option></select></FormField><FormField label="Trạng thái"><select value={item.status} onChange={(event) => setLane(index, { status: event.target.value as LocationLaneInput["status"] })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option><option value="maintenance">Bảo trì</option></select></FormField><button type="button" onClick={() => setLanes((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="mb-1 rounded-lg p-2 text-[#a45c4e] hover:bg-[#fff3ef]" aria-label="Ngừng làn xe"><Trash2 className="h-4 w-4" /></button></div>)}</div> : <div className="rounded-lg border border-dashed border-[#d6e4df] p-10 text-center text-xs text-[#82918f]">Chưa có làn xe. Thêm làn để quản lý luồng xe tại trạm.</div>}
                           <div className="mt-8">
                            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h3 className="font-semibold text-[#30494a]">Khoang rửa và thiết bị</h3><p className="mt-1 text-xs text-[#82918f]">Mỗi khoang thuộc một khu vực; thiết bị chỉ chọn trong chi nhánh cũ đã liên kết.</p></div><ActionButton kind="secondary" onClick={() => setBays((current) => [...current, { zoneCode: "", bayCode: "", bayName: "", bayType: "MANUAL_BAY", washModelId: null, machineId: null, status: "active" }])}><Plus className="h-4 w-4" />Thêm khoang</ActionButton></div>
                            {!selectedLocation?.legacyBranchId && <div className="mb-4 rounded-lg border border-[#eadcb4] bg-[#fff9e9] px-4 py-3 text-xs leading-5 text-[#876a1f]">Địa điểm chưa liên kết chi nhánh thiết bị cũ; bạn vẫn có thể cấu hình khoang, nhưng chưa thể gắn máy.</div>}
                            {deviceQuery.isError && <div className="mb-4"><QueryState loading={false} error={deviceQuery.error} onRetry={() => void deviceQuery.refetch()} /></div>}
                            {bays.length ? <div className="space-y-3">{bays.map((item, index) => <div key={item.id ?? `bay-${index}`} className="grid gap-3 rounded-xl border border-[#e2ebe7] bg-white p-4 sm:grid-cols-2 xl:grid-cols-4"><FormField label="Khu vực"><select value={item.zoneCode} onChange={(event) => setBay(index, { zoneCode: event.target.value })} className={textInputClass()}><option value="">Chọn khu vực</option>{zones.filter((zone) => zone.status === "active").map((zone) => <option key={zone.id ?? `${zone.zoneCode}-${zone.zoneName}`} value={zone.zoneCode}>{zone.zoneName} · {zone.zoneCode}</option>)}</select></FormField><FormField label="Mã khoang"><input value={item.bayCode} onChange={(event) => setBay(index, { bayCode: event.target.value.toUpperCase() })} className={`${textInputClass()} font-mono`} /></FormField><FormField label="Tên khoang"><input value={item.bayName} onChange={(event) => setBay(index, { bayName: event.target.value })} className={textInputClass()} /></FormField><FormField label="Loại khoang"><select value={item.bayType} onChange={(event) => setBay(index, { bayType: event.target.value as LocationBayInput["bayType"] })} className={textInputClass()}>{bayTypes.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></FormField><FormField label="Mô hình rửa"><select value={item.washModelId ?? ""} onChange={(event) => setBay(index, { washModelId: event.target.value || null })} className={textInputClass()}><option value="">Không gắn mô hình</option>{modelAssignments.filter((assignment) => assignment.enabled && assignment.status === "active").map((assignment) => { const model = washModels.find((entry) => entry.id === assignment.washModelId); return <option key={assignment.washModelId} value={assignment.washModelId}>{model?.modelName ?? model?.modelCode ?? assignment.washModelId}</option>; })}</select></FormField><FormField label="Thiết bị / máy"><select value={item.machineId ?? ""} onChange={(event) => setBay(index, { machineId: event.target.value ? Number(event.target.value) : null })} disabled={!selectedLocation?.legacyBranchId || deviceQuery.isLoading || deviceQuery.isError} className={textInputClass()}><option value="">Không gắn máy</option>{devices.map((device) => <option key={device.id} value={device.id}>{device.model || device.deviceType} · #{device.id}</option>)}</select></FormField><FormField label="Trạng thái"><select value={item.status} onChange={(event) => setBay(index, { status: event.target.value as LocationBayInput["status"] })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option><option value="maintenance">Bảo trì</option></select></FormField><div className="flex items-end justify-between gap-2"><p className="pb-2 text-[10px] text-[#899a97]">{item.id ? `ID ${item.id.slice(0, 8)}` : "Khoang mới"}</p><button type="button" onClick={() => setBays((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="mb-1 rounded-lg p-2 text-[#a45c4e] hover:bg-[#fff3ef]" aria-label="Ngừng khoang rửa"><Trash2 className="h-4 w-4" /></button></div></div>)}</div> : <div className="rounded-lg border border-dashed border-[#d6e4df] p-10 text-center text-xs text-[#82918f]">Chưa có khoang rửa. Thêm khoang sau khi tạo khu vực.</div>}
                           </div>
                           <section className="mt-8">
                            <div className="mb-4"><h3 className="font-semibold text-[#30494a]">Lịch sử trạng thái địa điểm</h3><p className="mt-1 text-xs text-[#82918f]">Hiển thị tối đa 30 lần thay đổi gần nhất; dữ liệu cũ được giữ nguyên.</p></div>
                            {configurationQuery.data?.statusHistory.length ? <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Thời điểm</th><th className="px-4 py-3">Từ</th><th className="px-4 py-3">Đến</th><th className="px-4 py-3">Lý do</th><th className="px-4 py-3">Người thực hiện</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{configurationQuery.data.statusHistory.map((entry) => <tr key={entry.id}><td className="px-4 py-3 text-xs text-[#526c6b]">{new Date(entry.createdAt).toLocaleString("vi-VN")}</td><td className="px-4 py-3">{entry.previousStatus ? <StatusTag value={entry.previousStatus} /> : "—"}</td><td className="px-4 py-3"><StatusTag value={entry.nextStatus} /></td><td className="px-4 py-3 text-xs text-[#617773]">{entry.reason || "—"}</td><td className="px-4 py-3 text-xs text-[#617773]">{entry.changedByName || "Hệ thống / dữ liệu ban đầu"}</td></tr>)}</tbody></table></div> : <div className="rounded-lg border border-dashed border-[#d6e4df] p-10 text-center text-xs text-[#82918f]">Chưa có lịch sử trạng thái.</div>}
                           </section>
                           </section>}

                          {tab === "catalog" && admin && <section>
                            <div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="font-semibold text-[#30494a]">Danh mục mô hình rửa</h3><p className="mt-1 text-xs text-[#82918f]">Mẫu dùng chung được quản lý bởi Super Admin; đối tác chỉ được gắn vào địa điểm của mình.</p></div><ActionButton onClick={() => openCatalogEditor()}><Plus className="h-4 w-4" />Thêm mẫu</ActionButton></div>
                            {washModelsQuery.isLoading ? <QueryState loading onRetry={() => void washModelsQuery.refetch()} />
                              : washModelsQuery.isError ? <QueryState loading={false} error={washModelsQuery.error} onRetry={() => void washModelsQuery.refetch()} />
                                : washModels.length ? <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Mã / tên mẫu</th><th className="px-4 py-3">Mô tả</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{washModels.map((model) => <tr key={model.id}><td className="px-4 py-3"><p className="font-semibold text-[#354b4d]">{model.modelName}</p><p className="font-mono text-[10px] text-[#899a97]">{model.modelCode}</p></td><td className="px-4 py-3 text-xs text-[#617773]">{model.description || "—"}</td><td className="px-4 py-3"><StatusTag value={model.status} /></td><td className="px-4 py-3 text-right"><button type="button" onClick={() => openCatalogEditor(model)} className="rounded-md px-3 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]">Sửa</button></td></tr>)}</tbody></table></div>
                                  : <QueryState loading={false} onRetry={() => void washModelsQuery.refetch()} empty emptyTitle="Chưa có mô hình rửa" />}
                          </section>}
                        </div>
                      </Panel>
                    )}
              </>
            )}

      {catalogDialog && <Dialog title={catalogDialog === "create" ? "Tạo mô hình rửa" : "Cập nhật mô hình rửa"} onClose={() => setCatalogDialog(null)}><form noValidate onSubmit={submitCatalog} className="space-y-4">
        {catalogDialog === "create" && <FormField label="Mã mô hình"><input value={catalogCode} onChange={(event) => setCatalogCode(event.target.value)} required minLength={2} maxLength={50} className={`${textInputClass()} font-mono uppercase`} /></FormField>}
        <FormField label="Loại mô hình nền tảng"><select value={catalogPlatformModelCode} onChange={(event) => setCatalogPlatformModelCode(event.target.value)} required className={textInputClass()}><option value="">Chọn loại mô hình</option><option value="SELF_WASH">Rửa tự phục vụ</option><option value="AUTOMATIC_WASH">Rửa tự động</option></select></FormField>
        <FormField label="Tên mô hình"><input value={catalogName} onChange={(event) => setCatalogName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} /></FormField>
        <FormField label="Mô tả"><textarea value={catalogDescription} onChange={(event) => setCatalogDescription(event.target.value)} maxLength={1000} className={`${textInputClass()} min-h-24 py-2`} /></FormField>
        {catalogDialog !== "create" && <FormField label="Trạng thái"><select value={catalogStatus} onChange={(event) => setCatalogStatus(event.target.value as typeof catalogStatus)} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>}
        {notice.message && <Feedback message={notice.message} error={notice.error} />}
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setCatalogDialog(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={createWashModel.isPending || updateWashModel.isPending}><SubmitLabel pending={createWashModel.isPending || updateWashModel.isPending}>Lưu</SubmitLabel></ActionButton></div>
      </form></Dialog>}
    </Module>
  );
}

function SectionIntro({ title, description }: { title: string; description: string }) {
  return <div className="mb-5 border-b border-[#e7efeb] pb-4"><h3 className="text-base font-semibold text-[#30494a]">{title}</h3><p className="mt-1 max-w-3xl text-xs leading-5 text-[#82918f]">{description}</p></div>;
}

function UnavailableSetupGroup({ title, description }: { title: string; description: string }) {
  return <section className="rounded-xl border border-dashed border-[#d7e3dd] bg-[#f9fcfa] p-5 sm:p-6" data-testid={`setup-unavailable-${title.toLowerCase().replaceAll(" ", "-")}`}>
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <span className="inline-flex shrink-0 rounded-full border border-[#e3e8e4] bg-[#f1f4f1] px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.13em] text-[#778780]">Chưa kết nối API</span>
      <div><h3 className="font-semibold text-[#30494a]">{title}</h3><p className="mt-1 max-w-3xl text-xs leading-5 text-[#82918f]">{description}</p><p className="mt-3 text-[10px] font-semibold text-[#9a7a43]">Chưa cấu hình được · không có dữ liệu mẫu hoặc thao tác chỉnh sửa.</p></div>
    </div>
  </section>;
}
