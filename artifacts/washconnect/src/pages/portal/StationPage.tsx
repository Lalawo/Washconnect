import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  getGetStationQueryKey,
  getListLocationsQueryKey,
  useGetStation,
  useListLocations,
  useUpdateStation,
  type Station,
  type StationInput,
} from "@workspace/api-client-react";
import { StationLive } from "@workspace/station-ui";
import { ActionButton, Feedback, FormField, Module, PageHeading, Panel, QueryState, SubmitLabel, errorText, textInputClass } from "@/components/portal/PortalPrimitives";

type VehicleType = Station["kiosks"][number]["vehicleTypes"][number];
const VEHICLES: Array<[VehicleType, string]> = [["motorcycle", "Xe máy"], ["car", "Ô tô con"], ["commercial", "Xe tải, xe thương mại"]];
const ALL = VEHICLES.map(([code]) => code);
const WASH: Record<string, string> = { SELF_WASH: "Khách tự rửa", AUTOMATIC_WASH: "Máy rửa tự động" };
const PHOTOS: Array<[keyof Station["photos"], string, string]> = [["welcome", "Màn hình chào", "Ảnh trạm hoặc khoang rửa, chụp ngang."], ["motorcycle", "Rửa xe máy", "Hiện khi khách xe máy chọn gói và khi máy đang rửa."], ["car", "Rửa ô tô con", "Hiện khi khách ô tô chọn gói và khi máy đang rửa."], ["commercial", "Rửa xe tải, xe thương mại", "Hiện khi khách xe tải chọn gói và khi máy đang rửa."]];
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;

/** Editable copy of the station settings. */
function toForm(station: Station) {
  return {
    kiosks: station.kiosks.map(({ deviceId, mode, laneCode, washModel, vehicleTypes, ownerInfo, staffCash, machineLink }) => ({ deviceId, mode, laneCode, washModel, vehicleTypes, ownerInfo, staffCash, machineLink })),
    bays: station.bays.map(({ id, sharedQueue, vehicleTypes }) => ({ id, sharedQueue, vehicleTypes })),
    packageVehicleTypes: Object.fromEntries(station.packages.filter((item) => item.vehicleTypes).map((item) => [item.code, item.vehicleTypes!])),
    photos: station.photos,
  } satisfies StationInput;
}

/** Vehicle boxes; an empty value means every type when `emptyIsAll` is set. */
function VehicleBoxes({ value, options = ALL, onChange, label, emptyIsAll }: { value: VehicleType[]; options?: VehicleType[]; onChange: (next: VehicleType[]) => void; label: string; emptyIsAll?: boolean }) {
  const current = emptyIsAll && !value.length ? ALL : value;
  return <div role="group" aria-label={label} className="flex flex-wrap gap-x-4 gap-y-1">{VEHICLES.filter(([code]) => options.includes(code)).map(([code, name]) => <label key={code} className="flex min-h-8 items-center gap-2 text-xs text-[#385052]"><input type="checkbox" checked={current.includes(code)} onChange={(event) => onChange(event.target.checked ? ALL.filter((item) => item === code || current.includes(item)) : current.filter((item) => item !== code))} />{name}</label>)}</div>;
}

function PhotoPreview({ url, label }: { url: string; label: string }) {
  const [broken, setBroken] = useState(false);
  if (!url.startsWith("https://")) return null;
  return broken ? <p role="status" className="text-xs text-[#876a1f]">Chưa mở được ảnh này. Kiosk sẽ dùng ảnh có sẵn.</p> : <img src={url} alt={`Xem trước: ${label}`} onError={() => setBroken(true)} className="aspect-video w-full rounded-lg bg-[#eef3f1] object-cover" />;
}

