import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Circle,
  FileStack,
  Gauge,
  Save,
  ShieldCheck,
  Tags,
} from "lucide-react";
import {
  getGetLocationWashModelVehicleTypesQueryKey,
  getGetLocationConfigurationQueryKey,
  getGetLocationServiceAssignmentsQueryKey,
  getGetSiteSetupProgressQueryKey,
  getListSiteConfigurationTemplatesQueryKey,
  getPreviewSiteConfigurationTemplateQueryKey,
  useApplySiteConfigurationTemplate,
  useCreateSiteConfigurationTemplate,
  useGetLocationWashModelVehicleTypes,
  useGetSiteSetupProgress,
  useListSiteConfigurationTemplates,
  usePreviewSiteConfigurationTemplate,
  useUpdateLocationWashModelVehicleTypes,
  useUpdateSiteSetupProgress,
  type SiteSetupStep,
} from "@workspace/api-client-react";

// Same order as the server-side setup steps 1–10.
export const setupTabs = ["site", "models", "services", "pricing", "payments", "bays", "hours", "staff", "workflow", "launch"] as const;
const stepStatusLabel: Record<string, string> = {
  complete: "Hoàn tất",
  in_progress: "Đang thực hiện",
  pending: "Chưa bắt đầu",
  blocked: "Cần xử lý",
};

