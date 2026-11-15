import { useMemo, useState } from "react";
import {
  useGetDeviceTelemetry,
  getGetDeviceTelemetryQueryKey,
  getListDevicesQueryKey,
  useListAllBoxes,
  useListBranches,
  useListDevices,
  useRestartDevice,
  type Device,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MetricCard, ModuleHeader, StatusBadge } from "./shared";
import { getApiError } from "./shared-utils";
import { Activity, Cpu, Search, RotateCw } from "lucide-react";

type DeviceScope = "all" | "self_service" | "automatic";
const scopeLabel: Record<DeviceScope, string> = {
  all: "Thiết bị toàn hệ thống",
  self_service: "Thiết bị tự phục vụ",
  automatic: "Thiết bị buồng tự động",
};

export default function DeviceInventory({ scope = "all" }: { scope?: DeviceScope }) {
  const deviceQuery = useListDevices(undefined, { query: { queryKey: getListDevicesQueryKey(), refetchInterval: 30000 } });
  const boxQuery = useListAllBoxes();
  const branchQuery = useListBranches();
  const restartMutation = useRestartDevice();
  const devices = deviceQuery.data ?? [];
  const boxes = boxQuery.data ?? [];
  const branches = branchQuery.data ?? [];
  const [branchId, setBranchId] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedDeviceId, setSelectedDeviceId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const telemetryQuery = useGetDeviceTelemetry(selectedDeviceId ?? 0, {
    query: {
      queryKey: getGetDeviceTelemetryQueryKey(selectedDeviceId ?? 0),
      enabled: selectedDeviceId !== null,
      refetchInterval: 5000,
    },
  });
  const boxById = useMemo(() => new Map(boxes.map((box) => [box.id, box])), [boxes]);
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return devices.filter((device) => {
      const box = device.boxId ? boxById.get(device.boxId) : undefined;
      const inScope =
        scope === "all" ||
        (scope === "self_service" && box?.boxType === "self_service") ||
        (scope === "automatic" && box?.boxType === "automatic");
      const inBranch = branchId === "all" || device.branchId === Number(branchId);
      const inStatus = statusFilter === "all" || device.status === statusFilter;
      const searchText = `${device.deviceType} ${device.iotTopic} ${box?.boxCode ?? ""}`.toLowerCase();
      return inScope && inBranch && inStatus && (!needle || searchText.includes(needle));
    });
  }, [boxById, branchId, devices, scope, search, statusFilter]);

  const restart = async (device: Device) => {
    try {
      await restartMutation.mutateAsync({ id: device.id });
      await deviceQuery.refetch();
      setMessage(`${device.deviceType}: trạng thái máy chủ đã được đặt lại. Phần cứng chưa kết nối.`);
    } catch (error) {
      setMessage(getApiError(error));
    }
  };

  const online = filtered.filter((device) => device.status === "online").length;
  const down = filtered.filter((device) => ["offline", "error"].includes(device.status)).length;
  const maintenance = filtered.filter((device) => device.status === "maintenance").length;

  return (
    <div className="wc-module space-y-5 pb-6">
      <ModuleHeader
        eyebrow="Trạm & thiết bị · Theo dõi"
        title={scopeLabel[scope]}
        description="Trạng thái, thông số gần nhất và thao tác khôi phục kết nối mô phỏng."
        actions={<select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm sm:min-w-[210px]" data-testid="select-device-branch"><option value="all">Tất cả cơ sở</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>}
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Thiết bị" value={filtered.length} note={scope === "all" ? "Theo bộ lọc hiện tại" : "Theo loại buồng đã phân loại"} />
        <MetricCard label="Đang kết nối" value={online} note="Trạng thái từ máy chủ" color="green" />
        <MetricCard label="Offline / lỗi" value={down} note="Cần kiểm tra" color={down ? "rose" : "green"} />
        <MetricCard label="Bảo trì" value={maintenance} note="Đang tạm ngưng" color={maintenance ? "amber" : "green"} />
      </div>
      {message && <p role="status" className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">{message}</p>}
      <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm loại thiết bị, mã buồng hoặc topic..." className="h-9 pl-9" data-testid="input-device-search" /></div>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-device-status"><option value="all">Mọi trạng thái</option><option value="online">Đang kết nối</option><option value="offline">Mất kết nối</option><option value="error">Lỗi</option><option value="maintenance">Bảo trì</option></select>
        </div>
        {deviceQuery.isError || boxQuery.isError || branchQuery.isError ? (
          <div role="alert" className="p-5 text-sm text-rose-700">{getApiError(deviceQuery.error ?? boxQuery.error ?? branchQuery.error)}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Thiết bị</th><th className="px-4 py-3">Cơ sở / buồng</th><th className="px-4 py-3">Tình trạng</th><th className="px-4 py-3">Áp suất</th><th className="px-4 py-3">Nhiệt độ</th><th className="px-4 py-3">Lần kết nối</th><th className="px-4 py-3 text-right">Thao tác</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {deviceQuery.isLoading ? <tr><td colSpan={7} className="p-10 text-center text-slate-500">Đang tải thiết bị…</td></tr> : filtered.length ? filtered.map((device) => {
                  const box = device.boxId ? boxById.get(device.boxId) : undefined;
                  return <tr key={device.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3"><div className="flex items-center gap-2.5"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><Cpu className="h-4 w-4" /></span><div><p className="font-medium text-slate-900">{device.deviceType}</p><p className="font-mono text-[10px] text-slate-400">#{device.id} · {device.iotTopic}</p></div></div></td>
                    <td className="px-4 py-3 text-xs"><p className="text-slate-700">{branches.find((branch) => branch.id === device.branchId)?.name ?? `Cơ sở ${device.branchId}`}</p><p className="mt-0.5 text-slate-400">{box?.boxCode ?? "Thiết bị dùng chung"}</p></td>
                    <td className="px-4 py-3"><StatusBadge value={device.status} /></td>
                    <td className="px-4 py-3 font-mono text-xs">{device.pressure == null ? "—" : `${device.pressure.toFixed(1)} bar`}</td>
                    <td className="px-4 py-3 font-mono text-xs">{device.temperature == null ? "—" : `${device.temperature.toFixed(1)} °C`}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{device.lastOnline ? new Date(device.lastOnline).toLocaleString("vi-VN") : "Chưa có"}</td>
                    <td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><Button size="sm" variant="outline" onClick={() => setSelectedDeviceId(device.id)} className="gap-1.5" data-testid={`button-telemetry-${device.id}`}><Activity className="h-3.5 w-3.5" />Thông số</Button>{device.status !== "online" && <Button size="sm" disabled={restartMutation.isPending} onClick={() => void restart(device)} className="gap-1.5 bg-blue-700 text-white hover:bg-blue-800" data-testid={`button-restart-device-${device.id}`}><RotateCw className="h-3.5 w-3.5" />Khôi phục</Button>}</div></td>
                  </tr>;
                }) : <tr><td colSpan={7} className="p-10 text-center text-sm text-slate-500">{scope !== "all" ? "Chưa có thiết bị gắn với buồng thuộc loại này." : "Không có thiết bị phù hợp."}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {selectedDeviceId !== null && (
        <Card className="rounded-xl border-blue-100 shadow-sm">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="flex items-center gap-2 font-semibold text-slate-900"><Activity className="h-4 w-4 text-blue-700" />Thông số gần nhất · Thiết bị #{selectedDeviceId}</p>{telemetryQuery.isError ? <p className="mt-1 text-xs text-rose-700">{getApiError(telemetryQuery.error)}</p> : telemetryQuery.data ? <p className="mt-1 text-xs text-slate-500">Áp suất {telemetryQuery.data.pressure ?? "—"} bar · Lưu lượng {telemetryQuery.data.flowRate ?? "—"} L/phút · Nhiệt độ {telemetryQuery.data.temperature ?? "—"} °C · Hóa chất {telemetryQuery.data.chemicalLevel ?? "—"}%</p> : <p className="mt-1 text-xs text-slate-500">Đang tải thông số…</p>}<p className="mt-1 text-[10px] text-slate-400">Telemetry hiện được mô phỏng bởi máy chủ phát triển.</p></div>
            <Button variant="outline" onClick={() => setSelectedDeviceId(null)} data-testid="button-close-telemetry">Đóng</Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