export function StationPage() {
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });
  const options = (locations.data ?? []).filter((item) => item.legacyBranchId != null);
  const [picked, setPicked] = useState(() => new URLSearchParams(window.location.search).get("locationId") ?? "");
  const locationId = options.some((item) => item.id === picked) ? picked : options[0]?.id ?? "";
  const station = useGetStation({ locationId }, { query: { queryKey: getGetStationQueryKey({ locationId }), enabled: Boolean(locationId), refetchInterval: 5000 } });
  return (
    <Module>
      <PageHeading eyebrow="Vận hành" title="Trạm W-station" description="Việc cần xử lý, khoang đang rửa, xe chờ và cấu hình của trạm ở một nơi."
        action={options.length ? <select aria-label="Chọn trạm" value={locationId} onChange={(event) => setPicked(event.target.value)} className={textInputClass()}>{options.map((item) => <option key={item.id} value={item.id}>{item.locationName}</option>)}</select> : undefined} />
      {locations.isLoading || locations.isError || !options.length
        ? <Panel><QueryState loading={locations.isLoading} error={locations.error} onRetry={() => void locations.refetch()} empty emptyTitle="Chưa có trạm nào liên kết chi nhánh vận hành" /></Panel>
        : station.data ? <div className="space-y-5"><StationLive key={`live-${locationId}`} station={station.data} stale={station.isError} boardHref="/kiosk/bang-goi" /><Settings key={locationId} station={station.data} /></div>
          : <Panel><QueryState loading={station.isLoading} error={station.error} onRetry={() => void station.refetch()} /></Panel>}
    </Module>
  );
}

