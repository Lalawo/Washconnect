import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { 
  LayoutDashboard, 
  MapPin, 
  Car, 
  Users, 
  CreditCard, 
  FileText, 
  Settings, 
  ShieldAlert, 
  Menu,
  Droplets,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  UserSquare2,
  Calendar,
  Bell,
  Truck,
  ClipboardList,
  ScanLine,
  LogOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useHeader } from "@/contexts/HeaderContext";
import { useGetMe, useLogout } from "@workspace/api-client-react";

interface AppLayoutProps {
  children: React.ReactNode;
}

const navItems = [
  { name: "Tổng quan", path: "/dashboard", icon: LayoutDashboard },
  { name: "Trung tâm vận hành", path: "/operations", icon: ClipboardList },
  { name: "Nhận diện phương tiện", path: "/recognition", icon: ScanLine },
  {
    name: "Trạm & Thiết bị",
    icon: MapPin,
    subItems: [
      { name: "Trạm rửa", path: "/stations" },
      { name: "Thiết bị", path: "/devices" },
      { name: "Giao dịch", path: "/transactions" },
    ],
  },
  {
    name: "Rửa xe tự phục vụ",
    icon: Car,
    subItems: [
      { name: "Trạm rửa", path: "/self-service" },
      { name: "Thiết bị", path: "/self-service/devices" },
      { name: "Giao dịch", path: "/self-service/transactions" },
    ],
  },
  {
    name: "Buồng rửa tự động",
    icon: Truck,
    subItems: [
      { name: "Buồng rửa", path: "/auto-wash" },
      { name: "Chương trình rửa", path: "/auto-wash/programs" },
      { name: "Giao dịch", path: "/auto-wash/transactions" },
    ],
  },
  { name: "Khách hàng", path: "/customers", icon: Users },
  { name: "Thẻ thành viên", path: "/membership", icon: CreditCard },
  { name: "Nhân viên", path: "/staff", icon: UserSquare2 },
  {
    name: "Báo cáo",
    icon: FileText,
    subItems: [
      { name: "Doanh thu", path: "/reports" },
      { name: "Lịch sử", path: "/reports/history" },
    ],
  },
  {
    name: "Cài đặt",
    icon: Settings,
    subItems: [
      { name: "Cấu hình khu vực trạm", path: "/stations" },
      { name: "Cấu hình thiết bị", path: "/settings/devices" },
      { name: "Cấu hình dịch vụ", path: "/settings/services" },
      { name: "Cài đặt hệ thống", path: "/settings" },
      { name: "Cấu hình trang web", path: "/settings/web" },
    ],
  },
  { name: "Nhật ký hệ thống", path: "/logs", icon: FileText },
  { name: "Hỗ trợ", path: "/support", icon: ShieldAlert },
];

