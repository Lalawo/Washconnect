import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { AlertTriangle, CheckCircle2, CircleDashed, FlaskConical, Plug, RefreshCw } from "lucide-react";
import {
  getGetSiteDevelopmentPipelineQueryKey, getGetInstallationCatalogQueryKey, getGetStationResourcesQueryKey, getListInstallationStationsQueryKey, getListLocationsQueryKey, getListResourceChangeRequestsQueryKey,
  useDecideResourceChange, useGenerateStationResources, useGetInstallationCatalog, useGetStationResources, useListInstallationStations, useListLocations, useListResourceChangeRequests,
  usePairStationDevice, usePreviewStationResourceChange, useRequestStationResourceChange, useTestStationDevice, useUnpairStationDevice, useUpdateStationMachine, useValidateStationResources,
  type ResourceChangeRequest, type ResourceDiffItem, type StationResourceItem, type StationResources, type StationSetupInput, type StationValidation,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, isSuperAdmin, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { usePipeline } from "./SiteDevelopmentPipeline";
import { emptySetup, kindNames, ModelStep, OperatingModelStep, operatingModelName, PlanPreview, PlanProblems, QuantityStep, useSetupOptions, useStationPlan, VehicleStep } from "./stations/setup";

const time = (value?: string | null) => value ? new Date(value).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }) : "chưa có";
const changeNames = { added: "Thêm", removed: "Bỏ", modified: "Sửa" };
const requestNames: Record<ResourceChangeRequest["status"], string> = { submitted: "Chờ duyệt", applied: "Đã áp dụng", rejected: "Từ chối", cancelled: "Đã rút" };
const fieldNames: Record<string, string> = { bayType: "loại khoang", vehicleTypeCodes: "loại xe", capacity: "sức chứa", deviceTypeCode: "loại thiết bị", machineTypeCode: "loại máy", required: "mức bắt buộc", safetyCritical: "yêu cầu an toàn", protocolCodes: "giao thức", deviceModelCodes: "mẫu thiết bị", capabilities: "chức năng", laneDirection: "hướng làn", role: "vai trò", platformModelCode: "mô hình rửa" };

function useRefresh(locationId?: string) {
  const client = useQueryClient();
  return () => {
    if (locationId) void client.invalidateQueries({ queryKey: getGetStationResourcesQueryKey(locationId) });
    for (const queryKey of [getListInstallationStationsQueryKey(), getListResourceChangeRequestsQueryKey(), getListLocationsQueryKey(), getGetSiteDevelopmentPipelineQueryKey()]) void client.invalidateQueries({ queryKey });
  };
}

function DiffList({ diff }: { diff: ResourceDiffItem[] }) {
  return <ul className="divide-y divide-[#edf1ef] rounded-lg border border-[#e2eae7]">{diff.map((row) => <li key={`${row.change}:${row.itemKey}`} className="flex flex-wrap items-baseline gap-x-3 px-3 py-2 text-xs">
    <span className={`w-10 font-semibold ${row.change === "added" ? "text-[#2b7a57]" : row.change === "removed" ? "text-[#a44e3d]" : "text-[#876a1f]"}`}>{changeNames[row.change]}</span>
    <span className="font-medium text-[#2e4648]">{row.name}</span><span className="text-[#82918f]">{kindNames[row.kind]}{row.resourceCode ? `, ${row.resourceCode}` : ""}</span>
    {row.fields.length > 0 && <span className="text-[#71827f]">Đổi {row.fields.map((field) => fieldNames[field] ?? field).join(", ")}</span>}
    {row.inUse && <span className="font-semibold text-[#a44e3d]">{row.inUse}</span>}
  </li>)}</ul>;
}

