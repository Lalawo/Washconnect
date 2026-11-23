import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useClerk } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Building2,
  CarFront,
  CreditCard,
  ChevronRight,
  ChevronDown,
  CircleHelp,
  Cpu,
  Droplets,
  FileChartColumn,
  FileText,
  FilePlus2,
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
import type { PortalAuthContext } from "@workspace/api-client-react";
import { basePath } from "@/auth/clerk";
import { configurationMenuGroups } from "@/lib/configurationMenu";

type NavigationItem = { label: string; href: string; icon: typeof LayoutDashboard };
type NavigationGroup = { title: string; icon: typeof LayoutDashboard; items: NavigationItem[] };
type NavigationSection = { title: string; description?: string; items: NavigationItem[]; groups?: NavigationGroup[] };

const configurationIcons = [Droplets, Wrench, Tags, Tags, CarFront, Activity, Settings2];
const configurationNavigation: NavigationGroup[] = configurationMenuGroups.map((group, index) => {
  const Icon = configurationIcons[index] ?? Settings2;
  return {
    title: group.label,
    icon: Icon,
    items: group.items.map((item) => ({ label: item.label, href: item.href, icon: Icon })),
  };
});

const adminNavigation: NavigationSection[] = [
  { title: "Tổng quan", description: "Toàn cảnh mạng lưới.", items: [
    { label: "Bảng điều khiển", href: "/dashboard", icon: LayoutDashboard },
    { label: "Báo cáo mạng lưới", href: "/reports", icon: FileChartColumn },
  ] },
  { title: "Mạng lưới", description: "Danh mục trung tâm và phạm vi đối tác.", items: [
    { label: "Địa bàn & địa giới", href: "/regions", icon: MapPinned },
    { label: "Địa giới hành chính", href: "/geography", icon: Building2 },
    { label: "Tổ chức & thương hiệu", href: "/organizations", icon: Building2 },
    { label: "Đối tác · hồ sơ 360", href: "/partners", icon: UsersRound },
      { label: "Ứng tuyển nhượng quyền", href: "/franchise/applications", icon: FileText },
    { label: "Đề xuất địa điểm", href: "/franchise/location-proposals", icon: FilePlus2 },
    { label: "Địa điểm", href: "/locations", icon: MapPinned },
    { label: "Thiết lập tại trạm", href: "/location-setup", icon: Settings2 },
  ] },
  { title: "Master data", description: "Hồ sơ gốc dùng chung toàn nền tảng.", items: [
    { label: "Khách hàng", href: "/customers", icon: UserRoundSearch },
    { label: "Phương tiện", href: "/vehicles", icon: CarFront },
    { label: "Danh mục dịch vụ", href: "/service-catalog", icon: Tags },
    { label: "Mẫu rửa", href: "/configuration/wash-models", icon: Droplets },
    { label: "Gói dịch vụ", href: "/packages", icon: Tags },
  ] },
  { title: "Cấu hình nền tảng", description: "Danh mục trung tâm; không phải cấu hình trạm.", items: [], groups: configurationNavigation },
  { title: "Vận hành", description: "Trạng thái và lịch sử công việc tại các trạm.", items: [
    { label: "Theo dõi lượt xe", href: "/operations", icon: Activity },
    { label: "Sự cố", href: "/incidents", icon: TriangleAlert },
    { label: "Thiết bị", href: "/devices", icon: Cpu },
  ] },
  { title: "Tài chính", description: "Đơn hàng và lịch sử thanh toán, tách biệt vận hành.", items: [
    { label: "Cấu hình thanh toán", href: "/payment-configuration", icon: CreditCard },
    { label: "Đơn hàng", href: "/sales/orders", icon: ReceiptText },
    { label: "Biên nhận", href: "/sales/receipts", icon: CreditCard },
    { label: "Hoàn tiền", href: "/sales/refunds", icon: Banknote },
    { label: "Sổ giao dịch", href: "/sales/ledger", icon: History },
  ] },
  { title: "Bảo mật & kiểm toán", description: "Quyền truy cập và dấu vết thay đổi.", items: [
    { label: "Người dùng & quyền", href: "/access", icon: ShieldCheck },
    { label: "Nhật ký hệ thống", href: "/logs", icon: History },
  ] },
];
const partnerNavigation: NavigationSection[] = [
  { title: "Tổng quan", description: "Chỉ dữ liệu thuộc đối tác.", items: [
    { label: "Bảng điều khiển", href: "/dashboard", icon: LayoutDashboard },
    { label: "Hồ sơ đối tác", href: "/partner-profile", icon: UsersRound },
  ] },
  { title: "Trạm của tôi", description: "Quản lý các địa điểm được phân công.", items: [
    { label: "Đề xuất địa điểm", href: "/franchise/location-proposals", icon: FilePlus2 },
    { label: "Danh sách địa điểm", href: "/locations", icon: MapPinned },
    { label: "Thiết lập trạm", href: "/location-setup", icon: Settings2 },
    { label: "Thiết bị", href: "/devices", icon: Cpu },
  ] },
  { title: "Hoạt động", description: "Theo dõi công việc và ngoại lệ tại trạm.", items: [
    { label: "Lượt xe đang xử lý", href: "/operations", icon: Activity },
    { label: "Sự cố", href: "/incidents", icon: TriangleAlert },
    { label: "Báo cáo", href: "/reports", icon: FileChartColumn },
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
  const navigation = isAdmin ? adminNavigation : partnerNavigation;
  const allNavigationItems = navigation.flatMap((section) => [
    ...section.items,
    ...(section.groups?.flatMap((group) => group.items) ?? []),
  ]);
  const activeConfigGroup = navigation.flatMap((section) => section.groups ?? []).find((group) =>
    group.items.some((item) => isNavigationItemActive(item.href, location)),
  )?.title;
  const activeNavigationSectionKey = navigation.find((section) =>
    [...section.items, ...(section.groups?.flatMap((group) => group.items) ?? [])]
      .some((item) => isNavigationItemActive(item.href, location)),
  )?.title || "overview";
  const [expandedAdminGroup, setExpandedAdminGroup] = useState<string | undefined>(activeConfigGroup);
  const [mobileAdminGroup, setMobileAdminGroup] = useState<string>(activeConfigGroup ?? configurationNavigation[0]?.title ?? "");
  const [expandedNavigationSection, setExpandedNavigationSection] = useState(activeNavigationSectionKey);
  const [mobileSection, setMobileSection] = useState(activeNavigationSectionKey);
  const currentNavigationItem = allNavigationItems.find((item) => item.href === location) ??
    allNavigationItems.find((item) => isNavigationItemActive(item.href, location));
  const selectedMobileSection = navigation.find((section) => (section.title || "overview") === mobileSection) ?? navigation[0];
  useEffect(() => {
    if (activeConfigGroup) setMobileAdminGroup(activeConfigGroup);
  }, [activeConfigGroup]);
  useEffect(() => {
    setExpandedNavigationSection(activeNavigationSectionKey);
    setMobileSection(activeNavigationSectionKey);
  }, [activeNavigationSectionKey]);
  const roleLabel = isAdmin ? "QUẢN TRỊ NỀN TẢNG" : "PHẠM VI ĐỐI TÁC";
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
      <div className="wc-shell min-h-[100dvh] bg-[#f1f6f3] text-[#21393d]">
      <aside className="wc-sidebar fixed inset-y-0 left-0 z-30 hidden w-[224px] flex-col border-r border-[#203b3d] bg-[#102326] text-white lg:flex">
        <Link href="/dashboard" className="flex h-[62px] items-center gap-2.5 border-b border-white/10 px-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#176c70]"><Droplets size={16} /></span>
          <span className="min-w-0"><span className="block text-[9px] font-bold uppercase tracking-[.16em] text-[#9ec7bd]">Network control</span><span className="block text-base font-bold tracking-tight">WashConnect</span></span>
        </Link>
        <div className="px-4 pb-2 pt-3"><span className="rounded-full border border-[#315457] bg-[#1b3639] px-2 py-1 font-mono text-[8px] font-semibold tracking-[.12em] text-[#b9d8d1]">{roleLabel}</span></div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-2 pb-3" aria-label="Main navigation">
          {navigation.map((section) => {
            const sectionKey = section.title || "overview";
            const sectionActive = [...section.items, ...(section.groups?.flatMap((group) => group.items) ?? [])]
              .some((item) => isNavigationItemActive(item.href, location));
            const expanded = expandedNavigationSection === sectionKey;
            const SectionIcon = section.items[0]?.icon ?? section.groups?.[0]?.icon ?? LayoutDashboard;
            const sectionLabel = section.title.replace(/^\d+\s*[·.]\s*/, "") || "Overview";
            return <section key={sectionKey} className="mb-1">
              {section.title ? <button type="button" aria-expanded={expanded} onClick={() => setExpandedNavigationSection(expanded ? "" : sectionKey)} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition ${sectionActive ? "bg-white/[.06] text-[#d8eee5]" : "text-[#91aaa5] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-section-${sectionKey.toLowerCase().replaceAll(" ", "-")}`}>
                <SectionIcon size={14} className={sectionActive ? "text-[#76d0b5]" : "text-[#7f9c98]"} />
                <span className="flex-1 truncate text-[10px] font-bold tracking-[.05em]">{sectionLabel}</span>
                {sectionActive && <span className="h-1.5 w-1.5 rounded-full bg-[#70d0b0]" />}
                <ChevronDown size={12} className={`shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
              </button> : null}
              {expanded && <>
                {section.description && <p className="px-3 pb-1 pt-1 text-[9px] leading-3.5 text-[#718f89]">{section.description}</p>}
                <div className="space-y-0.5">{section.items.map(({ label, href, icon: Icon }) => {
                  const active = isNavigationItemActive(href, location);
                  return <Link key={href} href={href} className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[11px] font-medium transition-all ${active ? "bg-[#1c4547] text-white shadow-[inset_2px_0_0_#56ba9e]" : "text-[#a8bfbb] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-nav-${href.split("?")[0].slice(1).replaceAll("/", "-")}`}><Icon size={14} className={active ? "text-[#76d0b5]" : "text-[#7f9c98]"} /><span className="flex-1 truncate">{label}</span>{active && <ChevronRight size={12} className="text-[#76d0b5]" />}</Link>;
                })}</div>
                {section.groups?.map((group) => {
                  const GroupIcon = group.icon;
                  const groupActive = group.items.some((item) => isNavigationItemActive(item.href, location));
                  const groupExpanded = expandedAdminGroup === group.title || groupActive;
                  return <div key={group.title} className="mt-0.5">
                    <button type="button" aria-expanded={groupExpanded} onClick={() => setExpandedAdminGroup(groupExpanded ? undefined : group.title)} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[10px] font-semibold transition ${groupActive ? "text-[#d8eee5]" : "text-[#a8bfbb] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-config-group-${group.title.toLowerCase().replaceAll(" ", "-")}`}>
                      <GroupIcon size={13} className={groupActive ? "text-[#76d0b5]" : "text-[#7f9c98]"} /><span className="flex-1 truncate">{group.title}</span><ChevronDown size={11} className={`transition-transform ${groupExpanded ? "rotate-180" : ""}`} />
                    </button>
                    {groupExpanded && <div className="ml-4 space-y-0.5 border-l border-white/10 pl-1.5">
                      {group.items.map(({ label, href, icon: Icon }) => {
                        const active = isNavigationItemActive(href, location);
                        return <Link key={href} href={href} className={`group flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-[10px] font-medium transition ${active ? "bg-[#1c4547] text-white" : "text-[#92aaa5] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-nav-${href.split("?")[0].slice(1).replaceAll("/", "-")}`}>
                          <Icon size={12} className={active ? "text-[#76d0b5]" : "text-[#7f9c98]"} /><span className="flex-1 truncate">{label}</span>{active && <ChevronRight size={11} className="text-[#76d0b5]" />}
                        </Link>;
                      })}
                    </div>}
                  </div>;
                })}
              </>}
            </section>;
          })}
        </nav>
        {!isAdmin && <div className="mx-2 mb-2 rounded-lg border border-[#6d5d3a]/60 bg-[#302d24] px-3 py-2.5" role="note" data-testid="partner-unconnected-modules">
          <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#e3c984]">Chưa kết nối API</p>
          <p className="mt-1 text-[10px] leading-4 text-[#d5c9a9]">Kết nối cổng thanh toán trực tuyến và đối soát kỳ của đối tác chưa nằm trong các màn hình hiện có.</p>
        </div>}
        <div className="border-t border-white/10 p-3">
          <div className="mb-2 flex items-center gap-2.5 rounded-lg bg-white/[.04] p-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#214547] text-[#9fe0c8]">{isAdmin ? <ShieldCheck size={15} /> : <UsersRound size={15} />}</span>
            <span className="min-w-0"><span className="block truncate text-[11px] font-semibold">{auth.name}</span><span className="block truncate text-[9px] text-[#91aaa5]">{auth.email}</span></span>
          </div>
          <button type="button" onClick={exitPortal} className="w-full rounded-lg px-2.5 py-1.5 text-left text-[10px] font-medium text-[#9fb6b2] transition hover:bg-white/5 hover:text-white" data-testid={isDevelopmentPortal ? "button-change-portal" : "button-sign-out"}>{isDevelopmentPortal ? "Chọn portal khác" : "Đăng xuất"}</button>
        </div>
      </aside>

      <div className="min-h-screen lg:pl-[224px]">
        <header className="sticky top-0 z-20 flex h-[56px] items-center justify-between border-b border-[#dde8e4] bg-[#f9fcfa]/95 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-2.5"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#e2f1ec] text-[#257c73] lg:hidden"><Droplets size={16} /></span><div><p className="text-[8px] font-bold uppercase tracking-[.15em] text-[#65817b]">WashConnect / {isAdmin ? "Quản trị nền tảng" : "Đối tác"}</p><p className="text-[13px] font-semibold text-[#294447]">{location.startsWith("/configuration/wash-models/") ? "Chi tiết mô hình rửa" : currentNavigationItem?.label ?? "Không gian quản trị"}</p></div></div>
          <div className="flex items-center gap-2">{isDevelopmentPortal ? <><span className="hidden items-center gap-2 rounded-full border border-[#d8e7e1] bg-white px-3 py-1.5 text-[10px] font-semibold text-[#55736e] sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-[#38a985]" /> Môi trường phát triển · quyền thử</span><button type="button" onClick={exitPortal} className="rounded-lg border border-[#d8e7e1] bg-white px-3 py-2 text-[10px] font-semibold text-[#55736e] hover:text-[#176c70]" data-testid="button-change-portal-header">Chọn cổng</button></> : <span className="hidden items-center gap-2 rounded-full border border-[#d8e7e1] bg-white px-3 py-1.5 text-[10px] font-semibold text-[#55736e] sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-[#38a985]" /> Phạm vi truy cập đang áp dụng</span>}<Link href="/support" className="flex h-9 w-9 items-center justify-center rounded-full border border-[#d9e5e1] bg-white text-[#718984] hover:text-[#176c70]" aria-label="Trợ giúp"><CircleHelp size={16} /></Link></div>
        </header>
        <div className="border-b border-[#e1eae6] bg-white px-3 py-2 lg:hidden">
          <nav className="space-y-2" aria-label="Mobile navigation">
            <select value={mobileSection} onChange={(event) => setMobileSection(event.target.value)} className="h-8 w-full rounded-lg border border-[#dce7e3] bg-[#fbfdfb] px-2.5 text-[11px] font-semibold text-[#405c58]" aria-label="Chọn nhóm menu">
              {navigation.map((section) => <option key={section.title || "overview"} value={section.title || "overview"}>{section.title.replace(/^\d+\s*[·.]\s*/, "") || "Overview"}</option>)}
            </select>
            {selectedMobileSection?.items.length ? <div className="flex gap-1 overflow-x-auto pb-0.5">
              {selectedMobileSection.items.map(({ label, href, icon: Icon }) => <Link key={href} href={href} className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] font-semibold ${isNavigationItemActive(href, location) ? "bg-[#e7f3ee] text-[#176c70]" : "text-[#6c817c] hover:bg-[#f1f6f3]"}`}><Icon size={12} />{label}</Link>)}
            </div> : null}
            {selectedMobileSection?.groups?.length ? <>
              <select value={mobileAdminGroup} onChange={(event) => setMobileAdminGroup(event.target.value)} className="h-8 w-full rounded-lg border border-[#dce7e3] bg-[#fbfdfb] px-2.5 text-[10px] font-semibold text-[#405c58]" aria-label="Chọn nhóm cấu hình">
                {selectedMobileSection.groups.map((group) => <option key={group.title} value={group.title}>{group.title}</option>)}
              </select>
              {selectedMobileSection.groups.find((group) => group.title === mobileAdminGroup) && <div className="flex gap-1 overflow-x-auto pb-0.5">
                {selectedMobileSection.groups.find((group) => group.title === mobileAdminGroup)!.items.map(({ label, href, icon: Icon }) => <Link key={href} href={href} className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] font-semibold ${isNavigationItemActive(href, location) ? "bg-[#e7f3ee] text-[#176c70]" : "text-[#6c817c] hover:bg-[#f1f6f3]"}`}><Icon size={12} />{label}</Link>)}
              </div>}
            </> : null}
          </nav>
          {!isAdmin && <p className="mt-2 rounded-md border border-[#eee2c2] bg-[#fff9e9] px-2.5 py-2 text-[10px] leading-4 text-[#806826]" role="note" data-testid="partner-unconnected-modules-mobile">
            Chưa kết nối API: phát triển trạm / franchise và tài chính đối tác.
          </p>}
        </div>
        <main className={`wc-portal-main mx-auto w-full max-w-[1600px] px-3 py-4 sm:px-5 lg:py-5 ${isAdmin ? "wc-superadmin" : ""}`}>{children}</main>
        <footer className="flex items-center justify-between border-t border-[#e0e9e5] px-3 py-3 text-[9px] text-[#8a9b96] sm:px-5"><span>WashConnect · Không gian quản trị theo vai trò</span><span className="hidden items-center gap-1.5 sm:flex"><FileChartColumn size={11} /> Dữ liệu giới hạn theo phạm vi được cấp</span></footer>
      </div>
    </div>
  );
}

function isNavigationItemActive(href: string, location: string) {
  const hrefPath = href.split("?")[0];
  const currentPath = location.split("?")[0];
  if (currentPath === hrefPath) return true;
  if ((hrefPath === "/customers" && currentPath === "/customers/360") ||
      (hrefPath === "/vehicles" && currentPath === "/vehicles/360")) return false;
  if (hrefPath === "/configuration/wash-models") return false;
  if (hrefPath === "/configuration/wash-models/WM") {
    const modelCode = currentPath.split("/").at(-1);
    return currentPath.startsWith("/configuration/wash-models/") &&
      ["WM", "MW", "AW", "SSW", "MBW", "DW", "PW", "MCW", "HW"].includes(modelCode ?? "");
  }
  return hrefPath !== "/dashboard" && currentPath.startsWith(`${hrefPath}/`);
}
