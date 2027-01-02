import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetConfigReleaseQueryKey, getListConfigReleasesQueryKey, getListLocationsQueryKey, getListPartnersQueryKey, useCancelConfigRelease, useCreateConfigRelease, useGetConfigRelease, useListConfigReleases, useListLocations, useListPartners,
  usePublishConfigRelease, useUpdateConfigRelease, type ConfigRelease, type ConfigReleaseInput,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, formatTime, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

const STATUS: Record<ConfigRelease["status"], [string, string]> = { draft: ["pending", "Bản nháp"], published: ["active", "Đã phát hành"], cancelled: ["neutral", "Đã dừng"] };
const DEVICE: Record<string, [string, string]> = { pending: ["pending", "Chờ thiết bị"], sent: ["pending", "Đã gửi, chờ xác nhận"], applied: ["active", "Đã dùng"], failed: ["error", "Không dùng được"], skipped: ["neutral", "Bỏ qua"], superseded: ["neutral", "Đã thay bằng bản mới"], cancelled: ["neutral", "Đã dừng"] };
const METHODS = [["vietqr", "Chuyển khoản"], ["momo", "MoMo"], ["zalopay", "ZaloPay"], ["vnpay", "VNPAY"], ["cash", "Tiền mặt"]] as const;
type Method = (typeof METHODS)[number][0];

const scopeText = (row: Pick<ConfigRelease, "target">) => row.target.scope === "network" ? "Toàn mạng lưới" : row.target.scope === "partners" ? `${row.target.partnerIds.length} đối tác` : `${row.target.locationIds.length} trạm`;
function changes({ kiosk, gateway }: ConfigRelease["settings"]) {
  const quoted = (text: string) => text ? `“${text}”` : "để trống";
  return [
    kiosk?.welcome !== undefined && `Lời chào ${quoted(kiosk.welcome)}`, kiosk?.notice !== undefined && `Thông báo ${quoted(kiosk.notice)}`, kiosk?.idleSeconds !== undefined && `Về màn hình chờ sau ${kiosk.idleSeconds} giây`, kiosk?.qrExpiresSeconds !== undefined && `Mã QR hết hạn sau ${kiosk.qrExpiresSeconds} giây`,
    kiosk?.disabledMethods !== undefined && (kiosk.disabledMethods.length ? `Tắt ${METHODS.filter(([code]) => kiosk.disabledMethods!.includes(code)).map(([, name]) => name).join(", ")}` : "Bật mọi cách thanh toán đã sẵn sàng"),
    gateway?.statusSeconds !== undefined && `Gateway báo trạng thái mỗi ${gateway.statusSeconds} giây`, gateway?.commandSeconds !== undefined && `Gateway nhận lệnh mỗi ${gateway.commandSeconds} giây`,
  ].filter(Boolean) as string[];
}

function Picks({ options, value, onChange }: { options: Array<[string, string]>; value: string[]; onChange: (value: string[]) => void }) {
  return <div className="grid max-h-44 gap-1 overflow-y-auto rounded-lg border border-[#dce7e3] p-3 sm:grid-cols-2">{options.map(([id, name]) => <label key={id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.includes(id)} onChange={(event) => onChange(event.target.checked ? [...value, id] : value.filter((item) => item !== id))} />{name}</label>)}</div>;
}

