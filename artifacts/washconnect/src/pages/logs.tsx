import { useMemo, useState } from "react";
import {
  getListAuditLogsQueryKey,
  useListAuditLogs,
  type ListAuditLogsParams,
} from "@workspace/api-client-react";
import { ChevronDown, ChevronLeft, ChevronRight, History, Search, ShieldCheck } from "lucide-react";
import { Module, PageHeading, Panel, QueryState, isSuperAdmin, textInputClass, usePortalAuth } from "@/components/portal/PortalPrimitives";

const PAGE_SIZE = 25;

const AUDIT_MODULES = [
  { value: "tenancy", label: "Đối tác & địa bàn" },
  { value: "access", label: "Người dùng & phân quyền" },
  { value: "system", label: "Cấu hình hệ thống" },
  { value: "devices", label: "Thiết bị" },
  { value: "customers", label: "Khách hàng" },
  { value: "vehicles", label: "Phương tiện" },
  { value: "sales", label: "Bán hàng" },
  { value: "incidents", label: "Sự cố" },
  { value: "operations", label: "Vận hành" },
  { value: "operation_finance", label: "Tài chính vận hành" },
  { value: "service_steps", label: "Công đoạn dịch vụ" },
  { value: "site_location", label: "Địa chỉ trạm" },
  { value: "site_development", label: "Phát triển trạm" },
  { value: "franchise", label: "Nhượng quyền" },
  { value: "administrative_geography", label: "Địa giới hành chính" },
  { value: "master_data_duplicates", label: "Gộp / bỏ qua hồ sơ trùng" },
];

const AUDIT_ACTIONS = [
  { value: "create", label: "Tạo mới" },
  { value: "update", label: "Cập nhật" },
  { value: "delete", label: "Xóa" },
  { value: "approve", label: "Duyệt" },
  { value: "retire", label: "Ngừng dùng" },
  { value: "generate", label: "Sinh tài nguyên" },
  { value: "validate", label: "Nghiệm thu lắp đặt" },
  { value: "pair", label: "Ghép thiết bị" },
  { value: "unpair", label: "Gỡ thiết bị" },
  { value: "submit", label: "Gửi yêu cầu" },
  { value: "apply", label: "Áp dụng thay đổi" },
  { value: "reject", label: "Từ chối" },
  { value: "cancel", label: "Hủy hoặc rút lại" },
  { value: "publish", label: "Phát hành" },
  { value: "role_assigned", label: "Gán vai trò" },
  { value: "role_revoked", label: "Thu hồi vai trò" },
  { value: "scope_revoked", label: "Thu hồi phạm vi" },
  { value: "role_permissions_updated", label: "Đổi quyền của vai trò" },
  { value: "user_locked", label: "Khóa tài khoản" },
  { value: "user_unlocked", label: "Mở khóa tài khoản" },
  { value: "user_invited", label: "Mời người dùng" },
  { value: "invitation_accepted", label: "Nhận lời mời" },
  { value: "invitation_revoked", label: "Hủy lời mời" },
  { value: "key_issued", label: "Cấp khóa thiết bị" },
  { value: "key_revoked", label: "Thu hồi khóa thiết bị" },
  { value: "command", label: "Gửi lệnh thiết bị" },
  { value: "bootstrap", label: "Khởi tạo quyền" },
  { value: "merged", label: "Gộp hồ sơ" },
  { value: "ignored", label: "Bỏ qua gợi ý" },
];

const AUDIT_ENTITIES = [
  { value: "app_user", label: "Người dùng" },
  { value: "role", label: "Vai trò" },
  { value: "config_release", label: "Phiên bản cấu hình" },
  { value: "user_invitation", label: "Lời mời" },
  { value: "organization", label: "Tổ chức" },
  { value: "organization_type", label: "Loại tổ chức" },
  { value: "business_model", label: "Mô hình kinh doanh" },
  { value: "partner", label: "Đối tác" },
  { value: "partner_service_authorization", label: "Quyền dịch vụ của đối tác" },
  { value: "brand", label: "Thương hiệu" },
  { value: "location", label: "Trạm" },
  { value: "site_address", label: "Địa chỉ trạm" },
  { value: "device", label: "Thiết bị" },
  { value: "master_catalog", label: "Danh mục chuẩn" },
  { value: "vehicle_type_profile", label: "Loại xe" },
  { value: "platform_wash_model", label: "Mô hình rửa" },
  { value: "system_setting", label: "Cấu hình hệ thống" },
  { value: "resource_profile", label: "Cấu hình tài nguyên" },
  { value: "station_resources", label: "Tài nguyên trạm" },
  { value: "station_resource_change", label: "Yêu cầu thay đổi tài nguyên" },
  { value: "promotion", label: "Khuyến mãi" },
  { value: "promotion_voucher", label: "Mã giảm giá" },
  { value: "station_device", label: "Thiết bị lắp tại trạm" },
  { value: "wash_machine", label: "Máy rửa" },
  { value: "station_service", label: "Dịch vụ tại trạm" },
  { value: "service_price_policy", label: "Khung giá" },
];

