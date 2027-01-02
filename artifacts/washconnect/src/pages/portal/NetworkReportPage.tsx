import { useState, type ReactNode } from "react";
import { getGetNetworkReportQueryKey, getListPartnersQueryKey, useGetNetworkReport, useListPartners, type NetworkOperations } from "@workspace/api-client-react";
import { ActionButton, FormField, Module, PageHeading, Panel, QueryState, StatusTag, textInputClass, isSuperAdmin, usePortalAuth } from "@/components/portal/PortalPrimitives";
import { csvDownload } from "../modules/shared-utils";
import { moneyText } from "./StationServicesPage";

const GROUP: Record<string, string> = { two_wheel: "Xe hai bánh", four_wheel: "Ô tô", other: "Xe khác", unknown: "Chưa ghi loại xe" };
const PAYMENT: Record<string, [string, string]> = { paid: ["paid", "Thành công"], pending: ["pending", "Chưa thanh toán"], processing: ["pending", "Đang xử lý"], failed: ["error", "Không thành công"], refunded: ["refunded", "Đã hoàn tiền"], partially_refunded: ["refunded", "Hoàn một phần"] };
const STATE: Record<string, [string, string]> = { operating: ["active", "Đang hoạt động"], offline: ["error", "Mất kết nối"], inactive: ["neutral", "Chưa hoạt động"] };
const day = (ago: number) => new Date(Date.now() + 7 * 3600_000 - ago * 86_400_000).toISOString().slice(0, 10);
const minutes = (seconds: number | null) => seconds === null ? "Chưa có" : seconds < 60 ? `${seconds} giây` : `${Math.round(seconds / 60)} phút`;
const percent = (value: number | null) => value === null ? "Chưa có" : `${value.toLocaleString("vi-VN")}%`;
const HEADERS = ["Lượt rửa", "Giá trị lượt rửa", "Giảm giá", "Thực thu", "Hoàn tiền", "Chờ trung bình", "Rửa trung bình", "Khách mới", "Khách quay lại", "Máy rửa xe", "Máy ngừng"];
const cells = (row: NetworkOperations) => [row.washes.toLocaleString("vi-VN"), moneyText(row.value), moneyText(row.discount), moneyText(row.netCollected), moneyText(row.refunds), minutes(row.waitSeconds), minutes(row.serviceSeconds), String(row.newCustomers), String(row.returningCustomers), percent(row.utilizationPercent), percent(row.downtimePercent)];
const raw = (row: NetworkOperations) => [row.washes, row.value, row.discount, row.netCollected, row.refunds, row.waitSeconds, row.serviceSeconds, row.newCustomers, row.returningCustomers, row.utilizationPercent, row.downtimePercent];

const Tile = ({ label, value, note }: { label: string; value: ReactNode; note: string }) => <Panel className="p-4"><p className="text-xs text-[#617773]">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-[#173639]">{value}</p><p className="mt-1 text-xs text-[#687d81]">{note}</p></Panel>;
function Table({ title, heads, rows, empty }: { title: string; heads: string[]; rows: Array<{ key: string; cells: ReactNode[] }>; empty: string }) {
  return <Panel className="overflow-hidden"><h2 className="px-5 py-4 text-sm font-semibold">{title}</h2>{rows.length ? <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr>{heads.map((head, index) => <th key={head} className={index ? "whitespace-nowrap px-3 py-3 text-right" : "px-5 py-3"}>{head}</th>)}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row.key}>{row.cells.map((cell, index) => <td key={heads[index]} className={index ? "whitespace-nowrap px-3 py-3 text-right tabular-nums" : "min-w-44 px-5 py-3 font-medium"}>{cell}</td>)}</tr>)}</tbody></table></div> : <p className="px-5 pb-5 text-xs text-[#687d81]">{empty}</p>}</Panel>;
}

