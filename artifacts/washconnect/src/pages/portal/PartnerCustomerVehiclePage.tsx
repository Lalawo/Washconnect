import { useMemo, useState, type FormEvent } from "react";
import {
  getListLocationsQueryKey,
  getListPartnerServiceHistoryQueryKey,
  useListLocations,
  useListPartnerServiceHistory,
} from "@workspace/api-client-react";
import {
  CalendarDays,
  CarFront,
  ChevronLeft,
  ChevronRight,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  ActionButton,
  LoadingRows,
  Module,
  PageHeading,
  Panel,
  QueryState,
  isPartner,
  usePortalAuth,
} from "@/components/portal/PortalPrimitives";

const PAGE_SIZE = 15;

function formatNumber(value: number) {
  return new Intl.NumberFormat("vi-VN").format(value);
}

function formatDateTime(value: string | Date) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString("vi-VN", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function vehicleTypeLabel(value: string) {
  const labels: Record<string, string> = {
    motorcycle: "Xe máy",
    car: "Ô tô",
    commercial: "Xe thương mại",
  };
  return labels[value.toLowerCase()] ?? value;
}

function washModeLabel(value: string) {
  const labels: Record<string, string> = {
    manual: "Nhân viên vận hành",
    self: "Tự phục vụ",
    automatic: "Tự động",
  };
  return labels[value.toLowerCase()] ?? value;
}

export function PartnerCustomerVehiclePage() {
  const { auth, query: authQuery } = usePortalAuth();
  const partner = isPartner(auth);
  const locationsQuery = useListLocations({
    query: {
      queryKey: getListLocationsQueryKey(),
      enabled: partner,
    },
  });
  const locations = locationsQuery.data ?? [];
  const [selectedLocationId, setSelectedLocationId] = useState(
    () => new URLSearchParams(window.location.search).get("locationId") ?? "",
  );
  const activeLocation =
    locations.find((location) => location.id === selectedLocationId) ?? locations[0];
  const [searchInput, setSearchInput] = useState("");
  const [dateFromInput, setDateFromInput] = useState("");
  const [dateToInput, setDateToInput] = useState("");
  const [washModeInput, setWashModeInput] = useState("");
  const [filters, setFilters] = useState({
    q: "",
    completedFrom: "",
    completedTo: "",
    washMode: "",
  });
  const [offset, setOffset] = useState(0);
  const historyParams = useMemo(
    () => ({
      partnerId: activeLocation?.partnerId ?? "",
      locationId: activeLocation?.id ?? "",
      ...(filters.q ? { q: filters.q } : {}),
      ...(filters.completedFrom ? { completedFrom: filters.completedFrom } : {}),
      ...(filters.completedTo ? { completedTo: filters.completedTo } : {}),
      ...(filters.washMode
        ? { washMode: filters.washMode as "manual" | "self" | "automatic" }
        : {}),
      limit: PAGE_SIZE,
      offset,
    }),
    [activeLocation?.id, activeLocation?.partnerId, filters, offset],
  );
  const historyQuery = useListPartnerServiceHistory(historyParams, {
    query: {
      queryKey: getListPartnerServiceHistoryQueryKey(historyParams),
      enabled: Boolean(partner && activeLocation?.partnerId && activeLocation.id),
    },
  });
  const history = historyQuery.data;
  const pageCount = history
    ? Math.max(1, Math.ceil(history.total / PAGE_SIZE))
    : 1;
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters({
      q: searchInput.trim(),
      completedFrom: dateFromInput,
      completedTo: dateToInput,
      washMode: washModeInput,
    });
    setOffset(0);
  }

  function clearFilters() {
    setSearchInput("");
    setDateFromInput("");
    setDateToInput("");
    setWashModeInput("");
    setFilters({ q: "", completedFrom: "", completedTo: "", washMode: "" });
    setOffset(0);
  }

  function selectLocation(locationId: string) {
    setSelectedLocationId(locationId);
    setOffset(0);
    const url = new URL(window.location.href);
    url.searchParams.set("locationId", locationId);
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }

  if (authQuery.isLoading) {
    return (
      <Module>
        <Panel><LoadingRows rows={5} /></Panel>
      </Module>
    );
  }

  if (!partner) {
    return (
      <Module>
        <Panel className="p-8 text-center" data-testid="partner-customer-vehicle-access-denied">
          <ShieldCheck className="mx-auto h-8 w-8 text-[#8aa6a0]" />
          <h1 className="mt-4 text-lg font-semibold text-[#30484a]">Chỉ tài khoản đối tác mới được mở tra cứu này.</h1>
          <p className="mt-2 text-sm text-[#718481]">Dữ liệu chỉ hiển thị theo địa điểm được phân công.</p>
        </Panel>
      </Module>
    );
  }

  return (
    <Module>
      <PageHeading
        eyebrow="Partner Portal / Customer & Vehicle"
        title="Khách hàng & phương tiện"
        description="Tra cứu khách và xe đã sử dụng dịch vụ tại các địa điểm được phân công."
      />

      <Panel className="mb-4 flex items-start gap-3 border-[#d5e8df] bg-[#f4faf6] p-4" data-testid="partner-customer-vehicle-scope">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#32806f]" />
        <div>
          <p className="text-xs font-semibold text-[#315c52]">Chỉ xem dữ liệu dịch vụ trong phạm vi của đối tác</p>
          <p className="mt-1 text-[11px] leading-5 text-[#6d8580]">Không bao gồm thông tin liên hệ riêng tư và không truy cập danh sách khách hàng toàn hệ thống.</p>
        </div>
      </Panel>

      <Panel className="overflow-hidden" data-testid="partner-customer-vehicle">
        {locationsQuery.isLoading ? (
          <LoadingRows rows={5} />
        ) : locationsQuery.isError ? (
          <QueryState
            loading={false}
            error={locationsQuery.error}
            onRetry={() => void locationsQuery.refetch()}
          />
        ) : locations.length === 0 ? (
          <div className="px-5 py-14 text-center" data-testid="partner-customer-vehicle-no-locations">
            <p className="text-sm font-semibold text-[#344b4d]">Chưa có địa điểm được phân công</p>
            <p className="mt-1 text-xs text-[#7a8b8a]">Khi được phân công, bạn có thể tra cứu lượt dịch vụ tại đây.</p>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#47847b]">Lịch sử tại địa điểm</p>
                <h2 className="mt-1 text-base font-semibold text-[#2c4547]">Lượt dịch vụ đã hoàn tất</h2>
              </div>
              <label className="grid gap-1 text-[10px] font-semibold text-[#647b76] sm:min-w-[260px]">
                Chọn địa điểm được phân công
                <select
                  value={activeLocation?.id ?? ""}
                  onChange={(event) => selectLocation(event.target.value)}
                  className="min-h-10 w-full rounded-lg border border-[#d7e3df] bg-white px-3 text-xs text-[#344b4d] focus:outline-none focus:ring-2 focus:ring-[#8cc5b8]"
                  data-testid="select-partner-history-location"
                >
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>{location.locationName} · {location.locationCode}</option>
                  ))}
                </select>
              </label>
            </div>

            <form onSubmit={applyFilters} className="grid gap-3 border-b border-[#e8efec] bg-[#fbfdfb] p-4 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.5fr)_1fr_1fr_1fr_auto] sm:px-5" data-testid="form-partner-customer-vehicle-search">
              <label className="grid gap-1 text-[10px] font-semibold text-[#647b76] sm:col-span-2 lg:col-span-1">
                Tên khách, biển số hoặc mã lượt
                <span className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8ba19a]" />
                  <input
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    maxLength={120}
                    placeholder="Nhập từ khóa cần tìm"
                    className="min-h-10 w-full rounded-lg border border-[#d7e3df] bg-white pl-9 pr-3 text-xs text-[#344b4d] placeholder:text-[#9aaaa5] focus:outline-none focus:ring-2 focus:ring-[#8cc5b8]"
                    data-testid="input-partner-customer-vehicle-search"
                  />
                </span>
              </label>
              <label className="grid gap-1 text-[10px] font-semibold text-[#647b76]">
                Từ ngày
                <input type="date" value={dateFromInput} onChange={(event) => setDateFromInput(event.target.value)} className="min-h-10 rounded-lg border border-[#d7e3df] bg-white px-3 text-xs text-[#344b4d] focus:outline-none focus:ring-2 focus:ring-[#8cc5b8]" data-testid="input-partner-history-date-from" />
              </label>
              <label className="grid gap-1 text-[10px] font-semibold text-[#647b76]">
                Đến ngày
                <input type="date" value={dateToInput} onChange={(event) => setDateToInput(event.target.value)} className="min-h-10 rounded-lg border border-[#d7e3df] bg-white px-3 text-xs text-[#344b4d] focus:outline-none focus:ring-2 focus:ring-[#8cc5b8]" data-testid="input-partner-history-date-to" />
              </label>
              <label className="grid gap-1 text-[10px] font-semibold text-[#647b76]">
                Hình thức rửa
                <select value={washModeInput} onChange={(event) => setWashModeInput(event.target.value)} className="min-h-10 rounded-lg border border-[#d7e3df] bg-white px-3 text-xs text-[#344b4d] focus:outline-none focus:ring-2 focus:ring-[#8cc5b8]" data-testid="select-partner-history-wash-mode">
                  <option value="">Tất cả hình thức</option>
                  <option value="manual">Nhân viên vận hành</option>
                  <option value="self">Tự phục vụ</option>
                  <option value="automatic">Tự động</option>
                </select>
              </label>
              <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-1">
                <ActionButton type="submit" testId="button-search-partner-history"><Search className="h-3.5 w-3.5" />Tìm kiếm</ActionButton>
                <ActionButton kind="secondary" onClick={clearFilters} testId="button-clear-partner-history-filters">Xóa lọc</ActionButton>
              </div>
            </form>

            {historyQuery.isLoading ? (
              <LoadingRows rows={6} />
            ) : historyQuery.isError ? (
              <QueryState
                loading={false}
                error={historyQuery.error}
                onRetry={() => void historyQuery.refetch()}
              />
            ) : !history || history.items.length === 0 ? (
              <div className="px-5 py-14 text-center" data-testid="partner-customer-vehicle-history-empty">
                <CalendarDays className="mx-auto h-6 w-6 text-[#8aa6a0]" />
                <p className="mt-3 text-sm font-semibold text-[#344b4d]">Không tìm thấy lượt dịch vụ</p>
                <p className="mt-1 text-xs text-[#7a8b8a]">Thử từ khóa khác hoặc điều chỉnh bộ lọc.</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3 px-4 py-3 text-[11px] text-[#718481] sm:px-5">
                  <span data-testid="partner-history-total">{formatNumber(history.total)} lượt dịch vụ</span>
                  <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-[#398077]" />Chỉ xem</span>
                </div>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[780px] text-left" data-testid="partner-customer-vehicle-history-table">
                    <thead className="border-y border-[#e8efec] bg-[#f8fbf9] text-[9px] font-bold uppercase tracking-[.12em] text-[#7b8d88]">
                      <tr>
                        <th className="px-5 py-3">Ngày giờ</th>
                        <th className="px-4 py-3">Khách hàng</th>
                        <th className="px-4 py-3">Phương tiện</th>
                        <th className="px-4 py-3">Hình thức</th>
                        <th className="px-5 py-3">Mã lượt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#edf1ef]">
                      {history.items.map((item) => (
                        <tr key={item.visitId} data-testid={`partner-history-row-${item.visitId}`}>
                          <td className="whitespace-nowrap px-5 py-4 text-xs text-[#526c6b]">{formatDateTime(item.completedAt)}</td>
                          <td className="max-w-[220px] px-4 py-4">
                            <p className="break-words text-sm font-semibold text-[#2e4648]">{item.customerName}</p>
                            {item.customerId !== null && <p className="mt-1 font-mono text-[10px] text-[#849492]">KH-{item.customerId}</p>}
                          </td>
                          <td className="max-w-[240px] px-4 py-4">
                            <p className="break-all font-mono text-xs font-semibold tracking-wide text-[#31575a]">{item.plateNumber}</p>
                            <p className="mt-1 break-words text-[11px] text-[#718481]">
                              {[item.vehicleBrand, item.vehicleModel].filter(Boolean).join(" ") || "Chưa có nhãn hiệu / mẫu xe"}
                              {" · "}{vehicleTypeLabel(item.vehicleType)}
                            </p>
                            {item.vehicleId !== null && <p className="mt-1 font-mono text-[10px] text-[#849492]">XE-{item.vehicleId}</p>}
                          </td>
                          <td className="px-4 py-4 text-xs text-[#526c6b]">{washModeLabel(item.washMode)}</td>
                          <td className="break-all px-5 py-4 font-mono text-[10px] text-[#718481]">{item.publicId}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="divide-y divide-[#e9efed] md:hidden" data-testid="partner-customer-vehicle-history-mobile">
                  {history.items.map((item) => (
                    <article key={item.visitId} className="space-y-2.5 px-4 py-4" data-testid={`partner-history-mobile-row-${item.visitId}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold text-[#2e4648]">{item.customerName}</p>
                          {item.customerId !== null && <p className="mt-0.5 font-mono text-[10px] text-[#849492]">KH-{item.customerId}</p>}
                        </div>
                        <time className="shrink-0 text-right text-[10px] leading-4 text-[#718481]">{formatDateTime(item.completedAt)}</time>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <CarFront className="mt-0.5 h-4 w-4 shrink-0 text-[#43877c]" />
                        <div className="min-w-0">
                          <p className="break-all font-mono text-xs font-semibold tracking-wide text-[#31575a]">{item.plateNumber}</p>
                          <p className="mt-0.5 break-words text-[11px] text-[#718481]">{[item.vehicleBrand, item.vehicleModel].filter(Boolean).join(" ") || "Chưa có nhãn hiệu / mẫu xe"} · {vehicleTypeLabel(item.vehicleType)}</p>
                          {item.vehicleId !== null && <p className="mt-0.5 font-mono text-[10px] text-[#849492]">XE-{item.vehicleId}</p>}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#718481]">
                        <span>{washModeLabel(item.washMode)}</span>
                        <span className="break-all font-mono">{item.publicId}</span>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e5ede9] px-4 py-3.5 sm:px-5">
                  <p className="text-[11px] text-[#718481]" data-testid="partner-history-pagination">
                    Trang {formatNumber(currentPage)} / {formatNumber(pageCount)}
                  </p>
                  <div className="flex gap-2">
                    <ActionButton
                      kind="secondary"
                      disabled={offset === 0 || historyQuery.isFetching}
                      onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                      testId="button-partner-history-previous"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />Trước
                    </ActionButton>
                    <ActionButton
                      kind="secondary"
                      disabled={offset + PAGE_SIZE >= history.total || historyQuery.isFetching}
                      onClick={() => setOffset(offset + PAGE_SIZE)}
                      testId="button-partner-history-next"
                    >
                      Tiếp<ChevronRight className="h-3.5 w-3.5" />
                    </ActionButton>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </Panel>
    </Module>
  );
}

export default PartnerCustomerVehiclePage;
