import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import {
  getGetStationSetupOptionsQueryKey, useGetStationSetupOptions, usePreviewStationSetup,
  type ResourcePlan, type ResourcePlanQuantity, type StationSetupInput, type StationSetupOptions,
} from "@workspace/api-client-react";
import { errorText, Feedback, FormField, LoadingRows, textInputClass } from "@/components/portal/PortalPrimitives";

export const operatingModels: Array<{ code: StationSetupInput["operatingModel"]; name: string; description: string }> = [
  { code: "self_service", name: "Tự phục vụ", description: "Khách tự rửa tại khoang, trả tiền ở kiosk." },
  { code: "automatic", name: "Tự động", description: "Máy rửa toàn bộ, khách chỉ đưa xe vào khoang." },
  { code: "hybrid", name: "Kết hợp", description: "Trạm có nhiều kiểu khoang cùng lúc." },
  { code: "staffed", name: "Nhân viên phục vụ", description: "Nhân viên rửa xe cho khách." },
];
export const operatingModelName = (code?: string | null) => operatingModels.find((item) => item.code === code)?.name ?? "Chưa chọn";
export const kindNames: Record<string, string> = { lane: "Làn xe", bay: "Khoang rửa", machine: "Máy rửa", device: "Thiết bị" };
export const emptySetup: StationSetupInput = { operatingModel: "self_service", vehicleTypeCodes: [], units: [], deviceQuantities: [] };
const fits = (operatingModel: string, mode: string) => operatingModel === "hybrid" || operatingModel === mode;

export function useSetupOptions(partnerId?: string) {
  const params = partnerId ? { partnerId } : undefined;
  return useGetStationSetupOptions(params, { query: { queryKey: getGetStationSetupOptionsQueryKey(params), enabled: Boolean(partnerId) } });
}
/** Drops wash models that no longer fit after the operating model or the vehicle types changed. */
export function cleanSetup(setup: StationSetupInput, options?: StationSetupOptions): StationSetupInput {
  if (!options) return setup;
  const units = setup.units.filter((unit) => {
    const model = options.models.find((item) => item.code === unit.modelCode);
    return model && !model.unavailableReason && fits(setup.operatingModel, model.operationMode) && model.vehicleTypeCodes.some((code) => setup.vehicleTypeCodes.includes(code));
  });
  return units.length === setup.units.length ? setup : { ...setup, units, deviceQuantities: setup.deviceQuantities.filter((row) => row.requirementKey.startsWith("STATION/") || units.some((unit) => row.requirementKey.startsWith(`${unit.modelCode}/`))) };
}

const choiceClass = (chosen: boolean) => `rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${chosen ? "border-[#7eaf9d] bg-[#eff8f2] ring-1 ring-[#cfe4d7]" : "border-[#e4ebe7] bg-white hover:border-[#bfd8cb]"}`;
type StepProps = { setup: StationSetupInput; options?: StationSetupOptions; onChange: (next: StationSetupInput) => void };

export function VehicleStep({ setup, options, onChange }: StepProps) {
  return <div className="grid gap-2 sm:grid-cols-3">{(options?.vehicleTypes ?? []).map((item) => {
    const chosen = setup.vehicleTypeCodes.includes(item.code);
    return <button key={item.code} type="button" aria-pressed={chosen} className={choiceClass(chosen)} data-testid={`setup-vehicle-${item.code}`}
      onClick={() => onChange(cleanSetup({ ...setup, vehicleTypeCodes: chosen ? setup.vehicleTypeCodes.filter((code) => code !== item.code) : [...setup.vehicleTypeCodes, item.code] }, options))}>
      <span className="flex items-center justify-between text-sm font-semibold text-[#30494a]">{item.name}{chosen && <Check className="h-4 w-4 text-[#347a62]" />}</span>
      <span className="mt-1 block font-mono text-[10px] text-[#829490]">{item.code}</span>
    </button>;
  })}</div>;
}

