import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useListCustomers } from "@workspace/api-client-react";
import {
  Search, Users, Star, TrendingUp, Award, ChevronRight,
  Wallet, Car, Bike, Filter, X, UserPlus, Download,
  Crown, Shield
} from "lucide-react";

const TIER_CONFIG: Record<string, { label: string; color: string; border: string; bg: string; icon: any }> = {
  bronze:   { label: "Bronze",   color: "text-orange-400",  border: "border-orange-500/40",  bg: "bg-orange-500/10",  icon: Shield },
  silver:   { label: "Silver",   color: "text-slate-300",   border: "border-slate-400/40",   bg: "bg-slate-500/10",   icon: Shield },
  gold:     { label: "Gold",     color: "text-yellow-400",  border: "border-yellow-500/40",  bg: "bg-yellow-500/10",  icon: Award  },
  platinum: { label: "Platinum", color: "text-cyan-300",    border: "border-cyan-400/40",    bg: "bg-cyan-500/10",    icon: Crown  },
};

function TierBadge({ tier }: { tier: string }) {
  const cfg = TIER_CONFIG[tier] ?? TIER_CONFIG.bronze;
  const Icon = cfg.icon;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-wider ${cfg.color} ${cfg.border} ${cfg.bg}`}>
      <Icon className="w-2.5 h-2.5" />{cfg.label}
    </span>
  );
}

function Avatar({ name, tier }: { name: string; tier: string }) {
  const cfg = TIER_CONFIG[tier] ?? TIER_CONFIG.bronze;
  const initials = name.split(" ").map(p => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
  return (
    <div className={`w-9 h-9 rounded-full border-2 ${cfg.border} ${cfg.bg} flex items-center justify-center shrink-0`}>
      <span className={`text-xs font-black ${cfg.color}`}>{initials}</span>
    </div>
  );
}

const TIERS = [
  { value: "", label: "Tất cả" },
  { value: "platinum", label: "Platinum" },
  { value: "gold", label: "Gold" },
  { value: "silver", label: "Silver" },
  { value: "bronze", label: "Bronze" },
];

export default function AdminCustomersPage() {
  const [, navigate] = useLocation();
  const [q, setQ] = useState("");
  const [tier, setTier] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const { data: customers = [], isLoading } = useListCustomers({
    q: debouncedQ || undefined,
    tier: tier || undefined,
  } as any);

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const totalCustomers = customers.length;
  const goldPlus = customers.filter(c => c.membershipTier === "gold" || c.membershipTier === "platinum").length;
  const newThisMonth = customers.filter(c => new Date(c.createdAt) >= monthStart).length;
  const avgVisits = totalCustomers > 0
    ? Math.round(customers.reduce((a, c) => a + c.totalVisits, 0) / totalCustomers)
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-1">Admin / Customer Management</div>
          <h1 className="text-2xl font-black uppercase tracking-widest text-white">
            QUẢN LÝ KHÁCH HÀNG
          </h1>
        </div>
        <div className="flex gap-2">
          <button className="flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-700 text-slate-400 text-sm hover:border-slate-500 transition-all">
            <Download className="w-4 h-4" /> Xuất Excel
          </button>
          <button className="flex items-center gap-2 px-4 py-2 rounded-xl text-black text-sm font-bold"
            style={{ background: "linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow: "0 0 20px rgba(6,182,212,.4)" }}>
            <UserPlus className="w-4 h-4" /> Thêm khách hàng
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Tổng khách hàng", value: totalCustomers, icon: Users, color: "text-cyan-400", glow: "rgba(6,182,212,.3)", border: "border-cyan-500/30" },
          { label: "Gold & Platinum", value: goldPlus, icon: Award, color: "text-yellow-400", glow: "rgba(234,179,8,.3)", border: "border-yellow-500/30" },
          { label: "Mới tháng này", value: newThisMonth, icon: UserPlus, color: "text-green-400", glow: "rgba(34,197,94,.3)", border: "border-green-500/30" },
          { label: "Avg lượt rửa", value: avgVisits, icon: TrendingUp, color: "text-purple-400", glow: "rgba(168,85,247,.3)", border: "border-purple-500/30" },
        ].map(({ label, value, icon: Icon, color, glow, border }) => (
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
            placeholder="Tìm theo tên, số điện thoại, biển số…"
            className="w-full rounded-xl border border-slate-700 bg-slate-800/60 pl-9 pr-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-500 transition-colors"
          />
          {q && (
            <button onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2">
              <X className="w-3.5 h-3.5 text-slate-500 hover:text-white" />
            </button>
          )}
        </div>

        <div className="flex gap-1 p-1 rounded-xl border border-slate-700 bg-slate-800/40">
          {TIERS.map(t => (
            <button key={t.value} onClick={() => setTier(t.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${tier === t.value ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/50" : "text-slate-500 hover:text-slate-300"}`}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 text-xs text-slate-500">
          <Filter className="w-3.5 h-3.5" />
          {totalCustomers} kết quả
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-800/60 overflow-hidden">
        <div className="grid text-[10px] font-black uppercase tracking-[.2em] text-slate-600 bg-slate-900/80 px-5 py-3 border-b border-slate-800/60"
          style={{ gridTemplateColumns: "2fr 1fr 1fr 80px 80px 100px 110px 40px" }}>
          <span>Khách hàng</span>
          <span>Điện thoại</span>
          <span>Thành viên</span>
          <span className="text-center">Xe</span>
          <span className="text-center">Lượt rửa</span>
          <span className="text-right">Điểm</span>
          <span className="text-right">Số dư ví</span>
          <span />
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-slate-600">
            <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mr-3" />
            Đang tải…
          </div>
        ) : customers.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-600 gap-3">
            <Users className="w-10 h-10 opacity-30" />
            <div className="text-sm">Không tìm thấy khách hàng nào</div>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/50">
            {customers.map((c, i) => {
              const tierCfg = TIER_CONFIG[c.membershipTier] ?? TIER_CONFIG.bronze;
              return (
                <button key={c.id} onClick={() => navigate(`/admin/customers/${c.id}`)}
                  className={`w-full grid items-center px-5 py-3.5 text-left hover:bg-slate-800/40 transition-colors group ${i % 2 === 0 ? "bg-slate-900/20" : ""}`}
                  style={{ gridTemplateColumns: "2fr 1fr 1fr 80px 80px 100px 110px 40px" }}>

                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={c.name} tier={c.membershipTier} />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate group-hover:text-cyan-400 transition-colors">{c.name}</div>
                      <div className="text-[10px] text-slate-600 font-mono">ID #{String(c.id).padStart(4, "0")}</div>
                    </div>
                  </div>

                  <div className="text-sm text-slate-400 font-mono">{c.phone}</div>

                  <div><TierBadge tier={c.membershipTier} /></div>

                  <div className="text-center">
                    <span className="inline-flex items-center gap-1 text-sm font-bold text-slate-300">
                      <Bike className="w-3.5 h-3.5 text-slate-600" />
                      {c.vehicleCount}
                    </span>
                  </div>

                  <div className="text-center">
                    <span className={`text-sm font-black font-mono ${c.totalVisits >= 20 ? "text-green-400" : c.totalVisits >= 10 ? "text-cyan-400" : "text-slate-400"}`}>
                      {c.totalVisits}
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="text-sm font-mono font-bold text-yellow-400">{c.points.toLocaleString("vi-VN")}</span>
                    <span className="text-[10px] text-slate-600 ml-1">pts</span>
                  </div>

                  <div className="text-right">
                    <span className={`text-sm font-mono font-bold ${c.walletBalance >= 500000 ? "text-green-400" : c.walletBalance >= 100000 ? "text-cyan-400" : "text-red-400"}`}>
                      {c.walletBalance.toLocaleString("vi-VN")}đ
                    </span>
                  </div>

                  <div className="flex justify-end">
                    <ChevronRight className="w-4 h-4 text-slate-700 group-hover:text-cyan-400 transition-colors" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!isLoading && customers.length > 0 && (
        <div className="text-xs text-slate-600 text-center">
          Hiển thị {customers.length} khách hàng
        </div>
      )}
    </div>
  );
}
