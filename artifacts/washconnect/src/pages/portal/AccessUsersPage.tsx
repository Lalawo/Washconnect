import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Lock, LockOpen, MailPlus, Search, UserRoundCog, X } from "lucide-react";
import { Link, useSearch } from "wouter";
import {
  getListAccessInvitationsQueryKey,
  getListAccessRolesQueryKey,
  getListAccessUsersQueryKey,
  useAssignUserRole,
  useCreateAccessInvitation,
  useListAccessInvitations,
  useListAccessRoles,
  useListAccessUsers,
  useRevokeAccessInvitation,
  useRevokeUserRole,
  useRevokeUserScope,
  useUpdateAccessUserStatus,
  type AccessInvitation,
  type AccessUser,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { basePath } from "@/auth/clerk";
import { AccessFields, accessIsComplete, defaultAccess, type AccessChoice } from "@/components/portal/AccessForms";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, roleLabel, scopeLabel, StatusTag, SubmitLabel, formatDate, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { RolePermissionsPanel } from "./RolePermissionsPanel";

const views = [
  { id: "users", label: "Người dùng", href: "/access" },
  { id: "invitations", label: "Lời mời", href: "/access?view=invitations" },
  { id: "permissions", label: "Quyền theo vai trò", href: "/access?view=permissions" },
] as const;

type Removal = { user: AccessUser; kind: "role" | "scope"; id: string; label: string };

const scopeText = (scope: { scopeType: string; scopeName: string | null; accessLevel: string }) =>
  `${scope.scopeType === "PLATFORM" ? "Toàn nền tảng" : `${scopeLabel(scope.scopeType)}: ${scope.scopeName ?? "đã xóa"}`} · ${scopeLabel(scope.accessLevel)}`;

export function AccessUsersPage({ authContext }: { authContext?: PortalAuthContext }) {
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const requested = new URLSearchParams(useSearch()).get("view");
  const view = views.find((item) => item.id === requested)?.id ?? "users";
  return <Module>
    <PageHeading eyebrow="Bảo mật / danh tính" title="Người dùng và quyền truy cập" description="Mời người dùng, gán hoặc thu hồi vai trò, khóa tài khoản và chỉnh quyền của từng vai trò." />
    {!admin ? <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền quản trị truy cập"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Chỉ Quản trị viên cấp cao mới có thể quản lý vai trò trên cổng thông tin.</p></Panel> : <>
      <nav className="mb-4 flex flex-wrap gap-1.5" aria-label="Nhóm quản lý truy cập">{views.map((item) => <Link key={item.id} href={item.href} aria-current={view === item.id ? "page" : undefined} className={`rounded-lg px-3.5 py-2 text-xs font-semibold ${view === item.id ? "bg-[#176c70] text-white" : "border border-[#d5e1de] bg-white text-[#496765] hover:bg-[#f0f7f4]"}`} data-testid={`tab-access-${item.id}`}>{item.label}</Link>)}</nav>
      {view === "users" ? <UsersPanel currentUserId={auth?.id} /> : view === "invitations" ? <InvitationsPanel /> : <RolePermissionsPanel />}
    </>}
  </Module>;
}

function UsersPanel({ currentUserId }: { currentUserId?: string }) {
  const client = useQueryClient();
  const usersQuery = useListAccessUsers({ query: { queryKey: getListAccessUsersQueryKey() } });
  const rolesQuery = useListAccessRoles({ query: { queryKey: getListAccessRolesQueryKey() } });
  const assign = useAssignUserRole();
  const revokeRole = useRevokeUserRole();
  const revokeScope = useRevokeUserScope();
  const updateStatus = useUpdateAccessUserStatus();
  const [search, setSearch] = useState("");
  const [assigning, setAssigning] = useState<AccessUser | null>(null);
  const [choice, setChoice] = useState<AccessChoice>(defaultAccess(undefined));
  const [removing, setRemoving] = useState<Removal | null>(null);
  const [locking, setLocking] = useState<AccessUser | null>(null);
  const [reason, setReason] = useState("");
  const { notice, setNotice } = useNotice();
  const users = (usersQuery.data ?? []).filter((user) =>
    `${user.name} ${user.email} ${user.roles.map((role) => `${role} ${roleLabel(role)}`).join(" ")} ${user.scopes.map((scope) => scope.scopeName).join(" ")}`.toLowerCase().includes(search.trim().toLowerCase()));
  const done = (message: string) => {
    void client.invalidateQueries({ queryKey: getListAccessUsersQueryKey() });
    setNotice({ message });
  };
  const failed = (error: unknown) => setNotice({ message: errorText(error), error: true });

  const submitAssign = (event: FormEvent) => {
    event.preventDefault();
    if (!assigning || !accessIsComplete(choice)) { setNotice({ message: "Hãy chọn vai trò và đối tượng áp dụng.", error: true }); return; }
    const { scopeId, ...rest } = choice;
    assign.mutate({ userId: assigning.id, data: { ...rest, ...(scopeId ? { scopeId } : {}) } }, {
      onSuccess: () => { done(`Đã gán vai trò cho ${assigning.email}.${assigning.status === "suspended" ? " Tài khoản vẫn đang khóa." : ""}`); setAssigning(null); },
      onError: failed,
    });
  };
  const confirmRemoval = () => {
    if (!removing) return;
    const options = { onSuccess: () => { done(`Đã thu hồi ${removing.label} của ${removing.user.email}.`); setRemoving(null); }, onError: failed };
    if (removing.kind === "role") revokeRole.mutate({ userId: removing.user.id, roleCode: removing.id }, options);
    else revokeScope.mutate({ userId: removing.user.id, scopeId: removing.id }, options);
  };
  const submitStatus = (event: FormEvent) => {
    event.preventDefault();
    if (!locking) return;
    if (reason.trim().length < 3) { setNotice({ message: "Cần nhập lý do, ít nhất 3 ký tự.", error: true }); return; }
    const status = locking.status === "suspended" ? "active" as const : "suspended" as const;
    updateStatus.mutate({ userId: locking.id, data: { status, reason: reason.trim() } }, {
      onSuccess: () => { done(status === "suspended" ? `Đã khóa ${locking.email}.` : `Đã mở khóa ${locking.email}.`); setLocking(null); },
      onError: failed,
    });
  };
  const open = (action: () => void) => { setNotice({ message: "" }); action(); };
  const dialogNotice = notice.error ? <Feedback message={notice.message} error /> : null;
  const dialogOpen = Boolean(assigning || removing || locking);

  return <>
    {notice.message && !dialogOpen && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    <Panel className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div><h2 className="font-semibold text-[#2c4547]">Người dùng đã đăng nhập</h2><p className="mt-1 text-xs text-[#82918f]">Người chưa có tài khoản: gửi lời mời trong mục Lời mời.</p></div>
        <label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm tên, email, vai trò, phạm vi" aria-label="Tìm người dùng" data-testid="input-search-users" /></label>
      </div>
      {usersQuery.isLoading || rolesQuery.isLoading ? <QueryState loading onRetry={() => void usersQuery.refetch()} />
        : usersQuery.isError || rolesQuery.isError ? <QueryState loading={false} error={usersQuery.error ?? rolesQuery.error} onRetry={() => { void usersQuery.refetch(); void rolesQuery.refetch(); }} />
          : !users.length ? <QueryState loading={false} onRetry={() => void usersQuery.refetch()} empty emptyTitle={search ? "Không tìm thấy người dùng phù hợp" : "Chưa có người dùng đã đăng nhập"} />
            : <div className="divide-y divide-[#edf1ef]">{users.map((user) => <article key={user.id} className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5" data-testid={`access-user-${user.id}`}>
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eaf3f0] text-[#377d76]"><UserRoundCog className="h-5 w-5" /></div>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-[#2e4648]">{user.name || user.email}</p>
                  <p className="mt-0.5 truncate text-xs text-[#7c8e8b]">{user.email}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">{user.roles.length ? user.roles.map((role) => <Chip key={role} strong label={roleLabel(role)} remove={`Thu hồi vai trò ${roleLabel(role)}`} onRemove={() => open(() => setRemoving({ user, kind: "role", id: role, label: `vai trò ${roleLabel(role)}` }))} testId={`button-revoke-role-${user.id}-${role}`} />) : <span className="text-[11px] text-[#9a8a6d]">Chưa được gán vai trò</span>}</div>
                  {user.scopes.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{user.scopes.map((scope) => <Chip key={scope.id} label={scopeText(scope)} remove={`Thu hồi phạm vi ${scope.scopeName ?? ""}`} onRemove={() => open(() => setRemoving({ user, kind: "scope", id: scope.id, label: `phạm vi ${scope.scopeName ?? scopeLabel(scope.scopeType)}` }))} testId={`button-revoke-scope-${scope.id}`} />)}</div>}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                <StatusTag value={user.status} />
                <ActionButton kind="secondary" onClick={() => open(() => { setChoice(defaultAccess(rolesQuery.data)); setAssigning(user); })} testId={`button-assign-role-${user.id}`}><KeyRound className="h-3.5 w-3.5" />Gán vai trò</ActionButton>
                {user.status !== "pending" && user.id !== currentUserId && <ActionButton kind="secondary" onClick={() => open(() => { setReason(""); setLocking(user); })} testId={`button-lock-${user.id}`}>{user.status === "suspended" ? <><LockOpen className="h-3.5 w-3.5" />Mở khóa</> : <><Lock className="h-3.5 w-3.5" />Khóa</>}</ActionButton>}
              </div>
            </article>)}</div>}
    </Panel>

    {assigning && <Dialog title="Gán vai trò" onClose={() => setAssigning(null)}><form noValidate onSubmit={submitAssign} className="space-y-4">
      <Person user={assigning} />
      <AccessFields roles={rolesQuery.data ?? []} value={choice} onChange={setChoice} />
      {dialogNotice}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setAssigning(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={assign.isPending} testId="button-submit-role-assignment"><SubmitLabel pending={assign.isPending}>Lưu vai trò</SubmitLabel></ActionButton></div>
    </form></Dialog>}

    {removing && <Dialog title="Thu hồi quyền" onClose={() => setRemoving(null)}><div className="space-y-4">
      <Person user={removing.user} />
      <p className="text-sm leading-6 text-[#4c6462]">Thu hồi <b>{removing.label}</b>? Người này mất quyền ngay ở thao tác tiếp theo. Bạn có thể gán lại sau.{removing.kind === "role" && " Phạm vi dữ liệu chỉ dùng cho vai trò này cũng được thu hồi."}</p>
      {dialogNotice}
      <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setRemoving(null)}>Hủy</ActionButton><ActionButton onClick={confirmRemoval} disabled={revokeRole.isPending || revokeScope.isPending} testId="button-confirm-revoke"><SubmitLabel pending={revokeRole.isPending || revokeScope.isPending}>Thu hồi</SubmitLabel></ActionButton></div>
    </div></Dialog>}

    {locking && <Dialog title={locking.status === "suspended" ? "Mở khóa tài khoản" : "Khóa tài khoản"} onClose={() => setLocking(null)}><form noValidate onSubmit={submitStatus} className="space-y-4">
      <Person user={locking} />
      <p className="text-sm leading-6 text-[#4c6462]">{locking.status === "suspended" ? "Người này dùng lại được các vai trò và phạm vi đang có." : "Người này không mở được cổng nào cho đến khi được mở khóa. Vai trò và phạm vi vẫn được giữ."}</p>
      <FormField label="Lý do" hint="Lý do được ghi vào nhật ký hệ thống."><textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={3} className={textInputClass()} data-testid="input-lock-reason" /></FormField>
      {dialogNotice}
      <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setLocking(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={updateStatus.isPending} testId="button-confirm-lock"><SubmitLabel pending={updateStatus.isPending}>{locking.status === "suspended" ? "Mở khóa" : "Khóa tài khoản"}</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </>;
}

function Chip({ label, remove, onRemove, testId, strong = false }: { label: string; remove: string; onRemove: () => void; testId: string; strong?: boolean }) {
  return <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] ${strong ? "border-[#cfe0db] bg-[#eef6f3] font-semibold text-[#35615d]" : "border-[#e2eae7] bg-white text-[#6b807d]"}`}>{label}<button type="button" onClick={onRemove} aria-label={remove} title={remove} className="rounded p-0.5 text-[#8b9d9a] hover:bg-[#fbe9e4] hover:text-[#a44e3d]" data-testid={testId}><X className="h-3 w-3" /></button></span>;
}

function Person({ user }: { user: AccessUser }) {
  return <div className="rounded-lg bg-[#f2f7f5] p-3"><p className="font-semibold text-[#30494a]">{user.name || user.email}</p><p className="mt-1 text-xs text-[#82918f]">{user.email}</p></div>;
}

const invitationLabels: Record<AccessInvitation["status"], string> = { pending: "Đang chờ", accepted: "Đã nhận", revoked: "Đã hủy", expired: "Hết hạn" };

function InvitationsPanel() {
  const client = useQueryClient();
  const list = useListAccessInvitations({ query: { queryKey: getListAccessInvitationsQueryKey() } });
  const rolesQuery = useListAccessRoles({ query: { queryKey: getListAccessRolesQueryKey() } });
  const create = useCreateAccessInvitation();
  const revoke = useRevokeAccessInvitation();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [choice, setChoice] = useState<AccessChoice>(defaultAccess(undefined));
  const { notice, setNotice } = useNotice();
  const signUpLink = `${window.location.origin}${basePath}/sign-up`;
  const refresh = () => void client.invalidateQueries({ queryKey: getListAccessInvitationsQueryKey() });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim()) || !accessIsComplete(choice)) { setNotice({ message: "Hãy nhập email hợp lệ, chọn vai trò và đối tượng áp dụng.", error: true }); return; }
    const { scopeId, ...rest } = choice;
    create.mutate({ data: { email: email.trim(), ...rest, ...(scopeId ? { scopeId } : {}) } }, {
      onSuccess: (invitation) => { refresh(); setOpen(false); setNotice({ message: `Đã tạo lời mời cho ${invitation.email}. Hãy gửi liên kết đăng ký cho người này.` }); },
      onError: (error) => setNotice({ message: errorText(error), error: true }),
    });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(signUpLink);
      setNotice({ message: "Đã sao chép liên kết đăng ký." });
    } catch { setNotice({ message: `Không sao chép được. Liên kết: ${signUpLink}`, error: true }); }
  };

  return <>
    {notice.message && !open && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    <Panel className="mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="max-w-2xl text-xs leading-5 text-[#5f7673]">Hệ thống không tự gửi email. Sau khi tạo lời mời, hãy gửi liên kết đăng ký cho người được mời. Quyền có hiệu lực khi họ đăng nhập bằng đúng email này và đã xác minh email.<span className="mt-1 block break-all font-mono text-[11px] text-[#35615d]">{signUpLink}</span></p>
      <div className="flex shrink-0 gap-2"><ActionButton kind="secondary" onClick={() => void copy()} testId="button-copy-signup">Sao chép liên kết</ActionButton><ActionButton onClick={() => { setNotice({ message: "" }); setEmail(""); setChoice(defaultAccess(rolesQuery.data)); setOpen(true); }} disabled={!rolesQuery.data} testId="button-create-invitation"><MailPlus className="h-4 w-4" />Mời người dùng</ActionButton></div>
    </Panel>
    <Panel className="overflow-hidden">
      {list.isLoading ? <QueryState loading onRetry={() => void list.refetch()} /> : list.isError ? <QueryState loading={false} error={list.error} onRetry={() => void list.refetch()} />
        : !list.data?.length ? <QueryState loading={false} onRetry={() => void list.refetch()} empty emptyTitle="Chưa có lời mời nào" />
          : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left">
            <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-5 py-3">Email</th><th className="px-5 py-3">Vai trò và phạm vi</th><th className="px-5 py-3">Trạng thái</th><th className="px-5 py-3">Hết hạn</th><th className="px-5 py-3" /></tr></thead>
            <tbody className="divide-y divide-[#edf1ef]">{list.data.map((item) => <tr key={item.id} data-testid={`invitation-${item.id}`}>
              <td className="px-5 py-3.5 text-xs font-semibold text-[#2e4648]">{item.email}<span className="mt-0.5 block text-[11px] font-normal text-[#879591]">{item.invitedByName ? `${item.invitedByName} mời` : "Mời"} ngày {formatDate(item.createdAt)}</span></td>
              <td className="px-5 py-3.5 text-xs text-[#4c6462]">{roleLabel(item.roleCode)}<span className="mt-0.5 block text-[11px] text-[#879591]">{scopeText(item)}</span></td>
              <td className="px-5 py-3.5 text-xs font-semibold text-[#4c6462]">{invitationLabels[item.status]}</td>
              <td className="px-5 py-3.5 text-xs text-[#718481]">{formatDate(item.expiresAt)}</td>
              <td className="px-5 py-3.5 text-right">{item.status === "pending" && <ActionButton kind="quiet" disabled={revoke.isPending} onClick={() => revoke.mutate({ id: item.id }, { onSuccess: () => { refresh(); setNotice({ message: `Đã hủy lời mời ${item.email}.` }); }, onError: (error) => { refresh(); setNotice({ message: errorText(error), error: true }); } })} testId={`button-revoke-invitation-${item.id}`}>Hủy lời mời</ActionButton>}</td>
            </tr>)}</tbody>
          </table></div>}
    </Panel>
    {open && <Dialog title="Mời người dùng" onClose={() => setOpen(false)}><form noValidate onSubmit={submit} className="space-y-4">
      <FormField label="Email"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} className={textInputClass()} placeholder="ten@congty.vn" data-testid="input-invitation-email" /></FormField>
      <AccessFields roles={rolesQuery.data ?? []} value={choice} onChange={setChoice} />
      {notice.error && <Feedback message={notice.message} error />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setOpen(false)}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending} testId="button-submit-invitation"><SubmitLabel pending={create.isPending}>Tạo lời mời</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </>;
}

export default AccessUsersPage;
