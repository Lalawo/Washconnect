import { useState, type ReactNode } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowRight, CalendarDays, Check, Clock3, Search } from "lucide-react";
import {
  getGetSiteDevelopmentPipelineQueryKey, useGetSiteDevelopmentPipeline,
  type SiteDevelopmentApproval, type SiteDevelopmentOverview, type SiteDevelopmentProject,
} from "@workspace/api-client-react";
import { formatDate, Panel, QueryState, textInputClass, useSchemaReadinessRefresh } from "@/components/portal/PortalPrimitives";

/** Shared by the overview, the progress table and the approval queue, and refreshed whenever one of them opens. */
export const usePipeline = () => useGetSiteDevelopmentPipeline({ query: { queryKey: getGetSiteDevelopmentPipelineQueryKey(), refetchOnMount: "always" } });

const steps = ["Đề xuất", "Gán đối tác", "Tài nguyên", "Lắp đặt", "Chuẩn bị mở", "Khai trương"];
type Stage = { step: number; label: string; action: string; platformOnly?: boolean; href: (project: SiteDevelopmentProject) => string };
const proposalHref = (row: SiteDevelopmentProject) => `/franchise/location-proposals?proposalId=${row.proposalId}`;
const resourceHref = (row: SiteDevelopmentProject) => `/station-resources/${row.locationId}`;
const launchHref = (row: SiteDevelopmentProject) => `/site-development?view=launch&locationId=${row.locationId}`;
const stages: Record<SiteDevelopmentProject["stage"], Stage> = {
  proposal_review: { step: 0, label: "Đề xuất chờ duyệt", action: "Rà soát đề xuất", platformOnly: true, href: proposalHref },
  proposal_revision: { step: 0, label: "Đối tác cần bổ sung đề xuất", action: "Bổ sung đề xuất", href: proposalHref },
  assign_partner: { step: 1, label: "Chưa gán đối tác", action: "Gán đối tác", platformOnly: true, href: (row) => `/locations?edit=${row.locationId}` },
  resources: { step: 2, label: "Chưa sinh tài nguyên", action: "Sinh tài nguyên", platformOnly: true, href: resourceHref },
  installation: { step: 3, label: "Đang lắp đặt", action: "Lắp và nghiệm thu", href: resourceHref },
  preparation: { step: 4, label: "Hoàn tất cài đặt và checklist", action: "Chuẩn bị khai trương", href: launchHref },
  launch_returned: { step: 4, label: "Khai trương bị trả lại, cần bổ sung", action: "Xem góp ý", href: launchHref },
  launch_review: { step: 5, label: "Chờ duyệt khai trương", action: "Duyệt khai trương", platformOnly: true, href: launchHref },
};
const actionClass = "inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#176c70] px-3 text-xs font-semibold text-white hover:bg-[#105b60]";
const quietLink = "text-xs font-semibold text-[#377e70] hover:underline";

