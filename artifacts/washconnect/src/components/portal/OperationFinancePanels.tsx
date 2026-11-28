import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Banknote, Check, ChevronLeft, ChevronRight, CircleDollarSign, RefreshCw, Search, X } from "lucide-react";
import {
  getGetLocationCashSettingQueryKey,
  getListBranchesQueryKey,
  getListOperationRefundRequestsQueryKey,
  useApproveOperationRefundRequest,
  useGetLocationCashSetting,
  useListBranches,
  useListOperationRefundRequests,
  useProcessOperationRefundRequest,
  useRejectOperationRefundRequest,
  useUpdateLocationCashSetting,
} from "@workspace/api-client-react";
import { Panel, QueryState, StatusTag, textInputClass } from "@/components/portal/PortalPrimitives";

const money = (amount: number) => `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
const dateTime = (value: string | Date) => new Date(value).toLocaleString("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
});
const errorText = (error: unknown) => {
  const candidate = error as { data?: { error?: string }; message?: string };
  return candidate.data?.error || candidate.message || "Không thể hoàn tất thao tác.";
};
const refundStatuses = ["requested", "approved", "rejected", "processed"] as const;
type RefundStatusFilter = typeof refundStatuses[number];

function RefundPagination({
  offset,
  limit,
  total,
  onOffsetChange,
}: {
  offset: number;
  limit: number;
  total: number;
  onOffsetChange: (offset: number) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const page = Math.floor(offset / limit) + 1;
  const first = total ? offset + 1 : 0;
  const last = Math.min(offset + limit, total);
  return (
    <div className="flex flex-col gap-2 border-t border-[#e4ece9] px-4 py-3 text-[11px] text-[#718481] sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <span>Hiển thị {first}–{last} trong {total} yêu cầu</span>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onOffsetChange(Math.max(0, offset - limit))} disabled={offset <= 0} className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#d5e1de] bg-white px-2.5 font-semibold text-[#496662] disabled:cursor-not-allowed disabled:opacity-40" aria-label="Trang trước">
          <ChevronLeft size={14} /> Trước
        </button>
        <span className="min-w-20 text-center">Trang {page} / {pageCount}</span>
        <button type="button" onClick={() => onOffsetChange(offset + limit)} disabled={offset + limit >= total} className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#d5e1de] bg-white px-2.5 font-semibold text-[#496662] disabled:cursor-not-allowed disabled:opacity-40" aria-label="Trang sau">
          Sau <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

export function PartnerCashSettingsPanel({ locationId }: { locationId?: string }) {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState("");
  const settingQuery = useGetLocationCashSetting(locationId ?? "", {
    query: {
      queryKey: getGetLocationCashSettingQueryKey(locationId ?? ""),
      enabled: Boolean(locationId),
    },
  });
  const updateSetting = useUpdateLocationCashSetting();

  const toggleCash = async () => {
    if (!locationId || !settingQuery.data) return;
    setActionError("");
    try {
      await updateSetting.mutateAsync({ locationId, data: { enabled: !settingQuery.data.enabled } });
      await queryClient.invalidateQueries({ queryKey: getGetLocationCashSettingQueryKey(locationId) });
    } catch (error) {
      setActionError(errorText(error));
    }
  };

  return (
    <div id="cash-settings">
      <Panel className="mb-5 overflow-hidden" data-testid="partner-cash-settings">
      <div className="flex items-start gap-3 border-b border-[#e4ece9] px-4 py-4 sm:px-5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fff4dd] text-[#9a6b15]"><Banknote size={17} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-[#2c4547]">Cài đặt tiền mặt tại trạm</h3>
          <p className="mt-1 text-xs leading-5 text-[#82918f]">Chỉ bật hoặc tắt nhận tiền mặt ở địa điểm bạn được phân quyền. Không hiển thị hay thay đổi thông tin cổng thanh toán.</p>
        </div>
      </div>
      {!locationId ? (
        <p className="px-5 py-4 text-xs text-[#806826]">Địa điểm này chưa liên kết với chi nhánh vận hành nên chưa thể cập nhật cài đặt.</p>
      ) : settingQuery.isLoading ? (
        <div className="p-4"><QueryState loading onRetry={() => void settingQuery.refetch()} /></div>
      ) : settingQuery.isError ? (
        <div className="p-4"><QueryState loading={false} error={settingQuery.error} onRetry={() => void settingQuery.refetch()} /></div>
      ) : settingQuery.data ? (
        <div className="flex flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <p className="text-xs font-semibold text-[#3b5556]">{settingQuery.data.locationName}</p>
            <p className="mt-1 text-[11px] text-[#81918e]">
              {settingQuery.data.effectiveEnabled ? "Khách có thể chọn thanh toán tiền mặt." : settingQuery.data.blockedReason || "Thanh toán tiền mặt đang tắt tại trạm."}
            </p>
          </div>
          <label className="inline-flex shrink-0 items-center gap-3 rounded-lg border border-[#dce7e3] bg-[#f9fbfa] px-3.5 py-2.5 text-xs font-semibold text-[#405c59]">
            <input
              type="checkbox"
              checked={settingQuery.data.enabled}
              disabled={updateSetting.isPending || (!settingQuery.data.enabled && !settingQuery.data.canEnable)}
              onChange={() => void toggleCash()}
              className="h-4 w-4 accent-[#176c70]"
              aria-label="Bật nhận thanh toán tiền mặt tại trạm"
              data-testid="toggle-location-cash"
            />
            {updateSetting.isPending ? "Đang lưu…" : settingQuery.data.enabled ? "Đang bật" : "Đang tắt"}
          </label>
          {actionError && <p className="text-xs text-[#984e42]" role="alert">{actionError}</p>}
        </div>
      ) : null}
      </Panel>
    </div>
  );
}

export function PartnerRefundRequestsPanel({ branchId }: { branchId: number }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<RefundStatusFilter | "">("");
  const [requestedFrom, setRequestedFrom] = useState("");
  const [requestedTo, setRequestedTo] = useState("");
  const [offset, setOffset] = useState(0);
  const limit = 25;
  const params = {
    branchId,
    limit,
    offset,
    ...(search.trim() ? { q: search.trim() } : {}),
    ...(status ? { status } : {}),
    ...(requestedFrom ? { requestedFrom } : {}),
    ...(requestedTo ? { requestedTo } : {}),
  };
  const query = useListOperationRefundRequests(params, {
    query: {
      queryKey: getListOperationRefundRequestsQueryKey(params),
      enabled: branchId > 0,
    },
  });
  const page = query.data;
  const requests = page?.items ?? [];
  const setFilter = (update: () => void) => {
    update();
    setOffset(0);
  };

  return (
    <div id="refund-requests">
      <Panel className="mb-5 overflow-hidden" data-testid="partner-refund-requests">
        <div className="flex items-center justify-between gap-3 border-b border-[#e4ece9] px-4 py-4 sm:px-5">
          <div>
            <h3 className="text-sm font-semibold text-[#2c4547]">Yêu cầu hoàn tiền của trạm</h3>
            <p className="mt-1 text-xs text-[#82918f]">Tra cứu lịch sử trong chi nhánh đang chọn.</p>
          </div>
          <button type="button" onClick={() => void query.refetch()} className="rounded-lg border border-[#d5e1de] bg-white p-2 text-[#66817c]" aria-label="Tải lại yêu cầu hoàn tiền"><RefreshCw size={14} /></button>
        </div>
        <div className="grid gap-2 border-b border-[#e4ece9] bg-[#fbfcfb] px-4 py-3 sm:grid-cols-2 xl:grid-cols-4 sm:px-5">
          <label className="relative sm:col-span-2 xl:col-span-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" />
            <input value={search} onChange={(event) => setFilter(() => setSearch(event.target.value))} className={`${textInputClass()} pl-9`} placeholder="Mã yêu cầu / giao dịch" aria-label="Tìm mã yêu cầu hoặc giao dịch" />
          </label>
          <label className="text-[11px] font-semibold text-[#718481]">Trạng thái
            <select value={status} onChange={(event) => setFilter(() => setStatus(event.target.value as RefundStatusFilter | ""))} className={`${textInputClass()} mt-1`}>
              <option value="">Tất cả trạng thái</option>
              <option value="requested">Chờ duyệt</option><option value="approved">Đã duyệt</option><option value="rejected">Đã từ chối</option><option value="processed">Đã xử lý</option>
            </select>
          </label>
          <label className="text-[11px] font-semibold text-[#718481]">Từ ngày
            <input type="date" value={requestedFrom} onChange={(event) => setFilter(() => setRequestedFrom(event.target.value))} className={`${textInputClass()} mt-1`} />
          </label>
          <label className="text-[11px] font-semibold text-[#718481]">Đến ngày
            <input type="date" value={requestedTo} onChange={(event) => setFilter(() => setRequestedTo(event.target.value))} className={`${textInputClass()} mt-1`} />
          </label>
        </div>
        {query.isLoading ? <div className="p-4"><QueryState loading onRetry={() => void query.refetch()} /></div>
          : query.isError ? <div className="p-4"><QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} /></div>
            : requests.length === 0 ? <div className="px-5 py-8 text-center text-xs text-[#82918f]">Không có yêu cầu hoàn tiền phù hợp.</div>
              : <div className="divide-y divide-[#edf1ef]">
              {requests.map((request) => (
                <article key={request.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5" data-testid={`partner-refund-request-${request.id}`}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#355153]">{request.publicId}</span>
                      <StatusTag value={request.status} />
                      <span className="text-xs font-semibold tabular-nums text-[#355153]">{money(request.amount)}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#82918f]">Giao dịch {request.originalTransactionPublicId ?? `#${request.originalTransactionId}`} · {dateTime(request.requestedAt)} · {request.requestedByName || "Tài khoản đối tác"}</p>
                    <p className="mt-2 text-xs leading-5 text-[#536a68]">{request.reason}</p>
                    {request.reviewedAt && <p className="mt-2 text-[11px] text-[#6d817e]">Quyết định bởi {request.reviewedByName || "Super Admin"} · {dateTime(request.reviewedAt)}{request.decisionNote ? ` · ${request.decisionNote}` : ""}</p>}
                    {request.processedReference && <p className="mt-1 text-[11px] font-medium text-[#397458]">Mã tham chiếu hoàn: {request.processedReference}</p>}
                    {request.status === "processed" && <p className="mt-1 text-[11px] text-[#6d817e]">Hoàn tất bởi {request.processedByName || "Nhân viên"} · {request.processedAt ? dateTime(request.processedAt) : "Chưa có thời điểm"}{request.processedShiftId ? ` · Ca #${request.processedShiftId}` : ""}</p>}
                  </div>
                </article>
              ))}
              </div>}
        <RefundPagination offset={offset} limit={limit} total={page?.total ?? 0} onOffsetChange={setOffset} />
      </Panel>
    </div>
  );
}

