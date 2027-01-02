import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import {
  getListBrandsQueryKey, getListDistrictsQueryKey, getListLocationsQueryKey, getListPartnersQueryKey, getListProvincesQueryKey, getListWardsQueryKey,
  useCreateLocation, useCreateStationSetup, useListBrands, useListDistricts, useListPartners, useListProvinces, useListWards,
  type LocationCreateInput, type StationSetupInput,
} from "@workspace/api-client-react";
import { ActionButton, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, SubmitLabel, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { emptySetup, ModelStep, OperatingModelStep, operatingModelName, PlanPreview, PlanProblems, QuantityStep, useSetupOptions, useStationPlan, VehicleStep } from "./stations/setup";

const steps = ["Thông tin trạm", "Đối tác vận hành", "Loại xe", "Mô hình vận hành", "Mô hình rửa", "Tài nguyên dự kiến", "Số lượng", "Tạo trạm"];
type Draft = {
  requestKey: string; step: number; setup: StationSetupInput; partnerId: string; brandId: string; locationName: string; locationCode: string; address: string; provinceId: string; districtId: string; wardId: string;
  latitude: string; longitude: string; googleMapsUrl: string; contactName: string; contactPhone: string; contactEmail: string; propertyOwnership: LocationCreateInput["propertyOwnership"];
  expectedDailyCapacity: string; plannedOpeningDate: string;
};
const newDraft = (): Draft => ({
  requestKey: crypto.randomUUID(), step: 0, setup: emptySetup, partnerId: "", brandId: "", locationName: "", locationCode: "", address: "", provinceId: "", districtId: "", wardId: "", latitude: "", longitude: "",
  googleMapsUrl: "", contactName: "", contactPhone: "", contactEmail: "", propertyOwnership: "leased", expectedDailyCapacity: "50", plannedOpeningDate: "",
});
const developmentTypes: Record<string, LocationCreateInput["developmentType"]> = { COMPANY_OWNED: "company_owned", FRANCHISE: "franchise", MANAGED_OPERATOR: "licensed" };
const suggestCode = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "D").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);

function infoProblem(draft: Draft) {
  if (draft.locationName.trim().length < 2) return "Nhập tên trạm.";
  if (!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(draft.locationCode)) return "Mã trạm gồm 2 đến 30 chữ in hoa, số hoặc dấu gạch ngang.";
  if (!draft.provinceId) return "Chọn tỉnh hoặc thành phố.";
  if (draft.address.trim().length < 3) return "Nhập địa chỉ chi tiết.";
  const latitude = Number(draft.latitude), longitude = Number(draft.longitude);
  if (Boolean(draft.latitude) !== Boolean(draft.longitude)) return "Nhập cả vĩ độ và kinh độ.";
  if (draft.latitude && (!(latitude >= -90 && latitude <= 90) || !(longitude >= -180 && longitude <= 180))) return "Tọa độ không hợp lệ.";
  if (draft.contactName.trim().length < 2) return "Nhập tên người liên hệ.";
  if (draft.contactPhone.replace(/\D/g, "").length < 8) return "Nhập số điện thoại liên hệ.";
  if (draft.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.contactEmail.trim())) return "Email liên hệ không hợp lệ.";
  if (!(Number.isInteger(Number(draft.expectedDailyCapacity)) && Number(draft.expectedDailyCapacity) >= 1)) return "Nhập số xe dự kiến mỗi ngày.";
  return null;
}

