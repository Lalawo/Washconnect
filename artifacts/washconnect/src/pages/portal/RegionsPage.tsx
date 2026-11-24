import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearch } from "wouter";
import { MapPinned, Pencil, Plus, Search } from "lucide-react";
import {
  getListProvincesQueryKey,
  getListRegionsQueryKey,
  getListCountriesQueryKey,
  useListCountries,
  useCreateProvince,
  useCreateRegion,
  useListProvinces,
  useListRegions,
  useUpdateProvince,
  useUpdateRegion,
  type Province,
  type Region,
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
  textInputClass,
  useNotice,
} from "@/components/portal/PortalPrimitives";

export function RegionsPage() {
  const routeSearch = useSearch();
  const territoryView = new URLSearchParams(routeSearch).get("view") === "territories";
  const client = useQueryClient();
  const regionsQuery = useListRegions({ query: { queryKey: getListRegionsQueryKey() } });
  const countriesQuery = useListCountries({ query: { queryKey: getListCountriesQueryKey() } });
  const provincesQuery = useListProvinces(undefined, {
    query: { queryKey: getListProvincesQueryKey() },
  });
  const createRegion = useCreateRegion();
  const updateRegion = useUpdateRegion();
  const createProvince = useCreateProvince();
  const updateProvince = useUpdateProvince();
  const [regionDialog, setRegionDialog] = useState<"create" | Region | null>(null);
  const [provinceDialog, setProvinceDialog] = useState<"create" | Province | null>(null);
  const [regionCode, setRegionCode] = useState("");
  const [regionName, setRegionName] = useState("");
  const [regionStatus, setRegionStatus] = useState("active");
  const [regionSearch, setRegionSearch] = useState("");
  const [provinceCode, setProvinceCode] = useState("");
  const [provinceName, setProvinceName] = useState("");
  const [provinceRegionId, setProvinceRegionId] = useState("");
  const [provinceCountryId, setProvinceCountryId] = useState("");
  const [provinceStatus, setProvinceStatus] = useState("active");
  const [provinceSearch, setProvinceSearch] = useState("");
  const { notice, setNotice } = useNotice();
  const regions = regionsQuery.data ?? [];
  const countries = countriesQuery.data ?? [];
  const provinces = provincesQuery.data ?? [];
  const regionNameFor = (id: string) =>
    regions.find((region) => region.id === id)?.regionName ?? "Khu vực không khả dụng";
  const filteredRegions = regions.filter((region) =>
    `${region.regionCode} ${region.regionName}`.toLowerCase().includes(regionSearch.toLowerCase()),
  );
  const filteredProvinces = provinces.filter((province) => {
    const query = `${province.provinceCode} ${province.provinceName} ${regionNameFor(province.regionId)} ${countries.find((item) => item.id === province.countryId)?.countryName ?? ""}`;
    return query.toLowerCase().includes(provinceSearch.toLowerCase());
  });
  const activeRegions = regions.filter((region) => region.status === "active");
  const activeCountries = countries.filter((country) => country.status === "active");

  const refresh = () => {
    void client.invalidateQueries({ queryKey: getListRegionsQueryKey() });
    void client.invalidateQueries({ queryKey: getListProvincesQueryKey() });
    void client.invalidateQueries({ queryKey: getListCountriesQueryKey() });
  };

  const openRegion = (region: Region | null = null) => {
    setNotice({ message: "" });
    setRegionCode(region?.regionCode ?? "");
    setRegionName(region?.regionName ?? "");
    setRegionStatus(region?.status ?? "active");
    setRegionDialog(region ?? "create");
  };

  const openProvince = (province: Province | null = null) => {
    setNotice({ message: "" });
    setProvinceCode(province?.provinceCode ?? "");
    setProvinceName(province?.provinceName ?? "");
    setProvinceCountryId(province?.countryId ?? activeCountries.find((country) => country.countryCode === "VN")?.id ?? activeCountries[0]?.id ?? "");
    setProvinceRegionId(province?.regionId ?? activeRegions[0]?.id ?? "");
    setProvinceStatus(province?.status ?? "active");
    setProvinceDialog(province ?? "create");
  };

  const submitRegion = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = regionName.trim();
    if (cleanName.length < 2 || (regionDialog === "create" && regionCode.trim().length < 2)) {
      setNotice({ message: "Hãy nhập mã và tên khu vực hợp lệ.", error: true });
      return;
    }
    const onSuccess = () => {
      refresh();
      setRegionDialog(null);
      setNotice({ message: regionDialog === "create" ? "Đã tạo khu vực." : "Đã cập nhật khu vực." });
    };
    const onError = (error: unknown) =>
      setNotice({ message: `Không thể lưu khu vực. ${errorText(error)}`, error: true });
    if (regionDialog === "create") {
      createRegion.mutate(
        { data: { regionCode: regionCode.trim(), regionName: cleanName } },
        { onSuccess, onError },
      );
    } else if (regionDialog) {
      updateRegion.mutate(
        { id: regionDialog.id, data: { regionName: cleanName, status: regionStatus as "active" | "suspended" } },
        { onSuccess, onError },
      );
    }
  };

  const submitProvince = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = provinceName.trim();
    if (
      cleanName.length < 2 ||
      !provinceRegionId ||
      !provinceCountryId ||
      (provinceDialog === "create" && provinceCode.trim().length < 2)
    ) {
      setNotice({ message: "Hãy chọn khu vực và nhập mã, tên tỉnh/thành hợp lệ.", error: true });
      return;
    }
    const onSuccess = () => {
      refresh();
      setProvinceDialog(null);
      setNotice({ message: provinceDialog === "create" ? "Đã tạo tỉnh/thành." : "Đã cập nhật tỉnh/thành." });
    };
    const onError = (error: unknown) =>
      setNotice({ message: `Không thể lưu tỉnh/thành. ${errorText(error)}`, error: true });
    if (provinceDialog === "create") {
      createProvince.mutate(
        {
          data: {
            regionId: provinceRegionId,
            countryId: provinceCountryId,
            provinceCode: provinceCode.trim(),
            provinceName: cleanName,
          },
        },
        { onSuccess, onError },
      );
    } else if (provinceDialog) {
      updateProvince.mutate(
        {
          id: provinceDialog.id,
          data: {
            regionId: provinceRegionId,
            countryId: provinceCountryId,
            provinceName: cleanName,
            status: provinceStatus as "active" | "suspended",
          },
        },
        { onSuccess, onError },
      );
    }
  };

  const regionPending = createRegion.isPending || updateRegion.isPending;
  const provincePending = createProvince.isPending || updateProvince.isPending;

  return (
    <Module>
      <PageHeading
        eyebrow="Quản trị mạng lưới / địa lý"
        title={territoryView ? "Lãnh thổ và khu vực" : "Khu vực và tỉnh thành"}
        description={territoryView
          ? "Quản lý vùng hoạt động, tỉnh/thành trực thuộc và phạm vi mạng lưới theo địa giới hiện hành."
          : "Quản lý vùng, quốc gia và tỉnh/thành; địa giới cấp quận/huyện và phường/xã nằm trong mục Địa giới."}
        action={
          <>
            <ActionButton kind="secondary" onClick={() => openProvince()} disabled={!activeRegions.length || !activeCountries.length} testId="button-create-province">
              <Plus className="h-4 w-4" />Thêm tỉnh/thành
            </ActionButton>
            <ActionButton onClick={() => openRegion()} testId="button-create-region">
              <Plus className="h-4 w-4" />Thêm khu vực
            </ActionButton>
          </>
        }
      />
      {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e4ece9] px-5 py-4">
            <div><h2 className="font-semibold text-[#2c4547]">Vùng / khu vực</h2><p className="mt-1 text-xs text-[#82918f]">Danh mục cấp vùng dùng để nhóm tỉnh/thành.</p></div>
            <span className="rounded-full bg-[#edf5f2] px-2.5 py-1 font-mono text-xs text-[#52736f]">{regions.length}</span>
          </div>
          <div className="border-b border-[#edf1ef] px-5 py-3"><label className="relative block max-w-sm"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={regionSearch} onChange={(event) => setRegionSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm khu vực" aria-label="Tìm khu vực" data-testid="input-search-regions" /></label></div>
          {regionsQuery.isLoading ? <QueryState loading onRetry={() => void regionsQuery.refetch()} />
            : regionsQuery.isError ? <QueryState loading={false} error={regionsQuery.error} onRetry={() => void regionsQuery.refetch()} />
              : filteredRegions.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left">
                    <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Khu vực</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3" /></tr></thead>
                    <tbody className="divide-y divide-[#edf1ef]">{filteredRegions.map((region) => (
                      <tr key={region.id} data-testid={`region-row-${region.id}`}>
                        <td className="px-5 py-4"><p className="font-semibold text-[#2e4648]">{region.regionName}</p><p className="mt-1 font-mono text-[10px] text-[#899a97]">{region.regionCode}</p></td>
                        <td className="px-5 py-4"><StatusTag value={region.status} /></td>
                        <td className="px-5 py-4 text-right"><button type="button" onClick={() => openRegion(region)} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]" data-testid={`button-edit-region-${region.id}`}><Pencil className="h-3.5 w-3.5" />Sửa</button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ) : <QueryState loading={false} onRetry={() => void regionsQuery.refetch()} empty emptyTitle={regionSearch ? "Không tìm thấy khu vực phù hợp" : "Chưa có khu vực"} />}
        </Panel>

        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e4ece9] px-5 py-4">
            <div><h2 className="font-semibold text-[#2c4547]">Tỉnh / thành phố</h2><p className="mt-1 text-xs text-[#82918f]">Mỗi tỉnh/thành thuộc một khu vực.</p></div>
            <span className="rounded-full bg-[#edf5f2] px-2.5 py-1 font-mono text-xs text-[#52736f]">{provinces.length}</span>
          </div>
          <div className="border-b border-[#edf1ef] px-5 py-3"><label className="relative block max-w-sm"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={provinceSearch} onChange={(event) => setProvinceSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm tỉnh/thành" aria-label="Tìm tỉnh/thành" data-testid="input-search-provinces" /></label></div>
          {provincesQuery.isLoading || regionsQuery.isLoading || countriesQuery.isLoading ? <QueryState loading onRetry={() => { void provincesQuery.refetch(); void regionsQuery.refetch(); void countriesQuery.refetch(); }} />
            : provincesQuery.isError ? <QueryState loading={false} error={provincesQuery.error} onRetry={() => void provincesQuery.refetch()} />
              : regionsQuery.isError ? <QueryState loading={false} error={regionsQuery.error} onRetry={() => void regionsQuery.refetch()} />
                : countriesQuery.isError ? <QueryState loading={false} error={countriesQuery.error} onRetry={() => void countriesQuery.refetch()} />
                : filteredProvinces.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] text-left">
                      <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Tỉnh / thành</th><th className="px-5 py-3 font-bold">Quốc gia</th><th className="px-5 py-3 font-bold">Khu vực</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3" /></tr></thead>
                      <tbody className="divide-y divide-[#edf1ef]">{filteredProvinces.map((province) => (
                        <tr key={province.id} data-testid={`province-row-${province.id}`}>
                          <td className="px-5 py-4"><p className="font-semibold text-[#2e4648]">{province.provinceName}</p><p className="mt-1 font-mono text-[10px] text-[#899a97]">{province.provinceCode}</p></td>
                          <td className="px-5 py-4 text-sm text-[#607674]">{countries.find((item) => item.id === province.countryId)?.countryName ?? "Quốc gia không khả dụng"}</td>
                          <td className="px-5 py-4 text-sm text-[#607674]">{regionNameFor(province.regionId)}</td>
                          <td className="px-5 py-4"><StatusTag value={province.status} /></td>
                          <td className="px-5 py-4 text-right"><button type="button" onClick={() => openProvince(province)} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]" data-testid={`button-edit-province-${province.id}`}><Pencil className="h-3.5 w-3.5" />Sửa</button></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <QueryState loading={false} onRetry={() => void provincesQuery.refetch()} empty emptyTitle={provinceSearch ? "Không tìm thấy tỉnh/thành phù hợp" : "Chưa có tỉnh/thành"} />}
        </Panel>
      </div>

      <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#dce7e5] bg-white p-4 text-xs leading-5 text-[#6e8280]">
        <MapPinned className="mt-0.5 h-4 w-4 shrink-0 text-[#43827d]" />
        Ngừng hoạt động sẽ giữ nguyên dữ liệu lịch sử; không xóa khu vực hoặc tỉnh/thành đã được gắn với địa điểm.
      </div>

      {regionDialog && (
        <Dialog title={regionDialog === "create" ? "Thêm khu vực" : "Cập nhật khu vực"} onClose={() => setRegionDialog(null)}>
          <form noValidate onSubmit={submitRegion} className="space-y-4">
            {regionDialog === "create" ? (
              <FormField label="Mã khu vực"><input value={regionCode} onChange={(event) => setRegionCode(event.target.value)} required minLength={2} maxLength={30} className={`${textInputClass()} font-mono uppercase`} placeholder="MIEN-NAM" data-testid="input-region-code" /></FormField>
            ) : <div className="rounded-lg bg-[#f2f7f5] px-3 py-2 font-mono text-xs text-[#718481]">{regionDialog.regionCode}</div>}
            <FormField label="Tên khu vực"><input value={regionName} onChange={(event) => setRegionName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} placeholder="Tên vùng" data-testid="input-region-name" /></FormField>
            {regionDialog !== "create" && <FormField label="Trạng thái"><select value={regionStatus} onChange={(event) => setRegionStatus(event.target.value)} className={textInputClass()} data-testid="select-region-status"><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>}
            <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setRegionDialog(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={regionPending} testId="button-submit-region"><SubmitLabel pending={regionPending}>Lưu khu vực</SubmitLabel></ActionButton></div>
          </form>
        </Dialog>
      )}

      {provinceDialog && (
        <Dialog title={provinceDialog === "create" ? "Thêm tỉnh/thành" : "Cập nhật tỉnh/thành"} onClose={() => setProvinceDialog(null)}>
          <form noValidate onSubmit={submitProvince} className="space-y-4">
            {provinceDialog === "create" ? (
              <FormField label="Mã tỉnh/thành"><input value={provinceCode} onChange={(event) => setProvinceCode(event.target.value)} required minLength={2} maxLength={30} className={`${textInputClass()} font-mono uppercase`} placeholder="HCM" data-testid="input-province-code" /></FormField>
            ) : <div className="rounded-lg bg-[#f2f7f5] px-3 py-2 font-mono text-xs text-[#718481]">{provinceDialog.provinceCode}</div>}
            <FormField label="Tên tỉnh/thành"><input value={provinceName} onChange={(event) => setProvinceName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} placeholder="Tên tỉnh hoặc thành phố" data-testid="input-province-name" /></FormField>
            <FormField label="Quốc gia"><select value={provinceCountryId} onChange={(event) => setProvinceCountryId(event.target.value)} required className={textInputClass()} data-testid="select-province-country"><option value="">Chọn quốc gia</option>{activeCountries.map((country) => <option key={country.id} value={country.id}>{country.countryName} · {country.countryCode}</option>)}</select></FormField>
            <FormField label="Khu vực"><select value={provinceRegionId} onChange={(event) => setProvinceRegionId(event.target.value)} required className={textInputClass()} data-testid="select-province-region"><option value="">Chọn khu vực</option>{activeRegions.map((region) => <option key={region.id} value={region.id}>{region.regionName}</option>)}</select></FormField>
            {provinceDialog !== "create" && <FormField label="Trạng thái"><select value={provinceStatus} onChange={(event) => setProvinceStatus(event.target.value)} className={textInputClass()} data-testid="select-province-status"><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>}
            <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setProvinceDialog(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={provincePending || !activeRegions.length || !activeCountries.length} testId="button-submit-province"><SubmitLabel pending={provincePending}>Lưu tỉnh/thành</SubmitLabel></ActionButton></div>
          </form>
        </Dialog>
      )}
    </Module>
  );
}

export default RegionsPage;