function Steps({ current }: { current: number }) {
  return <ol className="flex items-center gap-1" aria-label={`Bước ${current + 1} trên ${steps.length}: ${steps[current]}`}>{steps.map((name, index) => <li key={name} title={name} className={`h-1.5 flex-1 rounded-full ${index < current ? "bg-[#4b9c80]" : index === current ? "bg-[#d9a441]" : "bg-[#e3ebe6]"}`} />)}</ol>;
}
function Heading({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e7eeea] px-4 py-3.5"><div><h2 className="text-sm font-semibold text-[#2c4847]">{title}</h2>{detail && <p className="mt-1 text-xs text-[#71847c]">{detail}</p>}</div>{action}</div>;
}
const Empty = ({ children }: { children: ReactNode }) => <p className="px-4 py-8 text-center text-xs text-[#71847c]">{children}</p>;

function ProjectRow({ project, admin }: { project: SiteDevelopmentProject; admin: boolean }) {
  const stage = stages[project.stage], waiting = !admin && stage.platformOnly;
  const facts = [
    project.milestonesTotal > 0 && `${project.milestonesCompleted}/${project.milestonesTotal} mốc`,
    project.devicesRequired > 0 && `${project.devicesPaired}/${project.devicesRequired} thiết bị đã ghép`,
    project.checklistTotal > 0 && `${project.checklistCompleted}/${project.checklistTotal} mục checklist`,
    project.tasksOpen > 0 && `${project.tasksOpen} việc đang mở`,
  ].filter(Boolean);
  return <li className="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(170px,1fr)_minmax(240px,1.5fr)_270px] lg:items-center" data-testid={`development-project-${project.locationId ?? project.proposalId}`}>
    <div className="min-w-0"><b className="block truncate text-sm text-[#2e4648]">{project.name}</b><p className="mt-1 truncate text-xs text-[#71847c]">{project.partnerName ?? "Chưa có đối tác"}{project.code && ` · ${project.code}`}</p>
      <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[#71847c]"><CalendarDays size={12} />Mở dự kiến {formatDate(project.plannedOpeningDate)}</p></div>
    <div><p className="mb-1.5 text-xs font-semibold text-[#3c5753]">Bước {stage.step + 1}/{steps.length}: {stage.label}</p><Steps current={stage.step} />
      <p className="mt-2 text-xs text-[#71847c]">{facts.join(", ") || "Chưa có mốc hoặc công việc"}{project.tasksOverdue > 0 && <b className="ml-2 text-[#a6513c]">{project.tasksOverdue} quá hạn</b>}{project.tasksBlocked > 0 && <b className="ml-2 text-[#96702a]">{project.tasksBlocked} bị chặn</b>}</p></div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:flex-col lg:items-end">
      {waiting ? <span className="inline-flex items-center gap-2 text-xs text-[#71847c]"><Clock3 size={13} />Chờ nền tảng<Link href={stage.href(project)} className={quietLink}>Xem</Link></span> : <Link href={stage.href(project)} className={actionClass} data-testid="link-next-step">{admin && project.stage === "proposal_revision" ? "Xem đề xuất" : stage.action}<ArrowRight size={13} /></Link>}
      <span className="flex flex-wrap gap-x-3 gap-y-1">{project.locationId && <><Link href={`/site-development?view=tasks&locationId=${project.locationId}`} className={quietLink}>Công việc</Link><Link href={`/site-360/${project.locationId}`} className={quietLink}>Hồ sơ 360</Link></>}
        {project.proposalId && project.locationId && <Link href={proposalHref(project)} className={quietLink}>Mốc</Link>}
        <Link href={`/site-development/dossier?${project.proposalId ? `proposalId=${project.proposalId}` : `locationId=${project.locationId}`}`} className={quietLink}>Ngân sách</Link></span>
    </div>
  </li>;
}

export function DevelopmentProjects({ admin }: { admin: boolean }) {
  const query = usePipeline();
  const [, setLocation] = useLocation();
  const requested = new URLSearchParams(useSearch()).get("step");
  const step = requested !== null && steps[Number(requested)] ? Number(requested) : null;
  const [text, setText] = useState("");
  const all = query.data?.projects ?? [];
  const wanted = text.trim().toLocaleLowerCase("vi");
  const rows = all.filter((row) => (step === null || stages[row.stage].step === step) && (!wanted || `${row.name} ${row.code ?? ""} ${row.partnerName ?? ""}`.toLocaleLowerCase("vi").includes(wanted)));
  const choose = (next: number | null) => setLocation(`/site-development?view=projects${next === null ? "" : `&step=${next}`}`, { replace: true });
  return <Panel className="overflow-hidden">
    <div className="space-y-3 border-b border-[#e7eeea] p-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo bước">{[null, ...steps.keys()].map((value) => <button key={value ?? "all"} type="button" aria-pressed={step === value} onClick={() => choose(value)} className={`min-h-9 rounded-lg border px-3 text-xs font-semibold ${step === value ? "border-[#74aaa0] bg-[#edf7f1] text-[#176c70]" : "border-[#dce7e2] text-[#607674] hover:bg-[#f7fbf8]"}`} data-testid={`filter-step-${value ?? "all"}`}>{value === null ? "Tất cả" : steps[value]} {value === null ? all.length : all.filter((row) => stages[row.stage].step === value).length}</button>)}</div>
      <label className="relative flex items-center"><Search size={14} className="absolute left-3 text-[#82958d]" /><input value={text} onChange={(event) => setText(event.target.value)} className={`${textInputClass()} pl-9`} placeholder="Tìm tên trạm, mã trạm hoặc đối tác" aria-label="Tìm trạm đang phát triển" data-testid="input-search-projects" /></label>
    </div>
    {query.isLoading || query.isError ? <QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} /> : rows.length ? <ul className="divide-y divide-[#edf2ee]">{rows.map((row) => <ProjectRow key={row.locationId ?? row.proposalId} project={row} admin={admin} />)}</ul>
      : <Empty>{all.length ? "Không có trạm phù hợp với bộ lọc." : <>Không có trạm nào đang phát triển. <Link href={admin ? "/stations/new" : "/franchise/location-proposals?create=1"} className={quietLink}>{admin ? "Thêm trạm" : "Đề xuất địa điểm mới"}</Link></>}</Empty>}
  </Panel>;
}

const approvalKinds: Record<SiteDevelopmentApproval["kind"], { name: (row: SiteDevelopmentApproval) => string; href: (id: string) => string }> = {
  proposal: { name: () => "Đề xuất địa điểm", href: (id) => `/franchise/location-proposals?proposalId=${id}` },
  resource_change: { name: () => "Thay đổi tài nguyên", href: (id) => `/station-resources/${id}` },
  launch: { name: () => "Khai trương", href: (id) => `/site-development?view=launch&locationId=${id}` },
  dossier: { name: (row) => `${row.count} khoản chi hoặc tài liệu`, href: (id) => `/site-development/dossier?dossierId=${id}` },
};
function ApprovalList({ rows, admin }: { rows: SiteDevelopmentApproval[]; admin: boolean }) {
  return <ul className="divide-y divide-[#edf2ee]">{rows.map((row) => { const kind = approvalKinds[row.kind], days = Math.floor((Date.now() - new Date(row.requestedAt).getTime()) / 86_400_000); return <li key={`${row.kind}:${row.targetId}`}><Link href={kind.href(row.targetId)} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#f8fbf8]" data-testid={`approval-${row.kind}-${row.targetId}`}>
    <span className="min-w-0"><b className="block truncate text-sm text-[#2e4648]">{row.name}</b><span className="mt-0.5 block truncate text-xs text-[#71847c]">{kind.name(row)}, {row.partnerName ?? "chưa có đối tác"}</span></span>
    <span className="flex shrink-0 items-center gap-3 text-xs"><span className={days >= 3 ? "font-semibold text-[#a6513c]" : "text-[#71847c]"}>{days ? `chờ ${days} ngày` : "hôm nay"}</span><span className="inline-flex items-center gap-1 font-semibold text-[#377e70]">{admin ? "Xem và duyệt" : "Xem"}<ArrowRight size={12} /></span></span></Link></li>; })}</ul>;
}
export function DevelopmentApprovals({ admin }: { admin: boolean }) {
  const query = usePipeline();
  return <Panel className="overflow-hidden">{query.isLoading || query.isError ? <QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} /> : query.data?.approvals.length ? <ApprovalList rows={query.data.approvals} admin={admin} /> : <Empty>Không có yêu cầu nào đang chờ duyệt.</Empty>}</Panel>;
}

