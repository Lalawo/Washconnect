import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListLocationsQueryKey,
  getListPartnersQueryKey,
  getListMasterCatalogItemsQueryKey,
  getListPricePoliciesQueryKey,
  getListServicePricingQueryKey,
  getListStandardServiceCatalogItemsQueryKey,
  getGetLocationServiceAssignmentsQueryKey,
  useGetLocationServiceAssignments,
  useListLocations,
  useListMasterCatalogItems,
  useListPartners,
  useListPricePolicies,
  useListServicePricing,
  useListStandardServiceCatalogItems,
  useProposeServicePrice,
  useReviewServicePrice,
  type ServicePriceInput,
  type ServicePriceRecord,
} from "@workspace/api-client-react";
import { Check, Clock3, X } from "lucide-react";
import {
  ActionButton,
  errorText,
  FormField,
  isSuperAdmin,
  Panel,
  QueryState,
  usePortalAuth,
} from "@/components/portal/PortalPrimitives";

type ScopeType = ServicePriceInput["scopeType"];
type PricingFocus = "manage" | "approvals" | "history";

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function money(price: number) {
  return new Intl.NumberFormat("vi-VN").format(price) + " ₫";
}

function current(record: ServicePriceRecord, date: string) {
  return record.status === "approved" &&
    record.effectiveFrom <= date &&
    (!record.effectiveTo || record.effectiveTo >= date);
}

function dateLabel(value: string | null) {
  return value ? new Date(`${value}T00:00:00`).toLocaleDateString("vi-VN") : "Không thời hạn";
}

