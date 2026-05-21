import { useListServiceSteps } from "@workspace/api-client-react";
import {
  Layers, Zap, Clock, DollarSign, PlusCircle, Star,
  Droplets, Wind, Sparkles, Package, ChevronRight
} from "lucide-react";

// Predefined combo packages (built from service steps)
const PACKAGES = [
  {
    id: 1, name: "Gói Cơ Bản",   nameEn: "Basic Wash",     color: "text-slate-300", border: "border-slate-500/40", bg: "bg-slate-500/10", glow: "rgba(148,163,184,.15)",
    stepCodes: ["pre_wash", "foam", "high_pressure"],
    duration: 10, price: 25000, popular: false,
    desc: "Xịt rửa cơ bản + bọt tuyết + áp lực cao",
  },
  {
    id: 2, name: "Gói Tiêu Chuẩn", nameEn: "Standard Wash", color: "text-cyan-400",   border: "border-cyan-500/40",  bg: "bg-cyan-500/10",  glow: "rgba(6,182,212,.2)",
    stepCodes: ["pre_wash", "foam", "high_pressure", "spot_free", "air_blow"],
    duration: 20, price: 45000, popular: true,
    desc: "Rửa đầy đủ + nước tinh khiết + thổi khô",
  },
  {
    id: 3, name: "Gói Cao Cấp",  nameEn: "Premium Wash",   color: "text-yellow-400", border: "border-yellow-500/40", bg: "bg-yellow-500/10", glow: "rgba(234,179,8,.25)",
    stepCodes: ["pre_wash", "foam", "high_pressure", "wax", "spot_free", "air_blow"],
    duration: 30, price: 75000, popular: false,
    desc: "Rửa hoàn chỉnh + phủ wax bảo vệ",
  },
  {
    id: 4, name: "Gói VIP",      nameEn: "VIP Detailing",  color: "text-purple-400", border: "border-purple-500/40", bg: "bg-purple-500/10", glow: "rgba(168,85,247,.3)",
    stepCodes: ["pre_wash", "foam", "high_pressure", "wax", "spot_free", "air_blow", "vacuum"],
    duration: 45, price: 120000, popular: false,
    desc: "Trọn gói detailing + hút bụi nội thất",
  },
];

const STEP_ICONS: Record<string, any> = {
  pre_wash: Droplets, foam: Sparkles, high_pressure: Zap,
  wax: Star, spot_free: Droplets, air_blow: Wind, vacuum: Package,
};

