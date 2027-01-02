import { useEffect, useMemo, useState } from "react";
import { counterPrice, useCounterDiscount } from "@workspace/station-ui";
import { Link } from "wouter";
import {
  getListOperationVisitsQueryKey,
  getListOperationServicesQueryKey,
  getListBranchCustomersQueryKey,
  getListEligibleCustomerPackagesQueryKey,
  getListBranchesQueryKey,
  useApplyOperationVisitAction,
  useConfirmOperationOrder,
  useCreateOperationVisit,
  useListBranchCustomers,
  useListBranches,
  useListEligibleCustomerPackages,
  useListOperationServices,
  useListOperationVisits,
  useUpdateOperationVisit,
  type BranchCustomerListItem,
  type OperationOrderInput,
  type OperationVisit,
  type OperationVisitActionInput,
  type OperationVisitInput,
  type OperationVisitUpdate,
  getGetOperationLocationContextQueryKey,
  useOpenOperationShift,
  useGetOperationLocationContext,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Droplets,
  Edit3,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { OperationPaymentPanel } from "./OperationPaymentPanel";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type VehicleType = OperationVisitInput["type"];
type WashMode = OperationVisitInput["mode"];
type PaymentMethod = OperationOrderInput["paymentMethod"];
type VisitStatus = OperationVisit["status"];

type ServiceOption = {
  id: string;
  name: string;
  description: string;
  price: (type: VehicleType, mode: WashMode, vehicleTypeCode: string | null) => number | null;
  types: VehicleType[];
  modes: WashMode[];
};

type VisitDraft = Pick<OperationVisitInput, "plate" | "confidence" | "lane" | "type" | "customer" | "customerKind" | "mode"> & {
  customerId: number | null;
  services: string[];
  paymentMethod: PaymentMethod;
  customerPackageId: number | null;
};
type CustomerLookupQuery = {
  data: BranchCustomerListItem[] | undefined;
  isError: boolean;
  isLoading: boolean;
  error: unknown;
};

const statusLabels: Record<VisitStatus, string> = {
  waiting: "Chờ tiếp nhận",
  assigned: "Đã phân công",
  washing: "Đang rửa",
  quality: "Kiểm tra chất lượng",
  ready: "Chờ bàn giao",
  handed: "Đã bàn giao",
  exited: "Đã rời trạm",
};
const typeLabels: Record<VehicleType, string> = {
  motorcycle: "Xe máy",
  car: "Ô tô",
  commercial: "Xe thương mại",
};
const modeLabels: Record<WashMode, string> = {
  manual: "Thủ công",
  self: "Tự phục vụ",
  automatic: "Tự động",
};
const paymentLabels: Record<PaymentMethod, string> = {
  cash: "Tiền mặt",
  qr: "Chuyển khoản QR",
  wallet: "Ví khách hàng",
  package: "Gói dịch vụ khách hàng",
  corporate: "Công nợ doanh nghiệp",
};
const statusTone: Record<VisitStatus, string> = {
  waiting: "border-amber-200 bg-amber-50 text-amber-800",
  assigned: "border-sky-200 bg-sky-50 text-sky-800",
  washing: "border-blue-200 bg-blue-50 text-blue-800",
  quality: "border-violet-200 bg-violet-50 text-violet-800",
  ready: "border-teal-200 bg-teal-50 text-teal-800",
  handed: "border-emerald-200 bg-emerald-50 text-emerald-800",
  exited: "border-slate-200 bg-slate-100 text-slate-600",
};
const nextAction: Partial<Record<VisitStatus, OperationVisitActionInput["action"]>> = {
  assigned: "start_wash",
  washing: "finish_wash",
  quality: "quality_pass",
  ready: "handover",
  handed: "exit",
};
const nextActionLabel: Partial<Record<VisitStatus, string>> = {
  assigned: "Bắt đầu rửa",
  washing: "Hoàn tất rửa · kiểm tra",
  quality: "Đạt kiểm tra",
  ready: "Xác nhận bàn giao",
  handed: "Xác nhận xe rời trạm",
};

const emptyDraft = (): VisitDraft => ({
  plate: "",
  confidence: 100,
  lane: "Làn 01",
  type: "car",
  customer: "Khách vãng lai",
  customerKind: "walkin",
  customerId: null,
  mode: "manual",
  services: [],
  paymentMethod: "cash",
  customerPackageId: null,
});

const formatMoney = (amount: number) => new Intl.NumberFormat("vi-VN").format(amount) + " ₫";
const formatTime = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
};
const normalizedPlate = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message.replace(/^HTTP \d+ [^:]+:\s*/, "") : "Có lỗi xảy ra. Vui lòng thử lại.";

type OperationBranchOption = { id: number; name: string; address?: string };