export function AppLayout({ children }: AppLayoutProps) {
  const [location, setLocation] = useLocation();
  const currentUser = useGetMe();
  const logout = useLogout();
  const queryClient = useQueryClient();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { title, breadcrumb } = useHeader();
  const userName = currentUser.data?.name ?? "Tài khoản";
  const userRole = currentUser.data?.role;
  const roleLabel = userRole === "admin" ? "Quản trị viên" : userRole === "supervisor" ? "Quản lý" : "Nhân viên";
  const initials = userName.trim().split(/\s+/).slice(-2).map((part) => part[0]).join("").toUpperCase();

  const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>({
    "Trạm & Thiết bị": true,
    "Rửa xe tự phục vụ": false,
    "Buồng rửa tự động": false,
    "Báo cáo": false,
    "Cài đặt": location.startsWith("/settings") || location.startsWith("/stations"),
  });

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location]);

  useEffect(() => {
    const activeGroups: Record<string, string[]> = {
      "Trạm & Thiết bị": ["/stations", "/devices", "/transactions"],
      "Rửa xe tự phục vụ": ["/self-service", "/self-service/devices", "/self-service/transactions"],
      "Buồng rửa tự động": ["/auto-wash", "/auto-wash/programs", "/auto-wash/transactions"],
      "Báo cáo": ["/reports", "/reports/history"],
      "Cài đặt": ["/settings", "/settings/devices", "/settings/services", "/settings/web"],
    };
    setExpandedMenus((current) => {
      const next = { ...current };
      for (const [name, paths] of Object.entries(activeGroups)) {
        if (paths.includes(location)) next[name] = true;
      }
      return next;
    });
  }, [location]);

  const toggleMenu = (name: string) => {
    if (!isCollapsed) {
      setExpandedMenus((prev) => ({ ...prev, [name]: !prev[name] }));
    }
  };

  const isActive = (path: string) => location === path;
  const isSubActive = (subItems: { path: string }[]) =>
    subItems.some((s) => location === s.path);

  const sidebarWidth = isCollapsed ? "w-[64px]" : "w-[220px]";

  return (
    <div className="flex h-screen w-full overflow-hidden" style={{ backgroundColor: "hsl(214,32%,95%)" }}>
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div
        className={`
          fixed lg:static inset-y-0 left-0 z-50 flex flex-col shrink-0
          transition-all duration-300 ease-in-out
          ${sidebarWidth}
          ${isMobileMenuOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
        `}
        style={{ backgroundColor: "hsl(222,47%,11%)", color: "hsl(210,40%,98%)" }}
      >
        {/* Logo */}
        <div
          className="h-16 flex items-center px-4 shrink-0"
          style={{ borderBottom: "1px solid hsl(217,33%,17%)" }}
        >
          <div className="flex items-center gap-3 w-full min-w-0">
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
              style={{ background: "linear-gradient(135deg, hsl(221,83%,53%), hsl(221,83%,40%))" }}
            >
              <Droplets className="h-4 w-4 text-white" />
            </div>
            {!isCollapsed && (
              <div className="flex flex-col leading-tight min-w-0">
                <span className="text-white font-bold text-[11px]">NỀN TẢNG</span>
                <span className="text-white font-bold text-[11px]">ĐÁM MÂY</span>
              </div>
            )}
          </div>
        </div>

        {/* Navigation */}
        <ScrollArea className="flex-1 py-3">
          <nav className="px-2 space-y-0.5">
            {navItems.map((item, idx) => {
              if ("path" in item && item.path) {
                const active = isActive(item.path);
                return (
                  <div key={idx}>
                    <Link href={item.path}>
                      <div
                        className={`flex items-center gap-3 px-3 py-2 rounded-md text-[13px] font-medium cursor-pointer transition-colors
                          ${isCollapsed ? "justify-center" : ""}
                          ${active
                            ? "text-white"
                            : "hover:text-white"
                          }`}
                        style={active
                          ? { backgroundColor: "hsl(221,83%,53%)" }
                          : { color: "hsl(210,40%,75%)" }
                        }
                        data-testid={`nav-${item.name}`}
                      >
                        <item.icon className="shrink-0 h-4 w-4" />
                        {!isCollapsed && <span>{item.name}</span>}
                      </div>
                    </Link>
                  </div>
                );
              }

              const expanded = expandedMenus[item.name] && !isCollapsed;
              const groupActive = "subItems" in item && item.subItems ? isSubActive(item.subItems) : false;

              return (
                <div key={idx}>
                  <div
                    className={`flex items-center justify-between px-3 py-2 rounded-md text-[13px] font-medium cursor-pointer transition-colors
                      ${isCollapsed ? "justify-center" : ""}
                    `}
                    style={{ color: groupActive ? "hsl(210,40%,95%)" : "hsl(210,40%,75%)" }}
                    onClick={() => toggleMenu(item.name)}
                    data-testid={`nav-group-${item.name}`}
                  >
                    <div className="flex items-center gap-3">
                      <item.icon className="shrink-0 h-4 w-4" />
                      {!isCollapsed && <span>{item.name}</span>}
                    </div>
                    {!isCollapsed && (
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform shrink-0 ${expanded ? "rotate-180" : ""}`}
                      />
                    )}
                  </div>

                  {expanded && "subItems" in item && item.subItems && (
                    <div className="mt-0.5 space-y-0.5">
                      {item.subItems.map((subItem, subIdx) => {
                        const subActive = isActive(subItem.path);
                        return (
                          <Link key={subIdx} href={subItem.path}>
                            <div
                              className={`pl-10 pr-3 py-1.5 rounded-md text-[12px] font-medium cursor-pointer transition-colors`}
                              style={subActive
                                ? { color: "hsl(221,83%,70%)", backgroundColor: "hsl(217,33%,17%)" }
                                : { color: "hsl(210,40%,60%)" }
                              }
                              data-testid={`nav-sub-${subItem.name}`}
                            >
                              {subItem.name}
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </ScrollArea>

        {/* Collapse toggle */}
        <div className="p-3 shrink-0" style={{ borderTop: "1px solid hsl(217,33%,17%)" }}>
          <button
            className="w-full flex items-center justify-center gap-2 py-2 rounded-md text-[13px] transition-colors"
            style={{ color: "hsl(210,40%,60%)" }}
            onClick={() => setIsCollapsed(!isCollapsed)}
            data-testid="sidebar-collapse-btn"
          >
            {isCollapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" />
                <span>Thu gọn</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden" style={{ backgroundColor: "hsl(214,32%,95%)" }}>
        {/* Header */}
        <header
          className="h-14 flex items-center justify-between px-4 shrink-0"
          style={{ backgroundColor: "#ffffff", borderBottom: "1px solid hsl(214,32%,90%)" }}
        >
          <div className="flex items-center gap-3">
            <button
              className="lg:hidden p-2 rounded-md"
              onClick={() => setIsMobileMenuOpen(true)}
            >
              <Menu className="h-5 w-5" style={{ color: "hsl(215,16%,47%)" }} />
            </button>
            <span className="font-semibold text-[15px]" style={{ color: "hsl(15,23%,12%)" }}>
              {breadcrumb || title || "WashConnect"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              className="hidden sm:flex items-center gap-2 px-3 h-9 rounded-md border text-[13px]"
              style={{ borderColor: "hsl(214,32%,88%)", color: "hsl(215,16%,47%)" }}
              data-testid="header-date-picker"
            >
              <Calendar className="h-4 w-4" />
              01/05/2024 · 31/05/2024
            </button>

            <div className="relative">
              <button
                className="flex items-center justify-center h-9 w-9 rounded-md border"
                style={{ borderColor: "hsl(214,32%,88%)" }}
                data-testid="header-notifications"
              >
                <Bell className="h-4 w-4" style={{ color: "hsl(215,16%,47%)" }} />
              </button>
              <span
                className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold text-white"
                style={{ backgroundColor: "hsl(0,84%,60%)" }}
              >
                5
              </span>
            </div>

            <div
              className="flex items-center gap-2 pl-3 cursor-pointer"
              style={{ borderLeft: "1px solid hsl(214,32%,88%)" }}
              data-testid="header-user-menu"
            >
              <Avatar className="h-8 w-8">
                <AvatarFallback
                  className="text-xs font-bold text-white"
                  style={{ backgroundColor: "hsl(221,83%,53%)" }}
                >
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="hidden md:flex flex-col">
                <span className="text-[13px] font-semibold leading-tight" style={{ color: "hsl(15,23%,12%)" }}>
                  {userName}
                </span>
                <span className="text-[11px] leading-tight" style={{ color: "hsl(215,16%,47%)" }}>
                  {roleLabel}
                </span>
              </div>
              <ChevronDown className="h-4 w-4 hidden sm:block" style={{ color: "hsl(215,16%,47%)" }} />
            </div>
            <button
              type="button"
              className="flex h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium transition hover:bg-slate-50 disabled:opacity-50"
              style={{ borderColor: "hsl(214,32%,88%)", color: "hsl(215,16%,35%)" }}
              aria-label="Đăng xuất"
              title="Đăng xuất"
              disabled={logout.isPending}
              onClick={() => logout.mutate(undefined, {
                onSettled: () => {
                  queryClient.clear();
                  setLocation("/login");
                },
              })}
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden lg:inline">Đăng xuất</span>
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-auto p-5">
          {children}
        </main>
      </div>
    </div>
  );
}
