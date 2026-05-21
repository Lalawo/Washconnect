import { useState } from "react";
import {
  Package, AlertTriangle, CheckCircle2, XCircle,
  TrendingDown, PlusCircle, Search, Filter, X
} from "lucide-react";

interface InventoryItem {
  id: number;
  name: string;
  nameVi: string;
  category: string;
  quantity: number;
  unit: string;
  minStock: number;
  costPerUnit: number;
  supplier: string;
}

const MOCK_INVENTORY: InventoryItem[] = [
  { id: 1,  name: "Pre-Wash Chemical",    nameVi: "Hóa chất xịt ban đầu",  category: "chemicals",   quantity: 48,   unit: "lít",   minStock: 20, costPerUnit: 85000,  supplier: "ChemViet Co."   },
  { id: 2,  name: "Snow Foam Shampoo",    nameVi: "Bọt tuyết rửa xe",      category: "chemicals",   quantity: 12,   unit: "lít",   minStock: 15, costPerUnit: 120000, supplier: "AutoCare VN"    },
  { id: 3,  name: "High-Pressure Pump",   nameVi: "Máy bơm áp lực",        category: "equipment",   quantity: 6,    unit: "cái",   minStock: 2,  costPerUnit: 4500000,supplier: "HydroTech VN"   },
  { id: 4,  name: "Carnauba Wax",         nameVi: "Sáp phủ Carnauba",      category: "chemicals",   quantity: 3,    unit: "kg",    minStock: 5,  costPerUnit: 350000, supplier: "WaxPro VN"      },
  { id: 5,  name: "RO Water Filter",      nameVi: "Màng lọc RO",           category: "equipment",   quantity: 8,    unit: "cái",   minStock: 3,  costPerUnit: 280000, supplier: "FilterVN"       },
  { id: 6,  name: "Air Compressor Oil",   nameVi: "Dầu máy nén khí",       category: "consumables", quantity: 0,    unit: "lít",   minStock: 4,  costPerUnit: 95000,  supplier: "LubriViet"      },
  { id: 7,  name: "Vacuum Bag",           nameVi: "Túi lọc máy hút bụi",   category: "consumables", quantity: 120,  unit: "cái",   minStock: 30, costPerUnit: 8500,   supplier: "CleanSupply VN" },
  { id: 8,  name: "Microfiber Towel",     nameVi: "Khăn lau microfiber",   category: "supplies",    quantity: 85,   unit: "cái",   minStock: 40, costPerUnit: 35000,  supplier: "AutoCare VN"    },
  { id: 9,  name: "Foam Lance Nozzle",    nameVi: "Đầu phun bọt",          category: "equipment",   quantity: 2,    unit: "cái",   minStock: 4,  costPerUnit: 180000, supplier: "HydroTech VN"   },
  { id: 10, name: "Detailing Brush Set",  nameVi: "Bộ cọ chi tiết",        category: "supplies",    quantity: 15,   unit: "bộ",    minStock: 5,  costPerUnit: 145000, supplier: "AutoCare VN"    },
];

const CATEGORIES = ["", "chemicals", "equipment", "consumables", "supplies"];
const CAT_LABELS: Record<string, string> = {
  chemicals: "Hóa chất", equipment: "Thiết bị", consumables: "Vật tư tiêu hao", supplies: "Phụ tùng",
};

function getStatus(item: InventoryItem): { label: string; color: string; border: string; bg: string } {
  if (item.quantity === 0)               return { label: "Hết hàng",    color: "text-red-400",    border: "border-red-500/40",    bg: "bg-red-500/10"    };
  if (item.quantity < item.minStock)     return { label: "Sắp hết",     color: "text-orange-400", border: "border-orange-500/40", bg: "bg-orange-500/10" };
  return                                        { label: "Đủ hàng",     color: "text-green-400",  border: "border-green-500/40",  bg: "bg-green-500/10"  };
}