/** `row` is the draft to change, `from` a version whose content starts a new one. */
function ReleaseForm({ row, from, onClose, onDone }: { row: ConfigRelease | null; from: ConfigRelease | null; onClose: () => void; onDone: (release: ConfigRelease) => void }) {
  const source = row ?? from, { kiosk, gateway } = source?.settings ?? {}, text = (value: number | undefined) => value === undefined ? "" : String(value);
  const create = useCreateConfigRelease(), update = useUpdateConfigRelease(), { notice, setNotice } = useNotice(), pending = create.isPending || update.isPending;
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey() } }), locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });
  const [form, setForm] = useState({
    name: row?.name ?? (from ? `${from.name} (bản mới)` : ""), notes: source?.notes ?? "", scope: source?.target.scope ?? "stations" as ConfigReleaseInput["target"]["scope"], partnerIds: source?.target.partnerIds ?? [], locationIds: source?.target.locationIds ?? [],
    setWelcome: kiosk?.welcome !== undefined, welcome: kiosk?.welcome ?? "", setNoticeText: kiosk?.notice !== undefined, noticeText: kiosk?.notice ?? "", idleSeconds: text(kiosk?.idleSeconds), qrExpiresSeconds: text(kiosk?.qrExpiresSeconds), setMethods: kiosk?.disabledMethods !== undefined, disabledMethods: (kiosk?.disabledMethods ?? []) as Method[],
    statusSeconds: text(gateway?.statusSeconds), commandSeconds: text(gateway?.commandSeconds),
  });
  const patch = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const number = (value: string) => value === "" ? undefined : Number(value);
    const data: ConfigReleaseInput = {
      name: form.name.trim(), notes: form.notes, target: { scope: form.scope, partnerIds: form.partnerIds, locationIds: form.locationIds },
      settings: {
        kiosk: { welcome: form.setWelcome ? form.welcome.trim() : undefined, notice: form.setNoticeText ? form.noticeText.trim() : undefined, idleSeconds: number(form.idleSeconds), qrExpiresSeconds: number(form.qrExpiresSeconds), disabledMethods: form.setMethods ? form.disabledMethods : undefined },
        gateway: { statusSeconds: number(form.statusSeconds), commandSeconds: number(form.commandSeconds) },
      },
    };
    const options = { onSuccess: onDone, onError: (error: unknown) => setNotice({ message: errorText(error), error: true }) };
    if (row) update.mutate({ releaseId: row.id, data }, options); else create.mutate({ data }, options);
  };
  const number = (key: "idleSeconds" | "qrExpiresSeconds" | "statusSeconds" | "commandSeconds", label: string, min: number, max: number) => <FormField label={label} hint={`Từ ${min} đến ${max} giây. Để trống nếu không thay đổi.`}><input type="number" min={min} max={max} value={form[key]} onChange={(event) => patch({ [key]: event.target.value })} className={textInputClass()} data-testid={`release-${key}`} /></FormField>;
  const check = (checked: boolean, label: string, onChange: (value: boolean) => void, testId: string) => <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} data-testid={testId} />{label}</label>;
  return <Dialog title={row ? `Sửa bản nháp ${row.version}` : "Tạo phiên bản cấu hình"} onClose={onClose}><form className="space-y-4" onSubmit={submit}>
    <FormField label="Tên phiên bản"><input required maxLength={120} value={form.name} onChange={(event) => patch({ name: event.target.value })} className={textInputClass()} data-testid="release-name" /></FormField>
    <FormField label="Nơi nhận"><select value={form.scope} onChange={(event) => patch({ scope: event.target.value as typeof form.scope })} className={textInputClass()} data-testid="release-scope"><option value="stations">Trạm được chọn</option><option value="partners">Mọi trạm của đối tác được chọn</option><option value="network">Toàn mạng lưới</option></select></FormField>
    {form.scope === "stations" && <Picks options={(locations.data ?? []).filter((item) => item.legacyBranchId != null).map((item) => [item.id, item.locationName])} value={form.locationIds} onChange={(locationIds) => patch({ locationIds })} />}
    {form.scope === "partners" && <Picks options={(partners.data ?? []).map((item) => [item.id, item.partnerName])} value={form.partnerIds} onChange={(partnerIds) => patch({ partnerIds })} />}
    <fieldset className="space-y-3 rounded-lg border border-[#dce7e3] p-3"><legend className="px-1 text-xs font-semibold text-[#385052]">Kiosk</legend>
      {check(form.setWelcome, "Đổi lời chào", (setWelcome) => patch({ setWelcome }), "release-set-welcome")}{form.setWelcome && <input aria-label="Lời chào" maxLength={80} value={form.welcome} onChange={(event) => patch({ welcome: event.target.value })} className={textInputClass()} data-testid="release-welcome" />}
      {check(form.setNoticeText, "Đổi dòng thông báo", (setNoticeText) => patch({ setNoticeText }), "release-set-notice")}{form.setNoticeText && <input aria-label="Dòng thông báo" maxLength={160} value={form.noticeText} onChange={(event) => patch({ noticeText: event.target.value })} className={textInputClass()} />}
      {check(form.setMethods, "Đổi cách thanh toán bị tắt", (setMethods) => patch({ setMethods }), "release-set-methods")}{form.setMethods && <Picks options={METHODS.map(([code, name]) => [code, `Tắt ${name}`])} value={form.disabledMethods} onChange={(value) => patch({ disabledMethods: value as Method[] })} />}
      <div className="grid gap-3 sm:grid-cols-2">{number("idleSeconds", "Tự về màn hình chờ sau", 30, 300)}{number("qrExpiresSeconds", "Mã QR hết hạn sau", 60, 900)}</div></fieldset>
    <fieldset className="grid gap-3 rounded-lg border border-[#dce7e3] p-3 sm:grid-cols-2"><legend className="px-1 text-xs font-semibold text-[#385052]">Gateway</legend>{number("statusSeconds", "Báo trạng thái mỗi", 5, 30)}{number("commandSeconds", "Nhận lệnh mỗi", 1, 15)}</fieldset>
    <FormField label="Ghi chú"><textarea rows={2} maxLength={1000} value={form.notes} onChange={(event) => patch({ notes: event.target.value })} className={textInputClass()} /></FormField>
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={pending} testId="button-save-release"><SubmitLabel pending={pending}>Lưu và kiểm tra</SubmitLabel></ActionButton></div>
  </form></Dialog>;
}