export function ServicePricingPanel({
  locationId = null,
  partnerId = null,
  standalone = false,
  initialScopeType,
  focus = "manage",
  showAllScopes = false,
}: {
  locationId?: string | null;
  partnerId?: string | null;
  standalone?: boolean;
  initialScopeType?: ScopeType;
  focus?: PricingFocus;
  showAllScopes?: boolean;
}) {
  const cache = useQueryClient();
  const { auth } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const [scopeType, setScopeType] = useState<ScopeType>(initialScopeType ?? (admin ? "platform" : "partner"));
  const [selectedPartnerId, setSelectedPartnerId] = useState("");
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [catalogItemId, setCatalogItemId] = useState("");
  const [price, setPrice] = useState("");
  const [vehiclePrices, setVehiclePrices] = useState<Record<string, string>>({});
  const vehicleTypes = useListMasterCatalogItems("vehicle-types", { query: { queryKey: getListMasterCatalogItemsQueryKey("vehicle-types") } });
  const activeVehicles = (vehicleTypes.data ?? []).filter((item) => item.status === "active");
  const policies = useListPricePolicies({ query: { queryKey: getListPricePoliciesQueryKey() } });
  const [effectiveFrom, setEffectiveFrom] = useState(today());
  const [effectiveTo, setEffectiveTo] = useState("");
  const [reason, setReason] = useState("");
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState("");
  const [busyId, setBusyId] = useState("");
  useEffect(() => {
    setScopeType(initialScopeType ?? (admin ? "platform" : "partner"));
  }, [admin, initialScopeType]);
  const locationList = useListLocations({
    query: { queryKey: getListLocationsQueryKey(), enabled: standalone && admin },
  });
  const partnerList = useListPartners({
    query: { queryKey: getListPartnersQueryKey(), enabled: standalone && admin },
  });
  const catalogQuery = useListStandardServiceCatalogItems();
  const queryLocationId = locationId ?? (standalone ? selectedLocationId || null : null);
  const pricesQuery = useListServicePricing(
    queryLocationId ? { locationId: queryLocationId } : undefined,
    { query: { queryKey: getListServicePricingQueryKey(queryLocationId ? { locationId: queryLocationId } : undefined) } },
  );
  const propose = useProposeServicePrice();
  const review = useReviewServicePrice();
  const items = catalogQuery.data ?? [];
  const records = pricesQuery.data?.records ?? [];
  // In a site's setup, only offer the services assigned to that site.
  const siteAssignmentsQuery = useGetLocationServiceAssignments(locationId ?? "", {
    query: { queryKey: getGetLocationServiceAssignmentsQueryKey(locationId ?? ""), enabled: Boolean(locationId) && !standalone },
  });
  const assignedIds = new Set((siteAssignmentsQuery.data?.assignments ?? []).filter((item) => item.enabled).map((item) => item.catalogItemId));
  const activeItems = items.filter((item) => item.status === "active" && item.itemType === "service" && (!locationId || standalone || !siteAssignmentsQuery.data || assignedIds.has(item.id)));
  const effectiveByItem = useMemo(() => {
    const todayDate = today();
    const byItem = new Map<string, ServicePriceRecord>();
    const scopeRank: Record<ScopeType, number> = { platform: 1, partner: 2, location: 3 };
    records.filter((record) => current(record, todayDate)).forEach((record) => {
      const previous = byItem.get(record.catalogItemId);
      if (!previous ||
        scopeRank[record.scopeType] > scopeRank[previous.scopeType] ||
        (record.scopeType === previous.scopeType && record.effectiveFrom > previous.effectiveFrom)) {
        byItem.set(record.catalogItemId, record);
      }
    });
    return byItem;
  }, [records]);
  const scopedLocations = (locationList.data ?? []).filter((location) =>
    !selectedPartnerId || location.partnerId === selectedPartnerId,
  );
  const resolvedPartnerId = standalone ? selectedPartnerId : partnerId ?? (
    auth?.scopes.find((scope) => scope.scopeType === "PARTNER")?.scopeId ?? null
  );
  const resolvedLocationId = standalone ? selectedLocationId : locationId;
  const targetScopeId = scopeType === "platform" ? null
    : scopeType === "partner" ? resolvedPartnerId
      : resolvedLocationId;
  const mutationBusy = propose.isPending || review.isPending;
  const matchesSelectedScope = (record: ServicePriceRecord) => {
    if (!standalone || showAllScopes) return true;
    if (scopeType === "platform") return record.scopeType === "platform";
    if (scopeType === "partner") return record.scopeType === "partner" && record.scopeId === selectedPartnerId;
    return record.scopeType === "location" && record.scopeId === selectedLocationId;
  };
  const visibleRecords = focus === "history" || showAllScopes
    ? records
    : records.filter(matchesSelectedScope);
  const pendingRecords = records.filter((record) => record.status === "pending" &&
    (focus === "approvals" || matchesSelectedScope(record)));
  const shownPolicies = (policies.data ?? []).filter((policy) => policy.status === "active" && policy.catalogItemId === catalogItemId
    && (policy.partnerId === null || (scopeType === "location" && policy.partnerId === resolvedPartnerId)));
  const vehiclePriceText = (record: ServicePriceRecord) => Object.entries(record.vehiclePrices).map(([code, value]) => `${vehicleTypes.data?.find((type) => type.code === code)?.name ?? code} ${money(value)}`).join(", ");
  const showEditor = focus === "manage";
  const showApprovalQueue = focus === "manage" || focus === "approvals";
  const showHistory = focus === "manage" || focus === "history";

  const invalidate = async () => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: getListServicePricingQueryKey() }),
      cache.invalidateQueries({ queryKey: getListStandardServiceCatalogItemsQueryKey() }),
    ]);
  };

  const submit = async () => {
    const parsedPrice = Number(price);
    if (!catalogItemId || !Number.isFinite(parsedPrice) || parsedPrice < 0 ||
      !effectiveFrom || (effectiveTo && effectiveTo < effectiveFrom) ||
      reason.trim().length < 3 || (scopeType !== "platform" && !targetScopeId)) {
      setFeedback("Chọn dịch vụ, phạm vi, giá, ngày hiệu lực và nhập lý do thay đổi.");
      return;
    }
    setFeedback("");
    try {
      await propose.mutateAsync({
        data: {
          catalogItemId,
          scopeType,
          scopeId: targetScopeId,
          price: parsedPrice,
          vehiclePrices: Object.fromEntries(Object.entries(vehiclePrices).filter(([, value]) => value !== "").map(([code, value]) => [code, Number(value)])),
          effectiveFrom,
          effectiveTo: effectiveTo || null,
          reason: reason.trim(),
        },
      });
      setPrice("");
      setVehiclePrices({});
      setEffectiveTo("");
      setReason("");
      setFeedback(admin && scopeType === "platform" ? "Đã cập nhật giá nền tảng." : "Đã gửi thay đổi giá để duyệt.");
      await invalidate();
    } catch (error) {
      setFeedback(errorText(error));
    }
  };

  const decide = async (record: ServicePriceRecord, decision: "approve" | "reject") => {
    const reviewReason = reviewReasons[record.id]?.trim() ?? "";
    if (reviewReason.length < 3) {
      setFeedback("Nhập lý do duyệt hoặc từ chối, tối thiểu 3 ký tự.");
      return;
    }
    setBusyId(record.id);
    setFeedback("");
    try {
      await review.mutateAsync({ id: record.id, data: { decision, reason: reviewReason } });
      setReviewReasons((currentReasons) => ({ ...currentReasons, [record.id]: "" }));
      setFeedback(decision === "approve" ? "Đã duyệt thay đổi giá." : "Đã từ chối thay đổi giá.");
      await invalidate();
    } catch (error) {
      setFeedback(errorText(error));
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="space-y-4" data-testid="service-pricing-panel">
       <Panel className="overflow-hidden">
        <div className="border-b border-[#e4ece9] p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-[#304649]">{focus === "approvals" ? "Hàng đợi duyệt giá" : focus === "history" ? "Lịch sử thay đổi giá" : "Bảng giá theo phạm vi"}</h2>
          <p className="mt-1 text-xs leading-5 text-[#82918f]">
            Giá nền tảng được kế thừa xuống đối tác rồi đến trạm. Mức gần nhất theo thứ tự Trạm → Đối tác → Nền tảng được áp dụng; giá chờ duyệt chưa có hiệu lực.
          </p>
        </div>
        {catalogQuery.isLoading || pricesQuery.isLoading ? <QueryState loading onRetry={() => void pricesQuery.refetch()} />
          : catalogQuery.isError ? <QueryState loading={false} error={catalogQuery.error} onRetry={() => void catalogQuery.refetch()} />
            : pricesQuery.isError ? <QueryState loading={false} error={pricesQuery.error} onRetry={() => void pricesQuery.refetch()} />
              : (
                <div className="p-4 sm:p-5">
                   {showEditor && queryLocationId && (
                    <div className="mb-4 grid gap-2 sm:grid-cols-2">
                      {activeItems.map((item) => {
                        const applied = effectiveByItem.get(item.id);
                        return <div key={item.id} className="rounded-lg border border-[#e2ebe7] bg-[#fbfdfb] p-3" data-testid={`effective-price-${item.id}`}>
                          <p className="text-xs font-semibold text-[#354b4d]">{item.name}</p>
                          <p className="mt-1 text-sm font-bold text-[#28776d]">{applied ? money(applied.price) : "Chưa có giá được duyệt"}</p>{applied && vehiclePriceText(applied) && <p className="text-[11px] text-[#47645f]">{vehiclePriceText(applied)}</p>}
                          <p className="mt-1 text-[10px] text-[#82918f]">{applied ? `Nguồn: ${applied.scopeName} · hiệu lực ${dateLabel(applied.effectiveFrom)}–${dateLabel(applied.effectiveTo)}` : "Mục này chưa có giá hiệu lực ở bất kỳ cấp nào."}</p>
                        </div>;
                      })}
                    </div>
                  )}

                   {showEditor && <div className="mb-4 grid gap-3 rounded-xl border border-[#e2ebe7] bg-[#fbfdfb] p-4 md:grid-cols-2 xl:grid-cols-4">
                    <FormField label="Phạm vi giá">
                      <select value={scopeType} onChange={(event) => setScopeType(event.target.value as ScopeType)} className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm" data-testid="select-price-scope">
                        {admin && <option value="platform">Nền tảng</option>}
                        {resolvedPartnerId && <option value="partner">Đối tác</option>}
                        {resolvedLocationId || standalone ? <option value="location">Trạm</option> : null}
                      </select>
                    </FormField>
                    {standalone && admin && (scopeType === "partner" || scopeType === "location") && <FormField label="Đối tác">
                      <select value={selectedPartnerId} onChange={(event) => { setSelectedPartnerId(event.target.value); setSelectedLocationId(""); }} className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm">
                        <option value="">Chọn đối tác</option>
                        {(partnerList.data ?? []).map((partner) => <option key={partner.id} value={partner.id}>{partner.partnerName}</option>)}
                      </select>
                    </FormField>}
                    {standalone && admin && scopeType === "location" && <FormField label="Trạm">
                      <select value={selectedLocationId} onChange={(event) => setSelectedLocationId(event.target.value)} className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm">
                        <option value="">Chọn đối tác trước</option>
                        {scopedLocations.map((location) => <option key={location.id} value={location.id}>{location.locationName}</option>)}
                      </select>
                    </FormField>}
                    {standalone && admin && scopeType === "partner" && selectedPartnerId && <FormField label="Trạm (không bắt buộc)">
                      <select value={selectedLocationId} onChange={(event) => setSelectedLocationId(event.target.value)} className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm">
                        <option value="">Chọn trạm để xem giá kế thừa</option>
                        {scopedLocations.map((location) => <option key={location.id} value={location.id}>{location.locationName}</option>)}
                      </select>
                    </FormField>}
                    <FormField label="Dịch vụ">
                      <select value={catalogItemId} onChange={(event) => setCatalogItemId(event.target.value)} className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm">
                        <option value="">Chọn dịch vụ</option>
                        {activeItems.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}
                      </select>
                    </FormField>
                    <FormField label="Giá chung (VND)">
                      <input type="number" min="0" step="1000" value={price} onChange={(event) => setPrice(event.target.value)} className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm" data-testid="input-scope-price" />
                    </FormField>
                    {activeVehicles.map((type) => <FormField key={type.code} label={`Giá riêng cho ${type.name}`}>
                      <input type="number" min="0" step="1000" value={vehiclePrices[type.code] ?? ""} placeholder="Theo giá chung" onChange={(event) => setVehiclePrices((rows) => ({ ...rows, [type.code]: event.target.value }))} className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm" data-testid={`input-price-${type.code}`} />
                    </FormField>)}
                    <FormField label="Hiệu lực từ">
                      <input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm" />
                    </FormField>
                    <FormField label="Hiệu lực đến (tùy chọn)">
                      <input type="date" value={effectiveTo} onChange={(event) => setEffectiveTo(event.target.value)} className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm" />
                    </FormField>
                    <FormField label="Lý do thay đổi">
                      <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Ví dụ: Điều chỉnh giá theo chi phí vận hành" className="h-10 w-full rounded-lg border border-[#d6e2de] bg-white px-3 text-sm" data-testid="input-price-reason" />
                    </FormField>
                    <div className="flex items-end">
                      <ActionButton onClick={() => void submit()} disabled={mutationBusy || (scopeType !== "platform" && !targetScopeId)} testId="button-submit-service-price">
                        <Check className="h-4 w-4" />{admin && scopeType === "platform" ? "Lưu giá nền tảng" : "Gửi duyệt"}
                      </ActionButton>
                    </div>
                   </div>}
                   {showEditor && <p className="-mt-2 mb-4 text-xs text-[#607674]" data-testid="price-launch-hint">Trạm đang bán dùng giá đã ký trong bản duyệt mở trạm. Khi giá đang áp dụng thay đổi, trạm tạm ngừng bán cho đến khi bản duyệt mở trạm được ký lại.</p>}
                  {showEditor && shownPolicies.length > 0 && <p className="-mt-2 mb-4 text-xs text-[#607674]" data-testid="price-range-hint">Khung giá: {shownPolicies.map((policy) => `${policy.vehicleTypeName ?? "mọi loại xe"} ${policy.maxPrice === null ? `từ ${money(policy.minPrice)}` : `${money(policy.minPrice)} đến ${money(policy.maxPrice)}`}${policy.partnerName ? ` (${policy.partnerName})` : ""}`).join("; ")}.</p>}
                   {feedback && <p role="status" className="mb-4 rounded-lg border border-[#dce7e5] bg-[#f5faf7] px-3 py-2 text-xs text-[#47645f]">{feedback}</p>}

                   {admin && showApprovalQueue && pendingRecords.length > 0 && <div className="mb-5">
                    <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#876a1f]"><Clock3 className="h-4 w-4" />Đang chờ duyệt ({pendingRecords.length})</div>
                    <div className="space-y-2">{pendingRecords.map((record) => <div key={record.id} className="grid gap-3 rounded-lg border border-[#eadcb4] bg-[#fffdf6] p-3 lg:grid-cols-[1fr_260px_auto] lg:items-center">
                      <div className="min-w-0"><p className="text-xs font-semibold text-[#405a57]">{record.itemName} · {money(record.price)}{vehiclePriceText(record) && ` (${vehiclePriceText(record)})`} · {record.scopeName}</p><p className="mt-1 text-[10px] leading-4 text-[#82918f]">{dateLabel(record.effectiveFrom)}–{dateLabel(record.effectiveTo)} · {record.requestedByName} · {record.reason}</p></div>
                      <input value={reviewReasons[record.id] ?? ""} onChange={(event) => setReviewReasons((currentReasons) => ({ ...currentReasons, [record.id]: event.target.value }))} placeholder="Lý do duyệt / từ chối" className="h-9 rounded-md border border-[#e5dcc2] bg-white px-3 text-xs" />
                      <div className="flex gap-2">
                        {record.requestedBy === auth?.id ? <span className="inline-flex min-h-9 items-center rounded-md bg-[#f6f1e2] px-2.5 text-[10px] font-semibold text-[#8a7340]" title="Người đề xuất không thể tự duyệt giá">Chờ người khác duyệt</span> : <ActionButton kind="secondary" disabled={mutationBusy || busyId === record.id} onClick={() => void decide(record, "approve")}><Check className="h-4 w-4" />Duyệt</ActionButton>}
                        <ActionButton kind="quiet" disabled={mutationBusy || busyId === record.id} onClick={() => void decide(record, "reject")}><X className="h-4 w-4" />Từ chối</ActionButton>
                      </div>
                    </div>)}</div>
                  </div>}
                   {admin && focus === "approvals" && pendingRecords.length === 0 && (
                     <div className="mb-5 rounded-lg border border-dashed border-[#d8e5df] bg-[#f8fbf9] p-8 text-center">
                       <Check className="mx-auto h-5 w-5 text-[#4b927d]" />
                       <p className="mt-2 text-sm font-semibold text-[#405a57]">Không có đề xuất giá đang chờ</p>
                       <p className="mt-1 text-xs text-[#82918f]">Đề xuất mới sẽ xuất hiện tại đây cho đến khi được duyệt hoặc từ chối.</p>
                     </div>
                   )}

                   {showHistory && <div className="overflow-x-auto rounded-lg border border-[#e2ebe7]">
                    <table className="w-full min-w-[900px] text-left text-xs">
                      <thead className="bg-[#f2f7f5] text-[10px] uppercase tracking-wide text-[#718481]">
                        <tr><th className="px-3 py-2.5">Dịch vụ</th><th className="px-3 py-2.5">Phạm vi</th><th className="px-3 py-2.5 text-right">Giá</th><th className="px-3 py-2.5">Hiệu lực</th><th className="px-3 py-2.5">Trạng thái</th><th className="px-3 py-2.5">Người / lý do</th><th className="px-3 py-2.5">Duyệt bởi / lý do</th></tr>
                      </thead>
                        <tbody className="divide-y divide-[#edf1ef]">
                          {visibleRecords.length ? [...visibleRecords].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map((record) => <tr key={record.id}>
                          <td className="px-3 py-3"><span className="font-semibold">{record.itemName}</span><span className="ml-1 font-mono text-[10px] text-[#82918f]">{record.itemCode}</span></td>
                          <td className="px-3 py-3">{record.scopeName} <span className="text-[#82918f]">({record.scopeType === "platform" ? "Nền tảng" : record.scopeType === "partner" ? "Đối tác" : "Trạm"})</span></td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums">{money(record.price)}{vehiclePriceText(record) && <span className="mt-0.5 block text-[10px] font-normal text-[#82918f]">{vehiclePriceText(record)}</span>}</td>
                          <td className="px-3 py-3">{dateLabel(record.effectiveFrom)}–{dateLabel(record.effectiveTo)}</td>
                          <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${record.status === "approved" ? "bg-emerald-50 text-emerald-700" : record.status === "rejected" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>{record.status === "approved" ? "Đã duyệt" : record.status === "rejected" ? "Từ chối" : "Chờ duyệt"}{queryLocationId ? effectiveByItem.get(record.catalogItemId)?.id === record.id ? " · Giá áp dụng tại trạm" : "" : current(record, today()) ? " · Đang hiệu lực" : ""}</span></td>
                          <td className="max-w-[220px] px-3 py-3"><p className="font-medium">{record.requestedByName}</p><p className="mt-0.5 text-[10px] text-[#82918f]">{record.reason}</p></td>
                          <td className="max-w-[220px] px-3 py-3"><p className="font-medium">{record.reviewedByName ?? "—"}</p><p className="mt-0.5 text-[10px] text-[#82918f]">{record.reviewReason ?? "Chưa có quyết định"}</p></td>
                          </tr>) : <tr><td colSpan={7} className="p-8 text-center text-[#82918f]">Chưa có lịch sử giá trong phạm vi này.</td></tr>}
                      </tbody>
                    </table>
                    </div>}
                </div>
              )}
      </Panel>
    </div>
  );
}
