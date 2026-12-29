import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, AlertCircle, ArrowRight, Banknote, Clock3, FileCheck2, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import {
  getGetBranchSettlementTermsQueryKey,
  getGetDailyOperationSettlementQueryKey,
  getListOperationTransactionsQueryKey,
  getListOperationRefundRequestsQueryKey,
  getListBranchesQueryKey,
  getListLocationsQueryKey,
  getListOperationVisitsQueryKey,
  useCloseDailyOperationSettlement,
  useCreateOperationRefundRequest,
  useGetBranchSettlementTerms,
  useGetDailyOperationSettlement,
  useListOperationTransactions,
  useListBranches,
  useListLocations,
  useListOperationVisits,
  useMarkDailyOperationSettlementPaid,
  useSetBranchSettlementTerms,
  type PortalAuthContext,
} from "@workspace/api-client-react";
import { Module, PageHeading, Panel, QueryState, StatusTag, isPartner, isSuperAdmin, textInputClass, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { AnprReviewPanel } from "@/components/portal/AnprReviewPanel";
import { PartnerCashSettingsPanel, PartnerRefundRequestsPanel } from "@/components/portal/OperationFinancePanels";
import OperationsWorkflow from "../operations-shared";

type QueueFilter = "all" | "waiting" | "active" | "completed";
type PartnerOperationsView = "operations" | "orders" | "finance";
const stageNames: Record<string, string> = {
  waiting: "Đang chờ",
  assigned: "Đã phân công",
  washing: "Đang rửa",
  quality: "Kiểm tra chất lượng",
  ready: "Chờ bàn giao",
  handed: "Đã bàn giao",
  exited: "Đã rời trạm",
};
const vehicleNames: Record<string, string> = { motorcycle: "Xe máy", car: "Ô tô", commercial: "Xe thương mại" };
const modeNames: Record<string, string> = { manual: "Thủ công", self: "Tự phục vụ", automatic: "Tự động" };
const paymentNames: Record<string, string> = { cash: "Tiền mặt", qr: "QR", wallet: "Ví khách hàng", package: "Gói khách hàng", corporate: "Công nợ doanh nghiệp" };
const money = (amount: number | null | undefined) => amount === null || amount === undefined ? "Chưa xác định" : `${new Intl.NumberFormat("vi-VN").format(amount)} ₫`;
const todayBusinessDate = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const mutationError = (error: unknown) => {
  const candidate = error as { data?: { error?: string }; message?: string };
  return candidate.data?.error || candidate.message || "Không thể hoàn tất thao tác.";
};

export function PartnerOperationsPage({ authContext, view = "operations" }: { authContext?: PortalAuthContext; view?: PartnerOperationsView }) {
  const [, setLocation] = useLocation();
  const { auth, query: authQuery } = usePortalAuth(authContext);
  const admin = isSuperAdmin(auth);
  const partner = isPartner(auth);
  const locationsQuery = useListLocations({ query: { queryKey: getListLocationsQueryKey(), enabled: partner } });
  const branchesQuery = useListBranches({ query: { queryKey: getListBranchesQueryKey(), enabled: admin } });
  const branches = useMemo(() => admin
    ? (branchesQuery.data ?? []).map((branch) => ({ id: branch.id, name: branch.name, address: branch.address }))
    : (locationsQuery.data ?? []).filter((location) => typeof location.legacyBranchId === "number").map((location) => ({
      id: location.legacyBranchId as number,
      name: location.locationName,
      address: location.address,
    })), [admin, branchesQuery.data, locationsQuery.data]);
  const [selectedBranch, setSelectedBranch] = useState<number | null>(null);
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [search, setSearch] = useState("");
  const [settlementDate, setSettlementDate] = useState(todayBusinessDate);
  const [platformFeePercent, setPlatformFeePercent] = useState("");
  const [partnerSharePercent, setPartnerSharePercent] = useState("");
  const [payoutReference, setPayoutReference] = useState("");
  const [financeNotice, setFinanceNotice] = useState("");
  const [financeError, setFinanceError] = useState("");
  const [refundTargetId, setRefundTargetId] = useState<number | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const branchId = branches.some((branch) => branch.id === selectedBranch) ? selectedBranch! : branches[0]?.id ?? 0;
  const selectedLocationId = locationsQuery.data?.find((location) => location.legacyBranchId === branchId)?.id;
  const queryClient = useQueryClient();
  const visitsQuery = useListOperationVisits(
    { branchId },
    { query: { queryKey: getListOperationVisitsQueryKey({ branchId }), enabled: branchId > 0 && (admin || partner) && view !== "finance", refetchInterval: 12000 } },
  );
  const visits = visitsQuery.data ?? [];
  const settlementParams = { branchId, date: settlementDate };
  const termsParams = { branchId };
  const transactionsParams = { branchId, date: settlementDate };
  const settlementQuery = useGetDailyOperationSettlement(settlementParams, {
    query: {
      queryKey: getGetDailyOperationSettlementQueryKey(settlementParams),
      enabled: branchId > 0 && (admin || partner),
      refetchInterval: 20000,
    },
  });
  const termsQuery = useGetBranchSettlementTerms(termsParams, {
    query: {
      queryKey: getGetBranchSettlementTermsQueryKey(termsParams),
      enabled: branchId > 0 && (admin || partner),
    },
  });
  const transactionsQuery = useListOperationTransactions(transactionsParams, {
    query: {
      queryKey: getListOperationTransactionsQueryKey(transactionsParams),
      enabled: branchId > 0 && (admin || partner),
      refetchInterval: 20000,
    },
  });
  const closeSettlement = useCloseDailyOperationSettlement();
  const saveTerms = useSetBranchSettlementTerms();
  const markPaid = useMarkDailyOperationSettlementPaid();
  const createRefundRequest = useCreateOperationRefundRequest();
  const branchLoading = (partner && locationsQuery.isLoading) || (admin && branchesQuery.isLoading);
  const branchError = (locationsQuery.isError && partner) || (branchesQuery.isError && admin);
  useEffect(() => {
    setPlatformFeePercent(termsQuery.data ? String(termsQuery.data.platformFeePercent) : "");
    setPartnerSharePercent(termsQuery.data ? String(termsQuery.data.partnerSharePercent) : "");
  }, [branchId, termsQuery.data]);
  const filtered = visits.filter((visit) => {
    const term = search.toLowerCase();
    const matches = `${visit.plate} ${visit.customer} ${visit.lane} ${visit.publicId}`.toLowerCase().includes(term);
    const statusGroup = filter === "waiting" ? visit.status === "waiting" : filter === "active" ? ["assigned", "washing", "quality", "ready"].includes(visit.status) : filter === "completed" ? ["handed", "exited"].includes(visit.status) : true;
    return matches && statusGroup;
  }).sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt));
  const activeCount = visits.filter((visit) => !["handed", "exited"].includes(visit.status)).length;
  const waitingCount = visits.filter((visit) => visit.status === "waiting").length;
  const completedCount = visits.filter((visit) => ["handed", "exited"].includes(visit.status)).length;
  const settlement = settlementQuery.data;
  const dailyTransactions = transactionsQuery.data ?? [];
  const refreshFinance = () => {
    void settlementQuery.refetch();
    void transactionsQuery.refetch();
    void termsQuery.refetch();
  };
  const submitTerms = () => {
    setFinanceError(""); setFinanceNotice("");
    saveTerms.mutate({ data: {
      branchId,
      platformFeePercent: Number(platformFeePercent),
      partnerSharePercent: Number(partnerSharePercent),
    } }, {
      onSuccess: () => { setFinanceNotice("Đã lưu tỷ lệ đối soát cho chi nhánh."); refreshFinance(); },
      onError: (error) => setFinanceError(mutationError(error)),
    });
  };
  const closeDay = () => {
    setFinanceError(""); setFinanceNotice("");
    closeSettlement.mutate({ data: { branchId, businessDate: settlementDate } }, {
      onSuccess: () => { setFinanceNotice("Đã chốt đối soát ngày này. Dữ liệu doanh thu và tỷ lệ chia đã được lưu."); refreshFinance(); },
      onError: (error) => setFinanceError(mutationError(error)),
    });
  };
  const submitPayout = () => {
    if (!settlement?.settlementId) return;
    setFinanceError(""); setFinanceNotice("");
    markPaid.mutate({ id: settlement.settlementId, data: { branchId, payoutReference: payoutReference.trim() } }, {
      onSuccess: () => { setFinanceNotice("Đã ghi nhận chi trả cho đối tác."); setPayoutReference(""); refreshFinance(); },
      onError: (error) => setFinanceError(mutationError(error)),
    });
  };
  const submitRefundRequest = async (transactionId: number, refundableAmount: number) => {
    const amount = Number(refundAmount);
    const reason = refundReason.trim();
    if (!Number.isFinite(amount) || amount <= 0 || amount > refundableAmount || reason.length < 3) {
      setFinanceError("Nhập số tiền không vượt số dư được hoàn và lý do từ 3 ký tự trở lên.");
      return;
    }
    setFinanceError("");
    setFinanceNotice("");
    try {
      await createRefundRequest.mutateAsync({
        id: transactionId,
        data: { branchId, amount, reason, idempotencyKey: crypto.randomUUID() },
      });
      setFinanceNotice("Đã gửi yêu cầu hoàn tiền cho Super Admin. Số tiền này được giữ chỗ trong lúc chờ quyết định.");
      setRefundTargetId(null);
      setRefundAmount("");
      setRefundReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListOperationTransactionsQueryKey(transactionsParams) }),
        queryClient.invalidateQueries({ queryKey: getListOperationRefundRequestsQueryKey({ branchId }) }),
      ]);
    } catch (error) {
      setFinanceError(mutationError(error));
    }
  };

  if (!admin && !partner) return <Module><PageHeading eyebrow="Vận hành tại cơ sở" title="Vận hành đối tác" description="Hàng đợi lượt xe trong phạm vi được cấp quyền." /><Panel className="p-8 text-center"><p className="text-sm font-semibold text-[#334b4d]">{authQuery.isLoading ? "Đang kiểm tra quyền truy cập…" : "Bạn không có quyền truy cập vận hành"}</p><p className="mt-1 text-xs text-[#7b8e8c]">Trang này yêu cầu vai trò Quản trị viên cấp cao hoặc Đối tác.</p></Panel></Module>;
  if ((view === "orders" || workflowOpen) && !branchLoading && !branchError && branches.length) {
    return (
      <OperationsWorkflow
        branchOptions={branches}
        initialBranchId={branchId}
        onBack={() => view === "orders" ? setLocation("/operations") : setWorkflowOpen(false)}
      />
    );
  }
  if (view === "orders" && !branchLoading) {
    return <Module>
      <PageHeading eyebrow="Vận hành trạm" title="Đơn rửa" description="Tiếp nhận xe và theo dõi quy trình rửa tại địa điểm được phân công." />
      <Panel className="p-6" data-testid="wash-orders-unavailable">
        {branchError
          ? <QueryState loading={false} error={partner ? locationsQuery.error : branchesQuery.error} onRetry={() => { void locationsQuery.refetch(); void branchesQuery.refetch(); }} />
          : <><p className="text-sm font-semibold text-[#334b4d]">{partner ? "Chưa liên kết chi nhánh vận hành" : "Chưa có chi nhánh"}</p><p className="mt-1 text-xs leading-5 text-[#7b8e8c]">{partner ? "Các địa điểm được phân công chưa tham chiếu ID chi nhánh vận hành. Chưa thể mở luồng tiếp nhận an toàn." : "Dịch vụ chi nhánh chưa trả về bản ghi nào."}</p></>}
      </Panel>
    </Module>;
  }

  return <Module>
    <PageHeading
      eyebrow={view === "finance" ? "Tài chính" : "Vận hành trạm"}
      title={view === "finance" ? "Giao dịch và đối soát" : "Hàng đợi tại quầy"}
      description={view === "finance"
        ? "Giao dịch nội bộ và đối soát ngày theo địa điểm thuộc phạm vi đối tác."
        : "Theo dõi hàng đợi xe, giao dịch, doanh thu và khoản chia trong phạm vi chi nhánh được cấp quyền."}
      action={view === "finance" ? undefined : <div className="flex flex-wrap items-center gap-2"><div className="inline-flex items-center gap-2 rounded-lg border border-[#cfdfdb] bg-[#f8fbf9] px-3 py-2 text-xs font-semibold text-[#59736f]"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#66b49c] opacity-40" /><span className="relative h-2 w-2 rounded-full bg-[#38917d]" /></span>Dữ liệu tự làm mới</div><button onClick={() => setWorkflowOpen(true)} disabled={!branchId} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#176c70] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#105b60] disabled:opacity-50" data-testid="button-open-wash-workflow">Mở luồng tiếp nhận xe<ArrowRight size={15} /></button></div>}
    />
    {(partner && locationsQuery.isLoading) || (admin && branchesQuery.isLoading) ? <Panel><QueryState loading onRetry={() => { void locationsQuery.refetch(); void branchesQuery.refetch(); }} /></Panel> : locationsQuery.isError && partner ? <Panel><QueryState loading={false} error={locationsQuery.error} onRetry={() => void locationsQuery.refetch()} /></Panel> : branchesQuery.isError && admin ? <Panel><QueryState loading={false} error={branchesQuery.error} onRetry={() => void branchesQuery.refetch()} /></Panel> : !branches.length ? (
      <Panel className="p-8 text-center"><div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#f0f5f2] text-[#78918a]"><AlertCircle className="h-5 w-5" /></div><p className="text-sm font-semibold text-[#334b4d]">{partner ? "Chưa liên kết chi nhánh cũ" : "Chưa có chi nhánh"}</p><p className="mx-auto mt-1 max-w-md text-xs leading-5 text-[#7b8e8c]">{partner ? "Các địa điểm được phân công hiện chưa tham chiếu ID chi nhánh vận hành. Chưa thể liên kết an toàn với hàng đợi cho đến khi có kết nối này." : "Dịch vụ chi nhánh chưa trả về bản ghi nào."}</p></Panel>
    ) : (
      <>
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-[#dce7e4] bg-[#fffefa] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#52817a]">Cơ sở hiện chọn</p><p className="mt-1 text-sm font-semibold text-[#2f484a]">{branches.find((branch) => branch.id === branchId)?.name}</p><p className="mt-1 text-xs text-[#81918e]">{branches.find((branch) => branch.id === branchId)?.address}</p></div>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#718481]"><SlidersHorizontal className="h-4 w-4" />Chi nhánh<select value={branchId} onChange={(event) => setSelectedBranch(Number(event.target.value))} className="h-10 min-w-[220px] rounded-lg border border-[#d5e1de] bg-white px-3 text-sm text-[#304849] outline-none focus:border-[#6daaa4]" data-testid="select-operations-branch">{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
        </div>
        {view !== "finance" && <>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <QueueMetric label="Lượt xe đang xử lý" value={activeCount} icon={<Activity className="h-4 w-4" />} />
            <QueueMetric label="Đang chờ tiếp nhận" value={waitingCount} icon={<Clock3 className="h-4 w-4" />} />
            <QueueMetric label="Lượt xe đã hoàn tất" value={completedCount} icon={<RefreshCw className="h-4 w-4" />} />
          </div>
          <Panel className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-[#e4ece9] px-4 py-4 lg:flex-row lg:items-center lg:justify-between lg:px-5"><div><h2 className="font-semibold text-[#2c4547]">Hàng đợi lượt xe</h2><p className="mt-1 text-xs text-[#82918f]">{filtered.length}/{visits.length} lượt xe tại chi nhánh đang chọn</p></div><div className="flex flex-col gap-2 sm:flex-row"><label className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#8ba09d]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className={`${textInputClass()} pl-9 sm:w-64`} placeholder="Biển số, khách hàng, làn" aria-label="Tìm lượt xe" data-testid="input-search-visits" /></label><div className="flex gap-1 rounded-lg bg-[#f0f5f3] p-1">{([["all", "Tất cả"], ["waiting", "Đang chờ"], ["active", "Đang xử lý"], ["completed", "Hoàn tất"]] as const).map(([key, label]) => <button key={key} onClick={() => setFilter(key)} className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${filter === key ? "bg-white text-[#325452] shadow-sm" : "text-[#82918e] hover:text-[#405c59]"}`} data-testid={`button-filter-${key}`}>{label}</button>)}</div></div></div>
            {visitsQuery.isLoading ? <QueryState loading onRetry={() => void visitsQuery.refetch()} /> : visitsQuery.isError ? <QueryState loading={false} error={visitsQuery.error} onRetry={() => void visitsQuery.refetch()} /> : filtered.length ? <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left"><thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]"><th className="px-5 py-3 font-bold">Xe / khách hàng</th><th className="px-5 py-3 font-bold">Thời điểm đến</th><th className="px-5 py-3 font-bold">Làn / hình thức</th><th className="px-5 py-3 font-bold">Dịch vụ</th><th className="px-5 py-3 font-bold">Thanh toán</th><th className="px-5 py-3 font-bold">Tiến trình</th></tr></thead><tbody className="divide-y divide-[#edf1ef]">{filtered.map((visit) => <tr key={visit.id} data-testid={`visit-row-${visit.id}`}><td className="px-5 py-4"><p className="font-mono text-sm font-bold tracking-wide text-[#2d4546]">{visit.plate}</p><p className="mt-1 text-xs text-[#82918f]">{visit.customer || "Khách vãng lai"} · {vehicleNames[visit.type] ?? visit.type}</p></td><td className="px-5 py-4 text-xs text-[#718481]">{new Date(visit.arrivedAt).toLocaleString("vi-VN")}</td><td className="px-5 py-4"><p className="text-xs font-semibold text-[#506a68]">{visit.lane}</p><p className="mt-1 text-[10px] uppercase text-[#8a9b98]">{modeNames[visit.mode] ?? visit.mode}</p></td><td className="max-w-[220px] px-5 py-4 text-xs text-[#718481]">{visit.services.length ? visit.services.map((service) => service.name).join(", ") : "Chưa xác nhận"}</td><td className="px-5 py-4"><p className="text-xs text-[#506a68]">{paymentNames[visit.paymentMethod] ?? visit.paymentMethod}</p><p className="mt-1"><StatusTag value={visit.paymentStatus} /></p></td><td className="px-5 py-4"><StatusTag value={stageNames[visit.status] ?? visit.status} /></td></tr>)}</tbody></table></div> : <QueryState loading={false} onRetry={() => void visitsQuery.refetch()} empty emptyTitle={search || filter !== "all" ? "Không có lượt xe phù hợp với bộ lọc" : "Chưa có lượt xe trong hàng đợi"} />}
          </Panel>
          <AnprReviewPanel branchId={branchId} admin={admin} />
        </>}
        <section className="mt-8" data-testid="partner-finance-section">
          {view === "finance" && partner && <div className="mb-4 rounded-lg border border-[#ead7a8] bg-[#fff8e9] px-4 py-3 text-xs leading-5 text-[#806826]" role="note">Số liệu ở đây là giao dịch và đối soát theo ngày của từng trạm. Chưa có đối soát theo kỳ gộp toàn bộ trạm của đối tác.</div>}
          {view === "finance" && partner && <>
            <PartnerCashSettingsPanel locationId={selectedLocationId} />
            <PartnerRefundRequestsPanel branchId={branchId} />
          </>}
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#4b8179]">Tài chính chi nhánh</p><h2 className="mt-1 text-xl font-semibold tracking-tight text-[#294346]">Giao dịch & đối soát</h2><p className="mt-1 text-xs text-[#7d8f8c]">Chỉ ghi nhận sổ nội bộ; không gọi cổng thanh toán hay chuyển tiền ngân hàng.</p></div>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#718481]">Ngày kinh doanh<input type="date" value={settlementDate} onChange={(event) => setSettlementDate(event.target.value)} className={`${textInputClass()} w-auto`} /></label>
          </div>
          {financeNotice && <div className="mb-3 rounded-lg border border-[#c5e4d6] bg-[#f0f8f3] px-3.5 py-3 text-sm text-[#276e50]" role="status">{financeNotice}</div>}
          {financeError && <div className="mb-3 rounded-lg border border-[#efd0c9] bg-[#fff4f0] px-3.5 py-3 text-sm text-[#934d40]" role="alert">{financeError}</div>}
          {settlementQuery.isError ? <Panel><QueryState loading={false} error={settlementQuery.error} onRetry={() => void settlementQuery.refetch()} /></Panel> : (
            <>
              <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <FinanceMetric label="Tổng tiền đã thu" value={money(settlement?.grossCollected)} icon={<Banknote className="h-4 w-4" />} />
                <FinanceMetric label="Hoàn tiền" value={money(settlement?.refunds)} icon={<RefreshCw className="h-4 w-4" />} />
                <FinanceMetric label="Doanh thu ròng" value={money(settlement?.netCollected)} icon={<Activity className="h-4 w-4" />} />
                <FinanceMetric label="Phí nền tảng" value={money(settlement?.platformFee)} detail={settlement?.terms ? `${settlement.terms.platformFeePercent}%` : "Chưa có tỷ lệ"} icon={<FileCheck2 className="h-4 w-4" />} />
                <FinanceMetric label="Phần đối tác / phải trả" value={money(settlement?.payoutDue)} detail={settlement?.terms ? `${settlement.terms.partnerSharePercent}%` : "Chưa có tỷ lệ"} icon={<Banknote className="h-4 w-4" />} />
              </div>
              <Panel className="mb-5 overflow-hidden">
                <div className="flex flex-col gap-4 border-b border-[#e4ece9] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div><div className="flex items-center gap-2"><h3 className="font-semibold text-[#2c4547]">Bản đối soát ngày {settlementDate}</h3>{settlement && <StatusTag value={settlement.status} />}</div><p className="mt-1 text-xs text-[#82918f]">Công nợ doanh nghiệp: {money(settlement?.receivables)} · Điều chỉnh: {money(settlement?.adjustments)}</p></div>
                  {admin && <button onClick={closeDay} disabled={closeSettlement.isPending || !settlement || !["open"].includes(settlement.status)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#176c70] px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><FileCheck2 size={15} />{closeSettlement.isPending ? "Đang chốt…" : "Chốt đối soát ngày"}</button>}
                </div>
                {admin && settlement?.status === "open" && settlementDate >= todayBusinessDate() && <p className="px-5 py-4 text-sm text-[#8b6d2e]">Ngày này chưa kết thúc. Trạm có kiosk vẫn nhận tiền đến hết ngày nên chỉ chốt được sau 0 giờ.</p>}
                {!settlementQuery.isLoading && settlement?.status === "terms_missing" && <p className="px-5 py-4 text-sm text-[#8b6d2e]">Chưa cấu hình tỷ lệ chia doanh thu. Super Admin cần lưu điều khoản trước khi chốt đối soát.</p>}
                {settlement?.status === "closed" && admin && <div className="flex flex-col gap-2 border-b border-[#e4ece9] bg-[#f8fbf9] px-4 py-4 sm:flex-row sm:items-end sm:px-5"><label className="block flex-1 space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Mã tham chiếu chi trả</span><input value={payoutReference} onChange={(event) => setPayoutReference(event.target.value)} className={textInputClass()} placeholder="Mã lệnh hoặc chứng từ nội bộ" maxLength={120} /></label><button onClick={submitPayout} disabled={markPaid.isPending || payoutReference.trim().length < 2} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#cbdad7] bg-white px-4 text-sm font-semibold text-[#31575a] disabled:opacity-50"><Banknote size={15} />{markPaid.isPending ? "Đang lưu…" : "Đánh dấu đã chi trả"}</button></div>}
                {settlement?.status === "paid" && <p className="px-5 py-3 text-xs text-[#55736e]">Đã ghi nhận chi trả{settlement.payoutReference ? ` · ${settlement.payoutReference}` : ""}.</p>}
                {admin && <div className="grid gap-3 border-b border-[#e4ece9] bg-[#f8fbf9] px-4 py-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:px-5"><label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Phí nền tảng (%)</span><input type="number" min="0" max="100" step="0.01" value={platformFeePercent} onChange={(event) => setPlatformFeePercent(event.target.value)} className={textInputClass()} placeholder="Chưa cấu hình" /></label><label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">Tỷ lệ đối tác (%)</span><input type="number" min="0" max="100" step="0.01" value={partnerSharePercent} onChange={(event) => setPartnerSharePercent(event.target.value)} className={textInputClass()} placeholder="Chưa cấu hình" /></label><button onClick={submitTerms} disabled={saveTerms.isPending || platformFeePercent === "" || partnerSharePercent === ""} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#cbdad7] bg-white px-4 text-sm font-semibold text-[#31575a] disabled:opacity-50">{saveTerms.isPending ? "Đang lưu…" : "Lưu tỷ lệ"}</button></div>}
              </Panel>
              <Panel className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#e4ece9] px-4 py-4 sm:px-5"><div><h3 className="font-semibold text-[#2c4547]">Sổ giao dịch chi nhánh</h3><p className="mt-1 text-xs text-[#82918f]">Tối đa 200 giao dịch trong ngày đã chọn</p></div><button onClick={refreshFinance} className="rounded-lg border border-[#d5e1de] bg-white p-2 text-[#66817c]" aria-label="Làm mới giao dịch"><RefreshCw size={15} /></button></div>
                 {transactionsQuery.isLoading ? (
                   <QueryState loading onRetry={() => void transactionsQuery.refetch()} />
                 ) : transactionsQuery.isError ? (
                   <QueryState loading={false} error={transactionsQuery.error} onRetry={() => void transactionsQuery.refetch()} />
                 ) : dailyTransactions.length === 0 ? (
                   <QueryState loading={false} onRetry={() => void transactionsQuery.refetch()} empty emptyTitle="Chưa có giao dịch trong ngày" />
                 ) : (
                   <div className="overflow-x-auto">
                     <table className="w-full min-w-[940px] text-left">
                       <thead><tr className="bg-[#f2f7f5] text-[10px] uppercase tracking-[.14em] text-[#718481]">
                         <th className="px-5 py-3 font-bold">Mã / thời gian</th>
                         <th className="px-5 py-3 font-bold">Loại giao dịch</th>
                         <th className="px-5 py-3 font-bold">Phương thức</th>
                         <th className="px-5 py-3 text-right font-bold">Số tiền</th>
                         <th className="px-5 py-3 font-bold">Trạng thái</th>
                         {partner && view === "finance" && <th className="px-5 py-3 font-bold">Thao tác</th>}
                       </tr></thead>
                       <tbody className="divide-y divide-[#edf1ef]">
                         {dailyTransactions.map((transaction) => {
                           const refundableAmount = transaction.refundableAmount ?? 0;
                           const pendingRefundAmount = transaction.pendingRefundAmount ?? 0;
                           return <Fragment key={transaction.id}>
                             <tr data-testid={`finance-transaction-${transaction.id}`}>
                               <td className="px-5 py-3">
                                 <p className="font-mono text-xs font-semibold text-[#355153]">{transaction.publicId}</p>
                                 <p className="mt-1 text-[10px] text-[#879693]">{new Date(transaction.createdAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</p>
                               </td>
                               <td className="px-5 py-3 text-xs text-[#5b706d]">
                                 {transaction.transactionType === "payment" ? "Thu tiền"
                                   : transaction.transactionType === "refund" ? `Hoàn tiền${transaction.reason ? ` · ${transaction.reason}` : ""}`
                                     : transaction.transactionType === "refund_request" ? `Yêu cầu hoàn tiền${transaction.reason ? ` · ${transaction.reason}` : ""}`
                                       : transaction.transactionType === "benefit_redemption" ? "Sử dụng gói"
                                         : transaction.transactionType === "corporate_credit" ? "Công nợ doanh nghiệp" : "Điều chỉnh"}
                               </td>
                               <td className="px-5 py-3 text-xs text-[#5b706d]">{paymentNames[transaction.paymentMethod] ?? transaction.paymentMethod}</td>
                               <td className={`px-5 py-3 text-right text-xs font-semibold tabular-nums ${transaction.amount < 0 ? "text-[#a45245]" : "text-[#315b50]"}`}>
                                 {money(transaction.amount)}
                                 {transaction.transactionType === "payment" && pendingRefundAmount > 0 && <p className="mt-1 text-[10px] font-normal text-[#957233]">Đang giữ chỗ {money(pendingRefundAmount)}</p>}
                               </td>
                               <td className="px-5 py-3"><StatusTag value={transaction.status} /></td>
                               {partner && view === "finance" && <td className="px-5 py-3">
                                 {transaction.transactionType === "payment" && refundableAmount > 0
                                   ? <button type="button" onClick={() => { setRefundTargetId(transaction.id); setRefundAmount(String(refundableAmount)); setRefundReason(""); setFinanceError(""); }} className="rounded-lg border border-[#d5e1de] bg-white px-3 py-2 text-[11px] font-semibold text-[#31575a] hover:bg-[#f6faf8]" data-testid={`button-request-refund-${transaction.id}`}>Đề nghị hoàn</button>
                                   : transaction.transactionType === "payment" && pendingRefundAmount > 0
                                     ? <span className="text-[10px] text-[#957233]">Đang chờ quyết định</span>
                                     : <span className="text-[10px] text-[#9aa8a5]">—</span>}
                               </td>}
                             </tr>
                             {refundTargetId === transaction.id && <tr>
                               <td colSpan={partner && view === "finance" ? 6 : 5} className="bg-[#f7faf8] px-5 py-4">
                                 <form onSubmit={(event) => { event.preventDefault(); void submitRefundRequest(transaction.id, refundableAmount); }} className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)_auto_auto] sm:items-end" data-testid={`form-refund-request-${transaction.id}`}>
                                   <label className="text-[11px] font-semibold text-[#718481]">Số tiền đề nghị
                                     <input type="number" min="0.01" max={refundableAmount} step="0.01" value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} className={`${textInputClass()} mt-1`} required />
                                   </label>
                                   <label className="text-[11px] font-semibold text-[#718481]">Lý do hoàn tiền
                                     <input value={refundReason} onChange={(event) => setRefundReason(event.target.value)} maxLength={300} minLength={3} className={`${textInputClass()} mt-1`} placeholder="Nhập lý do từ 3 ký tự" required />
                                   </label>
                                   <button type="submit" disabled={createRefundRequest.isPending} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#176c70] px-3 text-xs font-semibold text-white disabled:opacity-50">{createRefundRequest.isPending ? "Đang gửi…" : "Gửi yêu cầu"}</button>
                                   <button type="button" onClick={() => setRefundTargetId(null)} className="inline-flex h-10 items-center justify-center rounded-lg border border-[#d5e1de] bg-white px-3 text-xs font-semibold text-[#66817c]">Hủy</button>
                                 </form>
                               </td>
                             </tr>}
                           </Fragment>;
                         })}
                       </tbody>
                     </table>
                   </div>
                 )}
              </Panel>
            </>
          )}
        </section>
      </>
    )}
  </Module>;
}

function QueueMetric({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return <Panel className="flex items-center justify-between p-4"><div><p className="text-xs font-medium text-[#7b8b88]">{label}</p><p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#284244]">{value}</p></div><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#e8f2ef] text-[#45847b]">{icon}</span></Panel>;
}

function FinanceMetric({ label, value, detail, icon }: { label: string; value: string; detail?: string; icon: ReactNode }) {
  return <Panel className="flex items-center justify-between gap-3 p-4"><div className="min-w-0"><p className="text-xs font-medium text-[#7b8b88]">{label}</p><p className="mt-2 truncate font-mono text-lg font-semibold tracking-tight text-[#284244]">{value}</p>{detail && <p className="mt-1 text-[10px] text-[#82918f]">{detail}</p>}</div><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e8f2ef] text-[#45847b]">{icon}</span></Panel>;
}

export default PartnerOperationsPage;
