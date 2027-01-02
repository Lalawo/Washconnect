import { useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import {
  getListLocationsQueryKey, getListMasterCatalogItemsQueryKey, getListPartnersQueryKey, getListPromotionsQueryKey, getListPromotionVouchersQueryKey, getListStandardServiceCatalogItemsQueryKey,
  useCreatePromotion, useCreatePromotionVouchers, useListLocations, useListMasterCatalogItems, useListPartners, useListPromotions, useListPromotionVouchers, useListStandardServiceCatalogItems,
  useRevokePromotionVoucher, useSetPromotionStatus, useUpdatePromotion, type Promotion, type PromotionInput, type PromotionStatusInputStatus,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, formatTime, isSuperAdmin, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { moneyText } from "./StationServicesPage";

const STATUS: Record<Promotion["status"], [string, string]> = { draft: ["pending", "Bản nháp"], active: ["active", "Đang bật"], paused: ["warning", "Tạm dừng"], ended: ["closed", "Đã kết thúc"] };
const VN = 7 * 3600_000;
/** Form times are Vietnam time whatever clock the computer uses. */
const toField = (value: string | null) => value ? new Date(new Date(value).getTime() + VN).toISOString().slice(0, 16) : "";
const fromField = (value: string) => value ? `${value}:00+07:00` : null;
const numberOrNull = (value: string) => value === "" ? null : Number(value);
const discountText = (row: Promotion) => row.discountType === "percent" ? `${row.discountValue}%${row.maxDiscount ? `, tối đa ${moneyText(row.maxDiscount)}` : ""}` : moneyText(row.discountValue);

function Choices({ title, all, options, value, onChange }: { title: string; all: string; options: Array<[string, string]>; value: string[]; onChange: (value: string[]) => void }) {
  return <fieldset className="rounded-lg border border-[#dce7e3] p-3"><legend className="px-1 text-xs font-semibold text-[#385052]">{title}</legend>
    <p className="mb-2 text-xs text-[#617773]">{value.length ? `Đã chọn ${value.length}` : all}</p>
    <div className="grid max-h-40 gap-1 overflow-y-auto sm:grid-cols-2">{options.map(([key, name]) => <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.includes(key)} onChange={(event) => onChange(event.target.checked ? [...value, key] : value.filter((item) => item !== key))} />{name}</label>)}</div></fieldset>;
}

function PromotionForm({ row, onClose, onDone }: { row: Promotion | null; onClose: () => void; onDone: (message: string) => void }) {
  const { auth } = usePortalAuth(), admin = isSuperAdmin(auth), create = useCreatePromotion(), update = useUpdatePromotion(), { notice, setNotice } = useNotice();
  const services = useListStandardServiceCatalogItems({ query: { queryKey: getListStandardServiceCatalogItemsQueryKey() } });
  const vehicles = useListMasterCatalogItems("vehicle-types", { query: { queryKey: getListMasterCatalogItemsQueryKey("vehicle-types") } });
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey() } }), locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });
  const [form, setForm] = useState({
    code: row?.code ?? "", name: row?.name ?? "", description: row?.description ?? "", partnerId: row?.partnerId ?? "", discountType: row?.discountType ?? "percent", discountValue: row ? String(row.discountValue) : "", maxDiscount: row?.maxDiscount == null ? "" : String(row.maxDiscount),
    minOrderAmount: String(row?.minOrderAmount ?? 0), serviceCodes: row?.serviceCodes ?? [], vehicleTypeCodes: row?.vehicleTypeCodes ?? [], locationIds: row?.locationIds ?? [], salesChannels: (row?.salesChannels ?? ["counter", "kiosk"]) as string[],
    requiresVoucher: row?.requiresVoucher ?? true, startsAt: toField(row?.startsAt ?? new Date().toISOString()), endsAt: toField(row?.endsAt ?? null), usageLimit: row?.usageLimit == null ? "" : String(row.usageLimit), perVehicleLimit: row?.perVehicleLimit == null ? "" : String(row.perVehicleLimit),
  });
  const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values })), pending = create.isPending || update.isPending;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.code.trim() || form.name.trim().length < 2 || !(Number(form.discountValue) > 0) || !form.startsAt || !form.salesChannels.length || (!admin && !form.partnerId)) { setNotice({ message: "Nhập mã, tên, mức giảm, ngày bắt đầu, kênh bán và phạm vi áp dụng.", error: true }); return; }
    const data = { ...form, code: form.code.trim(), name: form.name.trim(), partnerId: form.partnerId || null, discountValue: Number(form.discountValue), maxDiscount: form.discountType === "percent" ? numberOrNull(form.maxDiscount) : null, minOrderAmount: Number(form.minOrderAmount || 0), startsAt: fromField(form.startsAt)!, endsAt: fromField(form.endsAt), usageLimit: numberOrNull(form.usageLimit), perVehicleLimit: numberOrNull(form.perVehicleLimit) } as PromotionInput;
    const options = { onSuccess: () => onDone(row ? "Đã lưu khuyến mãi." : admin ? "Đã tạo bản nháp. Bấm Bật khi sẵn sàng áp dụng." : "Đã tạo bản nháp. Nền tảng sẽ duyệt và bật."), onError: (error: unknown) => setNotice({ message: errorText(error), error: true }) };
    if (row) update.mutate({ promotionId: row.id, data }, options); else create.mutate({ data }, options);
  };
  const input = (key: "code" | "name" | "description" | "discountValue" | "maxDiscount" | "minOrderAmount" | "startsAt" | "endsAt" | "usageLimit" | "perVehicleLimit", label: string, type = "text", hint?: string): ReactNode =>
    <FormField label={label} hint={hint}><input type={type} min={type === "number" ? 0 : undefined} value={form[key]} onChange={(event) => patch({ [key]: key === "code" ? event.target.value.toUpperCase() : event.target.value })} className={textInputClass()} data-testid={`promotion-${key}`} /></FormField>;
  return <Dialog title={row ? `Sửa ${row.name}` : "Tạo khuyến mãi"} onClose={onClose}><form noValidate onSubmit={submit} className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2">
      {input("name", "Tên khách nhìn thấy")}{input("code", "Mã chương trình", "text", "Chữ không dấu, số, gạch nối.")}
      <FormField label="Áp dụng cho"><select value={form.partnerId} onChange={(event) => patch({ partnerId: event.target.value, locationIds: [] })} className={textInputClass()} data-testid="promotion-partner">{admin ? <option value="">Toàn nền tảng</option> : <option value="">Chọn đối tác</option>}{(partners.data ?? []).map((item) => <option key={item.id} value={item.id}>Các trạm của {item.partnerName}</option>)}</select></FormField>
      <FormField label="Kiểu giảm"><select value={form.discountType} onChange={(event) => patch({ discountType: event.target.value as Promotion["discountType"] })} className={textInputClass()}><option value="percent">Phần trăm</option><option value="fixed">Số tiền</option></select></FormField>
      {input("discountValue", form.discountType === "percent" ? "Mức giảm (%)" : "Số tiền giảm", "number")}
      {form.discountType === "percent" && input("maxDiscount", "Giảm tối đa", "number", "Để trống nếu không giới hạn.")}
      {input("minOrderAmount", "Đơn tối thiểu", "number")}
      {input("startsAt", "Bắt đầu, giờ Việt Nam", "datetime-local")}{input("endsAt", "Kết thúc, giờ Việt Nam", "datetime-local", "Để trống nếu không hẹn ngày.")}
      {input("usageLimit", "Tổng số lượt", "number", "Để trống nếu không giới hạn.")}{input("perVehicleLimit", "Số lượt mỗi biển số", "number", "Để trống nếu không giới hạn.")}
    </div>
    <FormField label="Cách nhận ưu đãi"><select value={form.requiresVoucher ? "yes" : "no"} onChange={(event) => patch({ requiresVoucher: event.target.value === "yes" })} className={textInputClass()} data-testid="promotion-voucher"><option value="yes">Khách nhập mã giảm giá</option><option value="no">Tự giảm khi đơn đủ điều kiện</option></select></FormField>
    <div className="flex gap-4 text-sm">{([["counter", "Bán tại quầy"], ["kiosk", "Bán tại kiosk"]] as const).map(([key, label]) => <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={form.salesChannels.includes(key)} onChange={(event) => patch({ salesChannels: event.target.checked ? [...form.salesChannels, key] : form.salesChannels.filter((item) => item !== key) })} />{label}</label>)}</div>
    <Choices title="Dịch vụ được giảm" all="Mọi dịch vụ" options={(services.data ?? []).map((item) => [item.code, item.name])} value={form.serviceCodes} onChange={(serviceCodes) => patch({ serviceCodes })} />
    <Choices title="Loại xe" all="Mọi loại xe" options={(vehicles.data ?? []).filter((item) => item.status === "active").map((item) => [item.code, item.name])} value={form.vehicleTypeCodes} onChange={(vehicleTypeCodes) => patch({ vehicleTypeCodes })} />
    <Choices title="Trạm" all="Mọi trạm trong phạm vi" options={(locations.data ?? []).filter((item) => !form.partnerId || item.partnerId === form.partnerId).map((item) => [item.id, item.locationName])} value={form.locationIds} onChange={(locationIds) => patch({ locationIds })} />
    {input("description", "Ghi chú nội bộ")}
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={pending} testId="button-save-promotion"><SubmitLabel pending={pending}>Lưu</SubmitLabel></ActionButton></div>
  </form></Dialog>;
}

