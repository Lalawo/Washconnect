import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Search } from "lucide-react";
import {
  getGetPlatformWashModelsQueryKey,
  getListMasterCatalogItemsQueryKey,
  getListVehicleTypeProfilesQueryKey,
  useCreateMasterCatalogItem,
  useGetPlatformWashModels,
  useListMasterCatalogItems,
  useListVehicleTypeProfiles,
  useUpdateMasterCatalogItem,
  type MasterCatalogItem,
  type MasterCatalogKey,
} from "@workspace/api-client-react";
import {
  ActionButton,
  Dialog,
  errorText,
  Feedback,
  FormField,
  Module,
  PageHeading,
  Panel,
  QueryState,
  StatusTag,
  SubmitLabel,
  textInputClass,
  useNotice,
} from "@/components/portal/PortalPrimitives";

type Source = MasterCatalogKey | "vehicle-classes" | "wash-models";
type Option = { code: string; name: string; active: boolean; attributes?: Record<string, unknown> };
type FieldSpec = { key: string; label: string; hint?: string; optional?: boolean; fixed?: boolean } & (
  | { type: "text"; maxLength: number; upper?: boolean }
  | { type: "choice"; options: Array<[string, string]> }
  | { type: "one" | "many"; source: Source; only?: [string, string] }
);
type CatalogSpec = {
  key: MasterCatalogKey;
  label: string;
  noun: string;
  description: string;
  fields: FieldSpec[];
  /** Fixed value of one field: the page shows only entries with it and new entries receive it. */
  preset?: [string, string];
};

const protocols: FieldSpec = { key: "protocolCodes", label: "Giao thức hỗ trợ", type: "many", source: "protocols", optional: true };
const maker: FieldSpec = { key: "manufacturerCode", label: "Nhà sản xuất", type: "one", source: "manufacturers" };
const manufacturers: CatalogSpec = { key: "manufacturers", label: "Nhà sản xuất", noun: "nhà sản xuất", description: "Hãng sản xuất thiết bị và máy rửa.", fields: [] };
const protocolCatalog: CatalogSpec = {
  key: "protocols", label: "Giao thức", noun: "giao thức", description: "Cách thiết bị và máy rửa kết nối. Địa chỉ IP và mật khẩu chỉ khai báo ở thiết bị lắp tại trạm.",
  fields: [{ key: "transport", label: "Đường truyền", type: "choice", options: [["ethernet", "Mạng Ethernet"], ["serial", "Cổng nối tiếp"]] }],
};
const categories = (kind: "device" | "machine"): CatalogSpec => ({
  key: "equipment-categories", label: kind === "device" ? "Nhóm thiết bị" : "Nhóm máy", noun: kind === "device" ? "nhóm thiết bị" : "nhóm máy",
  description: kind === "device" ? "Nhóm lớn của thiết bị, như camera hoặc bộ điều khiển." : "Nhóm lớn của máy rửa.", fields: [], preset: ["kind", kind],
});

