import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowDownToLine, Check, ChevronLeft, ChevronRight, Link2, MapPin, Pencil, Plus, Search, Settings2, ShieldCheck, Store, Trash2, Upload } from "lucide-react";
import {
  getListBrandsQueryKey,
  getListDistrictsQueryKey,
  getListLocationsQueryKey,
  getListLocationStatusHistoryQueryKey,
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
import { LocationStatusHistory } from "./LocationStatusHistory";
import { PartnerAdminAssignment } from "./PartnerAdminAssignment";

const locationStatuses = ["unassigned", "setup", "ready", "active", "suspended", "maintenance", "closed"] as const;
const statusNames: Record<(typeof locationStatuses)[number], string> = {
  unassigned: "Nháp", setup: "Đang lắp đặt", ready: "Sẵn sàng kích hoạt", active: "Đang hoạt động", suspended: "Tạm ngưng", maintenance: "Bảo trì", closed: "Đã đóng",
};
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
  const statusView = (admin || partner) && requestedStatusView;
  const routeStatus = statusView ? routeParams.get("status") ?? "" : "";
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: admin || partner } });
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin || partner } });
  const brandsQuery = useListBrands({ query: { queryKey: getListBrandsQueryKey(), enabled: admin || partner } });
  const regionsQuery = useListRegions({ query: { queryKey: getListRegionsQueryKey(), enabled: admin || partner } });
  const washModelsQuery = useListWashModels({ query: { queryKey: getListWashModelsQueryKey(), enabled: admin || partner } });
  const provincesQuery = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey(), enabled: admin || partner } });
  const sync = useSyncLegacyBranches();
  const update = useUpdateLocation();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(routeStatus);
  const [editing, setEditing] = useState<Location | null>(null);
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
  const addressProvinceId = editing ? editProvinceId : "";
  const addressDistrictId = editing ? editDistrictId : "";
  const districtsQuery = useListDistricts(
    { provinceId: addressProvinceId },
    { query: { queryKey: getListDistrictsQueryKey({ provinceId: addressProvinceId }), enabled: Boolean(addressProvinceId) && (admin || partner) } },
  );
  const wardsQuery = useListWards(
    { districtId: addressDistrictId },
    { query: { queryKey: getListWardsQueryKey({ districtId: addressDistrictId }), enabled: Boolean(addressDistrictId) && (admin || partner) } },
  );
  const { notice, setNotice } = useNotice();
  const provinces = provincesQuery.data ?? [];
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
  const refreshLocations = () => { for (const queryKey of [getListLocationsQueryKey(), getListLocationStatusHistoryQueryKey()]) void client.invalidateQueries({ queryKey }); };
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
    setLocation("/stations/new", { replace: true });
  }, [admin, canCreateLocation, partnersQuery.data, routeParams, routeSearch, setLocation]);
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
        ...(editStatus !== editing.status ? { status: editStatus as Exclude<typeof locationStatuses[number], "ready">, statusReason: editStatusReason.trim() } : {}),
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
    <PageHeading eyebrow="Quản trị mạng lưới / địa điểm" title={statusView ? "Trạng thái và lịch sử trạm" : "Địa điểm"} description={statusView ? "Trạng thái hiện tại của từng trạm và mọi lần thay đổi, kèm người đổi và lý do." : admin ? "Quản lý các cơ sở được phân công và đồng bộ chi nhánh cũ chưa được gán vào mạng lưới." : "Các địa điểm được phân công cho tài khoản đối tác của bạn."} action={<>
      {admin && !statusView && <ActionButton kind="secondary" onClick={syncBranches} disabled={sync.isPending} testId="button-sync-legacy"><ArrowDownToLine className="h-4 w-4" /><SubmitLabel pending={sync.isPending}>Đồng bộ chi nhánh cũ</SubmitLabel></ActionButton>}
      {admin && !statusView && <ActionButton kind="secondary" onClick={() => setImportOpen(true)} testId="button-import-sites"><Upload className="h-4 w-4" />Nhập danh sách</ActionButton>}
      {canCreateLocation && !statusView && <ActionButton onClick={() => setLocation("/stations/new")} testId="button-create-location"><Plus className="h-4 w-4" />Thêm địa điểm</ActionButton>}
    </>} />
    {admin && <MasterDataImportDialog kind="sites" open={importOpen} onOpenChange={setImportOpen} onImported={() => { refreshLocations(); for (const queryKey of [getListProvincesQueryKey(), getListRegionsQueryKey(), getListWashModelsQueryKey()]) void client.invalidateQueries({ queryKey }); }} />}
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {statusView && <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
      {statusCounts.map(({ status, count }) => <button key={status} type="button" onClick={() => updateStatusFilter(statusFilter === status ? "" : status)} aria-pressed={statusFilter === status} className={`rounded-xl border px-3 py-3 text-left transition sm:px-4 ${statusFilter === status ? "border-[#74aaa0] bg-[#edf7f1] shadow-sm" : "border-[#dce7e2] bg-white hover:border-[#bad3ca] hover:bg-[#f7fbf8]"}`} data-testid={`button-location-status-${status}`}>
        <span className="block text-[9px] font-bold uppercase tracking-[.08em] text-[#7a8d86]">{statusNames[status]}</span><span className="mt-1 block font-mono text-xl font-semibold tabular-nums text-[#28494a]">{count}</span>
      </button>)}
    </div>}
    {!admin && !partner ? <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền xem địa điểm"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Địa điểm chỉ hiển thị với Quản trị viên cấp cao và đối tác được phân công.</p></Panel> : (
        <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="font-semibold text-[#2c4547]">{statusView ? "Danh sách theo trạng thái" : "Danh mục địa điểm"}</h2><p className="mt-1 text-xs text-[#82918f]">{locations.length} bản ghi trong phạm vi hiện tại</p></div><div className="flex w-full flex-col gap-2 sm:max-w-xl sm:flex-row">{statusView && <select value={statusFilter} onChange={(event) => updateStatusFilter(event.target.value)} className={textInputClass()} aria-label="Lọc trạng thái địa điểm" data-testid="select-location-status-filter"><option value="">Mọi trạng thái</option>{locationStatuses.map((status) => <option key={status} value={status}>{statusNames[status]}</option>)}</select>}<label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm địa điểm" aria-label="Tìm địa điểm" data-testid="input-search-locations" /></label></div></div>
        {!statusView && admin && locations.length > 0 && <div className="flex flex-wrap items-center gap-3 border-b border-[#e4ece9] bg-[#fafcfb] px-4 py-2.5 text-xs text-[#526c6b] sm:px-5"><label className="inline-flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[#176c70]" checked={locations.every(({ id }) => selectedIds.has(id))} onChange={(event) => setSelectedIds(event.target.checked ? new Set(locations.map(({ id }) => id)) : new Set())} data-testid="checkbox-select-all" />Chọn tất cả {locations.length} trạm đang hiển thị</label>{selectedRecords.length > 0 && <button type="button" onClick={() => setDeleting(selectedRecords)} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[#e3beb3] px-3 font-semibold text-[#a8432f] hover:bg-[#fff3ef]" data-testid="button-delete-selected"><Trash2 className="h-3.5 w-3.5" />Xoá {selectedRecords.length} trạm đã chọn</button>}</div>}
         {locationsQuery.isLoading ? <QueryState loading onRetry={() => void locationsQuery.refetch()} /> : locationsQuery.isError ? <QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} /> : locations.length ? <div className="overflow-x-auto"><table className={`w-full text-left ${statusView ? "min-w-[960px]" : "min-w-[1180px]"}`}><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Địa điểm</th><th className="px-5 py-3 font-bold">Đối tác</th>{!statusView && <th className="px-5 py-3 font-bold">Thương hiệu</th>}<th className="px-5 py-3 font-bold">Địa chỉ / bản đồ</th><th className="px-5 py-3 font-bold">Tỉnh / thành</th>{!statusView && <th className="px-5 py-3 font-bold">Khu vực</th>}<th className="px-5 py-3 font-bold">Trạng thái</th>{!statusView && <th className="px-5 py-3 font-bold">Mã chi nhánh cũ</th>}<th className="px-5 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{locations.map((location) => <tr key={location.id} data-testid={`location-row-${location.id}`}><td className="px-5 py-4"><div className="flex gap-3">{admin && !statusView && <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#176c70]" checked={selectedIds.has(location.id)} onChange={() => toggleSelected(location.id)} aria-label={`Chọn ${location.locationName}`} />}<div><p className="font-semibold text-[#2e4648]">{location.locationName}</p><p className="mt-1 font-mono text-[10px] text-[#839492]">{location.locationCode}</p></div></div></td><td className="px-5 py-4 text-sm text-[#526c6b]">{partnerName(location.partnerId)}</td>{!statusView && <td className="px-5 py-4 text-sm text-[#526c6b]">{brandName(location.brandId)}</td>}<td className="max-w-[260px] px-5 py-4 text-xs text-[#718481]"><p className="truncate">{location.address || "Chưa có địa chỉ"}</p>{location.googleMapsUrl && <a href={location.googleMapsUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#478173] hover:underline">Mở Google Maps <Link2 className="h-3 w-3" /></a>}</td><td className="px-5 py-4 text-sm text-[#526c6b]">{provinceName(location.provinceId)}</td>{!statusView && <td className="px-5 py-4 text-sm text-[#526c6b]">{regionName(location.provinceId)}</td>}<td className="px-5 py-4"><StatusTag value={location.status} /></td>{!statusView && <td className="px-5 py-4 font-mono text-xs text-[#718481]">{location.legacyBranchId ?? "—"}</td>}<td className="px-5 py-4 text-right"><div className="flex justify-end flex-wrap gap-1">{(partner || admin) && <Link href={`/site-360/${location.id}`} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]">Hồ sơ 360</Link>}<Link href={`/station-resources/${location.id}`} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]">Tài nguyên</Link><Link href={`/location-setup?locationId=${location.id}`} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]"><Settings2 className="h-3.5 w-3.5" />Cấu hình</Link>{(admin || canEditScopedLocations) && <button type="button" className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]" onClick={() => openEdit(location)} data-testid={`button-edit-assignment-${location.id}`}>{admin ? <Settings2 className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}{statusView && admin ? "Đổi trạng thái" : admin ? "Phân công" : "Sửa hồ sơ"}</button>}{!statusView && location.partnerId && <PartnerAdminAssignment partnerId={location.partnerId} partnerName={partnerName(location.partnerId)} auth={auth} />}{!statusView && admin && <button type="button" onClick={() => setDeleting([recordOf(location)])} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-2 text-xs font-semibold text-[#a8432f] hover:bg-[#fff3ef]" data-testid={`button-delete-location-${location.id}`}><Trash2 className="h-3.5 w-3.5" />Xoá</button>}</div></td></tr>)}</tbody></table></div> : <QueryState loading={false} onRetry={() => void locationsQuery.refetch()} empty emptyTitle={search || statusFilter ? "Không tìm thấy địa điểm phù hợp" : "Chưa có địa điểm trong phạm vi này"} />}
      </Panel>
    )}
    {statusView && <LocationStatusHistory locations={locationsQuery.data ?? []} />}
    {deleting && <DeleteRecordsDialog kind="sites" records={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setSelectedIds(new Set()); refreshLocations(); }} />}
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
        <FormField label="Trạng thái"><select value={editStatus} onChange={(event) => setEditStatus(event.target.value)} className={textInputClass()} data-testid="select-edit-location-status">{locationStatuses.filter((status) => status === editing.status || ["active", "suspended", "maintenance", "closed"].includes(status) || (status === "setup" && editing.operatingModel && ["suspended", "maintenance", "closed"].includes(editing.status))).map((status) => <option key={status} value={status}>{statusNames[status]}</option>)}</select></FormField>
        {editStatus !== editing.status && <FormField label="Lý do thay đổi trạng thái" hint="Lý do sẽ được lưu trong lịch sử trạng thái của địa điểm."><input value={editStatusReason} onChange={(event) => setEditStatusReason(event.target.value)} maxLength={500} minLength={3} required className={textInputClass()} placeholder="Nhập lý do" data-testid="input-location-status-reason" /></FormField>}
        <div className="flex items-center gap-2 rounded-lg border border-[#e2eae7] p-3 text-xs text-[#778986]"><Link2 className="h-4 w-4 shrink-0 text-[#548782]" />Phân công đối tác, thương hiệu và trạng thái chỉ dành cho Super Admin.</div>
      </>}
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setEditing(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending || provincesQuery.isError || provincesQuery.isLoading || (Boolean(editProvinceId) && (districtsQuery.isLoading || districtsQuery.isError)) || (Boolean(editDistrictId) && (wardsQuery.isLoading || wardsQuery.isError))} testId="button-save-location-assignment"><SubmitLabel pending={update.isPending}>Lưu thay đổi</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </Module>;
}

export default LocationsPage;
