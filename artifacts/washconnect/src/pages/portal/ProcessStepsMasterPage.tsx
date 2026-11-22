import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListServiceStepsQueryKey,
  useCreateServiceStep,
  useListServiceSteps,
  useUpdateServiceStep,
  type ServiceStep,
} from "@workspace/api-client-react";
import { Activity, Droplets, Pencil, Plus, Search, ShieldCheck } from "lucide-react";
import {
  ActionButton,
  Dialog,
  Feedback,
  FormField,
  Module,
  PageHeading,
  Panel,
  QueryState,
  SubmitLabel,
  errorText,
  textInputClass,
} from "@/components/portal/PortalPrimitives";

type StepForm = {
  name: string;
  nameVi: string;
  code: string;
  deviceCode: string;
  pricePerMinute: string;
  sequence: string;
  icon: string;
  description: string;
};

const emptyForm: StepForm = {
  name: "",
  nameVi: "",
  code: "",
  deviceCode: "",
  pricePerMinute: "0",
  sequence: "1",
  icon: "",
  description: "",
};

const money = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

function formFromStep(step: ServiceStep): StepForm {
  return {
    name: step.name,
    nameVi: step.nameVi,
    code: step.code,
    deviceCode: step.deviceCode,
    pricePerMinute: String(step.pricePerMinute),
    sequence: String(step.sequence),
    icon: step.icon ?? "",
    description: step.description ?? "",
  };
}

