import { useState } from "react";
import {
  Tag, Percent, Gift, Calendar, Users, ChevronRight,
  PlusCircle, CheckCircle2, Clock, XCircle, Zap, Copy
} from "lucide-react";

interface Promo {
  id: number;
  code: string;
  name: string;
  type: "percent" | "fixed" | "free_service" | "loyalty";
  value: number;
  minSpend: number;
  usedCount: number;
  maxUses: number;
  startDate: string;
  endDate: string;
  status: "active" | "scheduled" | "expired" | "paused";
  targetTier: string | null;
}

const PROMOS: Promo[] = [
  { id: 1, code: "WELCOME20",  name: "Giảm 20% khách mới",       type: "percent",      value: 20,    minSpend: 0,      usedCount: 47,  maxUses: 500,  startDate: "2026-01-01", endDate: "2026-12-31", status: "active",    targetTier: null       },
  { id: 2, code: "GOLD50K",    name: "Gold giảm 50K",             type: "fixed",        value: 50000, minSpend: 100000, usedCount: 12,  maxUses: 100,  startDate: "2026-05-01", endDate: "2026-05-31", status: "active",    targetTier: "gold"     },
  { id: 3, code: "FREEWAX",    name: "Tặng phủ wax",              type: "free_service", value: 0,     minSpend: 80000,  usedCount: 8,   maxUses: 50,   startDate: "2026-05-15", endDate: "2026-06-15", status: "active",    targetTier: "platinum" },
  { id: 4, code: "SUMMER25",   name: "Hè 2026 giảm 25%",         type: "percent",      value: 25,    minSpend: 50000,  usedCount: 0,   maxUses: 1000, startDate: "2026-06-01", endDate: "2026-08-31", status: "scheduled", targetTier: null       },
  { id: 5, code: "BNNGAY20",   name: "Sinh nhật ngày 20",        type: "percent",      value: 30,    minSpend: 0,      usedCount: 23,  maxUses: 200,  startDate: "2026-04-01", endDate: "2026-04-30", status: "expired",   targetTier: null       },
  { id: 6, code: "LOYALTY500", name: "Đổi 500 điểm lấy 50K",    type: "loyalty",      value: 50000, minSpend: 0,      usedCount: 34,  maxUses: 999,  startDate: "2026-01-01", endDate: "2026-12-31", status: "active",    targetTier: null       },
];

const STATUS_CFG: Record<string, { label: string; color: string; border: string; bg: string; icon: any }> = {
  active:    { label: "Đang chạy",   color: "text-green-400",  border: "border-green-500/40",  bg: "bg-green-500/10",  icon: CheckCircle2 },
  scheduled: { label: "Sắp diễn ra", color: "text-blue-400",   border: "border-blue-500/40",   bg: "bg-blue-500/10",   icon: Clock        },
  expired:   { label: "Đã kết thúc", color: "text-slate-500",  border: "border-slate-600/40",  bg: "bg-slate-700/20",  icon: XCircle      },
  paused:    { label: "Tạm dừng",    color: "text-yellow-400", border: "border-yellow-500/40", bg: "bg-yellow-500/10", icon: Clock        },
};

const TYPE_LABELS: Record<string, string> = {
  percent: "Giảm %", fixed: "Giảm tiền", free_service: "Tặng dịch vụ", loyalty: "Đổi điểm",
};

const TIER_COLORS: Record<string, string> = {
  gold: "text-yellow-400", silver: "text-slate-300", platinum: "text-cyan-300", bronze: "text-orange-400",
};

const FILTERS = ["", "active", "scheduled", "expired"];

