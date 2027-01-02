import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import {
  getListMasterCatalogItemsQueryKey, getListPartnersQueryKey, getListPricePoliciesQueryKey, getListStandardServiceCatalogItemsQueryKey,
  useListMasterCatalogItems, useListPartners, useListPricePolicies, useListStandardServiceCatalogItems, useRetirePricePolicy, useSavePricePolicy, type PricePolicy,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, formatDate, isSuperAdmin, Module, PageHeading, Panel, QueryState, SubmitLabel, textInputClass, useNotice, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { moneyText } from "./StationServicesPage";

export const rangeLabel = (policy: Pick<PricePolicy, "minPrice" | "maxPrice">) => policy.maxPrice === null ? `Từ ${moneyText(policy.minPrice)}` : `${moneyText(policy.minPrice)} đến ${moneyText(policy.maxPrice)}`;

function PolicyForm({ policy, onClose, onDone }: { policy: PricePolicy | null; onClose: () => void; onDone: (message: string) => void }) {
  const { auth } = usePortalAuth();
  const admin = isSuperAdmin(auth);
  const services = useListStandardServiceCatalogItems({ query: { queryKey: getListStandardServiceCatalogItemsQueryKey() } });
  const vehicles = useListMasterCatalogItems("vehicle-types", { query: { queryKey: getListMasterCatalogItemsQueryKey("vehicle-types") } });
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const save = useSavePricePolicy();
  const { notice, setNotice } = useNotice();
  const [form, setForm] = useState({ catalogItemId: policy?.catalogItemId ?? "", vehicleTypeCode: policy?.vehicleTypeCode ?? "", partnerId: policy?.partnerId ?? "", minPrice: policy ? String(policy.minPrice) : "", maxPrice: policy?.maxPrice == null ? "" : String(policy.maxPrice), reason: "" });
  const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.catalogItemId || form.minPrice === "" || (!admin && !form.partnerId) || form.reason.trim().length < 3) { setNotice({ message: "Chọn dịch vụ, phạm vi, giá thấp nhất và nhập lý do.", error: true }); return; }
    save.mutate({ data: { catalogItemId: form.catalogItemId, vehicleTypeCode: form.vehicleTypeCode || null, partnerId: form.partnerId || null, minPrice: Number(form.minPrice), maxPrice: form.maxPrice === "" ? null : Number(form.maxPrice), reason: form.reason.trim() } },
      { onSuccess: () => onDone("Đã lưu khung giá. Giá đang bán không đổi, giá mới phải nằm trong khung."), onError: (error) => setNotice({ message: errorText(error), error: true }) });
  };
  return <Dialog title={policy ? "Đổi khung giá" : "Thêm khung giá"} onClose={onClose}><form noValidate onSubmit={submit} className="space-y-4">
    <FormField label="Dịch vụ"><select disabled={Boolean(policy)} value={form.catalogItemId} onChange={(event) => patch({ catalogItemId: event.target.value })} className={textInputClass()} data-testid="policy-service"><option value="">Chọn dịch vụ</option>{(services.data ?? []).filter((row) => row.itemType === "service").map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></FormField>
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Áp dụng cho"><select disabled={Boolean(policy)} value={form.partnerId} onChange={(event) => patch({ partnerId: event.target.value })} className={textInputClass()} data-testid="policy-scope">{admin ? <option value="">Toàn nền tảng</option> : <option value="">Chọn đối tác</option>}{(partners.data ?? []).map((row) => <option key={row.id} value={row.id}>Các trạm của {row.partnerName}</option>)}</select></FormField>
      <FormField label="Loại xe"><select disabled={Boolean(policy)} value={form.vehicleTypeCode} onChange={(event) => patch({ vehicleTypeCode: event.target.value })} className={textInputClass()}><option value="">Mọi loại xe</option>{(vehicles.data ?? []).filter((row) => row.status === "active").map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}</select></FormField>
      <FormField label="Giá thấp nhất"><input type="number" min={0} step={1000} value={form.minPrice} onChange={(event) => patch({ minPrice: event.target.value })} className={textInputClass()} data-testid="policy-min" /></FormField>
      <FormField label="Giá cao nhất" hint="Để trống nếu không giới hạn."><input type="number" min={0} step={1000} value={form.maxPrice} onChange={(event) => patch({ maxPrice: event.target.value })} className={textInputClass()} data-testid="policy-max" /></FormField>
    </div>
    <FormField label="Lý do"><input value={form.reason} maxLength={500} onChange={(event) => patch({ reason: event.target.value })} className={textInputClass()} data-testid="policy-reason" /></FormField>
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={save.isPending} testId="button-save-policy"><SubmitLabel pending={save.isPending}>Lưu</SubmitLabel></ActionButton></div>
  </form></Dialog>;
}

