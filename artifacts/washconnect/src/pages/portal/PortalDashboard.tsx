import { Activity, AlertTriangle, ArrowUpRight, Building2, MapPin, ShieldCheck, Waves } from "lucide-react";
import {
  getGetDashboardAlertsQueryKey,
  getGetDashboardStatsQueryKey,
  getListLocationsQueryKey,
  useGetDashboardAlerts,
  useGetDashboardStats,
  useListLocations,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { Module, PageHeading, Panel, QueryState, StatusTag, isPartner, isSuperAdmin, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { Link } from "wouter";

export function PortalDashboard({ authContext }: { authContext?: PortalAuthContext }) {
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const partner = isPartner(auth);
  const statsQuery = useGetDashboardStats({ query: { queryKey: getGetDashboardStatsQueryKey(), enabled: admin } });
  const alertsQuery = useGetDashboardAlerts({ query: { queryKey: getGetDashboardAlertsQueryKey(), enabled: admin } });
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: partner } });
  const stats = statsQuery.data;
  const locations = locationsQuery.data ?? [];

  if (!auth && authQuery.isLoading) {
    return <Module><PageHeading eyebrow="Điều hành mạng lưới" title="Tổng quan mạng lưới" description="Cập nhật trực tiếp về toàn bộ hệ thống WashConnect." /><div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className="h-32 animate-pulse rounded-xl bg-[#e6efec]" />)}</div></Module>;
  }

  return (
    <Module>
      <PageHeading eyebrow={admin ? "Điều hành nền tảng" : "Không gian đối tác"} title={admin ? "Tổng quan mạng lưới" : "Phạm vi vận hành của bạn"} description={admin ? "Theo dõi chính xác mạng lưới toàn quốc qua dữ liệu từ các dịch vụ đang kết nối." : "Các địa điểm WashConnect được phân công cho bạn. Số liệu tài chính và thiết bị toàn nền tảng không khả dụng trong chế độ đối tác."} />
      {admin ? (
        <>
          {statsQuery.isError ? (
            <Panel className="mb-5"><QueryState loading={false} error={statsQuery.error} onRetry={() => void statsQuery.refetch()} /></Panel>
          ) : statsQuery.isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((item) => <div key={item} className="h-32 animate-pulse rounded-xl bg-[#e6efec]" />)}</div>
          ) : stats ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric icon={<Building2 />} label="Chi nhánh trong mạng lưới" value={stats.totalBranches} caption="Theo dữ liệu dịch vụ tổng quan" />
              <Metric icon={<Activity />} label="Lượt rửa đang hoạt động" value={stats.activeSessions} caption="Số liệu tại thời điểm hiện tại" />
              <Metric icon={<Waves />} label="Doanh thu hôm nay" value={money(stats.revenueToday)} caption="Đơn vị tiền tệ theo dữ liệu API" />
              <Metric icon={<ShieldCheck />} label="Tỷ lệ thiết bị trực tuyến" value={stats.onlineDevicesPercent == null ? "—" : `${stats.onlineDevicesPercent}%`} caption="Theo dữ liệu từ hệ thống" />
            </div>
          ) : (
            <Panel className="px-5 py-6 text-sm text-[#6c807e]">Dịch vụ đang kết nối chưa cung cấp số liệu tổng quan.</Panel>
          )}
          <div className="mt-5 grid gap-5 xl:grid-cols-[1.45fr_.8fr]">
            <Panel className="overflow-hidden">
              <div className="flex items-start justify-between gap-3 border-b border-[#e2ebe8] px-5 py-4">
                <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#43827d]">Cần chú ý</p><h2 className="mt-1 text-base font-semibold text-[#263f41]">Cảnh báo mạng lưới</h2></div>
                <span className="rounded-full bg-[#edf5f2] px-2.5 py-1 font-mono text-xs text-[#52736f]">{alertsQuery.data?.length ?? "—"}</span>
              </div>
              {alertsQuery.isLoading ? <div className="p-5"><div className="h-24 animate-pulse rounded-lg bg-[#edf3f1]" /></div>
                : alertsQuery.isError ? <QueryState loading={false} error={alertsQuery.error} onRetry={() => void alertsQuery.refetch()} />
                  : alertsQuery.data?.length ? <div className="divide-y divide-[#edf1ef]">{alertsQuery.data.map((alert) => <div key={alert.id} className="flex gap-3 px-5 py-4" data-testid={`alert-row-${alert.id}`}><span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${alert.level === "critical" || alert.level === "error" ? "bg-[#c96751]" : alert.level === "warning" ? "bg-[#c79c42]" : "bg-[#4f9a8b]"}`} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-[#304649]">{alert.message}</p><StatusTag value={alert.level} /></div><p className="mt-1 text-xs text-[#7b8e8c]">{alert.branchName || "Toàn mạng lưới"}{alert.deviceType ? ` · ${alert.deviceType}` : ""} · {new Date(alert.createdAt).toLocaleString("vi-VN")}</p></div></div>)}</div>
                    : <QueryState loading={false} error={undefined} onRetry={() => void alertsQuery.refetch()} empty emptyTitle="Không có cảnh báo" />}
            </Panel>
            <Panel className="flex flex-col justify-between overflow-hidden">
              <div className="p-5">
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-[#e6f2ef] text-[#176c70]"><MapPin className="h-5 w-5" /></div>
                <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#43827d]">Nền tảng điều hành</p>
                <h2 className="mt-2 text-xl font-semibold tracking-tight text-[#243d3f]">Quản trị toàn mạng lưới</h2>
                <p className="mt-2 text-sm leading-6 text-[#718381]">Quản lý tổ chức, đối tác và các địa điểm cũ tạo nên phạm vi vận hành.</p>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-[#e7eeeb] bg-[#f7faf8] p-4">
                <Link href="/organizations" className="inline-flex items-center gap-1.5 rounded-lg bg-[#176c70] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#105b60]">Tổ chức <ArrowUpRight className="h-3.5 w-3.5" /></Link>
                <Link href="/locations" className="inline-flex items-center gap-1.5 rounded-lg border border-[#cfddda] px-3.5 py-2.5 text-xs font-semibold text-[#3c6263] hover:bg-white">Địa điểm <ArrowUpRight className="h-3.5 w-3.5" /></Link>
              </div>
            </Panel>
          </div>
        </>
      ) : partner ? (
        <div className="grid gap-5 xl:grid-cols-[1.4fr_.7fr]">
          <Panel className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#e2ebe8] px-5 py-4"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#43827d]">Phạm vi được phân công</p><h2 className="mt-1 text-base font-semibold text-[#263f41]">Địa điểm của bạn</h2></div><span className="font-mono text-sm text-[#52736f]">{locations.length}</span></div>
            {locationsQuery.isLoading ? <div className="p-5"><div className="h-32 animate-pulse rounded-lg bg-[#edf3f1]" /></div> : locationsQuery.isError ? <QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} /> : locations.length ? <div className="divide-y divide-[#edf1ef]">{locations.map((location) => <div key={location.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4" data-testid={`location-summary-${location.id}`}><div><p className="font-semibold text-[#304649]">{location.locationName}</p><p className="mt-1 font-mono text-[11px] text-[#7b8e8c]">{location.locationCode} · {location.address || "Chưa có địa chỉ"}</p></div><StatusTag value={location.status} /></div>)}</div> : <QueryState loading={false} onRetry={() => void locationsQuery.refetch()} empty emptyTitle="Chưa có địa điểm được phân công" />}
          </Panel>
          <Panel className="p-5">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-[#e6f2ef] text-[#176c70]"><Activity className="h-5 w-5" /></div>
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#43827d]">Hàng đợi vận hành</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-[#243d3f]">Theo dõi hoạt động tại trạm</h2>
            <p className="mt-2 text-sm leading-6 text-[#718381]">Lượt xe theo từng địa điểm có trong trang vận hành. Số liệu toàn nền tảng không hiển thị với tài khoản đối tác.</p>
            <Link href="/operations" className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#176c70] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#105b60]">Mở vận hành <ArrowUpRight className="h-4 w-4" /></Link>
          </Panel>
        </div>
      ) : (
        <Panel className="p-6 text-sm text-[#718381]"><AlertTriangle className="mr-2 inline h-4 w-4 text-[#b2832f]" />Vai trò hiện tại không có quyền xem trang tổng quan.</Panel>
      )}
    </Module>
  );
}

function Metric({ icon, label, value, caption }: { icon: import("react").ReactNode; label: string; value: number | string; caption: string }) {
  return <Panel className="relative overflow-hidden p-4 sm:p-5"><div className="absolute right-0 top-0 h-20 w-20 translate-x-5 -translate-y-7 rounded-full bg-[#edf5f1]" /><div className="relative flex items-start justify-between gap-3"><div><p className="text-xs font-semibold text-[#728381]">{label}</p><p className="mt-3 font-mono text-[1.8rem] font-semibold tracking-[-.06em] text-[#20383b]">{value}</p></div><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#e6f2ee] text-[#267d77]">{icon}</span></div><p className="relative mt-3 text-[10px] text-[#879592]">{caption}</p></Panel>;
}

function money(value?: number) {
  return value == null ? "—" : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(value);
}

export default PortalDashboard;
