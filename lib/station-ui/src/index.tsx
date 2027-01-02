import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getGetStationQueryKey,
  quoteVisitDiscount,
  serverMessage,
  useActOnStationSession,
  useApplyOperationVisitAction,
  useResolveStationTransfer,
  useSettleStationCredit,
  type OperationService,
  type Station,
  type StationCreditReason,
  type StationQueueEntry,
  type StationSessionActionAction,
} from "@workspace/api-client-react";

/** Live work of one station, the same in the management portal and the staff portal. */

type PricedService = Pick<OperationService, "price" | "pricingRules" | "vehicleTypes" | "modes">;
/** What the counter charges one vehicle, or null when the service is not sold for it. Same rule as the server. */
export function counterPrice(service: PricedService, vehicle: { type: string; vehicleTypeCode?: string | null }, mode: string): number | null {
  if (!service.vehicleTypes.some((type) => type === vehicle.type) || !service.modes.some((item) => item === mode)) return null;
  const own = service.pricingRules.filter((rule) => rule.vehicleType === vehicle.type && rule.mode === mode);
  if (vehicle.vehicleTypeCode && own.some((rule) => rule.vehicleTypeCode)) return own.find((rule) => rule.vehicleTypeCode === vehicle.vehicleTypeCode)?.price ?? null;
  return Number(own[0]?.price ?? service.price);
}

const VEHICLE: Record<string, string> = { motorcycle: "Xe máy", car: "Ô tô con", commercial: "Xe tải, xe thương mại" };
const STATE: Record<StationQueueEntry["state"], string> = { waiting: "Đang chờ", called: "Đã mời vào", washing: "Đang rửa", held: "Hai lần mời chưa vào" };
const REASON: Record<StationCreditReason, string> = {
  faulted: "Máy lỗi khi đang rửa",
  abandoned: "Đã trả tiền nhưng xe không vào rửa",
  late_payment: "Tiền đến sau khi lượt đã đóng",
  overpayment: "Khách trả dư",
  underpayment: "Khách chuyển thiếu, đơn chưa được xác nhận",
  duplicate_payment: "Khách trả hai lần",
};
const money = (value: number) => `${value.toLocaleString("vi-VN")} đ`;
const time = (value: string | null) => {
  if (!value) return "";
  const at = new Date(value);
  const clock = at.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? clock : `${clock} ngày ${at.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })}`;
};

const PANEL = "rounded-xl border border-[#dce7e3] bg-white p-4 text-[#385052] sm:p-5";
const INPUT = "min-h-10 rounded-lg border border-[#d5e1de] bg-white px-3 text-sm text-[#253e40] outline-none focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df]";
const BUTTON = {
  primary: "bg-[#176c70] text-white hover:bg-[#105b60]",
  secondary: "border border-[#cfddda] bg-white text-[#34504f] hover:bg-[#f3f8f6]",
  confirm: "bg-[#a34a35] text-white hover:bg-[#8b3d2b]",
};

/**
 * Discount of an order being made at the counter: the best open promotion by itself, or the code the customer brings.
 * `payload` goes into the order, so the server takes off exactly what was shown or refuses.
 */