function ReleaseDetail({ id, onEdit, onCopy, onChanged }: { id: string; onEdit: (row: ConfigRelease) => void; onCopy: (row: ConfigRelease) => void; onChanged: (message: string) => void }) {
  const key = getGetConfigReleaseQueryKey(id), query = useGetConfigRelease(id, { query: { queryKey: key, refetchInterval: (state) => state.state.data?.release.counts.waiting ? 5000 : false } });
  const publish = usePublishConfigRelease(), cancel = useCancelConfigRelease(), { notice, setNotice } = useNotice(), [sure, setSure] = useState<"publish" | "cancel" | null>(null);
  if (!query.data) return <Panel><QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} /></Panel>;
  const { release, devices } = query.data, fit = devices.filter((row) => row.compatible).length, draft = release.status === "draft", pending = publish.isPending || cancel.isPending;
  const run = () => { const options = { onSuccess: () => { setSure(null); onChanged(sure === "publish" ? "Đã phát hành. Thiết bị rảnh sẽ nhận trong khoảng 30 giây." : "Đã dừng phát hành cho thiết bị chưa nhận."); }, onError: (error: unknown) => { setSure(null); setNotice({ message: errorText(error), error: true }); } }; if (sure === "publish") publish.mutate({ releaseId: id }, options); else cancel.mutate({ releaseId: id }, options); };
  return <Panel className="overflow-hidden" data-testid="release-detail"><div className="space-y-3 p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-sm font-semibold">Phiên bản {release.version}: {release.name}</h2><p className="mt-1 text-xs text-[#687d81]">{scopeText(release)}{release.publishedAt ? `, phát hành ${formatTime(release.publishedAt)}${release.publishedByName ? ` bởi ${release.publishedByName}` : ""}` : ""}</p></div>
      <div className="flex flex-wrap gap-2">{draft && <><ActionButton kind="secondary" onClick={() => onEdit(release)}>Sửa</ActionButton><ActionButton disabled={!fit} onClick={() => setSure("publish")} testId="button-publish-release">Phát hành</ActionButton></>}{!draft && <ActionButton kind="secondary" onClick={() => onCopy(release)}>Tạo bản mới từ bản này</ActionButton>}{release.status !== "cancelled" && (draft || release.counts.waiting > 0) && <ActionButton kind="quiet" onClick={() => setSure("cancel")}>{draft ? "Bỏ bản nháp" : "Dừng phát hành"}</ActionButton>}</div></div>
    <ul className="list-disc pl-5 text-sm text-[#385052]">{changes(release.settings).map((text) => <li key={text}>{text}</li>)}</ul>{release.notes && <p className="text-xs text-[#687d81]">{release.notes}</p>}
    {draft && <p className="text-sm text-[#385052]">{fit} thiết bị nhận được{devices.length > fit ? `, ${devices.length - fit} thiết bị không phù hợp và sẽ bị bỏ qua` : ""}.</p>}
    {notice.message && <Feedback message={notice.message} error={notice.error} />}</div>
    {devices.length ? <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-xs"><thead><tr><th className="px-5 py-3">Thiết bị</th><th>Trạm</th><th>Kết nối</th><th>{draft ? "Kiểm tra" : "Kết quả"}</th></tr></thead><tbody>{devices.map((row) => <tr key={row.deviceId}><td className="px-5 py-3 font-semibold">{row.name}<span className="block font-normal text-[#687d81]">{row.kind === "kiosk" ? "Kiosk" : "Gateway"}</span></td><td>{row.locationName}<span className="block text-[#687d81]">{row.partnerName ?? "Chưa có đối tác"}</span></td><td>{row.online ? "Đang kết nối" : "Mất kết nối"}</td>
      <td>{row.status ? <StatusTag value={DEVICE[row.status]![0]} label={DEVICE[row.status]![1]} /> : <StatusTag value={row.compatible ? "active" : "error"} label={row.compatible ? "Phù hợp" : "Không phù hợp"} />}{row.appliedAt && <span className="block text-[#687d81]">{formatTime(row.appliedAt)}</span>}{row.message && <span className="block max-w-72 text-[#8a3b2f]">{row.message}</span>}</td></tr>)}</tbody></table></div> : <p className="px-5 pb-5 text-xs text-[#687d81]">Không có kiosk hoặc gateway nào ở nơi nhận đã chọn.</p>}
    {sure && <Dialog title={sure === "publish" ? `Phát hành phiên bản ${release.version}?` : draft ? "Bỏ bản nháp này?" : "Dừng phát hành?"} onClose={() => setSure(null)}><p className="text-sm text-[#385052]">{sure === "publish" ? `${fit} thiết bị sẽ nhận cấu hình này. Thiết bị đang phục vụ khách đợi xong lượt mới đổi, thiết bị mất mạng nhận khi kết nối lại.` : draft ? "Bản nháp sẽ không phát hành được nữa." : "Thiết bị chưa nhận sẽ giữ cấu hình cũ. Thiết bị đã nhận không tự quay lại."}</p>
      <div className="mt-4 flex justify-end gap-2"><ActionButton kind="secondary" onClick={() => setSure(null)}>Quay lại</ActionButton><ActionButton disabled={pending} onClick={run} testId="button-confirm-release"><SubmitLabel pending={pending}>{sure === "publish" ? "Phát hành" : "Xác nhận"}</SubmitLabel></ActionButton></div></Dialog>}
  </Panel>;
}