/** Requests waiting for the platform, and what became of earlier ones. */
function ChangeRequests({ locationId, admin, canWithdraw }: { locationId?: string; admin: boolean; canWithdraw: boolean }) {
  const refresh = useRefresh(locationId);
  const params = locationId ? { locationId } : { status: "submitted" as const };
  const list = useListResourceChangeRequests(params, { query: { queryKey: getListResourceChangeRequestsQueryKey(params) } });
  const decide = useDecideResourceChange();
  const [open, setOpen] = useState<ResourceChangeRequest | null>(null);
  const [note, setNote] = useState("");
  const { notice, setNotice } = useNotice();
  const act = (action: "apply" | "reject" | "cancel") => decide.mutate({ id: open!.id, data: { action, note: note.trim() } }, {
    onSuccess: () => { refresh(); setOpen(null); setNotice({ message: action === "apply" ? "Đã áp dụng thay đổi. Trạm cần nghiệm thu lại." : action === "reject" ? "Đã từ chối yêu cầu." : "Đã rút yêu cầu." }); },
    onError: (error) => setNotice({ message: errorText(error), error: true }),
  });
  if (!list.data?.length && !list.isError) return null;
  return <Panel className="mb-4 overflow-hidden" data-testid="resource-change-requests">
    <h2 className="border-b border-[#e4ece9] px-4 py-3 text-sm font-semibold text-[#2c4547] sm:px-5">{locationId ? "Yêu cầu thay đổi tài nguyên" : "Yêu cầu thay đổi chờ duyệt"}</h2>
    {notice.message && !open && <div className="px-5 pt-3"><Feedback message={notice.message} error={notice.error} /></div>}
    {list.isError ? <QueryState loading={false} error={list.error} onRetry={() => void list.refetch()} /> : <ul className="divide-y divide-[#edf1ef]">{(list.data ?? []).map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs sm:px-5">
      <span><b className="text-[#2e4648]">{row.locationName}</b><span className="ml-2 text-[#607674]">{row.diff.length} thay đổi. {row.reason}</span><span className="ml-2 text-[#8c9c99]">{row.requestedByName}, {time(row.createdAt)}</span></span>
      <span className="flex items-center gap-2"><span className="font-semibold text-[#607674]">{requestNames[row.status]}</span><ActionButton kind="secondary" onClick={() => { setNote(""); setNotice({ message: "" }); setOpen(row); }}>Xem</ActionButton></span>
    </li>)}</ul>}
    {open && <Dialog title={`Thay đổi tại ${open.locationName}`} onClose={() => setOpen(null)}><div className="space-y-4">
      <p className="text-sm text-[#385052]">{open.reason}</p><DiffList diff={open.diff} />
      {open.reviewNote && <p className="text-xs text-[#607674]">Phản hồi của {open.reviewedByName}: {open.reviewNote}</p>}
      {open.status === "submitted" && <>
        {admin && <><p className="text-xs leading-5 text-[#7a5f1c]">Sau khi áp dụng, khoang mới chỉ mở khi nghiệm thu đạt. Trạm đang bán hàng có thể cần duyệt khai trương lại khi số khoang đổi.</p>
          <FormField label="Ghi chú" hint="Bắt buộc khi từ chối."><textarea rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} className={textInputClass()} /></FormField></>}
        {notice.error && <Feedback message={notice.message} error />}
        <div className="flex flex-wrap justify-end gap-2">{canWithdraw && <ActionButton kind="quiet" disabled={decide.isPending} onClick={() => act("cancel")}>Rút yêu cầu</ActionButton>}
          {admin && <><ActionButton kind="secondary" disabled={decide.isPending} onClick={() => act("reject")}>Từ chối</ActionButton><ActionButton disabled={decide.isPending} onClick={() => act("apply")} testId="button-apply-change">Áp dụng</ActionButton></>}</div></>}
    </div></Dialog>}
  </Panel>;
}

