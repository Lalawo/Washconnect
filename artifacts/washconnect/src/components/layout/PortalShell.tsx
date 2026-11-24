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
  MapPinned,
  ReceiptText,
  ShieldCheck,
  TriangleAlert,
  UsersRound,
  UserRoundSearch,
  Banknote,
  Tags,
  Wrench,
  Settings2,
  Search,
} from "lucide-react";
import {
  getGetDashboardAlertsQueryKey,
  getListFranchiseApplicationsQueryKey,
  getListFranchiseLocationProposalsQueryKey,
  useGetDashboardAlerts,
  useListFranchiseApplications,
  useListFranchiseLocationProposals,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { basePath } from "@/auth/clerk";

type NavigationItem = { label: string; href?: string; icon: typeof LayoutDashboard; disabled?: boolean };
type NavigationGroup = { title: string; icon: typeof LayoutDashboard; items: NavigationItem[] };
type NavigationSection = { title: string; description?: string; items: NavigationItem[]; groups?: NavigationGroup[] };
type NavigationEntry = { item: NavigationItem; sectionTitle: string; groupTitle?: string };

const menuItem = (label: string, href: string, icon: typeof LayoutDashboard): NavigationItem => ({ label, href, icon });
const unavailableMenuItem = (label: string, icon: typeof LayoutDashboard): NavigationItem => ({ label, icon, disabled: true });

const adminNavigation: NavigationSection[] = [
  { title: "01. Dashboard", items: [menuItem("Dashboard", "/dashboard", LayoutDashboard)] },
  { title: "02. Network & Territory", description: "Danh mục địa lý và phạm vi mạng lưới.", items: [
    menuItem("Province & City", "/geography", MapPinned),
    menuItem("Regions", "/regions", Building2),
    menuItem("Territories", "/partners", MapPinned),
    menuItem("Network Map", "/reports?view=province", MapPinned),
  ] },
  { title: "03. Partner & Franchise", description: "Quản lý đối tác, hồ sơ nhượng quyền và quyền phát triển.", items: [
    menuItem("Partner Management", "/partners", UsersRound),
    unavailableMenuItem("Partner Applications", FileText),
    menuItem("Franchise Applications", "/franchise/applications", FileText),
    menuItem("Franchise Agreements", "/partners", FileCheck2),
    menuItem("Territory Assignment", "/partners", MapPinned),
    menuItem("Development Plans", "/franchise/location-proposals", FilePlus2),
    unavailableMenuItem("Franchise Fees & Royalties", Banknote),
  ] },
  { title: "04. Site Development", description: "Theo dõi đề xuất, mốc phát triển và checklist khai trương.", items: [
    menuItem("Development Dashboard", "/franchise/location-proposals", LayoutDashboard),
    menuItem("Site Proposals", "/franchise/location-proposals", FilePlus2),
    menuItem("Development Projects", "/franchise/location-proposals", Building2),
    menuItem("Development Tasks", "/franchise/location-proposals", FileCheck2),
    menuItem("Opening & Launch Checklist", "/location-setup?tab=launch", ShieldCheck),
  ] },
  { title: "05. Wash Site Management", description: "Danh sách trạm, cấu hình và trạng thái hoạt động.", items: [
    menuItem("Site List", "/locations", MapPinned),
    menuItem("Site 360", "/locations", Building2),
    menuItem("Site Configuration", "/location-setup", Settings2),
    menuItem("Site Services", "/location-setup?tab=services", Tags),
    menuItem("Site Pricing", "/location-setup?tab=pricing", Banknote),
    menuItem("Bays & Equipment", "/location-setup?tab=bays", Cpu),
    menuItem("Site Staff", "/location-setup?tab=staff", UsersRound),
    menuItem("Operating Hours", "/location-setup?tab=hours", Activity),
    menuItem("Site Status & Activation", "/locations", ShieldCheck),
  ] },
  { title: "06. Customer Management", description: "Hồ sơ, quan hệ, liên hệ và quyền riêng tư khách hàng.", items: [
    menuItem("Customer Master", "/customers", UserRoundSearch),
    menuItem("Customer 360", "/customers/360", UserRoundSearch),
    menuItem("Individual Customers", "/customers", UsersRound),
    menuItem("Business Customers", "/customers", Building2),
    menuItem("Customer Contacts", "/customers/360", UsersRound),
    menuItem("Customer Addresses", "/customers/360", MapPinned),
    menuItem("Customer Identification", "/customers/360", ShieldCheck),
    menuItem("Customer Tags & Segmentation", "/customers", Tags),
    menuItem("Customer Status", "/customers", ShieldCheck),
    menuItem("Duplicate Detection & Merge", "/master-data/duplicates?kind=customer", UsersRound),
    menuItem("Customer Data Import / Export", "/customers", FileText),
  ] },
  { title: "07. Vehicle Management", description: "Hồ sơ xe, biển số, quan hệ khách hàng và nhận dạng.", items: [
    menuItem("Vehicle Master", "/vehicles", CarFront),
    menuItem("Vehicle 360", "/vehicles/360", CarFront),
    menuItem("Motorcycle", "/vehicles", CarFront),
    menuItem("Car", "/vehicles", CarFront),
    menuItem("Vehicle Brands", "/brands", Tags),
    unavailableMenuItem("Vehicle Models", Tags),
    menuItem("Vehicle Colors", "/vehicles", Tags),
    menuItem("License Plates", "/vehicles", CarFront),
    menuItem("Customer–Vehicle Relationships", "/vehicles/360", UsersRound),
    menuItem("Business Fleet", "/vehicles", Building2),
    menuItem("Vehicle Identification", "/vehicles/360", UserRoundSearch),
    menuItem("ANPR Events", "/anpr/events", Activity),
    menuItem("Duplicate Detection & Merge", "/master-data/duplicates?kind=vehicle", CarFront),
    menuItem("Vehicle Data Import / Export", "/vehicles", FileText),
  ] },
  { title: "08. Service & Product Configuration", description: "Mô hình rửa, dịch vụ chuẩn và phạm vi áp dụng.", items: [
    menuItem("Wash Models", "/configuration/wash-models", Droplets),
    unavailableMenuItem("Vehicle Types", CarFront),
    unavailableMenuItem("Service Categories", Tags),
    menuItem("Service Master", "/service-catalog", Tags),
    menuItem("Service Applicability", "/service-catalog", Wrench),
    unavailableMenuItem("Service Add-ons", Tags),
    unavailableMenuItem("Add-on Compatibility", Wrench),
    menuItem("Site Service Assignment", "/location-setup?tab=services", Settings2),
  ] },
  { title: "09. Pricing Management", description: "Giá nền tảng, giá theo trạm và các quy tắc áp dụng.", items: [
    unavailableMenuItem("Price Lists", Banknote),
    menuItem("Platform Pricing", "/service-catalog?scope=global", CreditCard),
    unavailableMenuItem("Partner Pricing", UsersRound),
    menuItem("Site Pricing", "/location-setup?tab=pricing", MapPinned),
    unavailableMenuItem("Pricing Rules", Settings2),
    unavailableMenuItem("Discounts & Promotions", Tags),
    unavailableMenuItem("Approval Requests", ShieldCheck),
    unavailableMenuItem("Price History", History),
  ] },
  { title: "10. Programs & Packages", description: "Chương trình, gói dịch vụ, bán hàng và đổi quyền lợi.", items: [
    menuItem("Programs", "/configuration/programs-packages/programs", Tags),
    menuItem("Packages", "/configuration/programs-packages/packages", Tags),
    menuItem("Package Items", "/configuration/programs-packages/packages", FileText),
    unavailableMenuItem("Combo Management", Tags),
    menuItem("Package Eligibility", "/configuration/programs-packages/programs", ShieldCheck),
    menuItem("Package Sales", "/sales/orders", ReceiptText),
    menuItem("Customer Packages", "/customers/360", UserRoundSearch),
    menuItem("Package Redemption", "/sales/ledger", CreditCard),
    unavailableMenuItem("Package Expiry", History),
    unavailableMenuItem("Refund & Transfer Rules", Banknote),
  ] },
  { title: "11. Payment Management", description: "Phương thức, nhà cung cấp, giao dịch và đối soát.", items: [
    menuItem("Payment Dashboard", "/sales/ledger", LayoutDashboard),
    menuItem("Payment Methods", "/payment-configuration?tab=methods", CreditCard),
    menuItem("Payment Providers", "/payment-configuration?tab=providers", Banknote),
    unavailableMenuItem("Gateway Configuration", Wrench),
    unavailableMenuItem("Merchant Accounts", Building2),
    unavailableMenuItem("Payment Terminals", CreditCard),
    menuItem("Payment Transactions", "/sales/ledger", ReceiptText),
    unavailableMenuItem("Transaction Events", History),
    menuItem("Refund Management", "/sales/refunds", Banknote),
    menuItem("Reconciliation", "/finance/settlements", History),
    unavailableMenuItem("Discrepancy Management", TriangleAlert),
    menuItem("Settlement Management", "/finance/settlements", Banknote),
    unavailableMenuItem("Cash Management", Banknote),
  ] },
  { title: "12. Operations Control", description: "Giám sát lượt xe, hàng đợi, khoang rửa và sự cố.", items: [
    menuItem("Live Operations Dashboard", "/operations", Activity),
    menuItem("Wash Order Monitoring", "/wash-orders", ReceiptText),
    menuItem("Queue Monitoring", "/operations", Activity),
    menuItem("Bay Monitoring", "/operations", Building2),
    menuItem("Wash Session Monitoring", "/operations", History),
    menuItem("Automatic Wash Monitoring", "/operations", Cpu),
    menuItem("Quality Control", "/operations", ShieldCheck),
    unavailableMenuItem("Rework Monitoring", Wrench),
    menuItem("Incident Management", "/incidents", TriangleAlert),
    menuItem("Operational Exceptions", "/incidents", TriangleAlert),
  ] },
  { title: "13. Finance & Franchise Accounting", description: "Doanh thu, sổ giao dịch và đối soát đối tác.", items: [
    menuItem("Network Revenue", "/reports?view=revenue", Banknote),
    menuItem("Partner Revenue", "/reports?view=partners", UsersRound),
    menuItem("Site Revenue", "/reports?view=sites", MapPinned),
    unavailableMenuItem("Gateway Fees", CreditCard),
    unavailableMenuItem("Franchise Fees", ReceiptText),
    unavailableMenuItem("Royalty Management", ReceiptText),
    unavailableMenuItem("Marketing Fees", ReceiptText),
    menuItem("Partner Settlement", "/finance/settlements", Banknote),
    menuItem("Financial Ledger", "/sales/ledger", History),
    menuItem("Finance Reports", "/reports?view=revenue", FileChartColumn),
  ] },
  { title: "14. Reports & Analytics", description: "Báo cáo mạng lưới, đối tác, trạm, khách hàng và doanh thu.", items: [
    menuItem("Network Analytics", "/reports?view=platform", FileChartColumn),
    menuItem("Partner Analytics", "/reports?view=partners", UsersRound),
    menuItem("Site Analytics", "/reports?view=sites", MapPinned),
    menuItem("Customer Analytics", "/reports?view=customers", UserRoundSearch),
    unavailableMenuItem("Vehicle Analytics", CarFront),
    menuItem("Service Analytics", "/reports?view=washes", Tags),
    menuItem("Revenue Analytics", "/reports?view=revenue", Banknote),
    unavailableMenuItem("Payment Analytics", CreditCard),
    unavailableMenuItem("Franchise Analytics", Building2),
    menuItem("Operational Analytics", "/reports?view=washes", Activity),
    menuItem("Map Analytics", "/reports?view=province", MapPinned),
    unavailableMenuItem("Custom Reports", FileChartColumn),
  ] },
  { title: "15. User & Access Management", description: "Người dùng, vai trò, quyền và phạm vi truy cập.", items: [
    menuItem("Platform Users", "/access", UsersRound),
    menuItem("Partner Users", "/access", UsersRound),
    menuItem("Site Users", "/access", UsersRound),
    menuItem("Roles", "/access", ShieldCheck),
    menuItem("Permissions", "/access", ShieldCheck),
    menuItem("Role Assignment", "/access", Settings2),
    menuItem("User Scope Assignment", "/access", ShieldCheck),
    menuItem("Login & Access Logs", "/logs", History),
  ] },
  { title: "16. System & Integration", description: "Thiết lập quy trình và quản lý tích hợp nền tảng.", items: [
    unavailableMenuItem("General Settings", Settings2),
    menuItem("Workflow Configuration", "/location-setup?tab=workflow", Settings2),
    unavailableMenuItem("Notification Center", Activity),
    unavailableMenuItem("Notification Templates", FileText),
    unavailableMenuItem("ANPR Integration", UserRoundSearch),
    unavailableMenuItem("Machine Integration", Cpu),
    unavailableMenuItem("Payment Integration", CreditCard),
    unavailableMenuItem("API Management", Wrench),
    unavailableMenuItem("Webhooks", Wrench),
    unavailableMenuItem("Integration Logs", History),
    unavailableMenuItem("System Monitoring", Activity),
  ] },
  { title: "17. Audit & Data Governance", description: "Nhật ký kiểm toán và quản trị chất lượng dữ liệu.", items: [
    menuItem("Audit Logs", "/logs", History),
    menuItem("Data Change History", "/logs", History),
    menuItem("Master Data Change Log", "/logs", History),
    unavailableMenuItem("Customer Data Requests", UserRoundSearch),
    unavailableMenuItem("Data Quality", ShieldCheck),
    unavailableMenuItem("Merge History", History),
    menuItem("Security Events", "/logs", ShieldCheck),
  ] },
];

const partnerNavigation: NavigationSection[] = [
  { title: "01. Dashboard", description: "Tổng quan hiệu quả và vận hành trong phạm vi đối tác.", items: [
    menuItem("Partner Overview", "/dashboard", LayoutDashboard),
    menuItem("Network Performance", "/reports", FileChartColumn),
    menuItem("Revenue Summary", "/partner-finance", Banknote),
    menuItem("Live Operations", "/operations", Activity),
  ] },
  { title: "02. Site Development", description: "Theo dõi đề xuất, tiến độ và điều kiện khai trương.", items: [
    menuItem("Development Dashboard", "/franchise/location-proposals", LayoutDashboard),
    menuItem("New Site Proposal", "/franchise/location-proposals", FilePlus2),
    menuItem("Site Proposal Tracking", "/franchise/location-proposals", FileText),
    menuItem("Development Progress", "/franchise/location-proposals", Activity),
    menuItem("Opening Checklist", "/location-setup?tab=launch", ShieldCheck),
  ] },
  { title: "03. Wash Site Management", description: "Quản lý cơ sở được phân công và cấu hình vận hành.", items: [
    menuItem("My Wash Sites", "/locations", MapPinned),
    unavailableMenuItem("Site 360", Building2),
    menuItem("Site Configuration", "/location-setup", Settings2),
    unavailableMenuItem("Site Map", MapPinned),
    menuItem("Site Performance", "/reports", FileChartColumn),
  ] },
  { title: "04. Customer & Vehicle", description: "Tra cứu lượt dịch vụ trong phạm vi địa điểm được giao.", items: [
    menuItem("Customer List", "/partner-modules/customer-vehicle", UserRoundSearch),
    unavailableMenuItem("Customer 360", UsersRound),
    menuItem("Vehicle List", "/partner-modules/customer-vehicle", CarFront),
    unavailableMenuItem("Vehicle 360", CarFront),
    menuItem("Customer–Vehicle Relationships", "/partner-modules/customer-vehicle", UsersRound),
  ] },
  { title: "05. Wash Orders", description: "Tiếp nhận xe và xem các lượt rửa tại cơ sở.", items: [
    menuItem("Order List", "/wash-orders", ReceiptText),
    menuItem("Order Details", "/wash-orders", FileText),
    menuItem("Order History", "/operations", History),
    unavailableMenuItem("Cancellation / Refund Requests", Banknote),
  ] },
  { title: "06. Operations", description: "Giám sát hàng đợi, khoang rửa, phiên rửa và sự cố.", items: [
    menuItem("Live Queue", "/operations", Activity),
    menuItem("Bay Management", "/operations", Building2),
    menuItem("Wash Sessions", "/operations", History),
    menuItem("QC Management", "/operations", ShieldCheck),
    menuItem("Incident Management", "/incidents", TriangleAlert),
  ] },
  { title: "07. Services & Pricing", description: "Dịch vụ được cấp phép, phân công tại trạm và giá hiện hành.", items: [
    menuItem("Authorized Services", "/services-pricing", Tags),
    unavailableMenuItem("Add-ons", Wrench),
    menuItem("Site Service Assignment", "/services-pricing", Settings2),
    menuItem("Pricing Configuration", "/location-setup?tab=pricing", Banknote),
    unavailableMenuItem("Price Approval Requests", FileCheck2),
  ] },
  { title: "08. Programs & Packages", description: "Tình trạng API chương trình và gói theo phạm vi đối tác.", items: [
    menuItem("Available Programs", "/partner-modules/programs-packages", Tags),
    menuItem("Package Sales", "/partner-modules/programs-packages", ReceiptText),
    menuItem("Customer Package Assignment", "/partner-modules/programs-packages", UsersRound),
    menuItem("Redemption History", "/partner-finance", History),
  ] },
  { title: "09. Staff Management", description: "Quản lý nhân sự và quyền theo địa điểm đối tác.", items: [
    menuItem("Staff List", "/partner-modules/staff", UsersRound),
    menuItem("Staff Assignment", "/partner-modules/staff", MapPinned),
    menuItem("Roles & Permissions", "/partner-modules/staff", ShieldCheck),
    menuItem("Staff Performance", "/partner-modules/staff", FileChartColumn),
  ] },
  { title: "10. Payments & Finance", description: "Giao dịch và đối soát ngày theo địa điểm được cấp quyền.", items: [
    menuItem("Payment Transactions", "/partner-finance", ReceiptText),
    menuItem("Daily Revenue", "/partner-finance", Banknote),
    unavailableMenuItem("Cash Management", CreditCard),
    unavailableMenuItem("Refund Requests", Banknote),
    menuItem("Reconciliation", "/partner-finance", History),
    menuItem("Settlement", "/partner-finance", FileCheck2),
    unavailableMenuItem("Franchise Fees & Royalties", Building2),
  ] },
  { title: "11. Reports & Analytics", description: "Báo cáo sử dụng dữ liệu trong phạm vi được cấp.", items: [
    menuItem("Site Reports", "/reports", MapPinned),
    menuItem("Customer Reports", "/reports", UserRoundSearch),
    menuItem("Vehicle Reports", "/reports", CarFront),
    menuItem("Service Reports", "/reports", Tags),
    menuItem("Revenue Reports", "/partner-finance", Banknote),
  ] },
  { title: "12. Settings", description: "Hồ sơ đối tác và cài đặt tài khoản.", items: [
    menuItem("Partner Profile", "/partner-profile", Building2),
    unavailableMenuItem("Payment Settings", CreditCard),
    unavailableMenuItem("Notifications", Activity),
    unavailableMenuItem("Documents", FileText),
    unavailableMenuItem("Activity Log", History),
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
  const navigation = isAdmin ? adminNavigation : partnerNavigation;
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
    query: { queryKey: getGetDashboardAlertsQueryKey(), enabled: isAdmin, staleTime: 30_000 },
  });
  const submittedApplicationsParams = { status: "submitted" as const, limit: 1, offset: 0 };
  const submittedApplicationsQuery = useListFranchiseApplications(submittedApplicationsParams, {
    query: {
      queryKey: getListFranchiseApplicationsQueryKey(submittedApplicationsParams),
      enabled: isAdmin,
      staleTime: 30_000,
    },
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
  const submittedApplicationCount = submittedApplicationsQuery.isSuccess ? submittedApplicationsQuery.data.total : undefined;
  const submittedProposalCount = submittedProposalsQuery.isSuccess ? submittedProposalsQuery.data.total : undefined;
  const quickSearchResults = navigationSearch.trim()
    ? navigationEntries.filter((entry) =>
      `${entry.item.label} ${entry.sectionTitle} ${entry.groupTitle ?? ""}`.toLowerCase().includes(navigationSearch.trim().toLowerCase()),
    ).slice(0, 8)
    : [];
  const badgeCountFor = (item: NavigationItem) =>
    item.label === "Dashboard" || item.label === "Live Operations Dashboard" ? alertCount :
      item.label === "Franchise Applications" ? submittedApplicationCount :
        item.label === "Site Proposals" ? submittedProposalCount : undefined;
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
          <span className="min-w-0"><span className="block text-[9px] font-bold uppercase tracking-[.16em] text-[#9ec7bd]">Network control</span><span className="block text-base font-bold tracking-tight">WashConnect</span></span>
        </Link>
        <div className="px-4 pb-2 pt-3"><span className="rounded-full border border-[#315457] bg-[#1b3639] px-2 py-1 font-mono text-[8px] font-semibold tracking-[.12em] text-[#b9d8d1]">{roleLabel}</span></div>
        <div className="relative mx-2 mb-2">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#7f9c98]" />
          <input value={navigationSearch} onChange={(event) => setNavigationSearch(event.target.value)} className="h-8 w-full rounded-lg border border-white/10 bg-white/[.04] pl-8 pr-2 text-[10px] text-white outline-none placeholder:text-[#78918b] focus:border-[#6fbca6]" placeholder="Tìm nhanh menu…" aria-label="Tìm nhanh menu portal" data-testid="input-superadmin-menu-search" />
          {renderQuickSearchResults()}
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-2 pb-3" aria-label="Main navigation">
          {navigation.map((section) => {
            const sectionKey = section.title || "overview";
            const sectionActive = [...section.items, ...(section.groups?.flatMap((group) => group.items) ?? [])]
              .some((item) => isNavigationItemActive(item.href, navigationLocation));
            const expanded = expandedNavigationSection === sectionKey;
            const SectionIcon = section.items[0]?.icon ?? section.groups?.[0]?.icon ?? LayoutDashboard;
            const sectionLabel = section.title.replace(/^\d+\s*[·.]\s*/, "") || "Overview";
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
                  return <Link key={href} href={href} className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[11px] font-medium transition-all ${active ? "bg-[#1c4547] text-white shadow-[inset_2px_0_0_#56ba9e]" : "text-[#a8bfbb] hover:bg-white/5 hover:text-white"}`} data-testid={`portal-nav-${href.split("?")[0].slice(1).replaceAll("/", "-")}`}><Icon size={14} className={active ? "text-[#76d0b5]" : "text-[#7f9c98]"} /><span className="flex-1 truncate">{label}</span>{badge != null && badge > 0 && <span className="rounded-full bg-[#8d4433] px-1.5 py-0.5 text-[8px] font-bold text-white">{badge > 99 ? "99+" : badge}</span>}{active && <ChevronRight size={12} className="text-[#76d0b5]" />}</Link>;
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
        {!isAdmin && <div className="mx-2 mb-2 rounded-lg border border-[#6d5d3a]/60 bg-[#302d24] px-3 py-2.5" role="note" data-testid="partner-unconnected-modules">
          <p className="text-[9px] font-bold uppercase tracking-[.12em] text-[#e3c984]">Một số mục chưa kết nối</p>
          <p className="mt-1 text-[10px] leading-4 text-[#d5c9a9]">Mục bị làm mờ chưa có chức năng riêng cho Partner.</p>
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
          <div className="flex items-center gap-2.5"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#e2f1ec] text-[#257c73] lg:hidden"><Droplets size={16} /></span><div><p className="text-[8px] font-bold uppercase tracking-[.15em] text-[#65817b]">{["WashConnect", isAdmin ? "Super Admin" : "Đối tác", currentNavigationSection?.title, currentNavigationGroup?.title].filter(Boolean).map((value) => value!.replace(/^(?:\d{2}\.\s*|[A-E]\.\s*)/, "")).join(" / ")}</p><p className="text-[13px] font-semibold text-[#294447]">{location.startsWith("/configuration/wash-models/") ? "Chi tiết mô hình rửa" : currentNavigationItem?.label ?? "Không gian quản trị"}</p></div></div>
          <div className="flex items-center gap-2">{isDevelopmentPortal ? <><span className="hidden items-center gap-2 rounded-full border border-[#d8e7e1] bg-white px-3 py-1.5 text-[10px] font-semibold text-[#55736e] sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-[#38a985]" /> Môi trường phát triển · quyền thử</span><button type="button" onClick={exitPortal} className="rounded-lg border border-[#d8e7e1] bg-white px-3 py-2 text-[10px] font-semibold text-[#55736e] hover:text-[#176c70]" data-testid="button-change-portal-header">Chọn cổng</button></> : <span className="hidden items-center gap-2 rounded-full border border-[#d8e7e1] bg-white px-3 py-1.5 text-[10px] font-semibold text-[#55736e] sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-[#38a985]" /> Phạm vi truy cập đang áp dụng</span>}<Link href="/support" className="flex h-9 w-9 items-center justify-center rounded-full border border-[#d9e5e1] bg-white text-[#718984] hover:text-[#176c70]" aria-label="Trợ giúp"><CircleHelp size={16} /></Link></div>
        </header>
        <div className="border-b border-[#e1eae6] bg-white px-3 py-2 lg:hidden">
          <nav className="space-y-2" aria-label="Mobile navigation">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#829590]" />
              <input value={navigationSearch} onChange={(event) => setNavigationSearch(event.target.value)} className="h-8 w-full rounded-lg border border-[#dce7e3] bg-white pl-8 pr-2 text-[10px] text-[#385754] outline-none placeholder:text-[#829590]" placeholder="Tìm nhanh menu…" aria-label="Tìm nhanh menu portal" data-testid="input-mobile-superadmin-menu-search" />
              {renderQuickSearchResults()}
            </div>
            {isAdmin && <Link href="/dashboard" className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] font-semibold ${isNavigationItemActive("/dashboard", navigationLocation) ? "bg-[#e7f3ee] text-[#176c70]" : "text-[#6c817c] hover:bg-[#f1f6f3]"}`} data-testid="portal-mobile-nav-dashboard"><LayoutDashboard size={12} />Dashboard{alertCount != null && alertCount > 0 && <span className="rounded-full bg-[#8d4433] px-1.5 py-0.5 text-[8px] font-bold text-white">{alertCount > 99 ? "99+" : alertCount}</span>}</Link>}
            <select value={mobileSection} onChange={(event) => setMobileSection(event.target.value)} className="h-8 w-full rounded-lg border border-[#dce7e3] bg-[#fbfdfb] px-2.5 text-[11px] font-semibold text-[#405c58]" aria-label="Chọn nhóm menu">
              {navigation.map((section) => <option key={section.title || "overview"} value={section.title || "overview"}>{section.title.replace(/^\d+\s*[·.]\s*/, "") || "Overview"}</option>)}
            </select>
            {selectedMobileSection?.items.length ? <div className="flex gap-1 overflow-x-auto pb-0.5">
              {selectedMobileSection.items.map((item) => {
                const { label, href, icon: Icon, disabled } = item;
                const badge = badgeCountFor(item);
                if (disabled) return <span key={label} aria-disabled="true" title="Chưa có màn hình quản trị riêng" className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-dashed border-[#dce7e3] px-2.5 py-1.5 text-[10px] font-medium text-[#81918d]" data-testid={`portal-mobile-nav-disabled-${slugify(label)}`}><Icon size={12} />{label}<span className="text-[8px]">· Chưa có UI</span></span>;
                return href ? <Link key={href} href={href} className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] font-semibold ${currentNavigationItem === item ? "bg-[#e7f3ee] text-[#176c70]" : "text-[#6c817c] hover:bg-[#f1f6f3]"}`} data-testid={`portal-mobile-nav-${href.split("?")[0].slice(1).replaceAll("/", "-")}`}><Icon size={12} />{selectedMobileSectionIsSingleLink ? selectedMobileSection.title : label}{badge != null && badge > 0 && <span className="rounded-full bg-[#8d4433] px-1.5 py-0.5 text-[8px] font-bold text-white">{badge > 99 ? "99+" : badge}</span>}</Link> : null;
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
           {!isAdmin && <p className="mt-2 rounded-md border border-[#eee2c2] bg-[#fff9e9] px-2.5 py-2 text-[10px] leading-4 text-[#806826]" role="note" data-testid="partner-unconnected-modules-mobile">
              Các mục bị làm mờ chưa có chức năng riêng cho Partner.
          </p>}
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
      if (currentQuery.get(key) !== value) return false;
    }
  }
  if (currentPath === hrefPath) {
    if (hrefQuery) return true;
    return !(hrefPath === "/location-setup" && new URLSearchParams(currentQueryString).has("tab"));
  }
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

function slugify(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
