import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Home, Droplets, QrCode, Wallet, Award, Clock,
  LayoutDashboard, Server, Wrench, LogOut, User,
  Users, Bike, ChevronDown, ChevronRight,
  Building2, BarChart2, ShieldCheck, Boxes,
  Package, DollarSign, Tag, ClipboardList
} from "lucide-react";
import { getGetMeQueryKey, useGetMe } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

interface AppLayoutProps {
  children: React.ReactNode;
}

const ADMIN_SECTIONS = [
  {
    label: "Customer Management",
    items: [
      { href: "/admin/customers", icon: Users,    label: "Khách hàng"   },
      { href: "/admin/vehicles",  icon: Bike,     label: "Phương tiện"  },
    ],
  },
  {
    label: "Workshop Management",
    items: [
      { href: "/admin/branches",     icon: Building2,   label: "Chi nhánh"        },
      { href: "/admin/boxes",        icon: Boxes,       label: "Box rửa xe"       },
      { href: "/admin/technicians",  icon: Wrench,      label: "Kỹ thuật viên"    },
      { href: "/admin/devices",      icon: Server,      label: "Thiết bị IoT"     },
      { href: "/admin/inventory",    icon: ClipboardList, label: "Kho vật tư"     },
    ],
  },
  {
    label: "Service Management",
    items: [
      { href: "/admin/packages",    icon: Package,    label: "Gói dịch vụ"  },
      { href: "/admin/pricing",     icon: DollarSign, label: "Bảng giá"     },
      { href: "/admin/promotions",  icon: Tag,        label: "Khuyến mãi"   },
    ],
  },
  {
    label: "Reports",
    items: [
      { href: "/admin",         icon: LayoutDashboard, label: "Dashboard"    },
      { href: "/admin/reports", icon: BarChart2,       label: "Doanh thu & KPI" },
    ],
  },
];

export default function AppLayout({ children }: AppLayoutProps) {
  const [location, setLocation] = useLocation();
  const { data: user, isLoading } = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    "Customer Management": true,
    "Workshop Management": true,
    "Service Management": true,
    "Reports": false,
  });

  useEffect(() => {
    if (!isLoading && !user && !["/login", "/register"].includes(location)) {
      setLocation("/login");
    }
    if (!isLoading && user && user.role === "customer" && location === "/") {
      setLocation("/kiosk");
    }
  }, [isLoading, user, location, setLocation]);

  const handleLogout = () => {
    localStorage.removeItem("sw_token");
    setLocation("/login");
  };

  const NavItem = ({ href, icon: Icon, label }: { href: string; icon: any; label: string }) => {
    const isActive = location === href || (href.length > 1 && location.startsWith(href) && (location.length === href.length || location[href.length] === "/"));
    return (
      <Link
        href={href}
        className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors text-sm ${
          isActive
            ? "bg-primary/15 text-primary border border-primary/40"
            : "text-muted-foreground hover:bg-muted hover:text-foreground"
        }`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className="font-medium">{label}</span>
      </Link>
    );
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user && !["/login", "/register"].includes(location)) return null;

  const role = user?.role || "customer";

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      {/* Sidebar */}
      <aside className="w-60 border-r border-border bg-card flex flex-col hidden md:flex shrink-0">
        {/* Logo */}
        <div className="h-14 flex items-center gap-2 px-5 border-b border-border shrink-0">
          <Droplets className="w-5 h-5 text-primary" />
          <span className="font-black text-base tracking-wider">
            SMART<span className="text-primary">WASH</span>
          </span>
        </div>

        <div className="flex-1 overflow-y-auto py-3 px-2 flex flex-col gap-0.5">
          {/* Customer nav */}
          {role === "customer" && (
            <div className="space-y-0.5">
              <div className="text-[9px] font-black text-muted-foreground/60 uppercase tracking-[.2em] px-3 py-1.5">Khách hàng</div>
              <NavItem href="/"          icon={Home}    label="Tổng quan"   />
              <NavItem href="/scan"       icon={QrCode}  label="Quét & Rửa" />
              <NavItem href="/wash"       icon={Droplets}label="Đang rửa"   />
              <NavItem href="/wallet"     icon={Wallet}  label="Ví điện tử" />
              <NavItem href="/membership" icon={Award}   label="Thành viên" />
              <NavItem href="/sessions"   icon={Clock}   label="Lịch sử"    />
            </div>
          )}

          {/* Technician nav */}
          {role === "technician" && (
            <div className="space-y-0.5">
              <div className="text-[9px] font-black text-muted-foreground/60 uppercase tracking-[.2em] px-3 py-1.5">Kỹ thuật viên</div>
              <NavItem href="/technician" icon={Wrench} label="Bảng kỹ thuật" />
            </div>
          )}

          {/* Admin nav — collapsible sections */}
          {role === "admin" && (
            <div className="space-y-2">
              {ADMIN_SECTIONS.map(section => {
                const isOpen = openSections[section.label] ?? true;
                return (
                  <div key={section.label}>
                    <button
                      onClick={() => setOpenSections(s => ({ ...s, [section.label]: !isOpen }))}
                      className="w-full flex items-center justify-between px-3 py-1.5 text-[9px] font-black uppercase tracking-[.2em] text-muted-foreground/60 hover:text-muted-foreground transition-colors"
                    >
                      <span>{section.label}</span>
                      {isOpen
                        ? <ChevronDown className="w-2.5 h-2.5" />
                        : <ChevronRight className="w-2.5 h-2.5" />
                      }
                    </button>
                    {isOpen && (
                      <div className="space-y-0.5">
                        {section.items.map(item => (
                          <NavItem key={item.href} {...item} />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* User footer */}
        <div className="p-3 border-t border-border shrink-0">
          <div className="flex items-center gap-3 mb-3 px-2">
            <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center border border-border shrink-0">
              {role === "admin"
                ? <ShieldCheck className="w-4 h-4 text-primary" />
                : role === "technician"
                ? <Wrench className="w-4 h-4 text-yellow-400" />
                : <User className="w-4 h-4 text-muted-foreground" />
              }
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm truncate">{user?.name || "Guest"}</div>
              <div className="text-[9px] text-primary uppercase tracking-widest">{user?.role || "customer"}</div>
            </div>
          </div>
          <Button variant="outline" size="sm" className="w-full justify-start text-muted-foreground text-xs" onClick={handleLogout}>
            <LogOut className="w-3.5 h-3.5 mr-2" />
            Đăng xuất
          </Button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        <header className="h-14 border-b border-border bg-card flex items-center justify-between px-4 md:hidden shrink-0 z-10 relative">
          <div className="flex items-center gap-2">
            <Droplets className="w-5 h-5 text-primary" />
            <span className="font-black tracking-wider">SMART<span className="text-primary">WASH</span></span>
          </div>
        </header>
        <div className="flex-1 overflow-auto bg-background/50">
          <div className="p-6 md:p-8 max-w-7xl mx-auto">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
