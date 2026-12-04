import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ArrowUpRight, Cpu, Droplets, ListChecks, Search } from "lucide-react";
import {
  getGetPlatformWashModelsQueryKey,
  useGetPlatformWashModels,
  type PlatformWashModelConfiguration,
} from "@workspace/api-client-react";
import { Module, PageHeading, Panel, QueryState, StatusTag } from "@/components/portal/PortalPrimitives";
import { BAY_TYPES, MACHINE_BAY_TYPES, bayTypeLabel } from "@/lib/washCatalog";
import { ProcessStepsMasterPage } from "./ProcessStepsMasterPage";

function usePlatformModels() {
  const query = useGetPlatformWashModels({ query: { queryKey: getGetPlatformWashModelsQueryKey() } });
  const models = (query.data ?? []).filter((model) => model.status !== "retired");
  return { query, models };
}

function ModelChip({ model }: { model: Pick<PlatformWashModelConfiguration, "modelCode" | "modelName"> }) {
  return <Link href={`/configuration/wash-models/${model.modelCode}`} className="inline-flex items-center gap-1 rounded-full border border-[#d6e6de] bg-[#f5faf7] px-2 py-1 text-[10px] font-semibold text-[#3f7466] hover:bg-[#eaf5ef]">{model.modelName}<ArrowUpRight size={11} /></Link>;
}

function EditHint() {
  return <p className="mt-4 rounded-lg border border-[#dce9e1] bg-[#f4f8f4] p-3 text-[11px] leading-5 text-[#687e75]">
    Danh mục này tổng hợp từ cấu hình các <b>Wash Model</b>. Để thêm, bớt hoặc đổi số lượng tối thiểu, mở Wash Model tương ứng → tab cấu hình (khoang / thiết bị / quy trình) và gửi duyệt phiên bản mới.
    Khi cấu hình trạm, các lựa chọn sẽ hiện dạng danh sách xổ xuống theo đúng danh mục này.
  </p>;
}

/** Bay Type Master: standard bay types and which wash models require them. */
export function BayTypeMasterPage() {
  const { query, models } = usePlatformModels();
  const rows = useMemo(() => {
    const codes = new Set<string>(BAY_TYPES.map((type) => type.code));
    for (const model of models) for (const bay of model.bayRequirements) codes.add(bay.bayType);
    return [...codes].map((code) => ({
      code,
      label: bayTypeLabel(code),
      description: BAY_TYPES.find((type) => type.code === code)?.description ?? "Loại khoang do Wash Model khai báo.",
      usage: models.flatMap((model) => model.bayRequirements
        .filter((bay) => bay.bayType === code && bay.status === "active")
        .map((bay) => ({ model, bay }))),
    }));
  }, [models]);
  return <Module>
    <PageHeading eyebrow="Wash Configuration / Bay Type Master" title="Loại khoang rửa" description="Danh mục loại khoang chuẩn dùng khi thiết kế Wash Model và khi khai báo khoang tại trạm." />
    <Panel className="overflow-hidden">
      {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} />
        : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} />
          : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left">
            <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Loại khoang</th><th className="px-4 py-3">Mô tả</th><th className="px-4 py-3">Cần thiết bị</th><th className="px-4 py-3">Wash Model sử dụng (tối thiểu)</th></tr></thead>
            <tbody className="divide-y divide-[#edf1ef]">{rows.map((row) => <tr key={row.code}>
              <td className="px-4 py-3"><p className="text-sm font-semibold text-[#354b4d]">{row.label}</p><p className="font-mono text-[10px] text-[#899a97]">{row.code}</p></td>
              <td className="px-4 py-3 text-xs text-[#617773]">{row.description}</td>
              <td className="px-4 py-3 text-xs text-[#617773]">{MACHINE_BAY_TYPES.has(row.code) ? "Có · máy online" : "Không"}</td>
              <td className="px-4 py-3"><div className="flex flex-wrap gap-1.5">{row.usage.length ? row.usage.map(({ model, bay }) => <span key={model.modelCode} className="inline-flex items-center gap-1"><ModelChip model={model} /><span className="text-[10px] text-[#8a9b96]">≥{bay.minimumCount}{bay.required ? "" : " · tuỳ chọn"}</span></span>) : <span className="text-[10px] text-[#9aa8a3]">Chưa dùng</span>}</div></td>
            </tr>)}</tbody>
          </table></div>}
    </Panel>
    <EditHint />
  </Module>;
}

