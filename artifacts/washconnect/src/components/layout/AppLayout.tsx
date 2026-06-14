import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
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
  Activity,
  UserSquare2,
  Droplets,
  LogOut
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

interface AppLayoutProps {
  children: React.ReactNode;
}

export function AppLayout({ children }: AppLayoutProps) {
  const [location] = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Close mobile menu on route change
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location]);

  const navItems = [
    { name: "Tổng quan", path: "/dashboard", icon: LayoutDashboard },
    { 
      name: "Trạm & Thiết bị", 
      icon: MapPin,
      subItems: [
        { name: "Danh sách trạm", path: "/stations" },
        { name: "Buồng rửa tự phục vụ", path: "/self-service" },
        { name: "Buồng rửa tự động", path: "/auto-wash" },
      ]
    },
    { 
      name: "Khách hàng", 
      icon: Users,
      subItems: [
        { name: "Quản lý khách hàng", path: "/customers" },
        { name: "Thẻ thành viên", path: "/membership" },
      ]
    },
    { name: "Nhân viên", path: "/staff", icon: UserSquare2 },
    { name: "Báo cáo", path: "/reports", icon: FileText },
    { 
      name: "Hệ thống", 
      icon: Settings,
      subItems: [
        { name: "Cài đặt", path: "/settings" },
        { name: "Nhật ký hệ thống", path: "/logs" },
      ]
    },
    { name: "Hỗ trợ", path: "/support", icon: ShieldAlert },
  ];

  const isActive = (path: string) => location.startsWith(path);

  return (
    <div className="flex h-screen w-full bg-background overflow-hidden">
      {/* Mobile Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div className={`
        fixed lg:static inset-y-0 left-0 z-50
        w-64 bg-sidebar text-sidebar-foreground flex flex-col
        transition-transform duration-300 ease-in-out
        ${isMobileMenuOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
      `}>
        <div className="h-16 flex items-center px-6 border-b border-sidebar-border/50">
          <div className="flex items-center gap-2 text-sidebar-primary font-bold text-xl tracking-tight">
            <Droplets className="h-6 w-6" />
            <span>WashConnect</span>
          </div>
        </div>

        <ScrollArea className="flex-1 py-4">
          <nav className="px-3 space-y-1">
            {navItems.map((item, idx) => (
              <div key={idx} className="mb-1">
                {item.path ? (
                  <Link href={item.path}>
                    <div className={`
                      flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors
                      ${isActive(item.path) 
                        ? "bg-sidebar-primary text-sidebar-primary-foreground" 
                        : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"}
                    `}>
                      <item.icon className="h-4 w-4" />
                      {item.name}
                    </div>
                  </Link>
                ) : (
                  <>
                    <div className="flex items-center gap-3 px-3 py-2 mt-4 mb-1 text-xs font-semibold text-sidebar-foreground/50 uppercase tracking-wider">
                      <item.icon className="h-4 w-4" />
                      {item.name}
                    </div>
                    <div className="space-y-1">
                      {item.subItems?.map((subItem, subIdx) => (
                        <Link key={subIdx} href={subItem.path}>
                          <div className={`
                            pl-10 pr-3 py-2 rounded-md text-sm font-medium transition-colors
                            ${isActive(subItem.path)
                              ? "bg-sidebar-primary/10 text-sidebar-primary"
                              : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"}
                          `}>
                            {subItem.name}
                          </div>
                        </Link>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ))}
          </nav>
        </ScrollArea>

        <div className="p-4 border-t border-sidebar-border/50">
          <div className="flex items-center gap-3">
            <Avatar className="h-9 w-9 bg-sidebar-primary/20 border border-sidebar-primary/30">
              <AvatarFallback className="text-sidebar-primary bg-transparent text-sm">AD</AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">Admin User</p>
              <p className="text-xs text-sidebar-foreground/50 truncate">admin@washconnect.vn</p>
            </div>
            <Button variant="ghost" size="icon" className="h-8 w-8 text-sidebar-foreground/50 hover:text-sidebar-foreground">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Mobile Header */}
        <header className="h-16 flex items-center justify-between px-4 bg-card border-b lg:hidden shrink-0">
          <div className="flex items-center gap-2 font-bold text-lg text-primary">
            <Droplets className="h-5 w-5" />
            WashConnect
          </div>
          <Button variant="ghost" size="icon" onClick={() => setIsMobileMenuOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-auto bg-background p-4 lg:p-8">
          <div className="mx-auto max-w-7xl h-full flex flex-col">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
