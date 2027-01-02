import { BAY_TYPES, ZONE_TYPES, bayTypeLabel } from "@/lib/washCatalog";
import { SiteLaunchApprovalPanel } from "@/components/portal/SiteLaunchApprovalPanel";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Clock3, MapPin, Plus, Save, Settings2, Trash2 } from "lucide-react";
import {
  getGetLocationConfigurationQueryKey,
  getListDevicesQueryKey,
  getListLocationsQueryKey,
  getListPartnersQueryKey,
  getListBrandsQueryKey,
  getListWashModelsQueryKey,
  getGetPlatformWashModelsQueryKey,
  useCreateWashModel,
  useGetLocationConfiguration,
  useListDevices,
  useListLocations,
  useListPartners,
  useListBrands,
  useListWashModels,
  useGetPlatformWashModels,
  useUpdateLocationConfiguration,
  useUpdateWashModel,
  useUpdateSiteSetupProgress,
  getGetSiteSetupProgressQueryKey,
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
import { StationServicesPanel } from "@/pages/portal/StationServicesPage";
import { ServicePricingPanel } from "@/pages/portal/ServicePricingPanel";
import { SiteStaffPanel } from "./SiteStaffPanel";
import { SiteSetupWorkflow } from "./SiteSetupWorkflow";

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
  const platformWashModelsQuery = useGetPlatformWashModels({
    query: { queryKey: getGetPlatformWashModelsQueryKey(), enabled: admin },
  });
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
  const updateProgress = useUpdateSiteSetupProgress();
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
  const platformModelOptions = (platformWashModelsQuery.data ?? []).filter((model) =>
    model.status === "active" && model.approvalStatus === "approved",
  );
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

  // Bay types allowed for a wash model come from its platform model's bay requirements
  // (Bay Type Master); without a model (or for partners without that data) use the standard list.
  const bayTypeOptions = (washModelId: string | null | undefined): Array<{ code: string; label: string }> => {
    const model = washModels.find((entry) => entry.id === washModelId);
    const platform = (platformWashModelsQuery.data ?? []).find((entry) => entry.modelCode === model?.platformModelCode);
    const codes = platform?.bayRequirements.filter((bay) => bay.status === "active").map((bay) => bay.bayType) ?? [];
    return codes.length ? codes.map((code) => ({ code, label: bayTypeLabel(code) })) : BAY_TYPES.map((type) => ({ code: type.code, label: type.label }));
  };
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
      createWashModel.mutate({ data: { modelCode: catalogCode.trim().toUpperCase(), platformModelCode: catalogPlatformModelCode, ...common } }, { onSuccess, onError });
    } else if (catalogDialog) {
      updateWashModel.mutate({ id: catalogDialog.id, data: { ...common, platformModelCode: catalogPlatformModelCode, status: catalogStatus } }, { onSuccess, onError });
    }
  };

  const updatePending = updateConfiguration.isPending;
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

  const stepOrder: Tab[] = ["site", "models", "services", "pricing", "payments", "bays", "hours", "staff", "workflow", "launch"];
  const stepMeta: Record<Tab, { title: string; hint: string }> = {
    site: { title: "Thông tin trạm", hint: "Kiểm tra tên, địa chỉ, Google Maps và người liên hệ. Nếu cần sửa, mở hồ sơ địa điểm." },
    models: { title: "Mô hình rửa & loại xe", hint: "Chọn mô hình rửa trạm sử dụng, bấm Lưu; sau đó tick loại xe được phục vụ cho từng mô hình." },
    services: { title: "Dịch vụ & tiện ích", hint: "Chọn các dịch vụ trạm cung cấp từ danh mục trung tâm rồi bấm Lưu." },
    pricing: { title: "Giá dịch vụ", hint: "Mỗi dịch vụ cần một giá đã duyệt. Giá do đối tác đề xuất sẽ chờ Super Admin duyệt." },
    payments: { title: "Thanh toán", hint: "Bật các phương thức thanh toán trạm nhận (tiền mặt, chuyển khoản, QR…)." },
    bays: { title: "Khu vực, khoang & thiết bị", hint: "Tạo ít nhất một khu vực và một khoang rửa cho mỗi mô hình. Khoang tự động/tự phục vụ cần gắn máy." },
    hours: { title: "Giờ hoạt động", hint: "Nhập giờ mở/đóng cửa cho đủ 7 ngày hoặc đánh dấu ngày nghỉ." },
    staff: { title: "Nhân sự", hint: "Phân công quản lý trạm và nhân viên. Tài khoản phải đăng ký trước khi được phân công." },
    workflow: { title: "Quy trình & QC", hint: "Quy trình rửa và tiêu chí kiểm tra chất lượng lấy theo mô hình rửa đã chọn." },
    launch: { title: "Checklist & phê duyệt khai trương", hint: "Hoàn tất checklist, gửi duyệt; trạm chỉ nhận xe sau khi Super Admin phê duyệt." },
    catalog: { title: "Danh mục mẫu rửa (Super Admin)", hint: "Tạo mô hình rửa của mạng lưới từ mô hình nền tảng đã duyệt." },
  };
  const stepIndex = stepOrder.indexOf(tab);
  const goStep = (offset: number) => {
    const next = stepOrder[Math.min(stepOrder.length - 1, Math.max(0, (stepIndex < 0 ? 0 : stepIndex) + offset))];
    setNotice({ message: "" });
    setTab(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (locationId) {
      updateProgress.mutate({ locationId, data: { currentStep: stepOrder.indexOf(next) + 1 } }, {
        onSuccess: () => void client.invalidateQueries({ queryKey: getGetSiteSetupProgressQueryKey(locationId) }),
      });
    }
  };
  const configurationStep = tab === "models" || tab === "bays" || tab === "hours";
  const saveStep = (andContinue: boolean) => {
    if (configurationStep) {
      if (!locationId || !configurationValid) {
        setNotice({ message: "Kiểm tra giờ hoạt động, mã khu vực và liên kết khoang rửa trước khi lưu.", error: true });
        return;
      }
      updateConfiguration.mutate({ locationId, data: { washModels: modelAssignments, operatingHours: hours, zones, lanes, bays } }, {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: getGetLocationConfigurationQueryKey(locationId) });
          void client.invalidateQueries();
          setNotice({ message: "Đã lưu." });
          if (andContinue) goStep(1);
        },
        onError: (error) => setNotice({ message: `Không thể lưu. ${errorText(error)}`, error: true }),
      });
    } else if (tab === "services") {
      updateServiceAssignments.mutate({ locationId, data: { assignments: serviceAssignments } }, {
        onSuccess: () => {
          void client.invalidateQueries();
          setNotice({ message: "Đã lưu dịch vụ." });
          if (andContinue) goStep(1);
        },
        onError: (error) => setNotice({ message: `Không thể lưu dịch vụ. ${errorText(error)}`, error: true }),
      });
    } else if (andContinue) {
      goStep(1);
    }
  };
  const savingStep = updateConfiguration.isPending || updateServiceAssignments.isPending;

  return (
    <Module>
      <PageHeading
        eyebrow="Quản trị mạng lưới / địa điểm"
        title="Cấu hình trạm rửa"
        description="Làm lần lượt 10 bước bên trái. Mỗi bước có nút Lưu; tiến độ được ghi lại để làm tiếp sau."
        action={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <select value={locationId} onChange={(event) => { setLocationId(event.target.value); setNotice({ message: "" }); }} className={`${textInputClass()} sm:min-w-64`} aria-label="Chọn địa điểm" data-testid="select-setup-location">
              <option value="">Chọn địa điểm</option>
              {locations.map((location) => <option key={location.id} value={location.id}>{location.locationName} · {location.locationCode}</option>)}
            </select>
            {admin && <ActionButton kind="secondary" onClick={() => setTab("catalog")} testId="button-open-wash-model-catalog"><Settings2 className="h-4 w-4" />Danh mục mẫu rửa</ActionButton>}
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
                {configurationQuery.isLoading ? <Panel><QueryState loading onRetry={() => void configurationQuery.refetch()} /></Panel>
                  : configurationQuery.isError ? <Panel><QueryState loading={false} error={configurationQuery.error} onRetry={() => void configurationQuery.refetch()} /></Panel>
                    : (
                      <div className="grid gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
                        <aside className="lg:sticky lg:top-4 lg:self-start">
                          {selectedLocation && <SiteSetupWorkflow section="stepper" activeTab={tab} syncFromProgress={!requestedTab} locationId={selectedLocation.id} locationName={selectedLocation.locationName} canCreateTemplate={admin} onStep={setTab} />}
                        </aside>
                      <Panel className="overflow-hidden">
                        <header className="flex items-start gap-3 border-b border-[#e4ece9] bg-[#f8fbf9] px-4 py-4 sm:px-6">
                          {stepIndex >= 0 && <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#1d6867] text-xs font-bold text-white">{stepIndex + 1}</span>}
                          <div><h2 className="text-base font-semibold text-[#26403f]">{stepMeta[tab].title}</h2><p className="mt-0.5 text-xs leading-5 text-[#6f8580]">{stepMeta[tab].hint}</p></div>
                        </header>
                        <div className="p-4 sm:p-6">
                           {tab === "site" && <section data-testid="setup-group-site-information">
                             {selectedLocation && <details className="mb-4 rounded-xl border border-[#e2ebe7] bg-white p-4"><summary className="cursor-pointer text-xs font-semibold text-[#30494a]">Bắt đầu nhanh: áp dụng mẫu cấu hình của trạm khác</summary><div className="mt-3"><SiteSetupWorkflow section="templates" locationId={selectedLocation.id} locationName={selectedLocation.locationName} canCreateTemplate={admin} onStep={setTab} /></div></details>}
                             {selectedLocation && <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d7e8df] bg-[#f6fbf8] p-4"><div><p className="text-sm font-semibold text-[#2e4648]">{selectedLocation.locationName}</p><p className="mt-0.5 text-xs text-[#6f8580]">{selectedLocation.address || "Chưa có địa chỉ"} · {selectedLocation.contactName || "chưa có người liên hệ"} {selectedLocation.contactPhone ? `· ${selectedLocation.contactPhone}` : ""}</p></div><Link href={`/locations?edit=${selectedLocation.id}`} className="inline-flex min-h-9 items-center rounded-lg border border-[#cfe0d9] bg-white px-3 text-xs font-semibold text-[#3f8277] hover:bg-[#eef7f2]">Sửa hồ sơ địa điểm</Link></div>}
                             <details className="group"><summary className="mb-3 cursor-pointer text-xs font-semibold text-[#3f8277]">Xem toàn bộ hồ sơ trạm</summary>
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
                           </details>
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
                             {locationId && <div className="mt-6"><h3 className="mb-3 text-sm font-semibold text-[#30494a]">Dịch vụ đang bán tại trạm</h3><StationServicesPanel locationId={locationId} /></div>}
                           </section>}
                           {tab === "pricing" && <section data-testid="setup-group-pricing">
                             
                             {selectedLocation && <ServicePricingPanel locationId={selectedLocation.id} partnerId={selectedLocation.partnerId ?? null} />}
                           </section>}
                           {tab === "payments" && <PaymentSetupPanel locationId={locationId} />}
                            {tab === "staff" && selectedLocation && <SiteStaffPanel locationId={selectedLocation.id} />}
                           {tab === "workflow" && <section data-testid="setup-group-workflow">
                             {modelAssignments.filter((item) => item.enabled).length === 0 ? <div className="rounded-lg border border-dashed border-[#d6e4df] p-6 text-center text-xs text-[#82918f]">Chưa có mô hình rửa đang bật. Hoàn tất bước 2 trước.</div>
                               : <div className="space-y-4">{modelAssignments.filter((item) => item.enabled).map((item) => {
                                 const model = washModels.find((entry) => entry.id === item.washModelId);
                                 const platform = (platformWashModelsQuery.data ?? []).find((entry) => entry.modelCode === model?.platformModelCode);
                                 return <div key={item.washModelId} className="rounded-xl border border-[#e2ebe7] bg-white p-4">
                                   <p className="text-sm font-semibold text-[#354b4d]">{model?.modelName ?? "Mô hình"} <span className="font-mono text-[10px] text-[#899a97]">{model?.platformModelCode}</span></p>
                                   {!platform ? <p className="mt-2 text-xs text-[#82918f]">Quy trình và tiêu chí QC do Super Admin quản lý theo mô hình nền tảng.</p> : <div className="mt-3 grid gap-4 md:grid-cols-2">
                                     <div><p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#6e8984]">Các bước quy trình</p><ol className="space-y-1.5">{(platform.workflowTemplates ?? []).filter((step) => step.status === "active").sort((x, y) => x.sequence - y.sequence).map((step) => <li key={step.stepCode} className="flex gap-2 text-xs text-[#4b625f]"><span className="font-mono text-[#8aa09a]">{step.sequence}.</span>{step.stepName}{step.durationMinutes ? <span className="text-[#9aa8a3]"> · {step.durationMinutes} phút</span> : null}</li>)}</ol></div>
                                     <div><p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#6e8984]">Tiêu chí kiểm tra chất lượng</p><ul className="space-y-1.5">{(platform.qcTemplates ?? []).filter((check) => check.status === "active").sort((x, y) => x.sequence - y.sequence).map((check) => <li key={check.checkCode} className="text-xs text-[#4b625f]">✓ {check.checkName}{check.acceptanceCriteria ? <span className="block pl-4 text-[10px] text-[#8a9b96]">{check.acceptanceCriteria}</span> : null}</li>)}</ul></div>
                                   </div>}
                                 </div>;
                               })}</div>}
                             <p className="mt-4 rounded-lg bg-[#f4faf7] p-3 text-xs text-[#617773]">Sau khi chạy thử quy trình tại trạm, đánh dấu mục “Quy trình rửa & QC” là hoàn tất ở bước 10.</p>
                           </section>}
                           {tab === "launch" && <section data-testid="setup-group-launch-checklist">
                              <SiteLaunchApprovalPanel key={locationId} locationId={locationId} admin={admin} />
                              <SectionIntro title="Checklist khai trương" description="Checklist từng mục, người phụ trách, hạn và lịch sử được lưu ở mục Khai trương." />
                              <div className="mt-4 rounded-xl border border-[#cfe1dc] bg-[#f4faf7] p-4">
                                <p className="text-xs leading-5 text-[#617773]">Mở checklist vận hành để xem điều kiện mô hình rửa, thiết bị, dịch vụ, giá, thanh toán, giờ hoạt động, nhân sự, quy trình QC và kết nối nền tảng.</p>
                                <Link href={`/site-development?view=launch&locationId=${locationId}`} className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg bg-[#176c70] px-3.5 text-xs font-semibold text-white hover:bg-[#125e61]" data-testid="link-open-site-development-checklist">Mở checklist khai trương</Link>
                              </div>
                           </section>}
                           {(tab === "models" || tab === "hours") && <section>
                             {tab === "models" && <>
                             <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h3 className="font-semibold text-[#30494a]">Mô hình rửa dùng tại trạm</h3><p className="mt-1 text-xs text-[#82918f]">Chọn từ danh mục trung tâm; mô hình chỉ có hiệu lực sau khi bấm Lưu cấu hình.</p></div><div className="flex flex-wrap gap-2"><select value={newModelId} onChange={(event) => setNewModelId(event.target.value)} className={`${textInputClass()} min-w-48`} aria-label="Chọn mô hình rửa" data-testid="select-setup-wash-model"><option value="">Chọn mô hình rửa</option>{activeWashModels.filter((model) => !assignedModelIds.has(model.id)).map((model) => <option key={model.id} value={model.id}>{model.modelName} · {model.modelCode}</option>)}</select><input type="date" value={modelEffectiveFrom} onChange={(event) => setModelEffectiveFrom(event.target.value)} className={`${textInputClass()} w-40`} aria-label="Ngày hiệu lực mô hình rửa" data-testid="input-model-effective-date" /><ActionButton kind="secondary" onClick={addModelAssignment} disabled={!newModelId || !validDate(modelEffectiveFrom)} testId="button-assign-wash-model"><Plus className="h-4 w-4" />Gắn mẫu</ActionButton></div></div>
                            {washModelsQuery.isError && <div className="mb-4"><QueryState loading={false} error={washModelsQuery.error} onRetry={() => void washModelsQuery.refetch()} /></div>}
                            <div className="mb-6 space-y-2">{modelAssignments.length ? modelAssignments.map((item, index) => {
                              const model = washModels.find((entry) => entry.id === item.washModelId);
                              return <div key={`${item.washModelId}-${item.effectiveFrom}-${index}`} className="grid gap-3 rounded-xl border border-[#e2ebe7] bg-white p-3 sm:grid-cols-[1fr_150px_140px_auto] sm:items-center"><div><p className="text-sm font-semibold text-[#354b4d]">{model?.modelName ?? "Mẫu rửa không khả dụng"}</p><p className="font-mono text-[10px] text-[#8a9a96]">{model?.modelCode ?? item.washModelId}</p></div><label className="flex items-center gap-2 text-xs text-[#617773]"><input type="checkbox" checked={item.enabled} onChange={(event) => setModelAssignments((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, enabled: event.target.checked, status: event.target.checked ? "active" : row.status } : row))} />Bật tại trạm</label><input type="date" value={item.effectiveFrom} onChange={(event) => setModelAssignments((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, effectiveFrom: event.target.value } : row))} className={textInputClass()} aria-label="Ngày hiệu lực mẫu rửa" /><button type="button" onClick={() => setModelAssignments((rows) => rows.filter((_, rowIndex) => rowIndex !== index))} className="rounded-lg p-2 text-[#a45c4e] hover:bg-[#fff3ef]" aria-label="Gỡ mô hình rửa"><Trash2 className="h-4 w-4" /></button></div>;
                            }) : <div className="rounded-lg border border-dashed border-[#d6e4df] p-5 text-center text-xs text-[#82918f]">Chưa gắn mô hình rửa cho trạm.</div>}</div>
                             <div className="rounded-xl border border-[#d7e8df] bg-[#f6fbf8] p-4"><p className="mb-2 text-xs font-semibold text-[#30494a]">Loại xe được phục vụ</p><p className="mb-3 text-[11px] text-[#6f8580]">Sau khi lưu mô hình rửa, chọn loại xe cho từng mô hình rồi bấm “Lưu lựa chọn”.</p>{selectedLocation && <SiteSetupWorkflow section="vehicles" locationId={selectedLocation.id} locationName={selectedLocation.locationName} canCreateTemplate={admin} onStep={setTab} />}</div>
                             </>}
                             {tab === "hours" && <>
                            <div className="mb-3 flex items-center gap-2"><Clock3 className="h-4 w-4 text-[#43827d]" /><h4 className="font-semibold text-[#354b4d]">Lịch mở cửa theo tuần</h4><div className="ml-auto flex flex-wrap gap-2">{[["07:00", "21:00"], ["06:00", "22:00"], ["08:00", "20:00"]].map(([opensAt, closesAt]) => <button key={opensAt} type="button" onClick={() => setHours((current) => current.map((item) => ({ ...item, opensAt, closesAt, isClosed: false })))} className="rounded-lg border border-[#d2dfd8] bg-white px-2.5 py-1.5 text-[10px] font-semibold text-[#51766a] hover:bg-[#f2f8f4]" data-testid={`button-hours-preset-${opensAt}`}>Cả tuần {opensAt}–{closesAt}</button>)}</div></div>
                            <div className="overflow-x-auto rounded-lg border border-[#e2ebe7]"><table className="w-full min-w-[780px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Ngày</th><th className="px-4 py-3">Mở cửa</th><th className="px-4 py-3">Đóng cửa</th><th className="px-4 py-3">Đóng cả ngày</th><th className="px-4 py-3">Hiệu lực từ</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{days.map(({ value, label }) => { const item = hours.find((row) => row.dayOfWeek === value); if (!item) return null; return <tr key={value}><td className="px-4 py-3 text-sm font-semibold text-[#405a57]">{label}</td><td className="px-4 py-3"><input type="time" value={item.opensAt ?? ""} disabled={item.isClosed} onChange={(event) => setHour(value, { opensAt: event.target.value || null })} className={`${textInputClass()} max-w-36`} aria-label={`${label} mở cửa`} /></td><td className="px-4 py-3"><input type="time" value={item.closesAt ?? ""} disabled={item.isClosed} onChange={(event) => setHour(value, { closesAt: event.target.value || null })} className={`${textInputClass()} max-w-36`} aria-label={`${label} đóng cửa`} /></td><td className="px-4 py-3"><input type="checkbox" checked={item.isClosed} onChange={(event) => setHour(value, { isClosed: event.target.checked, opensAt: event.target.checked ? null : item.opensAt, closesAt: event.target.checked ? null : item.closesAt })} aria-label={`${label} đóng cả ngày`} /></td><td className="px-4 py-3"><input type="date" value={item.effectiveFrom} onChange={(event) => setHour(value, { effectiveFrom: event.target.value })} className={`${textInputClass()} max-w-44`} aria-label={`${label} ngày hiệu lực`} /></td></tr>; })}</tbody></table></div>
                            {!configurationValid && <p className="mt-3 text-xs text-[#a45c4e]">Hãy nhập giờ mở/đóng hợp lệ hoặc đánh dấu ngày nghỉ trước khi lưu.</p>}
                             <p className="mt-4 rounded-lg bg-[#f4faf7] p-3 text-xs text-[#617773]">Công suất dự kiến: <b>{selectedLocation?.expectedDailyCapacity ?? "chưa nhập"}</b> xe/ngày · {selectedLocation?.plannedBayCount ?? 0} khoang dự kiến (chỉnh trong hồ sơ địa điểm).</p>
                             </>}
                          </section>}

                           {tab === "bays" && <section>
                            <div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="font-semibold text-[#30494a]">Khu vực trong trạm</h3><p className="mt-1 text-xs text-[#82918f]">Ví dụ: tiếp nhận, rửa, hút bụi hoặc chăm sóc chi tiết.</p></div><ActionButton kind="secondary" onClick={() => setZones((current) => [...current, { zoneCode: `Z${current.length + 1}`, zoneName: current.length ? `Khu vực ${current.length + 1}` : "Khu rửa chính", zoneType: "wash", status: "active" }])}><Plus className="h-4 w-4" />Thêm khu vực</ActionButton></div>
                            {zones.length ? <div className="space-y-3">{zones.map((item, index) => <div key={item.id ?? `zone-${index}`} className="grid gap-3 rounded-xl border border-[#e2ebe7] bg-white p-4 sm:grid-cols-[150px_1fr_180px_160px_auto] sm:items-end"><FormField label="Mã"><input value={item.zoneCode} onChange={(event) => setZone(index, { zoneCode: event.target.value.toUpperCase() })} className={`${textInputClass()} font-mono`} /></FormField><FormField label="Tên khu vực"><input value={item.zoneName} onChange={(event) => setZone(index, { zoneName: event.target.value })} className={textInputClass()} /></FormField><FormField label="Loại khu vực"><select value={item.zoneType} onChange={(event) => setZone(index, { zoneType: event.target.value })} className={textInputClass()}>{ZONE_TYPES.map((type) => <option key={type.code} value={type.code}>{type.label}</option>)}{item.zoneType && !ZONE_TYPES.some((type) => type.code === item.zoneType) && <option value={item.zoneType}>{item.zoneType}</option>}</select></FormField><FormField label="Trạng thái"><select value={item.status} onChange={(event) => setZone(index, { status: event.target.value as LocationZoneInput["status"] })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField><button type="button" onClick={() => setZones((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="mb-1 rounded-lg p-2 text-[#a45c4e] hover:bg-[#fff3ef]" aria-label="Ngừng khu vực"><Trash2 className="h-4 w-4" /></button></div>)}</div> : <div className="rounded-lg border border-dashed border-[#d6e4df] p-10 text-center text-xs text-[#82918f]">Chưa cấu hình khu vực. Thêm khu vực để tiếp tục.</div>}
                            <div className="mb-4 flex items-start justify-between gap-3"><div><h3 className="font-semibold text-[#30494a]">Làn xe</h3><p className="mt-1 text-xs text-[#82918f]">Quản lý hướng vào, hướng ra hoặc làn hai chiều.</p></div><ActionButton kind="secondary" onClick={() => setLanes((current) => [...current, { laneCode: `L${current.length + 1}`, laneName: `Làn ${current.length + 1}`, direction: "both", status: "active" }])}><Plus className="h-4 w-4" />Thêm làn</ActionButton></div>
                            {lanes.length ? <div className="space-y-3">{lanes.map((item, index) => <div key={item.id ?? `lane-${index}`} className="grid gap-3 rounded-xl border border-[#e2ebe7] bg-white p-4 sm:grid-cols-[150px_1fr_180px_180px_auto] sm:items-end"><FormField label="Mã làn"><input value={item.laneCode} onChange={(event) => setLane(index, { laneCode: event.target.value.toUpperCase() })} className={`${textInputClass()} font-mono`} /></FormField><FormField label="Tên làn"><input value={item.laneName} onChange={(event) => setLane(index, { laneName: event.target.value })} className={textInputClass()} /></FormField><FormField label="Hướng"><select value={item.direction} onChange={(event) => setLane(index, { direction: event.target.value as LocationLaneInput["direction"] })} className={textInputClass()}><option value="entry">Vào</option><option value="exit">Ra</option><option value="both">Hai chiều</option></select></FormField><FormField label="Trạng thái"><select value={item.status} onChange={(event) => setLane(index, { status: event.target.value as LocationLaneInput["status"] })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option><option value="maintenance">Bảo trì</option></select></FormField><button type="button" onClick={() => setLanes((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="mb-1 rounded-lg p-2 text-[#a45c4e] hover:bg-[#fff3ef]" aria-label="Ngừng làn xe"><Trash2 className="h-4 w-4" /></button></div>)}</div> : <div className="rounded-lg border border-dashed border-[#d6e4df] p-10 text-center text-xs text-[#82918f]">Chưa có làn xe. Thêm làn để quản lý luồng xe tại trạm.</div>}
                           <div className="mt-8">
                            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h3 className="font-semibold text-[#30494a]">Khoang rửa và thiết bị</h3><p className="mt-1 text-xs text-[#82918f]">Mỗi khoang thuộc một khu vực; thiết bị chỉ chọn trong chi nhánh cũ đã liên kết.</p></div><ActionButton kind="secondary" onClick={() => setBays((current) => { const enabledModels = modelAssignments.filter((item) => item.enabled && item.status === "active"); const washModelId = enabledModels.length === 1 ? enabledModels[0].washModelId : null; const bayType = (washModelId ? bayTypeOptions(washModelId)[0]?.code : undefined) ?? "MANUAL_BAY"; return [...current, { zoneCode: zones.find((zone) => zone.status === "active")?.zoneCode ?? "", bayCode: `B${current.length + 1}`, bayName: `Khoang ${current.length + 1}`, bayType, washModelId, machineId: null, status: "active" }]; })}><Plus className="h-4 w-4" />Thêm khoang</ActionButton></div>
                            {!selectedLocation?.legacyBranchId && <div className="mb-4 rounded-lg border border-[#eadcb4] bg-[#fff9e9] px-4 py-3 text-xs leading-5 text-[#876a1f]">Địa điểm chưa liên kết chi nhánh thiết bị cũ; bạn vẫn có thể cấu hình khoang, nhưng chưa thể gắn máy.</div>}
                            {deviceQuery.isError && <div className="mb-4"><QueryState loading={false} error={deviceQuery.error} onRetry={() => void deviceQuery.refetch()} /></div>}
                            {bays.length ? <div className="space-y-3">{bays.map((item, index) => <div key={item.id ?? `bay-${index}`} className="grid gap-3 rounded-xl border border-[#e2ebe7] bg-white p-4 sm:grid-cols-2 xl:grid-cols-4"><FormField label="Khu vực"><select value={item.zoneCode} onChange={(event) => setBay(index, { zoneCode: event.target.value })} className={textInputClass()}><option value="">Chọn khu vực</option>{zones.filter((zone) => zone.status === "active").map((zone) => <option key={zone.id ?? `${zone.zoneCode}-${zone.zoneName}`} value={zone.zoneCode}>{zone.zoneName} · {zone.zoneCode}</option>)}</select></FormField><FormField label="Mã khoang"><input value={item.bayCode} onChange={(event) => setBay(index, { bayCode: event.target.value.toUpperCase() })} className={`${textInputClass()} font-mono`} /></FormField><FormField label="Tên khoang"><input value={item.bayName} onChange={(event) => setBay(index, { bayName: event.target.value })} className={textInputClass()} /></FormField><FormField label="Loại khoang"><select value={item.bayType} onChange={(event) => setBay(index, { bayType: event.target.value })} required className={textInputClass()}>{bayTypeOptions(item.washModelId).map((type) => <option key={type.code} value={type.code}>{type.label}</option>)}{item.bayType && !bayTypeOptions(item.washModelId).some((type) => type.code === item.bayType) && <option value={item.bayType}>{bayTypeLabel(item.bayType)}</option>}</select><span className="text-[9px] text-[#819087]">Mã mới có thể dùng cho loại khoang riêng.</span></FormField><FormField label="Mô hình rửa"><select value={item.washModelId ?? ""} onChange={(event) => { const washModelId = event.target.value || null; const allowed = bayTypeOptions(washModelId); setBay(index, { washModelId, ...(allowed.some((type) => type.code === item.bayType) ? {} : { bayType: allowed[0]?.code ?? item.bayType }) }); }} className={textInputClass()}><option value="">Không gắn mô hình</option>{modelAssignments.filter((assignment) => assignment.enabled && assignment.status === "active").map((assignment) => { const model = washModels.find((entry) => entry.id === assignment.washModelId); return <option key={assignment.washModelId} value={assignment.washModelId}>{model?.modelName ?? model?.modelCode ?? assignment.washModelId}</option>; })}</select></FormField><FormField label="Thiết bị / máy"><select value={item.machineId ?? ""} onChange={(event) => setBay(index, { machineId: event.target.value ? Number(event.target.value) : null })} disabled={!selectedLocation?.legacyBranchId || deviceQuery.isLoading || deviceQuery.isError} className={textInputClass()}><option value="">Không gắn máy</option>{devices.map((device) => <option key={device.id} value={device.id}>{device.model || device.deviceType} · #{device.id}</option>)}</select></FormField><FormField label="Trạng thái"><select value={item.status} onChange={(event) => setBay(index, { status: event.target.value as LocationBayInput["status"] })} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option><option value="maintenance">Bảo trì</option></select></FormField><div className="flex items-end justify-between gap-2"><p className="pb-2 text-[10px] text-[#899a97]">{item.id ? `ID ${item.id.slice(0, 8)}` : "Khoang mới"}</p><button type="button" onClick={() => setBays((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="mb-1 rounded-lg p-2 text-[#a45c4e] hover:bg-[#fff3ef]" aria-label="Ngừng khoang rửa"><Trash2 className="h-4 w-4" /></button></div></div>)}</div> : <div className="rounded-lg border border-dashed border-[#d6e4df] p-10 text-center text-xs text-[#82918f]">Chưa có khoang rửa. Thêm khoang sau khi tạo khu vực.</div>}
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
                        <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-[#e4ece9] bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
                          <ActionButton kind="secondary" onClick={() => goStep(-1)} disabled={stepIndex <= 0} testId="button-setup-previous">← Bước trước</ActionButton>
                          <div className="flex flex-wrap gap-2">
                            {(configurationStep || tab === "services") && <ActionButton kind="secondary" onClick={() => saveStep(false)} disabled={savingStep || !locationId} testId="button-setup-save"><Save className="h-4 w-4" /><SubmitLabel pending={savingStep}>Lưu</SubmitLabel></ActionButton>}
                            {stepIndex >= 0 && stepIndex < stepOrder.length - 1 && <ActionButton onClick={() => saveStep(true)} disabled={savingStep || !locationId} testId="button-setup-next">{configurationStep || tab === "services" ? "Lưu & tiếp tục →" : "Tiếp tục →"}</ActionButton>}
                            {tab === "catalog" && <ActionButton onClick={() => setTab("models")}>Quay lại bước 2 →</ActionButton>}
                          </div>
                        </footer>
                      </Panel>
                      </div>
                    )}
              </>
            )}

      {catalogDialog && <Dialog title={catalogDialog === "create" ? "Tạo mô hình rửa" : "Cập nhật mô hình rửa"} onClose={() => setCatalogDialog(null)}><form noValidate onSubmit={submitCatalog} className="space-y-4">
        {catalogDialog === "create" && <FormField label="Mã mô hình"><input value={catalogCode} onChange={(event) => setCatalogCode(event.target.value)} required minLength={2} maxLength={50} className={`${textInputClass()} font-mono uppercase`} /></FormField>}
        <FormField label="Wash Model nền tảng" hint="Chỉ chọn mô hình đã được duyệt và đang hoạt động.">
          <select value={catalogPlatformModelCode} onChange={(event) => setCatalogPlatformModelCode(event.target.value)} required disabled={platformWashModelsQuery.isLoading} className={textInputClass()} data-testid="select-platform-wash-model">
            <option value="">Chọn Wash Model nền tảng</option>
            {platformModelOptions.map((model) => <option key={model.modelCode} value={model.modelCode}>{model.modelName} · {model.modelCode}</option>)}
            {catalogPlatformModelCode && !platformModelOptions.some((model) => model.modelCode === catalogPlatformModelCode) && <option value={catalogPlatformModelCode}>{catalogPlatformModelCode} · không còn nhận gán mới</option>}
          </select>
        </FormField>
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
