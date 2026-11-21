import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Pencil, Plus, Search } from "lucide-react";
import {
  getListOrganizationsQueryKey,
  useCreateOrganization,
  useListOrganizations,
  useUpdateOrganization,
  type Organization,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, formatDate, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";

export function OrganizationsPage({ authContext }: { authContext?: PortalAuthContext }) {
  const client = useQueryClient();
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const list = useListOrganizations({ query: { queryKey: getListOrganizationsQueryKey(), enabled: admin } });
  const create = useCreateOrganization();
  const update = useUpdateOrganization();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Organization | null>(null);
  const [search, setSearch] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [editName, setEditName] = useState("");
  const [editStatus, setEditStatus] = useState("active");
  const { notice, setNotice } = useNotice();
  const organizations = (list.data ?? []).filter((item) => `${item.organizationName} ${item.organizationCode}`.toLowerCase().includes(search.toLowerCase()));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const organizationCode = code.trim();
    const organizationName = name.trim();
    if (organizationCode.length < 2 || organizationName.length < 2) {
      setNotice({ message: "Mã và tên tổ chức phải có ít nhất 2 ký tự.", error: true });
      return;
    }
    create.mutate({ data: { organizationCode, organizationName } }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getListOrganizationsQueryKey() });
        setNotice({ message: "Đã tạo tổ chức." });
        setCode(""); setName(""); setOpen(false);
      },
      onError: (error) => setNotice({ message: `Không thể tạo tổ chức. ${errorText(error)}`, error: true }),
    });
  };

  const openEdit = (organization: Organization) => {
    setNotice({ message: "" });
    setEditing(organization);
    setEditName(organization.organizationName);
    setEditStatus(organization.status);
  };

  const saveEdit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const organizationName = editName.trim();
    if (organizationName.length < 2 || !editing) {
      setNotice({ message: "Tên tổ chức phải có ít nhất 2 ký tự.", error: true });
      return;
    }
    update.mutate(
      { id: editing.id, data: { organizationName, status: editStatus as "active" | "suspended" } },
      {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: getListOrganizationsQueryKey() });
          setEditing(null);
          setNotice({ message: "Đã cập nhật tổ chức." });
        },
        onError: (error) => setNotice({ message: `Không thể cập nhật tổ chức. ${errorText(error)}`, error: true }),
      },
    );
  };

  return (
    <Module>
      <PageHeading eyebrow="Quản trị mạng lưới / danh mục" title="Tổ chức" description="Các đơn vị sở hữu cấp cao nhất trong mạng lưới WashConnect." action={admin ? <ActionButton onClick={() => { setNotice({ message: "" }); setOpen(true); }} testId="button-create-organization"><Plus className="h-4 w-4" />Thêm tổ chức</ActionButton> : undefined} />
      {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
      {!admin ? <AccessGate loading={authQuery.isLoading} /> : (
        <Panel className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div><h2 className="font-semibold text-[#2c4547]">Danh mục tổ chức</h2><p className="mt-1 text-xs text-[#82918f]">Các bản ghi hiện có mà quản trị viên nền tảng được phép xem</p></div>
            <label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm theo tên hoặc mã" aria-label="Tìm tổ chức" data-testid="input-search-organizations" /></label>
          </div>
          {list.isLoading ? <QueryState loading onRetry={() => void list.refetch()} /> : list.isError ? <QueryState loading={false} error={list.error} onRetry={() => void list.refetch()} /> : organizations.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Tổ chức</th><th className="px-5 py-3 font-bold">Mã</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3 font-bold">Ngày tạo</th><th className="px-5 py-3" /></tr></thead>
                <tbody className="divide-y divide-[#edf1ef]">{organizations.map((organization) => <tr key={organization.id} data-testid={`organization-row-${organization.id}`}><td className="px-5 py-4"><div className="font-semibold text-[#2e4648]">{organization.organizationName}</div><div className="mt-1 font-mono text-[10px] text-[#9aa8a5]">{organization.id}</div></td><td className="px-5 py-4 font-mono text-xs text-[#607674]">{organization.organizationCode}</td><td className="px-5 py-4"><StatusTag value={organization.status} /></td><td className="px-5 py-4 text-xs text-[#718481]">{formatDate(organization.createdAt)}</td><td className="px-5 py-4 text-right"><button type="button" onClick={() => openEdit(organization)} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]" data-testid={`button-edit-organization-${organization.id}`}><Pencil className="h-3.5 w-3.5" />Sửa hồ sơ</button></td></tr>)}</tbody>
              </table>
            </div>
          ) : <QueryState loading={false} onRetry={() => void list.refetch()} empty emptyTitle={search ? "Không tìm thấy tổ chức phù hợp" : "Chưa có tổ chức"} />}
        </Panel>
      )}
      {open && <Dialog title="Tạo tổ chức" onClose={() => setOpen(false)}><form noValidate onSubmit={submit} className="space-y-4">
        <p className="text-sm leading-6 text-[#718381]">Tạo hồ sơ sở hữu trong mạng lưới. Có thể liên kết đối tác với tổ chức sau khi tạo.</p>
        <FormField label="Tên tổ chức"><input value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} placeholder="Tên hiển thị trong toàn mạng lưới" data-testid="input-organization-name" /></FormField>
        <FormField label="Mã tổ chức" hint="Từ 2–50 ký tự. Dùng mã định danh nội bộ ổn định."><input value={code} onChange={(event) => setCode(event.target.value)} required minLength={2} maxLength={50} className={`${textInputClass()} font-mono uppercase`} placeholder="MA-TO-CHUC" data-testid="input-organization-code" /></FormField>
        {notice.message && <Feedback message={notice.message} error={notice.error} />}
        <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setOpen(false)}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending} testId="button-submit-organization"><SubmitLabel pending={create.isPending}>Tạo tổ chức</SubmitLabel></ActionButton></div>
      </form></Dialog>}
      {editing && <Dialog title="Cập nhật tổ chức" onClose={() => setEditing(null)}><form noValidate onSubmit={saveEdit} className="space-y-4">
        <div className="rounded-lg bg-[#f2f7f5] px-3 py-2 font-mono text-xs text-[#718481]">{editing.organizationCode}</div>
        <FormField label="Tên tổ chức"><input value={editName} onChange={(event) => setEditName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} data-testid="input-edit-organization-name" /></FormField>
        <FormField label="Trạng thái"><select value={editStatus} onChange={(event) => setEditStatus(event.target.value)} className={textInputClass()} data-testid="select-organization-status"><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setEditing(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending} testId="button-save-organization"><SubmitLabel pending={update.isPending}>Lưu thay đổi</SubmitLabel></ActionButton></div>
      </form></Dialog>}
    </Module>
  );
}

function AccessGate({ loading }: { loading: boolean }) {
  return <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{loading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền quản trị tổ chức"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Trang này chỉ dành cho Quản trị viên cấp cao.</p></Panel>;
}

export default OrganizationsPage;
