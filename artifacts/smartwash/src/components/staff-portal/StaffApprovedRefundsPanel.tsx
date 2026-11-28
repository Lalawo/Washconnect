import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetOperationShiftQueryKey,
  getListOperationRefundRequestsQueryKey,
  getListOperationTransactionsQueryKey,
  useGetOperationShift,
  useListOperationRefundRequests,
  useProcessOperationRefundRequest,
} from "@workspace/api-client-react";
import { Check, CircleDollarSign, RefreshCw } from "lucide-react";

const money = (amount: number) => `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
const dateTime = (value: string | Date) => new Date(value).toLocaleString("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
});

function errorText(error: unknown) {
  const candidate = error as { message?: string; data?: { error?: string } };
  return candidate.data?.error || candidate.message || "Không thể hoàn tất thao tác.";
}

export function StaffApprovedRefundsPanel({
  branchId,
  canProcess,
}: {
  branchId: number;
  canProcess: boolean;
}) {
  const queryClient = useQueryClient();
  const shiftQuery = useGetOperationShift({ branchId }, {
    query: {
      queryKey: getGetOperationShiftQueryKey({ branchId }),
      refetchInterval: 15000,
      refetchOnWindowFocus: true,
    },
  });
  const refundParams = { branchId, limit: 100, offset: 0 };
  const refundQuery = useListOperationRefundRequests(refundParams, {
    query: {
      queryKey: getListOperationRefundRequestsQueryKey(refundParams),
      refetchInterval: 20000,
      refetchOnWindowFocus: true,
    },
  });
  const processRefund = useProcessOperationRefundRequest();
  const [references, setReferences] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const shift = shiftQuery.data;
  const requests = refundQuery.data?.items ?? [];

  const completeRefund = async (id: number) => {
    const manualReference = references[id]?.trim() ?? "";
    if (!canProcess) {
      setError("Chỉ thu ngân hoặc quản lý địa điểm có quyền vận hành mới được xử lý.");
      return;
    }
    if (shift?.status !== "open") {
      setError("Mở ca của bạn tại chi nhánh này trước khi xử lý hoàn tiền.");
      return;
    }
    if (manualReference.length < 2) {
      setError("Nhập mã chứng từ hoặc mã tham chiếu đã xử lý.");
      return;
    }
    setError("");
    setNotice("");
    try {
      await processRefund.mutateAsync({
        id,
        data: { branchId, manualReference },
      });
      setReferences((current) => ({ ...current, [id]: "" }));
      setNotice("Đã ghi nhận hoàn tiền vào sổ của ca đang mở.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListOperationRefundRequestsQueryKey(refundParams) }),
        queryClient.invalidateQueries({ queryKey: getGetOperationShiftQueryKey({ branchId }) }),
        queryClient.invalidateQueries({
          queryKey: getListOperationTransactionsQueryKey({ branchId }),
        }),
      ]);
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-[#294449] bg-[#111d21]" data-testid="staff-approved-refunds">
      <div className="flex items-start justify-between gap-3 border-b border-[#263b3d] px-4 py-4 sm:px-5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#1a3438] text-[#80d9ca]"><CircleDollarSign size={17} /></span>
          <div>
            <h2 className="text-sm font-semibold text-[#edf7f5]">Hoàn tiền đã được duyệt</h2>
            <p className="mt-1 text-xs leading-5 text-[#91aaa5]">Chỉ ghi nhận khoản hoàn đã xử lý thực tế. Không gọi cổng thanh toán.</p>
          </div>
        </div>
        <button type="button" onClick={() => void refundQuery.refetch()} className="rounded-lg border border-[#365257] p-2 text-[#9bb4b0] hover:bg-white/5" aria-label="Tải lại yêu cầu hoàn tiền" data-testid="button-refresh-approved-refunds">
          <RefreshCw size={14} />
        </button>
      </div>

      {error && <p className="mx-4 mt-3 rounded-lg border border-[#684246] bg-[#271b1d] px-3 py-2 text-xs text-[#f0b7b7] sm:mx-5" role="alert">{error}</p>}
      {notice && <p className="mx-4 mt-3 rounded-lg border border-[#34564c] bg-[#152a24] px-3 py-2 text-xs text-[#a5dec1] sm:mx-5" role="status">{notice}</p>}
      {refundQuery.isLoading ? (
        <p className="px-5 py-6 text-xs text-[#91aaa5]">Đang tải yêu cầu hoàn tiền…</p>
      ) : refundQuery.isError ? (
        <div className="flex items-center justify-between gap-3 px-5 py-5 text-xs text-[#f0b7b7]" role="alert">
          <span>{errorText(refundQuery.error)}</span>
          <button type="button" onClick={() => void refundQuery.refetch()} className="font-semibold underline">Thử lại</button>
        </div>
      ) : requests.length === 0 ? (
        <p className="px-5 py-7 text-center text-xs text-[#819895]">Chưa có yêu cầu hoàn tiền tại chi nhánh này.</p>
      ) : (
        <div className="divide-y divide-[#263b3d]">
          {requests.map((request) => {
            const approved = request.status === "approved";
            const processed = request.status === "processed";
            return (
              <article key={request.id} className="space-y-3 px-4 py-4 sm:px-5" data-testid={`staff-refund-request-${request.id}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#b5d9d0]">{request.publicId}</span>
                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${approved ? "bg-[#302a19] text-[#e2cc8f]" : processed ? "bg-[#17342a] text-[#a4dec0]" : request.status === "rejected" ? "bg-[#342222] text-[#e6a9a0]" : "bg-[#1d3038] text-[#a9c5d1]"}`}>
                    {approved ? "Đã duyệt · chờ xử lý" : processed ? "Đã hoàn tất" : request.status === "rejected" ? "Đã từ chối" : "Chờ Super Admin duyệt"}
                  </span>
                  <strong className="ml-auto text-sm tabular-nums text-[#eaf4f1]">{money(request.amount)}</strong>
                </div>
                <p className="text-[11px] text-[#91aaa5]">Giao dịch {request.originalTransactionPublicId ?? `#${request.originalTransactionId}`} · {dateTime(request.requestedAt)} · {request.paymentMethod.toUpperCase()}</p>
                <p className="text-xs leading-5 text-[#c2d3cf]">{request.reason}</p>
                {request.reviewedAt && <p className="text-[11px] text-[#91aaa5]">Duyệt bởi {request.reviewedByName || "Super Admin"} · {dateTime(request.reviewedAt)}{request.decisionNote ? ` · ${request.decisionNote}` : ""}</p>}
                {processed && (
                  <div className="rounded-lg border border-[#2d4b41] bg-[#142521] px-3 py-2.5 text-[11px] leading-5 text-[#b4d4c9]">
                    Hoàn tất bởi {request.processedByName || "Nhân viên"} · {request.processedAt ? dateTime(request.processedAt) : "Chưa có thời điểm"}
                    {request.processedShiftId ? ` · Ca #${request.processedShiftId}` : ""}
                    {request.processedReference ? ` · Mã: ${request.processedReference}` : ""}
                  </div>
                )}
                {approved && (
                  <div className="grid gap-2 rounded-xl border border-[#2c4548] bg-[#0e1a1e] p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                    {!canProcess ? (
                      <p className="text-xs text-[#ddc982]">Chỉ thu ngân hoặc quản lý địa điểm có quyền vận hành mới được hoàn tất yêu cầu.</p>
                    ) : (
                      <>
                        <label className="text-[11px] font-semibold text-[#a8bfba]">
                          Mã chứng từ / tham chiếu hoàn
                          <input
                            value={references[request.id] ?? ""}
                            onChange={(event) => setReferences((current) => ({ ...current, [request.id]: event.target.value }))}
                            maxLength={120}
                            minLength={2}
                            className="mt-1 h-10 w-full rounded-lg border border-[#365257] bg-[#0a1518] px-3 text-xs text-[#edf7f5] outline-none focus:border-[#55b99a]"
                            placeholder="Nhập mã xác nhận giao dịch thực tế"
                            data-testid={`staff-refund-reference-${request.id}`}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void completeRefund(request.id)}
                          disabled={processRefund.isPending || !references[request.id]?.trim() || shift?.status !== "open"}
                          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#37b895] px-4 text-xs font-bold text-[#09221c] disabled:cursor-not-allowed disabled:opacity-45"
                          data-testid={`button-staff-process-refund-${request.id}`}
                        >
                          {processRefund.isPending ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                          {processRefund.isPending ? "Đang ghi nhận…" : "Xác nhận đã hoàn"}
                        </button>
                        {shift?.status !== "open" && <p className="text-[11px] text-[#ddc982]" role="note">Cần mở ca của bạn tại chi nhánh này trước khi xác nhận.</p>}
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {shiftQuery.isError && <p className="border-t border-[#263b3d] px-5 py-3 text-[11px] text-[#f0b7b7]" role="alert">Không kiểm tra được trạng thái ca. Hãy tải lại trước khi xử lý.</p>}
    </section>
  );
}
