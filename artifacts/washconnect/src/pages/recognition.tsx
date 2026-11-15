import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle, Aperture, ArrowDownWideNarrow, BadgeCheck, Camera, Check, ChevronDown,
  CircleHelp, Clock3, Crosshair, FilePlus2, Gauge, History, LoaderCircle, LockKeyhole,
  RefreshCw, Search, Settings2, ShieldCheck, SlidersHorizontal, Sparkles, X,
} from "lucide-react";
import {
  getGetVehicleRecognitionEventQueryKey,
  getGetVehicleRecognitionMetricsQueryKey,
  getGetVehicleRecognitionSettingsQueryKey,
  getListBranchesQueryKey,
  getListRecognitionCompatibleServicesQueryKey,
  getListVehicleRecognitionEventsQueryKey,
  useCreateVehicleRecognitionEvent,
  useGetVehicleRecognitionEvent,
  useGetVehicleRecognitionMetrics,
  useGetVehicleRecognitionSettings,
  useListBranches,
  useListRecognitionCompatibleServices,
  useListVehicleRecognitionEvents,
  useReviewVehicleRecognitionEvent,
  useUpdateVehicleRecognitionSettings,
} from "@workspace/api-client-react";

type EventFilter = "all" | "needs_review" | "confirmed" | "rejected";
type VehicleCategory = "motorcycle" | "car" | "truck" | "bus" | "unknown";

const categoryLabel: Record<VehicleCategory, string> = {
  motorcycle: "Motorcycle", car: "Car", truck: "Truck", bus: "Bus", unknown: "Unknown",
};
const fieldClass = "mt-1.5 w-full rounded-lg border border-[#d5e0dc] bg-[#fbfcf8] px-3 py-2.5 text-sm text-[#18343a] outline-none transition placeholder:text-[#96a5a2] focus:border-[#478c83]";
const buttonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition disabled:pointer-events-none disabled:opacity-50";
const panelClass = "rounded-xl border border-[#d9e3df] bg-[#fbfcf8] shadow-[0_1px_2px_rgba(24,52,58,.04),0_10px_28px_rgba(24,52,58,.035)]";

function formatTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date);
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function asCategory(value?: string | null): VehicleCategory {
  return value === "motorcycle" || value === "car" || value === "truck" || value === "bus" ? value : "unknown";
}

function confidenceLabel(value?: number | null) {
  return value == null ? "Not supplied" : `${Math.round(value)}%`;
}

function statusCopy(status: string) {
  if (status === "needs_review") return "Needs review";
  if (status === "auto_confirmed") return "Auto-confirmed";
  if (status === "rejected") return "Rejected";
  return "Confirmed";
}

function Metric({ label, value, note, color = "text-[#18343a]" }: { label: string; value: string | number; note: string; color?: string }) {
  return (
    <div className="min-w-0 border-l border-[#d9e3df] pl-4 first:border-0 first:pl-0">
      <p className="text-[10px] font-bold uppercase tracking-[.13em] text-[#71817e]">{label}</p>
      <p className={`mt-1 font-mono text-[25px] font-semibold leading-none tracking-[-.06em] ${color}`}>{value}</p>
      <p className="mt-2 text-[11px] leading-snug text-[#778682]">{note}</p>
    </div>
  );
}

function ConfidenceBadge({ band }: { band: string }) {
  const style = band === "high"
    ? "border-[#b8d8c9] bg-[#e8f3eb] text-[#27664a]"
    : band === "medium"
      ? "border-[#ebd9a9] bg-[#fbf3dc] text-[#876622]"
      : band === "low"
        ? "border-[#eac4b3] bg-[#fbebe4] text-[#a24b2b]"
        : "border-[#d9e3df] bg-[#eef2ef] text-[#667772]";
  return <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-bold uppercase tracking-[.08em] ${style}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{band} confidence</span>;
}

