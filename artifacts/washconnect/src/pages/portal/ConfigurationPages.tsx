import { useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import {
  getListAuditLogsQueryKey,
  getListWashModelsQueryKey,
  useCreateWashModel,
  useListAuditLogs,
  useListWashModels,
  useUpdateWashModel,
  type WashModel,
  type ListAuditLogsParams,
} from "@workspace/api-client-react";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronRight,
  Clock3,
  Droplets,
  MapPin,
  Pencil,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  UsersRound,
  Wrench,
} from "lucide-react";
import { configurationMenuGroups, getConfigurationItemByPath } from "@/lib/configurationMenu";
import { ActionButton, Dialog, Feedback, FormField, Module, PageHeading, Panel, QueryState, SubmitLabel, errorText, textInputClass } from "@/components/portal/PortalPrimitives";
import { ProcessStepsMasterPage } from "./ProcessStepsMasterPage";

type ModelTab = "overview" | "services" | "workflow" | "requirements" | "pricing" | "sites" | "performance" | "history";
const modelTabs: { id: ModelTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "services", label: "Services" },
  { id: "workflow", label: "Workflow" },
  { id: "requirements", label: "Requirements" },
  { id: "pricing", label: "Pricing Reference" },
  { id: "sites", label: "Assigned Sites" },
  { id: "performance", label: "Performance" },
  { id: "history", label: "History" },
];

function PrototypeNotice() {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-[#eadfb9] bg-[#fffbec] px-4 py-3 text-xs text-[#74632c]" data-testid="configuration-prototype-notice">
      <Sparkles className="h-4 w-4 shrink-0" />
      <span><strong>Dữ liệu minh họa.</strong> Các màn hình cấu hình mới hiện là prototype, chưa đọc hoặc ghi dữ liệu hệ thống.</span>
    </div>
  );
}

