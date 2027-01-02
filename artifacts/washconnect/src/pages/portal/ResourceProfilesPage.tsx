import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import {
  getGetPlatformWashModelsQueryKey, getListMasterCatalogItemsQueryKey, getListResourceProfilesQueryKey,
  useCreateResourceProfile, useDecideResourceProfile, useDeleteResourceProfile, useGetPlatformWashModels, useListMasterCatalogItems, useListResourceProfiles, useUpdateResourceProfile,
  type MasterCatalogKey, type ResourceDeviceRequirement, type ResourceProfile, type ResourceProfileInput, type ResourceProfileItem,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

const statusNames = { draft: "Nháp", approved: "Đang dùng", retired: "Bản cũ" };
const kinds: Array<[ResourceProfileItem["kind"], string]> = [["bay", "Khoang rửa"], ["machine", "Máy rửa trong khoang"], ["lane", "Làn xe"], ["station", "Dùng chung toàn trạm"]];
const bayTypes: Array<[string, string]> = [["SELF_SERVICE_BAY", "Tự phục vụ"], ["AUTOMATIC_BAY", "Tự động"], ["MANUAL_BAY", "Nhân viên rửa"], ["DETAILING_BAY", "Chăm sóc chi tiết"]];
const roles: Array<[ResourceDeviceRequirement["role"], string]> = [["controller", "Bộ điều khiển"], ["safety", "An toàn"], ["anpr", "Đọc biển số"], ["overview", "Quan sát"], ["gateway", "Gateway trạm"], ["kiosk", "Kiosk"], ["payment", "Thanh toán"], ["display", "Màn hình"], ["general", "Khác"]];
const nameOf = <T extends string>(list: Array<[T, string]>, code?: string | null) => list.find(([value]) => value === code)?.[1] ?? code ?? "";
const codeText = (value: string) => value.toUpperCase().replace(/[^A-Z0-9_-]/g, "");
const newRequirement = (index: number): ResourceDeviceRequirement => ({ requirementKey: `DEVICE-${index}`, name: "", deviceTypeCode: "", role: "general", quantity: 1, adjustable: false, required: true, safetyCritical: false, protocolCodes: [], deviceModelCodes: [], capabilities: [], notes: "" });
const newItem = (index: number): ResourceProfileItem => ({ itemKey: `BAY-${index}`, kind: "bay", name: "", parentKey: null, vehicleTypeCode: null, bayType: "SELF_SERVICE_BAY", laneDirection: null, machineTypeCode: null, quantity: 1, capacity: 1, requirements: [] });
const inputOf = ({ code, name, scope, platformModelCode, description, items }: ResourceProfile): ResourceProfileInput => ({ code, name, scope: scope as ResourceProfileInput["scope"], platformModelCode, description, items });

function useCatalog(key: MasterCatalogKey) {
  const list = useListMasterCatalogItems(key, { query: { queryKey: getListMasterCatalogItemsQueryKey(key) } });
  return (list.data ?? []).filter((item) => item.status === "active");
}

function ProfileEditor({ profile, onClose, onSaved }: { profile: ResourceProfile | null; onClose: () => void; onSaved: (message: string) => void }) {
  // An approved profile opens as the start of its next version.
  const editing = profile?.status === "draft";
  const [draft, setDraft] = useState<ResourceProfileInput>(() => profile ? inputOf(profile) : { code: "", name: "", scope: "wash_model", platformModelCode: null, description: "", items: [newItem(1)] });
  const models = useGetPlatformWashModels({ query: { queryKey: getGetPlatformWashModelsQueryKey() } });
  const deviceTypes = useCatalog("device-types"), machineTypes = useCatalog("machine-types"), vehicleTypes = useCatalog("vehicle-types"), deviceModels = useCatalog("device-models"), protocols = useCatalog("protocols");
  const create = useCreateResourceProfile(), update = useUpdateResourceProfile();
  const { notice, setNotice } = useNotice();
  const setItem = (index: number, values: Partial<ResourceProfileItem>) => setDraft((current) => ({ ...current, items: current.items.map((item, at) => at === index ? { ...item, ...values } : item) }));
  const setRequirement = (index: number, at: number, values: Partial<ResourceDeviceRequirement>) => setItem(index, { requirements: draft.items[index]!.requirements.map((row, position) => position === at ? { ...row, ...values } : row) });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const missing = !draft.code || draft.name.trim().length < 2 || draft.items.some((item) => item.name.trim().length < 2 || item.requirements.some((row) => !row.deviceTypeCode || row.name.trim().length < 2));
    if (missing || (draft.scope === "wash_model" && !draft.platformModelCode)) { setNotice({ message: "Điền mã, tên, mô hình rửa, tên từng tài nguyên và loại từng thiết bị.", error: true }); return; }
    const callbacks = { onSuccess: () => onSaved("Đã lưu bản nháp. Duyệt bản nháp để áp dụng cho trạm mới."), onError: (error: unknown) => setNotice({ message: errorText(error), error: true }) };
    if (editing) update.mutate({ id: profile!.id, data: draft }, callbacks); else create.mutate({ data: draft }, callbacks);
  };
  const select = (value: string | null | undefined, onChange: (value: string) => void, options: Array<[string, string]>, empty?: string) => <select value={value ?? ""} onChange={(event) => onChange(event.target.value)} className={textInputClass()}>{empty !== undefined && <option value="">{empty}</option>}{options.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>;
  const named = (list: Array<{ code: string; name: string }>): Array<[string, string]> => list.map((item) => [item.code, item.name]);
  return <Dialog size="wide" title={editing ? `Sửa bản nháp ${draft.code}` : profile ? `Phiên bản mới của ${draft.code}` : "Thêm cấu hình tài nguyên"} onClose={onClose}><form noValidate onSubmit={submit} className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Dùng cho">{select(draft.scope, (scope) => setDraft({ ...draft, scope: scope as ResourceProfileInput["scope"], platformModelCode: null }), [["wash_model", "Một mô hình rửa"], ["station", "Hạ tầng chung của trạm"]])}</FormField>
      {draft.scope === "wash_model" && <FormField label="Mô hình rửa"><select disabled={Boolean(profile)} value={draft.platformModelCode ?? ""} onChange={(event) => setDraft({ ...draft, platformModelCode: event.target.value || null, ...(!draft.code ? { code: `RP-${event.target.value}` } : {}) })} className={textInputClass()} data-testid="profile-model"><option value="">Chọn mô hình</option>{(models.data ?? []).filter((item) => item.isSelectable !== false).map((item) => <option key={item.modelCode} value={item.modelCode}>{item.modelName}</option>)}</select></FormField>}
      <FormField label="Mã cấu hình"><input value={draft.code} disabled={Boolean(profile)} maxLength={50} onChange={(event) => setDraft({ ...draft, code: codeText(event.target.value) })} className={`${textInputClass()} font-mono`} /></FormField>
      <FormField label="Tên"><input value={draft.name} maxLength={160} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className={textInputClass()} /></FormField>
    </div>
    <FormField label="Ghi chú"><textarea rows={2} maxLength={1000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className={textInputClass()} /></FormField>
    {draft.items.map((item, index) => <fieldset key={index} className="space-y-3 rounded-xl border border-[#dce7e2] p-3"><legend className="px-1 text-xs font-semibold text-[#385052]">Tài nguyên {index + 1}</legend>
      <div className="grid gap-3 sm:grid-cols-4">
        <FormField label="Loại">{select(item.kind, (kind) => setItem(index, { kind: kind as ResourceProfileItem["kind"], bayType: kind === "bay" ? "SELF_SERVICE_BAY" : null, laneDirection: kind === "lane" ? "both" : null, parentKey: kind === "machine" ? draft.items.find((row) => row.kind === "bay" && row !== item)?.itemKey ?? null : null, machineTypeCode: null, quantity: 1 }), kinds.filter(([kind]) => draft.scope === "station" || kind !== "station"))}</FormField>
        <FormField label="Mã"><input value={item.itemKey} maxLength={40} onChange={(event) => setItem(index, { itemKey: codeText(event.target.value) })} className={`${textInputClass()} font-mono`} /></FormField>
        <FormField label="Tên"><input value={item.name} maxLength={120} onChange={(event) => setItem(index, { name: event.target.value })} className={textInputClass()} /></FormField>
        {item.kind !== "station" && <FormField label="Số lượng mỗi bộ"><input type="number" min={1} max={20} value={item.quantity} onChange={(event) => setItem(index, { quantity: Math.max(1, Number(event.target.value) || 1) })} className={textInputClass()} /></FormField>}
        {item.kind === "bay" && <FormField label="Loại khoang">{select(item.bayType, (bayType) => setItem(index, { bayType }), bayTypes)}</FormField>}
        {(item.kind === "bay" || item.kind === "machine") && <FormField label="Loại xe">{select(item.vehicleTypeCode, (code) => setItem(index, { vehicleTypeCode: code || null }), named(vehicleTypes), "Theo mô hình rửa")}</FormField>}
        {item.kind === "lane" && <FormField label="Hướng">{select(item.laneDirection, (laneDirection) => setItem(index, { laneDirection: laneDirection as ResourceProfileItem["laneDirection"] }), [["entry", "Vào"], ["exit", "Ra"], ["both", "Hai chiều"]])}</FormField>}
        {item.kind === "machine" && <><FormField label="Trong khoang">{select(item.parentKey, (parentKey) => setItem(index, { parentKey }), draft.items.filter((row) => row.kind === "bay").map((row) => [row.itemKey, row.name || row.itemKey]), "Chọn khoang")}</FormField><FormField label="Loại máy">{select(item.machineTypeCode, (code) => setItem(index, { machineTypeCode: code || null }), named(machineTypes), "Bất kỳ")}</FormField></>}
      </div>
      {item.requirements.map((row, at) => <div key={at} className="space-y-2 rounded-lg bg-[#f6faf8] p-3">
        <div className="grid gap-2 sm:grid-cols-[1.4fr_1.2fr_1fr_90px_auto]"><FormField label="Loại thiết bị">{select(row.deviceTypeCode, (code) => setRequirement(index, at, { deviceTypeCode: code, deviceModelCodes: [], ...(!row.name ? { name: deviceTypes.find((type) => type.code === code)?.name ?? "" } : {}), ...(row.requirementKey.startsWith("DEVICE-") && code ? { requirementKey: codeText(`${code}-${at + 1}`).slice(0, 40) } : {}) }), named(deviceTypes), "Chọn loại")}</FormField>
          <FormField label="Tên"><input value={row.name} maxLength={120} onChange={(event) => setRequirement(index, at, { name: event.target.value })} className={textInputClass()} /></FormField>
          <FormField label="Vai trò">{select(row.role, (role) => setRequirement(index, at, { role: role as ResourceDeviceRequirement["role"], ...(role === "safety" ? { safetyCritical: true } : {}) }), roles)}</FormField>
          <FormField label="Số lượng"><input type="number" min={0} max={50} value={row.quantity} onChange={(event) => setRequirement(index, at, { quantity: Math.max(0, Number(event.target.value) || 0) })} className={textInputClass()} /></FormField>
          <button type="button" aria-label={`Xóa ${row.name || "thiết bị"}`} onClick={() => setItem(index, { requirements: item.requirements.filter((_, position) => position !== at) })} className="self-end rounded-lg p-2.5 text-[#a8432f] hover:bg-[#fff3ef]"><Trash2 className="h-4 w-4" /></button></div>
        <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-[#385052]">{([["required", "Bắt buộc để nghiệm thu"], ["adjustable", "Người tạo trạm đổi được số lượng"], ["safetyCritical", "Cần xác nhận an toàn"]] as const).map(([key, label]) => <label key={key} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={row[key]} onChange={(event) => setRequirement(index, at, { [key]: event.target.checked })} />{label}</label>)}</div>
        <details className="text-xs text-[#607674]"><summary className="cursor-pointer font-semibold">Giới hạn tương thích</summary><div className="mt-2 grid gap-3 sm:grid-cols-3">
          {([["protocolCodes", "Giao thức", named(protocols)], ["deviceModelCodes", "Mẫu được dùng", named(deviceModels.filter((model) => (model.attributes as Record<string, unknown> | undefined)?.deviceTypeCode === row.deviceTypeCode))]] as const).map(([key, label, options]) => <fieldset key={key}><legend className="text-[11px] font-semibold text-[#385052]">{label}</legend>{options.length ? options.map(([code, name]) => <label key={code} className="mt-1 flex items-center gap-1.5"><input type="checkbox" checked={row[key].includes(code)} onChange={(event) => setRequirement(index, at, { [key]: event.target.checked ? [...row[key], code] : row[key].filter((value) => value !== code) })} />{name}</label>) : <p>Chưa có lựa chọn.</p>}<p className="mt-1 text-[10px]">Không chọn là nhận tất cả.</p></fieldset>)}
          <FormField label="Chức năng bắt buộc" hint="Mỗi dòng một chức năng."><textarea rows={3} defaultValue={row.capabilities.join("\n")} onBlur={(event) => setRequirement(index, at, { capabilities: event.target.value.split("\n").map((value) => value.trim()).filter(Boolean) })} className={textInputClass()} /></FormField></div></details>
      </div>)}
      <div className="flex justify-between"><ActionButton kind="quiet" onClick={() => setItem(index, { requirements: [...item.requirements, newRequirement(item.requirements.length + 1)] })}><Plus className="h-3.5 w-3.5" />Thêm thiết bị</ActionButton>{draft.items.length > 1 && <ActionButton kind="quiet" onClick={() => setDraft({ ...draft, items: draft.items.filter((_, at) => at !== index) })}>Xóa tài nguyên</ActionButton>}</div>
    </fieldset>)}
    <ActionButton kind="secondary" onClick={() => setDraft({ ...draft, items: [...draft.items, newItem(draft.items.length + 1)] })}><Plus className="h-3.5 w-3.5" />Thêm tài nguyên</ActionButton>
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending || update.isPending} testId="button-save-profile"><SubmitLabel pending={create.isPending || update.isPending}>Lưu bản nháp</SubmitLabel></ActionButton></div>
  </form></Dialog>;
}

export function ResourceProfilesPage() {
  const client = useQueryClient();
  const list = useListResourceProfiles({ query: { queryKey: getListResourceProfilesQueryKey() } });
  const decide = useDecideResourceProfile(), remove = useDeleteResourceProfile();
  const { notice, setNotice } = useNotice();
  const [editing, setEditing] = useState<ResourceProfile | "new" | null>(null);
  const [showOld, setShowOld] = useState(false);
  const refresh = (message: string) => { void client.invalidateQueries({ queryKey: getListResourceProfilesQueryKey() }); setEditing(null); setNotice({ message }); };
  const failed = (error: unknown) => setNotice({ message: errorText(error), error: true });
  const rows = (list.data ?? []).filter((row) => showOld || row.status !== "retired");
  return <Module>
    <PageHeading eyebrow="Cấu hình rửa xe" title="Cấu hình tài nguyên" description="Mỗi mô hình rửa cần khoang, máy và thiết bị nào. Trạm mới được sinh theo bản đang dùng, trạm cũ giữ bản đã sinh." action={<ActionButton onClick={() => setEditing("new")} testId="button-new-profile"><Plus className="h-4 w-4" />Thêm cấu hình</ActionButton>} />
    {notice.message && !editing && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    <label className="mb-3 flex items-center gap-1.5 text-xs text-[#607674]"><input type="checkbox" checked={showOld} onChange={(event) => setShowOld(event.target.checked)} />Hiện bản cũ</label>
    {list.isLoading || list.isError ? <Panel><QueryState loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} /></Panel> : <div className="grid gap-3 lg:grid-cols-2">{rows.map((row) => <Panel key={row.id} className="p-4 text-xs" data-testid={`profile-${row.code}-${row.version}`}>
      <div className="flex items-start justify-between gap-3"><div><p className="font-mono text-[10px] text-[#71827f]">{row.code}, bản {row.version}</p><h2 className="text-sm font-semibold text-[#2e4648]">{row.name}</h2></div><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${row.status === "approved" ? "bg-[#eef8f2] text-[#237152]" : row.status === "draft" ? "bg-[#fff9e9] text-[#876a1f]" : "bg-[#f2f6f4] text-[#627572]"}`}>{statusNames[row.status]}</span></div>
      {row.description && <p className="mt-1.5 leading-5 text-[#607674]">{row.description}</p>}
      <ul className="mt-3 space-y-1.5 text-[#385052]">{row.items.map((item) => <li key={item.itemKey}><b>{item.name}{item.quantity > 1 ? ` × ${item.quantity}` : ""}</b>{item.bayType && <span className="text-[#71827f]"> ({nameOf(bayTypes, item.bayType)})</span>}{item.requirements.length > 0 && <span className="text-[#607674]">: {item.requirements.map((need) => `${need.name}${need.quantity !== 1 ? ` × ${need.quantity}` : ""}${need.required ? "" : " (tùy chọn)"}`).join(", ")}</span>}</li>)}</ul>
      <div className="mt-3 flex flex-wrap gap-1.5">{row.status === "draft" ? <>
        <ActionButton onClick={() => decide.mutate({ id: row.id, data: { action: "approve" } }, { onSuccess: () => refresh(`Đã duyệt ${row.name}.`), onError: failed })} disabled={decide.isPending}>Duyệt</ActionButton><ActionButton kind="secondary" onClick={() => setEditing(row)}>Sửa</ActionButton>
        <ActionButton kind="quiet" disabled={remove.isPending} onClick={() => remove.mutate({ id: row.id }, { onSuccess: () => refresh("Đã xóa bản nháp."), onError: failed })}>Xóa</ActionButton></>
        : row.status === "approved" && !list.data?.some((other) => other.code === row.code && other.status === "draft") && <ActionButton kind="secondary" onClick={() => setEditing(row)}>Tạo phiên bản mới</ActionButton>}</div>
    </Panel>)}</div>}
    {editing && <ProfileEditor profile={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
  </Module>;
}