/** Same questions as the station wizard, for a draft without resources or for a change. */
function SetupEditor({ data, mode, onClose }: { data: StationResources; mode: "generate" | "change"; onClose: () => void }) {
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });
  const partnerId = locations.data?.find((item) => item.id === data.locationId)?.partnerId ?? undefined;
  const options = useSetupOptions(partnerId);
  const refresh = useRefresh(data.locationId);
  const [setup, setSetup] = useState<StationSetupInput>(data.setup ?? emptySetup);
  const [requestKey] = useState(() => crypto.randomUUID());
  const [reason, setReason] = useState("");
  const { notice, setNotice } = useNotice();
  const { plan, error } = useStationPlan({ setup, locationId: data.locationId }, mode === "generate");
  const compare = usePreviewStationResourceChange(), request = useRequestStationResourceChange(), generate = useGenerateStationResources();
  const change = (next: StationSetupInput) => { setSetup(next); compare.reset(); };
  const failed = (problem: unknown) => setNotice({ message: errorText(problem), error: true });
  const submit = (event: FormEvent) => {
    event.preventDefault(); setNotice({ message: "" });
    if (mode === "generate") { generate.mutate({ locationId: data.locationId, data: { requestKey, setup } }, { onSuccess: () => { refresh(); onClose(); }, onError: failed }); return; }
    if (!compare.data) { compare.mutate({ locationId: data.locationId, data: setup }, { onError: failed }); return; }
    if (reason.trim().length < 3) { setNotice({ message: "Nhập lý do thay đổi.", error: true }); return; }
    request.mutate({ locationId: data.locationId, data: { setup, reason: reason.trim() } }, { onSuccess: () => { refresh(); onClose(); }, onError: failed });
  };
  const blocked = mode === "generate" ? !plan || plan.problems.length > 0 : Boolean(compare.data && (compare.data.problems.length || !compare.data.diff.length));
  return <Dialog size="wide" title={mode === "generate" ? "Sinh tài nguyên cho trạm" : "Yêu cầu thay đổi tài nguyên"} onClose={onClose}>
    {options.isLoading || options.isError || locations.isLoading ? <QueryState loading={options.isLoading || locations.isLoading} error={options.error} onRetry={() => void options.refetch()} />
      : !partnerId ? <p className="text-sm text-[#607674]">Gán đối tác cho trạm trước khi chọn mô hình rửa.</p>
      : <form noValidate onSubmit={submit} className="space-y-5">
        {[["Loại xe", VehicleStep], ["Mô hình vận hành", OperatingModelStep], ["Mô hình rửa", ModelStep]].map(([title, Step]) => { const Part = Step as typeof VehicleStep; return <section key={title as string}><h3 className="mb-2 text-xs font-semibold text-[#385052]">{title as string}</h3><Part setup={setup} options={options.data} onChange={change} /></section>; })}
        <section><h3 className="mb-2 text-xs font-semibold text-[#385052]">Số lượng</h3><QuantityStep setup={setup} options={options.data} adjustable={(mode === "generate" ? plan?.adjustable : compare.data?.adjustable) ?? setup.deviceQuantities.map((row) => ({ ...row, name: data.items.find((item) => item.itemKey.startsWith(`${row.requirementKey}/`))?.name.split(" · ")[0] ?? row.requirementKey, deviceTypeCode: "", required: false, perUnit: !row.requirementKey.startsWith("STATION/") }))} onChange={change} /></section>
        {mode === "generate" && <><PlanProblems problems={plan?.problems ?? []} /><PlanPreview plan={plan} error={error} /></>}
        {compare.data && <><PlanProblems problems={compare.data.problems} />{compare.data.diff.length ? <section><h3 className="mb-2 text-xs font-semibold text-[#385052]">So với hiện tại</h3><DiffList diff={compare.data.diff} /></section> : <p className="text-sm text-[#607674]">Số lượng mới giống tài nguyên hiện tại.</p>}
          {!blocked && <FormField label="Lý do thay đổi"><textarea rows={2} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} className={textInputClass()} data-testid="input-change-reason" /></FormField>}</>}
        {notice.message && <Feedback message={notice.message} error={notice.error} />}
        <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={blocked || compare.isPending || request.isPending || generate.isPending} testId="button-submit-setup">{mode === "generate" ? "Sinh tài nguyên" : compare.data ? "Gửi yêu cầu" : "So sánh với hiện tại"}</ActionButton></div>
      </form>}
  </Dialog>;
}

/** A label scanned with a hand-held reader may hold only the serial number, or JSON with the model as well. */
export function readDeviceLabel(text: string): { serial: string; model?: string } {
  try {
    const value = JSON.parse(text) as { serial?: unknown; serialNumber?: unknown; model?: unknown };
    const serial = value.serial ?? value.serialNumber;
    if (typeof serial === "string") return { serial: serial.trim(), ...(typeof value.model === "string" ? { model: value.model.trim().toUpperCase() } : {}) };
  } catch { /* plain serial number */ }
  return { serial: text.trim() };
}