const pages: Record<"vehicles" | "brands" | "devices" | "machines", { title: string; description: string; catalogs: CatalogSpec[] }> = {
  vehicles: {
    title: "Nhóm xe và nhận diện",
    description: "Loại xe chuẩn dùng cho mô hình rửa, khoang và giá, cùng cách đổi kết quả nhận diện của camera thành loại xe.",
    catalogs: [
      {
        key: "vehicle-types", label: "Loại xe chuẩn", noun: "loại xe chuẩn", description: "Mã đang dùng được giữ nguyên, mã chuẩn đặt bên cạnh. Dòng xe như Sedan hay SUV nằm ở trang Loại xe.",
        fields: [
          { key: "standardCode", label: "Mã chuẩn", type: "text", maxLength: 20, upper: true, optional: true, hint: "Ví dụ: 2W, 4W" },
          { key: "categoryName", label: "Nhóm xe", type: "text", maxLength: 100, optional: true },
          { key: "operationalClass", label: "Nhóm giá và vận hành", type: "choice", fixed: true, hint: "Không đổi được sau khi tạo.", options: [["motorcycle", "Xe máy"], ["car", "Ô tô"], ["commercial", "Xe thương mại"]] },
        ],
      },
      {
        key: "vehicle-classifications", label: "Ánh xạ nhận diện", noun: "ánh xạ", description: "Mã là nhãn mà camera hoặc phần mềm nhận diện trả về, viết hoa.",
        fields: [
          { key: "vehicleTypeCode", label: "Loại xe chuẩn", type: "one", source: "vehicle-types" },
          { key: "vehicleClassCode", label: "Dòng xe", type: "one", source: "vehicle-classes", optional: true },
        ],
      },
    ],
  },
  brands: {
    title: "Hãng và mẫu xe",
    description: "Danh mục hãng xe và mẫu xe dùng chung toàn hệ thống.",
    catalogs: [
      { key: "vehicle-brands", label: "Hãng xe", noun: "hãng xe", description: "Hãng sản xuất xe.", fields: [] },
      {
        key: "vehicle-models", label: "Mẫu xe", noun: "mẫu xe", description: "Mỗi mẫu thuộc một hãng và một dòng xe.",
        fields: [{ key: "brandCode", label: "Hãng xe", type: "one", source: "vehicle-brands" }, { key: "vehicleClassCode", label: "Dòng xe", type: "one", source: "vehicle-classes" }],
      },
    ],
  },
  devices: {
    title: "Danh mục thiết bị",
    description: "Loại và mẫu thiết bị chuẩn. Số serial, địa chỉ IP và khóa kết nối thuộc về từng thiết bị lắp tại trạm, không khai báo ở đây.",
    catalogs: [
      { key: "device-types", label: "Loại thiết bị", noun: "loại thiết bị", description: "Ví dụ: camera biển số, MCU / PLC, máy thanh toán.", fields: [{ key: "categoryCode", label: "Nhóm thiết bị", type: "one", source: "equipment-categories", only: ["kind", "device"] }] },
      { key: "device-models", label: "Mẫu thiết bị", noun: "mẫu thiết bị", description: "Mẫu cụ thể của một nhà sản xuất, chọn được khi đăng ký thiết bị tại trạm.", fields: [{ key: "deviceTypeCode", label: "Loại thiết bị", type: "one", source: "device-types" }, maker, protocols] },
      categories("device"), manufacturers, protocolCatalog,
    ],
  },
  machines: {
    title: "Danh mục máy rửa",
    description: "Loại và mẫu máy rửa, tách riêng với danh mục thiết bị.",
    catalogs: [
      {
        key: "machine-types", label: "Loại máy rửa", noun: "loại máy rửa", description: "Mỗi loại máy gắn với các mô hình rửa mà máy phục vụ được.",
        fields: [{ key: "categoryCode", label: "Nhóm máy", type: "one", source: "equipment-categories", only: ["kind", "machine"] }, { key: "washModelCodes", label: "Mô hình rửa tương thích", type: "many", source: "wash-models" }],
      },
      { key: "machine-models", label: "Mẫu máy rửa", noun: "mẫu máy rửa", description: "Mẫu cụ thể của một nhà sản xuất.", fields: [{ key: "machineTypeCode", label: "Loại máy", type: "one", source: "machine-types" }, maker, protocols] },
      categories("machine"), manufacturers, protocolCatalog,
    ],
  },
};

const codes = (value: unknown) => (Array.isArray(value) ? value : value ? [value] : []).map(String);

