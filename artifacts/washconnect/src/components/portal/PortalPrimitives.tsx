import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle, X } from "lucide-react";
import { serverMessage, useGetMe, getGetMeQueryKey, type PortalAuthContext } from "@workspace/api-client-react";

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
  const schemaNotice = schemaReadinessNotice(error);
  if (schemaNotice) return `${schemaNotice.message} ${schemaNotice.action}`;
  const reason = serverMessage(error);
  if (reason) return reason;
  if (error instanceof Error) {
    const status = error.message.match(/^HTTP\s+(\d+)/)?.[1];
    return status
      ? `Máy chủ phản hồi lỗi HTTP ${status}. Vui lòng thử lại.`
      : "Không thể hoàn tất yêu cầu. Vui lòng thử lại sau.";
  }
  return "Đã xảy ra lỗi khi xử lý yêu cầu. Vui lòng thử lại.";
}

function schemaReadinessNotice(error: unknown) {
  if (!error || typeof error !== "object" || !("data" in error)) return null;
  const data = (error as { data?: unknown }).data;
  if (!data || typeof data !== "object" || !("code" in data) ||
      (data as { code?: unknown }).code !== "schema_not_ready") return null;
  const response = data as { error?: unknown; action?: unknown };
  return {
    message: typeof response.error === "string"
      ? response.error
      : "Cấu trúc database development chưa sẵn sàng.",
    action: typeof response.action === "string"
      ? response.action
      : "Liên hệ quản trị hệ thống để áp dụng migration đang chờ rồi thử tải lại.",
  };
}

export const SCHEMA_READINESS_POLL_INTERVAL_MS = 5_000;
export const SCHEMA_READINESS_MAX_ATTEMPTS = 6;

type SchemaReadinessTarget = {
  error: unknown;
  isFetching?: boolean;
  retry: () => Promise<unknown>;
};

