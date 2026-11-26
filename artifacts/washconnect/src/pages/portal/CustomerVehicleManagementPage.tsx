import { useLocation, useSearch } from "wouter";
import { CarFront, GitMerge, ScanLine, Tags, UserRoundSearch, UsersRound } from "lucide-react";
import CustomersPage, { Customer360Page } from "@/pages/customers";
import VehiclesPage, { Vehicle360Page } from "@/pages/vehicles";
import { BrandsPage } from "./BrandsPage";
import AnprEventsPage from "./AnprEventsPage";
import MasterDataDuplicatesPage from "./MasterDataDuplicatesPage";

type WorkspaceView = "customers" | "customer360" | "vehicles" | "vehicle360" | "relationships" | "brands" | "anpr" | "duplicates";

const tabs: { id: WorkspaceView; label: string; icon: typeof UsersRound }[] = [
  { id: "customers", label: "Khách hàng", icon: UsersRound },
  { id: "customer360", label: "Customer 360", icon: UserRoundSearch },
  { id: "vehicles", label: "Phương tiện", icon: CarFront },
  { id: "vehicle360", label: "Vehicle 360", icon: CarFront },
  { id: "relationships", label: "Quan hệ chủ xe", icon: UsersRound },
  { id: "brands", label: "Hãng xe", icon: Tags },
  { id: "anpr", label: "Nhận diện ANPR", icon: ScanLine },
  { id: "duplicates", label: "Hồ sơ trùng", icon: GitMerge },
];

function isWorkspaceView(value: string | null): value is WorkspaceView {
  return tabs.some((tab) => tab.id === value);
}

export default function CustomerVehicleManagementPage() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(search);
  const requestedView = params.get("view");
  const activeView = isWorkspaceView(requestedView) ? requestedView : "customers";

  const selectView = (view: WorkspaceView) => {
    const next = new URLSearchParams(search);
    next.set("view", view);
    if (view === "relationships") {
      next.set("tab", "owner");
    } else if (view !== "customer360" && view !== "vehicle360") {
      next.delete("tab");
    } else if (next.get("tab") === "owner") {
      next.delete("tab");
    }
    if (view !== "duplicates") next.delete("kind");
    setLocation(`/customer-vehicle?${next.toString()}`);
  };

  return (
    <div className="space-y-4">
      <nav
        className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm"
        aria-label="Quản lý khách hàng và phương tiện"
        role="tablist"
      >
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeView === id}
            aria-controls="customer-vehicle-panel"
            onClick={() => selectView(id)}
            className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${
              activeView === id
                ? "bg-[#176c70] text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
            data-testid={`tab-customer-vehicle-${id}`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </nav>

      <section
        id="customer-vehicle-panel"
        role="tabpanel"
        aria-label={tabs.find((tab) => tab.id === activeView)?.label}
        data-testid={`panel-customer-vehicle-${activeView}`}
      >
        {activeView === "customers" && <CustomersPage />}
        {activeView === "customer360" && <Customer360Page />}
        {activeView === "vehicles" && <VehiclesPage />}
        {(activeView === "vehicle360" || activeView === "relationships") && <Vehicle360Page />}
        {activeView === "brands" && <BrandsPage />}
        {activeView === "anpr" && <AnprEventsPage />}
        {activeView === "duplicates" && <MasterDataDuplicatesPage embedded />}
      </section>
    </div>
  );
}
