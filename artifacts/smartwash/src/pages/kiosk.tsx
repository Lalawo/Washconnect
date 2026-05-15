import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { useGetMe, useGetWallet } from "@workspace/api-client-react";
import {
  Droplets, Clock, CloudSun, CheckCircle2, ScanLine,
  Wifi, ShieldCheck, Leaf, Zap, Phone, ChevronRight,
  QrCode, CreditCard, Wallet, Star, Car, Wind,
  Pause, Play, Square, Printer, ArrowRight,
  AlertTriangle, Gauge, FlaskConical, Timer, RotateCcw,
  LogOut, User
} from "lucide-react";

/* ─────────────────────────── types ─────────────────────────── */
type Screen = "select" | "self-service" | "auto-wash";

const SELF_MODES = [
  { id: "foam",    label: "FOAM",    sub: "Bọt tuyết",       icon: FlaskConical, color: "blue",   cost: 800  },
  { id: "water",   label: "WATER",   sub: "Nước áp lực",     icon: Droplets,     color: "cyan",   cost: 500  },
  { id: "wax",     label: "WAX",     sub: "Phủ bóng",        icon: Star,         color: "yellow", cost: 1200 },
  { id: "air",     label: "AIR",     sub: "Thổi khí",        icon: Wind,         color: "teal",   cost: 400  },
  { id: "vacuum",  label: "HÚT BỤI","sub": "Nội thất",      icon: Gauge,        color: "purple", cost: 600  },
];

const SELF_STEPS = [
  { id: "foam",   label: "FOAM",      sub: "Phun bọt tuyết" },
  { id: "water",  label: "RỬA ÁP LỰC",sub: "Nước áp lực cao" },
  { id: "wax",    label: "WAX",       sub: "Phủ bóng"       },
  { id: "rinse",  label: "XẢ SẠCH",  sub: "Nước sạch"      },
  { id: "air",    label: "THỔI KHÍ", sub: "Sấy khô"        },
  { id: "vacuum", label: "HÚT BỤI",  sub: "Vệ sinh nội thất" },
];

const AUTO_STEPS = [
  { label: "TIỀN RỬA", sub: "Foam pre-soak",    duration: 60  },
  { label: "RỬA CHỔI", sub: "Brush cleaning",   duration: 90  },
  { label: "XẢ SẠCH",  sub: "Pressure rinse",   duration: 60  },
  { label: "PHỦ WAX",  sub: "Wax coating",       duration: 75  },
  { label: "SẤY KHÔ",  sub: "Air dryer",         duration: 75  },
  { label: "HOÀN TẤT", sub: "Complete",          duration: 0   },
];

/* ─────────────────────────── utils ─────────────────────────── */
function useRealTimeClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id); }, []);
  return now;
}

