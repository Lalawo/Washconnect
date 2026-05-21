import { useQuery } from "@tanstack/react-query";
import {
  Wrench, Users, CheckCircle2, Clock, Star, Phone,
  PlusCircle, ChevronRight, Zap, ShieldCheck
} from "lucide-react";
import { useLocation } from "wouter";

interface Technician {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  sessionsToday: number;
  status: "available" | "busy" | "offline";
  createdAt: string;
}

function useTechnicians() {
  return useQuery<Technician[]>({
    queryKey: ["technicians"],
    queryFn: async () => {
      const r = await fetch("/api/technicians", {
        headers: { Authorization: `Bearer ${localStorage.getItem("sw_token") ?? ""}` },
      });
      if (!r.ok) throw new Error("Failed");
      return r.json();
    },
  });
}

const MOCK_EXTRA: Partial<Record<number, { specialty: string; rating: number; shift: string }>> = {
  2: { specialty: "Rửa xe cao cấp, Phủ wax", rating: 4.8, shift: "Ca sáng 6:00–14:00" },
};

function Avatar({ name }: { name: string }) {
  const initials = name.split(" ").map(p => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
  return (
    <div className="w-9 h-9 rounded-full border-2 border-cyan-500/40 bg-cyan-500/10 flex items-center justify-center shrink-0">
      <span className="text-xs font-black text-cyan-400">{initials}</span>
    </div>
  );
}

export default function AdminTechniciansPage() {
  const [, navigate] = useLocation();
  const { data: techs = [], isLoading } = useTechnicians();

  const onDuty  = techs.filter(t => t.status === "available" || t.status === "busy").length;
  const busy    = techs.filter(t => t.status === "busy").length;
  const totalSessions = techs.reduce((a, t) => a + t.sessionsToday, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-1">Workshop Management</div>
          <h1 className="text-2xl font-black uppercase tracking-widest text-white">KỸ THUẬT VIÊN</h1>
        </div>
        <button className="flex items-center gap-2 px-4 py-2 rounded-xl text-black text-sm font-bold"
          style={{ background: "linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow: "0 0 20px rgba(6,182,212,.4)" }}>
          <PlusCircle className="w-4 h-4" /> Thêm KTV
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Tổng KTV",       value: techs.length, icon: Users,         color: "text-cyan-400",   border: "border-cyan-500/30",   glow: "rgba(6,182,212,.25)"  },
          { label: "Đang trực",      value: onDuty,       icon: CheckCircle2,  color: "text-green-400",  border: "border-green-500/30",  glow: "rgba(34,197,94,.25)"  },
          { label: "Đang làm việc",  value: busy,         icon: Zap,           color: "text-yellow-400", border: "border-yellow-500/30", glow: "rgba(234,179,8,.25)"  },
          { label: "Lượt hôm nay",   value: totalSessions,icon: Clock,         color: "text-purple-400", border: "border-purple-500/30", glow: "rgba(168,85,247,.25)" },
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

      {/* Table */}
      <div className="rounded-2xl border border-slate-800/60 overflow-hidden">
        <div className="grid text-[10px] font-black uppercase tracking-[.2em] text-slate-600 bg-slate-900/80 px-5 py-3 border-b border-slate-800/60"
          style={{ gridTemplateColumns: "2fr 1fr 1fr 1fr 80px 40px" }}>
          <span>Kỹ thuật viên</span>
          <span>Điện thoại</span>
          <span>Chuyên môn</span>
          <span>Ca làm việc</span>
          <span className="text-center">Lượt hôm nay</span>
          <span />
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-20 text-slate-600">
            <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mr-3" />Đang tải…
          </div>
        ) : techs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-600 gap-3">
            <Wrench className="w-10 h-10 opacity-30" />
            <div className="text-sm">Chưa có kỹ thuật viên nào</div>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/50">
            {techs.map((t, i) => {
              const extra = MOCK_EXTRA[t.id];
              return (
                <div key={t.id}
                  className={`grid items-center px-5 py-3.5 ${i % 2 === 0 ? "bg-slate-900/20" : ""}`}
                  style={{ gridTemplateColumns: "2fr 1fr 1fr 1fr 80px 40px" }}>
                  <div className="flex items-center gap-3">
                    <Avatar name={t.name} />
                    <div>
                      <div className="text-sm font-bold text-white">{t.name}</div>
                      <div className="flex items-center gap-1 mt-0.5">
                        {extra?.rating && (
                          <>
                            <Star className="w-2.5 h-2.5 text-yellow-400 fill-yellow-400" />
                            <span className="text-[10px] text-yellow-400 font-bold">{extra.rating}</span>
                          </>
                        )}
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-[9px] text-cyan-400 font-bold uppercase tracking-wide ml-1">
                          <ShieldCheck className="w-2 h-2" />KTV
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-sm text-slate-400 font-mono">
                    <Phone className="w-3 h-3 text-slate-600" />{t.phone}
                  </div>
                  <div className="text-xs text-slate-400 line-clamp-2 pr-2">{extra?.specialty ?? "Rửa xe tổng quát"}</div>
                  <div className="text-xs text-slate-400">{extra?.shift ?? "Ca tổng hợp"}</div>
                  <div className="text-center">
                    <span className={`text-sm font-black font-mono ${t.sessionsToday > 5 ? "text-green-400" : "text-slate-400"}`}>
                      {t.sessionsToday}
                    </span>
                  </div>
                  <div className="flex justify-end">
                    <ChevronRight className="w-4 h-4 text-slate-700" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
