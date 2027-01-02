import { useEffect, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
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
  FileCheck2,
  FileText,
  FilePlus2,
  History,
  LayoutDashboard,
  Layers3,
  MapPinned,
  MonitorSmartphone,
  ReceiptText, TicketPercent,
  ShieldCheck,
  TriangleAlert,
  UsersRound,
  UserRoundSearch,
  Banknote,
  Tags,
  Wrench,
  Settings2,
  Search,
  ClipboardCheck,
  Flag,
} from "lucide-react";
import {
  getGetDashboardAlertsQueryKey,
  getListFranchiseLocationProposalsQueryKey,
  useGetDashboardAlerts,
  useListFranchiseLocationProposals,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { basePath } from "@/auth/clerk";

type NavigationItem = { label: string; href?: string; icon: typeof LayoutDashboard; disabled?: boolean; /** Shown only to people who hold this permission. */ permission?: string };
type NavigationGroup = { title: string; icon: typeof LayoutDashboard; items: NavigationItem[] };
type NavigationSection = { title: string; description?: string; items: NavigationItem[]; groups?: NavigationGroup[] };
type NavigationEntry = { item: NavigationItem; sectionTitle: string; groupTitle?: string };

const menuItem = (label: string, href: string, icon: typeof LayoutDashboard): NavigationItem => ({ label, href, icon });

const adminNavigation: NavigationSection[] = [
  { title: "Tổng quan", description: "Toàn cảnh nền tảng, hiệu quả kinh doanh và doanh thu.", items: [
    menuItem("Tổng quan mạng lưới", "/dashboard", LayoutDashboard),
    menuItem("Vận hành toàn mạng lưới", "/network-report", Activity),
    menuItem("Hiệu quả kinh doanh", "/reports?view=sites", FileChartColumn),
    menuItem("Doanh thu", "/reports?view=revenue", Banknote),
  ] },
  { title: "Tỉnh thành và địa bàn", description: "Địa giới hành chính, địa bàn nội bộ và phạm vi đối tác.", items: [
    menuItem("Tổng quan tỉnh thành", "/network-territory?view=dashboard", LayoutDashboard),
    menuItem("Danh sách tỉnh thành", "/network-territory?view=provinces", MapPinned),
    menuItem("Địa bàn", "/network-territory?view=territories", MapPinned),
    menuItem("Độ phủ đối tác và trạm", "/network-territory?view=coverage", UsersRound),
    menuItem("Hiệu quả theo tỉnh thành", "/network-territory?view=performance", FileChartColumn),
  ] },
  { title: "Tổ chức và phân quyền", description: "Tổ chức sở hữu, người dùng, lời mời và quyền theo vai trò.", items: [
    menuItem("Tổ chức", "/organizations", Building2),
    menuItem("Người dùng", "/access", UsersRound),
    menuItem("Lời mời", "/access?view=invitations", FilePlus2),
    menuItem("Vai trò và quyền", "/access?view=permissions", ShieldCheck),
  ] },
  { title: "Đối tác", description: "Hồ sơ đối tác, thỏa thuận và hiệu quả.", items: [
    menuItem("Danh sách đối tác", "/partners", UsersRound),
    menuItem("Thêm đối tác", "/partners?create=1", FilePlus2),
    menuItem("Hồ sơ đối tác 360", "/partners?view=360", Building2),
    menuItem("Hợp đồng và hồ sơ", "/partners?view=agreements", FileCheck2),
    menuItem("Mô hình kinh doanh", "/business-models", Layers3),
    menuItem("Quyền dịch vụ", "/partner-rights", ShieldCheck),
    menuItem("Hiệu quả đối tác", "/reports?view=partners&focus=performance", FileChartColumn),
  ] },
  { title: "Phát triển trạm", description: "Đề xuất, tiến độ, phê duyệt và trạng thái địa điểm.", items: [
    menuItem("Tổng quan phát triển", "/site-development?view=overview", LayoutDashboard),
    menuItem("Tiến độ từng trạm", "/site-development?view=projects", Layers3),
    menuItem("Yêu cầu chờ duyệt", "/site-development?view=approvals", FileCheck2),
    menuItem("Duyệt địa điểm", "/franchise/location-proposals", ShieldCheck),
    menuItem("Thêm trạm", "/stations/new", FilePlus2),
    menuItem("Tài nguyên và lắp đặt", "/station-resources", Cpu),
    menuItem("Công việc phát triển", "/site-development?view=tasks", ClipboardCheck),
    menuItem("Ngân sách và hồ sơ", "/site-development/dossier", FileText),
    menuItem("Duyệt khai trương", "/site-development?view=launch", Flag),
    menuItem("Danh sách trạm", "/locations", MapPinned),
    menuItem("Hồ sơ trạm 360", "/site-360", Building2),
    menuItem("Trạng thái và lịch sử", "/locations?view=status", History),
  ] },
  { title: "Cấu hình rửa xe", description: "Mô hình, loại xe, thiết bị và quy trình rửa.", items: [
    menuItem("Mô hình rửa", "/configuration/wash-models", Droplets),
    menuItem("Loại xe", "/configuration/vehicle-configuration/types", CarFront),
    menuItem("Nhóm xe và nhận diện", "/configuration/vehicle-configuration/categories", CarFront),
    menuItem("Hãng và mẫu xe", "/configuration/vehicle-configuration/brands", CarFront),
    menuItem("Loại khoang", "/configuration/bay-types", Building2),
    menuItem("Danh mục thiết bị", "/configuration/device-catalog", Cpu),
    menuItem("Danh mục máy rửa", "/configuration/machine-catalog", Cpu),
    menuItem("Cấu hình tài nguyên", "/configuration/resource-profiles", Layers3),
    menuItem("Thiết bị theo mô hình", "/configuration/equipment", Cpu),
    menuItem("Cách thanh toán", "/payment-configuration?tab=methods", CreditCard),
    menuItem("Quy trình và kiểm tra", "/configuration/workflow-qc", Settings2),
  ] },
  { title: "Dịch vụ và giá", description: "Danh mục dịch vụ, khung giá, giá theo phạm vi và chương trình.", items: [
    menuItem("Danh mục dịch vụ", "/configuration/services/details", Tags),
    menuItem("Dịch vụ tại trạm", "/station-services", Building2),
    menuItem("Khung giá", "/price-policies", ShieldCheck),
    menuItem("Khuyến mãi", "/promotions", TicketPercent),
    menuItem("Bảng giá", "/configuration/service-pricing/price-lists", Banknote),
    menuItem("Giá theo đối tác", "/configuration/service-pricing/partner-pricing", Banknote),
    menuItem("Giá theo trạm", "/configuration/service-pricing/site-pricing", Banknote),
    menuItem("Duyệt giá", "/configuration/service-pricing/approval-requests", ShieldCheck),
    menuItem("Lịch sử giá", "/configuration/service-pricing/price-history", History),
    menuItem("Chương trình", "/configuration/programs-packages/programs", Tags),
    menuItem("Gói dịch vụ", "/configuration/programs-packages/packages", Layers3),
  ] },
  { title: "Khách hàng và xe", description: "Hồ sơ khách, xe, lịch sử biển số và chủ xe.", items: [
    menuItem("Tổng quan khách hàng", "/reports?view=customers", LayoutDashboard),
    menuItem("Khách cá nhân", "/customers?type=individual", UserRoundSearch),
    menuItem("Khách doanh nghiệp", "/customers?type=business", Building2),
    menuItem("Hồ sơ khách 360", "/customers/360", UsersRound),
    menuItem("Danh sách xe", "/vehicles", CarFront),
    menuItem("Hồ sơ xe 360", "/vehicles/360", CarFront),
    menuItem("Lịch sử biển số", "/customer-vehicle?view=vehicles", History),
    menuItem("Khách và xe liên kết", "/customer-vehicle?view=relationships", UsersRound),
  ] },
  { title: "Vận hành và tài chính", description: "Kiosk, đơn rửa, giao dịch, hoàn tiền và đối soát.", items: [
    menuItem("Kiosk W-station", "/operations/w-station", MonitorSmartphone),
    menuItem("Danh sách kiosk", "/kiosks", MonitorSmartphone),
    menuItem("Hàng đợi tại quầy", "/operations", Activity),
    menuItem("Đơn rửa", "/wash-orders", ReceiptText),
    menuItem("Phiên rửa theo buồng", "/operations/sessions", History),
    menuItem("Biển số camera đọc", "/anpr/events", UserRoundSearch),
    menuItem("Nhận diện loại xe", "/vehicle-reads", CarFront),
    menuItem("Biên nhận thanh toán", "/sales/receipts", CreditCard),
    menuItem("Hoàn tiền", "/sales/refunds", Banknote),
    menuItem("Giao dịch gói và ví", "/sales/ledger", Layers3),
    menuItem("Đối soát với đối tác", "/finance/settlements", FileCheck2),
    menuItem("Phí nhượng quyền", "/franchise/fees", Banknote),
  ] },
  { title: "Báo cáo và hệ thống", description: "Báo cáo, thiết bị, cấu hình chung và nhật ký.", items: [
    menuItem("Báo cáo toàn mạng lưới", "/reports?view=platform", FileChartColumn),
    menuItem("Báo cáo đối tác", "/reports?view=partners", UsersRound),
    menuItem("Kết nối và đồng bộ trạm", "/network-sync", Wrench),
    menuItem("Giám sát thiết bị", "/device-monitor", Activity),
    menuItem("Thiết bị và kết nối", "/devices", Wrench),
    menuItem("Sự cố", "/incidents", TriangleAlert),
    menuItem("Phát hành cấu hình", "/config-releases", Settings2),
    menuItem("Cấu hình hệ thống", "/system-settings", Settings2),
    menuItem("Nhật ký hệ thống", "/logs", History),
  ] },
];

const partnerNavigation: NavigationSection[] = [
  { title: "Tổng quan", description: "Hiệu quả và vận hành các trạm của bạn.", items: [
    menuItem("Tổng quan", "/dashboard", LayoutDashboard),
    menuItem("Vận hành các trạm", "/network-report", Activity),
    menuItem("Báo cáo", "/reports", FileChartColumn),
  ] },
  { title: "Vận hành trạm", description: "Kiosk, hàng đợi, đơn rửa và sự cố.", items: [
    menuItem("Kiosk W-station", "/operations/w-station", MonitorSmartphone),
    menuItem("Danh sách kiosk", "/kiosks", MonitorSmartphone),
    menuItem("Nhận diện loại xe", "/vehicle-reads", CarFront),
    menuItem("Hàng đợi tại quầy", "/operations", Activity),
    menuItem("Đơn rửa", "/wash-orders", ReceiptText),
    menuItem("Kết nối và đồng bộ trạm", "/network-sync", Wrench),
    menuItem("Giám sát thiết bị", "/device-monitor", Activity),
    menuItem("Thiết bị", "/devices", Cpu),
    menuItem("Sự cố", "/incidents", TriangleAlert),
  ] },
  { title: "Tài chính", description: "Giao dịch, hoàn tiền và đối soát theo ngày.", items: [
    menuItem("Giao dịch và đối soát", "/partner-finance", Banknote),
  ] },
  { title: "Trạm của tôi", description: "Thông tin, dịch vụ, giá và nhân sự của từng trạm.", items: [
    menuItem("Danh sách trạm", "/locations", MapPinned),
    menuItem("Hồ sơ trạm 360", "/site-360", Building2),
    menuItem("Tài nguyên và lắp đặt", "/station-resources", Cpu),
    menuItem("Cài đặt trạm", "/location-setup", Settings2),
    menuItem("Dịch vụ", "/services-pricing", Tags),
    menuItem("Dịch vụ đang bán", "/station-services", Tags),
    menuItem("Giá dịch vụ", "/location-setup?tab=pricing", Banknote),
    menuItem("Khung giá", "/price-policies", ShieldCheck),
    menuItem("Khuyến mãi", "/promotions", TicketPercent),
    { ...menuItem("Nhân sự", "/partner-modules/staff", UsersRound), permission: "staff.read" },
    menuItem("Phân công tại trạm", "/location-setup?tab=staff", UsersRound),
  ] },
  { title: "Khách hàng và xe", description: "Khách và xe đã dùng dịch vụ tại trạm của bạn.", items: [
    menuItem("Khách hàng và xe", "/partner-modules/customer-vehicle", UserRoundSearch),
  ] },
  { title: "Mở trạm mới", description: "Đề xuất địa điểm, tiến độ và hồ sơ khai trương.", items: [
    menuItem("Tổng quan phát triển", "/site-development?view=overview", LayoutDashboard),
    menuItem("Tiến độ từng trạm", "/site-development?view=projects", Layers3),
    menuItem("Đề xuất địa điểm mới", "/franchise/location-proposals?create=1", FilePlus2),
    menuItem("Đề xuất đã gửi", "/franchise/location-proposals", Activity),
    menuItem("Công việc phát triển", "/site-development?view=tasks", ClipboardCheck),
    menuItem("Ngân sách và hồ sơ", "/site-development/dossier", FileText),
    menuItem("Yêu cầu chờ duyệt", "/site-development?view=approvals", FileCheck2),
    menuItem("Khai trương", "/site-development?view=launch", Flag),
    menuItem("Trạng thái và lịch sử", "/locations?view=status", History),
  ] },
  { title: "Hồ sơ đối tác", description: "Thông tin doanh nghiệp và lịch sử thay đổi.", items: [
    menuItem("Hồ sơ đối tác", "/partner-profile", Building2),
    { ...menuItem("Nhật ký thay đổi", "/logs", History), permission: "audit.read" },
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
  const search = useSearch();
  const navigationLocation = `${location}${search ? (search.startsWith("?") ? search : `?${search}`) : ""}`;
  const { signOut } = useClerk();
  const cache = useQueryClient();
  const isAdmin = auth.roles.some((role) => role.portalType === "super_admin");
  const navigation = isAdmin ? adminNavigation : partnerNavigation.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.permission || auth.permissions.includes(item.permission)),
  }));
  const allNavigationItems = navigation.flatMap((section) => [
    ...section.items,
    ...(section.groups?.flatMap((group) => group.items) ?? []),
  ]);
  const navigationEntries: NavigationEntry[] = navigation.flatMap((section) => [
    ...section.items.map((item) => ({ item, sectionTitle: section.title })),
    ...(section.groups?.flatMap((group) =>
      group.items.map((item) => ({ item, sectionTitle: section.title, groupTitle: group.title })),
    ) ?? []),
  ]);
  const currentNavigationItem = allNavigationItems.find((item) => item.href === navigationLocation) ??
    allNavigationItems.find((item) => Boolean(item.href?.includes("?")) && isNavigationItemActive(item.href, navigationLocation)) ??
    allNavigationItems.find((item) => isNavigationItemActive(item.href, navigationLocation));
  const currentNavigationSection = currentNavigationItem
    ? navigation.find((section) => [...section.items, ...(section.groups?.flatMap((group) => group.items) ?? [])].includes(currentNavigationItem))
    : undefined;
  const currentNavigationGroup = currentNavigationSection?.groups?.find((group) =>
    Boolean(currentNavigationItem && group.items.includes(currentNavigationItem)),
  );
  const activeConfigGroup = currentNavigationItem
    ? currentNavigationGroup?.title
    : undefined;
  const activeNavigationSectionKey = currentNavigationItem
    ? currentNavigationSection?.title || "overview"
    : "overview";
  const [navigationSearch, setNavigationSearch] = useState("");
  const [expandedAdminGroup, setExpandedAdminGroup] = useState<string | undefined>(activeConfigGroup);
  const [mobileAdminGroup, setMobileAdminGroup] = useState<string>(activeConfigGroup ?? "");
  const [expandedNavigationSection, setExpandedNavigationSection] = useState(activeNavigationSectionKey);
  const [mobileSection, setMobileSection] = useState(activeNavigationSectionKey);
  const selectedMobileSection = navigation.find((section) => (section.title || "overview") === mobileSection) ?? navigation[0];
  const selectedMobileSectionIsSingleLink = selectedMobileSection?.items.length === 1 && !selectedMobileSection.groups?.length;
  const alertsQuery = useGetDashboardAlerts({
    query: { queryKey: getGetDashboardAlertsQueryKey(), staleTime: 30_000 },
  });
  const submittedProposalsParams = { status: "submitted" as const, limit: 1, offset: 0 };
  const submittedProposalsQuery = useListFranchiseLocationProposals(submittedProposalsParams, {
    query: {
      queryKey: getListFranchiseLocationProposalsQueryKey(submittedProposalsParams),
      enabled: isAdmin,
      staleTime: 30_000,
    },
  });
  const alertCount = alertsQuery.isSuccess ? alertsQuery.data.filter((alert) => !alert.resolved).length : undefined;
  const submittedProposalCount = submittedProposalsQuery.isSuccess ? submittedProposalsQuery.data.total : undefined;
  const quickSearchResults = navigationSearch.trim()
    ? navigationEntries.filter((entry) =>
      `${entry.item.label} ${entry.sectionTitle} ${entry.groupTitle ?? ""}`.toLowerCase().includes(navigationSearch.trim().toLowerCase()),
    ).slice(0, 8)
    : [];
  const badgeCountFor = (item: NavigationItem) =>
    item.href === "/dashboard" ? alertCount :
      item.href === "/franchise/location-proposals" && isAdmin ? submittedProposalCount : undefined;
  useEffect(() => {
    if (activeConfigGroup) setMobileAdminGroup(activeConfigGroup);
  }, [activeConfigGroup]);
  useEffect(() => {
    setExpandedNavigationSection(activeNavigationSectionKey);
    setMobileSection(activeNavigationSectionKey);
  }, [activeNavigationSectionKey]);
  useEffect(() => {
    const groups = selectedMobileSection?.groups ?? [];
    if (groups.length && !groups.some((group) => group.title === mobileAdminGroup)) {
      setMobileAdminGroup(groups[0].title);
    }
  }, [selectedMobileSection, mobileAdminGroup]);
  const roleLabel = isAdmin ? "QUẢN TRỊ HỆ THỐNG" : "CỔNG ĐỐI TÁC";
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
  const renderQuickSearchResults = () => {
    if (!navigationSearch.trim()) return null;
    return <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border border-[#d6e3df] bg-white p-1.5 shadow-xl" role="listbox" aria-label="Kết quả tìm menu">
      {quickSearchResults.length ? quickSearchResults.map(({ item, sectionTitle, groupTitle }) => {
        const badge = badgeCountFor(item);
        const Icon = item.icon;
        const labelPath = [sectionTitle, groupTitle].filter(Boolean).map((value) => value!.replace(/^(?:\d{2}\.\s*|[A-E]\.\s*)/, ""));
        const resultContent = <><Icon size={13} className="shrink-0 text-[#47847b]" /><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-semibold">{item.label}</span><span className="mt-0.5 block truncate text-[9px] text-[#849590]">{labelPath.join(" / ")}</span></span>{badge != null && badge > 0 && <span className="rounded-full bg-[#fff0e9] px-1.5 py-0.5 text-[9px] font-bold text-[#a75237]">{badge > 99 ? "99+" : badge}</span>}{item.disabled && <span className="text-[8px] text-[#8a9995]">Chưa có UI</span>}</>;
        return item.href && !item.disabled
          ? <Link key={`${sectionTitle}-${groupTitle ?? ""}-${item.label}`} href={item.href} onClick={() => setNavigationSearch("")} role="option" className="flex items-center gap-2 rounded-md px-2 py-2 text-[#385754] hover:bg-[#f0f7f3]" data-testid={`portal-search-result-${slugify(item.label)}`}>{resultContent}</Link>
          : <div key={`${sectionTitle}-${groupTitle ?? ""}-${item.label}`} aria-disabled="true" className="flex items-center gap-2 rounded-md px-2 py-2 text-[#82918d]" data-testid={`portal-search-result-disabled-${slugify(item.label)}`}>{resultContent}</div>;
      }) : <p className="px-2 py-3 text-center text-[10px] text-[#82918d]">Không tìm thấy mục menu.</p>}
    </div>;
  };

  return (
      <div className="wc-shell min-h-[100dvh] bg-[#f1f6f3] text-[#21393d]">
      <aside className="wc-sidebar fixed inset-y-0 left-0 z-30 hidden w-[224px] flex-col border-r border-[#203b3d] bg-[#102326] text-white lg:flex">
        <Link href="/dashboard" className="flex h-[62px] items-center gap-2.5 border-b border-white/10 px-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#176c70]"><Droplets size={16} /></span>
          <span className="min-w-0"><span className="block text-[9px] font-bold uppercase tracking-[.16em] text-[#9ec7bd]">Quản lý mạng lưới</span><span className="block text-base font-bold tracking-tight">WashConnect</span></span>
        </Link>
        <div className="px-4 pb-2 pt-3"><span className="rounded-full border border-[#315457] bg-[#1b3639] px-2 py-1 font-mono text-[8px] font-semibold tracking-[.12em] text-[#b9d8d1]">{roleLabel}</span></div>
        <div className="relative mx-2 mb-2">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#7f9c98]" />
          <input value={navigationSearch} onChange={(event) => setNavigationSearch(event.target.value)} className="h-8 w-full rounded-lg border border-white/10 bg-white/[.04] pl-8 pr-2 text-[10px] text-white outline-none placeholder:text-[#78918b] focus:border-[#6fbca6]" placeholder="Tìm nhanh menu…" aria-label="Tìm nhanh menu portal" data-testid="input-superadmin-menu-search" />
          {renderQuickSearchResults()}
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-2 pb-3" aria-label="Menu chính">
          {navigation.map((section) => {
            const sectionKey = section.title || "overview";
            const sectionActive = [...section.items, ...(section.groups?.flatMap((group) => group.items) ?? [])]
              .some((item) => isNavigationItemActive(item.href, navigationLocation));
            const expanded = expandedNavigationSection === sectionKey;
            const SectionIcon = section.items[0]?.icon ?? section.groups?.[0]?.icon ?? LayoutDashboard;
            const sectionLabel = section.title.replace(/^\d+\s*[·.]\s*/, "") || "Tổng quan";
            const onlyItem = section.items.length === 1 && !section.groups?.length ? section.items[0] : undefined;
            const singleItem = onlyItem?.href ? onlyItem : undefined;
            return <section key={sectionKey} className="mb-1">
              {singleItem ? <Link href={singleItem.href!} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition ${sectionActive ? "bg-white/[.06] text-[#d8eee5]" : "text-[#91aaa5] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-section-${sectionKey.toLowerCase().replaceAll(" ", "-")}`}>
                <SectionIcon size={14} className={sectionActive ? "text-[#76d0b5]" : "text-[#7f9c98]"} />
                <span className="flex-1 text-[10px] font-bold leading-3 tracking-[.025em]">{sectionLabel}</span>
                {badgeCountFor(singleItem) != null && badgeCountFor(singleItem)! > 0 && <span className="rounded-full bg-[#8d4433] px-1.5 py-0.5 text-[8px] font-bold text-white">{badgeCountFor(singleItem)! > 99 ? "99+" : badgeCountFor(singleItem)}</span>}
                {sectionActive && <span className="h-1.5 w-1.5 rounded-full bg-[#70d0b0]" />}
              </Link> : section.title ? <button type="button" aria-expanded={expanded} onClick={() => setExpandedNavigationSection(expanded ? "" : sectionKey)} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition ${sectionActive ? "bg-white/[.06] text-[#d8eee5]" : "text-[#91aaa5] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-section-${sectionKey.toLowerCase().replaceAll(" ", "-")}`}>
                <SectionIcon size={14} className={sectionActive ? "text-[#76d0b5]" : "text-[#7f9c98]"} />
                <span className="flex-1 text-[10px] font-bold leading-3 tracking-[.025em]">{sectionLabel}</span>
                {sectionActive && <span className="h-1.5 w-1.5 rounded-full bg-[#70d0b0]" />}
                <ChevronDown size={12} className={`shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
              </button> : null}
              {expanded && !singleItem && <>
                {section.description && <p className="px-3 pb-1 pt-1 text-[9px] leading-3.5 text-[#718f89]">{section.description}</p>}
                <div className="space-y-0.5">{section.items.map((item) => {
                  const { label, href, icon: Icon, disabled } = item;
                  const active = currentNavigationItem === section.items.find((item) => item.href === href);
                  const badge = badgeCountFor(item);
                  if (disabled) return <div key={label} aria-disabled="true" title="Chưa có màn hình quản trị riêng" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[11px] font-medium text-[#718984]/75" data-testid={`portal-nav-disabled-${slugify(label)}`}>
                    <Icon size={14} className="shrink-0 text-[#718984]/70" /><span className="min-w-0 flex-1 truncate">{label}</span><span className="shrink-0 text-[8px] text-[#78918b]">Chưa có UI</span>
                  </div>;
                  if (!href) return null;
                  return <Link key={`${sectionKey}-${label}`} href={href} className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[11px] font-medium transition-all ${active ? "bg-[#1c4547] text-white shadow-[inset_2px_0_0_#56ba9e]" : "text-[#a8bfbb] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-nav-${slugify(label)}`}><Icon size={14} className={active ? "text-[#76d0b5]" : "text-[#7f9c98]"} /><span className="flex-1 truncate">{label}</span>{badge != null && badge > 0 && <span className="rounded-full bg-[#8d4433] px-1.5 py-0.5 text-[8px] font-bold text-white">{badge > 99 ? "99+" : badge}</span>}{active && <ChevronRight size={12} className="text-[#76d0b5]" />}</Link>;
                })}</div>
                {section.groups?.map((group) => {
                  const GroupIcon = group.icon;
                  const groupActive = Boolean(currentNavigationItem && group.items.includes(currentNavigationItem));
                  const groupExpanded = expandedAdminGroup === group.title || groupActive;
                  return <div key={group.title} className="mt-0.5">
                    <button type="button" aria-expanded={groupExpanded} onClick={() => setExpandedAdminGroup(groupExpanded ? undefined : group.title)} className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[10px] font-semibold transition ${groupActive ? "text-[#d8eee5]" : "text-[#a8bfbb] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-config-group-${group.title.toLowerCase().replaceAll(" ", "-")}`}>
                      <GroupIcon size={13} className={groupActive ? "text-[#76d0b5]" : "text-[#7f9c98]"} /><span className="flex-1 truncate">{group.title}</span><ChevronDown size={11} className={`transition-transform ${groupExpanded ? "rotate-180" : ""}`} />
                    </button>
                    {groupExpanded && <div className="ml-4 space-y-0.5 border-l border-white/10 pl-1.5">
                      {group.items.map((item) => {
                        const { label, href, icon: Icon, disabled } = item;
                        const badge = badgeCountFor(item);
                        if (disabled) return <div key={label} aria-disabled="true" title="Chưa có màn hình quản trị riêng" className="flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-[10px] font-medium text-[#718984]/75" data-testid={`portal-nav-disabled-${slugify(label)}`}>
                          <Icon size={12} className="shrink-0 text-[#7f9c98]/70" /><span className="min-w-0 flex-1 truncate">{label}</span><span className="shrink-0 text-[8px] text-[#78918b]">Chưa có UI</span>
                        </div>;
                        if (!href) return null;
                        const active = currentNavigationItem === item;
                        return <Link key={label} href={href} className={`group flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-[10px] font-medium transition ${active ? "bg-[#1c4547] text-white" : "text-[#92aaa5] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-nav-${href.split("?")[0].slice(1).replaceAll("/", "-")}`}>
                          <Icon size={12} className={active ? "text-[#76d0b5]" : "text-[#7f9c98]"} /><span className="flex-1 truncate">{label}</span>{badge != null && badge > 0 && <span className="rounded-full bg-[#8d4433] px-1.5 py-0.5 text-[8px] font-bold text-white">{badge > 99 ? "99+" : badge}</span>}{active && <ChevronRight size={11} className="text-[#76d0b5]" />}
                        </Link>;
                      })}
                    </div>}
                  </div>;
                })}
              </>}
            </section>;
          })}
        </nav>
        <div className="border-t border-white/10 p-3">
          <div className="mb-2 flex items-center gap-2.5 rounded-lg bg-white/[.04] p-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#214547] text-[#9fe0c8]">{isAdmin ? <ShieldCheck size={15} /> : <UsersRound size={15} />}</span>
            <span className="min-w-0"><span className="block truncate text-[11px] font-semibold">{auth.name}</span><span className="block truncate text-[9px] text-[#91aaa5]">{auth.email}</span></span>
          </div>
          <button type="button" onClick={exitPortal} className="w-full rounded-lg px-2.5 py-1.5 text-left text-[10px] font-medium text-[#9fb6b2] transition hover:bg-white/5 hover:text-white" data-testid={isDevelopmentPortal ? "button-change-portal" : "button-sign-out"}>{isDevelopmentPortal ? "Chọn cổng khác" : "Đăng xuất"}</button>
        </div>
      </aside>

      <div className="min-h-screen lg:pl-[224px]">
        <header className="sticky top-0 z-20 flex h-[56px] items-center justify-between border-b border-[#dde8e4] bg-[#f9fcfa]/95 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-2.5"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#e2f1ec] text-[#257c73] lg:hidden"><Droplets size={16} /></span><div><p className="text-[8px] font-bold uppercase tracking-[.15em] text-[#65817b]">{["WashConnect", isAdmin ? "Super Admin" : "Đối tác", currentNavigationSection?.title, currentNavigationGroup?.title].filter(Boolean).map((value) => value!.replace(/^(?:\d{2}\.\s*|[A-E]\.\s*)/, "")).join(" / ")}</p><p className="text-[13px] font-semibold text-[#294447]">{location.startsWith("/configuration/wash-models/") ? "Chi tiết mô hình rửa" : currentNavigationItem?.label ?? "Không gian quản trị"}</p></div></div>
          <div className="flex items-center gap-2">{isDevelopmentPortal ? <><span className="hidden items-center gap-2 rounded-full border border-[#d8e7e1] bg-white px-3 py-1.5 text-[10px] font-semibold text-[#55736e] sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-[#38a985]" /> Môi trường phát triển · quyền thử</span><button type="button" onClick={exitPortal} className="rounded-lg border border-[#d8e7e1] bg-white px-3 py-2 text-[10px] font-semibold text-[#55736e] hover:text-[#176c70]" data-testid="button-change-portal-header">Chọn cổng</button></> : <span className="hidden items-center gap-2 rounded-full border border-[#d8e7e1] bg-white px-3 py-1.5 text-[10px] font-semibold text-[#55736e] sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-[#38a985]" /> Phạm vi truy cập đang áp dụng</span>}<Link href="/support" className="flex h-9 w-9 items-center justify-center rounded-full border border-[#d9e5e1] bg-white text-[#718984] hover:text-[#176c70]" aria-label="Trợ giúp"><CircleHelp size={16} /></Link></div>
        </header>
        <div className="border-b border-[#e1eae6] bg-white px-3 py-2 lg:hidden">
          <nav className="space-y-2" aria-label="Menu trên điện thoại">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#829590]" />
              <input value={navigationSearch} onChange={(event) => setNavigationSearch(event.target.value)} className="h-8 w-full rounded-lg border border-[#dce7e3] bg-white pl-8 pr-2 text-[10px] text-[#385754] outline-none placeholder:text-[#829590]" placeholder="Tìm nhanh menu…" aria-label="Tìm nhanh menu portal" data-testid="input-mobile-superadmin-menu-search" />
              {renderQuickSearchResults()}
            </div>
            {isAdmin && <Link href="/dashboard" className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] font-semibold ${isNavigationItemActive("/dashboard", navigationLocation) ? "bg-[#e7f3ee] text-[#176c70]" : "text-[#6c817c] hover:bg-[#f1f6f3]"}`} data-testid="portal-mobile-nav-dashboard"><LayoutDashboard size={12} />Dashboard{alertCount != null && alertCount > 0 && <span className="rounded-full bg-[#8d4433] px-1.5 py-0.5 text-[8px] font-bold text-white">{alertCount > 99 ? "99+" : alertCount}</span>}</Link>}
            <select value={mobileSection} onChange={(event) => setMobileSection(event.target.value)} className="h-8 w-full rounded-lg border border-[#dce7e3] bg-[#fbfdfb] px-2.5 text-[11px] font-semibold text-[#405c58]" aria-label="Chọn nhóm menu">
              {navigation.map((section) => <option key={section.title || "overview"} value={section.title || "overview"}>{section.title.replace(/^\d+\s*[·.]\s*/, "") || "Tổng quan"}</option>)}
            </select>
            {selectedMobileSection?.items.length ? <div className="flex gap-1 overflow-x-auto pb-0.5">
              {selectedMobileSection.items.map((item) => {
                const { label, href, icon: Icon, disabled } = item;
                const badge = badgeCountFor(item);
                if (disabled) return <span key={label} aria-disabled="true" title="Chưa có màn hình quản trị riêng" className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-dashed border-[#dce7e3] px-2.5 py-1.5 text-[10px] font-medium text-[#81918d]" data-testid={`portal-mobile-nav-disabled-${slugify(label)}`}><Icon size={12} />{label}<span className="text-[8px]">· Chưa có UI</span></span>;
                return href ? <Link key={label} href={href} className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] font-semibold ${currentNavigationItem === item ? "bg-[#e7f3ee] text-[#176c70]" : "text-[#6c817c] hover:bg-[#f1f6f3]"}`} data-testid={`portal-mobile-nav-${slugify(label)}`}><Icon size={12} />{selectedMobileSectionIsSingleLink ? selectedMobileSection.title : label}{badge != null && badge > 0 && <span className="rounded-full bg-[#8d4433] px-1.5 py-0.5 text-[8px] font-bold text-white">{badge > 99 ? "99+" : badge}</span>}</Link> : null;
              })}
            </div> : null}
            {selectedMobileSection?.groups?.length ? <>
              <select value={mobileAdminGroup} onChange={(event) => setMobileAdminGroup(event.target.value)} className="h-8 w-full rounded-lg border border-[#dce7e3] bg-[#fbfdfb] px-2.5 text-[10px] font-semibold text-[#405c58]" aria-label="Chọn nhóm cấu hình">
                {selectedMobileSection.groups.map((group) => <option key={group.title} value={group.title}>{group.title}</option>)}
              </select>
              {selectedMobileSection.groups.find((group) => group.title === mobileAdminGroup) && <div className="flex gap-1 overflow-x-auto pb-0.5">
              {selectedMobileSection.groups.find((group) => group.title === mobileAdminGroup)!.items.map((item) => {
                const { label, href, icon: Icon, disabled } = item;
                const badge = badgeCountFor(item);
                if (disabled) return <span key={label} aria-disabled="true" title="Chưa có màn hình quản trị riêng" className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-dashed border-[#dce7e3] px-2.5 py-1.5 text-[10px] font-medium text-[#81918d]" data-testid={`portal-mobile-nav-disabled-${slugify(label)}`}><Icon size={12} />{label}<span className="text-[8px]">· Chưa có UI</span></span>;
                return href ? <Link key={label} href={href} className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] font-semibold ${currentNavigationItem === item ? "bg-[#e7f3ee] text-[#176c70]" : "text-[#6c817c] hover:bg-[#f1f6f3]"}`} data-testid={`portal-mobile-nav-${href.split("?")[0].slice(1).replaceAll("/", "-")}`}><Icon size={12} />{label}{badge != null && badge > 0 && <span className="rounded-full bg-[#8d4433] px-1.5 py-0.5 text-[8px] font-bold text-white">{badge > 99 ? "99+" : badge}</span>}</Link> : null;
              })}
              </div>}
            </> : null}
          </nav>
        </div>
        <main className={`wc-portal-main mx-auto w-full max-w-[1600px] px-3 py-4 sm:px-5 lg:py-5 ${isAdmin ? "wc-superadmin" : ""}`}>{children}</main>
        <footer className="flex items-center justify-between border-t border-[#e0e9e5] px-3 py-3 text-[9px] text-[#8a9b96] sm:px-5"><span>WashConnect · Không gian quản trị theo vai trò</span><span className="hidden items-center gap-1.5 sm:flex"><FileChartColumn size={11} /> Dữ liệu giới hạn theo phạm vi được cấp</span></footer>
      </div>
    </div>
  );
}

function isNavigationItemActive(href: string | undefined, location: string) {
  if (!href) return false;
  const [hrefPath, hrefQuery] = href.split("?");
  const currentPath = location.split("?")[0];
  const currentQueryString = location.split("?")[1] ?? "";
  if (hrefQuery && currentPath === hrefPath) {
    const currentQuery = new URLSearchParams(currentQueryString);
    const expectedQuery = new URLSearchParams(hrefQuery);
    for (const [key, value] of expectedQuery) {
      if ((currentQuery.get(key) ?? (hrefPath === "/site-development" ? "overview" : null)) !== value) return false;
    }
  }
  // Opened without a view, the page shows its overview.
  if (hrefPath === "/site-development" && currentPath === hrefPath) return true;
  if (currentPath === hrefPath) {
    if (hrefQuery) return true;
    return !(hrefPath === "/location-setup" && new URLSearchParams(currentQueryString).has("tab"));
  }
  if ((hrefPath === "/customers" && currentPath === "/customers/360") ||
      (hrefPath === "/vehicles" && currentPath === "/vehicles/360")) return false;
  if (hrefPath === "/configuration/wash-models/WM") {
    const modelCode = currentPath.split("/").at(-1);
    return currentPath.startsWith("/configuration/wash-models/") &&
      ["WM", "MW", "AW", "SSW", "MBW", "DW", "PW", "MCW", "HW"].includes(modelCode ?? "");
  }
  if (hrefPath === "/site-development" && currentPath === "/site-development/dossier") return false;
  return hrefPath !== "/dashboard" && currentPath.startsWith(`${hrefPath}/`);
}

function slugify(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