export function SiteSetupWorkflow({
  locationId,
  locationName,
  canCreateTemplate,
  onStep,
  section = "full",
  activeTab,
  syncFromProgress = true,
}: {
  locationId: string;
  locationName: string;
  canCreateTemplate: boolean;
  onStep: (tab: typeof setupTabs[number]) => void;
  /** stepper: vertical step list; vehicles: per-model vehicle types; templates: template tools. */
  section?: "full" | "stepper" | "vehicles" | "templates";
  activeTab?: string;
  /** Follow the saved current step when the page opens (off when the URL names a step). */
  syncFromProgress?: boolean;
}) {
  const client = useQueryClient();
  const progressQuery = useGetSiteSetupProgress(locationId, {
    query: { queryKey: getGetSiteSetupProgressQueryKey(locationId), enabled: Boolean(locationId) },
  });
  const vehiclesQuery = useGetLocationWashModelVehicleTypes(locationId, {
    query: { queryKey: getGetLocationWashModelVehicleTypesQueryKey(locationId), enabled: Boolean(locationId) },
  });
  const templatesQuery = useListSiteConfigurationTemplates({
    query: { queryKey: getListSiteConfigurationTemplatesQueryKey() },
  });
  const updateProgress = useUpdateSiteSetupProgress();
  const updateVehicles = useUpdateLocationWashModelVehicleTypes();
  const createTemplate = useCreateSiteConfigurationTemplate();
  const applyTemplate = useApplySiteConfigurationTemplate();
  const [vehicleSelections, setVehicleSelections] = useState<Record<string, string[]>>({});
  const [templateId, setTemplateId] = useState("");
  const [templateCode, setTemplateCode] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [templateDescription, setTemplateDescription] = useState("");
  const [confirmApply, setConfirmApply] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  const previewQuery = usePreviewSiteConfigurationTemplate(locationId, templateId, {
    query: {
      queryKey: getPreviewSiteConfigurationTemplateQueryKey(locationId, templateId),
      enabled: Boolean(locationId && templateId),
    },
  });
  const progress = progressQuery.data;
  const models = vehiclesQuery.data?.models ?? [];
  const steps = useMemo(() => progress?.steps ?? [], [progress?.steps]);

  useEffect(() => {
    if (!vehiclesQuery.data || vehiclesQuery.data.locationId !== locationId) return;
    setVehicleSelections(Object.fromEntries(
      vehiclesQuery.data.models.map((model) => [model.washModelId, model.assignedVehicleTypeCodes]),
    ));
  }, [vehiclesQuery.data, locationId]);
  useEffect(() => {
    if (!progress || progress.locationId !== locationId || !syncFromProgress) return;
    const stepIndex = Math.min(10, Math.max(1, progress.currentStep)) - 1;
    onStep(setupTabs[stepIndex]);
  }, [progress?.currentStep, progress?.locationId, locationId, onStep]);

  const chooseStep = (step: SiteSetupStep) => {
    setMessage("");
    updateProgress.mutate({ locationId, data: { currentStep: step.step } }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetSiteSetupProgressQueryKey(locationId) });
        onStep(setupTabs[step.step - 1]);
      },
      onError: (e) => { setError(true); setMessage(e instanceof Error ? e.message : "Không thể lưu bước đang chọn."); },
    });
  };
  const saveVehicles = () => {
    updateVehicles.mutate({
      locationId,
      data: { assignments: models.map((model) => ({
        washModelId: model.washModelId,
        vehicleTypeCodes: (vehicleSelections[model.washModelId] ?? []).filter((code) =>
          model.supportedVehicleTypes.some((type) => type.typeCode === code)),
      })) },
    }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetLocationWashModelVehicleTypesQueryKey(locationId) });
        void client.invalidateQueries({ queryKey: getGetSiteSetupProgressQueryKey(locationId) });
        setError(false); setMessage("Đã lưu loại xe theo từng Wash Model.");
      },
      onError: (e) => { setError(true); setMessage(e instanceof Error ? e.message : "Không thể lưu tương thích phương tiện."); },
    });
  };
  const submitTemplate = () => {
    if (templateCode.trim().length < 2 || templateName.trim().length < 2) return;
    createTemplate.mutate({ data: {
      sourceLocationId: locationId,
      templateCode: templateCode.trim(),
      name: templateName.trim(),
      ...(templateDescription.trim() ? { description: templateDescription.trim() } : {}),
    } }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getListSiteConfigurationTemplatesQueryKey() });
        setTemplateCode(""); setTemplateName(""); setTemplateDescription("");
        setError(false); setMessage("Đã tạo phiên bản mẫu từ cấu hình hiện tại.");
      },
      onError: (e) => { setError(true); setMessage(e instanceof Error ? e.message : "Không thể lưu mẫu cấu hình."); },
    });
  };
  const apply = () => {
    if (!previewQuery.data?.canApply || !confirmApply) return;
    applyTemplate.mutate({ locationId, templateId, data: { confirmApplication: true } }, {
      onSuccess: (result) => {
        void client.invalidateQueries({ queryKey: getGetLocationConfigurationQueryKey(locationId) });
        void client.invalidateQueries({ queryKey: getGetLocationServiceAssignmentsQueryKey(locationId) });
        void client.invalidateQueries({ queryKey: getPreviewSiteConfigurationTemplateQueryKey(locationId, templateId) });
        void client.invalidateQueries({ queryKey: getGetSiteSetupProgressQueryKey(locationId) });
        setConfirmApply(false); setError(false);
        setMessage(`Đã áp dụng phiên bản ${result.version}: ${result.appliedSections.join(", ")}.`);
      },
      onError: (e) => { setError(true); setMessage(e instanceof Error ? e.message : "Không thể áp dụng mẫu."); },
    });
  };

  const messageView = message ? <div>{message && <p role={error ? "alert" : "status"} className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[10px] ${error ? "bg-[#fff3ef] text-[#995b4d]" : "bg-[#edf7f0] text-[#397765]"}`}><ChevronRight size={13} />{message}</p>}</div> : null;
  if (section === "vehicles") return <div>
          <section className="rounded-xl border border-[#e2eae5] bg-[#fbfdfb] p-4">
            <div className="flex items-start justify-between gap-3">
              <div><p className="flex items-center gap-2 font-mono text-[9px] font-semibold uppercase tracking-[.13em] text-[#558274]"><Tags size={13} /> Per-model vehicle fit</p><h3 className="mt-1 text-sm font-bold text-[#2e4946]">Loại xe tương thích</h3></div>
              <button type="button" onClick={saveVehicles} disabled={!models.length || updateVehicles.isPending || vehiclesQuery.isLoading} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[#276f68] px-3 text-[10px] font-bold text-white disabled:opacity-50"><Save size={12} />{updateVehicles.isPending ? "Đang lưu" : "Lưu lựa chọn"}</button>
            </div>
            {vehiclesQuery.isLoading ? <div className="mt-3 h-20 animate-pulse rounded-lg bg-[#eef3ef]" />
              : vehiclesQuery.isError ? <p className="mt-3 text-xs text-[#966052]">Không tải được cấu hình phương tiện. <button type="button" onClick={() => void vehiclesQuery.refetch()} className="font-semibold underline">Thử lại</button></p>
                : !models.length ? <p className="mt-3 rounded-lg border border-dashed border-[#d8e4dd] p-4 text-xs text-[#84948d]">Chưa có Wash Model được gán cho địa điểm.</p>
                  : <div className="mt-3 space-y-2">{models.map((model) => <div key={model.washModelId} className="rounded-lg border border-[#e5ece7] bg-white p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-1"><span className="text-xs font-semibold text-[#38524e]">{model.modelName}</span><code className="font-mono text-[9px] text-[#81918a]">{model.modelCode}</code></div>
                    <div className="mt-2 flex flex-wrap gap-1.5">{model.supportedVehicleTypes.map((vehicle) => {
                      const selected = (vehicleSelections[model.washModelId] ?? []).includes(vehicle.typeCode);
                      return <label key={vehicle.typeCode} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[10px] ${selected ? "border-[#a7d1bd] bg-[#eff8f1] text-[#397866]" : "border-[#e1e8e3] text-[#76857f]"}`}>
                        <input type="checkbox" checked={selected} onChange={(event) => setVehicleSelections((old) => ({ ...old, [model.washModelId]: event.target.checked ? [...(old[model.washModelId] ?? []), vehicle.typeCode] : (old[model.washModelId] ?? []).filter((code) => code !== vehicle.typeCode) }))} className="accent-[#357d69]" />
                        {vehicle.typeName}
                      </label>;
                    })}</div>
                  </div>)}</div>}
          </section>
    {messageView}
  </div>;
  if (section === "templates") return <div>
          <section className="rounded-xl border border-[#e2eae5] bg-[#fbfdfb] p-4">
            <div className="flex items-center gap-2 font-mono text-[9px] font-semibold uppercase tracking-[.13em] text-[#558274]"><FileStack size={13} /> Templates có phiên bản</div>
            <h3 className="mt-1 text-sm font-bold text-[#2e4946]">Xem trước & áp dụng an toàn</h3>
            <label className="mt-3 block text-[10px] font-semibold text-[#72847d]">Chọn mẫu</label>
            <select value={templateId} onChange={(event) => { setTemplateId(event.target.value); setConfirmApply(false); setMessage(""); }} className="mt-1 min-h-9 w-full rounded-lg border border-[#d5e2da] bg-white px-2 text-xs text-[#38524e]">
              <option value="">Chọn mẫu cấu hình</option>
              {(templatesQuery.data ?? []).filter((item) => item.status === "active").map((item) => <option key={item.id} value={item.id}>{item.name} · v{item.version}</option>)}
            </select>
            {templatesQuery.isLoading && <p className="mt-2 animate-pulse text-[10px] text-[#91a099]">Đang tải danh mục mẫu…</p>}
            {templatesQuery.isError && <p className="mt-2 text-[10px] text-[#9c6051]">Không tải được mẫu. <button type="button" onClick={() => void templatesQuery.refetch()} className="underline">Thử lại</button></p>}
            {previewQuery.isLoading && templateId && <div className="mt-3 h-20 animate-pulse rounded-lg bg-[#eef3ef]" />}
            {previewQuery.isError && templateId && <p className="mt-2 text-[10px] text-[#9c6051]">Không thể xem trước mẫu này.</p>}
            {previewQuery.data && <div className="mt-3 rounded-lg border border-[#dce8df] bg-white p-3">
              <div className="flex items-center justify-between gap-2"><strong className="text-xs text-[#38524e]">{previewQuery.data.name}</strong><span className="font-mono text-[9px] text-[#73857d]">v{previewQuery.data.version} · {previewQuery.data.templateCode}</span></div>
              <p className="mt-2 flex items-start gap-1.5 rounded-md border border-[#eadfbe] bg-[#fff9e9] p-2 text-[10px] leading-4 text-[#876f3f]"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{previewQuery.data.warning || "Kiểm tra cấu hình hiện có trước khi áp dụng."}</p>
              <div className="mt-2 flex flex-wrap gap-1">{previewQuery.data.sections.map((section) => <span key={section} className="rounded-full bg-[#eff5f0] px-2 py-1 text-[9px] text-[#5d796e]">{section}</span>)}</div>
              <p className="mt-2 text-[9px] text-[#84938c]">{previewQuery.data.hasExistingConfiguration ? "Địa điểm đã có cấu hình." : "Chưa có cấu hình hiện hữu."}</p>
              {previewQuery.data.canApply && <label className="mt-3 flex items-start gap-2 text-[10px] leading-4 text-[#4e6961]"><input type="checkbox" checked={confirmApply} onChange={(event) => setConfirmApply(event.target.checked)} className="mt-0.5 accent-[#357d69]" />Tôi đã xem trước các mục và xác nhận áp dụng lên địa điểm này.</label>}
              <button type="button" onClick={apply} disabled={!previewQuery.data.canApply || !confirmApply || applyTemplate.isPending} className="mt-3 inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#276f68] px-3 text-[10px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-45"><ShieldCheck size={13} />{applyTemplate.isPending ? "Đang áp dụng…" : "Áp dụng mẫu"}</button>
              {!previewQuery.data.canApply && <p className="mt-1 text-center text-[9px] text-[#9b7a53]">Mẫu hiện không đủ điều kiện áp dụng.</p>}
            </div>}
            {canCreateTemplate && <div className="mt-4 border-t border-[#e4ece7] pt-3">
              <p className="text-[10px] font-semibold text-[#536d64]">Lưu cấu hình hiện tại thành mẫu</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input value={templateCode} onChange={(e) => setTemplateCode(e.target.value)} placeholder="Mã mẫu" maxLength={50} className="min-h-8 rounded-md border border-[#d5e2da] px-2 text-[10px]" />
                <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Tên mẫu" maxLength={160} className="min-h-8 rounded-md border border-[#d5e2da] px-2 text-[10px]" />
              </div>
              <input value={templateDescription} onChange={(e) => setTemplateDescription(e.target.value)} placeholder="Mô tả (không bắt buộc)" maxLength={1000} className="mt-2 min-h-8 w-full rounded-md border border-[#d5e2da] px-2 text-[10px]" />
              <button type="button" onClick={submitTemplate} disabled={!locationId || templateCode.trim().length < 2 || templateName.trim().length < 2 || createTemplate.isPending} className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#cbded2] bg-white px-3 text-[10px] font-semibold text-[#47756a] disabled:opacity-50"><Save size={12} />Tạo phiên bản mẫu</button>
            </div>}
          </section>
    {messageView}
  </div>;
  if (section === "stepper") {
    const activeIndex = activeTab ? setupTabs.findIndex((tab) => tab === activeTab) : -1;
    return <nav aria-label="Các bước cấu hình trạm" className="rounded-2xl border border-[#d7e6df] bg-[#fffefa] p-3 shadow-[0_5px_22px_rgba(30,67,57,.05)]">
      <div className="mb-3 px-1">
        <div className="flex items-center justify-between text-[10px] font-semibold text-[#668078]"><span>Tiến độ cấu hình</span><span className="font-mono text-[#275e58]">{progress?.completionPercent ?? 0}%</span></div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#e5eee8]"><div className="h-full rounded-full bg-[#4fa183] transition-[width] duration-300" style={{ width: `${progress?.completionPercent ?? 0}%` }} /></div>
      </div>
      {progressQuery.isLoading ? <div className="space-y-2">{Array.from({ length: 10 }, (_, i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-[#edf3ef]" />)}</div>
        : progressQuery.isError ? <p className="rounded-lg bg-[#fff8f4] p-3 text-xs text-[#965d50]">Không tải được tiến độ. <button type="button" onClick={() => void progressQuery.refetch()} className="font-semibold underline">Thử lại</button></p>
          : <ol className="space-y-1">{steps.map((step, index) => {
            const active = index === activeIndex;
            const done = step.status === "complete";
            return <li key={step.step}><button type="button" onClick={() => chooseStep(step)} disabled={updateProgress.isPending}
              className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${active ? "bg-[#e6f3ec] shadow-[inset_3px_0_0_#32816e]" : "hover:bg-[#f2f7f4]"}`}
              aria-current={active ? "step" : undefined} data-testid={`setup-step-${step.step}`}>
              <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-bold ${done ? "bg-[#3f9277] text-white" : step.status === "blocked" ? "bg-[#f6e3dc] text-[#a35b49]" : active ? "bg-[#1d6867] text-white" : "bg-[#edf3ef] text-[#5c7a72]"}`}>{done ? <Check size={12} /> : step.step}</span>
              <span className="min-w-0"><span className={`block text-xs font-semibold ${active ? "text-[#1f4f4b]" : "text-[#3b5751]"}`}>{step.label}</span><span className="block text-[10px] text-[#7f938c]">{stepStatusLabel[step.status] ?? "Cần kiểm tra"}</span></span>
            </button></li>;
          })}</ol>}
    </nav>;
  }

  return (
    <section className="mb-5 overflow-hidden rounded-2xl border border-[#d7e6df] bg-[#fffefa] shadow-[0_5px_22px_rgba(30,67,57,.05)]" aria-label="Site Setup Center">
      <header className="flex flex-col gap-4 border-b border-[#e4ece7] bg-[linear-gradient(105deg,#eaf5ee,#f8faf5_76%)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#1d6867] text-white"><Gauge size={19} /></span>
          <div>
            <p className="font-mono text-[9px] font-semibold uppercase tracking-[.16em] text-[#4b8a79]">SITE SETUP CENTER · 10 STEPS</p>
            <h2 className="mt-1 text-lg font-bold tracking-tight text-[#233d3d]">{locationName}</h2>
            <p className="mt-1 text-xs text-[#758780]">Tiến độ cấu hình được lưu riêng; hoàn tất setup không đồng nghĩa với phê duyệt khai trương.</p>
          </div>
        </div>
        <div className="min-w-[190px] rounded-xl border border-[#d4e4da] bg-white/80 px-3 py-2">
          <div className="flex items-center justify-between text-[10px] font-semibold text-[#668078]"><span>Tiến độ lưu</span><span className="font-mono text-[#275e58]">{progress?.completionPercent ?? 0}%</span></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#e5eee8]"><div className="h-full rounded-full bg-[#4fa183] transition-[width] duration-300" style={{ width: `${progress?.completionPercent ?? 0}%` }} /></div>
          <p className="mt-1.5 text-[9px] text-[#9aa7a0]">{progress?.updatedAt ? `Cập nhật ${new Date(progress.updatedAt).toLocaleString("vi-VN")}` : "Chưa có mốc lưu"}</p>
        </div>
      </header>
      <div className="p-4 sm:p-5">
        {progressQuery.isLoading ? <div className="grid animate-pulse grid-cols-2 gap-2 sm:grid-cols-5">{Array.from({ length: 10 }, (_, i) => <div key={i} className="h-14 rounded-lg bg-[#edf3ef]" />)}</div>
          : progressQuery.isError ? <div className="rounded-lg border border-[#efd5ce] bg-[#fff8f4] p-3 text-xs text-[#965d50]"><p>Không tải được tiến độ setup.</p><button type="button" onClick={() => void progressQuery.refetch()} className="mt-2 font-semibold underline">Thử tải lại</button></div>
            : <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {steps.map((step) => <button key={step.step} type="button" onClick={() => chooseStep(step)} disabled={updateProgress.isPending}
                className={`group min-h-[74px] rounded-lg border px-2.5 py-2 text-left transition hover:-translate-y-0.5 ${step.step === progress?.currentStep ? "border-[#6fa99a] bg-[#eaf5ee] shadow-[inset_3px_0_0_#32816e]" : "border-[#e1eae5] bg-white hover:border-[#b6d2c5]"}`}
                aria-current={step.step === progress?.currentStep ? "step" : undefined} title={`${String(step.step).padStart(2, "0")} · ${step.label}`}>
                <span className="flex items-center justify-between gap-1"><span className="font-mono text-[9px] font-semibold text-[#548577]">{String(step.step).padStart(2, "0")}</span>{step.status === "complete" ? <Check size={12} className="text-[#388369]" /> : step.status === "blocked" ? <AlertTriangle size={12} className="text-[#b77b51]" /> : <Circle size={10} className="text-[#bdc9c1]" />}</span>
                <span className="mt-1 block truncate text-[10px] font-semibold text-[#3b5751]">{step.label}</span>
                <span className="block text-[9px] font-medium text-[#6f8980]">{stepStatusLabel[step.status] ?? "Cần kiểm tra"}</span>
                <span className="mt-0.5 line-clamp-2 text-[9px] leading-3 text-[#93a19a]" title={step.summary}>{step.summary || "Chưa có cảnh báo."}</span>
              </button>)}
            </div>}
        <div className="mt-4 grid gap-4 xl:grid-cols-[1.15fr_.85fr]">
          <section className="rounded-xl border border-[#e2eae5] bg-[#fbfdfb] p-4">
            <div className="flex items-start justify-between gap-3">
              <div><p className="flex items-center gap-2 font-mono text-[9px] font-semibold uppercase tracking-[.13em] text-[#558274]"><Tags size={13} /> Per-model vehicle fit</p><h3 className="mt-1 text-sm font-bold text-[#2e4946]">Loại xe tương thích</h3></div>
              <button type="button" onClick={saveVehicles} disabled={!models.length || updateVehicles.isPending || vehiclesQuery.isLoading} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[#276f68] px-3 text-[10px] font-bold text-white disabled:opacity-50"><Save size={12} />{updateVehicles.isPending ? "Đang lưu" : "Lưu lựa chọn"}</button>
            </div>
            {vehiclesQuery.isLoading ? <div className="mt-3 h-20 animate-pulse rounded-lg bg-[#eef3ef]" />
              : vehiclesQuery.isError ? <p className="mt-3 text-xs text-[#966052]">Không tải được cấu hình phương tiện. <button type="button" onClick={() => void vehiclesQuery.refetch()} className="font-semibold underline">Thử lại</button></p>
                : !models.length ? <p className="mt-3 rounded-lg border border-dashed border-[#d8e4dd] p-4 text-xs text-[#84948d]">Chưa có Wash Model được gán cho địa điểm.</p>
                  : <div className="mt-3 space-y-2">{models.map((model) => <div key={model.washModelId} className="rounded-lg border border-[#e5ece7] bg-white p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-1"><span className="text-xs font-semibold text-[#38524e]">{model.modelName}</span><code className="font-mono text-[9px] text-[#81918a]">{model.modelCode}</code></div>
                    <div className="mt-2 flex flex-wrap gap-1.5">{model.supportedVehicleTypes.map((vehicle) => {
                      const selected = (vehicleSelections[model.washModelId] ?? []).includes(vehicle.typeCode);
                      return <label key={vehicle.typeCode} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[10px] ${selected ? "border-[#a7d1bd] bg-[#eff8f1] text-[#397866]" : "border-[#e1e8e3] text-[#76857f]"}`}>
                        <input type="checkbox" checked={selected} onChange={(event) => setVehicleSelections((old) => ({ ...old, [model.washModelId]: event.target.checked ? [...(old[model.washModelId] ?? []), vehicle.typeCode] : (old[model.washModelId] ?? []).filter((code) => code !== vehicle.typeCode) }))} className="accent-[#357d69]" />
                        {vehicle.typeName}
                      </label>;
                    })}</div>
                  </div>)}</div>}
          </section>
          <section className="rounded-xl border border-[#e2eae5] bg-[#fbfdfb] p-4">
            <div className="flex items-center gap-2 font-mono text-[9px] font-semibold uppercase tracking-[.13em] text-[#558274]"><FileStack size={13} /> Templates có phiên bản</div>
            <h3 className="mt-1 text-sm font-bold text-[#2e4946]">Xem trước & áp dụng an toàn</h3>
            <label className="mt-3 block text-[10px] font-semibold text-[#72847d]">Chọn mẫu</label>
            <select value={templateId} onChange={(event) => { setTemplateId(event.target.value); setConfirmApply(false); setMessage(""); }} className="mt-1 min-h-9 w-full rounded-lg border border-[#d5e2da] bg-white px-2 text-xs text-[#38524e]">
              <option value="">Chọn mẫu cấu hình</option>
              {(templatesQuery.data ?? []).filter((item) => item.status === "active").map((item) => <option key={item.id} value={item.id}>{item.name} · v{item.version}</option>)}
            </select>
            {templatesQuery.isLoading && <p className="mt-2 animate-pulse text-[10px] text-[#91a099]">Đang tải danh mục mẫu…</p>}
            {templatesQuery.isError && <p className="mt-2 text-[10px] text-[#9c6051]">Không tải được mẫu. <button type="button" onClick={() => void templatesQuery.refetch()} className="underline">Thử lại</button></p>}
            {previewQuery.isLoading && templateId && <div className="mt-3 h-20 animate-pulse rounded-lg bg-[#eef3ef]" />}
            {previewQuery.isError && templateId && <p className="mt-2 text-[10px] text-[#9c6051]">Không thể xem trước mẫu này.</p>}
            {previewQuery.data && <div className="mt-3 rounded-lg border border-[#dce8df] bg-white p-3">
              <div className="flex items-center justify-between gap-2"><strong className="text-xs text-[#38524e]">{previewQuery.data.name}</strong><span className="font-mono text-[9px] text-[#73857d]">v{previewQuery.data.version} · {previewQuery.data.templateCode}</span></div>
              <p className="mt-2 flex items-start gap-1.5 rounded-md border border-[#eadfbe] bg-[#fff9e9] p-2 text-[10px] leading-4 text-[#876f3f]"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{previewQuery.data.warning || "Kiểm tra cấu hình hiện có trước khi áp dụng."}</p>
              <div className="mt-2 flex flex-wrap gap-1">{previewQuery.data.sections.map((section) => <span key={section} className="rounded-full bg-[#eff5f0] px-2 py-1 text-[9px] text-[#5d796e]">{section}</span>)}</div>
              <p className="mt-2 text-[9px] text-[#84938c]">{previewQuery.data.hasExistingConfiguration ? "Địa điểm đã có cấu hình." : "Chưa có cấu hình hiện hữu."}</p>
              {previewQuery.data.canApply && <label className="mt-3 flex items-start gap-2 text-[10px] leading-4 text-[#4e6961]"><input type="checkbox" checked={confirmApply} onChange={(event) => setConfirmApply(event.target.checked)} className="mt-0.5 accent-[#357d69]" />Tôi đã xem trước các mục và xác nhận áp dụng lên địa điểm này.</label>}
              <button type="button" onClick={apply} disabled={!previewQuery.data.canApply || !confirmApply || applyTemplate.isPending} className="mt-3 inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#276f68] px-3 text-[10px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-45"><ShieldCheck size={13} />{applyTemplate.isPending ? "Đang áp dụng…" : "Áp dụng mẫu"}</button>
              {!previewQuery.data.canApply && <p className="mt-1 text-center text-[9px] text-[#9b7a53]">Mẫu hiện không đủ điều kiện áp dụng.</p>}
            </div>}
            {canCreateTemplate && <div className="mt-4 border-t border-[#e4ece7] pt-3">
              <p className="text-[10px] font-semibold text-[#536d64]">Lưu cấu hình hiện tại thành mẫu</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <input value={templateCode} onChange={(e) => setTemplateCode(e.target.value)} placeholder="Mã mẫu" maxLength={50} className="min-h-8 rounded-md border border-[#d5e2da] px-2 text-[10px]" />
                <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Tên mẫu" maxLength={160} className="min-h-8 rounded-md border border-[#d5e2da] px-2 text-[10px]" />
              </div>
              <input value={templateDescription} onChange={(e) => setTemplateDescription(e.target.value)} placeholder="Mô tả (không bắt buộc)" maxLength={1000} className="mt-2 min-h-8 w-full rounded-md border border-[#d5e2da] px-2 text-[10px]" />
              <button type="button" onClick={submitTemplate} disabled={!locationId || templateCode.trim().length < 2 || templateName.trim().length < 2 || createTemplate.isPending} className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#cbded2] bg-white px-3 text-[10px] font-semibold text-[#47756a] disabled:opacity-50"><Save size={12} />Tạo phiên bản mẫu</button>
            </div>}
          </section>
        </div>
        {message && <p role={error ? "alert" : "status"} className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[10px] ${error ? "bg-[#fff3ef] text-[#995b4d]" : "bg-[#edf7f0] text-[#397765]"}`}><ChevronRight size={13} />{message}</p>}
      </div>
    </section>
  );
}
