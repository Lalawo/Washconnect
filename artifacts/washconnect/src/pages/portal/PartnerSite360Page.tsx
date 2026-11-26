import { useMemo } from "react";
import {
  getGetLocationConfigurationQueryKey,
  getGetPartnerWashSite360QueryKey,
  getListLocationsQueryKey,
  getListPartnerServiceHistoryQueryKey,
  useGetLocationConfiguration,
  useGetPartnerWashSite360,
  useListLocations,
  useListPartnerServiceHistory,
} from "@workspace/api-client-react";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CarFront,
  Clock3,
  MapPin,
  Settings2,
  ShieldCheck,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { Link, useRoute } from "wouter";
import {
  LoadingRows,
  Module,
  PageHeading,
  Panel,
  QueryState,
  StatusTag,
  isPartner,
  isSuperAdmin,
  usePortalAuth,
} from "@/components/portal/PortalPrimitives";

const dayNames = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

function number(value: number) {
  return new Intl.NumberFormat("vi-VN").format(value);
}

function dateTime(value: Date | string | null | undefined) {
  if (!value) return "Chưa có lượt hoàn tất";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" });
}

function dateOnly(value: Date | string | null | undefined) {
  if (!value) return "Chưa cập nhật";
  const raw = typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
  const parsed = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleDateString("vi-VN", { dateStyle: "medium", timeZone: "UTC" });
}

function washModeLabel(mode: string) {
  const labels: Record<string, string> = {
    manual: "Rửa thủ công",
    self: "Tự phục vụ",
    automatic: "Rửa tự động",
  };
  return labels[mode.toLowerCase()] ?? mode;
}

function vehicleTypeLabel(value: string) {
  const labels: Record<string, string> = {
    motorcycle: "Xe máy",
    car: "Ô tô",
    commercial: "Xe thương mại",
  };
  return labels[value.toLowerCase()] ?? value;
}

