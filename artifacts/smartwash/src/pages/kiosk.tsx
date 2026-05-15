import { useState, useEffect, useRef } from "react";
import {
  Droplets, Clock, CloudSun, CheckCircle2, ScanLine,
  Wifi, ShieldCheck, Leaf, Zap, Phone, ChevronRight,
  QrCode, CreditCard, Wallet, Smartphone, Star, Car
} from "lucide-react";

const PACKAGES = [
  {
    id: 1,
    name: "CƠ BẢN",
    nameEn: "BASIC",
    price: 60000,
    time: 7,
    color: "cyan",
    features: ["Rửa nước áp lực cao", "Bọt tuyết", "Xả sạch", "Sấy khô cơ bản"],
    glow: "shadow-[0_0_30px_rgba(6,182,212,0.4)]",
    border: "border-cyan-500/60",
    accent: "text-cyan-400",
    bg: "bg-cyan-500/10",
    selectedBg: "bg-cyan-500/25",
    badge: "",
  },
  {
    id: 2,
    name: "TIÊU CHUẨN",
    nameEn: "STANDARD",
    price: 90000,
    time: 10,
    color: "blue",
    features: ["Rửa áp lực cao", "Bọt tuyết", "Chà gầm", "Wax bóng", "Sấy khô"],
    glow: "shadow-[0_0_30px_rgba(59,130,246,0.4)]",
    border: "border-blue-500/60",
    accent: "text-blue-400",
    bg: "bg-blue-500/10",
    selectedBg: "bg-blue-500/25",
    badge: "PHỔ BIẾN",
  },
  {
    id: 3,
    name: "CAO CẤP",
    nameEn: "PREMIUM",
    price: 130000,
    time: 15,
    color: "yellow",
    features: ["Rửa áp lực cao", "Bọt tuyết", "Chà gầm", "Wax bóng cao cấp", "Sấy khô", "Khử khuẩn nội thất"],
    glow: "shadow-[0_0_30px_rgba(234,179,8,0.35)]",
    border: "border-yellow-500/60",
    accent: "text-yellow-400",
    bg: "bg-yellow-500/10",
    selectedBg: "bg-yellow-500/25",
    badge: "PREMIUM",
  },
];

const STEPS = [
  { label: "Nhận diện xe", icon: ScanLine },
  { label: "Chọn dịch vụ", icon: Car },
  { label: "Thanh toán", icon: QrCode },
  { label: "Tiến hành rửa", icon: Droplets },
  { label: "Hoàn tất", icon: CheckCircle2 },
];

const PAYMENT_METHODS = [
  { id: "wallet", label: "Ví điện tử", icon: Wallet },
  { id: "card", label: "Thẻ ngân hàng", icon: CreditCard },
  { id: "qr", label: "QR Code", icon: QrCode },
  { id: "cash", label: "Tiền mặt", icon: Smartphone },
];

