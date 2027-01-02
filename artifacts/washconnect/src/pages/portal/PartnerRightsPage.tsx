import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import { Pencil, Plus } from "lucide-react";
import {
  getListBusinessModelsQueryKey,
  getListLocationsQueryKey,
  getListPartnerServiceAuthorizationsQueryKey,
  getListPartnersQueryKey,
  getListStandardServiceCatalogItemsQueryKey,
  getReviewPartnerRightsQueryKey,
  useGrantPartnerServices,
  useListBusinessModels,
  useListLocations,
  useListPartners,
  useListPartnerServiceAuthorizations,
  useListStandardServiceCatalogItems,
  useReviewPartnerRights,
  useUpdateBusinessModel,
  useUpdatePartnerServiceAuthorization,
  type BusinessModel,
  type PartnerServiceAuthorization,
} from "@workspace/api-client-react";
import {
  ActionButton, Dialog, errorText, Feedback, FormField, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, textInputClass, useNotice,
} from "@/components/portal/PortalPrimitives";

const day = (value?: string | null) => value ? value.split("-").reverse().join("/") : "Không thời hạn";
const issueLabel = { service: "Dịch vụ chưa có quyền", wash_model: "Mô hình rửa chưa có quyền", contract: "Chưa có hợp đồng hiệu lực" };

function PanelHead({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4ece9] px-4 py-3 sm:px-5">
    <div><h2 className="text-sm font-semibold text-[#2c4547]">{title}</h2><p className="mt-0.5 text-xs text-[#71827f]">{description}</p></div>{action}
  </div>;
}

