import { useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleAlert, CircleDashed, FlaskConical } from "lucide-react";
import {
  getGetInstallationCatalogQueryKey, getGetStationResourcesQueryKey, getListInstallationStationsQueryKey,
  useGetInstallationCatalog, useGetStationResources, useListInstallationStations, usePairStationDevice, useTestStationDevice, useUnpairStationDevice, useUpdateStationMachine, useValidateStationResources,
  type InstallationCatalog, type StationResourceItem, type StationResources,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

const field = "mt-1 h-11 w-full rounded-md border border-[#365257] bg-[#0e1a1e] px-3 text-sm text-[#edf7f5] disabled:opacity-50";
const secondary = "h-10 border border-[#365257] bg-transparent text-[#bdd1cd] hover:bg-white/5";
const problemText = (error: unknown) => {
  const data = (error as { data?: { error?: string; message?: string } } | null)?.data;
  return data?.message ?? data?.error ?? (error instanceof Error ? error.message : "Không thực hiện được. Hãy thử lại.");
};
const timeText = (value: string) => new Date(value).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });

/** A hand-held reader types the label; it holds the serial number, or JSON with the model as well. */
function readLabel(text: string): { serial: string; model?: string } {
  try {
    const value = JSON.parse(text) as { serial?: unknown; serialNumber?: unknown; model?: unknown };
    const serial = value.serial ?? value.serialNumber;
    if (typeof serial === "string") return { serial: serial.trim(), ...(typeof value.model === "string" ? { model: value.model.trim().toUpperCase() } : {}) };
  } catch { /* plain serial number */ }
  return { serial: text.trim() };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs font-semibold text-[#9bb4b0]">{label}{children}</label>;
}

function PairForm({ item, data, catalog, onDone }: { item: StationResourceItem; data: StationResources; catalog: InstallationCatalog; onDone: (saved: boolean) => void }) {
  const pair = usePairStationDevice();
  const held = item.device;
  const [form, setForm] = useState({ serial: held?.serialNumber ?? "", model: held?.deviceModelCode ?? "", protocol: held?.protocolCode ?? "", host: held?.host ?? "", port: held?.port ? String(held.port) : "", path: held?.path ?? "", username: held?.username ?? "", password: "" });
  const [capabilities, setCapabilities] = useState<string[]>(held?.capabilities ?? []);
  const [problem, setProblem] = useState("");
  const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));
  const models = catalog.deviceModels.filter((row) => row.typeCode === item.deviceTypeCode && (!item.deviceModelCodes.length || item.deviceModelCodes.includes(row.code)));
  const model = models.find((row) => row.code === form.model);
  const protocols = catalog.protocols.filter((row) => (!item.protocolCodes.length || item.protocolCodes.includes(row.code)) && (!model?.protocolCodes.length || model.protocolCodes.includes(row.code)));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.serial.trim() || !form.model || !form.protocol) { setProblem("Nhập số serial, chọn mẫu thiết bị và giao thức."); return; }
    pair.mutate({ itemId: item.id, data: {
      ...(held && form.serial.trim() === held.serialNumber ? { deviceId: held.id } : { serialNumber: form.serial.trim() }), deviceModelCode: form.model,
      connection: { protocolCode: form.protocol, host: form.host, port: form.port ? Number(form.port) : null, path: form.path, username: form.username, capabilities, ...(form.password ? { password: form.password } : {}) },
    } }, { onSuccess: () => onDone(true), onError: (error) => setProblem(problemText(error)) });
  };
  return <form noValidate onSubmit={submit} className="mt-3 space-y-3 rounded-xl border border-[#294449] bg-[#0d171a] p-3">
    <Field label="Số serial, quét hoặc gõ tay"><input autoFocus value={form.serial} maxLength={400} onChange={(event) => patch({ serial: event.target.value })} onBlur={() => { const label = readLabel(form.serial); patch({ serial: label.serial, ...(label.model && models.some((row) => row.code === label.model) ? { model: label.model } : {}) }); }} className={`${field} font-mono`} data-testid="input-device-serial" /></Field>
    <Field label="Mẫu thiết bị"><select value={form.model} onChange={(event) => patch({ model: event.target.value, protocol: "" })} className={field} data-testid="select-device-model"><option value="">Chọn mẫu</option>{models.map((row) => <option key={row.code} value={row.code}>{row.manufacturer} {row.name}</option>)}</select></Field>
    {!models.length && <p className="text-xs text-[#ddc982]">Danh mục chưa có mẫu cho loại thiết bị này. Báo quản trị viên nền tảng thêm mẫu.</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Giao thức"><select value={form.protocol} onChange={(event) => patch({ protocol: event.target.value })} className={field} data-testid="select-device-protocol"><option value="">Chọn giao thức</option>{protocols.map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}</select></Field>
      <Field label="Địa chỉ trong mạng trạm"><input value={form.host} maxLength={200} inputMode="url" onChange={(event) => patch({ host: event.target.value })} placeholder="192.168.1.20" className={field} /></Field>
      <Field label="Cổng"><input type="number" min={1} max={65535} value={form.port} onChange={(event) => patch({ port: event.target.value })} className={field} /></Field>
      <Field label="Đường dẫn"><input value={form.path} maxLength={300} onChange={(event) => patch({ path: event.target.value })} placeholder="/stream1" className={field} /></Field>
      <Field label="Tên đăng nhập"><input value={form.username} autoComplete="off" maxLength={120} onChange={(event) => patch({ username: event.target.value })} className={field} /></Field>
      <Field label={held?.hasSecret ? "Mật khẩu, để trống để giữ nguyên" : "Mật khẩu"}><input type="password" autoComplete="new-password" disabled={!data.secretsEnabled} placeholder={data.secretsEnabled ? "" : "Máy chủ chưa bật lưu mật khẩu"} value={form.password} maxLength={200} onChange={(event) => patch({ password: event.target.value })} className={field} /></Field>
    </div>
    {item.capabilities.length > 0 && <fieldset><legend className="text-xs font-semibold text-[#9bb4b0]">Chức năng bắt buộc, đánh dấu khi thiết bị có</legend>{item.capabilities.map((capability) => <label key={capability} className="mr-4 mt-2 inline-flex items-center gap-2 text-sm text-[#bdd1cd]"><input type="checkbox" checked={capabilities.includes(capability)} onChange={(event) => setCapabilities((current) => event.target.checked ? [...current, capability] : current.filter((value) => value !== capability))} />{capability}</label>)}</fieldset>}
    {problem && <p role="alert" className="text-xs text-[#ffd0c4]">{problem}</p>}
    <div className="flex gap-2"><Button type="submit" disabled={pair.isPending} className="h-10" data-testid="button-submit-pair">{held ? "Lưu" : "Ghép thiết bị"}</Button><Button type="button" className={secondary} onClick={() => onDone(false)}>Hủy</Button></div>
  </form>;
}

