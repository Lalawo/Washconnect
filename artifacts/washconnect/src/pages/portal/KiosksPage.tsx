import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  getGetKioskQueryKey, getListKiosksQueryKey, useGetKiosk, useListKiosks, useUpdateKioskSettings, type KioskProfile, type KioskSettingsInputDisabledMethodsItem, type KioskSummary,
} from "@workspace/api-client-react";
import { ActionButton, errorText, Feedback, FormField, formatTime, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";
import { moneyText } from "./StationServicesPage";

const CLASSES: Record<string, string> = { motorcycle: "Xe máy", car: "Ô tô", commercial: "Xe tải, xe khác" };
const METHODS: Record<string, string> = { vietqr: "Chuyển khoản VietQR", momo: "Ví MoMo", zalopay: "Ví ZaloPay", vnpay: "VNPay", cash: "Tiền mặt" };
const STATUS: Record<string, string> = { online: "Đang kết nối", offline: "Mất kết nối", error: "Đang báo lỗi", maintenance: "Bảo trì" };
const CLOSED: Record<string, string> = {
  NO_LOCATION: "Kiosk chưa gắn với trạm.", NO_BAY: "Kiosk chưa gắn với khoang.", NO_SHARED_BAY: "Trạm chưa có khoang nhận xe từ hàng chờ chung.", BAY_NOT_ACTIVE: "Khoang chưa hoạt động.", SALES_PAUSED: "Đang tạm ngưng bán.",
  PAYMENT_NOT_CONFIGURED: "Chưa có cách thanh toán nào dùng được.", NO_PACKAGES: "Chưa có dịch vụ nào bán được tại kiosk.", SITE_NOT_OPERATING: "Trạm chưa được duyệt mở hoặc bản duyệt đã hết hiệu lực.",
};

function KioskTag({ kiosk }: { kiosk: KioskSummary }) {
  const good = kiosk.status === "online" && !kiosk.salesPaused;
  return <StatusTag value={good ? "active" : kiosk.status === "error" || kiosk.status === "offline" ? "rejected" : "pending"} label={kiosk.salesPaused && kiosk.status === "online" ? "Tạm ngưng bán" : STATUS[kiosk.status] ?? kiosk.status} />;
}
const place = (kiosk: KioskSummary) => kiosk.mode === "shared" ? `Hàng chờ chung${kiosk.laneCode ? `, làn ${kiosk.laneCode}` : ""}` : kiosk.bayName ?? "Chưa gắn khoang";

function Detail({ deviceId }: { deviceId: number }) {
  const query = useGetKiosk(deviceId, { query: { queryKey: getGetKioskQueryKey(deviceId), refetchInterval: 15000 } });
  const view = query.data;
  if (!view) return <Panel><QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} /></Panel>;
  const { kiosk } = view, typeName = new Map(view.vehicleTypes.map((item) => [item.code, item.name])), station = kiosk.locationId ? `?locationId=${kiosk.locationId}` : "";
  const facts: Array<[string, string]> = [["Trạm", kiosk.locationName], ["Đối tác", kiosk.partnerName ?? "Nền tảng"], ["Vị trí bán", place(kiosk)], ["Cách rửa", view.washModel === "SELF_WASH" ? "Khách tự rửa" : "Máy rửa tự động"],
    ["Nhóm xe", kiosk.vehicleClasses.map((item) => CLASSES[item]).join(", ")], ["Phiên bản phần mềm", kiosk.softwareVersion || "Chưa báo về"], ["Kết nối lần cuối", kiosk.lastOnline ? formatTime(kiosk.lastOnline) : "Chưa kết nối"], ["Số sê-ri", kiosk.serialNumber ?? "Chưa ghi"]];
  return <div className="space-y-5" data-testid="kiosk-detail">
    {!view.saleEnabled && <p role="status" className="rounded-lg bg-[#fff9e9] px-3.5 py-3 text-xs text-[#876a1f]" data-testid="kiosk-closed">Kiosk đang không bán. {CLOSED[view.saleDisabledReason ?? ""] ?? view.saleDisabledReason}</p>}
    <Panel className="p-4 sm:p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-[#20383a]">{kiosk.name}</h2><KioskTag kiosk={kiosk} /></div>
      <dl className="grid gap-x-6 gap-y-3 text-xs sm:grid-cols-2 xl:grid-cols-4">{facts.map(([term, value]) => <div key={term}><dt className="text-[#687d81]">{term}</dt><dd className="mt-0.5 font-medium text-[#20383a]">{value}</dd></div>)}</dl>
      <div className="mt-4 flex flex-wrap gap-4 text-xs font-semibold text-[#2f7567]"><Link href={`/operations/w-station${station}`}>Khoang, làn và hàng chờ</Link><Link href={`/devices?deviceId=${kiosk.deviceId}`}>Khóa kết nối và lệnh từ xa</Link><Link href={`/station-services${station}`}>Dịch vụ tại trạm</Link></div>
    </Panel>
    <div className="grid gap-5 lg:grid-cols-2">
      <SettingsForm key={deviceId} view={view} />
      <Panel className="p-4 sm:p-5"><h2 className="mb-1 font-semibold text-[#20383a]">Nhận diện 24 giờ qua</h2>
        <dl className="mt-3 space-y-2 text-xs"><div className="flex justify-between gap-4"><dt className="text-[#687d81]">Biển số đã đọc</dt><dd className="font-medium tabular-nums">{view.recognition.plateReads}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-[#687d81]">Biển số cần khách xác nhận</dt><dd className="font-medium tabular-nums">{view.recognition.plateUnsure}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-[#687d81]">Loại xe đã nhận diện</dt><dd className="font-medium tabular-nums">{view.recognition.classifications}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-[#687d81]">Loại xe phải có người xác nhận</dt><dd className="font-medium tabular-nums">{view.recognition.classificationsUnsure}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-[#687d81]">Lần đọc gần nhất</dt><dd className="font-medium">{view.recognition.lastReadAt ? formatTime(view.recognition.lastReadAt) : "Chưa có"}</dd></div></dl>
        <Link href={`/vehicle-reads${station}`} className="mt-4 inline-block text-xs font-semibold text-[#2f7567]">Xem kết quả nhận diện loại xe</Link></Panel>
    </div>
    <Panel className="overflow-hidden"><h2 className="px-5 pt-4 font-semibold text-[#20383a]">Dịch vụ hiện trên kiosk</h2>
      {view.services.length ? <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead><tr><th className="px-5 py-3">Dịch vụ</th><th>Nhóm xe</th><th>Giá theo loại xe</th></tr></thead>
        <tbody>{view.services.map((item) => <tr key={`${item.code}-${item.vehicleClass}`}><td className="px-5 py-3 font-semibold">{item.name}</td><td>{CLASSES[item.vehicleClass]}</td><td className="py-2 tabular-nums">{item.vehiclePrices.length ? item.vehiclePrices.map((row) => <span key={row.vehicleTypeCode} className="mr-4 inline-block">{typeName.get(row.vehicleTypeCode) ?? row.vehicleTypeCode}: <b>{moneyText(row.price)}</b></span>) : <b>{moneyText(item.price)}</b>}</td></tr>)}</tbody></table></div>
        : <p className="px-5 py-4 text-xs text-[#687d81]">Chưa có dịch vụ nào bán được tại kiosk này.</p>}</Panel>
    <Panel className="p-4 sm:p-5"><h2 className="font-semibold text-[#20383a]">Hoạt động gần đây</h2>
      {view.activity.length ? <ul className="mt-2 divide-y divide-[#e8efec] text-xs">{view.activity.map((item) => <li key={item.id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-2"><span className={item.severity === "error" ? "font-medium text-[#a33b2e]" : item.severity === "warning" ? "font-medium text-[#876a1f]" : "text-[#385052]"}>{item.message}</span><span className="text-[#687d81]">{formatTime(item.createdAt)}</span></li>)}</ul> : <p className="mt-2 text-xs text-[#687d81]">Chưa có hoạt động nào.</p>}</Panel>
  </div>;
}

function SettingsForm({ view }: { view: KioskProfile }) {
  const client = useQueryClient(), save = useUpdateKioskSettings(), { notice, setNotice } = useNotice();
  const [form, setForm] = useState({ ...view.screen, idleSeconds: String(view.screen.idleSeconds), disabled: view.paymentMethods.filter((item) => !item.enabled).map((item) => item.method) as KioskSettingsInputDisabledMethodsItem[] });
  const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const idleSeconds = Number(form.idleSeconds);
    if (!Number.isInteger(idleSeconds) || idleSeconds < 30 || idleSeconds > 300) { setNotice({ message: "Thời gian chờ phải từ 30 đến 300 giây.", error: true }); return; }
    save.mutate({ deviceId: view.kiosk.deviceId, data: { screen: { welcome: form.welcome, notice: form.notice, idleSeconds }, disabledMethods: form.disabled } },
      { onSuccess: (next) => { client.setQueryData(getGetKioskQueryKey(view.kiosk.deviceId), next); setNotice({ message: "Đã lưu. Kiosk nhận thay đổi trong khoảng một phút, lượt đang mua không bị ảnh hưởng." }); }, onError: (error) => setNotice({ message: errorText(error), error: true }) });
  };
  return <Panel className="p-4 sm:p-5"><h2 className="mb-4 font-semibold text-[#20383a]">Màn hình và thanh toán</h2><form noValidate onSubmit={submit}><fieldset disabled={!view.canEdit} className="space-y-4">
    <FormField label="Lời chào" hint="Để trống để dùng lời chào chung."><input value={form.welcome} maxLength={80} placeholder="Mời quý khách chạy xe vào" onChange={(event) => patch({ welcome: event.target.value })} className={textInputClass()} data-testid="kiosk-welcome" /></FormField>
    <FormField label="Thông báo cho khách" hint="Hiện ở màn hình chào, ví dụ giờ đóng cửa."><input value={form.notice} maxLength={160} onChange={(event) => patch({ notice: event.target.value })} className={textInputClass()} data-testid="kiosk-notice" /></FormField>
    <FormField label="Về màn hình chào sau (giây)"><input type="number" min={30} max={300} value={form.idleSeconds} onChange={(event) => patch({ idleSeconds: event.target.value })} className={textInputClass()} /></FormField>
    <div role="group" aria-label="Cách thanh toán"><p className="mb-2 text-xs font-semibold text-[#385052]">Cách thanh toán tại kiosk này</p><div className="space-y-1">{view.paymentMethods.map((item) => <label key={item.method} className="flex min-h-8 items-center gap-2 text-xs text-[#385052]"><input type="checkbox" checked={!form.disabled.includes(item.method)} onChange={(event) => patch({ disabled: event.target.checked ? form.disabled.filter((method) => method !== item.method) : [...form.disabled, item.method] })} />{METHODS[item.method]}{!item.ready && <span className="text-[#876a1f]">chưa cấu hình</span>}</label>)}</div></div>
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    {view.canEdit && <ActionButton type="submit" disabled={save.isPending} testId="button-save-kiosk"><SubmitLabel pending={save.isPending}>Lưu</SubmitLabel></ActionButton>}
  </fieldset></form></Panel>;
}

export function KiosksPage() {
  const list = useListKiosks({ query: { queryKey: getListKiosksQueryKey(), refetchInterval: 30000 } });
  const [picked, setPicked] = useState(() => Number(new URLSearchParams(window.location.search).get("deviceId")) || 0), [search, setSearch] = useState(""), [only, setOnly] = useState("");
  const open = (id: number) => { setPicked(id); window.history.replaceState(null, "", id ? `?deviceId=${id}` : window.location.pathname); };
  const all = list.data ?? [], term = search.trim().toLowerCase();
  const rows = all.filter((item) => (!term || [item.name, item.locationName, item.partnerName, item.serialNumber].some((value) => value?.toLowerCase().includes(term)))
    && (!only || (only === "selling" ? item.status === "online" && !item.salesPaused : item.status !== "online" || item.salesPaused)));
  return <Module>
    <PageHeading eyebrow="Kiosk và nhận diện" title={picked ? "Hồ sơ kiosk" : "Kiosk"} description={picked ? "Nơi bán, dịch vụ, màn hình, cách thanh toán và tình trạng của một kiosk." : "Mọi kiosk trong phạm vi của bạn, nơi đặt, tình trạng kết nối và phiên bản phần mềm."} action={picked ? <ActionButton kind="secondary" onClick={() => open(0)}>Về danh sách</ActionButton> : undefined} />
    {picked ? <Detail deviceId={picked} /> : <>
      <div className="mb-4 flex flex-wrap gap-2"><input aria-label="Tìm kiosk" placeholder="Tìm theo kiosk, trạm hoặc đối tác" value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} max-w-[320px]`} /><select aria-label="Lọc tình trạng" value={only} onChange={(event) => setOnly(event.target.value)} className={`${textInputClass()} max-w-[220px]`}><option value="">Mọi tình trạng</option><option value="selling">Đang kết nối và bán</option><option value="attention">Cần xem lại</option></select></div>
      <Panel className="overflow-hidden">{list.isLoading || list.isError || !rows.length ? <QueryState loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} empty emptyTitle={all.length ? "Không có kiosk nào khớp bộ lọc" : "Chưa có kiosk nào. Kiosk được tạo khi lắp đặt tài nguyên của trạm."} />
        : <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-left text-xs"><thead><tr><th className="px-5 py-3">Kiosk</th><th>Trạm</th><th>Vị trí bán</th><th>Nhóm xe</th><th>Phiên bản</th><th>Kết nối lần cuối</th><th>Tình trạng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>{rows.map((item) => <tr key={item.deviceId} data-testid={`kiosk-row-${item.deviceId}`}><td className="px-5 py-3 font-semibold">{item.name}</td><td>{item.locationName}{item.partnerName && <span className="block text-[#687d81]">{item.partnerName}</span>}</td><td>{place(item)}</td><td>{item.vehicleClasses.map((code) => CLASSES[code]).join(", ")}</td><td>{item.softwareVersion || "Chưa báo về"}</td><td>{item.lastOnline ? formatTime(item.lastOnline) : "Chưa kết nối"}</td><td><KioskTag kiosk={item} /></td><td className="text-right"><ActionButton kind="quiet" onClick={() => open(item.deviceId)} testId={`open-kiosk-${item.deviceId}`}>Mở</ActionButton></td></tr>)}</tbody></table></div>}</Panel></>}
  </Module>;
}
