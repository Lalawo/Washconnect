import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetRolePermissionMatrixQueryKey, useGetRolePermissionMatrix, useUpdateRolePermissions } from "@workspace/api-client-react";
import { ActionButton, errorText, Feedback, Panel, QueryState, roleLabel, scopeLabel, SubmitLabel, useNotice } from "@/components/portal/PortalPrimitives";

const moduleLabels: Record<string, string> = {
  portal: "Cổng truy cập", tenancy: "Tổ chức, đối tác, trạm", access: "Người dùng và quyền", audit: "Nhật ký", branches: "Chi nhánh",
  operations: "Vận hành", cash: "Tiền mặt", incidents: "Sự cố", devices: "Thiết bị", customers: "Khách hàng", vehicles: "Xe",
  staff: "Nhân sự", reports: "Báo cáo", payment_config: "Cấu hình thanh toán", franchise: "Nhượng quyền", technician: "Kỹ thuật",
};

const permissionLabels: Record<string, string> = {
  "portal.access": "Mở cổng được giao",
  "tenancy.read": "Xem tổ chức, đối tác và trạm trong phạm vi",
  "tenancy.write": "Sửa hồ sơ đối tác và trạm trong phạm vi",
  "access.manage": "Quản lý người dùng và vai trò",
  "audit.read": "Xem nhật ký trong phạm vi",
  "branches.read": "Xem chi nhánh được giao",
  "operations.read": "Xem lượt rửa và đơn rửa",
  "operations.write": "Cập nhật lượt rửa và đơn rửa",
  "operations.exit_override": "Cho xe ra khi còn vướng điều kiện, có ghi lý do",
  "cash.manage": "Thu tiền mặt, mở và chốt ca",
  "incidents.read": "Xem sự cố",
  "incidents.write": "Báo sự cố và bình luận",
  "incidents.manage": "Phân công và xử lý sự cố",
  "devices.read": "Xem thiết bị",
  "devices.manage": "Quản lý thiết bị và bảo trì",
  "customers.read": "Xem khách hàng",
  "customers.write": "Thêm và sửa khách hàng",
  "customers.export": "Xuất dữ liệu cá nhân của khách hàng",
  "vehicles.read": "Xem hồ sơ xe",
  "vehicles.write": "Thêm và sửa hồ sơ xe",
  "staff.read": "Xem nhân sự trong phạm vi",
  "reports.read": "Xem báo cáo vận hành",
  "payment_config.read": "Xem cấu hình thanh toán",
  "payment_config.write": "Cấu hình thanh toán tại trạm",
  "franchise.read": "Xem thông tin nhượng quyền của đối tác",
  "franchise.write": "Quản lý hồ sơ, hợp đồng và địa bàn nhượng quyền",
  "technician.read": "Xem việc kỹ thuật",
};

export function RolePermissionsPanel() {
  const client = useQueryClient();
  const query = useGetRolePermissionMatrix({ query: { queryKey: getGetRolePermissionMatrixQueryKey() } });
  const update = useUpdateRolePermissions();
  const [roleCode, setRoleCode] = useState("");
  const [draft, setDraft] = useState<string[] | null>(null);
  const { notice, setNotice } = useNotice();
  if (query.isLoading || query.isError || !query.data) return <Panel><QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} /></Panel>;

  const { roles, permissions } = query.data;
  const role = roles.find((item) => item.code === roleCode) ?? roles.find((item) => item.code === "partner_admin") ?? roles[0];
  if (!role) return <Panel><QueryState loading={false} onRetry={() => void query.refetch()} empty emptyTitle="Chưa có vai trò" /></Panel>;
  const selected = new Set(draft ?? role.permissions);
  const added = [...selected].filter((code) => !role.permissions.includes(code)).length;
  const removed = role.permissions.filter((code) => !selected.has(code)).length;
  const modules = [...new Set(permissions.map((permission) => permission.module))];
  const toggle = (code: string) => {
    const next = new Set(selected);
    if (next.has(code)) next.delete(code); else next.add(code);
    setNotice({ message: "" });
    setDraft([...next]);
  };
  const save = () => update.mutate({ roleCode: role.code, data: { permissions: [...selected] } }, {
    onSuccess: (matrix) => {
      client.setQueryData(getGetRolePermissionMatrixQueryKey(), matrix);
      setDraft(null);
      setNotice({ message: `Đã lưu quyền của vai trò ${roleLabel(role.code)}. Có hiệu lực ngay với ${role.userCount} người dùng.` });
    },
    onError: (error) => setNotice({ message: errorText(error), error: true }),
  });

  return <>
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <Panel className="h-fit p-2"><div role="list" aria-label="Vai trò">{roles.map((item) => <button key={item.code} type="button" aria-pressed={item.code === role.code} onClick={() => { setRoleCode(item.code); setDraft(null); setNotice({ message: "" }); }} className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left ${item.code === role.code ? "bg-[#e8f3ef] text-[#1f5c5a]" : "text-[#4c6462] hover:bg-[#f5f9f7]"}`} data-testid={`role-${item.code}`}><span><span className="block text-xs font-semibold">{roleLabel(item.code)}</span><span className="text-[11px] text-[#82918f]">Theo {scopeLabel(item.scopeType).toLowerCase()}</span></span><span className="shrink-0 text-[11px] text-[#718481]">{item.userCount} người</span></button>)}</div></Panel>
      <Panel className="p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold text-[#2c4547]">{roleLabel(role.code)}</h2><p className="mt-1 text-xs text-[#82918f]">{role.editable ? "Quyền chỉ có tác dụng trong phạm vi được giao cho từng người." : "Vai trò này luôn có đủ quyền và không sửa được."}</p></div>
          {role.editable && <div className="flex items-center gap-2">{(added > 0 || removed > 0) && <span className="text-xs text-[#876a1f]" data-testid="text-permission-changes">Thêm {added}, bỏ {removed}</span>}<ActionButton kind="secondary" disabled={!draft} onClick={() => setDraft(null)}>Hoàn tác</ActionButton><ActionButton disabled={update.isPending || (!added && !removed)} onClick={save} testId="button-save-permissions"><SubmitLabel pending={update.isPending}>Lưu quyền</SubmitLabel></ActionButton></div>}
        </div>
        <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">{modules.map((module) => <fieldset key={module}><legend className="mb-1.5 text-[11px] font-bold text-[#47847b]">{moduleLabels[module] ?? module}</legend>{permissions.filter((permission) => permission.module === module).map((permission) => {
          const fixed = !role.editable || permission.platformOnly || permission.code === "portal.access";
          return <label key={permission.code} className={`flex items-start gap-2.5 rounded-md px-1.5 py-1.5 text-xs leading-5 ${fixed ? "text-[#8a9b98]" : "cursor-pointer text-[#3c5554] hover:bg-[#f5f9f7]"}`}><input type="checkbox" className="mt-1 accent-[#176c70]" checked={selected.has(permission.code)} disabled={fixed} onChange={() => toggle(permission.code)} data-testid={`permission-${permission.code}`} /><span>{permissionLabels[permission.code] ?? permission.description}{permission.platformOnly && <span className="block text-[11px] text-[#9a8a6d]">Chỉ quản trị nền tảng</span>}</span></label>;
        })}</fieldset>)}</div>
      </Panel>
    </div>
  </>;
}