function PairDialog({ item, data, onClose }: { item: StationResourceItem; data: StationResources; onClose: () => void }) {
  const catalog = useGetInstallationCatalog({ query: { queryKey: getGetInstallationCatalogQueryKey() } });
  const pair = usePairStationDevice();
  const refresh = useRefresh(data.locationId);
  const { notice, setNotice } = useNotice();
  const held = item.device;
  const [form, setForm] = useState({ serial: held?.serialNumber ?? "", model: held?.deviceModelCode ?? "", protocol: held?.protocolCode ?? "", host: held?.host ?? "", port: held?.port ? String(held.port) : "", path: held?.path ?? "", username: held?.username ?? "", password: "" });
  const [capabilities, setCapabilities] = useState<string[]>(held?.capabilities ?? []);
  const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));
  const models = (catalog.data?.deviceModels ?? []).filter((row) => row.typeCode === item.deviceTypeCode && (!item.deviceModelCodes.length || item.deviceModelCodes.includes(row.code)));
  const model = models.find((row) => row.code === form.model);
  const protocols = (catalog.data?.protocols ?? []).filter((row) => (!item.protocolCodes.length || item.protocolCodes.includes(row.code)) && (!model?.protocolCodes.length || model.protocolCodes.includes(row.code)));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.serial.trim() || !form.model || !form.protocol) { setNotice({ message: "Nhập số serial, chọn mẫu thiết bị và giao thức.", error: true }); return; }
    const same = held && form.serial.trim() === held.serialNumber;
    pair.mutate({ itemId: item.id, data: {
      ...(same ? { deviceId: held.id } : { serialNumber: form.serial.trim() }), deviceModelCode: form.model,
      connection: { protocolCode: form.protocol, host: form.host, port: form.port ? Number(form.port) : null, path: form.path, username: form.username, capabilities, ...(form.password ? { password: form.password } : {}) },
    } }, { onSuccess: () => { refresh(); onClose(); }, onError: (error) => setNotice({ message: errorText(error), error: true }) });
  };
  return <Dialog title={held ? "Sửa kết nối thiết bị" : "Ghép thiết bị"} onClose={onClose}>{catalog.isLoading || catalog.isError ? <QueryState loading={catalog.isLoading} error={catalog.error} onRetry={() => void catalog.refetch()} /> : <form noValidate onSubmit={submit} className="space-y-4">
    <p className="text-sm font-semibold text-[#2e4648]">{item.name}<span className="ml-2 font-mono text-[10px] font-normal text-[#82918f]">{item.resourceCode}</span></p>
    <FormField label="Số serial" hint="Quét mã QR hoặc mã vạch bằng đầu đọc, hoặc gõ tay."><input autoFocus value={form.serial} maxLength={400} onChange={(event) => patch({ serial: event.target.value })} onBlur={() => { const label = readDeviceLabel(form.serial); patch({ serial: label.serial, ...(label.model && models.some((row) => row.code === label.model) ? { model: label.model } : {}) }); }} className={`${textInputClass()} font-mono`} data-testid="input-device-serial" /></FormField>
    <FormField label="Mẫu thiết bị" hint={models.length ? undefined : "Danh mục chưa có mẫu cho loại thiết bị này. Quản trị viên nền tảng thêm mẫu ở Danh mục thiết bị."}><select value={form.model} onChange={(event) => patch({ model: event.target.value, protocol: "" })} className={textInputClass()} data-testid="select-device-model"><option value="">Chọn mẫu</option>{models.map((row) => <option key={row.code} value={row.code}>{row.manufacturer} {row.name}</option>)}</select></FormField>
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Giao thức"><select value={form.protocol} onChange={(event) => patch({ protocol: event.target.value })} className={textInputClass()} data-testid="select-device-protocol"><option value="">Chọn giao thức</option>{protocols.map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}</select></FormField>
      <FormField label="Địa chỉ trong mạng trạm"><input value={form.host} maxLength={200} onChange={(event) => patch({ host: event.target.value })} placeholder="192.168.1.20" className={textInputClass()} /></FormField>
      <FormField label="Cổng"><input type="number" min={1} max={65535} value={form.port} onChange={(event) => patch({ port: event.target.value })} className={textInputClass()} /></FormField>
      <FormField label="Đường dẫn"><input value={form.path} maxLength={300} onChange={(event) => patch({ path: event.target.value })} placeholder="/stream1" className={textInputClass()} /></FormField>
      <FormField label="Tên đăng nhập"><input value={form.username} autoComplete="off" maxLength={120} onChange={(event) => patch({ username: event.target.value })} className={textInputClass()} /></FormField>
      <FormField label="Mật khẩu" hint={!data.secretsEnabled ? "Máy chủ chưa bật lưu mật khẩu thiết bị." : held?.hasSecret ? "Đã lưu. Để trống để giữ nguyên." : "Được mã hóa và không hiện lại."}><input type="password" autoComplete="new-password" disabled={!data.secretsEnabled} value={form.password} maxLength={200} onChange={(event) => patch({ password: event.target.value })} className={textInputClass()} /></FormField>
    </div>
    {item.capabilities.length > 0 && <fieldset><legend className="mb-1 text-[11px] font-semibold text-[#385052]">Chức năng bắt buộc, đánh dấu khi thiết bị có</legend>{item.capabilities.map((capability) => <label key={capability} className="mr-4 inline-flex items-center gap-1.5 text-xs text-[#385052]"><input type="checkbox" checked={capabilities.includes(capability)} onChange={(event) => setCapabilities((current) => event.target.checked ? [...current, capability] : current.filter((value) => value !== capability))} />{capability}</label>)}</fieldset>}
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={pair.isPending} testId="button-submit-pair"><SubmitLabel pending={pair.isPending}>{held ? "Lưu" : "Ghép"}</SubmitLabel></ActionButton></div>
  </form>}</Dialog>;
}

