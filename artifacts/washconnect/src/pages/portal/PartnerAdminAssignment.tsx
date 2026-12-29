import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, UserRoundCog } from "lucide-react";
import {
  getListAccessRolesQueryKey,
  getListAccessUsersQueryKey,
  useAssignUserRole,
  useListAccessRoles,
  useListAccessUsers,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { Dialog, errorText, Feedback, FormField, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

export function PartnerAdminAssignment({ partnerId, partnerName, auth }: { partnerId: string; partnerName: string; auth?: PortalAuthContext }) {
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [roleCode, setRoleCode] = useState("");
  const { notice, setNotice } = useNotice();
  const client = useQueryClient();
  const isAdmin = auth?.roles.some((role) => role.portalType === "super_admin") ?? false;
  const authorized = isAdmin;
  const usersQuery = useListAccessUsers({ query: { queryKey: getListAccessUsersQueryKey(), enabled: open && authorized } });
  const rolesQuery = useListAccessRoles({ query: { queryKey: getListAccessRolesQueryKey(), enabled: open && authorized } });
  const assign = useAssignUserRole();
  const partnerAdminRoles = (rolesQuery.data ?? []).filter((role) =>
    role.scopeType.toUpperCase() === "PARTNER" && /partner.*admin|admin.*partner/i.test(`${role.code} ${role.name}`));
  if (!authorized) return null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!userId || !roleCode) {
      setNotice({ message: "Chọn một người dùng và vai trò Partner Admin.", error: true });
      return;
    }
    assign.mutate({ userId, data: { roleCode, scopeType: "PARTNER", scopeId: partnerId, accessLevel: "ADMIN" } }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getListAccessUsersQueryKey() });
        setOpen(false);
        setNotice({ message: `Đã gán Partner Admin trong phạm vi ${partnerName}.` });
      },
      onError: (e) => setNotice({ message: `Không thể gán Partner Admin. ${errorText(e)}`, error: true }),
    });
  };
  return <>
    <button type="button" onClick={() => { setNotice({ message: "" }); setOpen(true); }} title="Gán quyền quản trị cho người dùng hiện có" className="inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 text-[10px] font-semibold text-[#477b77] hover:bg-[#eef6f3]"><UserRoundCog size={12} />Quản trị đối tác</button>
    {open && <Dialog title={`Gán Partner Admin · ${partnerName}`} onClose={() => setOpen(false)}>
      <form onSubmit={submit} className="space-y-4">
        <p className="rounded-lg border border-[#e1e9e3] bg-[#f5f8f4] p-3 text-[10px] leading-5 text-[#6f8179]">Chỉ gán quyền cho danh tính đã đăng nhập hiện có. Quyền được khóa vào partner đang chọn, không tạo tài khoản mới hoặc cấp phạm vi toàn mạng.</p>
        {usersQuery.isLoading || rolesQuery.isLoading ? <div className="space-y-2 animate-pulse"><div className="h-10 rounded-lg bg-[#edf3ef]" /><div className="h-10 rounded-lg bg-[#edf3ef]" /></div>
          : usersQuery.isError ? <Feedback message="Không thể tải người dùng hiện có." error />
            : rolesQuery.isError ? <Feedback message="Không thể tải danh mục vai trò." error />
              : <>
                <FormField label="Người dùng đã đăng nhập"><select value={userId} onChange={(e) => setUserId(e.target.value)} className={textInputClass()}><option value="">Chọn người dùng</option>{(usersQuery.data ?? []).filter((user) => user.status === "active").map((user) => <option key={user.id} value={user.id}>{user.name} · {user.email}</option>)}</select></FormField>
                <FormField label="Vai trò Partner Admin"><select value={roleCode} onChange={(e) => setRoleCode(e.target.value)} className={textInputClass()}><option value="">Chọn vai trò</option>{partnerAdminRoles.map((role) => <option key={role.code} value={role.code}>{role.name}</option>)}</select></FormField>
                {!partnerAdminRoles.length && <p className="rounded-lg border border-[#eadfbe] bg-[#fff9e9] p-3 text-[10px] text-[#826c3c]">Chưa có vai trò Partner Admin trong danh mục được cấp. Không thể tạo quyền thay thế.</p>}
              </>}
        {notice.message && <Feedback message={notice.message} error={notice.error} />}
        <div className="flex justify-end gap-2 border-t border-[#e7eee9] pt-3"><button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-[#d8e4dd] px-3 py-2 text-xs font-semibold text-[#647a72]">Đóng</button><button type="submit" disabled={!partnerAdminRoles.length || !userId || !roleCode || assign.isPending} className="inline-flex items-center gap-2 rounded-lg bg-[#276f68] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><KeyRound size={13} />{assign.isPending ? "Đang gán…" : "Gán quyền theo phạm vi"}</button></div>
      </form>
    </Dialog>}
  </>;
}