export default function AdminInventoryPage() {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");

  const filtered = MOCK_INVENTORY.filter(i => {
    const ok = !q || i.nameVi.toLowerCase().includes(q.toLowerCase()) || i.name.toLowerCase().includes(q.toLowerCase());
    const okCat = !cat || i.category === cat;
    return ok && okCat;
  });

  const total    = MOCK_INVENTORY.length;
  const ok       = MOCK_INVENTORY.filter(i => i.quantity >= i.minStock).length;
  const low      = MOCK_INVENTORY.filter(i => i.quantity > 0 && i.quantity < i.minStock).length;
  const out      = MOCK_INVENTORY.filter(i => i.quantity === 0).length;

  const totalValue = MOCK_INVENTORY.reduce((a, i) => a + i.quantity * i.costPerUnit, 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold text-cyan-600 uppercase tracking-[.25em] mb-1">Workshop Management</div>
          <h1 className="text-2xl font-black uppercase tracking-widest text-white">KHO VẬT TƯ</h1>
        </div>
        <button className="flex items-center gap-2 px-4 py-2 rounded-xl text-black text-sm font-bold"
          style={{ background: "linear-gradient(135deg,#06b6d4,#3b82f6)", boxShadow: "0 0 20px rgba(6,182,212,.4)" }}>
          <PlusCircle className="w-4 h-4" /> Nhập kho
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "Tổng mặt hàng",  value: total,                                    icon: Package,      color: "text-cyan-400",   border: "border-cyan-500/30",   glow: "rgba(6,182,212,.25)"  },
          { label: "Đủ hàng",        value: ok,                                        icon: CheckCircle2, color: "text-green-400",  border: "border-green-500/30",  glow: "rgba(34,197,94,.25)"  },
          { label: "Sắp hết",        value: low,                                       icon: TrendingDown, color: "text-orange-400", border: "border-orange-500/30", glow: "rgba(234,88,12,.25)"  },
          { label: "Tổng giá trị",   value: `${(totalValue/1000000).toFixed(1)}M đ`,  icon: Package,      color: "text-yellow-400", border: "border-yellow-500/30", glow: "rgba(234,179,8,.25)"  },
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

      {out > 0 && (
        <div className="flex items-center gap-3 p-3.5 rounded-xl border border-red-500/30 bg-red-500/5">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span className="text-sm text-red-400 font-bold">{out} mặt hàng đã hết — cần nhập kho ngay!</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm vật tư…"
            className="w-full rounded-xl border border-slate-700 bg-slate-800/60 pl-9 pr-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-500 transition-colors" />
          {q && <button onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2"><X className="w-3.5 h-3.5 text-slate-500 hover:text-white" /></button>}
        </div>
        <div className="flex gap-1 p-1 rounded-xl border border-slate-700 bg-slate-800/40">
          {CATEGORIES.map(c => (
            <button key={c} onClick={() => setCat(c)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${cat === c ? "bg-cyan-500/20 text-cyan-400 border border-cyan-500/50" : "text-slate-500 hover:text-slate-300"}`}>
              {c ? CAT_LABELS[c] : "Tất cả"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 text-xs text-slate-500"><Filter className="w-3.5 h-3.5" />{filtered.length} mặt hàng</div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-800/60 overflow-hidden">
        <div className="grid text-[10px] font-black uppercase tracking-[.2em] text-slate-600 bg-slate-900/80 px-5 py-3 border-b border-slate-800/60"
          style={{ gridTemplateColumns: "2fr 100px 80px 60px 100px 110px 100px" }}>
          <span>Tên vật tư</span>
          <span>Danh mục</span>
          <span className="text-right">Số lượng</span>
          <span>Đơn vị</span>
          <span className="text-right">Tồn tối thiểu</span>
          <span className="text-right">Đơn giá</span>
          <span className="text-right">Trạng thái</span>
        </div>
        <div className="divide-y divide-slate-800/50">
          {filtered.map((item, i) => {
            const st = getStatus(item);
            const pct = Math.min(100, item.minStock > 0 ? (item.quantity / (item.minStock * 2)) * 100 : 100);
            return (
              <div key={item.id} className={`grid items-center px-5 py-3 ${i % 2 === 0 ? "bg-slate-900/20" : ""}`}
                style={{ gridTemplateColumns: "2fr 100px 80px 60px 100px 110px 100px" }}>
                <div>
                  <div className="text-sm font-bold text-white">{item.nameVi}</div>
                  <div className="text-[10px] text-slate-600">{item.name} · {item.supplier}</div>
                  {/* mini bar */}
                  <div className="mt-1 h-1 rounded-full bg-slate-800 overflow-hidden w-24">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, background: item.quantity === 0 ? "#ef4444" : item.quantity < item.minStock ? "#f97316" : "#06b6d4" }} />
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-700/50 border border-slate-600/50 text-slate-400">
                    {CAT_LABELS[item.category] ?? item.category}
                  </span>
                </div>
                <div className={`text-right text-sm font-black font-mono ${item.quantity === 0 ? "text-red-400" : item.quantity < item.minStock ? "text-orange-400" : "text-white"}`}>
                  {item.quantity}
                </div>
                <div className="text-xs text-slate-500">{item.unit}</div>
                <div className="text-right text-xs text-slate-500 font-mono">{item.minStock} {item.unit}</div>
                <div className="text-right text-sm font-mono text-slate-300">{item.costPerUnit.toLocaleString("vi-VN")}đ</div>
                <div className="flex justify-end">
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[9px] font-black uppercase ${st.color} ${st.border} ${st.bg}`}>
                    {item.quantity === 0 ? <XCircle className="w-2.5 h-2.5" /> : item.quantity < item.minStock ? <AlertTriangle className="w-2.5 h-2.5" /> : <CheckCircle2 className="w-2.5 h-2.5" />}
                    {st.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
