import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetDeviceTelemetryQueryKey,
  getGetMeQueryKey,
  getGetOperationLocationContextQueryKey,
  getListDeviceEventsQueryKey,
  getListDeviceMaintenanceQueryKey,
  getListDevicesQueryKey,
  getListBranchesQueryKey,
  useCreateDeviceMaintenance,
  useGetDeviceTelemetry,
  useGetMe,
  useGetOperationLocationContext,
  useListBranches,
  useListDeviceEvents,
  useListDeviceMaintenance,
  useListDevices,
  useReportDeviceIssue,
  useRestartDevice,
  useSimulateDeviceStatus,
  useUpdateDeviceMaintenance,
  type Device,
  type DeviceMaintenance,
  type DeviceMaintenanceUpdate,
  type DeviceStatus,
  type ListDevicesParams,
} from "@workspace/api-client-react";
import { Activity, CalendarClock, Cpu, RefreshCw, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type MaintenanceDraft = {
  maintenanceType: "preventive" | "corrective";
  title: string;
  scheduledAt: string;
};

const dateTimeInput = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function dateLabel(value?: string | null) {
  if (!value) return "Chưa ghi nhận";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Chưa ghi nhận" : date.toLocaleString("vi-VN");
}

export function StaffDevicesPage() {
  const cache = useQueryClient();
  const me = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const canManage = me.data?.permissions.includes("devices.manage") ?? false;
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey() } });
  const [branchId, setBranchId] = useState<number | undefined>();
  const [selectedDeviceId, setSelectedDeviceId] = useState<number | null>(null);
  const branches = branchesQuery.data ?? [];
  const selectedBranchId = branches.some((branch) => branch.id === branchId)
    ? branchId
    : branches[0]?.id;
  const selectedBranch = branches.find((branch) => branch.id === selectedBranchId);
  const canReadSiteContext = me.data?.permissions.includes("operations.read") ?? false;
  const locationContextParams = { branchId: selectedBranchId ?? 0 };
  const locationContextQuery = useGetOperationLocationContext(locationContextParams, {
    query: {
      queryKey: getGetOperationLocationContextQueryKey(locationContextParams),
      enabled: Boolean(selectedBranchId && canReadSiteContext),
      retry: 1,
    },
  });
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [issueMessage, setIssueMessage] = useState("");
  const [issueSeverity, setIssueSeverity] = useState<"warning" | "error" | "critical">("error");
  const [simulatedStatus, setSimulatedStatus] = useState<DeviceStatus>("online");
  const [draft, setDraft] = useState<MaintenanceDraft>({
    maintenanceType: "preventive",
    title: "",
    scheduledAt: dateTimeInput(new Date(Date.now() + 60 * 60 * 1000)),
  });
  const deviceParams: ListDevicesParams = selectedBranchId ? { branchId: selectedBranchId } : {};
  const devicesQuery = useListDevices(deviceParams, {
    query: { queryKey: getListDevicesQueryKey(deviceParams), enabled: Boolean(selectedBranchId), refetchInterval: 30000 },
  });
  const maintenanceParams = selectedBranchId ? { branchId: selectedBranchId } : {};
  const maintenanceQuery = useListDeviceMaintenance(maintenanceParams, {
    query: { queryKey: getListDeviceMaintenanceQueryKey(maintenanceParams), enabled: Boolean(selectedBranchId), refetchInterval: 60000 },
  });
  const selectedDevice = devicesQuery.data?.find((device) => device.id === selectedDeviceId);
  const telemetryQuery = useGetDeviceTelemetry(selectedDeviceId ?? 0, {
    query: {
      queryKey: getGetDeviceTelemetryQueryKey(selectedDeviceId ?? 0),
      enabled: selectedDeviceId !== null,
      refetchInterval: 30000,
    },
  });
  const eventsQuery = useListDeviceEvents(selectedDeviceId ?? 0, {
    query: { queryKey: getListDeviceEventsQueryKey(selectedDeviceId ?? 0), enabled: selectedDeviceId !== null },
  });
  const createMaintenance = useCreateDeviceMaintenance();
  const updateMaintenance = useUpdateDeviceMaintenance();
  const restart = useRestartDevice();
  const reportIssue = useReportDeviceIssue();
  const simulateStatus = useSimulateDeviceStatus();
  const devices = devicesQuery.data ?? [];

  const createSchedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selectedDeviceId === null) return;
    setError("");
    setFeedback("");
    try {
      await createMaintenance.mutateAsync({
        id: selectedDeviceId,
        data: {
          maintenanceType: draft.maintenanceType,
          title: draft.title.trim(),
          description: "",
          scheduledAt: new Date(draft.scheduledAt).toISOString(),
        },
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListDeviceMaintenanceQueryKey() }),
        cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(selectedDeviceId) }),
      ]);
      setDraft({ ...draft, title: "" });
      setFeedback("Đã lên lịch bảo trì.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể tạo lịch bảo trì.");
    }
  };

  const advance = async (item: DeviceMaintenance, status: DeviceMaintenanceUpdate["status"]) => {
    setError("");
    setFeedback("");
    try {
      await updateMaintenance.mutateAsync({ id: item.id, data: { status } });
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListDeviceMaintenanceQueryKey() }),
        cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(item.deviceId) }),
      ]);
      setFeedback("Đã cập nhật trạng thái bảo trì.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể cập nhật lịch bảo trì.");
    }
  };

  const simulateRestart = async (device: Device) => {
    setError("");
    setFeedback("");
    try {
      await restart.mutateAsync({ id: device.id, data: { idempotencyKey: crypto.randomUUID() } });
      await cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(device.id) });
      setSelectedDeviceId(device.id);
      setFeedback("Đã ghi lệnh mô phỏng; hệ thống không gửi lệnh tới máy thật.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Gateway thiết bị chưa sẵn sàng.");
    }
  };

  const submitIssue = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selectedDeviceId === null) return;
    setError("");
    setFeedback("");
    try {
      await reportIssue.mutateAsync({
        id: selectedDeviceId,
        data: { severity: issueSeverity, message: issueMessage.trim() },
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
        cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(selectedDeviceId) }),
      ]);
      setIssueMessage("");
      setFeedback("Đã ghi nhận sự cố; mức độ lỗi nghiêm trọng sẽ chuyển thiết bị sang trạng thái lỗi.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể ghi nhận sự cố.");
    }
  };

  const submitSimulatedStatus = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selectedDeviceId === null) return;
    setError("");
    setFeedback("");
    try {
      await simulateStatus.mutateAsync({
        id: selectedDeviceId,
        data: { status: simulatedStatus, idempotencyKey: crypto.randomUUID() },
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
        cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(selectedDeviceId) }),
      ]);
      setFeedback(`Đã ghi trạng thái mô phỏng: ${simulatedStatus}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể mô phỏng trạng thái.");
    }
  };

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <header className="rounded-2xl border border-[#294449] bg-[#132328] p-5 sm:p-6">
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#6dd4c3]">Vận hành · Thiết bị tại cơ sở</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div><h1 className="text-2xl font-semibold text-[#edf7f5]">Thiết bị & bảo trì</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-[#9bb4b0]">Xem thiết bị trong chi nhánh được cấp, theo dõi thông số và cập nhật lịch bảo trì.</p></div>
          <label className="min-w-56 space-y-1 text-xs font-semibold text-[#9bb4b0]">Chi nhánh
            <select value={selectedBranchId ?? ""} onChange={(event) => setBranchId(event.target.value ? Number(event.target.value) : undefined)} className="h-9 w-full rounded-md border border-[#365257] bg-[#0e1a1e] px-2.5 text-sm text-[#edf7f5]" data-testid="select-device-branch"><option value="" disabled>Chưa có chi nhánh được cấp</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
          </label>
        </div>
        <p className="mt-3 text-[11px] text-[#83a39e]">Lệnh khởi động lại trong môi trường phát triển chỉ được ghi thành mô phỏng; không điều khiển phần cứng.</p>
      </header>

      {feedback && <p role="status" className="rounded-lg border border-[#28685b] bg-[#122e2c] px-3 py-2 text-xs text-[#9ae0cf]">{feedback}</p>}
      {error && <p role="alert" className="rounded-lg border border-[#693f39] bg-[#2a1d1c] px-3 py-2 text-xs text-[#ffd0c4]">{error}</p>}
      {devicesQuery.isError && <p role="alert" className="rounded-lg border border-[#693f39] bg-[#2a1d1c] px-3 py-2 text-xs text-[#ffd0c4]">{devicesQuery.error instanceof Error ? devicesQuery.error.message : "Không thể tải thiết bị."}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <StaffMetric label="Thiết bị" value={devices.length} />
        <StaffMetric label="Đang kết nối" value={devices.filter((device) => device.status === "online").length} />
        <StaffMetric label="Offline / lỗi" value={devices.filter((device) => ["offline", "error"].includes(device.status)).length} />
      </div>

      <section className="rounded-2xl border border-[#283d41] bg-[#111c20] p-5" aria-labelledby="staff-bays-heading" data-testid="staff-bay-overview">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#6dd4c3]">Cấu hình điểm làm việc</p><h2 id="staff-bays-heading" className="mt-1 text-lg font-semibold text-[#edf7f5]">Khu vực, làn & khoang</h2><p className="mt-1 text-xs text-[#91aaa5]">{selectedBranch?.name ?? "Chưa có chi nhánh được cấp"}</p></div>
          {locationContextQuery.isLoading && <span className="text-xs text-[#91aaa5]" role="status">Đang tải cấu hình…</span>}
        </div>
        {!selectedBranchId ? <p className="mt-4 rounded-lg border border-[#5c5034] bg-[#242117] p-3 text-xs text-[#ddc982]">Tài khoản chưa được gán điểm làm việc.</p>
          : !canReadSiteContext ? <p className="mt-4 rounded-lg border border-[#5c5034] bg-[#242117] p-3 text-xs text-[#ddc982]">Chưa được cấp quyền xem cấu hình khu vực và khoang. Danh sách thiết bị vẫn được giới hạn theo điểm làm việc.</p>
            : locationContextQuery.isError ? <div className="mt-4 rounded-lg border border-[#684246] bg-[#2a1d1c] p-3 text-xs text-[#ffd0c4]" role="alert">Không tải được cấu hình khu vực và khoang. <button type="button" className="ml-1 font-semibold underline" onClick={() => void locationContextQuery.refetch()}>Thử lại</button></div>
              : locationContextQuery.data?.linked ? <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-xl border border-[#283d41] bg-[#0d171a] p-4"><h3 className="text-xs font-semibold text-[#bdd1cd]">Khu vực</h3><div className="mt-2 flex flex-wrap gap-1.5">{locationContextQuery.data.zones.length ? locationContextQuery.data.zones.map((zone) => <span key={zone.zoneCode} className="rounded-full border border-[#355459] bg-[#1a3438] px-2.5 py-1 text-[10px] text-[#a9e6d9]">{zone.zoneName}</span>) : <span className="text-xs text-[#829a96]">Chưa cấu hình</span>}</div></div>
                <div className="rounded-xl border border-[#283d41] bg-[#0d171a] p-4"><h3 className="text-xs font-semibold text-[#bdd1cd]">Làn xe</h3><div className="mt-2 flex flex-wrap gap-1.5">{locationContextQuery.data.lanes.length ? locationContextQuery.data.lanes.map((lane) => <span key={lane.laneCode} className="rounded-full border border-[#355459] bg-[#1a3438] px-2.5 py-1 text-[10px] text-[#a9e6d9]">{lane.laneName} · {lane.direction === "entry" ? "Vào" : lane.direction === "exit" ? "Ra" : "Hai chiều"}</span>) : <span className="text-xs text-[#829a96]">Chưa cấu hình</span>}</div></div>
                <div className="rounded-xl border border-[#283d41] bg-[#0d171a] p-4"><h3 className="text-xs font-semibold text-[#bdd1cd]">Khoang làm việc</h3><div className="mt-2 flex flex-wrap gap-1.5">{locationContextQuery.data.bays.length ? locationContextQuery.data.bays.map((bay) => <span key={bay.bayCode} className={`rounded-full border px-2.5 py-1 text-[10px] ${bay.status === "maintenance" ? "border-[#715a3b] bg-[#352a1d] text-[#e8c98b]" : "border-[#2d5554] bg-[#173b3a] text-[#a9e6d9]"}`}>{bay.zoneName} / {bay.bayName}{bay.machineConfigured ? " · Có máy" : ""}</span>) : <span className="text-xs text-[#829a96]">Chưa cấu hình</span>}</div></div>
              </div>
              : <p className="mt-4 rounded-lg border border-[#5c5034] bg-[#242117] p-3 text-xs text-[#ddc982]">Điểm làm việc chưa được liên kết với cấu hình Wash Site.</p>}
      </section>

      <Card className="overflow-hidden border-[#283d41] bg-[#111c20] text-[#eaf4f1]">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-[#17282c] text-[10px] uppercase tracking-wide text-[#91aaa5]"><tr><th className="px-4 py-3">Thiết bị</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Thông số</th><th className="px-4 py-3">Lần cập nhật</th><th className="px-4 py-3 text-right">Thao tác</th></tr></thead>
              <tbody className="divide-y divide-[#24383c]">
                {devicesQuery.isLoading ? <tr><td colSpan={5} className="p-8 text-center text-sm text-[#94aaa6]">Đang tải thiết bị…</td></tr> : devices.length ? devices.map((device) => <tr key={device.id} className="hover:bg-[#152428]"><td className="px-4 py-3"><p className="font-semibold">{device.deviceType}</p><p className="mt-1 text-[10px] text-[#91aaa5]">{device.manufacturer} {device.model} · {device.serialNumber ?? `#${device.id}`}</p></td><td className="px-4 py-3"><span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${device.status === "online" ? "border-[#28685b] bg-[#15312d] text-[#89d9c5]" : device.status === "error" ? "border-[#693f39] bg-[#2a1d1c] text-[#ffd0c4]" : "border-[#53605b] bg-[#252c29] text-[#b4c0bb]"}`}>{device.status}</span></td><td className="px-4 py-3 text-xs text-[#c2d1cc]">{device.pressure == null ? "—" : `${device.pressure} bar`} · {device.temperature == null ? "—" : `${device.temperature} °C`}</td><td className="px-4 py-3 text-xs text-[#91aaa5]">{dateLabel(device.lastOnline)}</td><td className="px-4 py-3 text-right"><div className="inline-flex gap-1"><Button size="sm" variant="outline" onClick={() => setSelectedDeviceId(device.id)} className="border-[#3a5357] bg-transparent text-[#c4d6d1] hover:bg-[#1b3034]"><Activity className="mr-1 h-3.5 w-3.5" />Chi tiết</Button>{canManage && device.status !== "online" && <Button size="sm" disabled={restart.isPending} onClick={() => void simulateRestart(device)} className="bg-[#28685b] text-white hover:bg-[#347c6d]"><RefreshCw className="mr-1 h-3.5 w-3.5" />Mô phỏng</Button>}</div></td></tr>) : <tr><td colSpan={5} className="p-8 text-center text-sm text-[#94aaa6]">Không có thiết bị trong phạm vi này.</td></tr>}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {selectedDevice && <div className="grid gap-4 xl:grid-cols-2">
        <Card className="border-[#283d41] bg-[#111c20] text-[#eaf4f1]"><CardContent className="p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Cpu className="h-4 w-4 text-[#6dd4c3]" />Thông tin thiết bị #{selectedDevice.id}</h2>
          {telemetryQuery.isError ? <p className="mt-3 text-xs text-[#ffd0c4]">Không tải được telemetry.</p> : telemetryQuery.data ? <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#c5d4d0]"><p>Áp suất: {telemetryQuery.data.pressure ?? "—"} bar</p><p>Nhiệt độ: {telemetryQuery.data.temperature ?? "—"} °C</p><p>Lưu lượng: {telemetryQuery.data.flowRate ?? "—"} L/phút</p><p>Nguồn: {telemetryQuery.data.simulated ? "Mô phỏng phát triển" : "Bản ghi hệ thống"}</p></div> : <p className="mt-3 text-xs text-[#91aaa5]">Đang tải telemetry…</p>}
          {canManage && <form onSubmit={(event) => void createSchedule(event)} className="mt-5 space-y-3 border-t border-[#263b3e] pt-4">
            <p className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="h-4 w-4 text-[#6dd4c3]" />Lên lịch bảo trì</p>
            <div className="grid gap-2 sm:grid-cols-2"><select value={draft.maintenanceType} onChange={(event) => setDraft({ ...draft, maintenanceType: event.target.value as MaintenanceDraft["maintenanceType"] })} className="h-9 rounded-md border border-[#365257] bg-[#0e1a1e] px-2 text-sm"><option value="preventive">Bảo trì định kỳ</option><option value="corrective">Khắc phục lỗi</option></select><Input type="datetime-local" required value={draft.scheduledAt} onChange={(event) => setDraft({ ...draft, scheduledAt: event.target.value })} className="border-[#365257] bg-[#0e1a1e]" /><Input required minLength={2} maxLength={160} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder="Tên công việc" className="border-[#365257] bg-[#0e1a1e] sm:col-span-2" /></div>
            <Button type="submit" disabled={createMaintenance.isPending} className="bg-[#28685b] text-white hover:bg-[#347c6d]"><Wrench className="mr-2 h-4 w-4" />Tạo lịch</Button>
          </form>}
          {canManage && <form onSubmit={(event) => void submitIssue(event)} className="mt-5 space-y-3 border-t border-[#263b3e] pt-4">
            <p className="flex items-center gap-2 text-sm font-semibold"><Wrench className="h-4 w-4 text-[#ffb7a5]" />Ghi nhận sự cố tại máy</p>
            <div className="grid gap-2 sm:grid-cols-[160px_1fr]"><select value={issueSeverity} onChange={(event) => setIssueSeverity(event.target.value as typeof issueSeverity)} className="h-9 rounded-md border border-[#365257] bg-[#0e1a1e] px-2 text-sm"><option value="warning">Cảnh báo</option><option value="error">Lỗi</option><option value="critical">Nghiêm trọng</option></select><Input required minLength={5} maxLength={1000} value={issueMessage} onChange={(event) => setIssueMessage(event.target.value)} placeholder="Mô tả dấu hiệu quan sát được" className="border-[#365257] bg-[#0e1a1e]" /></div>
            <Button type="submit" variant="outline" disabled={reportIssue.isPending} className="border-[#3a5357] bg-transparent text-[#c4d6d1]">Lưu sự cố</Button>
          </form>}
          {canManage && import.meta.env.DEV && <form onSubmit={(event) => void submitSimulatedStatus(event)} className="mt-5 space-y-3 border-t border-[#263b3e] pt-4">
            <p className="text-sm font-semibold">Thử trạng thái (phát triển)</p>
            <div className="flex flex-wrap gap-2"><select value={simulatedStatus} onChange={(event) => setSimulatedStatus(event.target.value as DeviceStatus)} className="h-9 rounded-md border border-[#365257] bg-[#0e1a1e] px-2 text-sm"><option value="online">Đang kết nối</option><option value="offline">Mất kết nối</option><option value="error">Lỗi</option><option value="maintenance">Bảo trì</option></select><Button type="submit" variant="outline" disabled={simulateStatus.isPending} className="border-[#3a5357] bg-transparent text-[#c4d6d1]">Ghi mô phỏng</Button></div>
          </form>}
          <div className="mt-5 border-t border-[#263b3e] pt-4"><h3 className="text-sm font-semibold">Nhật ký hoạt động</h3>{eventsQuery.isLoading ? <p className="mt-2 text-xs text-[#91aaa5]">Đang tải…</p> : eventsQuery.data?.length ? <div className="mt-2 max-h-56 space-y-2 overflow-y-auto">{eventsQuery.data.map((event) => <div key={event.id} className="rounded-lg border border-[#283d41] p-2.5"><p className="text-xs font-medium">{event.message}</p><p className="mt-1 text-[10px] text-[#91aaa5]">{event.eventType} · {dateLabel(event.createdAt)} · {event.simulated ? "Mô phỏng" : event.source}</p></div>)}</div> : <p className="mt-2 text-xs text-[#91aaa5]">Chưa có sự kiện.</p>}</div>
        </CardContent></Card>
        <Card className="border-[#283d41] bg-[#111c20] text-[#eaf4f1]"><CardContent className="p-4 sm:p-5"><h2 className="flex items-center gap-2 font-semibold"><Wrench className="h-4 w-4 text-[#6dd4c3]" />Lịch bảo trì</h2><div className="mt-3 space-y-2">{(maintenanceQuery.data ?? []).filter((item) => item.deviceId === selectedDevice.id).map((item) => <MaintenanceItem key={item.id} item={item} canManage={canManage} pending={updateMaintenance.isPending} onAdvance={(status) => void advance(item, status)} />)}{maintenanceQuery.isLoading && <p className="text-xs text-[#91aaa5]">Đang tải lịch…</p>}{!maintenanceQuery.isLoading && !(maintenanceQuery.data ?? []).some((item) => item.deviceId === selectedDevice.id) && <p className="text-xs text-[#91aaa5]">Chưa có lịch bảo trì cho thiết bị này.</p>}</div></CardContent></Card>
      </div>}
    </main>
  );
}

