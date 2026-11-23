import { Link, useLocation } from "wouter";
import { useClerk } from "@clerk/react";
import { Activity, CircleHelp, Cpu, Droplets, LogOut, TriangleAlert, Wrench } from "lucide-react";
import type { PortalAuthContext } from "@workspace/api-client-react";
import { basePath } from "@/auth/clerk";

const navigation = [
  { href: "/staff", label: "Điều phối xe", icon: Activity },
  { href: "/staff/technician", label: "Khu kỹ thuật", icon: Wrench },
  { href: "/staff/devices", label: "Thiết bị", icon: Cpu, permission: "devices.read" },
  { href: "/staff/support", label: "Công cụ hỗ trợ", icon: CircleHelp },
  { href: "/staff/incidents", label: "Sự cố", icon: TriangleAlert, permission: "incidents.read" },
];

export default function StaffShell({
  auth,
  children,
}: {
  auth: PortalAuthContext;
  children: React.ReactNode;
}) {
  const [location] = useLocation();
  const { signOut } = useClerk();
  const visibleNavigation = navigation.filter((item) => !item.permission || auth.permissions.includes(item.permission));
  const isDevelopmentAccess =
    import.meta.env.DEV && sessionStorage.getItem("washconnect-dev-portal") === "staff";
  const exitPortal = () => {
    if (isDevelopmentAccess) {
      sessionStorage.removeItem("washconnect-dev-portal");
      window.location.assign("/washconnect/");
      return;
    }
    void signOut({ redirectUrl: basePath || "/" });
  };
  return (
    <div className="min-h-[100dvh] bg-[#0d1418] text-[#eaf4f1]">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[232px] flex-col border-r border-[#26383b] bg-[#111c20] md:flex">
        <Link href="/staff" className="flex h-[72px] items-center gap-3 border-b border-[#26383b] px-5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#183c3c] text-[#55ddc7]"><Droplets size={19} /></span><span><span className="block text-[9px] font-bold uppercase tracking-[.2em] text-[#8ba9a4]">Vận hành tại trạm</span><span className="block text-base font-black tracking-wide">SMART<span className="text-[#55ddc7]">WASH</span></span></span></Link>
        <p className="px-5 pb-2 pt-5 text-[9px] font-bold uppercase tracking-[.18em] text-[#718a86]">Cổng nhân viên</p>
          <nav className="space-y-1 px-3" aria-label="Điều hướng nhân viên">{visibleNavigation.map(({ href, label, icon: Icon }) => { const active = location === href || (href !== "/staff" && location.startsWith(`${href}/`)); return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${active ? "bg-[#1b393b] text-[#78e4d1] shadow-[inset_2px_0_0_#55ddc7]" : "text-[#9fb5b1] hover:bg-white/5 hover:text-white"}`} data-testid={`staff-nav-${href.slice(1).replace("/", "-")}`}><Icon size={16} />{label}</Link>; })}</nav>
        <div className="mt-auto border-t border-[#26383b] p-4">
          <div className="mb-3 flex min-w-0 items-center gap-3 rounded-lg bg-white/[.04] p-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1b393b] text-[#78e4d1]"><Wrench size={16} /></span><span className="min-w-0"><span className="block truncate text-xs font-semibold">{auth.name}</span><span className="block truncate text-[10px] text-[#8ba09c]">{auth.email}</span></span></div>
          <button type="button" onClick={exitPortal} className="inline-flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[#9fb5b1] hover:bg-white/5 hover:text-white" data-testid={isDevelopmentAccess ? "button-change-portal" : "button-sign-out"}>{isDevelopmentAccess ? <Droplets size={14} /> : <LogOut size={14} />}{isDevelopmentAccess ? "Chọn cổng khác" : "Đăng xuất"}</button>
        </div>
      </aside>
      <div className="md:pl-[232px]">
        {isDevelopmentAccess && <div className="flex items-center justify-between gap-3 border-b border-[#345052] bg-[#17292e] px-4 py-2 text-[11px] text-[#acd5ce] md:px-6"><span><strong>Chế độ phát triển.</strong> Quyền thử nghiệm chỉ dùng trong môi trường này.</span><button type="button" onClick={exitPortal} className="shrink-0 font-semibold text-[#78e4d1] hover:text-white">Chọn portal khác</button></div>}
          <div className="sticky top-0 z-20 border-b border-[#26383b] bg-[#111c20]/95 px-3 py-2 backdrop-blur md:hidden"><nav className="flex gap-2 overflow-x-auto" aria-label="Điều hướng nhân viên trên điện thoại">{visibleNavigation.map(({ href, label, icon: Icon }) => { const active = location === href || (href !== "/staff" && location.startsWith(`${href}/`)); return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${active ? "bg-[#1b393b] text-[#78e4d1]" : "text-[#9fb5b1]"}`} data-testid={`staff-mobile-nav-${href.slice(1).replace("/", "-")}`}><Icon size={14} />{label}</Link>; })}</nav></div>
        <main className="min-h-screen">{children}</main>
      </div>
    </div>
  );
}