export default function Operations({
  branchOptions,
  initialBranchId,
  onBack,
}: {
  branchOptions?: OperationBranchOption[];
  initialBranchId?: number;
  onBack?: () => void;
} = {}) {
  const queryClient = useQueryClient();
  const branchesQuery = useListBranches({
    query: { queryKey: getListBranchesQueryKey(), enabled: !branchOptions },
  });
  const branches = branchOptions ?? branchesQuery.data ?? [];
  const [branchId, setBranchId] = useState<number | null>(null);
  const activeBranchId = branches.some((branch) => branch.id === branchId)
    ? branchId!
    : branches.some((branch) => branch.id === initialBranchId)
      ? initialBranchId!
      : branches[0]?.id ?? 0;
  // Lanes and wash modes come from the site's configuration, not a fixed list.
  const locationContextQuery = useGetOperationLocationContext({ branchId: activeBranchId }, {
    query: { queryKey: getGetOperationLocationContextQueryKey({ branchId: activeBranchId }), enabled: activeBranchId > 0 },
  });
  const siteLanes = (locationContextQuery.data?.lanes ?? [])
    .filter((lane) => lane.status === "active" && lane.direction !== "exit")
    .map((lane) => lane.laneName || lane.laneCode);
  const laneOptions = siteLanes.length ? siteLanes : ["Làn 01"];
  const serviceQuery = useListOperationServices(
    { branchId: activeBranchId },
    {
      query: {
        queryKey: getListOperationServicesQueryKey({ branchId: activeBranchId }),
        enabled: activeBranchId > 0,
        refetchInterval: 30000,
      },
    },
  );
  const serviceOptions = useMemo<ServiceOption[]>(() => {
    const effectiveByCode = new Map<string, ServiceOption & { branchId: number | null }>();
    for (const service of (serviceQuery.data ?? []).filter((item) => item.isActive && item.salesChannels?.includes("counter") !== false)) {
      if (!effectiveByCode.has(service.code) || service.branchId === activeBranchId) {
        effectiveByCode.set(service.code, {
          id: service.code,
          name: service.name,
          description: service.description,
          // The amount charged comes from the price for this vehicle and wash type; the base price is only a fallback.
          price: (type, mode, vehicleTypeCode) => counterPrice(service, { type, vehicleTypeCode }, mode),
          types: service.vehicleTypes,
          modes: service.modes,
          branchId: service.branchId,
        });
      }
    }
    return Array.from(effectiveByCode.values());
  }, [activeBranchId, serviceQuery.data]);
  const siteModes = [...new Set(serviceOptions.flatMap((service) => service.modes))];
  const siteVehicleTypes = [...new Set(serviceOptions.flatMap((service) => service.types))];
  const visitsQuery = useListOperationVisits(
    { branchId: activeBranchId },
    {
      query: {
        queryKey: getListOperationVisitsQueryKey({ branchId: activeBranchId }),
        enabled: activeBranchId > 0,
        refetchInterval: 8000,
      },
    },
  );
  const visits = visitsQuery.data ?? [];
  const createVisitMutation = useCreateOperationVisit();
  const updateVisitMutation = useUpdateOperationVisit();
  const confirmOrderMutation = useConfirmOperationOrder();
  const actionMutation = useApplyOperationVisitAction();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState<"all" | "incoming" | "active" | "done">("all");
  const [search, setSearch] = useState("");
  const [arrivalOpen, setArrivalOpen] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [needShift, setNeedShift] = useState(false);
  const openShiftMutation = useOpenOperationShift();
  const [exitPlate, setExitPlate] = useState("");
  const [exitKeys, setExitKeys] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [toast, setToast] = useState("");
  const [draft, setDraft] = useState<VisitDraft>(emptyDraft);
  const [arrivalDraft, setArrivalDraft] = useState<VisitDraft>(emptyDraft);
  const [arrivalCode, setArrivalCode] = useState("");
  const arrivalTypes = (locationContextQuery.data?.vehicleTypes ?? []).filter((item) => item.vehicleClass === arrivalDraft.type);
  const [customerSearch, setCustomerSearch] = useState("");
  const [detailsSaved, setDetailsSaved] = useState(true);

  const selected = visits.find((visit) => visit.id === selectedId) ?? visits[0];
  // Changing the vehicle class drops the exact type, as the server does when the change is saved.
  const exactType = selected && selected.type === draft.type ? selected.vehicleTypeCode ?? null : null;
  const lookupDraft = arrivalOpen ? arrivalDraft : draft;
  const trimmedCustomerSearch = customerSearch.trim();
  const customerLookupQuery = useListBranchCustomers(
    {
      branchId: activeBranchId,
      q: trimmedCustomerSearch.length >= 2 ? trimmedCustomerSearch : "__",
    },
    {
      query: {
        queryKey: getListBranchCustomersQueryKey({
          branchId: activeBranchId,
          q: trimmedCustomerSearch.length >= 2 ? trimmedCustomerSearch : "__",
        }),
        enabled:
          activeBranchId > 0 &&
          lookupDraft.customerKind === "customer" &&
          trimmedCustomerSearch.length >= 2,
        staleTime: 15000,
      },
    },
  );
  const eligiblePackagesQuery = useListEligibleCustomerPackages(
    {
      customerId: draft.customerId ?? 1,
      branchId: activeBranchId,
      vehicleType: draft.type,
      mode: draft.mode,
      ...(selected?.vehicleId ? { vehicleId: selected.vehicleId } : {}),
    },
    {
      query: {
        queryKey: getListEligibleCustomerPackagesQueryKey({
          customerId: draft.customerId ?? 1,
          branchId: activeBranchId,
          vehicleType: draft.type,
          mode: draft.mode,
          ...(selected?.vehicleId ? { vehicleId: selected.vehicleId } : {}),
        }),
        enabled:
          !arrivalOpen &&
          activeBranchId > 0 &&
          !!draft.customerId &&
          draft.customerKind === "customer" &&
          !selected?.orderConfirmed,
        staleTime: 10000,
      },
    },
  );
  const eligiblePackages = eligiblePackagesQuery.data ?? [];
  const queryKey = getListOperationVisitsQueryKey({ branchId: activeBranchId });
  const busy =
    createVisitMutation.isPending ||
    updateVisitMutation.isPending ||
    confirmOrderMutation.isPending ||
    actionMutation.isPending;

  useEffect(() => {
    if (!branches.some((branch) => branch.id === branchId) && branches.length) {
      const preferred = branches.find((branch) => branch.id === initialBranchId);
      setBranchId(preferred?.id ?? branches[0]!.id);
    }
  }, [branchId, branches, initialBranchId]);

  useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id);
  }, [selected, selectedId]);

  useEffect(() => {
    if (!selected) return;
    setDraft({
      plate: selected.plate,
      confidence: selected.confidence,
      lane: selected.lane,
      type: selected.type,
      customer: selected.customer,
      customerKind: selected.customerKind,
      customerId: selected.customerId,
      mode: selected.mode,
      services: selected.services.map((service) => service.id),
      paymentMethod: selected.paymentMethod,
      customerPackageId: selected.customerPackageId,
    });
    setCustomerSearch(selected.customerId ? selected.customer : "");
    setDetailsSaved(true);
  }, [selectedId]); // Refresh the edit draft only when staff choose a different visit.

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const filtered = useMemo(
    () =>
      visits
        .filter((visit) => {
          const matchesSearch = `${visit.plate} ${visit.customer} ${visit.publicId}`
            .toLowerCase()
            .includes(search.toLowerCase());
          const matchesFilter =
            filter === "all" ||
            (filter === "incoming" && visit.status === "waiting") ||
            (filter === "active" && ["assigned", "washing", "quality", "ready"].includes(visit.status)) ||
            (filter === "done" && ["handed", "exited"].includes(visit.status));
          return matchesSearch && matchesFilter;
        })
        .sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt)),
    [filter, search, visits],
  );
  const selectedServices = selected?.services ?? [];
  const draftServices = serviceOptions.filter((service) => draft.services.includes(service.id));
  const draftTotal = draftServices.reduce((sum, service) => sum + (service.price(draft.type, draft.mode, exactType) ?? 0), 0);
  const discount = useCounterDiscount(selected && !selected.orderConfirmed && detailsSaved ? selected.id : null, draft.services, draft.paymentMethod !== "package");
  const duplicate = selected
    ? visits.some(
        (visit) =>
          visit.id !== selected.id &&
          visit.status !== "exited" &&
          normalizedPlate(visit.plate) === normalizedPlate(draft.plate),
      )
    : false;
  const activeCount = visits.filter((visit) => !["handed", "exited"].includes(visit.status)).length;
  const waitingCount = visits.filter((visit) => visit.status === "waiting").length;
  const qualityCount = visits.filter((visit) => ["quality", "ready"].includes(visit.status)).length;
  const packageCount = visits.filter((visit) => visit.packageHeld && visit.status !== "exited").length;

  const updateCache = (updated: OperationVisit) => {
    queryClient.setQueryData<OperationVisit[]>(queryKey, (current) => {
      if (!current) return [updated];
      const exists = current.some((visit) => visit.id === updated.id);
      return exists
        ? current.map((visit) => (visit.id === updated.id ? updated : visit))
        : [updated, ...current];
    });
    void queryClient.invalidateQueries({ queryKey });
  };

  const saveDetails = async (updates: OperationVisitUpdate, successMessage = "Đã lưu thông tin lượt xe.") => {
    if (!selected) return false;
    try {
      const updated = await updateVisitMutation.mutateAsync({ id: selected.id, data: updates });
      updateCache(updated);
      setDraft((current) => ({
        ...current,
        plate: updated.plate,
        confidence: updated.confidence,
        lane: updated.lane,
        type: updated.type,
        customer: updated.customer,
        customerKind: updated.customerKind,
        customerId: updated.customerId,
        mode: updated.mode,
        customerPackageId: updated.customerPackageId,
      }));
      setDetailsSaved(true);
      setToast(successMessage);
      return true;
    } catch (error) {
      setToast(getErrorMessage(error));
      return false;
    }
  };

  const createArrival = async () => {
    if (!arrivalDraft.plate.trim()) {
      setToast("Vui lòng nhập biển số xe.");
      return;
    }
    if (arrivalDraft.customerKind === "customer" && !arrivalDraft.customerId) {
      setToast("Hãy tra cứu và chọn hồ sơ khách hàng trước khi tiếp nhận.");
      return;
    }
    const payload: OperationVisitInput = {
      branchId: activeBranchId,
      plate: arrivalDraft.plate.trim().toUpperCase(),
      confidence: Math.max(0, Math.min(100, Number(arrivalDraft.confidence) || 0)),
      lane: arrivalDraft.lane,
      type: arrivalDraft.type,
      ...(arrivalTypes.some((item) => item.code === arrivalCode) ? { vehicleTypeCode: arrivalCode } : {}),
      customer: arrivalDraft.customerKind === "walkin" ? "Khách vãng lai" : arrivalDraft.customer.trim(),
      customerKind: arrivalDraft.customerKind,
      ...(arrivalDraft.customerKind === "customer" && arrivalDraft.customerId
        ? { customerId: arrivalDraft.customerId }
        : {}),
      mode: arrivalDraft.mode,
    };
    try {
      const created = await createVisitMutation.mutateAsync({ data: payload });
      updateCache(created);
      setSelectedId(created.id);
      setArrivalOpen(false);
      setArrivalDraft(emptyDraft());
      setArrivalCode("");
      setCustomerSearch("");
      setToast("Đã lưu lượt xe mới vào hệ thống.");
    } catch (error) {
      setToast(getErrorMessage(error));
    }
  };

  const confirmPlate = async () => {
    if (!selected) return;
    const saved = await saveDetails(
      {
        plate: draft.plate.trim().toUpperCase(),
        confidence: 100,
        lane: draft.lane,
        type: draft.type,
        customer: draft.customerKind === "walkin" ? "Khách vãng lai" : draft.customer.trim(),
        customerKind: draft.customerKind,
        customerId: draft.customerKind === "customer" ? draft.customerId : null,
        mode: draft.mode,
      },
      "Đã xác nhận biển số và lưu thông tin tiếp nhận.",
    );
    if (saved) setDraft((current) => ({ ...current, confidence: 100 }));
  };

  const confirmOrder = async () => {
    if (!selected) return;
    if (!detailsSaved) {
      setToast("Lưu thông tin tiếp nhận trước khi xác nhận đơn.");
      return;
    }
    if (duplicate) {
      setToast("Biển số này đã có lượt đang mở.");
      return;
    }
    const compatible = serviceOptions.filter(
      (service) => service.price(draft.type, draft.mode, exactType) !== null,
    );
    if (!draft.services.length || draft.services.some((id) => !compatible.some((service) => service.id === id))) {
      setToast("Chọn ít nhất một dịch vụ phù hợp với loại xe và hình thức rửa.");
      return;
    }
    const payload: OperationOrderInput = {
      services: draft.services,
      paymentMethod: draft.paymentMethod,
      ...discount.payload,
      ...(draft.paymentMethod === "package" && draft.customerPackageId
        ? { customerPackageId: draft.customerPackageId }
        : {}),
    };
    try {
      const updated = await confirmOrderMutation.mutateAsync({ id: selected.id, data: payload });
      updateCache(updated);
      setDraft((current) => ({
        ...current,
        services: updated.services.map((service) => service.id),
        paymentMethod: updated.paymentMethod,
        customerPackageId: updated.customerPackageId,
      }));
      setToast(
        updated.packageHeld
          ? "Đơn đã xác nhận. Quyền gói được giữ chỗ, chưa trừ lượt."
          : "Đơn rửa đã được xác nhận.",
      );
    } catch (error) {
      setToast(getErrorMessage(error));
    }
  };

  const applyAction = async (action: OperationVisitActionInput["action"], exitOverrideReason?: string) => {
    if (!selected) return;
    try {
      const updated = await actionMutation.mutateAsync({
        id: selected.id,
        data: {
          action,
          ...(exitOverrideReason ? { exitOverrideReason } : {}),
          ...(action === "exit" ? { exitPlate: exitPlate.trim().toUpperCase(), keysReturned: exitKeys } : {}),
        },
      });
      updateCache(updated);
      setOverrideOpen(false);
      setOverrideReason("");
      if (action === "exit") setExitOpen(false);
      setToast(
        action === "mark_paid"
          ? "Đã ghi nhận đã thu tiền. Chưa kết nối cổng thanh toán."
          : action === "rework"
            ? "Đã chuyển về bước rửa lại, không tạo phí mới."
            : "Đã cập nhật tiến trình lượt xe.",
      );
    } catch (error) {
      const message = getErrorMessage(error);
      if (action === "mark_paid" && message.includes("Mở ca")) setNeedShift(true);
      setToast(message);
    }
  };

  const openShiftAndCollect = async () => {
    try {
      await openShiftMutation.mutateAsync({ data: { branchId: activeBranchId, openingCash: 0, openingNote: "Mở ca từ Trung tâm vận hành" } });
      setNeedShift(false);
      await applyAction("mark_paid");
    } catch (error) {
      setToast(getErrorMessage(error));
    }
  };

  const saveArrivalDraft = async () => {
    if (!selected) return;
    const saved = await saveDetails({
      plate: draft.plate.trim().toUpperCase(),
      confidence: draft.confidence,
      lane: draft.lane,
      type: draft.type,
      customer: draft.customerKind === "walkin" ? "Khách vãng lai" : draft.customer.trim(),
      customerKind: draft.customerKind,
      customerId: draft.customerKind === "customer" ? draft.customerId : null,
      mode: draft.mode,
    });
    if (saved) {
      setDetailsSaved(true);
      setToast("Đã lưu thông tin tiếp nhận.");
    }
  };

  const toggleService = (serviceId: string) => {
    if (selected?.orderConfirmed) return;
    setDraft((current) => ({
      ...current,
      services: current.services.includes(serviceId)
        ? current.services.filter((id) => id !== serviceId)
        : [...current.services, serviceId],
    }));
  };

  const currentBranch = branches.find((branch) => branch.id === activeBranchId);
  const stageAction = selected ? nextAction[selected.status] : undefined;
  const stageLabel = selected ? nextActionLabel[selected.status] : undefined;
  const showExitException = selected && selected.status !== "exited" && selected.status !== "handed";

  return (
    <div className="ops-page wc-module space-y-5 pb-8">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.16em] text-slate-500">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Điều hành ·{" "}
            {branches.length > 1 ? (
              <select
                value={activeBranchId}
                onChange={(event) => {
                  setBranchId(Number(event.target.value));
                  setSelectedId(null);
                }}
                className="max-w-[240px] rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold uppercase tracking-normal text-slate-700"
                data-testid="select-operation-branch"
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </select>
            ) : (
              currentBranch?.name ?? "Đang tải cơ sở"
            )}
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900">Trung tâm vận hành</h1>
          <p className="mt-1 text-sm text-slate-500">Theo dõi lượt xe từ cổng vào đến khi rời trạm.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onBack && <Button variant="outline" onClick={onBack} className="h-10 gap-2 rounded-lg border-slate-200"><ArrowLeft className="h-4 w-4" />Quay lại tổng quan</Button>}
          <span className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Đồng bộ từ máy chủ
          </span>
          <Button
            onClick={() => {
              setArrivalDraft({
                ...emptyDraft(),
                lane: laneOptions[0],
                mode: siteModes.includes("manual") || !siteModes.length ? "manual" : siteModes[0],
                type: siteVehicleTypes.includes("car") || !siteVehicleTypes.length ? "car" : siteVehicleTypes[0],
              });
              setCustomerSearch("");
              setArrivalOpen(true);
            }}
            className="h-10 gap-2 rounded-lg bg-slate-900 px-4 text-white hover:bg-slate-800"
            data-testid="button-simulate-arrival"
          >
            <Plus className="h-4 w-4" />
            Tiếp nhận xe
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric icon={<Activity className="h-4 w-4" />} label="Lượt đang xử lý" value={activeCount} detail="Tại cơ sở hiện chọn" tone="blue" />
        <Metric icon={<Clock3 className="h-4 w-4" />} label="Đang chờ tiếp nhận" value={waitingCount} detail="Cần xác nhận thông tin" tone="amber" />
        <Metric icon={<ClipboardCheck className="h-4 w-4" />} label="Chờ kiểm tra / bàn giao" value={qualityCount} detail="Ưu tiên hoàn tất" tone="teal" />
        <Metric icon={<ShieldCheck className="h-4 w-4" />} label="Quyền gói đang giữ" value={packageCount} detail="Chưa trừ lượt gói" tone="violet" />
      </div>

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(320px,0.83fr)_minmax(0,1.67fr)]">
        <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
          <div className="border-b border-slate-100 bg-white p-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-semibold text-slate-900">Hàng xe tại trạm</h2>
                <p className="mt-0.5 text-xs text-slate-500">Lượt xe đang được lưu trên máy chủ</p>
              </div>
              <Badge variant="secondary" className="rounded-full bg-slate-100 text-slate-600">{filtered.length} lượt</Badge>
            </div>
            <div className="relative mt-4">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm biển số, khách hàng..."
                className="h-9 rounded-lg border-slate-200 pl-9 text-sm"
                data-testid="input-queue-search"
              />
            </div>
            <div className="mt-3 flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">
              {([["all", "Tất cả"], ["incoming", "Tiếp nhận"], ["active", "Đang xử lý"], ["done", "Hoàn tất"]] as const).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  className={`shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${filter === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
                  data-testid={`filter-queue-${key}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-[740px] overflow-y-auto bg-slate-50/60 p-2.5">
            {visitsQuery.isLoading ? (
              <div className="py-12 text-center text-sm text-slate-500">Đang tải lượt xe…</div>
            ) : visitsQuery.isError ? (
              <div className="p-4 text-sm text-rose-700" role="alert">{getErrorMessage(visitsQuery.error)}</div>
            ) : filtered.length ? (
              filtered.map((visit) => (
                <button
                  key={visit.id}
                  onClick={() => setSelectedId(visit.id)}
                  className={`mb-2 w-full rounded-lg border p-3.5 text-left transition-all ${selected?.id === visit.id ? "border-blue-300 bg-blue-50/70 ring-1 ring-blue-200" : "border-slate-200 bg-white hover:border-slate-300"}`}
                  data-testid={`select-visit-${visit.id}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[17px] font-bold tracking-wide text-slate-900">{visit.plate}</span>
                        {visit.confidence < 80 && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">Kiểm tra biển số</span>}
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500">{visit.customer} · {typeLabels[visit.type]}</p>
                    </div>
                    <StatusPill status={visit.status} />
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1"><Clock3 className="h-3 w-3" />{formatTime(visit.arrivedAt)} · {visit.lane}</span>
                    <span className="font-medium text-slate-600">{visit.publicId}</span>
                  </div>
                </button>
              ))
            ) : (
              <div className="py-12 text-center">
                <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400"><Search className="h-4 w-4" /></div>
                <p className="text-sm font-medium text-slate-700">Chưa có lượt xe phù hợp</p>
                <p className="mt-1 text-xs text-slate-500">Thêm lượt xe mô phỏng để bắt đầu theo dõi.</p>
              </div>
            )}
          </div>
        </Card>

        {selected ? (
          <div className="min-w-0 space-y-4">
            <Card className="overflow-hidden rounded-xl border-slate-200 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-white p-4 sm:p-5">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Droplets className="h-5 w-5" /></div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xl font-bold tracking-wide text-slate-900">{selected.plate}</span>
                      <StatusPill status={selected.status} />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{selected.publicId} · Vào lúc {formatTime(selected.arrivedAt)} · {selected.lane}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {selected.orderConfirmed ? (
                    <Badge variant="outline" className="h-8 gap-1.5 border-slate-200 px-2.5 text-xs text-slate-600">
                      <KeyRound className="h-3.5 w-3.5" /> Đơn đã khóa
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="h-8 border-blue-200 bg-blue-50 px-2.5 text-xs text-blue-700">
                      Đang tiếp nhận
                    </Badge>
                  )}
                </div>
              </div>
              <CardContent className="p-4 sm:p-5">
                {duplicate && <Notice tone="rose"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span><b>Trùng biển số:</b> đã có lượt khác đang mở. Không thể xác nhận đơn.</span></Notice>}
                {selected.confidence < 80 && (
                  <Notice tone="amber">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="flex flex-1 flex-wrap items-center justify-between gap-3">
                      <span><b>Độ tin cậy {selected.confidence}%.</b> Xác nhận biển số trước khi tạo đơn.</span>
                      {!selected.orderConfirmed && <Button size="sm" disabled={busy} onClick={confirmPlate} className="h-8 bg-amber-800 text-white hover:bg-amber-900" data-testid="button-confirm-plate"><Check className="mr-1 h-3.5 w-3.5" />Xác nhận biển số</Button>}
                    </span>
                  </Notice>
                )}

                <div className="grid gap-4 md:grid-cols-2">
                  <Field label="Biển số xe">
                    <div className="flex gap-2">
                      <Input
                        value={draft.plate}
                        disabled={selected.orderConfirmed}
                        onChange={(event) => {
                          setDraft((current) => ({ ...current, plate: event.target.value.toUpperCase() }));
                          setDetailsSaved(false);
                        }}
                        className="h-9 font-mono font-semibold uppercase tracking-wider"
                        data-testid="input-plate-correction"
                      />
                      {selected.anprEventId != null && <span className={`flex shrink-0 items-center rounded-md px-2 text-[10px] font-semibold ${selected.confidence >= 80 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{selected.confidence}%</span>}
                    </div>
                  </Field>
                  <Field label="Phân loại xe">
                    <select value={draft.type} disabled={selected.orderConfirmed} onChange={(event) => { setDraft((current) => ({ ...current, type: event.target.value as VehicleType, services: [], customerPackageId: null })); setDetailsSaved(false); }} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-blue-200" data-testid="select-vehicle-type">
                      {Object.entries(typeLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                    </select>
                  </Field>
                  <Field label="Khách hàng">
                    <div className="space-y-2">
                      <select value={draft.customerKind} disabled={selected.orderConfirmed} onChange={(event) => {
                        const customerKind = event.target.value as VisitDraft["customerKind"];
                        setDraft((current) => ({
                          ...current,
                          customerKind,
                          customer: customerKind === "walkin" ? "Khách vãng lai" : "",
                          customerId: null,
                          customerPackageId: null,
                        }));
                        setCustomerSearch("");
                        setDetailsSaved(false);
                      }} className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs" data-testid="select-customer-kind">
                        <option value="walkin">Khách vãng lai</option><option value="customer">Khách hàng đã có hồ sơ</option>
                      </select>
                      {draft.customerKind === "customer" && (
                        <CustomerSearchInput
                          customerId={draft.customerId}
                          customerName={draft.customer}
                          search={customerSearch}
                          query={customerLookupQuery}
                          disabled={selected.orderConfirmed}
                          testId="input-customer-name"
                          onSearch={(value) => {
                            setCustomerSearch(value);
                            setDraft((current) => ({
                              ...current,
                              customer: value,
                              customerId: null,
                              customerPackageId: null,
                            }));
                            setDetailsSaved(false);
                          }}
                          onSelect={(customer) => {
                            setDraft((current) => ({
                              ...current,
                              customerId: customer.id,
                              customer: customer.name,
                              customerPackageId: null,
                            }));
                            setCustomerSearch(customer.name);
                            setDetailsSaved(false);
                          }}
                        />
                      )}
                    </div>
                  </Field>
                  <Field label="Hình thức rửa">
                    <select value={draft.mode} disabled={selected.orderConfirmed} onChange={(event) => { setDraft((current) => ({ ...current, mode: event.target.value as WashMode, services: [], customerPackageId: null })); setDetailsSaved(false); }} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-wash-mode">
                      {Object.entries(modeLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                    </select>
                  </Field>
                  {!selected.orderConfirmed && (
                    <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-500">{detailsSaved ? "Thông tin đã đồng bộ." : "Có thay đổi chưa được lưu."}</p>
                      <Button variant="outline" size="sm" disabled={busy || detailsSaved || !draft.plate.trim()} onClick={saveArrivalDraft} data-testid="button-save-visit-details">Lưu thông tin tiếp nhận</Button>
                    </div>
                  )}
                </div>

                <div className="mt-5">
                  <div className="mb-2 flex items-end justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-800">Dịch vụ phù hợp</h3>
                      <p className="mt-0.5 text-[11px] text-slate-500">Lọc theo {typeLabels[draft.type].toLowerCase()} và hình thức {modeLabels[draft.mode].toLowerCase()}.</p>
                    </div>
                    <span className="text-xs font-semibold text-slate-700">{selected.orderConfirmed ? selectedServices.length : draft.services.length} đã chọn</span>
                  </div>
                  {serviceQuery.isError && <Notice tone="rose"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>Không tải được danh mục dịch vụ: {getErrorMessage(serviceQuery.error)}</span></Notice>}
                  {!serviceQuery.isLoading && !serviceOptions.length && <Notice tone="amber"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>Chưa có dịch vụ đang hoạt động phù hợp. Hãy thêm dịch vụ trong mục Cài đặt → Cấu hình dịch vụ.</span></Notice>}
                  <div className="grid gap-2 sm:grid-cols-2">
                    {serviceOptions.filter((service) => service.price(draft.type, draft.mode, exactType) !== null).map((service) => {
                      const chosen = selected.orderConfirmed
                        ? selectedServices.some((item) => item.id === service.id)
                        : draft.services.includes(service.id);
                      return (
                        <button
                          key={service.id}
                          disabled={selected.orderConfirmed || busy}
                          onClick={() => toggleService(service.id)}
                          className={`flex items-start justify-between gap-3 rounded-lg border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${chosen ? "border-blue-300 bg-blue-50/60" : "border-slate-200 bg-white hover:bg-slate-50"}`}
                          data-testid={`toggle-service-${service.id}`}
                        >
                          <span className="flex gap-2.5">
                            <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${chosen ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300"}`}>{chosen && <Check className="h-3 w-3" />}</span>
                            <span><span className="block text-xs font-semibold text-slate-800">{service.name}</span><span className="mt-0.5 block text-[10px] text-slate-500">{service.description}</span></span>
                          </span>
                          <span className="shrink-0 text-xs font-semibold text-slate-700">{formatMoney(service.price(draft.type, draft.mode, exactType) ?? 0)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_auto] sm:items-center">
                  <Field label="Hình thức thanh toán">
                    <select value={draft.paymentMethod} disabled={selected.orderConfirmed} onChange={(event) => setDraft((current) => ({
                      ...current,
                      paymentMethod: event.target.value as PaymentMethod,
                      customerPackageId: event.target.value === "package" ? current.customerPackageId : null,
                    }))} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-payment-method">
                      {Object.entries(paymentLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                    </select>
                  </Field>
                  <div className="text-right"><p className="text-[10px] uppercase tracking-wide text-slate-500">Tổng đơn</p><p className="font-mono text-lg font-bold text-slate-900">{formatMoney(selected.orderConfirmed ? selected.totalAmount : discount.total ?? draftTotal)}</p>{selected.orderConfirmed && (selected.discountAmount ?? 0) > 0 && <p className="text-[11px] text-emerald-700">Đã giảm {formatMoney(selected.discountAmount ?? 0)}</p>}</div>
                </div>
                {discount.field}
                {!selected.orderConfirmed && draft.paymentMethod === "package" && (
                  <div className="mt-3">
                    <Field label="Gói dịch vụ đủ điều kiện tại trạm">
                      <select
                        value={draft.customerPackageId ?? ""}
                        disabled={
                          !draft.customerId ||
                          eligiblePackagesQuery.isLoading ||
                          eligiblePackagesQuery.isError ||
                          !eligiblePackages.length
                        }
                        onChange={(event) => setDraft((current) => ({
                          ...current,
                          customerPackageId: event.target.value ? Number(event.target.value) : null,
                        }))}
                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                        data-testid="select-customer-package"
                      >
                        <option value="">Chọn gói còn lượt...</option>
                        {eligiblePackages.map((customerPackage) => (
                          <option value={customerPackage.id} key={customerPackage.id}>
                            {customerPackage.packageName} · {customerPackage.remainingUses} lượt · {customerPackage.packageCode}
                            {customerPackage.expiresAt ? ` · hết hạn ${new Date(customerPackage.expiresAt).toLocaleDateString("vi-VN")}` : ""}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {eligiblePackagesQuery.isError && <p role="alert" className="mt-1 text-xs text-rose-700">Không tải được gói đủ điều kiện: {getErrorMessage(eligiblePackagesQuery.error)}</p>}
                    {!draft.customerId && <p className="mt-1 text-xs text-amber-700">Tra cứu và chọn hồ sơ khách hàng để kiểm tra gói.</p>}
                    {draft.customerId && !eligiblePackagesQuery.isLoading && !eligiblePackagesQuery.isError && !eligiblePackages.length && (
                      <p className="mt-1 text-xs text-amber-700">Khách hàng không có gói còn lượt phù hợp với trạm, loại xe và hình thức rửa này.</p>
                    )}
                    {draft.customerPackageId && !detailsSaved && (
                      <p className="mt-1 text-xs text-amber-700">Lưu thông tin tiếp nhận trước khi xác nhận sử dụng gói.</p>
                    )}
                  </div>
                )}
                <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-relaxed text-slate-500"><KeyRound className="mt-0.5 h-3 w-3 shrink-0" />Chương trình tạo quyền lợi/gói cho khách; chỉ gói đã cấp, còn lượt và áp dụng tại trạm mới dùng được. Gói được giữ khi xác nhận đơn, trừ lượt khi bắt đầu rửa và hoàn lại nếu hủy trước khi rửa. QR/tiền mặt hiện chỉ được nhân viên ghi nhận.</p>
                {!selected.orderConfirmed && (
                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <Button onClick={confirmOrder} disabled={busy || serviceQuery.isLoading || serviceQuery.isError || !detailsSaved || selected.confidence < 80 || duplicate || !draft.services.length || (draft.paymentMethod === "package" && (!draft.customerId || !draft.customerPackageId || eligiblePackagesQuery.isLoading || eligiblePackagesQuery.isError))} className="h-9 gap-2 rounded-lg bg-blue-700 px-4 text-white hover:bg-blue-800 disabled:opacity-45" data-testid="button-confirm-order"><CheckCircle2 className="h-4 w-4" />Xác nhận đơn & phân công</Button>
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="grid gap-4 lg:grid-cols-[1.3fr_.7fr]">
              <Card className="rounded-xl border-slate-200 shadow-sm">
                <CardContent className="p-4 sm:p-5">
                  <div className="flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Tiến trình lượt xe</h2><p className="mt-0.5 text-xs text-slate-500">Cập nhật được đồng bộ với máy chủ</p></div><span className="rounded bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-500">{selected.status.toUpperCase()}</span></div>
                  <div className="mt-5 flex items-start overflow-x-auto pb-2">
                    {(["waiting", "assigned", "washing", "quality", "ready", "handed", "exited"] as VisitStatus[]).map((stage, index, stages) => {
                      const completed = stages.indexOf(selected.status) >= index;
                      return (
                        <div className="relative flex min-w-[75px] flex-1 flex-col items-center" key={stage}>
                          <div className={`z-10 flex h-7 w-7 items-center justify-center rounded-full border text-[10px] font-bold ${completed ? "border-blue-700 bg-blue-700 text-white" : "border-slate-200 bg-white text-slate-400"}`}>{completed && stage !== selected.status ? <Check className="h-3.5 w-3.5" /> : String(index + 1).padStart(2, "0")}</div>
                          {index < stages.length - 1 && <div className={`absolute left-[calc(50%+12px)] top-3.5 h-px w-[calc(100%-24px)] ${stages.indexOf(selected.status) > index ? "bg-blue-500" : "bg-slate-200"}`} />}
                          <span className={`mt-2 max-w-[74px] text-center text-[9px] leading-tight ${stage === selected.status ? "font-bold text-blue-800" : "text-slate-500"}`}>{statusLabels[stage]}</span>
                        </div>
                      );
                    })}
                  </div>
                  {selected.reworkCount > 0 && <div className="mt-2 flex items-center gap-1.5 text-xs text-amber-700"><RefreshCw className="h-3.5 w-3.5" />Đã làm lại {selected.reworkCount} lần · không tạo phí mới</div>}
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                    {selected.kiosk && !["handed", "exited"].includes(selected.status) && <Link href="/operations/w-station" className="inline-flex h-9 items-center rounded-md bg-[#176c70] px-3 text-sm font-semibold text-white">Lượt bán tại kiosk, xử lý ở Kiosk W-station</Link>}
                    {!selected.kiosk && stageAction && stageLabel && <Button disabled={busy || !selected.orderConfirmed} onClick={() => { if (stageAction === "exit") { setExitPlate(""); setExitKeys(false); setExitOpen(true); } else void applyAction(stageAction); }} className="h-9 gap-2 bg-slate-900 text-white hover:bg-slate-800" data-testid="button-advance-stage">{stageLabel}<ArrowRight className="h-3.5 w-3.5" /></Button>}
                    {!selected.kiosk && selected.status === "quality" && <Button disabled={busy} onClick={() => void applyAction("rework")} variant="outline" className="h-9 gap-2 border-amber-300 text-amber-800 hover:bg-amber-50" data-testid="button-rework"><RefreshCw className="h-3.5 w-3.5" />Yêu cầu làm lại</Button>}
                    
                    {selected.paid && <span className="inline-flex h-9 items-center gap-1.5 rounded-md bg-emerald-50 px-3 text-xs font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4" />Đã đủ điều kiện thanh toán</span>}
                    {showExitException && <Button disabled={busy} onClick={() => setOverrideOpen(true)} variant="outline" className="h-9 border-amber-300 text-amber-800" data-testid="button-open-exit-override">Ghi nhận xe rời trạm ngoại lệ</Button>}
                  </div>
                  {selected.orderConfirmed && !selected.paid && selected.status !== "exited" && (selected.paymentMethod === "cash" || (selected.paymentMethod === "qr" && !selected.kiosk)) && (
                    <OperationPaymentPanel
                      visitId={selected.id}
                      method={selected.paymentMethod}
                      amount={selected.totalAmount}
                      busy={busy || openShiftMutation.isPending}
                      needShift={needShift}
                      onCollect={() => void applyAction("mark_paid")}
                      onOpenShiftAndCollect={() => void openShiftAndCollect()}
                    />
                  )}
                </CardContent>
              </Card>
              <Card className="rounded-xl border-slate-200 shadow-sm">
                <CardContent className="p-4 sm:p-5">
                  <div className="flex items-center gap-2"><History className="h-4 w-4 text-slate-500" /><h2 className="font-semibold text-slate-900">Lịch sử lượt</h2></div>
                  <div className="mt-4 max-h-44 space-y-3 overflow-auto">
                    {selected.notes.length ? selected.notes.slice().reverse().map((note, index) => <div className="flex gap-2 text-[11px] leading-relaxed text-slate-600" key={`${note}-${index}`}><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />{note}</div>) : <p className="text-xs text-slate-400">Chưa có cập nhật.</p>}
                  </div>
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between text-xs"><span className="text-slate-500">Khách / người nhận</span><span className="font-medium text-slate-800">{selected.customer}</span></div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs"><span className="text-slate-500">Thanh toán</span><span className={`text-right font-medium ${selected.paid ? "text-emerald-700" : "text-amber-700"}`}>{paymentLabels[selected.paymentMethod]} · {paymentStatusLabel(selected)}</span></div>
                    {selected.customerPackageId !== null && <div className="mt-2 flex items-center justify-between gap-2 text-xs"><span className="text-slate-500">Gói đã gắn</span><span className="font-mono font-medium text-violet-700">#{selected.customerPackageId}</span></div>}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        ) : (
          <Card className="flex min-h-[400px] items-center justify-center rounded-xl border-dashed border-slate-300 bg-slate-50">
            <div className="p-6 text-center">
              <Droplets className="mx-auto mb-3 h-8 w-8 text-slate-400" />
              <p className="font-semibold text-slate-700">{visitsQuery.isLoading ? "Đang tải lượt xe…" : "Chưa có lượt xe tại cơ sở này"}</p>
              <p className="mt-1 text-xs text-slate-500">Bấm “Tiếp nhận xe” để bắt đầu một lượt rửa.</p>
            </div>
          </Card>
        )}
      </div>

      {arrivalOpen && (
        <Modal title="Tiếp nhận xe" subtitle="Nhập biển số xe vào trạm. Xe đã được camera đọc thì xác nhận ở mục Biển số camera đọc." onClose={() => setArrivalOpen(false)}>
          <div className="space-y-4">
            <Notice tone="blue"><Activity className="mt-0.5 h-4 w-4 shrink-0" /><span>Lượt mới sẽ được lưu trên máy chủ cho cơ sở đã chọn. Biển số có độ tin cậy thấp cần được nhân viên xác nhận.</span></Notice>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Biển số xe"><Input value={arrivalDraft.plate} onChange={(event) => setArrivalDraft((current) => ({ ...current, plate: event.target.value.toUpperCase() }))} placeholder="51A-123.45" className="font-mono uppercase" data-testid="input-arrival-plate" /></Field>
              
              <Field label="Làn vào"><select value={arrivalDraft.lane} onChange={(event) => setArrivalDraft((current) => ({ ...current, lane: event.target.value }))} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-lane">{laneOptions.map((lane) => <option key={lane} value={lane}>{lane}</option>)}{arrivalDraft.lane && !laneOptions.includes(arrivalDraft.lane) && <option value={arrivalDraft.lane}>{arrivalDraft.lane}</option>}</select></Field>
              <Field label="Loại xe"><select value={arrivalDraft.type} onChange={(event) => setArrivalDraft((current) => ({ ...current, type: event.target.value as VehicleType }))} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-type">{Object.entries(typeLabels).filter(([key]) => !siteVehicleTypes.length || siteVehicleTypes.includes(key as VehicleType)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
              {arrivalTypes.length > 1 && <Field label="Dòng xe"><select value={arrivalTypes.some((item) => item.code === arrivalCode) ? arrivalCode : ""} onChange={(event) => setArrivalCode(event.target.value)} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-exact-type"><option value="">Chưa xác định, dùng giá phổ biến</option>{arrivalTypes.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></Field>}
              <Field label="Hình thức rửa"><select value={arrivalDraft.mode} onChange={(event) => setArrivalDraft((current) => ({ ...current, mode: event.target.value as WashMode }))} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-mode">{Object.entries(modeLabels).filter(([key]) => !siteModes.length || siteModes.includes(key as WashMode)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
              <Field label="Loại khách"><select value={arrivalDraft.customerKind} onChange={(event) => {
                const customerKind = event.target.value as VisitDraft["customerKind"];
                setArrivalDraft((current) => ({
                  ...current,
                  customerKind,
                  customer: customerKind === "walkin" ? "Khách vãng lai" : "",
                  customerId: null,
                  customerPackageId: null,
                }));
                setCustomerSearch("");
              }} className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm" data-testid="select-arrival-customer-kind"><option value="walkin">Khách vãng lai</option><option value="customer">Khách hàng đã có hồ sơ</option></select></Field>
              {arrivalDraft.customerKind === "customer" && (
                <Field label="Tra cứu hồ sơ khách hàng">
                  <CustomerSearchInput
                    customerId={arrivalDraft.customerId}
                    customerName={arrivalDraft.customer}
                    search={customerSearch}
                    query={customerLookupQuery}
                    testId="input-arrival-customer"
                    onSearch={(value) => {
                      setCustomerSearch(value);
                      setArrivalDraft((current) => ({
                        ...current,
                        customer: value,
                        customerId: null,
                        customerPackageId: null,
                      }));
                    }}
                    onSelect={(customer) => {
                      setArrivalDraft((current) => ({
                        ...current,
                        customerId: customer.id,
                        customer: customer.name,
                        customerPackageId: null,
                      }));
                      setCustomerSearch(customer.name);
                    }}
                  />
                </Field>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <Button variant="outline" onClick={() => setArrivalOpen(false)} data-testid="button-cancel-arrival">Hủy</Button>
              <Button disabled={busy || !arrivalDraft.plate.trim() || (arrivalDraft.customerKind === "customer" && !arrivalDraft.customerId)} onClick={() => void createArrival()} className="gap-2 bg-blue-700 text-white hover:bg-blue-800" data-testid="button-create-arrival"><Plus className="h-4 w-4" />Thêm vào hàng chờ</Button>
            </div>
          </div>
        </Modal>
      )}
      {exitOpen && selected && (
        <Modal title="Trả xe cho khách" subtitle={`Đối chiếu biển số trước khi xe rời trạm · ${selected.plate}`} onClose={() => setExitOpen(false)}>
          <div className="space-y-4">
            <Field label="Biển số xe ra"><Input autoFocus value={exitPlate} placeholder={selected.plate} onChange={(event) => setExitPlate(event.target.value.toUpperCase())} data-testid="input-exit-plate" /></Field>
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={exitKeys} onChange={(event) => setExitKeys(event.target.checked)} data-testid="checkbox-keys-returned" />Đã trả chìa khóa / đồ cá nhân cho khách</label>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setExitOpen(false)}>Quay lại</Button>
              <Button variant="outline" onClick={() => { setExitOpen(false); setOverrideOpen(true); }} className="border-amber-300 text-amber-800">Trả xe ngoại lệ</Button>
              <Button disabled={busy || !exitPlate.trim() || !exitKeys} onClick={() => void applyAction("exit")} className="bg-slate-900 text-white hover:bg-slate-800" data-testid="button-confirm-exit">Xác nhận xe ra</Button>
            </div>
          </div>
        </Modal>
      )}
      {overrideOpen && selected && (
        <Modal title="Xác nhận ngoại lệ rời trạm" subtitle="Lý do sẽ được lưu vào lịch sử và đồng bộ cho người dùng khác." onClose={() => setOverrideOpen(false)}>
          <div className="space-y-4">
            <Notice tone="amber"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>Chỉ dùng khi xe cần rời trạm trước khi hoàn tất đơn, thanh toán hoặc bàn giao.</span></Notice>
            <Field label="Lý do ngoại lệ (bắt buộc)"><textarea value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} maxLength={300} className="min-h-20 w-full resize-y rounded-md border border-slate-200 p-3 text-sm outline-none focus:ring-2 focus:ring-amber-200" placeholder="Nhập lý do và người quản lý xác nhận" data-testid="input-exit-override-reason" /></Field>
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setOverrideOpen(false)} data-testid="button-cancel-override">Quay lại</Button><Button disabled={busy || !overrideReason.trim()} onClick={() => void applyAction("exit", overrideReason.trim())} className="bg-amber-800 text-white hover:bg-amber-900" data-testid="button-confirm-override">Xác nhận ngoại lệ</Button></div>
          </div>
        </Modal>
      )}
      {toast && <div role="status" className="fixed bottom-5 right-5 z-[100] flex max-w-sm items-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-xl" data-testid="status-toast"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />{toast}<button onClick={() => setToast("")} className="ml-2 text-slate-300 hover:text-white" aria-label="Đóng thông báo" data-testid="button-dismiss-toast"><X className="h-3.5 w-3.5" /></button></div>}
    </div>
  );
}

function paymentStatusLabel(visit: OperationVisit): string {
  if (!visit.orderConfirmed) return "Chưa có đơn";
  if (visit.paymentStatus === "package_covered") return visit.packageHeld ? "Gói đang giữ" : "Đã dùng gói";
  if (visit.paymentStatus === "corporate_credit") return "Công nợ được ghi nhận";
  return visit.paid ? "Đã thu" : "Chưa thu";
}

function Metric({ icon, label, value, detail, tone }: { icon: React.ReactNode; label: string; value: number; detail: string; tone: "blue" | "amber" | "teal" | "violet" }) {
  const toneClasses = {
    blue: "bg-blue-50 text-blue-700",
    amber: "bg-amber-50 text-amber-700",
    teal: "bg-teal-50 text-teal-700",
    violet: "bg-violet-50 text-violet-700",
  };
  return <Card className="rounded-xl border-slate-200 shadow-sm"><CardContent className="flex items-center justify-between gap-3 p-4"><div className="min-w-0"><p className="truncate text-xs font-medium text-slate-500">{label}</p><p className="mt-1 font-mono text-2xl font-bold tracking-tight text-slate-900">{String(value).padStart(2, "0")}</p><p className="mt-1 truncate text-[10px] text-slate-400">{detail}</p></div><div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${toneClasses[tone]}`}>{icon}</div></CardContent></Card>;
}

function StatusPill({ status }: { status: VisitStatus }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-1 text-[9px] font-semibold ${statusTone[status]}`} data-testid={`status-${status}`}>{statusLabels[status]}</span>;
}

function CustomerSearchInput({
  customerId,
  customerName,
  search,
  query,
  disabled,
  testId,
  onSearch,
  onSelect,
}: {
  customerId: number | null;
  customerName: string;
  search: string;
  query: CustomerLookupQuery;
  disabled?: boolean;
  testId: string;
  onSearch: (value: string) => void;
  onSelect: (customer: BranchCustomerListItem) => void;
}) {
  const normalizedSearch = search.trim();
  return (
    <div className="space-y-2">
      <Input
        value={search}
        disabled={disabled}
        onChange={(event) => onSearch(event.target.value)}
        className="h-9 min-w-0"
        placeholder="Tên, số điện thoại hoặc biển số"
        data-testid={testId}
      />
      {customerId && (
        <p className="text-[11px] text-emerald-700">
          Đã chọn hồ sơ #{customerId} · {customerName}
        </p>
      )}
      {query.isError && (
        <p role="alert" className="text-xs text-rose-700">
          Không tra cứu được hồ sơ khách hàng: {getErrorMessage(query.error)}
        </p>
      )}
      {query.isLoading && normalizedSearch.length >= 2 && (
        <p className="text-xs text-slate-500">Đang tra cứu khách hàng…</p>
      )}
      {normalizedSearch.length >= 2 &&
        !query.isLoading &&
        !query.isError &&
        !customerId &&
        (query.data?.length ?? 0) > 0 && (
          <div className="max-h-40 overflow-y-auto rounded-md border border-slate-200 bg-white p-1">
            {query.data!.map((customer) => (
              <button
                key={customer.id}
                type="button"
                onClick={() => onSelect(customer)}
                className="flex w-full items-center justify-between gap-3 rounded px-2.5 py-2 text-left hover:bg-blue-50"
                data-testid={`button-select-customer-${customer.id}`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-slate-800">{customer.name}</span>
                  <span className="block text-[10px] text-slate-500">{customer.phoneMasked} · {customer.visitsAtBranch} lượt tại trạm</span>
                </span>
                <span className="shrink-0 text-[10px] font-medium text-blue-700">
                  {customer.visitsAtBranch ? "Lịch sử tại trạm" : "Có gói áp dụng"}
                </span>
              </button>
            ))}
          </div>
        )}
      {normalizedSearch.length >= 2 &&
        !query.isLoading &&
        !query.isError &&
        !customerId &&
        !query.data?.length && (
          <p className="text-xs text-amber-700">
            Không tìm thấy khách có lịch sử tại trạm hoặc gói đủ điều kiện ở đây.
          </p>
        )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block min-w-0 space-y-1.5"><span className="block text-[11px] font-medium text-slate-500">{label}</span>{children}</label>;
}

function Notice({ tone, children }: { tone: "rose" | "amber" | "blue"; children: React.ReactNode }) {
  const styles = { rose: "border-rose-200 bg-rose-50 text-rose-800", amber: "border-amber-200 bg-amber-50 text-amber-900", blue: "border-blue-100 bg-blue-50/70 text-blue-900" };
  return <div className={`mb-4 flex gap-2 rounded-lg border p-3 text-xs leading-relaxed ${styles[tone]}`}>{children}</div>;
}

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-2xl sm:p-6">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div><h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">{subtitle}</p></div>
          <button onClick={onClose} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Đóng" data-testid="button-close-dialog"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
