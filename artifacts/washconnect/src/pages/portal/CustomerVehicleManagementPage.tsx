import { useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { CarFront, ChevronDown, GitMerge, ScanLine, Tags, UserRoundSearch, UsersRound } from "lucide-react";
import CustomersPage, { Customer360Page } from "@/pages/customers";
import VehiclesPage, { Vehicle360Page } from "@/pages/vehicles";
import { BrandsPage } from "./BrandsPage";
import AnprEventsPage from "./AnprEventsPage";
import MasterDataDuplicatesPage from "./MasterDataDuplicatesPage";

type WorkspaceView = "customers" | "customer360" | "vehicles" | "vehicle360" | "relationships" | "brands" | "anpr" | "duplicates";
type WorkspaceGroup = "customers" | "vehicles" | "tools";

const customerTabs: { id: WorkspaceView; label: string; icon: typeof UsersRound }[] = [
  { id: "customers", label: "Danh sách khách hàng", icon: UsersRound },
  { id: "customer360", label: "Customer 360", icon: UserRoundSearch },
];

const vehicleTabs: { id: WorkspaceView; label: string; icon: typeof UsersRound }[] = [
  { id: "vehicles", label: "Danh sách phương tiện", icon: CarFront },
  { id: "vehicle360", label: "Vehicle 360", icon: CarFront },
];

const utilityGroups: {
  label: string;
  items: { id: WorkspaceView; label: string; description: string; icon: typeof UsersRound }[];
}[] = [
  {
    label: "Liên kết hồ sơ",
    items: [
      { id: "relationships", label: "Quan hệ chủ xe", description: "Chủ sở hữu, người sử dụng và tài xế", icon: UsersRound },
    ],
  },
  {
    label: "Danh mục phương tiện",
    items: [
      { id: "brands", label: "Hãng xe", description: "Danh mục thương hiệu toàn mạng lưới", icon: Tags },
    ],
  },
  {
    label: "Nhận diện & chất lượng dữ liệu",
    items: [
      { id: "anpr", label: "Sự kiện ANPR", description: "Xem và rà soát kết quả nhận diện", icon: ScanLine },
      { id: "duplicates", label: "Hồ sơ trùng", description: "Kiểm tra trước khi gộp hồ sơ", icon: GitMerge },
    ],
  },
];

function isWorkspaceView(value: string | null): value is WorkspaceView {
  return [...customerTabs, ...vehicleTabs, ...utilityGroups.flatMap((group) => group.items)]
    .some((tab) => tab.id === value);
}

function groupForView(view: WorkspaceView): WorkspaceGroup {
  if (view === "customers" || view === "customer360") return "customers";
  if (view === "vehicles" || view === "vehicle360") return "vehicles";
  return "tools";
}

function WorkspaceTabs({
  items,
  activeView,
  onSelect,
  label,
}: {
  items: typeof customerTabs;
  activeView: WorkspaceView;
  onSelect: (view: WorkspaceView) => void;
  label: string;
}) {
  return (
    <nav
      className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm"
      aria-label={label}
      role="tablist"
    >
      {items.map(({ id, label: tabLabel, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={activeView === id}
          aria-controls="customer-vehicle-panel"
          onClick={() => onSelect(id)}
          className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
            activeView === id
              ? "bg-[#176c70] text-white shadow-sm"
              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          }`}
          data-testid={`tab-customer-vehicle-${id}`}
        >
          <Icon className="h-4 w-4" />
          {tabLabel}
        </button>
      ))}
    </nav>
  );
}

export default function CustomerVehicleManagementPage() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(search);
  const requestedView = params.get("view");
  const activeView = isWorkspaceView(requestedView) ? requestedView : "customers";
  const activeGroup = groupForView(activeView);
  const [toolsOpen, setToolsOpen] = useState(activeGroup === "tools");

  useEffect(() => {
    setToolsOpen(activeGroup === "tools");
  }, [activeGroup]);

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
    if (groupForView(view) !== "tools") setToolsOpen(false);
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
        <nav className="grid flex-1 gap-2 sm:grid-cols-2" aria-label="Nhóm hồ sơ">
          <button
            type="button"
            aria-current={activeGroup === "customers" ? "page" : undefined}
            onClick={() => selectView("customers")}
            className={`flex min-h-[58px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
              activeGroup === "customers"
                ? "border-[#176c70] bg-[#edf7f4] shadow-sm"
                : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
            }`}
            data-testid="group-customer-management"
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${activeGroup === "customers" ? "bg-[#176c70] text-white" : "bg-slate-100 text-slate-600"}`}>
              <UsersRound className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-800">Khách hàng</span>
              <span className="mt-0.5 block text-[11px] text-slate-500">Danh sách và hồ sơ 360</span>
            </span>
          </button>
          <button
            type="button"
            aria-current={activeGroup === "vehicles" ? "page" : undefined}
            onClick={() => selectView("vehicles")}
            className={`flex min-h-[58px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
              activeGroup === "vehicles"
                ? "border-[#176c70] bg-[#edf7f4] shadow-sm"
                : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
            }`}
            data-testid="group-vehicle-management"
          >
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${activeGroup === "vehicles" ? "bg-[#176c70] text-white" : "bg-slate-100 text-slate-600"}`}>
              <CarFront className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-800">Phương tiện</span>
              <span className="mt-0.5 block text-[11px] text-slate-500">Danh sách và hồ sơ 360</span>
            </span>
          </button>
        </nav>

        <div className="sm:w-[230px]">
          <button
            type="button"
            aria-expanded={toolsOpen}
            aria-controls="customer-vehicle-tools"
            onClick={() => setToolsOpen((open) => !open)}
            className={`flex min-h-[58px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
              activeGroup === "tools"
                ? "border-[#176c70] bg-[#edf7f4] shadow-sm"
                : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
            }`}
            data-testid="button-customer-vehicle-tools"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${activeGroup === "tools" ? "bg-[#176c70] text-white" : "bg-slate-100 text-slate-600"}`}>
                <Tags className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-800">Chức năng khác</span>
                <span className="mt-0.5 block text-[11px] text-slate-500">Liên kết, danh mục, kiểm soát</span>
              </span>
            </span>
            <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${toolsOpen ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>

      {activeGroup === "customers" && (
        <WorkspaceTabs items={customerTabs} activeView={activeView} onSelect={selectView} label="Chức năng khách hàng" />
      )}
      {activeGroup === "vehicles" && (
        <WorkspaceTabs items={vehicleTabs} activeView={activeView} onSelect={selectView} label="Chức năng phương tiện" />
      )}
      {toolsOpen && (
        <div
          id="customer-vehicle-tools"
          className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2 xl:grid-cols-3"
          aria-label="Menu chức năng khác"
        >
          {utilityGroups.map((group) => (
            <section key={group.label} className="min-w-0">
              <h2 className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-[.12em] text-slate-400">{group.label}</h2>
              <div className="space-y-1">
                {group.items.map(({ id, label, description, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-current={activeView === id ? "page" : undefined}
                    onClick={() => selectView(id)}
                    className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                      activeView === id ? "bg-[#edf7f4] text-[#176c70]" : "text-slate-700 hover:bg-slate-50"
                    }`}
                    data-testid={`tab-customer-vehicle-${id}`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold">{label}</span>
                      <span className="mt-0.5 block truncate text-[10px] text-slate-500">{description}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <section
        id="customer-vehicle-panel"
        role="tabpanel"
        aria-label={[...customerTabs, ...vehicleTabs, ...utilityGroups.flatMap((group) => group.items)].find((tab) => tab.id === activeView)?.label}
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
