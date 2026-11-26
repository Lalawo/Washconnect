import { useEffect, useMemo, useState } from "react";
import {
  getGetOperationVisitWorkflowQueryKey,
  getListBranchesQueryKey,
  getListOperationVisitsQueryKey,
  useApplyOperationVisitAction,
  useGetOperationVisitWorkflow,
  useListBranches,
  useListOperationVisits,
  type OperationVisit,
  type OperationVisitActionInputChecklistItem,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  History,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  ActionButton,
  Feedback,
  FormField,
  Module,
  PageHeading,
  Panel,
  QueryState,
  StatusTag,
  errorText,
  isSuperAdmin,
  textInputClass,
  usePortalAuth,
} from "@/components/portal/PortalPrimitives";

type QueueFilter = "all" | "awaiting" | "recent";
type DecisionChecklist = OperationVisitActionInputChecklistItem[];

const defaultChecklist: DecisionChecklist = [
  { code: "body_finish", label: "Thân xe sạch, không còn vệt nước", passed: true },
  { code: "glass_mirrors", label: "Kính và gương đã được làm sạch", passed: true },
  { code: "wheels_tires", label: "Mâm và lốp không còn bám bẩn", passed: true },
  { code: "final_detail", label: "Hoàn thiện tổng thể đạt yêu cầu", passed: true },
];

const visitStatusLabel: Record<OperationVisit["status"], string> = {
  waiting: "Chờ tiếp nhận",
  assigned: "Đã phân công",
  washing: "Đang rửa",
  quality: "Chờ kiểm tra QC",
  ready: "Sẵn sàng bàn giao",
  handed: "Đã bàn giao",
  exited: "Đã rời trạm",
};

const visitTypeLabel: Record<OperationVisit["type"], string> = {
  motorcycle: "Xe máy",
  car: "Ô tô",
  commercial: "Xe thương mại",
};

