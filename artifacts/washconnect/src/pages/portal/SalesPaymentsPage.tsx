import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetSalesOrderQueryKey,
  getListBranchesQueryKey,
  getListCustomersQueryKey,
  getListOperationServicesQueryKey,
  getListServicePackagesQueryKey,
  getListSalesOrdersQueryKey,
  getListPaymentLedgerQueryKey,
  getListPaymentLedgerExportsQueryKey,
  getListSalesReceiptsQueryKey,
  getListSalesRefundsQueryKey,
  customFetch,
  useListSalesOrders,
  useListSalesReceipts,
  useListSalesRefunds,
  useCreateSalesOrder,
  useGetSalesOrder,
  useCreateOrderPayment,
  useRequestPaymentAttachmentUploadUrl,
  useVerifyOrderPayment,
  useRejectOrderPayment,
  useCreateRefundRequest,
  useApproveRefundRequest,
  useRejectRefundRequest,
  useProcessRefundRequest,
  useListServicePackages,
  useListOperationServices,
  useListCustomers,
  useListBranches,
  useListPaymentLedger,
  useListPaymentLedgerExports,
  type ListPaymentLedgerParams,
  type ListSalesReceiptsParams,
  type ListSalesRefundsParams,
  type PaymentLedgerRow,
  type PaymentLedgerExportActivity,
  type SalesReceiptReviewRow,
  type SalesRefundReviewRow,
  type SalesOrderInput,
  type SalesOrder,
  type SalesOrderSummary,
  type PaymentReceiptInput,
} from "@workspace/api-client-react";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  Banknote,
  CarFront,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Download,
  FileText,
  Filter,
  History,
  LoaderCircle,
  Plus,
  Paperclip,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";

type SalesView = "orders" | "receipts" | "refunds" | "ledger";
type ReceiptMethod = PaymentReceiptInput["paymentMethod"];
const receiptProofTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
type ReceiptProofType = (typeof receiptProofTypes)[number];
const maxReceiptFileBytes = 10 * 1024 * 1024;

function isReceiptProofType(value: string): value is ReceiptProofType {
  return receiptProofTypes.some((contentType) => contentType === value);
}

const inputClass =
  "w-full rounded-lg border border-[#d7e3df] bg-[#fbfdfc] px-3 py-2.5 text-sm text-[#294246] outline-none transition placeholder:text-[#9aa9a6] focus:border-[#5b9c91] focus:ring-2 focus:ring-[#5b9c91]/15 disabled:cursor-not-allowed disabled:bg-[#f1f5f3]";
const labelClass = "mb-1.5 block text-[11px] font-bold uppercase tracking-[.08em] text-[#71827f]";
const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58a695]/40 disabled:cursor-not-allowed disabled:opacity-55";