/** Equipment Master: equipment required by wash models; installed machines live under Devices. */
export function EquipmentMasterPage() {
  const { query, models } = usePlatformModels();
  const [search, setSearch] = useState("");
  const rows = useMemo(() => {
    const byCode = new Map<string, { code: string; name: string; usage: Array<{ model: PlatformWashModelConfiguration; quantity: number; required: boolean; notes: string }> }>();
    for (const model of models) for (const item of model.equipmentRequirements) {
      if (item.status !== "active") continue;
      const row = byCode.get(item.equipmentCode) ?? { code: item.equipmentCode, name: item.equipmentName, usage: [] };
      row.usage.push({ model, quantity: item.minimumQuantity, required: item.required, notes: item.notes });
      byCode.set(item.equipmentCode, row);
    }
    return [...byCode.values()].filter((row) => `${row.code} ${row.name}`.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [models, search]);
  return <Module>
    <PageHeading eyebrow="Wash Configuration / Equipment Master" title="Danh mục thiết bị" description="Thiết bị chuẩn mà từng Wash Model yêu cầu. Máy thực tế lắp tại trạm được quản lý ở mục Thiết bị."
      action={<Link href="/devices" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#cbded2] bg-white px-3 text-xs font-semibold text-[#3b7166] hover:bg-[#f1f8f4]"><Cpu size={15} />Thiết bị lắp tại trạm</Link>} />
    <Panel className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[#e4ece9] px-4 py-3"><p className="text-xs text-[#6f8580]">{rows.length} loại thiết bị</p><label className="relative w-full max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm mã hoặc tên thiết bị" className="min-h-9 w-full rounded-lg border border-[#d5e2da] pl-9 pr-3 text-xs" /></label></div>
      {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} />
        : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} />
          : rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left">
            <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-4 py-3">Thiết bị</th><th className="px-4 py-3">Wash Model yêu cầu</th><th className="px-4 py-3">Ghi chú</th></tr></thead>
            <tbody className="divide-y divide-[#edf1ef]">{rows.map((row) => <tr key={row.code}>
              <td className="px-4 py-3"><p className="text-sm font-semibold text-[#354b4d]">{row.name}</p><p className="font-mono text-[10px] text-[#899a97]">{row.code}</p></td>
              <td className="px-4 py-3"><div className="flex flex-wrap gap-1.5">{row.usage.map(({ model, quantity, required }) => <span key={model.modelCode} className="inline-flex items-center gap-1"><ModelChip model={model} /><span className="text-[10px] text-[#8a9b96]">×{quantity}{required ? "" : " · tuỳ chọn"}</span></span>)}</div></td>
              <td className="px-4 py-3 text-xs text-[#617773]">{row.usage.map((item) => item.notes).filter(Boolean).join(" · ") || "—"}</td>
            </tr>)}</tbody>
          </table></div>
            : <QueryState loading={false} onRetry={() => void query.refetch()} empty emptyTitle={search ? "Không tìm thấy thiết bị" : "Chưa có Wash Model nào khai báo thiết bị"} />}
    </Panel>
    <EditHint />
  </Module>;
}

/** Workflow & QC: per-model workflow steps and QC criteria, plus the billable process steps. */
export function WorkflowQcPage() {
  const { query, models } = usePlatformModels();
  const [view, setView] = useState<"templates" | "steps">("templates");
  return <Module>
    <PageHeading eyebrow="Wash Configuration / Workflow & QC" title="Quy trình & kiểm tra chất lượng" description="Quy trình rửa và tiêu chí QC của từng Wash Model; trạm áp dụng tự động theo mô hình đã chọn." />
    <div className="mb-4 flex gap-1 rounded-xl border border-[#dce7e5] bg-white p-1 text-xs font-semibold" role="tablist">
      <button type="button" role="tab" aria-selected={view === "templates"} onClick={() => setView("templates")} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 ${view === "templates" ? "bg-[#e8f3ee] text-[#1f5d55]" : "text-[#6f8580]"}`}><ListChecks size={14} />Quy trình & QC theo Wash Model</button>
      <button type="button" role="tab" aria-selected={view === "steps"} onClick={() => setView("steps")} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 ${view === "steps" ? "bg-[#e8f3ee] text-[#1f5d55]" : "text-[#6f8580]"}`}><Droplets size={14} />Công đoạn tính phí (tự phục vụ)</button>
    </div>
    {view === "steps" ? <ProcessStepsMasterPage /> : query.isLoading ? <Panel><QueryState loading onRetry={() => void query.refetch()} /></Panel>
      : query.isError ? <Panel><QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} /></Panel>
        : <div className="grid gap-4 xl:grid-cols-2">{models.map((model) => {
          const steps = model.workflowTemplates.filter((step) => step.status === "active").sort((a, b) => a.sequence - b.sequence);
          const checks = model.qcTemplates.filter((check) => check.status === "active").sort((a, b) => a.sequence - b.sequence);
          return <Panel key={model.modelCode} className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold text-[#2e4648]">{model.modelName}</p><p className="font-mono text-[10px] text-[#899a97]">{model.modelCode} · v{model.currentVersion}</p></div><div className="flex items-center gap-2"><StatusTag value={model.approvalStatus} /><ModelChip model={{ modelCode: model.modelCode, modelName: "Sửa" }} /></div></div>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div><p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#6e8984]">Quy trình ({steps.length} bước)</p>{steps.length ? <ol className="space-y-1.5">{steps.map((step) => <li key={step.stepCode} className="text-xs text-[#4b625f]"><span className="font-mono text-[#8aa09a]">{step.sequence}.</span> {step.stepName}{step.durationMinutes ? <span className="text-[#9aa8a3]"> · {step.durationMinutes}′</span> : null}{step.required ? null : <span className="text-[#9aa8a3]"> · tuỳ chọn</span>}</li>)}</ol> : <p className="text-xs text-[#a1734f]">Chưa có bước — trạm dùng model này sẽ không qua được kiểm tra QC.</p>}</div>
              <div><p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#6e8984]">Tiêu chí QC ({checks.length})</p>{checks.length ? <ul className="space-y-1.5">{checks.map((check) => <li key={check.checkCode} className="text-xs text-[#4b625f]">✓ {check.checkName}{check.acceptanceCriteria ? <span className="block pl-4 text-[10px] text-[#8a9b96]">{check.acceptanceCriteria}</span> : null}</li>)}</ul> : <p className="text-xs text-[#a1734f]">Chưa có tiêu chí QC.</p>}</div>
            </div>
          </Panel>;
        })}</div>}
  </Module>;
}
