import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { ArrowUpRight, Building2, Check, ChevronRight, Clock3, FileUp, MapPinned, Plus, Search, ShieldCheck, UsersRound, X } from "lucide-react";
import { getListLocationsQueryKey, useListLocations, useListPartners } from "@workspace/api-client-react";
import { parseMasterDataCsv } from "@/lib/masterDataCsv";
import { ActionButton, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

type ViewKey = "dashboard" | "provinces" | "territories" | "coverage" | "performance" | "versions";
type Version = { id: string; versionCode: string; versionName: string; status: string; sourceName: string; sourceReference: string; effectiveFrom: string; effectiveTo: string | null; importedAt: string | null };
type Province = { id: string; provinceCode: string; provinceName: string; provinceNameEn: string | null; administrativeType: string; regionName: string | null; status: string; administrativeVersionId: string };
type Territory = { id: string; territoryCode: string; territoryName: string; territoryNameEn: string | null; territoryType: string; parentTerritoryId: string | null; parentName: string | null; managerName: string | null; assignedProvinceNames: string[]; description: string; status: string; effectiveFrom: string; effectiveTo: string | null };
type TerritoryUser = { id: string; displayName: string; email: string };
type TerritoryAssignment = { id: string; userId: string; displayName: string; email: string; assignmentRole: string; effectiveFrom: string; effectiveTo: string | null; isPrimary: boolean; status: string };
type TerritoryProvinceAssignment = { id: string; provinceId: string; provinceCode: string; provinceName: string; effectiveFrom: string; effectiveTo: string | null };
type Coverage = { id: string; partnerId: string; partnerName: string; territoryId: string | null; territoryName: string | null; provinceId: string | null; provinceName: string | null; coverageType: string; approvalStatus: string; effectiveFrom: string; effectiveTo: string | null; notes: string };
type SiteAddress = { id: string; siteId: string; siteName: string; partnerName: string | null; provinceId: string; provinceName: string; wardId: string | null; addressLine: string; googleMapsUrl: string | null; latitude: string | null; longitude: string | null; effectiveFrom: string; effectiveTo: string | null; isPrimary: boolean };
type DashboardData = { version: Version | null; totals: { provinces: number; partnersWithApprovedCoverage: number; sitesWithVersionedAddress: number; activeSitesWithVersionedAddress: number; wards: number } | null; note: string };
type GeographyImportPayload = {
  provinces: Array<Record<string, unknown> & { provinceCode: string; provinceName: string; administrativeType: string; effectiveFrom: string }>;
  wards: Array<Record<string, unknown> & { provinceCode: string; wardCode: string; wardName: string; administrativeType: string; effectiveFrom: string }>;
};

const views: { id: ViewKey; label: string }[] = [
  { id: "dashboard", label: "Tổng quan" },
  { id: "provinces", label: "Tỉnh / thành" },
  { id: "territories", label: "Territory nội bộ" },
  { id: "coverage", label: "Partner & Site Coverage" },
  { id: "performance", label: "Hiệu suất địa bàn" },
  { id: "versions", label: "Phiên bản & import" },
];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    ...init,
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : `Không thể tải dữ liệu (${response.status}).`);
  return result as T;
}

function asDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(date);
}