export function DevelopmentOverview({ admin, overview, loading, error, retry, schemaRetry }: { admin: boolean; overview?: SiteDevelopmentOverview; loading: boolean; error: unknown; retry: () => void; schemaRetry: ReturnType<typeof useSchemaReadinessRefresh> }) {
  const pipeline = usePipeline();
  if (loading || error || !overview) return <Panel><QueryState loading={loading} error={error} schemaRetry={schemaRetry} onRetry={retry} /></Panel>;
  if (pipeline.isLoading || !pipeline.data) return <Panel><QueryState loading={pipeline.isLoading} error={pipeline.error} onRetry={() => void pipeline.refetch()} /></Panel>;
  const { projects, approvals } = pipeline.data;
  const tiles = [
    ["Trạm đang phát triển", projects.length, "projects", false], [admin ? "Yêu cầu chờ bạn duyệt" : "Yêu cầu chờ nền tảng duyệt", approvals.length, "approvals", admin && approvals.length > 0],
    ["Công việc đang mở", overview.openTaskCount, "tasks", false], ["Công việc quá hạn", overview.overdueTaskCount, "tasks&overdue=true", overview.overdueTaskCount > 0],
  ] as const;
  return <div className="space-y-3">
    <section className="grid grid-cols-2 gap-2 xl:grid-cols-4" data-testid="site-development-metrics">{tiles.map(([label, value, view, alert]) => <Link key={label} href={`/site-development?view=${view}`} className="rounded-xl border border-[#dce7e2] bg-white px-4 py-3 hover:border-[#9cc4b6] hover:bg-[#f7fbf8]"><b className={`block font-mono text-2xl font-semibold tabular-nums ${alert ? "text-[#a6513c]" : "text-[#294747]"}`}>{value}</b><span className="mt-0.5 block text-xs text-[#607674]">{label}</span></Link>)}</section>
    <Panel className="overflow-hidden"><Heading title="Các trạm đang ở bước nào" />
      <ol className="grid grid-cols-2 gap-px bg-[#e7eeea] sm:grid-cols-3 xl:grid-cols-6">{steps.map((name, index) => { const amount = projects.filter((row) => stages[row.stage].step === index).length; return <li key={name} className="bg-white"><Link href={`/site-development?view=projects&step=${index}`} className="block px-4 py-3 hover:bg-[#f7fbf8]" data-testid={`overview-step-${index}`}><span className="text-xs text-[#71847c]">{index + 1}. {name}</span><b className={`mt-1 block font-mono text-xl tabular-nums ${amount ? "text-[#294747]" : "text-[#a9b7b0]"}`}>{amount}</b></Link></li>; })}</ol></Panel>
    <div className="grid items-start gap-3 xl:grid-cols-2">
      <Panel className="overflow-hidden"><Heading title={admin ? "Chờ bạn duyệt" : "Chờ nền tảng duyệt"} action={approvals.length > 5 ? <Link href="/site-development?view=approvals" className={quietLink}>Xem tất cả {approvals.length}</Link> : undefined} />{approvals.length ? <ApprovalList rows={approvals.slice(0, 5)} admin={admin} /> : <Empty><Check size={14} className="mr-1 inline" />Không có yêu cầu nào đang chờ.</Empty>}</Panel>
      <Panel className="overflow-hidden"><Heading title="Công việc sắp đến hạn" action={<Link href="/site-development?view=tasks" className={quietLink}>Tất cả công việc</Link>} />{overview.upcomingTasks.length ? <ul className="divide-y divide-[#edf2ee]">{overview.upcomingTasks.slice(0, 5).map((task) => <li key={task.id}><Link href={`/site-development?view=tasks&taskId=${task.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#f8fbf8]" data-testid={`overview-task-${task.id}`}><span className="min-w-0"><b className="block truncate text-sm text-[#2e4648]">{task.title}</b><span className="mt-0.5 block truncate text-xs text-[#71847c]">{task.locationName || task.proposalLocationName}, {task.assignedToName || "chưa phân công"}</span></span><span className="shrink-0 text-xs text-[#607674]">{formatDate(task.dueDate)}</span></Link></li>)}</ul> : <Empty>Không có công việc nào sắp đến hạn.</Empty>}</Panel>
    </div>
    <Panel className="overflow-hidden"><Heading title="Mốc triển khai sắp tới" />{overview.upcomingMilestones.length ? <ul className="grid gap-x-6 px-4 sm:grid-cols-2">{overview.upcomingMilestones.map((item) => <li key={item.id} className="border-b border-[#edf2ee]"><Link href={`/franchise/location-proposals?proposalId=${item.proposalId}`} className="flex items-center justify-between gap-3 py-3 hover:text-[#176c70]"><span className="min-w-0"><b className="block truncate text-sm text-[#2e4648]">{item.name}</b><span className="mt-0.5 block truncate text-xs text-[#71847c]">{item.locationName}</span></span><span className="shrink-0 text-xs text-[#607674]">{formatDate(item.plannedDate)}</span></Link></li>)}</ul> : <Empty>Chưa có mốc nào sắp tới.</Empty>}</Panel>
  </div>;
}
