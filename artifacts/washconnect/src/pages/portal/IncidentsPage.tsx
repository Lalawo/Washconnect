import { useMemo, useState } from "react";
import {
  getListIncidentAssigneesQueryKey,
  getListIncidentsQueryKey,
  getListLocationsQueryKey,
  useAddIncidentComment,
  useCreateIncident,
  useListIncidentAssignees,
  useListIncidents,
  useListLocations,
  useUpdateIncident,
  type Incident,
  type IncidentSeverity,
  type IncidentSourceType,
  type IncidentStatus,
} from "@workspace/api-client-react";
import {
  ActionButton,
  Module,
  PageHeading,
  Panel,
  QueryState,
  StatusTag,
  isPartner,
  isSuperAdmin,
  textInputClass,
  usePortalAuth,
} from "@/components/portal/PortalPrimitives";
import { getListBranchesQueryKey, useListBranches } from "@workspace/api-client-react";
import { AlertTriangle, Clock3, ExternalLink, MessageSquare, RefreshCw, ShieldAlert } from "lucide-react";

const severityNames: Record<IncidentSeverity, string> = {
  critical: "Nghiêm trọng",
  high: "Cao",
  medium: "Trung bình",
  low: "Thấp",
};
const statusNames: Record<IncidentStatus, string> = {
  open: "Mới tiếp nhận",
  in_progress: "Đang xử lý",
  waiting: "Đang chờ",
  closed: "Đã đóng",
};
const sourceNames: Record<IncidentSourceType, string> = {
  visit: "Lượt rửa",
  payment: "Thanh toán",
  device: "Thiết bị",
  location: "Địa điểm",
};
const sourceTypes: IncidentSourceType[] = ["visit", "payment", "device", "location"];
const statusTypes: IncidentStatus[] = ["open", "in_progress", "waiting", "closed"];
const severityTypes: IncidentSeverity[] = ["critical", "high", "medium", "low"];
const errorMessage = (error: unknown) => {
  const candidate = error as { data?: { error?: string }; message?: string };
  return candidate.data?.error || candidate.message || "Không thể hoàn tất thao tác.";
};
const dateTime = (value: string | Date) => new Date(value).toLocaleString("vi-VN");

