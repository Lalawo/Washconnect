import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetDeviceMonitorQueryKey, getListLocationsQueryKey, useCreateMachineCommand, useGetDeviceMonitor, useListLocations,
  type GetDeviceMonitorSeverity, type MachineCommand, type MachineCommandType, type MonitoredDevice,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, formatTime, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

const STATUS: Record<string, [string, string]> = { online: ["active", "Đang kết nối"], offline: ["error", "Mất kết nối"], error: ["error", "Lỗi"], maintenance: ["pending", "Bảo trì"] };
const MACHINE: Record<string, string> = { idle: "Đang rảnh", armed: "Chờ xe vào vị trí", washing: "Đang rửa", fault: "Báo lỗi", estop: "Dừng khẩn cấp", maintenance: "Bảo trì" };
const COMMAND: Record<MachineCommandType, string> = {
  request_status: "Kiểm tra trạng thái", stop_wash: "Dừng lượt rửa", reset_error: "Xóa lỗi", test_program: "Chạy thử chương trình", reload_config: "Tải lại cấu hình", restart_app: "Khởi động lại",
  pause_sales: "Tạm dừng bán", resume_sales: "Mở bán lại", authorize_wash: "Cho phép rửa xe đã thanh toán", cancel_wash: "Hủy cho phép rửa",
};
const COMMAND_STATUS: Record<MachineCommand["status"], [string, string]> = {
  queued: ["pending", "Chờ gửi"], sent: ["pending", "Đã gửi"], acknowledged: ["pending", "Thiết bị đang làm"], verified: ["active", "Đã xong"], failed: ["error", "Không thực hiện"], rejected: ["error", "Thiết bị từ chối"], expired: ["neutral", "Quá hạn"],
};
const SEVERITY: Record<string, [string, string]> = { info: ["neutral", "Thông tin"], warning: ["warning", "Cảnh báo"], error: ["error", "Lỗi"], critical: ["critical", "Nghiêm trọng"] };
const WARN: Partial<Record<MachineCommandType, string>> = {
  test_program: "Máy sẽ chuyển động. Chỉ gửi khi đã nhìn thấy khoang không có người và không có xe.",
  reset_error: "Chỉ xóa lỗi sau khi đã kiểm tra tại máy. Máy có thể hoạt động lại ngay.",
  stop_wash: "Lượt rửa đang chạy sẽ dừng và được ghi là lỗi. Khi có nguy hiểm, hãy bấm nút dừng khẩn cấp tại máy.",
};
/** Commands the server refuses while the machine is not safe, so the button says why beforehand. */
const MOVING: MachineCommandType[] = ["test_program"];

const Simulated = ({ shown }: { shown: boolean }) => shown ? <span className="block font-medium text-[#876a1f]">Mô phỏng</span> : null;
const state = (device: MonitoredDevice) => { const [tone, label] = STATUS[device.status] ?? ["neutral", device.status]; return <StatusTag value={tone} label={label} />; };

function safety(device: MonitoredDevice) {
  if (!device.safety) return device.role === "controller" ? "Chưa báo" : "Không có";
  return [device.safety.estop ? "Nút dừng khẩn cấp đang nhấn" : "Nút dừng khẩn cấp đã nhả", device.safety.interlockOk ? "Liên động đóng" : "Liên động đang mở", ...(device.safety.vehicleInPosition === undefined || device.safety.vehicleInPosition === null ? [] : [device.safety.vehicleInPosition ? "Có xe trong khoang" : "Khoang trống"])]
    .map((text) => <span key={text} className="block">{text}</span>);
}

function CommandDialog({ device, type, onClose, onDone }: { device: MonitoredDevice; type: MachineCommandType; onClose: () => void; onDone: () => void }) {
  const send = useCreateMachineCommand(), { notice, setNotice } = useNotice(), [programId, setProgramId] = useState("1");
  const submit = () => send.mutate({ id: device.id, data: { type, ...(type === "test_program" ? { payload: { programId: Number(programId) } } : {}) } }, { onSuccess: onDone, onError: (error) => setNotice({ message: errorText(error), error: true }) });
  return <Dialog title={`${COMMAND[type]}: ${device.place ?? device.name}`} onClose={onClose}><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submit(); }}>
    {WARN[type] && <p className="text-sm text-[#385052]">{WARN[type]}</p>}
    {type === "test_program" && <FormField label="Số chương trình trên bộ điều khiển"><input type="number" min={1} max={999} required value={programId} onChange={(event) => setProgramId(event.target.value)} className={textInputClass()} data-testid="command-program" /></FormField>}
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={send.isPending} testId="button-send-command"><SubmitLabel pending={send.isPending}>Gửi lệnh</SubmitLabel></ActionButton></div>
  </form></Dialog>;
}