function Settings({ station }: { station: Station }) {
  const cache = useQueryClient();
  const save = useUpdateStation();
  // Live refreshes must not overwrite what the person is editing.
  const [draft, setDraft] = useState<StationInput | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const form = draft ?? toForm(station);
  const edit = (patch: Partial<StationInput>) => { setMessage(""); setDraft({ ...form, ...patch }); };
  const editKiosk = (deviceId: number, patch: Partial<StationInput["kiosks"][number]>) => edit({ kiosks: form.kiosks.map((item) => item.deviceId === deviceId ? { ...item, ...patch } : item) });
  const editBay = (id: string, patch: Partial<StationInput["bays"][number]>) => edit({ bays: form.bays.map((item) => item.id === id ? { ...item, ...patch } : item) });
  const sharedOn = form.bays.some((item) => item.sharedQueue);
  const warning = form.kiosks.some((item) => item.mode === "shared") && !sharedOn ? "Có kiosk dùng hàng chờ chung nhưng chưa có khoang nào nhận xe từ hàng chờ. Kiosk đó sẽ ngưng bán."
    : sharedOn && !form.kiosks.some((item) => item.mode === "shared") ? "Đã có khoang nhận xe từ hàng chờ chung nhưng chưa kiosk nào bán cho hàng chờ này." : "";

  async function submit() {
    setError("");
    setMessage("");
    try {
      const next = await save.mutateAsync({ params: { locationId: station.locationId }, data: form });
      cache.setQueryData(getGetStationQueryKey({ locationId: station.locationId }), next);
      setDraft(null);
      setMessage("Đã lưu. Kiosk tự nhận cấu hình mới trong khoảng một phút.");
    } catch (reason) {
      setError(errorText(reason));
    }
  }

  return (
    <Panel className="space-y-6 p-4 sm:p-5">
      <div><h2 className="font-semibold text-[#20383a]">Cấu hình trạm</h2><p className="mt-1 text-xs leading-5 text-[#687d81]">Khách, xe, gói, giá, đơn và tiền dùng chung dữ liệu có sẵn của Washconnect. Giá và gói sửa ở <Link className="font-semibold text-[#176c70] underline" href="/location-setup?tab=pricing">cài đặt địa điểm</Link>, khóa kiosk ở <Link className="font-semibold text-[#176c70] underline" href="/devices">Thiết bị</Link>.</p></div>

      <div className="space-y-3"><h3 className="text-sm font-semibold text-[#30494a]">Kiosk</h3>
        {station.kiosks.length ? station.kiosks.map((kiosk) => {
          const value = form.kiosks.find((item) => item.deviceId === kiosk.deviceId);
          if (!value) return null;
          return <fieldset key={kiosk.deviceId} className="rounded-xl border border-[#e2ebe7] p-4"><legend className="px-1 text-xs font-semibold text-[#20383a]">{kiosk.name}, {kiosk.bayName ? `gắn với ${kiosk.bayName}` : "chưa gắn khoang"}, {kiosk.status === "online" ? "đang kết nối" : "chưa kết nối"}</legend>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <FormField label="Cách bán" hint={value.mode === "single" && !kiosk.bayName ? "Cần gắn kiosk với một khoang ở cài đặt địa điểm." : undefined}><select value={value.mode} onChange={(event) => editKiosk(kiosk.deviceId, { mode: event.target.value as "single" | "shared" })} className={textInputClass()}><option value="single">Mô hình 1: một kiosk, một khoang</option><option value="shared">Mô hình 2: hàng chờ chung của trạm</option></select></FormField>
              {value.mode === "shared" && <><FormField label="Làn vào" hint="Camera cùng mã làn sẽ báo biển số cho kiosk này."><input value={value.laneCode} maxLength={30} onChange={(event) => editKiosk(kiosk.deviceId, { laneCode: event.target.value })} className={textInputClass()} /></FormField>
                <FormField label="Kiểu rửa"><select value={value.washModel ?? ""} onChange={(event) => editKiosk(kiosk.deviceId, { washModel: (event.target.value || null) as typeof value.washModel })} className={textInputClass()}><option value="">Theo khoang đầu tiên của trạm</option>{Object.entries(WASH).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></FormField></>}
              <FormField label="Hỏi tên và số điện thoại"><select value={value.ownerInfo} onChange={(event) => editKiosk(kiosk.deviceId, { ownerInfo: event.target.value as typeof value.ownerInfo })} className={textInputClass()}><option value="required">Bắt buộc với xe chưa có thông tin</option><option value="optional">Khách có thể bỏ qua</option><option value="off">Không hỏi</option></select></FormField>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1"><VehicleBoxes label={`Loại xe của ${kiosk.name}`} value={value.vehicleTypes} onChange={(vehicleTypes) => editKiosk(kiosk.deviceId, { vehicleTypes })} /><label className="flex min-h-8 items-center gap-2 text-xs text-[#385052]"><input type="checkbox" checked={value.staffCash} onChange={(event) => editKiosk(kiosk.deviceId, { staffCash: event.target.checked })} />Nhận tiền mặt, nhân viên xác nhận</label>{value.mode === "single" && <label className="flex min-h-8 items-center gap-2 text-xs text-[#385052]" title="Bật khi bộ điều khiển máy rửa đã nối với Washconnect. Kiosk chỉ bán khi máy đang kết nối."><input type="checkbox" checked={value.machineLink ?? false} onChange={(event) => editKiosk(kiosk.deviceId, { machineLink: event.target.checked })} />Máy rửa tự báo chạy và báo xong</label>}</div>
          </fieldset>;
        }) : <p className="text-xs text-[#687d81]">Chưa có thiết bị loại kiosk ở trạm này. Thêm ở mục Thiết bị.</p>}
      </div>

      <div className="space-y-3"><h3 className="text-sm font-semibold text-[#30494a]">Khoang rửa</h3>
        {station.bays.length ? <div className="grid gap-3 lg:grid-cols-2">{station.bays.map((bay) => {
          const value = form.bays.find((item) => item.id === bay.id);
          if (!value) return null;
          const blocked = bay.ownKiosk ? "Khoang có kiosk riêng, chạy theo Mô hình 1." : !bay.machineId ? "Chưa gắn máy rửa. Gắn máy ở cài đặt địa điểm để nhận xe từ hàng chờ chung." : "";
          return <div key={bay.id} className="rounded-xl border border-[#e2ebe7] p-4 text-xs text-[#385052]"><p><strong className="text-sm text-[#20383a]">{bay.name}</strong> <span className="text-[#687d81]">{WASH[bay.washModel]}{bay.status === "active" ? "" : ", tạm ngưng"}</span></p>
            {blocked ? <p className="mt-2 text-[#687d81]">{blocked}</p> : <><label className="mt-2 flex min-h-8 items-center gap-2 font-medium"><input type="checkbox" checked={value.sharedQueue} onChange={(event) => editBay(bay.id, { sharedQueue: event.target.checked })} />Nhận xe từ hàng chờ chung</label>
              {value.sharedQueue && <VehicleBoxes emptyIsAll label={`Loại xe của ${bay.name}`} value={value.vehicleTypes} onChange={(vehicleTypes) => { if (vehicleTypes.length) editBay(bay.id, { vehicleTypes }); }} />}</>}
          </div>;
        })}</div> : <p className="text-xs text-[#687d81]">Trạm chưa có khoang rửa.</p>}
      </div>

      <div className="space-y-2"><h3 className="text-sm font-semibold text-[#30494a]">Gói rửa bán cho loại xe nào</h3>
        {station.packages.length ? <ul className="divide-y divide-[#e8efec]">{station.packages.map((item) => <li key={item.code} className="flex flex-wrap items-center gap-x-6 gap-y-1 py-2 text-xs"><span className="min-w-[220px] flex-1 font-medium text-[#20383a]">{item.name}<span className="ml-2 font-normal text-[#687d81]">{money(item.price)}</span></span><VehicleBoxes label={`Loại xe của gói ${item.name}`} options={item.pricedVehicleTypes} value={form.packageVehicleTypes[item.code] ?? item.pricedVehicleTypes} onChange={(vehicleTypes) => edit({ packageVehicleTypes: { ...form.packageVehicleTypes, [item.code]: vehicleTypes } })} /></li>)}</ul> : <p className="text-xs text-[#687d81]">Trạm chưa có gói rửa đang bán.</p>}
      </div>

      <div className="space-y-3"><h3 className="text-sm font-semibold text-[#30494a]">Ảnh trên màn hình kiosk</h3><p className="text-xs leading-5 text-[#687d81]">Dán đường dẫn ảnh bắt đầu bằng https://. Để trống thì kiosk dùng ảnh có sẵn. Ảnh của từng gói sửa ở phần dịch vụ, ô Ảnh minh họa; gói bán cho nhiều loại xe thì kiosk hiện ảnh theo loại xe. Chỉ dùng ảnh trạm tự chụp hoặc có quyền sử dụng.</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{PHOTOS.map(([slot, label, hint]) => <div key={slot} className="space-y-2"><FormField label={label} hint={hint}><input type="url" inputMode="url" maxLength={1000} placeholder="https://" value={form.photos?.[slot] ?? ""} onChange={(event) => edit({ photos: { ...station.photos, ...form.photos, [slot]: event.target.value } })} className={textInputClass()} /></FormField><PhotoPreview key={form.photos?.[slot]} url={form.photos?.[slot] ?? ""} label={label} /></div>)}</div>
      </div>

      {warning && <p role="status" className="rounded-lg bg-[#fff9e9] px-3.5 py-3 text-xs text-[#876a1f]">{warning}</p>}
      <Feedback message={message} /><Feedback error message={error} />
      <div className="flex gap-2"><ActionButton disabled={!draft || save.isPending} onClick={() => void submit()}><SubmitLabel pending={save.isPending}>Lưu cấu hình trạm</SubmitLabel></ActionButton>{draft && <ActionButton kind="quiet" onClick={() => { setDraft(null); setError(""); }}>Bỏ thay đổi</ActionButton>}</div>
    </Panel>
  );
}
