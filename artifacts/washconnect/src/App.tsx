import { Switch, Route, Router as WouterRouter, Redirect, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import LoginPage from "@/pages/login";
import { getGetMeQueryKey, useGetMe, useLogout } from "@workspace/api-client-react";

import { AppLayout } from "@/components/layout/AppLayout";
import { HeaderProvider } from "@/contexts/HeaderContext";
import Dashboard from "@/pages/dashboard";
import Customers from "@/pages/customers";
import Membership from "@/pages/membership";
import Staff from "@/pages/staff";
import Reports from "@/pages/reports";
import Settings from "@/pages/settings";
import Logs from "@/pages/logs";
import Support from "@/pages/support";
import Operations from "@/pages/operations-shared";
import StationsDirectory from "@/pages/modules/StationsDirectory";
import WashBoxOverview from "@/pages/modules/WashBoxOverview";
import DeviceInventory from "@/pages/modules/Devices";
import TransactionsPage from "@/pages/modules/Transactions";
import WashProgramsPage from "@/pages/modules/Programs";
import WebSettingsPage from "@/pages/modules/WebSettings";
import ServiceCatalogPage from "@/pages/service-catalog";
import RecognitionPage from "@/pages/recognition";

const queryClient = new QueryClient();

function ProtectedRouter() {
  const auth = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const logout = useLogout();
  const [, setLocation] = useLocation();

  if (auth.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
        Đang xác thực phiên đăng nhập...
      </div>
    );
  }
  if (auth.isError || !auth.data) return <Redirect to="/login" />;
  if (auth.data.role !== "admin" && auth.data.role !== "supervisor") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-950 px-4 text-center text-slate-100">
        <h1 className="text-xl font-bold">Tài khoản không có quyền quản trị</h1>
        <p className="max-w-md text-sm text-slate-400">Hãy đăng nhập bằng tài khoản nhân viên được cấp quyền.</p>
        <button
          type="button"
          className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-60"
          disabled={logout.isPending}
          onClick={() => logout.mutate(undefined, { onSettled: () => setLocation("/login") })}
        >
          Đăng xuất
        </button>
      </main>
    );
  }

  return (
    <AppLayout>
      <Switch>
        <Route path="/" component={() => <Redirect to="/dashboard" />} />
        <Route path="/dashboard" component={Dashboard} />
        <Route path="/recognition" component={RecognitionPage} />
        <Route path="/operations" component={Operations} />
        
        <Route path="/stations" component={StationsDirectory} />
        <Route path="/devices" component={() => <DeviceInventory />} />
        <Route path="/transactions" component={() => <TransactionsPage />} />
        
        <Route path="/self-service" component={() => <WashBoxOverview boxType="self_service" />} />
        <Route path="/self-service/devices" component={() => <DeviceInventory scope="self_service" />} />
        <Route path="/self-service/transactions" component={() => <TransactionsPage scope="self_service" />} />
        
        <Route path="/auto-wash" component={() => <WashBoxOverview boxType="automatic" />} />
        <Route path="/auto-wash/programs" component={WashProgramsPage} />
        <Route path="/auto-wash/transactions" component={() => <TransactionsPage scope="automatic" />} />
        
        <Route path="/customers" component={Customers} />
        <Route path="/membership" component={Membership} />
        <Route path="/staff" component={Staff} />
        
        <Route path="/reports" component={Reports} />
        <Route path="/reports/history" component={() => <TransactionsPage />} />
        
        <Route path="/settings" component={Settings} />
        <Route path="/settings/devices" component={() => <DeviceInventory />} />
        <Route path="/settings/services" component={ServiceCatalogPage} />
        <Route path="/settings/web" component={WebSettingsPage} />
        
        <Route path="/logs" component={Logs} />
        <Route path="/support" component={Support} />
        <Route component={NotFound} />
      </Switch>
    </AppLayout>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={LoginPage} />
      <Route component={ProtectedRouter} />
    </Switch>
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