function MachineDialog({ item, locationId, onClose }: { item: StationResourceItem; locationId: string; onClose: () => void }) {
  const catalog = useGetInstallationCatalog({ query: { queryKey: getGetInstallationCatalogQueryKey() } });
  const update = useUpdateStationMachine();
  const refresh = useRefresh(locationId);
  const { notice, setNotice } = useNotice();
  const [serial, setSerial] = useState(item.machine?.serialNumber ?? ""), [model, setModel] = useState(item.machine?.machineModelCode ?? "");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (serial.trim().length < 2) { setNotice({ message: "Nhập số serial của máy.", error: true }); return; }
    update.mutate({ itemId: item.id, data: { serialNumber: serial.trim(), machineModelCode: model || null } }, { onSuccess: () => { refresh(); onClose(); }, onError: (error) => setNotice({ message: errorText(error), error: true }) });
  };
  return <Dialog title="Thông tin máy rửa" onClose={onClose}><form noValidate onSubmit={submit} className="space-y-4">
    <p className="text-sm font-semibold text-[#2e4648]">{item.name}</p>
    <FormField label="Số serial"><input autoFocus value={serial} maxLength={120} onChange={(event) => setSerial(event.target.value)} className={`${textInputClass()} font-mono`} data-testid="input-machine-serial" /></FormField>
    <FormField label="Mẫu máy" hint="Không bắt buộc."><select value={model} onChange={(event) => setModel(event.target.value)} className={textInputClass()}><option value="">Chưa chọn</option>{(catalog.data?.machineModels ?? []).filter((row) => !item.machineTypeCode || row.typeCode === item.machineTypeCode).map((row) => <option key={row.code} value={row.code}>{row.manufacturer} {row.name}</option>)}</select></FormField>
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending}><SubmitLabel pending={update.isPending}>Lưu</SubmitLabel></ActionButton></div>
  </form></Dialog>;
}