function StaffMetric({ label, value }: { label: string; value: number }) {
  return <Card className="border-[#283d41] bg-[#111c20] text-[#eaf4f1]"><CardContent className="p-4"><p className="text-xs text-[#91aaa5]">{label}</p><p className="mt-2 font-mono text-2xl font-semibold">{value}</p></CardContent></Card>;
}

function MaintenanceItem({ item, canManage, pending, onAdvance }: {
  item: DeviceMaintenance;
  canManage: boolean;
  pending: boolean;
  onAdvance: (status: DeviceMaintenanceUpdate["status"]) => void;
}) {
  return <div className="rounded-lg border border-[#283d41] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{item.title}</p><span className="rounded-full bg-[#1b3034] px-2 py-1 text-[10px] text-[#b6ccc6]">{item.status}</span></div><p className="mt-1 text-[11px] text-[#91aaa5]">{item.maintenanceType === "preventive" ? "Định kỳ" : "Khắc phục"} · {dateLabel(item.scheduledAt)}</p>{canManage && <div className="mt-3 flex gap-2">{item.status === "scheduled" && <Button size="sm" variant="outline" disabled={pending} onClick={() => onAdvance("in_progress")} className="border-[#3a5357] bg-transparent text-[#c4d6d1]">Bắt đầu</Button>}{item.status === "in_progress" && <Button size="sm" disabled={pending} onClick={() => onAdvance("completed")} className="bg-[#28685b]">Hoàn tất</Button>}{["scheduled", "in_progress"].includes(item.status) && <Button size="sm" variant="outline" disabled={pending} onClick={() => onAdvance("cancelled")} className="border-[#3a5357] bg-transparent text-[#c4d6d1]">Hủy</Button>}</div>}</div>;
}
