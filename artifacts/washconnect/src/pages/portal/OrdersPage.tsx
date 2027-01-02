import { useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetWashOrderQueryKey, getListLocationsQueryKey, getListWashOrdersQueryKey, useCancelWashOrder, useGetWashOrder, useListLocations, useListWashOrders,
  type ListWashOrdersParams, type WashOrderDetail, type WashOrderRow,
} from "@workspace/api-client-react";
import { ActionButton, Dialog, errorText, Feedback, FormField, formatTime, Module, PageHeading, Panel, QueryState, StatusTag, SubmitLabel, textInputClass, useNotice } from "@/components/portal/PortalPrimitives";
import { moneyText } from "./StationServicesPage";

export const ORDER_STATUS: Record<WashOrderRow["status"], [tone: string, label: string, meaning: string]> = {
  pending_payment: ["pending", "Chờ thanh toán", "Đơn đã lập, tiền chưa được xác nhận. Xe chưa được vào rửa."],
  confirmed: ["active", "Đã xác nhận", "Đơn tại quầy đã chốt, chờ bắt đầu rửa."],
  queued: ["pending", "Đang xếp hàng", "Đã thanh toán tại kiosk, chờ gọi vào khoang."],
  in_service: ["active", "Đang phục vụ", "Xe đang ở trong khoang."],
  ready: ["active", "Chờ bàn giao", "Rửa xong, xe chưa rời trạm."],
  completed: ["closed", "Hoàn tất", "Xe đã rời trạm sau khi rửa xong."],
  cancelled: ["closed", "Đã hủy", "Khách hoặc nhân viên hủy trước khi rửa, hoặc hết hạn thanh toán."],
  failed: ["error", "Gặp sự cố", "Máy hoặc trạm gặp lỗi nên không rửa xong. Tiền đã thu trở thành khoản phải trả khách."],
};
export const PAYMENT_STATUS: Record<WashOrderRow["paymentStatus"], [tone: string, label: string, meaning: string]> = {
  pending: ["pending", "Chưa thu", "Chưa có giao dịch nào được xác nhận."],
  processing: ["pending", "Đang xử lý", "Đã gửi yêu cầu tới ví hoặc ngân hàng, chờ kênh thanh toán xác nhận."],
  paid: ["paid", "Đã thanh toán", "Kênh thanh toán hoặc thu ngân đã xác nhận, hoặc đơn dùng gói, công nợ."],
  failed: ["error", "Không thành công", "Yêu cầu thanh toán bị từ chối, hết hạn, hoặc đơn bị hủy khi chưa thu tiền."],
  refunded: ["refunded", "Đã hoàn tiền", "Toàn bộ số tiền đã trả lại khách."],
  partially_refunded: ["partially_refunded", "Hoàn một phần", "Đã trả lại khách một phần số tiền."],
};
const CHANNEL = { counter: "Quầy", kiosk: "Kiosk" } as const;
const METHOD: Record<string, string> = { cash: "Tiền mặt", qr: "Chuyển khoản QR", card: "Thẻ", wallet: "Ví khách hàng", package: "Gói dịch vụ", corporate: "Công nợ doanh nghiệp", transfer: "Chuyển khoản", momo: "Ví MoMo", zalopay: "ZaloPay", vnpay: "VNPay", apple_pay: "Apple Pay", promotion: "Khuyến mãi trả hết" };
const TRANSACTION: Record<string, string> = { payment: "Thu tiền", refund: "Hoàn tiền", corporate_credit: "Ghi công nợ", package_redemption: "Dùng gói" };
const WALLET: Record<string, string> = { pending: "Đang chờ khách trả", paid: "Đã xác nhận", failed: "Không thành công", expired: "Hết hạn", cancelled: "Đã hủy" };
const methodName = (value: string) => METHOD[value] ?? value;