export function WashModelListPage() {
  const client = useQueryClient();
  const modelsQuery = useListWashModels({ query: { queryKey: getListWashModelsQueryKey() } });
  const create = useCreateWashModel();
  const update = useUpdateWashModel();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [editing, setEditing] = useState<WashModel | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [modelCode, setModelCode] = useState("");
  const [modelName, setModelName] = useState("");
  const [description, setDescription] = useState("");
  const [modelStatus, setModelStatus] = useState<"active" | "suspended">("active");
  const [feedback, setFeedback] = useState("");
  const [feedbackError, setFeedbackError] = useState(false);
  const models = modelsQuery.data ?? [];
  const visibleModels = useMemo(() => models.filter((model) => {
    const matchesSearch = `${model.modelName} ${model.modelCode} ${model.description}`.toLowerCase().includes(search.trim().toLowerCase());
    return matchesSearch && (status === "all" || model.status === status);
  }), [models, search, status]);
  const activeCount = models.filter((model) => model.status === "active").length;

  const openCreate = () => {
    setEditing(null);
    setModelCode("");
    setModelName("");
    setDescription("");
    setModelStatus("active");
    setFeedback("");
    setDialogOpen(true);
  };

  const openEdit = (model: WashModel) => {
    setEditing(model);
    setModelCode(model.modelCode);
    setModelName(model.modelName);
    setDescription(model.description);
    setModelStatus(model.status);
    setFeedback("");
    setDialogOpen(true);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback("");
    const onSuccess = () => {
      void client.invalidateQueries({ queryKey: getListWashModelsQueryKey() });
      setDialogOpen(false);
      setFeedback(editing ? "Đã cập nhật mô hình." : "Đã tạo mô hình.");
      setFeedbackError(false);
    };
    const onError = (error: unknown) => {
      setFeedback(`Không thể lưu mô hình. ${errorText(error)}`);
      setFeedbackError(true);
    };
    if (editing) {
      update.mutate({ id: editing.id, data: { modelName: modelName.trim(), description: description.trim(), status: modelStatus } }, { onSuccess, onError });
    } else {
      create.mutate({ data: { modelCode: modelCode.trim().toUpperCase(), modelName: modelName.trim(), description: description.trim() } }, { onSuccess, onError });
    }
  };

  return (
    <Module>
      <PageHeading
        eyebrow="Configuration / Wash Models"
        title="Wash Models"
        description="Danh mục mô hình rửa xe chuẩn, được quản lý tập trung và dùng để cấu hình phạm vi áp dụng tại từng trạm."
        action={<button type="button" onClick={openCreate} className="inline-flex items-center gap-2 rounded-lg bg-[#176c70] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#105b60]" data-testid="button-create-wash-model"><Plus className="h-4 w-4" />Thêm mô hình</button>}
      />
      {feedback && <div className="mb-4"><Feedback message={feedback} error={feedbackError} /></div>}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Total models" value={String(models.length).padStart(2, "0")} detail="Bản ghi đang lưu trong hệ thống" icon={Droplets} />
        <Metric label="Active" value={String(activeCount).padStart(2, "0")} detail="Có thể được chọn khi cấu hình trạm" icon={BadgeCheck} />
        <Metric label="Suspended" value={String(models.length - activeCount).padStart(2, "0")} detail="Được giữ lại cho lịch sử" icon={Settings2} />
        <Metric label="Descriptions" value={String(models.filter((model) => model.description.trim()).length).padStart(2, "0")} detail="Bản ghi có mô tả" icon={ShieldCheck} />
      </div>
      <Panel>
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="text-sm font-semibold text-[#304649]">Wash Model List</h2><p className="mt-1 text-xs text-[#82918f]">{visibleModels.length} mô hình theo bộ lọc hiện tại</p></div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative block sm:w-64"><Search className="absolute left-3 top-3 h-4 w-4 text-[#8ba09a]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm model, mã, loại…" aria-label="Tìm mô hình rửa" data-testid="input-search-wash-models" /></label>
            <select value={status} onChange={(event) => setStatus(event.target.value)} className={`${textInputClass()} sm:w-40`} aria-label="Lọc trạng thái mô hình">
              <option value="all">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option>
            </select>
          </div>
        </div>
        {modelsQuery.isLoading ? <QueryState loading onRetry={() => void modelsQuery.refetch()} />
          : modelsQuery.isError ? <QueryState loading={false} error={modelsQuery.error} onRetry={() => void modelsQuery.refetch()} />
            : <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleModels.map((model) => (
            <article key={model.id} className="rounded-xl border border-[#e0eae6] bg-[#fffefa] p-4 transition hover:border-[#a9cec1] hover:shadow-[0_8px_24px_rgba(29,77,68,.08)]" data-testid={`wash-model-card-${model.modelCode}`}>
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf4ef] text-[#398477]"><Droplets className="h-5 w-5" /></span>
                <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.1em] ${model.status === "active" ? "bg-[#edf7f0] text-[#3d8060]" : "bg-[#f8edeb] text-[#975d51]"}`}>{model.status}</span>
              </div>
              <h3 className="mt-4 text-sm font-semibold text-[#304649]">{model.modelName}</h3>
              <p className="mt-1 font-mono text-[10px] text-[#82918f]">{model.modelCode}</p>
              <p className="mt-3 min-h-10 text-xs leading-5 text-[#718481]">{model.description || "Chưa có mô tả."}</p>
              <div className="mt-3 flex items-center justify-between border-t border-[#edf1ef] pt-3">
                <Link href={`/configuration/wash-models/${model.modelCode}`} className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#398477]" data-testid={`link-wash-model-360-${model.modelCode}`}>Mở hồ sơ 360 <ArrowUpRight className="h-3.5 w-3.5" /></Link>
                <button type="button" onClick={() => openEdit(model)} className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[10px] font-semibold text-[#477b77] hover:bg-[#eef6f3]" data-testid={`button-edit-wash-model-${model.modelCode}`}><Pencil className="h-3 w-3" />Sửa</button>
              </div>
            </article>
          ))}
          {!visibleModels.length && <div className="col-span-full rounded-xl border border-dashed border-[#d8e5df] py-12 text-center text-sm text-[#82918f]">Không tìm thấy mô hình phù hợp.</div>}
        </div>}
      </Panel>
      <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#dce8e3] bg-white px-4 py-3 text-[11px] leading-5 text-[#718481]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#438b79]" /><p>Mô hình nền tảng được lưu từ API. Việc gán mô hình cho trạm vẫn được thực hiện trong <Link href="/locations" className="font-semibold text-[#398477]">danh sách trạm</Link>; mapping dịch vụ và checklist chi tiết chưa có trường lưu riêng.</p></div>
      {dialogOpen && <Dialog title={editing ? "Cập nhật mô hình rửa" : "Tạo mô hình rửa"} onClose={() => setDialogOpen(false)}>
        <form onSubmit={submit} className="space-y-4">
          {editing ? <div className="rounded-lg bg-[#f2f7f5] px-3 py-2 font-mono text-xs text-[#718481]">{editing.modelCode}</div> : <FormField label="Mã mô hình"><input value={modelCode} onChange={(event) => setModelCode(event.target.value.toUpperCase())} required minLength={2} maxLength={50} className={`${textInputClass()} font-mono uppercase`} placeholder="MANUAL-WASH" data-testid="input-wash-model-code" /></FormField>}
          <FormField label="Tên mô hình"><input value={modelName} onChange={(event) => setModelName(event.target.value)} required minLength={2} maxLength={200} className={textInputClass()} placeholder="Rửa xe thủ công" data-testid="input-wash-model-name" /></FormField>
          <FormField label="Mô tả"><textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1000} rows={4} className={textInputClass()} placeholder="Mô tả phạm vi và cách thức vận hành" data-testid="input-wash-model-description" /></FormField>
          {editing && <FormField label="Trạng thái"><select value={modelStatus} onChange={(event) => setModelStatus(event.target.value as "active" | "suspended")} className={textInputClass()} data-testid="select-wash-model-status"><option value="active">Đang hoạt động</option><option value="suspended">Tạm ngưng</option></select></FormField>}
          {feedbackError && <Feedback message={feedback} error />}
          <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setDialogOpen(false)}>Hủy</ActionButton><ActionButton type="submit" disabled={create.isPending || update.isPending} testId="button-save-wash-model"><SubmitLabel pending={create.isPending || update.isPending}>{editing ? "Lưu thay đổi" : "Tạo mô hình"}</SubmitLabel></ActionButton></div>
        </form>
      </Dialog>}
    </Module>
  );
}

export function WashModelsRoute() {
  const params = useParams<{ view: string }>();
  const view = params.view ?? "";
  const item = getConfigurationItemByPath("wash-models", view);
  if (item) return <ConfigurationModulePage category="wash-models" slug={view} />;
  return <WashModel360Page modelCode={view} />;
}

export function WashModel360Page({ modelCode }: { modelCode: string }) {
  const modelsQuery = useListWashModels({ query: { queryKey: getListWashModelsQueryKey() } });
  const [tab, setTab] = useState<ModelTab>("overview");
  const model = modelsQuery.data?.find((item) => item.modelCode.toLowerCase() === modelCode.toLowerCase());
  const historyParams: ListAuditLogsParams = { module: "tenancy", q: model?.id ?? modelCode, limit: 25, offset: 0 };
  const historyQuery = useListAuditLogs(historyParams, {
    query: { queryKey: getListAuditLogsQueryKey(historyParams), enabled: Boolean(model) },
  });
  if (modelsQuery.isLoading) return <Module><Panel><QueryState loading onRetry={() => void modelsQuery.refetch()} /></Panel></Module>;
  if (modelsQuery.isError) return <Module><Panel><QueryState loading={false} error={modelsQuery.error} onRetry={() => void modelsQuery.refetch()} /></Panel></Module>;
  if (!model) return <Module><PageHeading eyebrow="Configuration / Wash Models" title="Không tìm thấy mô hình" description={`Không có mô hình mang mã ${modelCode}.`} /><Link href="/configuration/wash-models" className="text-sm font-semibold text-[#28776d]">Quay lại danh sách</Link></Module>;

  return (
    <Module>
      <div className="mb-5"><Link href="/configuration/wash-models" className="inline-flex items-center gap-2 text-xs font-semibold text-[#4b7f75] hover:text-[#215e59]"><ArrowLeft className="h-4 w-4" />Back to Wash Models</Link></div>
      <PageHeading
        eyebrow="Configuration / Wash Models / 360"
        title={`${model.modelName} — Model 360`}
        description={`${model.modelCode} · Hồ sơ mô hình chuẩn, cấu hình đang được lưu và các màn hình vận hành liên quan.`}
        action={<span className={`rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.1em] ${model.status === "active" ? "bg-[#edf7f0] text-[#3d8060]" : "bg-[#f8edeb] text-[#975d51]"}`}>{model.status}</span>}
      />
      <div className="mb-5 overflow-x-auto border-b border-[#dce7e3]">
        <nav className="flex min-w-max gap-1" aria-label="Wash Model 360 tabs" role="tablist">
          {modelTabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`border-b-2 px-3 py-3 text-xs font-semibold transition ${tab === item.id ? "border-[#338579] text-[#26786e]" : "border-transparent text-[#7b8b87] hover:text-[#456c67]"}`} data-testid={`tab-wash-model-${item.id}`}>{item.label}</button>)}
        </nav>
      </div>
      {tab === "overview" && <div className="grid gap-4 lg:grid-cols-[1.2fr_.8fr]">
        <Panel className="p-5"><h2 className="text-sm font-semibold text-[#304649]">Model definition</h2><div className="mt-4 grid gap-4 sm:grid-cols-2"><Detail label="Model code" value={model.modelCode} /><Detail label="Model name" value={model.modelName} /><Detail label="Description" value={model.description || "Chưa có mô tả"} /><Detail label="Status" value={model.status} /><Detail label="Record ID" value={model.id} /><Detail label="Updated" value={model.updatedAt ? new Date(model.updatedAt).toLocaleString("vi-VN") : "Chưa có dấu thời gian"} /></div></Panel>
        <Panel className="p-5"><h2 className="text-sm font-semibold text-[#304649]">Related configuration</h2><p className="mt-1 text-xs leading-5 text-[#82918f]">Các quan hệ dưới đây được quản lý ở danh mục hoặc tại từng trạm; API mô hình chưa lưu mapping dịch vụ, quy trình, thiết bị hay KPI theo model.</p><div className="mt-4 space-y-2"><Link href="/service-catalog" className="flex items-center justify-between rounded-lg border border-[#e5ece8] p-3 text-xs font-semibold text-[#415d59] hover:bg-[#f5faf7]">Danh mục dịch vụ <ArrowUpRight className="h-4 w-4" /></Link><Link href="/location-setup" className="flex items-center justify-between rounded-lg border border-[#e5ece8] p-3 text-xs font-semibold text-[#415d59] hover:bg-[#f5faf7]">Cấu hình mô hình theo trạm <ArrowUpRight className="h-4 w-4" /></Link><Link href="/reports" className="flex items-center justify-between rounded-lg border border-[#e5ece8] p-3 text-xs font-semibold text-[#415d59] hover:bg-[#f5faf7]">Báo cáo mạng lưới <ArrowUpRight className="h-4 w-4" /></Link></div></Panel>
      </div>}
      {["services", "workflow", "requirements", "pricing", "sites", "performance"].includes(tab) && <Panel className="p-5"><h2 className="text-sm font-semibold text-[#304649]">{modelTabs.find((item) => item.id === tab)?.label}</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-[#718481]">{tab === "services" ? "Chưa có quan hệ service-model được lưu trong API. Danh mục dịch vụ chuẩn có thể xem riêng; không hiển thị dịch vụ giả lập cho mô hình." : tab === "workflow" ? "Quy trình vận hành hiện được cấu hình theo địa điểm, chưa có workflow template gắn trực tiếp với wash model." : tab === "requirements" ? "Backend chưa lưu bộ yêu cầu thiết bị, nhân sự hoặc khoang theo mô hình này." : tab === "pricing" ? "Giá dịch vụ được quản lý trong hệ thống dịch vụ và thanh toán; chưa có tham chiếu giá gắn trực tiếp với wash model." : tab === "sites" ? "Việc phân công mô hình được quản lý theo từng địa điểm. Mở cấu hình trạm để xem và cập nhật danh sách áp dụng." : "Báo cáo hiện tổng hợp theo đối tác/trạm, chưa có chỉ số hiệu suất theo wash model."}</p><div className="mt-4 flex flex-wrap gap-2"><Link href={tab === "services" ? "/service-catalog" : tab === "sites" || tab === "workflow" || tab === "requirements" ? "/location-setup" : tab === "pricing" ? "/sales/orders" : "/reports"} className="inline-flex items-center gap-2 rounded-lg border border-[#cbdad7] px-3 py-2 text-xs font-semibold text-[#31575a] hover:bg-[#eff7f4]">Mở module liên quan <ArrowUpRight className="h-3.5 w-3.5" /></Link></div></Panel>}
      {tab === "history" && <Panel className="overflow-hidden"><div className="border-b border-[#e4ece9] px-5 py-4"><h2 className="text-sm font-semibold text-[#304649]">Configuration history</h2><p className="mt-1 text-xs text-[#82918f]">Sự kiện backend hiện có liên quan đến bản ghi này.</p></div>{historyQuery.isLoading ? <QueryState loading onRetry={() => void historyQuery.refetch()} /> : historyQuery.isError ? <QueryState loading={false} error={historyQuery.error} onRetry={() => void historyQuery.refetch()} /> : historyQuery.data?.items.length ? <div className="divide-y divide-[#edf1ef]">{historyQuery.data.items.map((entry) => <div key={entry.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3" data-testid={`wash-model-history-${entry.id}`}><div><p className="text-xs font-semibold text-[#405a58]">{entry.action} · {entry.entityType}</p><p className="mt-1 text-[10px] text-[#8a9995]">{entry.actorName} · {new Date(entry.createdAt).toLocaleString("vi-VN")}</p></div><span className="font-mono text-[9px] text-[#82918f]">{entry.entityId}</span></div>)}</div> : <div className="px-5 py-10 text-center text-xs text-[#82918f]">Chưa có sự kiện audit nào gắn trực tiếp với mã bản ghi này.</div>}</Panel>}
    </Module>
  );
}

export function ConfigurationModulePage({ category, slug }: { category: string; slug: string }) {
  if (category === "operations-configuration" && slug === "process-steps") {
    return <ProcessStepsMasterPage />;
  }
  const item = getConfigurationItemByPath(category, slug);
  const [search, setSearch] = useState("");
  if (!item) {
    return <Module><PageHeading eyebrow="Configuration" title="Menu chưa được cấu hình" description="Không tìm thấy màn hình cấu hình này." /><Link href="/configuration/wash-models" className="text-sm font-semibold text-[#28776d]">Quay lại Configuration</Link></Module>;
  }
  const records = item.records?.length ? item.records : ["Tùy chọn mặc định", "Giá trị theo phạm vi", "Cấu hình đang áp dụng"];
  const rows = records.map((name, index) => ({
    code: `${slug.slice(0, 3).toUpperCase()}-${String(index + 1).padStart(3, "0")}`,
    name,
    scope: index === 0 ? "Toàn hệ thống" : index === 1 ? "Theo đối tác / trạm" : "Theo hiệu lực",
    status: index === records.length - 1 && records.length > 2 ? "Draft" : "Active",
  }));
  const visibleRows = rows.filter((row) => `${row.code} ${row.name} ${row.scope}`.toLowerCase().includes(search.trim().toLowerCase()));
  const fields = ["Mã cấu hình", "Tên hiển thị", "Phạm vi áp dụng", "Ngày hiệu lực", "Trạng thái"];
  return (
    <Module>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[.14em] text-[#80928e]">
        <Link href="/configuration/wash-models" className="hover:text-[#28776d]">Configuration</Link><ChevronRight className="h-3 w-3" />
        <span>{configurationMenuGroups.find((group) => group.id === category)?.label ?? category}</span><ChevronRight className="h-3 w-3" /><span className="text-[#28776d]">{item.label}</span>
      </div>
      <PageHeading eyebrow={`Configuration / ${configurationMenuGroups.find((group) => group.id === category)?.label ?? category}`} title={item.label} description={item.description} />
      <PrototypeNotice />
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Metric label="Sample records" value={String(rows.length).padStart(2, "0")} detail="Bộ dữ liệu cục bộ minh họa" icon={Settings2} />
        <Metric label="Active" value={String(rows.filter((row) => row.status === "Active").length).padStart(2, "0")} detail="Trạng thái hiển thị mẫu" icon={BadgeCheck} />
        <Metric label="Config fields" value={String(fields.length).padStart(2, "0")} detail="Nhóm thông tin cần quản lý" icon={UsersRound} />
      </div>
      <Panel>
        <div className="flex flex-col gap-3 border-b border-[#e4ece9] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="text-sm font-semibold text-[#304649]">{item.label}</h2><p className="mt-1 text-xs text-[#82918f]">Trường chuẩn: {fields.join(" · ")}</p></div>
          <label className="relative block sm:w-72"><Search className="absolute left-3 top-3 h-4 w-4 text-[#8ba09a]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm trong dữ liệu mẫu…" aria-label={`Tìm ${item.label}`} /></label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left">
            <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-5 py-3">Mã</th><th className="px-5 py-3">Tên / giá trị</th><th className="px-5 py-3">Phạm vi</th><th className="px-5 py-3">Trạng thái</th><th className="px-5 py-3" /></tr></thead>
            <tbody className="divide-y divide-[#edf1ef]">{visibleRows.map((row) => <tr key={row.code} data-testid={`config-row-${row.code}`}><td className="px-5 py-4 font-mono text-xs text-[#718481]">{row.code}</td><td className="px-5 py-4 text-sm font-semibold text-[#3b5554]">{row.name}</td><td className="px-5 py-4 text-xs text-[#718481]">{row.scope}</td><td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-[9px] font-bold uppercase ${row.status === "Active" ? "bg-[#edf7f0] text-[#3d8060]" : "bg-[#f5f1e4] text-[#8c7132]"}`}>{row.status}</span></td><td className="px-5 py-4 text-right"><span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#638079]">Prototype <ArrowUpRight className="h-3 w-3" /></span></td></tr>)}
              {!visibleRows.length && <tr><td colSpan={5} className="px-5 py-12 text-center text-sm text-[#82918f]">Không tìm thấy dữ liệu phù hợp.</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="mt-4 rounded-xl border border-[#dce8e3] bg-white p-4"><h2 className="text-xs font-semibold text-[#415d59]">Phạm vi phát triển tiếp theo</h2><p className="mt-1 text-xs leading-5 text-[#7a8c87]">Màn hình này xác định vị trí và thông tin nghiệp vụ cho menu. Các bản ghi hiển thị chỉ để minh họa, chưa được lưu vào API hoặc cơ sở dữ liệu.</p></div>
    </Module>
  );
}

export function ConfigurationModuleRoute() {
  const params = useParams<{ category: string; slug: string }>();
  return <ConfigurationModulePage category={params.category ?? ""} slug={params.slug ?? ""} />;
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: typeof Droplets }) {
  return <Panel className="p-4"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[.13em] text-[#84938f]">{label}</p><p className="mt-2 text-2xl font-semibold tracking-tight text-[#2e4848]">{value}</p><p className="mt-1 text-[10px] text-[#879591]">{detail}</p></div><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#eaf4ef] text-[#438b79]"><Icon className="h-4 w-4" /></span></div></Panel>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border border-[#e5ece8] bg-[#fbfdfb] p-3"><p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#899793]">{label}</p><p className="mt-1.5 text-xs font-semibold text-[#3c5654]">{value}</p></div>;
}

function OverviewLink({ icon: Icon, label, value, onClick }: { icon: typeof Wrench; label: string; value: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-lg border border-[#e5ece8] p-3 text-left hover:bg-[#f5faf7]"><Icon className="h-4 w-4 text-[#438b79]" /><span className="flex-1"><span className="block text-xs font-semibold text-[#415d59]">{label}</span><span className="mt-1 block text-[10px] text-[#82918f]">{value}</span></span><ChevronRight className="h-4 w-4 text-[#9aaba5]" /></button>;
}

function RecordList({ title, items, icon: Icon, numbered = false }: { title: string; items: string[]; icon: typeof Check; numbered?: boolean }) {
  return <Panel className="p-5"><h2 className="text-sm font-semibold text-[#304649]">{title}</h2><div className="mt-4 space-y-2">{items.map((item, index) => <div key={item} className="flex items-center gap-3 rounded-lg border border-[#e5ece8] bg-[#fbfdfb] p-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eaf4ef] text-[#438b79]">{numbered ? <span className="text-xs font-bold">{index + 1}</span> : <Icon className="h-4 w-4" />}</span><span className="text-xs font-semibold text-[#415d59]">{item}</span><Check className="ml-auto h-4 w-4 text-[#55a188]" /></div>)}</div></Panel>;
}
