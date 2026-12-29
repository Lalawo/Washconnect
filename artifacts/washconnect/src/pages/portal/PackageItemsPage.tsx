import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListServicePackageItemsQueryKey,
  getListServicePackagePriceHistoryQueryKey,
  getListServicePackagesQueryKey,
  useListServiceAddons,
  useListServiceMaster,
  useListServicePackageItems,
  useListServicePackagePriceHistory,
  useListServicePackages,
  useUpdateServicePackageItems,
  type ServicePackageItemInput,
} from "@workspace/api-client-react";
import { Clock3, Plus, Trash2 } from "lucide-react";
import {
  ActionButton,
  Feedback,
  FormField,
  Module,
  PageHeading,
  Panel,
  QueryState,
  StatusTag,
  SubmitLabel,
  textInputClass,
} from "@/components/portal/PortalPrimitives";

const emptyItem = (sortOrder: number): ServicePackageItemInput => ({
  serviceId: null,
  addonId: null,
  quantity: 1,
  quantityUnit: "visit",
  redemptionMode: "per_service",
  maxQuantityPerOrder: 1,
  isOptional: false,
  isRequired: true,
  validityDays: null,
  priceAllocation: 0,
  sortOrder,
});
const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} ₫`;
const errorText = (error: unknown) => error instanceof Error
  ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "")
  : "Không thể lưu cấu phần gói.";

export default function PackageItemsPage() {
  const cache = useQueryClient();
  const packagesQuery = useListServicePackages(undefined);
  const servicesQuery = useListServiceMaster();
  const addonsQuery = useListServiceAddons();
  const [packageId, setPackageId] = useState<number | null>(() => {
    const parsed = Number(new URLSearchParams(window.location.search).get("packageId"));
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  });
  const [items, setItems] = useState<ServicePackageItemInput[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const packageItemsQuery = useListServicePackageItems(packageId ?? 0, {
    query: { queryKey: getListServicePackageItemsQueryKey(packageId ?? 0), enabled: packageId !== null },
  });
  const historyQuery = useListServicePackagePriceHistory(packageId ?? 0, {
    query: { queryKey: getListServicePackagePriceHistoryQueryKey(packageId ?? 0), enabled: packageId !== null },
  });
  const updateItems = useUpdateServicePackageItems();
  const selectedPackage = (packagesQuery.data ?? []).find((item) => item.id === packageId);
  const eligibleServices = (servicesQuery.data ?? []).filter((item) => item.status === "active" && item.isPackageEligible);
  const eligibleAddons = (addonsQuery.data ?? []).filter((item) => item.status === "active" && item.packageEligible);
  const allocationTotal = useMemo(() => items.reduce((sum, item) => sum + Number(item.priceAllocation || 0), 0), [items]);

  useEffect(() => {
    if (!packageId || !packageItemsQuery.data) {
      setItems([]);
      return;
    }
    setItems(packageItemsQuery.data.map((item) => ({
      serviceId: item.serviceId,
      addonId: item.addonId,
      quantity: item.quantity,
      quantityUnit: item.quantityUnit,
      redemptionMode: item.redemptionMode,
      maxQuantityPerOrder: item.maxQuantityPerOrder,
      isOptional: item.isOptional,
      isRequired: item.isRequired,
      validityDays: item.validityDays,
      priceAllocation: item.priceAllocation,
      sortOrder: item.sortOrder,
    })));
  }, [packageId, packageItemsQuery.data]);

  const save = async () => {
    setNotice("");
    setError("");
    if (!packageId || !selectedPackage) {
      setError("Chọn gói dịch vụ trước.");
      return;
    }
    if (selectedPackage.status !== "draft") {
      setError("Chỉ gói nháp được thay đổi cấu phần. Hãy tạo phiên bản mới trước khi sửa gói đã phát hành.");
      return;
    }
    if (!items.length || items.some((item) => !item.serviceId && !item.addonId)) {
      setError("Thêm ít nhất một dịch vụ hoặc add-on hợp lệ vào gói.");
      return;
    }
    if (allocationTotal > selectedPackage.price + 0.01) {
      setError("Tổng giá phân bổ đang vượt giá bán của gói.");
      return;
    }
    try {
      await updateItems.mutateAsync({
        id: packageId,
        data: { items: items.map((item, index) => ({ ...item, sortOrder: index })) },
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: getListServicePackageItemsQueryKey(packageId) }),
        cache.invalidateQueries({ queryKey: getListServicePackagesQueryKey() }),
      ]);
      setNotice("Đã lưu danh sách dịch vụ và add-on trong gói.");
    } catch (caught) { setError(errorText(caught)); }
  };

  const setItem = (index: number, patch: Partial<ServicePackageItemInput>) =>
    setItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));

  return (
    <Module>
      <PageHeading
        eyebrow="Programs & Packages · cấu phần master"
        title="Dịch vụ trong gói"
        description="Mỗi quyền lợi là một dịch vụ hoặc add-on có số lượng, cách đổi, hiệu lực và giá phân bổ riêng. Gói đã phát hành được khóa để giữ nguyên lịch sử."
      />
      <div className="mb-4 space-y-2"><Feedback message={notice} /><Feedback message={error} error /></div>
      <Panel className="mb-5 grid gap-4 p-4 md:grid-cols-[minmax(260px,.8fr)_1.2fr] md:items-end">
        <FormField label="Chọn gói">
          <select value={packageId ?? ""} onChange={(event) => { setPackageId(event.target.value ? Number(event.target.value) : null); setItems([]); setNotice(""); setError(""); }} className={textInputClass()}>
            <option value="">Chọn gói dịch vụ</option>
            {(packagesQuery.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.packageCode} · {item.packageName}</option>)}
          </select>
        </FormField>
        {selectedPackage && <div className="flex flex-wrap items-center gap-2 pb-1"><StatusTag value={selectedPackage.status} /><span className="text-sm font-semibold text-[#304649]">{money(selectedPackage.price)}</span><span className="text-xs text-[#718481]">Tổng phân bổ: {money(allocationTotal)}</span></div>}
      </Panel>
      {!packageId ? <Panel className="p-10 text-center text-sm text-[#718481]">Chọn gói để xem hoặc cấu hình từng quyền lợi.</Panel> : <>
        {selectedPackage?.benefits?.length ? <Panel className="mb-4 border-[#e9ddb7] bg-[#fffaf0] p-4">
          <p className="text-xs font-semibold text-[#765d21]">Quyền lợi lịch sử (JSON snapshot)</p>
          <p className="mt-1 text-xs leading-5 text-[#786d4d]">Gói này vẫn giữ các quyền lợi cũ cho đơn hàng và ví khách hàng. Khi lưu cấu phần mới, hệ thống đồng bộ tên/mã/định mức vào snapshot tương thích mà không thay đổi các giao dịch đã phát sinh.</p>
        </Panel> : null}
        <Panel className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2ebe8] px-4 py-3">
            <div><h2 className="text-sm font-semibold text-[#304649]">Dịch vụ và add-on trong gói</h2><p className="mt-1 text-[11px] text-[#81918e]">Giá phân bổ không được vượt giá bán; mã gói đã phát hành không sửa trực tiếp.</p></div>
            <ActionButton onClick={() => setItems((current) => [...current, emptyItem(current.length)])} disabled={selectedPackage?.status !== "draft"}><Plus size={14} />Thêm quyền lợi</ActionButton>
          </div>
          <QueryState loading={packageItemsQuery.isLoading} error={packageItemsQuery.error} onRetry={() => void packageItemsQuery.refetch()} />
          {!packageItemsQuery.isLoading && !packageItemsQuery.isError && <div className="space-y-3 p-4">
            {items.length === 0 ? <div className="rounded-lg border border-dashed border-[#cbdad7] p-7 text-center text-xs text-[#718481]">Chưa có cấu phần chi tiết. Thêm dịch vụ hoặc add-on để bắt đầu.</div> : items.map((item, index) => <div key={index} className="grid gap-3 rounded-xl border border-[#e2ebe8] bg-[#fbfdfc] p-3 md:grid-cols-6">
              <div className="md:col-span-2"><FormField label="Dịch vụ / add-on">
                <select value={item.serviceId ? `service:${item.serviceId}` : item.addonId ? `addon:${item.addonId}` : ""} disabled={selectedPackage?.status !== "draft"} onChange={(event) => {
                  const [kind, id] = event.target.value.split(":");
                  setItem(index, { serviceId: kind === "service" ? id : null, addonId: kind === "addon" ? id : null });
                }} className={textInputClass()}>
                  <option value="">Chọn dịch vụ/add-on</option>
                  <optgroup label="Dịch vụ chuẩn">{eligibleServices.map((service) => <option key={service.id} value={`service:${service.id}`}>{service.code} · {service.name}</option>)}</optgroup>
                  <optgroup label="Add-on">{eligibleAddons.map((addon) => <option key={addon.id} value={`addon:${addon.id}`}>{addon.addonCode} · {addon.addonName}</option>)}</optgroup>
                </select>
              </FormField></div>
              <FormField label="Số lượng"><input type="number" min={1} value={item.quantity} disabled={selectedPackage?.status !== "draft"} onChange={(event) => setItem(index, { quantity: Number(event.target.value) })} className={textInputClass()} /></FormField>
              <FormField label="Đơn vị"><input maxLength={30} value={item.quantityUnit} disabled={selectedPackage?.status !== "draft"} onChange={(event) => setItem(index, { quantityUnit: event.target.value })} className={textInputClass()} /></FormField>
              <FormField label="Giá phân bổ"><input type="number" min={0} step={1000} value={item.priceAllocation} disabled={selectedPackage?.status !== "draft"} onChange={(event) => setItem(index, { priceAllocation: Number(event.target.value) })} className={textInputClass()} /></FormField>
              <FormField label="Cách đổi"><select value={item.redemptionMode} disabled={selectedPackage?.status !== "draft"} onChange={(event) => setItem(index, { redemptionMode: event.target.value as ServicePackageItemInput["redemptionMode"] })} className={textInputClass()}><option value="per_service">Theo dịch vụ</option><option value="per_order">Theo đơn</option><option value="unlimited">Không giới hạn</option></select></FormField>
              <FormField label="Tối đa mỗi đơn"><input type="number" min={1} value={item.maxQuantityPerOrder} disabled={selectedPackage?.status !== "draft"} onChange={(event) => setItem(index, { maxQuantityPerOrder: Number(event.target.value) })} className={textInputClass()} /></FormField>
              <FormField label="Hiệu lực (ngày)"><input type="number" min={1} value={item.validityDays ?? ""} disabled={selectedPackage?.status !== "draft"} onChange={(event) => setItem(index, { validityDays: event.target.value ? Number(event.target.value) : null })} className={textInputClass()} /></FormField>
              <div className="flex flex-wrap items-center gap-3 md:col-span-3"><label className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" checked={item.isRequired} disabled={selectedPackage?.status !== "draft"} onChange={(event) => setItem(index, { isRequired: event.target.checked, isOptional: !event.target.checked })} />Bắt buộc</label><label className="flex items-center gap-2 text-xs text-[#526c69]"><input type="checkbox" checked={item.isOptional} disabled={selectedPackage?.status !== "draft"} onChange={(event) => setItem(index, { isOptional: event.target.checked, isRequired: !event.target.checked })} />Tùy chọn</label></div>
              {selectedPackage?.status === "draft" && <div className="flex justify-end md:col-span-3"><button onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#a44e3d] hover:bg-[#fff3ef]"><Trash2 size={13} />Bỏ dòng</button></div>}
            </div>)}
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2ebe8] px-4 py-3">
            <p className={`text-xs ${selectedPackage && allocationTotal > selectedPackage.price ? "text-red-700" : "text-[#718481]"}`}>Phân bổ {money(allocationTotal)} / {money(selectedPackage?.price ?? 0)}</p>
            <ActionButton onClick={() => void save()} disabled={updateItems.isPending || selectedPackage?.status !== "draft" || packageItemsQuery.isLoading}><SubmitLabel pending={updateItems.isPending}>Lưu cấu phần</SubmitLabel></ActionButton>
          </div>
          {selectedPackage?.status !== "draft" && <p className="border-t border-[#e2ebe8] bg-[#fffaf0] px-4 py-3 text-xs text-[#765d21]">Gói đang hoặc đã phát hành. Cấu phần bị khóa để giữ nguyên điều kiện đã bán; tạo bản nháp/phiên bản mới để thay đổi.</p>}
        </Panel>

        <Panel className="mt-5 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[#e2ebe8] px-4 py-3"><Clock3 size={15} className="text-[#547b71]" /><div><h2 className="text-sm font-semibold text-[#304649]">Lịch sử giá</h2><p className="mt-1 text-[11px] text-[#81918e]">Mỗi lần đổi giá được lưu cùng ngày hiệu lực và người thực hiện.</p></div></div>
          <QueryState loading={historyQuery.isLoading} error={historyQuery.error} onRetry={() => void historyQuery.refetch()} empty={!historyQuery.isLoading && !historyQuery.isError && (historyQuery.data?.length ?? 0) === 0} emptyTitle="Chưa có lịch sử giá" />
          {!historyQuery.isLoading && !historyQuery.isError && Boolean(historyQuery.data?.length) && <div className="divide-y divide-[#edf1ef]">{historyQuery.data?.map((history) => <div key={history.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><div><p className="text-sm font-semibold text-[#304649]">{money(history.price)}</p><p className="mt-1 text-[11px] text-[#718481]">{history.effectiveFrom} {history.effectiveTo ? `→ ${history.effectiveTo}` : "→ hiện tại"} · {history.changeReason || "Không có ghi chú"}</p></div><span className="text-[10px] text-[#879693]">{history.changedBy ? `Người thực hiện ${history.changedBy}` : "Dữ liệu kế thừa"}</span></div>)}</div>}
        </Panel>
      </>}
    </Module>
  );
}
