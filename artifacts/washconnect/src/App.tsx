import { useEffect, type ReactNode } from "react";
import {
  ClerkProvider,
  SignIn,
  SignUp,
  useAuth,
  useClerk,
} from "@clerk/react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Link, Redirect, Route, Router as WouterRouter, Switch, useLocation } from "wouter";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PortalShell } from "@/components/layout/PortalShell";
import { HeaderProvider } from "@/contexts/HeaderContext";
import { MasterCatalogPage } from "@/pages/portal/MasterCatalogPage";
import { StationWizardPage } from "@/pages/portal/StationWizardPage";
import { StationResourcesPage, StationResourcesListPage } from "@/pages/portal/StationResourcesPage";
import { ResourceProfilesPage } from "@/pages/portal/ResourceProfilesPage";
import { PricePoliciesPage } from "@/pages/portal/PricePoliciesPage";
import { StationServicesPage } from "@/pages/portal/StationServicesPage";
import { BusinessModelsPage, PartnerRightsPage } from "@/pages/portal/PartnerRightsPage";
import { PortalDashboard, OrganizationsPage, PartnersPage, Partner360Page, PartnerProfilePage, BrandsPage, LocationsPage, PartnerSite360Page, RegionsPage, GeographyMasterPage, NetworkTerritoryPage, LocationSetupPage, StationPage, AccessUsersPage, PartnerOperationsPage, FranchiseLocationProposalsPage } from "@/pages/portal";
import { clerkAppearance, clerkProxyUrl, clerkPubKey, basePath, stripBase } from "@/auth/clerk";
import { getGetMeQueryKey, useBootstrapPlatformAdmin, useGetMe } from "@workspace/api-client-react";
import PackagesPage from "@/pages/portal/PackagesPage";
import { ConfigurationModuleRoute, WashModelListPage, WashModelsRoute } from "@/pages/portal/ConfigurationPages";
import SalesPaymentsPage from "@/pages/portal/SalesPaymentsPage";
import PaymentConfigurationPage from "@/pages/portal/PaymentConfigurationPage";
import MasterDataDuplicatesPage from "@/pages/portal/MasterDataDuplicatesPage";
import ServiceCatalogPage from "@/pages/service-catalog";
import DeviceInventory from "@/pages/modules/Devices";
import Reports from "@/pages/reports";
import Logs from "@/pages/logs";
import IncidentsPage from "@/pages/portal/IncidentsPage";
import FranchiseApplicationsPage from "@/pages/portal/FranchiseApplicationsPage";
import AnprEventsPage from "@/pages/portal/AnprEventsPage";
import { KiosksPage } from "@/pages/portal/KiosksPage";
import { OrdersPage } from "@/pages/portal/OrdersPage";
import { PromotionsPage } from "@/pages/portal/PromotionsPage";
import { ConfigReleasesPage } from "@/pages/portal/ConfigReleasesPage";
import { NetworkReportPage } from "@/pages/portal/NetworkReportPage";
import { NetworkSyncPage } from "@/pages/portal/NetworkSyncPage";
import { DeviceMonitorPage } from "@/pages/portal/DeviceMonitorPage";
import { VehicleReadsPage } from "@/pages/portal/VehicleReadsPage";
import NotFound from "@/pages/not-found";
import CustomersPage, { Customer360Page } from "@/pages/customers";
import VehiclesPage, { Vehicle360Page } from "@/pages/vehicles";
import { ArrowRight, Droplets, LockKeyhole, Network, ShieldCheck } from "lucide-react";
import { PartnerModuleStatusPage } from "@/pages/portal/PartnerModuleStatusPage";
import PartnerStaffPage from "@/pages/portal/PartnerStaffPage";
import SystemSettingsPage from "@/pages/portal/SystemSettingsPage";
import { PartnerCustomerVehiclePage } from "@/pages/portal/PartnerCustomerVehiclePage";
import StationsDirectory from "@/pages/modules/StationsDirectory";
import TransactionsPage from "@/pages/modules/Transactions";
import SuperAdminQualityControlPage from "@/pages/portal/SuperAdminQualityControlPage";
import CustomerVehicleManagementPage from "@/pages/portal/CustomerVehicleManagementPage";
import SiteDevelopmentPage from "@/pages/portal/SiteDevelopmentPage";
import SiteDossierPage from "@/pages/portal/SiteDossierPage";
import FranchiseFeesPage from "@/pages/portal/FranchiseFeesPage";
import { BayTypeMasterPage, EquipmentMasterPage, WorkflowQcPage } from "@/pages/portal/WashCatalogPages";

