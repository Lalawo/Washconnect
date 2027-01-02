import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowDownToLine, Check, ChevronLeft, ChevronRight, Link2, MapPin, Pencil, Plus, Search, Settings2, ShieldCheck, Store, Trash2, Upload } from "lucide-react";
import {
  getListBrandsQueryKey,
  getListDistrictsQueryKey,
  getListLocationsQueryKey,
  getListPartnersQueryKey,
  getListProvincesQueryKey,
  getListRegionsQueryKey,
  getListWardsQueryKey,
  getListWashModelsQueryKey,
  useCreateLocation,
  useListBrands,
  useListDistricts,
  useListLocations,
  useListPartners,
  useListProvinces,
  useListRegions,
  useListWards,
  useListWashModels,
  useSyncLegacyBranches,
  useUpdateLocation,
  type Location,
  type LocationDevelopmentProfile,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, isPartner, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { StationAdministrativeAddress } from "@/components/portal/StationAdministrativeAddress";
import { MasterDataImportDialog } from "@/components/MasterDataImportDialog";
import { DeleteRecordsDialog, type DeletableRecord } from "@/components/portal/DeleteRecordsDialog";
import { PartnerAdminAssignment } from "./PartnerAdminAssignment";

const locationStatuses = ["unassigned", "active", "suspended", "maintenance"] as const;
const createSiteDraftPrefix = "washconnect:create-site-draft:v1";
type CreateSiteDraft = {
  version: 1;
  step: 1 | 2 | 3;
  partnerId: string;
  partnerSearch: string;
  partnerSearchMode: "tax" | "code" | "name";
  initialWashModelId: string;
  name: string;
  code: string;
  developmentProfile: LocationDevelopmentProfile;
  address: string;
  googleMapsUrl: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  provinceId: string;
  districtId: string;
  wardId: string;
  brandId: string;
  developmentType: "company_owned" | "franchise" | "licensed" | "joint_venture";
  propertyOwnership: "owned" | "leased" | "subleased" | "other";
  leaseExpiryDate: string;
  landAreaSqm: string;
  builtUpAreaSqm: string;
  plannedBayCount: string;
  expectedDailyCapacity: string;
  latitude: string;
  longitude: string;
  plannedOpeningDate: string;
};
function readCreateSiteDraft(key: string): CreateSiteDraft | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CreateSiteDraft>;
    if (
      value.version !== 1 ||
      ![1, 2, 3].includes(value.step ?? 0) ||
      typeof value.partnerId !== "string" ||
      typeof value.name !== "string" ||
      typeof value.code !== "string" ||
      !value.developmentProfile ||
      !Array.isArray(value.developmentProfile.contacts) ||
      !Array.isArray(value.developmentProfile.holidaySchedule)
    ) return null;
    return value as CreateSiteDraft;
  } catch {
    return null;
  }
}
const emptyDevelopmentProfile = (): LocationDevelopmentProfile => ({
  englishName: "",
  siteType: "Rửa xe thủ công",
  siteCategory: "Đô thị",
  timezone: "Asia/Ho_Chi_Minh",
  expectedStaffCount: null,
  contacts: [],
  holidaySchedule: [],
  managementNotes: "",
});
/** "TEST Trạm Quận 1" → "TEST-TRAM-QUAN-1" */
const suggestSiteCode = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "D")
  .toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const optionalNonnegativeInteger = (value: string) => value === "" || (Number.isSafeInteger(Number(value)) && Number(value) >= 0);
const optionalLatitude = (value: string) => value === "" || (Number.isFinite(Number(value)) && Number(value) >= -90 && Number(value) <= 90);
const optionalLongitude = (value: string) => value === "" || (Number.isFinite(Number(value)) && Number(value) >= -180 && Number(value) <= 180);
const validContactPhone = (value: string) => value.replace(/\D/g, "").length >= 8;
const isGoogleMapsLink = (value: string) => {
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    if (host === "google.com" || host === "www.google.com") return url.pathname.startsWith("/maps");
    if (host === "maps.google.com") return url.pathname.length > 1 || url.search.length > 0;
    return ["maps.app.goo.gl", "goo.gl"].includes(host) && url.pathname.length > 1;
  } catch {
    return false;
  }
};