function RetireForm({ policy, onClose, onDone }: { policy: PricePolicy; onClose: () => void; onDone: (message: string) => void }) {
  const retire = useRetirePricePolicy();
  const [reason, setReason] = useState("");
  const { notice, setNotice } = useNotice();
  return <Dialog title="Bỏ khung giá" onClose={onClose}><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); retire.mutate({ id: policy.id, data: { reason: reason.trim() } }, { onSuccess: () => onDone("Đã bỏ khung giá."), onError: (error) => setNotice({ message: errorText(error), error: true }) }); }}>
    <p className="text-sm text-[#385052]">{policy.itemName}, {rangeLabel(policy).toLowerCase()}. Khung cũ vẫn nằm trong lịch sử.</p>
    <FormField label="Lý do"><input autoFocus value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} className={textInputClass()} /></FormField>
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={retire.isPending || reason.trim().length < 3}>Bỏ khung giá</ActionButton></div>
  </form></Dialog>;
}

export function PricePoliciesPage() {
  const client = useQueryClient();
  const list = useListPricePolicies({ query: { queryKey: getListPricePoliciesQueryKey() } });
  const { notice, setNotice } = useNotice();
  const [editing, setEditing] = useState<PricePolicy | "new" | null>(null), [retiring, setRetiring] = useState<PricePolicy | null>(null), [history, setHistory] = useState(false);
  const done = (message: string) => { void client.invalidateQueries({ queryKey: getListPricePoliciesQueryKey() }); setEditing(null); setRetiring(null); setNotice({ message }); };
  const rows = (list.data ?? []).filter((row) => history || row.status === "active");
  return <Module>
    <PageHeading eyebrow="Dịch vụ và giá" title="Khung giá" description="Nền tảng đặt giá thấp nhất và cao nhất cho từng dịch vụ. Đối tác có thể thu hẹp khung cho các trạm của mình." action={<ActionButton onClick={() => setEditing("new")} testId="button-new-policy"><Plus className="h-4 w-4" />Thêm khung giá</ActionButton>} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    <label className="mb-3 flex items-center gap-1.5 text-xs text-[#607674]"><input type="checkbox" checked={history} onChange={(event) => setHistory(event.target.checked)} />Hiện khung đã thay hoặc đã bỏ</label>
    <Panel className="overflow-hidden">{list.isLoading || list.isError || !rows.length ? <QueryState loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} empty emptyTitle="Chưa có khung giá, mọi mức giá đều được đề xuất" />
      : <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left text-xs"><thead><tr><th className="px-5 py-3">Dịch vụ</th><th>Áp dụng cho</th><th>Loại xe</th><th>Khung giá</th><th>Lý do</th><th>Từ ngày</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id} className={row.status === "retired" ? "text-[#9aaba6]" : ""}><td className="px-5 py-3 font-semibold">{row.itemName}</td><td>{row.partnerName ? `Các trạm của ${row.partnerName}` : "Toàn nền tảng"}</td><td>{row.vehicleTypeName ?? "Mọi loại xe"}</td><td className="tabular-nums">{rangeLabel(row)}</td><td>{row.reason}</td><td>{formatDate(row.createdAt)}{row.retiredAt && ` đến ${formatDate(row.retiredAt)}`}</td>
          <td className="whitespace-nowrap text-right">{row.canEdit && <><ActionButton kind="quiet" onClick={() => setEditing(row)}>Đổi</ActionButton><ActionButton kind="quiet" onClick={() => setRetiring(row)}>Bỏ</ActionButton></>}</td></tr>)}</tbody></table></div>}</Panel>
    {editing && <PolicyForm policy={editing === "new" ? null : editing} onClose={() => setEditing(null)} onDone={done} />}
    {retiring && <RetireForm policy={retiring} onClose={() => setRetiring(null)} onDone={done} />}
  </Module>;
}
