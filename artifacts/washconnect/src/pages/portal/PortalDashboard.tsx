import { Activity, AlertTriangle, ArrowUpRight, Building2, MapPin, ShieldCheck, Waves } from "lucide-react";
import type { UseQueryResult } from "@tanstack/react-query";
import {
  getGetDashboardAlertsQueryKey,
  getGetNationwideBiQueryKey,
  getListLocationsQueryKey,
  useGetDashboardAlerts,
  useGetNationwideBi,
  useListLocations,
  type Alert,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { Module, PageHeading, Panel, QueryState, StatusTag, isPartner, isSuperAdmin, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { Link } from "wouter";

export function PortalDashboard({ authContext }: { authContext?: PortalAuthContext }) {
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const partner = isPartner(auth);
  const biQuery = useGetNationwideBi(undefined, {
    query: { queryKey: getGetNationwideBiQueryKey(), enabled: admin || partner, refetchInterval: 60000 },
  });
  const alertsQuery = useGetDashboardAlerts({ query: { queryKey: getGetDashboardAlertsQueryKey(), enabled: admin || partner, refetchInterval: 60000 } });
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: partner } });
  const bi = biQuery.data;
  const locations = locationsQuery.data ?? [];
  const activeSessions = bi?.branches.reduce((sum, branch) => sum + branch.activeSessions, 0) ?? 0;

  if (!auth && authQuery.isLoading) {
    return <Module><PageHeading eyebrow="Điều hành mạng lưới" title="Tổng quan mạng lưới" description="Cập nhật trực tiếp về toàn bộ hệ thống WashConnect." /><div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className="h-32 animate-pulse rounded-xl bg-[#e6efec]" />)}</div></Module>;
  }

  return (
    <Module>
      <PageHeading eyebrow={admin ? "Điều hành nền tảng" : "Không gian đối tác"} title={admin ? "Tổng quan mạng lưới" : "Phạm vi vận hành của bạn"} description={admin ? "Theo dõi số liệu thực theo phiên hoàn tất, thiết bị và đối soát." : "Số liệu chỉ bao gồm các địa điểm được phân công cho tài khoản của bạn."} />
      {admin ? (
        <>
          {biQuery.isError ? (
            <Panel className="mb-5"><QueryState loading={false} error={biQuery.error} onRetry={() => void biQuery.refetch()} /></Panel>
          ) : biQuery.isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((item) => <div key={item} className="h-32 animate-pulse rounded-xl bg-[#e6efec]" />)}</div>
          ) : bi ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric icon={<Building2 />} label="Địa điểm trong mạng lưới" value={bi.branches.length} caption="Trong phạm vi quyền quản trị" />
              <Metric icon={<Activity />} label="Lượt rửa đang hoạt động" value={activeSessions} caption="Trạng thái hiện tại" />
              <Metric icon={<Waves />} label="Giá trị phiên 30 ngày" value={money(bi.summary.revenue)} caption="Phiên hoàn tất, không đồng nghĩa tiền đã nhận" />
              <Metric icon={<ShieldCheck />} label="Thiết bị đang online" value={`${bi.summary.activeDevices} / ${bi.summary.totalDevices}`} caption={`${bi.summary.deviceUptimePercent}% online hiện tại`} />
            </div>
          ) : (
            <Panel className="px-5 py-6 text-sm text-[#6c807e]">Chưa có dữ liệu báo cáo trong phạm vi này.</Panel>
          )}
          <div className="mt-4 grid gap-4 xl:grid-cols-[1.45fr_.8fr]">
            <Alerts query={alertsQuery} />
            <Panel className="flex flex-col justify-between overflow-hidden">
              <div className="p-4">
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-[#e6f2ef] text-[#176c70]"><MapPin className="h-5 w-5" /></div>
                <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#43827d]">Nền tảng điều hành</p>
                <h2 className="mt-2 text-lg font-semibold tracking-tight text-[#243d3f]">Quản trị toàn mạng lưới</h2>
                <p className="mt-1.5 text-xs leading-5 text-[#718381]">Quản lý tổ chức, đối tác và địa điểm trong phạm vi vận hành.</p>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-[#e7eeeb] bg-[#f7faf8] p-3.5">
                <Link href="/organizations" className="inline-flex items-center gap-1.5 rounded-lg bg-[#176c70] px-3 py-2 text-[11px] font-semibold text-white hover:bg-[#105b60]">Tổ chức <ArrowUpRight className="h-3.5 w-3.5" /></Link>
                <Link href="/locations" className="inline-flex items-center gap-1.5 rounded-lg border border-[#cfddda] px-3 py-2 text-[11px] font-semibold text-[#3c6263] hover:bg-white">Địa điểm <ArrowUpRight className="h-3.5 w-3.5" /></Link>
              </div>
            </Panel>
          </div>
        </>
      ) : partner ? (
        <div className="grid gap-5 xl:grid-cols-[1.4fr_.7fr]">
          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#e2ebe8] px-5 py-4"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#43827d]">Phạm vi được phân công</p><h2 className="mt-1 text-base font-semibold text-[#263f41]">Địa điểm của bạn</h2></div><span className="font-mono text-sm text-[#52736f]">{locations.length}</span></div>
            {biQuery.isError ? <div className="p-5"><QueryState loading={false} error={biQuery.error} onRetry={() => void biQuery.refetch()} /></div> : biQuery.isLoading ? <div className="grid gap-3 p-4 sm:grid-cols-2"><div className="h-24 animate-pulse rounded-lg bg-[#edf3f1]" /><div className="h-24 animate-pulse rounded-lg bg-[#edf3f1]" /></div> : bi && <div className="grid gap-3 border-b border-[#e2ebe8] p-4 sm:grid-cols-2"><Metric icon={<Activity />} label="Phiên đang hoạt động" value={activeSessions} caption="Tại địa điểm được cấp" /><Metric icon={<Waves />} label="Giá trị phiên 30 ngày" value={money(bi.summary.revenue)} caption="Phiên hoàn tất trong phạm vi" /><Metric icon={<ShieldCheck />} label="Thiết bị đang online" value={`${bi.summary.activeDevices} / ${bi.summary.totalDevices}`} caption={`${bi.summary.deviceUptimePercent}% online hiện tại`} /><Metric icon={<Building2 />} label="Khách quay lại" value={`${bi.summary.repeatCustomers} / ${bi.summary.uniqueCustomers}`} caption={`${bi.summary.repeatCustomerRate}% khách có nhiều phiên`} /></div>}
            {locationsQuery.isLoading ? <div className="p-5"><div className="h-32 animate-pulse rounded-lg bg-[#edf3f1]" /></div> : locationsQuery.isError ? <QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} /> : locations.length ? <div className="divide-y divide-[#edf1ef]">{locations.map((location) => <div key={location.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4" data-testid={`location-summary-${location.id}`}><div><p className="font-semibold text-[#304649]">{location.locationName}</p><p className="mt-1 font-mono text-[11px] text-[#7b8e8c]">{location.locationCode} · {location.address || "Chưa có địa chỉ"}</p></div><StatusTag value={location.status} /></div>)}</div> : <QueryState loading={false} onRetry={() => void locationsQuery.refetch()} empty emptyTitle="Chưa có địa điểm được phân công" />}
          </Panel>
          <Alerts query={alertsQuery} />
        </div>
      ) : (
        <Panel className="p-6 text-sm text-[#718381]"><AlertTriangle className="mr-2 inline h-4 w-4 text-[#b2832f]" />Vai trò hiện tại không có quyền xem trang tổng quan.</Panel>
      )}
    </Module>
  );
}

const DEVICE: Record<string, string> = { kiosk: "Kiosk", wash_machine: "Máy rửa", camera: "Camera" };

/** Things a person has to settle; station alerts open the page where that is done. */
function Alerts({ query }: { query: UseQueryResult<Alert[]> }) {
  return (
    <Panel className="self-start overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[#e2ebe8] px-5 py-4">
        <h2 className="text-base font-semibold text-[#263f41]">Cần chú ý</h2>
        <span className="rounded-full bg-[#edf5f2] px-2.5 py-1 font-mono text-xs text-[#52736f]">{query.data?.length ?? "—"}</span>
      </div>
      {query.isLoading ? <div className="p-5"><div className="h-24 animate-pulse rounded-lg bg-[#edf3f1]" /></div>
        : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} />
          : query.data?.length ? <ul className="divide-y divide-[#edf1ef]">{query.data.map((alert) => <li key={alert.id} className="flex items-start gap-3 px-5 py-3.5" data-testid={`alert-row-${alert.id}`}>
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${alert.level === "critical" || alert.level === "error" ? "bg-[#c96751]" : alert.level === "warning" ? "bg-[#c79c42]" : "bg-[#4f9a8b]"}`} />
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-[#304649]">{alert.message}</p><p className="mt-0.5 text-xs text-[#687d81]">{alert.branchName || "Toàn mạng lưới"}{alert.deviceType ? `, ${DEVICE[alert.deviceType] ?? alert.deviceType}` : ""}, {new Date(alert.createdAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}</p></div>
            {alert.locationId && <Link href={`/operations/w-station?locationId=${alert.locationId}`} className="shrink-0 rounded-lg border border-[#cfddda] px-3 py-2 text-xs font-semibold text-[#176c70] hover:bg-[#f3f8f6]">Xử lý</Link>}
          </li>)}</ul>
            : <QueryState loading={false} error={undefined} onRetry={() => void query.refetch()} empty emptyTitle="Không có việc nào cần chú ý" />}
    </Panel>
  );
}

function Metric({ icon, label, value, caption }: { icon: import("react").ReactNode; label: string; value: number | string; caption: string }) {
  return <Panel className="relative overflow-hidden p-3.5"><div className="absolute right-0 top-0 h-16 w-16 translate-x-4 -translate-y-6 rounded-full bg-[#edf5f1]" /><div className="relative flex items-start justify-between gap-2.5"><div className="min-w-0"><p className="text-[11px] font-semibold leading-4 text-[#728381]">{label}</p><p className="mt-2 font-mono text-2xl font-semibold tracking-[-.06em] text-[#20383b]">{value}</p></div><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e6f2ee] text-[#267d77] [&>svg]:h-4 [&>svg]:w-4">{icon}</span></div><p className="relative mt-2 text-[9px] leading-4 text-[#879592]">{caption}</p></Panel>;
}

function money(value?: number) {
  return value == null ? "—" : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(value);
}

export default PortalDashboard;
