import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetDeviceTelemetryQueryKey,
  getGetMeQueryKey,
  getListDeviceEventsQueryKey,
  getListDeviceMaintenanceQueryKey,
  getListDevicesQueryKey,
  getListMasterCatalogItemsQueryKey,
  useCreateDevice,
  useListMasterCatalogItems,
  useCreateDeviceMaintenance,
  useGetDeviceTelemetry,
  useGetMe,
  useListBranches,
  useListDeviceEvents,
  useListDeviceMaintenance,
  useListDevices,
  useRestartDevice,
  useReportDeviceIssue,
  useSimulateDeviceStatus,
  useUpdateDevice,
  useUpdateDeviceMaintenance,
  type Device,
  type DeviceInput,
  type DeviceMaintenance,
  type DeviceMaintenanceInput,
  type DeviceMaintenanceUpdate,
  type DeviceStatus,
  type DeviceUpdate,
  type ListDevicesParams,
  type ListDeviceMaintenanceParams,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { KioskSetupCard } from "./KioskSetupCard";
import { MetricCard, ModuleHeader, StatusBadge } from "./shared";
import { formatDateTime, getApiError } from "./shared-utils";
import { Activity, CalendarClock, Cpu, Search, Settings2, Wrench } from "lucide-react";

type DeviceScope = "all" | "self_service" | "automatic";
type DeviceDraft = {
  deviceModelCode: string;
  branchId: string;
  boxId: string;
  deviceType: string;
  iotTopic: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  firmwareVersion: string;
  installedAt: string;
};
type MaintenanceDraft = {
  maintenanceType: "preventive" | "corrective";
  title: string;
  description: string;
  scheduledAt: string;
};

const scopeLabel: Record<DeviceScope, string> = {
  all: "Thiết bị trong phạm vi của bạn",
  self_service: "Thiết bị tự phục vụ",
  automatic: "Thiết bị buồng tự động",
};

const emptyDeviceDraft: DeviceDraft = {
  deviceModelCode: "",
  branchId: "",
  boxId: "",
  deviceType: "",
  iotTopic: "",
  manufacturer: "",
  model: "",
  serialNumber: "",
  firmwareVersion: "",
  installedAt: "",
};

const emptyMaintenanceDraft = (): MaintenanceDraft => ({
  maintenanceType: "preventive",
  title: "",
  description: "",
  scheduledAt: toLocalDateTime(new Date(Date.now() + 60 * 60 * 1000)),
});

