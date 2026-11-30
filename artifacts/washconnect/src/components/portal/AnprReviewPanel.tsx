import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, RefreshCw, ScanLine, ShieldCheck, X } from "lucide-react";
import {
  getGetOperationLocationContextQueryKey,
  getGetOperationWashModelDecisionsQueryKey,
  getListAnprEventsQueryKey,
  getListOperationVisitsQueryKey,
  useCreateAnprEvent,
  useGetOperationLocationContext,
  useGetOperationWashModelDecisions,
  useListAnprEvents,
  useReviewAnprEvent,
  type AnprEvent,
} from "@workspace/api-client-react";
import { Panel, textInputClass } from "@/components/portal/PortalPrimitives";

const formatDate = (value: string) => new Date(value).toLocaleString("vi-VN");
const errorMessage = (error: unknown) => {
  const value = error as { response?: { data?: { error?: string } }; message?: string };
  return value.response?.data?.error || value.message || "Không thể hoàn tất thao tác.";
};

export function AnprReviewPanel({ branchId, admin }: { branchId: number; admin: boolean }) {
  const queryClient = useQueryClient();
  const eventParams = { branchId };
  const eventQuery = useListAnprEvents(eventParams, {
    query: {
      queryKey: getListAnprEventsQueryKey(eventParams),
      enabled: branchId > 0,
      refetchInterval: 15000,
      refetchOnWindowFocus: true,
    },
  });
  const locationContext = useGetOperationLocationContext({ branchId }, {
    query: {
      queryKey: getGetOperationLocationContextQueryKey({ branchId }),
      enabled: branchId > 0,
    },
  });
  const createEvent = useCreateAnprEvent();
  const reviewEvent = useReviewAnprEvent();
  const [captureOpen, setCaptureOpen] = useState(false);
  const [plate, setPlate] = useState("");
  const [confidence, setConfidence] = useState(88);
  const [laneCode, setLaneCode] = useState("");
  const [reviewing, setReviewing] = useState<AnprEvent | null>(null);
  const [decision, setDecision] = useState<"accepted" | "rejected">("accepted");
  const [vehicleType, setVehicleType] = useState<"motorcycle" | "car" | "commercial">("car");
  const [washModelCode, setWashModelCode] = useState("");
  const [acceptedPlate, setAcceptedPlate] = useState("");
  const [reason, setReason] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [masterReason, setMasterReason] = useState("");
  const [updateMaster, setUpdateMaster] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const activeLanes = (locationContext.data?.lanes ?? []).filter((lane) => lane.status === "active");
  const pending = (eventQuery.data ?? []).filter((event) => event.processingStatus === "review_required");
  const washModelDecisionParams = { branchId, vehicleType };
  const washModelDecisions = useGetOperationWashModelDecisions(washModelDecisionParams, {
    query: {
      queryKey: getGetOperationWashModelDecisionsQueryKey(washModelDecisionParams),
      enabled: branchId > 0,
      staleTime: 8000,
      refetchOnWindowFocus: true,
    },
  });
  const availableWashModels = (washModelDecisions.data?.models ?? []).filter((model) => model.available);
  const legacyManualAllowed = washModelDecisions.data?.legacyManualAllowed ?? false;

  useEffect(() => {
    if (!reviewing || decision !== "accepted" || washModelDecisions.isLoading || washModelDecisions.isError) return;
    if (availableWashModels.some((model) => model.modelCode === washModelCode)) return;
    setWashModelCode(availableWashModels[0]?.modelCode ?? "");
  }, [reviewing, decision, washModelCode, availableWashModels, washModelDecisions.isError, washModelDecisions.isLoading]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getListAnprEventsQueryKey(eventParams) }),
      queryClient.invalidateQueries({ queryKey: getListOperationVisitsQueryKey({ branchId }) }),
    ]);
  };

  const saveDemoEvent = () => {
    const selectedLane = laneCode || activeLanes[0]?.laneCode;
    if (!selectedLane) {
      setError("Cấu hình một làn đang hoạt động tại Location trước khi tạo sự kiện.");
      return;
    }
    if (plate.trim().length < 2) {
      setError("Nhập biển số hợp lệ để tạo sự kiện mô phỏng.");
      return;
    }
    setError("");
    createEvent.mutate({ data: {
      branchId,
      laneCode: selectedLane,
      externalEventId: `demo-${window.crypto.randomUUID()}`,
      rawPlate: plate.trim().toUpperCase(),
      confidence,
      source: "demo",
    } }, {
      onSuccess: () => {
        setCaptureOpen(false);
        setPlate("");
        setNotice("Sự kiện mô phỏng đã ghi nhận và đang chờ người duyệt.");
        void refresh();
      },
      onError: (mutationError) => setError(errorMessage(mutationError)),
    });
  };

  const beginReview = (event: AnprEvent, nextDecision: "accepted" | "rejected") => {
    setReviewing(event);
    setDecision(nextDecision);
    setVehicleType("car");
    setWashModelCode("");
    setAcceptedPlate(event.recognizedPlate);
    setReason("");
    setVehicleId("");
    setMasterReason("");
    setUpdateMaster(false);
    setError("");
  };

  const saveReview = () => {
    if (!reviewing) return;
    if (decision === "accepted" && acceptedPlate.trim().length < 2) {
      setError("Nhập biển số đã đối chiếu trước khi tiếp nhận.");
      return;
    }
    if (decision === "rejected" && !reason.trim()) {
      setError("Ghi lý do từ chối kết quả nhận dạng.");
      return;
    }
    if (updateMaster && (!vehicleId || !masterReason.trim())) {
      setError("Cập nhật master cần mã xe và lý do được xác nhận.");
      return;
    }
    const selectedWashModel = availableWashModels.find((model) => model.modelCode === washModelCode);
    if (decision === "accepted" && !selectedWashModel && !legacyManualAllowed) {
      setError("Chọn Wash Model đang khả dụng trước khi tạo lượt xe.");
      return;
    }
    setError("");
    reviewEvent.mutate({ id: reviewing.id, data: {
      branchId,
      decision,
      ...(decision === "accepted" ? {
        acceptedPlate: acceptedPlate.trim().toUpperCase(),
        vehicleType,
        mode: selectedWashModel?.mode ?? "manual",
        ...(selectedWashModel ? { washModelCode: selectedWashModel.modelCode } : {}),
        customerKind: "walkin",
        ...(updateMaster ? {
          updateVehicleMaster: true,
          masterVehicleId: Number(vehicleId),
          masterUpdateReason: masterReason.trim(),
        } : {}),
      } : { reason: reason.trim() }),
    } }, {
      onSuccess: () => {
        setReviewing(null);
        setNotice(decision === "accepted" ? "Đã xác nhận biển số và tạo lượt xe." : "Đã từ chối sự kiện; lý do được lưu vào lịch sử.");
        void refresh();
      },
      onError: (mutationError) => setError(errorMessage(mutationError)),
    });
  };

  return <>
    <Panel className="mb-5 overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <div className="flex items-center gap-2"><ScanLine className="h-4 w-4 text-[#4b8179]" /><h2 className="font-semibold text-[#2c4547]">Nhận dạng biển số & duyệt xe đến</h2></div>
          <p className="mt-1 text-xs text-[#82918f]">Chế độ hiện tại chỉ mô phỏng dữ liệu — chưa kết nối camera hoặc AI thật. Không tự sửa hồ sơ xe đã xác minh.</p>
        </div>
        <button type="button" onClick={() => { setError(""); setLaneCode(activeLanes[0]?.laneCode ?? ""); setCaptureOpen((open) => !open); }} disabled={!activeLanes.length} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#176c70] px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50" data-testid="button-create-anpr-demo">
          <ScanLine size={15} /> {captureOpen ? "Đóng nhập mô phỏng" : "Tạo sự kiện mô phỏng"}
        </button>
      </div>
      {notice && <div className="border-b border-[#d8ebe0] bg-[#f2f9f4] px-5 py-3 text-xs text-[#347054]" role="status">{notice}</div>}
      {error && !reviewing && <div className="border-b border-[#efd0c9] bg-[#fff4f0] px-5 py-3 text-xs text-[#934d40]" role="alert">{error}</div>}
      {captureOpen && <div className="grid gap-3 border-b border-[#e4ece9] bg-[#f8fbf9] px-4 py-4 sm:grid-cols-[1.2fr_1fr_.7fr_auto] sm:items-end sm:px-5">
        <label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Biển số đầu vào</span><input value={plate} onChange={(event) => setPlate(event.target.value.toUpperCase())} className={textInputClass()} placeholder="51K-123.45" data-testid="input-anpr-demo-plate" /></label>
        <label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Làn</span><select value={laneCode || activeLanes[0]?.laneCode || ""} onChange={(event) => setLaneCode(event.target.value)} className={textInputClass()}>{activeLanes.map((lane) => <option key={lane.laneCode} value={lane.laneCode}>{lane.laneName} · {lane.laneCode}</option>)}</select></label>
        <label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Độ tin cậy</span><input type="number" min={0} max={100} value={confidence} onChange={(event) => setConfidence(Math.max(0, Math.min(100, Number(event.target.value))))} className={textInputClass()} /></label>
        <button type="button" onClick={saveDemoEvent} disabled={createEvent.isPending || !plate.trim()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#cbdad7] bg-white px-4 text-sm font-semibold text-[#31575a] disabled:opacity-50">{createEvent.isPending ? "Đang ghi…" : "Ghi sự kiện"}</button>
      </div>}
      {eventQuery.isLoading ? <div className="px-5 py-5 text-sm text-[#82918f]">Đang tải sự kiện nhận dạng…</div>
        : eventQuery.isError ? <div className="px-5 py-5"><p className="text-sm text-[#934d40]">Không thể tải sự kiện nhận dạng.</p><button onClick={() => void eventQuery.refetch()} className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-[#31575a]"><RefreshCw size={13} /> Thử lại</button></div>
          : pending.length === 0 ? <div className="px-5 py-5 text-sm text-[#82918f]">Không có sự kiện nào đang chờ duyệt.</div>
            : <div className="divide-y divide-[#edf1ef]">{pending.slice(0, 10).map((event) => <div key={event.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5" data-testid={`anpr-event-${event.id}`}>
              <div>
                <div className="flex flex-wrap items-center gap-2"><strong className="font-mono text-sm tracking-wide text-[#2d4546]">{event.recognizedPlate}</strong><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${event.confidence < 80 ? "bg-[#fff0dc] text-[#8b5b1f]" : "bg-[#e8f4ef] text-[#3f7b66]"}`}>{event.confidence}%</span><span className="rounded-full bg-[#f2f7f5] px-2 py-1 text-[10px] font-semibold text-[#68817c]">Chờ kiểm tra</span></div>
                <p className="mt-1 text-xs text-[#82918f]">{event.providerLabel} · {event.laneCode} · {formatDate(event.capturedAt)}</p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => beginReview(event, "rejected")} className="min-h-9 rounded-lg border border-[#d5e1de] px-3 text-xs font-semibold text-[#57706c]" data-testid={`button-reject-anpr-${event.id}`}>Từ chối</button>
                <button onClick={() => beginReview(event, "accepted")} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#176c70] px-3 text-xs font-semibold text-white" data-testid={`button-review-anpr-${event.id}`}><Check size={13} /> Xác nhận</button>
              </div>
            </div>)}</div>}
    </Panel>
    {reviewing && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#12272a]/55 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setReviewing(null); }}>
      <section className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#dce7e4] bg-[#fffefa] p-5 shadow-2xl" role="dialog" aria-modal="true" aria-label="Duyệt sự kiện nhận dạng">
        <header className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#4b8179]">ANPR / {reviewing.confidence}%</p><h2 className="mt-1 text-lg font-semibold text-[#294346]">{decision === "accepted" ? "Xác nhận biển số và tiếp nhận" : "Từ chối kết quả nhận dạng"}</h2></div><button onClick={() => setReviewing(null)} className="rounded-lg border border-[#d5e1de] p-2 text-[#607976]" aria-label="Đóng"><X size={16} /></button></header>
        <div className="mt-4 rounded-lg bg-[#f2f7f5] p-3"><p className="font-mono text-base font-bold text-[#2d4546]">{reviewing.recognizedPlate}</p><p className="mt-1 text-xs text-[#82918f]">{reviewing.providerLabel}</p>{reviewing.confidence < 80 && <p className="mt-2 text-xs font-semibold text-[#8b5b1f]">Độ tin cậy thấp — cần nhập lại biển số đã đối chiếu.</p>}</div>
        {decision === "accepted" ? <div className="mt-4 space-y-3">
          <label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Biển số đã đối chiếu</span><input autoFocus value={acceptedPlate} onChange={(event) => setAcceptedPlate(event.target.value.toUpperCase())} className={textInputClass()} /></label>
          <label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Loại xe</span><select value={vehicleType} onChange={(event) => { setVehicleType(event.target.value as typeof vehicleType); setWashModelCode(""); }} className={textInputClass()} data-testid="select-anpr-vehicle-type"><option value="motorcycle">Xe máy</option><option value="car">Ô tô</option><option value="commercial">Xe thương mại</option></select></label>
          <label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Wash Model tại site</span><select value={washModelCode || (legacyManualAllowed ? "legacy-manual" : "")} onChange={(event) => setWashModelCode(event.target.value === "legacy-manual" ? "" : event.target.value)} disabled={washModelDecisions.isLoading || washModelDecisions.isError} className={textInputClass()} data-testid="select-anpr-wash-model">
            <option value="">Chọn mô hình khả dụng</option>
            {legacyManualAllowed && <option value="legacy-manual">Quy trình tương thích cũ</option>}
            {(washModelDecisions.data?.models ?? []).map((model) => <option key={model.modelCode} value={model.modelCode} disabled={!model.available}>
              {model.modelName} · {model.modelCode}{model.available ? ` · ${model.activeBayCount} khoang sẵn sàng` : ` · ${model.reasonDetails.map((item) => item.message).join(" ")}`}
            </option>)}
          </select></label>
          {washModelDecisions.isError && <p className="rounded-lg border border-[#efd0c9] bg-[#fff4f0] px-3 py-2 text-xs text-[#934d40]" role="alert">Không tải được quyết định Wash Model của site.</p>}
          {!washModelDecisions.isLoading && !washModelDecisions.isError && !availableWashModels.length && !legacyManualAllowed && <p className="rounded-lg border border-[#e7dfc8] bg-[#faf8ef] px-3 py-2 text-xs text-[#807b5e]">Không có mô hình khả dụng cho loại xe này. Kiểm tra cấu hình site, quyền mô hình, khoang và thiết bị.</p>}
          {admin && <label className="flex items-start gap-2 text-xs text-[#506a68]"><input type="checkbox" checked={updateMaster} onChange={(event) => setUpdateMaster(event.target.checked)} className="mt-0.5" /><span><b>Chủ động cập nhật xe trong master</b><small className="mt-1 block text-[#82918f]">Chỉ ghi khi Super Admin chọn rõ hồ sơ xe và nhập lý do; việc xác nhận ANPR mặc định không sửa master.</small></span></label>}
          {admin && updateMaster && <>
            <label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">ID hồ sơ xe đã xác minh</span><input type="number" min={1} value={vehicleId} onChange={(event) => setVehicleId(event.target.value)} className={textInputClass()} placeholder="Nhập mã xe trong Master Customer & Vehicle" /></label>
            <label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Lý do cập nhật</span><textarea value={masterReason} onChange={(event) => setMasterReason(event.target.value)} className={textInputClass()} rows={2} maxLength={500} placeholder="Ghi căn cứ xác minh biển số" /></label>
          </>}
          <div className="flex items-start gap-2 rounded-lg border border-[#dce7e4] p-3 text-xs text-[#718481]"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-[#4b8179]" />Xác nhận tạo lượt xe mới. Dữ liệu nhận dạng và người duyệt được lưu riêng để truy vết.</div>
        </div> : <label className="mt-4 block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Lý do từ chối</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} className={textInputClass()} rows={3} maxLength={500} placeholder="Biển số không khớp, bị che khuất…" /></label>}
        {error && <p className="mt-3 rounded-lg border border-[#efd0c9] bg-[#fff4f0] px-3 py-2 text-xs text-[#934d40]" role="alert">{error}</p>}
        <div className="mt-5 flex justify-end gap-2"><button onClick={() => setReviewing(null)} className="min-h-10 rounded-lg px-4 text-sm font-semibold text-[#718481]">Hủy</button><button onClick={saveReview} disabled={reviewEvent.isPending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#176c70] px-4 text-sm font-semibold text-white disabled:opacity-50">{reviewEvent.isPending ? "Đang lưu…" : decision === "accepted" ? <><Check size={14} /> Xác nhận</> : "Lưu từ chối"}</button></div>
      </section>
    </div>}
  </>;
}