export function ProcessStepsMasterPage() {
  const queryClient = useQueryClient();
  const stepsQuery = useListServiceSteps({
    query: { queryKey: getListServiceStepsQueryKey() },
  });
  const createStep = useCreateServiceStep();
  const updateStep = useUpdateServiceStep();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<ServiceStep | null>(null);
  const [form, setForm] = useState<StepForm>(emptyForm);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [feedbackError, setFeedbackError] = useState(false);
  const steps = stepsQuery.data ?? [];
  const visibleSteps = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return [...steps]
      .sort((a, b) => a.sequence - b.sequence || a.id - b.id)
      .filter((step) =>
        `${step.name} ${step.nameVi} ${step.code} ${step.deviceCode} ${step.description ?? ""}`
          .toLowerCase()
          .includes(needle),
      );
  }, [search, steps]);
  const averagePrice = steps.length
    ? steps.reduce((total, step) => total + step.pricePerMinute, 0) / steps.length
    : 0;
  const distinctDevices = new Set(steps.map((step) => step.deviceCode)).size;
  const saving = createStep.isPending || updateStep.isPending;

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm, sequence: String(steps.length + 1) });
    setFeedback("");
    setDialogOpen(true);
  };

  const openEdit = (step: ServiceStep) => {
    setEditing(step);
    setForm(formFromStep(step));
    setFeedback("");
    setDialogOpen(true);
  };

  const closeDialog = () => {
    if (saving) return;
    setDialogOpen(false);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback("");
    const data = {
      name: form.name.trim(),
      nameVi: form.nameVi.trim(),
      deviceCode: form.deviceCode.trim(),
      pricePerMinute: Number(form.pricePerMinute),
      sequence: Number(form.sequence),
      icon: form.icon.trim() || null,
      description: form.description.trim() || null,
    };
    const onSuccess = () => {
      void queryClient.invalidateQueries({ queryKey: getListServiceStepsQueryKey() });
      setDialogOpen(false);
      setFeedback(editing ? "Đã cập nhật công đoạn." : "Đã thêm công đoạn vào danh mục.");
      setFeedbackError(false);
    };
    const onError = (error: unknown) => {
      setFeedback(`Không thể lưu công đoạn. ${errorText(error)}`);
      setFeedbackError(true);
    };

    if (editing) {
      updateStep.mutate({ id: editing.id, data }, { onSuccess, onError });
      return;
    }
    createStep.mutate(
      { data: { ...data, code: form.code.trim().toLowerCase() } },
      { onSuccess, onError },
    );
  };

  return (
    <Module>
      <PageHeading
        eyebrow="Configuration / Operations / Master Data"
        title="Process Steps"
        description="Danh mục công đoạn dùng chung cho quy trình rửa: tên, mã gọi thiết bị, đơn giá theo phút và thứ tự thực hiện. Thay đổi tại đây được lưu trực tiếp vào hệ thống."
        action={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#176c70] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#105b60]"
            data-testid="button-create-process-step"
          >
            <Plus className="h-4 w-4" />
            Thêm công đoạn
          </button>
        }
      />

      {feedback && <div className="mb-4"><Feedback message={feedback} error={feedbackError} /></div>}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Metric label="Tổng công đoạn" value={steps.length} detail="Bản ghi trong danh mục dùng chung" icon={Droplets} />
        <Metric label="Mã thiết bị" value={distinctDevices} detail="Mã thiết bị được gọi trong quy trình" icon={Activity} />
        <Metric label="Giá trung bình" value={`${money.format(averagePrice)} ₫/phút`} detail="Mức tham khảo từ các công đoạn" icon={ShieldCheck} />
      </div>

      <Panel>
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#304649]">Danh mục công đoạn</h2>
            <p className="mt-1 text-xs text-[#82918f]">{visibleSteps.length} / {steps.length} công đoạn · sắp theo thứ tự vận hành</p>
          </div>
          <label className="relative block sm:w-72">
            <Search className="absolute left-3 top-3 h-4 w-4 text-[#8ba09a]" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className={`${textInputClass()} pl-9`}
              placeholder="Tìm tên, mã hoặc thiết bị…"
              aria-label="Tìm công đoạn"
              data-testid="input-search-process-steps"
            />
          </label>
        </div>
        {stepsQuery.isLoading ? (
          <QueryState loading onRetry={() => void stepsQuery.refetch()} />
        ) : stepsQuery.isError ? (
          <QueryState loading={false} error={stepsQuery.error} onRetry={() => void stepsQuery.refetch()} />
        ) : !visibleSteps.length ? (
          <QueryState loading={false} onRetry={() => void stepsQuery.refetch()} empty emptyTitle={search ? "Không tìm thấy công đoạn phù hợp" : "Danh mục chưa có công đoạn"} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead>
                <tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]">
                  <th className="px-5 py-3">Thứ tự</th>
                  <th className="px-5 py-3">Công đoạn</th>
                  <th className="px-5 py-3">Mã danh mục</th>
                  <th className="px-5 py-3">Mã thiết bị</th>
                  <th className="px-5 py-3 text-right">Giá / phút</th>
                  <th className="px-5 py-3">Mô tả</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf1ef]">
                {visibleSteps.map((step) => (
                  <tr key={step.id} data-testid={`process-step-row-${step.code}`} className="hover:bg-[#fbfdfb]">
                    <td className="px-5 py-4 font-mono text-xs font-semibold text-[#718481]">{String(step.sequence).padStart(2, "0")}</td>
                    <td className="px-5 py-4">
                      <p className="text-sm font-semibold text-[#304649]">{step.nameVi}</p>
                      <p className="mt-1 text-xs text-[#82918f]">{step.name}</p>
                    </td>
                    <td className="px-5 py-4 font-mono text-xs text-[#718481]">{step.code}</td>
                    <td className="px-5 py-4 font-mono text-xs text-[#718481]">{step.deviceCode}</td>
                    <td className="px-5 py-4 text-right text-xs font-semibold text-[#405b58]">{money.format(step.pricePerMinute)} ₫</td>
                    <td className="max-w-xs px-5 py-4 text-xs leading-5 text-[#718481]">{step.description || "—"}</td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(step)}
                        className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]"
                        data-testid={`button-edit-process-step-${step.code}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />Sửa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#dce8e3] bg-white px-4 py-3 text-[11px] leading-5 text-[#718481]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#438b79]" />
        <p>Mã danh mục được giữ cố định sau khi tạo để không làm đứt liên kết hiện có. Xóa công đoạn chưa khả dụng vì thứ tự và mã bước có thể đang được tham chiếu bởi cấu hình hoặc thiết bị.</p>
      </div>

      {dialogOpen && (
        <Dialog title={editing ? "Cập nhật công đoạn" : "Thêm công đoạn"} onClose={closeDialog}>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Tên tiếng Việt">
                <input required minLength={2} maxLength={100} value={form.nameVi} onChange={(event) => setForm({ ...form, nameVi: event.target.value })} className={textInputClass()} placeholder="Rửa bọt tuyết" data-testid="input-process-step-name-vi" />
              </FormField>
              <FormField label="Tên quốc tế">
                <input required minLength={2} maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={textInputClass()} placeholder="Foam wash" data-testid="input-process-step-name" />
              </FormField>
            </div>
            {editing ? (
              <FormField label="Mã danh mục" hint="Mã này không thay đổi để giữ nguyên tham chiếu với quy trình hiện có.">
                <input value={form.code} readOnly className={`${textInputClass()} bg-[#f2f7f5] font-mono`} data-testid="input-process-step-code" />
              </FormField>
            ) : (
              <FormField label="Mã danh mục" hint="Chỉ dùng chữ thường, số và dấu gạch dưới; mã sẽ cố định sau khi tạo.">
                <input required minLength={2} maxLength={50} pattern="[a-z0-9_]+" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })} className={`${textInputClass()} font-mono`} placeholder="foam_wash" data-testid="input-process-step-code" />
              </FormField>
            )}
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Mã thiết bị">
                <input required minLength={2} maxLength={80} pattern="[A-Za-z0-9_-]+" value={form.deviceCode} onChange={(event) => setForm({ ...form, deviceCode: event.target.value })} className={`${textInputClass()} font-mono`} placeholder="FOAM" data-testid="input-process-step-device-code" />
              </FormField>
              <FormField label="Giá mỗi phút (₫)">
                <input required type="number" min="0" max="99999999" step="0.01" value={form.pricePerMinute} onChange={(event) => setForm({ ...form, pricePerMinute: event.target.value })} className={textInputClass()} data-testid="input-process-step-price" />
              </FormField>
              <FormField label="Thứ tự">
                <input required type="number" min="1" max="9999" step="1" value={form.sequence} onChange={(event) => setForm({ ...form, sequence: event.target.value })} className={textInputClass()} data-testid="input-process-step-sequence" />
              </FormField>
            </div>
            <FormField label="Icon (tùy chọn)">
              <input maxLength={80} value={form.icon} onChange={(event) => setForm({ ...form, icon: event.target.value })} className={textInputClass()} placeholder="droplets" data-testid="input-process-step-icon" />
            </FormField>
            <FormField label="Mô tả">
              <textarea maxLength={1000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className={`${textInputClass()} h-auto py-2`} placeholder="Mô tả công đoạn và lưu ý vận hành" data-testid="input-process-step-description" />
            </FormField>
            {feedbackError && <Feedback message={feedback} error />}
            <div className="flex justify-end gap-2">
              <ActionButton kind="secondary" onClick={closeDialog} disabled={saving}>Hủy</ActionButton>
              <ActionButton type="submit" disabled={saving} testId="button-save-process-step"><SubmitLabel pending={saving}>{editing ? "Lưu thay đổi" : "Tạo công đoạn"}</SubmitLabel></ActionButton>
            </div>
          </form>
        </Dialog>
      )}
    </Module>
  );
}

function Metric({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  detail: string;
  icon: typeof Droplets;
}) {
  return (
    <Panel className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.13em] text-[#84938f]">{label}</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-[#2e4848]">{value}</p>
          <p className="mt-1 text-[10px] text-[#879591]">{detail}</p>
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#eaf4ef] text-[#438b79]"><Icon className="h-4 w-4" /></span>
      </div>
    </Panel>
  );
}