export default function RecognitionPage() {
  const queryClient = useQueryClient();
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey() } });
  const branches = branchesQuery.data ?? [];
  const [branchChoice, setBranchChoice] = useState("");
  const branchId = branchChoice ? Number(branchChoice) : branches[0]?.id ?? 0;
  const [filter, setFilter] = useState<EventFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [notice, setNotice] = useState("");

  const eventParams = useMemo(() => ({
    ...(branchId > 0 ? { branchId } : {}),
    ...(filter !== "all" ? { status: filter } : {}),
    ...(search.trim() ? { q: search.trim() } : {}),
    limit: 50,
  }), [branchId, filter, search]);
  const eventsQuery = useListVehicleRecognitionEvents(eventParams, {
    query: { queryKey: getListVehicleRecognitionEventsQueryKey(eventParams), enabled: branchId > 0 },
  });
  const metricParams = useMemo(() => branchId > 0 ? { branchId } : {}, [branchId]);
  const metricsQuery = useGetVehicleRecognitionMetrics(metricParams, {
    query: { queryKey: getGetVehicleRecognitionMetricsQueryKey(metricParams), enabled: branchId > 0 },
  });
  const detailQuery = useGetVehicleRecognitionEvent(selectedId ?? 0, {
    query: { queryKey: getGetVehicleRecognitionEventQueryKey(selectedId ?? 0), enabled: selectedId !== null },
  });
  const record = detailQuery.data ?? eventsQuery.data?.find((item) => item.id === selectedId) ?? null;
  const category = asCategory(record?.confirmedVehicleCategory ?? record?.vehicleCategory);
  const resolvedType = record?.confirmedVehicleType ?? record?.vehicleType ?? undefined;
  const compatibleParams = useMemo(() => ({
    branchId: branchId || 0,
    vehicleCategory: category,
    ...(resolvedType ? { vehicleType: resolvedType } : {}),
  }), [branchId, category, resolvedType]);
  const compatibleQuery = useListRecognitionCompatibleServices(compatibleParams, {
    query: { queryKey: getListRecognitionCompatibleServicesQueryKey(compatibleParams), enabled: Boolean(record && branchId > 0) },
  });
  const settingsParams = useMemo(() => ({ branchId: branchId || 0 }), [branchId]);
  const settingsQuery = useGetVehicleRecognitionSettings(settingsParams, {
    query: { queryKey: getGetVehicleRecognitionSettingsQueryKey(settingsParams), enabled: branchId > 0 },
  });
  const settings = settingsQuery.data;

  const createEvent = useCreateVehicleRecognitionEvent();
  const reviewEvent = useReviewVehicleRecognitionEvent();
  const updateSettings = useUpdateVehicleRecognitionSettings();

  const [correction, setCorrection] = useState({
    plate: "", category: "unknown" as VehicleCategory, vehicleType: "", color: "", brand: "", model: "",
  });
  useEffect(() => {
    if (!record) return;
    setCorrection({
      plate: record.confirmedPlateNumber ?? record.plateNumber ?? "",
      category: asCategory(record.confirmedVehicleCategory ?? record.vehicleCategory),
      vehicleType: record.confirmedVehicleType ?? record.vehicleType ?? "",
      color: record.confirmedVehicleColor ?? record.vehicleColor ?? "",
      brand: record.confirmedVehicleBrand ?? record.vehicleBrand ?? "",
      model: record.confirmedVehicleModel ?? record.vehicleModel ?? "",
    });
  }, [record?.id, record?.reviewStatus, record?.confirmedPlateNumber, record?.confirmedVehicleCategory, record?.confirmedVehicleType, record?.confirmedVehicleColor, record?.confirmedVehicleBrand, record?.confirmedVehicleModel]);

  const [thresholds, setThresholds] = useState({ high: 90, medium: 70, calibrated: false, notes: "", autoConfirm: false });
  useEffect(() => {
    if (!settings) return;
    setThresholds({
      high: settings.highConfidenceThreshold,
      medium: settings.mediumConfidenceThreshold,
      calibrated: settings.isCalibrated,
      notes: settings.calibrationNotes ?? "",
      autoConfirm: settings.autoConfirmEnabled,
    });
  }, [settings?.branchId, settings?.highConfidenceThreshold, settings?.mediumConfidenceThreshold, settings?.isCalibrated, settings?.calibrationNotes, settings?.autoConfirmEnabled]);

  useEffect(() => {
    const rows = eventsQuery.data ?? [];
    if (selectedId !== null && rows.some((item) => item.id === selectedId)) return;
    if (selectedId === null && rows.length > 0) setSelectedId(rows[0].id);
  }, [eventsQuery.data, selectedId]);

  const metrics = metricsQuery.data;
  const invalidateRecognition = (id?: number) => {
    queryClient.invalidateQueries({ queryKey: getListVehicleRecognitionEventsQueryKey(eventParams) });
    queryClient.invalidateQueries({ queryKey: getGetVehicleRecognitionMetricsQueryKey(metricParams) });
    if (id != null) queryClient.invalidateQueries({ queryKey: getGetVehicleRecognitionEventQueryKey(id) });
  };

  function submitCorrection(status: "confirmed" | "rejected") {
    if (!record) return;
    reviewEvent.mutate({
      id: record.id,
      data: {
        reviewStatus: status,
        ...(status === "confirmed" ? {
          confirmedPlateNumber: correction.plate.trim() || null,
          confirmedVehicleCategory: correction.category,
          confirmedVehicleType: correction.vehicleType.trim() || null,
          confirmedVehicleColor: correction.color.trim() || null,
          confirmedVehicleBrand: correction.brand.trim() || null,
          confirmedVehicleModel: correction.model.trim() || null,
        } : {}),
      },
    }, {
      onSuccess: () => {
        setNotice(status === "confirmed" ? "Review saved. The corrected identification is now part of the event history." : "Record rejected and saved to review history.");
        invalidateRecognition(record.id);
      },
    });
  }

  function submitSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branchId) return;
    if (thresholds.high < thresholds.medium) {
      setNotice("High confidence threshold must be greater than or equal to medium.");
      return;
    }
    if (thresholds.autoConfirm && (!thresholds.calibrated || !thresholds.notes.trim())) {
      setNotice("Calibration notes are required before auto-confirm can be enabled.");
      return;
    }
    updateSettings.mutate({
      params: { branchId },
      data: {
        highConfidenceThreshold: thresholds.high,
        mediumConfidenceThreshold: thresholds.medium,
        isCalibrated: thresholds.calibrated,
        calibrationNotes: thresholds.notes.trim() || null,
        autoConfirmEnabled: thresholds.autoConfirm,
      },
    }, {
      onSuccess: () => {
        setNotice("Branch confidence policy saved.");
        queryClient.invalidateQueries({ queryKey: getGetVehicleRecognitionSettingsQueryKey(settingsParams) });
      },
    });
  }

  function submitManualRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branchId) return;
    const form = new FormData(event.currentTarget);
    const plate = String(form.get("plate") ?? "").trim();
    const confidenceValue = String(form.get("plateConfidence") ?? "");
    const vehicleConfidenceValue = String(form.get("vehicleConfidence") ?? "");
    const now = new Date().toISOString();
    createEvent.mutate({
      data: {
        branchId,
        cameraId: "manual-entry",
        capturedAt: now,
        plateNumber: plate || null,
        plateConfidence: confidenceValue ? Number(confidenceValue) : null,
        vehicleCategory: String(form.get("category") || "unknown") as VehicleCategory,
        vehicleType: String(form.get("vehicleType") || "").trim() || null,
        vehicleColor: String(form.get("color") || "").trim() || null,
        vehicleBrand: String(form.get("brand") || "").trim() || null,
        vehicleModel: String(form.get("model") || "").trim() || null,
        vehicleConfidence: vehicleConfidenceValue ? Number(vehicleConfidenceValue) : null,
      },
    }, {
      onSuccess: (created) => {
        setShowCreate(false);
        setSelectedId(created.id);
        setFilter("all");
        setNotice("Manual recognition record created.");
        invalidateRecognition(created.id);
      },
    });
  }

  const rows = eventsQuery.data ?? [];
  const filteredCount = rows.length;
  const apiError = eventsQuery.isError || metricsQuery.isError || branchesQuery.isError;

  return (
    <div className="wc-module min-h-full space-y-5 pb-10">
      <header className="wc-enter flex flex-col gap-4 border-b border-[#d9e3df] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="wc-eyebrow flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em]">
            <Crosshair className="h-3.5 w-3.5" /> Vehicle intelligence <span className="text-[#a3b0aa]">/</span> Branch operations
          </div>
          <h1 className="mt-2 text-[clamp(1.8rem,3vw,2.55rem)] font-semibold leading-none tracking-[-.055em]">Vehicle recognition</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#697b78]">Reconcile the arrival, review the identification, then offer only services that fit.</p>
        </div>
        <div className="wc-header-actions flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="sr-only" htmlFor="recognition-branch">Active branch</label>
          <div className="relative">
            <select id="recognition-branch" className={`${fieldClass} mt-0 min-w-[218px] appearance-none pr-9`} value={branchChoice || (branches[0]?.id ?? "")} onChange={(event) => { setBranchChoice(event.target.value); setSelectedId(null); }} disabled={!branches.length}>
              {branches.length === 0 && <option value="">No branch available</option>}
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[#72827d]" />
          </div>
          <button type="button" onClick={() => setShowCreate(true)} disabled={!branchId} className={`${buttonClass} bg-[#176b68] text-white shadow-sm hover:bg-[#105653]`}>
            <FilePlus2 className="h-4 w-4" /> Add manual record
          </button>
        </div>
      </header>

      {notice && (
        <div role="status" className="wc-enter flex items-start justify-between gap-3 rounded-lg border border-[#b7d8cc] bg-[#e8f3eb] px-4 py-3 text-sm text-[#285f4a]">
          <span className="flex items-center gap-2"><BadgeCheck className="h-4 w-4 shrink-0" />{notice}</span>
          <button type="button" aria-label="Dismiss message" className="rounded p-0.5 hover:bg-[#d9eade]" onClick={() => setNotice("")}><X className="h-4 w-4" /></button>
        </div>
      )}
      {apiError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-[#eac4b3] bg-[#fbebe4] px-4 py-3 text-sm text-[#8e442d]">
          <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4" />Some recognition data could not be loaded. Your saved records have not been changed.</span>
          <button type="button" onClick={() => { void eventsQuery.refetch(); void metricsQuery.refetch(); void branchesQuery.refetch(); }} className={`${buttonClass} min-h-8 border border-[#e2b49f] bg-[#fff9f5] px-2.5 text-xs text-[#8e442d]`}><RefreshCw className="h-3.5 w-3.5" /> Retry</button>
        </div>
      )}

      <section className={`${panelClass} wc-enter-delay grid grid-cols-2 gap-y-5 p-4 sm:grid-cols-3 lg:grid-cols-6 lg:gap-0 lg:px-5`} aria-label="Recognition summary">
        {metricsQuery.isLoading ? (
          <>
            {["a", "b", "c", "d", "e", "f"].map((key) => <div key={key} className="animate-pulse border-l border-[#d9e3df] pl-4 first:border-0 first:pl-0"><div className="h-2 w-20 rounded bg-[#e7ede9]" /><div className="mt-3 h-7 w-12 rounded bg-[#e7ede9]" /><div className="mt-2 h-2 w-24 rounded bg-[#edf1ee]" /></div>)}
          </>
        ) : (
          <>
            <Metric label="Arrivals today" value={metrics?.totalToday ?? "—"} note="Recognition records" />
            <Metric label="Needs review" value={metrics?.needsReview ?? "—"} note="Human check required" color={(metrics?.needsReview ?? 0) > 0 ? "text-[#a24b2b]" : undefined} />
            <Metric label="Confirmed" value={metrics?.confirmedToday ?? "—"} note="Today, this branch" color="text-[#27664a]" />
            <Metric label="Rejected" value={metrics?.rejectedToday ?? "—"} note="Today, this branch" />
            <Metric label="Low confidence" value={metrics?.lowConfidenceToday ?? "—"} note="Visible for review" color="text-[#a24b2b]" />
            <Metric label="Correction rate" value={metrics ? `${Number(metrics.correctionRate).toFixed(1)}%` : "—"} note="Human-correction proxy" />
          </>
        )}
      </section>
      <p className="-mt-3 flex items-center gap-1.5 px-1 text-[11px] text-[#7b8985]"><CircleHelp className="h-3.5 w-3.5" />Correction rate indicates human corrections in this workflow; it is not a measure of model accuracy.</p>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(300px,.88fr)_minmax(420px,1.38fr)]">
        <section className={`${panelClass} overflow-hidden`} aria-label="Recognition queue and history">
          <div className="border-b border-[#e0e8e4] p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2"><History className="h-4 w-4 text-[#176b68]" /><h2 className="text-sm font-bold">Recognition queue</h2></div>
                <p className="mt-1 text-xs text-[#7a8985]">{filteredCount} {filteredCount === 1 ? "record" : "records"} · latest first</p>
              </div>
              <button type="button" aria-label="Refresh recognition queue" onClick={() => { void eventsQuery.refetch(); void metricsQuery.refetch(); }} className="rounded-lg border border-[#dce5e0] p-2 text-[#617571] transition hover:bg-[#eef4ef]"><RefreshCw className={`h-4 w-4 ${eventsQuery.isFetching ? "animate-spin" : ""}`} /></button>
            </div>
            <div className="relative mt-4">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#85938f]" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search plate or vehicle" aria-label="Search recognition records" className={`${fieldClass} mt-0 pl-9`} />
            </div>
            <div className="mt-3 flex gap-1 overflow-x-auto pb-0.5" role="group" aria-label="Filter records">
              {(["all", "needs_review", "confirmed", "rejected"] as const).map((item) => (
                <button key={item} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)} className={`shrink-0 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition ${filter === item ? "bg-[#dcece5] text-[#205e50]" : "text-[#71817c] hover:bg-[#f1f5f1]"}`}>
                  {item === "all" ? "All records" : statusCopy(item)}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-[600px] overflow-y-auto">
            {eventsQuery.isLoading ? (
              <div className="space-y-3 p-4" aria-label="Loading recognition records">
                {[0, 1, 2, 3].map((index) => <div key={index} className="animate-pulse rounded-lg border border-[#e5ece8] p-3"><div className="h-3 w-28 rounded bg-[#e7ede9]" /><div className="mt-3 h-2.5 w-40 rounded bg-[#edf1ee]" /><div className="mt-3 h-2 w-24 rounded bg-[#edf1ee]" /></div>)}
              </div>
            ) : rows.length ? rows.map((item) => {
              const active = item.id === selectedId;
              const plate = item.confirmedPlateNumber ?? item.plateNumber;
              const vehicle = [item.confirmedVehicleColor ?? item.vehicleColor, item.confirmedVehicleBrand ?? item.vehicleBrand, item.confirmedVehicleModel ?? item.vehicleModel].filter(Boolean).join(" ");
              return (
                <button type="button" key={item.id} onClick={() => setSelectedId(item.id)} aria-current={active ? "true" : undefined} className={`block w-full border-b border-[#edf1ee] px-4 py-3.5 text-left transition ${active ? "border-l-[3px] border-l-[#176b68] bg-[#eef5f0]" : "border-l-[3px] border-l-transparent hover:bg-[#f6f8f4]"}`}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold tracking-[.06em]">{plate || "Plate unavailable"}</span>
                        {item.source === "manual" && <span className="rounded bg-[#edf0e8] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#65716a]">Manual</span>}
                      </span>
                      <span className="mt-1 block truncate text-xs text-[#71817c]">{vehicle || categoryLabel[asCategory(item.confirmedVehicleCategory ?? item.vehicleCategory)]}</span>
                    </span>
                    <ConfidenceBadge band={item.confidenceBand} />
                  </span>
                  <span className="mt-3 flex items-center justify-between gap-2 text-[10px] text-[#84918d]">
                    <span className="flex items-center gap-1"><Clock3 className="h-3 w-3" />{formatTime(item.capturedAt)} · {item.branchName || "Branch"}</span>
                    <span className={`font-semibold ${item.reviewStatus === "needs_review" ? "text-[#a24b2b]" : "text-[#71817c]"}`}>{statusCopy(item.reviewStatus)}</span>
                  </span>
                </button>
              );
            }) : (
              <div className="px-6 py-12 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#dce6df] bg-[#f0f5f0] text-[#62837a]"><Aperture className="h-5 w-5" /></div>
                <h3 className="mt-4 text-sm font-semibold text-[#294247]">{search || filter !== "all" ? "No matching records" : "No recognition records yet"}</h3>
                <p className="mx-auto mt-2 max-w-[250px] text-xs leading-relaxed text-[#7b8985]">
                  {search || filter !== "all" ? "Adjust the search or queue filter to see other records." : "No camera or vision provider is connected. This queue will populate when a real integration sends events."}
                </p>
                {!search && filter === "all" && <button type="button" onClick={() => setShowCreate(true)} className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#176b68] hover:underline"><FilePlus2 className="h-3.5 w-3.5" />Create a manual record</button>}
              </div>
            )}
          </div>
          <div className="border-t border-[#e0e8e4] bg-[#f6f8f4] px-4 py-2.5 text-[10px] text-[#7d8985]">
            {metrics ? `${metrics.correctedToday} corrections logged today` : "Event history is served by the recognition API."}
          </div>
        </section>

        <div className="space-y-5">
          <section className={`${panelClass} overflow-hidden`}>
            <div className="flex flex-col gap-3 border-b border-[#e0e8e4] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2"><SlidersHorizontal className="h-4 w-4 text-[#176b68]" /><h2 className="text-sm font-bold">Record review</h2></div>
              {record && <div className="flex flex-wrap items-center gap-2"><ConfidenceBadge band={record.confidenceBand} /><span className="font-mono text-[10px] text-[#82908a]">EVENT {record.id}</span></div>}
            </div>
            {record ? (
              <>
                {detailQuery.isFetching && <div className="h-0.5 animate-pulse bg-[#73aaa0]" aria-label="Refreshing record details" />}
                <div className="grid gap-4 p-4 md:grid-cols-[.78fr_1.22fr]">
                  <div className="relative flex min-h-[170px] flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed border-[#cbd9d2] bg-[#eef3ee] px-5 py-4 text-center">
                    {record.snapshotUrl ? (
                      <img src={record.snapshotUrl} alt={`Vehicle snapshot for event ${record.id}`} className="absolute inset-0 h-full w-full object-cover" />
                    ) : (
                      <>
                        <div className="absolute inset-3 rounded border border-[#d0ddd5]" />
                        <div className="absolute left-1/2 top-3 bottom-3 border-l border-dashed border-[#d0ddd5]" />
                        <div className="absolute left-3 right-3 top-1/2 border-t border-dashed border-[#d0ddd5]" />
                        <Camera className="relative h-6 w-6 text-[#829a8e]" />
                        <p className="relative mt-2 text-xs font-semibold text-[#596e65]">No image attached</p>
                        <p className="relative mt-1 max-w-[190px] text-[10px] leading-relaxed text-[#81908a]">A vehicle snapshot will appear here when supplied by an integration.</p>
                      </>
                    )}
                    <span className="absolute bottom-2 left-2 rounded bg-[#18343a]/80 px-2 py-1 font-mono text-[9px] text-white">{record.cameraId || "MANUAL ENTRY"}</span>
                  </div>
                  <div className="min-w-0 space-y-3">
                    <div className="rounded-lg border border-[#dce6df] bg-[#f8faf6] p-3">
                      <div className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.12em] text-[#71817c]"><Aperture className="h-3.5 w-3.5 text-[#c75b35]" /> ANPR plate read</span><span className="font-mono text-xs font-semibold">{confidenceLabel(record.plateConfidence)}</span></div>
                      <p className="mt-2 font-mono text-xl font-semibold tracking-[.12em]">{record.plateNumber || "No plate detected"}</p>
                      <p className="mt-1 text-[10px] text-[#82908a]">{record.source === "manual" ? "Entered manually" : "Plate and confidence reported separately"}</p>
                    </div>
                    <div className="rounded-lg border border-[#dce6df] bg-[#f8faf6] p-3">
                      <div className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.12em] text-[#71817c]"><Gauge className="h-3.5 w-3.5 text-[#176b68]" /> Vision vehicle read</span><span className="font-mono text-xs font-semibold">{confidenceLabel(record.vehicleConfidence)}</span></div>
                      <p className="mt-2 text-sm font-semibold">{[record.vehicleColor, record.vehicleBrand, record.vehicleModel].filter(Boolean).join(" ") || "Vehicle details unavailable"}</p>
                      <p className="mt-1 text-[10px] text-[#82908a]">{categoryLabel[asCategory(record.vehicleCategory)]}{record.vehicleType ? ` · ${record.vehicleType}` : ""}</p>
                    </div>
                  </div>
                </div>
                <div className="mx-4 flex items-center gap-3 border-y border-[#e3eae5] py-3">
                  <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#dcece5] text-[#176b68]"><ArrowDownWideNarrow className="h-4 w-4" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#74847f]">Merged identification</p>
                    <p className="mt-0.5 truncate text-sm font-semibold">{record.confirmedPlateNumber ?? record.plateNumber ?? "Plate pending"} <span className="font-normal text-[#86938d]">·</span> {[record.confirmedVehicleColor ?? record.vehicleColor, record.confirmedVehicleBrand ?? record.vehicleBrand, record.confirmedVehicleModel ?? record.vehicleModel].filter(Boolean).join(" ") || categoryLabel[asCategory(record.confirmedVehicleCategory ?? record.vehicleCategory)]}</p>
                  </div>
                  <ConfidenceBadge band={record.confidenceBand} />
                </div>
                <div className="space-y-3 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-[.1em] text-[#506763]">Confirm or correct</h3>
                    {record.reviewedAt && <span className="text-[10px] text-[#84918d]">Last reviewed {formatDate(record.reviewedAt)}{record.reviewerName ? ` · ${record.reviewerName}` : ""}</span>}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Plate number<input value={correction.plate} onChange={(event) => setCorrection((previous) => ({ ...previous, plate: event.target.value.toUpperCase() }))} className={`${fieldClass} font-mono text-sm uppercase tracking-wider`} aria-label="Corrected plate number" /></label>
                    <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Vehicle category<select value={correction.category} onChange={(event) => setCorrection((previous) => ({ ...previous, category: event.target.value as VehicleCategory }))} className={fieldClass} aria-label="Corrected vehicle category">{Object.entries(categoryLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
                    <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Vehicle type<input value={correction.vehicleType} onChange={(event) => setCorrection((previous) => ({ ...previous, vehicleType: event.target.value }))} className={fieldClass} placeholder="e.g. sedan" aria-label="Corrected vehicle type" /></label>
                    <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Color<input value={correction.color} onChange={(event) => setCorrection((previous) => ({ ...previous, color: event.target.value }))} className={fieldClass} placeholder="Color" aria-label="Corrected vehicle color" /></label>
                    <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Brand<input value={correction.brand} onChange={(event) => setCorrection((previous) => ({ ...previous, brand: event.target.value }))} className={fieldClass} placeholder="Brand" aria-label="Corrected vehicle brand" /></label>
                    <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Model<input value={correction.model} onChange={(event) => setCorrection((previous) => ({ ...previous, model: event.target.value }))} className={fieldClass} placeholder="Model" aria-label="Corrected vehicle model" /></label>
                  </div>
                  {reviewEvent.isError && <p role="alert" className="flex items-center gap-1.5 text-xs text-[#a24b2b]"><AlertCircle className="h-3.5 w-3.5" />Could not save this review. Check the fields and try again.</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e5ece8] pt-3">
                    <span className="text-[10px] text-[#84918d]">Captured {formatDate(record.capturedAt)} · {record.branchName || "Selected branch"}</span>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => submitCorrection("rejected")} disabled={reviewEvent.isPending || record.reviewStatus === "rejected"} className={`${buttonClass} min-h-9 border border-[#e4c5b7] bg-[#fff9f6] px-3 text-xs text-[#9c4b31] hover:bg-[#fbebe4]`}>{reviewEvent.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}Reject</button>
                      <button type="button" onClick={() => submitCorrection("confirmed")} disabled={reviewEvent.isPending || record.reviewStatus === "rejected"} className={`${buttonClass} min-h-9 bg-[#176b68] px-3 text-xs text-white hover:bg-[#105653]`}>{reviewEvent.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Save review</button>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex min-h-[245px] flex-col items-center justify-center px-6 py-10 text-center">
                <div className="grid h-12 w-12 place-items-center rounded-xl bg-[#eef4ef] text-[#61867b]"><Crosshair className="h-5 w-5" /></div>
                <p className="mt-4 text-sm font-semibold">Select a recognition record</p>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#7c8985]">ANPR and vision readings remain distinct here; corrections are submitted to the review API and retained in the event history.</p>
              </div>
            )}
          </section>

          <section className={`${panelClass} overflow-hidden`}>
            <div className="flex items-start justify-between gap-4 border-b border-[#e0e8e4] px-4 py-3.5">
              <div><div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-[#c75b35]" /><h2 className="text-sm font-bold">Compatible services</h2></div><p className="mt-1 text-xs text-[#7a8984]">Filtered by the current vehicle and branch</p></div>
              {record && <span className="rounded-md bg-[#eef4ef] px-2 py-1 text-[10px] font-semibold text-[#537068]">{categoryLabel[category]}</span>}
            </div>
            {!record ? (
              <div className="flex items-center gap-3 px-4 py-5 text-xs text-[#788783]"><LockKeyhole className="h-4 w-4 shrink-0 text-[#82978d]" />Select a vehicle record before looking up services.</div>
            ) : compatibleQuery.isLoading ? (
              <div className="space-y-2 p-4">{[1, 2].map((n) => <div key={n} className="h-14 animate-pulse rounded-lg bg-[#edf2ed]" />)}</div>
            ) : compatibleQuery.isError ? (
              <div role="alert" className="flex items-center justify-between gap-3 p-4 text-xs text-[#9c4b31]"><span>Compatible services could not be loaded.</span><button type="button" onClick={() => void compatibleQuery.refetch()} className="font-semibold underline">Retry</button></div>
            ) : compatibleQuery.data?.length ? (
              <div className="divide-y divide-[#edf1ee]">
                {compatibleQuery.data.map((service) => <div key={service.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0"><div className="flex items-center gap-2"><span className="font-mono text-[9px] font-semibold text-[#71817c]">{service.code}</span><h3 className="truncate text-sm font-semibold">{service.name}</h3></div><p className="mt-1 line-clamp-1 text-xs text-[#7a8984]">{service.description}</p><div className="mt-2 flex gap-1.5">{service.modes.map((mode) => <span key={mode} className="rounded bg-[#eef3ee] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#61756d]">{mode.replace("_", " ")}</span>)}</div></div>
                  <span className="shrink-0 font-mono text-sm font-semibold text-[#176b68]">{new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(service.price)}</span>
                </div>)}
              </div>
            ) : <div className="px-4 py-6 text-center text-xs text-[#7b8985]">No compatible services were returned for this vehicle at this branch.</div>}
          </section>
        </div>
      </div>

      <section className={`${panelClass} overflow-hidden`}>
        <div className="flex flex-col gap-3 border-b border-[#e0e8e4] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div><div className="flex items-center gap-2"><Settings2 className="h-4 w-4 text-[#176b68]" /><h2 className="text-sm font-bold">Branch confidence policy</h2></div><p className="mt-1 text-xs text-[#7a8984]">Thresholds apply only to {branches.find((branch) => branch.id === branchId)?.name || "the selected branch"}.</p></div>
          {settings && <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-[.08em] ${settings.isCalibrated ? "bg-[#e8f3eb] text-[#27664a]" : "bg-[#fbf3dc] text-[#876622]"}`}><span className={`h-1.5 w-1.5 rounded-full ${settings.isCalibrated ? "bg-[#38845f]" : "bg-[#bc933a]"}`} />{settings.isCalibrated ? "Calibrated" : "Calibration needed"}</span>}
        </div>
        {settingsQuery.isLoading ? <div className="grid gap-4 p-4 md:grid-cols-3"><div className="h-24 animate-pulse rounded-lg bg-[#edf2ed]" /><div className="h-24 animate-pulse rounded-lg bg-[#edf2ed]" /><div className="h-24 animate-pulse rounded-lg bg-[#edf2ed]" /></div> : settingsQuery.isError ? (
          <div className="flex items-center justify-between gap-3 p-4 text-xs text-[#9c4b31]"><span>Branch confidence settings could not be loaded.</span><button type="button" onClick={() => void settingsQuery.refetch()} className="font-semibold underline">Retry</button></div>
        ) : settings ? (
          <form onSubmit={submitSettings} className="grid gap-x-6 gap-y-5 p-4 lg:grid-cols-[1.1fr_1fr_1fr]">
            <div className="space-y-4">
              <label className="block text-xs font-semibold text-[#536963]">High confidence threshold <span className="float-right font-mono text-[#176b68]">{thresholds.high}%</span>
                <input type="range" min="50" max="100" step="1" value={thresholds.high} onChange={(event) => setThresholds((previous) => ({ ...previous, high: Number(event.target.value) }))} className="mt-3 block w-full accent-[#176b68]" aria-label="High confidence threshold" />
              </label>
              <label className="block text-xs font-semibold text-[#536963]">Medium confidence threshold <span className="float-right font-mono text-[#176b68]">{thresholds.medium}%</span>
                <input type="range" min="0" max="99" step="1" value={thresholds.medium} onChange={(event) => setThresholds((previous) => ({ ...previous, medium: Number(event.target.value) }))} className="mt-3 block w-full accent-[#176b68]" aria-label="Medium confidence threshold" />
              </label>
              <p className="text-[10px] leading-relaxed text-[#7b8985]">Medium and low confidence records stay visibly reviewable. High confidence alone does not auto-confirm.</p>
            </div>
            <div className="space-y-3">
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[#e0e8e4] bg-[#f8faf6] p-3">
                <input type="checkbox" checked={thresholds.calibrated} onChange={(event) => setThresholds((previous) => ({ ...previous, calibrated: event.target.checked, autoConfirm: event.target.checked ? previous.autoConfirm : false }))} className="mt-0.5 h-4 w-4 accent-[#176b68]" />
                <span><span className="block text-xs font-semibold">Branch calibration complete</span><span className="mt-1 block text-[10px] leading-relaxed text-[#7a8984]">Only enable after the branch has calibrated and reviewed its setup.</span></span>
              </label>
              <label className="block text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Calibration notes <textarea value={thresholds.notes} onChange={(event) => setThresholds((previous) => ({ ...previous, notes: event.target.value }))} rows={3} className={`${fieldClass} resize-y text-xs normal-case tracking-normal`} placeholder="Describe calibration conditions and sign-off" /></label>
            </div>
            <div className="flex flex-col justify-between gap-4">
              <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${thresholds.calibrated && thresholds.notes.trim() ? "border-[#c9ddd1] bg-[#f2f8f2]" : "border-[#e0e8e4] bg-[#f5f6f2]"}`}>
                <input type="checkbox" checked={thresholds.autoConfirm} disabled={!thresholds.calibrated || !thresholds.notes.trim()} onChange={(event) => setThresholds((previous) => ({ ...previous, autoConfirm: event.target.checked }))} className="mt-0.5 h-4 w-4 accent-[#176b68] disabled:opacity-50" />
                <span><span className="flex items-center gap-1.5 text-xs font-semibold"><ShieldCheck className="h-3.5 w-3.5 text-[#176b68]" />Allow high-confidence auto-confirm</span><span className="mt-1 block text-[10px] leading-relaxed text-[#7a8984]">Requires calibration and written notes. The API enforces this safeguard too.</span></span>
              </label>
              <div className="flex items-end justify-between gap-3">
                <p className="text-[10px] text-[#8a9691]">{settings.updatedAt ? `Updated ${formatDate(settings.updatedAt)}` : ""}</p>
                <button type="submit" disabled={updateSettings.isPending} className={`${buttonClass} bg-[#183f43] text-white hover:bg-[#123438]`}>{updateSettings.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Save policy</button>
              </div>
              {updateSettings.isError && <p role="alert" className="text-xs text-[#a24b2b]">Settings were not saved. Review calibration notes and thresholds.</p>}
            </div>
          </form>
        ) : (
          <div className="flex items-center gap-3 p-4 text-xs text-[#7b8985]"><CircleHelp className="h-4 w-4" />No branch settings available yet.</div>
        )}
      </section>
      <p className="flex items-center gap-1.5 px-1 text-[10px] text-[#86928e]"><LockKeyhole className="h-3 w-3" />Recognition is integration-ready. No live camera or external computer-vision provider is currently connected.</p>

      {showCreate && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-[#102628]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCreate(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="manual-record-title" className="wc-enter max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-[#d9e3df] bg-[#fbfcf8] shadow-[0_24px_80px_rgba(13,38,39,.22)] sm:rounded-2xl">
            <div className="flex items-start justify-between border-b border-[#e0e8e4] px-5 py-4">
              <div><p className="wc-eyebrow text-[10px] font-bold uppercase tracking-[.16em]">Manual record · {branches.find((branch) => branch.id === branchId)?.name}</p><h2 id="manual-record-title" className="mt-1 text-lg font-semibold tracking-tight">Add a vehicle observation</h2><p className="mt-1 text-xs text-[#7a8984]">This creates a real manual event, not a camera detection.</p></div>
              <button type="button" aria-label="Close manual record form" onClick={() => setShowCreate(false)} className="rounded-lg p-2 text-[#6e7e79] hover:bg-[#edf2ed]"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={submitManualRecord} className="space-y-4 p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Plate number<input name="plate" maxLength={20} className={`${fieldClass} font-mono uppercase tracking-wider`} placeholder="Optional" /></label>
                <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Vehicle category<select name="category" defaultValue="unknown" className={fieldClass}>{Object.entries(categoryLabel).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
                <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Vehicle type<input name="vehicleType" className={fieldClass} placeholder="e.g. sedan, SUV" /></label>
                <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Color<input name="color" className={fieldClass} placeholder="Vehicle color" /></label>
                <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Brand<input name="brand" className={fieldClass} placeholder="Vehicle make" /></label>
                <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Model<input name="model" className={fieldClass} placeholder="Vehicle model" /></label>
                <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">ANPR confidence %<input name="plateConfidence" type="number" min="0" max="100" step="1" className={fieldClass} placeholder="Not available" /></label>
                <label className="text-[10px] font-bold uppercase tracking-[.08em] text-[#71817c]">Vision confidence %<input name="vehicleConfidence" type="number" min="0" max="100" step="1" className={fieldClass} placeholder="Not available" /></label>
              </div>
              {createEvent.isError && <p role="alert" className="flex items-center gap-2 text-xs text-[#a24b2b]"><AlertCircle className="h-4 w-4" />Could not create this record. Check required fields and try again.</p>}
              <div className="flex justify-end gap-2 border-t border-[#e5ece8] pt-4">
                <button type="button" onClick={() => setShowCreate(false)} className={`${buttonClass} border border-[#d9e3df] text-[#566b65] hover:bg-[#f0f4ef]`}>Cancel</button>
                <button type="submit" disabled={createEvent.isPending} className={`${buttonClass} bg-[#176b68] text-white hover:bg-[#105653]`}>{createEvent.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <FilePlus2 className="h-4 w-4" />}Create record</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
