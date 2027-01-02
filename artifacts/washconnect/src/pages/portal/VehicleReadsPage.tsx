import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  customFetch, getListLocationsQueryKey, getListVehicleReadsQueryKey, useConfirmVehicleRead, useListLocations, useListVehicleReads, type VehicleRead, type VehicleReadBoard,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, formatTime, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";

const STATUS: Record<VehicleRead["status"], [string, string]> = { recognized: ["active", "Tự nhận diện"], needs_confirmation: ["pending", "Chưa chắc"], unmapped: ["pending", "Nhãn chưa ánh xạ"], confirmed: ["active", "Đã xác nhận"] };

function ConfirmForm({ read, types, onClose, onDone }: { read: VehicleRead; types: VehicleReadBoard["vehicleTypes"]; onClose: () => void; onDone: () => void }) {
  const confirm = useConfirmVehicleRead(), { notice, setNotice } = useNotice();
  const [type, setType] = useState(read.vehicleTypeCode ?? ""), [note, setNote] = useState("");
  const submit = (event: FormEvent) => { event.preventDefault(); if (!type) { setNotice({ message: "Hãy chọn loại xe.", error: true }); return; } confirm.mutate({ readId: read.id, data: { vehicleTypeCode: type, note } }, { onSuccess: onDone, onError: (error) => setNotice({ message: errorText(error), error: true }) }); };
  return <Dialog title="Xác nhận loại xe" onClose={onClose}><form className="space-y-4" onSubmit={submit}>
    <p className="text-sm text-[#385052]">{read.plate ? `Xe ${read.plate}, ` : ""}{read.place}. Máy trả về nhãn “{read.label}”, độ tin cậy {read.confidence}%.</p>
    {read.hasImage && <ActionButton kind="secondary" onClick={() => void openImage(read.id).catch((error) => setNotice({ message: errorText(error), error: true }))}>Xem ảnh camera</ActionButton>}
    <FormField label="Loại xe đúng"><select value={type} onChange={(event) => setType(event.target.value)} className={textInputClass()} data-testid="read-type"><option value="">Chọn loại xe</option>{types.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></FormField>
    <FormField label="Ghi chú"><input value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} className={textInputClass()} /></FormField>
    {read.status === "unmapped" && <p className="text-xs text-[#687d81]">Để lần sau tự nhận diện, thêm nhãn này ở Danh mục chuẩn, mục Ánh xạ nhận diện.</p>}
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Hủy</ActionButton><ActionButton type="submit" disabled={confirm.isPending} testId="button-confirm-read"><SubmitLabel pending={confirm.isPending}>Xác nhận</SubmitLabel></ActionButton></div>
  </form></Dialog>;
}

async function openImage(id: string) {
  const blob = await customFetch<Blob>(`/api/v1/operations/vehicle-reads/${id}/image`, { responseType: "blob" }), url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function VehicleReadsPage() {
  const client = useQueryClient(), { notice, setNotice } = useNotice();
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } }), options = (locations.data ?? []).filter((item) => item.legacyBranchId != null);
  const [picked, setPicked] = useState(() => new URLSearchParams(window.location.search).get("locationId") ?? ""), [confirming, setConfirming] = useState<VehicleRead | null>(null);
  const locationId = options.some((item) => item.id === picked) ? picked : options[0]?.id ?? "", key = getListVehicleReadsQueryKey({ locationId });
  const board = useListVehicleReads({ locationId }, { query: { queryKey: key, enabled: Boolean(locationId), refetchInterval: 10000 } });
  const reads = board.data?.reads ?? [], waiting = reads.filter((item) => ["needs_confirmation", "unmapped"].includes(item.status)).length;
  return <Module>
    <PageHeading eyebrow="Kiosk và nhận diện" title="Nhận diện loại xe" description="Kết quả của máy phân loại xe trong 7 ngày, tách riêng với máy đọc biển số. Lần nào máy chưa chắc thì khách chọn tại kiosk hoặc nhân viên xác nhận ở đây."
      action={options.length ? <select aria-label="Chọn trạm" value={locationId} onChange={(event) => setPicked(event.target.value)} className={textInputClass()}>{options.map((item) => <option key={item.id} value={item.id}>{item.locationName}</option>)}</select> : undefined} />
    {notice.message && <div className="mb-4"><Feedback message={notice.message} error={notice.error} /></div>}
    {waiting > 0 && <p role="status" className="mb-3 text-xs font-medium text-[#876a1f]" data-testid="reads-waiting">{waiting} lần cần người xác nhận.</p>}
    <Panel className="overflow-hidden">{locations.isLoading || board.isLoading || board.isError || !reads.length ? <QueryState loading={locations.isLoading || board.isLoading} error={locations.error ?? board.error} onRetry={() => void board.refetch()} empty emptyTitle="Chưa có kết quả nhận diện loại xe nào tại trạm này" />
      : <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead><tr><th className="px-5 py-3">Thời điểm</th><th>Biển số</th><th>Vị trí</th><th>Máy nhận diện</th><th>Loại xe máy đọc</th><th>Tin cậy</th><th>Loại xe đúng</th><th>Tình trạng</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>{reads.map((item) => { const open = ["needs_confirmation", "unmapped"].includes(item.status), [tone, label] = STATUS[item.status]; return <tr key={item.id}><td className="px-5 py-3">{formatTime(item.capturedAt)}</td><td className="font-semibold">{item.plate ?? "Chưa có"}</td><td>{item.place}</td><td>{item.engine}{item.simulated && <span className="block text-[#876a1f]">Mô phỏng</span>}</td><td>{item.vehicleTypeName ?? "Không rõ"}<span className="block text-[#687d81]">{item.label}</span></td><td className="tabular-nums">{item.confidence}%</td>
          <td>{item.confirmedTypeName ? <>{item.confirmedTypeName}<span className="block text-[#687d81]">{item.confirmedSource === "customer" ? "Khách chọn tại kiosk" : item.confirmedByName ?? "Nhân viên"}</span></> : item.status === "recognized" ? item.vehicleTypeName : "Chờ xác nhận"}</td><td><StatusTag value={tone} label={label} /></td>
          <td className="text-right">{open && board.data?.canConfirm && <ActionButton kind="quiet" onClick={() => setConfirming(item)} testId={`confirm-read-${item.id}`}>Xác nhận</ActionButton>}</td></tr>; })}</tbody></table></div>}</Panel>
    {confirming && <ConfirmForm read={confirming} types={board.data?.vehicleTypes ?? []} onClose={() => setConfirming(null)} onDone={() => { setConfirming(null); setNotice({ message: "Đã xác nhận loại xe." }); void client.invalidateQueries({ queryKey: key }); }} />}
  </Module>;
}