/** Eight steps from an address to a station with its resources. The station is created, not opened. */
export function StationWizardPage() {
  const client = useQueryClient();
  const [, go] = useLocation();
  const { auth } = usePortalAuth();
  const storageKey = `washconnect:station-wizard:v1:${auth?.id ?? "anonymous"}`;
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(storageKey) ?? "null") as Draft | null;
      if (saved?.requestKey && saved.setup) return { ...newDraft(), ...saved };
    } catch { /* an unreadable draft starts over */ }
    return newDraft();
  });
  const finished = useRef(false);
  useEffect(() => { if (!finished.current) try { window.sessionStorage.setItem(storageKey, JSON.stringify(draft)); } catch { /* private mode: the draft lives on screen only */ } }, [draft, storageKey]);
  const patch = (values: Partial<Draft>) => setDraft((current) => ({ ...current, ...values }));
  const { notice, setNotice } = useNotice();
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const brands = useListBrands({ query: { queryKey: getListBrandsQueryKey() } });
  const provinces = useListProvinces(undefined, { query: { queryKey: getListProvincesQueryKey() } });
  const districts = useListDistricts({ provinceId: draft.provinceId }, { query: { queryKey: getListDistrictsQueryKey({ provinceId: draft.provinceId }), enabled: Boolean(draft.provinceId) } });
  const wards = useListWards({ districtId: draft.districtId }, { query: { queryKey: getListWardsQueryKey({ districtId: draft.districtId }), enabled: Boolean(draft.districtId) } });
  const options = useSetupOptions(draft.partnerId);
  const { plan, error: planError, pending: planning } = useStationPlan({ setup: draft.setup, partnerId: draft.partnerId, locationCode: draft.locationCode }, draft.step >= 5);
  const createSetup = useCreateStationSetup(), createDraft = useCreateLocation();
  const saving = createSetup.isPending || createDraft.isPending;
  const eligible = (partners.data ?? []).filter((item) => item.status === "active" && item.onboardingStatus === "approved");
  const partner = eligible.find((item) => item.id === draft.partnerId);

  const problem = (step: number): string | null => {
    if (step === 0) return infoProblem(draft);
    if (step === 1) return partner ? null : "Chọn đối tác vận hành trạm.";
    if (step === 2) return draft.setup.vehicleTypeCodes.length ? null : "Chọn ít nhất một loại xe.";
    if (step === 4) return draft.setup.units.length ? null : "Chọn ít nhất một mô hình rửa, hoặc lưu nháp để cấu hình sau.";
    if (step === 5 || step === 6) return plan?.problems[0] ?? null;
    return null;
  };
  const moveTo = (step: number) => {
    const blocked = steps.slice(0, step).map((_, index) => problem(index)).findIndex(Boolean);
    if (step > draft.step && blocked >= 0) { setNotice({ message: problem(blocked)!, error: true }); if (blocked !== draft.step) patch({ step: blocked }); return; }
    setNotice({ message: "" }); patch({ step });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const locationInput = (): LocationCreateInput => ({
    partnerId: draft.partnerId, brandId: draft.brandId || null, provinceId: draft.provinceId, districtId: draft.districtId || null, wardId: draft.wardId || null, locationCode: draft.locationCode, locationName: draft.locationName.trim(),
    address: draft.address.trim(), contactName: draft.contactName.trim(), contactPhone: draft.contactPhone.trim(), contactEmail: draft.contactEmail.trim(),
    googleMapsUrl: draft.googleMapsUrl.trim() || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(draft.latitude ? `${draft.latitude},${draft.longitude}` : draft.address.trim())}`,
    latitude: draft.latitude ? Number(draft.latitude) : null, longitude: draft.longitude ? Number(draft.longitude) : null, developmentType: developmentTypes[partner?.partnerTypeCode ?? ""] ?? "franchise",
    propertyOwnership: draft.propertyOwnership, plannedBayCount: Math.max(1, plan?.items.filter((item) => item.kind === "bay").length ?? 1), expectedDailyCapacity: Number(draft.expectedDailyCapacity), plannedOpeningDate: draft.plannedOpeningDate || null,
  });
  const done = (path: string) => {
    finished.current = true;
    window.sessionStorage.removeItem(storageKey);
    void client.invalidateQueries({ queryKey: getListLocationsQueryKey() });
    go(path);
  };
  const failed = (error: unknown) => setNotice({ message: errorText(error), error: true });
  const create = () => createSetup.mutate({ data: { requestKey: draft.requestKey, location: locationInput(), setup: draft.setup } }, { onSuccess: (result) => done(`/station-resources/${result.locationId}`), onError: failed });
  const saveDraft = () => createDraft.mutate({ data: locationInput() }, { onSuccess: (location) => done(`/station-resources/${location.id}`), onError: failed });

  const field = (key: "locationName" | "address" | "latitude" | "longitude" | "googleMapsUrl" | "contactName" | "contactPhone" | "contactEmail" | "expectedDailyCapacity" | "plannedOpeningDate", props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <input value={draft[key]} onChange={(event) => patch({ [key]: event.target.value })} className={textInputClass()} data-testid={`station-${key}`} {...props} />;
  const setSetup = (setup: StationSetupInput) => patch({ setup });
  const needsOptions = draft.step >= 2 && draft.step <= 4;
  const summary: Array<[string, string]> = [
    ["Trạm", `${draft.locationName} (${draft.locationCode})`], ["Địa chỉ", draft.address], ["Đối tác", partner?.partnerName ?? ""],
    ["Loại xe", draft.setup.vehicleTypeCodes.map((code) => options.data?.vehicleTypes.find((item) => item.code === code)?.name ?? code).join(", ")], ["Mô hình vận hành", operatingModelName(draft.setup.operatingModel)],
    ["Mô hình rửa", draft.setup.units.map((unit) => `${options.data?.models.find((item) => item.code === unit.modelCode)?.name ?? unit.modelCode} × ${unit.quantity}`).join(", ")],
  ];

  return <Module>
    <PageHeading eyebrow="Phát triển trạm" title="Thêm trạm" description="Hệ thống tự tạo khoang, làn, máy và danh sách thiết bị cần lắp theo mô hình rửa đã chọn." action={<Link href="/locations" className="text-xs font-semibold text-[#477b77] hover:underline">Về danh sách trạm</Link>} />
    <ol className="mb-4 flex gap-1.5 overflow-x-auto pb-1" aria-label="Các bước tạo trạm">{steps.map((label, index) => <li key={label} className="shrink-0">
      <button type="button" onClick={() => moveTo(index)} aria-current={index === draft.step ? "step" : undefined} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${index === draft.step ? "border-[#77a99a] bg-[#edf7f1] text-[#245a4c]" : "border-[#e4ebe7] bg-white text-[#627b75] hover:bg-[#f7fbf8]"}`}>
        {index < draft.step ? <Check className="h-3.5 w-3.5 text-[#347a62]" /> : <span className="tabular-nums">{index + 1}</span>}{label}</button></li>)}</ol>
    <Panel className="p-4 sm:p-5">
      <h2 className="mb-4 text-base font-semibold text-[#2c4547]">{steps[draft.step]}</h2>
      {draft.step === 0 && <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Tên trạm">{field("locationName", { maxLength: 200, autoFocus: true, onChange: (event) => patch({ locationName: event.target.value, ...(!draft.locationCode || draft.locationCode === suggestCode(draft.locationName) ? { locationCode: suggestCode(event.target.value) } : {}) }) })}</FormField>
        <FormField label="Mã trạm" hint="Đứng đầu mã của mọi khoang và thiết bị, ví dụ HCM001."><input value={draft.locationCode} maxLength={30} onChange={(event) => patch({ locationCode: event.target.value.toUpperCase() })} className={`${textInputClass()} font-mono`} data-testid="station-locationCode" /></FormField>
        <FormField label="Tỉnh hoặc thành phố"><select value={draft.provinceId} onChange={(event) => patch({ provinceId: event.target.value, districtId: "", wardId: "" })} className={textInputClass()} data-testid="station-province"><option value="">Chọn tỉnh, thành phố</option>{(provinces.data ?? []).filter((item) => item.status === "active").map((item) => <option key={item.id} value={item.id}>{item.provinceName}</option>)}</select></FormField>
        <FormField label="Quận, huyện" hint="Không bắt buộc."><select value={draft.districtId} disabled={!draft.provinceId} onChange={(event) => patch({ districtId: event.target.value, wardId: "" })} className={textInputClass()}><option value="">Chưa chọn</option>{(districts.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.districtName}</option>)}</select></FormField>
        <FormField label="Địa chỉ chi tiết">{field("address", { maxLength: 500, placeholder: "Số nhà, đường, phường xã" })}</FormField>
        <FormField label="Phường, xã" hint="Không bắt buộc."><select value={draft.wardId} disabled={!draft.districtId} onChange={(event) => patch({ wardId: event.target.value })} className={textInputClass()}><option value="">Chưa chọn</option>{(wards.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.wardName}</option>)}</select></FormField>
        <FormField label="Vĩ độ">{field("latitude", { inputMode: "decimal", placeholder: "10.7769" })}</FormField>
        <FormField label="Kinh độ">{field("longitude", { inputMode: "decimal", placeholder: "106.7009" })}</FormField>
        <FormField label="Liên kết Google Maps" hint="Để trống thì hệ thống tạo từ tọa độ hoặc địa chỉ.">{field("googleMapsUrl", { type: "url", maxLength: 2000 })}</FormField>
        <FormField label="Người liên hệ">{field("contactName", { maxLength: 200 })}</FormField>
        <FormField label="Điện thoại liên hệ">{field("contactPhone", { type: "tel", maxLength: 40 })}</FormField>
        <FormField label="Email liên hệ" hint="Không bắt buộc.">{field("contactEmail", { type: "email", maxLength: 320 })}</FormField>
        <FormField label="Mặt bằng"><select value={draft.propertyOwnership} onChange={(event) => patch({ propertyOwnership: event.target.value as Draft["propertyOwnership"] })} className={textInputClass()}><option value="owned">Sở hữu</option><option value="leased">Thuê</option><option value="subleased">Thuê lại</option><option value="other">Khác</option></select></FormField>
        <FormField label="Số xe dự kiến mỗi ngày">{field("expectedDailyCapacity", { type: "number", min: 1, max: 100000 })}</FormField>
        <FormField label="Ngày dự kiến mở" hint="Không bắt buộc.">{field("plannedOpeningDate", { type: "date" })}</FormField>
      </div>}
      {draft.step === 1 && (partners.isLoading || partners.isError ? <QueryState loading={partners.isLoading} error={partners.error} onRetry={() => void partners.refetch()} /> : <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Đối tác" hint="Chỉ hiện đối tác đang hoạt động và đã được duyệt."><select value={draft.partnerId} onChange={(event) => patch({ partnerId: event.target.value, brandId: "" })} className={textInputClass()} data-testid="station-partner"><option value="">Chọn đối tác</option>{eligible.map((item) => <option key={item.id} value={item.id}>{item.partnerName} ({item.partnerCode})</option>)}</select></FormField>
        <FormField label="Thương hiệu" hint="Không bắt buộc."><select value={draft.brandId} disabled={!partner} onChange={(event) => patch({ brandId: event.target.value })} className={textInputClass()}><option value="">Chưa gắn</option>{(brands.data ?? []).filter((item) => item.status === "active").map((item) => <option key={item.id} value={item.id}>{item.brandName}</option>)}</select></FormField>
        {partner && <p className="text-xs leading-5 text-[#607674] sm:col-span-2">Mô hình kinh doanh theo đối tác: <b>{partner.partnerTypeCode === "COMPANY_OWNED" ? "Tự sở hữu" : partner.partnerTypeCode === "FRANCHISE" ? "Nhượng quyền" : partner.partnerTypeCode === "MANAGED_OPERATOR" ? "Đối tác vận hành" : "chưa phân loại"}</b>. Trạm chỉ dùng được mô hình rửa và dịch vụ đối tác đã được cấp quyền.</p>}
      </div>)}
      {needsOptions && (options.isLoading || options.isError ? <QueryState loading={options.isLoading} error={options.error} onRetry={() => void options.refetch()} />
        : draft.step === 2 ? <VehicleStep setup={draft.setup} options={options.data} onChange={setSetup} />
        : draft.step === 3 ? <OperatingModelStep setup={draft.setup} options={options.data} onChange={setSetup} />
        : <ModelStep setup={draft.setup} options={options.data} onChange={setSetup} />)}
      {draft.step === 5 && <div className="space-y-4"><PlanProblems problems={plan?.problems ?? []} /><PlanPreview plan={plan} error={planError} /></div>}
      {draft.step === 6 && <div className="space-y-4"><QuantityStep setup={draft.setup} options={options.data} adjustable={plan?.adjustable ?? []} onChange={setSetup} /><PlanProblems problems={plan?.problems ?? []} /><PlanPreview plan={plan} error={planError} /></div>}
      {draft.step === 7 && <div className="space-y-4">
        <dl className="grid gap-x-6 gap-y-3 text-xs sm:grid-cols-2">{summary.map(([label, value]) => <div key={label}><dt className="text-[#71827f]">{label}</dt><dd className="mt-0.5 font-semibold text-[#2e4648]">{value || "Chưa có"}</dd></div>)}</dl>
        <PlanPreview plan={plan} error={planError} />
        <p className="text-xs leading-5 text-[#607674]">Trạm được tạo ở trạng thái Đang lắp đặt và chưa bán hàng. Giờ mở cửa, dịch vụ, giá và nhân sự khai báo sau tại Cài đặt trạm.</p>
      </div>}
      {notice.message && <div className="mt-4"><Feedback message={notice.message} error={notice.error} /></div>}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#edf1ef] pt-4">
        <ActionButton kind="secondary" disabled={draft.step === 0 || saving} onClick={() => moveTo(draft.step - 1)}><ChevronLeft className="h-4 w-4" />Quay lại</ActionButton>
        <div className="flex flex-wrap gap-2">
          {draft.step >= 2 && draft.step < 7 && <ActionButton kind="quiet" disabled={saving} onClick={saveDraft} testId="button-save-station-draft">Lưu nháp, cấu hình sau</ActionButton>}
          {draft.step < 7 ? <ActionButton onClick={() => moveTo(draft.step + 1)} disabled={draft.step >= 5 && (!plan || planning)} testId="button-wizard-next">Tiếp tục<ChevronRight className="h-4 w-4" /></ActionButton>
            : <ActionButton onClick={create} disabled={saving || planning || !plan || plan.problems.length > 0} testId="button-create-station"><SubmitLabel pending={saving}>Tạo trạm</SubmitLabel></ActionButton>}
        </div>
      </div>
    </Panel>
  </Module>;
}
