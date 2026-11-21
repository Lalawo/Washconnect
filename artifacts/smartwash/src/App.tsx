import { useEffect, type ReactNode } from "react";
import { ClerkProvider, SignIn, SignUp, useAuth, useClerk } from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Link, Redirect, Route, Router as WouterRouter, Switch, useLocation } from "wouter";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import StaffShell from "@/components/layout/StaffShell";
import { StaffOperationsPage, StaffSupportPage, StaffTechnicianPage } from "@/pages/staff-portal";
import { clerkAppearance, clerkProxyUrl, basePath, stripBase } from "@/auth/clerk";
import { getGetMeQueryKey, useGetMe } from "@workspace/api-client-react";
import { ArrowRight, Droplets, LockKeyhole, ShieldCheck } from "lucide-react";

const queryClient = new QueryClient();
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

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
  const openPortalSelector = () => window.location.assign("/washconnect/");
  const enterDevelopmentPortal = () => {
    sessionStorage.setItem("washconnect-dev-portal", "staff");
    setLocation("/staff");
  };
  return (
    <main className="min-h-screen overflow-hidden bg-[#0c1820] text-[#edf7f5]">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#183c3c] text-[#55ddc7]"><Droplets size={20} /></span><span className="text-base font-black tracking-wider">SMART<span className="text-[#55ddc7]">WASH</span></span></Link>
        {import.meta.env.DEV ? (
          <button type="button" onClick={openPortalSelector} className="rounded-lg bg-[#55ddc7] px-4 py-2.5 text-sm font-bold text-[#0c1820] hover:bg-[#79e7d8]" data-testid="button-enter-dev-portal">Chọn portal <ArrowRight className="ml-1 inline h-4 w-4" /></button>
        ) : (
          <div className="flex items-center gap-2"><Link href="/sign-in" className="rounded-lg px-4 py-2.5 text-sm font-semibold text-[#bdd0cd] hover:bg-white/5">Đăng nhập</Link><Link href="/sign-up" className="rounded-lg bg-[#55ddc7] px-4 py-2.5 text-sm font-bold text-[#0c1820] hover:bg-[#79e7d8]">Truy cập cổng nhân viên <ArrowRight className="ml-1 inline h-4 w-4" /></Link></div>
        )}
      </header>
      <section className="mx-auto grid max-w-7xl gap-12 px-5 pb-20 pt-14 sm:px-8 lg:grid-cols-[1.2fr_.8fr] lg:items-center lg:pb-28 lg:pt-24">
        <div className="relative"><div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#2b4b4d] bg-[#12272d] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.16em] text-[#92d9cd]"><span className="h-1.5 w-1.5 rounded-full bg-[#55ddc7]" /> Vận hành tại điểm rửa</div><h1 className="max-w-3xl text-[clamp(2.8rem,6vw,5.2rem)] font-semibold leading-[.98] tracking-[-.06em]">Mỗi lượt xe, một quy trình <span className="text-[#55ddc7]">rõ ràng.</span></h1><p className="mt-6 max-w-xl text-base leading-7 text-[#a8bfbc] sm:text-lg">SmartWash hỗ trợ nhân viên tiếp nhận xe, xác nhận dịch vụ và theo dõi từng bước rửa trong phạm vi chi nhánh được cấp quyền.</p><div className="mt-8 flex flex-wrap gap-3">{import.meta.env.DEV ? <button type="button" onClick={enterDevelopmentPortal} className="rounded-lg bg-[#55ddc7] px-5 py-3 text-sm font-bold text-[#0c1820] hover:bg-[#79e7d8]" data-testid="button-enter-dev-portal-hero">Vào cổng nhân viên <ArrowRight className="ml-2 inline h-4 w-4" /></button> : <Link href="/sign-in" className="rounded-lg bg-[#55ddc7] px-5 py-3 text-sm font-bold text-[#0c1820] hover:bg-[#79e7d8]">Đăng nhập nhân viên <ArrowRight className="ml-2 inline h-4 w-4" /></Link>}<span className="inline-flex items-center gap-2 rounded-lg border border-[#345052] px-4 py-3 text-xs font-semibold text-[#adc2bd]">{import.meta.env.DEV ? <><ShieldCheck size={14} /> Chế độ phát triển · không cần đăng nhập</> : <><LockKeyhole size={14} /> Quyền truy cập theo chi nhánh</>}</span></div></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <FeatureCard icon={<Droplets />} title="Tiếp nhận" text="Ghi nhận xe đến và tạo lượt vận hành bằng dữ liệu hệ thống." />
          <FeatureCard icon={<ShieldCheck />} title="Phân luồng" text="Chỉ xem điểm rửa được quản lý cấp quyền cho tài khoản." />
          <div className="rounded-2xl border border-[#2b4549] bg-[#111f24] p-5 sm:col-span-2"><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#78cfc2]">Tình trạng tích hợp</p><p className="mt-3 text-lg font-semibold leading-7">Camera, thanh toán và điều khiển máy chưa được xác nhận đang kết nối.</p><p className="mt-2 text-xs leading-5 text-[#9cb4b0]">Giao diện không hiển thị số liệu mẫu cho các chức năng này. Nhân viên chỉ thao tác trên API vận hành hiện có.</p></div>
        </div>
      </section>
      <footer className="border-t border-[#263b40] px-5 py-5 text-center text-[11px] text-[#7d9995]">SmartWash · Công cụ vận hành dành cho nhân viên</footer>
    </main>
  );
}