export default function AdminPackagesPage() {
  const { data: steps = [] } = useListServiceSteps();
  const stepMap = Object.fromEntries(steps.map(s => [s.code, s]));

  const totalRevenue = PACKAGES.reduce((a, p) => a + p.price, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-1">Service Management</div>
          <h1 className="text-2xl font-black uppercase tracking-widest text-white">GÓI DỊCH VỤ</h1>
        </div>
        <button className="flex items-center gap-2 px-4 py-2 rounded-xl text-black text-sm font-bold"
          style={{ background: "linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow: "0 0 20px rgba(6,182,212,.4)" }}>
          <PlusCircle className="w-4 h-4" /> Tạo gói mới
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Tổng gói DV",    value: PACKAGES.length,               icon: Layers,      color: "text-cyan-400",   border: "border-cyan-500/30",   glow: "rgba(6,182,212,.25)"  },
          { label: "Bước cơ bản",    value: steps.length,                  icon: Zap,         color: "text-blue-400",   border: "border-blue-500/30",   glow: "rgba(59,130,246,.25)" },
          { label: "Thời gian trung bình", value: `${Math.round(PACKAGES.reduce((a,p)=>a+p.duration,0)/PACKAGES.length)} phút`, icon: Clock, color: "text-green-400",  border: "border-green-500/30",  glow: "rgba(34,197,94,.25)"  },
          { label: "Dải giá",        value: `25K–120K`,                    icon: DollarSign,  color: "text-yellow-400", border: "border-yellow-500/30", glow: "rgba(234,179,8,.25)"  },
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

      {/* Package cards */}
      <div className="grid grid-cols-2 gap-5">
        {PACKAGES.map(pkg => (
          <div key={pkg.id} className={`rounded-2xl border ${pkg.border} bg-slate-900/40 overflow-hidden relative`}
            style={{ boxShadow: `0 0 25px ${pkg.glow}` }}>
            {pkg.popular && (
              <div className="absolute top-3 right-3 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider text-black"
                style={{ background: "linear-gradient(135deg,#06b6d4,#3b82f6)" }}>
                Phổ biến nhất
              </div>
            )}
            <div className="p-5">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <div className={`text-xl font-black ${pkg.color}`}>{pkg.name}</div>
                  <div className="text-[10px] text-slate-600 uppercase tracking-widest">{pkg.nameEn}</div>
                </div>
                <div className="text-right">
                  <div className={`text-2xl font-black font-mono ${pkg.color}`}>{pkg.price.toLocaleString("vi-VN")}đ</div>
                  <div className="text-[10px] text-slate-600">{pkg.duration} phút</div>
                </div>
              </div>

              <div className="text-xs text-slate-400 mb-4">{pkg.desc}</div>

              {/* Step chips */}
              <div className="flex flex-wrap gap-1.5">
                {pkg.stepCodes.map(code => {
                  const step = stepMap[code];
                  const Icon = STEP_ICONS[code] ?? Zap;
                  return (
                    <div key={code} className={`flex items-center gap-1 px-2.5 py-1 rounded-full border ${pkg.border} ${pkg.bg} text-[10px] font-bold ${pkg.color}`}>
                      <Icon className="w-2.5 h-2.5" />
                      {step?.nameVi ?? code}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between mt-4 pt-4 border-t border-slate-800/50">
                <div className="flex items-center gap-3">
                  <div className="text-center">
                    <div className="text-xs font-black font-mono text-slate-300">{pkg.stepCodes.length}</div>
                    <div className="text-[9px] text-slate-600">bước</div>
                  </div>
                  <div className="w-px h-6 bg-slate-800" />
                  <div className="text-center">
                    <div className="text-xs font-black font-mono text-slate-300">{pkg.duration} phút</div>
                    <div className="text-[9px] text-slate-600">thời lượng</div>
                  </div>
                </div>
                <button className={`flex items-center gap-1.5 text-xs font-bold ${pkg.color} hover:opacity-80 transition-opacity`}>
                  Chỉnh sửa <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Service steps table */}
      <div>
        <div className="text-sm font-black uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-2">
          <Zap className="w-4 h-4 text-cyan-500" /> Các bước dịch vụ cơ sở
        </div>
        <div className="rounded-2xl border border-slate-800/60 overflow-hidden">
          <div className="grid text-[10px] font-black uppercase tracking-[.2em] text-slate-600 bg-slate-900/80 px-5 py-3 border-b border-slate-800/60"
            style={{ gridTemplateColumns: "30px 1fr 1fr 1fr 80px" }}>
            <span>#</span><span>Tên bước</span><span>Mã thiết bị</span><span>Mã bước</span><span className="text-right">Giá/phút</span>
          </div>
          <div className="divide-y divide-slate-800/50">
            {steps.map((s, i) => {
              const Icon = STEP_ICONS[s.code] ?? Zap;
              return (
                <div key={s.id} className={`grid items-center px-5 py-3 text-sm ${i % 2 === 0 ? "bg-slate-900/20" : ""}`}
                  style={{ gridTemplateColumns: "30px 1fr 1fr 1fr 80px" }}>
                  <span className="text-slate-600 font-mono text-xs">{s.sequence}</span>
                  <div className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5 text-cyan-500" />
                    <div>
                      <div className="text-white font-bold text-sm">{s.nameVi}</div>
                      <div className="text-[10px] text-slate-600">{s.name}</div>
                    </div>
                  </div>
                  <span className="text-xs font-mono text-slate-500">{s.deviceCode}</span>
                  <span className="text-xs font-mono text-slate-500">{s.code}</span>
                  <span className="text-right text-sm font-mono font-bold text-cyan-400">{Number(s.pricePerMinute).toLocaleString("vi-VN")}đ</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
