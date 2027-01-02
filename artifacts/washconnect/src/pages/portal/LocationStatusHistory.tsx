import { useState } from "react";
import { getListLocationStatusHistoryQueryKey, useListLocationStatusHistory, type Location } from "@workspace/api-client-react";
import { Panel, QueryState, StatusTag, textInputClass } from "@/components/portal/PortalPrimitives";

const size = 20;
/** Who changed the status of which station, when and why. */
export function LocationStatusHistory({ locations }: { locations: Location[] }) {
  const [locationId, setLocationId] = useState(""), [offset, setOffset] = useState(0);
  const params = { ...(locationId ? { locationId } : {}), limit: size, offset };
  const query = useListLocationStatusHistory(params, { query: { queryKey: getListLocationStatusHistoryQueryKey(params), refetchOnMount: "always" } });
  const rows = query.data?.items ?? [], total = query.data?.total ?? 0;
  return <Panel className="mt-4 overflow-hidden" data-testid="location-status-history">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4ece9] px-4 py-3 sm:px-5"><div><h2 className="text-sm font-semibold text-[#2c4547]">Lịch sử thay đổi trạng thái</h2><p className="mt-0.5 text-xs text-[#71827f]">{total} lần thay đổi, mới nhất ở trên</p></div>
      <select value={locationId} onChange={(event) => { setLocationId(event.target.value); setOffset(0); }} className={`${textInputClass()} sm:w-64`} aria-label="Xem lịch sử của trạm" data-testid="select-history-location"><option value="">Tất cả trạm</option>{locations.map((row) => <option key={row.id} value={row.id}>{row.locationName}</option>)}</select></div>
    {query.isLoading || query.isError || !rows.length ? <QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} empty emptyTitle="Chưa có thay đổi trạng thái nào" />
      : <ul className="divide-y divide-[#edf1ef]">{rows.map((row) => <li key={row.id} className="grid gap-x-4 gap-y-1.5 px-4 py-3 text-xs sm:grid-cols-[minmax(150px,1fr)_auto_minmax(200px,1.6fr)_auto] sm:items-center sm:px-5">
        <span><b className="text-sm text-[#2e4648]">{row.locationName}</b><span className="ml-2 font-mono text-[10px] text-[#71827f]">{row.locationCode}</span></span>
        <span className="flex items-center gap-1.5">{row.previousStatus && <><StatusTag value={row.previousStatus} /><span className="text-[#71827f]">sang</span></>}<StatusTag value={row.nextStatus} /></span>
        <span className="text-[#607674]">{row.reason || "Không ghi lý do"}</span><span className="text-[#71827f]">{row.changedByName || "Hệ thống"}, {new Date(row.createdAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}</span></li>)}</ul>}
    {total > size && <div className="flex items-center justify-between border-t border-[#edf1ef] px-4 py-2.5 text-xs text-[#607674] sm:px-5"><span>{offset + 1} đến {offset + rows.length} trong {total}</span><span className="flex gap-2"><button type="button" disabled={!offset} onClick={() => setOffset(offset - size)} className="rounded-md border border-[#dce7e2] px-3 py-1.5 font-semibold disabled:opacity-40">Trước</button><button type="button" disabled={offset + size >= total} onClick={() => setOffset(offset + size)} className="rounded-md border border-[#dce7e2] px-3 py-1.5 font-semibold disabled:opacity-40">Tiếp</button></span></div>}
  </Panel>;
}