export function BranchRefundReviewPanel() {
  const queryClient = useQueryClient();
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey() } });
  const branches = branchesQuery.data ?? [];
  const [selectedBranch, setSelectedBranch] = useState<number | null>(null);
  const [status, setStatus] = useState<RefundStatusFilter | "">("");
  const [search, setSearch] = useState("");
  const [requestedFrom, setRequestedFrom] = useState("");
  const [requestedTo, setRequestedTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [references, setReferences] = useState<Record<number, string>>({});
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const branchId = selectedBranch !== null && branches.some((branch) => branch.id === selectedBranch) ? selectedBranch : undefined;
  const limit = 25;
  const params = {
    ...(branchId ? { branchId } : {}),
    limit,
    offset,
    ...(status ? { status } : {}),
    ...(search.trim() ? { q: search.trim() } : {}),
    ...(requestedFrom ? { requestedFrom } : {}),
    ...(requestedTo ? { requestedTo } : {}),
  };
  const requestsQuery = useListOperationRefundRequests(params, {
    query: {
      queryKey: getListOperationRefundRequestsQueryKey(params),
      enabled: !branchesQuery.isLoading && !branchesQuery.isError,
      refetchInterval: 30000,
    },
  });
  const approve = useApproveOperationRefundRequest();
  const reject = useRejectOperationRefundRequest();
  const process = useProcessOperationRefundRequest();
  const isBusy = approve.isPending || reject.isPending || process.isPending;

  useEffect(() => {
    if (selectedBranch === null || branches.some((branch) => branch.id === selectedBranch)) return;
    setSelectedBranch(null);
  }, [branches, selectedBranch]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: getListOperationRefundRequestsQueryKey(params) });
  };
  const page = requestsQuery.data;
  const requests = page?.items ?? [];
  const setFilter = (update: () => void) => {
    update();
    setOffset(0);
  };
  const lastPageOffset = page?.total ? Math.floor((page.total - 1) / limit) * limit : 0;
  useEffect(() => {
    if (offset > lastPageOffset) setOffset(lastPageOffset);
  }, [lastPageOffset, offset]);
  const runAction = async (action: () => Promise<unknown>, success: string) => {
    setActionError("");
    setActionNotice("");
    try {
      await action();
      setActionNotice(success);
      await refresh();
    } catch (error) {
      setActionError(errorText(error));
    }
  };

  return (
    <Panel className="mt-5 overflow-hidden" data-testid="admin-branch-refund-requests">
      <div className="border-b border-[#e4ece9] px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eaf3f0] text-[#43857a]"><CircleDollarSign size={17} /></span>
            <div><h3 className="text-sm font-semibold text-[#2c4547]">Yêu cầu hoàn giao dịch tại trạm</h3><p className="mt-1 max-w-xl text-xs leading-5 text-[#82918f]">Duyệt hoặc từ chối yêu cầu của đối tác. Ghi nhận xử lý chỉ lưu mã tham chiếu sau khi hoàn tiền ngoài hệ thống; không tự gọi cổng thanh toán.</p></div>
          </div>
          <label className="text-[11px] font-semibold text-[#718481]">Chi nhánh
            <select value={branchId ?? ""} onChange={(event) => setFilter(() => setSelectedBranch(event.target.value ? Number(event.target.value) : null))} className={`${textInputClass()} mt-1 min-w-[220px]`} data-testid="select-refund-review-branch">
              <option value="">Toàn mạng lưới</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>
        </div>
        <div className="grid gap-2 border-b border-[#e4ece9] bg-[#fbfcfb] px-4 py-3 sm:grid-cols-2 xl:grid-cols-5 sm:px-5">
          <label className="relative sm:col-span-2 xl:col-span-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" />
            <input value={search} onChange={(event) => setFilter(() => setSearch(event.target.value))} className={`${textInputClass()} pl-9`} placeholder="Mã yêu cầu / giao dịch" aria-label="Tìm mã yêu cầu hoặc giao dịch" />
          </label>
          <label className="text-[11px] font-semibold text-[#718481]">Trạng thái
            <select value={status} onChange={(event) => setFilter(() => setStatus(event.target.value as RefundStatusFilter | ""))} className={`${textInputClass()} mt-1`} data-testid="filter-branch-refund-status">
              <option value="">Tất cả trạng thái</option>
              <option value="requested">Chờ duyệt</option><option value="approved">Đã duyệt · chờ ghi nhận</option><option value="rejected">Đã từ chối</option><option value="processed">Đã ghi nhận xử lý</option>
            </select>
          </label>
          <label className="text-[11px] font-semibold text-[#718481]">Từ ngày
            <input type="date" value={requestedFrom} onChange={(event) => setFilter(() => setRequestedFrom(event.target.value))} className={`${textInputClass()} mt-1`} />
          </label>
          <label className="text-[11px] font-semibold text-[#718481]">Đến ngày
            <input type="date" value={requestedTo} onChange={(event) => setFilter(() => setRequestedTo(event.target.value))} className={`${textInputClass()} mt-1`} />
          </label>
          <button type="button" onClick={() => void requestsQuery.refetch()} className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-semibold text-[#66817c]"><RefreshCw size={13} />Tải lại</button>
        </div>
      </div>
      {actionError && <p className="mx-4 mt-3 rounded-lg border border-[#efd0c9] bg-[#fff4f0] px-3 py-2 text-xs text-[#934d40] sm:mx-5" role="alert">{actionError}</p>}
      {actionNotice && <p className="mx-4 mt-3 rounded-lg border border-[#c5e4d6] bg-[#f0f8f3] px-3 py-2 text-xs text-[#276e50] sm:mx-5" role="status">{actionNotice}</p>}
      {branchesQuery.isLoading || requestsQuery.isLoading ? <div className="p-4"><QueryState loading onRetry={() => void requestsQuery.refetch()} /></div>
        : branchesQuery.isError ? <div className="p-4"><QueryState loading={false} error={branchesQuery.error} onRetry={() => void branchesQuery.refetch()} /></div>
          : requestsQuery.isError ? <div className="p-4"><QueryState loading={false} error={requestsQuery.error} onRetry={() => void requestsQuery.refetch()} /></div>
          : requests.length === 0 ? <div className="px-5 py-10 text-center text-xs text-[#82918f]">Không có yêu cầu hoàn tiền phù hợp.</div>
              : <div className="divide-y divide-[#edf1ef]">
                {requests.map((request) => (
                  <article key={request.id} className="space-y-3 px-4 py-4 sm:px-5" data-testid={`admin-refund-request-${request.id}`}>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-bold text-[#355153]">{request.publicId}</span><StatusTag value={request.status} /><span className="text-sm font-bold tabular-nums text-[#355153]">{money(request.amount)}</span></div>
                        <p className="mt-1 text-[11px] text-[#82918f]">{branches.find((branch) => branch.id === request.branchId)?.name ?? `Chi nhánh #${request.branchId}`} · Giao dịch {request.originalTransactionPublicId ?? `#${request.originalTransactionId}`} · {request.paymentMethod} · {dateTime(request.requestedAt)} · {request.requestedByName || "Tài khoản đối tác"}</p>
                        <p className="mt-2 text-xs leading-5 text-[#536a68]">{request.reason}</p>
                        {request.reviewedAt && <p className="mt-2 text-[11px] text-[#6d817e]">Quyết định: {request.reviewedByName || "Super Admin"} · {dateTime(request.reviewedAt)}{request.decisionNote ? ` · ${request.decisionNote}` : ""}</p>}
                        {request.processedReference && <p className="mt-1 text-[11px] font-medium text-[#397458]">Mã tham chiếu xử lý: {request.processedReference}</p>}
                        {request.status === "processed" && <p className="mt-1 text-[11px] text-[#6d817e]">Hoàn tất bởi {request.processedByName || "Nhân viên"} · {request.processedAt ? dateTime(request.processedAt) : "Chưa có thời điểm"}{request.processedShiftId ? ` · Ca #${request.processedShiftId}` : ""}</p>}
                      </div>
                      {request.status === "requested" && <div className="flex shrink-0 gap-2">
                        <button type="button" disabled={isBusy} onClick={() => void runAction(() => approve.mutateAsync({ id: request.id, data: { branchId: request.branchId, ...(notes[request.id]?.trim() ? { note: notes[request.id].trim() } : {}) } }), "Đã duyệt yêu cầu. Hãy ghi nhận mã tham chiếu sau khi hoàn tiền thực tế.")} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#176c70] px-3 text-xs font-semibold text-white disabled:opacity-50"><Check size={14} />Duyệt</button>
                        <button type="button" disabled={isBusy || (notes[request.id] ?? "").trim().length < 3} onClick={() => void runAction(() => reject.mutateAsync({ id: request.id, data: { branchId: request.branchId, note: notes[request.id].trim() } }), "Đã từ chối yêu cầu.")} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#e5c8c1] bg-white px-3 text-xs font-semibold text-[#945649] disabled:opacity-50"><X size={14} />Từ chối</button>
                      </div>}
                    </div>
                    {request.status === "requested" && <label className="block max-w-2xl text-[11px] font-semibold text-[#718481]">Ghi chú quyết định
                      <input value={notes[request.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))} maxLength={300} className={`${textInputClass()} mt-1`} placeholder="Bắt buộc khi từ chối" data-testid={`refund-decision-note-${request.id}`} />
                    </label>}
                    {request.status === "approved" && <div className="flex flex-col gap-2 rounded-lg bg-[#f7faf8] p-3 sm:flex-row sm:items-end">
                      <label className="min-w-0 flex-1 text-[11px] font-semibold text-[#718481]">Mã tham chiếu giao dịch hoàn thực tế
                        <input value={references[request.id] ?? ""} onChange={(event) => setReferences((current) => ({ ...current, [request.id]: event.target.value }))} maxLength={120} className={`${textInputClass()} mt-1`} placeholder="Ví dụ: mã biên nhận hoặc chứng từ" data-testid={`refund-process-reference-${request.id}`} />
                      </label>
                      <button type="button" disabled={isBusy || (references[request.id] ?? "").trim().length < 2} onClick={() => void runAction(() => process.mutateAsync({ id: request.id, data: { branchId: request.branchId, manualReference: references[request.id].trim() } }), "Đã lưu mã tham chiếu xử lý hoàn tiền.")} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-[#cbdad7] bg-white px-3 text-xs font-semibold text-[#31575a] disabled:opacity-50"><Check size={14} />Ghi nhận đã xử lý</button>
                    </div>}
                  </article>
                ))}
              </div>}
      <RefundPagination offset={offset} limit={limit} total={page?.total ?? 0} onOffsetChange={setOffset} />
    </Panel>
  );
}
