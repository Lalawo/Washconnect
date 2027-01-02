import { useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetSiteDevelopmentOverviewQueryKey, getGetSiteDevelopmentPipelineQueryKey, getGetSiteLaunchApprovalQueryKey, getListLocationsQueryKey,
  useDecideSiteLaunchApproval, useGetSiteLaunchApproval,
} from "@workspace/api-client-react";
import { CheckCircle2, AlertCircle, ShieldCheck } from "lucide-react";
import { ActionButton, errorText, QueryState, textInputClass, useSchemaReadinessRefresh } from "./PortalPrimitives";

const labels: Record<string, string> = {
  not_submitted: "Chưa gửi", submitted: "Chờ nền tảng duyệt", approved: "Đã duyệt", returned: "Đã trả lại",
};
/** Where each missing condition is completed. */
const setupTabs: Record<string, string> = { models: "models", vehicle_types: "models", services: "services", pricing: "pricing", payment: "payments", hours: "hours", staff: "staff", qc: "workflow" };
const fixHref = (code: string, locationId: string) => code === "master" ? `/locations?edit=${locationId}`
  : code === "equipment" || code === "resources" ? `/station-resources/${locationId}`
  : setupTabs[code] ? `/location-setup?locationId=${locationId}&tab=${setupTabs[code]}` : `/site-development?view=tasks&locationId=${locationId}`;
export function SiteLaunchApprovalPanel({ locationId, admin }: { locationId: string; admin: boolean }) {
  const cache = useQueryClient();
  const query = useGetSiteLaunchApproval(locationId, {
    query: {
      queryKey: getGetSiteLaunchApprovalQueryKey(locationId),
      enabled: Boolean(locationId),
      refetchInterval: (result) => result.state.error ? false : 30000,
    },
  });
  const schemaRetry = useSchemaReadinessRefresh([
    { error: query.error, isFetching: query.isFetching, retry: async () => { await query.refetch(); } },
  ], () => {
    void Promise.all([
      cache.invalidateQueries({ queryKey: getGetSiteLaunchApprovalQueryKey(locationId) }),
      cache.invalidateQueries({ queryKey: getListLocationsQueryKey() }),
    ]);
  });
  const mutation = useDecideSiteLaunchApproval();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const state = query.data;
  const decide = async (action: "submit" | "approve" | "return") => {
    setError(""); setNotice("");
    try {
      const data = await mutation.mutateAsync({ locationId, data: { action, note: note.trim() } });
      cache.setQueryData(getGetSiteLaunchApprovalQueryKey(locationId), data);
      for (const queryKey of [getListLocationsQueryKey(), getGetSiteDevelopmentPipelineQueryKey(), getGetSiteDevelopmentOverviewQueryKey()]) void cache.invalidateQueries({ queryKey });
      setNote("");
      setNotice(action === "submit" ? "Đã gửi yêu cầu khai trương." : action === "approve"
        ? "Đã duyệt. Trạm đã được kích hoạt." : "Đã trả lại để bổ sung.");
    } catch (cause) { setError(errorText(cause)); }
  };
  if (!locationId) return null;
  return <section className="m-4 overflow-hidden rounded-xl border border-[#d6e5dd] bg-white" data-testid="site-launch-approval">
    <header className="flex gap-3 border-b border-[#e5ede8] bg-[#f4faf7] p-4">
      <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#277c68]" />
      <div><h3 className="text-sm font-semibold text-[#2c4847]">Phê duyệt khai trương</h3>
        <p className="mt-1 text-xs leading-5 text-[#728780]">Checklist được đối chiếu với cấu hình thật. Cấu hình thay đổi sau duyệt cần gửi duyệt lại; chưa duyệt không thể kích hoạt hoặc nhận xe.</p>
      </div>
    </header>
    {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} /> : query.isError
      ? <QueryState loading={false} error={query.error} schemaRetry={schemaRetry} onRetry={() => void query.refetch()} /> : state && <>
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-xs">
          <b className="rounded-full bg-[#edf4f0] px-3 py-1.5 text-[#376e5c]">{labels[state.status]}</b>
          {state.status === "approved" && !state.approvalValid && <span className="text-amber-700">Phê duyệt không còn hợp lệ với cấu hình hiện tại</span>}
          <button type="button" onClick={() => void query.refetch()} className="ml-auto font-semibold text-[#277c68]">Đối chiếu lại</button>
        </div>
        <div className="grid gap-2 p-4 sm:grid-cols-2">
          {state.checks.map(check => <div key={check.code} className={`flex gap-2 rounded-lg border p-3 ${check.passed ? "border-[#d8e9df] bg-[#f7fbf8]" : "border-amber-200 bg-amber-50/60"}`}>
            {check.passed ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-[#368264]" /> : <AlertCircle size={15} className="mt-0.5 shrink-0 text-amber-600" />}
            <div><b className="text-xs text-[#3a5950]">{check.title}</b><p className="mt-1 text-[11px] leading-4 text-[#74877f]">{check.detail}</p>{!check.passed && <Link href={fixHref(check.code, locationId)} className="mt-1.5 inline-block text-xs font-semibold text-[#176c70] hover:underline" data-testid={`link-fix-${check.code}`}>Hoàn tất mục này</Link>}</div>
          </div>)}
        </div>
        {error && <p role="alert" className="mx-4 mb-3 text-xs text-red-700">{error}</p>}
        {notice && <p role="status" className="mx-4 mb-3 text-xs text-[#277c68]">{notice}</p>}
        <div className="space-y-3 border-t border-[#e5ede8] p-4">
          <label className="block text-xs font-semibold text-[#607970]">Ghi chú yêu cầu / quyết định
            <textarea key={locationId} value={note} onChange={event => setNote(event.target.value)} rows={2} minLength={3} maxLength={2000} className={`${textInputClass()} mt-2 h-auto py-2`} placeholder="Ghi kết quả rà soát, lý do hoặc thông tin cần bổ sung…" />
          </label>
          <div className="flex flex-wrap gap-2">
            {state.status !== "submitted" && !state.approvalValid && <ActionButton onClick={() => void decide("submit")} disabled={mutation.isPending || note.trim().length < 3}>Gửi yêu cầu khai trương</ActionButton>}
            {admin && state.status === "submitted" && <>
              <ActionButton onClick={() => void decide("approve")} disabled={mutation.isPending || !state.ready || note.trim().length < 3}>Duyệt khai trương</ActionButton>
              <ActionButton kind="secondary" onClick={() => void decide("return")} disabled={mutation.isPending || note.trim().length < 3}>Trả lại bổ sung</ActionButton>
            </>}
          </div>
        </div>
        <div className="border-t border-[#e5ede8] p-4"><h4 className="mb-2 text-xs font-semibold text-[#47665b]">Lịch sử yêu cầu & quyết định</h4>
          {!state.history.length ? <p className="text-xs text-[#87988e]">Chưa có yêu cầu.</p> : <ol className="space-y-3">{state.history.map(event => <li key={event.id} className="border-l-2 border-[#d3e5d9] pl-3 text-xs text-[#698275]">
            <b>{event.action === "submitted" ? "Gửi yêu cầu" : event.action === "approved" ? "Duyệt khai trương" : "Trả lại"}</b>
            <p className="mt-1">{event.actorName || "Tài khoản hệ thống"} · {new Date(event.createdAt).toLocaleString("vi-VN")}</p>
            <p className="mt-1 whitespace-pre-wrap">{event.note}</p>
          </li>)}</ol>}
        </div>
      </>}
  </section>;
}
