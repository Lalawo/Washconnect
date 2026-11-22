import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Search } from "lucide-react";
import {
  getListCountriesQueryKey,
  getListDistrictsQueryKey,
  getListProvincesQueryKey,
  getListWardsQueryKey,
  useCreateCountry,
  useCreateDistrict,
  useCreateWard,
  useListCountries,
  useListDistricts,
  useListProvinces,
  useListWards,
  useUpdateCountry,
  useUpdateDistrict,
  useUpdateWard,
  type Country,
  type District,
  type Ward,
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

export function GeographyMasterPage() {
  const client = useQueryClient();
  const countriesQuery = useListCountries({ query: { queryKey: getListCountriesQueryKey() } });
  const provincesQuery = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey() } });
  const countries = countriesQuery.data ?? [];
  const provinces = provincesQuery.data ?? [];
  const [selectedProvinceId, setSelectedProvinceId] = useState("");
  const [selectedDistrictId, setSelectedDistrictId] = useState("");
  const districtsQuery = useListDistricts(
    { provinceId: selectedProvinceId },
    { query: { queryKey: getListDistrictsQueryKey({ provinceId: selectedProvinceId }), enabled: Boolean(selectedProvinceId) } },
  );
  const districts = districtsQuery.data ?? [];
  const wardsQuery = useListWards(
    { districtId: selectedDistrictId },
    { query: { queryKey: getListWardsQueryKey({ districtId: selectedDistrictId }), enabled: Boolean(selectedDistrictId) } },
  );
  const wards = wardsQuery.data ?? [];

  const createCountry = useCreateCountry();
  const updateCountry = useUpdateCountry();
  const createDistrict = useCreateDistrict();
  const updateDistrict = useUpdateDistrict();
  const createWard = useCreateWard();
  const updateWard = useUpdateWard();
  const [countryDialog, setCountryDialog] = useState<"create" | Country | null>(null);
  const [districtDialog, setDistrictDialog] = useState<"create" | District | null>(null);
  const [wardDialog, setWardDialog] = useState<"create" | Ward | null>(null);
  const [countryCode, setCountryCode] = useState("");
  const [countryName, setCountryName] = useState("");
  const [countryStatus, setCountryStatus] = useState<"active" | "suspended">("active");
  const [districtCode, setDistrictCode] = useState("");
  const [districtName, setDistrictName] = useState("");
  const [districtStatus, setDistrictStatus] = useState<"active" | "suspended">("active");
  const [wardCode, setWardCode] = useState("");
  const [wardName, setWardName] = useState("");
  const [wardStatus, setWardStatus] = useState<"active" | "suspended">("active");
  const [countrySearch, setCountrySearch] = useState("");
  const [districtSearch, setDistrictSearch] = useState("");
  const [wardSearch, setWardSearch] = useState("");
  const { notice, setNotice } = useNotice();

  useEffect(() => {
    if (!selectedProvinceId && provinces.length) setSelectedProvinceId(provinces[0].id);
  }, [provinces, selectedProvinceId]);

  useEffect(() => {
    if (selectedDistrictId && !districts.some((district) => district.id === selectedDistrictId)) {
      setSelectedDistrictId("");
    }
  }, [districts, selectedDistrictId]);

  const selectedProvince = provinces.find((province) => province.id === selectedProvinceId);
  const filteredCountries = useMemo(() => countries.filter((country) =>
    `${country.countryCode} ${country.countryName}`.toLowerCase().includes(countrySearch.toLowerCase()),
  ), [countries, countrySearch]);
  const filteredDistricts = districts.filter((district) =>
    `${district.districtCode} ${district.districtName}`.toLowerCase().includes(districtSearch.toLowerCase()),
  );
  const filteredWards = wards.filter((ward) =>
    `${ward.wardCode} ${ward.wardName}`.toLowerCase().includes(wardSearch.toLowerCase()),
  );

  const refresh = () => {
    void client.invalidateQueries({ queryKey: getListCountriesQueryKey() });
    void client.invalidateQueries({ queryKey: getListDistrictsQueryKey() });
    void client.invalidateQueries({ queryKey: getListWardsQueryKey() });
    void client.invalidateQueries({ queryKey: getListProvincesQueryKey() });
  };

  const openCountry = (country: Country | null = null) => {
    setNotice({ message: "" });
    setCountryCode(country?.countryCode ?? "");
    setCountryName(country?.countryName ?? "");
    setCountryStatus(country?.status === "suspended" ? "suspended" : "active");
    setCountryDialog(country ?? "create");
  };
  const openDistrict = (district: District | null = null) => {
    setNotice({ message: "" });
    setDistrictCode(district?.districtCode ?? "");
    setDistrictName(district?.districtName ?? "");
    setDistrictStatus(district?.status === "suspended" ? "suspended" : "active");
    setDistrictDialog(district ?? "create");
  };
  const openWard = (ward: Ward | null = null) => {
    setNotice({ message: "" });
    setWardCode(ward?.wardCode ?? "");
    setWardName(ward?.wardName ?? "");
    setWardStatus(ward?.status === "suspended" ? "suspended" : "active");
    setWardDialog(ward ?? "create");
  };

  const submitCountry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = { countryName: countryName.trim() };
    const onSuccess = () => {
      refresh();
      setCountryDialog(null);
      setNotice({ message: countryDialog === "create" ? "Đã tạo quốc gia." : "Đã cập nhật quốc gia." });
    };
    const onError = (error: unknown) => setNotice({ message: `Không thể lưu quốc gia. ${errorText(error)}`, error: true });
    if (countryDialog === "create") {
      createCountry.mutate({ data: { countryCode: countryCode.trim().toUpperCase(), ...data } }, { onSuccess, onError });
    } else if (countryDialog) {
      updateCountry.mutate({ id: countryDialog.id, data: { ...data, status: countryStatus } }, { onSuccess, onError });
    }
  };
  const submitDistrict = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = { districtName: districtName.trim() };
    const onSuccess = () => {
      refresh();
      setDistrictDialog(null);
      setNotice({ message: districtDialog === "create" ? "Đã tạo quận/huyện." : "Đã cập nhật quận/huyện." });
    };
    const onError = (error: unknown) => setNotice({ message: `Không thể lưu quận/huyện. ${errorText(error)}`, error: true });
    if (districtDialog === "create") {
      createDistrict.mutate({ data: { provinceId: selectedProvinceId, districtCode: districtCode.trim().toUpperCase(), ...data } }, { onSuccess, onError });
    } else if (districtDialog) {
      updateDistrict.mutate({ id: districtDialog.id, data: { ...data, status: districtStatus } }, { onSuccess, onError });
    }
  };
  const submitWard = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = { wardName: wardName.trim() };
    const onSuccess = () => {
      refresh();
      setWardDialog(null);
      setNotice({ message: wardDialog === "create" ? "Đã tạo phường/xã." : "Đã cập nhật phường/xã." });
    };
    const onError = (error: unknown) => setNotice({ message: `Không thể lưu phường/xã. ${errorText(error)}`, error: true });
    if (wardDialog === "create") {
      createWard.mutate({ data: { districtId: selectedDistrictId, wardCode: wardCode.trim().toUpperCase(), ...data } }, { onSuccess, onError });
    } else if (wardDialog) {
      updateWard.mutate({ id: wardDialog.id, data: { ...data, status: wardStatus } }, { onSuccess, onError });
    }
  };

  const tableSearch = (value: string, setValue: (value: string) => void, label: string) => (
    <label className="relative block max-w-sm">
      <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" />
      <input value={value} onChange={(event) => setValue(event.target.value)} className={`${textInputClass()} pl-9`} placeholder={`Tìm ${label}`} aria-label={`Tìm ${label}`} />
    </label>
  );
  const searchBar = (value: string, setValue: (value: string) => void, label: string) => (
    <div className="border-b border-[#edf1ef] px-5 py-3">{tableSearch(value, setValue, label)}</div>
  );

  return (
    <Module>
      <PageHeading
        eyebrow="Quản trị mạng lưới / địa lý"
        title="Địa giới hành chính"
        description="Quản lý quốc gia, quận/huyện và phường/xã; không nạp dữ liệu cấp dưới nếu chưa có nguồn xác thực."
        action={<ActionButton onClick={() => openCountry()} testId="button-create-country"><Plus className="h-4 w-4" />Thêm quốc gia</ActionButton>}
      />
      {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e4ece9] px-5 py-4">
            <div><h2 className="font-semibold text-[#2c4547]">Quốc gia</h2><p className="mt-1 text-xs text-[#82918f]">Danh mục cha của tỉnh/thành.</p></div>
            <span className="rounded-full bg-[#edf5f2] px-2.5 py-1 font-mono text-xs text-[#52736f]">{countries.length}</span>
          </div>
          {searchBar(countrySearch, setCountrySearch, "quốc gia")}
          {countriesQuery.isLoading ? <QueryState loading onRetry={() => void countriesQuery.refetch()} />
            : countriesQuery.isError ? <QueryState loading={false} error={countriesQuery.error} onRetry={() => void countriesQuery.refetch()} />
              : filteredCountries.length ? <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3">Quốc gia</th><th className="px-5 py-3">Trạng thái</th><th className="px-5 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{filteredCountries.map((country) => <tr key={country.id}><td className="px-5 py-4"><p className="font-semibold text-[#2e4648]">{country.countryName}</p><p className="mt-1 font-mono text-[10px] text-[#899a97]">{country.countryCode}</p></td><td className="px-5 py-4"><StatusTag value={country.status} /></td><td className="px-5 py-4 text-right"><button type="button" onClick={() => openCountry(country)} className="inline-flex items-center gap-1 rounded-md px-2 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]"><Pencil className="h-3.5 w-3.5" />Sửa</button></td></tr>)}</tbody></table></div>
                : <QueryState loading={false} onRetry={() => void countriesQuery.refetch()} empty emptyTitle={countrySearch ? "Không tìm thấy quốc gia" : "Chưa có quốc gia"} />}
        </Panel>

        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e4ece9] px-5 py-4">
            <div><h2 className="font-semibold text-[#2c4547]">Quận / huyện</h2><p className="mt-1 text-xs text-[#82918f]">Chọn tỉnh/thành để xem danh mục.</p></div>
            <ActionButton kind="secondary" onClick={() => openDistrict()} disabled={!selectedProvinceId}><Plus className="h-4 w-4" />Thêm</ActionButton>
          </div>
          <div className="border-b border-[#edf1ef] px-5 py-3">
            <FormField label="Tỉnh / thành phố"><select value={selectedProvinceId} onChange={(event) => { setSelectedProvinceId(event.target.value); setSelectedDistrictId(""); }} className={textInputClass()} data-testid="select-geography-province"><option value="">Chọn tỉnh/thành</option>{provinces.map((province) => <option key={province.id} value={province.id}>{province.provinceName}</option>)}</select></FormField>
          </div>
          {searchBar(districtSearch, setDistrictSearch, "quận/huyện")}
          {provincesQuery.isLoading || districtsQuery.isLoading ? <QueryState loading onRetry={() => { void provincesQuery.refetch(); void districtsQuery.refetch(); }} />
            : provincesQuery.isError ? <QueryState loading={false} error={provincesQuery.error} onRetry={() => void provincesQuery.refetch()} />
              : districtsQuery.isError ? <QueryState loading={false} error={districtsQuery.error} onRetry={() => void districtsQuery.refetch()} />
                : !selectedProvinceId ? <QueryState loading={false} onRetry={() => void provincesQuery.refetch()} empty emptyTitle="Chưa có tỉnh/thành để chọn" />
                  : filteredDistricts.length ? <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3">Quận / huyện</th><th className="px-5 py-3">Trạng thái</th><th className="px-5 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{filteredDistricts.map((district) => <tr key={district.id} className={district.id === selectedDistrictId ? "bg-[#f5faf7]" : ""}><td className="px-5 py-4"><button type="button" onClick={() => setSelectedDistrictId(district.id)} className="text-left font-semibold text-[#2e4648] hover:text-[#176c70]">{district.districtName}</button><p className="mt-1 font-mono text-[10px] text-[#899a97]">{district.districtCode}</p></td><td className="px-5 py-4"><StatusTag value={district.status} /></td><td className="px-5 py-4 text-right"><button type="button" onClick={() => openDistrict(district)} className="inline-flex items-center gap-1 rounded-md px-2 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]"><Pencil className="h-3.5 w-3.5" />Sửa</button></td></tr>)}</tbody></table></div>
                    : <QueryState loading={false} onRetry={() => void districtsQuery.refetch()} empty emptyTitle={districtSearch ? "Không tìm thấy quận/huyện" : "Chưa có quận/huyện"} />}
        </Panel>

        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e4ece9] px-5 py-4">
            <div><h2 className="font-semibold text-[#2c4547]">Phường / xã</h2><p className="mt-1 text-xs text-[#82918f]">{selectedDistrictId ? "Chọn quận/huyện để quản lý." : "Chưa chọn quận/huyện."}</p></div>
            <ActionButton kind="secondary" onClick={() => openWard()} disabled={!selectedDistrictId}><Plus className="h-4 w-4" />Thêm</ActionButton>
          </div>
          <div className="border-b border-[#edf1ef] px-5 py-3">
            <FormField label="Quận / huyện"><select value={selectedDistrictId} onChange={(event) => setSelectedDistrictId(event.target.value)} className={textInputClass()} disabled={!districts.length} data-testid="select-geography-district"><option value="">Chọn quận/huyện</option>{districts.map((district) => <option key={district.id} value={district.id}>{district.districtName}</option>)}</select></FormField>
          </div>
          {searchBar(wardSearch, setWardSearch, "phường/xã")}
          {wardsQuery.isLoading ? <QueryState loading onRetry={() => void wardsQuery.refetch()} />
            : wardsQuery.isError ? <QueryState loading={false} error={wardsQuery.error} onRetry={() => void wardsQuery.refetch()} />
              : !selectedDistrictId ? <QueryState loading={false} onRetry={() => void wardsQuery.refetch()} empty emptyTitle="Chọn quận/huyện trước" />
                : filteredWards.length ? <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3">Phường / xã</th><th className="px-5 py-3">Trạng thái</th><th className="px-5 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{filteredWards.map((ward) => <tr key={ward.id}><td className="px-5 py-4"><p className="font-semibold text-[#2e4648]">{ward.wardName}</p><p className="mt-1 font-mono text-[10px] text-[#899a97]">{ward.wardCode}</p></td><td className="px-5 py-4"><StatusTag value={ward.status} /></td><td className="px-5 py-4 text-right"><button type="button" onClick={() => openWard(ward)} className="inline-flex items-center gap-1 rounded-md px-2 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]"><Pencil className="h-3.5 w-3.5" />Sửa</button></td></tr>)}</tbody></table></div>
                  : <QueryState loading={false} onRetry={() => void wardsQuery.refetch()} empty emptyTitle={wardSearch ? "Không tìm thấy phường/xã" : "Chưa có phường/xã"} />}
        </Panel>
      </div>

      {countryDialog && <Dialog title={countryDialog === "create" ? "Tạo quốc gia" : "Cập nhật quốc gia"} onClose={() => setCountryDialog(null)}><form noValidate onSubmit={submitCountry} className="space-y-4">
        {countryDialog === "create" && <FormField label="Mã quốc gia"><input value={countryCode} onChange={(event) => setCountryCode(event.target.value)} required minLength={2} maxLength={10} className={`${textInputClass()} font-mono uppercase`} placeholder="VN" /></FormField>}
        <FormField label="Tên quốc gia"><input value={countryName} onChange={(event) => setCountryName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} /></FormField>
        {countryDialog !== "create" && <FormField label="Trạng thái"><select value={countryStatus} onChange={(event) => setCountryStatus(event.target.value as typeof countryStatus)} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>}
        {notice.message && <Feedback message={notice.message} error={notice.error} />}
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setCountryDialog(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={createCountry.isPending || updateCountry.isPending}><SubmitLabel pending={createCountry.isPending || updateCountry.isPending}>Lưu</SubmitLabel></ActionButton></div>
      </form></Dialog>}

      {districtDialog && <Dialog title={districtDialog === "create" ? "Tạo quận/huyện" : "Cập nhật quận/huyện"} onClose={() => setDistrictDialog(null)}><form noValidate onSubmit={submitDistrict} className="space-y-4">
        <div className="rounded-lg bg-[#f2f7f5] p-3 text-sm text-[#536d69]">{selectedProvince?.provinceName ?? "Chưa chọn tỉnh/thành"}</div>
        {districtDialog === "create" && <FormField label="Mã quận/huyện"><input value={districtCode} onChange={(event) => setDistrictCode(event.target.value)} required minLength={1} maxLength={30} className={`${textInputClass()} font-mono uppercase`} /></FormField>}
        <FormField label="Tên quận/huyện"><input value={districtName} onChange={(event) => setDistrictName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} /></FormField>
        {districtDialog !== "create" && <FormField label="Trạng thái"><select value={districtStatus} onChange={(event) => setDistrictStatus(event.target.value as typeof districtStatus)} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>}
        {notice.message && <Feedback message={notice.message} error={notice.error} />}
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setDistrictDialog(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={!selectedProvinceId || createDistrict.isPending || updateDistrict.isPending}><SubmitLabel pending={createDistrict.isPending || updateDistrict.isPending}>Lưu</SubmitLabel></ActionButton></div>
      </form></Dialog>}

      {wardDialog && <Dialog title={wardDialog === "create" ? "Tạo phường/xã" : "Cập nhật phường/xã"} onClose={() => setWardDialog(null)}><form noValidate onSubmit={submitWard} className="space-y-4">
        <div className="rounded-lg bg-[#f2f7f5] p-3 text-sm text-[#536d69]">{districts.find((district) => district.id === selectedDistrictId)?.districtName ?? "Chưa chọn quận/huyện"}</div>
        {wardDialog === "create" && <FormField label="Mã phường/xã"><input value={wardCode} onChange={(event) => setWardCode(event.target.value)} required minLength={1} maxLength={30} className={`${textInputClass()} font-mono uppercase`} /></FormField>}
        <FormField label="Tên phường/xã"><input value={wardName} onChange={(event) => setWardName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} /></FormField>
        {wardDialog !== "create" && <FormField label="Trạng thái"><select value={wardStatus} onChange={(event) => setWardStatus(event.target.value as typeof wardStatus)} className={textInputClass()}><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>}
        {notice.message && <Feedback message={notice.message} error={notice.error} />}
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setWardDialog(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={!selectedDistrictId || createWard.isPending || updateWard.isPending}><SubmitLabel pending={createWard.isPending || updateWard.isPending}>Lưu</SubmitLabel></ActionButton></div>
      </form></Dialog>}
    </Module>
  );
}
