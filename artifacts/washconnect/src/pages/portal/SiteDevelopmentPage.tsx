import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { SiteLaunchApprovalPanel } from "@/components/portal/SiteLaunchApprovalPanel";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import {
  Activity, AlertCircle, ArrowRight, ArrowUpRight, CalendarDays, Check, CheckCircle2,
  ChevronLeft, ChevronRight, Circle, ClipboardCheck, Clock3, FilePlus2, Flag, MapPin,
  Plus, Search, ShieldCheck, SlidersHorizontal, Sparkles,
} from "lucide-react";
import {
  getGetSiteDevelopmentOverviewQueryKey,
  getGetSiteLaunchApprovalQueryKey,
  getGetSiteDevelopmentTaskQueryKey,
  getListFranchiseLocationProposalsQueryKey,
  getListLocationsQueryKey,
  getListSiteDevelopmentTasksQueryKey,
  useCreateSiteDevelopmentTask,
  useGetSiteDevelopmentOverview,
  useGetSiteDevelopmentTask,
  useInitializeSiteLaunchChecklist,
  useListFranchiseLocationProposals,
  useListLocations,
  useListSiteDevelopmentTasks,
  useUpdateSiteDevelopmentTask,
  type SiteDevelopmentOverview,
  type SiteDevelopmentTask,
  type SiteDevelopmentTaskInput,
  type SiteDevelopmentTaskUpdate,
} from "@workspace/api-client-react";
import {
  ActionButton, Dialog, errorText, Feedback, formatDate, isPartner, isSuperAdmin,
  Module, PageHeading, Panel, QueryState, SubmitLabel, textInputClass, useNotice, usePortalAuth, useSchemaReadinessRefresh,
} from "@/components/portal/PortalPrimitives";

const statusLabels: Record<string, string> = {
  submitted: "Đã gửi", needs_information: "Cần bổ sung", approved: "Đã duyệt", rejected: "Từ chối",
  not_started: "Chưa bắt đầu", in_progress: "Đang thực hiện", blocked: "Bị chặn", completed: "Hoàn tất", cancelled: "Đã hủy",
  planned: "Dự kiến",
};
const statusStyles: Record<string, string> = {
  submitted: "border-sky-200 bg-sky-50 text-sky-800", needs_information: "border-amber-200 bg-amber-50 text-amber-800",
  approved: "border-emerald-200 bg-emerald-50 text-emerald-800", rejected: "border-rose-200 bg-rose-50 text-rose-800",
  not_started: "border-[#dce6e1] bg-[#f4f7f5] text-[#6c7e78]", in_progress: "border-[#c7ded5] bg-[#edf7f1] text-[#397866]",
  blocked: "border-[#ead6c7] bg-[#fff4eb] text-[#a05e3e]", completed: "border-[#c5e4d3] bg-[#edf8f1] text-[#347653]",
  cancelled: "border-[#e2e5e2] bg-[#f6f7f6] text-[#7b8985]", planned: "border-[#e4deca] bg-[#fbf8ee] text-[#82754d]",
};
const priorityLabels: Record<string, string> = { low: "Thấp", normal: "Bình thường", high: "Cao", urgent: "Khẩn" };
const taskStatuses = ["not_started", "in_progress", "blocked", "completed", "cancelled"] as const;

function Badge({ value }: { value: string }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-1 text-[9px] font-semibold ${statusStyles[value] ?? statusStyles.not_started}`}>{statusLabels[value] ?? value}</span>;
}
function Metric({ label, value, icon: Icon, tone = "teal", suffix }: { label: string; value: number | string; icon: typeof Activity; tone?: string; suffix?: string }) {
  const color = tone === "amber" ? "bg-[#f8f0dd] text-[#987b3d]" : tone === "rose" ? "bg-[#f8e9e3] text-[#a6634e]" : tone === "mint" ? "bg-[#e2f1e8] text-[#43836f]" : "bg-[#e1eff0] text-[#347a7e]";
  return <div className="dev-surface flex min-w-0 items-center gap-3 px-3.5 py-3">
    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[10px] ${color}`}><Icon size={16} /></span>
    <span className="min-w-0"><span className="block font-mono text-[19px] font-semibold leading-5 tracking-[-.04em] text-[#294747]">{value}{suffix && <small className="ml-1 text-[10px] font-medium text-[#879790]">{suffix}</small>}</span><span className="mt-1 block truncate text-[9px] font-semibold uppercase tracking-[.075em] text-[#82918b]">{label}</span></span>
  </div>;
}
function Progress({ value }: { value: number }) {
  return <div className="h-1.5 overflow-hidden rounded-full bg-[#e8efeb]"><div className="h-full rounded-full bg-[#4b9c80] transition-[width] duration-300" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}
