import { useState } from "react";
import { getGetNetworkSyncQueryKey, useGetNetworkSync, type NetworkSyncDevice } from "@workspace/api-client-react";
import { Link } from "wouter";
import { formatTime, Module, PageHeading, Panel, QueryState, StatusTag, textInputClass } from "@/components/portal/PortalPrimitives";

const KIND: Record<NetworkSyncDevice["kind"], string> = { kiosk: "Kiosk", gateway: "Gateway", machine: "Máy rửa", camera: "Camera", other: "Thiết bị khác" };
const settings = (row: NetworkSyncDevice) => row.kind === "kiosk" || row.kind === "gateway";
const SYNC: Record<NetworkSyncDevice["sync"], [string, string]> = { synced: ["active", "Đã đồng bộ"], behind: ["warning", "Chưa đồng bộ"], unknown: ["neutral", "Chưa báo"], offline: ["error", "Mất kết nối"] };
const RELEASE: Record<string, string> = { pending: "chờ thiết bị rảnh hoặc có mạng", sent: "đã gửi, chờ xác nhận", applied: "đã dùng", failed: "không dùng được", skipped: "không phù hợp", superseded: "đã thay bằng bản mới", cancelled: "đã dừng" };

export function NetworkSyncPage() {
  const query = useGetNetworkSync({ query: { queryKey: getGetNetworkSyncQueryKey(), refetchInterval: 15000 } }), [filter, setFilter] = useState("attention"), view = query.data;
  const rows = (view?.devices ?? []).filter((row) => filter === "all" || (filter === "attention" ? ["offline", "behind"].includes(row.sync) || (row.outboxPending ?? 0) > 0 : row.kind === filter));
  return <Module>
    <PageHeading eyebrow="Thiết bị" title="Kết nối và đồng bộ trạm" description="Kiosk, gateway, camera và máy rửa đang mất kết nối, chưa dùng cấu hình mới nhất hoặc còn dữ liệu chờ gửi." action={<select aria-label="Lọc thiết bị" value={filter} onChange={(event) => setFilter(event.target.value)} className={textInputClass()} data-testid="sync-filter"><option value="attention">Cần xử lý</option><option value="all">Tất cả</option>{Object.entries(KIND).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>} />
    {view && <p role="status" className="mb-3 text-sm text-[#385052]" data-testid="sync-summary">{view.stations} trạm, {view.stationsOffline} trạm có thiết bị mất kết nối, {view.stationsBehind} trạm chưa đồng bộ xong.</p>}
    <Panel className="overflow-hidden">{!view || query.isError || !rows.length ? <QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} empty emptyTitle={filter === "attention" ? "Không có thiết bị nào cần xử lý" : "Không có thiết bị nào"} />
      : <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead><tr><th className="px-5 py-3">Thiết bị</th><th>Trạm</th><th>Tình trạng</th><th>Tín hiệu gần nhất</th><th>Chờ gửi</th><th>Cấu hình phát hành</th><th><span className="sr-only">Mở</span></th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.deviceId}><td className="px-5 py-3 font-semibold">{row.name}<span className="block font-normal text-[#687d81]">{KIND[row.kind]}</span></td><td>{row.locationName}<span className="block text-[#687d81]">{row.partnerName ?? "Chưa có đối tác"}</span></td>
          <td>{!settings(row) && row.sync === "unknown" ? <StatusTag value="active" label="Đang kết nối" /> : <StatusTag value={SYNC[row.sync][0]} label={SYNC[row.sync][1]} />}{row.behindSince && row.sync === "behind" && <span className="block text-[#687d81]">Từ {formatTime(row.behindSince)}</span>}</td>
          <td>{row.lastSeenAt ? formatTime(row.lastSeenAt) : "Chưa kết nối lần nào"}</td><td className="tabular-nums">{row.outboxPending === null ? "Chưa báo" : row.outboxPending ? `${row.outboxPending} mục` : "Không có"}</td>
          <td>{row.releaseVersion === null ? settings(row) ? "Chưa nhận bản nào" : "Không áp dụng" : <>Phiên bản {row.releaseVersion}, {RELEASE[row.releaseStatus ?? ""]}{row.releaseMessage && <span className="block text-[#8a3b2f]">{row.releaseMessage}</span>}</>}</td>
          <td className="pr-5 text-right"><Link href={`/device-monitor?locationId=${row.locationId}`} className="font-semibold text-[#176c70]">Giám sát</Link></td></tr>)}</tbody></table></div>}</Panel>
    <p className="mt-3 text-xs text-[#687d81]">Khi mất mạng, kiosk không bán lượt mới và không tự coi khách đã trả tiền. Việc đã xảy ra được giữ lại và gửi bù khi có mạng.</p>
  </Module>;
}
