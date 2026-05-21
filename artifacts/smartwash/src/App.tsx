import { useEffect } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import Home from "@/pages/home";
import WashControl from "@/pages/wash";
import Scan from "@/pages/scan";
import Wallet from "@/pages/wallet";
import Membership from "@/pages/membership";
import Sessions from "@/pages/sessions";
import AdminDashboard from "@/pages/admin";
import AdminDevices from "@/pages/admin-devices";
import AdminCustomers from "@/pages/admin-customers";
import AdminCustomerDetail from "@/pages/admin-customer-detail";
import AdminVehicles from "@/pages/admin-vehicles";
import TechnicianPanel from "@/pages/technician";
import Login from "@/pages/login";
import Register from "@/pages/register";
import Kiosk from "@/pages/kiosk";
import AppLayout from "@/components/layout/AppLayout";

const queryClient = new QueryClient();

function LayoutRoute({ component: Component }: { component: React.ComponentType }) {
  return (
    <AppLayout>
      <Component />
    </AppLayout>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/register" component={Register} />
      <Route path="/kiosk" component={Kiosk} />
      <Route path="/wash" component={WashControl} />
      <Route path="/scan" component={Scan} />
      <Route path="/wallet">
        <LayoutRoute component={Wallet} />
      </Route>
      <Route path="/membership">
        <LayoutRoute component={Membership} />
      </Route>
      <Route path="/sessions">
        <LayoutRoute component={Sessions} />
      </Route>
      <Route path="/admin/devices">
        <LayoutRoute component={AdminDevices} />
      </Route>
      <Route path="/admin/customers/:id">
        <LayoutRoute component={AdminCustomerDetail} />
      </Route>
      <Route path="/admin/customers">
        <LayoutRoute component={AdminCustomers} />
      </Route>
      <Route path="/admin/vehicles">
        <LayoutRoute component={AdminVehicles} />
      </Route>
      <Route path="/admin">
        <LayoutRoute component={AdminDashboard} />
      </Route>
      <Route path="/technician">
        <LayoutRoute component={TechnicianPanel} />
      </Route>
      <Route path="/">
        <LayoutRoute component={Home} />
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
