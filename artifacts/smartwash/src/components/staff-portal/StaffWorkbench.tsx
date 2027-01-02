import { useMemo, useState } from "react";
import { counterPrice, useCounterDiscount } from "@workspace/station-ui";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  getGetMeQueryKey,
  getGetOperationVisitWorkflowQueryKey,
  getGetOperationLocationContextQueryKey,
  getListBranchCustomersQueryKey,
  getListBranchesQueryKey,
  getListEligibleCustomerPackagesQueryKey,
  getListOperationServicesQueryKey,
  getListOperationVisitsQueryKey,
  getListAnprEventsQueryKey,
  serverMessage,
  useApplyOperationVisitAction,
  useConfirmOperationOrder,
  useCreateAnprEvent,
  useCreateOperationVisit,
  useGetMe,
  useGetOperationVisitWorkflow,
  useGetOperationLocationContext,
  useListBranches,
  useListBranchCustomers,
  useListEligibleCustomerPackages,
  useListOperationServices,
  useListOperationVisits,
  useListAnprEvents,
  useReviewAnprEvent,
  useUpdateOperationVisit,
} from "@workspace/api-client-react";
import type { AnprEvent, OperationVisit, OperationVisitActionInput } from "@workspace/api-client-react";
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, Check, CheckCircle2, ChevronDown, CircleDot,
  ClipboardCheck, Clock3, Droplets, Plus, RefreshCw, Search, ShieldCheck, SlidersHorizontal,
  Sparkles, Waves, X,
} from "lucide-react";
import { StaffPaymentQr } from "./StaffPaymentQr";
import "./staff-portal.css";

export type StaffWorkbenchView =
  | "dashboard"
  | "check-in"
  | "orders"
  | "queue"
  | "operations"
  | "quality"
  | "handover";

type Props = { technician?: boolean; view?: StaffWorkbenchView };
type VisitStatus = OperationVisit["status"];
type IntakeValues = {
  plate: string;
  type: "car" | "motorcycle" | "commercial";
  vehicleTypeCode?: string;
  customer: string;
  customerKind: "customer" | "walkin";
  customerId: number | null;
  mode: "manual" | "self" | "automatic";
  lane: string;
  confidence: number;
};

const statusLabels: Record<VisitStatus, string> = {
  waiting: "Chờ tiếp nhận", assigned: "Đã phân luồng", washing: "Đang rửa", quality: "Kiểm tra",
  ready: "Chờ bàn giao", handed: "Đã bàn giao", exited: "Đã rời trạm",
};
const statusTone: Record<VisitStatus, string> = {
  waiting: "wait", assigned: "assigned", washing: "wash", quality: "quality",
  ready: "ready", handed: "handed", exited: "exited",
};
const vehicleLabels = { car: "Ô tô", motorcycle: "Xe máy", commercial: "Xe thương mại" };
const modeLabels = { manual: "Rửa thủ công", self: "Tự phục vụ", automatic: "Tự động" };
const paymentLabels = { cash: "Tiền mặt", qr: "Chuyển khoản QR", wallet: "Ví khách hàng", package: "Gói dịch vụ", corporate: "Doanh nghiệp" };
const tierLabels: Record<string, string> = { bronze: "Đồng", silver: "Bạc", gold: "Vàng", platinum: "Bạch kim" };
const money = (amount: number) => new Intl.NumberFormat("vi-VN").format(amount) + " ₫";
const timeLabel = (date: string) => new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" }).format(new Date(date));
const viewStatuses: Partial<Record<StaffWorkbenchView, VisitStatus[]>> = {
  "check-in": ["waiting"],
  queue: ["waiting", "assigned"],
  operations: ["assigned", "washing"],
  quality: ["quality"],
  handover: ["ready"],
};
const viewHeading: Record<StaffWorkbenchView, string> = {
  dashboard: "Tổng quan trạm",
  "check-in": "Tiếp nhận xe",
  orders: "Đơn rửa tại trạm",
  queue: "Hàng đợi",
  operations: "Vận hành rửa",
  quality: "Kiểm soát chất lượng",
  handover: "Bàn giao xe",
};

