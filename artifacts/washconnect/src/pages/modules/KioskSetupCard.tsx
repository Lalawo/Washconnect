import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  getDevice,
  getListDeviceCredentialsQueryKey,
  getListDeviceEventsQueryKey,
  getListDevicesQueryKey,
  useCreateDeviceCredential,
  useListDeviceCredentials,
  useRevokeDeviceCredential,
  useUpdateDevice,
  type Device,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MonitorSmartphone } from "lucide-react";
import { formatDateTime, getApiError } from "./shared-utils";

const VEHICLES = [["motorcycle", "Xe máy"], ["car", "Ô tô con"], ["commercial", "Xe tải, xe thương mại"]] as const;
const OWNER_INFO = [["required", "Bắt buộc với xe chưa có thông tin"], ["optional", "Khách có thể bỏ qua"], ["off", "Không hỏi"]] as const;

type Settings = Record<string, unknown>;
const record = (value: unknown): Settings => (value && typeof value === "object" && !Array.isArray(value) ? value as Settings : {});

/** Connects a station screen running the kiosk web app to this device: selling rules and login key. */
export function KioskSetupCard({ device }: { device: Device }) {
  const cache = useQueryClient();
  const kiosk = record(record(device.configuration).kiosk);
  const [vehicleTypes, setVehicleTypes] = useState<string[]>(Array.isArray(kiosk.vehicleTypes) && kiosk.vehicleTypes.length ? kiosk.vehicleTypes.map(String) : ["car"]);
  const [ownerInfo, setOwnerInfo] = useState(typeof kiosk.ownerInfo === "string" ? kiosk.ownerInfo : "required");
  const [staffCash, setStaffCash] = useState(record(kiosk.cash).staff === true);
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [revoking, setRevoking] = useState("");
  const keys = useListDeviceCredentials(device.id);
  const createKey = useCreateDeviceCredential();
  const revokeKey = useRevokeDeviceCredential();
  const update = useUpdateDevice();
  const activeKeys = (keys.data ?? []).filter((item) => !item.revokedAt);
  const kioskUrl = `${window.location.origin}/kiosk`;

  const refreshKeys = () => Promise.all([
    cache.invalidateQueries({ queryKey: getListDeviceCredentialsQueryKey(device.id) }),
    cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(device.id) }),
  ]);

  async function run(action: () => Promise<void>) {
    setError("");
    setMessage("");
    try {
      await action();
    } catch (reason) {
      setError(getApiError(reason));
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      // Read again first: another person or a pause command may have changed the configuration.
      const configuration = record((await getDevice(device.id)).configuration);
      const current = record(configuration.kiosk);
      await update.mutateAsync({
        id: device.id,
        data: { configuration: { ...configuration, kiosk: { ...current, vehicleTypes, ownerInfo, cash: { ...record(current.cash), staff: staffCash } } } },
      });
      await cache.invalidateQueries({ queryKey: getListDevicesQueryKey() });
      setMessage("Đã lưu. Kiosk tự nhận cấu hình mới trong khoảng một phút.");
    });
  }

  return (
    <Card className="rounded-xl border-teal-200 shadow-sm">
      <CardContent className="space-y-5 p-4">
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-slate-900"><MonitorSmartphone className="h-4 w-4 text-teal-700" />Kiosk trên trình duyệt</h2>
          <p className="mt-1 text-xs text-slate-500">Mở <a className="font-semibold text-teal-700 underline" href={kioskUrl} target="_blank" rel="noreferrer">{kioskUrl}</a> trên màn hình ở trạm rồi dán khóa thiết bị. Thiết bị phải được gắn với một khoang trong phần cài đặt địa điểm, hoặc dùng hàng chờ chung chọn ở <Link className="font-semibold text-teal-700 underline" href="/operations/w-station">Trạm W-station</Link>.</p>
        </div>
        {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
        {message && <p role="status" className="text-xs text-teal-800">{message}</p>}
        <form onSubmit={save} className="space-y-3">
          <fieldset className="space-y-2"><legend className="text-xs font-medium text-slate-600">Loại xe kiosk nhận</legend>
            <div className="flex flex-wrap gap-4">{VEHICLES.map(([value, label]) => <label key={value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={vehicleTypes.includes(value)} onChange={(event) => setVehicleTypes((current) => event.target.checked ? [...current, value] : current.filter((item) => item !== value))} />{label}</label>)}</div>
          </fieldset>
          <label className="block max-w-sm space-y-1 text-xs font-medium text-slate-600">Hỏi tên và số điện thoại<select value={ownerInfo} onChange={(event) => setOwnerInfo(event.target.value)} className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm">{OWNER_INFO.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={staffCash} onChange={(event) => setStaffCash(event.target.checked)} />Nhận tiền mặt, nhân viên xác nhận</label>
          <Button type="submit" variant="outline" disabled={update.isPending || !vehicleTypes.length}>{update.isPending ? "Đang lưu…" : "Lưu cấu hình kiosk"}</Button>
        </form>
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <p className="text-sm font-semibold text-slate-800">Khóa thiết bị</p>
          {token && <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="text-xs text-amber-900">Sao chép khóa này ngay. Khóa chỉ hiện một lần và cho phép kiosk bán hàng thay trạm, không gửi cho người khác.</p><div className="flex gap-2"><Input readOnly value={token} onFocus={(event) => event.target.select()} aria-label="Khóa thiết bị mới" className="font-mono text-xs" /><Button type="button" variant="outline" onClick={() => void run(async () => { await navigator.clipboard.writeText(token); setMessage("Đã sao chép khóa."); })}>Sao chép</Button></div></div>}
          {keys.isError ? <p role="alert" className="text-xs text-rose-700">{getApiError(keys.error)}</p> : activeKeys.length ? <ul className="space-y-2">{activeKeys.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 p-3 text-xs"><span><strong className="font-mono">{item.prefix}…</strong><span className="ml-2 text-slate-500">Tạo {formatDateTime(item.createdAt)}. {item.lastUsedAt ? `Dùng lần cuối ${formatDateTime(item.lastUsedAt)}` : "Chưa dùng"}</span></span><Button type="button" variant="outline" disabled={revokeKey.isPending} onClick={() => { if (revoking !== item.id) { setRevoking(item.id); return; } setRevoking(""); void run(async () => { await revokeKey.mutateAsync({ id: device.id, credentialId: item.id }); await refreshKeys(); setMessage("Đã thu hồi khóa. Kiosk dùng khóa này ngừng bán ngay."); }); }}>{revoking === item.id ? "Bấm lần nữa để thu hồi" : "Thu hồi"}</Button></li>)}</ul> : <p className="text-xs text-slate-500">Chưa có khóa nào.</p>}
          <Button type="button" className="bg-[#176c70] text-white hover:bg-[#105b60]" disabled={createKey.isPending} onClick={() => void run(async () => { const issued = await createKey.mutateAsync({ id: device.id, data: { label: "Kiosk trình duyệt" } }); setToken(issued.token); await refreshKeys(); })}>{createKey.isPending ? "Đang tạo…" : "Tạo khóa cho kiosk"}</Button>
        </div>
      </CardContent>
    </Card>
  );
}
