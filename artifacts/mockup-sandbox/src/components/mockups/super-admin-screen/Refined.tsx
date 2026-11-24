import "./_group.css";
import {
  ArrowUpRight,
  Building2,
  Check,
  CirclePlus,
  Command,
  MapPin,
  Pencil,
  Search,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";

const partners = [
  { name: "Saigon Auto Care", code: "VN-HCM-001", organization: "Saigon Mobility Group", locations: 8, status: "Hoạt động", tone: "active" },
  { name: "Hanoi Clean Mobility", code: "VN-HN-004", organization: "Northern Auto Services", locations: 5, status: "Hoạt động", tone: "active" },
  { name: "Central Wash Network", code: "VN-DN-002", organization: "Central Mobility Holdings", locations: 3, status: "Chờ rà soát", tone: "review" },
];

type Partner = (typeof partners)[number];

function Status({ partner }: { partner: Partner }) {
  const isActive = partner.tone === "active";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${isActive ? "bg-[#e5f1eb] text-[#326a52]" : "bg-[#f7edda] text-[#8a6425]"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${isActive ? "bg-[#57936d]" : "bg-[#c18a38]"}`} />
      {partner.status}
    </span>
  );
}

export function Refined() {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"list" | "compact">("list");
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<"add" | "edit" | null>(null);
  const [selected, setSelected] = useState<Partner | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const rows = useMemo(
    () => partners.filter((partner) => `${partner.name} ${partner.code} ${partner.organization}`.toLowerCase().includes(query.toLowerCase().trim())),
    [query],
  );

  const announce = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3000);
  };

  const openEdit = (partner: Partner) => {
    setSelected(partner);
    setDialog("edit");
    setMenuFor(null);
  };

  return (
    <main className="min-h-[100dvh] bg-[#f2f4ee] px-4 py-5 text-[#213a37] sm:px-7 sm:py-8 lg:px-10">
      <div className="mx-auto max-w-[1180px]">
        <nav aria-label="Breadcrumb" className="mb-7 flex items-center gap-2 text-[11px] font-medium tracking-wide text-[#788780]">
          <span className="font-bold text-[#284c45]">WashConnect</span>
          <span className="text-[#b1b9ae]">/</span><span>Super Admin</span>
          <span className="text-[#b1b9ae]">/</span><span className="text-[#365d50]">Đối tác</span>
        </nav>

        <header className="mb-7 grid gap-5 border-b border-[#d8dfd3] pb-6 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-[#718276]">
              <span className="h-px w-6 bg-[#b57650]" /> Mạng lưới · Quản trị
            </div>
            <h1 className="text-[clamp(2rem,5vw,3.1rem)] font-semibold leading-[1.02] tracking-[-.055em] text-[#203b36]">Đối tác</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-[#64746d]">Theo dõi đơn vị vận hành và phạm vi trạm trên toàn mạng lưới.</p>
          </div>
          <button
            type="button"
            onClick={() => { setSelected(null); setDialog("add"); }}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#24584c] px-4 text-xs font-semibold text-[#f5f5e9] shadow-[0_3px_8px_rgba(33,67,57,.15)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#19493e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b57650] focus-visible:ring-offset-2"
          >
            <CirclePlus className="h-4 w-4" /> Thêm đối tác
          </button>
        </header>

        <section aria-label="Tổng quan danh mục" className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#d9e0d5] bg-[#d9e0d5] sm:max-w-[500px]">
          <div className="bg-[#f8f8f2] px-4 py-3.5 sm:px-5">
            <p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#7e8b7f]">Tổng đối tác</p>
            <div className="mt-1 flex items-baseline gap-2"><span className="font-mono text-2xl font-medium tracking-[-.06em] text-[#27483e]">03</span><span className="text-[11px] text-[#738078]">đơn vị</span></div>
          </div>
          <div className="bg-[#f8f8f2] px-4 py-3.5 sm:px-5">
            <p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#7e8b7f]">Trạm đang quản lý</p>
            <div className="mt-1 flex items-baseline gap-2"><span className="font-mono text-2xl font-medium tracking-[-.06em] text-[#27483e]">16</span><span className="text-[11px] text-[#738078]">trạm</span></div>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-[#d8dfd3] bg-[#fbfbf6] shadow-[0_8px_24px_rgba(47,67,53,.045)]">
          <div className="flex flex-col gap-4 border-b border-[#e2e6dc] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#e8eee4] text-[#426657]"><Building2 className="h-[17px] w-[17px]" /></div>
              <div><h2 className="text-sm font-semibold tracking-[-.02em] text-[#2c443d]">Danh mục đối tác</h2><p className="mt-0.5 text-[11px] text-[#819087]">Liên kết giữa đối tác và tổ chức</p></div>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <label className="relative block min-w-0 sm:w-[260px]">
                <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#859187]" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm tên, mã hoặc tổ chức" aria-label="Tìm đối tác theo tên, mã hoặc tổ chức" className="h-10 w-full rounded-lg border border-[#d9e0d5] bg-[#fffefa] pl-9 pr-3 text-xs text-[#2b433b] outline-none transition focus:border-[#6f9781] focus:ring-2 focus:ring-[#dce9dc]" />
              </label>
              <div className="flex h-10 items-center justify-between rounded-lg border border-[#d9e0d5] bg-[#fffefa] p-1 sm:justify-start" aria-label="Kiểu hiển thị">
                <button type="button" onClick={() => setView("list")} aria-pressed={view === "list"} className={`rounded-md px-3 py-2 text-[10px] font-semibold transition ${view === "list" ? "bg-[#e7eee5] text-[#345d4c]" : "text-[#718078] hover:bg-[#f3f5ef]"}`}>Chi tiết</button>
                <button type="button" onClick={() => setView("compact")} aria-pressed={view === "compact"} className={`rounded-md px-3 py-2 text-[10px] font-semibold transition ${view === "compact" ? "bg-[#e7eee5] text-[#345d4c]" : "text-[#718078] hover:bg-[#f3f5ef]"}`}>Thu gọn</button>
              </div>
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#edf1e9] text-[#7a897c]"><Search className="h-5 w-5" /></div>
              <h3 className="mt-4 text-sm font-semibold text-[#344c41]">Không tìm thấy đối tác</h3>
              <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-[#7b8980]">Thử tìm bằng tên, mã đối tác hoặc tổ chức. Xóa nội dung tìm kiếm để xem lại danh mục.</p>
              <button type="button" onClick={() => setQuery("")} className="mt-4 rounded-md px-3 py-2 text-xs font-semibold text-[#376750] transition hover:bg-[#edf2eb]">Xóa tìm kiếm</button>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[720px] text-left">
                  <thead><tr className="bg-[#f1f4ed] text-[9px] font-bold uppercase tracking-[.14em] text-[#77857b]">
                    <th scope="col" className="px-5 py-3.5">Đơn vị đối tác</th><th scope="col" className="px-5 py-3.5">Tổ chức liên kết</th><th scope="col" className="px-5 py-3.5">Phạm vi</th><th scope="col" className="px-5 py-3.5">Trạng thái</th><th scope="col" className="px-5 py-3.5 text-right">Thao tác</th>
                  </tr></thead>
                  <tbody className="divide-y divide-[#e9ece4]">
                    {rows.map((partner, index) => <tr key={partner.code} className={`group transition-colors hover:bg-[#f6f7f1] ${view === "compact" ? "[&>td]:py-2.5" : ""}`}>
                      <td className="px-5 py-4"><div className="flex items-center gap-3"><span className="font-mono text-[10px] text-[#a1a99e]">0{index + 1}</span><div><p className="text-[13px] font-semibold text-[#2b443b]">{partner.name}</p><p className="mt-1 font-mono text-[10px] tracking-wide text-[#839087]">{partner.code}</p></div></div></td>
                      <td className="px-5 py-4 text-xs text-[#5e7066]">{partner.organization}</td>
                      <td className="px-5 py-4"><span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#53695d]"><MapPin className="h-3.5 w-3.5 text-[#89988a]" />{partner.locations} trạm</span></td>
                      <td className="px-5 py-4"><Status partner={partner} /></td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" aria-label={`Mở thông tin ${partner.name}`} onClick={() => announce(`Đang xem thông tin ${partner.name}`)} className="inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold text-[#47705e] transition hover:bg-[#eaf0e6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#91ad96]">360° <ArrowUpRight className="h-3 w-3" /></button>
                          <button type="button" aria-label={`Sửa ${partner.name}`} onClick={() => openEdit(partner)} className="inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold text-[#47705e] transition hover:bg-[#eaf0e6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#91ad96]"><Pencil className="h-3 w-3" />Sửa</button>
                        </div>
                      </td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
              <div className="divide-y divide-[#e9ece4] md:hidden">
                {rows.map((partner, index) => <article key={partner.code} className={`p-4 transition-colors hover:bg-[#f6f7f1] ${view === "compact" ? "py-3" : ""}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 gap-3"><span className="mt-0.5 font-mono text-[10px] text-[#a1a99e]">0{index + 1}</span><div className="min-w-0"><h3 className="break-words text-[13px] font-semibold text-[#2b443b]">{partner.name}</h3><p className="mt-1 font-mono text-[10px] tracking-wide text-[#839087]">{partner.code}</p></div></div><Status partner={partner} />
                  </div>
                  <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-[#5e7066]"><Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#89988a]" />{partner.organization}</p>
                  <div className="mt-2 flex items-center justify-between border-t border-[#e9ece4] pt-2.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#53695d]"><MapPin className="h-3.5 w-3.5 text-[#89988a]" />{partner.locations} trạm</span>
                    <div className="flex gap-1">
                      <button type="button" onClick={() => announce(`Đang xem thông tin ${partner.name}`)} className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-[#47705e] transition hover:bg-[#eaf0e6]">360° <ArrowUpRight className="h-3 w-3" /></button>
                      <button type="button" onClick={() => openEdit(partner)} className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-[#47705e] transition hover:bg-[#eaf0e6]"><Pencil className="h-3 w-3" />Sửa</button>
                    </div>
                  </div>
                </article>)}
              </div>
            </>
          )}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e6dc] bg-[#f8f8f2] px-4 py-3 text-[10px] text-[#7c8980] sm:px-5">
            <span>Hiển thị <b className="font-mono font-medium text-[#425d4e]">{rows.length.toString().padStart(2, "0")}</b> trên <b className="font-mono font-medium text-[#425d4e]">03</b> đối tác</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[#6d9b73]" /> Dữ liệu mạng lưới</span>
          </footer>
        </section>
        <div className="mt-5 flex items-center justify-between text-[10px] text-[#89938a]">
          <span>WashConnect <span className="mx-1 text-[#b6beb3]">·</span> Quản trị toàn quốc</span>
          <span className="hidden items-center gap-1.5 sm:inline-flex"><Command className="h-3 w-3" /> Không gian quản trị</span>
        </div>
      </div>

      {notice && <div role="status" className="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-lg bg-[#254c40] px-4 py-3 text-xs font-medium text-[#f6f5e9] shadow-lg"><Check className="h-4 w-4 text-[#b8d6ad]" />{notice}</div>}

      {dialog && <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDialog(null); }} className="fixed inset-0 z-40 flex items-end justify-center bg-[#1e302b]/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-5">
        <section role="dialog" aria-modal="true" aria-labelledby="dialog-title" className="w-full max-w-md rounded-t-2xl border border-[#d9e0d5] bg-[#fbfbf6] p-5 shadow-2xl sm:rounded-2xl sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div><p className="text-[9px] font-bold uppercase tracking-[.16em] text-[#829087]">Quản trị mạng lưới</p><h2 id="dialog-title" className="mt-1 text-lg font-semibold tracking-tight text-[#29443a]">{dialog === "add" ? "Thêm đối tác" : "Chỉnh sửa đối tác"}</h2></div>
            <button type="button" aria-label="Đóng" onClick={() => setDialog(null)} className="rounded-md p-2 text-[#78867c] transition hover:bg-[#edf1e9]"><X className="h-4 w-4" /></button>
          </div>
          <p className="mt-3 text-xs leading-5 text-[#718077]">{dialog === "add" ? "Tạo hồ sơ đối tác mới. Biểu mẫu này chỉ là bản xem trước, chưa lưu dữ liệu." : `Hồ sơ ${selected?.code} · Chỉnh sửa cục bộ trong bản xem trước.`}</p>
          {dialog === "add" ? <div className="mt-5 grid gap-3">
            <label className="grid gap-1.5 text-[11px] font-semibold text-[#52665a]">Tên đối tác<input autoFocus placeholder="Ví dụ: Mekong Wash Group" className="h-10 rounded-lg border border-[#d9e0d5] bg-[#fffefa] px-3 text-xs font-normal outline-none focus:border-[#6f9781] focus:ring-2 focus:ring-[#dce9dc]" /></label>
            <label className="grid gap-1.5 text-[11px] font-semibold text-[#52665a]">Mã đối tác<input placeholder="VD-HN-005" className="h-10 rounded-lg border border-[#d9e0d5] bg-[#fffefa] px-3 font-mono text-xs font-normal outline-none focus:border-[#6f9781] focus:ring-2 focus:ring-[#dce9dc]" /></label>
          </div> : <div className="mt-5 rounded-lg border border-[#e1e6dc] bg-[#f4f6ef] p-3 text-xs text-[#55695d]"><p><b className="text-[#344c40]">Tổ chức</b><span className="ml-2">{selected?.organization}</span></p><p className="mt-2"><b className="text-[#344c40]">Phạm vi</b><span className="ml-2">{selected?.locations} trạm</span></p></div>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => setDialog(null)} className="min-h-10 rounded-lg px-4 text-xs font-semibold text-[#68776d] transition hover:bg-[#eef1e9]">Đóng</button>
            <button type="button" onClick={() => { setDialog(null); announce(dialog === "add" ? "Biểu mẫu đối tác mới đã được đóng — chưa có dữ liệu nào được lưu." : `Đã đóng hồ sơ ${selected?.name} — thay đổi chưa được lưu.`); }} className="min-h-10 rounded-lg bg-[#e7eee5] px-4 text-xs font-semibold text-[#345d4c] transition hover:bg-[#dce8db]">{dialog === "add" ? "Đóng biểu mẫu" : "Hoàn tất"}</button>
          </div>
        </section>
      </div>}
    </main>
  );
}