const Line = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex justify-between gap-4 py-1.5 text-sm"><dt className="text-[#617773]">{label}</dt><dd className="text-right font-medium text-[#20383a]">{children}</dd></div>;
const Title = ({ children }: { children: ReactNode }) => <h3 className="mb-1 mt-5 text-sm font-semibold text-[#20383a]">{children}</h3>;

function CancelForm({ detail, onClose, onDone }: { detail: WashOrderDetail; onClose: () => void; onDone: () => void }) {
  const cancel = useCancelWashOrder(), { notice, setNotice } = useNotice(), [reason, setReason] = useState("");
  const taken = detail.payments.filter((item) => ["payment", "refund"].includes(item.type)).reduce((sum, item) => sum + item.amount, 0);
  const submit = (event: FormEvent) => { event.preventDefault(); cancel.mutate({ orderId: detail.order.id, data: { reason: reason.trim() } }, { onSuccess: onDone, onError: (error) => setNotice({ message: errorText(error), error: true }) }); };
  return <form onSubmit={submit} className="mt-5 space-y-3 rounded-lg border border-[#efd0c9] bg-[#fff9f7] p-4">
    <p className="text-sm text-[#385052]">Đơn đã hủy không mở lại được.{taken > 0 && ` Khách đã trả ${moneyText(taken)}, số tiền này sẽ nằm ở mục Tiền còn nợ khách của trạm để nhân viên hoàn.`}</p>
    <FormField label="Lý do hủy"><input autoFocus value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} className={textInputClass()} data-testid="cancel-reason" /></FormField>
    {notice.message && <Feedback message={notice.message} error={notice.error} />}
    <div className="flex justify-end gap-2"><ActionButton kind="secondary" onClick={onClose}>Giữ đơn</ActionButton><ActionButton type="submit" disabled={cancel.isPending || reason.trim().length < 3} testId="button-confirm-cancel"><SubmitLabel pending={cancel.isPending}>Hủy đơn</SubmitLabel></ActionButton></div>
  </form>;
}

function OrderDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const client = useQueryClient(), { notice, setNotice } = useNotice(), [cancelling, setCancelling] = useState(false);
  const query = useGetWashOrder(id, { query: { queryKey: getGetWashOrderQueryKey(id), refetchInterval: 10000 } }), detail = query.data;
  if (!detail) return <Dialog title="Chi tiết đơn" onClose={onClose}><QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} /></Dialog>;
  const { order, discount } = detail, steps = ([["Tạo đơn", order.createdAt], ["Thanh toán", detail.paidAt], ["Vào hàng đợi", detail.queuedAt], ["Bắt đầu rửa", detail.startedAt], ["Kết thúc", detail.endedAt]] as const).filter(([, at]) => at);
  return <Dialog title={`Đơn ${order.publicId}`} onClose={onClose}><div data-testid="order-detail">
    {notice.message && <div className="mb-3"><Feedback message={notice.message} error={notice.error} /></div>}
    <div className="flex flex-wrap gap-2"><StatusTag value={ORDER_STATUS[order.status][0]} label={ORDER_STATUS[order.status][1]} /><StatusTag value={PAYMENT_STATUS[order.paymentStatus][0]} label={PAYMENT_STATUS[order.paymentStatus][1]} /></div>
    {detail.cancelReason && <p className="mt-3 text-sm text-[#934d40]">Lý do hủy: {detail.cancelReason}{detail.cancelledByName && `, ${detail.cancelledByName}`}.</p>}
    {detail.owed > 0 && <p role="alert" className="mt-3 rounded-lg border border-[#e6cf95] bg-[#fffaf0] px-3 py-2 text-sm text-[#76590f]">Còn phải trả khách {moneyText(detail.owed)}. Xử lý ở trang vận hành của trạm, mục Tiền còn nợ khách.</p>}
    <dl className="mt-3 divide-y divide-[#eef3f1]">
      <Line label="Trạm">{order.locationName}{detail.bayName && `, ${detail.bayName}`}</Line>
      <Line label="Xe">{order.plate ?? "Chưa có biển số"}{order.vehicleTypeName && `, ${order.vehicleTypeName}`}</Line>
      <Line label="Khách">{order.customerName}</Line>
      <Line label="Kênh bán">{CHANNEL[order.channel]}{detail.ticket && `, số thứ tự ${detail.ticket}`}</Line>
    </dl>
    <Title>Dịch vụ</Title>
    <dl className="divide-y divide-[#eef3f1]">{order.items.map((item) => <Line key={item.id} label={item.name}>{moneyText(item.price)}</Line>)}
      {order.discountAmount > 0 && <Line label={`${discount?.name ?? "Khuyến mãi"}${discount?.voucherCode ? `, mã ${discount.voucherCode}` : ""}`}>-{moneyText(order.discountAmount)}</Line>}
      <Line label="Tổng tiền"><b className="text-base">{moneyText(order.totalAmount)}</b></Line></dl>
    <Title>Thanh toán</Title>
    {detail.payments.length ? <dl className="divide-y divide-[#eef3f1]">{detail.payments.map((item) => <Line key={item.id} label={`${TRANSACTION[item.type] ?? item.type}, ${methodName(item.method)}, ${formatTime(item.createdAt)}${item.reason ? ` (${item.reason})` : ""}`}>{moneyText(item.amount)}</Line>)}</dl> : <p className="text-sm text-[#617773]">{order.totalAmount === 0 ? "Khuyến mãi đã giảm hết, không phải thu tiền." : "Chưa có giao dịch nào được xác nhận."}</p>}
    {detail.walletRequests.length > 0 && <dl className="divide-y divide-[#eef3f1]">{detail.walletRequests.map((item, index) => <Line key={index} label={`Yêu cầu ${methodName(item.provider)}, ${formatTime(item.createdAt)}`}>{WALLET[item.status] ?? item.status}</Line>)}</dl>}
    <Title>Mốc thời gian</Title>
    <dl className="divide-y divide-[#eef3f1]">{steps.map(([label, at]) => <Line key={label} label={label}>{formatTime(at!)}</Line>)}</dl>
    <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium text-[#28776d]">Nhật ký lượt xe ({detail.events.length})</summary><ul className="mt-2 space-y-2">{detail.events.map((event, index) => <li key={index} className="text-[#385052]"><span className="text-[#617773]">{formatTime(event.at)}{event.actorName && `, ${event.actorName}`}</span><br />{event.message}</li>)}</ul></details>
    {cancelling ? <CancelForm detail={detail} onClose={() => setCancelling(false)} onDone={() => { setCancelling(false); setNotice({ message: "Đã hủy đơn." }); void query.refetch(); void client.invalidateQueries({ queryKey: getListWashOrdersQueryKey() }); }} />
      : detail.canCancel && <div className="mt-5 flex justify-end"><ActionButton kind="secondary" onClick={() => setCancelling(true)} testId="button-cancel-order">Hủy đơn này</ActionButton></div>}
  </div></Dialog>;
}