function fmt(s: number) {
  const m = Math.floor(s / 60), sec = s % 60;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

/* ─────────────────────────── shared sidebar ─────────────────── */
const STEPS_SIDEBAR = ["Nhận diện xe","Chọn dịch vụ","Thanh toán","Tiến hành rửa","Hoàn tất"];

function Sidebar({ step, screen, userName, onLogout }: { step: number; screen: Screen; userName?: string; onLogout?: () => void }) {
  const now = useRealTimeClock();
  const icons = [ScanLine, Car, QrCode, Droplets, CheckCircle2];
  return (
    <div className="flex flex-col border-r border-cyan-900/40" style={{ background: "linear-gradient(180deg,#080c18 0%,#05080f 100%)" }}>
      <div className="px-5 pt-6 pb-4 border-b border-cyan-900/30">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center" style={{ boxShadow:"0 0 20px rgba(6,182,212,.3)" }}>
            <Droplets className="w-4 h-4 text-cyan-400" />
          </div>
          <div>
            <div className="font-black text-lg tracking-widest leading-none">SMART<span className="text-cyan-400">WASH</span></div>
            <div className="text-[9px] text-cyan-700 font-mono tracking-[.2em]">CAR WASH SYSTEM</div>
          </div>
        </div>
      </div>

      <div className="px-5 py-4 border-b border-cyan-900/30">
        <div className="text-4xl font-black font-mono tracking-wider text-cyan-300" style={{ textShadow:"0 0 18px rgba(6,182,212,.5)" }}>
          {now.toLocaleTimeString("vi-VN",{ hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false })}
        </div>
        <div className="text-xs text-slate-400 mt-0.5 capitalize">{now.toLocaleDateString("vi-VN",{ weekday:"long", day:"2-digit", month:"2-digit", year:"numeric" })}</div>
        <div className="flex items-center gap-2 mt-2 text-sm text-slate-300">
          <CloudSun className="w-4 h-4 text-yellow-400" />
          <span>28°C — Trời nắng</span>
        </div>
      </div>

      <div className="px-5 py-4 flex-1">
        <div className="text-[9px] font-bold text-cyan-700 uppercase tracking-[.2em] mb-3">Quy trình</div>
        <div className="flex flex-col gap-0.5">
          {STEPS_SIDEBAR.map((s, i) => {
            const done  = i < step;
            const active= i === step;
            const Icon  = icons[i];
            return (
              <div key={i} className="flex items-center gap-3 relative">
                {i < 4 && <div className={`absolute left-[15px] top-[30px] w-0.5 h-5 ${done?"bg-cyan-500":"bg-slate-700"}`} />}
                <div className={`w-8 h-8 rounded-full border-2 flex items-center justify-center shrink-0 z-10 transition-all ${done?"bg-cyan-500 border-cyan-500":active?"bg-cyan-500/20 border-cyan-400":"bg-slate-800 border-slate-700"}`}
                  style={active?{boxShadow:"0 0 14px rgba(6,182,212,.5)"}:{}}>
                  <Icon className={`w-3 h-3 ${done?"text-black":active?"text-cyan-400":"text-slate-600"}`} />
                </div>
                <span className={`text-sm py-2.5 font-semibold ${done?"text-cyan-400":active?"text-white":"text-slate-600"}`}>{s}</span>
                {active && <ChevronRight className="w-3.5 h-3.5 text-cyan-400 ml-auto animate-pulse" />}
              </div>
            );
          })}
        </div>
      </div>

      <div className="px-5 py-4 border-t border-cyan-900/30">
        {userName && (
          <div className="flex items-center gap-2 mb-3 px-2 py-2 rounded-xl bg-cyan-500/8 border border-cyan-900/40">
            <div className="w-7 h-7 rounded-full bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center shrink-0">
              <User className="w-3.5 h-3.5 text-cyan-400" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[9px] text-cyan-700 uppercase tracking-widest">Khách hàng</div>
              <div className="text-xs font-bold text-white truncate">{userName}</div>
            </div>
          </div>
        )}
        <div className="flex items-center gap-2 text-slate-400 text-xs">
          <Phone className="w-4 h-4 text-cyan-600" />
          <div>
            <div className="text-[9px] uppercase tracking-widest text-slate-600">Cần hỗ trợ?</div>
            <div className="text-cyan-400 font-mono font-bold text-sm mt-0.5">1900 1234</div>
          </div>
        </div>
        <div className="flex items-center justify-between mt-2">
          <div className="flex items-center gap-1">
            <Wifi className="w-3 h-3 text-green-400" />
            <span className="text-[9px] text-green-400 font-mono">ONLINE</span>
            <span className="mx-1 text-slate-700">•</span>
            <span className="text-[9px] text-slate-500 font-mono">v2.4.1</span>
          </div>
          {onLogout && (
            <button onClick={onLogout} className="flex items-center gap-1 text-[9px] text-slate-600 hover:text-red-400 transition-colors">
              <LogOut className="w-3 h-3" />
              Đăng xuất
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── service select screen ─────────────────────────── */
function ServiceSelectScreen({ onSelect, walletBalance, userName }: {
  onSelect: (s: "self-service"|"auto-wash") => void;
  walletBalance?: number;
  userName?: string;
}) {
  const fmtCurrency = (v?: number) => v != null ? `${v.toLocaleString("vi-VN")}đ` : "—";
  return (
    <div className="flex flex-col h-full">
      {/* header */}
      <div className="px-8 pt-7 pb-4 border-b border-slate-800/60">
        <div className="text-[11px] font-bold text-cyan-600 uppercase tracking-[.25em]">Bước 2 / 5 — Chọn dịch vụ</div>
        <h1 className="text-3xl font-black uppercase tracking-widest mt-1" style={{ textShadow:"0 0 30px rgba(6,182,212,.3)" }}>
          CHỌN DỊCH VỤ RỬA XE
        </h1>
        <p className="text-slate-400 text-sm mt-1">Vui lòng chọn loại hình dịch vụ phù hợp với bạn</p>
      </div>

      {/* cards row */}
      <div className="flex flex-1 gap-0">

        {/* left: 2 service cards */}
        <div className="flex-1 flex items-center gap-6 px-8 py-6">

          {/* Self-service card */}
          <button onClick={() => onSelect("self-service")} className="flex-1 flex flex-col rounded-3xl border-2 border-cyan-500/50 bg-gradient-to-br from-[#0a1628] to-[#060d1a] p-8 text-left group hover:border-cyan-400 transition-all duration-300 cursor-pointer"
            style={{ boxShadow:"0 0 40px rgba(6,182,212,.2)" }}>
            <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-3">Tự phục vụ</div>
            <div className="text-4xl font-black tracking-widest text-white mb-1">TỰ RỬA</div>
            <div className="text-cyan-400 text-lg font-semibold tracking-wider mb-6">SELF SERVICE</div>

            {/* car graphic */}
            <div className="flex justify-center mb-6">
              <div className="relative">
                <svg viewBox="0 0 280 120" className="w-56" fill="none">
                  <rect x="30" y="55" width="220" height="50" rx="8" fill="rgba(6,182,212,0.1)" stroke="rgba(6,182,212,0.4)" strokeWidth="1.5"/>
                  <rect x="65" y="22" width="155" height="42" rx="8" fill="rgba(6,182,212,0.08)" stroke="rgba(6,182,212,0.3)" strokeWidth="1.5"/>
                  <circle cx="85" cy="108" r="18" fill="rgba(6,182,212,0.1)" stroke="rgba(6,182,212,0.5)" strokeWidth="2"/>
                  <circle cx="195" cy="108" r="18" fill="rgba(6,182,212,0.1)" stroke="rgba(6,182,212,0.5)" strokeWidth="2"/>
                  {/* water gun person */}
                  <circle cx="15" cy="45" r="8" fill="rgba(6,182,212,0.3)" stroke="rgba(6,182,212,0.6)" strokeWidth="1"/>
                  <line x1="15" y1="53" x2="15" y2="75" stroke="rgba(6,182,212,0.5)" strokeWidth="2"/>
                  <line x1="15" y1="60" x2="30" y2="58" stroke="rgba(6,182,212,0.6)" strokeWidth="2"/>
                  <line x1="30" y1="58" x2="55" y2="65" stroke="rgba(6,182,212,0.8)" strokeWidth="2.5"/>
                  {[0,1,2,3,4].map(i => (
                    <circle key={i} cx={58+i*6} cy={62+i*2} r="2" fill="rgba(6,182,212,0.6)" style={{ animation:`pulseGlow ${0.5+i*0.1}s ease-in-out infinite alternate` }}/>
                  ))}
                </svg>
              </div>
            </div>

            <ul className="space-y-1.5 mb-7">
              {["Tự tay rửa xe theo ý muốn","Nhiều chế độ: Bọt tuyết, nước áp lực, wax, hút bụi, thổi khí…","Tính phí theo thời gian sử dụng"].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-slate-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 mt-2 shrink-0"/>
                  {f}
                </li>
              ))}
            </ul>

            <div className="rounded-2xl py-4 px-6 flex items-center justify-between font-black tracking-widest text-black text-lg group-hover:scale-[1.02] transition-transform"
              style={{ background:"linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow:"0 0 25px rgba(6,182,212,.5)" }}>
              <span>CHỌN TỰ RỬA</span>
              <ArrowRight className="w-5 h-5" />
            </div>
          </button>

          {/* Auto-wash card */}
          <button onClick={() => onSelect("auto-wash")} className="flex-1 flex flex-col rounded-3xl border-2 border-green-500/50 bg-gradient-to-br from-[#061a0c] to-[#05080f] p-8 text-left group hover:border-green-400 transition-all duration-300 cursor-pointer"
            style={{ boxShadow:"0 0 40px rgba(34,197,94,.15)" }}>
            <div className="text-[10px] font-bold text-green-600 uppercase tracking-[.25em] mb-3">Tự động hoàn toàn</div>
            <div className="text-4xl font-black tracking-widest text-white mb-1">RỬA TỰ ĐỘNG</div>
            <div className="text-green-400 text-lg font-semibold tracking-wider mb-6">AUTOMATIC WASH</div>

            {/* tunnel graphic */}
            <div className="flex justify-center mb-6">
              <div className="relative w-56 h-24">
                {/* tunnel */}
                <div className="absolute inset-0 rounded-xl border border-green-500/30 bg-green-500/5 overflow-hidden flex items-center">
                  <div className="absolute left-0 top-0 bottom-0 w-4 bg-gradient-to-r from-green-500/20 to-transparent"/>
                  <div className="absolute right-0 top-0 bottom-0 w-4 bg-gradient-to-l from-green-500/20 to-transparent"/>
                  {/* brushes */}
                  {[40,120,160].map(x => (
                    <div key={x} className="absolute top-1 bottom-1 w-2 bg-green-500/30 rounded-full" style={{ left:x, animation:"brushSpin 1.5s linear infinite" }}/>
                  ))}
                  {/* car */}
                  <svg viewBox="0 0 120 50" className="w-32 mx-auto" fill="none">
                    <rect x="10" y="22" width="100" height="22" rx="4" fill="rgba(34,197,94,0.15)" stroke="rgba(34,197,94,0.4)" strokeWidth="1"/>
                    <rect x="25" y="8" width="68" height="20" rx="4" fill="rgba(34,197,94,0.1)" stroke="rgba(34,197,94,0.3)" strokeWidth="1"/>
                    <circle cx="30" cy="46" r="7" fill="rgba(34,197,94,0.1)" stroke="rgba(34,197,94,0.5)" strokeWidth="1.5"/>
                    <circle cx="90" cy="46" r="7" fill="rgba(34,197,94,0.1)" stroke="rgba(34,197,94,0.5)" strokeWidth="1.5"/>
                  </svg>
                </div>
              </div>
            </div>

            <ul className="space-y-1.5 mb-7">
              {["Hệ thống rửa tự động 100%","Nhanh chóng – Tiện lợi – An toàn","Nhiều gói dịch vụ lựa chọn"].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-slate-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 mt-2 shrink-0"/>
                  {f}
                </li>
              ))}
            </ul>

            <div className="rounded-2xl py-4 px-6 flex items-center justify-between font-black tracking-widest text-black text-lg group-hover:scale-[1.02] transition-transform"
              style={{ background:"linear-gradient(135deg,#22c55e,#16a34a)", boxShadow:"0 0 25px rgba(34,197,94,.4)" }}>
              <span>CHỌN RỬA TỰ ĐỘNG</span>
              <ArrowRight className="w-5 h-5" />
            </div>
          </button>
        </div>

        {/* right: vehicle info panel */}
        <div className="w-64 flex flex-col border-l border-slate-800/60 p-5 gap-4">
          <div className="rounded-2xl border border-green-500/30 bg-green-500/5 p-4">
            <div className="text-[9px] text-slate-500 uppercase tracking-widest mb-2">Biển số xe</div>
            <div className="flex items-center justify-between mb-2">
              <div className="text-2xl font-black text-white tracking-wider">51H-123.45</div>
              <CheckCircle2 className="w-5 h-5 text-green-400" style={{ filter:"drop-shadow(0 0 6px #4ade80)" }} />
            </div>
            <div className="text-[9px] text-slate-500">Sedan • Trắng bạc</div>
          </div>

          <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-4">
            <div className="text-[9px] text-slate-500 uppercase tracking-widest mb-1">Số dư ví</div>
            <div className="text-3xl font-black text-cyan-400 font-mono" style={{ textShadow:"0 0 20px rgba(6,182,212,.5)" }}>{fmtCurrency(walletBalance)}</div>
          </div>

          <div>
            <div className="text-[9px] text-slate-500 uppercase tracking-widest mb-2">Thanh toán nhanh</div>
            <div className="grid grid-cols-3 gap-2">
              {[{ icon: Wallet, label: "Ví điện tử" }, { icon: CreditCard, label: "Thẻ" }, { icon: QrCode, label: "Tiền mặt" }].map(({ icon: Icon, label }) => (
                <div key={label} className="flex flex-col items-center gap-1 py-2.5 rounded-xl border border-slate-700 bg-slate-800/50 text-slate-400">
                  <Icon className="w-4 h-4" />
                  <span className="text-[9px]">{label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex-1 flex flex-col justify-end">
            <div className="rounded-xl border border-slate-700/50 bg-slate-800/30 p-3">
              <div className="text-[9px] text-slate-600 uppercase tracking-widest mb-1">Mã session</div>
              <div className="font-mono text-xs text-slate-400">SW-20260515-0042</div>
            </div>
          </div>
        </div>
      </div>

      {/* footer */}
      <div className="border-t border-slate-800/60 flex items-center justify-center gap-10 py-2" style={{ background:"#040610" }}>
        {[{icon:ShieldCheck,label:"An toàn",color:"text-green-400"},{icon:Droplets,label:"Tiết kiệm nước",color:"text-blue-400"},{icon:Zap,label:"Công nghệ AI",color:"text-yellow-400"},{icon:Leaf,label:"Thân thiện môi trường",color:"text-emerald-400"}].map(({icon:Icon,label,color})=>(
          <div key={label} className="flex items-center gap-2">
            <Icon className={`w-3.5 h-3.5 ${color}`}/>
            <span className="text-slate-500 text-xs">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────── self-service screen ─────────────────────────── */
function SelfServiceScreen({ onBack, walletBalance }: { onBack: () => void; walletBalance?: number }) {
  const fmtCurrency = (v?: number) => v != null ? `${v.toLocaleString("vi-VN")}đ` : "—";
  const [activeMode, setActiveMode] = useState<string>("foam");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [running, setRunning] = useState(true);
  const [completedSteps, setCompletedSteps] = useState<string[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval>|null>(null);

  const activeModeData = SELF_MODES.find(m => m.id === activeMode)!;
  const totalCost = Math.floor(elapsedSec / 60 * activeModeData.cost);

  useEffect(() => {
    if (running) {
      timerRef.current = setInterval(() => setElapsedSec(s => s + 1), 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [running]);

  const handleModeSelect = (id: string) => {
    if (activeMode && !completedSteps.includes(activeMode)) {
      setCompletedSteps(p => [...p, activeMode]);
    }
    setActiveMode(id);
    setElapsedSec(0);
  };

  const modeColors: Record<string, { glow: string; border: string; bg: string; text: string; btn: string }> = {
    foam:   { glow:"rgba(59,130,246,.5)",  border:"border-blue-500",   bg:"bg-blue-500/15",   text:"text-blue-400",   btn:"from-blue-600 to-blue-400" },
    water:  { glow:"rgba(6,182,212,.5)",   border:"border-cyan-500",   bg:"bg-cyan-500/15",   text:"text-cyan-400",   btn:"from-cyan-600 to-cyan-400"  },
    wax:    { glow:"rgba(234,179,8,.5)",   border:"border-yellow-500", bg:"bg-yellow-500/15", text:"text-yellow-400", btn:"from-yellow-600 to-yellow-400"},
    air:    { glow:"rgba(20,184,166,.5)",  border:"border-teal-500",   bg:"bg-teal-500/15",   text:"text-teal-400",   btn:"from-teal-600 to-teal-400"  },
    vacuum: { glow:"rgba(168,85,247,.5)",  border:"border-purple-500", bg:"bg-purple-500/15", text:"text-purple-400", btn:"from-purple-600 to-purple-400"},
  };
  const mc = modeColors[activeMode] || modeColors.foam;

  return (
    <div className="flex flex-col h-full">
      {/* header */}
      <div className="flex items-center gap-4 px-6 py-3 border-b border-slate-800/60 bg-[#060c1a]">
        <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800/60 border border-slate-700">
          <span className="text-[10px] text-slate-500 uppercase tracking-widest">Biển số</span>
          <span className="font-black text-white font-mono tracking-wider">51H-123.45</span>
        </div>
        <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800/60 border border-slate-700">
          <span className="text-[10px] text-slate-500 uppercase tracking-widest">Session</span>
          <span className="font-mono text-slate-300 text-sm">SW-0042</span>
        </div>
        <div className="flex items-center gap-2 px-4 py-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10">
          <Wallet className="w-4 h-4 text-cyan-400" />
          <span className="font-black text-cyan-400 font-mono">{fmtCurrency(walletBalance)}</span>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="text-xs text-slate-400 uppercase tracking-widest">Chế độ hiện tại</div>
          <div className={`px-4 py-1.5 rounded-xl border ${mc.border} ${mc.bg} ${mc.text} font-black text-sm tracking-widest`}
            style={{ boxShadow:`0 0 16px ${mc.glow}` }}>
            {activeModeData.label} — {activeModeData.sub}
          </div>
        </div>
        <button onClick={onBack} className="ml-2 px-4 py-2 rounded-xl border border-slate-700 text-slate-400 text-xs hover:border-slate-500 transition-all">
          THOÁT
        </button>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* left: steps + controls */}
        <div className="flex-1 flex flex-col px-6 py-4 gap-4">

          {/* horizontal workflow */}
          <div className="flex items-center gap-0">
            {SELF_STEPS.map((step, i) => {
              const done   = completedSteps.includes(step.id);
              const active = activeMode === step.id;
              return (
                <div key={step.id} className="flex items-center flex-1">
                  <div className={`flex-1 flex flex-col items-center gap-1 py-3 px-2 rounded-xl border transition-all duration-300 ${
                    active ? `border-cyan-500/70 bg-cyan-500/10` :
                    done   ? "border-green-500/40 bg-green-500/5" :
                    "border-slate-800 bg-slate-900/30"
                  }`} style={active ? { boxShadow:"0 0 20px rgba(6,182,212,.3)" } : {}}>
                    <div className={`w-9 h-9 rounded-full border-2 flex items-center justify-center ${
                      active ? "border-cyan-400 bg-cyan-500/20" :
                      done   ? "border-green-400 bg-green-500/15" :
                      "border-slate-700 bg-slate-800"
                    }`}>
                      {done
                        ? <CheckCircle2 className="w-4 h-4 text-green-400"/>
                        : <span className={`text-xs font-black ${active?"text-cyan-400":"text-slate-600"}`}>{i+1}</span>
                      }
                    </div>
                    <div className={`text-xs font-black tracking-wide ${active?"text-cyan-400":done?"text-green-400":"text-slate-600"}`}>{step.label}</div>
                    <div className={`text-[9px] ${active?"text-cyan-600":done?"text-green-700":"text-slate-700"}`}>{step.sub}</div>
                  </div>
                  {i < SELF_STEPS.length - 1 && <div className={`w-4 h-0.5 shrink-0 ${completedSteps.includes(SELF_STEPS[i+1].id)||activeMode===SELF_STEPS[i+1].id?"bg-cyan-700":"bg-slate-800"}`}/>}
                </div>
              );
            })}
          </div>

          {/* realtime + controls row */}
          <div className="flex gap-4 flex-1 min-h-0">

            {/* realtime metrics */}
            <div className="w-56 flex flex-col gap-3">
              <div className={`rounded-2xl border p-5 text-center ${mc.border} ${mc.bg}`} style={{ boxShadow:`0 0 25px ${mc.glow}` }}>
                <div className="text-xs text-slate-400 uppercase tracking-widest mb-1">ĐANG HOẠT ĐỘNG</div>
                <div className={`text-xl font-black ${mc.text} mb-1`}>{activeModeData.label}</div>
                <div className="text-slate-400 text-xs">{activeModeData.sub}</div>
                <div className="mt-3 text-5xl font-black font-mono text-white" style={{ textShadow:`0 0 20px ${mc.glow}` }}>{fmt(elapsedSec)}</div>
                <div className="text-xs text-slate-500 mt-1">THỜI GIAN ĐÃ DÙNG</div>
              </div>

              {/* metrics */}
              {[
                { label:"Chi phí/phút", value:`${activeModeData.cost.toLocaleString()}đ`, color:mc.text },
                { label:"Tổng tiền",    value:`${totalCost.toLocaleString()}đ`,            color:"text-white" },
                { label:"Áp suất nước", value:"8.5 bar",                                   color:"text-cyan-400" },
                { label:"Mức hóa chất", value:"72%",                                       color:"text-yellow-400" },
              ].map(({ label, value, color }) => (
                <div key={label} className="rounded-xl border border-slate-700/50 bg-slate-800/30 px-4 py-2.5 flex justify-between items-center">
                  <span className="text-xs text-slate-500">{label}</span>
                  <span className={`font-mono font-bold text-sm ${color}`}>{value}</span>
                </div>
              ))}

              {/* pause/resume */}
              <button onClick={() => setRunning(r => !r)}
                className="flex items-center justify-center gap-2 py-3 rounded-xl border border-slate-600 bg-slate-800/50 text-slate-300 hover:border-slate-500 transition-all text-sm font-bold">
                {running ? <><Pause className="w-4 h-4"/>TẠM DỪNG</> : <><Play className="w-4 h-4"/>TIẾP TỤC</>}
              </button>
            </div>

            {/* mode buttons grid */}
            <div className="flex-1 flex flex-col gap-3">
              <div className="text-xs text-slate-500 uppercase tracking-widest font-bold">Chọn chế độ rửa</div>
              <div className="grid grid-cols-3 gap-3 flex-1">
                {SELF_MODES.map(m => {
                  const Icon = m.icon;
                  const c = modeColors[m.id];
                  const isActive = activeMode === m.id;
                  return (
                    <button key={m.id} onClick={() => handleModeSelect(m.id)}
                      className={`rounded-2xl border-2 flex flex-col items-center justify-center gap-2 transition-all duration-200 font-black tracking-widest text-lg ${
                        isActive ? `${c.border} ${c.bg} ${c.text}` : "border-slate-700 bg-slate-900/50 text-slate-500 hover:border-slate-600"
                      }`}
                      style={isActive ? { boxShadow:`0 0 30px ${c.glow}` } : {}}>
                      <Icon className={`w-8 h-8 ${isActive ? c.text : "text-slate-600"}`}/>
                      <span>{m.label}</span>
                      <span className={`text-xs font-normal ${isActive ? "opacity-80" : "text-slate-700"}`}>{m.sub}</span>
                    </button>
                  );
                })}
                {/* STOP button */}
                <button className="rounded-2xl border-2 border-red-500/40 bg-red-500/10 flex flex-col items-center justify-center gap-2 text-red-400 hover:border-red-400 transition-all font-black tracking-widest text-lg"
                  onClick={onBack}>
                  <Square className="w-8 h-8"/>
                  <span>STOP</span>
                  <span className="text-xs font-normal opacity-70">Dừng hoàn toàn</span>
                </button>
              </div>

              {/* usage stats row */}
              <div className="flex gap-3">
                {[{ l:"Thời gian đã dùng", v:`00:${String(Math.floor(elapsedSec/60)).padStart(2,"0")}:${String(elapsedSec%60).padStart(2,"0")}` },
                  { l:"Chi phí/phút", v:`${activeModeData.cost.toLocaleString()}đ/phút` },
                  { l:"Tổng tiền hiện tại", v:`${totalCost.toLocaleString()}đ` }
                ].map(({ l, v }) => (
                  <div key={l} className="flex-1 rounded-xl border border-slate-700/50 bg-slate-800/30 px-4 py-2.5">
                    <div className="text-[9px] text-slate-500 uppercase tracking-widest">{l}</div>
                    <div className="font-mono font-bold text-white mt-0.5 text-sm">{v}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* usage instructions */}
            <div className="w-48 flex flex-col gap-3">
              <div className="text-xs text-slate-500 uppercase tracking-widest font-bold">Hướng dẫn sử dụng</div>
              <div className="flex-1 rounded-2xl border border-slate-700/50 bg-slate-800/20 p-4 space-y-4 text-sm text-slate-300">
                {["Giữ súng cách xe 20–30cm", "Phun đều từ trên xuống dưới", "Tránh phun trực tiếp vào kính", "Đổi chế độ bằng nút bên trái"].map((tip, i) => (
                  <div key={i} className="flex gap-3">
                    <span className="text-cyan-500 font-bold shrink-0">{i+1}</span>
                    <span className="text-slate-400 text-xs leading-relaxed">{tip}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* footer CTA */}
      <div className="flex items-center justify-between px-6 py-3 border-t border-slate-800/60 bg-[#040610]">
        <div className="text-sm text-slate-400">
          Tổng thời gian: <span className="font-mono font-bold text-white">{fmt(elapsedSec)}</span>
          <span className="mx-3 text-slate-700">•</span>
          Tổng tiền: <span className="font-mono font-bold text-cyan-400">{totalCost.toLocaleString()}đ</span>
        </div>
        <button className="px-10 py-3.5 rounded-2xl font-black text-black text-base tracking-widest flex items-center gap-3 hover:scale-[1.02] transition-transform"
          style={{ background:"linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow:"0 0 30px rgba(6,182,212,.5)" }}>
          <Droplets className="w-5 h-5"/>
          KẾT THÚC & THANH TOÁN
          <ArrowRight className="w-5 h-5"/>
        </button>
      </div>
    </div>
  );
}

/* ─────────────────────────── auto-wash screen ─────────────────────────── */
function AutoWashScreen({ onBack }: { onBack: () => void }) {
  const totalSec = AUTO_STEPS.reduce((a, s) => a + s.duration, 0);
  const [elapsed, setElapsed] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (done) return;
    const id = setInterval(() => setElapsed(s => {
      if (s >= totalSec - 1) { setDone(true); return totalSec; }
      return s + 1;
    }), 1000);
    return () => clearInterval(id);
  }, [done, totalSec]);

  let acc = 0;
  const activeStepIdx = AUTO_STEPS.findIndex(s => {
    if (elapsed < acc + s.duration) return true;
    acc += s.duration;
    return false;
  });
  const currentIdx = done ? AUTO_STEPS.length - 1 : (activeStepIdx >= 0 ? activeStepIdx : AUTO_STEPS.length - 1);

  let stepElapsed = elapsed;
  for (let i = 0; i < currentIdx && i < AUTO_STEPS.length - 1; i++) stepElapsed -= AUTO_STEPS[i].duration;
  const stepDur = AUTO_STEPS[currentIdx]?.duration || 1;
  const stepPct = done ? 100 : Math.min(100, (stepElapsed / stepDur) * 100);
  const remaining = Math.max(0, totalSec - elapsed);

  const carPos = Math.min(85, (elapsed / totalSec) * 85);

  return (
    <div className="flex flex-col h-full">
      {/* header */}
      <div className="flex items-center gap-4 px-6 py-3 border-b border-slate-800/60 bg-[#061a0c]">
        <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800/60 border border-slate-700">
          <span className="text-[10px] text-slate-500 uppercase tracking-widest">Biển số</span>
          <span className="font-black text-white font-mono tracking-wider">51H-123.45</span>
        </div>
        <div className="flex items-center gap-2 px-4 py-2 rounded-xl border border-green-500/30 bg-green-500/10">
          <span className="text-[10px] text-slate-500 uppercase tracking-widest">Gói dịch vụ</span>
          <span className="text-green-400 font-bold">TIÊU CHUẨN</span>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {!done ? (
            <div className="flex items-center gap-2 px-4 py-2 rounded-xl border border-green-500/50 bg-green-500/10">
              <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse"/>
              <span className="text-green-400 font-black tracking-widest text-sm">ĐANG RỬA</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 px-4 py-2 rounded-xl border border-cyan-500/50 bg-cyan-500/10">
              <CheckCircle2 className="w-4 h-4 text-cyan-400"/>
              <span className="text-cyan-400 font-black tracking-widest text-sm">HOÀN TẤT</span>
            </div>
          )}
        </div>
        <button onClick={onBack} className="ml-2 px-4 py-2 rounded-xl border border-slate-700 text-slate-400 text-xs hover:border-slate-500 transition-all">
          THOÁT
        </button>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* main */}
        <div className="flex-1 flex flex-col px-6 py-4 gap-4">

          {/* step workflow */}
          <div className="flex items-center gap-0">
            {AUTO_STEPS.map((step, i) => {
              const isDone   = i < currentIdx || done;
              const isActive = i === currentIdx && !done;
              return (
                <div key={step.label} className="flex items-center flex-1">
                  <div className={`flex-1 flex flex-col items-center gap-1 py-3 px-1 rounded-xl border transition-all duration-500 ${
                    isActive ? "border-green-500/70 bg-green-500/10" :
                    isDone   ? "border-green-600/30 bg-green-900/10" :
                    "border-slate-800 bg-slate-900/30"
                  }`} style={isActive ? { boxShadow:"0 0 22px rgba(34,197,94,.35)" } : {}}>
                    <div className={`w-9 h-9 rounded-full border-2 flex items-center justify-center transition-all ${
                      isActive ? "border-green-400 bg-green-500/20" :
                      isDone   ? "border-green-600 bg-green-900/20" :
                      "border-slate-700 bg-slate-800"
                    }`}>
                      {isDone
                        ? <CheckCircle2 className="w-4 h-4 text-green-500"/>
                        : <span className={`text-xs font-black ${isActive?"text-green-400":"text-slate-600"}`}>{i+1}</span>
                      }
                    </div>
                    <div className={`text-xs font-black tracking-wide text-center ${isActive?"text-green-400":isDone?"text-green-600":"text-slate-600"}`}>{step.label}</div>
                    <div className={`text-[9px] text-center ${isActive?"text-green-700":isDone?"text-green-900":"text-slate-700"}`}>{step.sub}</div>
                  </div>
                  {i < AUTO_STEPS.length - 1 && (
                    <div className="w-3 h-0.5 shrink-0 relative overflow-hidden">
                      <div className={`absolute inset-0 ${isDone?"bg-green-600":"bg-slate-800"}`}/>
                      {isActive && <div className="absolute inset-0 bg-green-400 animate-pulse"/>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* tunnel animation + active step info */}
          <div className="flex gap-4 flex-1 min-h-0">

            {/* tunnel */}
            <div className="flex-1 flex flex-col gap-3">
              <div className="text-xs text-slate-500 uppercase tracking-widest font-bold">
                BƯỚC HIỆN TẠI: <span className="text-green-400">{AUTO_STEPS[currentIdx]?.label}</span>
              </div>

              {/* tunnel visual */}
              <div className="flex-1 rounded-2xl border border-green-500/20 bg-black/50 relative overflow-hidden"
                style={{ boxShadow:"inset 0 0 40px rgba(34,197,94,.05)" }}>
                {/* grid bg */}
                <div className="absolute inset-0 opacity-10" style={{ backgroundImage:"repeating-linear-gradient(90deg,rgba(34,197,94,0.3) 0,rgba(34,197,94,0.3) 1px,transparent 1px,transparent 60px),repeating-linear-gradient(0deg,rgba(34,197,94,0.3) 0,rgba(34,197,94,0.3) 1px,transparent 1px,transparent 60px)" }}/>

                {/* tunnel walls */}
                <div className="absolute top-0 left-0 right-0 h-8 bg-gradient-to-b from-green-900/30 to-transparent"/>
                <div className="absolute bottom-0 left-0 right-0 h-8 bg-gradient-to-t from-green-900/30 to-transparent"/>

                {/* conveyor belt lines */}
                <div className="absolute bottom-6 left-0 right-0 h-2 opacity-30" style={{ backgroundImage:"repeating-linear-gradient(90deg,rgba(34,197,94,0.8) 0,rgba(34,197,94,0.8) 20px,transparent 20px,transparent 40px)", animation:"conveyorMove 1s linear infinite" }}/>

                {/* brushes (shown during step 1) */}
                {currentIdx === 1 && !done && [25,50,75].map(pct => (
                  <div key={pct} className="absolute top-4 bottom-4 w-3 bg-gradient-to-b from-green-400/40 via-green-400/20 to-green-400/40 rounded-full"
                    style={{ left:`${pct}%`, animation:"brushSpin 0.8s ease-in-out infinite alternate" }}/>
                ))}

                {/* water spray (step 2 / rinse) */}
                {(currentIdx === 2) && !done && (
                  <div className="absolute inset-0 pointer-events-none">
                    {[20,40,60,80].map(x => (
                      <div key={x} className="absolute top-0 w-0.5 bg-gradient-to-b from-cyan-400/60 to-transparent" style={{ left:`${x}%`, height:`${40+Math.random()*30}%`, animation:"waterDrop 0.6s ease-in-out infinite alternate" }}/>
                    ))}
                  </div>
                )}

                {/* car SVG moving */}
                <div className="absolute" style={{ left:`${carPos}%`, top:"50%", transform:"translateY(-50%)", transition:"left 1s linear" }}>
                  <svg viewBox="0 0 160 70" className="w-40" fill="none">
                    <rect x="15" y="30" width="130" height="30" rx="6" fill="rgba(34,197,94,0.15)" stroke="rgba(34,197,94,0.5)" strokeWidth="1.5"/>
                    <rect x="35" y="10" width="90" height="28" rx="6" fill="rgba(34,197,94,0.1)" stroke="rgba(34,197,94,0.3)" strokeWidth="1.5"/>
                    <circle cx="40" cy="62" r="11" fill="rgba(34,197,94,0.1)" stroke="rgba(34,197,94,0.5)" strokeWidth="2"/>
                    <circle cx="120" cy="62" r="11" fill="rgba(34,197,94,0.1)" stroke="rgba(34,197,94,0.5)" strokeWidth="2"/>
                    <rect x="40" y="14" width="35" height="18" rx="3" fill="rgba(34,197,94,0.07)" stroke="rgba(34,197,94,0.2)" strokeWidth="1"/>
                    <rect x="85" y="14" width="35" height="18" rx="3" fill="rgba(34,197,94,0.07)" stroke="rgba(34,197,94,0.2)" strokeWidth="1"/>
                  </svg>
                </div>

                {/* progress bar inside tunnel */}
                <div className="absolute bottom-2 left-4 right-4">
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full rounded-full bg-green-400 transition-all duration-1000" style={{ width:`${(elapsed/totalSec)*100}%`, boxShadow:"0 0 10px rgba(34,197,94,.6)" }}/>
                  </div>
                </div>

                {/* active step label */}
                <div className="absolute top-4 left-4 flex items-center gap-2 bg-black/60 backdrop-blur-sm border border-green-500/30 rounded-full px-3 py-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse"/>
                  <span className="text-green-400 font-mono text-xs font-bold tracking-widest">
                    {done ? "HOÀN TẤT" : `ĐANG ${AUTO_STEPS[currentIdx]?.label}`}
                  </span>
                </div>

                {/* step progress bar */}
                {!done && currentIdx < AUTO_STEPS.length - 1 && (
                  <div className="absolute top-4 right-4 flex items-center gap-2 bg-black/60 backdrop-blur-sm border border-slate-700 rounded-full px-3 py-1.5">
                    <span className="text-slate-400 text-xs font-mono">{Math.round(stepPct)}%</span>
                  </div>
                )}
              </div>

              {/* step progress bar full width */}
              {!done && (
                <div>
                  <div className="flex justify-between text-[10px] text-slate-500 mb-1">
                    <span className="uppercase tracking-widest">{AUTO_STEPS[currentIdx]?.label} — {AUTO_STEPS[currentIdx]?.sub}</span>
                    <span className="font-mono">{Math.round(stepPct)}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full rounded-full transition-all duration-1000" style={{ width:`${stepPct}%`, background:"linear-gradient(90deg,#16a34a,#22c55e)", boxShadow:"0 0 12px rgba(34,197,94,.5)" }}/>
                  </div>
                </div>
              )}
            </div>

            {/* right column: timer + instructions */}
            <div className="w-56 flex flex-col gap-3">
              {/* timer */}
              <div className="rounded-2xl border border-green-500/40 bg-green-500/8 p-5 text-center" style={{ boxShadow:"0 0 25px rgba(34,197,94,.2)" }}>
                <div className="text-xs text-slate-500 uppercase tracking-widest mb-1">{done ? "Đã hoàn thành" : "Thời gian còn lại"}</div>
                <div className="text-5xl font-black font-mono text-white mt-1" style={{ textShadow:"0 0 20px rgba(34,197,94,.5)" }}>
                  {fmt(remaining)}
                </div>
                <div className="mt-3 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-1000" style={{ width:`${(elapsed/totalSec)*100}%`, background:"linear-gradient(90deg,#16a34a,#22c55e)" }}/>
                </div>
              </div>

              {/* info */}
              {[{ l:"Gói dịch vụ", v:"Tiêu Chuẩn" }, { l:"Thời gian dự kiến", v:"~10 phút" }, { l:"Chi phí", v:"90,000đ" }].map(({ l, v }) => (
                <div key={l} className="rounded-xl border border-slate-700/50 bg-slate-800/30 px-4 py-2.5 flex justify-between items-center">
                  <span className="text-xs text-slate-500">{l}</span>
                  <span className="font-bold text-white text-sm">{v}</span>
                </div>
              ))}

              {/* safety instructions */}
              <div className="rounded-2xl border border-orange-500/30 bg-orange-500/5 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <AlertTriangle className="w-4 h-4 text-orange-400"/>
                  <span className="text-orange-400 font-bold text-xs uppercase tracking-widest">Hướng dẫn an toàn</span>
                </div>
                <ul className="space-y-2">
                  {["Vui lòng về số N", "Không đạp thắng", "Không mở cửa xe", "Không ra khỏi xe"].map(tip => (
                    <li key={tip} className="flex items-center gap-2 text-xs text-slate-300">
                      <span className="w-1 h-1 rounded-full bg-orange-400 shrink-0"/>
                      {tip}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* footer */}
      <div className="flex items-center justify-between px-6 py-3 border-t border-slate-800/60 bg-[#040610]">
        <div className="text-sm text-slate-400">
          {done ? "✓ Xe đã được rửa sạch. Cảm ơn quý khách!" : <>Đang xử lý bước <span className="text-green-400 font-bold">{AUTO_STEPS[currentIdx]?.label}</span> — vui lòng chờ trong xe</>}
        </div>
        <div className="flex gap-3">
          <button className="px-8 py-3 rounded-2xl border border-slate-600 bg-slate-800/50 text-slate-300 font-bold tracking-wider flex items-center gap-2 hover:border-slate-500 transition-all">
            <Printer className="w-4 h-4"/> IN HÓA ĐƠN
          </button>
          <button className="px-10 py-3 rounded-2xl font-black text-black text-sm tracking-widest flex items-center gap-2 hover:scale-[1.02] transition-transform"
            style={{ background:"linear-gradient(135deg,#22c55e,#16a34a)", boxShadow:"0 0 25px rgba(34,197,94,.45)" }}>
            <CheckCircle2 className="w-5 h-5"/>
            KẾT THÚC
            <ArrowRight className="w-4 h-4"/>
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── root kiosk ─────────────────────────── */
const SIDEBAR_STEP: Record<Screen, number> = { select: 1, "self-service": 3, "auto-wash": 3 };

export default function KioskPage() {
  const [screen, setScreen] = useState<Screen>("select");
  const [transitioning, setTransitioning] = useState(false);
  const [, setLocation] = useLocation();

  const { data: user } = useGetMe({ query: { retry: false } });
  const { data: wallet } = useGetWallet({ query: { retry: false, enabled: !!user } });

  const walletBalance = wallet?.balance ?? undefined;
  const userName = user?.name ?? undefined;

  const handleLogout = useCallback(() => {
    localStorage.removeItem("sw_token");
    setLocation("/login");
  }, [setLocation]);

  const navigate = useCallback((to: Screen) => {
    setTransitioning(true);
    setTimeout(() => {
      setScreen(to);
      setTransitioning(false);
    }, 300);
  }, []);

  return (
    <div className="w-screen h-screen bg-[#05080f] text-white overflow-hidden select-none" style={{ fontFamily:"'Inter','SF Pro Display',system-ui,sans-serif" }}>
      <style>{`
        @keyframes brushSpin { 0%{transform:scaleX(1) skewY(-5deg)} 100%{transform:scaleX(1.3) skewY(5deg)} }
        @keyframes conveyorMove { 0%{background-position:0 0} 100%{background-position:40px 0} }
        @keyframes waterDrop { 0%{opacity:.3;height:30%} 100%{opacity:.8;height:60%} }
        @keyframes pulseGlow { 0%,100%{opacity:.4} 50%{opacity:1} }
        @keyframes slideIn { from{opacity:0;transform:translateX(32px)} to{opacity:1;transform:translateX(0)} }
        .screen-enter { animation: slideIn .3s ease-out forwards; }
      `}</style>

      <div className="w-full h-full grid" style={{ gridTemplateColumns:"220px 1fr" }}>
        <Sidebar step={SIDEBAR_STEP[screen]} screen={screen} userName={userName} onLogout={user ? handleLogout : undefined} />

        <div key={screen} className={`screen-enter overflow-hidden flex flex-col ${transitioning ? "opacity-0" : ""}`}
          style={{ transition:"opacity .15s ease" }}>
          {screen === "select" && (
            <ServiceSelectScreen onSelect={s => navigate(s)} walletBalance={walletBalance} userName={userName} />
          )}
          {screen === "self-service" && (
            <SelfServiceScreen onBack={() => navigate("select")} walletBalance={walletBalance} />
          )}
          {screen === "auto-wash" && (
            <AutoWashScreen onBack={() => navigate("select")} />
          )}
        </div>
      </div>
    </div>
  );
}
