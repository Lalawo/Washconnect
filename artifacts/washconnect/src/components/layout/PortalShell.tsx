import { Link, useLocation } from "wouter";
import { useClerk } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  Activity,
  BarChart3,
  Building2,
  Bell,
  CarFront,
  CreditCard,
  ChevronDown,
  Clock3,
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
  Settings2,
} from "lucide-react";
import {
  getListSalesReviewAlertsQueryKey,
  useListSalesReviewAlerts,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { basePath } from "@/auth/clerk";

type NavigationItem = { label: string; href: string; icon: typeof LayoutDashboard };
type NavigationSection = { title: string; description?: string; items: NavigationItem[] };
type SalesReviewAlertItem = {
  kind: "receipt" | "refund";
  recordId: number;
  orderId: number;
  publicId: string;
  orderPublicId: string;
  customerName: string;
  currency: string;
  amount: number;
};

const adminNavigation: NavigationSection[] = [
  { title: "Dashboard", description: "Tổng quan nền tảng", items: [
    { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { label: "Platform KPI", href: "/admin-preview/platform-kpi", icon: Activity },
    { label: "Partner Ranking", href: "/admin-preview/partner-ranking", icon: UsersRound },
    { label: "Site Ranking", href: "/admin-preview/site-ranking", icon: MapPinned },
    { label: "Revenue Analytics", href: "/admin-preview/revenue-analytics", icon: Banknote },
    { label: "Wash Analytics", href: "/admin-preview/wash-analytics", icon: Droplets },
    { label: "Platform Analytics · full preview", href: "/admin-preview/dashboard-analytics", icon: BarChart3 },
  ] },
  { title: "Province Management", description: "Địa lý và hiệu suất địa bàn", items: [
    { label: "Province List", href: "/regions", icon: MapPinned },
    { label: "Province 360", href: "/admin-preview/province-360", icon: Building2 },
    { label: "Province Performance", href: "/admin-preview/province-performance", icon: FileChartColumn },
    { label: "Province Map", href: "/admin-preview/province-map", icon: MapPinned },
    { label: "Địa giới hành chính", href: "/geography", icon: MapPinned },
  ] },
  { title: "Partner Management", description: "Hồ sơ đối tác và hiệu suất", items: [
    { label: "Partner List", href: "/partners", icon: UsersRound },
    { label: "Partner 360 · chọn từ danh sách", href: "/partners", icon: Building2 },
    { label: "Partner Performance", href: "/admin-preview/partner-performance", icon: FileChartColumn },
    { label: "Partner Site Performance", href: "/admin-preview/partner-site-performance", icon: MapPinned },
    { label: "Partner Customer Analytics", href: "/admin-preview/partner-customer-analytics", icon: UserRoundSearch },
    { label: "Partner Vehicle Analytics", href: "/admin-preview/partner-vehicle-analytics", icon: CarFront },
    { label: "Partner Service History", href: "/admin-preview/partner-service-history", icon: History },
    { label: "Partner Revenue", href: "/admin-preview/partner-revenue", icon: Banknote },
  ] },
  { title: "Customer & Vehicle", description: "Master data và hồ sơ 360 toàn mạng lưới", items: [
    { label: "Customer List", href: "/customers", icon: UserRoundSearch },
    { label: "Customer 360", href: "/customers?view=360", icon: UserRoundSearch },
    { label: "Vehicle List", href: "/vehicles", icon: CarFront },
    { label: "Vehicle 360", href: "/vehicles?view=360", icon: CarFront },
  ] },
  { title: "Wash Site Management", description: "Danh mục, cấu hình và hiệu suất trạm", items: [
    { label: "Wash Site List", href: "/locations", icon: MapPinned },
    { label: "Wash Site 360", href: "/admin-preview/wash-site-360", icon: Building2 },
    { label: "Wash Site Map", href: "/admin-preview/wash-site-map", icon: MapPinned },
    { label: "Site Performance", href: "/admin-preview/site-performance", icon: FileChartColumn },
    { label: "Site Information", href: "/admin-preview/site-information", icon: Building2 },
    { label: "Site Service Configuration", href: "/admin-preview/site-service-configuration", icon: Wrench },
    { label: "Site Operation Configuration", href: "/admin-preview/site-operation-configuration", icon: Settings2 },
    { label: "Bays & Equipment", href: "/admin-preview/bays-equipment", icon: Cpu },
  ] },
  { title: "Configuration", description: "Danh mục và quy tắc nền tảng", items: [
    { label: "Wash Models", href: "/wash-models", icon: Droplets },
    { label: "Wash Model Categories", href: "/wash-model-categories", icon: Tags },
    { label: "Wash Model Service Mapping", href: "/wash-model-service-mapping", icon: Wrench },
    { label: "Wash Model Workflow", href: "/wash-model-workflow", icon: Activity },
    { label: "Wash Model Requirements", href: "/wash-model-requirements", icon: ShieldCheck },
    { label: "Wash Model Site Assignment", href: "/wash-model-site-assignment", icon: MapPinned },
    { label: "Service Catalog", href: "/service-catalog", icon: Wrench },
    { label: "Service Categories", href: "/admin-preview/service-categories", icon: Tags },
    { label: "Service Pricing", href: "/admin-preview/service-pricing", icon: Banknote },
    { label: "Programs", href: "/admin-preview/programs", icon: Tags },
    { label: "Packages", href: "/admin-preview/package-catalog", icon: Tags },
    { label: "Combos", href: "/admin-preview/combos", icon: Tags },
    { label: "Vehicle Categories", href: "/admin-preview/vehicle-categories", icon: CarFront },
    { label: "Vehicle Types", href: "/admin-preview/vehicle-types", icon: CarFront },
    { label: "Vehicle Brands", href: "/admin-preview/vehicle-brands", icon: CarFront },
    { label: "Vehicle Models", href: "/admin-preview/vehicle-models", icon: CarFront },
    { label: "Workflow Templates", href: "/admin-preview/workflow-templates", icon: Activity },
    { label: "Process & Checklist", href: "/admin-preview/process-checklist", icon: Wrench },
    { label: "Queue Rules", href: "/admin-preview/queue-rules", icon: Activity },
    { label: "Booking Rules", href: "/admin-preview/booking-rules", icon: Clock3 },
    { label: "Customer Configuration", href: "/admin-preview/customer-configuration", icon: UserRoundSearch },
    { label: "Organizations", href: "/organizations", icon: Building2 },
    { label: "Network Brands", href: "/brands", icon: Palette },
  ] },
  { title: "Operations Monitoring", description: "Giám sát và luồng thanh toán", items: [
    { label: "Live Operations", href: "/operations", icon: Activity },
    { label: "Active Wash Orders", href: "/admin-preview/active-orders", icon: Droplets },
    { label: "Queue Monitoring", href: "/admin-preview/queue-monitoring", icon: Clock3 },
    { label: "Bay Monitoring", href: "/admin-preview/bay-monitoring", icon: Cpu },
    { label: "Site Status", href: "/admin-preview/site-status", icon: MapPinned },
    { label: "Exceptions & Incidents", href: "/incidents", icon: TriangleAlert },
    { label: "Devices", href: "/devices", icon: Cpu },
    { label: "Đơn hàng", href: "/sales/orders", icon: Banknote },
    { label: "Biên nhận cần xác minh", href: "/sales/receipts", icon: ReceiptText },
    { label: "Duyệt hoàn tiền", href: "/sales/refunds", icon: CreditCard },
    { label: "Sổ cái giao dịch", href: "/sales/ledger", icon: History },
  ] },
  { title: "Reports & Analytics", description: "Báo cáo đã kết nối và danh mục mẫu", items: [
    { label: "Báo cáo BI · toàn mạng lưới", href: "/reports", icon: FileChartColumn },
    { label: "Partner Reports", href: "/admin-preview/partner-reports", icon: UsersRound },
    { label: "Site Reports", href: "/admin-preview/site-reports", icon: MapPinned },
    { label: "Province Reports", href: "/admin-preview/province-reports", icon: MapPinned },
    { label: "Customer Reports", href: "/admin-preview/customer-reports", icon: UserRoundSearch },
    { label: "Vehicle Reports", href: "/admin-preview/vehicle-reports", icon: CarFront },
    { label: "Service Reports", href: "/admin-preview/service-reports", icon: Wrench },
    { label: "Revenue Reports", href: "/admin-preview/revenue-reports", icon: Banknote },
    { label: "Program Reports", href: "/admin-preview/program-reports", icon: Tags },
  ] },
  { title: "User & Permission Management", description: "Truy cập, vai trò và phạm vi", items: [
    { label: "Platform Users", href: "/admin-preview/platform-users", icon: ShieldCheck },
    { label: "Partner Users", href: "/admin-preview/partner-users", icon: UsersRound },
    { label: "Staff Users", href: "/admin-preview/staff-users", icon: UserRoundSearch },
    { label: "Roles", href: "/admin-preview/roles", icon: ShieldCheck },
    { label: "Permissions", href: "/admin-preview/permissions", icon: ShieldCheck },
  ] },
  { title: "Audit Log", description: "Nhật ký minh họa · không có dữ liệu thực", items: [
    { label: "System Activity", href: "/admin-preview/system-activity", icon: History },
    { label: "Configuration Changes", href: "/admin-preview/configuration-changes", icon: Settings2 },
    { label: "User Activity", href: "/admin-preview/user-activity", icon: UsersRound },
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
  const [openSections, setOpenSections] = useState<string[]>(["Dashboard"]);
  const [collapsedSections, setCollapsedSections] = useState<string[]>([]);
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
  const isItemActive = (href: string, label?: string) => {
    if (isAdmin && label === "Partner 360 · chọn từ danh sách") return /^\/partners\/[^/]+$/.test(location);
    if (isAdmin && label === "Partner List") return location === "/partners";
    return location === href || (href !== "/dashboard" && location.startsWith(`${href}/`));
  };
  const toggleSection = (title: string) => {
    const shouldOpen = collapsedSections.includes(title) ||
      (!openSections.includes(title) && !navigation.find((section) => section.title === title)?.items.some((item) => isItemActive(item.href)));
    if (shouldOpen) {
      setOpenSections((current) => current.includes(title) ? current : [...current, title]);
      setCollapsedSections((current) => current.filter((item) => item !== title));
    } else {
      setCollapsedSections((current) => current.includes(title) ? current : [...current, title]);
      setOpenSections((current) => current.filter((item) => item !== title));
    }
  };
  const activeNavigationLabel =
    isAdmin && /^\/partners\/[^/]+$/.test(location)
      ? "Partner 360"
      : navigation.flatMap((section) => section.items).find((item) => item.href === location)?.label ?? "Network workspace";

  return (
    <div className="wc-shell min-h-screen bg-[#f3f7f5] text-[#21393d]">
      <aside className="wc-sidebar fixed inset-y-0 left-0 z-30 hidden w-[252px] flex-col border-r border-[#203b3d] bg-[#102326] text-white lg:flex">
        <Link href="/dashboard" className="flex h-[76px] items-center gap-3 border-b border-white/10 px-5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#176c70] shadow-[0_6px_20px_rgba(23,108,112,.35)]"><Droplets size={19} /></span>
          <span className="min-w-0"><span className="block text-[11px] font-bold uppercase tracking-[.2em] text-[#9ec7bd]">Network control</span><span className="block text-lg font-bold tracking-tight">WashConnect</span></span>
        </Link>
        <div className="px-5 pb-3 pt-5"><span className="rounded-full border border-[#315457] bg-[#1b3639] px-2.5 py-1 font-mono text-[9px] font-semibold tracking-[.14em] text-[#b9d8d1]">{roleLabel}</span></div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4" aria-label="Main navigation">
          {isAdmin ? navigation.map((section) => {
            const activeInSection = section.items.some((item) => isItemActive(item.href, item.label));
            const expanded = !collapsedSections.includes(section.title) && (activeInSection || openSections.includes(section.title));
            return <section key={section.title} className="mb-1">
              <button type="button" onClick={() => toggleSection(section.title)} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left transition ${activeInSection ? "text-[#e8f4ef]" : "text-[#a8bfbb] hover:bg-white/5 hover:text-white"}`} aria-expanded={expanded} data-testid={`nav-group-${section.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
                <span className="min-w-0 flex-1"><span className="block text-[10px] font-bold tracking-[.08em]">{section.title}</span>{expanded && section.description && <span className="mt-0.5 block text-[9px] leading-4 text-[#839f99]">{section.description}</span>}</span>
                <ChevronDown size={14} className={`shrink-0 text-[#82a29a] transition-transform ${expanded ? "" : "-rotate-90"}`} />
              </button>
              {expanded && <div className="mb-2 ml-2 space-y-0.5 border-l border-white/10 pl-2">{section.items.map(({ label, href, icon: Icon }, index) => {
                const active = isItemActive(href, label);
                return <Link key={`${href}-${index}`} href={href} className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[11px] font-medium transition-all ${active ? "bg-[#1c4547] text-white shadow-[inset_2px_0_0_#56ba9e]" : "text-[#a8bfbb] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-nav-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}><Icon size={14} className={active ? "text-[#76d0b5]" : "text-[#7f9c98]"} /><span className="min-w-0 flex-1">{label}</span>{active && <ChevronRight size={13} className="text-[#76d0b5]" />}</Link>;
              })}</div>}
            </section>;
          }) : navigation.map((section) => <section key={section.title || "overview"} className="mb-3">
            {section.title && <><p className="px-3 pb-1 pt-3 text-[9px] font-bold tracking-[.12em] text-[#8eaaa4]">{section.title}</p>{section.description && <p className="px-3 pb-1 text-[9px] leading-4 text-[#718f89]">{section.description}</p>}</>}
            <div className="space-y-1">{section.items.map(({ label, href, icon: Icon }) => {
              const active = isItemActive(href);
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
          <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e2f1ec] text-[#257c73] lg:hidden"><Droplets size={18} /></span><div><p className="text-[9px] font-bold uppercase tracking-[.17em] text-[#65817b]">WashConnect / {isAdmin ? "Platform" : "Partner"}</p><p className="text-sm font-semibold text-[#294447]">{activeNavigationLabel}</p></div></div>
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
                  {reviewAlerts.data.items.map((alert: SalesReviewAlertItem) => <button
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
          <nav className="flex gap-2 overflow-x-auto" aria-label="Mobile navigation">{isAdmin ? navigation.map((section) => {
            const activeInSection = section.items.some((item) => isItemActive(item.href, item.label));
            const expanded = !collapsedSections.includes(section.title) && (activeInSection || openSections.includes(section.title));
            return <div key={section.title} className="w-56 shrink-0 rounded-lg border border-[#e3ece8] bg-[#fbfdfb] p-2">
              <button type="button" onClick={() => toggleSection(section.title)} className="flex w-full items-center justify-between gap-2 px-1 py-1.5 text-left text-[10px] font-bold text-[#42625d]" aria-expanded={expanded} data-testid={`mobile-nav-group-${section.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}><span>{section.title}</span><ChevronDown size={13} className={expanded ? "" : "-rotate-90"} /></button>
              {expanded && <div className="mt-1 flex flex-col gap-0.5">{section.items.map(({ label, href, icon: Icon }, index) => <Link key={`${href}-${index}`} href={href} className={`inline-flex min-h-9 items-center gap-2 rounded-md px-2 text-left text-[11px] font-semibold ${isItemActive(href, label) ? "bg-[#e7f3ee] text-[#176c70]" : "text-[#6c817c] hover:bg-[#f1f6f3]"}`} data-testid={`mobile-portal-nav-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}><Icon size={13} />{label}</Link>)}</div>}
            </div>;
          }) : navigation.map((section) => <div key={section.title || "overview"} className="shrink-0">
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
