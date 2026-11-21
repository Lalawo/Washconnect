import { useState, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle, X } from "lucide-react";
import { useGetMe, getGetMeQueryKey, type PortalAuthContext } from "@workspace/api-client-react";

export function usePortalAuth(provided?: PortalAuthContext) {
  const query = useGetMe({
    query: { queryKey: getGetMeQueryKey(), enabled: !provided },
  });
  return { auth: provided ?? query.data, query };
}

export function isSuperAdmin(auth?: PortalAuthContext) {
  return Boolean(auth?.roles.some((role) => role.portalType === "super_admin"));
}

export function isPartner(auth?: PortalAuthContext) {
  return Boolean(auth?.roles.some((role) => role.portalType === "partner"));
}

export function errorText(error: unknown) {
  if (error instanceof Error) {
    const status = error.message.match(/^HTTP\s+(\d+)/)?.[1];
    return status
      ? `Máy chủ phản hồi lỗi HTTP ${status}. Vui lòng thử lại.`
      : "Không thể hoàn tất yêu cầu. Vui lòng thử lại sau.";
  }
  return "Đã xảy ra lỗi khi xử lý yêu cầu. Vui lòng thử lại.";
}

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col gap-4 border-b border-[#d9e5e3] pb-6 md:flex-row md:items-end md:justify-between">
      <div>
        <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-[#187276]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#35a596]" />
          {eyebrow}
        </div>
        <h1 className="text-[clamp(1.8rem,3vw,2.55rem)] font-semibold leading-tight tracking-[-.045em] text-[#1b3035]">{title}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#687d81]">{description}</p>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

export function Module({ children }: { children: ReactNode }) {
  return <div className="wc-module mx-auto w-full max-w-[1480px] pb-8">{children}</div>;
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-[#dce7e5] bg-[#fffefa] shadow-[0_2px_8px_rgba(23,54,57,.035)] ${className}`}>{children}</section>;
}

export function StatusTag({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  const labels: Record<string, string> = {
    active: "Đang hoạt động",
    open: "Đang mở",
    paid: "Đã thanh toán",
    partially_refunded: "Hoàn một phần",
    refunded: "Đã hoàn tiền",
    suspended: "Tạm ngưng",
    maintenance: "Bảo trì",
    critical: "Nghiêm trọng",
    error: "Lỗi",
    unassigned: "Chưa phân công",
    pending: "Đang chờ",
    warning: "Cảnh báo",
    info: "Thông tin",
    unpaid: "Chưa thanh toán",
    package_covered: "Đã trừ gói",
    corporate_credit: "Công nợ doanh nghiệp",
    receivable: "Khoản phải thu",
    recorded: "Đã ghi sổ",
    terms_missing: "Thiếu tỷ lệ",
    busy: "Đang bận",
    closed: "Đã đóng",
    inactive: "Không hoạt động",
    disabled: "Đã vô hiệu hóa",
    "waiting": "Đang chờ",
    "assigned": "Đã phân công",
    "washing": "Đang rửa",
    "quality check": "Đang kiểm tra chất lượng",
    "ready for handover": "Chờ bàn giao",
    "handed over": "Đã bàn giao",
    "exited": "Đã rời trạm",
  };
  const tone = ["active", "open", "paid", "recorded"].includes(normalized)
    ? "border-[#c3e5d8] bg-[#eef8f2] text-[#237152]"
    : ["suspended", "maintenance", "critical", "error", "refunded"].includes(normalized)
      ? "border-[#efd5cf] bg-[#fff3ef] text-[#a44e3d]"
      : ["unassigned", "pending", "warning", "terms_missing", "receivable", "partially_refunded"].includes(normalized)
        ? "border-[#eadcb4] bg-[#fff9e9] text-[#876a1f]"
        : "border-[#dce4e2] bg-[#f2f6f4] text-[#627572]";
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.08em] ${tone}`}>{labels[normalized] ?? (value || "Không xác định")}</span>;
}

export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-5" aria-label="Đang tải dữ liệu">
      {Array.from({ length: rows }, (_, index) => (
        <div className="h-11 animate-pulse rounded-lg bg-[#edf3f1]" key={index} />
      ))}
    </div>
  );
}

export function QueryState({
  loading,
  error,
  onRetry,
  empty,
  emptyTitle = "Chưa có dữ liệu",
}: {
  loading: boolean;
  error?: unknown;
  onRetry: () => void;
  empty?: boolean;
  emptyTitle?: string;
}) {
  if (loading) return <LoadingRows />;
  if (error) {
    return (
      <div className="m-4 flex flex-col items-start gap-3 rounded-lg border border-[#efcfca] bg-[#fff5f2] p-5 text-sm text-[#8c493e]" role="alert">
        <div className="flex items-center gap-2 font-semibold"><AlertCircle className="h-4 w-4" />Không thể tải dữ liệu</div>
        <p className="break-words text-xs leading-5">{errorText(error)}</p>
        <button onClick={onRetry} className="rounded-md border border-[#d9aaa1] px-3 py-1.5 text-xs font-semibold hover:bg-white" data-testid="button-retry-query">Thử lại</button>
      </div>
    );
  }
  if (empty) return <div className="px-5 py-14 text-center"><div className="mx-auto mb-3 h-9 w-9 rounded-full border border-[#cfe0dc] bg-[#f2f8f6] p-2"><span className="block h-full w-full rounded-full bg-[#b4d4cd]" /></div><p className="text-sm font-semibold text-[#344b4d]">{emptyTitle}</p><p className="mt-1 text-xs text-[#7a8b8a]">Dữ liệu sẽ xuất hiện tại đây khi có bản ghi.</p></div>;
  return null;
}

export function ActionButton({
  children,
  onClick,
  disabled,
  kind = "primary",
  type = "button",
  testId,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  kind?: "primary" | "secondary" | "quiet";
  type?: "button" | "submit";
  testId?: string;
}) {
  const style = kind === "primary"
    ? "bg-[#176c70] text-white hover:bg-[#105b60] disabled:bg-[#9db8b7]"
    : kind === "secondary"
      ? "border border-[#cbdad7] bg-[#f9fcfa] text-[#31575a] hover:bg-[#eff7f4]"
      : "text-[#597170] hover:bg-[#eff6f3]";
  return <button type={type} onClick={onClick} disabled={disabled} data-testid={testId} className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${style}`}>{children}</button>;
}

export function Dialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-[#17383a]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-[#d6e3e0] bg-[#fffefa] shadow-[0_24px_90px_rgba(13,46,48,.22)] sm:max-w-lg sm:rounded-2xl" role="dialog" aria-modal="true" aria-labelledby="wc-dialog-title">
        <header className="flex items-center justify-between border-b border-[#e4ece9] px-5 py-4">
          <h2 id="wc-dialog-title" className="text-lg font-semibold tracking-tight text-[#20383a]">{title}</h2>
          <button onClick={onClose} aria-label="Đóng hộp thoại" className="rounded-md p-2 text-[#738684] hover:bg-[#eef5f2]" data-testid="button-close-dialog"><X className="h-4 w-4" /></button>
        </header>
        <div className="p-5">{children}</div>
      </section>
    </div>
  );
}

export function Feedback({ message, error = false }: { message: string; error?: boolean }) {
  if (!message) return null;
  return <div role={error ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg border px-3.5 py-3 text-sm ${error ? "border-[#efd0c9] bg-[#fff4f0] text-[#934d40]" : "border-[#c5e4d6] bg-[#f0f8f3] text-[#276e50]"}`}>{error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}{message}</div>;
}

export function FormField({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block space-y-1.5"><span className="text-xs font-semibold text-[#385052]">{label}</span>{children}{hint && <span className="block text-[11px] leading-4 text-[#788987]">{hint}</span>}</label>;
}

export function SubmitLabel({ pending, children }: { pending: boolean; children: ReactNode }) {
  return <>{pending && <LoaderCircle className="h-4 w-4 animate-spin" />}{pending ? "Đang lưu…" : children}</>;
}

export function textInputClass() {
  return "h-10 w-full rounded-lg border border-[#d5e1de] bg-white px-3 text-sm text-[#253e40] outline-none transition focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df] placeholder:text-[#9aabaa]";
}

export function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("vi-VN", { year: "numeric", month: "short", day: "numeric" });
}

export function roleLabel(value: string) {
  const key = value.toLowerCase();
  const labels: Record<string, string> = {
    super_admin: "Quản trị viên cấp cao",
    superadmin: "Quản trị viên cấp cao",
    platform_admin: "Quản trị nền tảng",
    partner_admin: "Quản trị đối tác",
    partner: "Đối tác",
    staff: "Nhân viên",
  };
  return labels[key] ?? value;
}

export function scopeLabel(value: string) {
  const labels: Record<string, string> = {
    PLATFORM: "Toàn nền tảng",
    ORGANIZATION: "Tổ chức",
    PARTNER: "Đối tác",
    BRAND: "Thương hiệu",
    LOCATION: "Địa điểm",
    ADMIN: "Quản trị",
    MANAGE: "Quản lý",
    VIEW: "Chỉ xem",
  };
  return labels[value] ?? value;
}

export function useNotice() {
  const [notice, setNotice] = useState<{ message: string; error?: boolean }>({ message: "" });
  return { notice, setNotice };
}
