import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { ActionButton, errorText, Feedback, FormField, SubmitLabel, textInputClass, useNotice } from "./PortalPrimitives";

type Province = { id: string; provinceName: string };
type Ward = { id: string; wardName: string };
type SiteAddress = { id: string; provinceId: string; wardId: string | null; addressLine: string; provinceName: string; effectiveFrom: string; effectiveTo: string | null };

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());

/** Station address by the two-level units in force (province, then ward), stored with its history next to the older address. */
export function StationAdministrativeAddress({ siteId, addressLine }: { siteId: string; addressLine: string }) {
  const client = useQueryClient();
  const { notice, setNotice } = useNotice();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [provinceId, setProvinceId] = useState("");
  const [wardId, setWardId] = useState("");
  const [line, setLine] = useState(addressLine);
  const [effectiveFrom, setEffectiveFrom] = useState(today());
  const addressKey = ["versioned-site-addresses", siteId];
  const addresses = useQuery({ queryKey: addressKey, queryFn: () => customFetch<SiteAddress[]>(`/api/v1/admin/site-addresses?siteId=${siteId}`) });
  const provinces = useQuery({ queryKey: ["administrative-provinces"], queryFn: () => customFetch<{ version: unknown; items: Province[] }>("/api/v1/admin/geography/provinces"), enabled: open });
  const current = addresses.data?.find((item) => !item.effectiveTo);
  const wardProvince = open ? provinceId : current?.provinceId ?? "";
  const wards = useQuery({ queryKey: ["administrative-wards", wardProvince], queryFn: () => customFetch<{ items: Ward[] }>(`/api/v1/admin/geography/provinces/${wardProvince}/wards`), enabled: Boolean(wardProvince) });
  const currentWard = current?.wardId ? wards.data?.items.find((item) => item.id === current.wardId)?.wardName : undefined;

  const save = async () => {
    if (!provinceId || !wardId || line.trim().length < 4) { setNotice({ message: "Hãy chọn tỉnh/thành, phường/xã và nhập địa chỉ chi tiết.", error: true }); return; }
    setSaving(true);
    try {
      await customFetch("/api/v1/admin/site-addresses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ siteId, provinceId, wardId, addressLine: line.trim(), effectiveFrom }) });
      await client.invalidateQueries({ queryKey: ["versioned-site-addresses"] });
      setOpen(false);
      setNotice({ message: "Đã lưu địa chỉ theo địa giới mới. Địa chỉ trước được giữ trong lịch sử." });
    } catch (error) { setNotice({ message: errorText(error), error: true }); } finally { setSaving(false); }
  };

  return <section className="space-y-3 rounded-lg border border-[#dce7e3] bg-[#f8fbf9] p-3" data-testid="station-administrative-address">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="text-xs font-semibold text-[#385052]">Địa chỉ theo địa giới 2 cấp (tỉnh, phường/xã)</h3>
        <p className="mt-1 text-xs leading-5 text-[#6b807d]">{addresses.isLoading ? "Đang tải…" : addresses.isError ? errorText(addresses.error) : current ? [current.addressLine, currentWard, current.provinceName].filter(Boolean).join(", ") : "Chưa có. Nên bổ sung để báo cáo theo tỉnh thành chính xác."}</p></div>
      {!open && !addresses.isLoading && !addresses.isError && <ActionButton kind="secondary" onClick={() => { setNotice({ message: "" }); setProvinceId(""); setWardId(""); setOpen(true); }} testId="button-edit-administrative-address">{current ? "Đổi địa chỉ" : "Thêm địa chỉ"}</ActionButton>}
    </div>
    {open && <>
      {provinces.isSuccess && !provinces.data.items.length && <Feedback message="Chưa có danh mục địa giới được phát hành. Hãy nhập và phát hành trong mục Tỉnh thành và địa bàn trước." error />}
      {provinces.isError && <Feedback message={errorText(provinces.error)} error />}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Tỉnh / thành"><select value={provinceId} onChange={(event) => { setProvinceId(event.target.value); setWardId(""); }} className={textInputClass()} data-testid="select-administrative-province"><option value="">{provinces.isLoading ? "Đang tải…" : "Chọn tỉnh / thành"}</option>{(provinces.data?.items ?? []).map((item) => <option key={item.id} value={item.id}>{item.provinceName}</option>)}</select></FormField>
        <FormField label="Phường / xã"><select value={wardId} onChange={(event) => setWardId(event.target.value)} disabled={!provinceId || wards.isLoading} className={textInputClass()} data-testid="select-administrative-ward"><option value="">{wards.isLoading ? "Đang tải…" : "Chọn phường / xã"}</option>{(provinceId ? wards.data?.items ?? [] : []).map((item) => <option key={item.id} value={item.id}>{item.wardName}</option>)}</select></FormField>
        <FormField label="Số nhà, đường"><input value={line} onChange={(event) => setLine(event.target.value)} maxLength={500} className={textInputClass()} data-testid="input-administrative-line" /></FormField>
        <FormField label="Có hiệu lực từ"><input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} className={textInputClass()} /></FormField>
      </div>
      <p className="text-[11px] leading-5 text-[#788987]">Trạm đã có đối tác chỉ lưu được khi đối tác có độ phủ phát triển đã duyệt tại tỉnh này, xem mục Độ phủ đối tác và trạm.</p>
      <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setOpen(false)}>Hủy</ActionButton><ActionButton onClick={() => void save()} disabled={saving} testId="button-save-administrative-address"><SubmitLabel pending={saving}>Lưu địa chỉ 2 cấp</SubmitLabel></ActionButton></div>
    </>}
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
  </section>;
}
