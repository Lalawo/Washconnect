import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowDownToLine, Link2, Pencil, Plus, Search, Settings2 } from "lucide-react";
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
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, isPartner, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";

const locationStatuses = ["unassigned", "active", "suspended", "maintenance"] as const;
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
  const partner = isPartner(auth);
  const statusView = admin && requestedStatusView;
  const routeStatus = statusView ? routeParams.get("status") ?? "" : "";
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: admin || partner } });
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin } });
  const brandsQuery = useListBrands({ query: { queryKey: getListBrandsQueryKey(), enabled: admin || partner } });
  const washModelsQuery = useListWashModels({ query: { queryKey: getListWashModelsQueryKey(), enabled: admin || partner } });
  const regionsQuery = useListRegions({ query: { queryKey: getListRegionsQueryKey(), enabled: admin || partner } });
  const provincesQuery = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey(), enabled: admin || partner } });
  const create = useCreateLocation();
  const sync = useSyncLegacyBranches();
  const update = useUpdateLocation();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(routeStatus);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [googleMapsUrl, setGoogleMapsUrl] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [washModelId, setWashModelId] = useState("");
  const [provinceId, setProvinceId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [wardId, setWardId] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [brandId, setBrandId] = useState("");
  const [editPartnerId, setEditPartnerId] = useState("");
  const [editBrandId, setEditBrandId] = useState("");
  const [editStatus, setEditStatus] = useState("unassigned");
  const [editStatusReason, setEditStatusReason] = useState("");
  const [editName, setEditName] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editGoogleMapsUrl, setEditGoogleMapsUrl] = useState("");
  const [editContactName, setEditContactName] = useState("");
  const [editContactPhone, setEditContactPhone] = useState("");
  const [editContactEmail, setEditContactEmail] = useState("");
  const [editProvinceId, setEditProvinceId] = useState("");
  const [editDistrictId, setEditDistrictId] = useState("");
  const [editWardId, setEditWardId] = useState("");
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
  const provinces = provincesQuery.data ?? [];
  const activeRegionIds = new Set((regionsQuery.data ?? []).filter((region) => region.status === "active").map((region) => region.id));
  const activeProvinces = provinces.filter((province) => province.status === "active" && activeRegionIds.has(province.regionId));
  const locations = (locationsQuery.data ?? []).filter((location) =>
    (!statusFilter || location.status === statusFilter) &&
    `${location.locationName} ${location.locationCode} ${location.address} ${provinces.find((item) => item.id === location.provinceId)?.provinceName ?? ""} ${districtsQuery.data?.find((item) => item.id === location.districtId)?.districtName ?? ""} ${wardsQuery.data?.find((item) => item.id === location.wardId)?.wardName ?? ""}`.toLowerCase().includes(search.toLowerCase()),
  );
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

  const submitCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2 || code.trim().length < 2) {
      setNotice({ message: "Tên và mã địa điểm phải có ít nhất 2 ký tự.", error: true });
      return;
    }
    if (!washModelId || !isGoogleMapsLink(googleMapsUrl)) {
      setNotice({ message: "Chọn Wash Model chuẩn và nhập liên kết Google Maps hợp lệ.", error: true });
      return;
    }
    if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      setNotice({ message: "Email liên hệ không hợp lệ.", error: true });
      return;
    }
    create.mutate({ data: { locationName: name.trim(), locationCode: code.trim(), address: address.trim(), googleMapsUrl: googleMapsUrl.trim(), contactName: contactName.trim(), contactPhone: contactPhone.trim(), contactEmail: contactEmail.trim(), washModelId, provinceId: provinceId || null, districtId: districtId || null, wardId: wardId || null, ...(partnerId ? { partnerId } : {}), ...(brandId ? { brandId } : {}) } }, {
      onSuccess: () => {
        refreshLocations(); setCreateOpen(false); setName(""); setCode(""); setAddress(""); setGoogleMapsUrl(""); setContactName(""); setContactPhone(""); setContactEmail(""); setWashModelId(""); setProvinceId(""); setDistrictId(""); setWardId(""); setPartnerId(""); setBrandId("");
        setNotice({ message: "Đã tạo địa điểm." });
      },
      onError: (error) => setNotice({ message: `Không thể tạo địa điểm. ${errorText(error)}`, error: true }),
    });
  };

  const saveAssignment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || editName.trim().length < 2) {
      setNotice({ message: "Tên địa điểm phải có ít nhất 2 ký tự.", error: true });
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
    if (admin && editStatus !== editing.status && editStatusReason.trim().length < 3) {
      setNotice({ message: "Hãy nhập lý do thay đổi trạng thái địa điểm.", error: true });
      return;
    }
    update.mutate({ id: editing.id, data: {
      locationName: editName.trim(),
      address: editAddress.trim(),
      googleMapsUrl: editGoogleMapsUrl.trim(),
      contactName: editContactName.trim(),
      contactPhone: editContactPhone.trim(),
      contactEmail: editContactEmail.trim(),
      provinceId: editProvinceId || null,
      districtId: editDistrictId || null,
      wardId: editWardId || null,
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
    setEditAddress(location.address);
    setEditGoogleMapsUrl(location.googleMapsUrl);
    setEditContactName(location.contactName);
    setEditContactPhone(location.contactPhone);
    setEditContactEmail(location.contactEmail);
    setEditProvinceId(location.provinceId ?? "");
    setEditDistrictId(location.districtId ?? "");
    setEditWardId(location.wardId ?? "");
    setEditPartnerId(location.partnerId ?? "");
    setEditBrandId(location.brandId ?? "");
    setEditStatus(location.status);
    setEditStatusReason("");
  };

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
      {admin && <ActionButton onClick={() => { setNotice({ message: "" }); setCreateOpen(true); }} testId="button-create-location"><Plus className="h-4 w-4" />Thêm địa điểm</ActionButton>}
    </>} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {admin && statusView && <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {statusCounts.map(({ status, count }) => <button key={status} type="button" onClick={() => updateStatusFilter(statusFilter === status ? "" : status)} aria-pressed={statusFilter === status} className={`rounded-xl border px-3 py-3 text-left transition sm:px-4 ${statusFilter === status ? "border-[#74aaa0] bg-[#edf7f1] shadow-sm" : "border-[#dce7e2] bg-white hover:border-[#bad3ca] hover:bg-[#f7fbf8]"}`} data-testid={`button-location-status-${status}`}>
        <span className="block text-[9px] font-bold uppercase tracking-[.08em] text-[#7a8d86]">{status === "unassigned" ? "Chưa phân công" : status === "active" ? "Đang hoạt động" : status === "suspended" ? "Tạm ngưng" : "Bảo trì"}</span><span className="mt-1 block font-mono text-xl font-semibold tabular-nums text-[#28494a]">{count}</span>
      </button>)}
    </div>}
    {!admin && !partner ? <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền xem địa điểm"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Địa điểm chỉ hiển thị với Quản trị viên cấp cao và đối tác được phân công.</p></Panel> : (
        <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="font-semibold text-[#2c4547]">{statusView ? "Danh sách theo trạng thái" : "Danh mục địa điểm"}</h2><p className="mt-1 text-xs text-[#82918f]">{locations.length} bản ghi trong phạm vi hiện tại</p></div><div className="flex w-full flex-col gap-2 sm:max-w-xl sm:flex-row">{statusView && <select value={statusFilter} onChange={(event) => updateStatusFilter(event.target.value)} className={textInputClass()} aria-label="Lọc trạng thái địa điểm" data-testid="select-location-status-filter"><option value="">Mọi trạng thái</option>{locationStatuses.map((status) => <option key={status} value={status}>{status === "unassigned" ? "Chưa phân công" : status === "active" ? "Đang hoạt động" : status === "suspended" ? "Tạm ngưng" : "Bảo trì"}</option>)}</select>}<label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm địa điểm" aria-label="Tìm địa điểm" data-testid="input-search-locations" /></label></div></div>
        {locationsQuery.isLoading ? <QueryState loading onRetry={() => void locationsQuery.refetch()} /> : locationsQuery.isError ? <QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} /> : locations.length ? <div className="overflow-x-auto"><table className="w-full min-w-[1180px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Địa điểm</th><th className="px-5 py-3 font-bold">Đối tác</th><th className="px-5 py-3 font-bold">Thương hiệu</th><th className="px-5 py-3 font-bold">Địa chỉ / bản đồ</th><th className="px-5 py-3 font-bold">Tỉnh / thành</th><th className="px-5 py-3 font-bold">Khu vực</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3 font-bold">Mã chi nhánh cũ</th><th className="px-5 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{locations.map((location) => <tr key={location.id} data-testid={`location-row-${location.id}`}><td className="px-5 py-4"><p className="font-semibold text-[#2e4648]">{location.locationName}</p><p className="mt-1 font-mono text-[10px] text-[#839492]">{location.locationCode}</p></td><td className="px-5 py-4 text-sm text-[#526c6b]">{partnerName(location.partnerId)}</td><td className="px-5 py-4 text-sm text-[#526c6b]">{brandName(location.brandId)}</td><td className="max-w-[260px] px-5 py-4 text-xs text-[#718481]"><p className="truncate">{location.address || "Chưa có địa chỉ"}</p>{location.googleMapsUrl && <a href={location.googleMapsUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#478173] hover:underline">Mở Google Maps <Link2 className="h-3 w-3" /></a>}</td><td className="px-5 py-4 text-sm text-[#526c6b]">{provinceName(location.provinceId)}</td><td className="px-5 py-4 text-sm text-[#526c6b]">{regionName(location.provinceId)}</td><td className="px-5 py-4"><StatusTag value={location.status} /></td><td className="px-5 py-4 font-mono text-xs text-[#718481]">{location.legacyBranchId ?? "—"}</td><td className="px-5 py-4 text-right"><div className="flex justify-end gap-1">{partner && <Link href={`/site-360/${location.id}`} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]">Site 360</Link>}<Link href={`/location-setup?locationId=${location.id}`} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]"><Settings2 className="h-3.5 w-3.5" />Cấu hình</Link>{(admin || canEditScopedLocations) && <button type="button" className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]" onClick={() => openEdit(location)} data-testid={`button-edit-assignment-${location.id}`}>{admin ? <Settings2 className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}{admin ? "Phân công" : "Sửa hồ sơ"}</button>}</div></td></tr>)}</tbody></table></div> : <QueryState loading={false} onRetry={() => void locationsQuery.refetch()} empty emptyTitle={search || statusFilter ? "Không tìm thấy địa điểm phù hợp" : "Chưa có địa điểm trong phạm vi này"} />}
      </Panel>
    )}
    {createOpen && <Dialog title="Tạo địa điểm" onClose={() => setCreateOpen(false)}><form noValidate onSubmit={submitCreate} className="space-y-4">
      <p className="text-sm leading-6 text-[#718381]">Thêm hồ sơ địa điểm vào mạng lưới và chọn tỉnh/thành để tổng hợp theo khu vực.</p>
      <FormField label="Tên địa điểm"><input required minLength={2} maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className={textInputClass()} placeholder="Tên cơ sở" data-testid="input-location-name" /></FormField>
      <FormField label="Mã địa điểm"><input required minLength={2} maxLength={50} value={code} onChange={(event) => setCode(event.target.value)} className={`${textInputClass()} font-mono uppercase`} placeholder="MA-DIA-DIEM" data-testid="input-location-code" /></FormField>
      <FormField label="Địa chỉ"><input maxLength={500} value={address} onChange={(event) => setAddress(event.target.value)} className={textInputClass()} placeholder="Đường, quận/huyện, tỉnh/thành phố" data-testid="input-location-address" /></FormField>
      <FormField label="Liên kết vị trí Google Maps" hint="Dán liên kết chia sẻ vị trí từ Google Maps."><input type="url" required maxLength={2000} value={googleMapsUrl} onChange={(event) => setGoogleMapsUrl(event.target.value)} className={textInputClass()} placeholder="https://maps.google.com/..." data-testid="input-location-google-maps-url" /></FormField>
      <FormField label="Wash Model chuẩn"><select required value={washModelId} onChange={(event) => setWashModelId(event.target.value)} className={textInputClass()} data-testid="select-location-wash-model"><option value="">Chọn Wash Model</option>{(washModelsQuery.data ?? []).filter((model) => model.status === "active" && model.platformModelCode).map((model) => <option key={model.id} value={model.id}>{model.modelName} · {model.modelCode} ({model.platformModelCode === "SELF_WASH" ? "Tự phục vụ" : "Tự động"})</option>)}</select></FormField>
      <div className="grid gap-3 sm:grid-cols-2"><FormField label="Người liên hệ"><input maxLength={200} value={contactName} onChange={(event) => setContactName(event.target.value)} className={textInputClass()} data-testid="input-location-contact-name" /></FormField><FormField label="Điện thoại liên hệ"><input type="tel" maxLength={40} value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} className={textInputClass()} data-testid="input-location-contact-phone" /></FormField></div>
      <FormField label="Email liên hệ"><input type="email" maxLength={320} value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} className={textInputClass()} data-testid="input-location-contact-email" /></FormField>
      <FormField label="Tỉnh / thành phố"><select value={provinceId} onChange={(event) => { setProvinceId(event.target.value); setDistrictId(""); setWardId(""); }} className={textInputClass()} data-testid="select-location-province"><option value="">Chưa xác định</option>{activeProvinces.map((province) => <option key={province.id} value={province.id}>{province.provinceName} · {regionsQuery.data?.find((item) => item.id === province.regionId)?.regionName ?? "Khu vực"}</option>)}</select></FormField>
      {provinceId && <FormField label="Quận / huyện"><select value={districtId} onChange={(event) => { setDistrictId(event.target.value); setWardId(""); }} className={textInputClass()} disabled={districtsQuery.isLoading || districtsQuery.isError} data-testid="select-location-district"><option value="">Chưa chọn</option>{(districtsQuery.data ?? []).map((district) => <option key={district.id} value={district.id}>{district.districtName}</option>)}</select></FormField>}
      {districtId && <FormField label="Phường / xã"><select value={wardId} onChange={(event) => setWardId(event.target.value)} className={textInputClass()} disabled={wardsQuery.isLoading || wardsQuery.isError} data-testid="select-location-ward"><option value="">Chưa chọn</option>{(wardsQuery.data ?? []).map((ward) => <option key={ward.id} value={ward.id}>{ward.wardName}</option>)}</select></FormField>}
      {districtsQuery.isError && provinceId && <Feedback message="Không thể tải quận/huyện của tỉnh đã chọn." error />}
      {wardsQuery.isError && districtId && <Feedback message="Không thể tải phường/xã của quận/huyện đã chọn." error />}
      <FormField label="Phân công đối tác" hint="Không bắt buộc. Có thể phân công địa điểm sau."><select value={partnerId} onChange={(event) => setPartnerId(event.target.value)} className={textInputClass()} data-testid="select-location-partner"><option value="">Để trống, chưa phân công</option>{(partnersQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.partnerName} · {item.partnerCode}</option>)}</select></FormField>
      <FormField label="Gắn thương hiệu"><select value={brandId} onChange={(event) => setBrandId(event.target.value)} className={textInputClass()} data-testid="select-location-brand"><option value="">Chưa gắn thương hiệu</option>{(brandsQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.brandName} · {item.brandCode}</option>)}</select></FormField>
      {partnersQuery.isError && <Feedback message="Không thể tải danh sách đối tác. Hãy thử lại trước khi phân công." error />}
      {brandsQuery.isError && <Feedback message="Không thể tải danh sách thương hiệu. Hãy thử lại trước khi gắn thương hiệu." error />}
      {washModelsQuery.isError && <Feedback message="Không thể tải danh mục Wash Model chuẩn." error />}
      {provincesQuery.isError && <Feedback message="Không thể tải danh sách tỉnh/thành. Hãy thử lại trước khi lưu địa điểm." error />}
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setCreateOpen(false)}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending || partnersQuery.isLoading || partnersQuery.isError || provincesQuery.isLoading || provincesQuery.isError || washModelsQuery.isLoading || washModelsQuery.isError || (Boolean(provinceId) && (districtsQuery.isLoading || districtsQuery.isError)) || (Boolean(districtId) && (wardsQuery.isLoading || wardsQuery.isError))} testId="button-submit-location"><SubmitLabel pending={create.isPending}>Tạo địa điểm</SubmitLabel></ActionButton></div>
    </form></Dialog>}
    {editing && <Dialog title={admin ? "Cập nhật hồ sơ và phân công" : "Cập nhật thông tin địa điểm"} onClose={() => setEditing(null)}><form noValidate onSubmit={saveAssignment} className="space-y-4">
      <div className="rounded-lg bg-[#f2f7f5] p-3"><p className="font-semibold text-[#30494a]">{editing.locationName}</p><p className="mt-1 font-mono text-[10px] text-[#82918f]">{editing.locationCode}</p></div>
      <FormField label="Tên địa điểm"><input value={editName} onChange={(event) => setEditName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} data-testid="input-edit-location-name" /></FormField>
      <FormField label="Địa chỉ"><input value={editAddress} onChange={(event) => setEditAddress(event.target.value)} maxLength={500} className={textInputClass()} data-testid="input-edit-location-address" /></FormField>
      <FormField label="Liên kết Google Maps"><input type="url" required maxLength={2000} value={editGoogleMapsUrl} onChange={(event) => setEditGoogleMapsUrl(event.target.value)} className={textInputClass()} data-testid="input-edit-location-google-maps-url" /></FormField>
      <div className="grid gap-3 sm:grid-cols-2"><FormField label="Người liên hệ"><input maxLength={200} value={editContactName} onChange={(event) => setEditContactName(event.target.value)} className={textInputClass()} data-testid="input-edit-location-contact-name" /></FormField><FormField label="Điện thoại liên hệ"><input type="tel" maxLength={40} value={editContactPhone} onChange={(event) => setEditContactPhone(event.target.value)} className={textInputClass()} data-testid="input-edit-location-contact-phone" /></FormField></div>
      <FormField label="Email liên hệ"><input type="email" maxLength={320} value={editContactEmail} onChange={(event) => setEditContactEmail(event.target.value)} className={textInputClass()} data-testid="input-edit-location-contact-email" /></FormField>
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
