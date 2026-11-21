import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDownToLine, Link2, Plus, Search, Settings2 } from "lucide-react";
import {
  getListBrandsQueryKey,
  getListLocationsQueryKey,
  getListPartnersQueryKey,
  useCreateLocation,
  useListBrands,
  useListLocations,
  useListPartners,
  useSyncLegacyBranches,
  useUpdateLocation,
  type Location,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, isPartner, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";

const locationStatuses = ["unassigned", "active", "suspended", "maintenance"] as const;

export function LocationsPage({ authContext }: { authContext?: PortalAuthContext }) {
  const client = useQueryClient();
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const partner = isPartner(auth);
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: admin || partner } });
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin } });
  const brandsQuery = useListBrands({ query: { queryKey: getListBrandsQueryKey(), enabled: admin || partner } });
  const create = useCreateLocation();
  const sync = useSyncLegacyBranches();
  const update = useUpdateLocation();
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [partnerId, setPartnerId] = useState("");
  const [brandId, setBrandId] = useState("");
  const [editPartnerId, setEditPartnerId] = useState("");
  const [editBrandId, setEditBrandId] = useState("");
  const [editStatus, setEditStatus] = useState("unassigned");
  const { notice, setNotice } = useNotice();
  const locations = (locationsQuery.data ?? []).filter((location) => `${location.locationName} ${location.locationCode} ${location.address}`.toLowerCase().includes(search.toLowerCase()));
  const partnerName = (id?: string | null) => partnersQuery.data?.find((item) => item.id === id)?.partnerName ?? (id ? "Đối tác đã phân công" : "Chưa phân công");
  const brandName = (id?: string | null) => brandsQuery.data?.find((item) => item.id === id)?.brandName ?? (id ? "Thương hiệu đã phân công" : "Chưa gắn thương hiệu");
  const refreshLocations = () => void client.invalidateQueries({ queryKey: getListLocationsQueryKey() });

  const submitCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2 || code.trim().length < 2) {
      setNotice({ message: "Tên và mã địa điểm phải có ít nhất 2 ký tự.", error: true });
      return;
    }
    create.mutate({ data: { locationName: name.trim(), locationCode: code.trim(), address: address.trim(), ...(partnerId ? { partnerId } : {}), ...(brandId ? { brandId } : {}) } }, {
      onSuccess: () => {
        refreshLocations(); setCreateOpen(false); setName(""); setCode(""); setAddress(""); setPartnerId(""); setBrandId("");
        setNotice({ message: "Đã tạo địa điểm." });
      },
      onError: (error) => setNotice({ message: `Không thể tạo địa điểm. ${errorText(error)}`, error: true }),
    });
  };

  const saveAssignment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    update.mutate({ id: editing.id, data: { partnerId: editPartnerId || null, brandId: editBrandId || null, status: editStatus as typeof locationStatuses[number] } }, {
      onSuccess: () => {
        refreshLocations(); setEditing(null); setNotice({ message: "Đã cập nhật phân công địa điểm." });
      },
      onError: (error) => setNotice({ message: `Không thể cập nhật phân công. ${errorText(error)}`, error: true }),
    });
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
    <PageHeading eyebrow="Quản trị mạng lưới / địa điểm" title="Địa điểm" description={admin ? "Quản lý các cơ sở được phân công và đồng bộ chi nhánh cũ chưa được gán vào mạng lưới." : "Các địa điểm được phân công cho tài khoản đối tác của bạn."} action={<>
      {admin && <ActionButton kind="secondary" onClick={syncBranches} disabled={sync.isPending} testId="button-sync-legacy"><ArrowDownToLine className="h-4 w-4" /><SubmitLabel pending={sync.isPending}>Đồng bộ chi nhánh cũ</SubmitLabel></ActionButton>}
      {admin && <ActionButton onClick={() => { setNotice({ message: "" }); setCreateOpen(true); }} testId="button-create-location"><Plus className="h-4 w-4" />Thêm địa điểm</ActionButton>}
    </>} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {!admin && !partner ? <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền xem địa điểm"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Địa điểm chỉ hiển thị với Quản trị viên cấp cao và đối tác được phân công.</p></Panel> : (
        <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="font-semibold text-[#2c4547]">Danh mục địa điểm</h2><p className="mt-1 text-xs text-[#82918f]">{locations.length} bản ghi trong phạm vi hiện tại</p></div><label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm địa điểm" aria-label="Tìm địa điểm" data-testid="input-search-locations" /></label></div>
        {locationsQuery.isLoading ? <QueryState loading onRetry={() => void locationsQuery.refetch()} /> : locationsQuery.isError ? <QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} /> : locations.length ? <div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Địa điểm</th><th className="px-5 py-3 font-bold">Đối tác</th><th className="px-5 py-3 font-bold">Thương hiệu</th><th className="px-5 py-3 font-bold">Địa chỉ</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3 font-bold">Mã chi nhánh cũ</th>{admin && <th className="px-5 py-3" />}</tr></thead><tbody className="divide-y divide-[#edf1ef]">{locations.map((location) => <tr key={location.id} data-testid={`location-row-${location.id}`}><td className="px-5 py-4"><p className="font-semibold text-[#2e4648]">{location.locationName}</p><p className="mt-1 font-mono text-[10px] text-[#839492]">{location.locationCode}</p></td><td className="px-5 py-4 text-sm text-[#526c6b]">{partnerName(location.partnerId)}</td><td className="px-5 py-4 text-sm text-[#526c6b]">{brandName(location.brandId)}</td><td className="max-w-[300px] truncate px-5 py-4 text-xs text-[#718481]">{location.address || "Chưa có địa chỉ"}</td><td className="px-5 py-4"><StatusTag value={location.status} /></td><td className="px-5 py-4 font-mono text-xs text-[#718481]">{location.legacyBranchId ?? "—"}</td>{admin && <td className="px-5 py-4 text-right"><button className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]" onClick={() => { setEditing(location); setEditPartnerId(location.partnerId ?? ""); setEditBrandId(location.brandId ?? ""); setEditStatus(location.status); }} data-testid={`button-edit-assignment-${location.id}`}><Settings2 className="h-3.5 w-3.5" />Phân công</button></td>}</tr>)}</tbody></table></div> : <QueryState loading={false} onRetry={() => void locationsQuery.refetch()} empty emptyTitle={search ? "Không tìm thấy địa điểm phù hợp" : "Chưa có địa điểm trong phạm vi này"} />}
      </Panel>
    )}
    {createOpen && <Dialog title="Tạo địa điểm" onClose={() => setCreateOpen(false)}><form noValidate onSubmit={submitCreate} className="space-y-4">
      <p className="text-sm leading-6 text-[#718381]">Thêm hồ sơ địa điểm vào mạng lưới. Tích hợp danh mục thương hiệu hiện chưa khả dụng.</p>
      <FormField label="Tên địa điểm"><input required minLength={2} maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className={textInputClass()} placeholder="Tên cơ sở" data-testid="input-location-name" /></FormField>
      <FormField label="Mã địa điểm"><input required minLength={2} maxLength={50} value={code} onChange={(event) => setCode(event.target.value)} className={`${textInputClass()} font-mono uppercase`} placeholder="MA-DIA-DIEM" data-testid="input-location-code" /></FormField>
      <FormField label="Địa chỉ"><input maxLength={500} value={address} onChange={(event) => setAddress(event.target.value)} className={textInputClass()} placeholder="Đường, quận/huyện, tỉnh/thành phố" data-testid="input-location-address" /></FormField>
      <FormField label="Phân công đối tác" hint="Không bắt buộc. Có thể phân công địa điểm sau."><select value={partnerId} onChange={(event) => setPartnerId(event.target.value)} className={textInputClass()} data-testid="select-location-partner"><option value="">Để trống, chưa phân công</option>{(partnersQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.partnerName} · {item.partnerCode}</option>)}</select></FormField>
      <FormField label="Gắn thương hiệu"><select value={brandId} onChange={(event) => setBrandId(event.target.value)} className={textInputClass()} data-testid="select-location-brand"><option value="">Chưa gắn thương hiệu</option>{(brandsQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.brandName} · {item.brandCode}</option>)}</select></FormField>
      {partnersQuery.isError && <Feedback message="Không thể tải danh sách đối tác. Hãy thử lại trước khi phân công." error />}
      {brandsQuery.isError && <Feedback message="Không thể tải danh sách thương hiệu. Hãy thử lại trước khi gắn thương hiệu." error />}
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setCreateOpen(false)}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending || partnersQuery.isLoading || partnersQuery.isError} testId="button-submit-location"><SubmitLabel pending={create.isPending}>Tạo địa điểm</SubmitLabel></ActionButton></div>
    </form></Dialog>}
    {editing && <Dialog title="Cập nhật phân công địa điểm" onClose={() => setEditing(null)}><form noValidate onSubmit={saveAssignment} className="space-y-4">
      <div className="rounded-lg bg-[#f2f7f5] p-3"><p className="font-semibold text-[#30494a]">{editing.locationName}</p><p className="mt-1 font-mono text-[10px] text-[#82918f]">{editing.locationCode}</p></div>
      <FormField label="Đối tác"><select value={editPartnerId} onChange={(event) => setEditPartnerId(event.target.value)} className={textInputClass()} data-testid="select-edit-location-partner"><option value="">Chưa phân công</option>{(partnersQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.partnerName} · {item.partnerCode}</option>)}</select></FormField>
      <FormField label="Thương hiệu"><select value={editBrandId} onChange={(event) => setEditBrandId(event.target.value)} className={textInputClass()} data-testid="select-edit-location-brand"><option value="">Chưa gắn thương hiệu</option>{(brandsQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.brandName} · {item.brandCode}</option>)}</select></FormField>
      <FormField label="Trạng thái"><select value={editStatus} onChange={(event) => setEditStatus(event.target.value)} className={textInputClass()} data-testid="select-edit-location-status">{locationStatuses.map((status) => <option key={status} value={status}>{({ unassigned: "Chưa phân công", active: "Đang hoạt động", suspended: "Tạm ngưng", maintenance: "Bảo trì" })[status]}</option>)}</select></FormField>
      <div className="flex items-center gap-2 rounded-lg border border-[#e2eae7] p-3 text-xs text-[#778986]"><Link2 className="h-4 w-4 shrink-0 text-[#548782]" />Đối tác và thương hiệu được lưu độc lập trên hồ sơ địa điểm.</div>
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setEditing(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending} testId="button-save-location-assignment"><SubmitLabel pending={update.isPending}>Lưu phân công</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </Module>;
}

export default LocationsPage;