function StatCard({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint: string;
  icon: typeof CarFront;
}) {
  return (
    <div className="rounded-xl border border-[#e2ece8] bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#7c908a]">{label}</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-[#29484a]">{value}</p>
          <p className="mt-1 text-[11px] text-[#82918f]">{hint}</p>
        </div>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#edf6f1] text-[#438678]">
          <Icon className="h-4 w-4" />
        </span>
      </div>
    </div>
  );
}

export function PartnerSite360Page() {
  const [, routeParams] = useRoute("/site-360/:id");
  const locationId = routeParams?.id ?? "";
  const { auth, query: authQuery } = usePortalAuth();
  const partner = isPartner(auth);
  const admin = isSuperAdmin(auth);

  const locationsQuery = useListLocations({
    query: {
      queryKey: getListLocationsQueryKey(),
      enabled: (partner || admin) && !locationId,
    },
  });
  const siteQuery = useGetPartnerWashSite360(locationId, {
    query: {
      queryKey: getGetPartnerWashSite360QueryKey(locationId),
      enabled: (partner || admin) && Boolean(locationId),
    },
  });
  const siteForQueries = siteQuery.data?.site;
  const configurationQuery = useGetLocationConfiguration(locationId, {
    query: {
      queryKey: getGetLocationConfigurationQueryKey(locationId),
      enabled: (partner || admin) && Boolean(siteForQueries),
    },
  });
  const historyParams = useMemo(
    () => ({
      partnerId: siteForQueries?.partnerId ?? "",
      locationId: siteForQueries?.id ?? "",
      limit: 5,
      offset: 0,
    }),
    [siteForQueries?.id, siteForQueries?.partnerId],
  );
  const historyQuery = useListPartnerServiceHistory(historyParams, {
    query: {
      queryKey: getListPartnerServiceHistoryQueryKey(historyParams),
      enabled: Boolean(partner && siteForQueries?.partnerId && siteForQueries.id),
    },
  });

  if (authQuery.isLoading) {
    return <Module><Panel><LoadingRows rows={5} /></Panel></Module>;
  }

  if (!partner && !admin) {
    return (
      <Module>
        <Panel className="p-8 text-center" data-testid="partner-site-360-access-denied">
          <ShieldCheck className="mx-auto h-8 w-8 text-[#8aa6a0]" />
          <h1 className="mt-4 text-lg font-semibold text-[#30484a]">Không có quyền xem Site 360.</h1>
          <p className="mt-2 text-sm text-[#718481]">Hồ sơ trạm chỉ hiển thị cho Super Admin và đối tác trong phạm vi được cấp.</p>
        </Panel>
      </Module>
    );
  }

  if (!locationId) {
    const locations = locationsQuery.data ?? [];
    return (
      <Module>
        <PageHeading
          eyebrow={admin ? "Super Admin / Quản lý trạm" : "Partner Portal / Quản lý trạm"}
          title="Site 360"
          description={admin ? "Chọn một trạm trong mạng lưới để xem hồ sơ, cấu hình và hiệu suất." : "Chọn một trạm đã được phân công để xem hồ sơ, cấu hình, lịch sử phục vụ và hiệu suất."}
        />
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e5eeea] px-5 py-4">
            <div>
              <h2 className="font-semibold text-[#30484a]">{admin ? "Danh mục trạm toàn mạng lưới" : "Trạm của đối tác"}</h2>
              <p className="mt-1 text-xs text-[#82918f]">{number(locations.length)} trạm trong phạm vi hiện tại</p>
            </div>
            <MapPin className="h-5 w-5 text-[#5b9588]" />
          </div>
          {locationsQuery.isLoading ? <QueryState loading onRetry={() => void locationsQuery.refetch()} />
            : locationsQuery.isError ? <QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} />
              : locations.length ? (
                <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
                  {locations.map((location) => (
                    <Link
                      key={location.id}
                      href={`/site-360/${location.id}`}
                      className="group rounded-xl border border-[#e2ece8] bg-white p-4 transition hover:-translate-y-0.5 hover:border-[#9fc9bb] hover:shadow-md"
                      data-testid={`site-360-card-${location.id}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#2e484a] group-hover:text-[#28786e]">{location.locationName}</p>
                          <p className="mt-1 font-mono text-[10px] text-[#82918f]">{location.locationCode}</p>
                        </div>
                        <StatusTag value={location.status} />
                      </div>
                      <p className="mt-4 line-clamp-2 min-h-9 text-xs leading-5 text-[#718481]">{location.address || "Chưa có địa chỉ"}</p>
                      <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3f8277]">
                        Mở hồ sơ trạm <ArrowUpRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
              <QueryState loading={false} empty emptyTitle={admin ? "Chưa có trạm trong mạng lưới" : "Chưa có trạm được phân công"} onRetry={() => void locationsQuery.refetch()} />
              )}
        </Panel>
      </Module>
    );
  }

  if (siteQuery.isLoading) {
    return <Module><Panel><LoadingRows rows={6} /></Panel></Module>;
  }
  if (siteQuery.isError || !siteQuery.data) {
    return (
      <Module>
        <Link href="/site-360" className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-[#477b77] hover:text-[#245e59]">
          <ArrowLeft className="h-4 w-4" /> Danh sách trạm
        </Link>
        <Panel><QueryState loading={false} error={siteQuery.error} onRetry={() => void siteQuery.refetch()} /></Panel>
      </Module>
    );
  }

  const site = siteQuery.data.site;
  const { performance } = siteQuery.data;
  const fullAddress = [site.address, site.wardName, site.districtName, site.provinceName].filter(Boolean).join(", ");
  const mapUrl = site.googleMapsUrl || (fullAddress ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}` : null);
  const configuration = configurationQuery.data;
  const currentWashModels = (configuration?.washModels ?? []).filter((model) => model.enabled && model.status === "active");
  const history = historyQuery.data?.items ?? [];
  const hours = [...(configuration?.operatingHours ?? [])]
    .filter((item) => item.status === "active")
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek);

  return (
    <Module>
      <Link href="/site-360" className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-[#477b77] hover:text-[#245e59]">
        <ArrowLeft className="h-4 w-4" /> Danh sách trạm
      </Link>
      <PageHeading
        eyebrow={`Site 360 / ${site.locationCode}`}
        title={site.locationName}
        description={`${site.partnerName}${site.brandName ? ` · ${site.brandName}` : ""}`}
        action={<StatusTag value={site.status} />}
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Lượt hoàn tất" value={number(performance.completedVisits)} hint="Tổng lịch sử của trạm" icon={Sparkles} />
        <StatCard label="30 ngày qua" value={number(performance.completedVisitsLast30Days)} hint="Lượt rửa đã hoàn tất" icon={CalendarClock} />
        <StatCard label="Khách đã phục vụ" value={number(performance.uniqueCustomers)} hint="Theo mã hoặc tên khách" icon={UsersRound} />
        <StatCard label="Xe đã phục vụ" value={number(performance.uniqueVehicles)} hint="Theo mã xe hoặc biển số" icon={CarFront} />
        <StatCard label="Khoang hoạt động" value={`${number(performance.activeBays)} / ${number(performance.totalBays)}`} hint="Khoang đang hoạt động / tổng" icon={Settings2} />
      </div>

      <div className="mb-5 grid gap-4 xl:grid-cols-[1.1fr_.9fr]">
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e5eeea] px-5 py-4">
            <div><h2 className="font-semibold text-[#30484a]">Hồ sơ & vị trí</h2><p className="mt-1 text-xs text-[#82918f]">{admin ? "Thông tin master data và nhận dạng trong mạng lưới" : "Thông tin trạm trong phạm vi đối tác"}</p></div>
            <MapPin className="h-5 w-5 text-[#5b9588]" />
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Info label="Mã trạm" value={site.locationCode} />
            <Info label="Đối tác" value={site.partnerName} />
            <Info label="Thương hiệu" value={site.brandName || "Chưa gắn thương hiệu"} />
            <Info label="Địa chỉ" value={fullAddress || "Chưa cập nhật địa chỉ"} />
            <Info label="Hình thức phát triển" value={(site.developmentType ?? "franchise").replaceAll("_", " ")} />
            <Info label="Chủ thể pháp lý" value={site.legalEntityName || "Chưa cập nhật"} />
            <Info label="Mã số thuế" value={site.taxCode || "Chưa cập nhật"} />
            <Info label="Đăng ký kinh doanh" value={site.businessRegistrationNumber || "Chưa cập nhật"} />
            <Info label="Quyền mặt bằng" value={(site.propertyOwnership ?? "other").replaceAll("_", " ")} />
            <Info label="Hết hạn thuê" value={site.leaseExpiryDate ? dateOnly(site.leaseExpiryDate) : "Không có dữ liệu"} />
            <Info label="Diện tích đất" value={site.landAreaSqm == null ? "Chưa cập nhật" : `${number(site.landAreaSqm)} m²`} />
            <Info label="Diện tích xây dựng" value={site.builtUpAreaSqm == null ? "Chưa cập nhật" : `${number(site.builtUpAreaSqm)} m²`} />
            <Info label="Khoang dự kiến" value={site.plannedBayCount == null ? "Chưa cập nhật" : number(site.plannedBayCount)} />
            <Info label="Công suất/ngày" value={site.expectedDailyCapacity == null ? "Chưa cập nhật" : number(site.expectedDailyCapacity)} />
            <Info label="Khai trương dự kiến" value={site.plannedOpeningDate ? dateOnly(site.plannedOpeningDate) : "Chưa cập nhật"} />
            <Info label="Tọa độ" value={site.latitude == null || site.longitude == null ? "Chưa cập nhật" : `${site.latitude}, ${site.longitude}`} />
            <Info label="Người liên hệ" value={site.contactName || "Chưa cập nhật"} />
            <Info label="Điện thoại" value={site.contactPhone || "Chưa cập nhật"} />
            <Info label="Email" value={site.contactEmail || "Chưa cập nhật"} />
            <Info label="Mã chi nhánh cũ" value={site.legacyBranchId ? String(site.legacyBranchId) : "Chưa liên kết"} />
            <Info label="Hoạt động gần nhất" value={dateTime(performance.lastCompletedAt)} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#edf2ef] bg-[#f8fbf9] px-5 py-4">
            <p className="max-w-2xl text-xs leading-5 text-[#718481]">{fullAddress || "Trạm chưa có địa chỉ để hiển thị trên bản đồ."}</p>
            {mapUrl && (
              <a href={mapUrl} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#cfe0d9] bg-white px-3 py-2 text-xs font-semibold text-[#3f8277] hover:bg-[#eef7f2]">
                Mở bản đồ <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </Panel>

        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#e5eeea] px-5 py-4">
            <div><h2 className="font-semibold text-[#30484a]">Cấu hình vận hành</h2><p className="mt-1 text-xs text-[#82918f]">Dữ liệu cấu hình hiện được lưu tại trạm</p></div>
            <Settings2 className="h-5 w-5 text-[#5b9588]" />
          </div>
          {configurationQuery.isLoading ? <div className="p-5"><LoadingRows rows={4} /></div>
            : configurationQuery.isError ? <div className="p-5"><QueryState loading={false} error={configurationQuery.error} onRetry={() => void configurationQuery.refetch()} /></div>
              : (
                <div className="space-y-4 p-5">
                  <div className="grid grid-cols-2 gap-2">
                    <MiniCount label="Dịch vụ đang áp dụng" value={performance.activeServices} />
                    <MiniCount label="Mô hình rửa" value={performance.activeWashModels} />
                    <MiniCount label="Khu vực" value={configuration?.zones.length ?? 0} />
                    <MiniCount label="Làn xe" value={configuration?.lanes.length ?? 0} />
                  </div>
                  <div>
                    <p className="mb-2 text-[10px] font-bold uppercase tracking-[.12em] text-[#82918f]">Mô hình rửa đang bật</p>
                    {currentWashModels.length ? (
                      <div className="flex flex-wrap gap-2">
                        {currentWashModels.map((model) => <span key={model.id} className="rounded-full bg-[#edf6f1] px-2.5 py-1 text-[11px] font-semibold text-[#3f8277]">{model.modelName}</span>)}
                      </div>
                    ) : <p className="rounded-lg border border-dashed border-[#dce8e2] px-3 py-2 text-xs text-[#82918f]">Chưa cấu hình mô hình rửa.</p>}
                  </div>
                  <div>
                    <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.12em] text-[#82918f]"><Clock3 className="h-3.5 w-3.5" /> Giờ hoạt động</p>
                    {hours.length ? (
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                        {hours.map((item) => (
                          <div key={item.id} className="flex justify-between gap-2 text-[#617773]">
                            <span>{dayNames[item.dayOfWeek] ?? `Ngày ${item.dayOfWeek}`}</span>
                            <span className="font-medium text-[#3b5556]">{item.isClosed ? "Nghỉ" : `${item.opensAt ?? "—"}–${item.closesAt ?? "—"}`}</span>
                          </div>
                        ))}
                      </div>
                    ) : <p className="text-xs text-[#82918f]">Chưa khai báo giờ hoạt động.</p>}
                  </div>
                </div>
              )}
        </Panel>
      </div>

      {partner && <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5eeea] px-5 py-4">
          <div><h2 className="font-semibold text-[#30484a]">Lịch sử phục vụ gần đây</h2><p className="mt-1 text-xs text-[#82918f]">Khách, xe và chế độ rửa đã được ghi nhận tại trạm này</p></div>
          {site && <Link href={`/partner-modules/customer-vehicle?locationId=${encodeURIComponent(site.id)}`} className="text-xs font-semibold text-[#477b77] hover:text-[#245e59]">Mở toàn bộ lịch sử →</Link>}
        </div>
        {historyQuery.isLoading ? <QueryState loading onRetry={() => void historyQuery.refetch()} />
          : historyQuery.isError ? <QueryState loading={false} error={historyQuery.error} onRetry={() => void historyQuery.refetch()} />
            : history.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left">
                  <thead><tr className="bg-[#f6f9f7] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-5 py-3">Thời gian</th><th className="px-5 py-3">Khách hàng</th><th className="px-5 py-3">Phương tiện</th><th className="px-5 py-3">Hình thức rửa</th><th className="px-5 py-3">Mã lượt</th></tr></thead>
                  <tbody className="divide-y divide-[#edf1ef]">
                    {history.map((item) => (
                      <tr key={item.visitId}>
                        <td className="whitespace-nowrap px-5 py-3 text-xs text-[#617773]">{dateTime(item.completedAt)}</td>
                        <td className="px-5 py-3"><p className="text-sm font-medium text-[#30484a]">{item.customerName}</p><p className="mt-0.5 text-[10px] text-[#82918f]">{item.customerId ? `Mã KH ${item.customerId}` : "Khách vãng lai"}</p></td>
                        <td className="px-5 py-3"><p className="font-mono text-xs font-semibold text-[#40595a]">{item.plateNumber}</p><p className="mt-0.5 text-[10px] text-[#82918f]">{[item.vehicleBrand, item.vehicleModel, vehicleTypeLabel(item.vehicleType)].filter(Boolean).join(" · ")}</p></td>
                        <td className="px-5 py-3 text-xs text-[#617773]">{washModeLabel(item.washMode)}</td>
                        <td className="px-5 py-3 font-mono text-[10px] text-[#82918f]">{item.publicId}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <QueryState loading={false} empty emptyTitle="Chưa có lượt dịch vụ hoàn tất tại trạm" onRetry={() => void historyQuery.refetch()} />}
      </Panel>}

      {configuration?.statusHistory.length ? (
        <Panel className="mt-5 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[#e5eeea] px-5 py-4">
            <CalendarClock className="h-4 w-4 text-[#5b9588]" />
            <div><h2 className="font-semibold text-[#30484a]">Lịch sử trạng thái trạm</h2><p className="mt-1 text-xs text-[#82918f]">Các lần thay đổi trạng thái được lưu trên máy chủ</p></div>
          </div>
          <div className="divide-y divide-[#edf1ef]">
            {configuration.statusHistory.slice(0, 5).map((entry) => (
              <div key={entry.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center gap-3"><StatusTag value={entry.nextStatus} /><span className="text-xs text-[#718481]">{entry.reason || "Không có ghi chú"}</span></div>
                <span className="text-[10px] text-[#82918f]">{dateTime(entry.createdAt)}</span>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}
    </Module>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[.1em] text-[#82918f]">{label}</p><p className="mt-1 break-words text-sm font-medium text-[#3b5556]">{value}</p></div>;
}

function MiniCount({ label, value }: { label: string; value: number }) {
  return <div className="rounded-lg border border-[#e6efeb] bg-[#f8fbf9] px-3 py-2.5"><p className="text-[10px] text-[#82918f]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-[#355455]">{number(value)}</p></div>;
}