function fmt(d: string) {
  return new Date(d).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export default function AdminPromotionsPage() {
  const [filter, setFilter] = useState("");
  const filtered = filter ? PROMOS.filter(p => p.status === filter) : PROMOS;

  const active    = PROMOS.filter(p => p.status === "active").length;
  const scheduled = PROMOS.filter(p => p.status === "scheduled").length;
  const totalUsed = PROMOS.reduce((a, p) => a + p.usedCount, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-1">Service Management</div>
          <h1 className="text-2xl font-black uppercase tracking-widest text-white">KHUYẾN MÃI & VOUCHER</h1>
        </div>
        <button className="flex items-center gap-2 px-4 py-2 rounded-xl text-black text-sm font-bold"
          style={{ background: "linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow: "0 0 20px rgba(6,182,212,.4)" }}>
          <PlusCircle className="w-4 h-4" /> Tạo khuyến mãi
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Tổng chương trình", value: PROMOS.length, icon: Tag,     color: "text-cyan-400",   border: "border-cyan-500/30",   glow: "rgba(6,182,212,.25)"  },
          { label: "Đang hoạt động",    value: active,         icon: Zap,     color: "text-green-400",  border: "border-green-500/30",  glow: "rgba(34,197,94,.25)"  },
          { label: "Sắp diễn ra",       value: scheduled,      icon: Clock,   color: "text-blue-400",   border: "border-blue-500/30",   glow: "rgba(59,130,246,.25)" },
          { label: "Tổng lượt dùng",    value: totalUsed,      icon: Users,   color: "text-yellow-400", border: "border-yellow-500/30", glow: "rgba(234,179,8,.25)"  },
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

      {/* Filter tabs */}
      <div className="flex items-center gap-3">
        <div className="flex gap-1 p-1 rounded-xl border border-slate-700 bg-slate-800/40">
          {FILTERS.map(f => {
            const cfg = f ? STATUS_CFG[f] : null;
            return (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${filter === f ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/50" : "text-slate-500 hover:text-slate-300"}`}>
                {f ? (cfg?.label ?? f) : "Tất cả"}
              </button>
            );
          })}
        </div>
        <div className="text-xs text-slate-500">{filtered.length} khuyến mãi</div>
      </div>

      {/* Promo list */}
      <div className="space-y-3">
        {filtered.map(p => {
          const sc = STATUS_CFG[p.status];
          const StatusIcon = sc.icon;
          const usePct = p.maxUses > 0 ? Math.min(100, Math.round((p.usedCount / p.maxUses) * 100)) : 0;
          return (
            <div key={p.id} className={`rounded-2xl border ${p.status === "active" ? "border-slate-700/70" : "border-slate-800/40"} bg-slate-900/40 p-5 flex items-center gap-5 group hover:border-cyan-500/30 transition-all`}>
              {/* Icon */}
              <div className={`w-12 h-12 rounded-xl border ${sc.border} ${sc.bg} flex items-center justify-center shrink-0`}>
                {p.type === "percent" ? <Percent className={`w-5 h-5 ${sc.color}`} /> :
                 p.type === "fixed"   ? <Tag className={`w-5 h-5 ${sc.color}`} /> :
                 p.type === "loyalty" ? <Zap className={`w-5 h-5 ${sc.color}`} /> :
                                        <Gift className={`w-5 h-5 ${sc.color}`} />}
              </div>

              {/* Code + name */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className={`font-black font-mono text-base ${p.status === "expired" ? "text-slate-500" : "text-white"}`}>{p.code}</span>
                  <button className="opacity-0 group-hover:opacity-100 transition-opacity" onClick={() => navigator.clipboard?.writeText(p.code)}>
                    <Copy className="w-3 h-3 text-slate-500 hover:text-cyan-400" />
                  </button>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[9px] font-black uppercase ${sc.color} ${sc.border} ${sc.bg}`}>
                    <StatusIcon className="w-2.5 h-2.5" />{sc.label}
                  </span>
                  {p.targetTier && (
                    <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border border-slate-600/40 bg-slate-700/30 ${TIER_COLORS[p.targetTier] ?? "text-slate-400"}`}>
                      {p.targetTier}
                    </span>
                  )}
                </div>
                <div className="text-sm text-slate-400">{p.name} · <span className="text-slate-600">{TYPE_LABELS[p.type]}</span></div>
              </div>

              {/* Value */}
              <div className="text-center w-24 shrink-0">
                <div className={`text-xl font-black font-mono ${p.status === "expired" ? "text-slate-600" : "text-cyan-400"}`}>
                  {p.type === "percent" ? `${p.value}%` : p.type === "fixed" || p.type === "loyalty" ? `${(p.value/1000).toFixed(0)}K` : "FREE"}
                </div>
                <div className="text-[9px] text-slate-600 uppercase tracking-wider">{TYPE_LABELS[p.type]}</div>
              </div>

              {/* Usage */}
              <div className="w-36 shrink-0">
                <div className="flex items-center justify-between text-[10px] mb-1">
                  <span className="text-slate-600">Đã dùng</span>
                  <span className="font-mono text-slate-400">{p.usedCount}/{p.maxUses}</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${usePct}%`, background: usePct >= 90 ? "#ef4444" : "#06b6d4" }} />
                </div>
              </div>

              {/* Dates */}
              <div className="w-32 shrink-0 text-[10px] text-slate-600 text-right">
                <div className="flex items-center gap-1 justify-end"><Calendar className="w-2.5 h-2.5" />{fmt(p.startDate)}</div>
                <div className="mt-0.5">→ {fmt(p.endDate)}</div>
              </div>

              <ChevronRight className="w-4 h-4 text-slate-700 group-hover:text-cyan-400 transition-colors shrink-0" />
            </div>
          );
        })}
      </div>
    </div>
  );
}
