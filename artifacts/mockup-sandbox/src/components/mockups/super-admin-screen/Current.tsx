import "./_group.css";
import { ArrowUpRight, Pencil, Plus, Search } from "lucide-react";
import { useState, type ReactNode } from "react";

const partners = [
  { name: "Saigon Auto Care", code: "VN-HCM-001", organization: "Saigon Mobility Group", locations: 8, status: "Hoạt động", tone: "green" },
  { name: "Hanoi Clean Mobility", code: "VN-HN-004", organization: "Northern Auto Services", locations: 5, status: "Hoạt động", tone: "green" },
  { name: "Central Wash Network", code: "VN-DN-002", organization: "Central Mobility Holdings", locations: 3, status: "Chờ rà soát", tone: "amber" },
];

function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="module-heading mb-5 flex flex-col gap-3 rounded-2xl border border-[#d9e5e3] bg-[linear-gradient(115deg,#f0f7f4_0%,#ffffff_72%)] p-4 shadow-[0_2px_8px_rgba(23,54,57,.035)] sm:p-5 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0">
        <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-[#d4e7df] bg-white/80 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.16em] text-[#187276]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#35a596]" />
          {eyebrow}
        </div>
        <h1 className="text-[clamp(1.55rem,2.4vw,2rem)] font-semibold leading-tight tracking-[-.04em] text-[#1b3035]">{title}</h1>
        <p className="mt-1.5 max-w-3xl text-xs leading-5 text-[#687d81]">{description}</p>
      </div>
      {action && <div className="wc-header-actions flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

export function Current() {
  const [query, setQuery] = useState("");
  const rows = partners.filter((partner) => `${partner.name} ${partner.code}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <main className="min-h-screen bg-[#f5f8f6] p-5 text-[#20383b] sm:p-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-5 flex items-center gap-2 text-[10px] font-semibold text-[#7a8d88]">
          <span>WashConnect</span><span className="text-[#b4c1bc]">/</span><span>Super Admin</span><span className="text-[#b4c1bc]">/</span><span className="text-[#24736e]">Partner Management</span>
        </div>
        <PageHeading
          eyebrow="Quản trị mạng lưới / danh mục"
          title="Đối tác"
          description="Các đơn vị đối tác chịu trách nhiệm vận hành những địa điểm được phân công."
          action={<button className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-[#176c70] px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#105b60]"><Plus className="h-4 w-4" />Thêm đối tác</button>}
        />
        <section className="overflow-hidden rounded-xl border border-[#dce7e5] bg-white shadow-[0_2px_8px_rgba(23,54,57,.035)]">
          <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div><h2 className="text-sm font-semibold text-[#2c4547]">Danh mục đối tác</h2><p className="mt-1 text-xs text-[#82918f]">Liên kết giữa đối tác và tổ chức</p></div>
            <label className="relative w-full sm:max-w-xs"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={query} onChange={(event) => setQuery(event.target.value)} className="min-h-9 w-full rounded-lg border border-[#d5e1de] bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df]" placeholder="Tìm đối tác" aria-label="Tìm đối tác" /></label>
          </div>
          <div className="divide-y divide-[#edf1ef] md:hidden">
            {rows.map((partner) => <article key={partner.code} className="p-4">
              <div className="flex items-start justify-between gap-3"><div><b className="text-sm">{partner.name}</b><p className="mt-1 font-mono text-[10px] text-[#718481]">{partner.code}</p></div><span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${partner.tone === "green" ? "border-[#c3e5d8] bg-[#eef8f2] text-[#237152]" : "border-[#eadcb4] bg-[#fff9e9] text-[#876a1f]"}`}>{partner.status}</span></div>
              <p className="mt-2 text-xs text-[#526c6b]">{partner.organization}</p><p className="mt-1 text-[10px] text-[#718481]">{partner.locations} trạm đang quản lý</p>
              <div className="mt-3 flex gap-1 border-t border-[#edf1ef] pt-2"><button className="inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]">Mở 360° <ArrowUpRight className="h-3 w-3" /></button><button className="inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]"><Pencil className="h-3 w-3" />Sửa</button></div>
            </article>)}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-left">
              <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Đối tác</th><th className="px-5 py-3 font-bold">Tổ chức</th><th className="px-5 py-3 font-bold">Trạm</th><th className="px-5 py-3 font-bold">Trạng thái</th><th className="px-5 py-3" /></tr></thead>
              <tbody className="divide-y divide-[#edf1ef]">
                {rows.map((partner) => <tr key={partner.code} className="transition-colors hover:bg-[#f8fbf9]">
                  <td className="px-5 py-4"><b className="text-sm font-semibold text-[#2e4648]">{partner.name}</b><p className="mt-1 font-mono text-[10px] text-[#718481]">{partner.code}</p></td>
                  <td className="px-5 py-4 text-xs text-[#526c6b]">{partner.organization}</td><td className="px-5 py-4 text-xs text-[#526c6b]">{partner.locations} trạm</td>
                  <td className="px-5 py-4"><span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${partner.tone === "green" ? "border-[#c3e5d8] bg-[#eef8f2] text-[#237152]" : "border-[#eadcb4] bg-[#fff9e9] text-[#876a1f]"}`}>{partner.status}</span></td>
                  <td className="px-5 py-4 text-right"><button className="inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]">360° <ArrowUpRight className="h-3 w-3" /></button><button className="inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 py-2 text-xs font-semibold text-[#477b77] hover:bg-[#eef6f3]"><Pencil className="h-3 w-3" />Sửa</button></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
