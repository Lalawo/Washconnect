import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetOperationShiftQueryKey,
  getListOperationTransactionsQueryKey,
  getListOperationVisitsQueryKey,
  useCreateOperationAdjustment,
  useGetOperationShift,
  useListOperationTransactions,
  useOpenOperationShift,
  useCloseOperationShift,
  useRefundOperationTransaction,
} from "@workspace/api-client-react";
import type { BranchOperationTransaction } from "@workspace/api-client-react";
import { Check, CircleDollarSign, LockKeyhole, RefreshCw, RotateCcw, UnlockKeyhole } from "lucide-react";

const money = (amount: number) => new Intl.NumberFormat("vi-VN").format(amount) + " ₫";
const businessDate = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

function errorText(error: unknown) {
  const candidate = error as { message?: string; data?: { error?: string } };
  return candidate.data?.error || candidate.message || "Không thể hoàn tất thao tác.";
}

export function CashShiftPanel({ branchId, canManage }: { branchId: number; canManage: boolean }) {
  const queryClient = useQueryClient();
  const shiftKey = getGetOperationShiftQueryKey({ branchId });
  const transactionsParams = { branchId, date: businessDate() };
  const transactionsKey = getListOperationTransactionsQueryKey(transactionsParams);
  const shiftQuery = useGetOperationShift({ branchId }, {
    query: { queryKey: shiftKey, refetchInterval: 15000, refetchOnWindowFocus: true },
  });
  const transactionsQuery = useListOperationTransactions(transactionsParams, {
    query: { queryKey: transactionsKey, refetchInterval: 20000, enabled: branchId > 0 },
  });
  const openShift = useOpenOperationShift();
  const closeShift = useCloseOperationShift();
  const refundTransaction = useRefundOperationTransaction();
  const createAdjustment = useCreateOperationAdjustment();
  const [openingCash, setOpeningCash] = useState("0");
  const [countedCash, setCountedCash] = useState("");
  const [closingNote, setClosingNote] = useState("");
  const [refundTarget, setRefundTarget] = useState<BranchOperationTransaction | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [adjustmentAmount, setAdjustmentAmount] = useState("");
  const [adjustmentMethod, setAdjustmentMethod] = useState<"cash" | "qr">("cash");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const shift = shiftQuery.data;
  const transactions = transactionsQuery.data ?? [];
  const remainingRefund = (transaction: BranchOperationTransaction) => Math.max(0, transaction.amount - transactions
    .filter((entry) => entry.transactionType === "refund" && entry.originalTransactionId === transaction.id)
    .reduce((sum, entry) => sum + Math.abs(entry.amount), 0));

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: shiftKey });
    void queryClient.invalidateQueries({ queryKey: transactionsKey });
    void queryClient.invalidateQueries({ queryKey: getListOperationVisitsQueryKey({ branchId }) });
  };

  const startShift = () => {
    if (!canManage) return;
    setError("");
    setNotice("");
    openShift.mutate({ data: {
      branchId,
      openingCash: Number(openingCash) || 0,
    } }, {
      onSuccess: () => {
        setNotice("Đã mở ca. Các khoản thu tiền mặt và QR sẽ được gắn vào ca này.");
        refresh();
      },
      onError: (cause) => setError(errorText(cause)),
    });
  };

  const finishShift = () => {
    if (!canManage || !shift) return;
    setError("");
    setNotice("");
    closeShift.mutate({ id: shift.id, data: {
      branchId,
      countedCash: Number(countedCash),
      closingNote: closingNote.trim() || undefined,
    } }, {
      onSuccess: (closed) => {
        setCountedCash(String(closed.countedCash ?? ""));
        setNotice(`Đã đóng ca. Chênh lệch tiền mặt: ${money(closed.variance ?? 0)}.`);
        refresh();
      },
      onError: (cause) => setError(errorText(cause)),
    });
  };

  const submitRefund = () => {
    if (!canManage || !refundTarget) return;
    setError("");
    refundTransaction.mutate({
      id: refundTarget.id,
      data: {
        branchId,
        amount: Number(refundAmount),
        reason: refundReason.trim(),
        idempotencyKey: crypto.randomUUID(),
      },
    }, {
      onSuccess: () => {
        setRefundTarget(null);
        setRefundAmount("");
        setRefundReason("");
        setNotice("Đã ghi nhận hoàn tiền trong sổ giao dịch.");
        refresh();
      },
      onError: (cause) => setError(errorText(cause)),
    });
  };

  const submitAdjustment = () => {
    if (!canManage) return;
    setError("");
    createAdjustment.mutate({ data: {
      branchId,
      amount: Number(adjustmentAmount),
      paymentMethod: adjustmentMethod,
      reason: adjustmentReason.trim(),
      idempotencyKey: crypto.randomUUID(),
    } }, {
      onSuccess: () => {
        setAdjustmentOpen(false);
        setAdjustmentAmount("");
        setAdjustmentReason("");
        setNotice("Đã ghi nhận khoản điều chỉnh và lưu nhân viên thực hiện.");
        refresh();
      },
      onError: (cause) => setError(errorText(cause)),
    });
  };

  return <section className="sw-cash-panel">
    <div className="sw-cash-panel-head">
      <div className="sw-cash-icon"><CircleDollarSign size={18} /></div>
      <div className="min-w-0">
        <span className="sw-eyebrow">QUỸ VÀ GIAO DỊCH</span>
        <h2>Ca làm việc</h2>
        <p>{shift ? `Mở lúc ${new Date(shift.openedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}` : "Mở ca trước khi xác nhận khoản thu tiền mặt hoặc QR."}</p>
      </div>
      <span className={`sw-cash-status ${shift ? "is-open" : "is-closed"}`}><i />{shift ? "Đang mở" : "Chưa mở"}</span>
    </div>

    {shiftQuery.isError && <p className="sw-cash-error" role="alert">{errorText(shiftQuery.error)}</p>}
    {shiftQuery.isLoading ? <div className="sw-cash-loading"><RefreshCw size={14} className="sw-spin" />Đang tải trạng thái ca…</div> : shift ? (
      <div className="sw-cash-grid">
        <div><small>TIỀN ĐẦU CA</small><strong>{money(shift.openingCash)}</strong></div>
        <div><small>TIỀN MẶT DỰ KIẾN</small><strong>{money(shift.totals.expectedCash)}</strong></div>
        <div><small>THU QR / VÍ</small><strong>{money(shift.totals.qr + shift.totals.wallet)}</strong></div>
        <div><small>SỐ GIAO DỊCH</small><strong>{shift.totals.transactionCount}</strong></div>
        {canManage ? <>
          <label className="sw-cash-field"><span>Tiền mặt kiểm đếm</span><input type="number" min="0" step="1000" value={countedCash} onChange={(event) => setCountedCash(event.target.value)} placeholder={String(shift.totals.expectedCash)} data-testid="input-cash-counted" /></label>
          <label className="sw-cash-field"><span>Ghi chú đóng ca</span><input value={closingNote} onChange={(event) => setClosingNote(event.target.value)} maxLength={300} placeholder="Ghi chú nếu có chênh lệch" data-testid="input-cash-closing-note" /></label>
          <button className="sw-cash-button" onClick={finishShift} disabled={closeShift.isPending || countedCash === "" || Number(countedCash) < 0} data-testid="button-close-cash-shift">
            {closeShift.isPending ? <RefreshCw size={14} className="sw-spin" /> : <LockKeyhole size={14} />} {closeShift.isPending ? "Đang đóng ca…" : "Đóng ca"}
          </button>
        </> : <p className="col-span-full rounded-lg border border-[#5c5034] bg-[#242117] px-3 py-2 text-xs text-[#ddc982]" role="note">Bạn chỉ có quyền xem ca và giao dịch. Nhân viên thu ngân hoặc quản lý được cấp quyền có thể đóng ca.</p>}
      </div>
    ) : (
      canManage ? <div className="sw-cash-open-row">
        <label className="sw-cash-field"><span>Tiền đầu ca</span><input type="number" min="0" step="1000" value={openingCash} onChange={(event) => setOpeningCash(event.target.value)} data-testid="input-cash-opening" /></label>
        <button className="sw-cash-button" onClick={startShift} disabled={openShift.isPending || Number(openingCash) < 0} data-testid="button-open-cash-shift">
          {openShift.isPending ? <RefreshCw size={14} className="sw-spin" /> : <UnlockKeyhole size={14} />} {openShift.isPending ? "Đang mở ca…" : "Mở ca"}
        </button>
      </div> : <p className="rounded-lg border border-[#5c5034] bg-[#242117] px-3 py-3 text-xs text-[#ddc982]" role="note">Chưa có ca mở. Tài khoản của bạn chỉ có quyền xem; hãy nhờ nhân viên thu ngân hoặc quản lý mở ca.</p>
    )}

    {(notice || error) && <div className={`sw-cash-notice ${error ? "is-error" : ""}`} role="status">{error || notice}</div>}

    <div className="sw-cash-transactions">
      <div className="sw-cash-transactions-head"><strong>Giao dịch hôm nay</strong><div><span>{transactions.length} bản ghi</span>{canManage && shift && <button type="button" onClick={() => { setAdjustmentOpen(true); setError(""); }} className="sw-cash-adjust-button" data-testid="button-cash-adjustment">Điều chỉnh</button>}</div></div>
      {transactionsQuery.isLoading ? <p className="sw-cash-loading"><RefreshCw size={13} className="sw-spin" />Đang tải sổ giao dịch…</p> : transactionsQuery.isError ? <p className="sw-cash-error">Không tải được sổ giao dịch.</p> : transactions.length === 0 ? <p className="sw-cash-empty">Chưa có giao dịch trong ngày.</p> : (
        <div className="sw-cash-transaction-list">
          {transactions.slice(0, 8).map((transaction) => <div className="sw-cash-transaction" key={transaction.id}>
            <div><strong>{transaction.transactionType === "refund" ? "Hoàn tiền" : transaction.transactionType === "benefit_redemption" ? "Dùng gói" : transaction.transactionType === "corporate_credit" ? "Công nợ doanh nghiệp" : "Thanh toán"}</strong><small>{transaction.publicId} · {new Date(transaction.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · {transaction.paymentMethod.toUpperCase()}</small></div>
            <b className={transaction.amount < 0 ? "is-negative" : ""}>{money(transaction.amount)}</b>
            {canManage && shift && transaction.transactionType === "payment" && remainingRefund(transaction) > 0 && <button type="button" onClick={() => { setRefundTarget(transaction); setRefundAmount(String(remainingRefund(transaction))); setRefundReason(""); setError(""); }} aria-label={`Hoàn tiền giao dịch ${transaction.publicId}`} data-testid={`button-refund-${transaction.id}`}><RotateCcw size={14} /></button>}
          </div>)}
        </div>
      )}
    </div>

    {canManage && refundTarget && <div className="sw-refund-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRefundTarget(null); }}>
      <section className="sw-refund-dialog" role="dialog" aria-modal="true" aria-label="Ghi nhận hoàn tiền">
        <div><span className="sw-eyebrow">GIAO DỊCH {refundTarget.publicId}</span><h3>Ghi nhận hoàn tiền</h3><p>Số còn có thể hoàn tối đa {money(remainingRefund(refundTarget))}. Ví khách hàng được cộng lại tự động nếu giao dịch dùng ví.</p></div>
        <label className="sw-cash-field"><span>Số tiền hoàn</span><input type="number" min="1" max={remainingRefund(refundTarget)} step="1000" value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} /></label>
        <label className="sw-cash-field"><span>Lý do hoàn tiền</span><textarea value={refundReason} onChange={(event) => setRefundReason(event.target.value)} maxLength={300} minLength={3} rows={3} /></label>
        {error && <p className="sw-cash-error" role="alert">{error}</p>}
        <div className="sw-refund-actions"><button type="button" onClick={() => setRefundTarget(null)}>Hủy</button><button type="button" onClick={submitRefund} disabled={refundTransaction.isPending || !refundReason.trim() || Number(refundAmount) <= 0 || Number(refundAmount) > remainingRefund(refundTarget)}>{refundTransaction.isPending ? <RefreshCw size={14} className="sw-spin" /> : <Check size={14} />} Xác nhận hoàn</button></div>
      </section>
    </div>}
    {canManage && adjustmentOpen && <div className="sw-refund-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAdjustmentOpen(false); }}>
      <section className="sw-refund-dialog" role="dialog" aria-modal="true" aria-label="Ghi nhận điều chỉnh">
        <div><span className="sw-eyebrow">CA {shift?.id}</span><h3>Ghi nhận điều chỉnh</h3><p>Nhập số dương để cộng, số âm để trừ. Điều chỉnh tiền mặt sẽ cập nhật tiền mặt dự kiến khi đóng ca.</p></div>
        <label className="sw-cash-field"><span>Số tiền điều chỉnh</span><input type="number" step="1000" value={adjustmentAmount} onChange={(event) => setAdjustmentAmount(event.target.value)} placeholder="Ví dụ: -50000" /></label>
        <label className="sw-cash-field"><span>Phương thức</span><select value={adjustmentMethod} onChange={(event) => setAdjustmentMethod(event.target.value as "cash" | "qr")}><option value="cash">Tiền mặt</option><option value="qr">QR / chuyển khoản</option></select></label>
        <label className="sw-cash-field"><span>Lý do điều chỉnh</span><textarea value={adjustmentReason} onChange={(event) => setAdjustmentReason(event.target.value)} maxLength={300} minLength={3} rows={3} /></label>
        {error && <p className="sw-cash-error" role="alert">{error}</p>}
        <div className="sw-refund-actions"><button type="button" onClick={() => setAdjustmentOpen(false)}>Hủy</button><button type="button" onClick={submitAdjustment} disabled={createAdjustment.isPending || !adjustmentReason.trim() || !Number(adjustmentAmount)}>{createAdjustment.isPending ? <RefreshCw size={14} className="sw-spin" /> : <Check size={14} />} Lưu điều chỉnh</button></div>
      </section>
    </div>}
  </section>;
}