function money(value: number, currency = "VND") {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

function dateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function errText(error: unknown) {
  void error;
  return "Đã xảy ra lỗi khi trao đổi với hệ thống. Vui lòng thử lại.";
}

function makeKey() {
  return globalThis.crypto?.randomUUID?.() ?? `wc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const statusLabel: Record<string, string> = {
  recorded: "Đã ghi sổ",
  pending_payment: "Chờ thanh toán",
  partially_paid: "Đã thanh toán một phần",
  paid: "Đã thanh toán",
  fulfilled: "Đã hoàn tất",
  cancelled: "Đã hủy",
  refund_pending: "Chờ hoàn tiền",
  partially_refunded: "Hoàn một phần",
  refunded: "Đã hoàn tiền",
  pending_verification: "Chờ xác minh",
  verified: "Đã xác minh",
  rejected: "Bị từ chối",
  requested: "Đã yêu cầu",
  approved: "Đã duyệt",
  processed: "Đã xử lý",
};

const methodLabels: Record<string, string> = {
  cash: "Tiền mặt",
  qr: "Chuyển khoản qua mã QR",
  bank_transfer: "Chuyển khoản ngân hàng",
};
const channelLabels: Record<string, string> = {
  admin: "Quản trị viên",
  partner: "Đối tác",
  customer: "Khách hàng",
  voucher: "Phiếu ưu đãi",
};
const ledgerActionLabels: Record<string, string> = {
  order_created: "Đã tạo đơn hàng",
  receipt_recorded: "Đã ghi nhận biên nhận",
  receipt_created: "Đã ghi nhận biên nhận",
  payment_receipt_created: "Đã ghi nhận biên nhận",
  payment_verified: "Đã xác minh thanh toán",
  receipt_verified: "Đã xác minh biên nhận",
  receipt_rejected: "Đã từ chối biên nhận",
  refund_requested: "Đã yêu cầu hoàn tiền",
  refund_approved: "Đã duyệt hoàn tiền",
  refund_rejected: "Đã từ chối hoàn tiền",
  refund_processed: "Đã xử lý hoàn tiền",
};

function StatusPill({ value }: { value: string }) {
  const palette =
    value === "paid" || value === "fulfilled" || value === "verified" || value === "processed"
      ? "bg-[#e5f3eb] text-[#317657]"
      : value === "pending_verification" || value === "requested" || value === "approved" || value === "refund_pending"
        ? "bg-[#fff3df] text-[#936628]"
        : value === "rejected" || value === "cancelled" || value === "refunded"
          ? "bg-[#fbe9e5] text-[#a34f42]"
          : "bg-[#eaf1f0] text-[#54716d]";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${palette}`} data-testid={`status-pill-${value}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {statusLabel[value] ?? "Trạng thái khác"}
    </span>
  );
}

function SkeletonRows() {
  return (
    <div className="space-y-3 p-4" aria-label="Đang tải đơn hàng" data-testid="loading-orders">
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="grid grid-cols-[1.2fr_1fr_.8fr_.7fr] gap-4">
          {[0, 1, 2, 3].map((cell) => <div key={cell} className="h-10 animate-pulse rounded-lg bg-[#edf3f0]" />)}
        </div>
      ))}
    </div>
  );
}

type Notice = { kind: "success" | "error"; message: string } | null;

export default function SalesPaymentsPage({ view }: { view: SalesView }) {
  const cache = useQueryClient();
  const [statusFilter, setStatusFilter] = useState(() => new URLSearchParams(window.location.search).get("status") ?? "");
  const [searchText, setSearchText] = useState(() => new URLSearchParams(window.location.search).get("search") ?? "");
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const orderId = Number(new URLSearchParams(window.location.search).get("orderId"));
    return Number.isSafeInteger(orderId) && orderId > 0 ? orderId : null;
  });
  const [focusedRecord, setFocusedRecord] = useState<{ kind: "receipts" | "refunds"; id: number } | null>(() => {
    if (view !== "receipts" && view !== "refunds") return null;
    const params = new URLSearchParams(window.location.search);
    const recordId = Number(params.get(view === "receipts" ? "receiptId" : "refundId"));
    return Number.isSafeInteger(recordId) && recordId > 0 ? { kind: view, id: recordId } : null;
  });
  const [showCreate, setShowCreate] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [createError, setCreateError] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [paymentFileError, setPaymentFileError] = useState("");
  const [refundError, setRefundError] = useState("");
  const [createDraft, setCreateDraft] = useState({
    orderType: "package" as SalesOrderInput["orderType"],
    customerId: "",
    branchId: "",
    packageId: "",
    serviceCode: "",
    quantity: "1",
    discountAmount: "0",
    discountReason: "",
  });
  const [paymentDraft, setPaymentDraft] = useState({
    amount: "",
    paymentMethod: "bank_transfer" as ReceiptMethod,
    reference: "",
  });
  const [paymentFiles, setPaymentFiles] = useState<File[]>([]);
  const [uploadingPaymentFiles, setUploadingPaymentFiles] = useState(false);
  const [refundDraft, setRefundDraft] = useState({ amount: "", reason: "" });
  const [rejectionReason, setRejectionReason] = useState("");
  const [verificationNote, setVerificationNote] = useState("");
  const [refundDecisionNote, setRefundDecisionNote] = useState("");
  const [refundRejection, setRefundRejection] = useState("");
  const [manualRefundRef, setManualRefundRef] = useState("");

  const orderParams = useMemo(
    () => view === "orders" && statusFilter ? { status: statusFilter } : undefined,
    [statusFilter, view],
  );
  const ordersQuery = useListSalesOrders(orderParams, {
    query: { queryKey: getListSalesOrdersQueryKey(orderParams), enabled: view === "orders" },
  });
  const packagesQuery = useListServicePackages(undefined, {
    query: {
      queryKey: getListServicePackagesQueryKey(undefined),
      enabled: view === "orders" && showCreate && createDraft.orderType === "package",
    },
  });
  const serviceParams = useMemo(
    () => createDraft.branchId && createDraft.orderType === "service"
      ? { branchId: Number(createDraft.branchId) }
      : undefined,
    [createDraft.branchId, createDraft.orderType],
  );
  const servicesQuery = useListOperationServices(serviceParams, {
    query: {
      queryKey: getListOperationServicesQueryKey(serviceParams),
      enabled: view === "orders" && showCreate && createDraft.orderType === "service",
    },
  });
  const customersQuery = useListCustomers(undefined, {
    query: { queryKey: getListCustomersQueryKey(undefined), enabled: view === "orders" && showCreate },
  });
  const branchesQuery = useListBranches({
    query: { queryKey: getListBranchesQueryKey(), enabled: view === "orders" && showCreate },
  });
  const detailQuery = useGetSalesOrder(selectedId ?? 0, {
    query: { queryKey: getGetSalesOrderQueryKey(selectedId ?? 0), enabled: selectedId !== null },
  });
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setStatusFilter(params.get("status") ?? "");
    setSearchText(params.get("search") ?? "");
    const orderId = Number(params.get("orderId"));
    setSelectedId(Number.isSafeInteger(orderId) && orderId > 0 ? orderId : null);
    const recordParam = view === "receipts" ? "receiptId" : view === "refunds" ? "refundId" : null;
    const recordId = recordParam ? Number(params.get(recordParam)) : NaN;
    setFocusedRecord(
      recordParam && Number.isSafeInteger(recordId) && recordId > 0
        ? { kind: view as "receipts" | "refunds", id: recordId }
        : null,
    );
  }, [view]);
  useEffect(() => {
    setPaymentFiles([]);
    setPaymentFileError("");
    setPaymentError("");
  }, [selectedId]);

  const createOrder = useCreateSalesOrder();
  const createPayment = useCreateOrderPayment();
  const requestPaymentAttachmentUploadUrl = useRequestPaymentAttachmentUploadUrl();
  const verifyPayment = useVerifyOrderPayment();
  const rejectPayment = useRejectOrderPayment();
  const createRefund = useCreateRefundRequest();
  const approveRefund = useApproveRefundRequest();
  const rejectRefund = useRejectRefundRequest();
  const processRefund = useProcessRefundRequest();

  const orderList = ordersQuery.data ?? [];
  const filteredOrders = useMemo(() => {
    const search = searchText.trim().toLocaleLowerCase();
    if (!search) return orderList;
    return orderList.filter((order) =>
      [order.publicId, order.customerName, order.branchName ?? "", order.packageName ?? "", order.status]
        .some((value) => value.toLocaleLowerCase().includes(search)),
    );
  }, [orderList, searchText]);

  const detail = detailQuery.data;
  const isMutating =
    createOrder.isPending || createPayment.isPending || requestPaymentAttachmentUploadUrl.isPending ||
    uploadingPaymentFiles || verifyPayment.isPending || rejectPayment.isPending ||
    createRefund.isPending || approveRefund.isPending || rejectRefund.isPending || processRefund.isPending;

  const invalidateSales = async (orderId?: number) => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: getListSalesOrdersQueryKey() }),
      cache.invalidateQueries({ queryKey: getListSalesReceiptsQueryKey() }),
      cache.invalidateQueries({ queryKey: getListSalesRefundsQueryKey() }),
    ]);
    if (orderId) await cache.invalidateQueries({ queryKey: getGetSalesOrderQueryKey(orderId) });
  };

  const submitOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCreateError("");
    if (!createDraft.customerId) return setCreateError("Chọn khách hàng để tiếp tục.");
    if (createDraft.orderType === "package" && !createDraft.packageId) return setCreateError("Chọn gói dịch vụ.");
    if (createDraft.orderType === "service" && !createDraft.serviceCode) return setCreateError("Chọn dịch vụ.");
    const payload: SalesOrderInput = {
      orderType: createDraft.orderType,
      customerId: Number(createDraft.customerId),
      branchId: createDraft.branchId ? Number(createDraft.branchId) : null,
      packageId: createDraft.orderType === "package" ? Number(createDraft.packageId) : null,
      serviceLines: createDraft.orderType === "service"
        ? [{ serviceCode: createDraft.serviceCode, quantity: Math.max(1, Number(createDraft.quantity) || 1) }]
        : [],
      discountAmount: Math.max(0, Number(createDraft.discountAmount) || 0),
      discountReason: createDraft.discountReason.trim(),
      channel: "admin",
      idempotencyKey: makeKey(),
    };
    try {
      const created = await createOrder.mutateAsync({ data: payload });
      await invalidateSales(created.id);
      setSelectedId(created.id);
      setCreateDraft({
        orderType: "package", customerId: "", branchId: "", packageId: "", serviceCode: "",
        quantity: "1", discountAmount: "0", discountReason: "",
      });
      setShowCreate(false);
      setNotice({ kind: "success", message: `Đã tạo đơn ${created.publicId}.` });
    } catch (error) {
      setCreateError(errText(error));
    }
  };

  const submitPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detail) return;
    if (paymentFileError) {
      setPaymentError(paymentFileError);
      return;
    }
    setPaymentError("");
    try {
      setUploadingPaymentFiles(paymentFiles.length > 0);
      const attachments = await Promise.all(paymentFiles.map(async (file) => {
        if (!isReceiptProofType(file.type) || file.size < 1 || file.size > maxReceiptFileBytes) {
          throw new Error("Chọn ảnh JPG, PNG, WebP hoặc PDF có dung lượng tối đa 10 MB.");
        }
        const { uploadURL, objectPath } = await requestPaymentAttachmentUploadUrl.mutateAsync({
          data: { name: file.name.slice(0, 200), size: file.size, contentType: file.type },
        });
        const uploadResponse = await fetch(uploadURL, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!uploadResponse.ok) throw new Error(`Không tải được tệp “${file.name}”. Hãy thử lại.`);
        return { objectPath, name: file.name.slice(0, 200) };
      }));
      await createPayment.mutateAsync({
        id: detail.id,
        data: {
          amount: Number(paymentDraft.amount),
          paymentMethod: paymentDraft.paymentMethod,
          reference: paymentDraft.reference.trim(),
          idempotencyKey: makeKey(),
          attachments,
        },
      });
      await invalidateSales(detail.id);
      setPaymentDraft({ amount: "", paymentMethod: "bank_transfer", reference: "" });
      setPaymentFiles([]);
      setNotice({ kind: "success", message: "Đã ghi nhận biên nhận. Trạng thái đang chờ xác minh." });
    } catch (error) {
      setPaymentError(errText(error));
    } finally {
      setUploadingPaymentFiles(false);
    }
  };

  const submitRefund = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detail) return;
    setRefundError("");
    try {
      await createRefund.mutateAsync({
        id: detail.id,
        data: { amount: Number(refundDraft.amount), reason: refundDraft.reason.trim(), idempotencyKey: makeKey() },
      });
      await invalidateSales(detail.id);
      setRefundDraft({ amount: "", reason: "" });
      setNotice({ kind: "success", message: "Đã tạo yêu cầu hoàn tiền để xét duyệt." });
    } catch (error) {
      setRefundError(errText(error));
    }
  };

  const runAction = async (action: () => Promise<unknown>, orderId: number, success: string) => {
    setNotice(null);
    setPaymentError("");
    setRefundError("");
    try {
      await action();
      await invalidateSales(orderId);
      setNotice({ kind: "success", message: success });
      setRejectionReason("");
      setVerificationNote("");
      setRefundDecisionNote("");
      setRefundRejection("");
      setManualRefundRef("");
    } catch (error) {
      setNotice({ kind: "error", message: errText(error) });
    }
  };

  const pageCopy = {
    orders: {
      title: "Đơn hàng",
      description: "Tạo đơn, theo dõi số dư và xem chi tiết giá đã chốt trên toàn mạng lưới.",
      heading: "Danh sách đơn hàng",
    },
    receipts: {
      title: "Biên nhận cần xác minh",
      description: "Tra cứu từng biên nhận, lọc theo trạng thái và cơ sở, rồi mở chứng từ cần xét duyệt.",
      heading: "Danh sách biên nhận",
    },
    refunds: {
      title: "Duyệt hoàn tiền",
      description: "Tra cứu từng yêu cầu hoàn tiền, lọc theo trạng thái và cơ sở, rồi mở đúng yêu cầu.",
      heading: "Danh sách yêu cầu hoàn tiền",
    },
    ledger: {
      title: "Sổ cái giao dịch",
      description: "Tra cứu bút toán bất biến theo thời gian, cơ sở, đơn hàng, phương thức, trạng thái và người thao tác.",
      heading: "Sổ cái toàn mạng lưới",
    },
  }[view];

  const updatePageSearch = (key: string, value: string) => {
    const params = new URLSearchParams(window.location.search);
    if (value) params.set(key, value);
    else params.delete(key);
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  };

  return (
    <div className="wc-module min-h-[calc(100dvh-8rem)] space-y-5" data-testid="page-sales-payments">
      <div className="relative overflow-hidden rounded-2xl bg-[#123b3b] px-5 py-6 text-white shadow-[0_14px_34px_rgba(20,62,59,.12)] sm:px-7">
        <div className="absolute -right-10 -top-24 h-64 w-64 rounded-full border border-[#76b9a5]/20 before:absolute before:inset-6 before:rounded-full before:border before:border-[#76b9a5]/20 after:absolute after:inset-14 after:rounded-full after:border after:border-[#76b9a5]/20" />
        <div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-[#9bcabb]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#77c4a7]" /> Trung tâm điều hành thương mại <span className="text-[#5d9084]">/</span> toàn quốc
            </div>
            <h1 className="text-3xl font-semibold tracking-[-.045em] sm:text-[2.55rem]">{pageCopy.title}</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-[#bfd6ce]">{pageCopy.description}</p>
          </div>
          {view === "orders" && <button
            type="button"
            onClick={() => { setShowCreate((open) => !open); setCreateError(""); }}
            className={`${buttonBase} bg-[#9bd9bd] text-[#163b34] hover:bg-[#b3e6ce]`}
            data-testid="button-create-order"
          >
            {showCreate ? <X size={15} /> : <Plus size={15} />}
            {showCreate ? "Đóng biểu mẫu" : "Tạo đơn hàng"}
          </button>}
        </div>
        {view === "orders" && <div className="relative mt-6 grid grid-cols-2 gap-2 border-t border-white/10 pt-4 sm:grid-cols-4">
          <Metric label="Đơn hàng trong danh sách" testKey="orders-in-view" value={String(orderList.length)} icon={<FileText size={15} />} />
          <Metric label="Đã thu trong đơn" testKey="orders-collected" value={String(orderList.filter((order) => order.paidAmount > 0).length)} icon={<Clock3 size={15} />} />
          <Metric label="Đơn còn nợ" testKey="orders-due" value={String(orderList.filter((order) => order.dueAmount > 0).length)} icon={<ArrowDownLeft size={15} />} />
          <Metric label="Kênh thanh toán" testKey="payment-rail" value="Thủ công" icon={<ShieldCheck size={15} />} />
        </div>}
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-[#e8d9b7] bg-[#fff9ed] px-4 py-3.5" role="note" data-testid="notice-manual-payments">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#f6e9ca] text-[#896832]"><AlertCircle size={15} /></span>
        <div>
          <p className="text-xs font-bold text-[#69552f]">Chưa bật cổng thanh toán — biên nhận được ghi nhận thủ công</p>
          <p className="mt-1 text-[11px] leading-5 text-[#847653]">Ghi nhận biên nhận chỉ gửi thông tin để xét duyệt. Khoản thanh toán chỉ được xác nhận sau khi quản trị viên kiểm tra chứng từ; thao tác trên trình duyệt không xác nhận giao dịch chuyển tiền.</p>
        </div>
      </div>

      {notice && (
        <div className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${notice.kind === "error" ? "border-[#efd1c8] bg-[#fff5f2] text-[#995345]" : "border-[#cfe6d9] bg-[#eff8f2] text-[#3a7557]"}`} role="status" data-testid="status-sales-notice">
          <span className="flex items-center gap-2">{notice.kind === "error" ? <AlertCircle size={14} /> : <BadgeCheck size={14} />}{notice.message}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Đóng thông báo" className="rounded p-1 hover:bg-black/5" data-testid="button-dismiss-notice"><X size={13} /></button>
        </div>
      )}

      {showCreate && view === "orders" && (
        <section className="rounded-xl border border-[#dbe6e2] bg-white p-4 shadow-[0_5px_18px_rgba(31,61,58,.04)] sm:p-5" data-testid="panel-create-order">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#43857a]">Ghi nhận giao dịch mới</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-[#284447]">Tạo đơn hàng</h2></div>
            <span className="rounded-full bg-[#eff6f2] px-2.5 py-1 text-[10px] font-semibold text-[#54736c]">Chụp giá từ danh mục hiện tại</span>
          </div>
          <form onSubmit={submitOrder} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="form-create-order">
            <label><span className={labelClass}>Loại đơn</span><select className={inputClass} value={createDraft.orderType} onChange={(e) => setCreateDraft({ ...createDraft, orderType: e.target.value as SalesOrderInput["orderType"] })} data-testid="select-order-type"><option value="package">Bán gói dịch vụ</option><option value="service">Bán dịch vụ</option></select></label>
            <label><span className={labelClass}>Khách hàng</span><select required className={inputClass} value={createDraft.customerId} onChange={(e) => setCreateDraft({ ...createDraft, customerId: e.target.value })} data-testid="select-order-customer"><option value="">Chọn khách hàng</option>{(customersQuery.data ?? []).map((customer) => <option key={customer.id} value={customer.id}>{customer.name} · {customer.phone}</option>)}</select></label>
            <label><span className={labelClass}>Cơ sở</span><select required={createDraft.orderType === "service"} className={inputClass} value={createDraft.branchId} onChange={(e) => setCreateDraft({ ...createDraft, branchId: e.target.value })} data-testid="select-order-branch"><option value="">Toàn mạng lưới / chưa chọn</option>{(branchesQuery.data ?? []).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
            {createDraft.orderType === "package" ? (
              <label><span className={labelClass}>Gói dịch vụ</span><select required className={inputClass} value={createDraft.packageId} onChange={(e) => setCreateDraft({ ...createDraft, packageId: e.target.value })} data-testid="select-order-package"><option value="">Chọn gói dịch vụ</option>{(packagesQuery.data ?? []).filter((item) => item.status === "active").map((item) => <option key={item.id} value={item.id}>{item.packageName} · {money(item.price)}</option>)}</select></label>
            ) : (
              <div className="grid grid-cols-[1fr_90px] gap-2">
                <label><span className={labelClass}>Dịch vụ vận hành</span><select required className={inputClass} value={createDraft.serviceCode} onChange={(e) => setCreateDraft({ ...createDraft, serviceCode: e.target.value })} data-testid="select-order-service"><option value="">Chọn dịch vụ</option>{(servicesQuery.data ?? []).filter((service) => service.isActive).map((service) => <option key={service.id} value={service.code}>{service.name} · {money(service.price)}</option>)}</select></label>
                <label><span className={labelClass}>SL</span><input className={inputClass} type="number" min="1" max="100" value={createDraft.quantity} onChange={(e) => setCreateDraft({ ...createDraft, quantity: e.target.value })} data-testid="input-service-quantity" /></label>
              </div>
            )}
            <label><span className={labelClass}>Mức giảm giá</span><input className={inputClass} type="number" min="0" step="1" value={createDraft.discountAmount} onChange={(e) => setCreateDraft({ ...createDraft, discountAmount: e.target.value })} data-testid="input-order-discount" /></label>
            <label className="sm:col-span-2"><span className={labelClass}>Lý do giảm giá</span><input className={inputClass} maxLength={300} placeholder="Nhập lý do để lưu vào lịch sử kiểm tra" value={createDraft.discountReason} onChange={(e) => setCreateDraft({ ...createDraft, discountReason: e.target.value })} data-testid="input-discount-reason" /></label>
            <div className="flex items-end gap-2"><button type="submit" disabled={createOrder.isPending || customersQuery.isLoading} className={`${buttonBase} w-full bg-[#176c70] text-white hover:bg-[#10595d]`} data-testid="button-submit-order">{createOrder.isPending ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}Tạo đơn hàng</button></div>
            {createError && <p role="alert" className="sm:col-span-2 xl:col-span-4 rounded-lg bg-[#fff1ed] px-3 py-2 text-xs text-[#995345]" data-testid="error-create-order">{createError}</p>}
            {(!customersQuery.isLoading && customersQuery.isError || !packagesQuery.isLoading && packagesQuery.isError || !servicesQuery.isLoading && servicesQuery.isError) && <p role="alert" className="sm:col-span-2 xl:col-span-4 text-xs text-[#995345]" data-testid="error-catalog-load">Không tải được một số danh mục. Hãy thử tải lại trước khi tạo đơn.</p>}
          </form>
        </section>
      )}

      <div className={`grid items-start gap-5 ${view === "ledger" ? "xl:grid-cols-[minmax(0,1.55fr)_minmax(360px,.8fr)]" : "xl:grid-cols-[minmax(0,1.45fr)_minmax(360px,.8fr)]"}`}>
        {view === "ledger" ? (
          <PaymentLedgerWorkspace onOrderSelect={(id) => { setSelectedId(id); setFocusedRecord(null); }} />
        ) : view === "receipts" || view === "refunds" ? (
          <ReviewQueueWorkspace
            kind={view}
            selectedOrderId={selectedId}
            focusedRecordId={focusedRecord?.kind === view ? focusedRecord.id : null}
            onSelect={(orderId, recordId) => {
              setSelectedId(orderId);
              setFocusedRecord({ kind: view, id: recordId });
            }}
          />
        ) : (
        <section className="min-w-0 overflow-hidden rounded-xl border border-[#dce7e3] bg-white shadow-[0_5px_18px_rgba(31,61,58,.035)]">
          <div className="border-b border-[#e8eeeb] px-4 pt-4 sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#43857a]">Payment / toàn mạng lưới</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-[#2b4749]">{pageCopy.heading}</h2></div>
              <button type="button" onClick={() => void ordersQuery.refetch()} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#dce7e3] text-[#58736e] hover:bg-[#f4f8f6]" aria-label="Tải lại đơn hàng" data-testid="button-refresh-orders"><RefreshCw size={14} /></button>
            </div>
            <p className="mt-2 pb-3 text-[10px] text-[#81918d]">{`${orderList.length} đơn hàng trong danh sách gần đây.`}</p>
          </div>
          <div className="flex flex-col gap-2 border-b border-[#edf1ef] p-3 sm:flex-row sm:px-4">
            <div className="relative min-w-0 flex-1"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#82938f]" /><input className={`${inputClass} pl-9`} placeholder="Tìm mã đơn, khách hàng, cơ sở…" value={searchText} onChange={(e) => { setSearchText(e.target.value); updatePageSearch("search", e.target.value); }} aria-label="Tìm kiếm đơn hàng" data-testid="input-search-orders" /></div>
            {view === "orders" && <label className="relative sm:w-48"><SlidersHorizontal size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#82938f]" /><select className={`${inputClass} appearance-none pl-8 pr-8`} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); updatePageSearch("status", e.target.value); }} aria-label="Lọc trạng thái đơn hàng" data-testid="select-order-status"><option value="">Mọi trạng thái</option><option value="pending_payment">Chờ thanh toán</option><option value="partially_paid">Đã thanh toán một phần</option><option value="paid">Đã thanh toán</option><option value="fulfilled">Đã hoàn tất</option><option value="refund_pending">Chờ hoàn tiền</option><option value="partially_refunded">Hoàn một phần</option><option value="refunded">Đã hoàn tiền</option><option value="cancelled">Đã hủy</option></select><ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#82938f]" /></label>}
          </div>

          {ordersQuery.isLoading ? <SkeletonRows /> : ordersQuery.isError ? (
            <div className="m-4 rounded-xl border border-[#efd3cc] bg-[#fff7f4] p-5 text-center" data-testid="error-orders">
              <AlertCircle className="mx-auto text-[#ac6657]" size={20} /><p className="mt-2 text-sm font-semibold text-[#754c45]">Không tải được hoạt động giao dịch</p><p className="mt-1 text-xs text-[#98736c]">{errText(ordersQuery.error)}</p><button type="button" onClick={() => void ordersQuery.refetch()} className={`${buttonBase} mt-3 border border-[#e3c4bd] bg-white text-[#82564d]`} data-testid="button-retry-orders">Thử lại</button>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="px-5 py-14 text-center" data-testid="empty-orders">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#edf5f1] text-[#4e8b7d]"><Filter size={19} /></span>
              <p className="mt-3 text-sm font-semibold text-[#385457]">{orderList.length ? "Không có đơn hàng phù hợp với bộ lọc" : "Chưa có đơn hàng thương mại"}</p>
              <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-[#81918d]">{orderList.length ? "Hãy thử từ khóa tìm kiếm hoặc trạng thái khác." : "Các đơn bán gói dịch vụ và dịch vụ sẽ hiển thị tại đây cùng lịch sử thanh toán."}</p>
              {orderList.length === 0 && <button type="button" onClick={() => setShowCreate(true)} className={`${buttonBase} mt-4 bg-[#176c70] text-white`} data-testid="button-empty-create"><Plus size={14} />Tạo đơn hàng đầu tiên</button>}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left">
                <thead><tr className="text-[9px] uppercase"><th className="px-4 py-3">Đơn hàng / khách hàng</th><th className="px-3 py-3">Cơ sở / mặt hàng</th><th className="px-3 py-3">Trạng thái</th><th className="px-3 py-3 text-right">Tổng / còn nợ</th><th className="px-4 py-3 text-right">Ngày tạo</th></tr></thead>
                <tbody>
                  {filteredOrders.map((order) => (
                    <OrderRow key={order.id} order={order} selected={selectedId === order.id} onClick={() => { setSelectedId(order.id); setFocusedRecord(null); }} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-[#edf1ef] px-4 py-3 text-[10px] text-[#86948f]" data-testid="text-order-count">
            <span>Đang hiển thị {filteredOrders.length} <span className="mx-1 text-[#c0cbc6]">/</span> {orderList.length} kết quả</span>
            <span className="inline-flex items-center gap-1.5"><History size={12} />Bút toán sổ cái không thể sửa</span>
          </div>
        </section>
        )}

        <section className="min-w-0" aria-label="Chi tiết đơn hàng đã chọn" data-testid="panel-order-detail">
          {selectedId === null ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center rounded-xl border border-dashed border-[#cadbd5] bg-[#f8fbf9] px-6 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e8f2ed] text-[#4f8b7d]"><CarFront size={21} /></span><h2 className="mt-4 text-sm font-semibold text-[#385457]">Chọn đơn hàng để xem chi tiết</h2><p className="mt-1 max-w-[230px] text-xs leading-5 text-[#81918d]">Kiểm tra mặt hàng đã chốt, biên nhận, phân bổ thanh toán, yêu cầu hoàn tiền và sổ cái bất biến.</p>
            </div>
          ) : detailQuery.isLoading ? (
            <div className="space-y-3 rounded-xl border border-[#dce7e3] bg-white p-5" data-testid="loading-order-detail"><div className="h-5 w-2/5 animate-pulse rounded bg-[#edf3f0]" /><div className="h-24 animate-pulse rounded-lg bg-[#edf3f0]" /><div className="h-36 animate-pulse rounded-lg bg-[#edf3f0]" /></div>
          ) : detailQuery.isError || !detail ? (
            <div className="rounded-xl border border-[#efd3cc] bg-white p-5 text-center" data-testid="error-order-detail"><AlertCircle className="mx-auto text-[#ac6657]" size={20} /><p className="mt-2 text-sm font-semibold text-[#754c45]">Không tải được chi tiết đơn hàng</p><p className="mt-1 text-xs text-[#98736c]">{errText(detailQuery.error)}</p><button type="button" onClick={() => void detailQuery.refetch()} className={`${buttonBase} mt-3 border border-[#e3c4bd] text-[#82564d]`} data-testid="button-retry-detail">Thử lại</button></div>
          ) : (
            <OrderDetail
              order={detail}
              initialSection={view === "receipts" ? "receipts" : view === "refunds" ? "refunds" : view === "ledger" ? "ledger" : "overview"}
              focusRecordId={focusedRecord?.kind === view ? focusedRecord.id : null}
              busy={isMutating}
              paymentDraft={paymentDraft}
              setPaymentDraft={setPaymentDraft}
              paymentFiles={paymentFiles}
              setPaymentFiles={setPaymentFiles}
              uploadingPaymentFiles={uploadingPaymentFiles}
              paymentError={paymentError}
              setPaymentError={setPaymentError}
              paymentFileError={paymentFileError}
              setPaymentFileError={setPaymentFileError}
              onPaymentSubmit={submitPayment}
              verificationNote={verificationNote}
              setVerificationNote={setVerificationNote}
              rejectionReason={rejectionReason}
              setRejectionReason={setRejectionReason}
              refundDraft={refundDraft}
              setRefundDraft={setRefundDraft}
              refundError={refundError}
              onRefundSubmit={submitRefund}
              refundDecisionNote={refundDecisionNote}
              setRefundDecisionNote={setRefundDecisionNote}
              refundRejection={refundRejection}
              setRefundRejection={setRefundRejection}
              manualRefundRef={manualRefundRef}
              setManualRefundRef={setManualRefundRef}
              onVerify={(receiptId) => void runAction(() => verifyPayment.mutateAsync({ id: receiptId, data: { verificationNote: verificationNote.trim() } }), detail.id, "Đã xác minh biên nhận và phân bổ khoản thanh toán cho đơn hàng.")}
              onRejectReceipt={(receiptId) => {
                if (rejectionReason.trim().length < 3) return setPaymentError("Nhập lý do từ 3 ký tự trở lên trước khi từ chối.");
                void runAction(() => rejectPayment.mutateAsync({ id: receiptId, data: { reason: rejectionReason.trim() } }), detail.id, "Đã từ chối biên nhận; số dư đơn hàng không thay đổi.");
              }}
              onApproveRefund={(refundId) => void runAction(() => approveRefund.mutateAsync({ id: refundId, data: { note: refundDecisionNote.trim() } }), detail.id, "Đã duyệt yêu cầu hoàn tiền.")}
              onRejectRefund={(refundId) => {
                if (refundRejection.trim().length < 3) return setRefundError("Nhập lý do từ 3 ký tự trở lên trước khi từ chối.");
                void runAction(() => rejectRefund.mutateAsync({ id: refundId, data: { reason: refundRejection.trim() } }), detail.id, "Đã từ chối yêu cầu hoàn tiền.")
              }}
              onProcessRefund={(refundId) => {
                if (manualRefundRef.trim().length < 2) return setRefundError("Nhập mã tham chiếu của giao dịch hoàn tiền thủ công.");
                void runAction(() => processRefund.mutateAsync({ id: refundId, data: { manualReference: manualRefundRef.trim() } }), detail.id, "Đã ghi nhận việc hoàn tiền thủ công.")
              }}
            />
          )}
        </section>
      </div>
    </div>
  );
}

type ReviewQueueFilters = {
  status: string;
  branchId: string;
  order: string;
};

function readReviewQueueFilters(kind: "receipts" | "refunds"): ReviewQueueFilters {
  const params = new URLSearchParams(window.location.search);
  const status = params.get("status") ?? "";
  const receiptStates = ["pending_verification", "verified", "rejected"];
  const refundStates = ["requested", "approved", "rejected", "processed"];
  return {
    status: (kind === "receipts" ? receiptStates : refundStates).includes(status) ? status : "",
    branchId: params.get("branchId") ?? "",
    order: params.get("order") ?? "",
  };
}

function ReviewQueueWorkspace({
  kind,
  selectedOrderId,
  focusedRecordId,
  onSelect,
}: {
  kind: "receipts" | "refunds";
  selectedOrderId: number | null;
  focusedRecordId: number | null;
  onSelect: (orderId: number, recordId: number) => void;
}) {
  const [filters, setFilters] = useState<ReviewQueueFilters>(() => readReviewQueueFilters(kind));
  const [offset, setOffset] = useState(() => {
    const value = Number(new URLSearchParams(window.location.search).get("offset") ?? "0");
    return Number.isInteger(value) && value > 0 ? value : 0;
  });
  const branchesQuery = useListBranches();
  const receiptParams = useMemo<ListSalesReceiptsParams>(() => ({
    status: filters.status ? filters.status as ListSalesReceiptsParams["status"] : undefined,
    branchId: filters.branchId ? Number(filters.branchId) : undefined,
    order: filters.order.trim() || undefined,
    limit: 25,
    offset,
  }), [filters, offset]);
  const refundParams = useMemo<ListSalesRefundsParams>(() => ({
    status: filters.status ? filters.status as ListSalesRefundsParams["status"] : undefined,
    branchId: filters.branchId ? Number(filters.branchId) : undefined,
    order: filters.order.trim() || undefined,
    limit: 25,
    offset,
  }), [filters, offset]);
  const receiptsQuery = useListSalesReceipts(receiptParams, {
    query: {
      queryKey: getListSalesReceiptsQueryKey(receiptParams),
      staleTime: 30_000,
      enabled: kind === "receipts",
    },
  });
  const refundsQuery = useListSalesRefunds(refundParams, {
    query: {
      queryKey: getListSalesRefundsQueryKey(refundParams),
      staleTime: 30_000,
      enabled: kind === "refunds",
    },
  });
  const activeQuery = kind === "receipts" ? receiptsQuery : refundsQuery;
  const page = kind === "receipts" ? receiptsQuery.data : refundsQuery.data;
  const items = page?.items ?? [];
  const total = page?.total ?? 0;
  const pageLimit = page?.limit ?? 25;
  const totalPages = Math.max(1, Math.ceil(total / pageLimit));
  const currentPage = Math.floor(offset / pageLimit) + 1;
  const noun = kind === "receipts" ? "biên nhận" : "yêu cầu hoàn tiền";

  const updateFilters = (patch: Partial<ReviewQueueFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    setOffset(0);
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value);
    }
    window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
  };

  const setPage = (nextOffset: number) => {
    const safeOffset = Math.max(0, nextOffset);
    setOffset(safeOffset);
    const params = new URLSearchParams(window.location.search);
    if (safeOffset) params.set("offset", String(safeOffset));
    else params.delete("offset");
    window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
  };

  const statusOptions = kind === "receipts"
    ? [
      ["pending_verification", "Chờ xác minh"],
      ["verified", "Đã xác minh"],
      ["rejected", "Bị từ chối"],
    ]
    : [
      ["requested", "Chờ duyệt"],
      ["approved", "Đã duyệt, chờ xử lý"],
      ["rejected", "Bị từ chối"],
      ["processed", "Đã xử lý"],
    ];

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-[#dce7e3] bg-white shadow-[0_5px_18px_rgba(31,61,58,.035)]" data-testid={`workspace-sales-${kind}`}>
      <div className="border-b border-[#e8eeeb] px-4 py-4 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#43857a]">Payment / toàn mạng lưới</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-[#2b4749]">{kind === "receipts" ? "Biên nhận" : "Yêu cầu hoàn tiền"}</h2></div>
          <button type="button" onClick={() => void activeQuery.refetch()} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#dce7e3] text-[#58736e] hover:bg-[#f4f8f6]" aria-label={`Tải lại ${noun}`} data-testid={`button-refresh-${kind}`}><RefreshCw size={14} /></button>
        </div>
        <p className="mt-2 text-[10px] text-[#81918d]">{total} {noun} · dữ liệu phân trang trực tiếp theo từng hồ sơ</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-3" data-testid={`filters-sales-${kind}`}>
          <label><span className={labelClass}>Trạng thái</span><select className={inputClass} value={filters.status} onChange={(event) => updateFilters({ status: event.target.value })} aria-label={`Lọc ${noun} theo trạng thái`} data-testid={`filter-${kind}-status`}><option value="">Mọi trạng thái</option>{statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label><span className={labelClass}>Cơ sở</span><select className={inputClass} value={filters.branchId} onChange={(event) => updateFilters({ branchId: event.target.value })} aria-label={`Lọc ${noun} theo cơ sở`} data-testid={`filter-${kind}-branch`}><option value="">Toàn mạng lưới</option>{(branchesQuery.data ?? []).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          <label><span className={labelClass}>Mã đơn / ID đơn</span><input className={inputClass} maxLength={100} placeholder="Ví dụ: SO-… hoặc 123" value={filters.order} onChange={(event) => updateFilters({ order: event.target.value })} aria-label={`Tìm ${noun} theo đơn hàng`} data-testid={`filter-${kind}-order`} /></label>
        </div>
      </div>

      {activeQuery.isLoading ? <SkeletonRows /> : activeQuery.isError ? (
        <div className="m-4 rounded-xl border border-[#efd3cc] bg-[#fff7f4] p-5 text-center" data-testid={`error-sales-${kind}`}>
          <AlertCircle className="mx-auto text-[#ac6657]" size={20} /><p className="mt-2 text-sm font-semibold text-[#754c45]">Không tải được danh sách {noun}</p><p className="mt-1 text-xs text-[#98736c]">{errText(activeQuery.error)}</p><button type="button" onClick={() => void activeQuery.refetch()} className={`${buttonBase} mt-3 border border-[#e3c4bd] bg-white text-[#82564d]`} data-testid={`button-retry-${kind}`}>Thử lại</button>
        </div>
      ) : !items.length ? (
        <div className="px-5 py-14 text-center" data-testid={`empty-sales-${kind}`}>
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#edf5f1] text-[#4e8b7d]"><Filter size={19} /></span>
          <p className="mt-3 text-sm font-semibold text-[#385457]">Không có {noun} phù hợp</p>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-[#81918d]">Thay đổi bộ lọc trạng thái, cơ sở hoặc mã đơn để tìm hồ sơ.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left">
            <thead><tr className="text-[9px] uppercase"><th className="px-4 py-3">Thời gian / hồ sơ</th><th className="px-3 py-3">Đơn hàng / khách</th><th className="px-3 py-3">Cơ sở</th><th className="px-3 py-3">Trạng thái</th><th className="px-4 py-3 text-right">Số tiền</th></tr></thead>
            <tbody>
              {kind === "receipts"
                ? (items as SalesReceiptReviewRow[]).map((receipt) => <ReceiptQueueRow key={receipt.id} receipt={receipt} selected={selectedOrderId === receipt.orderId && focusedRecordId === receipt.id} onClick={() => onSelect(receipt.orderId, receipt.id)} />)
                : (items as SalesRefundReviewRow[]).map((refund) => <RefundQueueRow key={refund.id} refund={refund} selected={selectedOrderId === refund.orderId && focusedRecordId === refund.id} onClick={() => onSelect(refund.orderId, refund.id)} />)}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#edf1ef] px-4 py-3 text-[10px] text-[#86948f]" data-testid={`pagination-sales-${kind}`}>
        <span>{total} {noun} · Trang {currentPage} / {totalPages}</span>
        <div className="flex gap-2">
          <button type="button" disabled={offset <= 0 || activeQuery.isFetching} onClick={() => setPage(offset - pageLimit)} className={`${buttonBase} border border-[#dce7e3] bg-white text-[#58736e]`} data-testid={`button-prev-${kind}`}>Trước</button>
          <button type="button" disabled={!page || offset + pageLimit >= total || activeQuery.isFetching} onClick={() => setPage(offset + pageLimit)} className={`${buttonBase} border border-[#dce7e3] bg-white text-[#58736e]`} data-testid={`button-next-${kind}`}>Tiếp</button>
        </div>
      </div>
    </section>
  );
}

function ReceiptQueueRow({ receipt, selected, onClick }: { receipt: SalesReceiptReviewRow; selected: boolean; onClick: () => void }) {
  return (
    <tr onClick={onClick} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(); } }} className={`cursor-pointer border-t border-[#eef2f0] outline-none transition ${selected ? "bg-[#f0f7f4]" : "hover:bg-[#f8fbf9]"} focus-visible:bg-[#f0f7f4]`} data-testid={`row-sales-receipt-${receipt.id}`}>
      <td className="px-4 py-3.5"><p className="font-mono text-[10px] font-bold text-[#2f625d]">{receipt.publicId}</p><p className="mt-1 text-[9px] text-[#899690]">{dateTime(receipt.createdAt)} · {receipt.reference || "Không có mã tham chiếu"}</p></td>
      <td className="px-3 py-3.5"><p className="font-mono text-[10px] font-bold text-[#2f625d]">{receipt.orderPublicId}</p><p className="mt-1 text-xs text-[#526866]">{receipt.customerName}</p></td>
      <td className="px-3 py-3.5 text-xs text-[#526866]">{receipt.branchName ?? "Toàn mạng lưới"}</td>
      <td className="px-3 py-3.5"><p className="mb-1 text-[10px] text-[#526866]">{methodLabels[receipt.paymentMethod] ?? receipt.paymentMethod}</p><StatusPill value={receipt.status} /></td>
      <td className="px-4 py-3.5 text-right"><span className="whitespace-nowrap text-xs font-bold tabular-nums text-[#385052]">{money(receipt.amount, receipt.currency)}</span></td>
    </tr>
  );
}

function RefundQueueRow({ refund, selected, onClick }: { refund: SalesRefundReviewRow; selected: boolean; onClick: () => void }) {
  return (
    <tr onClick={onClick} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(); } }} className={`cursor-pointer border-t border-[#eef2f0] outline-none transition ${selected ? "bg-[#f0f7f4]" : "hover:bg-[#f8fbf9]"} focus-visible:bg-[#f0f7f4]`} data-testid={`row-sales-refund-${refund.id}`}>
      <td className="px-4 py-3.5"><p className="font-mono text-[10px] font-bold text-[#2f625d]">{refund.publicId}</p><p className="mt-1 max-w-[220px] truncate text-[9px] text-[#899690]" title={refund.reason}>{dateTime(refund.requestedAt)} · {refund.reason}</p></td>
      <td className="px-3 py-3.5"><p className="font-mono text-[10px] font-bold text-[#2f625d]">{refund.orderPublicId}</p><p className="mt-1 text-xs text-[#526866]">{refund.customerName}</p></td>
      <td className="px-3 py-3.5 text-xs text-[#526866]">{refund.branchName ?? "Toàn mạng lưới"}</td>
      <td className="px-3 py-3.5"><StatusPill value={refund.status} /></td>
      <td className="px-4 py-3.5 text-right"><span className="whitespace-nowrap text-xs font-bold tabular-nums text-[#385052]">{money(refund.amount, refund.currency)}</span></td>
    </tr>
  );
}

type LedgerFilters = {
  fromDate: string;
  toDate: string;
  branchId: string;
  order: string;
  paymentMethod: string;
  status: string;
  actor: string;
};

const emptyLedgerFilters: LedgerFilters = {
  fromDate: "",
  toDate: "",
  branchId: "",
  order: "",
  paymentMethod: "",
  status: "",
  actor: "",
};

function readLedgerFilters(): LedgerFilters {
  const params = new URLSearchParams(window.location.search);
  return {
    fromDate: params.get("fromDate") ?? "",
    toDate: params.get("toDate") ?? "",
    branchId: params.get("branchId") ?? "",
    order: params.get("order") ?? "",
    paymentMethod: params.get("paymentMethod") ?? "",
    status: params.get("status") ?? "",
    actor: params.get("actor") ?? "",
  };
}

function PaymentLedgerWorkspace({ onOrderSelect }: { onOrderSelect: (id: number) => void }) {
  const [filters, setFilters] = useState<LedgerFilters>(readLedgerFilters);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [offset, setOffset] = useState(() => {
    const value = Number(new URLSearchParams(window.location.search).get("offset") ?? "0");
    return Number.isInteger(value) && value > 0 ? value : 0;
  });
  const branchesQuery = useListBranches();
  const queryParams = useMemo<ListPaymentLedgerParams>(() => ({
    fromDate: filters.fromDate || undefined,
    toDate: filters.toDate || undefined,
    branchId: filters.branchId ? Number(filters.branchId) : undefined,
    order: filters.order.trim() || undefined,
    paymentMethod: filters.paymentMethod
      ? filters.paymentMethod as ListPaymentLedgerParams["paymentMethod"]
      : undefined,
    status: filters.status ? filters.status as ListPaymentLedgerParams["status"] : undefined,
    actor: filters.actor.trim() || undefined,
    limit: 25,
    offset,
  }), [filters, offset]);
  const ledgerQuery = useListPaymentLedger(queryParams, {
    query: {
      queryKey: getListPaymentLedgerQueryKey(queryParams),
      staleTime: 30_000,
      enabled: !(filters.fromDate && filters.toDate && filters.fromDate > filters.toDate),
    },
  });
  const page = ledgerQuery.data;
  const exportsQuery = useListPaymentLedgerExports({
    query: {
      queryKey: getListPaymentLedgerExportsQueryKey(),
      enabled: true,
      staleTime: 30_000,
    },
  });
  const totalPages = Math.max(1, Math.ceil((page?.total ?? 0) / (page?.limit ?? 25)));
  const currentPage = Math.floor(offset / 25) + 1;

  const updateFilters = (patch: Partial<LedgerFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    setOffset(0);
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value);
    }
    window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
  };

  const setPage = (nextOffset: number) => {
    const safeOffset = Math.max(0, nextOffset);
    setOffset(safeOffset);
    const params = new URLSearchParams(window.location.search);
    if (safeOffset) params.set("offset", String(safeOffset));
    else params.delete("offset");
    window.history.replaceState(null, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
  };

  const exportLedger = async () => {
    setExporting(true);
    setExportError("");
    try {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(queryParams)) {
        if (key !== "limit" && key !== "offset" && value !== undefined) {
          params.set(key, String(value));
        }
      }
      const blob = await customFetch<Blob>(`/api/sales/ledger/export?${params.toString()}`, {
        responseType: "blob",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `washconnect-payment-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      await exportsQuery.refetch();
    } catch (error) {
      setExportError(errText(error));
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-[#dce7e3] bg-white shadow-[0_5px_18px_rgba(31,61,58,.035)]" data-testid="workspace-payment-ledger">
      <div className="border-b border-[#e8eeeb] px-4 py-4 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <div><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#43857a]">Chỉ đọc · không thể sửa</p><h2 className="mt-1 text-lg font-semibold tracking-tight text-[#2b4749]">Bút toán giao dịch</h2></div>
          <div className="flex gap-2">
            <button type="button" onClick={() => void exportLedger()} disabled={exporting || Boolean(filters.fromDate && filters.toDate && filters.fromDate > filters.toDate)} className={`${buttonBase} border border-[#cfe1db] bg-[#f3f8f5] text-[#3f746b]`} data-testid="button-export-ledger"><Download size={14} />{exporting ? "Đang xuất…" : "Xuất CSV"}</button>
            <button type="button" onClick={() => void ledgerQuery.refetch()} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#dce7e3] text-[#58736e] hover:bg-[#f4f8f6]" aria-label="Tải lại sổ cái" data-testid="button-refresh-ledger"><RefreshCw size={14} /></button>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3" data-testid="filters-payment-ledger">
          <label><span className={labelClass}>Từ ngày</span><input className={inputClass} type="date" value={filters.fromDate} onChange={(event) => updateFilters({ fromDate: event.target.value })} aria-label="Sổ cái từ ngày" data-testid="filter-ledger-from" /></label>
          <label><span className={labelClass}>Đến ngày</span><input className={inputClass} type="date" value={filters.toDate} onChange={(event) => updateFilters({ toDate: event.target.value })} aria-label="Sổ cái đến ngày" data-testid="filter-ledger-to" /></label>
          <label><span className={labelClass}>Cơ sở</span><select className={inputClass} value={filters.branchId} onChange={(event) => updateFilters({ branchId: event.target.value })} aria-label="Lọc sổ cái theo cơ sở" data-testid="filter-ledger-branch"><option value="">Toàn mạng lưới</option>{(branchesQuery.data ?? []).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          <label><span className={labelClass}>Mã đơn / ID đơn</span><input className={inputClass} maxLength={100} placeholder="Ví dụ: SO-… hoặc 123" value={filters.order} onChange={(event) => updateFilters({ order: event.target.value })} data-testid="filter-ledger-order" /></label>
          <label><span className={labelClass}>Phương thức</span><select className={inputClass} value={filters.paymentMethod} onChange={(event) => updateFilters({ paymentMethod: event.target.value })} data-testid="filter-ledger-method"><option value="">Mọi phương thức</option><option value="cash">Tiền mặt</option><option value="qr">Mã QR</option><option value="bank_transfer">Chuyển khoản</option></select></label>
          <label><span className={labelClass}>Trạng thái giao dịch</span><select className={inputClass} value={filters.status} onChange={(event) => updateFilters({ status: event.target.value })} data-testid="filter-ledger-status"><option value="">Mọi trạng thái</option><option value="recorded">Đã ghi sổ</option><option value="pending_verification">Chờ xác minh</option><option value="verified">Đã xác minh</option><option value="rejected">Đã từ chối</option><option value="requested">Đã yêu cầu hoàn</option><option value="approved">Đã duyệt hoàn</option><option value="processed">Đã xử lý hoàn</option></select></label>
          <label className="sm:col-span-2 xl:col-span-3"><span className={labelClass}>Người thao tác</span><input className={inputClass} maxLength={120} placeholder="Tìm theo tên hoặc mã tài khoản" value={filters.actor} onChange={(event) => updateFilters({ actor: event.target.value })} data-testid="filter-ledger-actor" /></label>
        </div>
        {filters.fromDate && filters.toDate && filters.fromDate > filters.toDate && <p role="alert" className="mt-2 text-xs text-[#a65345]" data-testid="error-ledger-date-range">Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.</p>}
        {exportError && <p role="alert" className="mt-2 text-xs text-[#a65345]" data-testid="error-payment-ledger-export">{exportError}</p>}
      </div>

      {ledgerQuery.isLoading ? <SkeletonRows /> : ledgerQuery.isError ? (
        <div className="m-4 rounded-xl border border-[#efd3cc] bg-[#fff7f4] p-5 text-center" data-testid="error-payment-ledger">
          <AlertCircle className="mx-auto text-[#ac6657]" size={20} /><p className="mt-2 text-sm font-semibold text-[#754c45]">Không tải được sổ cái</p><p className="mt-1 text-xs text-[#98736c]">{errText(ledgerQuery.error)}</p><button type="button" onClick={() => void ledgerQuery.refetch()} className={`${buttonBase} mt-3 border border-[#e3c4bd] bg-white text-[#82564d]`}>Thử lại</button>
        </div>
      ) : !page?.items.length ? (
        <div className="px-5 py-14 text-center" data-testid="empty-payment-ledger">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#edf5f1] text-[#4e8b7d]"><History size={19} /></span>
          <p className="mt-3 text-sm font-semibold text-[#385457]">Không có bút toán phù hợp</p>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-[#81918d]">Thay đổi bộ lọc hoặc chọn khoảng thời gian khác để tra cứu lịch sử giao dịch.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left">
            <thead><tr className="text-[9px] uppercase"><th className="px-4 py-3">Thời gian / sự kiện</th><th className="px-3 py-3">Đơn hàng / khách</th><th className="px-3 py-3">Cơ sở</th><th className="px-3 py-3">Phương thức / trạng thái</th><th className="px-3 py-3 text-right">Số tiền</th><th className="px-4 py-3">Người thao tác</th></tr></thead>
            <tbody>
              {page.items.map((entry) => <PaymentLedgerTableRow key={entry.id} entry={entry} onOrderSelect={onOrderSelect} />)}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#edf1ef] px-4 py-3 text-[10px] text-[#86948f]" data-testid="pagination-payment-ledger">
        <span>{page?.total ?? 0} bút toán · Trang {currentPage} / {totalPages}</span>
        <div className="flex gap-2">
          <button type="button" disabled={offset <= 0 || ledgerQuery.isFetching} onClick={() => setPage(offset - 25)} className={`${buttonBase} border border-[#dce7e3] bg-white text-[#58736e]`}>Trước</button>
          <button type="button" disabled={!page || offset + page.limit >= page.total || ledgerQuery.isFetching} onClick={() => setPage(offset + 25)} className={`${buttonBase} border border-[#dce7e3] bg-white text-[#58736e]`}>Tiếp</button>
        </div>
      </div>
      <PaymentLedgerExportHistory query={exportsQuery.data ?? []} loading={exportsQuery.isLoading} error={exportsQuery.isError} onRefresh={() => void exportsQuery.refetch()} />
    </section>
  );
}

function PaymentLedgerExportHistory({
  query,
  loading,
  error,
  onRefresh,
}: {
  query: PaymentLedgerExportActivity[];
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
}) {
  const filterSummary = (filters: Record<string, unknown>) => {
    const labels: Record<string, string> = {
      fromDate: "Từ",
      toDate: "Đến",
      branchId: "Cơ sở",
      order: "Đơn",
      paymentMethod: "Phương thức",
      status: "Trạng thái",
      actor: "Người thao tác",
    };
    const entries = Object.entries(filters).filter(([, value]) => value !== null && value !== undefined && value !== "");
    return entries.length
      ? entries.map(([key, value]) => `${labels[key] ?? key}: ${String(value)}`).join(" · ")
      : "Toàn bộ sổ cái";
  };

  return (
    <div className="border-t border-[#edf1ef] px-4 py-4 sm:px-5" data-testid="payment-ledger-export-history">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#43857a]">Nhật ký quản trị</p>
          <h3 className="mt-1 text-sm font-semibold text-[#385457]">Lần xuất CSV gần đây</h3>
        </div>
        <button type="button" onClick={onRefresh} className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#dce7e3] text-[#58736e] hover:bg-[#f4f8f6]" aria-label="Tải lại lịch sử xuất CSV" data-testid="button-refresh-export-history"><RefreshCw size={13} /></button>
      </div>
      {loading ? (
        <p className="mt-3 text-xs text-[#81918d]" data-testid="loading-export-history">Đang tải lịch sử xuất…</p>
      ) : error ? (
        <p className="mt-3 text-xs text-[#a65345]" role="alert" data-testid="error-export-history">Không tải được lịch sử xuất. Vui lòng thử tải lại.</p>
      ) : query.length === 0 ? (
        <p className="mt-3 text-xs text-[#81918d]" data-testid="empty-export-history">Chưa có lần xuất CSV nào được ghi nhận.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left">
            <thead><tr className="text-[9px] uppercase text-[#81918d]"><th className="pb-2 pr-3">Thời gian</th><th className="pb-2 pr-3">Quản trị viên</th><th className="pb-2">Bộ lọc</th></tr></thead>
            <tbody>
              {query.map((entry) => (
                <tr key={entry.id} className="border-t border-[#eef2f0]" data-testid={`row-export-history-${entry.id}`}>
                  <td className="py-2.5 pr-3 text-[10px] text-[#697d78]">{dateTime(entry.createdAt)}</td>
                  <td className="py-2.5 pr-3 text-xs text-[#526866]">{entry.actorName || "Tài khoản không còn tồn tại"}<span className="mt-1 block max-w-[150px] truncate font-mono text-[9px] text-[#96a19b]" title={entry.actorId ?? ""}>{entry.actorId ?? "Không có mã tài khoản"}</span></td>
                  <td className="py-2.5 text-[10px] leading-5 text-[#526866]">{filterSummary(entry.filters)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-[9px] text-[#96a19b]">Hiển thị tối đa 50 lần xuất gần nhất. Nội dung thanh toán không được lưu trong nhật ký.</p>
    </div>
  );
}

function PaymentLedgerTableRow({ entry, onOrderSelect }: { entry: PaymentLedgerRow; onOrderSelect: (id: number) => void }) {
  return (
    <tr className="border-t border-[#eef2f0] transition hover:bg-[#f8fbf9]" data-testid={`row-ledger-${entry.id}`}>
      <td className="px-4 py-3.5"><p className="text-[10px] text-[#697d78]">{dateTime(entry.createdAt)}</p><p className="mt-1 text-xs font-semibold text-[#46625e]">{ledgerActionLabels[entry.action] ?? "Bút toán thanh toán"}</p><p className="mt-1 font-mono text-[9px] text-[#94a09a]">#{entry.id}</p></td>
      <td className="px-3 py-3.5"><button type="button" onClick={() => onOrderSelect(entry.orderId)} className="text-left" data-testid={`button-ledger-order-${entry.id}`}><p className="font-mono text-[10px] font-bold text-[#2f625d]">{entry.orderPublicId}</p><p className="mt-1 text-xs text-[#526866]">{entry.customerName}</p>{entry.paymentReceiptPublicId && <p className="mt-1 text-[9px] text-[#85938e]">Biên nhận {entry.paymentReceiptPublicId}</p>}</button></td>
      <td className="px-3 py-3.5 text-xs text-[#526866]">{entry.branchName ?? "Toàn mạng lưới"}</td>
      <td className="px-3 py-3.5"><p className="text-[10px] text-[#526866]">{entry.paymentMethod ? methodLabels[entry.paymentMethod] ?? entry.paymentMethod : "—"}</p><div className="mt-1"><StatusPill value={entry.status} /></div></td>
      <td className="px-3 py-3.5 text-right"><span className={`whitespace-nowrap text-xs font-bold tabular-nums ${entry.amount < 0 ? "text-[#a25548]" : "text-[#385052]"}`}>{money(entry.amount, entry.currency)}</span></td>
      <td className="px-4 py-3.5"><p className="text-xs text-[#526866]">{entry.actorName || "Không rõ"}</p><p className="mt-1 max-w-[150px] truncate font-mono text-[9px] text-[#96a19b]" title={entry.actorId ?? ""}>{entry.actorId ?? "Không có mã tài khoản"}</p></td>
    </tr>
  );
}

function Metric({ label, testKey, value, icon }: { label: string; testKey: string; value: string; icon: React.ReactNode }) {
  return <div className="flex items-center gap-2.5" data-testid={`metric-${testKey}`}><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-[#9bd3bb]">{icon}</span><span><span className="block text-[9px] font-semibold uppercase tracking-[.1em] text-[#91b6aa]">{label}</span><span className="mt-0.5 block text-xs font-bold text-[#f0f8f4]">{value}</span></span></div>;
}

function OrderRow({ order, selected, onClick }: { order: SalesOrderSummary; selected: boolean; onClick: () => void }) {
  return (
    <tr
      onClick={onClick}
      tabIndex={0}
      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(); } }}
      className={`cursor-pointer border-t border-[#eef2f0] outline-none transition ${selected ? "bg-[#f0f7f4]" : "hover:bg-[#f8fbf9]"} focus-visible:bg-[#f0f7f4]`}
      data-testid={`row-order-${order.id}`}
    >
      <td className="px-4 py-3.5"><p className="font-mono text-[11px] font-bold text-[#2f625d]">{order.publicId}</p><p className="mt-1 max-w-[190px] truncate text-xs font-semibold text-[#40595a]">{order.customerName}</p><p className="mt-1 text-[9px] text-[#889690]">{order.orderType === "package" ? "Gói dịch vụ" : "Dịch vụ"} · {channelLabels[order.channel] ?? "Khác"}</p></td>
      <td className="px-3 py-3.5"><p className="max-w-[140px] truncate text-xs font-medium text-[#526866]">{order.branchName ?? "Toàn mạng lưới"}</p><p className="mt-1 max-w-[140px] truncate text-[10px] text-[#899792]">{order.packageName ?? "Đơn dịch vụ"}</p></td>
      <td className="px-3 py-3.5"><StatusPill value={order.status} />{order.hasPendingPayment && <p className="mt-1.5 text-[9px] font-semibold text-[#a47a36]">Có biên nhận cần xác minh</p>}</td>
      <td className="px-3 py-3.5 text-right"><p className="whitespace-nowrap text-xs font-bold tabular-nums text-[#385052]">{money(order.totalAmount, order.currency)}</p><p className="mt-1 whitespace-nowrap text-[10px] tabular-nums text-[#8b9691]">Còn nợ {money(order.dueAmount, order.currency)}</p></td>
      <td className="px-4 py-3.5 text-right"><p className="whitespace-nowrap text-[10px] text-[#697d78]">{dateTime(order.createdAt)}</p><ChevronRight className="ml-auto mt-1 text-[#b4c3bd]" size={13} /></td>
    </tr>
  );
}

type OrderDetailProps = {
  order: SalesOrder;
  initialSection: "overview" | "receipts" | "refunds" | "ledger";
  focusRecordId: number | null;
  busy: boolean;
  paymentDraft: { amount: string; paymentMethod: ReceiptMethod; reference: string };
  setPaymentDraft: (draft: { amount: string; paymentMethod: ReceiptMethod; reference: string }) => void;
  paymentFiles: File[];
  setPaymentFiles: (files: File[]) => void;
  uploadingPaymentFiles: boolean;
  paymentError: string;
  setPaymentError: (error: string) => void;
  paymentFileError: string;
  setPaymentFileError: (error: string) => void;
  onPaymentSubmit: (event: FormEvent<HTMLFormElement>) => void;
  verificationNote: string;
  setVerificationNote: (value: string) => void;
  rejectionReason: string;
  setRejectionReason: (value: string) => void;
  refundDraft: { amount: string; reason: string };
  setRefundDraft: (draft: { amount: string; reason: string }) => void;
  refundError: string;
  onRefundSubmit: (event: FormEvent<HTMLFormElement>) => void;
  refundDecisionNote: string;
  setRefundDecisionNote: (value: string) => void;
  refundRejection: string;
  setRefundRejection: (value: string) => void;
  manualRefundRef: string;
  setManualRefundRef: (value: string) => void;
  onVerify: (receiptId: number) => void;
  onRejectReceipt: (receiptId: number) => void;
  onApproveRefund: (refundId: number) => void;
  onRejectRefund: (refundId: number) => void;
  onProcessRefund: (refundId: number) => void;
};

function OrderDetail(props: OrderDetailProps) {
  const { order, initialSection, focusRecordId, busy, paymentDraft, setPaymentDraft, paymentFiles, setPaymentFiles, uploadingPaymentFiles, paymentError, setPaymentError, paymentFileError, setPaymentFileError, onPaymentSubmit, verificationNote, setVerificationNote, rejectionReason, setRejectionReason, refundDraft, setRefundDraft, refundError, onRefundSubmit, refundDecisionNote, setRefundDecisionNote, refundRejection, setRefundRejection, manualRefundRef, setManualRefundRef, onVerify, onRejectReceipt, onApproveRefund, onRejectRefund, onProcessRefund } = props;
  const [section, setSection] = useState(initialSection);
  useEffect(() => setSection(initialSection), [initialSection, order.id]);
  useEffect(() => {
    if (focusRecordId === null) return;
    const recordType = initialSection === "receipts" ? "receipt" : initialSection === "refunds" ? "refund" : null;
    if (!recordType) return;
    document.getElementById(`${recordType}-detail-${focusRecordId}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusRecordId, initialSection, order.id]);
  const tabs = ["overview", "receipts", "refunds", "ledger"] as const;
  const tabLabels: Record<(typeof tabs)[number], string> = {
    overview: "Tổng quan",
    receipts: "Biên nhận",
    refunds: "Hoàn tiền",
    ledger: "Sổ cái",
  };
  return (
    <div className="space-y-4" data-testid={`detail-order-${order.id}`}>
      <section className="overflow-hidden rounded-xl border border-[#dce7e3] bg-white shadow-[0_5px_18px_rgba(31,61,58,.035)]">
        <div className="bg-[#f5f9f7] p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#68817a]">Đơn hàng đang chọn</p><h2 className="mt-1 truncate font-mono text-lg font-bold tracking-tight text-[#2f625d]">{order.publicId}</h2><p className="mt-1 text-xs text-[#73847f]">{order.customerName} <span className="mx-1.5 text-[#c2ccc7]">·</span>{order.branchName ?? "Toàn mạng lưới"}</p></div>
            <StatusPill value={order.status} />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[#e3ece7] pt-3">
            <DetailMetric label="Giá trị đơn hàng" testKey="order value" value={money(order.totalAmount, order.currency)} />
            <DetailMetric label="Đã thu" testKey="collected" value={money(order.paidAmount, order.currency)} />
            <DetailMetric label="Còn phải thu" testKey="due" value={money(order.dueAmount, order.currency)} />
          </div>
          <div className="mt-3 flex items-center justify-between text-[10px] text-[#84928d]"><span>Giảm giá {money(order.discountAmount, order.currency)}</span><span>Đã hoàn {money(order.refundedAmount, order.currency)}</span></div>
        </div>
        <div className="flex gap-4 overflow-x-auto border-b border-[#e9efec] px-4 sm:px-5" role="tablist" aria-label="Các mục chi tiết đơn hàng">
          {tabs.map((item) => <button key={item} type="button" role="tab" aria-selected={section === item} onClick={() => setSection(item)} className={`shrink-0 border-b-2 py-3 text-[10px] font-bold capitalize ${section === item ? "border-[#287d72] text-[#28766d]" : "border-transparent text-[#87938f] hover:text-[#4f6d66]"}`} data-testid={`detail-tab-${item}`}>{tabLabels[item]}{item === "receipts" && order.payments.length > 0 && <span className="ml-1.5 rounded-full bg-[#f0f4f2] px-1.5 py-0.5">{order.payments.length}</span>}{item === "refunds" && order.refunds.length > 0 && <span className="ml-1.5 rounded-full bg-[#f0f4f2] px-1.5 py-0.5">{order.refunds.length}</span>}</button>)}
        </div>
        {section === "overview" && <div className="space-y-4 p-4 sm:p-5">
          <div><div className="mb-2 flex items-center justify-between"><h3 className="text-xs font-bold text-[#3a5656]">Chi tiết mặt hàng</h3><span className="text-[9px] text-[#8c9994]">Thông tin tại thời điểm bán</span></div>
            <div className="divide-y divide-[#edf1ef] rounded-lg border border-[#e8eeeb]">
              {order.lines.map((line) => <div key={line.id} className="flex items-start justify-between gap-3 p-3" data-testid={`line-order-${line.id}`}><div className="min-w-0"><p className="text-xs font-semibold text-[#40595a]">{line.title}</p><p className="mt-1 text-[10px] text-[#899690]">{line.quantity} × {money(line.unitPrice, order.currency)} · {line.lineType === "package" ? "Gói dịch vụ" : "Dịch vụ"}</p></div><div className="shrink-0 text-right"><p className="text-xs font-bold text-[#435b59]">{money(line.totalAmount, order.currency)}</p><p className="mt-1 text-[9px] text-[#8c9994]">Tiền đã phân bổ {money(line.paidAmount, order.currency)}</p></div></div>)}
            </div>
          </div>
          {order.packageEntitlementId && <div className="flex items-start gap-2 rounded-lg border border-[#d7e9de] bg-[#f2f8f4] p-3" data-testid="notice-package-entitlement"><Sparkles size={14} className="mt-0.5 text-[#4c8d6a]" /><p className="text-[10px] leading-5 text-[#587563]">Quyền lợi gói dịch vụ #{order.packageEntitlementId} thể hiện quyền sử dụng dịch vụ, không phải khoản thanh toán bằng tiền.</p></div>}
          <div className="grid gap-3 sm:grid-cols-2"><form onSubmit={onPaymentSubmit} className="rounded-lg border border-[#e2ebe7] p-3" data-testid="form-record-receipt">
            <div className="mb-3 flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#eaf4ef] text-[#478579]"><Banknote size={14} /></span><div><h3 className="text-[11px] font-bold text-[#405b58]">Ghi nhận biên nhận thủ công</h3><p className="text-[9px] text-[#87938e]">Không xác nhận khoản thanh toán</p></div></div>
            <label className="mb-2 block"><span className={labelClass}>Số tiền</span><input required type="number" min="0.01" step="any" max={order.dueAmount || undefined} className={inputClass} placeholder="Nhập số tiền đã nhận" value={paymentDraft.amount} onChange={(e) => setPaymentDraft({ ...paymentDraft, amount: e.target.value })} data-testid="input-receipt-amount" /></label>
            <label className="mb-2 block"><span className={labelClass}>Phương thức</span><select className={inputClass} value={paymentDraft.paymentMethod} onChange={(e) => setPaymentDraft({ ...paymentDraft, paymentMethod: e.target.value as ReceiptMethod })} data-testid="select-receipt-method"><option value="bank_transfer">Chuyển khoản ngân hàng</option><option value="qr">Chuyển khoản qua mã QR</option><option value="cash">Tiền mặt</option></select></label>
            <label className="mb-3 block"><span className={labelClass}>Mã tham chiếu</span><input className={inputClass} maxLength={120} placeholder="Mã giao dịch / chứng từ chuyển tiền" value={paymentDraft.reference} onChange={(e) => setPaymentDraft({ ...paymentDraft, reference: e.target.value })} data-testid="input-receipt-reference" /></label>
            <label className="mb-2 block">
              <span className={labelClass}>Ảnh hoặc chứng từ</span>
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,application/pdf"
                disabled={busy}
                className="block w-full cursor-pointer rounded-lg border border-dashed border-[#cbdcd5] bg-[#f7faf8] px-3 py-2 text-[10px] text-[#536d67] file:mr-3 file:rounded-md file:border-0 file:bg-[#e5f1eb] file:px-2.5 file:py-1.5 file:text-[10px] file:font-bold file:text-[#39786b] disabled:cursor-not-allowed"
                onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  if (files.length > 3) {
                    setPaymentFiles([]);
                    setPaymentFileError("Có thể đính kèm tối đa 3 tệp.");
                  } else if (files.some((file) => !isReceiptProofType(file.type) || file.size < 1 || file.size > maxReceiptFileBytes)) {
                    setPaymentFiles([]);
                    setPaymentFileError("Chọn ảnh JPG, PNG, WebP hoặc PDF có dung lượng tối đa 10 MB mỗi tệp.");
                  } else {
                    setPaymentFiles(files);
                    setPaymentFileError("");
                    setPaymentError("");
                  }
                }}
                data-testid="input-receipt-attachments"
              />
              <span className="mt-1 block text-[9px] text-[#899690]">JPG, PNG, WebP hoặc PDF · tối đa 3 tệp, 10 MB mỗi tệp</span>
            </label>
            {paymentFiles.length > 0 && <ul className="mb-3 space-y-1.5" data-testid="list-receipt-attachments">{paymentFiles.map((file, index) => <li key={`${file.name}-${index}`} className="flex items-center gap-2 text-[10px] text-[#60766f]"><Paperclip size={11} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{file.name}</span><span className="shrink-0 text-[#91a09a]">{(file.size / (1024 * 1024)).toFixed(1)} MB</span><button type="button" disabled={busy} onClick={() => setPaymentFiles(paymentFiles.filter((_, fileIndex) => fileIndex !== index))} className="font-semibold text-[#a25548] disabled:opacity-50" aria-label={`Xóa tệp ${file.name}`}>Xóa</button></li>)}</ul>}
            {(paymentError || paymentFileError) && <p role="alert" className="mb-2 text-[10px] text-[#a65345]" data-testid="error-payment-action">{paymentError || paymentFileError}</p>}
            <button type="submit" disabled={busy || order.dueAmount <= 0} className={`${buttonBase} w-full bg-[#e8f2ed] text-[#39786b] hover:bg-[#dcece4]`} data-testid="button-submit-receipt">{busy ? <LoaderCircle size={13} className="animate-spin" /> : <Plus size={13} />}{uploadingPaymentFiles ? "Đang tải chứng từ..." : "Gửi biên nhận để xét duyệt"}</button>
          </form>
          <form onSubmit={onRefundSubmit} className="rounded-lg border border-[#e2ebe7] p-3" data-testid="form-request-refund">
            <div className="mb-3 flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#fbf0e8] text-[#aa7551]"><ArrowDownLeft size={14} /></span><div><h3 className="text-[11px] font-bold text-[#405b58]">Tạo yêu cầu hoàn tiền</h3><p className="text-[9px] text-[#87938e]">Tùy điều kiện và kết quả xét duyệt</p></div></div>
            <label className="mb-2 block"><span className={labelClass}>Số tiền</span><input required type="number" min="0.01" step="any" max={order.paidAmount - order.refundedAmount || undefined} className={inputClass} placeholder="Nhập số tiền đề nghị hoàn" value={refundDraft.amount} onChange={(e) => setRefundDraft({ ...refundDraft, amount: e.target.value })} data-testid="input-refund-amount" /></label>
            <label className="mb-3 block"><span className={labelClass}>Lý do</span><textarea required minLength={3} maxLength={500} rows={3} className={`${inputClass} resize-y`} placeholder="Nêu rõ lý do để lưu vào lịch sử kiểm tra" value={refundDraft.reason} onChange={(e) => setRefundDraft({ ...refundDraft, reason: e.target.value })} data-testid="input-refund-reason" /></label>
            {refundError && <p role="alert" className="mb-2 text-[10px] text-[#a65345]" data-testid="error-refund-action">{refundError}</p>}
            <button type="submit" disabled={busy || order.paidAmount <= order.refundedAmount} className={`${buttonBase} w-full border border-[#ead8c8] bg-[#fff8f1] text-[#91613e] hover:bg-[#fbefe3]`} data-testid="button-submit-refund"><ArrowDownLeft size={13} />Tạo yêu cầu hoàn tiền</button>
          </form></div>
          <p className="text-[9px] leading-4 text-[#8a9893]">Tạo lúc {dateTime(order.createdAt)} · Cập nhật {dateTime(order.updatedAt)} · Kênh {channelLabels[order.channel] ?? "Khác"}</p>
        </div>}
        {section === "receipts" && <div className="space-y-3 p-4 sm:p-5">
          {order.payments.length === 0 ? <EmptySection icon={<Banknote size={16} />} title="Chưa có biên nhận" detail="Biên nhận thủ công của đơn hàng sẽ được hiển thị tại đây." testId="empty-receipts" /> : order.payments.map((receipt) => (
            <div key={receipt.id} id={`receipt-detail-${receipt.id}`} className={`rounded-lg border p-3 ${focusRecordId === receipt.id ? "border-[#73a99a] bg-[#f3faf6] ring-2 ring-[#73a99a]/20" : "border-[#e5ece9]"}`} data-testid={`card-receipt-${receipt.id}`} data-focused={focusRecordId === receipt.id}>
              <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-mono text-[10px] font-bold text-[#466d66]">{receipt.publicId}</p><p className="mt-1 text-xs font-bold text-[#40595a]">{money(receipt.amount, order.currency)} · {methodLabels[receipt.paymentMethod] ?? "Phương thức khác"}</p><p className="mt-1 text-[10px] text-[#86948f]">{receipt.reference || "Không có mã tham chiếu"} · {dateTime(receipt.createdAt)}</p></div><StatusPill value={receipt.status} /></div>
              {receipt.verificationNote && <p className="mt-2 text-[10px] text-[#6d807a]">{receipt.verificationNote}</p>}
              {receipt.attachments.length > 0 && <div className="mt-3 rounded-md border border-[#e7efeb] bg-[#f8fbf9] p-2.5" data-testid={`receipt-attachments-${receipt.id}`}><p className="mb-1.5 text-[9px] font-bold uppercase tracking-[.08em] text-[#71827f]">Chứng từ đính kèm</p><ul className="space-y-1.5">{receipt.attachments.map((attachment) => <li key={attachment.id}><a href={attachment.downloadUrl} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1.5 text-[10px] font-semibold text-[#34786d] underline decoration-[#b6d2c8] underline-offset-2 hover:text-[#245e56]" data-testid={`link-receipt-attachment-${attachment.id}`}><Paperclip size={11} className="shrink-0" /><span className="truncate">{attachment.name}</span><span className="shrink-0 text-[9px] font-normal text-[#889892]">({(attachment.size / (1024 * 1024)).toFixed(1)} MB)</span></a></li>)}</ul></div>}
              {receipt.status === "pending_verification" && <div className="mt-3 space-y-2 border-t border-[#edf1ef] pt-3">
                <label className="block"><span className={labelClass}>Ghi chú xác minh</span><input className={inputClass} maxLength={500} placeholder="Ghi chú kiểm tra (không bắt buộc)" value={verificationNote} onChange={(e) => setVerificationNote(e.target.value)} data-testid={`input-verify-note-${receipt.id}`} /></label>
                <label className="block"><span className={labelClass}>Lý do từ chối</span><input className={inputClass} minLength={3} maxLength={500} placeholder="Chỉ cần nhập khi từ chối" value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} data-testid={`input-reject-receipt-reason-${receipt.id}`} /></label>
                <div className="flex gap-2"><button type="button" disabled={busy} onClick={() => onVerify(receipt.id)} className={`${buttonBase} flex-1 bg-[#e8f4ec] text-[#347350] hover:bg-[#d9ecdf]`} data-testid={`button-verify-receipt-${receipt.id}`}><Check size={13} />Xác minh chứng từ</button><button type="button" disabled={busy} onClick={() => onRejectReceipt(receipt.id)} className={`${buttonBase} border border-[#efd5ce] bg-white text-[#a25548] hover:bg-[#fff6f3]`} data-testid={`button-reject-receipt-${receipt.id}`}><X size={13} />Từ chối</button></div>
              </div>}
            </div>
          ))}
          {order.allocations.length > 0 && <div className="rounded-lg border border-[#dce9e2] bg-[#f6faf7] p-3"><h3 className="text-[10px] font-bold uppercase tracking-[.1em] text-[#5c7770]">Khoản thanh toán đã phân bổ</h3><div className="mt-2 space-y-2">{order.allocations.map((allocation) => <div key={allocation.id} className="flex justify-between text-[10px]" data-testid={`allocation-${allocation.id}`}><span className="text-[#788a84]">Biên nhận #{allocation.paymentReceiptId} → mặt hàng #{allocation.orderLineId}</span><strong className="text-[#4b6c62]">{money(allocation.amount, order.currency)}</strong></div>)}</div></div>}
        </div>}
        {section === "refunds" && <div className="space-y-3 p-4 sm:p-5">
          {order.refunds.length === 0 ? <EmptySection icon={<ArrowDownLeft size={16} />} title="Chưa có yêu cầu hoàn tiền" detail="Yêu cầu hoàn tiền và lịch sử xét duyệt sẽ hiển thị tại đây." testId="empty-refunds" /> : order.refunds.map((refund) => (
            <div key={refund.id} id={`refund-detail-${refund.id}`} className={`rounded-lg border p-3 ${focusRecordId === refund.id ? "border-[#73a99a] bg-[#f3faf6] ring-2 ring-[#73a99a]/20" : "border-[#e5ece9]"}`} data-testid={`card-refund-${refund.id}`} data-focused={focusRecordId === refund.id}>
              <div className="flex items-start justify-between gap-2"><div><p className="font-mono text-[10px] font-bold text-[#466d66]">{refund.publicId}</p><p className="mt-1 text-xs font-bold text-[#40595a]">{money(refund.amount, order.currency)}</p><p className="mt-1 text-[10px] leading-4 text-[#788984]">{refund.reason}</p><p className="mt-1 text-[9px] text-[#929e99]">Yêu cầu lúc {dateTime(refund.requestedAt)}</p></div><StatusPill value={refund.status} /></div>
              {refund.decisionNote && <p className="mt-2 rounded-md bg-[#f6f8f6] p-2 text-[10px] text-[#71827c]">Ghi chú xét duyệt: {refund.decisionNote}</p>}
              {refund.status === "requested" && <div className="mt-3 space-y-2 border-t border-[#edf1ef] pt-3"><label className="block"><span className={labelClass}>Ghi chú duyệt</span><input className={inputClass} maxLength={500} placeholder="Ghi chú xét duyệt (không bắt buộc)" value={refundDecisionNote} onChange={(e) => setRefundDecisionNote(e.target.value)} data-testid={`input-refund-approval-note-${refund.id}`} /></label><label className="block"><span className={labelClass}>Lý do từ chối</span><input className={inputClass} minLength={3} maxLength={500} placeholder="Chỉ cần nhập khi từ chối" value={refundRejection} onChange={(e) => setRefundRejection(e.target.value)} data-testid={`input-refund-rejection-${refund.id}`} /></label><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => onApproveRefund(refund.id)} className={`${buttonBase} flex-1 bg-[#e8f4ec] text-[#347350] hover:bg-[#d9ecdf]`} data-testid={`button-approve-refund-${refund.id}`}><Check size={13} />Duyệt</button><button type="button" disabled={busy} onClick={() => onRejectRefund(refund.id)} className={`${buttonBase} border border-[#efd5ce] text-[#a25548]`} data-testid={`button-reject-refund-${refund.id}`}><X size={13} />Từ chối</button></div></div>}
              {refund.status === "approved" && <div className="mt-3 space-y-2 border-t border-[#edf1ef] pt-3"><p className="text-[10px] font-semibold text-[#687b75]">Ghi nhận khoản hoàn tiền thủ công bên ngoài hệ thống. Thao tác này không chuyển tiền qua ngân hàng.</p><label className="block"><span className={labelClass}>Mã tham chiếu hoàn tiền</span><input required minLength={2} maxLength={120} className={inputClass} placeholder="Mã chuyển khoản / hoàn tiền mặt" value={manualRefundRef} onChange={(e) => setManualRefundRef(e.target.value)} data-testid={`input-manual-refund-reference-${refund.id}`} /></label><button type="button" disabled={busy} onClick={() => onProcessRefund(refund.id)} className={`${buttonBase} w-full bg-[#f4eee4] text-[#856238] hover:bg-[#efe4d4]`} data-testid={`button-process-refund-${refund.id}`}><ArrowUpRight size={13} />Ghi nhận đã hoàn tiền</button></div>}
            </div>
          ))}
        </div>}
        {section === "ledger" && <div className="p-4 sm:p-5">
          {order.paymentLedger.length === 0 ? <EmptySection icon={<History size={16} />} title="Chưa có bút toán" detail="Các sự kiện thanh toán bất biến sẽ được ghi lại tại đây." testId="empty-ledger" /> : <div className="space-y-0">{order.paymentLedger.map((entry, index) => <div key={entry.id} className="relative flex gap-3 pb-4 last:pb-0" data-testid={`ledger-entry-${entry.id}`}><div className="relative flex w-6 shrink-0 justify-center"><span className={`z-10 mt-1.5 h-2 w-2 rounded-full ${entry.amount < 0 ? "bg-[#bb7860]" : "bg-[#589887]"}`} />{index < order.paymentLedger.length - 1 && <span className="absolute bottom-0 top-4 w-px bg-[#dfe9e4]" />}</div><div className="min-w-0 flex-1 rounded-lg border border-[#e8eeeb] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold capitalize text-[#46625e]">{ledgerActionLabels[entry.action] ?? "Sự kiện ghi sổ thanh toán"}</p><strong className="text-xs tabular-nums text-[#415a56]">{money(entry.amount, order.currency)}</strong></div><p className="mt-1 text-[9px] text-[#899690]">{dateTime(entry.createdAt)} · sự kiện #{entry.id}</p><p className="mt-1 break-all font-mono text-[9px] text-[#9aa49f]">Mã đối soát {entry.idempotencyKey}</p>{entry.paymentReceiptId && <p className="mt-1 text-[9px] text-[#81908b]">Biên nhận #{entry.paymentReceiptId}</p>}{entry.refundRequestId && <p className="mt-1 text-[9px] text-[#81908b]">Yêu cầu hoàn tiền #{entry.refundRequestId}</p>}</div></div>)}</div>}
          <p className="mt-4 flex items-center gap-1.5 border-t border-[#edf1ef] pt-3 text-[9px] text-[#85938e]"><ShieldCheck size={12} />Sổ cái chỉ ghi nối tiếp; điều chỉnh được lưu thành bút toán mới.</p>
        </div>}
      </section>
      <div className="flex items-start gap-2 rounded-xl border border-[#dce7e3] bg-[#f8fbf9] p-3.5"><CircleDollarSign className="mt-0.5 shrink-0 text-[#568c7f]" size={15} /><p className="text-[10px] leading-5 text-[#748680]">Số tiền đã thu chỉ tính các biên nhận được xác minh. Quyền lợi gói ghi nhận giá trị dịch vụ, không phải chứng từ tiền đã nhận.</p></div>
    </div>
  );
}

function DetailMetric({ label, testKey, value }: { label: string; testKey: string; value: string }) {
  return <div className="min-w-0" data-testid={`detail-metric-${testKey}`}><p className="truncate text-[9px] font-semibold uppercase tracking-[.08em] text-[#879590]">{label}</p><p className="mt-1 truncate text-xs font-bold tabular-nums text-[#385552]">{value}</p></div>;
}

function EmptySection({ icon, title, detail, testId }: { icon: React.ReactNode; title: string; detail: string; testId: string }) {
  return <div className="rounded-lg border border-dashed border-[#dce7e2] px-4 py-9 text-center" data-testid={testId}><span className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-[#eef5f1] text-[#54897b]">{icon}</span><p className="mt-2 text-xs font-semibold text-[#526a65]">{title}</p><p className="mx-auto mt-1 max-w-[230px] text-[10px] leading-4 text-[#87948f]">{detail}</p></div>;
}
