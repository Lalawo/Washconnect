import { useEffect, type ReactNode } from "react";
import { ClerkProvider, SignIn, SignUp, useAuth, useClerk } from "@clerk/react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Link, Redirect, Route, Router as WouterRouter, Switch, useLocation } from "wouter";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import StaffShell from "@/components/layout/StaffShell";
import { StaffDevicesPage, StaffIncidentsPage, StaffInstallationPage, StaffKioskPage, StaffOperationsPage, StaffSupportPage, StaffTechnicianPage } from "@/pages/staff-portal";
import { StaffCashPage, StaffCustomersPage, StaffModuleStatusPage } from "@/pages/staff-portal/StaffModulePages";
import CustomerPortal from "@/pages/customer-portal";
import BusinessPortal from "@/pages/business-portal";
import { clerkAppearance, clerkProxyUrl, clerkPubKey, basePath, stripBase } from "@/auth/clerk";
import { getGetMeQueryKey, useGetMe } from "@workspace/api-client-react";
import { ArrowRight, Building2, CarFront, Droplets, LockKeyhole, ShieldCheck, Users, Wrench } from "lucide-react";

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
  return <div className="flex min-h-[60vh] items-center justify-center"><div className="flex items-center gap-3 rounded-xl border border-[#2a4145] bg-[#111d21] px-5 py-4 text-sm text-[#b7ceca]"><span className="h-4 w-4 animate-spin rounded-full border-2 border-[#37d6c2] border-t-transparent" />{label}</div></div>;
}

