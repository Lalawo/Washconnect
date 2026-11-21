import { useState, useEffect, useRef, useCallback } from "react";
import { useClerk } from "@clerk/react";
import {
  getGetMeQueryKey,
  getGetWalletQueryKey,
  useGetMe,
  useGetWallet,
} from "@workspace/api-client-react";
import { basePath } from "@/auth/clerk";
import {
  Droplets, CloudSun, CheckCircle2, ScanLine,
  Wifi, ShieldCheck, Leaf, Zap, Phone, ChevronRight,
  QrCode, CreditCard, Wallet, Star, Wind,
  Pause, Play, Square, Printer, ArrowRight,
  AlertTriangle, Gauge, FlaskConical, LogOut, User,
  Camera, RefreshCw, CheckCheck, Clock, Ban, Bike,
  Banknote, Smartphone
} from "lucide-react";

/* ─────────────────────────── types ─────────────────────────── */
type Screen = "plate" | "select" | "payment" | "self-service" | "auto-wash";
type ServiceType = "self-service" | "auto-wash";
type AutoPackage = "standard" | "premium";

const SELF_MODES = [
  { id: "foam",   label: "FOAM",    sub: "Bọt tuyết",   icon: FlaskConical, cost: 800  },
  { id: "water",  label: "WATER",   sub: "Nước áp lực", icon: Droplets,     cost: 500  },
  { id: "wax",    label: "WAX",     sub: "Phủ bóng",    icon: Star,         cost: 1200 },
  { id: "air",    label: "AIR",     sub: "Thổi khí",    icon: Wind,         cost: 400  },
  { id: "vacuum", label: "HÚT BỤI",sub: "Nội thất",     icon: Gauge,        cost: 600  },
];

const SELF_STEPS = [
  { id: "foam",   label: "FOAM",       sub: "Phun bọt tuyết"   },
  { id: "water",  label: "RỬA ÁP LỰC",sub: "Nước áp lực cao"  },
  { id: "wax",    label: "WAX",        sub: "Phủ bóng"         },
  { id: "rinse",  label: "XẢ SẠCH",   sub: "Nước sạch"        },
  { id: "air",    label: "THỔI KHÍ",  sub: "Sấy khô"          },
  { id: "vacuum", label: "HÚT BỤI",   sub: "Vệ sinh nội thất" },
];

const AUTO_STEPS = [
  { label: "TIỀN RỬA", sub: "Foam pre-soak",  duration: 60 },
  { label: "RỬA CHỔI", sub: "Brush cleaning", duration: 90 },
  { label: "XẢ SẠCH",  sub: "Pressure rinse", duration: 60 },
  { label: "PHỦ WAX",  sub: "Wax coating",    duration: 75 },
  { label: "SẤY KHÔ",  sub: "Air dryer",      duration: 75 },
  { label: "HOÀN TẤT", sub: "Complete",       duration: 0  },
];

const AUTO_PACKAGES: Record<AutoPackage, { label: string; price: number; color: string; border: string; badge: string }> = {
  standard: { label: "Tiêu Chuẩn",  price: 60000,  color: "text-cyan-400",  border: "border-cyan-500/50",  badge: "bg-cyan-500/15"  },
  premium:  { label: "Cao Cấp",     price: 90000,  color: "text-yellow-400",border: "border-yellow-500/50",badge: "bg-yellow-500/10" },
};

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

function fmtCurrency(v?: number) {
  return v != null ? `${v.toLocaleString("vi-VN")}đ` : "—";
}

/* ─────────────────────────── fake QR code SVG ─────────────────────────── */
function QRCodeSVG({ value, size = 200 }: { value: string; size?: number }) {
  // A deterministic fake-QR pattern seeded by string hash
  const hash = value.split("").reduce((a, c) => ((a << 5) - a) + c.charCodeAt(0), 0);
  const cells = 21;
  const cell = size / cells;
  const filled = (r: number, c: number) => {
    // fixed finder patterns
    if ((r < 8 && c < 8) || (r < 8 && c >= cells - 8) || (r >= cells - 8 && c < 8)) return true;
    // timing pattern
    if (r === 6 || c === 6) return (r + c) % 2 === 0;
    // pseudo-random data
    const n = Math.abs((hash ^ (r * 1234567 + c * 7654321)) * (r + 1) * (c + 1));
    return n % 3 !== 0;
  };
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
      <rect width={size} height={size} fill="white" rx="4"/>
      {Array.from({ length: cells }, (_, r) =>
        Array.from({ length: cells }, (_, c) =>
          filled(r, c)
            ? <rect key={`${r}-${c}`} x={c * cell + 1} y={r * cell + 1} width={cell - 1} height={cell - 1} fill="#0f172a"/>
            : null
        )
      )}
    </svg>
  );
}

/* ─────────────────────────── shared sidebar ─────────────────── */
const STEPS_SIDEBAR = ["Nhận diện xe", "Chọn dịch vụ", "Thanh toán", "Tiến hành rửa", "Hoàn tất"];
const SIDEBAR_STEP: Record<Screen, number> = {
  plate: 0, select: 1, payment: 2, "self-service": 3, "auto-wash": 3,
};