export default function DeviceInventory({ scope = "all" }: { scope?: DeviceScope }) {
  const cache = useQueryClient();
  const accessQuery = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const canManage = accessQuery.data?.permissions.includes("devices.manage") ?? false;
  const branchesQuery = useListBranches();
  const [branchId, setBranchId] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [maintenanceFilter, setMaintenanceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedDeviceId, setSelectedDeviceId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showDeviceForm, setShowDeviceForm] = useState(false);
  const [deviceDraft, setDeviceDraft] = useState<DeviceDraft>(emptyDeviceDraft);
  const [maintenanceDraft, setMaintenanceDraft] = useState<MaintenanceDraft>(emptyMaintenanceDraft());
  const [simulatedStatus, setSimulatedStatus] = useState<DeviceStatus>("online");
  const [issueSeverity, setIssueSeverity] = useState<"warning" | "error" | "critical">("error");
  const [issueMessage, setIssueMessage] = useState("");
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const branches = branchesQuery.data ?? [];
  const listParams = useMemo<ListDevicesParams>(() => ({
    ...(branchId === "all" ? {} : { branchId: Number(branchId) }),
    ...(statusFilter === "all" ? {} : { status: statusFilter as ListDevicesParams["status"] }),
  }), [branchId, statusFilter]);
  const maintenanceParams = useMemo<ListDeviceMaintenanceParams>(() => ({
    ...(branchId === "all" ? {} : { branchId: Number(branchId) }),
    ...(maintenanceFilter === "all" ? {} : { status: maintenanceFilter as ListDeviceMaintenanceParams["status"] }),
  }), [branchId, maintenanceFilter]);
  const deviceQuery = useListDevices(listParams, {
    query: { queryKey: getListDevicesQueryKey(listParams), refetchInterval: 30000 },
  });
  const maintenanceQuery = useListDeviceMaintenance(maintenanceParams, {
    query: { queryKey: getListDeviceMaintenanceQueryKey(maintenanceParams), refetchInterval: 60000 },
  });
  const catalog = (key: "device-models" | "device-types" | "manufacturers") => ({ query: { queryKey: getListMasterCatalogItemsQueryKey(key), enabled: showDeviceForm, retry: false } });
  const modelsQuery = useListMasterCatalogItems("device-models", catalog("device-models"));
  const typesQuery = useListMasterCatalogItems("device-types", catalog("device-types"));
  const makersQuery = useListMasterCatalogItems("manufacturers", catalog("manufacturers"));
  const deviceModels = (modelsQuery.data ?? []).filter((item) => item.status === "active" || item.code === deviceDraft.deviceModelCode);
  const chooseDeviceModel = (code: string) => {
    const model = deviceModels.find((item) => item.code === code);
    setDeviceDraft({
      ...deviceDraft,
      deviceModelCode: code,
      ...(model ? {
        model: model.name,
        deviceType: typesQuery.data?.find((item) => item.code === model.attributes.deviceTypeCode)?.name ?? deviceDraft.deviceType,
        manufacturer: makersQuery.data?.find((item) => item.code === model.attributes.manufacturerCode)?.name ?? deviceDraft.manufacturer,
      } : {}),
    });
  };
  const createDevice = useCreateDevice();
  const updateDevice = useUpdateDevice();
  const restartMutation = useRestartDevice();
  const simulateStatusMutation = useSimulateDeviceStatus();
  const reportIssueMutation = useReportDeviceIssue();
  const createMaintenance = useCreateDeviceMaintenance();
  const updateMaintenance = useUpdateDeviceMaintenance();
  const devices = deviceQuery.data ?? [];
  const needle = search.trim().toLowerCase();
  const filtered = devices.filter((device) =>
    !needle || [device.deviceType, device.iotTopic, device.manufacturer, device.model, device.serialNumber]
      .some((field) => field?.toLowerCase().includes(needle)),
  );
  const selectedDevice = devices.find((device) => device.id === selectedDeviceId);
  const telemetryQuery = useGetDeviceTelemetry(selectedDeviceId ?? 0, {
    query: {
      queryKey: getGetDeviceTelemetryQueryKey(selectedDeviceId ?? 0),
      enabled: selectedDeviceId !== null,
      refetchInterval: 30000,
    },
  });
  const eventsQuery = useListDeviceEvents(selectedDeviceId ?? 0, {
    query: {
      queryKey: getListDeviceEventsQueryKey(selectedDeviceId ?? 0),
      enabled: selectedDeviceId !== null,
    },
  });
  const online = filtered.filter((device) => device.status === "online").length;
  const down = filtered.filter((device) => ["offline", "error"].includes(device.status)).length;
  const maintenance = (maintenanceQuery.data ?? []).filter((item) => item.status === "in_progress").length;
  const createOrUpdatePending = createDevice.isPending || updateDevice.isPending;

  const resetDeviceForm = () => {
    setShowDeviceForm(false);
    setEditingId(null);
    setDeviceDraft(emptyDeviceDraft);
  };

  const startCreate = () => {
    setErrorMessage("");
    setMessage("");
    setEditingId(null);
    setDeviceDraft({
      ...emptyDeviceDraft,
      branchId: branchId === "all" ? String(branches[0]?.id ?? "") : branchId,
    });
    setShowDeviceForm(true);
  };

  const startEdit = (device: Device) => {
    setErrorMessage("");
    setMessage("");
    setEditingId(device.id);
    setDeviceDraft({
      branchId: String(device.branchId ?? ""),
      boxId: device.boxId == null ? "" : String(device.boxId),
      deviceModelCode: device.deviceModelCode ?? "",
      deviceType: device.deviceType,
      iotTopic: device.iotTopic,
      manufacturer: device.manufacturer ?? "",
      model: device.model ?? "",
      serialNumber: device.serialNumber ?? "",
      firmwareVersion: device.firmwareVersion ?? "",
      installedAt: device.installedAt ? toLocalDateTime(new Date(device.installedAt)) : "",
    });
    setShowDeviceForm(true);
  };

  const submitDevice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage("");
    setMessage("");
    const installedAt = deviceDraft.installedAt ? new Date(deviceDraft.installedAt).toISOString() : null;
    const base = {
      boxId: deviceDraft.boxId ? Number(deviceDraft.boxId) : null,
      deviceModelCode: deviceDraft.deviceModelCode || null,
      deviceType: deviceDraft.deviceType.trim(),
      iotTopic: deviceDraft.iotTopic.trim(),
      manufacturer: deviceDraft.manufacturer.trim(),
      model: deviceDraft.model.trim(),
      serialNumber: deviceDraft.serialNumber.trim() || null,
      firmwareVersion: deviceDraft.firmwareVersion.trim(),
      installedAt,
    };
    try {
      if (editingId !== null) {
        const data: DeviceUpdate = base;
        await updateDevice.mutateAsync({ id: editingId, data });
        setMessage("Đã cập nhật thông tin thiết bị.");
      } else {
        const data: DeviceInput = { ...base, branchId: Number(deviceDraft.branchId) };
        await createDevice.mutateAsync({ data });
        setMessage("Đã thêm thiết bị vào danh mục ở trạng thái offline.");
      }
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
        cache.invalidateQueries({ queryKey: getGetDeviceTelemetryQueryKey(editingId ?? 0) }),
      ]);
      resetDeviceForm();
    } catch (error) {
      setErrorMessage(getApiError(error));
    }
  };

  const requestRestart = async (device: Device) => {
    setErrorMessage("");
    setMessage("");
    try {
      await restartMutation.mutateAsync({
        id: device.id,
        data: { idempotencyKey: crypto.randomUUID() },
      });
      await cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(device.id) });
      setSelectedDeviceId(device.id);
      setMessage("Đã ghi nhật ký yêu cầu mô phỏng. Không có lệnh nào được gửi tới phần cứng.");
    } catch (error) {
      setErrorMessage(getApiError(error));
    }
  };

  const submitSimulatedStatus = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selectedDeviceId === null) return;
    setErrorMessage("");
    setMessage("");
    try {
      await simulateStatusMutation.mutateAsync({
        id: selectedDeviceId,
        data: { status: simulatedStatus, idempotencyKey: crypto.randomUUID() },
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
        cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(selectedDeviceId) }),
        cache.invalidateQueries({ queryKey: getGetDeviceTelemetryQueryKey(selectedDeviceId) }),
      ]);
      setMessage(`Đã ghi trạng thái mô phỏng: ${simulatedStatus}.`);
    } catch (error) {
      setErrorMessage(getApiError(error));
    }
  };

  const submitIssue = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selectedDeviceId === null) return;
    setErrorMessage("");
    setMessage("");
    try {
      await reportIssueMutation.mutateAsync({
        id: selectedDeviceId,
        data: { severity: issueSeverity, message: issueMessage.trim() },
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListDevicesQueryKey() }),
        cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(selectedDeviceId) }),
      ]);
      setIssueMessage("");
      setMessage("Đã ghi nhận sự cố và cập nhật trạng thái thiết bị.");
    } catch (error) {
      setErrorMessage(getApiError(error));
    }
  };

  const submitMaintenance = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selectedDeviceId === null) return;
    setErrorMessage("");
    setMessage("");
    try {
      const data: DeviceMaintenanceInput = {
        ...maintenanceDraft,
        title: maintenanceDraft.title.trim(),
        description: maintenanceDraft.description.trim(),
        scheduledAt: new Date(maintenanceDraft.scheduledAt).toISOString(),
      };
      await createMaintenance.mutateAsync({ id: selectedDeviceId, data });
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListDeviceMaintenanceQueryKey() }),
        cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(selectedDeviceId) }),
      ]);
      setMaintenanceDraft(emptyMaintenanceDraft());
      setMessage("Đã lên lịch bảo trì cho thiết bị.");
    } catch (error) {
      setErrorMessage(getApiError(error));
    }
  };

  const advanceMaintenance = async (item: DeviceMaintenance, status: DeviceMaintenanceUpdate["status"]) => {
    setErrorMessage("");
    setMessage("");
    try {
      await updateMaintenance.mutateAsync({ id: item.id, data: { status } });
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListDeviceMaintenanceQueryKey() }),
        cache.invalidateQueries({ queryKey: getListDeviceEventsQueryKey(item.deviceId) }),
      ]);
      setMessage(`Đã cập nhật lịch bảo trì "${item.title}".`);
    } catch (error) {
      setErrorMessage(getApiError(error));
    }
  };

  return (
    <div className="wc-module space-y-5 pb-6">
      <ModuleHeader
        eyebrow="Trạm & thiết bị · Quản lý"
        title={scopeLabel[scope]}
        description="Danh mục, trạng thái, lịch sử và bảo trì. Lệnh điều khiển chưa kết nối phần cứng và chỉ được ghi ở chế độ mô phỏng."
        actions={canManage ? <Button onClick={startCreate} className="bg-[#176c70] text-white hover:bg-[#105b60]"><Cpu className="mr-2 h-4 w-4" />Thêm thiết bị</Button> : undefined}
      />
      {message && <p role="status" className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">{message}</p>}
      {errorMessage && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{errorMessage}</p>}
      {branchesQuery.isError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{getApiError(branchesQuery.error)}</p>}

      {showDeviceForm && (
        <Card className="rounded-xl border-teal-200 shadow-sm">
          <CardContent className="p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div><h2 className="font-semibold text-slate-900">{editingId === null ? "Đăng ký thiết bị" : `Cập nhật thiết bị #${editingId}`}</h2><p className="mt-1 text-xs text-slate-500">Trạng thái kết nối do hệ thống/gateway ghi nhận; biểu mẫu này không khởi động máy.</p></div>
              <Button type="button" variant="outline" onClick={resetDeviceForm}>Đóng</Button>
            </div>
            <form onSubmit={(event) => void submitDevice(event)} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {editingId === null && <label className="space-y-1 text-xs font-medium text-slate-600">Địa điểm
                <select required value={deviceDraft.branchId} onChange={(event) => setDeviceDraft({ ...deviceDraft, branchId: event.target.value })} className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm">
                  <option value="">Chọn địa điểm</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </select>
              </label>}
              {deviceModels.length > 0 && <label className="space-y-1 text-xs font-medium text-slate-600">Mẫu trong danh mục
                <select value={deviceDraft.deviceModelCode} onChange={(event) => chooseDeviceModel(event.target.value)} className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm" data-testid="select-device-model">
                  <option value="">Tự nhập thông tin</option>{deviceModels.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
                </select>
              </label>}
              <label className="space-y-1 text-xs font-medium text-slate-600">Loại thiết bị<Input required maxLength={100} disabled={Boolean(deviceDraft.deviceModelCode)} value={deviceDraft.deviceType} onChange={(event) => setDeviceDraft({ ...deviceDraft, deviceType: event.target.value })} placeholder="Bộ điều khiển áp lực" /></label>
              <label className="space-y-1 text-xs font-medium text-slate-600">MQTT topic<Input required maxLength={200} value={deviceDraft.iotTopic} onChange={(event) => setDeviceDraft({ ...deviceDraft, iotTopic: event.target.value })} placeholder="wash/branch/device" /></label>
              <label className="space-y-1 text-xs font-medium text-slate-600">Mã buồng rửa<Input type="number" min="1" value={deviceDraft.boxId} onChange={(event) => setDeviceDraft({ ...deviceDraft, boxId: event.target.value })} placeholder="Không bắt buộc" /></label>
              <label className="space-y-1 text-xs font-medium text-slate-600">Nhà sản xuất<Input maxLength={100} disabled={Boolean(deviceDraft.deviceModelCode)} value={deviceDraft.manufacturer} onChange={(event) => setDeviceDraft({ ...deviceDraft, manufacturer: event.target.value })} /></label>
              <label className="space-y-1 text-xs font-medium text-slate-600">Model<Input maxLength={100} disabled={Boolean(deviceDraft.deviceModelCode)} value={deviceDraft.model} onChange={(event) => setDeviceDraft({ ...deviceDraft, model: event.target.value })} /></label>
              <label className="space-y-1 text-xs font-medium text-slate-600">Serial number<Input maxLength={100} value={deviceDraft.serialNumber} onChange={(event) => setDeviceDraft({ ...deviceDraft, serialNumber: event.target.value })} /></label>
              <label className="space-y-1 text-xs font-medium text-slate-600">Firmware<Input maxLength={100} value={deviceDraft.firmwareVersion} onChange={(event) => setDeviceDraft({ ...deviceDraft, firmwareVersion: event.target.value })} /></label>
              <label className="space-y-1 text-xs font-medium text-slate-600">Ngày lắp đặt<Input type="datetime-local" value={deviceDraft.installedAt} onChange={(event) => setDeviceDraft({ ...deviceDraft, installedAt: event.target.value })} /></label>
              <div className="flex items-end gap-2 sm:col-span-2 xl:col-span-4"><Button type="submit" disabled={createOrUpdatePending || (!branches.length && editingId === null)} className="bg-[#176c70] text-white hover:bg-[#105b60]">{createOrUpdatePending ? "Đang lưu…" : editingId === null ? "Đăng ký thiết bị" : "Lưu thông tin"}</Button><span className="self-center text-xs text-slate-500">Thiết bị mới bắt đầu ở trạng thái offline.</span></div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Thiết bị" value={filtered.length} note="Theo bộ lọc hiện tại" />
        <MetricCard label="Đang kết nối" value={online} note="Trạng thái đã ghi nhận" color="green" />
        <MetricCard label="Offline / lỗi" value={down} note="Cần kiểm tra tại địa điểm" color={down ? "rose" : "green"} />
        <MetricCard label="Đang bảo trì" value={maintenance} note="Lệnh bảo trì đang thực hiện" color={maintenance ? "amber" : "green"} />
      </div>

      <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm loại máy, serial hoặc topic..." className="h-9 pl-9" data-testid="input-device-search" /></div>
          <select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-device-branch"><option value="all">Tất cả địa điểm được cấp</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-device-status"><option value="all">Mọi trạng thái</option><option value="online">Đang kết nối</option><option value="offline">Mất kết nối</option><option value="error">Lỗi</option><option value="maintenance">Bảo trì</option></select>
        </div>
        {deviceQuery.isError ? <div role="alert" className="p-5 text-sm text-rose-700">{getApiError(deviceQuery.error)}</div> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Thiết bị</th><th className="px-4 py-3">Địa điểm / serial</th><th className="px-4 py-3">Tình trạng</th><th className="px-4 py-3">Áp suất</th><th className="px-4 py-3">Nhiệt độ</th><th className="px-4 py-3">Lần kết nối</th><th className="px-4 py-3 text-right">Thao tác</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {deviceQuery.isLoading ? <tr><td colSpan={7} className="p-10 text-center text-slate-500">Đang tải thiết bị…</td></tr> : filtered.length ? filtered.map((device) => (
                  <tr key={device.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3"><div className="flex items-center gap-2.5"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><Cpu className="h-4 w-4" /></span><div><p className="font-medium text-slate-900">{device.deviceType}</p><p className="text-xs text-slate-500">{device.manufacturer || "Chưa khai báo"} {device.model}</p><p className="font-mono text-[10px] text-slate-400">#{device.id} · {device.iotTopic}</p></div></div></td>
                    <td className="px-4 py-3 text-xs"><p className="text-slate-700">{branches.find((branch) => branch.id === device.branchId)?.name ?? `Địa điểm ${device.branchId}`}</p><p className="mt-0.5 text-slate-400">{device.serialNumber || "Chưa có serial"} · {device.boxId ? `Buồng #${device.boxId}` : "Chưa gắn buồng"}</p></td>
                    <td className="px-4 py-3"><StatusBadge value={device.status} /></td>
                    <td className="px-4 py-3 font-mono text-xs">{device.pressure == null ? "—" : `${device.pressure.toFixed(1)} bar`}</td>
                    <td className="px-4 py-3 font-mono text-xs">{device.temperature == null ? "—" : `${device.temperature.toFixed(1)} °C`}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(device.lastOnline)}</td>
                    <td className="px-4 py-3 text-right"><div className="inline-flex flex-wrap justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => setSelectedDeviceId(device.id)} className="gap-1.5"><Activity className="h-3.5 w-3.5" />Chi tiết</Button>
                      {canManage && <Button size="sm" variant="outline" onClick={() => startEdit(device)} className="gap-1.5"><Settings2 className="h-3.5 w-3.5" />Sửa</Button>}
                      {canManage && device.status !== "online" && <Button size="sm" disabled={restartMutation.isPending} onClick={() => void requestRestart(device)} className="gap-1.5 bg-blue-700 text-white hover:bg-blue-800">Ghi lệnh mô phỏng</Button>}
                    </div></td>
                  </tr>
                )) : <tr><td colSpan={7} className="p-10 text-center text-sm text-slate-500">Không có thiết bị phù hợp trong phạm vi được cấp.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selectedDevice && (
        <div className="grid gap-4 xl:grid-cols-[1.1fr_.9fr]">
          <Card className="rounded-xl border-blue-100 shadow-sm">
            <CardContent className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><p className="flex items-center gap-2 font-semibold text-slate-900"><Activity className="h-4 w-4 text-blue-700" />Thiết bị #{selectedDevice.id} · Thông tin gần nhất</p><p className="mt-1 text-xs text-slate-500">Telemetry được đọc từ bản ghi thiết bị; không tạo số đo ngẫu nhiên.</p></div>
                <Button variant="outline" onClick={() => setSelectedDeviceId(null)}>Đóng</Button>
              </div>
              {telemetryQuery.isError ? <p role="alert" className="mt-3 text-xs text-rose-700">{getApiError(telemetryQuery.error)}</p> : telemetryQuery.data ? <div className="mt-4 grid gap-2 text-xs sm:grid-cols-2"><p>Áp suất: <strong>{telemetryQuery.data.pressure ?? "—"} bar</strong></p><p>Lưu lượng: <strong>{telemetryQuery.data.flowRate ?? "—"} L/phút</strong></p><p>Nhiệt độ: <strong>{telemetryQuery.data.temperature ?? "—"} °C</strong></p><p>Nguồn: <strong>{telemetryQuery.data.simulated ? "Mô phỏng phát triển" : "Bản ghi cơ sở dữ liệu"}</strong></p><p className="sm:col-span-2 text-slate-500">Cập nhật: {formatDateTime(telemetryQuery.data.timestamp)}</p></div> : <p className="mt-3 text-xs text-slate-500">Đang tải thông số…</p>}
              {canManage && <form onSubmit={(event) => void submitMaintenance(event)} className="mt-5 space-y-3 border-t border-slate-100 pt-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-800"><CalendarClock className="h-4 w-4 text-teal-700" />Lên lịch bảo trì</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs font-medium text-slate-600">Loại bảo trì<select value={maintenanceDraft.maintenanceType} onChange={(event) => setMaintenanceDraft({ ...maintenanceDraft, maintenanceType: event.target.value as MaintenanceDraft["maintenanceType"] })} className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm"><option value="preventive">Định kỳ</option><option value="corrective">Khắc phục lỗi</option></select></label>
                  <label className="space-y-1 text-xs font-medium text-slate-600">Thời gian<Input type="datetime-local" required value={maintenanceDraft.scheduledAt} onChange={(event) => setMaintenanceDraft({ ...maintenanceDraft, scheduledAt: event.target.value })} /></label>
                  <label className="space-y-1 text-xs font-medium text-slate-600 sm:col-span-2">Tiêu đề<Input required minLength={2} maxLength={160} value={maintenanceDraft.title} onChange={(event) => setMaintenanceDraft({ ...maintenanceDraft, title: event.target.value })} placeholder="Ví dụ: Kiểm tra bơm áp lực" /></label>
                  <label className="space-y-1 text-xs font-medium text-slate-600 sm:col-span-2">Ghi chú<Input maxLength={1000} value={maintenanceDraft.description} onChange={(event) => setMaintenanceDraft({ ...maintenanceDraft, description: event.target.value })} /></label>
                </div>
                <Button type="submit" disabled={createMaintenance.isPending} className="bg-[#176c70] text-white hover:bg-[#105b60]"><Wrench className="mr-2 h-4 w-4" />{createMaintenance.isPending ? "Đang lưu…" : "Tạo lịch bảo trì"}</Button>
              </form>}
              {canManage && <form onSubmit={(event) => void submitIssue(event)} className="mt-5 space-y-3 border-t border-slate-100 pt-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Wrench className="h-4 w-4 text-rose-700" />Ghi nhận sự cố</div>
                <div className="grid gap-2 sm:grid-cols-[180px_1fr]"><select value={issueSeverity} onChange={(event) => setIssueSeverity(event.target.value as typeof issueSeverity)} className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-sm"><option value="warning">Cảnh báo</option><option value="error">Lỗi</option><option value="critical">Nghiêm trọng</option></select><Input required minLength={5} maxLength={1000} value={issueMessage} onChange={(event) => setIssueMessage(event.target.value)} placeholder="Mô tả sự cố quan sát được" /></div>
                <Button type="submit" variant="outline" disabled={reportIssueMutation.isPending}>{reportIssueMutation.isPending ? "Đang lưu…" : "Lưu sự cố"}</Button>
              </form>}
              {canManage && import.meta.env.DEV && <form onSubmit={(event) => void submitSimulatedStatus(event)} className="mt-5 space-y-3 border-t border-slate-100 pt-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Activity className="h-4 w-4 text-blue-700" />Trạng thái mô phỏng</div>
                <div className="flex flex-wrap gap-2"><select value={simulatedStatus} onChange={(event) => setSimulatedStatus(event.target.value as DeviceStatus)} className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-sm"><option value="online">Đang kết nối</option><option value="offline">Mất kết nối</option><option value="error">Lỗi</option><option value="maintenance">Bảo trì</option></select><Button type="submit" variant="outline" disabled={simulateStatusMutation.isPending}>{simulateStatusMutation.isPending ? "Đang ghi…" : "Ghi trạng thái thử"}</Button></div>
                <p className="text-[11px] text-slate-500">Chỉ chạy trong môi trường phát triển; trạng thái được đánh dấu là mô phỏng.</p>
              </form>}
            </CardContent>
          </Card>
          <Card className="rounded-xl border-slate-200 shadow-sm">
            <CardContent className="p-4">
              <h2 className="font-semibold text-slate-900">Lịch sử thiết bị</h2>
              {eventsQuery.isError ? <p role="alert" className="mt-3 text-xs text-rose-700">{getApiError(eventsQuery.error)}</p> : eventsQuery.isLoading ? <p className="mt-3 text-xs text-slate-500">Đang tải lịch sử…</p> : eventsQuery.data?.length ? <div className="mt-3 max-h-[330px] space-y-2 overflow-y-auto">{eventsQuery.data.map((event) => <div key={event.id} className="rounded-lg border border-slate-100 p-3"><div className="flex justify-between gap-3"><p className="text-xs font-semibold text-slate-800">{event.message}</p><span className="shrink-0 text-[10px] text-slate-400">{formatDateTime(event.createdAt)}</span></div><p className="mt-1 text-[10px] text-slate-500">{event.eventType} · {event.simulated ? "Mô phỏng" : event.source}</p></div>)}</div> : <p className="mt-3 text-xs text-slate-500">Chưa có sự kiện.</p>}
            </CardContent>
          </Card>
          {canManage && <div className="xl:col-span-2"><KioskSetupCard key={selectedDevice.id} device={selectedDevice} /></div>}
        </div>
      )}

      <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-semibold text-slate-900">Lịch bảo trì</h2><p className="mt-1 text-xs text-slate-500">Lịch được lưu theo địa điểm và thiết bị.</p></div>
          <select value={maintenanceFilter} onChange={(event) => setMaintenanceFilter(event.target.value)} className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm"><option value="all">Mọi trạng thái</option><option value="scheduled">Đã lên lịch</option><option value="in_progress">Đang thực hiện</option><option value="completed">Hoàn tất</option><option value="cancelled">Đã hủy</option></select>
        </div>
        {maintenanceQuery.isError ? <div role="alert" className="p-4 text-sm text-rose-700">{getApiError(maintenanceQuery.error)}</div> : (maintenanceQuery.data?.length ?? 0) ? <div className="divide-y divide-slate-100">{maintenanceQuery.data?.map((item) => <MaintenanceRow key={item.id} item={item} canManage={canManage} pending={updateMaintenance.isPending} onAdvance={(status) => void advanceMaintenance(item, status)} onSelect={() => setSelectedDeviceId(item.deviceId)} />)}</div> : <div className="p-8 text-center text-sm text-slate-500">{maintenanceQuery.isLoading ? "Đang tải lịch bảo trì…" : "Chưa có lịch bảo trì trong phạm vi này."}</div>}
      </Card>
    </div>
  );
}

function MaintenanceRow({ item, canManage, pending, onAdvance, onSelect }: {
  item: DeviceMaintenance;
  canManage: boolean;
  pending: boolean;
  onAdvance: (status: DeviceMaintenanceUpdate["status"]) => void;
  onSelect: () => void;
}) {
  return (
    <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <button type="button" onClick={onSelect} className="min-w-0 text-left">
        <span className="flex flex-wrap items-center gap-2"><strong className="text-sm text-slate-800">{item.title}</strong><StatusBadge value={item.status} /></span>
        <span className="mt-1 block text-xs text-slate-500">Thiết bị #{item.deviceId} · {item.maintenanceType === "preventive" ? "Định kỳ" : "Khắc phục"} · {formatDateTime(item.scheduledAt)}</span>
        {item.description && <span className="mt-1 block truncate text-xs text-slate-400">{item.description}</span>}
      </button>
      {canManage && <div className="flex flex-wrap gap-2">
        {item.status === "scheduled" && <Button size="sm" variant="outline" disabled={pending} onClick={() => onAdvance("in_progress")}>Bắt đầu</Button>}
        {item.status === "in_progress" && <Button size="sm" disabled={pending} onClick={() => onAdvance("completed")} className="bg-[#176c70] text-white">Hoàn tất</Button>}
        {["scheduled", "in_progress"].includes(item.status) && <Button size="sm" variant="outline" disabled={pending} onClick={() => onAdvance("cancelled")}>Hủy lịch</Button>}
      </div>}
    </div>
  );
}

function toLocalDateTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
