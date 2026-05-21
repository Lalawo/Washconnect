import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useListVehicles } from "@workspace/api-client-react";
import {
  Search, Bike, Car, X, ChevronRight, Filter, Clock, Shield
} from "lucide-react";

const TYPE_CONFIG: Record<string, { label: string; icon: any; color: string; border: string; bg: string }> = {
  motorcycle: { label: "Xe máy",  icon: Bike, color: "text-cyan-400",   border: "border-cyan-500/40",   bg: "bg-cyan-500/10"   },
  scooter:    { label: "Scooter", icon: Bike, color: "text-blue-400",   border: "border-blue-500/40",   bg: "bg-blue-500/10"   },
  big_bike:   { label: "Phân khối", icon: Bike, color: "text-purple-400", border: "border-purple-500/40", bg: "bg-purple-500/10" },
  car:        { label: "Ô tô",   icon: Car,  color: "text-green-400",  border: "border-green-500/40",  bg: "bg-green-500/10"  },
};

const TIER_COLOR: Record<string, string> = {
  bronze: "text-orange-400", silver: "text-slate-300", gold: "text-yellow-400", platinum: "text-cyan-300",
};

const TYPE_FILTERS = [
  { value: "", label: "Tất cả" },
  { value: "motorcycle", label: "Xe máy" },
  { value: "scooter",    label: "Scooter" },
  { value: "big_bike",   label: "Phân khối" },
  { value: "car",        label: "Ô tô" },
];

function fmtDate(d: string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export default function AdminVehiclesPage() {
  const [, navigate] = useLocation();
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const { data: vehicles = [], isLoading } = useListVehicles({
    q: debouncedQ || undefined,
    type: type || undefined,
  } as any);

  const total      = vehicles.length;
  const motos      = vehicles.filter(v => v.vehicleType === "motorcycle" || v.vehicleType === "scooter" || v.vehicleType === "big_bike").length;
  const cars       = vehicles.filter(v => v.vehicleType === "car").length;
  const totalVisits = vehicles.reduce((a, v) => a + v.totalVisits, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-1">Admin / Customer Management</div>
        <h1 className="text-2xl font-black uppercase tracking-widest text-white">QUẢN LÝ PHƯƠNG TIỆN</h1>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Tổng phương tiện", value: total,        icon: Bike,    color: "text-cyan-400",   border: "border-cyan-500/30",   glow: "rgba(6,182,212,.25)"   },
          { label: "Xe máy / Scooter", value: motos,        icon: Bike,    color: "text-blue-400",   border: "border-blue-500/30",   glow: "rgba(59,130,246,.25)"  },
          { label: "Ô tô",             value: cars,         icon: Car,     color: "text-green-400",  border: "border-green-500/30",  glow: "rgba(34,197,94,.25)"   },
          { label: "Tổng lượt rửa",   value: totalVisits,  icon: Clock,   color: "text-yellow-400", border: "border-yellow-500/30", glow: "rgba(234,179,8,.25)"   },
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
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Tìm theo biển số, chủ xe…"
            className="w-full rounded-xl border border-slate-700 bg-slate-800/60 pl-9 pr-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
          />
          {q && (
            <button onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2">
              <X className="w-3.5 h-3.5 text-slate-500 hover:text-white" />
            </button>
          )}
        </div>

        <div className="flex gap-1 p-1 rounded-xl border border-slate-700 bg-slate-800/40">
          {TYPE_FILTERS.map(t => (
            <button key={t.value} onClick={() => setType(t.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${type === t.value ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/50" : "text-slate-500 hover:text-slate-300"}`}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 text-xs text-slate-500">
          <Filter className="w-3.5 h-3.5" />
          {total} kết quả
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-800/60 overflow-hidden">
        <div className="grid text-[10px] font-black uppercase tracking-[.2em] text-slate-600 bg-slate-900/80 px-5 py-3 border-b border-slate-800/60"
          style={{ gridTemplateColumns: "160px 100px 180px 1fr 80px 130px 40px" }}>
          <span>Biển số</span>
          <span>Loại xe</span>
          <span>Hãng / Dòng xe</span>
          <span>Chủ xe</span>
          <span className="text-center">Lượt rửa</span>
          <span>Lần rửa gần nhất</span>
          <span />
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-slate-600">
            <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mr-3" />
            Đang tải…
          </div>
        ) : vehicles.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-600 gap-3">
            <Bike className="w-10 h-10 opacity-30" />
            <div className="text-sm">Không tìm thấy phương tiện nào</div>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/50">
            {vehicles.map((v, i) => {
              const tc = TYPE_CONFIG[v.vehicleType] ?? TYPE_CONFIG.motorcycle;
              const VIcon = tc.icon;
              return (
                <button key={v.id}
                  onClick={() => navigate(`/admin/customers/${v.customerId}`)}
                  className={`w-full grid items-center px-5 py-3.5 text-left hover:bg-slate-800/40 transition-colors group ${i % 2 === 0 ? "bg-slate-900/20" : ""}`}
                  style={{ gridTemplateColumns: "160px 100px 180px 1fr 80px 130px 40px" }}>

                  <div className="flex items-center gap-2.5">
                    <div className={`w-8 h-8 rounded-lg border ${tc.border} ${tc.bg} flex items-center justify-center shrink-0`}>
                      <VIcon className={`w-4 h-4 ${tc.color}`} />
                    </div>
                    <span className="font-black text-white font-mono tracking-wider text-sm group-hover:text-cyan-400 transition-colors">
                      {v.plateNumber}
                    </span>
                  </div>

                  <div>
                    <span className={`text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full border ${tc.border} ${tc.bg} ${tc.color}`}>
                      {tc.label}
                    </span>
                  </div>

                  <div className="text-sm text-slate-300 truncate">
                    {[v.brand, v.model].filter(Boolean).join(" ") || "—"}
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded-full border border-slate-700 bg-slate-800 flex items-center justify-center shrink-0">
                      <Shield className="w-3 h-3 text-slate-500" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm text-white font-bold truncate">{v.ownerName}</div>
                      <div className="text-[10px] text-slate-600 font-mono">{v.ownerPhone}</div>
                    </div>
                  </div>

                  <div className="text-center">
                    <span className={`text-sm font-black font-mono ${v.totalVisits >= 20 ? "text-green-400" : v.totalVisits >= 5 ? "text-cyan-400" : "text-slate-400"}`}>
                      {v.totalVisits}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 font-mono">{fmtDate(v.lastWash)}</div>

                  <div className="flex justify-end">
                    <ChevronRight className="w-4 h-4 text-slate-700 group-hover:text-cyan-400 transition-colors" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!isLoading && vehicles.length > 0 && (
        <div className="text-xs text-slate-600 text-center">Hiển thị {vehicles.length} phương tiện</div>
      )}
    </div>
  );
}
