import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useClerk } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCustomerPortalProfileQueryKey, getListCustomerPortalVehiclesQueryKey,
  getListCustomerPortalBusinessesQueryKey, getGetCustomerPortalCatalogQueryKey,
  useGetCustomerPortalCatalog, useGetCustomerPortalProfile,
  useCreateCustomerPortalProfile, useUpdateCustomerPortalProfile, useListCustomerPortalVehicles,
  useCreateCustomerPortalVehicle, useUpdateCustomerPortalVehicle, useShareCustomerPortalVehicle,
  useListCustomerPortalBusinesses, useCreateCustomerPortalBusiness,
} from "@workspace/api-client-react";
import type { CustomerPortalVehicle } from "@workspace/api-client-react";
import { ArrowLeft, ArrowRight, Building2, CarFront, ChevronRight, CircleUserRound, Droplets, LogOut, Plus, ShieldCheck, Users, WalletCards } from "lucide-react";
import { basePath } from "@/auth/clerk";

type Props = { page?: "home" | "vehicles" | "businesses" };
const inputClass = "mt-1.5 w-full rounded-xl border border-[#d8d3c5] bg-[#fffdf8] px-3.5 py-3 text-sm text-[#25383c] outline-none transition focus:border-[#397667] focus:ring-2 focus:ring-[#397667]/15";
const btnPrimary = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#28685b] px-4 py-2.5 text-sm font-bold text-[#fffdf8] transition hover:bg-[#1f574b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#28685b] disabled:cursor-not-allowed disabled:opacity-50";
const btnQuiet = "inline-flex items-center justify-center gap-2 rounded-xl border border-[#d8d3c5] bg-[#fffdf8] px-4 py-2.5 text-sm font-semibold text-[#30474a] transition hover:bg-[#f2efe5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#28685b]";
const panel = "rounded-2xl border border-[#dfdacd] bg-[#fffdf8] shadow-[0_8px_28px_rgba(61,66,52,.045)]";
const asMessage = (error: unknown) => {
  if (error instanceof Error) {
    const data = (error as Error & { data?: unknown }).data;
    return `${error.message}${data ? ` ${JSON.stringify(data)}` : ""}`;
  }
  return String(error ?? "");
};
const fmtDate = (value?: string | null) => value ? new Date(value).toLocaleDateString("vi-VN", { year: "numeric", month: "short", day: "numeric" }) : "—";
const money = (value: number) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value);
const relationLabel = (value: string) => ({ owner: "Chủ xe", user: "Người sử dụng", driver: "Tài xế", payer: "Người thanh toán" }[value.toLowerCase()] ?? value);
const vehicleLabel = (value: string) => ({ car: "Ô tô", motorcycle: "Xe máy", commercial: "Xe thương mại" }[value.toLowerCase()] ?? value);
const washModeLabel = (value: string) => ({ manual: "Rửa thủ công", self: "Tự phục vụ", automatic: "Tự động" }[value.toLowerCase()] ?? value);
/** A wash still going on: the page follows it closely so the app moves together with the station. */
const isOpenWash = (visit: { status: string }) => !["exited", "handed", "cancelled"].includes(visit.status);
const statusLabel = (value: string) => ({ active: "Đang hiệu lực", exhausted: "Đã dùng hết", expired: "Đã hết hạn", suspended: "Tạm khóa", waiting: "Đang chờ", washing: "Đang rửa", exited: "Đã rửa xong", handed: "Đã bàn giao", completed: "Hoàn tất", cancelled: "Đã hủy" }[value.toLowerCase()] ?? value);
const tierLabel = (value: string) => ({ member: "Thành viên", bronze: "Đồng", silver: "Bạc", gold: "Vàng", platinum: "Bạch kim" }[value.toLowerCase()] ?? value);
const transactionLabel = (value: string) => ({ topup: "Nạp tiền", wash: "Thanh toán rửa xe", refund: "Hoàn tiền", adjustment: "Điều chỉnh số dư" }[value.toLowerCase()] ?? value);

