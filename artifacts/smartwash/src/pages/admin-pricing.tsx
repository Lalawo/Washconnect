import { useListServiceSteps } from "@workspace/api-client-react";
import {
  DollarSign, TrendingUp, Zap, Clock, Edit2, Save, X,
  Droplets, Wind, Sparkles, Package, Star
} from "lucide-react";
import { useState } from "react";

const STEP_ICONS: Record<string, any> = {
  pre_wash: Droplets, foam: Sparkles, high_pressure: Zap,
  wax: Star, spot_free: Droplets, air_blow: Wind, vacuum: Package,
};

const STEP_COLORS: Record<string, { color: string; border: string; bg: string }> = {
  pre_wash:      { color: "text-blue-400",   border: "border-blue-500/30",   bg: "bg-blue-500/10"   },
  foam:          { color: "text-purple-400", border: "border-purple-500/30", bg: "bg-purple-500/10" },
  high_pressure: { color: "text-cyan-400",   border: "border-cyan-500/30",   bg: "bg-cyan-500/10"   },
  wax:           { color: "text-yellow-400", border: "border-yellow-500/30", bg: "bg-yellow-500/10" },
  spot_free:     { color: "text-sky-400",    border: "border-sky-500/30",    bg: "bg-sky-500/10"    },
  air_blow:      { color: "text-green-400",  border: "border-green-500/30",  bg: "bg-green-500/10"  },
  vacuum:        { color: "text-orange-400", border: "border-orange-500/30", bg: "bg-orange-500/10" },
};

// Simulated price tiers for display
const TIER_MULTIPLIERS = [
  { tier: "Tiêu chuẩn", key: "standard", multi: 1.0 },
  { tier: "Cao cấp",    key: "premium",  multi: 1.3 },
  { tier: "VIP",        key: "vip",      multi: 1.6 },
];

export default function AdminPricingPage() {
  const { data: steps = [] } = useListServiceSteps();
  const [editId, setEditId] = useState<number | null>(null);
  const [editVal, setEditVal] = useState("");

  const avgPrice = steps.length > 0
    ? Math.round(steps.reduce((a, s) => a + Number(s.pricePerMinute), 0) / steps.length)
    : 0;
  const maxPrice = steps.length > 0 ? Math.max(...steps.map(s => Number(s.pricePerMinute))) : 0;
  const totalPerHour = steps.reduce((a, s) => a + Number(s.pricePerMinute) * 60, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-1">Service Management</div>
          <h1 className="text-2xl font-black uppercase tracking-widest text-white">BẢNG GIÁ DỊCH VỤ</h1>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-800/60 border border-slate-700 rounded-xl px-3 py-2">
          <Clock className="w-3.5 h-3.5" /> Áp dụng từ 01/05/2026
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Số dịch vụ",         value: steps.length,                                                icon: Zap,         color: "text-cyan-400",   border: "border-cyan-500/30",   glow: "rgba(6,182,212,.25)"  },
          { label: "Giá TB / phút",       value: `${avgPrice.toLocaleString("vi-VN")}đ`,                     icon: DollarSign,  color: "text-green-400",  border: "border-green-500/30",  glow: "rgba(34,197,94,.25)"  },
          { label: "Giá cao nhất/phút",   value: `${maxPrice.toLocaleString("vi-VN")}đ`,                     icon: TrendingUp,  color: "text-yellow-400", border: "border-yellow-500/30", glow: "rgba(234,179,8,.25)"  },
          { label: "Tổng doanh thu/giờ",  value: `${(totalPerHour/1000).toFixed(0)}K đ`,                     icon: DollarSign,  color: "text-purple-400", border: "border-purple-500/30", glow: "rgba(168,85,247,.25)" },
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

      {/* Pricing matrix */}
      <div className="rounded-2xl border border-slate-800/60 overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3.5 border-b border-slate-800/60 bg-slate-900/80">
          <DollarSign className="w-4 h-4 text-cyan-500" />
          <span className="text-sm font-black uppercase tracking-wider text-white">Ma trận bảng giá</span>
          <span className="ml-auto text-[10px] text-slate-600">Giá theo phút (VNĐ)</span>
        </div>

        {/* Header */}
        <div className="grid bg-slate-900/60 px-5 py-2.5 border-b border-slate-800/60 text-[10px] font-black uppercase tracking-[.2em] text-slate-600"
          style={{ gridTemplateColumns: "2fr repeat(3,120px) 60px" }}>
          <span>Dịch vụ</span>
          {TIER_MULTIPLIERS.map(t => <span key={t.key} className="text-center">{t.tier}</span>)}
          <span className="text-right">Sửa giá</span>
        </div>

        <div className="divide-y divide-slate-800/50">
          {steps.map((s, i) => {
            const Icon = STEP_ICONS[s.code] ?? Zap;
            const sc = STEP_COLORS[s.code] ?? { color: "text-slate-400", border: "border-slate-600/30", bg: "bg-slate-700/10" };
            const base = Number(s.pricePerMinute);
            const isEditing = editId === s.id;

            return (
              <div key={s.id} className={`grid items-center px-5 py-3.5 ${i % 2 === 0 ? "bg-slate-900/20" : ""}`}
                style={{ gridTemplateColumns: "2fr repeat(3,120px) 60px" }}>
                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded-lg border ${sc.border} ${sc.bg} flex items-center justify-center shrink-0`}>
                    <Icon className={`w-4 h-4 ${sc.color}`} />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">{s.nameVi}</div>
                    <div className="text-[10px] text-slate-600">{s.name}</div>
                  </div>
                </div>

                {TIER_MULTIPLIERS.map(tier => {
                  const price = Math.round(base * tier.multi);
                  return (
                    <div key={tier.key} className="text-center">
                      {isEditing && tier.key === "standard" ? (
                        <input value={editVal} onChange={e => setEditVal(e.target.value)}
                          className="w-20 rounded-lg border border-cyan-500/50 bg-slate-800 text-center text-sm font-mono text-cyan-400 p-1 focus:outline-none"
                          autoFocus />
                      ) : (
                        <span className={`font-mono font-bold text-sm ${tier.key === "standard" ? "text-white" : tier.key === "premium" ? "text-cyan-400" : "text-purple-400"}`}>
                          {price.toLocaleString("vi-VN")}
                        </span>
                      )}
                    </div>
                  );
                })}

                <div className="flex justify-end">
                  {isEditing ? (
                    <div className="flex gap-1">
                      <button onClick={() => setEditId(null)} className="p-1 rounded text-green-400 hover:bg-green-500/10"><Save className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setEditId(null)} className="p-1 rounded text-red-400 hover:bg-red-500/10"><X className="w-3.5 h-3.5" /></button>
                    </div>
                  ) : (
                    <button onClick={() => { setEditId(s.id); setEditVal(String(base)); }}
                      className="p-1.5 rounded-lg text-slate-600 hover:text-cyan-400 hover:bg-cyan-500/10 transition-all">
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Note */}
      <div className="text-xs text-slate-600 text-center">
        Giá Premium = Tiêu chuẩn × 1.3 · Giá VIP = Tiêu chuẩn × 1.6 · Tất cả giá chưa bao gồm VAT
      </div>
    </div>
  );
}