function Sidebar({ screen, userName, onLogout }: { screen: Screen; userName?: string; onLogout?: () => void }) {
  const now = useRealTimeClock();
  const step = SIDEBAR_STEP[screen];
  const icons = [Camera, QrCode, Banknote, Droplets, CheckCircle2];

  return (
    <div className="flex flex-col border-r border-cyan-900/40" style={{ background: "linear-gradient(180deg,#080c18 0%,#05080f 100%)" }}>
      <div className="px-5 pt-6 pb-4 border-b border-cyan-900/30">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center" style={{ boxShadow:"0 0 20px rgba(6,182,212,.3)" }}>
            <Bike className="w-4 h-4 text-cyan-400" />
          </div>
          <div>
            <div className="font-black text-lg tracking-widest leading-none">SMART<span className="text-cyan-400">WASH</span></div>
            <div className="text-[9px] text-cyan-700 font-mono tracking-[.2em]">MOTO WASH SYSTEM</div>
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
            const done   = i < step;
            const active = i === step;
            const Icon   = icons[i];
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

/* ─────────────────────────── 1. plate recognition screen ─────────────────────────── */
type ScanPhase = "scanning" | "detected" | "manual";

function PlateScreen({ onConfirm, walletBalance }: { onConfirm: (plate: string) => void; walletBalance?: number }) {
  const [phase, setPhase] = useState<ScanPhase>("scanning");
  const [plate, setPlate] = useState("");
  const [detectedPlate] = useState("51H1-123.45");
  const [manualInput, setManualInput] = useState("");
  const [scanPct, setScanPct] = useState(0);

  useEffect(() => {
    if (phase !== "scanning") return;
    const id = setInterval(() => {
      setScanPct(p => {
        if (p >= 100) { clearInterval(id); setPhase("detected"); setPlate(detectedPlate); return 100; }
        return p + 2;
      });
    }, 60);
    return () => clearInterval(id);
  }, [phase, detectedPlate]);

  const handleManualConfirm = () => {
    if (manualInput.trim()) { setPlate(manualInput.trim()); setPhase("detected"); }
  };

  return (
    <div className="flex flex-col h-full">
      {/* header */}
      <div className="px-8 pt-6 pb-4 border-b border-slate-800/60">
        <div className="text-[11px] font-bold text-cyan-600 uppercase tracking-[.25em]">Bước 1 / 5 — Nhận diện xe</div>
        <h1 className="text-3xl font-black uppercase tracking-widest mt-1" style={{ textShadow:"0 0 30px rgba(6,182,212,.3)" }}>
          NHẬN DIỆN BIỂN SỐ XE MÁY
        </h1>
        <p className="text-slate-400 text-sm mt-1">Camera AI tự động nhận diện biển số xe — vui lòng đặt xe trước cảm biến</p>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* main area */}
        <div className="flex-1 flex flex-col items-center justify-center px-8 py-6 gap-6">

          {/* camera viewfinder */}
          <div className="relative w-[480px] h-[300px] rounded-2xl overflow-hidden border border-cyan-500/30 bg-black/80"
            style={{ boxShadow:"0 0 40px rgba(6,182,212,.15)" }}>
            {/* grid overlay */}
            <div className="absolute inset-0 opacity-10"
              style={{ backgroundImage:"repeating-linear-gradient(90deg,rgba(6,182,212,0.6) 0,rgba(6,182,212,0.6) 1px,transparent 1px,transparent 32px),repeating-linear-gradient(0deg,rgba(6,182,212,0.6) 0,rgba(6,182,212,0.6) 1px,transparent 1px,transparent 32px)" }}/>

            {/* scanning line */}
            {phase === "scanning" && (
              <div className="absolute left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-cyan-400 to-transparent"
                style={{ top:`${scanPct}%`, boxShadow:"0 0 12px rgba(6,182,212,.9)", transition:"top .06s linear" }}/>
            )}

            {/* corner markers */}
            {[["top-3 left-3","border-t-2 border-l-2"],["top-3 right-3","border-t-2 border-r-2"],["bottom-3 left-3","border-b-2 border-l-2"],["bottom-3 right-3","border-b-2 border-r-2"]].map(([pos, border]) => (
              <div key={pos} className={`absolute w-6 h-6 ${pos} ${border} border-cyan-400`} style={{ borderRadius:3 }}/>
            ))}

            {/* motorbike silhouette */}
            <div className="absolute inset-0 flex items-center justify-center">
              <svg viewBox="0 0 300 140" className="w-72 opacity-30" fill="none">
                <ellipse cx="70" cy="100" rx="32" ry="32" stroke="rgba(6,182,212,0.8)" strokeWidth="2"/>
                <ellipse cx="230" cy="100" rx="32" ry="32" stroke="rgba(6,182,212,0.8)" strokeWidth="2"/>
                <path d="M70 68 L100 40 L180 40 L220 68" stroke="rgba(6,182,212,0.6)" strokeWidth="2.5" strokeLinecap="round"/>
                <path d="M100 40 L110 20 L160 20 L170 40" stroke="rgba(6,182,212,0.5)" strokeWidth="2" strokeLinecap="round"/>
                <line x1="70" y1="68" x2="230" y2="68" stroke="rgba(6,182,212,0.4)" strokeWidth="2"/>
                <rect x="100" y="85" width="100" height="28" rx="4" fill="rgba(6,182,212,0.12)" stroke="rgba(6,182,212,0.6)" strokeWidth="1.5"/>
                <text x="150" y="105" textAnchor="middle" fill="rgba(6,182,212,0.8)" fontSize="12" fontWeight="bold" fontFamily="monospace">
                  {phase === "detected" ? plate : "_ _ - _ _ _ . _ _"}
                </text>
              </svg>
            </div>

            {/* status overlay */}
            <div className="absolute bottom-3 left-0 right-0 flex justify-center">
              {phase === "scanning" && (
                <div className="flex items-center gap-2 bg-black/70 backdrop-blur-sm border border-cyan-500/30 rounded-full px-4 py-1.5">
                  <RefreshCw className="w-3 h-3 text-cyan-400 animate-spin" />
                  <span className="text-cyan-400 font-mono text-xs tracking-widest">ĐANG QUÉT... {scanPct}%</span>
                </div>
              )}
              {phase === "detected" && (
                <div className="flex items-center gap-2 bg-green-500/20 backdrop-blur-sm border border-green-500/50 rounded-full px-4 py-1.5"
                  style={{ boxShadow:"0 0 16px rgba(34,197,94,.4)" }}>
                  <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />
                  <span className="text-green-400 font-mono text-xs tracking-widest font-bold">NHẬN DIỆN THÀNH CÔNG</span>
                </div>
              )}
            </div>
          </div>

          {/* detected plate or manual entry */}
          {phase === "detected" && (
            <div className="flex flex-col items-center gap-3 w-full max-w-sm">
              <div className="text-xs text-slate-500 uppercase tracking-widest">Biển số xe đã nhận diện</div>
              <div className="w-full rounded-2xl border-2 border-green-500/60 bg-green-500/8 px-8 py-4 text-center"
                style={{ boxShadow:"0 0 30px rgba(34,197,94,.2)" }}>
                <div className="text-4xl font-black font-mono tracking-[.3em] text-white" style={{ textShadow:"0 0 20px rgba(34,197,94,.5)" }}>
                  {plate}
                </div>
                <div className="text-xs text-slate-500 mt-1">Xe máy • Đã xác nhận</div>
              </div>
              <div className="flex gap-3 w-full">
                <button onClick={() => { setPhase("scanning"); setScanPct(0); }}
                  className="flex-1 py-3 rounded-xl border border-slate-700 text-slate-400 text-sm font-bold hover:border-slate-500 transition-all flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4" /> Quét lại
                </button>
                <button onClick={() => onConfirm(plate)}
                  className="flex-1 py-3 rounded-xl font-black text-black text-sm tracking-widest flex items-center justify-center gap-2 hover:scale-[1.02] transition-transform"
                  style={{ background:"linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow:"0 0 25px rgba(6,182,212,.5)" }}>
                  Xác nhận & tiếp tục <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {phase === "manual" && (
            <div className="flex flex-col items-center gap-3 w-full max-w-sm">
              <div className="text-xs text-slate-400 uppercase tracking-widest">Nhập biển số thủ công</div>
              <div className="flex gap-2 w-full">
                <input
                  value={manualInput}
                  onChange={e => setManualInput(e.target.value.toUpperCase())}
                  placeholder="VD: 51H1-123.45"
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-3 text-white font-mono text-lg tracking-widest placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
                />
                <button onClick={handleManualConfirm}
                  className="px-5 rounded-xl font-black text-black tracking-widest"
                  style={{ background:"linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow:"0 0 20px rgba(6,182,212,.4)" }}>
                  OK
                </button>
              </div>
              <button onClick={() => setPhase("scanning")}
                className="text-xs text-slate-500 hover:text-cyan-400 transition-colors">
                ← Quay lại quét camera
              </button>
            </div>
          )}

          {phase === "scanning" && (
            <button onClick={() => setPhase("manual")}
              className="text-xs text-slate-600 hover:text-slate-400 transition-colors underline underline-offset-4">
              Không nhận diện được? Nhập thủ công
            </button>
          )}
        </div>

        {/* right panel */}
        <div className="w-60 flex flex-col border-l border-slate-800/60 p-5 gap-4">
          <div className="rounded-2xl border border-slate-700/50 bg-slate-800/30 p-4 text-center">
            <Camera className="w-10 h-10 text-cyan-500/50 mx-auto mb-2" />
            <div className="text-xs text-slate-500">Camera AI</div>
            <div className="text-xs text-green-400 font-mono mt-1 flex items-center justify-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse"/> HOẠT ĐỘNG
            </div>
          </div>

          {walletBalance != null && (
            <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-4">
              <div className="text-[9px] text-slate-500 uppercase tracking-widest mb-1">Số dư ví</div>
              <div className="text-2xl font-black text-cyan-400 font-mono">{fmtCurrency(walletBalance)}</div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-700/50 bg-slate-800/20 p-4 flex-1">
            <div className="text-[9px] text-slate-500 uppercase tracking-widest mb-3">Lưu ý</div>
            <ul className="space-y-2 text-xs text-slate-400">
              {["Đặt xe thẳng trước cảm biến","Ánh sáng đủ để camera nhận diện","Biển số sạch, không bị che khuất"].map(t => (
                <li key={t} className="flex gap-2"><span className="text-cyan-500 shrink-0">•</span>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="border-t border-slate-800/60 flex items-center justify-center gap-10 py-2" style={{ background:"#040610" }}>
        {[{icon:ShieldCheck,label:"Camera AI",color:"text-cyan-400"},{icon:Droplets,label:"Tiết kiệm nước",color:"text-blue-400"},{icon:Zap,label:"Công nghệ mới",color:"text-yellow-400"},{icon:Leaf,label:"Thân thiện môi trường",color:"text-emerald-400"}].map(({icon:Icon,label,color})=>(
          <div key={label} className="flex items-center gap-2">
            <Icon className={`w-3.5 h-3.5 ${color}`}/><span className="text-slate-500 text-xs">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────── 2. service select screen ─────────────────────────── */
function ServiceSelectScreen({ plate, onSelect, walletBalance }: {
  plate: string;
  onSelect: (s: ServiceType, pkg?: AutoPackage) => void;
  walletBalance?: number;
}) {
  const [autoPkg, setAutoPkg] = useState<AutoPackage>("standard");

  return (
    <div className="flex flex-col h-full">
      <div className="px-8 pt-6 pb-4 border-b border-slate-800/60 flex items-center justify-between">
        <div>
          <div className="text-[11px] font-bold text-cyan-600 uppercase tracking-[.25em]">Bước 2 / 5 — Chọn dịch vụ</div>
          <h1 className="text-3xl font-black uppercase tracking-widest mt-1" style={{ textShadow:"0 0 30px rgba(6,182,212,.3)" }}>
            CHỌN DỊCH VỤ RỬA XE MÁY
          </h1>
        </div>
        <div className="flex items-center gap-3 px-5 py-3 rounded-2xl border border-green-500/40 bg-green-500/8">
          <CheckCircle2 className="w-5 h-5 text-green-400"/>
          <div>
            <div className="text-[9px] text-slate-500 uppercase tracking-widest">Biển số</div>
            <div className="font-black text-white font-mono tracking-widest text-lg">{plate}</div>
          </div>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* cards */}
        <div className="flex-1 flex items-center gap-6 px-8 py-5">

          {/* Self-service card */}
          <button onClick={() => onSelect("self-service")}
            className="flex-1 h-full flex flex-col rounded-3xl border-2 border-cyan-500/50 bg-gradient-to-br from-[#0a1628] to-[#060d1a] p-7 text-left group hover:border-cyan-400 transition-all duration-300 cursor-pointer"
            style={{ boxShadow:"0 0 40px rgba(6,182,212,.2)" }}>
            <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-2">Tự phục vụ</div>
            <div className="text-4xl font-black tracking-widest text-white mb-1">TỰ RỬA</div>
            <div className="text-cyan-400 text-base font-semibold tracking-wider mb-5">SELF SERVICE</div>

            <div className="flex justify-center mb-5 flex-1 items-center">
              <svg viewBox="0 0 240 110" className="w-52" fill="none">
                <ellipse cx="55" cy="82" rx="24" ry="24" stroke="rgba(6,182,212,0.5)" strokeWidth="2"/>
                <ellipse cx="185" cy="82" rx="24" ry="24" stroke="rgba(6,182,212,0.5)" strokeWidth="2"/>
                <path d="M55 58 L80 32 L150 32 L185 58" stroke="rgba(6,182,212,0.5)" strokeWidth="2" strokeLinecap="round"/>
                <path d="M80 32 L88 16 L138 16 L148 32" stroke="rgba(6,182,212,0.4)" strokeWidth="2" strokeLinecap="round"/>
                <line x1="55" y1="58" x2="185" y2="58" stroke="rgba(6,182,212,0.3)" strokeWidth="1.5"/>
                <rect x="85" y="68" width="70" height="22" rx="3" fill="rgba(6,182,212,0.08)" stroke="rgba(6,182,212,0.4)" strokeWidth="1"/>
                <circle cx="20" cy="35" r="7" fill="rgba(6,182,212,0.3)" stroke="rgba(6,182,212,0.6)" strokeWidth="1"/>
                <line x1="20" y1="42" x2="20" y2="60" stroke="rgba(6,182,212,0.5)" strokeWidth="1.5"/>
                <line x1="20" y1="48" x2="32" y2="46" stroke="rgba(6,182,212,0.6)" strokeWidth="1.5"/>
                <line x1="32" y1="46" x2="50" y2="52" stroke="rgba(6,182,212,0.8)" strokeWidth="2"/>
                {[0,1,2,3].map(i => <circle key={i} cx={52+i*5} cy={50+i*1.5} r="2" fill="rgba(6,182,212,0.7)"/>)}
              </svg>
            </div>

            <ul className="space-y-1.5 mb-5">
              {["Tự tay rửa xe theo ý muốn","Nhiều chế độ: Bọt tuyết, nước áp lực, wax, hút bụi…","Đặt cọc 30,000đ — tính phí theo thời gian thực"].map(f => (
                <li key={f} className="flex items-start gap-2 text-xs text-slate-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 mt-1.5 shrink-0"/>
                  {f}
                </li>
              ))}
            </ul>

            <div className="rounded-2xl py-4 px-6 flex items-center justify-between font-black tracking-widest text-black text-base group-hover:scale-[1.02] transition-transform"
              style={{ background:"linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow:"0 0 25px rgba(6,182,212,.5)" }}>
              <span>CHỌN TỰ RỬA</span><ArrowRight className="w-5 h-5" />
            </div>
          </button>

          {/* Auto-wash card */}
          <div className="flex-1 h-full flex flex-col rounded-3xl border-2 border-green-500/50 bg-gradient-to-br from-[#061a0c] to-[#05080f] p-7"
            style={{ boxShadow:"0 0 40px rgba(34,197,94,.15)" }}>
            <div className="text-[10px] font-bold text-green-600 uppercase tracking-[.25em] mb-2">Tự động hoàn toàn</div>
            <div className="text-4xl font-black tracking-widest text-white mb-1">RỬA TỰ ĐỘNG</div>
            <div className="text-green-400 text-base font-semibold tracking-wider mb-4">AUTOMATIC WASH</div>

            {/* package selector */}
            <div className="flex gap-2 mb-4">
              {(Object.entries(AUTO_PACKAGES) as [AutoPackage, typeof AUTO_PACKAGES["standard"]][]).map(([key, pkg]) => (
                <button key={key} onClick={() => setAutoPkg(key)}
                  className={`flex-1 py-2 rounded-xl border text-xs font-black tracking-wider transition-all ${autoPkg===key ? `${pkg.border} ${pkg.badge} ${pkg.color}` : "border-slate-700 text-slate-600 hover:border-slate-600"}`}
                  style={autoPkg===key ? { boxShadow:`0 0 12px rgba(34,197,94,.3)` } : {}}>
                  <div>{pkg.label}</div>
                  <div className={`text-lg mt-0.5 ${autoPkg===key ? pkg.color : "text-slate-600"}`}>{fmtCurrency(pkg.price)}</div>
                </button>
              ))}
            </div>

            <div className="flex justify-center mb-4 flex-1 items-center">
              <div className="relative w-48 h-20 rounded-xl border border-green-500/20 bg-green-500/5 overflow-hidden flex items-center">
                {[20,60,100,130].map(x => (
                  <div key={x} className="absolute top-1 bottom-1 w-2 bg-green-500/30 rounded-full" style={{ left:x, animation:"brushSpin 1.2s ease-in-out infinite alternate" }}/>
                ))}
                <svg viewBox="0 0 180 80" className="w-36 mx-auto" fill="none">
                  <ellipse cx="35" cy="62" rx="16" ry="16" stroke="rgba(34,197,94,0.5)" strokeWidth="1.5"/>
                  <ellipse cx="145" cy="62" rx="16" ry="16" stroke="rgba(34,197,94,0.5)" strokeWidth="1.5"/>
                  <path d="M35 46 L52 28 L118 28 L145 46" stroke="rgba(34,197,94,0.5)" strokeWidth="1.5"/>
                  <path d="M52 28 L58 14 L112 14 L118 28" stroke="rgba(34,197,94,0.4)" strokeWidth="1.5"/>
                  <line x1="35" y1="46" x2="145" y2="46" stroke="rgba(34,197,94,0.3)" strokeWidth="1"/>
                </svg>
              </div>
            </div>

            <ul className="space-y-1.5 mb-5">
              {["Hệ thống tự động 100%, nhanh chóng","5 bước làm sạch chuyên nghiệp","Bao gồm: Foam, chổi, xả, wax, sấy"].map(f => (
                <li key={f} className="flex items-start gap-2 text-xs text-slate-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 mt-1.5 shrink-0"/>
                  {f}
                </li>
              ))}
            </ul>

            <button onClick={() => onSelect("auto-wash", autoPkg)}
              className="rounded-2xl py-4 px-6 flex items-center justify-between font-black tracking-widest text-black text-base hover:scale-[1.02] transition-transform"
              style={{ background:"linear-gradient(135deg,#22c55e,#16a34a)", boxShadow:"0 0 25px rgba(34,197,94,.4)" }}>
              <span>CHỌN RỬA TỰ ĐỘNG</span><ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* right: wallet */}
        <div className="w-56 flex flex-col border-l border-slate-800/60 p-5 gap-4">
          {walletBalance != null && (
            <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-4">
              <div className="text-[9px] text-slate-500 uppercase tracking-widest mb-1">Số dư ví</div>
              <div className="text-2xl font-black text-cyan-400 font-mono">{fmtCurrency(walletBalance)}</div>
            </div>
          )}
          <div className="rounded-xl border border-slate-700/50 bg-slate-800/20 p-4 flex-1">
            <div className="text-[9px] text-slate-500 uppercase tracking-widest mb-2">Phương thức thanh toán</div>
            {[{icon:Wallet,l:"Ví điện tử"},{icon:CreditCard,l:"Thẻ ngân hàng"},{icon:Banknote,l:"QR chuyển khoản"},{icon:Smartphone,l:"MoMo / ZaloPay"}].map(({icon:Icon,l})=>(
              <div key={l} className="flex items-center gap-2 py-1.5 text-xs text-slate-400"><Icon className="w-3.5 h-3.5 text-slate-500"/>{l}</div>
            ))}
          </div>
        </div>
      </div>

      <div className="border-t border-slate-800/60 flex items-center justify-center gap-10 py-2" style={{ background:"#040610" }}>
        {[{icon:ShieldCheck,label:"An toàn",color:"text-green-400"},{icon:Droplets,label:"Tiết kiệm nước",color:"text-blue-400"},{icon:Zap,label:"Công nghệ AI",color:"text-yellow-400"},{icon:Leaf,label:"Thân thiện môi trường",color:"text-emerald-400"}].map(({icon:Icon,label,color})=>(
          <div key={label} className="flex items-center gap-2"><Icon className={`w-3.5 h-3.5 ${color}`}/><span className="text-slate-500 text-xs">{label}</span></div>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────── 3. payment screen ─────────────────────────── */
type PayState = "pending" | "processing" | "confirmed";

function PaymentScreen({ plate, service, autoPkg, walletBalance, onPaid, onBack }: {
  plate: string;
  service: ServiceType;
  autoPkg: AutoPackage;
  walletBalance?: number;
  onPaid: () => void;
  onBack: () => void;
}) {
  const [payState, setPayState] = useState<PayState>("pending");
  const [countdown, setCountdown] = useState(300);
  const [payMethod, setPayMethod] = useState<"qr"|"wallet"|"card">("qr");

  const isAuto    = service === "auto-wash";
  const price     = isAuto ? AUTO_PACKAGES[autoPkg].price : 30000;
  const serviceName = isAuto ? `Rửa Tự Động — ${AUTO_PACKAGES[autoPkg].label}` : "Tự Rửa (Đặt cọc)";
  const qrData    = `SMARTWASH|${plate}|${service}|${price}|${Date.now()}`;

  const canWallet = walletBalance != null && walletBalance >= price;

  useEffect(() => {
    if (payState !== "pending") return;
    const id = setInterval(() => setCountdown(c => { if (c <= 1) { clearInterval(id); return 0; } return c - 1; }), 1000);
    return () => clearInterval(id);
  }, [payState]);

  const handleConfirm = () => {
    setPayState("processing");
    setTimeout(() => { setPayState("confirmed"); setTimeout(onPaid, 1500); }, 2000);
  };

  return (
    <div className="flex flex-col h-full">
      {/* header */}
      <div className="flex items-center justify-between px-8 pt-6 pb-4 border-b border-slate-800/60">
        <div>
          <div className="text-[11px] font-bold text-cyan-600 uppercase tracking-[.25em]">Bước 3 / 5 — Thanh toán</div>
          <h1 className="text-3xl font-black uppercase tracking-widest mt-1" style={{ textShadow:"0 0 30px rgba(6,182,212,.3)" }}>
            THANH TOÁN DỊCH VỤ
          </h1>
        </div>
        <div className="flex items-center gap-4">
          <div className="px-4 py-2 rounded-xl border border-green-500/30 bg-green-500/8 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-green-400"/>
            <span className="font-black text-white font-mono tracking-wider">{plate}</span>
          </div>
          <button onClick={onBack} className="px-4 py-2 rounded-xl border border-slate-700 text-slate-400 text-xs hover:border-slate-500 transition-all">
            ← Quay lại
          </button>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* left: service summary + QR */}
        <div className="flex-1 flex flex-col items-center justify-center px-8 py-5 gap-5">

          {payState === "confirmed" ? (
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="w-24 h-24 rounded-full bg-green-500/20 border-2 border-green-500 flex items-center justify-center"
                style={{ boxShadow:"0 0 40px rgba(34,197,94,.5)" }}>
                <CheckCheck className="w-12 h-12 text-green-400" />
              </div>
              <div className="text-3xl font-black text-green-400 tracking-widest">THANH TOÁN THÀNH CÔNG</div>
              <div className="text-slate-400">Đang chuẩn bị hệ thống rửa xe…</div>
            </div>
          ) : (
            <>
              {/* service info */}
              <div className="w-full max-w-md rounded-2xl border border-slate-700/50 bg-slate-800/30 p-5">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-sm text-slate-400">Dịch vụ</span>
                  <span className="font-bold text-white">{serviceName}</span>
                </div>
                <div className="flex justify-between items-center mb-3">
                  <span className="text-sm text-slate-400">Biển số xe</span>
                  <span className="font-mono font-bold text-white">{plate}</span>
                </div>
                <div className="border-t border-slate-700/50 pt-3 flex justify-between items-center">
                  <span className="font-bold text-slate-300">Số tiền thanh toán</span>
                  <span className="text-3xl font-black text-cyan-400 font-mono" style={{ textShadow:"0 0 16px rgba(6,182,212,.5)" }}>
                    {fmtCurrency(price)}
                  </span>
                </div>
                {!isAuto && <div className="text-[10px] text-slate-600 mt-1 text-right">* Đặt cọc — phần còn lại tính theo thời gian thực</div>}
              </div>

              {/* payment method tabs */}
              <div className="flex gap-2">
                {([["qr","QR / Chuyển khoản",QrCode],["wallet","Ví SmartWash",Wallet],["card","Thẻ ngân hàng",CreditCard]] as [typeof payMethod, string, any][]).map(([id, label, Icon]) => (
                  <button key={id} onClick={() => setPayMethod(id)}
                    className={`flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-bold transition-all ${payMethod===id ? "border-cyan-500/60 bg-cyan-500/15 text-cyan-400" : "border-slate-700 text-slate-500 hover:border-slate-600"}`}>
                    <Icon className="w-3.5 h-3.5"/>{label}
                  </button>
                ))}
              </div>

              {/* payment content */}
              {payMethod === "qr" && (
                <div className="flex gap-8 items-center">
                  <div className="flex flex-col items-center gap-3">
                    <div className="p-3 rounded-2xl border-2 border-cyan-500/40 bg-white"
                      style={{ boxShadow:"0 0 30px rgba(6,182,212,.3)" }}>
                      <QRCodeSVG value={qrData} size={180} />
                    </div>
                    <div className="text-xs text-slate-400 text-center">Quét mã QR để thanh toán</div>
                    <div className="flex items-center gap-2 text-sm">
                      <Clock className="w-4 h-4 text-orange-400 animate-pulse"/>
                      <span className="text-orange-400 font-mono font-bold">{fmt(countdown)}</span>
                      <span className="text-slate-500 text-xs">còn lại</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-3 text-sm">
                    <div className="rounded-xl border border-slate-700 bg-slate-800/40 p-4">
                      <div className="text-[9px] text-slate-500 uppercase tracking-widest mb-2">Thông tin chuyển khoản</div>
                      {[["Ngân hàng","Vietcombank"],["Số tài khoản","1234 5678 9012"],["Chủ TK","CONG TY SMARTWASH"],["Nội dung",plate]].map(([l,v])=>(
                        <div key={l} className="flex justify-between gap-6 py-1 border-b border-slate-700/30 last:border-0">
                          <span className="text-slate-500 text-xs">{l}</span>
                          <span className="text-white text-xs font-mono font-bold">{v}</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-800/40 border border-slate-700">
                      <Smartphone className="w-4 h-4 text-pink-400"/>
                      <span className="text-xs text-slate-400">Hỗ trợ: MoMo, ZaloPay, VNPay</span>
                    </div>
                  </div>
                </div>
              )}

              {payMethod === "wallet" && (
                <div className="flex flex-col items-center gap-4 w-full max-w-sm">
                  <div className="w-full rounded-2xl border border-cyan-500/30 bg-cyan-500/8 p-5 text-center">
                    <Wallet className="w-10 h-10 text-cyan-400 mx-auto mb-2"/>
                    <div className="text-sm text-slate-400 mb-1">Số dư ví SmartWash</div>
                    <div className="text-3xl font-black text-cyan-400 font-mono">{fmtCurrency(walletBalance)}</div>
                    {!canWallet && <div className="text-xs text-red-400 mt-2">Số dư không đủ — vui lòng nạp thêm hoặc chọn phương thức khác</div>}
                  </div>
                  {canWallet && (
                    <div className="w-full rounded-xl border border-slate-700 bg-slate-800/30 p-3 text-center">
                      <div className="text-sm text-slate-400">Sau khi thanh toán còn lại</div>
                      <div className="text-xl font-black text-white font-mono">{fmtCurrency((walletBalance ?? 0) - price)}</div>
                    </div>
                  )}
                </div>
              )}

              {payMethod === "card" && (
                <div className="flex flex-col items-center gap-3 w-full max-w-sm">
                  <div className="w-full rounded-2xl border border-slate-700 bg-slate-800/40 p-5">
                    <CreditCard className="w-10 h-10 text-slate-400 mx-auto mb-3"/>
                    <div className="text-sm text-slate-400 text-center">Cắm thẻ hoặc chạm thẻ vào đầu đọc bên dưới màn hình</div>
                    <div className="mt-3 h-1 bg-slate-700 rounded overflow-hidden">
                      <div className="h-full bg-cyan-500 animate-pulse" style={{ width:"60%" }}/>
                    </div>
                    <div className="text-[10px] text-cyan-500 text-center mt-2 font-mono tracking-widest">ĐANG CHỜ THẺ...</div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* right: confirm panel */}
        <div className="w-64 flex flex-col border-l border-slate-800/60 p-5 gap-4">
          <div className="rounded-2xl border border-slate-700/50 bg-slate-800/20 p-4">
            <div className="text-[9px] text-slate-500 uppercase tracking-widest mb-3">Tóm tắt đơn hàng</div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Loại dịch vụ</span>
                <span className={`font-bold ${isAuto ? "text-green-400" : "text-cyan-400"}`}>{isAuto ? "Tự Động" : "Tự Rửa"}</span>
              </div>
              {isAuto && (
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Gói</span>
                  <span className={`font-bold ${AUTO_PACKAGES[autoPkg].color}`}>{AUTO_PACKAGES[autoPkg].label}</span>
                </div>
              )}
              <div className="border-t border-slate-700/40 pt-2 flex justify-between">
                <span className="text-sm text-slate-300 font-bold">Tổng</span>
                <span className="font-black text-white font-mono text-sm">{fmtCurrency(price)}</span>
              </div>
            </div>
          </div>

          {/* payment status */}
          <div className={`rounded-2xl border p-4 flex flex-col items-center gap-2 text-center transition-all ${
            payState==="confirmed" ? "border-green-500/50 bg-green-500/10" :
            payState==="processing" ? "border-yellow-500/50 bg-yellow-500/8" :
            "border-orange-500/30 bg-orange-500/5"
          }`}>
            {payState === "pending" && <>
              <Clock className="w-8 h-8 text-orange-400 animate-pulse"/>
              <div className="text-orange-400 font-bold text-sm">Chờ thanh toán</div>
              <div className="text-slate-500 text-xs">Quét QR hoặc chọn phương thức</div>
            </>}
            {payState === "processing" && <>
              <RefreshCw className="w-8 h-8 text-yellow-400 animate-spin"/>
              <div className="text-yellow-400 font-bold text-sm">Đang xử lý…</div>
            </>}
            {payState === "confirmed" && <>
              <CheckCheck className="w-8 h-8 text-green-400"/>
              <div className="text-green-400 font-bold text-sm">Thanh toán thành công!</div>
            </>}
          </div>

          <div className="flex-1"/>

          {payState === "pending" && (
            <button onClick={handleConfirm}
              className="w-full py-4 rounded-2xl font-black text-black text-sm tracking-widest flex items-center justify-center gap-2 hover:scale-[1.01] transition-transform"
              style={{ background:"linear-gradient(135deg,#22c55e,#16a34a)", boxShadow:"0 0 25px rgba(34,197,94,.45)" }}>
              <CheckCheck className="w-5 h-5"/>
              XÁC NHẬN THANH TOÁN
            </button>
          )}

          {payState === "pending" && (
            <div className="text-[9px] text-slate-600 text-center">
              Nhấn sau khi đã hoàn tất giao dịch từ ứng dụng ngân hàng
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── 4a. self-service screen ─────────────────────────── */
function SelfServiceScreen({ onFinish, walletBalance, plate }: { onFinish: () => void; walletBalance?: number; plate: string }) {
  const [activeMode, setActiveMode] = useState<string>("foam");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [running, setRunning] = useState(true);
  const [completedSteps, setCompletedSteps] = useState<string[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval>|null>(null);

  const activeModeData = SELF_MODES.find(m => m.id === activeMode)!;
  const totalCost = Math.floor(elapsedSec / 60 * activeModeData.cost);

  useEffect(() => {
    if (running) { timerRef.current = setInterval(() => setElapsedSec(s => s + 1), 1000); }
    else if (timerRef.current) clearInterval(timerRef.current);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [running]);

  const handleModeSelect = (id: string) => {
    if (!completedSteps.includes(activeMode)) setCompletedSteps(p => [...p, activeMode]);
    setActiveMode(id);
    setElapsedSec(0);
  };

  const modeColors: Record<string, { glow: string; border: string; bg: string; text: string }> = {
    foam:   { glow:"rgba(59,130,246,.5)",  border:"border-blue-500",   bg:"bg-blue-500/15",   text:"text-blue-400"   },
    water:  { glow:"rgba(6,182,212,.5)",   border:"border-cyan-500",   bg:"bg-cyan-500/15",   text:"text-cyan-400"   },
    wax:    { glow:"rgba(234,179,8,.5)",   border:"border-yellow-500", bg:"bg-yellow-500/15", text:"text-yellow-400" },
    air:    { glow:"rgba(20,184,166,.5)",  border:"border-teal-500",   bg:"bg-teal-500/15",   text:"text-teal-400"   },
    vacuum: { glow:"rgba(168,85,247,.5)",  border:"border-purple-500", bg:"bg-purple-500/15", text:"text-purple-400" },
  };
  const mc = modeColors[activeMode] || modeColors.foam;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-4 px-6 py-3 border-b border-slate-800/60 bg-[#060c1a]">
        <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800/60 border border-slate-700">
          <span className="text-[10px] text-slate-500 uppercase tracking-widest">Biển số</span>
          <span className="font-black text-white font-mono tracking-wider">{plate}</span>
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
      </div>

      <div className="flex flex-1 min-h-0 px-6 py-4 gap-4">
        {/* steps */}
        <div className="flex-1 flex flex-col gap-3">
          <div className="flex items-center gap-0">
            {SELF_STEPS.map((step, i) => {
              const done   = completedSteps.includes(step.id);
              const active = activeMode === step.id;
              return (
                <div key={step.id} className="flex items-center flex-1">
                  <div className={`flex-1 flex flex-col items-center gap-1 py-2.5 px-2 rounded-xl border transition-all duration-300 ${active ? "border-cyan-500/70 bg-cyan-500/10" : done ? "border-green-500/40 bg-green-500/5" : "border-slate-800 bg-slate-900/30"}`}
                    style={active ? { boxShadow:"0 0 18px rgba(6,182,212,.3)" } : {}}>
                    <div className={`w-8 h-8 rounded-full border-2 flex items-center justify-center ${active ? "border-cyan-400 bg-cyan-500/20" : done ? "border-green-400 bg-green-500/15" : "border-slate-700 bg-slate-800"}`}>
                      {done ? <CheckCircle2 className="w-4 h-4 text-green-400"/> : <span className={`text-xs font-black ${active?"text-cyan-400":"text-slate-600"}`}>{i+1}</span>}
                    </div>
                    <div className={`text-xs font-black tracking-wide ${active?"text-cyan-400":done?"text-green-400":"text-slate-600"}`}>{step.label}</div>
                    <div className={`text-[9px] ${active?"text-cyan-600":done?"text-green-700":"text-slate-700"}`}>{step.sub}</div>
                  </div>
                  {i < SELF_STEPS.length-1 && <div className={`w-3 h-0.5 shrink-0 ${done?"bg-cyan-700":"bg-slate-800"}`}/>}
                </div>
              );
            })}
          </div>

          <div className="flex gap-4 flex-1 min-h-0">
            {/* timer panel */}
            <div className="w-52 flex flex-col gap-3">
              <div className={`rounded-2xl border p-4 text-center ${mc.border} ${mc.bg}`} style={{ boxShadow:`0 0 20px ${mc.glow}` }}>
                <div className="text-xs text-slate-400 uppercase tracking-widest mb-1">ĐANG HOẠT ĐỘNG</div>
                <div className={`text-lg font-black ${mc.text}`}>{activeModeData.label}</div>
                <div className="mt-2 text-4xl font-black font-mono text-white" style={{ textShadow:`0 0 16px ${mc.glow}` }}>{fmt(elapsedSec)}</div>
              </div>
              {[["Chi phí/phút",`${activeModeData.cost.toLocaleString()}đ`],["Tổng tiền",`${totalCost.toLocaleString()}đ`],["Áp suất nước","8.5 bar"],["Mức hóa chất","72%"]].map(([l,v])=>(
                <div key={l} className="rounded-xl border border-slate-700/50 bg-slate-800/30 px-3 py-2 flex justify-between items-center">
                  <span className="text-xs text-slate-500">{l}</span>
                  <span className="font-mono font-bold text-sm text-white">{v}</span>
                </div>
              ))}
              <button onClick={() => setRunning(r => !r)} className="flex items-center justify-center gap-2 py-2.5 rounded-xl border border-slate-600 bg-slate-800/50 text-slate-300 hover:border-slate-500 transition-all text-sm font-bold">
                {running ? <><Pause className="w-4 h-4"/>TẠM DỪNG</> : <><Play className="w-4 h-4"/>TIẾP TỤC</>}
              </button>
            </div>

            {/* mode grid */}
            <div className="flex-1 flex flex-col gap-3">
              <div className="text-xs text-slate-500 uppercase tracking-widest font-bold">Chọn chế độ rửa</div>
              <div className="grid grid-cols-3 gap-2.5 flex-1">
                {SELF_MODES.map(m => {
                  const Icon = m.icon;
                  const c = modeColors[m.id];
                  const isActive = activeMode === m.id;
                  return (
                    <button key={m.id} onClick={() => handleModeSelect(m.id)}
                      className={`rounded-2xl border-2 flex flex-col items-center justify-center gap-2 transition-all duration-200 font-black tracking-widest text-base ${isActive ? `${c.border} ${c.bg} ${c.text}` : "border-slate-700 bg-slate-900/50 text-slate-500 hover:border-slate-600"}`}
                      style={isActive ? { boxShadow:`0 0 25px ${c.glow}` } : {}}>
                      <Icon className={`w-7 h-7 ${isActive ? c.text : "text-slate-600"}`}/>
                      <span>{m.label}</span>
                      <span className={`text-xs font-normal ${isActive ? "opacity-80" : "text-slate-700"}`}>{m.sub}</span>
                    </button>
                  );
                })}
                <button className="rounded-2xl border-2 border-red-500/40 bg-red-500/10 flex flex-col items-center justify-center gap-2 text-red-400 hover:border-red-400 transition-all font-black tracking-widest text-base" onClick={onFinish}>
                  <Square className="w-7 h-7"/><span>STOP</span><span className="text-xs font-normal opacity-70">Dừng</span>
                </button>
              </div>
              <div className="flex gap-2.5">
                {[{l:"Thời gian",v:fmt(elapsedSec)},{l:"Chi phí/phút",v:`${activeModeData.cost.toLocaleString()}đ`},{l:"Tổng tiền",v:`${totalCost.toLocaleString()}đ`}].map(({l,v})=>(
                  <div key={l} className="flex-1 rounded-xl border border-slate-700/50 bg-slate-800/30 px-3 py-2">
                    <div className="text-[9px] text-slate-500 uppercase tracking-widest">{l}</div>
                    <div className="font-mono font-bold text-white text-xs mt-0.5">{v}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* instructions */}
            <div className="w-44 flex flex-col gap-3">
              <div className="text-xs text-slate-500 uppercase tracking-widest font-bold">Hướng dẫn</div>
              <div className="flex-1 rounded-2xl border border-slate-700/50 bg-slate-800/20 p-3 space-y-3 text-xs text-slate-300">
                {["Giữ súng cách xe 20–30cm","Phun đều từ trên xuống","Tránh phun vào điện/đèn","Đổi chế độ bằng nút bên trái"].map((t,i)=>(
                  <div key={i} className="flex gap-2"><span className="text-cyan-500 font-bold shrink-0">{i+1}</span><span className="text-slate-400 leading-relaxed">{t}</span></div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between px-6 py-3 border-t border-slate-800/60 bg-[#040610]">
        <div className="text-sm text-slate-400">
          Tổng: <span className="font-mono font-bold text-white">{fmt(elapsedSec)}</span>
          <span className="mx-3 text-slate-700">•</span>
          <span className="font-mono font-bold text-cyan-400">{totalCost.toLocaleString()}đ</span>
        </div>
        <button onClick={onFinish} className="px-10 py-3.5 rounded-2xl font-black text-black text-sm tracking-widest flex items-center gap-3 hover:scale-[1.02] transition-transform"
          style={{ background:"linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow:"0 0 30px rgba(6,182,212,.5)" }}>
          KẾT THÚC & THANH TOÁN <ArrowRight className="w-5 h-5"/>
        </button>
      </div>
    </div>
  );
}

/* ─────────────────────────── 4b. auto-wash screen ─────────────────────────── */
function AutoWashScreen({ onFinish, autoPkg, plate }: { onFinish: () => void; autoPkg: AutoPackage; plate: string }) {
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
  const activeIdx = AUTO_STEPS.findIndex(s => { if (elapsed < acc + s.duration) return true; acc += s.duration; return false; });
  const currentIdx = done ? AUTO_STEPS.length - 1 : (activeIdx >= 0 ? activeIdx : AUTO_STEPS.length - 1);
  let stepElapsed = elapsed;
  for (let i = 0; i < currentIdx && i < AUTO_STEPS.length - 1; i++) stepElapsed -= AUTO_STEPS[i].duration;
  const stepPct = done ? 100 : Math.min(100, (stepElapsed / (AUTO_STEPS[currentIdx]?.duration || 1)) * 100);
  const remaining = Math.max(0, totalSec - elapsed);
  const carPos = Math.min(85, (elapsed / totalSec) * 85);
  const pkg = AUTO_PACKAGES[autoPkg];

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-4 px-6 py-3 border-b border-slate-800/60 bg-[#061a0c]">
        <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800/60 border border-slate-700">
          <span className="text-[10px] text-slate-500 uppercase tracking-widest">Biển số</span>
          <span className="font-black text-white font-mono tracking-wider">{plate}</span>
        </div>
        <div className={`flex items-center gap-2 px-4 py-2 rounded-xl border ${pkg.border} ${pkg.badge}`}>
          <span className="text-[10px] text-slate-500 uppercase tracking-widest">Gói</span>
          <span className={`font-bold ${pkg.color}`}>{pkg.label}</span>
        </div>
        <div className="ml-auto">
          {!done
            ? <div className="flex items-center gap-2 px-4 py-2 rounded-xl border border-green-500/50 bg-green-500/10"><span className="w-2 h-2 rounded-full bg-green-400 animate-pulse"/><span className="text-green-400 font-black tracking-widest text-sm">ĐANG RỬA</span></div>
            : <div className="flex items-center gap-2 px-4 py-2 rounded-xl border border-cyan-500/50 bg-cyan-500/10"><CheckCircle2 className="w-4 h-4 text-cyan-400"/><span className="text-cyan-400 font-black tracking-widest text-sm">HOÀN TẤT</span></div>
          }
        </div>
      </div>

      <div className="flex flex-1 min-h-0 px-6 py-4 gap-4">
        <div className="flex-1 flex flex-col gap-3">
          {/* steps */}
          <div className="flex items-center gap-0">
            {AUTO_STEPS.map((step, i) => {
              const isDone = i < currentIdx || done;
              const isActive = i === currentIdx && !done;
              return (
                <div key={step.label} className="flex items-center flex-1">
                  <div className={`flex-1 flex flex-col items-center gap-1 py-2.5 px-1 rounded-xl border transition-all duration-500 ${isActive ? "border-green-500/70 bg-green-500/10" : isDone ? "border-green-600/30 bg-green-900/10" : "border-slate-800 bg-slate-900/30"}`}
                    style={isActive ? { boxShadow:"0 0 20px rgba(34,197,94,.35)" } : {}}>
                    <div className={`w-8 h-8 rounded-full border-2 flex items-center justify-center ${isActive ? "border-green-400 bg-green-500/20" : isDone ? "border-green-600 bg-green-900/20" : "border-slate-700 bg-slate-800"}`}>
                      {isDone ? <CheckCircle2 className="w-4 h-4 text-green-500"/> : <span className={`text-xs font-black ${isActive?"text-green-400":"text-slate-600"}`}>{i+1}</span>}
                    </div>
                    <div className={`text-xs font-black tracking-wide text-center ${isActive?"text-green-400":isDone?"text-green-600":"text-slate-600"}`}>{step.label}</div>
                    <div className={`text-[9px] text-center ${isActive?"text-green-700":"text-slate-700"}`}>{step.sub}</div>
                  </div>
                  {i < AUTO_STEPS.length-1 && <div className={`w-3 h-0.5 shrink-0 ${isDone?"bg-green-600":"bg-slate-800"}`}/>}
                </div>
              );
            })}
          </div>

          {/* tunnel */}
          <div className="flex-1 rounded-2xl border border-green-500/20 bg-black/50 relative overflow-hidden"
            style={{ boxShadow:"inset 0 0 40px rgba(34,197,94,.05)" }}>
            <div className="absolute inset-0 opacity-10" style={{ backgroundImage:"repeating-linear-gradient(90deg,rgba(34,197,94,0.3) 0,rgba(34,197,94,0.3) 1px,transparent 1px,transparent 60px),repeating-linear-gradient(0deg,rgba(34,197,94,0.3) 0,rgba(34,197,94,0.3) 1px,transparent 1px,transparent 60px)"}}/>
            <div className="absolute top-0 left-0 right-0 h-6 bg-gradient-to-b from-green-900/30 to-transparent"/>
            <div className="absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t from-green-900/30 to-transparent"/>
            <div className="absolute bottom-4 left-0 right-0 h-1.5 opacity-30" style={{ backgroundImage:"repeating-linear-gradient(90deg,rgba(34,197,94,0.8) 0,rgba(34,197,94,0.8) 20px,transparent 20px,transparent 40px)", animation:"conveyorMove 1s linear infinite" }}/>
            {currentIdx === 1 && !done && [20,40,60,75].map(pct => (
              <div key={pct} className="absolute top-3 bottom-6 w-2.5 bg-green-500/25 rounded-full" style={{ left:`${pct}%`, animation:"brushSpin 0.8s ease-in-out infinite alternate" }}/>
            ))}
            {/* motorbike SVG */}
            <div className="absolute" style={{ left:`${carPos}%`, top:"50%", transform:"translateY(-50%)", transition:"left 1s linear" }}>
              <svg viewBox="0 0 130 80" className="w-32" fill="none">
                <ellipse cx="25" cy="60" rx="16" ry="16" stroke="rgba(34,197,94,0.6)" strokeWidth="2"/>
                <ellipse cx="105" cy="60" rx="16" ry="16" stroke="rgba(34,197,94,0.6)" strokeWidth="2"/>
                <path d="M25 44 L40 26 L86 26 L105 44" stroke="rgba(34,197,94,0.5)" strokeWidth="1.5" strokeLinecap="round"/>
                <path d="M40 26 L46 14 L82 14 L86 26" stroke="rgba(34,197,94,0.4)" strokeWidth="1.5" strokeLinecap="round"/>
                <line x1="25" y1="44" x2="105" y2="44" stroke="rgba(34,197,94,0.3)" strokeWidth="1"/>
              </svg>
            </div>
            <div className="absolute top-3 left-3 flex items-center gap-2 bg-black/60 backdrop-blur-sm border border-green-500/30 rounded-full px-3 py-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse"/>
              <span className="text-green-400 font-mono text-xs font-bold tracking-widest">{done ? "HOÀN TẤT" : `ĐANG ${AUTO_STEPS[currentIdx]?.label}`}</span>
            </div>
            <div className="absolute bottom-2 left-4 right-4">
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full rounded-full transition-all duration-1000" style={{ width:`${(elapsed/totalSec)*100}%`, background:"linear-gradient(90deg,#16a34a,#22c55e)", boxShadow:"0 0 10px rgba(34,197,94,.6)" }}/>
              </div>
            </div>
          </div>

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

        {/* right */}
        <div className="w-52 flex flex-col gap-3">
          <div className="rounded-2xl border border-green-500/40 bg-green-500/8 p-4 text-center" style={{ boxShadow:"0 0 25px rgba(34,197,94,.2)" }}>
            <div className="text-xs text-slate-500 uppercase tracking-widest mb-1">{done ? "Hoàn thành" : "Thời gian còn lại"}</div>
            <div className="text-4xl font-black font-mono text-white" style={{ textShadow:"0 0 20px rgba(34,197,94,.5)" }}>{fmt(remaining)}</div>
            <div className="mt-2 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full rounded-full transition-all duration-1000" style={{ width:`${(elapsed/totalSec)*100}%`, background:"linear-gradient(90deg,#16a34a,#22c55e)" }}/>
            </div>
          </div>
          {[{l:"Gói dịch vụ",v:pkg.label},{l:"Chi phí",v:fmtCurrency(pkg.price)},{l:"Thời gian dự kiến",v:"~6 phút"}].map(({l,v})=>(
            <div key={l} className="rounded-xl border border-slate-700/50 bg-slate-800/30 px-3 py-2 flex justify-between items-center">
              <span className="text-xs text-slate-500">{l}</span>
              <span className="font-bold text-white text-sm">{v}</span>
            </div>
          ))}
          <div className="rounded-2xl border border-orange-500/30 bg-orange-500/5 p-3 flex-1">
            <div className="flex items-center gap-1.5 mb-2">
              <AlertTriangle className="w-3.5 h-3.5 text-orange-400"/>
              <span className="text-orange-400 font-bold text-xs uppercase tracking-widest">An toàn</span>
            </div>
            <ul className="space-y-1.5">
              {["Về số N","Không đạp thắng","Không mở cửa xe","Giữ nguyên tay lái"].map(t=>(
                <li key={t} className="flex items-center gap-1.5 text-xs text-slate-300"><span className="w-1 h-1 rounded-full bg-orange-400 shrink-0"/>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between px-6 py-3 border-t border-slate-800/60 bg-[#040610]">
        <div className="text-sm text-slate-400">
          {done ? "✓ Xe đã được rửa sạch. Cảm ơn quý khách!" : <>Đang xử lý bước <span className="text-green-400 font-bold">{AUTO_STEPS[currentIdx]?.label}</span> — vui lòng chờ trong xe</>}
        </div>
        <div className="flex gap-3">
          <button className="px-6 py-3 rounded-2xl border border-slate-600 bg-slate-800/50 text-slate-300 font-bold tracking-wider flex items-center gap-2 hover:border-slate-500 transition-all text-sm">
            <Printer className="w-4 h-4"/> IN HÓA ĐƠN
          </button>
          <button onClick={onFinish} className="px-8 py-3 rounded-2xl font-black text-black text-sm tracking-widest flex items-center gap-2 hover:scale-[1.02] transition-transform"
            style={{ background:"linear-gradient(135deg,#22c55e,#16a34a)", boxShadow:"0 0 25px rgba(34,197,94,.45)" }}>
            <CheckCircle2 className="w-5 h-5"/>KẾT THÚC<ArrowRight className="w-4 h-4"/>
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── root kiosk ─────────────────────────── */
export default function KioskPage() {
  const [screen, setScreen] = useState<Screen>("plate");
  const [transitioning, setTransitioning] = useState(false);
  const [plate, setPlate] = useState("");
  const [service, setService] = useState<ServiceType>("self-service");
  const [autoPkg, setAutoPkg] = useState<AutoPackage>("standard");
  const { signOut } = useClerk();

  const { data: user } = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const { data: wallet } = useGetWallet({ query: { queryKey: getGetWalletQueryKey(), retry: false, enabled: false } });

  const walletBalance = wallet?.balance ?? undefined;
  const userName = user?.name ?? undefined;

  const handleLogout = useCallback(() => {
    void signOut({ redirectUrl: basePath || "/" });
  }, [signOut]);

  const navigate = useCallback((to: Screen) => {
    setTransitioning(true);
    setTimeout(() => { setScreen(to); setTransitioning(false); }, 280);
  }, []);

  const handlePlateConfirm = (p: string) => { setPlate(p); navigate("select"); };

  const handleServiceSelect = (s: ServiceType, pkg?: AutoPackage) => {
    setService(s);
    if (pkg) setAutoPkg(pkg);
    navigate("payment");
  };

  const handlePaid = () => navigate(service);
  const handleFinish = () => { setPlate(""); setService("self-service"); navigate("plate"); };

  return (
    <div className="w-screen h-screen bg-[#05080f] text-white overflow-hidden select-none" style={{ fontFamily:"'Inter','SF Pro Display',system-ui,sans-serif" }}>
      <style>{`
        @keyframes brushSpin { 0%{transform:scaleX(1) skewY(-5deg)} 100%{transform:scaleX(1.3) skewY(5deg)} }
        @keyframes conveyorMove { 0%{background-position:0 0} 100%{background-position:40px 0} }
        @keyframes slideIn { from{opacity:0;transform:translateX(28px)} to{opacity:1;transform:translateX(0)} }
        .screen-enter { animation: slideIn .28s ease-out forwards; }
      `}</style>

      <div className="w-full h-full grid" style={{ gridTemplateColumns:"220px 1fr" }}>
        <Sidebar screen={screen} userName={userName} onLogout={user ? handleLogout : undefined} />

        <div key={screen} className={`screen-enter overflow-hidden flex flex-col ${transitioning ? "opacity-0" : ""}`}
          style={{ transition:"opacity .14s ease" }}>
          {screen === "plate" && (
            <PlateScreen onConfirm={handlePlateConfirm} walletBalance={walletBalance} />
          )}
          {screen === "select" && (
            <ServiceSelectScreen plate={plate} onSelect={handleServiceSelect} walletBalance={walletBalance} />
          )}
          {screen === "payment" && (
            <PaymentScreen plate={plate} service={service} autoPkg={autoPkg} walletBalance={walletBalance} onPaid={handlePaid} onBack={() => navigate("select")} />
          )}
          {screen === "self-service" && (
            <SelfServiceScreen onFinish={handleFinish} walletBalance={walletBalance} plate={plate} />
          )}
          {screen === "auto-wash" && (
            <AutoWashScreen onFinish={handleFinish} autoPkg={autoPkg} plate={plate} />
          )}
        </div>
      </div>
    </div>
  );
}
