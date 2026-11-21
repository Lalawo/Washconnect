import { useState } from "react";
import {
  getListBranchesQueryKey,
  getListIncidentsQueryKey,
  getGetMeQueryKey,
  useAddIncidentComment,
  useCreateIncident,
  useGetMe,
  useListBranches,
  useListIncidents,
  type IncidentSeverity,
  type IncidentSourceType,
} from "@workspace/api-client-react";
import { AlertTriangle, ExternalLink, MessageSquare, RefreshCw, ShieldCheck } from "lucide-react";

const severityLabel: Record<IncidentSeverity, string> = {
  critical: "Nghiêm trọng",
  high: "Cao",
  medium: "Trung bình",
  low: "Thấp",
};
const sourceLabel: Record<IncidentSourceType, string> = {
  visit: "Lượt rửa",
  payment: "Thanh toán",
  device: "Thiết bị",
  location: "Địa điểm",
};
const errorText = (error: unknown) => {
  const item = error as { data?: { error?: string }; message?: string };
  return item.data?.error || item.message || "Không thể hoàn tất thao tác.";
};
const formatDate = (value: string | Date) => new Date(value).toLocaleString("vi-VN");

export default function StaffIncidentsPage() {
  const me = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const canCreate = Boolean(me.data?.permissions.includes("incidents.write"));
  const branchesQuery = useListBranches({
    query: { queryKey: getListBranchesQueryKey(), retry: 1 },
  });
  const branches = branchesQuery.data ?? [];
  const [branchValue, setBranchValue] = useState("");
  const branchId = branches.some((branch) => String(branch.id) === branchValue)
    ? Number(branchValue)
    : branches[0]?.id ?? 0;
  const listParams = { branchId };
  const incidentsQuery = useListIncidents(listParams, {
    query: {
      queryKey: getListIncidentsQueryKey(listParams),
      enabled: branchId > 0,
      refetchInterval: 15000,
      refetchOnWindowFocus: true,
    },
  });
  const incidents = incidentsQuery.data ?? [];
  const createIncident = useCreateIncident();
  const addComment = useAddIncidentComment();
  const [sourceType, setSourceType] = useState<IncidentSourceType>("visit");
  const [sourceId, setSourceId] = useState("");
  const [severity, setSeverity] = useState<IncidentSeverity>("medium");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [evidenceLabel, setEvidenceLabel] = useState("");
  const [commentDrafts, setCommentDrafts] = useState<Record<number, string>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refresh = () => void incidentsQuery.refetch();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setMessage("");
    setError("");
    createIncident.mutate({
      data: {
        branchId,
        sourceType,
        ...(sourceType !== "location" ? { sourceId: sourceId.trim() } : {}),
        severity,
        title: title.trim(),
        description: description.trim(),
        ...(evidenceUrl.trim() ? {
          evidence: [{ url: evidenceUrl.trim(), label: evidenceLabel.trim() || "Chứng cứ" }],
        } : {}),
      },
    }, {
      onSuccess: (created) => {
        setTitle("");
        setDescription("");
        setSourceId("");
        setEvidenceUrl("");
        setEvidenceLabel("");
        setMessage(`Đã tạo ${created.ticketNo}. Hạn SLA: ${formatDate(created.slaDueAt)}.`);
        refresh();
      },
      onError: (mutationError) => setError(errorText(mutationError)),
    });
  };
  const submitComment = (event: React.FormEvent, incidentId: number) => {
    event.preventDefault();
    const content = commentDrafts[incidentId]?.trim();
    if (!content) return;
    setMessage("");
    setError("");
    addComment.mutate({ id: incidentId, data: { content } }, {
      onSuccess: () => {
        setCommentDrafts((current) => ({ ...current, [incidentId]: "" }));
        setMessage("Đã thêm bình luận vào sự cố.");
        refresh();
      },
      onError: (mutationError) => setError(errorText(mutationError)),
    });
  };

  return <div className="min-h-screen bg-[#0d1418] px-4 py-7 text-[#eaf4f1] sm:px-7">
    <div className="mx-auto max-w-6xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[#26383b] pb-5">
        <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#78c6b8]">SmartWash / Vận hành</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Sự cố tại điểm rửa</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[#9cb4b0]">Báo cáo sự cố gắn với lượt rửa, thanh toán, thiết bị hoặc địa điểm. Ticket chỉ hiển thị trong phạm vi được giao.</p></div>
        <button type="button" onClick={refresh} className="inline-flex items-center gap-2 rounded-lg border border-[#365052] px-3 py-2 text-xs font-semibold text-[#b4ceca] hover:bg-white/5"><RefreshCw size={14} />Làm mới</button>
      </header>

      {message && <div className="mb-4 rounded-lg border border-[#275b4b] bg-[#15352f] px-4 py-3 text-sm text-[#9de0c1]" role="status">{message}</div>}
      {error && <div className="mb-4 rounded-lg border border-[#68433d] bg-[#321f1d] px-4 py-3 text-sm text-[#ffc3b7]" role="alert">{error}</div>}
      {branchesQuery.isLoading ? <div className="rounded-xl border border-[#26383b] bg-[#111c20] p-6 text-sm text-[#9cb4b0]">Đang tải phạm vi chi nhánh…</div>
        : branchesQuery.isError ? <div className="rounded-xl border border-[#68433d] bg-[#211817] p-6"><p className="font-semibold text-[#ffe1d9]">Không tải được danh sách chi nhánh</p><p className="mt-2 text-sm text-[#c8a49c]">{errorText(branchesQuery.error)}</p></div>
          : branches.length === 0 ? <div className="rounded-xl border border-[#26383b] bg-[#111c20] p-8 text-center"><ShieldCheck className="mx-auto h-7 w-7 text-[#55ddc7]" /><h2 className="mt-3 font-semibold">Chưa có chi nhánh được cấp quyền</h2><p className="mt-2 text-sm text-[#9cb4b0]">Hãy nhờ quản lý gán phạm vi địa điểm cho tài khoản nhân viên.</p></div>
            : <>
              <section className="mb-5 rounded-xl border border-[#26383b] bg-[#111c20] p-4">
                <label className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[#a8c0bc]">Địa điểm làm việc
                  <select value={branchId} onChange={(event) => setBranchValue(event.target.value)} className="min-w-[220px] rounded-lg border border-[#365052] bg-[#0e1a1e] px-3 py-2.5 text-sm text-[#edf7f5]">
                    {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                  </select>
                </label>
              </section>
              <div className="grid items-start gap-5 lg:grid-cols-[minmax(310px,.75fr)_minmax(0,1.25fr)]">
                {canCreate && <section className="rounded-xl border border-[#26383b] bg-[#111c20]">
                  <div className="border-b border-[#26383b] px-5 py-4"><h2 className="font-semibold">Báo cáo sự cố</h2><p className="mt-1 text-xs text-[#8fa7a2]">Điền mã nguồn để gắn ticket với bản ghi hiện có.</p></div>
                  <form onSubmit={submit} className="grid gap-3 p-5">
                    <label className="grid gap-1.5 text-xs font-semibold text-[#aac2be]">Loại nguồn
                      <select value={sourceType} onChange={(event) => setSourceType(event.target.value as IncidentSourceType)} className="rounded-lg border border-[#365052] bg-[#0e1a1e] px-3 py-2.5 text-sm text-[#edf7f5]">
                        {Object.entries(sourceLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                    {sourceType !== "location" && <label className="grid gap-1.5 text-xs font-semibold text-[#aac2be]">Mã {sourceLabel[sourceType].toLocaleLowerCase("vi")}
                      <input value={sourceId} onChange={(event) => setSourceId(event.target.value)} className="rounded-lg border border-[#365052] bg-[#0e1a1e] px-3 py-2.5 text-sm text-[#edf7f5] outline-none focus:border-[#55ddc7]" required placeholder="Nhập mã nguồn" />
                    </label>}
                    <label className="grid gap-1.5 text-xs font-semibold text-[#aac2be]">Mức độ
                      <select value={severity} onChange={(event) => setSeverity(event.target.value as IncidentSeverity)} className="rounded-lg border border-[#365052] bg-[#0e1a1e] px-3 py-2.5 text-sm text-[#edf7f5]">
                        {(Object.entries(severityLabel) as Array<[IncidentSeverity, string]>).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                    <label className="grid gap-1.5 text-xs font-semibold text-[#aac2be]">Tiêu đề
                      <input value={title} onChange={(event) => setTitle(event.target.value)} className="rounded-lg border border-[#365052] bg-[#0e1a1e] px-3 py-2.5 text-sm text-[#edf7f5] outline-none focus:border-[#55ddc7]" minLength={3} maxLength={200} required />
                    </label>
                    <label className="grid gap-1.5 text-xs font-semibold text-[#aac2be]">Mô tả
                      <textarea value={description} onChange={(event) => setDescription(event.target.value)} className="min-h-24 rounded-lg border border-[#365052] bg-[#0e1a1e] px-3 py-2.5 text-sm text-[#edf7f5] outline-none focus:border-[#55ddc7]" maxLength={5000} required />
                    </label>
                    <label className="grid gap-1.5 text-xs font-semibold text-[#aac2be]">Liên kết ảnh / chứng cứ
                      <input type="url" value={evidenceUrl} onChange={(event) => setEvidenceUrl(event.target.value)} className="rounded-lg border border-[#365052] bg-[#0e1a1e] px-3 py-2.5 text-sm text-[#edf7f5] outline-none focus:border-[#55ddc7]" placeholder="https://…" />
                    </label>
                    {evidenceUrl && <label className="grid gap-1.5 text-xs font-semibold text-[#aac2be]">Tên chứng cứ
                      <input value={evidenceLabel} onChange={(event) => setEvidenceLabel(event.target.value)} className="rounded-lg border border-[#365052] bg-[#0e1a1e] px-3 py-2.5 text-sm text-[#edf7f5] outline-none focus:border-[#55ddc7]" placeholder="Ảnh máy, biên nhận…" />
                    </label>}
                    <button type="submit" disabled={createIncident.isPending} className="mt-1 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#32bca7] px-4 text-sm font-bold text-[#072420] hover:bg-[#55ddc7] disabled:opacity-50"><AlertTriangle size={15} />{createIncident.isPending ? "Đang gửi…" : "Gửi báo cáo"}</button>
                  </form>
                </section>}

                <section className="rounded-xl border border-[#26383b] bg-[#111c20]">
                  <div className="border-b border-[#26383b] px-5 py-4"><h2 className="font-semibold">Sự cố ở chi nhánh này</h2><p className="mt-1 text-xs text-[#8fa7a2]">Danh sách tự làm mới trong phạm vi được cấp.</p></div>
                  {incidentsQuery.isLoading ? <p className="p-6 text-sm text-[#9cb4b0]">Đang tải ticket…</p>
                    : incidentsQuery.isError ? <div className="p-6 text-sm text-[#ffc3b7]">{errorText(incidentsQuery.error)} <button type="button" onClick={refresh} className="ml-2 underline">Thử lại</button></div>
                      : incidents.length === 0 ? <div className="px-6 py-12 text-center"><AlertTriangle className="mx-auto h-7 w-7 text-[#698581]" /><p className="mt-3 text-sm font-semibold">Chưa có sự cố</p><p className="mt-1 text-xs text-[#8fa7a2]">Ticket mới sẽ hiển thị ở đây.</p></div>
                        : <div className="divide-y divide-[#26383b]">{incidents.map((incident) => <article key={incident.id} className="p-5">
                          <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs font-bold text-[#78c6b8]">{incident.ticketNo}</span><span className="rounded-full border border-[#385759] bg-[#172a2d] px-2 py-1 text-[10px] font-bold uppercase text-[#b7d8d1]">{severityLabel[incident.severity]}</span><span className="ml-auto text-[10px] text-[#8fa7a2]">{incident.status === "closed" ? "Đã đóng" : incident.status === "waiting" ? "Đang chờ" : incident.status === "in_progress" ? "Đang xử lý" : "Mới tiếp nhận"}</span></div>
                          <h3 className="mt-2 font-semibold text-[#e6f2ee]">{incident.title}</h3><p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-[#a1b7b3]">{incident.description}</p>
                          <p className="mt-2 text-[10px] text-[#809995]">Nguồn: {sourceLabel[incident.sourceType]}{incident.sourceId ? ` · ${incident.sourceId}` : ""} · SLA {formatDate(incident.slaDueAt)}{incident.assigneeName ? ` · ${incident.assigneeName}` : " · Chưa phân công"}</p>
                          {incident.evidence.map((item) => <a key={item.id} href={item.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#71d9c9] hover:underline"><ExternalLink size={12} />{item.label}</a>)}
                          {incident.resolutionReason && <p className="mt-2 rounded-md border border-[#34534a] bg-[#152b28] p-2 text-xs text-[#b4d8ca]"><strong>Đã xử lý:</strong> {incident.resolutionReason}</p>}
                          <div className="mt-3 space-y-2">{incident.comments.map((item) => <div key={item.id} className="rounded-lg bg-[#0d191c] p-3"><p className="whitespace-pre-wrap text-xs leading-5 text-[#b6cac6]">{item.content}</p><p className="mt-1 text-[10px] text-[#758e89]">{item.authorName} · {formatDate(item.createdAt)}</p></div>)}</div>
                          {incident.status !== "closed" && canCreate && <form onSubmit={(event) => submitComment(event, incident.id)} className="mt-3 flex gap-2">
                            <input value={commentDrafts[incident.id] ?? ""} onChange={(event) => setCommentDrafts((current) => ({ ...current, [incident.id]: event.target.value }))} className="min-w-0 flex-1 rounded-lg border border-[#365052] bg-[#0e1a1e] px-3 py-2 text-sm text-[#edf7f5] outline-none focus:border-[#55ddc7]" maxLength={2000} placeholder="Thêm bình luận…" required />
                            <button type="submit" disabled={addComment.isPending} className="inline-flex items-center gap-1 rounded-lg border border-[#365052] px-3 py-2 text-xs font-semibold text-[#b4ceca] hover:bg-white/5"><MessageSquare size={13} />Gửi</button>
                          </form>}
                        </article>)}</div>}
                </section>
              </div>
            </>}
    </div>
  </div>;
}
