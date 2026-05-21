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
import AdminBranches from "@/pages/admin-branches";
import AdminBoxes from "@/pages/admin-boxes";
import AdminTechnicians from "@/pages/admin-technicians";
import AdminInventory from "@/pages/admin-inventory";
import AdminPackages from "@/pages/admin-packages";
import AdminPricing from "@/pages/admin-pricing";
import AdminPromotions from "@/pages/admin-promotions";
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

      {/* Customer layout routes */}
      <Route path="/wallet">       <LayoutRoute component={Wallet} />      </Route>
      <Route path="/membership">   <LayoutRoute component={Membership} />  </Route>
      <Route path="/sessions">     <LayoutRoute component={Sessions} />     </Route>

      {/* Technician */}
      <Route path="/technician">   <LayoutRoute component={TechnicianPanel} /> </Route>

      {/* Admin — Customer Management */}
      <Route path="/admin/customers/:id"> <LayoutRoute component={AdminCustomerDetail} /> </Route>
      <Route path="/admin/customers">     <LayoutRoute component={AdminCustomers} />      </Route>
      <Route path="/admin/vehicles">      <LayoutRoute component={AdminVehicles} />       </Route>

      {/* Admin — Workshop Management */}
      <Route path="/admin/branches">    <LayoutRoute component={AdminBranches} />    </Route>
      <Route path="/admin/boxes">       <LayoutRoute component={AdminBoxes} />       </Route>
      <Route path="/admin/technicians"> <LayoutRoute component={AdminTechnicians} /> </Route>
      <Route path="/admin/devices">     <LayoutRoute component={AdminDevices} />     </Route>
      <Route path="/admin/inventory">   <LayoutRoute component={AdminInventory} />   </Route>

      {/* Admin — Service Management */}
      <Route path="/admin/packages">   <LayoutRoute component={AdminPackages} />   </Route>
      <Route path="/admin/pricing">    <LayoutRoute component={AdminPricing} />    </Route>
      <Route path="/admin/promotions"> <LayoutRoute component={AdminPromotions} /> </Route>

      {/* Admin — Dashboard (catch-all last) */}
      <Route path="/admin"> <LayoutRoute component={AdminDashboard} /> </Route>

      <Route path="/"> <LayoutRoute component={Home} /> </Route>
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
