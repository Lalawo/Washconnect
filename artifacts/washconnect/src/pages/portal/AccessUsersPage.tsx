import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Search, ShieldCheck, UserRoundCog } from "lucide-react";
import {
  getListAccessRolesQueryKey,
  getListAccessUsersQueryKey,
  getListBrandsQueryKey,
  getListLocationsQueryKey,
  getListOrganizationsQueryKey,
  getListPartnersQueryKey,
  useAssignUserRole,
  useListAccessRoles,
  useListAccessUsers,
  useListBrands,
  useListLocations,
  useListOrganizations,
  useListPartners,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, roleLabel, scopeLabel, StatusTag, SubmitLabel, isSuperAdmin, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";

const scopeTypes = ["PLATFORM", "ORGANIZATION", "PARTNER", "BRAND", "LOCATION"] as const;
const accessLevels = ["ADMIN", "MANAGE", "VIEW"] as const;

export function AccessUsersPage({ authContext }: { authContext?: PortalAuthContext }) {
  const client = useQueryClient();
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const usersQuery = useListAccessUsers({ query: { queryKey: getListAccessUsersQueryKey(), enabled: admin } });
  const rolesQuery = useListAccessRoles({ query: { queryKey: getListAccessRolesQueryKey(), enabled: admin } });
  const organizationsQuery = useListOrganizations({ query: { queryKey: getListOrganizationsQueryKey(), enabled: admin } });
  const partnersQuery = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin } });
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: admin } });
  const brandsQuery = useListBrands({ query: { queryKey: getListBrandsQueryKey(), enabled: admin } });
  const assign = useAssignUserRole();
  const [search, setSearch] = useState("");
  const [selectedUser, setSelectedUser] = useState<{ id: string; name: string; email: string } | null>(null);
  const [roleCode, setRoleCode] = useState("");
  const [scopeType, setScopeType] = useState<(typeof scopeTypes)[number]>("PARTNER");
  const [scopeId, setScopeId] = useState("");
  const [accessLevel, setAccessLevel] = useState<(typeof accessLevels)[number]>("VIEW");
  const { notice, setNotice } = useNotice();
  const users = (usersQuery.data ?? []).filter((user) => `${user.name} ${user.email} ${user.roles.join(" ")}`.toLowerCase().includes(search.toLowerCase()));
  const selectedRole = rolesQuery.data?.find((role) => role.code === roleCode);
  const scopeLoading =
    (scopeType === "ORGANIZATION" && organizationsQuery.isLoading) ||
    (scopeType === "PARTNER" && partnersQuery.isLoading) ||
    (scopeType === "BRAND" && brandsQuery.isLoading) ||
    (scopeType === "LOCATION" && locationsQuery.isLoading);
  const scopeError =
    (scopeType === "ORGANIZATION" && organizationsQuery.isError) ||
    (scopeType === "PARTNER" && partnersQuery.isError) ||
    (scopeType === "BRAND" && brandsQuery.isError) ||
    (scopeType === "LOCATION" && locationsQuery.isError);
  const scopeOptions =
    scopeType === "ORGANIZATION"
      ? (organizationsQuery.data ?? []).map((item) => ({ id: item.id, label: `${item.organizationName} · ${item.organizationCode}` }))
      : scopeType === "PARTNER"
        ? (partnersQuery.data ?? []).map((item) => ({ id: item.id, label: `${item.partnerName} · ${item.partnerCode}` }))
        : scopeType === "BRAND"
          ? (brandsQuery.data ?? []).map((item) => ({ id: item.id, label: `${item.brandName} · ${item.brandCode}` }))
          : scopeType === "LOCATION"
          ? (locationsQuery.data ?? []).map((item) => ({ id: item.id, label: `${item.locationName} · ${item.locationCode}` }))
          : [];

  const openAssign = (user: { id: string; name: string; email: string }) => {
    setSelectedUser(user);
    const defaultRole = rolesQuery.data?.find((role) => role.scopeType === "PARTNER") ?? rolesQuery.data?.[0];
    setRoleCode(defaultRole?.code ?? "");
    setScopeType((defaultRole?.scopeType as (typeof scopeTypes)[number]) ?? "PARTNER");
    setScopeId("");
    setAccessLevel("VIEW");
    setNotice({ message: "" });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedUser || !roleCode || (scopeType !== "PLATFORM" && !scopeId.trim())) {
      setNotice({ message: scopeType === "PLATFORM" ? "Hãy chọn vai trò." : "Hãy chọn vai trò và nhập mã định danh phạm vi.", error: true });
      return;
    }
    assign.mutate({
      userId: selectedUser.id,
      data: { roleCode, scopeType, ...(scopeType !== "PLATFORM" ? { scopeId: scopeId.trim() } : {}), accessLevel },
    }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getListAccessUsersQueryKey() });
        setNotice({ message: `Đã lưu phân quyền cho ${selectedUser.email}.` });
        setSelectedUser(null);
      },
      onError: (error) => setNotice({ message: `Không thể lưu phân quyền. ${errorText(error)}`, error: true }),
    });
  };

  return <Module>
    <PageHeading eyebrow="Bảo mật / danh tính" title="Người dùng và quyền truy cập" description="Gán vai trò có sẵn trong cổng thông tin cùng phạm vi và cấp quyền cụ thể. Tạo tài khoản do nhà cung cấp danh tính quản lý." />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {!admin ? <Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền quản trị truy cập"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Chỉ Quản trị viên cấp cao mới có thể quản lý vai trò trên cổng thông tin.</p></Panel> : (
      <Panel className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="font-semibold text-[#2c4547]">Người dùng đã đăng nhập</h2><p className="mt-1 text-xs text-[#82918f]">Gán quyền cho danh tính đã tồn tại. Chưa thể tạo tài khoản tại đây.</p></div><label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm tên, email, vai trò" aria-label="Tìm người dùng" data-testid="input-search-users" /></label></div>
        {usersQuery.isLoading || rolesQuery.isLoading ? <QueryState loading onRetry={() => { void usersQuery.refetch(); void rolesQuery.refetch(); }} /> : usersQuery.isError ? <QueryState loading={false} error={usersQuery.error} onRetry={() => void usersQuery.refetch()} /> : rolesQuery.isError ? <QueryState loading={false} error={rolesQuery.error} onRetry={() => void rolesQuery.refetch()} /> : users.length ? <div className="divide-y divide-[#edf1ef]">{users.map((user) => <article key={user.id} className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5" data-testid={`access-user-${user.id}`}><div className="flex min-w-0 items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eaf3f0] text-[#377d76]"><UserRoundCog className="h-5 w-5" /></div><div className="min-w-0"><p className="truncate font-semibold text-[#2e4648]">{user.name || user.email}</p><p className="mt-0.5 truncate text-xs text-[#7c8e8b]">{user.email}</p><div className="mt-2 flex flex-wrap gap-1.5">{user.roles.length ? user.roles.map((role) => <span key={role} className="rounded-md border border-[#dce7e3] bg-[#f6f9f7] px-2 py-1 font-mono text-[10px] text-[#607774]">{roleLabel(role)}</span>) : <span className="text-[11px] text-[#9a8a6d]">Chưa được gán vai trò</span>}</div></div></div><div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end"><StatusTag value={user.status} /><ActionButton kind="secondary" onClick={() => openAssign(user)} testId={`button-assign-role-${user.id}`}><KeyRound className="h-3.5 w-3.5" />Gán vai trò</ActionButton></div></article>)}</div> : <QueryState loading={false} onRetry={() => void usersQuery.refetch()} empty emptyTitle={search ? "Không tìm thấy người dùng phù hợp" : "Chưa có người dùng đã đăng nhập"} />}
      </Panel>
    )}
    {selectedUser && <Dialog title="Gán vai trò cổng thông tin" onClose={() => setSelectedUser(null)}><form noValidate onSubmit={submit} className="space-y-4">
      <div className="rounded-lg bg-[#f2f7f5] p-3"><p className="font-semibold text-[#30494a]">{selectedUser.name || selectedUser.email}</p><p className="mt-1 text-xs text-[#82918f]">{selectedUser.email}</p></div>
      <FormField label="Vai trò có sẵn"><select value={roleCode} onChange={(event) => { const nextRole = rolesQuery.data?.find((role) => role.code === event.target.value); setRoleCode(event.target.value); setScopeType((nextRole?.scopeType as (typeof scopeTypes)[number]) ?? "PARTNER"); setScopeId(""); }} required className={textInputClass()} data-testid="select-access-role"><option value="">Chọn vai trò</option>{(rolesQuery.data ?? []).map((role) => <option key={role.code} value={role.code}>{roleLabel(role.code)} · {role.code}</option>)}</select></FormField>
      <div className="grid gap-3 sm:grid-cols-2"><FormField label="Phạm vi theo vai trò"><select value={selectedRole?.scopeType ?? scopeType} disabled className={textInputClass()} data-testid="select-access-scope">{scopeTypes.map((scope) => <option key={scope} value={scope}>{scopeLabel(scope)}</option>)}</select></FormField><FormField label="Cấp quyền" hint="Chỉ xem: đọc. Quản lý: đọc và cập nhật. Quản trị: toàn quyền trong phạm vi."><select value={accessLevel} onChange={(event) => setAccessLevel(event.target.value as typeof accessLevel)} className={textInputClass()} data-testid="select-access-level">{accessLevels.map((level) => <option key={level} value={level}>{scopeLabel(level)}</option>)}</select></FormField></div>
      {scopeType !== "PLATFORM" && <FormField label="Đối tượng phạm vi" hint="Chọn bản ghi hiện có; chỉ đối tượng này và các địa điểm liên kết mới được phép xem."><select value={scopeId} onChange={(event) => setScopeId(event.target.value)} required className={textInputClass()} data-testid="select-access-scope-id"><option value="">{scopeLoading ? "Đang tải phạm vi…" : "Chọn đối tượng"}</option>{scopeOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></FormField>}
      {scopeError && <Feedback message="Không tải được danh sách phạm vi. Hãy tải lại trang trước khi tiếp tục." error />}
      <div className="flex items-start gap-2 rounded-lg border border-[#e2eae7] p-3 text-xs leading-5 text-[#778986]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#548782]" />Vai trò và phạm vi sẽ được gửi nguyên trạng đến dịch vụ phân quyền. Thao tác này không tạo hoặc mời tài khoản mới.</div>
      {notice.message && <Feedback message={notice.message} error={notice.error} />}
      <div className="flex justify-end gap-2 pt-2"><ActionButton kind="secondary" onClick={() => setSelectedUser(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={assign.isPending || !rolesQuery.data?.length || scopeLoading || scopeError} testId="button-submit-role-assignment"><SubmitLabel pending={assign.isPending}>Lưu vai trò</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </Module>;
}

export default AccessUsersPage;
