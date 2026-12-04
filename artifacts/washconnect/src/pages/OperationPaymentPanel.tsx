import { useQuery } from "@tanstack/react-query";
import { Banknote, CheckCircle2, LoaderCircle, QrCode } from "lucide-react";
import { customFetch } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

type PaymentQr = {
  configured: boolean;
  amount: number;
  transferContent: string;
  bankName: string | null;
  accountNumber: string | null;
  accountName: string | null;
  imageUrl: string | null;
};

const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(Math.round(value))} đ`;

/**
 * Thu tiền tại trạm.
 * - Tiền mặt: nhân viên thu, bấm "Đã thu tiền mặt".
 * - Chuyển khoản QR: khách quét mã (số tiền + nội dung WC<mã lượt> đã điền sẵn);
 *   nhân viên thấy tiền về tài khoản thì bấm "Đã nhận chuyển khoản".
 */
export function OperationPaymentPanel({
  visitId,
  method,
  amount,
  busy,
  needShift,
  onCollect,
  onOpenShiftAndCollect,
}: {
  visitId: number;
  method: string;
  amount: number;
  busy: boolean;
  needShift: boolean;
  onCollect: () => void;
  onOpenShiftAndCollect: () => void;
}) {
  const isQr = method === "qr";
  const qrQuery = useQuery({
    queryKey: ["operation-payment-qr", visitId, amount],
    queryFn: () => customFetch<PaymentQr>(`/api/operations/visits/${visitId}/payment-qr`),
    enabled: isQr && visitId > 0,
    staleTime: 60_000,
  });
  const qr = qrQuery.data;

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4" data-testid="payment-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isQr ? <QrCode className="h-4 w-4 text-blue-700" /> : <Banknote className="h-4 w-4 text-emerald-700" />}
          <h3 className="text-sm font-semibold text-slate-900">{isQr ? "Khách chuyển khoản qua QR" : "Thu tiền mặt tại quầy"}</h3>
        </div>
        <span className="font-mono text-lg font-bold text-slate-900">{money(amount)}</span>
      </div>

      {isQr && (
        <div className="mt-3">
          {qrQuery.isLoading && <p className="flex items-center gap-2 text-xs text-slate-500"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Đang tạo mã QR…</p>}
          {qr && !qr.configured && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Trạm chưa khai báo tài khoản nhận chuyển khoản. Vào <b>Cấu hình trạm → bước Thanh toán</b> để thêm ngân hàng và số tài khoản, hoặc đổi sang thu tiền mặt.
            </p>
          )}
          {qr?.imageUrl && (
            <div className="flex flex-wrap items-start gap-4">
              <img src={qr.imageUrl} alt="Mã QR chuyển khoản" className="h-48 w-48 rounded-lg border border-slate-200 bg-white object-contain p-1" />
              <dl className="min-w-[180px] flex-1 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Ngân hàng</dt><dd className="font-medium text-slate-800">{qr.bankName}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Số tài khoản</dt><dd className="font-mono font-medium text-slate-800">{qr.accountNumber}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Chủ tài khoản</dt><dd className="font-medium text-slate-800">{qr.accountName}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Nội dung</dt><dd className="font-mono font-bold text-blue-800">{qr.transferContent}</dd></div>
                <p className="pt-2 leading-relaxed text-slate-500">Khách quét mã bằng app ngân hàng — số tiền và nội dung đã điền sẵn. Khi thấy tiền về đúng nội dung <b>{qr.transferContent}</b>, bấm xác nhận bên dưới.</p>
              </dl>
            </div>
          )}
        </div>
      )}

      {needShift ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
          <span>Bạn chưa mở ca thu ngân tại trạm này. Mở ca để khoản thu được ghi vào sổ của ca.</span>
          <Button disabled={busy} onClick={onOpenShiftAndCollect} className="h-8 bg-blue-700 text-white hover:bg-blue-800" data-testid="button-open-shift-collect">Mở ca &amp; ghi nhận</Button>
        </div>
      ) : (
        <div className="mt-3 flex justify-end">
          <Button disabled={busy || (isQr && !qr?.configured)} onClick={onCollect} className="h-9 gap-2 bg-emerald-700 text-white hover:bg-emerald-800" data-testid="button-mark-paid">
            <CheckCircle2 className="h-4 w-4" />{isQr ? "Đã nhận chuyển khoản" : "Đã thu tiền mặt"}
          </Button>
        </div>
      )}
    </div>
  );
}