export function OperatingModelStep({ setup, options, onChange }: StepProps) {
  return <div className="grid gap-2 sm:grid-cols-2">{operatingModels.map((item) => {
    const chosen = setup.operatingModel === item.code;
    return <button key={item.code} type="button" aria-pressed={chosen} className={choiceClass(chosen)} data-testid={`setup-operating-${item.code}`} onClick={() => onChange(cleanSetup({ ...setup, operatingModel: item.code }, options))}>
      <span className="flex items-center justify-between text-sm font-semibold text-[#30494a]">{item.name}{chosen && <Check className="h-4 w-4 text-[#347a62]" />}</span>
      <span className="mt-1 block text-xs leading-5 text-[#718481]">{item.description}</span>
    </button>;
  })}</div>;
}

export function ModelStep({ setup, options, onChange }: StepProps) {
  const relevant = (options?.models ?? []).filter((model) => model.vehicleTypeCodes.some((code) => setup.vehicleTypeCodes.includes(code)));
  if (!relevant.length) return <p className="text-sm text-[#71827f]">Chưa có mô hình rửa cho loại xe đã chọn. Kiểm tra lại bước loại xe.</p>;
  return <div className="grid gap-2 sm:grid-cols-2">{relevant.map((model) => {
    const chosen = setup.units.some((unit) => unit.modelCode === model.code);
    const reason = model.unavailableReason ?? (fits(setup.operatingModel, model.operationMode) ? null : `Cần mô hình vận hành "${operatingModelName(model.operationMode)}" hoặc "Kết hợp"`);
    return <button key={model.code} type="button" disabled={Boolean(reason) && !chosen} aria-pressed={chosen} className={choiceClass(chosen)} data-testid={`setup-model-${model.code}`}
      onClick={() => onChange(chosen
        ? { ...setup, units: setup.units.filter((unit) => unit.modelCode !== model.code), deviceQuantities: setup.deviceQuantities.filter((row) => !row.requirementKey.startsWith(`${model.code}/`)) }
        : { ...setup, units: [...setup.units, { modelCode: model.code, quantity: 1 }] })}>
      <span className="flex items-start justify-between gap-2 text-sm font-semibold text-[#30494a]">{model.name}{chosen && <Check className="h-4 w-4 shrink-0 text-[#347a62]" />}</span>
      <span className="mt-1 block text-[11px] text-[#718481]">{operatingModelName(model.operationMode)}, {model.vehicleTypeCodes.map((code) => options?.vehicleTypes.find((item) => item.code === code)?.name ?? code).join(" và ")}</span>
      {reason && <span className="mt-1.5 block text-[11px] font-medium text-[#9a6b2b]">{reason}</span>}
    </button>;
  })}</div>;
}

const clamp = (value: string, min: number, max: number) => Math.min(max, Math.max(min, Math.trunc(Number(value)) || min));

export function QuantityStep({ setup, options, adjustable, onChange }: StepProps & { adjustable: ResourcePlanQuantity[] }) {
  const setDevice = (requirementKey: string, quantity: number) => onChange({ ...setup, deviceQuantities: [...setup.deviceQuantities.filter((row) => row.requirementKey !== requirementKey), { requirementKey, quantity }] });
  return <div className="grid gap-3 sm:grid-cols-2">
    {setup.units.map((unit) => <FormField key={unit.modelCode} label={`Số bộ: ${options?.models.find((item) => item.code === unit.modelCode)?.name ?? unit.modelCode}`} hint="Mỗi bộ gồm khoang, máy và thiết bị theo cấu hình của mô hình.">
      <input type="number" min={1} max={50} value={unit.quantity} className={textInputClass()} data-testid={`setup-quantity-${unit.modelCode}`}
        onChange={(event) => onChange({ ...setup, units: setup.units.map((row) => row.modelCode === unit.modelCode ? { ...row, quantity: clamp(event.target.value, 1, 50) } : row) })} />
    </FormField>)}
    {adjustable.map((row) => <FormField key={row.requirementKey} label={`${row.name}${row.perUnit ? " (mỗi khoang)" : ""}`} hint={row.required ? "Bắt buộc, ít nhất 1." : "Tùy chọn, có thể để 0."}>
      <input type="number" min={row.required ? 1 : 0} max={50} className={textInputClass()} data-testid={`setup-device-${row.requirementKey}`}
        value={setup.deviceQuantities.find((item) => item.requirementKey === row.requirementKey)?.quantity ?? row.quantity}
        onChange={(event) => setDevice(row.requirementKey, clamp(event.target.value, row.required ? 1 : 0, 50))} />
    </FormField>)}
  </div>;
}