/** The choices of a field. Only the source it names is loaded. */
function useOptions(source: Source | undefined): Option[] {
  const catalog = source && source !== "vehicle-classes" && source !== "wash-models" ? source : undefined;
  const items = useListMasterCatalogItems(catalog ?? "protocols", { query: { queryKey: getListMasterCatalogItemsQueryKey(catalog ?? "protocols"), enabled: Boolean(catalog) } });
  const classes = useListVehicleTypeProfiles({ query: { queryKey: getListVehicleTypeProfilesQueryKey(), enabled: source === "vehicle-classes" } });
  const models = useGetPlatformWashModels({ query: { queryKey: getGetPlatformWashModelsQueryKey(), enabled: source === "wash-models" } });
  return useMemo(() => {
    if (source === "vehicle-classes") return (classes.data ?? []).map((item) => ({ code: item.typeCode, name: item.typeName, active: item.status === "active" }));
    if (source === "wash-models") return (models.data ?? []).map((item) => ({ code: item.modelCode, name: item.modelName, active: item.status !== "retired" && item.isSelectable }));
    return catalog ? (items.data ?? []).map((item) => ({ code: item.code, name: item.name, active: item.status === "active", attributes: item.attributes })) : [];
  }, [source, catalog, items.data, classes.data, models.data]);
}

function FieldValue({ field, value }: { field: FieldSpec; value: unknown }) {
  const options = useOptions("source" in field ? field.source : undefined);
  if (field.type === "text") return <>{String(value ?? "") || "—"}</>;
  if (field.type === "choice") return <>{field.options.find(([code]) => code === value)?.[1] ?? "—"}</>;
  return <>{codes(value).map((code) => options.find((option) => option.code === code)?.name ?? code).join(", ") || "—"}</>;
}