export function NetworkTerritoryPage() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const params = new URLSearchParams(search);
  const currentView = (views.some((view) => view.id === params.get("view")) ? params.get("view") : "dashboard") as ViewKey;
  const [selectedProvinceId, setSelectedProvinceId] = useState("");
  const [provinceSearch, setProvinceSearch] = useState("");
  const [showCreateTerritory, setShowCreateTerritory] = useState(false);
  const [showCreateCoverage, setShowCreateCoverage] = useState(false);
  const [showCreateSiteAddress, setShowCreateSiteAddress] = useState(false);
  const [showCreateVersion, setShowCreateVersion] = useState(false);
  const [assignTerritoryId, setAssignTerritoryId] = useState("");
  const [territoryForm, setTerritoryForm] = useState({ territoryCode: "", territoryName: "", territoryType: "region", parentTerritoryId: "", description: "", effectiveFrom: asDate() });
  const [coverageForm, setCoverageForm] = useState({ partnerId: "", scope: "province", provinceId: "", territoryId: "", coverageType: "both", effectiveFrom: asDate(), notes: "" });
  const [siteAddressForm, setSiteAddressForm] = useState({ siteId: "", provinceId: "", wardId: "", addressLine: "", postalCode: "", latitude: "", longitude: "", googleMapsUrl: "", effectiveFrom: asDate() });
  const [territoryUserForm, setTerritoryUserForm] = useState({ userId: "", assignmentRole: "territory_manager", effectiveFrom: asDate(), effectiveTo: "", isPrimary: true });
  const [territoryProvinceForm, setTerritoryProvinceForm] = useState({ provinceIds: [] as string[], effectiveFrom: asDate(), effectiveTo: "" });
  const [versionForm, setVersionForm] = useState({ versionCode: "", versionName: "", sourceName: "", sourceReference: "", effectiveFrom: asDate() });
  const [provinceCsv, setProvinceCsv] = useState<File | null>(null);
  const [wardCsv, setWardCsv] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<GeographyImportPayload | null>(null);
  const [importVersionId, setImportVersionId] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const { notice, setNotice } = useNotice();
  const partnersQuery = useListPartners();
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: currentView === "coverage" } });

  const dashboardQuery = useQuery({ queryKey: ["network-territory-dashboard"], queryFn: () => api<DashboardData>("/api/v1/admin/geography/dashboard"), enabled: currentView === "dashboard" });
  const provincesQuery = useQuery({ queryKey: ["administrative-provinces"], queryFn: () => api<{ version: Version | null; items: Province[] }>("/api/v1/admin/geography/provinces"), enabled: ["dashboard", "provinces", "coverage", "performance"].includes(currentView) });
  const versionsQuery = useQuery({ queryKey: ["administrative-versions"], queryFn: () => api<Version[]>("/api/v1/admin/geography/versions"), enabled: currentView === "versions" });
  const territoriesQuery = useQuery({ queryKey: ["network-territories"], queryFn: () => api<Territory[]>("/api/v1/admin/territories"), enabled: ["territories", "coverage", "performance"].includes(currentView) });
  const territoryUsersQuery = useQuery({ queryKey: ["territory-users"], queryFn: () => api<TerritoryUser[]>("/api/v1/admin/territory-users"), enabled: currentView === "territories" || Boolean(assignTerritoryId) });
  const territoryAssignmentsQuery = useQuery({
    queryKey: ["territory-user-assignments", assignTerritoryId],
    queryFn: () => api<TerritoryAssignment[]>(`/api/v1/admin/territories/${assignTerritoryId}/users`),
    enabled: Boolean(assignTerritoryId),
  });
  const territoryProvinceAssignmentsQuery = useQuery({
    queryKey: ["territory-province-assignments", assignTerritoryId],
    queryFn: () => api<TerritoryProvinceAssignment[]>(`/api/v1/admin/territories/${assignTerritoryId}/provinces`),
    enabled: Boolean(assignTerritoryId),
  });
  const coverageQuery = useQuery({ queryKey: ["partner-coverage"], queryFn: () => api<Coverage[]>("/api/v1/admin/partner-coverage"), enabled: ["coverage", "performance", "provinces"].includes(currentView) });
  const siteAddressesQuery = useQuery({ queryKey: ["versioned-site-addresses"], queryFn: () => api<SiteAddress[]>("/api/v1/admin/site-addresses"), enabled: ["provinces", "performance", "coverage"].includes(currentView) });
  const siteAddressWardsQuery = useQuery({
    queryKey: ["administrative-wards-for-site-address", siteAddressForm.provinceId],
    queryFn: () => api<{ items: Array<{ id: string; wardCode: string; wardName: string }> }>(`/api/v1/admin/geography/provinces/${siteAddressForm.provinceId}/wards`),
    enabled: Boolean(siteAddressForm.provinceId) && showCreateSiteAddress,
  });
  const wardQuery = useQuery({
    queryKey: ["administrative-wards", selectedProvinceId],
    queryFn: () => api<{ province: Province; items: Array<{ id: string; wardCode: string; wardName: string; administrativeType: string; status: string }> }>(`/api/v1/admin/geography/provinces/${selectedProvinceId}/wards`),
    enabled: Boolean(selectedProvinceId) && currentView === "provinces",
  });

  const provinces = provincesQuery.data?.items ?? [];
  const filteredProvinces = useMemo(() => {
    const query = provinceSearch.trim().toLocaleLowerCase("vi");
    return provinces.filter((province) => !query || `${province.provinceCode} ${province.provinceName} ${province.provinceNameEn ?? ""} ${province.regionName ?? ""}`.toLocaleLowerCase("vi").includes(query));
  }, [provinces, provinceSearch]);
  const selectedProvince = provinces.find((province) => province.id === selectedProvinceId);
  const go = (view: ViewKey) => setLocation(`/network-territory?view=${view}`);
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["network-territory-dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["administrative-provinces"] }),
      queryClient.invalidateQueries({ queryKey: ["administrative-versions"] }),
      queryClient.invalidateQueries({ queryKey: ["network-territories"] }),
      queryClient.invalidateQueries({ queryKey: ["territory-users"] }),
      queryClient.invalidateQueries({ queryKey: ["territory-user-assignments"] }),
      queryClient.invalidateQueries({ queryKey: ["territory-province-assignments"] }),
      queryClient.invalidateQueries({ queryKey: ["partner-coverage"] }),
      queryClient.invalidateQueries({ queryKey: ["versioned-site-addresses"] }),
    ]);
  };
  const submit = async (event: FormEvent, action: () => Promise<unknown>, successMessage: string, close: () => void) => {
    event.preventDefault();
    setIsSaving(true);
    try {
      await action();
      await refresh();
      close();
      setNotice({ message: successMessage });
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "Không thể lưu dữ liệu.", error: true });
    } finally {
      setIsSaving(false);
    }
  };

  const createVersion = (event: FormEvent) => submit(event, async () => {
    const version = await api<Version>("/api/v1/admin/geography/versions", { method: "POST", body: JSON.stringify(versionForm) });
    setImportVersionId(version.id);
  }, "Đã tạo phiên bản địa giới ở trạng thái Nháp. Chọn phiên bản để import dữ liệu nguồn.", () => setShowCreateVersion(false));
  const createTerritory = (event: FormEvent) => submit(event, () => api("/api/v1/admin/territories", {
    method: "POST",
    body: JSON.stringify({ ...territoryForm, parentTerritoryId: territoryForm.parentTerritoryId || null }),
  }), "Đã tạo Territory. Phạm vi tỉnh/thành và người phụ trách có thể được phân công tiếp.", () => setShowCreateTerritory(false));
  const assignTerritoryUser = (event: FormEvent) => {
    if (!assignTerritoryId) return;
    return submit(event, () => api(`/api/v1/admin/territories/${assignTerritoryId}/users`, {
      method: "POST",
      body: JSON.stringify({ ...territoryUserForm, effectiveTo: territoryUserForm.effectiveTo || null }),
    }), "Đã lưu phân công và thời hạn cho người dùng Territory.", () => setAssignTerritoryId(""));
  };
  const assignTerritoryProvinces = (event: FormEvent) => {
    if (!assignTerritoryId) return;
    return submit(event, () => api(`/api/v1/admin/territories/${assignTerritoryId}/provinces`, {
      method: "POST",
      body: JSON.stringify({ ...territoryProvinceForm, effectiveTo: territoryProvinceForm.effectiveTo || null }),
    }), "Đã lưu các tỉnh/thành được gán cho Territory.", () => setTerritoryProvinceForm({ provinceIds: [], effectiveFrom: asDate(), effectiveTo: "" }));
  };
  const createCoverage = (event: FormEvent) => submit(event, () => api("/api/v1/admin/partner-coverage", {
    method: "POST",
    body: JSON.stringify({
      partnerId: coverageForm.partnerId,
      territoryId: coverageForm.scope === "territory" ? coverageForm.territoryId : null,
      provinceId: coverageForm.scope === "province" ? coverageForm.provinceId : null,
      coverageType: coverageForm.coverageType,
      approvalStatus: "pending",
      effectiveFrom: coverageForm.effectiveFrom,
      notes: coverageForm.notes,
    }),
  }), "Đã gửi Partner Coverage vào hàng chờ phê duyệt.", () => setShowCreateCoverage(false));
  const createSiteAddress = (event: FormEvent) => submit(event, () => api("/api/v1/admin/site-addresses", {
    method: "POST",
    body: JSON.stringify({
      ...siteAddressForm,
      wardId: siteAddressForm.wardId || null,
      postalCode: siteAddressForm.postalCode || null,
      latitude: siteAddressForm.latitude ? Number(siteAddressForm.latitude) : null,
      longitude: siteAddressForm.longitude ? Number(siteAddressForm.longitude) : null,
      googleMapsUrl: siteAddressForm.googleMapsUrl || null,
    }),
  }), "Đã lưu địa chỉ Site theo phiên bản địa giới và giữ lịch sử địa chỉ trước.", () => setShowCreateSiteAddress(false));

  const previewCsv = async (event: FormEvent) => {
    event.preventDefault();
    if (!provinceCsv || !wardCsv || !importVersionId) {
      setNotice({ message: "Chọn phiên bản Nháp và cả hai tệp CSV chính thức trước khi nhập.", error: true });
      return;
    }
    setIsSaving(true);
    try {
      const provinceRows = parseMasterDataCsv(await provinceCsv.text(), ["provinceCode", "provinceName", "administrativeType", "effectiveFrom"], 1000);
      const wardRows = parseMasterDataCsv(await wardCsv.text(), ["provinceCode", "wardCode", "wardName", "administrativeType", "effectiveFrom"], 100_000);
      const toNumber = (value: string) => value ? Number(value) : null;
      const provincesPayload = provinceRows.map(({ values }) => ({
        provinceCode: values.provinceCode,
        provinceName: values.provinceName,
        provinceNameEn: values.provinceNameEn || null,
        administrativeType: values.administrativeType.toLowerCase(),
        regionCode: values.regionCode || null,
        regionName: values.regionName || null,
        centerLatitude: toNumber(values.centerLatitude),
        centerLongitude: toNumber(values.centerLongitude),
        effectiveFrom: values.effectiveFrom,
        effectiveTo: values.effectiveTo || null,
      }));
      const wardsPayload = wardRows.map(({ values }) => ({
        provinceCode: values.provinceCode,
        wardCode: values.wardCode,
        wardName: values.wardName,
        wardNameEn: values.wardNameEn || null,
        administrativeType: values.administrativeType.toLowerCase(),
        centerLatitude: toNumber(values.centerLatitude),
        centerLongitude: toNumber(values.centerLongitude),
        effectiveFrom: values.effectiveFrom,
        effectiveTo: values.effectiveTo || null,
      }));
      const provinceCodes = new Set(provincesPayload.map((province) => province.provinceCode));
      const duplicateProvince = provincesPayload.find((province, index) => provincesPayload.findIndex((item) => item.provinceCode === province.provinceCode) !== index);
      const duplicateWard = wardsPayload.find((ward, index) => wardsPayload.findIndex((item) => item.wardCode === ward.wardCode) !== index);
      const missingParent = wardsPayload.find((ward) => !provinceCodes.has(ward.provinceCode));
      if (duplicateProvince || duplicateWard || missingParent) {
        throw new Error(duplicateProvince ? `Mã tỉnh/thành bị trùng: ${duplicateProvince.provinceCode}` : duplicateWard ? `Mã phường/xã bị trùng: ${duplicateWard.wardCode}` : `Không tìm thấy tỉnh/thành "${missingParent?.provinceCode}" của phường/xã "${missingParent?.wardName}".`);
      }
      setImportPreview({ provinces: provincesPayload, wards: wardsPayload });
      setNotice({ message: `Xem trước: ${provincesPayload.length} tỉnh/thành, ${wardsPayload.length} phường/xã. Chưa ghi dữ liệu vào database.` });
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "Không thể đọc dữ liệu CSV.", error: true });
    } finally {
      setIsSaving(false);
    }
  };
  const confirmImport = async () => {
    if (!importPreview || !importVersionId) return;
    setIsSaving(true);
    try {
      const result = await api<{ provinceCount: number; wardCount: number }>(`/api/v1/admin/geography/versions/${importVersionId}/import`, {
        method: "POST",
        body: JSON.stringify(importPreview),
      });
      await refresh();
      setProvinceCsv(null);
      setWardCsv(null);
      setImportPreview(null);
      setNotice({ message: `Đã nhập ${result.provinceCount} tỉnh/thành và ${result.wardCount} phường/xã vào bản Nháp. Chưa tự kích hoạt.` });
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "Import chưa hoàn tất.", error: true });
    } finally {
      setIsSaving(false);
    }
  };

  const approveCoverage = async (id: string, decision: "approve" | "reject") => {
    try {
      await api(`/api/v1/admin/partner-coverage/${id}/${decision}`, { method: "POST", body: JSON.stringify({}) });
      await refresh();
      setNotice({ message: decision === "approve" ? "Đã phê duyệt phạm vi Partner." : "Đã từ chối phạm vi Partner." });
    } catch (error) { setNotice({ message: error instanceof Error ? error.message : "Không thể cập nhật trạng thái.", error: true }); }
  };
  const publishVersion = async (id: string) => {
    try {
      await api(`/api/v1/admin/geography/versions/${id}/publish`, { method: "POST", body: JSON.stringify({}) });
      await refresh();
      setNotice({ message: "Đã kích hoạt phiên bản mới và lưu phiên bản cũ vào lịch sử." });
    } catch (error) { setNotice({ message: error instanceof Error ? error.message : "Không thể kích hoạt phiên bản.", error: true }); }
  };

  const heading = {
    dashboard: ["Province & Territory Management", "Tổng quan địa bàn"],
    provinces: ["Administrative Geography", "Tỉnh / thành & Province 360"],
    territories: ["Internal Territory", "Quản lý Territory"],
    coverage: ["Partner Coverage", "Phạm vi Partner & Site"],
    performance: ["Network Performance", "Hiệu suất theo địa bàn"],
    versions: ["Official Source Data", "Phiên bản & import địa giới"],
  }[currentView];

  return (
    <Module>
      <PageHeading
        eyebrow={heading[0]}
        title={heading[1]}
        description="Tách riêng địa giới hành chính chính thức, Territory quản lý nội bộ và phạm vi phát triển/vận hành của Partner."
        action={currentView === "territories" ? <ActionButton onClick={() => setShowCreateTerritory(true)}><Plus className="h-4 w-4" />Tạo Territory</ActionButton>
          : currentView === "coverage" ? <ActionButton onClick={() => setShowCreateCoverage(true)}><Plus className="h-4 w-4" />Gán phạm vi</ActionButton>
            : currentView === "versions" ? <ActionButton onClick={() => setShowCreateVersion(true)}><Plus className="h-4 w-4" />Tạo phiên bản</ActionButton> : undefined}
      />
      <nav className="mb-4 flex gap-1 overflow-x-auto rounded-xl border border-[#dce7e4] bg-white p-1.5" aria-label="Province and Territory modules">
        {views.map((view) => <button key={view.id} type="button" onClick={() => go(view.id)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition ${currentView === view.id ? "bg-[#176c70] text-white shadow-sm" : "text-[#607674] hover:bg-[#eef5f2]"}`}>{view.label}</button>)}
      </nav>
      {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}

      {currentView === "dashboard" && <DashboardView query={dashboardQuery} go={go} />}
      {currentView === "provinces" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(360px,.8fr)]">
          <Panel className="overflow-hidden">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e4ece9] px-4 py-3">
              <div><p className="text-sm font-semibold text-[#294548]">Danh mục tỉnh / thành</p><p className="mt-1 text-[11px] text-[#7b8e8c]">{provincesQuery.data?.version?.versionName ?? "Chưa có phiên bản được kích hoạt"}</p></div>
              <label className="relative block w-full max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input className={`${textInputClass()} pl-9`} value={provinceSearch} onChange={(event) => setProvinceSearch(event.target.value)} placeholder="Tìm mã, tên hoặc vùng" aria-label="Tìm tỉnh thành" /></label>
            </div>
            {provincesQuery.isLoading ? <QueryState loading onRetry={() => void provincesQuery.refetch()} /> : provincesQuery.isError ? <QueryState loading={false} error={provincesQuery.error} onRetry={() => void provincesQuery.refetch()} /> : filteredProvinces.length ? (
              <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead className="bg-[#f2f7f5] text-[10px] uppercase tracking-wide text-[#728481]"><tr><th className="px-4 py-3">Mã / Tỉnh thành</th><th className="px-4 py-3">Loại</th><th className="px-4 py-3">Vùng</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{filteredProvinces.map((province) => <tr key={province.id} className={province.id === selectedProvinceId ? "bg-[#f3faf7]" : ""}><td className="px-4 py-3"><span className="font-mono text-[10px] text-[#68807d]">{province.provinceCode}</span><p className="mt-1 font-semibold text-[#304649]">{province.provinceName}</p>{province.provinceNameEn && <p className="text-[10px] text-[#879592]">{province.provinceNameEn}</p>}</td><td className="px-4 py-3">{province.administrativeType}</td><td className="px-4 py-3">{province.regionName || "—"}</td><td className="px-4 py-3"><StatusTag value={province.status} /></td><td className="px-4 py-3 text-right"><button onClick={() => setSelectedProvinceId(province.id)} className="inline-flex items-center gap-1 rounded-md px-2.5 py-2 font-semibold text-[#267a72] hover:bg-[#eaf4f1]">Province 360 <ChevronRight className="h-3.5 w-3.5" /></button></td></tr>)}</tbody></table></div>
            ) : <QueryState loading={false} empty emptyTitle="Chưa có dữ liệu tỉnh/thành chính thức" onRetry={() => void provincesQuery.refetch()} />}
          </Panel>
          <ProvinceDetail province={selectedProvince} query={wardQuery} coverage={coverageQuery.data ?? []} sites={siteAddressesQuery.data ?? []} loading={coverageQuery.isLoading || siteAddressesQuery.isLoading} />
        </div>
      )}
      {currentView === "territories" && <TerritoriesView query={territoriesQuery} provinces={provinces} isSaving={isSaving} onCreate={() => setShowCreateTerritory(true)} onAssignUser={setAssignTerritoryId} />}
      {currentView === "coverage" && <CoverageView query={coverageQuery} addressesQuery={siteAddressesQuery} isLoadingPartners={partnersQuery.isLoading} partners={partnersQuery.data ?? []} provinces={provinces} territories={territoriesQuery.data ?? []} onCreate={() => setShowCreateCoverage(true)} onCreateAddress={() => setShowCreateSiteAddress(true)} onDecision={approveCoverage} />}
      {currentView === "performance" && <PerformanceView provinces={provinces} addresses={siteAddressesQuery.data ?? []} coverage={coverageQuery.data ?? []} territories={territoriesQuery.data ?? []} loading={provincesQuery.isLoading || siteAddressesQuery.isLoading || coverageQuery.isLoading} />}
      {currentView === "versions" && <VersionsView query={versionsQuery} provinceCsv={provinceCsv} wardCsv={wardCsv} setProvinceCsv={setProvinceCsv} setWardCsv={setWardCsv} importVersionId={importVersionId} setImportVersionId={setImportVersionId} importPreview={importPreview} onPreview={previewCsv} onConfirmImport={confirmImport} isSaving={isSaving} onPublish={publishVersion} />}

      {showCreateTerritory && <Modal title="Tạo Territory nội bộ" onClose={() => setShowCreateTerritory(false)}><form onSubmit={createTerritory} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2"><FormField label="Mã Territory"><input required value={territoryForm.territoryCode} onChange={(event) => setTerritoryForm({ ...territoryForm, territoryCode: event.target.value.toUpperCase() })} className={`${textInputClass()} font-mono`} placeholder="REGION-SOUTH" /></FormField><FormField label="Tên Territory"><input required value={territoryForm.territoryName} onChange={(event) => setTerritoryForm({ ...territoryForm, territoryName: event.target.value })} className={textInputClass()} /></FormField></div>
        <div className="grid gap-3 sm:grid-cols-2"><FormField label="Loại"><select className={textInputClass()} value={territoryForm.territoryType} onChange={(event) => setTerritoryForm({ ...territoryForm, territoryType: event.target.value })}><option value="national">Toàn quốc</option><option value="region">Vùng</option><option value="province">Tỉnh / thành</option><option value="custom">Tùy chỉnh</option></select></FormField><FormField label="Ngày hiệu lực"><input type="date" required className={textInputClass()} value={territoryForm.effectiveFrom} onChange={(event) => setTerritoryForm({ ...territoryForm, effectiveFrom: event.target.value })} /></FormField></div>
        <FormField label="Territory cha"><select className={textInputClass()} value={territoryForm.parentTerritoryId} onChange={(event) => setTerritoryForm({ ...territoryForm, parentTerritoryId: event.target.value })}><option value="">Không có</option>{(territoriesQuery.data ?? []).map((territory) => <option key={territory.id} value={territory.id}>{territory.territoryName} · {territory.territoryCode}</option>)}</select></FormField>
        <FormField label="Mô tả"><textarea className={textInputClass()} rows={3} value={territoryForm.description} onChange={(event) => setTerritoryForm({ ...territoryForm, description: event.target.value })} /></FormField>
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" type="button" onClick={() => setShowCreateTerritory(false)}>Đóng</ActionButton><ActionButton type="submit" disabled={isSaving}>{isSaving ? "Đang lưu…" : "Tạo bản Nháp"}</ActionButton></div>
      </form></Modal>}
      {assignTerritoryId && <Modal title={`Phân công người dùng · ${(territoriesQuery.data ?? []).find((item) => item.id === assignTerritoryId)?.territoryName ?? "Territory"}`} onClose={() => setAssignTerritoryId("")}>
        <form onSubmit={assignTerritoryUser} className="space-y-3">
          <FormField label="Người dùng đang hoạt động"><select required className={textInputClass()} value={territoryUserForm.userId} onChange={(event) => setTerritoryUserForm({ ...territoryUserForm, userId: event.target.value })}><option value="">Chọn tài khoản</option>{(territoryUsersQuery.data ?? []).map((user) => <option key={user.id} value={user.id}>{user.displayName || user.email} · {user.email}</option>)}</select></FormField>
          <div className="grid gap-3 sm:grid-cols-2"><FormField label="Vai trò"><select className={textInputClass()} value={territoryUserForm.assignmentRole} onChange={(event) => setTerritoryUserForm({ ...territoryUserForm, assignmentRole: event.target.value })}><option value="territory_manager">Quản lý Territory</option><option value="supervisor">Giám sát</option><option value="viewer">Chỉ xem</option></select></FormField><FormField label="Bắt đầu"><input type="date" required className={textInputClass()} value={territoryUserForm.effectiveFrom} onChange={(event) => setTerritoryUserForm({ ...territoryUserForm, effectiveFrom: event.target.value })} /></FormField></div>
          <div className="grid gap-3 sm:grid-cols-2"><FormField label="Kết thúc (tùy chọn)"><input type="date" className={textInputClass()} value={territoryUserForm.effectiveTo} onChange={(event) => setTerritoryUserForm({ ...territoryUserForm, effectiveTo: event.target.value })} /></FormField><label className="flex items-center gap-2 self-end rounded-lg border border-[#e1eae7] p-3 text-xs text-[#48615f]"><input type="checkbox" checked={territoryUserForm.isPrimary} onChange={(event) => setTerritoryUserForm({ ...territoryUserForm, isPrimary: event.target.checked })} />Người phụ trách chính</label></div>
          <div className="flex justify-end gap-2"><ActionButton type="submit" disabled={isSaving || territoryUsersQuery.isLoading || !territoryUsersQuery.data?.length}>{isSaving ? "Đang lưu…" : "Lưu phân công"}</ActionButton></div>
        </form>
        <div className="mt-5 border-t border-[#e4ece9] pt-4"><h3 className="mb-2 text-xs font-semibold text-[#294548]">Lịch sử phân công</h3>{territoryAssignmentsQuery.isLoading ? <QueryState loading onRetry={() => void territoryAssignmentsQuery.refetch()} /> : territoryAssignmentsQuery.isError ? <QueryState loading={false} error={territoryAssignmentsQuery.error} onRetry={() => void territoryAssignmentsQuery.refetch()} /> : territoryAssignmentsQuery.data?.length ? <div className="space-y-2">{territoryAssignmentsQuery.data.map((assignment) => <div key={assignment.id} className="flex items-center justify-between gap-2 rounded-lg border border-[#e8efec] p-3"><div><p className="text-xs font-semibold text-[#304649]">{assignment.displayName || assignment.email}{assignment.isPrimary ? " · Chính" : ""}</p><p className="mt-1 text-[10px] text-[#718481]">{assignment.assignmentRole} · {assignment.effectiveFrom}{assignment.effectiveTo ? ` – ${assignment.effectiveTo}` : " · Hiện hành"}</p></div><StatusTag value={assignment.status} /></div>)}</div> : <EmptyLine text="Territory chưa có lịch sử phân công người dùng." />}</div>
        <div className="mt-5 border-t border-[#e4ece9] pt-4">
          <h3 className="mb-2 text-xs font-semibold text-[#294548]">Gán tỉnh/thành thuộc Territory</h3>
          <form onSubmit={assignTerritoryProvinces} className="space-y-3">
            <FormField label="Tỉnh / thành (chọn nhiều)"><select multiple size={5} className={textInputClass()} value={territoryProvinceForm.provinceIds} onChange={(event) => setTerritoryProvinceForm({ ...territoryProvinceForm, provinceIds: Array.from(event.target.selectedOptions, (option) => option.value) })}>{provinces.map((province) => <option key={province.id} value={province.id}>{province.provinceName}</option>)}</select></FormField>
            <div className="grid gap-3 sm:grid-cols-2"><FormField label="Hiệu lực từ"><input type="date" required className={textInputClass()} value={territoryProvinceForm.effectiveFrom} onChange={(event) => setTerritoryProvinceForm({ ...territoryProvinceForm, effectiveFrom: event.target.value })} /></FormField><FormField label="Hiệu lực đến (tùy chọn)"><input type="date" className={textInputClass()} value={territoryProvinceForm.effectiveTo} onChange={(event) => setTerritoryProvinceForm({ ...territoryProvinceForm, effectiveTo: event.target.value })} /></FormField></div>
            <div className="flex justify-end"><ActionButton type="submit" disabled={isSaving || !territoryProvinceForm.provinceIds.length || !provinces.length}>{isSaving ? "Đang lưu…" : "Gán tỉnh/thành"}</ActionButton></div>
          </form>
          <div className="mt-3">{territoryProvinceAssignmentsQuery.isLoading ? <QueryState loading onRetry={() => void territoryProvinceAssignmentsQuery.refetch()} /> : territoryProvinceAssignmentsQuery.isError ? <QueryState loading={false} error={territoryProvinceAssignmentsQuery.error} onRetry={() => void territoryProvinceAssignmentsQuery.refetch()} /> : territoryProvinceAssignmentsQuery.data?.length ? <div className="flex flex-wrap gap-1.5">{territoryProvinceAssignmentsQuery.data.map((assignment) => <span key={assignment.id} className="rounded-full bg-[#edf5f2] px-2.5 py-1 text-[10px] text-[#42615d]">{assignment.provinceName} · {assignment.effectiveFrom}{assignment.effectiveTo ? `–${assignment.effectiveTo}` : ""}</span>)}</div> : <EmptyLine text="Territory chưa có tỉnh/thành được phân công." />}</div>
        </div>
      </Modal>}
      {showCreateCoverage && <Modal title="Gán phạm vi Partner" onClose={() => setShowCreateCoverage(false)}><form onSubmit={createCoverage} className="space-y-3">
        <FormField label="Đối tác"><select required className={textInputClass()} value={coverageForm.partnerId} onChange={(event) => setCoverageForm({ ...coverageForm, partnerId: event.target.value })}><option value="">Chọn Partner</option>{(partnersQuery.data ?? []).map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName} · {partner.partnerCode}</option>)}</select></FormField>
        <div className="grid gap-3 sm:grid-cols-2"><FormField label="Cấp phạm vi"><select className={textInputClass()} value={coverageForm.scope} onChange={(event) => setCoverageForm({ ...coverageForm, scope: event.target.value })}><option value="province">Tỉnh / thành</option><option value="territory">Territory nội bộ</option></select></FormField><FormField label="Quyền"><select className={textInputClass()} value={coverageForm.coverageType} onChange={(event) => setCoverageForm({ ...coverageForm, coverageType: event.target.value })}><option value="development">Phát triển Site</option><option value="operation">Vận hành</option><option value="both">Cả hai</option></select></FormField></div>
        {coverageForm.scope === "province" ? <FormField label="Tỉnh / thành"><select required className={textInputClass()} value={coverageForm.provinceId} onChange={(event) => setCoverageForm({ ...coverageForm, provinceId: event.target.value })}><option value="">Chọn địa bàn</option>{provinces.map((province) => <option key={province.id} value={province.id}>{province.provinceName}</option>)}</select></FormField> : <FormField label="Territory"><select required className={textInputClass()} value={coverageForm.territoryId} onChange={(event) => setCoverageForm({ ...coverageForm, territoryId: event.target.value })}><option value="">Chọn Territory</option>{(territoriesQuery.data ?? []).map((territory) => <option key={territory.id} value={territory.id}>{territory.territoryName}</option>)}</select></FormField>}
        <div className="grid gap-3 sm:grid-cols-2"><FormField label="Hiệu lực từ"><input type="date" required className={textInputClass()} value={coverageForm.effectiveFrom} onChange={(event) => setCoverageForm({ ...coverageForm, effectiveFrom: event.target.value })} /></FormField><FormField label="Ghi chú"><input className={textInputClass()} value={coverageForm.notes} onChange={(event) => setCoverageForm({ ...coverageForm, notes: event.target.value })} /></FormField></div>
        <p className="rounded-lg bg-[#fff8e8] p-3 text-[11px] leading-5 text-[#806832]">Phạm vi sẽ ở trạng thái Chờ duyệt. Partner chỉ được tạo Site trong phạm vi được phê duyệt.</p>
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" type="button" onClick={() => setShowCreateCoverage(false)}>Đóng</ActionButton><ActionButton type="submit" disabled={isSaving || !partnersQuery.data?.length}>{isSaving ? "Đang lưu…" : "Gửi phê duyệt"}</ActionButton></div>
      </form></Modal>}
      {showCreateVersion && <Modal title="Tạo phiên bản địa giới" onClose={() => setShowCreateVersion(false)}><form onSubmit={createVersion} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2"><FormField label="Mã phiên bản"><input required className={`${textInputClass()} font-mono`} value={versionForm.versionCode} onChange={(event) => setVersionForm({ ...versionForm, versionCode: event.target.value.toUpperCase() })} placeholder="VN-ADMIN-2025-01" /></FormField><FormField label="Tên phiên bản"><input required className={textInputClass()} value={versionForm.versionName} onChange={(event) => setVersionForm({ ...versionForm, versionName: event.target.value })} /></FormField></div>
        <FormField label="Nguồn chính thức"><input required className={textInputClass()} value={versionForm.sourceName} onChange={(event) => setVersionForm({ ...versionForm, sourceName: event.target.value })} placeholder="Tên cơ quan / bộ dữ liệu" /></FormField>
        <FormField label="Văn bản hoặc liên kết nguồn"><input required className={textInputClass()} value={versionForm.sourceReference} onChange={(event) => setVersionForm({ ...versionForm, sourceReference: event.target.value })} placeholder="URL hoặc số hiệu văn bản" /></FormField>
        <FormField label="Ngày hiệu lực"><input type="date" required className={textInputClass()} value={versionForm.effectiveFrom} onChange={(event) => setVersionForm({ ...versionForm, effectiveFrom: event.target.value })} /></FormField>
        <p className="rounded-lg bg-[#eef5f2] p-3 text-[11px] leading-5 text-[#56716e]">Chưa có dữ liệu hành chính chính thức đính kèm. Phiên bản được tạo ở trạng thái Nháp và chỉ kích hoạt sau khi import, kiểm tra và bấm “Kích hoạt”.</p>
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" type="button" onClick={() => setShowCreateVersion(false)}>Đóng</ActionButton><ActionButton type="submit" disabled={isSaving}>{isSaving ? "Đang lưu…" : "Tạo bản Nháp"}</ActionButton></div>
      </form></Modal>}
      {showCreateSiteAddress && <Modal title="Gắn địa chỉ hành chính cho Site" onClose={() => setShowCreateSiteAddress(false)}><form onSubmit={createSiteAddress} className="space-y-3">
        <FormField label="Wash Site hiện có"><select required className={textInputClass()} value={siteAddressForm.siteId} onChange={(event) => setSiteAddressForm({ ...siteAddressForm, siteId: event.target.value })}><option value="">Chọn Site</option>{(locationsQuery.data ?? []).map((site) => <option key={site.id} value={site.id}>{site.locationName} · {site.locationCode}</option>)}</select></FormField>
        <div className="grid gap-3 sm:grid-cols-2"><FormField label="Tỉnh / thành chính thức"><select required className={textInputClass()} value={siteAddressForm.provinceId} onChange={(event) => setSiteAddressForm({ ...siteAddressForm, provinceId: event.target.value, wardId: "" })}><option value="">Chọn tỉnh/thành</option>{provinces.map((province) => <option key={province.id} value={province.id}>{province.provinceName}</option>)}</select></FormField><FormField label="Phường / xã"><select className={textInputClass()} value={siteAddressForm.wardId} disabled={!siteAddressForm.provinceId} onChange={(event) => setSiteAddressForm({ ...siteAddressForm, wardId: event.target.value })}><option value="">Chọn phường/xã (không bắt buộc)</option>{(siteAddressWardsQuery.data?.items ?? []).map((ward) => <option key={ward.id} value={ward.id}>{ward.wardName} · {ward.wardCode}</option>)}</select></FormField></div>
        <FormField label="Địa chỉ chi tiết"><input required minLength={4} maxLength={500} className={textInputClass()} value={siteAddressForm.addressLine} onChange={(event) => setSiteAddressForm({ ...siteAddressForm, addressLine: event.target.value })} /></FormField>
        <div className="grid gap-3 sm:grid-cols-2"><FormField label="Vĩ độ"><input type="number" step="any" min="-90" max="90" className={textInputClass()} value={siteAddressForm.latitude} onChange={(event) => setSiteAddressForm({ ...siteAddressForm, latitude: event.target.value })} /></FormField><FormField label="Kinh độ"><input type="number" step="any" min="-180" max="180" className={textInputClass()} value={siteAddressForm.longitude} onChange={(event) => setSiteAddressForm({ ...siteAddressForm, longitude: event.target.value })} /></FormField></div>
        <FormField label="Google Maps URL"><input type="url" className={textInputClass()} value={siteAddressForm.googleMapsUrl} onChange={(event) => setSiteAddressForm({ ...siteAddressForm, googleMapsUrl: event.target.value })} placeholder="https://maps.google.com/..." /></FormField>
        <div className="grid gap-3 sm:grid-cols-2"><FormField label="Mã bưu chính"><input maxLength={20} className={textInputClass()} value={siteAddressForm.postalCode} onChange={(event) => setSiteAddressForm({ ...siteAddressForm, postalCode: event.target.value })} /></FormField><FormField label="Địa chỉ có hiệu lực từ"><input type="date" required className={textInputClass()} value={siteAddressForm.effectiveFrom} onChange={(event) => setSiteAddressForm({ ...siteAddressForm, effectiveFrom: event.target.value })} /></FormField></div>
        <p className="rounded-lg bg-[#fff8e8] p-3 text-[11px] leading-5 text-[#806832]">Backend kiểm tra tỉnh/phường cùng phiên bản và coverage phát triển đã được duyệt trước khi lưu địa chỉ chính.</p>
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" type="button" onClick={() => setShowCreateSiteAddress(false)}>Đóng</ActionButton><ActionButton type="submit" disabled={isSaving || !locationsQuery.data?.length || !provinces.length}>{isSaving ? "Đang lưu…" : "Lưu địa chỉ Site"}</ActionButton></div>
      </form></Modal>}
    </Module>
  );
}

function DashboardView({ query, go }: { query: { data?: DashboardData; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; go: (view: ViewKey) => void }) {
  const data = query.data;
  return <div className="space-y-4">
    {query.isError ? <Panel><QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} /></Panel> : query.isLoading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0,1,2,3].map((item) => <div key={item} className="h-28 animate-pulse rounded-xl bg-[#e7efec]" />)}</div>
      : data?.totals ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Metric icon={<MapPinned />} label="Tỉnh / thành" value={data.totals.provinces} caption="Phiên bản đang áp dụng" />
        <Metric icon={<UsersRound />} label="Partner có coverage" value={data.totals.partnersWithApprovedCoverage} caption="Coverage đã duyệt" />
        <Metric icon={<Building2 />} label="Site có địa chỉ phiên bản" value={data.totals.sitesWithVersionedAddress} caption="Địa chỉ đang có hiệu lực" />
        <Metric icon={<ShieldCheck />} label="Site hoạt động" value={data.totals.activeSitesWithVersionedAddress} caption="Trong các địa chỉ liên kết" />
        <Metric icon={<MapPinned />} label="Phường / xã" value={data.totals.wards} caption="Dữ liệu thuộc phiên bản active" />
      </div> : <Panel className="p-5"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold text-[#304649]">Chưa có địa giới hành chính chính thức</p><p className="mt-1 text-xs text-[#718481]">{data?.note}</p></div><button type="button" onClick={() => go("versions")} className="inline-flex items-center gap-2 self-start rounded-lg bg-[#176c70] px-3 py-2 text-xs font-semibold text-white">Quản lý phiên bản <ArrowUpRight className="h-3.5 w-3.5" /></button></div></Panel>}
    {data?.version && <Panel className="p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#43827d]">Bộ dữ liệu đang áp dụng</p><h2 className="mt-1 font-semibold text-[#294548]">{data.version.versionName} <span className="font-mono text-xs text-[#738481]">{data.version.versionCode}</span></h2><p className="mt-1 text-xs text-[#718481]">{data.version.sourceName} · Hiệu lực {data.version.effectiveFrom}</p></div><StatusTag value={data.version.status} /></div><p className="mt-3 border-t border-[#edf1ef] pt-3 text-[11px] leading-5 text-[#70827f]">{data.note}</p></Panel>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"><QuickLink title="Danh mục hành chính" description="Tỉnh/thành, phường/xã và Province 360" onClick={() => go("provinces")} /><QuickLink title="Territory nội bộ" description="Cây vùng, hiệu lực và phạm vi quản lý" onClick={() => go("territories")} /><QuickLink title="Partner Coverage" description="Phê duyệt quyền phát triển/vận hành" onClick={() => go("coverage")} /></div>
  </div>;
}

function ProvinceDetail({ province, query, coverage, sites, loading }: { province?: Province; query: { data?: { items: Array<{ id: string; wardCode: string; wardName: string; administrativeType: string; status: string }> }; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; coverage: Coverage[]; sites: SiteAddress[]; loading: boolean }) {
  const tabs = ["Tổng quan", "Thông tin", "Phường / xã", "Partners", "Wash Sites", "Wash Model", "Khách hàng", "Phương tiện", "Vận hành", "Doanh thu", "Territory", "Báo cáo", "Lịch sử"];
  const [tab, setTab] = useState(tabs[0]!);
  if (!province) return <Panel className="flex min-h-[240px] items-center justify-center p-6 text-center"><div><MapPinned className="mx-auto h-8 w-8 text-[#8ca5a0]" /><p className="mt-3 text-sm font-semibold text-[#415c5c]">Chọn tỉnh/thành để mở Province 360</p><p className="mt-1 text-xs text-[#81918e]">Chi tiết chỉ đọc dữ liệu liên kết, không tạo bản sao Partner, Site, khách hàng hoặc phương tiện.</p></div></Panel>;
  const provinceCoverage = coverage.filter((row) => row.provinceId === province.id);
  const provinceSites = sites.filter((site) => site.provinceId === province.id && site.isPrimary && !site.effectiveTo);
  const supported = ["Tổng quan", "Thông tin", "Phường / xã", "Partners", "Wash Sites", "Territory", "Lịch sử"].includes(tab);
  return <Panel className="overflow-hidden">
    <div className="border-b border-[#e4ece9] bg-[#f6faf8] p-4"><p className="font-mono text-[10px] text-[#65817d]">{province.provinceCode} · {province.administrativeType}</p><h2 className="mt-1 text-lg font-semibold text-[#294548]">{province.provinceName}</h2><p className="mt-1 text-xs text-[#718481]">{province.regionName || "Chưa gán vùng thống kê"} · Phiên bản có hiệu lực</p></div>
    <div className="flex gap-1 overflow-x-auto border-b border-[#edf1ef] px-3 py-2">{tabs.map((item) => <button key={item} onClick={() => setTab(item)} className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-[10px] font-semibold ${tab === item ? "bg-[#176c70] text-white" : "text-[#718481] hover:bg-[#eef5f2]"}`}>{item}</button>)}</div>
    <div className="min-h-[240px] p-4">
      {loading || (tab === "Phường / xã" && query.isLoading) ? <div className="h-24 animate-pulse rounded-lg bg-[#edf3f1]" />
        : tab === "Phường / xã" ? query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} /> : <div className="space-y-1">{(query.data?.items ?? []).map((ward) => <div key={ward.id} className="flex justify-between gap-3 rounded-lg border border-[#e8efec] px-3 py-2 text-xs"><span><b className="mr-2 font-mono text-[10px] text-[#65817d]">{ward.wardCode}</b>{ward.wardName}</span><StatusTag value={ward.status} /></div>)}{!query.data?.items.length && <EmptyLine text="Phiên bản này chưa có bản ghi phường/xã." />}</div>
          : tab === "Wash Sites" ? <div className="space-y-2">{provinceSites.map((site) => <div key={site.id} className="rounded-lg border border-[#e8efec] p-3"><p className="font-semibold text-xs text-[#304649]">{site.siteName}</p><p className="mt-1 text-[10px] text-[#718481]">{site.partnerName || "Chưa gắn Partner"} · {site.addressLine}</p>{site.googleMapsUrl && <a href={site.googleMapsUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex text-[10px] font-semibold text-[#267a72]">Mở bản đồ <ArrowUpRight className="ml-1 h-3 w-3" /></a>}</div>)}{!provinceSites.length && <EmptyLine text="Chưa có Site Address được liên kết với tỉnh này." />}</div>
            : tab === "Partners" || tab === "Territory" ? <div className="space-y-2">{provinceCoverage.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e8efec] p-3"><div><p className="text-xs font-semibold text-[#304649]">{row.partnerName}</p><p className="mt-1 text-[10px] text-[#718481]">{row.coverageType} · {row.territoryName || "Tỉnh / thành trực tiếp"}</p></div><StatusTag value={row.approvalStatus} /></div>)}{!provinceCoverage.length && <EmptyLine text="Chưa có Partner Coverage trực tiếp gắn với tỉnh này." />}</div>
              : supported ? <div className="grid gap-2 sm:grid-cols-2"><SummaryTile label="Mã hành chính" value={province.provinceCode} /><SummaryTile label="Tên tiếng Anh" value={province.provinceNameEn || "Chưa có nguồn"} /><SummaryTile label="Loại đơn vị" value={province.administrativeType} /><SummaryTile label="Phạm vi Partner được duyệt" value={String(provinceCoverage.length)} /><SummaryTile label="Site có địa chỉ phiên bản hóa" value={String(provinceSites.length)} /><SummaryTile label="Ranh giới bản đồ" value="Chỉ hiển thị khi có GeoJSON nguồn" /></div>
                : <EmptyLine text={`Chưa có quan hệ dữ liệu thật cho mục "${tab}". Không hiển thị số liệu ước đoán.`} />}
    </div>
  </Panel>;
}

function TerritoriesView({ query, provinces, isSaving, onCreate, onAssignUser }: { query: { data?: Territory[]; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; provinces: Province[]; isSaving: boolean; onCreate: () => void; onAssignUser: (id: string) => void }) {
  return <Panel className="overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4ece9] px-4 py-3"><div><h2 className="font-semibold text-sm text-[#294548]">Territory nội bộ</h2><p className="mt-1 text-[11px] text-[#718481]">Không gộp Territory với đơn vị hành chính chính thức hoặc Partner Coverage.</p></div><button disabled={isSaving} onClick={onCreate} className="rounded-lg bg-[#176c70] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><Plus className="mr-1 inline h-3.5 w-3.5" />Tạo Territory</button></div>
    {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} /> : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} /> : query.data?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[920px] text-left text-xs"><thead className="bg-[#f2f7f5] text-[10px] uppercase tracking-wide text-[#728481]"><tr><th className="px-4 py-3">Territory</th><th className="px-4 py-3">Loại</th><th className="px-4 py-3">Cấp cha</th><th className="px-4 py-3">Quản lý chính</th><th className="px-4 py-3">Địa bàn được gán</th><th className="px-4 py-3">Hiệu lực</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Thao tác</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{query.data.map((row) => <tr key={row.id}><td className="px-4 py-3"><p className="font-semibold text-[#304649]">{row.territoryName}</p><p className="mt-1 font-mono text-[10px] text-[#718481]">{row.territoryCode}</p></td><td className="px-4 py-3">{row.territoryType}</td><td className="px-4 py-3">{row.parentName || "—"}</td><td className="px-4 py-3">{row.managerName || "Chưa phân công"}</td><td className="px-4 py-3">{row.assignedProvinceNames?.length ? row.assignedProvinceNames.join(", ") : provinces.length ? "Chưa gán" : "Chưa có phiên bản địa giới active"}</td><td className="px-4 py-3">{row.effectiveFrom}{row.effectiveTo ? ` – ${row.effectiveTo}` : ""}</td><td className="px-4 py-3"><StatusTag value={row.status} /></td><td className="px-4 py-3"><button onClick={() => onAssignUser(row.id)} className="rounded-md border border-[#d5e2de] px-2.5 py-1.5 text-[10px] font-semibold text-[#326865]">Phạm vi & người dùng</button></td></tr>)}</tbody></table></div> : <QueryState loading={false} empty emptyTitle="Chưa có Territory nội bộ" onRetry={onCreate} />}</Panel>;
}

function CoverageView({ query, addressesQuery, isLoadingPartners, partners, provinces, territories, onCreate, onCreateAddress, onDecision }: { query: { data?: Coverage[]; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; addressesQuery: { data?: SiteAddress[]; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; isLoadingPartners: boolean; partners: Array<{ id: string; partnerName: string; partnerCode: string }>; provinces: Province[]; territories: Territory[]; onCreate: () => void; onCreateAddress: () => void; onDecision: (id: string, decision: "approve" | "reject") => void }) {
  const rows = query.data ?? [];
  const addresses = addressesQuery.data ?? [];
  return <div className="space-y-3"><Panel className="overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4ece9] px-4 py-3"><div><h2 className="font-semibold text-sm text-[#294548]">Partner Coverage</h2><p className="mt-1 text-[11px] text-[#718481]">Quyền tạo Site và quyền vận hành chỉ có hiệu lực sau khi được Super Admin duyệt.</p></div><div className="flex gap-2"><button onClick={onCreateAddress} disabled={!provinces.length} className="rounded-lg border border-[#cbdcd7] px-3 py-2 text-xs font-semibold text-[#326865] disabled:opacity-50"><MapPinned className="mr-1 inline h-3.5 w-3.5" />Gắn địa chỉ Site</button><button onClick={onCreate} disabled={isLoadingPartners || !partners.length} className="rounded-lg bg-[#176c70] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><Plus className="mr-1 inline h-3.5 w-3.5" />Gán phạm vi</button></div></div>
    {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} /> : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} /> : rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-[#f2f7f5] text-[10px] uppercase tracking-wide text-[#728481]"><tr><th className="px-4 py-3">Partner</th><th className="px-4 py-3">Phạm vi</th><th className="px-4 py-3">Quyền</th><th className="px-4 py-3">Thời hạn</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Thao tác</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{rows.map((row) => <tr key={row.id}><td className="px-4 py-3 font-semibold">{row.partnerName}<p className="mt-1 text-[10px] font-normal text-[#879592]">{partners.find((partner) => partner.id === row.partnerId)?.partnerCode || row.partnerId.slice(0, 8)}</p></td><td className="px-4 py-3">{row.provinceName || row.territoryName || territories.find((item) => item.id === row.territoryId)?.territoryName || "Không xác định"}{row.territoryId && <p className="mt-1 text-[10px] text-[#879592]">{provinces.length} tỉnh/thành trong phiên bản active</p>}</td><td className="px-4 py-3">{row.coverageType}</td><td className="px-4 py-3">{row.effectiveFrom}{row.effectiveTo ? ` – ${row.effectiveTo}` : ""}</td><td className="px-4 py-3"><StatusTag value={row.approvalStatus} /></td><td className="px-4 py-3">{row.approvalStatus === "pending" ? <div className="flex gap-1.5"><button onClick={() => onDecision(row.id, "approve")} className="rounded-md bg-[#e7f4ed] px-2 py-1.5 text-[10px] font-bold text-[#287455]"><Check className="mr-1 inline h-3 w-3" />Duyệt</button><button onClick={() => onDecision(row.id, "reject")} className="rounded-md bg-[#fff1ed] px-2 py-1.5 text-[10px] font-bold text-[#a45041]"><X className="mr-1 inline h-3 w-3" />Từ chối</button></div> : "—"}</td></tr>)}</tbody></table></div> : <QueryState loading={false} empty emptyTitle="Chưa có Partner Coverage" onRetry={onCreate} />}</Panel>
    {!provinces.length && <p className="rounded-lg border border-[#f0e2bd] bg-[#fff9e9] p-3 text-[11px] text-[#806832]">Chưa có phiên bản địa giới được kích hoạt. Tạo và nhập bộ dữ liệu chính thức trước khi gán phạm vi theo tỉnh/thành.</p>}
    <Panel className="overflow-hidden"><div className="border-b border-[#e4ece9] px-4 py-3"><h2 className="font-semibold text-sm text-[#294548]">Địa chỉ Site theo phiên bản hành chính</h2><p className="mt-1 text-[11px] text-[#718481]">Lịch sử địa chỉ được giữ theo thời gian hiệu lực; không thay đổi dữ liệu của đơn hàng cũ.</p></div>
      {addressesQuery.isLoading ? <QueryState loading onRetry={() => void addressesQuery.refetch()} /> : addressesQuery.isError ? <QueryState loading={false} error={addressesQuery.error} onRetry={() => void addressesQuery.refetch()} /> : addresses.length ? <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-left text-xs"><thead className="bg-[#f2f7f5] text-[10px] uppercase tracking-wide text-[#728481]"><tr><th className="px-4 py-3">Site</th><th className="px-4 py-3">Địa chỉ</th><th className="px-4 py-3">Partner</th><th className="px-4 py-3">Hiệu lực</th><th className="px-4 py-3">Bản đồ</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{addresses.map((address) => <tr key={address.id}><td className="px-4 py-3 font-semibold">{address.siteName}</td><td className="px-4 py-3">{address.addressLine}<p className="mt-1 text-[10px] text-[#718481]">{address.provinceName}{address.isPrimary ? " · Địa chỉ chính" : " · Lịch sử"}</p></td><td className="px-4 py-3">{address.partnerName || "—"}</td><td className="px-4 py-3">{address.effectiveFrom}{address.effectiveTo ? ` – ${address.effectiveTo}` : " · Hiện hành"}</td><td className="px-4 py-3">{address.googleMapsUrl ? <a href={address.googleMapsUrl} target="_blank" rel="noreferrer" className="text-[#267a72]">Mở Maps <ArrowUpRight className="ml-1 inline h-3 w-3" /></a> : "—"}</td></tr>)}</tbody></table></div> : <QueryState loading={false} empty emptyTitle="Chưa có địa chỉ Site gắn với phiên bản hành chính" onRetry={() => void addressesQuery.refetch()} />}
    </Panel></div>;
}

function PerformanceView({ provinces, addresses, coverage, territories, loading }: { provinces: Province[]; addresses: SiteAddress[]; coverage: Coverage[]; territories: Territory[]; loading: boolean }) {
  const rows = provinces.map((province) => ({
    province,
    sites: addresses.filter((address) => address.provinceId === province.id && address.isPrimary && !address.effectiveTo),
    partners: coverage.filter((item) => item.provinceId === province.id && item.approvalStatus === "approved"),
  }));
  return <Panel className="overflow-hidden"><div className="border-b border-[#e4ece9] px-4 py-3"><h2 className="font-semibold text-sm text-[#294548]">Hiệu suất theo địa bàn</h2><p className="mt-1 text-[11px] text-[#718481]">Chỉ hiển thị quan hệ hiện có từ Site Address và Partner Coverage; không tính đơn hàng/doanh thu khi chưa có liên kết nguồn.</p></div>
    {loading ? <QueryState loading onRetry={() => undefined} /> : rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-[#f2f7f5] text-[10px] uppercase tracking-wide text-[#728481]"><tr><th className="px-4 py-3">Tỉnh / thành</th><th className="px-4 py-3 text-right">Partner coverage duyệt</th><th className="px-4 py-3 text-right">Site có địa chỉ</th><th className="px-4 py-3 text-right">Site hoạt động</th><th className="px-4 py-3">Territory liên quan</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{rows.map(({ province, sites, partners }) => <tr key={province.id}><td className="px-4 py-3 font-semibold">{province.provinceName}</td><td className="px-4 py-3 text-right">{new Set(partners.map((item) => item.partnerId)).size}</td><td className="px-4 py-3 text-right">{sites.length}</td><td className="px-4 py-3 text-right">{sites.filter((site) => site.isPrimary).length}</td><td className="px-4 py-3">{territories.filter((territory) => coverage.some((item) => item.provinceId === province.id && item.territoryId === territory.id)).map((item) => item.territoryName).join(", ") || "—"}</td></tr>)}</tbody></table></div> : <QueryState loading={false} empty emptyTitle="Chưa có bộ địa giới được kích hoạt" onRetry={() => undefined} />}</Panel>;
}

function VersionsView({ query, provinceCsv, wardCsv, setProvinceCsv, setWardCsv, importVersionId, setImportVersionId, importPreview, onPreview, onConfirmImport, isSaving, onPublish }: { query: { data?: Version[]; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; provinceCsv: File | null; wardCsv: File | null; setProvinceCsv: (file: File | null) => void; setWardCsv: (file: File | null) => void; importVersionId: string; setImportVersionId: (value: string) => void; importPreview: GeographyImportPayload | null; onPreview: (event: FormEvent) => void; onConfirmImport: () => void; isSaving: boolean; onPublish: (id: string) => void }) {
  const versions = query.data ?? [];
  const drafts = versions.filter((version) => version.status === "draft");
  return <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(340px,.72fr)]">
    <Panel className="overflow-hidden"><div className="border-b border-[#e4ece9] px-4 py-3"><h2 className="font-semibold text-sm text-[#294548]">Lịch sử bộ dữ liệu</h2><p className="mt-1 text-[11px] text-[#718481]">Phiên bản cũ được lưu trữ, không ghi đè khi có bản mới.</p></div>
      {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} /> : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} /> : versions.length ? <div className="divide-y divide-[#edf1ef]">{versions.map((version) => <div key={version.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><div><p className="font-semibold text-xs text-[#304649]">{version.versionName} <span className="ml-1 font-mono text-[10px] text-[#7b8e8c]">{version.versionCode}</span></p><p className="mt-1 text-[10px] text-[#718481]">{version.sourceName || "Chưa ghi nguồn"} · Hiệu lực từ {version.effectiveFrom}</p>{version.sourceReference && <a href={version.sourceReference} target="_blank" rel="noreferrer" className="mt-1 inline-flex text-[10px] text-[#267a72]">Nguồn dữ liệu <ArrowUpRight className="ml-1 h-3 w-3" /></a>}</div><div className="flex items-center gap-2"><StatusTag value={version.status} />{version.status === "draft" && <button onClick={() => onPublish(version.id)} className="rounded-md bg-[#176c70] px-2.5 py-1.5 text-[10px] font-bold text-white">Kích hoạt</button>}</div></div>)}</div> : <QueryState loading={false} empty emptyTitle="Chưa có phiên bản địa giới" onRetry={() => void query.refetch()} />}</Panel>
    <Panel className="p-4"><div className="flex items-start gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#e6f2ef] text-[#267a72]"><FileUp className="h-4 w-4" /></span><div><h2 className="font-semibold text-sm text-[#294548]">Import dữ liệu nguồn</h2><p className="mt-1 text-[11px] leading-5 text-[#718481]">Tệp phải đến từ nguồn chính thức và dùng mã hành chính làm khóa, không dùng tên đơn vị làm khóa.</p></div></div>
      <form onSubmit={onPreview} className="mt-4 space-y-3">
        <FormField label="Phiên bản Nháp"><select required className={textInputClass()} value={importVersionId} onChange={(event) => setImportVersionId(event.target.value)}><option value="">Chọn phiên bản</option>{drafts.map((version) => <option key={version.id} value={version.id}>{version.versionName} · {version.versionCode}</option>)}</select></FormField>
        <FileField title="CSV tỉnh / thành" file={provinceCsv} setFile={setProvinceCsv} />
        <FileField title="CSV phường / xã" file={wardCsv} setFile={setWardCsv} />
        <div className="rounded-lg bg-[#f3f7f5] p-3 text-[10px] leading-5 text-[#657b78]"><b>Cột cần có:</b><br />Tỉnh: provinceCode, provinceName, administrativeType, effectiveFrom<br />Phường/xã: provinceCode, wardCode, wardName, administrativeType, effectiveFrom<br />Loại: province / municipality và ward / commune / special_zone. Cột tùy chọn: provinceNameEn, wardNameEn, regionCode, regionName, tọa độ, effectiveTo.</div>
        <button disabled={isSaving || !importVersionId || !provinceCsv || !wardCsv} className="w-full rounded-lg bg-[#176c70] px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{isSaving ? "Đang kiểm tra tệp…" : "Tạo bản xem trước"}</button>
      </form>
      {importPreview && <div className="mt-4 rounded-xl border border-[#cfe3dc] bg-[#f3faf7] p-3"><div className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 text-[#2a806c]" /><div><p className="text-xs font-semibold text-[#305c52]">Bản xem trước đã sẵn sàng</p><p className="mt-1 text-[11px] text-[#5e7c74]">{importPreview.provinces.length.toLocaleString("vi-VN")} tỉnh/thành · {importPreview.wards.length.toLocaleString("vi-VN")} phường/xã. Tệp đã được rà mã trùng và quan hệ tỉnh–phường ở trình duyệt; backend sẽ xác thực lại trước khi ghi.</p></div></div><button type="button" onClick={onConfirmImport} disabled={isSaving} className="mt-3 w-full rounded-lg bg-[#176c70] px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{isSaving ? "Đang nhập…" : "Xác nhận nhập vào bản Nháp"}</button></div>}
      <p className="mt-3 flex items-start gap-2 text-[10px] leading-5 text-[#7a8986]"><Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0" />Import không tự kích hoạt dữ liệu. Chỉ người có quyền Super Admin mới được kích hoạt; phiên bản trước được lưu lịch sử.</p>
    </Panel>
  </div>;
}

function FileField({ title, file, setFile }: { title: string; file: File | null; setFile: (file: File | null) => void }) {
  return <label className="block"><span className="mb-1.5 block text-[11px] font-semibold text-[#48615f]">{title}</span><input type="file" accept=".csv,text/csv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="block w-full text-xs text-[#607674] file:mr-3 file:rounded-md file:border-0 file:bg-[#edf5f2] file:px-3 file:py-2 file:text-[10px] file:font-bold file:text-[#286b66]" />{file && <span className="mt-1 block text-[10px] text-[#43827d]">{file.name} · {(file.size / 1024).toFixed(1)} KB</span>}</label>;
}

function DashboardMetric({ icon, label, value, caption }: { icon: ReactNode; label: string; value: number; caption: string }) {
  return <Panel className="p-3.5"><div className="flex items-start justify-between gap-2"><div><p className="text-[11px] font-semibold text-[#728381]">{label}</p><p className="mt-2 font-mono text-2xl font-semibold text-[#20383b]">{value.toLocaleString("vi-VN")}</p></div><span className="rounded-lg bg-[#e6f2ee] p-2 text-[#267d77]">{icon}</span></div><p className="mt-2 text-[9px] text-[#879592]">{caption}</p></Panel>;
}
function Metric({ icon, label, value, caption }: { icon: ReactNode; label: string; value: number; caption: string }) { return <DashboardMetric icon={icon} label={label} value={value} caption={caption} />; }
function QuickLink({ title, description, onClick }: { title: string; description: string; onClick: () => void }) { return <button onClick={onClick} className="rounded-xl border border-[#dfe9e6] bg-white p-4 text-left transition hover:-translate-y-0.5 hover:border-[#b7d4cd] hover:shadow-sm"><span className="text-sm font-semibold text-[#304649]">{title}</span><p className="mt-1 text-[11px] text-[#718481]">{description}</p></button>; }
function SummaryTile({ label, value }: { label: string; value: string }) { return <div className="rounded-lg bg-[#f5f9f7] p-3"><p className="text-[10px] text-[#718481]">{label}</p><p className="mt-1 text-xs font-semibold text-[#304649]">{value}</p></div>; }
function EmptyLine({ text }: { text: string }) { return <div className="rounded-lg border border-dashed border-[#dce7e4] bg-[#fbfdfc] p-5 text-center text-[11px] leading-5 text-[#718481]">{text}</div>; }
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) { return <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#142c2d]/45 p-3" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-label={title} className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#dce7e4] bg-[#fffefa] p-5 shadow-2xl"><header className="mb-4 flex items-center justify-between gap-3"><h2 className="font-semibold text-[#294548]">{title}</h2><button onClick={onClose} aria-label="Đóng" className="rounded-md p-1.5 text-[#718481] hover:bg-[#eef5f2]"><X className="h-4 w-4" /></button></header>{children}</section></div>; }