export function NetworkReportPage() {
  const { auth } = usePortalAuth(), admin = isSuperAdmin(auth);
  const [from, setFrom] = useState(day(29)), [to, setTo] = useState(day(0)), [partnerId, setPartnerId] = useState("");
  const params = { from, to, ...(partnerId ? { partnerId } : {}) }, valid = Boolean(from && to && from <= to);
  const partners = useListPartners({ query: { queryKey: getListPartnersQueryKey(), enabled: admin } });
  const query = useGetNetworkReport(params, { query: { queryKey: getGetNetworkReportQueryKey(params), enabled: valid, placeholderData: (previous) => previous } }), report = query.data;
  const download = () => report && csvDownload(`van-hanh-${from}-${to}.csv`, [["Cấp", "Tên", "Đối tác", ...HEADERS.map((head) => head.endsWith("trung bình") ? `${head} (giây)` : head.startsWith("Máy") ? `${head} (%)` : head)],
    ...report.partners.map((row) => ["Đối tác", row.name, row.name, ...raw(row.operations)]), ...report.stations.map((row) => ["Trạm", row.name, row.partnerName, ...raw(row.operations)])]);
  return <Module>
    <PageHeading eyebrow="Báo cáo" title={admin ? "Vận hành toàn mạng lưới" : "Vận hành các trạm"} description="Kết nối hiện tại của mạng lưới và kết quả vận hành trong khoảng ngày đã chọn, theo giờ Việt Nam." action={<ActionButton kind="secondary" disabled={!report} onClick={download} testId="button-network-csv">Tải CSV</ActionButton>} />
    <Panel className="mb-4 grid gap-3 p-4 sm:grid-cols-3">
      <FormField label="Từ ngày"><input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} className={textInputClass()} /></FormField>
      <FormField label="Đến ngày" hint="Tối đa 366 ngày."><input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} className={textInputClass()} /></FormField>
      {admin && <FormField label="Đối tác"><select value={partnerId} onChange={(event) => setPartnerId(event.target.value)} className={textInputClass()} data-testid="network-partner"><option value="">Tất cả đối tác</option>{(partners.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.partnerName}</option>)}</select></FormField>}
    </Panel>
    {!report ? <Panel><QueryState loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} empty={!valid} emptyTitle="Hãy chọn khoảng ngày hợp lệ" /></Panel> : <div className="space-y-4" data-testid="network-report">
      {query.isError && <QueryState loading={false} error={query.error} onRetry={() => void query.refetch()} />}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Đối tác đang hoạt động" value={`${report.overview.activePartners} / ${report.overview.partners}`} note="Trong phạm vi bộ lọc" />
        <Tile label="Trạm đang hoạt động" value={`${report.overview.stations.operating} / ${report.overview.stations.total}`} note={`${report.overview.stations.offline} mất kết nối, ${report.overview.stations.inactive} chưa hoạt động`} />
        <Tile label="Kiosk đang kết nối" value={`${report.overview.kiosks.online} / ${report.overview.kiosks.total}`} note={`${report.overview.kiosks.offline} mất kết nối`} />
        <Tile label="Máy rửa đang kết nối" value={`${report.overview.machines.online} / ${report.overview.machines.total}`} note={`${report.overview.machines.offline} mất kết nối`} />
        <Tile label="Lượt rửa hoàn tất" value={report.total.washes.toLocaleString("vi-VN")} note={`Giá trị ${moneyText(report.total.value)}, đã trừ giảm giá ${moneyText(report.total.discount)}`} />
        <Tile label="Thực thu" value={moneyText(report.total.netCollected)} note={`Đã trừ hoàn tiền ${moneyText(report.total.refunds)}`} />
        <Tile label="Chờ và rửa trung bình" value={`${minutes(report.total.waitSeconds)} / ${minutes(report.total.serviceSeconds)}`} note="Chờ tính từ lúc trả tiền tới lúc mời vào khoang" />
        <Tile label="Khách mới / quay lại" value={`${report.total.newCustomers} / ${report.total.returningCustomers}`} note="Khách chưa có hồ sơ được tính theo biển số" />
        <Tile label="Thời gian máy rửa xe" value={percent(report.total.utilizationPercent)} note="Trên toàn bộ thời gian, tính 24 giờ mỗi ngày" />
        <Tile label="Thời gian máy ngừng" value={percent(report.total.downtimePercent)} note="Mất kết nối, báo lỗi hoặc dừng khẩn cấp" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Table title="Theo loại xe" heads={["Loại xe", "Lượt", "Giá trị"]} empty="Chưa có lượt rửa nào." rows={report.vehicles.map((row) => ({ key: `${row.group}-${row.typeCode}`, cells: [row.typeName ? `${row.typeName} (${GROUP[row.group]!.toLowerCase()})` : GROUP[row.group], row.washes, moneyText(row.value)] }))} />
        <Table title="Theo dịch vụ" heads={["Dịch vụ", "Lượt", "Giá trị"]} empty="Chưa có dịch vụ nào." rows={report.services.map((row) => ({ key: row.code, cells: [row.name, row.washes, moneyText(row.value)] }))} />
        <Table title="Thanh toán của các đơn tạo trong kỳ" heads={["Tình trạng", "Đơn", "Số tiền"]} empty="Chưa có đơn nào." rows={report.payments.map((row) => ({ key: row.status, cells: [<StatusTag value={PAYMENT[row.status]![0]} label={PAYMENT[row.status]![1]} />, row.orders, moneyText(row.amount)] }))} />
      </div>
      {admin && <Table title="Theo đối tác" heads={["Đối tác", "Trạm", ...HEADERS]} empty="Chưa có đối tác nào." rows={report.partners.map((row) => ({ key: row.partnerId ?? "none", cells: [row.name, row.stations, ...cells(row.operations)] }))} />}
      <Table title="Theo trạm" heads={["Trạm", "Tình trạng", ...HEADERS]} empty="Chưa có trạm nào." rows={report.stations.map((row) => ({ key: String(row.branchId), cells: [<>{row.name}{admin && <span className="block font-normal text-[#687d81]">{row.partnerName ?? "Chưa có đối tác"}</span>}</>, <StatusTag value={STATE[row.state]![0]} label={STATE[row.state]![1]} />, ...cells(row.operations)] }))} />
    </div>}
  </Module>;
}