function PublicLanding() {
  const [, setLocation] = useLocation();
  const enterPortal = (role: "staff" | "customer" | "business") => {
    if (import.meta.env.DEV) sessionStorage.setItem("washconnect-dev-portal", role);
    setLocation(role === "staff" ? "/staff" : role === "customer" ? "/customer" : "/business");
  };
  return (
    <main className="min-h-[100dvh] overflow-hidden bg-[#f2f0e7] text-[#263b3d]">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-3" data-testid="link-home"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#28685b] text-[#f8f3e6]"><Droplets size={19} /></span><span className="sw-display text-base font-extrabold tracking-wide">SMART<span className="text-[#397667]">WASH</span></span></Link>
        <Link href="/washconnect/" className="rounded-lg border border-[#d8d3c5] bg-[#fffdf8] px-4 py-2.5 text-xs font-bold text-[#53645f] hover:bg-[#ece9df]" data-testid="link-washconnect">WashConnect <ArrowRight className="ml-1 inline h-3.5 w-3.5" /></Link>
      </header>
      <section className="mx-auto max-w-7xl px-5 pb-16 pt-8 sm:px-8 sm:pt-14">
        <div className="grid gap-10 lg:grid-cols-[.9fr_1.1fr] lg:items-end">
          <div><p className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#c9d5c9] bg-[#e8eee4] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.17em] text-[#38695a]"><span className="h-1.5 w-1.5 rounded-full bg-[#57947d]" /> Mạng lưới chăm sóc xe</p><h1 className="sw-display max-w-2xl text-[clamp(2.8rem,6vw,5.6rem)] font-extrabold leading-[.98] tracking-[-.065em]">Mỗi lượt rửa, một <span className="text-[#397667]">điểm đến.</span></h1><p className="mt-6 max-w-xl text-base leading-7 text-[#64736d]">Một hồ sơ khách hàng dùng chung tại mọi địa điểm. Công cụ rõ ràng cho đội ngũ quản lý xe doanh nghiệp.</p></div>
          <div className="relative overflow-hidden rounded-[1.8rem] bg-[#244e48] p-6 text-[#f8f4e9] sm:p-8"><div className="absolute -right-10 -top-20 h-72 w-72 rounded-full border border-white/10" /><div className="absolute -right-2 -top-12 h-56 w-56 rounded-full border border-white/10" /><p className="relative text-[10px] font-bold uppercase tracking-[.18em] text-[#b8d5c7]">Chọn không gian làm việc</p><div className="relative mt-5 grid gap-3 sm:grid-cols-3">
            {[
              { role: "customer" as const, title: "Khách hàng", text: "Xe, lượt rửa và quyền lợi", icon: CarFront },
              { role: "business" as const, title: "Doanh nghiệp", text: "Nhân sự, đội xe, báo cáo", icon: Building2 },
              { role: "staff" as const, title: "Nhân viên", text: "Vận hành điểm rửa", icon: Wrench },
            ].map(({ role, title, text, icon: Icon }) => <button key={role} type="button" onClick={() => import.meta.env.DEV ? enterPortal(role) : setLocation(`/sign-in?redirect_url=${encodeURIComponent(role === "staff" ? "/staff" : role === "customer" ? "/customer" : "/business")}`)} className="group rounded-2xl border border-white/15 bg-white/[.07] p-4 text-left transition hover:-translate-y-0.5 hover:bg-white/[.13] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#cce2ce]" data-testid={`button-enter-${role}-portal`}><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#d2e2d2] text-[#28685b]"><Icon size={19} /></span><span className="mt-4 block text-sm font-bold">{title}<ArrowRight className="ml-1 inline h-3.5 w-3.5 opacity-0 transition group-hover:opacity-100" /></span><span className="mt-1 block text-[11px] text-[#c8d9d0]">{text}</span></button>)}
          </div><div className="relative mt-5 flex items-center gap-2 border-t border-white/15 pt-4 text-[11px] text-[#c5d8ce]">{import.meta.env.DEV ? <><ShieldCheck size={14} /> Môi trường phát triển · vào cổng trực tiếp, không cần tài khoản.</> : <><LockKeyhole size={14} /> Đăng nhập an toàn để tiếp tục vào cổng khách hàng hoặc doanh nghiệp.</>}</div>{!import.meta.env.DEV && <div className="relative mt-4 flex gap-3"><Link href="/sign-in" className="rounded-lg bg-[#d6e5d6] px-4 py-2 text-xs font-bold text-[#244e48]" data-testid="link-sign-in">Đăng nhập</Link><Link href="/sign-up" className="rounded-lg border border-white/25 px-4 py-2 text-xs font-bold text-[#f8f4e9]" data-testid="link-sign-up">Tạo tài khoản</Link></div>}</div>
        </div>
        <div className="mt-10 grid gap-4 border-t border-[#d9d5c8] pt-6 sm:grid-cols-3"><div className="flex gap-3"><span className="text-[#397667]"><CircleUserIcon /></span><div><p className="text-sm font-bold">Hồ sơ theo bạn mọi nơi</p><p className="mt-1 text-xs leading-5 text-[#76817b]">Thông tin khách hàng nhất quán tại mọi địa điểm trong mạng lưới.</p></div></div><div className="flex gap-3"><Users size={18} className="shrink-0 text-[#397667]" /><div><p className="text-sm font-bold">Quản lý đội xe chung</p><p className="mt-1 text-xs leading-5 text-[#76817b]">Doanh nghiệp kết nối nhân viên, phương tiện và quyền lợi rửa xe.</p></div></div><div className="flex gap-3"><ShieldCheck size={18} className="shrink-0 text-[#397667]" /><div><p className="text-sm font-bold">Phân quyền rõ ràng</p><p className="mt-1 text-xs leading-5 text-[#76817b]">Mỗi cổng chỉ hiển thị dữ liệu mà tài khoản được phép truy cập.</p></div></div></div>
      </section>
      <footer className="border-t border-[#d9d5c8] px-5 py-5 text-center text-[11px] text-[#78837d]">SmartWash · Một mạng lưới chăm sóc xe kết nối</footer>
    </main>
  );
}

function CircleUserIcon() { return <Users size={18} />; }

function HomeRedirect() {
  return <PublicLanding />;
}

function AuthPage({ signUp = false }: { signUp?: boolean }) {
  return <main className="flex min-h-screen items-center justify-center bg-[#0c1820] px-4 py-10"><div className="w-full max-w-xl"><Link href="/" className="mb-6 flex items-center justify-center gap-2 text-sm font-black tracking-wider text-[#edf7f5]">SMART<span className="text-[#55ddc7]">WASH</span></Link>{signUp ? <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /> : <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />}</div></main>;
}

function PortalAccessNotice({ title, description }: { title: string; description: string }) {
  return <main className="flex min-h-screen items-center justify-center bg-[#0d1418] p-5"><section className="max-w-xl rounded-2xl border border-[#2b4549] bg-[#111d21] p-7 text-center sm:p-9"><ShieldCheck className="mx-auto h-9 w-9 text-[#55ddc7]" /><p className="mt-5 text-[10px] font-bold uppercase tracking-[.18em] text-[#77c9bc]">SmartWash / Cổng nhân viên</p><h1 className="mt-2 text-2xl font-semibold text-[#edf7f5]">{title}</h1><p className="mt-3 text-sm leading-6 text-[#9cb4b0]">{description}</p><Link href="/sign-in" className="mt-5 inline-flex rounded-lg border border-[#365255] px-4 py-2.5 text-sm font-semibold text-[#cae0dc] hover:bg-white/5">Đăng nhập tài khoản khác</Link></section></main>;
}

function StaffGate({ children, permission }: { children: ReactNode; permission?: string }) {
  const { isLoaded, isSignedIn } = useAuth();
  const hasDevelopmentAccess =
    import.meta.env.DEV && sessionStorage.getItem("washconnect-dev-portal") === "staff";
  const canLoadPortal = Boolean(isSignedIn || hasDevelopmentAccess);
  const access = useGetMe({ query: { queryKey: getGetMeQueryKey(), enabled: isLoaded && canLoadPortal, retry: false } });
  if (!isLoaded || (canLoadPortal && access.isLoading)) return <LoadingPage />;
  if (!canLoadPortal) return <Redirect to="/" />;
  if (access.isError) return <main className="flex min-h-screen items-center justify-center bg-[#0d1418] p-5"><section className="max-w-xl rounded-xl border border-[#693f39] bg-[#211817] p-6"><h1 className="font-semibold text-[#ffe1d9]">Không thể kiểm tra quyền truy cập</h1><p className="mt-2 text-sm text-[#c8a49c]">{access.error instanceof Error ? access.error.message : "Vui lòng thử lại."}</p><button type="button" onClick={() => void access.refetch()} className="mt-4 rounded-lg bg-[#37d6c2] px-4 py-2 text-sm font-semibold text-[#0c1820]">Thử lại</button></section></main>;
  if (!access.data || access.data.status !== "active" || access.data.roles.length === 0) {
    return <PortalAccessNotice title="Chưa được cấp vai trò nhân viên" description="Tài khoản đã đăng nhập nhưng chưa được quản lý gán vai trò và phạm vi chi nhánh. Hãy liên hệ quản trị viên WashConnect để hoàn tất thiết lập." />;
  }
  const isStaff = access.data.roles.some((role) => role.portalType === "staff");
  if (!isStaff) {
    return <PortalAccessNotice title="Tài khoản thuộc cổng quản trị" description="Vai trò hiện tại không phải nhân viên tại cơ sở. Hãy dùng WashConnect để quản lý đối tác và phân quyền." />;
  }
  if (permission && !access.data.permissions.includes(permission)) {
    return <main className="flex min-h-screen items-center justify-center bg-[#0d1418] p-5"><section className="max-w-xl rounded-2xl border border-[#2b4549] bg-[#111d21] p-7 text-center"><ShieldCheck className="mx-auto h-8 w-8 text-[#55ddc7]" /><h1 className="mt-4 text-xl font-semibold text-[#edf7f5]">Chưa được cấp quyền cho chức năng này</h1><p className="mt-2 text-sm leading-6 text-[#9cb4b0]">Liên hệ quản lý để kiểm tra quyền truy cập và phạm vi điểm làm việc.</p><Link href="/staff" className="mt-5 inline-flex rounded-lg bg-[#37d6c2] px-4 py-2.5 text-sm font-semibold text-[#0c1820]" data-testid="link-staff-permission-home">Về tổng quan</Link></section></main>;
  }
  return <StaffShell auth={access.data}>{children}</StaffShell>;
}

function CustomerGate({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  const allowedDev = import.meta.env.DEV && sessionStorage.getItem("washconnect-dev-portal") === "customer";
  if (!isLoaded) return <LoadingPage />;
  if (!isSignedIn && !allowedDev) return <Redirect to={`/sign-in?redirect_url=${encodeURIComponent(window.location.pathname)}`} />;
  return <>{children}</>;
}

function BusinessGate({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  const allowedDev = import.meta.env.DEV && sessionStorage.getItem("washconnect-dev-portal") === "business";
  if (!isLoaded) return <LoadingPage />;
  if (!isSignedIn && !allowedDev) return <Redirect to={`/sign-in?redirect_url=${encodeURIComponent(window.location.pathname)}`} />;
  return <>{children}</>;
}

function AdminRedirect() {
  return <PortalAccessNotice title="Cổng quản trị mạng lưới" description="Quản lý tổ chức, đối tác và phạm vi truy cập được thực hiện trong WashConnect." />;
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
        signIn: { start: { title: "Chào mừng trở lại", subtitle: "Đăng nhập vào SmartWash" } },
        signUp: { start: { title: "Tạo tài khoản SmartWash", subtitle: "Một hồ sơ cho trải nghiệm rửa xe của bạn" } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryCacheInvalidator />
        <Switch>
          <Route path="/" component={HomeRedirect} />
          <Route path="/sign-in/*?" component={() => <AuthPage />} />
          <Route path="/sign-up/*?" component={() => <AuthPage signUp />} />
          <Route path="/customer"><CustomerGate><CustomerPortal /></CustomerGate></Route>
          <Route path="/customer/vehicles"><CustomerGate><CustomerPortal page="vehicles" /></CustomerGate></Route>
          <Route path="/customer/businesses"><CustomerGate><CustomerPortal page="businesses" /></CustomerGate></Route>
          <Route path="/business/:businessId">{(params) => <BusinessGate><BusinessPortal businessId={params.businessId} /></BusinessGate>}</Route>
          <Route path="/business"><BusinessGate><BusinessPortal /></BusinessGate></Route>
          <Route path="/staff"><StaffGate permission="operations.read"><StaffOperationsPage view="dashboard" /></StaffGate></Route>
          <Route path="/staff/check-in"><StaffGate permission="operations.write"><StaffOperationsPage view="check-in" /></StaffGate></Route>
          <Route path="/staff/orders"><StaffGate permission="operations.read"><StaffOperationsPage view="orders" /></StaffGate></Route>
          <Route path="/staff/queue"><StaffGate permission="operations.read"><StaffOperationsPage view="queue" /></StaffGate></Route>
          <Route path="/staff/kiosk"><StaffGate permission="operations.read"><StaffKioskPage /></StaffGate></Route>
          <Route path="/staff/operations"><StaffGate permission="operations.read"><StaffTechnicianPage view="operations" /></StaffGate></Route>
          <Route path="/staff/technician"><StaffGate permission="operations.read"><StaffTechnicianPage view="operations" /></StaffGate></Route>
          <Route path="/staff/devices"><StaffGate permission="devices.read"><StaffDevicesPage /></StaffGate></Route>
          <Route path="/staff/installation"><StaffGate permission="devices.read"><StaffInstallationPage /></StaffGate></Route>
          <Route path="/staff/quality-control"><StaffGate permission="operations.read"><StaffOperationsPage view="quality" /></StaffGate></Route>
          <Route path="/staff/handover"><StaffGate permission="operations.read"><StaffOperationsPage view="handover" /></StaffGate></Route>
          <Route path="/staff/customers"><StaffGate permission="customers.read"><StaffCustomersPage /></StaffGate></Route>
          <Route path="/staff/cash"><StaffGate permission="operations.read"><StaffCashPage /></StaffGate></Route>
          <Route path="/staff/reports"><StaffGate permission="reports.read"><StaffModuleStatusPage module="reports" /></StaffGate></Route>
          <Route path="/staff/settings"><StaffGate permission="branches.read"><StaffModuleStatusPage module="settings" /></StaffGate></Route>
          <Route path="/staff/support"><StaffGate permission="customers.read"><StaffSupportPage /></StaffGate></Route>
          <Route path="/staff/incidents"><StaffGate permission="incidents.read"><StaffIncidentsPage /></StaffGate></Route>
          <Route path="/admin/*?" component={AdminRedirect} />
          <Route><main className="mx-auto max-w-3xl px-5 py-20"><p className="text-xs font-bold uppercase tracking-[.18em] text-[#69827a]">404 / SmartWash</p><h1 className="sw-display mt-3 text-4xl font-bold">Không tìm thấy trang</h1><p className="mt-3 text-sm text-[#697772]">Địa chỉ cổng này hiện không khả dụng.</p><Link href="/" className="mt-5 inline-flex rounded-xl bg-[#28685b] px-4 py-2.5 text-sm font-bold text-[#fffdf8]" data-testid="link-not-found-home">Về trang chọn cổng</Link></main></Route>
        </Switch>
        <Toaster />
      </QueryClientProvider>
    </ClerkProvider>
  );
}

function App() {
  return <TooltipProvider><WouterRouter base={basePath}><ClerkProviderWithRoutes /></WouterRouter></TooltipProvider>;
}

export default App;
