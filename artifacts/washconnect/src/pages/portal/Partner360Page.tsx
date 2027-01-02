import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "wouter";
import {
  ArrowLeft,
  Building2,
  CarFront,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Search,
  ShieldCheck,
  UsersRound,
  WashingMachine,
  X,
} from "lucide-react";
import {
  getGetPartner360QueryKey,
  getListPartnerServiceHistoryQueryKey,
  useGetPartner360,
  useListPartnerServiceHistory,
} from "@workspace/api-client-react";
import {
  formatDate,
  LoadingRows,
  Module,
  Panel,
  QueryState,
  StatusTag,
  usePortalAuth,
  isSuperAdmin,
} from "@/components/portal/PortalPrimitives";
import { masterRecordHref, partnerStationReturnPath } from "@/lib/masterRecordNavigation";
import { PartnerRightsReviewPanel, PartnerServiceRights } from "./PartnerRightsPage";
import { FranchisePartnerSection } from "./FranchisePartnerSection";

const PAGE_SIZE = 15;

function formatNumber(value: number) {
  return new Intl.NumberFormat("vi-VN").format(value);
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("vi-VN", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function modeLabel(value: string) {
  const labels: Record<string, string> = {
    manual: "Nhân viên vận hành",
    self: "Tự phục vụ",
    automatic: "Tự động",
  };
  return labels[value.toLowerCase()] ?? value;
}

function vehicleTypeLabel(value: string) {
  const labels: Record<string, string> = {
    motorcycle: "Xe máy",
    car: "Ô tô",
    commercial: "Xe thương mại",
  };
  return labels[value.toLowerCase()] ?? value;
}

function Metric({
  label,
  value,
  icon,
  testId,
  accent = false,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  testId: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border px-3 py-3 ${
        accent
          ? "border-[#b8dcd2] bg-[#e9f5f0]"
          : "border-[#dce7e5] bg-[#fffefa]"
      }`}
      data-testid={testId}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-[10px] font-bold uppercase tracking-[.13em] text-[#718481]">
          {label}
        </span>
        <span className="text-[#388379]">{icon}</span>
      </div>
         <p className="mt-2 font-mono text-xl font-semibold tracking-[-.04em] text-[#213b3e]">
        {formatNumber(value)}
      </p>
    </div>
  );
}

export function Partner360Page() {
  const params = useParams<{ id: string }>();
  const partnerId = params.id ?? "";
  const { auth, query: authQuery } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const partnerQuery = useGetPartner360(partnerId, {
    query: {
      queryKey: getGetPartner360QueryKey(partnerId),
      enabled: Boolean(partnerId && admin),
    },
  });
  const [selectedLocation, setSelectedLocation] = useState(() =>
    new URLSearchParams(window.location.search).get("locationId") ?? "",
  );
  const [search, setSearch] = useState("");
  const [completedFrom, setCompletedFrom] = useState("");
  const [completedTo, setCompletedTo] = useState("");
  const [washMode, setWashMode] = useState<"manual" | "self" | "automatic" | "">("");
  const [offset, setOffset] = useState(0);

  const partner360 = partnerQuery.data;
  const activeLocationId =
    partner360?.locations.find((location) => location.id === selectedLocation)?.id ??
    partner360?.locations[0]?.id ??
    "";
  const activeLocation = partner360?.locations.find(
    (location) => location.id === activeLocationId,
  );
  const historyParams = useMemo(
    () => ({
      partnerId,
      locationId: activeLocationId,
      ...(search.trim() ? { q: search.trim() } : {}),
      ...(completedFrom ? { completedFrom } : {}),
      ...(completedTo ? { completedTo } : {}),
      ...(washMode ? { washMode } : {}),
      limit: PAGE_SIZE,
      offset,
    }),
    [partnerId, activeLocationId, search, completedFrom, completedTo, washMode, offset],
  );
  const historyQuery = useListPartnerServiceHistory(historyParams, {
    query: {
      queryKey: getListPartnerServiceHistoryQueryKey(historyParams),
      enabled: Boolean(partnerId && admin && activeLocationId),
    },
  });
  const history = historyQuery.data;
  const pageCount = history
    ? Math.max(1, Math.ceil(history.total / PAGE_SIZE))
    : 1;
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const hasHistoryFilters = Boolean(search.trim() || completedFrom || completedTo || washMode);
  const activeHistoryFilters = [
    ...(search.trim() ? [{ label: "Từ khóa", value: search.trim() }] : []),
    ...(completedFrom ? [{ label: "Từ ngày", value: completedFrom }] : []),
    ...(completedTo ? [{ label: "Đến ngày", value: completedTo }] : []),
    ...(washMode ? [{ label: "Kiểu rửa", value: modeLabel(washMode) }] : []),
  ];

  function clearHistoryFilters() {
    setSearch("");
    setCompletedFrom("");
    setCompletedTo("");
    setWashMode("");
    setOffset(0);
  }

  if (authQuery.isLoading) {
    return (
      <Module>
        <Panel>
          <LoadingRows rows={6} />
        </Panel>
      </Module>
    );
  }

  if (!admin) {
    return (
      <Module>
        <Panel className="p-8 text-center" data-testid="partner360-access-denied">
          <ShieldCheck className="mx-auto h-8 w-8 text-[#8aa6a0]" />
          <h1 className="mt-4 text-lg font-semibold text-[#30484a]">
            Chỉ Super Admin mới được mở hồ sơ 360
          </h1>
          <p className="mt-2 text-sm text-[#718481]">
            Dữ liệu đối tác và lịch sử dịch vụ nằm trong phạm vi quản trị nền tảng.
          </p>
          <Link
            href="/partners"
            className="mt-5 inline-flex items-center gap-2 rounded-lg border border-[#cbdad7] px-4 py-2.5 text-sm font-semibold text-[#31575a] hover:bg-[#eff7f4]"
            data-testid="link-back-partners-access"
          >
            <ArrowLeft className="h-4 w-4" /> Danh sách đối tác
          </Link>
        </Panel>
      </Module>
    );
  }

  return (
    <Module>
      <Link
        href="/partners"
        className="mb-5 inline-flex items-center gap-2 text-xs font-semibold text-[#527571] transition-colors hover:text-[#176c70]"
        data-testid="link-back-partners"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Danh sách đối tác
      </Link>

      {partnerQuery.isLoading ? (
        <Panel>
          <LoadingRows rows={5} />
        </Panel>
      ) : partnerQuery.isError ? (
        <Panel>
          <QueryState
            loading={false}
            error={partnerQuery.error}
            onRetry={() => void partnerQuery.refetch()}
          />
        </Panel>
      ) : !partner360 ? (
        <Panel className="p-8 text-center" data-testid="partner360-empty">
          <Building2 className="mx-auto h-8 w-8 text-[#8aa6a0]" />
          <p className="mt-3 font-semibold text-[#344b4d]">Không tìm thấy hồ sơ đối tác</p>
          <p className="mt-1 text-xs text-[#7a8b8a]">
            Kiểm tra lại mã đối tác hoặc quay về danh sách.
          </p>
        </Panel>
      ) : (
        <>
          <header className="relative mb-5 overflow-hidden rounded-2xl border border-[#cfe0dc] bg-[linear-gradient(115deg,#eaf4ef_0%,#f8fbf9_78%)] px-4 py-4 sm:px-5 sm:py-5">
            <div className="pointer-events-none absolute -right-8 -top-20 h-56 w-56 rounded-full border border-[#c1d9d1] before:absolute before:inset-7 before:rounded-full before:border before:border-[#c1d9d1] after:absolute after:inset-14 after:rounded-full after:border after:border-[#c1d9d1]" />
            <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#176c70] text-white shadow-sm">
                  <Building2 className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="break-words text-[10px] font-bold uppercase tracking-[.17em] text-[#47847b]">
                      Partner 360 · {partner360.organizationName}
                    </p>
                    <span data-testid="status-partner360">
                      <StatusTag value={partner360.partner.status} />
                    </span>
                  </div>
                  <h1
                    className="mt-1 break-words text-[clamp(1.45rem,2.4vw,2rem)] font-semibold leading-tight tracking-[-.04em] text-[#1b3035]"
                    data-testid="text-partner360-name"
                  >
                    {partner360.partner.partnerName}
                  </h1>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-[#607774]">
                    <span
                      className="break-all font-mono font-semibold tracking-wide"
                      data-testid="text-partner360-code"
                    >
                      {partner360.partner.partnerCode}
                    </span>
                    <span className="break-all" data-testid="text-partner360-tax-code">
                      MST: <span className="font-mono font-semibold">{partner360.partner.taxCode || "Chưa cập nhật"}</span>
                    </span>
                    <span className="break-words" data-testid="text-partner360-contact">
                      {partner360.partner.contactName || "Chưa có đầu mối liên hệ"}
                    </span>
                    {partner360.partner.contactEmail && (
                      <span className="break-all" data-testid="text-partner360-email">
                        {partner360.partner.contactEmail}
                      </span>
                    )}
                    {partner360.partner.contactPhone && (
                      <span className="break-all" data-testid="text-partner360-phone">
                        {partner360.partner.contactPhone}
                      </span>
                    )}
                    <span data-testid="text-partner360-created-at">
                      Tạo ngày {formatDate(partner360.partner.createdAt)}
                    </span>
                  </div>
                </div>
              </div>
              <div className="relative shrink-0 rounded-lg border border-[#c9ddd5] bg-[#f6faf7]/80 px-3 py-2">
                <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#718481]">
                  Mã tổ chức
                </p>
                <p
                  className="mt-1 break-all font-mono text-xs font-semibold text-[#31575a]"
                  data-testid="text-partner360-organization"
                >
                  {partner360.partner.organizationId}
                </p>
              </div>
            </div>
          </header>

          <section
            className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
            aria-label="Tóm tắt đối tác"
            data-testid="partner360-summary"
          >
            <Metric label="Địa điểm" value={partner360.summary.locationCount} icon={<MapPin className="h-4 w-4" />} testId="metric-location-count" />
            <Metric label="Đang hoạt động" value={partner360.summary.activeLocationCount} icon={<ShieldCheck className="h-4 w-4" />} testId="metric-active-location-count" />
            <Metric label="Dịch vụ hoàn tất" value={partner360.summary.completedServices} icon={<WashingMachine className="h-4 w-4" />} testId="metric-completed-services" accent />
            <Metric label="Khách hàng" value={partner360.summary.uniqueCustomers} icon={<UsersRound className="h-4 w-4" />} testId="metric-unique-customers" />
            <Metric label="Phương tiện" value={partner360.summary.uniqueVehicles} icon={<CarFront className="h-4 w-4" />} testId="metric-unique-vehicles" />
          </section>

          <PartnerServiceRights partnerId={partnerId} admin />
          <PartnerRightsReviewPanel partnerId={partnerId} />
          <FranchisePartnerSection partnerId={partnerId} admin />

          <section className="mb-5 rounded-xl border border-[#dce7e2] bg-[#fffefa] p-4 sm:p-5" aria-label="Partner master record">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[9px] font-bold uppercase tracking-[.14em] text-[#568476]">Hồ sơ gốc</p>
                <h2 className="mt-1 text-sm font-bold text-[#2e4648]">Pháp lý, đại diện & thanh toán</h2>
                <p className="mt-1 text-[10px] text-[#81918b]">Onboarding và trạng thái vận hành là hai trạng thái riêng.</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${partner360.partner.onboardingStatus === "approved" ? "bg-[#e8f4eb] text-[#3f7d63]" : partner360.partner.onboardingStatus === "submitted" ? "bg-[#edf3fa] text-[#597c9a]" : partner360.partner.onboardingStatus === "returned" ? "bg-[#fff1e9] text-[#a2624c]" : "bg-[#f1f3ed] text-[#7a8267]"}`}>
                Onboarding · {partner360.partner.onboardingStatus === "approved" ? "Đã phê duyệt" : partner360.partner.onboardingStatus === "submitted" ? "Chờ rà soát" : partner360.partner.onboardingStatus === "returned" ? "Đã trả hồ sơ" : "Nháp"}
              </span>
            </div>
            {partner360.partner.onboardingReviewNote && <p className="mt-3 rounded-lg border border-[#eadfc6] bg-[#fff9ec] px-3 py-2 text-xs leading-5 text-[#806f4d]">Ghi chú rà soát: {partner360.partner.onboardingReviewNote}</p>}
            <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["Pháp nhân", partner360.partner.legalEntityName],
                ["Mã số thuế", partner360.partner.taxCode],
                ["Đăng ký kinh doanh", partner360.partner.businessRegistrationNumber],
                ["Địa chỉ đăng ký", partner360.partner.registeredAddress],
                ["Người đại diện", [partner360.partner.representativeName, partner360.partner.representativeTitle].filter(Boolean).join(" · ")],
                ["Website", partner360.partner.websiteUrl],
                ["Ngân hàng", partner360.partner.settlementBankName],
                ["Chủ tài khoản", partner360.partner.settlementAccountHolder],
                ["Chi nhánh", partner360.partner.settlementBranch],
                ["Tài khoản", partner360.partner.settlementAccountLast4 ? `•••• ${partner360.partner.settlementAccountLast4}` : ""],
              ].map(([label, value]) => <div key={label} className="min-w-0 rounded-lg border border-[#e7ede8] bg-[#fbfdfb] px-3 py-2.5">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#82918f]">{label}</p>
                <p className="mt-1 break-words text-xs font-semibold text-[#435c57]">{value || "Chưa cập nhật"}</p>
              </div>)}
            </div>
            <Link href="/partners" className="mt-3 inline-flex items-center gap-1 text-[10px] font-semibold text-[#477b77] hover:underline">Mở Partner master để chỉnh sửa <ArrowLeft className="h-3 w-3 rotate-180" /></Link>
          </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(260px,300px)_minmax(0,1fr)]">
            <section className="order-2 xl:order-1" aria-labelledby="station-heading">
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#47847b]">
                    Phạm vi vận hành
                  </p>
                  <h2 id="station-heading" className="mt-1 text-lg font-semibold text-[#263f41]">
                    Địa điểm
                  </h2>
                </div>
                <span className="font-mono text-xs text-[#718481]" data-testid="text-station-total">
                  {formatNumber(partner360.locations.length)}
                </span>
              </div>
              {partner360.locations.length ? (
              <div className="space-y-1.5" data-testid="partner360-location-list">
                  {partner360.locations.map((location) => {
                    const selected = location.id === activeLocationId;
                    return (
                      <button
                        key={location.id}
                        type="button"
                        onClick={() => {
                          setSelectedLocation(location.id);
                          setOffset(0);
                        }}
                         className={`w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#79b9b4] ${
                          selected
                            ? "border-[#74aaa1] bg-[#eaf5f0] shadow-[inset_3px_0_0_#287c76]"
                            : "border-[#dce7e5] bg-[#fffefa] hover:border-[#b5d0c9] hover:bg-[#f8fbf9]"
                        }`}
                        data-testid={`button-select-location-${location.id}`}
                        aria-pressed={selected}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold text-[#2e4648]" data-testid={`text-location-name-${location.id}`}>
                              {location.locationName}
                            </p>
                            <p className="mt-1 break-all font-mono text-[10px] tracking-wide text-[#718481]" data-testid={`text-location-code-${location.id}`}>
                              {location.locationCode}
                            </p>
                          </div>
                          <span data-testid={`status-location-${location.id}`}>
                            <StatusTag value={location.status} />
                          </span>
                        </div>
                        <p className="mt-3 flex items-start gap-1.5 text-xs leading-5 text-[#718481]" data-testid={`text-location-address-${location.id}`}>
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6c9991]" />
                          <span className="break-words">{[location.address, location.provinceName].filter(Boolean).join(", ") || "Chưa có địa chỉ"}</span>
                        </p>
                       <div className="mt-2 grid grid-cols-3 gap-2 border-t border-[#dce9e4] pt-2">
                          <div><p className="font-mono text-xs font-semibold text-[#31575a]" data-testid={`text-location-services-${location.id}`}>{formatNumber(location.completedServices)}</p><p className="mt-0.5 text-[9px] text-[#82918f]">dịch vụ</p></div>
                          <div><p className="font-mono text-xs font-semibold text-[#31575a]" data-testid={`text-location-customers-${location.id}`}>{formatNumber(location.uniqueCustomers)}</p><p className="mt-0.5 text-[9px] text-[#82918f]">khách</p></div>
                          <div><p className="font-mono text-xs font-semibold text-[#31575a]" data-testid={`text-location-vehicles-${location.id}`}>{formatNumber(location.uniqueVehicles)}</p><p className="mt-0.5 text-[9px] text-[#82918f]">xe</p></div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <Panel className="p-6 text-center" data-testid="partner360-no-locations">
                  <MapPin className="mx-auto h-6 w-6 text-[#8aa6a0]" />
                  <p className="mt-3 text-sm font-semibold text-[#405a5b]">Chưa có địa điểm</p>
                  <p className="mt-1 text-xs leading-5 text-[#82918f]">
                    Lịch sử dịch vụ sẽ hiển thị khi đối tác có địa điểm được phân công.
                  </p>
                </Panel>
              )}
            </section>

            <section className="order-1 min-w-0 xl:order-2" aria-labelledby="history-heading">
              <Panel className="overflow-hidden">
                <div className="border-b border-[#e4ece9] px-3.5 py-3.5 sm:px-4">
                  <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#47847b]">
                        Chỉ gồm lượt hoàn tất
                      </p>
                      <h2 id="history-heading" className="mt-1 text-base font-semibold text-[#263f41]">
                        Lịch sử dịch vụ
                      </h2>
                      {activeLocation && (
                        <p className="mt-1 break-words text-xs text-[#718481]" data-testid="text-selected-location">
                          {activeLocation.locationName} <span className="font-mono">· {activeLocation.locationCode}</span>
                        </p>
                      )}
                    </div>
                    <div className="grid w-full gap-2 sm:grid-cols-2 xl:max-w-[700px] xl:grid-cols-4">
                      <label className="relative sm:col-span-2 xl:col-span-1">
                        <Search className="absolute left-3 top-[30px] h-4 w-4 text-[#8ba09d]" />
                        <span className="mb-1 block text-[10px] font-semibold text-[#718481]">Tìm lịch sử</span>
                        <input
                          value={search}
                          onChange={(event) => {
                            setSearch(event.target.value);
                            setOffset(0);
                          }}
                          className="h-9 w-full rounded-lg border border-[#d5e1de] bg-white pl-9 pr-3 text-xs text-[#253e40] outline-none transition focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df] placeholder:text-[#9aabaa]"
                          placeholder="Khách, biển số, mã lượt"
                          aria-label="Tìm lịch sử dịch vụ"
                          data-testid="input-search-service-history"
                        />
                      </label>
                      <label>
                        <span className="mb-1 block text-[10px] font-semibold text-[#718481]">Từ ngày</span>
                        <input
                          type="date"
                          value={completedFrom}
                          onChange={(event) => {
                            const value = event.target.value;
                            setCompletedFrom(value);
                            if (value && completedTo && value > completedTo) setCompletedTo(value);
                            setOffset(0);
                          }}
                          className="h-9 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs text-[#253e40] outline-none transition focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df]"
                          aria-label="Lọc từ ngày hoàn tất"
                          data-testid="input-history-completed-from"
                        />
                      </label>
                      <label>
                        <span className="mb-1 block text-[10px] font-semibold text-[#718481]">Đến ngày</span>
                        <input
                          type="date"
                          value={completedTo}
                          onChange={(event) => {
                            const value = event.target.value;
                            setCompletedTo(value);
                            if (value && completedFrom && value < completedFrom) setCompletedFrom(value);
                            setOffset(0);
                          }}
                          className="h-9 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs text-[#253e40] outline-none transition focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df]"
                          aria-label="Lọc đến ngày hoàn tất"
                          data-testid="input-history-completed-to"
                        />
                      </label>
                      <label>
                        <span className="mb-1 block text-[10px] font-semibold text-[#718481]">Kiểu rửa</span>
                        <select
                          value={washMode}
                          onChange={(event) => {
                            setWashMode(event.target.value as "manual" | "self" | "automatic" | "");
                            setOffset(0);
                          }}
                          className="h-9 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-xs text-[#253e40] outline-none transition focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df]"
                          aria-label="Lọc theo kiểu rửa"
                          data-testid="select-history-wash-mode"
                        >
                          <option value="">Tất cả kiểu rửa</option>
                          <option value="manual">Nhân viên vận hành</option>
                          <option value="self">Tự phục vụ</option>
                          <option value="automatic">Tự động</option>
                        </select>
                      </label>
                    </div>
                  </div>
                  {hasHistoryFilters && (
                    <div
                      className="mt-3 flex flex-col gap-2 rounded-lg border border-[#dce9e4] bg-[#f7faf8] px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between"
                      data-testid="history-active-filters"
                      aria-label="Bộ lọc lịch sử đang áp dụng"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-[10px] font-semibold text-[#718481]">
                          Đang lọc:
                        </span>
                        {activeHistoryFilters.map(({ label, value }) => (
                          <span
                            key={label}
                            className="inline-flex max-w-full items-center gap-1 rounded-md border border-[#d6e5df] bg-white px-2 py-1 text-[10px] text-[#496765]"
                            data-testid={`history-active-filter-${label === "Từ khóa" ? "search" : label === "Kiểu rửa" ? "wash-mode" : label === "Từ ngày" ? "date-from" : "date-to"}`}
                          >
                            <span className="font-semibold">{label}:</span>
                            <span className="break-all">{value}</span>
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={clearHistoryFilters}
                        className="inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 self-start rounded-md px-2 text-[11px] font-semibold text-[#176c70] transition hover:bg-[#e9f3ef] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#79b9b4]"
                        data-testid="button-clear-history-filters"
                        aria-label="Xóa tất cả bộ lọc lịch sử"
                      >
                        <X className="h-3.5 w-3.5" />
                        Xóa bộ lọc
                      </button>
                    </div>
                  )}
                </div>

                {!activeLocationId ? (
                  <div className="px-5 py-12 text-center" data-testid="history-select-location">
                    <MapPin className="mx-auto h-7 w-7 text-[#8aa6a0]" />
                    <p className="mt-3 text-sm font-semibold text-[#405a5b]">
                      Chọn địa điểm để xem lịch sử
                    </p>
                  </div>
                ) : historyQuery.isLoading ? (
                  <LoadingRows rows={6} />
                ) : historyQuery.isError ? (
                  <div data-testid="history-error">
                    <QueryState
                      loading={false}
                      error={historyQuery.error}
                      onRetry={() => void historyQuery.refetch()}
                    />
                  </div>
                ) : !history || history.items.length === 0 ? (
                  <div className="px-5 py-12 text-center" data-testid="history-empty">
                    <WashingMachine className="mx-auto h-7 w-7 text-[#8aa6a0]" />
                    <p className="mt-3 text-sm font-semibold text-[#405a5b]">
                      {hasHistoryFilters ? "Không tìm thấy lượt phù hợp" : "Chưa có dịch vụ hoàn tất"}
                    </p>
                    <p className="mt-1 text-xs text-[#82918f]">
                      {hasHistoryFilters
                        ? "Điều chỉnh từ khóa, khoảng ngày hoặc kiểu rửa."
                        : "Các lượt dịch vụ đã hoàn tất tại địa điểm này sẽ xuất hiện tại đây."}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full min-w-[780px] text-left">
                        <thead>
                          <tr className="bg-[#f2f7f5] text-[9px] uppercase tracking-[.13em] text-[#718481]">
                            <th className="px-4 py-3 font-bold sm:px-5">Hoàn tất</th>
                            <th className="px-4 py-3 font-bold">Khách hàng</th>
                            <th className="px-4 py-3 font-bold">Phương tiện</th>
                            <th className="px-4 py-3 font-bold">Kiểu rửa</th>
                            <th className="px-4 py-3 font-bold">Mã lượt</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#edf1ef]">
                          {history.items.map((item) => (
                            <tr key={item.visitId} data-testid={`history-row-${item.visitId}`}>
                              <td className="whitespace-nowrap px-4 py-3.5 text-xs text-[#526c6b] sm:px-5" data-testid={`history-completed-at-${item.visitId}`}>
                                {formatDateTime(item.completedAt)}
                              </td>
                              <td className="px-4 py-3.5">
                                <p className="break-words text-sm font-semibold text-[#2e4648]" data-testid={`history-customer-${item.visitId}`}>
                                  {item.customerId === null ? item.customerName : (
                                    <Link
                                      href={masterRecordHref(
                                        "customer",
                                        item.customerId,
                                        partnerStationReturnPath(partnerId, activeLocationId),
                                      )}
                                      className="break-all hover:text-[#176c70] hover:underline"
                                      data-testid={`link-history-customer-${item.visitId}`}
                                    >
                                      {item.customerName}
                                    </Link>
                                  )}
                                </p>
                                <p className="mt-1 break-all font-mono text-[10px] text-[#849492]" data-testid={`history-customer-id-${item.visitId}`}>{item.customerId === null ? "Không có mã khách hàng" : `KH-${item.customerId}`}</p>
                              </td>
                              <td className="px-4 py-3.5">
                                <p className="break-all font-mono text-xs font-semibold tracking-wide text-[#31575a]" data-testid={`history-plate-${item.visitId}`}>
                                  {item.vehicleId === null ? item.plateNumber : (
                                    <Link
                                      href={masterRecordHref(
                                        "vehicle",
                                        item.vehicleId,
                                        partnerStationReturnPath(partnerId, activeLocationId),
                                      )}
                                      className="break-all hover:text-[#176c70] hover:underline"
                                      data-testid={`link-history-vehicle-${item.visitId}`}
                                    >
                                      {item.plateNumber}
                                    </Link>
                                  )}
                                </p>
                                <p className="mt-1 text-[11px] text-[#718481]" data-testid={`history-vehicle-${item.visitId}`}>
                                  <span className="break-words">{[item.vehicleBrand, item.vehicleModel].filter(Boolean).join(" ") || "Chưa có nhãn hiệu / mẫu xe"}</span>
                                  <span className="text-[#a0aeab]"> · {vehicleTypeLabel(item.vehicleType)}</span>
                                </p>
                              </td>
                              <td className="px-4 py-3.5 text-xs text-[#526c6b]" data-testid={`history-wash-mode-${item.visitId}`}>
                                {modeLabel(item.washMode)}
                              </td>
                              <td className="px-4 py-3.5">
                                <span className="break-all font-mono text-[10px] text-[#718481]" data-testid={`history-public-id-${item.visitId}`}>{item.publicId}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="divide-y divide-[#e9efed] md:hidden" data-testid="history-mobile-list">
                      {history.items.map((item) => (
                        <article
                          key={item.visitId}
                          className="px-4 py-3.5 transition-colors hover:bg-[#f7faf8]"
                          data-testid={`history-mobile-row-${item.visitId}`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold uppercase tracking-[.1em] text-[#82918f]">Khách hàng</p>
                              <p className="mt-1 break-words text-sm font-semibold text-[#2e4648]" data-testid={`history-mobile-customer-${item.visitId}`}>
                                {item.customerId === null ? item.customerName : (
                                  <Link
                                    href={masterRecordHref("customer", item.customerId, partnerStationReturnPath(partnerId, activeLocationId))}
                                    className="break-all hover:text-[#176c70] hover:underline"
                                    data-testid={`link-history-customer-mobile-${item.visitId}`}
                                  >
                                    {item.customerName}
                                  </Link>
                                )}
                              </p>
                              <p className="mt-0.5 break-all font-mono text-[10px] text-[#849492]" data-testid={`history-mobile-customer-id-${item.visitId}`}>
                                {item.customerId === null ? "Không có mã khách hàng" : `KH-${item.customerId}`}
                              </p>
                            </div>
                            <time className="shrink-0 text-right text-[10px] leading-4 text-[#718481]" data-testid={`history-mobile-completed-at-${item.visitId}`}>
                              {formatDateTime(item.completedAt)}
                            </time>
                          </div>
                          <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-[#edf1ef] pt-2.5">
                            <div className="min-w-0">
                              <p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#82918f]">Phương tiện</p>
                              <p className="mt-0.5 break-all font-mono text-xs font-semibold tracking-wide text-[#31575a]" data-testid={`history-mobile-plate-${item.visitId}`}>
                                {item.vehicleId === null ? item.plateNumber : (
                                  <Link
                                    href={masterRecordHref("vehicle", item.vehicleId, partnerStationReturnPath(partnerId, activeLocationId))}
                                    className="break-all hover:text-[#176c70] hover:underline"
                                    data-testid={`link-history-vehicle-mobile-${item.visitId}`}
                                  >
                                    {item.plateNumber}
                                  </Link>
                                )}
                              </p>
                              <p className="mt-0.5 break-words text-[10px] leading-4 text-[#718481]" data-testid={`history-mobile-vehicle-${item.visitId}`}>
                                {[item.vehicleBrand, item.vehicleModel].filter(Boolean).join(" ") || "Chưa có nhãn hiệu / mẫu xe"}
                                <span className="text-[#a0aeab]"> · {vehicleTypeLabel(item.vehicleType)}</span>
                              </p>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[9px] font-bold uppercase tracking-[.1em] text-[#82918f]">Kiểu rửa</p>
                              <p className="mt-0.5 text-xs text-[#526c6b]" data-testid={`history-mobile-wash-mode-${item.visitId}`}>{modeLabel(item.washMode)}</p>
                              <p className="mt-1 break-all font-mono text-[9px] text-[#718481]" data-testid={`history-mobile-public-id-${item.visitId}`}>{item.publicId}</p>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                    <footer className="flex flex-col gap-3 border-t border-[#e4ece9] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                      <p className="text-xs text-[#718481]" data-testid="history-pagination-summary">
                        {formatNumber(history.total)} lượt · Trang {formatNumber(currentPage)} / {formatNumber(pageCount)}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                          disabled={offset === 0 || historyQuery.isFetching}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#d5e1de] px-3 text-xs font-semibold text-[#496765] transition hover:bg-[#f2f7f5] disabled:cursor-not-allowed disabled:opacity-45"
                          data-testid="button-history-previous"
                        >
                          <ChevronLeft className="h-4 w-4" /> Trước
                        </button>
                        <button
                          type="button"
                          onClick={() => setOffset(offset + PAGE_SIZE)}
                          disabled={offset + PAGE_SIZE >= history.total || historyQuery.isFetching}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#d5e1de] px-3 text-xs font-semibold text-[#496765] transition hover:bg-[#f2f7f5] disabled:cursor-not-allowed disabled:opacity-45"
                          data-testid="button-history-next"
                        >
                          Tiếp <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </footer>
                  </>
                )}
              </Panel>
            </section>
          </div>
        </>
      )}
    </Module>
  );
}

export default Partner360Page;
