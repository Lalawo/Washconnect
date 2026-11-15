import { useParams, useLocation } from "wouter";
import { useGetCustomer } from "@workspace/api-client-react";
import {
  ArrowLeft, Bike, Car, CheckCircle2, Clock, Wallet,
  Phone, Mail, Star, Award, Crown, Shield, CalendarDays,
  Droplets, ChevronRight, Tag, TrendingUp, Zap, AlertTriangle,
  Receipt, BarChart2
} from "lucide-react";

const TIER_CONFIG: Record<string, { label: string; color: string; border: string; bg: string; glow: string; icon: any }> = {
  bronze:   { label: "Bronze",   color: "text-orange-400",  border: "border-orange-500/40",  bg: "bg-orange-500/10",  glow: "rgba(234,88,12,.3)",   icon: Shield },
  silver:   { label: "Silver",   color: "text-slate-300",   border: "border-slate-400/40",   bg: "bg-slate-500/10",   glow: "rgba(148,163,184,.2)", icon: Shield },
  gold:     { label: "Gold",     color: "text-yellow-400",  border: "border-yellow-500/40",  bg: "bg-yellow-500/10",  glow: "rgba(234,179,8,.3)",   icon: Award  },
  platinum: { label: "Platinum", color: "text-cyan-300",    border: "border-cyan-400/40",    bg: "bg-cyan-500/10",    glow: "rgba(6,182,212,.35)",  icon: Crown  },
};

const VEHICLE_TYPES: Record<string, { label: string; icon: any; color: string }> = {
  motorcycle: { label: "Xe máy",  icon: Bike, color: "text-cyan-400"   },
  scooter:    { label: "Scooter", icon: Bike, color: "text-blue-400"   },
  big_bike:   { label: "Phân khối lớn", icon: Bike, color: "text-purple-400" },
  car:        { label: "Ô tô",   icon: Car,  color: "text-green-400"  },
};