/** One text answer: the serial of a machine, or why a device is taken off. */
function TextForm({ label, initial, pending, problem, submitLabel, minimum, onSubmit, onCancel }: { label: string; initial: string; pending: boolean; problem: string; submitLabel: string; minimum: number; onSubmit: (value: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  return <form className="mt-3 space-y-3 rounded-xl border border-[#294449] bg-[#0d171a] p-3" onSubmit={(event) => { event.preventDefault(); onSubmit(value.trim()); }}>
    <Field label={label}><input autoFocus value={value} maxLength={120} onChange={(event) => setValue(event.target.value)} className={field} /></Field>
    {problem && <p role="alert" className="text-xs text-[#ffd0c4]">{problem}</p>}
    <div className="flex gap-2"><Button type="submit" className="h-10" disabled={pending || value.trim().length < minimum}>{submitLabel}</Button><Button type="button" className={secondary} onClick={onCancel}>Hủy</Button></div>
  </form>;
}

function InstallationItem({ item, data, catalog, onChanged }: { item: StationResourceItem; data: StationResources; catalog?: InstallationCatalog; onChanged: () => void }) {
  const [open, setOpen] = useState<"pair" | "unpair" | "machine" | null>(null);
  const [problem, setProblem] = useState("");
  const test = useTestStationDevice(), unpair = useUnpairStationDevice(), machine = useUpdateStationMachine();
  const isMachine = item.kind === "machine";
  const { device, realTest, simulatedTest } = item;
  const passed = isMachine ? Boolean(item.machine?.serialNumber) : Boolean(realTest?.passed && device?.status !== "offline" && device?.status !== "error" && (!item.safetyCritical || realTest.safetyOk));
  const done = () => { setOpen(null); setProblem(""); onChanged(); };
  const callbacks = { onSuccess: done, onError: (error: unknown) => setProblem(problemText(error)) };
  const show = (next: typeof open) => { setProblem(""); setOpen(next); };
  return <li className="py-4" data-testid={`resource-${item.resourceCode}`}>
    <div className="flex gap-3">{passed ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-[#55ddc7]" aria-label="Đạt" /> : device ? <CircleAlert size={18} className="mt-0.5 shrink-0 text-[#e8c98b]" aria-label="Chưa đạt" /> : <CircleDashed size={18} className="mt-0.5 shrink-0 text-[#718a86]" aria-label="Chưa lắp" />}
      <div className="min-w-0 flex-1 text-xs leading-5 text-[#9bb4b0]"><p className="text-sm font-semibold text-[#edf7f5]">{item.name}{!item.required && <span className="ml-2 font-normal text-[#829a96]">tùy chọn</span>}{item.safetyCritical && <span className="ml-2 font-normal text-[#ffb4a2]">an toàn</span>}</p>
        <p className="font-mono text-[11px] text-[#829a96]">{item.resourceCode}</p>
        {device && <p>{device.manufacturer} {device.model}, serial {device.serialNumber}{device.host && `, ${device.host}`}</p>}
        {isMachine && <p>{item.machine?.serialNumber ? `Serial ${item.machine.serialNumber}` : "Chưa ghi số serial"}</p>}
        {realTest && <p className={realTest.passed ? "text-[#9ae0cf]" : "text-[#ffd0c4]"}>{realTest.message || (realTest.passed ? "Kết nối đạt" : "Kết nối không đạt")} ({timeText(realTest.createdAt)})</p>}
        {simulatedTest && <p className="flex items-center gap-1 text-[#cdb4ea]"><FlaskConical size={12} />Mô phỏng {simulatedTest.passed ? "đạt" : "không đạt"}, không tính khi nghiệm thu</p>}
        {problem && !open && <p role="alert" className="text-[#ffd0c4]">{problem}</p>}</div></div>
    {data.canInstall && !open && <div className="mt-3 flex flex-wrap gap-2 pl-[30px]">{isMachine ? <Button type="button" className={secondary} onClick={() => show("machine")}>Ghi serial</Button> : <>
      {device && <Button type="button" className="h-10" disabled={test.isPending} onClick={() => test.mutate({ itemId: item.id, data: {} }, callbacks)} data-testid={`button-test-${item.resourceCode}`}>Kiểm tra</Button>}
      {catalog && <Button type="button" className={device ? secondary : "h-10"} onClick={() => show("pair")} data-testid={`button-pair-${item.resourceCode}`}>{device ? "Sửa" : "Ghép thiết bị"}</Button>}
      {device && <Button type="button" className={secondary} onClick={() => show("unpair")}>Gỡ</Button>}
      {device && data.simulatorEnabled && <Button type="button" className={secondary} disabled={test.isPending} onClick={() => test.mutate({ itemId: item.id, data: { simulate: true } }, callbacks)}>Mô phỏng</Button>}</>}</div>}
    {open === "pair" && catalog && <PairForm item={item} data={data} catalog={catalog} onDone={(saved) => saved ? done() : setOpen(null)} />}
    {open === "unpair" && <TextForm label="Lý do gỡ thiết bị" initial="" minimum={3} submitLabel="Gỡ thiết bị" pending={unpair.isPending} problem={problem} onCancel={() => setOpen(null)} onSubmit={(reason) => unpair.mutate({ itemId: item.id, data: { reason } }, callbacks)} />}
    {open === "machine" && <TextForm label="Số serial của máy rửa" initial={item.machine?.serialNumber ?? ""} minimum={2} submitLabel="Lưu" pending={machine.isPending} problem={problem} onCancel={() => setOpen(null)} onSubmit={(serialNumber) => machine.mutate({ itemId: item.id, data: { serialNumber, machineModelCode: item.machine?.machineModelCode ?? null } }, callbacks)} />}
  </li>;
}

export function StaffInstallationPage() {
  const client = useQueryClient();
  const stations = useListInstallationStations({ query: { queryKey: getListInstallationStationsQueryKey() } });
  const catalog = useGetInstallationCatalog({ query: { queryKey: getGetInstallationCatalogQueryKey() } });
  const [picked, setPicked] = useState("");
  const list = stations.data ?? [];
  const locationId = list.some((row) => row.locationId === picked) ? picked : list[0]?.locationId ?? "";
  const query = useGetStationResources(locationId, { query: { queryKey: getGetStationResourcesQueryKey(locationId), enabled: Boolean(locationId), refetchInterval: 20_000 } });
  const validate = useValidateStationResources();
  const [onlyOpen, setOnlyOpen] = useState(false);
  const data = query.data;
  const refresh = () => { void client.invalidateQueries({ queryKey: getGetStationResourcesQueryKey(locationId) }); void client.invalidateQueries({ queryKey: getListInstallationStationsQueryKey() }); };
  const rows = (data?.items ?? []).filter((item) => item.status === "active" && (item.kind === "device" || item.kind === "machine"));
  const shown = onlyOpen ? rows.filter((item) => item.kind === "machine" ? !item.machine?.serialNumber : !item.realTest?.passed) : rows;
  const failure = stations.error ?? query.error ?? catalog.error;
  const failedChecks = data?.validation?.checks.filter((row) => !row.passed && row.mandatory) ?? [];
  return <main className="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:px-6">
    <header><h1 className="text-2xl font-semibold text-[#edf7f5]">Lắp đặt thiết bị</h1><p className="mt-1 text-sm text-[#9bb4b0]">Ghép thiết bị với vị trí lắp, kiểm tra kết nối rồi chạy nghiệm thu.</p></header>
    {failure && <p role="alert" className="rounded-lg border border-[#693f39] bg-[#2a1d1c] px-3 py-2 text-xs text-[#ffd0c4]">{problemText(failure)}</p>}
    {stations.isLoading ? <p role="status" className="text-sm text-[#9bb4b0]">Đang tải…</p> : !list.length && !failure ? <p className="rounded-xl border border-[#283d41] bg-[#111c20] p-5 text-sm text-[#9bb4b0]">Trạm được giao cho bạn chưa có danh sách lắp đặt.</p> : null}
    {list.length > 0 && <Field label="Trạm"><select value={locationId} onChange={(event) => setPicked(event.target.value)} className={field} data-testid="select-installation-station">{list.map((row) => <option key={row.locationId} value={row.locationId}>{row.locationName}, đã ghép {row.paired}/{row.required}</option>)}</select></Field>}
    {data && <><section className="rounded-2xl border border-[#283d41] bg-[#111c20] p-4" aria-label="Nghiệm thu">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-[#bdd1cd]">{data.validation ? `${data.validation.passed ? "Nghiệm thu đạt" : `Còn ${failedChecks.length} mục chưa đạt`}, lần chạy ${timeText(data.validation.createdAt)}` : "Chưa chạy nghiệm thu"}</p>{data.canInstall && <Button type="button" className="h-10" disabled={validate.isPending} onClick={() => validate.mutate({ locationId }, { onSuccess: refresh })} data-testid="button-validate">Chạy nghiệm thu</Button>}</div>
      {validate.error && <p role="alert" className="mt-2 text-xs text-[#ffd0c4]">{problemText(validate.error)}</p>}
      {failedChecks.length > 0 && <ul className="mt-3 space-y-1.5 text-xs text-[#ddc982]">{failedChecks.map((row) => <li key={row.code}><b>{row.title}.</b> {row.detail}</li>)}</ul>}
    </section>
    <section className="rounded-2xl border border-[#283d41] bg-[#111c20] px-4 pt-4"><label className="flex items-center gap-2 text-sm text-[#bdd1cd]"><input type="checkbox" checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} />Chỉ hiện mục chưa xong</label>
      {shown.length ? <ul className="mt-2 divide-y divide-[#26383b]">{shown.map((item) => <InstallationItem key={item.id} item={item} data={data} catalog={catalog.data} onChanged={refresh} />)}</ul> : <p className="py-4 text-sm text-[#9bb4b0]">Không còn mục nào chưa xong.</p>}</section></>}
  </main>;
}