function Field({ label, name, defaultValue, type = "text", required = false, testId }: { label: string; name: string; defaultValue?: string; type?: string; required?: boolean; testId?: string }) {
  return <label className="block text-xs font-semibold text-[#526264]">{label}<input className={inputClass} name={name} type={type} defaultValue={defaultValue} required={required} data-testid={testId ?? `input-${name}`} /></label>;
}
function SelectField({ label, name, values, testId }: { label: string; name: string; values: [string, string][]; testId?: string }) {
  return <label className="block text-xs font-semibold text-[#526264]">{label}<select name={name} className={inputClass} data-testid={testId ?? `select-${name}`}>{values.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>;
}
function Notice({ children, tone = "success" }: { children: ReactNode; tone?: "success" | "error" | "info" }) {
  return <div role={tone === "error" ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-sm ${tone === "error" ? "border-[#e4b9ad] bg-[#fff2ed] text-[#813b2d]" : tone === "info" ? "border-[#d6cfb8] bg-[#f7f2e3] text-[#635c45]" : "border-[#bdd8cb] bg-[#eef7f0] text-[#28604e]"}`} data-testid={`status-${tone}`}>{children}</div>;
}
function Loading({ label = "Đang tải tài khoản" }: { label?: string }) {
  return <div className="mx-auto max-w-6xl px-5 py-12" role="status" data-testid="status-loading"><div className="h-8 w-52 animate-pulse rounded-lg bg-[#dcd8cb]" /><div className="mt-7 grid gap-4 md:grid-cols-3"><div className="h-32 animate-pulse rounded-2xl bg-[#e5e1d6]" /><div className="h-32 animate-pulse rounded-2xl bg-[#e5e1d6]" /><div className="h-32 animate-pulse rounded-2xl bg-[#e5e1d6]" /></div><p className="sr-only">{label}</p></div>;
}

function CustomerFrame({ children, active }: { children: ReactNode; active: string }) {
  const [, setLocation] = useLocation();
  const { signOut } = useClerk();
  const isDev = import.meta.env.DEV && sessionStorage.getItem("washconnect-dev-portal") === "customer";
  const leave = () => {
    if (isDev) { sessionStorage.removeItem("washconnect-dev-portal"); setLocation("/"); }
    else void signOut({ redirectUrl: basePath || "/" });
  };
  const nav = [{ to: "/customer", label: "Tổng quan", icon: CircleUserRound }, { to: "/customer/vehicles", label: "Phương tiện", icon: CarFront }, { to: "/customer/businesses", label: "Doanh nghiệp", icon: Building2 }];
  return <div className="min-h-[100dvh] bg-[#f2f0e7] text-[#263b3d]">
    <header className="sticky top-0 z-30 border-b border-[#d9d5c8] bg-[#f9f7f0]/95 backdrop-blur">
      {isDev && <div className="flex items-center justify-between border-b border-[#d7cba7] bg-[#f4edda] px-4 py-2 text-[11px] text-[#65593b]"><span>Quyền truy cập môi trường phát triển · không cần đăng nhập</span><button className="font-bold underline underline-offset-2" onClick={() => setLocation("/")} data-testid="button-change-portal">Chọn cổng khác</button></div>}
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-7">
        <Link href="/customer" className="flex shrink-0 items-center gap-2.5" data-testid="link-customer-home"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#28685b] text-[#f8f3e6]"><Droplets size={18} /></span><span className="leading-none"><span className="block text-[9px] font-bold uppercase tracking-[.19em] text-[#75837e]">Tài khoản khách hàng</span><span className="sw-display text-[17px] font-extrabold tracking-[-.04em]">SMART<span className="text-[#397667]">WASH</span></span></span></Link>
        <nav aria-label="Điều hướng cổng khách hàng" className="flex items-center gap-1">{nav.map(({ to, label, icon: Icon }) => <Link href={to} key={to} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition sm:text-sm ${active === to ? "bg-[#e5ebe2] text-[#245c50]" : "text-[#63716f] hover:bg-[#eeece3]"}`} data-testid={`nav-${to.slice(1).replace("/", "-")}`}><Icon size={15} /><span className="hidden sm:inline">{label}</span></Link>)}</nav>
        <button onClick={leave} className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold text-[#697674] hover:bg-[#ece9df]" data-testid="button-customer-signout"><LogOut size={15} /><span className="hidden sm:inline">{isDev ? "Thoát" : "Đăng xuất"}</span></button>
      </div>
    </header>
    <main className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-7 sm:pt-11">{children}</main>
  </div>;
}

function CustomerOnboarding() {
  const create = useCreateCustomerPortalProfile();
  const cache = useQueryClient();
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    create.mutate({ data: { name: String(form.get("name")), phone: String(form.get("phone")) } }, {
      onSuccess: () => { void cache.invalidateQueries({ queryKey: getGetCustomerPortalProfileQueryKey() }); },
    });
  };
  return <CustomerFrame active="/customer"><div className="mx-auto max-w-2xl py-5 sm:py-12">
    <div className={`${panel} overflow-hidden`}>
      <div className="bg-[#214d48] px-7 py-8 text-[#f9f5e9] sm:px-10"><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#b7d6c6]">Hồ sơ SmartWash của bạn</p><h1 className="sw-display mt-3 text-3xl font-bold tracking-[-.04em] sm:text-4xl">Một hồ sơ, mọi lượt rửa.</h1><p className="mt-3 max-w-lg text-sm leading-6 text-[#d5e2d8]">Tạo hồ sơ khách hàng một lần. Phương tiện và lịch sử rửa xe sẽ theo bạn trên toàn mạng lưới.</p></div>
      <form onSubmit={onSubmit} className="grid gap-4 p-6 sm:grid-cols-2 sm:p-9" data-testid="form-customer-onboarding">
        <Field label="Họ và tên" name="name" required /><Field label="Số điện thoại" name="phone" type="tel" required />
        {create.isError && <div className="sm:col-span-2"><Notice tone="error">{asMessage(create.error)}</Notice></div>}
        {create.isSuccess && <div className="sm:col-span-2"><Notice>Đã tạo hồ sơ. Tài khoản của bạn đã sẵn sàng.</Notice></div>}
        <div className="sm:col-span-2"><button className={btnPrimary} disabled={create.isPending} data-testid="button-create-profile">{create.isPending ? "Đang tạo hồ sơ…" : "Tạo hồ sơ khách hàng"}<ArrowRight size={16} /></button></div>
      </form>
    </div>
    <p className="mt-5 flex items-center gap-2 text-xs text-[#76817b]"><ShieldCheck size={15} /> Hồ sơ chỉ được chia sẻ với các điểm rửa SmartWash và doanh nghiệp bạn tham gia.</p>
  </div></CustomerFrame>;
}

