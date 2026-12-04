import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle, QrCode, Trash2 } from "lucide-react";
import { customFetch } from "@workspace/api-client-react";

type Bank = { bin: string; shortName: string; name: string };
type BankQr = { bankBin: string; accountNumber: string; accountName: string };
type Response = { bankQr: BankQr | null; banks: Bank[] };

const empty: BankQr = { bankBin: "", accountNumber: "", accountName: "" };

/** Tài khoản ngân hàng của trạm để tạo mã QR chuyển khoản (VietQR) tại quầy. */
export function BankQrSetupCard({ locationId }: { locationId: string }) {
  const cache = useQueryClient();
  const key = ["location-bank-qr", locationId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => customFetch<Response>(`/api/v1/payment-config/locations/${locationId}/bank-qr`),
    enabled: !!locationId,
  });
  const [draft, setDraft] = useState<BankQr>(empty);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => { setDraft(query.data?.bankQr ?? empty); }, [query.data?.bankQr]);

  const submit = async (body: BankQr | { remove: true }) => {
    setBusy(true);
    setNotice("");
    try {
      const data = await customFetch<Response>(`/api/v1/payment-config/locations/${locationId}/bank-qr`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      cache.setQueryData(key, data);
      setNotice("remove" in body ? "Đã gỡ tài khoản nhận chuyển khoản." : "Đã lưu. Quầy thu ngân sẽ hiện mã QR với số tiền và nội dung điền sẵn.");
    } catch (error) {
      const message = (error as { data?: { error?: string } })?.data?.error;
      setNotice(`Chưa lưu được: ${message ?? "kiểm tra lại thông tin."}`);
    } finally {
      setBusy(false);
    }
  };

  const valid = draft.bankBin && /^[0-9A-Za-z]{4,30}$/.test(draft.accountNumber.trim()) && draft.accountName.trim().length >= 2;
  const inputClass = "h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-blue-200";

  return (
    <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4" data-testid="bank-qr-setup">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700"><QrCode size={18} /></span>
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Tài khoản nhận chuyển khoản (QR)</h3>
          <p className="mt-0.5 text-xs text-slate-500">Khách quét mã VietQR tại quầy; số tiền và nội dung <code>WC&lt;mã lượt&gt;</code> được điền sẵn để đối soát.</p>
        </div>
      </div>
      {query.isLoading ? <p className="mt-3 flex items-center gap-2 text-xs text-slate-500"><LoaderCircle size={14} className="animate-spin" />Đang tải…</p> : (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-medium text-slate-600">Ngân hàng
            <select className={`${inputClass} mt-1`} value={draft.bankBin} onChange={(e) => setDraft({ ...draft, bankBin: e.target.value })} data-testid="select-bank">
              <option value="">— Chọn ngân hàng —</option>
              {(query.data?.banks ?? []).map((bank) => <option key={bank.bin} value={bank.bin}>{bank.shortName} — {bank.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">Số tài khoản
            <input className={`${inputClass} mt-1 font-mono`} value={draft.accountNumber} onChange={(e) => setDraft({ ...draft, accountNumber: e.target.value.replace(/\s/g, "") })} placeholder="vd: 0123456789" data-testid="input-account-number" />
          </label>
          <label className="text-xs font-medium text-slate-600">Tên chủ tài khoản
            <input className={`${inputClass} mt-1 uppercase`} value={draft.accountName} onChange={(e) => setDraft({ ...draft, accountName: e.target.value.toUpperCase() })} placeholder="CONG TY TNHH ..." data-testid="input-account-name" />
          </label>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        {notice && <span className={`mr-auto text-xs ${notice.startsWith("Chưa") ? "text-red-700" : "text-emerald-700"}`} role="status">{notice}</span>}
        {query.data?.bankQr && <button type="button" disabled={busy} onClick={() => void submit({ remove: true })} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 px-3 text-xs text-slate-600 hover:bg-slate-50"><Trash2 size={14} />Gỡ</button>}
        <button type="button" disabled={busy || !valid} onClick={() => void submit({ ...draft, accountNumber: draft.accountNumber.trim(), accountName: draft.accountName.trim() })} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-xs font-semibold text-white disabled:opacity-50" data-testid="button-save-bank-qr">
          {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />}Lưu tài khoản
        </button>
      </div>
    </section>
  );
}