function FeatureCard({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return <div className="rounded-2xl border border-[#2b4549] bg-[#111f24] p-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#173b3c] text-[#55ddc7]">{icon}</span><h2 className="mt-4 text-base font-semibold">{title}</h2><p className="mt-2 text-xs leading-5 text-[#9cb4b0]">{text}</p></div>;
}

function HomeRedirect() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <LoadingPage />;
  const hasDevelopmentAccess =
    import.meta.env.DEV && sessionStorage.getItem("washconnect-dev-portal") === "staff";
  return isSignedIn || hasDevelopmentAccess ? <Redirect to="/staff" /> : <PublicLanding />;
}

function AuthPage({ signUp = false }: { signUp?: boolean }) {
  return <main className="flex min-h-screen items-center justify-center bg-[#0c1820] px-4 py-10"><div className="w-full max-w-xl"><Link href="/" className="mb-6 flex items-center justify-center gap-2 text-sm font-black tracking-wider text-[#edf7f5]">SMART<span className="text-[#55ddc7]">WASH</span></Link>{signUp ? <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /> : <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} />}</div></main>;
}

function PortalAccessNotice({ title, description }: { title: string; description: string }) {
  return <main className="flex min-h-screen items-center justify-center bg-[#0d1418] p-5"><section className="max-w-xl rounded-2xl border border-[#2b4549] bg-[#111d21] p-7 text-center sm:p-9"><ShieldCheck className="mx-auto h-9 w-9 text-[#55ddc7]" /><p className="mt-5 text-[10px] font-bold uppercase tracking-[.18em] text-[#77c9bc]">SmartWash / Staff portal</p><h1 className="mt-2 text-2xl font-semibold text-[#edf7f5]">{title}</h1><p className="mt-3 text-sm leading-6 text-[#9cb4b0]">{description}</p><Link href="/sign-in" className="mt-5 inline-flex rounded-lg border border-[#365255] px-4 py-2.5 text-sm font-semibold text-[#cae0dc] hover:bg-white/5">Đăng nhập tài khoản khác</Link></section></main>;
}

function StaffGate({ children }: { children: ReactNode }) {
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
  return <StaffShell auth={access.data}>{children}</StaffShell>;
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
        signIn: { start: { title: "Chào mừng trở lại", subtitle: "Đăng nhập vào công cụ SmartWash" } },
        signUp: { start: { title: "Tạo tài khoản nhân viên", subtitle: "Bắt đầu sử dụng SmartWash" } },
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
          <Route path="/staff"><StaffGate><StaffOperationsPage /></StaffGate></Route>
          <Route path="/staff/technician"><StaffGate><StaffTechnicianPage /></StaffGate></Route>
          <Route path="/staff/support"><StaffGate><StaffSupportPage /></StaffGate></Route>
          <Route path="/admin/*?" component={AdminRedirect} />
          <Route><StaffGate><main className="mx-auto max-w-3xl p-8"><h1 className="text-xl font-semibold">Trang này chưa được chuyển vào cổng nhân viên</h1><p className="mt-2 text-sm text-[#9cb4b0]">Các màn hình khách hàng cũ vẫn được giữ trong mã nguồn; cổng nhân viên hiện chỉ mở các luồng vận hành có API và phạm vi truy cập an toàn.</p></main></StaffGate></Route>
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