export function LocationsPage({ authContext }: { authContext?: PortalAuthContext }) {
  const client = useQueryClient();
  const [, setLocation] = useLocation();
  const routeSearch = useSearch();
  const routeParams = new URLSearchParams(routeSearch);
  const requestedStatusView = routeParams.get("view") === "status";
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const [importOpen, setImportOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<DeletableRecord[] | null>(null);
  const toggleSelected = (id: string) => setSelectedIds((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const partner = isPartner(auth);
  const createSiteDraftKey = `${createSiteDraftPrefix}:${auth?.id ?? "anonymous"}`;
  const [savedCreateDraft] = useState(() => (typeof window === "undefined" ? null : readCreateSiteDraft(createSiteDraftKey)));
  const createDraftReady = useRef(Boolean(savedCreateDraft));
  const statusView = admin && requestedStatusView;
  const routeStatus = statusView ? routeParams.get("status") ?? "" : "";
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: admin || partner } });
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin || partner } });
  const brandsQuery = useListBrands({ query: { queryKey: getListBrandsQueryKey(), enabled: admin || partner } });
  const regionsQuery = useListRegions({ query: { queryKey: getListRegionsQueryKey(), enabled: admin || partner } });
  const washModelsQuery = useListWashModels({ query: { queryKey: getListWashModelsQueryKey(), enabled: admin || partner } });
  const provincesQuery = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey(), enabled: admin || partner } });
  const create = useCreateLocation();
  const sync = useSyncLegacyBranches();
  const update = useUpdateLocation();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(routeStatus);
  const [createOpen, setCreateOpen] = useState(Boolean(savedCreateDraft && admin));
  const [createStep, setCreateStep] = useState<1 | 2 | 3>(savedCreateDraft?.step ?? 1);
  const [partnerSearch, setPartnerSearch] = useState(savedCreateDraft?.partnerSearch ?? "");
  const [partnerSearchMode, setPartnerSearchMode] = useState<"tax" | "code" | "name">(savedCreateDraft?.partnerSearchMode ?? "tax");
  const [initialWashModelId, setInitialWashModelId] = useState(savedCreateDraft?.initialWashModelId ?? "");
  const [editing, setEditing] = useState<Location | null>(null);
  const [name, setName] = useState(savedCreateDraft?.name ?? "");
  const [code, setCode] = useState(savedCreateDraft?.code ?? "");
  const [developmentProfile, setDevelopmentProfile] = useState<LocationDevelopmentProfile>(savedCreateDraft?.developmentProfile ?? emptyDevelopmentProfile());
  const [address, setAddress] = useState(savedCreateDraft?.address ?? "");
  const [googleMapsUrl, setGoogleMapsUrl] = useState(savedCreateDraft?.googleMapsUrl ?? "");
  const [contactName, setContactName] = useState(savedCreateDraft?.contactName ?? "");
  const [contactPhone, setContactPhone] = useState(savedCreateDraft?.contactPhone ?? "");
  const [contactEmail, setContactEmail] = useState(savedCreateDraft?.contactEmail ?? "");
  const [provinceId, setProvinceId] = useState(savedCreateDraft?.provinceId ?? "");
  const [districtId, setDistrictId] = useState(savedCreateDraft?.districtId ?? "");
  const [wardId, setWardId] = useState(savedCreateDraft?.wardId ?? "");
  const [partnerId, setPartnerId] = useState(savedCreateDraft?.partnerId ?? "");
  const [brandId, setBrandId] = useState(savedCreateDraft?.brandId ?? "");
  const [developmentType, setDevelopmentType] = useState<"company_owned" | "franchise" | "licensed" | "joint_venture">(savedCreateDraft?.developmentType ?? "franchise");
  const [propertyOwnership, setPropertyOwnership] = useState<"owned" | "leased" | "subleased" | "other">(savedCreateDraft?.propertyOwnership ?? "leased");
  const [leaseExpiryDate, setLeaseExpiryDate] = useState(savedCreateDraft?.leaseExpiryDate ?? "");
  const [landAreaSqm, setLandAreaSqm] = useState(savedCreateDraft?.landAreaSqm ?? "");
  const [builtUpAreaSqm, setBuiltUpAreaSqm] = useState(savedCreateDraft?.builtUpAreaSqm ?? "");
  const [plannedBayCount, setPlannedBayCount] = useState(savedCreateDraft?.plannedBayCount ?? "1");
  const [expectedDailyCapacity, setExpectedDailyCapacity] = useState(savedCreateDraft?.expectedDailyCapacity ?? "1");
  const [latitude, setLatitude] = useState(savedCreateDraft?.latitude ?? "");
  const [longitude, setLongitude] = useState(savedCreateDraft?.longitude ?? "");
  const [plannedOpeningDate, setPlannedOpeningDate] = useState(savedCreateDraft?.plannedOpeningDate ?? "");
  const [editPartnerId, setEditPartnerId] = useState("");
  const [editBrandId, setEditBrandId] = useState("");
  const [editStatus, setEditStatus] = useState("unassigned");
  const [editStatusReason, setEditStatusReason] = useState("");
  const [editName, setEditName] = useState("");
  const [editDevelopmentProfile, setEditDevelopmentProfile] = useState<LocationDevelopmentProfile>(emptyDevelopmentProfile);
  const [editAddress, setEditAddress] = useState("");
  const [editGoogleMapsUrl, setEditGoogleMapsUrl] = useState("");
  const [editContactName, setEditContactName] = useState("");
  const [editContactPhone, setEditContactPhone] = useState("");
  const [editContactEmail, setEditContactEmail] = useState("");
  const [editProvinceId, setEditProvinceId] = useState("");
  const [editDistrictId, setEditDistrictId] = useState("");
  const [editWardId, setEditWardId] = useState("");
  const [editDevelopmentType, setEditDevelopmentType] = useState<"company_owned" | "franchise" | "licensed" | "joint_venture">("franchise");
  const [editLegalEntityName, setEditLegalEntityName] = useState("");
  const [editTaxCode, setEditTaxCode] = useState("");
  const [editBusinessRegistrationNumber, setEditBusinessRegistrationNumber] = useState("");
  const [editPropertyOwnership, setEditPropertyOwnership] = useState<"owned" | "leased" | "subleased" | "other">("leased");
  const [editLeaseExpiryDate, setEditLeaseExpiryDate] = useState("");
  const [editLandAreaSqm, setEditLandAreaSqm] = useState("");
  const [editBuiltUpAreaSqm, setEditBuiltUpAreaSqm] = useState("");
  const [editPlannedBayCount, setEditPlannedBayCount] = useState("");
  const [editExpectedDailyCapacity, setEditExpectedDailyCapacity] = useState("");
  const [editLatitude, setEditLatitude] = useState("");
  const [editLongitude, setEditLongitude] = useState("");
  const [editPlannedOpeningDate, setEditPlannedOpeningDate] = useState("");
  const addressProvinceId = editing ? editProvinceId : createOpen ? provinceId : "";
  const addressDistrictId = editing ? editDistrictId : createOpen ? districtId : "";
  const districtsQuery = useListDistricts(
    { provinceId: addressProvinceId },
    { query: { queryKey: getListDistrictsQueryKey({ provinceId: addressProvinceId }), enabled: Boolean(addressProvinceId) && (admin || partner) } },
  );
  const wardsQuery = useListWards(
    { districtId: addressDistrictId },
    { query: { queryKey: getListWardsQueryKey({ districtId: addressDistrictId }), enabled: Boolean(addressDistrictId) && (admin || partner) } },
  );
  const { notice, setNotice } = useNotice();
  const createDraftSnapshot: CreateSiteDraft = {
    version: 1,
    step: createStep,
    partnerId,
    partnerSearch,
    partnerSearchMode,
    initialWashModelId,
    name,
    code,
    developmentProfile,
    address,
    googleMapsUrl,
    contactName,
    contactPhone,
    contactEmail,
    provinceId,
    districtId,
    wardId,
    brandId,
    developmentType,
    propertyOwnership,
    leaseExpiryDate,
    landAreaSqm,
    builtUpAreaSqm,
    plannedBayCount,
    expectedDailyCapacity,
    latitude,
    longitude,
    plannedOpeningDate,
  };
  const serializedCreateDraft = JSON.stringify(createDraftSnapshot);
  useEffect(() => {
    if (!createOpen || !admin || !createDraftReady.current) return;
    try {
      window.sessionStorage.setItem(createSiteDraftKey, serializedCreateDraft);
    } catch {
      setNotice({ message: "Không thể lưu nháp vào phiên trình duyệt. Dữ liệu hiện vẫn còn trên màn hình; hãy hoàn tất hoặc ghi chú trước khi tải lại.", error: true });
    }
  }, [createOpen, admin, createSiteDraftKey, serializedCreateDraft]);
  useEffect(() => {
    if (admin && savedCreateDraft && !createOpen) setCreateOpen(true);
  }, [admin, savedCreateDraft, createOpen]);
  const provinces = provincesQuery.data ?? [];
  const eligiblePartners = (partnersQuery.data ?? []).filter((item) =>
    item.status === "active" && item.onboardingStatus === "approved",
  );
  const selectedPartner = partnersQuery.data?.find((item) => item.id === partnerId);
  const partnerMatches = eligiblePartners.filter((item) => {
    const keyword = partnerSearch.trim().toLowerCase();
    if (!keyword) return true;
    const searchable = partnerSearchMode === "tax"
      ? item.taxCode ?? ""
      : partnerSearchMode === "code"
        ? item.partnerCode
        : `${item.partnerName} ${item.legalEntityName}`;
    return searchable.toLowerCase().includes(keyword);
  }).slice(0, 12);
  const availableInitialWashModels = (washModelsQuery.data ?? []).filter((model) =>
    model.status === "active" && Boolean(model.platformModelCode),
  );
  const activeRegionIds = new Set((regionsQuery.data ?? []).filter((region) => region.status === "active").map((region) => region.id));
  const activeProvinces = provinces.filter((province) => province.status === "active" && activeRegionIds.has(province.regionId));
  const locations = (locationsQuery.data ?? []).filter((location) =>
    (!statusFilter || location.status === statusFilter) &&
    `${location.locationName} ${location.locationCode} ${location.address} ${location.legalEntityName} ${location.taxCode} ${partnersQuery.data?.find(item => item.id === location.partnerId)?.partnerName ?? ""} ${brandsQuery.data?.find(item => item.id === location.brandId)?.brandName ?? ""} ${provinces.find((item) => item.id === location.provinceId)?.provinceName ?? ""} ${districtsQuery.data?.find((item) => item.id === location.districtId)?.districtName ?? ""} ${wardsQuery.data?.find((item) => item.id === location.wardId)?.wardName ?? ""}`.toLowerCase().includes(search.toLowerCase()),
  );
  const recordOf = (location: (typeof locations)[number]): DeletableRecord => ({ id: location.id, name: location.locationName, code: location.locationCode });
  const selectedRecords = locations.filter(({ id }) => selectedIds.has(id)).map(recordOf);
  const statusCounts = locationStatuses.map((status) => ({
    status,
    count: (locationsQuery.data ?? []).filter((location) => location.status === status).length,
  }));
  const partnerName = (id?: string | null) => partnersQuery.data?.find((item) => item.id === id)?.partnerName ?? (id ? "Đối tác đã phân công" : "Chưa phân công");
  const brandName = (id?: string | null) => brandsQuery.data?.find((item) => item.id === id)?.brandName ?? (id ? "Thương hiệu đã phân công" : "Chưa gắn thương hiệu");
  const provinceName = (id?: string | null) => provinces.find((item) => item.id === id)?.provinceName ?? (id ? "Tỉnh/thành chưa khả dụng" : "Chưa chọn");
  const regionName = (provinceId?: string | null) => {
    const selected = provinces.find((item) => item.id === provinceId);
    return regionsQuery.data?.find((item) => item.id === selected?.regionId)?.regionName ?? "—";
  };
  const canEditScopedLocations = Boolean(
    auth?.permissions.includes("tenancy.write") &&
    auth.scopes.some((scope) => ["MANAGE", "ADMIN"].includes(scope.accessLevel.toUpperCase())),
  );
  const canCreateLocation = admin;
  const refreshLocations = () => void client.invalidateQueries({ queryKey: getListLocationsQueryKey() });
  const updateStatusFilter = (status: string) => {
    setStatusFilter(status);
    const next = new URLSearchParams(routeSearch);
    if (status) next.set("status", status);
    else next.delete("status");
    const query = next.toString();
    setLocation(`/locations${query ? `?${query}` : ""}`, { replace: true });
  };

  useEffect(() => setStatusFilter(routeStatus), [routeStatus]);
  useEffect(() => {
    if (routeParams.get("create") !== "1" || !canCreateLocation) return;
    createDraftReady.current = true;
    setCreateOpen(true);
    const next = new URLSearchParams(routeSearch);
    next.delete("create");
    setLocation(`/locations${next.size ? `?${next.toString()}` : ""}`, { replace: true });
  }, [admin, canCreateLocation, partnersQuery.data, routeParams, routeSearch, setLocation]);
  const submitCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2 || code.trim().length < 2) {
      setNotice({ message: "Tên và mã địa điểm phải có ít nhất 2 ký tự.", error: true });
      return;
    }
    if (address.trim().length < 3 || !provinceId) {
      setNotice({ message: "Nhập địa chỉ chi tiết và chọn tỉnh/thành của trạm.", error: true });
      return;
    }
    if (!partnerId || !selectedPartner || selectedPartner.status !== "active" || selectedPartner.onboardingStatus !== "approved") {
      setNotice({ message: "Chọn Partner đang hoạt động và đã được phê duyệt ở bước 1.", error: true });
      return;
    }
    if (developmentProfile.siteType.trim().length < 2 || developmentProfile.siteCategory.trim().length < 2) {
      setNotice({ message: "Nhập loại hình và nhóm địa điểm để hoàn thiện master data.", error: true });
      return;
    }
    if (developmentProfile.expectedStaffCount != null &&
      (!Number.isInteger(developmentProfile.expectedStaffCount) || developmentProfile.expectedStaffCount < 0 || developmentProfile.expectedStaffCount > 1000)) {
      setNotice({ message: "Số nhân sự dự kiến phải là số nguyên từ 0 đến 1.000.", error: true });
      return;
    }
    try {
      new Intl.DateTimeFormat("vi-VN", { timeZone: developmentProfile.timezone }).format(new Date());
    } catch {
      setNotice({ message: "Múi giờ của trạm không hợp lệ.", error: true });
      return;
    }
    if (contactName.trim().length < 2 || !validContactPhone(contactPhone.trim())) {
      setNotice({ message: "Nhập tên và số điện thoại hợp lệ của người phụ trách trạm.", error: true });
      return;
    }
    if (!isGoogleMapsLink(googleMapsUrl)) {
      setNotice({ message: "Nhập liên kết Google Maps hợp lệ.", error: true });
      return;
    }
    if (developmentProfile.contacts.some((contact) =>
      contact.role.trim().length < 2 || contact.name.trim().length < 2 ||
      !validContactPhone(contact.phone) ||
      (contact.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())),
    )) {
      setNotice({ message: "Kiểm tra vai trò, tên, điện thoại và email của các liên hệ bổ sung.", error: true });
      return;
    }
    if (developmentProfile.holidaySchedule.some((holiday) =>
      !holiday.date || holiday.name.trim().length < 2 ||
      (!holiday.isClosed && (!holiday.opensAt || !holiday.closesAt || holiday.opensAt === holiday.closesAt)),
    )) {
      setNotice({ message: "Kiểm tra ngày nghỉ đặc biệt, tên ngày và khung giờ mở cửa.", error: true });
      return;
    }
    if (!Number.isInteger(Number(plannedBayCount)) || Number(plannedBayCount) < 1 || Number(plannedBayCount) > 500 ||
      !Number.isInteger(Number(expectedDailyCapacity)) || Number(expectedDailyCapacity) < 1 || Number(expectedDailyCapacity) > 100000 ||
      !optionalNonnegativeInteger(landAreaSqm) || !optionalNonnegativeInteger(builtUpAreaSqm) ||
      (Boolean(latitude) !== Boolean(longitude)) ||
      !optionalLatitude(latitude) || !optionalLongitude(longitude) ||
      (latitude !== "" && (!Number.isFinite(Number(latitude)) || Number(latitude) < -90 || Number(latitude) > 90)) ||
      (longitude !== "" && (!Number.isFinite(Number(longitude)) || Number(longitude) < -180 || Number(longitude) > 180))) {
      setNotice({ message: "Kiểm tra diện tích, số khoang, công suất và cặp tọa độ trong giới hạn cho phép.", error: true });
      return;
    }
    if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      setNotice({ message: "Email liên hệ không hợp lệ.", error: true });
      return;
    }
    create.mutate({ data: { locationName: name.trim(), locationCode: code.trim(), developmentProfile, address: address.trim(), googleMapsUrl: googleMapsUrl.trim(), contactName: contactName.trim(), contactPhone: contactPhone.trim(), contactEmail: contactEmail.trim(), provinceId, districtId: districtId || null, wardId: wardId || null, partnerId, brandId: brandId || null, washModelId: initialWashModelId || undefined, developmentType, propertyOwnership, leaseExpiryDate: leaseExpiryDate || null, landAreaSqm: landAreaSqm ? Number(landAreaSqm) : null, builtUpAreaSqm: builtUpAreaSqm ? Number(builtUpAreaSqm) : null, plannedBayCount: Number(plannedBayCount), expectedDailyCapacity: Number(expectedDailyCapacity), latitude: latitude ? Number(latitude) : null, longitude: longitude ? Number(longitude) : null, plannedOpeningDate: plannedOpeningDate || null } }, {
      onSuccess: (created) => {
        try {
          window.sessionStorage.removeItem(createSiteDraftKey);
        } catch {
          setNotice({ message: "Site đã được lưu, nhưng không xóa được bản nháp trình duyệt.", error: true });
        }
        createDraftReady.current = false;
        refreshLocations();
        setCreateOpen(false);
        setCreateStep(1);
        setPartnerId("");
        setInitialWashModelId("");
        setName(""); setCode(""); setDevelopmentProfile(emptyDevelopmentProfile()); setAddress(""); setGoogleMapsUrl(""); setContactName(""); setContactPhone(""); setContactEmail(""); setProvinceId(""); setDistrictId(""); setWardId(""); setBrandId(""); setLeaseExpiryDate(""); setLandAreaSqm(""); setBuiltUpAreaSqm(""); setPlannedBayCount("1"); setExpectedDailyCapacity("1"); setLatitude(""); setLongitude(""); setPlannedOpeningDate("");
        setNotice({ message: "Đã lưu Site ở trạng thái chưa vận hành. Cấu hình ban đầu đang chờ hoàn tất và phê duyệt." });
        setLocation(`/location-setup?locationId=${encodeURIComponent(created.id)}&tab=models`);
      },
      onError: (error) => setNotice({ message: `Không thể tạo địa điểm. ${errorText(error)}`, error: true }),
    });
  };

  const saveAssignment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || editName.trim().length < 2 || editAddress.trim().length < 3 || !editProvinceId) {
      setNotice({ message: "Tên, địa chỉ chi tiết và tỉnh/thành là bắt buộc.", error: true });
      return;
    }
    if (!isGoogleMapsLink(editGoogleMapsUrl)) {
      setNotice({ message: "Nhập liên kết Google Maps HTTPS hợp lệ.", error: true });
      return;
    }
    if (editContactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editContactEmail.trim())) {
      setNotice({ message: "Email liên hệ không hợp lệ.", error: true });
      return;
    }
    if (editDevelopmentProfile.siteType.trim().length < 2 || editDevelopmentProfile.siteCategory.trim().length < 2 ||
      (editDevelopmentProfile.expectedStaffCount != null && (!Number.isInteger(editDevelopmentProfile.expectedStaffCount) || editDevelopmentProfile.expectedStaffCount < 0 || editDevelopmentProfile.expectedStaffCount > 1000)) ||
      editDevelopmentProfile.contacts.some((contact) =>
        contact.role.trim().length < 2 || contact.name.trim().length < 2 ||
        !validContactPhone(contact.phone) ||
        (contact.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())),
      ) ||
      editDevelopmentProfile.holidaySchedule.some((holiday) =>
        !holiday.date || holiday.name.trim().length < 2 ||
        (!holiday.isClosed && (!holiday.opensAt || !holiday.closesAt || holiday.opensAt === holiday.closesAt)),
      )) {
      setNotice({ message: "Kiểm tra loại site, nhóm, liên hệ bổ sung và lịch nghỉ đặc biệt.", error: true });
      return;
    }
    try {
      new Intl.DateTimeFormat("vi-VN", { timeZone: editDevelopmentProfile.timezone }).format(new Date());
    } catch {
      setNotice({ message: "Múi giờ của trạm không hợp lệ.", error: true });
      return;
    }
    if ((editContactName.trim() && editContactName.trim().length < 2) ||
      (editContactPhone.trim() && !validContactPhone(editContactPhone.trim())) ||
      !optionalNonnegativeInteger(editLandAreaSqm) || !optionalNonnegativeInteger(editBuiltUpAreaSqm) ||
      (editPlannedBayCount !== "" && (!Number.isInteger(Number(editPlannedBayCount)) || Number(editPlannedBayCount) < 1 || Number(editPlannedBayCount) > 500)) ||
      (editExpectedDailyCapacity !== "" && (!Number.isInteger(Number(editExpectedDailyCapacity)) || Number(editExpectedDailyCapacity) < 1 || Number(editExpectedDailyCapacity) > 100000)) ||
      (Boolean(editLatitude) !== Boolean(editLongitude)) || !optionalLatitude(editLatitude) || !optionalLongitude(editLongitude)) {
      setNotice({ message: "Kiểm tra liên hệ, diện tích, công suất và cặp tọa độ trước khi lưu.", error: true });
      return;
    }
    if (admin && editStatus !== editing.status && editStatusReason.trim().length < 3) {
      setNotice({ message: "Hãy nhập lý do thay đổi trạng thái địa điểm.", error: true });
      return;
    }
    update.mutate({ id: editing.id, data: {
      locationName: editName.trim(),
      developmentProfile: editDevelopmentProfile,
      address: editAddress.trim(),
      googleMapsUrl: editGoogleMapsUrl.trim(),
      contactName: editContactName.trim(),
      contactPhone: editContactPhone.trim(),
      contactEmail: editContactEmail.trim(),
      provinceId: editProvinceId || null,
      districtId: editDistrictId || null,
      wardId: editWardId || null,
      developmentType: editDevelopmentType,
      legalEntityName: editLegalEntityName,
      taxCode: editTaxCode,
      businessRegistrationNumber: editBusinessRegistrationNumber,
      propertyOwnership: editPropertyOwnership,
      leaseExpiryDate: editLeaseExpiryDate || null,
      landAreaSqm: editLandAreaSqm ? Number(editLandAreaSqm) : null,
      builtUpAreaSqm: editBuiltUpAreaSqm ? Number(editBuiltUpAreaSqm) : null,
      plannedBayCount: editPlannedBayCount ? Number(editPlannedBayCount) : undefined,
      expectedDailyCapacity: editExpectedDailyCapacity ? Number(editExpectedDailyCapacity) : undefined,
      latitude: editLatitude ? Number(editLatitude) : null,
      longitude: editLongitude ? Number(editLongitude) : null,
      plannedOpeningDate: editPlannedOpeningDate || null,
      ...(admin ? {
        partnerId: editPartnerId || null,
        brandId: editBrandId || null,
        status: editStatus as typeof locationStatuses[number],
        statusReason: editStatus !== editing.status ? editStatusReason.trim() : undefined,
      } : {}),
    } }, {
      onSuccess: () => {
        refreshLocations(); setEditing(null); setNotice({ message: admin ? "Đã cập nhật hồ sơ và phân công địa điểm." : "Đã cập nhật địa điểm trong phạm vi đối tác." });
      },
      onError: (error) => setNotice({ message: `Không thể cập nhật địa điểm. ${errorText(error)}`, error: true }),
    });
  };

  const openEdit = (location: Location) => {
    setNotice({ message: "" });
    setEditing(location);
    setEditName(location.locationName);
    setEditDevelopmentProfile(location.developmentProfile ?? emptyDevelopmentProfile());
    setEditAddress(location.address);
    setEditGoogleMapsUrl(location.googleMapsUrl);
    setEditContactName(location.contactName);
    setEditContactPhone(location.contactPhone);
    setEditContactEmail(location.contactEmail);
    setEditProvinceId(location.provinceId ?? "");
    setEditDistrictId(location.districtId ?? "");
    setEditWardId(location.wardId ?? "");
    setEditDevelopmentType(location.developmentType ?? "franchise");
    setEditLegalEntityName(location.legalEntityName);
    setEditTaxCode(location.taxCode);
    setEditBusinessRegistrationNumber(location.businessRegistrationNumber);
    setEditPropertyOwnership(location.propertyOwnership ?? "other");
    setEditLeaseExpiryDate(location.leaseExpiryDate ?? "");
    setEditLandAreaSqm(location.landAreaSqm == null ? "" : String(location.landAreaSqm));
    setEditBuiltUpAreaSqm(location.builtUpAreaSqm == null ? "" : String(location.builtUpAreaSqm));
    setEditPlannedBayCount(location.plannedBayCount == null ? "" : String(location.plannedBayCount));
    setEditExpectedDailyCapacity(location.expectedDailyCapacity == null ? "" : String(location.expectedDailyCapacity));
    setEditLatitude(location.latitude == null ? "" : String(location.latitude));
    setEditLongitude(location.longitude == null ? "" : String(location.longitude));
    setEditPlannedOpeningDate(location.plannedOpeningDate?.slice(0, 10) ?? "");
    setEditPartnerId(location.partnerId ?? "");
    setEditBrandId(location.brandId ?? "");
    setEditStatus(location.status);
    setEditStatusReason("");
  };
  // /locations?edit=<id> (e.g. from site setup) opens the edit dialog directly.
  useEffect(() => {
    const editId = routeParams.get("edit");
    if (!editId || !locationsQuery.data) return;
    const target = locationsQuery.data.find((location) => location.id === editId);
    if (target) openEdit(target);
    const next = new URLSearchParams(routeSearch);
    next.delete("edit");
    setLocation(`/locations${next.size ? `?${next.toString()}` : ""}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationsQuery.data, routeSearch]);

  const syncBranches = () => {
    setNotice({ message: "" });
    sync.mutate(undefined, {
      onSuccess: (result) => {
        refreshLocations();
        setNotice({ message: `Đồng bộ chi nhánh cũ hoàn tất: ${result.synced} chi nhánh.` });
      },
      onError: (error) => setNotice({ message: `Không thể đồng bộ chi nhánh cũ. ${errorText(error)}`, error: true }),
    });
  };

  return <Module>
    <PageHeading eyebrow="Quản trị mạng lưới / địa điểm" title={statusView ? "Trạng thái & kích hoạt trạm" : "Địa điểm"} description={statusView ? "Theo dõi trạng thái vận hành, địa điểm chưa phân công và các cơ sở cần được kích hoạt." : admin ? "Quản lý các cơ sở được phân công và đồng bộ chi nhánh cũ chưa được gán vào mạng lưới." : "Các địa điểm được phân công cho tài khoản đối tác của bạn."} action={<>
      {admin && <ActionButton kind="secondary" onClick={syncBranches} disabled={sync.isPending} testId="button-sync-legacy"><ArrowDownToLine className="h-4 w-4" /><SubmitLabel pending={sync.isPending}>Đồng bộ chi nhánh cũ</SubmitLabel></ActionButton>}
      {admin && <ActionButton kind="secondary" onClick={() => setImportOpen(true)} testId="button-import-sites"><Upload className="h-4 w-4" />Nhập danh sách</ActionButton>}
      {canCreateLocation && <ActionButton onClick={() => { setNotice({ message: "" }); createDraftReady.current = true; setCreateOpen(true); }} testId="button-create-location"><Plus className="h-4 w-4" />Thêm địa điểm</ActionButton>}
    </>} />
    {admin && <MasterDataImportDialog kind="sites" open={importOpen} onOpenChange={setImportOpen} onImported={() => { refreshLocations(); for (const queryKey of [getListProvincesQueryKey(), getListRegionsQueryKey(), getListWashModelsQueryKey()]) void client.invalidateQueries({ queryKey }); }} />}
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {admin && statusView && <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {statusCounts.map(({ status, count }) => <button key={status} type="button" onClick={() => updateStatusFilter(statusFilter === status ? "" : status)} aria-pressed={statusFilter === status} className={`rounded-xl border px-3 py-3 text-left transition sm:px-4 ${statusFilter === status ? "border-[#74aaa0] bg-[#edf7f1] shadow-sm" : "border-[#dce7e2] bg-white hover:border-[#bad3ca] hover:bg-[#f7fbf8]"}`} data-testid={`button-location-status-${status}`}>
        <span className="block text-[9px] font-bold uppercase tracking-[.08em] text-[#7a8d86]">{status === "unassigned" ? "Chưa phân công" : status === "active" ? "Đang hoạt động" : status === "suspended" ? "Tạm ngưng" : "Bảo trì"}</span><span className="mt-1 block font-mono text-xl font-semibold tabular-nums text-[#28494a]">{count}</span>
      </button>)}
    </div>}
    {!admin && !partner ? <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền xem địa điểm"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Địa điểm chỉ hiển thị với Quản trị viên cấp cao và đối tác được phân công.</p></Panel> : (
        <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="font-semibold text-[#2c4547]">{statusView ? "Danh sách theo trạng thái" : "Danh mục địa điểm"}</h2><p className="mt-1 text-xs text-[#82918f]">{locations.length} bản ghi trong phạm vi hiện tại</p></div><div className="flex w-full flex-col gap-2 sm:max-w-xl sm:flex-row">{statusView && <select value={statusFilter} onChange={(event) => updateStatusFilter(event.target.value)} className={textInputClass()} aria-label="Lọc trạng thái địa điểm" data-testid="select-location-status-filter"><option value="">Mọi trạng thái</option>{locationStatuses.map((status) => <option key={status} value={status}>{status === "unassigned" ? "Chưa phân công" : status === "active" ? "Đang hoạt động" : status === "suspended" ? "Tạm ngưng" : "Bảo trì"}</option>)}</select>}<label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm địa điểm" aria-label="Tìm địa điểm" data-testid="input-search-locations" /></label></div></div>
        {admin && locations.length > 0 && <div className="flex flex-wrap items-center gap-3 border-b border-[#e4ece9] bg-[#fafcfb] px-4 py-2.5 text-xs text-[#526c6b] sm:px-5"><label className="inline-flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[#176c70]" checked={locations.every(({ id }) => selectedIds.has(id))} onChange={(event) => setSelectedIds(event.target.checked ? new Set(locations.map(({ id }) => id)) : new Set())} data-testid="checkbox-select-all" />Chọn tất cả {locations.length} trạm đang hiển thị</label>{selectedRecords.length > 0 && <button type="button" onClick={() => setDeleting(selectedRecords)} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[#e3beb3] px-3 font-semibold text-[#a8432f] hover:bg-[#fff3ef]" data-testid="button-delete-selected"><Trash2 className="h-3.5 w-3.5" />Xoá {selectedRecords.length} trạm đã chọn</button>}</div>}
         {locationsQuery.isLoading ? <QueryState loading onRetry={() => void locationsQuery.refetch()} /> : locationsQuery.isError ? <QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} /> : locations.length ? <div className="overflow-x-auto"><table className="w-full min-w-[1180px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Địa điểm</th><th className="px-5 py-3 font-bold">Đối tác</th><th className="px-5 py-3 font-bold">Thương hiệu</th><th className="px-5 py-3 font-bold">Địa chỉ / bản đồ</th><th className="px-5 py-3 font-bold">Tỉnh / thành</th><th className="px-5 py-3 font-bold">Khu vực</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3 font-bold">Mã chi nhánh cũ</th><th className="px-5 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{locations.map((location) => <tr key={location.id} data-testid={`location-row-${location.id}`}><td className="px-5 py-4"><div className="flex gap-3">{admin && <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#176c70]" checked={selectedIds.has(location.id)} onChange={() => toggleSelected(location.id)} aria-label={`Chọn ${location.locationName}`} />}<div><p className="font-semibold text-[#2e4648]">{location.locationName}</p><p className="mt-1 font-mono text-[10px] text-[#839492]">{location.locationCode}</p></div></div></td><td className="px-5 py-4 text-sm text-[#526c6b]">{partnerName(location.partnerId)}</td><td className="px-5 py-4 text-sm text-[#526c6b]">{brandName(location.brandId)}</td><td className="max-w-[260px] px-5 py-4 text-xs text-[#718481]"><p className="truncate">{location.address || "Chưa có địa chỉ"}</p>{location.googleMapsUrl && <a href={location.googleMapsUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#478173] hover:underline">Mở Google Maps <Link2 className="h-3 w-3" /></a>}</td><td className="px-5 py-4 text-sm text-[#526c6b]">{provinceName(location.provinceId)}</td><td className="px-5 py-4 text-sm text-[#526c6b]">{regionName(location.provinceId)}</td><td className="px-5 py-4"><StatusTag value={location.status} /></td><td className="px-5 py-4 font-mono text-xs text-[#718481]">{location.legacyBranchId ?? "—"}</td><td className="px-5 py-4 text-right"><div className="flex justify-end gap-1">{(partner || admin) && <Link href={`/site-360/${location.id}`} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]">Site 360</Link>}<Link href={`/location-setup?locationId=${location.id}`} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]"><Settings2 className="h-3.5 w-3.5" />Cấu hình</Link>{(admin || canEditScopedLocations) && <button type="button" className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]" onClick={() => openEdit(location)} data-testid={`button-edit-assignment-${location.id}`}>{admin ? <Settings2 className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}{admin ? "Phân công" : "Sửa hồ sơ"}</button>}{location.partnerId && <PartnerAdminAssignment partnerId={location.partnerId} partnerName={partnerName(location.partnerId)} auth={auth} />}{admin && <button type="button" onClick={() => setDeleting([recordOf(location)])} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#a8432f] hover:bg-[#fff3ef]" data-testid={`button-delete-location-${location.id}`}><Trash2 className="h-3.5 w-3.5" />Xoá</button>}</div></td></tr>)}</tbody></table></div> : <QueryState loading={false} onRetry={() => void locationsQuery.refetch()} empty emptyTitle={search || statusFilter ? "Không tìm thấy địa điểm phù hợp" : "Chưa có địa điểm trong phạm vi này"} />}
      </Panel>
    )}
    {deleting && <DeleteRecordsDialog kind="sites" records={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setSelectedIds(new Set()); refreshLocations(); }} />}
    {createOpen && <Dialog title="Thêm trạm mới" onClose={() => setCreateOpen(false)}><form noValidate onSubmit={(event) => {
      if (createStep === 1) {
        event.preventDefault();
        if (!selectedPartner || selectedPartner.status !== "active" || selectedPartner.onboardingStatus !== "approved") {
          setNotice({ message: "Chọn một Partner đang hoạt động và đã được duyệt trước khi tiếp tục.", error: true });
          return;
        }
        setNotice({ message: "" });
        setCreateStep(2);
        return;
      }
      if (createStep === 2) {
        event.preventDefault();
        event.currentTarget.querySelectorAll(":invalid").forEach((element) => { const details = element.closest("details"); if (details) details.open = true; });
        if (!event.currentTarget.reportValidity()) return;
        setNotice({ message: "" });
        setCreateStep(3);
        return;
      }
      submitCreate(event);
    }} className="space-y-4">
      <div className="grid grid-cols-3 gap-2" aria-label="Các bước tạo Site">
        {[
          { step: 1, label: "Chọn Partner" },
          { step: 2, label: "Thông tin Site" },
          { step: 3, label: "Cấu hình ban đầu" },
        ].map(({ step, label }) => (
          <div key={step} aria-current={createStep === step ? "step" : undefined} className={`rounded-lg border px-3 py-2.5 ${createStep === step ? "border-[#77a99a] bg-[#edf7f1]" : createStep > step ? "border-[#d5e5dc] bg-[#f5faf6]" : "border-[#e4ebe7] bg-white"}`}>
            <span className="flex items-center gap-2 text-[10px] font-semibold text-[#47645d]">{createStep > step ? <Check size={13} /> : <span className="font-mono">{String(step).padStart(2, "0")}</span>}{label}</span>
          </div>
        ))}
      </div>
      {createStep === 1 && <section className="space-y-4" data-testid="create-site-step-partner">
        <div>
          <h3 className="text-sm font-semibold text-[#30494a]">Chọn Partner đã có trong hệ thống</h3>
          <p className="mt-1 text-xs leading-5 text-[#7a8c87]">Tìm bằng mã số thuế, Partner Code hoặc tên. Hồ sơ pháp lý được lấy từ Partner Master; Site chỉ lưu liên kết Partner ID.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-[180px_1fr]">
          <FormField label="Tìm theo">
            <select value={partnerSearchMode} onChange={(event) => setPartnerSearchMode(event.target.value as typeof partnerSearchMode)} className={textInputClass()} data-testid="select-site-partner-search-mode">
              <option value="tax">Mã số thuế</option>
              <option value="code">Mã đối tác</option>
              <option value="name">Tên Partner / pháp lý</option>
            </select>
          </FormField>
          <FormField label="Từ khóa">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" />
              <input autoFocus value={partnerSearch} onChange={(event) => setPartnerSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder={partnerSearchMode === "tax" ? "Nhập mã số thuế Partner" : partnerSearchMode === "code" ? "Nhập Partner Code" : "Nhập tên thương mại hoặc pháp lý"} data-testid="input-site-partner-search" />
            </div>
          </FormField>
        </div>
        {partnersQuery.isLoading ? <QueryState loading onRetry={() => void partnersQuery.refetch()} />
          : partnersQuery.isError ? <QueryState loading={false} error={partnersQuery.error} onRetry={() => void partnersQuery.refetch()} />
            : <div className="max-h-64 space-y-2 overflow-y-auto pr-1" data-testid="site-partner-search-results">
              {partnerMatches.map((item) => {
                const chosen = partnerId === item.id;
                return <button key={item.id} type="button" onClick={() => setPartnerId(item.id)} aria-pressed={chosen} className={`w-full rounded-xl border p-3 text-left transition ${chosen ? "border-[#7eaf9d] bg-[#eff8f2] ring-1 ring-[#cfe4d7]" : "border-[#e4ebe7] bg-white hover:border-[#bfd8cb] hover:bg-[#f9fcfa]"}`} data-testid={`button-select-site-partner-${item.id}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><b className="text-xs text-[#30494a]">{item.partnerName}</b><span className="rounded-full bg-[#eaf2ed] px-2 py-0.5 font-mono text-[9px] text-[#648078]">{item.partnerCode}</span></div>
                      <p className="mt-1 truncate text-[10px] text-[#718481]">{item.legalEntityName || "Chưa có tên pháp lý"}</p>
                      <div className="mt-2 grid gap-1 text-[10px] text-[#758780] sm:grid-cols-2">
                        <span>MST: <b className="font-mono text-[#4f6961]">{item.taxCode || "Chưa khai báo"}</b></span>
                        <span>ĐKKD: {item.businessRegistrationNumber || "Chưa khai báo"}</span>
                        <span>Đại diện: {item.representativeName || "—"} · {item.representativeTitle || "—"}</span>
                        <span>Liên hệ: {item.contactName || item.representativeName || "—"} · {item.contactPhone || "Chưa có số"}</span>
                        <span>Email: {item.contactEmail || "Chưa khai báo"}</span>
                        <span>Partner: {item.partnerTypeCode || "Chưa phân loại"} · {item.status} / {item.onboardingStatus}</span>
                      </div>
                    </div>
                    <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${chosen ? "bg-[#d9eee1] text-[#347a62]" : "bg-[#f1f5f2] text-[#9aaba3]"}`}>{chosen ? <Check size={14} /> : <Store size={13} />}</span>
                  </div>
                </button>;
              })}
              {!partnerMatches.length && <div className="rounded-lg border border-dashed border-[#d9e4dd] p-6 text-center text-xs text-[#82918f]">{eligiblePartners.length ? "Không tìm thấy Partner phù hợp với từ khóa." : "Chưa có Partner đang hoạt động và đã được phê duyệt."}</div>}
            </div>}
        {selectedPartner && <div className="rounded-xl border border-[#cfe3d5] bg-[#f3faf4] p-3.5" data-testid="selected-site-partner-summary">
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-[#4e7a61]"><ShieldCheck size={14} />Partner được chọn · đủ điều kiện tạo Site</div>
          <p className="mt-1 text-xs font-semibold text-[#2f5144]">{selectedPartner.partnerName} · {selectedPartner.partnerCode}</p>
          <p className="mt-1 text-[10px] text-[#71877a]">{selectedPartner.legalEntityName} · MST {selectedPartner.taxCode || "chưa khai báo"} · {selectedPartner.registeredAddress || "Chưa có địa chỉ đăng ký"}</p>
        </div>}
        <p className="rounded-lg bg-[#f7faf8] px-3 py-2 text-[10px] leading-4 text-[#82918f]">Partner bị tạm ngưng hoặc chưa được duyệt sẽ không xuất hiện trong danh sách. Không tạo Partner mới tại bước này.</p>
      </section>}
      {createStep === 2 && <>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#dce8e1] bg-[#f8fbf8] p-3" data-testid="site-create-partner-reference">
        <div><p className="text-[9px] font-bold uppercase tracking-wide text-[#6f8980]">Site thuộc Partner</p><p className="mt-1 text-xs font-semibold text-[#30494a]">{selectedPartner?.partnerName} · {selectedPartner?.partnerCode}</p><p className="mt-0.5 font-mono text-[10px] text-[#718481]">MST {selectedPartner?.taxCode || "chưa khai báo"}</p></div>
        <button type="button" onClick={() => setCreateStep(1)} className="rounded-lg border border-[#d2dfd8] bg-white px-3 py-2 text-[10px] font-semibold text-[#51766a] hover:bg-[#f2f8f4]">Đổi Partner</button>
      </div>
      <p className="text-sm leading-6 text-[#718381]">Chỉ cần điền phần <b>Thông tin cơ bản</b> (dấu *). Phần mở rộng có thể bổ sung sau trong hồ sơ địa điểm.</p>
      <datalist id="site-type-options"><option value="Rửa xe thủ công" /><option value="Rửa xe tự động" /><option value="Rửa xe tự phục vụ" /><option value="Rửa & chăm sóc xe" /></datalist>
      <fieldset className="space-y-3 rounded-xl border border-[#cfe3d8] bg-[#fbfdfb] p-4" data-testid="site-create-basic"><legend className="px-1 text-[10px] font-bold uppercase tracking-[.1em] text-[#528273]">Thông tin cơ bản</legend>
      <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Tên địa điểm *"><input required minLength={2} maxLength={200} value={name} onChange={(event) => { const value = event.target.value; if (!code || code === suggestSiteCode(name)) setCode(suggestSiteCode(value)); setName(value); }} className={textInputClass()} placeholder="Tên cơ sở" data-testid="input-location-name" /></FormField>
      <FormField label="Mã địa điểm *" hint="Tự tạo từ tên, có thể sửa."><input required minLength={2} maxLength={50} value={code} onChange={(event) => setCode(event.target.value)} className={`${textInputClass()} font-mono uppercase`} placeholder="MA-DIA-DIEM" data-testid="input-location-code" /></FormField>
</div>
          <FormField label="Loại hình trạm *"><input list="site-type-options" required minLength={2} maxLength={80} value={developmentProfile.siteType} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, siteType: event.target.value }))} className={textInputClass()} placeholder="Rửa thủ công, tự động, tự phục vụ…" data-testid="input-location-site-type" /></FormField>
      <FormField label="Tỉnh / thành phố"><select required value={provinceId} onChange={(event) => { setProvinceId(event.target.value); setDistrictId(""); setWardId(""); }} className={textInputClass()} data-testid="select-location-province"><option value="">Chọn tỉnh/thành</option>{activeProvinces.map((province) => <option key={province.id} value={province.id}>{province.provinceName} · {regionsQuery.data?.find((item) => item.id === province.regionId)?.regionName ?? "Khu vực"}</option>)}</select></FormField>
      {provinceId && <FormField label="Quận / huyện"><select value={districtId} onChange={(event) => { setDistrictId(event.target.value); setWardId(""); }} className={textInputClass()} disabled={districtsQuery.isLoading || districtsQuery.isError} data-testid="select-location-district"><option value="">Chưa chọn</option>{(districtsQuery.data ?? []).map((district) => <option key={district.id} value={district.id}>{district.districtName}</option>)}</select></FormField>}
      {districtId && <FormField label="Phường / xã"><select value={wardId} onChange={(event) => setWardId(event.target.value)} className={textInputClass()} disabled={wardsQuery.isLoading || wardsQuery.isError} data-testid="select-location-ward"><option value="">Chưa chọn</option>{(wardsQuery.data ?? []).map((ward) => <option key={ward.id} value={ward.id}>{ward.wardName}</option>)}</select></FormField>}
      {districtsQuery.isError && provinceId && <Feedback message="Không thể tải quận/huyện của tỉnh đã chọn." error />}
      {wardsQuery.isError && districtId && <Feedback message="Không thể tải phường/xã của quận/huyện đã chọn." error />}
      {provincesQuery.isError && <Feedback message="Không thể tải danh sách tỉnh/thành. Hãy thử lại trước khi lưu địa điểm." error />}
       <FormField label="Địa chỉ chi tiết"><input required minLength={3} maxLength={500} value={address} onChange={(event) => setAddress(event.target.value)} className={textInputClass()} placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố" data-testid="input-location-address" /></FormField>
      <FormField label="Liên kết Google Maps *" hint="Dán link chia sẻ vị trí, hoặc bấm “Tạo từ địa chỉ” bên dưới."><input type="url" required maxLength={2000} value={googleMapsUrl} onChange={(event) => setGoogleMapsUrl(event.target.value)} className={textInputClass()} placeholder="https://maps.google.com/..." data-testid="input-location-google-maps-url" /></FormField>
      <button type="button" onClick={() => address.trim() && setGoogleMapsUrl(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.trim())}`)} disabled={!address.trim()} className="rounded-lg border border-[#d2dfd8] bg-white px-3 py-2 text-[10px] font-semibold text-[#51766a] hover:bg-[#f2f8f4] disabled:opacity-50" data-testid="button-maps-from-address">Tạo link Google Maps từ địa chỉ</button>
       <div className="grid gap-3 sm:grid-cols-2"><FormField label="Người liên hệ"><input required minLength={2} maxLength={200} value={contactName} onChange={(event) => setContactName(event.target.value)} className={textInputClass()} data-testid="input-location-contact-name" /></FormField><FormField label="Điện thoại liên hệ"><input required type="tel" minLength={8} maxLength={40} value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} className={textInputClass()} data-testid="input-location-contact-phone" /></FormField></div>
      <FormField label="Email liên hệ"><input type="email" maxLength={320} value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} className={textInputClass()} data-testid="input-location-contact-email" /></FormField>
      </fieldset>
      <details className="rounded-xl border border-[#e0e9e3] p-3" data-testid="site-create-extended"><summary className="cursor-pointer text-[11px] font-bold text-[#3f6f63]">Thông tin mở rộng <span className="font-normal text-[#8a9b96]">· pháp lý, diện tích, công suất, liên hệ khác, ngày nghỉ — không bắt buộc</span></summary><div className="mt-3 space-y-4">
      <div className="rounded-lg border border-[#dce8e1] bg-[#f6faf7] px-3 py-2.5 text-[10px] leading-5 text-[#627a70]">Form này tạo <b>Site Master</b>. Sau khi lưu, gán Wash Model, bay, thiết bị, dịch vụ, giá, giờ hoạt động và nhân sự trong <b>Site Configuration</b>; tài liệu tải tại menu Site Documents.</div>
      <section className="rounded-xl border border-[#dce8e1] bg-[#f8fbf8] p-4" data-testid="site-development-identity">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-[.08em] text-[#47796d]">Master data · nhận diện địa điểm</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Tên tiếng Anh"><input maxLength={200} value={developmentProfile.englishName} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, englishName: event.target.value }))} className={textInputClass()} data-testid="input-location-english-name" /></FormField>
          <FormField label="Nhóm / phân khúc"><input required minLength={2} maxLength={80} value={developmentProfile.siteCategory} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, siteCategory: event.target.value }))} className={textInputClass()} placeholder="Đô thị, cao tốc, trung tâm thương mại…" data-testid="input-location-site-category" /></FormField>
          <FormField label="Múi giờ IANA"><input required maxLength={64} value={developmentProfile.timezone} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, timezone: event.target.value }))} className={textInputClass()} placeholder="Asia/Ho_Chi_Minh" data-testid="input-location-timezone" /></FormField>
          <FormField label="Nhân sự dự kiến"><input type="number" min="0" max="1000" step="1" value={developmentProfile.expectedStaffCount ?? ""} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, expectedStaffCount: event.target.value === "" ? null : Number(event.target.value) }))} className={textInputClass()} data-testid="input-location-staff-capacity" /></FormField>
        </div>
      </section>
      <section className="rounded-xl border border-[#e2eae4] bg-white p-4" data-testid="site-development-contacts">
        <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-xs font-bold text-[#46655a]">Liên hệ bổ sung</h3><p className="mt-1 text-[10px] text-[#83938c]">Thêm quản lý site, pháp lý, xây dựng hoặc vận hành.</p></div><button type="button" disabled={developmentProfile.contacts.length >= 10} onClick={() => setDevelopmentProfile((current) => ({ ...current, contacts: [...current.contacts, { role: "", name: "", phone: "", email: "" }] }))} className="rounded-lg border border-[#d8e6df] px-3 py-2 text-[10px] font-bold text-[#477767] disabled:opacity-50" data-testid="button-add-location-contact">+ Thêm liên hệ</button></div>
        {developmentProfile.contacts.map((contact, index) => <div key={index} className="mb-3 grid gap-2 rounded-lg border border-[#edf1ed] bg-[#fafcf9] p-3 sm:grid-cols-2" data-testid={`location-contact-${index}`}>
          <FormField label="Vai trò"><input maxLength={80} value={contact.role} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.map((row, rowIndex) => rowIndex === index ? { ...row, role: event.target.value } : row) }))} className={textInputClass()} placeholder="Quản lý site" data-testid={`input-location-contact-role-${index}`} /></FormField>
          <FormField label="Họ tên"><input maxLength={200} value={contact.name} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.map((row, rowIndex) => rowIndex === index ? { ...row, name: event.target.value } : row) }))} className={textInputClass()} data-testid={`input-location-contact-name-${index}`} /></FormField>
          <FormField label="Điện thoại"><input type="tel" maxLength={40} value={contact.phone} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.map((row, rowIndex) => rowIndex === index ? { ...row, phone: event.target.value } : row) }))} className={textInputClass()} data-testid={`input-location-contact-phone-${index}`} /></FormField>
          <div className="flex items-end gap-2"><FormField label="Email"><input type="email" maxLength={320} value={contact.email} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.map((row, rowIndex) => rowIndex === index ? { ...row, email: event.target.value } : row) }))} className={textInputClass()} data-testid={`input-location-contact-email-${index}`} /></FormField><button type="button" onClick={() => setDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.filter((_, rowIndex) => rowIndex !== index) }))} className="mb-1 rounded-lg px-3 py-2 text-xs font-bold text-[#9d5a4d] hover:bg-[#fff3ef]" aria-label="Xóa liên hệ">Xóa</button></div>
        </div>)}
      </section>
      <section className="rounded-xl border border-[#dce8e1] bg-[#f8fbf8] p-4"><h3 className="mb-3 text-xs font-bold uppercase tracking-[.08em] text-[#47796d]">Master data · pháp lý & năng lực</h3><div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Hình thức phát triển"><select value={developmentType} onChange={event => setDevelopmentType(event.target.value as typeof developmentType)} className={textInputClass()} data-testid="select-location-development-type"><option value="company_owned">Công ty sở hữu</option><option value="franchise">Nhượng quyền</option><option value="licensed">Cấp phép</option><option value="joint_venture">Liên doanh</option></select></FormField>
        <FormField label="Quyền sở hữu"><select value={propertyOwnership} onChange={event => setPropertyOwnership(event.target.value as typeof propertyOwnership)} className={textInputClass()} data-testid="select-location-ownership"><option value="owned">Sở hữu</option><option value="leased">Thuê</option><option value="subleased">Thuê lại</option><option value="other">Khác</option></select></FormField>
        <FormField label="Ngày hết hạn thuê"><input type="date" value={leaseExpiryDate} onChange={event => setLeaseExpiryDate(event.target.value)} className={textInputClass()} data-testid="input-location-lease-expiry"/></FormField>
         <FormField label="Diện tích đất (m²)"><input type="number" min="0" step="1" value={landAreaSqm} onChange={event => setLandAreaSqm(event.target.value)} className={textInputClass()} data-testid="input-location-land-area"/></FormField>
         <FormField label="Diện tích xây dựng (m²)"><input type="number" min="0" step="1" value={builtUpAreaSqm} onChange={event => setBuiltUpAreaSqm(event.target.value)} className={textInputClass()} data-testid="input-location-built-area"/></FormField>
        <FormField label="Số khoang dự kiến"><input required type="number" min="1" max="500" value={plannedBayCount} onChange={event => setPlannedBayCount(event.target.value)} className={textInputClass()} data-testid="input-location-planned-bays"/></FormField>
        <FormField label="Công suất dự kiến / ngày"><input required type="number" min="1" max="100000" value={expectedDailyCapacity} onChange={event => setExpectedDailyCapacity(event.target.value)} className={textInputClass()} data-testid="input-location-daily-capacity"/></FormField>
        <FormField label="Vĩ độ"><input type="number" min="-90" max="90" step="any" value={latitude} onChange={event => setLatitude(event.target.value)} className={textInputClass()} data-testid="input-location-latitude"/></FormField>
        <FormField label="Kinh độ"><input type="number" min="-180" max="180" step="any" value={longitude} onChange={event => setLongitude(event.target.value)} className={textInputClass()} data-testid="input-location-longitude"/></FormField>
        <FormField label="Ngày khai trương dự kiến"><input type="date" value={plannedOpeningDate} onChange={event => setPlannedOpeningDate(event.target.value)} className={textInputClass()} data-testid="input-location-opening-date"/></FormField>
      </div></section>
      <section className="rounded-xl border border-[#e2eae4] bg-white p-4" data-testid="site-development-holidays">
        <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-xs font-bold text-[#46655a]">Ngày nghỉ / giờ đặc biệt</h3><p className="mt-1 text-[10px] text-[#83938c]">Lịch vận hành thường ngày sẽ được cấu hình tại Site Configuration.</p></div><button type="button" disabled={developmentProfile.holidaySchedule.length >= 100} onClick={() => setDevelopmentProfile((current) => ({ ...current, holidaySchedule: [...current.holidaySchedule, { date: "", name: "", isClosed: true, opensAt: null, closesAt: null }] }))} className="rounded-lg border border-[#d8e6df] px-3 py-2 text-[10px] font-bold text-[#477767] disabled:opacity-50" data-testid="button-add-location-holiday">+ Thêm ngày</button></div>
        {developmentProfile.holidaySchedule.map((holiday, index) => <div key={index} className="mb-2 grid gap-2 rounded-lg border border-[#edf1ed] bg-[#fafcf9] p-3 sm:grid-cols-2" data-testid={`location-holiday-${index}`}>
          <FormField label="Ngày"><input type="date" value={holiday.date} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, date: event.target.value } : row) }))} className={textInputClass()} data-testid={`input-location-holiday-date-${index}`} /></FormField>
          <FormField label="Tên ngày / sự kiện"><input maxLength={120} value={holiday.name} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, name: event.target.value } : row) }))} className={textInputClass()} placeholder="Tết, bảo trì toàn trạm…" data-testid={`input-location-holiday-name-${index}`} /></FormField>
          <label className="flex items-center gap-2 text-[10px] font-semibold text-[#607770]"><input type="checkbox" checked={holiday.isClosed} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, isClosed: event.target.checked, opensAt: event.target.checked ? null : "08:00", closesAt: event.target.checked ? null : "17:00" } : row) }))} data-testid={`checkbox-location-holiday-closed-${index}`} />Đóng cửa cả ngày</label>
          {!holiday.isClosed && <div className="grid grid-cols-2 gap-2"><FormField label="Mở cửa"><input type="time" value={holiday.opensAt ?? ""} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, opensAt: event.target.value || null } : row) }))} className={textInputClass()} /></FormField><FormField label="Đóng cửa"><input type="time" value={holiday.closesAt ?? ""} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, closesAt: event.target.value || null } : row) }))} className={textInputClass()} /></FormField></div>}
          <div className="flex justify-end sm:col-span-2"><button type="button" onClick={() => setDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.filter((_, rowIndex) => rowIndex !== index) }))} className="text-[10px] font-bold text-[#9d5a4d] hover:underline">Xóa ngày</button></div>
        </div>)}
      </section>
      <section className="rounded-xl border border-[#e2eae4] bg-[#f8fbf8] p-4" data-testid="site-development-management">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-[.08em] text-[#47796d]">Quản lý & bước tiếp theo</h3>
        <FormField label="Ghi chú phân công quản lý" hint="Tài khoản và vai trò site manager được gán tại Cấu hình → Nhân sự sau khi tạo Site."><textarea rows={3} maxLength={1000} value={developmentProfile.managementNotes} onChange={(event) => setDevelopmentProfile((current) => ({ ...current, managementNotes: event.target.value }))} className={textInputClass()} data-testid="textarea-location-management-notes" /></FormField>
        <div className="mt-3 flex flex-wrap gap-2"><Link href="/site-development/dossier" className="text-[10px] font-bold text-[#347c6d] hover:underline">Mở hồ sơ tài liệu Site</Link><span className="text-[10px] text-[#83938c]">Tài liệu và hình ảnh được tải vào hồ sơ Site sau khi lưu.</span></div>
      </section>
      <FormField label="Gắn thương hiệu"><select value={brandId} onChange={(event) => setBrandId(event.target.value)} className={textInputClass()} data-testid="select-location-brand"><option value="">Chưa gắn thương hiệu</option>{(brandsQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.brandName} · {item.brandCode}</option>)}</select></FormField>
      {brandsQuery.isError && <Feedback message="Không thể tải danh sách thương hiệu. Hãy thử lại trước khi gắn thương hiệu." error />}
      </div></details>
      </>}
      {createStep === 3 && <section className="space-y-4" data-testid="create-site-step-initial-configuration">
        <div>
          <h3 className="text-sm font-semibold text-[#30494a]">Cấu hình khởi tạo · chưa kích hoạt vận hành</h3>
          <p className="mt-1 text-xs leading-5 text-[#7a8c87]">Chọn Wash Model mẫu nếu đã xác định. Lựa chọn được lưu dưới dạng tạm ngưng; dịch vụ, bay, thiết bị, giá và thanh toán cần hoàn thiện tại Site Setup trước khi gửi duyệt.</p>
        </div>
        <FormField label="Wash Model ban đầu" hint="Không bắt buộc. Chỉ chọn model đang hoạt động; lựa chọn sẽ được lưu nhưng chưa bật.">
          <select value={initialWashModelId} onChange={(event) => setInitialWashModelId(event.target.value)} className={textInputClass()} data-testid="select-initial-site-wash-model">
            <option value="">Chưa chọn · cấu hình sau</option>
            {availableInitialWashModels.map((model) => <option key={model.id} value={model.id}>{model.modelName} · {model.modelCode}</option>)}
          </select>
        </FormField>
        {washModelsQuery.isLoading && <p className="text-[10px] text-[#84938c]">Đang tải Wash Model…</p>}
        {washModelsQuery.isError && <Feedback message="Không tải được Wash Model. Có thể lưu Site rồi cấu hình sau." error />}
        {initialWashModelId && <div className="rounded-xl border border-[#dce8e1] bg-[#f8fbf8] p-3" data-testid="initial-site-wash-model-summary">
          {(() => {
            const selectedModel = availableInitialWashModels.find((model) => model.id === initialWashModelId);
            return selectedModel ? <><p className="text-xs font-semibold text-[#38524e]">{selectedModel.modelName} · {selectedModel.modelCode}</p><p className="mt-1 text-[10px] leading-4 text-[#778a83]">{selectedModel.description || "Chưa có mô tả."}</p></> : null;
          })()}
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#fff5e7] px-2.5 py-1 text-[9px] font-semibold text-[#8a6b29]"><ShieldCheck size={12} />Lưu ở trạng thái chưa kích hoạt</p>
        </div>}
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            ["Loại xe", "Chọn theo khả năng hỗ trợ của Wash Model tại Site Setup"],
            ["Bay & thiết bị", "Chưa cấu hình · không gửi lệnh tới thiết bị"],
            ["Dịch vụ & chương trình", "Chưa cấu hình · chọn Master Data sau khi tạo Site"],
            ["Pricing & thanh toán", "Chưa cấu hình · cần kiểm tra phê duyệt và nhà cung cấp"],
          ].map(([title, detail]) => <div key={title} className="rounded-lg border border-[#e5ece7] bg-white p-3">
            <p className="text-[10px] font-semibold text-[#526d64]">{title}</p>
            <p className="mt-1 text-[10px] leading-4 text-[#8a9993]">{detail}</p>
          </div>)}
        </div>
        <div className="rounded-lg border border-[#eadfbd] bg-[#fffaf0] px-3 py-2.5 text-[10px] leading-4 text-[#79683d]">Site mới sẽ ở trạng thái <b>Chưa phân công / chưa vận hành</b>. Sau khi lưu, hệ thống mở Site Setup để gán Vehicle Type, khoang, dịch vụ, giá, phương thức thanh toán và hoàn thiện phê duyệt.</div>
        {washModelsQuery.isSuccess && availableInitialWashModels.length === 0 && <div className="flex items-start gap-2 rounded-lg border border-[#eadfbd] bg-[#fffaf0] p-3 text-[10px] text-[#79683d]"><MapPin size={14} className="mt-0.5 shrink-0" />Chưa có Wash Model hoạt động trong Master Data. Có thể tiếp tục tạo Site và bổ sung cấu hình sau.</div>}
      </section>}
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e8eeeb] pt-3">
        <div className="flex gap-2">
          <ActionButton kind="secondary" onClick={() => setCreateOpen(false)}>Đóng</ActionButton>
          {createStep > 1 && <ActionButton kind="secondary" onClick={() => { setNotice({ message: "" }); setCreateStep((step) => (step - 1) as 1 | 2 | 3); }}><ChevronLeft size={14} />Quay lại</ActionButton>}
        </div>
        {createStep < 3
          ? <ActionButton type="submit" disabled={createStep === 1 ? partnersQuery.isLoading || partnersQuery.isError || !selectedPartner : provincesQuery.isLoading || provincesQuery.isError || (Boolean(provinceId) && (districtsQuery.isLoading || districtsQuery.isError)) || (Boolean(districtId) && (wardsQuery.isLoading || wardsQuery.isError))} testId="button-next-create-site">Tiếp tục<ChevronRight size={14} /></ActionButton>
          : <ActionButton type="submit" disabled={create.isPending || !selectedPartner || provincesQuery.isLoading || provincesQuery.isError} testId="button-submit-location"><SubmitLabel pending={create.isPending}>Lưu Site · Chưa vận hành</SubmitLabel></ActionButton>}
      </div>
    </form></Dialog>}
    {editing && <Dialog title={admin ? "Cập nhật hồ sơ và phân công" : "Cập nhật thông tin địa điểm"} onClose={() => setEditing(null)}><form noValidate onSubmit={saveAssignment} className="space-y-4">
      <div className="rounded-lg bg-[#f2f7f5] p-3"><p className="font-semibold text-[#30494a]">{editing.locationName}</p><p className="mt-1 font-mono text-[10px] text-[#82918f]">{editing.locationCode}</p></div>
      <FormField label="Tên địa điểm"><input value={editName} onChange={(event) => setEditName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} data-testid="input-edit-location-name" /></FormField>
      <section className="rounded-xl border border-[#dce8e1] bg-[#f8fbf8] p-4" data-testid="edit-site-development-identity">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-[.08em] text-[#47796d]">Master data · nhận diện & vận hành</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Tên tiếng Anh"><input maxLength={200} value={editDevelopmentProfile.englishName} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, englishName: event.target.value }))} className={textInputClass()} /></FormField>
          <FormField label="Loại hình site"><input required minLength={2} maxLength={80} value={editDevelopmentProfile.siteType} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, siteType: event.target.value }))} className={textInputClass()} /></FormField>
          <FormField label="Nhóm / phân khúc"><input required minLength={2} maxLength={80} value={editDevelopmentProfile.siteCategory} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, siteCategory: event.target.value }))} className={textInputClass()} /></FormField>
          <FormField label="Múi giờ IANA"><input required maxLength={64} value={editDevelopmentProfile.timezone} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, timezone: event.target.value }))} className={textInputClass()} /></FormField>
          <FormField label="Nhân sự dự kiến"><input type="number" min="0" max="1000" step="1" value={editDevelopmentProfile.expectedStaffCount ?? ""} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, expectedStaffCount: event.target.value === "" ? null : Number(event.target.value) }))} className={textInputClass()} /></FormField>
        </div>
      </section>
      <FormField label="Địa chỉ"><input value={editAddress} onChange={(event) => setEditAddress(event.target.value)} maxLength={500} className={textInputClass()} data-testid="input-edit-location-address" /></FormField>
      <FormField label="Liên kết Google Maps"><input type="url" required maxLength={2000} value={editGoogleMapsUrl} onChange={(event) => setEditGoogleMapsUrl(event.target.value)} className={textInputClass()} data-testid="input-edit-location-google-maps-url" /></FormField>
       <div className="grid gap-3 sm:grid-cols-2"><FormField label="Người liên hệ"><input minLength={2} maxLength={200} value={editContactName} onChange={(event) => setEditContactName(event.target.value)} className={textInputClass()} data-testid="input-edit-location-contact-name" /></FormField><FormField label="Điện thoại liên hệ"><input type="tel" minLength={8} maxLength={40} value={editContactPhone} onChange={(event) => setEditContactPhone(event.target.value)} className={textInputClass()} data-testid="input-edit-location-contact-phone" /></FormField></div>
      <FormField label="Email liên hệ"><input type="email" maxLength={320} value={editContactEmail} onChange={(event) => setEditContactEmail(event.target.value)} className={textInputClass()} data-testid="input-edit-location-contact-email" /></FormField>
      <section className="rounded-xl border border-[#e2eae4] bg-white p-4" data-testid="edit-site-contacts">
        <div className="mb-3 flex items-center justify-between gap-2"><div><h3 className="text-xs font-bold text-[#46655a]">Liên hệ bổ sung</h3><p className="mt-1 text-[10px] text-[#83938c]">Tối đa 10 đầu mối ngoài người liên hệ chính.</p></div><button type="button" disabled={editDevelopmentProfile.contacts.length >= 10} onClick={() => setEditDevelopmentProfile((current) => ({ ...current, contacts: [...current.contacts, { role: "", name: "", phone: "", email: "" }] }))} className="rounded-lg border border-[#d8e6df] px-3 py-2 text-[10px] font-bold text-[#477767] disabled:opacity-50">+ Thêm</button></div>
        {editDevelopmentProfile.contacts.map((contact, index) => <div key={index} className="mb-2 grid gap-2 rounded-lg border border-[#edf1ed] bg-[#fafcf9] p-3 sm:grid-cols-2">
          <FormField label="Vai trò"><input maxLength={80} value={contact.role} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.map((row, rowIndex) => rowIndex === index ? { ...row, role: event.target.value } : row) }))} className={textInputClass()} /></FormField>
          <FormField label="Họ tên"><input maxLength={200} value={contact.name} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.map((row, rowIndex) => rowIndex === index ? { ...row, name: event.target.value } : row) }))} className={textInputClass()} /></FormField>
          <FormField label="Điện thoại"><input type="tel" maxLength={40} value={contact.phone} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.map((row, rowIndex) => rowIndex === index ? { ...row, phone: event.target.value } : row) }))} className={textInputClass()} /></FormField>
          <div className="flex items-end gap-2"><FormField label="Email"><input type="email" maxLength={320} value={contact.email} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.map((row, rowIndex) => rowIndex === index ? { ...row, email: event.target.value } : row) }))} className={textInputClass()} /></FormField><button type="button" onClick={() => setEditDevelopmentProfile((current) => ({ ...current, contacts: current.contacts.filter((_, rowIndex) => rowIndex !== index) }))} className="mb-1 rounded-lg px-3 py-2 text-xs font-bold text-[#9d5a4d]">Xóa</button></div>
        </div>)}
      </section>
      <section className="rounded-xl border border-[#e2eae4] bg-white p-4" data-testid="edit-site-holidays">
        <div className="mb-3 flex items-center justify-between gap-2"><div><h3 className="text-xs font-bold text-[#46655a]">Ngày nghỉ / giờ đặc biệt</h3><p className="mt-1 text-[10px] text-[#83938c]">Lịch thường ngày chỉnh trong Site Configuration.</p></div><button type="button" disabled={editDevelopmentProfile.holidaySchedule.length >= 100} onClick={() => setEditDevelopmentProfile((current) => ({ ...current, holidaySchedule: [...current.holidaySchedule, { date: "", name: "", isClosed: true, opensAt: null, closesAt: null }] }))} className="rounded-lg border border-[#d8e6df] px-3 py-2 text-[10px] font-bold text-[#477767] disabled:opacity-50">+ Thêm ngày</button></div>
        {editDevelopmentProfile.holidaySchedule.map((holiday, index) => <div key={index} className="mb-2 grid gap-2 rounded-lg border border-[#edf1ed] bg-[#fafcf9] p-3 sm:grid-cols-2">
          <FormField label="Ngày"><input type="date" value={holiday.date} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, date: event.target.value } : row) }))} className={textInputClass()} /></FormField>
          <FormField label="Tên ngày / sự kiện"><input maxLength={120} value={holiday.name} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, name: event.target.value } : row) }))} className={textInputClass()} /></FormField>
          <label className="flex items-center gap-2 text-[10px] font-semibold text-[#607770]"><input type="checkbox" checked={holiday.isClosed} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, isClosed: event.target.checked, opensAt: event.target.checked ? null : "08:00", closesAt: event.target.checked ? null : "17:00" } : row) }))} />Đóng cửa cả ngày</label>
          {!holiday.isClosed && <div className="grid grid-cols-2 gap-2"><FormField label="Mở cửa"><input type="time" value={holiday.opensAt ?? ""} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, opensAt: event.target.value || null } : row) }))} className={textInputClass()} /></FormField><FormField label="Đóng cửa"><input type="time" value={holiday.closesAt ?? ""} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.map((row, rowIndex) => rowIndex === index ? { ...row, closesAt: event.target.value || null } : row) }))} className={textInputClass()} /></FormField></div>}
          <div className="flex justify-end sm:col-span-2"><button type="button" onClick={() => setEditDevelopmentProfile((current) => ({ ...current, holidaySchedule: current.holidaySchedule.filter((_, rowIndex) => rowIndex !== index) }))} className="text-[10px] font-bold text-[#9d5a4d]">Xóa ngày</button></div>
        </div>)}
        <FormField label="Ghi chú phân công quản lý"><textarea rows={2} maxLength={1000} value={editDevelopmentProfile.managementNotes} onChange={(event) => setEditDevelopmentProfile((current) => ({ ...current, managementNotes: event.target.value }))} className={textInputClass()} /></FormField>
      </section>
      <section className="rounded-xl border border-[#dce8e1] bg-[#f8fbf8] p-4"><h3 className="mb-3 text-xs font-bold uppercase tracking-[.08em] text-[#47796d]">Master data · pháp lý & năng lực</h3><div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Hình thức phát triển"><select value={editDevelopmentType} onChange={event => setEditDevelopmentType(event.target.value as typeof editDevelopmentType)} className={textInputClass()} data-testid="select-edit-location-development-type"><option value="company_owned">Công ty sở hữu</option><option value="franchise">Nhượng quyền</option><option value="licensed">Cấp phép</option><option value="joint_venture">Liên doanh</option></select></FormField>
        <FormField label="Chủ thể pháp lý"><input value={editLegalEntityName} onChange={event => setEditLegalEntityName(event.target.value)} className={textInputClass()} data-testid="input-edit-location-legal-entity"/></FormField>
        <FormField label="Mã số thuế"><input value={editTaxCode} onChange={event => setEditTaxCode(event.target.value)} className={textInputClass()} data-testid="input-edit-location-tax-code"/></FormField>
        <FormField label="Số đăng ký kinh doanh"><input value={editBusinessRegistrationNumber} onChange={event => setEditBusinessRegistrationNumber(event.target.value)} className={textInputClass()} data-testid="input-edit-location-registration-number"/></FormField>
        <FormField label="Quyền sở hữu"><select value={editPropertyOwnership} onChange={event => setEditPropertyOwnership(event.target.value as typeof editPropertyOwnership)} className={textInputClass()} data-testid="select-edit-location-ownership"><option value="owned">Sở hữu</option><option value="leased">Thuê</option><option value="subleased">Thuê lại</option><option value="other">Khác</option></select></FormField>
        <FormField label="Ngày hết hạn thuê"><input type="date" value={editLeaseExpiryDate} onChange={event => setEditLeaseExpiryDate(event.target.value)} className={textInputClass()} data-testid="input-edit-location-lease-expiry"/></FormField>
         <FormField label="Diện tích đất (m²)"><input type="number" min="0" step="1" value={editLandAreaSqm} onChange={event => setEditLandAreaSqm(event.target.value)} className={textInputClass()} data-testid="input-edit-location-land-area"/></FormField>
         <FormField label="Diện tích xây dựng (m²)"><input type="number" min="0" step="1" value={editBuiltUpAreaSqm} onChange={event => setEditBuiltUpAreaSqm(event.target.value)} className={textInputClass()} data-testid="input-edit-location-built-area"/></FormField>
        <FormField label="Số khoang dự kiến"><input type="number" min="1" max="500" value={editPlannedBayCount} onChange={event => setEditPlannedBayCount(event.target.value)} className={textInputClass()} data-testid="input-edit-location-planned-bays"/></FormField>
        <FormField label="Công suất dự kiến / ngày"><input type="number" min="1" max="100000" value={editExpectedDailyCapacity} onChange={event => setEditExpectedDailyCapacity(event.target.value)} className={textInputClass()} data-testid="input-edit-location-daily-capacity"/></FormField>
        <FormField label="Vĩ độ"><input type="number" min="-90" max="90" step="any" value={editLatitude} onChange={event => setEditLatitude(event.target.value)} className={textInputClass()} data-testid="input-edit-location-latitude"/></FormField>
        <FormField label="Kinh độ"><input type="number" min="-180" max="180" step="any" value={editLongitude} onChange={event => setEditLongitude(event.target.value)} className={textInputClass()} data-testid="input-edit-location-longitude"/></FormField>
        <FormField label="Ngày khai trương dự kiến"><input type="date" value={editPlannedOpeningDate} onChange={event => setEditPlannedOpeningDate(event.target.value)} className={textInputClass()} data-testid="input-edit-location-opening-date"/></FormField>
      </div></section>
      {admin && <StationAdministrativeAddress siteId={editing.id} addressLine={editing.address ?? ""} />}
      {admin && <p className="text-[11px] leading-5 text-[#788987]">Ba ô tỉnh, quận/huyện, phường/xã bên dưới theo địa giới cũ, giữ lại cho dữ liệu đã có.</p>}
      <FormField label="Tỉnh / thành phố"><select value={editProvinceId} onChange={(event) => { setEditProvinceId(event.target.value); setEditDistrictId(""); setEditWardId(""); }} className={textInputClass()} data-testid="select-edit-location-province"><option value="">Chưa xác định</option>{activeProvinces.map((province) => <option key={province.id} value={province.id}>{province.provinceName} · {regionsQuery.data?.find((item) => item.id === province.regionId)?.regionName ?? "Khu vực"}</option>)}</select></FormField>
      {editProvinceId && <FormField label="Quận / huyện"><select value={editDistrictId} onChange={(event) => { setEditDistrictId(event.target.value); setEditWardId(""); }} className={textInputClass()} disabled={districtsQuery.isLoading || districtsQuery.isError} data-testid="select-edit-location-district"><option value="">Chưa chọn</option>{(districtsQuery.data ?? []).map((district) => <option key={district.id} value={district.id}>{district.districtName}</option>)}</select></FormField>}
      {editDistrictId && <FormField label="Phường / xã"><select value={editWardId} onChange={(event) => setEditWardId(event.target.value)} className={textInputClass()} disabled={wardsQuery.isLoading || wardsQuery.isError} data-testid="select-edit-location-ward"><option value="">Chưa chọn</option>{(wardsQuery.data ?? []).map((ward) => <option key={ward.id} value={ward.id}>{ward.wardName}</option>)}</select></FormField>}
      {districtsQuery.isError && editProvinceId && <Feedback message="Không thể tải quận/huyện của tỉnh đã chọn." error />}
      {wardsQuery.isError && editDistrictId && <Feedback message="Không thể tải phường/xã của quận/huyện đã chọn." error />}
      {admin && <>
        <FormField label="Đối tác"><select value={editPartnerId} onChange={(event) => setEditPartnerId(event.target.value)} className={textInputClass()} data-testid="select-edit-location-partner"><option value="">Chưa phân công</option>{(partnersQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.partnerName} · {item.partnerCode}</option>)}</select></FormField>
        <FormField label="Thương hiệu"><select value={editBrandId} onChange={(event) => setEditBrandId(event.target.value)} className={textInputClass()} data-testid="select-edit-location-brand"><option value="">Chưa gắn thương hiệu</option>{(brandsQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.brandName} · {item.brandCode}</option>)}</select></FormField>
        <FormField label="Trạng thái"><select value={editStatus} onChange={(event) => setEditStatus(event.target.value)} className={textInputClass()} data-testid="select-edit-location-status">{locationStatuses.map((status) => <option key={status} value={status}>{({ unassigned: "Chưa phân công", active: "Đang hoạt động", suspended: "Tạm ngưng", maintenance: "Bảo trì" })[status]}</option>)}</select></FormField>
        {editStatus !== editing.status && <FormField label="Lý do thay đổi trạng thái" hint="Lý do sẽ được lưu trong lịch sử trạng thái của địa điểm."><input value={editStatusReason} onChange={(event) => setEditStatusReason(event.target.value)} maxLength={500} minLength={3} required className={textInputClass()} placeholder="Nhập lý do" data-testid="input-location-status-reason" /></FormField>}
        <div className="flex items-center gap-2 rounded-lg border border-[#e2eae7] p-3 text-xs text-[#778986]"><Link2 className="h-4 w-4 shrink-0 text-[#548782]" />Phân công đối tác, thương hiệu và trạng thái chỉ dành cho Super Admin.</div>
      </>}
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setEditing(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending || provincesQuery.isError || provincesQuery.isLoading || (Boolean(editProvinceId) && (districtsQuery.isLoading || districtsQuery.isError)) || (Boolean(editDistrictId) && (wardsQuery.isLoading || wardsQuery.isError))} testId="button-save-location-assignment"><SubmitLabel pending={update.isPending}>Lưu thay đổi</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </Module>;
}

export default LocationsPage;