function VouchersDialog({ row, onClose }: { row: Promotion; onClose: () => void }) {
  const client = useQueryClient(), key = getListPromotionVouchersQueryKey(row.id), list = useListPromotionVouchers(row.id, { query: { queryKey: key } }), create = useCreatePromotionVouchers(), revoke = useRevokePromotionVoucher(), { notice, setNotice } = useNotice();
  const [form, setForm] = useState({ code: "", count: "1", maxRedemptions: "1", expiresAt: "" }), [sure, setSure] = useState("");
  const refresh = () => { void client.invalidateQueries({ queryKey: key }); void client.invalidateQueries({ queryKey: getListPromotionsQueryKey() }); }, fail = (error: unknown) => setNotice({ message: errorText(error), error: true });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate({ promotionId: row.id, data: { code: form.code.trim() || null, count: form.code.trim() ? 1 : Number(form.count), maxRedemptions: numberOrNull(form.maxRedemptions), expiresAt: fromField(form.expiresAt) } }, { onSuccess: (made) => { setForm({ ...form, code: "" }); setNotice({ message: `Đã tạo ${made.length} mã.` }); refresh(); }, onError: fail });
  };
  const rows = list.data ?? [];
  const download = () => {
    const lines = ["Mã,Số lượt tối đa,Đã dùng,Hạn dùng,Tình trạng", ...rows.map((item) => [item.code, item.maxRedemptions ?? "Không giới hạn", item.uses, item.expiresAt ? toField(item.expiresAt).replace("T", " ") : "", item.status === "active" ? "Còn hiệu lực" : "Đã thu hồi"].join(","))];
    const url = URL.createObjectURL(new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv" })), link = document.createElement("a");
    link.href = url; link.download = `ma-giam-gia-${row.code}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));
  return <Dialog title={`Mã giảm giá của ${row.name}`} onClose={onClose}>
    {row.status !== "ended" && <form onSubmit={submit} className="mb-4 grid gap-3 sm:grid-cols-2">
      <FormField label="Mã tự đặt" hint="Để trống để hệ thống tạo mã ngẫu nhiên."><input value={form.code} maxLength={30} onChange={(event) => patch({ code: event.target.value.toUpperCase() })} className={textInputClass()} data-testid="voucher-code" /></FormField>
      <FormField label="Số mã cần tạo"><input type="number" min={1} max={500} disabled={Boolean(form.code.trim())} value={form.code.trim() ? "1" : form.count} onChange={(event) => patch({ count: event.target.value })} className={textInputClass()} data-testid="voucher-count" /></FormField>
      <FormField label="Số lượt mỗi mã" hint="Để trống nếu không giới hạn."><input type="number" min={1} value={form.maxRedemptions} onChange={(event) => patch({ maxRedemptions: event.target.value })} className={textInputClass()} /></FormField>
      <FormField label="Hạn dùng, giờ Việt Nam" hint="Để trống thì theo chương trình."><input type="datetime-local" value={form.expiresAt} onChange={(event) => patch({ expiresAt: event.target.value })} className={textInputClass()} /></FormField>
      <div className="flex gap-2 sm:col-span-2"><ActionButton type="submit" disabled={create.isPending} testId="button-create-vouchers"><SubmitLabel pending={create.isPending}>Tạo mã</SubmitLabel></ActionButton>{rows.length > 0 && <ActionButton kind="secondary" onClick={download}>Tải danh sách mã</ActionButton>}</div>
    </form>}
    {notice.message && <div className="mb-3"><Feedback message={notice.message} error={notice.error} /></div>}
    {list.isLoading || list.isError || !rows.length ? <QueryState loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} empty emptyTitle="Chưa có mã nào" />
      : <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th className="py-2">Mã</th><th>Đã dùng</th><th>Hạn dùng</th><th>Tình trạng</th><th><span className="sr-only">Thao tác</span></th></tr></thead><tbody>{rows.map((item) => <tr key={item.id}><td className="py-2 font-mono text-sm font-semibold">{item.code}</td><td className="tabular-nums">{item.uses} trên {item.maxRedemptions ?? "không giới hạn"}</td><td>{item.expiresAt ? formatTime(item.expiresAt) : "Theo chương trình"}</td><td><StatusTag value={item.status === "active" ? "active" : "closed"} label={item.status === "active" ? "Còn hiệu lực" : "Đã thu hồi"} /></td>
        <td className="text-right">{item.status === "active" && <ActionButton kind="quiet" disabled={revoke.isPending} onClick={() => { if (sure !== item.id) { setSure(item.id); return; } setSure(""); revoke.mutate({ voucherId: item.id }, { onSuccess: refresh, onError: fail }); }}>{sure === item.id ? "Bấm lần nữa để thu hồi" : "Thu hồi"}</ActionButton>}</td></tr>)}</tbody></table></div>}
  </Dialog>;
}

export function PromotionsPage() {
  const { auth } = usePortalAuth(), admin = isSuperAdmin(auth), client = useQueryClient(), list = useListPromotions({ query: { queryKey: getListPromotionsQueryKey() } }), change = useSetPromotionStatus(), { notice, setNotice } = useNotice();
  const [editing, setEditing] = useState<Promotion | "new" | null>(null), [vouchers, setVouchers] = useState<Promotion | null>(null), [sure, setSure] = useState(""), rows = list.data ?? [];
  const refresh = () => void client.invalidateQueries({ queryKey: getListPromotionsQueryKey() });
  const set = (row: Promotion, status: PromotionStatusInputStatus, message: string) => {
    // Ending cannot be taken back, so the first press only asks.
    if (status === "ended" && sure !== row.id) { setSure(row.id); return; }
    setSure("");
    change.mutate({ promotionId: row.id, data: { status } }, { onSuccess: () => { setNotice({ message }); refresh(); }, onError: (error) => setNotice({ message: errorText(error), error: true }) });
  };
  return <Module>
    <PageHeading eyebrow="Dịch vụ và giá" title="Khuyến mãi và mã giảm giá" description={admin ? "Giảm giá cho đơn tại kiosk và tại quầy. Đối tác soạn chương trình cho trạm của mình, nền tảng duyệt rồi bật." : "Soạn chương trình cho các trạm của bạn. Nền tảng duyệt rồi bật."} action={<ActionButton onClick={() => setEditing("new")} testId="button-new-promotion"><Plus className="h-4 w-4" />Tạo khuyến mãi</ActionButton>} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    <Panel className="overflow-hidden">{list.isLoading || list.isError || !rows.length ? <QueryState loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} empty emptyTitle="Chưa có khuyến mãi nào" />
      : <div className="overflow-x-auto"><table className="w-full min-w-[960px] text-left text-xs"><thead><tr><th className="px-5 py-3">Chương trình</th><th>Mức giảm</th><th>Áp dụng cho</th><th>Thời gian</th><th>Đã dùng</th><th>Tình trạng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>{rows.map((row) => { const managed = row.canEdit || row.canActivate || (row.partnerId !== null && !admin); return <tr key={row.id}><td className="px-5 py-3"><b>{row.name}</b><span className="block text-[#687d81]">{row.code}, {row.requiresVoucher ? "cần nhập mã" : "tự giảm"}</span></td><td>{discountText(row)}</td><td>{row.partnerName ? `Các trạm của ${row.partnerName}` : "Toàn nền tảng"}{row.locationIds.length > 0 && <span className="block text-[#687d81]">{row.locationIds.length} trạm được chọn</span>}</td><td>{formatTime(row.startsAt)}<span className="block text-[#687d81]">{row.endsAt ? `đến ${formatTime(row.endsAt)}` : "không hẹn ngày kết thúc"}</span></td><td className="tabular-nums">{row.uses}{row.usageLimit && ` trên ${row.usageLimit}`} lượt<span className="block text-[#687d81]">{moneyText(row.discountGiven)}</span></td><td><StatusTag value={STATUS[row.status][0]} label={STATUS[row.status][1]} /></td>
          <td className="whitespace-nowrap pr-3 text-right">{managed && <ActionButton kind="quiet" onClick={() => setVouchers(row)} testId={`vouchers-${row.code}`}>Mã ({row.voucherCount})</ActionButton>}{row.canEdit && <ActionButton kind="quiet" onClick={() => setEditing(row)}>Sửa</ActionButton>}{row.canActivate && ["draft", "paused"].includes(row.status) && <ActionButton kind="quiet" disabled={change.isPending} onClick={() => set(row, "active", `Đã bật ${row.name}.`)} testId={`activate-${row.code}`}>Bật</ActionButton>}{managed && row.status === "active" && <ActionButton kind="quiet" disabled={change.isPending} onClick={() => set(row, "paused", `Đã tạm dừng ${row.name}.`)}>Tạm dừng</ActionButton>}{managed && row.status !== "ended" && <ActionButton kind="quiet" disabled={change.isPending} onClick={() => set(row, "ended", `Đã kết thúc ${row.name}.`)}>{sure === row.id ? "Bấm lần nữa để kết thúc" : "Kết thúc"}</ActionButton>}</td></tr>; })}</tbody></table></div>}</Panel>
    {editing && <PromotionForm row={editing === "new" ? null : editing} onClose={() => setEditing(null)} onDone={(message) => { setEditing(null); setNotice({ message }); refresh(); }} />}
    {vouchers && <VouchersDialog row={vouchers} onClose={() => setVouchers(null)} />}
  </Module>;
}
