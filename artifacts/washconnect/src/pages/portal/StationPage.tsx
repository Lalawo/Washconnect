import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  getGetStationQueryKey,
  getListLocationsQueryKey,
  useActOnStationSession,
  useGetStation,
  useListLocations,
  useUpdateStation,
  type Station,
  type StationInput,
  type StationQueue,
  type StationQueueEntry,
  type StationSessionActionAction,
} from "@workspace/api-client-react";
import { ActionButton, Feedback, FormField, Module, PageHeading, Panel, QueryState, SubmitLabel, errorText, textInputClass } from "@/components/portal/PortalPrimitives";

type VehicleType = Station["kiosks"][number]["vehicleTypes"][number];
const VEHICLES: Array<[VehicleType, string]> = [["motorcycle", "Xe máy"], ["car", "Ô tô con"], ["commercial", "Xe tải, xe thương mại"]];
const ALL = VEHICLES.map(([code]) => code);
const WASH: Record<string, string> = { SELF_WASH: "Khách tự rửa", AUTOMATIC_WASH: "Máy rửa tự động" };
const STATE: Record<StationQueueEntry["state"], string> = { waiting: "Đang chờ", called: "Đã mời vào", washing: "Đang rửa", held: "Hai lần mời chưa vào" };
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;
const time = (value: string | null) => value ? new Date(value).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "";

/** Editable copy of the station settings. */
function toForm(station: Station) {
  return {
    kiosks: station.kiosks.map(({ deviceId, mode, laneCode, washModel, vehicleTypes, ownerInfo, staffCash }) => ({ deviceId, mode, laneCode, washModel, vehicleTypes, ownerInfo, staffCash })),
    bays: station.bays.map(({ id, sharedQueue, vehicleTypes }) => ({ id, sharedQueue, vehicleTypes })),
    packageVehicleTypes: Object.fromEntries(station.packages.filter((item) => item.vehicleTypes).map((item) => [item.code, item.vehicleTypes!])),
  } satisfies StationInput;
}

/** Vehicle boxes; an empty value means every type when `emptyIsAll` is set. */
function VehicleBoxes({ value, options = ALL, onChange, label, emptyIsAll }: { value: VehicleType[]; options?: VehicleType[]; onChange: (next: VehicleType[]) => void; label: string; emptyIsAll?: boolean }) {
  const current = emptyIsAll && !value.length ? ALL : value;
  return <div role="group" aria-label={label} className="flex flex-wrap gap-x-4 gap-y-1">{VEHICLES.filter(([code]) => options.includes(code)).map(([code, name]) => <label key={code} className="flex min-h-8 items-center gap-2 text-xs text-[#385052]"><input type="checkbox" checked={current.includes(code)} onChange={(event) => onChange(event.target.checked ? ALL.filter((item) => item === code || current.includes(item)) : current.filter((item) => item !== code))} />{name}</label>)}</div>;
}

export function StationPage() {
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });
  const options = (locations.data ?? []).filter((item) => item.legacyBranchId != null);
  const [picked, setPicked] = useState(() => new URLSearchParams(window.location.search).get("locationId") ?? "");
  const locationId = options.some((item) => item.id === picked) ? picked : options[0]?.id ?? "";
  const station = useGetStation({ locationId }, { query: { queryKey: getGetStationQueryKey({ locationId }), enabled: Boolean(locationId), refetchInterval: 5000 } });
  return (
    <Module>
      <PageHeading eyebrow="Vận hành" title="Trạm W-station" description="Cấu hình kiosk, khoang và gói rửa ở một nơi, theo dõi hàng chờ chung của trạm. Kiosk tự nhận thay đổi trong khoảng một phút."
        action={options.length ? <select aria-label="Chọn trạm" value={locationId} onChange={(event) => setPicked(event.target.value)} className={textInputClass()}>{options.map((item) => <option key={item.id} value={item.id}>{item.locationName}</option>)}</select> : undefined} />
      {locations.isLoading || locations.isError || !options.length
        ? <Panel><QueryState loading={locations.isLoading} error={locations.error} onRetry={() => void locations.refetch()} empty emptyTitle="Chưa có trạm nào liên kết chi nhánh vận hành" /></Panel>
        : station.data ? <div className="space-y-5"><Queue station={station.data} stale={station.isError} /><Settings key={locationId} station={station.data} /></div>
          : <Panel><QueryState loading={station.isLoading} error={station.error} onRetry={() => void station.refetch()} /></Panel>}
    </Module>
  );
}