function DeviceRow({ item, data, onPair, onUnpair, onMachine }: { item: StationResourceItem; data: StationResources; onPair: () => void; onUnpair: () => void; onMachine: () => void }) {
  const test = useTestStationDevice();
  const refresh = useRefresh(data.locationId);
  const [problem, setProblem] = useState("");
  const run = (simulate: boolean) => { setProblem(""); test.mutate({ itemId: item.id, data: { simulate } }, { onSuccess: refresh, onError: (error) => setProblem(errorText(error)) }); };
  const { device, machine, realTest, simulatedTest } = item;
  const passed = item.kind === "machine" ? Boolean(machine?.serialNumber) : Boolean(realTest?.passed && device?.status !== "offline" && device?.status !== "error" && (!item.safetyCritical || realTest.safetyOk));
  const started = item.kind === "machine" ? false : Boolean(device);
  return <li className="px-4 py-3 text-xs sm:px-5" data-testid={`resource-${item.resourceCode}`}><div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
    <div className="flex min-w-0 gap-2.5">{passed ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2f8a60]" aria-label="Đạt" /> : started ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#c39b3c]" aria-label="Chưa đạt" /> : <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-[#9aaba6]" aria-label="Chưa lắp" />}
      <div className="min-w-0"><p className="font-semibold text-[#2e4648]">{item.name.split(" · ")[0]}{!item.required && <span className="ml-1.5 font-normal text-[#82918f]">tùy chọn</span>}{item.safetyCritical && <span className="ml-1.5 font-normal text-[#a44e3d]">an toàn</span>}</p>
        <p className="mt-0.5 font-mono text-[10px] text-[#82918f]">{item.resourceCode}</p>
        {device && <p className="mt-1 text-[#607674]">{device.manufacturer} {device.model}, serial {device.serialNumber}{device.host && `, ${device.host}${device.port ? `:${device.port}` : ""}`}</p>}
        {machine && <p className="mt-1 text-[#607674]">{machine.serialNumber ? `Serial ${machine.serialNumber}` : "Chưa ghi số serial"}</p>}
        {realTest && <p className={`mt-1 ${realTest.passed ? "text-[#2b7a57]" : "text-[#a44e3d]"}`}>{realTest.message || (realTest.passed ? "Kết nối đạt" : "Kết nối không đạt")}{realTest.latencyMs != null && `, ${realTest.latencyMs} ms`}{item.safetyCritical && realTest.passed && !realTest.safetyOk && ". Chưa báo trạng thái an toàn"} ({time(realTest.createdAt)})</p>}
        {simulatedTest && <p className="mt-1 flex items-center gap-1 text-[#7a5a9a]"><FlaskConical className="h-3 w-3" />Mô phỏng: {simulatedTest.passed ? "đạt" : "không đạt"}, không tính khi nghiệm thu</p>}
        {problem && <p className="mt-1 text-[#a44e3d]" role="alert">{problem}</p>}</div></div>
    {data.canInstall && <div className="flex flex-wrap gap-1.5">{item.kind === "machine" ? <ActionButton kind="secondary" onClick={onMachine} testId={`button-machine-${item.resourceCode}`}>Ghi serial</ActionButton> : <>
      {device && <ActionButton kind="secondary" disabled={test.isPending} onClick={() => run(false)} testId={`button-test-${item.resourceCode}`}><RefreshCw className={`h-3.5 w-3.5 ${test.isPending ? "animate-spin" : ""}`} />Kiểm tra</ActionButton>}
      {device && data.simulatorEnabled && <ActionButton kind="quiet" disabled={test.isPending} onClick={() => run(true)}>Mô phỏng</ActionButton>}
      <ActionButton kind={device ? "quiet" : "secondary"} onClick={onPair} testId={`button-pair-${item.resourceCode}`}><Plug className="h-3.5 w-3.5" />{device ? "Sửa" : "Ghép thiết bị"}</ActionButton>
      {device && <ActionButton kind="quiet" onClick={onUnpair}>Gỡ</ActionButton>}</>}</div>}
  </div></li>;
}

function UnpairDialog({ item, locationId, onClose }: { item: StationResourceItem; locationId: string; onClose: () => void }) {
  const unpair = useUnpairStationDevice();
  const refresh = useRefresh(locationId);
  const [reason, setReason] = useState("");
  const { notice, setNotice } = useNotice();
  const submit = (event: FormEvent) => { event.preventDefault(); if (reason.trim().length < 3) { setNotice({ message: "Nhập lý do gỡ.", error: true }); return; } unpair.mutate({ itemId: item.id, data: { reason: reason.trim() } }, { onSuccess: () => { refresh(); onClose(); }, onError: (error) => setNotice({ message: errorText(error), error: true }) }); };
  return <Dialog title="Gỡ thiết bị" onClose={onClose}><form noValidate onSubmit={submit} className="space-y-4">
    <p className="text-sm text-[#385052]">{item.name}, serial {item.device?.serialNumber}. Lịch sử lắp đặt vẫn được giữ.{item.required && " Trạm sẵn sàng kích hoạt sẽ quay về Đang lắp đặt."}</p>
    <FormField label="Lý do"><input autoFocus value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} className={textInputClass()} /></FormField>
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={unpair.isPending}>Gỡ thiết bị</ActionButton></div>
  </form></Dialog>;
}