type Filters = Record<"locationId" | "status" | "paymentStatus" | "channel" | "from" | "to" | "search", string>;
const BLANK: Filters = { locationId: "", status: "", paymentStatus: "", channel: "", from: "", to: "", search: "" };
const Select = ({ label, value, onChange, all, options }: { label: string; value: string; onChange: (value: string) => void; all: string; options: Array<[string, string]> }) => <FormField label={label}><select value={value} onChange={(event) => onChange(event.target.value)} className={textInputClass()}><option value="">{all}</option>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></FormField>;

export function OrdersPage() {
  const search = new URLSearchParams(window.location.search);
  const [filters, setFilters] = useState<Filters>(() => ({ ...BLANK, locationId: search.get("locationId") ?? "" })), [typed, setTyped] = useState(""), [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(() => Number(search.get("orderId")) || null);
  const patch = (values: Partial<Filters>) => { setFilters((current) => ({ ...current, ...values })); setPage(1); };
  const locations = useListLocations({ query: { queryKey: getListLocationsQueryKey() } });
  const params = { ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), page } as ListWashOrdersParams;
  const list = useListWashOrders(params, { query: { queryKey: getListWashOrdersQueryKey(params), refetchInterval: 15000, placeholderData: (previous) => previous } });
  const rows = list.data?.items ?? [], pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / (list.data?.pageSize ?? 50))), filtered = Object.values(filters).some(Boolean);
  return <Module>
    <PageHeading eyebrow="Vận hành" title="Đơn rửa" description="Mọi đơn lập tại kiosk và tại quầy, kèm thanh toán và lịch sử. Đơn chưa vào rửa có thể hủy tại đây." />
    <Panel className="mb-4 p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <form onSubmit={(event) => { event.preventDefault(); patch({ search: typed.trim() }); }}><FormField label="Tìm đơn"><input type="search" value={typed} maxLength={60} placeholder="Biển số, mã đơn, tên khách" onChange={(event) => { setTyped(event.target.value); if (!event.target.value) patch({ search: "" }); }} onBlur={() => { if (typed.trim() !== filters.search) patch({ search: typed.trim() }); }} className={textInputClass()} data-testid="order-search" /></FormField></form>
        <Select label="Trạm" all="Mọi trạm" value={filters.locationId} onChange={(locationId) => patch({ locationId })} options={(locations.data ?? []).map((item) => [item.id, item.locationName])} />
        <Select label="Trạng thái đơn" all="Mọi trạng thái" value={filters.status} onChange={(status) => patch({ status })} options={Object.entries(ORDER_STATUS).map(([key, [, label]]) => [key, label])} />
        <Select label="Thanh toán" all="Mọi trạng thái" value={filters.paymentStatus} onChange={(paymentStatus) => patch({ paymentStatus })} options={Object.entries(PAYMENT_STATUS).map(([key, [, label]]) => [key, label])} />
        <Select label="Kênh bán" all="Kiosk và quầy" value={filters.channel} onChange={(channel) => patch({ channel })} options={Object.entries(CHANNEL)} />
        <FormField label="Từ ngày"><input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => patch({ from: event.target.value })} className={textInputClass()} /></FormField>
        <FormField label="Đến ngày"><input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => patch({ to: event.target.value })} className={textInputClass()} /></FormField>
        {filtered && <div className="flex items-end"><ActionButton kind="secondary" onClick={() => { setTyped(""); patch(BLANK); }}>Xóa bộ lọc</ActionButton></div>}
      </div>
    </Panel>
    {list.data && <p className="mb-3 text-sm text-[#385052]" data-testid="order-totals"><b>{list.data.total}</b> đơn, đã thu <b>{moneyText(list.data.collected)}</b> sau khi trừ hoàn tiền, đã giảm giá <b>{moneyText(list.data.discounts)}</b>.</p>}
    <Panel className="overflow-hidden">{list.isLoading || list.isError || !rows.length ? <QueryState loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} empty emptyTitle={filtered ? "Không có đơn nào khớp bộ lọc" : "Chưa có đơn rửa nào"} />
      : <div className="overflow-x-auto"><table className="w-full min-w-[960px] text-left text-xs"><thead><tr><th className="px-5 py-3">Đơn</th><th>Xe</th><th>Trạm</th><th>Dịch vụ</th><th className="text-right">Tổng tiền</th><th className="pl-6">Trạng thái đơn</th><th>Thanh toán</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}><td className="px-5 py-3"><b>{row.publicId}</b><span className="block text-[#687d81]">{formatTime(row.createdAt)}, {CHANNEL[row.channel].toLowerCase()}</span></td><td className="font-semibold">{row.plate ?? "Chưa có biển"}<span className="block font-normal text-[#687d81]">{row.vehicleTypeName ?? row.customerName}</span></td><td>{row.locationName}</td><td>{row.items.map((item) => item.name).join(", ")}</td>
          <td className="text-right tabular-nums"><b>{moneyText(row.totalAmount)}</b>{row.discountAmount > 0 && <span className="block text-[#687d81]">giảm {moneyText(row.discountAmount)}</span>}</td><td className="pl-6"><StatusTag value={ORDER_STATUS[row.status][0]} label={ORDER_STATUS[row.status][1]} /></td><td><StatusTag value={PAYMENT_STATUS[row.paymentStatus][0]} label={PAYMENT_STATUS[row.paymentStatus][1]} /></td>
          <td className="text-right"><ActionButton kind="quiet" onClick={() => setOpenId(row.id)} testId={`open-order-${row.id}`}>Xem</ActionButton></td></tr>)}</tbody></table></div>}</Panel>
    {pages > 1 && <nav aria-label="Phân trang" className="mt-3 flex items-center justify-end gap-3 text-sm"><ActionButton kind="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</ActionButton><span>Trang {page} trên {pages}</span><ActionButton kind="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sau</ActionButton></nav>}
    {openId !== null && <OrderDialog id={openId} onClose={() => setOpenId(null)} />}
  </Module>;
}

/** What each status means; the states come from the order itself, so there is nothing to configure. */
export function OrderStatusPage() {
  const table = (title: string, rows: Record<string, [string, string, string]>) => <Panel className="overflow-hidden"><h2 className="px-5 pt-4 text-sm font-semibold text-[#20383a]">{title}</h2><table className="w-full text-left text-sm"><tbody>{Object.entries(rows).map(([key, [tone, label, meaning]]) => <tr key={key}><td className="w-44 px-5 py-3"><StatusTag value={tone} label={label} /></td><td className="py-3 pr-5 text-[#385052]">{meaning}</td></tr>)}</tbody></table></Panel>;
  return <Module><PageHeading eyebrow="Cấu hình" title="Trạng thái đơn" description="Hệ thống tự suy ra trạng thái từ lượt rửa và giao dịch thật, nên không chỉnh tay." /><div className="space-y-4">{table("Đơn rửa", ORDER_STATUS)}{table("Thanh toán", PAYMENT_STATUS)}</div></Module>;
}
