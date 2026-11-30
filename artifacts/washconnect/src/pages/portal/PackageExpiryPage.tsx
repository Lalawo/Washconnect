import { useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useListPackageExpiries } from "@workspace/api-client-react";
import { Module, PageHeading, Panel, QueryState, StatusTag, textInputClass } from "@/components/portal/PortalPrimitives";

const pageSize = 50;

export default function PackageExpiryPage() {
  const [status, setStatus] = useState<"expiring" | "expired" | "all">("expiring");
  const [days, setDays] = useState(30);
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const query = useListPackageExpiries({
    status,
    days,
    search: search.trim() || undefined,
    limit: pageSize,
    offset,
  });
  const data = query.data;

  return <Module>
    <PageHeading
      eyebrow="Super Admin / Programs & Packages"
      title="Package Balances & Expiry"
      description="Theo dõi số lượt còn lại, phương tiện được gắn và thời hạn dùng của các gói đã cấp trên toàn mạng lưới."
      action={<div className="flex items-center gap-2 rounded-lg border border-[#d5e1de] bg-white px-3 py-2 text-xs font-semibold text-[#55736e]"><CalendarClock className="h-4 w-4" />Theo dõi toàn mạng</div>}
    />

    <div className="mb-4 grid gap-3 sm:grid-cols-3">
      <Panel className="p-4"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#81918e]">Bản ghi phù hợp</p><p className="mt-2 text-2xl font-semibold text-[#294346]">{data?.total ?? "—"}</p></Panel>
      <Panel className="p-4"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#81918e]">Cửa sổ sắp hết hạn</p><p className="mt-2 text-2xl font-semibold text-[#294346]">{days} ngày</p></Panel>
      <Panel className="p-4"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#81918e]">Phạm vi</p><p className="mt-2 text-sm font-semibold text-[#294346]">Gói của khách hàng toàn mạng</p></Panel>
    </div>

    <Panel className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[#e4ece9] p-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[#2c4547]">Danh sách quyền lợi đã cấp</h2>
          <p className="mt-1 text-xs text-[#82918f]">Ngày hết hạn và số lượt lấy trực tiếp từ sổ gói khách hàng.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="relative">
            <span className="sr-only">Tìm khách hàng, biển số hoặc gói</span>
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" />
            <input value={search} onChange={(event) => { setSearch(event.target.value); setOffset(0); }} className={`${textInputClass()} pl-9 sm:w-64`} placeholder="Tên, SĐT, biển số, mã gói" />
          </label>
          <select aria-label="Trạng thái hạn dùng" value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setOffset(0); }} className={`${textInputClass()} sm:w-44`}>
            <option value="expiring">Sắp hết hạn</option>
            <option value="expired">Đã hết hạn</option>
            <option value="all">Tất cả có hạn</option>
          </select>
          {status !== "expired" && <select aria-label="Khoảng ngày sắp hết hạn" value={days} onChange={(event) => { setDays(Number(event.target.value)); setOffset(0); }} className={`${textInputClass()} sm:w-36`}>
            <option value={7}>Trong 7 ngày</option>
            <option value={30}>Trong 30 ngày</option>
            <option value={90}>Trong 90 ngày</option>
          </select>}
        </div>
      </div>

      {query.isLoading ? <QueryState loading onRetry={() => void query.refetch()} />
        : query.isError ? <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} />
          : !data?.items.length ? <QueryState loading={false} onRetry={() => void query.refetch()} empty emptyTitle={status === "expiring" ? "Không có gói sắp hết hạn trong thời gian đã chọn" : "Không có gói phù hợp với bộ lọc"} />
            : <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left">
                <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.13em] text-[#718481]">
                  <th className="px-4 py-3 font-bold">Khách hàng / xe</th>
                  <th className="px-4 py-3 font-bold">Gói</th>
                  <th className="px-4 py-3 font-bold">Lượt còn lại</th>
                  <th className="px-4 py-3 font-bold">Ngày hết hạn</th>
                  <th className="px-4 py-3 font-bold">Phạm vi trạm</th>
                  <th className="px-4 py-3 font-bold">Trạng thái</th>
                </tr></thead>
                <tbody className="divide-y divide-[#edf1ef]">
                  {data.items.map((item) => <tr key={item.id} data-testid={`package-expiry-${item.id}`}>
                    <td className="px-4 py-3"><p className="text-xs font-semibold text-[#355153]">{item.customerName}</p><p className="mt-1 text-[11px] text-[#81918e]">{item.customerPhone}{item.vehiclePlate ? ` · ${item.vehiclePlate}` : ""}</p></td>
                    <td className="px-4 py-3"><p className="text-xs font-semibold text-[#355153]">{item.packageName}</p><p className="mt-1 font-mono text-[10px] text-[#81918e]">{item.packageCode}</p></td>
                    <td className="px-4 py-3 text-xs text-[#526c69]">{item.remainingUses} / {item.totalUses}{item.reservedUses ? <span className="ml-1 text-[10px] text-[#8a9b98]">({item.reservedUses} giữ chỗ)</span> : null}</td>
                    <td className="px-4 py-3"><p className="text-xs font-semibold text-[#526c69]">{new Date(item.expiresAt).toLocaleDateString("vi-VN")}</p><p className={`mt-1 text-[10px] ${item.daysUntilExpiry < 0 ? "text-[#a45245]" : item.daysUntilExpiry <= 7 ? "text-[#a2732a]" : "text-[#81918e]"}`}>{item.daysUntilExpiry < 0 ? `Quá hạn ${Math.abs(item.daysUntilExpiry)} ngày` : `Còn ${item.daysUntilExpiry} ngày`}</p></td>
                    <td className="px-4 py-3 text-xs text-[#718481]">{item.branchIds.length ? `${item.branchIds.length} trạm được phép` : "Toàn mạng"}</td>
                    <td className="px-4 py-3"><StatusTag value={item.status} /></td>
                  </tr>)}
                </tbody>
              </table>
            </div>}

      <div className="flex items-center justify-between border-t border-[#e4ece9] px-4 py-3">
        <p className="text-[11px] text-[#82918f]">{data ? `${data.total === 0 ? 0 : offset + 1}–${Math.min(offset + pageSize, data.total)} / ${data.total}` : "—"}</p>
        <div className="flex gap-2">
          <button onClick={() => setOffset(Math.max(0, offset - pageSize))} disabled={offset === 0 || query.isLoading} className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-semibold text-[#55736e] disabled:opacity-40"><ChevronLeft className="h-4 w-4" />Trước</button>
          <button onClick={() => setOffset(offset + pageSize)} disabled={!data || offset + pageSize >= data.total || query.isLoading} className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-semibold text-[#55736e] disabled:opacity-40">Tiếp<ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
    </Panel>
  </Module>;
}