function PanelTitle({ label, title, detail, action }: { label: string; title: string; detail?: string; action?: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e7eeea] px-4 py-3.5">
    <div><span className="dev-kicker">{label}</span><h2 className="mt-1 text-sm font-semibold tracking-[-.02em] text-[#2c4847]">{title}</h2>{detail && <p className="mt-1 text-[10px] text-[#82928b]">{detail}</p>}</div>
    {action}
  </div>;
}
function Skeleton() {
  return <div className="space-y-2.5 p-4" aria-label="Đang tải"><div className="h-10 animate-pulse rounded-lg bg-[#edf3ef]" /><div className="h-10 w-[92%] animate-pulse rounded-lg bg-[#edf3ef]" /><div className="h-10 w-[96%] animate-pulse rounded-lg bg-[#edf3ef]" /></div>;
}
function TaskModal({ task, proposals, locations, pending, onClose, onCreate, onUpdate }: {
  task?: SiteDevelopmentTask; proposals: Array<{ id: string; locationName: string; partnerName: string }>;
  locations: Array<{ id: string; locationName: string; partnerName?: string | null }>;
  pending: boolean; onClose: () => void; onCreate: (data: SiteDevelopmentTaskInput) => void; onUpdate: (data: SiteDevelopmentTaskUpdate) => void;
}) {
  const [type, setType] = useState<"development" | "launch_checklist" | "installation">(task?.taskType ?? "development");
  const [proposalId, setProposalId] = useState(task?.proposalId ?? "");
  const [locationId, setLocationId] = useState(task?.locationId ?? "");
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [status, setStatus] = useState<SiteDevelopmentTaskUpdate["status"]>(task?.status ?? "not_started");
  const [priority, setPriority] = useState<SiteDevelopmentTaskUpdate["priority"]>(task?.priority ?? "normal");
  const [assigned, setAssigned] = useState(task?.assignedToName ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [completionNote, setCompletionNote] = useState(task?.completionNote ?? "");
  const [required, setRequired] = useState(task?.required ?? false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const data: SiteDevelopmentTaskInput = {
      taskType: type, title: title.trim(), description: description.trim(), status: status ?? "not_started",
      priority: priority ?? "normal", required, assignedToName: assigned.trim(), dueDate: dueDate || null,
      completionNote: completionNote.trim(), ...(type === "development" ? { proposalId: proposalId || null } : { locationId: locationId || null }),
    };
    if (task) onUpdate(data);
    else onCreate(data);
  };
  const field = "dev-input";
  return <Dialog title={task ? "Chi tiết công việc" : "Tạo công việc phát triển"} onClose={onClose}>
    <form onSubmit={submit} className="space-y-3.5" data-testid="form-site-development-task">
      {task && <div className="flex items-center justify-between rounded-lg bg-[#f5f8f5] px-3 py-2"><span className="font-mono text-[9px] text-[#81928b]">{task.code}</span><Badge value={task.status} /></div>}
      {!task && <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Loại công việc</span><select className={field} value={type} onChange={e => setType(e.target.value as typeof type)}><option value="development">Phát triển</option><option value="launch_checklist">Checklist khai trương</option></select></label>}
      {type === "development" ? <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Đề xuất địa điểm</span><select required={!task} className={field} value={proposalId} onChange={e => setProposalId(e.target.value)}><option value="">Chọn đề xuất</option>{proposals.map(item => <option key={item.id} value={item.id}>{item.locationName} · {item.partnerName}</option>)}</select></label>
        : <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Địa điểm</span><select className={field} value={locationId} onChange={e => setLocationId(e.target.value)}><option value="">Chọn địa điểm</option>{locations.map(item => <option key={item.id} value={item.id}>{item.locationName}{item.partnerName ? ` · ${item.partnerName}` : ""}</option>)}</select></label>}
      <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Tên công việc</span><input required minLength={2} maxLength={200} className={field} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Mô tả</span><textarea rows={3} maxLength={2000} className={`${field} resize-y`} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Trạng thái</span><select className={field} value={status} onChange={e => setStatus(e.target.value as typeof status)}>{taskStatuses.map(value => <option key={value} value={value}>{statusLabels[value]}</option>)}</select></label>
        <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Ưu tiên</span><select className={field} value={priority} onChange={e => setPriority(e.target.value as typeof priority)}>{Object.entries(priorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Người phụ trách</span><input maxLength={160} className={field} value={assigned} onChange={e => setAssigned(e.target.value)} placeholder="Tên người phụ trách" /></label>
        <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Hạn hoàn thành</span><input type="date" className={field} value={dueDate} onChange={e => setDueDate(e.target.value)} /></label>
      </div>
      <label className="flex items-center gap-2 text-[10px] font-medium text-[#607770]"><input type="checkbox" checked={required} onChange={e => setRequired(e.target.checked)} className="accent-[#176c70]" /> Bắt buộc hoàn thành</label>
       <label className="block space-y-1"><span className="text-[10px] font-semibold text-[#607770]">Lý do chặn / ghi chú hoàn tất</span><textarea rows={2} maxLength={2000} className={`${field} resize-y`} value={completionNote} onChange={e => setCompletionNote(e.target.value)} /></label>
       <div className="flex justify-end gap-2 border-t border-[#e9efeb] pt-3"><ActionButton kind="secondary" onClick={onClose}>Đóng</ActionButton><ActionButton type="submit" disabled={pending || title.trim().length < 2 || (type === "development" ? !task && !proposalId : !locationId)}><SubmitLabel pending={pending}>{task ? "Lưu thay đổi" : "Tạo công việc"}</SubmitLabel></ActionButton></div>
    </form>
  </Dialog>;
}

export default function SiteDevelopmentPage() {
  const { auth } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const partner = isPartner(auth);
  const canManage = admin || partner;
  const cache = useQueryClient();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const requestedView = params.get("view") ?? "overview";
  const view = ["overview", "projects", "tasks", "launch"].includes(requestedView) ? requestedView : "overview";
  const taskLocationId = params.get("locationId") ?? "";
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [taskType, setTaskType] = useState("");
  const [offset, setOffset] = useState(0);
  const [selectedTask, setSelectedTask] = useState<SiteDevelopmentTask | null>(null);
  const [modalTask, setModalTask] = useState<SiteDevelopmentTask | undefined>();
  const [createOpen, setCreateOpen] = useState(false);
  const [launchLocationId, setLaunchLocationId] = useState(params.get("locationId") ?? "");
  const { notice, setNotice } = useNotice();
  const overview = useGetSiteDevelopmentOverview({ query: { enabled: canManage, queryKey: getGetSiteDevelopmentOverviewQueryKey() } });
  const proposalParams = useMemo(() => ({ limit: 100, offset: 0 }), []);
  const proposalQuery = useListFranchiseLocationProposals(proposalParams, { query: { queryKey: getListFranchiseLocationProposalsQueryKey(proposalParams), enabled: canManage } });
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: canManage } });
  const taskParams = useMemo(() => ({
    ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status: status as "not_started" | "in_progress" | "blocked" | "completed" | "cancelled" } : {}),
    ...(taskType ? { taskType: taskType as "development" | "launch_checklist" | "installation" } : {}),
    ...(view === "tasks" && taskLocationId ? { locationId: taskLocationId } : {}),
    ...(view === "launch" ? { taskType: "launch_checklist" as const, ...(launchLocationId ? { locationId: launchLocationId } : {}) } : {}),
    limit: 50, offset,
  }), [q, status, taskType, view, taskLocationId, launchLocationId, offset]);
  const tasks = useListSiteDevelopmentTasks(taskParams, { query: { queryKey: getListSiteDevelopmentTasksQueryKey(taskParams), enabled: canManage && (view === "tasks" || view === "launch") } });
  const detail = useGetSiteDevelopmentTask(selectedTask?.id ?? "", { query: { queryKey: getGetSiteDevelopmentTaskQueryKey(selectedTask?.id ?? ""), enabled: canManage && Boolean(selectedTask?.id) } });
  const schemaRetry = useSchemaReadinessRefresh([
    { error: overview.error, isFetching: overview.isFetching, retry: async () => { await overview.refetch(); } },
    { error: proposalQuery.error, isFetching: proposalQuery.isFetching, retry: async () => { await proposalQuery.refetch(); } },
    { error: locationsQuery.error, isFetching: locationsQuery.isFetching, retry: async () => { await locationsQuery.refetch(); } },
    { error: tasks.error, isFetching: tasks.isFetching, retry: async () => { await tasks.refetch(); } },
    { error: detail.error, isFetching: detail.isFetching, retry: async () => { await detail.refetch(); } },
  ], () => {
    void Promise.all([
      cache.invalidateQueries({ queryKey: getGetSiteDevelopmentOverviewQueryKey() }),
      cache.invalidateQueries({ queryKey: getListFranchiseLocationProposalsQueryKey() }),
      cache.invalidateQueries({ queryKey: getListLocationsQueryKey() }),
      cache.invalidateQueries({ queryKey: getListSiteDevelopmentTasksQueryKey() }),
      ...(selectedTask?.id ? [cache.invalidateQueries({ queryKey: getGetSiteDevelopmentTaskQueryKey(selectedTask.id) })] : []),
      ...(launchLocationId ? [cache.invalidateQueries({ queryKey: getGetSiteLaunchApprovalQueryKey(launchLocationId) })] : []),
    ]);
  });
  const createTask = useCreateSiteDevelopmentTask();
  const updateTask = useUpdateSiteDevelopmentTask();
  const initialize = useInitializeSiteLaunchChecklist();
  const listTasks = tasks.data?.items ?? [];
  const proposals = (proposalQuery.data?.items ?? []).map(item => ({ id: item.id, locationName: item.locationName, partnerName: item.partnerName }));
  const locations = (locationsQuery.data ?? []).map(item => ({ id: item.id, locationName: item.locationName }));
  const launchSites = overview.data?.launchReadiness ?? [];
  const selectedLaunch = launchSites.find(item => item.locationId === launchLocationId) ?? launchSites[0];
  const selectedLaunchId = launchLocationId || selectedLaunch?.locationId || "";
  const locationTasks = listTasks.filter(item => item.locationId === selectedLaunchId);
  const setView = (next: string) => setLocation(next === "overview" ? "/site-development" : `/site-development?view=${next}${next === "tasks" && taskLocationId ? `&locationId=${taskLocationId}` : ""}`);
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: getGetSiteDevelopmentOverviewQueryKey() });
    void cache.invalidateQueries({ queryKey: getListSiteDevelopmentTasksQueryKey() });
    if (selectedLaunchId) void cache.invalidateQueries({ queryKey: getGetSiteLaunchApprovalQueryKey(selectedLaunchId) });
  };
  const create = (data: SiteDevelopmentTaskInput) => createTask.mutate({ data }, {
    onSuccess: () => { refresh(); setCreateOpen(false); setNotice({ message: "Công việc đã được tạo." }); },
    onError: error => setNotice({ message: `Không thể tạo công việc. ${errorText(error)}`, error: true }),
  });
  const save = (data: SiteDevelopmentTaskUpdate) => {
    if (!modalTask) return;
    updateTask.mutate({ id: modalTask.id, data }, {
      onSuccess: () => { refresh(); void cache.invalidateQueries({ queryKey: getGetSiteDevelopmentTaskQueryKey(modalTask.id) }); setModalTask(undefined); setNotice({ message: "Đã cập nhật công việc." }); },
      onError: error => setNotice({ message: `Không thể cập nhật công việc. ${errorText(error)}`, error: true }),
    });
  };
  const quickStatus = (task: SiteDevelopmentTask, next: SiteDevelopmentTaskUpdate["status"]) => {
    if (next === "blocked") {
      setModalTask({ ...task, status: "blocked" });
      setNotice({ message: "Ghi lý do chặn trước khi lưu trạng thái." });
      return;
    }
    updateTask.mutate({ id: task.id, data: { status: next } }, {
      onSuccess: () => { refresh(); void cache.invalidateQueries({ queryKey: getGetSiteDevelopmentTaskQueryKey(task.id) }); setNotice({ message: `Trạng thái đã chuyển thành “${statusLabels[next ?? ""]}”.` }); },
      onError: error => setNotice({ message: `Không thể cập nhật trạng thái. ${errorText(error)}`, error: true }),
    });
  };
  const initializeChecklist = () => {
    if (!selectedLaunchId) return;
    initialize.mutate({ locationId: selectedLaunchId }, {
      onSuccess: () => { refresh(); setNotice({ message: "Checklist khai trương đã được khởi tạo." }); },
      onError: error => setNotice({ message: `Không thể khởi tạo checklist. ${errorText(error)}`, error: true }),
    });
  };
  const viewTitle = view === "projects" ? "Dự án phát triển" : view === "tasks" ? "Công việc phát triển" : view === "launch" ? "Sẵn sàng khai trương" : "Site Development";

  return <Module>
    <div className="wc-development">
      <PageHeading eyebrow="Phát triển trạm" title={viewTitle} description={view === "overview" ? "Điều phối đề xuất, công việc và các điều kiện mở cửa của từng địa điểm trong một quy trình." : view === "projects" ? "Theo dõi đề xuất đã gửi, tiến độ triển khai và các mốc sắp đến." : view === "tasks" ? "Tạo, phân công và cập nhật công việc phát triển theo từng địa điểm." : "Đánh giá mức độ hoàn tất checklist khai trương tại từng cơ sở."} action={<span className="flex flex-wrap gap-2"><Link href="/site-development/dossier" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#cfddd6] bg-white px-3.5 text-xs font-semibold text-[#476860] hover:bg-[#f2f7f3]" data-testid="link-site-development-dossier"><ClipboardCheck size={14} />Ngân sách & hồ sơ</Link><Link href="/franchise/location-proposals" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#cfddd6] bg-white px-3.5 text-xs font-semibold text-[#476860] hover:bg-[#f2f7f3]" data-testid="link-site-development-proposals"><FilePlus2 size={14} />Đề xuất địa điểm</Link></span>} />
      {!canManage ? <Panel className="p-7"><div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 text-[#9b7650]" /><div><h2 className="text-sm font-semibold text-[#344d49]">Không có quyền truy cập</h2><p className="mt-1 text-xs leading-5 text-[#788a83]">Site Development chỉ khả dụng cho Super Admin và đối tác có quyền truy cập.</p></div></div></Panel>
        : <div className="dev-reveal">
          {notice.message && <div className="mb-3"><Feedback message={notice.message} error={notice.error} /></div>}
          <nav className="mb-4 flex gap-1 overflow-x-auto rounded-xl border border-[#dce7e1] bg-[#f6f9f6] p-1.5" aria-label="Site Development workspace">
            {[["overview", "Tổng quan"], ["projects", "Dự án"], ["tasks", "Công việc"], ["launch", "Khai trương"]].map(([key, label]) => <button type="button" key={key} onClick={() => setView(key)} aria-current={view === key ? "page" : undefined} className={`shrink-0 rounded-lg px-3.5 py-2 text-[11px] font-semibold transition ${view === key ? "bg-white text-[#176c70] shadow-sm" : "text-[#72847e] hover:bg-white/70 hover:text-[#315f58]"}`} data-testid={`tab-site-development-${key}`}>{label}</button>)}
          </nav>
          {overview.isError && view === "overview" ? <Panel><QueryState loading={false} error={overview.error} schemaRetry={schemaRetry} onRetry={() => void overview.refetch()} /></Panel> : null}
          {view === "overview" && !overview.isError && <>
            {overview.isLoading ? <Panel><Skeleton /></Panel> : overview.data && <>
              <section className="mb-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4" data-testid="site-development-metrics">
                <Metric label="Đề xuất đang theo dõi" value={overview.data.proposalCounts.reduce((sum, item) => sum + item.count, 0)} icon={MapPin} />
                <Metric label="Dự án đang phát triển" value={overview.data.projectCount} icon={Activity} tone="mint" />
                <Metric label="Công việc quá hạn" value={overview.data.overdueTaskCount} icon={Clock3} tone={overview.data.overdueTaskCount ? "rose" : "teal"} />
                <Metric label="Checklist bị chặn" value={overview.data.blockedChecklistCount} icon={AlertCircle} tone={overview.data.blockedChecklistCount ? "amber" : "mint"} />
              </section>
              <section className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <Metric label="Công việc đang mở" value={overview.data.openTaskCount} icon={ClipboardCheck} />
                <Metric label="Địa điểm chuẩn bị mở" value={overview.data.activeLaunchSiteCount} icon={Flag} tone="amber" />
                <Metric label="Sẵn sàng khai trương" value={overview.data.readyLaunchSiteCount} icon={CheckCircle2} tone="mint" />
                <div className="dev-surface flex items-center justify-between gap-2 px-3.5 py-3"><span><span className="dev-kicker">Duyệt đề xuất</span><span className="mt-1 block text-[11px] font-semibold text-[#365551]">Mở danh sách đề xuất</span></span><Link href="/franchise/location-proposals" aria-label="Mở đề xuất địa điểm" className="grid h-8 w-8 place-items-center rounded-lg bg-[#e5f1e9] text-[#43816d] hover:bg-[#d9ece1]"><ArrowUpRight size={15} /></Link></div>
              </section>
              <div className="grid gap-3 xl:grid-cols-[1.1fr_.9fr]">
                <Panel className="overflow-hidden">
                  <PanelTitle label="Next actions" title="Công việc sắp đến" detail="Các đầu việc đang mở cần được theo dõi." action={<button type="button" onClick={() => setView("tasks")} className="inline-flex items-center gap-1 text-[10px] font-bold text-[#377e70]" data-testid="button-overview-all-tasks">Mở công việc <ArrowRight size={12} /></button>} />
                  {overview.data.upcomingTasks.length ? <div className="divide-y divide-[#edf2ee]">{overview.data.upcomingTasks.slice(0, 6).map(task => <button key={task.id} type="button" onClick={() => { setView("tasks"); setSelectedTask(task); }} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#f8fbf8]" data-testid={`overview-task-${task.id}`}><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#eef5f0] text-[#518474]"><Circle size={11} /></span><span className="min-w-0 flex-1"><b className="block truncate text-[11px] font-semibold text-[#3e5955]">{task.title}</b><small className="mt-1 block truncate text-[9px] text-[#85948c]">{task.proposalLocationName || task.locationName || task.partnerName} · {task.assignedToName || "Chưa phân công"}</small></span><span className="hidden shrink-0 text-right sm:block"><Badge value={task.status} /><small className="mt-1 block text-[9px] text-[#83938c]">{formatDate(task.dueDate)}</small></span></button>)}</div> : <EmptyState title="Không có công việc sắp đến" detail="Các công việc sắp hạn sẽ xuất hiện tại đây." />}
                </Panel>
                <Panel className="overflow-hidden">
                  <PanelTitle label="Milestone schedule" title="Mốc phát triển sắp tới" detail="Lịch triển khai từ các đề xuất đang theo dõi." action={<button type="button" onClick={() => setView("projects")} className="inline-flex items-center gap-1 text-[10px] font-bold text-[#377e70]" data-testid="button-overview-all-milestones">Dự án <ArrowRight size={12} /></button>} />
                  {overview.data.upcomingMilestones.length ? <div className="divide-y divide-[#edf2ee]">{overview.data.upcomingMilestones.slice(0, 6).map(item => <div key={item.id} className="flex items-center gap-3 px-4 py-3" data-testid={`overview-milestone-${item.id}`}><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#f8f2e5] text-[#9a8050]"><CalendarDays size={14} /></span><span className="min-w-0 flex-1"><b className="block truncate text-[11px] font-semibold text-[#3e5955]">{item.name}</b><small className="mt-1 block truncate text-[9px] text-[#85948c]">{item.locationName} · {item.partnerName}</small></span><span className="text-right"><Badge value={item.status} /><small className="mt-1 block text-[9px] text-[#83938c]">{formatDate(item.plannedDate)}</small></span></div>)}</div> : <EmptyState title="Chưa có mốc sắp tới" detail="Mốc tiến độ được thêm trong quy trình đề xuất địa điểm." />}
                </Panel>
              </div>
              <Panel className="mt-3 overflow-hidden">
                <PanelTitle label="Launch readiness" title="Tình trạng mở cửa" detail="Mức hoàn tất của các checklist bắt buộc tại từng địa điểm." action={<button type="button" onClick={() => setView("launch")} className="inline-flex items-center gap-1 text-[10px] font-bold text-[#377e70]" data-testid="button-overview-launch">Xem tất cả <ArrowRight size={12} /></button>} />
                {overview.data.launchReadiness.length ? <div className="grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-3">{overview.data.launchReadiness.slice(0, 6).map(site => <button key={site.locationId} onClick={() => { setLaunchLocationId(site.locationId); setView("launch"); }} className="rounded-lg border border-[#e5ece7] bg-[#fbfdfb] p-3 text-left transition hover:border-[#bfd9cd] hover:bg-[#f5faf6]" data-testid={`launch-readiness-card-${site.locationId}`}><div className="flex items-start justify-between gap-2"><span className="min-w-0"><b className="block truncate text-[11px] font-semibold text-[#3b5853]">{site.locationName}</b><small className="mt-1 block truncate text-[9px] text-[#85948c]">{site.partnerName}</small></span><b className="font-mono text-[12px] text-[#3a826f]">{site.completionPercent}%</b></div><div className="mt-3"><Progress value={site.completionPercent} /></div><small className="mt-2 block text-[9px] text-[#82918b]">{site.completedRequired}/{site.totalRequired} mục bắt buộc · mở {formatDate(site.plannedOpeningDate)}</small></button>)}</div> : <EmptyState title="Chưa có địa điểm trong checklist" detail="Địa điểm sẵn sàng khai trương sẽ xuất hiện sau khi checklist được khởi tạo." /> }
              </Panel>
            </>}
          </>}
          {view === "projects" && canManage && <ProjectsView overview={overview.data} loading={overview.isLoading} error={overview.error} retry={() => void overview.refetch()} enabled={canManage} schemaRetry={schemaRetry} />}
          {view === "tasks" && canManage && <Panel className="overflow-hidden">
            <PanelTitle label="Development work queue" title="Công việc" detail={`${tasks.data?.total ?? "—"} đầu việc trong phạm vi hiện tại`} action={canManage && <ActionButton onClick={() => setCreateOpen(true)} testId="button-create-development-task"><Plus size={14} />Tạo công việc</ActionButton>} />
            <div className="flex flex-col gap-2 border-b border-[#e7eeea] bg-[#fafcf9] p-3 sm:flex-row sm:items-center">
              <label className="relative flex min-w-0 flex-1 items-center"><Search size={14} className="absolute left-3 text-[#82958d]" /><input value={q} onChange={e => { setQ(e.target.value); setOffset(0); }} className={`${textInputClass()} pl-9`} placeholder="Tìm tên, mô tả hoặc mã công việc" aria-label="Tìm công việc" data-testid="input-search-development-task" /></label>
              <label className="flex items-center gap-1.5 text-[#81928a]"><SlidersHorizontal size={13} /><select value={status} onChange={e => { setStatus(e.target.value); setOffset(0); }} className={`${textInputClass()} sm:w-40`} aria-label="Lọc trạng thái công việc" data-testid="select-development-task-status"><option value="">Mọi trạng thái</option>{taskStatuses.map(value => <option key={value} value={value}>{statusLabels[value]}</option>)}</select></label>
              <select value={taskType} onChange={e => { setTaskType(e.target.value); setOffset(0); }} className={`${textInputClass()} sm:w-44`} aria-label="Lọc loại công việc" data-testid="select-development-task-type"><option value="">Mọi loại</option><option value="development">Phát triển</option><option value="installation">Lắp đặt</option><option value="launch_checklist">Checklist khai trương</option></select>
            </div>
            {tasks.isLoading ? <Skeleton /> : tasks.isError ? <QueryState loading={false} error={tasks.error} schemaRetry={schemaRetry} onRetry={() => void tasks.refetch()} /> : listTasks.length ? <div className="grid lg:grid-cols-[minmax(0,1.08fr)_minmax(300px,.92fr)]">
              <div className="divide-y divide-[#edf2ee]" data-testid="development-task-list">{listTasks.map(task => <button key={task.id} type="button" onClick={() => setSelectedTask(task)} className={`w-full px-4 py-3 text-left transition hover:bg-[#f7faf7] ${selectedTask?.id === task.id ? "bg-[#f1f8f3] shadow-[inset_3px_0_#4b9b80]" : ""}`} data-testid={`button-select-development-task-${task.id}`}><div className="flex items-start gap-3"><span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#edf5f0] text-[#548675]"><ClipboardCheck size={14} /></span><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><b className="truncate text-[11px] font-semibold text-[#3c5753]">{task.title}</b><Badge value={task.status} /></span><small className="mt-1 block truncate text-[9px] text-[#82928b]">{task.code} · {task.proposalLocationName || task.locationName || "Chưa gắn địa điểm"}</small><small className="mt-1 block text-[9px] text-[#96a29b]">{task.assignedToName || "Chưa phân công"} · hạn {formatDate(task.dueDate)}</small></span><span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${task.priority === "urgent" || task.priority === "high" ? "bg-[#c47b58]" : task.priority === "normal" ? "bg-[#88a991]" : "bg-[#b7c4bd]"}`} title={`Ưu tiên ${priorityLabels[task.priority]}`} /></div></button>)}
                <div className="flex items-center justify-between px-4 py-3 text-[9px] text-[#81928b]"><span>{offset + 1}–{Math.min(offset + listTasks.length, tasks.data?.total ?? 0)} / {tasks.data?.total ?? 0}</span><span className="flex gap-1"><button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))} className="rounded-md border border-[#dce6e0] p-1.5 disabled:opacity-40" aria-label="Trang trước"><ChevronLeft size={13} /></button><button type="button" disabled={offset + 50 >= (tasks.data?.total ?? 0)} onClick={() => setOffset(offset + 50)} className="rounded-md border border-[#dce6e0] p-1.5 disabled:opacity-40" aria-label="Trang sau"><ChevronRight size={13} /></button></span></div>
              </div>
              <TaskDetails task={detail.data ?? selectedTask ?? undefined} loading={detail.isLoading} error={detail.error} onRetry={() => void detail.refetch()} onEdit={task => setModalTask(task)} onStatus={quickStatus} pending={updateTask.isPending} schemaRetry={schemaRetry} />
            </div> : <EmptyState title={q || status || taskType ? "Không có công việc phù hợp" : "Chưa có công việc phát triển"} detail={q || status || taskType ? "Hãy điều chỉnh từ khóa hoặc bộ lọc." : "Tạo công việc đầu tiên để bắt đầu theo dõi tiến độ."} action={canManage && <ActionButton onClick={() => setCreateOpen(true)}><Plus size={14} />Tạo công việc</ActionButton>} />}
          </Panel>}
          {view === "launch" && canManage && <div className="grid gap-3 xl:grid-cols-[.78fr_1.22fr]">
            <Panel className="overflow-hidden">
              <PanelTitle label="Opening readiness" title="Địa điểm khai trương" detail="Chọn địa điểm để xem các điều kiện bắt buộc." />
              {overview.isLoading || locationsQuery.isLoading ? <Skeleton /> : overview.isError ? <QueryState loading={false} error={overview.error} schemaRetry={schemaRetry} onRetry={() => void overview.refetch()} /> : locationsQuery.isError ? <QueryState loading={false} error={locationsQuery.error} schemaRetry={schemaRetry} onRetry={() => void locationsQuery.refetch()} /> : launchSites.length ? <div className="divide-y divide-[#edf2ee]">{launchSites.map(site => <button key={site.locationId} onClick={() => setLaunchLocationId(site.locationId)} className={`w-full px-4 py-3 text-left hover:bg-[#f8fbf8] ${selectedLaunchId === site.locationId ? "bg-[#f0f7f2] shadow-[inset_3px_0_#4b9b80]" : ""}`} data-testid={`button-select-launch-site-${site.locationId}`}><div className="flex items-center justify-between gap-2"><span className="min-w-0"><b className="block truncate text-[11px] font-semibold text-[#3c5853]">{site.locationName}</b><small className="mt-1 block truncate text-[9px] text-[#89978f]">{site.partnerName || "Địa điểm"} · {formatDate(site.plannedOpeningDate)}</small></span><b className="font-mono text-[12px] text-[#438270]">{site.completionPercent}%</b></div><div className="mt-2.5"><Progress value={site.completionPercent} /></div><small className="mt-1.5 block text-[9px] text-[#8a9891]">{site.completedRequired}/{site.totalRequired} mục bắt buộc {site.blockedRequired ? `· ${site.blockedRequired} bị chặn` : ""}</small></button>)}</div> : <EmptyState title="Chưa có địa điểm trong phạm vi" detail="Địa điểm sẽ xuất hiện tại đây khi được cấp quyền hoặc ghi nhận trong mạng lưới." />}
            </Panel>
            <Panel className="overflow-hidden">
              <PanelTitle label="Checklist / active location" title={selectedLaunch?.locationName ?? "Chọn địa điểm"} detail={selectedLaunch ? `${selectedLaunch.partnerName} · dự kiến mở ${formatDate(selectedLaunch.plannedOpeningDate)}` : "Các mục checklist được ghi nhận theo từng địa điểm."} action={selectedLaunch && <ActionButton kind="secondary" onClick={initializeChecklist} disabled={initialize.isPending || !selectedLaunchId} testId="button-initialize-launch-checklist"><Sparkles size={13} /><SubmitLabel pending={initialize.isPending}>Khởi tạo mục thiếu</SubmitLabel></ActionButton>} />
              {selectedLaunchId && <SiteLaunchApprovalPanel key={selectedLaunchId} locationId={selectedLaunchId} admin={isSuperAdmin(auth)} />}
              {tasks.isLoading ? <Skeleton /> : tasks.isError ? <QueryState loading={false} error={tasks.error} schemaRetry={schemaRetry} onRetry={() => void tasks.refetch()} /> : !selectedLaunch ? <EmptyState title="Chọn một địa điểm" detail="Checklist và trạng thái sẵn sàng hiển thị tại đây." /> : locationTasks.length ? <div className="divide-y divide-[#edf2ee]">{locationTasks.map(task => <div key={task.id} className="flex items-center gap-3 px-4 py-3" data-testid={`launch-task-${task.id}`}><span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${task.status === "completed" ? "bg-[#e6f4eb] text-[#3e886c]" : task.status === "blocked" ? "bg-[#fbefe7] text-[#ae6848]" : "bg-[#f0f4f1] text-[#87978f]"}`}>{task.status === "completed" ? <Check size={13} /> : task.status === "blocked" ? <AlertCircle size={13} /> : <Circle size={11} />}</span><span className="min-w-0 flex-1"><b className="block text-[11px] font-semibold text-[#3f5a55]">{task.title}</b><small className="mt-1 block text-[9px] text-[#89978f]">{task.required ? "Bắt buộc" : "Không bắt buộc"} · {task.assignedToName || "Chưa phân công"}</small></span><Badge value={task.status} /><button type="button" onClick={() => setModalTask(task)} className="rounded-md border border-[#dce6e0] px-2 py-1.5 text-[9px] font-semibold text-[#54786d] hover:bg-[#f1f7f3]" data-testid={`button-edit-launch-task-${task.id}`}>Cập nhật</button></div>)}</div> : <EmptyState title="Chưa có mục checklist" detail="Khởi tạo checklist để tạo các mục còn thiếu cho địa điểm này." action={<ActionButton onClick={initializeChecklist} disabled={initialize.isPending} testId="button-initialize-first-checklist"><SubmitLabel pending={initialize.isPending}>Khởi tạo checklist</SubmitLabel></ActionButton>} />}
            </Panel>
          </div>}
        </div>}
    </div>
    {createOpen && <TaskModal proposals={proposals} locations={locations} pending={createTask.isPending} onClose={() => setCreateOpen(false)} onCreate={create} onUpdate={() => undefined} />}
    {modalTask && <TaskModal task={modalTask} proposals={proposals} locations={locations} pending={updateTask.isPending} onClose={() => setModalTask(undefined)} onCreate={() => undefined} onUpdate={save} />}
  </Module>;
}

function EmptyState({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className="grid min-h-44 place-items-center px-5 py-8 text-center"><div><span className="mx-auto grid h-9 w-9 place-items-center rounded-xl border border-[#d9e7de] bg-[#f1f7f2] text-[#65917b]"><ClipboardCheck size={16} /></span><b className="mt-2.5 block text-[11px] font-semibold text-[#45615a]">{title}</b><p className="mx-auto mt-1 max-w-xs text-[9px] leading-4 text-[#83928b]">{detail}</p>{action && <div className="mt-3">{action}</div>}</div></div>;
}

function ProjectsView({ overview, loading, error, retry, enabled, schemaRetry }: { overview?: SiteDevelopmentOverview; loading: boolean; error: unknown; retry: () => void; enabled: boolean; schemaRetry: ReturnType<typeof useSchemaReadinessRefresh> }) {
  const proposalsQuery = useListFranchiseLocationProposals({ limit: 100, offset: 0 }, { query: { enabled, queryKey: getListFranchiseLocationProposalsQueryKey({ limit: 100, offset: 0 }) } });
  const items = proposalsQuery.data?.items ?? [];
  const countByStatus = new Map<string, number>(overview?.proposalCounts.map(item => [item.status, item.count]) ?? []);
  return <div className="space-y-3">
    <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{["submitted", "needs_information", "approved", "rejected"].map((value, index) => <Metric key={value} label={statusLabels[value]} value={countByStatus.get(value) ?? 0} icon={index === 2 ? CheckCircle2 : index === 3 ? AlertCircle : index === 1 ? Clock3 : MapPin} tone={index === 3 ? "rose" : index === 2 ? "mint" : index === 1 ? "amber" : "teal"} />)}</section>
    <Panel className="overflow-hidden"><PanelTitle label="Project portfolio" title="Đề xuất & tiến độ" detail="Tiến độ milestone lấy từ hồ sơ đề xuất đã lưu." action={<Link href="/franchise/location-proposals" className="inline-flex items-center gap-1 rounded-lg border border-[#d6e4dc] bg-white px-3 py-2 text-[10px] font-semibold text-[#477266] hover:bg-[#f4f8f4]"><FilePlus2 size={13} />Quản lý đề xuất</Link>} />
      {loading || proposalsQuery.isLoading ? <Skeleton /> : error || proposalsQuery.isError ? <QueryState loading={false} error={error || proposalsQuery.error} schemaRetry={schemaRetry} onRetry={() => { retry(); void proposalsQuery.refetch(); }} /> : items.length ? <div className="divide-y divide-[#edf2ee]">{items.map(item => {
        const complete = item.milestones.filter(m => m.status === "completed").length;
        const percent = item.milestones.length ? Math.round(complete / item.milestones.length * 100) : 0;
        return <div key={item.id} className="grid gap-3 px-4 py-3.5 md:grid-cols-[minmax(180px,1.2fr)_minmax(150px,.8fr)_minmax(150px,.75fr)_auto] md:items-center" data-testid={`project-proposal-${item.id}`}>
          <div className="min-w-0"><b className="block truncate text-[11px] font-semibold text-[#385650]">{item.locationName}</b><small className="mt-1 block truncate text-[9px] text-[#88978f]">{item.partnerName} · {item.locationCode || "Mã địa điểm chưa cấp"}</small></div>
          <div><div className="mb-1 flex items-center justify-between text-[9px] text-[#7d8e86]"><span>{complete}/{item.milestones.length} mốc hoàn tất</span><span>{percent}%</span></div><Progress value={percent} /></div>
          <div className="flex items-center gap-2 text-[9px] text-[#788982]"><CalendarDays size={12} />Mở dự kiến {formatDate(item.plannedOpeningDate)}</div>
          <div className="flex items-center gap-2"><Badge value={item.status} /><Link href="/franchise/location-proposals" className="grid h-7 w-7 place-items-center rounded-md border border-[#e1e9e4] text-[#678378] hover:bg-[#f4f8f5]" aria-label={`Xem đề xuất ${item.locationName}`}><ArrowUpRight size={13} /></Link></div>
        </div>;
      })}</div> : <EmptyState title="Chưa có dự án" detail="Đề xuất địa điểm đã lưu sẽ xuất hiện trong danh mục dự án." action={<Link href="/franchise/location-proposals" className="inline-flex items-center gap-2 rounded-lg bg-[#176c70] px-3 py-2 text-[10px] font-semibold text-white"><Plus size={13} />Mở đề xuất địa điểm</Link>} />}
    </Panel>
    <Panel className="overflow-hidden"><PanelTitle label="Milestone schedule" title="Các mốc sắp đến" detail="Mốc đã lưu trong các đề xuất của đối tác." />
      {overview?.upcomingMilestones.length ? <div className="grid gap-2 p-3 sm:grid-cols-2">{overview.upcomingMilestones.map(item => <div key={item.id} className="flex items-center gap-3 rounded-lg border border-[#e5ece7] bg-[#fbfdfb] p-3"><span className="grid h-8 w-8 place-items-center rounded-lg bg-[#f8f2e5] text-[#9b8151]"><CalendarDays size={14} /></span><span className="min-w-0 flex-1"><b className="block truncate text-[10px] font-semibold text-[#45605a]">{item.name}</b><small className="mt-1 block truncate text-[9px] text-[#86958d]">{item.locationName} · {item.partnerName}</small></span><span className="text-right"><Badge value={item.status} /><small className="mt-1 block text-[9px] text-[#82918a]">{formatDate(item.plannedDate)}</small></span></div>)}</div> : <EmptyState title="Không có mốc sắp tới" detail="Milestone được quản lý trong trang đề xuất địa điểm." />}
    </Panel>
  </div>;
}

function TaskDetails({ task, loading, error, onRetry, onEdit, onStatus, pending, schemaRetry }: {
  task?: SiteDevelopmentTask; loading: boolean; error: unknown; onRetry: () => void;
  onEdit: (task: SiteDevelopmentTask) => void; onStatus: (task: SiteDevelopmentTask, status: SiteDevelopmentTaskUpdate["status"]) => void; pending: boolean;
  schemaRetry: ReturnType<typeof useSchemaReadinessRefresh>;
}) {
  const detailQuery = useGetSiteDevelopmentTask(task?.id ?? "", { query: { queryKey: getGetSiteDevelopmentTaskQueryKey(task?.id ?? ""), enabled: Boolean(task?.id) } });
  const current = detailQuery.data ?? task;
  const events = detailQuery.data?.history ?? [];
  if (!task) return <div className="grid min-h-64 place-items-center border-t border-[#e9efeb] bg-[#fbfdfb] p-6 text-center lg:border-l lg:border-t-0"><div><span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-[#eef5f0] text-[#5d8876]"><ClipboardCheck size={17} /></span><b className="mt-3 block text-[11px] text-[#49645d]">Chọn một công việc</b><p className="mt-1 max-w-xs text-[9px] leading-4 text-[#87958e]">Chi tiết, cập nhật trạng thái và lịch sử thay đổi sẽ hiển thị tại đây.</p></div></div>;
  if (loading || detailQuery.isLoading) return <div className="border-t border-[#e9efeb] lg:border-l lg:border-t-0"><Skeleton /></div>;
  if (error || detailQuery.isError) return <div className="border-t border-[#e9efeb] lg:border-l lg:border-t-0"><QueryState loading={false} error={error || detailQuery.error} schemaRetry={schemaRetry} onRetry={onRetry} /></div>;
  if (!current) return null;
  return <aside className="border-t border-[#e6ede8] bg-[#fbfdfb] p-4 lg:border-l lg:border-t-0" data-testid="development-task-detail">
    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><span className="dev-kicker">Task detail · {current.code}</span><h3 className="mt-1 text-base font-semibold leading-5 tracking-[-.03em] text-[#2f4d49]">{current.title}</h3></div><button type="button" onClick={() => onEdit(current)} className="shrink-0 rounded-lg border border-[#d9e5de] bg-white px-3 py-2 text-[10px] font-semibold text-[#4f7769] hover:bg-[#f2f8f3]" data-testid="button-edit-development-task">Chỉnh sửa</button></div>
    <div className="mt-3 flex flex-wrap gap-1.5"><Badge value={current.status} /><span className="rounded-full border border-[#e4e8d9] bg-[#faf9f1] px-2 py-1 text-[9px] font-semibold text-[#7e7958]">Ưu tiên {priorityLabels[current.priority]}</span>{current.required && <span className="rounded-full border border-[#d3e4dc] bg-[#f0f7f2] px-2 py-1 text-[9px] font-semibold text-[#4d7968]">Bắt buộc</span>}</div>
    <div className="mt-4 grid grid-cols-2 gap-2">{[["Địa điểm", current.proposalLocationName || current.locationName || "Chưa gắn"], ["Đối tác", current.partnerName], ["Phụ trách", current.assignedToName || "Chưa phân công"], ["Hạn", formatDate(current.dueDate)]].map(([label, value]) => <div key={label} className="rounded-lg border border-[#e6ede8] bg-white p-2.5"><small className="block text-[8px] font-bold uppercase tracking-[.09em] text-[#91a098]">{label}</small><b className="mt-1 block truncate text-[10px] font-semibold text-[#536d65]">{value}</b></div>)}</div>
    <div className="mt-4"><p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#83948b]">Mô tả</p><p className="mt-1 whitespace-pre-wrap text-[10px] leading-5 text-[#61766e]">{current.description || "Chưa có mô tả."}</p></div>
    {current.completionNote && <div className="mt-3 rounded-lg border border-[#dce9df] bg-[#f4faf4] p-3"><p className="text-[8px] font-bold uppercase tracking-[.1em] text-[#678774]">Ghi chú hoàn tất</p><p className="mt-1 text-[10px] leading-4 text-[#5f7569]">{current.completionNote}</p></div>}
    <div className="mt-4 border-t border-[#e7eeea] pt-3"><div className="mb-2 flex items-center justify-between"><p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#82928a]">Chuyển trạng thái</p><span className="text-[8px] text-[#9aa69f]">Lưu ngay</span></div><div className="flex flex-wrap gap-1.5">{taskStatuses.filter(value => value !== current.status).map(value => <button key={value} type="button" disabled={pending} onClick={() => onStatus(current, value)} className="rounded-md border border-[#dce6e0] bg-white px-2 py-1.5 text-[9px] font-semibold text-[#5d786d] hover:border-[#b7d3c4] hover:bg-[#f2f8f3] disabled:opacity-50" data-testid={`button-task-status-${value}`}>{statusLabels[value]}</button>)}</div></div>
    <div className="mt-4 border-t border-[#e7eeea] pt-3"><p className="mb-2 text-[9px] font-bold uppercase tracking-[.1em] text-[#82928a]">Lịch sử thay đổi</p>{detailQuery.isLoading ? <div className="h-12 animate-pulse rounded bg-[#edf3ef]" /> : events.length ? <div className="space-y-2">{events.slice(0, 8).map(event => <div key={event.id} className="flex gap-2.5" data-testid={`task-history-${event.id}`}><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#67a187]" /><div><p className="text-[9px] font-semibold text-[#59736a]">{event.action.replaceAll("_", " ")} · {event.actorName || "Hệ thống"}</p><small className="text-[8px] text-[#95a19a]">{new Date(event.createdAt).toLocaleString("vi-VN")}</small></div></div>)}</div> : <p className="text-[9px] text-[#95a19a]">Chưa có sự kiện lịch sử.</p>}</div>
  </aside>;
}