function CustomerOverview() {
  const query = useGetCustomerPortalProfile({ query: { retry: false, queryKey: getGetCustomerPortalProfileQueryKey(), refetchInterval: (result) => result.state.data?.recentVisits.some(isOpenWash) ? 5000 : 30000 } });
  const catalog = useGetCustomerPortalCatalog({ query: { queryKey: getGetCustomerPortalCatalogQueryKey(), retry: false } });
  const update = useUpdateCustomerPortalProfile();
  const cache = useQueryClient();
  const [edit, setEdit] = useState(false);
  const msg = asMessage(query.error);
  if (query.isLoading) return <CustomerFrame active="/customer"><Loading /></CustomerFrame>;
  if (query.isError && msg.includes("CUSTOMER_PROFILE_REQUIRED")) return <CustomerOnboarding />;
  if (query.isError && msg.includes("CUSTOMER_ACCOUNT_MERGED")) return <CustomerFrame active="/customer">
    <section className={`${panel} mx-auto max-w-3xl border-[#d6cfb8] p-6 sm:p-9`} data-testid="status-customer-account-merged">
      <span className="grid h-12 w-12 place-items-center rounded-xl bg-[#f7f2e3] text-[#806b34]"><ShieldCheck size={22} /></span>
      <p className="mt-5 text-[10px] font-bold uppercase tracking-[.17em] text-[#806b34]">HỒ SƠ ĐÃ ĐƯỢC HỢP NHẤT</p>
      <h1 className="sw-display mt-2 text-2xl font-bold">Dùng tài khoản được giữ lại</h1>
      <p className="mt-2 text-sm leading-6 text-[#687671]">Danh tính đăng nhập này đã được gỡ khỏi hồ sơ khi hai hồ sơ khách hàng được gộp. Hãy đăng xuất và đăng nhập bằng tài khoản được giữ lại. Nếu bạn không còn truy cập được tài khoản đó, liên hệ bộ phận hỗ trợ để xác minh quyền sở hữu trước khi tạo hồ sơ mới.</p>
    </section>
  </CustomerFrame>;
  if (query.isError || !query.data) return <CustomerFrame active="/customer"><div className="mx-auto max-w-3xl py-12"><Notice tone="error">Không thể tải hồ sơ khách hàng. {msg}<button onClick={() => void query.refetch()} className="ml-2 font-bold underline" data-testid="button-retry-profile">Thử lại</button></Notice></div></CustomerFrame>;
  const { profile, vehicles, businesses, recentVisits, packages, walletTransactions } = query.data;
  const submitProfile = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const d = new FormData(e.currentTarget);
    update.mutate({ data: { name: String(d.get("name")), phone: String(d.get("phone")) } }, {
      onSuccess: () => { setEdit(false); void cache.invalidateQueries({ queryKey: getGetCustomerPortalProfileQueryKey() }); },
    });
  };
  return <CustomerFrame active="/customer">
    <div className="sw-enter flex flex-col justify-between gap-5 border-b border-[#d8d4c8] pb-7 sm:flex-row sm:items-end">
      <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#74827c]">Tài khoản khách hàng / {profile.customerType === "business" ? "doanh nghiệp" : "cá nhân"}</p><h1 className="sw-display mt-2 text-4xl font-extrabold tracking-[-.055em] sm:text-5xl" data-testid="text-customer-name">Xin chào, {profile.name.split(" ")[0]}.</h1><p className="mt-3 text-sm text-[#6a7774]">Mọi thông tin chăm sóc xe của bạn, gói gọn tại đây.</p></div>
      <button className={btnQuiet} onClick={() => setEdit((v) => !v)} data-testid="button-edit-profile"><CircleUserRound size={16} />{edit ? "Đóng hồ sơ" : "Sửa hồ sơ"}</button>
    </div>
    {edit && <form onSubmit={submitProfile} className={`${panel} mt-5 grid gap-4 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end`} data-testid="form-edit-profile"><Field label="Họ và tên" name="name" defaultValue={profile.name} required /><Field label="Số điện thoại" name="phone" defaultValue={profile.phone} required /><button disabled={update.isPending} className={btnPrimary} data-testid="button-save-profile">{update.isPending ? "Đang lưu…" : "Lưu thay đổi"}</button>{update.isError && <div className="sm:col-span-3"><Notice tone="error">{asMessage(update.error)}</Notice></div>}{update.isSuccess && <div className="sm:col-span-3"><Notice>Đã cập nhật hồ sơ.</Notice></div>}</form>}
    <section className="mt-7 grid gap-4 md:grid-cols-[1.15fr_.85fr]">
      <div className="relative overflow-hidden rounded-[1.6rem] bg-[#244e48] p-6 text-[#f8f4e9] sm:p-8"><div className="absolute -right-8 -top-16 h-64 w-64 rounded-full border border-white/10" /><div className="absolute -right-1 -top-9 h-48 w-48 rounded-full border border-white/10" /><p className="relative text-[10px] font-bold uppercase tracking-[.18em] text-[#b8d5c7]">Hạng thành viên</p><div className="relative mt-6 flex items-end justify-between gap-3"><div><h2 className="sw-display text-3xl font-bold">{tierLabel(profile.membershipTier || "member")}</h2><p className="mt-2 text-sm text-[#d0e0d7]">Tham gia từ {fmtDate(profile.createdAt)}</p></div><span className="rounded-full border border-[#aacdbd]/50 px-3 py-1 text-xs font-semibold">Mạng lưới SmartWash</span></div><div className="relative mt-8 grid grid-cols-2 gap-4 border-t border-white/15 pt-5"><div><p className="text-xs text-[#b7d1c5]">Số dư ví</p><p className="sw-mono mt-1 text-lg font-bold" data-testid="value-wallet-balance">{money(profile.walletBalance)}</p></div><div><p className="text-xs text-[#b7d1c5]">Điểm tích lũy</p><p className="sw-mono mt-1 text-lg font-bold" data-testid="value-loyalty-points">{profile.points.toLocaleString("vi-VN")}</p></div></div></div>
      <div className={`${panel} p-6`}><div className="flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#7d8984]">Phương tiện của bạn</p><p className="sw-display mt-2 text-2xl font-bold">{vehicles.length} phương tiện</p></div><span className="grid h-11 w-11 place-items-center rounded-xl bg-[#e8eee6] text-[#347365]"><CarFront size={20} /></span></div><div className="mt-5 space-y-2">{vehicles.slice(0, 2).map(v => <div key={v.id} className="flex items-center justify-between border-t border-[#e8e4d8] py-3" data-testid={`row-overview-vehicle-${v.id}`}><div><p className="sw-mono text-sm font-bold tracking-wide">{v.plateNumber}</p><p className="text-xs text-[#76817b]">{[v.brand, v.model].filter(Boolean).join(" ") || vehicleLabel(v.vehicleType)}</p></div><span className="text-xs text-[#77837e]">{v.totalVisits} lượt rửa</span></div>)}</div><Link className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-[#28685b]" href="/customer/vehicles" data-testid="link-manage-vehicles">Quản lý phương tiện <ChevronRight size={15} /></Link></div>
    </section>
    <section className="mt-7 grid gap-5 lg:grid-cols-[1.25fr_.75fr]">
      <div className={`${panel} p-5 sm:p-6`}><div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#7d8984]">HOẠT ĐỘNG GẦN ĐÂY</p><h2 className="sw-display mt-1 text-2xl font-bold">Lịch sử rửa xe</h2></div><WalletCards size={20} className="text-[#397667]" /></div>
        {recentVisits.length ? <div className="mt-4 divide-y divide-[#e8e4d8]">{recentVisits.slice(0, 5).map(v => <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid={`row-wash-visit-${v.id}`}><div><p className="font-semibold">{v.branchName}</p><p className="mt-1 text-xs text-[#7a8580]">{v.plateNumber} · {washModeLabel(v.washMode)} · {fmtDate(v.arrivedAt)}</p></div><div className="text-right"><p className="sw-mono text-sm font-bold">{money(v.totalAmount)}</p><p className="text-[10px] text-[#7a8580]">{statusLabel(v.status)}</p>{v.trackId && <a href={`/washconnect/kiosk/theo-doi.html#${v.trackId}`} className="mt-1 inline-block text-xs font-bold text-[#28685b] underline" data-testid={`link-track-wash-${v.id}`}>{isOpenWash(v) ? "Theo dõi lượt rửa" : "Xem biên nhận"}</a>}</div></div>)}</div> : <div className="mt-4 rounded-xl bg-[#f4f1e8] px-4 py-6 text-sm text-[#78827c]" data-testid="empty-wash-history">Chưa có lượt rửa xe nào được ghi nhận.</div>}
      </div>
      <div className="space-y-5">
        <div className={`${panel} p-5`}><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#7d8984]">QUYỀN LỢI</p><h2 className="sw-display mt-1 text-2xl font-bold">Gói dịch vụ hiện có</h2>{packages.length ? <div className="mt-4 space-y-3">{packages.map(p => <div key={p.id} className="rounded-xl bg-[#f2f0e7] p-3" data-testid={`card-package-${p.id}`}><div className="flex justify-between gap-3"><span className="font-semibold">{p.packageName}</span><span className="text-xs text-[#527366]">{statusLabel(p.status)}</span></div><p className="mt-1 text-xs text-[#75817a]">Còn {p.remainingUses}/{p.totalUses} lượt · bắt đầu {fmtDate(p.validFrom)}{p.expiresAt ? ` · hết hạn ${fmtDate(p.expiresAt)}` : ""}</p>{p.voucherCode && <p className="mt-2 text-xs text-[#526264]" data-testid={`voucher-code-${p.id}`}>Mã quyền lợi: <code className="sw-mono font-bold text-[#28685b]">{p.voucherCode}</code></p>}</div>)}</div> : <p className="mt-4 rounded-xl bg-[#f4f1e8] p-4 text-sm text-[#78827c]" data-testid="empty-packages">Hồ sơ chưa có gói dịch vụ.</p>}</div>
        <div className={`${panel} p-5`}><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#7d8984]">BIẾN ĐỘNG VÍ</p><h2 className="sw-display mt-1 text-2xl font-bold">Giao dịch gần đây</h2>{walletTransactions.length ? <div className="mt-3 divide-y divide-[#e8e4d8]">{walletTransactions.slice(0, 4).map(tx => <div key={tx.id} className="flex items-center justify-between gap-3 py-3" data-testid={`row-wallet-transaction-${tx.id}`}><div><p className="text-sm font-semibold">{tx.description || transactionLabel(tx.type)}</p><p className="mt-1 text-[10px] text-[#7b8580]">{fmtDate(tx.createdAt)}</p></div><span className="sw-mono text-xs font-bold">{money(tx.amount)}</span></div>)}</div> : <p className="mt-3 rounded-xl bg-[#f4f1e8] p-3 text-xs text-[#78827c]" data-testid="empty-wallet-transactions">Chưa có giao dịch ví.</p>}</div>
        <div className={`${panel} p-5`}><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#7d8984]">KẾT NỐI DOANH NGHIỆP</p><h2 className="sw-display mt-1 text-2xl font-bold">Doanh nghiệp</h2><p className="mt-2 text-sm text-[#727e79]">{businesses.length ? `${businesses.length} tư cách thành viên doanh nghiệp` : "Quản lý đội xe và quyền lợi rửa xe của công ty."}</p><Link href="/customer/businesses" className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-[#28685b]" data-testid="link-businesses">Xem doanh nghiệp <ChevronRight size={15} /></Link></div>
      </div>
    </section>
     <section className={`${panel} mt-6 p-5 sm:p-6`}><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#7d8984]">TRÊN TOÀN MẠNG LƯỚI</p><h2 className="sw-display mt-1 text-2xl font-bold">Điểm rửa đang mở</h2></div><span className="text-xs text-[#77827c]">Danh mục mạng lưới</span></div>{catalog.isLoading ? <div className="mt-4 grid gap-3 md:grid-cols-3"><div className="h-20 animate-pulse rounded-xl bg-[#e5e1d6]" /><div className="h-20 animate-pulse rounded-xl bg-[#e5e1d6]" /><div className="h-20 animate-pulse rounded-xl bg-[#e5e1d6]" /></div> : catalog.isError ? <div className="mt-4"><Notice tone="error">Hiện chưa thể tải danh mục mạng lưới. <button className="ml-1 font-bold underline" onClick={() => void catalog.refetch()} data-testid="button-retry-catalog">Thử lại</button></Notice></div> : <><div className="mt-4 grid gap-3 md:grid-cols-3">{catalog.data?.branches.filter(b => b.status === "open").slice(0, 6).map(branch => <article key={branch.id} className="rounded-xl bg-[#f3f1e8] p-4" data-testid={`card-open-branch-${branch.id}`}><div className="flex items-start justify-between gap-2"><h3 className="font-bold">{branch.name}</h3><span className="rounded-full bg-[#e1ede2] px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-[#3a755e]">Đang mở</span></div><p className="mt-1 text-xs leading-5 text-[#76817b]">{branch.address}{branch.district ? ` · ${branch.district}` : ""}</p></article>)}</div>{!catalog.data?.branches.some(b => b.status === "open") && <p className="mt-4 rounded-xl bg-[#f3f1e8] p-4 text-sm text-[#77827c]" data-testid="empty-open-branches">Danh mục hiện chưa có điểm rửa đang mở.</p>}<details className="mt-4 rounded-xl border border-[#e4dfd2] px-4 py-3"><summary className="cursor-pointer text-sm font-bold text-[#45685c]" data-testid="summary-service-prices">Dịch vụ và giá niêm yết</summary><div className="mt-3 divide-y divide-[#e8e4d8]">{catalog.data?.services.length ? catalog.data.services.map((service, index) => <div key={`${service.code}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-3" data-testid={`row-catalog-service-${index}`}><div><p className="text-sm font-semibold">{service.name}</p><p className="mt-1 text-[11px] text-[#77827c]">{service.description || "Dịch vụ trong mạng lưới"}{service.branchId ? ` · Chi nhánh ${service.branchId}` : " · Áp dụng toàn mạng lưới"}</p>{service.pricingRules.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{service.pricingRules.map((rule, ruleIndex) => <span key={`${rule.vehicleType}-${rule.mode}-${ruleIndex}`} className="rounded-lg bg-[#eeece3] px-2 py-1 text-[10px] text-[#64716b]" data-testid={`price-rule-${index}-${ruleIndex}`}>{vehicleLabel(rule.vehicleType)} · {washModeLabel(rule.mode)}: {money(rule.price)}</span>)}</div>}</div><p className="sw-mono text-xs font-bold">Từ {money(service.basePrice)}</p></div>) : <p className="py-3 text-sm text-[#77827c]" data-testid="empty-service-catalog">Chưa có giá dịch vụ.</p>}</div></details><details className="mt-3 rounded-xl border border-[#e4dfd2] px-4 py-3"><summary className="cursor-pointer text-sm font-bold text-[#45685c]" data-testid="summary-package-catalog">Gói dịch vụ trong mạng lưới</summary><div className="mt-3 grid gap-3 md:grid-cols-2">{catalog.data?.packages.length ? catalog.data.packages.map(pkg => <article key={pkg.id} className="rounded-xl bg-[#f3f1e8] p-4" data-testid={`card-catalog-package-${pkg.id}`}><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{pkg.packageName}</h3><p className="mt-1 text-xs text-[#77827c]">{pkg.description}</p></div><span className="sw-mono text-xs font-bold">{money(pkg.price)}</span></div><p className="mt-3 text-xs text-[#62716b]">{pkg.includedUses} lượt · {pkg.validDays ? `${pkg.validDays} ngày hiệu lực` : "không giới hạn thời hạn"}</p><p className="mt-1 text-[11px] text-[#77827c]">Phù hợp: {pkg.coveredVehicleTypes.map(vehicleLabel).join(", ")} · {pkg.coveredModes.map(washModeLabel).join(", ")}</p><p className="mt-1 text-[11px] text-[#77827c]">{pkg.branchIds.length ? `Áp dụng tại ${pkg.branchIds.length} chi nhánh` : "Áp dụng toàn mạng lưới"}</p></article>) : <p className="py-3 text-sm text-[#77827c]" data-testid="empty-package-catalog">Chưa có gói dịch vụ đang mở bán.</p>}</div><p className="mt-3 text-[11px] text-[#77827c]">Gói xuất hiện trong hồ sơ sau khi được nhân viên cấp hoặc doanh nghiệp phân bổ.</p></details></>}</section>
  </CustomerFrame>;
}

