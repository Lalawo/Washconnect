import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearch, useLocation } from "wouter";
import { AlertTriangle, CheckCircle2, Settings2 } from "lucide-react";
import {
  getGetStationServiceAvailabilityQueryKey, getListLocationsQueryKey, useGetStationServiceAvailability, useListLocations, useUpdateStationServiceSettings,
  type StationServiceAvailability, type StationServiceStatus,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

export const moneyText = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} đ`;
const channels = [["kiosk", "Kiosk"], ["counter", "Quầy"], ["online", "Ứng dụng khách hàng"]] as const;
const modes = { manual: "Nhân viên rửa", self: "Tự rửa", automatic: "Tự động" };
const scopes: Record<string, string> = { location: "giá trạm", partner: "giá đối tác", platform: "giá nền tảng" };

function SettingsDialog({ locationId, service, data, onClose }: { locationId: string; service: StationServiceStatus; data: StationServiceAvailability; onClose: () => void }) {
  const client = useQueryClient();
  const update = useUpdateStationServiceSettings();
  const [bayIds, setBayIds] = useState(service.reservedBayIds), [chosen, setChosen] = useState<string[]>(service.salesChannels), [reserve, setReserve] = useState(service.reservedBayIds.length > 0);
  const { notice, setNotice } = useNotice();
  const toggle = (list: string[], value: string) => list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (reserve && !bayIds.length) { setNotice({ message: "Chọn ít nhất một khoang, hoặc để hệ thống chọn khoang phù hợp.", error: true }); return; }
    update.mutate({ locationId, data: { catalogItemId: service.catalogItemId, bayIds: reserve ? bayIds : [], salesChannels: chosen as StationServiceStatus["salesChannels"] } }, {
      onSuccess: (result) => { client.setQueryData(getGetStationServiceAvailabilityQueryKey(locationId), result); onClose(); }, onError: (error) => setNotice({ message: errorText(error), error: true }),
    });
  };
  return <Dialog title={`Khoang và kênh bán: ${service.name}`} onClose={onClose}><form onSubmit={submit} className="space-y-4">
    <fieldset className="space-y-2 text-sm text-[#385052]"><legend className="mb-1 text-[11px] font-semibold">Khoang chạy dịch vụ</legend>
      <label className="flex items-start gap-2"><input type="radio" checked={!reserve} onChange={() => setReserve(false)} className="mt-1" />Mọi khoang có mô hình rửa phù hợp</label>
      <label className="flex items-start gap-2"><input type="radio" checked={reserve} onChange={() => setReserve(true)} className="mt-1" data-testid="reserve-bays" />Chỉ các khoang được chọn</label>
      {reserve && <div className="ml-6 space-y-1.5">{data.bays.map((bay) => <label key={bay.id} className="flex items-center gap-2"><input type="checkbox" checked={bayIds.includes(bay.id)} onChange={() => setBayIds(toggle(bayIds, bay.id))} />{bay.name}<span className="text-xs text-[#82918f]">{bay.modelName ?? "chưa gắn mô hình rửa"}</span></label>)}{!data.bays.length && <p className="text-xs text-[#82918f]">Trạm chưa có khoang.</p>}</div>}</fieldset>
    <fieldset className="text-sm text-[#385052]"><legend className="mb-1 text-[11px] font-semibold">Kênh bán</legend>{channels.map(([code, name]) => <label key={code} className="mr-5 inline-flex items-center gap-2"><input type="checkbox" checked={chosen.includes(code)} onChange={() => setChosen(toggle(chosen, code))} />{name}</label>)}</fieldset>
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending} testId="button-save-service-settings"><SubmitLabel pending={update.isPending}>Lưu</SubmitLabel></ActionButton></div>
  </form></Dialog>;
}

/** Which services a station can sell now, at which price and in which bay, and what blocks the others. */
export function StationServicesPanel({ locationId }: { locationId: string }) {
  const query = useGetStationServiceAvailability(locationId, { query: { queryKey: getGetStationServiceAvailabilityQueryKey(locationId), enabled: Boolean(locationId) } });
  const [editing, setEditing] = useState<StationServiceStatus | null>(null);
  const data = query.data;
  if (!data) return <Panel><QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} /></Panel>;
  if (!data.services.length) return <Panel className="p-6 text-sm text-[#607674]">Trạm chưa bật dịch vụ nào. Thêm dịch vụ ở Cài đặt trạm, mục Dịch vụ.</Panel>;
  const bayName = (id: string) => data.bays.find((bay) => bay.id === id)?.name ?? "";
  return <div className="space-y-3" data-testid="station-services">{data.services.map((service) => {
    const blocked = service.checks.filter((row) => !row.passed), warning = service.offers.find((offer) => offer.priceProblem)?.priceProblem;
    return <Panel key={service.catalogItemId} className="overflow-hidden" data-testid={`station-service-${service.code}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 sm:px-5"><div className="flex gap-2.5">{service.available ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2f8a60]" aria-label="Đang bán" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#c39b3c]" aria-label="Chưa bán được" />}
        <div><h2 className="text-sm font-semibold text-[#2e4648]">{service.name}</h2><p className="mt-0.5 text-xs text-[#71827f]">{service.available ? `Đang bán tại ${channels.filter(([code]) => service.salesChannels.includes(code)).map(([, name]) => name.toLowerCase()).join(", ")}` : `Chưa bán được, thiếu ${blocked.length} điều kiện`}{service.reservedBayIds.length > 0 && `. Chỉ chạy ở ${service.reservedBayIds.map(bayName).join(", ")}`}</p></div></div>
        {data.canEdit && <ActionButton kind="secondary" onClick={() => setEditing(service)} testId={`button-service-settings-${service.code}`}><Settings2 className="h-3.5 w-3.5" />Khoang và kênh bán</ActionButton>}</div>
      {blocked.length > 0 && <ul className="space-y-1 border-t border-[#edf1ef] px-4 py-3 text-xs text-[#7a5f1c] sm:px-5">{blocked.map((row) => <li key={row.code}><b>{row.title}.</b> {row.detail}</li>)}</ul>}
      {warning && <p className="border-t border-[#edf1ef] px-4 py-3 text-xs text-[#a44e3d] sm:px-5">{warning} Đề xuất giá mới để đưa về đúng khung.</p>}
      {service.offers.length > 0 && <div className="overflow-x-auto border-t border-[#edf1ef]"><table className="w-full min-w-[560px] text-left text-xs"><thead><tr><th className="px-4 py-2 sm:px-5">Loại xe</th><th>Mô hình rửa</th><th>Khoang</th><th className="text-right">Giá</th></tr></thead>
        <tbody>{service.offers.map((offer) => <tr key={`${offer.vehicleTypeCode}:${offer.modelCode}`} className={offer.available ? "" : "text-[#9aaba6]"}><td className="px-4 py-2 font-medium sm:px-5">{offer.vehicleTypeName}</td><td>{offer.modelName}, {modes[offer.mode].toLowerCase()}</td><td>{offer.bayIds.length ? offer.bayIds.map(bayName).join(", ") : "Không có"}</td><td className="text-right tabular-nums">{offer.price === null ? "Chưa có" : <><b>{moneyText(offer.price)}</b><span className="ml-1 text-[10px] text-[#82918f]">{scopes[offer.priceScope ?? ""]}</span></>}</td></tr>)}</tbody></table></div>}
    </Panel>;
  })}{editing && <SettingsDialog locationId={locationId} service={editing} data={data} onClose={() => setEditing(null)} />}</div>;
}

export function StationServicesPage() {
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });
  const [, go] = useLocation();
  const asked = new URLSearchParams(useSearch()).get("locationId") ?? "";
  const list = locations.data ?? [];
  const locationId = list.some((row) => row.id === asked) ? asked : list[0]?.id ?? "";
  return <Module>
    <PageHeading eyebrow="Dịch vụ và giá" title="Dịch vụ đang bán tại trạm" description="Kiểm tra quyền, mô hình rửa, khoang, giá và kênh bán của từng dịch vụ. Kiosk chỉ nhận dịch vụ đủ điều kiện." />
    {list.length > 0 && <div className="mb-4 max-w-md"><FormField label="Trạm"><select value={locationId} onChange={(event) => go(`/station-services?locationId=${event.target.value}`, { replace: true })} className={textInputClass()} data-testid="select-service-station">{list.map((row) => <option key={row.id} value={row.id}>{row.locationName}</option>)}</select></FormField></div>}
    {locationId ? <StationServicesPanel locationId={locationId} /> : <Panel><QueryState loading={locations.isLoading} error={locations.error} onRetry={() => void locations.refetch()} empty emptyTitle="Chưa có trạm" /></Panel>}
  </Module>;
}
