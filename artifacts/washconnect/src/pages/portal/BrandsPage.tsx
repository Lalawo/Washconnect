import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Palette, Pencil, Plus, Search } from "lucide-react";
import {
  getListBrandsQueryKey,
  useCreateBrand,
  useListBrands,
  useUpdateBrand,
  type Brand,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, formatDate, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";

export function BrandsPage({ authContext }: { authContext?: PortalAuthContext }) {
  const client = useQueryClient();
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const brandsQuery = useListBrands({ query: { queryKey: getListBrandsQueryKey(), enabled: admin } });
  const create = useCreateBrand();
  const update = useUpdateBrand();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Brand | null>(null);
  const [brandName, setBrandName] = useState("");
  const [brandCode, setBrandCode] = useState("");
  const [editName, setEditName] = useState("");
  const [editStatus, setEditStatus] = useState("active");
  const [search, setSearch] = useState("");
  const { notice, setNotice } = useNotice();
  const brands = (brandsQuery.data ?? []).filter((brand) => `${brand.brandName} ${brand.brandCode}`.toLowerCase().includes(search.toLowerCase()));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = brandName.trim();
    const cleanCode = brandCode.trim();
    if (cleanName.length < 2 || cleanCode.length < 2) {
      setNotice({ message: "Tên và mã thương hiệu cần có ít nhất 2 ký tự.", error: true });
      return;
    }
    create.mutate({ data: { brandName: cleanName, brandCode: cleanCode } }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getListBrandsQueryKey() });
        setNotice({ message: "Đã tạo thương hiệu." });
        setBrandName(""); setBrandCode(""); setOpen(false);
      },
      onError: (error) => setNotice({ message: `Không thể tạo thương hiệu. ${errorText(error)}`, error: true }),
    });
  };

  const openEdit = (brand: Brand) => {
    setNotice({ message: "" });
    setEditing(brand);
    setEditName(brand.brandName);
    setEditStatus(brand.status);
  };

  const saveEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || editName.trim().length < 2) {
      setNotice({ message: "Tên thương hiệu phải có ít nhất 2 ký tự.", error: true });
      return;
    }
    update.mutate(
      { id: editing.id, data: { brandName: editName.trim(), status: editStatus as "active" | "suspended" } },
      {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: getListBrandsQueryKey() });
          setEditing(null);
          setNotice({ message: "Đã cập nhật thương hiệu." });
        },
        onError: (error) => setNotice({ message: `Không thể cập nhật thương hiệu. ${errorText(error)}`, error: true }),
      },
    );
  };

  return <Module>
    <PageHeading eyebrow="Quản trị mạng lưới / danh mục" title="Thương hiệu" description="Tạo danh mục thương hiệu và gắn thương hiệu vào địa điểm để giới hạn quyền truy cập theo Brand." action={admin ? <ActionButton onClick={() => { setNotice({ message: "" }); setOpen(true); }} testId="button-create-brand"><Plus className="h-4 w-4" />Thêm thương hiệu</ActionButton> : undefined} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {!admin ? <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền quản trị thương hiệu"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Danh mục thương hiệu chỉ dành cho Quản trị viên cấp cao.</p></Panel> : (
      <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="font-semibold text-[#2c4547]">Danh mục thương hiệu</h2><p className="mt-1 text-xs text-[#82918f]">{brands.length} thương hiệu trong mạng lưới</p></div><label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm thương hiệu" aria-label="Tìm thương hiệu" data-testid="input-search-brands" /></label></div>
        {brandsQuery.isLoading ? <QueryState loading onRetry={() => void brandsQuery.refetch()} /> : brandsQuery.isError ? <QueryState loading={false} error={brandsQuery.error} onRetry={() => void brandsQuery.refetch()} /> : brands.length ? <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Thương hiệu</th><th className="px-5 py-3 font-bold">Mã</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3 font-bold">Ngày tạo</th><th className="px-5 py-3" /></tr></thead><tbody className="divide-y divide-[#edf1ef]">{brands.map((brand) => <tr key={brand.id} data-testid={`brand-row-${brand.id}`}><td className="px-5 py-4"><div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#eaf3f0] text-[#377d76]"><Palette size={16} /></span><div><p className="font-semibold text-[#2e4648]">{brand.brandName}</p><p className="mt-1 font-mono text-[10px] text-[#9aa8a5]">{brand.id}</p></div></div></td><td className="px-5 py-4 font-mono text-xs text-[#607674]">{brand.brandCode}</td><td className="px-5 py-4"><StatusTag value={brand.status} /></td><td className="px-5 py-4 text-xs text-[#718481]">{formatDate(brand.createdAt)}</td><td className="px-5 py-4 text-right"><button type="button" onClick={() => openEdit(brand)} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]" data-testid={`button-edit-brand-${brand.id}`}><Pencil className="h-3.5 w-3.5" />Sửa</button></td></tr>)}</tbody></table></div> : <QueryState loading={false} onRetry={() => void brandsQuery.refetch()} empty emptyTitle={search ? "Không tìm thấy thương hiệu phù hợp" : "Chưa có thương hiệu"} />}
      </Panel>
    )}
    {open && <Dialog title="Tạo thương hiệu" onClose={() => setOpen(false)}><form noValidate onSubmit={submit} className="space-y-4">
      <p className="text-sm leading-6 text-[#718381]">Sau khi tạo, bạn có thể gắn thương hiệu này vào một hoặc nhiều địa điểm.</p>
      <FormField label="Tên thương hiệu"><input value={brandName} onChange={(event) => setBrandName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} placeholder="Tên thương hiệu" data-testid="input-brand-name" /></FormField>
      <FormField label="Mã thương hiệu"><input value={brandCode} onChange={(event) => setBrandCode(event.target.value)} required minLength={2} maxLength={50} className={`${textInputClass()} font-mono uppercase`} placeholder="MA-THUONG-HIEU" data-testid="input-brand-code" /></FormField>
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setOpen(false)}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending} testId="button-submit-brand"><SubmitLabel pending={create.isPending}>Tạo thương hiệu</SubmitLabel></ActionButton></div>
    </form></Dialog>}
    {editing && <Dialog title="Cập nhật thương hiệu" onClose={() => setEditing(null)}><form noValidate onSubmit={saveEdit} className="space-y-4">
      <div className="rounded-lg bg-[#f2f7f5] px-3 py-2 font-mono text-xs text-[#718481]">{editing.brandCode}</div>
      <FormField label="Tên thương hiệu"><input value={editName} onChange={(event) => setEditName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} data-testid="input-edit-brand-name" /></FormField>
      <FormField label="Trạng thái"><select value={editStatus} onChange={(event) => setEditStatus(event.target.value)} className={textInputClass()} data-testid="select-brand-status"><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>
      <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setEditing(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending} testId="button-save-brand"><SubmitLabel pending={update.isPending}>Lưu thay đổi</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </Module>;
}

export default BrandsPage;
