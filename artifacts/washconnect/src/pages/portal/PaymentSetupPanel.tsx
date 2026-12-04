import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, CreditCard, LoaderCircle, LockKeyhole, RefreshCw } from "lucide-react";
import {
  getGetLocationPaymentConfigurationQueryKey,
  useGetLocationPaymentConfiguration,
  useSetLocationPaymentMethod,
} from "@workspace/api-client-react";
import { BankQrSetupCard } from "./BankQrSetupCard";

type Props = { locationId: string };

export function PaymentSetupPanel({ locationId }: Props) {
  const cache = useQueryClient();
  const query = useGetLocationPaymentConfiguration(locationId, {
    query: { enabled: !!locationId, queryKey: getGetLocationPaymentConfigurationQueryKey(locationId) },
  });
  const setMethod = useSetLocationPaymentMethod();
  const [drafts, setDrafts] = useState<Record<string, { merchantReference: string; terminalReference: string }>>({});
  const [notice, setNotice] = useState("");

  const save = (method: NonNullable<typeof query.data>["methods"][number], enabled: boolean) => {
    setNotice("");
    setMethod.mutate({
      locationId,
      data: {
        methodId: method.methodId,
        enabled,
        merchantReference: (drafts[method.methodId]?.merchantReference ?? method.merchantReference).trim(),
        terminalReference: (drafts[method.methodId]?.terminalReference ?? method.terminalReference).trim(),
      },
    }, {
      onSuccess: () => {
        setNotice("Đã lưu cấu hình phương thức tại địa điểm.");
        void cache.invalidateQueries({ queryKey: getGetLocationPaymentConfigurationQueryKey(locationId) });
      },
      onError: () => setNotice("Chưa lưu được thay đổi. Vui lòng thử lại."),
    });
  };

  return (
    <section className="wc-payment-panel" aria-labelledby="location-payments-title">
      <div className="wc-payment-panel-head">
        <div className="wc-payment-mark"><CreditCard size={18} /></div>
        <div className="min-w-0 flex-1">
          <p className="wc-payment-kicker">THIẾT LẬP ĐỊA ĐIỂM</p>
          <h2 id="location-payments-title" className="wc-payment-title">Phương thức thanh toán</h2>
          <p className="wc-payment-subtitle">{query.data ? `${query.data.locationName}${query.data.partnerName ? ` · ${query.data.partnerName}` : ""}` : "Chỉ bật phương thức đã được cấp cho đối tác."}</p>
        </div>
        <span className="wc-scope-pill"><LockKeyhole size={12} /> Phạm vi địa điểm</span>
      </div>
      <div className="wc-payment-disclaimer">Bật phương thức khách được dùng tại trạm. Với chuyển khoản QR, khai báo tài khoản nhận tiền ở cuối trang.</div>

      {query.isLoading ? <div className="wc-payment-skeleton" aria-label="Đang tải cấu hình"><i /><i /><i /></div> : null}
      {query.isError ? <div className="wc-payment-state wc-payment-error" role="alert"><AlertCircle size={18} /><div><b>Không tải được cấu hình</b><span>Kiểm tra kết nối rồi thử lại.</span></div><button type="button" onClick={() => void query.refetch()} aria-label="Tải lại" data-testid="button-retry-location-payments"><RefreshCw size={15} /> Thử lại</button></div> : null}
      {query.data && query.data.methods.length === 0 ? <div className="wc-payment-empty"><CreditCard size={22} /><b>Chưa có phương thức được cấp</b><span>Liên hệ quản trị nền tảng để được cấp phương thức cho đối tác.</span></div> : null}
      {query.data && query.data.methods.length > 0 ? <div className="wc-payment-method-list">
        {query.data.methods.map((method) => {
          const values = drafts[method.methodId] ?? { merchantReference: method.merchantReference, terminalReference: method.terminalReference };
          return <article className="wc-location-method" key={method.methodId} data-testid={`payment-location-method-${method.methodId}`}>
            <div className="wc-location-method-main">
                <span className={`wc-method-glyph ${method.effectiveEnabled ? "is-on" : ""}`}><CreditCard size={16} /></span>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b>{method.methodName}</b><code>{method.methodCode}</code><span className={`rounded-full px-2 py-0.5 text-[8px] font-bold ${method.effectiveEnabled ? "bg-[#e8f4ec] text-[#397b65]" : method.enabled ? "bg-[#fff2e8] text-[#9a6540]" : "bg-[#f1f5f2] text-[#7b8d85]"}`}>{method.effectiveEnabled ? "Được bật tại trạm" : method.enabled ? "Bị chặn theo quyền cấp" : "Chưa bật"}</span></div><p>{categoryLabel(method.category)} <span>·</span> {method.provider?.providerName ?? "Chưa gán nhà cung cấp"}</p></div>
              <label className={`wc-toggle ${!method.canEnable && !method.enabled ? "is-disabled" : ""}`}>
                <input type="checkbox" checked={method.enabled} disabled={!method.canEnable && !method.enabled || setMethod.isPending} onChange={(event) => save(method, event.target.checked)} aria-label={`${method.enabled ? "Tắt" : "Bật"} ${method.methodName}`} data-testid={`toggle-location-payment-${method.methodId}`} />
                <span />
              </label>
            </div>
            {method.blockedReason && !method.canEnable && <p className="wc-method-blocked"><LockKeyhole size={12} /> {method.blockedReason}</p>}
            {(method.canEnable || method.enabled) && <div className="wc-reference-fields">
              <label>Mã đơn vị bán hàng <input value={values.merchantReference} maxLength={120} onChange={(e) => setDrafts((old) => ({ ...old, [method.methodId]: { ...values, merchantReference: e.target.value } }))} placeholder="Không bắt buộc" data-testid={`input-merchant-reference-${method.methodId}`} /></label>
              <label>Mã thiết bị / quầy <input value={values.terminalReference} maxLength={120} onChange={(e) => setDrafts((old) => ({ ...old, [method.methodId]: { ...values, terminalReference: e.target.value } }))} placeholder="Không bắt buộc" data-testid={`input-terminal-reference-${method.methodId}`} /></label>
              <button type="button" onClick={() => save(method, method.enabled)} disabled={setMethod.isPending || !method.canEnable && !method.enabled} data-testid={`button-save-location-payment-${method.methodId}`}><Check size={14} /> Lưu thông tin</button>
            </div>}
            {method.enabled && !method.effectiveEnabled && <p className="wc-method-blocked"><LockKeyhole size={12} /> Đã lưu bật tại trạm nhưng đang bị chặn theo quyền cấp phía trên.</p>}
            <div className="wc-inheritance"><span>Nguồn cấu hình <b>{sourceLabel(method.configurationSource)}</b></span><span>{method.updatedAt ? `Cập nhật ${formatDate(method.updatedAt)}` : "Chưa có lần cập nhật"}</span></div>
          </article>;
        })}
      </div> : null}
      {setMethod.isPending && <p className="wc-payment-feedback"><LoaderCircle size={14} className="animate-spin" /> Đang lưu thay đổi…</p>}
      {notice && <p className={`wc-payment-feedback ${notice.startsWith("Chưa") ? "is-error" : "is-success"}`} role="status">{notice}</p>}
      <BankQrSetupCard locationId={locationId} />
    </section>
  );
}

function categoryLabel(value: string) {
  return ({ offline: "Tiền mặt / tại quầy", bank: "Ngân hàng", card: "Thẻ", wallet: "Ví điện tử", package: "Gói dịch vụ", corporate: "Doanh nghiệp" } as Record<string, string>)[value] ?? value;
}
function sourceLabel(value: string) {
  return ({ platform: "Nền tảng", partner: "Đối tác", location: "Địa điểm" } as Record<string, string>)[value] ?? value;
}
function formatDate(value: string) { return new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)); }