const formatClock = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("vi-VN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

const formatMoney = (amount: number) => new Intl.NumberFormat("vi-VN").format(amount) + " ₫";

export default function SuperAdminQualityControlPage() {
  const { auth, query: authQuery } = usePortalAuth();
  const queryClient = useQueryClient();
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey() } });
  const branches = branchesQuery.data ?? [];
  const [branchId, setBranchId] = useState("");
  const branchNumber = Number(branchId);
  const visitsQuery = useListOperationVisits(
    { branchId: branchNumber },
    {
      query: {
        queryKey: getListOperationVisitsQueryKey({ branchId: branchNumber }),
        enabled: Number.isInteger(branchNumber) && branchNumber > 0,
        refetchInterval: 20_000,
      },
    },
  );
  const visits = visitsQuery.data ?? [];
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = visits.find((visit) => visit.id === selectedId) ?? null;
  const workflowQuery = useGetOperationVisitWorkflow(selected?.id ?? 0, {
    query: {
      queryKey: getGetOperationVisitWorkflowQueryKey(selected?.id ?? 0),
      enabled: Boolean(selected?.id),
      refetchInterval: 20_000,
      refetchOnWindowFocus: true,
    },
  });
  const workflow = workflowQuery.data;
  const latestCheck = workflow?.qualityChecks?.[workflow.qualityChecks.length - 1];
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [checklist, setChecklist] = useState<DecisionChecklist>(defaultChecklist);
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>({ message: "" });
  const actionMutation = useApplyOperationVisitAction();

  useEffect(() => {
    if (!branchId && branches.length) setBranchId(String(branches[0].id));
  }, [branchId, branches]);

  useEffect(() => {
    if (!visits.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !visits.some((visit) => visit.id === selectedId)) {
      const firstWaiting = visits.find((visit) => visit.status === "quality");
      setSelectedId((firstWaiting ?? visits[0]).id);
    }
  }, [visits, selectedId]);

  useEffect(() => {
    const historyChecklist = latestCheck?.checklist;
    setChecklist(
      historyChecklist?.length
        ? historyChecklist.map((item) => ({ ...item }))
        : defaultChecklist.map((item) => ({ ...item })),
    );
    setNotes("");
    setReason("");
    setFeedback({ message: "" });
  }, [selected?.id, latestCheck?.id]);

  const filteredVisits = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return visits
      .filter((visit) => {
        if (filter === "awaiting") return visit.status === "quality";
        if (filter === "recent") return ["ready", "handed", "exited"].includes(visit.status);
        return true;
      })
      .filter((visit) => !needle || [visit.plate, visit.customer, visit.publicId, visit.lane].some((value) => value.toLowerCase().includes(needle)))
      .sort((a, b) => new Date(b.arrivedAt).getTime() - new Date(a.arrivedAt).getTime());
  }, [filter, search, visits]);

  const awaitingCount = visits.filter((visit) => visit.status === "quality").length;
  const recentCount = visits.filter((visit) => ["ready", "handed", "exited"].includes(visit.status)).length;
  const locationUnavailable = Boolean(selected && !selected.locationId);
  const canDecide = Boolean(selected && selected.status === "quality" && !locationUnavailable && !actionMutation.isPending);

  const handleDecision = async (decision: "quality_pass" | "quality_fail") => {
    if (!selected || !canDecide) return;
    const cleanReason = reason.trim();
    if (decision === "quality_fail" && !cleanReason) {
      setFeedback({ message: "Hãy ghi rõ lý do không đạt trước khi gửi.", error: true });
      return;
    }
    if (decision === "quality_pass" && checklist.some((item) => !item.passed)) {
      setFeedback({ message: "Không thể đánh dấu đạt khi còn hạng mục không đạt.", error: true });
      return;
    }
    const submittedChecklist = checklist;
    if (decision === "quality_fail" && !submittedChecklist.some((item) => !item.passed)) {
      setFeedback({ message: "Chọn ít nhất một hạng mục không đạt để yêu cầu làm lại.", error: true });
      return;
    }
    try {
      await actionMutation.mutateAsync({
        id: selected.id,
        data: {
          action: decision,
          checklist: submittedChecklist,
          notes: notes.trim(),
          ...(decision === "quality_fail" ? { reason: cleanReason } : {}),
        },
      });
      const visitKey = getListOperationVisitsQueryKey({ branchId: branchNumber });
      const workflowKey = getGetOperationVisitWorkflowQueryKey(selected.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: visitKey }),
        queryClient.invalidateQueries({ queryKey: workflowKey }),
      ]);
      await Promise.all([
        queryClient.refetchQueries({ queryKey: visitKey }),
        queryClient.refetchQueries({ queryKey: workflowKey }),
      ]);
      setFeedback({ message: decision === "quality_pass" ? "Đã ghi nhận QC đạt." : "Đã ghi nhận lỗi và yêu cầu làm lại." });
    } catch (error) {
      setFeedback({ message: errorText(error), error: true });
    }
  };

  if (authQuery.isLoading) {
    return <Module><PageHeading eyebrow="Vận hành · Kiểm soát chất lượng" title="Kiểm soát chất lượng" description="Đang xác thực quyền truy cập Super Admin." /><Panel><QueryState loading onRetry={() => void authQuery.refetch()} /></Panel></Module>;
  }
  if (authQuery.error) {
    return <Module><PageHeading eyebrow="Vận hành · Kiểm soát chất lượng" title="Kiểm soát chất lượng" description="Không thể xác minh quyền truy cập." /><Panel><QueryState loading={false} error={authQuery.error} onRetry={() => void authQuery.refetch()} /></Panel></Module>;
  }
  if (!isSuperAdmin(auth)) {
    return <Module><PageHeading eyebrow="Truy cập bị giới hạn" title="Chỉ dành cho Super Admin" description="Tài khoản hiện tại không có quyền xem và xử lý kiểm soát chất lượng toàn hệ thống." /><Panel><div className="flex items-start gap-3 p-5 text-sm text-[#785b37]"><ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" /><p>Quyền quyết định QC được kiểm tra lại ở máy chủ. Hãy dùng tài khoản Super Admin được cấp quyền.</p></div></Panel></Module>;
  }

  return (
    <Module>
      <div className="wc-superadmin px-3 pt-3 sm:px-4 sm:pt-4">
        <PageHeading
          eyebrow="Operations / Quality control"
          title="Kiểm soát chất lượng"
          description="Theo dõi lượt rửa đang chờ duyệt, xem quyết định đã lưu và ghi nhận kết quả QC theo từng chi nhánh."
          action={
            <label className="grid min-w-[210px] gap-1 text-[9px] font-bold uppercase tracking-[.12em] text-[#70837c]">
              Chi nhánh
              <select
                aria-label="Chọn chi nhánh"
                data-testid="select-qc-branch"
                className={textInputClass()}
                value={branchId}
                onChange={(event) => { setBranchId(event.target.value); setSelectedId(null); }}
                disabled={branchesQuery.isLoading || !branches.length}
              >
                {branches.length === 0 && <option value="">Không có chi nhánh</option>}
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </label>
          }
        />

        {branchesQuery.isLoading ? (
          <Panel className="mb-4"><QueryState loading onRetry={() => void branchesQuery.refetch()} /></Panel>
        ) : branchesQuery.error ? (
          <Panel className="mb-4"><QueryState loading={false} error={branchesQuery.error} onRetry={() => void branchesQuery.refetch()} /></Panel>
        ) : branches.length === 0 ? (
          <Panel className="mb-4"><QueryState loading={false} empty emptyTitle="Chưa có chi nhánh để kiểm tra" onRetry={() => void branchesQuery.refetch()} /></Panel>
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-[1fr_1fr_1.25fr]">
              <div className="flex min-h-[76px] items-center gap-3 rounded-xl border border-[#dce8e1] bg-white px-4 py-3">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#eaf5ee] text-[#32806a]"><ClipboardCheck className="h-4 w-4" /></span>
                <span><small className="block text-[9px] font-bold uppercase tracking-[.12em] text-[#82918a]">Chờ QC</small><strong className="font-mono text-xl text-[#294b46]">{String(awaitingCount).padStart(2, "0")}</strong></span>
              </div>
              <div className="flex min-h-[76px] items-center gap-3 rounded-xl border border-[#dce8e1] bg-white px-4 py-3">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#f3f4e7] text-[#858247]"><History className="h-4 w-4" /></span>
                <span><small className="block text-[9px] font-bold uppercase tracking-[.12em] text-[#82918a]">Lượt gần đây</small><strong className="font-mono text-xl text-[#294b46]">{String(recentCount).padStart(2, "0")}</strong></span>
              </div>
              <div className="col-span-2 flex min-h-[76px] items-center justify-between gap-3 rounded-xl border border-[#dce8e1] bg-[#f3f8f4] px-4 py-3 lg:col-span-1">
                <div className="flex items-center gap-2.5"><MapPin className="h-4 w-4 text-[#438276]" /><span><small className="block text-[9px] font-bold uppercase tracking-[.12em] text-[#82918a]">Đang xem phạm vi</small><strong className="text-xs text-[#35554f]">{branches.find((branch) => String(branch.id) === branchId)?.name ?? "Chọn chi nhánh"}</strong></span></div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d6e7dc] bg-white px-2 py-1 text-[9px] font-semibold text-[#548273]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4caa82]" />Đồng bộ trực tiếp</span>
              </div>
            </div>

            <div className="grid items-start gap-3 xl:grid-cols-[minmax(300px,.78fr)_minmax(0,1.6fr)]">
              <Panel className="overflow-hidden">
                <div className="border-b border-[#e7efea] px-4 pb-3 pt-4">
                  <div className="flex items-start justify-between gap-3">
                    <div><div className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-[#4aa484]" /><h2 className="text-sm font-bold tracking-tight text-[#2d4944]">Hàng đợi kiểm tra</h2></div><p className="mt-1 text-[10px] text-[#81918a]">Chờ QC và các lượt vừa hoàn tất</p></div>
                    <button onClick={() => void visitsQuery.refetch()} aria-label="Làm mới hàng đợi" data-testid="button-refresh-qc-queue" className="rounded-md border border-[#e0e9e3] p-2 text-[#648078] transition hover:bg-[#f1f7f2]"><RefreshCw className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="relative mt-3">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8aa098]" />
                    <input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Tìm lượt xe" data-testid="input-search-qc-queue" className={`${textInputClass()} pl-9`} placeholder="Tìm biển số, khách hoặc mã lượt" />
                  </div>
                  <div className="mt-3 flex gap-1 rounded-lg bg-[#f2f6f3] p-1" role="tablist" aria-label="Lọc lượt QC">
                    {([
                      ["all", "Tất cả"],
                      ["awaiting", "Chờ QC"],
                      ["recent", "Gần đây"],
                    ] as [QueueFilter, string][]).map(([key, label]) => (
                      <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key)} data-testid={`tab-qc-${key}`} className={`flex-1 rounded-md px-2 py-1.5 text-[10px] font-semibold transition ${filter === key ? "bg-white text-[#176c70] shadow-sm" : "text-[#71857d] hover:text-[#315a51]"}`}>{label}</button>
                    ))}
                  </div>
                </div>
                <div className="max-h-[650px] overflow-y-auto p-2">
                  {visitsQuery.isLoading ? (
                    <QueryState loading onRetry={() => void visitsQuery.refetch()} />
                  ) : visitsQuery.error ? (
                    <QueryState loading={false} error={visitsQuery.error} onRetry={() => void visitsQuery.refetch()} />
                  ) : filteredVisits.length === 0 ? (
                    <div className="px-5 py-12 text-center">
                      <span className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-xl border border-[#dce9e1] bg-[#f4f8f4] text-[#6d9682]"><ClipboardCheck className="h-4 w-4" /></span>
                      <p className="text-xs font-semibold text-[#425d56]">{visits.length ? "Không có lượt phù hợp" : "Hàng đợi đang trống"}</p>
                      <p className="mx-auto mt-1 max-w-[220px] text-[10px] leading-4 text-[#899891]">{visits.length ? "Thử đổi bộ lọc hoặc từ khóa tìm kiếm." : "Các lượt của chi nhánh sẽ xuất hiện tại đây khi được ghi nhận."}</p>
                    </div>
                  ) : filteredVisits.map((visit) => {
                    const isSelected = visit.id === selected?.id;
                    const hasQc = ["ready", "handed", "exited"].includes(visit.status);
                    return (
                      <button
                        key={visit.id}
                        type="button"
                        onClick={() => setSelectedId(visit.id)}
                        data-testid={`row-qc-visit-${visit.id}`}
                        aria-current={isSelected ? "true" : undefined}
                        className={`mb-1.5 block w-full rounded-lg border p-3 text-left transition ${isSelected ? "border-[#94c5b3] bg-[#f1f8f3] shadow-[inset_2px_0_0_#438d78]" : "border-transparent bg-white hover:border-[#e2ece5] hover:bg-[#f8fbf8]"}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2"><span className="font-mono text-[13px] font-semibold tracking-wide text-[#294844]">{visit.plate}</span>{visit.reworkCount > 0 && <span className="rounded border border-[#ebdfbd] bg-[#fff9e9] px-1.5 py-0.5 text-[8px] font-semibold text-[#8a6b27]">Làm lại {visit.reworkCount}</span>}</div>
                            <p className="mt-1 truncate text-[10px] text-[#7a8c84]">{visit.customer} <span className="px-1 text-[#bcc8c1]">/</span> {visit.publicId}</p>
                          </div>
                          <span className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${visit.status === "quality" ? "bg-[#cf9a3f]" : hasQc ? "bg-[#55a680]" : "bg-[#9caea6]"}`} />
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <span className={`text-[9px] font-semibold ${visit.status === "quality" ? "text-[#966d25]" : hasQc ? "text-[#43816b]" : "text-[#788a82]"}`}>{hasQc ? "Đã qua bước QC" : visitStatusLabel[visit.status]}</span>
                          <span className="font-mono text-[9px] text-[#94a29c]">{formatClock(visit.arrivedAt)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between border-t border-[#e7efea] px-4 py-2.5 text-[9px] text-[#8a9992]"><span>{filteredVisits.length} lượt hiển thị</span><span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />Tự làm mới mỗi 20 giây</span></div>
              </Panel>

              <div className="space-y-3">
                {!selected ? (
                  <Panel><div className="grid min-h-[330px] place-items-center px-6 text-center"><div><span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl border border-[#dce9e1] bg-[#f2f8f3] text-[#5a927d]"><ClipboardCheck className="h-5 w-5" /></span><h2 className="text-sm font-semibold text-[#3b5750]">Chọn một lượt xe</h2><p className="mt-1 max-w-sm text-xs leading-5 text-[#82918b]">Chi tiết xe, checklist kiểm tra và lịch sử quyết định sẽ hiển thị ở đây.</p></div></div></Panel>
                ) : (
                  <>
                    <Panel className="overflow-hidden">
                      <div className="border-b border-[#e5eee8] bg-[linear-gradient(100deg,#f2f8f4_0%,#fff_72%)] px-4 py-4 sm:px-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="mb-1 text-[9px] font-bold uppercase tracking-[.13em] text-[#779087]">Thông tin lượt xe <span className="px-1 text-[#bdc9c2]">/</span> {selected.publicId}</p>
                            <h2 className="font-mono text-2xl font-semibold tracking-[-.04em] text-[#254540]">{selected.plate}</h2>
                            <p className="mt-1 text-[11px] text-[#71847b]">{selected.customer} <span className="px-1.5 text-[#c2cec6]">·</span>{visitTypeLabel[selected.type]} <span className="px-1.5 text-[#c2cec6]">·</span>{selected.lane}</p>
                          </div>
                          <StatusTag value={selected.status} />
                        </div>
                        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[#e7efea] pt-3 sm:grid-cols-4">
                          <div><small className="block text-[8px] font-bold uppercase tracking-[.1em] text-[#91a099]">Đến lúc</small><span className="mt-1 block text-[10px] font-medium text-[#4d6960]">{formatClock(selected.arrivedAt)}</span></div>
                          <div><small className="block text-[8px] font-bold uppercase tracking-[.1em] text-[#91a099]">Đơn hàng</small><span className="mt-1 block text-[10px] font-medium text-[#4d6960]">{selected.orderConfirmed ? "Đã xác nhận" : "Chưa xác nhận"}</span></div>
                          <div><small className="block text-[8px] font-bold uppercase tracking-[.1em] text-[#91a099]">Dịch vụ</small><span className="mt-1 block truncate text-[10px] font-medium text-[#4d6960]">{selected.services.length ? selected.services.map((service) => service.name).join(", ") : "—"}</span></div>
                          <div><small className="block text-[8px] font-bold uppercase tracking-[.1em] text-[#91a099]">Tổng lượt</small><span className="mt-1 block font-mono text-[10px] font-semibold text-[#4d6960]">{formatMoney(selected.totalAmount)}</span></div>
                        </div>
                      </div>

                      {locationUnavailable && <div className="mx-4 mt-4 flex gap-2.5 rounded-lg border border-[#eadbb8] bg-[#fff9ec] p-3 text-[10px] leading-4 text-[#80672e] sm:mx-5"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><p><strong className="font-semibold">Không thể ghi nhận QC đã kiểm toán.</strong> Lượt xe này không có địa điểm liên kết (locationId trống), vì vậy các quyết định đạt / không đạt bị vô hiệu hóa.</p></div>}

                      <div className="px-4 py-4 sm:px-5">
                        <div className="mb-3 flex items-end justify-between gap-3">
                          <div><div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-[#498b74]" /><h3 className="text-xs font-bold text-[#34544c]">Checklist kiểm tra</h3></div><p className="mt-1 text-[9px] text-[#84948c]">Mỗi dòng là một hạng mục được lưu trong biên bản QC.</p></div>
                          <span className="font-mono text-[9px] text-[#93a099]">{checklist.filter((item) => !item.passed).length} lỗi đánh dấu</span>
                        </div>
                        <div className="divide-y divide-[#edf2ee] rounded-lg border border-[#e5ede7]">
                          {checklist.map((item, index) => (
                            <div key={item.code} className="flex items-center gap-3 px-3 py-2.5">
                              <span className="font-mono text-[9px] text-[#a0aea6]">{String(index + 1).padStart(2, "0")}</span>
                              <div className="min-w-0 flex-1"><p className="text-[10px] font-medium text-[#49635b]">{item.label}</p><p className="mt-0.5 font-mono text-[8px] text-[#9aaba2]">{item.code}</p></div>
                              <button type="button" role="switch" aria-checked={item.passed} aria-label={`${item.passed ? "Đạt" : "Không đạt"}: ${item.label}`} data-testid={`toggle-qc-check-${item.code}`} onClick={() => setChecklist((current) => current.map((entry) => entry.code === item.code ? { ...entry, passed: !entry.passed } : entry))} className={`inline-flex min-w-[82px] items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-[9px] font-semibold ${item.passed ? "border-[#cfe5d7] bg-[#f1f8f2] text-[#438269]" : "border-[#eed4ca] bg-[#fff4f0] text-[#a25d4c]"}`}>{item.passed ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}{item.passed ? "Đạt" : "Không đạt"}</button>
                            </div>
                          ))}
                        </div>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <FormField label="Ghi chú QC">
                            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} rows={2} className={`${textInputClass()} resize-y`} placeholder="Ghi chú bổ sung cho biên bản..." data-testid="textarea-qc-notes" />
                          </FormField>
                          <FormField label="Lý do không đạt" hint="Bắt buộc khi chọn Không đạt / yêu cầu làm lại.">
                            <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={2} className={`${textInputClass()} resize-y`} placeholder="Mô tả lỗi cần khắc phục..." data-testid="textarea-qc-failure-reason" />
                          </FormField>
                        </div>
                        {selected.status !== "quality" && <p className="mt-3 rounded-md bg-[#f5f7f4] px-3 py-2 text-[10px] text-[#798b82]">Lượt hiện không ở trạng thái chờ QC. Không thể gửi quyết định mới.</p>}
                        <div className="mt-4 flex flex-col-reverse gap-2 border-t border-[#e9f0eb] pt-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className="max-w-md text-[9px] leading-4 text-[#899890]">Quyết định được ghi vào lịch sử kiểm toán của lượt xe. Quyền và chuyển trạng thái vẫn do máy chủ xác thực.</p>
                          <div className="flex flex-wrap gap-2">
                            <ActionButton kind="secondary" disabled={!canDecide || !reason.trim()} onClick={() => void handleDecision("quality_fail")} testId="button-qc-fail"><RefreshCw className="h-3.5 w-3.5" />Không đạt · làm lại</ActionButton>
                            <ActionButton disabled={!canDecide || checklist.some((item) => !item.passed)} onClick={() => void handleDecision("quality_pass")} testId="button-qc-pass"><CheckCircle2 className="h-3.5 w-3.5" />Đạt QC</ActionButton>
                          </div>
                        </div>
                        {feedback.message && <div className="mt-3"><Feedback message={feedback.message} error={feedback.error} /></div>}
                        {actionMutation.isPending && <p className="mt-2 text-[10px] text-[#74877e]" role="status">Đang lưu quyết định QC…</p>}
                      </div>
                    </Panel>

                    <Panel className="overflow-hidden">
                      <div className="flex items-center justify-between border-b border-[#e7efea] px-4 py-3 sm:px-5">
                        <div><div className="flex items-center gap-2"><History className="h-4 w-4 text-[#5c8878]" /><h3 className="text-xs font-bold text-[#34544c]">Lịch sử quyết định & làm lại</h3></div><p className="mt-1 text-[9px] text-[#87968f]">Biên bản lưu từ máy chủ cho lượt này</p></div>
                        {workflowQuery.isFetching && <span className="text-[9px] text-[#91a099]">Đang đồng bộ…</span>}
                      </div>
                      {workflowQuery.isLoading ? (
                        <QueryState loading onRetry={() => void workflowQuery.refetch()} />
                      ) : workflowQuery.error ? (
                        <QueryState loading={false} error={workflowQuery.error} onRetry={() => void workflowQuery.refetch()} />
                      ) : !workflow || (!workflow.qualityChecks.length && !workflow.reworks.length && !workflow.statusHistory.length) ? (
                        <div className="px-5 py-9 text-center"><p className="text-[11px] font-semibold text-[#516b62]">Chưa có lịch sử kiểm toán</p><p className="mt-1 text-[9px] text-[#8a9992]">Các quyết định QC và yêu cầu làm lại sẽ được lưu tại đây.</p></div>
                      ) : (
                        <div className="grid gap-0 lg:grid-cols-2">
                          <div className="border-b border-[#edf2ee] p-4 lg:border-b-0 lg:border-r">
                            <h4 className="mb-3 text-[9px] font-bold uppercase tracking-[.1em] text-[#87978f]">Kết quả QC <span className="ml-1 font-mono">({workflow.qualityChecks.length})</span></h4>
                            {workflow.qualityChecks.length ? <div className="space-y-2.5">
                              {[...workflow.qualityChecks].reverse().map((check) => (
                                <article key={check.id} data-testid={`history-qc-${check.id}`} className="rounded-lg border border-[#e6ede7] bg-[#fbfdfb] p-3">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-2"><span className={`grid h-7 w-7 place-items-center rounded-lg ${check.result === "pass" ? "bg-[#e9f5ed] text-[#39816a]" : "bg-[#fff0eb] text-[#b26350]"}`}>{check.result === "pass" ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}</span><span><strong className="block text-[10px] text-[#425e54]">{check.result === "pass" ? "Đạt QC" : "Không đạt"}</strong><small className="text-[8px] text-[#8c9b93]">Lần kiểm tra {check.attemptNumber}</small></span></div>
                                    <time className="font-mono text-[8px] text-[#98a69f]">{formatClock(check.createdAt)}</time>
                                  </div>
                                  <p className="mt-2 text-[9px] leading-4 text-[#71847b]">{check.reason || check.notes || "Không có ghi chú."}</p>
                                  <div className="mt-2 flex flex-wrap gap-1.5">{check.checklist.map((item) => <span key={item.code} className={`rounded border px-1.5 py-1 text-[8px] ${item.passed ? "border-[#d8e9dd] bg-[#f1f8f2] text-[#57816c]" : "border-[#ecd9d0] bg-[#fff5f1] text-[#a46b59]"}`}>{item.passed ? "Đạt" : "Lỗi"} · {item.label}</span>)}</div>
                                  <p className="mt-2 font-mono text-[8px] text-[#9aa8a0]">Người thực hiện: {check.actorId || "Không xác định"}</p>
                                </article>
                              ))}
                            </div> : <p className="text-[9px] text-[#95a39b]">Chưa có kết quả QC.</p>}
                          </div>
                          <div className="p-4">
                            <h4 className="mb-3 text-[9px] font-bold uppercase tracking-[.1em] text-[#87978f]">Yêu cầu làm lại <span className="ml-1 font-mono">({workflow.reworks.length})</span></h4>
                            {workflow.reworks.length ? <div className="space-y-2.5">
                              {[...workflow.reworks].reverse().map((rework) => (
                                <article key={rework.id} data-testid={`history-rework-${rework.id}`} className="rounded-lg border border-[#e6ede7] p-3">
                                  <div className="flex items-start justify-between gap-3"><div className="flex items-center gap-2"><RefreshCw className="h-3.5 w-3.5 text-[#b18435]" /><strong className="text-[10px] text-[#53675b]">{rework.status === "completed" ? "Đã hoàn tất" : rework.status === "cancelled" ? "Đã hủy" : rework.status === "in_progress" ? "Đang xử lý" : "Đang chờ xử lý"}</strong></div><time className="font-mono text-[8px] text-[#98a69f]">{formatClock(rework.createdAt)}</time></div>
                                  <p className="mt-2 text-[9px] leading-4 text-[#71847b]">{rework.reason}</p>
                                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[8px] text-[#98a69f]"><span>Yêu cầu: {rework.requestedBy || "Không rõ"}</span><span>Hoàn tất: {rework.completedAt ? formatClock(rework.completedAt) : "Chưa hoàn tất"}</span></div>
                                </article>
                              ))}
                            </div> : <p className="text-[9px] text-[#95a39b]">Chưa có yêu cầu làm lại.</p>}
                          </div>
                        </div>
                      )}
                    </Panel>

                    {workflow?.statusHistory?.length ? (
                      <Panel className="overflow-hidden">
                        <div className="flex items-center gap-2 border-b border-[#e7efea] px-4 py-3"><History className="h-3.5 w-3.5 text-[#80968b]" /><h3 className="text-[10px] font-bold text-[#4c655b]">Trạng thái lượt</h3></div>
                        <div className="flex gap-2 overflow-x-auto p-3">
                          {[...workflow.statusHistory].reverse().map((entry) => <div key={entry.id} className="min-w-[150px] rounded-lg border border-[#e7eee8] bg-[#fbfdfb] p-2.5"><p className="text-[9px] font-semibold text-[#587168]">{entry.action.replaceAll("_", " ")}</p><p className="mt-1 text-[8px] text-[#8b9a92]">{entry.previousStatus ?? "Bắt đầu"} → {entry.nextStatus}</p><time className="mt-2 block font-mono text-[8px] text-[#a0aca5]">{formatClock(entry.createdAt)}</time></div>)}
                        </div>
                      </Panel>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </Module>
  );
}