const DUPLICATE_AUDIT_LABELS: Record<string, string> = {
  sourceId: "Hồ sơ nguồn",
  targetId: "Hồ sơ được giữ",
  matchedPhone: "Trùng số điện thoại",
  matchedEmail: "Trùng email",
  matchedCurrentPlate: "Trùng biển số hiện tại",
  sourceHadSignInIdentity: "Hồ sơ nguồn có tài khoản đăng nhập",
  targetHadSignInIdentity: "Hồ sơ đích có tài khoản đăng nhập",
  sourceArchived: "Đã lưu trữ hồ sơ nguồn",
  plateHistoryTransferredToSurvivor: "Đã chuyển lịch sử biển số",
  recognitionReferencesReassigned: "Đã chuyển liên kết nhận dạng",
  walletCombined: "Đã cộng số dư ví",
  pointsCombined: "Đã cộng điểm",
  serviceHistoryReassigned: "Đã chuyển lịch sử dịch vụ",
  voucherRedemptionsKeptOnArchivedSourceWhenAlreadyRedeemed: "Giữ nguyên voucher đã sử dụng",
  retainedIdentityCustomerId: "Hồ sơ giữ tài khoản đăng nhập",
  displacedIdentityMovedToRecovery: "Đã bật hướng dẫn khôi phục cho tài khoản còn lại",
  ignored: "Đã bỏ qua gợi ý",
  plateHistoryReassigned: "Đã chuyển lịch sử biển số",
  visitsReassigned: "Đã chuyển lượt rửa",
  ordersReassigned: "Đã chuyển đơn rửa",
  sourceArchivedWithHistory: "Đã lưu trữ hồ sơ nguồn cùng lịch sử",
};

function localDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("vi-VN");
}

function ActionLabel({ value }: { value: string }) {
  const label: Record<string, string> = {
    ...Object.fromEntries(AUDIT_ACTIONS.map(({ value: action, label: text }) => [action, text])),
  };
  return <span className="rounded-full bg-[#edf5f2] px-2.5 py-1 text-[10px] font-semibold text-[#3e756d]">{label[value] ?? value}</span>;
}

function moduleLabel(value: string) {
  return AUDIT_MODULES.find((item) => item.value === value)?.label ?? value;
}

function duplicateEntityLabel(entityType: string) {
  if (entityType === "customer_duplicate") return "Khách hàng trùng";
  if (entityType === "vehicle_duplicate") return "Phương tiện trùng";
  return AUDIT_ENTITIES.find((item) => item.value === entityType)?.label ?? entityType;
}

function duplicatePairLabel(entityId: string) {
  const match = /^(customer|vehicle):(\d+):(\d+)$/.exec(entityId);
  if (!match) return entityId;
  return `Hồ sơ #${match[2]} ↔ #${match[3]}`;
}

