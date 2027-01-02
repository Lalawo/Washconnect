import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Clock3, Pencil, Plus } from "lucide-react";
import {
  getGetSiteDevelopmentOverviewQueryKey, getGetSiteDevelopmentPipelineQueryKey, getListFranchiseLocationProposalsQueryKey,
  useAddFranchiseLocationMilestone, useUpdateFranchiseLocationMilestone, type FranchiseLocationMilestone, type FranchiseLocationProposal,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, formatDate, FormField, SubmitLabel, textInputClass } from "@/components/portal/PortalPrimitives";

const names: Record<FranchiseLocationMilestone["status"], string> = { planned: "Dự kiến", in_progress: "Đang thực hiện", completed: "Hoàn tất" };

function MilestoneDialog({ proposal, milestone, onClose }: { proposal: FranchiseLocationProposal; milestone?: FranchiseLocationMilestone; onClose: () => void }) {
  const client = useQueryClient();
  const add = useAddFranchiseLocationMilestone(), update = useUpdateFranchiseLocationMilestone();
  const [name, setName] = useState(milestone?.name ?? ""), [plannedDate, setPlannedDate] = useState(milestone?.plannedDate ?? ""), [notes, setNotes] = useState(milestone?.notes ?? "");
  const [status, setStatus] = useState(milestone?.status ?? "planned");
  const [problem, setProblem] = useState("");
  const pending = add.isPending || update.isPending;
  const done = {
    onSuccess: () => { for (const queryKey of [getListFranchiseLocationProposalsQueryKey(), getGetSiteDevelopmentPipelineQueryKey(), getGetSiteDevelopmentOverviewQueryKey()]) void client.invalidateQueries({ queryKey }); onClose(); },
    onError: (error: unknown) => setProblem(errorText(error)),
  };
  const submit = (event: FormEvent) => {
    event.preventDefault(); setProblem("");
    if (name.trim().length < 2 || !plannedDate) { setProblem("Nhập tên mốc và ngày dự kiến."); return; }
    if (milestone) update.mutate({ id: proposal.id, milestoneId: milestone.id, data: { status, plannedDate, notes: notes.trim() } }, done);
    else add.mutate({ id: proposal.id, data: { name: name.trim(), plannedDate, notes: notes.trim() } }, done);
  };
  return <Dialog title={milestone ? `Cập nhật mốc: ${milestone.name}` : "Thêm mốc triển khai"} onClose={onClose}><form noValidate onSubmit={submit} className="space-y-4">
    {!milestone && <FormField label="Tên mốc"><input autoFocus value={name} maxLength={160} onChange={(event) => setName(event.target.value)} className={textInputClass()} data-testid="input-milestone-name" /></FormField>}
    <div className="grid gap-3 sm:grid-cols-2">{milestone && <FormField label="Tiến độ"><select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className={textInputClass()} data-testid="select-milestone-status">{Object.entries(names).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField>}
      <FormField label="Ngày dự kiến"><input type="date" value={plannedDate} onChange={(event) => setPlannedDate(event.target.value)} className={textInputClass()} data-testid="input-milestone-date" /></FormField></div>
    <FormField label="Ghi chú"><textarea rows={3} maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} className={textInputClass()} data-testid="input-milestone-notes" /></FormField>
    {problem && <Feedback message={problem} error />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={pending} testId="button-save-milestone"><SubmitLabel pending={pending}>{milestone ? "Lưu tiến độ" : "Thêm mốc"}</SubmitLabel></ActionButton></div>
  </form></Dialog>;
}

/** Progress of a proposal. It stays open for updates after approval, when the building work really happens. */
export function ProposalMilestones({ proposal, canUpdate }: { proposal: FranchiseLocationProposal; canUpdate: boolean }) {
  const [open, setOpen] = useState<{ milestone?: FranchiseLocationMilestone } | null>(null);
  const editable = canUpdate && proposal.status !== "rejected";
  return <section className="mt-4" data-testid={`proposal-milestones-${proposal.id}`}>
    <div className="mb-2 flex items-center justify-between gap-2"><h3 className="text-xs font-bold text-[#46625a]">Tiến độ triển khai<span className="ml-2 font-normal text-[#71847c]">{proposal.milestones.filter((row) => row.status === "completed").length}/{proposal.milestones.length} xong</span></h3>
      {editable && proposal.milestones.length < 20 && <button type="button" onClick={() => setOpen({})} className="inline-flex items-center gap-1 text-xs font-semibold text-[#377e70] hover:underline" data-testid="button-add-milestone"><Plus size={12} />Thêm mốc</button>}</div>
    <ul className="space-y-2">{proposal.milestones.map((row, index) => <li key={row.id} className="flex gap-3 rounded-lg border border-[#e5ede8] bg-white p-3" data-testid={`proposal-milestone-${row.id}`}>
      <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] ${row.status === "completed" ? "bg-[#e6f3eb] text-[#4c9677]" : row.status === "in_progress" ? "bg-[#eef5f5] text-[#538b89]" : "bg-[#f2f5f2] text-[#71847c]"}`}>{row.status === "completed" ? <Check size={12} /> : row.status === "in_progress" ? <Clock3 size={12} /> : index + 1}</span>
      <div className="min-w-0 flex-1"><b className="text-xs text-[#3f5b52]">{row.name}</b><p className="mt-0.5 text-[11px] text-[#71847c]">{names[row.status]}, {formatDate(row.plannedDate)}{row.actorName && `, ${row.actorName} cập nhật`}</p>{row.notes && <p className="mt-1 text-[11px] leading-4 text-[#607674]">{row.notes}</p>}</div>
      {editable && <button type="button" onClick={() => setOpen({ milestone: row })} className="inline-flex shrink-0 items-center gap-1 self-start text-xs font-semibold text-[#377e70] hover:underline" aria-label={`Cập nhật mốc ${row.name}`} data-testid={`button-update-milestone-${row.id}`}><Pencil size={11} />Cập nhật</button>}
    </li>)}</ul>
    {open && <MilestoneDialog proposal={proposal} milestone={open.milestone} onClose={() => setOpen(null)} />}
  </section>;
}