function VehicleManager() {
  const query = useListCustomerPortalVehicles({ query: { queryKey: getListCustomerPortalVehiclesQueryKey() } });
  const cache = useQueryClient();
  const create = useCreateCustomerPortalVehicle();
  const update = useUpdateCustomerPortalVehicle();
  const share = useShareCustomerPortalVehicle();
  const [editing, setEditing] = useState<number | null>(null);
  const [transferTarget, setTransferTarget] = useState<{ vehicleId: number; plateNumber: string; name: string; phone: string; email: string | null } | null>(null);
  const refresh = () => { void cache.invalidateQueries({ queryKey: getListCustomerPortalVehiclesQueryKey() }); void cache.invalidateQueries({ queryKey: getGetCustomerPortalProfileQueryKey() }); };
  const confirmTransfer = () => {
    if (!transferTarget) return;
    share.mutate({ vehicleId: transferTarget.vehicleId, data: { name: transferTarget.name, phone: transferTarget.phone, email: transferTarget.email, relationshipType: "owner" } }, {
      onSuccess: () => { setTransferTarget(null); refresh(); },
    });
  };
  const submitCreate = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = new FormData(e.currentTarget); create.mutate({ data: { plateNumber: String(d.get("plateNumber")).toUpperCase(), vehicleType: String(d.get("vehicleType")) as "motorcycle" | "car" | "commercial", brand: String(d.get("brand")) || null, model: String(d.get("model")) || null, color: String(d.get("color")) || null } }, { onSuccess: refresh }); };
  const VehicleCard = ({ vehicle }: { vehicle: CustomerPortalVehicle }) => {
    const isOwner = vehicle.relationshipType === "owner";
    const save = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = new FormData(e.currentTarget); update.mutate({ vehicleId: vehicle.id, data: { plateNumber: String(d.get("plateNumber")).toUpperCase(), vehicleType: String(d.get("vehicleType")) as "motorcycle" | "car" | "commercial", brand: String(d.get("brand")) || null, model: String(d.get("model")) || null, color: String(d.get("color")) || null } }, { onSuccess: () => { setEditing(null); refresh(); } }); };
    const shareVehicle = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = new FormData(e.currentTarget); share.mutate({ vehicleId: vehicle.id, data: { name: String(d.get("name")), phone: String(d.get("phone")), email: String(d.get("email")) || null, relationshipType: String(d.get("relationshipType")) as "user" | "payer" } }, { onSuccess: refresh }); };
    const requestTransfer = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const d = new FormData(e.currentTarget);
      setTransferTarget({ vehicleId: vehicle.id, plateNumber: vehicle.plateNumber, name: String(d.get("transferName")), phone: String(d.get("transferPhone")), email: String(d.get("transferEmail")) || null });
    };
    return <article className={`${panel} p-5 sm:p-6`} data-testid={`card-vehicle-${vehicle.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#e6ece4] text-[#327061]"><CarFront size={22} /></span><div><h2 className="sw-mono text-lg font-bold tracking-wide" data-testid={`text-vehicle-plate-${vehicle.id}`}>{vehicle.plateNumber}</h2><p className="mt-1 text-sm text-[#77827d]">{[vehicle.brand, vehicle.model].filter(Boolean).join(" ") || "Phương tiện"} · {vehicleLabel(vehicle.vehicleType)}</p></div></div><span className="rounded-full bg-[#edf1e9] px-3 py-1 text-xs font-bold text-[#426c5f]">{relationLabel(vehicle.relationshipType)}</span></div>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-y border-[#e8e4d8] py-3 text-xs text-[#74807a]"><span>{vehicle.totalVisits} lượt rửa đã ghi nhận</span><span>Lần rửa gần nhất {fmtDate(vehicle.lastWash)}</span></div>
       {vehicle.customerRelations.length > 0 && <div className="mt-4"><p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#77827d]">Người được kết nối với phương tiện</p><div className="mt-2 flex flex-wrap gap-2">{vehicle.customerRelations.map((r, index) => <span key={`${r.customerId}-${index}`} className="rounded-lg bg-[#f2f0e7] px-3 py-2 text-xs" data-testid={`relation-${vehicle.id}-${r.customerId}`}><strong>{r.name}</strong> · {relationLabel(r.relationshipType)} <span className="text-[#82908a]">({statusLabel(r.status)})</span></span>)}</div></div>}
      {isOwner ? <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <form onSubmit={save} className="rounded-xl bg-[#f5f3eb] p-4" data-testid={`form-edit-vehicle-${vehicle.id}`}><div className="mb-3 flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-[.13em] text-[#6d7c76]">Thông tin phương tiện</p><button type="button" onClick={() => setEditing(editing === vehicle.id ? null : vehicle.id)} className="text-xs font-bold text-[#28685b]" data-testid={`button-toggle-edit-vehicle-${vehicle.id}`}>{editing === vehicle.id ? "Hủy" : "Chỉnh sửa"}</button></div>
          {editing === vehicle.id && <div className="grid gap-3 sm:grid-cols-2"><Field label="Biển số xe" name="plateNumber" defaultValue={vehicle.plateNumber} required /><SelectField label="Loại phương tiện" name="vehicleType" values={[["car", "Ô tô"], ["motorcycle", "Xe máy"], ["commercial", "Xe thương mại"]]} /><Field label="Hãng xe" name="brand" defaultValue={vehicle.brand ?? ""} /><Field label="Mẫu xe" name="model" defaultValue={vehicle.model ?? ""} /><Field label="Màu xe" name="color" defaultValue={vehicle.color ?? ""} /><button disabled={update.isPending} className={`${btnPrimary} self-end`} data-testid={`button-save-vehicle-${vehicle.id}`}>{update.isPending ? "Đang lưu…" : "Lưu phương tiện"}</button></div>}
          {editing !== vehicle.id && <p className="text-xs text-[#78837d]">Chỉ chủ xe mới có thể sửa thông tin hoặc chia sẻ phương tiện.</p>}
        </form>
        <form onSubmit={shareVehicle} className="rounded-xl bg-[#f5f3eb] p-4" data-testid={`form-share-vehicle-${vehicle.id}`}><p className="mb-3 text-xs font-bold uppercase tracking-[.13em] text-[#6d7c76]">Chia sẻ phương tiện</p><div className="grid gap-3 sm:grid-cols-2"><Field label="Họ và tên" name="name" required /><Field label="Số điện thoại" name="phone" type="tel" required /><Field label="Email (không bắt buộc)" name="email" type="email" /><SelectField label="Mối quan hệ" name="relationshipType" values={[["user", "Người sử dụng"], ["payer", "Người thanh toán"]]} /><button disabled={share.isPending} className={`${btnPrimary} sm:col-span-2`} data-testid={`button-share-vehicle-${vehicle.id}`}>{share.isPending ? "Đang chia sẻ…" : "Thêm quyền truy cập"}<Users size={15} /></button></div></form>
        <form onSubmit={requestTransfer} className="rounded-xl border border-[#e2c9b8] bg-[#fbf2e9] p-4 sm:col-span-2" data-testid={`form-transfer-vehicle-${vehicle.id}`}><p className="text-xs font-bold uppercase tracking-[.13em] text-[#805b42]">Chuyển quyền sở hữu</p><p className="mt-1 text-xs leading-5 text-[#796c5e]">Chuyển vai trò chủ xe cho người khác. Bạn sẽ không còn quyền chỉnh sửa hoặc chia sẻ phương tiện này.</p><div className="mt-3 grid gap-3 sm:grid-cols-3"><Field label="Họ và tên chủ xe mới" name="transferName" required /><Field label="Số điện thoại" name="transferPhone" type="tel" required /><Field label="Email (không bắt buộc)" name="transferEmail" type="email" /></div><button className="mt-3 inline-flex items-center gap-2 rounded-xl border border-[#c99b78] px-4 py-2.5 text-sm font-bold text-[#805b42] hover:bg-[#f4e5d7]" data-testid={`button-request-transfer-${vehicle.id}`}>Tiếp tục chuyển quyền sở hữu</button></form>
       </div> : <p className="mt-4 rounded-xl border border-[#e3dece] bg-[#f7f4eb] px-4 py-3 text-xs text-[#78827d]" data-testid={`vehicle-permission-${vehicle.id}`}>Bạn được ghi nhận là {relationLabel(vehicle.relationshipType)}. Hãy liên hệ chủ xe để sửa thông tin hoặc chia sẻ quyền truy cập.</p>}
      {(update.isError || share.isError) && <div className="mt-3"><Notice tone="error">{asMessage(update.error || share.error)}</Notice></div>}
      {(update.isSuccess || share.isSuccess) && <div className="mt-3"><Notice>Đã lưu thông tin phương tiện.</Notice></div>}
    </article>;
  };
  return <CustomerFrame active="/customer/vehicles"><div className="sw-enter flex flex-wrap items-end justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#74827c]">Xe của bạn</p><h1 className="sw-display mt-2 text-4xl font-extrabold tracking-[-.055em]">Phương tiện</h1><p className="mt-2 text-sm text-[#6c7974]">Quản lý xe và những người được kết nối.</p></div><Link href="/customer" className={btnQuiet} data-testid="link-back-overview"><ArrowLeft size={15} />Tổng quan tài khoản</Link></div>
    <section className="mt-7 grid gap-5 lg:grid-cols-[.82fr_1.18fr]">
      <form onSubmit={submitCreate} className={`${panel} h-fit p-5 sm:p-6`} data-testid="form-add-vehicle"><span className="grid h-11 w-11 place-items-center rounded-xl bg-[#e6ece4] text-[#327061]"><Plus size={19} /></span><h2 className="sw-display mt-4 text-2xl font-bold">Đăng ký phương tiện</h2><p className="mt-1 text-xs leading-5 text-[#78837d]">Thêm xe vào hồ sơ SmartWash dùng chung của bạn.</p><div className="mt-5 grid gap-3"><Field label="Biển số xe" name="plateNumber" required /><SelectField label="Loại phương tiện" name="vehicleType" values={[["car", "Ô tô"], ["motorcycle", "Xe máy"], ["commercial", "Xe thương mại"]]} /><div className="grid grid-cols-2 gap-3"><Field label="Hãng xe" name="brand" /><Field label="Mẫu xe" name="model" /></div><Field label="Màu xe" name="color" /><button className={btnPrimary} disabled={create.isPending} data-testid="button-add-vehicle">{create.isPending ? "Đang đăng ký…" : "Thêm vào phương tiện của tôi"}<ArrowRight size={15} /></button>{create.isError && <Notice tone="error">{asMessage(create.error)}</Notice>}{create.isSuccess && <Notice>Đã thêm phương tiện.</Notice>}</div></form>
      <div className="space-y-4">{query.isLoading ? <Loading label="Đang tải phương tiện" /> : query.isError ? <Notice tone="error">Không thể tải danh sách phương tiện. {asMessage(query.error)} <button onClick={() => void query.refetch()} className="font-bold underline" data-testid="button-retry-vehicles">Thử lại</button></Notice> : query.data?.length ? query.data.map(v => <VehicleCard key={v.id} vehicle={v} />) : <div className={`${panel} px-6 py-12 text-center`} data-testid="empty-vehicles"><CarFront className="mx-auto text-[#6a8f7f]" size={30} /><h2 className="sw-display mt-4 text-xl font-bold">Bắt đầu từ đây</h2><p className="mt-2 text-sm text-[#75817b]">Chưa có phương tiện. Đăng ký chiếc xe đầu tiên của bạn.</p></div>}</div>
    </section>
    {transferTarget && <div className="fixed inset-0 z-50 grid place-items-center bg-[#172c2b]/55 p-4" data-testid="dialog-transfer-vehicle-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="transfer-title" className={`${panel} w-full max-w-lg p-6 sm:p-7`} data-testid="dialog-confirm-transfer"><p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#8a644a]">Xác nhận chuyển quyền</p><h2 id="transfer-title" className="sw-display mt-2 text-2xl font-bold">Chuyển quyền sở hữu xe?</h2><p className="mt-3 text-sm leading-6 text-[#697772]">Bạn sắp chuyển quyền chủ xe của <strong className="sw-mono">{transferTarget.plateNumber}</strong> cho <strong>{transferTarget.name}</strong> ({transferTarget.phone}). Sau khi chuyển, tài khoản của bạn sẽ không còn quyền sửa hoặc chia sẻ xe.</p>{share.isError && <div className="mt-4"><Notice tone="error">{asMessage(share.error)}</Notice></div>}<div className="mt-6 flex flex-wrap justify-end gap-2"><button type="button" className={btnQuiet} onClick={() => setTransferTarget(null)} disabled={share.isPending} data-testid="button-cancel-transfer">Hủy</button><button type="button" className="inline-flex items-center gap-2 rounded-xl bg-[#8a4c36] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#713c2a] disabled:opacity-50" onClick={confirmTransfer} disabled={share.isPending} data-testid="button-confirm-transfer">{share.isPending ? "Đang chuyển quyền…" : "Xác nhận chuyển quyền"}</button></div></section></div>}
  </CustomerFrame>;
}

function BusinessDirectory() {
  const list = useListCustomerPortalBusinesses({ query: { queryKey: getListCustomerPortalBusinessesQueryKey() } });
  const create = useCreateCustomerPortalBusiness();
  const cache = useQueryClient();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const d = new FormData(e.currentTarget);
    create.mutate({ data: { legalName: String(d.get("legalName")), taxCode: String(d.get("taxCode")) || null, contactName: String(d.get("contactName")), email: String(d.get("email")), phone: String(d.get("phone")), locationName: String(d.get("locationName")), address: String(d.get("address")) } }, { onSuccess: () => { void cache.invalidateQueries({ queryKey: getListCustomerPortalBusinessesQueryKey() }); void cache.invalidateQueries({ queryKey: getGetCustomerPortalProfileQueryKey() }); } });
  };
  return <CustomerFrame active="/customer/businesses"><div className="sw-enter flex flex-wrap items-end justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#74827c]">KẾT NỐI DOANH NGHIỆP</p><h1 className="sw-display mt-2 text-4xl font-extrabold tracking-[-.055em]">Doanh nghiệp</h1><p className="mt-2 text-sm text-[#6c7974]">Truy cập quyền lợi rửa xe và đội xe của công ty.</p></div><Link href="/business" className={btnQuiet} data-testid="link-business-portal">Cổng doanh nghiệp <ArrowRight size={15} /></Link></div>
    <div className="mt-7 grid gap-5 lg:grid-cols-[1.12fr_.88fr]">
      <section className="space-y-3" aria-label="Danh sách doanh nghiệp">{list.isLoading ? <Loading label="Đang tải doanh nghiệp" /> : list.isError ? <Notice tone="error">Không thể tải danh sách thành viên. {asMessage(list.error)} <button className="font-bold underline" onClick={() => void list.refetch()} data-testid="button-retry-businesses">Thử lại</button></Notice> : list.data?.length ? list.data.map((b) => <Link key={b.id} href={`/business/${b.id}`} className={`${panel} flex items-center justify-between gap-4 p-5 transition hover:-translate-y-0.5 hover:border-[#9cbbab]`} data-testid={`card-business-${b.id}`}><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-xl bg-[#e6ece4] text-[#327061]"><Building2 size={20} /></span><div><h2 className="font-bold">{b.legalName}</h2><p className="mt-1 text-xs text-[#76817b]">{b.role === "owner" ? "Chủ doanh nghiệp" : b.role === "administrator" ? "Quản trị viên" : "Tài xế"} · {statusLabel(b.status)}</p><p className="mt-2 text-[11px] text-[#76817b]">{b.memberCount} thành viên · {b.vehicleCount} phương tiện · {b.locationCount} địa điểm</p></div></div><ChevronRight className="text-[#397667]" /></Link>) : <div className={`${panel} px-7 py-12 text-center`} data-testid="empty-businesses"><Building2 className="mx-auto text-[#6a8f7f]" size={30} /><h2 className="sw-display mt-4 text-xl font-bold">Chưa tham gia doanh nghiệp nào</h2><p className="mt-2 text-sm text-[#75817b]">Tạo hồ sơ doanh nghiệp hoặc nhờ quản trị viên thêm bạn vào công ty.</p></div>}</section>
      <form onSubmit={submit} className={`${panel} p-5 sm:p-6`} data-testid="form-create-business"><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#7d8984]">DÀNH CHO QUẢN TRỊ VIÊN DOANH NGHIỆP</p><h2 className="sw-display mt-2 text-2xl font-bold">Tạo hồ sơ doanh nghiệp</h2><p className="mt-1 text-xs leading-5 text-[#78837d]">Địa điểm đầu tiên sẽ được tạo cùng hồ sơ công ty.</p><div className="mt-5 grid gap-3"><Field label="Tên pháp lý doanh nghiệp" name="legalName" required /><Field label="Mã số thuế (không bắt buộc)" name="taxCode" /><div className="grid grid-cols-2 gap-3"><Field label="Người liên hệ" name="contactName" required /><Field label="Điện thoại" name="phone" type="tel" required /></div><Field label="Email doanh nghiệp" name="email" type="email" required /><Field label="Tên địa điểm đầu tiên" name="locationName" required /><Field label="Địa chỉ" name="address" required /><button disabled={create.isPending} className={btnPrimary} data-testid="button-create-business">{create.isPending ? "Đang tạo…" : "Tạo doanh nghiệp"}<ArrowRight size={15} /></button>{create.isError && <Notice tone="error">{asMessage(create.error)}</Notice>}{create.isSuccess && <Notice>Đã tạo hồ sơ doanh nghiệp.</Notice>}</div></form>
    </div>
  </CustomerFrame>;
}

export default function CustomerPortal({ page = "home" }: Props) {
  if (page === "vehicles") return <VehicleManager />;
  if (page === "businesses") return <BusinessDirectory />;
  return <CustomerOverview />;
}