function useRealTimeClock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function ScannerBox() {
  return (
    <div className="relative w-full aspect-video rounded-2xl overflow-hidden border border-cyan-500/30 bg-black/60">
      {/* Camera feed placeholder — dark bg with grid */}
      <div
        className="absolute inset-0"
        style={{
          background: `
            radial-gradient(ellipse at 50% 60%, rgba(6,182,212,0.08) 0%, transparent 70%),
            repeating-linear-gradient(0deg, transparent, transparent 49px, rgba(6,182,212,0.06) 49px, rgba(6,182,212,0.06) 50px),
            repeating-linear-gradient(90deg, transparent, transparent 49px, rgba(6,182,212,0.06) 49px, rgba(6,182,212,0.06) 50px),
            #05080f
          `,
        }}
      />

      {/* Animated car silhouette */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative">
          <svg viewBox="0 0 400 180" className="w-80 opacity-30" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="60" y="80" width="280" height="70" rx="10" fill="rgba(6,182,212,0.15)" stroke="rgba(6,182,212,0.4)" strokeWidth="1.5" />
            <rect x="100" y="40" width="200" height="55" rx="10" fill="rgba(6,182,212,0.1)" stroke="rgba(6,182,212,0.3)" strokeWidth="1.5" />
            <circle cx="120" cy="155" r="22" fill="rgba(6,182,212,0.1)" stroke="rgba(6,182,212,0.5)" strokeWidth="2" />
            <circle cx="280" cy="155" r="22" fill="rgba(6,182,212,0.1)" stroke="rgba(6,182,212,0.5)" strokeWidth="2" />
            <rect x="110" y="50" width="80" height="40" rx="5" fill="rgba(6,182,212,0.07)" stroke="rgba(6,182,212,0.25)" strokeWidth="1" />
            <rect x="210" y="50" width="80" height="40" rx="5" fill="rgba(6,182,212,0.07)" stroke="rgba(6,182,212,0.25)" strokeWidth="1" />
          </svg>

          {/* License plate on car */}
          <div
            className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-2 px-4 py-1 bg-white/90 rounded border-2 border-blue-900 text-blue-900 font-black text-sm tracking-widest"
            style={{ boxShadow: "0 0 18px rgba(6,182,212,0.9), 0 0 40px rgba(6,182,212,0.5)" }}
          >
            51H-123.45
          </div>
        </div>
      </div>

      {/* Scanning line animation */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-2xl">
        <div
          className="absolute left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent opacity-80"
          style={{ animation: "scanLine 2.8s ease-in-out infinite" }}
        />
      </div>

      {/* Corner brackets */}
      {[
        "top-3 left-3 border-t-2 border-l-2 rounded-tl-lg",
        "top-3 right-3 border-t-2 border-r-2 rounded-tr-lg",
        "bottom-3 left-3 border-b-2 border-l-2 rounded-bl-lg",
        "bottom-3 right-3 border-b-2 border-r-2 rounded-br-lg",
      ].map((cls, i) => (
        <div key={i} className={`absolute w-8 h-8 border-cyan-400 ${cls}`} />
      ))}

      {/* AI scanning label */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-black/60 backdrop-blur-sm border border-cyan-500/40 rounded-full px-4 py-1.5">
        <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
        <span className="text-cyan-400 text-xs font-mono tracking-widest uppercase">AI đang quét biển số...</span>
      </div>

      {/* Glow overlay edges */}
      <div className="absolute inset-0 rounded-2xl pointer-events-none" style={{ boxShadow: "inset 0 0 40px rgba(6,182,212,0.15)" }} />
    </div>
  );
}

function PlateDisplay() {
  return (
    <div className="flex items-center justify-center gap-6 py-3">
      <div className="flex items-center gap-3">
        <CheckCircle2 className="w-7 h-7 text-green-400 shrink-0" style={{ filter: "drop-shadow(0 0 8px #4ade80)" }} />
        <span className="text-green-400 font-bold text-sm tracking-widest uppercase">Nhận diện thành công</span>
      </div>
      <div
        className="px-8 py-3 bg-white rounded-lg border-4 border-blue-800 font-black text-blue-900 text-4xl tracking-[0.15em]"
        style={{ boxShadow: "0 0 24px rgba(6,182,212,0.8), 0 0 60px rgba(6,182,212,0.4)" }}
      >
        51H-123.45
      </div>
    </div>
  );
}

export default function KioskPage() {
  const now = useRealTimeClock();
  const [selected, setSelected] = useState(2);
  const [payMethod, setPayMethod] = useState("wallet");
  const [currentStep] = useState(1);
  const pkg = PACKAGES.find(p => p.id === selected)!;

  const timeStr = now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const dateStr = now.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });

  return (
    <div
      className="w-screen h-screen bg-[#05080f] text-white overflow-hidden select-none"
      style={{ fontFamily: "'Inter', 'SF Pro Display', system-ui, sans-serif" }}
    >
      <style>{`
        @keyframes scanLine {
          0% { top: 0%; opacity: 0; }
          5% { opacity: 1; }
          95% { opacity: 1; }
          100% { top: 100%; opacity: 0; }
        }
        @keyframes pulseGlow {
          0%, 100% { opacity: 0.5; }
          50% { opacity: 1; }
        }
        @keyframes borderGlow {
          0%, 100% { box-shadow: 0 0 15px rgba(6,182,212,0.3), inset 0 0 15px rgba(6,182,212,0.05); }
          50% { box-shadow: 0 0 35px rgba(6,182,212,0.6), inset 0 0 25px rgba(6,182,212,0.1); }
        }
        @keyframes ripple {
          0% { transform: scale(1); opacity: 0.6; }
          100% { transform: scale(2.5); opacity: 0; }
        }
        @keyframes float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-6px); }
        }
        @keyframes shimmer {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
        .card-glow-cyan { animation: borderGlow 3s ease-in-out infinite; }
        .badge-shimmer {
          background: linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.2) 50%, transparent 100%);
          background-size: 200% 100%;
          animation: shimmer 2s linear infinite;
        }
      `}</style>

      <div className="w-full h-full grid" style={{ gridTemplateColumns: "260px 1fr", gridTemplateRows: "1fr auto" }}>

        {/* ───── LEFT SIDEBAR ───── */}
        <div
          className="row-span-2 flex flex-col border-r border-cyan-900/40"
          style={{ background: "linear-gradient(180deg, #080c18 0%, #05080f 100%)" }}
        >
          {/* Logo */}
          <div className="px-6 pt-7 pb-5 border-b border-cyan-900/30">
            <div className="flex items-center gap-3 mb-1">
              <div
                className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center"
                style={{ boxShadow: "0 0 20px rgba(6,182,212,0.3)" }}
              >
                <Droplets className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <div className="font-black text-xl tracking-widest leading-none">SMART<span className="text-cyan-400">WASH</span></div>
                <div className="text-[10px] text-cyan-700 font-mono tracking-[0.2em] mt-0.5">SMART CAR WASH SYSTEM</div>
              </div>
            </div>
          </div>

          {/* Clock & Weather */}
          <div className="px-6 py-5 border-b border-cyan-900/30">
            <div
              className="text-5xl font-black font-mono tracking-wider text-cyan-300 mb-1"
              style={{ textShadow: "0 0 20px rgba(6,182,212,0.5)" }}
            >
              {timeStr}
            </div>
            <div className="text-xs text-slate-400 capitalize">{dateStr}</div>
            <div className="flex items-center gap-2 mt-3 text-sm text-slate-300">
              <CloudSun className="w-4 h-4 text-yellow-400" />
              <span>28°C — Nắng nhẹ</span>
            </div>
          </div>

          {/* Process Steps */}
          <div className="px-6 py-5 flex-1">
            <div className="text-[10px] font-bold text-cyan-700 uppercase tracking-[0.2em] mb-4">Quy trình rửa xe</div>
            <div className="flex flex-col gap-1">
              {STEPS.map((step, i) => {
                const done = i < currentStep;
                const active = i === currentStep;
                const Icon = step.icon;
                return (
                  <div key={i} className="flex items-center gap-3 relative">
                    {/* connector */}
                    {i < STEPS.length - 1 && (
                      <div className={`absolute left-[15px] top-8 w-[2px] h-6 ${done ? "bg-cyan-500" : "bg-slate-700"}`} />
                    )}
                    <div className={`w-8 h-8 rounded-full border-2 flex items-center justify-center shrink-0 z-10 transition-all duration-300 ${
                      done ? "bg-cyan-500 border-cyan-500" :
                      active ? "bg-cyan-500/20 border-cyan-400" :
                      "bg-slate-800 border-slate-700"
                    }`}
                      style={active ? { boxShadow: "0 0 15px rgba(6,182,212,0.5)" } : {}}
                    >
                      <Icon className={`w-3.5 h-3.5 ${done ? "text-black" : active ? "text-cyan-400" : "text-slate-600"}`} />
                    </div>
                    <div className="py-2.5">
                      <div className={`text-sm font-semibold ${done ? "text-cyan-400" : active ? "text-white" : "text-slate-600"}`}>
                        {step.label}
                      </div>
                    </div>
                    {active && (
                      <ChevronRight className="w-4 h-4 text-cyan-400 ml-auto animate-pulse" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Hotline */}
          <div className="px-6 py-5 border-t border-cyan-900/30">
            <div className="flex items-center gap-2 text-slate-400 text-xs">
              <Phone className="w-4 h-4 text-cyan-600" />
              <div>
                <div className="text-[10px] uppercase tracking-widest text-slate-600">Hỗ trợ khách hàng</div>
                <div className="text-cyan-400 font-mono font-bold text-sm mt-0.5">1900 1234</div>
              </div>
            </div>
            <div className="flex items-center gap-1 mt-3">
              <Wifi className="w-3 h-3 text-green-400" />
              <span className="text-[10px] text-green-400 font-mono">ONLINE</span>
              <span className="mx-1 text-slate-700">•</span>
              <span className="text-[10px] text-slate-500 font-mono">v2.4.1</span>
            </div>
          </div>
        </div>

        {/* ───── MAIN AREA ───── */}
        <div className="flex flex-col overflow-hidden">

          {/* Top: Camera + Services (split) */}
          <div className="flex flex-1 min-h-0 gap-0">

            {/* Camera Section */}
            <div
              className="flex flex-col p-6 gap-4 border-r border-cyan-900/30"
              style={{ flex: "0 0 50%", background: "linear-gradient(135deg, #060a16 0%, #05080f 100%)" }}
            >
              <div>
                <div className="text-[11px] font-bold text-cyan-600 uppercase tracking-[0.25em] mb-1">Hệ thống AI</div>
                <h2
                  className="text-2xl font-black uppercase tracking-widest"
                  style={{ textShadow: "0 0 30px rgba(6,182,212,0.4)" }}
                >
                  Nhận diện biển số
                </h2>
                <p className="text-slate-400 text-sm mt-1">Camera AI đang nhận diện biển số xe của bạn</p>
              </div>

              {/* Scanner */}
              <ScannerBox />

              {/* Plate result */}
              <div
                className="rounded-xl border border-green-500/30 bg-green-500/5 px-4 py-2"
                style={{ boxShadow: "0 0 20px rgba(74,222,128,0.1)" }}
              >
                <PlateDisplay />
              </div>

              {/* Vehicle info row */}
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: "Loại xe", value: "Sedan" },
                  { label: "Màu sắc", value: "Trắng bạc" },
                  { label: "Vào lúc", value: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) },
                ].map(({ label, value }) => (
                  <div key={label} className="bg-slate-800/50 border border-slate-700/50 rounded-lg p-3">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider">{label}</div>
                    <div className="text-white font-bold text-sm mt-1">{value}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Service Selection */}
            <div
              className="flex flex-col p-6 gap-4"
              style={{ flex: "0 0 50%", background: "#05080f" }}
            >
              <div>
                <div className="text-[11px] font-bold text-cyan-600 uppercase tracking-[0.25em] mb-1">Bước 2 / 3</div>
                <h2 className="text-2xl font-black uppercase tracking-widest">Chọn dịch vụ</h2>
              </div>

              <div className="flex flex-col gap-3 flex-1">
                {PACKAGES.map((pkg) => {
                  const isSelected = selected === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      onClick={() => setSelected(pkg.id)}
                      className={`relative rounded-2xl border-2 p-4 text-left transition-all duration-300 group ${
                        isSelected
                          ? `${pkg.border} ${pkg.selectedBg} ${pkg.glow}`
                          : "border-slate-700/50 bg-slate-900/40 hover:border-slate-600"
                      }`}
                      style={isSelected && pkg.color === "cyan" ? { boxShadow: "0 0 30px rgba(6,182,212,0.4)" } :
                             isSelected && pkg.color === "blue" ? { boxShadow: "0 0 30px rgba(59,130,246,0.4)" } :
                             isSelected && pkg.color === "yellow" ? { boxShadow: "0 0 30px rgba(234,179,8,0.3)" } : {}}
                    >
                      {/* Badge */}
                      {pkg.badge && (
                        <div className={`absolute top-3 right-3 px-2 py-0.5 rounded-full text-[10px] font-black tracking-wider overflow-hidden ${
                          pkg.color === "yellow" ? "bg-yellow-500/20 text-yellow-400 border border-yellow-500/40" : "bg-blue-500/20 text-blue-400 border border-blue-500/40"
                        }`}>
                          <span className="relative z-10">{pkg.badge}</span>
                          {isSelected && <span className="absolute inset-0 badge-shimmer" />}
                        </div>
                      )}

                      <div className="flex items-start gap-4">
                        {/* Icon */}
                        <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${isSelected ? pkg.bg : "bg-slate-800"}`}>
                          <Car className={`w-5 h-5 ${isSelected ? pkg.accent : "text-slate-500"}`} />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline gap-3 mb-2">
                            <span className={`font-black text-lg tracking-wider ${isSelected ? pkg.accent : "text-slate-300"}`}>{pkg.name}</span>
                            <span className="text-slate-500 text-xs font-mono">{pkg.nameEn}</span>
                          </div>

                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {pkg.features.map((f) => (
                              <span key={f} className="flex items-center gap-1 text-xs text-slate-400">
                                <span className={`w-1 h-1 rounded-full ${isSelected ? pkg.accent : "bg-slate-600"}`} style={{ background: isSelected ? "currentColor" : undefined }} />
                                {f}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className={`font-black text-xl tabular-nums ${isSelected ? pkg.accent : "text-slate-400"}`}>
                            {pkg.price.toLocaleString("vi-VN")}đ
                          </div>
                          <div className="text-slate-500 text-xs mt-0.5">~{pkg.time} phút</div>
                        </div>
                      </div>

                      {/* Selected indicator bar */}
                      {isSelected && (
                        <div className={`absolute bottom-0 left-6 right-6 h-[2px] rounded-full ${
                          pkg.color === "cyan" ? "bg-cyan-400" : pkg.color === "blue" ? "bg-blue-400" : "bg-yellow-400"
                        }`} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ───── PAYMENT SECTION ───── */}
          <div
            className="border-t border-cyan-900/30 px-6 py-4"
            style={{ background: "linear-gradient(90deg, #060a16 0%, #08101f 50%, #060a16 100%)" }}
          >
            <div className="flex items-center gap-6">

              {/* Payment methods */}
              <div className="flex flex-col gap-2 shrink-0">
                <div className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">Thanh toán</div>
                <div className="flex gap-2">
                  {PAYMENT_METHODS.map((m) => {
                    const Icon = m.icon;
                    const isActive = payMethod === m.id;
                    return (
                      <button
                        key={m.id}
                        onClick={() => setPayMethod(m.id)}
                        className={`flex flex-col items-center gap-1 px-3 py-2 rounded-xl border transition-all duration-200 ${
                          isActive
                            ? "border-cyan-500/70 bg-cyan-500/15 text-cyan-300"
                            : "border-slate-700 bg-slate-800/50 text-slate-500 hover:border-slate-600"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span className="text-[9px] whitespace-nowrap font-medium">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Divider */}
              <div className="w-px h-16 bg-slate-700/50 shrink-0" />

              {/* QR Code */}
              <div className="flex items-center gap-4 shrink-0">
                <div
                  className="w-20 h-20 bg-white rounded-xl flex items-center justify-center"
                  style={{ boxShadow: "0 0 20px rgba(6,182,212,0.3)" }}
                >
                  {/* QR pattern placeholder */}
                  <div className="grid grid-cols-5 gap-[2px] p-1">
                    {Array.from({ length: 25 }).map((_, i) => (
                      <div
                        key={i}
                        className={`w-2.5 h-2.5 rounded-[1px] ${[0,1,2,5,7,10,12,14,17,19,20,21,22,6,13,18,24,3,23,8].includes(i) ? "bg-black" : "bg-white"}`}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500 uppercase tracking-widest">Quét để thanh toán</div>
                  <div className="text-xs text-cyan-400 font-mono mt-1">SMARTWASH-51H12345</div>
                  <div className="text-[10px] text-slate-600 mt-1">Hết hạn sau: 04:58</div>
                </div>
              </div>

              {/* Divider */}
              <div className="w-px h-16 bg-slate-700/50 shrink-0" />

              {/* Bill summary */}
              <div className="flex-1">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-slate-400 text-sm">{pkg.name} — {pkg.nameEn}</span>
                  <span className="text-white font-bold font-mono">{pkg.price.toLocaleString("vi-VN")}đ</span>
                </div>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-slate-500 text-xs">Số dư ví khách hàng</span>
                  <span className="text-cyan-400 font-mono text-sm font-bold">500,000đ</span>
                </div>
                <div className="h-px bg-slate-700/50 my-2" />
                <div className="flex justify-between items-center">
                  <span className="text-slate-300 font-semibold text-sm uppercase tracking-wider">Tổng thanh toán</span>
                  <span
                    className="text-2xl font-black font-mono text-white"
                    style={{ textShadow: "0 0 20px rgba(6,182,212,0.5)" }}
                  >
                    {pkg.price.toLocaleString("vi-VN")}đ
                  </span>
                </div>
              </div>

              {/* Divider */}
              <div className="w-px h-16 bg-slate-700/50 shrink-0" />

              {/* CTA Buttons */}
              <div className="flex flex-col gap-2 shrink-0 w-48">
                <button className="w-full py-2.5 px-4 rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-300 text-sm font-bold tracking-wide hover:bg-cyan-500/20 transition-all">
                  SỬ DỤNG SỐ DƯ
                </button>
                <button
                  className="w-full py-3 px-4 rounded-xl font-black text-black text-sm tracking-widest relative overflow-hidden group"
                  style={{
                    background: "linear-gradient(135deg, #06b6d4, #3b82f6)",
                    boxShadow: "0 0 30px rgba(6,182,212,0.5), 0 4px 20px rgba(6,182,212,0.3)",
                  }}
                >
                  <span className="relative z-10 flex items-center justify-center gap-2">
                    <Droplets className="w-4 h-4" />
                    BẮT ĐẦU RỬA XE
                  </span>
                  <span
                    className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity"
                    style={{ background: "linear-gradient(135deg, #22d3ee, #60a5fa)" }}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* ───── FOOTER ───── */}
        <div
          className="col-start-2 border-t border-slate-800/60 flex items-center justify-center gap-10 py-2.5"
          style={{ background: "#040610" }}
        >
          {[
            { icon: ShieldCheck, label: "An toàn tuyệt đối", color: "text-green-400" },
            { icon: Droplets, label: "Tiết kiệm nước", color: "text-blue-400" },
            { icon: Zap, label: "Công nghệ AI", color: "text-yellow-400" },
            { icon: Leaf, label: "Thân thiện môi trường", color: "text-emerald-400" },
            { icon: Star, label: "Chất lượng 5 sao", color: "text-orange-400" },
          ].map(({ icon: Icon, label, color }) => (
            <div key={label} className="flex items-center gap-2">
              <Icon className={`w-4 h-4 ${color}`} />
              <span className="text-slate-500 text-xs tracking-wide">{label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