function Queue({ station, stale }: { station: Station; stale: boolean }) {
  const cache = useQueryClient();
  const act = useActOnStationSession();
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState("");
  const { entries, bays } = station.queue;
  const waiting = entries.filter((entry) => entry.state === "waiting" || entry.state === "held");
  const packageName = (code: string) => station.packages.find((item) => item.code === code)?.name ?? code;

  async function run(entry: StationQueueEntry, action: StationSessionActionAction, ask = false) {
    const key = `${entry.sessionId}:${action}`;
    if (ask && confirming !== key) { setConfirming(key); return; }
    setConfirming("");
    setError("");
    const queryKey = getGetStationQueryKey({ locationId: station.locationId });
    try {
      const queue: StationQueue = await act.mutateAsync({ sessionId: entry.sessionId, data: { action } });
      cache.setQueryData<Station>(queryKey, (current) => current && { ...current, queue });
    } catch (reason) {
      setError(errorText(reason));
      await cache.invalidateQueries({ queryKey });
    }
  }
  const button = (entry: StationQueueEntry, action: StationSessionActionAction, label: string, kind: "primary" | "secondary", ask = false) =>
    <ActionButton kind={kind} disabled={act.isPending} onClick={() => void run(entry, action, ask)}>{ask && confirming === `${entry.sessionId}:${action}` ? "Bấm lần nữa để xác nhận" : label}</ActionButton>;

  return (
    <Panel className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-[#20383a]">Hàng chờ chung</h2><a className="text-xs font-semibold text-[#176c70] underline" href="/kiosk/bang-goi" target="_blank" rel="noreferrer">Mở bảng gọi số</a></div>
      {stale && <Feedback error message="Mất kết nối, số liệu bên dưới có thể đã cũ." />}
      {error && <Feedback error message={error} />}
      {!bays.length ? <p className="text-xs leading-5 text-[#687d81]">Trạm chưa có khoang nào nhận xe từ hàng chờ chung. Trạm một kiosk, một khoang không cần phần này. Trạm nhiều khoang thì bật ở phần cấu hình bên dưới.</p> : <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{bays.map((bay) => {
          const entry = entries.find((item) => item.bayId === bay.id);
          return <div key={bay.id} className={`flex flex-col gap-2 rounded-xl border p-4 ${entry?.state === "called" ? "border-[#e3c25a] bg-[#fffaf0]" : "border-[#e2ebe7]"}`}>
            <div className="flex items-center justify-between gap-2 text-xs"><strong className="text-sm text-[#20383a]">{bay.name}</strong><span className="text-[#617773]">{entry ? STATE[entry.state] : bay.status === "stopped" ? "Tạm ngưng" : "Đang trống"}</span></div>
            {entry && <><p className="text-2xl font-semibold tabular-nums text-[#20383a]">{entry.ticket}<span className="ml-3 text-base font-medium">{entry.plateNumber ?? "Chưa rõ biển số"}</span></p>
              <p className="text-xs text-[#687d81]">{packageName(entry.packageId)}, {entry.state === "washing" ? `bắt đầu lúc ${time(entry.startedAt)}` : `mời lúc ${time(entry.calledAt)}`}</p>
              <div className="mt-auto flex flex-wrap gap-2 pt-1">{entry.state === "called"
                ? <>{button(entry, "start", "Xe đã vào, bắt đầu rửa", "primary")}{button(entry, "skip", "Xe chưa vào, mời xe kế tiếp", "secondary", true)}</>
                : <>{button(entry, "complete", "Rửa xong, xe đã ra", "primary", true)}{button(entry, "fault", "Máy lỗi", "secondary", true)}</>}</div></>}
          </div>;
        })}</div>
        <h3 className="mb-2 mt-5 text-sm font-semibold text-[#30494a]">Xe đang chờ ({waiting.length})</h3>
        {waiting.length ? <ul className="divide-y divide-[#e8efec]">{waiting.map((entry) => <li key={entry.sessionId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 text-xs text-[#385052]">
          <strong className="w-14 text-sm tabular-nums">{entry.ticket}</strong><span className="w-24">{entry.plateNumber ?? "Chưa rõ"}</span><span>{VEHICLES.find(([code]) => code === entry.vehicleType)?.[1]}</span><span>{packageName(entry.packageId)}</span>
          <span className="ml-auto text-[#687d81]">{entry.state === "held" ? STATE.held : entry.etaMinutes ? `Khoảng ${entry.etaMinutes} phút` : "Chưa có khoang phù hợp"}</span>
          {button(entry, "recall", entry.state === "held" ? "Xếp lại, mời trước" : "Đưa lên đầu", "secondary")}
        </li>)}</ul> : <p className="text-xs text-[#687d81]">Không có xe chờ.</p>}
      </>}
    </Panel>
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
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1"><VehicleBoxes label={`Loại xe của ${kiosk.name}`} value={value.vehicleTypes} onChange={(vehicleTypes) => editKiosk(kiosk.deviceId, { vehicleTypes })} /><label className="flex min-h-8 items-center gap-2 text-xs text-[#385052]"><input type="checkbox" checked={value.staffCash} onChange={(event) => editKiosk(kiosk.deviceId, { staffCash: event.target.checked })} />Nhận tiền mặt, nhân viên xác nhận</label></div>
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

      {warning && <p role="status" className="rounded-lg bg-[#fff9e9] px-3.5 py-3 text-xs text-[#876a1f]">{warning}</p>}
      <Feedback message={message} /><Feedback error message={error} />
      <div className="flex gap-2"><ActionButton disabled={!draft || save.isPending} onClick={() => void submit()}><SubmitLabel pending={save.isPending}>Lưu cấu hình trạm</SubmitLabel></ActionButton>{draft && <ActionButton kind="quiet" onClick={() => { setDraft(null); setError(""); }}>Bỏ thay đổi</ActionButton>}</div>
    </Panel>
  );
}