function fmt(d: string) {
  return new Date(d).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function fmtTime(d: string) {
  return new Date(d).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

const CRM_TAGS = ["VIP", "Khách thân thiết", "Xe máy", "Tự rửa", "Weekend"];
const AI_RECS = [
  { icon: Star,         color: "text-yellow-400", text: "Dịch vụ hay dùng: Foam + Wax" },
  { icon: Clock,        color: "text-cyan-400",   text: "Giờ cao điểm: Thứ 7, 8–10 sáng" },
  { icon: TrendingUp,   color: "text-green-400",  text: "Tần suất rửa: ~2 lần/tuần" },
  { icon: Zap,          color: "text-purple-400", text: "Gợi ý: Nâng cấp gói Cao Cấp" },
];

export default function AdminCustomerDetailPage() {
  const params = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const id = parseInt(params.id, 10);

  const { data: customer, isLoading, isError } = useGetCustomer(id);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-32 text-slate-600">
        <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mr-3" />
        Đang tải thông tin khách hàng…
      </div>
    );
  }

  if (isError || !customer) {
    return (
      <div className="flex flex-col items-center justify-center py-32 gap-4 text-slate-500">
        <AlertTriangle className="w-10 h-10 text-red-500/50" />
        <div className="text-sm">Không tìm thấy khách hàng</div>
        <button onClick={() => navigate("/admin/customers")}
          className="text-xs text-cyan-400 hover:underline">← Quay lại danh sách</button>
      </div>
    );
  }

  const tier = TIER_CONFIG[customer.membershipTier] ?? TIER_CONFIG.bronze;
  const TierIcon = tier.icon;
  const initials = customer.name.split(" ").map(p => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
  const completedSessions = customer.recentSessions.filter(s => s.status === "completed");

  return (
    <div className="space-y-6">
      {/* breadcrumb + back */}
      <div className="flex items-center gap-3">
        <button onClick={() => navigate("/admin/customers")}
          className="flex items-center gap-2 text-slate-500 hover:text-cyan-400 transition-colors text-sm">
          <ArrowLeft className="w-4 h-4" /> Khách hàng
        </button>
        <ChevronRight className="w-3.5 h-3.5 text-slate-700" />
        <span className="text-sm text-white font-bold">{customer.name}</span>
      </div>

      <div className="grid gap-5" style={{ gridTemplateColumns: "280px 1fr 260px" }}>

        {/* ── LEFT: profile card ── */}
        <div className="flex flex-col gap-4">
          <div className={`rounded-2xl border ${tier.border} p-5 text-center`}
            style={{ background: `radial-gradient(ellipse at top, ${tier.glow.replace('rgba','rgba').replace(/[\d.]+\)/, '0.08)')} 0%, #0a0e1a 70%)`, boxShadow: `0 0 30px ${tier.glow}` }}>
            <div className={`w-20 h-20 rounded-full border-4 ${tier.border} ${tier.bg} flex items-center justify-center mx-auto mb-3`}
              style={{ boxShadow: `0 0 20px ${tier.glow}` }}>
              <span className={`text-2xl font-black ${tier.color}`}>{initials}</span>
            </div>
            <div className="text-lg font-black text-white">{customer.name}</div>
            <div className={`inline-flex items-center gap-1 px-3 py-1 rounded-full border text-xs font-black uppercase tracking-wider mt-1.5 ${tier.color} ${tier.border} ${tier.bg}`}>
              <TierIcon className="w-3 h-3" /> {tier.label} Member
            </div>
            <div className="text-[10px] text-slate-600 font-mono mt-1">ID #{String(customer.id).padStart(4, "0")}</div>
          </div>

          {/* contact */}
          <div className="rounded-2xl border border-slate-700/50 bg-slate-900/40 p-4 space-y-2.5">
            {[
              { icon: Phone, label: "Điện thoại", value: customer.phone },
              { icon: Mail,  label: "Email",      value: customer.email ?? "—" },
              { icon: CalendarDays, label: "Tham gia", value: fmt(customer.createdAt) },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label} className="flex items-center gap-3">
                <Icon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[9px] text-slate-600 uppercase tracking-widest">{label}</div>
                  <div className="text-sm text-white font-mono truncate">{value}</div>
                </div>
              </div>
            ))}
          </div>

          {/* stats */}
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { label: "Số dư ví", value: `${customer.walletBalance.toLocaleString("vi-VN")}đ`, color: "text-cyan-400", icon: Wallet, border: "border-cyan-500/30" },
              { label: "Điểm thành viên", value: customer.points.toLocaleString("vi-VN"), color: "text-yellow-400", icon: Star, border: "border-yellow-500/30" },
              { label: "Tổng lượt rửa", value: customer.membership?.totalWashes ?? completedSessions.length, color: "text-green-400", icon: Droplets, border: "border-green-500/30" },
              { label: "Tổng chi tiêu", value: `${(customer.totalSpend / 1000).toFixed(0)}K đ`, color: "text-purple-400", icon: BarChart2, border: "border-purple-500/30" },
            ].map(({ label, value, color, icon: Icon, border }) => (
              <div key={label} className={`rounded-xl border ${border} bg-slate-900/40 p-3`}>
                <Icon className={`w-3.5 h-3.5 ${color} mb-1`} />
                <div className={`text-lg font-black font-mono ${color}`}>{value}</div>
                <div className="text-[9px] text-slate-600 uppercase tracking-widest mt-0.5">{label}</div>
              </div>
            ))}
          </div>
        </div>

        {/* ── CENTER ── */}
        <div className="flex flex-col gap-4">

          {/* vehicles */}
          <div className="rounded-2xl border border-slate-700/50 bg-slate-900/30 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-700/50 bg-slate-900/60">
              <div className="flex items-center gap-2">
                <Bike className="w-4 h-4 text-cyan-500" />
                <span className="text-sm font-bold text-white uppercase tracking-wider">Phương tiện</span>
              </div>
              <span className="text-xs text-slate-600">{customer.vehicles.length} xe đăng ký</span>
            </div>

            {customer.vehicles.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-slate-600 text-sm gap-2">
                <Bike className="w-5 h-5 opacity-40" /> Chưa đăng ký xe
              </div>
            ) : (
              <div className="p-4 grid grid-cols-2 gap-3">
                {customer.vehicles.map(v => {
                  const vt = VEHICLE_TYPES[v.vehicleType] ?? VEHICLE_TYPES.motorcycle;
                  const VIcon = vt.icon;
                  return (
                    <div key={v.id} className="rounded-xl border border-slate-700/50 bg-slate-800/40 p-3.5 flex items-center gap-3 group hover:border-cyan-500/40 transition-all">
                      <div className="w-10 h-10 rounded-xl border border-slate-700 bg-slate-800 flex items-center justify-center shrink-0">
                        <VIcon className={`w-5 h-5 ${vt.color}`} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-black text-white font-mono tracking-wider text-sm">{v.plateNumber}</div>
                        <div className="text-[10px] text-slate-500 truncate">{[v.brand, v.model].filter(Boolean).join(" ") || vt.label}</div>
                        {v.color && <div className="text-[10px] text-slate-600">{v.color}</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* session history */}
          <div className="rounded-2xl border border-slate-700/50 bg-slate-900/30 overflow-hidden flex-1">
            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-700/50 bg-slate-900/60">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-cyan-500" />
                <span className="text-sm font-bold text-white uppercase tracking-wider">Lịch sử rửa xe</span>
              </div>
              <span className="text-xs text-slate-600">{customer.recentSessions.length} gần nhất</span>
            </div>

            {customer.recentSessions.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-slate-600 text-sm gap-2">
                <Clock className="w-5 h-5 opacity-40" /> Chưa có lịch sử rửa
              </div>
            ) : (
              <div>
                <div className="grid text-[9px] font-black uppercase tracking-[.2em] text-slate-600 bg-slate-900/60 px-5 py-2.5 border-b border-slate-800/60"
                  style={{ gridTemplateColumns: "130px 70px 100px 80px 80px 80px" }}>
                  <span>Thời gian</span>
                  <span>Box</span>
                  <span>Biển số</span>
                  <span>Thời lượng</span>
                  <span className="text-right">Số tiền</span>
                  <span className="text-right">Trạng thái</span>
                </div>
                <div className="divide-y divide-slate-800/40">
                  {customer.recentSessions.map(s => {
                    const mins = Math.floor((s.durationSeconds ?? 0) / 60);
                    const statusCfg = {
                      completed: { label: "Hoàn tất", color: "text-green-400" },
                      active:    { label: "Đang rửa", color: "text-cyan-400"  },
                      cancelled: { label: "Đã hủy",   color: "text-red-400"   },
                      paused:    { label: "Tạm dừng", color: "text-yellow-400"},
                    }[s.status] ?? { label: s.status, color: "text-slate-400" };
                    return (
                      <div key={s.id} className="grid items-center px-5 py-2.5 text-xs hover:bg-slate-800/30 transition-colors"
                        style={{ gridTemplateColumns: "130px 70px 100px 80px 80px 80px" }}>
                        <span className="text-slate-400 font-mono">{fmtTime(s.startTime)}</span>
                        <span className="text-slate-300 font-mono font-bold">{s.boxCode}</span>
                        <span className="text-white font-mono">{s.plateNumber ?? "—"}</span>
                        <span className="text-slate-400">{mins > 0 ? `${mins} phút` : "< 1 phút"}</span>
                        <span className="text-right text-cyan-400 font-mono font-bold">{s.totalAmount.toLocaleString("vi-VN")}đ</span>
                        <span className={`text-right font-bold ${statusCfg.color}`}>{statusCfg.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── RIGHT: AI + CRM ── */}
        <div className="flex flex-col gap-4">

          {/* AI insights */}
          <div className="rounded-2xl border border-purple-500/20 bg-slate-900/40 overflow-hidden">
            <div className="px-4 py-3 border-b border-purple-500/20 bg-purple-500/5 flex items-center gap-2">
              <Zap className="w-3.5 h-3.5 text-purple-400" />
              <span className="text-xs font-black uppercase tracking-wider text-purple-300">AI Insights</span>
            </div>
            <div className="p-4 space-y-3">
              {AI_RECS.map(({ icon: Icon, color, text }) => (
                <div key={text} className="flex items-start gap-2.5">
                  <Icon className={`w-3.5 h-3.5 ${color} shrink-0 mt-0.5`} />
                  <span className="text-xs text-slate-400 leading-relaxed">{text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* CRM tags */}
          <div className="rounded-2xl border border-slate-700/50 bg-slate-900/40 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-700/50 flex items-center gap-2">
              <Tag className="w-3.5 h-3.5 text-cyan-500" />
              <span className="text-xs font-black uppercase tracking-wider text-slate-300">CRM Tags</span>
            </div>
            <div className="p-4 flex flex-wrap gap-2">
              {CRM_TAGS.map(tag => (
                <span key={tag} className="px-2.5 py-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
                  {tag}
                </span>
              ))}
            </div>
          </div>

          {/* loyalty progress */}
          <div className="rounded-2xl border border-yellow-500/20 bg-slate-900/40 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Award className="w-3.5 h-3.5 text-yellow-400" />
              <span className="text-xs font-black uppercase tracking-wider text-yellow-300">Loyalty Progress</span>
            </div>
            <div className="text-2xl font-black font-mono text-yellow-400 mb-1">{customer.points.toLocaleString("vi-VN")} pts</div>
            {customer.membershipTier !== "platinum" && (
              <>
                <div className="text-[10px] text-slate-500 mb-2">
                  Cần thêm {Math.max(0, (
                    customer.membershipTier === "bronze" ? 2000 :
                    customer.membershipTier === "silver" ? 5000 : 10000
                  ) - customer.points).toLocaleString()} pts để lên {
                    customer.membershipTier === "bronze" ? "Silver" :
                    customer.membershipTier === "silver" ? "Gold" : "Platinum"
                  }
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, (customer.points / (
                        customer.membershipTier === "bronze" ? 2000 :
                        customer.membershipTier === "silver" ? 5000 : 10000
                      )) * 100)}%`,
                      background: "linear-gradient(90deg,#eab308,#f59e0b)"
                    }} />
                </div>
              </>
            )}
            {customer.membershipTier === "platinum" && (
              <div className="text-xs text-cyan-400 font-bold flex items-center gap-1">
                <Crown className="w-3.5 h-3.5" /> Hạng cao nhất — Platinum
              </div>
            )}
          </div>

          {/* membership expiry */}
          {customer.membership?.expiryDate && (
            <div className="rounded-xl border border-orange-500/30 bg-orange-500/5 p-3 flex items-center gap-3">
              <AlertTriangle className="w-4 h-4 text-orange-400 shrink-0" />
              <div>
                <div className="text-[10px] text-orange-400 uppercase tracking-widest">Hết hạn</div>
                <div className="text-sm font-bold text-white">{fmt(customer.membership.expiryDate)}</div>
              </div>
            </div>
          )}

          {/* quick actions */}
          <div className="rounded-2xl border border-slate-700/50 bg-slate-900/40 p-4">
            <div className="text-[9px] font-black uppercase tracking-[.2em] text-slate-600 mb-3">Thao tác nhanh</div>
            <div className="space-y-2">
              {[
                { label: "Nạp tiền ví", color: "text-cyan-400 border-cyan-500/40 hover:bg-cyan-500/10" },
                { label: "Gửi voucher", color: "text-yellow-400 border-yellow-500/40 hover:bg-yellow-500/10" },
                { label: "Ghi chú CRM",  color: "text-purple-400 border-purple-500/40 hover:bg-purple-500/10" },
              ].map(({ label, color }) => (
                <button key={label} className={`w-full py-2 rounded-xl border text-xs font-bold transition-all ${color}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