/** What partners use today without a current right. */
export function PartnerRightsReviewPanel({ partnerId, linkPartner = false }: { partnerId?: string; linkPartner?: boolean }) {
  const params = partnerId ? { partnerId } : undefined;
  const review = useReviewPartnerRights(params, { query: { queryKey: getReviewPartnerRightsQueryKey(params) } });
  return <Panel className="mb-4 overflow-hidden" data-testid="partner-rights-review">
    <PanelHead title="Cần bổ sung quyền" description="Trạm vẫn hoạt động bình thường. Hãy cấp quyền hoặc tắt mục không còn dùng." />
    {review.isLoading || review.isError ? <QueryState loading={review.isLoading} error={review.error} onRetry={() => void review.refetch()} />
      : !review.data?.length ? <p className="px-5 py-4 text-xs text-[#5d7a73]">Không có mục nào cần bổ sung.</p>
      : <ul className="max-h-72 divide-y divide-[#edf1ef] overflow-y-auto">{review.data.map((issue) => <li key={`${issue.kind}:${issue.partnerId}:${issue.locationId}:${issue.code}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-xs sm:px-5">
        <span className="font-semibold text-[#8a5a2b]">{issueLabel[issue.kind]}{issue.kind !== "contract" && `: ${issue.name}`}</span>
        <span className="text-[#607674]">{linkPartner ? <Link href={`/partner-rights?partnerId=${issue.partnerId}`} className="font-semibold text-[#176c70] hover:underline">{issue.partnerName}</Link> : issue.partnerName}{issue.locationName && `, ${issue.locationName}`}</span>
      </li>)}</ul>}
  </Panel>;
}

export function PartnerServiceRights({ partnerId, admin = false }: { partnerId: string; admin?: boolean }) {
  const client = useQueryClient();
  const params = { partnerId };
  const rights = useListPartnerServiceAuthorizations(params, { query: { queryKey: getListPartnerServiceAuthorizationsQueryKey(params) } });
  const catalog = useListStandardServiceCatalogItems({ query: { queryKey: getListStandardServiceCatalogItemsQueryKey(), enabled: admin } });
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: admin } });
  const grant = useGrantPartnerServices();
  const update = useUpdatePartnerServiceAuthorization();
  const { notice, setNotice } = useNotice();
  const [granting, setGranting] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [locationId, setLocationId] = useState("");
  const [effectiveTo, setEffectiveTo] = useState("");
  const [editing, setEditing] = useState<PartnerServiceAuthorization | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [reason, setReason] = useState("");
  const [showRevoked, setShowRevoked] = useState(false);
  const active = (rights.data ?? []).filter((row) => row.status === "active");
  const rows = showRevoked ? rights.data ?? [] : active;
  const held = new Set(active.filter((row) => (row.locationId ?? "") === locationId || !row.locationId).map((row) => row.catalogItemId));
  const services = (catalog.data ?? []).filter((item) => item.itemType === "service" && item.status === "active" && !held.has(item.id));
  const refresh = () => {
    void client.invalidateQueries({ queryKey: getListPartnerServiceAuthorizationsQueryKey() });
    void client.invalidateQueries({ queryKey: getReviewPartnerRightsQueryKey() });
  };
  const failed = (error: unknown) => setNotice({ message: errorText(error), error: true });
  const openGrant = () => { setChosen(new Set()); setLocationId(""); setEffectiveTo(""); setNotice({ message: "" }); setGranting(true); };
  const submitGrant = (event: FormEvent) => {
    event.preventDefault();
    const ids = [...chosen].filter((id) => !held.has(id));
    if (!ids.length) { setNotice({ message: "Chọn ít nhất một dịch vụ.", error: true }); return; }
    grant.mutate({ data: { partnerId, catalogItemIds: ids, locationId: locationId || null, effectiveTo: effectiveTo || null } }, {
      onSuccess: (result) => { refresh(); setGranting(false); setNotice({ message: `Đã cấp quyền ${result.granted} dịch vụ.` }); }, onError: failed,
    });
  };
  const openEdit = (row: PartnerServiceAuthorization, revoke: boolean) => { setEditing(row); setRevoking(revoke); setReason(""); setEffectiveTo(row.effectiveTo ?? ""); setNotice({ message: "" }); };
  const submitEdit = (event: FormEvent) => {
    event.preventDefault();
    if (revoking && reason.trim().length < 3) { setNotice({ message: "Nhập lý do thu hồi, ít nhất 3 ký tự.", error: true }); return; }
    update.mutate({ id: editing!.id, data: revoking ? { status: "revoked", revokedReason: reason.trim() } : { effectiveTo: effectiveTo || null } }, {
      onSuccess: () => { refresh(); setEditing(null); setNotice({ message: revoking ? "Đã thu hồi quyền." : "Đã đổi thời hạn." }); }, onError: failed,
    });
  };
  return <Panel className="mb-4 overflow-hidden" data-testid={`partner-service-rights-${partnerId}`}>
    <PanelHead title="Quyền dịch vụ" description="Trạm của đối tác chỉ bật được những dịch vụ có trong danh sách này." action={<div className="flex items-center gap-3">
      <label className="flex items-center gap-1.5 text-xs text-[#607674]"><input type="checkbox" checked={showRevoked} onChange={(event) => setShowRevoked(event.target.checked)} />Hiện quyền đã thu hồi</label>
      {admin && <ActionButton onClick={openGrant} testId="button-grant-services"><Plus className="h-4 w-4" />Cấp quyền</ActionButton>}
    </div>} />
    {notice.message && !granting && !editing && <div className="px-5 pt-3"><Feedback message={notice.message} error={notice.error} /></div>}
    {rights.isLoading || rights.isError || !rows.length
      ? <QueryState loading={rights.isLoading} error={rights.error} onRetry={() => void rights.refetch()} empty emptyTitle="Chưa có quyền dịch vụ nào" />
      : <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs">
        <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.12em] text-[#718481]"><th className="px-5 py-2.5">Dịch vụ</th><th className="px-5 py-2.5">Phạm vi</th><th className="px-5 py-2.5">Thời hạn</th><th className="px-5 py-2.5">Trạng thái</th><th /></tr></thead>
        <tbody className="divide-y divide-[#edf1ef]">{rows.map((row) => <tr key={row.id} data-testid={`service-right-${row.id}`}>
          <td className="px-5 py-3"><span className="font-semibold text-[#2e4648]">{row.serviceName}</span><span className="ml-2 font-mono text-[10px] text-[#8c9c99]">{row.serviceCode}</span>{row.revokedReason && <p className="mt-0.5 text-[#9a6b52]">{row.revokedReason}</p>}</td>
          <td className="px-5 py-3 text-[#607674]">{row.locationName ?? "Mọi trạm của đối tác"}</td>
          <td className="px-5 py-3 text-[#607674]">{day(row.effectiveFrom)} đến {row.effectiveTo ? day(row.effectiveTo) : "khi có thay đổi"}</td>
          <td className="px-5 py-3">{row.status === "active" ? <StatusTag value="active" /> : <span className="text-[#93a19e]">Đã thu hồi</span>}</td>
          <td className="whitespace-nowrap px-3 py-2 text-right">{admin && row.status === "active" && <><ActionButton kind="quiet" onClick={() => openEdit(row, false)}>Thời hạn</ActionButton><ActionButton kind="quiet" onClick={() => openEdit(row, true)}>Thu hồi</ActionButton></>}</td>
        </tr>)}</tbody></table></div>}
    {granting && <Dialog title="Cấp quyền dịch vụ" onClose={() => setGranting(false)}><form noValidate onSubmit={submitGrant} className="space-y-4">
      <FormField label="Phạm vi"><select value={locationId} onChange={(event) => setLocationId(event.target.value)} className={textInputClass()} data-testid="select-right-station"><option value="">Mọi trạm của đối tác</option>{(locations.data ?? []).filter((item) => item.partnerId === partnerId).map((item) => <option key={item.id} value={item.id}>{item.locationName}</option>)}</select></FormField>
      <FormField label="Hết hạn" hint="Để trống nếu chưa định ngày kết thúc."><input type="date" value={effectiveTo} onChange={(event) => setEffectiveTo(event.target.value)} className={textInputClass()} /></FormField>
      <fieldset><legend className="mb-1 text-[11px] font-semibold text-[#385052]">Dịch vụ</legend>
        {services.length ? <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-[#e2eae7] p-2">{services.map((item) => <label key={item.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-[#f2f7f5]"><input type="checkbox" checked={chosen.has(item.id)} onChange={() => setChosen((current) => { const next = new Set(current); if (!next.delete(item.id)) next.add(item.id); return next; })} data-testid={`right-service-${item.code}`} /><span className="text-[#2e4648]">{item.name}</span><span className="font-mono text-[10px] text-[#8c9c99]">{item.code}</span></label>)}</div>
          : <p className="text-xs text-[#71827f]">{catalog.isLoading ? "Đang tải dịch vụ…" : "Không còn dịch vụ nào để cấp trong phạm vi này."}</p>}
      </fieldset>
      {notice.error && <Feedback message={notice.message} error />}
      <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setGranting(false)}>Hủy</ActionButton><ActionButton type="submit" disabled={grant.isPending} testId="button-submit-grant"><SubmitLabel pending={grant.isPending}>Cấp quyền</SubmitLabel></ActionButton></div>
    </form></Dialog>}
    {editing && <Dialog title={revoking ? "Thu hồi quyền dịch vụ" : "Đổi thời hạn"} onClose={() => setEditing(null)}><form noValidate onSubmit={submitEdit} className="space-y-4">
      <p className="text-sm font-semibold text-[#2e4648]">{editing.serviceName}, {editing.locationName ?? "mọi trạm của đối tác"}</p>
      {revoking ? <FormField label="Lý do" hint="Trạm đang bán dịch vụ này cần tắt dịch vụ trước."><textarea rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} className={textInputClass()} data-testid="input-revoke-reason" /></FormField>
        : <FormField label="Hết hạn" hint="Để trống nếu chưa định ngày kết thúc."><input type="date" value={effectiveTo} onChange={(event) => setEffectiveTo(event.target.value)} className={textInputClass()} /></FormField>}
      {notice.error && <Feedback message={notice.message} error />}
      <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setEditing(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending} testId="button-submit-right"><SubmitLabel pending={update.isPending}>{revoking ? "Thu hồi" : "Lưu"}</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </Panel>;
}

export function PartnerRightsPage() {
  const search = useSearch();
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const [chosen, setChosen] = useState<string | null>(null);
  const partnerId = chosen ?? new URLSearchParams(search).get("partnerId") ?? "";
  return <Module>
    <PageHeading eyebrow="Đối tác" title="Quyền dịch vụ" description="Cấp dịch vụ cho từng đối tác, theo toàn bộ trạm hoặc một trạm cụ thể." />
    <Panel className="mb-4 p-4"><FormField label="Đối tác"><select value={partnerId} onChange={(event) => setChosen(event.target.value)} className={textInputClass()} data-testid="select-right-partner"><option value="">Tất cả mục cần bổ sung</option>{(partners.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.partnerName} ({item.partnerCode})</option>)}</select></FormField></Panel>
    {partnerId && <PartnerServiceRights key={partnerId} partnerId={partnerId} admin />}
    <PartnerRightsReviewPanel partnerId={partnerId || undefined} linkPartner={!partnerId} />
  </Module>;
}

export function BusinessModelsPage() {
  const client = useQueryClient();
  const models = useListBusinessModels({ query: { queryKey: getListBusinessModelsQueryKey() } });
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey() } });
  const update = useUpdateBusinessModel();
  const [draft, setDraft] = useState<BusinessModel | null>(null);
  const { notice, setNotice } = useNotice();
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || draft.name.trim().length < 2) { setNotice({ message: "Tên có ít nhất 2 ký tự.", error: true }); return; }
    update.mutate({ code: draft.code, data: { name: draft.name.trim(), description: draft.description.trim(), requiresContract: draft.requiresContract, status: draft.status } }, {
      onSuccess: () => { void client.invalidateQueries({ queryKey: getListBusinessModelsQueryKey() }); void client.invalidateQueries({ queryKey: getReviewPartnerRightsQueryKey() }); setDraft(null); setNotice({ message: "Đã lưu mô hình kinh doanh." }); },
      onError: (error) => setNotice({ message: errorText(error), error: true }),
    });
  };
  return <Module>
    <PageHeading eyebrow="Đối tác" title="Mô hình kinh doanh" description="Ba cách mở rộng mạng lưới. Mỗi tổ chức chọn một mô hình, đối tác của tổ chức theo cùng mô hình." />
    {notice.message && !draft && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {models.isLoading || models.isError ? <Panel><QueryState loading={models.isLoading} error={models.error} onRetry={() => void models.refetch()} /></Panel>
      : <div className="grid gap-3 lg:grid-cols-3">{(models.data ?? []).map((model) => <Panel key={model.code} className="flex flex-col p-4">
        <div className="flex items-start justify-between gap-2"><div><p className="font-mono text-[10px] text-[#71827f]">{model.code}</p><h2 className="text-base font-semibold text-[#2e4648]">{model.name}</h2></div><StatusTag value={model.status} /></div>
        <p className="mt-2 flex-1 text-xs leading-5 text-[#607674]">{model.description}</p>
        <p className="mt-3 text-xs text-[#607674]">{model.requiresContract ? "Cần hợp đồng hiệu lực" : "Không cần hợp đồng"}, {(partners.data ?? []).filter((item) => item.partnerTypeCode === model.partnerTypeCode).length} đối tác</p>
        <div className="mt-3"><ActionButton kind="secondary" onClick={() => { setNotice({ message: "" }); setDraft(model); }} testId={`button-edit-business-model-${model.code}`}><Pencil className="h-3.5 w-3.5" />Sửa</ActionButton></div>
      </Panel>)}</div>}
    {draft && <Dialog title={`Sửa mô hình ${draft.code}`} onClose={() => setDraft(null)}><form noValidate onSubmit={save} className="space-y-4">
      <FormField label="Tên"><input value={draft.name} maxLength={120} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className={textInputClass()} /></FormField>
      <FormField label="Mô tả"><textarea rows={3} maxLength={1000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className={textInputClass()} /></FormField>
      <label className="flex items-center gap-2 text-xs text-[#385052]"><input type="checkbox" checked={draft.requiresContract} onChange={(event) => setDraft({ ...draft, requiresContract: event.target.checked })} />Cần hợp đồng đang hiệu lực</label>
      <FormField label="Trạng thái" hint="Tạm ngưng chỉ chặn tổ chức mới chọn mô hình này."><select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as BusinessModel["status"] })} className={textInputClass()}><option value="active">Đang dùng</option><option value="suspended">Tạm ngưng</option></select></FormField>
      {notice.error && <Feedback message={notice.message} error />}
      <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setDraft(null)}>Hủy</ActionButton><ActionButton type="submit" disabled={update.isPending}><SubmitLabel pending={update.isPending}>Lưu</SubmitLabel></ActionButton></div>
    </form></Dialog>}
  </Module>;
}
