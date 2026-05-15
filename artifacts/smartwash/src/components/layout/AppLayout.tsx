import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { 
  Home, 
  Droplets, 
  QrCode, 
  Wallet, 
  Award, 
  Clock, 
  LayoutDashboard, 
  Server, 
  Wrench, 
  LogOut,
  User
} from "lucide-react";
import { useGetMe } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";

interface AppLayoutProps {
  children: React.ReactNode;
}

export default function AppLayout({ children }: AppLayoutProps) {
  const [location, setLocation] = useLocation();
  const { data: user, isLoading } = useGetMe({
    query: { retry: false }
  });

  // All hooks must run before any early returns
  useEffect(() => {
    if (!isLoading && !user && !['/login', '/register'].includes(location)) {
      setLocation("/login");
    }
    // Customers always land on the kiosk screen
    if (!isLoading && user && user.role === 'customer' && location === '/') {
      setLocation("/kiosk");
    }
  }, [isLoading, user, location, setLocation]);

  const handleLogout = () => {
    localStorage.removeItem("sw_token");
    setLocation("/login");
  };

  const NavItem = ({ href, icon: Icon, label }: { href: string, icon: any, label: string }) => {
    const isActive = location === href;
    return (
      <Link href={href} className={`flex items-center gap-3 px-4 py-3 rounded-md transition-colors ${isActive ? 'bg-primary/20 text-primary border border-primary/50' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
        <Icon className="w-5 h-5" />
        <span className="font-medium tracking-wide">{label}</span>
      </Link>
    );
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!user && !['/login', '/register'].includes(location)) {
    return null;
  }

  const role = user?.role || 'customer';

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      {/* Sidebar */}
      <aside className="w-64 border-r border-border bg-card flex flex-col hidden md:flex shrink-0">
        <div className="h-16 flex items-center px-6 border-b border-border">
          <Droplets className="w-6 h-6 text-primary mr-2" />
          <span className="font-black text-lg tracking-wider">SMART<span className="text-primary">WASH</span></span>
        </div>
        
        <div className="flex-1 overflow-y-auto py-6 px-4 flex flex-col gap-2">
          {/* Common / Customer */}
          <div className="mb-4">
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 px-2">Customer</div>
            <NavItem href="/" icon={Home} label="Overview" />
            <NavItem href="/scan" icon={QrCode} label="Scan & Wash" />
            <NavItem href="/wash" icon={Droplets} label="Active Wash" />
            <NavItem href="/wallet" icon={Wallet} label="Wallet" />
            <NavItem href="/membership" icon={Award} label="Membership" />
            <NavItem href="/sessions" icon={Clock} label="History" />
          </div>

          {/* Admin */}
          {(role === 'admin' || role === 'technician') && (
            <div className="mb-4">
              <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2 px-2">Management</div>
              {role === 'admin' && (
                <>
                  <NavItem href="/admin" icon={LayoutDashboard} label="Dashboard" />
                  <NavItem href="/admin/devices" icon={Server} label="Devices" />
                </>
              )}
              <NavItem href="/technician" icon={Wrench} label="Technician Panel" />
            </div>
          )}
        </div>

        <div className="p-4 border-t border-border">
          <div className="flex items-center gap-3 mb-4 px-2">
            <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center border border-border">
              <User className="w-5 h-5 text-muted-foreground" />
            </div>
            <div>
              <div className="font-bold text-sm truncate">{user?.name || 'Guest User'}</div>
              <div className="text-xs text-primary uppercase tracking-wider">{user?.role || 'CUSTOMER'}</div>
            </div>
          </div>
          <Button variant="outline" className="w-full justify-start text-muted-foreground" onClick={handleLogout}>
            <LogOut className="w-4 h-4 mr-2" />
            Log Out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* Mobile Header */}
        <header className="h-16 border-b border-border bg-card flex items-center justify-between px-4 md:hidden shrink-0 z-10 relative">
          <div className="flex items-center">
            <Droplets className="w-6 h-6 text-primary mr-2" />
            <span className="font-black tracking-wider text-lg">SMART<span className="text-primary">WASH</span></span>
          </div>
          {/* Simplistic mobile menu toggle could go here */}
        </header>

        <div className="flex-1 overflow-auto bg-background/50">
          <div className="p-4 md:p-8 max-w-7xl mx-auto">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