export function useCounterDiscount(visitId: number | null, services: string[], enabled: boolean) {
  const [typed, setTyped] = useState("");
  const [code, setCode] = useState<{ visitId: number | null; value: string }>({ visitId: null, value: "" });
  const voucherCode = code.visitId === visitId ? code.value : "";
  const on = enabled && visitId !== null && services.length > 0;
  const quote = useQuery({
    queryKey: ["visit-discount", visitId, [...services].sort(), voucherCode], enabled: on, retry: false, staleTime: 15_000,
    queryFn: () => quoteVisitDiscount(visitId!, { services, voucherCode: voucherCode || null }),
  });
  const offer = on && !quote.isError ? quote.data ?? null : null;
  const payload = voucherCode && on ? { voucherCode } : offer?.promotion ? { promotionCode: offer.promotion.code } : {};
  const field = on ? <div className="mt-3 rounded-lg border border-[#dce7e3] bg-white p-3 text-sm text-[#385052]" data-testid="counter-discount">
    <div className="flex flex-wrap items-center gap-2">
      <input aria-label="Mã giảm giá" placeholder="Mã giảm giá của khách" maxLength={40} className={INPUT} value={typed} onChange={(event) => setTyped(event.target.value.toUpperCase())} data-testid="counter-voucher" />
      <button type="button" disabled={typed.trim().length < 4 || quote.isFetching} onClick={() => setCode({ visitId, value: typed.trim() })} className={`min-h-10 rounded-lg px-3.5 text-sm font-semibold disabled:opacity-50 ${BUTTON.secondary}`} data-testid="counter-voucher-apply">Dùng mã</button>
      {voucherCode && <button type="button" onClick={() => { setCode({ visitId, value: "" }); setTyped(""); }} className={`min-h-10 rounded-lg px-3.5 text-sm font-semibold ${BUTTON.secondary}`}>Bỏ mã</button>}
    </div>
    {quote.isError && <p role="alert" className="mt-2 text-sm text-[#934d40]">{serverMessage(quote.error) ?? "Chưa kiểm tra được khuyến mãi. Kiểm tra kết nối rồi thử lại."}</p>}
    {offer?.promotion && <p role="status" className="mt-2">{offer.promotion.name}: giảm {money(offer.discount)}, khách trả <b>{money(offer.total)}</b>.</p>}
  </div> : null;
  return { field, payload, total: offer?.promotion ? offer.total : null };
}

/** `ask` turns the first press into a question, for steps that cannot be taken back. */
function Button({ children, onPress, busy, kind = "secondary", ask }: { children: ReactNode; onPress: () => void; busy: boolean; kind?: "primary" | "secondary"; ask?: boolean }) {
  const [sure, setSure] = useState(false);
  return <button type="button" disabled={busy} onBlur={() => setSure(false)} onClick={() => { if (ask && !sure) { setSure(true); return; } setSure(false); onPress(); }}
    className={`min-h-10 rounded-lg px-3.5 text-sm font-semibold transition disabled:opacity-50 ${BUTTON[sure ? "confirm" : kind]}`}>{sure ? "Bấm lần nữa để xác nhận" : children}</button>;
}