function ValidationPanel({ data }: { data: StationResources }) {
  const validate = useValidateStationResources();
  const refresh = useRefresh(data.locationId);
  const { notice, setNotice } = useNotice();
  const result: StationValidation | null = data.validation;
  return <Panel className="mb-4 overflow-hidden" data-testid="station-validation">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4ece9] px-4 py-3 sm:px-5"><div><h2 className="text-sm font-semibold text-[#2c4547]">Nghiệm thu lắp đặt</h2><p className="mt-0.5 text-xs text-[#71827f]">{result ? `${result.passed ? "Đạt" : "Chưa đạt"}, lần chạy ${time(result.createdAt)}` : "Chưa chạy lần nào"}</p></div>
      {data.canInstall && <ActionButton disabled={validate.isPending} testId="button-validate" onClick={() => validate.mutate({ locationId: data.locationId }, { onSuccess: (answer) => { refresh(); setNotice({ message: answer.passed ? "Nghiệm thu đạt." : "Chưa đạt, xem các mục bên dưới.", error: !answer.passed }); }, onError: (error) => setNotice({ message: errorText(error), error: true }) })}>Chạy nghiệm thu</ActionButton>}</div>
    {notice.message && <div className="px-5 pt-3"><Feedback message={notice.message} error={notice.error} /></div>}
    {result && <ul className="grid gap-x-6 gap-y-2.5 px-4 py-4 text-xs sm:px-5 lg:grid-cols-2">{result.checks.map((row) => <li key={row.code} className="flex gap-2">{row.passed ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2f8a60]" /> : <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${row.mandatory ? "text-[#c96b58]" : "text-[#c39b3c]"}`} />}<span><b className="text-[#2e4648]">{row.title}</b><span className="mt-0.5 block text-[#607674]">{row.detail}</span></span></li>)}</ul>}
    {data.status === "ready" && <p className="border-t border-[#edf1ef] px-4 py-3 text-xs text-[#385052] sm:px-5">Lắp đặt đã xong. Bước tiếp theo là <Link href={`/location-setup?locationId=${data.locationId}`} className="font-semibold text-[#176c70] hover:underline">hoàn tất cài đặt và gửi duyệt khai trương</Link>.</p>}
  </Panel>;
}

export function StationResourcesPage() {
  const { id = "" } = useParams<{ id: string }>();
  const { auth } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const query = useGetStationResources(id, { query: { queryKey: getGetStationResourcesQueryKey(id), refetchInterval: 30_000 } });
  const [pairing, setPairing] = useState<StationResourceItem | null>(null), [unpairing, setUnpairing] = useState<StationResourceItem | null>(null), [machine, setMachine] = useState<StationResourceItem | null>(null);
  const [editor, setEditor] = useState<"generate" | "change" | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const data = query.data;
  if (!data) return <Module><PageHeading eyebrow="Phát triển trạm" title="Tài nguyên trạm" description="" /><Panel><QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} /></Panel></Module>;
  const active = data.items.filter((item) => item.status === "active"), removed = data.items.filter((item) => item.status === "removed");
  const below = (parent: string): StationResourceItem[] => active.filter((item) => item.parentId === parent).flatMap((item) => [item, ...below(item.id)]);
  const groups = [
    ...active.filter((item) => item.kind === "bay").map((item) => ({ item, rows: below(item.id) })), ...active.filter((item) => item.kind === "lane").map((item) => ({ item, rows: below(item.id) })),
    { item: null, rows: active.filter((item) => item.kind === "device" && !item.parentId) },
  ].filter((group) => group.item || group.rows.length);
  return <Module>
    <PageHeading eyebrow="Tài nguyên và lắp đặt" title={data.locationName} description={data.version ? `${operatingModelName(data.setup?.operatingModel)}, cấu hình lần ${data.version}. Ghép thiết bị, kiểm tra kết nối rồi chạy nghiệm thu.` : "Trạm chưa có tài nguyên sinh tự động."} action={<><StatusTag value={data.status} />
      {data.version && data.canRequestChange && !data.openChange && data.status !== "closed" && <ActionButton kind="secondary" onClick={() => setEditor("change")} testId="button-request-change">Yêu cầu thay đổi</ActionButton>}</>} />
    {!data.version ? <Panel className="p-6 text-sm text-[#526c6b]">{admin && data.status === "unassigned" ? <><p className="mb-4">Chọn loại xe, mô hình rửa và số lượng để hệ thống tạo khoang, làn, máy và danh sách thiết bị.</p><ActionButton onClick={() => setEditor("generate")} testId="button-generate-resources">Sinh tài nguyên</ActionButton></> : <p>Khoang và thiết bị của trạm này được khai báo tay tại <Link href={`/location-setup?locationId=${data.locationId}`} className="font-semibold text-[#176c70] hover:underline">Cài đặt trạm</Link>.</p>}</Panel>
      : <><ChangeRequests locationId={data.locationId} admin={admin} canWithdraw={data.canRequestChange} /><ValidationPanel data={data} />
        <div className="grid gap-4 xl:grid-cols-2">{groups.map(({ item, rows }) => <Panel key={item?.id ?? "shared"} className="self-start overflow-hidden"><h2 className="flex flex-wrap justify-between gap-2 border-b border-[#e4ece9] px-4 py-3 text-sm font-semibold text-[#2c4547] sm:px-5">{item?.name ?? "Dùng chung toàn trạm"}{item && <span className="font-mono text-[10px] font-normal text-[#82918f]">{item.resourceCode}</span>}</h2>
          {rows.length ? <ul className="divide-y divide-[#edf1ef]">{rows.map((row) => <DeviceRow key={row.id} item={row} data={data} onPair={() => setPairing(row)} onUnpair={() => setUnpairing(row)} onMachine={() => setMachine(row)} />)}</ul> : <p className="px-5 py-3 text-xs text-[#82918f]">Không cần thiết bị riêng.</p>}</Panel>)}</div>
        {removed.length > 0 && <div className="mt-4"><button type="button" onClick={() => setShowRemoved(!showRemoved)} aria-expanded={showRemoved} className="text-xs font-semibold text-[#477b77] hover:underline">{showRemoved ? "Ẩn" : "Xem"} {removed.length} tài nguyên đã bỏ</button>{showRemoved && <ul className="mt-2 space-y-1 text-xs text-[#82918f]">{removed.map((item) => <li key={item.id}>{item.resourceCode}, {item.name}</li>)}</ul>}</div>}</>}
    {pairing && <PairDialog item={pairing} data={data} onClose={() => setPairing(null)} />}
    {unpairing && <UnpairDialog item={unpairing} locationId={data.locationId} onClose={() => setUnpairing(null)} />}
    {machine && <MachineDialog item={machine} locationId={data.locationId} onClose={() => setMachine(null)} />}
    {editor && <SetupEditor data={data} mode={editor} onClose={() => setEditor(null)} />}
  </Module>;
}

export function StationResourcesListPage() {
  const { auth } = usePortalAuth();
  const list = useListInstallationStations({ query: { queryKey: getListInstallationStationsQueryKey() } });
  const admin = isSuperAdmin(auth);
  const waiting = (usePipeline().data?.projects ?? []).filter((row) => row.stage === "resources");
  return <Module>
    <PageHeading eyebrow="Phát triển trạm" title="Tài nguyên và lắp đặt" description="Các trạm có tài nguyên sinh tự động và tiến độ lắp thiết bị." action={admin ? <Link href="/stations/new" className="inline-flex min-h-9 items-center rounded-lg bg-[#176c70] px-3.5 text-xs font-semibold text-white hover:bg-[#105b60]">Thêm trạm</Link> : undefined} />
    <ChangeRequests admin={isSuperAdmin(auth)} canWithdraw={false} />
    {waiting.length > 0 && <Panel className="mb-4 overflow-hidden" data-testid="stations-without-resources"><h2 className="border-b border-[#e4ece9] px-4 py-3 text-sm font-semibold text-[#2c4547] sm:px-5">Chưa sinh tài nguyên</h2>
      <ul className="divide-y divide-[#edf1ef]">{waiting.map((row) => <li key={row.locationId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"><span><b className="text-sm text-[#2e4648]">{row.name}</b><span className="ml-2 text-xs text-[#71827f]">{row.partnerName}</span></span>{admin ? <Link href={`/station-resources/${row.locationId}`} className="text-xs font-semibold text-[#176c70] hover:underline">Sinh tài nguyên</Link> : <span className="text-xs text-[#71827f]">Chờ nền tảng sinh tài nguyên</span>}</li>)}</ul></Panel>}
    <Panel className="overflow-hidden">{list.isLoading || list.isError || !list.data?.length ? <QueryState loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} empty emptyTitle="Chưa có trạm nào được sinh tài nguyên" />
      : <ul className="divide-y divide-[#edf1ef]">{list.data.map((row) => <li key={row.locationId}><Link href={`/station-resources/${row.locationId}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[#f7fbf8] sm:px-5" data-testid={`installation-station-${row.locationCode}`}>
        <span><b className="text-sm text-[#2e4648]">{row.locationName}</b><span className="ml-2 font-mono text-[10px] text-[#82918f]">{row.locationCode}</span></span>
        <span className="flex flex-wrap items-center gap-4 text-xs text-[#607674]"><span>Đã ghép {row.paired}/{row.required} thiết bị bắt buộc, {row.connected} đang kết nối</span><StatusTag value={row.status} /></span></Link></li>)}</ul>}</Panel>
  </Module>;
}