function errorText(error: unknown) {
  const reason = serverMessage(error);
  if (reason) return reason;
  const e = error as { message?: string; response?: { data?: { message?: string; error?: string; details?: string } } };
  const server = e?.response?.data?.message || e?.response?.data?.error || e?.response?.data?.details || e?.message;
  if (!server) return "Có lỗi hệ thống. Vui lòng thử lại.";
  if (/[ăâđêôơưáàảãạắằẳẵặấầẩẫậéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i.test(server)) {
    return `Không thể hoàn tất: ${server}`;
  }
  const message = server.toLowerCase();
  if (message.includes("plate") && (message.includes("exist") || message.includes("duplicate"))) return "Biển số này đã có lượt xe đang mở tại chi nhánh.";
  if (message.includes("plate")) return "Biển số xe chưa hợp lệ. Vui lòng kiểm tra và nhập lại.";
  if (message.includes("service")) return "Dịch vụ đã chọn không hợp lệ hoặc không còn khả dụng.";
  if (message.includes("branch") || message.includes("location")) return "Không thể thao tác tại chi nhánh này. Vui lòng kiểm tra quyền truy cập.";
  if (message.includes("permission") || message.includes("forbidden") || message.includes("unauthorized")) return "Tài khoản chưa được cấp quyền thực hiện thao tác này.";
  if (message.includes("not found")) return "Không tìm thấy lượt xe. Vui lòng tải lại hàng đợi.";
  if (message.includes("required") || message.includes("invalid") || message.includes("validation")) return "Thông tin chưa hợp lệ. Vui lòng kiểm tra các trường và thử lại.";
  return "Không thể hoàn tất thao tác. Vui lòng kiểm tra thông tin và thử lại.";
}

function SkeletonRows() {
  return <div className="sw-skeleton-list" aria-label="Đang tải lượt xe">{[1, 2, 3].map((n) => <div className="sw-skeleton-row" key={n}><i /><span /><span /><b /></div>)}</div>;
}

function Modal({ title, eyebrow, onClose, children }: { title: string; eyebrow?: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="sw-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="sw-modal" role="dialog" aria-modal="true" aria-label={title}>
      <header className="sw-modal-head"><div><span className="sw-eyebrow">{eyebrow || "TÁC VỤ TẠI QUẦY"}</span><h2>{title}</h2></div><button className="sw-icon-button" onClick={onClose} aria-label="Đóng"><X size={18} /></button></header>
      {children}
    </section>
  </div>;
}

export function StaffWorkbench({ technician = false, view = "dashboard" }: Props) {
  const queryClient = useQueryClient();
  const me = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey(), retry: 1 } });
  const branches = branchesQuery.data ?? [];
  const [branchId, setBranchId] = useState<number | null>(null);
  const activeBranch = branches.find((branch) => branch.id === branchId) ?? branches[0];
  const resolvedBranchId = activeBranch?.id;
  const stationContextParams = { branchId: resolvedBranchId ?? 0 };
  const stationContextQuery = useGetOperationLocationContext(stationContextParams, {
    query: {
      queryKey: getGetOperationLocationContextQueryKey(stationContextParams),
      enabled: Boolean(resolvedBranchId),
      refetchOnWindowFocus: true,
      refetchInterval: 60_000,
    },
  });
  const visitParams = { branchId: resolvedBranchId as number };
  const visitsQuery = useListOperationVisits(visitParams, {
    query: { queryKey: getListOperationVisitsQueryKey(visitParams), enabled: Boolean(resolvedBranchId), retry: 1, refetchInterval: 8000, refetchOnWindowFocus: true },
  });
  const anprEventsParams = { branchId: resolvedBranchId ?? 0 };
  const anprEventsQuery = useListAnprEvents(anprEventsParams, {
    query: {
      queryKey: getListAnprEventsQueryKey(anprEventsParams),
      enabled: Boolean(resolvedBranchId),
      refetchInterval: 12000,
      refetchOnWindowFocus: true,
    },
  });
  const servicesQuery = useListOperationServices(resolvedBranchId ? { branchId: resolvedBranchId } : undefined, {
    query: {
      queryKey: getListOperationServicesQueryKey(resolvedBranchId ? { branchId: resolvedBranchId } : undefined),
      enabled: Boolean(resolvedBranchId), retry: 1,
    },
  });
  const createVisit = useCreateOperationVisit();
  const updateVisit = useUpdateOperationVisit();
  const confirmOrder = useConfirmOperationOrder();
  const applyAction = useApplyOperationVisitAction();
  const createAnprEvent = useCreateAnprEvent();
  const reviewAnprEvent = useReviewAnprEvent();
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [anprOpen, setAnprOpen] = useState(false);
  const [anprPlate, setAnprPlate] = useState("");
  const [anprConfidence, setAnprConfidence] = useState(88);
  const [anprLaneCode, setAnprLaneCode] = useState("");
  const [reviewingEvent, setReviewingEvent] = useState<AnprEvent | null>(null);
  const [reviewDecision, setReviewDecision] = useState<"accepted" | "rejected">("accepted");
  const [reviewPlate, setReviewPlate] = useState("");
  const [reviewReason, setReviewReason] = useState("");
  const [reviewVehicleType, setReviewVehicleType] = useState<IntakeValues["type"]>("car");
  const [reviewWashMode, setReviewWashMode] = useState<IntakeValues["mode"]>("manual");
  const [workflowVisit, setWorkflowVisit] = useState<OperationVisit | null>(null);
  const [actionForm, setActionForm] = useState<{ visit: OperationVisit; action: OperationVisitActionInput["action"] } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [exitPlate, setExitPlate] = useState("");
  const [keysReturned, setKeysReturned] = useState(false);
  const [exitOverrideReason, setExitOverrideReason] = useState("");
  const [editing, setEditing] = useState<OperationVisit | null>(null);
  const [ordering, setOrdering] = useState<OperationVisit | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "qr" | "wallet" | "package" | "corporate">("cash");
  const [selectedCustomerPackageId, setSelectedCustomerPackageId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [intake, setIntake] = useState<IntakeValues>({
    plate: "", type: "car", customer: "", customerKind: "walkin", customerId: null, mode: "manual", lane: "A", confidence: 100,
  });
  const [customerSearch, setCustomerSearch] = useState("");
  const [editValues, setEditValues] = useState<IntakeValues | null>(null);
  const workflowQuery = useGetOperationVisitWorkflow(workflowVisit?.id ?? 0, {
    query: {
      queryKey: getGetOperationVisitWorkflowQueryKey(workflowVisit?.id ?? 0),
      enabled: Boolean(workflowVisit),
    },
  });
  const customerSearchQuery = useListBranchCustomers(
    { branchId: resolvedBranchId ?? 0, q: customerSearch.trim() },
    {
      query: {
        queryKey: getListBranchCustomersQueryKey({
          branchId: resolvedBranchId ?? 0,
          q: customerSearch.trim(),
        }),
        enabled: Boolean(
          intakeOpen &&
          resolvedBranchId &&
          intake.customerKind === "customer" &&
          !intake.customerId &&
          customerSearch.trim().length >= 2,
        ),
        retry: 1,
      },
    },
  );
  const eligiblePackageParams = {
    customerId: ordering?.customerId ?? 0,
    branchId: resolvedBranchId ?? 0,
    vehicleType: ordering?.type ?? "car",
    mode: ordering?.mode ?? "manual",
    ...(ordering?.vehicleId ? { vehicleId: ordering.vehicleId } : {}),
  };
  const eligiblePackagesQuery = useListEligibleCustomerPackages(eligiblePackageParams, {
    query: {
      queryKey: getListEligibleCustomerPackagesQueryKey(eligiblePackageParams),
      enabled: Boolean(ordering && paymentMethod === "package" && ordering.customerKind === "customer" && ordering.customerId && resolvedBranchId),
      retry: 1,
    },
  });

  const allVisits = visitsQuery.data ?? [];
  const anprEvents = anprEventsQuery.data ?? [];
  const pendingAnprEvents = anprEvents.filter((event) => event.processingStatus === "review_required");
  const activeLanes = (stationContextQuery.data?.lanes ?? []).filter((lane) => lane.status === "active");
  const visibleVisits = useMemo(() => allVisits.filter((visit) => {
    const allowedStatuses = viewStatuses[view];
    const matchesView = !allowedStatuses || allowedStatuses.includes(visit.status);
    const matchesStatus = statusFilter === "all" || visit.status === statusFilter;
    const needle = search.trim().toLocaleLowerCase("vi");
    return matchesView && matchesStatus && (!needle || `${visit.plate} ${visit.customer} ${visit.lane}`.toLocaleLowerCase("vi").includes(needle));
  }).filter((visit) => !technician || !["handed", "exited"].includes(visit.status)), [allVisits, search, statusFilter, technician, view]);
  const activeCount = allVisits.filter((visit) => !["handed", "exited"].includes(visit.status)).length;
  const waitingCount = allVisits.filter((visit) => !visit.kiosk && ["waiting", "assigned"].includes(visit.status)).length;
  const washCount = allVisits.filter((visit) => visit.status === "washing").length;
  const handoverCount = allVisits.filter((visit) => visit.status === "ready").length;
  const exactTypes = (stationContextQuery.data?.vehicleTypes ?? []).filter((item) => item.vehicleClass === intake.type);
  const activeServices = (servicesQuery.data ?? []).filter((service) => service.isActive && service.salesChannels?.includes("counter") !== false);
  const canWriteOperations = me.data?.permissions.includes("operations.write") ?? false;
  const showArrivalTools = !technician && (view === "dashboard" || view === "check-in");
  const queryError = branchesQuery.error ? errorText(branchesQuery.error) : visitsQuery.error ? errorText(visitsQuery.error) : servicesQuery.error ? errorText(servicesQuery.error) : anprEventsQuery.error ? errorText(anprEventsQuery.error) : "";

  const refreshVisits = () => queryClient.invalidateQueries({ queryKey: getListOperationVisitsQueryKey(visitParams) });
  const refreshAnprEvents = () => queryClient.invalidateQueries({ queryKey: getListAnprEventsQueryKey(anprEventsParams) });
  const openOrder = (visit: OperationVisit) => {
    setOrdering(visit);
    setSelectedServices(visit.services.map((visitService) =>
      activeServices.find((service) => service.name === visitService.name)?.code ?? visitService.name
    ));
    setPaymentMethod(visit.paymentMethod);
    setSelectedCustomerPackageId("");
    setError("");
  };
  const submitIntake = () => {
    if (!resolvedBranchId) return;
    if (intake.customerKind === "customer" && !intake.customerId) {
      setError("Tra cứu và chọn hồ sơ khách hàng trước khi tạo lượt xe.");
      return;
    }
    setError(""); setNotice("");
    createVisit.mutate({ data: {
      ...intake,
      customerId: intake.customerKind === "customer" ? intake.customerId ?? undefined : undefined,
      branchId: resolvedBranchId,
      plate: intake.plate.trim().toUpperCase(),
      customer: intake.customer.trim() || "Khách vãng lai",
    } }, {
      onSuccess: () => {
        setIntakeOpen(false);
        setIntake({ plate: "", type: "car", customer: "", customerKind: "walkin", customerId: null, mode: "manual", lane: "A", confidence: 100 });
        setCustomerSearch("");
        setNotice("Đã ghi nhận xe đến. Lượt xe đã được thêm vào hàng chờ.");
        refreshVisits();
      },
      onError: (e) => setError(errorText(e)),
    });
  };
  const submitAnprEvent = () => {
    if (!resolvedBranchId) return;
    const laneCode = anprLaneCode || activeLanes[0]?.laneCode;
    if (!laneCode) {
      setError("Cần cấu hình một làn đang hoạt động cho Location trước khi ghi sự kiện ANPR.");
      return;
    }
    if (anprPlate.trim().length < 2) {
      setError("Nhập biển số để tạo sự kiện mô phỏng.");
      return;
    }
    setError("");
    createAnprEvent.mutate({ data: {
      branchId: resolvedBranchId,
      laneCode,
      externalEventId: `demo-${window.crypto.randomUUID()}`,
      rawPlate: anprPlate.trim().toUpperCase(),
      confidence: anprConfidence,
      source: "demo",
    } }, {
      onSuccess: () => {
        setAnprOpen(false);
        setAnprPlate("");
        setAnprConfidence(88);
        setNotice("Đã tạo sự kiện ANPR mô phỏng. Sự kiện đang chờ nhân viên kiểm tra.");
        refreshAnprEvents();
      },
      onError: (e) => setError(errorText(e)),
    });
  };
  const beginAnprReview = (event: AnprEvent, decision: "accepted" | "rejected") => {
    setError("");
    setReviewingEvent(event);
    setReviewDecision(decision);
    setReviewPlate(event.recognizedPlate);
    setReviewReason("");
  };
  const submitAnprReview = () => {
    if (!reviewingEvent || !resolvedBranchId) return;
    if (reviewDecision === "accepted" && reviewPlate.trim().length < 2) {
      setError("Nhập biển số đã đối chiếu trước khi tiếp nhận.");
      return;
    }
    if (reviewDecision === "rejected" && !reviewReason.trim()) {
      setError("Ghi lý do từ chối kết quả nhận dạng.");
      return;
    }
    setError("");
    reviewAnprEvent.mutate({ id: reviewingEvent.id, data: {
      branchId: resolvedBranchId,
      decision: reviewDecision,
      ...(reviewDecision === "accepted" ? {
        acceptedPlate: reviewPlate.trim().toUpperCase(),
        vehicleType: reviewVehicleType,
        mode: reviewWashMode,
        customerKind: "walkin",
      } : { reason: reviewReason.trim() }),
    } }, {
      onSuccess: () => {
        setReviewingEvent(null);
        setNotice(reviewDecision === "accepted" ? "Đã xác nhận biển số và tạo lượt xe." : "Đã từ chối sự kiện nhận dạng, lý do đã được lưu.");
        refreshAnprEvents();
        refreshVisits();
      },
      onError: (e) => setError(errorText(e)),
    });
  };
  const submitEdit = () => {
    if (!editing || !editValues) return;
    setError("");
    updateVisit.mutate({ id: editing.id, data: { ...editValues, plate: editValues.plate.trim().toUpperCase(), customer: editValues.customer.trim() || "Khách vãng lai" } }, {
      onSuccess: () => { setEditing(null); setNotice("Thông tin lượt xe đã được cập nhật."); refreshVisits(); },
      onError: (e) => setError(errorText(e)),
    });
  };
  const discount = useCounterDiscount(ordering?.id ?? null, selectedServices, Boolean(ordering) && paymentMethod !== "package");
  const saveOrder = () => {
    if (!ordering || !selectedServices.length) { setError("Vui lòng chọn ít nhất một dịch vụ."); return; }
    if (paymentMethod === "package" && (!ordering.customerId || !selectedCustomerPackageId)) {
      setError("Chọn hồ sơ khách hàng và gói còn hiệu lực trước khi xác nhận.");
      return;
    }
    if (paymentMethod === "wallet" && (!ordering.customerId || ordering.customerKind !== "customer")) {
      setError("Thanh toán ví cần chọn hồ sơ khách hàng có tài khoản.");
      return;
    }
    setError("");
    confirmOrder.mutate({ id: ordering.id, data: {
      services: selectedServices,
      paymentMethod,
      ...discount.payload,
      customerPackageId: paymentMethod === "package" ? Number(selectedCustomerPackageId) : undefined,
    } }, {
      onSuccess: () => {
        setOrdering(null);
        setNotice("Đã xác nhận dịch vụ cho lượt xe.");
        refreshVisits();
        void queryClient.invalidateQueries({ queryKey: getListEligibleCustomerPackagesQueryKey() });
      },
      onError: (e) => setError(errorText(e)),
    });
  };
  const dispatchAction = (visit: OperationVisit, data: OperationVisitActionInput) => {
    setError(""); setNotice(""); setBusyId(visit.id);
    applyAction.mutate({ id: visit.id, data }, {
      onSuccess: () => {
        const messages: Record<OperationVisitActionInput["action"], string> = {
          start_wash: "Đã chuyển xe vào công đoạn rửa.",
          finish_wash: "Đã kết thúc công đoạn rửa.",
          quality_pass: "Đã lưu kết quả QC đạt.",
          quality_fail: "Đã lưu QC không đạt và tạo yêu cầu làm lại.",
          handover: "Đã lưu thông tin bàn giao xe.",
          mark_paid: "Đã ghi nhận trạng thái thanh toán.",
          rework: "Đã chuyển xe sang làm lại.",
          exit: "Đã hoàn tất lượt xe.",
        };
        setNotice(messages[data.action]); setBusyId(null); refreshVisits();
        if (workflowVisit?.id === visit.id) {
          void queryClient.invalidateQueries({ queryKey: getGetOperationVisitWorkflowQueryKey(visit.id) });
        }
        if (data.action === "start_wash") void queryClient.invalidateQueries({ queryKey: getListEligibleCustomerPackagesQueryKey() });
      },
      onError: (e) => { setError(errorText(e)); setBusyId(null); },
    });
  };
  const performAction = (visit: OperationVisit, action: OperationVisitActionInput["action"]) => {
    if (action === "quality_fail" || action === "handover" || action === "exit" || (action === "mark_paid" && visit.paymentMethod === "qr")) {
      setError("");
      setActionReason("");
      setRecipientName(visit.customer || "");
      setExitPlate(visit.plate);
      setKeysReturned(false);
      setExitOverrideReason("");
      setActionForm({ visit, action });
      return;
    }
    dispatchAction(visit, { action });
  };
  const submitActionForm = () => {
    if (!actionForm) return;
    const { visit, action } = actionForm;
    if (action === "quality_fail" && !actionReason.trim()) {
      setError("Ghi lý do QC không đạt trước khi yêu cầu làm lại.");
      return;
    }
    if (action === "handover" && !recipientName.trim()) {
      setError("Nhập tên người nhận xe.");
      return;
    }
    const data: OperationVisitActionInput = { action };
    if (action === "quality_fail") data.reason = actionReason.trim();
    if (action === "handover") {
      data.recipientName = recipientName.trim();
      data.relationship = "customer";
    }
    if (action === "exit") {
      data.exitPlate = exitPlate.trim().toUpperCase();
      data.keysReturned = keysReturned;
      if (exitOverrideReason.trim()) data.exitOverrideReason = exitOverrideReason.trim();
    }
    setActionForm(null);
    dispatchAction(visit, data);
  };
  const startEdit = (visit: OperationVisit) => {
    setError("");
    setEditing(visit);
    setEditValues({ plate: visit.plate, type: visit.type, customer: visit.customer, customerKind: visit.customerKind, customerId: visit.customerId, mode: visit.mode, lane: visit.lane, confidence: visit.confidence });
  };
  const openIntake = () => { setError(""); setNotice(""); setIntakeOpen(true); };
  const staffName = me.data?.name || "Nhân sự SmartWash";
  const pageTitle = viewHeading[view];

  return <div className={`sw-workbench ${technician ? "sw-technician" : ""}`} data-testid={technician ? "staff-technician-workbench" : "staff-intake-workbench"}>
    <div className="sw-topline">
      <div className="sw-brand-mark"><Droplets size={19} strokeWidth={2.4} /><span>SMART<span>WASH</span></span></div>
      <div className="sw-topmeta"><span className="sw-live-dot" /> VẬN HÀNH TẠI ĐIỂM RỬA <span className="sw-top-divider" /> <span>{staffName}</span></div>
    </div>

    <section className="sw-heading">
      <div><div className="sw-kicker"><span className="sw-kicker-line" /> WASH SITE / {pageTitle.toLocaleUpperCase("vi")}</div><h1 data-testid="text-staff-page-title">{pageTitle}<span className="sw-heading-period">.</span></h1>
        <p>{technician ? "Theo dõi từng xe từ lúc vào khu rửa đến khi sẵn sàng bàn giao." : showArrivalTools ? "Ghi nhận xe đến, chốt dịch vụ và giữ luồng vận hành rõ ràng." : "Theo dõi dữ liệu và trạng thái trong phạm vi chi nhánh được cấp."}</p>
      </div>
      <div className="sw-heading-actions">
        <label className="sw-branch-select"><span>ĐIỂM LÀM VIỆC</span><select value={activeBranch?.id ?? ""} onChange={(e) => { setBranchId(Number(e.target.value)); setIntake({ ...intake, customer: "", customerId: null, customerKind: "walkin" }); setCustomerSearch(""); }} disabled={!branches.length} data-testid="select-staff-branch">
          {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
        </select><ChevronDown size={15} /></label>
        {showArrivalTools && canWriteOperations && <button className="sw-primary-button" onClick={openIntake} disabled={!resolvedBranchId} data-testid="button-register-arrival"><Plus size={16} /> Ghi nhận xe đến</button>}
      </div>
    </section>

    {branchesQuery.isLoading && <section className="sw-access-card"><div className="sw-access-icon"><Waves size={22} /></div><div><span className="sw-eyebrow">ĐANG ĐỒNG BỘ PHẠM VI</span><h2>Đang kiểm tra điểm làm việc</h2><p>Đang tải các chi nhánh được phân quyền cho tài khoản.</p></div></section>}
    {branchesQuery.error && <section className="sw-access-card sw-error-card"><div className="sw-access-icon"><AlertTriangle size={22} /></div><div><span className="sw-eyebrow">KẾT NỐI KHÔNG ỔN ĐỊNH</span><h2>Không tải được danh sách điểm rửa</h2><p>{errorText(branchesQuery.error)}</p><button className="sw-outline-button" onClick={() => branchesQuery.refetch()}><RefreshCw size={14} /> Thử tải lại</button></div></section>}
    {!branchesQuery.isLoading && !branchesQuery.error && branches.length === 0 && <section className="sw-access-card"><div className="sw-access-icon"><ShieldCheck size={22} /></div><div><span className="sw-eyebrow">CHƯA CÓ PHẠM VI TRUY CẬP</span><h2>Tài khoản chưa được gán điểm làm việc</h2><p>SmartWash chỉ hiển thị lượt xe tại chi nhánh được phân quyền. Hãy liên hệ quản lý để hoàn tất thiết lập quyền truy cập.</p></div><span className="sw-access-code">ACCESS / 00</span></section>}

    {Boolean(resolvedBranchId) && <>
      <section className="sw-overview" data-testid="staff-location-overview">
        <div className="sw-branch-strip"><div className="sw-branch-symbol"><Waves size={19} /></div><div><span className="sw-eyebrow">ĐIỂM ĐANG PHỤC VỤ</span><strong>{activeBranch?.name}</strong><span className="sw-address">{[activeBranch?.district, activeBranch?.address].filter(Boolean).join(" · ")}</span></div><span className={`sw-branch-status ${activeBranch?.status || "open"}`}><i />{activeBranch?.status === "closed" ? "Đã đóng" : activeBranch?.status === "maintenance" ? "Bảo trì" : activeBranch?.status === "busy" ? "Đang đông" : "Đang mở"}</span></div>
        {stationContextQuery.isLoading && <div className="border-b border-[#284348] bg-[#12272a] px-5 py-4 text-xs text-[#91aaa5]">Đang tải cấu hình trạm rửa…</div>}
        {stationContextQuery.isError && <div className="border-b border-[#284348] bg-[#2b2422] px-5 py-4 text-xs text-[#e9b2a3]">Không tải được cấu hình trạm. <button type="button" className="ml-1 font-bold underline" onClick={() => void stationContextQuery.refetch()}>Thử lại</button></div>}
        {!stationContextQuery.isLoading && !stationContextQuery.isError && stationContextQuery.data?.linked && <div className="border-b border-[#284348] bg-[#12272a] px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-52">
              <span className="sw-eyebrow">VỊ TRÍ VÀ CẤU HÌNH TRẠM</span>
              <strong className="mt-1 block text-sm text-[#e4f0ed]">{stationContextQuery.data.location?.locationName}</strong>
              <span className="mt-1 block text-[11px] text-[#91aaa5]">{[
                stationContextQuery.data.location?.address,
                stationContextQuery.data.location?.wardName,
                stationContextQuery.data.location?.districtName,
                stationContextQuery.data.location?.provinceName,
              ].filter(Boolean).join(" · ") || "Chưa có địa chỉ"}</span>
              <span className="mt-2 block text-[11px] text-[#91aaa5]">Giờ hôm nay: {stationContextQuery.data.operatingHours[0]?.isClosed
                ? "Nghỉ"
                : stationContextQuery.data.operatingHours[0]?.opensAt && stationContextQuery.data.operatingHours[0]?.closesAt
                  ? `${stationContextQuery.data.operatingHours[0].opensAt.slice(0, 5)}–${stationContextQuery.data.operatingHours[0].closesAt.slice(0, 5)}`
                  : "Chưa cấu hình"}</span>
            </div>
            <div className="min-w-52 flex-1 space-y-2">
              <div><span className="sw-eyebrow">MÔ HÌNH RỬA</span><div className="mt-1 flex flex-wrap gap-1.5">{stationContextQuery.data.washModels.length
                ? stationContextQuery.data.washModels.map((model) => <span key={`${model.modelCode}-${model.effectiveFrom}`} className="rounded-full border border-[#2d5554] bg-[#173b3a] px-2.5 py-1 text-[10px] font-semibold text-[#a9e6d9]">{model.modelName}</span>)
                : <span className="text-[11px] text-[#7e9994]">Chưa gắn mô hình</span>}</div></div>
              <div><span className="sw-eyebrow">KHU VỰC / LÀN</span><div className="mt-1 flex flex-wrap gap-1.5">{stationContextQuery.data.zones.map((zone) => <span key={zone.zoneCode} className="rounded-full border border-[#35505a] bg-[#1b343b] px-2.5 py-1 text-[10px] text-[#bad0cd]">{zone.zoneName}</span>)}{stationContextQuery.data.lanes.map((lane) => <span key={lane.laneCode} className="rounded-full border border-[#35505a] bg-[#1b343b] px-2.5 py-1 text-[10px] text-[#bad0cd]">{lane.laneName} · {lane.direction === "entry" ? "Vào" : lane.direction === "exit" ? "Ra" : "Hai chiều"}</span>)}{!stationContextQuery.data.zones.length && !stationContextQuery.data.lanes.length && <span className="text-[11px] text-[#7e9994]">Chưa cấu hình khu vực hoặc làn</span>}</div></div>
              <div><span className="sw-eyebrow">KHOANG LÀM VIỆC</span><div className="mt-1 flex flex-wrap gap-1.5">{stationContextQuery.data.bays.length
                ? stationContextQuery.data.bays.map((bay) => <span key={bay.bayCode} className={`rounded-full border px-2.5 py-1 text-[10px] ${bay.status === "maintenance" ? "border-[#715a3b] bg-[#352a1d] text-[#e8c98b]" : "border-[#2d5554] bg-[#173b3a] text-[#a9e6d9]"}`}>{bay.zoneName} / {bay.bayName}{bay.machineConfigured ? " · Có máy" : ""}</span>)
                : <span className="text-[11px] text-[#7e9994]">Chưa cấu hình khoang</span>}</div></div>
            </div>
          </div>
        </div>}
        {!stationContextQuery.isLoading && !stationContextQuery.isError && stationContextQuery.data && !stationContextQuery.data.linked && <div className="border-b border-[#284348] bg-[#12272a] px-5 py-3 text-[11px] text-[#91aaa5]">Chi nhánh này chưa được liên kết với hồ sơ Location; cấu hình trạm chưa khả dụng.</div>}
        <div className="sw-metrics">
          <Metric label="ĐANG TRONG QUY TRÌNH" value={visitsQuery.isLoading ? "—" : String(activeCount).padStart(2, "0")} icon={<CircleDot size={15} />} accent="teal" hint="lượt xe chưa hoàn tất" />
          <Metric label="CHỜ TIẾP NHẬN" value={visitsQuery.isLoading ? "—" : String(waitingCount).padStart(2, "0")} icon={<Clock3 size={15} />} accent="amber" hint="cần chốt dịch vụ" />
          <Metric label="ĐANG RỬA" value={visitsQuery.isLoading ? "—" : String(washCount).padStart(2, "0")} icon={<Droplets size={15} />} accent="blue" hint="đang ở khu rửa" />
          <Metric label="CHỜ BÀN GIAO" value={visitsQuery.isLoading ? "—" : String(handoverCount).padStart(2, "0")} icon={<ClipboardCheck size={15} />} accent="coral" hint="cần kiểm tra cuối" />
        </div>
      </section>

      {showArrivalTools && <section className="mb-6 overflow-hidden rounded-xl border border-[#284348] bg-[#10282b]" aria-labelledby="anpr-review-heading" data-testid="staff-anpr-review-queue">
        <div className="flex flex-col gap-3 border-b border-[#284348] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="sw-eyebrow">NHẬN DẠNG / DUYỆT THỦ CÔNG</span>
            <h2 id="anpr-review-heading" className="mt-1 text-base font-semibold text-[#e4f0ed]">Kiểm tra biển số xe đến</h2>
            <p className="mt-1 text-xs text-[#91aaa5]">Biển số camera đọc ở làn nhận xe tại quầy. Xe vào làn kiosk do khách tự xác nhận nên không nằm ở đây.</p>
          </div>
          {import.meta.env.DEV && canWriteOperations && <button className="sw-primary-button" onClick={() => { setError(""); setAnprPlate(""); setAnprLaneCode(activeLanes[0]?.laneCode ?? ""); setAnprOpen(true); }} disabled={!resolvedBranchId || !activeLanes.length} data-testid="button-create-anpr-demo">
            <Sparkles size={15} /> Tạo sự kiện mô phỏng
          </button>}
        </div>
        {anprEventsQuery.isLoading ? <div className="px-5 py-4 text-xs text-[#91aaa5]">Đang tải các sự kiện nhận dạng…</div>
          : anprEventsQuery.isError ? <div className="px-5 py-4 text-xs text-[#e9b2a3]" role="alert">Không tải được hàng đợi nhận dạng. <button type="button" className="font-bold underline" onClick={() => void anprEventsQuery.refetch()}>Thử lại</button></div>
            : pendingAnprEvents.length ? <div className="divide-y divide-[#284348]">
              {pendingAnprEvents.slice(0, 8).map((event) => <article key={event.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between" data-testid={`anpr-event-${event.id}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><strong className="font-mono text-lg tracking-wide text-[#e8f4f1]">{event.recognizedPlate}</strong><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${event.confidence < 80 ? "bg-[#4b311f] text-[#edc18c]" : "bg-[#183d39] text-[#9ce0d0]"}`}>{event.confidence}%</span><span className="rounded-full border border-[#35505a] px-2 py-1 text-[10px] text-[#abc3bf]">Chờ xác nhận</span></div>
                  <p className="mt-1 text-xs text-[#91aaa5]">{event.providerLabel} · Làn {event.laneCode} · {timeLabel(event.capturedAt)}</p>
                  {event.confidence < 80 && <p className="mt-1 text-xs font-semibold text-[#edc18c]">Độ tin cậy thấp — cần nhập lại biển số đã đối chiếu.</p>}
                </div>
                {canWriteOperations && <div className="flex shrink-0 gap-2">
                  <button className="sw-row-secondary" onClick={() => beginAnprReview(event, "rejected")} data-testid={`button-reject-anpr-${event.id}`}>Từ chối</button>
                  <button className="sw-row-action" onClick={() => beginAnprReview(event, "accepted")} data-testid={`button-review-anpr-${event.id}`}><Check size={14} /> Kiểm tra & tiếp nhận</button>
                </div>}
              </article>)}
            </div> : <div className="px-5 py-4 text-xs text-[#91aaa5]">Không có sự kiện nào đang chờ kiểm tra. Sự kiện đã xử lý vẫn được lưu trong lịch sử.</div>}
      </section>}

      <div className="sw-section-heading"><div><span className="sw-eyebrow">HÀNG ĐỢI THEO THỜI GIAN THỰC</span><h2>{view === "dashboard" ? (technician ? "Xe trong khu rửa" : "Lượt xe tại chi nhánh") : viewHeading[view]}</h2></div><div className="sw-data-note"><span className="sw-live-dot" /> CẬP NHẬT TỪ HỆ THỐNG</div></div>
      {(notice || error || queryError) && <div className={`sw-banner ${error || queryError ? "is-error" : "is-success"}`} role="status"><span>{error || queryError || notice}</span>{(error || queryError) && <button onClick={() => { setError(""); visitsQuery.refetch(); servicesQuery.refetch(); }}><RefreshCw size={13} /> Thử lại</button>}<button aria-label="Đóng thông báo" onClick={() => { setNotice(""); setError(""); }}><X size={15} /></button></div>}

      <section className="sw-queue" data-testid="staff-visit-queue">
        <div className="sw-queue-toolbar">
          <label className="sw-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm biển số, khách, làn..." aria-label="Tìm lượt xe" data-testid="input-search-visits" /><kbd>/</kbd></label>
          <label className="sw-filter"><SlidersHorizontal size={15} /><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Lọc theo trạng thái" data-testid="select-status-filter"><option value="all">{viewStatuses[view] ? "Tất cả trạng thái trong mục này" : "Tất cả trạng thái"}</option>{Object.entries(statusLabels).filter(([key]) => !viewStatuses[view] || viewStatuses[view]?.includes(key as VisitStatus)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><ChevronDown size={14} /></label>
          <div className="sw-queue-count">{visibleVisits.length} <span>LƯỢT</span></div>
        </div>
        {visitsQuery.isLoading ? <SkeletonRows /> : visitsQuery.error ? <div className="sw-empty-state"><div className="sw-empty-icon"><AlertTriangle size={22} /></div><h3>Không thể tải hàng đợi</h3><p>{errorText(visitsQuery.error)}</p><button className="sw-outline-button" onClick={() => visitsQuery.refetch()}><RefreshCw size={14} /> Thử lại</button></div> : visibleVisits.length === 0 ? <div className="sw-empty-state"><div className="sw-empty-icon"><Waves size={22} /></div><h3>{allVisits.length ? "Không tìm thấy lượt xe phù hợp" : "Hàng đợi đang thông thoáng"}</h3><p>{allVisits.length ? "Thử đổi từ khóa hoặc bộ lọc trạng thái." : "Xe mới sẽ xuất hiện tại đây ngay khi được ghi nhận ở quầy."}</p>{!allVisits.length && showArrivalTools && canWriteOperations && <button className="sw-outline-button" onClick={openIntake}><Plus size={14} /> Ghi nhận xe đầu tiên</button>}</div> : <div className="sw-visit-list">{visibleVisits.map((visit) => <VisitRow key={visit.id} visit={visit} busy={busyId === visit.id} canWrite={canWriteOperations} onEdit={() => startEdit(visit)} onOrder={() => openOrder(visit)} onAction={performAction} onWorkflow={() => setWorkflowVisit(visit)} />)}</div>}
        <footer className="sw-queue-footer"><span><i className="sw-footer-led" /> DỮ LIỆU GIỚI HẠN THEO PHÂN QUYỀN CHI NHÁNH</span><span>SMARTWASH OPS <b>·</b> 01</span></footer>
      </section>

    </>}

    {anprOpen && <Modal title="Tạo sự kiện ANPR mô phỏng" eyebrow="DEMO / KHÔNG KẾT NỐI CAMERA" onClose={() => setAnprOpen(false)}>
      <div className="sw-form-grid">
        <FormField label="Biển số đầu vào" wide><input autoFocus value={anprPlate} onChange={(event) => setAnprPlate(event.target.value.toUpperCase())} placeholder="Ví dụ: 51K-123.45" data-testid="input-anpr-demo-plate" /></FormField>
        <FormField label="Làn tiếp nhận"><select value={anprLaneCode} onChange={(event) => setAnprLaneCode(event.target.value)}>{activeLanes.map((lane) => <option key={lane.laneCode} value={lane.laneCode}>{lane.laneName} · {lane.laneCode}</option>)}</select></FormField>
        <FormField label="Độ tin cậy mô phỏng"><input type="number" min={0} max={100} value={anprConfidence} onChange={(event) => setAnprConfidence(Math.max(0, Math.min(100, Number(event.target.value))))} /></FormField>
      </div>
      <div className="sw-form-caption"><ShieldCheck size={14} /> Sự kiện này chỉ mô phỏng dữ liệu nhập tay. Nhân viên phải kiểm tra trước khi tạo lượt xe; hồ sơ Customer & Vehicle không bị thay đổi.</div>
      <ModalError error={error} />
      <div className="sw-modal-actions"><button className="sw-text-button" onClick={() => setAnprOpen(false)}>Hủy</button><button className="sw-primary-button" onClick={submitAnprEvent} disabled={createAnprEvent.isPending || !anprPlate.trim() || !activeLanes.length} data-testid="button-save-anpr-demo">{createAnprEvent.isPending ? "Đang ghi sự kiện…" : <><Check size={16} /> Tạo sự kiện chờ duyệt</>}</button></div>
    </Modal>}

    {reviewingEvent && <Modal title={reviewDecision === "accepted" ? "Xác nhận biển số và tiếp nhận" : "Từ chối kết quả nhận dạng"} eyebrow={`ANPR / ${reviewingEvent.confidence}% · LÀN ${reviewingEvent.laneCode}`} onClose={() => setReviewingEvent(null)}>
      <div className="mb-4 rounded-lg border border-[#284348] bg-[#12272a] p-3 text-xs text-[#91aaa5]">
        <p className="font-mono text-base font-bold tracking-wide text-[#e4f0ed]">{reviewingEvent.recognizedPlate}</p>
        <p className="mt-1">{reviewingEvent.providerLabel}</p>
        {reviewingEvent.confidence < 80 && <p className="mt-2 font-semibold text-[#edc18c]">Độ tin cậy thấp. Cần nhập lại biển số đúng theo quan sát thực tế.</p>}
      </div>
      {reviewDecision === "accepted" ? <div className="sw-form-grid">
        <FormField label="Biển số đã đối chiếu" wide><input autoFocus value={reviewPlate} onChange={(event) => setReviewPlate(event.target.value.toUpperCase())} data-testid="input-anpr-confirmed-plate" /></FormField>
        <FormField label="Loại xe"><select value={reviewVehicleType} onChange={(event) => setReviewVehicleType(event.target.value as IntakeValues["type"])}>{Object.entries(vehicleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField>
        <FormField label="Hình thức rửa"><select value={reviewWashMode} onChange={(event) => setReviewWashMode(event.target.value as IntakeValues["mode"])}>{Object.entries(modeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField>
      </div> : <div className="sw-form-grid"><FormField label="Lý do từ chối" wide><textarea value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} rows={3} maxLength={500} placeholder="Ví dụ: biển số bị che khuất, kết quả không khớp thực tế" data-testid="input-anpr-rejection-reason" /></FormField></div>}
      <div className="sw-form-caption"><ShieldCheck size={14} /> Chỉ tạo lượt xe sau khi xác nhận. Kết quả camera không tự sửa hồ sơ xe đã xác minh.</div>
      <ModalError error={error} />
      <div className="sw-modal-actions"><button className="sw-text-button" onClick={() => setReviewingEvent(null)}>Hủy</button><button className="sw-primary-button" onClick={submitAnprReview} disabled={reviewAnprEvent.isPending} data-testid="button-submit-anpr-review">{reviewAnprEvent.isPending ? "Đang lưu…" : reviewDecision === "accepted" ? <><Check size={16} /> Xác nhận & tạo lượt xe</> : "Lưu từ chối"}</button></div>
    </Modal>}

    {actionForm && <Modal title={actionForm.action === "quality_fail" ? "Ghi nhận QC không đạt" : actionForm.action === "handover" ? "Xác nhận bàn giao xe" : actionForm.action === "mark_paid" ? "Thu tiền chuyển khoản QR" : "Kiểm tra điều kiện xe ra"} eyebrow={`LƯỢT #${actionForm.visit.id} / ${actionForm.visit.plate}`} onClose={() => setActionForm(null)}>
      {actionForm.action === "quality_fail" && <div className="sw-form-grid"><FormField label="Lý do làm lại" wide><textarea autoFocus value={actionReason} onChange={(event) => setActionReason(event.target.value)} rows={3} maxLength={500} placeholder="Nêu rõ mục QC chưa đạt và việc cần xử lý" data-testid="input-qc-fail-reason" /></FormField></div>}
      {actionForm.action === "handover" && <div className="sw-form-grid"><FormField label="Người nhận xe" wide><input autoFocus value={recipientName} onChange={(event) => setRecipientName(event.target.value)} placeholder="Tên người nhận" data-testid="input-handover-recipient" /></FormField></div>}
      {actionForm.action === "mark_paid" && <div className="sw-form-grid"><StaffPaymentQr visitId={actionForm.visit.id} /></div>}
      {actionForm.action === "exit" && <div className="sw-form-grid">
        <FormField label="Biển số đối chiếu" wide><input autoFocus value={exitPlate} onChange={(event) => setExitPlate(event.target.value.toUpperCase())} data-testid="input-exit-plate" /></FormField>
        <label className="sw-field sw-field-wide flex-row items-center gap-2"><input type="checkbox" checked={keysReturned} onChange={(event) => setKeysReturned(event.target.checked)} data-testid="checkbox-keys-returned" /><span>Đã trả chìa khóa cho khách</span></label>
        {!!me.data?.permissions?.includes("operations.exit_override") && <FormField label="Lý do bỏ qua cảnh báo (Super Admin)" wide><textarea value={exitOverrideReason} onChange={(event) => setExitOverrideReason(event.target.value)} rows={2} maxLength={300} placeholder="Chỉ dùng khi có ngoại lệ đã được phê duyệt" /></FormField>}
        <p className="sw-field-wide text-xs text-[#82918f]">Hệ thống sẽ kiểm tra QC đạt, thanh toán, bàn giao, biển số và chìa khóa. Nhân viên không thể bỏ qua điều kiện này.</p>
      </div>}
      <ModalError error={error} />
      <div className="sw-modal-actions"><button className="sw-text-button" onClick={() => setActionForm(null)}>Hủy</button><button className="sw-primary-button" onClick={submitActionForm} disabled={applyAction.isPending}>{applyAction.isPending ? "Đang lưu…" : <><Check size={16} /> Xác nhận</>}</button></div>
    </Modal>}

    {workflowVisit && <Modal title={`Lịch sử lượt xe ${workflowVisit.plate}`} eyebrow={`WORKFLOW / #${workflowVisit.id}`} onClose={() => setWorkflowVisit(null)}>
      {workflowQuery.isLoading ? <div className="py-6 text-sm text-[#82918f]">Đang tải lịch sử…</div> : workflowQuery.isError ? <div className="py-4 text-sm text-[#a45145]" role="alert">Không tải được lịch sử. <button className="underline" onClick={() => void workflowQuery.refetch()}>Thử lại</button></div> : <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
        {!workflowQuery.data?.statusHistory.length && <p className="text-xs text-[#82918f]">Lượt xe cũ chưa được gắn Location nên chưa có lịch sử workflow chi tiết.</p>}
        {!!workflowQuery.data?.statusHistory.length && <div><h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#4e7771]">Trạng thái</h3><ol className="space-y-2">{workflowQuery.data.statusHistory.map((entry) => <li key={entry.id} className="rounded-lg border border-[#e0e9e6] bg-[#f8fbf9] p-3"><p className="text-xs font-semibold text-[#34514e]">{entry.previousStatus ?? "Bắt đầu"} → {entry.nextStatus}</p><p className="mt-1 text-xs text-[#708481]">{entry.action}{entry.reason ? ` · ${entry.reason}` : ""}</p><small className="text-[10px] text-[#91a19e]">{new Date(entry.createdAt).toLocaleString("vi-VN")} · {entry.actorId ?? "Hệ thống"}</small></li>)}</ol></div>}
        {!!workflowQuery.data?.qualityChecks.length && <div><h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#4e7771]">Kiểm tra QC</h3><ul className="space-y-2">{workflowQuery.data.qualityChecks.map((check) => <li key={check.id} className="rounded-lg border border-[#e0e9e6] p-3"><p className="text-xs font-semibold text-[#34514e]">Lần {check.attemptNumber} · {check.result === "pass" ? "Đạt" : "Không đạt"}</p>{check.reason && <p className="mt-1 text-xs text-[#708481]">{check.reason}</p>}{check.notes && <p className="mt-1 text-xs text-[#708481]">{check.notes}</p>}</li>)}</ul></div>}
        {!!workflowQuery.data?.reworks.length && <div><h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#4e7771]">Làm lại</h3><ul className="space-y-2">{workflowQuery.data.reworks.map((rework) => <li key={rework.id} className="rounded-lg border border-[#e0e9e6] p-3 text-xs text-[#708481]">{rework.reason} · {rework.status}</li>)}</ul></div>}
        {workflowQuery.data?.handover && <p className="rounded-lg bg-[#f0f8f3] p-3 text-xs text-[#43695f]">Bàn giao cho {workflowQuery.data.handover.recipientName} · {new Date(workflowQuery.data.handover.confirmedAt).toLocaleString("vi-VN")}</p>}
        {workflowQuery.data?.exitValidation && <p className="rounded-lg bg-[#f0f8f3] p-3 text-xs text-[#43695f]">Xe ra: {workflowQuery.data.exitValidation.result === "released" ? "đủ điều kiện" : "ngoại lệ"} · {workflowQuery.data.exitValidation.blockers.join(" ") || "Không có cảnh báo."}</p>}
      </div>}
      <div className="sw-modal-actions"><button className="sw-primary-button" onClick={() => setWorkflowVisit(null)}>Đóng</button></div>
    </Modal>}

    {intakeOpen && <Modal title="Ghi nhận xe đến" eyebrow="TIẾP NHẬN / MỞ LƯỢT XE" onClose={() => setIntakeOpen(false)}>
      <div className="sw-form-grid">
        <FormField label="Biển số xe" wide><input autoFocus value={intake.plate} onChange={(e) => setIntake({ ...intake, plate: e.target.value.toUpperCase() })} placeholder="Ví dụ: 51K-123.45" data-testid="input-arrival-plate" /></FormField>
        <FormField label="Loại xe"><select value={intake.type} onChange={(e) => setIntake({ ...intake, type: e.target.value as IntakeValues["type"], vehicleTypeCode: undefined })}>{Object.entries(vehicleLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></FormField>
        {exactTypes.length > 1 && <FormField label="Dòng xe"><select value={intake.vehicleTypeCode ?? ""} onChange={(e) => setIntake({ ...intake, vehicleTypeCode: e.target.value || undefined })} data-testid="intake-vehicle-type"><option value="">Chưa xác định, dùng giá phổ biến</option>{exactTypes.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></FormField>}
        <FormField label="Hình thức rửa"><select value={intake.mode} onChange={(e) => setIntake({ ...intake, mode: e.target.value as IntakeValues["mode"] })}>{Object.entries(modeLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></FormField>
         <FormField label="Làn tiếp nhận"><input value={intake.lane} onChange={(e) => setIntake({ ...intake, lane: e.target.value })} placeholder="A" data-testid="input-arrival-lane" /></FormField>
         <FormField label="Loại khách"><select value={intake.customerKind} onChange={(e) => {
          const customerKind = e.target.value as IntakeValues["customerKind"];
          setIntake({ ...intake, customerKind, customer: "", customerId: null });
          setCustomerSearch("");
         }} data-testid="select-arrival-customer-kind"><option value="walkin">Khách vãng lai</option><option value="customer">Khách đã có hồ sơ</option></select></FormField>
        {intake.customerKind === "walkin" ? (
          <FormField label="Tên khách (không bắt buộc)"><input value={intake.customer} onChange={(e) => setIntake({ ...intake, customer: e.target.value })} placeholder="Khách vãng lai" /></FormField>
        ) : (
          <div className="sw-field sw-field-wide">
            <span>Hồ sơ khách tại chi nhánh này</span>
            {intake.customerId ? (
              <div className="sw-customer-selected">
                <div><strong>{intake.customer}</strong><small>{customerSearchQuery.data?.find((customer) => customer.id === intake.customerId)?.phoneMasked ?? "Hồ sơ đã chọn"}</small></div>
                <button type="button" onClick={() => { setIntake({ ...intake, customer: "", customerId: null }); setCustomerSearch(""); }}>Đổi hồ sơ</button>
              </div>
            ) : (
              <>
                <input value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} placeholder="Tìm theo tên hoặc số điện thoại (tối thiểu 2 ký tự)" autoComplete="off" data-testid="input-search-intake-customer" />
                {customerSearch.trim().length < 2 ? (
                  <small className="sw-customer-hint">Chỉ tìm thấy khách có lịch sử tại chi nhánh đang phục vụ.</small>
                ) : customerSearchQuery.isLoading ? (
                  <small className="sw-customer-hint">Đang tìm hồ sơ trong phạm vi chi nhánh...</small>
                ) : customerSearchQuery.isError ? (
                  <div className="sw-customer-hint sw-customer-error">Không thể tra cứu hồ sơ. Vui lòng thử lại.</div>
                ) : customerSearchQuery.data?.length ? (
                  <div className="sw-customer-results" role="listbox" aria-label="Khách hàng tại chi nhánh">
                    {customerSearchQuery.data.map((customer) => (
                      <button type="button" key={customer.id} className="sw-customer-result" onClick={() => setIntake({ ...intake, customer: customer.name, customerId: customer.id })} data-testid={`intake-customer-${customer.id}`}>
                        <span><strong>{customer.name}</strong><small>{customer.phoneMasked} · {customer.visitsAtBranch} lượt tại trạm</small></span>
                        <span>{tierLabels[customer.membershipTier] ?? customer.membershipTier}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <small className="sw-customer-hint">Không tìm thấy khách đã có lịch sử tại chi nhánh này.</small>
                )}
              </>
            )}
          </div>
        )}
      </div>
      <div className="sw-form-caption"><Sparkles size={14} /> Nhập biển số đúng như trên xe. Xe đã được camera đọc thì xác nhận ở mục Kiểm tra biển số xe đến.</div>
      <ModalError error={error} />
      <div className="sw-modal-actions"><button className="sw-text-button" onClick={() => setIntakeOpen(false)}>Hủy</button><button className="sw-primary-button" onClick={submitIntake} disabled={createVisit.isPending || !intake.plate.trim() || (intake.customerKind === "customer" && !intake.customerId)}>{createVisit.isPending ? "Đang ghi nhận..." : <><Check size={16} /> Tạo lượt xe</>}</button></div>
    </Modal>}

    {editing && editValues && <Modal title="Điều chỉnh thông tin xe" eyebrow={`LƯỢT #${editing.id} / CẬP NHẬT`} onClose={() => setEditing(null)}>
      <div className="sw-form-grid">
        <FormField label="Biển số xe" wide><input value={editValues.plate} onChange={(e) => setEditValues({ ...editValues, plate: e.target.value.toUpperCase() })} /></FormField>
        <FormField label="Loại xe"><select value={editValues.type} onChange={(e) => setEditValues({ ...editValues, type: e.target.value as IntakeValues["type"] })}>{Object.entries(vehicleLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></FormField>
        <FormField label="Hình thức rửa"><select value={editValues.mode} onChange={(e) => setEditValues({ ...editValues, mode: e.target.value as IntakeValues["mode"] })}>{Object.entries(modeLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></FormField>
        {editValues.customerId ? (
          <FormField label="Khách đã liên kết"><input value={editValues.customer} readOnly /></FormField>
        ) : (
          <FormField label="Tên khách"><input value={editValues.customer} onChange={(e) => setEditValues({ ...editValues, customer: e.target.value })} /></FormField>
        )}
        <FormField label="Làn tiếp nhận"><input value={editValues.lane} onChange={(e) => setEditValues({ ...editValues, lane: e.target.value })} /></FormField>
      </div>
      <ModalError error={error} />
      <div className="sw-modal-actions"><button className="sw-text-button" onClick={() => setEditing(null)}>Hủy</button><button className="sw-primary-button" onClick={submitEdit} disabled={updateVisit.isPending}>{updateVisit.isPending ? "Đang lưu..." : <><Check size={16} /> Lưu thay đổi</>}</button></div>
    </Modal>}

    {ordering && <Modal title="Xác nhận dịch vụ" eyebrow={`LƯỢT #${ordering.id} / ${ordering.plate}`} onClose={() => setOrdering(null)}>
      <div className="sw-order-intro"><span>DỊCH VỤ ÁP DỤNG</span><span>{vehicleLabels[ordering.type]} <b>·</b> {modeLabels[ordering.mode]}</span></div>
      {servicesQuery.isLoading ? <SkeletonRows /> : activeServices.filter((s) => counterPrice(s, ordering, ordering.mode) !== null).length === 0 ? <div className="sw-inline-empty">Chưa có dịch vụ phù hợp được cấu hình cho loại xe và hình thức rửa này.</div> : <div className="sw-service-list">{activeServices.filter((s) => counterPrice(s, ordering, ordering.mode) !== null).map((service) => {
        const price = counterPrice(service, ordering, ordering.mode) ?? 0;
        const checked = selectedServices.includes(service.code) || ordering.services.some((s) => s.name === service.name && selectedServices.includes(s.name));
        return <label className={`sw-service-choice ${checked ? "selected" : ""}`} key={service.id}><input type="checkbox" checked={checked} onChange={(e) => setSelectedServices(e.target.checked ? [...selectedServices.filter((s) => s !== service.name), service.code] : selectedServices.filter((s) => s !== service.code && s !== service.name))} /><span className="sw-service-check"><Check size={13} /></span><span className="sw-service-copy"><strong>{service.name}</strong><small>{service.description || service.code}</small></span><b>{money(price)}</b></label>;
      })}</div>}
      <div className="sw-order-payment"><FormField label="Phương thức thanh toán"><select value={paymentMethod} onChange={(e) => { setPaymentMethod(e.target.value as typeof paymentMethod); setSelectedCustomerPackageId(""); }}>{Object.entries(paymentLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></FormField><p>{paymentMethod === "wallet" ? "Ví sẽ bị trừ ngay khi chốt đơn; hệ thống kiểm tra số dư trước khi lưu." : paymentMethod === "package" ? "Gói chỉ giữ lượt khi chốt đơn và trừ lượt khi bắt đầu rửa." : paymentMethod === "corporate" ? "Khoản công nợ được ghi riêng, không tính là tiền đã thu." : "Nhân viên xác nhận đã thu trong ca đang mở; không có cổng thanh toán ngoài."}</p></div>
      {discount.field}
      {paymentMethod === "package" && <div className="sw-customer-package">
        <FormField label="Gói khách hàng sử dụng">
          {!ordering.customerId || ordering.customerKind !== "customer"
            ? <select disabled><option>Khách chưa gắn hồ sơ</option></select>
            : <select value={selectedCustomerPackageId} onChange={(e) => setSelectedCustomerPackageId(e.target.value)} disabled={eligiblePackagesQuery.isLoading || eligiblePackagesQuery.isError}>
              <option value="">{eligiblePackagesQuery.isLoading ? "Đang kiểm tra gói..." : "Chọn gói còn lượt"}</option>
              {(eligiblePackagesQuery.data ?? []).map((item) => <option value={item.id} key={item.id}>{item.packageName} · còn {item.remainingUses} lượt{item.expiresAt ? ` · hết hạn ${new Date(item.expiresAt).toLocaleDateString("vi-VN")}` : ""}</option>)}
            </select>}
        </FormField>
        {ordering.customerId && ordering.customerKind === "customer" && !eligiblePackagesQuery.isLoading && !eligiblePackagesQuery.isError && !eligiblePackagesQuery.data?.length && <p>Khách hàng chưa có gói phù hợp tại cơ sở này.</p>}
        {eligiblePackagesQuery.isError && <p role="alert">Không thể kiểm tra gói khách hàng. Tải lại và thử lại.</p>}
        {!ordering.customerId && <p>Tra cứu và gắn hồ sơ khách hàng tại bước tiếp nhận để dùng gói.</p>}
      </div>}
      <ModalError error={error} />
      <div className="sw-modal-actions"><button className="sw-text-button" onClick={() => setOrdering(null)}>Để sau</button><button className="sw-primary-button" onClick={saveOrder} disabled={confirmOrder.isPending || servicesQuery.isLoading}>{confirmOrder.isPending ? "Đang xác nhận..." : <><Check size={16} /> Chốt dịch vụ</>}</button></div>
    </Modal>}
  </div>;
}

function Metric({ label, value, icon, accent, hint }: { label: string; value: string; icon: React.ReactNode; accent: string; hint: string }) {
  return <div className={`sw-metric sw-${accent}`}><div className="sw-metric-top"><span>{label}</span><i>{icon}</i></div><div className="sw-metric-value">{value}</div><div className="sw-metric-hint">{hint}</div></div>;
}

function FormField({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return <label className={`sw-field ${wide ? "sw-field-wide" : ""}`}><span>{label}</span>{children}</label>;
}

function ModalError({ error }: { error: string }) {
  return error ? <div className="sw-modal-error" role="alert"><AlertTriangle size={15} />{error}</div> : null;
}

function VisitRow({ visit, busy, canWrite, onEdit, onOrder, onAction, onWorkflow }: {
  visit: OperationVisit; busy: boolean; onEdit: () => void; onOrder: () => void;
  canWrite: boolean;
  onAction: (visit: OperationVisit, action: OperationVisitActionInput["action"]) => void;
  onWorkflow: () => void;
}) {
  // The kiosk and its machine run these; staff only take the cash.
  const primaryAction = () => {
    if (visit.kiosk) return null;
    if (visit.status === "waiting" || visit.status === "assigned") return visit.orderConfirmed ? "start_wash" : null;
    if (visit.status === "washing") return "finish_wash";
    if (visit.status === "quality") return "quality_pass";
    if (visit.status === "ready") return "handover";
    if (visit.status === "handed") return "exit";
    return null;
  };
  const action = primaryAction();
  const actionCopy: Record<string, string> = { start_wash: "Bắt đầu rửa", finish_wash: "Rửa xong", quality_pass: "Đạt kiểm tra", handover: "Bàn giao xe", exit: "Hoàn tất lượt" };
  return <article className={`sw-visit-row ${visit.status === "washing" ? "is-washing" : ""}`} data-testid={`card-visit-${visit.id}`}>
    <div className="sw-visit-time"><span>{timeLabel(visit.arrivedAt)}</span><small>ĐẾN TRẠM</small><i className={statusTone[visit.status]} /></div>
    <div className="sw-visit-main"><div className="sw-visit-title"><strong>{visit.plate}</strong>{visit.detectedPlate && visit.detectedPlate !== visit.plate && <span className="sw-detected-plate">nhận diện: {visit.detectedPlate}</span>}<span className={`sw-status-pill ${statusTone[visit.status]}`}><i />{visit.kiosk && visit.status === "waiting" ? (visit.paymentStatus === "unpaid" ? "Chờ trả tiền tại kiosk" : "Chờ vào khoang") : statusLabels[visit.status]}</span></div><div className="sw-visit-details"><span>{visit.customer || "Khách vãng lai"}</span><i /> <span>{vehicleLabels[visit.type]}</span><i /> <span>{modeLabels[visit.mode]}</span><i /> <span>Làn {visit.lane || "—"}</span></div><div className="sw-visit-services">{visit.services.length ? visit.services.map((s) => <span key={`${visit.id}-${s.id}`}>{s.name}</span>) : <span className="sw-not-set">Chưa chốt dịch vụ</span>}</div></div>
    <div className="sw-visit-meta"><span>{visit.services.length ? money(visit.totalAmount) : "—"}</span><small>{visit.orderConfirmed ? `Đã chốt · ${paymentLabels[visit.paymentMethod]}` : "Chờ chốt dịch vụ"}</small>{visit.paymentStatus === "paid" && <b className="sw-paid-mark"><CheckCircle2 size={12} /> Đã ghi nhận</b>}</div>
    <div className="sw-visit-actions">
      {canWrite && !visit.orderConfirmed && (visit.status === "waiting" || visit.status === "assigned") && <button className="sw-row-secondary" onClick={onEdit} disabled={busy}>Sửa</button>}
      {canWrite && !visit.orderConfirmed && (visit.status === "waiting" || visit.status === "assigned") && <button className="sw-row-secondary" onClick={onOrder} disabled={busy}>Chốt dịch vụ</button>}
      {canWrite && visit.orderConfirmed && visit.paymentStatus === "unpaid" && (!visit.kiosk || visit.paymentMethod === "cash") && !["handed", "exited"].includes(visit.status) && <button className="sw-row-secondary" onClick={() => onAction(visit, "mark_paid")} disabled={busy}>{busy ? "Đang ghi nhận" : "Xác nhận đã thu"}</button>}
       {canWrite && !visit.kiosk && visit.status === "quality" && <button className="sw-row-secondary" onClick={() => onAction(visit, "quality_fail")} disabled={busy}>QC không đạt</button>}
      {visit.kiosk && !["handed", "exited"].includes(visit.status) && <Link className="sw-row-action" href="/staff/kiosk">Xem ở kiosk</Link>}
      {canWrite && action && <button className="sw-row-action" onClick={() => onAction(visit, action)} disabled={busy}>{busy ? <RefreshCw className="sw-spin" size={14} /> : action === "start_wash" ? <ArrowDownRight size={14} /> : action === "exit" ? <ArrowUpRight size={14} /> : <Check size={14} />}{busy ? "Đang xử lý" : actionCopy[action]}</button>}
       <button className="sw-row-secondary" onClick={onWorkflow} disabled={busy}>Lịch sử</button>
    </div>
  </article>;
}
