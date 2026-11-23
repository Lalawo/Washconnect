import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListStandardServiceCatalogItemsQueryKey,
  useCreateStandardServiceCatalogItem,
  useListStandardServiceCatalogItems,
  useUpdateStandardServiceCatalogItem,
  type ServiceCatalogItem,
  type ServiceCatalogItemInput,
} from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Check, Edit3, Plus, X } from "lucide-react";

type EditorItem = ServiceCatalogItem | null;

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "") : "Không thể lưu danh mục.";

export default function StandardServiceCatalogPanel() {
  const queryClient = useQueryClient();
  const catalogQuery = useListStandardServiceCatalogItems();
  const createMutation = useCreateStandardServiceCatalogItem();
  const updateMutation = useUpdateStandardServiceCatalogItem();
  const [editing, setEditing] = useState<EditorItem>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<ServiceCatalogItemInput>({
    code: "",
    itemType: "service",
    name: "",
    description: "",
  });
  const [status, setStatus] = useState<"active" | "suspended">("active");
  const [message, setMessage] = useState("");
  const busy = createMutation.isPending || updateMutation.isPending;
  const items = catalogQuery.data ?? [];

  const openCreate = () => {
    setEditing(null);
    setForm({ code: "", itemType: "service", name: "", description: "" });
    setStatus("active");
    setMessage("");
    setEditorOpen(true);
  };
  const openEdit = (item: ServiceCatalogItem) => {
    setEditing(item);
    setForm({ code: item.code, itemType: item.itemType, name: item.name, description: item.description });
    setStatus(item.status);
    setMessage("");
    setEditorOpen(true);
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (form.code.trim().length < 2 || form.name.trim().length < 2) {
      setMessage("Nhập mã và tên có ít nhất 2 ký tự.");
      return;
    }
    try {
      if (editing) {
        await updateMutation.mutateAsync({
          id: editing.id,
          data: { name: form.name.trim(), description: form.description?.trim() ?? "", status },
        });
      } else {
        await createMutation.mutateAsync({
          data: { ...form, code: form.code.trim().toUpperCase(), name: form.name.trim(), description: form.description?.trim() ?? "" },
        });
      }
      await queryClient.invalidateQueries({ queryKey: getListStandardServiceCatalogItemsQueryKey() });
      setEditorOpen(false);
      setMessage("");
    } catch (error) {
      setMessage(errorMessage(error));
    }
  };

  return (
    <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.14em] text-blue-700">Dữ liệu trung tâm · Super Admin</p>
          <h2 className="mt-1 text-lg font-semibold text-slate-900">Danh mục dịch vụ và tiện ích chuẩn</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">Tên, mô tả và trạng thái thuộc danh mục dùng chung toàn mạng lưới. Giá bán không được lưu trong danh mục này.</p>
        </div>
        <Button onClick={openCreate} className="gap-2 bg-blue-700 text-white hover:bg-blue-800" data-testid="button-create-standard-catalog-item">
          <Plus className="h-4 w-4" /> Thêm dịch vụ / tiện ích
        </Button>
      </div>
      {message && !editorOpen && <p role="status" className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-800">{message}</p>}
      {catalogQuery.isError ? (
        <div role="alert" className="p-5 text-sm text-rose-700">{errorMessage(catalogQuery.error)}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[660px] text-left text-sm">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-3">Mục dùng chung</th><th className="px-4 py-3">Loại</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3 text-right">Thao tác</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {catalogQuery.isLoading ? (
                <tr><td colSpan={4} className="p-8 text-center text-slate-500">Đang tải danh mục…</td></tr>
              ) : items.length ? items.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3"><p className="font-medium text-slate-900">{item.name}</p><p className="mt-0.5 text-[11px] text-slate-500"><span className="font-mono">{item.code}</span>{item.description && ` · ${item.description}`}</p></td>
                  <td className="px-4 py-3"><Badge variant="outline">{item.itemType === "service" ? "Dịch vụ" : "Tiện ích"}</Badge></td>
                  <td className="px-4 py-3"><Badge className={item.status === "active" ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-50" : "bg-slate-100 text-slate-600 hover:bg-slate-100"}>{item.status === "active" ? "Đang hoạt động" : "Tạm ngưng"}</Badge></td>
                  <td className="px-4 py-3 text-right"><Button size="icon" variant="ghost" onClick={() => openEdit(item)} aria-label={`Sửa ${item.name}`} data-testid={`button-edit-standard-item-${item.id}`}><Edit3 className="h-4 w-4" /></Button></td>
                </tr>
              )) : (
                <tr><td colSpan={4} className="p-8 text-center text-sm text-slate-500">Chưa có dịch vụ hoặc tiện ích trong danh mục chung.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <CardContent className="border-t border-slate-100 py-3 text-[11px] text-slate-500">Đối tác chỉ chọn các mục đang hoạt động; việc bật tại trạm được quản lý riêng trong cấu hình trạm.</CardContent>

      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditorOpen(false); }}>
          <form onSubmit={(event) => void save(event)} role="dialog" aria-modal="true" className="max-h-[92dvh] w-full max-w-xl space-y-4 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-start justify-between">
              <div><h3 className="text-lg font-semibold text-slate-900">{editing ? "Sửa mục danh mục" : "Thêm mục danh mục"}</h3><p className="mt-1 text-xs text-slate-500">Thông tin này được chia sẻ cho mọi trạm.</p></div>
              <button type="button" onClick={() => setEditorOpen(false)} aria-label="Đóng" className="rounded p-1.5 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </div>
            {!editing && <label className="block space-y-1.5 text-[11px] font-medium text-slate-500">Mã danh mục<Input value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))} maxLength={50} required data-testid="input-standard-item-code" /></label>}
            <label className="block space-y-1.5 text-[11px] font-medium text-slate-500">Loại mục
              <select value={form.itemType} disabled={Boolean(editing)} onChange={(event) => setForm((current) => ({ ...current, itemType: event.target.value as ServiceCatalogItemInput["itemType"] }))} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-standard-item-type"><option value="service">Dịch vụ</option><option value="amenity">Tiện ích</option></select>
            </label>
            <label className="block space-y-1.5 text-[11px] font-medium text-slate-500">Tên<Input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} maxLength={200} required data-testid="input-standard-item-name" /></label>
            <label className="block space-y-1.5 text-[11px] font-medium text-slate-500">Mô tả<Input value={form.description ?? ""} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} maxLength={1000} data-testid="input-standard-item-description" /></label>
            {editing && <label className="block space-y-1.5 text-[11px] font-medium text-slate-500">Trạng thái
              <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-standard-item-status"><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select>
            </label>}
            {message && <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-800">{message}</p>}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>Hủy</Button><Button type="submit" disabled={busy} className="gap-2 bg-blue-700 text-white hover:bg-blue-800" data-testid="button-save-standard-item"><Check className="h-4 w-4" />{busy ? "Đang lưu…" : "Lưu danh mục"}</Button></div>
          </form>
        </div>
      )}
    </Card>
  );
}
