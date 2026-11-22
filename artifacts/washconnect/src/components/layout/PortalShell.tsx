import { Link, useLocation } from "wouter";
import { useClerk } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  Activity,
  Building2,
  Bell,
  CarFront,
  CreditCard,
  ChevronRight,
  CircleHelp,
  Cpu,
  Droplets,
  FileChartColumn,
  History,
  LayoutDashboard,
  MapPinned,
  Palette,
  ReceiptText,
  ShieldCheck,
  TriangleAlert,
  UsersRound,
  UserRoundSearch,
  Banknote,
  Tags,
  Wrench,
} from "lucide-react";
import {
  getListSalesReviewAlertsQueryKey,
  useListSalesReviewAlerts,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { basePath } from "@/auth/clerk";

type NavigationItem = { label: string; href: string; icon: typeof LayoutDashboard };
type NavigationSection = { title: string; description?: string; items: NavigationItem[] };

const adminNavigation: NavigationSection[] = [
  { title: "", items: [{ label: "Tổng quan", href: "/dashboard", icon: LayoutDashboard }] },
  { title: "MASTER DATA / PARTNER", description: "Tổ chức, đối tác, thương hiệu và mạng lưới trạm.", items: [
    { label: "Partner management", href: "/partners", icon: UsersRound },
    { label: "Tổ chức pháp nhân", href: "/organizations", icon: Building2 },
    { label: "Thương hiệu", href: "/brands", icon: Palette },
    { label: "Khu vực & địa giới", href: "/regions", icon: MapPinned },
    { label: "Trạm rửa", href: "/locations", icon: MapPinned },
  ] },
  { title: "MASTER DATA / CUSTOMER & VEHICLE", description: "Hồ sơ khách hàng và phương tiện dùng chung toàn hệ thống.", items: [
    { label: "Customer master", href: "/customers", icon: UserRoundSearch },
    { label: "Vehicle master", href: "/vehicles", icon: CarFront },
  ] },
  { title: "MASTER DATA / SERVICE", description: "Danh mục dịch vụ chuẩn và phạm vi áp dụng.", items: [
    { label: "Service master", href: "/service-catalog", icon: Wrench },
  ] },
  { title: "MASTER DATA / PRICING & PROGRAM", description: "Giá bán, chương trình ưu đãi, package và điều kiện áp dụng.", items: [
    { label: "Pricing, program & package", href: "/packages", icon: Tags },
  ] },
  { title: "PAYMENT & SETTLEMENT", description: "Đơn hàng, giao dịch thanh toán và đối soát.", items: [
    { label: "Đơn hàng", href: "/sales/orders", icon: Banknote },
    { label: "Biên nhận cần xác minh", href: "/sales/receipts", icon: ReceiptText },
    { label: "Duyệt hoàn tiền", href: "/sales/refunds", icon: CreditCard },
    { label: "Sổ cái giao dịch", href: "/sales/ledger", icon: History },
  ] },
  { title: "OPERATIONS MANAGEMENT", description: "Wash model, quy trình tại trạm, thiết bị và điều phối.", items: [
    { label: "Wash model & process", href: "/location-setup", icon: Droplets },
    { label: "Điều phối vận hành", href: "/operations", icon: Activity },
    { label: "Thiết bị & kết nối", href: "/devices", icon: Cpu },
  ] },
  { title: "PLATFORM ADMINISTRATION", description: "Quyền truy cập, báo cáo tập trung và xử lý sự cố.", items: [
    { label: "Tài khoản & quyền", href: "/access", icon: ShieldCheck },
    { label: "Báo cáo BI", href: "/reports", icon: FileChartColumn },
    { label: "Sự cố", href: "/incidents", icon: TriangleAlert },
  ] },
];
const partnerNavigation: NavigationSection[] = [
  { title: "", items: [{ label: "Tổng quan", href: "/dashboard", icon: LayoutDashboard }] },
  { title: "PARTNER MANAGEMENT", description: "Hồ sơ đối tác và các trạm được phân công.", items: [
    { label: "Hồ sơ đối tác", href: "/partner-profile", icon: UsersRound },
    { label: "Trạm rửa", href: "/locations", icon: MapPinned },
    { label: "Wash model & process", href: "/location-setup", icon: Droplets },
    { label: "Thiết bị & kết nối", href: "/devices", icon: Cpu },
  ] },
  { title: "OPERATIONS MANAGEMENT", description: "Theo dõi hoạt động và chất lượng tại trạm.", items: [
    { label: "Vận hành", href: "/operations", icon: Activity },
    { label: "Báo cáo BI", href: "/reports", icon: FileChartColumn },
    { label: "Sự cố", href: "/incidents", icon: TriangleAlert },
  ] },
];

export function PortalShell({
  auth,
  children,
}: {
  auth: PortalAuthContext;
  children: React.ReactNode;
}) {
  const [location, setLocation] = useLocation();
  const { signOut } = useClerk();
  const cache = useQueryClient();
  const isAdmin = auth.roles.some((role) => role.portalType === "super_admin");
  const [alertsOpen, setAlertsOpen] = useState(false);
  const reviewAlerts = useListSalesReviewAlerts({
    query: {
      queryKey: getListSalesReviewAlertsQueryKey(),
      enabled: isAdmin,
      refetchInterval: 30_000,
      refetchOnWindowFocus: true,
    },
  });
  const alertCount = (reviewAlerts.data?.receiptCount ?? 0) + (reviewAlerts.data?.refundCount ?? 0);
  const navigation = isAdmin ? adminNavigation : partnerNavigation;
  const roleLabel = isAdmin ? "SUPER ADMIN" : "PARTNER WORKSPACE";
  const devPortal = import.meta.env.DEV ? sessionStorage.getItem("washconnect-dev-portal") : null;
  const isDevelopmentPortal =
    devPortal === "super_admin" || devPortal === "partner";
  const exitPortal = () => {
    if (isDevelopmentPortal) {
      sessionStorage.removeItem("washconnect-dev-portal");
      cache.clear();
      setLocation("/");
      return;
    }
    void signOut({ redirectUrl: basePath || "/" });
  };

  return (
    <div className="wc-shell min-h-screen bg-[#f3f7f5] text-[#21393d]">
      <aside className="wc-sidebar fixed inset-y-0 left-0 z-30 hidden w-[252px] flex-col border-r border-[#203b3d] bg-[#102326] text-white lg:flex">
        <Link href="/dashboard" className="flex h-[76px] items-center gap-3 border-b border-white/10 px-5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#176c70] shadow-[0_6px_20px_rgba(23,108,112,.35)]"><Droplets size={19} /></span>
          <span className="min-w-0"><span className="block text-[11px] font-bold uppercase tracking-[.2em] text-[#9ec7bd]">Network control</span><span className="block text-lg font-bold tracking-tight">WashConnect</span></span>
        </Link>
        <div className="px-5 pb-3 pt-5"><span className="rounded-full border border-[#315457] bg-[#1b3639] px-2.5 py-1 font-mono text-[9px] font-semibold tracking-[.14em] text-[#b9d8d1]">{roleLabel}</span></div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4" aria-label="Main navigation">
          {navigation.map((section) => <section key={section.title || "overview"} className="mb-3">
            {section.title && <><p className="px-3 pb-1 pt-3 text-[9px] font-bold tracking-[.12em] text-[#8eaaa4]">{section.title}</p>{section.description && <p className="px-3 pb-1 text-[9px] leading-4 text-[#718f89]">{section.description}</p>}</>}
            <div className="space-y-1">{section.items.map(({ label, href, icon: Icon }) => {
              const active = location === href || (href !== "/dashboard" && location.startsWith(`${href}/`));
              return <Link key={href} href={href} className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] font-medium transition-all ${active ? "bg-[#1c4547] text-white shadow-[inset_2px_0_0_#56ba9e]" : "text-[#a8bfbb] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-nav-${href.slice(1)}`}><Icon size={16} className={active ? "text-[#76d0b5]" : "text-[#7f9c98]"} /><span className="flex-1">{label}</span>{active && <ChevronRight size={14} className="text-[#76d0b5]" />}</Link>;
            })}</div>
          </section>)}
        </nav>
        <div className="border-t border-white/10 p-4">
          <div className="mb-3 flex items-center gap-3 rounded-lg bg-white/[.04] p-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#214547] text-[#9fe0c8]">{isAdmin ? <ShieldCheck size={17} /> : <UsersRound size={17} />}</span>
            <span className="min-w-0"><span className="block truncate text-xs font-semibold">{auth.name}</span><span className="block truncate text-[10px] text-[#91aaa5]">{auth.email}</span></span>
          </div>
          <button type="button" onClick={exitPortal} className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-[#9fb6b2] transition hover:bg-white/5 hover:text-white" data-testid={isDevelopmentPortal ? "button-change-portal" : "button-sign-out"}>{isDevelopmentPortal ? "Chọn portal khác" : "Sign out"}</button>
        </div>
      </aside>

      <div className="min-h-screen lg:pl-[252px]">
        <header className="sticky top-0 z-20 flex h-[66px] items-center justify-between border-b border-[#dde8e4] bg-[#f9fcfa]/95 px-4 backdrop-blur-md sm:px-7">
          <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e2f1ec] text-[#257c73] lg:hidden"><Droplets size={18} /></span><div><p className="text-[9px] font-bold uppercase tracking-[.17em] text-[#65817b]">WashConnect / {isAdmin ? "Platform" : "Partner"}</p><p className="text-sm font-semibold text-[#294447]">{navigation.flatMap((section) => section.items).find((item) => item.href === location)?.label ?? "Network workspace"}</p></div></div>
          <div className="flex items-center gap-2">{isDevelopmentPortal ? <><span className="hidden items-center gap-2 rounded-full border border-[#d8e7e1] bg-white px-3 py-1.5 text-[10px] font-semibold text-[#55736e] sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-[#38a985]" /> Development · quyền thử nghiệm</span><button type="button" onClick={exitPortal} className="rounded-lg border border-[#d8e7e1] bg-white px-3 py-2 text-[10px] font-semibold text-[#55736e] hover:text-[#176c70]" data-testid="button-change-portal-header">Chọn portal</button></> : <span className="hidden items-center gap-2 rounded-full border border-[#d8e7e1] bg-white px-3 py-1.5 text-[10px] font-semibold text-[#55736e] sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-[#38a985]" /> Access scope active</span>}
            {isAdmin && <div className="relative">
              <button
                type="button"
                onClick={() => setAlertsOpen((open) => !open)}
                className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[#d9e5e1] bg-white text-[#718984] hover:text-[#176c70]"
                aria-label={`Thông báo công việc cần xử lý: ${alertCount}`}
                aria-expanded={alertsOpen}
                aria-haspopup="true"
                data-testid="button-sales-review-alerts"
              >
                <Bell size={16} />
                {alertCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#c45d48] px-1 text-[9px] font-bold text-white">{alertCount > 99 ? "99+" : alertCount}</span>}
              </button>
              {alertsOpen && <section className="absolute right-0 top-11 z-40 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-[#dce7e3] bg-white shadow-[0_16px_45px_rgba(23,54,53,.18)]" role="dialog" aria-label="Thông báo cần xử lý" data-testid="panel-sales-review-alerts">
                <div className="border-b border-[#edf1ef] px-4 py-3">
                  <p className="text-sm font-semibold text-[#294447]">Công việc cần xử lý</p>
                  <p className="mt-0.5 text-[10px] text-[#81918d]">{reviewAlerts.isLoading ? "Đang cập nhật…" : `${alertCount} biên nhận hoặc yêu cầu hoàn tiền đang chờ`}</p>
                </div>
                {reviewAlerts.isError ? <div className="p-4 text-xs text-[#995345]">
                  <p>Không tải được thông báo.</p>
                  <button type="button" onClick={() => void reviewAlerts.refetch()} className="mt-2 font-bold underline">Thử lại</button>
                </div> : reviewAlerts.data?.items.length ? <div className="max-h-[min(60vh,24rem)] overflow-y-auto py-1">
                  {reviewAlerts.data.items.map((alert) => <button
                    key={`${alert.kind}-${alert.recordId}`}
                    type="button"
                    onClick={() => {
                      const target = alert.kind === "receipt" ? "receipts" : "refunds";
                      const recordParam = alert.kind === "receipt" ? "receiptId" : "refundId";
                      setAlertsOpen(false);
                      setLocation(`/sales/${target}?orderId=${alert.orderId}&${recordParam}=${alert.recordId}`);
                    }}
                    className="block w-full border-b border-[#f0f4f2] px-4 py-3 text-left last:border-0 hover:bg-[#f5faf7] focus-visible:bg-[#f5faf7] focus-visible:outline-none"
                    data-testid={`sales-review-alert-${alert.kind}-${alert.recordId}`}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-[#355b56]">{alert.kind === "receipt" ? "Biên nhận cần xác minh" : "Yêu cầu hoàn tiền cần duyệt"}</span>
                        <span className="mt-1 block truncate font-mono text-[10px] text-[#63807a]">{alert.publicId} · Đơn {alert.orderPublicId}</span>
                        <span className="mt-0.5 block truncate text-[10px] text-[#879590]">{alert.customerName}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[10px] font-bold text-[#385052]">{new Intl.NumberFormat("vi-VN", { style: "currency", currency: alert.currency, maximumFractionDigits: 0 }).format(alert.amount)}</span>
                        <ChevronRight size={13} className="ml-auto mt-1 text-[#94aaa3]" />
                      </span>
                    </span>
                  </button>)}
                </div> : <div className="px-4 py-8 text-center">
                  <p className="text-xs font-semibold text-[#526c67]">Không có việc nào đang chờ</p>
                  <p className="mt-1 text-[10px] text-[#8a9994]">Thông báo mới sẽ xuất hiện tại đây.</p>
                </div>}
                <div className="flex gap-2 border-t border-[#edf1ef] p-2">
                  <Link href="/sales/receipts" onClick={() => setAlertsOpen(false)} className="flex-1 rounded-lg bg-[#edf6f1] px-2 py-2 text-center text-[10px] font-bold text-[#37786b] hover:bg-[#e1f0e8]">Biên nhận ({reviewAlerts.data?.receiptCount ?? 0})</Link>
                  <Link href="/sales/refunds" onClick={() => setAlertsOpen(false)} className="flex-1 rounded-lg bg-[#edf6f1] px-2 py-2 text-center text-[10px] font-bold text-[#37786b] hover:bg-[#e1f0e8]">Hoàn tiền ({reviewAlerts.data?.refundCount ?? 0})</Link>
                </div>
              </section>}
            </div>}
            <Link href="/support" className="flex h-9 w-9 items-center justify-center rounded-full border border-[#d9e5e1] bg-white text-[#718984] hover:text-[#176c70]" aria-label="Help"><CircleHelp size={16} /></Link>
          </div>
        </header>
        <div className="border-b border-[#e1eae6] bg-white px-4 py-2.5 lg:hidden">
          <nav className="flex gap-4 overflow-x-auto" aria-label="Mobile navigation">{navigation.map((section) => <div key={section.title || "overview"} className="shrink-0">
            {section.title && <span className="mb-1 block px-1 text-[9px] font-bold uppercase tracking-[.1em] text-[#829793]">{section.title}</span>}
            <div className="flex gap-1">{section.items.map(({ label, href, icon: Icon }) => <Link key={href} href={href} className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${location === href ? "bg-[#e7f3ee] text-[#176c70]" : "text-[#6c817c] hover:bg-[#f1f6f3]"}`}><Icon size={14} />{label}</Link>)}</div>
          </div>)}</nav>
        </div>
        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-7 lg:py-8">{children}</main>
        <footer className="flex items-center justify-between border-t border-[#e0e9e5] px-4 py-4 text-[10px] text-[#8a9b96] sm:px-7"><span>WashConnect · Tenant-scoped management</span><span className="hidden items-center gap-1.5 sm:flex"><FileChartColumn size={12} /> Activity is limited to assigned scope</span></footer>
      </div>
    </div>
  );
}
