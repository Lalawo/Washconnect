import { useMemo, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, ClipboardList, Search, ShieldCheck } from "lucide-react";
import {
  getGetAdminAuditLogsQueryKey,
  useGetAdminAuditLogs,
  type GetAdminAuditLogsParams,
  type AdminAuditLog,
} from "@workspace/api-client-react";
import { Module, PageHeading, Panel, QueryState } from "@/components/portal/PortalPrimitives";

type AuditView = "system-activity" | "configuration-changes" | "user-activity";

const titles: Record<AuditView, { title: string; description: string }> = {
  "system-activity": {
    title: "System Activity",
    description: "Tra cứu sự kiện quản trị trên toàn nền tảng theo người dùng, module, hành động và thời gian.",
  },
  "configuration-changes": {
    title: "Configuration Changes",
    description: "Theo dõi thay đổi danh mục, đối tác, địa điểm và cấu hình nền tảng.",
  },
  "user-activity": {
    title: "User Activity",
    description: "Kiểm tra thao tác gán vai trò và phạm vi truy cập của tài khoản quản trị.",
  },
};

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

function formatDate(value: string) {
  return new Date(value).toLocaleString("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function eventLabel(value: string) {
  const labels: Record<string, string> = {
    create: "Tạo mới",
    created: "Tạo mới",
    update: "Cập nhật",
    updated: "Cập nhật",
    role_assigned: "Gán vai trò",
    bootstrap: "Khởi tạo quyền",
    exported: "Xuất dữ liệu",
    bulk_imported: "Nhập dữ liệu hàng loạt",
    submitted: "Gửi duyệt",
    approved: "Phê duyệt",
    published: "Công bố",
    suspended: "Tạm dừng",
  };
  return labels[value] ?? value.replaceAll("_", " ");
}

function Snapshot({ title, data }: { title: string; data: Record<string, unknown> | null }) {
  return <div className="min-w-0 rounded-lg border border-[#e3ebe7] bg-white p-3">
    <h4 className="text-[10px] font-bold uppercase tracking-[.12em] text-[#607a73]">{title}</h4>
    {data && Object.keys(data).length ? <dl className="mt-2 space-y-2">
      {Object.entries(data).map(([key, value]) => <div key={key} className="grid grid-cols-[minmax(90px,.55fr)_minmax(0,1fr)] gap-3 text-[11px]">
        <dt className="break-words text-[#84928d]">{key}</dt>
        <dd className="break-all font-mono text-[#3c5b55]">{typeof value === "string" ? value : JSON.stringify(value)}</dd>
      </div>)}
    </dl> : <p className="mt-2 text-[11px] text-[#8a9993]">Không có giá trị được ghi nhận.</p>}
  </div>;
}

function AuditRow({ item }: { item: AdminAuditLog }) {
  const [expanded, setExpanded] = useState(false);
  return <>
    <tr className="border-b border-[#edf1ef] align-top hover:bg-[#f8fbf9]" data-testid={`audit-row-${item.id}`}>
      <td className="px-4 py-3.5 sm:px-5">
        <p className="text-xs font-semibold text-[#314b4a]">{item.actorName ?? "Tài khoản không còn tồn tại"}</p>
        {item.actorEmail && <p className="mt-1 break-all text-[10px] text-[#82918c]">{item.actorEmail}</p>}
      </td>
      <td className="px-4 py-3.5">
        <span className="inline-flex rounded-full bg-[#eaf4ef] px-2 py-1 text-[10px] font-semibold text-[#47776f]">{eventLabel(item.action)}</span>
        <p className="mt-1 text-[10px] text-[#84938e]">{item.module} · {item.portalType}</p>
      </td>
      <td className="px-4 py-3.5">
        <p className="text-xs font-semibold text-[#405b58]">{item.entityType}</p>
        <p className="mt-1 break-all font-mono text-[10px] text-[#84938e]">{item.entityId}</p>
      </td>
      <td className="whitespace-nowrap px-4 py-3.5 text-[10px] text-[#71837d]">{formatDate(item.createdAt)}</td>
      <td className="px-4 py-3.5 text-right">
        <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className="rounded-md border border-[#d6e3de] px-2.5 py-1.5 text-[10px] font-semibold text-[#47776f] hover:bg-white" data-testid={`button-audit-details-${item.id}`}>{expanded ? "Ẩn" : "Chi tiết"}</button>
      </td>
    </tr>
    {expanded && <tr className="border-b border-[#dfe9e4] bg-[#f7faf8]" data-testid={`audit-details-${item.id}`}>
      <td colSpan={5} className="p-3 sm:p-4">
        <div className="grid gap-3 md:grid-cols-2">
          <Snapshot title="Trước thay đổi" data={item.beforeData} />
          <Snapshot title="Sau thay đổi" data={item.afterData} />
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[9px] text-[#83918b]"><ShieldCheck className="h-3 w-3" /> Trường nhạy cảm được che trước khi trả dữ liệu.</p>
      </td>
    </tr>}
  </>;
}

export function AdminAuditLogPage({ view }: { view: AuditView }) {
  const [from, setFrom] = useState(() => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - 29);
    return isoDay(date);
  });
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [qDraft, setQDraft] = useState("");
  const [moduleDraft, setModuleDraft] = useState("");
  const [actionDraft, setActionDraft] = useState("");
  const [filters, setFilters] = useState({ q: "", module: "", action: "", from, to });
  const [page, setPage] = useState(1);
  const params = useMemo<GetAdminAuditLogsParams>(() => ({
    ...(filters.q ? { q: filters.q } : {}),
    ...(filters.module ? { module: filters.module } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    page,
    pageSize: 25,
  }), [filters, page]);
  const query = useGetAdminAuditLogs(params, {
    query: { queryKey: getGetAdminAuditLogsQueryKey(params), refetchInterval: 60_000 },
  });
  const entries = query.data?.items ?? [];
  const meta = titles[view];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setFilters({
      q: qDraft.trim(),
      module: moduleDraft.trim(),
      action: actionDraft.trim(),
      from,
      to,
    });
  }

  return <Module>
    <PageHeading
      eyebrow="Super Admin · Audit Log"
      title={meta.title}
      description={meta.description}
      action={<span className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#c7e1d6] bg-[#eff8f2] px-3 text-[10px] font-bold uppercase tracking-wide text-[#3e7967]"><ClipboardList className="h-3.5 w-3.5" /> Dữ liệu audit</span>}
    />
    <Panel className="mb-5 p-4 sm:p-5">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="audit-filter-form">
        <label className="space-y-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#718481]">Tìm người dùng / đối tượng
          <span className="relative block"><Search className="absolute left-3 top-3 h-4 w-4 text-[#91a19b]" /><input value={qDraft} onChange={(event) => setQDraft(event.target.value)} maxLength={120} placeholder="Tên, email, mã đối tượng..." className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white pl-9 pr-3 text-xs font-medium normal-case tracking-normal text-[#3f5b57]" data-testid="audit-filter-search" /></span>
        </label>
        <label className="space-y-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#718481]">Module<input value={moduleDraft} onChange={(event) => setModuleDraft(event.target.value)} maxLength={80} placeholder="Ví dụ: tenancy, access, sales" className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#3f5b57]" data-testid="audit-filter-module" /></label>
        <label className="space-y-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#718481]">Hành động<input value={actionDraft} onChange={(event) => setActionDraft(event.target.value)} maxLength={80} placeholder="Ví dụ: create, update, role_assigned" className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#3f5b57]" data-testid="audit-filter-action" /></label>
        <label className="space-y-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#718481]">Từ ngày<input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs text-[#3f5b57]" data-testid="audit-filter-from" /></label>
        <label className="space-y-1 text-[10px] font-bold uppercase tracking-[.08em] text-[#718481]">Đến ngày<input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} className="h-10 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs text-[#3f5b57]" data-testid="audit-filter-to" /></label>
        <div className="flex items-end"><button type="submit" className="h-10 w-full rounded-lg bg-[#176c70] px-4 text-xs font-semibold text-white hover:bg-[#105b60]" data-testid="button-apply-audit-filters">Áp dụng bộ lọc</button></div>
      </form>
    </Panel>

    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4ece9] px-4 py-4 sm:px-5">
        <div><h2 className="text-sm font-semibold text-[#334c4c]">Nhật ký quản trị</h2><p className="mt-1 text-[10px] text-[#82918c]">Sự kiện mới nhất được hiển thị trước.</p></div>
        <span className="rounded-full bg-[#edf6f0] px-2.5 py-1 font-mono text-[10px] text-[#4d7b6d]" data-testid="audit-total-count">{query.data ? `${query.data.total.toLocaleString("vi-VN")} sự kiện` : "Đang tải…"}</span>
      </div>
      {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} />
        : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} />
          : entries.length ? <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead className="bg-[#f7faf8] text-[9px] uppercase tracking-[.1em] text-[#7f918a]"><tr><th className="px-4 py-3 sm:px-5">Người thực hiện</th><th className="px-4 py-3">Module / hành động</th><th className="px-4 py-3">Đối tượng</th><th className="px-4 py-3">Thời điểm</th><th className="px-4 py-3" /></tr></thead>
              <tbody>{entries.map((item) => <AuditRow key={item.id} item={item} />)}</tbody>
            </table>
          </div> : <div className="px-5 py-12 text-center"><ClipboardList className="mx-auto h-7 w-7 text-[#9aafaa]" /><p className="mt-3 text-sm font-semibold text-[#526966]">Chưa có sự kiện khớp bộ lọc</p><p className="mt-1 text-xs text-[#83938f]">Thử mở rộng khoảng ngày hoặc xóa điều kiện module/hành động.</p></div>}
      <div className="flex items-center justify-between border-t border-[#e7eeeb] bg-[#fcfdfb] px-4 py-3 sm:px-5">
        <p className="text-[10px] text-[#82918c]">Trang {page} / {Math.max(1, Math.ceil((query.data?.total ?? 0) / 25))}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || query.isLoading} className="inline-flex h-8 items-center gap-1 rounded-md border border-[#d5e1de] px-2.5 text-[10px] font-semibold text-[#4f7069] disabled:opacity-40" data-testid="button-audit-previous"><ChevronLeft className="h-3.5 w-3.5" />Trước</button>
          <button type="button" onClick={() => setPage((value) => value + 1)} disabled={page * 25 >= (query.data?.total ?? 0) || query.isLoading} className="inline-flex h-8 items-center gap-1 rounded-md border border-[#d5e1de] px-2.5 text-[10px] font-semibold text-[#4f7069] disabled:opacity-40" data-testid="button-audit-next">Tiếp<ChevronRight className="h-3.5 w-3.5" /></button>
        </div>
      </div>
    </Panel>
    <p className="mt-3 text-[10px] leading-5 text-[#82918c]">Chỉ Super Admin được xem nhật ký. Trường nhạy cảm được che phía máy chủ; nội dung trước/sau chỉ có khi nguồn sự kiện đã lưu snapshot.</p>
  </Module>;
}