function FieldInput({ field, value, editing, onChange }: { field: FieldSpec; value: unknown; editing: boolean; onChange: (value: unknown) => void }) {
  const options = useOptions("source" in field ? field.source : undefined);
  const testId = `input-catalog-${field.key}`;
  if (field.type === "text") {
    return <FormField label={field.label} hint={field.hint}><input maxLength={field.maxLength} required={!field.optional} value={String(value ?? "")} onChange={(event) => onChange(field.upper ? event.target.value.toUpperCase() : event.target.value)} className={textInputClass()} data-testid={testId} /></FormField>;
  }
  if (field.type === "choice") {
    return <FormField label={field.label} hint={field.hint}><select required disabled={editing && field.fixed} value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} className={textInputClass()} data-testid={testId}><option value="">Chọn</option>{field.options.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></FormField>;
  }
  const held = codes(value);
  const choices = options.filter((option) => held.includes(option.code) || (option.active && (!field.only || option.attributes?.[field.only[0]] === field.only[1])));
  if (field.type === "one") {
    return <FormField label={field.label} hint={choices.length ? field.hint : "Chưa có mục nào để chọn. Hãy thêm vào danh mục tương ứng trước."}><select required={!field.optional} value={held[0] ?? ""} onChange={(event) => onChange(event.target.value || null)} className={textInputClass()} data-testid={testId}><option value="">{field.optional ? "Không chọn" : "Chọn"}</option>{choices.map((option) => <option key={option.code} value={option.code}>{option.name} · {option.code}</option>)}</select></FormField>;
  }
  return <fieldset className="sm:col-span-2"><legend className="text-[11px] font-semibold text-[#385052]">{field.label}</legend>
    <div className="mt-1.5 flex flex-wrap gap-2">{choices.map((option) => <label key={option.code} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#dfe8e4] bg-white px-3 py-2 text-xs text-[#4b625f]"><input type="checkbox" checked={held.includes(option.code)} onChange={(event) => onChange(event.target.checked ? [...held, option.code] : held.filter((code) => code !== option.code))} className="accent-[#176c70]" data-testid={`${testId}-${option.code}`} />{option.name}</label>)}</div>
  </fieldset>;
}

type Draft = { code: string; name: string; description: string; sortOrder: number; attributes: Record<string, unknown> };

function CatalogPanel({ spec }: { spec: CatalogSpec }) {
  const client = useQueryClient();
  const query = useListMasterCatalogItems(spec.key, { query: { queryKey: getListMasterCatalogItemsQueryKey(spec.key) } });
  const create = useCreateMasterCatalogItem();
  const update = useUpdateMasterCatalogItem();
  const { notice, setNotice } = useNotice();
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<MasterCatalogItem | null>(null);
  const [formError, setFormError] = useState("");
  const rows = (query.data ?? []).filter((item) => (!spec.preset || item.attributes[spec.preset[0]] === spec.preset[1])
    && `${item.code} ${item.name} ${item.description}`.toLowerCase().includes(search.trim().toLowerCase()));
  const refresh = () => client.invalidateQueries({ predicate: (entry) => String(entry.queryKey[0]).startsWith("/api/v1/tenancy/master-catalogs/") });

  const open = (item: MasterCatalogItem | null) => {
    setFormError("");
    setNotice({ message: "" });
    setEditing(item);
    setDraft(item
      ? { code: item.code, name: item.name, description: item.description, sortOrder: item.sortOrder, attributes: Object.fromEntries(spec.fields.map((field) => [field.key, item.attributes[field.key]])) }
      : { code: "", name: "", description: "", sortOrder: ((query.data ?? []).at(-1)?.sortOrder ?? 0) + 10, attributes: {} });
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const { code, ...data } = draft;
    const done = {
      onSuccess: () => { void refresh(); setDraft(null); setNotice({ message: editing ? `Đã lưu ${spec.noun} ${code}.` : `Đã thêm ${spec.noun} ${code}.` }); },
      onError: (error: unknown) => setFormError(errorText(error)),
    };
    setFormError("");
    if (editing) update.mutate({ catalog: spec.key, code, data }, done);
    else create.mutate({ catalog: spec.key, data: { ...data, code, attributes: { ...data.attributes, ...(spec.preset ? { [spec.preset[0]]: spec.preset[1] } : {}) } } }, done);
  };
  const toggle = (item: MasterCatalogItem) => {
    const status = item.status === "active" ? "suspended" : "active";
    update.mutate({ catalog: spec.key, code: item.code, data: { status } }, {
      onSuccess: () => { void refresh(); setNotice({ message: status === "active" ? `Đã dùng lại ${item.name}.` : `Đã ngừng dùng ${item.name}. Dữ liệu cũ vẫn giữ nguyên.` }); },
      onError: (error) => setNotice({ message: errorText(error), error: true }),
    });
  };

  return <>
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    <Panel className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-xl text-xs leading-5 text-[#6f8580]">{spec.description}</p>
        <div className="flex shrink-0 items-center gap-2">
          <label className="relative min-w-0 flex-1 sm:w-56"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm mã hoặc tên" aria-label={`Tìm ${spec.noun}`} className={`${textInputClass()} pl-9`} /></label>
          <ActionButton onClick={() => open(null)} testId="button-add-catalog-item"><Plus size={15} />Thêm</ActionButton>
        </div>
      </div>
      {query.isLoading || query.isError ? <QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} />
        : !rows.length ? <QueryState loading={false} onRetry={() => void query.refetch()} empty emptyTitle={search ? "Không tìm thấy mục phù hợp" : `Chưa có ${spec.noun} nào`} />
          : <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left">
            <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Tên</th>{spec.fields.map((field) => <th key={field.key} className="px-4 py-3">{field.label}</th>)}<th className="px-4 py-3">Đang dùng ở</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3" /></tr></thead>
            <tbody className="divide-y divide-[#edf1ef]">{rows.map((item) => <tr key={item.code} data-testid={`catalog-row-${item.code}`}>
              <td className="px-4 py-3"><p className="text-sm font-semibold text-[#354b4d]">{item.name}</p><p className="font-mono text-[10px] text-[#899a97]">{item.code}</p>{item.description && <p className="mt-1 max-w-xs text-[11px] leading-4 text-[#7b8e8c]">{item.description}</p>}</td>
              {spec.fields.map((field) => <td key={field.key} className="px-4 py-3 text-xs text-[#617773]"><FieldValue field={field} value={item.attributes[field.key]} /></td>)}
              <td className="px-4 py-3 text-xs text-[#617773]">{item.usedBy ? `${item.usedBy} mục` : "Chưa dùng"}</td>
              <td className="px-4 py-3"><StatusTag value={item.status} /></td>
              <td className="whitespace-nowrap px-4 py-3 text-right"><ActionButton kind="quiet" onClick={() => open(item)} testId={`button-edit-${item.code}`}><Pencil size={13} />Sửa</ActionButton><ActionButton kind="quiet" disabled={update.isPending} onClick={() => toggle(item)} testId={`button-toggle-${item.code}`}>{item.status === "active" ? "Ngừng dùng" : "Dùng lại"}</ActionButton></td>
            </tr>)}</tbody>
          </table></div>}
    </Panel>
    {draft && <Dialog title={editing ? `Sửa ${spec.noun}` : `Thêm ${spec.noun}`} onClose={() => setDraft(null)}>
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Mã" hint={editing ? "Mã đã tạo không đổi được." : "Chữ in hoa không dấu, số, gạch nối hoặc gạch dưới."}><input required disabled={Boolean(editing)} maxLength={50} pattern="[A-Z0-9][A-Z0-9_\-]*" value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value.toUpperCase().replace(/\s+/g, "_") })} className={`${textInputClass()} font-mono disabled:bg-[#f3f6f4]`} data-testid="input-catalog-code" /></FormField>
          <FormField label="Tên"><input required maxLength={120} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className={textInputClass()} data-testid="input-catalog-name" /></FormField>
          {spec.fields.map((field) => <FieldInput key={field.key} field={field} editing={Boolean(editing)} value={draft.attributes[field.key]} onChange={(value) => setDraft({ ...draft, attributes: { ...draft.attributes, [field.key]: value } })} />)}
          <FormField label="Thứ tự hiển thị"><input type="number" min={0} max={100000} value={draft.sortOrder} onChange={(event) => setDraft({ ...draft, sortOrder: Math.max(0, Number(event.target.value) || 0) })} className={textInputClass()} /></FormField>
          <div className="sm:col-span-2"><FormField label="Mô tả"><textarea rows={2} maxLength={1000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className={`${textInputClass()} resize-y`} /></FormField></div>
        </div>
        {formError && <Feedback message={formError} error />}
        <div className="flex justify-end gap-2 border-t border-[#e7eeeb] pt-4"><ActionButton kind="secondary" onClick={() => setDraft(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending || update.isPending} testId="button-save-catalog-item"><SubmitLabel pending={create.isPending || update.isPending}>Lưu</SubmitLabel></ActionButton></div>
      </form>
    </Dialog>}
  </>;
}

export function MasterCatalogPage({ page, initial = 0 }: { page: keyof typeof pages; initial?: number }) {
  const { title, description, catalogs } = pages[page];
  const [index, setIndex] = useState(initial);
  const spec = catalogs[index] ?? catalogs[0]!;
  return <Module>
    <PageHeading eyebrow="Cấu hình rửa xe" title={title} description={description} />
    <div className="mb-4 flex flex-wrap gap-1 rounded-xl border border-[#dce7e5] bg-white p-1 text-xs font-semibold" role="tablist" aria-label={title}>
      {catalogs.map((item, position) => <button key={item.key} type="button" role="tab" aria-selected={item === spec} onClick={() => setIndex(position)} className={`rounded-lg px-3 py-2 ${item === spec ? "bg-[#e8f3ee] text-[#1f5d55]" : "text-[#6f8580]"}`} data-testid={`tab-catalog-${item.key}`}>{item.label}</button>)}
    </div>
    <CatalogPanel key={spec.key} spec={spec} />
  </Module>;
}