export function ConfigReleasesPage() {
  const client = useQueryClient(), list = useListConfigReleases({ query: { queryKey: getListConfigReleasesQueryKey(), refetchInterval: 15000 } }), { notice, setNotice } = useNotice();
  const [picked, setPicked] = useState(""), [form, setForm] = useState<{ row: ConfigRelease | null; from: ConfigRelease | null } | null>(null), rows = list.data ?? [], id = rows.some((row) => row.id === picked) ? picked : rows[0]?.id;
  const refresh = (message: string, next?: string) => { setNotice({ message }); if (next) { setPicked(next); void client.invalidateQueries({ queryKey: getGetConfigReleaseQueryKey(next) }); } void client.invalidateQueries({ queryKey: getListConfigReleasesQueryKey() }); };
  return <Module>
    <PageHeading eyebrow="Cấu hình" title="Phát hành cấu hình" description="Mỗi lần đổi cấu hình kiosk và gateway là một phiên bản, chọn nơi nhận, kiểm tra rồi mới phát hành. Giá và dịch vụ có quy trình duyệt riêng." action={<ActionButton onClick={() => setForm({ row: null, from: null })} testId="button-new-release">Tạo phiên bản</ActionButton>} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {!rows.length ? <Panel><QueryState loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} empty emptyTitle="Chưa có phiên bản cấu hình nào" /></Panel> : <div className="grid items-start gap-4 xl:grid-cols-[2fr_3fr]">
      <Panel className="overflow-hidden"><ul>{rows.map((row) => <li key={row.id} className="border-b border-[#e6ecec] last:border-0"><button type="button" aria-current={row.id === id} onClick={() => setPicked(row.id)} className={`flex w-full items-start justify-between gap-3 px-5 py-4 text-left text-sm ${row.id === id ? "bg-[#edf5f3]" : ""}`}><span><span className="font-semibold">{row.version}. {row.name}</span><span className="mt-1 block text-xs text-[#687d81]">{scopeText(row)}{row.status !== "draft" && `, ${row.counts.applied}/${row.counts.total} đã dùng${row.counts.failed ? `, ${row.counts.failed} lỗi` : ""}`}</span></span><StatusTag value={STATUS[row.status][0]} label={STATUS[row.status][1]} /></button></li>)}</ul></Panel>
      {id && <ReleaseDetail key={id} id={id} onEdit={(row) => setForm({ row, from: null })} onCopy={(from) => setForm({ row: null, from })} onChanged={(message) => refresh(message, id)} />}</div>}
    {form && <ReleaseForm row={form.row} from={form.from} onClose={() => setForm(null)} onDone={(release) => { setForm(null); refresh("Đã lưu bản nháp. Xem kết quả kiểm tra rồi phát hành.", release.id); }} />}
  </Module>;
}
