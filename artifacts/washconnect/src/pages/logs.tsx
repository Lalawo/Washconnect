import { useMemo, useState } from "react";
import {
  getListAuditLogsQueryKey,
  useListAuditLogs,
  type ListAuditLogsParams,
} from "@workspace/api-client-react";
import { ChevronDown, ChevronLeft, ChevronRight, History, Search, ShieldCheck } from "lucide-react";
import { Module, PageHeading, Panel, QueryState, textInputClass } from "@/components/portal/PortalPrimitives";

const PAGE_SIZE = 25;

function localDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("vi-VN");
}

function ActionLabel({ value }: { value: string }) {
  const label: Record<string, string> = {
    create: "Tạo mới",
    update: "Cập nhật",
    delete: "Xóa",
    assign: "Phân quyền",
    login: "Đăng nhập",
    logout: "Đăng xuất",
    bootstrap: "Khởi tạo quyền",
  };
  return <span className="rounded-full bg-[#edf5f2] px-2.5 py-1 text-[10px] font-semibold text-[#3e756d]">{label[value] ?? value}</span>;
}

export default function Logs() {
  const [draft, setDraft] = useState({ q: "", module: "", action: "", from: "", to: "" });
  const [filters, setFilters] = useState(draft);
  const [offset, setOffset] = useState(0);
  const [expandedId, setExpandedId] = useState("");
  const [dateError, setDateError] = useState("");
  const params = useMemo<ListAuditLogsParams>(() => ({
    ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
    ...(filters.module ? { module: filters.module } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    limit: PAGE_SIZE,
    offset,
  }), [filters, offset]);
  const query = useListAuditLogs(params, {
    query: { queryKey: getListAuditLogsQueryKey(params), refetchInterval: 60000 },
  });
  const page = query.data;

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
        eyebrow="Bảo mật / quản trị nền tảng"
        title="Nhật ký kiểm toán"
        description="Tra cứu các thay đổi đã được ghi nhận trong hệ thống. Giá trị nhạy cảm trong bản chụp trước/sau được ẩn."
        action={<span className="inline-flex items-center gap-2 rounded-lg border border-[#d7e4df] bg-white px-3 py-2 text-xs font-semibold text-[#56746e]"><ShieldCheck className="h-4 w-4 text-[#398477]" />Chỉ Super Admin</span>}
      />
      <Panel className="mb-5 p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <label className="relative xl:col-span-2"><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Từ khóa</span><Search className="absolute left-3 top-[31px] h-4 w-4 text-[#8ba09d]" /><input value={draft.q} onChange={(event) => setDraft({ ...draft, q: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") applyFilters(); }} className={`${textInputClass()} pl-9`} placeholder="Người thao tác, hành động, bản ghi" aria-label="Tìm nhật ký" data-testid="input-audit-search" /></label>
          <label><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Module</span><select value={draft.module} onChange={(event) => setDraft({ ...draft, module: event.target.value })} className={textInputClass()} aria-label="Lọc module" data-testid="select-audit-module"><option value="">Tất cả module</option>{["tenancy", "auth", "customers", "vehicles", "sales", "incidents", "operations"].map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          <label><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Hành động</span><select value={draft.action} onChange={(event) => setDraft({ ...draft, action: event.target.value })} className={textInputClass()} aria-label="Lọc hành động" data-testid="select-audit-action"><option value="">Tất cả hành động</option>{["create", "update", "delete", "assign", "login", "logout"].map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          <label><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Từ ngày</span><input type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} className={textInputClass()} aria-label="Lọc từ ngày" data-testid="input-audit-from" /></label>
          <label><span className="mb-1 block text-[10px] font-semibold text-[#718481]">Đến ngày</span><input type="date" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} className={textInputClass()} aria-label="Lọc đến ngày" data-testid="input-audit-to" /></label>
        </div>
        {dateError && <p role="alert" className="mt-3 text-xs text-[#a14e43]">{dateError}</p>}
        <button type="button" onClick={applyFilters} className="mt-3 rounded-lg bg-[#176c70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#105b60]" data-testid="button-apply-audit-filters">Áp dụng bộ lọc</button>
      </Panel>

      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-[#e4ece9] px-4 py-4 sm:px-5">
          <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#47847b]">System activity</p><h2 className="mt-1 text-sm font-semibold text-[#2c4547]">Sự kiện đã ghi</h2></div>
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
                        <td className="px-4 py-3"><p className="text-xs font-semibold text-[#3c5554]">{item.actorName}</p><p className="mt-1 text-[10px] text-[#879591]">{item.portalType}{item.userId ? ` · ${item.userId.slice(0, 8)}` : ""}</p></td>
                        <td className="px-4 py-3"><p className="text-xs font-semibold text-[#405b59]">{item.module}</p><div className="mt-1"><ActionLabel value={item.action} /></div></td>
                        <td className="px-4 py-3"><p className="text-xs font-medium text-[#405b59]">{item.entityType}</p><p className="mt-1 font-mono text-[10px] text-[#849492]">{item.entityId}</p></td>
                        <td className="px-4 py-3"><button type="button" onClick={() => setExpandedId(expanded ? "" : item.id)} aria-expanded={expanded} className="inline-flex items-center gap-1 text-xs font-semibold text-[#438077] hover:text-[#205d57]" data-testid={`button-audit-details-${item.id}`}>{expanded ? "Ẩn" : "Xem"}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} /></button>
                          {expanded && <div className="mt-3 grid gap-2 xl:grid-cols-2"><AuditSnapshot title="Giá trị trước" value={item.beforeData} /><AuditSnapshot title="Giá trị sau" value={item.afterData} /></div>}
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

function AuditSnapshot({ title, value }: { title: string; value: Record<string, unknown> | null }) {
  return <div className="min-w-64 rounded-lg border border-[#e2ebe7] bg-[#f8fbf9] p-3"><p className="mb-2 text-[9px] font-bold uppercase tracking-[.1em] text-[#7a8d88]">{title}</p><pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words text-[10px] leading-5 text-[#526c6b]" data-testid={`text-audit-snapshot-${title === "Giá trị trước" ? "before" : "after"}`}>{value ? JSON.stringify(value, null, 2) : "Không có dữ liệu"}</pre></div>;
}