export function DeviceMonitorPage() {
  const client = useQueryClient(), { notice, setNotice } = useNotice();
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } }), options = (locations.data ?? []).filter((item) => item.legacyBranchId != null);
  const [picked, setPicked] = useState(() => new URLSearchParams(window.location.search).get("locationId") ?? ""), [deviceId, setDeviceId] = useState(""), [severity, setSeverity] = useState(""), [asking, setAsking] = useState<{ device: MonitoredDevice; type: MachineCommandType } | null>(null);
  const locationId = options.some((item) => item.id === picked) ? picked : options[0]?.id ?? "";
  const params = { locationId, ...(deviceId ? { deviceId: Number(deviceId) } : {}), ...(severity ? { severity: severity as GetDeviceMonitorSeverity } : {}) }, key = getGetDeviceMonitorQueryKey(params);
  const board = useGetDeviceMonitor(params, { query: { queryKey: key, enabled: Boolean(locationId), refetchInterval: 5000, placeholderData: (previous) => previous } });
  const view = board.data, gateway = view?.gateway ?? null, devices = view?.devices ?? [], all = [...(gateway ? [gateway] : []), ...devices];
  const nameOf = (id: number) => { const device = all.find((item) => item.id === id); return device ? device.place ?? device.name : `#${id}`; };
  const buttons = (device: MonitoredDevice) => device.commands.map((type) => { const reason = MOVING.includes(type) ? device.blockedReason : null; return <ActionButton key={type} kind="quiet" disabled={Boolean(reason) || device.status === "offline"} onClick={() => setAsking({ device, type })} testId={`command-${type}-${device.id}`}>{COMMAND[type]}</ActionButton>; });
  const pick = (id: string) => { setPicked(id); setDeviceId(""); };
  return <Module>
    <PageHeading eyebrow="Vận hành trạm" title="Giám sát thiết bị" description="Trạng thái trực tiếp do gateway của trạm gửi về. Bộ điều khiển tại máy luôn có quyền từ chối lệnh khi chưa an toàn."
      action={options.length ? <select aria-label="Chọn trạm" value={locationId} onChange={(event) => pick(event.target.value)} className={textInputClass()} data-testid="monitor-station">{options.map((item) => <option key={item.id} value={item.id}>{item.locationName}</option>)}</select> : undefined} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {view && <Panel className="mb-4 p-5">{gateway ? <div className="flex flex-wrap items-center justify-between gap-3 text-sm" data-testid="monitor-gateway">
      <div><p className="font-semibold">Gateway {gateway.resourceCode ?? gateway.name} {state(gateway)}</p><p className="mt-1 text-xs text-[#687d81]">{gateway.lastSeenAt ? `Tín hiệu gần nhất ${formatTime(gateway.lastSeenAt)}` : "Chưa từng gửi tín hiệu"}{gateway.softwareVersion ? `, phiên bản ${gateway.softwareVersion}` : ""}</p></div></div>
      : <p className="text-sm text-[#385052]">Trạm chưa có gateway. Ghép gateway ở trang Tài nguyên và lắp đặt để theo dõi bộ điều khiển và camera.</p>}</Panel>}
    <Panel className="mb-4 overflow-hidden">{locations.isLoading || board.isLoading || board.isError || !devices.length ? <QueryState loading={locations.isLoading || board.isLoading} error={locations.error ?? board.error} onRetry={() => void board.refetch()} empty emptyTitle="Trạm này chưa có thiết bị" />
      : <div className="overflow-x-auto"><table className="w-full min-w-[960px] text-left text-xs"><thead><tr><th className="px-5 py-3">Thiết bị</th><th>Kết nối</th><th>Máy</th><th>An toàn</th><th>Firmware</th><th>Tín hiệu gần nhất</th><th><span className="sr-only">Lệnh</span></th></tr></thead>
        <tbody>{devices.map((device) => <tr key={device.id} data-testid={`monitor-device-${device.id}`}><td className="px-5 py-3"><span className="font-semibold">{device.place ?? device.name}</span><span className="block text-[#687d81]">{[device.resourceCode, device.serialNumber].filter(Boolean).join(", ") || device.deviceType}</span><Simulated shown={device.simulated} /></td>
          <td>{state(device)}<span className="block text-[#687d81]">{device.link === "gateway" ? "Qua gateway" : device.link === "direct" ? "Kết nối thẳng" : "Chưa có kênh kết nối"}</span>{device.message && <span className="block max-w-56 text-[#8a3b2f]">{device.message}</span>}</td>
          <td>{device.machineState ? MACHINE[device.machineState] ?? device.machineState : "Không có"}</td><td>{safety(device)}</td><td>{device.firmwareVersion || "Chưa báo"}</td><td>{device.lastSeenAt ? formatTime(device.lastSeenAt) : "Chưa có"}</td>
          <td className="max-w-64 pr-4 text-right">{buttons(device)}{device.commands.includes("test_program") && device.blockedReason && <span className="block text-[#876a1f]">{device.blockedReason}</span>}</td></tr>)}</tbody></table></div>}</Panel>
    {view && <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
      <Panel className="overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4"><h2 className="text-sm font-semibold">Nhật ký thiết bị</h2><div className="flex gap-2">
        <select aria-label="Lọc theo thiết bị" value={deviceId} onChange={(event) => setDeviceId(event.target.value)} className={textInputClass()}><option value="">Mọi thiết bị</option>{all.map((item) => <option key={item.id} value={item.id}>{item.place ?? item.name}</option>)}</select>
        <select aria-label="Lọc theo mức độ" value={severity} onChange={(event) => setSeverity(event.target.value)} className={textInputClass()} data-testid="monitor-severity"><option value="">Mọi mức độ</option>{Object.entries(SEVERITY).map(([value, [, label]]) => <option key={value} value={value}>{label}</option>)}</select></div></div>
        {view.events.length ? <ul className="max-h-[420px] overflow-y-auto text-xs">{view.events.map((event) => <li key={event.id} className="flex items-start justify-between gap-3 border-t border-[#e6ecec] px-5 py-3"><div><p>{event.message}</p><p className="mt-1 text-[#687d81]">{nameOf(event.deviceId)}, {formatTime(event.createdAt)}{event.simulated ? ", mô phỏng" : ""}</p></div><StatusTag value={SEVERITY[event.severity]?.[0] ?? "neutral"} label={SEVERITY[event.severity]?.[1] ?? event.severity} /></li>)}</ul> : <p className="px-5 pb-5 text-xs text-[#687d81]">Không có sự kiện nào khớp bộ lọc.</p>}</Panel>
      <Panel className="overflow-hidden"><h2 className="px-5 py-4 text-sm font-semibold">Lệnh gần đây</h2>
        {view.commands.length ? <ul className="max-h-[420px] overflow-y-auto text-xs">{view.commands.map((item) => <li key={item.id} className="flex items-start justify-between gap-3 border-t border-[#e6ecec] px-5 py-3"><div><p>{COMMAND[item.type] ?? item.type}</p><p className="mt-1 text-[#687d81]">{nameOf(item.deviceId)}, {formatTime(item.createdAt)}</p>{item.message && <p className="mt-1 text-[#8a3b2f]">{item.message}</p>}</div><StatusTag value={COMMAND_STATUS[item.status][0]} label={COMMAND_STATUS[item.status][1]} /></li>)}</ul> : <p className="px-5 pb-5 text-xs text-[#687d81]">Chưa có lệnh nào.</p>}</Panel>
    </div>}
    {asking && <CommandDialog device={asking.device} type={asking.type} onClose={() => setAsking(null)} onDone={() => { setAsking(null); setNotice({ message: "Đã gửi lệnh. Kết quả hiện ở mục Lệnh gần đây." }); void client.invalidateQueries({ queryKey: key }); }} />}
  </Module>;
}