export default function IncidentsPage() {
  const { auth, query: authQuery } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const partner = isPartner(auth);
  const locationsQuery = useListLocations({
    query: { queryKey: getListLocationsQueryKey(), enabled: admin || partner },
  });
  const branchesQuery = useListBranches({
    query: { queryKey: getListBranchesQueryKey(), enabled: admin },
  });
  const scopeOptions = useMemo(() => {
    const mappedBranchIds = new Set<number>();
    const locations = (locationsQuery.data ?? []).map((location) => {
      if (typeof location.legacyBranchId === "number") mappedBranchIds.add(location.legacyBranchId);
      return {
        key: `location:${location.id}`,
        locationId: location.id,
        branchId: typeof location.legacyBranchId === "number" ? location.legacyBranchId : undefined,
        name: location.locationName,
      };
    });
    const unlinkedBranches = admin
      ? (branchesQuery.data ?? [])
        .filter((branch) => !mappedBranchIds.has(branch.id))
        .map((branch) => ({
          key: `branch:${branch.id}`,
          locationId: undefined,
          branchId: branch.id,
          name: branch.name,
        }))
      : [];
    return [...locations, ...unlinkedBranches];
  }, [admin, branchesQuery.data, locationsQuery.data]);
  const [scopeSelection, setScopeSelection] = useState("");
  const selectedScope = scopeOptions.find((item) => item.key === scopeSelection) ?? scopeOptions[0];
  const params = selectedScope?.locationId
    ? { locationId: selectedScope.locationId }
    : { branchId: selectedScope?.branchId };
  const incidentsQuery = useListIncidents(params, {
    query: {
      queryKey: getListIncidentsQueryKey(params),
      enabled: Boolean(selectedScope && (admin || partner)),
      refetchInterval: 15000,
      refetchOnWindowFocus: true,
    },
  });
  const incidents = incidentsQuery.data ?? [];
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = incidents.find((item) => item.id === selectedId) ?? incidents[0] ?? null;
  const canManage = Boolean(auth?.permissions.includes("incidents.manage"));
  const canCreate = Boolean(auth?.permissions.includes("incidents.write"));
  const assigneesParams = { incidentId: selected?.id ?? 0 };
  const assigneesQuery = useListIncidentAssignees(assigneesParams, {
    query: {
      queryKey: getListIncidentAssigneesQueryKey(assigneesParams),
      enabled: Boolean(selected?.id && canManage),
    },
  });
  const createIncident = useCreateIncident();
  const updateIncident = useUpdateIncident();
  const addComment = useAddIncidentComment();
  const [sourceType, setSourceType] = useState<IncidentSourceType>("location");
  const [sourceId, setSourceId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<IncidentSeverity>("medium");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [evidenceLabel, setEvidenceLabel] = useState("");
  const [comment, setComment] = useState("");
  const [updateReason, setUpdateReason] = useState("");
  const [resolutionReason, setResolutionReason] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refresh = () => void incidentsQuery.refetch();
  const submitCreate = (event: React.FormEvent) => {
    event.preventDefault();
    setNotice("");
    setError("");
    if (!selectedScope) {
      setError("Chọn địa điểm trong phạm vi được cấp trước.");
      return;
    }
    createIncident.mutate({
      data: {
        ...(selectedScope.branchId ? { branchId: selectedScope.branchId } : {}),
        ...(selectedScope.locationId ? { locationId: selectedScope.locationId } : {}),
        sourceType,
        ...(sourceId.trim() ? { sourceId: sourceId.trim() } : {}),
        title: title.trim(),
        description: description.trim(),
        severity,
        ...(evidenceUrl.trim()
          ? { evidence: [{ url: evidenceUrl.trim(), label: evidenceLabel.trim() || "Chứng cứ" }] }
          : {}),
      },
    }, {
      onSuccess: (created) => {
        setTitle("");
        setDescription("");
        setSourceId("");
        setEvidenceUrl("");
        setEvidenceLabel("");
        setSelectedId(created.id);
        setNotice(`Đã tạo sự cố ${created.ticketNo}. Hạn SLA: ${dateTime(created.slaDueAt)}.`);
        refresh();
      },
      onError: (mutationError) => setError(errorMessage(mutationError)),
    });
  };
  const saveUpdate = (patch: {
    assigneeId?: string | null;
    severity?: IncidentSeverity;
    status?: IncidentStatus;
    reason?: string;
    resolutionReason?: string;
  }) => {
    if (!selected) return;
    setNotice("");
    setError("");
    updateIncident.mutate({ id: selected.id, data: patch }, {
      onSuccess: () => {
        setNotice("Đã cập nhật sự cố và lưu vào lịch sử.");
        setUpdateReason("");
        setResolutionReason("");
        refresh();
      },
      onError: (mutationError) => setError(errorMessage(mutationError)),
    });
  };
  const submitComment = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || !comment.trim()) return;
    setNotice("");
    setError("");
    addComment.mutate({ id: selected.id, data: { content: comment.trim() } }, {
      onSuccess: () => {
        setComment("");
        setNotice("Đã thêm bình luận.");
        refresh();
      },
      onError: (mutationError) => setError(errorMessage(mutationError)),
    });
  };

  if (!admin && !partner) {
    return <Module><PageHeading eyebrow="Vận hành" title="Sự cố" description="Theo dõi ticket sự cố trong phạm vi được cấp." />
      <Panel className="p-8 text-center"><ShieldAlert className="mx-auto h-7 w-7 text-[#8a9b96]" /><p className="mt-3 text-sm font-semibold text-[#334b4d]">Cần vai trò quản trị hoặc đối tác</p></Panel>
    </Module>;
  }

  return <Module>
    <PageHeading eyebrow="Vận hành / ticket" title="Quản lý sự cố" description="Tiếp nhận sự cố từ lượt rửa, thanh toán, thiết bị hoặc địa điểm; theo dõi người xử lý, SLA và lịch sử." action={
      <button type="button" onClick={refresh} className="inline-flex items-center gap-2 rounded-lg border border-[#d5e1de] bg-white px-3 py-2 text-xs font-semibold text-[#56706d]"><RefreshCw size={14} />Làm mới</button>
    } />
    {(locationsQuery.isLoading && (admin || partner)) || (branchesQuery.isLoading && admin) || authQuery.isLoading
      ? <Panel><QueryState loading onRetry={() => { void locationsQuery.refetch(); void branchesQuery.refetch(); }} /></Panel>
        : locationsQuery.isError && (admin || partner)
        ? <Panel><QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} /></Panel>
        : branchesQuery.isError && admin
          ? <Panel><QueryState loading={false} error={branchesQuery.error} onRetry={() => void branchesQuery.refetch()} /></Panel>
          : scopeOptions.length === 0
            ? <Panel className="p-7 text-center"><p className="font-semibold text-[#334b4d]">Chưa có địa điểm trong phạm vi được cấp</p><p className="mt-1 text-xs text-[#718481]">Ticket cần một địa điểm hoặc chi nhánh thuộc phạm vi.</p></Panel>
            : <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dce7e4] bg-white p-4">
                <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#52817a]">Phạm vi hiện tại</p><p className="mt-1 text-sm font-semibold text-[#30484a]">{selectedScope?.name}</p></div>
                <label className="flex items-center gap-2 text-xs font-semibold text-[#718481]">Địa điểm
                  <select value={selectedScope?.key ?? ""} onChange={(event) => { setScopeSelection(event.target.value); setSelectedId(null); }} className={textInputClass()}>
                    {scopeOptions.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
                  </select>
                </label>
              </div>
              {notice && <p className="mb-3 rounded-lg border border-[#c5e4d6] bg-[#f0f8f3] px-3.5 py-3 text-sm text-[#276e50]" role="status">{notice}</p>}
              {error && <p className="mb-3 rounded-lg border border-[#efd0c9] bg-[#fff4f0] px-3.5 py-3 text-sm text-[#934d40]" role="alert">{error}</p>}
              <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(360px,.9fr)]">
                <div className="space-y-4">
                  {canCreate && <Panel>
                    <div className="border-b border-[#e4ece9] px-5 py-4"><h2 className="font-semibold text-[#2c4547]">Tạo sự cố</h2><p className="mt-1 text-xs text-[#82918f]">Mã nguồn phải thuộc chi nhánh đã chọn. Chứng cứ có thể là liên kết ảnh hoặc tệp.</p></div>
                    <form onSubmit={submitCreate} className="grid gap-3 p-5 sm:grid-cols-2">
                      <label className="space-y-1.5 text-xs font-semibold text-[#385052]">Nguồn sự cố
                        <select value={sourceType} onChange={(event) => setSourceType(event.target.value as IncidentSourceType)} className={textInputClass()}>
                          {sourceTypes.map((value) => <option key={value} value={value}>{sourceNames[value]}</option>)}
                        </select>
                      </label>
                      {sourceType !== "location" && <label className="space-y-1.5 text-xs font-semibold text-[#385052]">Mã lượt / giao dịch / thiết bị
                        <input value={sourceId} onChange={(event) => setSourceId(event.target.value)} className={textInputClass()} placeholder="Nhập mã nguồn" required />
                      </label>}
                      <label className="space-y-1.5 text-xs font-semibold text-[#385052] sm:col-span-2">Tiêu đề
                        <input value={title} onChange={(event) => setTitle(event.target.value)} className={textInputClass()} minLength={3} maxLength={200} required placeholder="Mô tả ngắn sự cố" />
                      </label>
                      <label className="space-y-1.5 text-xs font-semibold text-[#385052]">Mức độ
                        <select value={severity} onChange={(event) => setSeverity(event.target.value as IncidentSeverity)} className={textInputClass()}>
                          {severityTypes.map((value) => <option key={value} value={value}>{severityNames[value]}</option>)}
                        </select>
                      </label>
                      <label className="space-y-1.5 text-xs font-semibold text-[#385052]">Liên kết chứng cứ
                        <input type="url" value={evidenceUrl} onChange={(event) => setEvidenceUrl(event.target.value)} className={textInputClass()} placeholder="https://…" />
                      </label>
                      {evidenceUrl && <label className="space-y-1.5 text-xs font-semibold text-[#385052] sm:col-span-2">Tên chứng cứ
                        <input value={evidenceLabel} onChange={(event) => setEvidenceLabel(event.target.value)} className={textInputClass()} placeholder="Ảnh thiết bị, biên nhận…" />
                      </label>}
                      <label className="space-y-1.5 text-xs font-semibold text-[#385052] sm:col-span-2">Mô tả
                        <textarea value={description} onChange={(event) => setDescription(event.target.value)} className={`${textInputClass()} min-h-24`} maxLength={5000} required placeholder="Nêu tình huống và ảnh hưởng vận hành…" />
                      </label>
                      <div className="flex justify-end sm:col-span-2"><ActionButton type="submit" disabled={createIncident.isPending}>{createIncident.isPending ? "Đang tạo…" : "Tạo ticket sự cố"}</ActionButton></div>
                    </form>
                  </Panel>}

                  <Panel className="overflow-hidden">
                    <div className="border-b border-[#e4ece9] px-5 py-4"><h2 className="font-semibold text-[#2c4547]">Ticket trong phạm vi</h2><p className="mt-1 text-xs text-[#82918f]">{incidents.length} sự cố gần nhất</p></div>
                    {incidentsQuery.isLoading ? <QueryState loading onRetry={refresh} />
                      : incidentsQuery.isError ? <QueryState loading={false} error={incidentsQuery.error} onRetry={refresh} />
                        : incidents.length === 0 ? <QueryState loading={false} onRetry={refresh} empty emptyTitle="Chưa có sự cố ở địa điểm này" />
                          : <div className="divide-y divide-[#edf1ef]">{incidents.map((item) => <button type="button" key={item.id} onClick={() => setSelectedId(item.id)} className={`block w-full px-5 py-4 text-left hover:bg-[#f7faf8] ${selected?.id === item.id ? "bg-[#eef7f3]" : ""}`} data-testid={`incident-row-${item.id}`}>
                            <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-bold text-[#4d7470]">{item.ticketNo}</span><StatusTag value={item.severity} /><StatusTag value={item.status} /><span className="ml-auto text-[10px] text-[#839491]">{sourceNames[item.sourceType]}{item.sourceId ? ` · ${item.sourceId}` : ""}</span></div>
                            <p className="mt-2 text-sm font-semibold text-[#30484a]">{item.title}</p>
                            <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#718481]">{item.description}</p>
                            <p className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-[#839491]"><span>Người xử lý: {item.assigneeName || "Chưa phân công"}</span><span>·</span><span>SLA: {dateTime(item.slaDueAt)}</span></p>
                          </button>)}</div>}
                  </Panel>
                </div>

                <Panel className="overflow-hidden">
                  {!selected ? <div className="p-8 text-center"><AlertTriangle className="mx-auto h-7 w-7 text-[#9ab0aa]" /><p className="mt-3 text-sm font-semibold text-[#334b4d]">Chọn ticket để xem chi tiết</p></div>
                    : <>
                      <div className="border-b border-[#e4ece9] px-5 py-4">
                        <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-bold text-[#4d7470]">{selected.ticketNo}</span><StatusTag value={selected.status} /><StatusTag value={selected.severity} /></div>
                        <h2 className="mt-2 text-lg font-semibold text-[#2c4547]">{selected.title}</h2>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#647a77]">{selected.description}</p>
                        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-[#81918e]"><span>Nguồn: {sourceNames[selected.sourceType]}{selected.sourceId ? ` · ${selected.sourceId}` : ""}</span><span>Tạo bởi: {selected.reporterName}</span><span><Clock3 className="mr-1 inline h-3 w-3" />Hạn SLA: {dateTime(selected.slaDueAt)}</span></div>
                      </div>
                      {canManage && selected.status !== "closed" && <div className="grid gap-3 border-b border-[#e4ece9] bg-[#f8fbf9] p-4">
                        <label className="space-y-1.5 text-xs font-semibold text-[#385052]">Người xử lý
                          <select value={selected.assigneeId ?? ""} onChange={(event) => saveUpdate({ assigneeId: event.target.value || null, reason: updateReason || undefined })} disabled={updateIncident.isPending || assigneesQuery.isLoading} className={textInputClass()}>
                            <option value="">Chưa phân công</option>{(assigneesQuery.data ?? []).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                          </select>
                        </label>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="space-y-1.5 text-xs font-semibold text-[#385052]">Mức độ
                            <select value={selected.severity} onChange={(event) => saveUpdate({ severity: event.target.value as IncidentSeverity, reason: updateReason || undefined })} disabled={updateIncident.isPending} className={textInputClass()}>
                              {severityTypes.map((value) => <option key={value} value={value}>{severityNames[value]}</option>)}
                            </select>
                          </label>
                          <label className="space-y-1.5 text-xs font-semibold text-[#385052]">Trạng thái
                            <select value={selected.status} onChange={(event) => {
                              const next = event.target.value as IncidentStatus;
                              if (next === "closed" && !resolutionReason.trim()) {
                                setError("Nhập nguyên nhân xử lý trước khi đóng ticket.");
                                return;
                              }
                              saveUpdate({ status: next, reason: updateReason, ...(next === "closed" ? { resolutionReason } : {}) });
                            }} disabled={updateIncident.isPending} className={textInputClass()}>
                              {statusTypes.map((value) => <option key={value} value={value}>{statusNames[value]}</option>)}
                            </select>
                          </label>
                        </div>
                        <label className="space-y-1.5 text-xs font-semibold text-[#385052]">Lý do cập nhật / chuyển trạng thái
                          <input value={updateReason} onChange={(event) => setUpdateReason(event.target.value)} className={textInputClass()} placeholder="Bắt buộc khi đổi trạng thái" />
                        </label>
                        <label className="space-y-1.5 text-xs font-semibold text-[#385052]">Nguyên nhân xử lý khi đóng
                          <textarea value={resolutionReason} onChange={(event) => setResolutionReason(event.target.value)} className={`${textInputClass()} min-h-16`} placeholder="Ghi nguyên nhân và cách xử lý…" />
                        </label>
                      </div>}
                      {selected.status === "closed" && <div className="border-b border-[#e4ece9] bg-[#f8fbf9] px-5 py-3 text-xs text-[#5d746f]"><strong>Nguyên nhân xử lý:</strong> {selected.resolutionReason || "Chưa ghi nhận"}. Ticket đã đóng không thể sửa hoặc xóa.</div>}
                      <div className="space-y-5 p-5">
                        {selected.evidence.length > 0 && <section><h3 className="text-xs font-bold uppercase tracking-[.12em] text-[#67817c]">Chứng cứ</h3><ul className="mt-2 space-y-1.5">{selected.evidence.map((item) => <li key={item.id}><a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-[#176c70] hover:underline"><ExternalLink size={13} />{item.label}</a></li>)}</ul></section>}
                        <section><h3 className="text-xs font-bold uppercase tracking-[.12em] text-[#67817c]">Lịch sử xử lý</h3><div className="mt-2 space-y-2">{selected.history.map((item) => <div key={item.id} className="border-l-2 border-[#cbded7] pl-3"><p className="text-xs font-semibold text-[#405b58]">{item.eventType === "created" ? "Tạo ticket" : item.eventType === "status" ? `Trạng thái: ${statusNames[item.fromValue as IncidentStatus] ?? "—"} → ${statusNames[item.toValue as IncidentStatus] ?? "—"}` : item.eventType === "severity" ? `Mức độ: ${item.fromValue} → ${item.toValue}` : "Thay đổi người xử lý"}</p><p className="mt-0.5 text-[10px] text-[#82918f]">{item.actorName} · {dateTime(item.createdAt)}{item.reason ? ` · ${item.reason}` : ""}</p></div>)}</div></section>
                        <section><h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[.12em] text-[#67817c]"><MessageSquare size={13} />Trao đổi</h3><div className="mt-2 space-y-2">{selected.comments.map((item) => <article key={item.id} className="rounded-lg bg-[#f4f8f6] p-3"><p className="whitespace-pre-wrap text-xs leading-5 text-[#4d6461]">{item.content}</p><p className="mt-1.5 text-[10px] text-[#82918f]">{item.authorName} · {dateTime(item.createdAt)}</p></article>)}</div>
                          {selected.status !== "closed" && canCreate && <form onSubmit={submitComment} className="mt-3 flex gap-2"><input value={comment} onChange={(event) => setComment(event.target.value)} className={textInputClass()} maxLength={2000} placeholder="Viết bình luận…" required /><ActionButton type="submit" disabled={addComment.isPending}>{addComment.isPending ? "Đang gửi…" : "Gửi"}</ActionButton></form>}
                        </section>
                      </div>
                    </>}
                </Panel>
              </div>
            </>}
  </Module>;
}
