import { useQuery } from "@tanstack/react-query";
import { useListBranches } from "@workspace/api-client-react";
import { useState } from "react";
import {
  Boxes, CheckCircle2, AlertTriangle, WifiOff,
  Circle, Filter, Building2, Wrench, Zap, Clock
} from "lucide-react";

interface BoxRow {
  id: number;
  boxCode: string;
  branchId: number;
  branchName: string | null;
  branchDistrict: string | null;
  status: string;
  currentSessionId: number | null;
  currentMode: string | null;
  updatedAt: string;
}

const STATUS_CFG: Record<string, { label: string; color: string; border: string; bg: string; icon: any; dot: string }> = {
  available:   { label: "Sẵn sàng",  color: "text-green-400",  border: "border-green-500/40",  bg: "bg-green-500/10",  icon: CheckCircle2,   dot: "bg-green-400"  },
  occupied:    { label: "Đang rửa",  color: "text-cyan-400",   border: "border-cyan-500/40",   bg: "bg-cyan-500/10",   icon: Zap,            dot: "bg-cyan-400 animate-pulse"   },
  maintenance: { label: "Bảo trì",   color: "text-orange-400", border: "border-orange-500/40", bg: "bg-orange-500/10", icon: Wrench,         dot: "bg-orange-400" },
  offline:     { label: "Ngoại tuyến", color: "text-slate-500", border: "border-slate-600/40", bg: "bg-slate-700/20",  icon: WifiOff,        dot: "bg-slate-600"  },
  paused:      { label: "Tạm dừng",  color: "text-yellow-400", border: "border-yellow-500/40", bg: "bg-yellow-500/10", icon: Clock,          dot: "bg-yellow-400" },
};

const MODE_LABELS: Record<string, string> = {
  pre_wash: "Xịt ban đầu", foam: "Phun bọt", high_pressure: "Áp lực cao",
  wax: "Phủ wax", spot_free: "Nước tinh khiết", air_blow: "Thổi khô", vacuum: "Hút bụi",
};

const STATUS_FILTERS = ["", "available", "occupied", "maintenance", "offline"];

function useAllBoxes() {
  return useQuery<BoxRow[]>({
    queryKey: ["boxes-all"],
    queryFn: async () => {
      const r = await fetch("/api/boxes", { headers: { "Authorization": `Bearer ${localStorage.getItem("sw_token") ?? ""}` } });
      if (!r.ok) throw new Error("Failed to fetch boxes");
      return r.json();
    },
    refetchInterval: 10000,
  });
}

export default function AdminBoxesPage() {
  const [branchFilter, setBranchFilter] = useState(0);
  const [statusFilter, setStatusFilter] = useState("");
  const { data: boxes = [], isLoading } = useAllBoxes();
  const { data: branches = [] } = useListBranches();

  const filtered = boxes.filter(b => {
    if (branchFilter && b.branchId !== branchFilter) return false;
    if (statusFilter && b.status !== statusFilter) return false;
    return true;
  });

  const total       = boxes.length;
  const available   = boxes.filter(b => b.status === "available").length;
  const occupied    = boxes.filter(b => b.status === "occupied").length;
  const offline     = boxes.filter(b => b.status === "offline" || b.status === "maintenance").length;

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-1">Workshop Management</div>
        <h1 className="text-2xl font-black uppercase tracking-widest text-white">QUẢN LÝ BOX RỬA XE</h1>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Tổng số box",    value: total,     color: "text-cyan-400",   border: "border-cyan-500/30",   icon: Boxes,         glow: "rgba(6,182,212,.25)"  },
          { label: "Sẵn sàng",       value: available, color: "text-green-400",  border: "border-green-500/30",  icon: CheckCircle2,  glow: "rgba(34,197,94,.25)"  },
          { label: "Đang hoạt động", value: occupied,  color: "text-cyan-300",   border: "border-cyan-400/30",   icon: Zap,           glow: "rgba(6,182,212,.2)"   },
          { label: "Offline / Bảo trì", value: offline, color: "text-orange-400", border: "border-orange-500/30", icon: AlertTriangle, glow: "rgba(234,88,12,.25)"  },
        ].map(({ label, value, icon: Icon, color, border, glow }) => (
          <div key={label} className={`rounded-2xl border ${border} bg-slate-900/50 p-5 flex items-center gap-4`}
            style={{ boxShadow: `0 0 20px ${glow}` }}>
            <div className={`w-12 h-12 rounded-xl border ${border} bg-slate-800/60 flex items-center justify-center shrink-0`}>
              <Icon className={`w-5 h-5 ${color}`} />
            </div>
            <div>
              <div className={`text-2xl font-black font-mono ${color}`}>{value}</div>
              <div className="text-xs text-slate-500 mt-0.5">{label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        {/* Branch filter */}
        <div className="flex gap-1 p-1 rounded-xl border border-slate-700 bg-slate-800/40">
          <button onClick={() => setBranchFilter(0)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${branchFilter === 0 ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/50" : "text-slate-500 hover:text-slate-300"}`}>
            Tất cả chi nhánh
          </button>
          {branches.map(b => (
            <button key={b.id} onClick={() => setBranchFilter(b.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${branchFilter === b.id ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/50" : "text-slate-500 hover:text-slate-300"}`}>
              {b.name.replace("SmartWash ", "")}
            </button>
          ))}
        </div>

        {/* Status filter */}
        <div className="flex gap-1 p-1 rounded-xl border border-slate-700 bg-slate-800/40">
          {STATUS_FILTERS.map(s => {
            const cfg = s ? STATUS_CFG[s] : null;
            return (
              <button key={s} onClick={() => setStatusFilter(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${statusFilter === s ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/50" : "text-slate-500 hover:text-slate-300"}`}>
                {s ? (cfg?.label ?? s) : "Tất cả trạng thái"}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 text-xs text-slate-500">
          <Filter className="w-3.5 h-3.5" />{filtered.length} box
        </div>
      </div>

      {/* Box grid */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20 text-slate-600">
          <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mr-3" />Đang tải…
        </div>
      ) : (
        <div className="grid grid-cols-5 gap-3">
          {filtered.map(box => {
            const sc = STATUS_CFG[box.status] ?? STATUS_CFG.available;
            const StatusIcon = sc.icon;
            return (
              <div key={box.id} className={`rounded-2xl border ${sc.border} bg-slate-900/50 p-4 flex flex-col gap-2`}
                style={{ boxShadow: box.status === "occupied" ? "0 0 15px rgba(6,182,212,.15)" : undefined }}>
                <div className="flex items-center justify-between">
                  <span className={`text-lg font-black font-mono ${sc.color}`}>{box.boxCode}</span>
                  <span className={`w-2.5 h-2.5 rounded-full ${sc.dot}`} />
                </div>
                <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-wider ${sc.color} ${sc.border} ${sc.bg}`}>
                  <StatusIcon className="w-2.5 h-2.5" />{sc.label}
                </div>
                <div className="flex items-center gap-1 text-[9px] text-slate-500">
                  <Building2 className="w-2.5 h-2.5" />
                  <span className="truncate">{box.branchName?.replace("SmartWash ", "") ?? "—"}</span>
                </div>
                {box.currentMode && (
                  <div className="text-[9px] text-cyan-400 font-bold truncate">
                    ▶ {MODE_LABELS[box.currentMode] ?? box.currentMode}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
