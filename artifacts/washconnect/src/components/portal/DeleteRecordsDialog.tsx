import { useState } from "react";
import { deletePartners, deleteSites } from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, SubmitLabel } from "@/components/portal/PortalPrimitives";

export type DeletableRecord = { id: string; name: string; code: string };

/** Confirms and permanently deletes unused partners or stations, then lists the ones that were kept and why. */
export function DeleteRecordsDialog({ kind, records, onClose, onDeleted }: {
  kind: "partners" | "sites";
  records: DeletableRecord[];
  onClose: () => void;
  onDeleted: () => void;
}) {
  const noun = kind === "partners" ? "đối tác" : "trạm";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<{ deletedCount: number; kept: Array<DeletableRecord & { reason: string }> } | null>(null);

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      let deletedCount = 0;
      const kept: Array<DeletableRecord & { reason: string }> = [];
      for (let start = 0; start < records.length; start += 100) {
        const batch = records.slice(start, start + 100);
        const body = { ids: batch.map(({ id }) => id) };
        const response = kind === "partners" ? await deletePartners(body) : await deleteSites(body);
        deletedCount += response.deletedCount;
        for (const result of response.results) {
          const record = batch.find(({ id }) => id === result.id);
          if (!result.deleted && record) kept.push({ ...record, reason: result.error ?? "" });
        }
      }
      setOutcome({ deletedCount, kept });
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
      onDeleted();
    }
  };

  return <Dialog title={`Xoá ${noun}`} onClose={() => { if (!busy) onClose(); }}>
    <div className="space-y-4">
      {outcome ? <>
        <p role="status" className="text-sm text-[#334b4d]">Đã xoá {outcome.deletedCount} {noun}.{outcome.kept.length > 0 && ` Giữ lại ${outcome.kept.length} ${noun}:`}</p>
        {outcome.kept.length > 0 && <ul className="max-h-[45vh] space-y-2 overflow-y-auto">{outcome.kept.map((record) => <li key={record.id} className="rounded-lg border border-[#e8d3c9] bg-[#fff8f4] p-3 text-xs"><p className="font-semibold text-[#334b4d]">{record.name} · {record.code}</p><p className="mt-1 text-[#9a614f]">{record.reason}</p></li>)}</ul>}
      </> : <>
        <p className="text-sm leading-6 text-[#334b4d]">Xoá vĩnh viễn <strong>{records.length} {noun}</strong>? Thao tác này không hoàn tác được.</p>
        <ul className="max-h-[35vh] space-y-1 overflow-y-auto rounded-lg border border-[#e0e9e3] p-3 text-xs text-[#526c6b]">{records.map((record) => <li key={record.id}>{record.name} · <span className="font-mono">{record.code}</span></li>)}</ul>
        <p className="text-xs leading-5 text-[#718481]">{kind === "sites"
          ? "Chỉ xoá được trạm chưa khai trương và chưa phát sinh dữ liệu. Khoang, giờ mở cửa và cấu hình của trạm sẽ bị xoá theo."
          : "Chỉ xoá được đối tác không còn trạm, tài khoản, hợp đồng hoặc dữ liệu khác."} Mục không đủ điều kiện sẽ được giữ lại kèm lý do.</p>
        {error && <Feedback message={error} error />}
      </>}
      <div className="flex justify-end gap-2 border-t border-[#e4ece7] pt-3">
        <ActionButton kind="secondary" onClick={onClose} disabled={busy}>{outcome ? "Đóng" : "Hủy"}</ActionButton>
        {!outcome && <button type="button" onClick={() => void run()} disabled={busy} data-testid="button-confirm-delete" className="inline-flex min-h-10 items-center rounded-lg bg-[#a8432f] px-4 text-sm font-semibold text-white hover:bg-[#8f3725] disabled:opacity-60"><SubmitLabel pending={busy}>Xoá {records.length} {noun}</SubmitLabel></button>}
      </div>
    </div>
  </Dialog>;
}