/** The plan for the current choices, asked again a moment after the last change. */
export function useStationPlan(input: { setup: StationSetupInput; partnerId?: string; locationId?: string; locationCode?: string }, enabled: boolean) {
  const preview = usePreviewStationSetup();
  const [plan, setPlan] = useState<ResourcePlan | null>(null);
  const key = JSON.stringify(input);
  const { mutate } = preview;
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => mutate({ data: JSON.parse(key) }, { onSuccess: setPlan }), 250);
    return () => window.clearTimeout(timer);
  }, [enabled, key, mutate]);
  return { plan, error: preview.error, pending: preview.isPending };
}

export function PlanProblems({ problems }: { problems: string[] }) {
  if (!problems.length) return null;
  return <div role="alert" className="rounded-lg border border-[#eadcb4] bg-[#fff9e9] px-3.5 py-3 text-xs text-[#7a5f1c]" data-testid="setup-problems">
    <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4" />Cần sửa trước khi tạo</p>
    <ul className="mt-1.5 list-disc space-y-1 pl-5">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
  </div>;
}

export function PlanPreview({ plan, error }: { plan: ResourcePlan | null; error?: unknown }) {
  const groups = useMemo(() => {
    const roots = (plan?.items ?? []).filter((item) => !item.parentKey);
    const below = (key: string): ResourcePlan["items"] => (plan?.items ?? []).filter((item) => item.parentKey === key).flatMap((item) => [item, ...below(item.itemKey)]);
    return [
      { title: "Khoang rửa", rows: roots.filter((item) => item.kind === "bay").map((item) => ({ item, children: below(item.itemKey) })) },
      { title: "Làn xe", rows: roots.filter((item) => item.kind === "lane").map((item) => ({ item, children: below(item.itemKey) })) },
      { title: "Dùng chung toàn trạm", rows: roots.filter((item) => item.kind === "device").map((item) => ({ item, children: [] as ResourcePlan["items"] })) },
    ].filter((group) => group.rows.length);
  }, [plan]);
  if (error) return <Feedback message={errorText(error)} error />;
  if (!plan) return <LoadingRows rows={4} />;
  const total = (kind: string) => plan.items.filter((item) => item.kind === kind).length;
  return <div className="space-y-4" data-testid="setup-plan">
    <dl className="grid grid-cols-4 gap-2 text-center">{["bay", "lane", "machine", "device"].map((kind) => <div key={kind} className="rounded-lg bg-[#f2f7f5] px-2 py-2.5"><dt className="text-[10px] text-[#71827f]">{kindNames[kind]}</dt><dd className="text-lg font-semibold tabular-nums text-[#28494a]">{total(kind)}</dd></div>)}</dl>
    {groups.map((group) => <section key={group.title}><h3 className="mb-1.5 text-xs font-semibold text-[#385052]">{group.title}</h3>
      <ul className="divide-y divide-[#edf1ef] rounded-lg border border-[#e2eae7]">{group.rows.map(({ item, children }) => <li key={item.itemKey} className="px-3 py-2 text-xs">
        <p className="flex flex-wrap justify-between gap-x-3"><span className="font-semibold text-[#2e4648]">{item.name}</span><span className="font-mono text-[10px] text-[#82918f]">{item.resourceCode}</span></p>
        {children.length > 0 && <p className="mt-0.5 text-[11px] leading-5 text-[#71827f]">{children.map((child) => `${child.name.split(" · ")[0]}${child.required ? "" : " (tùy chọn)"}`).join(", ")}</p>}
      </li>)}</ul></section>)}
  </div>;
}
