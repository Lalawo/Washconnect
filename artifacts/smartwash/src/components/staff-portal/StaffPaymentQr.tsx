import { useQuery } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";

type PaymentQr = {
  configured: boolean;
  amount: number;
  transferContent: string;
  bankName: string | null;
  accountNumber: string | null;
  accountName: string | null;
  imageUrl: string | null;
};

/** Mã QR chuyển khoản cho lượt xe: khách quét, nhân viên xác nhận khi tiền về đúng nội dung. */
export function StaffPaymentQr({ visitId }: { visitId: number }) {
  const query = useQuery({
    queryKey: ["operation-payment-qr", visitId],
    queryFn: () => customFetch<PaymentQr>(`/api/operations/visits/${visitId}/payment-qr`),
  });
  const qr = query.data;
  if (query.isLoading) return <p className="sw-field-wide text-xs text-[#82918f]">Đang tạo mã QR…</p>;
  if (!qr?.configured) return <p className="sw-field-wide text-xs text-[#edc18c]">Trạm chưa khai báo tài khoản nhận chuyển khoản. Nhờ quản lý vào Cấu hình trạm → Thanh toán, hoặc thu tiền mặt.</p>;
  return <div className="sw-field-wide flex flex-wrap items-start gap-4">
    {qr.imageUrl && <img src={qr.imageUrl} alt="Mã QR chuyển khoản" className="h-52 w-52 rounded-lg bg-white object-contain p-1" />}
    <div className="min-w-[160px] flex-1 space-y-1 text-xs text-[#bad0cd]">
      <p className="text-lg font-bold text-[#e8f4f1]">{new Intl.NumberFormat("vi-VN").format(qr.amount)} đ</p>
      <p>{qr.bankName} · <span className="font-mono">{qr.accountNumber}</span></p>
      <p>{qr.accountName}</p>
      <p>Nội dung: <b className="font-mono text-[#e8f4f1]">{qr.transferContent}</b></p>
      <p className="pt-2 text-[#82918f]">Khách quét bằng app ngân hàng. Chỉ bấm xác nhận khi đã thấy tiền về đúng số tiền và nội dung.</p>
    </div>
  </div>;
}