function duplicateAuditValue(key: string, value: unknown) {
  if (value == null) return "Không có";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "number" && /(?:Id|ID)$/.test(key)) return `#${value}`;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default function Logs() {
  const [draft, setDraft] = useState({ q: "", module: "", action: "", entityType: "", userId: "", userName: "", from: "", to: "" });
  const { auth } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const [filters, setFilters] = useState(draft);
  const [offset, setOffset] = useState(0);
  const [expandedId, setExpandedId] = useState("");
  const [dateError, setDateError] = useState("");
  const params = useMemo<ListAuditLogsParams>(() => ({
    ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
    ...(filters.module ? { module: filters.module } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.entityType ? { entityType: filters.entityType } : {}),
    ...(filters.userId ? { userId: filters.userId } : {}),
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    limit: PAGE_SIZE,
    offset,
  }), [filters, offset]);
  const query = useListAuditLogs(params, {
    query: { queryKey: getListAuditLogsQueryKey(params), refetchInterval: 60000 },
  });
  const page = query.data;

  const filterByUser = (userId: string, userName: string) => {
    setOffset(0);
    setDraft((current) => ({ ...current, userId, userName }));
    setFilters((current) => ({ ...current, userId, userName }));
  };
  const applyFilters = () => {
    if (draft.from && draft.to && draft.from > draft.to) {
      setDateError("Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.");
      return;
    }
    setDateError("");
    setOffset(0);
    setFilters({ ...draft });
  };

  return (
    <Module>
      <PageHeading
        eyebrow={admin ? "Bảo mật / quản trị nền tảng" : "Hồ sơ đối tác"}
        title={admin ? "Nhật ký hệ thống" : "Nhật ký thay đổi"}
        description={admin ? "Tra cứu các thay đổi đã được ghi nhận trong hệ thống. Giá trị nhạy cảm trong bản chụp trước/sau được ẩn." : "Các thay đổi trong phạm vi đối tác và trạm của bạn."}
        action={<span className="inline-flex items-center gap-2 rounded-lg border border-[#d7e4df] bg-white px-3 py-2 text-xs font-semibold text-[#56746e]"><ShieldCheck className="h-4 w-4 text-[#398477]" />{admin ? "Toàn nền tảng" : "Trong phạm vi của bạn"}</span>}
      />
      <Panel className="mb-5 p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-7">
          <label className="relative xl:col-span-2"><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Từ khóa</span><Search className="absolute left-3 top-[31px] h-4 w-4 text-[#8ba09d]" /><input value={draft.q} onChange={(event) => setDraft({ ...draft, q: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") applyFilters(); }} className={`${textInputClass()} pl-9`} placeholder="Người thao tác, hành động, bản ghi" aria-label="Tìm nhật ký" data-testid="input-audit-search" /></label>
          <label><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Module</span><select value={draft.module} onChange={(event) => setDraft({ ...draft, module: event.target.value })} className={textInputClass()} aria-label="Lọc module" data-testid="select-audit-module"><option value="">Tất cả module</option>{AUDIT_MODULES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Hành động</span><select value={draft.action} onChange={(event) => setDraft({ ...draft, action: event.target.value })} className={textInputClass()} aria-label="Lọc hành động" data-testid="select-audit-action"><option value="">Tất cả hành động</option>{AUDIT_ACTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Đối tượng</span><select value={draft.entityType} onChange={(event) => setDraft({ ...draft, entityType: event.target.value })} className={textInputClass()} aria-label="Lọc loại đối tượng" data-testid="select-audit-entity"><option value="">Tất cả đối tượng</option>{AUDIT_ENTITIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Từ ngày</span><input type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} className={textInputClass()} aria-label="Lọc từ ngày" data-testid="input-audit-from" /></label>
          <label><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Đến ngày</span><input type="date" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} className={textInputClass()} aria-label="Lọc đến ngày" data-testid="input-audit-to" /></label>
        </div>
        {dateError && <p role="alert" className="mt-3 text-xs text-[#a14e43]">{dateError}</p>}
        <button type="button" onClick={applyFilters} className="mt-3 rounded-lg bg-[#176c70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#105b60]" data-testid="button-apply-audit-filters">Áp dụng bộ lọc</button>
        {filters.userId && <button type="button" onClick={() => filterByUser("", "")} className="ml-2 mt-3 rounded-lg border border-[#d5e1de] px-3 py-2 text-xs font-semibold text-[#496765]" data-testid="button-clear-audit-user">Người thao tác: {filters.userName} ✕</button>}
      </Panel>

      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-[#e4ece9] px-4 py-4 sm:px-5">
          <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#47847b]">Hoạt động hệ thống</p><h2 className="mt-1 text-sm font-semibold text-[#2c4547]">Sự kiện đã ghi</h2></div>
          <span className="rounded-full bg-[#edf5f2] px-3 py-1 font-mono text-xs text-[#52736f]" data-testid="text-audit-total">{page ? `${page.total.toLocaleString("vi-VN")} bản ghi` : "—"}</span>
        </div>
        {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} />
          : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} />
            : !page?.items.length ? <QueryState loading={false} onRetry={() => void query.refetch()} empty emptyTitle="Không có nhật ký phù hợp" />
              : <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left">
                  <thead><tr className="bg-[#f2f7f5] text-[9px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Thời gian</th><th className="px-4 py-3">Người dùng</th><th className="px-4 py-3">Module / hành động</th><th className="px-4 py-3">Đối tượng</th><th className="px-4 py-3">Chi tiết</th></tr></thead>
                  <tbody className="divide-y divide-[#edf1ef]">
                    {page.items.map((item) => {
                      const expanded = expandedId === item.id;
                      return <tr key={item.id} className="align-top" data-testid={`audit-row-${item.id}`}>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-[#607674]">{localDateTime(item.createdAt)}</td>
                        <td className="px-4 py-3">{item.userId ? <button type="button" title="Chỉ xem thao tác của người này" onClick={() => filterByUser(item.userId!, item.actorName)} className="text-left text-xs font-semibold text-[#3c5554] underline-offset-2 hover:underline">{item.actorName}</button> : <p className="text-xs font-semibold text-[#3c5554]">{item.actorName}</p>}<p className="mt-1 text-[10px] text-[#879591]">{({ super_admin: "Quản trị nền tảng", partner: "Đối tác", staff: "Nhân viên trạm" } as Record<string, string>)[item.portalType] ?? item.portalType}</p></td>
                        <td className="px-4 py-3"><p className="text-xs font-semibold text-[#405b59]">{moduleLabel(item.module)}</p><div className="mt-1"><ActionLabel value={item.action} /></div></td>
                        <td className="px-4 py-3"><p className="text-xs font-medium text-[#405b59]">{duplicateEntityLabel(item.entityType)}</p><p className="mt-1 font-mono text-[10px] text-[#849492]">{item.module === "master_data_duplicates" ? duplicatePairLabel(item.entityId) : item.entityId}</p></td>
                        <td className="px-4 py-3"><button type="button" onClick={() => setExpandedId(expanded ? "" : item.id)} aria-expanded={expanded} className="inline-flex items-center gap-1 text-xs font-semibold text-[#438077] hover:text-[#205d57]" data-testid={`button-audit-details-${item.id}`}>{expanded ? "Ẩn" : "Xem"}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} /></button>
                          {expanded && <div className="mt-3 grid gap-2 xl:grid-cols-2"><AuditSnapshot title="Giá trị trước" value={item.beforeData} module={item.module} /><AuditSnapshot title="Giá trị sau" value={item.afterData} module={item.module} /></div>}
                        </td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>}
        {page && page.total > PAGE_SIZE && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4ece9] px-4 py-3"><p className="text-xs text-[#718481]">Trang {Math.floor(offset / PAGE_SIZE) + 1} / {Math.ceil(page.total / PAGE_SIZE)}</p><div className="flex gap-2"><button type="button" onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} disabled={offset === 0 || query.isFetching} className="inline-flex items-center gap-1 rounded-lg border border-[#d5e1de] px-3 py-2 text-xs font-semibold text-[#496765] disabled:opacity-45" data-testid="button-audit-previous"><ChevronLeft className="h-4 w-4" />Trước</button><button type="button" onClick={() => setOffset(offset + PAGE_SIZE)} disabled={offset + PAGE_SIZE >= page.total || query.isFetching} className="inline-flex items-center gap-1 rounded-lg border border-[#d5e1de] px-3 py-2 text-xs font-semibold text-[#496765] disabled:opacity-45" data-testid="button-audit-next">Tiếp<ChevronRight className="h-4 w-4" /></button></div></div>}
      </Panel>
      <p className="mt-3 flex items-start gap-2 text-[10px] leading-5 text-[#82918f]"><History className="mt-0.5 h-3.5 w-3.5 shrink-0" />Nhật ký chỉ hiển thị sự kiện đã được backend ghi lại. Không phải mọi thao tác cũ đều đã có lịch sử; dữ liệu chưa được ghi sẽ không xuất hiện.</p>
    </Module>
  );
}

function AuditSnapshot({ title, value, module }: { title: string; value: Record<string, unknown> | null; module: string }) {
  const testId = `text-audit-snapshot-${title === "Giá trị trước" ? "before" : "after"}`;
  return <div className="min-w-64 rounded-lg border border-[#e2ebe7] bg-[#f8fbf9] p-3">
    <p className="mb-2 text-[9px] font-bold uppercase tracking-[.1em] text-[#7a8d88]">{title}</p>
    {module === "master_data_duplicates" && value ? (
      <dl className="max-h-52 space-y-2 overflow-auto" data-testid={testId}>
        {Object.entries(value).map(([key, fieldValue]) => (
          <div key={key} className="flex items-start justify-between gap-3 border-b border-[#e7efeb] pb-1.5 text-[10px] leading-4 last:border-b-0">
            <dt className="text-[#718481]">{DUPLICATE_AUDIT_LABELS[key] ?? key}</dt>
            <dd className="text-right font-semibold text-[#405b59]" data-testid={`text-audit-value-${key}`}>{duplicateAuditValue(key, fieldValue)}</dd>
          </div>
        ))}
      </dl>
    ) : (
      <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words text-[10px] leading-5 text-[#526c6b]" data-testid={testId}>{value ? JSON.stringify(value, null, 2) : "Không có dữ liệu"}</pre>
    )}
  </div>;
}
