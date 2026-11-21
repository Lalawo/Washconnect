import { useListBranches } from "@workspace/api-client-react";
import {
  Building2, MapPin, Boxes, Zap, Circle, ChevronRight,
  CheckCircle2, AlertTriangle, Clock, PlusCircle
} from "lucide-react";
import { useLocation } from "wouter";

const STATUS_CFG: Record<string, { label: string; color: string; border: string; bg: string; dot: string }> = {
  open:        { label: "Đang mở",    color: "text-green-400",  border: "border-green-500/40",  bg: "bg-green-500/10",  dot: "bg-green-400"  },
  busy:        { label: "Đang bận",   color: "text-yellow-400", border: "border-yellow-500/40", bg: "bg-yellow-500/10", dot: "bg-yellow-400" },
  maintenance: { label: "Bảo trì",    color: "text-orange-400", border: "border-orange-500/40", bg: "bg-orange-500/10", dot: "bg-orange-400" },
  closed:      { label: "Đã đóng",    color: "text-red-400",    border: "border-red-500/40",    bg: "bg-red-500/10",    dot: "bg-red-400"    },
};

export default function AdminBranchesPage() {
  const [, navigate] = useLocation();
  const { data: branches = [], isLoading } = useListBranches();

  const total     = branches.length;
  const open      = branches.filter(b => b.status === "open").length;
  const busy      = branches.filter(b => b.status === "busy").length;
  const totalBoxes = branches.reduce((a, b) => a + (b.totalBoxes ?? 0), 0);
  const availableBoxes = branches.reduce((a, b) => a + (b.availableBoxes ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-1">Workshop Management</div>
          <h1 className="text-2xl font-black uppercase tracking-widest text-white">QUẢN LÝ CHI NHÁNH</h1>
        </div>
        <button className="flex items-center gap-2 px-4 py-2 rounded-xl text-black text-sm font-bold"
          style={{ background: "linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow: "0 0 20px rgba(6,182,212,.4)" }}>
          <PlusCircle className="w-4 h-4" /> Thêm chi nhánh
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Tổng chi nhánh",  value: total,          icon: Building2,     color: "text-cyan-400",   border: "border-cyan-500/30",   glow: "rgba(6,182,212,.25)"   },
          { label: "Đang mở cửa",     value: open,           icon: CheckCircle2,  color: "text-green-400",  border: "border-green-500/30",  glow: "rgba(34,197,94,.25)"   },
          { label: "Tổng số box",     value: totalBoxes,     icon: Boxes,         color: "text-blue-400",   border: "border-blue-500/30",   glow: "rgba(59,130,246,.25)"  },
          { label: "Box sẵn sàng",    value: availableBoxes, icon: Zap,           color: "text-yellow-400", border: "border-yellow-500/30", glow: "rgba(234,179,8,.25)"   },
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

      {/* Branch cards */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20 text-slate-600">
          <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mr-3" />
          Đang tải…
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-5">
          {branches.map(branch => {
            const sc = STATUS_CFG[branch.status] ?? STATUS_CFG.closed;
            const branchTotalBoxes = branch.totalBoxes ?? 0;
            const branchAvailableBoxes = branch.availableBoxes ?? 0;
            const utilPct = branchTotalBoxes > 0
              ? Math.round(((branchTotalBoxes - branchAvailableBoxes) / branchTotalBoxes) * 100)
              : 0;
            return (
              <div key={branch.id} className="rounded-2xl border border-slate-700/60 bg-slate-900/40 overflow-hidden hover:border-cyan-500/40 transition-all group cursor-pointer"
                onClick={() => navigate(`/admin/boxes?branch=${branch.id}`)}>
                {/* Header bar */}
                <div className="h-1.5 w-full" style={{ background: "linear-gradient(90deg,#06b6d4,#3b82f6)" }} />

                <div className="p-5">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0">
                        <Building2 className="w-5 h-5 text-cyan-400" />
                      </div>
                      <div>
                        <div className="font-black text-white text-sm group-hover:text-cyan-400 transition-colors">{branch.name}</div>
                        <div className="flex items-center gap-1 text-[10px] text-slate-500 mt-0.5">
                          <MapPin className="w-2.5 h-2.5" />{branch.district}
                        </div>
                      </div>
                    </div>
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-black uppercase tracking-wider ${sc.color} ${sc.border} ${sc.bg}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${sc.dot} animate-pulse`} />
                      {sc.label}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 mb-4 line-clamp-1">{branch.address}</div>

                  {/* Box utilisation */}
                  <div className="mb-3">
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-slate-500">Sử dụng box</span>
                      <span className="font-mono font-bold text-white">
                        {branchTotalBoxes - branchAvailableBoxes}/{branchTotalBoxes}
                        <span className="text-slate-600 ml-1">({utilPct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div className="h-full rounded-full transition-all"
                        style={{
                          width: `${utilPct}%`,
                          background: utilPct >= 90 ? "#ef4444" : utilPct >= 60 ? "#eab308" : "#06b6d4",
                        }} />
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex gap-3">
                      <div className="text-center">
                         <div className="text-lg font-black font-mono text-green-400">{branchAvailableBoxes}</div>
                        <div className="text-[9px] text-slate-600 uppercase tracking-wider">Sẵn sàng</div>
                      </div>
                      <div className="w-px bg-slate-800" />
                      <div className="text-center">
                         <div className="text-lg font-black font-mono text-yellow-400">{branchTotalBoxes - branchAvailableBoxes}</div>
                        <div className="text-[9px] text-slate-600 uppercase tracking-wider">Đang dùng</div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-700 group-hover:text-cyan-400 transition-colors" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