function Row({ title, detail, children }: { title: ReactNode; detail: ReactNode; children?: ReactNode }) {
  return <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"><div className="min-w-[220px] flex-1"><p className="text-sm font-semibold text-[#20383a]">{title}</p><p className="mt-0.5 text-sm leading-5 text-[#617773]">{detail}</p></div>{children && <div className="flex flex-wrap gap-2">{children}</div>}</li>;
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return count ? <section className="mt-4 first:mt-0"><h3 className="text-sm font-semibold text-[#30494a]">{title} ({count})</h3><ul className="divide-y divide-[#e8efec]">{children}</ul></section> : null;
}

type Open = { id: string; kind: "refund" | "rewash" | "assign" | "dismiss" } | null;

export function StationLive({ station, stale = false, boardHref }: { station: Station; stale?: boolean; boardHref?: string }) {
  const cache = useQueryClient();
  const act = useActOnStationSession();
  const visitAction = useApplyOperationVisitAction();
  const settle = useSettleStationCredit();
  const resolve = useResolveStationTransfer();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState<Open>(null);
  const [text, setText] = useState("");
  const [paidBackIn, setPaidBackIn] = useState<"cash" | "qr">("cash");
  const busy = act.isPending || visitAction.isPending || settle.isPending || resolve.isPending;
  const queryKey = getGetStationQueryKey({ locationId: station.locationId });

  async function run(work: () => Promise<Station | null>, done: string) {
    setError("");
    setMessage("");
    try {
      const next = await work();
      if (next) cache.setQueryData<Station>(queryKey, next);
      setOpen(null);
      setText("");
      setMessage(done);
    } catch (reason) {
      setError(serverMessage(reason) ?? "Chưa thực hiện được. Kiểm tra kết nối rồi thử lại.");
    }
    await cache.invalidateQueries({ queryKey });
  }
  const session = (entry: StationQueueEntry, action: StationSessionActionAction, done: string) => run(async () => {
    await act.mutateAsync({ sessionId: entry.sessionId, data: { action } });
    return null;
  }, done);
  const start = (id: string, kind: NonNullable<Open>["kind"]) => { setOpen({ id, kind }); setText(""); setError(""); setMessage(""); };
  const packageName = (code: string) => station.packages.find((item) => item.code === code)?.name ?? code;

  const { attention, queue, singles } = station;
  const down = [...station.kiosks.map((item) => ({ key: `k${item.deviceId}`, name: item.name, status: item.status })),
    ...station.bays.filter((bay) => !bay.ownKiosk && bay.machineId).map((bay) => ({ key: bay.id, name: `Máy rửa ${bay.name}`, status: bay.machineStatus ?? "" }))]
    .filter((item) => item.status === "offline" || item.status === "error");
  const todo = attention.cash.length + attention.help.length + down.length + attention.credits.length + attention.transfers.length + attention.exits.length;
  const waiting = queue.entries.filter((entry) => entry.state === "waiting" || entry.state === "held");
  // One card per bay whatever way it sells; a bay with its own kiosk shows up from its running wash.
  const cards = [
    ...queue.bays.map((bay) => ({ id: bay.id, name: bay.name, stopped: bay.status === "stopped", shared: true, entry: queue.entries.find((item) => item.bayId === bay.id) })),
    ...station.bays.filter((bay) => bay.ownKiosk).map((bay) => ({ id: bay.id, name: bay.name, stopped: bay.status !== "active", shared: false, entry: singles.find((item) => item.bayId === bay.id) })),
  ];

  return <div className="space-y-4">
    {stale && <p role="alert" className="rounded-lg border border-[#efd0c9] bg-[#fff4f0] px-4 py-3 text-sm text-[#934d40]">Mất kết nối với máy chủ, số liệu bên dưới có thể đã cũ.</p>}
    {error && <p role="alert" className="rounded-lg border border-[#efd0c9] bg-[#fff4f0] px-4 py-3 text-sm text-[#934d40]">{error}</p>}
    {message && <p role="status" className="rounded-lg border border-[#c5e4d6] bg-[#f0f8f3] px-4 py-3 text-sm text-[#276e50]">{message}</p>}

    <section className={`${PANEL} ${todo ? "border-[#e6cf95]" : ""}`} aria-label="Cần xử lý" data-testid="station-attention">
      <h2 className="text-base font-semibold text-[#20383a]">Cần xử lý{todo ? ` (${todo})` : ""}</h2>
      {!todo && <p className="mt-1 text-sm text-[#617773]">Không có việc nào đang chờ.</p>}
      <div className="mt-3">
        <Group title="Khách chờ trả tiền mặt" count={attention.cash.length}>{attention.cash.map((item) => <Row key={item.visitId} title={`${item.plateNumber ?? item.visitCode}, ${money(item.amount)}`} detail={`Chọn trả tiền mặt lúc ${time(item.at)}. Kiosk chờ nhân viên xác nhận.`}>
          <Button kind="primary" ask busy={busy} onPress={() => void run(async () => { await visitAction.mutateAsync({ id: item.visitId, data: { action: "mark_paid" } }); return null; }, `Đã ghi nhận ${money(item.amount)}, kiosk tự chuyển bước.`)}>Đã nhận {money(item.amount)}</Button>
        </Row>)}</Group>
        <Group title="Khách bấm gọi hỗ trợ" count={attention.help.length}>{attention.help.map((item) => <Row key={item.id} title={item.message} detail={`Lúc ${time(item.at)}`} />)}</Group>
        <Group title="Thiết bị không hoạt động" count={down.length}>{down.map((item) => <Row key={item.key} title={item.name} detail={item.status === "error" ? "Thiết bị đang báo lỗi. Kiểm tra máy trước khi nhận xe." : "Mất kết nối. Kiểm tra nguồn điện và mạng."} />)}</Group>
        <Group title="Tiền còn nợ khách" count={attention.credits.length}>{attention.credits.map((credit) => {
          const form = open?.id === credit.id ? open.kind : null;
          return <Row key={credit.id} title={`${credit.plateNumber ?? credit.visitCode ?? credit.code}, ${money(credit.amount)}`} detail={`${REASON[credit.reason]}, ${time(credit.createdAt)}${credit.customerPhone ? `. Điện thoại ${credit.customerPhone}` : ""}`}>
            {form ? <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void run(() => settle.mutateAsync({ creditId: credit.id, data: { locationId: station.locationId, action: form as "refund" | "rewash", note: text.trim(), ...(form === "refund" ? { paidBackIn } : {}) } }), form === "refund" ? `Đã ghi nhận trả lại ${money(credit.amount)}.` : "Đã ghi nhận rửa bù."); }}>
              {form === "refund" && <select aria-label="Cách trả lại" className={INPUT} value={paidBackIn} onChange={(event) => setPaidBackIn(event.target.value as "cash" | "qr")}><option value="cash">Tiền mặt trong két</option><option value="qr">Đã chuyển khoản</option></select>}
              <input autoFocus aria-label="Ghi chú" className={INPUT} placeholder="Ghi chú, từ 3 ký tự" maxLength={200} value={text} onChange={(event) => setText(event.target.value)} />
              <button type="submit" disabled={busy || text.trim().length < 3} className={`min-h-10 rounded-lg px-3.5 text-sm font-semibold disabled:opacity-50 ${BUTTON.primary}`}>{form === "refund" ? "Ghi nhận đã trả" : "Ghi nhận rửa bù"}</button>
              <Button busy={busy} onPress={() => setOpen(null)}>Đóng</Button>
            </form> : <><Button busy={busy} onPress={() => start(credit.id, "refund")}>Trả lại tiền</Button><Button busy={busy} onPress={() => start(credit.id, "rewash")}>Rửa bù</Button></>}
          </Row>;
        })}</Group>
        <Group title="Chuyển khoản chưa rõ của lượt nào" count={attention.transfers.length}>{attention.transfers.map((item) => {
          const form = open?.id === item.id ? open.kind : null;
          return <Row key={item.id} title={money(item.amount)} detail={`Nội dung: ${item.content || "để trống"}, nhận lúc ${time(item.receivedAt)}`}>
            {form ? <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void run(() => resolve.mutateAsync({ transferId: item.id, data: { locationId: station.locationId, action: form as "assign" | "dismiss", ...(form === "assign" ? { visitCode: text.trim() } : { note: text.trim() }) } }), form === "assign" ? `Đã gắn khoản chuyển vào ${text.trim().toUpperCase()}.` : "Đã bỏ qua khoản chuyển này."); }}>
              <input autoFocus aria-label={form === "assign" ? "Mã lượt" : "Lý do bỏ qua"} className={INPUT} placeholder={form === "assign" ? "Mã lượt, ví dụ WC123" : "Lý do, từ 3 ký tự"} maxLength={form === "assign" ? 20 : 200} value={text} onChange={(event) => setText(event.target.value)} />
              <button type="submit" disabled={busy || text.trim().length < (form === "assign" ? 1 : 3)} className={`min-h-10 rounded-lg px-3.5 text-sm font-semibold disabled:opacity-50 ${BUTTON.primary}`}>{form === "assign" ? "Gắn vào lượt" : "Bỏ qua khoản này"}</button>
              <Button busy={busy} onPress={() => setOpen(null)}>Đóng</Button>
            </form> : <><Button busy={busy} onPress={() => start(item.id, "assign")}>Gắn vào lượt</Button><Button busy={busy} onPress={() => start(item.id, "dismiss")}>Không phải tiền rửa xe</Button></>}
          </Row>;
        })}</Group>
        <Group title="Xe rời trạm khi chưa xong" count={attention.exits.length}>{attention.exits.map((item) => <Row key={item.id} title={item.message} detail={`Camera ghi lúc ${time(item.at)}`} />)}</Group>
      </div>
    </section>

    <section className={PANEL} aria-label="Khoang rửa">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold text-[#20383a]">Khoang rửa</h2>{boardHref && queue.bays.length > 0 && <a className="text-sm font-semibold text-[#176c70] underline" href={boardHref} target="_blank" rel="noreferrer">Mở bảng gọi số</a>}</div>
      {cards.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{cards.map(({ id, name, stopped, shared, entry }) => <div key={id} className={`flex flex-col gap-2 rounded-xl border p-4 ${entry?.state === "called" ? "border-[#e3c25a] bg-[#fffaf0]" : entry ? "border-[#b9d8d1] bg-[#f4faf8]" : "border-[#e2ebe7]"}`}>
        <div className="flex items-center justify-between gap-2 text-sm"><strong className="text-[#20383a]">{name}</strong><span className="text-[#617773]">{entry ? (entry.state === "called" && !shared ? "Đã trả tiền, chờ xe vào" : STATE[entry.state]) : stopped ? "Tạm ngưng" : "Đang trống"}</span></div>
        {entry && <>
          <p className="text-2xl font-semibold tabular-nums text-[#20383a]">{entry.ticket && <span className="mr-3">{entry.ticket}</span>}<span className={entry.ticket ? "text-lg font-medium" : ""}>{entry.plateNumber ?? "Chưa rõ biển số"}</span></p>
          <p className="text-sm text-[#617773]">{packageName(entry.packageId)}, {entry.state === "washing" ? `bắt đầu lúc ${time(entry.startedAt)}` : `${shared ? "mời" : "trả tiền"} lúc ${time(entry.calledAt)}`}</p>
          <div className="mt-auto flex flex-wrap gap-2 pt-1">{entry.state === "called"
            ? <><Button kind="primary" busy={busy} onPress={() => void session(entry, "start", `${name} bắt đầu rửa.`)}>Xe đã vào, bắt đầu rửa</Button>
              {shared ? <Button ask busy={busy} onPress={() => void session(entry, "skip", "Đã mời xe kế tiếp.")}>Xe chưa vào, mời xe kế tiếp</Button> : <Button ask busy={busy} onPress={() => void session(entry, "fault", "Đã báo lỗi, tiền của khách chuyển sang mục Tiền còn nợ khách.")}>Máy lỗi</Button>}</>
            : <><Button kind="primary" ask busy={busy} onPress={() => void session(entry, "complete", `${name} đã xong.`)}>Rửa xong, xe đã ra</Button><Button ask busy={busy} onPress={() => void session(entry, "fault", "Đã báo lỗi, tiền của khách chuyển sang mục Tiền còn nợ khách.")}>Máy lỗi</Button></>}</div>
        </>}
      </div>)}</div> : <p className="text-sm text-[#617773]">Trạm chưa có khoang nào gắn kiosk hoặc nhận xe từ hàng chờ chung.</p>}
      {queue.bays.length > 0 && <><h3 className="mb-1 mt-5 text-sm font-semibold text-[#30494a]">Xe đang chờ ({waiting.length})</h3>
        {waiting.length ? <ul className="divide-y divide-[#e8efec]">{waiting.map((entry) => <li key={entry.sessionId} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 text-sm">
          <strong className="w-14 text-base tabular-nums text-[#20383a]">{entry.ticket}</strong><span className="w-24 font-medium">{entry.plateNumber ?? "Chưa rõ"}</span><span>{VEHICLE[entry.vehicleType]}</span><span>{packageName(entry.packageId)}</span>
          <span className="ml-auto text-[#617773]">{entry.state === "held" ? STATE.held : entry.etaMinutes ? `Khoảng ${entry.etaMinutes} phút` : "Chưa có khoang phù hợp"}</span>
          <Button busy={busy} onPress={() => void session(entry, "recall", `${entry.ticket} được mời trước.`)}>{entry.state === "held" ? "Xếp lại, mời trước" : "Đưa lên đầu"}</Button>
        </li>)}</ul> : <p className="text-sm text-[#617773]">Không có xe chờ.</p>}</>}
    </section>
  </div>;
}
