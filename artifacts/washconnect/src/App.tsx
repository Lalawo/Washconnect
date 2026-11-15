import { Switch, Route, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import { AppLayout } from "@/components/layout/AppLayout";
import { HeaderProvider } from "@/contexts/HeaderContext";
import Dashboard from "@/pages/dashboard";
import Stations from "@/pages/stations";
import SelfService from "@/pages/self-service";
import AutoWash from "@/pages/auto-wash";
import Customers from "@/pages/customers";
import Membership from "@/pages/membership";
import Staff from "@/pages/staff";
import Reports from "@/pages/reports";
import Settings from "@/pages/settings";
import Logs from "@/pages/logs";
import Support from "@/pages/support";
import Operations from "@/pages/operations-shared";

const queryClient = new QueryClient();

function StubPage({ title }: { title: string }) {
  return <div className="p-8"><h1 className="text-2xl font-bold">{title}</h1><p>Đang xây dựng...</p></div>;
}

function Router() {
  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={() => <Redirect to="/dashboard" />} />
        <Route path="/dashboard" component={Dashboard} />
        <Route path="/operations" component={Operations} />
        
        <Route path="/stations" component={Stations} />
        <Route path="/devices" component={() => <StubPage title="Thiết bị" />} />
        <Route path="/transactions" component={() => <StubPage title="Giao dịch" />} />
        
        <Route path="/self-service" component={SelfService} />
        <Route path="/self-service/devices" component={() => <StubPage title="Thiết bị tự phục vụ" />} />
        <Route path="/self-service/transactions" component={() => <StubPage title="Giao dịch tự phục vụ" />} />
        
        <Route path="/auto-wash" component={AutoWash} />
        <Route path="/auto-wash/programs" component={() => <StubPage title="Chương trình rửa" />} />
        <Route path="/auto-wash/transactions" component={() => <StubPage title="Giao dịch buồng rửa tự động" />} />
        
        <Route path="/customers" component={Customers} />
        <Route path="/membership" component={Membership} />
        <Route path="/staff" component={Staff} />
        
        <Route path="/reports" component={Reports} />
        <Route path="/reports/history" component={() => <StubPage title="Lịch sử báo cáo" />} />
        
        <Route path="/settings" component={Settings} />
        <Route path="/settings/devices" component={() => <StubPage title="Cấu hình thiết bị" />} />
        <Route path="/settings/services" component={() => <StubPage title="Cấu hình dịch vụ" />} />
        <Route path="/settings/web" component={() => <StubPage title="Cấu hình trang web" />} />
        
        <Route path="/logs" component={Logs} />
        <Route path="/support" component={Support} />
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <HeaderProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
        </HeaderProvider>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