const queryClient = new QueryClient();

function ClerkQueryCacheInvalidator() {
  const { addListener } = useClerk();
  const cache = useQueryClient();
  useEffect(() => {
    let previousUserId: string | null | undefined;
    const unsubscribe = addListener(({ user }) => {
      const nextUserId = user?.id ?? null;
      if (previousUserId !== undefined && previousUserId !== nextUserId) cache.clear();
      previousUserId = nextUserId;
    });
    return unsubscribe;
  }, [addListener, cache]);
  return null;
}

function LoadingPage({ label = "Đang kiểm tra phiên đăng nhập…" }: { label?: string }) {
  return <div className="flex min-h-[60vh] items-center justify-center"><div className="flex items-center gap-3 rounded-xl border border-[#dce7e5] bg-white px-5 py-4 text-sm text-[#526c6b] shadow-sm"><span className="h-4 w-4 animate-spin rounded-full border-2 border-[#176c70] border-t-transparent" />{label}</div></div>;
}

function PublicLanding() {
  const [, setLocation] = useLocation();
  const cache = useQueryClient();
  const enterDevelopmentPortal = (portal: "super_admin" | "partner" | "staff") => {
    sessionStorage.setItem("washconnect-dev-portal", portal);
    cache.clear();
    if (portal === "staff") {
      window.location.assign("/staff");
      return;
    }
    setLocation("/dashboard");
  };
  return (
    <main className="min-h-screen overflow-hidden bg-[#102326] text-white">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#176c70]"><Droplets size={20} /></span><span><span className="block text-[10px] font-bold uppercase tracking-[.18em] text-[#a6c8bf]">Quản lý mạng lưới</span><span className="block text-lg font-bold">WashConnect</span></span></Link>
        {import.meta.env.DEV ? (
          <span className="rounded-full border border-[#47706a] bg-[#183438] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-[#9de0c8]">Development · chọn portal</span>
        ) : (
          <div className="flex items-center gap-2"><Link href="/sign-in" className="rounded-lg px-4 py-2.5 text-sm font-semibold text-[#d0e1dc] hover:bg-white/5">Đăng nhập</Link><Link href="/sign-up" className="rounded-lg bg-[#55b99a] px-4 py-2.5 text-sm font-bold text-[#0e2927] transition hover:bg-[#71cfad]">Tạo tài khoản <ArrowRight className="ml-1 inline h-4 w-4" /></Link></div>
        )}
      </header>
      <section className="relative mx-auto grid max-w-7xl gap-12 px-5 pb-20 pt-16 sm:px-8 lg:grid-cols-[1.2fr_.8fr] lg:items-center lg:pb-28 lg:pt-24">
        <div className="pointer-events-none absolute -right-24 top-20 h-[430px] w-[430px] rounded-full border border-[#3f6863]/30 before:absolute before:inset-10 before:rounded-full before:border before:border-[#3f6863]/30 after:absolute after:inset-24 after:rounded-full after:border after:border-[#3f6863]/30" />
        <div className="relative">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#315457] bg-[#183438] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.16em] text-[#a8d6c7]"><Network size={13} /> Nền tảng quản lý rửa xe toàn quốc</div>
          <h1 className="max-w-3xl text-[clamp(2.7rem,6vw,5.2rem)] font-semibold leading-[.99] tracking-[-.06em]">Một góc nhìn rõ ràng cho <span className="text-[#72d5b4]">mọi điểm rửa.</span></h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-[#b2c8c2] sm:text-lg">WashConnect kết nối quản trị nền tảng, đối tác và cơ sở vận hành trong cùng một hệ thống phân quyền theo phạm vi.</p>
          <div className="mt-8 flex flex-wrap gap-3">{import.meta.env.DEV ? <span className="inline-flex items-center gap-2 rounded-lg border border-[#55706c] px-4 py-3 text-xs font-semibold text-[#d0e1dc]"><ShieldCheck size={14} /> Bấm portal bên cạnh để vào thử</span> : <><Link href="/sign-in" className="rounded-lg bg-[#55b99a] px-5 py-3 text-sm font-bold text-[#0e2927] hover:bg-[#71cfad]">Mở cổng quản trị <ArrowRight className="ml-2 inline h-4 w-4" /></Link><Link href="/sign-up" className="rounded-lg border border-[#55706c] px-5 py-3 text-sm font-semibold text-[#d0e1dc] hover:bg-white/5">Đăng ký tài khoản</Link></>}</div>
        </div>
        <div className="relative grid gap-3 sm:grid-cols-2">
          {import.meta.env.DEV ? (
            <>
              <PortalEntryCard icon={<ShieldCheck />} title="Chủ hệ thống" description="Quản lý tổ chức, đối tác, địa điểm và quyền truy cập." onClick={() => enterDevelopmentPortal("super_admin")} testId="portal-entry-super-admin" />
              <PortalEntryCard icon={<Network />} title="Đối tác" description="Theo dõi địa điểm, hoạt động và phạm vi của đối tác." onClick={() => enterDevelopmentPortal("partner")} testId="portal-entry-partner" />
              <PortalEntryCard icon={<Droplets />} title="Nhân viên trạm" description="Tiếp nhận xe và theo dõi quy trình rửa tại cơ sở." onClick={() => enterDevelopmentPortal("staff")} testId="portal-entry-staff" className="sm:col-span-2" />
            </>
          ) : (
            <>
              <FeatureCard icon={<ShieldCheck />} title="Chủ hệ thống" description="Quản lý tổ chức, đối tác, địa điểm và quyền truy cập." />
              <FeatureCard icon={<MapPinIcon />} title="Đối tác" description="Theo dõi cơ sở được phân công, không xem dữ liệu ngoài phạm vi." />
              <FeatureCard icon={<Droplets />} title="Nhân viên trạm" description="Nhân viên vận hành tiếp nhận xe và xử lý quy trình tại cơ sở." />
            </>
          )}
          <div className="rounded-2xl border border-[#315457] bg-[#183438]/90 p-5 sm:col-span-2">
            <div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-[.16em] text-[#91b8ae]">Nguyên tắc truy cập</span><LockKeyhole size={16} className="text-[#72d5b4]" /></div>
            <p className="mt-3 text-lg font-semibold leading-7 text-[#e2efeb]">Mỗi tài khoản chỉ nhìn thấy dữ liệu nằm trong vai trò và phạm vi được cấp.</p>
            <p className="mt-2 text-xs leading-5 text-[#a2bbb5]">Các khu vực chưa có API hoặc tích hợp thật sẽ được đánh dấu rõ ràng thay vì hiển thị số liệu mẫu.</p>
          </div>
        </div>
      </section>
      <footer className="border-t border-[#2b494b] px-5 py-5 text-center text-[11px] text-[#789590]">WashConnect · Quản trị mạng lưới rửa xe đa chi nhánh</footer>
    </main>
  );
}

function MapPinIcon() {
  return <span className="inline-flex"><Network /></span>;
}

function FeatureCard({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return <div className="rounded-2xl border border-[#315457] bg-[#183438]/90 p-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#225052] text-[#76d0b5]">{icon}</span><h2 className="mt-4 text-base font-semibold">{title}</h2><p className="mt-2 text-xs leading-5 text-[#a2bbb5]">{description}</p></div>;
}

function PortalEntryCard({ icon, title, description, onClick, testId, className = "" }: { icon: ReactNode; title: string; description: string; onClick: () => void; testId: string; className?: string }) {
  return <button type="button" onClick={onClick} className={`group rounded-2xl border border-[#315457] bg-[#183438]/90 p-5 text-left transition hover:-translate-y-0.5 hover:border-[#72d5b4] hover:bg-[#1c3d40] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#72d5b4] ${className}`} data-testid={testId}><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#225052] text-[#76d0b5]">{icon}</span><h2 className="mt-4 text-base font-semibold">{title}</h2><p className="mt-2 min-h-10 text-xs leading-5 text-[#a2bbb5]">{description}</p><span className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-bold text-[#8de0c1]">Vào portal <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-1" /></span></button>;
}

function developmentPortalMode(): "super_admin" | "partner" | "staff" | null {
  if (!import.meta.env.DEV) return null;
  const value = sessionStorage.getItem("washconnect-dev-portal");
  return value === "super_admin" || value === "partner" || value === "staff"
    ? value
    : null;
}

function HomeRedirect() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <LoadingPage />;
  const devPortal = developmentPortalMode();
  return isSignedIn || devPortal === "super_admin" || devPortal === "partner"
    ? <Redirect to="/dashboard" />
    : <PublicLanding />;
}

function AuthPage({ signUp = false }: { signUp?: boolean }) {
  return <main className="flex min-h-screen items-center justify-center bg-[#edf4f1] px-4 py-10"><div className="w-full max-w-xl"><Link href="/" className="mb-6 flex items-center justify-center gap-2 text-sm font-bold text-[#234347]"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#176c70] text-white"><Droplets size={18} /></span>WashConnect</Link>{signUp ? <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /> : <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />}</div></main>;
}

function AccessPending() {
  const cache = useQueryClient();
  const bootstrap = useBootstrapPlatformAdmin();
  const message = bootstrap.error instanceof Error
    ? bootstrap.error.message.replace(/^HTTP \d+ [^:]+:\s*/, "")
    : "";
  return <div className="mx-auto flex min-h-[75vh] max-w-2xl items-center justify-center"><section className="w-full rounded-2xl border border-[#dce7e5] bg-white p-7 shadow-[0_12px_45px_rgba(27,58,57,.08)] sm:p-9"><span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#e7f3ee] text-[#176c70]"><ShieldCheck size={22} /></span><p className="mt-5 text-[10px] font-bold uppercase tracking-[.18em] text-[#47847b]">Tài khoản đã đăng nhập</p><h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#20383a]">Chưa được cấp quyền vào cổng</h1><p className="mt-3 text-sm leading-6 text-[#6e8280]">Tài khoản của bạn chưa có vai trò quản trị hoặc đối tác. Nếu đây là tài khoản Super Admin được chỉ định ban đầu, hãy khởi tạo quyền một lần tại đây. Các tài khoản khác cần được quản trị viên cấp vai trò và phạm vi.</p>{message && <p role="alert" className="mt-4 rounded-lg border border-[#efd0c9] bg-[#fff4f0] px-3 py-2.5 text-xs text-[#934d40]">{message}</p>}<div className="mt-6 flex flex-wrap gap-2"><button type="button" onClick={() => bootstrap.mutate(undefined, { onSuccess: () => void cache.invalidateQueries({ queryKey: getGetMeQueryKey() }) })} disabled={bootstrap.isPending} className="rounded-lg bg-[#176c70] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#105b60] disabled:cursor-not-allowed disabled:opacity-60" data-testid="button-bootstrap-admin">{bootstrap.isPending ? "Đang khởi tạo…" : "Khởi tạo Super Admin"}</button><Link href="/sign-in" className="rounded-lg border border-[#d5e1de] px-4 py-2.5 text-sm font-semibold text-[#496765] hover:bg-[#f5f9f7]">Đổi tài khoản</Link></div><p className="mt-5 text-[11px] text-[#8a9b96]">Việc khởi tạo chỉ thành công với email được cấu hình và chỉ có thể thực hiện một lần.</p></section></div>;
}

function PortalGate({ children, adminOnly = false, partnerOnly = false }: { children: ReactNode; adminOnly?: boolean; partnerOnly?: boolean }) {
  const { isLoaded, isSignedIn } = useAuth();
  const devPortal = developmentPortalMode();
  const canLoadPortal = Boolean(
    isSignedIn || devPortal === "super_admin" || devPortal === "partner",
  );
  const access = useGetMe({ query: { queryKey: getGetMeQueryKey(), enabled: isLoaded && canLoadPortal, retry: false } });
  if (!isLoaded || (canLoadPortal && access.isLoading)) return <LoadingPage />;
  if (!canLoadPortal) return <Redirect to="/" />;
  if (access.isError) return <main className="px-4 py-10"><section className="mx-auto max-w-xl rounded-xl border border-[#efd0c9] bg-white p-6"><h1 className="font-semibold text-[#334b4d]">Không tải được quyền truy cập</h1><p className="mt-2 text-sm text-[#718481]">{access.error instanceof Error ? access.error.message : "Hãy thử lại sau."}</p><button onClick={() => void access.refetch()} className="mt-4 rounded-lg bg-[#176c70] px-4 py-2 text-sm font-semibold text-white">Thử lại</button></section></main>;
  if (!access.data || access.data.status !== "active" || access.data.roles.length === 0) return <AccessPending />;
  const isAdmin = access.data.roles.some((role) => role.portalType === "super_admin");
  const isPartner = access.data.roles.some((role) => role.portalType === "partner");
  if (!isAdmin && !isPartner) return <main className="flex min-h-screen items-center justify-center bg-[#f3f7f5] p-5"><section className="max-w-lg rounded-2xl border border-[#dce7e5] bg-white p-7 text-center"><ShieldCheck className="mx-auto h-8 w-8 text-[#176c70]" /><h1 className="mt-4 text-xl font-semibold text-[#263f41]">Tài khoản thuộc cổng nhân viên</h1><p className="mt-2 text-sm leading-6 text-[#718481]">Hãy mở SmartWash để truy cập công cụ tại điểm rửa.</p><a href="/staff" className="mt-5 inline-flex rounded-lg bg-[#176c70] px-4 py-2.5 text-sm font-semibold text-white">Mở SmartWash</a></section></main>;
  if (adminOnly && !isAdmin) return <PortalShell auth={access.data}><main className="rounded-xl border border-[#efd0c9] bg-white p-8 text-center"><h1 className="text-lg font-semibold text-[#354b4d]">Chỉ Super Admin mới được mở mục này</h1><p className="mt-2 text-sm text-[#718481]">Dữ liệu tổ chức và quyền người dùng nằm ngoài phạm vi của tài khoản đối tác.</p></main></PortalShell>;
  if (partnerOnly && !isPartner) return <PortalShell auth={access.data}><main className="rounded-xl border border-[#efd0c9] bg-white p-8 text-center"><h1 className="text-lg font-semibold text-[#354b4d]">Chỉ đối tác mới được mở mục này</h1><p className="mt-2 text-sm text-[#718481]">Màn hình này thuộc luồng quản lý nội bộ của đối tác.</p></main></PortalShell>;
  return <PortalShell auth={access.data}>{children}</PortalShell>;
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: { start: { title: "Chào mừng trở lại", subtitle: "Đăng nhập vào không gian WashConnect" } },
        signUp: { start: { title: "Tạo tài khoản", subtitle: "Bắt đầu sử dụng WashConnect" } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryCacheInvalidator />
        <HeaderProvider>
          <Switch>
            <Route path="/" component={HomeRedirect} />
            <Route path="/sign-in/*?" component={() => <AuthPage />} />
            <Route path="/sign-up/*?" component={() => <AuthPage signUp />} />
            <Route path="/dashboard"><PortalGate><PortalDashboard /></PortalGate></Route>
            <Route path="/organizations"><PortalGate adminOnly><OrganizationsPage /></PortalGate></Route>
            <Route path="/partners"><PortalGate adminOnly><PartnersPage /></PortalGate></Route>
            <Route path="/franchise/applications"><PortalGate adminOnly><FranchiseApplicationsPage /></PortalGate></Route>
            <Route path="/franchise/fees"><PortalGate adminOnly><FranchiseFeesPage /></PortalGate></Route>
            <Route path="/franchise/location-proposals"><PortalGate><FranchiseLocationProposalsPage /></PortalGate></Route>
            <Route path="/site-development/dossier"><PortalGate><SiteDossierPage /></PortalGate></Route>
            <Route path="/site-development"><PortalGate><SiteDevelopmentPage /></PortalGate></Route>
            <Route path="/partners/:id"><PortalGate adminOnly><Partner360Page /></PortalGate></Route>
            <Route path="/partner-profile"><PortalGate><PartnerProfilePage /></PortalGate></Route>
            <Route path="/partner-rights"><PortalGate adminOnly><PartnerRightsPage /></PortalGate></Route>
            <Route path="/business-models"><PortalGate adminOnly><BusinessModelsPage /></PortalGate></Route>
            <Route path="/brands"><PortalGate adminOnly><BrandsPage /></PortalGate></Route>
            <Route path="/regions"><PortalGate adminOnly><RegionsPage /></PortalGate></Route>
            <Route path="/geography"><PortalGate adminOnly><GeographyMasterPage /></PortalGate></Route>
            <Route path="/network-territory"><PortalGate adminOnly><NetworkTerritoryPage /></PortalGate></Route>
            <Route path="/locations"><PortalGate><LocationsPage /></PortalGate></Route>
            <Route path="/stations/new"><PortalGate adminOnly><StationWizardPage /></PortalGate></Route>
            <Route path="/station-services"><PortalGate><StationServicesPage /></PortalGate></Route>
            <Route path="/promotions"><PortalGate><PromotionsPage /></PortalGate></Route>
            <Route path="/price-policies"><PortalGate><PricePoliciesPage /></PortalGate></Route>
            <Route path="/station-resources"><PortalGate><StationResourcesListPage /></PortalGate></Route>
            <Route path="/station-resources/:id"><PortalGate><StationResourcesPage /></PortalGate></Route>
            <Route path="/configuration/resource-profiles"><PortalGate adminOnly><ResourceProfilesPage /></PortalGate></Route>
            <Route path="/site-360"><PortalGate><PartnerSite360Page /></PortalGate></Route>
            <Route path="/site-360/:id"><PortalGate><PartnerSite360Page /></PortalGate></Route>
            <Route path="/location-setup"><PortalGate><LocationSetupPage /></PortalGate></Route>
            <Route path="/payment-configuration"><PortalGate adminOnly><PaymentConfigurationPage /></PortalGate></Route>
            <Route path="/access"><PortalGate adminOnly><AccessUsersPage /></PortalGate></Route>
            <Route path="/operations/bays"><PortalGate adminOnly><StationsDirectory /></PortalGate></Route>
            <Route path="/operations/sessions"><PortalGate adminOnly><TransactionsPage /></PortalGate></Route>
            <Route path="/operations/qc"><PortalGate adminOnly><SuperAdminQualityControlPage /></PortalGate></Route>
            <Route path="/operations/w-station"><PortalGate><StationPage /></PortalGate></Route>
            <Route path="/operations"><PortalGate><PartnerOperationsPage /></PortalGate></Route>
            <Route path="/customer-vehicle"><PortalGate adminOnly><CustomerVehicleManagementPage /></PortalGate></Route>
            <Route path="/finance/settlements"><PortalGate adminOnly><PartnerOperationsPage view="finance" /></PortalGate></Route>
            <Route path="/kiosks"><PortalGate><KiosksPage /></PortalGate></Route>
            <Route path="/network-report"><PortalGate><NetworkReportPage /></PortalGate></Route>
            <Route path="/network-sync"><PortalGate><NetworkSyncPage /></PortalGate></Route>
            <Route path="/config-releases"><PortalGate adminOnly><ConfigReleasesPage /></PortalGate></Route>
            <Route path="/device-monitor"><PortalGate><DeviceMonitorPage /></PortalGate></Route>
            <Route path="/vehicle-reads"><PortalGate><VehicleReadsPage /></PortalGate></Route>
            <Route path="/anpr/events"><PortalGate adminOnly><AnprEventsPage /></PortalGate></Route>
            <Route path="/wash-orders"><PortalGate><OrdersPage /></PortalGate></Route>
            <Route path="/partner-finance"><PortalGate partnerOnly><PartnerOperationsPage view="finance" /></PortalGate></Route>
            <Route path="/services-pricing"><PortalGate partnerOnly><LocationSetupPage initialTab="services" /></PortalGate></Route>
            <Route path="/partner-modules/customer-vehicle"><PortalGate partnerOnly><PartnerCustomerVehiclePage /></PortalGate></Route>
            <Route path="/partner-modules/programs-packages"><PortalGate partnerOnly><PartnerModuleStatusPage module="programsPackages" /></PortalGate></Route>
            <Route path="/partner-modules/staff"><PortalGate partnerOnly><PartnerStaffPage /></PortalGate></Route>
            <Route path="/incidents"><PortalGate><IncidentsPage /></PortalGate></Route>
            <Route path="/devices"><PortalGate><DeviceInventory /></PortalGate></Route>
            <Route path="/reports"><PortalGate><Reports /></PortalGate></Route>
            <Route path="/logs"><PortalGate><Logs /></PortalGate></Route>
            <Route path="/system-settings"><PortalGate adminOnly><SystemSettingsPage /></PortalGate></Route>
            <Route path="/customers/360"><PortalGate adminOnly><Customer360Page /></PortalGate></Route>
            <Route path="/customers"><PortalGate adminOnly><CustomersPage /></PortalGate></Route>
            <Route path="/vehicles/360"><PortalGate adminOnly><Vehicle360Page /></PortalGate></Route>
            <Route path="/vehicles"><PortalGate adminOnly><VehiclesPage /></PortalGate></Route>
            <Route path="/master-data/duplicates"><PortalGate adminOnly><MasterDataDuplicatesPage /></PortalGate></Route>
            <Route path="/packages"><PortalGate adminOnly><PackagesPage /></PortalGate></Route>
            <Route path="/configuration/bay-types"><PortalGate adminOnly><BayTypeMasterPage /></PortalGate></Route>
            <Route path="/configuration/equipment"><PortalGate adminOnly><EquipmentMasterPage /></PortalGate></Route>
            <Route path="/configuration/device-catalog"><PortalGate adminOnly><MasterCatalogPage key="devices" page="devices" /></PortalGate></Route>
            <Route path="/configuration/machine-catalog"><PortalGate adminOnly><MasterCatalogPage key="machines" page="machines" /></PortalGate></Route>
            <Route path="/configuration/workflow-qc"><PortalGate adminOnly><WorkflowQcPage /></PortalGate></Route>
            <Route path="/configuration/wash-models"><PortalGate adminOnly><WashModelListPage /></PortalGate></Route>
            <Route path="/configuration/wash-models/:view"><PortalGate adminOnly><WashModelsRoute /></PortalGate></Route>
            <Route path="/configuration/programs-packages/programs"><PortalGate adminOnly><PackagesPage key="configuration-programs" initialTab="programs" /></PortalGate></Route>
            <Route path="/configuration/programs-packages/packages"><PortalGate adminOnly><PackagesPage key="configuration-packages" initialTab="packages" /></PortalGate></Route>
            <Route path="/configuration/:category/:slug"><PortalGate adminOnly><ConfigurationModuleRoute /></PortalGate></Route>
            <Route path="/sales"><Redirect to="/sales/orders" /></Route>
            <Route path="/sales/orders"><PortalGate adminOnly><SalesPaymentsPage view="orders" /></PortalGate></Route>
            <Route path="/sales/receipts"><PortalGate adminOnly><SalesPaymentsPage view="receipts" /></PortalGate></Route>
            <Route path="/sales/refunds"><PortalGate adminOnly><SalesPaymentsPage view="refunds" /></PortalGate></Route>
            <Route path="/sales/ledger"><PortalGate adminOnly><SalesPaymentsPage view="ledger" /></PortalGate></Route>
            <Route path="/service-catalog"><PortalGate adminOnly><ServiceCatalogPage /></PortalGate></Route>
            {/* Support requests are handled as incidents (real API, scoped by permission). */}
            <Route path="/support"><Redirect to="/incidents" /></Route>
            <Route><PortalGate><NotFound /></PortalGate></Route>
          </Switch>
        </HeaderProvider>
        <Toaster />
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return <TooltipProvider><WouterRouter base={basePath}><ClerkProviderWithRoutes /></WouterRouter></TooltipProvider>;
}

export default App;