export function useSchemaReadinessRefresh(
  targets: SchemaReadinessTarget[],
  onReady: () => void,
) {
  const [generation, setGeneration] = useState(0);
  const [pollState, setPollState] = useState({ isPolling: false, attempts: 0 });
  const latestTargets = useRef(targets);
  const onReadyRef = useRef(onReady);
  const wasWaiting = useRef(false);
  const schemaPending = targets.some((target) => schemaReadinessNotice(target.error) !== null);
  latestTargets.current = targets;
  onReadyRef.current = onReady;

  useEffect(() => {
    if (!schemaPending) {
      if (wasWaiting.current) {
        wasWaiting.current = false;
        onReadyRef.current();
      }
      setPollState({ isPolling: false, attempts: 0 });
      return;
    }

    wasWaiting.current = true;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    setPollState({ isPolling: true, attempts: 0 });

    const scheduleRetry = () => {
      timer = setTimeout(async () => {
        if (cancelled) return;
        attempts += 1;
        setPollState({ isPolling: true, attempts });
        const pendingTargets = latestTargets.current.filter((target) =>
          !target.isFetching && schemaReadinessNotice(target.error) !== null,
        );
        await Promise.all(pendingTargets.map(async (target) => {
          try {
            await target.retry();
          } catch {
            // A failed retry is surfaced by the query; the bounded timer continues.
          }
        }));
        if (cancelled) return;
        if (attempts >= SCHEMA_READINESS_MAX_ATTEMPTS) {
          setPollState({ isPolling: false, attempts });
          return;
        }
        scheduleRetry();
      }, SCHEMA_READINESS_POLL_INTERVAL_MS);
    };

    scheduleRetry();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [schemaPending, generation]);

  return {
    isPolling: pollState.isPolling,
    attemptsRemaining: Math.max(0, SCHEMA_READINESS_MAX_ATTEMPTS - pollState.attempts),
    restartPolling: () => {
      if (schemaPending) setGeneration((current) => current + 1);
    },
  };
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
    <div className="module-heading mb-5 flex flex-col gap-3 rounded-2xl border border-[#d9e5e3] bg-[linear-gradient(115deg,#f0f7f4_0%,#ffffff_72%)] p-4 shadow-[0_2px_8px_rgba(23,54,57,.035)] sm:p-5 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0">
        <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-[#d4e7df] bg-white/80 px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.16em] text-[#187276]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#35a596]" />
          {eyebrow}
        </div>
        <h1 className="text-[clamp(1.55rem,2.4vw,2rem)] font-semibold leading-tight tracking-[-.04em] text-[#1b3035]">{title}</h1>
        <p className="mt-1.5 max-w-3xl text-xs leading-5 text-[#687d81]">{description}</p>
      </div>
      {action && <div className="wc-header-actions flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

export function Module({ children }: { children: ReactNode }) {
  return <div className="wc-module mx-auto w-full max-w-[1480px] pb-8">{children}</div>;
}

export function Panel({ children, className = "", "data-testid": testId }: { children: ReactNode; className?: string; "data-testid"?: string }) {
  return <section data-testid={testId} className={`rounded-xl border border-[#dce7e5] bg-white shadow-[0_2px_8px_rgba(23,54,57,.035)] ${className}`}>{children}</section>;
}

export function StatusTag({ value, label }: { value: string; label?: string }) {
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
    unassigned: "Nháp",
    setup: "Đang lắp đặt",
    ready: "Sẵn sàng kích hoạt",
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
    requested: "Chờ Super Admin duyệt",
    approved: "Đã duyệt · chờ ghi nhận",
    rejected: "Đã từ chối",
    processed: "Đã ghi nhận xử lý",
    "waiting": "Đang chờ",
    "assigned": "Đã phân công",
    "washing": "Đang rửa",
    "quality check": "Đang kiểm tra chất lượng",
    "ready for handover": "Chờ bàn giao",
    "handed over": "Đã bàn giao",
    "exited": "Đã rời trạm",
  };
  const tone = ["active", "open", "paid", "recorded", "processed"].includes(normalized)
    ? "border-[#c3e5d8] bg-[#eef8f2] text-[#237152] before:bg-[#3c9a70]"
    : ["suspended", "maintenance", "critical", "error", "refunded", "rejected"].includes(normalized)
      ? "border-[#efd5cf] bg-[#fff3ef] text-[#a44e3d] before:bg-[#c96b58]"
      : ["unassigned", "setup", "ready", "pending", "warning", "terms_missing", "receivable", "partially_refunded", "requested", "approved"].includes(normalized)
        ? "border-[#eadcb4] bg-[#fff9e9] text-[#876a1f] before:bg-[#c39b3c]"
        : "border-[#dce4e2] bg-[#f2f6f4] text-[#627572] before:bg-[#829590]";
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-semibold tracking-[.01em] before:h-1.5 before:w-1.5 before:shrink-0 before:rounded-full ${tone}`}>{label ?? labels[normalized] ?? (value || "Không xác định")}</span>;
}

export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 p-4" aria-label="Đang tải dữ liệu">
      {Array.from({ length: rows }, (_, index) => (
        <div className="h-9 animate-pulse rounded-lg bg-[#edf3f1]" key={index} />
      ))}
    </div>
  );
}

export function QueryState({
  loading,
  error,
  onRetry,
  schemaRetry,
  empty,
  emptyTitle = "Chưa có dữ liệu",
}: {
  loading: boolean;
  error?: unknown;
  onRetry: () => void;
  schemaRetry?: ReturnType<typeof useSchemaReadinessRefresh>;
  empty?: boolean;
  emptyTitle?: string;
}) {
  if (loading) return <LoadingRows />;
  if (error) {
    const schemaNotice = schemaReadinessNotice(error);
    const retry = () => {
      if (schemaNotice) schemaRetry?.restartPolling();
      onRetry();
    };
    return (
      <div className={`m-4 flex flex-col items-start gap-3 rounded-lg border p-5 text-sm ${schemaNotice ? "border-[#eadcb4] bg-[#fff9e9] text-[#765f2d]" : "border-[#efcfca] bg-[#fff5f2] text-[#8c493e]"}`} role="alert" data-testid={schemaNotice ? "database-schema-not-ready" : undefined}>
        <div className="flex items-center gap-2 font-semibold"><AlertCircle className="h-4 w-4" />{schemaNotice ? "Đang chờ cập nhật database" : "Không thể tải dữ liệu"}</div>
        <p className="break-words text-xs leading-5">{errorText(error)}</p>
        {schemaNotice && schemaRetry && <p className="text-[11px] leading-4" role="status" data-testid="schema-readiness-retry-status">
          {schemaRetry.isPolling
            ? `Tự kiểm tra lại mỗi ${SCHEMA_READINESS_POLL_INTERVAL_MS / 1000} giây; còn ${schemaRetry.attemptsRemaining} lần.`
            : "Đã dừng kiểm tra tự động để tránh gửi yêu cầu liên tục; bạn vẫn có thể thử lại thủ công."}
        </p>}
        <button onClick={retry} className={`rounded-md border px-3 py-1.5 text-xs font-semibold hover:bg-white ${schemaNotice ? "border-[#d8c68b]" : "border-[#d9aaa1]"}`} data-testid="button-retry-query">{schemaNotice ? "Thử tải lại sau khi cập nhật" : "Thử lại"}</button>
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
  return <button type={type} onClick={onClick} disabled={disabled} data-testid={testId} className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7bb9ae] focus-visible:ring-offset-2 disabled:cursor-not-allowed ${style}`}>{children}</button>;
}

export function Dialog({
  title,
  children,
  onClose,
  size = "default",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  size?: "default" | "wide";
}) {
  // Rendered on the body, so the page's own stacking order cannot put the sidebar over it.
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-[#17383a]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-[#d6e3e0] bg-white shadow-[0_24px_90px_rgba(13,46,48,.22)] sm:rounded-2xl ${size === "wide" ? "sm:max-w-5xl" : "sm:max-w-xl"}`} role="dialog" aria-modal="true" aria-labelledby="wc-dialog-title">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-[#e4ece9] bg-white/95 px-4 py-3 backdrop-blur sm:px-5">
          <h2 id="wc-dialog-title" className="text-base font-semibold tracking-tight text-[#20383a]">{title}</h2>
          <button onClick={onClose} aria-label="Đóng hộp thoại" className="rounded-lg p-2 text-[#738684] transition hover:bg-[#eef5f2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#79b9b4]" data-testid="button-close-dialog"><X className="h-4 w-4" /></button>
        </header>
        <div className="p-4 sm:p-5">{children}</div>
      </section>
    </div>,
    document.body,
  );
}

export function Feedback({ message, error = false }: { message: string; error?: boolean }) {
  if (!message) return null;
  return <div role={error ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg border px-3.5 py-3 text-sm ${error ? "border-[#efd0c9] bg-[#fff4f0] text-[#934d40]" : "border-[#c5e4d6] bg-[#f0f8f3] text-[#276e50]"}`}>{error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}{message}</div>;
}

export function FormField({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block space-y-1"><span className="text-[11px] font-semibold text-[#385052]">{label}</span>{children}{hint && <span className="block text-[10px] leading-4 text-[#788987]">{hint}</span>}</label>;
}

export function SubmitLabel({ pending, children }: { pending: boolean; children: ReactNode }) {
  return <>{pending && <LoaderCircle className="h-4 w-4 animate-spin" />}{pending ? "Đang lưu…" : children}</>;
}

export function textInputClass() {
  return "min-h-9 w-full rounded-lg border border-[#d5e1de] bg-white px-3 py-2 text-xs text-[#253e40] outline-none transition focus:border-[#6daaa4] focus:ring-2 focus:ring-[#cce4df] placeholder:text-[#9aabaa]";
}

export const formatTime = (value: string) => new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });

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
    platform_super_admin: "Quản trị viên cấp cao",
    platform_admin: "Quản trị nền tảng",
    organization_admin: "Quản trị tổ chức",
    partner_manager: "Quản lý đối tác",
    brand_manager: "Quản lý thương hiệu",
    location_manager: "Quản lý trạm",
    receptionist: "Lễ tân",
    technician: "Kỹ thuật viên",
    cashier: "Thu ngân",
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
